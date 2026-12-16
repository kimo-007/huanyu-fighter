# Huanyu Fighter

[简体中文](README.md) | **English**

A pure front-end 2D side-view fighting game. **Eight original characters, specials and super specials, projectile clash cancellation**, with keyboard two-player, touch controls and offline play.

## Preview

![游戏画面预览](docs/preview.gif)

| Title screen | Battle |
| --- | --- |
| ![画面](docs/screenshot-1.webp) | ![画面](docs/screenshot-2.webp) |


## How to Run

Double-click `index.html` (Edge / Chrome).

If your browser restricts local files, serve it instead:

```bash
python -m http.server 8000
```

Then open <http://localhost:8000>.

It is also a PWA — "Install to desktop" is supported, and once installed it runs offline.

## Controls

**Player 1 (left-hand keys)**

| Action | Keys |
| --- | --- |
| Move / jump / crouch | W A S D |
| Punch | J |
| Kick | K |
| Special | L |
| Super special | U |

**Player 2 (right-hand keys)**

| Action | Keys |
| --- | --- |
| Move / jump / crouch | Arrow keys |
| Punch / kick / special / super | 1 2 3 4 (or numpad 1–4) |

`Esc` returns to character select; `Enter` / `Space` confirms. Touch buttons appear automatically on mobile.

## Characters

| Character | Title |
| --- | --- |
| Rin | Ice Feather |
| Retsu | Crimson Flame |
| Ran | Thunder Light |
| Go | Iron Rock |
| Oboro | Shadow Moon |
| Kaze | Azure Mist |
| Ou | Golden Lion |
| Mi | Violet Lightning |

Each fighter has a distinct special, a super special with a cut-in, and its own projectile behaviour: fans, waves, dashes, blinks, rising attacks, beams and more.

## Technical Notes

- **Vanilla JavaScript + Canvas 2D**, no frameworks, no dependencies, about 4,100 lines
- **Fully procedural**: BGM and sound effects are synthesized in real time with WebAudio (there is not a single audio file in the repo); the "Ink & Ember" UI design system is drawn entirely on Canvas rather than assembled from image assets
- **Sprite-sheet animation**: each character's sheet is at `assets/chars/<id>/sheet.webp`, with frame data in `frames.js` alongside it
- **CPU opponent**: `js/ai.js` implements reactive blocking, block punishes, super-flash interruption, normal-attack cancels, meter management and spacing, with three difficulty levels (1 easy / 2 normal / 3 hard)
- **PWA**: `manifest.json` + `sw.js`; the Service Worker caches all assets for offline play and instant reloads

## Project Structure

```
huanyu-fighter/
├── index.html          Entry page
├── manifest.json       PWA manifest
├── sw.js               Service Worker (offline cache)
├── precache.json       Precache resource list
├── css/
│   ├── style.css       UI styling
│   └── fonts.css       Fonts
├── js/
│   ├── data.js         Global data: character table, stage table, frame tables
│   ├── game.js         Main loop: loading, input, character select, match flow, projectiles, HUD
│   ├── fighter.js      Fighter: state machine + physics + hit detection + frame drawing
│   ├── ai.js           CPU opponent logic
│   ├── fx.js           Effects layer: particles, impact rings, afterimages, screen shake and flash
│   ├── ui.js           The "Ink & Ember" visual design system
│   └── audio.js        WebAudio music and sound synthesis
├── assets/
│   ├── chars/          Sprite sheets, portraits and frame data for the 8 characters
│   ├── bg/             Stage backgrounds
│   ├── fx/             Effect assets
│   ├── select/         Character select screen
│   ├── ui/             Interface elements
│   └── fonts/          Fonts
└── icons/              PWA icons
```

## Tuning

Character stats, special parameters and stage config live in `js/data.js`; AI difficulty values live in the `CFG` object in `js/ai.js`. Edit and refresh — no build step.

## License

Source code is released under the MIT License — see [LICENSE](LICENSE). Art assets are AI-generated and included with the project.
