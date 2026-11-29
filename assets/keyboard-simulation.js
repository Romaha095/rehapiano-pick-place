import { ROUTE_RULES } from './route-quality.js';
import { PASSAGE_RULES } from './obstacle-passages.js';
import { HelicopterFlight } from './helicopter-flight.js';
import { HelicopterAttempt } from './helicopter-attempt.js';
import { GameEventsLogger } from '../js/game-events.js';
import { COLLISION_RULES } from './building-collisions.js';
import { MEDIUM_COURSE } from './course-geometry.js';

const movementKeys = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

/** Lightweight keyboard-only attempts; no device samples, profiles, series or adaptation. */
export class KeyboardSimulation {
    constructor(course = MEDIUM_COURSE) {
        this.flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500, scene: course.scene });
        this.keys = new Set();
        this.events = new GameEventsLogger();
        this.attempt = new HelicopterAttempt(this.flight, (category, type, data) => {
            this.log(category, type, data);
            if (type === 'round_end') this.keys.clear();
        }, { course });
        this.lastCue = null;
    }

    get force() {
        return this.keys.has('Space') ? 50 : 0;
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
        const event = this.events.log(category, type, { ...data, mode: 'simulation', source: 'keyboard', hand: null });
        if (event) event.frame_id = null;
    }

    /** Start or repeat from A with released grip and no previously held movement keys. */
    start(now) {
        this.stop('restart', now);
        this.events.start();
        const first = this.events.events[0];
        first.frame_id = null;
        first.data = { ...first.data, mode: 'simulation', source: 'keyboard', hand: null };
        this.lastCue = null;
        const { config, obstacles } = this.attempt.course;
        this.attempt.start(now, { mode: 'simulation', hand: null,
            configuration: { mode: 'simulation', controls: 'wasd-arrows-space', force_unit: 'arbitrary_unit',
                route_scoring: structuredClone(ROUTE_RULES), passage_rules: { ...PASSAGE_RULES }, course_config: config,
                obstacles, collision_rules: structuredClone(COLLISION_RULES),
                released_force: 0, held_force: 50, max_speed: this.flight.maxSpeed, rules: { ...this.attempt.rules } } });
        this.flight.start(now);
        this.tick(now);
    }

    /** Integrate the old command before a key transition; ignore text fields and native controls. */
    key(event, pressed, now) {
        if (!(event.code in movementKeys) && event.code !== 'Space') return false;
        if (pressed && (event.ctrlKey || event.altKey || event.metaKey || event.target?.isContentEditable ||
            ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'SUMMARY'].includes(event.target?.tagName))) return false;
        if (!this.flight.running) return false;
        if (pressed === this.keys.has(event.code)) return true;
        this.tick(now);
        if (!this.flight.running) return false;
        if (pressed) this.keys.add(event.code);
        else this.keys.delete(event.code);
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
        this.attempt.advanceVisual(now);
    }

    /** Focus loss/exit clears every key and requires an explicit restart. */
    stop(reason, now) {
        this.keys.clear();
        this.attempt.interrupt(reason, now);
        this.flight.stop();
        if (this.events.active) {
            this.events.stop();
            const last = this.events.events.at(-1);
            last.frame_id = null;
            last.data = { ...last.data, mode: 'simulation', source: 'keyboard', hand: null };
        }
    }
}
