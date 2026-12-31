# Sagarmatha (Everest)

![Sagarmatha](cover.jpg)

A realistic 3D climbing game for phone and desktop browsers. Climb Mount Everest by the South Col route, from Base Camp (5,364 m) to the summit (8,849 m), then get back down to the South Col alive. The mountain is built from real elevation data at 1/8 scale, and lit by an HDR sky that changes from morning to night.

## Challenges

| Challenge | How to overcome it |
| --- | --- |
| Thin air | Stand still to recover, sleep at each camp, use bottled oxygen from Camp 3. Above 8,000 m you last only a minute or two without it |
| Avalanche | Run to the downhill side of the marked boulder, or clip to the rope and brace. If buried, dig fast or light a flare |
| Yeti | Freeze so it loses you, light a flare, or feed it tsampa |
| Crevasses | Balance across the ladders, clipped to the rope |
| Wind and cold | Brace in gusts, eat tsampa to warm up |
| Getting down | Walk, do not push. If you slip, hold Brace straight away |
| 2 pm turnaround | Head down by 2 pm, or descend in a storm |
| Stranded climber | Give him oxygen and bring him home, or walk past |

Flares also cut through a storm so you can see the flags, and call the stranded climber when he falls behind.

The ending depends on whether you summit, whether you save the stranded climber, and whether you made friends with the yeti.

Two difficulty levels: **Guided climb** and **Alpine style**.

## Controls

| Action | Keyboard | Phone |
| --- | --- | --- |
| Move | WASD or arrows | Left stick |
| Look | Drag | Drag |
| Push / Brace | Hold Shift / Space | Hold the button |
| Clip, Flare, Tsampa, Oxygen | C, F, T, O | Buttons |
| Take, rest, step on ladder | E | Button that appears |
| Pause | P | Pause button |

## Run it

There is no build step and nothing to install. Opening `index.html` directly will not work, because browsers block modules from `file://`, so use a local server:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Deploy on Vercel

Import the repository, set **Framework Preset** to **Other**, leave the build command and output directory empty, and deploy.

## Files

- `index.html`: page, HUD and menus
- `game.js`: rules, climber, yeti, avalanches, camera, controls
- `world.js`: terrain, sky, weather, props, materials
- `sound.js`: synthesised sound
- `assets/`: models, terrain and textures
- `vendor/three/`: Three.js r170 (MIT licence)
- `source/`: Blender and Python scripts that made the assets (`sh source/build.sh` rebuilds them)

## Credits

Elevation data: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/). 3D rendering: [Three.js](https://threejs.org). Font: Barlow, from Google Fonts.
