import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBINED_ADAPTATION_OPTIONS } from '../assets/adaptation-settings.js';
import { calculateFit } from '../assets/attempt-metrics.js';
import { buildCourse, MEDIUM_GENOTYPE } from '../assets/course-geometry.js';
import { EvolutionStrategy } from '../assets/evolution-strategy.js';
import { CARGO_RULES } from '../assets/helicopter-attempt.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { HelicopterSession } from '../assets/helicopter-session.js';
import { emptyPassageContacts } from '../assets/passage-contacts.js';

const repeat = (value) => [value, value, value];

/** Feed scored fixtures through the real series snapshots and the combined controller. */
function fixture({ seed = 1, hand = 'left', genotype = {}, rules = {}, width = 120, timeout = 45000 } = {}) {
    const strategy = new EvolutionStrategy({ ...COMBINED_ADAPTATION_OPTIONS, seed });
    const course = buildCourse({ ...MEDIUM_GENOTYPE, ...genotype });
    const flight = new HelicopterFlight({ scene: course.scene, maxSpeed: 276, verticalMaxSpeed: 240, staleMs: 500 });
    const delta = width - course.defaultZone.width;
    const configuration = { mode: 'device', hand, rules: { ...CARGO_RULES, ...rules }, course_config: course.config,
        obstacles: course.obstacles, zone: { x: course.defaultZone.x - delta / 2, y: course.defaultZone.y - delta / 2,
            width, height: width }, timeout_ms: timeout,
        flight: { max_speed: 276, vertical_max_speed: 240, stale_ms: 500, bounds: flight.bounds } };
    const session = new HelicopterSession();
    let id = 0;
    let now = 0;
    assert.ok(session.start(now++, configuration));

    function finish({ G = 100, R = 100, C = R, reachedB = true, pickedUp = true, blocked = false,
        neutral = 2000, tilt = 0, outside = 0, window = reachedB, delivered = window, passageQuality = 100 } = {}) {
        const config = session.series.configuration;
        assert.ok(session.beginAttempt(now++, ++id, config));
        assert.ok(!delivered || reachedB && window);
        if (!window) neutral = tilt = outside = 0;
        if (!pickedUp) G = 0;
        if (!reachedB) R = 0;
        const W = 100 * neutral / CARGO_RULES.stabilizationMs;
        const S = delivered ? 100 : 0;
        const obstacles = config.obstacles.filter(({ role }) => role === 'route_obstacle');
        const passages = obstacles.map(({ id: obstacle_id, expectedRoute }) => {
            const hit = blocked && obstacle_id === 'crane-beam-1';
            const reached = reachedB || hit;
            const completed_expected = reachedB;
            return { obstacle_id, expected_route: expectedRoute ?? 'above', reached, completed_expected,
                unfinished: hit ? 1 : 0, Q: reached ? completed_expected ? passageQuality : 0 : null,
                collisions: emptyPassageContacts() };
        });
        assert.ok(session.recordAttempt({ attempt_id: id, status: delivered ? 'success' : 'failure',
            route_quality: { picked_up: pickedUp, first_arrival_at_ms: reachedB ? now : null },
            window_started_at_ms: window ? now : null, obstacle_passages: passages,
            metrics: { G, W, R, C: pickedUp ? C : null, E: R, S, FIT: calculateFit(G, W, S, R),
                carrying_ms: pickedUp ? 8000 : 0, inside_neutral_ms: neutral, outside_zone_ms: outside,
                inside_not_neutral_ms: tilt } }, now++));
    }
    function measure(attempts) {
        for (const attempt of attempts) finish(attempt);
        return strategy.complete(session.series);
    }
    const next = (config) => assert.ok(session.nextSeries(now++, config));
    return { strategy, session, configuration, finish, measure, next };
}

const weakForce = { G: 30, R: 90, delivered: false };
const zoneExit = { neutral: 1100, outside: 800, tilt: 100, delivered: false };
const blockedRoute = { G: 30, R: 0, reachedB: false, blocked: true };

test('considers all three branches and prioritizes a repeated route obstruction over weak force', () => {
    const { configuration, measure } = fixture();
    const outcome = measure([blockedRoute, blockedRoute, zoneExit]);
    assert.equal(outcome.record.mode, 'combined');
    assert.equal(outcome.record.component, 'geometric');
    assert.equal(outcome.record.mutation.gene, 'firstModuleBottom');
    assert.equal(outcome.record.component_evidence.route.blocked_count, 2);
    assert.equal(outcome.record.component_evidence.force.eligible, true);
    assert.equal(outcome.record.component_evidence.zone.eligible, false);
    assert.deepEqual(outcome.configuration, { ...configuration, course_config: outcome.configuration.course_config,
        obstacles: outcome.configuration.obstacles });
});

test('eases force after measured carrying and evaluates a separate improved series', () => {
    const f = fixture({ hand: 'right' });
    const proposal = f.measure(repeat(weakForce));
    assert.equal(proposal.record.component, 'force');
    assert.deepEqual(proposal.configuration, { ...f.configuration, rules: { ...f.configuration.rules, forceMin: 15, forceMax: 85 } });
    assert.equal(proposal.record.feasibility.positions.length, 3);
    f.next(proposal.configuration);
    const decision = f.measure(repeat({ G: 65, R: 90, delivered: false }));
    assert.equal(decision.record.decision, 'accept');
    assert.equal(decision.record.candidate_evidence.force.quality, 65);
    assert.equal(decision.next_record.parent.series_id, 2);
    assert.deepEqual(f.strategy.cancel(100).configuration, proposal.configuration);
});

test('changes zone size only when repeated outside-zone observations support it, preserving all centers', () => {
    const f = fixture();
    const proposal = f.measure(repeat(zoneExit));
    assert.equal(proposal.record.component, 'zone');
    const zone = f.configuration.zone;
    assert.deepEqual(proposal.configuration, { ...f.configuration, zone: { x: zone.x - 5, y: zone.y - 5, width: 130, height: 130 } });
    assert.deepEqual(proposal.record.feasibility.positions.map(({ zone }) => zone.width), [130, 130, 130]);
    f.next(proposal.configuration);
    const centers = (s) => s.position_sequence.zones.map(({ x, y, width, height }) => [x + width / 2, y + height / 2]);
    assert.deepEqual(centers(f.session.series), centers(proposal.record.parent));
    const result = f.measure(repeat({ neutral: 1450, outside: 450, tilt: 100, delivered: false }));
    assert.equal(result.record.decision, 'accept');
    assert.deepEqual(result.configuration, proposal.configuration);
});

test('low FIT and unmeasured or unrelated zeros do not trigger force or zone adaptation', () => {
    for (const attempt of [
        { reachedB: false, pickedUp: false },
        { window: false },
        { neutral: 800, tilt: 1200, delivered: false },
        { neutral: 800, tilt: 0, outside: 100, delivered: false },
    ]) {
        const { record } = fixture().measure(repeat(attempt));
        assert.ok(record.parent.metrics.FIT < 70);
        assert.equal(record.decision, 'keep');
        assert.equal(record.reason, 'combined_no_evidence');
    }
    const one = fixture().measure([weakForce, { window: false }, { window: false }]).record;
    assert.equal(one.component_evidence.force.problem_count, 1);
    assert.equal(one.decision, 'keep');
});

test('ranks supported delivery issues by the number of affected attempts and resolves ties reproducibly', () => {
    const issues = [{ ...zoneExit, G: 30 }, { ...zoneExit, G: 30 }, zoneExit];
    assert.equal(fixture().measure(issues).record.component, 'zone');
    const tied = [issues[0], issues[1], { window: false }];
    const result = (seed) => fixture({ seed }).measure(tied).record;
    assert.deepEqual(result(1), result(1));
    assert.equal(result(1).component, 'force');
    assert.equal(result(1000).component, 'zone');
});

test('at a force bound or after rejecting a force candidate the same parent can propose a zone candidate', () => {
    const measurements = repeat({ ...zoneExit, G: 30 });
    const atBound = fixture({ rules: { forceMin: 10, forceMax: 90 } }).measure(measurements).record;
    assert.equal(atBound.checked_steps[0].reason, 'bounds');
    assert.equal(atBound.component, 'zone');
    const f = fixture();
    const force = f.measure(measurements);
    assert.equal(force.record.component, 'force');
    f.next(force.configuration);
    const rejected = f.measure(repeat({ G: 30 })); // FIT improved solely from route and delivery.
    assert.equal(rejected.record.reason, 'combined_local_improvement_required');
    assert.deepEqual(rejected.selected_configuration, f.configuration);
    assert.equal(rejected.next_record.component, 'zone');
    assert.deepEqual(rejected.configuration.rules, f.configuration.rules);
    assert.equal(rejected.next_record.parent.series_id, 1);
    assert.deepEqual(f.strategy.cancel(100).configuration, f.configuration);
});

test('rejects zone improvement inferred from too few paired observations or poorer neutral stability', () => {
    const examples = [
        [{ ...zoneExit, neutral: 1450, outside: 450 }, { window: false }, { window: false }],
        repeat({ ...zoneExit, neutral: 1000, outside: 300, tilt: 700 }),
    ];
    for (const attempts of examples) {
        const f = fixture();
        const proposal = f.measure(repeat({ ...zoneExit, R: 65 }));
        assert.equal(proposal.record.component, 'zone');
        f.next(proposal.configuration);
        const result = f.measure(attempts);
        assert.ok(result.record.candidate_distance < result.record.parent_distance);
        assert.equal(result.record.reason, 'combined_local_improvement_required');
    }
});

test('hardens a mastered component and rolls back harder candidates with too few deliveries', () => {
    for (const [input, expected] of [
        [{ G: 90, R: 90, neutral: 1800, outside: 200 }, 'structural'],
        [{ R: 86, neutral: 1800, outside: 200 }, 'force'],
        [{ G: 85, R: 85 }, 'zone'],
    ]) {
        const f = fixture({ seed: expected === 'structural' ? 1 : 5 });
        const proposal = f.measure(repeat(input));
        assert.equal(proposal.record.component, expected);
        assert.equal(proposal.record.direction, 'harder');
        f.next(proposal.configuration);
        const rejected = f.measure([{}, { delivered: false }, { delivered: false }]);
        assert.equal(rejected.record.decision, 'rollback');
        assert.deepEqual(rejected.selected_configuration, f.configuration);
    }
});

test('invalid candidate setups are rejected by the real feasibility validator before play', () => {
    const { record } = fixture({ timeout: 1000 }).measure(repeat(zoneExit));
    assert.equal(record.reason, 'combined_no_eligible_step');
    assert.equal(record.checked_steps[0].component, 'zone');
    assert.equal(record.checked_steps[0].reason, 'route_timeout');
    assert.equal(record.candidate_configuration, null);
});
