# APP_DESCRIPTION.md — Rescue Helicopter

> **Purpose:** Game definition for the RehaPiano platform, preserving the original template structure. This describes the target MVP, not a claim that every feature is implemented.
>
> **Agreed:** pick-and-place gameplay, G/W/S/FIT evaluation, and adaptation between five-attempt series. **Open:** calibrated kilograms versus individual percentages for force, including numeric thresholds, limits, and mutation steps.

---

## 1. Basic Information / Základné informácie

| Field / Pole | Value / Hodnota |
|--------------|-----------------|
| **App Name / Názov aplikácie** | Rescue Helicopter |
| **App ID** | `rescue-helicopter` — proposed; platform registration pending |
| **Version / Verzia** | MVP specification 1.0.0; not a production release |
| **Category / Kategória** | Rehabilitation game prototype |
| **Author / Autor** | Not specified |
| **Contact / Kontakt** | Not specified |
| **Created / Vytvorené** | Specification completed on 2026-10-25; original project creation date not established |
| **Last Updated / Posledná aktualizácia** | 2026-10-25 |

## 2. Purpose & Goals / Účel a ciele

### 2.1 Main Purpose / Hlavný účel

Provide a simple 2D exercise in which the player controls a helicopter through wrist movement, picks up cargo through finger grip, carries it to a delivery zone, stabilizes, and releases it. Evaluate grip control and wrist stabilization, then adapt difficulty between series.

FIT is a game performance score. It is not a diagnosis, a validated measure of rehabilitation progress, or evidence of treatment effectiveness.

### 2.2 Therapeutic Goals / Terapeutické ciele

Intended exercise goals, subject to separate clinical evaluation:

- Maintain grip within an individual target band rather than maximize force.
- Control wrist movement and return to a calibrated neutral orientation.
- Practice hand-eye coordination during transport and placement.
- Coordinate gripping, positioning, stabilization, and voluntary release.

The MVP does not assess individual finger dexterity, physiological tremor, overall movement quality, or clinical strength improvement.

### 2.3 Clinical Use Cases / Klinické použitie

The initial use case is a rehabilitation research and demonstration prototype. A specialist determines suitability, individual exercise limits, and supervision. No disease-specific indication or age-specific clinical protocol is established by this specification.

## 3. Target Audience / Cieľová skupina

### 3.1 Primary Users / Primárni používatelia

- Patients performing an individually configured exercise.
- Clinicians/therapists selecting settings and reviewing results.
- Researchers evaluating the prototype and adaptation behavior.
- Developers testing with simulation and devices.

### 3.2 Required Abilities / Požadované schopnosti

| Ability / Schopnosť | Required / Požadované | Notes / Poznámky |
|---------------------|----------------------|------------------|
| Vision | Required for the current visual task | Follow helicopter, cargo, zone, and indicators |
| Hearing | No | Essential feedback must also be visible |
| Finger movement | Grip and release response | A reliable aggregate grip signal; no universal force minimum prescribed |
| Wrist movement | Two distinguishable calibrated directions | Individual comfortable ranges; detect insufficient/invalid calibration |
| Cognitive function | Follow the task sequence, with assistance if needed | No clinical screening threshold defined |

Use one selected hand per exercise. Support left and right selection with independent profiles. Do not switch hands during an attempt or combine hands in one series. Simultaneous and alternating two-hand gameplay are outside the MVP.

## 4. Game Concept / Koncept hry

### 4.1 Core Gameplay / Základná hrateľnosť

Wrist tilt controls helicopter velocity on two calibrated axes. Squeezing near the cargo attaches it to the hook. The player carries the cargo into the delivery zone, returns the wrist to neutral, completes a two-second stabilization window, and releases inside the zone.

Greater calibrated tilt produces greater speed within fixed limits. Neutral stops commanded movement without simulated inertia. The main project's current position-controlled cursor must be adapted to this velocity model.

### 4.2 Game Flow / Priebeh hry

1. **Start:** initialize services, select the hand, check data, and complete force/movement calibration.
2. **Preparation:** show instructions and countdown; begin scored play only with valid calibration and input.
3. **Main loop:** approach, pick up, transport, stabilize, release, and show the result. Advance explicitly to the next attempt.
4. **Series:** collect five valid attempts on one difficulty configuration. Valid failed deliveries count. Invalid sensor attempts do not count and must be repeated.
5. **Progression:** evaluate series G/W/S/FIT; retain difficulty or test one candidate through a new real series.
6. **End condition:** configured session limit or explicit player/operator finish. The default limit and time-versus-series policy remain open. Preserve partial series without using them for adaptation.
7. **Results:** show metrics, successful deliveries, and adaptation decisions; save and offer export.

### 4.3 Input Methods / Vstupné metódy

| Input Type / Typ vstupu | Used / Používané | Description / Popis |
|-------------------------|------------------|---------------------|
| Finger force | Yes | Calibrated aggregate grip for actions and G; current controller includes all five fingers |
| IMU calibrated tilt axes | Yes | Velocity and angular deviations from neutral |
| Yaw | No separate action | Quaternion processing may use full orientation; yaw is not separately scored |
| Acceleration | No direct action | Do not substitute raw acceleration for orientation |
| Single hand | Yes | Selected left or right hand |
| Both hands simultaneously | No | Independent profiles do not imply two-hand gameplay |
| Keyboard simulation | Development only | Direction keys and simulated grip; clearly labeled |

**Force remains an open design decision:** either verified conversion of sensor readings to kilograms or patient-specific percentages relative to an individual calibration level. The main controller currently produces percentages; the reference uses simulated kilograms. No verified physical conversion is established. Do not finalize units, targets, thresholds, bounds, or force mutation steps implicitly.

### 4.4 Success Criteria / Kritériá úspechu

A delivery succeeds when cargo is released with its center inside the delivery rectangle after the first stabilization window has completed. W=100 is not required.

Early release, release outside the zone, and timeout are valid unsuccessful outcomes. Retain accumulated G/W. Sensor failure is an invalid measurement, not a performance failure.

Pickup requires hook proximity and force above a pickup threshold for a confirmation interval. Release requires force below a separate lower threshold for a confirmation interval. These thresholds provide hysteresis and are independent of the G scoring band. Leaving that band alone must not drop cargo.

## 5. Visual Design / Vizuálny dizajn

### 5.1 Overall Style / Celkový štýl

Use the supplied Level 01 interface as the initial visual basis: light background, clear 2D helicopter/cargo scene, readable HUD, and dashed zone outlines. Further visual refinement is expected.

Three buildings are scenery without collision or route penalties. Use a simple rope and attached cargo without swing physics. Zone interiors remain unfilled.

### 5.2 Color Scheme / Farebná schéma

Initial reference palette; communicate meaning through text/icons as well as color:

| Purpose / Účel | Color / Farba | Hex Code |
|----------------|---------------|----------|
| Background | Off-white | `#fbfcfa` |
| Text/outlines | Dark gray-blue | `#344953` |
| Pickup cue | Orange | `#d9914f` |
| Delivery / primary action | Blue | `#5288b8` |
| Success | Green | `#438a71` |
| Error | Red | `#d76559` |

### 5.3 UI Layout Sketch / Náčrt rozloženia UI

```text
Header: title | active hand | device status | pause / finish
HUD: current force + target band | stabilization | attempt / deliveries
Field: pickup building → helicopter and cargo → delivery zone
Footer: current instruction | attempt time remaining | next / retry
Results: G / W / S / FIT | series history | adaptation | save / export
```

Keep detailed calibration controls before gameplay. Distinguish attempt progress from delivery count. Stabilization progress shows elapsed window time, not W or guaranteed success. Force units must be explicit once selected.

### 5.4 Visual Assets Required / Potrebné vizuálne prvky

Assets currently belong to the reference project and are not integrated here:

| Asset | Description / Popis | Format | Source viewBox |
|-------|---------------------|--------|----------------|
| `helicopter.svg` | Body | SVG | 220 × 110 |
| `rotor.svg` | Main rotor | SVG | 180 × 12 |
| `tail-rotor.svg` | Tail rotor | SVG | 34 × 34 |
| `hook.svg` | Hook | SVG | 18 × 26 |
| `cargo.svg` | Cargo | SVG | 56 × 56 |
| `platform.svg` | Delivery platform | SVG | 120 × 40 |
| `building-low.svg` | Pickup/delivery buildings | SVG | 250 × 164 |
| `building-tall.svg` | Central scenery | SVG | 250 × 322 |

Draw rope and zone outlines in Canvas. Source viewBox dimensions are not mandatory rendered sizes.

### 5.5 Reference Images / Referenčné obrázky

- [Initial scene](../Rescue_Helicopter_Level_01/docs/level-01.jpg)
- [Delivered cargo](../Rescue_Helicopter_Level_01/docs/delivered.jpg)

These are local sibling-project references. Copy required assets into this repository during integration; runtime must not depend on that directory.

## 6. Audio Design / Zvukový dizajn

### 6.1 Sound Effects / Zvukové efekty

Optional enhancement, not an implemented Rescue Helicopter capability in the main project:

| Sound / Zvuk | Trigger / Spúšťač | File / Súbor | Duration |
|--------------|-------------------|--------------|----------|
| Start cue | Gameplay starts | To be selected or synthesized | To be selected |
| Success cue | Successful delivery | To be selected or synthesized | Brief |
| Error cue | Valid unsuccessful attempt | To be selected or synthesized | Brief |

Audio is optional and supplements visible feedback. Respect browser audio permissions and log only sounds actually played. Exact assets and settings are not yet selected.

### 6.2 Background Music / Hudba na pozadí

No background music is required for the MVP. Adaptive music is outside scope.

## 7. Haptic Feedback / Haptická spätná väzba

### 7.1 Vibration Patterns / Vzory vibrácií

Haptics are optional. No PWM, channel selection, or duration is prescribed without device verification.

| Event / Udalosť | Fingers / Prsty | PWM | Duration (ms) | Pattern |
|-----------------|-----------------|-----|---------------|---------|
| Optional successful delivery | Selected hand; channels pending | Pending | Pending | Brief confirmation after scoring |
| Optional unsuccessful attempt | Selected hand; channels pending | Pending | Pending | Distinct brief feedback after scoring |

### 7.2 Haptic Strategy / Haptická stratégia

Avoid vibrations during scored stabilization that could influence the response. Use `game.triggerHaptic(...)` for any added patterns; its helper handles finger conversion and logs the haptic event. Do not log it twice. Missing haptic hardware must not prevent gameplay.

## 8. Game Logic / Herná logika

### 8.1 State Diagram / Stavový diagram

Target session flow, layered on the existing SDK lifecycle:

```text
Initialize → connect → health check → calibration → countdown
→ attempts → series evaluation → keep / evaluate candidate
→ further series or finish → results and saving
```

Attempt flow:

```text
READY → CARRY → STABILIZING → FINISHED
Any active state → FINISHED on release or timeout where applicable
Any active state → INVALID on unreliable input → explicit retry
```

`INVALID` is a logical outcome; implementation may use `FINISHED` with `valid=false`, as the reference does.

- **READY:** approach cargo and confirm pickup. Initially preserve the reference rule: timeout starts on the first movement or grip effort, not idle preparation.
- **CARRY:** attached cargo follows the hook; G accumulates until release or timeout.
- **STABILIZING:** first entry of the cargo center starts one fixed 2000 ms window. G continues; W accumulates only within that window. Exit/re-entry never pauses or restarts it. After completion, repositioning is allowed before release, but W no longer changes.
- **FINISHED:** show outcome and await explicit next/retry action.

Pause or hidden-tab handling stops commanded movement and freezes scored time. Resume with fresh input; do not count pause time or integrate across it. Reconnect does not restore an invalid attempt automatically. Verify calibration, recalibrate where required, and repeat explicitly. An explicit discomfort/fatigue stop prevents automatic increases; do not infer these conditions from FIT.

| Condition | Visible response | Evaluation consequence |
|-----------|------------------|------------------------|
| Force outside scoring band | Marker outside band and corrective guidance | Interval does not add to G; no automatic drop |
| Sustained force below release threshold | Cargo released | Evaluate zone and window completion |
| Cargo outside zone during window | Return-to-zone guidance; window continues | Interval does not add to W |
| Wrist outside neutral | Return-to-neutral guidance | Interval does not add to W |
| Early release | Early-release result | S=0; remaining W window contributes zero |
| Release outside zone | Unsuccessful placement | S=0; retain accumulated G/W |
| Timeout | End attempt with timeout message | S=0; retain G/W, or G=W=0 if never picked up |
| Invalid/stale sensor input | Stop movement, request retry | Invalid attempt excluded from adaptation |

### 8.2 Difficulty Levels / Úrovne obtiažnosti

Difficulty is a configuration, not a clinical easy/medium/hard classification.

| Parameter | Harder | Easier | Constraints |
|-----------|--------|--------|-------------|
| `FORCE_RANGE` | Narrow around unchanged target | Widen around unchanged target | Units, numeric bounds, minimum width, and step remain open |
| `DELIVERY_ZONE_SIZE` | Reduce both dimensions | Increase both dimensions | Reference: 120 px square, limits 70–180 px; proposed step 15 px |
| `DELIVERY_ZONE_POSITION` | Not classified as harder | Not classified as easier | Task variety through predefined reachable positions |

Change one difficulty parameter per candidate. Keep difficulty constant within each series. Position can follow a predefined schedule between attempts; use the same ordered positions for parent and candidate comparisons.

Do not mutate helicopter speed, movement sensitivity, obstacles, stabilization duration, neutral tolerance, or attempts per series.

### 8.3 Scoring System / Bodovací systém

For valid attempt i:

```text
G_i = 100 × carrying time with force in [force_min, force_max]
            / total valid carrying time
W_i = 100 × time simultaneously inside the zone AND wrist-neutral
            within the first stabilization window / 2000 ms
S_i = 100 if delivered successfully; otherwise 0
```

Neutral initially means absolute angular deviation ≤5° on each calibrated task axis. This reference value is an engineering setting, not a patient safety limit. Verify the quaternion-to-axis measurement contract; cursor coordinates cannot substitute for angles. Keep this tolerance and the two-second window fixed across compared series.

Use elapsed sensor time, not rendered frame counts. G includes stabilization and later carrying until release. No pickup before timeout with working sensors produces G=W=S=0. No window entry produces W=0. Release 0.5 seconds into the window limits W to 25. Invalid measurements produce unavailable metrics, not zeros.

For five valid attempts:

```text
G = mean(G_i)
W = mean(W_i)
S = mean(S_i) = 100 × successful deliveries / 5
FIT = 0.4 × G + 0.4 × W + 0.2 × S
```

All scores range from 0 to 100. G=80, W=75, S=100 gives FIT=82. FIT is not the delivery percentage. No route, speed, streak, or maximum-force bonuses are added.

### 8.4 Algorithm / Algoritmus

Use `(1+1) Evolution Strategy`: one current configuration (parent), one candidate (child), and a separate real series to evaluate the candidate.

| Parent FIT | Decision |
|------------|----------|
| Below 70 | Propose easier configuration |
| 70–85 inclusive | Keep configuration |
| Above 85 | Propose harder configuration |

Target FIT is 70–80; 80–85 is a no-change buffer. Select the mutation axis:

- Harder: prefer force if G ≥ W+10; prefer zone size if W ≥ G+10.
- Easier: prefer force if G ≤ W−10; prefer zone size if W ≤ G−10.
- Difference below 10: randomly choose an axis; record the choice and use reproducible randomness in tests.
- Axis at bounds: try the other. If neither can change, retain the configuration and record why.

```text
D(FIT) = 70 - FIT    if FIT < 70
D(FIT) = 0           if 70 <= FIT <= 80
D(FIT) = FIT - 80    if FIT > 80

Evaluate a complete parent series.
If parent FIT is in [70, 85], keep configuration.
Otherwise propose one bounded change and run a real child series.
Reject a harder child with FIT < 70.
Otherwise accept only if D(child FIT) < D(parent FIT).
On equal or worse distance, reject and restore parent configuration.
```

Easing from FIT=60 to 65 may be accepted before reaching 70. Never decide from partial or invalid series. Preserve configurations, results, and reasons. After rollback, remeasure on the retained configuration before proposing again. A manual configuration or hand change cancels a pending comparison and starts a new baseline.

## 9. Configuration Parameters / Konfiguračné parametre

This is the target contract. New names are proposed game-specific fields, not existing supported URL parameters. `game-config.yaml` remains a template and needs later alignment; editing YAML alone does not establish runtime support.

### 9.1 Doctor-Configurable Parameters / Parametre konfigurovateľné lekárom

Keep no more than ten required fields. Never silently use reference simulated kilogram values for patients.

| Parameter | Type | Initial value | Range / unit | Required | Description |
|-----------|------|---------------|--------------|----------|-------------|
| `hand` | enum | Explicit selection | left / right | Yes | Active hand |
| Session limit | integer + policy | Pending | Time or series count | Yes | Must allow baseline and candidate evaluation |
| `adaptive_difficulty` | boolean | Enabled for adaptive demo | true / false | No | Disabled mode retains fixed configuration |
| `force_target`, `force_min`, `force_max` | numeric fields | Pending force decision | Same declared unit | Yes before scored device play | Individual target and scoring band |
| `delivery_zone_size_px` | integer | 120 | 70–180 logical px initially | No | Square target zone |
| `attempt_timeout_seconds` | integer | 45 | Positive seconds | No | Technical attempt limit |
| `audio_feedback` | boolean | Disabled until implemented | true / false | No | Optional sound |
| `haptic_feedback` | boolean | Disabled until implemented | true / false | No | Optional haptics |

### 9.2 Hidden/Advanced Parameters / Skryté/pokročilé parametre

| Parameter | Initial value | Description |
|-----------|---------------|-------------|
| Force unit | Undecided | Verified calibrated kg or individual %; store with force configuration |
| Force bounds / minimum band width | Undecided | Individually established constraints; comfort alone does not establish medical safety |
| Pickup / release thresholds | Undecided | Same unit as force; release threshold below pickup threshold |
| Pickup / release confirmation | Reference: 180 / 120 ms | Debounce settings to verify with actual input |
| Force mutation step | Undecided | Depends on units and individual constraints |
| Zone mutation step | Proposed 15 logical px | Both dimensions; preserve center |
| Attempts per series | 5 | Fixed across comparisons |
| Stabilization window | 2000 ms | Fixed |
| Neutral tolerance | Initially 5° per task axis | Fixed across comparisons; engineering setting |
| Target FIT / no-change ceiling | 70–80 / 85 | Engineering adaptation settings |
| G/W selection difference | 10 points | Mutation axis preference |
| Stale-data interval | Reference: 250 ms | Main calibration uses 500 ms checks; unify gameplay validity explicitly |
| Zone schedule / seed | Predefined | Same reachable positions/order for comparison |
| Movement calibration | Per hand | Neutral, axes, comfortable ranges; not mutated |
| Input mode | Device or explicit DEV simulation | Simulation is not measured patient input |

## 10. Output Data / Výstupné dáta

### 10.1 Result Schema / Schéma výsledkov

Preserve the SDK submission envelope: `game_id`, `player_number`, `config`, `results`, `events`, `recording_id`, and `timestamp`. Current runtime results contain `score`, `rounds`, `startTime`, and `endTime`; the YAML template names `final_score` and `actual_duration_seconds`. Align these explicitly during implementation without silently changing the platform contract.

Target game-specific data:

| Field | Type | Required | Unit | Description |
|-------|------|----------|------|-------------|
| `actual_duration_seconds` | float | Yes | s | Session elapsed duration; store scored active durations separately |
| `attempts` | array | Yes | — | Attempt/series IDs, hand, mode, validity, outcome/reason, G/W/S, active duration, configuration, relevant frames |
| `series` | array | Yes | — | ID, count, complete/partial status, G/W/S/FIT for complete series, configuration and position schedule |
| `difficulty_progression` | array | Yes | — | Parent/child IDs, mutation, before/after values, direction, decision, and reason; may be empty |
| `calibration` | object | Yes | Declared units | Per-hand profile metadata and validity; no patient-identifying fields |
| `recording_id` | string or null | When available | — | Existing sensor recording reference |

Invalid attempts retain diagnostic metadata but have unavailable G/W/S. Do not assign zero FIT to incomplete or invalid series. Preserve full precision for adaptation; round only for presentation.

Session-level `score`/`final_score` aggregation remains to be finalized; series FIT is authoritative. Keep difficulty context visible rather than treating scores at different configurations as directly equivalent. Save on explicit finish and retain retry/export if submission fails.

### 10.2 Event Types Generated / Generované typy udalostí

Use event names supported by `EVENT_SCHEMA.md` and `js/game-events.js`. Put game-specific meanings in payloads rather than adding unsupported types.

| Category | Event Types | Game use |
|----------|-------------|----------|
| `visual_stimulus` | `target_shown`, `target_hidden`, `target_moved`, `cue_instruction`, `feedback_success`, `feedback_error`, `feedback_warning`, `progress_updated`, `score_displayed` | Zones, instructions, outcomes, meaningful indicator updates |
| `audio_stimulus` | `beep_start`, `beep_success`, `beep_error` | Only sounds actually played |
| `haptic_stimulus` | `vibration_success`, `vibration_error` | Optional post-attempt feedback via SDK helper |
| `user_input` | `finger_press`, `finger_release`, `finger_force_change`, `hand_tilt`, `hand_stable`, `button_click`, `response_correct`, `response_incorrect`, `response_timeout`, `response_early` | Actions/outcomes; identify aggregate grip in payload |
| `game_state` | `game_start`, `game_end`, `game_pause`, `game_resume`, `round_start`, `round_end`, `phase_change`, `difficulty_changed`, `calibration_start`, `calibration_step`, `calibration_complete`, `calibration_failed` | Attempts, series boundaries, calibration, candidate application/decision |
| `device_event` | `device_connected`, `device_disconnected`, `device_reconnected`, `device_error` | Device and validity changes |

Include hand, attempt/series IDs, relevant configuration, and reason. Preserve timestamps and source `frame_id` when available, independently per hand. Do not invent sensor frames for UI-only actions. Log meaningful changes rather than every rendered frame.

## 11. Accessibility / Prístupnosť

### 11.1 Accessibility Features / Funkcie prístupnosti

Target requirements:

- One-hand play with individual calibration.
- Readable instructions, accessible control names, visible focus, and keyboard-operable menus/pause/retry/finish.
- Essential feedback through text/icons as well as color; hearing not required.
- Uniform scene scaling and readable HUD.
- Recoverable connection and calibration errors.
- Clearly distinguished simulation controls.

Full nonvisual gameplay, dedicated high-contrast mode, and adjustable text sizing are not verified features. Do not claim full screen-reader support for the Canvas game.

### 11.2 Localization / Lokalizácia

Slovak (SK) and English (EN) are required with matching keys in `i18n/`. Translate instructions, calibration, feedback, labels, settings, and results. Replace the reference's hardcoded Russian UI copy during integration.

## 12. Technical Requirements / Technické požiadavky

### 12.1 Browser Support / Podpora prehliadačov

Target current desktop Chrome, Edge, and Firefox supporting ES modules, Canvas, and WebSocket. Exact minimum versions remain to be verified. Safari is not an initial acceptance target.

### 12.2 Performance Targets / Výkonnostné ciele

| Metric | Target | Notes |
|--------|--------|-------|
| Rendering | Approximately 60 FPS on target workstation | Requires measurement; not a current guarantee |
| Sample processing | Keep up with approximately 100 Hz per device | Lightweight work, bounded storage, scoring independent of rendering |
| Scheduling | SDK tick approximately 10 Hz | Scheduling/status, not a substitute for sensor-time metrics |
| Scene | Reference 1280 × 720 | Uniform scaling; zone steps use logical pixels |
| Timing | Consistent monotonic basis | Verify device/server clock units and map explicitly |

Process valid samples independently of rendering, reject non-finite input, and clean up timers/listeners/connections. Archive completed series outside resettable attempt state. Recording must cover the configured session; the current movement screen's late duration change to 3600 seconds is not the final lifecycle.

### 12.3 External Dependencies / Externé závislosti

| Dependency | Version | Purpose | Required |
|------------|---------|---------|----------|
| Vanilla JS / ES modules / Canvas | Browser-provided | Gameplay/rendering | Yes |
| Existing RehaPiano SDK | Repository contract | Samples, lifecycle, events, recording/results | Integration |
| Streamer service | Environment-provided | Hardware input/commands | Device mode |
| Main application | Environment-provided | Result submission | Platform mode |

No new framework, dependency installation, build system, or Docker rebuild is required. Use `FINGER_MAP` for ADC indices and SDK haptic helpers. Keep shared SDK edit boundaries from `AGENTS.md`.

Verify normalized `SensorSample` fields rather than assuming raw message shape. Documentation describes normalized quaternions while the SDK divides components by 16384; the existing game controller handles unit and fixed-point forms. Verify actual device output and coordinate conventions before integration.

## 13. Testing Checklist / Kontrolný zoznam testovania

Unchecked items are integrated MVP acceptance work, not completed validation claims.

### 13.1 Functional Tests / Funkčné testy

- [ ] Device connection, hand identification, and clear missing-hardware behavior.
- [ ] Explicit simulation supports a complete demonstration without hardware.
- [ ] Left/right profiles remain independent; both hands work separately.
- [ ] Invalid calibration prevents scored device play.
- [ ] Tilt controls velocity; neutral stops; pickup/release debounce works.
- [ ] Eight in-range seconds out of ten carrying seconds gives G=80.
- [ ] 1.5 seconds inside and neutral out of two gives W=75.
- [ ] G=80/W=75/S=100 gives FIT=82.
- [ ] Early release limits W; re-entry never restarts the window; delivery can succeed with W<100.
- [ ] Five valid attempts complete a series; valid failures count and invalid attempts repeat.
- [ ] FIT=86/G=95/W=70 prefers narrowing force range.
- [ ] FIT=65.2/G=70/W=43 prefers increasing zone size.
- [ ] FIT=78 generates no candidate.
- [ ] A harder child below 70 is rejected; equal distances retain parent.
- [ ] Bounds, single-axis mutation, and matching position schedules hold.
- [ ] Results/history survive new-series resets.
- [ ] SK/EN parity, keyboard focus, controls, and non-color feedback work.
- [ ] Events have supported names, context, timestamps, and appropriate frame correlation.
- [ ] Session finish, recording stop, export, saving, and exit work.

### 13.2 Edge Cases / Hraničné prípady

- [ ] Missing/non-finite force or IMU, timestamp gaps, duplicate/out-of-order samples, complete stream loss.
- [ ] Disconnection/reconnection during calibration, carrying, and stabilization.
- [ ] Force above the display limit remains distinguishable for scoring.
- [ ] Brief low-force pulses do not release cargo.
- [ ] No pickup, no action after attempt activation, timeout, and repeated failures.
- [ ] Pause/hidden tab/resume do not count paused time or integrate stale input.
- [ ] Both axes at bounds retain configuration and log why.
- [ ] Hand/manual changes and early finish cancel invalid comparisons.
- [ ] Failed result submission preserves data and allows retry/export.

Reference baseline: all 14 standalone Node tests passed during the initial investigation. This validates reference logic only. No fresh browser or hardware validation has been performed for an integrated game.

## 14. Version History / História verzií

| Version | Date | Changes |
|---------|------|---------|
| Specification 1.0.0 | 2026-10-25 | Replaced template with agreed MVP, FIT/adaptation rules, integration gaps, and open force decision |

## 15. Additional Notes / Ďalšie poznámky

**Current implementation:** the main repository is a movement/force calibration screen. The sibling reference has keyboard gameplay, metrics, and manual mutations. Automatic adaptation and device integration into that scene are incomplete. This document does not modify code or `game-config.yaml`.

**Open decisions:**

1. Force in verified kg versus individual %; conversion/calibration method, numeric target, band, limits, action thresholds, and mutation step.
2. Default session limit and completion policy, including calibration and recording coverage.
3. Session score aggregation and explicit mapping to runtime/YAML result fields.
4. Optional audio/haptic settings and assets; final platform registration and author/contact metadata.

**Outside the MVP:** obstacle mutations/collisions, route scoring, turn penalties, tremor diagnosis, complex cargo physics, machine-learning prediction, simultaneous two-hand play, and adaptive movement sensitivity.

First milestone: one calibrated device-controlled attempt with reliable G/W/S. Then add series/FIT, adaptation/rollback, and saving. Do not add personal or patient-identifying information to source, fixtures, or example exports.

## 16. Attachments / Prílohy

- [Action plan](ACTION_PLAN.md)
- [Repository instructions](AGENTS.md)
- [Configuration template — pending alignment](game-config.yaml)
- [SDK guide](DEVELOPER_GUIDE.md)
- [Event schema](EVENT_SCHEMA.md)
- [Original reference specification](../Rescue_Helicopter_Level_01/docs/specification.md)
- [Reference implementation notes](../Rescue_Helicopter_Level_01/docs/implementation-notes.md)
- [Reference asset inventory](../Rescue_Helicopter_Level_01/ASSETS.md)

Clinical protocols, validation studies, and user-testing feedback have not been supplied. Sibling links are local references and are not automatically included in deployments.

---

**Document Status / Stav dokumentu:** Draft for review. Core gameplay, FIT, and adaptation agreed in discussion; unresolved decisions listed in section 15.

**Last Reviewed By / Naposledy skontroloval:** Prepared by Codex on 2026-10-25; user review of completed document pending.
