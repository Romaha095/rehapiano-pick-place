import assert from 'node:assert/strict';
import test from 'node:test';
import { ADAPTATION_OPTIONS, COMBINED_ADAPTATION_OPTIONS, ROUTE_ADAPTATION_OPTIONS } from '../assets/adaptation-settings.js';
import { MEDIUM_COURSE } from '../assets/course-geometry.js';
globalThis.window = { location: { search: '' } };
const { KeyboardSimulation } = await import('../assets/keyboard-simulation.js');

function run(options = COMBINED_ADAPTATION_OPTIONS, request = null, course) {
    const simulation = new KeyboardSimulation(course, { seed: 1, ...options }, request);
    let now = 100;
    simulation.start(now);
    return {
        simulation,
        key(code, pressed = true, extra = {}) {
            return simulation.key({ code, ...extra }, pressed, now);
        },
        advance(ms) {
            const end = now + ms;
            while (now < end) {
                now = Math.min(end, now + 20);
                simulation.tick(now);
            }
        },
        stop(reason = 'focus_lost') { simulation.stop(reason, now); },
        restart() { return simulation.restart(now); },
        nextSeries() { return simulation.nextSeries(now); },
        end() { return simulation.endSession(now); },
    };
}

function flyToDelivery(r) {
    for (const [key, duration] of [['KeyW', 600], ['KeyD', 1840], ['KeyW', 440],
        ['KeyD', 2040], ['KeyS', 1000], ['KeyD', 3500]]) {
        r.key(key); r.advance(duration); r.key(key, false);
    }
    r.advance(4000);
}

test('keyboard delivers cargo through real physics and records an independent series without device frames', () => {
    const r = run();
    const s = r.simulation;
    r.key('Space');
    r.advance(240);
    assert.equal(s.attempt.phase, 'carrying');
    flyToDelivery(r);
    assert.equal(s.attempt.inside(), true);
    assert.equal(s.attempt.windowComplete, true);
    r.key('Space', false);
    r.advance(240);
    assert.equal(s.attempt.result.status, 'success');
    assert.equal(s.attempt.result.mode, 'simulation');
    assert.equal(s.attempt.result.hand, null);
    assert.ok(Math.abs(s.attempt.result.metrics.G - 100) < 1e-9);
    assert.ok(Math.abs(s.attempt.result.metrics.W - 100) < 1e-9);
    const metrics = s.attempt.result.metrics;
    assert.ok(metrics.R > 0 && metrics.R <= 100);
    assert.ok(metrics.E > 0 && metrics.E <= 100);
    assert.ok(Math.abs(metrics.FIT - (0.8 * (metrics.G + metrics.W + metrics.R) / 3 + 0.2 * metrics.S)) < 1e-7);
    assert.ok(s.attempt.result.route_quality.reference_length > 0);
    assert.ok(s.attempt.result.route_quality.path_length > 0);
    assert.doesNotThrow(() => structuredClone(s.attempt.result));
    assert.equal(s.events.events.filter((event) => event.data.phase === 'route_arrival').length, 1);
    assert.equal(s.flight.running, false);
    assert.equal(s.session.validCount, 1);
    assert.equal(s.session.series.valid_attempts[0].selected_hand, null);
    assert.equal(s.session.series.valid_attempts[0].frame_id, null);
    assert.ok(s.events.events.length > 0);
    assert.ok(s.events.events.every((event) => event.frame_id === null && event.data.mode === 'simulation'));
});

test('diagonal speed is capped, aliases do not double speed, neutral stops and editable controls retain keys', () => {
    const r = run();
    const s = r.simulation;
    assert.equal(r.key('Space', true, { target: { tagName: 'BUTTON' } }), false);
    assert.equal(r.key('Space', true, { target: { tagName: 'SUMMARY' } }), false);
    assert.equal(r.key('KeyD', true, { target: { tagName: 'INPUT' } }), false);
    assert.equal(r.key('KeyD', true, { ctrlKey: true }), false);
    r.key('KeyD');
    r.key('ArrowRight');
    r.key('KeyW');
    r.advance(100);
    assert.ok(s.flight.x > 0 && s.flight.y < 0);
    assert.ok(Math.abs(Math.hypot(s.flight.vx, s.flight.vy) - 240) < 1e-8);
    r.key('KeyD', false);
    assert.ok(s.flight.vx > 0);
    r.key('ArrowRight', false);
    r.key('KeyW', false);
    const position = [s.flight.x, s.flight.y];
    r.advance(100);
    assert.deepEqual([s.flight.x, s.flight.y], position);
});

test('stop clears held keys, excludes interruption, and repeat starts a fresh attempt at A', () => {
    const r = run();
    const s = r.simulation;
    r.key('Space');
    r.advance(240);
    r.key('KeyD');
    r.advance(100);
    r.stop();
    assert.equal(s.keys.size, 0);
    assert.equal(s.attempt.result.status, 'interrupted');
    assert.equal(s.attempt.result.metrics, null);
    const position = s.flight.x;
    r.advance(200);
    assert.equal(s.flight.x, position);
    assert.equal(r.key('KeyD'), false);
    r.restart();
    assert.equal(s.flight.x, 0);
    assert.equal(s.flight.y, -16);
    assert.equal(s.force, 0);
    assert.equal(s.flight.vx, 0);
    assert.equal(s.attempt.phase, 'pickup');
    assert.equal(s.attempt.records.length, 1);
});

test('no-pickup timeout and early release retain existing failure semantics', () => {
    const r = run();
    r.advance(45000);
    assert.equal(r.simulation.attempt.result.reason, 'timeout');
    assert.equal(r.simulation.attempt.result.metrics.G, 0);
    r.restart();
    r.key('Space');
    r.advance(240);
    r.key('Space', false);
    r.advance(240);
    assert.equal(r.simulation.attempt.result.status, 'failure');
    assert.equal(r.simulation.attempt.result.metrics.W, 0);
    assert.equal(r.simulation.keys.size, 0);
});


test('delivery after a valid pickup close to the roof remains scored instead of invalid reference', () => {
    const r = run();
    r.key('KeyS'); r.advance(20); r.key('KeyS', false); // Valid y=4.8, inside the planner margin only.
    r.key('Space'); r.advance(240);
    assert.equal(r.simulation.attempt.route.reference.departure_clearance_relaxed, true);
    flyToDelivery(r);
    r.key('Space', false); r.advance(240);
    const result = r.simulation.attempt.result;
    assert.equal(result.status, 'success');
    assert.ok(Number.isFinite(result.metrics.FIT));
    assert.equal(result.route_quality.reference_status, 'ready');
});

test('low but permitted pickups no longer spawn in the roof or invalidate an otherwise completed transfer', () => {
    for (const downMs of [60, 100]) {
        const r = run();
        r.key('KeyS'); r.advance(downMs); r.key('KeyS', false);
        r.key('Space'); r.advance(240);
        assert.ok(r.simulation.attempt.pickupCorrection);
        assert.ok(r.simulation.attempt.cargo.y + 31.2 < 508);
        flyToDelivery(r);
        r.key('Space', false); r.advance(240);
        const result = r.simulation.attempt.result;
        assert.equal(result.status, 'success');
        assert.ok(Number.isFinite(result.metrics.FIT));
        assert.equal(result.route_quality.reference_status, 'ready');
        assert.ok(result.pickup_correction);
    }
});

function deliverSeries(r) {
    for (let slot = 1; slot <= 3; slot++) {
        r.key('Space'); r.advance(240);
        flyToDelivery(r);
        r.key('Space', false); r.advance(240);
        assert.equal(r.simulation.attempt.result.status, 'success');
        if (slot < 3) {
            assert.equal(r.nextSeries(), false);
            assert.equal(r.restart(), true);
        }
    }
}

test('a fresh keyboard session starts on EASY and proposes MEDIUM after three clean deliveries', () => {
    const r = run(ROUTE_ADAPTATION_OPTIONS);
    const s = r.simulation;
    assert.equal(s.attempt.course.config.genotype.courseLevel, 0);
    assert.deepEqual(s.attempt.course.routeObstacles.map(({ id }) => id), ['crane-beam-1', 'building-middle']);
    deliverSeries(r);
    assert.deepEqual(s.adaptation.pending.mutation, { gene: 'courseLevel', direction: 'harder', from: 0, to: 1 });
    assert.equal(r.nextSeries(), true);
    assert.equal(s.attempt.course.config.genotype.courseLevel, 1);
    assert.ok(s.attempt.course.obstacles.some(({ id }) => id === 'crane-beam-2'));
});

test('route-only keyboard series propose HARD after three clean MEDIUM deliveries and cancel to the parent', () => {
    const r = run(ROUTE_ADAPTATION_OPTIONS, null, MEDIUM_COURSE);
    const s = r.simulation;
    const parent = s.session.series.configuration;
    deliverSeries(r);
    assert.equal(r.restart(), false);
    assert.equal(s.course.config.genotype.courseLevel, 1);
    assert.deepEqual(s.adaptation.pending.mutation, { gene: 'courseLevel', direction: 'harder', from: 1, to: 2 });
    assert.equal(r.nextSeries(), true);
    assert.deepEqual(s.session.series.position_sequence, s.session.current.series[0].position_sequence);
    assert.equal(s.attempt.course.config.genotype.courseLevel, 2);
    assert.ok(s.attempt.course.obstacles.some(({ id }) => id === 'building-over-2'));
    assert.equal(r.restart(), true);
    assert.equal(s.attempt.context.attempt_number, 1);
    assert.equal(s.attempt.context.try_number, 2);
    assert.equal(r.end(), true);
    assert.deepEqual(s.configuration(), parent);
    const history = JSON.parse(s.session.exportJson()).sessions[0];
    assert.equal(history.mode, 'simulation');
    assert.equal(history.series.length, 1);
    assert.equal(history.adaptation_history.at(-1).decision, 'cancel');
    assert.ok(s.events.events.every(({ frame_id, data }) => frame_id === null && data.mode === 'simulation'));
});

test('a failed keyboard HARD series rolls back and proposes a different geometry step from the measured parent', () => {
    const r = run(ROUTE_ADAPTATION_OPTIONS, null, MEDIUM_COURSE);
    const s = r.simulation;
    deliverSeries(r);
    assert.equal(r.nextSeries(), true);
    for (let slot = 0; slot < 3; slot++) {
        r.advance(45000);
        if (slot < 2) assert.equal(r.restart(), true);
    }
    assert.equal(s.adaptation.lastDecision.decision, 'rollback');
    assert.equal(s.adaptation.lastDecision.candidate.series_id, 2);
    assert.equal(s.adaptation.lastDecision.mutation.gene, 'courseLevel');
    assert.equal(s.adaptation.last.parent.series_id, 1);
    assert.equal(s.adaptation.last.component, 'geometric');
    assert.equal(s.course.config.genotype.courseLevel, 2);
    assert.equal(r.nextSeries(), true);
    assert.equal(s.attempt.course.config.genotype.courseLevel, 1);
    assert.deepEqual(s.attempt.rules, s.session.current.series[0].configuration.rules);
});

test('combined keyboard adaptation eases a repeatedly blocked first passage', () => {
    const r = run();
    const s = r.simulation;
    for (let slot = 0; slot < 3; slot++) {
        r.key('Space'); r.advance(240);
        r.key('KeyD'); r.advance(3500); r.key('KeyD', false);
        assert.equal(s.attempt.passages.snapshot()[0].reached, true);
        r.advance(45000);
        if (slot < 2) assert.equal(r.restart(), true);
    }
    const { mode, component, mutation, component_evidence } = s.adaptation.pending;
    assert.equal(mode, 'combined');
    assert.equal(component, 'geometric');
    assert.ok(component_evidence.route.blocked_count >= 2);
    assert.deepEqual(mutation, { gene: 'firstModuleBottom', direction: 'easier', from: 90, to: 80 });
    assert.equal(r.nextSeries(), true);
    assert.equal(s.attempt.course.config.genotype.firstModuleBottom, 80);
    assert.equal(s.attempt.rules.forceMin, 20);
    assert.equal(s.attempt.zone.width, 120);
});

test('manual keyboard requests apply the same validated EASY and HARD DEV steps', () => {
    for (const [direction, level] of [['easier', 0], ['harder', 2]]) {
        const r = run(ROUTE_ADAPTATION_OPTIONS, { gene: 'courseLevel', direction }, MEDIUM_COURSE);
        const s = r.simulation;
        for (let slot = 0; slot < 3; slot++) {
            r.advance(45000);
            if (slot < 2) assert.equal(r.restart(), true);
        }
        assert.equal(s.adaptation.pending, null);
        assert.equal(r.nextSeries(), true);
        assert.equal(s.course.config.genotype.courseLevel, level);
        assert.equal(s.session.current.course_mutation.decision, 'applied');
        assert.equal(s.session.current.course_mutation.feasibility.positions.length, 3);
        assert.equal(s.attempt.physics.landingSurfaces, s.course.landingSurfaces);
        assert.equal(r.end(), true);
        assert.equal(s.course.config.genotype.courseLevel, 1);
        assert.equal(s.session.current.course_mutation.decision, 'cancelled');
    }
});

test('simulated grip takes one Q/E step per press and force-zone policy can change the target band', () => {
    const r = run(ADAPTATION_OPTIONS);
    const s = r.simulation;
    assert.equal(r.key('KeyE', true, { target: { tagName: 'INPUT' } }), false);
    r.key('KeyE'); r.key('KeyE');
    assert.equal(s.grip, 55);
    r.key('KeyE', false);
    for (let i = 0; i < 20; i++) { r.key('KeyQ'); r.key('KeyQ', false); }
    assert.equal(s.grip, 15);
    assert.equal(s.force, 0);
    r.key('Space');
    assert.equal(s.force, 15);
    r.key('Space', false);
    for (let slot = 0; slot < 3; slot++) {
        r.advance(45000);
        if (slot < 2) assert.equal(r.restart(), true);
    }
    assert.equal(s.adaptation.pending.component, 'force');
    assert.equal(r.nextSeries(), true);
    assert.equal(s.grip, 50);
    assert.equal(s.attempt.rules.forceMin, 15);
    assert.equal(s.attempt.rules.forceMax, 85);
    assert.equal(s.attempt.course.config.genotype.courseLevel, 0);
});

test('the keyboard force-zone policy also applies a zone change at identical target centers', () => {
    const r = run({ ...ADAPTATION_OPTIONS, seed: 1000 });
    const s = r.simulation;
    const center = ({ x, y, width, height }) => [x + width / 2, y + height / 2];
    const before = s.session.series.position_sequence.zones.map(center);
    for (let slot = 0; slot < 3; slot++) {
        r.advance(45000);
        if (slot < 2) assert.equal(r.restart(), true);
    }
    assert.equal(s.adaptation.pending.component, 'zone');
    assert.equal(r.nextSeries(), true);
    assert.equal(s.attempt.zone.width, 130);
    assert.deepEqual(s.session.series.position_sequence.zones.map(center), before);
    assert.equal(s.attempt.rules.forceMin, 20);
});
