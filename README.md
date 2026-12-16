# 幻羽格斗 · Huanyu Fighter

**简体中文** | [English](README.en.md)

纯前端 2D 横版格斗游戏。**8 名原创角色、必杀与超必杀、弹幕对波抵消**，支持键盘双人对战、触屏操作与离线游玩。

## 预览

![游戏画面预览](docs/preview.gif)

| 标题画面 | 对战画面 |
| --- | --- |
| ![画面](docs/screenshot-1.webp) | ![画面](docs/screenshot-2.webp) |


## 怎么运行

双击 `index.html` 即可（Edge / Chrome）。

如果浏览器对本地文件有限制，起个本地服务：

```bash
python -m http.server 8000
```

然后打开 <http://localhost:8000>。

作为 PWA 还支持「安装到桌面」，装上后可以离线游玩。

## 操作

**玩家 1（左手区）**

| 动作 | 按键 |
| --- | --- |
| 移动 / 跳 / 蹲 | W A S D |
| 拳 | J |
| 腿 | K |
| 必杀 | L |
| 超必杀 | U |

**玩家 2（右手区）**

| 动作 | 按键 |
| --- | --- |
| 移动 / 跳 / 蹲 | 方向键 |
| 拳 / 腿 / 必杀 / 超必杀 | 1 2 3 4（或小键盘 1–4） |

`Esc` 返回选人，`Enter` / `空格` 确认。手机端自动显示触屏按键。

## 角色

| 角色 | 称号 |
| --- | --- |
| 凛 | 冰羽 |
| 烈 | 赤焰 |
| 岚 | 雷光 |
| 刚 | 铁岩 |
| 胧 | 影月 |
| 风 | 青岚 |
| 皇 | 金狮 |
| 魅 | 紫电 |

每人有独立的必杀技、超必杀（带切入特写）和弹道特性：扇形弹、投射波、突进、瞬移、升龙、光束等。

## 技术实现

- **原生 JavaScript + Canvas 2D**，零框架零依赖，约 4100 行
- **全程序化**：BGM 与音效由 WebAudio 实时合成（仓库里没有任何音频文件）；UI 视觉系统「墨焰 Ink & Ember」也全部由 Canvas 绘制，不拼素材
- **序列帧动画**：每个角色的雪碧图在 `assets/chars/<id>/sheet.webp`，帧表由同目录 `frames.js` 描述
- **电脑对手**：`js/ai.js` 实现反应格挡、格挡反击、超杀前摇打断、普攻取消连段、能量管理与走位，三档难度（1 简单 / 2 普通 / 3 困难）
- **PWA**：`manifest.json` + `sw.js`，Service Worker 缓存全部资源，断网可玩、二次打开秒开

## 目录结构

```
huanyu-fighter/
├── index.html          入口页面
├── manifest.json       PWA 清单
├── sw.js               Service Worker（离线缓存）
├── precache.json       预缓存资源清单
├── css/
│   ├── style.css       界面样式
│   └── fonts.css       字体
├── js/
│   ├── data.js         全局数据：角色表、场景表、动作帧表
│   ├── game.js         主循环：加载、输入、选人、对战流程、弹幕、HUD
│   ├── fighter.js      格斗角色：状态机 + 物理 + 判定 + 帧绘制
│   ├── ai.js           电脑对手逻辑
│   ├── fx.js           特效层：粒子、冲击环、残影、震屏、闪屏
│   ├── ui.js           视觉设计系统「墨焰 Ink & Ember」
│   └── audio.js        WebAudio 音乐与音效合成
├── assets/
│   ├── chars/          8 名角色的序列帧雪碧图、立绘与帧表
│   ├── bg/             战斗场景背景
│   ├── fx/             特效素材
│   ├── select/         选人界面
│   ├── ui/             界面元素
│   └── fonts/          字体
└── icons/              PWA 图标
```

## 改数值

角色属性、必杀参数、场景配置都集中在 `js/data.js`；AI 难度相关数值集中在 `js/ai.js` 的 `CFG`。改完刷新页面即可，不需要构建。

## 许可

代码以 MIT 协议开源，详见 [LICENSE](LICENSE)。美术素材由 AI 生成并随项目提供。
