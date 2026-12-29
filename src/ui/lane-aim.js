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
  function release(code) {
    if (!key || (code && code!==key)) return;
    key=null;
    const previous=owner;
    owner=null;
    if (api.getState()===previous && previous.manualAim?.active) {
      const {x,y}=previous.manualAim;
      api.act('manualAim',{active:false,x,y});
    }
  }
  function press(code,state) {
    const i=bindings.findIndex(b=>b[0]===code);
    if (i<0 || !readEndlessLane(state) || state.phase!=='playing' || state.paused || state.hiddenPaused
      || (state.eliteRoulette && !state.eliteRoulette.resolved)) return false;
    owner=state;
    key=code;
    api.act('manualAim',{active:true,x:(i+.5)*ENDLESS_LANE_WIDTH,y:220});
    return true;
  }
  function update(state) {
    if (key && (owner!==state || !readEndlessLane(state))) release();
  }
  return {press,release,update};
}
