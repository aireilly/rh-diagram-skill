# rh-diagram skill

An agent skill that turns a description, document, or screenshot into a Red Hat brand technical diagram, with a live browser preview that updates every time the diagram changes.

Claude writes the diagram as compact JSON. Saving the file re-renders it in a few tens of milliseconds and pushes the new image to the open preview page. Claude reads the lint report and looks at the PNG, you watch the same picture and steer, and the result is a PNG, an SVG, and a project file for the [Red Hat Diagrams Designer](https://aireilly.github.io/rh-diagrams-designer/) visual editor.

![Example: ModelExpress P2P weight loading](reference/example-modelexpress-p2p.png)

## Install

Requires Node 20.15 or later. Nothing else to install: the renderer is vendored.

```bash
git clone https://github.com/aireilly/rh-diagram-skill ~/.claude/skills/rh-diagram
```

For a single project, clone into `.claude/skills/rh-diagram` inside that repo. Then ask Claude for a diagram, e.g. *"diagram the llm-d inference request path"* or *"redo this screenshot in Red Hat style"*.

## Use without Claude

```bash
node scripts/serve.mjs examples/inference.json    # live preview, opens in your browser
node scripts/render.mjs examples/inference.json   # one-shot: lint + PNG + SVG + editor JSON
node scripts/status.mjs examples/inference.json   # lint result for the current save
```

| Script | What it does |
|---|---|
| `serve.mjs <file.json> [--port N] [--no-open] [-o base]` | Renders, serves a preview on `127.0.0.1` (port 4317 or the next free one), opens it with `xdg-open`/`open`, re-renders on every save. Writes the outputs on each good render. Running it again for the same file reopens the existing page. |
| `render.mjs <file.json> [-o base] [--strict] [--json] [--no-svg]` | Lints and writes the outputs once. `--strict` fails on warnings. |
| `status.mjs <file.json> [--json]` | Waits for the running preview to render the current save, then prints lint and paths. Renders directly if no preview is running. Exit 1 on errors. |
| `build-catalog.mjs` | Regenerates `reference/shapes.md` and the contact sheets after shapes change. |

Outputs, next to the input file:

- `<name>.png`: 1520 px wide, 192 DPI
- `<name>.svg`: 760 px wide, logos embedded, fonts referenced by name
- `<name>.editor.json`: full project file; opens in the visual editor

## Diagram JSON

Only the parts that matter are required; colours, sizes, and connector defaults are filled in. Optional `title` and `legend` (callout text, in order) show on the preview page. See [SKILL.md](SKILL.md) for the full format and layout rules, and [reference/shapes.md](reference/shapes.md) for every icon, logo, variant, and colour.

```json
{
  "title": "Hello",
  "canvasHeight": 200,
  "elements": [
    { "id": "app", "type": "rect", "variant": "filled", "x": 30, "y": 60, "width": 160, "height": 60, "text": "App", "textPosition": "center" },
    { "id": "db", "type": "icon", "iconId": "physical-storage", "x": 300, "y": 65, "text": "Database" }
  ],
  "connectors": [{ "fromId": "app", "toId": "db" }]
}
```

## Lint

Errors stop the render: unknown ids, colours outside the brand palette, shapes off the canvas, partially overlapping shapes. Warnings flag what usually looks wrong: labels that overflow their box, a child on top of its container's title, arrowheads landing on one point, and connectors routed through an unrelated box. Each message names the element and the change to make.

## Repository layout

```
SKILL.md                  instructions the agent follows
assets/
  shapes.json             icon and logo manifest (id, name, use, size, file)
  tokens.json             palette, box variants, font sizes, canvas, export settings
  icons/*.svg             20 icons
  logos/*.svg             10 product logos
  fonts/                  Red Hat Text and Red Hat Mono (SIL OFL 1.1)
reference/
  shapes.md               generated shape reference
  catalog-*.png           generated contact sheets
scripts/
  serve.mjs  render.mjs  status.mjs  build-catalog.mjs
  lib/                    assets, renderer, lint, build
vendor/resvg-wasm/        resvg 2.6.2 WebAssembly build (MPL 2.0), used for PNG output
examples/                 sample diagrams
test/                     node --test
```

## Adding a shape

- **Icon:** add `assets/icons/<id>.svg` (viewBox cropped to the glyph, `width`/`height` set), add an entry to `assets/shapes.json` with a `use` note, then run `npm run catalog`.
- **Logo:** add `assets/logos/<id>.svg` and an entry with its viewBox size as `naturalWidth`/`naturalHeight`, then `npm run catalog`.
- **Colour:** add it to `colors` in `assets/tokens.json`. It must be an approved Red Hat brand colour.

Update the id lists in `SKILL.md` too, so the agent knows the shape exists.

## Relationship to the editor

The shapes, tokens, and rendering rules were copied from [rh-diagrams-designer](https://github.com/aireilly/rh-diagrams-designer), and the SVG output matches that editor's export byte for byte. The two repos are independent from here: a shape added in one is not added to the other automatically.

## Licence

Apache 2.0. The Red Hat fonts in `assets/fonts/` are under the SIL Open Font License 1.1 (`assets/fonts/OFL.txt`). The vendored renderer in `vendor/resvg-wasm/` is [resvg-js](https://github.com/thx/resvg-js) under the Mozilla Public License 2.0. Red Hat and NVIDIA logos are trademarks of their owners and are included for use in documentation about those products.
