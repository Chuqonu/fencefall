import assert from 'node:assert/strict';
import test from 'node:test';
import {bossPortrait} from '../src/render/boss-portraits.js';
import {chiefId} from '../src/render/chief-kinds.js';
import {getStageSpec} from '../src/data/expeditions.js';
import {TOTAL_STAGES} from '../src/shared.js';

const kinds=['warden','abyssal','elem_breaker','harvester','flame_overlord','chaos_maker',
  'storm_vanguard','wasp_queen','corpse_ball','chaos_maker','glutton','wasp_queen',
  'abyssal','wasp_queen','warden','harvester'].map(name=>'boss_'+name);
const doc={createElementNS(space,tag){
  assert.equal(space,'http://www.w3.org/2000/svg');
  assert.ok(['svg','path','defs','linearGradient','stop'].includes(tag));
  return {tag,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},appendChild(n){this.children.push(n);}};
}};

test('Chapter emblems never replace a lieutenant, legacy, endless or unknown portrait',()=>{
  for (const stage of [undefined,NaN,{},'210',-210,0,200,201,208,209.9,229,261,319,370]) {
    assert.equal(chiefId(stage,'boss_warden'),null);
    assert.equal(bossPortrait(doc,stage,'boss_warden'),null);
  }
  assert.equal(bossPortrait(doc,220,'boss_warden'),null);
  assert.equal(bossPortrait(doc,210,'<script>'),null);
  assert.equal(bossPortrait(null,210,'boss_warden'),null);
  assert.equal(bossPortrait(doc,210,'boss_warden',NaN).attrs.width,'44');
  assert.equal(bossPortrait(doc,210,'boss_warden',-8).attrs.width,'12');
  assert.equal(bossPortrait(doc,210,'boss_warden',1e8).attrs.width,'256');
});

test('Every chief has an original, static path silhouette and fresh local gradients per instance',()=>{
  const allIds=new Set(),signatures=new Set();
  for (const [i,kind] of kinds.entries()) {
    const stage=210+i*10;
    if (stage<=TOTAL_STAGES) assert.equal(getStageSpec(stage).boss,kind);
    let silhouette='';
    for (const size of [24,38,66]) {
      const svg=bossPortrait(doc,stage,kind,size);
      assert.equal(svg.attrs.width,String(size));
      assert.equal(svg.attrs['aria-hidden'],'true');
      assert.equal(svg.attrs['data-icon'],kind);
      assert.equal(svg.attrs['data-testid'],'catalog-icon-'+kind);
      assert.equal(svg.attrs['data-boss'],chiefId(stage,kind));
      const ids=new Set();
      const shapes=[];
      for (const n of svg.children) {
        if (n.tag==='defs') {
          for (const grad of n.children) {
            assert.ok(!allIds.has(grad.attrs.id));
            ids.add(grad.attrs.id); allIds.add(grad.attrs.id);
          }
          continue;
        }
        assert.equal(n.tag,'path');
        assert.match(n.attrs.d,/^M/);
        assert.doesNotMatch(n.attrs.d,/undefined|NaN|Infinity/);
        shapes.push(n.attrs.d);
        for (const paint of [n.attrs.fill,n.attrs.stroke]) {
          if (!paint) continue;
          if (paint.startsWith('url(')) assert.ok(ids.has(paint.slice(5,-1)));
          else assert.match(paint,/^(?:none|#[a-f0-9]{6})$/i);
        }
      }
      assert.ok(shapes.length>=14&&shapes.length<64);
      const key=shapes.join('|');
      if (silhouette) assert.equal(silhouette,key);
      else silhouette=key;
      svg.children.length=0; // never retain or reuse mutable nodes
    }
    signatures.add(silhouette);
  }
  assert.equal(signatures.size,16);
});
