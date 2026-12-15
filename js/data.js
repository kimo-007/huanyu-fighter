/* 全局数据：角色表、场景表、动作帧表 */
const W = 1280, H = 720, GROUND = 612, WORLD_W = 1760;
const DISPLAY_H = 262;      // 角色在画面上的标准身高（像素）
const GRAVITY = 0.92, JUMP_V = -19.5, WALK_F = 4.4, WALK_B = 3.4;

/* 特效贴图（透明底 webp，与角色同为厚涂画风） */
const FX_ASSETS = {
  /* 冰（凛） */
  ice_sword: 'assets/fx/ice_sword.webp',   // 冰剑（原生剑尖朝左）
  ice_burst: 'assets/fx/ice_burst.webp',   // 冰晶爆裂
  ice_slash: 'assets/fx/ice_slash.webp',   // 冰刃弧光
  ice_pillar: 'assets/fx/ice_pillar.webp', // 冰柱（底部落地）
  ice_giant: 'assets/fx/ice_giant.webp',   // 冰晶巨剑（剑尖朝下）
  ice_aura: 'assets/fx/ice_aura.webp',     // 寒气光环
  /* 火（烈） */
  fire_wave: 'assets/fx/fire_wave.webp',   // 烈焰波动（原生朝左）
  fire_burst: 'assets/fx/fire_burst.webp', // 火焰爆裂
  fire_meteor: 'assets/fx/fire_meteor.webp', // 陨石火球（自上而下）
  fire_pillar: 'assets/fx/fire_pillar.webp', // 火柱（底部落地）
  fire_aura: 'assets/fx/fire_aura.webp',   // 烈焰光环
  /* 雷（岚） */
  thunder_spear: 'assets/fx/thunder_spear.webp', // 雷光长枪（枪尖朝左）
  thunder_burst: 'assets/fx/thunder_burst.webp', // 雷电爆裂
  thunder_bolt: 'assets/fx/thunder_bolt.webp',   // 落雷光柱
  thunder_aura: 'assets/fx/thunder_aura.webp',   // 雷电光环
  /* 岩（刚） */
  rock_wave: 'assets/fx/rock_wave.webp?v=36',   // 碎石冲击波（原生朝左，向右发射由引擎镜像）
  rock_fist: 'assets/fx/rock_fist.webp',   // 岩石巨拳
  rock_pillar: 'assets/fx/rock_pillar.webp', // 岩柱（底部落地）
  rock_burst: 'assets/fx/rock_burst.webp', // 岩石爆裂
  rock_aura: 'assets/fx/rock_aura.webp',   // 岩尘光环
  /* 影（胧） */
  shadow_slash: 'assets/fx/shadow_slash.webp', // 影刃弧光
  shadow_smoke: 'assets/fx/shadow_smoke.webp', // 影雾
  shadow_burst: 'assets/fx/shadow_burst.webp', // 暗影爆裂
  shadow_aura: 'assets/fx/shadow_aura.webp',   // 暗影光环
  /* 风（风） */
  wind_blade: 'assets/fx/wind_blade.webp',   // 风刃弧光
  wind_tornado: 'assets/fx/wind_tornado.webp', // 龙卷风柱（底部落地）
  wind_burst: 'assets/fx/wind_burst.webp',   // 气流爆裂
  wind_aura: 'assets/fx/wind_aura.webp',     // 旋风光环
  /* 光（皇） */
  light_orb: 'assets/fx/light_orb.webp',     // 金色光球
  light_spear: 'assets/fx/light_spear.webp', // 光之枪（枪尖朝下）
  light_beam: 'assets/fx/light_beam.webp',   // 金色光束（原生自左向右延伸）
  light_burst: 'assets/fx/light_burst.webp', // 金色光爆
  light_aura: 'assets/fx/light_aura.webp',   // 金色光环
  /* 粉紫电 / 花瓣（魅） */
  petal_storm: 'assets/fx/petal_storm.webp', // 花瓣风暴
  pink_bolt: 'assets/fx/pink_bolt.webp',     // 粉紫闪电
  rose_burst: 'assets/fx/rose_burst.webp',   // 玫瑰爆裂
  mi_aura: 'assets/fx/mi_aura.webp',         // 粉紫光环
  /* 超必杀特写 */
  cutin_rin: 'assets/fx/cutin_rin.webp',
  cutin_retsu: 'assets/fx/cutin_retsu.webp',
  cutin_ran: 'assets/fx/cutin_ran.webp',
  cutin_go: 'assets/fx/cutin_go.webp',
  cutin_oboro: 'assets/fx/cutin_oboro.webp',
  cutin_kaze: 'assets/fx/cutin_kaze.webp',
  cutin_ou: 'assets/fx/cutin_ou.webp',
  cutin_mi: 'assets/fx/cutin_mi.webp',
};

const ROSTER = [
  { id: 'rin',   name: '凛', title: '冰羽', color: '#8fd3ff', glow: '#d6f1ff',
    hp: 100, speed: 1.08, jump: 1.0, weight: 1.0,
    sp: { name: '冰羽刃', type: 'fan', dmg: 7, n: 3, speed: 15, color: '#9fdcff', size: 26,
          img: 'ice_sword', burst: 'ice_burst', w: 200, h: 68, gainMul: 0.5, groupClash: true, projGainCap: 13, clashIgnoreY: true },  // 3发：单发减半、整套命中总回能封顶13；对波忽略高度差（皇/烈/刚等任何敌方弹幕水平重叠即对炸，不影响命中角色）；任一发被抵消则整组（含尚未发射的延迟发）连锁消散
    super: {
      name: '霜天乱舞', cutin: 'cutin_rin',
      steps: [
        { k: 'cutin', dur: 46, frame: 'special_charge', aura: 'ice_aura' },
        { k: 'dash', dur: 10, frame: 'special_release', stop: 100,
          hit: { dmg: 5, slash: 'ice_slash', burst: 'ice_burst', freeze: 6, shake: 12 }, launch: -260 },
        { k: 'volley', dur: 64, frame: ['special_release', 'special_charge'], every: 5, n: 5, gap: 10, back: 13, backDur: 14, hover: -260,
          img: 'ice_sword', burst: 'ice_burst', w: 190, h: 64, speed: 30, dmg: 3, slash: 'ice_slash' },
        { k: 'leap', dur: 22, frame: 'jump_up', dx: 300, dy: -230, aura: 'ice_aura',
          spawn: { t: 5, id: 'giant', sprite: 'ice_giant', at: 'opp', y: -700, scale: 0.2, vs: 0.05, sMax: 1, glow: 'ice_aura', glowY: -430 } },
        { k: 'slam', dur: 18, frame: 'kick_hit', ref: 'giant', vy: 46, toY: -384, settle: 1,
          hit: { dmg: 8, burst: 'ice_burst', freeze: 9, shake: 24, flash: 0.45 } },
        { k: 'erupt', dur: 56, frame: 'special_release', sprite: 'ice_pillar', sMax: 0.62, hitAt: 9, aura: 'ice_aura',
          hit: { dmg: 10, burst: 'ice_burst', freeze: 12, shake: 28, flash: 0.7, flashColor: '#eaf8ff' } },
        { k: 'recover', dur: 30, frame: 'idle_a' },
      ],
    } },

  { id: 'retsu', name: '烈', title: '赤焰', color: '#ff6a3d', glow: '#ffb37a',
    hp: 105, speed: 1.0, jump: 0.96, weight: 1.05,
    sp: { name: '烈焰波动', type: 'proj', dmg: 13, n: 1, speed: 11, color: '#ff7a2e', size: 44,
          img: 'fire_wave', burst: 'fire_burst', w: 260, h: 130, aura: 'fire_aura', sfx: 'fire' },
    super: {
      name: '炎狱升龙', cutin: 'cutin_retsu',
      steps: [
        { k: 'cutin', dur: 46, frame: 'special_charge', aura: 'fire_aura' },
        { k: 'dash', dur: 10, frame: 'special_release', stop: 100,
          hit: { dmg: 5, burst: 'fire_burst', freeze: 6, shake: 12 }, launch: -250 },
        { k: 'blink', dur: 46, frame: 'sup_1', n: 4, gap: 10, hover: -250, dmg: 3,
          pos: [[-120, -250], [120, -230], [-110, -200], [110, -260]],
          smoke: 'fire_aura', burst: 'fire_burst', freeze: 3, shake: 6, sfx: 'boom' },
        { k: 'leap', dur: 22, frame: 'jump_up', dx: 250, dy: -300, aura: 'fire_aura',
          spawn: { t: 5, id: 'meteor', sprite: 'fire_meteor', at: 'opp', y: -720, scale: 0.2, vs: 0.05, sMax: 0.8, glow: 'fire_aura', glowY: -520 } },
        { k: 'slam', dur: 18, frame: 'sup_2', ref: 'meteor', vy: 46, toY: -330, settle: 0.8,
          hit: { dmg: 8, burst: 'fire_burst', freeze: 9, shake: 24, flash: 0.45, flashColor: '#ffd9a0', sfx: 'boom' } },
        { k: 'erupt', dur: 56, frame: 'special_release', sprite: 'fire_pillar', sMax: 0.66, hitAt: 9, aura: 'fire_aura',
          hit: { dmg: 10, burst: 'fire_burst', freeze: 12, shake: 28, flash: 0.7, flashColor: '#ffe2b0', sfx: 'boom' } },
        { k: 'recover', dur: 30, frame: 'idle_a' },
      ],
    } },

  { id: 'ran',   name: '岚', title: '雷光', color: '#7b8cff', glow: '#c3caff',
    hp: 95, speed: 1.15, jump: 1.05, weight: 0.92,
    sp: { name: '雷光突进', type: 'dash', dmg: 14, n: 1, speed: 17, color: '#8f9dff', size: 40,
          aura: 'thunder_aura', trail: 'thunder_aura', burst: 'thunder_burst', sfx: 'zap' },
    super: {
      name: '雷神疾走', cutin: 'cutin_ran',
      steps: [
        { k: 'cutin', dur: 46, frame: 'special_charge', aura: 'thunder_aura' },
        { k: 'dash', dur: 9, frame: 'sup_1', stop: 110, minV: 12,
          hit: { dmg: 5, slash: 'thunder_spear', slashScale: 0.5, slashMax: 1.0, burst: 'thunder_burst', freeze: 6, shake: 12 }, launch: -200 },
        { k: 'blink', dur: 52, frame: 'sup_1', n: 5, gap: 9, hover: -200, dmg: 3,
          pos: [[-150, -200], [150, -180], [-140, -240], [140, -220], [-160, -160]],
          slash: 'thunder_spear', slashScale: 0.42, spin: false, smoke: 'thunder_aura', burst: 'thunder_burst', freeze: 3, shake: 6, sfx: 'zap' },
        { k: 'leap', dur: 20, frame: 'sup_2', dx: 60, dy: -440, aura: 'thunder_aura',
          spawn: { t: 5, id: 'bolt', sprite: 'thunder_bolt', at: 'opp', y: -760, scale: 0.2, vs: 0.05, sMax: 0.75, glow: 'thunder_aura', glowY: -560 } },
        { k: 'slam', dur: 16, frame: 'sup_2', ref: 'bolt', vy: 60, toY: -360, settle: 0.75,
          hit: { dmg: 8, burst: 'thunder_burst', freeze: 9, shake: 24, flash: 0.45, flashColor: '#dfe4ff', sfx: 'zap' } },
        { k: 'erupt', dur: 54, frame: 'special_release', sprite: 'thunder_bolt', sMax: 0.72, hitAt: 8, aura: 'thunder_aura',
          hit: { dmg: 10, burst: 'thunder_burst', freeze: 12, shake: 28, flash: 0.7, flashColor: '#e8ecff', sfx: 'zap' } },
        { k: 'recover', dur: 30, frame: 'idle_a' },
      ],
    } },

  { id: 'go',    name: '刚', title: '铁岩', color: '#d9a85b', glow: '#f0d49b',
    hp: 125, speed: 0.86, jump: 0.88, weight: 1.25,
    sp: { name: '震地重拳', type: 'wave', dmg: 16, n: 1, speed: 9, color: '#e0b060', size: 46,
          img: 'rock_wave', burst: 'rock_burst', w: 300, h: 150, y: -52, aura: 'rock_aura', sfx: 'rumble',
          clashIgnoreY: true },  // 对波忽略高度差：水平重叠即与敌方弹幕对炸，保证不遗漏高空扇形冰刃（仅弹幕互撞，不影响打人）
    super: {
      name: '崩山', cutin: 'cutin_go',
      steps: [
        { k: 'cutin', dur: 46, frame: 'special_charge', aura: 'rock_aura' },
        { k: 'dash', dur: 11, frame: 'punch_hit', stop: 110, minV: 8,
          hit: { dmg: 6, burst: 'rock_burst', freeze: 8, shake: 16, sfx: 'rumble' }, launch: -200 },
        { k: 'rain', dur: 44, frame: 'sup_1', n: 3, gap: 12, hover: -200, spread: 60,
          img: 'rock_fist', burst: 'rock_burst', w: 170, h: 170, speed: 26, dmg: 3, upright: true, sfx: 'rumble' },
        { k: 'leap', dur: 24, frame: 'sup_1', dx: 230, dy: -300, aura: 'rock_aura',
          spawn: { t: 6, id: 'fist', sprite: 'rock_fist', at: 'opp', y: -700, scale: 0.2, vs: 0.05, sMax: 0.9, glow: 'rock_aura', glowY: -520 } },
        { k: 'slam', dur: 18, frame: 'sup_1', ref: 'fist', vy: 46, toY: -300, settle: 0.9,
          hit: { dmg: 9, burst: 'rock_burst', freeze: 10, shake: 26, flash: 0.45, flashColor: '#f5e2b8', sfx: 'rumble' } },
        { k: 'erupt', dur: 58, frame: 'sup_2', sprite: 'rock_pillar', sMax: 0.7, hitAt: 9, aura: 'rock_aura',
          hit: { dmg: 11, burst: 'rock_burst', freeze: 13, shake: 30, flash: 0.7, flashColor: '#f7e6c0', sfx: 'rumble' } },
        { k: 'recover', dur: 32, frame: 'idle_a' },
      ],
    } },

  { id: 'oboro', name: '胧', title: '影月', color: '#a05cff', glow: '#d3b0ff',
    hp: 92, speed: 1.2, jump: 1.1, weight: 0.88,
    sp: { name: '影袭', type: 'blink', dmg: 12, n: 1, speed: 0, color: '#b070ff', size: 40,
          aura: 'shadow_aura', smoke: 'shadow_smoke', slash: 'shadow_slash', burst: 'shadow_burst', sfx: 'zap' },
    super: {
      name: '影月乱舞', cutin: 'cutin_oboro',
      steps: [
        { k: 'cutin', dur: 44, frame: 'special_charge', aura: 'shadow_aura' },
        { k: 'blink', dur: 66, frame: 'sup_1', n: 6, gap: 10, hover: -150, dmg: 3,
          pos: [[-130, 0], [130, -150], [-120, -150], [120, 0], [-140, -80], [140, -120]],
          smoke: 'shadow_smoke', slash: 'shadow_slash', slashScale: 0.4, burst: 'shadow_burst', freeze: 3, shake: 6, sfx: 'hitL' },
        { k: 'leap', dur: 20, frame: 'sup_2', dx: 40, dy: -430, aura: 'shadow_aura',
          spawn: { t: 5, id: 'blade', sprite: 'shadow_slash', at: 'opp', y: -700, scale: 0.2, vs: 0.06, sMax: 0.9, rot: 1.57, glow: 'shadow_aura', glowY: -520 } },
        { k: 'slam', dur: 16, frame: 'sup_2', ref: 'blade', vy: 60, toY: -260, settle: 0.9, landWait: true,
          hit: { dmg: 8, burst: 'shadow_burst', freeze: 9, shake: 24, flash: 0.4, flashColor: '#e2ccff', sfx: 'shatter' } },
        { k: 'final', dur: 56, frame: 'special_release', sprite: 'shadow_burst', y: -180, scale: 0.3, vs: 0.06, sMax: 1.3, vr: 0.02,
          hitAt: 12, hit: { dmg: 12, burst: 'shadow_aura', freeze: 12, shake: 28, flash: 0.7, flashColor: '#e9d6ff' } },
        { k: 'recover', dur: 30, frame: 'idle_a' },
      ],
    } },

  { id: 'kaze',  name: '风', title: '青岚', color: '#4fe0c0', glow: '#b9fff0',
    hp: 98, speed: 1.12, jump: 1.08, weight: 0.95,
    sp: { name: '旋风腿', type: 'rise', dmg: 8, n: 3, speed: 9, color: '#5ff0d0', size: 38,
          aura: 'wind_aura', trail: 'wind_aura', burst: 'wind_burst', sfx: 'gale' },
    super: {
      name: '天岚龙卷', cutin: 'cutin_kaze',
      steps: [
        { k: 'cutin', dur: 44, frame: 'special_charge', aura: 'wind_aura' },
        { k: 'spin', dur: 46, frame: 'sup_1', sprite: 'wind_tornado', scale: 0.3, vs: 0.02, sMax: 0.6, vr: 0.3, cy: 110,
          hoverY: -210, hitEvery: 9, dmg: 2, range: 520, sfx: 'gale' },
        { k: 'volley', dur: 58, frame: ['sup_1', 'sup_2'], every: 10, n: 5, gap: 10, hover: -250,
          img: 'wind_blade', burst: 'wind_burst', w: 170, h: 170, speed: 30, dmg: 2, sfx: 'gale' },
        { k: 'leap', dur: 18, frame: 'sup_2', dx: 200, dy: -420, aura: 'wind_aura',
          spawn: { t: 4, id: 'torn', sprite: 'wind_tornado', at: 'opp', y: -700, scale: 0.2, vs: 0.05, sMax: 0.8, glow: 'wind_aura', glowY: -520 } },
        { k: 'slam', dur: 16, frame: 'sup_2', ref: 'torn', vy: 50, toY: -330, settle: 0.8,
          hit: { dmg: 8, burst: 'wind_burst', freeze: 9, shake: 22, flash: 0.4, flashColor: '#d6fff5', sfx: 'gale' } },
        { k: 'erupt', dur: 54, frame: 'special_release', sprite: 'wind_tornado', sMax: 0.8, hitAt: 9, aura: 'wind_aura',
          hit: { dmg: 10, burst: 'wind_burst', freeze: 12, shake: 28, flash: 0.7, flashColor: '#dcfff7', sfx: 'gale' } },
        { k: 'recover', dur: 30, frame: 'idle_a' },
      ],
    } },

  { id: 'ou',    name: '皇', title: '金狮', color: '#ffd75e', glow: '#fff0b0',
    hp: 108, speed: 0.98, jump: 0.98, weight: 1.08,
    sp: { name: '皇光波', type: 'beam', dmg: 12, n: 1, speed: 18, color: '#ffe27a', size: 34,
          img: 'light_beam', burst: 'light_burst', w: 320, h: 108, aura: 'light_aura', sfx: 'fire' },
    super: {
      name: '皇极天光', cutin: 'cutin_ou',
      steps: [
        { k: 'cutin', dur: 46, frame: 'sup_1', aura: 'light_aura' },
        { k: 'rain', dur: 60, frame: 'sup_1', n: 6, gap: 9, hover: -160, spread: 70,
          img: 'light_spear', burst: 'light_burst', w: 110, h: 220, speed: 30, dmg: 2, upright: true, sfx: 'ice' },
        { k: 'beam', dur: 74, charge: 26, frame: 'sup_2', aura: 'light_orb', sprite: 'light_beam', dir: 'right', ax: 0,
          fromX: 120, fromY: 150, len: 2.6, thick: 0.75, hitEvery: 6, dmg: 2, burst: 'light_burst', sfx: 'fire' },
        { k: 'final', dur: 56, frame: 'special_release', sprite: 'light_burst', y: -190, scale: 0.3, vs: 0.06, sMax: 1.35, vr: 0.02,
          hitAt: 12, hit: { dmg: 10, burst: 'light_orb', freeze: 12, shake: 28, flash: 0.75, flashColor: '#fff6cf' } },
        { k: 'recover', dur: 30, frame: 'idle_a' },
      ],
    } },

  { id: 'mi',    name: '魅', title: '紫电', color: '#ff5fc8', glow: '#ffc2ec',
    hp: 94, speed: 1.16, jump: 1.06, weight: 0.9, jumpPeakOnly: true,   // 空中只播顶点；rise 帧保留在图集备用（上升段仅约10帧，张臂分腿幅度过大易突兀）
    sp: { name: '魅影连踢', type: 'dash', dmg: 7, n: 3, speed: 13, color: '#ff6fd0', size: 36,
          aura: 'mi_aura', trail: 'petal_storm', burst: 'rose_burst', sfx: 'zap' },
    super: {
      name: '魅惑狂舞', cutin: 'cutin_mi',
      steps: [
        { k: 'cutin', dur: 44, frame: 'special_charge', aura: 'mi_aura' },
        { k: 'dash', dur: 9, frame: 'sup_2', stop: 105, minV: 11,
          hit: { dmg: 5, burst: 'rose_burst', freeze: 6, shake: 12 }, launch: -270 },
        { k: 'blink', dur: 52, frame: ['sup_2', 'kick_hit'], every: 6, n: 5, gap: 9, hover: -270, dmg: 3,
          pos: [[-120, -270], [120, -250], [-110, -290], [115, -270], [-125, -240]],
          smoke: 'petal_storm', slash: 'pink_bolt', slashScale: 0.36, burst: 'rose_burst', freeze: 3, shake: 6, sfx: 'zap' },
        { k: 'leap', dur: 20, frame: 'sup_1', dx: 220, dy: -420, aura: 'mi_aura',
          spawn: { t: 5, id: 'storm', sprite: 'petal_storm', at: 'opp', y: -700, scale: 0.2, vs: 0.05, sMax: 0.95, glow: 'mi_aura', glowY: -520 } },
        { k: 'slam', dur: 16, frame: 'sup_1', ref: 'storm', vy: 50, toY: -300, settle: 0.95,
          hit: { dmg: 8, burst: 'pink_bolt', freeze: 9, shake: 24, flash: 0.45, flashColor: '#ffd6f4', sfx: 'zap' } },
        { k: 'final', dur: 56, frame: 'special_release', sprite: 'rose_burst', y: -190, scale: 0.3, vs: 0.06, sMax: 1.35, vr: 0.02,
          hitAt: 12, hit: { dmg: 10, burst: 'mi_aura', freeze: 12, shake: 28, flash: 0.7, flashColor: '#ffe0f6' } },
        { k: 'recover', dur: 30, frame: 'idle_a' },
      ],
    } },
];

const STAGES = [
  { id: 'temple', name: '月夜古寺', tint: '#7f9cff' },
  { id: 'city',   name: '雨夜都市', tint: '#b06cff' },
  { id: 'ruin',   name: '荒漠遗迹', tint: '#ffb060' },
];

/* 普通攻击
 * seq    = 姿势时间轴 [帧名, 持续帧数]：起手 → 中间 → 命中（判定）→ 沿原路收回 → 回到待机
 *          收招不直接跳回 idle，而是把中间帧倒放一遍，动作才是"打出去再收回来"
 * active = 判定生效的帧区间（从出招算起，0 起计）
 * cancel = 命中/被防后可以取消成必杀/超必杀的帧区间（街霸式的"连段取消"）
 * stun / blockStun = 命中硬直 / 被防硬直；lunge = 出招时的前冲速度
 */
const ATK = {
  punch: { seq: [['punch_wind', 3], ['punch_mid', 2], ['punch_hit', 6], ['punch_mid', 3], ['punch_wind', 3]],
           active: [5, 9], cancel: [5, 13],
           box: { x: 26, y: -196, w: 118, h: 62 }, dmg: 6, push: 6, stun: 16, blockStun: 11,
           meter: 5, heavy: false, lunge: 3.2, sfx: 'hitL', whoosh: 'whoosh' },
  kick:  { seq: [['kick_wind', 5], ['kick_mid', 3], ['kick_hit', 7], ['kick_mid', 4], ['kick_wind', 4]],
           active: [8, 12], cancel: [8, 16],
           box: { x: 26, y: -168, w: 150, h: 86 }, dmg: 9, push: 9, stun: 19, blockStun: 12,
           meter: 7, heavy: true, lunge: 4.6, sfx: 'hitH', whoosh: 'whooshH' },
};

/* 动作过渡帧节奏 */
const IDLE_STEP = 13;      // 待机呼吸：每 13 帧换一张（a→吸→a→呼）
const WALK_STEP = 7;       // 步行：每 7 帧换一张（4 张循环）
const JUMP_START = 3;      // 起跳预备帧数（原地压缩，街霸是 4F）
const LAND_FRAMES = 6;     // 落地压缩帧数
const BLEND_FRAMES = 3;    // 姿势族切换时的交叉溶解帧数（消除"跳帧"）
const BUFFER_FRAMES = 7;   // 输入缓冲：硬直/收招中按下的键会被记住，出招结束后自动执行

/* 打击顿帧（命中瞬间双方一起停，街霸6：轻 10F / 中 12F / 重 14F） */
const HITSTOP = { light: 6, heavy: 9, special: 8, projectile: 5, super: 10 };

/* 必杀通用阶段帧数 */
const SP = { charge: 15, release: 20, recover: 14 };

/* 能量经济 / 超杀博弈（竞技性调整，数值可直接调）
 * specialCost          普通必杀消耗能量（v3：30→15，减半）
 * offenseMul           进攻命中回能倍率（普攻/必杀/弹幕）：在原翻倍2基础上再+1/3 = 8/3
 * hitGainMul           受击（被打中、非格挡）回能倍率
 * blockGainMul         格挡成功回能倍率（v3：减半，基础4×1=4；原 4×2=8）
 * blockChipMul         格挡磨血比例（格挡时仍扣的血占伤害比例，0.25=25%）；不再锁1，连续格挡可被磨到KO
 * blockedOffenseMul    进攻方攻击被格挡时，按“命中回能”的比例返还（0.5=减半）；防守方格挡另计 blockGainMul
 * blockedProjectileMul 弹幕/飞行道具被防时，在 blockedOffenseMul 基础上再乘的系数（0.5=再砍半）
 * damageMul            所有伤害倍率（v3：减少 1/3，即 ×2/3；格挡/反击/连击衰减仍在其后叠加）
 * airAtkMul            空中跳攻（拳/踢）伤害倍率，让跳跃进攻有回报（1.25=+25%）
 * airAtkStunBonus      跳攻命中额外硬直帧（落地后更易继续压制/连段）
 * airAtkBlockStunBonus 跳攻被格挡时额外的格挡硬直帧（跳压更安全）
 * superVulnFrames      超杀开场可被打断（不无敌）的帧数，60fps 下 30=0.5s；之后霸体
 * superHitGain         超杀每段命中的基础回能（再乘 offenseMul）；近战多段与超杀弹幕共享 superHitGainCap
 * superHitGainCap      每次超杀命中回能总上限（防多段/弹幕把能量回满导致超杀连发）
 * superHurtGainCap     被超杀命中的防守方在同一套超杀内的受击回能上限（多段不滚满能量）
 * superInterruptRefund 超杀在前摇(cutin)被打断时返还的能量（满槽100，补偿性质不随各倍率）
 * 超杀超过可打断窗口后（含 cutin 后段与攻击段）霸体无敌 */
const METER = {
  specialCost: 15,
  projSpecialCost: 18,   // 弹幕型必杀（fan/proj/beam/wave）消耗；近战/位移型仍用 specialCost
  offenseMul: 8 / 3,
  hitGainMul: 2,
  blockGainMul: 1,
  blockChipMul: 0.25,
  blockedOffenseMul: 0.5,
  blockedProjectileMul: 0.5,
  specialProjGainMul: 2 / 3,   // 所有普通必杀弹幕命中/被防回能统一再砍1/3（与角色专属 gainMul、被防系数叠乘）
  damageMul: 2 / 3,
  airAtkMul: 1.25,
  airAtkStunBonus: 4,
  airAtkBlockStunBonus: 3,
  superVulnFrames: 30,
  superHitGain: 2,
  superHitGainCap: 40,
  superHurtGainCap: 50,
  superInterruptRefund: 50,
};
