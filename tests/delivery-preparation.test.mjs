import assert from 'node:assert/strict';
import test from 'node:test';
import { AttemptMetrics } from '../assets/attempt-metrics.js';
import { HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';

const pose = (changes = {}) => ({ carrying: true, inBand: true, inside: true, neutral: true, ...changes });

test('500 ms preparation splits a late interval exactly; preparation is G time but never W time', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(100, pose());
    metrics.advance(399);
    assert.equal(metrics.preparedMs, 299);
    assert.equal(metrics.windowStart, null);
    metrics.advance(973);
    assert.equal(metrics.windowStart, 600);
    assert.equal(metrics.preparedMs, 500);
    assert.equal(metrics.insideNeutralMs, 373);
    assert.equal(metrics.carryingMs, 873);
    metrics.advance(2600);
    assert.equal(metrics.result('success').G, 100);
    assert.equal(metrics.result('success').W, 100);
});

test('150 ms neutral excursion pauses preparation without erasing or adding qualifying time', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(0, pose());
    metrics.observe(200, pose({ neutral: false }));
    metrics.advance(300);
    assert.equal(metrics.preparedMs, 200);
    metrics.observe(350, pose());
    assert.equal(metrics.preparedMs, 200);
    metrics.advance(649);
    assert.equal(metrics.windowStart, null);
    metrics.advance(650);
    assert.equal(metrics.windowStart, 650);
    metrics.advance(2650);
    assert.equal(metrics.result('success').W, 100);
    assert.equal(metrics.result('success').inside_not_neutral_ms, 0);
});

test('a gap longer than 150 ms resets before reentry, even with sparse scheduler updates', () => {
    for (const subdivide of [false, true]) {
        const metrics = new AttemptMetrics();
        metrics.observe(0, pose());
        metrics.observe(200, pose({ neutral: false }));
        if (subdivide) {
            metrics.advance(350);
            assert.equal(metrics.preparedMs, 200);
            metrics.advance(351);
            assert.equal(metrics.preparedMs, 0);
        }
        metrics.observe(400, pose());
        assert.equal(metrics.preparedMs, 0);
        metrics.advance(899);
        assert.equal(metrics.windowStart, null);
        metrics.advance(900);
        assert.equal(metrics.windowStart, 900);
    }
});

test('even a brief cargo exit resets preparation immediately; neutral outside B never earns time', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(0, pose());
    metrics.observe(200, pose({ inside: false }));
    assert.equal(metrics.preparedMs, 0);
    metrics.observe(201, pose());
    metrics.advance(700);
    assert.equal(metrics.windowStart, null);
    metrics.advance(701);
    assert.equal(metrics.windowStart, 701);
});

test('many short excursions accumulate preparation; grace does not forgive excursions during W', () => {
    const metrics = new AttemptMetrics();
    for (let cycle = 0; cycle < 50; cycle++) {
        metrics.observe(cycle * 15, pose());
        metrics.observe(cycle * 15 + 10, pose({ neutral: false }));
    }
    assert.equal(metrics.windowStart, 745);
    metrics.observe(750, pose());
    metrics.advance(2745);
    assert.equal(metrics.result('success').inside_neutral_ms, 1995);
    assert.equal(metrics.result('success').inside_not_neutral_ms, 5);
    assert.equal(metrics.result('success').W, 99.75);
});

test('after preparation the fixed W window neither pauses nor restarts on neutral loss or exit', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(0, pose());
    metrics.observe(600, pose({ neutral: false }));
    metrics.observe(700, pose());
    metrics.observe(900, pose({ inside: false }));
    metrics.observe(1000, pose());
    metrics.advance(5000);
    assert.equal(metrics.windowStart, 500);
    assert.equal(metrics.result('failure').inside_not_neutral_ms, 100);
    assert.equal(metrics.result('failure').outside_zone_ms, 100);
    assert.equal(metrics.result('failure').W, 90);
});

test('duplicates add no preparation; invalid/interrupted observations never acquire scores', () => {
    const metrics = new AttemptMetrics();
    metrics.observe(100, pose());
    metrics.observe(100, pose());
    assert.equal(metrics.preparedMs, 0);
    metrics.advance(400);
    assert.equal(metrics.result('failure').W, 0);
    assert.equal(metrics.result('interrupted'), null);
    metrics.observe(450, pose({ neutral: undefined }));
    assert.equal(metrics.result('failure'), null);
});

test('attempt uses exact preparation timestamp for release, timeout and restart', () => {
    function setup() {
        const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
        const events = [];
        const attempt = new HelicopterAttempt(flight, (...args) => events.push(args));
        attempt.start(0);
        attempt.update(0, 50, true);
        attempt.update(200, 50, true);
        flight.x = 1402;
        attempt.physics.attach(200, flight.x - 47, flight.y + 337);
        attempt.update(1000, 50, true);
        return { attempt, events };
    }
    const { attempt, events } = setup();
    attempt.update(1800, 50, true); // Late scheduler observation still starts at 1500.
    assert.equal(attempt.windowStartedAt, 1500);
    assert.equal(attempt.metrics.insideNeutralMs, 300);
    assert.equal(events.find((event) => event[1] === 'phase_change' && event[2].phase === 'stabilizing')[2].window_started_at_ms, 1500);
    attempt.update(3300, 0, true);
    attempt.update(3500, 0, true);
    assert.equal(attempt.result.status, 'success');
    assert.equal(attempt.result.metrics.W, 100);
    const early = setup().attempt;
    early.update(1100, 0, true);
    early.update(1300, 0, true);
    assert.equal(early.result.reason, 'early_release');
    assert.equal(early.result.window_started_at_ms, null);
    assert.equal(early.result.metrics.W, 0);
    const timeout = setup().attempt;
    timeout.timeout(4000);
    assert.equal(timeout.windowStartedAt, 1500);
    assert.equal(timeout.result.metrics.W, 100);
    timeout.start(5000);
    assert.equal(timeout.metrics.preparedMs, 0);
    assert.equal(timeout.metrics.neutralGapSince, null);
    assert.equal(timeout.windowStartedAt, null);
});
