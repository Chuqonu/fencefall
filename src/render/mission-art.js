// The director emits noncombat props. The depth-tested GL batch and software
// painter use the same interpolated pose. Full-resolution cues draw last.
import {
  scrapRig,coilRig,switchRig,couplingRig,paintSteel,drawSalvageHud,drawTrainHud,
} from './yard-art.js';
import { cargoRig,paintCargo,drawAirliftHud } from './airlift-art.js';
import { buoyRig,gateRig,paintBuoy,paintGate,drawSluiceHud } from './sluice-art.js';

const MESHES={net:gateRig,buoy:buoyRig,cargo:cargoRig,
  scrap:scrapRig,coil:coilRig,switch:switchRig,coupler:couplingRig};
const SPRITES={net:paintGate,buoy:paintBuoy,cargo:paintCargo,
  scrap:paintSteel,coil:paintSteel,switch:paintSteel,coupler:paintSteel};

export function missionMesh(p) {
  return MESHES[p.key];
}

export function paintMissionProps(c,view,near) {
  if (!view?.props) return;
  for(const p of view.props) {
    if(!!p.near!==near) continue;
    SPRITES[p.key]?.(c,p);
  }
}

export function drawMissionHud(c,view,slots) {
  if(!view) return;
  if(view.kind==='salvage') drawSalvageHud(c,view,slots);
  if(view.kind==='fortress') drawTrainHud(c,view,slots);
  if(view.kind==='airlift') drawAirliftHud(c,view,slots);
  if(view.kind==='sluice') drawSluiceHud(c,view,slots);
}
