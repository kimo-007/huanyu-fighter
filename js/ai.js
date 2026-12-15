/* 电脑对手：反应格挡 + 格挡后反击 + 超杀前摇打断 + 普攻cancel连段 + 能量必杀/超杀 + 距离走位
   难度 L=1简单 / 2普通 / 3困难；所有数值集中在 CFG，想再强/再弱直接改这里。
   说明：AI 每帧返回一份输入；pressed 是“按下那一帧”的边沿信号，会进 fighter 输入缓冲。 */
class AI {
  constructor(level) {
    this.level = level || 2;
    this.cool = 20;        // 起手冷却（帧，60fps）
    this.thinkT = 0;       // 下一次主动决策倒计时
    this.reactT = 0;       // 看到威胁后的反应延迟
    this.blocking = false; // 是否处于持续格挡
    this.blockT = 0;       // 威胁消失后格挡的额外保持帧（防骗招）
    this.evadeT = 0;       // 决定不挡后的闪避/后撤窗口（期间不重复格挡）
    this.move = { left: false, right: false }; // 持续走位意图（每帧写入，保证移动不中断）
    this.planT = 0;        // 兼容旧字段（外部若引用）
    this.hold = {};
  }

  /* 按当前难度取参数；运行时切换难度（lvSel）会立即生效 */
  cfg() {
    if (this.level <= 1) return {
      react: 12, blockP: 0.42, blockHold: 5, evadeFrames: 16, counterP: 0.45,
      thinkMin: 8, thinkMax: 13, coolMin: 24, coolMax: 34,
      aggr: 0.50, specialP: 0.10, superP: 0.10, comboP: 0.35, jumpP: 0.05, interruptP: 0.45
    };
    if (this.level >= 3) return {
      react: 4, blockP: 0.74, blockHold: 8, evadeFrames: 10, counterP: 0.85,
      thinkMin: 3, thinkMax: 6, coolMin: 13, coolMax: 20,
      aggr: 0.86, specialP: 0.24, superP: 0.34, comboP: 0.85, jumpP: 0.12, interruptP: 0.90
    };
    return { // 普通（默认）：会防但不龟，挡完会反击
      react: 7, blockP: 0.58, blockHold: 6, evadeFrames: 14, counterP: 0.70,
      thinkMin: 5, thinkMax: 9, coolMin: 17, coolMax: 26,
      aggr: 0.70, specialP: 0.17, superP: 0.22, comboP: 0.62, jumpP: 0.08, interruptP: 0.70
    };
  }

  makeInput(me, opp, projectiles) {
    const inp = {
      left: false, right: false, up: false, down: false,
      upPressed: false, punchPressed: false, kickPressed: false,
      specialPressed: false, superPressed: false
    };
    if (!me.alive || me.state === 'ko' || me.state === 'win' || me.locked) return inp;
    if (this.passive) return inp; // 演示/待机模式：不操作

    const C = this.cfg();
    const dx = opp.x - me.x, ad = Math.abs(dx), dir = dx > 0 ? 1 : -1;
    const cost = (typeof me.specialCost === 'function') ? me.specialCost() : ((typeof METER !== 'undefined' && METER.specialCost) || 15);
    const superVulnFrames = (typeof METER !== 'undefined' && METER.superVulnFrames) || 30;

    const canAct = me.onGround &&
      (me.state === 'idle' || me.state === 'walkF' || me.state === 'walkB' || me.state === 'block');
    const inAttack = me.state === 'punch' || me.state === 'kick';

    // 对手是否处于“超杀前摇可打断窗口”（前0.5s）
    const oppSuperVuln = opp.state === 'super' && opp.cine &&
      opp.cine.i === 0 && opp.cine.t < superVulnFrames;

    // —— 1) 普攻命中/被防后，在 cancel 窗口接超杀或必杀（输入缓冲会自动在窗口内出招）——
    if (inAttack && me.hitConfirm) {
      if (me.meter >= 100 && Math.random() < C.comboP) { inp.superPressed = true; return inp; }
      if (me.meter >= cost && Math.random() < C.comboP) { inp.specialPressed = true; return inp; }
    }
    // 普攻出招中（尚未命中确认）不做其它输入，避免乱缓冲
    if (inAttack) return inp;

    // 计时：冷却与决策间隔在任何状态下都走，受击恢复后能更快反击
    if (this.cool > 0) this.cool--;
    if (this.thinkT > 0) this.thinkT--;

    // 必杀/超杀演出、受击硬直中：不移动、不起手。
    // 注意：格挡硬直(state==='block' + stun)不能在这里 return，否则挡完无法缓冲反击。
    if (me.state === 'special' || me.state === 'super' || me.state === 'hit') return inp;

    // —— 2) 威胁检测：只在“真的可能打到”的距离内才判定，避免远距离虚晃也举盾 ——
    let threat = false, superThreat = false;
    for (const p of (projectiles || [])) {
      if (p.owner === me || p.dead) continue;
      // 弹幕逼近到 170 内、且朝我飞才视为威胁（太远不提前举盾）
      if (Math.abs(p.x - me.x) < 170 && Math.sign(p.vx) === Math.sign(me.x - p.x)) { threat = true; break; }
    }
    // 拳/踢按各自判定距离收紧（含前冲余量），而不是统一 215
    if (opp.state === 'punch' && ad < 155) threat = true;
    if (opp.state === 'kick' && ad < 190) threat = true;
    // 必杀：近战突进/蓄力在中近距才防；远程弹幕已由上面的弹幕检测覆盖
    if (opp.state === 'special' && ad < 240) threat = true;
    if (oppSuperVuln && ad < 210) { threat = true; superThreat = true; }

    // 超杀前摇且贴脸、冷却好：优先出手打断（而不是格挡，因为超杀攻击段无视格挡）
    if (superThreat && canAct && this.cool <= 0 && ad < 175 && Math.random() < C.interruptP) {
      if (Math.random() < 0.55) inp.punchPressed = true; else inp.kickPressed = true;
      this.cool = C.coolMin + Math.random() * (C.coolMax - C.coolMin);
      this.blocking = false; this.reactT = 0; this.evadeT = 0;
      return inp;
    }

    // 对手普攻已进入收招帧（active 判定结束）：格挡硬直快结束时立刻反击，而不是一直举盾
    const oppRecover = (opp.state === 'punch' || opp.state === 'kick') &&
      (typeof ATK !== 'undefined') && ATK[opp.state] && opp.st > ATK[opp.state].active[1];
    if (this.blocking && oppRecover && ad < 195 && this.cool <= 0 && me.stun <= 3 &&
        Math.random() < C.counterP) {
      this.blocking = false; this.blockT = 0;
      if (Math.random() < 0.55) inp.punchPressed = true; else inp.kickPressed = true;
      this.cool = C.coolMin + Math.random() * (C.coolMax - C.coolMin);
      return inp;
    }

    // —— 3) 格挡/闪避状态机：一次威胁只做一次“挡或躲”的决定，不每帧重试 ——
    if (threat) {
      // 决定不挡后的闪避窗口：后撤，不重复格挡
      if (this.evadeT > 0) {
        this.evadeT--;
        if (this.evadeT === 0) this.reactT = C.react; // 窗口结束后重新反应
        this.move = ad < 175 ? { left: dir > 0, right: dir < 0 } : { left: false, right: false };
        inp.left = this.move.left; inp.right = this.move.right;
        return inp;
      }
      if (!this.blocking) {
        if (this.reactT > 0) {
          this.reactT--; // 反应延迟：这几帧先后撤
          this.move = ad < 175 ? { left: dir > 0, right: dir < 0 } : { left: false, right: false };
          inp.left = this.move.left; inp.right = this.move.right;
          return inp;
        }
        // 反应到点：掷一次格挡；没挡就进入闪避窗口（不会下一帧立刻又挡）
        if (Math.random() < C.blockP) {
          this.blocking = true;
          this.blockT = C.blockHold;
        } else {
          this.evadeT = C.evadeFrames;
          this.move = ad < 175 ? { left: dir > 0, right: dir < 0 } : { left: false, right: false };
          inp.left = this.move.left; inp.right = this.move.right;
          return inp;
        }
      }
      if (this.blocking) {
        this.blockT = C.blockHold; // 威胁持续就保持，并刷新防骗招时间
        inp.down = true;
        return inp;
      }
    } else {
      this.reactT = 0;
      if (this.evadeT > 0) this.evadeT--;
      if (this.blocking) {
        this.blockT--;
        if (this.blockT <= 0) this.blocking = false;
        else { inp.down = true; return inp; }
      }
    }

    // —— 4) 常规走位：远了逼近、太近稍微拉开，中间停住 ——
    if (ad > 180) this.move = { left: dir < 0, right: dir > 0 };
    else if (ad < 95) this.move = { left: dir > 0, right: dir < 0 };
    else this.move = { left: false, right: false };

    // —— 5) 按决策间隔起手 ——
    if (this.thinkT <= 0 && canAct) {
      this.thinkT = C.thinkMin + Math.random() * (C.thinkMax - C.thinkMin);
      const r = Math.random();
      const canAtk = this.cool <= 0;
      // 对手超杀已进入霸体攻击段时不浪费自己的超杀
      const oppSuperArmor = opp.state === 'super' && !oppSuperVuln;

      // 满能量：中近距果断放超杀（前摇同样可能被玩家打断，属于博弈）
      if (me.meter >= 100 && ad < 380 && !oppSuperArmor && r < C.superP) {
        inp.superPressed = true;
        this.cool = C.coolMin + 8;
        this.move = { left: false, right: false };
        return inp;
      }

      if (ad > 430) {
        // 远距离：能量够就放必杀（弹幕/突进），否则逼近或跳
        if (canAtk && me.meter >= cost && r < C.specialP) {
          inp.specialPressed = true; this.cool = C.coolMin + 10; return inp;
        }
        if (r < C.jumpP) {
          inp.upPressed = true; inp.up = true;
          this.move = { left: dir < 0, right: dir > 0 };
        }
      } else if (ad > 180) {
        // 中距离：必杀 / 跳攻 / 小幅后撤 / 逼近
        if (canAtk && me.meter >= cost && r < C.specialP) {
          inp.specialPressed = true; this.cool = C.coolMin + 8; return inp;
        }
        if (r < C.jumpP) {
          inp.upPressed = true; inp.up = true;
          this.move = { left: dir < 0, right: dir > 0 };
        } else if (r < C.jumpP + 0.10) {
          this.move = { left: dir > 0, right: dir < 0 };
        }
      } else if (canAtk) {
        // 近距离：拳 / 踢 / 必杀，剩余概率后撤骗招
        if (r < C.aggr * 0.50) {
          inp.punchPressed = true;
          this.cool = C.coolMin + Math.random() * 6;
        } else if (r < C.aggr * 0.82) {
          inp.kickPressed = true;
          this.cool = C.coolMin + 6 + Math.random() * 8;
        } else if (r < C.aggr && me.meter >= cost) {
          inp.specialPressed = true;
          this.cool = C.coolMin + 10;
        } else {
          this.move = { left: dir > 0, right: dir < 0 };
          this.cool = 8;
        }
      }
    }

    inp.left = this.move.left;
    inp.right = this.move.right;
    return inp;
  }
}
