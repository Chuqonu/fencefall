/** Exchange two named rolls on spare parts. The active loadout stays intact.
 * Only the system owns the refund. The UI holds a short-lived receipt.
 */
import {GEAR_SLOTS} from '../shared.js';
import {DOCTRINES} from '../systems/doctrines.js';
import {EXCHANGE_RULES} from '../systems/doctrines-exchange.js';
import {
  getGearExchangeInventory,getGearExchangeOptions,previewGearExchange,pendingGearExchangeIds,
} from '../systems/progression.js';
import {formatSubAffix,t} from '../i18n.js';
import {h,btn,openPanel} from './controls.js';
import {catalogIcon,currencyIcon,navIcon} from './icons.js';
import {setName} from './gear-sets.js';
import {comparison} from './loadouts.js';
import {expense} from './training.js';
import {pendingPartIds} from './engraving.js';

const receipts=new WeakMap();
const keep=profile=>({keepIds:pendingPartIds(profile)});
const grade=(lang,id)=>t(lang,'rarity.'+id+'.gearName');
const signed=n=>(n>0?'+':'')+n.toLocaleString('en-US');
const tone=n=>n<0?'is-loss':n>0?'is-gain':'';
const number=id=>'#'+id.replace(/^gear_/,'');
const note=(doc,text,warn=false)=>h(doc,'p',{className:warn?'ff-salvage-warning':'ff-fit-hint',text});
const code={itemEquipped:'exchangeWorn',itemSaved:'exchangeSaved',nativeGear:'exchangeIntrinsic'};

export function explainExchange(lang,row) {
  const zh=lang==='zh';
  if(row?.reason==='exchangeLocked')return zh?'通关第 '+row.unlockStage+' 关开放':'Clear stage '+row.unlockStage+' to unlock';
  return t(lang,code[row?.reason]||row?.reason||'staleExchange');
}

function receipt(profile) {
  const recent=receipts.get(profile);
  if(!recent)return null;
  const pair=pendingGearExchangeIds(profile);
  if(!pair.includes(recent.undo.itemId)||!pair.includes(recent.undo.donorId)){
    receipts.delete(profile);
    return null;
  }
  return recent;
}

function undoInfo(ctx) {
  const {doc,lang}=ctx;
  return note(doc,lang==='zh'
    ?'两件自动上锁，不会穿戴。刷新、再次互换或下一局结算前，两件仍闲置且未改动时，可撤销并全额返还。'
    :'Both parts lock and stay unequipped. Keep both unchanged and spare for a full refund before reload, the next swap or battle settlement.');
}

function undoButton(ctx,after,failed,origin='panel') {
  const {api,profile,lang}=ctx;
  const stored=receipt(profile);
  if(!stored)return null;
  const zh=lang==='zh';
  const undo=btn(ctx,{testid:'btn-exchange-undo-'+origin,className:'ff-exchange-undo',
    label:zh?'撤销并退款':'Undo and refund'});
  undo.addEventListener('click',()=>{
    if(undo.disabled)return;
    undo.disabled=true;
    const res=api.getProfile()===profile
      ?api.act('restoreGearExchange',{undo:stored.undo,...keep(profile)})
      :{ok:false,reason:'staleExchange'};
    if(!res?.ok) {
      undo.disabled=false;
      failed(explainExchange(lang,res));
      return;
    }
    receipts.delete(profile);
    after(zh?'已还原两件部件并全额返还。':'Both parts restored. Full cost refunded.');
  });
  return undo;
}

function partHeader(ctx,part,size=32) {
  const {doc,lang}=ctx;
  const id=part.itemId||part.id;
  return h(doc,'span',{className:'ff-exchange-name is-r-'+part.rarity},[
    catalogIcon(doc,part.slot,size),
    h(doc,'strong',{text:grade(lang,part.rarity)+' · '+t(lang,part.slot)}),
    h(doc,'small',{text:number(id)}),
  ]);
}

function choices(ctx,items,make,key,initial=0) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const host=h(doc,'div',{className:'ff-exchange-list','data-testid':key});
  let page=0;
  const size=6,count=Math.ceil(items.length/size);
  const list=h(doc,'div',{className:'ff-exchange-cards'});
  const bar=h(doc,'section',{className:'ff-exchange-nav'});
  const prev=btn(ctx,{testid:key+'-prev',label:'‹','aria-label':zh?'前一页':'Previous page'});
  const next=btn(ctx,{testid:key+'-next',label:'›','aria-label':zh?'后一页':'Next page'});
  const select=h(doc,'select',{'aria-label':zh?'页码':'Page','data-testid':key+'-page'});
  function show(n) {
    page=Math.min(Math.max(0,n),count-1);
    prev.disabled=page===0;
    next.disabled=page+1>=count;
    list.replaceChildren(...items.slice(size*page,size*page+size).map(make));
    select.value=String(page);
  }
  if(count>1) {
    for(let i=0;i<count;i++)select.append(h(doc,'option',{value:i,text:(i+1)+' / '+count}));
    prev.addEventListener('click',()=>show(page-1));
    next.addEventListener('click',()=>show(page+1));
    select.addEventListener('change',()=>show(Number(select.value)));
    bar.append(prev,select,next);
    host.append(bar);
  }
  host.append(list);
  if(count)show(Math.floor(initial/size));
  return host;
}

function partCard(ctx,item,caption,key,choose,selected) {
  const {doc,lang}=ctx;
  const mods=item.affixes||item.subAffixes;
  const b=btn(ctx,{testid:key,className:'ff-exchange-part',pressed:selected},[
    partHeader(ctx,item),
    h(doc,'span',{className:'ff-exchange-attrs',text:mods.map(a=>formatSubAffix(a,lang)).join(' · ')}),
    h(doc,'small',{text:caption+'  ›'}),
  ]);
  b.addEventListener('click',choose);
  return b;
}

function matrix(ctx,q,side) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const row=q[side];
  const index=side==='left'?q.index:q.donorIndex;
  const before=row.item.affixes[index],after=row.next[index];
  const preview=h(doc,'details',{className:'ff-exchange-compare'},[
    h(doc,'summary',{text:(zh?'此件互换前后试穿 · 战力 ':'Try on before and after · Power ')+signed(row.powerGain)}),
  ]);
  preview.addEventListener('toggle',()=>{
    if(!preview.open||preview.childElementCount!==1)return;
    preview.append(comparison(ctx,{...row,ok:true,routeId:q.routeId}));
  });
  return h(doc,'section',{className:'ff-exchange-matrix','data-testid':'exchange-'+side,
    'data-id':row.item.itemId,'data-vs-worn':row.vsWorn},[
    partHeader(ctx,row.item),
    h(doc,'div',{className:'ff-exchange-delta'},[
      h(doc,'span',{text:formatSubAffix(before,lang)}),
      h(doc,'b',{'aria-hidden':'true',text:'→'}),
      h(doc,'strong',{text:formatSubAffix(after,lang)}),
    ]),
    h(doc,'small',{className:tone(row.vsWorn),text:(zh?'换后试穿相对当前装备 · 战力 ':'After swap vs equipped · Power ')+signed(row.vsWorn)}),
    preview,
  ]);
}

function exchangePanel(ctx,trigger,notify,initialId) {
  const {doc,api,profile,lang}=ctx;
  const zh=lang==='zh';
  const panel=openPanel(ctx,{id:'gear-exchange',trigger,title:zh?'副词条互换':'Swap affixes',
    subtitle:zh?'两件备用部件 · 一换一':'Two spare parts · One for one'});
  const {body,foot,dialog}=panel;
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const label=h(doc,'h3',{className:'ff-exchange-step',tabindex:'-1','aria-live':'polite'});
  const close=btn(ctx,{testid:'btn-exchange-close',label:zh?'关闭':'Close'});
  close.addEventListener('click',panel.close);
  let menu,index,option,pair,slot=null;
  let pageStart=0;
  const fail=message=>{error.textContent=message;};
  const fresh=()=>api.getProfile()===profile;
  function finish(msg) {
    panel.close();
    ctx.rerender();
    notify('ok',msg);
  }
  function step(id,text,back) {
    dialog.setAttribute('data-step',id);
    error.textContent='';
    label.textContent=text;
    body.replaceChildren(label);
    if(back) {
      const edit=btn(ctx,{testid:'btn-exchange-back',label:zh?'上一步':'Back'});
      edit.addEventListener('click',back);
      foot.replaceChildren(error,edit);
    } else foot.replaceChildren(error,close);
    body.scrollTop=0;
    label.focus?.({preventScroll:true});
  }
  function inventory() {
    if(!fresh())return fail(t(lang,'staleExchange'));
    const list=getGearExchangeInventory(profile,keep(profile));
    step('bag',zh?'选一件要调整的部件':'Choose a part to tune');
    if(!list.ok)return fail(explainExchange(lang,list));
    const byId=new Map(profile.gear.bag.map(g=>[g.id,g]));
    const items=list.items.filter(row=>row.donorCount>0)
      .sort((a,b)=>Number(b.unlocked)-Number(a.unlocked)||Number(b.affordable)-Number(a.affordable));
    const filters=h(doc,'div',{className:'ff-exchange-filter'});
    const results=h(doc,'div');
    const explain=h(doc,'details',{className:'ff-keep-summary'},[
      h(doc,'summary',{text:zh?'哪些部件能互换？':'Which parts qualify?'}),
      note(doc,zh?'同部位、同品质、各有三个标准副词条的闲置部件。互换后同一件不能有重复词条。已锁、穿戴中、战术套装、刻印、原生套件和撤销需要的部件会保留。'
        :'Match slot and grade. Each spare must have three standard affixes, with no duplicates after swapping. Locked, equipped, saved, engraved, legacy set and undo parts stay protected.'),
      ...Object.entries(EXCHANGE_RULES).map(([r,rule])=>note(doc,grade(lang,r)+(zh?' · 通关第 '+rule.stage+' 关':' · Clear stage '+rule.stage))),
    ]);
    body.append(note(doc,zh?'保留两件原件，各交换一条副词条。试穿与查看费用免费。':
      'Keep both parts and trade one affix each. Preview stats and costs for free.'),filters,results,explain);
    if(!items.length) {
      explain.open=true;
      results.append(note(doc,t(lang,'noExchange'),true));
      return;
    }
    const valid=GEAR_SLOTS.filter(id=>items.some(row=>row.slot===id));
    if(!valid.includes(slot))slot=null;
    function render() {
      const rows=items.filter(row=>!slot||row.slot===slot);
      results.replaceChildren(choices(ctx,rows,row=>{
        const item=byId.get(row.itemId);
        const count=zh?row.donorCount+' 件搭档':'Partners · '+row.donorCount;
        const info=row.reason?explainExchange(lang,row):count;
        return partCard(ctx,item,info,'exchange-item-'+item.id,()=>{
          pageStart=rows.indexOf(row);pickItem(row.itemId);
        });
      },'exchange-list',pageStart));
    }
    if(valid.length>1) {
      const select=h(doc,'select',{'aria-label':zh?'筛选部位':'Filter by slot','data-testid':'exchange-slot'});
      for(const id of [null,...valid])select.append(h(doc,'option',{value:id||'all',
        text:(id?t(lang,id):(zh?'全部部位':'All slots'))+' · '+items.filter(g=>!id||g.slot===id).length}));
      select.value=slot||'all';
      select.addEventListener('change',()=>{slot=select.value==='all'?null:select.value;pageStart=0;render();});
      filters.append(select);
    }
    render();
  }
  function pickItem(id) {
    if(!fresh())return fail(t(lang,'staleExchange'));
    menu=getGearExchangeOptions(profile,id,keep(profile));
    step('out',zh?'1 · 哪一条可以换出？':'1 · Choose an outgoing affix',initialId?null:inventory);
    if(!menu.item)return fail(explainExchange(lang,menu));
    const {item}=menu;
    body.append(partHeader(ctx,item,38));
    if(menu.reason)body.append(note(doc,explainExchange(lang,menu),true));
    if(!menu.ok)return;
    const tactic=DOCTRINES[menu.routeId];
    body.append(note(doc,zh?'只换一条，其余属性保留。'+(tactic?'亮色为「'+tactic.name.zh+'」偏好。':'')
      :'Swap one affix. Keep the others.'+(tactic?' Highlights suit '+tactic.name.en+'.':'')));
    item.affixes.forEach((mod,i)=>{
      const n=menu.alternatives.filter(row=>row.index===i).length;
      const caption=n?(zh?'可换 '+n+' 种':'Options · '+n):(zh?'无可用搭档':'No match');
      const button=btn(ctx,{testid:'exchange-out-'+i,disabled:!n,
        className:'ff-exchange-row'+(tactic?.gearStats.includes(mod.stat)?' is-match':'')},[
        h(doc,'strong',{text:formatSubAffix(mod,lang)}),h(doc,'small',{text:caption+(n?'  ›':'')}),
      ]);
      button.addEventListener('click',()=>{index=i;pickAffix();});
      body.append(button);
    });
    body.append(expense(ctx,menu.cost),undoInfo(ctx));
  }
  function pickAffix() {
    step('in',zh?'2 · 想换来什么？':'2 · Choose a replacement',()=>pickItem(menu.item.itemId));
    const route=DOCTRINES[menu.routeId];
    const departing=formatSubAffix(menu.item.affixes[index],lang);
    body.append(note(doc,(zh?'换出 · ':'Giving up · ')+departing));
    for(const row of menu.alternatives.filter(a=>a.index===index)) {
      const favored=route?.gearStats.includes(row.stat);
      const action=btn(ctx,{testid:'exchange-in-'+row.affixId,
        className:'ff-exchange-row'+(favored?' is-match':'')},[
        h(doc,'strong',{text:formatSubAffix({...row,id:row.affixId},lang)}),
        h(doc,'small',{text:(zh?row.donorCount+' 件搭档':'Partners · '+row.donorCount)+'  ›'}),
      ]);
      action.addEventListener('click',()=>{option=row;pair=row.choice;review();});
      body.append(action);
    }
    if(route)body.append(note(doc,zh?'亮色为「'+route.name.zh+'」偏好，下一步可查看实际试穿效果。'
      :'Highlights suit '+route.name.en+'. Review actual stats in the next step.'));
  }
  function donors() {
    step('donors',zh?'选择另一件备用部件':'Choose the other spare',review);
    const rows=[];
    for(const candidate of menu.donors) {
      const c=candidate.choices.find(c=>c.index===index && candidate.item.affixes[c.donorIndex].id===option.affixId);
      if(c)rows.push({...candidate,pair:c});
    }
    rows.sort((a,b)=>a.score-b.score);
    body.append(note(doc,zh?'默认选战术评分较低的搭档，优先保留高分件。每件只换掉指定的那一条。'
      :'Lower-rated partners come first to preserve stronger parts. Only the chosen affix moves.'));
    body.append(choices(ctx,rows,candidate=>{
      const preferred=candidate.item.itemId===option.choice.donorId;
      const text=(preferred?(zh?'默认 · ':'Default · '):'')+(zh?'战术评分 ':'Tactic score ')+candidate.score;
      return partCard(ctx,candidate.item,text,'exchange-partner-'+candidate.item.itemId,
        ()=>{pair=candidate.pair;review();},candidate.item.itemId===pair.donorId);
    },'exchange-partners',rows.findIndex(r=>r.item.itemId===pair.donorId)));
  }
  function review() {
    step('review',zh?'3 · 交换后上锁，不会自动穿戴':'3 · Locks both, keeps them spare',pickAffix);
    if(!fresh())return fail(t(lang,'staleExchange'));
    const q=previewGearExchange(profile,{...pair,...keep(profile)});
    if(!q?.ok)return fail(explainExchange(lang,q));

    const highlights=h(doc,'div',{className:'ff-exchange-note'});
    body.append(highlights,matrix(ctx,q,'left'),matrix(ctx,q,'right'));
    if(option.donorCount>1) {
      const choose=btn(ctx,{testid:'btn-exchange-partner',className:'ff-source-go',
        label:(zh?'更换搭档 · ':'Choose partner · ')+option.donorCount});
      choose.addEventListener('click',donors);
      body.append(choose);
    }
    if(q.lostSets.length) {
      const names=q.lostSets.map(item=>setName(lang,item.setId)+' ×'+item.tier).join(' · ');
      const warn=note(doc,(zh?'穿上其中任一件将失去共鸣 · ':'Equipping either would break · ')+names,true);
      warn.setAttribute('data-testid','exchange-set-loss');
      highlights.append(warn);
    }
    body.append(expense(ctx,q.cost),undoInfo(ctx));
    if(receipt(profile))highlights.append(note(doc,zh?'确认后，上一次互换将无法撤销。':'Confirming replaces the previous refund.',true));
    if(q.reason)fail(explainExchange(lang,q));
    const pay=btn(ctx,{testid:'btn-exchange-pay',className:'ff-confirm',primary:true,disabled:!!q.reason,
      label:zh?'确认互换':'Confirm swap'});
    const cost=h(doc,'small',{className:'ff-exchange-cost','data-testid':'exchange-price'},[
      ...Object.entries(q.cost).map(([id,n])=>h(doc,'span',{'aria-label':t(lang,'currency.'+id)+' '+n},[
        currencyIcon(doc,id,16),n.toLocaleString('en-US'),
      ])),
    ]);
    foot.insertBefore(cost,error);
    pay.addEventListener('click',()=>{
      if(pay.disabled||!fresh()){fail(t(lang,'staleExchange'));return;}
      pay.disabled=true;
      const result=api.act('applyGearExchange',{...pair,...keep(profile),expected:q});
      if(!result?.ok){fail(explainExchange(lang,result));return;}
      receipts.set(profile,{undo:result.undo,cost:result.cost});
      ctx.rerender();
      step('complete',zh?'已互换，两件均已上锁':'Swapped and locked');
      body.append(matrix(ctx,q,'left'),matrix(ctx,q,'right'),undoInfo(ctx));
      const undo=undoButton(ctx,finish,fail);
      if(undo)foot.replaceChildren(error,undo,close);
      close.focus?.({preventScroll:true});
    });
    foot.append(pay);
  }
  if(initialId)pickItem(initialId);else inventory();
  panel.show();
}

// In a full armory choose the first part from a short filtered list.
// Details deep-link to one specific item, with a reason for any protection.
export function exchangeButton(ctx,notify,item=null) {
  const {doc,profile,lang}=ctx;
  const zh=lang==='zh';
  const record=receipt(profile);
  if(item && !Object.hasOwn(EXCHANGE_RULES,item.rarity))return null;
  if(!item&&!record&&!(profile.campaign?.highestCleared>=200))return null;
  const inventory=getGearExchangeInventory(profile,keep(profile));
  if(!inventory.ok)return null;
  const current=item&&inventory.items.find(row=>row.itemId===item.id);
  const canUndo=record&&(!item||[record.undo.itemId,record.undo.donorId].includes(item.id));
  const owner=h(doc,'div',{className:'ff-exchange-entry'});
  if(canUndo) {
    const undo=undoButton(ctx,msg=>{ctx.rerender();notify('ok',msg);},msg=>notify('warn',msg),item?'part':'bag');
    if(undo) {
      const caption=h(doc,'small',{text:number(record.undo.itemId)+' ⇄ '+number(record.undo.donorId)});
      owner.append(h(doc,'div',{className:'ff-exchange-refund'},[caption,undo]));
    }
  }
  if(item&&!current?.donorCount) {
    if(!canUndo)owner.append(note(doc,(zh?'互换 · ':'Swap · ')+explainExchange(lang,current)));
    return owner;
  }
  const nextLevel=EXCHANGE_RULES.mythic.stage;
  const info=item?(current.reason?explainExchange(lang,current)
    :(zh?'可选搭档 '+current.donorCount:'Partners · '+current.donorCount))
    :inventory.available?(zh?'可配对 '+inventory.available+' · 可支付并互换 '+inventory.ready:'Matched '+inventory.available+' · Ready '+inventory.ready)
      :profile.campaign.highestCleared<nextLevel?(zh?'通关第 '+nextLevel+' 关开放':'Unlock at stage '+nextLevel)
      :(zh?'保留同部位、同品质的两件备用件':'Keep two spares of matching slot and grade');
  const trigger=btn(ctx,{
    testid:item?'btn-exchange-'+item.id:'btn-exchange-bag',className:'ff-exchange-open','aria-haspopup':'dialog',
    'data-available':inventory.available,'data-ready':inventory.ready,
  },[
    navIcon(doc,'synergy',20),h(doc,'span',{},[
      h(doc,'strong',{text:zh?'副词条互换':'Swap affixes'}),h(doc,'small',{text:info}),
    ]),h(doc,'b',{'aria-hidden':'true',text:'›'}),
  ]);
  trigger.addEventListener('click',()=>{
    if(ctx.api.getProfile()===profile)exchangePanel(ctx,trigger,notify,item?.id);
  });
  owner.append(trigger);
  return owner;
}
