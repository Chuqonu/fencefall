/** Crate spend and receipts. Quotes describe capacity and the public price,
 * never a roll. All post-open numbers are credited amounts from the ledger.
 */
import {SUPPLY_CRATES} from '../data/meta-catalog.js';
import {t} from '../i18n.js';
import {h,btn,openPanel} from './controls.js';
import {currencyIcon,catalogIcon} from './icons.js';

const names=(lang,id)=>t(lang,'currency.'+id);
const number=n=>Number(n).toLocaleString('en-US');
const amounts=['coins','manuals','washSolvent','forgingStones'];
export const confirmSpend=q=>!!(q?.ok&&(q.atRisk||q.capRisk?.length||
  (q.actualCost>0&&q.paidWith==='diamonds'&&(q.count>1||q.balance?.keys>0))));

function payment(q,lang) {
  if(q.actualCost===0)return lang==='zh'?'不扣钻石':'No diamonds spent';
  return names(lang,q.paidWith)+' −'+number(q.actualCost);
}

export function crateNotice(q,lang) {
  if(!q?.ok)return [];
  const zh=lang==='zh';
  const lines=[];
  if(q.convertedGems)lines.push(zh
    ?'宝石背包剩 '+q.gemFree+' 格，'+q.convertedGems+' 颗新宝石会自动折成金币。'
    :q.gemFree+' gem slots free. '+q.convertedGems+(q.convertedGems===1?' new gem converts':' new gems convert')+' to coins.');
  if(q.maxSalvagedGear)lines.push(zh
    ?'部件背包剩 '+q.gearFree+' 格，最多 '+q.maxSalvagedGear+' 件新部件会自动分解。'
    :q.gearFree+' part slots free. Up to '+q.maxSalvagedGear+(q.maxSalvagedGear===1?' new part may':' new parts may')+' be salvaged.');
  if(q.capRisk?.length) {
    const blocked=q.capRisk.map(id=>names(lang,id)).join(zh?'、':', ');
    lines.push(zh?blocked+' 可能达到上限，超出的部分不会保留。'
      :'Possible limit on '+blocked+'. Anything over the cap will be lost.');
  }
  return lines;
}

export function bindCrate(ctx,trigger,quote,actions) {
  if(!quote?.ok)return;
  const {api,profile,doc,lang}=ctx;
  const zh=lang==='zh',q=quote;
  let spent=false;
  const purchase=confirmed=>{
    if(spent)return;
    spent=true;
    trigger.disabled=true;
    if(api.getProfile()!==profile){actions.stale();return;}
    actions.buy(q,confirmed);
  };
  if(confirmSpend(q))trigger.setAttribute('aria-haspopup','dialog');
  trigger.addEventListener('click',()=>{
    if(spent||trigger.disabled)return;
    if(!confirmSpend(q))return purchase(false);
    const spec=SUPPLY_CRATES[q.tier];
    const warnings=crateNotice(q,lang);
    const panel=openPanel(ctx,{id:'crate-review',trigger,
      title:warnings.length?(zh?'开箱前核对容量':'Check storage before opening'):(zh?'确认使用钻石':'Spend diamonds?'),
      subtitle:spec.name[lang]+' ×'+q.count});
    const terms=h(doc,'section',{className:'ff-crate-terms'},[
      catalogIcon(doc,'crate_'+q.tier,44),
      h(doc,'div',{},[
        h(doc,'strong',{text:payment(q,lang)}),
        h(doc,'small',{text:q.actualCost===0?(zh?'余额不变':'Balance unchanged'):
          number(q.balance[q.paidWith])+' → '+number(q.balance[q.paidWith]-q.actualCost)}),
      ]),
    ]);
    panel.body.append(terms);
    if(q.paidWith==='diamonds'&&q.actualCost&&q.balance.keys>0) {
      const note=zh?'本次需要 '+q.keyCost+' 把钥匙，现有 '+q.balance.keys+' 把。改用钻石将支付全价，钥匙保留。'
        :'You have '+q.balance.keys+' of '+q.keyCost+' keys. You keep the keys and pay the full diamond price.';
      panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:note}));
    }
    for(const text of warnings)panel.body.append(h(doc,'p',{className:'ff-salvage-warning',text}));
    if(q.atRisk) {
      panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:zh?'转换后无法取回原物品，仍会计入保底次数。'
        :'Conversions are permanent. These pulls still count toward guarantees.'}));
      const row=h(doc,'div',{className:'ff-crate-room'});
      for(const [type,risk,label] of [
        ['gems',q.convertedGems,zh?'整理宝石':'Manage gems'],
        ['gear',q.maxSalvagedGear,zh?'整理部件':'Manage parts'],
      ])if(risk){
        const manage=btn(ctx,{testid:'crate-room-'+type,label});
        manage.addEventListener('click',()=>{panel.close();actions.manage(type);});
        row.append(manage);
      }
      panel.body.append(row);
    }
    const back=btn(ctx,{testid:'crate-cancel',label:zh?'取消':'Cancel'});
    back.addEventListener('click',panel.close);
    const go=btn(ctx,{testid:'crate-confirm',className:warnings.length?'btn-danger ff-confirm':'ff-confirm',
      primary:!warnings.length,label:(warnings.length?(zh?'仍然开启':'Open anyway'):(zh?'开箱':'Open'))+' ×'+q.count});
    go.addEventListener('click',()=>{
      if(go.disabled)return;
      go.disabled=true;
      panel.close();
      purchase(true);
    });
    panel.foot.append(back,go);
    panel.show();
    back.focus?.({preventScroll:true});
  });
}

export function crateReceipt(ctx,pull) {
  const {lang,doc}=ctx;
  const zh=lang==='zh';
  const title=zh?'实际入包 · 宝石 '+pull.gemsAdded+' 颗 · 部件 '+pull.gearAdded+' 件'
    :'Added to bag · Gems '+pull.gemsAdded+' · Parts '+pull.gearAdded;
  const summary=h(doc,'section',{className:'ff-crate-actual',role:'status','data-testid':'crate-actual',
    'data-spent':pull.actualCost,'data-currency':pull.paidWith},[
    h(doc,'div',{className:'ff-crate-net'},[
      h(doc,'strong',{text:title}),h(doc,'b',{text:payment(pull,lang)}),
    ]),
  ]);
  if(pull.convertedGems||pull.salvagedGear) {
    const extras=zh?'折币 '+pull.convertedGems+' 颗 · 分解 '+pull.salvagedGear+' 件，已计入下方实收'
      :'Converted '+pull.convertedGems+' gems · Salvaged '+pull.salvagedGear+' parts. Included below.';
    summary.append(h(doc,'span',{text:extras}));
  }
  const earned=amounts.filter(k=>pull.currencies[k]>0);
  const lost=amounts.filter(k=>pull.lost?.[k]>0);
  const display=(k,n,credit)=>h(doc,'span',{className:'ff-crate-credit',
    'data-testid':(credit?'crate-net-':'crate-lost-')+k,'aria-label':names(lang,k)+' '+number(n),
    title:names(lang,k),'data-amount':n},[currencyIcon(doc,k,15),h(doc,'b',{text:(credit?'+':'')+number(n)})]);
  if(earned.length)summary.append(h(doc,'div',{className:'ff-crate-sums','data-testid':'crate-bonus-loot'},[
    h(doc,'b',{text:zh?'实收':'Received'}),...earned.map(k=>display(k,pull.currencies[k],true)),
  ]));
  if(lost.length)summary.append(h(doc,'div',{className:'ff-crate-sums is-lost','data-testid':'crate-capped'},[
    h(doc,'b',{text:zh?'超限未到账':'Lost to caps'}),...lost.map(k=>display(k,pull.lost[k],false)),
  ]));
  return summary;
}

export function convertedChip(ctx,item) {
  const zh=ctx.lang==='zh';
  const gem=!!item.autoConverted;
  const coins=gem?item.coins:item.salvageYield?.coins;
  const stones=item.salvageYield?.forgingStones;
  const node=h(ctx.doc,'div',{className:'ff-crate-label','data-testid':'converted-'+item.id},[
    h(ctx.doc,'b',{text:gem?(zh?'已折币':'Converted'):(zh?'已分解':'Salvaged')}),
  ]);
  for(const [key,n] of [['coins',coins],['forgingStones',stones]])if(n>0) {
    node.append(h(ctx.doc,'span',{'aria-label':names(ctx.lang,key)+' '+number(n)},[
      currencyIcon(ctx.doc,key,13),h(ctx.doc,'span',{text:'+'+number(n)}),
    ]));
  }
  if(!coins&&!stones)node.append(h(ctx.doc,'span',{text:zh?'已达上限':'At cap'}));
  return node;
}

export function starterMessage(result,lang) {
  if(result.autoEquipped)return t(lang,'starterClaimed');
  if(result.convertedGems)return lang==='zh'
    ?'礼包已领。暴击宝石已折成 '+number(result.convertedCoins)+' 金币。'
    :'Gift claimed. Crit gem converted to '+number(result.convertedCoins)+' coins.';
  return lang==='zh'?'礼包已领。暴击宝石已入包，当前页没有空余菱形孔。'
    :'Gift claimed. No free Diamond socket on this page. Crit gem stored in your bag.';
}

// Do not add a dialog to a normal first session. A capped, returning
// profile can inspect the exact credits before using its only claim.
export function reviewStarter(ctx,trigger,quote,actions) {
  const {doc,lang}=ctx;
  if(!quote?.ok)return actions.stale();
  if(!quote.atRisk&&!quote.capRisk.length)return actions.redeem(quote,false);
  const zh=lang==='zh';
  const panel=openPanel(ctx,{id:'starter-review',trigger,title:zh?'核对礼包实收':'Review welcome gift',
    subtitle:zh?'礼包只能领取一次':'One claim per profile'});
  const lines=Object.entries(quote.rewards).filter(([,n])=>n>0);
  const payout=h(doc,'div',{className:'ff-crate-actual','data-testid':'starter-net'},[
    h(doc,'strong',{text:zh?'将收到':'You will receive'}),
    ...lines.map(([key,n])=>h(doc,'div',{className:'ff-crate-net'},[
      h(doc,'span',{},[currencyIcon(doc,key,16),' '+names(lang,key)]),h(doc,'b',{text:'+'+number(n)}),
    ])),
  ]);
  panel.body.append(payout);
  const state=quote.convertedGems
    ?(zh?'宝石背包已满，暴击宝石将永久折为 '+number(quote.convertedCoins)+' 金币，已计入实收。'
      :'Gem bag full. Your crit gem will permanently convert to '+number(quote.convertedCoins)+' coins, included above.')
    :quote.willEquip?(zh?'暴击宝石会装进当前页空孔。':'The crit gem will fill an empty socket on this page.')
      :(zh?'当前页没有空余菱形孔，暴击宝石会进入背包。':'No free Diamond socket. The crit gem will stay in your bag.');
  panel.body.append(h(doc,'p',{className:quote.convertedGems?'ff-salvage-warning':'ff-fit-hint',text:state}));
  if(quote.capRisk.length)panel.body.append(h(doc,'p',{className:'ff-salvage-warning',
    text:(zh?'超限无法领取的部分为 ':'Over the cap, lost on claim · ')+
      quote.capRisk.map(id=>names(lang,id)+' '+number(quote.lost[id])).join(' · ')}));
  if(quote.atRisk) {
    const bag=btn(ctx,{testid:'starter-room',label:zh?'先整理宝石':'Manage gems first'});
    bag.addEventListener('click',()=>{panel.close();actions.bag();});
    panel.body.append(bag);
  }
  const back=btn(ctx,{testid:'starter-cancel',label:zh?'取消':'Cancel'});
  const ok=btn(ctx,{testid:'starter-continue',className:'btn-danger',label:zh?'仍然领取':'Claim anyway'});
  back.addEventListener('click',panel.close);
  ok.addEventListener('click',()=>{
    if(ok.disabled)return;
    ok.disabled=true;
    panel.close();
    actions.redeem(quote,true);
  });
  panel.foot.append(back,ok);
  panel.show();
  back.focus?.({preventScroll:true});
}
