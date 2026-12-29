"""Isolated offline acceptance test. Requires Python Playwright and a local Chromium.
The game has no runtime dependencies. No user profile, remote origin or server is used.
"""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ORIGIN = "http://localhost/"
ROOT = Path(__file__).resolve().parents[1]


def context(browser, dist, mobile, lang, mode="webgl2", fixture=None, width=None, height=None, static=False):
    view = dict(width=width or (375 if mobile else 1366), height=height or (812 if mobile else 840))
    c = browser.new_context(viewport=view, has_touch=mobile, is_mobile=mobile, device_scale_factor=1,
                            locale=lang, offline=True, service_workers="block")
    errors = []
    page = c.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:800]) if m.type == "error" else None)

    def intercept(route):
        url = route.request.url
        path = (dist / url[len(ORIGIN):].split("?")[0]).resolve()
        if url.startswith(ORIGIN) and path.is_relative_to(dist.resolve()) and path.is_file():
            return route.fulfill(path=path)
        errors.append("Unexpected request " + url[:100])
        route.abort()

    page.route("**/*", intercept)
    if mode == "fallback":
        page.add_init_script("""const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function(t,...args) {
            return t === "webgl2" ? null : original.call(this,t,...args);
          };""")
    if fixture:
        page.add_init_script("if (!localStorage.length) for(const [k,v] of Object.entries(" +
                             json.dumps(fixture) + ")) localStorage.setItem(k,JSON.stringify(v))")
    page.set_default_timeout(35000)
    page.goto(ORIGIN + ("static/" if static else "") + "index.html")
    page.wait_for_function("window.getRenderStats?.().ready === true")
    page.wait_for_function("performance.getEntriesByName('first-contentful-paint').length")
    return page, errors


def smoke(browser, args, mobile, mode, lang):
    fixture=None
    if mode == 'canvas2d':
        # Exercise a real saved Canvas preference from the first frame. This
        # catches accidental GL context creation before the selected backend.
        from subprocess import check_output
        raw=check_output(["node","--input-type=module","-e",
            "import {createProfile} from './src/state.js';const p=createProfile('en');"+
            "p.settings.renderer='canvas2d';console.log(JSON.stringify(p));"],cwd=ROOT)
        fixture={'fencefall.v1.profile':json.loads(raw)}
    page, errors = context(browser, args.dist, mobile, lang, mode, fixture)
    api = "window.__FENCEFALL_API__"
    prefix = ("mobile-" if mobile else "desktop-") + mode
    if mode == "canvas2d":
        assert page.evaluate("getRenderStats().backend==='canvas2d' && !document.querySelector('canvas.field-gl')")
    page.screenshot(path=args.out / (prefix + "-lobby.png"))
    play = page.locator(".m-cta-btn").first
    play.tap() if mobile else play.click()
    page.wait_for_function(api + ".getState()?.time > .6")
    board = page.locator("canvas.field:not(.field-gl)")
    bb = board.bounding_box()
    x, y = bb["x"] + bb["width"] * .68, bb["y"] + bb["height"] * .45
    if mobile:
        session = page.context.new_cdp_session(page)
        session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [dict(x=x, y=y)]})
    else:
        page.mouse.move(x, y)
        page.mouse.down()
    assert page.evaluate(api + ".getState().manualAim.active")
    if mobile:
        session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    else:
        page.mouse.up()
    assert not page.evaluate(api + ".getState().manualAim.active")
    sample = page.evaluate("""async () => {
        const times = [];
        const start = performance.now();
        while (times.length < 60 && performance.now()-start < 5000)
          times.push(await new Promise(requestAnimationFrame));
        return {frames: times.length, ms:times.at(-1)-times[0],
          fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
          stats: getRenderStats()};
    }""")
    assert sample["stats"]["backend"] == ("webgl2" if mode == "webgl2" else "canvas2d"), (sample, errors)
    if mode == "webgl2":
        gl = page.evaluate("""() => {
          const canvas = document.querySelector('canvas.field-gl'), gl = canvas.getContext('webgl2');
          return [gl.getParameter(gl.VERSION), gl.getError(), canvas.__ffCameraTransform ===
            document.querySelector('.field-hud').__ffCameraTransform];
        }""")
        assert gl[0].startswith("WebGL 2") and gl[1:] == [0, True] and sample["stats"]["drawCalls"] > 0, gl
        sample["gl"] = gl
    if mode == "fallback":
        assert sample["stats"]["fallbackReason"] == "webgl2_unavailable"
    page.screenshot(path=args.out / (prefix + "-battle.png"))
    assert not errors, errors
    sample["case"] = prefix
    sample["fps"] = round((sample["frames"] - 1) * 1000 / max(1, sample["ms"]), 1)
    page.context.close()
    print(prefix, sample, flush=True)
    return sample


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--out", type=Path, default=ROOT / "artifacts/browser")
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--software-compositor", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
                              args=["--enable-unsafe-swiftshader", "--disable-background-networking"]
                              + (["--use-angle=swiftshader"] if args.software_compositor else []))
        rows = []
        for _ in range(args.runs):
            for case in [(True, "webgl2", "zh-CN"), (False, "canvas2d", "en-US"), (True, "fallback", "zh-CN")]:
                rows.append(smoke(b, args, *case))
        (args.out / "metrics.json").write_text(json.dumps(dict(version=b.version, rows=rows), indent=2))
        b.close()
