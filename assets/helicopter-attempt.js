import { prepareReference, RouteQuality } from './route-quality.js';
import { CargoPhysics, CARGO_PHYSICS_RULES } from './cargo-physics.js';
import { ObstaclePassages } from './obstacle-passages.js';
import { AttemptMetrics } from './attempt-metrics.js';
import { COLLISION_RULES, CollisionTracker, hullBox, cargoBox, slideBodies, contactDetails, constrainSwing, overlaps } from './building-collisions.js';
import { BASELINE_COURSE } from './course-geometry.js';
import { ropeOverlaps, ropeSegment } from './rope-collisions.js';

export const CARGO_RULES = Object.freeze({
    forceMin: 20, forceMax: 80, pickupThreshold: 30, releaseThreshold: 10,
    confirmationMs: 200, pickupRadius: 24, stabilizationMs: 2000, timeoutMs: 45000,
    deliveryNeutralRadians: 3 * Math.PI / 180,
    preparationMs: 500, neutralGraceMs: 150,
});

/** A single cargo attempt; coordinates and monotonic time are independent of SVG rendering. */
export class HelicopterAttempt {
    constructor(flight, emit = () => {}, { timeoutMs = CARGO_RULES.timeoutMs, course = BASELINE_COURSE } = {}) {
        if (timeoutMs !== null && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) throw new Error('Invalid attempt timeout');
        this.rules = { ...CARGO_RULES };
        this.timeoutMs = timeoutMs;
        this.flight = flight;
        this.emit = emit;
        this.id = 0;
        this.records = [];
        this.phase = 'idle';
        this.cargo = { x: -47, y: 508 - COLLISION_RULES.cargoHalfSize };
        this.course = course;
        this.physics = new CargoPhysics(this.cargo, course.landingSurfaces, course.scene);
        this.physics.constrainAngle = (previous, target) =>
            constrainSwing(this.physics, previous, target, CARGO_PHYSICS_RULES.ropeLength, this.course.obstacles);
        this.collisions = new CollisionTracker(0);
        this.passages = new ObstaclePassages(course.obstacles, course.routeObstacles);
        this.route = new RouteQuality(null);
        this.flight.resolveMotion = (from, to) => this.resolveMotion(from, to);
        this.zone = course.defaultZone;
        this.windowStartedAt = null;
        this.windowComplete = false;
        this.lastNow = 0;
        this.force = null;
        this.neutral = true;
        this.metrics = new AttemptMetrics(CARGO_RULES.stabilizationMs, {
            preparationMs: CARGO_RULES.preparationMs, graceMs: CARGO_RULES.neutralGraceMs,
        });
        this.result = null;
    }

    get active() {
        return ['pickup', 'carrying', 'stabilizing', 'release'].includes(this.phase);
    }

    event(category, type, data = {}, sensor = false) {
        this.emit(category, type, { ...this.context, attempt_id: this.id, attempt_time_ms: this.lastNow - this.startedAt, ...data }, sensor);
    }

    /** Start a fresh setup; previous results remain in records, including temporary restarts. */
    start(now, context = {}, course = this.course) {
        if (this.active) this.interrupt('restart', now);
        if (this.physics.mode === 'falling') this.event('visual_stimulus', 'animation_end', { target: 'cargo', animation: 'fall', reason: 'restart' });
        this.id++;
        this.context = context;
        if (context.zone) this.zone = Object.freeze({ ...context.zone });
        else if (course !== this.course) this.zone = course.defaultZone;
        this.course = course;
        this.rules = { ...CARGO_RULES, ...context.configuration?.rules };
        this.phase = 'pickup';
        this.startedAt = now;
        this.lastNow = now;
        this.pickupCorrection = null;
        this.pickupImmunityUntil = null;
        this.pickupSince = null;
        this.releaseSince = null;
        this.windowStartedAt = null;
        this.windowComplete = false;
        this.result = null;
        this.force = null;
        this.forceBand = null;
        this.neutral = true;
        this.metrics = new AttemptMetrics(CARGO_RULES.stabilizationMs, {
            preparationMs: CARGO_RULES.preparationMs, graceMs: CARGO_RULES.neutralGraceMs,
        });
        this.cargo.x = -47;
        this.cargo.y = 508 - COLLISION_RULES.cargoHalfSize;
        this.physics.landingSurfaces = course.landingSurfaces;
        this.physics.scene = course.scene;
        this.physics.reset();
        this.collisions = new CollisionTracker(now);
        this.passages = new ObstaclePassages(course.obstacles, course.routeObstacles);
        this.flight.x = 0;
        this.flight.y = -16;
        this.flight.bounds.maxY = 447;
        this.route = new RouteQuality(prepareReference(this.zone, this.flight.bounds, course.obstacles));
        this.event('game_state', 'round_start', { rules: this.rules, timeout: this.timeoutMs });
        this.event('visual_stimulus', 'target_shown', { target: 'cargo_and_delivery_zone', zone: this.zone });
    }

    inside() {
        return this.cargo.x >= this.zone.x && this.cargo.x <= this.zone.x + this.zone.width &&
            this.cargo.y >= this.zone.y && this.cargo.y <= this.zone.y + this.zone.height;
    }

    /** A contact in the delivery zone prevents detaching the carried cargo. */
    get deliveryBlocked() {
        return this.active && this.phase !== 'pickup' && this.inside() && this.collisions.contacts.length > 0;
    }

    /** Resolve cargo activation against roof surfaces before starting measurements or a reference lookup. */
    prepareAttachment(now) {
        const flight = this.flight;
        const { obstacles } = this.course;
        const originalY = flight.y;
        let y = originalY;
        // Pickup can succeed below the final fixed-rope clearance. Resolve that initial overlap
        // upward, with a tiny numerical separation rather than spawning cargo inside a roof.
        for (let iteration = 0; iteration <= obstacles.length; iteration++) {
            const box = cargoBox(flight.x - 47, y + 453 + COLLISION_RULES.cargoHalfSize);
            const intersecting = obstacles.filter((obstacle) => overlaps(box, obstacle));
            if (!intersecting.length) break;
            y = Math.min(...intersecting.map((obstacle) => obstacle.y - 453 - 2 * COLLISION_RULES.cargoHalfSize - 0.001));
        }
        if (y < flight.bounds.minY || y > flight.bounds.maxY) return false;
        const displacement = slideBodies([hullBox(flight.x, originalY)], 0, y - originalY, obstacles);
        const rope = ropeSegment(flight.x - 47, y + 337, CARGO_PHYSICS_RULES.ropeLength);
        if (Math.abs(displacement.y - (y - originalY)) > 1e-6 || obstacles.some((obstacle) =>
            overlaps(hullBox(flight.x, y), obstacle) || ropeOverlaps(rope, obstacle) ||
            overlaps(cargoBox(flight.x - 47, rope.hookY + COLLISION_RULES.cargoHalfSize), obstacle))) return false;
        flight.y = y;
        this.pickupCorrection = y === originalY ? null : { from_y: originalY, to_y: y, reason: 'cargo_surface_clearance' };
        this.physics.attach(now, flight.x - 47, y + 337);
        this.pickupImmunityUntil = now + COLLISION_RULES.pickupImmunityMs;
        return true;
    }

    /** Suppress pickup-building contact reporting during the short period following pickup. */
    filterPickupContacts(now, details) {
        return this.pickupImmunityUntil !== null && now < this.pickupImmunityUntil
            ? details.filter((detail) => detail.obstacle_id !== 'building-a') : details;
    }

    /** Translate both bodies, then constrain pendulum swing; all collision work is bounded per step. */
    resolveMotion(from, to) {
        if (!this.active) return;
        const end = this.timeoutMs === null ? to : Math.min(to, this.startedAt + this.timeoutMs);
        if (this.pickupImmunityUntil !== null && from < this.pickupImmunityUntil && end > this.pickupImmunityUntil) {
            this.resolveMotion(from, this.pickupImmunityUntil);
            this.resolveMotion(this.pickupImmunityUntil, end);
            return;
        }
        const steps = Math.ceil((end - from) / COLLISION_RULES.stepMs);
        if (steps <= 0) return;
        const { obstacles } = this.course;
        const stepMs = (end - from) / steps;
        for (let i = 1; i <= steps; i++) {
            const now = from + i * stepMs;
            const flight = this.flight;
            const dx = Math.max(flight.bounds.minX, Math.min(flight.bounds.maxX, flight.x + flight.vx * stepMs / 1000)) - flight.x;
            const dy = Math.max(flight.bounds.minY, Math.min(flight.bounds.maxY, flight.y + flight.vy * stepMs / 1000)) - flight.y;
            const bodies = [hullBox(flight.x, flight.y)];
            const attached = this.physics.mode === 'attached';
            if (attached) bodies.push(cargoBox(this.cargo.x, this.cargo.y));
            const hits = new Set();
            const details = [];
            const movement = slideBodies(bodies, dx, dy, obstacles, hits, details, attached ? this.physics.rope : null);
            flight.x += movement.x;
            flight.y += movement.y;
            if (attached) {
                this.physics.carry(now, flight.x - 47, flight.y + 337);
                bodies[1] = cargoBox(this.cargo.x, this.cargo.y);
            }
            bodies[0] = hullBox(flight.x, flight.y);
            const rope = attached ? this.physics.rope : null;
            for (const detail of contactDetails(bodies, obstacles, rope)) {
                hits.add(detail.obstacle_id);
                details.push(detail);
            }
            const previousContacts = this.collisions.contacts;
            const observedDetails = this.filterPickupContacts(now, details);
            if (this.pickupImmunityUntil !== null && now < this.pickupImmunityUntil) hits.delete('building-a');
            const changed = this.collisions.observe(now, [...hits], observedDetails,
                { x: flight.vx / flight.maxSpeed, y: flight.vy / flight.verticalMaxSpeed });
            this.logContactDetails();
            if (attached) this.observeRoute(now, bodies, rope, observedDetails);
            const contactIds = this.collisions.contacts.length ? this.collisions.contacts : previousContacts;
            if (changed) this.event('visual_stimulus', this.collisions.contacts.length ? 'feedback_warning' : 'feedback_neutral', {
                target: contactIds.length === 1 && contactIds[0] === 'ground' ? 'ground_collision' : 'building_collision',
                state: this.collisions.contacts.length ? 'contact_start' : 'contact_end',
                obstacles: contactIds, buildings: contactIds.filter((id) => id.startsWith('building-')), collisions: this.collisions.snapshot(),
                contact_at_ms: now, attempt_time_ms: now - this.startedAt,
            }, true);
        }
    }

    /** Log only detailed episode transitions, using the existing feedback event vocabulary. */
    logContactDetails(sensor = true) {
        for (const transition of this.collisions.transitions) this.event('visual_stimulus',
            transition.state === 'contact_start' ? 'feedback_warning' : 'feedback_neutral', {
                target: 'obstacle_contact', ...transition,
                attempt_time_ms: transition.contact_at_ms - this.startedAt,
            }, sensor);
    }

    /** Supported state events retain real input frame correlation through the existing logger. */
    logPassages(sensor = true) {
        for (const transition of this.passages.transitions) this.event('game_state', 'phase_change', {
            phase: 'obstacle_passage', ...transition, attempt_time_ms: transition.at_ms - this.startedAt,
        }, sensor);
    }

    /** Account for the carried path and freeze local windows at the first observed B arrival. */
    observeRoute(now, bodies, rope, details) {
        const previousArrival = this.route.arrivedAt;
        this.route.observe(now, this.flight, this.inside(), details);
        if (this.passages.finished) return;
        const arrived = previousArrival === null && this.route.arrivedAt !== null;
        this.passages.observe(now, this.flight, bodies, this.collisions, rope, arrived);
        this.logPassages();
        if (!arrived) return;
        this.passages.finish(true);
        this.logPassages();
        this.event('game_state', 'phase_change', {
            phase: 'route_arrival', route_quality: this.route.snapshot(), attempt_time_ms: now - this.startedAt,
        }, true);
    }

    get progress() {
        return this.windowStartedAt === null ? 0 : Math.min(1, (this.lastNow - this.windowStartedAt) / CARGO_RULES.stabilizationMs);
    }

    get remainingMs() {
        return this.timeoutMs === null ? null : Math.max(0, this.timeoutMs - (this.lastNow - this.startedAt));
    }

    /** Update from valid input; choose zoneNeutral after cargo physics resolves current containment. */
    update(now, force, neutral, zoneNeutral = neutral) {
        if (!this.active) return;
        if (!Number.isFinite(now) || now < this.lastNow || !Number.isFinite(force) ||
            typeof neutral !== 'boolean' || typeof zoneNeutral !== 'boolean' ||
            ![this.flight.x, this.flight.y, this.cargo.x, this.cargo.y].every(Number.isFinite)) {
            this.interrupt('invalid_input', this.lastNow);
            return;
        }
        if (this.timeoutMs !== null && now >= this.startedAt + this.timeoutMs) {
            this.timeout(this.startedAt + this.timeoutMs);
            return;
        }
        // Do not accumulate delivery preparation while a collision is active.
        if (this.deliveryBlocked && this.metrics.windowStart === null && this.metrics.state) {
            this.metrics.state.inside = false;
        }
        this.metrics.advance(now);
        this.lastNow = now;
        this.force = force;
        this.neutral = neutral;
        const band = force < this.rules.forceMin ? 'low' : force > this.rules.forceMax ? 'high' : 'in';
        if (band !== this.forceBand) {
            this.forceBand = band;
            this.event('visual_stimulus', band === 'in' ? 'progress_updated' : 'feedback_warning',
                { target: 'force_band', state: band, force_percent: force }, true);
        }
        if (this.phase === 'pickup') {
            this.metrics.observe(now, { carrying: false, inBand: band === 'in', inside: false, neutral });
            const distance = Math.hypot(this.flight.x - 47 - this.cargo.x, this.flight.y + 453 - (this.cargo.y - COLLISION_RULES.cargoHalfSize));
            if (distance > CARGO_RULES.pickupRadius || force <= CARGO_RULES.pickupThreshold) {
                this.pickupSince = null;
                return;
            }
            if (this.pickupSince === null) this.pickupSince = now;
            if (now - this.pickupSince < CARGO_RULES.confirmationMs) return;
            if (!this.prepareAttachment(now)) { this.pickupSince = null; return; }
            const previousContacts = this.collisions.contacts;
            const changed = this.collisions.observe(now, previousContacts.filter((id) => id !== 'building-a'),
                this.filterPickupContacts(now, [...this.collisions.activeDetails.values()]), this.collisions.command);
            this.logContactDetails();
            if (changed) this.event('visual_stimulus', 'feedback_neutral', {
                target: 'building_collision', state: 'contact_end', obstacles: previousContacts,
                buildings: previousContacts.filter((id) => id.startsWith('building-')), collisions: this.collisions.snapshot(),
                contact_at_ms: now, attempt_time_ms: now - this.startedAt,
            }, true);
            this.phase = 'carrying';
            this.route.begin(now, this.flight);
            const bodies = [hullBox(this.flight.x, this.flight.y), cargoBox(this.cargo.x, this.cargo.y)];
            const rope = this.physics.rope;
            this.passages.begin(now, this.flight, bodies, rope);
            this.observeRoute(now, bodies, rope, this.filterPickupContacts(now, contactDetails(bodies, this.course.obstacles, rope)));
            this.flight.bounds.maxY = 900 - 453 - 2 * COLLISION_RULES.cargoHalfSize;
            this.event('user_input', 'finger_press', { action: 'pickup', source: 'aggregate_grip', force_percent: force }, true);
            this.event('game_state', 'phase_change', { phase: 'carrying', pickup_correction: this.pickupCorrection }, true);
        }
        this.physics.carry(now, this.flight.x - 47, this.flight.y + 337);
        if (![this.cargo.x, this.cargo.y].every(Number.isFinite)) {
            this.interrupt('invalid_input', now);
            return;
        }
        if (this.route.previous && this.route.previous.now < now) {
            const bodies = [hullBox(this.flight.x, this.flight.y), cargoBox(this.cargo.x, this.cargo.y)];
            const rope = this.physics.rope;
            this.observeRoute(now, bodies, rope, this.filterPickupContacts(now, contactDetails(bodies, this.course.obstacles, rope)));
        }
        this.neutral = this.inside() ? zoneNeutral : neutral;
        this.metrics.observe(now, { carrying: true, inBand: band === 'in',
            inside: this.inside() && (this.metrics.windowStart !== null || !this.deliveryBlocked), neutral: this.neutral });
        this.syncWindow(true);
        if (this.windowStartedAt !== null && !this.windowComplete && now - this.windowStartedAt >= CARGO_RULES.stabilizationMs) {
            this.windowComplete = true;
            this.phase = 'release';
            this.event('game_state', 'phase_change', { phase: 'release' });
            this.event('visual_stimulus', 'progress_updated', { target: 'stabilization', progress: 1 });
        }
        if (this.deliveryBlocked || force >= CARGO_RULES.releaseThreshold) {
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
        const routeScores = this.route.scores();
        const metrics = this.metrics.result(status, routeScores);
        if (['success', 'failure'].includes(status) && metrics === null) {
            status = 'invalid';
            reason = routeScores === null && !this.route.reference ? 'route_reference_unavailable' : 'invalid_measurement';
        }
        this.passages.finish();
        this.logPassages(sensor);
        this.collisions.observe(this.collisions.lastTime, []);
        this.logContactDetails(sensor);
        this.result = { ...this.context, attempt_id: this.id, status, reason, elapsed_ms: this.lastNow - this.startedAt,
            started_at_ms: this.startedAt, ended_at_ms: this.lastNow,
            cargo: { ...this.cargo }, window_started_at_ms: this.windowStartedAt, window_complete: this.windowComplete,
            metrics, pickup_correction: this.pickupCorrection, route_quality: this.route.snapshot(),
            obstacle_passages: this.passages.snapshot(metrics !== null), collisions: { ...this.collisions.snapshot(), by_obstacle: this.collisions.obstacleSnapshot(),
                details: this.collisions.detailsSnapshot() } };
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

    /** Mirror the accumulator's exact preparation-completion timestamp into the game lifecycle. */
    syncWindow(sensor = false) {
        if (this.windowStartedAt !== null || this.metrics.windowStart === null) return;
        this.windowStartedAt = this.metrics.windowStart;
        this.phase = 'stabilizing';
        this.event('game_state', 'phase_change', { phase: 'stabilizing', window_ms: CARGO_RULES.stabilizationMs,
            window_started_at_ms: this.windowStartedAt }, sensor);
        this.event('visual_stimulus', 'progress_updated', { target: 'stabilization', progress: 0 }, sensor);
    }

    advanceVisual(now) {
        if (this.physics.fall(now)) {
            this.event('visual_stimulus', 'animation_end', { target: 'cargo', animation: 'fall',
                cargo: { ...this.cargo } });
        }
    }

    /** Finish at the deadline using held valid observations, without counting scheduler overshoot. */
    timeout(now) {
        if (!this.active) return;
        if (!Number.isFinite(now) || now < this.lastNow) {
            this.interrupt('invalid_input');
            return;
        }
        this.metrics.advance(now);
        this.lastNow = now;
        this.syncWindow();
        if (this.windowStartedAt !== null && now >= this.windowStartedAt + CARGO_RULES.stabilizationMs) {
            this.windowComplete = true;
        }
        this.finish('failure', 'timeout');
    }

    /** Stops never turn missing input, focus loss or a manual restart into delivery failures. */
    interrupt(reason, now = this.lastNow) {
        if (!this.active) return;
        this.lastNow = Math.max(this.lastNow, now);
        this.finish(['signal_lost', 'invalid_input', 'configuration_changed'].includes(reason) ? 'invalid' : 'interrupted', reason);
    }
}
