import assert from 'node:assert/strict';
import test from 'node:test';
import { CARGO_RULES } from '../assets/helicopter-attempt.js';
import { calculateFit } from '../assets/attempt-metrics.js';
import { buildCourse, MEDIUM_GENOTYPE } from '../assets/course-geometry.js';
import { EvolutionStrategy } from '../assets/evolution-strategy.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { HelicopterSession, SERIES_LENGTH } from '../assets/helicopter-session.js';
import { emptyPassageContacts } from '../assets/passage-contacts.js';

const [first, middle, second, last] = ['crane-beam-1', 'building-middle', 'crane-beam-2', 'building-over-2'];
const contact = (obstacle_id, side, count = 1, contact_ms = 50) => ({ obstacle_id, side, count, contact_ms });
const miss = { completed: false, unfinished: 1 };
const unseen = { reached: false };
const repeated = (value) => [value, value, value];
const centeredMetrics = { fit: 76, r: 69 };
const strongMetrics = { fit: 86, r: 85, c: 85 };

function fixture({ genotype = {}, seed = 1, timeout = 45000 } = {}) {
    const course = buildCourse({ ...MEDIUM_GENOTYPE, ...genotype });
    const flight = new HelicopterFlight({ scene: course.scene, maxSpeed: 276, verticalMaxSpeed: 240, staleMs: 500 });
    const configuration = { mode: 'device', hand: 'left', course_config: course.config, obstacles: course.obstacles,
        rules: { ...CARGO_RULES }, zone: course.defaultZone, timeout_ms: timeout, flight: { max_speed: 276,
            vertical_max_speed: 240, stale_ms: 500, bounds: flight.bounds } };
    const session = new HelicopterSession();
    const strategy = new EvolutionStrategy({ routeOnly: true, seed });
    let time = 0;
    let id = 0;
    assert.ok(session.start(time++, configuration));
    function complete({ fit, r, c = r, deliveries = 3, issues = {}, absent = false }) {
        const score = ((fit - 20 * deliveries / SERIES_LENGTH) * 3 / 0.8 - r) / 2;
        for (let i = 0; i < SERIES_LENGTH; i++) {
            const active = session.series.configuration;
            assert.ok(session.beginAttempt(time++, ++id, active));
            const S = i < deliveries ? 100 : 0;
            const obstaclePassages = active.obstacles.filter((part) => part.role === 'route_obstacle').map((part) => {
                const { reached = true, completed = true, faces = [], q = 100, abandoned = 0, unfinished = 0 } = issues[part.id]?.[i] ?? {};
                const collisions = { ...emptyPassageContacts(), faces, count: faces.reduce((sum, item) => sum + item.count, 0),
                    contact_ms: faces.reduce((sum, item) => sum + item.contact_ms, 0) };
                return { obstacle_id: part.id, expected_route: part.expectedRoute ?? 'above', reached,
                    completed_expected: reached && completed, Q: !reached ? null : completed ? q : 0,
                    abandoned, unfinished, collisions };
            });
            assert.ok(session.recordAttempt({ attempt_id: id, status: S ? 'success' : 'failure',
                obstacle_passages: absent ? undefined : obstaclePassages,
                metrics: { G: score, W: score, C: c, E: r, R: r, S, FIT: calculateFit(score, score, S, r) } }, time++));
        }
        assert.ok(Math.abs(session.series.metrics.FIT - fit) < 1e-8);
        return session.series;
    }
    const measure = (metrics) => strategy.complete(complete(metrics));
    const next = (config) => assert.ok(session.nextSeries(time++, config));
    return { strategy, session, complete, measure, next };
}

test('harder selection respects FIT >85, R/C >=85, three deliveries and every passage completed', () => {
    for (const metrics of [{ fit: 85 }, { r: 84.9 }, { c: 84.9 }, { fit: 88, deliveries: 2 },
        { issues: { [first]: [miss] } }]) {
        assert.equal(fixture().measure({ ...strongMetrics, ...metrics }).record.reason, 'route_gates_not_met');
    }
    const selected = fixture().measure({ ...strongMetrics, issues: { [first]: repeated({ q: 85 }) } }).record;
    assert.equal(selected.canHarden, true);
    assert.equal(selected.allMastered, true);
    assert.equal(selected.priority, 'all_passages_mastered');
    const partial = fixture().measure({ ...strongMetrics, issues: { [first]: repeated({ q: 84.9 }),
        [middle]: repeated({ q: 84.9 }) } }).record;
    assert.equal(partial.allMastered, false);
    assert.equal(partial.mutation.gene, 'secondModuleBottom');
});

test('easing requires R <70 and repeated reached evidence, even with low FIT or very long routes', () => {
    const cases = [
        { fit: 25, r: 0, deliveries: 0, issues: { [first]: repeated(unseen), [middle]: repeated(unseen), [second]: repeated(unseen) } },
        { ...centeredMetrics, issues: { [first]: [miss, unseen, unseen] } },
        { ...centeredMetrics, issues: { [first]: [miss, {}, unseen] } },
        { ...centeredMetrics },
        { ...centeredMetrics, r: 70, issues: { [first]: repeated(miss) } },
    ];
    for (const metrics of cases) {
        const { record } = fixture().measure(metrics);
        assert.equal(record.reason, 'route_gates_not_met');
        assert.equal(record.problemCount === 0, metrics.r < 70);
    }
    const { record } = fixture().measure({ fit: 89, r: 69, issues: { [first]: [miss, miss, unseen] } });
    assert.equal(record.canHarden, false);
    assert.equal(record.canEase, true);
    assert.equal(record.mutation.gene, 'firstModuleBottom');
    assert.equal(record.direction, 'easier');
});

test('missing or mismatched local aggregates leave the course unchanged', () => {
    const missing = fixture().measure({ ...strongMetrics, absent: true });
    assert.equal(missing.record.reason, 'route_evidence_unavailable');
    assert.deepEqual(missing.configuration, missing.record.parent.configuration);
    const f = fixture();
    const forged = structuredClone(f.complete(strongMetrics));
    forged.passage_summary.passages[0].Q = 80;
    assert.equal(f.strategy.complete(forged).record.reason, 'route_evidence_unavailable');
});

test('local diagnostics rank attempts, episodes and duration, then resolve equality with the seed', () => {
    for (const [faces, expected] of [
        [[{ faces: [contact(second, 'left', 12), contact(second, 'bottom')] }, { faces: [contact(second, 'bottom')] }], 'secondModuleBottom'],
        [repeated({ faces: [contact(second, 'left', 2), contact(second, 'bottom', 1, 100)] }), 'secondModuleX'],
        [repeated({ faces: [contact(second, 'left', 2), contact(second, 'bottom', 2, 100)] }), 'secondModuleBottom'],
        [repeated(miss), 'secondModuleX'],
        [repeated({ faces: [contact(second, 'bottom')] }), 'secondModuleBottom'],
    ]) {
        const record = fixture().measure({ ...centeredMetrics, issues: { [second]: faces } }).record;
        assert.equal(record.mutation.gene, expected);
        assert.equal(record.random_state_after, record.seed_state);
    }
    const tied = repeated({ faces: [contact(second, 'left'), contact(second, 'bottom')] });
    const replay = (seed) => fixture({ seed }).measure({ ...centeredMetrics, issues: { [second]: tied } }).record;
    assert.deepEqual(replay(1), replay(1));
    assert.notEqual(replay(1).seed_state, replay(1).random_state_after);
    assert.notEqual(replay(1).mutation.gene, replay(1000).mutation.gene);
});

test('seeded passage choices use an exclusive 10-point Q window and filter invalid options first', () => {
    const choose = (q, seed) => fixture({ seed }).measure({ ...strongMetrics,
        issues: { [first]: repeated({ q: 95 }), [middle]: repeated({ q }), [second]: repeated({ q: 80 }) } }).record;
    assert.equal(choose(85, 1000).mutation.gene, 'firstModuleBottom');
    assert.equal(choose(85, 1000).random_state_after, 1000);
    assert.equal(choose(86, 1000).mutation.gene, 'buildingHeight');
    assert.equal(choose(86, 1).mutation.gene, 'firstModuleBottom');
    const blocked = fixture({ genotype: { firstModuleBottom: 110 } }).measure({ ...strongMetrics,
        issues: { [middle]: repeated({ q: 85 }), [second]: repeated({ q: 80 }) } }).record;
    assert.equal(blocked.mutation.gene, 'buildingHeight');
    assert.equal(blocked.checked_steps.find((s) => s.gene === 'firstModuleBottom').reason, 'gene_bound');
    assert.equal(blocked.random_state_after, blocked.seed_state);
});

test('all four structural steps preserve every common gene and the full position sequence', () => {
    for (const [from, to] of [[0, 1], [1, 2], [2, 1], [1, 0]]) {
        const f = fixture({ genotype: { courseLevel: from } });
        const metrics = to > from ? strongMetrics : { fit: 65, r: 60, issues: { [first]: repeated(miss),
            [from === 2 ? last : second]: repeated(miss) } };
        const proposal = f.measure(metrics);
        const { mutation, feasibility, parent } = proposal.record;
        assert.deepEqual(mutation, { gene: 'courseLevel', direction: to > from ? 'harder' : 'easier', from, to });
        assert.deepEqual(proposal.configuration, { ...parent.configuration, course_config: proposal.configuration.course_config,
            obstacles: proposal.configuration.obstacles });
        assert.deepEqual(proposal.configuration.course_config.genotype, { ...parent.configuration.course_config.genotype, courseLevel: to });
        assert.deepEqual(feasibility.positions.map(({ zone }) => zone), parent.position_sequence.zones);
        f.next(proposal.configuration);
        assert.deepEqual(f.session.series.position_sequence, parent.position_sequence);
        const evaluation = f.measure(to > from ? { fit: 70, r: 70, deliveries: 2 } : { fit: 75, r: 71 });
        assert.equal(evaluation.record.decision, 'accept');
        assert.equal(evaluation.next_record.parent.series_id, 2);
        if (to < from) assert.ok(!evaluation.record.candidate.passage_summary.passages.some(({ obstacle_id }) => obstacle_id === (from === 2 ? last : second)));
    }
});

test('FIT >=70 bars downgrade, and below 70 the removed passage needs directly related evidence', () => {
    const dual = { [first]: repeated(miss), [second]: repeated(miss) };
    assert.equal(fixture().measure({ fit: 70, r: 60, issues: dual }).record.component, 'geometric');
    assert.equal(fixture().measure({ fit: 65, r: 60, issues: { [first]: repeated(miss), [middle]: repeated(miss) } }).record.component, 'geometric');
    assert.equal(fixture().measure({ fit: 65, r: 60, issues: { [second]: repeated(miss) } }).record.mutation.gene, 'secondModuleX');
    const bounded = fixture({ genotype: { secondModuleBottom: 220, secondModuleX: 1030 } });
    assert.equal(bounded.measure({ fit: 65, r: 60, issues: { [second]: repeated(miss) } }).record.priority,
        'local_steps_exhausted_for_removed_passage');
    const easy = fixture({ genotype: { courseLevel: 0, firstModuleBottom: 70 } });
    assert.equal(easy.measure({ fit: 65, r: 60, issues: { [first]: repeated(miss) } }).record.reason, 'route_no_eligible_step');
});

test('failed geometry and topology/flight validation record each reason and leave the route intact at exhaustion', () => {
    const f = fixture({ genotype: { courseLevel: 2, secondModuleBottom: 220 } });
    const { record } = f.measure({ ...centeredMetrics, issues: { [second]: repeated(miss) } });
    assert.equal(record.reason, 'route_no_eligible_step');
    assert.deepEqual(record.checked_steps.map((s) => [s.gene, s.reason]), [
        ['secondModuleX', 'other_passage_changed'], ['secondModuleBottom', 'gene_bound'],
    ]);
    const timeout = fixture({ timeout: 1000 }).measure(strongMetrics).record;
    assert.equal(timeout.reason, 'route_no_eligible_step');
    assert.equal(timeout.checked_steps[0].gene, 'courseLevel');
    assert.equal(timeout.checked_steps[0].reason, 'route_timeout');
    assert.ok(timeout.checked_steps.slice(1).some(({ reason }) => reason === 'route_timeout'));
});

test('harder rollback remembers the exact rejected candidate, retries alternatives, and resets on a fresh measurement', () => {
    const f = fixture();
    const proposal = f.measure(strongMetrics);
    f.next(proposal.configuration);
    const rejection = f.measure({ fit: 81, r: 85, issues: { [last]: [miss, miss] } });
    assert.equal(rejection.record.reason, 'route_harder_gates_not_met');
    assert.equal(rejection.record.decision, 'rollback');
    assert.deepEqual(rejection.selected_configuration, proposal.record.parent.configuration);
    assert.equal(rejection.next_record.parent.series_id, 1);
    assert.equal(rejection.next_record.component, 'geometric');
    assert.deepEqual(rejection.next_record.checked_steps[0], { ...proposal.record.checked_steps[0], eligible: false, reason: 'previously_rejected' });
    f.next(rejection.configuration);
    const accept = f.measure(strongMetrics);
    assert.equal(accept.record.decision, 'accept');
    assert.equal(accept.next_record.parent.series_id, 3);
    assert.equal(accept.next_record.mutation.gene, 'courseLevel');
    assert.deepEqual(f.strategy.cancel(100).configuration, rejection.configuration);
});

test('an easier candidate must improve R, the target passage and FIT/D while preserving deliveries', () => {
    const parent = { fit: 65, r: 60, issues: { [first]: repeated(miss) } };
    for (const [candidate, decision] of [
        [{ fit: 78, r: 65 }, 'accept'],
        [{ fit: 85, r: 65 }, 'rollback'], // Equal distance to [70, 80].
        [{ fit: 78, r: 60 }, 'rollback'],
        [{ fit: 76, r: 65, deliveries: 2 }, 'rollback'],
        [{ fit: 78, r: 65, issues: parent.issues }, 'rollback'],
        [{ fit: 78, r: 65, absent: true }, 'rollback'],
        [{ fit: 78, r: 65, issues: { [first]: [{}, unseen, unseen] } }, 'rollback'],
    ]) {
        const f = fixture();
        f.next(f.measure(parent).configuration);
        assert.equal(f.measure(candidate).record.decision, decision);
    }
    for (const fit of [69.9, 70, 86]) {
        const f = fixture();
        f.next(f.measure({ ...parent, fit: 77 }).configuration);
        assert.equal(f.measure({ fit, r: 70 }).record.decision, fit >= 70 ? 'accept' : 'rollback');
    }
});

test('a downgrade cannot worsen a shared passage or leave a shared repeated problem unresolved', () => {
    const parent = { fit: 65, r: 60, issues: { [first]: repeated({ abandoned: 1, q: 75 }), [second]: repeated(miss) } };
    for (const [issues, reason] of [[{ [middle]: [miss] }, 'route_local_improvement_required'],
        [{ [first]: repeated({ q: 75 }) }, 'route_local_improvement_required'],
        [{ [first]: repeated({ q: 76 }) }, 'route_candidate_accepted']]) {
        const f = fixture();
        f.next(f.measure(parent).configuration);
        const { record } = f.measure({ fit: 76, r: 72, issues });
        assert.equal(record.reason, reason);
    }
});
