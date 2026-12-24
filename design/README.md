# Jellybrid design system

Jellybrid shares one client across TV, desktop and phone. Preserve each device’s input model as the layout changes. This guide and [tokens.json](tokens.json) are usable without a design tool.

## 1. Foundations

Dark is the default palette. Light and high contrast are design previews. Some feature CSS still uses literal colors, so changing the tokens alone is insufficient to ship a complete theme.

| Layer | Example | Purpose |
| --- | --- | --- |
| Primitive | `palette/mint`, `space/8` | Raw value shared across roles |
| Semantic | `state/primary`, `text/selected` | A visual role in each mode |
| Component | `action/gap`, `touch/min` | Repeated sizing decision |
| Generated CSS | `--jb-action-gap` | Run `node tokens.cjs` from the project root |

Use categorical colors for distinct groups, sequential colors for ordered amounts and diverging colors for values above and below a reference. Always include labels or shapes. Evaluate contrast in context before using data colors for text.

Use the locally bundled Inter variable font on TV, desktop and mobile, with Segoe UI and Arial as fallbacks. Use a monospaced face for code. Each type entry contains size, line height, tracking and weight. Browser titles scale with the viewport. Wrap detail text. A truncated poster caption needs a complete title on the detail page.

| Width in CSS pixels | Portrait columns | Wide items per row | Browser gutter |
| --- | --- | --- | --- |
| Up to 700 | 3 | 1.36, showing part of the next item | 4.5vw |
| 701 to 860 | 4 | 2 | 4.7vw |
| 861 to 1100 | 5 | 3 | 4.7vw |
| Above 1100 | 7 | 4 | 4.7vw |

TV uses a separate viewport and a seven-column portrait grid. Check short landscape screens at 500 px high and below. Keep focus rings and bottom navigation clear of scrollable content.

Use 4 px increments with a 2 px fine adjustment. Start with an 8 px icon gap, 12 px between cards, 16 px control padding and 24 px panel padding. Round controls by 4 px, cards by 8 px and panels by 12 px. Keep navigation icons on black and use mint to indicate selection. Reserve shadows for raised layers. Dim artwork behind copy. Check solid scrims before adding blur on a TV.

The reference timings are 130 ms for focus, 190 ms for shelf changes and 260 ms for artwork. Keep progress text readable during transitions. Use a stable placeholder and text status for reduced motion.

## 2. Component catalog

The Figma variants illustrate states. The table lists their closest implementation areas under `web/`.

| Group | Families | Code |
| --- | --- | --- |
| Actions | Primary action, secondary action, destructive action, icon action, key hint | `tv.js`, `screen.js` |
| Entry | Form field, password field, device code, setup step, search field | `setup.js`, `connect.js`, `tv.js` |
| Browse | Navigation, library tabs, account chip, poster card, episode row, season picker | `screen.js`, `library.js`, `episodes.js` |
| Source | Quality filter, track row, source badge, stream check | `tv.js`, `player.js` |
| Player | Transport, seek action, seek slider, playback progress, preference, caption stepper, caption swatch | `player.js`, `subtitles.js`, `episodes.js` |
| Feedback | Notice, dialog, loading, empty state, media placeholder | `tv.js`, `connect.js`, `setup.js` |

## 3. Patterns and regression examples

Use fixture profiles and the same viewport for both captures. `npm run test:layout` creates local screenshots and checks key positions. Review line breaks, focus visibility and readability in the captures. The `BASELINE=1` flag saves reference images and skips the final geometry assertion. Leave it unset for validation.

| Flow | Test screen | Review rule |
| --- | --- | --- |
| Choose a library | 844 × 390 · Landscape | Use a compact two-column layout on short screens. All four choices now fit in the initial viewport. Keep vertical scrolling available for large text. |
| Browse the shelves | 874 × 650 · Compact desktop | Let the hero grow with the copy. The test title and synopsis fit, with the details button clear of the next row. Poster captions still use a deliberate limit. |
| Resume an episode or movie | 320 × 640 · Phone | The heading wraps to its natural height and the heart stays anchored at the top. Scroll down for source and track settings. Bottom navigation has a reserved inset. |
| Compare versions | 320 × 640 · Phone | Use two levels of information. Quality and size come first, followed by wrapping format and track information. The checks remain visible below the list. |
| Control playback | 740 × 360 · Landscape | Reserve a separate top line and bottom inset. Audio, subtitle and fullscreen targets have a 44 px minimum. The player here uses a fixed layout fixture. |
| Join Watch Together | 320 × 568 · Phone | Use matching 44 px targets and center the heading between them. Place the SVG strokes at the center of the close button. Test at rest, on hover and on focus. Keep Join visible. |
| Navigate the TV grid | 1280 × 720 · TV simulation | Anchor the navigation to the screen midpoint. Keep the account label bounded and make tabs scroll if they outgrow the row. Confirm actual webOS text metrics on hardware. |

Keep Quick Connect sign-in, phone remote pairing and Watch Together separate. Pairing grants remote control. Party guests use their own media access. Each person’s favorites and progress depend on their media server accounts.

## 4. Brand and media

Use [the Jellybrid SVG](../web/jellybrid.svg) at 24 px or larger and leave at least half its height clear around the mark. Run `npm run package` with a configured origin to generate the launcher PNGs. Keep the icon set on a 24-unit grid. Center the ink as well as the target. Mirror directional navigation for right-to-left interfaces while preserving time direction.

Use 2∶3 artwork for posters, 16∶9 for episode stills and square images for avatars. Keep faces clear of title copy. Use text when art is missing and preserve the proportions of logos. Never make sound or vibration the only confirmation of an action.

## 5. Voice and content

Write for a person watching from across the room. Give each message one job, then show the next useful action.

**Action labels.** Use short verbs in sentence case. Keep a visible label beside every sign-in field. Explain icon buttons to assistive technology and show the same wording in help. Resume   ·   Start over   ·   Remove from Continue Watching

**Availability.** Local file means the viewer can play a Jellyfin item. Streaming only means the matching local episode is absent. Unconfirmed means track data is still missing. Checking tracks → English audio available

**Waiting and recovery.** Name the operation while it runs. On failure, say what happened and offer a safe way back. Keep raw server responses and addresses out of the interface. Couldn’t reach Jellyfin. Check the server and try again.

**Empty and destructive states.** Welcome new viewers without assuming prior activity. Before clearing progress, name the item, the account affected and the consequence. No favorites yet. Choose the heart on a movie or show to save it here.

**Time and numbers.** Show a signed seek change alongside the destination. Use a decimal for subtitle timing, a space before units and a consistent time format within the player. 1:04:20    +10 s      /      0.1 s earlier      /      20 Mbps

**Translation readiness.** Reserve 30% extra width in tests. Wrap long titles, localize dates, numbers and plurals, and keep codes and timecodes in reading order. Mirror directional navigation for RTL layouts. English ships today. Translation and RTL support need device checks.

## 6. Accessibility

[WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) is the design target. These checks guide reviews. They do not certify the app or the TV browser.

**Contrast.** Aim for 4.5∶1 for body copy and 3∶1 for essential control boundaries. Check bright and dark artwork beneath scrims. Pair color with a label, shape or icon. Run `node tokens.cjs --check` for the library’s tested color pairs.

**Remote and keyboard.** Give every interactive item a visible focus state. Keep directional movement predictable. Tab follows reading order. Back or Escape dismisses the top layer and restores its opener. Test a complete search, playback, seek and return with the pointer hidden.

**Touch and pointer.** Use 44 × 44 CSS pixels as the product target. Leave room between adjacent actions. Make hover and remote focus equally legible. Provide discrete alternatives to dragging. Verify the corners of each hit area and the full width of the seek bar.

**Accessible names.** Use native controls where possible. Give icon buttons a name. Expose pressed, expanded and selected states. Keep decorative artwork silent. Announce outcomes politely. Read a title once. Keep repeated progress ticks out of live regions.

**Motion and captions.** Respect reduced motion. Preserve the activity label without the animation. Check caption color, scale, background and delay. Leave enough space above the player controls. Test a two-line caption with the controls visible. Include a burned-in track.

**Review limits.** Check 200% zoom, long account names, narrow landscape, missing artwork and errors. Include a screen reader and a real TV in release testing. Record failures with the input device. Automated geometry and contrast checks cover only part of this list.

## 7. Engineering

The web and TV layouts share plain JavaScript and CSS. Use the smallest component that preserves the same focus, selection and recovery behavior.

**Token source.** Change `design/tokens.json` and mirror the value or alias in Figma. Regenerate `web/tokens.css`. Keep the committed output current. Figma changes require a manual review. `node tokens.cjs`     →     `node tokens.cjs --check`

**Component contract.** Document the label, optional icon, state and activation. For a standard action, use `btn(text, action, cls)`. Escape labels and keep the action identifier stable across translations. Label + Icon + State     →     `button[data-action]`

**Layouts and input.** `web/screen.js` chooses browser behavior. TV navigation lives in `web/tv.js`. Load `web/layout.css` last. Reserve space for focus and keep meaningful content visible when text wraps. Shared roles     →     `--jb-action-height`, `--jb-card-radius`, `--jb-touch-min`

**Media ownership.** Route local titles through Jellyfin and streaming titles through Remux. Keep playback, captions and progress on the same server as the chosen item. Keep rooms independent of media delivery. library.js   /   player.js   /   subtitles.js   /   connect.js   /   rooms.cjs

**Regression suite.** Use fixture media and isolated accounts. Run the TV simulation, inspect all seven before and after states, then play the generated HLS clip and join a second session. `npm test`     ·     `npm run test:layout`     ·     `npm run test:browser`

**Support and gaps.** Target webOS, desktop browsers and phone browsers. Distinguish Edge simulations from TV hardware and Firefox playback from device codec checks. Preserve the existing launcher contract. Manual checks include HDR, remote wheel behavior, captions and assistive technology.

## 8. Governance

Proposed workflow for Jellybrid contributors. Keep a clear owner, a concrete example and a test for each shared decision.

**Start with evidence.** Open a GitHub issue with the affected screen, viewport, input method, expected behavior and a redacted reproduction. Include the smallest useful screenshot. Leave out pairing codes, private addresses, account names and playback links.

**Decide what belongs.** Use the core library when two flows need the same behavior or a shared accessibility rule applies. Keep unusual one-screen controls close to the feature until another use appears. A focus ring belongs in the system. An episode-specific prompt can stay local.

**Prototype and review.** Add an experimental variant beside existing states. Test long labels, empty data, focus, loading and recovery. Ask a maintainer to review Figma and code together. Experimental → Beta after integration → Stable after evidence on supported devices

**Change and release.** Record the reason, affected screens and migration steps in the pull request. Increment the patch for compatible fixes, minor for additions and major for breaking changes. Keep a dated changelog with links to the relevant tests and issues.

**Retire safely.** Mark deprecated tokens and components with a replacement. Keep an alias during migration where feasible. Move every known use and remove the old name at a stated major release. Document the old name, replacement, removal version and rollback path.

**Current status.** This is a local Figma library. Dark is the live theme. Alternate color modes are previews. Review the walkthrough after changes to spacing, glyph sizes or player controls. Household enrollment remains a proposal. Watch Together codes are session-specific.
