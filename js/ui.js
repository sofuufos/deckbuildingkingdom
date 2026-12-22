// ================= 日誌、互動視窗與畫面渲染 =================
function log(msg, cls = '') {
  const box = document.getElementById('ui-log');
  const div = document.createElement('div');
  div.className = `log-entry ${cls}`;
  div.textContent = `[T${game.turn}] ${msg}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function openModal(title, desc, optionsHtml, actionsHtml) {
  document.getElementById('ui-modal-title').textContent = title;
  document.getElementById('ui-modal-desc').textContent = desc;
  document.getElementById('ui-modal-options').innerHTML = optionsHtml;
  document.getElementById('ui-modal-actions').innerHTML = actionsHtml;
  document.getElementById('ui-modal-bg').classList.add('open');
}

function closeModal() {
  document.getElementById('ui-modal-bg').classList.remove('open');
}

function openTrashModal() {
  const candidates = [
    ...game.hand.map(c => ({ zone: 'hand', card: c })),
    ...game.discard.map(c => ({ zone: 'discard', card: c }))
  ];
  if (candidates.length === 0) return;

  const html = candidates.map(({ zone, card }) => `
    <div class="card">
      <div class="card-title">${card.name}</div>
      <div class="card-tags">${zone === 'hand' ? '手牌' : '棄牌堆'}</div>
      <button class="danger" onclick="confirmTrash('${zone}', ${card.uid})">摧毀</button>
    </div>
  `).join('');

  openModal(
    '大法師梅林：選擇摧毀至多 1 張牌',
    '將選中的牌永久移出本局遊戲。',
    html,
    `<button class="secondary" onclick="closeModal()">跳過不摧毀</button>`
  );
}

function confirmTrash(zone, uid) {
  const arr = zone === 'hand' ? game.hand : game.discard;
  const idx = arr.findIndex(c => c.uid === uid);
  if (idx !== -1) {
    const [removed] = arr.splice(idx, 1);
    game.trash.push(removed);
    log(`摧毀了【${removed.name}】。`, 'log-good');
  }
  closeModal();
  render();
}

function openTargetEnemyModal(dmg, sourceName) {
  const html = game.enemies.map((e, i) => `
    <div class="card enemy">
      <div class="card-title">${e.name}</div>
      <div class="card-meta">HP: ${e.hp}/${e.maxHp} | 攻: ${e.atk}</div>
      <button class="danger" onclick="confirmTargetEnemy(${i}, ${dmg})">造成 ${dmg} 傷害</button>
    </div>
  `).join('');
  openModal(`${sourceName}：選擇攻擊目標`, '', html, '');
}

function confirmTargetEnemy(idx, dmg) {
  closeModal();
  damageEnemy(idx, dmg);
}

function openExcessBuildingModal() {
  const excess = game.buildings.length - getMaxSlots();
  if (excess <= 0) {
    closeModal();
    if (!checkGameEnd()) {
      game.turn += 1;
      startPlayerTurn();
    }
    return;
  }
  const html = game.buildings.map((b, i) => `
    <div class="card">
      <div class="card-title">${b.name}</div>
      <div class="card-meta">耐久 ${b.hp}/${b.maxHp}</div>
      <button class="danger" onclick="discardExcessBuilding(${i})">拆除</button>
    </div>
  `).join('');
  openModal(
    '人口不足：請選擇要拆除的建築',
    `目前建築數超出人口上限，還需拆除 ${excess} 座建築。`,
    html,
    ''
  );
}

function discardExcessBuilding(idx) {
  const [b] = game.buildings.splice(idx, 1);
  log(`因人口上限縮減，拆除了【${b.name}】。`, 'log-warn');
  openExcessBuildingModal();
}

function openResultModal(win) {
  openModal(
    win ? '🎉 勝利！王國撐過了所有危機！' : '💀 戰敗！王國城堡已淪陷...',
    win
      ? `你在第 ${game.turn} 回合翻空世界牌庫並存活（剩餘 HP ${game.hp}）。`
      : `城堡在第 ${game.turn} 回合血量歸零。`,
    '',
    `<button class="end-turn" onclick="initGame()">再玩一次</button>`
  );
}

function render() {
  document.getElementById('ui-turn').textContent = game.turn;
  document.getElementById('ui-world-left').textContent = game.worldDeck.length;
  const topWorld = game.worldDeck[game.worldDeck.length - 1];
  document.getElementById('ui-world-stage').textContent = topWorld ? topWorld.stageLabel : '已清空';

  document.getElementById('ui-hp').textContent = game.hp;
  document.getElementById('ui-pop').textContent = getEffectivePop();
  document.getElementById('ui-slots').textContent = `${game.buildings.length}/${getMaxSlots()}`;
  document.getElementById('ui-gold').textContent = game.gold;
  document.getElementById('ui-food').textContent = game.food;
  document.getElementById('ui-str').textContent = game.str;

  document.getElementById('ui-deck-count').textContent = game.deck.length;
  document.getElementById('ui-discard-count').textContent = game.discard.length;
  document.getElementById('ui-trash-count').textContent = game.trash.length;
  document.getElementById('ui-market-left').textContent = game.marketDeck.length;
  document.getElementById('btn-end-turn').disabled = game.gameOver;

  // 敵人
  const enemiesEl = document.getElementById('ui-enemies');
  enemiesEl.innerHTML = game.enemies.length === 0
    ? '<div class="empty-hint">目前場上沒有敵人。</div>'
    : game.enemies.map((e, i) => `
      <div class="card enemy">
        <div>
          <div class="card-title">${e.name}</div>
          <div class="card-meta c-str">HP: ${e.hp}/${e.maxHp} ｜ 攻擊: ${e.atk}</div>
        </div>
        <div class="row">
          <button class="danger" ${game.str < 1 || game.gameOver ? 'disabled' : ''} onclick="attackEnemyWithStr(${i}, 1)">打 1</button>
          <button class="danger" ${game.str < e.hp || game.gameOver ? 'disabled' : ''} onclick="attackEnemyWithStr(${i}, ${e.hp})">擊殺 (${e.hp})</button>
        </div>
      </div>
    `).join('');

  // 建築
  const bldEl = document.getElementById('ui-buildings');
  bldEl.innerHTML = game.buildings.length === 0
    ? '<div class="empty-hint">尚無建築。</div>'
    : game.buildings.map(b => `
      <div class="card ${b.taunt ? 'taunt' : ''}">
        <div>
          <div class="card-title">${b.name} ${b.taunt ? '🛡️' : ''}</div>
          <div class="card-tags">${b.tags.join(' / ')}</div>
          <div class="card-meta">耐久：${b.hp}/${b.maxHp}</div>
          <div class="card-desc">${b.desc}</div>
        </div>
      </div>
    `).join('');

  // 手牌
  const handEl = document.getElementById('ui-hand');
  handEl.innerHTML = game.hand.length === 0
    ? '<div class="empty-hint">手牌已出完。</div>'
    : game.hand.map(c => {
      const slotFull = c.type === 'building' && game.buildings.length >= getMaxSlots();
      return `
        <div class="card">
          <div>
            <div class="card-title">${c.name}</div>
            <div class="card-tags">${c.type === 'building' ? '建築' : '行動'} / ${c.tags.join(' / ')}</div>
            <div class="card-desc">${c.desc}</div>
          </div>
          <button ${game.gameOver || slotFull ? 'disabled' : ''} onclick="playHandCard(${c.uid})">
            ${slotFull ? '建築格已滿' : (c.type === 'building' ? '建造' : '打出')}
          </button>
        </div>
      `;
    }).join('');

  // 固定市場
  document.getElementById('ui-fixed-market').innerHTML = game.fixedMarket.map((id, i) => {
    const c = CARD_DEFS[id];
    return renderMarketCard(c, 'fixed', i);
  }).join('');

  // 動態市場
  document.getElementById('ui-dynamic-market').innerHTML = game.dynamicRow.map((c, i) => {
    if (!c) return '<div class="card"><div class="empty-hint">已售罄</div></div>';
    return renderMarketCard(c, 'dynamic', i);
  }).join('');
}

function renderMarketCard(c, source, index) {
  const canAfford = !game.gameOver && game.gold >= c.costGold && game.food >= c.costFood;
  const costText = [
    c.costGold > 0 ? `${c.costGold} 金幣` : '',
    c.costFood > 0 ? `${c.costFood} 糧食` : ''
  ].filter(Boolean).join(' + ');

  return `
    <div class="card ${c.type === 'situation' ? 'situation' : ''}">
      <div>
        <div class="card-title">${c.name}</div>
        <div class="card-tags">${c.type === 'building' ? '建築' : (c.type === 'situation' ? '時局' : '行動')} / ${c.tags.join(' / ')}</div>
        <div class="card-desc">${c.desc}</div>
      </div>
      <div>
        <div class="card-meta" style="margin-bottom:4px;">費用：${costText}</div>
        <button ${canAfford ? '' : 'disabled'} onclick="buyCard('${source}', ${index})">購買</button>
      </div>
    </div>
  `;
}

// 啟動遊戲
initGame();
