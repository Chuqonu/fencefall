import {h,btn} from './controls.js';

// A stage with a one-time gem cannot be reclaimed after conversion. Keep
// the choice local to this quote, even if the player goes back and returns.
export function confirmFullBag(ctx,panel,actions,kind,preview,start) {
  if(!preview?.full||preview.claimed||start.disabled)return;
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const coins=preview.convertedCoins;
  const accept=h(doc,'input',{type:'checkbox','data-testid':kind+'-accept-coins'});
  const label=h(doc,'label',{className:'ff-prize-choice'},[
    accept,h(doc,'span',{text:zh?'背包已满。我同意将这次首奖宝石永久换成 '+coins+' 金币。'
      :'Bag full. I agree to give up this first-win gem for '+coins+' coins permanently.'}),
  ]);
  const tidy=btn(ctx,{testid:kind+'-make-room',label:zh?'先整理宝石':'Make room for the gem'});
  tidy.addEventListener('click',()=>{panel.close();actions.bag();});
  start.disabled=true;
  accept.addEventListener('change',()=>{start.disabled=!accept.checked;});
  const status=h(doc,'div',{className:'ff-prize-block'},[tidy,label]);
  panel.body.prepend(status);
}
