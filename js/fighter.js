/* 格斗角色：状态机 + 物理 + 判定 + 帧绘制
 *
 * 动作衔接（参照街霸6 的做法）：
 *  - 状态切换时 st 归零：走路一定从"最像待机"的第一张起步，不会随机跳到半个步态；
 *  - 出招收招沿原路倒放（命中 → 中间帧 → 起手 → 待机），不直接跳回待机；
 *  - 不同"姿势族"之间切换时做 3 帧交叉溶解，抹掉序列帧的硬切；
 *  - 起跳有 3 帧压缩预备、落地有压缩回弹；
 *  - 输入缓冲 7 帧 + 命中后可取消成必杀/超必杀。
 */
const famOf = n => (n || '').split('_')[0];        // idle_a→idle  walk_c→walk  punch_hit→punch

class Fighter {
  constructor(charId, game) {
    this.game = game; this.id = charId;
    this.cfg = ROSTER.find(r => r.id === charId);
    this.meta = window.CHAR_DATA[charId];
    this.img = game.images['char_' + charId];
    this.k = DISPLAY_H / this.meta.baseH;
    this.reset(0, 1);
  }
  reset(x, facing) {
    this.x = x; this.y = GROUND; this.vx = 0; this.vy = 0; this.facing = facing;
    this.state = 'idle'; this.st = 0; this.hp = this.cfg.hp; this.meter = 0;
    this.onGround = true; this.hitDone = false; this.multiHit = 0; this.lastHit = -99;
    this.stun = 0; this.alpha = 1; this.tick = 0; this.superMode = false; this.spFired = false;
    this.atkType = null; this.hover = null; this.locked = false; this.cine = null; this.spN = 0;
    // —— 新增：衔接 / 打击反馈 ——
    this.buf = null; this.bufT = 0;             // 输入缓冲
    this.prevFrame = null; this.blendT = 0;     // 交叉溶解
    this.lastDrawn = null; this.family = '';
    this.sx = 1; this.sy = 1; this.landT = 0; this.jumpDelay = 0;   // 压缩拉伸
    this.hitShake = 0; this.drawOx = 0;         // 受击抖动
    this.hitConfirm = false; this.wasCounter = false; this.stepped = -1;
  }
  get alive() { return this.hp > 0; }

  setState(s) {
    if (this.state !== s) {
      this.state = s; this.st = 0;
      // 瞬身/影袭类必杀会把 alpha 淡出；若出招被打断（受击/倒地/格挡/收招），
      // 必须恢复不透明，否则人物会停在半透明或完全隐身
      if (s !== 'special' && this.alpha < 1) this.alpha = 1;
    }
  }

  /* 记下这一帧按下的动作键（顿帧期间也要调用：顿帧不能吞键） */
  bufferInput(inp) {
    const a = inp.superPressed ? 'super' : inp.specialPressed ? 'special' : inp.punchPressed ? 'punch'
            : inp.kickPressed ? 'kick' : inp.upPressed ? 'jump' : null;
    if (!a) return false;
    this.buf = a; this.bufT = BUFFER_FRAMES; return true;
  }

  pick(name, fb) {                    // 图集里没有该帧时退回相邻帧，避免人物消失
    if (this.meta.frames[name]) return name;
    if (fb && this.meta.frames[fb]) return fb;
    return this.meta.frames.idle_a ? 'idle_a' : name;
  }

  idleFrame() {                       // 真实呼吸帧：a→吸气→a→呼气，双脚不动（进入待机时从 a 开始）
    if (!this._idleQ) this._idleQ = ['idle_a', 'idle_b', 'idle_c', 'idle_b'].filter(n => this.meta.frames[n]);
    const q = this._idleQ.length ? this._idleQ : ['idle_a'];
    return q[Math.floor(this.st / IDLE_STEP) % q.length];
  }

  walkSeq(rev) {
    const k = rev ? '_walkQB' : '_walkQF';
    if (!this[k]) {
      const q = ['walk_a', 'walk_c', 'walk_b', 'walk_d'].filter(n => this.meta.frames[n]);
      if (rev) q.reverse();
      this[k] = q.length ? q : ['walk_a'];
    }
    return this[k];
  }

  atkTotal(a) { let t = 0; for (const s of a.seq) t += s[1]; return t; }
  atkFrame(a, t) {
    let acc = 0;
    for (const s of a.seq) { acc += s[1]; if (t < acc) return s[0]; }
    return a.seq[a.seq.length - 1][0];
  }

  frame() {
    const s = this.state, t = this.st;
    let n;
    switch (s) {
      case 'idle': case 'win': n = this.idleFrame(); break;
      case 'walkF': case 'walkB': {
        const q = this.walkSeq(s === 'walkB');
        n = q[Math.floor(t / WALK_STEP) % q.length];
        break;
      }
      case 'jump': {                          // 减法后只用两张：蹬地 → 顶点收膝；魅只留顶点一帧
        if (this.jumpDelay > 0) { n = this.pick('jump_start', this.idleFrame()); break; }   // 起跳预备：蹬地帧（无则待机）+ 压缩
        const peak = this.cfg.jumpPeakOnly || this.vy >= -11;
        n = this.pick(peak ? 'jump_peak' : 'jump_rise', 'jump_peak');
        break;
      }
      case 'block': n = this.pick('block', 'idle_a'); break;
      case 'punch': case 'kick': n = this.pick(this.atkFrame(ATK[s], t), 'idle_a'); break;
      case 'special': {
        if (t < SP.charge) n = this.pick('special_charge', 'idle_a');
        else if (t < SP.charge + SP.release) n = this.pick('special_release', 'idle_a');
        else n = this.idleFrame();
        break;
      }
      case 'super': n = this.supFrame(); break;
      case 'hit': n = this.pick('hit', 'idle_a'); break;
      case 'ko': n = (this.onGround && t > 26) ? this.pick('ko', 'hit') : this.pick('hit', 'idle_a'); break;
      default: n = this.idleFrame();
    }
    return this.meta.frames[n] ? n : 'idle_a';
  }

  hurtbox() { return { x: this.x - 44, y: this.y - 236, w: 88, h: 236 }; }

  atkbox() {
    let b = null;
    if (this.state === 'punch' || this.state === 'kick') {
      const a = ATK[this.state];
      if (this.st >= a.active[0] && this.st <= a.active[1]) b = a.box;
    } else if (this.state === 'special' && this.st >= SP.charge && this.st < SP.charge + SP.release) {
      const t = this.cfg.sp.type;
      if (t === 'dash') b = { x: 10, y: -200, w: 150, h: 170 };
      else if (t === 'rise') b = { x: 10, y: -230, w: 140, h: 200 };
      else if (t === 'blink' && this.st >= SP.charge + 9) b = { x: 10, y: -210, w: 140, h: 180 };
    }
    if (!b) return null;
    const bx = this.facing === 1 ? this.x + b.x : this.x - b.x - b.w;
    return { x: bx, y: this.y + b.y, w: b.w, h: b.h };
  }

  startAttack(type) {
    this.setState(type); this.st = 0; this.hitDone = false; this.hitConfirm = false; this.atkType = type;
    const a = ATK[type];
    this.vx = this.facing * (a.lunge || 0);          // 出招带一点前冲，打出去才像"打"
    Sfx.play(a.whoosh || 'whoosh');
  }

  /* 回能入口：进攻命中 / 受击 / 格挡分开倍率，均钳制在 100 */
  gainOffense(n) { this.meter = Math.min(100, this.meter + n * METER.offenseMul); }
  gainHit(n) { this.meter = Math.min(100, this.meter + n * METER.hitGainMul); }
  gainBlock(n) { this.meter = Math.min(100, this.meter + n * METER.blockGainMul); }
  /* 超杀命中回能：近战多段/超杀弹幕共享每次超杀的总上限，mul 用于被防时减半 */
  gainSuperHit(mul = 1) {
    if (!this.superGainOpen) return;
    const used = this.superGain || 0;
    const room = METER.superHitGainCap - used;
    if (room <= 0) return;
    const want = METER.superHitGain * METER.offenseMul * mul;
    const add = Math.max(0, Math.min(want, room, 100 - this.meter));
    this.meter += add;
    this.superGain = used + add;
  }
  /* 被超杀命中的受击回能：同一套超杀（同一释放者+场次）累计封顶 superHurtGainCap；
     换一套或换释放者自动清零。普通攻击/普通必杀仍走 gainHit。 */
  gainSuperHurt(attacker) {
    const serial = attacker && attacker.superSerial;
    if (!attacker || serial === undefined || serial === null) { this.gainHit(4); return; }
    if (this.superHurtOwner !== attacker || this.superHurtSerial !== serial) {
      this.superHurtOwner = attacker; this.superHurtSerial = serial; this.superHurtGain = 0;
    }
    if (this.superHurtGain >= METER.superHurtGainCap) return;
    const want = 4 * METER.hitGainMul;
    const room = METER.superHurtGainCap - this.superHurtGain;
    const add = Math.max(0, Math.min(want, room, 100 - this.meter));
    this.meter += add;
    this.superHurtGain += add;
  }

  // 弹幕型必杀（fan/proj/beam/wave）消耗更高（projSpecialCost）；近战/位移型仍用 specialCost
  specialCost() {
    const sp = this.cfg && this.cfg.sp;
    const isProj = sp && (sp.type === 'fan' || sp.type === 'proj' || sp.type === 'beam' || sp.type === 'wave');
    return isProj ? (METER.projSpecialCost || METER.specialCost) : METER.specialCost;
  }

  // 普通必杀弹幕命中回能：同一组（一次释放的多发）累计封顶 groupCap；未配 cap 时等同 gainOffense
  gainProjGroup(base, group, cap) {
    if (cap == null || group == null) { this.gainOffense(base); return; }
    const want = base * METER.offenseMul;
    if (!this.spProjGainMap) this.spProjGainMap = new Map();
    const used = this.spProjGainMap.get(group) || 0;
    const add = Math.max(0, Math.min(want, cap - used, 100 - this.meter));
    this.meter += add;
    this.spProjGainMap.set(group, used + add);
  }

  startSpecial(isSuper) {
    // 普通必杀需要能量（弹幕型 18 / 近战型 15）；不足则不进入、不扣能量，返回 false
    if (!isSuper && this.meter < this.specialCost()) return false;
    this.setState('special'); this.st = 0; this.superMode = !!isSuper; this.spFired = false; this.alpha = 1;
    this.multiHit = 0; this.lastHit = -99; this.hitDone = false; this.spN = 0;
    this.spGroup = (this.spGroup || 0) + 1;   // 本次必杀弹幕组号（供对波整组连锁）
    this.spGroupCancelled = false;            // 本组已被对波整组抵消：尚未发射的延迟弹幕不再生成
    if (isSuper) { this.meter = 0; Fx.screenFlash(this.cfg.glow, 0.55); Fx.shake(9, 12); }
    else { this.meter = Math.max(0, this.meter - this.specialCost()); }
    Sfx.play('charge');
    return true;
  }

  // 对波整组抵消时由 game.js 调用：取消本组尚未发射的后续弹幕（凛扇形每3帧才发一发）
  cancelSpGroup(group) {
    if (group != null && group === this.spGroup) this.spGroupCancelled = true;
  }

  /* 超必杀：按 data.js 里的步骤脚本演出（长动画连招）；未配置脚本的角色回退到强化必杀 */
  startSuper(opp) {
    const S = this.cfg.super;
    if (!S || !S.steps) { this.startSpecial(true); return; }
    this.setState('super'); this.st = 0; this.meter = 0;
    this.cine = { i: 0, t: 0, n: 0, sp: {}, done: {} };
    this.superGain = 0; this.superGainOpen = true;   // 本次超杀命中回能计数与开关
    this.superSerial = (this.superSerial || 0) + 1;  // 超杀场次号：防守方据此区分“同一套”受击回能
    this.vx = 0; this.vy = 0; this.alpha = 1; this.hover = null;
    if (opp) {
      this.facing = opp.x >= this.x ? 1 : -1;
      // 前摇(cutin)阶段不提前锁死对手：对手可移动/格挡/攻击打断；首段真正命中时由 updateSuper 的 hit() 锁定
    }
    Fx.screenFlash(this.cfg.glow, 0.8); Fx.shake(8, 20); Sfx.play('super'); Sfx.duck(0.35, 1.2);
    this.game.cutin(S.cutin, S.name, this.cfg);
  }
  endSuper() { this.setState(this.onGround ? 'idle' : 'jump'); this.cine = null; this.hover = null; this.superGainOpen = false; }

  /* 超杀前摇被打断：只清理演出/特写并返还部分能量；受击硬直、击退、状态由 takeHit 统一处理 */
  interruptSuper() {
    if (!this.cine) return;
    this.cine = null;
    this.superGainOpen = false;
    this.superMode = false;
    this.hover = null;
    this.alpha = 1;                       // 复位可能的隐身/残影透明度，避免打断后残留
    this.meter = Math.min(100, this.meter + METER.superInterruptRefund);
    if (this.game && this.game.endCutin) this.game.endCutin();
  }

  /* 当前演出步骤使用的姿势帧（可写数组轮播，帧缺失时回退待机） */
  supFrame() {
    const S = this.cfg.super, c = this.cine;
    if (!c || !S || !S.steps) return 'idle_a';
    const st = S.steps[c.i];
    let name = 'idle_a';
    if (st && st.frame) name = Array.isArray(st.frame) ? st.frame[Math.floor(c.t / (st.every || 8)) % st.frame.length] : st.frame;
    if (st && st.air && !this.onGround && st.airFrame) name = st.airFrame;
    return this.meta.frames[name] ? name : 'idle_a';
  }
  afterimage(frame, life) {
    const ox = this.x, oy = this.y;
    Fx.ghost(g => { const cx = this.x, cy = this.y; this.x = ox; this.y = oy; this.drawSprite(g, frame); this.x = cx; this.y = cy; }, life || 14);
  }

  physics() {
    if (this.hover) {
      this.x += (this.hover.x - this.x) * 0.22; this.y += (this.hover.y - this.y) * 0.22;
      this.vx = 0; this.vy = 0; this.onGround = false;
    } else {
      this.x += this.vx;
      if (!this.onGround) {
        this.vy += GRAVITY; this.y += this.vy;
        if (this.y >= GROUND) {
          this.y = GROUND; this.vy = 0; this.onGround = true;
          this.landT = LAND_FRAMES;                       // 落地压缩
          Sfx.play('land'); Fx.dust(this.x, GROUND, 0);
          if (this.state === 'jump') this.setState('idle');
          if (this.state === 'ko') this.st = Math.max(this.st, 27);
        }
      }
    }
    this.x = Math.max(180, Math.min(WORLD_W - 180, this.x));
  }

  update(inp, opp) {
    this.tick++; this.st++;
    if (this.locked) {            // 被对方超必杀演出锁定：不受控，只走脚本物理
      this.state = 'hit'; this.stun = 20; this.alpha = 1; this.vx *= 0.85;
      this.physics();
      return;
    }
    // —— 输入缓冲：硬直/收招里按下的键先记着，能动的那一刻自动执行 ——
    if (!this.bufferInput(inp) && this.bufT > 0) { if (--this.bufT === 0) this.buf = null; }

    const sp = this.cfg.speed;
    const canAct = this.onGround && (this.state === 'idle' || this.state === 'walkF' || this.state === 'walkB' || this.state === 'block');

    if (this.stun > 0) { this.stun--; if (this.stun === 0 && this.state === 'hit') this.setState('idle'); }

    if (canAct) {
      const b = this.buf;
      if (b === 'super' && this.meter >= 100) { this.buf = null; this.startSuper(opp); }
      else if (b === 'special' && this.meter >= this.specialCost()) { this.buf = null; this.startSpecial(false); }
      else if (b === 'punch') { this.buf = null; this.startAttack('punch'); }
      else if (b === 'kick') { this.buf = null; this.startAttack('kick'); }
      else if (b === 'jump' && this.onGround) {           // 起跳：先原地压缩 JUMP_START 帧再离地
        this.buf = null; this.setState('jump'); this.jumpDelay = JUMP_START + 1; this.vx = 0;   // +1：按下当帧不算预备
      }
      else if (inp.down) { this.setState('block'); this.vx = 0; }
      else if (inp.left || inp.right) {
        const dir = inp.right ? 1 : -1;
        const fwd = (dir === this.facing);
        this.setState(fwd ? 'walkF' : 'walkB');
        this.vx = dir * (fwd ? WALK_F : WALK_B) * sp;
      } else { this.setState('idle'); this.vx = 0; }
    } else if (this.state === 'walkF' || this.state === 'walkB' || this.state === 'block' || this.state === 'idle') {
      this.vx *= 0.7;
    }

    if (this.state === 'walkF' || this.state === 'walkB') {
      // 落脚帧（walk_a / walk_b）踩一下：脚步声 + 一点扬尘
      const q = this.walkSeq(this.state === 'walkB');
      const i = Math.floor(this.st / WALK_STEP) % q.length;
      if (i !== this.stepped && (q[i] === 'walk_a' || q[i] === 'walk_b')) {
        this.stepped = i; Sfx.play('step'); Fx.dust(this.x, GROUND, -this.facing * 0.4);
      }
    }

    if (this.state === 'jump') {
      if (this.jumpDelay > 0) {
        this.jumpDelay--;
        if (this.jumpDelay === 0) { this.vy = JUMP_V * this.cfg.jump; this.onGround = false; Fx.dust(this.x, GROUND, -this.facing); Sfx.play('jump'); }
      } else {
        if (inp.left) this.vx = -WALK_F * 0.92 * sp;
        else if (inp.right) this.vx = WALK_F * 0.92 * sp;
        if (this.buf === 'punch') { this.buf = null; this.setState('punch'); this.hitDone = false; this.hitConfirm = false; this.atkType = 'punch'; Sfx.play('whoosh'); }
        else if (this.buf === 'kick') { this.buf = null; this.setState('kick'); this.hitDone = false; this.hitConfirm = false; this.atkType = 'kick'; Sfx.play('whooshH'); }
      }
    }

    if (this.state === 'punch' || this.state === 'kick') {
      const a = ATK[this.state];
      if (this.onGround) this.vx *= 0.84;
      // 连段取消：命中或被防之后，在取消窗口里可以直接接必杀 / 超必杀
      if (this.hitConfirm && this.st >= a.cancel[0] && this.st <= a.cancel[1]) {
        if (this.buf === 'super' && this.meter >= 100) { this.buf = null; this.startSuper(opp); }
        else if (this.buf === 'special' && this.meter >= this.specialCost()) { this.buf = null; this.startSpecial(false); }
      }
      if ((this.state === 'punch' || this.state === 'kick') && this.st >= this.atkTotal(a)) {
        this.setState(this.onGround ? 'idle' : 'jump');
      }
    }

    if (this.state === 'special') this.updateSpecial(opp);
    else if (this.state === 'super') this.updateSuper(opp);

    if (this.state === 'ko') { this.vx *= this.onGround ? 0.8 : 1; }
    if (this.state === 'win') { this.vx = 0; }

    this.physics();

    // 压缩 / 拉伸：起跳预备压扁、上升拉长、落地压扁回弹
    let sx = 1, sy = 1;
    if (this.jumpDelay > 0) { const k = Math.min(1, this.jumpDelay / JUMP_START); sy = 1 - 0.12 * k; sx = 1 + 0.08 * k; }
    else if (!this.onGround && this.state === 'jump') { const k = Math.min(1, Math.abs(this.vy) / 18); sy = 1 + 0.06 * k; sx = 1 - 0.04 * k; }
    else if (this.landT > 0) { this.landT--; const k = this.landT / LAND_FRAMES; sy = 1 - 0.13 * k; sx = 1 + 0.09 * k; }
    this.sx += (sx - this.sx) * 0.55; this.sy += (sy - this.sy) * 0.55;

    // 受击抖动：顿帧期间 update 不跑，所以抖动幅度在 draw() 里按渲染帧取随机值
    if (this.hitShake > 0) this.hitShake--;

    // 自动朝向
    if (this.onGround && canAct && opp && this.state !== 'super') {
      const d = opp.x - this.x;
      if (Math.abs(d) > 12) this.facing = d > 0 ? 1 : -1;
    }
  }

  updateSpecial(opp) {
    const sp = this.cfg.sp, t = this.st, superMode = this.superMode;
    const rel = t - SP.charge;
    if (rel < 0) {
      this.vx *= 0.6;
      if (rel === -SP.charge) {
        if (sp.aura || sp.img) {
          Fx.sprite(sp.aura || 'ice_aura', this.x, this.y - 10, { back: true, add: true, scale: 0.26, vs: 0.014, vr: 0.05, life: SP.charge + 10, alpha: 0.85 });
          Sfx.play(sp.sfx || 'ice');
        } else Fx.ring(this.x, this.y - 130, this.cfg.color, 20, 130, 16, 5);
      }
      if ((sp.aura || sp.img) && rel % 3 === 0) Fx.spark(this.x + this.facing * (30 + Math.random() * 70), this.y - 40 - Math.random() * 190, this.cfg.glow, 2, 3, 3, 16);
      return;
    }
    if (rel === 0) {
      Sfx.play(sp.sfx || (sp.img ? 'ice' : (sp.type === 'dash' || sp.type === 'blink' ? 'zap' : 'fire')));
      if (sp.slash || sp.img) Fx.sprite(sp.slash || 'ice_slash', this.x + this.facing * 86, this.y - 156, { add: true, scale: 0.26, vs: 0.022, flipX: this.facing > 0, life: 12 });
      else Fx.ring(this.x, this.y - 140, this.cfg.glow, 30, 190, 18, 6);
    }
    if (rel >= SP.release) { this.vx *= 0.7; if (rel >= SP.release + SP.recover) { this.setState(this.onGround ? 'idle' : 'jump'); } return; }

    const dmgMul = superMode ? 1.8 : 1;
    if (sp.type === 'fan' || sp.type === 'proj' || sp.type === 'beam' || sp.type === 'wave') {
      if (sp.img) {                       // 贴图必杀：冰剑逐把射出
        const n = sp.n + (superMode ? 2 : 0);
        while (this.spN < n && rel >= this.spN * 3) {
          if (this.spGroupCancelled) { this.spN = n; break; }  // 已被对波整组抵消，剩余冰刃不再发射
          const off = this.spN - (n - 1) / 2, ang = off * 0.2, v = sp.speed * (superMode ? 1.2 : 1);
          this.game.spawnProjectile({
            owner: this, type: sp.type, color: sp.color, glow: this.cfg.glow,
            img: sp.img, burst: sp.burst,
            x: this.x + this.facing * 96, y: (sp.y === undefined ? this.y - 150 : GROUND + sp.y) + off * 26,
            vx: this.facing * v * Math.cos(ang), vy: v * Math.sin(ang),
            w: sp.w * (superMode ? 1.2 : 1), h: sp.h * (superMode ? 1.2 : 1),
            dmg: sp.dmg * dmgMul, life: sp.type === 'beam' ? 70 : 110, pierce: sp.type === 'beam',
            group: this.spGroup, groupClash: !!sp.groupClash && !superMode,
            clashPadX: sp.clashPadX || 0, clashPadY: sp.clashPadY || 0, clashIgnoreY: !!sp.clashIgnoreY,
          });
          this.spN++;
        }
      } else if (!this.spFired) {
        this.spFired = true;
        const n = sp.n + (superMode && sp.type === 'fan' ? 2 : 0);
        for (let i = 0; i < n; i++) {
          if (this.spGroupCancelled) break;  // 同帧生成分支的保险：被整组抵消则不再补发
          const off = n === 1 ? 0 : (i - (n - 1) / 2);
          const ang = sp.type === 'fan' ? off * 0.2 : 0;
          const v = sp.speed * (superMode ? 1.2 : 1);
          this.game.spawnProjectile({
            owner: this, type: sp.type, color: sp.color, glow: this.cfg.glow,
            img: sp.img, burst: sp.burst,
            x: this.x + this.facing * 96, y: sp.type === 'wave' ? GROUND - 26 : this.y - 150 + off * 26,
            vx: this.facing * v * Math.cos(ang), vy: sp.type === 'fan' ? v * Math.sin(ang) : 0,
            w: sp.img ? sp.w : sp.size * (superMode ? 1.35 : 1) * (sp.type === 'beam' ? 2.6 : 1),
            h: sp.img ? sp.h : sp.size * (superMode ? 1.35 : 1),
            dmg: sp.dmg * dmgMul, life: sp.type === 'beam' ? 70 : 110, pierce: sp.type === 'beam',
            group: this.spGroup, groupClash: !!sp.groupClash && !superMode,
            clashPadX: sp.clashPadX || 0, clashPadY: sp.clashPadY || 0, clashIgnoreY: !!sp.clashIgnoreY,
          });
        }
      }
      this.vx *= 0.5;
    } else if (sp.type === 'dash') {
      this.vx = this.facing * sp.speed * (superMode ? 1.15 : 1);
      if (rel % 4 === 0) Fx.ghost((c) => this.drawSprite(c, 'special_release'), 12);
      if (rel % 3 === 0) Fx.spark(this.x, this.y - 120, sp.color, 3, 5, 4, 12);
      if (sp.trail && rel % 4 === 0) Fx.sprite(sp.trail, this.x - this.facing * 40, this.y - 120, { add: true, scale: 0.2, vs: 0.022, sMax: 0.44, rot: Math.random() * 6, life: 13, alpha: 0.9 });
    } else if (sp.type === 'rise') {
      if (rel === 0) { this.vy = -15 * (superMode ? 1.1 : 1); this.onGround = false; }
      this.vx = this.facing * sp.speed;
      if (rel % 3 === 0) { Fx.ghost((c) => this.drawSprite(c, 'special_release'), 12); Fx.spark(this.x, this.y - 100, sp.color, 3, 6, 4, 12); }
      if (sp.trail && rel % 4 === 0) Fx.sprite(sp.trail, this.x, this.y - 110, { add: true, scale: 0.22, vs: 0.022, sMax: 0.5, rot: Math.random() * 6, vr: 0.2, life: 14, alpha: 0.9 });
    } else if (sp.type === 'blink') {
      if (rel < 8) {
        this.alpha = Math.max(0, 1 - rel / 7); this.vx = 0;
        if (rel % 2 === 0) Fx.ghost((c) => this.drawSprite(c, 'special_release'), 14);
        if (sp.smoke && rel % 3 === 0) Fx.sprite(sp.smoke, this.x, this.y - 120, { add: true, scale: 0.24, vs: 0.03, sMax: 0.6, rot: Math.random() * 6, life: 14 });
      } else if (rel === 8) {
        this.alpha = 1;
        if (opp) { this.x = opp.x - opp.facing * 96; this.facing = opp.x > this.x ? 1 : -1; }
        Fx.ring(this.x, this.y - 140, sp.color, 10, 120, 12, 5);
        Fx.spark(this.x, this.y - 140, sp.color, 14, 8, 4, 16);
        if (sp.smoke) Fx.sprite(sp.smoke, this.x, this.y - 120, { add: true, scale: 0.3, vs: 0.035, sMax: 0.75, rot: Math.random() * 6, life: 16 });
        if (sp.slash) Fx.sprite(sp.slash, this.x + this.facing * 74, this.y - 150, { add: true, scale: 0.26, vs: 0.03, sMax: 0.62, flipX: this.facing > 0, life: 13 });
      } else this.vx = this.facing * 3;
    }
  }

  /* 通用超必杀演出解释器：按 cfg.super.steps 逐步执行
     步骤类型：cutin / dash / volley / blink / leap / slam / erupt / rain / beam / spin / final / recover */
  updateSuper(opp) {
    const S = this.cfg.super, c = this.cine;
    if (!c || !S || !S.steps) { this.endSuper(); return; }
    const st = S.steps[c.i];
    if (!st) { this.endSuper(); return; }
    c.t++;
    const f = this.facing;
    const go = i => { c.i = i; c.t = 0; c.n = 0; c.done = {}; };
    const next = () => go(c.i + 1);
    const T = (name, x, y, o) => Fx.sprite(name, x, y, o);
    const hit = (dmg, heavy, o) => {
      if (!opp || !opp.alive || !dmg) return false;
      dmg *= METER.damageMul;
      const hitOk = opp.takeHit(dmg, f, 20, 8, heavy, this, { ignoreBlock: true });
      if (hitOk) this.gainSuperHit();   // 超杀近战段命中回能（受每次超杀上限约束）
      if (opp.alive) { opp.locked = true; opp.setState('hit'); opp.stun = 20; }
      else { opp.locked = false; opp.hover = null; }
      if (o && o.freeze) this.game.freeze(o.freeze);
      if (o && o.shake) Fx.shake(o.shake, o.shakeF || 14);
      return true;
    };
    const hoverOpp = y => { if (opp && opp.alive) opp.hover = { x: opp.x, y: GROUND + y }; };

    // 对手已倒下：收掉残留特效，直接进入收招
    if (opp && !opp.alive && st.k !== 'recover') {
      for (const k in c.sp) { const s = c.sp[k]; if (s && s.life > 12) { s.life = 12; s.max = 12; s.vy = 0; s.vs = 0; } }
      go(S.steps.length - 1);
      return this.updateSuper(opp);
    }

    switch (st.k) {
      case 'cutin': {
        this.vx = 0;
        if (c.t === 1 && st.aura) T(st.aura, this.x, this.y - 10, { back: true, add: true, scale: 0.28, vs: 0.012, sMax: 0.7, vr: 0.06, life: st.dur + 24, alpha: 0.9 });
        if (c.t % 3 === 0) Fx.spark(this.x + (Math.random() * 180 - 90), this.y - Math.random() * 250, this.cfg.glow, 2, 3.5, 3.5, 20);
        break;
      }

      case 'dash': {                       // 突进到对手身前并命中，可把对手挑飞
        if (c.t === 1) {
          const dx = opp.x - this.x - f * (st.stop === undefined ? 100 : st.stop);
          this.vx = Math.max(st.minV || 9, Math.abs(dx) / st.dur) * (Math.sign(dx) || f);
          if (st.sfx) Sfx.play(st.sfx);
        }
        if (c.t % 2 === 0) this.afterimage(this.supFrame(), 12);
        if (c.t >= st.dur) {
          this.vx = 0;
          const h = st.hit || {};
          if (h.slash) T(h.slash, opp.x - f * 30, opp.y - 150, { add: true, scale: h.slashScale || 0.4, vs: 0.035, sMax: h.slashMax || 0.9, flipX: f > 0, life: 14 });
          if (h.burst) T(h.burst, opp.x, opp.y - 150, { add: true, scale: 0.2, vs: 0.022, sMax: 0.6, rot: Math.random() * 6, life: 12 });
          Sfx.play(h.sfx || 'hitH');
          hit(h.dmg, true, { freeze: h.freeze || 6, shake: h.shake || 12 });
          if (st.launch !== undefined) hoverOpp(st.launch);
        }
        break;
      }

      case 'volley': {                     // 连续射出贴图弹幕追打（可先后撤步）
        this.vx = c.t <= (st.backDur || 0) ? -f * (st.back || 0) : 0;
        if (st.hover !== undefined && opp && opp.alive) { if (!opp.hover) hoverOpp(st.hover); else opp.hover.y = GROUND + st.hover + Math.sin(c.t / 7) * 12; }
        if (c.n < st.n && c.t % st.gap === 1) {
          c.n++;
          const sx = this.x + f * (st.fromX || 70), sy = this.y - (st.fromY || 172);
          const tx = opp.x, ty = st.aim === 'ground' ? GROUND - 60 : opp.y - 130;
          const d = Math.hypot(tx - sx, ty - sy) || 1, v = st.speed || 30;
          this.game.spawnProjectile({
            owner: this, type: 'fan', color: this.cfg.color, glow: this.cfg.glow,
            img: st.img, burst: st.burst, cine: true,
            x: sx, y: sy, vx: (tx - sx) / d * v, vy: (ty - sy) / d * v,
            w: st.w || 190, h: st.h || 64, dmg: st.dmg || 0, life: 60, pierce: false,
          });
          if (st.slash) T(st.slash, this.x + f * 84, this.y - 164, { add: true, scale: 0.18, vs: 0.02, sMax: 0.5, flipX: f > 0, life: 8 });
          Sfx.play(st.sfx || 'ice');
        }
        break;
      }

      case 'blink': {                      // 瞬身连斩：每次出现在目标周围不同位置并斩击
        this.vx = 0; this.hover = null;
        if (st.hover !== undefined && opp && opp.alive) { if (!opp.hover) hoverOpp(st.hover); else opp.hover.y = GROUND + st.hover; }
        if (c.n < st.n && c.t % st.gap === 1) {
          const p = st.pos[c.n % st.pos.length];
          this.afterimage(this.supFrame(), 16);
          this.x = Math.max(180, Math.min(WORLD_W - 180, opp.x + f * p[0]));
          this.y = GROUND + p[1]; this.onGround = p[1] === 0; this.vy = 0;
          this.facing = opp.x >= this.x ? 1 : -1;
          if (st.smoke) T(st.smoke, this.x, this.y - 120, { add: true, scale: 0.3, vs: 0.03, sMax: 0.7, rot: Math.random() * 6, life: 14 });
          if (st.slash) T(st.slash, opp.x, opp.y - 140, { add: true, scale: st.slashScale || 0.36, vs: 0.03, sMax: st.slashMax || 0.85, rot: (st.rot || 0) + (st.spin === false ? 0 : c.n * 0.9), flipX: c.n % 2 === 1, life: 12 });
          if (st.burst) T(st.burst, opp.x, opp.y - 140, { add: true, scale: 0.16, vs: 0.02, sMax: 0.5, rot: Math.random() * 6, life: 10 });
          hit(st.dmg, false, { freeze: st.freeze || 3, shake: st.shake || 6 });
          Sfx.play(st.sfx || 'hitL');
          c.n++;
        }
        break;
      }

      case 'leap': {                       // 跃起悬停到目标斜上方，并可生成一个待下砸的特效
        if (c.t === 1) {
          this.hover = { x: opp.x - f * (st.dx === undefined ? 300 : st.dx), y: GROUND + (st.dy === undefined ? -230 : st.dy) };
          Sfx.play('jump');
          if (st.aura) T(st.aura, this.x, this.y - 120, { add: true, scale: 0.3, vs: 0.012, sMax: 0.7, vr: 0.08, life: 26, alpha: 0.8 });
        }
        if (c.t % 2 === 0) this.afterimage(this.supFrame(), 12);
        const sp = st.spawn;
        if (sp && c.t === (sp.t || 5)) {
          const ax = sp.at === 'self' ? this.x : opp.x;
          c.sp[sp.id || 'giant'] = T(sp.sprite, ax, GROUND + sp.y, { scale: sp.scale || 0.2, vs: sp.vs || 0.05, sMax: sp.sMax || 1, life: 600, alpha: 1, fade: 'none', add: !!sp.add, rot: sp.rot || 0 });
          if (sp.glow) T(sp.glow, ax, GROUND + (sp.glowY === undefined ? sp.y : sp.glowY), { add: true, scale: 0.36, vs: 0.016, sMax: 0.6, vr: 0.1, life: 30, alpha: 0.7 });
          Sfx.play(st.sfx || 'ice');
        }
        break;
      }

      case 'slam': {                       // 把生成好的特效砸向对手，命中后对手砸回地面
        if (c.t === 1) { Sfx.play('whoosh'); if (st.hold !== false) this.hover = { x: this.x, y: this.y }; }
        const g = c.sp[st.ref || 'giant'];
        if (g) {
          if (st.settle) { g.vs = 0; g.scale = st.settle; }
          g.vy = c.done.hit ? 0 : (st.vy || 46);
          const toY = GROUND + (st.toY === undefined ? -384 : st.toY);
          if (!c.done.hit && g.y >= toY) {
            c.done.hit = true; g.y = toY; g.vy = 0; g.life = st.fade || 10; g.max = g.life;
            if (st.landWait) { this.hover = null; this.vy = Math.max(this.vy, 10); }
            const h = st.hit || {};
            hit(h.dmg, true, { freeze: h.freeze || 9, shake: h.shake || 24 });
            if (opp && opp.alive) { opp.hover = null; opp.vy = st.bounceY === undefined ? 28 : st.bounceY; opp.vx = f * (st.bounceX || 5); opp.onGround = false; }
            if (h.burst) {
              T(h.burst, opp.x, GROUND - 140, { add: true, scale: 0.45, vs: 0.04, sMax: 0.8, rot: Math.random() * 6, life: 18 });
              T(h.burst, opp.x + 70, GROUND - 40, { scale: 0.26, vs: 0.03, sMax: 0.45, life: 16 });
              T(h.burst, opp.x - 70, GROUND - 40, { scale: 0.26, vs: 0.03, sMax: 0.45, life: 16 });
            }
            Fx.spark(opp.x, GROUND - 60, this.cfg.glow, 26, 14, 5, 26);
            Fx.dust(opp.x, GROUND, 0);
            Sfx.play(h.sfx || 'shatter'); Sfx.play('hitH');
            Fx.screenFlash(h.flashColor || '#ffffff', h.flash === undefined ? 0.45 : h.flash);
          }
        }
        break;
      }

      case 'erupt': {                      // 地面特效破土升起，接近完全展开时命中
        if (c.t === 1) {
          c.sp.pillar = T(st.sprite, opp.x, GROUND + (st.baseY === undefined ? 8 : st.baseY), { ay: 1, scale: st.scale || 0.08, vs: st.vs || 0.05, sMax: st.sMax || 0.62, life: st.dur + (st.linger || 18), alpha: 1, add: !!st.add });
          if (st.aura) T(st.aura, opp.x, GROUND - 14, { back: true, add: true, scale: 0.3, vs: 0.03, sMax: 0.7, vr: 0.1, life: 30 });
          Sfx.play(st.sfx || 'ice');
        }
        if (c.t === (st.hitAt || 9)) {
          const h = st.hit || {};
          hit(h.dmg, true, { freeze: h.freeze || 12, shake: h.shake || 28 });
          if (opp && opp.alive) { opp.hover = null; opp.vy = h.launchY === undefined ? -13 : h.launchY; opp.vx = f * (h.launchX || 7); opp.onGround = false; }
          if (h.burst) T(h.burst, opp.x, GROUND - 300, { add: true, scale: 0.55, vs: 0.05, sMax: 0.95, rot: Math.random() * 6, life: 20 });
          Fx.spark(opp.x, GROUND - 200, '#ffffff', 30, 16, 6, 28);
          Fx.ring(opp.x, GROUND - 120, this.cfg.glow, 20, 320, 20, 8);
          Sfx.play(h.sfx || 'shatter'); Sfx.play('hitH');
          if (h.ko !== false) Sfx.play('ko');
          Fx.screenFlash(h.flashColor || '#eaf8ff', h.flash === undefined ? 0.7 : h.flash);
        }
        break;
      }

      case 'rain': {                       // 特效从空中连续坠落砸向对手
        this.vx = 0;
        if (st.hover !== undefined && opp && opp.alive) { if (!opp.hover) hoverOpp(st.hover); else opp.hover.y = GROUND + st.hover; }
        if (c.n < st.n && c.t % st.gap === 1) {
          c.n++;
          const tx = opp.x + (Math.random() * 2 - 1) * (st.spread || 50), ty = st.aim === 'ground' ? GROUND - 40 : opp.y - 120;
          const sy = st.fromY === undefined ? -90 : st.fromY, sx = tx + (st.fromDX || 0);
          const d = Math.hypot(tx - sx, ty - sy) || 1, v = st.speed || 26;
          this.game.spawnProjectile({
            owner: this, type: 'fan', color: this.cfg.color, glow: this.cfg.glow,
            img: st.img, burst: st.burst, cine: true, upright: !!st.upright,
            x: sx, y: sy, vx: (tx - sx) / d * v, vy: (ty - sy) / d * v,
            w: st.w || 150, h: st.h || 150, dmg: st.dmg || 0, life: 60, pierce: false,
          });
          Sfx.play(st.sfx || 'ice');
        }
        break;
      }

      case 'beam': {                       // 蓄力后发射贯穿全场的贴图光束，多段命中
        this.vx = 0;
        if (c.t === 1 && st.aura) T(st.aura, this.x + f * 60, this.y - 150, { add: true, scale: 0.2, vs: 0.03, sMax: 0.7, vr: 0.1, life: st.charge + 8 });
        if (c.t === st.charge) {
          Sfx.play(st.sfx || 'fire'); Fx.shake(14, 20);
          c.sp.beam = T(st.sprite, this.x + f * (st.fromX || 130), this.y - (st.fromY || 150),
            { add: true, rot: st.rot || 0, ax: st.ax === undefined ? 0.5 : st.ax,
              flipX: st.dir === 'right' ? f < 0 : (st.dir === 'left' ? f > 0 : (f > 0 && !!st.flip)),
              sx: st.len || 3, sy: st.thick || 0.6, scale: st.scale || 1, life: st.dur - st.charge, fade: 'both', alpha: 0.95 });
        }
        if (c.t > st.charge && c.t % (st.hitEvery || 5) === 0) {
          if ((opp.x - this.x) * f > 0) hit(st.dmg, false, { shake: 6 });
          if (st.burst) T(st.burst, opp.x, opp.y - 140, { add: true, scale: 0.3, vs: 0.03, sMax: 0.7, rot: Math.random() * 6, life: 12 });
        }
        break;
      }

      case 'spin': {                       // 环绕自身的旋转特效（旋风 / 光环），可同时升空
        if (c.t === 1) {
          c.sp.spin = T(st.sprite, this.x, this.y - (st.cy || 120), { add: !!st.add, scale: st.scale || 0.5, vs: st.vs || 0.01, sMax: st.sMax || 1, vr: st.vr || 0.25, life: st.dur, alpha: 0.95, fade: 'both' });
          if (st.rise) { this.vy = st.rise; this.onGround = false; }
          if (st.hoverY !== undefined) this.hover = { x: this.x, y: GROUND + st.hoverY };
        }
        if (c.sp.spin) { c.sp.spin.x = this.x; c.sp.spin.y = this.y - (st.cy || 120); }
        if (st.hitEvery && c.t % st.hitEvery === 0 && Math.abs(opp.x - this.x) < (st.range || 220)) hit(st.dmg, false, { freeze: 2, shake: 5 });
        if (c.t % 3 === 0) Fx.spark(this.x, this.y - 120, this.cfg.glow, 2, 6, 4, 14);
        break;
      }

      case 'final': {                      // 终结：巨大贴图特效在对手处爆发
        this.vx = 0;
        if (c.t === 1 && st.sprite) T(st.sprite, opp.x, GROUND + (st.y === undefined ? -200 : st.y), { add: !!st.add, scale: st.scale || 0.3, vs: st.vs || 0.06, sMax: st.sMax || 1.2, life: st.dur, alpha: 1, rot: st.rot || 0, vr: st.vr || 0 });
        if (c.t === (st.hitAt || 12)) {
          const h = st.hit || {};
          hit(h.dmg, true, { freeze: h.freeze || 12, shake: h.shake || 26 });
          if (opp && opp.alive) { opp.hover = null; opp.vy = h.launchY === undefined ? -15 : h.launchY; opp.vx = f * (h.launchX || 8); opp.onGround = false; }
          if (h.burst) T(h.burst, opp.x, opp.y - 140, { add: true, scale: 0.5, vs: 0.06, sMax: 1.1, rot: Math.random() * 6, life: 20 });
          Fx.spark(opp.x, opp.y - 140, '#ffffff', 30, 16, 6, 28);
          Fx.ring(opp.x, opp.y - 140, this.cfg.glow, 20, 340, 22, 8);
          Sfx.play(h.sfx || 'shatter'); Sfx.play('hitH'); Sfx.play('ko');
          Fx.screenFlash(h.flashColor || '#ffffff', h.flash === undefined ? 0.7 : h.flash);
        }
        break;
      }

      case 'recover': {
        this.vx *= 0.6;
        if (opp && opp.locked) { opp.locked = false; opp.hover = null; if (opp.alive) { opp.setState('hit'); opp.stun = 26; } }
        if (c.t >= st.dur) { this.endSuper(); return; }
        break;
      }
    }
    if (st.k !== 'recover' && c.t >= st.dur) {
      if (st.k === 'slam') {
        if (st.landWait) {
          // 下砸姿势保持到落地：命中后已解除悬停，未落地前继续停留在 slam（sup_2），落地后才进入下一步
          if (!this.onGround) return;
        } else if (st.keep !== true) {
          this.hover = null; this.vy = 0;
        }
      }
      next();
    }
  }

  /* o: { blockStun, noSpark } */
  takeHit(dmg, dir, stun, push, heavy, from, o) {
    this.wasBlocked = false;   // 本次是否被格挡（供 game.js 给进攻方发“被防回能”）
    // 超杀仅开场 superVulnFrames 帧（约0.5s）可被打断；之后（含cutin后段、攻击段）霸体
    const superVuln = this.state === 'super' && this.cine && this.cine.i === 0 && this.cine.t < METER.superVulnFrames;
    if (this.state === 'ko') return false;
    if (this.state === 'super' && !superVuln) return false;
    // 超杀攻击段命中（o.ignoreBlock）无视格挡：全额伤害并破防；普通攻击/必杀仍可格挡
    const blocking = this.state === 'block' && dir === -this.facing && !(o && o.ignoreBlock);
    if (blocking) {
      this.wasBlocked = true;
      // 格挡只减伤、不锁1：磨血可一直扣到0并KO（残血龟缩不再无敌）；比例由 blockChipMul 调
      this.hp = Math.max(0, this.hp - dmg * METER.blockChipMul);
      this.vx = dir * push * 0.6; this.stun = (o && o.blockStun) || 9;
      this.gainBlock(4);
      Fx.hitSpark(this.x + this.facing * 40, this.y - 160, '#9fd8ff', false);
      Sfx.play('block');
      if (this.hp <= 0) {                       // 格挡被磨死：播KO倒地，交给 game.js 判负
        this.setState('ko'); this.vx = dir * 9; this.vy = -11; this.onGround = false;
        Sfx.play('ko'); Fx.shake(14, 20);
      }
      return false;
    }
    // 反击：对方正在出招的前摇里被打中 → 伤害 +20%、顿帧更长、提示音
    const counter = (this.state === 'punch' || this.state === 'kick' || this.state === 'special') && this.st < 12;
    this.wasCounter = counter;
    if (counter) dmg *= 1.2;
    this.hp -= dmg;
    // 被超杀攻击段命中：走“每套超杀受击回能”上限；其余受击正常 +8
    if (from && from.superGainOpen) this.gainSuperHurt(from);
    else this.gainHit(4);
    this.vx = dir * push; this.vy = heavy ? -7 : -2.5; if (heavy) this.onGround = false;
    this.hitShake = heavy ? 10 : 7;
    Fx.hitSpark(this.x + dir * -10, this.y - 150, from && from.cfg ? from.cfg.color : '#fff', heavy);
    if (counter) { Sfx.play('counter'); Fx.ring(this.x, this.y - 150, '#ffffff', 10, 150, 14, 5); }
    Sfx.play(heavy ? 'hitH' : 'hitL');
    if (this.hp <= 0) {
      this.hp = 0; this.setState('ko'); this.vx = dir * 9; this.vy = -11; this.onGround = false;
      Sfx.play('ko'); Fx.shake(14, 20);
    } else { this.setState('hit'); this.stun = stun; }
    if (superVuln) this.interruptSuper();
    return true;
  }

  drawSprite(ctx, name, alpha) {
    const f = this.meta.frames[name]; if (!f) return;
    const k = this.k;
    ctx.save();
    ctx.translate(this.x + (this.drawOx || 0), this.y);
    ctx.scale(this.facing === 1 ? -1 : 1, 1);
    if (this.sx !== 1 || this.sy !== 1) ctx.scale(this.sx, this.sy);   // 以脚底为轴压缩拉伸
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    ctx.drawImage(this.img, f.x, f.y, f.w, f.h, -f.ax * k, -f.ay * k, f.w * k, f.h * k);
    ctx.restore();
  }

  draw(ctx) {
    const name = this.frame();
    this.drawOx = this.hitShake > 0 ? (Math.random() * 2 - 1) * Math.min(4, this.hitShake * 0.5) : 0;
    // 姿势族切换 → 交叉溶解：把上一张姿势淡出 3 帧，抹掉序列帧的硬切
    const fam = famOf(name);
    if (this.lastDrawn && name !== this.lastDrawn && fam !== this.family) { this.prevFrame = this.lastDrawn; this.blendT = BLEND_FRAMES; }
    this.lastDrawn = name; this.family = fam;

    // 地面阴影
    const sh = Math.max(0.25, 1 - (GROUND - this.y) / 420);
    ctx.save(); ctx.globalAlpha = 0.34 * sh; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(this.x, GROUND + 6, 74 * sh, 13 * sh, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();

    ctx.save();
    if (this.alpha < 1) ctx.globalAlpha = this.alpha;
    if (this.blendT > 0 && this.prevFrame && this.alpha >= 1) {
      this.drawSprite(ctx, this.prevFrame, (this.blendT / BLEND_FRAMES) * 0.55);
      this.blendT--;
    }
    this.drawSprite(ctx, name);
    ctx.restore();

    if (this.state === 'hit' && this.st < 4) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55; this.drawSprite(ctx, name); ctx.restore();
    }
    if (this.state === 'special' && this.st < SP.charge) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + 0.25 * Math.sin(this.st * 0.9);
      this.drawSprite(ctx, name); ctx.restore();
    }
    if (this.state === 'super' && this.cine && this.cfg.super && this.cfg.super.steps) {
      const k = (this.cfg.super.steps[this.cine.i] || {}).k;
      if (k === 'cutin' || k === 'volley' || k === 'beam') {
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3 + 0.2 * Math.sin(this.tick * 0.5);
        this.drawSprite(ctx, name); ctx.restore();
      }
    }
  }
}
