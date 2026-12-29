/** Page already-sorted rows, never the real inventory. All actions, filters
 * and counts use the full bag, including off-screen and protected items. */
import {btn,h} from './controls.js';

const pagesByProfile=new WeakMap();
export const BAG_VIEW_SIZE=24;
export function pageRows(ctx,type,entries,filter) {
  const {profile,doc,lang}=ctx;
  const zh=lang==='zh';
  const pages=pagesByProfile.get(profile)||{};
  pagesByProfile.set(profile,pages);
  const old=pages[type];
  const count=Math.ceil(entries.length/BAG_VIEW_SIZE);
  const page=old?.filter===filter?Math.max(0,Math.min(count-1,old.page)):0;
  pages[type]={page,filter};
  if (count<=1) return {rows:entries,controls:()=>null};
  const first=page*BAG_VIEW_SIZE;
  function controls(place) {
    const scope=type+'-bag-'+place;
    const move=(n,control)=>{
      if (!Number.isInteger(n) || n<0 || n>=count || n===page) return;
      pages[type]={page:n,filter};
      ctx.rerender();
      const top=doc.querySelector?.('[data-testid="'+type+'-bag-top"]');
      const focus=top?.querySelector?.('[data-testid="'+type+'-bag-top-'+control+'"]:not(:disabled)')
        ||top?.querySelector?.('select');
      focus?.focus?.({preventScroll:true});
      top?.scrollIntoView?.({block:'nearest'});
    };
    const name=type==='gear'?(zh?'部件列表':'Part list'):(zh?'宝石列表':'Gem list');
    const pageTitle=(n)=>{const i=n*BAG_VIEW_SIZE;return (i+1)+'–'+Math.min(entries.length,i+BAG_VIEW_SIZE)+' / '+entries.length;};
    const select=h(doc,'select',{className:'ff-bag-select','data-testid':scope+'-select','aria-label':name});
    for(let i=0;i<count;i++) select.append(h(doc,'option',{selected:i===page,value:i,text:pageTitle(i)}));
    select.addEventListener('change',e=>move(Number(e.target.value),'select'));
    const prev=btn(ctx,{label:'‹',testid:scope+'-prev',disabled:page===0,'aria-label':zh?'上一页':'Previous page'});
    const next=btn(ctx,{label:'›',testid:scope+'-next',disabled:page===count-1,'aria-label':zh?'下一页':'Next page'});
    prev.addEventListener('click',()=>move(page-1,'prev'));
    next.addEventListener('click',()=>move(page+1,'next'));
    return h(doc,'nav',{className:'ff-bag-page','aria-label':name,'data-testid':scope},[
      prev,select,h(doc,'span',{role:'status',text:(page+1)+' / '+count}),next,
    ]);
  }
  return {rows:entries.slice(first,first+BAG_VIEW_SIZE),controls};
}

export function appendPageControl(host,page,place) {
  const nav=page.controls(place);
  if (nav) host.append(nav);
}
