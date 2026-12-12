# Assets, and enforcing "no raw values"

Read this when the node contains icons or illustrations to export, or when you're ready to make "never hardcode" a real gate rather than a hope.

## Assets

**Default: use the files from `get_design_context`, unchanged.** Its response has a link for every icon and image. The links are temporary (7 days in December 2026), so download each file into the repo and point the code at the local copy. Figma's `figma-design-to-code` skill says not to edit, redraw or inline these files, and to keep the `width` and `height` on the SVG. Follow that.

**Use `download_assets` only when the user asks for something that response doesn't have:** a render of the whole node, or another format or scale.

```
download_assets({ fileKey, nodeId, sessionId })
→ { export: { url, format, … }, rawImages: […], svgAssets: [{ url, format, … }] }
```

It returns temporary links, not files. Download them right away.

**A one-color icon that should follow a theme token is a question first.** The file has the color typed in (`stroke="#3366CC"`), so it can't change with the theme or in dark mode. Give that color its own row in the spec table. If the repo already has the same icon, use that one. If not, keep the file as it is and ask whether the icon should follow the token.

After a yes, add it the way the repo adds its other icons: usually with `currentColor` in the file and the token on the parent, and through SVGO if the repo does that. Keep the `viewBox`. Only that yes overrides Figma's rule against editing the file.

## Enforce it — a no-raw-values gate

"Never hardcode" is a rule the model can forget mid-build. Back it with a deterministic check that doesn't depend on the model's discipline: after building, grep the diff for raw values that should be tokens.

**This is a starting point, not a drop-in.** Any regex over a diff will have both false positives and false negatives on some stack. Tune it, then run it in CI.

```bash
#!/usr/bin/env bash
# Flag raw hex / rgb() / px / numeric font-weight literals in ADDED lines.
# Excluded: token-definition files (where the literals belong), exported .svg
# files (used unchanged), custom-property declarations, and media queries
# (breakpoints are not design tokens).
set -uo pipefail

hits=$(
  git diff --unified=0 -- . \
      ':(exclude)**/tokens/**' ':(exclude)**/*.tokens.*' ':(exclude)**/theme/**' \
      ':(exclude)*.svg' \
    | grep -E '^\+[^+]' \
    | grep -vE '@media|^\+\s*--[a-zA-Z0-9-]+\s*:' \
    | grep -inE '#[0-9a-f]{3}([0-9a-f]{3}([0-9a-f]{2})?)?\b|rgba?\([^)]*\)|[0-9]+(\.[0-9]+)?px\b|font-?weight["'"'"']?\s*[:=]\s*["'"'"']?[1-9]00\b'
)

if [ -n "$hits" ]; then
  printf 'raw values found — map them to tokens:\n%s\n' "$hits"
  exit 1
fi
echo "clean"
```

Notes on what it catches and misses:

- Matches `#abc`, `#aabbcc`, `#aabbccdd`, `rgb(...)`, `rgba(...)`, any `16px`, and both `font-weight: 600` (CSS) and `fontWeight: 600` / `fontWeight="600"` (JSX) — the last is the case a naive `font-weight:\s*[0-9]{3}` pattern misses entirely on the stack this skill targets.
- Skips `--space-4: 16px` inside a custom-property declaration and `@media (min-width: 768px)`, both of which are legitimate.
- Skips `.svg` files, because exported icons stay as they are. Their colors are in the spec table instead. An SVG typed into a component is still checked.
- Will still fire on `1px` borders and on `0px`. Either allow those explicitly, or accept the noise and let the reviewer wave it through — a gate that never fires is not a gate.
- A linter is the better long-term home: `stylelint` (`declaration-property-value-allowed-list`) for CSS, or an ESLint rule keyed to your token module for JSX. The grep exists so you have a gate *today*, in any repo, with no install.

For each hit, use the token from that value's row in the spec table. No row, or no token in it? Go back to step 6 of [`SKILL.md`](../SKILL.md).
