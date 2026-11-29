# Rescue Helicopter — Action Plan

## Current agreements — 2026-10-31

APP_DESCRIPTION.md is the current gameplay specification; game-config.yaml records agreed settings and planned results. This plan is not authorization: the user selects each implementation stage. The user has authorized single-attempt G/W/S/FIT, verification, a 45-second timeout from Start attempt and a remaining-time display at the top. W and stopping inside B use inclusive ±3° per calibrated axis, retaining the original tolerance if wider. Outside B retains 0.25 calibrated dead-zone width. A live two-axis neutral indicator shows the active tolerances. The user has now authorized three-valid-attempt series, explicit session lifecycle, reproducible positions and history/configuration snapshots. Automatic force-band/zone-size mutations are now authorized with the device game bounds recorded below; manual simulation remains deferred.

This revision replaces the contradictory earlier plan rather than retaining obsolete instructions under an override notice.

## Current implementation

- Main page: separate calibration and map/attempt screens, one selected hand, force target 20–80%, confirmed pickup/release, one fixed stabilization window, results and explicit Next attempt/Retry/Next series/End session. Attempt and completed-series G/W/S/FIT, frozen configurations and a 45-second per-attempt timeout are implemented; boundary-only adaptation is now implemented.
- Existing movement/force controllers are reused; movement-test.html remains compatible as a separate preview. Original images and scene artwork are retained.
- Reference ../Rescue_Helicopter_Level_01 supplies requirements and graphics. Gameplay and metrics will be implemented from scratch, not imported.
- SDK manifesto loading is not implemented; YAML and planned results still require integration.

## Agreed rules

- Primary input: one selected RehaPiano hand, left or right, for both velocity control and force. Keep profiles separate; ignore the other hand for gameplay.
- Tilt controls velocity in all directions, including up/down and diagonals. Greater tilt outside neutral increases speed to a maximum. Neutral stops without inertia; altitude is retained. No automatic descent or separate thrust control.
- Simulation remains a separate checking mode with arbitrary force units and separate results. Device input is required for the playable MVP; the earlier preview-only restriction is withdrawn.
- Movement gestures are agreed: tilt the device front upward/downward for Up/Down and onto its left/right side for Left/Right; translation alone does not command flight. Capture neutral, Up, Left and Right; retain automatic Down mirrored from Up.
- Main-page force calibration is Rest → Squeeze → Apply: one three-second squeeze captures both peak signal and holding reference; no separate Hold step. Aggregate five fingers into an individual percentage relative to calibrated hold. Movement-calibration simplification through predefined device axes still requires hardware verification.
- Pickup needs hook/attachment proximity and above-threshold force continuously for short confirmation. Fixed-length rope with a damped cargo pendulum; post-release falling/landing is visual and does not change the immediate delivery result. Out-of-band force reduces G without independently detaching cargo.
- Release requires force below a separate lower threshold for short confirmation. Interrupted confirmations reset. Confirmed release ends the attempt; no reattachment.
- Success requires the cargo center inside B at release after the first two-second stabilization window; W=100 is not required. The window starts after 500 ms accumulated neutral preparation inside B, then never restarts. Neutral gaps up to 150 ms pause preparation; longer gaps or any cargo exit reset preparation.
- Timeout is 45 seconds from Start attempt, including pickup; show remaining time at the top. Pickup: >30% for 200 ms within 24 units of cargo attachment; release: <10% for 200 ms. Force target: 20–80%, inclusive. Single-attempt metrics are implemented; zero measurable carrying duration after pickup is invalid, reliable no-pickup timeout gives G=W=0.
- Input loss/invalidity stops and invalidates: retain reason, exclude from three, do not assign zero scores. Explicit Retry after recovery restarts the same setup.
- No pause/resume. Stop/focus loss interrupts and excludes an attempt; explicit Retry repeats its slot. Valid outcomes advance only via Next attempt; three valid results wait for Next series or End session. Earlier records and calibration are retained.
- Three valid attempts per series, including failures. Afterward show results and wait for Next Series or End Session. Early ending discards unfinished series and their attempts, retaining completed series only; if none completed, delete the session.
- G/W are time-weighted per attempt, with series arithmetic means. Attempt S is 0 or 100; series S is delivery success percentage. FIT = 0.4 × G + 0.4 × W + 0.2 × S.
- Retain initial A/B positions and 120 × 120 B zone. Start over A without attaching cargo. Remove the central building in later scene work. Other buildings are passable scenery; flight is bounded by the scene.
- Show force/band, mode/phase, progress, time, stabilization and corrective/release guidance, then result/reason and G/W/S/FIT; series aggregation is implemented only for three valid outcomes. Use text plus graphics and SK/EN parity.

## Stages requiring user selection

### 1. Specification — documentation only

- [x] Agree input, pickup, carrying, release, stabilization, timeout, validity, no-pause, retry and session lifecycle.
- [x] Replace the application template and contradictory plan; separate simulation/device settings and record remaining questions.

Agreed rules are not complete numeric device settings. Resolve the explicit gates before implementing the relevant stage.

### 2. Device and calibration

- [x] Agree tilt gestures, neutral/Up/Left/Right captures and automatic Down mirrored from Up; retain the existing five-finger force-calibration basis.
- [x] Connect calibration with explicit capture/apply controls and left/right selection; retain movement capture timing and validation.
- [x] Separate calibration and flight into sequential screens; Go to flight starts flight, with visible blockers and detected direction feedback.
- [x] Expand the flight map to the viewport with a small border; embed compact force/buttons overlays and remove long flight/focus-loss instructions while retaining the focus-loss stop.
- [x] Zoom out to two thirds of the previous scale via the expanded SVG viewBox (-320, -180, 1920, 1080); extend background, ground and flight bounds while retaining artwork and A/B coordinates.
- [x] Add a visual-only map preview button and `?preview=true` entry without device connection/calibration; retain Back to calibration and hide flight Start/Stop in preview.
- [x] Widen the map/ground/flight area to viewBox (-560, -180, 2400, 1080), adding 240 units per side; move outer buildings and associated zones/start layout outward by 100 units each to increase building gaps.
- [x] Add smooth velocity-driven hull/rotor pitch (±8°) around the rope attachment, keeping rope/hook independent of hull pitch; level on stop, honor reduced motion and reserve hull clearance at scene boundaries.
- [x] Increase building spacing again by moving both outer layouts another 200 units outward; align the helicopter tilt pivot and flight bounds with its new start.
- [x] Combine force peak/hold recording into one three-second squeeze, removing the separate Hold control on the main page. Preserve the legacy movement-test procedure.
- [x] Implement isolated device flight check: 240 logical pixels/s maximum, capped diagonal speed, immediate neutral stop, aircraft/rope/hook bounds and separate SVG renderer.
- [x] Increase flight sensitivity on user request: 2× command gain and 0.25× calibrated dead-zone width; retain legacy preview response, speed cap and immediate neutral stop. Log response settings at flight start.
- [x] Stop on invalid input, 500 ms signal gap and focus loss; require explicit restart, and recalibration of the affected hand after signal loss.
- [ ] Verify actual RehaPiano orientation scaling, both hands, calibration quality and flight comfort on hardware.
- [ ] After hardware verification, discuss whether predefined device axes can simplify user calibration to neutral and individual ranges. Retain existing capture timing for now.
- [x] Define game action thresholds, target band and constraints without inventing clinical limits.
- [x] Define W/stopping neutral using ±3° inside B and existing flight dead zones outside B, input validity/500 ms gap handling, explicit reconnect and independent hand profiles. Actual hardware verification remains pending.
- [x] Expose required controls/status and verify the current SDK sample contract for device gameplay; hardware validation remains pending.

Calibration discussion is in progress. Gesture and force-basis agreements do not approve unresolved numerical settings or establish hardware validation.

### 3. Gameplay and separate simulation

- [x] Define single-attempt geometry, force band/thresholds, 200 ms confirmations, explicit start, carried bounds and inclusive zone edges.
- [x] Implement one attempt from scratch with device input, fixed two-second window after 500 ms neutral preparation inside B, success/failure result, a 45-second timeout and explicit continuation.
- [ ] Remove central building, retain initial A/B geometry and add accessible SK/EN guidance.
- [ ] Agree simulation controls/preset and implement its separate checking mode and records.
- [x] Verify pickup/release, fixed window, results and restart with synthetic logic/UI checks.
- [ ] Verify actual hardware delivery and later session completion.

### 4. Metrics and results

- [x] Implement single-attempt G/W/S and a reusable FIT function, retaining G/W on valid failures and null scores on invalid/interrupted attempts.
- [x] Implement exactly three valid attempts per series, explicit lifecycle and reproducible positions; boundary-only adaptation is implemented in stage 5.
- [x] Verify 8/10 force seconds → G=80; 1.5/2 window seconds → W=75; G=80/W=75/S=100 → FIT=82.
- [x] Preserve attempt/series/session histories, mode/hand, immutable runtime configuration and zone snapshots, timings/frame correlation and exclusion reasons; expose a page-local JSON download.
- [x] Document elapsed-time half-open intervals, inclusive force/neutral/zone boundaries, fixed W clipping, timeout precedence, no-pickup and zero-duration cases, full-precision storage and display rounding. Missing data never becomes zero performance.

### 5. Adaptation — implemented (1+1) ES

- [x] User agreed device settings: force midpoint 50%, initial full width 60, width step 10 and bounds [20,80]; square zone initially 120, side step 10 and bounds [80,160]. These are game settings, not clinical limits.
- [x] Parent FIT >85: harder; <70: easier; 70–85 inclusive: keep. Target interval for D: 70–80.
- [x] Mutate exactly one parameter: force-band width around unchanged midpoint, or zone width/height together around unchanged center. Position is variety.
- [x] For |G−W| ≥10 choose stronger for harder, weaker for easier; otherwise seeded LCG selection. At a bound try the other parameter; retain if both exhausted.
- [x] Three-valid-attempt parent and separate real three-valid-attempt candidate, including valid failures; identical position centers and order (horizontal-v2: [0,-40,40]). Invalid/interrupted retries retain the slot.
- [x] Recompute and validate completed series before decisions. Harder candidates with FIT>=70 are accepted; FIT<70 rolls back. Easier candidates require strict D improvement. Immediately propose from the winning completed measurement when its FIT is >85/<70.
- [x] Preserve parent/candidate snapshots/results, settings, RNG states, decision/time/reason in immutable session history and JSON. Apply changes only at explicit Next series; lock calibration during pending comparison.
- [x] SK/EN UI reports numeric changes, decisions and reasons; rendered force band, feedback and scoring use actual series settings. Shared SDK files unchanged.
- [x] Cancel a pending proposal on session end, restore parent, record cancellation without scoring incomplete attempts. The winning completed series supplies the next parent measurement immediately, without a replay.
- Discomfort/fatigue control explicitly deferred by the user's later instruction; no control or automatic block is included. Simulation remains deferred, without invented simulation presets.

### 6. SDK/platform integration and verification

- [ ] Verify existing result APIs and map game results, including final_score semantics/type, without silently changing shared contracts.
- [ ] Resolve save/export and recording lifecycle covering the intended session.
- [ ] Consult EVENT_SCHEMA.md/current helpers for supported events, timestamps and frame correlation; no fabricated simulation sensor frames.
- [ ] Verify full flow and both hand selections; distinguish simulation/browser checks from actual hardware validation.

## Remaining questions

See APP_DESCRIPTION.md implementation gates and game-config.yaml unresolved settings. Simulation presets and platform mapping remain open; device adaptation game bounds are agreed in stage 5. Defer stretchable/multisegment rope physics, obstacles, tremor assessment, route scoring and machine learning.

## Flight-check verification

- Automated: `node tests/helicopter.test.mjs` — logic checks with synthetic samples covering both hands, velocity/neutral, timing, bounds, invalid input, focus loss, event/frame correlation, combined peak/hold capture and legacy force calibration. `node tests/helicopter-ui.test.mjs` executes the real UI module in a DOM/event harness through calibration, screen transition, SVG movement and focus-loss stop; this is not a browser check.
- Serve with `python3 -m http.server 8080`, open `http://localhost:8080?dev=true&game_id=test-game&lang=sk` (repeat with `lang=en`). Start the existing Streamer separately.
- Connect RehaPiano and choose a hand on the calibration screen. Capture movement Rest → Up → Left → Right; Down is automatic. Apply movement calibration. Capture force Rest → Squeeze, holding a comfortable squeeze for the full three-second countdown, and apply force calibration. There must be no separate Hold control.
- Return to neutral, then select Start session / Spustiť reláciu. The calibration screen must disappear and flight must start. Check upward/downward front tilt and left/right side tilt; stronger tilt should increase speed, neutral should stop without drift. Hold above 30% near cargo for 200 ms to attach it; carry with the displayed 20–80% target band. Enter B, return the dot to the neutral square, fill the 500 ms preparation ring, wait for the two-second window to finish, then hold below 10% for 200 ms to release. Check early/outside failures, Next attempt and excluded-attempt Retry without changing calibration; the remaining-time display must count down from 45 seconds and timeout must finish an active attempt as a valid failure, retaining G/W. If flight is unavailable, read the explicit blocker; during flight compare the detected direction feedback with your tilt.
- Check all scene edges and diagonal motion. Stop/start explicitly. Switch windows: flight must stop and remain stopped after returning. Restore focus and start explicitly.
- Interrupt the selected device signal: flight must stop; restore it, recalibrate and start explicitly. Repeat for the other hand and check that the unselected hand does not command flight.

## Verification boundary

Logic tests use synthetic input, not real hardware. No browser, hardware or deployment validation has been performed for this flight check. Shared SDK files are unchanged. Full recording, save/export, series/adaptation and platform result integration remain later work. Historical reference-test results are not evidence for this implementation.

Single-attempt checks: `node tests/helicopter-attempt.test.mjs` covers thresholds/confirmation resets, fixed rope, early/outside release, inclusive edges, one non-restarting window, 45-second timeout, retained restart records and invalid/interrupted outcomes.

- [x] Add fixed-length damped cargo swing and post-release falling/landing. Keep delivery final at confirmed release; Restart resets all physics. Verify with `node tests/cargo-physics.test.mjs` and the attempt/UI checks.

## Single-attempt metrics verification — 2026-10-31

- Result: 64 automated checks passed across the five commands below (10 metrics, 38 input/flight, 2 UI/locale, 10 attempt, 4 physics). `git diff --check` passed.
- `node tests/attempt-metrics.test.mjs`: acceptance examples G=80, W=75, FIT=82; irregular interval subdivisions and duplicate timestamps; deadline clipping; early release with unused W time unsuccessful; exit/reentry and simultaneous containment/neutral; preserved G/W on timeout; no pickup; zero-duration transfer; malformed input/time/neutral/position; interrupted results; immutable restart snapshots.
- `node tests/helicopter.test.mjs`: real calibrated synthetic input checks both hands and both neutral axes around the agreed tolerances, other-hand isolation and invalidation on disconnect, alongside prior calibration/flight/event checks.
- `node tests/helicopter-ui.test.mjs`: DOM/event harness checks metric display, unavailable scores on interruption, top remaining-time text, an actual 45-second timeout with continuous synthetic samples, and SK/EN interpolation parity. This is not a browser check.
- `node tests/helicopter-attempt.test.mjs` and `node tests/cargo-physics.test.mjs`: existing attempt/physics regressions with the updated 45-second deadline.
- Temporal convention is specified in APP_DESCRIPTION.md; new results use `metrics: {G,W,S,FIT,carrying_ms,in_band_ms,inside_neutral_ms}` or `null`, retained in records and supported `round_end` events. Shared SDK files are unchanged. Hardware/browser validation remains pending.

## W investigation after device feedback — 2026-10-31

- Reproduced W=3.8 with success through real calibration/input/attempt controllers and synthetic quaternions: 76 ms inside B and neutral, 1924 ms inside B but outside neutral, 0 ms outside B. A 0.01 rad (0.57°) tilt exceeds the current flight tolerance; three later neutral seconds do not repair the first fixed window. This reproduces a possible cause, not the user's unrecorded attempt.
- The current flight neutral can be as narrow as ±0.072° per axis at the calibration floor. This was the investigated original behavior; the subsequent user-approved delivery-neutral change below supersedes it inside B.
- Clarify SK/EN elapsed-window labels and add live/result W time breakdown. Retain disjoint qualifying/inside-not-neutral/outside-zone duration buckets in result snapshots; remaining/uncompleted duration is the remainder of 2000 ms. Hide breakdown for invalid/interrupted attempts.
- Verification: 65 checks across the same five test commands (39 input/flight, 10 metrics, 10 attempt, 4 physics, 2 UI/locale); no hardware/browser validation. This follow-up does not establish the cause of the reported hardware attempt without its measurements.

## Delivery-neutral visualization and wider tolerance — 2026-10-31

- User approved ±3° per axis inside B for W and stopping; outside-B flight sensitivity remains unchanged. Never narrow an existing wider tolerance. Apply only to attached cargo inside the inclusive delivery zone, based on the position after the current physics update. Restore normal commands immediately on exit, including after the W window has ended. W still uses only the first fixed two seconds.
- Add a live two-axis dot/target-square chart, active tolerances, qualifying/outside/off-scale status and SK/EN instructions. The dot uses unsmoothed calibrated tilt, not the smoothed legacy preview position. Hide after stop or without a measured pose. Log the delivery tolerance in existing flight-start settings.
- Expose current projected tilt in assets/movement.js without changing shared SDK contracts or calibration profile JSON. Apply per-axis stopping without refreshing sensor freshness; retain the original speed cap and commands outside the active tolerance.
- Regression: the synthetic 0.57° tilt scenario that produced W=3.8 now gives W=100 with zero velocity in B. Check both hands, inclusive limits on both axes, entry/exit, signal loss, indicator position/off-scale/hiding, SK/EN text and prior metric/timing behavior.
- Verification: 66 checks across the same five commands (40 input/flight, 10 metrics, 10 attempt, 4 physics, 2 UI/locale). No browser or actual hardware validation; clinical interpretation and adaptation remain outside scope.

## W starts at first neutral inside B — 2026-10-31

- User changed the trigger: first simultaneous attached cargo-center containment in B and neutral on both axes starts the fixed two-second W window. Neither neutral outside B nor entering B without neutral starts it. No additional hold/confirmation is required for the trigger.
- Time before that trigger is excluded from W, but carrying remains part of G and the 45-second attempt timeout continues. Once started, neither leaving B nor losing/regaining neutral pauses or restarts the window. Before-start release remains an early-release failure; before-start timeout remains a valid failure; both retain G and have W=0.
- Align the attempt lifecycle and metric accumulator start conditions, add SK/EN waiting guidance and update the window label/configuration/specification. The progress bar stays hidden until the trigger.
- Verification: 69 checks (13 metrics, 40 input/flight, 10 attempt, 4 physics, 2 UI/locale), including delayed neutral, independent prerequisites, exact shared trigger timestamp, non-restarting window, early release/timeout before trigger, and the actual waiting UI flow. Browser/hardware checks were not performed.

## Calm delivery coach and tremor-tolerant preparation — 2026-10-31

- User approved the proposed three-stage UI and preparation: large dot/target/correction arrow near B; prepare → measured two-second hold → release. The panel fits above B or beside it when top controls would overlap; progress and stage text provide feedback without flashing. Degree values and live W diagnostics no longer distract during play; results retain the breakdown. SK/EN parity is maintained.
- Supersedes immediate-first-neutral triggering: accumulate 500 ms inside B and neutral. Neutral gaps ≤150 ms pause without credit; longer gaps reset before reentry; any cargo exit resets immediately. Exact elapsed-time boundaries split intervals at preparation completion, independent of observation subdivision. Preparation remains in G and the 45-second timeout, outside W. After starting W, no grace/pause/restart applies.
- Keep existing ±3° delivery tolerances, sensor validity and left/right contracts. Log stage instructions through supported visual cue events and exact window-start time in the stabilization phase event. No adaptation, new patient thresholds, signal smoothing or tremor classification.
- Verification: 81 checks across seven commands: `node tests/delivery-preparation.test.mjs` (8), `node tests/delivery-coach.test.mjs` (4), `node tests/attempt-metrics.test.mjs` (13), `node tests/helicopter-attempt.test.mjs` (10), `node tests/helicopter.test.mjs` (40), `node tests/helicopter-ui.test.mjs` (2), `node tests/cargo-physics.test.mjs` (4). Includes exact 500/150 ms boundaries, long-gap resets while away, cargo exits, repeated short gaps, strict W after preparation, late scheduler splitting, release/timeout/restart, cue/ring/arrow behavior and panel placement. `git diff --check` passed.
- Browser and hardware validation remain pending. Playwright/Puppeteer are not installed; the UI checks execute the real modules in the existing DOM harness, not a browser.

## Neutral marker display cadence — 2026-10-31

- User reported sluggish dot movement. Move dot/arrow/neutral-colour rendering from the 100 ms text refresh into requestAnimationFrame, reading the latest calibrated sample. Keep measurement semantics, unsmoothed pose, text cadence and stage logging unchanged; the motion path performs no geometry reads or gameplay updates.
- Proposed next layout, awaiting user selection: an approximately 300 px right sidebar outside the map, grouping neutral, force and guidance; on narrow screens place it below the map. This turn does not relocate the panel.
- Verification: `node tests/delivery-coach.test.mjs` (5 checks) and `node tests/helicopter-ui.test.mjs` (2 checks). Test repeated motion updates without text refresh, absence of layout reads/metric changes and actual UI animation updates with scheduler callbacks omitted. Browser FPS and hardware latency were not measured.

## Permanent sidebar outside the map — 2026-10-31

- User selected the proposed layout. Move timer, guidance/neutral/result, force and action buttons into a separate 320 px right sidebar. Keep the map in its own grid cell with uniform SVG scaling and the same logical coordinates. Remove all B-relative coach positioning and map overlays.
- Below 900 px, place the panel beneath the map with guidance and force/actions in adjacent columns. Allow page scrolling on narrow displays and sidebar scrolling on short desktop viewports; native buttons retain keyboard focus styling and at least 44 px height. SK/EN sidebar labels are present.
- Keep display-cadence dot updates, 500 ms preparation, 150 ms grace, ±3° delivery neutral, W/G/S/FIT and timeout semantics unchanged. Results occupy the same guidance area after the attempt.
- Verification: `node tests/delivery-coach.test.mjs` (5 checks) and `node tests/helicopter-ui.test.mjs` (3 checks), including the real calibration/play/restart/timeout flow, animation cadence, absence of map-relative positioning, map/sidebar DOM separation, native buttons and SK/EN label parity. HTML nesting and unique IDs validated with Python HTMLParser; `git diff --check` passed. Browser layout and hardware were not validated.

## Restore original controls; reconsider neutral-only placement — 2026-10-31

- User rejected the right sidebar: restore force/timer at top left, actions at top right, feedback at bottom left and the full-size map. Remove sidebar markup/styles and its unused locale label; temporarily restore the coach's earlier map placement. The earlier sidebar implementation entry is superseded.
- Preserve all measurement rules and display-cadence dot rendering. Proposed next change is only a compact neutral dock below the map; no new placement is approved or implemented yet.
- Verification: coach checks (5) and real UI/locale/layout checks (3), HTML nesting/unique IDs and `git diff --check`. No browser/hardware verification.

## Fixed lower-left graphic-only neutral indicator — 2026-10-31

- User selected the lower-left location with only the current graphics. Pin the ring, target, dot and correction arrow there; remove B-relative positioning and the coach card/text from the visible interface. Preserve localized screen-reader descriptions and progress labels.
- Hide the old feedback box while the graphic is active so they cannot overlap; restore the original lower-left result/status after completion or interruption. Force/timer and action buttons remain in their original positions. Preserve display-cadence marker rendering and all measurement/preparation rules.
- Verification: coach (5) and real UI/locale/layout (3) checks passed, including fixed-placement independence, animation, feedback hiding/restoration and the real play/restart/timeout flow. `git diff --check` passed. No browser/hardware validation.

## Five-attempt series and session lifecycle — 2026-10-31

- Rules already defined in APP_DESCRIPTION.md: no pause/resume; Stop/focus loss/recentering interrupt; invalid input excludes; explicit Next attempt/Retry; five valid outcomes including failures complete a series; explicit Next series/End session; early end keeps prior records and marks partial series incomplete with no series FIT. This stage implements those rules and supersedes temporary unrestricted Restart.
- Add assets/helicopter-session.js with immutable records/configurations and arithmetic series G/W, delivery fraction S and weighted FIT. Histories distinguish all/valid/invalid/interrupted attempts, retain slot/try numbers, and survive retries, later series and new sessions within the page.
- Use predeclared horizontal-v1 offsets [0,-40,40,-20,20] from B's original position. Keep height, zone size and difficulty settings unchanged within each series; repeat the exact sequence for subsequent series and the same index on retry. Move rendered target/label/platform horizontally to match each record.
- Freeze runtime rule, physics, response, selected calibration and geometry snapshots. Lock calibration/profile changes within a running series and the hand throughout the active session; allow recovery-neutral capture. Invalidate unexpected configuration drift at 10 Hz. No automatic mutation or adaptation decision runs.
- Add SK/EN progress, continuation/end/new-session controls and series/incomplete summaries. End also works from calibration and during pending neutral acquisition. Expose versioned JSON download of page-local histories; browser reload/server persistence/platform integration remain unimplemented. Preserve the accepted top overlays and lower-left graphic-only neutral indicator.
- Verification commands: node tests/helicopter-session.test.mjs; node tests/helicopter.test.mjs; node tests/helicopter-ui.test.mjs; node tests/attempt-metrics.test.mjs; node tests/helicopter-attempt.test.mjs; node tests/delivery-preparation.test.mjs; node tests/delivery-coach.test.mjs; node tests/cargo-physics.test.mjs. Final results are recorded after the verification pass below. No browser or actual hardware validation is claimed.

Final verification for series/session stage: **97 automated checks passed** (8 session, 46 input/flight, 3 UI/locale/layout, 13 metrics, 10 attempt, 8 preparation, 5 coach, 4 physics). HTML nesting/unique IDs, complete SK/EN key parity, YAML parsing/series settings and `git diff --check` passed. The mixed pure series produced G=60, W=50, S=60, FIT=56; the real UI harness completed one delivery plus four timeouts with S=20 and retained an excluded interruption. Both-hand invalid retry/recentering, early ending and JSON history were verified with synthetic input. Shared SDK files remain unchanged. Browser, physical hardware and platform persistence were not validated.

## Simplify unfinished-session handling and fix explicit recentering — 2026-10-31

- User confirmed: discard an unfinished series and all its attempts on session end; retain completed series only. If none completed, delete the session. Remove the unfinished-result message/state and prune the attempt-loop history too. Keep monotonically increasing session IDs even after deletion.
- Found a definite recentering lifecycle issue: the in-game Set neutral button called Stop and never requested restart, leaving the interruption message after successful capture. It now captures and automatically starts a fresh try of the same slot when explicitly pressed in flight. Menu capture remains stopped, shows a neutral-ready message, and Start then begins flight. Failed capture/focus loss/device loss do not auto-start.
- Remove the repeated full-configuration comparison from the game tick; keep immutable snapshots, calibration locks and transition-time matching. This avoids that additional stop path in active control. Actual hardware cause of the reported initial no-movement condition has not been independently established.
- Per user request, run only four focused checks: menu neutral → Start → actual movement; in-flight neutral → automatic fresh try → actual movement; deleting unfinished series/empty session while retaining completed history; cancelling pending start and pruning the attempt-loop history. All four passed using synthetic samples. No full-suite, browser or physical-device run.

## Series length reduced to three — 2026-10-31

- User changed series length from five to three valid attempts. Aggregation/termination uses SERIES_LENGTH=3; SK/EN progress and delivery counts interpolate that same total. Invalid/interrupted attempts still do not advance the count.
- Position sequence horizontal-v2 is [0,-40,40]; exactly these three positions repeat for each series. Retain the attempt limit in the series snapshot. Update configuration/specification and existing expectations without changing force channels, metric weights, timeout or neutral settings.
- Only two focused checks are run: mixed three-attempt series aggregation and the real UI series/next-series/export flow. No full regression suite or hardware/browser check.
- Both checks passed; `git diff --check` is clean.

## Freeze G when the two-second W window ends — 2026-10-31

- User requested G to stop changing at the same deadline as W. Clip both in-band time and the G denominator at the exact W-window end, including an update that crosses preparation completion and/or window expiry. Later force drops during release no longer lower G; later in-band holding cannot raise it. S remains determined at actual release/timeout; invalid input still invalidates the attempt.
- Early release/timeout retains accumulated G; if the window never starts, accumulate G until release/timeout as before. The carrying_ms result field now describes the scored carrying interval, excluding post-window time.
- Updated metric implementation, affected expectations, specification and configuration. Only two focused checks run: deadline clipping/frozen values after later force changes; confirmed release after the deadline retaining G/W. Both passed. `git diff --check` passed; no full-suite, browser or hardware check.

## (1+1) ES mutations and acceptance — 2026-10-31

- Added assets/evolution-strategy.js and explicit user-approved device settings in assets/adaptation-settings.js. The UI enables adaptation for device gameplay; no simulation input/preset was added. Series now use five valid attempts for both parent and candidate, superseding the earlier three-attempt stage.
- Parent boundary proposes one force-band or zone-size mutation. Candidate acceptance requires strictly smaller distance to [70,80]; ties/worse and harder FIT<70 roll back. A fresh unchanged parent series follows evaluation before another proposal. Changes apply on explicit Next series. Incomplete/unreliable/comparison-incompatible data cannot consume a proposal. Session end cancels unevaluated proposals and restores the parent without comparing incomplete results.
- Runtime force scoring, warnings, range marker/label and zone rendering use recorded candidate settings. SK/EN status displays proposal, acceptance, rollback/cancellation and reasons. JSON history includes settings, configurations, completed parent/candidate records, selection state, distances and decision times. Supported difficulty_changed/feedback_neutral events retain existing source-frame/UI-only conventions.
- Per the user's subsequent explicit instruction, discomfort/fatigue controls and their automatic block are deferred, superseding the initial stage-5 request. No such control is claimed as implemented or tested.
- Verification: 110 automated checks passed across nine files (8 adaptation, 48 input/flight, 8 session, 11 attempt, 3 UI/locale/layout, 15 metrics, 8 preparation, 5 coach, 4 physics). Coverage includes exact proposal boundaries 70/85, distance boundaries 70/80, G/W difference 10, reproducible random selection below 10, both mutation bounds/fallback, strict acceptance/equality/worsening, harder FIT<70 rejection, invalid/partial series, center/order parity, retry, both-hand real-controller timeout/candidate/rollback flows, candidate band scoring/endpoints, SK/EN UI and cancellation/export. These use synthetic input; there was no browser or physical-device validation.
- HTML unique IDs/static locale references, complete SK/EN key/placeholder parity, YAML parsing/agreed settings and git diff --check passed. Shared SDK files are unchanged.

## Restore three-attempt series — 2026-10-31

- User requested three valid attempts again for both parent and candidate. SERIES_LENGTH=3 and horizontal-v2 offsets [0,-40,40] now govern series completion, aggregate denominators and adaptation reliability checks.
- Updated current specification/configuration, SK/EN candidate text and related expectations. Adaptation thresholds, mutation bounds and acceptance rules remain unchanged. This supersedes the five-attempt length in the preceding adaptation-stage history.
- Verification: 67 focused checks passed (8 session, 8 adaptation, 48 input/flight, 3 UI); YAML three-attempt settings and SK/EN key/placeholder parity passed. git diff --check passed. No browser or physical-device validation.

## Continuous mutation without a parent replay — 2026-10-31

- User requested immediate further mutation when FIT remains too high. Preserve the existing >85 threshold and inclusive 70–85 hold interval; series remain three valid attempts.
- Harder candidates with FIT>=70 now become the parent even if D is equal or larger (97→100 is accepted). FIT<70 rejects them. Easier candidates retain strict-D acceptance. This supersedes the earlier universal strict-D rule.
- After acceptance/rejection, immediately prepare a new candidate from the winner's existing completed series when its FIT is >85/<70; no additional parent-only series is required. With in-range FIT or exhausted bounds, retain settings. Each candidate still changes one parameter and evaluates three real valid attempts with matching centers/order; no live series mutations occur.
- Save evaluation and next proposal/retention as separate immutable history/events, with the just-completed series decision time. SK/EN UI displays both. Pending-proposal cancellation after acceptance restores the new accepted parent.
- Verification: 70 focused checks passed (11 adaptation, 48 input/flight, 8 session, 3 UI). Includes 97→100 acceptance with immediate mutation, exact 70/85 boundaries, consecutive candidates, rejection followed by immediate reproposal, bounds, preservation of the new parent on cancellation and actual SK/EN-ready UI decision/proposal flow. YAML contract, full SK/EN key/placeholder parity and git diff --check passed. Synthetic input only; no browser or hardware validation.

## Random seed per session — 2026-10-31

- User approved independent 50/50 selection for |G−W|<10 with a fresh random seed per session, rather than restarting seed=1. Keep the >=10 stronger/weaker rule and parameter-bound fallback unchanged; repeated component choices remain allowed.
- Runtime uses crypto.getRandomValues for the 32-bit initial seed on explicit session creation; setup/calibration does not consume a seed. Retries and next candidate series keep the generator. New session and Start after discarding an empty session each draw a fresh seed. Explicit seeds remain supported for deterministic replay/tests.
- Persist adaptation_seed in session JSON before the first result, initial_seed in each adaptation record, and seed/state/decisions in history/events. Update assets/adaptation-settings.js, assets/evolution-strategy.js, assets/helicopter-input.js, specification/configuration and relevant tests.
- Verification: 64 focused checks passed (12 adaptation, 49 input/flight, 3 UI). Mocked entropy verifies new-session seed draws, no reseed on retry/next series, seed=0 support, deterministic replay and JSON/history seed retention. Synthetic input only; no browser or physical-device validation.

## Active tasks — route mutations V3

### 1. Shared geometry and baseline

- [x] Introduce immutable course configuration and a single geometry builder for active objects, collision groups and rendering; inject the same series snapshot into gameplay, planning, diagnostics and previews without mutating global `OBSTACLES`.
- [x] Refactor helicopter/cargo collision checks, pickup correction, sweep/slide, swing constraints and cargo landing surfaces to use active geometry. Preserve existing gameplay and check the unmodified baseline first.
- [x] Render crane boom, suspended modules, cables, hook, buildings, decorations and contact highlights from the active configuration; keep SVG, collision rectangles and reference planner synchronized.

The baseline and the implementation passed all 15 Node test files. All 27 collision rectangles and 35 SVG bindings match the original runtime geometry and order. A synthetic device series with a moved beam verified the collision, reference planner, passage and landing inputs, and retry configuration. Browser and hardware checks are still pending.

### 2. Fixed MEDIUM course and feasibility

- [x] Build the initial `UNDER-1 → OVER-1 → UNDER-2` course using V3's proposed coordinates and existing construction artwork; give the two suspended modules and scaffolding stable independent IDs.
- [x] Implement rope/obstacle collision and motion blocking while preserving fixed rope length and avoiding penetration or teleportation; validate helicopter, swinging cargo and rope together.
- [x] Validate the full scene and all three B positions: static geometry, swing envelope, passage margins, scene bounds, pickup/departure, destination and transitions. Treat V3 dimensions and margins as provisional until checked.
- [x] Check that the intended ordered passages are feasible and examine possible bypasses within the stated planning model; use the existing reference planner and add topology checks. Test candidate paths using actual game physics and admissible commands, including the existing timeout. Record the scope and limits of each check.
- [x] Verify blocked penetration, sliding, rope/cargo/hull contacts, high-speed motion, roof exceptions and visual/physics alignment with focused synthetic tests; inspect browser presentation where available.

MEDIUM uses the proposed V3 coordinates. With the full-swing envelope and 4 units of margin per side, the three vertical clearances are 40.2, 70.8 and 22.2 scene units. The last figure uses the B roof as the conservative lower limit. The horizontal transition reserves are 40 and 65 units. Continuous vertical cuts in the static reference model each admit only the intended side. Removing the boom in the topology test opens an upper bypass at the second module. The proof covers first left-to-right crossings in the reference model and checks the compact physical stack against the boom gaps.

Six synthetic deliveries at the keyboard and device speed caps reached all three B positions without contact in 10.95–12.03 seconds against the 45-second limit, including pickup, stabilization and release. The tests exercised fixed-length rope translation and swing, sliding and retreat, roof exceptions, and passage order. All 17 Node test files passed. The Chrome map preview showed both modules, the boom and scaffolding at the configured coordinates. Physical-device testing remains pending.

### 3. Route and local passage measurements

- [x] Preserve current FIT and R/C/E formulas and invalid/interrupted semantics; calculate the reference from actual pickup for the active geometry, ensure its cache is geometry-aware, and keep expensive planning outside sensor callbacks.
- [x] Extend existing passage/collision tracking for active obstacle groups and stable IDs; distinguish above, below and mixed traversal by the whole carried system and capture approaches, retries, abandoned/unfinished and completed expected passages.
- [x] Define and test exactly when an obstacle is considered reached, including failure before a passage, so insufficient observations and repeated difficulty at the first obstacle are distinguishable.
- [x] Record per-passage union contact episodes/duration and body/side/command, diagnostic path/time/clearance, and reached/completed counts; keep unreached Q null and incomplete reached Q zero as specified in V3. Do not count duplicate or overlapping contacts twice.
- [x] Implement V3's proposed local Q and aggregation, with its evidence thresholds, as a separate adaptation diagnostic; do not add it to FIT. Verify approach abandonment, reverse travel, mixed routes, retries, timeout and missing or invalid input.

`obstacle_passages` includes every active group. Reach requires movement toward the group within 120 scene units or a qualifying blocked contact there after pickup. Local contacts stop at the first B observation. `passage_summary` aggregates Q, completion and repeated evidence after three valid attempts. Route planning uses the geometry-keyed cache and the actual pickup position. Q remains a diagnostic outside FIT.

All 17 Node test files passed. Focused checks cover simultaneous grouped contacts and commands, rope clearance, wrong-side and reverse motion, retry, the first-B cutoff and global C, and versioned series evidence. Synthetic MEDIUM trials distinguish first-passage timeouts from unreached later passages, retain local observations on excluded trials without scoring them, and verify frame correlation and JSON export. YAML and SK/EN parity passed. Physical-device verification remains pending.

### 4. One-gene geometry candidates

- [x] Implement immutable genotype, V3's initial values, candidate mutations, bounds, direction checks and feasibility rejection. A candidate changes exactly one active gene and preserves all other series settings.
- [x] Enable and verify genes sequentially: first module bottom, second module bottom, second module X, then building height with its roof decorations. Check that each direction actually changes the intended clearance and does not damage other passages.
- [x] Check every enabled value, boundary, step, permitted combination and all three B positions; reject infeasible, bypass-producing or wrongly ordered candidates with a recorded reason. Explicitly resolve the second module's initial upper bound before enabling two-way mutation.
- [x] Reuse the same candidate configuration and position sequence for all three valid attempts; retries repeat the same slot and geometry. Apply changes only on Next series.

MEDIUM uses the V3 option of starting the second module at bottom 230, with bounds 220–240. Bottom 250 reduces the conservative reserve above the B roof to 12.2 units. All four genes use 10-unit grid steps. A development request through `course_gene` and `course_direction` applies one checked step on the first Next series and records the result or rejection reason. The parent and candidate share force, zone and position order. Ending an unfinished comparison restores the parent course.

All 375 combinations passed clearance, topology and timed delivery checks. The game physics completed 2,250 synthetic deliveries covering all three B positions at both speed caps. The validator uses a slower final approach to clear the last module before the first B observation. Tests cover both mutation directions, bounds and rejected cases, visual alignment and retry and cancellation with synthetic left- and right-hand input. All 18 Node test files passed. The starting layout was inspected in Chrome. Physical-device verification remains pending.

### 5. Structural levels

- [x] After MEDIUM and individual genes are verified, build and validate nested EASY `UNDER → OVER` and HARD `UNDER → OVER → UNDER → OVER` templates. Find and check the second building's placement; disable HARD with a recorded reason if it cannot be made feasible.
- [x] Add `courseLevel` only after verifying transitions 0↔1↔2, bounds, all active gene combinations, required topology and all three target positions. Add/remove the corresponding visuals and colliders together and retain inactive gene values.
- [x] Verify each structural change adds/removes the intended functional obstacle and transition, preserves common geometry, produces no forbidden bypass and recalculates reference paths; do not infer difficulty solely from object count or path length.

The shared layout extends the right boundary from x=1840 to x=2020. The delivery roof moved to x=1600, base B to x=1665 and the crane mast to x=1900 for all three levels. HARD adds a 100 × 322 second building at (1375,340), with at least 35 units of extra horizontal transition clearance after the second module. The layout keeps all three B positions beyond the final obstacle with the full permitted swing. A horizontal module mutation in HARD is rejected because its two transition clearances change in opposite directions. Values inherited from MEDIUM remain valid when switching levels.

All four adjacent transitions passed geometry, topology and reference-path checks. The full matrix covered 775 active combinations and 4,650 contact-free synthetic flights to the three B positions at both speed caps. All 18 Node test files passed. Tests covered separate SVG and collision removal, retained genes, retries and cancellation with both synthetic hands, and omitted passage records on easier levels. Chrome preview confirmed the shared layout. SK/EN parity and YAML passed. Physical-device verification remains pending.
