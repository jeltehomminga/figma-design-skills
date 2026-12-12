# AGENTS.md

Guidance for any coding agent working in — or with — this repository.

This repo ships two composable, tool-agnostic skills for **design-to-code fidelity**. The summaries below work as passive guidance in any agent; the full step-by-step instructions live in the skill files and should be opened when a task matches.

## The two skills

- **Extract — `skills/figma-design-extract/SKILL.md`.** Use when the task needs exact values, tokens or a spec from a Figma node ("what are the exact colors", "map this to our tokens", "write a spec"). It works on top of Figma's own `figma-design-to-code` skill: load that first (or read the MCP resource `skill://figma/figma-design-to-code/SKILL.md`), and let it handle the build. Take the value and the variable per element from `get_design_context`. Use `get_variable_defs`, `get_metadata` and `use_figma` only for what that leaves open, because reads are rate-limited. A screenshot is for looking, never for measuring. Map every value to a repo token with the same value, report values without a variable, and log drift. Letter spacing goes in the table in px. Output a design-spec table.
- **Verify — `skills/design-fidelity-verify/SKILL.md`.** Use when checking a built screen ("verify the design", "is this pixel-perfect", "design QA"). Measure the *rendered* values (web: `getComputedStyle`; mobile: the resolved style off the rendered React fiber over the Metro/CDP eval channel — **not** native view props, which have no introspection channel on Android and return less than the fiber read on iOS Fabric). Walk every spec-table row, classify it, fix highest-severity first, bounded to ~3 iterations, and report residuals honestly. The readers, the token lookup (`token-drift-capture.js`) and the baseline diff ship in `skills/design-fidelity-verify/scripts/`.

## Core rules (both skills)

- Tokens/variables are the source of truth. **Never measure from a screenshot.**
- Fidelity means the **right token**, not the literal pixel. So **resolve every measured value back to its named token before labelling a row** — a bare hex/px delta is not a finding. Verdicts: `PASS` · `DRIFT` (name both tokens) · `HARDCODED` (resolves to none) · `VARIANT` (wrong state — re-pick the node) · `MISSING` (nothing was compared; an error, never a pass).
- Tag each drift `theme-level` (one upstream, cross-app fix) or `component-level` (fix here). Never patch a theme default locally.
- Reuse existing components before scaffolding new ones.
- Prove a match by **measuring** rendered values, not glancing; cap the fix loop at ~3 iterations and report residuals honestly.
- Allow ±1px on the measured box only (width, height, x, y) — rendered rects are fractional. Gap, padding, font size and radius compare exactly.

## Scope boundary

These skills are **design→code**, plus verification of the result. They are **not** code→Figma. If the task is to create, generate, or push a design *into* Figma, that's Figma's own `figma-generate-design` / `figma-use` skills, which ship with the [Figma MCP server](https://developers.figma.com/docs/figma-mcp-server/). Complementary, not competing.

## Requirements

- Figma MCP (extract); a browser/Playwright MCP (web verify) or Argent / metro-mcp / agent-device (mobile verify). Mobile verify needs a channel that can **evaluate JavaScript in the running app**.
- MCP servers are configured per tool — see the README section "Use with other agents".

## Full detail

Open the relevant `SKILL.md` above. Cross-tool install steps are in [`README.md`](README.md).
