# Rescue Helicopter — Action Plan

## Current agreements — 2026-10-30

APP_DESCRIPTION.md is the current gameplay specification; game-config.yaml records agreed settings and planned results. This plan is not authorization: the user selects each implementation stage. The user has now authorized one device-controlled cargo attempt with pickup/carry/release, a fixed stabilization window, results, temporary Restart and no timeout; manual simulation remains deferred.

This revision replaces the contradictory earlier plan rather than retaining obsolete instructions under an override notice.

## Current implementation

- Main page: separate calibration and map/attempt screens, one selected hand, force target 20–80%, confirmed pickup/release, one fixed stabilization window, results and temporary Restart. No timeout, scoring, series or adaptation.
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
- Success requires the cargo center inside B at release after the first two-second stabilization window; W=100 is not required. The window never restarts.
- Timeout is disabled for now. Pickup: >30% for 200 ms within 24 units of cargo attachment; release: <10% for 200 ms. Force target: 20–80%, inclusive. Metrics remain future work.
- Input loss/invalidity stops and invalidates: retain reason, exclude from five, do not assign zero scores. Explicit Retry after recovery restarts the same setup.
- No pause/resume. Temporary Restart is allowed during/after an attempt, retaining earlier records and valid calibration. Final series Next Attempt/Retry policy is deferred.
- Five valid attempts per series, including failures. Afterward show results and wait for Next Series or End Session. Early ending retains finished results, marks any active attempt interrupted and excludes incomplete series from adaptation.
- G/W are time-weighted per attempt, with series arithmetic means. S is success percentage. FIT = 0.4 × G + 0.4 × W + 0.2 × S.
- Retain initial A/B positions and 120 × 120 B zone. Start over A without attaching cargo. Remove the central building in later scene work. Other buildings are passable scenery; flight is bounded by the scene.
- Show force/band, mode/phase, progress, time, stabilization and corrective/release guidance, then result/reason and G/W/S; series results add FIT. Use text plus graphics and SK/EN parity.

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
- [ ] Define action thresholds, target band and constraints without inventing clinical limits.
- [ ] Define neutral tolerance, input validity/gap handling, reconnect flow and independent hand profiles.
- [ ] Expose required controls/status and verify SDK sample contracts before connecting device gameplay.

Calibration discussion is in progress. Gesture and force-basis agreements do not approve unresolved numerical settings or establish hardware validation.

### 3. Gameplay and separate simulation

- [x] Define single-attempt geometry, force band/thresholds, 200 ms confirmations, explicit start, carried bounds and inclusive zone edges.
- [x] Implement one attempt from scratch with device input, fixed two-second first-entry window, success/failure result, no timeout and temporary Restart.
- [ ] Remove central building, retain initial A/B geometry and add accessible SK/EN guidance.
- [ ] Agree simulation controls/preset and implement its separate checking mode and records.
- [x] Verify pickup/release, fixed window, results and restart with synthetic logic/UI checks.
- [ ] Verify actual hardware delivery and later session completion.

### 4. Metrics and results

- [ ] Implement G/W/S/FIT and exactly five valid attempts, retaining failures and excluding invalid inputs.
- [ ] Verify 8/10 force seconds → G=80; 1.5/2 window seconds → W=75; G=80/W=75/S=100 → FIT=82.
- [ ] Preserve attempt/series records, modes, configuration snapshots and reasons across series.
- [ ] Resolve numerical edge cases and result precision; missing data never becomes zero performance.

### 5. Adaptation — provisionally retained algorithm

- [ ] Resolve steps, bounds and explicit discomfort/fatigue control before automatic changes. Reported discomfort/fatigue prevents increases; do not infer it from FIT.
- [ ] Parent FIT >85: harder; <70: easier; otherwise keep. Target interval: 70–80.
- [ ] Mutate one parameter: force-band width around unchanged target, or zone width/height together around unchanged center. Position is variety, not ranked difficulty.
- [ ] For |G−W| ≥10 choose stronger for harder, weaker for easier; otherwise reproducible random selection. At bounds try the other parameter, then retain if neither can change.
- [ ] Evaluate a candidate via a separate five-valid-attempt series using the same position sequence and mode. Never mutate inside a series.
- [ ] Accept only strict improvement in distance to [70,80]; ties/worse retain parent. Reject harder candidates below 70. No decisions from incomplete series.
- [ ] Save parent/candidate configurations, metrics, decision and reason.

### 6. SDK/platform integration and verification

- [ ] Verify existing result APIs and map game results, including final_score semantics/type, without silently changing shared contracts.
- [ ] Resolve save/export and recording lifecycle covering the intended session.
- [ ] Consult EVENT_SCHEMA.md/current helpers for supported events, timestamps and frame correlation; no fabricated simulation sensor frames.
- [ ] Verify full flow and both hand selections; distinguish simulation/browser checks from actual hardware validation.

## Remaining questions

See APP_DESCRIPTION.md implementation gates and game-config.yaml unresolved settings. Calibration/device values, simulation presets and adaptation bounds are not agreed. Defer stretchable/multisegment rope physics, obstacles, tremor assessment, route scoring and machine learning.

## Flight-check verification

- Automated: `node tests/helicopter.test.mjs` — logic checks with synthetic samples covering both hands, velocity/neutral, timing, bounds, invalid input, focus loss, event/frame correlation, combined peak/hold capture and legacy force calibration. `node tests/helicopter-ui.test.mjs` executes the real UI module in a DOM/event harness through calibration, screen transition, SVG movement and focus-loss stop; this is not a browser check.
- Serve with `python3 -m http.server 8080`, open `http://localhost:8080?dev=true&game_id=test-game&lang=sk` (repeat with `lang=en`). Start the existing Streamer separately.
- Connect RehaPiano and choose a hand on the calibration screen. Capture movement Rest → Up → Left → Right; Down is automatic. Apply movement calibration. Capture force Rest → Squeeze, holding a comfortable squeeze for the full three-second countdown, and apply force calibration. There must be no separate Hold control.
- Return to neutral, then select Start attempt / Spustiť pokus. The calibration screen must disappear and flight must start. Check upward/downward front tilt and left/right side tilt; stronger tilt should increase speed, neutral should stop without drift. Hold above 30% near cargo for 200 ms to attach it; carry with the displayed 20–80% target band. Enter B, wait for the two-second window, then hold below 10% for 200 ms to release. Check early/outside failures and temporary Restart without recalibration; no timeout should occur. If flight is unavailable, read the explicit blocker; during flight compare the detected direction feedback with your tilt.
- Check all scene edges and diagonal motion. Stop/start explicitly. Switch windows: flight must stop and remain stopped after returning. Restore focus and start explicitly.
- Interrupt the selected device signal: flight must stop; restore it, recalibrate and start explicitly. Repeat for the other hand and check that the unselected hand does not command flight.

## Verification boundary

Logic tests use synthetic input, not real hardware. No browser, hardware or deployment validation has been performed for this flight check. Shared SDK files are unchanged. Full recording, save/export, scoring/series/adaptation and platform result integration remain later work. Historical reference-test results are not evidence for this implementation.

Single-attempt checks: `node tests/helicopter-attempt.test.mjs` covers thresholds/confirmation resets, fixed rope, early/outside release, inclusive edges, one non-restarting window, no timeout, retained restart records and invalid/interrupted outcomes.

- [x] Add fixed-length damped cargo swing and post-release falling/landing. Keep delivery final at confirmed release; Restart resets all physics. Verify with `node tests/cargo-physics.test.mjs` and the attempt/UI checks.
