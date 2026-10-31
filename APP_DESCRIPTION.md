# Rescue Helicopter — MVP specification

Status: agreed gameplay rules, with explicit open configuration/integration questions.
Updated: 2026-10-31. This document describes the agreed MVP and identifies the implemented single-attempt scope separately from planned work.

## Scope and current implementation

The main page starts with SK/EN device calibration, then runs one cargo attempt: pickup, carry, one fixed stabilization window and confirmed release with a success/failure result. Timeout is disabled for now. A temporary Restart resets the setup without repeating valid calibration; completed/interrupted records remain in memory. Metrics, series, adaptation and platform result submission are not implemented. The separate map preview and legacy movement-test screen remain available.

Implement gameplay and metrics from scratch with existing vanilla JavaScript modules and SDK helpers. Reference `../Rescue_Helicopter_Level_01` supplies requirements and graphics, not its gameplay loop. The user has selected device calibration and a single cargo attempt; subsequent implementation stages require selection. Scores are game-performance measures, not validated clinical assessments. Do not invent clinical force limits or ranges of motion.

## Input modes and hand selection

- Primary mode: RehaPiano device. One selected hand, left or right, controls both flight and grip force. The other hand does not affect gameplay; calibration profiles remain separate.
- Simulation: a separate checking mode without hardware, using arbitrary force units. Never label them kilograms or implicit patient percentages. Mark simulation results and keep them separate from device results and adaptation comparisons. Keyboard details and numeric simulation presets remain open.
- The previous device-preview-only restriction is superseded. Device gameplay is required in the playable MVP. The current authorized step includes connection, calibration and one device-controlled cargo attempt with temporary Restart and no timeout. Manual simulation is deferred.
- Agreed movement calibration: capture neutral, Up, Left and Right; retain automatic Down mirrored from Up. Up/down means tilting the front of the hand-worn device upward/downward; left/right means tilting it onto the corresponding side. Translation without a change in orientation does not command flight. One IMU measures device orientation and cannot distinguish wrist movement from whole-arm movement producing the same orientation.
- Force calibration on the main page is Rest → Squeeze → Apply. The single three-second Squeeze records peak signal and holding reference together; there is no separate Hold control. Squeeze comfortably and hold until the countdown ends, without requiring maximal effort. Aggregate all five fingers and express force as an individual percentage relative to calibrated holding response, not kilograms. Current action thresholds and force band are defined below. Future scored-neutral tolerance and further calibration changes remain open. Simulation settings must never silently become device settings.
- Initial movement calibration retains the existing captures and learned local axes. Save/load a versioned JSON file containing complete movement and force mappings for each available hand and flight response settings. No browser storage or server profile service is used. The file excludes absolute orientations, raw captures, logs and personal identifiers. Loading validates all hands before changing live state, restores both calibrations, and requires fresh input and a new session neutral. Keep the same device, hand and attachment; recalibrate when fit, comfortable movement or force response changes.
- On Start with a loaded profile or after signal loss, hold a comfortable neutral pose: settle for 0.5 seconds, then capture 1 second of valid stable orientation. Flight starts only after successful capture, with no attempt timing beforehand. Stability checks use quaternion dispersion and endpoint drift (0.035 rad technical limit, not a prescribed range of motion). A minimum of 80 samples is required. A failed/interrupted capture never starts flight. Set neutral position explicitly stops an active attempt and captures a new reference without automatically restarting. Never adapt neutral during active control. Fresh initial calibration already establishes neutral; subsequent attempts in the same session may reuse it.
- Relative rotation uses Hamilton w,x,y,z and inverse(neutral) × current, projected onto the learned local axes. A common world rotation cancels mathematically. Actual device quaternion convention, fusion mode, drift and magnetic interference still require hardware verification; this change does not configure firmware fusion or add compass filtering.

## Flight and scene

Hand tilt controls velocity along both screen axes: left/right, up/down and diagonals. Outside a neutral dead zone, greater tilt increases speed up to a maximum. Neutral stops the helicopter at its current position without inertia. Altitude is retained: no automatic descent or separate thrust input. Grip force controls cargo, not altitude.

Use calibrated directions rather than assumed raw IMU axes. The flight check uses the existing quaternion calibration and individual directional ranges, without the preview cursor's position smoothing. At the user's request for greater sensitivity, flight commands use 0.25 of the calibrated dead-zone width and a gain of 2 after dead-zone removal; the legacy movement preview retains its original response. These are game-response settings, not clinical thresholds. The normalized tilt commands velocity directly; neutral stops immediately. The agreed maximum speed is 240 logical pixels per second, with combined diagonal speed capped at that maximum. Actual device axes, scaling and comfort still require hardware verification; reference angles are not clinical defaults.

The scene uses a 2400 × 1080 logical view with origin (-560, -180), adding 240 units on each side of the previous 1920-wide view. Background, ground and flight bounds cover the full expanded view. The outer buildings move 300 units outward each from the original layout (100 initially, then another 200), leaving gaps of 435 and 465 units to the unchanged central building. Move their shadows, zones, labels, platform, cargo and initial helicopter together; retain artwork sizes and the 120 × 120 delivery zone. Start over cargo A without attaching it: the player supplies pickup force. Pickup uses a 24-unit distance between the hook tip and cargo top-center; the initial 13-unit gap is inside this radius.

Remove the central building in the later gameplay scene implementation; the flight check retains existing scenery. Buildings are passable scenery; no collision penalties, route scoring or moving obstacles. For the flight check, clamp the complete helicopter, rotors, fixed rope and hook to the scene. Cargo stays at A until pickup, then swings on the fixed-length rope with a damped pendulum response to helicopter acceleration. While attached, clamp the cargo bottom to the scene bottom (flight translation y ≤399).

### Current device attempt

- Map preview is available from the calibration screen or directly with `?preview=true`. It shows the existing map and decorative animation without connecting hardware or starting flight; force remains unavailable and flight Start/Stop controls are hidden. Back to calibration returns to the normal device setup. This is a visual preview, not input simulation or a scored attempt.
- Explicit Connect, selected hand, capture/apply both calibrations or load a saved JSON, then Start attempt. Calibration and game occupy mutually exclusive screens. A loaded profile first acquires session neutral before activating the attempt; Back to calibration interrupts it. The short neutral-capture instruction is separate from gameplay timing. No gameplay countdown, timeout or scoring runs at this stage.
- Movement remains 3 seconds per captured pose; force Rest remains 4 seconds and the combined Squeeze lasts 3 seconds. Record peak ADC across the whole squeeze; derive the holding reference from the final second, retaining existing per-finger noise, sign and holding-stability validation. Store the observed peak separately from the holding reference defining 100%. The legacy movement-test preview retains its original three-stage force procedure.
- Show an explicit blocker when connection, valid input or applied calibration is missing. During flight show detected tilt direction/neutral next to the active/stopped status. The animation toggle is decorative and does not start flight. Button availability must not require document.hasFocus(); losing focus after starting still stops flight.
- The flight screen fills the browser viewport with a small outer border and uniformly scaled scene artwork. Compact bordered overlays contain grip force and Start/Stop/Back to calibration controls. Remove the long flight instruction panel and focus-loss explanation; retain only a short flying/stopped label and actual input/calibration blockers. Focus-loss stopping behavior remains unchanged. Calibration keeps its own separate screen.
- Decorative helicopter pitch follows horizontal flight velocity: up to 8° nose-down to the right, nose-up to the left, easing back to level on stop. Rotate the hull and both rotors around the rope attachment; keep rope/hook independent of hull pitch; the loaded rope follows the cargo pendulum. Visual easing uses monotonic elapsed time, independently of flight physics. Disable pitch for reduced-motion preferences and reserve a 14-unit hull margin at the side/top scene boundaries to prevent clipping.
- Preserve independent left/right profiles. Only the selected hand commands flight and the force display.
- Missing/invalid required force or quaternion input, removal, disconnect or a 500 ms gap stops flight. Retain applied movement and force mappings, discard interrupted incomplete calibration and stale force filters, and invalidate the affected hand's session neutral. Restore valid input and start explicitly to capture neutral; no automatic continuation. The legacy movement-test calibration lifecycle remains unchanged.
- Focus loss stops flight and cancels any active capture. Returning focus does not resume flight. Explicit Stop is available for the flight check; this does not add pause/resume to scored attempts.
- Use existing StreamerClient, SensorSample and GameEventsLogger directly for this isolated check. Do not send the firmware calibration command with undocumented semantics. Full GameApp recording/results/session integration is deferred.
- Physics advances on a monotonic scheduler and on input changes; SVG rendering only reads state. Events use supported names and actual source frame IDs when present. UI-only events have null frame IDs.

## Attempt lifecycle

1. Ready: connect the selected hand, capture/apply both calibrations and explicitly Start attempt.
2. Active approach/pickup: wait for hook proximity and confirmed force. There is no timeout.
3. Carry: confirmed pickup attaches the cargo. Show the 20–80% target band; G measurement remains future work.
4. Stabilization: the attached cargo center first entering B starts the single two-second window. Leaving/re-entering never restarts it. W measurement remains future work.
5. After stabilization: the completed window remains eligible; position may be corrected before release.
6. Result: confirmed release ends the attempt. Show success or the failure reason; no reattachment within the same attempt. Temporary Restart starts a fresh setup.

### Pickup, carrying and release

Pickup requires hook-tip proximity to cargo top-center within 24 logical units and calibrated force strictly above 30% continuously for 200 ms. Losing either condition resets confirmation.

Cargo swings on a fixed-length, damped pendulum (116-unit rope, upright 48-unit cargo), with angular excursion limited to ±20°. Acceleration and stopping excite the swing; it settles while the helicopter stays still. Zone entry and release use the actual cargo center. On confirmed release the attempt ends immediately using the same delivery criteria. Cargo then falls and lands visually on a roof or ground surface below it; landing never re-evaluates the recorded result. Restart cancels the fall and resets the pendulum. No in-flight building collisions are added. The default target force band is 20–80%, endpoints inclusive. Out-of-band force shows corrective feedback without detaching cargo. Future G scoring will use this band; scoring is not implemented in this step.

Release requires calibrated force strictly below 10% continuously for 200 ms. Returning to 10% or above resets confirmation. Pickup and release thresholds provide hysteresis.

At confirmed release, success requires the cargo center inside B and completion of the first two-second stabilization window. W=100 is not required. Every other release ends unsuccessfully. Use position/time at confirmation, not at the start of force reduction. Zone edges are inclusive; complete the window before evaluating a simultaneous confirmed release. A perfect neutral hold is not a condition of delivery success, consistent with W=100 not being required.

### Timeout and validity

Timeout is disabled at the user’s request. No 45-second deadline or automatic timeout result runs in the current attempt.

Loss of connection or invalid required data from the selected hand stops and invalidates the attempt. Preserve its reason, exclude it from the five valid attempts and do not convert missing data into zero scores. After recovery, explicit Retry restarts the same cargo, zone and configuration, never the invalid attempt midway. Use the existing 500 ms gap limit and required valid quaternion/force input. Focus loss or manual Stop interrupts the attempt; it is not a delivery failure.

| Status | Series treatment | Result |
|---|---|---|
| Valid success | Counts | Retain G/W; S=100 |
| Valid failure: early/outside release | Counts | Retain G/W; S=0 |
| Invalid input | Excluded; retry same setup | Reason retained; no scored G/W/S/FIT |
| Interrupted by session completion | Excluded | Retain reason and finished results; no scored attempt result |

### No pause; no replacement of valid results

There is no user pause/resume. The preview's decorative animation toggle is not a gameplay pause requirement. Input failure follows invalidation/retry rules, not pause/resume.

Temporary prototype exception requested by the user: Restart is available during or after an attempt when calibration/input are valid. It interrupts any active attempt and resets cargo, flight position, confirmations and stabilization window without recalibration. Preserve previous result/interruption records rather than replacing them. There is no pause/resume. Series lifecycle and final Next Attempt/Retry policy remain later work.

## Metrics and series

Use elapsed time independent of rendering FPS; preserve calculation precision separately from UI rounding.

- `G_i = 100 × inBandCarryingSeconds / carryingSeconds`, from confirmed pickup until confirmed release, including stabilization. The force interval includes both endpoints. No pickup with reliable input gives G=0.
- `W_i = 100 × insideAndNeutralSeconds / 2`, only during the first two seconds after the attached cargo center enters B. Both containment and hand-neutral tolerance must hold simultaneously. Leaving/re-entering never restarts the window. Afterward W never changes. No entry gives W=0. Early release leaves the unused window unsuccessful, retaining accumulated qualifying time.
- S_i=100 for success, otherwise 0 for a valid failure. Valid failures retain accumulated G/W.
- A series contains exactly five valid attempts, including failures, under one configuration. Invalid attempts do not advance the count.
- Series G/W are arithmetic means of five attempt values, not pooled carrying durations. `S = 100 × successfulDeliveries / 5`.
- `FIT = 0.4 × G + 0.4 × W + 0.2 × S`. Scores range 0–100; show delivery success separately from FIT.

Acceptance examples: 8 correct-force seconds in 10 carrying seconds gives G=80; 1.5 qualifying seconds in the two-second window gives W=75; G=80, W=75, S=100 gives FIT=82. Missing input invalidates rather than scoring zero.

Future metric zero-duration cases and numeric W neutral tolerance remain open. Current zone edges are inclusive, the stabilization window completes before evaluating release at the same instant, and timeout is disabled.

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

- Device/calibration: hardware verification, possible predefined device axes and future scored W neutral tolerance. The current attempt uses the existing calibration and 500 ms gap limit. Force band and action thresholds are agreed above.
- Gameplay: core single-attempt geometry, thresholds, confirmations, explicit start, carried bounds and inclusive zone edges are implemented. Revisit the temporary restart/no-timeout policy before series work.
- Simulation: keyboard mapping, force behavior and numeric checking preset. Arbitrary units are agreed; values are not.
- Adaptation: steps/bounds, reproducible selection details, discomfort/fatigue control and presentation of proposed changes.
- Results/integration: SDK/platform mapping, save/export/recording lifecycle, precise timing fields, event contract and UI rounding.

Do not silently fill these questions with reference examples, simulation settings or clinical assumptions.
