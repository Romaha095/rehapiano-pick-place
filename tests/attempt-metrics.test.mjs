import assert from 'node:assert/strict';
import test from 'node:test';
import { AttemptMetrics, calculateFit } from '../assets/attempt-metrics.js';
import { HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';

const state = (changes = {}) => ({ carrying: true, inBand: true, inside: false, neutral: true, ...changes });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

function setup() {
    const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
    const events = [];
    const attempt = new HelicopterAttempt(flight, (...args) => events.push(args));
    attempt.start(0);
    attempt.update(0, 50, true);
    attempt.update(200, 50, true);
    return { attempt, flight, events };
}

/** Deterministic geometry fixture, retaining real attempt confirmations and accumulator. */
function position(attempt, flight, inside) {
    flight.x = inside ? 1402 : 0;
    attempt.physics.attach(attempt.lastNow, flight.x - 47, flight.y + 337);
}

test('8 of 10 seconds gives G=80; 1.5 of 2 gives W=75; weighted FIT=88', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(0, state());
    metrics.observe(7500, state({ inside: true }));
    metrics.observe(8000, state({ inBand: false, inside: true }));
    metrics.observe(9500, state({ inBand: false, inside: true, neutral: false }));
    metrics.advance(10000);
    const result = metrics.result('success', { C: 100, E: 100, R: 100 });
    assert.deepEqual(result, { G: 80, W: 75, S: 100, C: 100, E: 100, R: 100, FIT: 88, carrying_ms: 10000,
        in_band_ms: 8000, inside_neutral_ms: 1500, inside_not_neutral_ms: 500, outside_zone_ms: 0 });
    assert.equal(calculateFit(80, 75, 100, 100), 88);
});

test('irregular subdivisions and duplicate timestamps preserve elapsed-time results', () => {
    function run(subdivide) {
        const metrics = new AttemptMetrics();
        metrics.observe(100, state({ inside: true }));
        if (subdivide) for (const time of [100, 103, 280, 281, 730, 1499]) metrics.observe(time, state({ inside: true }));
        metrics.observe(1600, state({ inBand: false, inside: true, neutral: false }));
        if (subdivide) for (const time of [1601, 2033, 2099, 2100, 2781]) metrics.observe(time, state({ inBand: false, inside: true, neutral: false }));
        metrics.advance(3100);
        return metrics.result('failure');
    }
    assert.deepEqual(run(true), run(false));
    assert.equal(run(true).G, 60);
    assert.equal(run(true).W, 50);
});

test('W clips an interval crossing its deadline and remains frozen afterwards', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(20, state({ inside: true }));
    metrics.advance(2523);
    assert.equal(metrics.result('success').W, 100);
    metrics.observe(4000, state({ inside: false }));
    metrics.advance(10000);
    assert.equal(metrics.result('failure').W, 100);
});

test('W waits for simultaneous carrying, containment and neutral; pre-window time affects G only', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(0, state({ carrying: false, inside: true }));
    metrics.observe(100, state({ inside: false }));
    metrics.observe(1000, state({ inside: true, neutral: false }));
    metrics.advance(6000);
    assert.equal(metrics.windowStart, null);
    assert.equal(metrics.result('failure').W, 0);
    assert.equal(metrics.result('failure').inside_not_neutral_ms, 0);
    metrics.observe(6000, state({ inside: true }));
    assert.equal(metrics.windowStart, null);
    metrics.advance(6500);
    assert.equal(metrics.windowStart, 6500);
    metrics.observe(8000, state({ inside: false, neutral: false }));
    metrics.observe(8400, state({ inside: true, neutral: false }));
    metrics.observe(8500, state({ inside: true }));
    metrics.advance(10000);
    const result = metrics.result('success');
    assert.equal(metrics.windowStart, 6500);
    assert.equal(result.G, 100);
    assert.equal(result.carrying_ms, 8400);
    assert.equal(result.W, 75);
    assert.equal(result.outside_zone_ms, 400);
    assert.equal(result.inside_not_neutral_ms, 100);
});

test('attempt starts after preparation in B, including when a different zone tolerance qualifies', () => {
    const { attempt, flight, events } = setup();
    position(attempt, flight, true);
    attempt.update(1000, 50, false);
    attempt.update(6000, 50, false);
    assert.equal(attempt.windowStartedAt, null);
    assert.equal(attempt.metrics.windowStart, null);
    assert.equal(attempt.phase, 'carrying');
    attempt.update(7000, 50, false, true);
    assert.equal(attempt.windowStartedAt, null);
    attempt.update(7500, 50, false, true);
    assert.equal(attempt.windowStartedAt, 7500);
    assert.equal(attempt.metrics.windowStart, 7500);
    assert.equal(attempt.phase, 'stabilizing');
    attempt.update(9000, 50, false);
    attempt.update(9300, 0, false);
    attempt.update(9500, 0, false);
    assert.equal(attempt.result.status, 'success');
    assert.equal(attempt.result.metrics.W, 75);
    assert.equal(attempt.result.metrics.inside_not_neutral_ms, 500);
    assert.equal(events.filter((event) => event[1] === 'phase_change' && event[2].phase === 'stabilizing').length, 1);
});

test('release or timeout before first neutral in B remains a valid failure with W=0 and retained G', () => {
    for (const ending of ['release', 'timeout']) {
        const { attempt, flight } = setup();
        position(attempt, flight, true);
        attempt.update(1000, 50, false);
        attempt.update(3000, 50, false);
        if (ending === 'release') {
            attempt.update(4000, 0, false);
            attempt.update(4200, 0, false);
            assert.equal(attempt.result.reason, 'early_release');
            near(attempt.result.metrics.G, 95);
        } else {
            attempt.update(45000, 50, false);
            assert.equal(attempt.result.reason, 'timeout');
            assert.equal(attempt.result.metrics.G, 100);
        }
        assert.equal(attempt.result.window_started_at_ms, null);
        assert.equal(attempt.result.window_complete, false);
        assert.equal(attempt.result.metrics.W, 0);
        assert.equal(attempt.result.metrics.S, 0);
    }
});

test('early confirmed release retains G/W; unused window is unsuccessful', () => {
    const { attempt, flight, events } = setup();
    position(attempt, flight, true);
    attempt.update(1000, 50, true);
    attempt.update(2300, 0, true);
    attempt.update(2500, 0, true);
    assert.equal(attempt.result.reason, 'early_release');
    near(attempt.result.metrics.G, 100 * 2100 / 2300);
    assert.equal(attempt.result.metrics.W, 50);
    assert.equal(attempt.result.metrics.inside_not_neutral_ms, 0);
    assert.equal(attempt.result.metrics.outside_zone_ms, 0);
    assert.equal(attempt.result.metrics.S, 0);
    const snapshot = structuredClone(attempt.result);
    attempt.update(9000, 50, true);
    attempt.advanceVisual(9000);
    assert.deepEqual(attempt.result, snapshot);
    assert.deepEqual(events.find((event) => event[1] === 'round_end')[2].metrics, snapshot.metrics);
});

test('exit/reentry never restarts W; containment and neutral must hold simultaneously', () => {
    const { attempt, flight } = setup();
    position(attempt, flight, true);
    attempt.update(1000, 50, true);
    position(attempt, flight, false);
    attempt.update(1500, 50, true);
    position(attempt, flight, true);
    attempt.update(2000, 50, false);
    attempt.update(2500, 50, true);
    attempt.update(3300, 0, true);
    attempt.update(3500, 0, true);
    assert.equal(attempt.windowStartedAt, 1500);
    assert.equal(attempt.result.status, 'success');
    assert.equal(attempt.result.metrics.W, 50);
    assert.equal(attempt.result.metrics.inside_not_neutral_ms, 500);
    assert.equal(attempt.result.metrics.outside_zone_ms, 500);
    assert.equal(attempt.result.metrics.S, 100);
});

test('explicit timeout is a valid failure retaining G/W; disabled deadline is supported', () => {
    const { attempt, flight } = setup();
    position(attempt, flight, true);
    attempt.update(1000, 50, true);
    attempt.update(2500, 90, false);
    attempt.timeout(3000);
    assert.equal(attempt.result.reason, 'timeout');
    near(attempt.result.metrics.G, 100 * 2300 / 2800);
    assert.equal(attempt.result.metrics.W, 50);
    assert.equal(attempt.result.metrics.S, 0);
    const other = setup().attempt;
    other.timeoutMs = null;
    other.update(120000, 50, true);
    assert.equal(other.active, true);
    other.timeout(120000);
    assert.equal(other.result.metrics.G, 100);
    assert.equal(other.result.metrics.W, 0);
});

test('reliable timeout without pickup gives zero; zero-duration transfer is unavailable', () => {
    const { attempt } = setup();
    attempt.start(500);
    attempt.update(500, 20, true);
    attempt.timeout(5000);
    assert.equal(attempt.result.metrics.G, 0);
    assert.equal(attempt.result.metrics.W, 0);
    const zero = setup().attempt;
    zero.timeout(200);
    assert.equal(zero.result.status, 'invalid');
    assert.equal(zero.result.metrics, null);
});

test('invalid data/time/neutral/position and interruption produce no zero scores', () => {
    for (const [time, force, neutral] of [[300, NaN, true], [300, Infinity, true],
        [NaN, 50, true], [199, 50, true], [300, 50, undefined], [300, 50, 0]]) {
        const { attempt } = setup();
        attempt.update(time, force, neutral);
        assert.equal(attempt.result.status, 'invalid');
        assert.equal(attempt.result.metrics, null);
    }
    for (const reason of ['signal_lost', 'invalid_input', 'focus_lost', 'restart']) {
        const { attempt } = setup();
        attempt.update(300, 50, true);
        attempt.interrupt(reason, 400);
        assert.equal(attempt.result.metrics, null);
    }
    const { attempt, flight } = setup();
    flight.x = NaN;
    attempt.update(300, 50, true);
    assert.equal(attempt.result.status, 'invalid');
    assert.equal(attempt.result.metrics, null);
    for (const bad of [null, undefined, NaN, Infinity, -1, 101]) assert.equal(calculateFit(bad, 75, 100), null);
    const metrics = new AttemptMetrics();
    metrics.observe(100, state());
    metrics.advance(99);
    assert.equal(metrics.result('failure'), null);
});

test('restart preserves the previous snapshot and resets all metric accumulators', () => {
    const { attempt } = setup();
    attempt.timeout(1000);
    const previous = structuredClone(attempt.result);
    attempt.start(1100);
    attempt.update(1100, 20, true);
    attempt.timeout(2000);
    assert.deepEqual(attempt.records[0], previous);
    assert.equal(attempt.result.metrics.G, 0);
    assert.equal(attempt.result.metrics.carrying_ms, 0);
});

test('configured deadline clips late scheduling and takes precedence over release at the boundary', () => {
    for (const now of [3000, 3157]) {
        const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
        const attempt = new HelicopterAttempt(flight, () => {}, { timeoutMs: 3000 });
        attempt.start(0);
        attempt.update(0, 50, true);
        attempt.update(200, 50, true);
        position(attempt, flight, true);
        attempt.update(1000, 50, true);
        attempt.update(2800, 0, true);
        attempt.update(now, 0, true);
        assert.equal(attempt.result.reason, 'timeout');
        assert.equal(attempt.result.elapsed_ms, 3000);
        assert.equal(attempt.result.metrics.carrying_ms, 2800);
        assert.equal(attempt.result.metrics.W, 75);
        assert.equal(attempt.result.metrics.S, 0);
        near(attempt.result.metrics.G, 100 * 2600 / 2800);
    }
});

test('G freezes at the exact W deadline, including a late observation', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(0, state());
    metrics.observe(1000, state({ inside: true }));
    metrics.observe(2500, state({ inside: true, inBand: false, neutral: false }));
    metrics.advance(5000); // Preparation completes at 1500; measurement stops at 3500.
    const frozen = metrics.result('failure');
    assert.equal(frozen.carrying_ms, 3500);
    assert.equal(frozen.in_band_ms, 2500);
    near(frozen.G, 100 * 2500 / 3500);
    assert.equal(frozen.W, 50);
    metrics.observe(6000, state({ inside: false, inBand: false, neutral: false }));
    metrics.advance(7000);
    assert.deepEqual(metrics.result('failure'), frozen);
    metrics.observe(8000, state({ inside: true }));
    metrics.advance(9000);
    assert.deepEqual(metrics.result('failure'), frozen);
});

test('G stays frozen while force drops for confirmed release after W', () => {
    const { attempt, flight } = setup();
    position(attempt, flight, true);
    attempt.update(1000, 50, true);
    attempt.update(2500, 90, true);
    attempt.update(4200, 0, true);
    const beforeRelease = attempt.metrics.result('success', attempt.route.scores());
    attempt.update(4400, 0, true);
    assert.equal(attempt.result.status, 'success');
    assert.equal(attempt.result.metrics.carrying_ms, 3300);
    near(attempt.result.metrics.G, 100 * 2300 / 3300);
    assert.equal(attempt.result.metrics.W, 100);
    assert.deepEqual(attempt.result.metrics, beforeRelease);
});
