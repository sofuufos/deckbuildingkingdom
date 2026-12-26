// ================= 日誌、互動視窗、動畫與畫面渲染 =================

const TYPE_META = {
  action: { icon: '⚡', label: '行動', cls: 'type-action' },
  building: { icon: '🏛️', label: '建築', cls: 'type-building' },
  situation: { icon: '🌀', label: '時局', cls: 'type-situation' },
  enemy: { icon: '👹', label: '敵人', cls: 'type-enemy' }
};

const KEYWORD_DEFS = {
  '嘲諷': '敵人在世界回合會優先攻擊擁有【嘲諷】的建築（含拆建築敵人），保護城堡與經濟建築。',
  '時局': '抽到時自動觸發；乾旱／飢荒會保留到回合結束才結算。',
  '軍事': '具備「軍事」標籤的建築可觸發緊急動員、皇家騎士團、軍械工坊等連動。',
  '經濟': '經濟產金建築（王國市集、繁榮小鎮）會享受當前人口提供的經濟乘數加成。',
  '徵兵': '打出武力牌時需消耗對應人口；花人口徵兵同時會降低經濟建築的人口乘數。',
  '精銳': '高階武力牌，需消耗 150–200 人口換取高單卡戰力。',
  '魔法': '無視敵人【虛體】減免，並受大法師梅林與奧術聖所加成。',
  '遠程': '無視敵人【虛體】減免。',
  '虛體': '每回合首次受到的武力傷害 -1（可降至 0，遠程與魔法無視此護盾）。',
  '拆建築': '無嘲諷建築時會優先攻擊非嘲諷建築，並造成 +1 額外傷害。',
  '蝕人口': '命中城堡時減少 50 人口（最低 0），會降低經濟乘數與徵兵額度。',
  '龍壓': '深淵魔龍每存活一回合攻擊 +1，並對城堡造成 1 穿透灼燒（無視嘲諷）。',
  '摧毀': '將卡牌永久移出本局遊戲，精簡牌庫提高抽牌品質。',
  '人口': '跨回合保留（有上限）。用於武力牌徵兵消耗，並為經濟建築提供 +0～+3 金幣乘數（遺物可達 +4）。'
};

let uiState = {
  selectedHandUid: null,
  selectedMarket: null, // { source, index }
  targetMode: null,     // { cardUid, cardName, dmg, opts }
  prevStats: null,
  eventQueue: [],
  suppressEventOverlay: false,
  pressTimer: null,
  longPressFired: false,
  dragJustFinished: false,
  activeDrag: null,
  animMode: (typeof localStorage !== 'undefined' && localStorage.getItem('dk_anim_mode')) || 'normal', // 'normal' | 'fast' | 'off'
  animQueueActive: false,
  skipAnimRequested: false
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

const GOLD_COIN_SVG = '<svg class="icon-coin" viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="#f0cb72" stroke="#b8862d" stroke-width="1.5"/><circle cx="10" cy="10" r="5.5" fill="none" stroke="#b8862d" stroke-width="1.1"/><rect x="8.8" y="6.8" width="2.4" height="6.4" rx="0.8" fill="#9c6b19"/></svg>';

function formatCostBadges(c, effCost = null) {
  const gold = effCost ? effCost.gold : (c.costGold || 0);
  const baseGold = c.costGold || 0;
  const popCost = typeof getEffectivePopCost === 'function' ? getEffectivePopCost(c) : (c.costPop || 0);
  const parts = [];
  if (gold > 0) {
    const cls = gold > baseGold ? 'cost-up' : (gold < baseGold ? 'cost-down' : '');
    parts.push(`<span class="cost-pill gold ${cls}">${GOLD_COIN_SVG}${gold}</span>`);
  }
  if (popCost > 0) {
    const reduced = popCost < (c.costPop || 0);
    parts.push(`<span class="cost-pill pop ${reduced ? 'cost-down' : ''}" title="打出時徵兵消耗人口">👥${popCost}</span>`);
  }
  return parts.join('') || '<span class="cost-pill">免費</span>';
}

function getShortageText(c) {
  if (typeof canBuyMarketCard === 'function') {
    const chk = canBuyMarketCard(c);
    return chk.ok ? '' : chk.reason;
  }
  if (game.gold < (c.costGold || 0)) return `缺 ${(c.costGold || 0) - game.gold} 金幣`;
  return '';
}

function cycleAnimMode() {
  const order = ['normal', 'fast', 'off'];
  const next = order[(order.indexOf(uiState.animMode) + 1) % order.length];
  uiState.animMode = next;
  try { localStorage.setItem('dk_anim_mode', next); } catch (_) {}
  updateAnimToggleBtn();
}

function updateAnimToggleBtn() {
  const btn = document.getElementById('btn-anim-mode');
  if (!btn) return;
  const labels = { normal: '動畫：正常', fast: '動畫：快速', off: '動畫：關閉' };
  btn.textContent = labels[uiState.animMode] || '動畫：正常';
}

function getAnimDelay(ms) {
  if (uiState.animMode === 'off' || uiState.skipAnimRequested) return 0;
  if (uiState.animMode === 'fast') return Math.round(ms * 0.4);
  return ms;
}

function spawnFloatingTextAtRect(r, text, cls = '') {
  if (!r || uiState.animMode === 'off' || uiState.skipAnimRequested) return;
  const fxLayer = document.getElementById('ui-fx-layer');
  if (!fxLayer) return;
  if (!r.width && !r.height) return;
  const div = document.createElement('div');
  div.className = `fx-float ${cls}`;
  div.textContent = text;
  div.style.left = `${r.left + r.width / 2}px`;
  div.style.top = `${r.top + Math.min(28, r.height * 0.35)}px`;
  fxLayer.appendChild(div);
  setTimeout(() => div.remove(), uiState.animMode === 'fast' ? 420 : 820);
}

function spawnFloatingText(targetEl, text, cls = '') {
  if (!targetEl) return;
  spawnFloatingTextAtRect(targetEl.getBoundingClientRect(), text, cls);
}

function spawnDeathGhost(el, dieClass) {
  if (!el || uiState.animMode === 'off' || uiState.skipAnimRequested) return;
  const fxLayer = document.getElementById('ui-fx-layer');
  if (!fxLayer) return;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return;
  const ghost = el.cloneNode(true);
  ghost.removeAttribute('onclick');
  ghost.removeAttribute('oncontextmenu');
  ghost.removeAttribute('ontouchstart');
  ghost.removeAttribute('ontouchend');
  ghost.removeAttribute('ontouchmove');
  ghost.style.position = 'fixed';
  ghost.style.left = `${r.left}px`;
  ghost.style.top = `${r.top}px`;
  ghost.style.width = `${r.width}px`;
  ghost.style.height = `${r.height}px`;
  ghost.style.margin = '0';
  ghost.style.pointerEvents = 'none';
  ghost.style.zIndex = '94';
  ghost.classList.add(dieClass);
  fxLayer.appendChild(ghost);
  setTimeout(() => ghost.remove(), uiState.animMode === 'fast' ? 220 : 380);
}

function triggerEnemyHitFx(enemyUid, dmg, killed, enemy) {
  if (uiState.animMode === 'off') return;
  const el = document.querySelector(`[data-enemy-uid="${enemyUid}"]`);
  if (!el) return;
  const rect = el.getBoundingClientRect();
  el.classList.remove('enemy-hit');
  void el.offsetWidth;
  el.classList.add('enemy-hit');
  spawnFloatingTextAtRect(rect, dmg > 0 ? `-${dmg}` : '格擋', dmg > 0 ? 'dmg' : 'dmg-bld');
  if (killed) {
    spawnDeathGhost(el, 'enemy-die');
    const rewards = [];
    if (enemy.rewardGold) rewards.push(`+${enemy.rewardGold}金`);
    if (enemy.rewardFood) rewards.push(`+${enemy.rewardFood}糧`);
    if (enemy.rewardHp) rewards.push(`+${enemy.rewardHp}HP`);
    if (rewards.length) {
      setTimeout(() => spawnFloatingTextAtRect(rect, rewards.join(' '), 'reward'), 120);
    }
  }
}

function triggerCastleHitFx(enemyUid, dmg, isBreath = false) {
  if (uiState.animMode === 'off') return;
  const enemyEl = document.querySelector(`[data-enemy-uid="${enemyUid}"]`);
  if (enemyEl) {
    enemyEl.classList.remove('enemy-lunge');
    void enemyEl.offsetWidth;
    enemyEl.classList.add('enemy-lunge');
  }
  const hpEl = document.getElementById('res-hp');
  if (hpEl) {
    hpEl.classList.remove('castle-hit');
    void hpEl.offsetWidth;
    hpEl.classList.add('castle-hit');
    spawnFloatingText(hpEl, isBreath ? `龍息 -${dmg}` : `-${dmg}`, 'dmg-castle');
  }
}

function triggerBuildingHitFx(enemyUid, buildingUid, dmg, destroyed, bldName) {
  if (uiState.animMode === 'off') return;
  const enemyEl = document.querySelector(`[data-enemy-uid="${enemyUid}"]`);
  if (enemyEl) {
    enemyEl.classList.remove('enemy-lunge');
    void enemyEl.offsetWidth;
    enemyEl.classList.add('enemy-lunge');
  }
  const bldEl = document.querySelector(`[data-building-uid="${buildingUid}"]`);
  if (bldEl) {
    const rect = bldEl.getBoundingClientRect();
    bldEl.classList.remove('building-hit');
    void bldEl.offsetWidth;
    bldEl.classList.add('building-hit');
    spawnFloatingTextAtRect(rect, destroyed ? `-${dmg} 摧毀!` : `-${dmg}`, 'dmg-bld');
    if (destroyed) {
      spawnDeathGhost(bldEl, 'building-die');
    }
  }
}

function playWorldTurnAnimations(onComplete) {
  const enemiesSnapshot = [...game.enemies];
  const executeOne = (enemy) => {
    const effAtk = Math.max(0, enemy.atk - (enemy.tempAtkDebuff || 0));
    const target = chooseEnemyTarget(enemy);
    applySingleEnemyAttack(enemy, effAtk, target);
  };

  if (enemiesSnapshot.length === 0 || uiState.animMode === 'off') {
    for (const enemy of enemiesSnapshot) {
      if (game.hp <= 0) break;
      executeOne(enemy);
    }
    onComplete();
    return;
  }

  uiState.animQueueActive = true;
  uiState.skipAnimRequested = false;

  const onSkipClick = () => {
    if (uiState.animQueueActive) uiState.skipAnimRequested = true;
  };
  document.addEventListener('pointerdown', onSkipClick, { capture: true, once: true });

  let idx = 0;
  const step = () => {
    if (uiState.skipAnimRequested || game.hp <= 0 || idx >= enemiesSnapshot.length) {
      while (idx < enemiesSnapshot.length && game.hp > 0) {
        executeOne(enemiesSnapshot[idx++]);
      }
      uiState.animQueueActive = false;
      uiState.skipAnimRequested = false;
      document.removeEventListener('pointerdown', onSkipClick, { capture: true });
      render();
      onComplete();
      return;
    }

    executeOne(enemiesSnapshot[idx++]);
    render();
    setTimeout(step, getAnimDelay(380));
  };

  setTimeout(step, getAnimDelay(120));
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

let pendingTrashCtx = null;

function openTrashModal(opts = null) {
  const cfg = (typeof opts === 'object' && opts !== null)
    ? opts
    : { excludeUid: opts };
  const excludeUid = cfg.excludeUid ?? null;

  const candidates = [
    ...game.hand.map(c => ({ zone: 'hand', card: c })),
    ...game.discard.map(c => ({ zone: 'discard', card: c }))
  ].filter(({ card }) => excludeUid === null || card.uid !== excludeUid);

  if (candidates.length === 0) {
    if (typeof cfg.onSkip === 'function') cfg.onSkip();
    return;
  }

  pendingTrashCtx = cfg;
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'false';

  const html = candidates.map(({ zone, card }) => {
    const meta = getTypeMeta(card.type);
    return `
      <div class="modal-card ${meta.cls}">
        <div>
          <div style="font-weight:800;font-size:0.9em;">${meta.icon} ${escapeHtml(card.name)}</div>
          <div style="font-size:0.74em;color:var(--muted);margin:2px 0;">${zone === 'hand' ? '手牌' : '棄牌堆'}｜${escapeHtml((card.tags || []).join(' / '))}</div>
          <div style="font-size:0.74em;line-height:1.3;">${escapeHtml(card.desc)}</div>
        </div>
        <button class="danger" onclick="confirmTrash('${zone}', ${card.uid})">摧毀</button>
      </div>
    `;
  }).join('');

  openModal(
    cfg.title || '選擇摧毀至多 1 張牌',
    cfg.desc || '將選中的牌永久移出本局遊戲。',
    html,
    `<button class="secondary" onclick="skipTrash()">跳過不摧毀</button>`
  );
}

function confirmTrash(zone, uid) {
  const ctx = pendingTrashCtx;
  pendingTrashCtx = null;
  const arr = zone === 'hand' ? game.hand : game.discard;
  const idx = arr.findIndex(c => c.uid === uid);
  let removed = null;
  if (idx !== -1) {
    [removed] = arr.splice(idx, 1);
    game.trash.push(removed);
    log(`摧毀了【${removed.name}】。`, 'log-good');
  }
  closeModal();
  if (removed) {
    if (ctx && typeof ctx.onTrash === 'function') ctx.onTrash(removed);
    else if (typeof onTrashCardEffect === 'function') onTrashCardEffect();
  }
  render();
}

function skipTrash() {
  const ctx = pendingTrashCtx;
  pendingTrashCtx = null;
  closeModal();
  if (ctx && typeof ctx.onSkip === 'function') ctx.onSkip();
  render();
}

let pendingFoodChoice = null;

function openFoodChoiceModal(opts) {
  pendingFoodChoice = opts;
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'false';

  const rPop = opts.reserveConsume * opts.perFood;
  const fPop = opts.fullConsume * opts.perFood;
  const html = `
    <div class="modal-card type-building">
      <div>
        <div style="font-weight:800;">🛡️ 保留 ${opts.famineNeed} 糧食防飢荒</div>
        <div style="font-size:0.8em;color:var(--muted);margin-top:4px;">改消耗 ${opts.reserveConsume} 糧食 → 額外 +${rPop} 人口（避免回合結束城堡 -2 HP）</div>
      </div>
      <button onclick="resolveFoodChoice(${opts.reserveConsume})">保留防飢荒</button>
    </div>
    <div class="modal-card type-action">
      <div>
        <div style="font-weight:800;">👥 全部轉為人口</div>
        <div style="font-size:0.8em;color:var(--muted);margin-top:4px;">消耗 ${opts.fullConsume} 糧食 → 額外 +${fPop} 人口（若不再產糧將承受飢荒）</div>
      </div>
      <button class="danger" onclick="resolveFoodChoice(${opts.fullConsume})">全部轉換</button>
    </div>
  `;
  openModal(
    `${opts.sourceName}：乾旱／飢荒警告`,
    `本回合尚有 ${opts.famineNeed} 張「乾旱／飢荒」待結算，請決定要保留糧食或全數轉為人口。`,
    html,
    ''
  );
}

function resolveFoodChoice(amount) {
  const ctx = pendingFoodChoice;
  pendingFoodChoice = null;
  closeModal();
  if (ctx && typeof ctx.onChoose === 'function') ctx.onChoose(amount);
}

function openRoyalShopModal() {
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'true';

  const curLv = game.castleLevel || 1;
  const curInfo = getCastleInfo(curLv);
  const pureChk = getCastleUpgradeInfo(false);
  const popChk = getCastleUpgradeInfo(true);

  let castleHtml = '';
  if (pureChk.maxed) {
    castleHtml = `
      <div class="royal-upgrade-card">
        <div class="royal-card-title">🏰 城堡：${escapeHtml(curInfo.name)} Lv.${curLv}（已滿級）</div>
        <div class="royal-card-desc">建築格 ${curInfo.slots} 格｜基礎人口上限 ${curInfo.popCap}｜每回合開始 +1 糧食</div>
      </div>
    `;
  } else {
    const discountNote = pureChk.discount > 0 ? `<span class="cost-pill cost-down">築城折扣 -${pureChk.discount} 金</span>` : '';
    castleHtml = `
      <div class="royal-upgrade-card">
        <div class="royal-card-head">
          <div class="royal-card-title">🏰 城堡升級：${escapeHtml(curInfo.name)} Lv.${curLv} → ${escapeHtml(pureChk.info.name)} Lv.${pureChk.nextLevel}</div>
          ${discountNote}
        </div>
        <div class="royal-card-desc">${escapeHtml(pureChk.info.rewardDesc)}</div>
        <div class="royal-upgrade-btns">
          <button ${pureChk.canUpgrade ? '' : 'disabled'} onclick="onUpgradeCastleClick(false)">
            🪙 純金升級（${pureChk.goldCost} 金）${pureChk.canUpgrade ? '' : `｜${pureChk.reason}`}
          </button>
          <button class="secondary" ${popChk.canUpgrade ? '' : 'disabled'} onclick="onUpgradeCastleClick(true)">
            👥 徵工折抵（${popChk.goldCost} 金 + ${popChk.popCost} 人口）${popChk.canUpgrade ? '' : `｜${popChk.reason}`}
          </button>
        </div>
      </div>
    `;
  }

  const renderSink = (s) => {
    const chk = canBuyGoldSink(s.id);
    const owned = !s.repeatable && hasRelic(s.id);
    return `
      <div class="modal-card ${s.category === 'merc' ? 'type-enemy' : 'type-situation'} ${owned ? 'owned-relic' : ''}">
        <div>
          <div class="royal-card-head">
            <span style="font-weight:800;font-size:0.9em;">${s.icon} ${escapeHtml(s.name)}</span>
            <span class="cost-pill gold">${GOLD_COIN_SVG}${s.costGold}</span>
          </div>
          <div style="font-size:0.74em;line-height:1.35;margin-top:4px;color:var(--muted);">${escapeHtml(s.desc)}</div>
        </div>
        <button class="${s.category === 'merc' ? 'danger' : ''}" ${chk.ok ? '' : 'disabled'} onclick="onBuyGoldSinkClick('${s.id}')">
          ${owned ? '已擁有' : (chk.ok ? (s.category === 'merc' ? '雇傭' : '購買') : chk.reason)}
        </button>
      </div>
    `;
  };

  const mercsHtml = GOLD_SINKS.filter(s => s.category === 'merc').map(renderSink).join('');
  const relicsHtml = GOLD_SINKS.filter(s => s.category === 'relic').map(renderSink).join('');

  const html = `
    <div style="width:100%;display:flex;flex-direction:column;gap:10px;">
      ${castleHtml}
      <div class="section-label" style="margin:2px 0 0;">⚔️ 傭兵團（即時戰力，可重複購買）</div>
      <div class="modal-options royal-grid-2">${mercsHtml}</div>
      <div class="section-label" style="margin:2px 0 0;">👑 王室遺物（永久強化，限購 1 次）</div>
      <div class="modal-options royal-grid-3">${relicsHtml}</div>
    </div>
  `;

  openModal(
    `👑 王室法令（持有 ${game.gold} 金幣 / ${game.pop} 人口）`,
    '跨回合儲存的金幣可用於城堡升級、雇傭兵團與購買永久遺物。',
    html,
    `<button class="secondary" onclick="closeModal()">關閉</button>`
  );
}

function onUpgradeCastleClick(usePopDiscount) {
  const ok = upgradeCastle(usePopDiscount);
  if (ok) openRoyalShopModal();
}

function onBuyGoldSinkClick(sinkId) {
  const ok = buyGoldSink(sinkId);
  if (ok) {
    if (sinkId.startsWith('merc_')) closeModal();
    else openRoyalShopModal();
  }
}

let pendingTargetOpts = {};

function openTargetEnemyModal(dmg, sourceName, opts = {}) {
  pendingTargetOpts = opts || {};
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'false';

  const html = game.enemies.map((e, i) => `
    <div class="modal-card type-enemy">
      <div>
        <div style="font-weight:800;">👹 ${escapeHtml(e.name)}</div>
        <div style="font-size:0.85em;color:#ff9aa2;margin-top:4px;">HP ${e.hp}/${e.maxHp} ｜ 攻 ${e.atk}</div>
      </div>
      <button class="danger" onclick="confirmTargetEnemy(${i}, ${dmg}, '${escapeHtml(sourceName)}')">造成 ${dmg} 傷害</button>
    </div>
  `).join('');
  openModal(`${sourceName}：選擇攻擊目標`, '', html, '');
}

function confirmTargetEnemy(idx, dmg, sourceName) {
  closeModal();
  const opts = { ...pendingTargetOpts, sourceName };
  const killed = damageEnemy(idx, dmg, opts);
  if (killed && opts.drawOnKill) {
    drawCards(1);
    log(`${sourceName} 擊殺敵人：抽 1 張牌！`, 'log-good');
    resolveSituationsInHand();
    render();
  }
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

function openMarketDeckViewer() {
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'true';

  const sortByName = (list) => [...list].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  const renderList = (list, emptyMsg) => {
    if (list.length === 0) return `<div style="color:var(--muted);font-size:0.88em;margin-bottom:8px;">${emptyMsg}</div>`;
    return `<div class="modal-options" style="margin-bottom:10px;">${sortByName(list).map(c => {
      const meta = getTypeMeta(c.type);
      return `
        <div class="modal-card ${meta.cls}">
          <div>
            <div style="font-weight:800;font-size:0.9em;">${meta.icon} ${escapeHtml(c.name)}</div>
            <div style="margin:3px 0;">${formatCostBadges(c)}</div>
            <div style="font-size:0.72em;color:var(--muted);margin:2px 0;">${meta.label} / ${escapeHtml((c.tags || []).join(' / '))}</div>
            <div style="font-size:0.74em;line-height:1.3;">${escapeHtml(c.desc)}</div>
          </div>
        </div>
      `;
    }).join('')}</div>`;
  };

  const deckCount = game.marketDeck.length;
  const discardList = game.marketDiscard || [];
  const html = `
    <div style="width:100%;">
      <div class="section-label" style="margin-top:0;">市場牌庫（${deckCount} 張，依卡名排序）</div>
      ${renderList(game.marketDeck, '市場牌庫目前已空，下次刷新將重洗棄牌堆。')}
      <div class="section-label">市場棄牌堆（${discardList.length} 張）</div>
      ${renderList(discardList, '尚未有刷新棄除的市場卡。')}
    </div>
  `;

  openModal(
    `市場牌庫清單（牌庫 ${deckCount} / 棄牌 ${discardList.length}）`,
    '唯讀檢視，不顯示實際抽牌順序。',
    html,
    `<button class="secondary" onclick="closeModal()">關閉</button>`
  );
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
  hideCardPreview();
  if (event) event.stopPropagation();
  if (game.gameOver) return;
  const card = game.hand.find(c => c.uid === uid);
  if (!card) return;

  if (card.type === 'building' && game.buildings.length >= getMaxSlots()) {
    return;
  }

  const popCost = typeof getEffectivePopCost === 'function' ? getEffectivePopCost(card) : (card.costPop || 0);
  if (card.type === 'action' && popCost > 0 && game.pop < popCost) {
    return;
  }

  // 火球術在 2 名以上敵人時進入中央戰場選目標模式
  if (card.id === 'fireball' && game.enemies.length > 1) {
    const dmg = 4 + (game.magicBonus || 0);
    uiState.selectedHandUid = null;
    uiState.targetMode = {
      cardUid: card.uid,
      cardName: card.name,
      dmg,
      opts: { ignoreArmor: true, drawOnKill: true, sourceName: card.name }
    };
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
  const popCost = typeof getEffectivePopCost === 'function' ? getEffectivePopCost(card) : (card.costPop || 0);
  const popLack = card.type === 'action' && popCost > 0 && game.pop < popCost;
  const blocked = slotFull || popLack;
  const blockMsg = slotFull ? '建築格已滿，無法建造' : (popLack ? `人口不足（需 ${popCost}）` : '');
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
    slotFull: blocked,
    blockMsg,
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
        cancelLongPressPreview();
        hideCardPreview();

        const rect = drag.el.getBoundingClientRect();
        const ghost = drag.el.cloneNode(true);
        // 移除複製節點上的內嵌按鈕與事件屬性
        ghost.querySelectorAll('.hand-card-actions, .hand-card-play').forEach(b => b.remove());
        ghost.classList.remove('selected');
        ghost.classList.add('drag-ghost-card');
        ghost.removeAttribute('oncontextmenu');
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
          hint.textContent = drag.slotFull ? (drag.blockMsg || '無法打出') : '↑ 繼續向上拖曳出牌';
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
        drag.hint.textContent = drag.blockMsg || '無法打出';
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
        if (latestEl) latestEl.textContent = drag.blockMsg || '無法打出！';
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

function showEnemyTraitInfo(kw, enemyIdx) {
  const e = game.enemies[enemyIdx];
  if (!kw) {
    if (e) showCardPreview('enemy', enemyIdx);
    return;
  }
  const kwDesc = KEYWORD_DEFS[kw];
  if (!kwDesc) {
    if (e) showCardPreview('enemy', enemyIdx);
    return;
  }
  const previewCard = document.getElementById('ui-preview-card');
  const overlay = document.getElementById('ui-preview-overlay');
  if (!previewCard || !overlay) return;

  previewCard.className = 'preview-card type-enemy';
  previewCard.innerHTML = `
    <div class="preview-head">
      <h3 class="preview-title">⚠️ ${escapeHtml(kw)}</h3>
      <span class="preview-type-badge">${e ? (e.isDragon ? '🐉 ' : '👹 ') + escapeHtml(e.name) : '敵人特性'}</span>
    </div>
    <div class="preview-desc" style="margin-top:6px;">${escapeHtml(kwDesc)}</div>
    ${e ? `
      <div class="preview-stats" style="margin-top:8px;">
        <span class="cost-pill" style="color:#ff9aa2;">HP ${e.hp}/${e.maxHp}</span>
        <span class="cost-pill" style="color:#f7b774;">攻擊 ${Math.max(0, e.atk - (e.tempAtkDebuff || 0))}</span>
        ${e.stageLabel ? `<span class="cost-pill">${escapeHtml(e.stageLabel)}</span>` : ''}
      </div>
      <div class="preview-keywords" style="margin-top:8px;"><div><strong>${escapeHtml(e.name)}：</strong>${escapeHtml(e.desc)}</div></div>
    ` : ''}
    <div class="preview-hint">點擊任意處關閉</div>
  `;
  overlay.classList.add('open');
}

function onEnemyTraitClick(kw, enemyIdx, event) {
  if (uiState.targetMode) {
    onEnemyCardClick(enemyIdx, null);
    return;
  }
  if (event) event.stopPropagation();
  hideCardPreview();
  showEnemyTraitInfo(kw, enemyIdx);
}

function onEnemyCardClick(enemyIdx, event) {
  if (uiState.longPressFired) {
    uiState.longPressFired = false;
    return;
  }
  if (event && event.target.closest('button')) return;

  if (uiState.targetMode) {
    const { cardUid, dmg, opts } = uiState.targetMode;
    const idx = game.hand.findIndex(c => c.uid === cardUid);
    uiState.targetMode = null;
    document.body.classList.remove('target-mode');
    if (idx !== -1) {
      const [card] = game.hand.splice(idx, 1);
      game.discard.push(card);
      log(`打出行動：${card.name}`);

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

      const killed = damageEnemy(enemyIdx, dmg, opts || { ignoreArmor: true, sourceName: card.name });
      if (killed && opts && opts.drawOnKill) {
        drawCards(1);
        log(`${card.name} 擊殺敵人：抽 1 張牌！`, 'log-good');
      }
      resolveSituationsInHand();
    }
    render();
  }
}

function onMarketCardClick(source, index, event) {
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
  const chk = canBuyMarketCard(def);
  if (!chk.ok) return;
  event.stopPropagation();
  onBuyMarketCard(source, index, event);
}

function onRefreshMarketCard(index, event) {
  if (event) event.stopPropagation();
  if (game.gameOver) return;
  const ok = refreshMarketSlot(index);
  if (ok && uiState.selectedMarket && uiState.selectedMarket.source === 'dynamic' && uiState.selectedMarket.index === index) {
    uiState.selectedMarket = null;
    render();
  }
}

function onBuyMarketCard(source, index, event) {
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

// ================= 卡牌大圖預覽（右鍵 / 長按 / 點擊詳情） =================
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

// ================= 資源說明與牌組標籤統計 =================
const RESOURCE_INFO = {
  hp: {
    icon: '🏰',
    title: '城堡生命值與等級',
    carry: '跨回合持續保留',
    carryColor: 'var(--food)',
    desc: '城堡等級決定建築格上限與基礎人口上限：Lv.1 石堡（2 格／400 人）→ Lv.2 要塞（3 格／600 人，15 金或 10 金+100 人）→ Lv.3 王都（4 格／800 人，24 金或 19 金+100 人，每回合 +1 糧）。可於右上方「👑 王室」按鈕升級。'
  },
  gold: {
    icon: '🪙',
    title: '金幣',
    carry: '跨回合保留',
    carryColor: 'var(--gold)',
    desc: '金幣可跨回合累積儲存。除了購買與刷新市場卡牌（市場僅收金幣），也可前往右上方「👑 王室」用於升級城堡（15/24 金）、雇傭傭兵團（16/22 金）與購買永久遺物（18–20 金）。'
  },
  food: {
    icon: '🌾',
    title: '糧食',
    carry: '不跨回合保留（歸零）',
    carryColor: 'var(--str)',
    desc: '原料資源，不進市場買賣、無維持費。只能透過卡牌效果（如拓荒民團、屯田官、徵募流民）轉為人口，或在回合結束化解「乾旱／飢荒」。未消耗的糧食於回合結束歸零。'
  },
  str: {
    icon: '⚔️',
    title: '武力',
    carry: '不跨回合保留（歸零）',
    carryColor: 'var(--str)',
    desc: '用於攻擊場上敵人。回合結束時未用完的武力歸零。對具備【虛體】的敵人，每回合首次武力傷害 -1（遠程與魔法無視）。'
  },
  pop: {
    icon: '👥',
    title: '人口與經濟乘數',
    carry: '跨回合保留（受上限限制）',
    carryColor: 'var(--pop)',
    desc: '兩大用途：① 打出武力牌時消耗人口（徵兵：普通 50／英雄 75／精銳 150–200）。② 為純經濟產金建築（王國市集、繁榮小鎮）提供金幣乘數：0–99 → +0｜100–299 → +1｜300–499 → +2｜500+ → +3（持有「黃金冠冕」於 700+ 解鎖 +4）。花人口徵兵會同時降低乘數，形成軍經取捨！'
  }
};

function showResourceInfo(key) {
  const info = RESOURCE_INFO[key];
  if (!info) return;
  const previewCard = document.getElementById('ui-preview-card');
  const overlay = document.getElementById('ui-preview-overlay');
  if (!previewCard || !overlay) return;

  previewCard.className = 'preview-card type-situation';
  const iconHtml = key === 'gold' ? GOLD_COIN_SVG : info.icon;
  previewCard.innerHTML = `
    <div class="preview-head">
      <h3 class="preview-title" style="display:flex;align-items:center;gap:6px;">${iconHtml} ${escapeHtml(info.title)}</h3>
    </div>
    <div class="preview-stats">
      <span class="cost-pill" style="color:${info.carryColor};border-color:${info.carryColor};">${escapeHtml(info.carry)}</span>
    </div>
    <div class="preview-desc">${escapeHtml(info.desc)}</div>
    <div class="preview-hint">點擊任意處關閉</div>
  `;
  overlay.classList.add('open');
}

function computeOwnedTagStats() {
  const zones = [
    game.deck || [],
    game.hand || [],
    game.discard || [],
    game.buildings || []
  ];
  const map = new Map();
  let totalCards = 0;

  for (const list of zones) {
    totalCards += list.length;
    for (const c of list) {
      const tags = (c.tags && c.tags.length) ? c.tags : ['無標籤'];
      for (const tag of tags) {
        if (!map.has(tag)) {
          map.set(tag, { tag, total: 0 });
        }
        map.get(tag).total += 1;
      }
    }
  }

  const rows = [...map.values()].sort((a, b) => b.total - a.total || a.tag.localeCompare(b.tag, 'zh-Hant'));
  return { rows, totalCards };
}

function renderDeckTagStats() {
  const listEl = document.getElementById('ui-deck-tags-list');
  if (!listEl) return;
  const { rows } = computeOwnedTagStats();
  if (rows.length === 0) {
    listEl.innerHTML = '<span style="color:var(--muted);font-size:0.72em;">目前無卡牌</span>';
    return;
  }
  const top3 = rows.slice(0, 3);
  listEl.innerHTML = top3.map(r =>
    `<span class="tag-stat-pill">${escapeHtml(r.tag)} <strong>${r.total}</strong></span>`
  ).join('');
}

function openTagStatsModal() {
  const actionsEl = document.getElementById('ui-modal-actions');
  actionsEl.dataset.dismissible = 'true';
  const { rows, totalCards } = computeOwnedTagStats();
  const html = rows.length
    ? `<div class="tag-stats-modal-list">${rows.map(r =>
        `<span class="tag-stat-pill">${escapeHtml(r.tag)} <strong>${r.total}</strong></span>`
      ).join('')}</div>`
    : '<span style="color:var(--muted);font-size:0.88em;">目前無卡牌</span>';

  openModal(
    `牌組標籤統計（共 ${totalCards} 張）`,
    '涵蓋牌庫、手牌、棄牌堆與建築區所有持有卡牌（不含已摧毀），依數量由高至低排序。',
    html,
    `<button class="secondary" onclick="closeModal()">關閉</button>`
  );
}

// ================= 主渲染函式 =================
function render() {
  const maxSlots = getMaxSlots();
  const pop = getEffectivePop();
  const popCap = getPopCap();
  const ecoBonus = getEcoBonus();

  // 狀態列數值
  document.getElementById('ui-turn').textContent = game.turn;
  document.getElementById('ui-world-left').textContent = game.worldDeck.length;
  const topWorld = game.worldDeck[game.worldDeck.length - 1];
  document.getElementById('ui-world-stage').textContent = topWorld ? topWorld.stageLabel : '已清空';

  const lvEl = document.getElementById('ui-castle-lv');
  if (lvEl) lvEl.textContent = `Lv.${game.castleLevel || 1}`;
  document.getElementById('ui-hp').textContent = game.hp;
  const hpMaxEl = document.getElementById('ui-hp-max');
  if (hpMaxEl) hpMaxEl.textContent = game.maxHp;
  const hpPct = Math.max(0, Math.min(100, (game.hp / game.maxHp) * 100));
  const hpBar = document.getElementById('ui-hp-bar');
  hpBar.style.width = `${hpPct}%`;
  hpBar.classList.toggle('low', game.hp <= 10);

  document.getElementById('ui-pop').textContent = pop;
  const popCapEl = document.getElementById('ui-pop-cap');
  if (popCapEl) popCapEl.textContent = popCap;
  const ecoEl = document.getElementById('ui-eco-bonus');
  if (ecoEl) {
    ecoEl.textContent = `經+${ecoBonus}`;
    ecoEl.classList.toggle('zero', ecoBonus === 0);
  }
  const slotEl = document.getElementById('ui-slots');
  if (slotEl) slotEl.textContent = `${game.buildings.length}/${maxSlots}`;
  document.getElementById('ui-slot-badge').textContent = `${game.buildings.length}/${maxSlots} 格`;
  document.getElementById('ui-gold').textContent = game.gold;
  document.getElementById('ui-food').textContent = game.food;
  document.getElementById('ui-str').textContent = game.str;

  // 王室法令按鈕：若目前買得起任一升級／傭兵／遺物則高亮提示
  const royalBtn = document.getElementById('btn-royal-shop');
  if (royalBtn) {
    const canAnyUpgrade = getCastleUpgradeInfo(false).canUpgrade || getCastleUpgradeInfo(true).canUpgrade;
    const canAnySink = GOLD_SINKS.some(s => canBuyGoldSink(s.id).ok);
    royalBtn.classList.toggle('ready', canAnyUpgrade || canAnySink);
  }

  // 遺物列顯示
  const relicsBar = document.getElementById('ui-relics-bar');
  if (relicsBar) {
    const owned = GOLD_SINKS.filter(s => s.category === 'relic' && hasRelic(s.id));
    if (owned.length === 0) {
      relicsBar.hidden = true;
      relicsBar.innerHTML = '';
    } else {
      relicsBar.hidden = false;
      relicsBar.innerHTML = owned.map(r =>
        `<span class="relic-chip" title="${escapeHtml(r.desc)}">${r.icon} ${escapeHtml(r.name)}</span>`
      ).join('');
    }
  }

  renderDeckTagStats();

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
         data-building-uid="${b.uid}"
         oncontextmenu="event.preventDefault(); showCardPreview('building', ${b.uid})"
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
      const effAtk = Math.max(0, e.atk - (e.tempAtkDebuff || 0));
      const highAtk = effAtk >= 4;
      const targetable = Boolean(uiState.targetMode);
      const traits = [];
      if (e.targetPref === 'building') traits.push({ key: '拆建築', label: '拆建築' });
      if (e.popDamageOnCastle) traits.push({ key: '蝕人口', label: '蝕人口' });
      if (e.armor) traits.push({ key: '虛體', label: e.armorLeft > 0 ? `虛體(${e.armorLeft})` : '虛體(破)' });
      if (e.isDragon) traits.push({ key: '龍壓', label: '龍壓' });
      const killCost = e.hp + (e.armorLeft || 0);
      const traitsHtml = traits.length
        ? `<div class="enemy-traits">${traits.map(t =>
            `<button type="button" class="enemy-stage enemy-trait-btn" onclick="onEnemyTraitClick('${t.key}', ${i}, event)" title="點擊查看【${t.key}】詳細說明">${escapeHtml(t.label)}</button>`
          ).join('')}</div>`
        : (e.stageLabel
          ? `<button type="button" class="enemy-stage enemy-trait-btn" onclick="onEnemyTraitClick('', ${i}, event)" title="點擊查看敵人詳細資訊">${escapeHtml(e.stageLabel)}</button>`
          : '');
      return `
        <div class="enemy-card ${highAtk ? 'high-atk' : ''} ${targetable ? 'targetable' : ''}"
             data-enemy-uid="${e.uid}"
             oncontextmenu="event.preventDefault(); showCardPreview('enemy', ${i})"
             ontouchstart="startLongPressPreview('enemy', ${i})"
             ontouchend="cancelLongPressPreview()"
             ontouchmove="cancelLongPressPreview()"
             onclick="onEnemyCardClick(${i}, event)">
          <div class="enemy-head">
            <div class="enemy-title">${e.isDragon ? '🐉' : '👹'} ${escapeHtml(e.name)}</div>
            ${traitsHtml}
          </div>
          <div class="enemy-stats-big">
            <div class="enemy-stat-box">
              <span class="enemy-stat-label">HP</span>
              <span class="enemy-stat-num enemy-hp-num">${e.hp}</span>
            </div>
            <div class="enemy-stat-box">
              <span class="enemy-stat-label">攻擊</span>
              <span class="enemy-stat-num enemy-atk-num">${effAtk}</span>
            </div>
          </div>
          <div class="enemy-hp-bar"><div class="enemy-hp-fill" style="width:${hpBarPct}%"></div></div>
          <div class="enemy-actions">
            <button class="danger" ${game.str < 1 || game.gameOver || targetable ? 'disabled' : ''} onclick="attackEnemyWithStr(${i}, 1)">打 1</button>
            <button class="danger" ${game.str < killCost || game.gameOver || targetable ? 'disabled' : ''} onclick="attackEnemyWithStr(${i}, ${killCost})">擊殺(${killCost})</button>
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
      const popCost = typeof getEffectivePopCost === 'function' ? getEffectivePopCost(c) : (c.costPop || 0);
      const popLack = c.type === 'action' && popCost > 0 && game.pop < popCost;
      const blocked = slotFull || popLack;
      const btnLabel = slotFull ? '建築格已滿' : (popLack ? `缺 ${popCost - game.pop} 人` : (c.type === 'building' ? '建造' : '打出'));
      const levyBadge = popCost > 0
        ? `<span class="hand-levy-pill ${popLack ? 'lack' : ''} ${popCost < (c.costPop || 0) ? 'cost-down' : ''}" title="徵兵消耗人口">👥${popCost}</span>`
        : '';
      return `
        <div class="hand-card ${meta.cls} ${isSelected ? 'selected' : ''} ${blocked ? 'slot-full' : ''}"
             data-hand-uid="${c.uid}"
             onpointerdown="onHandCardPointerDown(${c.uid}, event)"
             oncontextmenu="event.preventDefault(); showCardPreview('hand', ${c.uid})"
             ontouchstart="startLongPressPreview('hand', ${c.uid})"
             ontouchend="cancelLongPressPreview()"
             ontouchmove="cancelLongPressPreview()"
             onclick="onHandCardClick(${c.uid}, event)">
          <div>
            <div class="hand-card-top">
              <span class="type-icon" title="${meta.label}">${meta.icon}</span>
              <span style="display:inline-flex;align-items:center;gap:3px;">
                ${levyBadge}
                ${idx < 9 ? `<span class="hand-card-key">${idx + 1}</span>` : ''}
              </span>
            </div>
            <div class="hand-card-title">${escapeHtml(c.name)}</div>
            <div class="hand-card-tags">${meta.label} / ${escapeHtml((c.tags || []).join(' / '))}</div>
          </div>
          <div class="hand-card-desc">${escapeHtml(c.desc)}</div>
          ${isSelected ? `
            <div class="hand-card-actions">
              <button class="hand-card-play" ${game.gameOver || blocked ? 'disabled' : ''} onclick="onPlaySelectedCard(${c.uid}, event)">
                ${btnLabel}
              </button>
              <button class="secondary hand-card-detail" onclick="event.stopPropagation(); showCardPreview('hand', ${c.uid})">
                詳情
              </button>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

  // 左欄：固定市場與動態市場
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
  const chk = canBuyMarketCard(c);
  const canAfford = chk.ok;
  const effCost = chk.cost || getEffectiveMarketCost(c);
  const shortage = chk.ok ? '' : chk.reason;
  const isSelected = uiState.selectedMarket && uiState.selectedMarket.source === source && uiState.selectedMarket.index === index;
  const key = `${source}-${index}`;

  const refreshCost = getMarketRefreshCost();
  const canRefresh = source === 'dynamic' && !game.gameOver && (refreshCost === 0 || game.gold >= refreshCost);
  const refreshLabel = refreshCost === 0 ? '免費換' : `換(${refreshCost}金)`;
  const tagsHtml = (c.tags && c.tags.length)
    ? c.tags.map(t => `<span class="market-tag-pill">${escapeHtml(t)}</span>`).join('')
    : '';

  return `
    <div class="market-card ${meta.cls} ${canAfford ? '' : 'unaffordable'} ${isSelected ? 'selected' : ''}"
         data-market-key="${key}"
         oncontextmenu="event.preventDefault(); showCardPreview('${source}', ${index})"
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
          ${formatCostBadges(c, effCost)}
        </div>
      </div>
      <div class="market-desc">${escapeHtml(c.desc)}</div>
      <div class="market-footer-meta">
        ${(!canAfford && shortage) ? `<div class="market-shortage">${shortage}</div>` : '<span></span>'}
        ${tagsHtml ? `<div class="market-tags">${tagsHtml}</div>` : ''}
      </div>
      ${isSelected ? `
        <div class="market-expand-actions">
          <button ${canAfford ? '' : 'disabled'} onclick="onBuyMarketCard('${source}', ${index}, event)">
            ${canAfford ? '購買' : (shortage || '無法購買')}
          </button>
          ${source === 'dynamic' ? `<button class="secondary btn-sm" ${canRefresh ? '' : 'disabled'} title="棄除並補上新卡（費用每回合遞增 1/2/3... 金幣）" onclick="onRefreshMarketCard(${index}, event)">🔄 ${refreshLabel}</button>` : ''}
          <button class="secondary btn-sm" onclick="event.stopPropagation(); showCardPreview('${source}', ${index})">詳情</button>
        </div>
      ` : ''}
    </div>
  `;
}

// 啟動遊戲
updateAnimToggleBtn();
initGame();
