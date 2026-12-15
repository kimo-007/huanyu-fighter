/* 视觉设计系统「墨焰 Ink & Ember」（全程序化绘制，无素材拼接）
 *
 * 顶级格斗游戏的 UI 观感来自三件事，这里逐条落地：
 *  ① 大而斜的"重型字"：辉光 → 立体挤出 → 粗描边 → 炽金渐变 → 高光带，多层叠出来（text）；
 *  ② 有厚度、有倒角的金属框：上亮下暗的倒角、斜切、流光、前沿辉光（plate / bar），而不是扁平色块；
 *  ③ 手作肌理：笔刷墨带、径向速度线、飞散横线、胶片颗粒，压掉"塑料感"。
 * 本文件只提供图元与字体，界面布局在 game.js 里组合。 */
const UI = (() => {
  const T = {
    ink: '#07090f', panel: '#0d1119',
    steelHi: 'rgba(255,255,255,0.46)', steelLo: 'rgba(0,0,0,0.62)',
    ember: ['#fffdf4', '#fff0a6', '#ffc22e', '#ff7312', '#c9180a'],      // 炽金（白热 → 金 → 橙 → 赤红）
    emberDim: ['#f6e9b4', '#e8b548', '#c6761a', '#6d260b'],
    gold: ['#fffbe0', '#ffe27a', '#f0b03a', '#9c6410'],
    hp: ['#fffbe0', '#ffe55a', '#ffb016', '#e8470c'],
    hpLow: ['#fff0e0', '#ff8a5c', '#e3201a', '#6e0505'],
    ghost: ['#ffffff', '#ffd2c4', '#c8241a'],
    text: '#f4f6fb', muted: '#a3adc2',
    p1: '#46d4ff', p2: '#ff4b2b',
  };
  /* 字体：Anton 数字与英文大字 / 毛笔（马善政）中文大字 / 黄油体中文标签 / Noto 正文 */
  const F = {
    anton: sz => `${sz}px 'GameAnton','GameNoto',sans-serif`,
    brush: sz => `${sz}px 'GameBrush','GameHY','GameNoto',sans-serif`,
    hy: sz => `${sz}px 'GameHY','GameNoto',sans-serif`,
    sans: (sz, w = 500) => `${w} ${sz}px 'GameNoto',"Microsoft YaHei",sans-serif`,
  };
  const ROMAN = { rin: 'RIN', retsu: 'RETSU', ran: 'RAN', go: 'GO', oboro: 'OBORO', kaze: 'KAZE', ou: 'OU', mi: 'MI' };

  /* ---------- 小工具 ---------- */
  function rng(seed) {                   // 可复现的随机数（肌理每帧都要画，不能用 Math.random）
    let s = seed | 0;
    return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function shade(hex, f) {               // f<0 压暗，f>0 提亮
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255;
    const m = v => f < 0 ? Math.round(v * (1 + f)) : Math.round(v + (255 - v) * f);
    return `rgb(${m(r)},${m(g)},${m(b)})`;
  }
  const stops = hex => [shade(hex, 0.75), shade(hex, 0.2), hex, shade(hex, -0.5)];
  const vgrad = (ctx, y0, y1, st) => { const g = ctx.createLinearGradient(0, y0, 0, y1); st.forEach((c, i) => g.addColorStop(i / (st.length - 1), c)); return g; };
  /* 平行四边形路径：顶边比底边右移 s（"/" 形斜切） */
  function slantPath(ctx, x, y, w, h, s) {
    ctx.beginPath();
    ctx.moveTo(x + s, y); ctx.lineTo(x + w + s, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h);
    ctx.closePath();
  }
  function poly(ctx, pts) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); }

  /* ---------- 重型字 ---------- */
  /* o: font / align / skew(-0.14 为前倾) / stops | flat / depth + depthColor / ow + oc / glow + glowBlur / shine / chroma / alpha / scale / rot */
  function text(ctx, s, x, y, o) {
    o = o || {};
    const size = o.size || parseInt(o.font, 10) || 80;
    ctx.save();
    ctx.translate(x, y);
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    if (o.rot) ctx.rotate(o.rot);
    if (o.scale !== undefined) ctx.scale(o.scale, o.scale);
    if (o.skew) ctx.transform(1, 0, o.skew, 1, 0, 0);
    ctx.font = o.font || F.anton(size);
    ctx.textAlign = o.align || 'center'; ctx.textBaseline = o.baseline || 'middle';
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.miterLimit = 2;
    const h = size * (o.gH || 0.56);
    if (o.chroma) {                      // 色散错位（K.O. 用）
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= 0.7;
      ctx.fillStyle = '#ff2030'; ctx.fillText(s, -o.chroma, 0);
      ctx.fillStyle = '#20d8ff'; ctx.fillText(s, o.chroma, 0);
      ctx.restore();
    }
    if (o.depth) {                       // 立体挤出
      ctx.fillStyle = o.depthColor || '#2a0603';
      for (let d = o.depth; d > 0; d -= 1.5) ctx.fillText(s, d * 0.36, d);
    }
    if (o.ow !== 0) {                    // 描边（带辉光）
      if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowBlur || 24; }
      ctx.lineWidth = o.ow || Math.max(3, size * 0.09); ctx.strokeStyle = o.oc || '#0b0504';
      ctx.strokeText(s, 0, 0);
      ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
    }
    if (o.flat) ctx.fillStyle = o.flat;
    else ctx.fillStyle = vgrad(ctx, -h, h, o.stops || T.ember);
    ctx.fillText(s, 0, 0);
    if (o.shine && !o.flat) {            // 上半截高光带（经典游戏 Logo 的"亮面"）
      const sg = ctx.createLinearGradient(0, -h, 0, h);
      sg.addColorStop(0, 'rgba(255,255,255,0.62)'); sg.addColorStop(0.36, 'rgba(255,255,255,0.2)');
      sg.addColorStop(0.42, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg; ctx.fillText(s, 0, 0);
    }
    ctx.restore();
  }
  /* 标签字：描边 + 填充 */
  function label(ctx, s, x, y, o) {
    ctx.save();
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    ctx.translate(x, y);
    if (o.skew) ctx.transform(1, 0, o.skew, 1, 0, 0);
    ctx.font = o.font; ctx.textAlign = o.align || 'left'; ctx.textBaseline = o.baseline || 'middle';
    ctx.lineJoin = 'round';
    if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowBlur || 10; }
    if (o.ow) { ctx.lineWidth = o.ow; ctx.strokeStyle = o.oc || '#05070b'; ctx.strokeText(s, 0, 0); ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)'; }
    ctx.fillStyle = o.fill || T.text; ctx.fillText(s, 0, 0);
    ctx.restore();
  }

  /* ---------- 面板 / 血条 ---------- */
  /* 斜切面板：投影 + 深色底 + 上亮下暗的金属倒角；o: slant / fill / accent(色条) / shadow / alpha */
  function plate(ctx, x, y, w, h, o) {
    o = o || {};
    const s = o.slant === undefined ? h * 0.45 : o.slant;
    ctx.save();
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    if (o.shadow !== false) { ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4; }
    slantPath(ctx, x, y, w, h, s); ctx.fillStyle = o.fill || T.panel; ctx.fill();
    ctx.restore();
    ctx.save();
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    if (o.edge !== false) {
      slantPath(ctx, x, y, w, h, s); ctx.clip();
      ctx.lineWidth = 3.5; ctx.strokeStyle = vgrad(ctx, y, y + h, [T.steelHi, 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.12)', T.steelLo]); ctx.stroke();
    }
    if (o.accent) {                      // 侧边发光色条
      const R = o.accentSide === 'right';
      ctx.save(); ctx.shadowColor = o.accent; ctx.shadowBlur = 10;
      poly(ctx, R ? [[x + w + s - 2, y + 3], [x + w + s - 7, y + 3], [x + w - 7, y + h - 3], [x + w - 2, y + h - 3]]
                  : [[x + s + 2, y + 3], [x + s + 7, y + 3], [x + 7, y + h - 3], [x + 2, y + h - 3]]);
      ctx.fillStyle = o.accent; ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }
  /* 能量条：金属框 + 斜切内腔 + 残影 + 体积渐变 + 流光 + 刻度 + 前沿辉光
   * o: dir(1 从左往右 / -1 从右往左) / ghost / stops / ghostStops / flash(0~1) / sheen(0~1) / segs / full / slant / tip */
  function bar(ctx, x, y, w, h, ratio, o) {
    o = o || {};
    ratio = Math.max(0, Math.min(1, ratio));
    const s = o.slant === undefined ? h * 0.6 : o.slant;
    plate(ctx, x, y, w, h, { slant: s, fill: o.frame || T.panel, shadow: o.shadow });
    const t = 4, ix = x + t, iy = y + t, iw = w - t * 2, ih = h - t * 2, is = s - t;
    const fromLeft = (o.dir || 1) > 0;
    ctx.save();
    slantPath(ctx, ix, iy, iw, ih, is); ctx.clip();
    ctx.fillStyle = '#04060a'; ctx.fillRect(ix - s - 2, iy - 2, iw + s * 2 + 4, ih + 4);
    // x0..x1 为底边坐标区间，映射到 dir
    const span = (a, b) => fromLeft ? [ix + iw * a, ix + iw * b] : [ix + iw * (1 - b), ix + iw * (1 - a)];
    const fillPoly = (a, b, style) => {
      const [x0, x1] = span(a, b); if (x1 <= x0) return;
      poly(ctx, [[x0 + is, iy - 1], [x1 + is, iy - 1], [x1, iy + ih + 1], [x0, iy + ih + 1]]);
      ctx.fillStyle = style; ctx.fill();
    };
    const g = o.ghost === undefined ? ratio : Math.max(o.ghost, ratio);
    if (g > ratio) fillPoly(ratio, g, vgrad(ctx, iy, iy + ih, o.ghostStops || T.ghost));
    if (ratio > 0) {
      fillPoly(0, ratio, vgrad(ctx, iy, iy + ih, o.stops || T.hp));
      fillPoly(0, ratio, vgrad(ctx, iy, iy + ih, ['rgba(255,255,255,0.5)', 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.45)']));
      if (o.sheen !== undefined) {       // 横向流光
        const sp = iw + 280, px = ((o.sheen * sp) % sp) - 140, sg = ctx.createLinearGradient(ix + px, 0, ix + px + 240, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.26)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg; ctx.fillRect(ix - s, iy, iw + s * 2, ih);
      }
      if (o.segs) {
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        for (let i = 1; i < o.segs; i++) { const bx = ix + iw * i / o.segs; poly(ctx, [[bx + is + 2, iy], [bx + is, iy], [bx, iy + ih], [bx + 2, iy + ih]]); ctx.fill(); }
      }
    }
    if (o.full) {                        // 满槽：白热脉冲
      const k = 0.5 + 0.5 * Math.sin((o.tick || 0) / 5);
      ctx.fillStyle = `rgba(255,255,255,${(0.1 + 0.32 * k).toFixed(3)})`; ctx.fillRect(ix - s, iy, iw + s * 2, ih);
    }
    if (o.flash) { ctx.fillStyle = `rgba(255,255,255,${Math.min(1, o.flash)})`; ctx.fillRect(ix - s, iy, iw + s * 2, ih); }
    ctx.restore();
    if (ratio > 0.004 && ratio < 0.996 && o.tip !== false) {   // 前沿亮边
      const ex = fromLeft ? ix + iw * ratio : ix + iw * (1 - ratio);
      ctx.save(); slantPath(ctx, ix, iy, iw, ih, is); ctx.clip();
      ctx.shadowColor = o.tipColor || '#ffffff'; ctx.shadowBlur = 9; ctx.fillStyle = 'rgba(255,255,255,0.95)';
      poly(ctx, [[ex + is, iy], [ex + is + 3, iy], [ex + 3, iy + ih], [ex, iy + ih]]); ctx.fill();
      ctx.restore();
    }
  }

  /* 头像：角色色外框 + 斜切裁剪 + 压暗渐变 + 受击闪白 */
  function portrait(ctx, img, x, y, w, h, s, color, flash) {
    s = s || h * 0.26;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5;
    slantPath(ctx, x, y, w, h, s); ctx.fillStyle = color; ctx.fill(); ctx.restore();
    slantPath(ctx, x, y, w, h, s); ctx.lineWidth = 3; ctx.strokeStyle = '#05070b'; ctx.stroke();
    ctx.save(); slantPath(ctx, x, y, w, h, s); ctx.clip();
    ctx.lineWidth = 6; ctx.strokeStyle = vgrad(ctx, y, y + h, [T.steelHi, 'rgba(255,255,255,0)', T.steelLo]); ctx.stroke();
    const t = 5;
    if (img) ctx.drawImage(img, 225, 60, 450, 450, x + t, y + t, w - t * 2, h - t * 2);
    else { ctx.fillStyle = T.panel; ctx.fillRect(x, y, w, h); }
    ctx.fillStyle = vgrad(ctx, y, y + h, ['rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.5)']); ctx.fillRect(x - s, y, w + s * 2, h);
    if (flash) { ctx.fillStyle = `rgba(255,255,255,${flash})`; ctx.fillRect(x - s, y, w + s * 2, h); }
    ctx.restore();
  }

  /* ---------- 肌理 ---------- */
  let brushCv = null, grainCv = null, grainPat = null;
  function brushSprite() {               // 预渲染一张"毛笔扫过"的墨带（飞白 + 溅墨）
    if (brushCv || typeof document === 'undefined') return brushCv;
    const cv = document.createElement('canvas'); cv.width = 720; cv.height = 220;
    const g = cv.getContext('2d'), r = rng(7);
    g.fillStyle = '#000'; g.beginPath(); g.moveTo(6, 124);
    const N = 40;
    for (let i = 0; i <= N; i++) { const k = Math.sin(Math.PI * i / N); g.lineTo(6 + i / N * 708, 112 - 60 * k + (r() - 0.5) * 12); }
    for (let i = N; i >= 0; i--) { const k = Math.sin(Math.PI * i / N); g.lineTo(6 + i / N * 708, 112 + 60 * k + (r() - 0.5) * 12); }
    g.closePath(); g.fill();
    for (let i = 0; i < 150; i++) {
      const yy = 112 + (r() - 0.5) * 150, x0 = 10 + r() * 320, len = 80 + r() * 330;
      g.strokeStyle = `rgba(0,0,0,${(0.15 + r() * 0.5).toFixed(3)})`; g.lineWidth = 0.6 + r() * 1.8;
      g.beginPath(); g.moveTo(x0, yy); g.lineTo(x0 + len, yy + (r() - 0.5) * 6); g.stroke();
    }
    for (let i = 0; i < 28; i++) { g.beginPath(); g.arc(r() * 720, 112 + (r() - 0.5) * 190, 0.6 + r() * 2.4, 0, 7); g.fill(); }
    brushCv = cv; return cv;
  }
  /* 笔刷墨带：横贯屏幕的一条"墨"，上下压两条炽金细线 */
  function brushBand(ctx, cx, cy, w, h, alpha, scale) {
    const sp = brushSprite(); if (!sp) return;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.drawImage(sp, cx - w / 2, cy - h / 2, w, h); ctx.restore();
    const k = Math.min(1, alpha * 1.4);
    ctx.save(); ctx.globalAlpha = k; ctx.shadowColor = 'rgba(255,150,40,0.9)'; ctx.shadowBlur = 14 * (scale || 1);
    ctx.fillStyle = '#ffd35a';
    ctx.fillRect(cx - w * 0.36, cy - h * 0.21, w * 0.72, 2.5); ctx.fillRect(cx - w * 0.36, cy + h * 0.21, w * 0.72, 2.5);
    ctx.restore();
  }
  /* 径向速度线（FIGHT! / K.O. 爆发） */
  function speedLines(ctx, cx, cy, o) {
    o = o || {};
    const n = o.n || 40, r = rng(11);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = o.color || '#ffb347'; ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, off = r(), sp = 0.7 + r() * 1.6, size = r();
      const k = (((o.frame || 0) * sp * 0.03 + off) % 1);
      const rr = (o.r0 || 220) + ((o.r1 || 640) - (o.r0 || 220)) * k, len = 20 + 170 * k * (0.5 + size);
      ctx.globalAlpha = (o.alpha === undefined ? 0.6 : o.alpha) * Math.sin(Math.PI * k);
      ctx.lineWidth = 1 + 2.6 * k * (0.5 + size * 0.5);
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6); ctx.lineTo(cx + Math.cos(a) * (rr + len), cy + Math.sin(a) * (rr + len) * 0.6); ctx.stroke();
    }
    ctx.restore();
  }
  /* 横向飞线：从中心向两侧掠过（大字提示的两侧） */
  function streaks(ctx, cx, cy, halfH, frame, alpha) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const dir = i % 2 ? 1 : -1, r = rng(100 + i), yy = cy + (r() - 0.5) * 2 * halfH;
      const sp = 9 + r() * 17, k = ((frame * sp + r() * 900) % 620) / 620, len = 30 + 150 * k;
      ctx.globalAlpha = alpha * Math.sin(Math.PI * k) * 0.6; ctx.lineWidth = 1 + r() * 1.4; ctx.strokeStyle = '#fff3cf';
      const x0 = cx + dir * (150 + k * 470);
      ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 + dir * len, yy); ctx.stroke();
    }
    ctx.restore();
  }
  /* 胶片颗粒（很淡，去掉大面积纯色的"塑料感"） */
  function grain(ctx, w, h, alpha) {
    if (typeof document === 'undefined') return;
    if (!grainCv) {
      grainCv = document.createElement('canvas'); grainCv.width = grainCv.height = 128;
      const g = grainCv.getContext('2d'), im = g.createImageData(128, 128);
      for (let i = 0; i < im.data.length; i += 4) { const v = 96 + Math.random() * 150 | 0; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
      g.putImageData(im, 0, 0);
    }
    if (!grainPat) grainPat = ctx.createPattern(grainCv, 'repeat');
    ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = grainPat; ctx.fillRect(0, 0, w, h); ctx.restore();
  }

  /* ---------- 主题图形 ---------- */
  /* 羽印：细长羽片 + 羽轴 + 羽枝（呼应"幻羽"，用作回合胜场标记） */
  function feather(ctx, x, y, len, rot, fill, alpha, glow, vein) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    const L = len, vc = vein || 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(0, -L * 0.5);                                                     // 尖
    ctx.bezierCurveTo(L * 0.30, -L * 0.36, L * 0.34, L * 0.10, L * 0.06, L * 0.48);   // 右缘
    ctx.bezierCurveTo(L * 0.02, L * 0.52, -L * 0.02, L * 0.52, -L * 0.04, L * 0.48);  // 根
    ctx.bezierCurveTo(-L * 0.20, L * 0.08, -L * 0.17, -L * 0.34, 0, -L * 0.5);        // 左缘
    ctx.closePath();
    if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 16; }
    ctx.fillStyle = fill; ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.lineWidth = 1.6; ctx.strokeStyle = vc; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -L * 0.42); ctx.quadraticCurveTo(L * 0.02, 0, L * 0.05, L * 0.64); ctx.stroke();   // 羽轴
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {                                               // 羽枝
      const t = i / 5, yy = -L * 0.5 + L * t * 0.9;
      ctx.beginPath(); ctx.moveTo(L * 0.01, yy); ctx.lineTo(L * 0.25 * Math.sin(Math.PI * t), yy + L * 0.07); ctx.stroke();
    }
    ctx.restore();
  }
  function featherWin(ctx, x, y, on, tick) {
    if (on) {
      const k = 0.5 + 0.5 * Math.sin(tick / 7);
      feather(ctx, x, y, 42, 0.5, vgrad(ctx, y - 21, y + 21, T.gold), 1, `rgba(255,200,70,${(0.55 + 0.45 * k).toFixed(3)})`);
    } else feather(ctx, x, y, 35, 0.5, 'rgba(8,11,18,0.86)', 1, null, 'rgba(255,255,255,0.5)');
  }
  /* 计时器：斜切底板 + 重型数字 */
  function timer(ctx, cx, y, h, value, tick, low) {
    const w = 84;
    plate(ctx, cx - w / 2, y, w, h, { slant: h * 0.2 });
    ctx.save(); ctx.translate(cx, y + h / 2 + 3);
    const pulse = low ? 1 + 0.1 * Math.max(0, Math.sin(tick * 0.105)) : 1;
    ctx.scale(pulse, pulse);
    text(ctx, String(value), 0, 0, { font: F.anton(54), skew: -0.1, stops: low ? T.hpLow : ['#ffffff', '#f4f7fc', '#c9d3e3', '#8d99ad'], depth: 4, depthColor: '#1a2030', oc: '#04060a', ow: 7 });
    ctx.restore();
    // 底部炽金细线
    ctx.save(); ctx.shadowColor = 'rgba(255,170,50,0.9)'; ctx.shadowBlur = 8; ctx.fillStyle = low ? '#ff5a2a' : '#ffcf5a';
    poly(ctx, [[cx - 26, y + h - 6], [cx + 26, y + h - 6], [cx + 22, y + h - 3.5], [cx - 30, y + h - 3.5]]); ctx.fill(); ctx.restore();
  }
  /* 名牌：角色名（毛笔）+ 称号（黄油体）+ 罗马字 */
  function nameplate(ctx, x, y, w, h, d, cfg, id) {
    const left = d > 0, s = 18;
    plate(ctx, x, y, w, h, { slant: s, fill: 'rgba(8,11,18,0.84)', accent: cfg.color, accentSide: left ? 'left' : 'right', shadow: false });
    const nx = left ? x + s + 16 : x + w + s - 16;
    const al = left ? 'left' : 'right';
    text(ctx, cfg.name, nx, y + h / 2 + 3, { font: F.brush(42), flat: '#ffffff', oc: '#04060a', ow: 7, depth: 3, depthColor: '#121722', glow: cfg.color, glowBlur: 10, align: al });
    ctx.font = F.brush(42); const nw = ctx.measureText(cfg.name).width;
    const tx = nx + (nw + 16) * d;
    label(ctx, cfg.title, tx, y + h / 2 - 9, { font: F.hy(20), fill: cfg.color, align: al, oc: '#04060a', ow: 4, skew: -0.1 });
    label(ctx, ROMAN[id] || id.toUpperCase(), tx, y + h / 2 + 12, { font: F.anton(16), fill: 'rgba(255,255,255,0.62)', align: al, oc: '#04060a', ow: 3, skew: -0.12 });
  }

  return { T, F, ROMAN, shade, stops, slantPath, poly, text, label, plate, bar, portrait, brushBand, speedLines, streaks, grain, feather, featherWin, timer, nameplate, rng };
})();
