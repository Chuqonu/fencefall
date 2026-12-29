import {DRAFT_CARD_MAP} from '../data/skills.js';
import {autoSupplyOn} from '../systems/auto-supply.js';
import {h} from './controls.js';

export function supplyLabel(profile,lang,next=false) {
  const zh=lang==='zh',on=autoSupplyOn(profile);
  if(next)return zh?(on?'✓ 后续补给自动领取 · 可在暂停页关闭':'自动领取后续补给')
    :(on?'✓ Auto-collect on · Change in Pause':'Auto-collect future drops');
  return (zh?'自动领取精英补给':'Auto-collect elite drops')+(on?(zh?' · 开':' · On'):(zh?' · 关':' · Off'));
}

function name(id,lang) {
  if(id==='gun_overclock')return lang==='zh'?'枪械超频':'Firearm Overclock';
  if(id==='skill_overclock')return lang==='zh'?'全技能超频':'Tactical Overclock';
  return DRAFT_CARD_MAP[id]?.name?.[lang]||id;
}

export function supplyToast(recap,lang) {
  const item=recap.recent.at(-1);
  const first=name(item.ids[0],lang);
  const n=item.ids.length;
  return {
    caption:lang==='zh'?'精英补给 +'+n:'Elite drop +'+n,
    detail:n===1?first:lang==='zh'?first+'等':first+'…',
  };
}

export function supplyReport(doc,recap,lang) {
  const zh=lang==='zh';
  const label=zh?'自动领取 '+recap.boxes+' 箱 · '+recap.cards+' 张强化':
    'Auto · '+recap.boxes+(recap.boxes===1?' drop':' drops')+
      ' · '+recap.cards+(recap.cards===1?' upgrade':' upgrades');
  const details=h(doc,'details',{className:'ff-auto-report','data-testid':'supply-report'},[
    h(doc,'summary',{text:label}),
  ]);
  if(recap.boxes>recap.recent.length)details.append(h(doc,'small',{text:zh?'最近 3 箱':'Last 3 drops'}));
  for(const item of [...recap.recent].reverse()) {
    const stacked=new Map();
    for(const id of item.ids)stacked.set(id,(stacked.get(id)||0)+1);
    const names=[...stacked].map(([id,n])=>name(id,lang)+(n>1?' ×'+n:''));
    details.append(h(doc,'p',{},[
      h(doc,'b',{text:(zh?'第 '+item.wave+' 波':'Wave '+item.wave)+' · '}),
      names.join(' · '),
    ]));
  }
  return details;
}
