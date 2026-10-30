# Rescue Helicopter — Action Plan

## Current agreements — 2026-10-30

APP_DESCRIPTION.md is the current gameplay specification; game-config.yaml records agreed settings and planned results. This plan is not authorization: the user selects each implementation stage. The present task ends with documentation. No gameplay, scene, calibration or SDK implementation starts here.

This revision replaces the contradictory earlier plan rather than retaining obsolete instructions under an override notice.

## Current implementation

- Main page: localized SK/EN scene preview, decorative animation and force placeholder; no attempt loop, device game input or metrics.
- Existing movement/force calibration is separate in movement-test.html. Its behavior does not settle open product decisions.
- Reference ../Rescue_Helicopter_Level_01 supplies requirements and graphics. Gameplay and metrics will be implemented from scratch, not imported.
- SDK manifesto loading is not implemented; YAML and planned results still require integration.

## Agreed rules

- Primary input: one selected RehaPiano hand, left or right, for both velocity control and force. Keep profiles separate; ignore the other hand for gameplay.
- Tilt controls velocity in all directions, including up/down and diagonals. Greater tilt outside neutral increases speed to a maximum. Neutral stops without inertia; altitude is retained. No automatic descent or separate thrust control.
- Simulation remains a separate checking mode with arbitrary force units and separate results. Device input is required for the playable MVP; the earlier preview-only restriction is withdrawn.
- Calibration discussion is deferred, including automatic versus captured Down. Device units and numerical settings remain open.
- Pickup needs hook/attachment proximity and above-threshold force continuously for short confirmation. Fixed-length rope, no swinging. Out-of-band force reduces G without independently detaching cargo.
- Release requires force below a separate lower threshold for short confirmation. Interrupted confirmations reset. Confirmed release ends the attempt; no reattachment.
- Success requires the cargo center inside B at release after the first two-second stabilization window; W=100 is not required. The window never restarts.
- Timeout: 45 seconds from activation, including approach/pickup. Reliable failures count and retain G/W with S=0. No pickup gives G=0; no entry gives W=0; unused W-window time after early ending is unsuccessful.
- Input loss/invalidity stops and invalidates: retain reason, exclude from five, do not assign zero scores. Explicit Retry after recovery restarts the same setup.
- No pause/resume. Valid results cannot be erased/replaced. Next Attempt follows a valid result; Retry is only for invalid attempts.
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

- [ ] Revisit movement/force calibration and Down when the user selects this stage.
- [ ] Define force representation/channels, action thresholds, target band and constraints without inventing clinical limits.
- [ ] Define neutral tolerance, input validity/gap handling, reconnect flow and independent hand profiles.
- [ ] Expose required controls/status and verify SDK sample contracts before connecting device gameplay.

Calibration is deferred for discussion, not excluded from the playable MVP.

### 3. Gameplay and separate simulation

- [ ] Resolve numeric flight settings, geometry, confirmations, start interaction, boundaries and event-order edge cases.
- [ ] Implement agreed lifecycle from scratch with device input and no pause.
- [ ] Remove central building, retain initial A/B geometry and add accessible SK/EN guidance.
- [ ] Agree simulation controls/preset and implement its separate checking mode and records.
- [ ] Verify pickup/release, fixed window, timeout, invalid retry and session completion.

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

See APP_DESCRIPTION.md implementation gates and game-config.yaml unresolved settings. Calibration/device values, simulation presets and adaptation bounds are not agreed. Defer complex rope physics, obstacles, tremor assessment, route scoring and machine learning.

## Verification boundary

This documentation revision changes no implementation, graphics or SDK files. Document/YAML checks do not establish runtime, browser, hardware or deployment validation. Historical reference-test results are not evidence for the future implementation.
