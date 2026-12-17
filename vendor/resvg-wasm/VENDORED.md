# Vendored: @resvg/resvg-wasm 2.6.2

Unmodified copy of the npm package `@resvg/resvg-wasm@2.6.2`
(https://www.npmjs.com/package/@resvg/resvg-wasm, source https://github.com/thx/resvg-js).

Licence: Mozilla Public License 2.0 (https://mozilla.org/MPL/2.0/).

Vendored so the skill runs from a plain `git clone` with no `npm install`: the
WebAssembly build is one file for every OS and CPU, unlike `@resvg/resvg-js`,
which pulls a native binary per platform.

To update: `npm pack @resvg/resvg-wasm@<version>`, unpack, and copy
`index.mjs`, `index_bg.wasm`, `index.d.ts`, `package.json` and `README.md` here.
