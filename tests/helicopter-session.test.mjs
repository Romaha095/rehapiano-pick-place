import assert from 'node:assert/strict';
import test from 'node:test';
import { HelicopterSession, calculateSeriesMetrics, POSITION_OFFSETS, SERIES_LENGTH } from '../assets/helicopter-session.js';
import { calculateFit } from '../assets/attempt-metrics.js';

const configuration = () => ({ mode: 'device', hand: 'left', rules: { forceMin: 20, forceMax: 80 },
    zone: { x: 1295, y: 408, width: 120, height: 120 }, flight: { max_speed: 240 } });
const result = (id, status = 'success', G = 80, W = 75) => ({ attempt_id: id, status,
    reason: status === 'success' ? 'delivered' : status === 'failure' ? 'timeout' : 'signal_lost',
    elapsed_ms: id * 1000, metrics: ['success', 'failure'].includes(status)
        ? { G, W, C: 100, E: 100, R: 100, S: status === 'success' ? 100 : 0, FIT: calculateFit(G, W, status === 'success' ? 100 : 0, 100) } : null });

function setup() {
    const events = [];
    const session = new HelicopterSession((type, data) => events.push({ type, data }));
    const config = configuration();
    assert.equal(session.start(0, config), true);
    let id = 0;
    let now = 1;
    const begin = () => session.beginAttempt(now++, ++id, config, 100 + id);
    const finish = (status = 'success', G = 80, W = 75) => {
        const r = result(id, status, G, W);
        assert.equal(session.recordAttempt(r, now++, 200 + id), true);
        return r;
    };
    const complete = () => { for (let i = 0; i < SERIES_LENGTH; i++) { begin(); finish(); } };
    return { session, events, config, begin, finish, complete, now: () => now };
}

test('mixed success/failure series uses arithmetic G/W means and delivery fraction S', () => {
    const { session, begin, finish, events } = setup();
    const input = [['success', 100, 100], ['failure', 80, 50], ['success', 0, 0]];
    input.forEach(([status, g, w], i) => {
        const plan = begin();
        assert.equal(plan.attempt_number, i + 1);
        assert.equal(plan.zone.x, 1295 + POSITION_OFFSETS[i]);
        finish(status, g, w);
        assert.equal(session.validCount, i + 1);
        if (i < SERIES_LENGTH - 1) assert.equal(session.series.metrics, null);
    });
    assert.equal(session.series.status, 'complete');
    assert.deepEqual(session.series.metrics, { G: 60, W: 50, C: 100, E: 100, R: 100, S: 200 / 3, FIT: calculateFit(60, 50, 200 / 3, 100), successful_deliveries: 2 });
    assert.equal(session.canStartAttempt, false);
    assert.equal(session.active, true);
    assert.equal(events.filter((e) => e.data.phase === 'series_complete').length, 1);
    assert.equal(events.some((e) => e.type === 'game_end'), false);
});

test('invalid retry preserves slot, zone, configuration and all reasons; records cannot be overwritten', () => {
    const { session, config, begin, finish } = setup();
    const first = begin();
    finish('invalid');
    assert.equal(session.validCount, 0);
    assert.equal(session.current.invalid_attempts.length, 1);
    assert.equal(session.current.invalid_attempts[0].reason, 'signal_lost');
    assert.equal(session.current.invalid_attempts[0].metrics, null);
    const retry = begin();
    assert.equal(retry.attempt_number, first.attempt_number);
    assert.equal(retry.try_number, 2);
    assert.deepEqual(retry.zone, first.zone);
    assert.deepEqual(retry.configuration, first.configuration);
    finish('failure', 37, 12);
    assert.equal(session.validCount, 1);
    assert.equal(session.current.attempts.length, 2);
    assert.equal(session.current.attempts[1].metrics.G, 37);
    assert.equal(session.current.attempts[1].frame_id, 202);
    assert.equal(session.recordAttempt(result(2), 10), false);
    assert.throws(() => { session.series.configuration.rules.forceMin = 0; }, TypeError);
    assert.throws(() => { session.current.invalid_attempts[0].reason = 'changed'; }, TypeError);
    config.rules.forceMin = 5;
    assert.equal(session.beginAttempt(11, 3, config), null);
    assert.equal(session.series.configuration.rules.forceMin, 20);
});

test('interruption retries the same slot; ending a partial series never creates a completed-series score', () => {
    const { session, begin, finish, now } = setup();
    begin(); finish();
    const active = begin();
    assert.equal(session.end(now()), false, 'An active attempt must first be recorded as interrupted');
    finish('interrupted');
    assert.equal(session.validCount, 1);
    const retry = begin();
    assert.equal(retry.attempt_number, active.attempt_number);
    assert.deepEqual(retry.zone, active.zone);
    finish('interrupted');
    assert.equal(session.end(now(), 'user_end'), true);
    assert.equal(session.series, null);
    assert.equal(session.current, null);
    assert.equal(session.sessions.length, 0);
    assert.equal(session.end(now()), false);
});

test('next series is explicit and repeats the exact predeclared position sequence', () => {
    const { session, config, begin, finish, complete, now } = setup();
    assert.equal(session.nextSeries(0, config), false);
    complete();
    const first = session.series;
    assert.equal(session.beginAttempt(now(), 6, config), null);
    assert.equal(session.nextSeries(now(), config), true);
    assert.equal(session.series.series_id, 2);
    assert.deepEqual(session.series.position_sequence, first.position_sequence);
    begin(); finish('failure');
    assert.equal(session.current.attempts.length, 4);
    assert.deepEqual(session.current.series[0], first);
    session.end(now());
    assert.equal(session.current.series[0].status, 'complete');
    assert.equal(session.current.series.length, 1);
    assert.equal(session.current.attempts.length, 3);
    const completed = session.current;
    session.start(now(), config);
    session.end(now());
    assert.equal(session.current, null);
    assert.equal(session.sessions.length, 1);
    assert.deepEqual(session.sessions[0], completed);
});

test('changing configuration is possible only between completed series, not through a retry', () => {
    const { session, config, begin, finish, complete, now } = setup();
    begin(); finish();
    const changed = structuredClone(config);
    changed.zone.width = 100;
    assert.equal(session.beginAttempt(now(), 2, changed), null);
    assert.equal(session.nextSeries(now(), changed), false);
    for (let i = 1; i < SERIES_LENGTH; i++) { begin(); finish(); }
    assert.equal(session.nextSeries(now(), changed), true);
    assert.equal(session.series.configuration.zone.width, 100);
    assert.equal(session.current.series[0].configuration.zone.width, 120);
    assert.equal(session.current.adaptation_history.length, 0);
});

test('new sessions retain all prior series/attempts; end after a complete series is distinct from early end', () => {
    const { session, config, complete, now } = setup();
    complete();
    assert.equal(session.end(now()), true);
    assert.equal(session.current.completion, 'after_complete_series');
    const previous = session.current;
    const nextConfig = { ...config, hand: 'right' };
    assert.equal(session.start(now(), nextConfig), true);
    assert.equal(session.current.session_id, 2);
    assert.equal(session.series.series_id, 1);
    assert.equal(session.validCount, 0);
    assert.deepEqual(session.sessions[0], previous);
    session.end(now());
    const json = JSON.parse(session.exportJson());
    assert.equal(json.sessions.length, 1);
    assert.equal(json.sessions[0].series[0].metrics.FIT, 88);
    assert.equal(session.current, null);
    assert.equal(json.active_attempt, null);
});

test('incomplete/invalid metrics cannot become zeros or completed-series performance', () => {
    const { session, config } = setup();
    assert.equal(calculateSeriesMetrics([]), null);
    assert.equal(calculateSeriesMetrics([result(1)]), null);
    assert.equal(calculateSeriesMetrics(Array.from({ length: SERIES_LENGTH }, (_, i) => result(i, 'invalid'))), null);
    assert.equal(calculateSeriesMetrics(Array.from({ length: SERIES_LENGTH + 1 }, (_, i) => result(i))), null);
    for (const bad of [null, { G: NaN, W: 70, S: 100, FIT: 80 }, { G: 80, W: 75, S: 100, FIT: 0 }]) {
        const id = session.current.attempts.length + 1;
        session.beginAttempt(id * 2, id, config);
        session.recordAttempt({ ...result(id), metrics: bad }, id * 2 + 1);
    }
    assert.equal(session.validCount, 0);
    assert.equal(session.current.invalid_attempts.length, 3);
    assert.equal(session.current.invalid_attempts[0].reason, 'invalid_metrics');
    assert.equal(session.series.metrics, null);
});

test('invalid start configuration and out-of-order transitions do not advance the lifecycle', () => {
    const session = new HelicopterSession();
    assert.equal(session.start(NaN, configuration()), false);
    assert.equal(session.start(0, { ...configuration(), zone: { x: NaN } }), false);
    assert.equal(session.current, null);
    const config = configuration();
    session.start(100, config);
    assert.equal(session.beginAttempt(99, 1, config), null);
    session.beginAttempt(100, 1, config);
    assert.equal(session.beginAttempt(101, 2, config), null);
    session.recordAttempt(result(1), NaN);
    assert.equal(session.current.invalid_attempts[0].reason, 'invalid_time');
    assert.equal(session.validCount, 0);
    assert.equal(session.nextSeries(101, { ...config, hand: 'right' }), false);
});
