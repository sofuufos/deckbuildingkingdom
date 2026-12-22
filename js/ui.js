// ================= 日誌、互動視窗、動畫與畫面渲染 =================

const TYPE_META = {
  action: { icon: '⚡', label: '行動', cls: 'type-action' },
  building: { icon: '🏛️', label: '建築', cls: 'type-building' },
  situation: { icon: '🌀', label: '時局', cls: 'type-situation' },
  enemy: { icon: '👹', label: '敵人', cls: 'type-enemy' }
};

const KEYWORD_DEFS = {
  '嘲諷': '敵人在世界回合會優先攻擊擁有【嘲諷】的建築，保護城堡。',
  '時局': '抽到時自動強制結算，不佔用手牌操作。',
  '軍事': '具備「軍事」標籤的建築可觸發緊急動員等卡牌的額外加成。',
  '摧毀': '將卡牌永久移出本局遊戲，精簡牌庫提高抽牌品質。',
  '人口': '每 100 人口提供 1 個建築格上限（向下取整）。'
};

let uiState = {
  selectedHandUid: null,
  selectedMarket: null, // { source, index }
  targetMode: null,     // { cardUid, cardName, dmg }
  prevStats: null,
  eventQueue: [],
  suppressEventOverlay: false,
  hoverTimer: null,
  hoverSuppressedUntil: 0,
  pressTimer: null,
  longPressFired: false,
  dragJustFinished: false,
  activeDrag: null
};

// ================= HTML 跳脫與輔助 =================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTypeMeta(type) {
  return TYPE_META[type] || TYPE_META.action;
}

function formatCostBadges(c) {
  const parts = [];
  if (c.costGold > 0) parts.push(`<span class="cost-pill gold">🪙${c.costGold}</span>`);
  if (c.costFood > 0) parts.push(`<span class="cost-pill food">🌾${c.costFood}</span>`);
  return parts.join('') || '<span class="cost-pill">免費</span>';
}

function getShortageText(c) {
  const lack = [];
  if (game.gold < c.costGold) lack.push(`${c.costGold - game.gold} 金幣`);
  if (game.food < c.costFood) lack.push(`${c.costFood - game.food} 糧食`);
  return lack.length ? `缺 ${lack.join('、')}` : '';
}

// ================= 日誌與事件提示浮層 =================
function log(msg, cls = '') {
  const box = document.getElementById('ui-log');
  if (box) {
    const div = document.createElement('div');
    div.className = `log-entry ${cls}`;
    div.textContent = `[T${game.turn}] ${msg}`;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  // 更新中央主戰場下方最新局勢提示
  const latestEl = document.getElementById('ui-latest-event');
  if (latestEl && msg && !msg.startsWith('---')) {
    latestEl.textContent = msg;
  }

  // 世界事件與時局卡加入中央浮層佇列，停留到玩家點「知道了」
  if (!uiState.suppressEventOverlay && msg) {
    if (msg.startsWith('世界事件【')) {
      const m = msg.match(/^世界事件【([^】]+)】[：:]?\s*(.*)$/);
      queueEventOverlay('世界事件', m ? m[1] : '世界事件', m ? m[2] : msg);
    } else if (msg.startsWith('【時局】')) {
      const m = msg.match(/^【時局】([^：:]+)[：:]?\s*(.*)$/);
      queueEventOverlay('時局卡觸發', m ? m[1] : '時局卡', m ? m[2] : msg);
    }
  }
}

function queueEventOverlay(kicker, title, desc) {
  uiState.eventQueue.push({ kicker, title, desc });
  showNextEventIfNeeded();
}

function showNextEventIfNeeded() {
  const overlay = document.getElementById('ui-event-overlay');
  if (!overlay) return;
  if (overlay.classList.contains('open')) return;
  const next = uiState.eventQueue.shift();
  if (!next) return;

  document.getElementById('ui-event-kicker').textContent = next.kicker;
  document.getElementById('ui-event-title').textContent = next.title;
  document.getElementById('ui-event-desc').textContent = next.desc || '請查看目前戰場狀態。';
  overlay.classList.add('open');
}

function acknowledgeEvent() {
  const overlay = document.getElementById('ui-event-overlay');
  if (overlay) overlay.classList.remove('open');
  if (uiState.eventQueue.length > 0) {
    setTimeout(showNextEventIfNeeded, 80);
  }
}

function toggleLogDrawer(force) {
  const drawer = document.getElementById('ui-log-drawer');
  if (!drawer) return;
  if (typeof force === 'boolean') {
    drawer.classList.toggle('open', force);
  } else {
    drawer.classList.toggle('open');
  }
}

// ================= Modal 視窗 =================
function openModal(title, desc, optionsHtml, actionsHtml) {
  document.getElementById('ui-modal-title').textContent = title;
  document.getElementById('ui-modal-desc').textContent = desc || '';
  document.getElementById('ui-modal-options').innerHTML = optionsHtml || '';
  document.getElementById('ui-modal-actions').innerHTML = actionsHtml || '';
  document.getElementById('ui-modal-bg').classList.add('open');
}

function closeModal() {
  document.getElementById('ui-modal-bg').classList.remove('open');
}

function onModalBackdropClick(e) {
  // 點擊背景僅在一般唯讀視窗關閉，避免誤關必要選擇
  if (e.target.id === 'ui-modal-bg' && document.getElementById('ui-modal-actions').dataset.dismissible === 'true') {
    closeModal();
  }
}

function openTrashModal() {
  const candidates = [
    ...game.hand.map(c => ({ zone: 'hand', card: c })),
    ...game.discard.map(c => ({ zone: 'discard', card: c }))
  ];
  if (candidates.length === 0) return;

  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'false';

  const html = candidates.map(({ zone, card }) => {
    const meta = getTypeMeta(card.type);
    return `
      <div class="modal-card ${meta.cls}">
        <div>
          <div style="font-weight:800;font-size:0.9em;">${meta.icon} ${escapeHtml(card.name)}</div>
          <div style="font-size:0.74em;color:var(--muted);margin:2px 0;">${zone === 'hand' ? '手牌' : '棄牌堆'}</div>
          <div style="font-size:0.74em;line-height:1.3;">${escapeHtml(card.desc)}</div>
        </div>
        <button class="danger" onclick="confirmTrash('${zone}', ${card.uid})">摧毀</button>
      </div>
    `;
  }).join('');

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
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'false';

  const html = game.enemies.map((e, i) => `
    <div class="modal-card type-enemy">
      <div>
        <div style="font-weight:800;">👹 ${escapeHtml(e.name)}</div>
        <div style="font-size:0.85em;color:#ff9aa2;margin-top:4px;">HP ${e.hp}/${e.maxHp} ｜ 攻 ${e.atk}</div>
      </div>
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
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'false';

  const html = game.buildings.map((b, i) => `
    <div class="modal-card type-building">
      <div>
        <div style="font-weight:800;">🏛️ ${escapeHtml(b.name)}</div>
        <div style="font-size:0.82em;color:var(--food);margin:3px 0;">耐久 ${b.hp}/${b.maxHp}</div>
        <div style="font-size:0.74em;color:var(--muted);">${escapeHtml(b.desc)}</div>
      </div>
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
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'false';
  uiState.eventQueue = [];
  const evOverlay = document.getElementById('ui-event-overlay');
  if (evOverlay) evOverlay.classList.remove('open');

  openModal(
    win ? '🎉 勝利！王國撐過了所有危機！' : '💀 戰敗！王國城堡已淪陷...',
    win
      ? `你在第 ${game.turn} 回合翻空世界牌庫並存活（剩餘 HP ${game.hp}）。`
      : `城堡在第 ${game.turn} 回合血量歸零。`,
    '',
    `<button class="end-turn" onclick="resetAndInitGame()">再玩一次</button>`
  );
}

function resetAndInitGame() {
  uiState.selectedHandUid = null;
  uiState.selectedMarket = null;
  uiState.targetMode = null;
  uiState.prevStats = null;
  uiState.eventQueue = [];
  document.body.classList.remove('target-mode');
  const evOverlay = document.getElementById('ui-event-overlay');
  if (evOverlay) evOverlay.classList.remove('open');
  initGame();
}

function confirmRestart() {
  if (game.gameOver) {
    resetAndInitGame();
    return;
  }
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'true';
  openModal(
    '重新開始？',
    '目前進度將會重置。',
    '',
    `<button class="secondary" onclick="closeModal()">取消</button>
     <button class="danger" onclick="resetAndInitGame()">重新開始</button>`
  );
}

// ================= 結束回合防誤觸確認 =================
function hasPlayableHandCard() {
  return game.hand.some(c => {
    if (c.type === 'action') return true;
    if (c.type === 'building') return game.buildings.length < getMaxSlots();
    return false;
  });
}

function requestEndTurn() {
  if (game.gameOver) return;
  if (uiState.targetMode) cancelTargetMode();

  if (hasPlayableHandCard()) {
    const actionsEl = document.getElementById('ui-modal-actions');
    actionsEl.dataset.dismissible = 'true';
    openModal(
      '結束回合確認',
      '還有可打出的牌，確定結束？',
      '',
      `<button class="secondary" onclick="closeModal()">繼續出牌</button>
       <button class="end-turn" onclick="confirmEndTurn()">確定結束</button>`
    );
    return;
  }
  confirmEndTurn();
}

function confirmEndTurn() {
  closeModal();
  uiState.selectedHandUid = null;
  uiState.selectedMarket = null;
  endPlayerTurn();
}

// ================= 牌庫 / 棄牌堆 / 摧毀區唯讀檢視 =================
function openDeckViewer() {
  const sorted = [...game.deck].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  openPileViewer('牌庫內容', sorted, '目前牌庫是空的。', '唯讀檢視（依卡名排序，不顯示抽牌順序）');
}

function openDiscardViewer() {
  openPileViewer('棄牌堆內容', game.discard, '目前棄牌堆是空的。');
}

function openTrashViewer() {
  openPileViewer('已摧毀的卡牌', game.trash, '目前尚未摧毀任何卡牌。');
}

function openPileViewer(title, list, emptyMsg, subtitle = '唯讀檢視') {
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'true';

  const html = list.length === 0
    ? `<div style="color:var(--muted);font-size:0.9em;">${emptyMsg}</div>`
    : list.map(c => {
      const meta = getTypeMeta(c.type);
      return `
        <div class="modal-card ${meta.cls}">
          <div>
            <div style="font-weight:800;font-size:0.9em;">${meta.icon} ${escapeHtml(c.name)}</div>
            <div style="font-size:0.72em;color:var(--muted);margin:2px 0;">${meta.label} / ${escapeHtml((c.tags || []).join(' / '))}</div>
            <div style="font-size:0.74em;line-height:1.3;">${escapeHtml(c.desc)}</div>
          </div>
        </div>
      `;
    }).join('');

  openModal(`${title}（${list.length} 張）`, subtitle, html, `<button class="secondary" onclick="closeModal()">關閉</button>`);
}

// ================= 選牌 / 打出 / 選目標 =================
function onHandCardClick(uid, event) {
  if (uiState.dragJustFinished) {
    uiState.dragJustFinished = false;
    return;
  }
  cancelHoverPreview();
  uiState.hoverSuppressedUntil = Date.now() + 900;
  hideCardPreview();
  if (uiState.longPressFired) {
    uiState.longPressFired = false;
    return;
  }
  if (event && event.target.closest('button')) return;
  if (uiState.targetMode) {
    cancelTargetMode();
    return;
  }
  uiState.selectedMarket = null;
  uiState.selectedHandUid = (uiState.selectedHandUid === uid) ? null : uid;
  render();
}

function onPlaySelectedCard(uid, event) {
  cancelHoverPreview();
  uiState.hoverSuppressedUntil = Date.now() + 900;
  hideCardPreview();
  if (event) event.stopPropagation();
  if (game.gameOver) return;
  const card = game.hand.find(c => c.uid === uid);
  if (!card) return;

  if (card.type === 'building' && game.buildings.length >= getMaxSlots()) {
    return;
  }

  // 火球術在 2 名以上敵人時進入中央戰場選目標模式
  if (card.id === 'fireball' && game.enemies.length > 1) {
    uiState.selectedHandUid = null;
    uiState.targetMode = { cardUid: card.uid, cardName: card.name, dmg: 4 };
    document.body.classList.add('target-mode');
    render();
    return;
  }

  // 取得起點做飛入動畫
  const el = document.querySelector(`[data-hand-uid="${uid}"]`);
  const targetSel = card.type === 'building' ? '#ui-buildings' : (card.id === 'fireball' ? '#ui-enemies' : '.topbar-resources');
  if (el) {
    const color = card.type === 'building' ? 'var(--type-building)' : 'var(--type-action)';
    animateCardFly(el, targetSel, card.name, color);
  }

  uiState.selectedHandUid = null;
  playHandCard(uid);
}

// ================= 向上拖曳出牌（滑鼠與觸控共用） =================
function getOrCreateDragHint() {
  let hint = document.getElementById('ui-drag-hint');
  if (!hint) {
    const fxLayer = document.getElementById('ui-fx-layer');
    if (!fxLayer) return null;
    hint = document.createElement('div');
    hint.id = 'ui-drag-hint';
    hint.className = 'drag-play-hint';
    fxLayer.appendChild(hint);
  }
  return hint;
}

function getDragThreshold() {
  return window.innerHeight <= 500 ? -50 : -75;
}

function onHandCardPointerDown(uid, event) {
  if (game.gameOver) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (event.target.closest('button')) return;
  const card = game.hand.find(c => c.uid === uid);
  if (!card) return;
  const el = event.currentTarget;
  if (!el) return;

  const slotFull = card.type === 'building' && game.buildings.length >= getMaxSlots();
  const drag = {
    uid,
    card,
    el,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    dx: 0,
    dy: 0,
    started: false,
    slotFull,
    ghost: null,
    hint: null
  };

  uiState.activeDrag = drag;

  const onMove = (ev) => {
    if (!uiState.activeDrag || ev.pointerId !== drag.pointerId) return;
    drag.dx = ev.clientX - drag.startX;
    drag.dy = ev.clientY - drag.startY;

    if (!drag.started) {
      // 橫向移動優先讓位給手牌區捲動
      if (Math.abs(drag.dx) > 12 && Math.abs(drag.dx) > Math.abs(drag.dy)) {
        cleanupDrag(false);
        return;
      }
      // 向上拖曳超過門檻即啟動拖曳出牌
      if (drag.dy < -10 && Math.abs(drag.dy) > Math.abs(drag.dx)) {
        drag.started = true;
        cancelHoverPreview();
        cancelLongPressPreview();
        hideCardPreview();
        uiState.hoverSuppressedUntil = Date.now() + 900;

        const rect = drag.el.getBoundingClientRect();
        const ghost = drag.el.cloneNode(true);
        // 移除複製節點上的內嵌按鈕與事件屬性
        ghost.querySelectorAll('.hand-card-play').forEach(b => b.remove());
        ghost.classList.remove('selected');
        ghost.classList.add('drag-ghost-card');
        ghost.removeAttribute('onmouseenter');
        ghost.removeAttribute('onmouseleave');
        ghost.removeAttribute('ontouchstart');
        ghost.removeAttribute('ontouchend');
        ghost.removeAttribute('ontouchmove');
        ghost.removeAttribute('onclick');
        ghost.removeAttribute('onpointerdown');
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        const fxLayer = document.getElementById('ui-fx-layer');
        if (fxLayer) fxLayer.appendChild(ghost);
        drag.ghost = ghost;
        drag.el.classList.add('drag-source');

        const hint = getOrCreateDragHint();
        if (hint) {
          hint.textContent = drag.slotFull ? '建築格已滿，無法建造' : '↑ 繼續向上拖曳出牌';
          hint.className = `drag-play-hint visible${drag.slotFull ? ' blocked' : ''}`;
          drag.hint = hint;
        }
      } else {
        return;
      }
    }

    ev.preventDefault();
    const rot = Math.max(-8, Math.min(8, drag.dx * 0.04));
    if (drag.ghost) {
      drag.ghost.style.transform = `translate(${drag.dx * 0.55}px, ${drag.dy}px) scale(1.1) rotate(${rot}deg)`;
    }

    const ready = drag.dy <= getDragThreshold();
    if (drag.ghost) {
      drag.ghost.classList.toggle('drag-ready', ready && !drag.slotFull);
      drag.ghost.classList.toggle('drag-blocked', ready && drag.slotFull);
    }
    if (drag.hint) {
      if (drag.slotFull) {
        drag.hint.textContent = '建築格已滿，無法建造';
        drag.hint.className = 'drag-play-hint visible blocked';
      } else if (ready) {
        drag.hint.textContent = drag.card.type === 'building'
          ? '放開立即建造！'
          : (drag.card.id === 'fireball' && game.enemies.length > 1 ? '放開選擇攻擊目標！' : '放開立即打出！');
        drag.hint.className = 'drag-play-hint visible ready';
      } else {
        drag.hint.textContent = '↑ 繼續向上拖曳出牌';
        drag.hint.className = 'drag-play-hint visible';
      }
    }
  };

  const cleanupDrag = (completed) => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);

    const wasStarted = drag.started;
    const shouldPlay = completed && wasStarted && drag.dy <= getDragThreshold();

    if (drag.el) drag.el.classList.remove('drag-source');
    if (drag.ghost) drag.ghost.remove();
    if (drag.hint) drag.hint.className = 'drag-play-hint';

    uiState.activeDrag = null;

    if (wasStarted) {
      uiState.dragJustFinished = true;
      setTimeout(() => { uiState.dragJustFinished = false; }, 120);
    }

    if (shouldPlay) {
      if (drag.slotFull) {
        const latestEl = document.getElementById('ui-latest-event');
        if (latestEl) latestEl.textContent = '建築格已滿，無法建造！';
      } else {
        onPlaySelectedCard(drag.uid);
      }
    }
  };

  const onUp = (ev) => {
    if (!uiState.activeDrag || ev.pointerId !== drag.pointerId) return;
    drag.dy = ev.clientY - drag.startY;
    cleanupDrag(true);
  };

  const onCancel = (ev) => {
    if (!uiState.activeDrag || ev.pointerId !== drag.pointerId) return;
    cleanupDrag(false);
  };

  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
}

function cancelTargetMode() {
  if (!uiState.targetMode) return;
  uiState.targetMode = null;
  document.body.classList.remove('target-mode');
  render();
}

function onEnemyCardClick(enemyIdx, event) {
  cancelHoverPreview();
  if (uiState.longPressFired) {
    uiState.longPressFired = false;
    return;
  }
  if (event && event.target.closest('button')) return;

  if (uiState.targetMode) {
    const { cardUid, dmg } = uiState.targetMode;
    const idx = game.hand.findIndex(c => c.uid === cardUid);
    uiState.targetMode = null;
    document.body.classList.remove('target-mode');
    if (idx !== -1) {
      const [card] = game.hand.splice(idx, 1);
      game.discard.push(card);
      log(`打出行動：${card.name}`);
      damageEnemy(enemyIdx, dmg);
      resolveSituationsInHand();
    }
    render();
  }
}

function onMarketCardClick(source, index, event) {
  cancelHoverPreview();
  uiState.hoverSuppressedUntil = Date.now() + 900;
  hideCardPreview();
  if (uiState.longPressFired) {
    uiState.longPressFired = false;
    return;
  }
  if (event && event.target.closest('button')) return;
  if (uiState.targetMode) {
    cancelTargetMode();
    return;
  }
  uiState.selectedHandUid = null;
  const same = uiState.selectedMarket && uiState.selectedMarket.source === source && uiState.selectedMarket.index === index;
  uiState.selectedMarket = same ? null : { source, index };
  render();
}

function onMarketCostClick(source, index, event) {
  const def = source === 'fixed' ? CARD_DEFS[game.fixedMarket[index]] : game.dynamicRow[index];
  if (!def || game.gameOver) return;
  const canAfford = game.gold >= def.costGold && game.food >= def.costFood;
  if (!canAfford) return;
  event.stopPropagation();
  onBuyMarketCard(source, index, event);
}

function onBuyMarketCard(source, index, event) {
  cancelHoverPreview();
  uiState.hoverSuppressedUntil = Date.now() + 900;
  hideCardPreview();
  if (event) event.stopPropagation();
  const selector = `[data-market-key="${source}-${index}"]`;
  const el = document.querySelector(selector);
  const def = source === 'fixed' ? CARD_DEFS[game.fixedMarket[index]] : game.dynamicRow[index];
  if (el && def) {
    animateCardFly(el, '.pile-panel', def.name, 'var(--gold)');
  }
  uiState.selectedMarket = null;
  buyCard(source, index);
}

// ================= 飛入動畫（transform / opacity） =================
function animateCardFly(fromEl, targetSelector, label, borderColor) {
  const fxLayer = document.getElementById('ui-fx-layer');
  const toEl = document.querySelector(targetSelector);
  if (!fxLayer || !toEl) return;

  const fr = fromEl.getBoundingClientRect();
  const tr = toEl.getBoundingClientRect();

  const ghost = document.createElement('div');
  ghost.className = 'fx-card-fly';
  ghost.textContent = label;
  ghost.style.borderColor = borderColor || 'var(--accent)';
  ghost.style.left = `${fr.left}px`;
  ghost.style.top = `${fr.top}px`;
  ghost.style.width = `${Math.max(70, fr.width)}px`;
  ghost.style.height = `${Math.max(40, Math.min(fr.height, 96))}px`;
  ghost.style.transform = 'translate(0, 0) scale(1)';
  ghost.style.opacity = '0.95';
  fxLayer.appendChild(ghost);

  const dx = (tr.left + tr.width / 2) - (fr.left + fr.width / 2);
  const dy = (tr.top + tr.height / 2) - (fr.top + fr.height / 2);

  requestAnimationFrame(() => {
    ghost.style.transform = `translate(${dx}px, ${dy}px) scale(0.42)`;
    ghost.style.opacity = '0';
  });

  setTimeout(() => {
    ghost.remove();
  }, 270);
}

// ================= 資源跳動動畫 =================
function pulseIfChanged(elId, key, newVal) {
  const prev = uiState.prevStats ? uiState.prevStats[key] : null;
  if (prev !== null && prev !== newVal) {
    const el = document.getElementById(elId);
    if (el) {
      el.classList.remove('res-pop');
      void el.offsetWidth;
      el.classList.add('res-pop');
    }
  }
}

// ================= 卡牌大圖預覽（hover 400ms / 長按） =================
function startHoverPreview(kind, key) {
  if (Date.now() < uiState.hoverSuppressedUntil) return;
  if (kind === 'hand' && uiState.selectedHandUid === Number(key)) return;
  if ((kind === 'fixed' || kind === 'dynamic') && uiState.selectedMarket && uiState.selectedMarket.source === kind && uiState.selectedMarket.index === Number(key)) return;
  clearTimeout(uiState.hoverTimer);
  uiState.hoverTimer = setTimeout(() => {
    if (Date.now() < uiState.hoverSuppressedUntil) return;
    showCardPreview(kind, key);
  }, 400);
}

function cancelHoverPreview() {
  clearTimeout(uiState.hoverTimer);
}

function startLongPressPreview(kind, key) {
  uiState.longPressFired = false;
  clearTimeout(uiState.pressTimer);
  uiState.pressTimer = setTimeout(() => {
    uiState.longPressFired = true;
    showCardPreview(kind, key);
  }, 450);
}

function cancelLongPressPreview() {
  clearTimeout(uiState.pressTimer);
}

function findCardForPreview(kind, key) {
  if (kind === 'hand') return game.hand.find(c => c.uid === Number(key));
  if (kind === 'building') return game.buildings.find(b => b.uid === Number(key));
  if (kind === 'enemy') return game.enemies[Number(key)];
  if (kind === 'fixed') return CARD_DEFS[game.fixedMarket[Number(key)]];
  if (kind === 'dynamic') return game.dynamicRow[Number(key)];
  return null;
}

function showCardPreview(kind, key) {
  const c = findCardForPreview(kind, key);
  if (!c) return;
  const meta = getTypeMeta(c.type);
  const previewCard = document.getElementById('ui-preview-card');
  const overlay = document.getElementById('ui-preview-overlay');
  if (!previewCard || !overlay) return;

  previewCard.className = `preview-card ${meta.cls}`;

  const statsParts = [];
  if (c.type === 'enemy') {
    statsParts.push(`<span class="cost-pill" style="color:#ff9aa2;">HP ${c.hp}/${c.maxHp}</span>`);
    statsParts.push(`<span class="cost-pill" style="color:#f7b774;">攻擊 ${c.atk}</span>`);
    if (c.stageLabel) statsParts.push(`<span class="cost-pill">${escapeHtml(c.stageLabel)}</span>`);
  } else {
    if (c.costGold > 0 || c.costFood > 0) {
      statsParts.push(formatCostBadges(c));
    }
    if (c.maxHp) {
      const curHp = typeof c.hp === 'number' && kind === 'building' ? c.hp : c.maxHp;
      statsParts.push(`<span class="cost-pill food">耐久 ${curHp}/${c.maxHp}</span>`);
    }
    if (c.bonusPop) {
      statsParts.push(`<span class="cost-pill" style="color:var(--pop);">人口 +${c.bonusPop}</span>`);
    }
  }

  // 關鍵字說明
  const textToScan = `${c.desc || ''} ${(c.tags || []).join(' ')}`;
  const matchedKeywords = Object.entries(KEYWORD_DEFS)
    .filter(([kw]) => textToScan.includes(kw))
    .map(([kw, def]) => `<div><strong>${kw}：</strong>${def}</div>`)
    .join('');

  previewCard.innerHTML = `
    <div class="preview-head">
      <h3 class="preview-title">${escapeHtml(c.name)}</h3>
      <span class="preview-type-badge">${meta.icon} ${meta.label}</span>
    </div>
    ${(c.tags && c.tags.length) ? `<div class="preview-tags">${escapeHtml(c.tags.join(' / '))}</div>` : ''}
    ${statsParts.length ? `<div class="preview-stats">${statsParts.join('')}</div>` : ''}
    <div class="preview-desc">${escapeHtml(c.desc || '')}</div>
    ${matchedKeywords ? `<div class="preview-keywords">${matchedKeywords}</div>` : ''}
    <div class="preview-hint">點擊任意處關閉</div>
  `;

  overlay.classList.add('open');
}

function hideCardPreview() {
  const overlay = document.getElementById('ui-preview-overlay');
  if (overlay) overlay.classList.remove('open');
}

// ================= 點擊戰場空白取消選取 / 取消選目標 =================
document.addEventListener('click', (e) => {
  if (uiState.targetMode) {
    if (!e.target.closest('.enemy-card') && !e.target.closest('.hand-card-play') && !e.target.closest('#ui-target-banner')) {
      cancelTargetMode();
    }
    return;
  }
  if (uiState.selectedHandUid !== null && !e.target.closest('.hand-card') && !e.target.closest('.preview-overlay')) {
    uiState.selectedHandUid = null;
    render();
  }
  if (uiState.selectedMarket !== null && !e.target.closest('.market-card') && !e.target.closest('.preview-overlay')) {
    uiState.selectedMarket = null;
    render();
  }
});

// ================= 電腦版鍵盤快捷鍵 =================
document.addEventListener('keydown', (e) => {
  const modalOpen = document.getElementById('ui-modal-bg').classList.contains('open');
  const eventOpen = document.getElementById('ui-event-overlay').classList.contains('open');
  const previewOpen = document.getElementById('ui-preview-overlay').classList.contains('open');

  if (e.key === 'Escape') {
    if (previewOpen) { hideCardPreview(); return; }
    if (uiState.targetMode) { cancelTargetMode(); return; }
    if (uiState.selectedHandUid !== null || uiState.selectedMarket !== null) {
      uiState.selectedHandUid = null;
      uiState.selectedMarket = null;
      render();
      return;
    }
    toggleLogDrawer(false);
    return;
  }

  if (eventOpen) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      acknowledgeEvent();
    }
    return;
  }

  if (modalOpen || previewOpen || game.gameOver) return;

  if (e.key >= '1' && e.key <= '9') {
    const idx = Number(e.key) - 1;
    const card = game.hand[idx];
    if (card) {
      uiState.selectedMarket = null;
      uiState.selectedHandUid = (uiState.selectedHandUid === card.uid) ? null : card.uid;
      render();
    }
  } else if (e.key === 'Enter' && uiState.selectedHandUid !== null) {
    e.preventDefault();
    onPlaySelectedCard(uiState.selectedHandUid);
  } else if (e.key === ' ') {
    e.preventDefault();
    requestEndTurn();
  }
});

// ================= 主渲染函式 =================
function render() {
  const maxSlots = getMaxSlots();
  const pop = getEffectivePop();

  // 狀態列數值
  document.getElementById('ui-turn').textContent = game.turn;
  document.getElementById('ui-world-left').textContent = game.worldDeck.length;
  const topWorld = game.worldDeck[game.worldDeck.length - 1];
  document.getElementById('ui-world-stage').textContent = topWorld ? topWorld.stageLabel : '已清空';

  document.getElementById('ui-hp').textContent = game.hp;
  const hpPct = Math.max(0, Math.min(100, (game.hp / game.maxHp) * 100));
  const hpBar = document.getElementById('ui-hp-bar');
  hpBar.style.width = `${hpPct}%`;
  hpBar.classList.toggle('low', game.hp <= 10);

  document.getElementById('ui-pop').textContent = pop;
  document.getElementById('ui-slots').textContent = `${game.buildings.length}/${maxSlots}`;
  document.getElementById('ui-slot-badge').textContent = `${game.buildings.length}/${maxSlots} 格`;
  document.getElementById('ui-gold').textContent = game.gold;
  document.getElementById('ui-food').textContent = game.food;
  document.getElementById('ui-str').textContent = game.str;

  // 資源跳動動畫
  pulseIfChanged('res-hp', 'hp', game.hp);
  pulseIfChanged('res-gold', 'gold', game.gold);
  pulseIfChanged('res-food', 'food', game.food);
  pulseIfChanged('res-str', 'str', game.str);
  pulseIfChanged('res-pop', 'pop', pop);
  uiState.prevStats = { hp: game.hp, gold: game.gold, food: game.food, str: game.str, pop };

  // 牌堆計數
  document.getElementById('ui-deck-count').textContent = game.deck.length;
  document.getElementById('ui-discard-count').textContent = game.discard.length;
  document.getElementById('ui-trash-count').textContent = game.trash.length;
  document.getElementById('ui-market-left').textContent = game.marketDeck.length;
  document.getElementById('btn-end-turn').disabled = game.gameOver;

  // 選目標橫幅
  const targetBanner = document.getElementById('ui-target-banner');
  if (uiState.targetMode) {
    targetBanner.hidden = false;
    document.getElementById('ui-target-text').textContent = `🎯 ${uiState.targetMode.cardName}：請點擊敵人目標（點空白取消）`;
  } else {
    targetBanner.hidden = true;
  }

  // 左欄：建築區（含剩餘空格視覺化）
  const bldEl = document.getElementById('ui-buildings');
  const emptyCount = Math.max(0, maxSlots - game.buildings.length);
  const builtHtml = game.buildings.map(b => `
    <div class="card-building-item ${b.taunt ? 'taunt' : ''}"
         onmouseenter="startHoverPreview('building', ${b.uid})"
         onmouseleave="cancelHoverPreview()"
         ontouchstart="startLongPressPreview('building', ${b.uid})"
         ontouchend="cancelLongPressPreview()"
         ontouchmove="cancelLongPressPreview()"
         onclick="showCardPreview('building', ${b.uid})">
      <div class="card-building-top">
        <span class="card-building-name">${b.taunt ? '🛡️' : '🏛️'} ${escapeHtml(b.name)}</span>
        <span class="card-building-hp">耐久 ${b.hp}/${b.maxHp}</span>
      </div>
      <div class="card-building-desc">${escapeHtml(b.desc)}</div>
    </div>
  `).join('');

  const emptySlotsHtml = Array.from({ length: emptyCount }, (_, i) =>
    `<div class="building-slot-empty">空建築格 #${game.buildings.length + i + 1}</div>`
  ).join('');

  bldEl.innerHTML = `<div class="building-list">${builtHtml}${emptySlotsHtml}</div>`;

  // 中央：敵人區
  const enemiesEl = document.getElementById('ui-enemies');
  enemiesEl.innerHTML = game.enemies.length === 0
    ? '<div class="enemy-empty">目前戰場沒有敵人 🕊️</div>'
    : game.enemies.map((e, i) => {
      const hpBarPct = Math.max(0, Math.min(100, (e.hp / e.maxHp) * 100));
      const highAtk = e.atk >= 4;
      const targetable = Boolean(uiState.targetMode);
      return `
        <div class="enemy-card ${highAtk ? 'high-atk' : ''} ${targetable ? 'targetable' : ''}"
             onmouseenter="startHoverPreview('enemy', ${i})"
             onmouseleave="cancelHoverPreview()"
             ontouchstart="startLongPressPreview('enemy', ${i})"
             ontouchend="cancelLongPressPreview()"
             ontouchmove="cancelLongPressPreview()"
             onclick="onEnemyCardClick(${i}, event)">
          <div class="enemy-head">
            <div class="enemy-title">👹 ${escapeHtml(e.name)}</div>
            ${e.stageLabel ? `<span class="enemy-stage">${escapeHtml(e.stageLabel)}</span>` : ''}
          </div>
          <div class="enemy-stats-big">
            <div class="enemy-stat-box">
              <span class="enemy-stat-label">HP</span>
              <span class="enemy-stat-num enemy-hp-num">${e.hp}</span>
            </div>
            <div class="enemy-stat-box">
              <span class="enemy-stat-label">攻擊</span>
              <span class="enemy-stat-num enemy-atk-num">${e.atk}</span>
            </div>
          </div>
          <div class="enemy-hp-bar"><div class="enemy-hp-fill" style="width:${hpBarPct}%"></div></div>
          <div class="enemy-actions">
            <button class="danger" ${game.str < 1 || game.gameOver || targetable ? 'disabled' : ''} onclick="attackEnemyWithStr(${i}, 1)">打 1</button>
            <button class="danger" ${game.str < e.hp || game.gameOver || targetable ? 'disabled' : ''} onclick="attackEnemyWithStr(${i}, ${e.hp})">擊殺(${e.hp})</button>
          </div>
        </div>
      `;
    }).join('');

  // 底部：手牌區
  const handEl = document.getElementById('ui-hand');
  handEl.classList.toggle('crowded', game.hand.length > 6);
  handEl.innerHTML = game.hand.length === 0
    ? '<div class="hand-empty">手牌已出完，請點擊右上方「結束回合」。</div>'
    : game.hand.map((c, idx) => {
      const meta = getTypeMeta(c.type);
      const isSelected = uiState.selectedHandUid === c.uid;
      const slotFull = c.type === 'building' && game.buildings.length >= maxSlots;
      const btnLabel = slotFull ? '建築格已滿' : (c.type === 'building' ? '建造' : '打出');
      return `
        <div class="hand-card ${meta.cls} ${isSelected ? 'selected' : ''} ${slotFull ? 'slot-full' : ''}"
             data-hand-uid="${c.uid}"
             onpointerdown="onHandCardPointerDown(${c.uid}, event)"
             onmouseenter="startHoverPreview('hand', ${c.uid})"
             onmouseleave="cancelHoverPreview()"
             ontouchstart="startLongPressPreview('hand', ${c.uid})"
             ontouchend="cancelLongPressPreview()"
             ontouchmove="cancelLongPressPreview()"
             onclick="onHandCardClick(${c.uid}, event)">
          <div>
            <div class="hand-card-top">
              <span class="type-icon" title="${meta.label}">${meta.icon}</span>
              ${idx < 9 ? `<span class="hand-card-key">${idx + 1}</span>` : ''}
            </div>
            <div class="hand-card-title">${escapeHtml(c.name)}</div>
            <div class="hand-card-tags">${meta.label} / ${escapeHtml((c.tags || []).join(' / '))}</div>
          </div>
          <div class="hand-card-desc">${escapeHtml(c.desc)}</div>
          ${isSelected ? `
            <button class="hand-card-play" ${game.gameOver || slotFull ? 'disabled' : ''} onclick="onPlaySelectedCard(${c.uid}, event)">
              ${btnLabel}
            </button>
          ` : ''}
        </div>
      `;
    }).join('');

  // 右欄：固定市場與動態市場
  document.getElementById('ui-fixed-market').innerHTML = game.fixedMarket.map((id, i) =>
    renderMarketCard(CARD_DEFS[id], 'fixed', i)
  ).join('');

  document.getElementById('ui-dynamic-market').innerHTML = game.dynamicRow.map((c, i) => {
    if (!c) return '<div class="market-card sold-out">已售罄</div>';
    return renderMarketCard(c, 'dynamic', i);
  }).join('');
}

function renderMarketCard(c, source, index) {
  const meta = getTypeMeta(c.type);
  const canAfford = !game.gameOver && game.gold >= c.costGold && game.food >= c.costFood;
  const shortage = getShortageText(c);
  const isSelected = uiState.selectedMarket && uiState.selectedMarket.source === source && uiState.selectedMarket.index === index;
  const key = `${source}-${index}`;

  return `
    <div class="market-card ${meta.cls} ${canAfford ? '' : 'unaffordable'} ${isSelected ? 'selected' : ''}"
         data-market-key="${key}"
         onmouseenter="startHoverPreview('${source}', ${index})"
         onmouseleave="cancelHoverPreview()"
         ontouchstart="startLongPressPreview('${source}', ${index})"
         ontouchend="cancelLongPressPreview()"
         ontouchmove="cancelLongPressPreview()"
         onclick="onMarketCardClick('${source}', ${index}, event)">
      <div class="market-row-top">
        <div class="market-title-wrap">
          <span class="type-icon" title="${meta.label}">${meta.icon}</span>
          <span class="market-title">${escapeHtml(c.name)}</span>
        </div>
        <div class="market-cost-badges ${canAfford ? 'can-buy' : ''}"
             ${canAfford ? `role="button" tabindex="0" title="點擊直接購買" onclick="onMarketCostClick('${source}', ${index}, event)"` : ''}>
          ${formatCostBadges(c)}
        </div>
      </div>
      <div class="market-desc">${escapeHtml(c.desc)}</div>
      ${(!canAfford && shortage) ? `<div class="market-shortage">${shortage}</div>` : ''}
      ${isSelected ? `
        <div class="market-expand-actions">
          <button ${canAfford ? '' : 'disabled'} onclick="onBuyMarketCard('${source}', ${index}, event)">
            ${canAfford ? '購買' : (shortage || '無法購買')}
          </button>
          <button class="secondary btn-sm" onclick="event.stopPropagation(); showCardPreview('${source}', ${index})">詳情</button>
        </div>
      ` : ''}
    </div>
  `;
}

// 啟動遊戲
initGame();
