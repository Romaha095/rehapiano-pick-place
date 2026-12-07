import assert from 'node:assert/strict';
import test from 'node:test';
import { constrainSwing, contactDetails, slideBodies } from '../assets/building-collisions.js';
import { BASELINE_COURSE, buildCourseGeometry } from '../assets/course-geometry.js';
import { HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { ropeOverlaps, ropeSegment, ropeSectorBlocked } from '../assets/rope-collisions.js';

test('a fast rope-only strike stops at a thin face, slides, and can retreat', () => {
    const wall = { id: 'wall', x: 10, y: 20, width: 0.5, height: 100 };
    const obstacles = [wall];
    const rope = ropeSegment(0, 0, 116);
    const bodies = [{ left: -4, right: 4, top: -15, bottom: 0 },
        { left: -4, right: 4, top: 116, bottom: 135 }];
    // The rope-only target excludes both body rectangles during this horizontal sweep.
    const shortWall = { ...wall, height: 65 };
    const hits = new Set();
    const details = [];
    assert.deepEqual(slideBodies(bodies, 10000, 0, [shortWall], hits, details, rope), { x: 10, y: 0 });
    assert.deepEqual([...hits], ['wall']);
    assert.deepEqual(details, [{ obstacle_id: 'wall', body: 'rope', side: 'left' }]);
    const atFace = ropeSegment(10, 0, 116);
    assert.equal(ropeOverlaps(atFace, wall), false);
    assert.ok(contactDetails([], obstacles, atFace).some((detail) => detail.body === 'rope' && detail.side === 'left'));
    assert.deepEqual(slideBodies([], 20, 20, obstacles, null, null, atFace), { x: 0, y: 20 });
    assert.deepEqual(slideBodies([], -5, 0, obstacles, null, null, atFace), { x: -5, y: 0 });
});

test('a slanted rope can slide past the corner of a small obstacle', () => {
    const corner = { id: 'corner', x: 8, y: 4, width: 1, height: 1 };
    const angle = Math.atan(0.5);
    const length = Math.sqrt(125);
    const rope = ropeSegment(0, 0, length, angle);
    const details = [];
    const displacement = slideBodies([], 12, 5, [corner], null, details, rope);
    assert.ok(displacement.x > 5.5 && displacement.x < 12);
    assert.equal(displacement.y, 5);
    assert.ok(details.some((detail) => detail.body === 'rope' && detail.side === 'left'));
    assert.equal(ropeOverlaps(ropeSegment(displacement.x, displacement.y, length, angle), corner), false);
});

test('a rotating rope cannot cross a thin obstacle between clear end angles', () => {
    const bar = { id: 'bar', x: -0.4, y: 50, width: 0.8, height: 1 };
    const length = 116;
    const from = -0.2;
    const to = 0.2;
    assert.ok(!ropeOverlaps(ropeSegment(0, 0, length, from), bar));
    assert.ok(!ropeOverlaps(ropeSegment(0, 0, length, to), bar));
    assert.ok(ropeSectorBlocked(0, 0, length, from, to, bar));
    const physics = { anchorX: 0, anchorY: 0 };
    const blocked = constrainSwing(physics, from, to, length, [bar]);
    assert.ok(from < blocked && blocked < 0);
    const rope = ropeSegment(0, 0, length, blocked);
    assert.equal(ropeOverlaps(rope, bar), false);
    assert.ok(Math.abs(Math.hypot(rope.hookX, rope.hookY) - length) < 1e-9);
    assert.equal(constrainSwing(physics, blocked, from, length, [bar]), from);
});

test('the attempt records rope-only contacts and clears them on retreat', () => {
    const config = structuredClone(BASELINE_COURSE.config);
    const bar = { id: 'bar', x: 55, y: 350, width: 1, height: 12, role: 'support' };
    config.structures.push(bar);
    const flight = new HelicopterFlight({ maxSpeed: 276, verticalMaxSpeed: 240, staleMs: 500 });
    const events = [];
    const attempt = new HelicopterAttempt(flight, (_category, _type, data) => events.push(data),
        { course: buildCourseGeometry(config) });
    attempt.start(0);
    flight.start(0);
    let now = 0;
    const move = (x, ticks) => {
        flight.input(x, 0, now);
        for (let i = 0; i < ticks; i++) {
            now += 10;
            flight.input(x, 0, now);
            attempt.update(now, 50, x === 0);
            if (attempt.physics.mode === 'attached') assert.equal(ropeOverlaps(attempt.physics.rope, bar), false);
        }
    };
    move(0, 24);
    move(1, 110);
    assert.ok(flight.x < 115);
    assert.equal(attempt.collisions.obstacleRecords.get('bar').count, 1);
    assert.ok(attempt.collisions.detailRecords.size > 0);
    assert.ok(attempt.collisions.detailsSnapshot().filter((detail) => detail.obstacle_id === 'bar')
        .every((detail) => detail.body === 'rope'));
    move(-1, 20);
    assert.ok(!attempt.collisions.contacts.includes('bar'));
    assert.ok(events.some((event) => event.target === 'obstacle_contact' && event.state === 'contact_end' && event.body === 'rope'));
});
