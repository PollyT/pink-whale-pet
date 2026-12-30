# Changelog

## 0.10.3 — 2026-12-31

- Fixed the Windows window still widening while the character is dragged. `tickDrag` called `win.setPosition` every 8 ms even when the cursor was stationary; at 125% DPI that made Electron slowly grow the window width again. The live helper log recorded widths of 488 and 596 DIP after drags.
- Dragging now moves the window with `win.setBounds({ x, y, width: BASE_WIDTH, height: currentHeight })`, so every movement reasserts the 432 DIP dock width. The 8 ms tick is a no-op while the cursor has not moved, and the width is pinned at drag start and drag end. Result-bubble height changes during a drag are preserved.
- The width correction now logs the context (`drag started` / `drag ended` / `resize`) when an older wide window is snapped back.
- Windows reports the 540 physical px window as 433 DIP at 125% scaling, so the drift guard allows a one-DIP rounding tolerance; real drift (488 / 596 DIP) is still corrected.
- Restored positions are clamped to the display work area, so a drag that saved a negative Y while result bubbles were open no longer puts the compact dock partly above the screen.

## 0.10.2 — 2026-12-31

- Fixed the Windows Electron helper slowly growing wider after repeated result-bubble resizes. `resizeWindow` reused `win.getBounds().width` on every height change; at 125% display scaling that width drifted from the designed 432 DIP until the live window reached about 560 DIP (700 physical px), leaving the left thought bubbles and right icon rail far from the centered pet.
- The helper now pins its width to 432 DIP with minimum / maximum width constraints and always passes the constant `BASE_WIDTH` (never the measured width) when resizing the result-bubble height. A correction is logged when an older wide window is resized back.
- The compact layout itself is unchanged: left bubbles x=6–140, pet centered, right controls `right:66px`; at 432×270 the intended gaps remain 6–9 px on the left and about 10–14 px on the right for the normal poses.
- Verified on the live Windows 10 x64 desktop after reloading: the window returned to 540×338 physical px (432×270 at 125% scaling), with the bubbles beside the character and the icon rail close on the right.

## 0.10.1 — 2026-12-31

- Result bubbles no longer expire after 60 seconds. A completion, failure or waiting-for-you bubble now stays on the desktop until you clear it with the small broom button; expanding it for a reply or waiting for a reply result no longer involves a countdown.
- Removed the TTL, the one-second expiry loop and the remaining-time label. The footer now reads `点扫帚收起` (or `展开中 · 点扫帚收起` while a bubble is expanded), and the window keeps its result-bubble height until the broom collapses it.
- Sending a reply from a bubble still closes that session's bubble when the reply is accepted, because that session has started a new turn; its next result appears as a new bubble. The broom still clears all result/compose bubbles at once.
- Added `tests/result-bubble-persistence.cjs`: a headless-Chrome regression check that a done bubble remains after advancing the clock two minutes, shows the manual-dismiss hint, and disappears only after clicking the broom.

## 0.10.0 — 2026-12-31

- Added a Windows 10/11 x64 transparent desktop window. The Windows helper is a small Electron 44.11.5 app installed once to `%LOCALAPPDATA%\Programs\PinkWhalePet`; the plugin's macOS AppKit helper is unchanged.
- The Windows helper uses the same web UI, six pink animations, thought bubbles, result bubbles and controls. It adds native click-through outside the hit regions, always-on-top placement, bottom-right default placement, saved position, bottom-anchored result-bubble resizing and text input.
- DSH and the helper exchange newline-delimited messages over a per-launch named pipe on Windows. This avoids Electron's Windows GUI stdin limitation and removes the inherited `ELECTRON_RUN_AS_NODE` switch from the helper environment.
- `open-dsh` brings the DSH window forward with Windows' own shell activation; exact-session switching still goes through the existing owner-authenticated client route.
- Added `native/windows/install-windows.ps1` and `native/windows/smoke-test.cjs`. The helper installs outside the vault so the repository does not carry a ~368 MB Electron runtime.

## 0.9.5 — 2026-12-29

- Moved the right control rail 36 px closer to the pet (`right: 30px` → `66px`), so the three round buttons now sit about 10–14 px from the character's visible right edge in the regular idle, thinking and working poses. The left thought bubbles end at about x=140 (their pixel tail reaches x=149) and sit around 6–9 px from the character, so the right gap now reads as comparable to the left.
- The whole rail (brand badge and three buttons) shifts together. Button x positions move from 346–378 to 310–342, the brand stays centered over them, and the exit × stays at the character's upper right. Button size (32 px), icon size (20 px), 4 px gaps, titles, labels, disabled state and actions are unchanged; the window remains 432 × 270.
- Regenerated the compact, result, new-chat, thinking and working previews for the closer column. “Back to DSH” still leaves the current session unchanged; the 0.9.4 exact-session switching is untouched.

## 0.9.4 — 2026-12-29

- Clicking a session's thought bubble (or the open / handle-it arrow on its result bubble) now switches DSH to that exact session, not merely to whichever session was last shown. The plain “back to DSH” button still only brings the app forward and leaves the current session alone.
- The Host now queues the clicked session id and exposes it on an owner-authenticated Connection fetch route. A small Client module, added as `./client` in this bundle, receives it through a long poll, calls the Workspace UI's own `ctx.uiWorkspace.openSession(id)`, and acknowledges the result. Navigation therefore uses DSH's native conversation switch instead of AppleScript or window automation.
- The client listener is bundled inside this plugin; the DSH application and profile files are not modified. The queued target expires after 30 seconds so a later page load does not jump unexpectedly; failed navigation is logged.
- Verified by real clicks in the installed pet: switching from session A to session B changed the DSH window title to B, and clicking A returned it to A; the plain return button kept A selected. The helper's version metadata is now 0.9.4 (build 16).

## 0.9.3 — 2026-12-29

- The three tool bubbles that float above the pet during the working animation now have baby-pink circular backgrounds instead of sage green. The orange wrench, lavender gear, green notepad and red pencil keep their own colours; the pop-in and dissolve frames follow the same change, so no green circles pop in or flash out.
- The working clip's bubble tint is applied by the asset pipeline after the WebP encode, with the notepad interior protected frame by frame. Its 231 stored frames are preserved and the recoloured clip is re-encoded at quality 90; the other five animations are unchanged.

## 0.9.2 — 2026-12-29

- Moved the right icon rail 24 px closer to the pet (from `right: 6px` to `right: 30px`). The three 32 px buttons and brand badge shift together; the icon column moves from x=370–402 to x=346–378, and the visible gap to the character narrows by 24 px across states (roughly 42–68 px down to roughly 18–44 px). The window remains 432 × 270.

## 0.9.1 — 2026-12-29

- Redrew the three icon-only buttons as pixel art on a 20 × 20 grid while keeping the same 32 px circles: speech bubble + plus + sparkle (new conversation), open window + arrow (back to DSH), and little maid broom + sparkle (clear results). Curves and strokes are replaced by rectilinear pixel blocks rendered at 20 px with `shape-rendering="crispEdges"`. Button positions, titles, aria labels, disabled state and actions are unchanged.
- Updated README, locale, the icon study sheet and preview images. The character palette rollback, pixel thought bubbles and other 0.7–0.9 work are untouched.

## 0.9.0 — 2026-12-29

- Restored the character to the initial pink-haired palette from 0.1.0. The white/silver hair override was removed from `scripts/recolor_assets.py`; all six clips, stills, avatar, icon and detail illustration are regenerated in the original pink palette. The five non-thinking clips are byte-identical to the initial pink build; `thinking` keeps the later effect-free loop (134 encoded frames, no multicolored orbs).
- Kept all later UI work: pixel thought bubbles with sparse hearts/bows, the softened pink bubble and sticker palette, the sharper 12 px state tag with a non-pulsing pink thinking state, and the three icon-only round buttons. README, locale, detail labels and preview images now say pink-haired again.

## 0.8.0 — 2026-12-29

- Replaced the three right-rail text buttons with the icon-only buttons from the icon study: a speech bubble with a plus (new conversation), an open window with an outbound arrow (back to the full DSH window), and a little maid broom (clear result bubbles). Each is a 32 px circle containing an 18 px inline SVG, keeps the existing primary/disabled/focus states, and keeps a tooltip plus `aria-label` for its action.
- The brand badge and 432 × 270 window stay in place; the icons are centered in the 80 px rail. No `+ New` / `DSH` / `Clear` text remains on the buttons.

## 0.7.0 — 2026-12-29

- Stopped the purple flashing in the thinking state. Thinking is now a warm dusty pink (`#cf84a6`) instead of violet; its status dot no longer pulses; the temporary purple dots spawned when entering thinking were removed; and the thinking animation no longer plays its multicolored orb sequence. The clip skips source frames 100–203 (134 encoded WebP frames) while keeping the hand-to-chin pose, question mark, blink, smile and return to idle. The white hair, face and outfit are unchanged.
- Softened the three pixel thought bubbles to a pale blush palette: `#fff2f9` fill, light `#f3bed5` pixel outline, a near-white inner highlight and a subtler hard shadow. The heart and bow stickers use lighter rose fills and outlines. Bubble size, square status dots, ornament placement and layout are unchanged.
- Made the top state tag crisper: a fixed 112 × 26 px pill centered by layout instead of a transform, 12 px text, a 6 px dot, and a nearly opaque background without backdrop filtering. The text now sits on integer pixels at 1× and all six state labels fit without clipping.

## 0.6.0 — 2026-12-29

- The three session bubbles are now pixel-art manga bubbles: a 134 × 36 stepped cloud silhouette with a 2 px pink border, a pale pixel highlight, a hard offset shadow, square trailing pixels, and square status dots.
- Added original pixel-art sprites `web/assets/pixel-heart.svg` (13 × 11) and `web/assets/pixel-bow.svg` (19 × 10) with rose outlines. Four ornaments sit sparsely on the edges: a bow at the first bubble's upper right, a heart at the second bubble's left, and a heart plus a bow on the third. They are decorative only, are hidden from accessibility, never intercept clicks, and do not overlap the title or status dot.
- The three-bubble stack now has an 8 px gap instead of 4 px to leave room for the ornaments; the window stays 432 × 270.

## 0.5.1 — 2026-12-29

- Fixed dragging the pet to another display. Window motion no longer uses DOM `screenX` / `screenY` deltas: the native helper follows `NSEvent.mouseLocation` in global screen points at 120 Hz, stops when the physical mouse button is released, and then saves the new position. This avoids scale/origin jumps between Retina and non-Retina displays and no longer ends the drag if WKWebView drops pointer capture at a screen boundary.
- The page now only sends `drag-start` / `drag-end`; the old `move-by` deltas are ignored by the helper. Native drag completion sends `drag-ended` back so the grabbing cursor and pointer capture are always cleared.

## 0.5.0 — 2026-12-29

- Smaller compact dock: helper window shrank from 496 × 300 to **432 × 270** (~22% less area). The pet is 292 × 244, the right rail 80 px wide with 24/26 px tall buttons, thought bubbles 134 × 36, and the status tag/exit mark are also a little smaller.
- The character is now a white/silver-haired maid: the blue-hair mass is lifted to near-white with faint rosy shadows while the maid outfit, bows and accents stay pink. All six animation clips, static stills, the avatar, plugin icon and detail illustration were regenerated.
- The result-bubble max height was lowered to 300 px to match the tighter window; the result zone stays scrollable without showing a scrollbar.

## 0.4.0 — 2026-12-29

- The three recent sessions on the left are now three independent manga thought bubbles, each with its own scalloped cloud outline and little trailing dots toward the pet, instead of rows inside one title panel. Titles, status dots, click-to-open and active-result highlighting are unchanged.
- Restored the small state tag above the pet: 陪着你呀 (idle), 让我想一想… (thinking), 正在忙呀 (working), 等你确认一下 (waiting), 做好啦！ (success), 呜…出错了 (error), each with its own tint and pulsing dot.
- Hid the result-zone scrollbar so a tall result stack can still scroll without showing a permanent pink track; added `web/assets/thought-bubble.svg` for the cloud background.

## 0.3.2 — 2026-12-29

- Exit is no longer a button in the right rail. It is now a tiny, low-contrast pink `×` at the upper right of the character; it becomes a little clearer on hover/focus and keeps the same quit behavior (close for this run, re-enable the plugin to return).
- The right rail now contains only the brand badge and `+ New`, `DSH`, `Clear`; the compact 496 × 300 layout is unchanged.

## 0.3.1 — 2026-12-29

- The left title list now shows only the three most relevant/recent sessions; the host still tracks up to eight so result bubbles can appear for any of them.
- Right-side buttons are now shorter English labels: `New`, `DSH`, `Clear`, `Exit`. The control rail slimmed from 112 to 88 px and the helper window from 520 to 496 px wide; the pet stays centered and the dock height is still 300 px.

## 0.3.0 — 2026-12-29

- Added `＋ 新对话` on the right of the pet. It opens a compose bubble for the current project; sending the first message creates a session in that project, starts the turn through DSH, closes the composer, and lets the new session join the title list until its result bubble appears.
- The host now resolves the current project (workspace) from the most recently active ordinary session via `workspaceRegistry`, sends it with every snapshot, and exposes `create-session` / `create-session-result` bridge messages. New sessions use the workspace's default agent preset and the original creation project is captured when the compose bubble opens.
- The compose bubble shows the project name, validates an empty first message, disables itself while sending, keeps the text and shows the error on failure, and can be cancelled with its close button, Escape, or `清空泡泡`.

## 0.2.0 — 2026-12-29

- Compact always-on dock: 520 × 300 with session titles on the left, the whale-maid in the middle, and the back-to-DSH / clear-bubbles / exit controls plus brand mark on the right. The top bar and persistent bubble stack are gone.
- Result bubbles are now transient: they appear only when a session newly becomes done, failed, or waiting for confirmation, count down for 60 seconds, and then disappear while the session stays in the left title list. Expanded bubbles pause the countdown; collapsing them restarts a fresh minute. Successful inline replies dismiss the result bubble immediately.
- The native window grows upward while result bubbles are present and shrinks back to 300pt when they are gone; the bottom-left anchor and the pet stay put. Title rows open an active result bubble or bring DSH forward.
- Right-side controls are compact pills, with the clear-bubbles button disabled while no result bubble is visible.

## 0.1.1 — 2026-12-29

- Fixed dragging: the pet window now moves from pointer events captured inside the page (via the WKWebView bridge), which works around WebKit's internal subviews swallowing the old `mouseDown` drag attempt. The draggable area covers the whole character.
- Added a visible `×` close button in the top bar. Closing the pet stops the helper and suppresses automatic restart for the rest of this plugin activation; re-enable the plugin (or restart DSH) to bring it back.
- Kept the close button reachable while bubbles are collapsed and added screen-reader labels.

## 0.1.0 — 2026-12-29

- First working macOS desktop pet: transparent always-on-top AppKit + WKWebView window.
- Pink recolor of the MIT-licensed whale-maid animation clips for idle, thinking, working, waiting, success and error.
- Session bubbles show title, status, latest reply and a per-bubble reply composer.
- Reply sends through the DSH session controller in queue mode; errors are shown in the bubble.
- Top-bar and per-bubble entries bring DSH back to the foreground; bubbles can be collapsed to leave only the pet.
- Host plugin tracks live DSH session events; it seeds recent persisted session titles at startup.
- Click-through transparent areas, drag-to-move with saved position, and reduced-motion support.
