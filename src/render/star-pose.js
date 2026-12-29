// Morning Star. Each of the three mechanisms has a fixed station on the
// outer race. The race turns with the carriage, not with frame rate.
// An empty station is an actual break in the silhouette. Bit zero always
// refers to the central iris and is not a fourth removable mechanism.
const STATIONS = [
  {bit:1,angle:Math.PI*7/6,color:0xff9e56},
  {bit:2,angle:Math.PI/2,color:0x69fbe2},
  {bit:4,angle:Math.PI*11/6,color:0xff6b45},
];

export function starPose(e,recoil=0) {
  const {cycle,motion,attack,dawn}=e.pose;
  const phase=cycle*Math.PI*2;
  const charge=dawn?.active ? dawn.charge : 0;
  const core=dawn?.pulse===0;
  const open=core ? .55+charge*.48 : charge*.32;
  const bob=Math.sin(phase)*motion;
  const roll=Math.cos(phase)*motion;
  const yaw=roll*.056;
  const y=39.7+bob*1.84-attack*3.5-recoil*2.11;
  const z=attack*6.7-recoil*4.3;
  const ringY=y+1.12;
  const ringZ=z-8.14;
  const tilt=.58;
  const radius=32.85;
  const cosine=1/Math.sqrt(1+tilt*tilt);
  const stations=[];
  for (const mount of STATIONS) {
    const a=mount.angle+yaw;
    const bearing=Math.cos(a);
    const lift=Math.sin(a);
    const mounted=!!(dawn?.modules&mount.bit);
    const active=mounted && mount.bit===dawn?.pulse;
    const arm=active ? 5.34*charge : 0;
    const x=bearing*(radius+arm);
    const dy=lift*(radius+arm)*cosine;
    const h=ringY+dy;
    const p=ringZ-dy*tilt+(active ? charge*5.18 : 0);
    stations.push({...mount,angle:a,x,y:h,z:p,mounted,active,arm});
  }
  return {phase,charge,core,open,bob,roll,yaw,y,z,ringY,ringZ,tilt,radius,stations};
}

// Counter-rotate the arms against the floating chassis. A joint closes to
// brace when its adjacent module fires, then extends on the impact beat.
export function starArm(p,side,attack) {
  const socket=p.stations[side<0 ? 0 : 2];
  const grip=socket.active ? p.charge : p.core ? p.charge*.61 : 0;
  const shoulder=13.34;
  const shoulderY=p.y+6.82+side*p.roll;
  const elbow=18.82+p.open*1.34+grip*1.3;
  const ey=p.y-3.84+attack*2.54+side*p.bob;
  const ez=p.z+2.91+side*p.roll*1.45;
  const hx=13.98+p.open*2.52-attack*3.42-grip*1.34;
  const hy=p.y-12.91+side*p.bob*1.93+p.open*7.92+attack*6.67+grip*4.34;
  const hz=p.z+13.91+attack*7.08-side*p.roll*2.17+grip*1.91;
  return {shoulder,shoulderY,elbow,ey,ez,hx,hy,hz,grip};
}
