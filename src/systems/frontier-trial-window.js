/** A conservative upper bound. Never assume that a marked/airborne target
 * is lost, or that a current wave cannot still spawn one of its cues. */
import { WAVES_PER_STAGE } from '../shared.js';
import { airliftWave } from './frontier-airlift.js';
import { refractionWave } from './frontier-refraction.js';
import { SLUICE_WAVES } from './frontier-sluice.js';

const reason = (id, wave, zh, en, advice, retry) => ({
  id, wave, label: { zh, en }, hint: { zh: advice, en: retry },
});

function carrierChances(stage, f) {
  // One per regular window plus two boss uses. A carrier's earlier lens
  // or pod can remain live across wave boundaries, even after its death.
  const mirror = stage === 320;
  const launched = mirror ? f.lensWave : f.liftWave;
  const planned = mirror ? refractionWave : airliftWave;
  const pending = Number(!!(mirror ? f.lens : f.pod));
  let count = pending + 2 - (mirror ? f.queenUses : f.queenPods);
  for (let w = Math.max(f.wave, launched + 1); w < WAVES_PER_STAGE; w++) {
    if (planned(stage, w)) count++;
  }
  return count;
}

// Called only in an active trial. Budget failures already have a numeric
// over-limit indicator, which takes precedence over this lost opportunity.
export function closedTrialWindow(stage, f, feat) {
  if (feat.met || feat.requirement === 'max' || !Number.isInteger(f.wave) || f.wave < 1) return;
  for (const check of feat.limits) {
    if (check.requirement === 'max' && check.count > check.target) return;
  }
  const counter = feat.id === 'counter';
  switch (stage) {
    case 230:
      if (counter && f.bossAction?.kind === 'prism' && f.bossAction.result === 'missed') {
        return reason('prism', f.wave, '破镜已过', 'Prism closed',
          '首次破镜已结束。下次带三系直击，物理也算。',
          'First prism closed. Bring 3 direct damage types next time. Physical counts.');
      }
      break;
    case 250:
      if (counter && f.bossAction?.kind === 'valve' && f.bossAction.result === 'missed') {
        return reason('valve', f.wave, '热阀已开', 'Valve opened',
          '热阀已喷发。下次用冰电直击封阀。',
          'The valve erupted. Stop it with ice or electric hits next run.');
      }
      break;
    case 260:
    case 300: {
      if (!counter || f.wave <= 5 || !Number.isInteger(f.blockMask)) return;
      const closed = Math.min(3, Math.floor((f.wave - 1) / 5));
      const missed = ((1 << closed) - 1) & ~f.blockMask;
      if (!missed) return;
      const wave = missed & 1 ? 5 : missed & 2 ? 10 : 15;
      return stage === 300
        ? reason('module', wave, '漏拆模组', 'Module missed',
          '漏拆的模组不能补记。下次每五波完成两次应变。',
          'A sector ended with its module intact. Counter twice per sector next run.')
        : reason('sector', wave, '漏守一段', 'Sector missed',
          '前段已结束。下次在每五波内完成一次对应应变。',
          'A sector ended without a counter. Respond once in each five-wave sector.');
    }
    case 310:
      if (counter && f.lost > 0) {
        return reason('truck', f.review?.truckLost?.wave ?? f.wave, '抢修车损失', 'Truck lost',
          '本局无法送达四辆。下次在车身受损时开超载修复。',
          'Four deliveries are out of reach. Boost to repair a damaged truck next run.');
      }
      if (!counter && f.crabCut === false && !f.hook &&
          (f.hookWave === WAVES_PER_STAGE || f.delivered + f.lost === 4)) {
        return reason('claw', f.wave, '巨钳已错过', 'Claw missed',
          '末车已过解钳时机。下次给巨钳留一次超载。',
          'The final claw is over. Reserve a boost for it next run.');
      }
      if (!counter && f.delivered + f.lost === 4 && feat.count < feat.target) {
        return reason('brace', f.wave, '护车次数不足', 'Too few saves',
          '车队已离场。下次在前几辆车经过时手瞄拦撞或超载解钩。',
          'The convoy is gone. Aim to stop collisions or boost to release early trucks.');
      }
      break;
    case 330: {
      const resolved = f.interrupts + f.volleys;
      if (!counter && f.volleys > 0) {
        return reason('mine', f.review?.breach?.wave ?? f.wave, '浮雷漏网', 'Mine escaped',
          '本局已漏雷。下次提早按住亮网一侧，逆流时不要松手。',
          'A mine escaped. Hold the lit side early and through each backwash.');
      }
      if (counter && f.backwashes < Math.floor(resolved / 2)) {
        return reason('surge', f.wave, '漏接逆流', 'Surge missed',
          '一枚逆流浮雷已漏网。下次可开超载锁定流向。',
          'A backwash mine escaped. Use Overdrive to lock the current next run.');
      }
      if (!counter && f.steered + SLUICE_WAVES.length - resolved < feat.target) {
        return reason('rudder', f.wave, '掌舵次数不足', 'Too few holds',
          '剩余浮雷不足。下次接雷时手瞄亮网侧至少 1.5 秒。',
          'Too few mines remain. Aim on the lit side for 1.5s per catch next run.');
      }
      break;
    }
    case 320:
    case 340:
      if (f.wave >= 13 && feat.count + carrierChances(stage, f) < feat.target) {
        if (stage === 320) return reason('lens', f.wave, '折射机会不足', 'Too few beams',
          '剩余晶体不足。下次蓄光时手瞄晶体或开超载，分光打两侧。',
          'Too few crystals remain. Aim at a charging crystal or boost to hit both flanks.');
        return reason('pod', f.wave, '空投不足', 'Too few drops',
          '剩余空投不足。下次夺舱后按住密集敌群引导落点。',
          'Too few drops remain. Capture pods, then hold on a crowd to guide each bomb.');
      }
      break;
    case 350: {
      // At most one new piece per wave. Count all existing pieces, even
      // scattered ones the player could still pull into a single chain.
      const pieces = WAVES_PER_STAGE - f.scrapWave + f.scraps?.length;
      if (feat.count + (counter ? pieces : Math.floor(pieces / 3)) < feat.target) {
        return reason('scrap', f.wave, '废铁不足', 'Too little scrap',
          '废铁不足。下次等磁吊聚拢三片后再手瞄引爆。',
          'Too little scrap remains. Wait for a group of 3, then aim to detonate.');
      }
      break;
    }
    case 360:
      if (counter && (f.surges || f.volleys)) {
        return reason('weapon', f.review?.ramRush?.wave ?? f.review?.railFire?.wave ?? f.wave,
          '列车已出击', 'Weapon fired',
          '列车武器已经发动。下次先按住道岔，进站时再拆另一侧。',
          'A weapon activated. Hold a switch, then cut the other side on arrival.');
      }
      if (feat.count + (WAVES_PER_STAGE - f.trainWave) / 5 + Number(!!f.train) < feat.target) {
        return reason('train', f.wave, '列车不足', 'Too few trains',
          '剩余列车不足。下次在第 4、9、14、19 波按住道岔预拆。',
          'Too few trains remain. Hold a switch on waves 4, 9, 14 and 19 next run.');
      }
      break;
  }
}
