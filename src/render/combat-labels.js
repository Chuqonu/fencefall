// One logical pixel grid shared by both combat HUDs. Keep the near gate,
// skill strip and top notices free of floating numbers.
import { ARENA, clamp } from '../shared.js';
import { projectPoint } from './camera3d.js';
import { stagePoint } from './viewport.js';

export function overlaySize(view) {
  // The adaptive 3D buffer can be as small as 0.72x when rendering on the
  // CPU. Text needs one physical pixel per CSS pixel even at that setting.
  const dpr = Math.max(1, view.dpr || 1);
  return {
    width: Math.min(4096, Math.max(1, Math.round(view.cssWidth * dpr))),
    height: Math.min(4096, Math.max(1, Math.round(view.cssHeight * dpr))),
  };
}

// Most resistance messages originate at the same boss. Coalesce those in
// the same screen region for one second, while allowing independent lanes.
const DELAYS = Object.freeze({
  immune: 1, resist: 1, wall_immune: 1, deflect: 1, weak: .55, heal: .55, enrage: 1.32,
  frozen: .55, paralyze: .55, teleport: .55, shield_break: .78,
  reaction_catalyst:.37, reaction_shatter:.37, reaction_steam:.37,
});

export function admitFeedback(recent, tag, sx, sy, seconds) {
  if (!Object.hasOwn(DELAYS, tag)) return true;
  const interval = DELAYS[tag];
  for (const last of recent) {
    if (last.tag === tag && seconds >= last.at && seconds - last.at < interval
      && Math.abs(sx-last.sx) < 82 && Math.abs(sy-last.sy) < 67) return false;
  }
  if (recent.length >= 32) recent.shift();
  recent.push({tag, sx, sy, at:seconds});
  return true;
}

export function reserveThreat(slots, x, top, bottom, width, boss) {
  if (!boss && slots.length >= (slots.some(p=>p.horizon)?4:3)) return;
  slots.push({
    sx:x, sy:(top+bottom)*.5,
    w:Math.max(14,width*.5)+5, h:Math.max(10,(bottom-top)*.5)+6,
    boss, reserved:true,
  });
}

// Far squads are only 10–20 CSS pixels tall. Keep their occupied strip
// clear even when the first hit in a wave is a crit. Merge neighbouring
// silhouettes into one reserve so the budget stays bounded on large waves.
export function reserveHorizon(slots,x,barY,foot,width) {
  if (foot<74 || barY>150 || !Number.isFinite(x+barY+foot+width)) return;
  const radius=clamp(width*.72,11,24);
  const left=x-radius, right=x+radius;
  const top=Math.max(72,barY-3),bottom=Math.min(174,foot+3);
  const old=slots.find(p=>p.horizon);
  if (!old) {
    slots.push({sx:x,sy:(top+bottom)*.5,w:radius,h:(bottom-top)*.5,horizon:true,reserved:true});
    return;
  }
  const loX=Math.min(left,old.sx-old.w),hiX=Math.max(right,old.sx+old.w);
  const loY=Math.min(top,old.sy-old.h),hiY=Math.max(bottom,old.sy+old.h);
  old.sx=(loX+hiX)*.5;
  old.w=(hiX-loX)*.5;
  old.sy=(loY+hiY)*.5;
  old.h=(hiY-loY)*.5;
}

export function labelWidth(text,px) {
  let width=0;
  for(const c of text) width+=(c.charCodeAt(0)>255 ? 1 : c==='.' ? .36 : .70)*px;
  return width;
}

// Keep the top notices, skill controls and living bosses unobstructed.
// Numbers normally rise where they land. Shift a boss hit to its nearer
// shoulder, or to the other shoulder if obscured by the combo counter.
export function placeNumber(placed, x, y, width, height, combo = false) {
  if (placed.length >= 12 || ![x, y, width, height].every(Number.isFinite)) return null;
  const w = clamp(width * .5 + 2, 6, 74);
  const h = clamp(height * .5 + 1, 6, 14);
  const top = placed.some(p=>p.boss) ? 114 : 74;
  const baseY = clamp(y,top+h,ARENA.fenceY-h);
  if (baseY<255) {
    let nearby=0;
    for(const p of placed) {
      if (!p.reserved && Math.abs((p.sourceX??p.sx)-x)<59 && Math.abs((p.sourceY??p.sy)-baseY)<46) nearby++;
    }
    if (nearby>=2) return null;
  }
  const mask = placed.find(p => p.reserved && Math.abs(x-p.sx)<p.w+w && Math.abs(baseY-p.sy)<p.h+h+3);
  const n = mask ? 2 : 1;
  const sign = mask && x<mask.sx ? -1 : 1;
  for (let k=0; k<n; k++) {
    const anchor = mask ? mask.sx + (k ? -1 : 1) * sign * (mask.w+w+2) : x;
    const sx = Math.round(clamp(anchor, (baseY < 354 ? 53 : 3) + w, ARENA.width - 3 - w));
    for (let i = 0; i < 3; i++) {
      const sy = Math.round(baseY + (i === 0 ? 0 : i === 1 ? -1 : 1) * Math.max(16, h * 2));
      if (sy - h < top-.5 || sy + h > ARENA.fenceY) continue;
      if (combo && sx + w > 256 && sy + h > 115 && sy - h < 154 && !placed.some(p=>p.streak)) continue;
      if (placed.some(p => Math.abs(p.sx - sx) < p.w + w && Math.abs(p.sy - sy) < p.h + h)) continue;
      const slot = {sx, sy, w, h, sourceX:x, sourceY:baseY};
      placed.push(slot);
      return slot;
    }
  }
  return null;
}

// Segments show remaining armour, adapted hits or salvo progress, with
// a distinct crosshair around the enemy currently preparing an attack.
const THREATS = Object.freeze({
  convoy: ['#ffd169', 12], tide: ['#63ffe0', 1], relay: ['#ef9aff', 4],
  siege: ['#ff955c', 12], molten: ['#ffbe4b', 12],
  rescue:['#ffbf61',4], refraction:['#89fcff',4],
  tether:['#ffa865',1], beacon:['#6afdea',6], rail:['#ff9354',3], citadel:['#ffe77e',4],
});

export function drawLeaderGauge(ctx, enemy, x, y, width, time, reduced) {
  if (!enemy.frontierPriority && !(enemy.frontierStacks > 0)) return;
  const drill = enemy.counterUntil>time;
  const id = enemy.frontierRule || enemy.frontier;
  const style = THREATS[id];
  if (!style && !enemy.frontierPriority) return;
  const urgent = Number.isFinite(enemy.frontierDue) && enemy.frontierDue > time
    && enemy.frontierDue - time < 1.35;
  const dawn=enemy.pose?.dawn;
  const color = urgent ? '#ff6659' : dawn?.pursuing ? '#fff4ad' : style?.[0] || '#ffb967';
  const max = drill ? 3 : enemy.pose?.rescue ? enemy.pose.rescue.need : dawn ? dawn.cost : id === 'convoy' && !enemy.isBoss ? 8 : style?.[1] || 1;
  const count = clamp(drill ? 3-(enemy.counterHits || 0) : Math.ceil(enemy.frontierStacks || 0),0,max);
  const w = Math.max(32,Math.round(width));
  const left = Math.round(x - w/2);
  const top = Math.max(4,Math.round(y));
  ctx.save();
  if (count) {
    ctx.fillStyle = 'rgba(4,8,20,.94)';
    ctx.fillRect(left-1,top-1,w+2,5);
    for(let i=0;i<max;i++) {
      const x0 = Math.round(w*i/max);
      const x1 = Math.round(w*(i+1)/max);
      ctx.fillStyle = i<count ? color : '#41495e';
      ctx.fillRect(left+x0,top,Math.max(1,x1-x0-1),3);
    }
  }
  if (dawn?.active) {
    const pixels=Math.max(1,Math.round(w*(1-dawn.charge)));
    ctx.fillStyle='#161a20';
    ctx.fillRect(left-1,top+3,w+2,2);
    ctx.fillStyle=urgent?'#ff9a7e':'#fff8e8';
    ctx.fillRect(left,top+4,pixels,1);
  }
  if (enemy.frontierPriority && typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function') {
    const offset = reduced ? 0 : Math.sin(time * (urgent ? 11 : 6)) * 1.15;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#211724';
    ctx.lineWidth = 1.4;
    for (const side of [-1,1]) {
      const tx = left + (side < 0 ? 0 : w) + side * (4+offset);
      ctx.beginPath();
      ctx.moveTo(tx,top+2);
      ctx.lineTo(tx+side*5.2,top-2.2);
      ctx.lineTo(tx+side*5.2,top+6.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Aiming marks follow each projectile's actual velocity. Three direction
// chevrons are enough for dense salvos. The numerical damage is shown by
// wall_hit only if a shield or deflection did not stop the shot.
export function incomingLanes(state) {
  const result=[];
  if (!Array.isArray(state?.projectiles)) return result;
  for (const p of state.projectiles) {
    if (p?.owner!=='enemy' || !(p.vy>0) || !Number.isFinite(p.x)
      || !Number.isFinite(p.y) || !Number.isFinite(p.vx) || !Number.isFinite(p.vy)) continue;
    const eta=(ARENA.fenceY-p.y)/p.vy;
    if (!(eta>0 && eta<1.6) || p.life<eta) continue;
    const x=clamp(p.x+p.vx*eta, 8, ARENA.width-8);
    const existing=result.find(m=>Math.abs(m.x-x)<35);
    if (existing) {
      if (eta<existing.eta) {existing.eta=eta; existing.x=x;}
      continue;
    }
    if (result.length<3) result.push({x,eta});
    else {
      let furthest=result[0];
      for(const m of result) if(m.eta>furthest.eta) furthest=m;
      if (eta<furthest.eta) {furthest.eta=eta; furthest.x=x;}
    }
  }
  return result;
}

export function drawIncomingLanes(ctx,state,reduced) {
  if (typeof ctx?.beginPath!=='function' || typeof ctx?.stroke!=='function') return;
  const incoming=incomingLanes(state);
  if (!incoming.length) return;
  ctx.save();
  ctx.lineJoin='round';
  for(const lane of incoming) {
    const pin=projectPoint(lane.x,ARENA.fenceY);
    const x=clamp(pin.sx,13,ARENA.width-13);
    const ready=1-clamp(lane.eta,0,1);
    const y=pin.sy-(reduced ? 4 : 2+5*(1-ready));
    const color=lane.eta<.32 ? '#ff564d' : '#ffa138';
    const spread=6.5+5*(1-ready);
    ctx.fillStyle='rgba(26, 10, 19, .82)';
    ctx.fillRect(x-spread-1,pin.sy-1,spread*2+2,4);
    ctx.fillStyle=color;
    ctx.fillRect(x-spread,pin.sy,spread*2,2);
    ctx.beginPath();
    ctx.moveTo(x-5.54,y-6);
    ctx.lineTo(x,y-1.32);
    ctx.lineTo(x+5.54,y-6);
    ctx.strokeStyle='#270f1e';
    ctx.lineWidth=4.28;
    ctx.stroke();
    ctx.strokeStyle=lane.eta<.32 ? '#ffec94' : color;
    ctx.lineWidth=2.14;
    ctx.stroke();
  }
  ctx.restore();
}

// The DOM HUD already owns the boss name, resistances and health. Use
// only the skyline for the short, skippable approach cue and point at
// the actual lane. It ends immediately if the boss has already spawned.
export function drawApproachWarning(ctx, state, intro, now, reduced, lang, tf) {
  if (!intro || intro.skipped || !state.preview || state.wave?.bossSpawned
    || state.phase!=='playing' || typeof ctx?.beginPath!=='function') return false;
  const t=(now-intro.at)/(intro.duration || 1500);
  if (t<0 || t>=1) return false;
  const opacity=clamp(t*10+.42,0,1) * clamp((1-t)*5,0,1);
  const drift=reduced ? 0 : Math.cos(t*Math.PI*4)*2;
  const low=tf?.headerTop>=31;
  const center=low ? 73 : ARENA.width*.5;
  const width=lang==='zh' ? 96 : low ? 111 : 131;
  const y=low ? 579 : 43;
  const e=state.preview;
  const source=projectPoint(e.x,e.y+e.radius,0,true);
  const point=tf ? stagePoint(source.sx,source.sy,tf) : source;
  ctx.save();
  ctx.globalAlpha=opacity;
  ctx.fillStyle='rgba(26,9,20,.91)';
  ctx.fillRect(center-width*.5,y-10,width,20);
  ctx.fillStyle='#ff7165';
  ctx.fillRect(center-width*.5,y-10,width,1.41);
  ctx.fillRect(center-width*.5,y+9,width,1.2);
  if (typeof ctx.fillText==='function') {
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.font='900 11px system-ui, sans-serif';
    ctx.fillStyle='#ffdec7';
    ctx.fillText(lang==='zh' ? '首领接近' : 'BOSS INCOMING',center,y+.44,width-8);
  }
  for (const d of [-1,1]) {
    const tx=point.sx+d*(25+drift);
    const ty=clamp(point.sy-13,Math.max(76,(tf?.headerTop||0)+8),178);
    ctx.beginPath();
    ctx.moveTo(tx,ty);
    ctx.lineTo(tx+d*7.13,ty-4.4);
    ctx.lineTo(tx+d*7.13,ty+4.4);
    ctx.closePath();
    ctx.fillStyle='#ff9c62';
    ctx.fill();
    ctx.strokeStyle='#511f29';
    ctx.lineWidth=1.18;
    ctx.stroke();
    for (let i=0;i<(low?1:3);i++) {
      const edge=center+d*(width*.5+5+i*6);
      ctx.beginPath();
      ctx.moveTo(edge,y-8);
      ctx.lineTo(edge+d*3.7,y-8);
      ctx.lineTo(edge+d*6.71,y+8);
      ctx.lineTo(edge+d*3.08,y+8);
      ctx.closePath();
      ctx.fillStyle=i===0 ? '#ffc34e' : '#ed4d41';
      ctx.fill();
    }
  }
  ctx.restore();
  return true;
}

// The boss can be last in the depth-sorted list just as it comes through
// the gate. Compute this exclusion before the first ordinary bar is drawn.
export function bossExclusion(state) {
  const relay=state.systems?.frontier?.pulse;
  const boss=state.preview || state.enemies?.find(e=>e?.isBoss && !e.dead && e.hp>0)
    || (!state.endless && relay?.relay && state.enemies?.find(e=>e?.id===relay.id && e.frontierPriority && !e.dead));
  if (!boss || !Number.isFinite(boss.x) || !Number.isFinite(boss.y)) return null;
  const y=Math.min(ARENA.fenceY,boss.y+(boss.radius || 30));
  const p=projectPoint(boss.x,y,boss.layer==='air'?28:0,boss.approaching);
  if (!boss.isBoss && relay?.relay && relay.id===boss.id) {
    return {sx:p.sx,top:p.sy-30,bottom:Math.max(138,p.sy+18),w:23};
  }
  const height=(boss.pose?.finale ? 102 : 87)*p.scale;
  return {sx:p.sx,top:p.sy-height-14,bottom:p.sy+6,w:Math.max(17,43*p.scale)};
}

export function coversBoss(mask,x,y,w) {
  return mask && x+w+4>mask.sx-mask.w && x-4<mask.sx+mask.w
    && y+7>mask.top && y-18<mask.bottom;
}

// One badge and one principal particle burst for nearby instances of an
// elemental reaction. The mutable counter is owned by the renderer. Its
// event copies never flow back into combat, storage or the audio bus.
export function clusterReactions(events, recent, seconds) {
  if (!Array.isArray(events)) return events;
  let result=null;
  for (let i=0;i<events.length;i++) {
    const event=events[i];
    if (event?.type!=='reaction' && event?.type!=='cryo_shatter') {
      if (result) result.push(event);
      continue;
    }
    if (!result) result=events.slice(0,i);
    const x=Number.isFinite(event.x) ? event.x : ARENA.width*.5;
    const y=Number.isFinite(event.y) ? event.y : ARENA.fenceY*.5;
    const {sx,sy}=projectPoint(x,y,20);
    const kind=event.type==='cryo_shatter' ? 'shatter' : event.reaction || 'steam';
    const group=recent.find(p=>p.kind===kind && seconds>=p.at && seconds-p.at<.92
      && Math.abs(sx-p.sx)<89 && Math.abs(sy-p.sy)<66);
    if (event.type==='cryo_shatter') {
      // The combat system emits a second visual event on the same tick.
      // Retain an independent shatter cue if there was no matching reaction.
      if (!group) result.push(event);
      continue;
    }
    if (group) {
      group.count++;
      continue;
    }
    const cluster={sx,sy,kind,count:1,at:seconds};
    if (recent.length>=24) recent.shift();
    recent.push(cluster);
    result.push({...event,visualCluster:cluster});
  }
  return result || events;
}

export function reactionText(cluster, text, lang) {
  if (!cluster || !(cluster.count>1)) return text;
  const word = lang==='en' && cluster.kind==='steam' ? 'STEAM' : text.replace(/!$/,'');
  return word+' ×'+cluster.count;
}

export function firstDragStage(state) {
  if (state?.endless) return false;
  const stage=state?.stageNumber ?? state?.stageNum ?? state?.stage;
  return stage===1 || stage==='stage_1' || (stage==null && state?.stageId==='stage_1');
}

// The upper right is occupied by the campaign signal and manual-aim
// indicator. A slim timer and a number suffice while they are visible.
// Keep the box in the curb, below the signal and away from a boss crest.
export function streakTile(state) {
  if (!(state?.combo?.count>=5)) return null;
  const boss=bossExclusion(state);
  if (!boss && !state.systems?.frontier && !state.endless) return null;
  const right=ARENA.width-6;
  const width=51;
  const obstructed=boss && boss.sx+boss.w+8>right-width && boss.bottom>178 && boss.top<211;
  // A crest can occupy 100 logical pixels in the foreground.
  const y=obstructed ? 336 : 188;
  return {x:right-width,y,w:width,h:20};
}

export function reserveStreakTile(placed,state) {
  const p=streakTile(state);
  if (p) placed.push({sx:p.x+p.w*.5,sy:p.y+10,w:p.w*.5+3,h:12,reserved:true,streak:true});
}

export function drawStreakTile(ctx,state,accent,highlight,ratio,pop) {
  const p=streakTile(state);
  if (!p || typeof ctx?.fillText!=='function') return false;
  ctx.save();
  ctx.translate(p.x,p.y);
  ctx.beginPath();
  ctx.moveTo(4,0);ctx.lineTo(p.w,0);ctx.lineTo(p.w,p.h);
  ctx.lineTo(0,p.h);ctx.lineTo(0,4);ctx.closePath();
  ctx.fillStyle='rgba(4,11,22,.89)';ctx.fill();
  ctx.lineWidth=.94;ctx.strokeStyle=accent;ctx.stroke();
  ctx.fillStyle=accent;
  ctx.fillRect(3,5,1.8,9);
  ctx.fillRect(3,16.7,Math.max(0,(p.w-6)*ratio),1.7);
  const count=Math.min(999999999,Math.floor(state.combo.count));
  ctx.font=(pop>1.08?'900 13px':'900 12px')+' system-ui, sans-serif';
  ctx.textAlign='right';ctx.textBaseline='middle';
  ctx.fillStyle=highlight;
  ctx.fillText(String(count)+'×',p.w-4.3,9,p.w-12);
  ctx.restore();
  return true;
}

// The page's main boss bar occupies the first part of the street during
// entry. Retain the actionable pips below the feet until the local health
// bar and status icons can fit above the head again.
export function drawArrivalPlate(ctx,state,enemy,x,y,barY,width,reduced,placed) {
  // W16/18 can hand the charge to a small flier. At the horizon the
  // traditional HP + four pips would cover the entire carrier. Keep this
  // brief pulse attached under the body until the hand-off is resolved.
  const pulse=state.systems?.frontier?.pulse;
  if (!state.endless && !enemy.isBoss && enemy.frontierPriority && pulse?.relay && pulse.id===enemy.id) {
    const w=Math.max(32,Math.round(width));
    const left=Math.round(x-w*.5);
    const side=clamp((x-171)/42,0,1);
    const pin=Math.ceil(Math.max(116+17*side*side*(3-2*side),y+11));
    reserveThreat(placed,x,barY-5,pin+8,w,false);
    ctx.save();
    const stem=Math.ceil(y+3);
    if (pin-5>stem) {
      ctx.fillStyle='#170f14';ctx.fillRect(Math.round(x)-1,stem,3,pin-5-stem);
      ctx.fillStyle='#ffd96a';ctx.fillRect(Math.round(x),stem,1,pin-5-stem);
    }
    ctx.fillStyle='#151223';ctx.fillRect(left-1,pin-5,w+2,5);
    const hp=enemy.maxHp>0 ? clamp(enemy.hp/enemy.maxHp,0,1) : 0;
    ctx.fillStyle=hp<.28?'#ff7563':'#65fde4';
    ctx.fillRect(left,pin-4,Math.round(w*hp),2);
    ctx.restore();
    drawLeaderGauge(ctx,enemy,x,pin,w,state.time,reduced);
    return true;
  }
  if (!enemy.isBoss || !state.wave?.bossSpawned || barY>=122) return false;
  const pin=Math.max(117,Math.ceil(y+7));
  const armed=enemy.frontierPriority || enemy.frontierStacks>0;
  reserveThreat(placed,x,barY-5,armed?pin+7:y+3,width,true);
  if (armed) drawLeaderGauge(ctx,enemy,x,pin,width,state.time,reduced);
  return true;
}


// Place short notices on the left wall flank. The top HUD belongs to the
// current objective, the centre to aiming, and the right flank to input.
export function drawBattleNotice(ctx,banner,now,reduced,lang) {
  if (!banner || typeof ctx?.fillText!=='function' || typeof ctx?.beginPath!=='function') return;
  const t=(now-banner.at)/banner.duration;
  if (!(t>=0 && t<1)) return;
  const zh=lang==='zh';
  const title=zh?banner.titleZh||banner.titleEn:banner.titleEn||banner.titleZh;
  const sub=zh?banner.subZh||banner.subEn:banner.subEn||banner.subZh;
  const col=banner.color || '#ffe57a';
  const accent=banner.accent || '#46e8ff';
  const end=banner.priority>=5;
  const fade=clamp(.36+t*5.4,0,1);
  const width=end ? 200 : banner.isWaveClear ? (zh?96:117) : 127;
  const height=sub ? 34 : 22;
  const x=end ? (ARENA.width-width)/2 : 8-Math.round((reduced?0:9)*(1-fade));
  const y=end?193:594-height;
  const cx=x+width*.5;
  ctx.save();
  ctx.globalAlpha=fade*clamp((1-t)*4.8,0,1);
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.lineTo(x+width-7,y);
  ctx.lineTo(x+width,y+7);
  ctx.lineTo(x+width,y+height);
  ctx.lineTo(x+7,y+height);
  ctx.lineTo(x,y+height-7);
  ctx.closePath();
  ctx.fillStyle='rgba(4,11,22,.92)';
  ctx.fill();
  ctx.strokeStyle=col;
  ctx.lineWidth=1;
  ctx.stroke();
  ctx.fillStyle=accent;
  ctx.fillRect(x+2,y+2,2,height-10);
  ctx.fillRect(x+width-4,y+8,2,height-10);
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.font=end ? '900 13px system-ui,sans-serif' : '850 11px system-ui,sans-serif';
  ctx.fillStyle=sub?'#ffffff':col;
  ctx.fillText(title,cx,y+11,width-13);
  if (sub) {
    ctx.font='760 10.5px system-ui,sans-serif';
    ctx.fillStyle=col;
    ctx.fillText(sub,cx,y+24,width-13);
  }
  ctx.restore();
}
