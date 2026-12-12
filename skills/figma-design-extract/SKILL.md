---
name: figma-design-extract
description: Turn a Figma node into a spec table that lists every exact value (color, spacing, radius, type, size) with the Figma variable behind it and the matching token in your repo. Use when the user asks for exact values, design tokens, a spec or redlines from a Figma design, asks which repo token a Figma value maps to, or wants to know where Figma and the repo's tokens have drifted apart. Works on top of Figma's own figma-design-to-code skill, which builds the UI. For a plain request to implement a design, use that skill instead.
license: MIT
compatibility: Requires the Figma MCP server.
---

# Figma Design Extract — exact values, mapped to your tokens

Read a Figma node into a **design-spec table**: one row per element and property, with the exact value, the Figma variable behind it and the token in your repo. The table is the contract for the build and the input to the companion **`design-fidelity-verify`** skill, which measures the running app against it.

Why a table: in a screenshot, a model sees "button, top right". It can't see that the radius is 8 and not 12, or the weight 500 and not 600. The goal is the right **token**, not the right pixel.

## Works on top of Figma's own skill

Figma ships a skill for building from a design, `figma-design-to-code`. Load it first. The Figma MCP server requires it before `get_design_context`.

- **Figma's plugin is installed** → load `figma-design-to-code` and pass `skillNames: "figma-design-to-code"` to `get_design_context`.
- **Only the MCP server is connected** → read the resource `skill://figma/figma-design-to-code/SKILL.md` and pass `skillNames: "resource:figma-design-to-code"`.

Follow Figma's skill for how to build: component reuse, Code Connect, assets and the visual check. Follow the spec table for which value and which token. If the user also wants the UI built, make the table first and build from it.

## Workflow

The calls and responses below were checked against Figma's remote MCP server in December 2026. If a call is refused or a response looks different, go by the tool's own description and tell the user which line here is out of date.

Reads count against a [rate limit](https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/), and some seats get only a few a month. Step 1 is always needed. Make the other calls when step 1 leaves a question open.

### 0. Find the file and the node

From `figma.com/design/<fileKey>/<name>?node-id=1-18`, take the `fileKey` and the node id, and write the id as `1:18`. In a branch URL, the branch key is the `fileKey`.

```
create_session({ fileKey, description })        // once per task; pass its id as sessionId on every call after this
```

- **No node id in the URL?** Ask for a link to the frame. If there is none, `get_metadata({ fileKey })` without a node lists the pages. Otherwise always pass a node id: one read of a 40-frame section can fill your context.
- **The node is gone?** Ids go stale between handoff and build. Search the page by a stable part of the name, such as a screen number. Full names get edited.
- **Dark values needed?** They may be a second mode on the same variables, or a separate page with the same frame names. Check both before reporting that there are none.
- **Two tokens fit and the names don't settle it?** What a token is for is often written only in documentation frames next to the components. Read those for intent, never for numbers.

### 1. Value and variable per element: `get_design_context`

```
get_design_context({ fileKey, nodeId, sessionId, skillNames: "figma-design-to-code" })
```

This is the only read that says **which element uses which variable**. Read it as data, not as code to paste:

| In the response | Means |
|---|---|
| `bg-[var(--surface\/0,white)]` | variable `surface/0`, value white |
| `bg-[var(--color-primary-500,#36c)]` | variable with a code name set in Figma. That name is your best lead for the repo token. Write it in the table: step 2 uses it too, and neither shows the name from Figma's editor |
| `text-[#6b7280]`, `px-[10px]` | no variable on this property |
| `tracking-[-0.36px]` | letter spacing, already in px |
| `<img src={imgIconCheck}>` | an icon or image. Its colors aren't in this response: open the linked SVG for the stroke or fill |
| "These styles are contained in the design: …" at the end | text and paint styles by name. Match a text style to an element by size, weight and line height, a paint style by color. `letterSpacing` has no unit here either, see step 2 |

- Leave Code Connect on. Set `disableCodeConnect` only when the user asks for it.
- Large node? The response is then only an outline. Read the child nodes as Figma's skill describes, but only those the user asked about. Steps 2 and 3 cover everything below a node, so call those once on the parent.

### 2. Cross-check the variables: `get_variable_defs`

```
get_variable_defs({ fileKey, nodeId, sessionId })
→ { "surface/0": "#ffffff", "space/400": "16", "Heading/M": "Font(… size: 18, weight: 600, lineHeight: 28, letterSpacing: -2)" }
```

One flat list for the whole node. Worth a read when you had to read the node in parts, or on an icon's own node: a variable on the icon's color shows up there and not in step 1, and an empty `{}` there means the icon has none. Never use it alone:

- **It doesn't name the element.** Nothing says what uses `space/400`.
- **It leaves out values without a variable**, and doesn't tell you so.
- **Letter spacing has no unit.** `-2` can be percent and `-0.5` can be px, and both print as a plain number. Take the px value from step 1.
- **A paint style and a variable can share a name.** The list then shows only one of the two values. Step 1 is right for the element. Report the clash: a style with a plain color keeps that color in dark mode, a variable can change.

### 3. Sizes and positions: `get_metadata`

```
get_metadata({ fileKey, nodeId, sessionId })    // x, y, width and height of every layer
```

Step 1 already has the fixed sizes, paddings and gaps. Use this when it places layers with absolute positions, or when a padding or gap without a variable looks wrong next to the screenshot: those can be off in generated code, and positions settle it.

- **A width here isn't always a fixed width.** It can be the default size, or just the component's cell in the variant grid. Call it fixed only when step 1 shows a `w-[…]` on the layer.
- **An instance can be caught halfway through an animation.** A fraction on a box that should have a fixed size gives it away. Read the component for the size at rest. In an instance id such as `I12:34;56:78`, the last part is the node in the component. An instance that was resized on purpose keeps its own size.

### 4. Fills that don't come through: `use_figma`

Step 1 gives solid colors, stacked fills and linear gradients as CSS or Tailwind classes (`from-[#fff4cc] to-[#ffd6a5]`). Read the fill itself when:

- it is a **radial gradient**: the generated version is an inline SVG with extra color stops that the design doesn't have. Angular and diamond gradients weren't tested, so read those too;
- your stack needs the **original stops** of an angled gradient, because CSS positions are recalculated for the angle;
- two paint styles have the same color and you need to know **which one** an element uses.

Put every node you have a question about in one call:

```js
const ids = ['1:19', '1:24'];
return await Promise.all(ids.map(async id => {
  const n = await figma.getNodeByIdAsync(id);
  const style = typeof n.fillStyleId === 'string' && n.fillStyleId ? await figma.getStyleByIdAsync(n.fillStyleId) : null;
  return { id, name: n.name, fills: n.fills, style: style && style.name };
}));
```

Colors come back as numbers from 0 to 1: multiply by 255 for the hex. `boundVariables: {}` on a gradient stop means the stop has no variable.

`use_figma` can write. Load Figma's `figma-use` skill first, and only read here: never change the designer's file while extracting.

### 5. Look at it: the screenshot

`get_design_context` already returns one. Call `get_screenshot({ fileKey, nodeId, sessionId, maxDimension })` only for more detail: it gives a temporary link, capped at 1024 px on the long side unless you raise `maxDimension`. Use it to see what goes where and in which state. **Never measure from it.**

### 6. Map to repo tokens

Each row ends in one of these. Token names for your stack are in [`references/stack-mapping.md`](references/stack-mapping.md).

- **A repo token for this purpose has the same value** → use it, whatever it is called. `text/default` can be `ink` in your repo.
- **A repo token has the matching name but another value** → drift. Keep the token *name*, write the repo's value next to it (`surface = #fafafa, KNOWN DRIFT`) and add a row to a drift log, for example `docs/design-drift.md`. The token package gets fixed separately. Don't copy Figma's value into the code to hide it. The name matches when only a prefix, a step number or the notation differs, such as `surface/0` and `surface`. `text/muted` and `ink-muted` are different names.
- **No repo token has the value or the name** → write `none, ask the designer`, also when Figma has a variable for it. Close is not a match: 32 px is not `text-3xl` (30 px). If a token has the same role under another name and with another value, add it as a lead: `none, ask the designer (closest: ink #1c1b19)`.

A framework's defaults count as repo tokens only where the repo has no scale of its own. If the repo defines its own radius, Tailwind's `rounded-lg` isn't one of its tokens, also when the value fits. Name it in the row all the same: `none, ask the designer (Tailwind default: rounded-lg)`.

When Figma has no variable for the value, add `NO VARIABLE` and tell the designer. A step of your scale with exactly that value is still fine to use.

**Optional:** to suggest a token from a linked library, call `get_libraries({ fileKey, sessionId })` for the keys, then search once for all the names you need. Don't search for synonyms.

```
search_design_system({ fileKey, sessionId, queries: [{ entity: "variable", query: "background brand" }], includeLibraryKeys: ["lk-…"] })
```

`entity` is `"component"`, `"variable"` or `"style"`. The result has names but no values, and it leaves out variables that live in the file and were never published. An empty result is therefore no proof that a token doesn't exist.

## Output: the design-spec table

```
File: <fileKey>   Node: 1:18   State: default   Mode: Light

element | property      | Figma value           | repo token / class                    | source component
--------+---------------+-----------------------+---------------------------------------+-----------------
Card    | bg            | surface/0 #ffffff     | <your surface> = #fafafa, KNOWN DRIFT | <Card>
Card    | padding       | space/400 16px        | <your 16px spacing>                   | <Card>
Title   | type          | Heading/M 18/28 600   | <your title token>                    | <Text>
Title   | letterSpacing | -0.36px (-2% of 18px) | <your tracking token>                 | <Text>
Badge   | height        | 24px, NO VARIABLE     | <your 24px step>                      | <Badge>
Badge   | bg            | #fff4cc, NO VARIABLE  | none, ask the designer                | <Badge>
```

- Start with the header line, and make one table per state and mode. The verify skill needs the node for its screenshot, and the state and mode to check that the app shows the same thing. A response may name neither: then write `not stated` and list it below the table.
- Write the variable name **and** the value, so anyone can check the match later. For type, the text style's name counts as the variable. A paint style with a plain color doesn't: write `style text/muted #6b7280, NO VARIABLE`.
- Write letter spacing in **px**, with the unit.
- The source component comes from Code Connect or from your own search of the repo. Note where no existing component fits.
- No token system in the repo at all? Report that as the finding. Don't make up values.

Below the table, list what needs a person: values without a variable, values without a repo token, name clashes, drift. Say what you didn't look at, such as dark mode.

**Read when you need them:**

- [`references/assets-and-gate.md`](references/assets-and-gate.md): icons and images, and a check that fails on bare values in the diff. Run that check after the build.
- [`examples/worked-example.md`](examples/worked-example.md): one real card, call by call, with the filled table.

## When sources disagree

The question decides which one is right:

- **Which value, which variable:** step 1, or `use_figma` for a gradient.
- **Size, position, or a padding without a variable:** `get_metadata`.
- **What goes where, in which state:** the screenshot, never for a number.

A spec table typed by hand in Figma loses to all three. The labels in it aren't variable names.

## Hand-off

Build from the table, then run **`design-fidelity-verify`** to measure the running app against every row. Give it the header line, the table and the list below it.

- A `KNOWN DRIFT` row is right when the app shows the repo token's value. Report it as known and leave the component alone.
- Letter spacing is already in px. Don't convert it from percent.

This skill only goes from design to code. To put a design *into* Figma, use Figma's `figma-generate-design`.
