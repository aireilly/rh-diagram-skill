---
name: rh-diagram
description: Turn a description, doc, or screenshot into a finished Red Hat brand technical diagram (PNG + SVG + editor JSON), with a live browser preview that updates on every edit. Use when someone asks to draw, diagram, or make a graphic of an architecture, flow, or network topology, or to convert an existing diagram image to Red Hat style.
---

# Red Hat diagram

You design the diagram, write it as compact JSON, and iterate on it in a live preview that opens in the user's browser. Each save re-renders in well under a second. You check the lint result and the PNG, the user watches the same picture and can steer you, and you stop when it reads cleanly.

`SKILL_DIR` below means the folder that contains this file. Scripts need Node 20.15+.

## 0. Setup (once per machine)

```bash
[ -d "$SKILL_DIR/node_modules/@resvg" ] || npm install --prefix "$SKILL_DIR" --no-audit --no-fund
```

## 1. Decide the content before any coordinates

- The **one thing** the diagram must show. Cut anything that doesn't serve it.
- Elements with short names (1 to 3 words). Names are labels. Anything that explains a flow or step becomes a numbered callout with its text in `legend`.
- Containers (what is inside what), connections and their direction. Solid means direct; dashed means indirect, optional, or async.
- Reading direction: left to right for 4 or fewer stages, top to bottom otherwise.

Ask the user only if a wrong guess would make the diagram wrong. Otherwise decide, and say what you assumed when you deliver.

Style: give the critical path visual weight (usually the only `filled` box), keep labels short, use only the provided icons, drop decoration that carries no information, and keep a shared visual language across diagrams on one topic.

### From a screenshot or existing diagram

Inventory the image: every box or region, icon, piece of text, line (solid or dashed, direction, endpoints), and what is nested in what. Sort text into **names** (what an element is) and **non-names** (flow labels, actions, descriptions). Names become labels; non-names become callouts placed where the text was, worded as in the source. To match icons by eye, Read `reference/catalog-icons.png` and compare it with the source. Map shapes:

| In the source | Use |
|---|---|
| Dark or coloured filled box | `rect` `filled` |
| Bordered box, no fill; primary boundary | `rect` `outlined` |
| Light or gray region; secondary boundary | `rect` `gray` |
| White box inside a gray region | `rect` `white` |
| Small repeated boxes (replicas, pods) | small `rect` with `fill: "#d9e8f7"`, or one `stacked: true` box |
| Person / people / client device | `physical-user` / `physical-users` / `physical-client` |
| Server, database, router, document, cloud | matching `physical-*` icon |
| VM or virtual resource | matching `virtual-*` icon |
| Red Hat product or NVIDIA logo | `logo` |
| Other vendor logo or badge | bold `text` |

Keep the source's arrangement so it stays recognisable, but straighten it onto the grid.

## 2. Write compact JSON

Put it where the user works, e.g. `./diagrams/<name>.json`. Styling defaults are filled in for you. Coordinates are px on a 760 px wide canvas; use multiples of 5.

```json
{
  "title": "Inference request path",
  "canvasHeight": 420,
  "elements": [
    { "id": "users", "type": "icon", "iconId": "physical-users", "x": 30, "y": 165, "text": "Clients" },
    { "id": "cluster", "type": "rect", "variant": "outlined", "x": 130, "y": 30, "width": 600, "height": 360, "text": "OpenShift cluster" },
    { "id": "gw", "type": "rect", "variant": "filled", "x": 160, "y": 160, "width": 150, "height": 70, "text": "Gateway", "textPosition": "center", "fontSize": 14 },
    { "id": "c1", "type": "circle", "x": 160, "y": 160, "text": "1" }
  ],
  "connectors": [
    { "fromId": "users", "toId": "gw", "arrowDirection": "bidirectional" }
  ],
  "legend": ["Gateway picks a model server by queue depth."]
}
```

### Elements

| type | required | optional |
|---|---|---|
| `rect` | id, x, y, width, height, text, variant | `textPosition` (`top-left` default, `center`, `top-right`, `bottom-left`, `bottom-right`), `fontSize`, `stacked`, `strokeDashEnabled`, `fill` override, `fontFamily: "Red Hat Mono"` for code |
| `icon` | id, x, y, iconId, text | size is computed from the label |
| `circle` | id, x, y, text (`"1"`, `"2"`…) | x/y is the **centre**, radius 15 |
| `text` | id, x, y, width, text | `fontSize`, `fontWeight` (`bold`/`medium`) |
| `logo` | id, x, y, logoId | `width` (height follows) |
| `network-line` | id, x, y, width, height, stroke | `height: 0` horizontal, `width: 0` vertical |

Variants: `filled` (blue, white text), `outlined` (blue border), `gray`, `white`.

Icons: `physical-server`, `physical-server-stack`, `physical-storage`, `physical-storage-stack`, `physical-router`, `physical-gateway`, `physical-document`, `physical-documents-stack`, `physical-user`, `physical-users`, `physical-client`, `physical-cloud`, `virtual-server`, `virtual-server-stack`, `virtual-storage`, `virtual-storage-stack`, `virtual-router`, `virtual-hypervisor`, `other-health-monitor`, `other-vpn`. No icon fits? Use a labeled box; never invent one.

Logos: `red-hat-ai`, `red-hat-ai-enterprise`, `red-hat-ai-inference`, `red-hat-enterprise-linux`, `red-hat-enterprise-linux-10`, `red-hat-enterprise-linux-ai`, `red-hat-openshift`, `red-hat-acm`, `nvidia-horizontal`, `nvidia-vertical`.

Unsure which icon or logo fits? `reference/shapes.md` has a "use for" note per icon and the palette; `reference/catalog-*.png` shows every shape rendered.

Connectors: `fromId`, `toId`, then optional `lineType` (`solid`|`dashed`), `arrowDirection` (`forward` default, `backward`, `bidirectional`, `none`), `fromSide`/`toSide` (`auto`|`top`|`bottom`|`left`|`right`), `fromOffset`/`toOffset` (px along the edge; −15/0/15 when several lines share a side). Routes are orthogonal and computed for you; steer them with sides.

### Layout rules

- Content lives in x 30–730. `canvasHeight` = content bottom + 30 (max 900).
- One stage per column (same x), one row per y. 40 px between stages, 20 px between siblings.
- Containers: 20 px padding on sides and bottom; first child at least 45 px below the container top (lint gives the exact y).
- Boxes 150–200 × 50–70; small items 120–160 × 40–45 with `fontSize` 12–14. Width ≥ longest word × `0.6 × fontSize` + 16.
- Icons are 60–90 px wide with label; leave 30 px around them.
- Callouts sit on the top-left corner of what they annotate (same x,y). Number in reading order.
- A connector must never pass through a box that holds neither of its ends.

## 3. Open the live preview

Start the server **in the background** (it keeps running and watches the file):

```bash
node "$SKILL_DIR/scripts/serve.mjs" ./diagrams/<name>.json
```

It renders, opens the page with `xdg-open` (`open` on macOS), and prints `preview: http://127.0.0.1:<port>`. The page shows the diagram, lint findings, the callout legend, and download buttons for PNG, SVG and JSON, plus an "Open in editor" link to the visual editor for hand tweaks. Running the command again for the same file just reopens the page. If the file doesn't exist yet, a starter diagram is created. Use `--no-open` when there is no desktop (SSH, CI, containers), and give the user the URL to forward or skip the server and use step 3b.

Tell the user the preview is open and that they can comment on what they see while you iterate.

### 3b. Without a server

`node "$SKILL_DIR/scripts/render.mjs" ./diagrams/<name>.json` lints and writes the files once.

## 4. Iterate

After each edit to the JSON:

```bash
node "$SKILL_DIR/scripts/status.mjs" ./diagrams/<name>.json
```

It waits for the preview to render that exact save, then prints the lint report and the PNG path (it renders directly if no server is running). Exit code 1 means errors.

- `ERROR` blocks rendering: bad ids, off-brand colours, off-canvas shapes, partial overlaps. The browser keeps showing the last good render, dimmed.
- `warn` renders, but nearly always looks wrong: label overflow, a child sitting on a container title, arrowheads stacked on one point, a route crossing another box. Fix them.

Then Read `<name>.png` and review it like a reviewer would:

1. Is the main point clear in three seconds? Is the focus element the only `filled` box, or nearly?
2. Is any text clipped, cramped, or touching an edge?
3. Do lines cross each other or hug box edges? Do arrowheads land cleanly?
4. Are columns and rows aligned, and is spacing even?
5. Are there large empty areas, or one crowded corner? Rebalance and trim `canvasHeight`.

Edit and repeat. Two or three passes is normal. Stop when a pass finds nothing worth fixing, or when the user is happy with what they see in the browser.

## 5. Deliver

Next to the JSON you'll find `<name>.png` (1520 px, 192 DPI), `<name>.svg` (760 px, logos embedded), and `<name>.editor.json` (full project for the visual editor). Give the user the paths and the callout legend as a numbered list, and mention any assumptions from step 1. Leave the preview running if they are still looking; otherwise stop it with `kill <pid>` (the pid is in `<name>.preview.json`).
