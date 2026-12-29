import { ARENA } from '../../shared.js';
import { mat4Multiply, mat4Invert } from './math3d.js';

// Hardware projects through the live lens. A cached software backdrop
// instead samples from the neutral camera in the composite pass. Both use
// the same shift in arena units, accounting for the fitted viewport.
export function applyBattleLens(cam,tf,cached) {
  const z=tf.zoomScale;
  if (z===1 && !tf.shakeX && !tf.shakeY) return null;
  const rect=cam.arenaViewport;
  const dx=((ARENA.width/2-tf.pivotX)*(z-1)+z*tf.shakeX)*rect.normW/ARENA.width;
  const dy=((ARENA.height/2-tf.pivotY)*(z-1)+z*tf.shakeY)*rect.normH/ARENA.height;
  if (cached) return {x:-dx/z,y:dy/z,scale:1/z};
  cam.proj[0]*=z;
  cam.proj[5]*=z;
  cam.proj[8]-=2*dx;
  cam.proj[9]+=2*dy;
  mat4Multiply(cam.viewProj,cam.proj,cam.view);
  if (cam.invViewProj) mat4Invert(cam.invViewProj,cam.viewProj);
  cam.stageLens=tf;
  return null;
}
