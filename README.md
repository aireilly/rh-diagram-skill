# rh-diagram skill

An agent skill that turns a description, document, or screenshot into a Red Hat brand technical diagram, with a live browser preview that updates every time the diagram changes.

Claude writes the diagram as compact JSON. Saving the file re-renders it in a few tens of milliseconds and pushes the new image to the open preview page. Claude reads the lint report and looks at the PNG, you watch the same picture and steer, and the result is a PNG, an SVG, and a project file for the [Red Hat Diagrams Designer](https://aireilly.github.io/rh-diagrams-designer/) visual editor.

![Example: ModelExpress P2P weight loading](reference/example-modelexpress-p2p.png)

## Install

!!! note

    Requires Node 20.15 or later.

```bash
git clone https://github.com/aireilly/rh-diagram-skill ~/.claude/skills/rh-diagram
```

For a single project, clone into `.claude/skills/rh-diagram` inside that repo. Then ask Claude for a diagram, e.g. *"diagram the llm-d inference request path"* or *"redo this screenshot in Red Hat style"*.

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

## Licence

Apache 2.0. The Red Hat fonts in `assets/fonts/` are under the SIL Open Font License 1.1 (`assets/fonts/OFL.txt`). The vendored renderer in `vendor/resvg-wasm/` is [resvg-js](https://github.com/thx/resvg-js) under the Mozilla Public License 2.0. Red Hat and NVIDIA logos are trademarks of their owners and are included for use in documentation about those products.
