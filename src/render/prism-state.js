// All predictive links, fired rays and the detached crystal use the same
// director-owned endpoints. Rendering never picks a surrogate target.
import { ARENA, clamp } from '../shared.js';
import { readRefraction } from '../data/frontier-restart-signals.js';

const CYAN=0x6af6ff;
const PINK=0xf596ff;
const GOLD=0xffda79;
const RED=0xff774c;
const valid=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<=ARENA.width&&y>=0&&y<=ARENA.fenceY;

export function crystalLight(l,now,trial=false) {
  if (!l || !(l.until>now) || !Number.isFinite(l.at) || !Number.isFinite(l.until)) return null;
  const armed=Number.isFinite(l.chargeAt) && l.chargeAt>0 && l.releaseAt>l.chargeAt;
  const strong=!!l.strong;
  const echo=!!l.echo;
  const wide=!!l.wide;
  const charge=armed?clamp((now-l.chargeAt)/(l.releaseAt-l.chargeAt),0,1):0;
  const left=(armed?l.releaseAt:l.until)-now;
  const risk=!!trial && echo && !strong && left<1.35;
  const hue=risk?RED:echo?PINK:strong?GOLD:CYAN;
  return {armed,strong,echo,wide,charge,left,risk,hue};
}

export function samplePrism(state,actors,now,reduced) {
  const v=readRefraction({...state,enemies:actors});
  if (!v) return null;
  const l=v.lens,c=v.crystal;
  const light=crystalLight(l,now,state.trial);
  const rays=[],links=[];
  if(Array.isArray(v.rays)) for(const r of v.rays.slice(0,2)) {
    if(!r || !valid(r.x0,r.y0) || !valid(r.x1,r.y1) || !Number.isFinite(r.at)
      || !Number.isFinite(r.until) || !(r.until>now && r.until>r.at) || r.at-now>.02) continue;
    const alpha=clamp((r.until-now)/(r.until-r.at),0,1);
    const hue=r.strong?GOLD:r.type==='electric'?0xb8c1ff:r.type==='fire'?0xff8457:CYAN;
    const ray={x0:r.x0,y0:r.y0,z0:18,x1:r.x1,y1:r.y1,z1:16,hue,
      width:r.strong?13.6:8.7,gain:Math.sqrt(alpha)*(reduced?.71:1.08),pulse:false};
    rays.push(ray);links.push(ray);
  }
  let prism=null;
  if (light && valid(c?.x??l.x,c?.y??l.y)) {
    const cx=c?.x??l.x,cy=c?.y??l.y;
    // Stay in the same 46-unit aim zone. Hovering by the outer shoulder
    // avoids the health strip without making the detached shard jump.
    const key=String(l.id||'');
    const d=(key.charCodeAt(key.length-1)&1)?-1:1;
    const x=clamp(cx+25*d,4,ARENA.width-4);
    const y=cy;
    const t=reduced?0:Math.max(0,now-l.at)*3.32;
    const z=25+Math.sin(t)*1.88;
    prism={...light,x,y,z,cx,cy,turn:Math.sin(t*.72)*.33,visible:1,
      detached:!c,spin:t,hit:0};
    if(c) links.push({x0:cx,y0:cy,z0:16,x1:x,y1:y,z1:z,hue:light.hue,width:2.2,gain:.51,pulse:true});
    const target=v.target;
    if(target && valid(target.x,target.y)) {
      links.push({x0:x,y0:y,z0:z,x1:target.x,y1:target.y,z1:target.layer==='air'?28:13,
        hue:light.hue,width:light.wide?4.51:3.14,gain:light.armed?.42:.24,pulse:true,guide:true});
    }
  }
  return prism || rays.length?{kind:'refraction',prism,links,rays}:null;
}
