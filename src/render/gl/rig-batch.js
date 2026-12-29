// Opaque articulated meshes. An instance describes one tapered, bevelled
// piece between two joints in world space. Shared indexed profiles keep the
// driver workload to one draw per detail level even in mixed hordes.
import { createShaderProgram } from './context.js';
import { buildRig } from '../rigs.js';
import { buildCable } from './dawn-cable.js';
import { createRigSurfaces } from './rig-surfaces.js';
import { clamp } from '../../shared.js';

const STRIDE = 22;
const CAPACITY = [5200, 5376, 3200, 192];
// Reserve the normal working set at first use. Large endless swarms can
// grow an individual stream without dropping limbs or adding draw calls.
const MAX_CAPACITY = [22528, 8192, 61440, 4096];

const RIG_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aProfile; // radial XY, length parameter, cap normal
layout(location=1) in vec4 aBase;    // xyz, radius at the lower joint
layout(location=2) in vec4 aTip;     // xyz, radius at the upper joint
layout(location=3) in vec4 aShape;   // depth ratio, bevel, metal, luminance
layout(location=4) in vec4 aTint;    // sRGB albedo and aerial haze
layout(location=5) in vec4 aCombat;  // impact, frost, burn, arrival alpha
layout(location=6) in vec2 aForward;  // heading on the road, world X/Z
uniform mat4 vp;

out vec3 pos;
out vec3 normal;
out vec2 materialUV;
flat out vec4 pigment;
flat out vec4 combat;
flat out vec2 finish;

void main() {
  vec3 axis = aTip.xyz - aBase.xyz;
  float lengthAxis = max(.001,length(axis));
  vec3 axisY = axis / lengthAxis;
  // Build each local cross-section in the body's frame. Rotating the joint
  // endpoints alone would leave vertical shields and visors facing camera.
  vec3 forward = vec3(aForward.x,0.,aForward.y);
  vec3 axisX = abs(dot(axisY,forward)) > .985
    ? normalize(vec3(axisY.z,0.,-axisY.x))
    : normalize(cross(axisY,forward));
  vec3 axisZ = cross(axisX,axisY);
  float t = aProfile.z;
  float cap = aProfile.w;
  float tile = floor(aShape.y * .5);
  float plate = aShape.y - tile * 2.;
  float h = t*2.-1.;
  vec2 ring = aProfile.xy;
  vec3 p;
  if (plate>1.20) {
    // Circumferential sweep around a local axis. A single cylinder profile
    // becomes an open pipe section with independent end caps.
    float theta = (plate-1.25)*12.56637061 + t*aShape.x;
    vec3 across = cross(axisY,axisX);
    vec3 radial = axisX*cos(theta) + across*sin(theta);
    vec3 tangent = across*cos(theta) - axisX*sin(theta);
    vec3 normalRing = radial*ring.x + axisY*ring.y;
    p = aBase.xyz + radial*aBase.w + normalRing*aTip.w;
    normal = abs(cap)>.5 ? tangent*cap : normalRing;
  } else if (plate>1.16) {
    // Close-fitting armour cuffs and abdominal segments keep their full
    // cross-section through a joint, with a shallow bevel at each seam.
    float radius = mix(aBase.w,aTip.w,t);
    float lip = h*h*h;
    float profile = (1.-.085*lip*h)*radius;
    p = mix(aBase.xyz,aTip.xyz,t) + (axisX*ring.x+axisZ*(ring.y*aShape.x))*profile;
    normal = abs(cap)>.5 ? axisY*cap :
      normalize(axisX*ring.x+axisZ*(ring.y/aShape.x)+axisY*((aBase.w-aTip.w+lip*radius*.68)/lengthAxis));
  } else if (plate>1.05) {
    // Cambered flight surface. Both faces have real thickness with closed
    // tip caps. The chord runs across the moving wrist-to-tip spar.
    vec3 chord = abs(axisY.y)>.996 ? axisX : normalize(cross(axisY,vec3(0.,1.,0.)));
    vec3 lift = cross(chord,axisY);
    float bulb = sqrt(max(.1,1.-.84*h*h));
    float span = mix(aBase.w,aTip.w,t)*bulb;
    float camber = (1.-ring.x*ring.x)*.19;
    float along = t;
    float bow = 0.;
    if (plate < 1.10) {
      // A bowed shaft and an oblique, blunt cut give each primary a leading
      // edge and a trailing vane. Both wings bend toward the same air flow.
      float side = sign(dot(chord,forward));
      float curl = t*(1.-t);
      along += (ring.x*side-.45) * min(.19,aTip.w/lengthAxis) * t*t*t;
      bow = -side*curl*aBase.w*2.15;
      span = mix(aBase.w,aTip.w,t) * (.85+curl*.63);
      camber += .72*curl;
    }
    p = mix(aBase.xyz,aTip.xyz,along);
    p += chord*(ring.x*span+bow) + lift*((camber+ring.y*aShape.x)*span);
    float slope = (aBase.w-aTip.w)/lengthAxis;
    normal = abs(cap)>.5 ? axisY*cap : normalize(chord*(ring.x*aShape.x+.38*ring.x*ring.y)
      + lift*ring.y + axisY*((slope+h*.58)*aShape.x));
  } else {
    float slope = (aBase.w-aTip.w) / lengthAxis;
    vec2 squared = ring / max(.01,max(abs(ring.x),abs(ring.y)));
    float radius = mix(aBase.w,aTip.w,t);
    float edge = h*h;
    float profile = mix(sqrt(max(.025,1.-.97*edge)), 1.-.155*edge*edge, plate);
    vec2 off = mix(ring,squared,plate) * profile * radius;
    p = mix(aBase.xyz,aTip.xyz,t);
    p += axisX * off.x + axisZ * (off.y*aShape.x);
    vec2 n = mix(ring, squared*squared*squared, plate);
    float arc = mix(h*radius*2./(lengthAxis*profile), h*edge*.60,plate);
    vec3 N = axisX*n.x + axisZ*(n.y / aShape.x) + axisY*(slope+arc);
    if (abs(cap)>.5) N = axisY*cap;
    normal = normalize(N);
  }
  materialUV = (vec2(mod(tile,4.),floor(tile*.25)) + .5 + vec2(ring.x,-h)*.44) * vec2(.25,1./3.);
  pos = p;
  pigment = vec4(aTint.rgb*aTint.rgb,aTint.w);
  finish = aShape.zw;
  combat = aCombat;
  gl_Position = vp * vec4(p,1.);
}`;

const RIG_FS = `#version 300 es
precision highp float;
in vec3 pos;
in vec3 normal;
in vec2 materialUV;
uniform sampler2D atlas;
flat in vec4 pigment;
flat in vec4 combat;
flat in vec2 finish;

uniform vec3 eye;
uniform vec3 rim;
uniform vec3 key;
uniform vec3 fog;
uniform int count;
uniform vec4 posRad[4];
uniform vec4 colInt[4];
out vec4 outputColor;

void main() {
  vec3 N = normalize(normal);
  vec3 V = normalize(eye-pos);
  // Narrow seams at plate folds. Matte flesh has a wide highlight, wet
  // cast metal catches a small hard key and a cool rim.
  vec3 mask = texture(atlas,materialUV).rgb;
  vec3 paint = pigment.rgb * (mask.r*1.45) + vec3(.085,.132,.176)*mask.g;
  float metal = max(0.,finish.x);
  float emissive = finish.y;
  float nDotV = clamp(dot(N,V),0.,1.);
  float edge = 1.-nDotV;
  float fresnel = edge*edge;
  vec3 sun = vec3(-.77,.58,.26);
  float diffuse = clamp(dot(N,sun)*.76+.25,0.,1.);
  vec3 h = normalize(sun+V);
  float spec = max(0.,dot(N,h));
  float p4 = spec*spec*spec*spec;
  float p16 = p4*p4*p4*p4;
  float wet = p16 * mix(.13,p16*.93+.08,metal);
  vec3 light = vec3(.087,.114,.182)+vec3(.054,.081,.112)*N.y+key*(1.31*diffuse);
  vec3 lit = paint * light + wet*(key*.75+.25);
  float bevel = max(0.,N.x*.72+N.y*.57-N.z*.45);
  lit += rim * (fresnel*fresnel*.29+bevel*bevel*bevel*.19) * (.28+.72*metal);
  lit *= (.55+.45*nDotV);
  lit += vec3(.11,.73,.97)*mask.b;
  // Near a flash, light the facing side and leave readable shadows behind.
  for (int i=0;i<4;i++) {
    if (i>=count) break;
    vec3 delta = posRad[i].xyz-pos;
    float d2 = max(dot(delta,delta),1.);
    float falloff = max(0.,1.-d2/(posRad[i].w*posRad[i].w));
    float facing = max(0.,dot(N,delta)*inversesqrt(d2)+.10);
    lit += (paint*.34+metal*.035)*colInt[i].rgb*(colInt[i].a*falloff*falloff*facing);
  }
  // Optical inserts remain saturated through fog. Ice and hot edges occupy
  // different parts of the silhouette, so both can be read on the same actor.
  lit = mix(lit,fog,pigment.a*.21);
  lit += pigment.rgb*emissive*1.62;
  float opacity = abs(combat.w);
  // Fog retains a silhouette, a glint and the live hit flash. Concealment
  // reduces damage but never stops a player aiming at the actual body.
  if (combat.w<0.) {
    float mist = .64+.36*cos(pos.y*.84);
    lit = lit*.44 + vec3(.067,.66,.61)*(.12+mist*.066+fresnel*.74);
    opacity *= .79;
  }
  // The unlit occluder eclipsing the inner sun remains dark on hit.
  if (finish.x<0.) {
    outputColor = vec4(pigment.rgb + rim*(fresnel*.015),opacity);
    return;
  }
  if (combat.y>0.) {
    float frost=combat.y*(1.-.89*smoothstep(.31,1.,emissive));
    lit=mix(lit,lit*vec3(.42,.78,.98)+vec3(.12,.61,1.)*(.21+fresnel*.85),frost);
  }
  if (combat.z>0.) lit += vec3(1.,.22,.024)*combat.z*(.12+.95*edge)*max(0.,.54-N.y);
  if (combat.z<0.) lit += vec3(.30,1.,.06)*(-combat.z)*(.08+fresnel);
  float hit = combat.x*(.58+.42*fresnel);
  lit += (vec3(.50,.41,.31)*(.32+edge) + lit*.36 + vec3(.26,.49,.72)*fresnel)*hit;
  outputColor = vec4(lit,opacity);
}`;

export function makeProfile(sides, rings) {
  const vertices = [];
  const indices = [];
  // Clockwise around the upright Y axis, seen from above.
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < sides; i++) {
      const a = (i+.5)*2*Math.PI/sides;
      vertices.push(Math.cos(a),Math.sin(a),j/(rings-1),0);
      if (j === 0) continue;
      const k = (j-1)*sides+i;
      const n = (j-1)*sides+(i+1)%sides;
      indices.push(k,k+sides,n, n,k+sides,n+sides);
    }
  }
  const low = rings*sides, high = low+1;
  vertices.push(0,0,0,-1, 0,0,1,1);
  for (let i=0;i<sides;i++) {
    const j = (i+1)%sides;
    const last = (rings-1)*sides;
    indices.push(low,i,j, high,last+j,last+i);
  }
  return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};
}

function batch(gl, level) {
  const profile = level === 0 ? makeProfile(4,3)
    : level === 1 ? makeProfile(8,5)
    : level === 2 ? makeProfile(12,7) : makeProfile(32,5);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vertex = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,vertex);
  gl.bufferData(gl.ARRAY_BUFFER,profile.vertices,gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,16,0);
  const element = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,element);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,profile.indices,gl.STATIC_DRAW);

  let data = new Float32Array(STRIDE*CAPACITY[level]);
  let bytes = data.byteLength;
  const stream = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,stream);
  gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.STREAM_DRAW);
  for(let k=1;k<=6;k++) {
    gl.enableVertexAttribArray(k);
    gl.vertexAttribPointer(k,k===6 ? 2 : 4,gl.FLOAT,false,STRIDE*4,(k-1)*16);
    gl.vertexAttribDivisor(k,1);
  }
  gl.bindVertexArray(null);
  return {
    data,
    count:0,
    grow() {
      const length = Math.min(data.length*2, STRIDE*MAX_CAPACITY[level]);
      if (length <= data.length) return false;
      const expanded = new Float32Array(length);
      expanded.set(data);
      data = this.data = expanded;
      return true;
    },
    draw() {
      if (this.count<=0) return 0;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,stream);
      if (bytes !== data.byteLength) {
        bytes = data.byteLength;
        gl.bufferData(gl.ARRAY_BUFFER,bytes,gl.STREAM_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,this.count*STRIDE);
      gl.drawElementsInstanced(gl.TRIANGLES,profile.indices.length,gl.UNSIGNED_SHORT,0,this.count);
      gl.bindVertexArray(null);
      return 1;
    },
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vertex);
      gl.deleteBuffer(element);
      gl.deleteBuffer(stream);
    },
  };
}

// A simulation pixel in X and one along the receding road have different
// lengths in world space. Rotate around the ground normal after projection.
export function rigHeading(pose, slope, size) {
  const x = pose.travelX;
  const z = pose.travelY * slope;
  const length = Math.max(.001, Math.hypot(x,z));
  return { sin:x/length, cos:z/length, forwardScale:length/size };
}

export const RIG_PROGRAM = Object.freeze([RIG_VS,RIG_FS,'actors:articulation']);

export function createRigBatch(gl,program=createShaderProgram(gl,...RIG_PROGRAM)) {
  if (!program) return null;
  const surface = createRigSurfaces(gl);
  const batches = [batch(gl,0),batch(gl,1),batch(gl,2)];
  let disks = null;
  let current = batches[0];
  let ox=0, oy=0, oz=0, size=1, flash=0, ice=0, heat=0, haze=0, alpha=1;
  let dropped=0, actors=0, props=0;
  let sin=0, cos=1, contact=null, reflect=null, towPin=null;
  const sink = {
    segment(x,y,z,r,tx,ty,tz,tr,rgb,depth=1,shape=0,metal=.05,glow=0,material=metal>.42?1:0) {
      let target = current;
      // The exposed limb of the moon needs a round contour in close-ups.
      // Allocate this small, high-sided profile only in a sector finale.
      if (material===-1) {
        if (!disks) {
          disks = batch(gl,3);
          batches.push(disks);
        }
        material = 0;
        target = disks;
      }
      const i = target.count * STRIDE;
      if (i >= target.data.length && !target.grow()) { dropped++; return; }
      const data = target.data;
      if ((x-tx)**2 + (y-ty)**2 + (z-tz)**2 < .0001) return;
      data[i] = ox+(x*cos+z*sin)*size;
      data[i+1] = oy+y*size;
      data[i+2] = oz+(z*cos-x*sin)*size;
      data[i+3] = Math.max(.04,r)*size;
      data[i+4] = ox+(tx*cos+tz*sin)*size;
      data[i+5] = oy+ty*size;
      data[i+6] = oz+(tz*cos-tx*sin)*size;
      data[i+7] = Math.max(.04,tr)*size;
      data[i+8] = Math.max(.06,depth);
      data[i+9] = shape+2*material;
      data[i+10] = metal;
      data[i+11] = glow;
      data[i+12] = (rgb>>>16)/255;
      data[i+13] = ((rgb>>>8)&255)/255;
      data[i+14] = (rgb&255)/255;
      data[i+15] = haze;
      data[i+16] = flash;
      data[i+17] = ice;
      data[i+18] = heat;
      data[i+19] = alpha;
      data[i+20] = sin;
      data[i+21] = cos;
      if (reflect && glow>.48 && shape<1.2) {
        reflect((data[i]+data[i+4])*.5, (data[i+1]+data[i+5])*.5, (data[i+2]+data[i+6])*.5,
          (data[i+3]+data[i+7])*.5,rgb,glow);
      }
      target.count++;
    },
    tow(x,y,z) {
      towPin=[ox+(x*cos+z*sin)*size,oy+y*size,oz+(z*cos-x*sin)*size];
    },
    foot(x,z,w,lift) {
      contact?.(x*cos+z*sin,z*cos-x*sin,w,lift);
    },
  };
  function begin(foot) {
    for (const item of batches) item.count=0;
    contact=foot;
    dropped=0;
    actors=0;
    props=0;
  }
  function add(e, pos, scale, detail, fog, hit, cryo, burn, poison, recoil, roadSlope, reflector=null) {
    // Leave space for the full boss at the highest tier. Under unusual
    // endless formations downgrade a whole unit before dropping any joint.
    if (detail===2 && !e.isBoss && batches[2].count+278>CAPACITY[2]) detail=1;
    if (detail===1 && batches[1].count+58>CAPACITY[1]) detail=0;
    current=batches[detail];
    ox=pos[0];oy=pos[1]+.38;oz=pos[2];size=scale;
    const heading = rigHeading(e.pose, roadSlope, size);
    sin=heading.sin;
    cos=heading.cos;
    sink.forwardScale=heading.forwardScale;
    flash=hit;ice=cryo;heat=burn || -poison;
    haze=fog;alpha=e.pose.visible;
    if (alpha < .01) return;
    if (e.pose.dawn?.concealed) alpha=-alpha;
    reflect=reflector;
    towPin=null;
    buildRig(e, sink, detail, recoil);
    actors++;
    return towPin;
  }
  // Friendly vehicles and mission props share the depth-tested stream.
  // They are not enemies, so do not increment enemy counts or reuse a
  // previous creature's hit state, heading or foot contact transform.
  function prop(pos,scale,yaw,fog,view,draw) {
    if (!(view.visible>.001)) return;
    current=batches[2];
    ox=pos[0];oy=pos[1]+.35;oz=pos[2];size=scale;
    sin=Math.sin(yaw);cos=Math.cos(yaw);
    flash=(view.hit||0)*.28;ice=heat=0;haze=fog;alpha=view.visible;
    reflect=null;
    draw(sink,view);
    props++;
  }
  function tether(a,b,urgent,bow=0) {
    // World-space accessories have no owner. Do not inherit the last unit's
    // yaw, hit flash, concealment, wet lamp budget or shadow contacts.
    current=batches[1];
    ox=oy=oz=sin=flash=ice=heat=haze=0;
    size=cos=alpha=1;
    reflect=null;
    buildCable(sink,a,b,urgent,bow);
  }
  function flush(cam, lighting, lights) {
    if (actors === 0 && props === 0) return 0;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    program.use();
    const u = program.uniform;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,surface);
    gl.uniform1i(u('atlas'),0);
    gl.uniformMatrix4fv(u('vp'),false,cam.viewProj);
    gl.uniform3fv(u('eye'),cam.eye);
    const color = (id, rgb, weight, base) =>
      gl.uniform3f(u(id),base+weight*rgb[0]/255,base+weight*rgb[1]/255,base+weight*rgb[2]/255);
    color('rim',lighting.rimRgb,.97,.08);
    color('key',lighting.keyLightRgb,.55,.52);
    color('fog',lighting.fogRgb,.25,0);
    const count = clamp(lights?.movingCount || 0,0,4);
    gl.uniform1i(u('count'),count);
    if (count) {
      gl.uniform4fv(u('posRad[0]'),lights.posRad,0,count*4);
      gl.uniform4fv(u('colInt[0]'),lights.colInt,0,count*4);
    }
    let draws=0;
    for(const item of batches)draws+=item.draw();
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    return draws;
  }
  function dispose() {
    program.dispose();
    gl.deleteTexture(surface);
    for(const item of batches) item.dispose();
  }
  return {
    begin, add, prop, tether, flush, dispose,
    stats: () => ({
      actors, props, dropped, parts:batches.map(item=>item.count),
      streamBytes:batches.reduce((n,item)=>n+item.data.byteLength,0),
    }),
  };
}
