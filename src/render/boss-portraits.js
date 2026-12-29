// HUD / stage intel. Draw the parts that identify a chapter boss at 24–66 px.
// Each face is built on first request. Retain only geometry for the 16 chapters,
// never document nodes, bitmaps or WebGL contexts. All path data is local.
import { chiefId } from './chief-kinds.js';

const INK='#091422', HAZE='#23394f', STEEL='#8097ac', PEARL='#ecfcff';
const MINT='#93fff2', GOLD='#ffcb57', RED='#ff7049', VIOLET='#f587ff';
const H='hull', T='trim', A='alloy', G='glass';
let stored, serial=0;

function sketch(id) {
  const paths=[];
  const part=(fill,d,stroke=INK,width=1.15,mirror=false)=>
    paths.push({fill,d,stroke,width,mirror});
  const pair=(fill,d,stroke,width)=>{
    part(fill,d,stroke,width);
    part(fill,d,stroke,width,true);
  };
  const light=(fill,d)=>part(fill,d,null);
  const edge=(fill,d)=>pair(fill,d,null);
  const dot=(x,y,r,fill,border=INK,w=1.1,both=false)=>{
    const d=`M${x-r} ${y}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0`;
    (both?pair:part)(fill,d,border,w);
  };
  const pairDot=(x,y,r,fill,border,w)=>dot(x,y,r,fill,border,w,true);
  const rim=(d,col,width)=>part('none',d,col,width);
  let hull,trim,glow;
  switch (id) {
    case 'convoy': // twin floodlights and split gate
      hull=['#98b4d3','#3d5675','#1a2747']; trim=['#fff1a1','#ffbd43','#b56024']; glow=MINT;
      pair(A,'M6 25V7H9V11H12V7H15V27Z');
      pair(H,'M6 12H15V22H6Z');
      pairDot(10.5,17,3,GOLD,INK,1.7);
      part(H,'M15 27V18Q15 9 24 9T33 18V27Z');
      light(A,'M17 15Q18 10 24 10T31 15Z');
      part(G,'M18 22V17H30V22Z',INK,1.5);
      pair(H,'M4 22L21 21L23 24V42L6 40Z');
      pair(G,'M6 24L20 24L19 28L7 27Z');
      pair(T,'M7 30H12V38H8Z');
      edge(INK,'M7 32H12V33H7ZM8 35H12V36H8Z');
      dot(24,34,8,T); dot(24,34,5,INK,MINT,1.4);
      part(GOLD,'M22 32L24 31L26 32V35L24 37L22 35Z',null);
      edge(PEARL,'M4 21L20 20V21L5 23Z');
      break;
    case 'tide': // sextant and compass on the pilot's brow
      hull=['#63b7e8','#235b8c','#123353']; trim=['#fff2b2','#d79a55','#885734']; glow=MINT;
      pair(H,'M18 20Q2 21 5 38L10 43L9 37Q8 31 20 29Z');
      pairDot(8,31,2.6,G); pairDot(8,37,1.5,G,null);
      pair(T,'M15 12L4 6L9 17L15 23Z');
      edge(MINT,'M3 4L9 9L6 10ZM5 17L10 15L12 18L7 20Z');
      part(H,'M10 23Q9 5 24 5T38 23L33 32L24 37L15 32Z');
      pair(G,'M10 19L16 22V25L10 22ZM10 23L17 26V29L11 26Z');
      pair(A,'M17 34H22L22 43Z');
      pair(GOLD,'M14 29L23 32V36L16 34Z',INK,1.7);
      dot(24,20,11,T); dot(24,20,8.5,'#102a40');
      edge(MINT,'M16 19H19V21H16Z');
      light(PEARL,'M23 12H25V15H23ZM23 25H25V28H23Z');
      light(RED,'M16 14L26 18L22 22Z'); light(MINT,'M32 26L22 22L26 18Z');
      dot(24,20,1.8,PEARL,null);
      break;
    case 'relay': // two different polarities, with a crystal suspended between
      hull=['#abedff','#42b4e4','#23327b']; trim=['#ffb1ff','#c256fc','#512396']; glow='#ff914d';
      part(H,'M10 31L5 19L5 8L14 16L16 24Z');
      part(T,'M38 31L43 19L43 8L34 16L32 24Z');
      part(H,'M14 20L16 5L24 15L22 22Z');
      part(T,'M34 20L32 5L24 15L26 22Z');
      edge(PEARL,'M6 11L11 17L10 21ZM17 7L18 16L21 17Z');
      rim('M22 13A14 14 0 0 0 20 40',MINT,3);
      rim('M26 13A14 14 0 0 1 28 40',VIOLET,3);
      dot(24,26,11,INK,A,2);
      part(G,'M24 16L30 23V29L24 35L18 29V23Z','#ff7641',1.3);
      light(PEARL,'M24 17L25 26L24 32L23 26Z');
      pair(G,'M14 36L17 39L14 43L11 39Z');
      break;
    case 'siege': // twin mortar bores and green armour
      hull=['#bdce94','#6d855a','#2e423e']; trim=['#fff3b1','#ffa954','#a14f2d']; glow=GOLD;
      part(H,'M6 36L8 13L15 8H33L40 13L42 36L36 41H12Z');
      part(A,'M14 21L19 12H29L34 21Z');
      part(G,'M19 9L20 7H28L29 9V13H19Z');
      pair(H,'M4 36V27L9 24H13V39H6Z');
      pairDot(11.5,16,8,A);pairDot(11.5,16,5.8,INK,RED,1);
      pairDot(11.5,16,2.2,GOLD,null);
      part(H,'M12 25L24 22L36 25L37 32H11Z');
      edge(PEARL,'M13 26L23 23V24L14 27Z');
      part(H,'M10 31H38V37H10Z');
      pairDot(14,34,2.1,G,INK,.8);
      part(T,'M9 38H39L37 42H11Z');
      light(INK,'M13 42L16 38H19L16 42ZM21 42L24 38H27L24 42ZM29 42L32 38H35L32 42Z');
      break;
    case 'molten': // mismatched eyes, salt crystals and turbine blades
      hull=['#ca7043','#713736','#321d2d']; trim=['#ffe48d','#ff9b39','#ac402a']; glow='#ff9347';
      pair(H,'M5 24V15L16 21L23 26L18 36L8 38Z');
      pair(A,'M18 20L12 8L12 16L5 10L8 23Z');
      edge(MINT,'M6 11L13 20L12 22ZM13 10L18 21L15 19Z');
      pair(G,'M15 14Q12 9 16 4L19 13Z');
      part(H,'M14 10L22 15H26L34 10L32 21L27 26H21L16 21Z');
      part(T,'M21 14L24 8L27 14Z');
      part(MINT,'M16 16L23 18L21 21L17 20Z');
      part(GOLD,'M32 16L25 18L27 21L31 20Z');
      edge(GOLD,'M6 25L12 26V29L6 28ZM9 38L11 41L12 37Z');
      dot(24,33,10,T);dot(24,33,8,INK);
      for(let i=0;i<6;i++){
        const a=Math.PI*i/3,c=Math.cos(a),s=Math.sin(a);
        const pt=(x,y)=>[24+Math.round(x*c-y*s),33+Math.round(x*s+y*c)].join(' ');
        light(i%2?A:G,`M${pt(0,-2)}L${pt(2,-7)}L${pt(-2,-7)}L${pt(-2,-2)}Z`);
      }
      dot(24,33,3,PEARL,'#ffa040',1.4);
      break;
    case 'eclipse': // open corona and an occluded moon
      hull=['#947cdb','#483874','#1c153a']; trim=['#ffeaa4','#ecac58','#905d34']; glow='#e4fdff';
      dot(24,21,16,'#05051a',T,2);
      light('#fff3bd','M33 8A16 16 0 0 0 9 25A15 15 0 0 1 33 8Z');
      light(A,'M22 8L24 2L26 8ZM37 11L43 8L40 14ZM9 14L4 8L12 11ZM7 24L2 21L8 20Z');
      pair(H,'M3 34L6 19L13 24L16 37L11 34L9 40L7 31Z');
      pair(T,'M5 26L16 27V30L5 29Z');
      part(H,'M13 24L17 15L24 12L31 15L35 24L32 30L24 35L16 30Z');
      part(INK,'M14 23L24 25L34 23L31 30L24 32L17 30Z');
      pair(T,'M24 21L13 12L17 22L24 25Z');
      pair(G,'M16 23L22 25V28L18 27Z',null);
      dot(24,20,2,G,T);
      dot(24,37,6,G,T,1.6);dot(27,37,5,'#07081d',null);
      break;
    case 'tether': // twin anchors, brass winches, domed diving helmet
      hull=['#aac1ce','#557a95','#223753']; trim=['#ffe7a0','#d68b48','#984521']; glow=MINT;
      pair(T,'M8 4L13 7L16 16H10Z');
      pair(A,'M5 11L16 10L19 21L7 26L4 22Z');
      pair(T,'M5 17L16 14L17 17L6 21Z');
      part(H,'M13 14L18 8H30L35 14L33 30L24 37L15 30Z');
      dot(24,18,8,T); dot(24,18,6,HAZE);
      pair(G,'M18 17L20 15L23 16L23 20L20 20Z',null);
      dot(24,31,7,T);dot(24,31,5,INK);
      rim('M24 28V34M21 31Q24 37 27 31',GOLD,1.7);
      pairDot(9,27,5,H);pairDot(9,27,3,T);pairDot(9,27,1.3,GOLD,null);
      pair(T,'M8 30H10V37L14 35L13 33L17 32L16 37L10 41L8 41L3 37L2 32L6 33L5 35L8 37Z');
      edge(PEARL,'M8 13L14 11V13L8 15ZM2 32L6 33L4 35ZM13 33L17 32L15 35Z');
      break;
    case 'beacon': // wet wings with hanging lamps on pivoting brackets
      hull=['#a4f0db','#5daea0','#1f4e60']; trim=['#ffe49b','#dc9c44','#8c5233']; glow=MINT;
      part(H,'M22 10L24 3L26 10Z');
      part(T,'M16 25Q15 8 24 8T32 25Z');
      part(HAZE,'M16 16Q24 11 32 16V20Q24 16 16 20Z');
      pair(H,'M18 22L8 7L16 11L21 21Z');
      pair(H,'M22 27Q7 12 2 21L7 24L15 24Z');
      edge(PEARL,'M3 20Q9 16 16 22Q8 19 3 21Z');
      pair(T,'M3 20L17 23L21 27L7 23Z');
      pair(T,'M7 22H10V29H7Z');
      pairDot(8.5,32,6.3,T);pairDot(8.5,32,4.5,G);pairDot(8.5,32,1.6,PEARL,null);
      pair(T,'M8 38L10 38L9 42Z');
      pair(HAZE,'M13 26L20 28L17 40L15 35Z');
      pair(G,'M19 28L25 32L19 36L16 32Z');
      dot(24,24,6,T);dot(24,24,3.8,G);dot(24,24,1.5,PEARL,null);
      part(T,'M21 32L24 30L27 32L24 40Z');
      break;
    case 'rail': // chimney caps, stoked boiler and toothed cutter drum
      hull=['#f89466','#a94328','#642537']; trim=['#fff6ad','#f3b253','#a86032']; glow='#ff8640';
      pair(H,'M7 15L9 9H16L18 27H8Z');
      pair(A,'M6 6H16L17 11H6Z');
      pair(INK,'M8 8H15V10H8Z');
      part(H,'M7 29V16L17 13L19 10H29L31 13L41 16V29Z');
      pair(INK,'M8 18L17 16L14 25L8 24Z');
      pair(GOLD,'M9 19L15 18L14 21L9 22Z',null);
      dot(24,23,11,T);dot(24,23,9,H);dot(24,23,6.5,INK);
      part(G,'M19 26L20 20H22V26ZM23 26V18H25V26ZM26 26V20H28L29 26Z',null);
      pairDot(8,29,4,A);pairDot(8,29,2,G,null);
      part(A,'M4 35L8 32H40L44 35V40L40 42H8L4 40Z');
      part(INK,'M7 34H41V40H7Z');
      pair(T,'M8 35H15L11 43ZM16 35H23L19 43Z',INK,.75);
      edge(A,'M11 35L14 32L17 35ZM19 35L22 32L24 35Z');
      break;
    case 'citadel': // porcelain armour and three detachable stations
      hull=['#fffffa','#d8d9c6','#718896']; trim=['#fff6bd','#f9c05c','#946032']; glow=MINT;
      dot(24,23,17,'#1d4354',T,2);
      pair(H,'M18 19L8 9L13 20L4 16L11 26L17 27Z');
      edge('#258bba','M10 15L17 21L18 24L12 21Z');
      pair(T,'M14 21L8 9L17 18L21 25Z');
      part(H,'M14 22L18 15L24 12L30 15L34 22L30 32H18Z');
      part(INK,'M15 21L24 24L33 21L29 28L24 32L19 28Z');
      pair(T,'M24 21L14 15L20 22L24 25Z');
      pair(G,'M17 22L23 23V25L20 25Z',null);
      dot(24,35,7,HAZE,T,2);
      light(MINT,'M24 29L26 33L30 35L26 37L24 41L22 37L18 35L22 33Z');
      dot(24,35,1.9,PEARL,null);
      dot(24,8,5,T);dot(24,8,3,G);
      pairDot(8,33,5,T);pairDot(8,33,3,HAZE);
      light(GOLD,'M4 32H11V34H4Z');
      light(RED,'M38 30H40V36H38ZM41 30H43V36H41Z');
      break;
    case 'rescue': // orange pincers, welding mask and the tow ring
      hull=['#ffc668','#e8682d','#8f2c1c']; trim=['#fffbc2','#ffcc74','#d46838']; glow=MINT;
      pair(H,'M18 23L9 29L14 33L10 42L17 37L21 30Z');
      pair(A,'M13 16L14 5L20 6L20 18Z');
      pair(T,'M13 4L20 5L19 9L12 8Z');
      part(H,'M9 19L15 12L24 16L33 12L39 19L37 26L24 35L11 26Z');
      pair(T,'M14 20L9 11L19 17Z');
      part(HAZE,'M12 19L24 23L36 19L33 28L24 34L15 28Z');
      pair(G,'M13 20L23 23L19 27L15 25Z');
      pairDot(18,23,1.4,INK,null);
      pair(H,'M12 18L16 15L24 22L21 23Z');
      pair(H,'M3 22L6 21L9 27L10 24L14 24L14 32L10 36L5 34L3 30Z');
      pair(T,'M3 23L6 15L8 24ZM9 25L9 18L14 25Z');
      pairDot(10,32,3,A); pairDot(10,32,1.4,GOLD,null);
      dot(24,33,5,T);dot(24,33,3,INK);
      break;
    case 'refraction': // serrated mirror wings and faceted diadem
      hull=['#eef8ff','#8bb6e1','#375e94']; trim=['#f4daff','#b694fc','#683d99']; glow=MINT;
      pair(T,'M18 28L14 19L5 8L17 12L16 7L23 18Z');
      part(T,'M16 27L18 11L24 5L30 11L32 27Z');
      light(PEARL,'M18 14L24 9L30 14L24 12ZM17 20L24 17L31 20V23L24 20L17 23Z');
      pair(H,'M19 30L11 30L2 16L14 17Z');
      edge('#b9f5ff','M3 17L14 18L10 24Z');
      edge('#4280bd','M19 29L14 18L10 24Z');
      pair(A,'M5 23L10 25L7 32ZM9 26L14 27L11 36ZM13 28L18 30L15 39Z');
      pair(T,'M13 32L19 31L17 38L11 41L14 36Z');
      pair(H,'M21 33L13 23L14 16L21 21L24 31Z');
      edge(PEARL,'M14 17L19 23L22 30L17 24Z');
      part(T,'M19 24L24 11L29 24L24 34Z');
      light(MINT,'M20 24L24 12V24Z');
      light(PEARL,'M20 24H24V32Z');
      pair(G,'M19 27L24 31L21 36L16 33Z');
      part(A,'M21 34L24 32L27 34L24 42Z');
      break;
    case 'sluice': // splayed gills at the ends of the two gate housings
      hull=['#99dad1','#28899b','#174967']; trim=['#c0fff9','#5ee2e4','#207798']; glow='#9ff9d5';
      pair(A,'M11 20V6H18V19Z');
      pair(HAZE,'M12 9H17V18H12Z');
      edge(MINT,'M12 10H17V12H12ZM12 14H17V16H12Z');
      pair(T,'M13 26L4 20L7 18L3 13L10 15L13 22Z');
      pair(T,'M10 23L2 21L4 26L11 29L3 30L6 34L14 31Z');
      part(H,'M7 27Q6 16 16 16Q24 9 32 16Q42 16 41 27L38 33L28 39H20L10 33Z');
      pair(T,'M12 20L17 13L21 18L19 20Z');
      pairDot(14,22,5.5,INK,H,1.6); pairDot(14,22,3.6,G,null);
      pairDot(15,22,1.9,INK,null);
      pair(H,'M8 19L11 14L20 21L19 23Z');
      pair(T,'M5 31L13 33L17 37L10 37Z');
      part(INK,'M9 31Q24 24 39 31L32 37L24 39L16 37Z');
      edge(PEARL,'M12 31L17 29L16 35ZM19 29L22 29L21 32ZM19 37L22 33L23 38Z');
      pairDot(21,25,1.2,INK,null);
      rim('M15 37Q24 42 33 37',MINT,1.6);
      break;
    case 'airlift': // hover nacelles, central broodship, suspended cargo
      hull=['#9ba2bf','#5c6796','#2d304e']; trim=['#fff6a2','#ffc046','#c55921']; glow='#7ce9ff';
      pair(H,'M9 11L22 16L21 25L7 22Z');
      pairDot(10,15,7.5,A); pairDot(10,15,5.5,INK);
      edge(STEEL,'M5 13L9 13L10 15L6 16ZM8 10L11 10L11 15L9 15ZM13 11L15 14L11 16L10 14ZM15 17L13 19L10 16L10 15ZM9 20L6 18L10 15L11 16Z');
      pairDot(10,15,2.4,GOLD);
      pair(T,'M6 21L12 22L14 30L8 27Z');
      edge(MINT,'M8 23L11 24L10 28Z');
      part(H,'M14 18L19 7H29L34 18L30 28H18Z');
      part(T,'M17 12L19 7H29L31 12L24 10Z');
      part(INK,'M15 18L24 15L33 18L30 24H18Z');
      pair(G,'M16 18L22 19L23 22L18 21Z',null);
      pair(A,'M15 25L18 23L20 29L17 33L12 37Z');
      part(T,'M17 30L24 26L31 30V39L24 43L17 39Z');
      part(HAZE,'M20 31L24 29L28 31V37L24 40L20 37Z');
      light(GOLD,'M21 32L24 34L27 32V35L24 37L21 35Z');
      break;
    case 'salvage': // striped crane and twin poles
      hull=['#edd483','#bd873b','#76422c']; trim=['#e8ddd4','#aca9a0','#615463']; glow='#8bdfff';
      pair(A,'M4 23L6 8L11 6L19 16L17 26Z');
      pair(H,'M4 13L8 7L11 8L14 14Z');
      pair(INK,'M5 18L11 15L15 19L13 25H6Z');
      pairDot(10,21,3,T);pairDot(10,21,1.4,INK,null);
      part(H,'M13 21L15 9L20 6H28L33 9L35 21L29 27H19Z');
      part(INK,'M14 14L24 16L34 14L32 21L24 23L16 21Z');
      pair(GOLD,'M16 16L23 18V20L18 19Z',null);
      light(INK,'M16 12L19 8H22L19 12ZM22 12L25 8H28L25 12ZM28 12L30 9L32 12Z');
      pair(A,'M5 24L10 26L13 37L8 36Z');
      part(H,'M12 40V32A12 12 0 0 1 36 32V40H29V32A5 5 0 0 0 19 32V40Z',INK,1.7);
      rim('M14 32A10 10 0 0 1 34 32',GOLD,1.5);
      part(RED,'M12 34H19V41H12Z');
      part(G,'M29 34H36V41H29Z');
      light(PEARL,'M21 37L25 31V35H28L23 41V37Z');
      break;
    case 'fortress': // castellated armoured engine with flank cars
      hull=['#fd8974','#b83a3b','#60233b']; trim=['#fff5df','#d9ceba','#92776a']; glow='#ffad47';
      pair(H,'M3 34V17L6 14H14L18 19V37H7Z');
      pair(T,'M4 15V8H7V11H10V8H13V15Z');
      pair(A,'M5 25V19H13V25Z');
      pair(INK,'M6 23V21H12V23Z');
      pairDot(9,32,5,A);pairDot(9,32,3,INK);pairDot(9,32,1.5,GOLD,null);
      part(H,'M12 35L15 12H33L36 35L24 42Z');
      part(T,'M14 13V5H19V8H22V5H26V8H29V5H34V13Z');
      part(INK,'M15 17L24 20L33 17L32 24L24 26L16 24Z');
      pair(G,'M16 18L23 21V24L17 22Z',null);
      part(T,'M13 29L24 25L35 29L34 34L24 40L14 34Z');
      part(INK,'M16 30L24 27L32 30L31 33L24 37L17 33Z');
      light(GOLD,'M19 30H21V34H19ZM23 29H25V35H23ZM27 30H29V34H27Z');
      pair(A,'M12 36L23 41V43L8 39Z');
      break;
    default: return null;
  }
  return {hull,trim,glow,paths};
}

function node(doc,tag,attrs) {
  const el=typeof doc.createElementNS==='function'
    ? doc.createElementNS('http://www.w3.org/2000/svg',tag)
    : doc.createElement(tag);
  for (const name in attrs) if (attrs[name]!=null) el.setAttribute(name,String(attrs[name]));
  return el;
}

export function bossPortrait(doc,stageNumber,bossKind,size=44) {
  const id=chiefId(stageNumber,bossKind);
  if (!id || !doc || (typeof doc.createElementNS!=='function' && typeof doc.createElement!=='function')) return null;
  stored ||= new Map();
  if (!stored.has(id)) stored.set(id,sketch(id));
  const face=stored.get(id);
  if (!face) return null;
  const px=Number.isFinite(size)?Math.max(12,Math.min(256,Math.round(size))):44;
  const svg=node(doc,'svg',{
    class:'catalog-icon boss-portrait',viewBox:'0 0 48 48',width:px,height:px,
    style:`width:${px}px;height:${px}px;min-width:${px}px;min-height:${px}px;flex:0 0 ${px}px;display:block`,
    'data-icon':bossKind,'data-testid':'catalog-icon-'+bossKind,'data-boss':id,
    'data-paths':'chief:'+id,'aria-hidden':'true',focusable:'false',
    'stroke-linejoin':'round','stroke-linecap':'round',
  });
  // Two matching portraits can coexist in a mounted dialog and the HUD.
  const prefix='ff-face-'+(++serial)+'-';
  const defs=node(doc,'defs');
  svg.appendChild(defs);
  const inks={};
  function metal(name,colors) {
    const grad=node(doc,'linearGradient',{id:prefix+name,x1:'.2',x2:'.45',y1:'0',y2:'1'});
    colors.forEach((color,i)=>grad.appendChild(node(doc,'stop',{
      offset:i/(colors.length-1),'stop-color':color,
    })));
    defs.appendChild(grad);
    inks[name]='url(#'+prefix+name+')';
  }
  metal(A,[PEARL,'#99afc5','#d3e3e9','#546880','#a7b8c9']);
  metal(H,face.hull);
  metal(T,face.trim);
  metal(G,[PEARL,face.glow,face.glow]);
  const path=attrs=>svg.appendChild(node(doc,'path',attrs));
  path({d:'M8 1H40L47 8V40L40 47H8L1 40V8Z',fill:INK,stroke:inks[A],'stroke-width':1.4});
  path({d:'M9 3H39L45 9V24H3V9Z',fill:inks[H],opacity:.35});
  path({d:'M4 36V39L9 44H14M34 44H39L44 39V36',fill:'none',stroke:face.glow,'stroke-width':1.3,opacity:.7});
  for (const {d,fill,stroke,width,mirror} of face.paths) path({
    d,fill:inks[fill]||fill,stroke:inks[stroke]||stroke,'stroke-width':stroke?width:null,
    transform:mirror?'translate(48 0) scale(-1 1)':null,
  });
  return svg;
}
