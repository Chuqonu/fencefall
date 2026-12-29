/** Display actual income and prevent accidental conversion of valuable drops.
 * Never sample the sweep's random items to predict their exact count.
 */
import {GEAR_BAG_LIMIT,GEM_BAG_LIMIT,MAX_CURRENCY_AMOUNT} from '../systems/progression.js';
import {btn,h,openPanel} from './controls.js';
import {currencyIcon,gemShapeIcon,catalogIcon,navIcon} from './icons.js';
import {t,formatGemEffect} from '../i18n.js';

const fields=['coins','exp','blueprints','manuals','wallMats','keys','diamonds','washSolvent','forgingStones'];
export function receiptLines(rewards) {
  return [...fields,'gemsAdded','gearAdded']
    .filter(key=>Number.isSafeInteger(rewards?.[key])&&rewards[key]>0)
    .map(key=>({key,amount:rewards[key]}));
}

export function capacityRisk(profile,kind,quote) {
  const gemSpace=Math.max(0,GEM_BAG_LIMIT-(profile.gems?.bag?.length||0));
  const gearSpace=Math.max(0,GEAR_BAG_LIMIT-(profile.gear?.bag?.length||0));
  const gems=kind==='patrol'?quote.gemCount:kind==='sweep'?3:1;
  const gear=kind==='patrol'?quote.gearCount:kind==='sweep'?2:quote===30?1:0;
  const gemLoss=Math.max(0,gems-gemSpace),gearLoss=Math.max(0,gear-gearSpace);
  return {gemSpace,gearSpace,gemLoss,gearLoss,risk:gemLoss+gearLoss>0,variable:kind==='sweep'};
}

export function reviewSpace(ctx,trigger,kind,quote,claim,openBag) {
  const {doc,lang}=ctx;
  const {gemSpace,gearSpace,gemLoss,gearLoss,risk,variable}=capacityRisk(ctx.profile,kind,quote);
  if (!risk) return claim();
  const zh=lang==='zh';
  const panel=openPanel(ctx,{
    id:'supply-space',trigger,
    title:zh?'背包空间不足':'Check bag space',
    subtitle:zh?'领取前确认':'Before claiming',
  });
  const losses=[
    gemLoss?(zh?gemLoss+' 颗宝石':gemLoss+(gemLoss===1?' gem':' gems')):'',
    gearLoss?(zh?gearLoss+' 件部件':gearLoss+(gearLoss===1?' part':' parts')):'',
  ].filter(Boolean).join(zh?'、':' and ');
  const summary=zh?
    `空位剩余宝石 ${gemSpace} 格、部件 ${gearSpace} 格。`:
    `Space for ${gemSpace} gems and ${gearSpace} parts.`;
  const amount=zh?`${variable?'最多有':'有'}${losses}会自动回收，无法找回。`:
    `${variable?'Up to ':''}${losses} will be recycled permanently.`;
  panel.body.append(h(doc,'p',{text:summary}),h(doc,'p',{className:'ff-salvage-warning',text:amount}));
  if(ctx.profile.currencies?.coins>=MAX_CURRENCY_AMOUNT) {
    panel.body.append(h(doc,'p',{className:'ff-salvage-warning','data-testid':'supply-wallet-full',text:
      zh?'金币已满，本次金币和回收所得金币都无法入账。':
        'Coin cap reached. You will lose all coin rewards, including coins from recycling.'}));
  }
  const tidy=btn(ctx,{testid:'btn-space-tidy',primary:true,
    label:gemLoss?(zh?'整理宝石':'Manage gems'):(zh?'整理部件':'Manage parts')});
  const accept=btn(ctx,{testid:'btn-space-accept',label:zh?'仍然领取':'Claim anyway'});
  tidy.addEventListener('click',()=>{
    panel.close();
    openBag(gemLoss?'gems':'armory');
  });
  accept.addEventListener('click',()=>{
    if (accept.disabled) return;
    accept.disabled=true;
    panel.close();
    claim();
  });
  panel.foot.append(tidy,accept);
  panel.show();
  tidy.focus?.({preventScroll:true});
}

const labels={
  exp:{zh:'经验',en:'EXP'},
  gemsAdded:{zh:'宝石',en:'Gems'},
  gearAdded:{zh:'部件',en:'Parts'},
};

export function supplyLines(ctx,values) {
  const {doc,lang}=ctx;
  const lines=h(doc,'div',{className:'ff-supply-lines'});
  for (const {key,amount} of receiptLines(values)) {
    const icon=key==='gemsAdded'?gemShapeIcon(doc,'mark','epic',18):
      key==='gearAdded'?navIcon(doc,'armory',16):key==='exp'?null:currencyIcon(doc,key,15);
    lines.append(h(doc,'span',{'data-amount':amount,'data-reward':key},[
      icon,h(doc,'span',{text:labels[key]?.[lang]||t(lang,key)}),
      h(doc,'b',{text:'+'+amount.toLocaleString('en-US')}),
    ]));
  }
  return lines;
}

export function patrolProgress(ctx,pending) {
  const {lang,doc}=ctx;
  const zh=lang==='zh';
  const drops=h(doc,'div',{className:'ff-patrol-drops','data-testid':'patrol-progress'});
  for(const type of ['gem','gear']) {
    const gem=type==='gem',count=pending[type+'Count'];
    const minutes=Math.floor(pending[type+'ProgressMs']/60000),max=gem?180:240;
    const title=gem?labels.gemsAdded[lang]:labels.gearAdded[lang];
    const time=Math.floor(minutes/60)+'h '+String(minutes%60).padStart(2,'0')+'m';
    const text=zh?'进度 '+Math.floor(minutes/60)+'时'+minutes%60+'分 / '+max/60+'时':time+' / '+(max/60)+'h';
    drops.append(h(doc,'div',{'data-drop':type,'data-count':count,'data-minutes':minutes},[
      h(doc,'div',{},[
        gem?gemShapeIcon(doc,'mark','epic',24):catalogIcon(doc,'helmet',24),
        h(doc,'strong',{text:title}),
        h(doc,'b',{text:'×'+count}),
      ]),
      h(doc,'progress',{max,value:minutes,'aria-label':title+' · '+text}),
      h(doc,'small',{text}),
    ]));
  }
  const msg=pending.capReached
    ? (zh?'巡逻已满，领取后继续积累。':'Patrol full. Claim to keep earning.')
    : (zh?'可随时领取，未满一轮的进度保留。':'Claim any time. Partial progress carries over.');
  return h(doc,'div',{className:'ff-patrol-pending','data-testid':'patrol-pending'},[
    supplyLines(ctx,pending),drops,h(doc,'p',{text:msg}),
  ]);
}

export function supplyReceipt(ctx,receipt,openBag) {
  const {lang,doc}=ctx;
  const {kind,result}=receipt;
  const {rewards:rw,levelsGained}=result;
  const zh=lang==='zh';
  const title=kind==='patrol'?(zh?'巡逻实收':'Patrol received'):
    kind==='sweep'?(zh?'第 '+result.stage+' 关扫荡实收':'Sweep received · S'+result.stage):
    (zh?'第 '+(result.chapterIdx+1)+' 章 · '+result.milestone+'★ 实收':
      'Ch. '+(result.chapterIdx+1)+' · '+result.milestone+'★ received');
  const card=h(doc,'section',{className:'ff-supply-card','data-testid':'supply-receipt'},[
    h(doc,'strong',{role:'status',text:title}),
    levelsGained>0?h(doc,'span',{text:t(lang,'levelUpDelta',{n:levelsGained})}):null,
  ]);
  if (rw.convertedGems||rw.salvagedGear) {
    const coins=rw.convertedCoins.toLocaleString('en-US');
    const summary=zh?`自动回收宝石 ${rw.convertedGems} 颗、部件 ${rw.salvagedGear} 件。金币 +${coins} 和锻造石 +${rw.forgingStones} 已计入实收。`:
      `Recycled · Gems ×${rw.convertedGems} · Parts ×${rw.salvagedGear}. Totals include ${coins} coins and ${rw.forgingStones} forge stones.`;
    card.append(h(doc,'p',{className:'ff-conversion','data-testid':'supply-converted',text:summary}));
  }
  card.append(supplyLines(ctx,rw));
  const items=[...rw.gems.filter(g=>!g.autoConverted),...rw.gear.filter(g=>!g.autoSalvaged)];
  if(items.length) {
    const detail=h(doc,'details',{className:'ff-supply-drops'},[
      h(doc,'summary',{text:(zh?'查看入包物品 · ':'Inspect new items · ')+items.length}),
    ]);
    for (const item of items) {
      const gem=Boolean(item.affixId);
      const text=gem?formatGemEffect(item.affixId,item.value,lang):t(lang,item.slot);
      const inspect=btn(ctx,{testid:'supply-view-'+item.id,'data-rarity':item.rarity},[
        gem?gemShapeIcon(doc,item.bucket,item.rarity,25):catalogIcon(doc,item.slot,26),
        h(doc,'span',{text}),h(doc,'small',{text:t(lang,'rarity.'+item.rarity+'.name')}),
        h(doc,'b',{'aria-hidden':'true',text:'›'}),
      ]);
      inspect.addEventListener('click',()=>openBag(gem?'gems':'armory',item));
      detail.append(inspect);
    }
    card.append(detail);
  }
  return card;
}
