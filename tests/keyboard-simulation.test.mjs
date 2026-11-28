import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.window = { location: { search: '' } };
const { KeyboardSimulation } = await import('../assets/keyboard-simulation.js');

function run() {
    const simulation = new KeyboardSimulation();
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
        restart() { simulation.start(now); },
    };
}

test('keyboard delivers cargo through real physics and metrics, without device frames or series', () => {
    const r = run();
    const s = r.simulation;
    r.key('Space');
    r.advance(240);
    assert.equal(s.attempt.phase, 'carrying');
    r.key('KeyW');
    r.advance(900);
    r.key('KeyW', false);
    r.key('KeyD');
    r.advance(3660);
    r.key('KeyD', false);
    r.key('KeyS');
    r.advance(900);
    r.key('KeyS', false);
    r.key('KeyD');
    r.advance(2140);
    r.key('KeyD', false);
    r.advance(4000);
    assert.equal(s.attempt.inside(), true);
    assert.equal(s.attempt.windowComplete, true);
    r.key('Space', false);
    r.advance(240);
    assert.equal(s.attempt.result.status, 'success');
    assert.equal(s.attempt.result.mode, 'simulation');
    assert.equal(s.attempt.result.hand, null);
    assert.equal(s.attempt.result.metrics.G, 100);
    assert.equal(s.attempt.result.metrics.W, 100);
    const metrics = s.attempt.result.metrics;
    assert.ok(metrics.R > 0 && metrics.R <= 100);
    assert.ok(metrics.E > 0 && metrics.E <= 100);
    assert.ok(Math.abs(metrics.FIT - (0.8 * (metrics.G + metrics.W + metrics.R) / 3 + 0.2 * metrics.S)) < 1e-7);
    assert.ok(s.attempt.result.route_quality.reference_length > 0);
    assert.ok(s.attempt.result.route_quality.path_length > 0);
    assert.doesNotThrow(() => structuredClone(s.attempt.result));
    assert.equal(s.events.events.filter((event) => event.data.phase === 'route_arrival').length, 1);
    assert.equal(s.flight.running, false);
    assert.equal(s.session, undefined);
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
    assert.equal(s.flight.y, 0);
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
    r.key('KeyW'); r.advance(900); r.key('KeyW', false);
    r.key('KeyD'); r.advance(3660); r.key('KeyD', false);
    r.key('KeyS'); r.advance(900); r.key('KeyS', false);
    r.key('KeyD'); r.advance(2140); r.key('KeyD', false);
    r.advance(4000);
    r.key('Space', false); r.advance(240);
    const result = r.simulation.attempt.result;
    assert.equal(result.status, 'success');
    assert.ok(Number.isFinite(result.metrics.FIT));
    assert.equal(result.route_quality.reference_status, 'ready');
});

test('low but permitted pickups no longer spawn in the roof or invalidate an otherwise completed transfer', () => {
    for (const downMs of [100, 150]) {
        const r = run();
        r.key('KeyS'); r.advance(downMs); r.key('KeyS', false);
        r.key('Space'); r.advance(240);
        assert.ok(r.simulation.attempt.pickupCorrection);
        assert.ok(r.simulation.attempt.cargo.y + 24 < 508);
        r.key('KeyW'); r.advance(900); r.key('KeyW', false);
        r.key('KeyD'); r.advance(3660); r.key('KeyD', false);
        r.key('KeyS'); r.advance(900); r.key('KeyS', false);
        r.key('KeyD'); r.advance(2140); r.key('KeyD', false);
        r.advance(4000);
        r.key('Space', false); r.advance(240);
        const result = r.simulation.attempt.result;
        assert.equal(result.status, 'success');
        assert.ok(Number.isFinite(result.metrics.FIT));
        assert.equal(result.route_quality.reference_status, 'ready');
        assert.ok(result.pickup_correction);
    }
});
