import { ROUTE_RULES } from './route-quality.js';
import { PASSAGE_RULES } from './obstacle-passages.js';
import { StreamerClient } from '../js/streamer.js';
import { SensorSample } from '../js/data-model.js';
import { GameEventsLogger } from '../js/game-events.js';
import { MovementController } from './movement.js';
import { ForceController } from './force.js';
import { HelicopterAttempt, CARGO_RULES } from './helicopter-attempt.js';
import { parseCalibrationProfile, serializeCalibrationProfile } from './calibration-profile.js';
import { HelicopterSession } from './helicopter-session.js';
import { EvolutionStrategy } from './evolution-strategy.js';
import { CARGO_PHYSICS_RULES } from './cargo-physics.js';
import { COLLISION_RULES } from './building-collisions.js';
import { buildCourse, EASY_COURSE } from './course-geometry.js';
import { mutateCourse } from './course-mutations.js';

const DEVICE_FLIGHT_HORIZONTAL_RANGE_SCALE = 1.15;
const DEVICE_FLIGHT_VERTICAL_MAX_SPEED = 240;
export const DEVICE_FLIGHT_SPEEDS = Object.freeze({
    maxSpeed: DEVICE_FLIGHT_VERTICAL_MAX_SPEED * DEVICE_FLIGHT_HORIZONTAL_RANGE_SCALE,
    verticalMaxSpeed: DEVICE_FLIGHT_VERTICAL_MAX_SPEED,
});

/** Device input and calibration lifecycle, independent of the SVG scene. */
export class HelicopterInput {
    constructor(flight, hand = 'left', adaptationOptions = {}, course = EASY_COURSE) {
        this.adaptationOptions = structuredClone(adaptationOptions);
        // Placeholder until explicit session start; no random seed is consumed during setup.
        this.adaptation = new EvolutionStrategy({ ...adaptationOptions, seed: adaptationOptions.seed ?? 0 });
        this.routeCompletion = null;
        this.runtimeRules = { ...CARGO_RULES };
        this.flight = flight;
        this.hand = hand;
        this.course = course;
        this.courseMutationRequest = null;
        this.courseMutationParent = null;
        this.streamer = new StreamerClient();
        this.events = new GameEventsLogger();
        this.session = new HelicopterSession((type, data, frameId) => this.log('game_state', type, data, Number.isFinite(frameId)));
        this.attempt = new HelicopterAttempt(flight, (category, type, data, sensor) => {
            this.log(category, type, data, sensor);
            if (category === 'game_state' && type === 'round_end') {
                if (this.session.recordAttempt(data, this.attempt.lastNow, sensor ? this.frames[this.hand] : null)) {
                    this.completeSeries();
                }
            }
        }, { course });
        this.baseZone = { ...this.attempt.zone };
        this.baseBounds = { ...flight.bounds };
        this.movement = new MovementController({ commandGain: 2, commandDeadzoneScale: 0.25,
            commandHorizontalRangeScale: DEVICE_FLIGHT_HORIZONTAL_RANGE_SCALE });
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
    log(category, type, data = {}, sensor = false, hand = this.hand, frameId = sensor ? this.frames[hand] : null) {
        const event = this.events.log(category, type, { mode: 'device', context: 'session', hand,
            session_id: this.session.current?.session_id ?? null, series_id: this.session.series?.series_id ?? null, ...data });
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

    get difficultyLocked() {
        return Boolean(this.adaptation.pending || this.routeCompletion);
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
        if (this.session.configurationLocked) {
            if (!this.configurationMatches()) return 'series_configuration';
        }
        return null;
    }

    selectHand(hand) {
        if (this.busy || this.session.active || !['left', 'right'].includes(hand)) return;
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
        if (this.busy || this.flight.running || this.session.configurationLocked || this.difficultyLocked) throw new Error('profile_busy');
        const profile = parseCalibrationProfile(json);
        if (this.session.active && !profile.hands[this.hand]) throw new Error('profile_busy');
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

    /** Capture neutral; an explicit in-flight request restarts the same slot after successful capture. */
    center(now) {
        if (this.busy || !this.fresh(this.movement, now) || !this.movement.profiles[this.hand].mapping) return false;
        const restartAfterCapture = this.flight.running;
        this.stop('recenter', now);
        this.movement.startNeutral(this.hand, now);
        this.pendingStart = restartAfterCapture ? 'recenter_flight' : null;
        this.reason = 'centering';
        this.log('game_state', 'calibration_start', { calibration: 'movement', step: 'neutral' }, true);
        this.log('visual_stimulus', 'cue_instruction', { calibration: 'movement', step: 'neutral', duration_ms: 1500 }, true);
        return true;
    }

    /** Capture calibrated directions and the combined three-second squeeze/hold response. */
    calibrate(mode, action, now) {
        if (this.busy || this.flight.running || this.session.configurationLocked || this.difficultyLocked) return;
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
        if (!this.ready(now) || this.flight.running || this.session.current?.status === 'ended') return false;
        if (!this.session.current && !this.beginSession(now)) return false;
        if (!this.session.canStartAttempt) return false;
        this.log('user_input', 'button_click', { button });
        if (!this.movement.profiles[this.hand].mapping.neutral) {
            if (!this.center(now)) return false;
            this.pendingStart = button;
            return true;
        }
        return this.beginFlight(now);
    }

    /** Activate an explicitly requested attempt only after calibration and neutral are valid. */
    beginFlight(now) {
        const context = this.session.beginAttempt(now, this.attempt.id + 1, this.sessionConfiguration(), this.frames[this.hand]);
        if (!context) return false;
        this.movement.resetPosition();
        this.attempt.start(now, context, this.course);
        this.flight.start(now);
        this.reason = 'flying';
        this.lastLogged = null;
        this.log('game_state', 'phase_change', { phase: 'flight_check',
            command_gain: this.movement.commandGain, command_deadzone_scale: this.movement.commandDeadzoneScale,
            command_horizontal_range_scale: this.movement.commandHorizontalRangeScale,
            delivery_neutral_degrees: CARGO_RULES.deliveryNeutralRadians * 180 / Math.PI });
        return true;
    }

    stop(reason, now = performance.now()) {
        this.pendingStart = null;
        if (this.movement.capture?.step === 'neutral') this.movement.capture = null;
        const wasRunning = this.flight.running;
        this.attempt.interrupt(reason, now);
        this.flight.stop();
        this.movement.resetPosition();
        this.reason = reason;
        if (wasRunning) this.log('game_state', 'phase_change', { phase: 'stopped', reason });
    }

    /** Continue after a result: valid outcomes advance, excluded outcomes retry the same setup. */
    restart(now) {
        if (this.attempt.active || !this.attempt.result) return false;
        return this.start(now, 'continue_attempt');
    }

    /** Snapshot actual game settings and selected-hand calibration, excluding absolute session neutral. */
    sessionConfiguration() {
        const calibration = JSON.parse(serializeCalibrationProfile(this.movement, this.force));
        return { mode: 'device', hand: this.hand, rules: { ...this.runtimeRules }, physics: { ...CARGO_PHYSICS_RULES },
            route_scoring: structuredClone(ROUTE_RULES), passage_rules: { ...PASSAGE_RULES }, course_config: this.course.config,
            obstacles: this.course.obstacles, collision_rules: structuredClone(COLLISION_RULES), timeout_ms: this.attempt.timeoutMs,
            zone: { ...this.baseZone }, flight: { max_speed: this.flight.maxSpeed,
                vertical_max_speed: this.flight.verticalMaxSpeed, stale_ms: this.flight.staleMs,
                bounds: { ...this.baseBounds }, command_gain: this.movement.commandGain,
                command_deadzone_scale: this.movement.commandDeadzoneScale,
                command_horizontal_range_scale: this.movement.commandHorizontalRangeScale }, calibration: calibration.hands[this.hand] };
    }

    /** A recovery-neutral capture may change its reference, but never the frozen calibrated mapping. */
    configurationMatches() {
        try { return this.session.matches(this.sessionConfiguration()); }
        catch { return false; }
    }

    /** Process completed real series only; the next setup is applied at an explicit series start. */
    completeSeries() {
        const series = this.session.series;
        if (this.courseMutationRequest || series?.status !== 'complete') return;
        if (this.adaptation.usesRoute) this.routeCompletion = series;
        else this.recordAdaptation(series);
    }

    /** Drain once from the scheduler or a continuation action, outside the sensor callback. */
    processRouteCompletion() {
        if (!this.routeCompletion) return;
        const series = this.routeCompletion;
        this.routeCompletion = null;
        this.recordAdaptation(series);
    }

    recordAdaptation(series) {
        const outcome = this.adaptation.complete(series);
        if (!outcome) return;
        this.nextConfiguration = outcome.configuration;
        const records = [outcome.record, ...(outcome.next_record ? [outcome.next_record] : [])];
        this.session.updateCurrent({ adaptation_history: [...this.session.current.adaptation_history, ...records] });
        for (const record of records) {
            this.log('game_state', 'difficulty_changed', { ...record, effective: 'next_series' }, false,
                series.configuration.hand, series.valid_attempts.at(-1).frame_id);
        }
    }

    /** Apply the next difficulty settings and the shared geometry before flight or rendering resumes. */
    applyDifficulty(configuration, course = this.courseForDifficulty(configuration)) {
        this.runtimeRules.forceMin = configuration.rules.forceMin;
        this.runtimeRules.forceMax = configuration.rules.forceMax;
        this.baseZone = { ...configuration.zone };
        this.course = course;
        this.attempt.course = course;
        this.attempt.physics.landingSurfaces = course.landingSurfaces;
        this.attempt.physics.scene = course.scene;
    }

    courseForDifficulty(configuration) {
        return !configuration.course_config || JSON.stringify(configuration.course_config) === JSON.stringify(this.course.config)
            ? this.course : buildCourse(configuration.course_config.genotype);
    }

    /** Select one geometry-only comparison before starting a development session. */
    requestCourseMutation(gene, direction) {
        if (this.session.active) return false;
        this.courseMutationRequest = Object.freeze({ gene, direction });
        return true;
    }

    /** Validate the explicit request outside the sensor callback against the completed parent setup. */
    prepareCourseMutation(configuration) {
        const parent = this.session.series;
        if (!this.courseMutationRequest || parent?.series_id !== 1) return null;
        const { gene, direction } = this.courseMutationRequest;
        if (JSON.stringify(configuration) !== JSON.stringify(parent.configuration)) {
            return { ok: false, mutation: { gene, direction, from: null, to: null },
                reason: 'parent_configuration_changed', feasibility: null };
        }
        return mutateCourse(this.course, gene, direction, {
            zones: parent.position_sequence.zones,
            flight: { maxSpeed: this.flight.maxSpeed, verticalMaxSpeed: this.flight.verticalMaxSpeed,
                staleMs: this.flight.staleMs, bounds: this.baseBounds },
            timeoutMs: configuration.timeout_ms, rules: configuration.rules,
        });
    }

    /** Prepare the exact next-series geometry without changing active physics. */
    nextSeriesPlan() {
        const parent = this.session.series;
        if (parent?.status !== 'complete') return null;
        const configuration = this.sessionConfiguration();
        const proposal = this.prepareCourseMutation(configuration);
        if (proposal?.ok) {
            configuration.course_config = proposal.course.config;
            configuration.obstacles = proposal.course.obstacles;
        } else if (this.nextConfiguration) {
            configuration.rules.forceMin = this.nextConfiguration.rules.forceMin;
            configuration.rules.forceMax = this.nextConfiguration.rules.forceMax;
            configuration.zone = { ...this.nextConfiguration.zone };
            configuration.course_config = this.nextConfiguration.course_config;
            configuration.obstacles = this.nextConfiguration.obstacles;
        }
        const previousCourse = this.course;
        const course = proposal?.ok ? proposal.course : this.courseForDifficulty(configuration);
        return { configuration, proposal, course, previousCourse };
    }

    /** Explicitly begin the next series with the proposal, retained setup or rollback. */
    nextSeries(now) {
        const parent = this.session.series;
        if (!this.ready(now) || parent?.status !== 'complete' || !Number.isFinite(now) || now < parent.ended_at_ms) return false;
        this.processRouteCompletion();
        const { configuration, proposal, course, previousCourse } = this.nextSeriesPlan();
        if (!this.session.nextSeries(now, configuration)) return false;
        this.applyDifficulty(configuration, course);
        if (proposal) {
            if (proposal.ok) this.courseMutationParent = previousCourse;
            const record = { ...proposal.mutation, decision: proposal.ok ? 'applied' : 'rejected',
                reason: proposal.ok ? 'validated' : proposal.reason, feasibility: proposal.feasibility,
                parent_series_id: parent.series_id, candidate_series_id: proposal.ok ? this.session.series.series_id : null,
                decided_at_ms: now };
            this.session.updateCurrent({ course_mutation: record });
            this.log('game_state', 'difficulty_changed', { ...record, component: 'course_geometry', effective: 'next_series' });
        }
        this.nextConfiguration = null;
        return this.start(now, 'next_series');
    }

    /** Seed once at session creation; retain the seed even before a first adaptation decision. */
    beginSession(now) {
        const adaptation = new EvolutionStrategy(this.adaptationOptions);
        if (!this.session.start(now, this.sessionConfiguration())) return false;
        this.adaptation = adaptation;
        this.routeCompletion = null;
        this.nextConfiguration = null;
        this.session.updateCurrent({ adaptation_seed: adaptation.initialSeed });
        this.log('game_state', 'phase_change', { phase: 'adaptation_initialized', seed: adaptation.initialSeed });
        return true;
    }

    /** Begin a fresh session while retaining older immutable histories. */
    newSession(now) {
        if (this.session.active || !this.ready(now)) return false;
        if (!this.beginSession(now)) return false;
        return this.start(now, 'new_session');
    }

    /** End explicitly and remove unfinished play from both session and attempt histories. */
    endSession(now, reason = 'user_end') {
        if (!Number.isFinite(now)) return false;
        this.stop('session_ended', now);
        this.processRouteCompletion();
        const cancelled = this.adaptation.cancel(now);
        if (cancelled && this.session.active) {
            this.session.updateCurrent({ adaptation_history: [...this.session.current.adaptation_history, cancelled.record] });
            this.log('game_state', 'difficulty_changed', cancelled.record);
        }
        const configuration = cancelled?.configuration || this.nextConfiguration;
        if (configuration) this.applyDifficulty(configuration);
        this.nextConfiguration = null;
        if (this.courseMutationParent && this.session.series?.series_id === 2 && this.session.series.status !== 'complete') {
            this.course = this.courseMutationParent;
            this.attempt.course = this.course;
            this.attempt.physics.landingSurfaces = this.course.landingSurfaces;
            this.attempt.physics.scene = this.course.scene;
            const record = { ...this.session.current.course_mutation, decision: 'cancelled',
                reason: 'unfinished_candidate', decided_at_ms: now };
            this.session.updateCurrent({ course_mutation: record });
            this.log('game_state', 'difficulty_changed', { ...record, component: 'course_geometry', effective: 'session_end' });
        }
        this.courseMutationParent = null;
        const ended = this.session.end(now, reason);
        if (ended) {
            const retained = new Set(this.session.sessions.flatMap((s) => s.attempts.map((a) => a.attempt_id)));
            this.attempt.records = this.attempt.records.filter((a) => retained.has(a.attempt_id));
            if (this.attempt.result && !retained.has(this.attempt.result.attempt_id)) {
                this.attempt.result = null;
                this.attempt.context = {};
                this.attempt.phase = 'idle';
                this.attempt.physics.reset();
            }
        }
        return ended;
    }

    /** Calibrated two-axis pose and active tolerances shared by W and its visual indicator. */
    getNeutralState() {
        const mapping = this.movement.profiles[this.hand].mapping;
        const tilt = this.movement.tilt;
        if (!mapping?.neutral || !tilt || ![tilt.x, tilt.y].every(Number.isFinite)) return null;
        const inZone = this.attempt.active && this.attempt.phase !== 'pickup' && this.attempt.inside();
        const toleranceX = Math.max(mapping.deadzoneX * this.movement.commandDeadzoneScale,
            inZone ? CARGO_RULES.deliveryNeutralRadians : 0);
        const toleranceY = Math.max(mapping.deadzoneY * this.movement.commandDeadzoneScale,
            inZone ? CARGO_RULES.deliveryNeutralRadians : 0);
        return { x: tilt.x, y: tilt.y, toleranceX, toleranceY, inZone,
            neutral: Math.abs(tilt.x) <= toleranceX && Math.abs(tilt.y) <= toleranceY };
    }

    updateAttempt(now) {
        if (!this.flight.running) return;
        const reading = this.force.reading(this.hand, now);
        if (reading.kind !== 'calibrated') {
            this.stop('signal_lost');
            return;
        }
        const state = this.getNeutralState();
        if (!state) return; // Await a measured pose after start/reset, never synthesize a neutral pose.
        const mapping = this.movement.profiles[this.hand].mapping;
        const flightNeutral = this.movement.command.x === 0 && this.movement.command.y === 0;
        const zoneNeutral = Math.abs(state.x) <= Math.max(mapping.deadzoneX * this.movement.commandDeadzoneScale, CARGO_RULES.deliveryNeutralRadians) &&
            Math.abs(state.y) <= Math.max(mapping.deadzoneY * this.movement.commandDeadzoneScale, CARGO_RULES.deliveryNeutralRadians);
        // Select the tolerance after physics has placed the cargo, including entry/exit at this instant.
        this.attempt.update(now, reading.value, flightNeutral, zoneNeutral);
        if (this.flight.running) {
            const current = this.getNeutralState();
            const command = this.movement.command;
            this.flight.setCommand(current.inZone && Math.abs(current.x) <= current.toleranceX ? 0 : command.x,
                current.inZone && Math.abs(current.y) <= current.toleranceY ? 0 : command.y);
        }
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
                    } else if (mode === 'movement' && result.step === 'neutral') {
                        this.reason = 'neutral_ready';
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
        this.processRouteCompletion();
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
        this.endSession(performance.now(), 'page_closed');
        this.stop('closed');
        Object.entries(this.handlers).forEach(([type, handler]) => this.streamer.off(type, handler));
        this.streamer.disconnect();
        if (this.events.active) {
            this.events.stop();
            this.events.events.at(-1).frame_id = null;
        }
    }
}
