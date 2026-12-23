# Private page renderer assets

The code highlighter and styles fmrl.site's public pages use, so a private page rendered here looks the same. These files are generated; don't edit them by hand.

- `canvas.wasm.gz`: the highlighter, compiled to WebAssembly.
- `canvas-assets.json`: the page stylesheet and copy-button script, plus the hashes of the files here and the Go version they were built with.
- `wasm_exec.cjs`: the Go toolchain's `lib/wasm/wasm_exec.js`, unchanged. The extension selects CommonJS for Node.
- `upstream.json`: the commit the files came from, and their hashes.

`wasmSHA256` covers the compressed bytes and is checked at startup; the test suite checks both hashes. The highlighter loads on the first language-labelled fence, in process, with no network call. It takes at most 32 KiB per code fence and 128 KiB per document; larger blocks, and any renderer failure, keep their complete text, escaped. A private page carries its CSS and copy script, so viewing one downloads no highlighter.

To refresh them, maintainers copy all of these files, along with `heading-ids.json` and `canvas-parity.json` in `test/fixtures`, from one upstream commit, record it in `upstream.json`, and run `npm test`, `npm run build` and `npm run check:fixtures` (which needs `UPSTREAM_FIXTURES_TOKEN`).

Notices for the Go runtime, Chroma, regexp2 and goldmark are in `THIRD-PARTY-LICENSES.txt`.
