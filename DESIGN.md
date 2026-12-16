---
name: Linara
description: Presko Haven, Calm Sage and Apricot. The manager's view of a household run on fair terms, drawn for a 375px phone.
colors:
  header-green: "#3D5A45"
  header-green-deep: "#2F4636"
  apricot: "#E09F67"
  apricot-tint: "#FBE6D5"
  apricot-deep: "#9A5523"
  apricot-ink: "#2A1A0C"
  accent-word: "#BD6A28"
  sage-tint: "#DCE8DC"
  neutral-tint: "#E4E8E1"
  muted-ink: "#55625A"
  faint: "#7C877F"
  cream: "#F5EFE6"
  grey-chip: "#EEF0EC"
  rose-chip: "#FBE0D8"
  rose-ink: "#9A3B1E"
  soft-blue: "#E3E7F2"
  ring-track: "#C8D1C8"
  background: "#F5F6F3"
  ink: "#1E2B20"
  card: "#FFFFFF"
  destructive: "oklch(0.55 0.18 27)"
typography:
  screen-title:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  date-line:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  card-title:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.25
  switcher:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.84375rem"
    fontWeight: 700
    lineHeight: 1.2
  item:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.55
  small:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: 1.5
  chip:
    fontFamily: "Poppins, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.625rem"
    fontWeight: 600
    lineHeight: 1.2
rounded:
  field: "10px"
  button: "12px"
  card: "17px"
  sheet: "24px"
  full: "9999px"
spacing:
  card-pad: "12px"
  card-gap: "8px"
  well-gutter: "12px"
  header-overlap: "28px"
  tap-target: "44px"
  column-max: "30rem"
components:
  button-primary:
    backgroundColor: "{colors.header-green}"
    textColor: "{colors.card}"
    typography: "{typography.item}"
    rounded: "{rounded.button}"
    padding: "8px 20px"
  button-primary-hover:
    backgroundColor: "{colors.header-green-deep}"
  button-outline:
    backgroundColor: "{colors.card}"
    textColor: "{colors.header-green}"
    typography: "{typography.item}"
    rounded: "{rounded.button}"
    padding: "8px 20px"
  button-apricot:
    backgroundColor: "{colors.apricot}"
    textColor: "{colors.apricot-ink}"
    typography: "{typography.item}"
    rounded: "{rounded.full}"
    padding: "8px 20px"
  button-danger:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.card}"
    typography: "{typography.item}"
    rounded: "{rounded.button}"
    padding: "8px 20px"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "12px"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.item}"
    rounded: "{rounded.field}"
    padding: "4px 12px"
  chip-todo:
    backgroundColor: "{colors.grey-chip}"
    textColor: "{colors.muted-ink}"
    typography: "{typography.chip}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  chip-onit:
    backgroundColor: "{colors.apricot-tint}"
    textColor: "{colors.apricot-deep}"
    typography: "{typography.chip}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  chip-done:
    backgroundColor: "{colors.sage-tint}"
    textColor: "{colors.header-green}"
    typography: "{typography.chip}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  chip-onhold:
    backgroundColor: "{colors.rose-chip}"
    textColor: "{colors.rose-ink}"
    typography: "{typography.chip}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  alert-strip:
    backgroundColor: "{colors.apricot-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.button}"
    padding: "10px 12px"
  nav-tab-active:
    backgroundColor: "{colors.card}"
    textColor: "{colors.header-green}"
    typography: "{typography.chip}"
---

# Design System: Linara

## Overview

**Creative North Star: "Presko Haven: Calm Sage and Apricot"**

Presko Haven is the design the app now ships. It replaces the earlier pine,
terracotta and Literata description. The source is the client's design
reference, "Linara app design reference, Manager side" (eleven pages, kept in
`documentation/specs/presko-haven-ref/`), and `src/styles.css` holds the tokens.
Where this file and `src/styles.css` disagree on a value, the CSS wins and this
file is wrong.

The look is a deep sage-green header over a pale grey-green page, with white
cards that sit close together and one warm apricot accent. One typeface,
Poppins, carries the whole hierarchy through weight. Everything is drawn for a
375px phone and stays fluid from there: the app is one phone-width column on
every screen size.

**Key Characteristics:**
- Header green on every screen, white cards on a near-white sage page, apricot
  for sending and attention.
- One typeface (Poppins, a placeholder), weight for hierarchy, sizes from a
  fixed scale.
- Cards stacked 8px apart, rows inside them split by thin lines, one main
  action per card.
- Very soft shadows, soft rectangles for actions, pills only for status.
- Long help text sits behind a "?" or "Learn more", never in the card.

## Colors

Seven main colours and where each goes (reference page 3), plus supporting
shades. The values are fixed hex. Tailwind names are the token name, for
example `bg-header-green`, `text-muted-ink`, `border-neutral-tint`.

### Main colours
- **Header green** (`header-green`, #3D5A45): the header on every screen, main
  buttons (Add, Save), the active tab in the bottom bar, the logo tile, focus
  rings, `primary`.
- **Apricot** (`apricot`, #E09F67): send and quick-action buttons, alert dots
  ("!"), the budget progress bar, the outline of a selected item, the title in
  a help bubble, `accent`. Never carries words.
- **Ink** (`ink`, #1E2B20, also `foreground`): all headings and normal text,
  and tooltip bubbles.
- **Background** (`background`, #F5F6F3): the screen behind the cards, and
  input boxes before you type (on the login frame).
- **Sage tint** (`sage-tint`, #DCE8DC): "Done" chips, the "?" and "i" circles,
  avatar circles, language tags.
- **Apricot tint** (`apricot-tint`, #FBE6D5): "On it" chips, rest days in the
  week strip, alert boxes, the account initials circle.
- **Neutral tint** (`neutral-tint`, #E4E8E1): lines between rows, card and
  input borders, the empty part of progress bars and rings, `border` and
  `input`.

### Supporting shades
- **Header green deep** (`header-green-deep`, #2F4636): the logo tile on the
  header, hover and pressed green.
- **Apricot deep** (`apricot-deep`, #9A5523): words on apricot tint.
- **Apricot ink** (`apricot-ink`, #2A1A0C): words on apricot buttons.
- **Accent word** (`accent-word`, #BD6A28): the one accent word in a heading,
  on light backgrounds only.
- **Muted ink** (`muted-ink`, #55625A): small grey text, helper lines,
  inactive tab labels.
- **Faint** (`faint`, #7C877F): struck-through text, placeholders, inactive
  marks. Not for small words.
- **Cream** (`cream`, #F5EFE6): the logo bar, and the stroke on the logo tile.
- **Grey chip** (`grey-chip`, #EEF0EC): "To do" chips, the secondary and muted
  fill.
- **Rose chip** (`rose-chip`, #FBE0D8): "On hold" chips and error strips.
- **Rose ink** (`rose-ink`, #9A3B1E): words on rose, field errors.
- **Soft blue** (`soft-blue`, #E3E7F2): the third avatar tint.
- **Ring track** (`ring-track`, #C8D1C8): the unchecked task ring, and the
  hover fill of the "?" and "i" circles.
- **Card** (`card`, #FFFFFF): every card, sheet and input surface.
- **Destructive** (`destructive`, `oklch(0.55 0.18 27)`): errors and
  irreversible actions. 5.2:1 both as text on white and under white text.

### Status
Semantic tokens in `src/styles.css`. The `-ink` value is for text, on white and
on its own `-soft` tint; the bare value is for fills, bars and dots only.
- **Done** (`status-done`, `status-done-soft`, `status-done-ink`): header
  green, sage tint, header green.
- **Late** (`status-late`, `status-late-soft`, `status-late-ink`): late,
  overdue, over budget, money that does not add up. `status-late` is
  `oklch(0.55 0.18 35)`; soft and ink are rose chip and rose ink.

Team and role colours (`teams.constants.ts`, `people.constants.ts`) are
categories, not status, and keep their own hues. Nothing else hard-codes a
colour or uses Tailwind's stock palette.

### Old names
`pine`, `pine-deep`, `terracotta`, `terracotta-soft`, `terracotta-ink`, `sand`,
`sand-deep`, `card-cream`, `pine-teal` and `terracotta-gold` still exist in
`src/styles.css`. They are aliases that now hold Presko Haven values, kept only
so screens not yet migrated repaint in one step. Do not use them in new code,
and replace them when you touch a file. The mapping is: `pine` to
`header-green`, `pine-deep` to `header-green-deep`, `terracotta` to `apricot`,
`terracotta-soft` to `apricot-tint`, `terracotta-ink` to `apricot-deep`,
`sand` to `background`, `sand-deep` to `grey-chip`, `card-cream` to `card`.

### Named Rules
**The Accent Word Rule.** The accent word (`accent-word`) appears once in a
heading, on a large bold heading on a light background: "Let's sign in",
"Your households". On dark green the word is apricot, on apricot it is header
green. Never in body text or small labels.

**The Readable Apricot Rule.** Plain apricot never carries words. Words on
apricot tint use apricot deep; words on an apricot button use apricot ink
(white on apricot is about 2.2:1).

## Typography

**One typeface:** Poppins, with `ui-sans-serif, system-ui, sans-serif` behind
it. Poppins is a placeholder: no font has been asked for, and the client has
not picked a final one (see Open items). Display, body and the "Linara"
logotype all resolve to it through `--app-font-sans`, `--app-font-display` and
`--app-font-wordmark`.

**Weights:** Regular 400 for body, Medium 500 for captions, SemiBold 600 for
titles and buttons, Bold 700 for screen titles. `h1` to `h3` default to
SemiBold.

### Hierarchy
The scale is drawn for 375px and is set in rem, so it follows the reader's
text-size setting. Use the named classes, never arbitrary sizes.
- **Screen title** (`text-screen-title`, 22px, Bold, 1.1): white on the header.
- **Date line** (`text-date-line`, 18px, Bold, 1.1): the date in the header,
  the heading of a login card, big figures.
- **Card title** (`text-card-title`, 14px, SemiBold, 1.25): every card's title.
- **Switcher name** (`text-switcher`, 13.5px, Bold, 1.2): the household name in
  the switcher.
- **Item** (`text-item`, 13px, SemiBold, 1.5): list row titles, buttons, input
  text.
- **Body** (`text-body`, 12px, Regular, 1.55): normal text.
- **Small** (`text-small`, 11px, Regular, 1.5, Muted ink): small lines, helper
  text, labels.
- **Chip** (`text-chip`, 10px, SemiBold, 1.2): status chips and nav labels.

Headings use line height 1.1 and letter spacing -0.02em (`--heading-tracking`).
Body text uses line height 1.5 to 1.6. `text-xs` stays at 13px as a floor for
screens not yet redrawn.

### Named Rules
**The Scale Rule.** New code uses the eight sizes above. Old `text-sm`,
`text-base`, `text-lg`, `text-xl`, `font-display` and arbitrary sizes are
replaced when a file is migrated.

## Layout

**The frame.** Every manager screen shares one frame (reference page 6):
1. A green header with the household switcher on the left (household name and
   the person's role, tap to switch) and the account initials on the right
   (opens the account sheet). Under them the date line, then the screen title
   with its "?" tooltip.
2. A content well on the `background` colour. The first card overlaps the
   header by 28px.
3. Cards stacked 8px apart, 12px side padding, each with a card title and a
   "?" after it.
4. A fixed bottom bar with five tabs in this order: Today, Schedule, Pantry,
   Money, People. The labels are fixed.

The header has a rounded bottom (24px) and a faint round decoration in white at
5%, clipped by the header. A signed-out visitor or a loading session gets the
frame without the switcher and account button. An offline state shows as a small
chip in the header line; being online says nothing.

**The column.** The content, the header contents, the bottom bar's tabs and the
sheets sit in one column, `max-w-[30rem]`, on all screen sizes. There is no
desktop layout: on a wide screen the phone column is centred.

**Page chrome.** Each page drops its own `h1` and intro text: the header shows
the title and its tooltip. Section headings become card titles.

### Sheets
Two bottom sheets open from the header (reference page 7), both through
`BottomSheet`:
- **Your households**, from the switcher: white sheet. The current home is a
  sage tint card with a green border and a tick; "Create a new household" has a
  "+" tile; "Join with a code" has an apricot tint key tile.
- **Account**, from the initials: `background` sheet. Name and email at the top,
  then for a manager the "Your plan" row with an apricot "See plans" button,
  then Language, Privacy policy and terms, Log out. A member's sheet has no
  plan row, because only managers pay.

Both sheets have a 24px top radius, a small grab bar, a 260ms slide and fade,
and sit above the bottom bar.

## Elevation & Depth

Very soft shadows (reference page 9). Cards rest with a hairline lift and no
inset highlights. Layering, top to bottom: toasts, sheets, modals and help
bubbles (z-50), the bottom bar (z-40).

### Shadow Vocabulary
- **Soft** (`shadow-soft`): every card at rest.
  `0 1px 2px 0 rgb(30 43 32 / 0.04), 0 2px 8px -2px rgb(30 43 32 / 0.06)`.
- **Lift** (`shadow-lift`): sheets, help bubbles, modals.
  `0 8px 28px -8px rgb(30 43 32 / 0.16), 0 2px 8px -2px rgb(30 43 32 / 0.06)`.

### Named Rules
**The Paper, Not Plastic Rule.** If you see a card's shadow before its content,
it is too strong. Only floating layers lift.

## Shapes

Radius base is 12px. Cards are 17px (`rounded-card`), buttons 12px
(`rounded-button`), fields 10px (`rounded-field`). Sheets round their top
corners at 24px and sit flush to the bottom edge. The header rounds its bottom
at 24px. Full round is for things round by nature: status chips, avatars,
apricot buttons, quick chips, the "?" and "i" circles, progress bars.

**The Pills-Mean-State Rule.** A status chip is a pill and is never tappable.
The two tappable pills are the apricot send button and the quick request chip,
because the reference draws them that way.

## Components

Reuse these instead of drawing new ones (reference page 9). They live in
`src/components/ui/` and `src/components/shared/`. If a block cannot do what a
screen needs, build the piece locally in the feature folder; do not fork or
edit the shared one.

### Buttons
One main action per card, 12px radius, at least 44px tall, SemiBold 13px.
- **Main** (`default`): header green, white text; hover goes to header green
  deep.
- **Outline**: white, header green text, neutral tint border; hover fills with
  `background`.
- **Apricot**: send or quick action. Fully rounded, apricot fill, apricot ink
  text.
- **Secondary, ghost, link**: grey chip fill, no fill, and underlined text,
  all in header green.
- **Destructive**: destructive fill, white text; only as the confirming step,
  never the first tap.
- **Icon**: 44px square.
- Every button has hover, pressed (scale 0.98), focus-visible and disabled
  (50% opacity) states.

### Status chips
Small pills on the right of a row. `StatusChip` takes one of four statuses:
- `todo` (To do, not started): grey chip fill, muted ink text.
- `onit` (On it, in progress): apricot tint fill, apricot deep text.
- `done` (Done, finished): sage tint fill, header green text.
- `onhold` (On hold, blocked, late or needs attention): rose chip fill, rose
  ink text.

The chip text is the screen's existing translated label. Status is never shown
by colour alone.

### List rows
`ListRows` and `ListRow`: an optional leading piece (avatar or task ring), a
SemiBold title, a small muted line, and a trailing piece (usually a chip). Rows
are at least 44px tall and split by `neutral-tint` lines. A finished row's title
is struck through in faint. A row with a handler is a button with a hover wash,
a pressed state and a focus ring.

### Avatars
Initials in a tinted circle, sizes 28, 32 and 40px. There are four tints: sage,
apricot tint, soft blue and grey chip. Pass `colorKey` (the person's id) so a
person keeps the same colour everywhere; without it the tint comes from the
initials. Only the first two characters show.

### Week strip
`WeekStrip` (Schedule): seven cells with a 6px gap. Today is header green with
white text, rest days are apricot tint with apricot deep text, other days are
white. A selected day that is not today gets an apricot outline. It exposes
`aria-current` and `aria-pressed`.

### Progress
`ProgressBar` is a 6px rounded bar on a neutral tint track; apricot for money
spent, green for tasks done. `ProgressRing` is a round version with the count in
the middle, header green on a neutral tint track. Both expose
`role="progressbar"` with values, clamp to range, and animate only transform.

### Quick request chips
`QuickChip`: tap to send, and it turns header green once sent. Outlined on
`background` before. Reports `aria-pressed`, and a second tap does nothing.

### Input fields
`Input` and `Textarea`: white, 1.5px neutral tint border, 10px radius, 44px
tall, placeholder in faint. The border turns header green when active and
destructive when `aria-invalid`. `Field` adds a label and error.

### Cards
`Card`: white, 17px radius, soft shadow, 12px padding. `CardTitle` is the 14px
SemiBold title. Cards sit 8px apart on `background`. No card inside a card.

### Alert strip
`AlertStrip`: apricot tint with an apricot "!" dot, or `tone="rose"` with a rose
ink dot for errors. 12px radius. One alert per card. Never hide an error,
warning, amount or deadline behind a tooltip.

### Bottom navigation
`BottomNav`: a white bar, flush to the bottom, with a thin neutral tint top
line and the home-indicator inset inside it. Tabs sit in the phone column.
Active: header green icon and label plus a short green bar under it, so the
active tab is never shown by colour alone. Inactive labels are muted ink
(the reference draws them in faint; muted ink is used for contrast). Labels are
10px SemiBold.

### Header
`TopBar`: described under Layout. The household switcher and account button
open the two sheets. The screen title is white Bold with a white "?"
(`HelpTip tone="onGreen"`).

### Bottom sheets and modals
`BottomSheet` is built on the Radix dialog: focus trap, focus returns to the
opener, Escape and outside tap close it, and the body does not scroll behind
it. The title can carry one accent word. The existing `Modal` stays for forms
and confirmations: a bottom sheet on phones, a centred card from 640px up.

### Login frame
`AuthFrame` (reference page 5) is shared by sign in, create account and reset
password:
- A header green top with large soft circles, a back button top left (web
  only), and a language chip top right (translate icon and the language tag).
- A logo line: the logo tile, "Linara" in white Bold, and the tagline.
- A white card that overlaps the green top. Heading with one accent word in
  accent word, then a short muted hint.
- Fields: a small SemiBold green label above, a `background` fill that turns
  white with a dark 1.5px border on focus. Password has an eye button.
- One main button, full width. Under it a switch link: a grey question and a
  green Bold link.
- The legal line ("By continuing, you agree to our Terms and Privacy Policy")
  at the bottom of sign in and create account.
- The column is the same 30rem, centred on wide screens.

### Help pattern
Long descriptions go behind a tooltip (reference page 8). The icon depends on
what it sits next to:
- A titled part gets a "?" right after the title (`HelpTip`).
- Text with no title gets an "i" and the words "Learn more" (`LearnMore`).
- Never both. A screen title keeps its "?" and never adds "Learn more".

The "?" and "i" sit in an 18px sage tint circle with green text, with a 44px
tap area. "Learn more" is green SemiBold small text. The bubble is `ink` with
white text and an apricot title, one or two short lines, 12px radius, and
closes on tap outside or Escape.

### Logo
The logo tile is a deep header green rounded square with an apricot roofline
check and a cream "i". It is drawn from tokens and is interim until a designer
delivers the final mark.

## Wording

Reference page 10. Same header, colours and bottom bar for every role; only the
content changes.
- **Roles.** A manager sets up the household, invites people and pays for the
  plan, sees the whole household and is the only one who sees Your Plan. A
  member joins with an invite code, picks their own language and never pays.
- **Use** manager or household manager, member or household member, household,
  the plan names Free, Pro and Premium, and the fixed tab names Today,
  Schedule, Pantry, Money, People.
- **Do not use** admin or organiser, helper, family, Normal (Pro was formerly
  called Normal), or other tab names.
- **British English**: colour, organise, cancelled.
- **Taglish** only in sample tasks or notes, never in buttons or labels.
- **Short and plain**: two or three lines at most, warm and human. No marketing
  words, no em dashes in copy. Names like Lorna and Ana are samples only.
- Strings come through the i18n helpers in all five locales (English,
  Filipino, Spanish, Chinese, Japanese). Longer labels must still fit in every
  language.

### Plans
Free: 1 household, 1 member, no co-managers, PHP 0. Pro: 3 members, 1
co-manager, plus Pantry and groceries. Premium: 3 households, unlimited
members, 3 co-managers, plus teams and labels and remote manager. Every plan
includes rest days, leave and a downloadable work record. Pro and Premium
prices are not confirmed (see Open items); show them as "To confirm".

## Motion

Motion carries meaning: feedback, continuity, guidance. As shipped:
- Animate `transform` and `opacity` only. Colour changes on hover are allowed
  on buttons and rows; never layout properties, and not `transition-all` on new
  code.
- 150 to 250ms, `cubic-bezier(0.2, 0.8, 0.2, 1)`. Sheets take 260ms.
- Pressed state is a small scale (0.95 to 0.99). Progress fills scale from the
  left edge.
- Every animation has a `motion-reduce:` fallback: no transition, no scale, no
  slide.
- No glows, no blur, no gradients, no looping animation.

## Accessibility

- Tap targets are at least 44px. A smaller visual can sit inside a 44px hit
  area (the "?" circle is 18px inside 44px).
- Every interactive element has distinct hover, pressed, focus-visible and
  disabled states. Focus is a 2px `header-green` ring with a 2px offset (white
  on the green header).
- Contrast: inactive tab labels use muted ink, not faint. Accent word only on
  large bold headings. Apricot buttons take apricot ink text. Words on tints
  use the matching deep or ink colour. Faint is for placeholders and struck
  text, not for small words.
- State is exposed to assistive technology (`aria-pressed`, `aria-current`,
  `role="progressbar"` with values, `role="status"` or `alert`) and never shown
  by colour alone.
- Icon-only controls carry an accessible name.

## Do's and Don'ts

### Do:
- **Do** use one main button per card, `outline` for the rest, `apricot` for
  send-style actions.
- **Do** put a "?" after a card title and "i Learn more" on untitled text.
- **Do** pass `colorKey` to `Avatar`.
- **Do** keep errors, warnings, amounts and deadlines visible.
- **Do** use the token names above, never raw hex.

### Don't:
- **Don't** use `pine`, `terracotta` or `sand` names in new code.
- **Don't** nest a card inside a card, or add a coloured stripe down its side.
- **Don't** use glows, gradients, blur or looping animation.
- **Don't** use icon tiles as decoration. An icon holder is fine only where
  the reference draws one (login choice rows, the household sheet tiles).
- **Don't** make a status chip tappable, or a tappable thing a chip.
- **Don't** show both "?" and "i Learn more" for the same part.

## The landing page exception

The landing page has its own design document coming. Until then it keeps the
look it shipped with: the earlier palette and typefaces, set on the landing root
through the `.landing` scope in `src/styles.css`, so the app redesign does not
repaint it. Nothing in this file applies inside that scope. What is pinned
there:
- **Typefaces:** Nunito Sans for body, Literata for display, Fraunces for the
  wordmark, and heading tracking -0.01em (`--app-font-*`, `--heading-tracking`).
  Headings inside `.landing` do not get the SemiBold default.
- **Shadows:** the earlier soft and lift shadows with inset highlights
  (`--app-shadow-soft`, `--app-shadow-lift`).
- **Palette:** `sand`, `sand-deep`, `pine`, `pine-deep`, `terracotta`,
  `terracotta-soft`, `terracotta-ink` and `ink` as the earlier OKLCH values.
- **Status:** `status-done*` in the earlier green, `status-late*` in the earlier
  red.
- **Semantic tokens:** `background`, `foreground`, `card`, `popover`,
  `primary`, `secondary`, `muted`, `muted-foreground`, `accent`,
  `accent-foreground`, `destructive-foreground`, `border`, `input`, `ring`, and
  `card-cream`, all pointed back at the earlier palette.
- **Presko Haven names:** `header-green`, `header-green-deep`, `apricot`,
  `apricot-tint`, `apricot-deep`, `apricot-ink`, `accent-word`, `sage-tint`,
  `neutral-tint`, `muted-ink`, `faint`, `cream`, `grey-chip`, `rose-chip`,
  `rose-ink` and `ring-track` are re-pointed at the earlier values, so shared
  components (buttons, plan comparison) match the page. `soft-blue` is not
  pinned.

## Open items

From reference page 11. Labels marked "to confirm" are waiting on the client and
are not final.
- Choose the final font to replace Poppins, if Poppins is not the one used.
- Confirm Pro and Premium prices with the client.
- Confirm whether the rest-owed and off-shift lines stay. They are kept in the
  app copy for now but flagged.
