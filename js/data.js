// ================= 卡牌、敵人與三階段世界事件池定義 (v0.2) =================
const CARD_DEFS = {
  // ===== 起始牌組（不含武力，開局必須透過市場決定攻防節奏） =====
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

  // ===== 固定市場（隨時可買） =====
  guard: {
    id: 'guard', name: '商隊護衛', type: 'action', tags: ['國民', '近戰'],
    costGold: 2, costFood: 0, desc: '+2 武力',
    play(g) {
      g.str += 2;
    }
  },
  merchant: {
    id: 'merchant', name: '流動商販', type: 'action', tags: ['國民', '商業'],
    costGold: 0, costFood: 2, desc: '+2 金幣；若場上有「經濟」建築，額外 +2 武力',
    play(g) {
      g.gold += 2;
      if (g.buildings.some(b => b.tags.includes('經濟'))) {
        g.str += 2;
        log('流動商販：商路護衛連動 +2 武力。', 'log-good');
      }
    }
  },

  // ===== 動態市場：軍事流 =====
  mobilize: {
    id: 'mobilize', name: '緊急動員', type: 'action', tags: ['命令', '軍事'],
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
    costGold: 0, costFood: 3, desc: '【遠程】無視護甲，對單一敵人造成 3 傷害並 +1 金幣（無敵人則 +2 武力、+1 金幣）',
    play(g) {
      g.gold += 1;
      if (g.enemies.length === 0) {
        g.str += 2;
        log('遊俠艾倫：場上無敵人，轉為 +2 武力、+1 金幣。', 'log-good');
        return;
      }
      if (g.enemies.length === 1) {
        damageEnemy(0, 3, { ignoreArmor: true, sourceName: '遊俠艾倫' });
      } else {
        openTargetEnemyModal(3, '遊俠艾倫', { ignoreArmor: true });
      }
    }
  },
  palisade: {
    id: 'palisade', name: '木柵欄', type: 'building', tags: ['防禦', '堡壘'],
    costGold: 2, costFood: 0, maxHp: 7, taunt: true, bonusPop: 0,
    desc: '【嘲諷】耐久 7。建造時與回合開始：回復城堡 1 HP（保護其他建築與城堡）。',
    onTurnStart(g) {
      if (g.hp < g.maxHp) {
        g.hp = Math.min(g.maxHp, g.hp + 1);
        log('木柵欄：加固防線，城堡回復 1 HP。', 'log-good');
      }
    }
  },
  tower: {
    id: 'tower', name: '石砌箭塔', type: 'building', tags: ['防禦', '軍事'],
    costGold: 3, costFood: 0, maxHp: 8, taunt: true, bonusPop: 0,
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
    id: 'barracks', name: '軍械工坊', type: 'building', tags: ['軍事', '經濟'],
    costGold: 3, costFood: 0, maxHp: 5, taunt: false, bonusPop: 0,
    desc: '耐久 5。建造時與回合開始：+1 武力；本回合你每打出 1 張「近戰／軍事」牌，額外 +1 武力。',
    onTurnStart(g) {
      g.str += 1;
      log('軍械工坊：+1 武力（本回合打出近戰／軍事牌再 +1）', 'log-good');
    }
  },

  // ===== 動態市場：經濟流 =====
  farm: {
    id: 'farm', name: '肥沃農田', type: 'building', tags: ['經濟', '農田'],
    costGold: 2, costFood: 0, maxHp: 5, taunt: false, bonusPop: 0,
    desc: '耐久 5。建造時與回合開始：+2 糧食。',
    onTurnStart(g) {
      g.food += 2;
      log('肥沃農田：+2 糧食', 'log-good');
    }
  },
  market_b: {
    id: 'market_b', name: '王國市集', type: 'building', tags: ['經濟', '商業'],
    costGold: 2, costFood: 1, maxHp: 5, taunt: false, bonusPop: 0,
    desc: '耐久 5。建造時與回合開始：+2 金幣；每有 1 座其他「經濟」建築，額外 +1 金幣，並 +1 武力（武力上限 +2）。',
    onTurnStart(g, ctx) {
      const otherEco = g.buildings.filter(b => b !== (ctx && ctx.building) && b.tags.includes('經濟')).length;
      const gain = 2 + otherEco;
      const strBonus = Math.min(2, otherEco);
      g.gold += gain;
      g.str += strBonus;
      log(`王國市集：+${gain} 金幣${otherEco > 0 ? `、+${strBonus} 武力（經濟連動）` : ''}`, 'log-good');
    }
  },
  town: {
    id: 'town', name: '繁榮小鎮', type: 'building', tags: ['民生', '經濟'],
    costGold: 2, costFood: 1, maxHp: 6, taunt: false, bonusPop: 100,
    desc: '耐久 6。在場時 +100 人口；建造時與回合開始：+1 金幣、+1 糧食、回復城堡 2 HP。',
    onTurnStart(g) {
      g.gold += 1;
      g.food += 1;
      g.hp = Math.min(g.maxHp, g.hp + 2);
      log('繁榮小鎮：+1 金幣、+1 糧食、城堡 +2 HP', 'log-good');
    }
  },
  recruit: {
    id: 'recruit', name: '徵募流民', type: 'action', tags: ['命令', '民生'],
    costGold: 0, costFood: 2, desc: '永久 +50 人口；抽 1 張牌，若場上有「經濟」建築則城堡 +1 HP',
    play(g) {
      g.basePop += 50;
      const hasEco = g.buildings.some(b => b.tags.includes('經濟'));
      if (hasEco) g.hp = Math.min(g.maxHp, g.hp + 1);
      log(`人口永久 +50！${hasEco ? '（經濟連動城堡 +1 HP）' : ''}`, 'log-good');
      drawCards(1);
    }
  },
  caravan: {
    id: 'caravan', name: '黃金商隊', type: 'action', tags: ['商業', '經濟'],
    costGold: 3, costFood: 0, desc: '+2 金幣，抽 1 張牌；若場上有 2 座以上「經濟」建築，額外 +4 武力並回復城堡 3 HP。',
    play(g) {
      g.gold += 2;
      const ecoCount = g.buildings.filter(b => b.tags.includes('經濟')).length;
      if (ecoCount >= 2) {
        g.str += 4;
        g.hp = Math.min(g.maxHp, g.hp + 3);
        log('黃金商隊：經濟連動發動！+2 金幣、+4 武力、城堡 +3 HP、抽 1 張牌。', 'log-good');
      } else {
        log('黃金商隊：+2 金幣、抽 1 張牌。', 'log-good');
      }
      drawCards(1);
    }
  },

  // ===== 動態市場：控制／削牌／法術流 =====
  fireball: {
    id: 'fireball', name: '火球術', type: 'action', tags: ['魔法', '遠程'],
    costGold: 3, costFood: 0, desc: '【魔法】無視護甲，對單一敵人造成 3 傷害（受梅林加成）；擊殺則抽 1 張牌。',
    play(g) {
      const dmg = 3 + (g.magicBonus || 0);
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
    costGold: 2, costFood: 1, desc: '【魔法】無視護甲，對所有敵人造成 1 傷害（受梅林加成），並使其本回合攻擊 -1。',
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
    costGold: 3, costFood: 1,
    desc: '【魔法】+2 武力；可摧毀手牌或棄牌堆至多 1 張牌（不含本次打出的梅林）。若摧毀牌，本回合魔法傷害 +2、+1 金幣並抽 1 張牌。',
    play(g, card) {
      g.str += 2;
      openTrashModal(card ? card.uid : null);
    }
  },
  arcane_sanctum: {
    id: 'arcane_sanctum', name: '奧術聖所', type: 'building', tags: ['魔法', '控制'],
    costGold: 3, costFood: 0, maxHp: 4, taunt: false, bonusPop: 0,
    desc: '耐久 4。建造時與回合開始：+1 武力；本回合首次打出「魔法」牌時，回復城堡 1 HP 並 +1 金幣。',
    onTurnStart(g) {
      g.str += 1;
      log('奧術聖所：+1 武力（打出魔法牌可回復城堡 1 HP 並 +1 金幣）', 'log-good');
    }
  },
  blueprint: {
    id: 'blueprint', name: '補強藍圖', type: 'action', tags: ['物品', '控制'],
    costGold: 2, costFood: 0, desc: '回復場上所有建築 3 耐久度，抽 1 張牌；若場上有「控制／魔法」建築，額外 +1 金幣。',
    play(g) {
      g.buildings.forEach(b => { b.hp = Math.min(b.maxHp, b.hp + 3); });
      const hasCtrl = g.buildings.some(b => b.tags.includes('控制') || b.tags.includes('魔法'));
      if (hasCtrl) g.gold += 1;
      log(`補強藍圖：所有建築回復 3 耐久${hasCtrl ? '，奧術連動 +1 金幣' : ''}。`, 'log-good');
      drawCards(1);
    }
  },

  // ===== 時局牌 =====
  harvest: {
    id: 'harvest', name: '大豐收', type: 'situation', tags: ['時局'],
    costGold: 2, costFood: 0,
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
    popDamageOnCastle: 30,
    desc: 'HP 4 / 攻擊 2｜【蝕人口】命中城堡時永久削減 30 人口（最低 100）。擊殺 +1 金 1 糧'
  },
  wraith: {
    id: 'wraith', name: '幽魂騎士', type: 'enemy', stage: 2,
    maxHp: 4, atk: 2, rewardGold: 1, rewardFood: 1, rewardHp: 0,
    armor: 1,
    desc: 'HP 4 / 攻擊 2｜【虛體】武力傷害 -1（最低 1），遠程／魔法無視減免。擊殺 +1 金 1 糧'
  },
  drake: {
    id: 'drake', name: '幼龍先鋒', type: 'enemy', stage: 2,
    maxHp: 6, atk: 3, rewardGold: 2, rewardFood: 1, rewardHp: 1,
    desc: 'HP 6 / 攻擊 3｜魔龍甦醒召喚的先鋒。擊殺 +2 金 1 糧、城堡 +1 HP'
  },
  dragon: {
    id: 'dragon', name: '深淵魔龍', type: 'enemy', stage: 3,
    maxHp: 14, atk: 4, rewardGold: 4, rewardFood: 0, rewardHp: 4,
    isDragon: true, dragonBreathDmg: 1,
    desc: '史詩 HP 14 / 攻擊 4｜【龍壓】每回合結束（即使攻擊降至 0），攻擊仍 +1 並對城堡造成 1 穿透灼燒（無視嘲諷）。擊殺 +4 金、城堡 +4 HP'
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
      desc: '永久 +50 人口，但補給吃緊使城堡 -1 HP。',
      resolve(g) {
        g.basePop += 50;
        g.hp -= 1;
        log('世界事件【流民來投】：人口永久 +50，城堡 -1 HP。', 'log-warn');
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
      desc: '節奏事件：下回合所有建築暫停產出（嘲諷與人口仍在）。',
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
      desc: '節奏事件：下回合市場所有卡牌費用 +1 金幣、+1 糧食，但本回合後可免費刷新市場 1 次。',
      resolve(g) {
        g.nextTurnEffects.marketGoldDelta += 1;
        g.nextTurnEffects.marketFoodDelta += 1;
        g.nextTurnEffects.freeRefreshes += 1;
        log('世界事件【物價飛漲】：下回合市場費用 +1 金 +1 糧（補償免費刷新 1 次）！', 'log-world');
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
