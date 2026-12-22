// ================= 卡牌與世界牌庫資料定義 =================
const CARD_DEFS = {
  // 起始牌
  tax: {
    id: 'tax', name: '王室稅收', type: 'action', tags: ['命令'],
    costGold: 0, costFood: 0, desc: '+1 金幣',
    play(g) { g.gold += 1; }
  },
  farmer: {
    id: 'farmer', name: '開墾農夫', type: 'action', tags: ['國民', '生產'],
    costGold: 0, costFood: 0, desc: '+1 糧食',
    play(g) { g.food += 1; }
  },
  militia: {
    id: 'militia', name: '巡邏民兵', type: 'action', tags: ['國民', '近戰'],
    costGold: 0, costFood: 0, desc: '+1 武力',
    play(g) { g.str += 1; }
  },

  // 固定市場
  guard: {
    id: 'guard', name: '商隊護衛', type: 'action', tags: ['國民', '近戰'],
    costGold: 2, costFood: 0, desc: '+2 武力',
    play(g) { g.str += 2; }
  },
  merchant: {
    id: 'merchant', name: '流動商販', type: 'action', tags: ['國民', '商業'],
    costGold: 0, costFood: 2, desc: '+2 金幣',
    play(g) { g.gold += 2; }
  },

  // 動態市場 - 行動
  recruit: {
    id: 'recruit', name: '徵募流民', type: 'action', tags: ['命令'],
    costGold: 0, costFood: 2, desc: '永久 +50 人口；抽 1 張牌',
    play(g) {
      g.basePop += 50;
      log('人口永久 +50！', 'log-good');
      drawCards(1);
    }
  },
  mobilize: {
    id: 'mobilize', name: '緊急動員', type: 'action', tags: ['命令'],
    costGold: 2, costFood: 0, desc: '+2 武力；若場上有「軍事」建築，額外 +2 武力',
    play(g) {
      const hasMil = g.buildings.some(b => b.tags.includes('軍事'));
      const gain = hasMil ? 4 : 2;
      g.str += gain;
      log(`緊急動員獲得 +${gain} 武力${hasMil ? '（軍事建築加成）' : ''}。`, 'log-good');
    }
  },
  ellen: {
    id: 'ellen', name: '遊俠艾倫', type: 'action', tags: ['英雄', '遠程'],
    costGold: 0, costFood: 3, desc: '+3 武力，+1 金幣',
    play(g) { g.str += 3; g.gold += 1; }
  },
  merlin: {
    id: 'merlin', name: '大法師梅林', type: 'action', tags: ['英雄', '魔法'],
    costGold: 4, costFood: 2, desc: '+3 武力；可選擇並摧毀手牌或棄牌堆至多 1 張牌',
    play(g) {
      g.str += 3;
      openTrashModal();
    }
  },
  fireball: {
    id: 'fireball', name: '火球術', type: 'action', tags: ['魔法'],
    costGold: 3, costFood: 0, desc: '對單一敵人造成 4 點傷害',
    play(g) {
      if (g.enemies.length === 0) {
        log('場上沒有敵人，火球術打空了。', 'log-warn');
        return;
      }
      if (g.enemies.length === 1) {
        damageEnemy(0, 4);
      } else {
        openTargetEnemyModal(4, '火球術');
      }
    }
  },
  blueprint: {
    id: 'blueprint', name: '補強藍圖', type: 'action', tags: ['物品'],
    costGold: 2, costFood: 0, desc: '回復場上所有建築 2 點耐久度；抽 1 張牌',
    play(g) {
      g.buildings.forEach(b => { b.hp = Math.min(b.maxHp, b.hp + 2); });
      log('所有建築回復 2 點耐久度。', 'log-good');
      drawCards(1);
    }
  },

  // 動態市場 - 建築
  palisade: {
    id: 'palisade', name: '木柵欄', type: 'building', tags: ['防禦', '堡壘'],
    costGold: 2, costFood: 0, maxHp: 4, taunt: true, bonusPop: 0,
    desc: '【嘲諷】耐久 4。保護城堡。'
  },
  tower: {
    id: 'tower', name: '石砌箭塔', type: 'building', tags: ['防禦', '軍事'],
    costGold: 4, costFood: 0, maxHp: 6, taunt: true, bonusPop: 0,
    desc: '【嘲諷】耐久 6。玩家回合開始：+1 武力。',
    onTurnStart(g) { g.str += 1; log('石砌箭塔：+1 武力', 'log-good'); }
  },
  farm: {
    id: 'farm', name: '肥沃農田', type: 'building', tags: ['經濟', '農田'],
    costGold: 2, costFood: 0, maxHp: 3, taunt: false, bonusPop: 0,
    desc: '耐久 3。玩家回合開始：+2 糧食。',
    onTurnStart(g) { g.food += 2; log('肥沃農田：+2 糧食', 'log-good'); }
  },
  market_b: {
    id: 'market_b', name: '王國市集', type: 'building', tags: ['經濟', '商業'],
    costGold: 3, costFood: 0, maxHp: 4, taunt: false, bonusPop: 0,
    desc: '耐久 4。玩家回合開始：+2 金幣。',
    onTurnStart(g) { g.gold += 2; log('王國市集：+2 金幣', 'log-good'); }
  },
  town: {
    id: 'town', name: '繁榮小鎮', type: 'building', tags: ['民生'],
    costGold: 3, costFood: 1, maxHp: 4, taunt: false, bonusPop: 100,
    desc: '耐久 4。在場時 +100 人口；回合開始：+1 金幣。',
    onTurnStart(g) { g.gold += 1; log('繁榮小鎮：+1 金幣', 'log-good'); }
  },

  // 時局牌
  harvest: {
    id: 'harvest', name: '大豐收', type: 'situation', tags: ['時局'],
    costGold: 3, costFood: 0,
    desc: '【時局】抽到時強制打出：+3 糧食，抽 1 張牌。',
    play(g) {
      g.food += 3;
      log('【時局】大豐收發動：+3 糧食，抽 1 張牌！', 'log-good');
      drawCards(1);
    }
  },
  famine: {
    id: 'famine', name: '乾旱／飢荒', type: 'situation', tags: ['時局'],
    costGold: 0, costFood: 0,
    desc: '【時局】強制打出：-1 糧食，若無法扣除則城堡 -2 HP。',
    play(g) {
      if (g.food >= 1) {
        g.food -= 1;
        log('【時局】乾旱／飢荒：消耗 1 糧食度過危機。', 'log-warn');
      } else {
        g.hp -= 2;
        log('【時局】乾旱／飢荒：糧食不足！城堡受到 2 點傷害！', 'log-world');
      }
    }
  }
};

const WORLD_DEFS = {
  goblin: { id: 'goblin', name: '哥布林斥候', type: 'enemy', stage: 1, maxHp: 3, atk: 2, desc: 'HP 3 / 攻擊 2' },
  orc: { id: 'orc', name: '獸人狂戰士', type: 'enemy', stage: 2, maxHp: 6, atk: 4, desc: 'HP 6 / 攻擊 4' },
  dragon: { id: 'dragon', name: '深淵魔龍', type: 'enemy', stage: 3, maxHp: 12, atk: 6, desc: '史詩敵人 HP 12 / 攻擊 6' },
  calm: {
    id: 'calm', name: '邊境平靜', type: 'event', stage: 1, desc: '無事發生。',
    resolve() { log('世界事件【邊境平靜】：無事發生。'); }
  },
  plague: {
    id: 'plague', name: '瘟疫蔓延', type: 'event', stage: 2,
    desc: '將 1 張「乾旱／飢荒」塞入玩家棄牌堆。',
    resolve(g) {
      g.discard.push(createCardInstance('famine'));
      log('世界事件【瘟疫蔓延】：1 張「乾旱／飢荒」已加入你的棄牌堆！', 'log-world');
    }
  },
  storm: {
    id: 'storm', name: '魔力風暴', type: 'event', stage: 3,
    desc: '場上所有建築耐久度 -2。',
    resolve(g) {
      log('世界事件【魔力風暴】：所有建築耐久度 -2！', 'log-world');
      g.buildings.forEach(b => { b.hp -= 2; });
      cleanupDestroyedBuildings();
    }
  }
};
