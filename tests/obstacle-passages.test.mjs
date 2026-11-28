import assert from 'node:assert/strict';
import test from 'node:test';
import { ObstaclePassages } from '../assets/obstacle-passages.js';
import { CollisionTracker } from '../assets/building-collisions.js';

function setup(startX = -100, startY = 0) {
    const tracker = new ObstaclePassages([{ id: 'test', role: 'route_obstacle', x: 100, y: 100, width: 40, height: 40 }]);
    const collisions = new CollisionTracker(0);
    let now = 0;
    const bodies = (x, y) => [{ left: x, right: x + 10, top: y, bottom: y + 10 },
        { left: x + 2, right: x + 8, top: y + 20, bottom: y + 30 }];
    tracker.begin(now, { x: startX, y: startY }, bodies(startX, startY));
    return { tracker, collisions, move(x, y = startY, contact = false) {
        now += 100;
        collisions.observe(now, contact ? ['test'] : [], contact ? [{ obstacle_id: 'test', body: 'cargo', side: 'left' }] : []);
        tracker.observe(now, { x, y }, bodies(x, y), collisions);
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
    const saved = r.tracker.snapshot();
    r.move(200);
    assert.deepEqual(r.tracker.snapshot(), saved);
});

test('reverse crossing under an obstacle is below, while a straddling system is mixed', () => {
    const below = setup(250, 150);
    below.move(200); below.move(150); below.move(100); below.move(80);
    assert.equal(below.tracker.snapshot()[0].last_passage.route, 'below');
    assert.equal(below.tracker.snapshot()[0].last_passage.direction, 'right_to_left');
    const mixed = setup(-100, 90);
    mixed.move(-20); mixed.move(100); mixed.move(150);
    assert.equal(mixed.tracker.snapshot()[0].routes.mixed, 1);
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
    assert.deepEqual(record.collisions.details, [{ body: 'cargo', side: 'left', count: 1, contact_ms: 200 }]);
});

test('unfinished approach is preserved without fake completion or charging a missing-input interval', () => {
    const r = setup();
    r.move(-20); r.move(80, 0, true);
    r.tracker.finish(r.collisions);
    const record = r.tracker.snapshot()[0];
    assert.equal(record.completed, 0);
    assert.equal(record.unfinished, 1);
    assert.equal(record.last_passage.route, null);
    assert.equal(record.last_passage.ended_at_ms, 200);
    assert.equal(record.time_ms, 100);
});

test('starting inside the obstacle horizontal span is a departure rather than a bypass', () => {
    const r = setup(110);
    r.move(150);
    assert.deepEqual(r.tracker.snapshot(), []);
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
    r.tracker.finish(r.collisions);
    assert.deepEqual(r.tracker.snapshot()[0].collisions, live);
});

test('arrival finalization prevents stabilization/release motion from extending passage metrics', () => {
    const r = setup();
    r.move(-20); r.move(100); r.move(150);
    r.tracker.finish(r.collisions);
    const saved = r.tracker.snapshot();
    r.move(100); r.move(-20); r.move(150);
    r.tracker.finish(r.collisions);
    assert.deepEqual(r.tracker.snapshot(), saved);
    assert.deepEqual(r.tracker.transitions, []);
});
