import { getTrialFeats, getTrialRecord } from '../systems/frontier.js';
import { h,btn } from './controls.js';

function value(check,lang) {
  if (check.requirement!=='max') {
    if(check.count<=check.target)return check.count+'/'+check.target;
    return check.count+(lang==='zh'?'（至少 '+check.target+'）':' (min '+check.target+')');
  }
  const limit=check.target;
  if(check.count===0 && limit===0) return lang==='zh'?'0 次 ✓':'0 ✓';
  const over=check.count-limit;
  if (lang==='zh') return over>0 ? check.count+' 次，超出 '+over+' 次' : check.count+' 次，上限 '+limit;
  return over>0 ? check.count+' ('+over+' over limit)' : check.count+' (max '+limit+')';
}

export const exceeded = feat => [feat,...feat.limits].find(c=>c.requirement==='max' && c.count>c.target);
export function trialHud(feat,lang) {
  const failed=exceeded(feat);
  if (!failed&&feat.blocked)return feat.blocked.label[lang];
  if (failed) return failed.name[lang]+' '+failed.count+'>'+failed.target;
  return feat.name[lang]+' '+(feat.requirement==='max'?'≤'+feat.target:Math.min(feat.count,feat.target)+'/'+feat.target);
}

export function trialStatus(feat,lang) {
  if (!feat) return '';
  const blocked=feat.blocked&&!exceeded(feat)?(lang==='zh'?'第 '+feat.blocked.wave+' 波 · ':'Wave '+feat.blocked.wave+' · ')+feat.blocked.label[lang]+' · '+feat.blocked.hint[lang]+'\n':'';
  return blocked+[value(feat,lang),...feat.limits.map(check=>check.name[lang]+' '+value(check,lang))].join(' · ');
}

export function trackedFeat(run) {
  const feats=getTrialFeats(run);
  if (!feats) return null;
  return feats.find(f=>f.id===run.systems?.trialFocus && f.bit) || feats[1] || null;
}

export function featCount(profile,stage) {
  return getTrialRecord(profile,stage)?.filter(feat=>feat.earned).length || 0;
}

export function chooseTrialGoal(ctx,panel,stage,initial) {
  const {doc,lang,profile}=ctx;
  const zh=lang==='zh';
  const feats=(getTrialRecord(profile,stage)||[]).filter(f=>f.bit);
  if (!feats.length) return ()=>undefined;
  let selected=(feats.find(f=>f.id===initial)||feats.find(f=>!f.earned)||feats[0]).id;
  const group=h(doc,'section',{className:'ff-trial-goals','data-testid':'trial-goals'},[
    h(doc,'strong',{text:zh?'追踪战功':'Track a distinction'}),
    h(doc,'p',{text:zh?'胜利时分别判定，可分局完成。追踪只改变提示，暂停时可换。'
      :'Each is checked on victory and can be earned separately. Change the tracker in Pause.'}),
  ]);
  const controls=[];
  const refresh=()=>{
    for (const [b,id] of controls) b.setAttribute('aria-pressed',String(selected===id));
  };
  for (const feat of feats) {
    const b=btn(ctx,{className:'ff-feat',testid:'track-'+feat.id},[
      h(doc,'strong',{text:feat.name[lang]}),
      h(doc,'small',{text:feat.earned?(zh?'✓ 已获':'✓ Earned'):(zh?'未获':'Open')}),
      h(doc,'span',{text:feat.goal[lang]}),
    ]);
    b.addEventListener('click',()=>{selected=feat.id;refresh();});
    controls.push([b,feat.id]);
    group.append(b);
  }
  refresh();
  panel.body.append(group);
  return ()=>selected;
}

export function earnedFeats(ctx,result) {
  const {doc,lang,profile,run}=ctx;
  const zh=lang==='zh';
  const feats=getTrialFeats(run);
  const record=getTrialRecord(profile,result.stage);
  if (!feats || !record) return null;
  const count=record.filter(f=>f.earned).length;
  const group=h(doc,'section',{className:'ff-earned-feats','data-testid':'trial-feats-result'},[
    h(doc,'strong',{text:(zh?'试炼战功 · ':'Trial distinctions · ')+count+'/'+record.length}),
  ]);
  for (const f of feats.filter(item=>item.bit)) {
    const fresh=!!(result.newFeats & f.bit);
    const earned=record.find(r=>r.id===f.id)?.earned;
    const mark=fresh?(zh?'新战功':'NEW'):earned?(zh?'✓ 已获':'✓ Earned'):(zh?'未获':'Open');
    const line=h(doc,'details',{className:'ff-earned-feat'+(fresh?' is-new':''),
      'data-testid':'feat-'+f.id,'data-earned':String(!!earned)},[
      h(doc,'summary',{},[
        h(doc,'span',{text:f.name[lang]}),h(doc,'b',{text:mark}),
      ]),
      h(doc,'p',{text:f.goal[lang]}),
    ]);
    if (run.systems?.frontier && Object.hasOwn(result,'feats')) {
      const progress=h(doc,'p',{className:'ff-feat-marks'},[
        h(doc,'span',{text:(zh?'本局 · ':'Run · ')+value(f,lang)}),
      ]);
      for (const check of f.limits) {
        progress.append(h(doc,'span',{text:check.name[lang]+' '+value(check,lang)}));
      }
      line.append(progress);
    }
    if (!earned && f.id===(run.systems?.trialFocus||'counter')) line.open=true;
    group.append(line);
  }
  return group;
}
