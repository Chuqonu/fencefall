"""Play a real UI run in an isolated Chromium context with all networking disabled.
Usage: python scripts/play-campaign.py --stage 201 --route breach --out artifacts/s201
"""
import argparse
import json
import os
from pathlib import Path
import runpy
from subprocess import check_output
import time
from playwright.sync_api import sync_playwright, TimeoutError as UiTimeout

ROOT = Path(__file__).resolve().parents[1]
context = runpy.run_path(str(ROOT / "scripts/check-browser.py"))["context"]
API = "window.__FENCEFALL_API__"


def synthetic(stage, lang, renderer, path=None, trial=False):
    if stage == 1 and not path and renderer == 'webgl2':
        return None
    if path:
        p = json.loads(Path(path).read_text())
        if p.get('format') == 'fencefall-save':
            p=p['profile']
    else:
        options = dict(highest=stage if trial else stage-1, selected=stage-1 if stage in (201,261,301) else stage, lang=lang, renderer=renderer)
        js = "import { buildLegacyProfile } from './scripts/simulation-fixtures.mjs'; " \
             + f"console.log(JSON.stringify(buildLegacyProfile({stage},{json.dumps(options)})))"
        p = json.loads(check_output(["node", "--input-type=module", "-e", js], cwd=ROOT))
    p["settings"]["renderer"] = renderer
    p["settings"]["language"] = p["language"] = lang
    return {"fencefall.v1.profile": p}


def choose(options, route):
    wanted = dict(breach=["gun_volley", "gun_burst", "gun_split_2", "gun_explosive", "gun_pierce"],
                  arc=["learn_thermobaric", "learn_dry_ice", "learn_electro_pierce", "gun_fire_bullet"],
                  guard=["learn_dry_ice", "learn_thermobaric", "learn_ice_storm", "gun_burst"])
    preferred = wanted.get(route, []) + ["learn_thermobaric", "learn_electro_pierce", "learn_dry_ice",
        "learn_fuel_bomb", "learn_cyclone", "gun_volley", "gun_burst", "gun_pierce", "gun_explosive"]
    def score(card):
        if card["id"] in preferred:
            return 300 - preferred.index(card["id"]) * 12
        return 24 * card["tier"] + (12 if card["skillId"] == "gun" else 0)
    return max(range(len(options)), key=lambda i: score(options[i]))


def state(page):
    return page.evaluate("""() => {
      const a=window.__FENCEFALL_API__, r=a.getState();
      return {screen:a.getUI().screen, phase:r?.phase, paused:r?.paused, runId:r?.runId,
        entry:a.getUI().entryPacing, approaching:!!r?.systems?.waves?.approach,
        stage:r?.stageNumber, seed:r?.seed, trial:r?.trial, speed:r?.speed, wave:r?.wave.current, t:r?.time, kills:r?.kills, wall:r?.fence.hp,
        overdrive:r?.overdrive.charge, uses:r?.overdrive.uses, cards:r?.draft?.options,
        roulette:!!r?.eliteRoulette, alive:r?.enemies.length, boss:r?.enemies.some(e=>e.isBoss),
        rule:r?.systems?.frontier?.rule, route:r?.metaStats.doctrine?.id,backend:getRenderStats().backend};
    }""")


def play(b, args):
    out = args.out
    out.mkdir(exist_ok=True, parents=True)
    mobile = not args.desktop
    fixture = synthetic(args.stage, args.lang, args.renderer, args.fixture, args.trial)
    page, errors = context(b, args.dist, mobile, args.lang, args.renderer, fixture, args.width, args.height, args.static)
    page.set_default_timeout(14000)
    tid = page.get_by_test_id
    events = []
    start = time.monotonic()
    def log(event, **kw):
        ev = {"event":event, "elapsed":round(time.monotonic()-start, 3), **kw}
        events.append(ev)
        print(json.dumps(ev, ensure_ascii=False),flush=True)
    def snap(name):
        page.screenshot(path=out/(name+".png"))
    def click(test_id):
        target = tid(test_id)
        if mobile:
            target.tap()
        else:
            target.click()
    def battle_control(test_id):
        try:
            (tid(test_id).tap if mobile else tid(test_id).click)(timeout=1000)
        except UiTimeout:
            # A new draft or roulette can supersede the speed/overdrive
            # button while the browser is checking whether it is clickable.
            curr = state(page)
            if curr["phase"] == "playing" and not curr["roulette"] and not curr["paused"]:
                log("late-input",control=test_id,wave=curr["wave"],t=curr["t"])
    try:
        snap("00-lobby")
        if args.stage in (201,261,301) and tid("btn-frontier-jump").count():
            click('btn-frontier-jump')
            assert page.evaluate(API+".getProfile().campaign.selectedStage") == args.stage
            snap("01-frontier")
        if args.portraits:
            icon=tid('stage-enemies').locator('.boss-portrait')
            assert icon.count()==1
            identity=icon.get_attribute('data-boss')
            kind=icon.get_attribute('data-icon')
            click('stage-enemy-'+kind)
            assert tid('enemy-intel-modal').locator('.boss-portrait').get_attribute('data-boss')==identity
            assert tid('boss-counter').is_visible()
            snap('01-boss-dossier')
            click('btn-close-modal-enemy')
            log('profile-face',identity=identity,kind=kind)
        if args.stage > 1:
            click("btn-quick-stages")
            snap("02-map")
            click("btn-close-modal-stages")
        if args.route:
            click("btn-tactics")
            click("route-"+args.route)
            snap("03-tactics")
            if tid("mod-0-1").is_enabled():
                click("mod-0-1")
            tid("link-page").select_option("0")
            snap("04-link")
            click("btn-tactics-apply")
            assert page.evaluate(API+".getProfile().doctrines.active") == args.route
            snap("05-ready")
        if args.plan:
            click('btn-builds')
            target = tid('plan-'+args.plan)
            if not target.count():
                for tab in ('evolution', 'combo'):
                    click('book-tab-'+tab)
                    while not target.count() and tid('btn-book-next').count() and tid('btn-book-next').is_enabled():
                        click('btn-book-next')
                    if target.count():
                        break
            click('plan-'+args.plan)
            snap('05a-plan')
            click('btn-plan-apply')
            assert page.evaluate(API+".getProfile().blueprints.targets["+json.dumps(args.route or "standard")+"]") == args.plan
            snap('05b-tracked')
        if args.trial:
            click('btn-frontier-records')
            snap("06-records")
            click("btn-record-trial-"+str(args.stage))
            snap("07-brief")
            if args.portraits:
                assert tid('trial-brief').locator('.boss-portrait').get_attribute('data-boss')==identity
            if args.track:
                click("track-"+args.track)
                assert tid("track-"+args.track).get_attribute("aria-pressed")=="true"
                snap("08-tracker")
            if args.review_route:
                assert args.seed is None
                def inventory():
                    return page.evaluate("""()=>{
                      const p=window.__FENCEFALL_API__.getProfile();
                      return {gems:p.gems,gear:p.gear,funds:p.currencies,styles:p.doctrines,
                              trials:p.campaign.frontierTrials,runs:p.settledRuns.length};
                    }""")
                before=inventory()
                click('trial-compare')
                tid('trial-compare').evaluate("e=>e.scrollIntoView({block:'start'})")
                route=args.review_route
                choices=page.locator('.ff-prize-route')
                assert choices.count()==4 and page.locator('button.ff-prize-route').count()==3
                assert inventory()==before
                wide=choices.evaluate_all("ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+2).length")
                assert not wide
                snap('08a-prizes')
                log('compare',rows=choices.all_inner_texts(),target=route)
                click('trial-choice-'+route)
                snap('08b-review')
                assert inventory()==before
                click('btn-source-stop' if route=='standard' else 'btn-tactics-apply')
                tid('trial-brief').wait_for()
                assert inventory()['styles']['active']==(None if route=='standard' else route)
                assert inventory()['runs']==before['runs'] and inventory()['funds']==before['funds']
                if args.track:assert tid("track-"+args.track).get_attribute('aria-pressed')=='true'
                click('trial-compare')
                assert 'is-current' in tid('trial-choice-'+route).get_attribute('class')
                tid('trial-choice-'+route).evaluate("e=>e.scrollIntoView({block:'center'})")
                snap('08c-switched')
                log('reviewed',expected=tid('trial-choice-'+route).inner_text())
                args.route=None if route=='standard' else route
        if args.menu_only:
            return
        if args.seed is None:
            click("btn-trial-start" if args.trial else "btn-start")
        else:
            # Reproducible comparisons enter through the controller. The default
            # unseeded mode above always uses the actual lobby/records button.
            if args.trial:
                click("trial-brief-close")
                click("frontier-records-close")
            assert page.evaluate("arg=>window.__FENCEFALL_API__.act('start',arg).ok",
                                 dict(seed=args.seed,trial=args.trial,stage=args.stage,**({'trialFocus':args.track} if args.track else {})))
        page.wait_for_function(API+".getUI().screen==='battle'")
        log("deployed", **state(page))
        assert state(page)["stage"] == args.stage
        assert state(page)["trial"] == args.trial
        if args.route or args.review_route:
            assert state(page)["route"] == args.route
        if args.track:
            assert page.evaluate(API+'.getState().systems.trialFocus')==args.track
        seen = set()
        card_count = 0
        grant_count = 0
        input_count = 0
        shown_chain = False
        while time.monotonic()-start < 450:
            page.wait_for_timeout(230)
            s = state(page)
            if s["screen"] == "results":
                page.wait_for_timeout(1100)
                snap("90-result")
                summary = page.evaluate("""() => { const a=window.__FENCEFALL_API__, r=a.getState(),p=a.getProfile();
                  return {kills:r.kills,phase:r.phase,time:r.time,hp:r.fence.hp,skills:r.learnedSkills,upgrades:r.upgrades,
                    score:r.skillDamage,stats:r.stats,doctrine:r.settlement.doctrine,coins:r.settlement.coins,
                    trial:r.settlement.trial,frontier:r.settlement.frontier,marks:p.campaign.frontierMedals,
                    seals:p.campaign.frontierTrials,mastered:r.settlement.masteredCards,
                    next:p.campaign.selectedStage,highest:p.campaign.highestCleared,ledger:p.settledRuns.length,
                    renderer:getRenderStats()}; }""")
                log("results",summary=summary,picks=card_count,inputs=input_count,crates=grant_count)
                if args.trial:
                    tid("trial-feats-result").evaluate("e=>e.scrollIntoView({block:'center'})")
                    snap("90a-feats")
                    log("feats",text=tid("trial-feats-result").inner_text())
                if args.collect:
                    def funds():
                        return page.evaluate("""() => {
                            const p=window.__FENCEFALL_API__.getProfile();
                            return {...p.currencies,gear:p.gear.bag.length,gems:p.gems.bag.length};
                        }""")
                    def pending():
                        return page.evaluate("""() => {
                            const p=window.__FENCEFALL_API__.getProfile();
                            return {chests:p.campaign.claimedChapterChests,
                              keys:p.campaign.claimedStageKeys,missions:p.claimedMissions};
                        }""")
                    before=funds()
                    ready=tid("btn-collect-ready")
                    ready.evaluate("e=>e.scrollIntoView({block:'center'})")
                    snap("90b-ready")
                    click("btn-collect-ready")
                    snap("90c-review")
                    expected=page.locator('[data-claim]').evaluate_all("""a=>Object.fromEntries(
                        a.map(e=>[e.dataset.claim,Number(e.dataset.value)]))""")
                    click("btn-claim-cancel")
                    assert funds()==before
                    click("btn-collect-ready")
                    click("btn-claim-confirm")
                    tid("claim-review").wait_for(state="detached")
                    paid=funds()
                    assert all(paid[k]-before[k]==expected.get(k,0) for k in before),(before,paid,expected)
                    ledger=pending()
                    if args.endless:
                        # Only the two disposable game slots in this isolated profile.
                        packet=page.evaluate("""()=>Object.fromEntries(['fencefall.v1.profile','fencefall.v1.run']
                            .map(k=>[k,JSON.parse(localStorage.getItem(k))]))""")
                        (out/"victory-slots.json").write_text(json.dumps(packet,ensure_ascii=False))
                    snap("90d-paid")
                    page.reload()
                    click("btn-last-report")
                    assert paid==funds() and pending()==ledger
                    assert not ready.count()
                    snap("90e-reloaded")
                    log("paid",before=before,expected=expected,paid=paid,
                        receipts={k:len(v) for k,v in ledger.items()})
                if args.endless and summary["phase"]=="victory":
                    page.evaluate("""() => {
                      window.__transition=[];
                      const from=performance.now();
                      function watch(){
                        const a=window.__FENCEFALL_API__,s=a.getState();
                        const mark=[Math.round(performance.now()-from),a.getUI().screen,s.phase,s.wave.current,Number(s.time.toFixed(3))];
                        if(window.__transition.length<300)window.__transition.push(mark);
                        if (s.wave.current<21 && performance.now()-from<25000) requestAnimationFrame(watch);
                      }
                      document.querySelector('[data-testid=btn-endless]').addEventListener('click',()=>requestAnimationFrame(watch),{once:true});
                    }""")
                    click("btn-endless")
                    log("endless-pressed")
                    page.wait_for_function(API+".getState().wave.current>=21",timeout=25000)
                    log("first-endless-frame",trace=page.evaluate("window.__transition"))
                    page.wait_for_timeout(650)
                    snap("91-endless")
                    log("endless",**state(page))
                return
            if s["phase"] in ("defeat","victory","abandon"):
                continue
            if s["cards"]:
                idx = choose(s["cards"],args.route or s.get("route"))
                if args.follow_opener and not card_count:
                    lead=page.locator('.ff-choice[data-opener="true"]')
                    lead.first.wait_for(timeout=6500)
                    assert lead.count()==1
                    idx=int(lead.get_attribute("data-index"))
                    log('opening-tip',card=lead.get_attribute('data-card-id'),why=tid('draft-guide').inner_text())
                if args.plan:
                    if tid("focus-draft").count():
                        before = page.evaluate(API+".getState().rerollsLeft")
                        snap(f"11-before-{before}")
                        click("focus-draft")
                        page.wait_for_function("(n)=>window.__FENCEFALL_API__.getState().rerollsLeft === n-1",arg=before)
                        page.locator(".ff-choice.is-tracked").first.wait_for()
                        s = state(page)
                        snap(f"12-focus-{before}")
                    if page.locator(".ff-choice.is-tracked").count():
                        idx = int(page.locator(".ff-choice.is-tracked").first.get_attribute("data-index"))
                if args.chain and tid('toggle-chain').count() and tid('toggle-chain').get_attribute('aria-pressed') == 'false':
                    click('toggle-chain')
                    page.locator('.ff-choice[data-chain]').first.wait_for()
                if card_count in (0,3,13):
                    snap("10-draft-%02d"%card_count)
                extras=tid('chain-extras-'+str(idx)).locator('.ff-chain-line').evaluate_all('(els)=>els.map(el=>el.dataset.cardId)')
                if extras and not shown_chain:
                    snap('15-chain')
                    shown_chain=True
                input_count+=1
                card_count+=1+len(extras)
                log("draft",wave=s["wave"],t=s["t"],card=s["cards"][idx]["id"],extra=extras,offered=[x["id"] for x in s["cards"]])
                if mobile:
                    click(f"draft-choice-{idx}")
                else:
                    page.keyboard.press(str(idx+1))
                continue
            if s["roulette"]:
                if grant_count == 0:
                    snap("30-roulette")
                log("roulette",wave=s["wave"],rolls=page.evaluate(API+".getState().eliteRoulette.rolls"))
                grant_count+=1
                click("btn-claim-roulette")
                continue
            if s["paused"]:
                click("btn-pause-resume")
                continue
            if args.track and "track" not in seen and s["phase"]=="playing" and s["t"]>.1:
                battle_control("btn-pause")
                if not state(page)["paused"]:
                    continue
                seen.add("track")
                def focused():
                    return page.evaluate(API+".getState().systems.trialFocus")
                assert focused()==args.track
                snap("08a-pause")
                click("btn-trial-switch")
                assert focused()!=args.track
                click("btn-trial-switch")
                assert focused()==args.track
                click("btn-pause-resume")
                continue
            # At 3x on a software GPU, even the screenshot may span most
            # of the approach. Use the normal speed control before the boss.
            if args.portraits and s["wave"]>=19 and s["speed"]>1:
                if mobile:battle_control("btn-speed-cycle")
                else:page.keyboard.press("1")
                continue
            if s["wave"] not in seen:
                seen.add(s["wave"])
                log("wave",**s)
                if s["wave"] in [1,5,12,18,20]:
                    snap(f"20-wave-{s['wave']:02d}")
            if s["approaching"] and "warning" not in seen:
                seen.add("warning")
                log("warning",**s)
                snap("80-approach")
            if s["boss"] and "boss" not in seen:
                log("boss",**s)
                snap("81-boss")
                if args.portraits:
                    icon=tid('hud-boss-banner').locator('.boss-portrait')
                    assert icon.is_visible() and state(page)['screen']=='battle'
                    assert icon.get_attribute('data-boss')==identity
                    log('hud-face',identity=identity,kind=icon.get_attribute('data-icon'))
                seen.add("boss")
            if s["overdrive"] >= 100:
                if mobile:
                    if tid("btn-overdrive").is_enabled():
                        battle_control("btn-overdrive")
                else:
                    page.keyboard.press("e")
            if s["speed"] < 3 and not args.real_time and s["t"] > 2 and (not args.portraits or s["wave"]<19):
                if mobile:
                    battle_control("btn-speed-cycle")
                else:
                    page.keyboard.press("3")
        raise AssertionError("UI failed to reach a terminal result")
    except Exception as exc:
        log("failed",message=str(exc),errors=errors)
        try:
            log('diagnose',status=state(page),trace=page.evaluate("window.__transition"))
            print(page.locator("body").inner_text(timeout=3000)[-1100:],flush=True)
            if not isinstance(exc,UiTimeout) or "screenshot" not in str(exc):
                snap("failure")
        except Exception as diagnostic:
            print("Diagnostic capture failed",str(diagnostic)[:300],flush=True)
        raise
    finally:
        (out/"play.json").write_text(json.dumps({"events":events, "errors":errors},indent=2,ensure_ascii=False))
        page.context.close()
        assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--stage", type=int, default=1)
    parser.add_argument("--out", type=Path, default=ROOT / "artifacts/play")
    parser.add_argument("--lang", default="zh", choices=["zh","en"])
    parser.add_argument("--route", choices=["breach","arc","guard"])
    parser.add_argument("--renderer", default="webgl2", choices=["webgl2","canvas2d"])
    parser.add_argument("--review-route",choices=["breach","arc","guard","standard"])
    parser.add_argument("--fixture")
    parser.add_argument("--seed", type=int)
    parser.add_argument("--plan")
    parser.add_argument("--width", type=int)
    parser.add_argument("--height", type=int)
    parser.add_argument("--track",choices=["mastery","counter"])
    for flag in ("portraits","follow-opener","collect","desktop","static","real-time","menu-only","endless","trial","chain"):
        parser.add_argument("--"+flag, action="store_true")
    args = parser.parse_args()
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv("CHROMIUM","/usr/bin/chromium"),
                            args=["--enable-unsafe-swiftshader","--disable-background-networking"])
        play(b,args)
        b.close()
