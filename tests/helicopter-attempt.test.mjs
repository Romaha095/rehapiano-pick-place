import assert from 'node:assert/strict';
import test from 'node:test';
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { COLLISION_RULES } from '../assets/building-collisions.js';

function setup() {
    const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
    const events = [];
    const attempt = new HelicopterAttempt(flight, (category, type, data, sensor) => events.push({ category, type, data, sensor }));
    attempt.start(0);
    flight.start(0);
    return { flight, attempt, events };
}

function pickup(attempt) {
    attempt.update(0, 50, true);
    attempt.update(200, 50, true);
    assert.equal(attempt.phase, 'carrying');
}

test('pickup building contact is suppressed for 750 ms, then ongoing contact counts', () => {
    const { flight, attempt } = setup();
    flight.y = 7;
    pickup(attempt);
    flight.vy = 50;
    attempt.resolveMotion(200, 949);
    assert.equal(attempt.collisions.count, 0);
    assert.equal(attempt.route.count, 0);
    attempt.resolveMotion(949, 950);
    assert.equal(attempt.collisions.count, 1);
    assert.equal(attempt.route.count, 1);
});

test('pickup immunity covers all faces of building A only and expires exactly at 750 ms', () => {
    const { flight, attempt } = setup();
    flight.y = 7;
    pickup(attempt);
    const contacts = [
        { obstacle_id: 'building-a', body: 'cargo', side: 'top' },
        { obstacle_id: 'building-a', body: 'cargo', side: 'left' },
        { obstacle_id: 'building-a', body: 'helicopter', side: 'top' },
        { obstacle_id: 'building-middle', body: 'cargo', side: 'top' },
    ];
    assert.deepEqual(attempt.filterPickupContacts(949, contacts), contacts.slice(3));
    assert.deepEqual(attempt.filterPickupContacts(950, contacts), contacts);
});

function enterZone(flight, attempt, now = 1000) {
    flight.x = 1402;
    attempt.update(now, 50, true);
    assert.equal(attempt.inside(), true);
}

test('pickup requires proximity and uninterrupted force above 30% for 200 ms', () => {
    const { flight, attempt } = setup();
    flight.x = 100;
    attempt.update(0, 50, true);
    attempt.update(300, 50, true);
    assert.equal(attempt.phase, 'pickup');
    flight.x = 0;
    attempt.update(400, 30, true);
    attempt.update(700, 30, true);
    assert.equal(attempt.phase, 'pickup');
    attempt.update(800, 31, true);
    attempt.update(990, 30, true);
    attempt.update(1000, 31, true);
    attempt.update(1199, 31, true);
    assert.equal(attempt.phase, 'pickup');
    attempt.update(1200, 31, true);
    assert.equal(attempt.phase, 'carrying');
});

test('cargo swings on a fixed-length rope; out-of-band force does not detach it', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    flight.x = 100;
    flight.y = -50;
    attempt.update(300, 19, false);
    attempt.update(600, 95, false);
    assert.ok(Math.abs(Math.hypot(attempt.physics.hook.x - (flight.x - 47), attempt.physics.hook.y - (flight.y + 337)) - 116) < 1e-9);
    assert.equal(attempt.cargo.x, attempt.physics.hook.x);
    assert.ok(Math.abs(attempt.cargo.y - attempt.physics.hook.y - COLLISION_RULES.cargoHalfSize) < 1e-9);
    assert.equal(attempt.phase, 'carrying');
    assert.ok(Math.abs(flight.bounds.maxY - (900 - 453 - 2 * COLLISION_RULES.cargoHalfSize)) < 1e-9);
});

test('release requires strictly below 10%; brief pulses and exactly 10% reset confirmation', () => {
    const { attempt } = setup();
    pickup(attempt);
    attempt.update(300, 9, true);
    attempt.update(499, 10, true);
    attempt.update(500, 9, true);
    attempt.update(699, 9, true);
    assert.equal(attempt.active, true);
    attempt.update(700, 9, true);
    assert.equal(attempt.result.reason, 'outside_zone');
    assert.equal(attempt.records.length, 1);
    attempt.update(2000, 80, true);
    assert.equal(attempt.records.length, 1);
});

test('release inside the zone before the first fixed window finishes is unsuccessful', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    enterZone(flight, attempt);
    attempt.update(1100, 0, true);
    attempt.update(1300, 0, true);
    assert.equal(attempt.result.status, 'failure');
    assert.equal(attempt.result.reason, 'early_release');
    assert.equal(flight.running, false);
});

test('leaving and re-entering never restarts the window; imperfect stability can still deliver', () => {
    const { flight, attempt, events } = setup();
    pickup(attempt);
    enterZone(flight, attempt);
    flight.x = 0;
    attempt.update(1500, 50, false);
    attempt.update(3500, 50, false);
    assert.equal(attempt.windowComplete, true);
    enterZone(flight, attempt, 4000);
    assert.equal(attempt.windowStartedAt, 1500);
    attempt.update(4100, 0, false);
    attempt.update(4300, 0, false);
    assert.equal(attempt.result.status, 'success');
    assert.equal(events.filter((event) => event.type === 'phase_change' && event.data.phase === 'stabilizing').length, 1);
});

test('confirmed release position determines the result, including inclusive zone edges', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    enterZone(flight, attempt);
    attempt.update(3000, 50, true);
    attempt.update(3100, 0, true);
    flight.x = 0;
    attempt.update(3300, 0, true);
    assert.equal(attempt.result.reason, 'outside_zone');
    const other = setup();
    pickup(other.attempt);
    other.flight.x = 1295 + 47;
    other.flight.y = 408 - 453 - COLLISION_RULES.cargoHalfSize;
    other.attempt.physics.attach(1000, other.flight.x - 47, other.flight.y + 337);
    other.attempt.update(1000, 50, true);
    assert.equal(other.attempt.inside(), true);
    other.attempt.update(3300, 0, true);
    other.attempt.update(3500, 0, true);
    assert.equal(other.attempt.result.status, 'success');
});

test('45-second timeout; restart resets geometry/window but retains prior result records', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    attempt.update(44999, 50, true);
    assert.equal(attempt.active, true);
    attempt.update(45000, 50, true);
    assert.equal(attempt.result.reason, 'timeout');
    assert.equal(attempt.result.metrics.S, 0);
    attempt.start(120100);
    assert.deepEqual(attempt.cargo, { x: -47, y: 508 - COLLISION_RULES.cargoHalfSize });
    assert.equal(attempt.windowStartedAt, null);
    assert.equal(flight.bounds.maxY, 447);
    assert.equal(attempt.records[0].status, 'failure');
    assert.equal(attempt.id, 2);
});

test('invalid input and focus loss are distinct from delivery failure', () => {
    const { attempt } = setup();
    pickup(attempt);
    attempt.update(300, NaN, true);
    assert.equal(attempt.result.status, 'invalid');
    attempt.start(400);
    attempt.interrupt('focus_lost', 500);
    assert.equal(attempt.result.status, 'interrupted');
});

test('force band endpoints are inclusive and warning events occur only on band transitions', () => {
    const { attempt, events } = setup();
    attempt.update(0, 20, true);
    attempt.update(10, 80, true);
    assert.equal(attempt.forceBand, 'in');
    attempt.update(20, 81, true);
    attempt.update(30, 90, true);
    const warnings = events.filter((event) => event.type === 'feedback_warning');
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].data.state, 'high');
});

test('delivery is final immediately at release; later landing never changes its snapshot', () => {
    const { flight, attempt, events } = setup();
    pickup(attempt);
    enterZone(flight, attempt);
    attempt.update(3500, 50, true);
    attempt.update(3600, 0, true);
    attempt.update(3800, 0, true);
    assert.equal(attempt.result.status, 'success');
    assert.equal(attempt.physics.mode, 'falling');
    assert.equal(flight.running, false);
    const releasePosition = { ...attempt.result.cargo };
    for (let now = 3820; now < 7000; now += 20) attempt.advanceVisual(now);
    assert.equal(attempt.physics.mode, 'landed');
    assert.ok(attempt.cargo.y > releasePosition.y);
    assert.deepEqual(attempt.result.cargo, releasePosition);
    assert.equal(attempt.result.status, 'success');
    assert.ok(events.some((event) => event.type === 'animation_end'));
    attempt.start(7000);
    assert.equal(attempt.physics.mode, 'idle');
    assert.deepEqual(attempt.cargo, { x: -47, y: 508 - COLLISION_RULES.cargoHalfSize });
});

test('candidate force band drives actual G, inclusive endpoints, feedback and recorded runtime rules', () => {
    const { flight, attempt, events } = setup();
    const rules = { forceMin: 25, forceMax: 75 };
    attempt.start(0, { configuration: { rules }, zone: { x: 1300, y: 413, width: 110, height: 110 } });
    flight.start(0);
    pickup(attempt);
    attempt.update(200, 25, true);
    attempt.update(1200, 24, true);
    attempt.update(2200, 75, true);
    attempt.update(3200, 76, true);
    attempt.timeout(4200);
    assert.equal(attempt.result.metrics.G, 50);
    assert.equal(attempt.result.metrics.carrying_ms, 4000);
    assert.deepEqual(events.filter((e) => e.type === 'round_start').at(-1).data.rules, attempt.rules);
    assert.equal(attempt.rules.pickupThreshold, 30);
    assert.equal(attempt.rules.releaseThreshold, 10);
    const feedback = events.filter((e) => e.data.target === 'force_band');
    assert.deepEqual(feedback.slice(-3).map((e) => e.data.state), ['low', 'in', 'high']);
    assert.deepEqual(attempt.zone, { x: 1300, y: 413, width: 110, height: 110 });
});

test('reference calculation failure is identified separately from signal loss', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    enterZone(flight, attempt);
    attempt.route.reference = null; // A planner failure, with force and pose still valid.
    attempt.update(1100, 0, true);
    attempt.update(1300, 0, true);
    assert.equal(attempt.result.status, 'invalid');
    assert.equal(attempt.result.reason, 'route_reference_unavailable');
    assert.equal(attempt.result.metrics, null);
    assert.equal(attempt.result.route_quality.reference_status, 'unavailable');
});

test('every sampled permitted pickup position produces nonpenetrating cargo and a usable reference', () => {
    let checked = 0;
    for (let x = -24; x <= 24; x += 4) for (let y = -31.4; y <= 16.6; y += 4) {
        if (Math.hypot(x, y + 7.4) > 24) continue;
        const { flight, attempt } = setup();
        flight.x = x;
        flight.y = y;
        attempt.update(0, 50, true);
        attempt.update(200, 50, true);
        assert.equal(attempt.phase, 'carrying', `pickup x=${x}, y=${y}`);
        assert.ok(attempt.cargo.y + COLLISION_RULES.cargoHalfSize <= 508 + 1e-6);
        assert.ok(attempt.route.reference, `reference x=${x}, y=${y}`);
        if (y > -7.4 + 1e-6) {
            assert.ok(attempt.pickupCorrection);
            assert.equal(attempt.route.count, 0, 'spawn correction must not create a scored contact');
        } else assert.equal(attempt.pickupCorrection, null);
        checked++;
    }
    assert.ok(checked > 100);
});

test('active collision in B blocks delivery preparation until contact clears', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    enterZone(flight, attempt);
    attempt.collisions.observe(1100, ['building-b']);
    attempt.update(1100, 50, true);
    attempt.update(3500, 0, true);
    attempt.update(4000, 0, true);
    assert.equal(attempt.active, true);
    assert.equal(attempt.physics.mode, 'attached');
    assert.equal(attempt.windowStartedAt, null);
    assert.equal(attempt.metrics.windowStart, null);
    attempt.collisions.observe(4100, []);
    attempt.update(4100, 50, true);
    attempt.update(4600, 50, true);
    assert.equal(attempt.windowStartedAt, 4600);
});

test('a collision after preparation blocks delivery and resets release confirmation', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    enterZone(flight, attempt);
    attempt.update(3500, 50, true);
    assert.equal(attempt.windowComplete, true);
    attempt.update(3600, 0, true);
    attempt.collisions.observe(3700, ['building-b']);
    attempt.update(3700, 0, true);
    attempt.update(4100, 0, true);
    assert.equal(attempt.active, true);
    assert.equal(attempt.physics.mode, 'attached');
    attempt.collisions.observe(4200, []);
    attempt.update(4200, 0, true);
    attempt.update(4399, 0, true);
    assert.equal(attempt.active, true);
    attempt.update(4400, 0, true);
    assert.equal(attempt.result.status, 'success');
});

test('actual cargo contact with the delivery roof prevents activating delivery', () => {
    const { flight, attempt } = setup();
    pickup(attempt);
    flight.x = 1402;
    flight.y = 508 - 453 - 2 * COLLISION_RULES.cargoHalfSize - 0.01;
    attempt.physics.attach(1000, flight.x - 47, flight.y + 337);
    attempt.update(1000, 50, true);
    flight.vy = 60;
    attempt.resolveMotion(1000, 1020);
    assert.ok(attempt.collisions.contacts.includes('building-b'));
    attempt.update(1020, 50, true);
    attempt.update(3000, 50, true);
    assert.equal(attempt.windowStartedAt, null);
    assert.equal(attempt.deliveryBlocked, true);
});
