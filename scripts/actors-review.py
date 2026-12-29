"""Offline render comparison. Requires Playwright for Python and a Chromium binary.
Exercises the shipped ESM renderer directly on seeded fixtures. Use check-browser.py
to test the packaged game, its controls and start-up separately.
"""
import argparse
import json
import os
import statistics
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://localhost/'
HTML = '''<!doctype html><meta charset="utf-8"><style>
body {margin:0;overflow:hidden;background:#0d1014}
canvas {position:absolute;inset:0;width:100%;height:100%}
</style><body><canvas id="game"></canvas><canvas id="overlay"></canvas></body>'''

SETUP = r"""async ({backend, seed, stage, size, portrait, sampled, facing}) => {
  const [{createRun}, {spawnEnemy}, {ENEMIES}, {createRenderer}, {createWebGL2BattleRenderer}, {getGatlingBattleSprites}] =
    await Promise.all(['state', 'systems/movement', 'data/enemies', 'render/renderer', 'render/gl/index', 'render/gatling-assets']
      .map(file => import('/src/' + file + '.js')));
  const cv = document.getElementById('game');
  const hud = document.getElementById('overlay');
  const renderer = portrait ? {} : backend === 'gl' ? createWebGL2BattleRenderer(cv,hud) : createRenderer(cv);
  if (!renderer) throw new Error('Renderer unavailable: '+backend);
  window.r = renderer;
  const sampleEnemy = sampled ? (await import('/src/render/actor-motion.js')).sampleEnemy : e=>e;
  window.newState = () => createRun({stage, seed, runId:'actors-'+seed});
  const units = ['walker','hyena','heavy','twohead','crow','wasp','basketball','tennis','antenna','shield','armored','bandage','flame','lizard','frostbeast','berserker','splitter','burrower','mini_rusher'];
  const bosses = ['boss_corpse_ball','boss_glutton','boss_abyssal','boss_troll','boss_harvester','boss_elem_breaker','boss_flame_overlord','boss_storm_vanguard','boss_warden','boss_chaos_maker','boss_wasp_queen'];
  const frontier = ['convoy','tide','relay','siege','molten','eclipse','tether','beacon','rail','citadel','rescue','refraction','sluice','airlift','salvage','fortress'];
  const chapterBoss = [8,2,5,4,6,9,7,10,0,9,1,10,2,10,8,4].map(i => bosses[i]);
  const sector = stage>=201 && stage<=360 ? Math.floor((stage-201)/10) : 5;
  window.setScene = (name='close') => {
    const s = window.s = newState();
    s.runId+='-'+name; s.time = 12; s.tick = 720; s.wave.current=17;
    function add(kind, x, y, i=0, extra={}) {
      const e=spawnEnemy(s,kind,{x,y, hp:6000, exactStats:true, isElite:extra.isElite});
      Object.assign(e,{prevX:x, prevY:y, strideDistance: 37+i*4, prevStrideDistance: 37+i*4,facingX:facing,prevFacingX:facing},extra);
      e.originY = y; e.originStride=37+i*4;
      e.originX = x;
      if (i%4===0&&name==='crowd') {e.hp*=.7; e.statuses.burn={type:'burn',remaining:1.25};}
      if (i%4===2&&name==='crowd') e.statuses.slow={type:'slow',remaining:1};
      return e;
    }
    if(name==='close'){
       const kinds = ['walker','hyena','armored','berserker','shield','lizard','bandage','crow','heavy','twohead','flame','wasp','splitter','burrower','antenna'];
       for(let i=0;i<kinds.length;i++) add(kinds[i],50+(i%5)*65,488-Math.floor(i/5)*62,i);
    } else if(name==='crowd'){
       const gap=Math.min(39,430/Math.max(1,Math.ceil(size/10)-1));
       for(let i=0;i<size;i++) add(units[(i*7)%units.length], 28+(i%10)*33, 474-Math.floor(i/10)*gap+5*Math.sin(i*3),i,{isElite:i%19===0});
       add(bosses[9],190,405,111);
    } else if(name==='bosses'||name==='frontier') {
       const kinds=name==='frontier'?chapterBoss.slice(0,stage>260?10:6):bosses;
       for(let i=0;i<kinds.length;i++){
         const base = name==='frontier'?3:4;
         add(kinds[i], (360/base)*(.5+i%base),464-Math.floor(i/base)*97,i, name==='frontier'?{frontier:frontier[i],frontierRule:frontier[i],frontierStacks:5}:{});
       }
    } else if(name.startsWith('relay-')) {
       const air=name.includes('air');
       const at=name.endsWith('near')?245:name.endsWith('mid')?83:2;
       const wave=air?16:18;
       s.wave.current=wave;
       const carrier=add(air?'crow':'shield',268,at,1,
         {waveNum:wave,frontier:'citadel',frontierRule:'citadel',frontierPriority:true,frontierRelay:true,
          frontierWindow:4.6,frontierDue:14.08,frontierStacks:3});
       const pulse={id:carrier.id,bit:2,at:9.48,until:14.08,hits:1,relay:wave};
       s.systems.frontier={wave,id:'citadel',rule:'citadel',modules:6,pulse};
       for(let i=0;i<14;i++) add(units[i*7%units.length],48+65*(i%5),402-106*Math.floor(i/5),i+3);
    } else if(name.startsWith('lane-')) {
       const next=name==='lane-right';
       const center=name==='lane-middle';
       s.endless=true;
       s.wave.current=next?80:center?75:65;
       s.systems.waves={};
       s.systems.waves.endlessSignal={wave:s.wave.current,first:center?1:0,
         second:next?2:null,step:next?1:0,elapsed:name==='lane-near'?5.6:2.1,
         duration:next?8.4:6.4,held:name==='lane-near'?.766:name==='lane-held'?.41:0,
         result:name==='lane-cancelled'?'held':null};
       for(let i=0;i<25;i++) add(units[(i*7)%units.length],
         50+i%5*64,440-Math.floor(i/5)*83,i,{isElite:i%9===0});
    } else if(name==='cable'||name==='pursuit') {
       const pursuing=name==='pursuit';
       const id=stage>=291?'citadel':'tether';
       const common={frontier:id,frontierRule:'tether',frontierPriority:true,
         frontierWindow:pursuing?3.2:6.2,frontierDue:s.time+(pursuing?.89:3.1),
         frontierStacks:pursuing?2:1};
       const a=add('armored',76,320,0,{...common,isElite:true});
       const b=pursuing?null:add('crow',275,394,1,{...common,frontierAuxiliary:true});
       s.trial=pursuing;
       s.systems.frontier={id,rule:'tether',link:{aId:a.id,bId:b?.id||'down',
         at:s.time-3.1,until:a.frontierDue,remainingId:pursuing?a.id:null}};
       for(let i=0;i<10;i++) add(units[i],54+63*(i%5),453-240*Math.floor(i/5),i+2);
    } else if(['beacon','beacon-edge','blackout'].includes(name)) {
       const id=stage>=291?'citadel':'beacon';
       s.trial=name==='blackout';
       s.systems.frontier={id,rule:'beacon',beamX:s.trial?null:name==='beacon-edge'?20:158};
       for(let i=0;i<12;i++){
         const x=63+i%4*83;
         const hidden=s.trial||Math.abs(x-s.systems.frontier.beamX)>46;
         const marked=i===1||i===6||i===8;
         add(['armored','crow','walker','heavy'][i%4],x,437-Math.floor(i/4)*119,i,
           marked?{frontier:id,frontierRule:'beacon',frontierRevealed:!hidden,isElite:true,
             frontierPriority:hidden,frontierWindow:3.8,frontierDue:hidden?s.time+2.6:0,
             frontierStacks:hidden?6:0}:{});
       }
    } else if(name==='rail') {
       const id=stage>=291?'citadel':'rail';
       s.systems.frontier={id,rule:'rail'};
       for(let i=0;i<12;i++){
         const x=63+i%4*83;
         const active=i===1||i===6;
         const marked=active||i===8;
         add(['heavy','armored','shield','walker'][i%4],x,405-Math.floor(i/4)*143,i,
           marked?{frontier:id,frontierRule:'rail',frontierCarrier:true,isElite:true,
             frontierPriority:active,frontierWindow:3.8,frontierDue:active?s.time+(i===1?.8:2.1):0,
             frontierStacks:active?(i===1?1:3):0}:{});
       }
    } else if(name.startsWith('scrap')) {
       const f=s.systems.frontier={id:'salvage',rule:'salvage',scraps:[]};
       const x=153, y=name.includes('far')?104:224;
       const lift=name.includes('coil')||name.includes('reverse');
       const carrier=lift?add('heavy',x,y-47,1,{frontier:'salvage',frontierRule:'salvage',frontierMagnet:true,
         frontierPriority:true,frontierDue:s.time+1.81,frontierWindow:5.1,frontierStacks:1,isElite:true}):null;
       if(lift) f.magnet={id:carrier.id,x,y,prevX:x,prevY:y-1,at:s.time-3.3,until:s.time+1.8,
          charge:.79,reversing:name.includes('reverse')};
       const group=[[x-47,y+28],[x+36,y-9],[x+7,y+57],[x+120,y+68],[x-12,y+177]];
       f.scraps=group.map(([x,y],i)=>({x,y,prevX:x-1,prevY:y-1,id:'s-'+i,radius:10,wave:i+1,hold:i===2?.81:0}));
       if(name.includes('blast')) {
          f.flash={at:s.time-.19,until:s.time+.29,detonated:true,radius:68,points:f.scraps};
          f.scraps=[];
       }
       if(name.includes('mix'))for(let i=0;i<28;i++)add(units[i%units.length],32+(i%7)*50,120+Math.floor(i/7)*78,i);
    } else if(name.startsWith('pod')) {
       const f=s.systems.frontier={id:'airlift',rule:'airlift'};
       const lift=name.includes('lift');
       const guided=name.includes('guide'),locked=name.includes('lock');
       const armed=guided || name.includes('ally');
       const impact=name.includes('burst');
       const t=locked?.93:.47;
       const y=name.includes('far')?35:205;
       const x=name.includes('left')?42:133;
       const targetX=locked?x+15:x+66;
       const targetY=locked?y+9:y+94;
       const carrier=lift?add('wasp',x-9,y-15,3,{frontier:'airlift',frontierRule:'airlift',
         frontierPriority:true,frontierWindow:3.8,frontierDue:s.time+1.5,frontierStacks:3,frontierPayload:true}):null;
       if(impact) f.burst={x:targetX,y:targetY,age:.21,at:s.time-.16,until:s.time+.32,radius:70,armed,guided,hits:3};
       else f.pod={id:'drop-4',carrierId:carrier?.id,queen:false,side:1,phase:lift?'lift':'drop',
         x,y,prevX:x-.66,prevY:y-.77,radius:12,blastRadius:70,targetX,targetY,
         armed,guided,charge:armed?7:4,need:7,jam:name.includes('jam')?.27:0,guide:guided?.18:0,
         at:s.time-3.2*t,until:s.time+3.2*(1-t)};
       if(name.includes('mix')||impact) for(let i=0;i<28;i++) {
         const xx=27+(i%7)*51,yy=112+Math.floor(i/7)*86;
         add(units[i%units.length],xx,yy,i);
       }
    } else if(name.startsWith('sluice')) {
       const f=s.systems.frontier={id:'sluice',rule:'sluice'};
       const side=name.includes('left')?-1:1;
       const aligned=name.includes('hold')||name.includes('lock');
       const motion=aligned?side:side*-.73;
       const x=aligned?180+side*114:name.includes('far')?180:180-side*48;
       const y=aligned?270:name.includes('far')?80:name.includes('late')?275:175;
       const flash=name.includes('caught')||name.includes('lost');
       if(name.includes('mix')||flash) for(let i=0;i<24;i++) {
          const xx=30+(i%6)*60,yy=98+Math.floor(i/6)*72;
          add(units[i%units.length],xx,yy,i);
       }
       f.flow=motion;
       if(flash) {
          const ok=name.includes('caught');
          const points=s.enemies.filter(e=>(e.x-180)*side>0).slice(0,4).map(e=>({x:e.x,y:e.y}));
          f.splash={ok,x:ok?180+side*88:180+side*29,y:300,side,at:s.time-.13,until:s.time+.39,points};
       } else {
          const left=(300-y)/230*7.2;
          f.mine={x,y,prevX:x-motion*.9,prevY:y-.56,side,input:aligned?side:0,locked:name.includes('lock'),
            at:s.time-7.2+left,until:s.time+left,reverseAt:name.includes('surge')?s.time-.31:name.includes('warn')?s.time+1:0};
       }
    } else if(name.startsWith('prism')) {
       const id='refraction',f=s.systems.frontier={id,rule:id,rays:[]};
       const armed=name.includes('charge')||name.includes('echo')||name.includes('strong')||name.includes('free');
       const y=name.includes('near')?409:name.includes('far')?45:212;
       const fired=name.includes('fired'),strong=name.includes('strong');
       const c=add('heavy',107,y,1,{frontier:id,frontierRule:id,isElite:true,
          frontierCrystal:!fired,frontierPriority:!fired,frontierDue:s.time+1.5,frontierWindow:5.4,frontierStacks:fired?0:1});
       const target=add('shield',276,y+52,2);
       for(let i=0;i<12;i++) {
         const yy=82+i%4*94,xx=54+Math.floor(i/4)*127;
         if (Math.abs(yy-y)<68)continue;
         add(units[i],xx,yy,i);
       }
       if(name.includes('free')) c.dead=true;
       if (!fired) f.lens={id:c.id,targetId:target.id,at:s.time-3.81,until:s.time+1.59,
          x:c.x,y:c.y,chargeAt:armed?s.time-1.96:0,releaseAt:armed?s.time+.64:0,
          strong,wide:strong,echo:name.includes('echo')};
       if(name.includes('echo'))s.trial=true;
       if(fired)f.rays.push({x0:c.x,y0:c.y,x1:target.x,y1:target.y,at:s.time-.09,until:s.time+.35,strong});
    } else if(name.startsWith('escort')) {
       const id='rescue',f=s.systems.frontier={id,rule:id};
       const lost=name.includes('lost'),safe=name.includes('safe'),danger=name.includes('collision');
       const near=name.includes('near'),far=name.includes('far');
       const blocked=name.includes('hook'),repair=name.includes('repair'),hit=name.includes('hit');
       const status=lost?'lost':safe?'safe':blocked?'blocked':'moving';
       const y=safe?96:far?147:near?447:297;
       const from=name.includes('left')?78:180,to=name.includes('left')?278:180;
       const u=(462-y)/366,x=from+(to-from)*u*u*(3-2*u);
       f.truck={id:'truck-1',ally:true,status,from,to,x,y,prevX:x,prevY:y,radius:16,
         hp:lost?0:hit?1:3,maxHp:3,strideDistance:462-y,prevStrideDistance:462-y,
         flashTimer:hit?.28:0,repairTimer:repair?.4:0,guardUntil:repair?s.time+1.4:0,expireAt:s.time+.96};
       if(blocked || danger) {
         const e=add(blocked?'shield':'hyena',blocked?249:x-9,blocked?90:y-94,3,
           {isElite:blocked,frontier:id,frontierRule:id,frontierPriority:true,
            frontierWindow:4.4,frontierDue:blocked?s.time+.88:0,frontierStacks:blocked?3:0});
         if(blocked) f.hook={id:e.id,at:s.time-3.52,until:s.time+.88,need:6,hits:3};
         else f.hazard={id:e.id};
       }
       if(name.includes('mix')) for(let i=0;i<29;i++) {
         const xx=39+i%7*47,yy=80+Math.floor(i/7)*85;
         if(Math.abs(xx-x)>44 || Math.abs(yy-y)>120) add(units[i%units.length],xx,yy,i);
       }
    } else if(name.startsWith('finale')) {
       const id=frontier[sector];
       const kind=chapterBoss[sector];
       const last=name.includes('last') || name.includes('charge');
       const ramp=name.includes('charge') ? .86 : name.includes('last') ? .4 : 0;
       const rule=id==='eclipse' ? last ? 'siege' : 'relay' : id;
       const z=name.includes('far') ? 48 : name.includes('mid') ? 254 : name.includes('mix') ? 312 : 450;
       const plates=last ? 5 : 12;
       const stacks=rule==='convoy' ? plates : rule==='relay' ? 3 : Math.round(ramp*12);
       const e=add(kind,180,z,0,{
         frontier:id,frontierRule:rule,frontierFinal:last,frontierStacks:stacks,
         frontierPriority:rule==='convoy'||(rule==='siege'&&ramp>0),
         frontierAffinity:'fire', frontierDue:rule==='convoy' ? s.time+(1-ramp)*4.4 : 0,
         frontierWindow:4.4, hp:last ? 2487 : 5342, maxHp:6000,
       });
       s.wave.current=20;s.wave.bossSpawned=true;
       s.systems.frontier={id,rule,heat:ramp*100,
          tideAt:rule==='tide' ? s.time+(1-ramp)*2.6 : 0,
          salvo:rule==='siege' ? {id:e.id,at:s.time-ramp*3.6,until:s.time+(1-ramp)*3.6} : null};
       if(id==='airlift' && last) {
         const f=s.systems.frontier;
         const side=name.includes('right')?1:-1;
         const x=e.x+side*19,y=e.y+15,drop=name.includes('release');
         e.frontierPriority=e.frontierPayload=!drop;
         e.frontierWindow=3.8;e.frontierDue=drop?0:s.time+1.1;e.frontierStacks=drop?0:3;
         f.pod={id:'drop-8',carrierId:e.id,queen:true,side,phase:drop?'drop':'lift',
           x,y:y+(drop?30:0),prevX:x,prevY:y-1,radius:12,blastRadius:70,targetX:x+40,targetY:Math.min(482,y+112),
           armed:drop,guided:false,charge:drop?7:4,need:7,jam:0,guide:0,
           at:s.time-(drop?.32:2.7),until:s.time+(drop?2.88:1.1)};
       }
       if(id==='sluice' && last) {
         const f=s.systems.frontier;
         f.flow=-.9;
         f.mine={side:1,x:249,y:196,prevX:250,prevY:195.5,input:1,locked:false,radius:13,
           at:s.time-4.5,until:s.time+3.9,reverseAt:s.time-.3};
       }
       if (id==='refraction' && last) {
         e.frontierCrystal=e.frontierPriority=true;
         e.frontierDue=s.time+.81;e.frontierWindow=4.4;e.frontierStacks=1;
         if (!portrait) {
           const q=add('shield',301,z-35,2);
           s.systems.frontier.lens={id:e.id,targetId:q.id,at:s.time-3.81,until:s.time+1.59,x:e.x,y:e.y,
             chargeAt:s.time-1.96,releaseAt:s.time+.64,strong:true,wide:true};
         }
       }
       if (id==='rescue') {
         const f=s.systems.frontier;
         if (name.includes('exposed')) e.frontierExposedUntil=s.time+2.3;
         if (last) {
           const left=name.includes('left'),x=left?81:283,y=z<200?263:z-131;
           f.truck={id:'truck-4',ally:true,status:'blocked',x,y,from:180,to:x,prevX:x,prevY:y,
             strideDistance:462-y,prevStrideDistance:462-y,hp:2,maxHp:3,radius:16};
           f.hook={id:e.id,at:s.time-4.5,until:s.time+.7,need:6,hits:2,crab:true};
           e.frontierPriority=true;e.frontierDue=s.time+.7;e.frontierWindow=5.2;e.frontierStacks=4;
         }
       }
       if(sector>=6 && sector<=9) {
         const f=s.systems.frontier;
         e.frontierWindow=4.6;
         e.frontierDue=last?s.time+(1-ramp)*4.6:0;
         e.frontierStacks=last?[1,6,3,4][sector-6]:0;
         e.frontierPriority=last;
         e.frontierCarrier=id==='rail';
         if(id==='rail') {
           e.frontierStacks=name.includes('brake')?1:last?3:0;
           if(name.includes('exposed')) e.frontierExposedUntil=s.time+2.6;
           e.frontierWindow=4.8;
           if(last) e.frontierDue=s.time+(1-ramp)*4.8;
         }
         e.frontierRevealed=!(last&&id==='beacon');
         if(id==='beacon') f.beamX=92;
         if(id==='citadel') {
           const bit=name.includes('core')?0:name.includes('rail')?4:name.includes('light')?2:1;
           f.modules=bit?[0,7,6,0,4][bit]:0;
           if(last) f.pulse={id:e.id,bit,at:e.frontierDue-4.6,until:e.frontierDue,hits:0};
         }
         if(id==='tether'&&last&&name.includes('pursuit')) {
           f.link={aId:e.id,bId:'broken',remainingId:e.id,at:e.frontierDue-e.frontierWindow,until:e.frontierDue,hits:0};
         } else if(id==='tether'&&last&&!portrait) {
           const aux=add('shield',312,z-76,1,{frontier:id,frontierRule:id,frontierAuxiliary:true,
             frontierPriority:true,frontierDue:e.frontierDue,frontierWindow:e.frontierWindow,frontierStacks:1});
           f.link={aId:e.id,bId:aux.id,at:e.frontierDue-e.frontierWindow,until:e.frontierDue,hits:0};
         }
       }
       if(name.includes('mix')) {
         let j=0;
         for(let row=0;row<5;row++) for(let col=0;col<7;col++) {
           const x=39+47*col, y=110+row*75;
           if ((row===2||row===3)&&Math.abs(x-180)<66) continue;
           const unit=add(units[(j*7+2)%units.length],x,y,j+1,{isElite:j%11===2});
           if(j%5===0) unit.hp*=.66;
           j++;
         }
       }
    } else if(name==='reactions'){
       const pile=[];
       for (let i=0;i<9;i++) {
          const x=149+i*7,y=120+i*4;
          add(units[i],x,y,i);
          for(let j=0;j<5;j++){
             pile.push({type:'reaction',reaction:'shatter',x,y,damage:1241});
             pile.push({type:'cryo_shatter',x,y,radius:48});
             pile.push({type:'popup',tag:'enrage',x,y});
          }
       }
       renderer.render?.(s);
       renderer.ingestEvents?.(pile);
    } else if(name==='salvo'||name==='wall'){
       const e=add('boss_harvester',151,187,5,{frontier:'siege',frontierRule:'siege',frontierFinal:true,frontierPriority:true,frontierStacks:11});
       s.wave.current=20;s.wave.bossSpawned=true;
       s.fence.hp=s.fence.maxHp*.19;
       s.projectiles=[];
       for(let i=0;i<5;i++) s.projectiles.push({
         id:'barrage-'+i,attackerId:e.id,sourceId:e.id,kind:'boss_bolt',owner:'enemy',projectileKind:'chaos_bolt',
         x:e.x+(i-2)*26,y:327+32*i,vx:(i-2)*32,vy:303,radius:6,damageType:'energy',damage:460,life:1.5,
       });
       if (name==='wall') {
         renderer.render?.(s);
         renderer.ingestEvents?.([{type:'wall_hit',x:123,y:512,amount:116,ratio:.19}]);
       }
    } else if(name==='immune'){
       s.combo={count:899,timer:1.92};
       const e=add('boss_chaos_maker',179,118,2,{frontier:'eclipse',frontierRule:'siege',frontierStacks:10,frontierPriority:true});
       e.hp*=.48;
       renderer.render?.(s);
       const ev=[];
       for(let i=0;i<64;i++) {
         ev.push({type:'popup',tag:'immune',x:172+Math.sin(i)*38,y:122+Math.cos(i)*48});
         ev.push({type:'hit',x:e.x,y:e.y,targetId:e.id,amount:23684,crit:i%3===0});
       }
       renderer.ingestEvents?.(ev);
    } else if(name==='barrage'){
       s.combo={count:628,timer:3.1};
       s.fence.maxHp=163229;s.fence.hp=36021;
       const ev=[];
       for(let i=0;i<15;i++){
         const e=add(units[i],72+(i%6)*31,24+Math.floor(i/6)*91,i);
         e.hp*=.6;
         for(let j=0;j<5;j++) ev.push({type:'hit',amount:17412+i*8000,crit:i%2===0,pointBlank:i%5===0,targetId:e.id,x:e.x,y:e.y});
       }
       renderer.render?.(s); renderer.ingestEvents?.(ev);
    } else if(name==='impact'){
       const r = add('boss_warden',170,410,0);
       const q = add('armored',85,460,1,{isElite:true});
       add('lizard',240,465,2);
       for(const e of [r,q]){
         e.hitFlashTimer = .044; e.flashTimer = .065; e.hitRecoil = .75; e.hp*=.56;
       }
    } else if(name==='flight'){
       for (let i=0;i<24;i++) {
         const col=i%5;
         const row=Math.floor(i/5);
         const kind=(i%2)?'wasp':'crow';
         const e=add(kind,46+67*col,447-84*row,i);
         e.stridePhase=(i%7)/7;
       }
       add('boss_wasp_queen',182,221,25);
    } else if(name==='crossing'){
       for(const [i,id] of ['walker','hyena','armored','shield','crow','heavy','wasp','lizard'].entries()) {
         add(id,48+88*(i%4),425-83*Math.floor(i/4),i,{speed:31,travelSign:i%2?-1:1});
       }
    } else if(name==='step'){
       for(const [i,id] of ['walker','heavy','hyena','lizard','crow'].entries()) add(id,50+65*i,440,i);
    } else if(name==='entry'){
       const kind=chapterBoss[sector], def=ENEMIES[kind], radius=def.radius, speed=def.speed*1.65;
       s.systems.waves={approach:{kind,radius,frontier:stage>200?frontier[sector]:null,x:158,y:-16-speed*2,prevY:-16-speed*2,layer:def.layer, distance:0,prevDistance:0,phase:.13,speed,at:12,spawnAt:14}};
       s.wave.current=19;
       if (stage>200) s.systems.frontier={id:frontier[sector],rule:frontier[sector],modules:7};
       renderer.render?.(s);
       renderer.ingestEvents?.([{type:'boss_warning',kind,bossId:kind,x:158,y:-16-speed*2}]);
    } else if(name.startsWith('boss_')){
       add(name,180,450,0);
    } else if(name!=='empty'){
       add(name,180,456,0);
    }
    return s.enemies.length;
  };
  window.updateAt = sec => {
    const ticks=Math.floor(sec*60+1e-7);
    const extra=Math.max(0,sec-ticks/60);
    sec=ticks/60;
    const prev = Math.max(0,sec - 1/60);
    const a = s.systems.waves?.approach;
    s.time = 12+sec; s.tick = 720+ticks; s.accumulator = extra;
    if(a && sec>=2){
       const e=spawnEnemy(s,a.kind,{x:a.x,y:-16,hp:100000,exactStats:true});
       Object.assign(e,{originY:-16-2*a.speed,originX:a.x,speed:a.speed,frontier:a.frontier,stridePhase:a.phase});
       s.systems.waves.approach=null;
       s.wave.current=20;s.wave.bossSpawned=true;
       renderer.ingestEvents?.([{type:'boss_spawn',kind:e.kind,x:e.x,y:e.y}]);
    } else if(a) {
       a.y=-16-(2-sec)*a.speed;a.prevY=-16-(2-prev)*a.speed;
       a.distance=sec*a.speed;a.prevDistance=prev*a.speed;
    }
    for (const e of s.enemies) {
       const d = e.originY < -16 ? 0 : e.originStride;
       e.prevY = e.originY+e.speed*prev;
       e.y = e.originY+e.speed*sec;
       e.strideDistance=d+e.speed*sec;
       e.prevStrideDistance=d+e.speed*prev;
       if (e.travelSign) {
         const x = t=>e.originX + e.travelSign*16.2*Math.sin(t*1.5);
         const face = t=>{
           const vx=e.travelSign*24.3*Math.cos(t*1.5);
           return vx/Math.hypot(e.speed,vx);
         };
         e.x=x(sec);e.prevX=x(prev);
         e.facingX=face(sec);e.prevFacingX=face(prev);
         let travelled=d;
         for(let j=1;j<=ticks;j++) {
           e.prevStrideDistance=travelled;
           travelled+=Math.hypot(x(j/60)-x((j-1)/60),e.speed/60);
         }
         e.strideDistance=travelled;
       }
    }
  };
  // An identical, deliberately dense volley for visual A/B tests. Keep
  // this stress fixture separate from captured game states by default.
  window.volley = () => {
    const b=s.enemies.find(e=>e.isBoss&&!e.dead);
    if(!b)throw Error('Volley needs a living boss');
    b.statuses.paralyze={type:'paralyze',remaining:.25};
    b.statuses.freeze={type:'freeze',remaining:.62};
    b.statuses.burn={type:'burn',remaining:.82};
    b.hitFlashTimer=.049; b.hitRecoil=.64;
    for(let i=0;i<5;i++) for(let j=0;j<6;j++) {
      const y=b.y+9+(500-b.y)*j/6;
      const x=b.x+(i-2)*(13-j*.92);
      s.projectiles.push({id:'fx-'+i+'-'+j,kind:'gun_bullet',owner:'player',element:'electric',
        skillId:'gun',x,y,vx:(i-2)*23,vy:-750,radius:3.1,visualScale:1.48,life:1.64,
        isBallistic:true,targetId:b.id});
    }
    for(let i=0;i<5;i++) {
      s.effects.push({x:b.x+i-2,y:b.y,kind:'explosion',radius:32,timer:.16,maxTimer:.24});
      s.effects.push({x:b.x+i-2,y:b.y,kind:'electro_bolt',radius:24,timer:.12,maxTimer:.20});
    }
    draw();
    const events=[];
    for(let i=0;i<24;i++) {
      const x=b.x+(i%3-1)*5,y=b.y+(i%4-2)*2;
      events.push({type:'hit',x,y,amount:38500+i,crit:i%4===1,targetId:b.id,
        element:i%2?'electric':'ice',skillId:'gun',delivery:i%3?'pierce':'splash'});
    }
    renderer.ingestEvents?.(events);
  };
  window.draw = (wet=true) => r.render(s,{language:'zh',lang:'zh',cameraMode:'battle',range:false,roadReflections:wet});
  if(portrait){
    window.poseAt = (phase, attack) => {
      const e = s.enemies[0];
      if (Number.isFinite(phase)) {
        e.stridePhase=phase;
        e.strideDistance=e.prevStrideDistance=0;
        e.activeHoverSec=0;
      }
      if (attack) { e.attacking=true; e.attackTimer=e.attackInterval || 1.2; }
    };
    const {enemyAltitude}=await import('/src/render/enemies.js');
    const {CAMERA_3D, getBiomeLighting, projectPoint} = await import('/src/render/camera3d.js');
    if (backend==='gl') {
      const [{createGLContext},{createActorAtlasCache,createBiomePBRCache},{createActors3D},{createWorld3D},
        {createPostProcessor},{buildBattleCamera3D,mat4Multiply,mat4Invert},{collectDynamicLights}] =
          await Promise.all(['context','textures-pbr','actors3d','world3d','postprocess','math3d','vfx3d']
            .map(file=>import('/src/render/gl/'+file+'.js')));
      cv.width=innerWidth; cv.height=innerHeight;
      const {gl,useHalfFloat}=createGLContext(cv);
      const atlas=createActorAtlasCache(gl);
      const pbr=createBiomePBRCache(gl,1,{texSize:512});
      const world=createWorld3D(gl,pbr);
      const actors=createActors3D(gl,atlas);
      const post=createPostProcessor(gl,innerWidth,innerHeight,useHalfFloat);
      window.draw = () => {
        const cam=buildBattleCamera3D(CAMERA_3D,360/640);
        const enemy = s.enemies[0];
        const boss = enemy.isBoss;
        const lift = enemy.layer==='air' ? enemyAltitude(enemy)*1.15 : 0;
        const cy=projectPoint(enemy.x,enemy.y+enemy.radius,lift).sy - (boss?30:12);
        const fov=boss ? (lift ? 138 : 122) : 62;
        // Crop in the lens before rasterization. No enlargement of captured pixels.
        cam.proj[0]*=360/fov;
        cam.proj[5]*=640/fov;
        cam.proj[9]+=(320-cy)*2/fov;
        mat4Multiply(cam.viewProj,cam.proj,cam.view);
        mat4Invert(cam.invViewProj,cam.viewProj);
        const lighting=getBiomeLighting(s,boss);
        const options={lighting,hasBoss:boss,qualityTier:'balanced',texSize:512};
        const lights=collectDynamicLights(s,0,{lighting,maxLights:10});
        post.beginScene();
        world.renderBackdrop(cam,s,0,lights,options);
        actors.renderEnemies(cam,s,0,lights,{...options,road:pbr.road});
        post.endScene({bloomPasses:2,time:0,exposure:lighting.exposure,chromaticAberration:0});
        if(gl.getError())throw Error('Portrait GL error');
      };
    } else {
      cv.width=innerWidth; cv.height=innerHeight;
      const ctx=cv.getContext('2d');
      const {drawEnemy}=await import('/src/render/enemies.js');
      window.draw=()=>{
        const e=sampleEnemy(s.enemies[0],1,false,false,s);
        const lighting=getBiomeLighting(s,e.isBoss);
        ctx.fillStyle='#1e2833';
        ctx.fillRect(0,0,cv.width,cv.height);
        drawEnemy(ctx,e,cv.width/2,cv.height*.8,{time:0,scale:cv.width/(e.isBoss?122:62),...lighting,skipAltitude:true});
      };
    }
    setScene('walker');draw();
    return {backend,seed,stage,portrait:true};
  }
  const t = performance.now();
  while (getGatlingBattleSprites().rev<2 && performance.now()-t<2000) await new Promise(requestAnimationFrame);
  setScene('empty'); draw();
  if (r.getStats?.().biomes?.pending) {
    const start = performance.now();
    while (r.getStats().biomes.pending && performance.now() - start < 20000) {
      await new Promise(requestAnimationFrame);
    }
    if (r.getStats().biomes.pending) throw Error('Chapter bake did not complete');
    draw();
  }
  return {backend,seed,stage,dim:[cv.width,cv.height],stats:r.getStats?.()};
}"""

PROFILE = r"""async ({frames, warm}) => {
  const raf = [], cpu = [];
  for(let i=0;i<warm+frames;i++) {
    const now = await new Promise(requestAnimationFrame);
    const start = performance.now();
    s.time += 1/60;s.tick++;
    for(const e of s.enemies) {
       e.prevStrideDistance=e.strideDistance;
       e.strideDistance+=e.speed/60;
       e.prevY=e.y;e.y=e.originY+Math.sin(i/42)*8;
    }
    draw();
    if(i>=warm) {
      raf.push(now);
      cpu.push(performance.now()-start);
    }
  }
  const elapsed = raf.slice(1).map((t,i)=>t-raf[i]);
  return {fps:(frames-1)*1000/(raf.at(-1)-raf[0]),elapsed,cpu,stats:r.getStats?.(),
    heap:performance.memory?.usedJSHeapSize,err:document.getElementById('game').getContext('webgl2')?.getError()};
}"""

PAIRS = r"""async ({frames, warm, pairs}) => {
  const cv=document.getElementById('game');
  const gl=cv.getContext('webgl2');
  const {setQualityTier}=await import('/src/render/gl/context.js');
  setQualityTier(cv,'balanced',gl);
  const rows=[];
  for (let p=0;p<pairs;p++) for (const enabled of (p%2 ? [true,false] : [false,true])) {
    const times=[],submits=[];
    for (let i=0;i<frames+warm;i++) {
      const now=await new Promise(requestAnimationFrame);
      s.time=12+i/60;s.tick=720+i;
      for(const e of s.enemies) {
        e.strideDistance=e.originStride+i*e.speed/60;
        e.prevStrideDistance=e.strideDistance-e.speed/60;
        e.y=e.originY+Math.sin(i/42)*8;
        e.prevY=e.originY+Math.sin((i-1)/42)*8;
      }
      const start=performance.now();
      draw(enabled);
      if(i>=warm) {
        times.push(now);
        submits.push(performance.now()-start);
      }
    }
    const dt=times.slice(1).map((t,i)=>t-times[i]);
    const stats=r.getStats();
    if(gl.getError()) throw Error('Unexpected GL error');
    if(s.enemies.length && Boolean(stats.skeletons.reflections)!==enabled) throw Error('Unexpected light count');
    rows.push({pair:p,enabled,dt,submits,stats,fps:(frames-1)*1000/(times.at(-1)-times[0])});
  }
  return rows;
}"""

def run(browser,args,backend):
    ctx = browser.new_context(viewport={'width':args.width,'height':args.width if args.portrait else round(args.width*16/9)},
                              device_scale_factor=1,offline=True,service_workers='block')
    if args.full_shaders and backend=='gl':
        # Exercise the full shader source on the same software rasterizer.
        # This changes only capability selection, never the actual driver.
        ctx.add_init_script("""(()=>{
          const gl=WebGL2RenderingContext.prototype;
          const get=gl.getParameter;
          gl.getParameter=function(key) {
            if(key===0x9246 || key===0x1f01) return 'QA full shader path';
            return get.call(this,key);
          };
        })()""")
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda err: errors.append(str(err)))
    page.on('console',lambda m: errors.append(m.text[:1000]) if m.type=='error' or 'WebGL: INVALID' in m.text else None)
    def intercept(route):
        url=route.request.url
        if url==ORIGIN:
            return route.fulfill(body=HTML,content_type='text/html')
        path=(args.root/url[len(ORIGIN):]).resolve()
        if url.startswith(ORIGIN+'src/') and path.is_relative_to(args.root.resolve()) and path.is_file() and path.suffix=='.js':
            return route.fulfill(path=path,content_type='application/javascript')
        errors.append('Unexpected resource '+url[:120]);route.abort()
    page.route('**/*',intercept); page.goto(ORIGIN)
    report=page.evaluate(SETUP,dict(backend=backend,seed=args.seed,stage=args.stage,size=args.crowd,portrait=args.portrait,facing=args.facing, sampled=(args.root/'src/render/actor-motion.js').exists()))
    print(backend,report,flush=True)
    report['chromium']=browser.version
    report['fullShaderOverride']=bool(args.full_shaders and backend=='gl')
    report['materialsReady']=args.materials_ready
    report['scenes']={}
    for name in args.scenes.split(','):
        if args.recorded:
            if not name.replace('-','').isalnum():
                raise ValueError('Expected the basename of a captured actor state')
            saved=json.loads((args.recorded/('state-'+name+'.json')).read_text())
            assert saved['stageNumber']==args.stage and saved['seed']==args.seed
            count=page.evaluate('v=>{window.s={...v,runId:v.runId+"-frame-"+v.tick};return v.enemies.length}',saved)
            report['scenes'][name]=dict(count=count,recordedTick=saved['tick'],volley=args.volley)
        else:
            count=page.evaluate('name=>setScene(name)',name)
        if args.volley:
            page.evaluate('()=>volley()')
        times=([0,.125,.25,.375,.5,.75,1,1.125,1.25,1.5,1.75] if name=='crossing' else
               [0,.1,.2,.3,.4,.5,.6,.7,.8] if name=='step' else
               [0,.5,1,1.5,1.98,2,2.25,2.75,3.5,5] if name=='entry' else [None])
        if args.poses:
            times=[i/args.poses for i in range(args.poses)]
        for i,t in enumerate(times):
            suffix='' if t is None else f'-{i:02d}'
            if args.portrait:
                page.evaluate('p=>{poseAt(p.t,p.attack);draw()}',dict(t=t,attack=args.attack))
            else:
                page.evaluate('t=>{if(t!==null)updateAt(t);draw()}',t)
                if backend=='gl' and args.materials_ready:
                    page.wait_for_function('!r.getStats().biomes?.pending',timeout=45000)
                    page.evaluate('()=>{draw();draw()}')
            if not args.no_capture:
                page.screenshot(path=args.out/(backend+'-'+name+suffix+'.png'))
        print(name,count,flush=True)
        if args.frames and name in ['empty','close','crowd','bosses']:
            if args.reflection_pairs:
                rows=page.evaluate(PAIRS,dict(frames=args.frames,warm=args.warm,pairs=args.reflection_pairs))
                assert len({(r['stats']['width'],r['stats']['height']) for r in rows})==1
                report['scenes'][name]={'count':count,'runs':rows}
                for on in [False,True]:
                    selected=[r for r in rows if r['enabled']==on]
                    submits=[n for r in selected for n in r['submits']]
                    med=statistics.median(r['fps'] for r in selected)
                    print('reflections',on,'RAF median',round(med,2),'JS ms',round(statistics.median(submits),2),
                          'count',(selected[0]['stats']['skeletons'] or {}).get('reflections',0),flush=True)
                continue
            rec=page.evaluate(PROFILE,dict(frames=args.frames,warm=args.warm))
            assert not rec.get('err'), rec
            rec['count']=count
            rigs=(rec.get('stats') or {}).get('skeletons')
            if name=='crowd' and rigs and not args.allow_drops:
                assert rigs['actors']==count and not rigs['dropped'],rigs
            for k in ['cpu','elapsed']:
                rec[k+'_median']=statistics.median(rec[k])
                rec[k+'_p95']=sorted(rec[k])[int((len(rec[k])-1)*.95)]
            report['scenes'][name]=rec
            print('fps %.2f   frame median %.2f ms   JS median %.2f ms' % (rec['fps'],rec['elapsed_median'],rec['cpu_median']),flush=True)
    assert not errors,errors
    (args.out/(backend+'.json')).write_text(json.dumps(report,indent=2))
    ctx.close()

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts'/'actors')
    parser.add_argument('--scenes',default='empty,close,bosses,impact,crowd,step,entry,frontier')
    parser.add_argument('--materials-ready',action='store_true',help='Wait for procedural maps before capture')
    parser.add_argument('--full-shaders',action='store_true',help='Exercise the hardware code path on the same driver')
    parser.add_argument('--backend',choices=['gl','2d','both'],default='both')
    parser.add_argument('--seed',type=int,default=14017)
    parser.add_argument('--stage',type=int,default=200)
    parser.add_argument('--width',type=int,default=360)
    parser.add_argument('--facing',type=float,default=0)
    parser.add_argument('--crowd',type=int,default=90)
    parser.add_argument('--frames',type=int,default=0)
    parser.add_argument('--warm',type=int,default=4)
    parser.add_argument('--reflection-pairs',type=int,default=0)
    parser.add_argument('--portrait',action='store_true')
    parser.add_argument('--recorded',type=Path,help='Replay synthetic states archived by actors-battle.py --archive-boss')
    parser.add_argument('--volley',action='store_true',help='Overlay the same scripted volley on each boss fixture')
    parser.add_argument('--poses',type=int,default=0,help='Evenly spaced phases from one motion cycle in portrait mode')
    parser.add_argument('--attack',action='store_true')
    parser.add_argument('--no-capture',action='store_true')
    parser.add_argument('--allow-drops',action='store_true',help='Collect a pre-fix dropped-geometry baseline')
    args = parser.parse_args()
    if (args.recorded or args.volley) and (args.portrait or args.frames):
        parser.error('Use screen-size stills for --recorded or --volley')
    if args.reflection_pairs and (args.frames<2 or args.backend!='gl' or args.portrait):
        parser.error('--reflection-pairs needs --backend gl, a 3D scene and at least 2 frames')
    if (args.poses or args.attack) and not args.portrait:
        parser.error('--poses and --attack require --portrait')
    args.out.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        for backend in (['gl','2d'] if args.backend=='both' else [args.backend]):
            run(browser,args,backend)
        browser.close()
