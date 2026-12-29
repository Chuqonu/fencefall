/** Secondary two-dimensional aiming surface for short, wide screens.
 * The map shows the same world coordinates sent to setManualAim. Camera
 * perspective belongs to the main canvas and does not affect this surface.
 */
import {ARENA} from '../shared.js';
import {getFrontierMarkers} from '../data/frontier-restart-signals.js';
import {getRematchStatus} from '../systems/rematch.js';
import {supplyColors} from './rematch-field.js';
import {readEndlessLane} from '../data/frontier-signals.js';
import {h} from './controls.js';

const fade='#456377';
const marker='#fcbe48';
const clip=n=>Math.min(1,Math.max(0,n));

export function mapAimPoint(rect,x,y) {
  if(!rect || !(rect.width>0 && rect.height>0) ||
      ![rect.left,rect.top,rect.width,rect.height,x,y].every(Number.isFinite))return null;
  return {
    x:Math.round(ARENA.width*clip((x-rect.left)/rect.width)),
    y:Math.round(ARENA.fenceY*clip((y-rect.top)/rect.height)),
  };
}

function mapGrid(ctx,w,h,warning) {
  ctx.fillStyle='#0b181f';
  ctx.fillRect(0,0,w,h);
  if(warning) {
    ctx.fillStyle='#5e2629';
    const x=warning.x*w/ARENA.width-w/6;
    ctx.fillRect(x,0,w/3,h);
    ctx.strokeStyle='#995a46';
    ctx.lineWidth=1;
    ctx.beginPath();
    for(let i=-w/3;i<h;i+=16) {
      ctx.moveTo(x+Math.max(0,-i),Math.max(0,i));
      ctx.lineTo(x+Math.min(h-i,w/3),Math.min(h,i+w/3));
    }
    ctx.stroke();
    ctx.fillStyle='#ffae65';
    ctx.fillRect(x,h-4,w/3*clip(warning.progress),4);
  }
  ctx.fillStyle='#19303a';
  for(let y=1;y<4;y++)ctx.fillRect(0,Math.floor(y*h/4),w,1);
  ctx.fillStyle=fade;
  for(let i=1;i<=2;i++)ctx.fillRect(Math.floor(i*w/3),0,1,h);
  ctx.fillStyle='#5195a6';
  ctx.fillRect(0,h-2,w,2);
  ctx.fillStyle='#82e8ff';
  ctx.fillRect(w/2-7,h-5,14,5);
}

function missionMarkers(ctx,state,w,h) {
  const sx=w/ARENA.width,sy=h/ARENA.fenceY;
  if(state.systems?.rematch?.active) {
    const active=getRematchStatus(state)?.active;
    for(const offer of active?.offers||[]) {
      const color=supplyColors[offer.id];
      const width=2*offer.radius*sx,x=offer.x*sx,edge=x-width/2;
      ctx.fillStyle=color+(offer.ready?'38':'0d');
      ctx.fillRect(edge,0,width,h);
      ctx.fillStyle=color+(offer.ready?'ee':'5b');
      ctx.fillRect(edge,0,width,3);
      ctx.fillRect(edge,h-5,width*offer.progress,5);
      ctx.fillRect(x-3,h*.55-3,6,6);
    }
    return;
  }
  if(!state.systems?.frontier||state.endless||state.stageNumber<301)return;
  for(const item of getFrontierMarkers(state)) {
    if(item.x<0||item.x>ARENA.width||item.y<0||item.y>ARENA.fenceY)continue;
    const x=item.x*sx,y=item.y*sy;
    ctx.fillStyle='#071721';
    ctx.fillRect(x-6,y-6,12,12);
    if(item.kind==='ally') {
      ctx.fillStyle='#82ffc2';
      ctx.fillRect(x-5,y-1.5,10,3);
      ctx.fillRect(x-1.5,y-5,3,10);
    } else if(item.kind==='objective') {
      ctx.strokeStyle='#72e6fc';ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.stroke();
    } else {
      ctx.fillStyle=marker;
      ctx.fillRect(x-3,y-3,6,6);
      ctx.strokeStyle=marker;ctx.lineWidth=1.5;ctx.beginPath();
      ctx.moveTo(x,y-8);ctx.lineTo(x+8,y);ctx.lineTo(x,y+8);ctx.lineTo(x-8,y);
      ctx.closePath();ctx.stroke();
    }
  }
}

function paint(ctx,state,w,h) {
  mapGrid(ctx,w,h,state.endless?readEndlessLane(state):null);
  const sx=w/ARENA.width,sy=h/ARENA.fenceY;
  for (const e of state.enemies) {
    if(!e || e.dead || e.burrowed || !(e.hp>0) || !Number.isFinite(e.x) ||
        !Number.isFinite(e.y) || e.y<0 || e.y>ARENA.fenceY || e.x<0 || e.x>ARENA.width)continue;
    const x=e.x*sx,y=e.y*sy;
    const large=e.isBoss||e.frontierPriority;
    const r=large?4:e.isElite?3:2;
    ctx.fillStyle=large?marker:e.isElite?'#ff8799':e.layer==='air'?'#b6c4ff':'#ffbfae';
    ctx.fillRect(Math.round(x)-r,Math.round(y)-r,r*2,r*2);
    if(large) {
      ctx.lineWidth=1.5;
      ctx.strokeStyle=marker;
      ctx.beginPath();
      ctx.moveTo(x-8,y);
      ctx.lineTo(x,y-8);ctx.lineTo(x+8,y);ctx.lineTo(x,y+8);ctx.closePath();ctx.stroke();
    }
  }
  missionMarkers(ctx,state,w,h);
  const a=state.manualAim;
  if(a?.active) {
    const x=a.x*sx,y=a.y*sy;
    ctx.strokeStyle='#9bebff';
    ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(w/2,h);ctx.lineTo(x,y);ctx.stroke();
    ctx.beginPath();
    ctx.arc(x,y,10,0,2*Math.PI);
    ctx.moveTo(x-14,y);ctx.lineTo(x+14,y);
    ctx.moveTo(x,y-14);ctx.lineTo(x,y+14);
    ctx.lineWidth=2;ctx.stroke();
  }
}

export function createAimMap(doc) {
  const surface=h(doc,'canvas',{className:'ff-map-surface','data-testid':'aim-map',width:1,height:1});
  const title=h(doc,'b');
  const bonus=h(doc,'span');
  const tip=h(doc,'p',{className:'ff-map-tip'});
  const root=h(doc,'aside',{className:'ff-aim-map','data-testid':'aim-map-card'},[
    tip,h(doc,'div',{className:'ff-map-caption'},[title,bonus]),surface,
  ]);
  let ctx=null,dirty=true,lang=null,lastTime=-Infinity,lastRun=null,lastActive=false;
  let w=0,hgt=0,legend='';
  function resize() {dirty=true;}
  function update(state,locale,now) {
    if(!state||state.phase!=='playing'||state.hiddenPaused||state.paused||(state.eliteRoulette&&!state.eliteRoulette.resolved))return;
    if(dirty || lastRun!==state.runId) {
      dirty=false;
      lastRun=state.runId;
      lastTime=-Infinity;
      w=surface.clientWidth;
      hgt=surface.clientHeight;
      // No 2D context and no enemy scan on hidden maps.
      if(!(w>0 && hgt>0))return;
      const scale=Math.min(2,doc.defaultView?.devicePixelRatio||1);
      surface.width=Math.round(w*scale);
      surface.height=Math.round(hgt*scale);
      ctx=surface.getContext('2d',{alpha:false});
      ctx?.setTransform(surface.width/w,0,0,surface.height/hgt,0,0);
    }
    if(!ctx||!w||!hgt)return;
    const active=!!state.manualAim?.active;
    const kind=state.systems?.rematch?'supply':state.stageNumber>=301&&!state.endless?'front':'ordinary';
    if(lang!==locale || active!==lastActive || legend!==kind) {
      legend=kind;
      lang=locale;
      const zh=lang==='zh';
      title.textContent=active?(zh?'松开转自动':'Release for auto'):(zh?'按住瞄准':'Hold to aim');
      bonus.textContent=zh?'暴击 +15%':'+15% crit';
      tip.textContent=kind==='supply'?(zh?'按住光带收取补给，松开恢复自动射击。':'Hold a lit band to take a supply. Release for auto-aim.'):
        kind==='front'?(zh?'金框为目标，蓝圈为设施，绿十字为友方或已选线路。':'Gold marks targets, cyan rings mark objectives, green crosses mark allies or a chosen route.'):
        zh?'亮点是敌人，金框标记首领和重点目标。松开恢复自动射击。':
        'Dots are enemies. Gold marks bosses and priority targets. Release to resume auto-aim.';
      surface.setAttribute('aria-label',title.textContent+' · '+bonus.textContent);
    }
    if(active===lastActive && now-lastTime<(active?16:42))return;
    lastActive=active;
    lastTime=now;
    root.classList.toggle('is-aiming',active);
    paint(ctx,state,w,hgt);
  }
  return {root,surface,resize,update};
}
