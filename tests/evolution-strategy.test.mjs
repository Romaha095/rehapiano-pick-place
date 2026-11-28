import assert from 'node:assert/strict';
import test from 'node:test';
import { EvolutionStrategy, fitnessDistance } from '../assets/evolution-strategy.js';
import { HelicopterSession, SERIES_LENGTH } from '../assets/helicopter-session.js';
import { calculateFit } from '../assets/attempt-metrics.js';
import { ADAPTATION_OPTIONS } from '../assets/adaptation-settings.js';

const configuration = () => ({ mode: 'device', hand: 'left', rules: { forceMin: 20, forceMax: 80 },
    zone: { x: 1295, y: 408, width: 120, height: 120 }, flight: { max_speed: 240 } });

/** Build completed records through the real series lifecycle, without fabricating aggregates. */
function fixture(config = configuration(), options = { ...ADAPTATION_OPTIONS, seed: 1 }) {
    const session = new HelicopterSession();
    const controller = new EvolutionStrategy(options);
    let now = 0;
    let id = 0;
    session.start(now++, config);
    const finish = (g, w, status = 'success') => {
        const context = session.beginAttempt(now++, ++id, session.series.configuration);
        assert.ok(context);
        const S = status === 'success' ? 100 : 0;
        const R = (g + w) / 2;
        session.recordAttempt({ attempt_id: id, status, metrics: { G: g, W: w, C: R, E: R, R, S, FIT: calculateFit(g, w, S, R) } }, now++);
    };
    const complete = (g, w, status = 'success') => {
        for (let i = session.validCount; i < SERIES_LENGTH; i++) finish(g, w, status);
        return session.series;
    };
    const next = (config) => assert.equal(session.nextSeries(now++, config), true);
    return { session, controller, complete, finish, next };
}

test('D and proposal boundaries include 70 and 85 in the unchanged interval', () => {
    for (const invalid of [NaN, Infinity, -1, 101]) assert.equal(fitnessDistance(invalid), null);
    assert.deepEqual([0, 69, 70, 75, 80, 85, 100].map(fitnessDistance), [70, 1, 0, 0, 0, 5, 20]);
    for (const fit of [69.9, 70, 80, 85, 85.1]) {
        const f = fixture();
        const g = (fit - 20) / 0.8;
        const outcome = f.controller.complete(f.complete(g, g));
        assert.equal(outcome.record.decision, fit < 70 || fit > 85 ? 'propose' : 'keep');
        assert.equal(outcome.record.direction, fit < 70 ? 'easier' : fit > 85 ? 'harder' : null);
    }
});

test('difference >=10 selects stronger for harder and weaker for easier, in both directions', () => {
    for (const [g, w, component, direction] of [[100, 90, 'force', 'harder'], [90, 100, 'zone', 'harder'],
        [20, 30, 'force', 'easier'], [30, 20, 'zone', 'easier']]) {
        const f = fixture();
        const r = f.controller.complete(f.complete(g, w)).record;
        assert.equal(r.component, component);
        assert.equal(r.direction, direction);
        const parent = r.parent.configuration;
        const expected = structuredClone(parent);
        if (component === 'force') {
            expected.rules.forceMin += direction === 'harder' ? 5 : -5;
            expected.rules.forceMax -= direction === 'harder' ? 5 : -5;
        } else {
            expected.zone.width += direction === 'harder' ? -10 : 10;
            expected.zone.height += direction === 'harder' ? -10 : 10;
            expected.zone.x += direction === 'harder' ? 5 : -5;
            expected.zone.y += direction === 'harder' ? 5 : -5;
        }
        assert.deepEqual(r.candidate_configuration, expected);
    }
});

test('random selection replays with the same seed and records before/after RNG states', () => {
    const choices = [];
    for (const seed of [1, 1, 1000]) {
        const f = fixture(configuration(), { ...ADAPTATION_OPTIONS, seed });
        const r = f.controller.complete(f.complete(100, 100)).record;
        assert.equal(r.seed_state, seed);
        assert.ok(Number.isInteger(r.random_state_after));
        choices.push(r.component);
    }
    assert.deepEqual(choices, ['force', 'force', 'zone']);
    const near = fixture(configuration(), { ...ADAPTATION_OPTIONS, seed: 1000 });
    assert.equal(near.controller.complete(near.complete(100, 90.001)).record.component, 'zone');
});

test('bounds clamp the final step, try the other parameter, and retain when both are exhausted', () => {
    for (const width of [25, 20]) {
        const config = configuration();
        config.rules = { forceMin: 50 - width / 2, forceMax: 50 + width / 2 };
        const f = fixture(config);
        const r = f.controller.complete(f.complete(100, 90)).record;
        assert.equal(r.component, width === 25 ? 'force' : 'zone');
        assert.equal(r.candidate_configuration.rules.forceMax - r.candidate_configuration.rules.forceMin, 20);
        if (width === 20) assert.equal(r.reason, 'alternate_at_bound');
    }
    for (const harder of [true, false]) {
        const config = configuration();
        config.rules = harder ? { forceMin: 40, forceMax: 60 } : { forceMin: 10, forceMax: 90 };
        Object.assign(config.zone, { width: harder ? 80 : 160, height: harder ? 80 : 160 });
        const f = fixture(config);
        const outcome = f.controller.complete(f.complete(harder ? 100 : 10, harder ? 100 : 10));
        assert.equal(outcome.record.reason, 'bounds');
        assert.deepEqual(outcome.configuration, config);
    }
});

test('harder FIT>=70 accepts; easier requires strict D improvement; harder FIT<70 rolls back', () => {
    for (const [parentFit, candidateFit, reason, decision] of [[90, 80, 'adequate', 'accept'],
        [100, 70, 'adequate', 'accept'], [90, 85, 'adequate', 'accept'], [90, 90, 'still_easy', 'accept'], [90, 95, 'still_easy', 'accept'], [100, 69, 'harder_below_70', 'rollback'],
        [60, 65, 'improved', 'accept'], [30, 100, 'improved', 'accept'], [60, 75, 'improved', 'accept'], [60, 90, 'tie', 'rollback'], [60, 95, 'worse', 'rollback']]) {
        const f = fixture();
        const parent = f.complete((parentFit - 20) / 0.8, (parentFit - 20) / 0.8);
        const proposal = f.controller.complete(parent);
        f.next(proposal.configuration);
        const candidate = f.complete((candidateFit - 20) / 0.8, (candidateFit - 20) / 0.8);
        const outcome = f.controller.complete(candidate);
        assert.equal(outcome.record.decision, decision);
        assert.equal(outcome.record.reason, reason);
        assert.deepEqual(outcome.selected_configuration, decision === 'accept' ? candidate.configuration : parent.configuration);
        assert.deepEqual(outcome.record.parent, parent);
        assert.deepEqual(outcome.record.candidate, candidate);
        assert.deepEqual(outcome.next_record.parent, decision === 'accept' ? candidate : parent);
        assert.deepEqual(outcome.configuration, outcome.next_record.candidate_configuration || outcome.selected_configuration);
        assert.equal(outcome.next_record.decided_at_ms, candidate.ended_at_ms);
        const winnerFit = decision === 'accept' ? candidateFit : parentFit;
        assert.equal(outcome.next_record.decision, winnerFit >= 70 && winnerFit <= 85 ? 'keep' : 'propose');
        if (winnerFit >= 70 && winnerFit <= 85) assert.equal(f.controller.pending, null);
        assert.equal(f.controller.complete(candidate), null, 'A series is processed once');
    }
});

test('incomplete, unreliable, changed-position or changed-mode series never consume a candidate', () => {
    const f = fixture();
    assert.equal(f.controller.complete(null), null);
    assert.equal(f.controller.complete({ status: 'complete', valid_attempts: [null] }), null);
    f.finish(100, 100);
    assert.equal(f.controller.complete(f.session.series), null);
    const proposal = f.controller.complete(f.complete(100, 100));
    f.next(proposal.configuration);
    f.finish(80, 80);
    assert.equal(f.controller.complete(f.session.series), null);
    assert.ok(f.controller.pending);
    const candidate = f.complete(80, 80);
    for (const tamper of [
        (s) => { s.metrics.FIT = 75; },
        (s) => { s.valid_attempts.pop(); },
        (s) => { s.valid_attempts[0].counted = false; },
        (s) => { s.configuration.mode = 'simulation'; },
        (s) => { s.position_sequence.zones[0].x++; s.valid_attempts[0].zone.x++; },
    ]) {
        const bad = structuredClone(candidate);
        tamper(bad);
        assert.equal(f.controller.complete(bad), null);
        assert.ok(f.controller.pending);
    }
    assert.equal(f.controller.complete(candidate).record.decision, 'accept');
});

test('zone candidates preserve all three centers; invalid retries reuse the same candidate slot', () => {
    const f = fixture();
    const parent = f.complete(90, 100);
    const proposal = f.controller.complete(parent);
    f.next(proposal.configuration);
    const context = f.session.beginAttempt(100, 100, proposal.configuration);
    f.session.recordAttempt({ attempt_id: 100, status: 'invalid', metrics: null }, 101);
    const retry = f.session.beginAttempt(102, 101, proposal.configuration);
    assert.deepEqual(retry.zone, context.zone);
    f.session.recordAttempt({ attempt_id: 101, status: 'interrupted', metrics: null }, 103);
    const centers = (s) => s.position_sequence.zones.map((z) => [z.x + z.width / 2, z.y + z.height / 2]);
    assert.deepEqual(centers(parent), centers(f.session.series));
    assert.equal(f.session.validCount, 0);
});

test('missing/unagreed mode settings prevent mutation; cancellation restores parent without comparing FIT', () => {
    const f = fixture(configuration(), {});
    assert.equal(f.controller.complete(f.complete(100, 100)).record.reason, 'settings_required');
    const g = fixture();
    const proposal = g.controller.complete(g.complete(100, 100));
    g.next(proposal.configuration);
    g.finish(100, 100);
    const cancellation = g.controller.cancel(100);
    assert.equal(cancellation.record.decision, 'cancel');
    assert.equal(cancellation.record.candidate, null);
    assert.deepEqual(cancellation.configuration, proposal.record.parent.configuration);
    assert.equal(g.controller.pending, null);
});

test('97 -> 100 accepts the harder candidate and immediately proposes from it, without a parent replay', () => {
    const f = fixture(configuration(), { ...ADAPTATION_OPTIONS, seed: 1001 });
    const parent = f.complete(92.5, 100); // FIT 97, seeded zone selection.
    const first = f.controller.complete(parent);
    assert.equal(first.configuration.zone.width, 110);
    f.next(first.configuration);
    const candidate = f.complete(100, 100);
    const second = f.controller.complete(candidate);
    assert.equal(second.record.decision, 'accept');
    assert.equal(second.record.reason, 'still_easy');
    assert.equal(second.record.parent_distance, 17);
    assert.equal(second.record.candidate_distance, 20);
    assert.deepEqual(f.controller.pending.parent, candidate);
    assert.equal(second.next_record.decision, 'propose');
    assert.notDeepEqual(second.configuration, candidate.configuration);
    assert.equal(second.configuration.zone.width, 110);
    assert.equal(second.configuration.rules.forceMin, 25);
    f.next(second.configuration);
    const target = f.complete(68.75, 68.75); // FIT 75.
    const third = f.controller.complete(target);
    assert.equal(third.record.decision, 'accept');
    assert.equal(third.next_record.reason, 'hold');
    assert.equal(f.controller.pending, null);
    assert.deepEqual(third.configuration, target.configuration);
    assert.equal(f.session.current.series.length, 3, 'Only initial parent and two candidate series');
});

test('rejection immediately mutates the retained parent; ending after acceptance preserves the new parent', () => {
    const f = fixture();
    const parent = f.complete(100, 100);
    const first = f.controller.complete(parent);
    f.next(first.configuration);
    const rejected = f.complete(61.25, 61.25); // FIT 69.
    const second = f.controller.complete(rejected);
    assert.equal(second.record.reason, 'harder_below_70');
    assert.equal(second.next_record.decision, 'propose');
    assert.deepEqual(f.controller.pending.parent, parent);
    f.next(second.configuration);
    const accepted = f.complete(100, 100);
    const third = f.controller.complete(accepted);
    assert.equal(third.record.decision, 'accept');
    assert.deepEqual(third.next_record.parent, accepted);
    const cancel = f.controller.cancel(accepted.ended_at_ms + 1);
    assert.deepEqual(cancel.configuration, accepted.configuration);
    assert.notDeepEqual(cancel.configuration, parent.configuration);
});

test('accepted harder candidate at both lower size bounds stays there without another mutation', () => {
    const config = configuration();
    config.rules = { forceMin: 35, forceMax: 65 };
    Object.assign(config.zone, { width: 80, height: 80 });
    const f = fixture(config);
    const proposal = f.controller.complete(f.complete(100, 90));
    f.next(proposal.configuration);
    const candidate = f.complete(100, 100);
    const outcome = f.controller.complete(candidate);
    assert.equal(outcome.record.decision, 'accept');
    assert.equal(outcome.next_record.reason, 'bounds');
    assert.equal(f.controller.pending, null);
    assert.deepEqual(outcome.configuration, candidate.configuration);
});

test('default seed uses session entropy while explicit seeds replay without consuming entropy', (t) => {
    const seeds = [1, 1000];
    let draws = 0;
    t.mock.method(globalThis.crypto, 'getRandomValues', (values) => {
        assert.ok(values instanceof Uint32Array);
        values[0] = seeds[draws++];
        return values;
    });
    const first = new EvolutionStrategy(ADAPTATION_OPTIONS);
    const second = new EvolutionStrategy(ADAPTATION_OPTIONS);
    assert.equal(first.initialSeed, 1);
    assert.equal(second.initialSeed, 1000);
    const replay = new EvolutionStrategy({ ...ADAPTATION_OPTIONS, seed: second.initialSeed });
    for (let i = 0; i < 10; i++) assert.equal(second.randomComponent(), replay.randomComponent());
    assert.equal(draws, 2);
    assert.equal(new EvolutionStrategy({ seed: 0 }).initialSeed, 0);
    assert.equal(draws, 2);
});
