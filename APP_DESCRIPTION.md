# Rescue Helicopter — MVP specification

Status: agreed gameplay rules, with explicit open configuration/integration questions.
Updated: 2026-10-30. This document describes the intended MVP, not implemented functionality.

## Scope and current implementation

The main page (`index.html`, `assets/helicopter-ui.js`) provides a localized SK/EN scene preview, decorative rotor animation and force-card placeholder. It does not run attempts, calculate metrics or connect game input to hardware. Existing movement/force calibration is separate in `movement-test.html`.

Implement gameplay and metrics from scratch with existing vanilla JavaScript modules and SDK helpers. Reference `../Rescue_Helicopter_Level_01` supplies requirements and graphics, not its gameplay loop. This task authorizes documentation only; each implementation stage requires user selection. Scores are game-performance measures, not validated clinical assessments. Do not invent clinical force limits or ranges of motion.

## Input modes and hand selection

- Primary mode: RehaPiano device. One selected hand, left or right, controls both flight and grip force. The other hand does not affect gameplay; calibration profiles remain separate.
- Simulation: a separate checking mode without hardware, using arbitrary force units. Never label them kilograms or implicit patient percentages. Mark simulation results and keep them separate from device results and adaptation comparisons. Keyboard details and numeric simulation presets remain open.
- The previous device-preview-only restriction is superseded. Device gameplay is required in the playable MVP, but implementation is not authorized by this documentation task.
- Calibration decisions are deferred until the dedicated stage, including automatic versus separately captured Down. Existing calibration behavior is not approved merely because it exists.
- Device force units, aggregation of channels, thresholds, neutral tolerance and calibration prerequisites remain open. Simulation settings must never silently become device settings.

## Flight and scene

Hand tilt controls velocity along both screen axes: left/right, up/down and diagonals. Outside a neutral dead zone, greater tilt increases speed up to a maximum. Neutral stops the helicopter at its current position without inertia. Altitude is retained: no automatic descent or separate thrust input. Grip force controls cargo, not altitude.

Use verified calibrated directions rather than assumed raw IMU axes. The existing movement preview maps orientation to cursor position, not the required velocity. Dead-zone values, maximum speed, sensitivity, diagonal speed handling and smoothing remain open. Reference angles are not clinical defaults.

Retain the current 1280 × 720 logical scene, initial A/B positions and 120 × 120 delivery zone. Start over cargo A without attaching it: the player supplies pickup force. Exact hook proximity and initial alignment remain to be specified so pickup is possible as intended.

Remove the central building in the later scene implementation. Remaining buildings are passable scenery; no collision penalties, route scoring or moving obstacles. Movement is bounded by the scene; exact clamping/anchor details accounting for helicopter and cargo remain open. No graphics changes are authorized in this documentation task.

## Attempt lifecycle

1. Ready: show selected mode/hand, controls and configuration. Start/countdown interaction remains open; waiting before activation does not consume attempt time.
2. Active approach/pickup: the 45-second timeout starts at activation, before approach and pickup.
3. Carry: confirmed pickup attaches the cargo and starts G measurement.
4. Stabilization: the attached cargo center first entering B starts the single two-second W window; G continues.
5. After stabilization: W is frozen; position may be corrected before release or timeout.
6. Result: confirmed release or timeout ends the attempt. Show outcome/reason and applicable metrics. No reattachment within the same attempt.

### Pickup, carrying and release

Pickup requires hook/attachment proximity and force continuously above the pickup threshold for a short confirmation duration. Losing either condition resets confirmation. Numeric proximity, threshold and duration remain open.

Cargo follows on a fixed-length rope without swinging. Force outside the G scoring band reduces G but does not independently detach cargo. Action thresholds are separate from the scoring band.

Release requires force continuously below a separate release threshold for a short confirmation duration. Returning to or above the threshold resets confirmation. The release threshold is lower than the pickup threshold (hysteresis). Numeric thresholds/durations remain open.

At confirmed release, success requires the cargo center inside B and completion of the first two-second stabilization window. W=100 is not required. Every other release ends unsuccessfully. Use position/time at confirmation, not at the start of force reduction.

### Timeout and validity

Timeout is 45 seconds of active attempt time, including approach, pickup and carrying. It is a game limit, not a clinical restriction. With reliable input it is a valid failure and counts toward the series.

Loss of connection or invalid required data from the selected hand stops and invalidates the attempt. Preserve its reason, exclude it from the five valid attempts and do not convert missing data into zero scores. After recovery, explicit Retry restarts the same cargo, zone and configuration, never the invalid attempt midway. Acceptable input-gap duration and validity checks are deferred to device integration.

| Status | Series treatment | Result |
|---|---|---|
| Valid success | Counts | Retain G/W; S=100 |
| Valid failure: early/outside release or timeout | Counts | Retain G/W; S=0 |
| Invalid input | Excluded; retry same setup | Reason retained; no scored G/W/S/FIT |
| Interrupted by session completion | Excluded | Retain reason and finished results; no scored attempt result |

### No pause; no replacement of valid results

There is no user pause/resume. The preview's decorative animation toggle is not a gameplay pause requirement. Input failure follows invalidation/retry rules, not pause/resume.

A valid failure cannot be erased by manual retry. After a valid result use Next Attempt; Retry is only for invalid attempts. During an active attempt the user may end the session but cannot pause or manually restart it.

## Metrics and series

Use elapsed time independent of rendering FPS; preserve calculation precision separately from UI rounding.

- `G_i = 100 × inBandCarryingSeconds / carryingSeconds`, from confirmed pickup until confirmed release or timeout, including stabilization. The force interval includes both endpoints. No pickup with reliable input gives G=0.
- `W_i = 100 × insideAndNeutralSeconds / 2`, only during the first two seconds after the attached cargo center enters B. Both containment and hand-neutral tolerance must hold simultaneously. Leaving/re-entering never restarts the window. Afterward W never changes. No entry gives W=0. Early release or timeout leaves the unused window unsuccessful, retaining accumulated qualifying time.
- S_i=100 for success, otherwise 0 for a valid failure. Valid failures retain accumulated G/W.
- A series contains exactly five valid attempts, including failures, under one configuration. Invalid attempts do not advance the count.
- Series G/W are arithmetic means of five attempt values, not pooled carrying durations. `S = 100 × successfulDeliveries / 5`.
- `FIT = 0.4 × G + 0.4 × W + 0.2 × S`. Scores range 0–100; show delivery success separately from FIT.

Acceptance examples: 8 correct-force seconds in 10 carrying seconds gives G=80; 1.5 qualifying seconds in the two-second window gives W=75; G=80, W=75, S=100 gives FIT=82. Missing input invalidates rather than scoring zero.

Zero-duration numerical edge cases, zone-edge inclusion and simultaneous release/timeout ordering remain open; resolve them before implementing the relevant transitions. Numeric neutral tolerance is deferred to calibration.

## Session completion

After five valid attempts show series results and wait for Next Series or End Session. No automatic next series. Retain completed records across series.

Early completion retains finished results and marks any active attempt interrupted. An incomplete series produces no completed-series FIT or adaptation decision; its finished attempt results remain available. Five attempts end a series, not automatically the session. No total session-duration limit is agreed.

## Visible guidance

Show current force/target band, mode, phase, valid-attempt progress out of five and remaining time. During delivery show stabilization progress and guidance to return to B, return the hand to neutral or release when eligible. Indicate below/in/above the force band. An expired window alone must not prompt release while outside B.

Attempt results show outcome/reason and scored G/W/S; completed-series results also show FIT. Invalid or unavailable values must not appear as measured zeros. Use text plus graphics, accessible controls and SK/EN parity; do not rely on color alone. Exact wording, concurrent-cue priority and optional audio/haptics remain open. Neither audio nor haptics is required by these agreements.

## Planned adaptation

The user provisionally accepted retaining the action-plan algorithm for a later stage:

- Parent FIT >85: harder; FIT <70: easier; 70–85 inclusive: retain. Target interval: 70–80, with an 80–85 buffer.
- Change exactly one parameter: force-band width around an unchanged target, or zone width/height together around its center. Never automatically raise target force.
- Retain the plan's selection rule: for |G−W| ≥10 points, prefer the stronger component for harder and weaker for easier. Otherwise use reproducible random selection. At bounds try the other parameter; if neither can change, retain configuration and log why.
- Zone position is variety, not ranked difficulty. Compare parent/candidate with the same position sequence; fixed B is sufficient for the initial gameplay stage.
- Evaluate a candidate through a separate five-valid-attempt series without changes inside a series. Distance D to [70,80] is 70−FIT below 70, zero inside, FIT−80 above 80.
- Accept only a strictly smaller distance; ties/worse retain parent. Reject a harder candidate below 70 even if distance improved.
- Preserve parent/candidate settings, metrics, decision and reason. Never decide from an incomplete series or compare device and simulation results.

Steps, engineering bounds and the explicit discomfort/fatigue control remain open. Retain the plan's requirement that reported discomfort/fatigue prevents automatic increases; never infer these states from FIT or invent clinical thresholds. Resolve required settings/control before implementing adaptation.

## Configuration, results and SDK boundary

`game-config.yaml` records agreed settings and planned results. Unresolved parameters have no numeric defaults. YAML is a specification artifact: `js/config.js` currently reports that manifesto loading is not implemented.

Planned records retain mode, selected hand where applicable, configuration snapshot, attempt identifier/order, status/outcome/reason, timing and scored attempt G/W/S. Completed series retain five contributing attempts, G/W/S/FIT and adaptation history. Invalid/interrupted records remain distinct. Preserve device timestamps/frame correlation where available; do not fabricate sensor frames for simulation or store patient-identifying data.

This is not a change to shared SDK APIs or platform payloads. Mapping to existing result fields (including `final_score`), save/export format and event names/payloads must be verified during integration. Preserve existing APIs and consult `EVENT_SCHEMA.md` and `js/game-events.js` before event implementation. Use FINGER_MAP for future finger conversion and game.triggerHaptic(...) if haptics are later approved.

## Remaining questions and implementation gates

- Device/calibration: force representation/channels, prerequisites and Down procedure, neutral tolerance, validity checks and acceptable input gap.
- Gameplay: numeric dead zone, sensitivity, speed, diagonal handling and smoothing; pickup geometry, thresholds/confirmation durations; start interaction; scene clamping, zone edges and event ordering.
- Simulation: keyboard mapping, force behavior and numeric checking preset. Arbitrary units are agreed; values are not.
- Adaptation: steps/bounds, reproducible selection details, discomfort/fatigue control and presentation of proposed changes.
- Results/integration: SDK/platform mapping, save/export/recording lifecycle, precise timing fields, event contract and UI rounding.

Do not silently fill these questions with reference examples, simulation settings or clinical assumptions.
