/** Explicit review for transformations that consume gems. The game system
 * supplies an exact quote, never a roll from a preview. Grouping and paging
 * are display-only and cannot change the original IDs in the quote.
 */
import {RARITIES} from '../shared.js';
import {
  GEM_AFFIXES,GEM_BUCKET_INFO,GEM_BUCKET_ORDER,RARITY_INDEX,getGemBucketForAffix,
} from '../data/meta-catalog.js';
import {GEM_BAG_LIMIT,previewGemSynthesis,previewGemRecycle} from '../systems/progression.js';
import {trackedGemIds} from '../systems/gem-goal.js';
import {formatGemEffect,t} from '../i18n.js';
import {btn,h,openPanel} from './controls.js';
import {currencyIcon,gemShapeIcon,navIcon} from './icons.js';
import {gemKeepIds,openGemFit} from './gem-fit.js';

const amount=n=>n.toLocaleString('en-US');
const rarity=(lang,id)=>t(lang,'rarity.'+id+'.name');
const block=(doc,text)=>h(doc,'p',{className:'ff-fit-hint',text});
const warning=(doc,text)=>h(doc,'p',{className:'ff-salvage-warning',text});
const scopeName=(lang,id)=>id?GEM_BUCKET_INFO[id].name[lang]:lang==='zh'?'全部形状':'All shapes';
const batchSize=8;

function goalReservation(ctx,kind,onChange) {
  const {doc,profile,lang}=ctx;
  const zh=lang==='zh';
  const undo=gemKeepIds(profile);
  const reserved=new Set(trackedGemIds(profile));
  let active=true;
  let toggle;
  if (reserved.size) {
    const goal=profile.blueprints.gemTarget;
    const name=GEM_AFFIXES[goal.affixId].name[lang];
    toggle=btn(ctx,{testid:'btn-'+kind+'-goal',className:'ff-gem-protect',pressed:true});
    const draw=()=>{
      toggle.textContent=(active?(zh?'✓ 保护追踪 · ':'✓ Protect goal · '):(zh?'! 允许使用 · ':'! Allow use · '))+
        name+' ×'+reserved.size;
      toggle.setAttribute('aria-pressed',String(active));
    };
    draw();
    toggle.addEventListener('click',()=>{
      active=!active;
      draw();
      onChange();
      toggle.focus?.({preventScroll:true});
    });
  }
  return {
    toggle,
    keep:()=>active?[...new Set([...undo,...reserved])]:undo,
    warn(parent,ids) {
      if(active||!ids?.length)return;
      let used=0;
      for(const id of ids)if(reserved.has(id))++used;
      if(!used)return;
      const msg=kind==='synth'
        ?(zh?'会消耗追踪中的 '+used+' 颗原件。新宝石的词条随机。'
          :'Uses '+used+' tracked originals. New effects are random.')
        :(zh?'会移除 '+used+' 颗追踪宝石，剩余 '+(reserved.size-used)+' 颗。'
          :'Removes '+used+' tracked gems, leaving '+(reserved.size-used)+'.');
      const note=warning(doc,msg);
      note.setAttribute('data-testid',kind+'-goal-loss');
      note.setAttribute('data-used',String(used));
      parent.append(note);
    },
  };
}

function selectScope(ctx,initial,testid,change) {
  const {doc,lang}=ctx;
  const label=lang==='zh'?'范围':'Scope';
  const menu=h(doc,'select',{'data-testid':testid,'aria-label':label});
  for (const id of [null,...GEM_BUCKET_ORDER]) menu.append(h(doc,'option',{
    value:id||'all',selected:initial===id,text:scopeName(lang,id),
  }));
  menu.addEventListener('change',()=>change(menu.value==='all'?null:menu.value));
  return h(doc,'label',{className:'ff-gem-scope'},[h(doc,'span',{text:label}),menu]);
}

function protection(ctx,record) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const labels={
    equipped:zh?'已镶嵌':'Socketed',locked:zh?'已锁定':'Locked',pending:zh?'洗练待定':'Pending',
    keep:zh?'追踪、手动或撤销保留':'Goal, reserved or undo',plans:zh?'战术优选':'Tactic picks',
    supreme:zh?'至高':'Supreme',top:zh?'优先保留':'Best copies',
  };
  const rows=Object.entries(record.protected||{}).filter(([,n])=>n>0)
    .map(([key,n])=>labels[key]+' '+n);
  if (!rows.length) return null;
  return h(doc,'details',{className:'ff-keep-summary','data-testid':'gem-protected'},[
    h(doc,'summary',{text:(zh?'已保护 ':'Protected ')+amount(record.protectedCount)}),
    h(doc,'p',{text:rows.join(' · ')}),
  ]);
}

export function groupGems(gems) {
  const groups=new Map();
  for (const g of gems) {
    const key=g.rarity+'/'+g.affixId;
    if (!groups.has(key)) groups.set(key,{gem:g,ids:[]});
    groups.get(key).ids.push(g.id);
  }
  return [...groups.values()];
}

function gemRow(ctx,gem,count) {
  const {doc,lang}=ctx;
  return h(doc,'div',{className:'ff-gem-row is-r-'+gem.rarity},[
    gemShapeIcon(doc,getGemBucketForAffix(gem.affixId),gem.rarity,26),
    h(doc,'span',{},[
      h(doc,'strong',{text:formatGemEffect(gem.affixId,gem.value,lang)}),
      h(doc,'small',{text:rarity(lang,gem.rarity)}),
    ]),
    h(doc,'b',{text:'×'+count}),
  ]);
}

function pageList(ctx,entries,id,make) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const list=h(doc,'div',{className:'ff-gem-ledger','data-testid':id});
  const rows=h(doc,'div');
  const nav=h(doc,'div',{className:'ff-gem-pager'});
  const pages=Math.ceil(entries.length/batchSize);
  const prev=btn(ctx,{label:'‹',testid:id+'-prev','aria-label':zh?'上一页':'Previous page'});
  const next=btn(ctx,{label:'›',testid:id+'-next','aria-label':zh?'下一页':'Next page'});
  const label=h(doc,'span',{role:'status'});
  let current=0;
  function paint() {
    const start=current*batchSize;
    rows.replaceChildren(...entries.slice(start,start+batchSize).map(make));
    label.textContent=(current+1)+' / '+pages;
    prev.disabled=current===0;
    next.disabled=current>=pages-1;
  }
  if (pages>1) {
    nav.append(prev,label,next);
    prev.addEventListener('click',()=>{if (current>0) {current--;paint();}});
    next.addEventListener('click',()=>{if (current<pages-1) {current++;paint();}});
    list.append(nav);
  }
  list.append(rows);
  paint();
  return list;
}

function yieldRows(ctx,quote) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const grid=h(doc,'div',{className:'ff-gem-yields','data-testid':'synthesis-amounts'});
  grid.append(h(doc,'div',{className:'ff-gem-yield-head'},[
    h(doc,'span',{text:zh?'品质':'Grade'}),
    h(doc,'span',{text:zh?'原件消耗':'Used'}),
    h(doc,'span',{text:zh?'成品入包':'Kept'}),
  ]));
  for (const id of RARITIES) {
    const r=quote.byRarity[id];
    if (!(r?.consumed || r?.retained)) continue;
    grid.append(h(doc,'div',{className:'is-r-'+id,'data-grade':id},[
      h(doc,'span',{text:rarity(lang,id)}),
      h(doc,'span',{'data-used':r.consumed,text:r.consumed?'−'+r.consumed:'—'}),
      h(doc,'b',{'data-kept':r.retained,text:r.retained?'+'+r.retained:'—'}),
    ]));
  }
  return grid;
}

function showGains(ctx,panel,result,trigger,notify) {
  const {doc,lang,profile}=ctx;
  const zh=lang==='zh';
  const {body,foot}=panel;
  const sorted=result.created.slice().sort((a,b)=>RARITY_INDEX[b.rarity]-RARITY_INDEX[a.rarity]);
  const freed=result.consumedCount-result.retainedCount;
  body.replaceChildren(h(doc,'h3',{className:'ff-gem-success','data-testid':'synth-result',
    text:zh?'获得 '+result.retainedCount+' 颗新宝石':'Received '+result.retainedCount+' new gems'}),
    block(doc,zh?'消耗 '+result.consumedCount+' 颗原宝石，空出 '+freed+' 格。'
      :'Used '+result.consumedCount+' original gems. Freed '+freed+' slots.'),
    pageList(ctx,groupGems(sorted),'synth-received',group=>gemRow(ctx,group.gem,group.ids.length)));
  const done=btn(ctx,{testid:'btn-synth-done',label:zh?'完成':'Done'});
  const fit=btn(ctx,{testid:'btn-synth-fit',primary:true,className:'ff-confirm',
    label:zh?'推荐镶嵌':'Gem fit'});
  done.addEventListener('click',panel.close);
  fit.addEventListener('click',()=>{
    panel.close();
    if (profile===ctx.api.getProfile()) openGemFit(ctx,doc.querySelector?.('[data-testid="btn-gem-autofill"]')||trigger,notify);
  });
  foot.replaceChildren(done,fit);
  body.scrollTop=0;
  done.focus?.({preventScroll:true});
}

export function openGemSynthesis(ctx,trigger,notify,preferred) {
  const {profile,lang,doc,api}=ctx;
  const zh=lang==='zh';
  let bucket=GEM_BUCKET_ORDER.includes(preferred)?preferred:null;
  const byId=new Map(profile.gems.bag.map(item=>[item.id,item]));
  const extra=new Set();
  const goal=goalReservation(ctx,'synth',paint);
  let protectPlans=true;
  let quote;
  const panel=openPanel(ctx,{id:'gem-synthesis',trigger,title:zh?'宝石合成':'Combine gems',
    subtitle:zh?'同形同品质 · 五合一':'Matching shape and grade · 5 to 1'});
  const {body,foot}=panel;
  const scope=selectScope(ctx,bucket,'synth-scope',id=>{bucket=id;paint();});
  const protect=btn(ctx,{testid:'btn-synth-protect',className:'ff-gem-protect',pressed:true});
  protect.addEventListener('click',()=>{protectPlans=!protectPlans;paint();});
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const line=h(doc,'span',{className:'ff-fit-caption',role:'status','data-testid':'synth-summary'});
  const cancel=btn(ctx,{testid:'btn-synth-cancel',label:zh?'取消':'Cancel'});
  cancel.addEventListener('click',panel.close);
  const confirm=btn(ctx,{testid:'btn-synth-apply',className:'ff-confirm',primary:true});
  function options() {
    const keepIds=new Set(goal.keep());
    for (const gem of byId.values()) if (extra.has(gem.affixId)) keepIds.add(gem.id);
    return {bucket,protectPlans,keepIds:[...keepIds]};
  }
  function paint() {
    quote=previewGemSynthesis(profile,options());
    protect.setAttribute('aria-pressed',String(protectPlans));
    protect.textContent=protectPlans?(zh?'✓ 保护战术优选':'✓ Protect tactic picks')
      :(zh?'! 允许合成战术优选':'! Tactic picks included');
    body.replaceChildren(scope,protect);
    if(goal.toggle)body.append(goal.toggle);
    goal.warn(body,quote.consumedIds);
    if (!protectPlans) {
      body.append(warning(doc,zh?'未镶嵌的战术优选可能被消耗。锁定、已镶嵌、待洗练或撤销所需的宝石仍保留。'
        :'This can use spare tactic picks. Locked, socketed, pending and undo gems stay protected.'));
    }
    if (extra.size) {
      const saved=btn(ctx,{testid:'btn-synth-unpin',className:'ff-gem-protect',
        label:(zh?'清除手动保留 · ':'Clear reservations · ')+extra.size});
      saved.addEventListener('click',()=>{extra.clear();paint();});
      body.append(saved);
    }
    if (quote.ok) body.append(yieldRows(ctx,quote));
    else body.append(block(doc,t(lang,quote.reason)));
    const keepInfo=protection(ctx,quote);
    if (keepInfo) body.append(keepInfo);
    if (quote.ok) {
      body.append(block(doc,zh?'按上方形状处理所有品质，可连续升阶。只计最终留在背包里的成品，词条合成后揭晓。'
        :'Includes every grade in the selected shape. Further merges are included. Only final outputs count. Effects roll on confirmation.'));
      const materials=h(doc,'details',{className:'ff-keep-summary','data-testid':'synth-materials'});
      materials.append(h(doc,'summary',{text:zh?'核对原件 · 可保留同词条':'Review inputs · Reserve effects'}),
        block(doc,zh?'点一行可保留背包中该词条的所有品质。':'Select a row to keep all grades of that effect.'));
      const entries=groupGems(quote.consumedIds.map(id=>byId.get(id)));
      materials.append(pageList(ctx,entries,'synth-list',group=>{
        const row=btn(ctx,{className:'ff-gem-reserve',testid:'synth-keep-'+group.gem.id},[
          gemRow(ctx,group.gem,group.ids.length),
          h(doc,'strong',{text:zh?'保留':'Keep'}),
        ]);
        row.addEventListener('click',()=>{
          extra.add(group.gem.affixId);
          paint();
          body.querySelector?.('[data-testid="btn-synth-unpin"]')?.focus?.({preventScroll:true});
        });
        return row;
      }));
      body.append(materials);
      body.append(warning(doc,zh?'合成无法撤销。':'Combining cannot be undone.'));
    }
    line.textContent=quote.ok
      ?(zh?'消耗 '+quote.consumedCount+' · 实得 '+quote.retainedCount+' · 腾出 '+(quote.consumedCount-quote.retainedCount)+' 格'
        :'Use '+quote.consumedCount+' · Keep '+quote.retainedCount+' · Free '+(quote.consumedCount-quote.retainedCount))
      :(zh?'不会消耗宝石':'No gems will be used');
    line.setAttribute('data-consumed',String(quote.consumedCount||0));
    line.setAttribute('data-kept',String(quote.retainedCount||0));
    confirm.disabled=!quote.ok;
    confirm.textContent=(zh?'确认合成':'Combine')+(quote.ok?' ×'+quote.count:'');
    error.textContent='';
    body.scrollTop=0;
  }
  confirm.addEventListener('click',()=>{
    if (!quote.ok || confirm.disabled) return;
    confirm.disabled=true;
    const result=api.getProfile()===profile?api.act('applyGemSynthesis',{...options(),expected:quote}):{ok:false,reason:'staleGems'};
    if (!result?.ok) {error.textContent=t(lang,result?.reason||'staleGems');return;}
    ctx.rerender();
    showGains(ctx,panel,result,trigger,notify);
  });
  foot.append(error,line,cancel,confirm);
  paint();
  panel.show();
}

// Recycle has no default selection. A player who needs one slot can free
// exactly one, even with 1,024 identical stones and no possible synthesis.
export function openGemRecycle(ctx,trigger,notify,preferred) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const byId=new Map(profile.gems.bag.map(g=>[g.id,g]));
  let bucket=GEM_BUCKET_ORDER.includes(preferred)?preferred:null;
  const goal=goalReservation(ctx,'recycle',()=>{selected.clear();show();});
  let rows=[];
  const selected=new Set();
  let quote=null;
  const title=zh?'回收重复宝石':'Recycle duplicates';
  const panel=openPanel(ctx,{id:'gem-recycle',trigger,title,
    subtitle:zh?'每种词条保留最好的 5 颗':'Keep the best 5 of each effect'});
  const {body,foot}=panel;
  const scope=selectScope(ctx,bucket,'recycle-scope',id=>{bucket=id;selected.clear();show();});
  const status=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const total=h(doc,'span',{className:'ff-fit-caption',role:'status','data-testid':'recycle-count'});
  const cancel=btn(ctx,{testid:'btn-recycle-cancel',label:zh?'取消':'Cancel'});
  cancel.addEventListener('click',panel.close);
  const review=btn(ctx,{testid:'btn-recycle-review',className:'ff-confirm',
    label:zh?'核对回收':'Review'});
  function options() {
    return {bucket,keepIds:goal.keep(),excludeIds:rows.filter(r=>!selected.has(r.id)).map(r=>r.id)};
  }
  function update() {
    quote=previewGemRecycle(profile,options());
    review.disabled=!quote.ok || !quote.count;
    status.textContent=quote.ok || quote.reason==='nothingToRecycle'?'':t(lang,quote.reason);
    total.setAttribute('data-count',String(quote.count||0));
    total.setAttribute('data-coins',String(quote.coins||0));
    total.className='ff-fit-caption'+(quote.capped?' is-loss':'');
    const n=amount(quote.count||0),coins=amount(quote.coins||0);
    total.textContent=zh?'选中 '+n+' · 实收 '+coins+' 金币':'Selected '+n+' · Receive '+coins+' coins';
    if (quote.capped) total.textContent+=zh?' · 超上限':' · Capped';
  }
  function groupRow(group) {
    const {gem,ids}=group;
    const label=formatGemEffect(gem.affixId,gem.value,lang);
    const prefix=label+' · '+rarity(lang,gem.rarity);
    const toggle=btn(ctx,{className:'ff-recycle-effect',testid:'recycle-group-'+gem.id,
      'aria-label':prefix},[
      gemShapeIcon(doc,getGemBucketForAffix(gem.affixId),gem.rarity,25),
      h(doc,'span',{},[h(doc,'b',{text:label}),h(doc,'small',{text:rarity(lang,gem.rarity)})]),
    ]);
    const minus=btn(ctx,{testid:'recycle-less-'+gem.id,label:'−','aria-label':(zh?'少选一颗 ':'Remove one ')+prefix});
    const plus=btn(ctx,{testid:'recycle-more-'+gem.id,label:'+','aria-label':(zh?'多选一颗 ':'Add one ')+prefix});
    const number=h(doc,'span',{'data-testid':'recycle-qty-'+gem.id});
    const count=()=>ids.reduce((sum,id)=>sum+Number(selected.has(id)),0);
    function refresh() {
      const picked=count();
      number.textContent=picked+'/'+ids.length;
      toggle.setAttribute('aria-pressed',!picked?'false':picked===ids.length?'true':'mixed');
      toggle.setAttribute('aria-label',prefix+' · '+number.textContent);
      minus.disabled=!picked;
      plus.disabled=picked===ids.length;
    }
    function take(n) {
      for (let i=0;i<ids.length;i++) {
        if (i<n) selected.add(ids[i]);
        else selected.delete(ids[i]);
      }
      refresh();
      update();
    }
    toggle.addEventListener('click',()=>take(count()===ids.length?0:ids.length));
    minus.addEventListener('click',()=>take(count()-1));
    plus.addEventListener('click',()=>take(count()+1));
    refresh();
    return h(doc,'article',{className:'ff-recycle-row is-r-'+gem.rarity},[
      toggle,h(doc,'div',{},[minus,number,plus]),
    ]);
  }
  function show() {
    status.textContent='';
    const all=previewGemRecycle(profile,{bucket,keepIds:goal.keep()});
    rows=all.items||[];
    body.replaceChildren(scope);
    if(goal.toggle)body.append(goal.toggle);
    body.append(block(doc,zh?'优先选低品质。每个词条保留最多 5 颗最佳原件，并额外保护已镶嵌、上锁、待洗练、撤销和战术优选。'
      :'Lowest grades first. We keep the best 5 per effect plus socketed, locked, pending, undo and tactic picks.'));
    const protectedGems=protection(ctx,all);
    if (protectedGems) body.append(protectedGems);
    if (rows.length) {
      const quick=h(doc,'div',{className:'ff-recycle-quick'});
      const presets=[0,1,10,50,rows.length].filter((n,i,list)=>n<=rows.length && list.indexOf(n)===i);
      for (const n of presets) {
        const allRows=n===rows.length;
        const text=n===0?(zh?'清空选择':'None'):allRows?(zh?'全选':'All'):(zh?n+' 颗':String(n));
        const pick=btn(ctx,{testid:'recycle-pick-'+(allRows?'all':n),label:text});
        pick.addEventListener('click',()=>{
          selected.clear();
          for (let i=0;i<n;i++) selected.add(rows[i].id);
          paintList();
          update();
        });
        quick.append(pick);
      }
      body.append(h(doc,'div',{className:'ff-recycle-free',text:zh?
        '空位 '+all.freeBefore+' / '+GEM_BAG_LIMIT+' · 可回收 '+rows.length:
        'Free '+all.freeBefore+' / '+GEM_BAG_LIMIT+' · Available '+rows.length}),quick);
      const groups=groupGems(rows.map(r=>byId.get(r.id)));
      const list=h(doc,'div');
      function paintList() {
        list.replaceChildren(pageList(ctx,groups,'recycle-list',groupRow));
      }
      paintList();
      body.append(block(doc,zh?'点名称选择整组，或用加减号微调。':'Select a name for the group, or adjust the quantity.'),list);
    } else {
      body.append(block(doc,zh?'这个范围内没有可回收的多余件。':'No unprotected duplicates in this selection.'));
    }
    foot.replaceChildren(status,total,cancel,review);
    update();
    body.scrollTop=0;
  }
  function check() {
    if (review.disabled || !quote?.ok) return;
    const approved=quote;
    const request=options();
    const coinText=zh?'实收 '+amount(approved.coins)+' 金币':'Receive '+amount(approved.coins)+' coins';
    body.replaceChildren(h(doc,'h3',{className:'ff-gem-focus',text:scopeName(lang,bucket)+' · '+
      (zh?'回收 '+approved.count+' 颗':'Recycle '+approved.count)}),
      h(doc,'div',{className:'ff-recycle-free','data-testid':'recycle-space'},[
        currencyIcon(doc,'coins',20),h(doc,'span',{text:coinText}),
        h(doc,'span',{text:(zh?'空位 ':'Free ')+approved.freeBefore+' → '+approved.freeAfter}),
      ]),
      warning(doc,zh?'回收会永久移除下列宝石，无法撤销。':'Recycling permanently removes these gems. It cannot be undone.'));
    goal.warn(body,approved.ids);
    let lossAccepted=false;
    const back=btn(ctx,{testid:'btn-recycle-back',label:zh?'修改':'Edit'});
    const ok=btn(ctx,{testid:'btn-recycle-apply',className:'btn-danger ff-confirm',disabled:approved.capped,
      label:zh?'确认回收 '+approved.count+' 颗':'Recycle '+approved.count});
    if (approved.capped) {
      const loss=amount(approved.lostCoins);
      const note=approved.coins===0?(zh?'金币已满，仅释放空位。':'Wallet full. This frees space only.')
        :(zh?'金币将达到上限。':'This reaches the coin limit.');
      body.append(warning(doc,note));
      const accept=btn(ctx,{className:'ff-gem-protect is-caution',testid:'btn-recycle-loss',pressed:false});
      const label=zh?'我接受损失 '+loss+' 金币':'I accept losing '+loss+' coins';
      accept.textContent=label;
      accept.addEventListener('click',()=>{
        lossAccepted=!lossAccepted;
        accept.setAttribute('aria-pressed',String(lossAccepted));
        accept.textContent=(lossAccepted?'✓ ':'')+label;
        ok.disabled=!lossAccepted;
      });
      body.append(accept);
    }
    const chosen=groupGems(approved.ids.map(id=>byId.get(id)));
    body.append(pageList(ctx,chosen,'recycle-review-list',group=>gemRow(ctx,group.gem,group.ids.length)));
    back.addEventListener('click',()=>{show();review.focus?.({preventScroll:true});});
    ok.addEventListener('click',()=>{
      if (ok.disabled || (approved.capped && !lossAccepted)) return;
      ok.disabled=true;
      const result=api.getProfile()===profile
        ?api.act('applyGemRecycle',{...request,expected:approved,confirmed:true,allowLoss:lossAccepted})
        :{ok:false,reason:'staleGems'};
      if (!result?.ok) {status.textContent=t(lang,result?.reason||'staleGems');return;}
      panel.close();
      ctx.rerender();
      notify('ok','recycledGems',{count:result.count,coins:amount(result.coins)});
    });
    // The review button is on the right. Put the irreversible action on the
    // left so a second tap at the old coordinate returns to the list.
    foot.replaceChildren(status,ok,back);
    body.scrollTop=0;
    back.focus?.({preventScroll:true});
  }
  review.addEventListener('click',check);
  show();
  panel.show();
}

export function recycleButton(ctx,notify,preferred) {
  const {profile,doc,lang}=ctx;
  if (profile.gems.bag.length<6) return null;
  const trigger=btn(ctx,{testid:'btn-recycle-gems',className:'m-mini-btn ff-recycle-btn','aria-haspopup':'dialog'},[
    navIcon(doc,'reroll',15),lang==='zh'?'回收重复':'Recycle duplicates',
  ]);
  trigger.addEventListener('click',()=>openGemRecycle(ctx,trigger,notify,preferred));
  return trigger;
}
