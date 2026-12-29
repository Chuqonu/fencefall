/** Read only the battle that just ended. Recommendations use the live
 * inventory separately, so an upgrade cannot change this combat report.
 */
import { getFrontierReview } from '../systems/frontier.js';
import { formatNum } from '../i18n.js';
import { navIcon } from './icons.js';
import { h } from './controls.js';

const sourceInfo = {
  ranged: {
    zh: ['远程命中', '按住战场拖到射手或炮手身上，在它们开火前集火。'],
    en: ['Ranged hits', 'Drag to focus on shooters and artillery before they fire.'],
  },
  melee: {
    zh: ['近墙攻击', '留一次超载给贴墙敌人，换弹时也能立刻震退。'],
    en: ['Melee hits', 'Keep overdrive for enemies at the wall. It pushes them back even during reload.'],
  },
  burn: {
    zh: ['城墙灼烧', '提前集火燃烧攻击的敌人，持续灼烧会穿过护盾。'],
    en: ['Wall burn', 'Focus on fire attackers early. Burning bypasses shields.'],
  },
  blast: {
    zh: ['近墙自爆', '爆裂精英靠墙后阵亡仍会伤墙，尽量在远处击杀。'],
    en: ['Death blasts', 'Kill volatile elites at range. Their death blast can still damage the wall.'],
  },
  other: {
    zh: ['特殊伤害', '查看关卡情报，根据机制保留超载和控制技能。'],
    en: ['Special damage', 'Check stage intel to time control effects and overdrive.'],
  },
};

export function wallReport(run) {
  const wall=run?.fence;
  if (!Number.isFinite(wall?.hp) || !Number.isFinite(wall.maxHp) || !(wall.maxHp>0)) return null;
  const loss=run.stats?.wallLoss;
  const rows=[];
  let total=0;
  for (const key of Object.keys(sourceInfo)) {
    const amount=loss?.[key];
    if (!Number.isSafeInteger(amount) || amount<=0 || amount>1e12) continue;
    total+=amount;
    rows.push({key,amount});
  }
  rows.sort((a,b)=>b.amount-a.amount);
  const ratio=Math.min(1, Math.max(0,wall.hp/wall.maxHp));
  // Truncate rather than round. 49.99% is one star, 99.89% is two.
  const percent=Math.floor(1000*ratio)/10;
  return {total,rows,percent,partial:loss?.partial===true};
}

export function battleReview(ctx) {
  const {doc,lang,run}=ctx;
  if (!run || run.endless || !['victory','defeat'].includes(run.phase)) return null;
  const zh=lang==='zh';
  const sector=getFrontierReview(run);
  const report=wallReport(run);
  if (!sector && !report) return null;
  const group=h(doc,'div',{className:'ff-battle-review','data-testid':'battle-review'});
  const won=run.phase==='victory';
  const n=amount=>Number(amount).toLocaleString('en-US');
  if (report) {
    const lead=report.rows[0];
    const channel=lead && sourceInfo[lead.key][lang];
    const value=(zh?'墙体剩余 ':'Wall left ')+report.percent+'%';
    const hp=h(doc,'strong',{text:value,'data-testid':'wall-at-end'});
    const badge=lead?(report.partial?(zh?'读档后 · ':'After load · '):'')+
      channel[0]+' −'+formatNum(lead.amount,lang):'';
    const top=h(doc,'div',{className:'ff-review-head'},[
      navIcon(doc,'shield',17),hp,h(doc,'span',{text:badge}),
    ]);
    const card=h(doc,'div',{className:'ff-wall-report'},[top]);
    if (lead) {
      const parts=h(doc,'details',{'data-testid':'wall-loss-detail'},[
        h(doc,'summary',{text:(zh?'累计损失 ':'Total lost ')+n(report.total)+(zh?' 点':' HP')}),
      ]);
      for (const item of report.rows) {
        const pct=Math.round(100*item.amount/report.total);
        parts.append(h(doc,'div',{className:'ff-wall-share','data-channel':item.key},[
          h(doc,'span',{text:sourceInfo[item.key][lang][0]}),
          h(doc,'b',{text:n(item.amount)}),
          h(doc,'span',{text:pct+'%'}),
        ]));
      }
      parts.append(h(doc,'p',{text:zh?'统计实际扣除的生命，已修复的损失也计入。':'Includes HP later repaired. Blocks and overkill are excluded.'}));
      card.append(parts);
    }
    if (won && (run.settlement?.stars===1 || run.settlement?.stars===2)) {
      const target=run.settlement.stars===1?'50%':'99.9%';
      card.append(h(doc,'p',{text:zh?'结算时墙体达到 '+target+' 可多得一星。':'Finish with '+target+' wall HP for one more star.'}));
    }
    if (channel && !sector && (!won || run.settlement?.stars<3)) {
      card.append(h(doc,'p',{className:'ff-review-hint',text:channel[1]}));
    }
    group.append(card);
  }
  if (sector) {
    group.append(h(doc,'section',{className:'ff-sector-note is-'+sector.tone,'data-testid':'sector-review'},[
      h(doc,'strong',{text:sector.label[lang]}),h(doc,'p',{text:sector.hint[lang]}),
    ]));
  }
  return group;
}
