// ================= 遊戲狀態與核心規則 (v0.4) =================
let game = {};
let uidCounter = 1;

function createEmptyTurnEffects() {
  return {
    marketGoldDelta: 0,
    marketOnlyType: null, // e.g. 'action'
    buildingsDisabled: false,
    freeRefreshes: 0,
    bonusGold: 0,
    bonusFood: 0,
    bonusStr: 0
  };
}

function createCardInstance(defId) {
  const def = CARD_DEFS[defId];
  return { ...def, uid: uidCounter++, hp: def.maxHp || 0 };
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function spawnEnemy(enemyId, stageLabel) {
  const def = ENEMY_DEFS[enemyId];
  if (!def) return null;
  const inst = {
    ...def,
    uid: uidCounter++,
    hp: def.maxHp,
    atk: def.atk,
    armorLeft: def.armor || 0,
    tempAtkDebuff: 0,
    stageLabel: stageLabel || `Stage ${def.stage}`
  };
  game.enemies.push(inst);
  return inst;
}

function buildWorldDeck() {
  const pickRandom = (arr, count) => shuffle([...arr]).slice(0, count);

  const stage1Events = pickRandom(EVENT_POOLS[1], 3).map(e => ({ ...e, stageLabel: 'Stage 1' }));
  const stage1Enemies = ['goblin', 'goblin', 'sapper'].map(id => ({ ...ENEMY_DEFS[id], stageLabel: 'Stage 1' }));
  const stage1 = shuffle([...stage1Enemies, ...stage1Events]);

  const stage2Events = pickRandom(EVENT_POOLS[2], 2).map(e => ({ ...e, stageLabel: 'Stage 2' }));
  const stage2Enemies = ['orc', 'siege', 'plague_mage', 'wraith'].map(id => ({ ...ENEMY_DEFS[id], stageLabel: 'Stage 2' }));
  const stage2 = shuffle([...stage2Enemies, ...stage2Events]);

  const stage3Events = pickRandom(EVENT_POOLS[3], 2).map(e => ({ ...e, stageLabel: 'Stage 3' }));
  const stage3OtherEnemies = ['orc', 'siege', 'wraith'].map(id => ({ ...ENEMY_DEFS[id], stageLabel: 'Stage 3' }));
  const dragonCard = { ...ENEMY_DEFS.dragon, stageLabel: 'Stage 3' };
  const stage3Rest = shuffle([...stage3OtherEnemies, ...stage3Events]);
  // pop() 從尾端取，所以把深淵魔龍固定放在 Stage 3 最先翻出的位置（陣列尾端）
  const stage3 = [...stage3Rest, dragonCard];

  // pop() 從尾端取，所以把 Stage 1 放最後
  return [...stage3, ...stage2, ...stage1];
}

function initGame() {
  uidCounter = 1;
  // 起始牌組維持 10 張：5 稅收 + 3 農夫 + 2 拓荒民團
  const starter = [
    ...Array(5).fill('tax'),
    ...Array(3).fill('farmer'),
    ...Array(2).fill('settler')
  ].map(createCardInstance);

  const dynamicPoolIds = [
    // 軍事／防禦流
    'mobilize', 'ellen', 'royal_knights', 'crusade', 'palisade', 'tower', 'barracks',
    // 經濟／生產／民生／升堡／削牌
    'farm', 'market_b', 'town', 'recruit', 'caravan', 'royal_audit', 'architect',
    // 控制／削牌／法術流
    'fireball', 'frost_nova', 'merlin', 'ritual_pyre', 'arcane_sanctum', 'blueprint',
    // 時局
    'harvest'
  ];
  const marketDeck = shuffle(dynamicPoolIds.flatMap(id => [createCardInstance(id), createCardInstance(id)]));
  const dynamicRow = marketDeck.splice(0, 5);

  const worldDeck = buildWorldDeck();

  game = {
    turn: 1,
    hp: 28,
    maxHp: 28,
    castleLevel: 1,
    pop: 200,
    gold: 0,
    food: 0,
    str: 0,
    relics: [],
    upgradeGoldDiscount: 0,
    aegisUsedThisTurn: false,
    deck: shuffle(starter),
    hand: [],
    discard: [],
    trash: [],
    buildings: [],
    enemies: [],
    fixedMarket: ['guard', 'merchant', 'bailiff'],
    marketDeck,
    marketDiscard: [],
    dynamicRow,
    worldDeck,
    turnEffects: createEmptyTurnEffects(),
    nextTurnEffects: createEmptyTurnEffects(),
    marketRefreshCount: 0,
    pendingFamine: 0,
    magicBonus: 0,
    sanctumTriggeredThisTurn: false,
    dragonAliveTurns: 0,
    gameOver: false,
    stats: {
      cardsBought: {},
      sinksBought: {},
      upgradesDone: 0,
      enemiesKilled: 0,
      dragonsKilled: 0,
      damageToCastle: 0,
      damageToTaunt: 0,
      damageToNonTaunt: 0,
      buildingsDestroyed: 0,
      marketRefreshes: 0,
      foodConverted: 0,
      foodWastedAtTurnEnd: 0,
      popSpentOnLevy: 0
    }
  };

  if (typeof document !== 'undefined') {
    const logEl = document.getElementById('ui-log');
    if (logEl) logEl.innerHTML = '';
  }
  if (typeof closeModal === 'function') closeModal();
  log('=== 遊戲開始 (v0.4)！金幣與人口跨回合保留；糧食僅透過卡牌轉為人口。翻空世界牌庫並撐過第 10 回合即獲勝 ===', 'log-good');
  startPlayerTurn();
}

// ================= 核心資源與規則輔助 =================
function hasRelic(relicId) {
  return Boolean(game.relics && game.relics.includes(relicId));
}

function getCastleInfo(level = game.castleLevel) {
  return CASTLE_LEVELS[level] || CASTLE_LEVELS[1];
}

function getPopCap() {
  const baseCap = getCastleInfo().popCap;
  const housingCap = (game.buildings || []).reduce((s, b) => s + (b.bonusPopCap || 0), 0);
  return baseCap + housingCap;
}

function getEffectivePop() {
  return game.pop;
}

function getMaxSlots() {
  return getCastleInfo().slots;
}

function getEcoBonus() {
  const p = game.pop;
  if (hasRelic('relic_crown') && p >= 700) return 4;
  if (p >= 500) return 3;
  if (p >= 300) return 2;
  if (p >= 100) return 1;
  return 0;
}

function getEffectivePopCost(def) {
  const base = def && def.costPop ? def.costPop : 0;
  if (base <= 0) return 0;
  return hasRelic('relic_horn') ? Math.max(25, base - 25) : base;
}

function gainPop(amount, sourceName = '') {
  if (!amount || amount <= 0) return 0;
  const cap = getPopCap();
  const before = game.pop;
  const next = Math.min(cap, before + amount);
  const actual = next - before;
  game.pop = next;
  if (actual > 0) {
    const overflow = amount - actual;
    log(`${sourceName ? `${sourceName}：` : ''}人口 +${actual}（目前 ${game.pop}/${cap}${overflow > 0 ? `，溢出 ${overflow}` : ''}）`, 'log-good');
  } else {
    log(`${sourceName ? `${sourceName}：` : ''}人口已達上限（${cap}），無法再增加。`, 'log-warn');
  }
  return actual;
}

function clampPopToCap(reason = '人口上限縮減') {
  const cap = getPopCap();
  if (game.pop > cap) {
    const lost = game.pop - cap;
    game.pop = cap;
    log(`${reason}：住所不足，散去 ${lost} 人口（目前 ${game.pop}/${cap}）。`, 'log-warn');
  }
}

function playFoodToPopCard(opts) {
  const { sourceName, basePop, maxFood, perFood, after } = opts;
  const finish = (consumed) => {
    if (consumed > 0) {
      game.food -= consumed;
      game.stats.foodConverted += consumed;
      gainPop(consumed * perFood, `${sourceName}（耗 ${consumed} 糧）`);
    }
    if (typeof after === 'function') after();
    if (typeof render === 'function') render();
  };

  if (basePop > 0) gainPop(basePop, sourceName);

  const avail = game.food;
  const maxConsume = Math.min(avail, maxFood);
  if (maxConsume <= 0) {
    if (typeof after === 'function') after();
    return;
  }

  const famineNeed = game.pendingFamine || 0;
  const safeMax = Math.max(0, avail - famineNeed);
  const needConfirm = famineNeed > 0 && (avail - maxConsume < famineNeed);

  if (needConfirm && typeof openFoodChoiceModal === 'function') {
    const reserveConsume = Math.min(safeMax, maxFood);
    openFoodChoiceModal({
      sourceName,
      famineNeed,
      reserveConsume,
      fullConsume: maxConsume,
      perFood,
      onChoose(chosen) {
        finish(chosen);
      }
    });
    return;
  }

  // 無介面環境（如 Node 模擬）有飢荒時優先保留防飢荒糧食
  const autoConsume = (needConfirm ? Math.min(safeMax, maxFood) : maxConsume);
  finish(autoConsume);
}

// ================= 城堡升級與金幣高價消耗口 =================
function getCastleUpgradeInfo(usePopDiscount = false) {
  const cur = game.castleLevel || 1;
  const nextLevel = cur + 1;
  const nextInfo = CASTLE_LEVELS[nextLevel];
  if (!nextInfo) {
    return { canUpgrade: false, maxed: true, reason: '已達最高等級（王都 Lv.3）' };
  }
  const discount = game.upgradeGoldDiscount || 0;
  const popCost = usePopDiscount ? (nextInfo.popDiscountPop || 100) : 0;
  const popDiscountGold = usePopDiscount ? (nextInfo.popDiscountGold || 5) : 0;
  const goldCost = Math.max(0, nextInfo.upgradeGold - popDiscountGold - discount);

  const lack = [];
  if (game.gold < goldCost) lack.push(`${goldCost - game.gold} 金幣`);
  if (game.pop < popCost) lack.push(`${popCost - game.pop} 人口`);
  return {
    canUpgrade: !game.gameOver && lack.length === 0,
    maxed: false,
    nextLevel,
    goldCost,
    popCost,
    discount,
    info: nextInfo,
    reason: lack.length ? `缺 ${lack.join('、')}` : ''
  };
}

function upgradeCastle(usePopDiscount = false) {
  if (game.gameOver) return false;
  const chk = getCastleUpgradeInfo(usePopDiscount);
  if (!chk.canUpgrade) return false;

  game.gold -= chk.goldCost;
  if (chk.popCost > 0) game.pop -= chk.popCost;
  game.castleLevel = chk.nextLevel;
  game.upgradeGoldDiscount = 0;
  game.maxHp += chk.info.hpBonus;
  game.hp = Math.min(game.maxHp, game.hp + chk.info.hpBonus);
  game.stats.upgradesDone += 1;

  log(`城堡升級為【${chk.info.name} Lv.${chk.nextLevel}】！${chk.info.rewardDesc}。`, 'log-good');
  if (typeof render === 'function') render();
  return true;
}

function canBuyGoldSink(sinkId) {
  const sink = GOLD_SINKS.find(s => s.id === sinkId);
  if (!sink || game.gameOver) return { ok: false, reason: '無法購買' };
  if (!sink.repeatable && hasRelic(sink.id)) return { ok: false, reason: '已擁有' };
  if (game.gold < sink.costGold) return { ok: false, reason: `缺 ${sink.costGold - game.gold} 金幣` };
  if (sink.id === 'merc_raiders' && game.enemies.length === 0) return { ok: false, reason: '場上無敵人' };
  if (sink.id === 'merc_slayers' && game.enemies.length === 0) return { ok: false, reason: '場上無敵人' };
  return { ok: true, reason: '', sink };
}

function buyGoldSink(sinkId) {
  const chk = canBuyGoldSink(sinkId);
  if (!chk.ok) return false;
  const sink = chk.sink;
  game.gold -= sink.costGold;
  game.stats.sinksBought[sink.id] = (game.stats.sinksBought[sink.id] || 0) + 1;

  if (sink.id === 'merc_raiders') {
    log(`雇傭【${sink.name}】！對所有敵人造成 5 點無視護甲傷害！`, 'log-good');
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      damageEnemy(i, 5, { ignoreArmor: true, sourceName: sink.name });
    }
  } else if (sink.id === 'merc_slayers') {
    // 優先攻擊深淵魔龍，其次攻擊目前 HP 最高者
    let targetIdx = game.enemies.findIndex(e => e.isDragon);
    if (targetIdx === -1) {
      targetIdx = 0;
      for (let i = 1; i < game.enemies.length; i++) {
        if (game.enemies[i].hp > game.enemies[targetIdx].hp) targetIdx = i;
      }
    }
    const targetName = game.enemies[targetIdx] ? game.enemies[targetIdx].name : '敵人';
    log(`雇傭【${sink.name}】鎖定【${targetName}】造成 12 點無視護甲傷害，並回復城堡 5 HP！`, 'log-good');
    game.hp = Math.min(game.maxHp, game.hp + 5);
    damageEnemy(targetIdx, 12, { ignoreArmor: true, sourceName: sink.name });
  } else {
    game.relics.push(sink.id);
    log(`獲得遺物【${sink.name}】：${sink.desc}`, 'log-good');
  }

  if (typeof render === 'function') render();
  return true;
}

// ================= 市場規則（純金幣，糧食不進市場） =================
function getEffectiveMarketCost(def) {
  const fx = game.turnEffects || createEmptyTurnEffects();
  const baseGold = def.costGold || 0;
  const gold = baseGold > 0 || fx.marketGoldDelta > 0
    ? Math.max(0, baseGold + fx.marketGoldDelta)
    : 0;
  return { gold };
}

function canBuyMarketCard(def) {
  if (!def || game.gameOver) return { ok: false, reason: '無法購買' };
  const fx = game.turnEffects || createEmptyTurnEffects();
  if (fx.marketOnlyType && def.type !== fx.marketOnlyType) {
    return { ok: false, reason: '本回合限購行動卡' };
  }
  const cost = getEffectiveMarketCost(def);
  if (game.gold < cost.gold) {
    return { ok: false, reason: `缺 ${cost.gold - game.gold} 金幣`, cost };
  }
  return { ok: true, reason: '', cost };
}

function getMarketRefreshCost() {
  if (game.turnEffects && game.turnEffects.freeRefreshes > 0) return 0;
  return 1 + (game.marketRefreshCount || 0);
}

function drawMarketReplacement() {
  if (game.marketDeck.length === 0 && game.marketDiscard.length > 0) {
    game.marketDeck = shuffle(game.marketDiscard.splice(0));
    log('市場棄牌堆已重新洗回市場牌庫。');
  }
  return game.marketDeck.length > 0 ? game.marketDeck.pop() : null;
}

function refreshMarketSlot(index) {
  if (game.gameOver) return false;
  if (index < 0 || index >= game.dynamicRow.length) return false;
  const current = game.dynamicRow[index];
  if (!current) return false;

  const cost = getMarketRefreshCost();
  if (cost === 0) {
    game.turnEffects.freeRefreshes -= 1;
  } else {
    if (game.gold < cost) return false;
    game.gold -= cost;
    game.marketRefreshCount += 1;
  }

  // 先補新牌再棄除原卡，避免市場牌庫為空時原封不動洗回抽到同一張
  const replacement = drawMarketReplacement();
  game.marketDiscard.push(current);
  game.dynamicRow[index] = replacement;
  game.stats.marketRefreshes += 1;

  const nextName = game.dynamicRow[index] ? game.dynamicRow[index].name : '空位';
  log(`刷新市場（花費 ${cost === 0 ? '免費' : `${cost} 金幣`}）：棄除【${current.name}】，補上【${nextName}】。`);
  if (typeof render === 'function') render();
  return true;
}

// ================= 回合流程 =================
function startPlayerTurn() {
  if (game.gameOver) return;

  // 套用上一回合世界事件留下的節奏效果
  game.turnEffects = game.nextTurnEffects || createEmptyTurnEffects();
  game.nextTurnEffects = createEmptyTurnEffects();
  game.marketRefreshCount = 0;
  game.magicBonus = 0;
  game.sanctumTriggeredThisTurn = false;
  game.pendingFamine = 0;
  game.upgradeGoldDiscount = 0;
  game.aegisUsedThisTurn = false;

  // 金幣與人口跨回合保留！糧食與武力每回合歸零重置
  game.gold += (game.turnEffects.bonusGold || 0);
  game.food = (game.turnEffects.bonusFood || 0) + (getCastleInfo().startFood || 0);
  game.str = game.turnEffects.bonusStr || 0;

  if (getCastleInfo().startFood > 0) {
    log(`王都糧政：每回合開始額外 +${getCastleInfo().startFood} 糧食。`, 'log-good');
  }
  if (hasRelic('relic_crown')) {
    game.gold += 1;
    log('黃金冠冕：回合開始額外 +1 金幣。', 'log-good');
  }
  if (hasRelic('relic_aegis') && game.buildings.length > 0) {
    game.buildings.forEach(b => { b.hp = Math.min(b.maxHp, b.hp + 1); });
    log('不朽盾徽：所有建築回復 1 耐久。', 'log-good');
  }

  // 清除敵人上一回合的暫時減攻，並重置【虛體】護盾
  game.enemies.forEach(e => {
    e.tempAtkDebuff = 0;
    e.armorLeft = e.armor || 0;
  });

  // 一、建築結算時機：玩家出牌與購買前先結算所有已建造建築
  if (game.turnEffects.buildingsDisabled) {
    log('【節奏效果】本回合所有建築暫停產出！', 'log-world');
  } else {
    game.buildings.forEach(b => {
      if (b.onTurnStart) b.onTurnStart(game, { building: b, onBuild: false });
    });
  }

  drawCards(5);

  // 強制結算手牌中的時局牌（乾旱改為回合結束時結算）
  resolveSituationsInHand();
  checkGameEnd();
  if (typeof render === 'function') render();
}

function resolveSituationsInHand() {
  let idx = game.hand.findIndex(c => c.type === 'situation');
  while (idx !== -1) {
    const card = game.hand.splice(idx, 1)[0];
    card.play(game);
    game.discard.push(card);
    idx = game.hand.findIndex(c => c.type === 'situation');
  }
}

function drawCards(n) {
  for (let i = 0; i < n; i++) {
    if (game.deck.length === 0) {
      if (game.discard.length === 0) break;
      game.deck = shuffle(game.discard.splice(0));
      log('棄牌堆重新洗入牌庫。');
    }
    game.hand.push(game.deck.pop());
  }
}

function onTrashCardEffect() {
  game.magicBonus = (game.magicBonus || 0) + 2;
  game.gold += 1;
  drawCards(1);
  resolveSituationsInHand();
  log('梅林削牌連動：本回合魔法傷害 +2、+1 金幣，並抽 1 張牌！', 'log-good');
}

function playHandCard(uid) {
  if (game.gameOver) return false;
  const idx = game.hand.findIndex(c => c.uid === uid);
  if (idx === -1) return false;
  const card = game.hand[idx];

  if (card.type === 'building') {
    if (game.buildings.length >= getMaxSlots()) {
      if (typeof alert === 'function') alert('建築格已滿！請先升級城堡開啟新建築格。');
      return false;
    }
    game.hand.splice(idx, 1);
    game.buildings.push(card);
    log(`建造建築：${card.name}`);
    if (card.onTurnStart && !(game.turnEffects && game.turnEffects.buildingsDisabled)) {
      card.onTurnStart(game, { building: card, onBuild: true });
    }
  } else if (card.type === 'action') {
    const popCost = getEffectivePopCost(card);
    if (popCost > 0 && game.pop < popCost) {
      log(`人口不足！打出【${card.name}】需徵兵 ${popCost} 人口（目前 ${game.pop}）。`, 'log-warn');
      if (typeof render === 'function') render();
      return false;
    }

    game.hand.splice(idx, 1);
    game.discard.push(card);

    if (popCost > 0) {
      game.pop -= popCost;
      game.stats.popSpentOnLevy += popCost;
      log(`打出行動：${card.name}（徵兵消耗 ${popCost} 人口，剩餘 ${game.pop}）`);
      if (hasRelic('relic_horn')) {
        game.str += 2;
        log('戰爭號角連動：額外 +2 武力！', 'log-good');
      }
    } else {
      log(`打出行動：${card.name}`);
    }

    // 軍械工坊連動：打出近戰／軍事牌 +1 武力
    if (card.tags && (card.tags.includes('近戰') || card.tags.includes('軍事'))) {
      const barracksCount = game.buildings.filter(b => b.id === 'barracks').length;
      if (barracksCount > 0 && !(game.turnEffects && game.turnEffects.buildingsDisabled)) {
        game.str += barracksCount;
        log(`軍械工坊連動：+${barracksCount} 武力！`, 'log-good');
      }
    }

    // 奧術聖所連動：本回合首次打出魔法牌，城堡 +1 HP 並 +1 金幣
    if (card.tags && card.tags.includes('魔法') && !game.sanctumTriggeredThisTurn) {
      const hasSanctum = game.buildings.some(b => b.id === 'arcane_sanctum');
      if (hasSanctum && !(game.turnEffects && game.turnEffects.buildingsDisabled)) {
        game.sanctumTriggeredThisTurn = true;
        game.hp = Math.min(game.maxHp, game.hp + 1);
        game.gold += 1;
        log('奧術聖所連動：城堡回復 1 HP，+1 金幣！', 'log-good');
      }
    }

    card.play(game, card);
    resolveSituationsInHand();
  }
  if (typeof render === 'function') render();
  return true;
}

function buyCard(source, index) {
  if (game.gameOver) return false;
  const def = source === 'fixed'
    ? CARD_DEFS[game.fixedMarket[index]]
    : game.dynamicRow[index];
  if (!def) return false;
  const check = canBuyMarketCard(def);
  if (!check.ok) return false;

  game.gold -= check.cost.gold;
  game.discard.push(createCardInstance(def.id));
  game.stats.cardsBought[def.id] = (game.stats.cardsBought[def.id] || 0) + 1;
  log(`購買【${def.name}】進入棄牌堆。`, 'log-good');

  if (source === 'dynamic') {
    game.dynamicRow[index] = drawMarketReplacement();
  }
  if (typeof render === 'function') render();
  return true;
}

function damageEnemy(enemyIdx, dmg, opts = {}) {
  const enemy = game.enemies[enemyIdx];
  if (!enemy) return false;
  let actual = dmg;
  if (!opts.ignoreArmor && enemy.armorLeft > 0) {
    const blocked = Math.min(enemy.armorLeft, dmg);
    enemy.armorLeft -= blocked;
    actual = dmg - blocked;
    if (blocked > 0) {
      log(`【${enemy.name}】虛體護盾抵消 ${blocked} 點武力傷害（實際 ${actual} 傷害；本回合護盾剩餘 ${enemy.armorLeft}）。`, 'log-warn');
    }
  }
  enemy.hp -= actual;
  if (typeof triggerEnemyHitFx === 'function') {
    triggerEnemyHitFx(enemy.uid, actual, enemy.hp <= 0, enemy);
  }
  if (actual > 0) {
    log(`${opts.sourceName ? `${opts.sourceName} ` : ''}對【${enemy.name}】造成 ${actual} 點傷害（剩餘 HP: ${Math.max(0, enemy.hp)}）。`);
  }
  if (enemy.hp <= 0) {
    game.enemies.splice(enemyIdx, 1);
    game.stats.enemiesKilled += 1;
    if (enemy.isDragon) game.stats.dragonsKilled += 1;
    const rewards = [];
    if (enemy.rewardGold) { game.gold += enemy.rewardGold; rewards.push(`+${enemy.rewardGold} 金幣`); }
    if (enemy.rewardFood) { game.food += enemy.rewardFood; rewards.push(`+${enemy.rewardFood} 糧食`); }
    if (enemy.rewardHp) { game.hp = Math.min(game.maxHp, game.hp + enemy.rewardHp); rewards.push(`城堡 +${enemy.rewardHp} HP`); }
    log(`擊敗了【${enemy.name}】！${rewards.length ? ` 獎勵：${rewards.join('、')}` : ''}`, 'log-good');
    if (typeof render === 'function') render();
    return true;
  }
  if (typeof render === 'function') render();
  return false;
}

function attackEnemyWithStr(enemyIdx, amount) {
  if (game.gameOver || game.str < amount) return;
  game.str -= amount;
  damageEnemy(enemyIdx, amount, { sourceName: '武力' });
}

function settlePendingFamine() {
  while (game.pendingFamine > 0) {
    game.pendingFamine -= 1;
    if (game.food >= 1) {
      game.food -= 1;
      log('【時局】乾旱／飢荒結算：消耗 1 糧食度過危機。', 'log-warn');
    } else {
      game.hp -= 2;
      game.stats.damageToCastle += 2;
      log('【時局】乾旱／飢荒結算：糧食不足！城堡受到 2 點傷害！', 'log-world');
    }
  }
}

function endPlayerTurn() {
  if (game.gameOver) return;

  // 先結算手牌中任何尚未結算的時局卡（避免透過抽牌時機逃掉乾旱）
  resolveSituationsInHand();

  // 回合結束時結算乾旱／飢荒（玩家本回合出牌產糧一定救得了）
  settlePendingFamine();
  if (checkGameEnd()) {
    if (typeof render === 'function') render();
    return;
  }

  // 棄掉剩餘手牌；糧食與武力歸零，金幣與人口跨回合保留！
  while (game.hand.length > 0) {
    game.discard.push(game.hand.pop());
  }
  if (game.food > 0) {
    game.stats.foodWastedAtTurnEnd += game.food;
    log(`回合結束：剩餘 ${game.food} 糧食未轉化，已過期歸零。`);
  }
  game.food = 0;
  game.str = 0;

  runWorldTurn();
}

function chooseEnemyTarget(enemy) {
  // 1. 嘲諷建築永遠優先攔截（含攻城／拆建築敵人）
  const tauntBuilding = game.buildings.find(b => b.taunt && b.hp > 0);
  if (tauntBuilding) return { type: 'building', building: tauntBuilding, isTaunt: true };

  // 2. 無嘲諷時，拆建築敵人必定攻擊非嘲諷建築；一般敵人有 25% 機率改打建築
  const nonTaunt = game.buildings.filter(b => !b.taunt && b.hp > 0);
  if (nonTaunt.length > 0) {
    if (enemy.targetPref === 'building') {
      const idx = Math.floor(Math.random() * nonTaunt.length);
      return { type: 'building', building: nonTaunt[idx], isTaunt: false };
    }
    const chance = enemy.targetChanceBuilding || 0;
    if (chance > 0 && Math.random() < chance) {
      const idx = Math.floor(Math.random() * nonTaunt.length);
      return { type: 'building', building: nonTaunt[idx], isTaunt: false };
    }
  }

  return { type: 'castle' };
}

function buildWorldAttackEvents() {
  const events = [];
  const enemiesSnapshot = [...game.enemies];
  for (const enemy of enemiesSnapshot) {
    if (game.hp <= 0) break;
    const effAtk = Math.max(0, enemy.atk - (enemy.tempAtkDebuff || 0));
    const target = chooseEnemyTarget(enemy);
    events.push({ enemy, effAtk, target });
  }
  return events;
}

function applySingleEnemyAttack(enemy, effAtk, target) {
  if (game.hp <= 0) return;

  if (effAtk > 0) {
    if (target.type === 'building' && target.building && target.building.hp > 0) {
      const b = target.building;
      const dmg = effAtk + (enemy.buildingBonusDmg || 0);
      b.hp -= dmg;
      if (target.isTaunt) game.stats.damageToTaunt += dmg;
      else game.stats.damageToNonTaunt += dmg;
      log(`【${enemy.name}】攻擊${target.isTaunt ? '嘲諷' : ''}建築【${b.name}】造成 ${dmg} 傷害！`, 'log-world');
      if (typeof triggerBuildingHitFx === 'function') {
        triggerBuildingHitFx(enemy.uid, b.uid, dmg, b.hp <= 0, b.name);
      }
      if (b.hp <= 0) {
        game.stats.buildingsDestroyed += 1;
        log(`【${b.name}】被摧毀了（產出停止）！`, 'log-world');
        cleanupDestroyedBuildings();
      }
    } else {
      let dmg = effAtk;
      if (hasRelic('relic_aegis') && !game.aegisUsedThisTurn) {
        game.aegisUsedThisTurn = true;
        dmg = Math.max(0, dmg - 1);
        log('不朽盾徽抵消了 1 點城堡受擊傷害！', 'log-good');
      }
      game.hp -= dmg;
      game.stats.damageToCastle += dmg;
      log(`【${enemy.name}】直接攻擊城堡造成 ${dmg} 傷害！`, 'log-world');
      if (typeof triggerCastleHitFx === 'function') {
        triggerCastleHitFx(enemy.uid, dmg);
      }
      if (enemy.popDamageOnCastle && dmg > 0) {
        const before = game.pop;
        game.pop = Math.max(0, game.pop - enemy.popDamageOnCastle);
        if (game.pop < before) {
          log(`【${enemy.name}】散播瘟疫，人口 -${before - game.pop}（剩餘 ${game.pop}）！`, 'log-world');
        }
      }
    }
  } else {
    log(`【${enemy.name}】被冰霜牽制，本回合無法造成傷害。`, 'log-good');
  }

  // 魔龍壓力：每回合存活時攻擊 +1，並對城堡造成 1 點穿透灼燒（無視嘲諷）
  if (enemy.isDragon && game.hp > 0) {
    game.dragonAliveTurns += 1;
    const burn = enemy.dragonBreathDmg || 1;
    game.hp -= burn;
    game.stats.damageToCastle += burn;
    enemy.atk += 1;
    if (typeof triggerCastleHitFx === 'function') {
      triggerCastleHitFx(enemy.uid, burn, true);
    }
    log(`【${enemy.name}】龍威灼燒：穿透防線造成城堡 ${burn} 傷害，攻擊成長為 ${enemy.atk}！`, 'log-world');
  }
}

function finishWorldTurnAfterAttacks() {
  // 1. 敵人攻擊結束後，若世界牌庫已空且城堡仍存活 → 正式獲勝！
  if (checkGameEnd(true)) {
    if (typeof render === 'function') render();
    return;
  }

  // 2. 翻開 2 張世界牌庫（若中途城堡血量歸零則立即停止）
  for (let i = 0; i < 2; i++) {
    if (game.hp <= 0 || game.worldDeck.length === 0) break;
    const wCard = game.worldDeck.pop();
    if (wCard.type === 'enemy') {
      spawnEnemy(wCard.id, wCard.stageLabel);
      log(`世界牌庫翻出敵人：【${wCard.name}】（${wCard.desc}），下回合開始攻擊！`, 'log-world');
    } else {
      wCard.resolve(game);
    }
    if (game.hp <= 0) break;
  }

  // 翻完若城堡歸零則敗北；若牌庫翻空但尚有最後一回合敵人攻擊，繼續進入最終回合
  if (checkGameEnd(false)) {
    if (typeof render === 'function') render();
    return;
  }
  if (game.worldDeck.length === 0) {
    log('世界牌庫已翻空！撐過最後一次敵人攻擊即可獲勝！', 'log-world');
  }

  game.turn += 1;
  startPlayerTurn();
}

function runWorldTurn() {
  log('--- 世界回合開始 ---', 'log-world');

  // 若有 UI 動畫播放器，依序表演攻擊動畫（可點擊跳過）
  if (typeof playWorldTurnAnimations === 'function') {
    playWorldTurnAnimations(() => finishWorldTurnAfterAttacks());
    return;
  }

  // 無 UI 環境（如 Node 模擬）直接同步結算
  const enemiesSnapshot = [...game.enemies];
  for (const enemy of enemiesSnapshot) {
    if (game.hp <= 0) break;
    const effAtk = Math.max(0, enemy.atk - (enemy.tempAtkDebuff || 0));
    const target = chooseEnemyTarget(enemy);
    applySingleEnemyAttack(enemy, effAtk, target);
  }
  finishWorldTurnAfterAttacks();
}

function cleanupDestroyedBuildings() {
  game.buildings = game.buildings.filter(b => b.hp > 0);
  clampPopToCap('住所被毀');
}

function checkGameEnd(allowWinOnEmpty = false) {
  if (game.hp <= 0) {
    game.hp = 0;
    game.gameOver = true;
    if (typeof openResultModal === 'function') openResultModal(false);
    return true;
  }
  if (allowWinOnEmpty && game.worldDeck.length === 0) {
    game.gameOver = true;
    if (typeof openResultModal === 'function') openResultModal(true);
    return true;
  }
  return false;
}
