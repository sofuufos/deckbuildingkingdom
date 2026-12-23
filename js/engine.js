// ================= 遊戲狀態與核心規則 (v0.2) =================
let game = {};
let uidCounter = 1;

function createEmptyTurnEffects() {
  return {
    marketGoldDelta: 0,
    marketFoodDelta: 0,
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
  // 起始牌組不含任何武力來源（5 稅收 + 5 農夫）
  const starter = [
    ...Array(5).fill('tax'),
    ...Array(5).fill('farmer')
  ].map(createCardInstance);

  const dynamicPoolIds = [
    // 軍事流
    'mobilize', 'ellen', 'palisade', 'tower', 'barracks',
    // 經濟流
    'farm', 'market_b', 'town', 'recruit', 'caravan',
    // 控制／削牌／法術流
    'fireball', 'frost_nova', 'merlin', 'arcane_sanctum', 'blueprint',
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
    basePop: 200,
    gold: 0,
    food: 0,
    str: 0,
    deck: shuffle(starter),
    hand: [],
    discard: [],
    trash: [],
    buildings: [],
    enemies: [],
    fixedMarket: ['guard', 'merchant'],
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
      enemiesKilled: 0,
      dragonsKilled: 0,
      damageToCastle: 0,
      damageToTaunt: 0,
      damageToNonTaunt: 0,
      buildingsDestroyed: 0,
      marketRefreshes: 0
    }
  };

  if (typeof document !== 'undefined') {
    const logEl = document.getElementById('ui-log');
    if (logEl) logEl.innerHTML = '';
  }
  if (typeof closeModal === 'function') closeModal();
  log('=== 遊戲開始！翻空世界牌庫並撐過第 10 回合敵人攻擊即獲勝。起始無武力，請依市場規劃流派 ===', 'log-good');
  startPlayerTurn();
}

function getEffectivePop() {
  return game.basePop + game.buildings.reduce((s, b) => s + (b.bonusPop || 0), 0);
}

function getMaxSlots() {
  return Math.floor(getEffectivePop() / 100);
}

function getEffectiveMarketCost(def) {
  const fx = game.turnEffects || createEmptyTurnEffects();
  const baseGold = def.costGold || 0;
  const baseFood = def.costFood || 0;
  const gold = baseGold > 0 || fx.marketGoldDelta > 0
    ? Math.max(0, baseGold + fx.marketGoldDelta)
    : 0;
  const food = baseFood > 0 || fx.marketFoodDelta > 0
    ? Math.max(0, baseFood + fx.marketFoodDelta)
    : 0;
  return { gold, food };
}

function canBuyMarketCard(def) {
  if (!def || game.gameOver) return { ok: false, reason: '無法購買' };
  const fx = game.turnEffects || createEmptyTurnEffects();
  if (fx.marketOnlyType && def.type !== fx.marketOnlyType) {
    return { ok: false, reason: '本回合限購行動卡' };
  }
  const cost = getEffectiveMarketCost(def);
  const lack = [];
  if (game.gold < cost.gold) lack.push(`${cost.gold - game.gold} 金幣`);
  if (game.food < cost.food) lack.push(`${cost.food - game.food} 糧食`);
  if (lack.length > 0) return { ok: false, reason: `缺 ${lack.join('、')}`, cost };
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

function refreshMarketSlot(index, preferredRes = null) {
  if (game.gameOver) return false;
  if (index < 0 || index >= game.dynamicRow.length) return false;
  const current = game.dynamicRow[index];
  if (!current) return false;

  const cost = getMarketRefreshCost();
  if (cost === 0) {
    game.turnEffects.freeRefreshes -= 1;
  } else {
    let paid = false;
    if (preferredRes === 'food' && game.food >= cost) {
      game.food -= cost;
      paid = true;
    } else if (preferredRes === 'gold' && game.gold >= cost) {
      game.gold -= cost;
      paid = true;
    } else if (game.gold >= cost) {
      game.gold -= cost;
      paid = true;
    } else if (game.food >= cost) {
      game.food -= cost;
      paid = true;
    }
    if (!paid) return false;
    game.marketRefreshCount += 1;
  }

  // 先補新牌再棄除原卡，避免市場牌庫為空時原封不動洗回抽到同一張
  const replacement = drawMarketReplacement();
  game.marketDiscard.push(current);
  game.dynamicRow[index] = replacement;
  game.stats.marketRefreshes += 1;

  const nextName = game.dynamicRow[index] ? game.dynamicRow[index].name : '空位';
  log(`刷新市場（花費 ${cost === 0 ? '免費' : `${cost} 資源`}）：棄除【${current.name}】，補上【${nextName}】。`);
  render();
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

  // 回合開始資源結算（金幣／糧食最多各保留 1 點，武力歸零）
  game.gold = Math.min(1, game.gold) + (game.turnEffects.bonusGold || 0);
  game.food = Math.min(1, game.food) + (game.turnEffects.bonusFood || 0);
  game.str = game.turnEffects.bonusStr || 0;

  // 清除敵人上一回合的暫時減攻
  game.enemies.forEach(e => { e.tempAtkDebuff = 0; });

  if (game.turn > 1) {
    const carried = [];
    if (game.gold > (game.turnEffects.bonusGold || 0)) carried.push('金幣 1');
    if (game.food > (game.turnEffects.bonusFood || 0)) carried.push('糧食 1');
    if (carried.length) log(`保留資源：${carried.join('、')}。`);
  }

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
  render();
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
  if (game.gameOver) return;
  const idx = game.hand.findIndex(c => c.uid === uid);
  if (idx === -1) return;
  const card = game.hand[idx];

  if (card.type === 'building') {
    if (game.buildings.length >= getMaxSlots()) {
      if (typeof alert === 'function') alert('建築格已滿！請先增加人口或等待空位。');
      return;
    }
    game.hand.splice(idx, 1);
    game.buildings.push(card);
    log(`建造建築：${card.name}`);
    // 建造當下立即結算一次產出（若本回合建築未停擺）
    if (card.onTurnStart && !(game.turnEffects && game.turnEffects.buildingsDisabled)) {
      card.onTurnStart(game, { building: card, onBuild: true });
    }
  } else if (card.type === 'action') {
    game.hand.splice(idx, 1);
    game.discard.push(card);
    log(`打出行動：${card.name}`);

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
  render();
}

function buyCard(source, index) {
  if (game.gameOver) return;
  const def = source === 'fixed'
    ? CARD_DEFS[game.fixedMarket[index]]
    : game.dynamicRow[index];
  if (!def) return;
  const check = canBuyMarketCard(def);
  if (!check.ok) return;

  game.gold -= check.cost.gold;
  game.food -= check.cost.food;
  game.discard.push(createCardInstance(def.id));
  game.stats.cardsBought[def.id] = (game.stats.cardsBought[def.id] || 0) + 1;
  log(`購買【${def.name}】進入棄牌堆。`, 'log-good');

  if (source === 'dynamic') {
    game.dynamicRow[index] = drawMarketReplacement();
  }
  render();
}

function damageEnemy(enemyIdx, dmg, opts = {}) {
  const enemy = game.enemies[enemyIdx];
  if (!enemy) return false;
  let actual = dmg;
  if (!opts.ignoreArmor && enemy.armor) {
    actual = Math.max(1, dmg - enemy.armor);
    if (actual < dmg) {
      log(`【${enemy.name}】虛體減免：${dmg} → ${actual} 傷害（遠程／魔法可無視）。`, 'log-warn');
    }
  }
  enemy.hp -= actual;
  if (typeof triggerEnemyHitFx === 'function') {
    triggerEnemyHitFx(enemy.uid, actual, enemy.hp <= 0, enemy);
  }
  log(`${opts.sourceName ? `${opts.sourceName} ` : ''}對【${enemy.name}】造成 ${actual} 點傷害（剩餘 HP: ${Math.max(0, enemy.hp)}）。`);
  if (enemy.hp <= 0) {
    game.enemies.splice(enemyIdx, 1);
    game.stats.enemiesKilled += 1;
    if (enemy.isDragon) game.stats.dragonsKilled += 1;
    const rewards = [];
    if (enemy.rewardGold) { game.gold += enemy.rewardGold; rewards.push(`+${enemy.rewardGold} 金幣`); }
    if (enemy.rewardFood) { game.food += enemy.rewardFood; rewards.push(`+${enemy.rewardFood} 糧食`); }
    if (enemy.rewardHp) { game.hp = Math.min(game.maxHp, game.hp + enemy.rewardHp); rewards.push(`城堡 +${enemy.rewardHp} HP`); }
    log(`擊敗了【${enemy.name}】！${rewards.length ? ` 獎勵：${rewards.join('、')}` : ''}`, 'log-good');
    render();
    return true;
  }
  render();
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
  if (checkGameEnd()) { render(); return; }

  // 棄掉剩餘手牌；保留最多 1 金幣與 1 糧食供下回合使用
  while (game.hand.length > 0) {
    game.discard.push(game.hand.pop());
  }
  game.gold = Math.min(1, game.gold);
  game.food = Math.min(1, game.food);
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
      game.hp -= effAtk;
      game.stats.damageToCastle += effAtk;
      log(`【${enemy.name}】直接攻擊城堡造成 ${effAtk} 傷害！`, 'log-world');
      if (typeof triggerCastleHitFx === 'function') {
        triggerCastleHitFx(enemy.uid, effAtk);
      }
      if (enemy.popDamageOnCastle) {
        const before = game.basePop;
        game.basePop = Math.max(100, game.basePop - enemy.popDamageOnCastle);
        if (game.basePop < before) {
          log(`【${enemy.name}】散播瘟疫，人口永久 -${before - game.basePop}！`, 'log-world');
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
  if (checkGameEnd(true)) { render(); return; }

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
  if (checkGameEnd(false)) { render(); return; }
  if (game.worldDeck.length === 0) {
    log('世界牌庫已翻空！撐過最後一次敵人攻擊即可獲勝！', 'log-world');
  }

  // 檢查是否因建築被拆或人口下降導致建築數超過上限
  if (game.buildings.length > getMaxSlots()) {
    render();
    if (typeof openExcessBuildingModal === 'function') {
      openExcessBuildingModal();
      return;
    }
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
