import { StreamerClient } from '../js/streamer.js';
import { SensorSample } from '../js/data-model.js';
import { GameEventsLogger } from '../js/game-events.js';
import { MovementController } from './movement.js';
import { ForceController } from './force.js';
import { HelicopterAttempt } from './helicopter-attempt.js';
import { parseCalibrationProfile, serializeCalibrationProfile } from './calibration-profile.js';

/** Device input and calibration lifecycle, independent of the SVG scene. */
export class HelicopterInput {
    constructor(flight, hand = 'left') {
        this.flight = flight;
        this.hand = hand;
        this.streamer = new StreamerClient();
        this.events = new GameEventsLogger();
        this.attempt = new HelicopterAttempt(flight, (...args) => this.log(...args));
        this.movement = new MovementController({ commandGain: 2, commandDeadzoneScale: 0.25 });
        this.force = new ForceController({ combinedCapture: true, retainCalibrationOnReconnect: true });
        this.pendingStart = null;
        this.connecting = false;
        this.reason = 'setup';
        this.frames = { left: null, right: null };
        this.lastSeen = { left: -Infinity, right: -Infinity };
        this.lastSourceTime = { left: null, right: null };
        this.ports = { left: null, right: null };
        this.lastLogged = null;
        this.handlers = {
            sample: (raw) => this.sample(raw, performance.now()),
            connect: () => this.log('device_event', 'streamer_connected'),
            disconnect: () => {
                this.log('device_event', 'streamer_disconnected');
                this.loseHand('left');
                this.loseHand('right');
            },
            device_removed: (device) => {
                for (const hand of ['left', 'right']) {
                    if (device.hand === hand || (device.port && this.ports[hand] === device.port)) this.loseHand(hand);
                }
            },
        };
        Object.entries(this.handlers).forEach(([type, handler]) => this.streamer.on(type, handler));
    }

    /** Use only real source frames; UI-only events deliberately have no sensor correlation. */
    log(category, type, data = {}, sensor = false, hand = this.hand) {
        const frameId = sensor ? this.frames[hand] : null;
        const event = this.events.log(category, type, { mode: 'device', context: 'single_attempt', hand, ...data });
        if (event) event.frame_id = Number.isFinite(frameId) ? frameId : null;
        return event;
    }

    async connect() {
        if (this.connecting || this.streamer.connected) return;
        this.connecting = true;
        if (!this.events.active) {
            this.events.start();
            this.events.events.at(-1).frame_id = null;
        }
        this.log('user_input', 'button_click', { button: 'connect' });
        try {
            await this.streamer.connect();
            this.reason = 'setup';
        } catch {
            this.reason = 'connection_error';
            this.log('device_event', 'streamer_error', { reason: 'connection_failed' });
        } finally {
            this.connecting = false;
        }
    }

    get busy() {
        return Boolean(this.movement.capture || this.force.capture);
    }

    fresh(controller, now) {
        return this.streamer.connected && now - controller.lastSeen[this.hand] < this.flight.staleMs;
    }

    ready(now) {
        return this.blocker(now) === null;
    }

    /** Explain why flight cannot start, instead of silently ignoring a start action. */
    blocker(now) {
        if (!this.streamer.connected) return 'connection';
        if (this.busy) return 'capture';
        if (!this.fresh(this.movement, now)) return 'movement_signal';
        if (!this.fresh(this.force, now)) return 'force_signal';
        if (!this.movement.profiles[this.hand].mapping) return 'movement_calibration';
        if (!this.force.profiles[this.hand].mapping) return 'force_calibration';
        return null;
    }

    selectHand(hand) {
        if (this.busy || !['left', 'right'].includes(hand)) return;
        this.stop('hand_changed');
        this.hand = hand;
        this.movement.resetPosition();
        this.lastLogged = null;
        this.log('user_input', 'button_click', { button: 'select_hand' });
    }

    /** Export all complete hands; a profile contains no session neutral or personal data. */
    exportProfile() {
        if (this.busy || this.flight.running) throw new Error('profile_busy');
        const json = serializeCalibrationProfile(this.movement, this.force);
        this.log('user_input', 'button_click', { button: 'save_profile' });
        return json;
    }

    /** Load both calibrations atomically; sensor freshness and session neutral are not restored. */
    loadProfile(json) {
        if (this.busy || this.flight.running) throw new Error('profile_busy');
        const profile = parseCalibrationProfile(json);
        if (!this.events.active) {
            this.events.start();
            this.events.events.at(-1).frame_id = null;
        }
        this.stop('setup');
        for (const [hand, entry] of Object.entries(profile.hands)) {
            this.movement.profiles[hand] = { poses: {}, mapping: entry.movement };
            this.force.profiles[hand] = { steps: {}, mapping: entry.force };
            delete this.force.filtered[hand];
            delete this.force.latest[hand];
            this.force.lastSeen[hand] = -Infinity;
            this.movement.lastSeen[hand] = -Infinity;
            this.lastSeen[hand] = -Infinity;
            this.lastSourceTime[hand] = null;
            for (const mode of ['movement', 'force']) {
                this.log('game_state', 'calibration_complete', { calibration: mode, source: 'json_profile', mapping: structuredClone(entry[mode]) }, false, hand);
            }
        }
        this.movement.commandGain = profile.response.commandGain;
        this.movement.commandDeadzoneScale = profile.response.commandDeadzoneScale;
        if (!profile.hands[this.hand]) this.hand = Object.keys(profile.hands)[0];
        this.movement.error = null;
        this.force.error = null;
        this.force.errorFinger = null;
        this.log('user_input', 'button_click', { button: 'load_profile' });
    }

    /** Explicitly stop before acquiring a new reference; holding a command never recenters it. */
    center(now) {
        if (this.busy || !this.fresh(this.movement, now) || !this.movement.profiles[this.hand].mapping) return false;
        this.stop('stopped');
        this.movement.startNeutral(this.hand, now);
        this.log('game_state', 'calibration_start', { calibration: 'movement', step: 'neutral' }, true);
        this.log('visual_stimulus', 'cue_instruction', { calibration: 'movement', step: 'neutral', duration_ms: 1500 }, true);
        return true;
    }

    /** Capture calibrated directions and the combined three-second squeeze/hold response. */
    calibrate(mode, action, now) {
        if (this.busy || this.flight.running) return;
        const controller = mode === 'force' ? this.force : this.movement;
        this.log('user_input', 'button_click', { button: action, calibration: mode });
        try {
            controller.error = null;
            if (action === 'reset') {
                controller.reset(this.hand);
                this.log('game_state', 'calibration_start', { calibration: mode, reason: 'reset' });
            } else if (action === 'apply') {
                if (!this.fresh(controller, now)) throw new Error('no_data');
                const mapping = controller.apply(this.hand);
                this.log('game_state', 'calibration_complete', { calibration: mode, mapping: structuredClone(mapping) }, true);
            } else {
                if (!this.fresh(controller, now)) throw new Error('no_data');
                controller.start(this.hand, action, now);
                const duration = controller.capture.duration || 3000;
                this.log('game_state', 'calibration_start', { calibration: mode, step: action }, true);
                this.log('visual_stimulus', 'cue_instruction', { calibration: mode, step: action, duration_ms: duration }, true);
            }
        } catch (error) {
            controller.error = error.message;
            this.log('game_state', 'calibration_failed', { calibration: mode, reason: error.message }, true);
        }
    }

    start(now, button = 'start_flight') {
        if (!this.ready(now)) return false;
        this.log('user_input', 'button_click', { button });
        if (!this.movement.profiles[this.hand].mapping.neutral) {
            if (!this.center(now)) return false;
            this.pendingStart = button;
            return true;
        }
        this.beginFlight(now);
        return true;
    }

    /** Activate an explicitly requested attempt only after calibration and neutral are valid. */
    beginFlight(now) {
        this.movement.resetPosition();
        this.attempt.start(now);
        this.flight.start(now);
        this.reason = 'flying';
        this.lastLogged = null;
        this.log('game_state', 'phase_change', { phase: 'flight_check',
            command_gain: this.movement.commandGain, command_deadzone_scale: this.movement.commandDeadzoneScale });
    }

    stop(reason) {
        this.pendingStart = null;
        if (this.movement.capture?.step === 'neutral') this.movement.capture = null;
        const wasRunning = this.flight.running;
        this.attempt.interrupt(reason, performance.now());
        this.flight.stop();
        this.movement.resetPosition();
        this.reason = reason;
        if (wasRunning) this.log('game_state', 'phase_change', { phase: 'stopped', reason });
    }

    /** Temporary restart keeps calibration and retains the previous outcome/interruption record. */
    restart(now) {
        if (!this.ready(now)) return false;
        this.attempt.interrupt('restart', now);
        return this.start(now, 'restart');
    }

    updateAttempt(now) {
        if (!this.flight.running) return;
        const reading = this.force.reading(this.hand, now);
        if (reading.kind !== 'calibrated') {
            this.stop('signal_lost');
            return;
        }
        this.attempt.update(now, reading.value, this.movement.command.x === 0 && this.movement.command.y === 0);
    }

    /** Retain applied calibration, invalidate the session reference and discard partial captures. */
    loseHand(hand) {
        const hadData = Number.isFinite(this.lastSeen[hand]);
        const controllers = { movement: this.movement, force: this.force };
        for (const [mode, controller] of Object.entries(controllers)) {
            const profile = controller.profiles[hand];
            const captured = controller.capture?.hand === hand;
            const hasProfile = Boolean(profile.mapping || Object.keys(profile.poses || profile.steps).length);
            if (captured) controller.capture = null;
            if (hasProfile || captured) {
                if (mode === 'movement') controller.invalidateNeutral(hand);
                else {
                    delete controller.filtered[hand];
                    delete controller.latest[hand];
                }
                if (!profile.mapping) {
                    if (mode === 'movement') controller.profiles[hand] = { poses: {} };
                    else controller.profiles[hand] = { steps: {}, mapping: null };
                }
                if (hand === this.hand) controller.error = 'no_data';
                if (hadData || captured) this.log('game_state', 'calibration_failed', { calibration: mode, reason: 'signal_lost' }, true, hand);
            }
            controller.lastSeen[hand] = -Infinity;
        }
        this.lastSeen[hand] = -Infinity;
        this.lastSourceTime[hand] = null;
        if (hand === this.hand && (hadData || this.flight.running)) this.stop('signal_lost');
    }

    /** Reject malformed and out-of-order samples before passing them to the controllers. */
    sample(raw, now) {
        const code = raw.hand_code ?? raw.type;
        const hand = ['left', 'right'].includes(raw.hand) ? raw.hand : code === 1 ? 'left' : code === 129 ? 'right' : null;
        if (!['left', 'right'].includes(hand)) return;
        if (!raw.imu || !Array.isArray(raw.adc)) {
            this.loseHand(hand);
            return;
        }
        const sourceTime = Number.isFinite(raw.sys_mono) ? raw.sys_mono : null;
        if (sourceTime !== null && this.lastSourceTime[hand] !== null && sourceTime <= this.lastSourceTime[hand]) return;
        if (Number.isFinite(this.lastSeen[hand]) && now - this.lastSeen[hand] >= this.flight.staleMs) this.loseHand(hand);
        this.lastSourceTime[hand] = sourceTime;
        this.frames[hand] = Number.isFinite(raw.frame_id) ? raw.frame_id : null;
        const sample = new SensorSample(raw);
        sample.hand = hand;
        this.ports[hand] = raw.port;
        // SensorSample synthesizes a frame when absent; never report it as a real source frame.
        sample.frameId = this.frames[hand];
        this.movement.sample(sample, this.hand, now);
        this.force.sample(sample, now);
        if (this.movement.lastSeen[hand] !== now || this.force.lastSeen[hand] !== now) {
            this.loseHand(hand);
            return;
        }
        this.lastSeen[hand] = now;
        if (this.movement.profiles[hand].mapping && this.movement.error === 'no_data') this.movement.error = null;
        if (this.force.profiles[hand].mapping && this.force.error === 'no_data') this.force.error = null;
        if (hand === this.hand && this.flight.running) {
            this.flight.input(this.movement.command.x, this.movement.command.y, now);
            if (!this.flight.running) this.stop('signal_lost');
            else this.updateAttempt(now);
        }
    }

    /** Called by a scheduler, never by SVG rendering. Calibration buffers stay bounded. */
    tick(now) {
        for (const hand of ['left', 'right']) {
            if (Number.isFinite(this.lastSeen[hand]) && now - this.lastSeen[hand] >= this.flight.staleMs) this.loseHand(hand);
        }
        for (const [mode, controller] of [['movement', this.movement], ['force', this.force]]) {
            try {
                const result = controller.finish(now);
                if (result) {
                    this.log('game_state', result.step === 'neutral' ? 'calibration_complete' : 'calibration_step',
                        { calibration: mode, ...result }, true, result.hand);
                    if (mode === 'movement' && result.step === 'neutral' && this.pendingStart) {
                        this.pendingStart = null;
                        if (this.ready(now)) this.beginFlight(now);
                    }
                }
            } catch (error) {
                if (mode === 'movement') this.pendingStart = null;
                controller.error = error.message;
                this.log('game_state', 'calibration_failed', { calibration: mode, reason: error.message }, true);
            }
        }
        this.force.lostHands.clear();
        const wasRunning = this.flight.running;
        this.flight.advance(now);
        if (wasRunning && !this.flight.running) this.stop('signal_lost');
        else this.updateAttempt(now);
        this.attempt.advanceVisual(now);
    }

    /** Focus loss cancels captures and stops flight; returning focus never resumes it. */
    loseFocus() {
        this.stop('focus_lost');
        for (const [mode, controller] of [['movement', this.movement], ['force', this.force]]) {
            if (!controller.capture) continue;
            controller.capture = null;
            controller.error = 'no_data';
            this.log('game_state', 'calibration_failed', { calibration: mode, reason: 'focus_lost' });
        }
    }

    dispose() {
        this.stop('closed');
        Object.entries(this.handlers).forEach(([type, handler]) => this.streamer.off(type, handler));
        this.streamer.disconnect();
        if (this.events.active) {
            this.events.stop();
            this.events.events.at(-1).frame_id = null;
        }
    }
}
