# LocalPad design system

Black on white, thin lines, a lot of room. This is the system as built. The values are the tokens at the top of
`src/styles/base.css`; use the token, not the number.

Two questions settle most choices. Can someone see what they can press, and what happened after they pressed it?
Does the same thing look the same as on the last page?

## Space

`--s-1` 4, `--s-2` 8, `--s-3` 12, `--s-4` 16, `--s-5` 20, `--s-6` 24, `--s-8` 32, `--s-10` 40, `--s-12` 48, `--s-16` 64,
`--s-24` 96, `--s-32` 128. Every margin, padding and gap comes from here.

| Where | Use |
| --- | --- |
| Inside a control, icon to label, label to field | 4 to 12 |
| Inside a panel | `--pad-panel`, 20 on a phone to 32 on a desktop |
| Row in a small list (facts, requests) | 8 or 12 above and below |
| Row in a table or ledger | 16 |
| Row with a title of its own | 20 |
| Heading to the thing it introduces | 48 |
| Between columns of text | 48 or 64 |
| Between sections, and above the footer | `--section`, 96 on a phone to 160 on a wide screen |
| Page edge | `--gutter`, which is narrower at 800px and below |

- Things that belong together sit closer than things that don't.
- A nudge of 1 to 3px to line up a letter or an icon is fine. Room kept for a drawing may have its own size. Say so in a comment.
- The top of every page is `.page-head` (or `.proof-head`): 96 above, 64 below, 48 and 32 on a phone. It is set once, in `shell.css`.

## Corners

`--r-small` 8, `--r-control` 12, `--r-card` 16, `--r-panel` 24, `--r-round`.

A corner inside another is the outer corner minus the padding between them. A menu is 16 with 4 of padding, so its items
are 12. A field is 12 with 4 of padding, so the button in it is 8.

| Part | Corner |
| --- | --- |
| Buttons, compact selectors | round |
| Fields, notices, menu items | 12 |
| Menus | 16 |
| Panels, sheets, chat bubbles, one-line composer | 24 |

## Borders

Always 1px.

| Token | For |
| --- | --- |
| `--line` | Around a box, between sections, where a list opens and closes |
| `--line-soft` | Between rows inside one list or one box |
| `--line-field` | The edge of something you type in or choose. At least 3:1 against white, `--recessed` and `--raised` |
| `--line-strong` | Hover and selected |

- One line per edge. If the next block starts with a line, the list above it doesn't close with one.
- The first row of a list gets `--line` from one rule in `base.css`. Add a new list there.
- No box in a box in a box. If space already separates two things, leave the line out.
- `--line-field` is for fields only. On a panel it looks like something to type in.

## Panels

One recipe: `--raised`, 1px `--line`, `--r-panel`, `--pad-panel`. The black panels (the note and the ending on the home
page, the route on Technology) keep the padding and corner and need no border. Only overlays have a shadow,
and the chat window on the first screen, which floats above the threads.

## Controls

`--h-control` 44 is the height of every button, menu item and link in a list. `--h-field` 52 is the height of a field. `.btn-small` is narrower, not lower.

| State | Button | Main button | Quiet button | Field |
| --- | --- | --- | --- | --- |
| Rest | `--line` | black | no edge | `--line-field` |
| Hover | `--line-strong`, light grey fill | `--body` | underline | `--muted` edge |
| Pressed | scales to 0.97 | same | same | |
| Focus | 2px black outline, 3px away | same | same | black edge and a 3px ring |
| Off | half as strong | `--fill` | half as strong | |
| Wrong | | | | `--warn` edge, and the reason in words under it |

One black button per view: the thing most people came to do. A link in text is underlined. A control sits next to what it changes.

Overlays are a centered sheet on a desktop and a full-width sheet from the bottom on a phone.

## Colour

`--ground` page, `--raised` panels, `--recessed` fields, `--fill` chosen or off. `--text` headings and values, `--body`
reading text, `--muted` hints. `--warn` is the only hue, for something wrong, and never without words. No glow, no gradient text.

## Type

- Geist for everything, Geist Mono for addresses, tickers, file names and hashes.
- Gelasio italic only for a line quoted word for word from a note. Headings stay in one font.
- Two weights: 400 to read and for headings from 40 up, 500 for buttons, names and small headings.
- Large headings are light and calm: 400, -0.035em, 1.1 line height. Size does the work, not weight.
- Eight sizes. Take the token, never a number.

| Token | Desktop | Phone | For |
| --- | --- | --- | --- |
| `--t-13` | 13 | 13 | Hints, mono details |
| `--t-15` | 15 | 15 | Buttons, small text, table notes |
| `--t-17` | 17 | 17 | Reading text, fields and their labels |
| `--t-20` | 20 | 20 | Lead text, names in a row |
| `--t-28` | 28 | 26 | Titles of panels and steps |
| `--t-40` | 40 | 34 | Headings inside a page |
| `--t-48` | 48 | 36 | Headings of sections |
| `--t-68` | 68 | 46 | The one title at the top of a page |

Words fitted inside a drawing, such as the closing line and the request counter, keep a size of their own.

## Logo

The mark and the name are one piece: name in Geist 600 at `--t-20`, -0.03em; mark 22px tall on the same middle line; 8px between them.
The same size on a phone. Larger uses keep the proportions: the mark is about as tall as the type size.

## Icons

- One set, drawn in `src/components/Icon.tsx`: a 20px grid with one 1.5px line, round ends. Play, stop and more are solid.
- Two sizes: 16 beside words, 20 alone in a button. The line is 1.5px in both.
- An arrow that leaves the corner (`arrow-out`) means another site or a new tab. `arrow` and `right` stay on this site.
- An icon without a word needs a name for screen readers, and a word wherever there is room.
- Marks of other projects are in `TechMark.tsx`.

## Thin lines

- Thread drawings go through `Fine` or `fineRatio` (`src/lib/fine.ts`), which draws them at twice the size on ordinary screens.
- About 1px wide or more. Make a line lighter with colour, not by making it thinner.
- Leave about 3px between threads where they are open. Fade their ends.

## Do

- Start everything in a section on the same left edge, and share columns between rows.
- Keep the same part the same on every page. Change it in `base.css` or `shell.css`, not where you noticed it.
- Run `BASE=http://localhost:3000 node scripts/design-audit.mjs` against a running build. It lists what is off the scale. A few drawings are, on purpose.

## Don't

- Write a new px value because it looks right on one screen.
- Add a border to fix spacing.
- Signal something with colour alone.
