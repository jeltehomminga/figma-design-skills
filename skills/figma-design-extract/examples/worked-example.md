# Worked example: a pricing card

A real run against a small test file, in December 2026. The responses are shortened, the file key is made up, and the rest is what the Figma MCP server returned. The repo in this example uses Tailwind 4 with its default scale, plus these theme colors:

```
surface: #fafafa   ink: #171717   muted: #737373   on-primary: #ffffff   primary-500: #3366cc
```

## Step 0: the file and the node

```
https://www.figma.com/design/AbC123dEf456GhI789jKl0/Marketing?node-id=1-18
```

`fileKey` is `AbC123dEf456GhI789jKl0`, the node id is `1:18`. `figma-design-to-code` is loaded, and `create_session` gave a `sessionId` that goes on every call below.

## Step 1: `get_design_context`

```jsx
<div className="bg-[var(--surface\/0,white)] flex flex-col gap-[var(--space\/200,8px)] p-[var(--space\/400,16px)] rounded-[var(--radius\/lg,12px)] w-[280px]" data-name="Pricing card">
  <div className="bg-gradient-to-r from-[#fff4cc] to-[#ffd6a5] h-[24px] px-[10px] rounded-[12px]" data-name="Badge">…</div>
  <p className="font-semibold leading-[28px] text-[18px] text-[color:var(--text\/default,#171717)] tracking-[-0.36px]">Team</p>
  <div className="flex gap-[4px] items-baseline" data-name="Price row">
    <p className="font-bold leading-[40px] text-[32px] text-[color:var(--text\/default,#171717)] tracking-[-0.5px]">€29</p>
    <p className="font-normal leading-[20px] text-[#6b7280] text-[14px]">/month</p>
  </div>
  <div className="flex flex-col gap-[var(--space\/200,8px)]" data-name="Feature list">
    <img src={imgIconCheck} /> <p className="leading-[20px] text-[14px] text-[color:var(--text\/muted,#737373)]">Unlimited projects</p>
  </div>
  <div className="bg-[var(--color-primary-500,#36c)] h-[48px] rounded-[var(--radius\/md,8px)] w-full" data-name="CTA">
    <p className="font-semibold leading-[24px] text-[16px] text-[color:var(--text\/on-primary,white)]">Choose Team</p>
  </div>
</div>
```

```
These styles are contained in the design: Body/M: Font(…, size: 14, weight: 400, lineHeight: 20, letterSpacing: 0),
Heading/M: Font(…, size: 18, weight: 600, lineHeight: 28, letterSpacing: -2), Display/S: Font(…, size: 32, weight: 700,
lineHeight: 40, letterSpacing: -0.5), text/muted: #6B7280, Label/L: Font(…, size: 16, weight: 600, lineHeight: 24, letterSpacing: 0).
```

Every `var(--name,value)` is a value with a variable. Bare type values come from the text style with the same size, weight and line height. The rest has no variable: the card width, the badge's fill, sizes and radius, the 4 px gap in the price row, the CTA height and the color of "/month". The check icon's color isn't here at all. The linked SVG has `stroke="#3366CC"`.

## Step 2: `get_variable_defs`

The whole card, as a cross-check:

```json
{
  "text/default": "#171717", "text/muted": "#6B7280", "text/on-primary": "#ffffff", "surface/0": "#ffffff",
  "var(--color-primary-500)": "#3366cc", "space/200": "8", "space/400": "16", "radius/md": "8", "radius/lg": "12",
  "Heading/M": "Font(family: \"Inter\", style: Semi Bold, size: 18, weight: 600, lineHeight: 28, letterSpacing: -2)",
  "Display/S": "Font(family: \"Inter\", style: Bold, size: 32, weight: 700, lineHeight: 40, letterSpacing: -0.5)"
}
```

Two traps, both caught by comparing with step 1:

- **`text/muted` is here once, as `#6B7280`.** Step 1 shows two colors: `#737373` from the variable on the feature labels, and `#6b7280` without a variable on "/month". The file has a paint style *and* a variable with this name. The list shows only the style. Going by this list, the feature labels would get the wrong gray.
- **`letterSpacing: -2` and `-0.5` have no unit.** The first is percent (−2% of 18 px is −0.36 px), the second is px. Step 1 has both in px.

## Step 3: `get_metadata`

```xml
<symbol id="1:18" name="Pricing card" x="100" y="100" width="280" height="252">
  <frame id="1:19" name="Badge" x="16" y="16" width="108" height="24">…</frame>
  <text id="1:21" name="Plan name" x="16" y="48" width="47" height="28" />
  <frame id="1:34" name="CTA" x="16" y="188" width="248" height="48">…</frame>
</symbol>
```

This card didn't need the call, because step 1 had every size, padding and gap. It is here to show the response. The content starts at x = 16, so the padding is 16. The badge ends at 16 + 24 = 40 and the plan name starts at 48, so the gap is 8.

## Step 4: `use_figma`

One question is left: does the check icon's color have a variable? Step 2 can't say. `--color-primary-500` is in that list, but the CTA already uses it. The icon's stroke, read directly, settles it:

```
Check icon  stroke #3366cc, no variable
```

`get_variable_defs` on the icon's own node would also have answered this. The badge and "/month" need no extra call: the gradient is linear, so step 1 has both stops, and `#6b7280` matches one paint style in the list at the end of step 1, `text/muted`.

## Step 5: the screenshot

It came with step 1. The badge sits top left, the price and "/month" share a baseline, and the CTA is filled. Nothing was measured from it.

## Step 6: map to the repo

| Figma | Repo | Same value? |
|---|---|---|
| `surface/0` `#ffffff` | `surface` `#fafafa` | **no: drift** |
| `--color-primary-500` `#3366cc` | `primary-500` `#3366cc` | yes |
| `Heading/M` 18/28, 600 | `text-lg` (18/28) `font-semibold` (600) | yes |
| −0.36 px at 18 px = −0.02em | `tracking-tight` is −0.025em | **no: no token fits** |
| `Display/S` 32/40, 700 | `text-3xl` is 30/36, `text-4xl` is 36/40 | **no: no token fits** |

`surface` stays in the code by name. The difference goes in `docs/design-drift.md`.

## The table

```
File: AbC123dEf456GhI789jKl0   Node: 1:18   State: default   Mode: Light

element       | property      | Figma value                              | repo token / class                | source component
--------------+---------------+------------------------------------------+-----------------------------------+-----------------
Card          | bg            | surface/0 #ffffff                        | bg-surface = #fafafa, KNOWN DRIFT | <Card>
Card          | width         | 280px, NO VARIABLE                       | w-70                              | <Card>
Card          | padding       | space/400 16px                           | p-4                               | <Card>
Card          | gap           | space/200 8px                            | gap-2                             | <Card>
Card          | radius        | radius/lg 12px                           | rounded-xl                        | <Card>
Badge         | bg            | gradient #fff4cc to #ffd6a5, NO VARIABLE | none, ask the designer            | <Badge>
Badge         | height        | 24px, NO VARIABLE                        | h-6                               | <Badge>
Badge         | padding-x     | 10px, NO VARIABLE                        | px-2.5                            | <Badge>
Badge         | radius        | 12px, NO VARIABLE                        | rounded-xl                        | <Badge>
Badge label   | type          | Body/M 14/20 400                         | text-sm font-normal               | <Text>
Badge label   | color         | text/default #171717                     | text-ink                          | <Text>
Plan name     | type          | Heading/M 18/28 600                      | text-lg font-semibold             | <Text>
Plan name     | letterSpacing | -0.36px (-2% of 18px)                    | none, ask the designer            | <Text>
Plan name     | color         | text/default #171717                     | text-ink                          | <Text>
Price row     | gap           | 4px, NO VARIABLE                         | gap-1                             | (layout)
Amount        | type          | Display/S 32/40 700                      | none, ask the designer            | <Text>
Amount        | letterSpacing | -0.5px                                   | none, ask the designer            | <Text>
Amount        | color         | text/default #171717                     | text-ink                          | <Text>
Period        | type          | Body/M 14/20 400                         | text-sm font-normal               | <Text>
Period        | color         | style text/muted #6b7280, NO VARIABLE    | none, ask the designer            | <Text>
Feature list  | gap           | space/200 8px                            | gap-2                             | (layout)
Feature       | gap           | space/200 8px                            | gap-2                             | (layout)
Feature label | type          | Body/M 14/20 400                         | text-sm font-normal               | <Text>
Feature label | color         | text/muted #737373                       | text-muted                        | <Text>
Check icon    | stroke        | #3366cc inside the SVG, NO VARIABLE      | stays in the SVG, ask             | <Icon>
CTA           | bg            | --color-primary-500 #3366cc              | bg-primary-500                    | <Button>
CTA           | radius        | radius/md 8px                            | rounded-lg                        | <Button>
CTA           | height        | 48px, NO VARIABLE                        | h-12                              | <Button>
CTA label     | type          | Label/L 16/24 600                        | text-base font-semibold           | <Button>
CTA label     | color         | text/on-primary #ffffff                  | text-on-primary                   | <Button>
```

The card width, the badge sizes, the price row gap and the CTA height have no variable in Figma, but the repo's scale has each exact value. Using that step is fine. The note stays, so the designer can bind them.

**For the designer:**

1. `text/muted` is both a paint style (`#6b7280`) and a variable (`#737373`). Which one should "/month" use?
2. No token for the badge gradient, the 32/40 price, or the two letter spacings. New tokens, or should the design move to existing ones?
3. The check icon has `#3366cc` typed in. Should it follow `--color-primary-500`?

**For the drift log:** `surface` is `#fafafa` in the repo and `#ffffff` in Figma.

**Not looked at:** dark mode. The file has one mode.

The table now goes to **`design-fidelity-verify`**.
