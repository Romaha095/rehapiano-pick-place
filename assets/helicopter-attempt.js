import { CargoPhysics } from './cargo-physics.js';

export const CARGO_RULES = Object.freeze({
    forceMin: 20, forceMax: 80, pickupThreshold: 30, releaseThreshold: 10,
    confirmationMs: 200, pickupRadius: 24, stabilizationMs: 2000,
});

/** A single cargo attempt; coordinates and monotonic time are independent of SVG rendering. */
export class HelicopterAttempt {
    constructor(flight, emit = () => {}) {
        this.flight = flight;
        this.emit = emit;
        this.id = 0;
        this.records = [];
        this.phase = 'idle';
        this.cargo = { x: -47, y: 490 };
        this.physics = new CargoPhysics(this.cargo);
        this.zone = { x: 1295, y: 408, width: 120, height: 120 };
        this.windowStartedAt = null;
        this.windowComplete = false;
        this.lastNow = 0;
        this.force = null;
        this.neutral = true;
        this.result = null;
    }

    get active() {
        return ['pickup', 'carrying', 'stabilizing', 'release'].includes(this.phase);
    }

    event(category, type, data = {}, sensor = false) {
        this.emit(category, type, { attempt_id: this.id, attempt_time_ms: this.lastNow - this.startedAt, ...data }, sensor);
    }

    /** Start a fresh setup; previous results remain in records, including temporary restarts. */
    start(now) {
        if (this.active) this.interrupt('restart', now);
        if (this.physics.mode === 'falling') this.event('visual_stimulus', 'animation_end', { target: 'cargo', animation: 'fall', reason: 'restart' });
        this.id++;
        this.phase = 'pickup';
        this.startedAt = now;
        this.lastNow = now;
        this.pickupSince = null;
        this.releaseSince = null;
        this.windowStartedAt = null;
        this.windowComplete = false;
        this.result = null;
        this.force = null;
        this.forceBand = null;
        this.neutral = true;
        this.cargo.x = -47;
        this.cargo.y = 490;
        this.physics.reset();
        this.flight.x = 0;
        this.flight.y = 0;
        this.flight.bounds.maxY = 447;
        this.event('game_state', 'round_start', { rules: CARGO_RULES, timeout: null });
        this.event('visual_stimulus', 'target_shown', { target: 'cargo_and_delivery_zone', zone: this.zone });
    }

    inside() {
        return this.cargo.x >= this.zone.x && this.cargo.x <= this.zone.x + this.zone.width &&
            this.cargo.y >= this.zone.y && this.cargo.y <= this.zone.y + this.zone.height;
    }

    get progress() {
        return this.windowStartedAt === null ? 0 : Math.min(1, (this.lastNow - this.windowStartedAt) / CARGO_RULES.stabilizationMs);
    }

    /** Update confirmations and the one fixed window from valid selected-hand input only. */
    update(now, force, neutral) {
        if (!this.active) return;
        if (!Number.isFinite(now) || now < this.lastNow || !Number.isFinite(force)) {
            this.interrupt('invalid_input', this.lastNow);
            return;
        }
        this.lastNow = now;
        this.force = force;
        this.neutral = neutral;
        const band = force < CARGO_RULES.forceMin ? 'low' : force > CARGO_RULES.forceMax ? 'high' : 'in';
        if (band !== this.forceBand) {
            this.forceBand = band;
            this.event('visual_stimulus', band === 'in' ? 'progress_updated' : 'feedback_warning',
                { target: 'force_band', state: band, force_percent: force }, true);
        }
        if (this.phase === 'pickup') {
            const distance = Math.hypot(this.flight.x - 47 - this.cargo.x, this.flight.y + 453 - (this.cargo.y - 24));
            if (distance > CARGO_RULES.pickupRadius || force <= CARGO_RULES.pickupThreshold) {
                this.pickupSince = null;
                return;
            }
            if (this.pickupSince === null) this.pickupSince = now;
            if (now - this.pickupSince < CARGO_RULES.confirmationMs) return;
            this.phase = 'carrying';
            this.physics.attach(now, this.flight.x - 47, this.flight.y + 337);
            this.flight.bounds.maxY = 399; // Cargo bottom is 501 units below the initial flight origin.
            this.event('user_input', 'finger_press', { action: 'pickup', source: 'aggregate_grip', force_percent: force }, true);
            this.event('game_state', 'phase_change', { phase: 'carrying' }, true);
        }
        this.physics.carry(now, this.flight.x - 47, this.flight.y + 337);
        if (this.windowStartedAt === null && this.inside()) {
            this.windowStartedAt = now;
            this.phase = 'stabilizing';
            this.event('game_state', 'phase_change', { phase: 'stabilizing', window_ms: CARGO_RULES.stabilizationMs }, true);
            this.event('visual_stimulus', 'progress_updated', { target: 'stabilization', progress: 0 }, true);
        }
        if (this.windowStartedAt !== null && !this.windowComplete && now - this.windowStartedAt >= CARGO_RULES.stabilizationMs) {
            this.windowComplete = true;
            this.phase = 'release';
            this.event('game_state', 'phase_change', { phase: 'release' });
            this.event('visual_stimulus', 'progress_updated', { target: 'stabilization', progress: 1 });
        }
        if (force >= CARGO_RULES.releaseThreshold) {
            this.releaseSince = null;
            return;
        }
        if (this.releaseSince === null) this.releaseSince = now;
        if (now - this.releaseSince < CARGO_RULES.confirmationMs) return;
        this.event('user_input', 'finger_release', { action: 'release', source: 'aggregate_grip', force_percent: force }, true);
        const reason = !this.inside() ? 'outside_zone' : !this.windowComplete ? 'early_release' : 'delivered';
        this.finish(reason === 'delivered' ? 'success' : 'failure', reason, true);
    }

    finish(status, reason, sensor = false) {
        if (!this.active) return;
        this.result = { attempt_id: this.id, status, reason, elapsed_ms: this.lastNow - this.startedAt,
            cargo: { ...this.cargo }, window_started_at_ms: this.windowStartedAt, window_complete: this.windowComplete };
        this.records.push(this.result);
        this.phase = 'result';
        this.flight.stop();
        if (status === 'success' || status === 'failure') {
            this.physics.release(this.lastNow);
            this.event('visual_stimulus', 'animation_start', { target: 'cargo', animation: 'fall' }, sensor);
            this.event('user_input', status === 'success' ? 'response_correct' : reason === 'early_release' ? 'response_early' : 'response_incorrect', { reason }, sensor);
            this.event('visual_stimulus', status === 'success' ? 'feedback_success' : 'feedback_error', { reason }, sensor);
        }
        this.event('game_state', 'round_end', this.result, sensor);
    }

    advanceVisual(now) {
        if (this.physics.fall(now)) {
            this.event('visual_stimulus', 'animation_end', { target: 'cargo', animation: 'fall',
                cargo: { ...this.cargo } });
        }
    }

    /** Stops never turn missing input, focus loss or a manual restart into delivery failures. */
    interrupt(reason, now = this.lastNow) {
        if (!this.active) return;
        this.lastNow = Math.max(this.lastNow, now);
        this.finish(['signal_lost', 'invalid_input'].includes(reason) ? 'invalid' : 'interrupted', reason);
    }
}
