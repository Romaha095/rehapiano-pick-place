import assert from 'node:assert/strict';
import test from 'node:test';
import { ObstaclePassages, summarizeSeriesPassages } from '../assets/obstacle-passages.js';
import { CollisionTracker } from '../assets/building-collisions.js';

const obstacle = { id: 'test', role: 'route_obstacle', x: 100, y: 100, width: 40, height: 40 };
const cargoContact = { obstacle_id: 'test', body: 'cargo', side: 'left' };

function setup(startX = -100, startY = 0, obstacles = [obstacle]) {
    const tracker = new ObstaclePassages(obstacles);
    const collisions = new CollisionTracker(0);
    let now = 0;
    const bodies = (x, y) => [{ left: x, right: x + 10, top: y, bottom: y + 10 },
        { left: x + 2, right: x + 8, top: y + 20, bottom: y + 30 }];
    tracker.begin(now, { x: startX, y: startY }, bodies(startX, startY));
    return { tracker, collisions, move(x, y = startY, contact = false, { command, rope, arrived } = {}) {
        now += 100;
        const details = contact === true ? [cargoContact] : contact || [];
        collisions.observe(now, details.map((detail) => detail.obstacle_id), details, command);
        tracker.observe(now, { x, y }, bodies(x, y), collisions, rope, arrived);
    } };
}

test('whole-system crossing above records duration, true path, pauses and completion without penalties', () => {
    const r = setup();
    r.move(-20); r.move(50); r.move(50); r.move(100); r.move(150);
    const record = r.tracker.snapshot()[0];
    assert.equal(record.completed, 1);
    assert.equal(record.routes.above, 1);
    assert.equal(record.time_ms, 400);
    assert.equal(record.path_length, 170);
    assert.equal(record.retries, 0);
    assert.equal(record.last_passage.entry_side, 'left');
    assert.equal(record.last_passage.route, 'above');
    assert.equal(record.completed_expected, true);
    assert.equal(record.minimum_clearance, 70);
    assert.equal(record.Q, 100);
    const saved = r.tracker.snapshot();
    r.move(200);
    assert.deepEqual(r.tracker.snapshot(), saved);
});

test('reverse crossing under an obstacle is below, while a straddling system is mixed', () => {
    const below = setup(250, 150);
    below.move(200); below.move(150); below.move(100); below.move(80);
    assert.equal(below.tracker.snapshot()[0].last_passage.route, 'below');
    assert.equal(below.tracker.snapshot()[0].last_passage.direction, 'right_to_left');
    assert.equal(below.tracker.snapshot()[0].reverse_count, 1);
    assert.equal(below.tracker.snapshot()[0].completed_expected, false);
    assert.equal(below.tracker.snapshot()[0].Q, 0);
    const mixed = setup(-100, 90);
    mixed.move(-20); mixed.move(100); mixed.move(150);
    assert.equal(mixed.tracker.snapshot()[0].routes.mixed, 1);
    assert.equal(mixed.tracker.snapshot()[0].wrong_route_count, 1);
    assert.equal(mixed.tracker.snapshot()[0].Q, 0);
});

test('retreat/reapproach counts a retry, attributes contacts and does not count stationary repeats', () => {
    const r = setup();
    r.move(-20); r.move(80, 0, true); r.move(80, 0, true); r.move(-40);
    assert.equal(r.tracker.snapshot()[0].abandoned, 1);
    r.move(-40); r.move(-40);
    assert.equal(r.tracker.snapshot()[0].approaches, 1);
    r.move(-20); r.move(100); r.move(150);
    const record = r.tracker.snapshot()[0];
    assert.equal(record.approaches, 2);
    assert.equal(record.retries, 1);
    assert.equal(record.completed, 1);
    assert.equal(record.collisions.count, 1);
    assert.equal(record.collisions.contact_ms, 200);
    const [detail] = record.collisions.details;
    assert.equal(detail.obstacle_id, 'test');
    assert.equal(detail.body, 'cargo');
    assert.equal(detail.side, 'left');
    assert.equal(detail.count, 1);
    assert.equal(detail.command_ms.neutral, 200);
    assert.equal(record.minimum_clearance, 0);
    assert.ok(Math.abs(record.Q - 100 * Math.exp(-0.10 - 0.05 * 0.2 - 0.15)) < 1e-9);
});

test('unfinished approach is preserved without fake completion or charging a missing-input interval', () => {
    const r = setup();
    r.move(-20); r.move(80, 0, true);
    r.tracker.finish();
    const record = r.tracker.snapshot()[0];
    assert.equal(record.completed, 0);
    assert.equal(record.unfinished, 1);
    assert.equal(record.last_passage.route, null);
    assert.equal(record.last_passage.ended_at_ms, 200);
    assert.equal(record.time_ms, 100);
    assert.equal(record.Q, 0);
    assert.equal(r.tracker.snapshot(false)[0].Q, null);
});

test('starting inside the obstacle horizontal span is a departure rather than a bypass', () => {
    const r = setup(110);
    r.move(150);
    assert.equal(r.tracker.snapshot()[0].reached, false);
    assert.equal(r.tracker.snapshot()[0].Q, null);
    r.move(140); r.move(100); r.move(80);
    assert.equal(r.tracker.snapshot()[0].completed, 1);
});

test('one body reaching the far side is insufficient until the entire system clears', () => {
    const r = setup();
    r.move(-20); r.move(135);
    assert.equal(r.tracker.snapshot()[0].completed, 0);
    assert.ok(r.tracker.snapshot()[0].active);
    r.move(141);
    assert.equal(r.tracker.snapshot()[0].completed, 1);
});

test('only designated route obstacles require bypasses; delivery and crane supports remain collision-only', () => {
    const tracker = new ObstaclePassages();
    assert.deepEqual(tracker.entries.map((e) => e.obstacle.id), ['building-middle', 'crane-beam']);
});

test('live passage snapshots include contacts before closure without mutating aggregates or double-counting', () => {
    const r = setup();
    r.move(-20); r.move(80, 0, true); r.move(80, 0, true);
    const live = r.tracker.snapshot()[0].collisions;
    assert.equal(live.count, 1);
    assert.equal(live.contact_ms, 100);
    assert.equal(live.details[0].body, 'cargo');
    assert.deepEqual(r.tracker.snapshot()[0].collisions, live);
    r.tracker.finish();
    assert.deepEqual(r.tracker.snapshot()[0].collisions, live);
});

test('arrival finalization prevents stabilization/release motion from extending passage metrics', () => {
    const r = setup();
    r.move(-20); r.move(100); r.move(150);
    r.tracker.finish(true);
    const saved = r.tracker.snapshot();
    r.move(100); r.move(-20); r.move(150);
    r.tracker.finish(true);
    assert.deepEqual(r.tracker.snapshot(), saved);
    assert.deepEqual(r.tracker.transitions, []);
});

test('the 120-unit boundary requires forward movement or a local contact after pickup', () => {
    const r = setup();
    r.move(-31);
    assert.equal(r.tracker.snapshot()[0].reached, false);
    r.move(-30);
    assert.equal(r.tracker.snapshot()[0].reached, true);
    r.tracker.finish();
    assert.equal(r.tracker.snapshot()[0].Q, 0);

    const blocked = setup(-30);
    blocked.move(-30);
    assert.equal(blocked.tracker.snapshot()[0].reached, false);
    blocked.move(-30, 0, true, { command: { x: 1, y: 0 } });
    blocked.tracker.finish();
    assert.equal(blocked.tracker.snapshot()[0].reached, true);
    assert.equal(blocked.tracker.snapshot()[0].collisions.count, 1);
    assert.equal(blocked.tracker.snapshot()[0].Q, 0);
});

test('a passage stays open until its local decorations are clear, and a long overhead support keeps its scope local', () => {
    const scaffold = { ...obstacle, id: 'scaffold', x: 140, role: 'decoration', passageGroup: 'test' };
    const overhead = { ...obstacle, id: 'boom', x: -200, width: 800, y: -100, role: 'support', passageGroup: 'test' };
    const r = setup(-100, 0, [obstacle, scaffold, overhead]);
    r.move(-31);
    assert.equal(r.tracker.snapshot()[0].reached, false);
    r.move(-20); r.move(100);
    r.move(150, 0, [{ obstacle_id: 'scaffold', body: 'cargo', side: 'top' }]);
    assert.equal(r.tracker.snapshot()[0].completed_expected, false);
    r.move(185);
    const [record] = r.tracker.snapshot();
    assert.equal(record.completed_expected, true);
    assert.equal(record.collisions.count, 1);
    assert.equal(record.collisions.details[0].obstacle_id, 'scaffold');
});

test('local geometric clearance includes the finite rope segment', () => {
    const r = setup();
    r.move(-20);
    r.move(100, 0, false, { rope: { x: 105, y: 38, hookX: 105, hookY: 90 } });
    r.move(150);
    assert.equal(r.tracker.snapshot()[0].minimum_clearance, 10);
    assert.equal(r.tracker.snapshot()[0].completed_expected, true);
});

test('a route group counts overlapping contacts once and preserves each obstacle and command', () => {
    const scaffold = { ...obstacle, id: 'scaffold', role: 'decoration', passageGroup: 'test' };
    const ropeContact = { obstacle_id: 'scaffold', body: 'rope', side: 'top' };
    const group = setup(-100, 0, [obstacle, scaffold]);
    group.move(-100, 0, true);
    assert.equal(group.tracker.snapshot()[0].reached, false);
    group.move(-20, 0, [cargoContact, ropeContact, ropeContact], { command: { x: 1, y: 1 } });
    group.move(30, 0, [ropeContact], { command: { x: 1, y: -1 } });
    group.move(70, 0, [{ ...cargoContact, obstacle_id: 'unrelated' }]);
    group.move(100, 0, [ropeContact]);
    group.move(150, 0, [cargoContact], { arrived: true });
    group.tracker.finish(true);
    group.move(150, 0, [cargoContact, ropeContact]);
    const [record] = group.tracker.snapshot();
    const [cargo, rope] = record.collisions.details;
    assert.equal(record.completed_expected, true);
    assert.equal(record.collisions.count, 2);
    assert.equal(record.collisions.contact_ms, 300);
    assert.equal(cargo.command_ms.into, 100);
    assert.equal(rope.count, 2);
    assert.equal(rope.contact_ms, 300);
    assert.equal(rope.command_ms.into, 100);
    assert.equal(rope.command_ms.away, 100);
    assert.equal(rope.command_ms.neutral, 100);
    assert.ok(Math.abs(record.Q - 100 * Math.exp(-0.20 - 0.05 * 0.3)) < 1e-9);
});

test('contact evidence for one face counts overlapping bodies as a single episode', () => {
    const r = setup();
    const hullContact = { ...cargoContact, body: 'helicopter' };
    r.move(-20, 0, [cargoContact, hullContact]);
    r.move(30, 0, [hullContact]);
    r.move(70);
    r.move(100, 0, [cargoContact]);
    r.move(150);
    const [record] = r.tracker.snapshot();
    assert.deepEqual(record.collisions.faces, [{ obstacle_id: 'test', side: 'left', count: 2, contact_ms: 300 }]);
    assert.equal(record.collisions.details.length, 2);
});

test('first arrival records an omitted passage, and a successful reverse trip adds no expected completion', () => {
    const missed = setup();
    missed.tracker.finish(true);
    assert.equal(missed.tracker.snapshot()[0].bypassed, true);
    assert.equal(missed.tracker.snapshot()[0].Q, null);

    const r = setup();
    r.move(-20); r.move(100); r.move(150);
    r.move(135); r.move(100); r.move(80);
    const [record] = r.tracker.snapshot();
    assert.equal(record.completed, 2);
    assert.equal(record.reverse_count, 1);
    assert.equal(record.completed_expected, true);
    assert.equal(record.Q, 100);
});

test('series averages reached Q including failures and requires evidence for a repeated problem or mastery', () => {
    const unreached = setup();
    unreached.tracker.finish();
    const failed = setup();
    failed.move(-20, 0, true);
    failed.tracker.finish();
    const success = setup();
    success.move(-20); success.move(100); success.move(150);
    const attempts = [unreached, failed, success].map(({ tracker }) => ({ obstacle_passages: tracker.snapshot() }));
    const [mixed] = summarizeSeriesPassages(attempts, 3, [obstacle]).passages;
    assert.equal(mixed.reached_count, 2);
    assert.equal(mixed.completed_count, 1);
    assert.equal(mixed.error_attempt_count, 1);
    assert.equal(mixed.Q, 50);
    assert.equal(mixed.sufficient_evidence, true);
    assert.equal(mixed.repeated_problem, false);
    const summary = (records) => summarizeSeriesPassages(records, 3, [obstacle]).passages[0];
    assert.equal(summary([attempts[0], attempts[0], attempts[1]]).sufficient_evidence, false);
    assert.equal(summary([attempts[0], attempts[0], attempts[0]]).Q, null);
    const repeated = summary([attempts[0], attempts[1], attempts[1]]);
    assert.equal(repeated.repeated_problem, true);
    assert.equal(repeated.collisions.details[0].attempt_count, 2);
    assert.equal(summary([attempts[2], attempts[2], attempts[2]]).mastered, true);
    const withQuality = (Q) => ({ obstacle_passages: [{ ...attempts[2].obstacle_passages[0], Q }] });
    assert.equal(summary([withQuality(85), withQuality(85), withQuality(85)]).mastered, true);
    assert.equal(summary([withQuality(84.99), withQuality(85), withQuality(85)]).mastered, false);
    assert.equal(summarizeSeriesPassages(attempts.slice(0, 2), 3, [obstacle]), null);
    assert.equal(summarizeSeriesPassages([{ obstacle_passages: [] }, ...attempts.slice(1)], 3, [obstacle]), null);
});
