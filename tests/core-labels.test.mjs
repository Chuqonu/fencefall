import test from 'node:test';
import assert from 'node:assert/strict';
import {getGemAffixValue,GEM_AFFIXES} from '../src/data/meta-catalog.js';
import {formatGemEffect} from '../src/i18n.js';

test('core comparisons distinguish damage per second, impact burn and attack caps across ranks',()=>{
  for(const lang of ['zh','en']){
    const describe=(id,tier='supreme')=>formatGemEffect(id,getGemAffixValue(id,tier),lang);
    for (const [id,tier,expected] of [
      ['wind_pct_burn','legendary','1%'],['wind_pct_burn','mythic','2%'],['wind_pct_burn','supreme','4%'],
      ['elec_pct_burn','supreme','2.5%'],['laser_pct_burn','supreme','0.5%'],
    ]) {
      const caption=describe(id,tier);
      assert.ok(caption.includes(expected));
      assert.match(caption,lang==='zh'?/生命\/秒/:/HP\/s/);
      assert.doesNotMatch(caption,/%HP|undefined/);
    }
    assert.match(describe('laser_pct_burn'),lang==='zh'?/冻伤/:/frostbite/);
    assert.match(describe('thermo_pct_burn'),lang==='zh'?/灼烧/:/burn/);
    assert.match(describe('instakill'),lang==='zh'?/普通/:/regular/);
    for(const [id,tier,cap] of [['crit_max_hp','mythic',4],['crit_max_hp','supreme',5],['hit_max_hp','supreme',3]]){
      assert.ok(describe(id,tier).includes(cap+(lang==='zh'?' 倍攻击':'× ATK')));
    }
    assert.ok(!GEM_AFFIXES.wind_pct_burn.desc[lang].includes('X%'));
  }
});
