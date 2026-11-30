import { ROUTE_RULES } from './route-quality.js';
import { PASSAGE_RULES } from './obstacle-passages.js';
import { HelicopterFlight } from './helicopter-flight.js';
import { CARGO_RULES, HelicopterAttempt } from './helicopter-attempt.js';
import { CARGO_PHYSICS_RULES } from './cargo-physics.js';
import { GameEventsLogger } from '../js/game-events.js';
import { COLLISION_RULES } from './building-collisions.js';
import { buildCourse, EASY_COURSE } from './course-geometry.js';
import { mutateCourse } from './course-mutations.js';
import { courseValidationContext } from './route-adaptation.js';
import { COMBINED_ADAPTATION_OPTIONS } from './adaptation-settings.js';
import { EvolutionStrategy } from './evolution-strategy.js';
import { HelicopterSession } from './helicopter-session.js';

const movementKeys = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const gripKeys = { KeyQ: -5, KeyE: 5 };
const initialGrip = 50;

/** Keyboard input with its own series, difficulty and synthetic grip. */
export class KeyboardSimulation {
    constructor(course = EASY_COURSE, adaptationOptions = COMBINED_ADAPTATION_OPTIONS, courseMutationRequest = null) {
        this.flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500, scene: course.scene });
        this.baseBounds = { ...this.flight.bounds };
        this.keys = new Set();
        this.grip = initialGrip;
        this.course = course;
        this.zone = course.defaultZone;
        this.rules = { ...CARGO_RULES };
        this.courseMutationRequest = courseMutationRequest;
        this.courseMutationParent = null;
        this.adaptationOptions = { ...adaptationOptions, inputMode: 'simulation',
            settings: adaptationOptions.settings ? { ...adaptationOptions.settings, mode: 'simulation' } : null };
        this.adaptation = null;
        this.completedMeasurement = null;
        this.nextConfiguration = null;
        this.events = new GameEventsLogger();
        this.session = new HelicopterSession((type, data) => this.log('game_state', type, data));
        this.attempt = new HelicopterAttempt(this.flight, (category, type, data) => {
            this.log(category, type, data);
            if (category !== 'game_state' || type !== 'round_end') return;
            this.keys.clear();
            if (this.session.recordAttempt(data, this.attempt.lastNow) && this.session.series.status === 'complete' && !this.courseMutationRequest) {
                this.completedMeasurement = this.session.series;
            }
        }, { course });
        this.lastCue = null;
    }

    get force() {
        return this.keys.has('Space') ? this.grip : 0;
    }

    get command() {
        const x = Number(this.keys.has('KeyD') || this.keys.has('ArrowRight')) -
            Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft'));
        const y = Number(this.keys.has('KeyS') || this.keys.has('ArrowDown')) -
            Number(this.keys.has('KeyW') || this.keys.has('ArrowUp'));
        return { x, y };
    }

    /** Keep simulation logs explicitly separate and never invent source frame IDs. */
    log(category, type, data = {}) {
        const event = this.events.log(category, type, { session_id: this.session.current?.session_id ?? null,
            series_id: this.session.series?.series_id ?? null, ...data, mode: 'simulation', source: 'keyboard', hand: null });
        if (event) event.frame_id = null;
    }

    /** Freeze the same settings used in validation and in all three keyboard attempt slots. */
    configuration() {
        return { mode: 'simulation', hand: null, controls: 'wasd-arrows-space-q-e', force_unit: 'arbitrary_unit',
            released_force: 0, held_force: initialGrip, max_speed: this.flight.maxSpeed,
            rules: { ...this.rules }, physics: { ...CARGO_PHYSICS_RULES }, route_scoring: structuredClone(ROUTE_RULES),
            passage_rules: { ...PASSAGE_RULES }, course_config: this.course.config, obstacles: this.course.obstacles,
            collision_rules: structuredClone(COLLISION_RULES), timeout_ms: this.attempt.timeoutMs, zone: { ...this.zone },
            flight: { max_speed: this.flight.maxSpeed, vertical_max_speed: this.flight.verticalMaxSpeed,
                stale_ms: this.flight.staleMs, bounds: { ...this.baseBounds } } };
    }

    /** Begin or continue a series from A, allocating a slot only after an explicit action. */
    start(now) {
        if (this.flight.running || !Number.isFinite(now)) return false;
        const configuration = this.configuration();
        if (!this.session.active) {
            this.adaptation = new EvolutionStrategy(this.adaptationOptions);
            this.events.start();
            this.markLoggerBoundary();
            if (!this.session.start(now, configuration)) return false;
            this.session.updateCurrent({ adaptation_seed: this.adaptation.initialSeed });
            this.log('game_state', 'phase_change', { phase: 'adaptation_initialized', seed: this.adaptation.initialSeed });
        }
        const context = this.session.beginAttempt(now, this.attempt.id + 1, configuration);
        if (!context) return false;
        this.keys.clear();
        this.grip = initialGrip;
        this.lastCue = null;
        this.attempt.start(now, { ...context, hand: null }, this.course);
        this.flight.start(now);
        this.tick(now);
        return true;
    }

    /** Explicit restart during flight interrupts the old try and reuses its slot. */
    restart(now) {
        if (this.flight.running) this.stop('restart', now);
        return this.start(now);
    }

    /** Integrate the old command before a key transition; ignore text fields and native controls. */
    key(event, pressed, now) {
        if (!Object.hasOwn(movementKeys, event.code) && !Object.hasOwn(gripKeys, event.code) && event.code !== 'Space') return false;
        if (pressed && (event.ctrlKey || event.altKey || event.metaKey || event.target?.isContentEditable ||
            ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'SUMMARY'].includes(event.target?.tagName))) return false;
        if (!this.flight.running) return false;
        if (pressed === this.keys.has(event.code)) return true;
        this.tick(now);
        if (!this.flight.running) return false;
        if (pressed) {
            this.keys.add(event.code);
            if (Object.hasOwn(gripKeys, event.code)) this.grip = Math.max(15, Math.min(100, this.grip + gripKeys[event.code]));
        } else this.keys.delete(event.code);
        const command = this.command;
        this.flight.setCommand(command.x, command.y);
        this.attempt.update(now, this.force, command.x === 0 && command.y === 0);
        this.log('user_input', 'button_click', { button: event.code, pressed });
        return true;
    }

    /** Advance gameplay on the scheduler, independently of rendering and key-repeat cadence. */
    tick(now) {
        if (this.flight.running) {
            const command = this.command;
            this.flight.input(command.x, command.y, now);
            if (this.flight.running) this.attempt.update(now, this.force, command.x === 0 && command.y === 0);
            else this.stop('input_gap', now);
        }
        this.processCompletedSeries();
        this.attempt.advanceVisual(now);
    }

    /** Focus loss/exit clears every key and requires an explicit restart. */
    stop(reason, now) {
        this.keys.clear();
        this.attempt.interrupt(reason, now);
        this.flight.stop();
    }

    markLoggerBoundary() {
        const event = this.events.events.at(-1);
        event.frame_id = null;
        event.data = { ...event.data, mode: 'simulation', source: 'keyboard', hand: null };
    }

    /** Propose from a complete measurement and keep it pending until Next series. */
    processCompletedSeries() {
        if (!this.completedMeasurement) return;
        const series = this.completedMeasurement;
        this.completedMeasurement = null;
        const outcome = this.adaptation.complete(series);
        if (!outcome) return;
        this.nextConfiguration = outcome.configuration;
        const records = [outcome.record, ...(outcome.next_record ? [outcome.next_record] : [])];
        this.session.updateCurrent({ adaptation_history: [...this.session.current.adaptation_history, ...records] });
        for (const record of records) this.log('game_state', 'difficulty_changed', { ...record, effective: 'next_series' });
    }

    applyDifficulty(configuration, course = this.course) {
        if (course === this.course && JSON.stringify(configuration.course_config) !== JSON.stringify(course.config)) {
            course = buildCourse(configuration.course_config.genotype);
        }
        this.rules = { ...configuration.rules };
        this.zone = configuration.zone;
        this.course = course;
        this.attempt.course = course;
        this.attempt.physics.scene = course.scene;
        this.attempt.physics.landingSurfaces = course.landingSurfaces;
    }

    /** Prepare the exact next-series geometry without changing active physics. */
    nextSeriesPlan() {
        const parent = this.session.series;
        if (parent?.status !== 'complete') return null;
        const request = parent.series_id === 1 ? this.courseMutationRequest : null;
        let configuration = this.nextConfiguration ?? this.configuration();
        const step = request && mutateCourse(this.course, request.gene, request.direction,
            courseValidationContext(configuration, parent.position_sequence.zones));
        if (step?.ok) configuration = { ...configuration, course_config: step.course.config, obstacles: step.course.obstacles };
        const course = step?.ok ? step.course : JSON.stringify(configuration.course_config) === JSON.stringify(this.course.config)
            ? this.course : buildCourse(configuration.course_config.genotype);
        return { configuration, step, course };
    }

    /** Apply the pending or explicitly requested course only at the series boundary. */
    nextSeries(now) {
        const parent = this.session.series;
        if (!this.session.active || parent?.status !== 'complete' || !Number.isFinite(now) || now < parent.ended_at_ms) return false;
        this.processCompletedSeries();
        const { configuration, step, course } = this.nextSeriesPlan();
        if (!this.session.nextSeries(now, configuration)) return false;
        if (step) {
            if (step.ok) this.courseMutationParent = parent.configuration;
            const record = { ...step.mutation, decision: step.ok ? 'applied' : 'rejected',
                reason: step.ok ? 'validated' : step.reason, feasibility: step.feasibility,
                parent_series_id: parent.series_id, candidate_series_id: step.ok ? this.session.series.series_id : null, decided_at_ms: now };
            this.session.updateCurrent({ course_mutation: record });
            this.log('game_state', 'difficulty_changed', { ...record, component: 'course_geometry', effective: 'next_series' });
        }
        this.applyDifficulty(configuration, course);
        this.nextConfiguration = null;
        return this.start(now);
    }

    /** Discard unfinished work and restore the accepted parent of a pending comparison. */
    endSession(now, reason = 'user_end') {
        if (!this.session.active || !Number.isFinite(now)) return false;
        this.stop('session_ended', now);
        this.processCompletedSeries();
        const cancelled = this.adaptation.cancel(now);
        if (cancelled) {
            this.session.updateCurrent({ adaptation_history: [...this.session.current.adaptation_history, cancelled.record] });
            this.log('game_state', 'difficulty_changed', cancelled.record);
        }
        const manualParent = this.session.series.series_id === 2 && this.session.series.status !== 'complete' ? this.courseMutationParent : null;
        if (manualParent) {
            const record = { ...this.session.current.course_mutation, decision: 'cancelled', reason: 'unfinished_candidate', decided_at_ms: now };
            this.session.updateCurrent({ course_mutation: record });
            this.log('game_state', 'difficulty_changed', { ...record, component: 'course_geometry', effective: 'session_end' });
        }
        const configuration = manualParent ?? cancelled?.configuration ?? this.nextConfiguration;
        if (configuration) this.applyDifficulty(configuration);
        this.nextConfiguration = null;
        this.courseMutationParent = null;
        const ended = this.session.end(now, reason);
        const retained = new Set(this.session.sessions.flatMap((session) => session.attempts.map((attempt) => attempt.attempt_id)));
        this.attempt.records = this.attempt.records.filter((attempt) => retained.has(attempt.attempt_id));
        if (!retained.has(this.attempt.result?.attempt_id)) {
            this.attempt.result = null;
            this.attempt.phase = 'idle';
            this.attempt.context = {};
            this.attempt.physics.reset();
        }
        this.events.stop();
        this.markLoggerBoundary();
        return ended;
    }
}
