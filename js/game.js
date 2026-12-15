/* 主循环：加载、输入、选人、场景、对战流程、弹幕、HUD */
const Game = (() => {
  const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
  const images = {};
  /* ---------- 设计系统：墨焰 Ink & Ember（图元与字体见 ui.js，布局在本文件下半部分） ---------- */
  const DS = UI.T, FNT = UI.F;
  const keys = {}, pressed = {};
  let touch = { left: false, right: false, up: false, down: false, punch: false, kick: false, special: false, super: false };
  let screen = 'loading', loadP = 0, loadTotal = 0;
  let mode = 'cpu', sel = { p1: 0, p2: 1, stage: 0, phase: 'p1' };
  let f1 = null, f2 = null, ai = null, projectiles = [];
  let cam = 0, tick = 0, freeze = 0, slowmo = 0;
  let cutin = null;                 // 超必杀特写演出
  let round = 1, win1 = 0, win2 = 0, timer = 60, phase = 'intro', pt = 0, banner = '', winner = null;
  let amb = [];
  // —— 演出状态 ——
  let bannerT = 0, bannerTTL = 9999;           // 大字提示（ROUND 1 / FIGHT / K.O. …）与它的存活帧数（用于退场动画）
  let pops = [];                                // 飘出的伤害数字
  let punch = 0;                                // 重击瞬间的镜头"冲击变焦"（0~1，逐帧衰减）
  let koAcc = 0, koZoom = 1, koFocus = null; // KO 慢动作 + 镜头推近
  let comboShow = null, counterShow = null;  // 连击数 / 反击提示
  let lbK = 0;                               // 超必杀电影黑边
  const easeOut = k => 1 - Math.pow(1 - k, 3);

  /* ---------- 输入 ---------- */
  const MAP1 = { KeyA: 'l', KeyD: 'r', KeyW: 'u', KeyS: 'd', KeyJ: 'p', KeyK: 'k', KeyL: 's', KeyU: 'x' };
  const MAP2 = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd',
                 Numpad1: 'p', Numpad2: 'k', Numpad3: 's', Numpad4: 'x',
                 Digit1: 'p', Digit2: 'k', Digit3: 's', Digit4: 'x' };
  addEventListener('keydown', e => {
    Sfx.init();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    // 对战中 2P 的拳/踢/必杀/超杀是数字键 1~4：必须拦掉默认行为，
    // 否则焦点若还在下拉框上，按 1 会触发它的"键入匹配"把对战模式改掉
    else if (screen === 'fight' && /^(Digit|Numpad)[1-4]$/.test(e.code)) e.preventDefault();
    if (!keys[e.code]) pressed[e.code] = true;
    keys[e.code] = true;
    onKey(e.code);
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  cv.addEventListener('click', e => { Sfx.init(); const r = cv.getBoundingClientRect(); onClick((e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height); });

  function readInput(map) {
    const o = { left: false, right: false, up: false, down: false, upPressed: false,
                punchPressed: false, kickPressed: false, specialPressed: false, superPressed: false };
    for (const code in map) {
      const k = map[code];
      if (keys[code]) { if (k === 'l') o.left = true; if (k === 'r') o.right = true; if (k === 'u') o.up = true; if (k === 'd') o.down = true; }
      if (pressed[code]) {
        if (k === 'u') o.upPressed = true; if (k === 'p') o.punchPressed = true; if (k === 'k') o.kickPressed = true;
        if (k === 's') o.specialPressed = true; if (k === 'x') o.superPressed = true;
      }
    }
    return o;
  }
  function touchInput() {
    const o = { left: touch.left, right: touch.right, up: touch.up, down: touch.down, upPressed: touch.upPressed,
                punchPressed: touch.punchPressed, kickPressed: touch.kickPressed, specialPressed: touch.specialPressed, superPressed: touch.superPressed };
    touch.upPressed = touch.punchPressed = touch.kickPressed = touch.specialPressed = touch.superPressed = false;
    return o;
  }

  /* ---------- 菜单 ---------- */
  function onKey(code) {
    const m1 = MAP1[code], m2 = MAP2[code];
    if (screen === 'title') { if (m1 || m2 || code === 'Enter' || code === 'Space') { Sfx.play('ok'); screen = 'select'; } return; }
    if (screen === 'select') {
      const k = m1 || m2; if (!k && code !== 'Enter') return;
      const cur = sel.phase === 'p1' ? 'p1' : sel.phase === 'p2' ? 'p2' : 'stage';
      const n = cur === 'stage' ? STAGES.length : ROSTER.length;
      if (k === 'l' || code === 'ArrowLeft') { sel[cur] = (sel[cur] + n - 1) % n; Sfx.play('ui'); }
      else if (k === 'r' || code === 'ArrowRight') { sel[cur] = (sel[cur] + 1) % n; Sfx.play('ui'); }
      else if (k === 'u' || k === 'd') { if (cur !== 'stage') { sel[cur] = (sel[cur] + 4) % n; Sfx.play('ui'); } }
      else if (k === 'p' || k === 'k' || code === 'Enter') { Sfx.play('ok'); advanceSel(); }
      else if (k === 's') { sel.phase = 'p1'; }
      return;
    }
    if (screen === 'result') {
      if (m1 === 'p' || code === 'Enter' || code === 'Space') { Sfx.play('ok'); screen = 'select'; sel.phase = 'p1'; }
      if (code === 'Escape' || m1 === 's') { screen = 'title'; }
      return;
    }
    if (screen === 'fight' && code === 'Escape') { screen = 'select'; sel.phase = 'p1'; }
  }
  function advanceSel() {
    if (sel.phase === 'p1') sel.phase = 'p2';
    else if (sel.phase === 'p2') sel.phase = 'stage';
    else startMatch();
  }
  function onClick(x, y) {
    if (screen === 'title') { Sfx.play('ok'); screen = 'select'; return; }
    if (screen === 'result') { Sfx.play('ok'); screen = 'select'; sel.phase = 'p1'; return; }
    if (screen !== 'select') return;
    if (sel.phase === 'stage') {
      for (let i = 0; i < STAGES.length; i++) {
        const c = stageRect(i);
        if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) { sel.stage = i; Sfx.play('ok'); startMatch(); return; }
      }
      return;
    }
    for (let i = 0; i < ROSTER.length; i++) {
      const c = cardOuter(i);
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
        const cur = sel.phase;
        if (sel[cur] === i) { Sfx.play('ok'); advanceSel(); }
        else { sel[cur] = i; Sfx.play('ui'); }
        return;
      }
    }
  }
  /* 选人卡：内容区与点击判定外沿（外沿略放大，更好点） */
  const CARD_W = 118, CARD_H = 172, CARD_GAP = 128, CARD_X0 = 133, CARD_Y = 500;
  function cardRect(i) { return { x: CARD_X0 + i * CARD_GAP, y: CARD_Y, w: CARD_W, h: CARD_H }; }
  function cardOuter(i) {
    const c = cardRect(i);
    return { x: c.x - 10, y: c.y - 10, w: c.w + 20, h: c.h + 20 };
  }
  function stageRect(i) { return { x: 70 + i * 390, y: 250, w: 360, h: 203 }; }

  /* ---------- 对战 ---------- */
  function startMatch() {
    mode = document.getElementById('modeSel').value;
    f1 = new Fighter(ROSTER[sel.p1].id, api);
    f2 = new Fighter(ROSTER[sel.p2].id, api);
    ai = mode === 'cpu' ? new AI(+document.getElementById('lvSel').value) : null;
    round = 1; win1 = 0; win2 = 0; screen = 'fight'; startRound();
    // 下拉框 / 按钮若留着键盘焦点，对战里按数字键会触发下拉框的"键入匹配"，
    // 把模式悄悄改掉（2P 的拳键就是数字 1）→ 这里统一移走焦点
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  function startRound() {
    const m1 = f1.meter, m2 = f2.meter;
    f1.reset(WORLD_W / 2 - 220, 1); f2.reset(WORLD_W / 2 + 220, -1);
    f1.meter = m1; f2.meter = m2;
    f1.ghostHp = f1.hp; f2.ghostHp = f2.hp; f1.gd = 0; f2.gd = 0;
    projectiles = []; Fx.clear(); cutin = null; timer = 60; phase = 'intro'; pt = 0; winner = null; slowmo = 0; freeze = 0;
    banner = ''; bannerT = 0; bannerTTL = 9999; koAcc = 0; koZoom = 1.14; koFocus = null; comboShow = null; counterShow = null; pops = []; punch = 0;
    for (const f of [f1, f2]) { f.comboN = 0; f.comboDmg = 0; f.comboT = 0; }
    amb = [];
    for (let i = 0; i < 40; i++) amb.push(newAmb(true));
  }
  function spawnProjectile(p) {
    p.t = 0; p.hit = false; p.dead = false;
    if (p.img) {
      const im = Fx.images[p.img];
      p.scale = im ? p.w / im.width : 0.2;
      if (p.upright) {
        p.rot = 0;
      } else {
        // 贴图原生朝左：向右时靠 flipX 镜像，旋转角直接用速度角 θ；
        // 向左时不能再用 θ（水平会是 π，等于把图转180°上下颠倒），
        // 要换算成相对朝左方向的小角度 θ-π（水平向左时为 0）。
        const th = Math.atan2(p.vy, p.vx);
        p.rot = p.vx < 0 ? th - Math.PI : th;
      }
    }
    projectiles.push(p);
    if (p.type === 'beam') Fx.spark(p.x, p.y, p.glow, 10, 8, 4, 14);
  }
  function showCutin(img, name, cfg) { cutin = { img, name, cfg, t: 0, dur: 52 }; }
  function setFreeze(n) { freeze = Math.max(freeze, n); }
  function newAmb(init) {
    const st = STAGES[sel.stage].id;
    const p = { x: Math.random() * (W + 200) - 100, y: init ? Math.random() * H : -10, s: 0.6 + Math.random() * 1.6 };
    if (st === 'temple') { p.vx = -0.6 - Math.random(); p.vy = 0.5 + Math.random() * 0.8; p.c = 'rgba(255,200,220,0.7)'; p.r = 3 + Math.random() * 3; p.type = 'petal'; }
    else if (st === 'city') { p.vx = -1.5; p.vy = 9 + Math.random() * 5; p.c = 'rgba(170,200,255,0.35)'; p.r = 1.5; p.type = 'rain'; }
    else { p.vx = -0.4 + Math.random() * 0.8; p.vy = -0.5 - Math.random(); p.c = 'rgba(255,170,80,0.8)'; p.r = 2 + Math.random() * 2; p.type = 'ember'; if (init) p.y = Math.random() * H; else p.y = H + 10; }
    return p;
  }

  function hitCheck(att, def) {
    // 超杀仅开场 superVulnFrames 帧可被普通攻击打断，之后霸体；被演出锁定的对手不参与普通判定
    const defSuperVuln = def.state === 'super' && def.cine && def.cine.i === 0 && def.cine.t < METER.superVulnFrames;
    const defSuperArmor = def.state === 'super' && !defSuperVuln;
    if (def.locked || att.state === 'super' || defSuperArmor) return;
    const ab = att.atkbox(); if (!ab) return;
    const hb = def.hurtbox();
    if (ab.x < hb.x + hb.w && ab.x + ab.w > hb.x && ab.y < hb.y + hb.h && ab.y + ab.h > hb.y) {
      if (att.state === 'special') {
        const sp = att.cfg.sp, n = sp.n + (att.superMode ? 2 : 0);
        if (att.multiHit >= n || att.st - att.lastHit < 7) return;
        att.multiHit++; att.lastHit = att.st;
        const heavy = att.superMode || sp.type !== 'dash';
        const dmg = sp.dmg * (att.superMode ? 1.8 : 1) * comboScale(att, def) * METER.damageMul;
        att.hitConfirm = true;
        if (def.takeHit(dmg, att.facing, 20, 10, heavy, att)) {
          freeze = HITSTOP.special; att.gainOffense(6);
          punch = Math.max(punch, heavy ? 0.9 : 0.5);
          registerHit(att, def, dmg);
          if (sp.burst) {
            Fx.sprite(sp.burst, def.x, def.y - 140, { add: true, scale: 0.18, vs: 0.03, sMax: 0.6, rot: Math.random() * 6, life: 14 });
            Fx.sprite(sp.burst, def.x, def.y - 140, { scale: 0.12, vs: 0.02, sMax: 0.4, rot: Math.random() * 6, life: 16 });
            Fx.shake(7, 10); Sfx.play('shatter');
          }
        } else {
          freeze = 4;
          if (def.wasBlocked) att.gainOffense(6 * METER.blockedOffenseMul); // 必杀被防：进攻方回一半
        }
      } else {
        if (att.hitDone) return;
        att.hitDone = true;
        const a = ATK[att.state];
        const airAtk = !att.onGround;              // 空中跳攻：伤害/命中硬直/格挡压制强化
        let dmg = a.dmg * comboScale(att, def) * METER.damageMul;
        if (airAtk) dmg *= METER.airAtkMul;
        const hitStun = a.stun + (airAtk ? METER.airAtkStunBonus : 0);
        const blockStun = a.blockStun + (airAtk ? METER.airAtkBlockStunBonus : 0);
        att.hitConfirm = true;                      // 命中或被防都算"确认"，可以取消接必杀
        if (def.takeHit(dmg, att.facing, hitStun, a.push, a.heavy, att, { blockStun })) {
          freeze = a.heavy ? HITSTOP.heavy : HITSTOP.light;
          punch = Math.max(punch, a.heavy ? 1 : 0.45);   // 重击时镜头轻微冲击变焦
          att.gainOffense(a.meter);
          registerHit(att, def, dmg);
          if (a.heavy) Fx.shake(9, 12);
        } else {
          freeze = 4;                              // 被防：短顿帧 + 金属磕碰音
          if (def.wasBlocked) att.gainOffense(a.meter * METER.blockedOffenseMul); // 普攻被防：进攻方回一半
        }
      }
      if (def.wasCounter) { counterShow = { t: 0, x: def.x - cam, y: def.y - 250 }; }
    }
  }

  /* 连击：防守方在 comboT 帧内再次挨打算连段；连段越长伤害越低（街霸式的伤害递减） */
  function comboScale(att, def) {
    if (!def || !att) return 1;
    const n = (def.comboT > 0 ? (att.comboN || 0) + 1 : 1);
    return n <= 2 ? 1 : Math.max(0.5, 1 - 0.12 * (n - 2));
  }
  function registerHit(att, def, dmg) {
    if (!att || !def) return;
    if (def.comboT > 0) { att.comboN = (att.comboN || 0) + 1; att.comboDmg = (att.comboDmg || 0) + dmg; }
    else { att.comboN = 1; att.comboDmg = dmg; }
    def.comboT = 55;
    if (att.comboN >= 2) { comboShow = { side: att === f1 ? 1 : 2, n: att.comboN, dmg: att.comboDmg, t: 0 }; if (att.comboN === 2) Sfx.play('tick'); }
    // 伤害数字从受击处飘出（连段后段变小，避免刷屏）
    if (pops.length < 14 && (att.comboN || 1) <= 6) pops.push({ x: def.x + (Math.random() * 2 - 1) * 30, y: def.y - 232 - Math.random() * 30, v: Math.max(1, Math.round(dmg)), t: 0, big: dmg >= 9 });
  }
  function roundLabel() { return round >= 3 ? 'FINAL ROUND' : 'ROUND ' + round; }
  function roundVoice() { return round >= 3 ? 'Final Round' : (round === 2 ? 'Round Two' : 'Round One'); }
  function startKO() {
    phase = 'ko'; pt = 0; koAcc = 0;
    const dbl = !f1.alive && !f2.alive;
    banner = dbl ? 'DOUBLE K.O.' : 'K.O.'; bannerT = 0; bannerTTL = 118;
    freeze = 20;                                    // 终结一击的长顿帧
    punch = 1.6;
    koFocus = f1.alive ? f2 : f1;
    Sfx.play('ko'); Sfx.duck(0.12, 2.6); Sfx.say(dbl ? 'Double K O' : 'K O');
    Fx.shake(18, 26); Fx.screenFlash('#ffffff', 0.85);
    comboShow = null;
  }

  function updateFight() {
    if (phase === 'intro') {
      if (pt === 18) { banner = roundLabel(); bannerT = 0; bannerTTL = 78; Sfx.play('round'); Sfx.say(roundVoice()); }
      if (pt === 76) Sfx.play('swell');                                    // FIGHT 前的蓄势上扬
      if (pt === 96) { banner = 'FIGHT!'; bannerT = 0; bannerTTL = 36; Sfx.play('fight'); Sfx.say('Fight'); Fx.screenFlash('#ffffff', 0.3); Fx.shake(6, 10); }
      if (pt > 132) { phase = 'fight'; banner = ''; }
    }
    if (banner) bannerT++;
    if (comboShow && ++comboShow.t > 80) comboShow = null;
    if (counterShow && ++counterShow.t > 34) counterShow = null;
    if (punch > 0) punch = Math.max(0, punch - 0.09);
    for (let i = pops.length - 1; i >= 0; i--) { if (++pops[i].t > 46) pops.splice(i, 1); }
    for (const f of [f1, f2]) { if (f.comboT > 0) { f.comboT--; if (f.comboT === 0) { f.comboN = 0; f.comboDmg = 0; } } }
    const i1 = readInput(MAP1);
    const t1 = touchInput();
    for (const k in t1) if (t1[k]) i1[k] = t1[k];
    const i2 = (mode === 'cpu' && ai) ? ai.makeInput(f2, f1, projectiles) : readInput(MAP2);
    const NUL = { left: false, right: false, up: false, down: false };
    const live = phase === 'fight';
    if (!live) { i1.left = i1.right = i1.up = i1.down = false; i1.upPressed = i1.punchPressed = i1.kickPressed = i1.specialPressed = i1.superPressed = false;
                 i2.left = i2.right = i2.up = i2.down = false; i2.upPressed = i2.punchPressed = i2.kickPressed = i2.specialPressed = i2.superPressed = false; }

    if (phase === 'fight' || phase === 'ko' || phase === 'over') {
      let run = true;
      if (freeze > 0) {
        // 顿帧期间世界不动，但按键必须照常记进缓冲，否则重击会"吞掉"玩家的后续指令
        f1.bufferInput(i1); f2.bufferInput(i2);
        freeze--; run = false;
      }
      else if (phase === 'ko') {                       // KO 慢动作：1/3 速 → 1/2 速 → 恢复
        const slow = pt < 42 ? 3 : (pt < 84 ? 2 : 1);
        koAcc += 1 / slow;
        if (koAcc >= 1) koAcc -= 1; else run = false;
      }
      if (run) {
        if (f1.forceSuper) { f1.forceSuper = false; f1.meter = 100; f1.startSuper(f2); }
        if (f1.forceSpecial) { f1.forceSpecial = false; f1.meter = Math.max(f1.meter, f1.specialCost()); f1.startSpecial(false); }
        f1.update(i1, f2); f2.update(i2, f1);
        // 身体不重叠
        const dx = f2.x - f1.x, min = 112;
        if (Math.abs(dx) < min && f1.onGround && f2.onGround &&
            f1.state !== 'super' && f2.state !== 'super' && !f1.locked && !f2.locked) {
          const push = (min - Math.abs(dx)) / 2, s = dx >= 0 ? 1 : -1;
          f1.x -= s * push; f2.x += s * push;
        }
        hitCheck(f1, f2); hitCheck(f2, f1);
        updateProjectiles();
        for (const f of [f1, f2]) {
          if (f.ghostHp > f.hp) { if (f.gd > 0) f.gd--; else f.ghostHp = Math.max(f.hp, f.ghostHp - 0.9); }
          else f.ghostHp = f.hp;
        }
        if (phase === 'fight') {
          if (pt % 60 === 0 && pt > 0 && f1.state !== 'super' && f2.state !== 'super') { timer--; if (timer <= 10 && timer > 0) Sfx.play('beep'); }
          // 残血心跳（任一方低于 20%）；必杀槽充满提示音
          const lowHp = (f1.hp > 0 && f1.hp < f1.cfg.hp * 0.2) || (f2.hp > 0 && f2.hp < f2.cfg.hp * 0.2);
          if (lowHp && pt % 42 === 0) Sfx.play('heart');
          for (const f of [f1, f2]) { if (f.meter >= 100) { if (!f.maxPlayed) { f.maxPlayed = true; Sfx.play('max'); } } else f.maxPlayed = false; }
          if (!f1.alive || !f2.alive) startKO();
          else if (timer <= 0) { timer = 0; endRound(true); }
        }
      }
    } else if (phase === 'intro') {
      f1.update({ left: false, right: false }, f2); f2.update({ left: false, right: false }, f1);
    }
    pt++;

    if (phase === 'ko') { if (pt > 118) awardRound(false); }
    if (phase === 'over') { if (pt > 150) { if (win1 >= 2 || win2 >= 2) screen = 'result'; else { round++; startRound(); } } }

    const mid = (f1.x + f2.x) / 2;
    cam += (Math.max(0, Math.min(WORLD_W - W, mid - W / 2)) - cam) * 0.12;
    for (const p of amb) { p.x += p.vx; p.y += p.vy; if (p.y > H + 20 || p.y < -20 || p.x < -120 || p.x > W + 120) Object.assign(p, newAmb(false)); }
  }

  // 对波爆炸：两个敌方飞行道具相撞时的抵消特效
  function projectileClash(x, y, a, b) {
    Fx.spark(x, y, '#ffffff', 14, 10, 5, 18);
    Fx.spark(x, y, a.glow || a.color || '#ffd75e', 9, 8, 4, 15);
    Fx.spark(x, y, b.glow || b.color || '#ffd75e', 9, 8, 4, 15);
    if (a.burst) Fx.sprite(a.burst, x, y, { add: true, scale: 0.2, vs: 0.03, rot: Math.random() * 6, life: 15 });
    if (b.burst && b.burst !== a.burst) Fx.sprite(b.burst, x, y, { add: true, scale: 0.2, vs: 0.03, rot: Math.random() * 6, life: 15 });
    Fx.shake(5, 8);
    Sfx.play('shatter');
  }

  // 同组扇形弹幕（如凛3发冰羽刃）：任意一发被敌方弹幕对波抵消时，整组连锁消散；
  // 仅弹幕互撞触发，命中角色不联动（仍逐发判定伤害/回能）
  function clashGroup(p) {
    if (!p.groupClash || p.group == null) return;
    // 通知发射者取消本组尚未发射的延迟弹幕（凛3发间隔3帧发射，避免撞掉第一发后后两发仍飞出）
    if (p.owner && typeof p.owner.cancelSpGroup === 'function') p.owner.cancelSpGroup(p.group);
    for (const q of projectiles) {
      if (q === p || q.dead || q.life <= 0) continue;
      if (q.owner === p.owner && q.group === p.group) {
        q.dead = true;
        if (q.burst) Fx.sprite(q.burst, q.x, q.y, { add: true, scale: 0.14, vs: 0.03, rot: Math.random() * 6, life: 12 });
        else Fx.spark(q.x, q.y, q.glow || q.color || '#9fdcff', 7, 6, 4, 14);
      }
    }
  }

  function updateProjectiles() {
    // 对波：不同 owner 的飞行道具相撞即互相抵消（不造成伤害、不回能）
    for (let i = 0; i < projectiles.length; i++) {
      const a = projectiles[i];
      if (a.dead || a.life <= 0) continue;
      for (let j = i + 1; j < projectiles.length; j++) {
        const b = projectiles[j];
        if (b.dead || b.life <= 0 || a.owner === b.owner) continue;
        const aw = a.w || 40, ah = a.h || 40, bw = b.w || 40, bh = b.h || 40;
        // clashPadX/Y：个别弹幕对波时的额外判定膨胀（如刚贴地震地波向上对空冰剑）；只作用于弹幕互撞，不影响命中角色
        const padX = (a.clashPadX || 0) + (b.clashPadX || 0);
        const padY = (a.clashPadY || 0) + (b.clashPadY || 0);
        // clashIgnoreY：贴地波对空时忽略垂直高度差（只要水平重叠即对炸），避免高空扇形弹幕漏判
        const yOk = (a.clashIgnoreY || b.clashIgnoreY) ||
          Math.abs(a.y - b.y) < (ah + bh) / 2 + padY;
        if (Math.abs(a.x - b.x) < (aw + bw) / 2 + padX && yOk) {
          projectileClash((a.x + b.x) / 2, (a.y + b.y) / 2, a, b);
          a.dead = true; b.dead = true;
          clashGroup(a); clashGroup(b);   // 同组扇形弹幕连锁消失（如凛3发被对方1发对掉）
          break;
        }
      }
    }
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      if (p.dead) { projectiles.splice(i, 1); continue; }  // 已被对波抵消：当帧移除，不再移动或命中
      p.x += p.vx; p.y += p.vy; p.t++; p.life--;
      if (p.img) {                       // 贴图弹幕：元素拖尾
        if (p.t % 2 === 0) Fx.spark(p.x - p.vx * 0.6, p.y - p.vy * 0.6, p.glow, 2, 2.2, 3, 12);
        if (p.t % 5 === 0) Fx.sprite(p.burst, p.x - p.vx, p.y - p.vy, { add: true, scale: 0.05, vs: 0.006, rot: Math.random() * 6, life: 10, alpha: 0.8 });
      }
      else if (p.type === 'wave') { p.y = GROUND - 26; if (p.t % 3 === 0) Fx.spark(p.x, GROUND - 6, p.color, 2, 4, 3, 10); }
      else if (p.t % 2 === 0) Fx.spark(p.x - Math.sign(p.vx) * 10, p.y, p.glow, 1, 2.5, 3, 9);
      const tgt = p.owner === f1 ? f2 : f1;
      const tgtSuperVuln = tgt.state === 'super' && tgt.cine && tgt.cine.i === 0 && tgt.cine.t < METER.superVulnFrames;
      if (tgt.state === 'super' && !tgtSuperVuln) continue;  // 仅开场0.5s可被弹幕打断，之后无敌
      const hb = tgt.hurtbox();
      if (!p.hit && p.x - p.w / 2 < hb.x + hb.w && p.x + p.w / 2 > hb.x && p.y - p.h / 2 < hb.y + hb.h && p.y + p.h / 2 > hb.y) {
        const dir = Math.sign(p.vx) || 1;
        const dmg = p.dmg * comboScale(p.owner, tgt) * METER.damageMul;
        // 弹幕回能总系数 = 全局 specialProjGainMul（所有必杀弹幕砍1/3）× 角色专属 gainMul（如凛0.5）；超杀弹幕走 superGain 池，不乘
        const projGainMul = METER.specialProjGainMul * ((p.owner && p.owner.cfg && p.owner.cfg.sp && p.owner.cfg.sp.gainMul) || 1);
        if (tgt.takeHit(dmg, dir, 18, 8, p.type !== 'fan' || !!p.img, p.owner)) {
          freeze = p.cine ? HITSTOP.super : HITSTOP.projectile;
          // 超杀弹幕走超杀回能池（共享每次上限）；普通必杀弹幕仍走进攻回能
          if (p.cine && p.owner.superGainOpen) p.owner.gainSuperHit();
          else {
            // 同组多发弹幕可设命中总上限（如凛3发封顶13）；未配则按发回能
            const grpCap = p.owner.cfg.sp && p.owner.cfg.sp.projGainCap;
            if (grpCap != null && p.group != null) p.owner.gainProjGroup(6 * projGainMul, p.group, grpCap);
            else p.owner.gainOffense(6 * projGainMul);
          }
          registerHit(p.owner, tgt, dmg);
        } else {
          freeze = 3;
          if (tgt.wasBlocked) {
            if (p.cine && p.owner.superGainOpen) p.owner.gainSuperHit(0.5); // 超杀弹幕被防：减半
            else p.owner.gainOffense(6 * METER.blockedOffenseMul * METER.blockedProjectileMul * projGainMul); // 普通弹幕被防：进攻减半、弹幕再减半、全局再砍1/3
          }
        }
        if (!tgt.alive) { tgt.locked = false; tgt.hover = null; }
        if (p.burst) {
          Fx.sprite(p.burst, p.x, p.y, { add: true, scale: 0.2, vs: 0.03, rot: Math.random() * 6, life: 14 });
          Fx.sprite(p.burst, p.x, p.y, { scale: 0.14, vs: 0.02, rot: Math.random() * 6, life: 16 });
          Fx.spark(p.x, p.y, '#ffffff', 10, 9, 4, 16);
          Fx.shake(p.cine ? 7 : 5, 10);
          Sfx.play('shatter');
        }
        p.hit = true; if (!p.pierce) p.dead = true;
      }
      if (p.life <= 0 || p.x < -80 || p.x > WORLD_W + 80 || p.dead) {
        if (!p.burst) Fx.spark(p.x, p.y, p.color, 8, 6, 4, 12);
        projectiles.splice(i, 1);
      }
    }
  }

  function awardRound(timeUp) {
    if (f1.hp > f2.hp) { win1++; winner = f1; }
    else if (f2.hp > f1.hp) { win2++; winner = f2; }
    else { win1++; win2++; winner = null; }
    if (winner) { winner.setState('win'); winner.vx = 0; }
    const dbl = !f1.alive && !f2.alive;
    const perfect = !!winner && !timeUp && winner.hp >= winner.cfg.hp;
    banner = dbl ? 'DOUBLE K.O.' : (timeUp ? 'TIME UP' : (perfect ? 'PERFECT' : (winner ? winner.cfg.name + ' 胜' : '平局')));
    bannerT = 0; bannerTTL = 150; phase = 'over'; pt = 0; koFocus = null;
    if (perfect) { Sfx.play('perfect'); Sfx.say('Perfect'); }
    else { Sfx.play('win'); Sfx.say(timeUp ? 'Time Up' : (dbl ? 'Double K O' : 'You Win')); }
  }
  function endRound(timeUp) { awardRound(timeUp); }

  /* ---------- 绘制 ---------- */
  function drawBackground() {
    const img = images['bg_' + STAGES[sel.stage].id];
    const par = 0.35, extra = (WORLD_W - W) * par;
    const dw = W + extra, dh = dw * 9 / 16, dy = H - dh + 20;
    if (img) ctx.drawImage(img, -cam * par, dy, dw, dh);
    const g = ctx.createLinearGradient(0, GROUND - 40, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, GROUND - 40, W, H - GROUND + 40);
    for (const p of amb) {
      ctx.fillStyle = p.c;
      if (p.type === 'rain') ctx.fillRect(p.x, p.y, 2, 16);
      else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  function drawProjectiles() {
    for (const p of projectiles) {
      if (p.img) {                       // 贴图弹幕
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.5;
        const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.w * 0.5);
        g.addColorStop(0, p.glow); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.w * 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        Fx.drawImg(ctx, p.img, p.x, p.y, { rot: p.rot, scale: p.scale, flipX: p.upright ? false : p.vx > 0 });
        continue;
      }
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const r = p.h;
      const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r * 1.5);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, p.glow); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.w * 0.9, p.h * 0.75, 0, 0, Math.PI * 2); ctx.fill();
      if (p.type === 'beam') { ctx.fillStyle = p.color; ctx.globalAlpha = 0.5; ctx.fillRect(p.x - p.w, p.y - p.h * 0.22, p.w * 2, p.h * 0.44); ctx.globalAlpha = 1; }
      ctx.restore();
    }
  }

  /* ---------- 设计系统图元（墨焰）：图元在 ui.js，这里只做布局 ---------- */
  /* 斜切矩形路径（d>0 右斜，d<0 左斜） */
  function skew(x, y, w, h, d) {
    const k = h * 0.42;
    ctx.beginPath();
    if (d > 0) { ctx.moveTo(x + k, y); ctx.lineTo(x + w + k, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); }
    else { ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x - k, y + h); }
    ctx.closePath();
  }

  /* 金色四角光标括号 */
  function cornerBrackets(x, y, w, h, len, color, lw) {
    ctx.save();
    ctx.lineWidth = lw || 3; ctx.strokeStyle = color;
    const corners = [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]];
    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * len, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* 超必杀特写演出：全场压暗 + 横向立绘特写带 + 招式名（毛笔大字） */
  /* ===== 经典战斗 HUD / 超必杀（v39 注入，cl_ 前缀；首页/选人仍用当前版） ===== */
const CL_DS = { ink:'#070a11', track:'#0b0e16', panel:'#111622', panel2:'#1b2230', edge:'#2c3547', gold:'#d9b46a', goldHi:'#f6e2a4', goldDeep:'#8a6a35', p1:'#5ec8ff', p1Deep:'#1f6fb0', p2:'#ff5d52', p2Deep:'#a8261c', text:'#eef2f9', muted:'#98a2b6' };
  // 播报金属字：纯白 → 奶黄 → 亮金 → 深金（ROUND / K.O. / 胜利共用）
  const GOLD_WHITE = ['#fffbe8', '#ffed9e', '#ffd24a', '#f7a51c', '#e07d08'];
const CL_F = {
  display: sz => `${sz}px 'GameZCOOL','GameNoto',sans-serif`,
  sans: (sz, w = 500) => `${w} ${sz}px 'GameNoto',"Microsoft YaHei",sans-serif`,
  num: (sz, w = 700) => `${w} ${sz}px 'GameTeko','GameNoto',sans-serif`
};
  function cl_chamfer(x, y, w, h, c) {
    if (!Array.isArray(c)) c = [c, c, c, c];
    const tl = c[0], tr = c[1], br = c[2], bl = c[3];
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    ctx.lineTo(x + w, y + tr);
    ctx.lineTo(x + w, y + h - br);
    ctx.lineTo(x + w - bl, y + h);
    ctx.lineTo(x + bl, y + h);
    ctx.lineTo(x, y + h - bl);
    ctx.lineTo(x, y + tl);
    ctx.closePath();
  }

  function cl_hexPath(cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3, px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }

  function cl_panel(x, y, w, h, opts) {
    opts = opts || {};
    const cut = opts.cut === undefined ? 10 : opts.cut;
    ctx.save();
    if (opts.shadow !== false) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 4;
    }
    cl_chamfer(x, y, w, h, cut);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, opts.light || CL_DS.panel2);
    g.addColorStop(0.5, CL_DS.panel);
    g.addColorStop(1, opts.dark || '#0a0d15');
    ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    cl_chamfer(x, y, w, h, cut);
    ctx.lineWidth = 1.5; ctx.strokeStyle = opts.edge || 'rgba(255,255,255,0.16)'; ctx.stroke();
    ctx.save(); cl_chamfer(x + 2, y + 2, w - 4, h - 4, cut); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(x, y, w, 2);
    ctx.restore();
    if (opts.accent) {
      ctx.fillStyle = opts.accent;
      if (opts.accentSide === 'right') ctx.fillRect(x + w - 4, y + 8, 4, h - 16);
      else ctx.fillRect(x, y + 8, 4, h - 16);
    }
  }

  function cl_faceMedallion(img, cx, cy, r, color) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    const rg = ctx.createRadialGradient(cx, cy - r, r * 0.2, cx, cy, r + 6);
    rg.addColorStop(0, CL_DS.goldHi); rg.addColorStop(0.7, CL_DS.gold); rg.addColorStop(1, CL_DS.goldDeep);
    ctx.fillStyle = rg; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r + 1, 0, Math.PI * 2); ctx.fillStyle = '#0a0d14'; ctx.fill();
    if (img) {
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, 225, 60, 450, 450, cx - r, cy - r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.stroke();
    ctx.restore();
  }

  function cl_hpBar(x, y, w, h, d, ratio, ghost) {
    const low = ratio < 0.25, cut = 9;
    cl_panel(x, y, w, h, { cut });
    const ix = x + 5, iy = y + 5, iw = w - 10, ih = h - 10;
    ctx.save(); cl_chamfer(ix, iy, iw, ih, cut - 4); ctx.clip();
    ctx.fillStyle = CL_DS.track; ctx.fillRect(ix - 2, iy - 2, iw + 4, ih + 4);
    ctx.fillStyle = 'rgba(240,240,245,0.55)';
    if (d > 0) ctx.fillRect(ix - 2, iy, iw * ghost + 2, ih);
    else ctx.fillRect(ix + iw - iw * ghost, iy, iw * ghost + 2, ih);
    const g = ctx.createLinearGradient(0, iy, 0, iy + ih);
    if (low) {
      const p = 0.5 + 0.5 * Math.sin(tick / 5);
      g.addColorStop(0, `rgba(255,${Math.round(140 * p + 60)},${Math.round(110 * p + 50)},1)`);
      g.addColorStop(0.5, '#e23828'); g.addColorStop(1, '#7e0e0e');
    } else {
      g.addColorStop(0, '#fff7b8'); g.addColorStop(0.45, '#ffc23a'); g.addColorStop(1, '#c85a12');
    }
    ctx.fillStyle = g;
    if (d > 0) ctx.fillRect(ix - 2, iy, iw * ratio + 2, ih);
    else ctx.fillRect(ix + iw - iw * ratio, iy, iw * ratio + 2, ih);
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(ix, iy, iw, ih * 0.32);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let i = 1; i < 4; i++) ctx.fillRect(ix + iw * i / 4 - 1, iy, 2, ih);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    if (d > 0) ctx.fillRect(ix + iw * ratio - 1.5, iy, 2, ih);
    else ctx.fillRect(ix + iw - iw * ratio - 0.5, iy, 2, ih);
    ctx.restore();
  }

  function cl_meterBar(x, y, w, h, d, ratio, color, full) {
    const cut = 7;
    cl_panel(x, y, w, h, { cut, edge: full ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.16)' });
    const ix = x + 4, iy = y + 4, iw = w - 8, ih = h - 8;
    ctx.save(); cl_chamfer(ix, iy, iw, ih, 4); ctx.clip();
    ctx.fillStyle = CL_DS.track; ctx.fillRect(ix - 2, iy - 2, iw + 4, ih + 4);
    const g = ctx.createLinearGradient(0, iy, 0, iy + ih);
    if (full) { g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, color); g.addColorStop(1, '#1a1f2b'); }
    else { g.addColorStop(0, color); g.addColorStop(1, '#181d28'); }
    ctx.fillStyle = g;
    if (d > 0) ctx.fillRect(ix - 2, iy, iw * ratio + 2, ih);
    else ctx.fillRect(ix + iw - iw * ratio, iy, iw * ratio + 2, ih);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(ix, iy, iw, ih * 0.35);
    if (full) {
      const k = 0.5 + 0.5 * Math.sin(tick / 6);
      ctx.fillStyle = `rgba(255,255,255,${(0.12 + 0.3 * k).toFixed(3)})`;
      ctx.fillRect(ix - 2, iy, iw + 4, ih);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 1; i < 5; i++) ctx.fillRect(ix + iw * i / 5 - 1, iy, 2, ih);
    ctx.restore();
    ctx.save();
    ctx.fillStyle = full ? '#fff' : color;
    ctx.translate(d > 0 ? x + 3 : x + w - 3, y + h / 2);
    ctx.rotate(Math.PI / 4); ctx.fillRect(-4, -4, 8, 8);
    ctx.restore();
  }

  /* ===== V25 原版战斗 HUD（仅绘制层，v25_ 前缀；不碰 fighter/data/动作帧） ===== */
  function v25_skew(x, y, w, h, d) {
    const k = h * 0.42;
    ctx.beginPath();
    if (d > 0) { ctx.moveTo(x + k, y); ctx.lineTo(x + w + k, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); }
    else { ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x - k, y + h); }
    ctx.closePath();
  }
  function v25_hexPath(cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3, px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }
  function v25_faceIcon(img, cx, cy, r, color) {
    ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8,10,16,0.88)'; ctx.fill();
    if (img) {
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, 225, 60, 450, 450, cx - r, cy - r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.stroke();
  }
  function v25_hpBar(x, y, w, h, d, ratio, ghost) {
    v25_skew(x - 5, y - 5, w + 10, h + 10, d); ctx.fillStyle = 'rgba(8,10,16,0.85)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.stroke();
    ctx.save(); v25_skew(x, y, w, h, d); ctx.clip();
    ctx.fillStyle = '#171a22'; ctx.fillRect(x - 40, y, w + 80, h);
    const fx = d > 0 ? x - 40 : x + w - w * ghost;
    ctx.fillStyle = '#f4f4f4'; ctx.fillRect(fx, y, w * ghost + 40, h);
    const low = ratio < 0.25;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    if (low) { const p = 0.55 + 0.45 * Math.sin(tick / 5); g.addColorStop(0, `rgba(255,${Math.round(150 * p)},${Math.round(120 * p)},1)`); g.addColorStop(1, '#8f1010'); }
    else { g.addColorStop(0, '#fff8b0'); g.addColorStop(0.45, '#ffc21e'); g.addColorStop(1, '#d9541e'); }
    ctx.fillStyle = g;
    const hx = d > 0 ? x - 40 : x + w - w * ratio;
    ctx.fillRect(hx, y, w * ratio + 40, h);
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x - 40, y, w + 80, h * 0.3);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let i = 1; i < 4; i++) ctx.fillRect(x + w * i / 4 - 1, y, 2, h);
    ctx.restore();
  }
  function v25_meterBar(x, y, w, h, d, ratio, color, full) {
    v25_skew(x - 4, y - 4, w + 8, h + 8, d); ctx.fillStyle = 'rgba(8,10,16,0.85)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = full ? '#fff' : 'rgba(255,255,255,0.25)'; ctx.stroke();
    ctx.save(); v25_skew(x, y, w, h, d); ctx.clip();
    ctx.fillStyle = '#171a22'; ctx.fillRect(x - 40, y, w + 80, h);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    if (full) { const p = 0.5 + 0.5 * Math.sin(tick / 4); g.addColorStop(0, '#ffffff'); g.addColorStop(1, p > 0.5 ? color : '#ffffff'); }
    else { g.addColorStop(0, color); g.addColorStop(1, '#20242e'); }
    ctx.fillStyle = g;
    const mx = d > 0 ? x - 40 : x + w - w * ratio;
    ctx.fillRect(mx, y, w * ratio + 40, h);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(x - 40, y, w + 80, h * 0.32);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 1; i < 3; i++) ctx.fillRect(x + w * i / 3 - 1, y, 2, h);
    ctx.restore();
  }
  function v25_drawHUD() {
    const r1 = Math.max(0, f1.hp / f1.cfg.hp), r2 = Math.max(0, f2.hp / f2.cfg.hp);
    const g1 = Math.max(r1, (f1.ghostHp === undefined ? f1.hp : f1.ghostHp) / f1.cfg.hp);
    const g2 = Math.max(r2, (f2.ghostHp === undefined ? f2.hp : f2.ghostHp) / f2.cfg.hp);
    v25_hpBar(96, 30, 500, 28, 1, r1, g1);
    v25_hpBar(684, 30, 500, 28, -1, r2, g2);
    v25_faceIcon(images['pt_' + f1.id], 54, 46, 33, f1.cfg.color);
    v25_faceIcon(images['pt_' + f2.id], 1226, 46, 33, f2.cfg.color);

    ctx.textBaseline = 'middle';
    v25_skew(100, 66, 210, 30, 1); ctx.fillStyle = 'rgba(8,10,16,0.8)'; ctx.fill();
    v25_skew(970, 66, 210, 30, -1); ctx.fill();
    ctx.font = 'bold 22px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.fillText(f1.cfg.name, 122, 82);
    ctx.textAlign = 'right'; ctx.fillText(f2.cfg.name, 1158, 82);
    ctx.font = '15px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'left'; ctx.fillStyle = f1.cfg.color; ctx.fillText(f1.cfg.title, 156, 83);
    ctx.textAlign = 'right'; ctx.fillStyle = f2.cfg.color; ctx.fillText(f2.cfg.title, 1124, 83);

    for (let i = 0; i < 2; i++) {
      for (const s of [0, 1]) {
        const px = s === 0 ? 566 - i * 24 : 714 + i * 24, py = 82, on = (s === 0 ? win1 : win2) > i;
        ctx.save(); ctx.translate(px, py); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = on ? '#ffd75e' : 'rgba(255,255,255,0.18)';
        ctx.fillRect(-7, -7, 14, 14);
        if (on) { ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.strokeRect(-7, -7, 14, 14); }
        ctx.restore();
      }
    }

    v25_hexPath(640, 46, 42); ctx.fillStyle = 'rgba(8,10,16,0.88)'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffd75e'; ctx.stroke();
    ctx.fillStyle = timer <= 10 ? '#ff6a4d' : '#fff'; ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(timer), 640, 48);

    const f1Full = f1.meter >= 100, f2Full = f2.meter >= 100;
    v25_meterBar(40, 668, 330, 18, 1, f1.meter / 100, f1.cfg.color, f1Full);
    v25_meterBar(910, 668, 330, 18, -1, f2.meter / 100, f2.cfg.color, f2Full);
    ctx.font = 'bold 15px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'left'; ctx.fillStyle = f1Full ? '#fff' : 'rgba(255,255,255,0.7)';
    ctx.fillText(f1Full ? 'MAX · 按 U 放超必杀' : '超必杀', 52, 652);
    ctx.textAlign = 'right'; ctx.fillStyle = f2Full ? '#fff' : 'rgba(255,255,255,0.7)';
    ctx.fillText(f2Full ? (mode === 'cpu' ? 'MAX' : 'MAX · 按 4 放超必杀') : '超必杀', 1228, 652);

    if (banner) {
      const isCN = /[一-龥]/.test(banner); // 中文用正体、英文加前倾
      UI.text(ctx, banner, W / 2, H / 2 - 20, {
        font: 'bold 84px "Microsoft YaHei",sans-serif',
        skew: isCN ? 0 : -0.14,
        stops: GOLD_WHITE, gH: 0.5,
        oc: '#0b0b0b', ow: isCN ? 11 : 15
      });
    }
  }

  function cl_drawCutin() {
    if (!cutin) return;
    const t = cutin.t, d = cutin.dur, cfg = cutin.cfg;
    const k = t < 6 ? t / 6 : (t > d - 8 ? Math.max(0, (d - t) / 8) : 1);
    const bh = 396, by = (H - bh) / 2;
    const slide = t < 10 ? Math.pow(1 - t / 10, 2) : 0;
    const img = Fx.images[cutin.img];
    ctx.save();
    ctx.fillStyle = `rgba(4,8,22,${(0.68 * k).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, by, W, bh); ctx.clip();
    ctx.fillStyle = '#050a18'; ctx.fillRect(0, by, W, bh);
    ctx.globalAlpha = k;
    if (img) {
      const zoom = 1.05 + 0.05 * (t / d);
      const iw = W * zoom, ih = iw * img.height / img.width;
      ctx.drawImage(img, (W - iw) / 2 + slide * W * 0.85, by + (bh - ih) / 2, iw, ih);
    }
    for (let i = 0; i < 14; i++) {         // 速度线
      const y = by + 18 + ((i * 53) % (bh - 36)), len = 180 + (i * 37) % 240;
      const x = ((t * (38 + (i * 13) % 30)) + i * 211) % (W + len) - len;
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(W - x - len, y, len, 2);
    }
    ctx.globalAlpha = 1;
    let g = ctx.createLinearGradient(0, by, 0, by + 80);
    g.addColorStop(0, 'rgba(4,8,22,0.95)'); g.addColorStop(1, 'rgba(4,8,22,0)');
    ctx.fillStyle = g; ctx.fillRect(0, by, W, 80);
    g = ctx.createLinearGradient(0, by + bh - 90, 0, by + bh);
    g.addColorStop(0, 'rgba(4,8,22,0)'); g.addColorStop(1, 'rgba(4,8,22,0.95)');
    ctx.fillStyle = g; ctx.fillRect(0, by + bh - 90, W, 90);
    ctx.restore();
    ctx.globalAlpha = k;
    ctx.fillStyle = cfg.glow; ctx.fillRect(0, by - 3, W, 5); ctx.fillRect(0, by + bh - 2, W, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(0, by - 1, W, 1.5); ctx.fillRect(0, by + bh, W, 1.5);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const tx = 74 - slide * 360;
    ctx.font = 'bold 26px "Microsoft YaHei",sans-serif'; ctx.fillStyle = cfg.color;
    ctx.fillText('超 必 杀', tx, by + bh - 128);
    ctx.font = 'italic bold 84px "Microsoft YaHei",sans-serif';
    ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(cutin.name, tx, by + bh - 66);
    const tg = ctx.createLinearGradient(0, by + bh - 104, 0, by + bh - 26);
    tg.addColorStop(0, '#ffffff'); tg.addColorStop(1, cfg.color);
    ctx.fillStyle = tg; ctx.fillText(cutin.name, tx, by + bh - 66);
    ctx.restore();
  }

  function cl_drawHUD() {
    const r1 = Math.max(0, f1.hp / f1.cfg.hp), r2 = Math.max(0, f2.hp / f2.cfg.hp);
    const g1 = Math.max(r1, (f1.ghostHp === undefined ? f1.hp : f1.ghostHp) / f1.cfg.hp);
    const g2 = Math.max(r2, (f2.ghostHp === undefined ? f2.hp : f2.ghostHp) / f2.cfg.hp);

    // 血条
    cl_hpBar(100, 22, 500, 34, 1, r1, g1);
    cl_hpBar(680, 22, 500, 34, -1, r2, g2);
    // 头像徽章
    cl_faceMedallion(images['pt_' + f1.id], 58, 40, 32, f1.cfg.color);
    cl_faceMedallion(images['pt_' + f2.id], 1222, 40, 32, f2.cfg.color);

    // 名牌条
    cl_panel(100, 62, 300, 30, { cut: 8, shadow: false });
    cl_panel(880, 62, 300, 30, { cut: 8, shadow: false });
    ctx.textBaseline = 'middle';
    ctx.font = CL_F.sans(21, 700); ctx.textAlign = 'left'; ctx.fillStyle = CL_DS.text;
    ctx.fillText(f1.cfg.name, 118, 78);
    ctx.textAlign = 'right'; ctx.fillText(f2.cfg.name, W - 118, 78);
    ctx.font = CL_F.sans(15, 500);
    ctx.textAlign = 'left'; ctx.fillStyle = f1.cfg.color; ctx.fillText(f1.cfg.title, 150, 79);
    ctx.textAlign = 'right'; ctx.fillStyle = f2.cfg.color; ctx.fillText(f2.cfg.title, W - 150, 79);

    // 回合胜场（菱形）
    for (let i = 0; i < 2; i++) {
      for (const s of [0, 1]) {
        const px = s === 0 ? 588 - i * 22 : 692 + i * 22, py = 88, on = (s === 0 ? win1 : win2) > i;
        ctx.save(); ctx.translate(px, py); ctx.rotate(Math.PI / 4);
        if (on) {
          const dg = ctx.createLinearGradient(-8, -8, 8, 8);
          dg.addColorStop(0, CL_DS.goldHi); dg.addColorStop(1, CL_DS.goldDeep);
          ctx.fillStyle = dg; ctx.fillRect(-8, -8, 16, 16);
          ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.strokeRect(-8, -8, 16, 16);
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(-7, -7, 14, 14);
          ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.strokeRect(-7, -7, 14, 14);
        }
        ctx.restore();
      }
    }

    // 计时六边形
    const TY = 42;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 3;
    cl_hexPath(640, TY, 38);
    const hg = ctx.createLinearGradient(0, TY - 38, 0, TY + 38);
    hg.addColorStop(0, CL_DS.panel2); hg.addColorStop(1, '#080b12');
    ctx.fillStyle = hg; ctx.fill();
    ctx.restore();
    cl_hexPath(640, TY, 38); ctx.lineWidth = 2; ctx.strokeStyle = CL_DS.gold; ctx.stroke();
    ctx.font = CL_F.num(44, 700);
    ctx.fillStyle = timer <= 10 ? CL_DS.p2 : CL_DS.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(timer), 640, TY + 3);

    // 必杀槽
    const f1Full = f1.meter >= 100, f2Full = f2.meter >= 100;
    const MTX = 16, MTY = 660, MTW = 430;
    cl_meterBar(MTX, MTY, MTW, 28, 1, f1.meter / 100, f1.cfg.color, f1Full);
    cl_meterBar(W - MTX - MTW, MTY, MTW, 28, -1, f2.meter / 100, f2.cfg.color, f2Full);
    ctx.font = CL_F.sans(15, 700);
    ctx.textAlign = 'left'; ctx.fillStyle = f1Full ? '#fff' : 'rgba(255,255,255,0.72)';
    ctx.fillText(f1Full ? 'MAX · 按 U 放超必杀' : '超必杀', 20, 648);
    ctx.textAlign = 'right'; ctx.fillStyle = f2Full ? '#fff' : 'rgba(255,255,255,0.72)';
    ctx.fillText(f2Full ? (mode === 'cpu' ? 'MAX' : 'MAX · 按 4 放超必杀') : '超必杀', W - 20, 648);

    cl_drawBanner();
  }

  function cl_drawBanner() {
    if (!banner) return;
    const t = bannerT;
    const sc = t < 10 ? 2.4 - 1.4 * easeOut(t / 10) : 1 + 0.03 * Math.sin((t - 10) * 0.35) * Math.max(0, 1 - (t - 10) / 30);
    const al = Math.min(1, t / 4);
    const isCN = /[\u4e00-\u9fff]/.test(banner);
    ctx.save();
    ctx.fillStyle = `rgba(4,6,14,${(0.5 * al).toFixed(3)})`;
    ctx.fillRect(0, H / 2 - 96, W, 152);
    const g0 = ctx.createLinearGradient(0, H / 2 - 96, 0, H / 2 + 56);
    g0.addColorStop(0, 'rgba(255,255,255,0)'); g0.addColorStop(0.5, 'rgba(255,255,255,0.14)'); g0.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g0; ctx.fillRect(0, H / 2 - 96, W, 152);
    ctx.translate(W / 2, H / 2 - 20); ctx.scale(sc, sc);
    ctx.globalAlpha = al;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = isCN ? CL_F.display(92) : CL_F.num(128, 700);
    ctx.lineWidth = isCN ? 12 : 14; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(3,4,8,0.9)'; ctx.strokeText(banner, 0, 0);
    const g = ctx.createLinearGradient(0, -55, 0, 55);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, CL_DS.goldHi); g.addColorStop(1, '#e09a2e');
    ctx.fillStyle = g; ctx.fillText(banner, 0, 0);
    const half = ctx.measureText(banner).width / 2;
    const r0 = half + 26, r1 = half + (isCN ? 220 : 280);
    ctx.lineWidth = 3; ctx.strokeStyle = CL_DS.gold;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * r0, 0); ctx.lineTo(s * r1, 0); ctx.stroke();
      ctx.save(); ctx.translate(s * (r1 + 10), 0); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = CL_DS.goldHi; ctx.fillRect(-6, -6, 12, 12); ctx.restore();
    }
    ctx.restore();
  }

  /* 经典连击 / 反击提示（v39 注入） */
  function cl_drawCombo() {
    if (comboShow && comboShow.n >= 2) {
      const c = comboShow, left = c.side === 1;
      const sc = 1 + 0.55 * Math.max(0, 1 - c.t / 8);
      const al = Math.min(1, (80 - c.t) / 14);
      ctx.save(); ctx.globalAlpha = al;
      ctx.translate(left ? 120 : W - 120, 236); ctx.scale(sc, sc);
      ctx.textAlign = left ? 'left' : 'right'; ctx.textBaseline = 'middle';
      ctx.font = CL_F.num(76, 700);
      const s = c.n + ' HITS';
      ctx.lineWidth = 8; ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0b0b0b'; ctx.strokeText(s, 0, 0);
      const g = ctx.createLinearGradient(0, -30, 0, 30);
      g.addColorStop(0, '#fffbe8'); g.addColorStop(0.28, '#ffed9e'); g.addColorStop(0.55, '#ffd24a');
      g.addColorStop(0.8, '#f7a51c'); g.addColorStop(1, '#e07d08');
      ctx.fillStyle = g; ctx.fillText(s, 0, 0);
      ctx.restore();
    }
    if (counterShow) {
      const t = counterShow.t;
      ctx.save(); ctx.globalAlpha = Math.min(1, (34 - t) / 10);
      ctx.translate(Math.max(90, Math.min(W - 90, counterShow.x)), Math.max(120, counterShow.y - t * 0.8));
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = CL_F.num(40, 700);
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText('COUNTER!', 0, 0);
      ctx.fillStyle = CL_DS.p2; ctx.fillText('COUNTER!', 0, 0);
      ctx.restore();
    }
  }

  /* 经典结算画面（v39 注入；立绘复用当前 drawCharAt） */
  function cl_drawResult() {
    const img = images['bg_' + STAGES[sel.stage].id];
    if (img) ctx.drawImage(img, 0, 0, W, H);
    ctx.fillStyle = 'rgba(8,8,16,0.62)'; ctx.fillRect(0, 0, W, H);
    const w = winner || f1, l = w === f1 ? f2 : f1;
    drawCharAt(w, 'idle_a', 430, 640, 2.1, true, 1);
    drawCharAt(l, 'ko', 900, 640, 1.7, false, 0.75);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const rt = w.cfg.name + ' 获胜';
    UI.text(ctx, rt, W / 2, 130, {
      font: 'bold 78px "Microsoft YaHei",sans-serif',
      stops: GOLD_WHITE, gH: 0.5,
      oc: '#0b0b0b', ow: 11
    });
    ctx.font = 'bold 34px sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(win1 + ' : ' + win2, W / 2, 210);
    ctx.font = '24px "Microsoft YaHei",sans-serif'; ctx.fillStyle = '#e8eaf2';
    ctx.fillText('按 J / 回车 重新选人 · ESC 回标题', W / 2, H - 70);
  }

  function drawCutin() {
    if (!cutin) return;
    const t = cutin.t, d = cutin.dur, cfg = cutin.cfg;
    const k = t < 6 ? t / 6 : (t > d - 8 ? Math.max(0, (d - t) / 8) : 1);
    const bh = 396, by = (H - bh) / 2;
    const slide = t < 10 ? Math.pow(1 - t / 10, 2) : 0;
    const img = Fx.images[cutin.img];
    ctx.save();
    ctx.fillStyle = `rgba(4,6,14,${(0.74 * k).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, by, W, bh); ctx.clip();
    ctx.fillStyle = '#05070f'; ctx.fillRect(0, by, W, bh);
    ctx.globalAlpha = k;
    if (img) {
      const zoom = 1.05 + 0.07 * (t / d);
      const iw = W * zoom, ih = iw * img.height / img.width;
      ctx.drawImage(img, (W - iw) / 2 + slide * W * 0.85, by + (bh - ih) / 2, iw, ih);
    }
    for (let i = 0; i < 26; i++) {         // 速度线
      const y = by + 12 + ((i * 53) % (bh - 24)), len = 200 + (i * 37) % 320;
      const x = ((t * (46 + (i * 13) % 40)) + i * 211) % (W + len) - len;
      ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.2)' : 'rgba(255,210,120,0.42)';
      ctx.fillRect(W - x - len, y, len, i % 4 ? 2 : 3.5);
    }
    ctx.globalAlpha = 1;
    let g = ctx.createLinearGradient(0, by, 0, by + 90);
    g.addColorStop(0, 'rgba(4,6,14,0.96)'); g.addColorStop(1, 'rgba(4,6,14,0)');
    ctx.fillStyle = g; ctx.fillRect(0, by, W, 90);
    g = ctx.createLinearGradient(0, by + bh - 150, 0, by + bh);
    g.addColorStop(0, 'rgba(4,6,14,0)'); g.addColorStop(1, 'rgba(4,6,14,0.97)');
    ctx.fillStyle = g; ctx.fillRect(0, by + bh - 150, W, 150);
    ctx.restore();
    ctx.globalAlpha = k;
    ctx.save(); ctx.shadowColor = cfg.glow; ctx.shadowBlur = 22;
    ctx.fillStyle = cfg.color; ctx.fillRect(0, by - 3, W, 5); ctx.fillRect(0, by + bh - 2, W, 5);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(0, by - 1, W, 1.5); ctx.fillRect(0, by + bh, W, 1.5);
    const tx = 74 - slide * 360;
    UI.brushBand(ctx, tx + 290, by + bh - 98, 620, 200, 0.88 * k, 1);
    UI.text(ctx, '超 必 杀', tx + 4, by + bh - 142, { font: FNT.brush(44), flat: cfg.color, oc: '#04060a', ow: 7, depth: 3, depthColor: '#121722', glow: cfg.glow, glowBlur: 14, align: 'left' });
    UI.text(ctx, cutin.name, tx, by + bh - 66, { font: FNT.brush(106), stops: ['#ffffff', '#ffffff', cfg.glow, cfg.color], depth: 7, depthColor: '#1a0a14', oc: '#04060a', ow: 11, glow: cfg.glow, glowBlur: 28, shine: true, align: 'left', gH: 0.5 });
    ctx.restore();
  }

  /* ---------- 对战 HUD ---------- */
  const BAR_X = 126, BAR_Y = 24, BAR_W = 470, BAR_H = 40;
  function drawHUD() {
    const r1 = Math.max(0, f1.hp / f1.cfg.hp), r2 = Math.max(0, f2.hp / f2.cfg.hp);
    const g1 = Math.max(r1, (f1.ghostHp === undefined ? f1.hp : f1.ghostHp) / f1.cfg.hp);
    const g2 = Math.max(r2, (f2.ghostHp === undefined ? f2.hp : f2.ghostHp) / f2.cfg.hp);
    const sheen = (tick % 210) / 210, low = timer <= 10 && phase === 'fight';
    // 2P 一侧整体镜像绘制（框、血条、头像、必杀槽全部左右对称）
    const side = (mir, fn) => { ctx.save(); if (mir) { ctx.translate(W, 0); ctx.scale(-1, 1); } fn(); ctx.restore(); };
    side(false, () => {
      UI.portrait(ctx, images['pt_' + f1.id], 14, 16, 100, 100, 26, f1.cfg.color, f1.hitShake > 4 ? 0.55 : 0);
      UI.bar(ctx, BAR_X, BAR_Y, BAR_W, BAR_H, r1, { ghost: g1, stops: r1 < 0.25 ? DS.hpLow : DS.hp, flash: f1.hitShake > 4 ? 0.55 : 0, sheen, segs: 4 });
    });
    side(true, () => {
      UI.portrait(ctx, images['pt_' + f2.id], 14, 16, 100, 100, 26, f2.cfg.color, f2.hitShake > 4 ? 0.55 : 0);
      UI.bar(ctx, BAR_X, BAR_Y, BAR_W, BAR_H, r2, { ghost: g2, stops: r2 < 0.25 ? DS.hpLow : DS.hp, flash: f2.hitShake > 4 ? 0.55 : 0, sheen: 1 - sheen, segs: 4 });
    });
    // 名牌
    UI.nameplate(ctx, BAR_X, 72, 336, 46, 1, f1.cfg, f1.id);
    UI.nameplate(ctx, W - BAR_X - 336, 72, 336, 46, -1, f2.cfg, f2.id);
    // 回合胜场（羽印）
    for (let i = 0; i < 2; i++) {
      UI.featherWin(ctx, 528 + i * 36, 94, win1 > i, tick);
      ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1);
      UI.featherWin(ctx, 528 + i * 36, 94, win2 > i, tick);
      ctx.restore();
    }
    // 计时
    UI.timer(ctx, W / 2, 12, 68, timer, tick, low);

    // 必杀槽
    const MTY = 662, MTW = 420, MTH = 22, MTX = 34;
    const meterBar = f => { const full = f.meter >= 100; UI.bar(ctx, MTX, MTY, MTW, MTH, f.meter / 100, { stops: UI.stops(f.cfg.color), segs: 4, sheen, full, tick, slant: 12 }); };
    side(false, () => meterBar(f1)); side(true, () => meterBar(f2));
    const meterLabel = (f, mir) => {
      const full = f.meter >= 100, x = mir ? W - MTX - 6 : MTX + 6, al = mir ? 'right' : 'left', d = mir ? -1 : 1;
      UI.label(ctx, '超必杀', x, MTY - 13, { font: FNT.hy(21), fill: full ? '#fff' : 'rgba(255,255,255,0.92)', align: al, oc: '#04060a', ow: 4, skew: -0.1, glow: full ? f.cfg.glow : null });
      ctx.font = FNT.hy(21); const lw = ctx.measureText('超必杀').width;
      UI.label(ctx, 'SUPER', x + (lw + 10) * d, MTY - 12, { font: FNT.anton(17), fill: full ? DS.ember[2] : 'rgba(255,255,255,0.55)', align: al, oc: '#04060a', ow: 3, skew: -0.12 });
      if (full) {
        const k = 0.5 + 0.5 * Math.sin(tick / 5);
        UI.text(ctx, 'MAX!', x + (lw + 84) * d, MTY - 13, { font: FNT.anton(32), skew: -0.14, align: al, depth: 3, depthColor: '#3a0a04', oc: '#04060a', ow: 6, glow: `rgba(255,190,60,${(0.45 + 0.55 * k).toFixed(3)})`, glowBlur: 20 });
        const key = mir ? (mode === 'cpu' ? '' : '按 4') : '按 U';
        if (key) UI.label(ctx, key, x + (lw + 172) * d, MTY - 13, { font: FNT.sans(14, 700), fill: 'rgba(255,255,255,0.85)', align: al, oc: '#04060a', ow: 4 });
      }
    };
    meterLabel(f1, false); meterLabel(f2, true);

    drawBanner();
  }

  /* 大字提示：墨带 + 速度线 + 重型字；白影闪 2 帧 → 砸入回弹 → 停留 → 冲向镜头淡出 */
  function drawBanner() {
    if (!banner) return;
    const t = bannerT, left = (bannerTTL || 9999) - t;
    const s = banner === 'PERFECT' ? 'PERFECT!' : banner;
    const big = /^(K\.O\.|DOUBLE K\.O\.|TIME UP|PERFECT!)$/.test(s);
    const isCN = /[\u4e00-\u9fff]/.test(s), win = / 胜$/.test(s);
    const cy = H / 2 - 4;
    let alpha = Math.min(1, t / 2), scale = t < 2 ? 1.6 : t < 9 ? 1.2 - 0.2 * easeOut((t - 2) / 7) : 1 + 0.015 * Math.sin((t - 9) * 0.1);
    if (left < 8) { const k = 1 - left / 8; alpha = 1 - k; scale = 1 + 0.45 * k * k; }
    const white = t < 2, hot = big || s === 'FIGHT!';
    ctx.save();
    ctx.globalAlpha = alpha;
    UI.brushBand(ctx, W / 2, cy, W * 1.14, big ? 280 : 200, 0.86 * Math.min(1, t / 3), big ? 1.5 : 1);
    UI.streaks(ctx, W / 2, cy, big ? 112 : 82, tick, (big ? 1 : 0.6) * alpha);
    if (big && !white) UI.speedLines(ctx, W / 2, cy, { n: 56, r0: 230, r1: 720, alpha: 0.5 * alpha, frame: t, color: s === 'TIME UP' ? '#9fd0ff' : '#ff9a3a' });
    ctx.translate(W / 2 + (t < 7 && big ? (Math.random() * 2 - 1) * 5 : 0), cy);
    ctx.scale(scale, scale);
    const ink = { depthColor: '#3a0803', oc: '#0a0403', glowBlur: big ? 52 : 30 };
    if (win) {
      UI.text(ctx, s.slice(0, -2), 0, -36, Object.assign({ font: FNT.brush(172), stops: DS.ember, depth: 12, ow: 15, glow: 'rgba(255,150,40,0.9)', shine: true }, ink, { flat: white ? '#fff' : null }));
      UI.text(ctx, 'WINS', 0, 96, Object.assign({ font: FNT.anton(80), skew: -0.16, stops: DS.gold, depth: 8, ow: 11, glow: 'rgba(255,200,80,0.9)' }, ink, { flat: white ? '#fff' : null }));
    } else {
      const size = big ? (s.length > 6 ? 172 : (s === 'K.O.' ? 284 : 212)) : (isCN ? 170 : (s === 'FIGHT!' ? 198 : 132));
      UI.text(ctx, s, 0, 0, Object.assign({ font: isCN ? FNT.brush(size) : FNT.anton(size), skew: isCN ? 0 : -0.16, stops: hot ? DS.ember : DS.gold,
        depth: big ? 14 : 9, ow: big ? 16 : 12, glow: white ? '#ffffff' : 'rgba(255,150,40,0.85)', shine: !white }, ink,
        { flat: white ? '#fff' : null, chroma: big && !white && t < 30 ? 3 : 0 }));
    }
    ctx.restore();
    if (!big) {                          // 两侧炽金短线 + 菱形
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.font = isCN ? FNT.brush(170) : FNT.anton(s === 'FIGHT!' ? 198 : 132);
      const half = ctx.measureText(s).width / 2 + 34, r1 = half + (isCN ? 230 : 300);
      ctx.shadowColor = 'rgba(255,170,50,0.9)'; ctx.shadowBlur = 10;
      ctx.lineWidth = 3; ctx.strokeStyle = '#ffcf5a';
      for (const sg of [-1, 1]) {
        const g = ctx.createLinearGradient(W / 2 + sg * half, 0, W / 2 + sg * r1, 0);
        g.addColorStop(0, '#fff3c4'); g.addColorStop(1, 'rgba(255,170,50,0)');
        ctx.beginPath(); ctx.moveTo(W / 2 + sg * half, cy); ctx.lineTo(W / 2 + sg * r1, cy); ctx.strokeStyle = g; ctx.stroke();
        ctx.save(); ctx.translate(W / 2 + sg * (r1 + 12), cy); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#fff3c4'; ctx.fillRect(-7, -7, 14, 14); ctx.restore();
      }
      ctx.restore();
    }
  }

  /* 连击数 + 反击提示 */
  function drawCombo() {
    if (comboShow && comboShow.n >= 2) {
      const c = comboShow, left = c.side === 1, col = left ? DS.p1 : DS.p2;
      const pop = Math.max(0, 1 - c.t / 7);                 // 每次刷新都重新"砸"一下
      const al = Math.min(1, (80 - c.t) / 14), ta = left ? 'left' : 'right';
      ctx.save(); ctx.globalAlpha = al; ctx.translate(left ? 36 : W - 36, 212);
      ctx.scale(1 + 0.45 * pop, 1 + 0.45 * pop); ctx.rotate(-0.07 * pop * (left ? 1 : -1));
      UI.text(ctx, String(c.n), 0, 0, { font: FNT.anton(116), skew: -0.14, align: ta, stops: ['#ffffff', '#ffffff', col, UI.shade(col, -0.45)], depth: 7, depthColor: '#08101a', oc: '#05070b', ow: 12, glow: col, glowBlur: 22, shine: true });
      ctx.font = FNT.anton(116); const nw = ctx.measureText(String(c.n)).width;
      const hx = left ? nw + 14 : -(nw + 14);
      UI.text(ctx, 'HITS', hx, 30, { font: FNT.anton(46), skew: -0.14, align: ta, stops: DS.ember, depth: 4, depthColor: '#2a0603', oc: '#05070b', ow: 7 });
      ctx.font = FNT.anton(46); const hw = ctx.measureText('HITS').width;
      UI.label(ctx, Math.round(c.dmg) + ' 伤害', hx + (left ? hw + 10 : -(hw + 10)), 60, { font: FNT.sans(20, 900), fill: '#fff', align: ta, oc: '#05070b', ow: 5, skew: -0.1 });
      ctx.restore();
    }
    if (counterShow) {
      const t = counterShow.t, pop = Math.max(0, 1 - t / 5);
      ctx.save(); ctx.globalAlpha = Math.min(1, (34 - t) / 10);
      ctx.translate(Math.max(110, Math.min(W - 110, counterShow.x)), Math.max(150, counterShow.y - t * 0.8));
      ctx.scale(1 + 0.5 * pop, 1 + 0.5 * pop); ctx.rotate(-0.08);
      UI.text(ctx, 'COUNTER!', 0, 0, { font: FNT.anton(48), skew: -0.12, stops: ['#ffffff', '#ffe9a0', '#ff7a1a', '#d81a0a'], depth: 5, depthColor: '#3a0803', oc: '#05070b', ow: 9, glow: 'rgba(255,120,40,0.95)', glowBlur: 24 });
      ctx.restore();
    }
  }

  /* 飘出的伤害数字（世界坐标，跟随镜头） */
  function drawPops() {
    for (const p of pops) {
      const k = p.t / 46, a = k < 0.65 ? 1 : (1 - k) / 0.35, sc = p.t < 4 ? 1.5 - 0.125 * p.t : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, a);
      ctx.translate(p.x, p.y - 48 * easeOut(k));
      ctx.scale(sc, sc);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = CL_F.num(p.big ? 40 : 28, 700);
      ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(String(p.v), 0, 0);
      const g = ctx.createLinearGradient(0, -20, 0, 20);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#ffb21e');
      ctx.fillStyle = g; ctx.fillText(String(p.v), 0, 0);
      ctx.restore();
    }
  }

  function drawSelectBg() {
    const img = images['bg_select'];
    if (img) ctx.drawImage(img, 0, 0, W, H);
    else { ctx.fillStyle = '#0b0e15'; ctx.fillRect(0, 0, W, H); }
    ctx.fillStyle = 'rgba(5,7,13,0.5)'; ctx.fillRect(0, 0, W, H);
    const sx = ((tick * 2.4) % (W + 800)) - 400;
    const g = ctx.createLinearGradient(sx, 0, sx + 300, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,214,150,0.1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  function statRow(x, y, label, v, color, d) {
    ctx.font = '12px "Microsoft YaHei",sans-serif'; ctx.textAlign = d > 0 ? 'left' : 'right'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.fillText(label, x, y);
    const bx = d > 0 ? x + 34 : x - 34 - 96, bw = 96, bh = 7;
    skew(bx, y - bh / 2, bw, bh, d); ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill();
    const fw = bw * Math.max(0.08, Math.min(1, v));
    ctx.save(); skew(bx, y - bh / 2, bw, bh, d); ctx.clip();
    ctx.fillStyle = color; ctx.fillRect(d > 0 ? bx - 10 : bx + bw - fw, y - bh / 2, fw + 10, bh);
    ctx.restore();
  }

  function tag(x, y, text, color) {
    ctx.fillStyle = color; ctx.fillRect(x, y, 34, 18);
    ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0b0d12';
    ctx.fillText(text, x + 17, y + 10);
  }

  /* 选人立绘：四边渐隐的离屏缓存（左右都柔化，避免硬方框） */
  const sideArtCv = {};
  function sideArt(id) {
    if (sideArtCv[id] || typeof document === 'undefined') return sideArtCv[id];
    const im = images['pt_' + id];
    if (!im || !im.naturalWidth || typeof im.naturalWidth !== 'number') return null;
    const w = 322, h = 430, S = 2;
    const cv = document.createElement('canvas');
    cv.width = w * S; cv.height = h * S;
    const c = cv.getContext('2d');
    c.scale(S, S);
    c.drawImage(im, 0, 0, w, h);
    c.globalCompositeOperation = 'destination-in';
    // 横向：屏幕外侧（x0）保持窄渐隐不动；朝中场的内侧（x1）大幅加宽+缓动，
    // 让人物与背景的竖向分界彻底化进赛场，看不出柔边。右面板镜像复用。
    let m = c.createLinearGradient(0, 0, w, 0);
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(0.14, 'rgba(0,0,0,1)');
    m.addColorStop(0.48, 'rgba(0,0,0,1)');
    m.addColorStop(0.61, 'rgba(0,0,0,0.84)');
    m.addColorStop(0.74, 'rgba(0,0,0,0.5)');
    m.addColorStop(0.87, 'rgba(0,0,0,0.16)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = m; c.fillRect(0, 0, w, h);
    m = c.createLinearGradient(0, 0, 0, h);
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(0.10, 'rgba(0,0,0,1)');
    m.addColorStop(0.80, 'rgba(0,0,0,1)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = m; c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'source-over';
    sideArtCv[id] = cv;
    return cv;
  }

  /* 底部信息压暗层：纵向渐暗 + 朝中场内侧横向缓动淡出（右面板镜像复用），
     避免在面板内缘 x=440 处出现硬竖边；外侧贴屏幕边保持不淡出。 */
  const bottomScrimCv = (() => {
    const BW = 500, BH = 130, S = 2;
    const cv = document.createElement('canvas');
    cv.width = BW * S; cv.height = BH * S;
    const c = cv.getContext('2d');
    c.scale(S, S);
    const vg = c.createLinearGradient(0, 0, 0, BH);
    vg.addColorStop(0, 'rgba(8,10,16,0)');
    vg.addColorStop(1, 'rgba(8,10,16,0.96)');
    c.fillStyle = vg; c.fillRect(0, 0, BW, BH);
    // 名字/属性行（y424-488 => 相对 32..96）额外压暗，上下也柔和过渡，避免水平硬边
    const ng = c.createLinearGradient(0, 22, 0, 106);
    ng.addColorStop(0, 'rgba(8,10,16,0)');
    ng.addColorStop(0.2, 'rgba(8,10,16,0.72)');
    ng.addColorStop(0.8, 'rgba(8,10,16,0.72)');
    ng.addColorStop(1, 'rgba(8,10,16,0)');
    c.fillStyle = ng; c.fillRect(0, 22, BW, 84);
    c.globalCompositeOperation = 'destination-in';
    const hg = c.createLinearGradient(0, 0, BW, 0);
    hg.addColorStop(0, 'rgba(0,0,0,1)');
    hg.addColorStop(0.76, 'rgba(0,0,0,1)');
    hg.addColorStop(0.82, 'rgba(0,0,0,0.84)');
    hg.addColorStop(0.88, 'rgba(0,0,0,0.5)');
    hg.addColorStop(0.94, 'rgba(0,0,0,0.16)');
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = hg; c.fillRect(0, 0, BW, BH);
    c.globalCompositeOperation = 'source-over';
    return cv;
  })();

  function drawSide(idx, side, active) {
    const r = ROSTER[idx], d = side < 0 ? 1 : -1;
    const left = side < 0;
    const cx = left ? 196 : W - 196;
    const x0 = left ? 0 : W - 440;
    // 角色色系渐变底：外侧较浓、向中场淡出（半透明）
    let g = ctx.createLinearGradient(left ? 0 : W, 0, left ? 440 : W - 440, 0);
    g.addColorStop(0, r.color);
    g.addColorStop(0.62, r.color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = active ? 0.38 : 0.24;
    ctx.fillStyle = g;
    ctx.fillRect(x0, 92, 440, 430);
    ctx.restore();
    // 角色周围径向色光
    const aura = ctx.createRadialGradient(cx, 300, 30, cx, 300, 360);
    aura.addColorStop(0, r.color);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = active ? 0.20 : 0.12;
    ctx.fillStyle = aura;
    ctx.fillRect(x0, 92, 440, 430);
    ctx.restore();

    // 立绘（四边渐隐，左右不再有硬边）
    const art = sideArt(r.id);
    if (art) {
      const h = 430, w = h * 0.75;
      ctx.save(); ctx.translate(cx, 522); ctx.scale(left ? -1 : 1, 1);
      ctx.drawImage(art, -w / 2, -h, w, h); ctx.restore();
    }

    // 底部压暗：纵向渐暗 + 内侧横向柔化（缓存，右面板镜像）
    if (left) {
      ctx.drawImage(bottomScrimCv, 0, 392, 500, 130);
    } else {
      // 右面板：以屏幕右缘 W 为锚点水平翻转，缓存外侧(x0不透明)贴右、内侧(x500透明)朝中场
      ctx.save();
      ctx.translate(W, 392);
      ctx.scale(-1, 1);
      ctx.drawImage(bottomScrimCv, 0, 0, 500, 130);
      ctx.restore();
    }

    // 1P / CPU / 2P 徽标
    skew(left ? 22 : W - 22 - 74, 102, 74, 30, d);
    ctx.fillStyle = left ? '#39d0ff' : '#ff5a5a'; ctx.fill();
    ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0b0d12';
    ctx.fillText(left ? '1P' : (mode === 'cpu' ? 'CPU' : '2P'), left ? 66 : W - 66, 118);

    // 名牌位置（背景压暗已并入统一的 bottomScrim 缓存，避免两段渐变错位形成竖肩）；保留角色色竖条
    const px = left ? 22 : W - 22 - 388;
    ctx.fillStyle = r.color; ctx.fillRect(left ? px + 18 : px + 388 - 24, 432, 6, 48);

    ctx.textBaseline = 'middle';
    const nx = left ? px + 38 : px + 388 - 38;
    ctx.textAlign = left ? 'left' : 'right';
    ctx.font = 'bold 34px "Microsoft YaHei",sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(r.name, nx, 448);
    ctx.font = '15px "Microsoft YaHei",sans-serif'; ctx.fillStyle = r.color;
    ctx.fillText(r.title + ' · 必杀「' + r.sp.name + '」', nx, 475);

    const sx = left ? px + 252 : px + 388 - 252;
    statRow(sx, 439, '攻击', (r.sp.dmg - 5) / 11, r.color, d);
    statRow(sx, 457, '速度', (r.speed - 0.8) / 0.42, r.color, d);
    statRow(sx, 475, '体力', (r.hp - 85) / 42, r.color, d);
  }

  function drawRoster() {
    const g = ctx.createLinearGradient(0, 480, 0, 560);
    g.addColorStop(0, 'rgba(6,8,14,0)'); g.addColorStop(1, 'rgba(6,8,14,0.92)');
    ctx.fillStyle = g; ctx.fillRect(0, 480, W, 240);
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(0, 488, W, 2);
    const cur = sel.phase === 'p1' ? sel.p1 : sel.p2;
    const curCol = sel.phase === 'p1' ? '#39d0ff' : '#ff5a5a';
    for (let i = 0; i < ROSTER.length; i++) {
      const c = cardRect(i), r = ROSTER[i], img = images['pt_' + r.id];
      const isP1 = sel.p1 === i, isP2 = sel.p2 === i, isCur = cur === i;
      const y = c.y - (isCur ? 8 : 0);
      ctx.fillStyle = '#14161d'; ctx.fillRect(c.x, y, c.w, c.h);
      if (img) {
        ctx.save(); ctx.beginPath(); ctx.rect(c.x, y, c.w, c.h - 30); ctx.clip();
        ctx.drawImage(img, 150, 40, 600, 732, c.x, y, c.w, c.h - 30);
        ctx.restore();
      }
      ctx.fillStyle = r.color; ctx.fillRect(c.x, y + c.h - 30, c.w, 30);
      ctx.font = 'bold 19px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0b0d12'; ctx.fillText(r.name, c.x + c.w / 2, y + c.h - 15);
      // 外框统一跟随角色自身色系：未选淡描边，已锁定(P1/P2)加粗+微光；玩家归属靠角标与闪烁括号
      if (isP1 || isP2) {
        ctx.save();
        ctx.shadowColor = r.color; ctx.shadowBlur = 10;
        ctx.lineWidth = 4; ctx.strokeStyle = r.color;
        ctx.strokeRect(c.x, y, c.w, c.h);
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = 0.4;
        ctx.lineWidth = 2; ctx.strokeStyle = r.color;
        ctx.strokeRect(c.x, y, c.w, c.h);
        ctx.restore();
      }
      // 当前焦点：慢速呼吸闪烁四角括号（1P 青 / 2P 红）
      if (isCur) {
        const fl = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(tick / 24));
        ctx.save();
        ctx.globalAlpha = fl;
        ctx.shadowColor = curCol; ctx.shadowBlur = 12;
        cornerBrackets(c.x - 6, y - 6, c.w + 12, c.h + 12, 16, curCol, 3.5);
        ctx.restore();
      }
      if (isP1) tag(c.x + 6, y + 6, '1P', '#39d0ff');
      if (isP2) tag(c.x + c.w - 40, y + 6, mode === 'cpu' ? 'CPU' : '2P', '#ff5a5a');
    }
  }

  function drawStageSelect() {
    for (let i = 0; i < STAGES.length; i++) {
      const c = stageRect(i), img = images['bg_' + STAGES[i].id], on = i === sel.stage;
      ctx.save(); if (!on) ctx.globalAlpha = 0.55; if (img) ctx.drawImage(img, c.x, c.y, c.w, c.h); ctx.restore();
      if (on) { ctx.save(); ctx.shadowColor = '#ffd75e'; ctx.shadowBlur = 22; ctx.lineWidth = 5; ctx.strokeStyle = '#ffd75e'; ctx.strokeRect(c.x, c.y, c.w, c.h); ctx.restore(); }
      else { ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.strokeRect(c.x, c.y, c.w, c.h); }
      skew(c.x + 60, c.y + c.h + 18, c.w - 120, 40, 1); ctx.fillStyle = 'rgba(8,10,16,0.85)'; ctx.fill();
      ctx.font = 'bold 24px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = on ? '#ffd75e' : '#fff'; ctx.fillText(STAGES[i].name, c.x + c.w / 2, c.y + c.h + 39);
    }
  }

  function drawSelect() {
    drawSelectBg();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    skew(W / 2 - 190, 16, 380, 50, 1); ctx.fillStyle = 'rgba(8,10,16,0.8)'; ctx.fill();
    ctx.font = 'bold 32px "Microsoft YaHei",sans-serif'; ctx.fillStyle = '#fff';
    ctx.fillText(sel.phase === 'stage' ? '选择对战场景' : '选择角色', W / 2 + 10, 42);
    ctx.font = '16px "Microsoft YaHei",sans-serif'; ctx.fillStyle = '#c8ccd8';
    if (sel.phase === 'stage') {
      ctx.fillText('A/D 选择 · J 或 回车 确认 · L 重选 · 也可鼠标点击', W / 2, 112);
      drawStageSelect();
      return;
    }
    ctx.fillText('A/D/W/S 或方向键选择 · J 或 回车 确认 · L 重选 · 也可鼠标点击', W / 2, 80);
    drawSide(sel.p1, -1, sel.phase === 'p1');
    drawSide(sel.p2, 1, sel.phase === 'p2');
    // VS：只做大小呼吸（缩放），不要位移/旋转、速度线/发光/横线
    ctx.save();
    const sp = 1 + 0.08 * Math.sin(tick / 11);
    ctx.translate(W / 2, 276);
    ctx.scale(sp, sp);
    ctx.font = 'italic bold 118px "Arial Black","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText('VS', 0, 0);
    const vg = ctx.createLinearGradient(0, -55, 0, 55);
    vg.addColorStop(0, '#fffbd0'); vg.addColorStop(0.5, '#ffb21e'); vg.addColorStop(1, '#b83c0c');
    ctx.fillStyle = vg; ctx.fillText('VS', 0, 0);
    ctx.restore();
    drawRoster();
  }

  function drawTitle() {
    const img = images['bg_' + STAGES[0].id];
    const z = 1.05 + 0.03 * Math.sin(tick / 480);           // 缓慢推镜
    if (img) ctx.drawImage(img, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z);
    ctx.fillStyle = 'rgba(5,7,13,0.52)'; ctx.fillRect(0, 0, W, H);
    // 两侧主角立绘：主视觉（内侧边缘做渐隐，避免生硬的矩形边）
    const artL = titleArt('pt_rin', true), artR = titleArt('pt_retsu', false);
    if (artL) ctx.drawImage(artL, -40, 14);
    if (artR) ctx.drawImage(artR, W - 490, 14);
    const vg = ctx.createRadialGradient(W / 2, H * 0.44, H * 0.1, W / 2, H * 0.44, H * 0.8);
    vg.addColorStop(0, 'rgba(4,6,12,0.8)'); vg.addColorStop(0.5, 'rgba(4,6,12,0.4)'); vg.addColorStop(1, 'rgba(4,6,12,0.62)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = bottomFade();
    ctx.fillRect(0, 540, W, 180);
    // Logo：墨带 + 斜向刀光 + 毛笔大字
    UI.brushBand(ctx, W / 2, 236, 1010, 250, 0.62, 1);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const sg of [-1, 1]) {
      const g = ctx.createLinearGradient(W / 2, 0, W / 2 + sg * 620, 0);
      g.addColorStop(0, 'rgba(255,170,50,0)'); g.addColorStop(0.55, 'rgba(255,170,50,0.34)'); g.addColorStop(1, 'rgba(255,170,50,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(W / 2 - sg * 40, 162); ctx.lineTo(W / 2 + sg * 600, 236); ctx.lineTo(W / 2 + sg * 640, 274); ctx.lineTo(W / 2 - sg * 20, 186); ctx.closePath(); ctx.fill();
      // 刀光亮芯
      const cg = ctx.createLinearGradient(W / 2 + sg * 120, 0, W / 2 + sg * 600, 0);
      cg.addColorStop(0, 'rgba(255,240,200,0.9)'); cg.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.moveTo(W / 2 + sg * 120, 180); ctx.lineTo(W / 2 + sg * 610, 246); ctx.lineTo(W / 2 + sg * 610, 249.5); ctx.lineTo(W / 2 + sg * 120, 184); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    UI.text(ctx, '幻羽格斗', W / 2, 230, { font: FNT.brush(186), stops: DS.ember, depth: 12, depthColor: '#4a0d04', oc: '#14050a', ow: 15, glow: 'rgba(255,140,30,0.85)', glowBlur: 56, shine: true, gH: 0.5 });
    // 英文副标已按要求删除；开始提示上移收紧版面
    const k = 0.5 + 0.5 * Math.sin(tick / 14);
    UI.text(ctx, 'PRESS ANY BUTTON', W / 2, 432, { font: FNT.anton(50), skew: -0.14, stops: ['#ffffff', '#ffffff', '#ffd86a', '#e0861a'], depth: 6, depthColor: '#2a0a04', oc: '#05070b', ow: 10, alpha: 0.55 + 0.45 * k, glow: 'rgba(255,190,60,0.9)', glowBlur: 26 });
    UI.label(ctx, '按任意键 / 点击开始', W / 2, 470, { font: FNT.sans(18, 700), fill: '#fff', align: 'center', oc: '#04060a', ow: 5 });
    // 操作说明：透明底纯文字（去掉斜切底板），整体上移
    const hint = (y, s) => {
      UI.label(ctx, s, W / 2, y, { font: FNT.sans(16, 700), fill: 'rgba(238,242,249,0.92)', align: 'center', oc: 'rgba(3,5,10,0.85)', ow: 5 });
    };
    hint(556, '1P：A/D 移动 · W 跳 · S 防御 · J 拳 · K 踢 · L 必杀 · U 超必杀');
    hint(592, '2P：←/→ 移动 · ↑ 跳 · ↓ 防御 · 1 拳 · 2 踢 · 3 必杀 · 4 超必杀');
  }
  /* 标题主视觉立绘：预合成到离屏画布并做内侧渐隐（只合成一次） */
  const titleArtCv = {};
  function titleArt(key, mirrored) {
    const id = key + (mirrored ? ':m' : '');
    if (titleArtCv[id] || typeof document === 'undefined') return titleArtCv[id];
    const im = images[key];
    if (!im || !im.naturalWidth || typeof im.naturalWidth !== 'number') return null;
    const w = 530, h = 706, cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    if (mirrored) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(im, 0, 0, w, h);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    const eg = g.createLinearGradient(mirrored ? 170 : 360, 0, mirrored ? 500 : 30, 0);   // 外侧透明 → 内侧完全擦除
    eg.addColorStop(0, 'rgba(0,0,0,0)'); eg.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = eg; g.fillRect(0, 0, w, h);
    // 顶部渐隐：最上沿必须完全透明（否则画外 0%→首行 40% 会形成硬台阶），
    // 用缓动曲线快速显现，避免吃掉头顶/发丝。
    const TF = 96;
    const tg = g.createLinearGradient(0, 0, 0, TF);
    tg.addColorStop(0, 'rgba(0,0,0,1)');
    tg.addColorStop(0.22, 'rgba(0,0,0,0.55)');
    tg.addColorStop(0.45, 'rgba(0,0,0,0.22)');
    tg.addColorStop(0.72, 'rgba(0,0,0,0.06)');
    tg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = tg; g.fillRect(0, 0, w, TF);
    titleArtCv[id] = cv;
    return cv;
  }
  function bottomFade() {
    const g = ctx.createLinearGradient(0, 540, 0, H);
    g.addColorStop(0, 'rgba(4,6,12,0)'); g.addColorStop(1, 'rgba(4,6,12,0.94)');
    return g;
  }

  function drawCharAt(f, name, cx, by, scale, mirror, alpha) {
    const m = f.meta, fr = m.frames[name]; if (!fr || !f.img) return;
    const k = DISPLAY_H / m.baseH * scale;
    ctx.save(); ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.translate(cx, by); ctx.scale(mirror ? -1 : 1, 1);
    ctx.drawImage(f.img, fr.x, fr.y, fr.w, fr.h, -fr.ax * k, -fr.ay * k, fr.w * k, fr.h * k);
    ctx.restore();
  }
  function drawResult() {
    const img = images['bg_' + STAGES[sel.stage].id];
    if (img) ctx.drawImage(img, 0, 0, W, H);
    ctx.fillStyle = 'rgba(5,7,13,0.7)'; ctx.fillRect(0, 0, W, H);
    const w = winner || f1, l = w === f1 ? f2 : f1;
    drawCharAt(w, 'idle_a', 330, 652, 2.2, true, 1);
    drawCharAt(l, 'ko', 950, 652, 1.8, false, 0.5);
    UI.speedLines(ctx, W / 2, 150, { n: 40, r0: 170, r1: 560, alpha: 0.4, frame: tick, color: '#ffb347' });
    UI.brushBand(ctx, W / 2, 120, 960, 200, 0.72, 1);
    UI.text(ctx, 'VICTORY', W / 2, 114, { font: FNT.anton(152), skew: -0.16, stops: DS.ember, depth: 13, depthColor: '#3a0803', oc: '#0a0403', ow: 15, glow: 'rgba(255,150,40,0.92)', glowBlur: 50, shine: true });
    UI.text(ctx, w.cfg.name, W / 2 - 46, 250, { font: FNT.brush(88), flat: '#fff', oc: '#04060a', ow: 8, depth: 4, depthColor: '#121722', glow: w.cfg.color, glowBlur: 14 });
    UI.text(ctx, 'WINS', W / 2 + 84, 254, { font: FNT.anton(60), skew: -0.14, stops: DS.gold, depth: 6, depthColor: '#2a0603', oc: '#0a0403', ow: 9 });
    UI.text(ctx, win1 + '  :  ' + win2, W / 2, 336, { font: FNT.anton(88), skew: -0.1, stops: ['#ffffff', '#f4f7fc', '#c9d3e3', '#8d99ad'], depth: 6, depthColor: '#1a2030', oc: '#04060a', ow: 9 });
    UI.label(ctx, '按 J / 回车 重新选人 · ESC 回标题', W / 2, H - 66, { font: FNT.sans(19, 500), fill: DS.muted, align: 'center', oc: '#04060a', ow: 4 });
  }

  function drawLoading() {
    ctx.fillStyle = DS.ink; ctx.fillRect(0, 0, W, H);
    UI.brushBand(ctx, W / 2, H / 2 - 74, 640, 160, 0.55, 1);
    UI.text(ctx, '幻羽格斗', W / 2, H / 2 - 78, { font: FNT.brush(100), stops: DS.ember, depth: 8, depthColor: '#4a0d04', oc: '#14050a', ow: 10, glow: 'rgba(255,140,30,0.75)', glowBlur: 40, gH: 0.5 });
    UI.label(ctx, 'LOADING', W / 2, H / 2 - 4, { font: FNT.anton(24), fill: DS.gold[2], align: 'center', oc: '#04060a', ow: 5, skew: -0.14 });
    const bw = 460, bh = 18, bx = W / 2 - bw / 2, by = H / 2 + 32, ratio = loadTotal ? loadP / loadTotal : 0;
    UI.bar(ctx, bx, by, bw, bh, ratio, { slant: 10, stops: DS.ember });
    UI.label(ctx, Math.round(ratio * 100) + '%', W / 2, by + 52, { font: FNT.anton(32), fill: '#fff', align: 'center', oc: '#04060a', ow: 6, skew: -0.12 });
  }

  /* ---------- 主循环 ---------- */
  function syncBgm() {
    Sfx.bgm(screen === 'fight' ? 'fight' : screen === 'select' ? 'select' : 'title');
  }
  function step() {
    tick++;
    syncBgm();
    if (cutin) { cutin.t++; if (cutin.t >= cutin.dur) cutin = null; }
    if (screen === 'fight') { updateFight(); Fx.update(); }
    else Fx.update();
    for (const k in pressed) pressed[k] = false;
  }
  function render() {
    ctx.clearRect(0, 0, W, H);
    if (typeof document !== 'undefined' && document.body && document.body.dataset.screen !== screen) {
      document.body.dataset.screen = screen;
    }
    if (screen === 'loading') { drawLoading(); return; }
    if (screen === 'title') { drawTitle(); return; }
    if (screen === 'select') { drawSelect(); return; }
    if (screen === 'result') { cl_drawResult(); return; }
    const o = Fx.offset();
    // KO 镜头推近（以输家为焦点），回合结束后拉回
    if (phase === 'ko' || phase === 'over') {
      koZoom += ((phase === 'ko' ? 1.2 : 1.0) - koZoom) * (phase === 'ko' ? 0.14 : 0.07);
    } else if (phase === 'intro') {
      koZoom += (1.0 - koZoom) * 0.05;              // 开场：镜头从近景缓缓拉开
    } else koZoom = 1;
    ctx.save();
    const zAll = koZoom * (1 + 0.028 * Math.min(1, punch));   // 重击冲击变焦：瞬间轻微推近再弹回
    if (zAll > 1.002) {
      const fx = (koFocus && phase !== 'intro') ? Math.max(200, Math.min(W - 200, koFocus.x - cam)) : W / 2, fy = H * 0.62;
      ctx.translate(fx, fy); ctx.scale(zAll, zAll); ctx.translate(-fx, -fy);
    }
    ctx.translate(o.ox, o.oy);
    drawBackground();
    ctx.save(); ctx.translate(-cam, 0);
    Fx.drawGhosts(ctx);
    Fx.drawSprites(ctx, true);
    const order = (f1.state === 'special' || f1.state === 'punch' || f1.state === 'kick' || f1.state === 'super') ? [f2, f1] : [f1, f2];
    for (const f of order) f.draw(ctx);
    drawProjectiles();
    Fx.drawSprites(ctx, false);
    Fx.draw(ctx);
    // drawPops(); // 伤害飘字按要求关闭（保留数据与函数，便于恢复）
    ctx.restore();
    ctx.restore();
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    // 低血红屏暗角已按要求移除（血条低血量变红保留）
    Fx.drawFlash(ctx);
    cl_drawCutin();
    // 超必杀 / KO 时的电影黑边
    const wantLb = (f1 && f1.state === 'super') || (f2 && f2.state === 'super') || phase === 'ko' ? 1 : 0;
    lbK += (wantLb - lbK) * 0.2;
    if (lbK > 0.01) { const h = 52 * lbK; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, h); ctx.fillRect(0, H - h, W, h); }
    v25_drawHUD();
    cl_drawCombo();
  }
  let last = 0, acc = 0;
  function loop(t) {
    const dt = Math.min(50, t - last); last = t; acc += dt;
    try {
      while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; }
      render();
    } catch (e) { console.error('[loop]', e); }   // 单帧异常不再让整个游戏停摆
    requestAnimationFrame(loop);
  }

  const api = { images, spawnProjectile, cutin: showCutin, freeze: setFreeze, endCutin: () => { cutin = null; } };
  /* 演示钩子：直接开一局凛 vs 烈，电脑不行动，立刻放必杀或超必杀（用于录预览） */
  function demo(kind, dist, p1, p2) {
    mode = 'cpu';
    const i1 = Math.max(0, ROSTER.findIndex(r => r.id === (p1 || 'rin')));
    const i2 = Math.max(0, ROSTER.findIndex(r => r.id === (p2 || 'retsu')));
    sel.p1 = i1; sel.p2 = i2; sel.stage = 0;
    f1 = new Fighter(ROSTER[i1].id, api); f2 = new Fighter(ROSTER[i2].id, api);
    ai = new AI(2); ai.passive = true;
    round = 1; win1 = 0; win2 = 0; screen = 'fight'; startRound();
    phase = 'fight'; banner = ''; pt = 0;
    const d = dist || 190;
    f1.x = WORLD_W / 2 - d; f2.x = WORLD_W / 2 + d; f1.facing = 1; f2.facing = -1;
    f1.ghostHp = f1.hp; f2.ghostHp = f2.hp;
    cam = Math.max(0, Math.min(WORLD_W - W, (f1.x + f2.x) / 2 - W / 2));
    if (kind === 'super') f1.forceSuper = true;
    else if (kind === 'special') f1.forceSpecial = true;
    return true;
  }
  window.__demo = demo;
  /* 无头测试钩子（tools/test_render.js 用）：不参与正常游戏流程 */
  window.__test = {
    step, render, onKey, startMatch, startRound,
    press(code) { pressed[code] = true; keys[code] = true; },
    release(code) { keys[code] = false; },
    get screen() { return screen; }, set screen(v) { screen = v; },
    get phase() { return phase; }, get round() { return round; },
    get f1() { return f1; }, get f2() { return f2; },
    get banner() { return banner; }, get combo() { return comboShow; },
    /* 截图 / 调试用：直接摆出指定的 HUD 状态 */
    hud(o) {
      o = o || {};
      if (o.hp1 !== undefined) f1.hp = o.hp1; if (o.hp2 !== undefined) f2.hp = o.hp2;
      if (o.ghost1 !== undefined) f1.ghostHp = o.ghost1; if (o.ghost2 !== undefined) f2.ghostHp = o.ghost2;
      if (o.m1 !== undefined) f1.meter = o.m1; if (o.m2 !== undefined) f2.meter = o.m2;
      if (o.timer !== undefined) timer = o.timer;
      if (o.combo) comboShow = Object.assign({ t: 0 }, o.combo);
      if (o.banner) { banner = o.banner; bannerT = o.bannerT || 0; bannerTTL = o.bannerTTL || 9999; }
      if (o.pops) pops = o.pops.map(p => Object.assign({ t: 0 }, p));
      if (o.screen) screen = o.screen;
    },
    get winner() { return winner; }, set winner(v) { winner = v; },
    set wins(v) { win1 = v[0]; win2 = v[1]; },
  };
  window.__dbg = () => ({ screen, phase, pt, timer, round, win1, win2, mode, hp1: f1 && f1.hp, hp2: f2 && f2.hp, x1: f1 && Math.round(f1.x), x2: f2 && Math.round(f2.x), y1: f1 && Math.round(f1.y), y2: f2 && Math.round(f2.y), st1: f1 && f1.state, st2: f2 && f2.state, fr1: f1 && f1.frame(), ci: f1 && f1.cine && f1.cine.i, ct: f1 && f1.cine && f1.cine.t, proj: projectiles.length, sprites: Fx.sprites ? Fx.sprites.length : -1, cutin: !!cutin });
  function boot() {
    const modeEl = document.getElementById('modeSel'), lvEl = document.getElementById('lvSel');
    mode = modeEl.value;
    modeEl.addEventListener('change', () => {
      if (screen === 'fight') { modeEl.value = mode; modeEl.blur(); return; }   // 对战中锁定模式：数字键会误触下拉框
      mode = modeEl.value; modeEl.blur();
    });
    lvEl.addEventListener('change', () => { if (ai) ai.level = +lvEl.value; lvEl.blur(); });
    const snd = document.getElementById('sndBtn');
    snd.addEventListener('click', () => { Sfx.init(); const on = Sfx.toggle(); snd.textContent = on ? '声音：开' : '声音：关'; snd.blur(); });
    const vbtn = document.getElementById('voiceBtn');
    if (vbtn) vbtn.addEventListener('click', () => { Sfx.init(); const on = Sfx.toggleVoice(); vbtn.textContent = on ? '播报：开' : '播报：关'; vbtn.blur(); });
    const AV = window.ASSET_V ? '?v=' + window.ASSET_V : '';
    const list = [];
    ROSTER.forEach(r => list.push(['char_' + r.id, 'assets/chars/' + r.id + '/sheet.webp' + AV]));
    ROSTER.forEach(r => list.push(['pt_' + r.id, 'assets/chars/' + r.id + '/portrait.webp']));
    STAGES.forEach(s => list.push(['bg_' + s.id, 'assets/bg/' + s.id + '.webp']));
    list.push(['bg_select', 'assets/select/bg.webp']);
    for (const k in FX_ASSETS) list.push(['fx_' + k, FX_ASSETS[k]]);
    loadTotal = list.length;
    list.forEach(([key, src]) => {
      const im = new Image();
      im.onload = im.onerror = () => { loadP++; };
      im.src = src; images[key] = im;
      if (key.startsWith('fx_')) Fx.images[key.slice(3)] = im;
    });
    const iv = setInterval(() => {
      if (loadP >= loadTotal) { clearInterval(iv); screen = 'title'; }
    }, 60);
    // 画布里的字不会自动触发字体加载：显式把游戏字体拉下来，避免开头几帧先用系统字体再"跳字"
    if (document.fonts && document.fonts.load) {
      Promise.all(['400 20px GameAnton', '400 20px GameBrush', '400 20px GameHY', '500 20px GameNoto', '700 20px GameNoto', '900 20px GameNoto']
        .map(f => document.fonts.load(f))).catch(() => {});
    }
    bindTouch();
    requestAnimationFrame(loop);
  }
  /* ---------- 触控：左滑轴 + 右按键 ---------- */
  // 非对战界面（标题/选角/结算）时按键当键盘用：拳/踢=确认、必杀=重选，和键盘 J/K/L 一致
  const TOUCH_KEY = { punch: 'KeyJ', kick: 'KeyK', special: 'KeyL', super: 'KeyU' };
  function bindTouch() {
    const joy = document.getElementById('joy'), knob = document.getElementById('joyKnob');
    const DZX = 12, DZY = 20;          // 方向死区（像素）：左右灵敏，上下要推得更狠，走路时不会误跳
    let jid = null, wasUp = false, wasL = false, wasR = false, mouseOn = false;
    const jset = (dx, dy) => {
      touch.left = dx < -DZX; touch.right = dx > DZX;
      touch.up = dy < -DZY; touch.down = dy > DZY;
      if (touch.up && !wasUp) touch.upPressed = true;        // 只有推进上区的那一帧才起跳
      wasUp = touch.up;
      // 选角界面：左右推一下换人（只在刚推进去的那一帧触发，按住不连跳）
      if (screen === 'select') {
        if (touch.left && !wasL) onKey('ArrowLeft');
        if (touch.right && !wasR) onKey('ArrowRight');
      }
      wasL = touch.left; wasR = touch.right;
    };
    const jclear = () => {
      touch.left = touch.right = touch.up = touch.down = false; wasUp = wasL = wasR = false;
      if (knob) knob.style.transform = '';
      if (joy) joy.classList.remove('on');
    };
    const jmove = (cx, cy) => {
      const r = joy.getBoundingClientRect(), ox = r.left + r.width / 2, oy = r.top + r.height / 2;
      let dx = cx - ox, dy = cy - oy;
      const l = Math.hypot(dx, dy), m = Math.max(12, r.width / 2 - (knob ? knob.offsetWidth / 2 : 24));
      if (l > m) { dx = dx / l * m; dy = dy / l * m; }        // 摇杆不越出底座
      if (knob) knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      jset(dx, dy);
    };
    const jstart = (id, cx, cy) => { Sfx.init(); if (screen === 'title') onKey('Enter'); jid = id; joy.classList.add('on'); jmove(cx, cy); };
    const jend = id => { if (id !== jid) return; jid = null; jclear(); };

    if (joy) {
      joy.addEventListener('touchstart', e => {
        if (jid !== null) { e.preventDefault(); return; }     // 已经在拖了，第二根手指忽略
        const t = e.changedTouches[0]; jstart(t.identifier, t.clientX, t.clientY); e.preventDefault();
      }, { passive: false });
      joy.addEventListener('touchmove', e => { for (const t of e.changedTouches) if (t.identifier === jid) jmove(t.clientX, t.clientY); e.preventDefault(); }, { passive: false });
      const jendAll = e => { for (const t of e.changedTouches) jend(t.identifier); e.preventDefault(); };
      joy.addEventListener('touchend', jendAll, { passive: false });
      joy.addEventListener('touchcancel', jendAll, { passive: false });
      // 鼠标只用于桌面调试
      joy.addEventListener('mousedown', e => { mouseOn = true; jstart('mouse', e.clientX, e.clientY); e.preventDefault(); });
      addEventListener('mousemove', e => { if (mouseOn) jmove(e.clientX, e.clientY); });
      addEventListener('mouseup', () => { if (mouseOn) { mouseOn = false; jend('mouse'); } });
    }

    document.querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k;
      const on = e => { e.preventDefault(); Sfx.init(); touch[k] = true; if (k === 'up') touch.upPressed = true; if (k === 'punch') touch.punchPressed = true; if (k === 'kick') touch.kickPressed = true; if (k === 'special') touch.specialPressed = true; if (k === 'super') touch.superPressed = true;
        if (screen !== 'fight') onKey(TOUCH_KEY[k]);           // 标题/选角/结算界面：按键当键盘用
        el.classList.add('on'); };
      const off = e => { e.preventDefault(); touch[k] = false; el.classList.remove('on'); };
      el.addEventListener('touchstart', on, { passive: false });
      el.addEventListener('touchend', off, { passive: false });
      el.addEventListener('touchcancel', off, { passive: false });
      el.addEventListener('mousedown', on); el.addEventListener('mouseup', off);
    });
  }
  return { boot, api };
})();
window.addEventListener('DOMContentLoaded', () => Game.boot());
