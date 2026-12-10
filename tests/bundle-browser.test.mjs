import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));

// Runs in the built game, through the same buttons used by a player.
async function playFirstUpgrade() {
  async function until(read, description) {
    const deadline = performance.now() + 90000;
    while (performance.now() < deadline) {
      const value = read();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Timed out waiting for ' + description);
  }
  const api = await until(() => window.__FENCEFALL_API__, 'boot');
  api.act('reducedMotion', {value: true});
  document.querySelector('[data-action="start"]').click();
  api.act('speed', {value: 10});
  const choice = await until(() => {
    const stats = window.getRenderStats();
    if (stats.backend !== 'webgl2') throw new Error('WebGL lost during battle: ' + stats.fallbackReason);
    const button = document.querySelector('[data-testid="draft-choice-0"]');
    return button?.getBoundingClientRect().height > 0 && button;
  }, 'first upgrade');
  const drawer = choice.closest('.ff-draft-drawer');
  const cards = Array.from(drawer.querySelectorAll('.ff-draft-item'), el => {
    const {left, right, top, bottom} = el.getBoundingClientRect();
    return {left, right, top, bottom};
  });
  const drawerHeight = drawer.getBoundingClientRect().height;
  const info = drawer.querySelector('.ff-choice-info-btn');
  const hitbox = info.getBoundingClientRect();
  if (hitbox.width < 44 || hitbox.height < 44) throw new Error('Details touch target is too small');
  info.click();
  if (api.getState().phase !== 'draft' || info.getAttribute('aria-expanded') !== 'true') {
    throw new Error('Opening details must preserve the pending choice');
  }
  info.click();
  const time = api.getState().time;
  choice.click();
  await until(() => api.getState().time > time, 'combat to resume');
  return {stats: window.getRenderStats(), drawerHeight, cards, viewport: window.innerWidth};
}

test('release bundle keeps WebGL 2 through the first battle upgrade', {timeout: 150000}, async t => {
  if (!chrome || typeof WebSocket !== 'function') {
    if (process.env.CI) assert.fail('This release check requires Chrome and Node 22+');
    return t.skip('Chrome and Node 22+ required');
  }
  const tmp = await mkdtemp(path.join(tmpdir(), 'fencefall-browser-'));
  t.after(() => rm(tmp, {recursive: true, force: true, maxRetries: 4}));
  const out = path.join(tmp, 'dist');
  execFileSync(process.execPath, ['scripts/build.mjs', '--out', out], {stdio: 'pipe'});
  const files = {
    '/': ['index.html', 'text/html'], '/assets/app.js': ['assets/app.js', 'text/javascript'],
    '/assets/app.css': ['assets/app.css', 'text/css'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
    '/assets/icon-192.png': ['assets/icon-192.png', 'image/png'], '/assets/favicon-32.png': ['assets/favicon-32.png', 'image/png'],
  };
  const server = createServer(async (req, res) => {
    const file = Object.hasOwn(files, req.url) && files[req.url];
    if (!file) { res.writeHead(404).end(); return; }
    try {
      const bytes = await readFile(path.join(out, 'static', file[0]));
      res.writeHead(200, {'Content-Type': file[1]}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const profile = path.join(tmp, 'chrome');
  const child = spawn(chrome, ['--headless', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--window-size=390,640',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    url], {stdio: 'ignore'});
  const closed = once(child, 'close');
  let socket;
  try {
    let page;
    for (let attempt = 0; attempt < 150 && !page; attempt++) {
      if (child.exitCode !== null) throw new Error('Chrome exited with code ' + child.exitCode);
      try {
        const portFile = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8');
        const response = await fetch('http://127.0.0.1:' + portFile.split('\n')[0] + '/json/list');
        page = (await response.json()).find(entry => entry.type === 'page' && entry.url === url);
      } catch { /* Chrome is still starting. */ }
      if (!page) await delay(100);
    }
    assert.ok(page, 'built game opens in Chrome');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await once(socket, 'open');
    const dimensions = once(socket, 'message', {signal: AbortSignal.timeout(10000)});
    socket.send(JSON.stringify({id: 0, method: 'Emulation.setDeviceMetricsOverride', params: {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    }}));
    assert.equal(JSON.parse((await dimensions)[0].data).error, undefined);
    const received = once(socket, 'message', {signal: AbortSignal.timeout(115000)});
    socket.send(JSON.stringify({id: 1, method: 'Runtime.evaluate', params: {
      expression: '(' + playFirstUpgrade.toString() + ')()', awaitPromise: true, returnByValue: true,
    }}));
    const [message] = await received;
    const reply = JSON.parse(message.data);
    assert.equal(reply.error, undefined);
    assert.equal(reply.result.exceptionDetails?.exception?.description, undefined);
    const {stats, drawerHeight, cards, viewport} = reply.result.result.value;
    assert.equal(viewport, 390);
    assert.equal(cards.length, 3);
    for (const [idx, card] of cards.entries()) {
      assert.ok(Math.abs(card.top - cards[0].top) < 2, 'all three choices share one row');
      assert.ok(card.bottom > card.top && card.right > card.left);
      if (idx > 0) assert.ok(card.left >= cards[idx - 1].right - 1, 'cards do not overlap');
    }
    assert.ok(drawerHeight <= 290, 'compact drawer leaves the upper battlefield visible');
    assert.equal(stats.backend, 'webgl2');
    assert.ok(stats.drawCalls > 0 && stats.cameraReady, 'a real battle frame was drawn');
  } finally {
    socket?.close();
    child.kill('SIGTERM');
    await closed;
  }
});
