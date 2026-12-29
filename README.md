# Warhammer Nameplates

Generate 3D-printable nameplates that sit flush on the sloped rim of a Warhammer miniature's round or oval base.

![Pedro Kantor nameplate on a 32 mm base](docs/images/pedro-kantor-on-base.png)

![Pedro Kantor nameplate, front view](docs/images/pedro-kantor-front.png)

It works on oval bases too. By default the plate goes in the middle of a long side, and you can centre it on either axis instead (see [Bases](#bases)):

![Pedro Kantor nameplate on a 75 × 42 mm oval base](docs/images/pedro-kantor-on-oval-base.png)

**Try it in your browser: <https://aledegano.github.io/warhammer-nameplates/>**. Type a name, adjust the settings while the 3D preview updates, and download the STL. On an oval base, "Centre the plate on" moves the plate between a long side and an end. Nothing is uploaded: the plate is built on your own computer, and so is any font you choose. The page address holds your settings, so you can bookmark a plate or send someone the link.

You can also run it from the command line. Give it a model's name and its base, and it writes an STL. The nameplate is a strip shaped like a slice of the rim's cone, so its back sits flat against the base and it leans back with the rim's slope. The name is set in raised capitals, ready to drybrush. The plate is as long as the name needs, up to half-way around the base. On an oval base it is centred on one of the base's axes: by default the short axis, in the middle of a long side, or the long axis, at an end.

## Requirements

For the command line or local development:

- Node.js 22 or later
- A resin printer is recommended. The default letters are 2 mm tall with 0.4 mm relief, which is finer than most FDM printers resolve cleanly.

## Install

```sh
git clone git@github.com:aledegano/warhammer-nameplates.git
cd warhammer-nameplates
npm install
```

## Usage

```sh
npx tsx src/cli.ts "Pedro Kantor" --base 32 -o kantor.stl
```

```
Wrote kantor.stl: 26.7 mm long (100.4° of rim), 3.2 mm strip, 2 mm capitals, 0.8 mm backing + 0.4 mm relief.
```

Load the STL into your slicer (Chitubox, Lychee, …), orient it and add supports as usual, then glue it to the base rim.

### Bases

`--base` picks a preset by nominal size. Round bases go by diameter: `25`, `28.5`, `32`, `40`, `50`, `60`, `80`, `90`, `100`, `130`, `160`. Oval bases go by their axes: `75x42`, `90x52`, `120x92`, `150x95`, `170x109`.

Every base is 4 mm tall, and its rim comes in 1.5 mm all round, so its top is 3 mm across less than its bottom: a 32 mm base has a 29 mm top. That holds for oval bases too, along both axes: the 75 × 42 mm oval has a 72 × 39 mm top.

An oval base is measured along its axes, so 75 × 42 mm is the length of its long and short axes. `--bottom-diameter` is the long axis, and `--bottom-width` is the short one.

On an oval base the plate is centred on one of its axes, where that axis meets the rim. By default it goes on the short axis, in the middle of a long side. `--centre-on long-axis` puts it on an end instead, where the rim curves more tightly:

```sh
npx tsx src/cli.ts "Pedro Kantor" --base 75x42 --centre-on long-axis
```

For a tight fit, measure the bottom of your base with calipers and override the preset:

```sh
npx tsx src/cli.ts "Pedro Kantor" --base 32 --bottom-diameter 32.4
npx tsx src/cli.ts "Pedro Kantor" --bottom-diameter 50
npx tsx src/cli.ts "Pedro Kantor" --base 75x42 --bottom-width 41.6
```

### Plate options

All sizes are in millimetres. Heights are measured along the rim's slope.

| Option                  | Default         | Meaning                                       |
| ----------------------- | --------------- | --------------------------------------------- |
| `--strip-height <mm>`   | 3.2             | Height of the strip                           |
| `--cap-height <mm>`     | 2               | Height of the capital letters                 |
| `--backing <mm>`        | 0.8             | Thickness of the strip behind the letters     |
| `--relief <mm>`         | 0.4             | How far the letters stand out from the strip  |
| `--end-padding <mm>`    | 2               | Space between the text and each end           |
| `--font <file>`         | bundled Cinzel  | Any TTF/OTF font                              |
| `-o, --output <file>`   | `<name>.stl`    | Where to write the STL                        |

Run `npx tsx src/cli.ts --help` for the full list.

The tool refuses to generate a plate it thinks won't work, and tells you what to change. That includes a name that would reach more than 180° around the rim, a strip taller than the rim's slope, an impossible base profile, a base larger than 200 mm across, and a character the font has no glyph for.

## Development

```sh
npm run web         # the web app with live reload, at http://localhost:5173/warhammer-nameplates/
npm test            # Vitest: geometry properties of generated nameplates, plus CLI tests
npm run test:e2e    # Playwright: browser tests against the production build
npm run typecheck   # tsc for the core, CLI and tests, and for the web app
npm run render      # regenerate the README images in docs/images/ from the current geometry
```

The first time you run the browser tests, install Chromium with `npx playwright install chromium`. On Linux you may also need its system libraries: `sudo npx playwright install-deps chromium`.

The geometry lives in `src/nameplate.ts`. It's a pure function that takes a request (name, base, sizes, font bytes) and returns a triangle mesh and a report. The CLI and the web app are both thin layers over it, so they always make identical plates. The core uses [manifold-3d](https://github.com/elalish/manifold) and [opentype.js](https://github.com/opentypejs/opentype.js), and has no Node-only dependencies. See [ADR-0001](docs/adr/0001-typescript-manifold-geometry-core.md).

The web app in `web/` uses Vite, React and three.js. It builds the plate in a Web Worker, so the page stays responsive while you type. Every push to `main` runs all the checks and, if they pass, deploys the site to GitHub Pages (see `.github/workflows/deploy.yml`).

Domain terms (Nameplate, Base, Oval Base, Axes, Rim, Base Profile, Base Preset) are defined in [GLOSSARY.md](GLOSSARY.md). Work is tracked in [GitHub Issues](https://github.com/aledegano/warhammer-nameplates/issues).

## Credits

- The bundled [Cinzel](https://github.com/NDISCOVER/Cinzel) font is © The Cinzel Project Authors. It's used under the SIL Open Font License; see [fonts/cinzel/OFL.txt](fonts/cinzel/OFL.txt).
- This is an unofficial fan project. Warhammer and the names of its characters are trademarks of Games Workshop Ltd. This project is not affiliated with or endorsed by Games Workshop, and it doesn't ship any Games Workshop artwork.
