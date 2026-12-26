// ================= 卡牌、城堡等級、高價消耗口、敵人與三階段世界事件池定義 (v0.4) =================

// ===== 城堡等級定義（建築格與人口上限改綁城堡等級） =====
const CASTLE_LEVELS = {
  1: { level: 1, name: '石堡', slots: 2, popCap: 400, hpBonus: 0, upgradeGold: 0, startFood: 0 },
  2: {
    level: 2, name: '要塞', slots: 3, popCap: 600, hpBonus: 6, upgradeGold: 15, startFood: 0,
    popDiscountPop: 100, popDiscountGold: 5,
    rewardDesc: '建築格 2→3、人口上限 400→600、最大 HP +6 並回復 6 HP'
  },
  3: {
    level: 3, name: '王都', slots: 4, popCap: 800, hpBonus: 8, upgradeGold: 24, startFood: 1,
    popDiscountPop: 100, popDiscountGold: 5,
    rewardDesc: '建築格 3→4、人口上限 600→800、最大 HP +8 並回復 8 HP、每回合開始 +1 糧食'
  }
};

// ===== 金幣高價消耗口（傭兵與永久遺物，15–25 金） =====
const GOLD_SINKS = [
  {
    id: 'merc_raiders', category: 'merc', icon: '⚔️', name: '邊境傭兵團',
    costGold: 15, repeatable: true,
    desc: '立即對所有敵人造成 5 傷害（無視護甲），不耗人口、不入牌庫。'
  },
  {
    id: 'merc_slayers', category: 'merc', icon: '🏹', name: '屠龍獵團',
    costGold: 20, repeatable: true,
    desc: '立即對單一敵人（優先魔龍）造成 12 傷害（無視護甲）並回復城堡 5 HP。'
  },
  {
    id: 'relic_crown', category: 'relic', icon: '👑', name: '黃金冠冕',
    costGold: 18, repeatable: false,
    desc: '【遺物】700+ 人口時經濟乘數解鎖為 +4；每回合開始額外 +1 金幣。'
  },
  {
    id: 'relic_aegis', category: 'relic', icon: '🛡️', name: '不朽盾徽',
    costGold: 18, repeatable: false,
    desc: '【遺物】每回合開始所有建築回復 1 耐久；每回合城堡首次受擊傷害 -1。'
  },
  {
    id: 'relic_horn', category: 'relic', icon: '📯', name: '戰爭號角',
    costGold: 20, repeatable: false,
    desc: '【遺物】所有武力牌人口消耗 -25（最低 25），打出時額外 +2 武力。'
  }
];

const CARD_DEFS = {
  // ===== 起始牌組（共 10 張：5 稅收 + 3 農夫 + 2 拓荒民團） =====
  tax: {
    id: 'tax', name: '王室稅收', type: 'action', tags: ['命令'],
    costGold: 0, costPop: 0, desc: '+1 金幣',
    play(g) { g.gold += 1; }
  },
  farmer: {
    id: 'farmer', name: '開墾農夫', type: 'action', tags: ['國民', '生產'],
    costGold: 0, costPop: 0, desc: '+1 糧食',
    play(g) { g.food += 1; }
  },
  settler: {
    id: 'settler', name: '拓荒民團', type: 'action', tags: ['國民', '民生'],
    costGold: 0, costPop: 0, desc: '+25 人口；可消耗當回合至多 2 糧食，每 1 糧額外 +30 人口',
    play(g) {
      playFoodToPopCard({
        sourceName: '拓荒民團',
        basePop: 25,
        maxFood: 2,
        perFood: 30
      });
    }
  },

  // ===== 固定市場（常駐 3 槽：武力／金幣／糧轉人口基礎出口） =====
  guard: {
    id: 'guard', name: '商隊護衛', type: 'action', tags: ['國民', '近戰'],
    costGold: 2, costPop: 50, desc: '【徵兵 50】+3 武力',
    play(g) {
      g.str += 3;
    }
  },
  merchant: {
    id: 'merchant', name: '流動商販', type: 'action', tags: ['國民', '商業'],
    costGold: 2, costPop: 0, desc: '+2 金幣',
    play(g) {
      g.gold += 2;
    }
  },
  bailiff: {
    id: 'bailiff', name: '屯田官', type: 'action', tags: ['國民', '民生'],
    costGold: 2, costPop: 0, desc: '+25 人口；可消耗當回合至多 3 糧食，每 1 糧額外 +35 人口',
    play(g) {
      playFoodToPopCard({
        sourceName: '屯田官',
        basePop: 25,
        maxFood: 3,
        perFood: 35
      });
    }
  },

  // ===== 動態市場：軍事／防禦流 =====
  mobilize: {
    id: 'mobilize', name: '緊急動員', type: 'action', tags: ['命令', '軍事'],
    costGold: 2, costPop: 50, desc: '【徵兵 50】+3 武力；若場上有「軍事」建築，額外 +3 武力',
    play(g) {
      const hasMil = g.buildings.some(b => b.tags.includes('軍事'));
      const gain = hasMil ? 6 : 3;
      g.str += gain;
      log(`緊急動員獲得 +${gain} 武力${hasMil ? '（軍事建築加成）' : ''}。`, 'log-good');
    }
  },
  ellen: {
    id: 'ellen', name: '遊俠艾倫', type: 'action', tags: ['英雄', '遠程'],
    costGold: 3, costPop: 75, desc: '【遠程】【徵兵 75】無視護甲，對單一敵人造成 4 傷害並 +1 金幣（無敵人則 +3 武力、+1 金幣）',
    play(g) {
      g.gold += 1;
      if (g.enemies.length === 0) {
        g.str += 3;
        log('遊俠艾倫：場上無敵人，轉為 +3 武力、+1 金幣。', 'log-good');
        return;
      }
      if (g.enemies.length === 1) {
        damageEnemy(0, 4, { ignoreArmor: true, sourceName: '遊俠艾倫' });
      } else {
        openTargetEnemyModal(4, '遊俠艾倫', { ignoreArmor: true });
      }
    }
  },
  royal_knights: {
    id: 'royal_knights', name: '皇家騎士團', type: 'action', tags: ['軍事', '近戰'],
    costGold: 4, costPop: 150, desc: '【精銳】【徵兵 150】+9 武力；若場上有「軍事」建築，額外 +2 武力',
    play(g) {
      const hasMil = g.buildings.some(b => b.tags.includes('軍事'));
      const gain = hasMil ? 11 : 9;
      g.str += gain;
      log(`皇家騎士團衝鋒！獲得 +${gain} 武力${hasMil ? '（軍事建築加成）' : ''}。`, 'log-good');
    }
  },
  crusade: {
    id: 'crusade', name: '王國遠征軍', type: 'action', tags: ['軍事', '英雄'],
    costGold: 5, costPop: 200, desc: '【精銳】【徵兵 200】無視護甲，對所有敵人造成 5 傷害，並額外 +4 武力',
    play(g) {
      g.str += 4;
      if (g.enemies.length === 0) {
        log('王國遠征軍：場上無敵人，獲得 +4 武力。', 'log-good');
        return;
      }
      log('王國遠征軍：對所有敵人造成 5 點無視護甲傷害，並獲得 +4 武力！', 'log-good');
      for (let i = g.enemies.length - 1; i >= 0; i--) {
        damageEnemy(i, 5, { ignoreArmor: true, sourceName: '王國遠征軍' });
      }
    }
  },
  palisade: {
    id: 'palisade', name: '木柵欄', type: 'building', tags: ['防禦', '堡壘'],
    costGold: 2, costPop: 0, maxHp: 7, taunt: true, bonusPopCap: 0,
    desc: '【嘲諷】耐久 7。建造時：回復城堡 2 HP（保護其他建築與城堡）。',
    onTurnStart(g, ctx) {
      if (ctx && ctx.onBuild && g.hp < g.maxHp) {
        g.hp = Math.min(g.maxHp, g.hp + 2);
        log('木柵欄：構築防線，城堡回復 2 HP。', 'log-good');
      }
    }
  },
  tower: {
    id: 'tower', name: '石砌箭塔', type: 'building', tags: ['防禦', '軍事'],
    costGold: 3, costPop: 0, maxHp: 8, taunt: true, bonusPopCap: 0,
    desc: '【嘲諷】耐久 8。建造時與回合開始：+1 武力，並對血量最低敵人造成 1 遠程傷害（無視護甲）。',
    onTurnStart(g) {
      g.str += 1;
      log('石砌箭塔：+1 武力', 'log-good');
      if (g.enemies.length > 0) {
        let minIdx = 0;
        for (let i = 1; i < g.enemies.length; i++) {
          if (g.enemies[i].hp < g.enemies[minIdx].hp) minIdx = i;
        }
        damageEnemy(minIdx, 1, { ignoreArmor: true, sourceName: '石砌箭塔', fromBuilding: '石砌箭塔' });
      }
    }
  },
  barracks: {
    id: 'barracks', name: '軍械工坊', type: 'building', tags: ['軍事'],
    costGold: 3, costPop: 0, maxHp: 5, taunt: false, bonusPopCap: 0,
    desc: '耐久 5。建造時與回合開始：+1 武力；本回合你每打出 1 張「近戰／軍事」牌，額外 +1 武力。',
    onTurnStart(g) {
      g.str += 1;
      log('軍械工坊：+1 武力（本回合打出近戰／軍事牌再 +1）', 'log-good');
    }
  },

  // ===== 動態市場：經濟／民生／生產／升堡／削牌 =====
  farm: {
    id: 'farm', name: '肥沃農田', type: 'building', tags: ['農田', '生產'],
    costGold: 2, costPop: 0, maxHp: 5, taunt: false, bonusPopCap: 0,
    desc: '耐久 5。建造時與回合開始：+2 糧食（生產原料，不受經濟乘數影響）。',
    onTurnStart(g) {
      g.food += 2;
      log('肥沃農田：+2 糧食', 'log-good');
    }
  },
  market_b: {
    id: 'market_b', name: '王國市集', type: 'building', tags: ['經濟', '商業'],
    costGold: 3, costPop: 0, maxHp: 5, taunt: false, bonusPopCap: 0,
    desc: '耐久 5。建造時與回合開始：+2 金幣（+經濟乘數）；每有 1 座其他「經濟」建築，額外 +1 金幣。',
    onTurnStart(g, ctx) {
      const otherEco = g.buildings.filter(b => b !== (ctx && ctx.building) && b.tags.includes('經濟')).length;
      const eb = getEcoBonus();
      const gain = 2 + eb + otherEco;
      g.gold += gain;
      log(`王國市集：+${gain} 金幣（基礎 2${eb > 0 ? ` + 人口乘數 ${eb}` : ''}${otherEco > 0 ? ` + 經濟連動 ${otherEco}` : ''}）`, 'log-good');
    }
  },
  town: {
    id: 'town', name: '繁榮小鎮', type: 'building', tags: ['民生', '經濟'],
    costGold: 3, costPop: 0, maxHp: 6, taunt: false, bonusPopCap: 200,
    desc: '耐久 6。在場時人口上限 +200；建造時與回合開始：+1 金幣（+經濟乘數）、+1 糧食、回復城堡 1 HP。',
    onTurnStart(g) {
      const eb = getEcoBonus();
      const gain = 1 + eb;
      g.gold += gain;
      g.food += 1;
      g.hp = Math.min(g.maxHp, g.hp + 1);
      log(`繁榮小鎮：+${gain} 金幣${eb > 0 ? `（含乘數 +${eb}）` : ''}、+1 糧食、城堡 +1 HP`, 'log-good');
    }
  },
  recruit: {
    id: 'recruit', name: '徵募流民', type: 'action', tags: ['命令', '民生'],
    costGold: 2, costPop: 0, desc: '+50 人口；可消耗至多 3 糧食（每糧額外 +40 人口）；抽 1 張牌，有「經濟」建築則城堡 +1 HP',
    play(g) {
      const hasEco = g.buildings.some(b => b.tags.includes('經濟'));
      playFoodToPopCard({
        sourceName: '徵募流民',
        basePop: 50,
        maxFood: 3,
        perFood: 40,
        after() {
          if (hasEco) {
            g.hp = Math.min(g.maxHp, g.hp + 1);
            log('徵募流民（經濟連動）：城堡回復 1 HP。', 'log-good');
          }
          drawCards(1);
          resolveSituationsInHand();
        }
      });
    }
  },
  caravan: {
    id: 'caravan', name: '黃金商隊', type: 'action', tags: ['商業', '經濟'],
    costGold: 3, costPop: 0, desc: '+2 金幣，抽 1 張牌；若場上有 2 座以上「經濟」建築，額外 +3 金幣並回復城堡 3 HP。',
    play(g) {
      g.gold += 2;
      const ecoCount = g.buildings.filter(b => b.tags.includes('經濟')).length;
      if (ecoCount >= 2) {
        g.gold += 3;
        g.hp = Math.min(g.maxHp, g.hp + 3);
        log('黃金商隊：經濟連動發動！+5 金幣、城堡 +3 HP、抽 1 張牌。', 'log-good');
      } else {
        log('黃金商隊：+2 金幣、抽 1 張牌。', 'log-good');
      }
      drawCards(1);
    }
  },
  royal_audit: {
    id: 'royal_audit', name: '王室清查', type: 'action', tags: ['命令', '經濟'],
    costGold: 2, costPop: 0, desc: '+1 金幣；可摧毀手牌或棄牌堆至多 1 張牌。若摧毀「國民」牌，額外 +30 人口；否則 +1 金幣。',
    play(g, card) {
      g.gold += 1;
      if (typeof openTrashModal === 'function') {
        openTrashModal({
          excludeUid: card ? card.uid : null,
          title: '王室清查：選擇摧毀至多 1 張牌',
          desc: '摧毀「國民」牌額外 +30 人口；摧毀其他牌額外 +1 金幣。',
          onTrash(removed) {
            if (removed.tags && removed.tags.includes('國民')) {
              gainPop(30, '王室清查');
            } else {
              g.gold += 1;
              log('王室清查：整頓帳冊，額外 +1 金幣！', 'log-good');
            }
          }
        });
      }
    }
  },
  architect: {
    id: 'architect', name: '築城監督', type: 'action', tags: ['命令', '民生'],
    costGold: 3, costPop: 0, desc: '+2 金幣、回復城堡 2 HP，本回合升堡費用 -3 金（已滿級改為所有建築回復 3 耐久並抽 1 張牌）。',
    play(g) {
      g.gold += 2;
      g.hp = Math.min(g.maxHp, g.hp + 2);
      if (g.castleLevel < 3) {
        g.upgradeGoldDiscount = (g.upgradeGoldDiscount || 0) + 3;
        log(`築城監督：+2 金幣、城堡 +2 HP，本回合升堡費用 -3 金（累計折抵 -${g.upgradeGoldDiscount} 金）！`, 'log-good');
      } else {
        g.buildings.forEach(b => { b.hp = Math.min(b.maxHp, b.hp + 3); });
        log('築城監督：王都已滿級！+2 金幣、城堡 +2 HP、所有建築耐久 +3 並抽 1 張牌。', 'log-good');
        drawCards(1);
      }
    }
  },

  // ===== 動態市場：控制／削牌／法術流 =====
  fireball: {
    id: 'fireball', name: '火球術', type: 'action', tags: ['魔法', '遠程'],
    costGold: 3, costPop: 0, desc: '【魔法】無視護甲，對單一敵人造成 4 傷害（受梅林加成）；擊殺則抽 1 張牌。',
    play(g) {
      const dmg = 4 + (g.magicBonus || 0);
      if (g.enemies.length === 0) {
        log('場上沒有敵人，火球術打空了。', 'log-warn');
        return;
      }
      if (g.enemies.length === 1) {
        const killed = damageEnemy(0, dmg, { ignoreArmor: true, sourceName: '火球術' });
        if (killed) {
          drawCards(1);
          log('火球術擊殺敵人：抽 1 張牌！', 'log-good');
        }
      } else {
        openTargetEnemyModal(dmg, '火球術', { ignoreArmor: true, drawOnKill: true });
      }
    }
  },
  frost_nova: {
    id: 'frost_nova', name: '冰霜新星', type: 'action', tags: ['魔法', '控制'],
    costGold: 3, costPop: 0, desc: '【魔法】無視護甲，對所有敵人造成 1 傷害（受梅林加成），並使其本回合攻擊 -1。',
    play(g) {
      const dmg = 1 + (g.magicBonus || 0);
      if (g.enemies.length === 0) {
        log('場上沒有敵人，冰霜新星散去。', 'log-warn');
        return;
      }
      log(`冰霜新星：對所有敵人造成 ${dmg} 點魔法傷害並減攻 -1！`, 'log-good');
      for (let i = g.enemies.length - 1; i >= 0; i--) {
        const e = g.enemies[i];
        e.tempAtkDebuff = (e.tempAtkDebuff || 0) + 1;
        damageEnemy(i, dmg, { ignoreArmor: true, sourceName: '冰霜新星' });
      }
    }
  },
  merlin: {
    id: 'merlin', name: '大法師梅林', type: 'action', tags: ['英雄', '魔法'],
    costGold: 4, costPop: 0,
    desc: '【魔法】+2 武力；可摧毀手牌或棄牌堆至多 1 張牌（不含本次打出的梅林）。若摧毀牌，本回合魔法傷害 +2、+1 金幣並抽 1 張牌。',
    play(g, card) {
      g.str += 2;
      if (typeof openTrashModal === 'function') {
        openTrashModal({
          excludeUid: card ? card.uid : null,
          title: '大法師梅林：選擇摧毀至多 1 張牌',
          desc: '將選中的牌永久移出本局遊戲。摧毀則本回合魔法傷害 +2、+1 金幣並抽 1 張牌。',
          onTrash() {
            onTrashCardEffect();
          }
        });
      }
    }
  },
  ritual_pyre: {
    id: 'ritual_pyre', name: '淨化祭禮', type: 'action', tags: ['魔法', '軍事'],
    costGold: 2, costPop: 0,
    desc: '【魔法】可摧毀手牌或棄牌堆至多 1 張牌。若摧毀，+3 武力（若為「時局」牌改為 +4 武力並回復城堡 2 HP）；否則 +1 武力並抽 1 張牌。',
    play(g, card) {
      if (typeof openTrashModal === 'function') {
        openTrashModal({
          excludeUid: card ? card.uid : null,
          title: '淨化祭禮：選擇摧毀至多 1 張牌',
          desc: '摧毀獲得 +3 武力（若為「時局」牌改為 +4 武力並城堡 +2 HP）；跳過則 +1 武力、抽 1 張牌。',
          onTrash(removed) {
            if (removed.type === 'situation') {
              g.str += 4;
              g.hp = Math.min(g.maxHp, g.hp + 2);
              log(`淨化祭禮焚燒時局【${removed.name}】：+4 武力、城堡 +2 HP！`, 'log-good');
            } else {
              g.str += 3;
              log(`淨化祭禮：摧毀【${removed.name}】，獲得 +3 武力！`, 'log-good');
            }
          },
          onSkip() {
            g.str += 1;
            drawCards(1);
            resolveSituationsInHand();
            log('淨化祭禮：未摧毀卡牌，轉為 +1 武力並抽 1 張牌。', 'log-good');
          }
        });
      } else {
        g.str += 1;
        drawCards(1);
      }
    }
  },
  arcane_sanctum: {
    id: 'arcane_sanctum', name: '奧術聖所', type: 'building', tags: ['魔法', '控制'],
    costGold: 3, costPop: 0, maxHp: 4, taunt: false, bonusPopCap: 0,
    desc: '耐久 4。建造時與回合開始：+1 武力；本回合首次打出「魔法」牌時，回復城堡 1 HP 並 +1 金幣。',
    onTurnStart(g) {
      g.str += 1;
      log('奧術聖所：+1 武力（打出魔法牌可回復城堡 1 HP 並 +1 金幣）', 'log-good');
    }
  },
  blueprint: {
    id: 'blueprint', name: '補強藍圖', type: 'action', tags: ['物品', '控制'],
    costGold: 2, costPop: 0, desc: '回復場上所有建築 3 耐久度，+1 武力，抽 1 張牌；若場上有「控制／魔法」建築，額外 +1 金幣。',
    play(g) {
      g.buildings.forEach(b => { b.hp = Math.min(b.maxHp, b.hp + 3); });
      g.str += 1;
      const hasCtrl = g.buildings.some(b => b.tags.includes('控制') || b.tags.includes('魔法'));
      if (hasCtrl) g.gold += 1;
      log(`補強藍圖：所有建築回復 3 耐久、+1 武力${hasCtrl ? '，奧術連動 +1 金幣' : ''}。`, 'log-good');
      drawCards(1);
    }
  },

  // ===== 時局牌 =====
  harvest: {
    id: 'harvest', name: '大豐收', type: 'situation', tags: ['時局'],
    costGold: 2, costPop: 0,
    desc: '【時局】抽到時強制打出：+2 糧食，抽 2 張牌。',
    play(g) {
      g.food += 2;
      log('【時局】大豐收發動：+2 糧食，抽 2 張牌！', 'log-good');
      drawCards(2);
    }
  },
  famine: {
    id: 'famine', name: '乾旱／飢荒', type: 'situation', tags: ['時局'],
    costGold: 0, costPop: 0,
    desc: '【時局】本回合結束時結算：消耗 1 糧食，否則城堡 -2 HP（可透過本回合出牌產糧化解）。',
    play(g) {
      g.pendingFamine = (g.pendingFamine || 0) + 1;
      log('【時局】乾旱／飢荒：回合結束時需消耗 1 糧食，否則城堡 -2 HP（本回合可出牌產糧化解）。', 'log-warn');
    }
  }
};

// ===== 敵人定義（具功能差異） =====
const ENEMY_DEFS = {
  goblin: {
    id: 'goblin', name: '哥布林斥候', type: 'enemy', stage: 1,
    maxHp: 3, atk: 1, rewardGold: 1, rewardFood: 0, rewardHp: 0,
    targetChanceBuilding: 0.25,
    desc: 'HP 3 / 攻擊 1｜無嘲諷時有 25% 機率偷襲建築。擊殺 +1 金幣'
  },
  sapper: {
    id: 'sapper', name: '掘地鼠兵', type: 'enemy', stage: 1,
    maxHp: 2, atk: 1, rewardGold: 1, rewardFood: 0, rewardHp: 0,
    targetPref: 'building', buildingBonusDmg: 1,
    desc: 'HP 2 / 攻擊 1｜【拆建築】優先攻擊建築（嘲諷可攔截），對建築 +1 傷害。擊殺 +1 金幣'
  },
  orc: {
    id: 'orc', name: '獸人狂戰士', type: 'enemy', stage: 2,
    maxHp: 5, atk: 3, rewardGold: 1, rewardFood: 0, rewardHp: 0,
    targetChanceBuilding: 0.25,
    desc: 'HP 5 / 攻擊 3｜高傷害前排。擊殺 +1 金幣'
  },
  siege: {
    id: 'siege', name: '攻城投石兵', type: 'enemy', stage: 2,
    maxHp: 4, atk: 2, rewardGold: 1, rewardFood: 1, rewardHp: 0,
    targetPref: 'building', buildingBonusDmg: 1,
    desc: 'HP 4 / 攻擊 2｜【拆建築】優先攻擊建築（嘲諷可攔截），對建築 +1 傷害。擊殺 +1 金 1 糧'
  },
  plague_mage: {
    id: 'plague_mage', name: '瘟疫術士', type: 'enemy', stage: 2,
    maxHp: 4, atk: 2, rewardGold: 1, rewardFood: 1, rewardHp: 0,
    popDamageOnCastle: 50,
    desc: 'HP 4 / 攻擊 2｜【蝕人口】命中城堡時減少 50 人口（最低 0）。擊殺 +1 金 1 糧'
  },
  wraith: {
    id: 'wraith', name: '幽魂騎士', type: 'enemy', stage: 2,
    maxHp: 4, atk: 2, rewardGold: 1, rewardFood: 1, rewardHp: 0,
    armor: 1,
    desc: 'HP 4 / 攻擊 2｜【虛體】每回合首次受到的武力傷害 -1（可降至 0），遠程／魔法無視。擊殺 +1 金 1 糧'
  },
  drake: {
    id: 'drake', name: '幼龍先鋒', type: 'enemy', stage: 2,
    maxHp: 6, atk: 3, rewardGold: 2, rewardFood: 1, rewardHp: 1,
    desc: 'HP 6 / 攻擊 3｜魔龍甦醒召喚的先鋒。擊殺 +2 金 1 糧、城堡 +1 HP'
  },
  dragon: {
    id: 'dragon', name: '深淵魔龍', type: 'enemy', stage: 3,
    maxHp: 12, atk: 3, rewardGold: 4, rewardFood: 0, rewardHp: 4,
    isDragon: true, dragonBreathDmg: 1,
    desc: '史詩 HP 12 / 攻擊 3｜【龍壓】每回合結束（即使攻擊降至 0），攻擊仍 +1 並對城堡造成 1 穿透灼燒（無視嘲諷）。擊殺 +4 金、城堡 +4 HP'
  }
};

// ===== 三階段世界事件池（每局隨機抽取組成當局世界牌組） =====
const EVENT_POOLS = {
  1: [
    {
      id: 'calm', name: '邊境平靜', type: 'event', stage: 1,
      desc: '本回合無事發生。',
      resolve() { log('世界事件【邊境平靜】：無事發生。'); }
    },
    {
      id: 'fair', name: '邊境集市', type: 'event', stage: 1,
      desc: '節奏事件：下回合市場所有卡牌費用 -1 金幣（最低 0）。',
      resolve(g) {
        g.nextTurnEffects.marketGoldDelta -= 1;
        log('世界事件【邊境集市】：下回合市場卡牌費用 -1 金幣！', 'log-good');
      }
    },
    {
      id: 'tax_hike', name: '軍需徵用', type: 'event', stage: 1,
      desc: '節奏事件：下回合市場所有卡牌費用 +1 金幣。',
      resolve(g) {
        g.nextTurnEffects.marketGoldDelta += 1;
        log('世界事件【軍需徵用】：下回合市場卡牌費用 +1 金幣！', 'log-world');
      }
    },
    {
      id: 'refugees', name: '流民來投', type: 'event', stage: 1,
      desc: '+50 人口（受上限限制），但補給吃緊使城堡 -1 HP。',
      resolve(g) {
        gainPop(50, '流民來投');
        g.hp -= 1;
        log('世界事件【流民來投】：人口 +50，城堡 -1 HP。', 'log-warn');
      }
    },
    {
      id: 'raid_warning', name: '斥候騷擾', type: 'event', stage: 1,
      desc: '若場上無敵人，額外出現 1 隻哥布林斥候；否則城堡 -1 HP。',
      resolve(g) {
        if (g.enemies.length === 0) {
          spawnEnemy('goblin', 'Stage 1');
          log('世界事件【斥候騷擾】：1 隻哥布林斥候潛入戰場！', 'log-world');
        } else {
          g.hp -= 1;
          log('世界事件【斥候騷擾】：流矢襲來，城堡 -1 HP！', 'log-world');
        }
      }
    }
  ],
  2: [
    {
      id: 'plague', name: '瘟疫蔓延', type: 'event', stage: 2,
      desc: '將 1 張「乾旱／飢荒」塞入玩家棄牌堆（回合結束結算）。',
      resolve(g) {
        g.discard.push(createCardInstance('famine'));
        log('世界事件【瘟疫蔓延】：1 張「乾旱／飢荒」已加入你的棄牌堆（抽到後於回合結束結算）！', 'log-world');
      }
    },
    {
      id: 'strike', name: '建築停擺', type: 'event', stage: 2,
      desc: '節奏事件：下回合所有建築暫停產出（嘲諷與人口上限仍在）。',
      resolve(g) {
        g.nextTurnEffects.buildingsDisabled = true;
        log('世界事件【建築停擺】：下回合所有建築暫停產出！', 'log-world');
      }
    },
    {
      id: 'martial_law', name: '戒嚴令', type: 'event', stage: 2,
      desc: '節奏事件：下回合只能購買「行動」卡（不可買建築）。',
      resolve(g) {
        g.nextTurnEffects.marketOnlyType = 'action';
        log('世界事件【戒嚴令】：下回合只能購買「行動」卡！', 'log-world');
      }
    },
    {
      id: 'inflation', name: '物價飛漲', type: 'event', stage: 2,
      desc: '節奏事件：下回合市場所有卡牌費用 +1 金幣，但提供免費刷新市場 1 次。',
      resolve(g) {
        g.nextTurnEffects.marketGoldDelta += 1;
        g.nextTurnEffects.freeRefreshes += 1;
        log('世界事件【物價飛漲】：下回合市場費用 +1 金（補償免費刷新 1 次）！', 'log-world');
      }
    },
    {
      id: 'dragon_stir', name: '魔龍甦醒', type: 'event', stage: 2,
      desc: '魔龍連動：若場上無龍族，召喚 1 隻「幼龍先鋒」；否則所有敵人攻擊 +1。',
      resolve(g) {
        const hasDragon = g.enemies.some(e => e.isDragon || e.id === 'drake');
        if (!hasDragon) {
          spawnEnemy('drake', 'Stage 2');
          log('世界事件【魔龍甦醒】：幼龍先鋒降臨戰場！', 'log-world');
        } else {
          g.enemies.forEach(e => { e.atk += 1; });
          log('世界事件【魔龍甦醒】：龍威震盪，場上敵人攻擊 +1！', 'log-world');
        }
      }
    }
  ],
  3: [
    {
      id: 'storm', name: '魔力風暴', type: 'event', stage: 3,
      desc: '場上所有建築耐久度 -2。',
      resolve(g) {
        log('世界事件【魔力風暴】：所有建築耐久度 -2！', 'log-world');
        g.buildings.forEach(b => { b.hp -= 2; });
        cleanupDestroyedBuildings();
      }
    },
    {
      id: 'dark_tide', name: '暗黑狂潮', type: 'event', stage: 3,
      desc: '節奏事件：下回合只能購買「行動」卡，且場上所有敵人攻擊永久 +1。',
      resolve(g) {
        g.nextTurnEffects.marketOnlyType = 'action';
        g.enemies.forEach(e => { e.atk += 1; });
        log('世界事件【暗黑狂潮】：下回合僅能買行動卡，場上所有敵人攻擊 +1！', 'log-world');
      }
    },
    {
      id: 'dragon_breath', name: '龍息侵襲', type: 'event', stage: 3,
      desc: '魔龍連動：若場上有深淵魔龍，魔龍立即噴吐造成城堡 3 傷害並回復 2 HP；否則召喚 1 隻深淵魔龍！',
      resolve(g) {
        const dragon = g.enemies.find(e => e.isDragon);
        if (dragon) {
          g.hp -= 3;
          dragon.hp = Math.min(dragon.maxHp, dragon.hp + 2);
          log('世界事件【龍息侵襲】：深淵魔龍立即噴吐！城堡 -3 HP，魔龍回復 2 HP！', 'log-world');
        } else {
          spawnEnemy('dragon', 'Stage 3');
          log('世界事件【龍息侵襲】：深淵魔龍自暗影降臨！', 'log-world');
        }
      }
    },
    {
      id: 'supply_cut', name: '糧道斷絕', type: 'event', stage: 3,
      desc: '節奏事件：下回合建築停產，並塞入 1 張「乾旱／飢荒」進棄牌堆。',
      resolve(g) {
        g.nextTurnEffects.buildingsDisabled = true;
        g.discard.push(createCardInstance('famine'));
        log('世界事件【糧道斷絕】：下回合建築停產，棄牌堆加入 1 張「乾旱／飢荒」！', 'log-world');
      }
    },
    {
      id: 'last_stand', name: '王國急報', type: 'event', stage: 3,
      desc: '節奏事件：下回合開始額外獲得 +2 金幣、+2 糧食、+2 武力，但市場價格 +1 金幣。',
      resolve(g) {
        g.nextTurnEffects.bonusGold += 2;
        g.nextTurnEffects.bonusFood += 2;
        g.nextTurnEffects.bonusStr += 2;
        g.nextTurnEffects.marketGoldDelta += 1;
        log('世界事件【王國急報】：下回合 +2 金 +2 糧 +2 武力，市場費用 +1 金！', 'log-good');
      }
    }
  ]
};

// 相容舊程式碼引用
const WORLD_DEFS = ENEMY_DEFS;
