# RehaPiano Web Game — Codex Instructions

## Project and scope
- This repository is a vanilla HTML/CSS/JavaScript web-game template for the RehaPiano rehabilitation platform; prefer existing ES modules and SDK helpers over new dependencies or frameworks.
- Game UI/logic: `index.html`; styles: `css/`; SK/EN translations: `i18n/`; configuration: `game-config.yaml`; game specification: `APP_DESCRIPTION.md`.
- Runtime SDK: `js/app.js`, `js/config.js`, `js/streamer.js`, `js/data-model.js`, `js/health-checker.js`, `js/game-events.js`, `js/translations.js`.

## Read documentation only when relevant
- For routine, localized changes: inspect only the impacted source files and immediate callers. Do not read every Markdown file up front.
- New gameplay/requirements/configuration/results: consult the relevant sections of `APP_DESCRIPTION.md` and `game-config.yaml`. Note that `APP_DESCRIPTION.md` may still be an unfilled template; do not treat placeholders as confirmed product requirements.
- Sensor, WebSocket, IMU, calibration, haptic or service integration: consult the relevant sections of `DEVELOPER_GUIDE.md`; verify the current implementation in `js/data-model.js` / `js/streamer.js` before assuming fields or behavior.
- Event categories/payloads/timing: consult `EVENT_SCHEMA.md` and verify event names against `js/game-events.js`.
- Detailed game development conventions or checklists: consult only relevant sections of `CLAUDE.md`.
- Setup / Docker / deployment: consult `README.md` or the relevant deployment sections of `DEVELOPER_GUIDE.md`.
- If documentation and code disagree, report the discrepancy and verify the actual current contract rather than silently guessing.

## Non-negotiable integration contracts
- Use `FINGER_MAP` from `js/config.js` when converting finger indices. Config indices are `0=little` through `4=thumb`; ADC indices are `1..5`; haptic indices reverse the config order. Never index `sample.adc` with the config index.
- Keep hands separate: use `sample.hand` and account for `left`, `right`, and both-hands scenarios.
- WebSocket raw samples and normalized game callback samples are different interfaces in the documentation. Check `js/data-model.js` before using raw `imu.quatW`-style fields in game callbacks or assuming an IMU coordinate frame, calibration state, or quaternion convention.
- Keep `onSample` (~100 Hz per device) lightweight: avoid unbounded history, expensive work, repeated allocations or excessive console logging. Use `onGameTick` (~10 Hz) for lower-frequency game scheduling. Manage event listeners, timers and connections cleanly.
- Log game stimuli (visual/audio/haptic), user responses and relevant state changes using the existing event logger. Preserve timestamps and sensor `frame_id` correlation; use names/payloads supported by `EVENT_SCHEMA.md` and `js/game-events.js`.
- Use `game.triggerHaptic(...)` rather than manually converting haptic finger indices; the helper is documented as logging the haptic event, so avoid duplicate event logging.
- Treat device loss, missing hardware, reconnects, calibration failure and invalid sensor values as normal failure paths. Do not invent clinical thresholds or assume a patient's safe range of motion.
- Do not add personal or patient-identifying data to source code, sample logs, test fixtures or commits.

## Edit boundaries and style
- For ordinary game tasks, modify `index.html`, `game-config.yaml`, `APP_DESCRIPTION.md`, `css/`, `i18n/`, or game assets as needed.
- Treat `js/config.js`, `js/streamer.js`, `js/data-model.js`, `js/health-checker.js` and `js/translations.js` as shared SDK contracts: do not edit them for a game-only task without explicit user approval. Changes to `js/app.js` and `js/game-events.js` require a concrete compatibility reason.
- Preserve existing APIs, event names, result schemas and left/right-hand behavior unless the task explicitly requests a contract change.
- Use 4-space indentation, camelCase functions/variables, PascalCase classes, and JSDoc for public or nontrivial functions. Prefer small targeted edits; avoid unrelated refactors.
- Maintain SK and EN locale parity for user-visible text; avoid adding hardcoded user-facing copy that bypasses `i18n/`.

## Efficient workflow
- Start by locating the affected files and reading only the relevant ranges (`rg`/targeted file reads). Avoid project-wide dumps, full test logs and repeat scans unless needed.
- For a small edit, implement directly without a long architectural plan. For cross-module or risky work, briefly state the approach and compatibility impact first.
- Do not install dependencies, create new infrastructure, or rebuild Docker images unless the task requires it.
- Check the existing working tree before edits if Git is available; never overwrite unrelated user changes or perform destructive Git operations.

## Verification and handoff
- Local development command: `python -m http.server 8080`; DEV URL: `http://localhost:8080?dev=true&game_id=test-game`.
- Validate the touched behavior with the smallest available check. For sensor work, check force/IMU values and left/right-hand behavior; for game logic, check timing/results; for event work, check event types, payloads and `frame_id`; for UI, check SK/EN text and keyboard/accessibility interactions.
- If there is no connected device, use supported DEV-mode simulation/manual sample injection when practical. Do not report hardware validation unless actual hardware was used.
- Do not claim a browser check, test, hardware check or deployment was done unless it was actually run. In the final response, briefly list files changed, checks performed and important remaining caveats.
