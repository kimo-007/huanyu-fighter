/* WebAudio：分层合成音效 + 摇滚 / 管弦风程序化 BGM（无外部音频文件）
 *
 * 打击感（参照街霸6 / 铁拳8 的做法）：
 *  - 一次命中 = 「瞬态脆响 + 带通拍击 + 低频闷响 + 余响」四层，整体过一条"肉感总线"
 *    （软削波 → 1.9kHz 临场感提升 → 低频加厚），层与层之间互相"粘"在一起，而不是各响各的；
 *  - 轻重用低频下潜深度、余响长度、金属泛音来区分；每次播放随机变调 ±7%，避免机关枪效应；
 *  - 重击的瞬间音乐自动"让路"（侧链闪避），命中声因此更突出；
 *  - 总线末端挂限幅器，再密的声音也不会破音。
 *
 * BGM：三首分段编曲的循环曲（鼓 / 贝斯 / 失真吉他强力和弦 / 铜管 / 弦乐 / 主音），
 * 各乐器走各自的"通道条"（过载、箱体滤波、声像），主音带延迟回声。
 * 所有发声都以"绝对时间"调度，因此既能实时播放，也能离线渲染出来做检测（renderOffline）。
 */
const Sfx = (() => {
  let ctx = null, master = null, limiter = null, sfx = null, musicIn = null, musicComp = null, revIn = null, noiseBuf = null;
  let meatIn = null, drumIn = null, bassIn = null, gtrL = null, gtrR = null, brassIn = null, padIn = null, leadIn = null, leadDelay = null;
  let enabled = true, voiceOn = true;
  let track = null, wantTrack = null, timer = null, nextBar = 0, nextTime = 0;
  const MUSIC_VOL = 0.4, MASTER = 0.85, LOOKAHEAD = 0.3;
  let volMul = 1;                                   // 单次播放的音量系数
  const jit = a => 1 + (Math.random() * 2 - 1) * a;
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  /* ---------- 通道条搭建（实时 AudioContext 与离线渲染共用） ---------- */
  function build(ac) {
    ctx = ac;
    const bi = (type, f, q, gain) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; if (gain) b.gain.value = gain; return b; };
    const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const pan = v => { if (!ctx.createStereoPanner) return gain(1); const p = ctx.createStereoPanner(); p.pan.value = v; return p; };
    const sh = k => {                               // 软削波曲线（归一化，小信号时增益不变）
      const s = ctx.createWaveShaper(), n = 2048, c = new Float32Array(n), m = Math.tanh(k);
      for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / m; }
      s.curve = c; s.oversample = '2x'; return s;
    };
    // 输入增益 → [失真] → 滤波链 → 出口
    const chain = (drive, filters, out) => {
      const input = gain(1); let n = input;
      if (drive) { const s = sh(drive); n.connect(s); n = s; }
      for (const f of filters) { n.connect(f); n = f; }
      n.connect(out); return input;
    };

    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -5; limiter.knee.value = 2; limiter.ratio.value = 14;
    limiter.attack.value = 0.001; limiter.release.value = 0.09;
    master = gain(enabled ? MASTER : 0); master.connect(limiter); limiter.connect(ctx.destination);
    sfx = gain(0.95); sfx.connect(master);
    musicComp = ctx.createDynamicsCompressor();
    musicComp.threshold.value = -14; musicComp.knee.value = 8; musicComp.ratio.value = 3.5;
    musicComp.attack.value = 0.01; musicComp.release.value = 0.2;
    musicIn = gain(MUSIC_VOL); musicIn.connect(musicComp); musicComp.connect(master);

    // 混响：指数衰减噪声当脉冲响应
    const len = Math.floor(ctx.sampleRate * 2.0), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
    }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    revIn = gain(1); const revOut = gain(0.5);
    revIn.connect(conv); conv.connect(revOut); revOut.connect(master);

    // 共用白噪声
    const n = ctx.sampleRate * 2; noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) nd[i] = Math.random() * 2 - 1;

    // 打击"肉感"总线
    meatIn = chain(2.4, [bi('peaking', 1900, 0.9, 5), bi('lowshelf', 130, 0.7, 6)], sfx);
    drumIn = gain(1); drumIn.connect(sfx);
    // 贝斯：轻度过载
    const bassOut = gain(0.6); bassOut.connect(musicIn);
    bassIn = chain(3.2, [bi('lowpass', 560, 0.8), bi('peaking', 180, 1, 3)], bassOut);
    // 吉他：重失真 + 箱体，左右双轨加宽声场
    const gtrOut = gain(0.2); gtrOut.connect(musicIn);
    const gtrFilters = () => [bi('highpass', 82, 0.7), bi('peaking', 680, 0.8, 5), bi('lowpass', 4700, 0.7), bi('peaking', 2900, 1.1, 3)];
    const pL = pan(-0.75); pL.connect(gtrOut);
    const pR = pan(0.75); pR.connect(gtrOut);
    gtrL = chain(10, gtrFilters(), pL);
    gtrR = chain(10, gtrFilters(), pR);
    // 铜管：轻度过载
    const brassOut = gain(0.42); brassOut.connect(musicIn);
    brassIn = chain(1.8, [bi('lowpass', 5200, 0.7)], brassOut);
    // 弦乐 / 和声垫
    const padOut = gain(0.55); padOut.connect(musicIn);
    padIn = chain(0, [bi('lowpass', 1700, 0.6)], padOut);
    const padRev = gain(0.35); padIn.connect(padRev); padRev.connect(revIn);
    // 主音：干声 + 附点延迟回声
    const leadOut = gain(0.6); leadOut.connect(musicIn);
    leadIn = gain(1); leadIn.connect(leadOut);
    leadDelay = ctx.createDelay(1); leadDelay.delayTime.value = 0.26;
    const fb = gain(0.32), fbLp = bi('lowpass', 2800, 0.7), wet = gain(0.32);
    leadIn.connect(leadDelay); leadDelay.connect(fbLp); fbLp.connect(fb); fb.connect(leadDelay);
    leadDelay.connect(wet); wet.connect(musicIn);
  }
  function init() {
    if (ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      build(new AC());
    } catch (e) { ctx = null; }
    if (ctx && wantTrack) { const t = wantTrack; wantTrack = null; bgm(t); }
  }

  /* ---------- 发声图元（都以绝对时间 t 调度） ---------- */
  function out(node, o) {                            // 路由：声像 → 总线 → 混响发送
    let n = node;
    if (o.pan !== undefined && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; n.connect(p); n = p; }
    n.connect(o.bus || sfx);
    if (o.rev) { const r = ctx.createGain(); r.gain.value = o.rev; n.connect(r); r.connect(revIn); }
  }
  function env(g, t, o) {                            // 包络：线性起音 →（保持）→ 指数衰减
    const v = Math.max(0.0002, (o.vol === undefined ? 0.3 : o.vol) * volMul), at = o.at || 0.002;
    const hold = Math.max(0, Math.min(o.hold || 0, o.dur - at - 0.012)), p = g.gain;
    p.setValueAtTime(0.0002, t);
    p.linearRampToValueAtTime(v, t + at);
    if (hold > 0) p.setValueAtTime(v, t + at + hold);
    p.exponentialRampToValueAtTime(0.0002, t + o.dur);
  }
  /* 噪声层：{t,type,f,f2,q,vol,dur,at,hold,rev,bus,pan} */
  function nz(o) {
    const t = o.t === undefined ? ctx.currentTime : o.t;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + o.dur);
    f.Q.value = o.q || 1;
    const g = ctx.createGain(); env(g, t, o);
    s.connect(f); f.connect(g); out(g, o);
    s.start(t, Math.random() * 1.5); s.stop(t + o.dur + 0.05);
  }
  /* 振荡层：{t,type,f,f2,glide,dur,vol,at,hold,rev,bus,pan,lp,lp2,lp3,lpT,lpq,hp,detune,lfo,lfoAmt,lfoDelay} */
  function osc(o) {
    const t = o.t === undefined ? ctx.currentTime : o.t, os = ctx.createOscillator(), g = ctx.createGain();
    os.type = o.type || 'sine';
    os.frequency.setValueAtTime(o.f, t);
    if (o.f2) os.frequency.exponentialRampToValueAtTime(Math.max(10, o.f2), t + (o.glide || o.dur));
    if (o.detune) os.detune.value = o.detune;
    env(g, t, o);
    let n = os;
    if (o.lp) {                                      // 低通可带"开 → 合"的包络（铜管 / 合成器的音头）
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.lpq || 0.7;
      f.frequency.setValueAtTime(o.lp, t);
      if (o.lp2) f.frequency.exponentialRampToValueAtTime(o.lp2, t + (o.lpT || o.dur * 0.5));
      if (o.lp3) f.frequency.exponentialRampToValueAtTime(o.lp3, t + o.dur);
      n.connect(f); n = f;
    }
    if (o.hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = o.hp; n.connect(f); n = f; }
    n.connect(g); out(g, o);
    if (o.lfo) {                                     // 颤音
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = o.lfo; lg.gain.value = o.lfoAmt || 0;
      l.connect(lg); lg.connect(os.detune);
      l.start(t + (o.lfoDelay || 0)); l.stop(t + o.dur + 0.05);
    }
    os.start(t); os.stop(t + o.dur + 0.05);
  }
  /* 铜管式和弦刺（回合提示 / 必杀 / 胜利号角） */
  function stab(t, notes, dur, v, bus) {
    for (const m of notes) for (const d of [-8, 0, 8]) {
      osc({ t, type: 'sawtooth', f: mtof(m), detune: d, dur, vol: v / notes.length * 0.45, at: 0.016, hold: dur * 0.35,
            lp: 600, lp2: 4200, lpT: 0.06, lp3: 1400, lpq: 1.1, bus: bus || sfx, rev: 0.2 });
    }
  }
  function taiko(t, v) {                             // 太鼓式重击
    osc({ t, type: 'sine', f: 108, f2: 40, glide: 0.12, dur: 0.5, vol: v, at: 0.001, rev: 0.35 });
    nz({ t, type: 'lowpass', f: 600, f2: 120, q: 0.7, vol: v * 0.6, dur: 0.22, at: 0.001, rev: 0.25 });
    nz({ t, type: 'bandpass', f: 900, q: 1.5, vol: v * 0.25, dur: 0.04, at: 0.001 });
  }
  /* 命中：power 0 轻（拳）/ 1 重（踢）/ 2 必杀级 / 3 终结一击 */
  function hit(t, power) {
    const heavy = power >= 1, huge = power >= 2, p = jit(0.07), B = meatIn;
    // ① 瞬态：极短的"脆响"
    nz({ t, type: 'highpass', f: 3200 * p, q: 0.7, vol: 0.9 + 0.25 * power, dur: huge ? 0.05 : 0.03, at: 0.0008, bus: B });
    osc({ t, type: 'triangle', f: 4300 * p, f2: 900, glide: 0.012, dur: 0.024, vol: 0.5, at: 0.0008, bus: B });
    // ② 拍击：带通噪声下滑（"肉感"）
    nz({ t, type: 'bandpass', f: (1500 + 200 * power) * p, f2: 330, q: 1.3, vol: 0.85, dur: heavy ? 0.13 : 0.085, at: 0.001, bus: B });
    nz({ t, type: 'lowpass', f: 1100, f2: 260, q: 0.9, vol: 0.7, dur: heavy ? 0.17 : 0.1, at: 0.001, bus: B });
    // ③ 低频闷响（越重，下潜越深、越长）
    osc({ t, type: 'sine', f: (185 - 25 * power) * p, f2: huge ? 30 : heavy ? 46 : 62, dur: huge ? 0.5 : heavy ? 0.28 : 0.13, vol: 0.9 + 0.15 * power, at: 0.001, bus: B, rev: heavy ? 0.12 : 0 });
    osc({ t, type: 'triangle', f: (92 - 8 * power) * p, f2: 34, dur: huge ? 0.45 : heavy ? 0.24 : 0.1, vol: 0.5, at: 0.001, bus: B });
    // ④ 余响：重击带气流尾巴 + 金属泛音
    if (heavy) {
      nz({ t, type: 'lowpass', f: 1500, f2: 180, q: 0.7, vol: 0.42, dur: huge ? 0.7 : 0.4, at: 0.004, rev: 0.3 });
      for (const [r, v] of [[1, 0.05], [2.76, 0.035], [5.4, 0.02]]) osc({ t, type: 'sine', f: 1640 * r * p, dur: 0.22 + 0.1 / r, vol: v, at: 0.001, rev: 0.3 });
    }
    if (huge) nz({ t: t + 0.02, type: 'bandpass', f: 520, f2: 2400, q: 1.1, vol: 0.3, dur: 0.32, at: 0.02, rev: 0.4 });
    duckMusic(heavy ? 0.55 : 0.82, heavy ? 0.22 : 0.1);    // 重击时音乐让路
  }

  const lib = {
    /* ---- 挥空 ---- */
    whoosh(t) {
      nz({ t, type: 'bandpass', f: 420, f2: 2600, q: 1.2, vol: 0.46, dur: 0.16, at: 0.05 });
      nz({ t, type: 'lowpass', f: 900, f2: 300, q: 0.7, vol: 0.16, dur: 0.12, at: 0.04 });
    },
    whooshH(t) {
      nz({ t, type: 'bandpass', f: 260, f2: 1700, q: 1.0, vol: 0.6, dur: 0.24, at: 0.07 });
      nz({ t, type: 'lowpass', f: 300, q: 0.7, vol: 0.34, dur: 0.2, at: 0.06 });
    },
    /* ---- 打击 ---- */
    hitL(t) { hit(t, 0); },
    hitM(t) { hit(t, 0.6); },
    hitH(t) { hit(t, 1); },
    /* 刀剑 / 元素斩击 */
    slash(t) {
      const p = jit(0.08);
      nz({ t, type: 'highpass', f: 5200, f2: 1700, q: 0.8, vol: 0.5, dur: 0.17, at: 0.001 });
      nz({ t, type: 'bandpass', f: 950 * p, q: 1.0, vol: 0.42, dur: 0.09, bus: meatIn });
      osc({ t, type: 'triangle', f: 2650 * p, f2: 1750, dur: 0.24, vol: 0.13, rev: 0.2 });
      osc({ t, type: 'triangle', f: 3380 * p, f2: 2350, dur: 0.19, vol: 0.09 });
    },
    /* 防御：金属磕碰（非谐波泛音 = "铛"） */
    block(t) {
      const p = jit(0.05);
      nz({ t, type: 'bandpass', f: 3400, q: 3, vol: 0.5, dur: 0.07, at: 0.001 });
      [1, 2.41, 3.93, 6.1].forEach((r, i) => osc({ t, type: 'sine', f: 1850 * r * p, dur: 0.2 / (1 + i * 0.6), vol: 0.16 / (1 + i), at: 0.001, rev: 0.2 }));
      nz({ t, type: 'lowpass', f: 800, f2: 200, q: 0.8, vol: 0.35, dur: 0.09, at: 0.001, bus: meatIn });
    },
    /* 反击：明亮的"锵" */
    counter(t) {
      osc({ t, type: 'triangle', f: 1500, f2: 3300, glide: 0.11, dur: 0.2, vol: 0.22, at: 0.002, rev: 0.35 });
      osc({ t, type: 'sine', f: 3720, dur: 0.26, vol: 0.08, at: 0.001, rev: 0.4 });
      nz({ t, type: 'highpass', f: 5200, q: 0.8, vol: 0.28, dur: 0.08, at: 0.001 });
    },
    /* ---- 移动 ---- */
    step(t) {
      nz({ t, type: 'lowpass', f: 430 * jit(0.15), q: 0.8, vol: 0.15, dur: 0.05 });
      osc({ t, type: 'sine', f: 92, f2: 58, dur: 0.06, vol: 0.1 });
    },
    jump(t) {
      nz({ t, type: 'bandpass', f: 420, f2: 1500, q: 1.2, vol: 0.2, dur: 0.15, at: 0.02 });
      osc({ t, type: 'sine', f: 175, f2: 330, dur: 0.1, vol: 0.12 });
    },
    land(t) {                                        // 落地闷响：刻意不走肉感总线（低架 +6dB 会把它抬到和命中一样响）
      nz({ t, type: 'lowpass', f: 320, f2: 140, q: 0.8, vol: 0.3, dur: 0.12 });
      osc({ t, type: 'sine', f: 112, f2: 48, dur: 0.15, vol: 0.34 });
    },
    /* ---- 蓄力 / 元素 ---- */
    charge(t) {
      osc({ t, type: 'sawtooth', f: 110, f2: 540, glide: 0.5, dur: 0.5, vol: 0.2, at: 0.08, lp: 1300, rev: 0.15 });
      osc({ t, type: 'triangle', f: 900, f2: 2700, glide: 0.5, dur: 0.5, vol: 0.09, at: 0.1 });
      nz({ t, type: 'bandpass', f: 800, f2: 3200, q: 1.5, vol: 0.14, dur: 0.5, at: 0.15 });
    },
    fire(t) {
      nz({ t, type: 'lowpass', f: 950, f2: 200, q: 0.7, vol: 0.6, dur: 0.46, at: 0.01, bus: meatIn });
      osc({ t, type: 'sawtooth', f: 320, f2: 68, dur: 0.4, vol: 0.28, lp: 900, bus: meatIn });
      for (let i = 0; i < 4; i++) nz({ t: t + 0.05 + i * 0.07, type: 'highpass', f: 3600, q: 1, vol: 0.12, dur: 0.04 });
    },
    zap(t) {
      const p = jit(0.1);
      osc({ t, type: 'square', f: 1650 * p, f2: 250, dur: 0.16, vol: 0.18, lp: 5000, bus: meatIn });
      nz({ t, type: 'highpass', f: 4600, q: 0.9, vol: 0.26, dur: 0.2, at: 0.001 });
      osc({ t, type: 'sawtooth', f: 92, f2: 60, dur: 0.18, vol: 0.2, lp: 500, bus: meatIn });
    },
    ice(t) {
      const p = jit(0.08);
      osc({ t, type: 'triangle', f: 1900 * p, f2: 2750, glide: 0.15, dur: 0.15, vol: 0.15, rev: 0.2 });
      nz({ t, type: 'highpass', f: 5600, q: 1.6, vol: 0.18, dur: 0.13 });
      osc({ t: t + 0.03, type: 'triangle', f: 2450 * p, dur: 0.1, vol: 0.08 });
    },
    shatter(t) {
      const p = jit(0.07);
      nz({ t, type: 'highpass', f: 4300, f2: 1500, q: 0.8, vol: 0.55, dur: 0.3, at: 0.001, rev: 0.3 });
      osc({ t, type: 'triangle', f: 2500 * p, f2: 620, dur: 0.22, vol: 0.18, rev: 0.25 });
      nz({ t, type: 'lowpass', f: 900, q: 0.9, vol: 0.34, dur: 0.12, bus: meatIn });
      for (let i = 0; i < 5; i++) osc({ t: t + 0.02 + Math.random() * 0.14, type: 'sine', f: 2800 + Math.random() * 2400, dur: 0.12, vol: 0.05, rev: 0.4 });   // 碎片飞溅
    },
    boom(t) {
      nz({ t, type: 'lowpass', f: 330, f2: 90, q: 0.7, vol: 0.85, dur: 0.6, bus: meatIn });
      osc({ t, type: 'sine', f: 122, f2: 34, dur: 0.55, vol: 0.8, bus: meatIn, rev: 0.3 });
      nz({ t, type: 'bandpass', f: 1400, f2: 300, q: 0.9, vol: 0.3, dur: 0.2, at: 0.001, rev: 0.3 });
      duckMusic(0.6, 0.25);
    },
    rumble(t) {
      nz({ t, type: 'lowpass', f: 230, q: 0.7, vol: 0.7, dur: 0.5, bus: meatIn });
      osc({ t, type: 'triangle', f: 76, f2: 36, dur: 0.45, vol: 0.6, bus: meatIn });
      for (let i = 0; i < 6; i++) nz({ t: t + 0.02 + i * 0.045, type: 'bandpass', f: 500 + Math.random() * 900, q: 2, vol: 0.12, dur: 0.05 });   // 碎石
    },
    gale(t) {
      nz({ t, type: 'bandpass', f: 900, f2: 2300, q: 0.9, vol: 0.34, dur: 0.45, at: 0.05 });
      nz({ t, type: 'bandpass', f: 2400, f2: 700, q: 2.2, vol: 0.12, dur: 0.4, at: 0.08 });
      osc({ t, type: 'sine', f: 500, f2: 960, glide: 0.3, dur: 0.3, vol: 0.09 });
    },
    /* ---- 超必杀起手：反向镲上扬 + 太鼓 + 和弦刺 ---- */
    super(t) {
      nz({ t, type: 'bandpass', f: 300, f2: 6000, q: 1.3, vol: 0.4, dur: 0.5, at: 0.4 });
      osc({ t, type: 'sawtooth', f: 110, f2: 880, glide: 0.55, dur: 0.6, vol: 0.26, at: 0.05, lp: 2600, rev: 0.3 });
      taiko(t + 0.02, 0.9);
      stab(t + 0.5, [40, 47, 52, 55, 59], 0.7, 0.8);
      osc({ t: t + 0.5, type: 'sine', f: 90, f2: 30, dur: 0.6, vol: 0.7, at: 0.002 });
    },
    /* ---- 回合提示 ---- */
    swell(t) { nz({ t, type: 'bandpass', f: 500, f2: 4200, q: 1.2, vol: 0.26, dur: 0.42, at: 0.38, rev: 0.2 }); },
    round(t) { taiko(t, 0.9); stab(t, [50, 57, 62, 65], 0.5, 0.8); taiko(t + 0.3, 0.6); },
    fight(t) {
      taiko(t, 1.0);
      stab(t, [48, 55, 60, 64, 67], 0.9, 0.9);
      nz({ t, type: 'highpass', f: 4200, q: 0.6, vol: 0.32, dur: 1.2, at: 0.005, rev: 0.35 });
      osc({ t, type: 'sine', f: 70, f2: 34, dur: 0.5, vol: 0.7, at: 0.002 });
    },
    ko(t) {
      hit(t, 3);
      osc({ t, type: 'sine', f: 110, f2: 24, glide: 1.3, dur: 1.6, vol: 0.9, at: 0.004, rev: 0.4 });
      nz({ t, type: 'highpass', f: 5000, q: 0.5, vol: 0.35, dur: 1.4, at: 0.004, rev: 0.45 });
      [1, 2.76, 5.4].forEach((r, i) => osc({ t: t + 0.02, type: 'sine', f: 440 * r, dur: 1.6 - i * 0.3, vol: 0.07 / (i + 1), at: 0.002, rev: 0.5 }));
      duckMusic(0.15, 2.2);
    },
    win(t) {
      for (const [d, ns] of [[0, [50, 57, 62, 66]], [0.17, [50, 57, 62, 66]], [0.34, [55, 62, 67, 71, 74]]]) {
        stab(t + d, ns, d > 0.3 ? 0.9 : 0.16, 0.9); taiko(t + d, 0.7);
      }
      nz({ t: t + 0.34, type: 'highpass', f: 5200, q: 0.5, vol: 0.22, dur: 1.1, at: 0.004, rev: 0.4 });
    },
    perfect(t) {
      for (const [d, ns] of [[0, [54, 61, 66, 69]], [0.14, [57, 64, 69, 73]], [0.28, [62, 66, 69, 74, 78]]]) {
        stab(t + d, ns, d > 0.2 ? 1.0 : 0.14, 0.85); taiko(t + d, 0.6);
      }
      [86, 90, 93, 98].forEach((m, i) => osc({ t: t + 0.3 + i * 0.06, type: 'triangle', f: mtof(m), dur: 0.6, vol: 0.1, at: 0.003, rev: 0.5 }));
      nz({ t: t + 0.28, type: 'highpass', f: 6000, q: 0.5, vol: 0.2, dur: 1.2, at: 0.004, rev: 0.5 });
    },
    /* ---- UI / 状态提示 ---- */
    ui(t) { osc({ t, type: 'square', f: 700, f2: 940, glide: 0.04, dur: 0.06, vol: 0.14, lp: 3200 }); },
    ok(t) { osc({ t, type: 'square', f: 523, dur: 0.07, vol: 0.16, lp: 3200 }); osc({ t: t + 0.07, type: 'square', f: 1046, dur: 0.12, vol: 0.16, lp: 3600 }); nz({ t: t + 0.07, type: 'highpass', f: 6000, vol: 0.08, dur: 0.1, at: 0.001 }); },
    tick(t) { osc({ t, type: 'square', f: 1200, dur: 0.03, vol: 0.08, lp: 4000 }); },
    beep(t) { osc({ t, type: 'square', f: 1046, dur: 0.07, vol: 0.13, lp: 4200 }); osc({ t, type: 'sine', f: 1046, dur: 0.09, vol: 0.08 }); },
    heart(t) {                                   // 残血心跳：咚-哒
      osc({ t, type: 'sine', f: 78, f2: 40, glide: 0.1, dur: 0.16, vol: 0.5, at: 0.004 });
      osc({ t: t + 0.2, type: 'sine', f: 68, f2: 36, glide: 0.1, dur: 0.14, vol: 0.32, at: 0.004 });
    },
    max(t) {                                     // 必杀槽充满
      [880, 1174, 1568].forEach((f, i) => osc({ t: t + i * 0.055, type: 'triangle', f, dur: 0.22, vol: 0.16, at: 0.003, rev: 0.3 }));
      nz({ t: t + 0.11, type: 'highpass', f: 7000, vol: 0.08, dur: 0.2, at: 0.004, rev: 0.3 });
    },
  };

  /* ---------- 播报（浏览器语音合成，可关） ---------- */
  function say(text, o) {
    if (!voiceOn || !enabled) return;
    const ss = typeof window !== 'undefined' && window.speechSynthesis;
    if (!ss) return;
    try {
      ss.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = (o && o.rate) || 0.92; u.pitch = (o && o.pitch) || 0.35; u.volume = 1;
      const vs = ss.getVoices().filter(v => /en[-_]US/i.test(v.lang));
      if (vs.length) u.voice = vs[0];
      ss.speak(u);
    } catch (e) {}
  }

  /* ---------- BGM 乐器（都输出到各自的通道条） ---------- */
  function mKick(t, v, tone) { osc({ t, type: 'sine', f: tone || 168, f2: 46, glide: 0.085, dur: 0.24, vol: v, at: 0.001, bus: drumIn }); nz({ t, type: 'highpass', f: 1800, q: 0.7, vol: v * 0.35, dur: 0.012, at: 0.0005, bus: drumIn }); }
  function mSnare(t, v) {
    nz({ t, type: 'bandpass', f: 1900, q: 0.6, vol: v, dur: 0.17, at: 0.001, bus: drumIn, rev: 0.25 });
    nz({ t, type: 'highpass', f: 4200, q: 0.7, vol: v * 0.6, dur: 0.09, at: 0.001, bus: drumIn });
    osc({ t, type: 'triangle', f: 205, f2: 150, dur: 0.09, vol: v * 0.6, at: 0.001, bus: drumIn });
  }
  function mClap(t, v) { for (let i = 0; i < 3; i++) nz({ t: t + i * 0.011, type: 'bandpass', f: 1300 + i * 150, q: 1.2, vol: v * (0.6 + 0.2 * i), dur: i < 2 ? 0.02 : 0.15, at: 0.001, bus: drumIn, rev: 0.3 }); }
  function mHat(t, v, open) { nz({ t, type: 'highpass', f: 7800, q: 0.8, vol: v, dur: open ? 0.17 : 0.035, at: 0.001, bus: drumIn, pan: 0.25 }); }
  function mCrash(t, v) { nz({ t, type: 'highpass', f: 5200, q: 0.5, vol: v, dur: 1.5, at: 0.004, bus: drumIn, rev: 0.4 }); nz({ t, type: 'bandpass', f: 8600, f2: 5200, q: 1.4, vol: v * 0.6, dur: 0.9, at: 0.003, bus: drumIn }); }
  function mTom(t, v, hi) {
    osc({ t, type: 'sine', f: hi ? 230 : 165, f2: hi ? 120 : 82, glide: 0.16, dur: 0.26, vol: v, at: 0.001, bus: drumIn, pan: hi ? -0.35 : 0.35, rev: 0.2 });
    nz({ t, type: 'lowpass', f: 900, vol: v * 0.25, dur: 0.03, at: 0.001, bus: drumIn });
  }
  function mTaiko(t, v) {
    osc({ t, type: 'sine', f: 96, f2: 38, glide: 0.16, dur: 0.7, vol: v, at: 0.002, bus: drumIn, rev: 0.5 });
    nz({ t, type: 'lowpass', f: 520, f2: 110, q: 0.7, vol: v * 0.6, dur: 0.3, at: 0.001, bus: drumIn, rev: 0.4 });
    nz({ t, type: 'bandpass', f: 800, q: 1.5, vol: v * 0.22, dur: 0.05, at: 0.001, bus: drumIn });
  }
  function mBass(t, m, dur, v) {                     // 贝斯：锯齿 + 低八度方波，滤波器随音头闭合
    const f = mtof(m);
    osc({ t, type: 'sawtooth', f, dur, vol: v, at: 0.004, hold: dur * 0.5, lp: 1100, lp2: 220, lpT: dur, bus: bassIn });
    osc({ t, type: 'square', f: f / 2, dur, vol: v * 0.5, at: 0.004, hold: dur * 0.5, lp: 420, bus: bassIn });
  }
  function mGtr(t, m, dur, v) {                      // 失真吉他强力和弦：根音 + 五度 + 高八度，左右双轨
    const f = mtof(m);
    for (const [bus, det] of [[gtrL, -9], [gtrR, 9]]) {
      for (const iv of [0, 7, 12]) osc({ t, type: 'sawtooth', f: f * Math.pow(2, iv / 12), detune: det + (Math.random() * 2 - 1) * 3, dur, vol: v * (iv === 12 ? 0.5 : 1), at: 0.004, hold: dur * 0.55, bus });
    }
  }
  function mBrass(t, notes, dur, v) {
    for (const m of notes) for (const d of [-7, 0, 7]) {
      osc({ t, type: 'sawtooth', f: mtof(m), detune: d, dur, vol: v / notes.length * 0.5, at: 0.014, hold: dur * 0.4, lp: 700, lp2: 3600, lpT: 0.07, lp3: 1500, lpq: 1.2, bus: brassIn, rev: 0.18 });
    }
  }
  function mPad(t, notes, dur, v) {                  // 弦乐：微失谐双锯齿，慢起音
    for (const m of notes) for (const d of [-6, 6]) osc({ t, type: 'sawtooth', f: mtof(m), detune: d, dur, vol: v / notes.length * 0.4, at: Math.min(0.3, dur * 0.2), hold: dur * 0.5, lp: 1500, bus: padIn });
  }
  function mChoir(t, notes, dur, v) {                // 和声垫：带颤音的锯齿 + 低通
    for (const m of notes) for (const d of [-5, 5]) osc({ t, type: 'sawtooth', f: mtof(m), detune: d, dur, vol: v / notes.length * 0.5, at: Math.min(0.5, dur * 0.2), hold: dur * 0.45, lp: 900, bus: padIn, lfo: 4.8, lfoAmt: 7, lfoDelay: 0.4 });
  }
  function mLead(t, m, dur, v, from) {               // 主音：带滑音 + 延迟颤音，走回声总线
    const f = mtof(m);
    osc({ t, type: 'sawtooth', f: from ? mtof(from) : f, f2: from ? f : undefined, glide: 0.04, dur, vol: v, at: 0.01, hold: dur * 0.7, lp: 3400, bus: leadIn, lfo: 5.6, lfoAmt: 9, lfoDelay: 0.09 });
    osc({ t, type: 'square', f, detune: 4, dur, vol: v * 0.3, at: 0.01, hold: dur * 0.7, lp: 2400, bus: leadIn });
  }
  function mArp(t, m, dur, v) { osc({ t, type: 'triangle', f: mtof(m), dur: dur * 1.6, vol: v, at: 0.004, lp: 3600, bus: leadIn }); }
  function mPluck(t, m, v) {                         // 拨弦（钢琴感）：三角波 + 倍频正弦
    const f = mtof(m);
    osc({ t, type: 'triangle', f, dur: 0.6, vol: v, at: 0.003, lp: 3200, lp2: 900, bus: leadIn, rev: 0.3 });
    osc({ t, type: 'sine', f: f * 2, dur: 0.18, vol: v * 0.4, at: 0.002, bus: leadIn });
  }
  function mBell(t, v) { osc({ t, type: 'sine', f: 1568, dur: 2.2, vol: v, at: 0.002, rev: 0.6 }); osc({ t, type: 'sine', f: 2349, dur: 1.4, vol: v * 0.5, at: 0.002, rev: 0.6 }); }

  /* ---------- 编曲数据（MIDI 音高；每小节 16 步） ---------- */
  const MEL = {
    // 对战曲副歌主音：C | D | Em | B ‖ C | D | Em | B
    leadA: [
      [[0, 67, 3], [4, 71, 2], [6, 76, 6], [12, 74, 4]], [[0, 69, 6], [6, 74, 2], [8, 78, 6], [14, 76, 2]],
      [[0, 79, 6], [6, 78, 2], [8, 76, 4], [12, 71, 4]], [[0, 75, 4], [4, 71, 4], [8, 78, 8]],
      [[0, 76, 4], [4, 79, 2], [6, 81, 6], [12, 79, 2], [14, 76, 2]], [[0, 78, 6], [6, 81, 2], [8, 86, 6], [14, 84, 2]],
      [[0, 83, 12], [12, 81, 2], [14, 79, 2]], [[0, 78, 6], [6, 75, 2], [8, 71, 8]],
    ],
    // 选人曲即兴：Dm | Dm | F | G
    riff: [
      [[0, 69, 2], [2, 72, 2], [4, 74, 4], [8, 77, 2], [10, 74, 2], [12, 72, 4]], [[0, 74, 3], [4, 72, 2], [6, 69, 6], [12, 67, 2], [14, 69, 2]],
      [[0, 72, 2], [2, 74, 2], [4, 77, 6], [10, 81, 2], [12, 77, 2], [14, 74, 2]], [[0, 79, 4], [4, 74, 2], [6, 71, 2], [8, 74, 8]],
    ],
    // 标题曲动机（D 小调）：Dm | B♭ | Gm | A ‖ 高八度反复
    motif: [
      [[0, 74, 3], [3, 77, 3], [6, 76, 6], [12, 74, 4]], [[0, 70, 4], [4, 74, 4], [8, 77, 4], [12, 76, 4]],
      [[0, 67, 3], [3, 70, 3], [6, 74, 6], [12, 72, 4]], [[0, 69, 2], [2, 73, 2], [4, 76, 6], [12, 74, 2], [14, 73, 2]],
      [[0, 74, 3], [3, 77, 3], [6, 76, 6], [12, 81, 4]], [[0, 82, 4], [4, 81, 4], [8, 77, 4], [12, 76, 4]],
      [[0, 79, 3], [3, 77, 3], [6, 74, 6], [12, 72, 4]], [[0, 73, 2], [2, 76, 2], [4, 81, 8], [12, 74, 2], [14, 73, 2]],
    ],
  };
  const SONGS = {
    // 对战：E 小调。A 段（Em Em C D）→ B 段（Em G A B，加铜管）→ 副歌（C D Em B ×2，主音 + 弦乐）
    fight: {
      bpm: 156,
      sections: [
        { bars: 4, roots: [40, 40, 36, 38], drums: 'rock' },
        { bars: 4, roots: [40, 43, 45, 47], drums: 'rock', brass: 'a' },
        { bars: 8, roots: [36, 38, 40, 47, 36, 38, 40, 47], drums: 'drive', brass: 'b', lead: 'leadA', pad: true },
      ],
      qual: { 36: 'M', 38: 'M', 40: 'm', 43: 'M', 45: 'M', 47: 'M' },
    },
    // 选人：D 小调，放克律动（Dm Dm F G），后半段加即兴主音
    select: {
      bpm: 128,
      sections: [
        { bars: 4, roots: [38, 38, 41, 43], drums: 'funk', stab: true, arp: true },
        { bars: 4, roots: [38, 38, 41, 43], drums: 'funk', stab: true, arp: true, lead: 'riff' },
      ],
      qual: { 38: 'm', 41: 'M', 43: 'M' },
    },
    // 标题：D 小调，太鼓 + 低音弦乐持续音 + 和声垫 + 拨弦动机
    title: {
      bpm: 76,
      sections: [{ bars: 8, roots: [38, 34, 31, 33, 38, 34, 31, 33], drums: 'taiko', choir: true, drone: true, pluck: 'motif' }],
      qual: { 31: 'm', 33: 'M', 34: 'M', 38: 'm' },
    },
  };
  const barDur = song => 240 / song.bpm;

  function playBar(song, bar, t0) {
    const sd = 60 / song.bpm / 4;                   // 一个 16 分音符的时长
    let sec = null, local = bar;
    for (const s of song.sections) { if (local < s.bars) { sec = s; break; } local -= s.bars; }
    if (!sec) return;
    const root = sec.roots[local % sec.roots.length], M = song.qual[root] === 'M';
    const nextRoot = sec.roots[(local + 1) % sec.roots.length], last = local === sec.bars - 1;
    const at = (st, fn) => fn(t0 + st * sd);
    const triad = up => [root + 12 + up, root + 12 + (M ? 4 : 3) + up, root + 19 + up, root + 24 + up];

    // —— 鼓 ——
    if (sec.drums === 'rock' || sec.drums === 'drive') {
      const drive = sec.drums === 'drive';
      if (local === 0) mCrash(t0, 0.22);
      for (const k of (drive ? [0, 3, 6, 8, 11, 14] : [0, 3, 8, 10])) at(k, t => mKick(t, k % 4 === 0 ? 0.95 : 0.8, drive && k % 2 ? 150 : 168));
      for (const s of [4, 12]) at(s, t => mSnare(t, 0.5));
      if (drive) for (const s of [7, 15]) at(s, t => mSnare(t, 0.13));
      if (last) for (const [s, hi] of [[12, true], [13, true], [14, false], [15, false]]) at(s, t => mTom(t, 0.55, hi));   // 段末过门
      else for (let s = 0; s < 16; s += drive ? 1 : 2) at(s, t => mHat(t, drive ? 0.07 : (s % 4 === 2 ? 0.14 : 0.1), !drive && s === 14));
    } else if (sec.drums === 'funk') {
      if (local === 0) mCrash(t0, 0.18);
      for (const k of [0, 4, 8, 12]) at(k, t => mKick(t, 0.9));
      for (const s of [4, 12]) at(s, t => mClap(t, 0.42));
      if (last) for (const [s, hi] of [[12, true], [13, true], [14, false], [15, false]]) at(s, t => mTom(t, 0.5, hi));
      else for (let s = 0; s < 16; s++) at(s, t => mHat(t, s % 4 === 2 ? 0.13 : 0.06, s % 4 === 2));
    } else if (sec.drums === 'taiko') {
      for (const [s, v] of (local % 2 === 0 ? [[0, 1.0], [10, 0.55]] : [[0, 0.95], [7, 0.45], [10, 0.75]])) at(s, t => mTaiko(t, v));
      if (local === 7) for (let s = 12; s < 16; s++) at(s, t => mTaiko(t, 0.3 + (s - 12) * 0.12));
      if (local === 2) at(8, t => mBell(t, 0.12));
    }

    // —— 贝斯 ——
    if (sec.drums === 'funk') {
      for (const [s, iv, len] of [[0, 0, 1.6], [3, 0, 0.5], [6, 12, 0.6], [8, 0, 1.6], [11, 7, 0.5], [14, 12, 0.6]]) at(s, t => mBass(t, root + iv, len * sd, 0.5));
    } else if (sec.drums === 'rock' || sec.drums === 'drive') {
      for (let s = 0; s < 16; s += 2) {
        let iv = 0;
        if ((s === 6 || s === 14) && local % 2 === 1) iv = 12;
        if (s === 14 && last) iv = nextRoot - root - 2;            // 换和弦前的经过音
        at(s, t => mBass(t, root + iv, sd * 1.7, 0.5));
      }
      if (sec.drums === 'drive') for (const s of [3, 11]) at(s, t => mBass(t, root, sd * 0.8, 0.32));
    }

    // —— 吉他：gallop 节奏强力和弦 ——
    if (sec.drums === 'rock' || sec.drums === 'drive') {
      for (let b = 0; b < 4; b++) {
        const s0 = b * 4, up = b === 3;                             // 第 4 拍：根音 → 五度 → 高八度 上行
        at(s0, t => mGtr(t, root, sd * 2, 0.5));
        at(s0 + 2, t => mGtr(t, root + (up ? 7 : 0), sd, 0.45));
        at(s0 + 3, t => mGtr(t, root + (up ? 12 : 0), sd, 0.45));
      }
    }

    // —— 铜管 / 弦乐 / 主音 ——
    if (sec.brass === 'a') for (const [s, len] of [[0, 3], [6, 2], [10, 2]]) at(s, t => mBrass(t, triad(0), len * sd, 0.5));
    if (sec.brass === 'b') {
      for (const [s, len] of [[0, 4], [8, 4], [14, 2]]) at(s, t => mBrass(t, triad(0), len * sd, 0.55));
      if (local % 4 === 3) at(14, t => mBrass(t, triad(12), sd * 2, 0.3));
    }
    if (sec.stab) { for (const [s, len] of [[2, 1], [6, 1], [10, 2], [14, 1]]) at(s, t => mBrass(t, triad(0), len * sd, 0.4)); mPad(t0, triad(12), sd * 16, 0.11); }   // 弦乐垫把放克的空隙填满
    if (sec.pad) mPad(t0, triad(12), sd * 16, 0.2);
    const mel = sec.lead && MEL[sec.lead];
    if (mel) {
      let prev = null;
      for (const [s, m, len] of mel[local % mel.length]) { const from = prev; at(s, t => mLead(t, m, len * sd * 0.95, 0.24, from)); prev = m; }
    }
    if (sec.arp) for (let s = 0; s < 16; s++) { const tones = [root + 24, root + 31, root + 36, root + 31]; at(s, t => mArp(t, tones[s % 4], sd, 0.07)); }

    // —— 标题曲 ——
    if (sec.choir) mChoir(t0, [root + 12, root + 12 + (M ? 4 : 3), root + 19, root + 24], sd * 16, 0.16);
    if (sec.drone && local === 0) mPad(t0, [38, 45, 50], sd * 16 * sec.bars, 0.2);
    if (sec.pluck) for (const [s, m] of MEL[sec.pluck][local % 8]) at(s, t => mPluck(t, m, 0.3));
  }
  function scheduleUntil(limit) {
    const song = SONGS[track]; if (!song || !ctx) return;
    const total = song.sections.reduce((a, s) => a + s.bars, 0);
    while (nextTime < limit) { playBar(song, nextBar, nextTime); nextTime += barDur(song); nextBar = (nextBar + 1) % total; }
  }
  function tick() { if (ctx && track) scheduleUntil(ctx.currentTime + LOOKAHEAD); }
  function bgm(name) {
    if (!SONGS[name]) return;
    if (!ctx) { wantTrack = name; return; }
    if (track === name) return;
    track = name; nextBar = 0; nextTime = ctx.currentTime + 0.08;
    if (leadDelay) leadDelay.delayTime.value = barDur(SONGS[name]) * 0.1875;     // 附点八分回声
    if (!timer) timer = setInterval(tick, 40);
    if (ctx.state === 'suspended') ctx.resume();
  }
  function bgmStop() { track = null; if (timer) { clearInterval(timer); timer = null; } }

  /* ---------- 混音辅助 ---------- */
  function duckMusic(level, dur) {                   // 侧链闪避：瞬间压低，dur 秒后恢复
    if (!ctx || !musicIn) return;
    const t = ctx.currentTime, g = musicIn.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(MUSIC_VOL * level, t + 0.02);
    g.setTargetAtTime(MUSIC_VOL, t + 0.02 + dur, 0.1);
  }
  function snap() { return { ctx, master, limiter, sfx, musicIn, musicComp, revIn, noiseBuf, meatIn, drumIn, bassIn, gtrL, gtrR, brassIn, padIn, leadIn, leadDelay, track }; }
  function restore(s) { ({ ctx, master, limiter, sfx, musicIn, musicComp, revIn, noiseBuf, meatIn, drumIn, bassIn, gtrL, gtrR, brassIn, padIn, leadIn, leadDelay, track } = s); }

  return {
    init,
    play(name, vol) {
      if (!enabled || !ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      const f = lib[name]; if (!f) return;
      volMul = (vol === undefined ? 1 : vol);
      try { f(ctx.currentTime + 0.004); } catch (e) {} finally { volMul = 1; }
    },
    say,
    /* 压低 BGM（KO / 超必杀特写时用），dur 秒后恢复 */
    duck(level, dur) {
      if (!ctx || !musicIn) return;
      const t = ctx.currentTime, g = musicIn.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(MUSIC_VOL * level, t + 0.06);
      g.setTargetAtTime(MUSIC_VOL, t + 0.06 + (dur || 1), 0.25);
    },
    toggle() {
      enabled = !enabled;
      if (master) master.gain.value = enabled ? MASTER : 0;
      if (!enabled && typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
      return enabled;
    },
    toggleVoice() {
      voiceOn = !voiceOn;
      if (!voiceOn && typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
      return voiceOn;
    },
    get voiceOn() { return voiceOn; },
    bgm, bgmStop,
    /* 检测用：离线渲染一段 BGM 或一串音效，返回峰值 / RMS / 每 10ms 的包络（不影响正在播放的实时音频）
     *   Sfx.renderOffline('bgm', 'fight', 8)      → 8 秒对战曲
     *   Sfx.renderOffline('sfx', [[0.1, 'hitL'], [0.6, 'hitH'], [1.2, 'ko']], 3) */
    async renderOffline(kind, name, seconds) {
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC) return null;
      const saved = snap(), sr = 44100, ac = new OAC(2, Math.floor(sr * seconds), sr);
      build(ac);
      volMul = 1;
      const events = [];
      if (kind === 'bgm') { track = name; nextBar = 0; nextTime = 0.05; scheduleUntil(seconds + 1); }
      else for (const [t, n] of name) { if (lib[n]) lib[n](t); events.push(t); }
      const buf = await ac.startRendering();
      const L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length, hops = Math.ceil(seconds / 0.01), envp = new Array(hops).fill(0);
      let peak = 0, sum = 0;
      for (let i = 0; i < n; i++) {
        const v = Math.max(Math.abs(L[i]), Math.abs(R[i])), h = (i / sr / 0.01) | 0;
        if (v > peak) peak = v; sum += L[i] * L[i];
        if (v > envp[h]) envp[h] = v;
      }
      track = null;
      restore(saved);
      return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / n).toFixed(4), env: envp.map(v => +v.toFixed(3)), events };
    },
  };
})();
