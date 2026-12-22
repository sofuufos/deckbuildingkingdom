// ================= 遊戲狀態與核心規則 =================
let game = {};
let uidCounter = 1;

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

function initGame() {
  uidCounter = 1;
  const starter = [
    ...Array(4).fill('tax'),
    ...Array(3).fill('farmer'),
    ...Array(3).fill('militia')
  ].map(createCardInstance);

  const dynamicPoolIds = [
    'recruit', 'mobilize', 'ellen', 'merlin', 'fireball', 'blueprint',
    'palisade', 'tower', 'farm', 'market_b', 'town', 'harvest'
  ];
  const marketDeck = shuffle(dynamicPoolIds.flatMap(id => [createCardInstance(id), createCardInstance(id)]));
  const dynamicRow = marketDeck.splice(0, 5);

  const stage1 = shuffle(['goblin', 'goblin', 'goblin', 'calm', 'calm', 'calm'].map(k => ({ ...WORLD_DEFS[k], stageLabel: 'Stage 1' })));
  const stage2 = shuffle(['goblin', 'orc', 'orc', 'plague', 'calm', 'calm'].map(k => ({ ...WORLD_DEFS[k], stageLabel: 'Stage 2' })));
  const stage3 = shuffle(['orc', 'orc', 'dragon', 'dragon', 'storm', 'calm'].map(k => ({ ...WORLD_DEFS[k], stageLabel: 'Stage 3' })));
  // pop() 從尾端取，所以把 Stage 1 放最後
  const worldDeck = [...stage3, ...stage2, ...stage1];

  game = {
    turn: 1,
    hp: 30,
    maxHp: 30,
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
    dynamicRow,
    worldDeck,
    gameOver: false
  };

  document.getElementById('ui-log').innerHTML = '';
  closeModal();
  log('=== 遊戲開始！撐過 9 回合（世界牌庫翻空）即獲勝 ===', 'log-good');
  startPlayerTurn();
}

function getEffectivePop() {
  return game.basePop + game.buildings.reduce((s, b) => s + (b.bonusPop || 0), 0);
}

function getMaxSlots() {
  return Math.floor(getEffectivePop() / 100);
}

// ================= 回合流程 =================
function startPlayerTurn() {
  if (game.gameOver) return;
  game.gold = 0;
  game.food = 0;
  game.str = 0;

  drawCards(5);

  // 建築回合開始效果
  game.buildings.forEach(b => {
    if (b.onTurnStart) b.onTurnStart(game);
  });

  // 強制結算手牌中的時局牌（依抽到順序，包含抽牌連鎖）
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

function playHandCard(uid) {
  if (game.gameOver) return;
  const idx = game.hand.findIndex(c => c.uid === uid);
  if (idx === -1) return;
  const card = game.hand[idx];

  if (card.type === 'building') {
    if (game.buildings.length >= getMaxSlots()) {
      alert('建築格已滿！請先增加人口或等待空位。');
      return;
    }
    game.hand.splice(idx, 1);
    game.buildings.push(card);
    log(`建造建築：${card.name}`);
  } else if (card.type === 'action') {
    game.hand.splice(idx, 1);
    game.discard.push(card);
    log(`打出行動：${card.name}`);
    card.play(game);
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
  if (game.gold < def.costGold || game.food < def.costFood) return;

  game.gold -= def.costGold;
  game.food -= def.costFood;
  game.discard.push(createCardInstance(def.id));
  log(`購買【${def.name}】進入棄牌堆。`, 'log-good');

  if (source === 'dynamic') {
    game.dynamicRow[index] = game.marketDeck.length > 0
      ? game.marketDeck.pop()
      : null;
  }
  render();
}

function damageEnemy(enemyIdx, dmg) {
  const enemy = game.enemies[enemyIdx];
  if (!enemy) return;
  enemy.hp -= dmg;
  log(`對【${enemy.name}】造成 ${dmg} 點傷害（剩餘 HP: ${Math.max(0, enemy.hp)}）。`);
  if (enemy.hp <= 0) {
    log(`擊敗了【${enemy.name}】！`, 'log-good');
    game.enemies.splice(enemyIdx, 1);
  }
  render();
}

function attackEnemyWithStr(enemyIdx, amount) {
  if (game.gameOver || game.str < amount) return;
  game.str -= amount;
  damageEnemy(enemyIdx, amount);
}

function endPlayerTurn() {
  if (game.gameOver) return;
  // 棄掉剩餘手牌
  while (game.hand.length > 0) {
    game.discard.push(game.hand.pop());
  }
  game.gold = 0;
  game.food = 0;
  game.str = 0;

  runWorldTurn();
}

function runWorldTurn() {
  log('--- 世界回合開始 ---', 'log-world');

  // 1. 先前回合留下的敵人攻擊
  for (const enemy of game.enemies) {
    if (game.hp <= 0) break;
    const tauntBuilding = game.buildings.find(b => b.taunt && b.hp > 0);
    if (tauntBuilding) {
      tauntBuilding.hp -= enemy.atk;
      log(`【${enemy.name}】攻擊嘲諷建築【${tauntBuilding.name}】造成 ${enemy.atk} 傷害！`, 'log-world');
      if (tauntBuilding.hp <= 0) {
        log(`【${tauntBuilding.name}】被摧毀了！`, 'log-world');
        cleanupDestroyedBuildings();
      }
    } else {
      game.hp -= enemy.atk;
      log(`【${enemy.name}】直接攻擊城堡造成 ${enemy.atk} 傷害！`, 'log-world');
    }
  }

  if (checkGameEnd()) { render(); return; }

  // 2. 翻開 2 張世界牌庫
  for (let i = 0; i < 2; i++) {
    if (game.worldDeck.length === 0) break;
    const wCard = game.worldDeck.pop();
    if (wCard.type === 'enemy') {
      game.enemies.push({ ...wCard, uid: uidCounter++, hp: wCard.maxHp });
      log(`世界牌庫翻出敵人：【${wCard.name}】（${wCard.desc}），下回合開始攻擊！`, 'log-world');
    } else {
      wCard.resolve(game);
    }
  }

  // 檢查是否因建築被拆導致人口低於建築數量
  if (game.buildings.length > getMaxSlots()) {
    render();
    openExcessBuildingModal();
    return;
  }

  if (checkGameEnd()) { render(); return; }

  game.turn += 1;
  startPlayerTurn();
}

function cleanupDestroyedBuildings() {
  game.buildings = game.buildings.filter(b => b.hp > 0);
}

function checkGameEnd() {
  if (game.hp <= 0) {
    game.hp = 0;
    game.gameOver = true;
    openResultModal(false);
    return true;
  }
  if (game.worldDeck.length === 0) {
    game.gameOver = true;
    openResultModal(true);
    return true;
  }
  return false;
}
