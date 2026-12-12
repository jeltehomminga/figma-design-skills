# figma-design-extract

> Exact values from a Figma node, each with its Figma variable and the matching token in your repo, in one table.

This is the **first** of two composable skills. It reads a Figma node through the Figma MCP server and produces a **design-spec table** (`element | property | Figma value | repo token | source component`). The table is the contract for the build and the input to [`design-fidelity-verify`](../design-fidelity-verify), which measures the running app against it.

## Works on top of Figma's own skill

Figma's `figma-design-to-code` skill builds the UI: structure, component reuse, Code Connect, assets. This skill loads it first and adds what it doesn't have:

- **The spec table.** Which value, on which element, from which variable.
- **Token mapping.** Each Figma variable gets the repo token with the same value. A value without a variable, or without a matching token, is reported and not rounded to something close.
- **A drift log.** When Figma and your token package disagree, the code keeps the token name and the difference is written down.

It also steers around traps in the MCP responses. `get_variable_defs`, for instance, leaves out the unit of letter spacing, and shows only one value when a paint style and a variable share a name.

## Requirements

- The **Figma MCP server** connected in your client. Figma's plugin is recommended. Without it, the skill reads Figma's guidance from the server itself.
- A frontend repo with some design-token system (Tailwind, NativeWind, Restyle, CSS variables and theme objects are shown as examples to adapt).

## Use it

Ask for the values: "what are the exact colors and spacing in this frame", "map this component to our tokens", "write a spec for this card", "where do our tokens differ from Figma". Add a `figma.com/...node-id=...` URL. For a plain "implement this design", Figma's skill goes first.

See [`SKILL.md`](SKILL.md) for the workflow and [`examples/worked-example.md`](examples/worked-example.md) for a real run.

This is the **design→code** direction. To put a design *into* Figma, use Figma's own `figma-generate-design` skill, which ships with the [Figma MCP server](https://developers.figma.com/docs/figma-mcp-server/).

> **Tip:** Figma recommends adding a `# Figma MCP` rules block to your project's agent rules (`CLAUDE.md` / `AGENTS.md`). See [Figma's custom-rules docs](https://developers.figma.com/docs/figma-mcp-server/add-custom-rules/).
