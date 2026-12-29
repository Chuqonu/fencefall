// The software profile retains a fixed camera and opaque HDR/depth plate.
// Keep its static materials, sky and lamp positions in short programs. This
// avoids compiling a 48-light path for a plate refreshed only on scene changes.
// Moving lights are accumulated live by environment.lightPools.

export const PLATE_SKY=`#version 300 es
precision highp float;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos,uSkyTop,uSkyMid,uSkyHorizon,uFogColor,uKeyLight,uSearchlight;
in vec2 vNdc;
out vec4 fragColor;

void main() {
  vec4 w=uInvViewProj*vec4(vNdc,1.,1.);
  vec3 ray=normalize(w.xyz/max(abs(w.w),.0001)-uCamPos);
  vec2 uv=ray.xy/max(.2,-ray.z);
  float loft=smoothstep(-.18,.34,uv.y);
  vec3 sky=mix(uFogColor*.96+uKeyLight*.078,uSkyHorizon,loft);
  sky=mix(sky,uSkyMid,smoothstep(.02,.35,uv.y));
  sky=mix(sky,uSkyTop,smoothstep(.30,.60,uv.y));
  float beam=abs(uv.x+.14-uv.y*.7);
  sky+=uSearchlight*.042*(1.-smoothstep(.026,.085,beam))*loft;
  fragColor=vec4(sky,1.);
}`;

// The raised viaduct spans the spawn lane at 84% of the road depth.
// Its penumbra keeps light-coloured wings legible in the brightest haze.
export const UNDERPASS_GLSL=`
vec3 underpass(vec3 road,float depth,vec3 horizon) {
  float skylight=dot(horizon,vec3(.32,.60,.08));
  float shade=smoothstep(.67,.90,depth)*smoothstep(.08,.54,skylight);
  return road*(1.-shade*.45);
}
`;

export const PLATE_ROAD=`#version 300 es
precision highp float;
uniform sampler2D uAlbedoTex,uNormalTex,uRoughnessTex;
uniform vec3 uCamPos,uSkyHorizon,uFogColor,uKeyLight,uPuddleSky;
uniform vec3 uNeonPrimary,uNeonSecondary,uSodiumAmber,uSodiumAmberDeep;
uniform float uRoadFarZ,uFogDensity,uWetAsphaltSheen,uWetAsphaltRoughness;
uniform float uBastionAtmoMix,uFireMoatIntensity;
uniform vec4 uRangePosRad;
in vec3 vWorldPos,vNormal;
in vec2 vUv;
in float vKind;
out vec4 fragColor;
${UNDERPASS_GLSL}
void main(){
  vec3 base=texture(uAlbedoTex,vUv).rgb;
  vec4 mat=texture(uRoughnessTex,vUv);
  vec3 relief=texture(uNormalTex,vUv).xyz*2.-1.;
  float lane=1.-step(.5,vKind);
  vec2 p=vec2(abs(vWorldPos.x),-vWorldPos.z);
  float depth=p.y/max(abs(uRoadFarZ),100.);
  vec3 side=mix(uNeonPrimary,uNeonSecondary,step(0.,vWorldPos.x));
  float rut=1.-smoothstep(7.,44.,abs(p.x-68.));
  float sheen=uWetAsphaltSheen;
  float puddle=min(1.,mat.g+sheen*(.07+rut*.13))*mix(.4,1.,lane);
  float rough=clamp(mat.r*uWetAsphaltRoughness*(1.-rut*sheen*.26),.065,.96);
  vec3 stone=base*base*mix(vec3(.56,.67,.79),vec3(.72),lane);
  vec3 N=normalize(vNormal+vec3(relief.x,0.,-relief.y)*(.49-.4*puddle));
  vec3 V=normalize(uCamPos-vWorldPos);
  float facing=clamp(dot(N,V),.001,1.);
  float f=1.-facing;
  float fres=.04+.96*f*f*f*f*f;
  // GGX key lobe. Only the nearest lamp column can illuminate this point.
  vec3 L=vec3(.18,.72,-.66);
  float halfDot=clamp(dot(N,normalize(V+L)),0.,1.);
  float a=rough*rough;
  float q=1.+halfDot*halfDot*(a*a-1.);
  float k=(rough+1.)*(rough+1.)*.125;
  float spec=a*a/max(3.14159*q*q,.0001)*facing/(facing*(1.-k)+k);
  vec3 sky=mix(uKeyLight,vec3(.24,.36,.58),.62);
  vec3 col=(stone*(vec3(.024,.038,.067)+uSkyHorizon*.08)
    +sky*(stone*.032*max(dot(N,L),0.)+spec*.038))*mat.b;
  vec2 lamp=vec2(196.-p.x,min(abs(p.y-260.),abs(p.y-920.)));
  float reach=max(0.,.94-dot(lamp,lamp)/115600.);
  float edge=smoothstep(42.,175.,p.x);
  vec3 light=mix(side,uSodiumAmber,uBastionAtmoMix*.32);
  col+=light*reach*reach*(stone*.62+(.022+.055*puddle)*edge);
  // Reflected glass, broken flank lights, and the wall furnace. Use the
  // actual normal map to break highlights along the edges of standing water.
  vec3 refl=reflect(-V,N);
  float broken=clamp(.5+relief.y+relief.x*.6,0.,1.);
  vec3 env=mix(uPuddleSky*.18+uSkyHorizon*.13,vec3(.012,.024,.062),smoothstep(.0,.56,abs(refl.y)));
  float phase=abs(fract(vWorldPos.z*.0052+.25)-.5);
  float ripple=.84+.16*sin(vWorldPos.z*.32+vWorldPos.x*.18);
  float band=1.-smoothstep(.0,46.,abs(p.x-116.+9.*relief.x));
  float gate=(1.-smoothstep(.0,58.,abs(vWorldPos.x-18.)))/(1.+.003*p.y);
  float pool=band*(1.-smoothstep(.08,.62,phase))+gate*.72;
  float core=band*(1.-smoothstep(.0,.38,phase))+gate*.45;
  float signs=1.-smoothstep(.16,.39,abs(fract(vWorldPos.z*.0035-.13)-.5));
  vec3 sodium=uSodiumAmberDeep*pool*.62+uSodiumAmber*core*.95;
  env+=sodium*ripple*sheen*(.35+.65*uBastionAtmoMix);
  env+=side*smoothstep(.0,178.,p.x)*(.16+signs*.35+.10*broken)*(1.-.62*uBastionAtmoMix);
  env+=vec3(1.1,.23,.04)*uFireMoatIntensity*(1.-smoothstep(.0,242.,p.y));
  float wet=min(1.,puddle*.88+(1.-rough)*(.24+sheen*.24));
  col=mix(col,env,wet*min(.60,fres*(.26+puddle*.66+sheen*.14)+puddle*.24));
  col+=mix(uFogColor,uSkyHorizon,.5)*f*f*f*(1.-rough)*sheen*.24*mat.b;
  col+=base*base*mat.a*lane*2.46;
  col+=side*.32*(1.-smoothstep(.32,5.2,abs(p.x-180.)));
  if (uRangePosRad.w>.5 && lane>.5) {
    float d=length(vWorldPos.xz-uRangePosRad.xy);
    float ring=1.-smoothstep(1.5,8.,abs(d-uRangePosRad.z));
    col+=vec3(.18,.92,1.)*(ring*.95+.12*(1.-smoothstep(.15*uRangePosRad.z,uRangePosRad.z,d)));
  }
  vec3 fog=mix(uFogColor,uSkyHorizon*.85+uKeyLight*.22,clamp(depth*.75,.0,1.));
  col=mix(col,fog,clamp(depth*depth*.82*uFogDensity,0.,.96));
  fragColor=vec4(underpass(col,depth,uSkyHorizon),1.);
}`;

export const PLATE_CITY=`#version 300 es
precision highp float;
uniform sampler2D uAlbedoTex,uEmissiveTex,uNormalTex,uRoughnessTex;
uniform vec3 uCamPos,uSkyHorizon,uFogColor,uKeyLight,uNeonPrimary,uNeonSecondary;
uniform float uRoadFarZ,uFogDensity;
uniform int uChapter;
in vec3 vWorldPos,vNormal;
in vec2 vUv;
in vec4 vExtra;
out vec4 fragColor;

float sector(vec2 uv) {
  const int letters[7]=int[7](31183,31143,31015,29842,31599,31661,0);
  const int digits[10]=int[10](31599,11415,29671,29647,23497,31183,31215,29257,31727,31695);
  vec2 cell=(uv-vec2(.10,.18))*vec2(11.25,10.869565);
  if (cell.x<0. || cell.x>=9. || cell.y<0. || cell.y>=5. || fract(cell.x)>=.78) return 0.;
  int i=int(cell.x);
  int digit=i==7?uChapter/10:uChapter%10;
  int bits=i<7?letters[min(i,6)]:digits[clamp(digit,0,9)];
  return float((bits>>(14-3*int(cell.y)-int(fract(cell.x)*3.846154)))&1);
}

void main() {
  float kind=vExtra.x,side=vExtra.y,seed=vExtra.z,power=vExtra.w;
  vec3 N=normalize(vNormal);
  vec3 light=side<0.?uNeonPrimary:uNeonSecondary;
  vec3 across=side<0.?uNeonSecondary:uNeonPrimary;
  float ndl=max(dot(N,vec3(.22,.78,.58)),0.);
  float depth=clamp(-vWorldPos.z/max(100.,abs(uRoadFarZ)),0.,1.35);
  vec3 col;
  if (kind<.5) {
    vec3 wall=texture(uAlbedoTex,vUv).rgb;
    vec3 lit=texture(uEmissiveTex,vUv).rgb;
    vec4 m=texture(uRoughnessTex,vUv);
    vec3 n=texture(uNormalTex,vUv).rgb*2.-1.;
    vec3 T=abs(N.x)>.5?vec3(0.,0.,-sign(N.x)):vec3(1.,0.,0.);
    N=normalize(N*max(n.z,.35)+T*n.x*.55+vec3(0.,n.y*.55,0.));
    vec3 V=normalize(uCamPos-vWorldPos);
    float rim=1.-clamp(dot(N,V),0.,1.);
    float key=max(dot(N,vec3(-side*.45,.65,.58)),0.);
    vec3 hemi=mix(uFogColor*.22,uSkyHorizon*.36,N.y*.5+.5);
    float lampZ=min(abs(vWorldPos.z+260.),abs(vWorldPos.z+920.));
    float wash=(1.-smoothstep(.0,330.,lampZ))*(1.-smoothstep(24.,260.,vWorldPos.y));
    col=wall*wall*(hemi+uKeyLight*key*.38+light*wash*.36)*m.b;
    col+=mix(uSkyHorizon*.5,across*.65,.06+.94*rim*rim*rim*rim)*m.a*(1.-m.r)*.55;
    col+=lit*lit*power*1.55;
  } else if (kind<1.5) {
    vec2 edge=abs(vUv-.5);
    float border=step(.43,edge.x)+step(.46,edge.y);
    float marks=step(.61,fract(vUv.y*4.6+seed))*step(edge.x,.29);
    vec3 signColor=mix(light,across,step(.5,fract(seed*3.7)));
    col=(signColor*(.34+marks*1.08)+min(1.,border)*(signColor*1.32+.52))*power;
  } else if (kind<2.5) {
    col=vec3(.045,.055,.082)*(.45+ndl*.75)+uSkyHorizon*.12*max(N.y,.0);
    col+=uKeyLight*.76*step(vUv.y,.09)+light*.62*step(.88,vUv.y);
  } else if (kind<3.5) {
    col=light*power*1.96;
  } else if (kind<4.5) {
    col=vec3(.063,.073,.093)*(.38+ndl*.82)+uSkyHorizon*.10*max(N.y,0.);
    float stripe=step(.8,power)*step(.8,vUv.y)*step(.35,fract(vUv.x*3.));
    col+=vec3(.99,.57,.12)*stripe;
  } else if (kind<5.5) {
    col=mix(light,across,step(.5,fract(seed*2.3)))*(.16+1.68*power*smoothstep(.76,.94,vUv.y));
  } else if (kind<6.5) {
    float stripe=1.-smoothstep(.07,.10,abs(.53-vUv.y));
    col=mix(vec3(.022,.032,.056),vec3(.25,.33,.42),stripe)*(.35+ndl*.75);
    col+=vec3(1.95,.13,.18)*step(.76,N.z)*step(abs(vUv.y-.46),.08)*step(.17,abs(vUv.x-.5));
  } else if (kind<7.5) {
    col=(side>0.?vec3(.09,.53,2.21):vec3(2.37,.12,.21))*power;
  } else {
    vec2 edge=abs(vUv-.5);
    float border=max(step(.475,edge.x),step(.44,edge.y));
    float chevron=abs(fract(vUv.x*3.)-.5);
    float arrow=step(abs(chevron-(.896-vUv.y)*1.06),.037)*step(.715,vUv.y)*step(vUv.y,.89);
    vec3 led=mix(vec3(1.55,1.18,.28),uNeonPrimary*1.4+.4,step(.55,vUv.x));
    col=vec3(.015,.026,.044)+led*sector(vUv)*1.82+light*(arrow*1.65+border*1.35*power);
  }
  float haze=clamp(depth*(.31+.69*depth)*.78*uFogDensity,0.,.93);
  vec3 fog=mix(uFogColor,uSkyHorizon*.82+uKeyLight*.22,min(1.,depth*.7));
  float glass=kind>6.5 || abs(kind-1.)<.5 || abs(kind-3.)<.5 ? .50 : 1.;
  fragColor=vec4(mix(col,fog,haze*glass),1.);
}`;
