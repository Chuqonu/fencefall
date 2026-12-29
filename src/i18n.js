/**
 * Fencefall v6 (1:1 《向僵尸开炮》) — Bilingual i18n & Number Formatting.
 *
 * Supports Simplified Chinese (`zh`) and English (`en`).
 * - Static UI chrome, campaign copy, 8 currencies, 6 gear slots,
 *   7 rarities, Patrol/Sweep, Supply Crates, Elite Roulette, Damage Breakdown,
 *   and every action/toast reason code.
 * - Dynamic catalog lookups into SKILLS (14), DRAFT_CARDS (115), ENEMIES (30),
 *   CHAPTERS (20), GEAR_SLOT_INFO (6), RARITY_INFO (7), GEM_AFFIXES (36),
 *   WALL_SKILL_MAP (10), SUPPLY_CRATES (2), and ELITE_MODIFIERS (6).
 * - Compact number formatter `formatNum(n, lang)` (`1.2万/3.5亿` vs `12.3K/3.5M/1.4B`).
 */
import {formatCompactNumber, TOTAL_STAGES} from './shared.js';
import {SKILLS, DRAFT_CARD_MAP} from './data/skills.js';
import {ENEMIES, ELITE_MODIFIERS} from './data/enemies.js';
import {CHAPTERS} from './data/expeditions.js';
import {
  GEAR_SLOT_INFO,
  GEAR_SUB_AFFIX_MAP,
  GEM_AFFIXES,
  GEM_BUCKET_INFO,
  RARITY_INFO,
  ROOKIE_MISSION_MAP,
  SUPPLY_CRATES,
  WALL_SKILL_MAP,
} from './data/meta-catalog.js';

const ROWS = [
  // Brand & Navigation (5-Tab Bottom Bar + Settings)
  ['title', 'Fencefall', '最后一道防线'],
  ['titleLockup', 'Fencefall · 最后一道防线', 'Fencefall · 最后一道防线'],
  ['subtitle', `${TOTAL_STAGES}-Stage Gatling Bastion Defense`, `${TOTAL_STAGES} 关加特林重机枪防线`],
  ['tagline', `Hold the wall across ${TOTAL_STAGES} stages. Upgrade Gatling turret parts, socket gem pages, and stack roguelike evolutions.`, `死守 ${TOTAL_STAGES} 关末日防线，改装加特林六大部件、镶嵌独立宝石页与百变技能连携！`],
  ['tabBattle', 'Battle', '战斗'],
  ['tabArmory', 'Parts', '部件'],
  ['tabGems', 'Gems', '宝石'],
  ['tabSkills', 'Skills', '技能'],
  ['tabBastion', 'Bastion', '防线'],
  ['tabCodex', 'Codex', '图鉴'],
  ['tabSettings', 'Settings', '设置'],
  ['resCodeCoins', 'CR', '金币'],
  ['resCodeDiamonds', 'EN', '钻石'],
  ['resCodeKeys', 'KEY', '钥匙'],
  ['sectorLabel', 'SECTOR {roman}', '第 {num} 战区'],
  ['backToLobby', '← Lobby', '← 返回大厅'],
  ['resultsLobbyBtn', 'Lobby', '返回大厅'],
  ['cmdExpLabel', 'Cmd EXP', '指挥官经验'],

  // Common Buttons & Labels
  ['play', 'Deploy', '出击'],
  ['continue', 'Continue', '继续战斗'],
  ['restart', 'Restart', '重开'],
  ['back', 'Back', '返回'],
  ['backToBattle', 'Back to Battle', '返回战斗'],
  ['close', 'Close', '关闭'],
  ['confirm', 'Confirm', '确认'],
  ['cancel', 'Cancel', '取消'],
  ['ok', 'OK', '确定'],
  ['yes', 'Yes', '是'],
  ['no', 'No', '否'],
  ['on', 'On', '开'],
  ['off', 'Off', '关'],
  ['menu', 'Menu', '菜单'],
  ['battle', 'Battle', '战斗'],
  ['armory', 'Parts', '部件'],
  ['codex', 'Codex', '图鉴'],
  ['settings', 'Settings', '设置'],
  ['howto', 'Guide', '玩法说明'],
  ['abandon', 'Abandon', '放弃本局'],
  ['save', 'Save', '保存'],
  ['saved', 'Saved', '已保存'],
  ['copy', 'Copy', '复制'],
  ['copied', 'Copied', '已复制'],
  ['all', 'All', '全部'],
  ['search', 'Search', '搜索'],
  ['clear', 'Clear', '清除'],
  ['none', 'None', '无'],
  ['unknown', 'Unknown', '未知'],
  ['maxed', 'MAX', '已满级'],
  ['locked', 'Locked', '未解锁'],
  ['unlocked', 'Unlocked', '已解锁'],
  ['active', 'Active', '已激活'],
  ['claimed', 'Claimed', '已领取'],
  ['claimReady', 'Ready', '已达成'],
  ['collectedClaims', '{n} rewards collected · {gear} part(s) and {gems} gem(s).', '已领 {n} 项奖励 · 部件 {gear} 件，宝石 {gems} 颗。'],
  ['staleClaims', 'Rewards changed. Review your list again.', '可领奖励已变化，请重新核对。'],
  ['rewardBagFull', 'Make room for chest drops before collecting. Your rewards are held.', '背包空间不足，星箱已保留，整理后可汇总领取。'],
  ['claim', 'Claim', '领取'],
  ['upgrade', 'Upgrade', '升级'],
  ['buy', 'Buy', '购买'],
  ['equip', 'Install', '装配'],
  ['equipped', 'Installed', '已装配'],
  ['unequip', 'Remove', '卸下'],
  ['lock', 'Lock', '锁定'],
  ['unlock', 'Unlock', '解锁'],
  ['salvage', 'Salvage', '分解'],
  ['reinforce', 'Reinforce', '强化'],
  ['forge', 'Ascend', '升品'],
  ['wash', 'Wash', '洗练'],
  ['synth', 'Synthesize', '合成'],
  ['autoSynth', 'Auto 5→1 Synth', '一键合成 (5合1)'],
  ['salvageLower', 'Salvage spares', '分解多余'],
  ['nothingToSalvage', 'No spare parts to salvage. Useful items are protected.', '暂无可分解的部件，备用优选件已保留。'],
  ['invalid_items', 'The bag changed. Review the selection again.', '背包有变动，请重新核对所选物品。'],

  // Commander & Combat Power
  ['commander', 'Commander', '指挥官'],
  ['commanderLv', 'Lv.{lv}', 'Lv.{lv}'],
  ['combatPower', 'Power', '战力'],
  ['baseAtk', 'ATK', '攻击力'],
  ['wallHp', 'Wall HP', '防线生命'],
  ['wallFlatDr', 'Flat DR', '固定减伤'],
  ['wallPctDr', 'Wall DR', '减伤率'],
  ['critRate', 'Crit', '暴击率'],
  ['critDmg', 'Crit DMG', '暴击伤害'],
  ['cdr', 'CDR', '冷却缩减'],
  ['globalCritBonus', 'Global Crit DMG +{pct}%', '全局暴击伤害 +{pct}%'],
  ['levelUp', 'LEVEL UP!', '等级提升!'],
  ['levelUpDelta', 'Commander Lv. +{n}!', '指挥官连升 {n} 级!'],
  ['powerDeltaBadge', '+{val} ⚡', '+{val} ⚡'],

  // 8 Currencies
  ['currency', 'Coins', '金币'],
  ['currency.coins', 'Coins', '金币'],
  ['currency.blueprints', 'Blueprints', '部件图纸'],
  ['currency.manuals', 'Manuals', '技能手册'],
  ['currency.forgingStones', 'Forge Stones', '锻造石'],
  ['currency.washSolvent', 'Solvent', '洗练试剂'],
  ['currency.wallMats', 'Wall Mats', '城墙材料'],
  ['currency.keys', 'Keys', '宝箱钥匙'],
  ['currency.diamonds', 'Diamonds', '钻石'],
  ['coins', 'Coins', '金币'],
  ['blueprints', 'Blueprints', '图纸'],
  ['manuals', 'Manuals', '手册'],
  ['forgingStones', 'Forge Stones', '锻造石'],
  ['washSolvent', 'Solvent', '洗练剂'],
  ['wallMats', 'Wall Mats', '建材'],
  ['keys', 'Keys', '钥匙'],
  ['diamonds', 'Diamonds', '钻石'],

  // 6 Gatling Heavy Machine Gun Part Slots (internal IDs helmet..boots preserved for save compatibility)
  ['helmet', 'Fire-Control Optics', '火控瞄具'],
  ['armor', 'Armored Gunshield', '装甲护盾架'],
  ['bracer', 'Rotary Barrels', '旋转枪管组'],
  ['gloves', 'Rotary Drive Motor', '电机驱动器'],
  ['pants', 'Belt Ammo Drum', '弹链供弹箱'],
  ['boots', 'Hydraulic Stabilizer', '液压稳座'],

  // 7 Rarities
  ['rarity.common', 'Common', '普通'],
  ['rarity.fine', 'Fine', '精良'],
  ['rarity.rare', 'Rare', '稀有'],
  ['rarity.epic', 'Epic', '史诗'],
  ['rarity.legendary', 'Legendary', '传奇'],
  ['rarity.mythic', 'Mythic', '绝世'],
  ['rarity.supreme', 'Supreme', '至尊'],

  // 6 Damage Elements (Full & Short) + Air/Ground + Immunities
  ['elem.physical', 'Physical', '物理'],
  ['elem.fire', 'Fire', '火焰'],
  ['elem.ice', 'Ice', '冰系'],
  ['elem.electric', 'Electric', '电系'],
  ['elem.wind', 'Wind', '风系'],
  ['elem.energy', 'Energy', '能量'],
  ['elemShort.physical', 'PHY', '物'],
  ['elemShort.fire', 'FIR', '火'],
  ['elemShort.ice', 'ICE', '冰'],
  ['elemShort.electric', 'ELC', '电'],
  ['elemShort.wind', 'WND', '风'],
  ['elemShort.energy', 'ENG', '能'],
  ['immune.physical', 'Phys Imm', '免物'],
  ['immune.fire', 'Fire Imm', '免火'],
  ['immune.ice', 'Ice Imm', '免冰'],
  ['immune.electric', 'Elec Imm', '免电'],
  ['immune.wind', 'Wind Imm', '免风'],
  ['immune.energy', 'Eng Imm', '免能'],
  ['immune.ground', 'Ground Imm', '免地'],
  ['layer.air', 'Air', '空中'],
  ['layer.ground', 'Ground', '地面'],
  ['hitsAir', 'Hits Air', '可对空'],
  ['groundOnly', 'Ground Only', '仅对地'],
  ['rangedTag', 'Ranged', '远程'],
  ['healerTag', 'Healer', '医疗'],
  ['shieldTag', 'Shield', '护盾'],

  // Campaign Lobby
  ['campaignTitle', `${TOTAL_STAGES}-Stage Campaign`, `${TOTAL_STAGES} 关末日战役`],
  ['stageLabel', 'Stage {n}', '第 {n} 关'],
  ['stageShort', 'S{n}', '第{n}关'],
  ['playStage', 'Deploy · Stage {n}', '开始战斗 · 第 {n} 关'],
  ['nextStageBtn', 'Next · Stage {n}', '下一关 · 第 {n} 关'],
  ['retryStage', 'Retry · Stage {n}', '再战第 {n} 关'],
  ['invalidStage', 'Choose a valid stage.', '请选择有效关卡。'],
  ['invalidRematch', 'Choose a valid supply mission.', '请选择有效的补给行动。'],
  ['rematchLocked', 'Clear the regular stage first.', '请先通关对应的普通关。'],
  ['invalidTrial', 'Choose a valid trial.', '请选择有效试炼。'],
  ['trialLocked', 'Clear this chapter boss first.', '请先通关本章首领关。'],
  ['stageLocked', 'Clear Stage {prev} to unlock', '通关第 {prev} 关解锁'],
  ['jumpHighest', 'Jump to Frontier (S{n})', '跳至最新进度 (第{n}关)'],
  ['chapterLabel', 'Ch.{n}', '第 {n} 章'],
  ['chapterStars', 'Chapter Stars', '章节星级宝箱'],
  ['stageKeyMilestones', 'Stage Clear Key Milestones', '通关里程碑钥匙奖励'],
  ['milestoneStage', 'Clear S{n}', '通第{n}关'],
  ['clearedOfTotal', 'Cleared {cleared}/{total}', '已通关 {cleared}/{total}'],
  ['campaignCleared', `All ${TOTAL_STAGES} Stages Conquered!`, `全部 ${TOTAL_STAGES} 关圆满征服！`],
  ['firstClearBonus', '1st Clear Bonus', '首通必得宝石'],
  ['firstClearClaimed', 'Cleared', '已首通'],
  ['bossBadge', 'BOSS', '首领'],
  ['prevStageAria', 'Previous chapter', '上一章'],
  ['nextStageAria', 'Next chapter', '下一章'],

  // Pre-Stage Intel Panel (关卡情报)
  ['stageIntel', 'Stage Intel', '关卡情报'],
  ['recPowerLabel', 'Rec. Power', '推荐战力'],
  ['recAtkLabel', 'Rec. ATK', '推荐攻击'],
  ['dropTierLabel', 'Part Drop', '部件掉落'],
  ['readinessReady', 'Strong', '战力充足'],
  ['readinessFair', 'Even Match', '势均力敌'],
  ['readinessLow', 'Danger · Upgrade!', '战力不足 · 建议强化'],
  ['featuredEnemies', 'Stage Enemies', '出没僵尸'],
  ['bossWave20', 'Wave 20 Boss', '第 20 波首领'],
  ['weakness', 'Weak', '弱点'],
  ['resist', 'Resist', '抗性'],

  // Patrol & Quick Sweep
  ['patrolTitle', 'Idle Patrol & Sweep', '巡逻车 · 挂机收益'],
  ['patrolElapsed', 'Patrolling {h}h / {max}h · Stage {stage} Rate', '已巡逻 {h}/{max} 小时 · 按第 {stage} 关产率'],
  ['patrolCap', 'Full', '已满'],
  ['claimPatrol', 'Claim Patrol', '领取巡逻收益'],
  ['quickSweep', 'Sweep ({left}/{max})', '快速扫荡 ({left}/{max})'],
  ['patrolClaimed', 'Patrol rewards collected!', '巡逻收益已领取！'],
  ['sweepDone', 'Quick Sweep complete (Stage {stage})!', '第 {stage} 关快速巡逻完成！'],

  // Day-1 Starter Pack
  ['starterPackTitle', 'Day-1 Commander Supply Pack', '新人开荒补给包'],
  ['starterPackDesc', 'Free 500 Coins, 15 Manuals, 10 Blueprints, 8 Wall Mats, 2 Keys, 60 Diamonds + Rare Crit +3% Diamond Mark Gem!', '免费领 500 金币、15 手册、10 图纸、8 城墙建材、2 钥匙、60 钻石 + 稀有暴击 +3% 菱形印记宝石！'],
  ['claimStarterPack', 'Claim Welcome Gift', '免费领取开荒礼包'],
  ['starterClaimed', 'Welcome Supply Pack claimed & Crit Mark Gem socketed!', '开荒礼包已领取，暴击印记宝石已自动镶嵌至宝石页！'],
  ['starterOpenCratesCta', 'View crates →', '前往开箱 →'],
  ['starterKeysReadyTitle', '2 Free Crate Keys Ready!', '2 把补给钥匙已到账！'],
  ['starterKeysReadyDesc', 'Open supply crates now for instant gems & turret parts', '立即开箱抽取高阶宝石与机枪部件'],

  // Gatling Turret Parts (Armory) & Standalone S3/S4 LoL Gem Page
  ['armoryTabGems', 'Gem Page', '宝石页'],
  ['armoryTabGear', 'Parts Bag', '部件背包'],
  ['armoryTabCrates', 'Supply Crates', '军需补给'],
  ['armoryTitle', 'GATLING TURRET PARTS', '加特林重机枪部件'],
  ['armorySubParts', 'Parts Bag', '部件背包'],
  ['armorySubCrates', 'Supply Crates', '军需补给'],
  ['autoEquipParts', 'Quick fit', '推荐换装'],
  ['autoEquipPartsDone', 'Swapped {gear} part(s). Previous parts are in the bag.', '已换装 {gear} 件，原件保留在背包。'],
  ['autoEquipPartsAlready', 'No better fit for this tactic in your bag.', '背包中暂时没有更适合当前路线的部件。'],
  ['presetApplied', 'Loadout applied for your next battle.', '整套已切换，下局生效。'],
  ['presetSaved', 'Parts saved. You can equip the set from Tactics.', '部件已保存，可在战术手册套用。'],
  ['presetDeleted', 'Loadout cleared. Your parts are safe.', '已删除套装记录，部件与战术均保留。'],
  ['noSavedGear', 'Save a set of equipped parts first.', '请先保存一套已穿戴的部件。'],
  ['savedGear', 'This part belongs to a saved loadout. Update or delete the set before salvaging.', '套装中使用的部件已保护，请先更新或删除对应套装。'],
  ['fitRestored', 'Previous parts restored.', '已穿回上次换装前的部件。'],
  ['invalidProfile', 'Save data changed or is incomplete. Reopen the panel.', '存档已变动或不完整，请重新打开面板。'],
  ['itemNotFound', 'This part is no longer in the bag.', '背包中已无此部件。'],
  ['imprintLimit', 'All 18 slots are full. Remove an imprint from a spare first.', '刻印已达 18 件上限，请先取下备用部件的刻印。'],
  ['invalidImprint', 'Review the selected parts and imprint.', '请重新核对所选部件与刻印。'],
  ['imprintLocked', 'Clear the stage shown to unlock this imprint.', '请先通关标注关卡，解锁这项刻印。'],
  ['imprintedGear', 'Remove the imprint in Resonance first.', '请先在刻印共鸣中取下刻印。'],
  ['nativeGear', 'This part has an intrinsic set bonus.', '原生套件不能改刻。'],
  ['imprintRarity', 'An epic or better part with a sub-affix is required.', '需要带有副词缀的史诗或更高品质部件。'],
  ['unsafeGearSelection', 'Partial fit breaks a bonus or lowers power. Select all or change parts.', '单独更换会拆共鸣或降战力，请调整部位或恢复全选。'],
  ['supplyLocked', 'Clear stage 1 to auto-collect elite drops.', '通关第 1 关后可自动领取精英补给。'],
  ['invalidExchange', 'Choose two different spare parts.', '请选择两件不同的备用部件。'],
  ['exchangeRarity', 'Requires Mythic or Supreme parts.', '仅绝世或至高部件可互换。'],
  ['noExchange', 'No compatible spare. Keep a second part of this grade and slot with a different affix.', '暂无搭档。请保留同部位、同品质且有不同副词条的备用件。'],
  ['exchangeMismatch', 'Both parts need the same grade and slot.', '两件的部位与品质需要相同。'],
  ['duplicateAffix', 'This would duplicate an affix.', '互换会产生重复词条。'],
  ['exchangeSaved', 'Reserved in a saved loadout.', '已存入战术套装，暂不可交换。'],
  ['exchangeWorn', 'Take off the part before exchanging.', '先换下这件部件，才能互换。'],
  ['exchangeIntrinsic', 'Keep the original set and affixes.', '原生套件保留原有属性。'],
  ['itemImprinted', 'Remove the imprint before exchanging.', '取下刻印后才能互换。'],
  ['itemProtected', 'Reserved for undo.', '可撤销操作需要此原件。'],
  ['nonstandardGear', 'Special legacy affixes stay unchanged.', '旧档特殊词条保留原样。'],
  ['staleExchange', 'Parts changed. Check the pair again.', '部件状态已变化，请重新核对。'],
  ['refundOverflow', 'There is no room for the full refund.', '返还会超出资源上限，请先腾出空间。'],
  ['staleStarter', 'Welcome gift or inventory changed. Review it again.', '礼包或背包已变化，请重新核对。'],
  ['confirmStarterOverflow', 'Review the welcome gift before claiming.', '请先核对礼包实收。'],
  ['staleCrate', 'Your balance, inventory or guarantee changed. Review the new price.', '余额、背包或保底已变化，请重新核对。'],
  ['confirmCrateOverflow', 'Review storage and currency limits first.', '请先核对背包容量与资源上限。'],
  ['staleGear', 'Your parts or tactic changed. Review the new set first.', '部件或战术已变动，请重新核对方案。'],
  ['invalid_slots', 'Select at least one valid part slot.', '请至少选择一个有效的部位。'],
  ['partSpecsBtn', '6-Part Specs', '六件专精'],
  ['partDetailTitle', 'PART DETAILS', '部件详情'],
  ['gemDetailTitle', 'GEM DETAILS', '宝石详情'],
  ['gemStatsBtn', 'Stats & Legend', '总属性 / 图例'],
  ['compareEquipped', 'vs Installed', '对比当前已装'],
  ['partSpecialty', 'Part Specialty', '部件强化专精'],
  ['partSpecsTitle', '6-PART ASSEMBLY BONUSES', '六大部件强化专属总览'],
  ['partSpecsEmpty', 'Reinforce any Gatling part to unlock its dedicated specialty stat bonus.', '强化任意重机枪部件即可激活对应专属属性加成。'],
  ['magCapBonus', 'Mag Cap', '弹匣容量'],
  ['turretDesignation', 'M-61 ROTARY GATLING', 'M-61 旋转重机枪'],
  ['turretSpecHint', 'Volley widens barrel cluster · Burst & Fire Rate accelerate spin', '齐射增粗枪管组 · 连射与攻速提升转速'],
  ['slotReinforce', 'Reinforce +{lv}', '部件强化 +{lv}'],
  ['slotSockets', 'Gem Sockets', '宝石槽位'],
  ['gemSlotEmpty', 'Empty', '空槽'],
  ['gemPageTitle', 'GEM RUNE PAGE', '独立宝石符文页'],
  ['gemPageSub', 'Shape = Category · Color = Rarity', '形状区分种类 · 颜色仅代表稀有度'],
  ['gemLegendShape', 'SHAPE', '形状分类'],
  ['gemLegendRarity', 'RARITY', '品质颜色'],
  ['gemPageName0', 'Page 1 · Assault', '第1页 · 强攻'],
  ['gemPageName1', 'Page 2 · Bastion', '第2页 · 固守'],
  ['gemPageName2', 'Page 3 · Elemental', '第3页 · 元素'],
  ['gemAutoFill', 'Gem fit', '推荐镶嵌'],
  ['gemAutoFillDone', 'Updated {count} sockets on this page.', '当前页已调整 {count} 个孔位。'],
  ['gemAutoFillAlready', 'No new gems recommended for this page.', '当前方案暂无推荐调整。'],
  ['gemFitUndone', 'Previous sockets restored.', '已恢复上次镶嵌前的配置。'],
  ['staleGems', 'Gems or sockets changed. Reopen this panel.', '宝石或孔位已变化，请重新打开。'],
  ['emptyGems', 'Find gems in battles, patrols or supplies.', '战斗、巡逻和补给均可获得宝石。'],
  ['invalidPage', 'Review the selected gem page.', '请重新选择宝石页。'],
  ['invalidBucket', 'Select a gem shape.', '请重新选择宝石形状。'],
  ['nothingToRecycle', 'No spare gems selected.', '没有选中可回收的宝石。'],
  ['confirmRecycle', 'Check your selection and confirm first.', '请先核对并确认要回收的宝石。'],
  ['recycleCapped', 'Some coins would be lost at the cap.', '金币将超出上限，部分收益会损失。'],
  ['recycledGems', 'Recycled {count} gems and received {coins} coins.', '回收 {count} 颗宝石，实收 {coins} 金币。'],
  ['gemSynthesisDone', 'Used {consumed} gems and kept {kept} new gems.', '消耗原石 {consumed} 颗，实际获得 {kept} 颗新宝石。'],
  ['gemClearPage', 'Clear', '清空'],
  ['gemClearDone', 'Removed {count} gem(s) from active page.', '已卸下当前页 {count} 颗宝石。'],
  ['gemStatsTitle', 'ACTIVE PAGE STAT TOTALS', '当前宝石页属性总计'],
  ['gemStatsEmpty', 'Tap any gem below to socket by matching shape (◆ Diamond · ⬡ Shield · ▲ Prism · ✦ Star Core).', '点击下方库存宝石即可按对应形状镶嵌（◆菱形 · ⬡盾形 · ▲三角 · ✦星核）。'],
  ['gemFilterRarity', 'Rarity', '品质'],
  ['gemSocketBtn', 'Socket', '镶嵌'],
  ['gemSocketedTag', 'In Page', '已装'],
  ['gemSocketedOther', 'P{n}', '第{n}页'],
  ['gemBucketFull', 'All {cap} {bucket} sockets are full. Tap a filled socket above to remove one first.', '当前页【{bucket}】槽位已满（{cap}/{cap}），请先点击上方已装槽位卸下一颗。'],
  ['gemTapToRemove', 'Tap to inspect / remove', '点击查看详情或卸下'],
  ['gemTapToFilter', 'Tap to filter {bucket}', '点击筛选{bucket}'],
  ['gemBagTitle', 'GEM INVENTORY', '宝石仓库'],
  ['gemPageEquippedCount', '{used}/{total}', '已装 {used}/{total}'],
  ['gemBagEmpty', 'No gems match this filter. Clear stages or open Supply Crates!', '暂无符合条件的宝石，通关或开启补给箱获取！'],
  ['gearBagEmpty', 'Parts bag is empty. Clear stages to loot higher-rarity Gatling parts!', '部件背包为空，通关掉落更高品质重机枪部件！'],
  ['upgradeArrow', 'UPGRADE ▲', '更高战力 ▲'],
  ['slotCapTip', 'Cap: Cmd Lv.{lv}', '上限：指挥官 Lv.{lv}'],
  ['crateOrdinary', 'Ordinary Crate', '普通补给箱'],
  ['crateRadiant', 'Radiant Crate', '璀璨补给箱'],
  ['open1x', 'Open 1×', '开启 1 次'],
  ['open10x', 'Open 10×', '十连开启'],
  ['pityProgress', 'Pity: {cur}/{max}', '保底进度：{cur}/{max}'],
  ['crateResultTitle', 'Supply Drop Results', '补给箱收获'],
  ['synthSuccess', 'Synthesized {count} higher-rarity gem(s)!', '成功合成 {count} 颗更高品质宝石！'],
  ['salvageSuccess', 'Salvaged {count} spare part(s) for +{stones} Forge Stones & +{coins} Coins.', '分解 {count} 件多余部件，获得 {stones} 锻造石与 {coins} 金币。'],
  ['washSuccess', 'Gem washed into a new affix!', '洗练成功！已刷新为全新词条！'],
  ['forgeSuccess', 'Part ascended to {rarity}!', '部件升品成功！晋升为【{rarity}】！'],
  ['reinforceSuccess', 'Part reinforced to +Lv.{lv}!', '部件强化至 +{lv} 级！'],

  // Skills Tab
  ['skillsTitle', 'Skill Research & Milestones', '技能研发与里程碑'],
  ['skillsHint', 'Every skill level grants +2% Global Crit DMG and unlocks higher-tier in-run evolutions!', '每次技能升级永久增加 +2% 全局暴击伤害，达标解锁局内三阶进化与神级连携！'],
  ['unlockAtCmd', 'Unlocks Cmd Lv.{lv}', '指挥官 Lv.{lv} 解锁'],
  ['metaMult', 'DMG ×{val}', '倍率 ×{val}'],
  ['milestones', 'Milestones', '等级里程碑'],
  ['nextMilestone', 'Next: Lv.{lv}', '下个节点：Lv.{lv}'],
  ['showMilestones', 'Timeline', '展开里程碑'],
  ['hideMilestones', 'Hide', '收起'],
  ['skillUpgraded', '{name} upgraded to Lv.{lv} (+2% Crit DMG)!', '{name} 升级至 Lv.{lv}（全局暴伤 +2%）！'],

  // Bastion Tab
  ['bastionTitle', 'Bastion Defense Line', '防线城墙强化'],
  ['bastionLevel', 'Bastion Lv.{lv}/{max}', '城墙 Lv.{lv}/{max}'],
  ['bastionSkillsTitle', '10 Defense Line Skills', '十大防线城墙技能'],
  ['unlockAtBastion', 'Wall Lv.{lv}', '城墙 Lv.{lv} 解锁'],
  ['bastionUpgraded', 'Bastion fortified to Lv.{lv}!', '防线城墙升级至 Lv.{lv}！'],
  ['bastionUpgradeGain', 'Upgrade (+{hp} HP · +{dr} DR)', '升级 (+{hp} 血量 · +{dr} 减伤)'],
  ['wallHpShort', 'HP', '血量'],
  ['wallDrShort', 'DR', '减伤'],
  ['wallImmunity', 'Immunity', '防线免疫'],

  // In-Battle HUD
  ['pause', 'Pause', '暂停'],
  ['resume', 'Resume', '继续'],
  ['paused', 'Paused', '已暂停'],
  ['pausedHidden', 'Paused in background', '后台自动暂停'],
  ['playing', 'Fighting', '激战中'],
  ['speed', 'Speed', '倍速'],
  ['speed1', '1×', '1×'],
  ['speed2', '2×', '2×'],
  ['speed3', '3×', '3×'],
  ['fence', 'Wall', '防线'],
  ['fenceDanger', 'Wall Critical!', '防线危急!'],
  ['wave', 'Wave', '波次'],
  ['waveNumber', 'Wave {wave}/20', '第 {wave}/20 波'],
  ['enemiesLeft', '{n} left', '余 {n}'],
  ['bossWarning', 'BOSS INCOMING', '首领来袭'],
  ['manualAimOn', 'MANUAL AIM', '手动控枪'],
  ['reloading', 'RLD', '换弹'],
  ['kills', 'Kills', '击杀'],
  ['time', 'Time', '耗时'],
  ['damage', 'Damage', '伤害'],
  ['gunnerTitle', 'Gatling Turret', '加特林重机枪'],
  ['targeting', 'Target', '索敌'],
  ['foremost', 'Closest', '最前'],
  ['priority', 'Specials', '高危'],
  ['strongest', 'Tankiest', '最肉'],
  ['weakest', 'Lowest HP', '残血'],
  ['swapHint', 'Hold & drag canvas to manual-aim · Tap pills to change auto-target', '按住战场拖动手动控枪 · 点击下方切换自动索敌'],

  // In-Run Draft & Elite Roulette Modals
  ['draftExhausted', 'All available choices are shown.', '已列出全部可选强化。'],
  ['chooseOneOfTwo', 'Overclock · Pick 1 of 2', '超频强化 · 二选一'],
  ['chooseOneOfThree', 'Level Up · Pick 1 of 3', '升级强化 · 三选一'],
  ['openingDropTitle', 'Opening Gem Drop · Pick 1 of 3', '开局宝石空投 · 免费三选一'],
  ['draftWaiting', 'Tap a card to activate immediately.', '点击任意卡片立即生效。'],
  ['reroll', 'Reroll', '刷新'],
  ['tierLearn', 'NEW SKILL', '新技能'],
  ['tierGun', 'GUN MOD', '枪械强化'],
  ['tierBranch', 'BRANCH', '分支强化'],
  ['tierEvolution', 'EVOLUTION', '三阶进阶'],
  ['tierCombo', 'COMBO', '终极连携'],
  ['slotsCount', 'Active Skills {cur}/{max}', '已学技能 {cur}/{max}'],
  ['rouletteEyebrow', 'ELITE SUPPLY CRATE · WAVE {wave}', '精英空投补给箱 · 第 {wave} 波'],
  ['roulette1', '1× TACTICAL BONUS', '单抽 · 战术补给'],
  ['roulette3', '3× MEGA SUPPLY!', '三连抽 · 超级空投！'],
  ['roulette5', '5× GRAND JACKPOT!!', '五连大满贯！！'],
  ['rouletteSub', 'Elite defeated! Slot reel locked in {rolls} free skill upgrade(s):', '击杀精英掉落转盘宝箱！恭喜抽中 {rolls} 项局内强化：'],
  ['rouletteClaimAll', 'Claim All ({n})', '收下全部 ({n})'],

  // Post-Battle Settlement
  ['victory', 'Victory!', '防线守卫成功！'],
  ['defeat', 'Wall Breached — Partial Loot Earned!', '防线失守 — 仍获部分战利品！'],
  ['abandoned', 'Retreated — Partial Loot Earned', '撤离战场 — 获得部分战利品'],
  ['noOutcome', 'Report Ready', '战报已生成'],
  ['victoryBody', 'All 20 waves cleared!', '20 波尸潮已全部歼灭！'],
  ['defeatBody', 'Every wave survived grants gold, EXP & materials. Upgrade and strike back!', '坚持的每一波都转化为金币、经验与材料，强化后再战！'],
  ['abandonBody', 'Run ended early with partial salvage.', '提前结束本局，已发放部分撤离补给。'],
  ['settlementPending', 'Calculating rewards…', '正在结算奖励…'],
  ['earnedAmount', 'Earned +{amount} Coins.', '获得 +{amount} 金币。'],
  ['freshAbandon', 'Instant retreat grants no loot.', '开局立即撤退无奖励。'],
  ['defeatNext', 'Upgrade Gatling Parts, Gem Page & Skills to surge past this stage wall!', '前往强化机枪部件、装配宝石页或升级技能，轻松突破卡点！'],
  ['defeatNextEasy', 'Upgrade Gatling Parts & Skills to grow stronger.', '强化机枪部件与技能即可大幅提升战力！'],
  ['defeatEquip', 'Install {name}', '装配 {name}'],
  ['defeatBuy', 'Buy {name} ({cost})', '购买 {name} ({cost})'],
  ['defeatShort', 'Need {short} more for {name}', '距 {name} 还差 {short}'],
  ['rewardsTitle', 'Battle Loot', '战斗收获'],
  ['lootDropsTitle', 'Part & Gem Drops', '掉落部件与宝石'],
  ['damageBreakdown', 'Damage Breakdown', '伤害统计'],
  ['totalDamage', 'Total {val}', '总计 {val}'],
  ['goUpgradeBtn', 'Upgrade Parts & Skills', '前往强化部件与技能'],
  ['endlessEnter', 'Continue Endless', '继续无尽挑战'],
  ['endlessRules', 'Keep this build and wall HP. Campaign loot is banked. Fight for a wave record.', '保留本局构筑与剩余墙血，战役奖励已入库。继续挑战最高波次。'],
  ['endlessEnd', 'Endless · Wave {wave}', '无尽挑战 · 第 {wave} 波'],
  ['endlessBest', 'Best wave {wave}', '最高纪录 {wave} 波'],
  ['endlessWave', '∞ W{wave}', '无尽 {wave} 波'],
  ['lastDebrief', 'Last report', '上局战报'],
  ['chainUnavailable', 'That set has changed. Review the new cards.', '选卡队列已变化，请确认新卡。'],
  ['planLocked', 'Clear stage 3 to track builds.', '通关第 3 关后可追踪构筑。'],
  ['invalidPlan', 'Choose a combo or evolution.', '请选择一张组合或进化卡。'],
  ['focusUnavailable', 'These choices changed. Check your target again.', '卡片已变化，请重新确认目标。'],
  ['invalidDoctrine', 'Invalid tactic. Choose again.', '无效战术，请重新选择。'],
  ['doctrineLocked', 'Finish a battle to open tactics.', '完成一局战斗后解锁战术。'],
  ['priorStage', 'Previous stage', '上一关'],
  ['followingStage', 'Next stage', '下一关'],

  // Codex & Settings
  ['codexTabZombies', 'Zombies (18)', '僵尸 (18)'],
  ['codexTabBosses', 'Bosses (11)', '首领 (11)'],
  ['codexTabSkills', 'Skills (14)', '技能 (14)'],
  ['codexTabSettings', 'Settings', '设置'],
  ['searchEnemies', 'Search enemy name or weakness…', '搜索怪物名、抗性或弱点…'],
  ['filterAll', 'All', '全部'],
  ['filterAir', 'Flying', '空中'],
  ['filterRanged', 'Ranged', '远程'],
  ['filterImmune', 'Immune', '免疫'],
  ['language', 'Language', '语言'],
  ['sound', 'Sound & BGM', '音效与音乐'],
  ['soundOn', 'Sound On', '音效开'],
  ['soundOff', 'Sound Off', '音效关'],
  ['reducedMotion', 'Reduced Motion', '减少动效'],
  ['saveData', 'Save Backup (Export / Import)', '存档备份（导出 / 导入）'],
  ['saveHelp', `Export a JSON backup of your ${TOTAL_STAGES}-stage campaign, parts, gems, and skills, or paste one to restore.`, `导出包含 ${TOTAL_STAGES} 关进度、重机枪部件、宝石与技能的完整 JSON 存档，或粘贴恢复。`],
  ['exportSave', 'Export Save', '导出存档'],
  ['copySave', 'Copy', '复制存档'],
  ['importSave', 'Import Save', '导入恢复'],
  ['pasteHere', 'Paste exported save JSON here…', '在此粘贴导出的存档 JSON…'],
  ['exportHint', 'Save exported below — tap Copy to keep a backup.', '存档已生成，点击「复制存档」保存。'],
  ['copyUnavailable', 'Clipboard unavailable; copy manually from the box.', '剪贴板不可用，请手动全选复制。'],
  ['howtoLead', 'From your first wave to a complete build', '从守住第一波到成型一套构筑'],
  ['helpOverview', 'The gun fires on its own. Hold and drag to focus fire on healers, ranged attackers or the boss.', '主炮自动开火。按住战场拖动瞄准，优先点掉治疗、远程或首领。'],
  ['helpDraft', 'Pick gun mods or learn up to four automatic skills. Check enemy weaknesses before deployment. Ground attacks miss flyers.', '强化主炮，或学习最多四个自动技能。战前先看弱点，地面攻击打不到飞行敌人。'],
  ['helpRange', 'Open elite crates for more picks. Save overdrive for a crowded wall or a dangerous salvo. It reloads the gun instantly.', '击败精英可开补给箱，获得额外选卡。墙前拥挤或敌人要齐射时开启超载，立刻补满弹药。'],
  ['helpFence', 'Open Tactics after your first battle. Switch freely, then finish the listed goals on different stages to unlock choices.', '首战后打开战术手册，自由切换路线。在不同关卡达成目标，解锁新的战术选择。'],
  ['helpPlacement', 'Clear stage 3 to plan an evolution or combo. After stage 5, you can preview and take up to three pending picks together.', '通关第 3 关可在构筑手册选定进阶或连携目标。通关第 5 关后，多次选卡可预览并连选，最多三张。'],

  // Rookie Ops & Milestone Bounties
  ['rookieOpsTitle', 'Rookie Ops · Day-1 Bounties', '新人行动 · 开荒赏金'],
  ['claimBtn', 'Claim', '领取奖励'],
  ['claimedTag', 'Claimed', '已领取'],
  ['goDoBtn', 'Go →', '前往 →'],
  ['allOpsDone', 'All Rookie Ops Complete!', '全部新人行动已达成！'],
  ['missionClaimed', 'Mission bounty claimed!', '行动赏金已领取！'],

  // Draft Synergy / Counter / Exclusion Tags
  ['tagSynergy', 'Synergy', '连携'],
  ['tagUnlocks', 'Unlocks {name}', '解锁 {name}'],
  ['tagCounters', 'Counters Stage', '克制本关'],
  ['tagAirCapable', 'Hits Air', '可对空'],
  ['tagExcludesElem', 'Excludes Elem Bullets', '互斥元素弹'],
  ['tagBuildPath', 'Build Path', '构筑路线'],

  // Overdrive Fever & Kill Streaks
  ['overdriveReady', 'OVERDRIVE READY!', '超载就绪！'],
  ['overdriveActive', 'OVERDRIVE · {sec}s', '超载狂热 · {sec}s'],
  ['overdriveHint', 'Tap or press E: +45% Fire Rate, Instant Reload & Wall Pushback!', '点击或按 E：射速 +45%、瞬间满弹并震退城墙尸潮！'],
  ['multiDouble', 'DOUBLE KILL!', '双杀！'],
  ['multiTriple', 'TRIPLE KILL!', '三杀！'],
  ['multiMega', 'MEGA KILL!', '狂暴连杀！'],
  ['multiUltra', 'UNSTOPPABLE!', '势不可挡！'],
  ['comboLabel', '{n}× COMBO', '{n} 连击'],

  // In-Battle FTUE Micro-Coach
  ['ftueAimSpeedHint', 'Hold & drag battlefield to Manual Aim (+15% Crit) · Tap 1× for 2×/3× Speed!', '按住战场拖动可手动控枪（暴击+15%）· 点击倍速切换 2×/3× 疾速清场！'],
  ['ftueDismiss', 'Got it', '知道了'],

  // Settlement Funnel & Highlights
  ['newSkillUnlocked', 'NEW SKILL UNLOCKED!', '解锁全新技能！'],
  ['nextStarChest', 'Ch.{ch} Star Chest: {cur}/{target}★', '第 {ch} 章星级宝箱：{cur}/{target}★'],
  ['nextStageKey', 'Stage Key Milestone: S{cur}/S{target}', '关卡钥匙里程碑：第 {cur}/{target} 关'],
  ['dpsUnit', '{val}/s', '{val}/秒'],
  ['equipNow', 'Equip Now', '立即穿戴'],
  ['equippedTag', 'Equipped', '已穿戴'],
  ['goArmoryQuick', 'Armory ({n})', '去强化 ({n})'],
  ['combatHighlights', 'Combat Highlights', '战斗高光'],
  ['maxComboStat', 'Max Combo', '最高连击'],
  ['reactionsStat', 'Reactions', '元素反应'],
  ['overdriveStat', 'Overdrives', '超载次数'],

  // Supply Crate Ceremony
  ['crateOpenBurst', 'SUPPLY DROP!', '补给空投开启！'],
  ['crateBonusLoot', 'Bonus Materials', '附赠材料'],
  ['pityRemaining', '{n} pull(s) to Guaranteed {rarity}', '再抽 {n} 次必出{rarity}'],

  // 1-Tap Auto-Equip
  ['autoEquipBtn', 'Auto-Equip Best', '一键最优穿戴'],
  ['autoEquipDone', 'Equipped {gear} gear & {gems} gem(s)!', '已一键穿戴 {gear} 件装备与 {gems} 颗宝石！'],
  ['autoEquipAlready', 'Best gear & gems are already equipped!', '当前已是最高战力穿戴方案！'],

  // Desktop Side Panel Hotkeys
  ['hotkeysTitle', 'Tactical Hotkeys', '桌面快捷键'],
  ['hotkeyPause', 'Space · Pause / Resume', 'Space · 暂停 / 继续'],
  ['hotkeySpeed', '1 / 2 / 3 · Battle Speed', '1 / 2 / 3 · 切换倍速'],
  ['hotkeyAim', 'Hold & Drag · Manual Aim (+15% Crit)', '按住拖动 · 手动控枪（暴击+15%）'],
  ['hotkeyOverdrive', 'E · Trigger Overdrive', 'E · 释放超载狂热'],

  // v8 Lobby Quick-Action Rail & Modals
  ['quickStarter', 'Gift', '新手礼'],
  ['quickRookieOps', 'Ops', '行动'],
  ['quickPatrol', 'Patrol', '巡逻'],
  ['quickChests', 'Chests', '宝箱'],
  ['quickStages', 'Stages', '选关'],
  ['quickAccount', 'Sync', '账号'],
  ['enemyDetailTitle', 'Zombie Intel', '丧尸情报'],
  ['closeModal', 'Close', '关闭'],
  ['tapForDetails', 'Tap card for intel', '点击查看详情'],

  // v8 Armory Badge Clarity
  ['slotUpgradeReady', 'Upgrade Ready', '可强化'],
  ['freeKeyPulls', 'Free ×{n}', '免费 ×{n}'],
  ['gearUpgradeBadge', 'Upgrade', '可换装'],
  ['workbenchReadyHint', '{n} other part(s) ready to upgrade', '另有 {n} 项部件可强化/升品'],

  // v8 Graphics Engine Setting
  ['graphicsTitle', 'Graphics Engine', '画面引擎'],
  ['graphicsWebGL', '3D · WebGL 2', '3D 光影'],
  ['graphics2D', '2D', '经典 2D'],
  ['graphicsHint', '3D adds lighting and reflections. Select 2D for lower graphics load.', '3D 提供实时光影与倒影。发热或卡顿时可切换到 2D。'],

  // v8 Battle Cues
  ['hordeSurge', 'HORDE SURGE!', '尸潮暴走！AOE清场！'],
  ['pointBlankTag', 'POINT-BLANK', '抵近重击'],

  // v9 Draft Drawer & Queue
  ['draftQueueBadge', '+{n} Pending', '还有 {n} 次强化'],
  ['draftPickBtn', 'PICK', '选择'],
  ['draftDetailsHint', 'Hold/tap info for full details', '点击详情展开说明'],
  ['draftDetailsBtn', 'Info', '详情'],
  ['openingDropEyebrow', 'OPENING GEM DROP', '开局宝石空投'],
  ['synergyMatch', 'Synergy', '连携'],
  ['deltaUnlockSkill', 'Unlock Skill', '解锁技能'],

  // v9 Pause Overlay Modal
  ['pauseTitle', 'BATTLE PAUSED', '战斗暂停'],
  ['pauseResume', 'Resume Battle', '继续战斗'],
  ['pauseSpeed', 'Battle Speed', '战斗倍速'],
  ['pauseSound', 'Sound & BGM', '音效与音乐'],
  ['pauseExit', 'Return to Lobby', '返回大厅'],
  ['pauseRestart', 'Restart Stage', '重新挑战'],

  // v9 Battle Cues & Banners
  ['levelUpCue', 'LEVEL UP!', '升级！'],
  ['bossIncoming', 'BOSS INCOMING', '首领逼近！'],
  ['bossDown', 'BOSS ELIMINATED!', '首领击破！'],
  ['bossEnraged', 'BOSS ENRAGED!', '首领狂暴！'],
  ['waveCleared', 'WAVE CLEARED!', '波次清空！'],
  ['victoryBanner', 'SECTOR SECURED!', '防线胜利！'],
  ['defeatBanner', 'PERIMETER BREACHED', '城墙失守'],
  ['manualAimBonus', 'CRIT +15%', '暴击 +15%'],
  ['dragAimTutorial', 'Drag to Aim · +15% Crit', '拖动瞄准 · 暴击 +15%'],
  ['waveSegLabel', 'W{cur}/{max}', '第{cur}/{max}波'],

  // v9 Quality Tier Info
  ['graphicsAutoQuality', 'Auto-Quality', '动态画质'],
  ['qualityUltra', 'Ultra', '极致'],
  ['qualityHigh', 'High', '高画质'],
  ['qualityBalanced', 'Balanced', '均衡'],
  ['qualityLite', 'Lite', '流畅'],

  // v9 Desktop Side-Wing & Battle HUD Labels
  ['dswTitle', 'TACTICAL TELEMETRY', '战地战术终端'],
  ['dswCombo', 'Combo / Best', '连击 / 最高'],
  ['dswOverdrive', 'Overdrive', '超载能量'],
  ['dswRunLv', 'Run Lv', '局内等级'],
  ['dswLoadout', 'ACTIVE LOADOUT', '当前构筑'],
  ['dswEmptySkills', 'Level up to unlock active skills', '升级三选一解锁主动技能'],
  ['overdriveShort', 'OVERDRIVE', '超载'],
  ['overdriveFever', 'OVERDRIVE', '超载狂热'],
  ['slotUnlockLv2', 'Lv.2+', '2级解锁'],

  // Action Toast & Error Reason Codes
  ['unknownMission', 'Mission not found.', '未找到该行动任务。'],
  ['missionNotCompleted', 'Complete the mission objective first.', '尚未达成行动目标。'],
  ['already_optimal', 'Best gear & gems are already equipped!', '当前已是最高战力穿戴方案！'],
  ['not_ready', 'Overdrive is still charging — eliminate zombies to fill 100%!', '超载能量尚未充满，继续击杀僵尸充能！'],
  ['already_active', 'Overdrive is already active!', '超载狂热正在生效中！'],
  ['duplicateAffixInSlot', 'This gem is already socketed on the active page.', '该宝石已在当前页镶嵌。'],
  ['commanderLevelCap', 'Part reinforce level cannot exceed Commander Level. Gain EXP in stages!', '部件强化等级不可超过指挥官等级，请先通关升级指挥官！'],
  ['insufficientCoins', 'Not enough Coins.', '金币不足。'],
  ['insufficientBlueprints', 'Not enough Part Blueprints.', '部件图纸不足。'],
  ['insufficientManuals', 'Not enough Skill Manuals.', '技能手册不足。'],
  ['insufficientForgingStones', 'Not enough Forge Stones. Salvage spare parts!', '锻造石不足，请先分解多余部件！'],
  ['insufficientWashSolvent', 'Not enough Wash Solvent.', '洗练试剂不足。'],
  ['insufficientWallMats', 'Not enough Wall Materials.', '城墙材料不足。'],
  ['insufficientKeys', 'Not enough Supply Keys.', '宝箱钥匙不足。'],
  ['insufficientDiamonds', 'Not enough Diamonds.', '钻石不足。'],
  ['insufficientCurrency', 'Not enough Keys or Diamonds.', '钥匙或钻石不足。'],
  ['insufficientGems', 'Need 5 unlocked, unequipped gems of the same category & rarity to synthesize.', '需至少 5 颗同分类、同品质、未锁定且未镶嵌的宝石才可合成。'],
  ['rarityTooLow', 'Only Epic (Purple) or higher gems can be washed.', '仅史诗（紫）及以上品质宝石支持洗练。'],
  ['refitBudget', 'Increase the coin budget or select another priority.', '当前金币预算不够，可提高预算或换一个方向。'],
  ['refitMaterials', 'Short on supplies. Check the next affordable steps.', '当前物资不足，下方显示每项还差多少。'],
  ['refitDone', '{n} upgrades applied for the next battle.', '整备完成，共提升 {n} 级，下局生效。'],
  ['staleTraining', 'Upgrade costs changed. Review the levels again.', '强化条件已变化，请重新预览。'],
  ['trainingDone', 'Upgraded {n} levels.', '已提升 {n} 级。'],
  ['invalidTraining', 'Choose an upgrade first.', '请先选择强化项目。'],
  ['skillLocked', 'Raise your Commander level to unlock this skill.', '请先提升指挥官等级解锁该技能。'],
  ['invalidCount', 'Select a valid quantity.', '请选择有效数量。'],
  ['staleWash', 'Gem or costs changed. Review the new offer.', '宝石或费用已变化，请重新预览。'],
  ['targetWashDone', 'Refitted and locked · {name}', '已替换并上锁 · {name}'],
  ['gemEquipped', 'Remove this gem from every page before refitting.', '定向洗练前，请先从所有宝石页取下这颗宝石。'],
  ['gemLocked', 'Unlock the gem before changing its affix.', '宝石已锁定，解锁后才可替换词条。'],
  ['gemBagFull', 'Make room in your gem bag first.', '请先整理宝石背包。'],
  ['invalidGemTarget', 'Select an available affix and grade.', '请选择有效的词条与品质。'],
  ['gemProtected', 'Reserved for Undo. Restore the previous fit first.', '撤销上次镶嵌需要这颗宝石，请先恢复原配置。'],
  ['washRetained', 'Original affix kept. No extra charge.', '已保留原词条，未再次扣费。'],
  ['gemNotFound', 'Select an existing gem.', '请重新选择背包中的宝石。'],
  ['pendingWash', 'Resolve the current preview first.', '请先处理待确认的洗练结果。'],
  ['noAlternativeAffix', 'No alternative affix available for this category.', '该分类暂无其他可洗练词条。'],
  ['noClearedStage', 'Clear Stage 1 first to unlock Quick Sweep!', '请先通关第 1 关解锁快速巡逻！'],
  ['noSweepsLeft', 'Daily Quick Sweeps exhausted (resets tomorrow).', '今日快速巡逻次数已用完，明日重置。'],
  ['nothingToClaim', 'Patrol is still gathering loot — check back soon!', '巡逻车正在收集战利品，稍后再来领取！'],
  ['alreadyClaimed', 'Reward already claimed.', '该奖励已领取过。'],
  ['insufficientStars', 'Earn more stars in this chapter to unlock this chest.', '本章节累计星数不足，继续三星通关吧！'],
  ['milestoneNotReached', 'Clear the required stage to unlock this milestone.', '尚未通关目标关卡，无法领取。'],
  ['itemLocked', 'Unlock this part first.', '该部件已锁定，请先解锁。'],
  ['itemEquipped', 'Cannot salvage currently installed part.', '已装配的部件无法分解。'],
  ['maxRarity', 'Already at Supreme (max) rarity!', '已达到最高至尊品质！'],
  ['maxLevel', 'Already at maximum level!', '已达到满级！'],
  ['slotMismatch', 'Gem belongs to a different gem category.', '该宝石属于其他宝石分类槽位。'],
  ['noRerolls', 'No rerolls remaining this run.', '本局刷新次数已用完。'],
  ['noSave', 'No active battle to resume.', '当前没有可继续的战斗。'],
  ['invalidSave', 'Invalid save format. Check your JSON backup.', '存档格式无效，请检查粘贴内容。'],
  ['invalid_json', 'Corrupt save: invalid JSON syntax.', '存档损坏：JSON 格式无法解析。'],
  ['invalid_format', 'Unsupported save file format.', '不支持的存档文件格式。'],
  ['invalid_version', 'Incompatible save version.', '存档版本不兼容。'],
  ['invalid_profile', 'Save profile data is corrupted.', '存档角色数据损坏或缺失。'],
  ['invalid_run', 'Saved battle data is invalid.', '存档中的战局数据无效。'],
  ['invalid_bounds', 'Save contains out-of-range values.', '存档数值超出合法范围。'],
  ['invalid_enum', 'Save contains unknown item or state tags.', '存档包含无法识别的状态或道具字段。'],
  ['too_large', 'Save too large. Keep a full local export.', '存档过大，请保留本地完整导出。'],
  ['quota', 'Browser storage is full. Free space and retry.', '浏览器存储空间已满，请清理空间后重试。'],
  ['unreadableProfile', 'The existing local profile could not be read. Your original data is untouched. Back up this session and restore a valid file in Settings.', '本地养成记录无法读取，原始数据已保留。请备份本次进度，再到设置导入有效存档。'],
  ['unreadableRun', 'This local battle could not be read. Your original data is untouched. Keep a backup and import a valid save in Settings.', '本地战局无法读取，原始数据已保留。请先备份，再到设置导入有效存档。'],
  ['storage_unavailable', 'Browser storage is unavailable in this mode.', '当前浏览器模式无法访问本地存储。'],
  ['importEmpty', 'Paste a save backup first.', '请先粘贴存档内容。'],
  ['legacyRunReset', 'Profile upgraded. Start a new battle to continue the campaign.', '档案已升级，请开启新一局战斗。'],
  ['accountTitle', 'Code Login · Multi-Device Test', '口令登录 · 多端测试'],
  ['guestMode', 'Guest Mode', '游客模式'],
  ['vipUnlimited', 'VIP · Unlimited Diamonds', 'VIP · 无限钻石'],
  ['switchAccount', 'Switch / Sync', '切换 / 同步'],
  ['collapseAccount', 'Hide', '收起'],
  ['loginCodePlaceholder', 'Code or sync link', '账号 Code 或同步链接'],
  ['loginBtn', 'Login', '登录'],
  ['logoutGuest', 'Guest', '切回游客'],
  ['copySyncLink', 'Copy Cross-Device Sync Link', '复制多端同步链接'],
  ['syncLinkCopied', 'Sync link ready — open it on another device to restore progress!', '多端同步链接已生成，在另一台设备打开即可同步进度！'],
  ['loggedInVip', 'Logged in as {code} · Unlimited Diamonds active!', '已登录 {code} · 无限钻石已生效！'],
  ['loggedInAs', 'Switched to code {code} (isolated local save).', '已切换至账号 {code}（独立本地存档）。'],
  ['syncRestored', 'Cross-device progress restored for {code}!', '已从多端链接恢复 {code} 的完整存档！'],
  ['loggedOutGuest', 'Switched back to Guest Mode.', '已切回游客模式。'],
  ['invalidCode', 'Enter 2–24 letters/numbers (A–Z, 0–9, _, -) or a valid sync link.', '请输入 2–24 位字母/数字 Code，或粘贴有效同步链接。'],
  ['vipOnly', 'VIP test account required.', '仅限 VIP 测试账号使用。'],
  ['vipToolsTitle', 'VIP Test Shortcuts', '测试快捷工具'],
  ['vipTopUpMats', 'Max All Mats', '补满全材料'],
  ['vipUnlockStages', `Unlock ${TOTAL_STAGES} Stages`, `解锁 ${TOTAL_STAGES} 关`],
  ['vipResetProgress', 'Reset Stage 1', '重置回第 1 关'],
  ['vipMatsToppedUp', 'All coins, keys, manuals, blueprints & stones topped up!', '已补满金币、钥匙、手册、图纸与锻造材料！'],
  ['vipStagesUnlocked', `All ${TOTAL_STAGES} stages & Commander Lv.60 unlocked!`, `已解锁全部 ${TOTAL_STAGES} 关并提升至指挥官 Lv.60！`],
  ['vipProgressReset', 'Reset to Stage 1 fresh test save (Unlimited Diamonds kept).', '已重置回第 1 关初始测试存档（保留无限钻石）。'],
  ['cloudTitle', 'GitHub Gist Cloud Auto-Sync (Free)', 'GitHub Gist 自动云同步（免费私密）'],
  ['cloudHint', 'Auto-syncs PC & Phone saves into your private GitHub Gist.', '绑定后手机与电脑登录同一账号自动云同步，存档保存在你的私密 Gist 中。'],
  ['cloudCreateToken', '1. Create Free GitHub Token (gist only) ↗', '1. 点此生成 GitHub Token（已自动勾选 gist）↗'],
  ['cloudTokenPlaceholder', '2. Paste ghp_... token or pairing link', '2. 粘贴 ghp_... Token 或配对链接'],
  ['cloudConnectBtn', 'Connect Cloud', '连接云同步'],
  ['cloudConnectedAs', 'Cloud Sync · @{user}', '云同步已连 · @{user}'],
  ['cloudConnected', 'Cloud Sync Active', '云同步已开启'],
  ['cloudStatusSyncing', 'Syncing...', '同步中...'],
  ['cloudStatusSynced', 'Synced {time}', '已同步 {time}'],
  ['cloudStatusError', 'Sync Retry Needed', '云同步待重试'],
  ['cloudSyncNow', 'Sync Now', '立即同步'],
  ['cloudPairDevice', 'Copy 1-Tap Device Pairing Link', '复制另一台设备配对链接'],
  ['cloudPairHint', 'Private link for your own second device (token is in #hash and auto-erased on open).', '仅发给自己另一台设备打开即可免输配对（密钥在 # 后，打开自动清除网址）。'],
  ['cloudPairCopied', 'Device pairing link copied! Open it on your phone/PC to auto-connect.', '配对链接已复制！在手机/电脑打开即可自动绑定云同步！'],
  ['cloudDisconnect', 'Disconnect', '断开云同步'],
  ['cloudForcePush', 'Upload Local', '本机覆盖云端'],
  ['cloudForcePull', 'Download Cloud', '云端覆盖本机'],
  ['cloudConnectedMsg', 'GitHub Gist Cloud Sync connected!', 'GitHub Gist 自动云同步已开启！'],
  ['cloudPulledMsg', 'Latest cloud progress synced to this device!', '已从云端拉取最新进度！'],
  ['cloudPushedMsg', 'Progress uploaded to your private GitHub Gist!', '进度已上传至你的私密 GitHub Gist！'],
  ['cloudUpToDateMsg', 'Already up to date with cloud.', '本机与云端已是最新一致。'],
  ['cloudDisconnectedMsg', 'Cloud sync disconnected (local saves kept).', '已断开云同步（本地存档仍保留）。'],
  ['cloudInvalidToken', 'Paste a valid GitHub Token (ghp_...) or pairing link.', '请粘贴有效的 GitHub Token（ghp_...）或配对链接。'],
  ['cloudAuthFailed', 'GitHub Token rejected — make sure "gist" scope is checked.', 'GitHub Token 无效或缺少 gist 权限，请重新生成并勾选 gist。'],
  ['cloudNetworkError', 'Cannot reach GitHub right now (offline or blocked).', '暂时无法连接 GitHub，请检查网络后重试。'],
  ['cloudApiError', 'GitHub Gist sync error. Try again shortly.', 'GitHub Gist 接口返回异常，请稍后重试。'],
  ['cloudNoRemoteSave', 'No cloud save exists yet for this code.', '云端还没有该账号的存档。'],
  ['cloudNotConnected', 'Connect cloud sync first.', '请先连接云同步。'],
  ['cfTab', 'Cloudflare KV (Fast)', 'Cloudflare 云同步'],
  ['gistTab', 'GitHub Gist', 'GitHub Gist'],
  ['cfTitle', 'Cloudflare Workers + KV Auto-Sync', 'Cloudflare Workers + KV 自动云同步'],
  ['cfHint', 'Sign in once with Account + PIN (auto-registers on first use) to auto-sync across phone & PC.', '只需输入账号名 + 4位以上 PIN 码（首次自动注册），手机与电脑即刻全自动云同步！'],
  ['cfEndpointPlaceholder', 'Worker HTTPS URL', 'Worker HTTPS 地址'],
  ['cfCodePlaceholder', 'Account Code', '同步账号名'],
  ['cfPinPlaceholder', 'PIN (4–32 chars)', 'PIN 码（4–32位）'],
  ['cfConnectBtn', 'Sign In & Sync', '登录并开启云同步'],
  ['cfConnectedAs', 'CF Cloud · {user}', 'CF 云同步 · {user}'],
  ['cfConnectedMsg', 'Cloudflare Cloud Sync connected & uploaded!', 'Cloudflare 云同步已连接并上传存档！'],
  ['cfRegisteredMsg', 'New cloud account registered & synced!', '新云端账号已注册并同步成功！'],
  ['cfPushedMsg', 'Progress synced to Cloudflare cloud!', '进度已同步至 Cloudflare 云端！'],
  ['cfConflictPulled', 'Newer cloud progress found — updated this device!', '检测到其他设备有更新进度，已自动拉取最新存档！'],
  ['cfInvalidEndpoint', 'Enter a valid Worker HTTPS URL (e.g. https://xxx.workers.dev).', '请输入有效的 Worker HTTPS 地址（如 https://xxx.workers.dev）。'],
  ['cfInvalidPin', 'PIN / Password must be 4 to 32 characters.', 'PIN 码 / 密码需为 4 到 32 位字符。'],
  ['cfWrongPin', 'Wrong PIN / Password for this account.', '该账号的 PIN 码 / 密码不正确。'],
  ['cfAuthExpired', 'Cloud session expired — please sign in again with PIN.', '云同步凭证已失效，请重新输入 PIN 码登录。'],
  ['cfRateLimited', 'Too many wrong PIN attempts — wait a few minutes and try again.', '密码错误次数过多，请稍后再试。'],
  ['cfTooLarge', 'Save payload exceeds 256 KB cloud limit.', '存档体积超过 256 KB 云端上限。'],
  ['cfStorageMissing', 'Cloudflare Worker missing SYNC_KV / SYNC_DB binding.', 'Cloudflare Worker 尚未绑定 SYNC_KV 或 SYNC_DB 存储。'],
  ['cfNetworkError', 'Cannot reach Cloudflare Worker right now — check URL or network.', '暂时无法连接 Cloudflare Worker，请检查地址或网络。'],
  ['cfPairHint', 'Open this private link on your second device to auto-pair without re-entering PIN.', '发给自己的另一台设备打开即可免密一键配对（凭据在 # 后，打开自动清除）。'],
  ['error', 'Action could not be completed.', '操作未能完成。'],
];

const DICT = {en: Object.create(null), zh: Object.create(null)};
for (const [key, en, zh] of ROWS) {
  DICT.en[key] = en;
  DICT.zh[key] = zh;
}

const PLACEHOLDER = /\{([A-Za-z0-9_.-]+)\}/g;

export function normalizeLanguage(language) {
  return String(language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function defaultLanguage(locale) {
  if (typeof locale === 'string' && locale) return normalizeLanguage(locale);
  const raw = globalThis.navigator?.languages?.[0] || globalThis.navigator?.language || 'zh';
  return normalizeLanguage(raw);
}

function toFiniteNumber(value) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/** Compact number formatter: 1.2万 / 3.5亿 in zh, 12.3K / 3.5M / 1.4B in en. */
export function formatNum(n, lang = 'en') {
  const num = toFiniteNumber(n);
  if (!Number.isFinite(num)) return '—';
  return formatCompactNumber(num, normalizeLanguage(lang));
}

/** Grouped number formatter (auto-compacts >= 1e6 for readability). */
export function formatNumber(value, language = 'en') {
  const num = toFiniteNumber(value);
  if (!Number.isFinite(num)) return '—';
  const lang = normalizeLanguage(language);
  if (Math.abs(num) >= 1e5) return formatCompactNumber(num, lang);
  try {
    return new Intl.NumberFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
      maximumFractionDigits: Math.abs(num) < 10 ? 2 : 1,
    }).format(num);
  } catch {
    return String(Math.round(num * 10) / 10);
  }
}

export function formatDuration(seconds, language = 'en') {
  const lang = normalizeLanguage(language);
  let total = toFiniteNumber(seconds);
  if (!Number.isFinite(total) || total < 0) total = 0;
  total = Math.floor(total);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (v) => String(v).padStart(2, '0');
  if (lang === 'zh') {
    return hours > 0 ? `${hours}小时${pad(minutes)}分${pad(secs)}秒` : `${minutes}分${pad(secs)}秒`;
  }
  return hours > 0 ? `${hours}h ${pad(minutes)}m ${pad(secs)}s` : `${minutes}m ${pad(secs)}s`;
}

export function localize(value, language = 'en') {
  const lang = normalizeLanguage(language);
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? formatNumber(value, lang) : '';
  if (typeof value === 'boolean') return t(lang, value ? 'yes' : 'no');
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'object' && !Array.isArray(value)) {
    if (Object.hasOwn(value, lang) && value[lang] != null && typeof value[lang] !== 'object') {
      return localize(value[lang], lang);
    }
    const alt = lang === 'zh' ? 'en' : 'zh';
    if (Object.hasOwn(value, alt) && value[alt] != null && typeof value[alt] !== 'object') {
      return localize(value[alt], alt);
    }
  }
  return '';
}

function catalogLookup(lang, key) {
  const parts = key.split('.');
  if (parts.length < 2) return null;
  const [ns, id, field = 'name'] = parts;
  if (ns === 'skill' && SKILLS[id]) {
    const sk = SKILLS[id];
    if (field === 'desc' || field === 'description') return localize(sk.description, lang);
    if (field === 'short') return localize(sk.shortName || sk.name, lang);
    return localize(sk.name, lang);
  }
  if (ns === 'card' && DRAFT_CARD_MAP[id]) {
    const c = DRAFT_CARD_MAP[id];
    if (field === 'desc' || field === 'description') return localize(c.description, lang);
    return localize(c.name, lang);
  }
  if (ns === 'enemy' && ENEMIES[id]) {
    const e = ENEMIES[id];
    if (field === 'desc' || field === 'description') return localize(e.description, lang);
    if (field === 'role') return localize(e.role, lang);
    return localize(e.name, lang);
  }
  if (ns === 'chapter') {
    const idx = Number(id) - 1;
    const ch = CHAPTERS[idx];
    if (ch) {
      if (field === 'short') return localize(ch.shortName, lang);
      return localize(ch.name, lang);
    }
  }
  if (ns === 'slot' && GEAR_SLOT_INFO[id]) {
    if (field === 'role') return localize(GEAR_SLOT_INFO[id].role, lang);
    if (field === 'specialty') return localize(GEAR_SLOT_INFO[id].specialtyLabel, lang);
    return localize(GEAR_SLOT_INFO[id].name, lang);
  }
  if (ns === 'bucket' && GEM_BUCKET_INFO[id]) {
    if (field === 'short') return localize(GEM_BUCKET_INFO[id].shortName, lang);
    if (field === 'role') return localize(GEM_BUCKET_INFO[id].role, lang);
    return localize(GEM_BUCKET_INFO[id].name, lang);
  }
  if (ns === 'rarity' && RARITY_INFO[id]) {
    return localize(field === 'gearName' ? RARITY_INFO[id].gearName : RARITY_INFO[id].name, lang);
  }
  if (ns === 'gemAffix' && GEM_AFFIXES[id]) {
    const g = GEM_AFFIXES[id];
    if (field === 'desc' || field === 'description') return localize(g.desc, lang);
    return localize(g.name, lang);
  }
  if (ns === 'wallSkill' && WALL_SKILL_MAP[id]) {
    const w = WALL_SKILL_MAP[id];
    if (field === 'desc' || field === 'description') return localize(w.desc, lang);
    return localize(w.name, lang);
  }
  if (ns === 'crate' && SUPPLY_CRATES[id]) {
    const cr = SUPPLY_CRATES[id];
    if (field === 'desc' || field === 'description') return localize(cr.desc, lang);
    return localize(cr.name, lang);
  }
  if (ns === 'eliteMod' && ELITE_MODIFIERS[id]) {
    const m = ELITE_MODIFIERS[id];
    if (field === 'desc' || field === 'description') return localize(m.desc, lang);
    return localize(m.name, lang);
  }
  if (ns === 'mission' && ROOKIE_MISSION_MAP[id]) {
    const m = ROOKIE_MISSION_MAP[id];
    if (field === 'desc' || field === 'description') return localize(m.desc, lang);
    return localize(m.title, lang);
  }
  return null;
}

function lookup(lang, key) {
  if (Object.hasOwn(DICT[lang], key)) return DICT[lang][key];
  const cat = catalogLookup(lang, key);
  if (cat != null) return cat;
  const alt = lang === 'zh' ? 'en' : 'zh';
  if (Object.hasOwn(DICT[alt], key)) return DICT[alt][key];
  return null;
}

function formatVar(value, lang) {
  if (value == null) return '';
  const kind = typeof value;
  if (kind === 'number') return formatNumber(value, lang);
  if (kind === 'string') return value;
  if (kind === 'boolean') return t(lang, value ? 'yes' : 'no');
  if (kind === 'object' && (Object.hasOwn(value, 'en') || Object.hasOwn(value, 'zh'))) {
    return localize(value, lang);
  }
  return String(value);
}

export function t(language, key, vars = {}) {
  const lang = normalizeLanguage(language);
  const rawKey = typeof key === 'string' ? key.trim() : '';
  if (!rawKey) return '';
  const template = lookup(lang, rawKey);
  const text = template == null ? rawKey : template;
  if (!vars || typeof vars !== 'object') return text;
  return text.replace(PLACEHOLDER, (match, name) => {
    if (!Object.hasOwn(vars, name) || vars[name] == null) return match;
    return formatVar(vars[name], lang);
  });
}

/** Formats a Gem's live affix value cleanly for tooltips & bag cards. */
export function formatGemEffect(affixId, value, lang = 'en') {
  const l = normalizeLanguage(lang);
  const spec = GEM_AFFIXES[affixId];
  if (!spec) return `${affixId} ${value ?? ''}`;
  const name = localize(spec.name, l);
  const numVal = Number(value);
  if (!Number.isFinite(numVal)) return name;
  if (spec.unit === 'volley') {
    const pctMod = Math.round(numVal * 100);
    const modTxt = pctMod === 0 ? '' : (l === 'zh' ? ` (枪伤${pctMod > 0 ? '+' : ''}${pctMod}%)` : ` (Gun ${pctMod > 0 ? '+' : ''}${pctMod}%)`);
    return (l === 'zh' ? `齐射 +1${modTxt}` : `Volley +1${modTxt}`);
  }
  if (spec.unit === 'pierce') {
    const pctMod = Math.round(numVal * 100);
    const modTxt = pctMod === 0 ? '' : (l === 'zh' ? ` (枪伤${pctMod > 0 ? '+' : ''}${pctMod}%)` : ` (Gun ${pctMod > 0 ? '+' : ''}${pctMod}%)`);
    return (l === 'zh' ? `穿透 +1${modTxt}` : `Pierce +1${modTxt}`);
  }
  if(affixId==='instakill') {
    const chance=(Math.round(numVal*1000)/10)+'%';
    return l==='zh'?chance+' 几率秒杀普通敌人':chance+' chance to execute regular foes';
  }
  if (spec.unit === '%') return `${name} +${Math.round(numVal * 1000) / 10}%`;
  if (spec.unit === '%hp') {
    const zh=l==='zh';
    const pct=(Math.round(numVal*1000)/10)+'%';
    if(affixId==='crit_max_hp'||affixId==='hit_max_hp') {
      const crit=affixId==='crit_max_hp';
      const rank=spec.values.indexOf(numVal);
      const cap=spec.capMults?.[rank];
      const limit=cap?(zh?'（上限 '+cap+' 倍攻击）':' (max '+cap+'× ATK)'):'';
      return (zh?(crit?'暴击':'命中')+'追加目标最大生命的 '+pct
        :(crit?'Crits':'Hits')+' deal +'+pct+' of max HP')+limit;
    }
    if(affixId==='thermo_pct_burn')return zh?'温压弹 · '+pct+' 最大生命，灼烧 '+pct+'/秒'
      :'Thermobaric · '+pct+' max HP + '+pct+'/s burn';
    if(affixId==='laser_pct_burn')return zh?'激光命中冻伤目标 · '+pct+' 最大生命/秒'
      :'Laser on frostbite · '+pct+' max HP/s';
    const skill=affixId==='wind_pct_burn'?(zh?'旋风':'Cyclone')
      :affixId==='elec_pct_burn'?(zh?'电磁穿刺':'Electro Pierce'):name;
    return skill+' · '+pct+(zh?' 最大生命/秒':' max HP/s');
  }
  if (spec.unit === '%atk') return `${name} ${Math.round(numVal * 100)}%ATK`;
  if (spec.unit === 's') return `${name} ${numVal}s`;
  if (spec.unit === 'hits') return l === 'zh' ? `免疫前 ${numVal} 次伤害` : `Block ${numVal} Wall Hits`;
  if (spec.unit === 'stacks') return l === 'zh' ? `冻伤叠层 ×${numVal}` : `Frostburn ×${numVal}`;
  if (spec.unit === 'int') return `${name.replace(/X|\+X/g, '')} +${numVal}`;
  return `${name} +${formatNum(numVal, l)}`;
}

/** Formats a gear item's sub-affix concisely. */
export function formatSubAffix(sub, lang = 'en') {
  const l = normalizeLanguage(lang);
  if (!sub) return '';
  const spec = GEAR_SUB_AFFIX_MAP[sub.id];
  const name = spec ? localize(spec.name, l) : (sub.stat || sub.id);
  const val = Number(sub.value) || 0;
  if (spec?.unit === '%') return `${name} +${Math.round(val * 1000) / 10}%`;
  return `${name} +${formatNum(val, l)}`;
}

// Compatibility helpers kept for existing callers
export function resultLabel(language, outcome) {
  const lang = normalizeLanguage(language);
  if (outcome === 'victory') return t(lang, 'victory');
  if (outcome === 'defeat') return t(lang, 'defeat');
  if (outcome === 'abandon') return t(lang, 'abandoned');
  return t(lang, 'noOutcome');
}

export function defeatAdvice(language, difficulty) {
  const lang = normalizeLanguage(language);
  return t(lang, difficulty === 'easy' ? 'defeatNextEasy' : 'defeatNext');
}

export function armoryNextLine(language, offer) {
  const lang = normalizeLanguage(language);
  const name = offer?.name?.[lang] || offer?.name?.en || '';
  if (!name || !offer) return '';
  if (offer.kind === 'equip') return t(lang, 'defeatEquip', {name});
  if (offer.affordable) return t(lang, 'defeatBuy', {name, cost: offer.cost});
  return t(lang, 'defeatShort', {name, cost: offer.cost, short: offer.short});
}

const RESULT_BODIES = Object.freeze({
  victory: 'victoryBody',
  defeat: 'defeatBody',
  abandon: 'abandonBody',
});

export function resultStory(language, outcome, currency) {
  const lang = normalizeLanguage(language);
  const body = t(lang, RESULT_BODIES[outcome] || 'noOutcome');
  if (!Number.isFinite(currency)) return `${body} ${t(lang, 'settlementPending')}`;
  const paid = t(lang, 'earnedAmount', {amount: currency});
  if (outcome === 'abandon' && currency <= 0) return `${body} ${t(lang, 'freshAbandon')} ${paid}`;
  return `${body} ${paid}`;
}
