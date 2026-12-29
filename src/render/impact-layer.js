// Draw one readable impact at a time in a small area. Damage, combat
// events, aiming, timing and sound keep their original simulation data.
// Both renderers consume only the ephemeral, read-only scene below.
import { clamp } from '../shared.js';
import { projectPoint } from './camera3d.js';

const POOLS=new Set(['thermo_fire','fuel_fire']);
const STORMS=new Set(['cyclone','fire_cyclone','frost_cyclone',...POOLS]);
const FLASHES=new Set(['explosion','mega_explosion','nuke_explosion','electro_bolt']);
const MAX_GROUPS=48;

// A hit directly on a protected actor must still register. Keep a faint
// centre while allowing the outside of the strike to retain full colour.
export function visibilityGain(target,x,y,radius=0) {
  if (!target || !Number.isFinite(x) || !Number.isFinite(y)
    || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return 1;
  const width=Math.max(21,Number.isFinite(target.radius)?target.radius:0)*1.44
    +(Number.isFinite(radius)?Math.max(0,radius):0);
  const dx=(x-target.x)/width;
  const dy=(y-target.y)/(width*1.18);
  const d2=dx*dx+dy*dy;
  const t=clamp((d2-.4)/1.91,0,1);
  return .12+.88*t*t*(3-2*t);
}

function targetOf(actors,preview) {
  let leader=null;
  for(const e of actors) {
    if (!e || e.dead || e.burrowed || !(e.hp>0)) continue;
    if (e.isBoss) return e;
    if (e.frontierPriority && (!leader || e.frontierDue<leader.frontierDue)) leader=e;
  }
  return preview || leader;
}

function selectLayers(items,storms,target,reduced) {
  if (!Array.isArray(items) || !items.length || (items.length<2 && !target && !reduced)) return items;
  const allowed=storms?STORMS:FLASHES;
  let result=null;
  const groups=[];
  let total=0;
  for(let i=0;i<items.length;i++) {
    const f=items[i];
    if (!f || !allowed.has(f.kind) || f.owner==='enemy' || f.team==='enemy') continue;
    const bolt=f.kind==='electro_bolt';
    const x=bolt && Number.isFinite(f.tx)?f.tx:f.x;
    const y=bolt && Number.isFinite(f.ty)?f.ty:f.y;
    if (!Number.isFinite(x)||!Number.isFinite(y)) continue;
    const r=clamp(Number.isFinite(f.radius)?f.radius:bolt?26:46,8,150);
    const {sx,sy,scale}=projectPoint(x,y,14);
    const field=POOLS.has(f.kind);
    // A moving flame column has a different silhouette from a flat pool.
    // Preserve each visible boundary when centres are farther apart.
    const span=field ? clamp(r*scale*.38,7,24) : clamp(r*scale*(storms ? .54 : .83),12,39);
    if (!result) result=items.slice();
    total++;
    let same=null;
    for (const g of groups) {
      if (g.kind!==f.kind || g.element!==f.damageType || g.evolved!==f.evolved) continue;
      const limit=Math.min(span,g.span);
      if ((g.sx-sx)**2 + (g.sy-sy)**2 < limit*limit) {
        same=g;
        break;
      }
    }
    // Keep actual anchors, including their distinct radii and arrival
    // times. A fresh explosion supersedes one which is about to disappear.
    const remaining=clamp((f.timer??1)/Math.max(.01,f.maxTimer??1),.01,1);
    // Fire circles keep their full footprint for the first 60% of their
    // life. Preserve that larger edge until a newer pool outshines it.
    const strength=field?r*clamp(remaining*2.5,.25,1)+remaining*.01:r*remaining;
    if (same) {
      same.count++;
      if(strength>same.strength) {
        result[same.index]=null;
        same.index=i;
        same.strength=strength;
        same.x=x; same.y=y; same.r=r;
        // Keep the first screen centre fixed to prevent a chain of tiny
        // displacements from hiding an entire row of neighbouring pools.
        same.span=Math.min(same.span,span);
      } else result[i]=null;
    } else if (groups.length<MAX_GROUPS) {
      groups.push({kind:f.kind,evolved:f.evolved,element:f.damageType,index:i,x,y,sx,sy,r,span,strength,count:1});
    }
  }
  if (!result) return items;
  const dense=total>=(storms ? 4 : 7);
  for(const g of groups) {
    const f=result[g.index];
    const field=POOLS.has(g.kind);
    const gain=visibilityGain(target,g.x,g.y-(storms&&!field?28:0),g.r*.47);
    if (field) {
      if (!dense && !reduced && g.count===1 && gain===1) continue;
      const weight=(reduced?.62:1)*(dense?.74:1)*(.58+.42*gain);
      result[g.index]={...f,vfxWeight:weight,vfxCount:g.count};
      continue;
    }
    const dim=dense || g.count>1;
    if (!dim && gain===1 && !reduced) continue;
    const behind=gain<.92 || dim;
    const intensity=(reduced ? .53 : 1)*(dim ? .67 : 1)*gain;
    result[g.index]={...f,vfxWeight:intensity,vfxBehind:behind,vfxCount:g.count};
  }
  // Keep hazard array indices stable for the rotors, hover and mine LEDs.
  // Null slots are ignored by both existing render paths.
  return storms ? result : result.filter(Boolean);
}

export function sampleImpactLayers(state,actors,preview,reduced) {
  const target=targetOf(actors,preview);
  const effects=selectLayers(state.effects,false,target,reduced);
  const hazards=selectLayers(state.hazards,true,target,reduced);
  return {effects,hazards,focus:target,
    underlay:!!(effects?.some?.(e=>e?.vfxBehind) || hazards?.some?.(h=>h?.vfxBehind))};
}

// A burst can contain dozens of hits on the same character in one tick.
// Preserve the first hit and the first stronger critical accent. Subsequent
// strikes still contribute to the actual number displayed by the HUD.
export function admitImpact(points,x,y,critical,seconds) {
  if (!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(seconds)) return true;
  for(let i=points.length-1;i>=0;i--) {
    const p=points[i];
    if (seconds-p.at>=.088) break;
    if (seconds<p.at || Math.abs(p.x-x)>18 || Math.abs(p.y-y)>21) continue;
    if (!critical || p.critical) return false;
    p.critical=true;
    return true;
  }
  if (points.length>=MAX_GROUPS) points.shift();
  points.push({x,y,at:seconds,critical});
  return true;
}
