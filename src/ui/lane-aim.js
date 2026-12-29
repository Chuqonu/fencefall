import { getRematchStatus } from '../systems/rematch.js';
import { ENDLESS_LANE_WIDTH, readEndlessLane } from '../data/frontier-signals.js';

const bindings=[
  ['ArrowLeft','←','左侧','left'],
  ['ArrowUp','↑','中路','center'],
  ['ArrowRight','→','右侧','right'],
];

export function signalHint(lane,lang,keyboard=false) {
  const [,key,zh,en]=bindings[Math.floor(lane.x/ENDLESS_LANE_WIDTH)];
  const amount=Math.floor(lane.progress*100);
  const bound=keyboard?' '+key:'';
  return lang==='zh'
    ?'按住'+zh+bound+(amount?' '+amount+'%':' 或超载')
    :'Hold '+en+bound+(amount?' '+amount+'%':' or Overdrive');
}

// A direction acts like holding a pointer in that third of the street. No
// auto-targeting, no simulated ticks and no interception outside the warning.
// The active key owns the aim only until a pointer or another arrow takes over.
export function createLaneKeys(api) {
  let key=null;
  let owner=null;
  let signal=null;
  let sweepSide=null;
  function release(code) {
    if (!key || (code && code!==key)) return;
    key=null;
    signal=null;
    sweepSide=null;
    const previous=owner;
    owner=null;
    if (api.getState()===previous && previous.manualAim?.active) {
      const {x,y}=previous.manualAim;
      api.act('manualAim',{active:false,x,y});
    }
  }
  function press(code,state) {
    const i=bindings.findIndex(b=>b[0]===code);
    if (i<0 || !state || state.phase!=='playing' || state.paused || state.hiddenPaused
      || (state.eliteRoulette && !state.eliteRoulette.resolved)) return false;
    const current=state.systems?.rematch?.active;
    // A direction can follow a moving *lane*, never an enemy. A second
    // press is still needed to cross a relay or start another pickup.
    const side=i===0?0:1;
    const mission=current&&i!==1?getRematchStatus(state):null;
    const supply=mission?.active?.offers[side];
    if(!supply&&!readEndlessLane(state))return false;
    owner=state;
    signal=current||null;
    sweepSide=mission?.kind==='sweep'?side:null;
    key=code;
    const x=supply?supply.x:(i+.5)*ENDLESS_LANE_WIDTH;
    api.act('manualAim',{active:true,x,y:supply?supply.y:220});
    return true;
  }
  function update(state) {
    if(!key)return;
    if(owner!==state||state.paused||state.hiddenPaused||state.phase!=='playing'||
        (signal?signal!==state.systems?.rematch?.active:!readEndlessLane(state)))return release();
    if(sweepSide===null||!state.manualAim?.active)return;
    const tag=signal.tags[sweepSide];
    if(Math.abs(tag.x-state.manualAim.x)>=2)
      api.act('manualAim',{active:true,x:tag.x,y:tag.y});
  }
  return {press,release,update};
}
