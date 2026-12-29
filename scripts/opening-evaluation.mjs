// Paired runs from earned synthetic saves. Change only the first choice,
// hold all later decision rules and input policy fixed, record regressions.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fight} from './doctrines-sim.mjs';
import {openingAdvice} from '../src/systems/opening-advice.js';

const args=Object.fromEntries(process.argv.slice(2).map(s=>s.replace(/^--/,'').split('=')));
if (!args.dir) throw Error('Provide --dir=path to synthetic rebuilt-yes and rebuilt-no profiles.');
const out=args.out||'artifacts/opening';
const seeds=(args.seeds||'0').split(',').map(Number);
const routes=(args.routes||'guard').split(',');
const read=path=>JSON.parse(readFileSync(path));
mkdirSync(out,{recursive:true});
let runs=0;
function replay(p,e,seed,follow) {
  let first;
  const result=fight(structuredClone(p),e.stage,seed,e.policy,{
    guided:true,abandonAt:360,check:!!args.check,
    chooseCard(state,scores,cards) {
      if (cards.length) return;
      const advice=openingAdvice(state);
      const base=scores.indexOf(Math.max(...scores));
      const selected=follow && advice ? advice.index : base;
      const options=state.draft.options;
      first={proposed:advice?.id||null,picked:options[selected].id,offers:options.map(x=>x.id),
        research:options.map(x=>state.metaStats.skillLevels[x.skillId])};
      return selected;
    }
  });
  runs++;
  return {first,result:result.result,wave:result.wave,duration:result.duration,stars:result.stars,
    hp:result.hp,medal:result.medal,cards:result.cards,checks:result.checks};
}
function totals(rows) {
  const wins=key=>rows.filter(r=>r[key].result==='victory').length;
  const sum=(key,field)=>rows.reduce((t,r)=>t+Number(r[key][field]),0);
  return {
    n:rows.length,changed:rows.filter(r=>r.changed).length,old:wins('before'),new:wins('after'),
    uplift:rows.filter(r=>r.before.result!=='victory' && r.after.result==='victory').length,
    lost:rows.filter(r=>r.before.result==='victory' && r.after.result!=='victory').length,
    oldStars:sum('before','stars'),newStars:sum('after','stars'),
    oldMedals:sum('before','medal'),newMedals:sum('after','medal'),
  };
}
const trials=[];
for(const offset of seeds) {
  const samples=[];
  for (const kit of ['yes','no']) {
    const folder=join(args.dir,'rebuilt-'+kit);
    for (const entry of read(join(folder,'audit.json'))) {
      if (!routes.includes(entry.plan)) continue;
      const profile=read(join(folder,'S'+entry.stage+'-'+entry.attempt+'.json'));
      const seed=(entry.seed+offset)>>>0;
      const before=replay(profile,entry,seed,false);
      const changed=!!before.first?.proposed && before.first?.picked!==before.first?.proposed;
      const after=changed?replay(profile,entry,seed,true):before;
      const sample={kit,stage:entry.stage,route:entry.plan,attempt:entry.attempt,seed,offset,changed,before,after};
      samples.push(sample);
      trials.push(sample);
      if (trials.length%10===0) console.log('pairs',trials.length,totals(samples));
    }
  }
  console.log('offset',offset,totals(samples));
  writeFileSync(join(out,'offset-'+offset+'.json'),JSON.stringify({totals:totals(samples),samples}));
}
const summary={runs,all:totals(trials),routes:Object.fromEntries(routes.map(id=>[id,totals(trials.filter(x=>x.route===id))]))};
console.log(summary);
writeFileSync(join(out,'summary.json'),JSON.stringify(summary,null,2));
