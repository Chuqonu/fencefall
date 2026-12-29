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
  function release(code) {
    if (!key || (code && code!==key)) return;
    key=null;
    signal=null;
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
    // Snapshot the beacon at the key press. Moving lanes still require
    // timing. A held key never follows a target or the next signal.
    const supply=current&&i!==1?getRematchStatus(state)?.active?.offers[i===0?0:1]:null;
    if(!supply&&!readEndlessLane(state))return false;
    owner=state;
    signal=current||null;
    key=code;
    const x=supply?supply.x:(i+.5)*ENDLESS_LANE_WIDTH;
    api.act('manualAim',{active:true,x,y:supply?supply.y:220});
    return true;
  }
  function update(state) {
    if(key&&(owner!==state||(signal?signal!==state?.systems?.rematch?.active:!readEndlessLane(state))))release();
  }
  return {press,release,update};
}
