"""Offline contact sheet of all hand-authored finale portraits at actual HUD sizes."""
from argparse import ArgumentParser
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = ArgumentParser()
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--chromium', default='/usr/bin/chromium')
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)
root = Path(__file__).resolve().parents[1]
origin = 'http://localhost/'
html = """<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box} body{margin:0;background:#0a111b;color:#9aafc4;font:600 12px monospace}
main{display:grid;grid-template-columns:repeat(4,1fr);gap:3px;margin:3px}
section{display:flex;align-items:center;justify-content:space-around;background:#172434;padding:5px 1px}
@media(max-width:760px){main{grid-template-columns:repeat(2,1fr)}section{padding:3px 0}}
</style><body><main></main></body>"""
errors = []
scripts = {origin + f:root/'src'/'render'/f for f in ['boss-portraits.js','chief-kinds.js']}

def intercept(route):
    url = route.request.url
    if url == origin:
        route.fulfill(content_type='text/html', body=html)
    elif url in scripts:
        route.fulfill(content_type='application/javascript', path=scripts[url])
    else:
        errors.append(url)
        route.abort()

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path=args.chromium,
        args=['--no-sandbox','--disable-background-networking','--disable-sync'])
    context = browser.new_context(offline=True, service_workers='block')
    context.route('**/*',intercept)
    page = context.new_page()
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
    page.goto(origin)
    for width,height,sizes in [(1248,568,[126,66,38,24]),(360,605,[66,38,24])]:
        page.set_viewport_size({'width':width,'height':height})
        result = page.evaluate("""async sizes=>{
          const {bossPortrait}=await import('/boss-portraits.js');
          const {CHIEFS,chiefId}=await import('/chief-kinds.js');
          const grid=document.querySelector('main');
          const marks=[];
          grid.replaceChildren();
          for(let stage=210;stage<=360;stage+=10){
            const section=document.createElement('section');
            section.append(String(stage));
            const kind=Object.values(CHIEFS).find(k=>chiefId(stage,k));
            for(const size of sizes){
              const start=performance.now();
              const icon=bossPortrait(document,stage,kind,size);
              marks.push(performance.now()-start);
              section.append(icon);
            }
            grid.append(section);
          }
          const ids=[...document.querySelectorAll('[id]')].map(el=>el.id);
          return {nodes:grid.querySelectorAll('*').length,files:performance.getEntriesByType('resource').length,
            unique:ids.length===new Set(ids).size,visible:[...grid.querySelectorAll('svg')].every(el=>{
              const r=el.getBoundingClientRect();
              return r.width>0&&r.x>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;
            }),marks:marks.slice(0,4)};
        }""", sizes)
        print(width, result)
        assert result['unique'] and result['visible']
        page.screenshot(path=args.out/('full.png' if width>760 else 'hud.png'))
    browser.close()
assert not errors,errors
