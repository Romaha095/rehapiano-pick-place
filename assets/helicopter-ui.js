import { i18n, t } from '../js/translations.js';
import { HelicopterFlight } from './helicopter-flight.js';
import { HelicopterInput } from './helicopter-input.js';
import { HelicopterRenderer } from './helicopter-renderer.js';
import { CARGO_RULES } from './helicopter-attempt.js';

/** Localize the device flight check; connection and flight both require explicit actions. */
async function initializeFlight() {
    const language = new URLSearchParams(window.location.search).get('lang') === 'en' ? 'en' : 'sk';
    await i18n.loadTranslations();
    i18n.setLanguage(language);
    document.documentElement.lang = language;
    document.title = `${t('helicopter.title')} | RehaPiano`;
    document.querySelectorAll('[data-i18n]').forEach((element) => {
        element.textContent = t(element.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-label]').forEach((element) => {
        element.setAttribute('aria-label', t(element.dataset.i18nLabel));
    });
    document.querySelectorAll('[data-i18n-title]').forEach((element) => {
        element.title = t(element.dataset.i18nTitle);
    });

    const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
    const hand = new URLSearchParams(window.location.search).get('hand') === 'right' ? 'right' : 'left';
    const input = new HelicopterInput(flight, hand);
    const renderer = new HelicopterRenderer(document, {
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    const listeners = new AbortController();
    const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: listeners.signal });
    let lastRefresh = -Infinity;
    let lastCue = '';
    let lastForce = null;
    let lastTilt = null;
    let lastPosition = null;
    let preview = false;
    let profileLoading = false;
    let downloadUrl = null;
    const previewState = { x: 0, y: 0 };
    const previewReading = { kind: 'missing', value: null };

    /** Switch views in place, retaining the live connection and per-hand profiles. */
    function showScreen(next) {
        preview = next === 'preview';
        const mapVisible = next !== 'calibration';
        document.getElementById('calibration-screen').hidden = next !== 'calibration';
        document.getElementById('flight-screen').hidden = !mapVisible;
        document.body.classList.toggle('flight-mode', mapVisible);
        document.getElementById('start-flight').hidden = preview;
        document.getElementById('stop-flight').hidden = preview;
        document.getElementById('restart-attempt').hidden = preview;
        document.querySelectorAll('[data-center]').forEach((element) => { element.hidden = preview; });
        input.log('visual_stimulus', 'screen_transition', { screen: next });
        document.getElementById(mapVisible ? 'flight-screen' : 'calibration-screen').focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: 'instant' });
    }

    /** Update accessible controls and guidance at 10 Hz, separately from rendering. */
    function refresh(now) {
        const busy = input.busy;
        const locked = busy || flight.running || profileLoading;
        document.getElementById('load-profile').disabled = locked;
        document.getElementById('save-profile').disabled = locked ||
            !input.movement.profiles[input.hand].mapping || !input.force.profiles[input.hand].mapping;
        document.querySelectorAll('[data-center]').forEach((element) => {
            element.disabled = busy || profileLoading || !input.fresh(input.movement, now) || !input.movement.profiles[input.hand].mapping;
        });
        document.getElementById('preview-map').disabled = locked;
        document.getElementById('connect-device').disabled = input.connecting || input.streamer.connected;
        document.querySelectorAll('[data-hand]').forEach((element) => {
            element.disabled = locked;
            element.setAttribute('aria-pressed', String(element.dataset.hand === input.hand));
        });
        document.getElementById('device-status').textContent = t(input.connecting ? 'game.connecting' :
            input.streamer.connected ? 'health.streamer_ok' : 'health.streamer_fail');

        for (const mode of ['movement', 'force']) {
            const controller = input[mode];
            const profile = controller.profiles[input.hand];
            const stages = mode === 'force' ? profile.steps : profile.poses;
            const available = input.fresh(controller, now);
            const required = mode === 'force' ? ['rest', 'squeeze', 'hold'] : ['rest', 'up', 'down', 'left', 'right'];
            document.querySelectorAll(`[data-mode="${mode}"]`).forEach((element) => {
                const action = element.dataset.action;
                element.disabled = locked || (action !== 'reset' && !available) ||
                    (action === 'apply' && !required.every((step) => stages[step])) ||
                    (!['rest', 'reset', 'apply'].includes(action) && !stages.rest);
                element.classList.toggle('completed', Boolean(stages[action]));
            });
            let message;
            if (controller.error) {
                const prefix = mode === 'force' && ['hold_range', 'unstable', 'missing_steps'].includes(controller.error)
                    ? 'flight.force_error' : `${mode}.error`;
                message = t(`${prefix}.${controller.error}`, { finger: controller.errorFinger ? t(`finger.${controller.errorFinger}`) : '' });
            } else if (controller.capture) {
                const capture = controller.capture;
                const seconds = Math.max(1, Math.ceil(((capture.duration || 3000) - now + capture.started) / 1000));
                const key = mode === 'movement' ? `flight.instruction.${capture.step}` :
                    capture.step === 'squeeze' ? 'flight.force_squeeze' : 'force.instruction.rest';
                message = t(key, { seconds });
            } else if (!available) message = t(mode === 'movement' ? 'movement.no_sensor' : 'force.error.no_data');
            else if (profile.mapping) message = t(mode === 'movement'
                ? (profile.mapping.neutral ? 'flight.applied' : 'profile.start_ready') : 'force.applied');
            else message = t(mode === 'force' ? 'flight.force_ready' : 'movement.ready', {
                steps: Object.keys(stages).filter((step) => mode !== 'force' || step !== 'hold').map((step) => t(`movement.step.${step}`)).join(', ') || '—',
            });
            document.getElementById(mode === 'movement' ? 'movement-status' : 'force-calibration-status').textContent = message;
        }
        const ready = input.ready(now);
        const blocker = input.blocker(now);
        document.getElementById('continue-flight').disabled = !ready || profileLoading || document.hidden;
        document.getElementById('calibration-status').textContent = t(input.movement.capture?.step === 'neutral' ? 'profile.centering' :
            ready ? (input.movement.profiles[input.hand].mapping.neutral ? 'flight.continue_ready' : 'profile.start_ready') : `flight.blocker.${blocker}`);
        const attempt = input.attempt;
        document.getElementById('start-flight').disabled = !ready || profileLoading || flight.running || document.hidden || attempt.phase === 'result';
        document.getElementById('restart-attempt').disabled = !ready || profileLoading || document.hidden;
        document.getElementById('stop-flight').disabled = !flight.running && input.movement.capture?.step !== 'neutral';
        let cueKey = 'flight.state.stopped';
        if (preview) cueKey = 'flight.preview';
        else if (input.movement.capture?.step === 'neutral') cueKey = 'profile.centering';
        else if (input.movement.error && !input.movement.profiles[input.hand].mapping?.neutral) cueKey = `movement.error.${input.movement.error}`;
        else if (attempt.result?.status === 'success' || attempt.result?.status === 'failure') cueKey = `cargo.result.${attempt.result.reason}`;
        else if (blocker) cueKey = `flight.blocker.${blocker}`;
        else if (attempt.result?.status === 'invalid') cueKey = 'cargo.result.invalid';
        else if (attempt.active) {
            cueKey = attempt.phase === 'pickup' ? 'cargo.pickup' : attempt.windowStartedAt === null ? 'cargo.carry' :
                !attempt.inside() ? 'cargo.return_zone' : attempt.windowComplete ? 'cargo.release' :
                attempt.neutral ? 'cargo.stabilize' : 'cargo.neutral';
        }
        const cue = t(cueKey);
        document.getElementById('flight-status').textContent = cue;
        if (input.events.active && cue !== lastCue) {
            input.log('visual_stimulus', 'cue_instruction', { instruction: cueKey });
            lastCue = cue;
        }
        const command = input.movement.command;
        const directions = [];
        if (command.x !== 0) directions.push(t(command.x > 0 ? 'movement.step.right' : 'movement.step.left'));
        if (command.y !== 0) directions.push(t(command.y > 0 ? 'movement.step.down' : 'movement.step.up'));
        document.getElementById('flight-direction').textContent = flight.running
            ? t('flight.direction', { direction: directions.join(' + ') || t('flight.neutral') }) : '';
        const reading = input.force.reading(input.hand, now);
        if (reading.kind === 'calibrated' && (lastForce === null || Math.abs(reading.value - lastForce) >= 5)) {
            input.log('user_input', 'finger_force_change', { force_percent: reading.value, source: 'aggregate_grip' }, true);
            lastForce = reading.value;
        } else if (reading.kind !== 'calibrated') lastForce = null;
        if (flight.running) {
            const command = input.movement.command;
            const neutral = command.x === 0 && command.y === 0;
            if (!lastTilt || neutral !== lastTilt.neutral || Math.hypot(command.x - lastTilt.x, command.y - lastTilt.y) >= 0.05) {
                input.log('user_input', neutral ? 'hand_stable' : 'hand_tilt', { x: command.x, y: command.y, neutral }, true);
                lastTilt = { x: command.x, y: command.y, neutral };
            }
            if (!lastPosition || Math.hypot(flight.x - lastPosition.x, flight.y - lastPosition.y) >= 5) {
                input.log('visual_stimulus', 'target_moved', { target: 'helicopter', x: flight.x, y: flight.y }, true);
                lastPosition = { x: flight.x, y: flight.y };
            }
        } else lastTilt = null;
    }

    listen(document.getElementById('connect-device'), 'click', () => input.connect());
    listen(document.getElementById('save-profile'), 'click', () => {
        const status = document.getElementById('profile-status');
        try {
            const json = input.exportProfile();
            if (downloadUrl) URL.revokeObjectURL(downloadUrl);
            downloadUrl = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            const link = document.getElementById('profile-download');
            link.href = downloadUrl;
            link.click();
            status.textContent = t('profile.saved');
        } catch {
            status.textContent = t('profile.save_error');
        }
    });
    listen(document.getElementById('load-profile'), 'change', async () => {
        const element = document.getElementById('load-profile');
        const file = element.files?.[0];
        if (!file) return;
        profileLoading = true;
        refresh(performance.now());
        try {
            if (file.size > 65536) throw new Error('invalid_profile');
            const json = await file.text();
            input.loadProfile(json);
            document.getElementById('profile-status').textContent = t('profile.loaded');
        } catch {
            document.getElementById('profile-status').textContent = t('profile.load_error');
            input.log('game_state', 'calibration_failed', { calibration: 'profile', reason: 'invalid_profile' });
        } finally {
            element.value = '';
            profileLoading = false;
            refresh(performance.now());
        }
    });
    document.querySelectorAll('[data-center]').forEach((element) => listen(element, 'click', () => {
        input.log('user_input', 'button_click', { button: 'center_neutral' });
        input.center(performance.now());
        refresh(performance.now());
    }));
    listen(document.getElementById('preview-map'), 'click', () => {
        if (input.busy || flight.running) return;
        showScreen('preview');
        refresh(performance.now());
    });
    document.querySelectorAll('[data-hand]').forEach((element) => listen(element, 'click', () => {
        input.selectHand(element.dataset.hand);
        lastForce = null;
        refresh(performance.now());
    }));
    document.querySelectorAll('[data-mode]').forEach((element) => listen(element, 'click', () => {
        input.calibrate(element.dataset.mode, element.dataset.action, performance.now());
        refresh(performance.now());
    }));
    listen(document.getElementById('continue-flight'), 'click', () => {
        if (input.start(performance.now())) showScreen('flight');
        refresh(performance.now());
    });
    listen(document.getElementById('back-calibration'), 'click', () => {
        input.stop('setup');
        showScreen('calibration');
        refresh(performance.now());
    });
    listen(document.getElementById('start-flight'), 'click', () => {
        if (preview) return;
        input.start(performance.now());
        refresh(performance.now());
    });
    listen(document.getElementById('restart-attempt'), 'click', () => {
        if (preview) return;
        input.restart(performance.now());
        refresh(performance.now());
    });
    listen(document.getElementById('stop-flight'), 'click', () => {
        input.log('user_input', 'button_click', { button: 'stop_flight' });
        input.stop('stopped');
        refresh(performance.now());
    });
    listen(window, 'blur', () => input.loseFocus());
    listen(document, 'visibilitychange', () => {
        if (document.hidden) input.loseFocus();
    });
    const timer = setInterval(() => {
        const now = performance.now();
        input.tick(now);
        if (now - lastRefresh >= 100) {
            refresh(now);
            lastRefresh = now;
        }
    }, 20);
    let animationFrame;
    function render() {
        const reading = input.force.reading(input.hand, performance.now());
        renderer.render(preview ? previewState : flight, preview ? previewReading : reading,
            t(preview ? 'flight.preview' : ['raw', 'preview'].includes(reading.kind) ? 'flight.force_pending' : `force.display.${reading.kind}`),
            performance.now(), preview ? null : input.attempt);
        const band = preview || reading.kind !== 'calibrated' ? 'missing' : reading.value < CARGO_RULES.forceMin ? 'low' : reading.value > CARGO_RULES.forceMax ? 'high' : 'in';
        const forceGuidance = document.getElementById('force-guidance');
        forceGuidance.textContent = t(`cargo.force.${band}`);
        forceGuidance.setAttribute('data-band', band);
        animationFrame = requestAnimationFrame(render);
    }
    render();
    refresh(performance.now());
    listen(window, 'pagehide', () => {
        if (downloadUrl) URL.revokeObjectURL(downloadUrl);
        clearInterval(timer);
        cancelAnimationFrame(animationFrame);
        input.dispose();
        listeners.abort();
    });

    const button = document.getElementById('motion-toggle');
    const icon = document.getElementById('motion-icon');
    let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderMotion = () => {
        document.body.classList.toggle('motion-paused', paused);
        document.body.classList.toggle('motion-enabled', !paused);
        button.setAttribute('aria-pressed', String(paused));
        const label = t(paused ? 'helicopter.resume_motion' : 'helicopter.pause_motion');
        button.setAttribute('aria-label', label);
        button.title = label;
        icon.setAttribute('d', paused ? 'M7 4l8 6-8 6Z' : 'M7 5v10M13 5v10');
    };
    renderMotion();
    button.disabled = false;
    listen(button, 'click', () => {
        paused = !paused;
        renderMotion();
    });
    if (new URLSearchParams(window.location.search).get('preview') === 'true') {
        showScreen('preview');
        refresh(performance.now());
    }
    document.querySelector('main').setAttribute('aria-busy', 'false');
}

initializeFlight().catch((error) => {
    console.error('Unable to initialize scene preview:', error);
    const status = document.querySelector('.preview-status');
    status.setAttribute('role', 'alert');
    status.textContent = t('helicopter.load_error');
    document.querySelector('main').setAttribute('aria-busy', 'false');
});
