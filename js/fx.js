/* 特效层：粒子、冲击环、残影、精灵图特效、震屏、闪屏 */
const Fx = (() => {
  const parts = [], rings = [], ghosts = [], shakes = [], sprites = [];
  const images = {};                 // 特效贴图：Fx.images[name] = Image
  let flash = 0, flashColor = '#fff';

  function spark(x, y, color, n, speed, size, life) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.9);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, g: 0.25, life: life * (0.6 + Math.random() * 0.7),
                   max: life, color, size: size * (0.5 + Math.random()) });
    }
  }
  function ring(x, y, color, r0, r1, life, width) { rings.push({ x, y, color, r0, r1, life, max: life, width: width || 4 }); }
  function ghost(drawFn, life) { ghosts.push({ draw: drawFn, life, max: life }); }
  function shake(power, frames) { shakes.push({ power, frames, max: frames }); }
  function screenFlash(color, alpha) { flash = alpha; flashColor = color; }

  /* 精灵图特效：贴图 + 位移 / 旋转 / 缩放 / 淡出，可加色混合，可放角色身后 */
  function sprite(name, x, y, o) {
    const s = Object.assign({ name, x, y, vx: 0, vy: 0, g: 0, drag: 1, rot: 0, vr: 0, scale: 1, vs: 0,
                              alpha: 1, life: 30, add: false, back: false, fade: 'out', ax: 0.5, ay: 0.5 }, o || {});
    s.max = s.life;
    sprites.push(s);
    return s;
  }
  function drawOne(ctx, s, a) {
    const img = images[s.name]; if (!img) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, a));
    if (s.add) ctx.globalCompositeOperation = 'lighter';
    ctx.translate(s.x, s.y);
    if (s.rot) ctx.rotate(s.rot);
    ctx.scale(s.scale * (s.flipX ? -1 : 1) * (s.sx || 1), s.scale * (s.sy || 1));
    ctx.drawImage(img, -img.width * s.ax, -img.height * s.ay);
    ctx.restore();
  }
  function drawSprites(ctx, back) {
    for (const s of sprites) {
      if (!!s.back !== back) continue;
      const t = 1 - s.life / s.max;
      let a = s.alpha;
      if (s.fade === 'out') a *= 1 - t * t;
      else if (s.fade === 'in') a *= Math.min(1, t * 5);
      else if (s.fade === 'both') a *= Math.min(1, t * 6) * (1 - t);      drawOne(ctx, s, a);
    }
  }
  /* 单次绘制贴图（弹幕等），flipX 时先镜像再旋转，贴图原生朝左 */
  function drawImg(ctx, name, x, y, o) {
    const img = images[name]; if (!img) return;
    const q = Object.assign({ rot: 0, scale: 1, alpha: 1, add: false, flipX: false, ax: 0.5, ay: 0.5 }, o || {});
    ctx.save();
    ctx.globalAlpha = q.alpha;
    if (q.add) ctx.globalCompositeOperation = 'lighter';
    ctx.translate(x, y);
    if (q.rot) ctx.rotate(q.rot);
    ctx.scale(q.flipX ? -q.scale : q.scale, q.scale);
    ctx.drawImage(img, -img.width * q.ax, -img.height * q.ay);
    ctx.restore();
  }

  function update() {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx; p.y += p.vy; p.vy += p.g; p.vx *= 0.96; p.life--;
      if (p.life <= 0) parts.splice(i, 1);
    }
    for (let i = sprites.length - 1; i >= 0; i--) {
      const s = sprites[i];
      s.x += s.vx; s.y += s.vy; s.vy += s.g; s.vx *= s.drag; s.rot += s.vr;
      if (s.vs) { s.scale += s.vs; if (s.sMax !== undefined && s.scale >= s.sMax) { s.scale = s.sMax; s.vs = 0; } }
      if (--s.life <= 0) sprites.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) { if (--rings[i].life <= 0) rings.splice(i, 1); }
    for (let i = ghosts.length - 1; i >= 0; i--) { if (--ghosts[i].life <= 0) ghosts.splice(i, 1); }
    for (let i = shakes.length - 1; i >= 0; i--) { if (--shakes[i].frames <= 0) shakes.splice(i, 1); }
    if (flash > 0) flash = Math.max(0, flash - 0.06);
  }

  function offset() {
    let ox = 0, oy = 0;
    for (const s of shakes) { const k = s.power * (s.frames / s.max); ox += (Math.random() * 2 - 1) * k; oy += (Math.random() * 2 - 1) * k; }
    return { ox, oy };
  }

  function drawGhosts(ctx) { for (const g of ghosts) { ctx.save(); ctx.globalAlpha = 0.34 * (g.life / g.max); g.draw(ctx); ctx.restore(); } }

  function draw(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of rings) {
      const t = 1 - r.life / r.max, rad = r.r0 + (r.r1 - r.r0) * t;
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = r.color; ctx.lineWidth = r.width * (1 - t * 0.6);
      ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of parts) {
      const a = Math.max(0, p.life / p.max);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + a * 0.6), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawFlash(ctx) {
    if (flash <= 0) return;
    ctx.save(); ctx.globalAlpha = flash; ctx.fillStyle = flashColor; ctx.fillRect(0, 0, W, H); ctx.restore();
  }

  function clear() { parts.length = rings.length = ghosts.length = shakes.length = sprites.length = 0; flash = 0; }

  /* 命中火花 */
  function hitSpark(x, y, color, heavy) {
    spark(x, y, color, heavy ? 22 : 12, heavy ? 11 : 7, heavy ? 5 : 3.5, heavy ? 22 : 14);
    spark(x, y, '#ffffff', heavy ? 8 : 5, heavy ? 9 : 6, 2.5, 10);
    ring(x, y, color, 6, heavy ? 92 : 54, heavy ? 16 : 11, heavy ? 6 : 4);
    ring(x, y, '#ffffff', 4, heavy ? 60 : 34, 9, 3);
    shake(heavy ? 11 : 5, heavy ? 14 : 8);
  }
  function dust(x, y, dir) {
    for (let i = 0; i < 7; i++) {
      parts.push({ x: x + (Math.random() * 30 - 15), y: y - 2, vx: dir * (1 + Math.random() * 2.5), vy: -Math.random() * 2.2,
                   g: 0.05, life: 16 + Math.random() * 10, max: 26, color: 'rgba(210,210,220,0.55)', size: 5 + Math.random() * 6 });
    }
  }
  return { spark, ring, ghost, shake, screenFlash, update, draw, drawGhosts, drawSprites, drawImg, sprite, images,
           drawFlash, offset, hitSpark, dust, clear };
})();
