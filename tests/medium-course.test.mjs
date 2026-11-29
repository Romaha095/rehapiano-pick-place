import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { COLLISION_RULES, cargoBox, hullBox, overlaps } from '../assets/building-collisions.js';
import { CARGO_PHYSICS_RULES } from '../assets/cargo-physics.js';
import { MEDIUM_COURSE } from '../assets/course-geometry.js';
import { HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { POSITION_OFFSETS } from '../assets/helicopter-session.js';
import { ropeOverlaps } from '../assets/rope-collisions.js';
import { ROUTE_RULES, referenceGeometry, referenceSegmentFree } from '../assets/route-quality.js';

const passageIds = ['crane-beam-1', 'building-middle', 'crane-beam-2'];
const expectedRoutes = ['below', 'above', 'below'];
const { obstacles, structures } = MEDIUM_COURSE;
const structure = (id) => structures.find((part) => part.id === id);
const gates = passageIds.map((id) => {
    const { x, width } = structure(id);
    return x + width / 2 + 47;
});
const epsilon = 1e-6;

/** Complement of all blocked vertical intervals at a continuous cut in the configuration space. */
function freeAtCut(x, rectangles, { minY, maxY }) {
    const blocked = rectangles.filter((rect) => rect.left < x && x < rect.right).sort((a, b) => a.top - b.top);
    const gaps = [];
    let top = minY;
    for (const rect of blocked) {
        if (rect.top > top && top < maxY) gaps.push([top, Math.min(maxY, rect.top)]);
        top = Math.max(top, rect.bottom);
    }
    if (top < maxY) gaps.push([top, maxY]);
    return gaps;
}

test('MEDIUM has clearance and each vertical cut enforces its designated side', () => {
    const flight = new HelicopterFlight({ maxSpeed: 276, verticalMaxSpeed: 240, staleMs: 500 });
    const { hull, cargoHalfSize } = COLLISION_RULES;
    const { ropeLength, maximumAngle } = CARGO_PHYSICS_RULES;
    const bottom = 337 + ropeLength + 2 * cargoHalfSize;
    const bounds = { ...flight.bounds, maxY: 900 - bottom };
    const padded = referenceGeometry(obstacles);
    const floor = structure('ground');
    const boom = structure('crane-boom');
    const middle = structure('building-middle');
    const first = structure('crane-beam-1');
    const second = structure('crane-beam-2');
    for (const { x, y, width, height } of obstacles) {
        assert.ok([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0);
        assert.ok(x >= floor.x && x + width <= floor.x + floor.width);
        assert.ok(y >= -342 && y + height <= floor.y + floor.height);
    }

    // Even a maximally tilted rope cannot fit the compact physical stack above either module.
    const compactBottom = 337 + ropeLength * Math.cos(maximumAngle) + 2 * cargoHalfSize;
    const boomBottom = boom.y + boom.height;
    for (const [i, module] of [[0, first], [2, second]]) {
        assert.ok(module.width / 2 > ropeLength * Math.sin(maximumAngle), 'Both rope endpoints stay inside the module cut');
        assert.ok(gates[i] + hull.right < boom.x + boom.width && gates[i] > boom.x);
        assert.ok(module.y - boomBottom < compactBottom - hull.top);
    }
    assert.ok(bounds.minY + compactBottom > boom.y, 'The entire system cannot fly above the boom');
    assert.equal(middle.y + middle.height, floor.y, 'The building has no opening beneath it');

    const horizontalEnvelope = hull.right - hull.left + 2 * ROUTE_RULES.plannerMargin;
    const ladderLeft = Math.min(...obstacles.filter((part) => part.id === middle.id).map((part) => part.x));
    assert.ok(ladderLeft - first.x - first.width - horizontalEnvelope >= 20);
    assert.ok(second.x - middle.x - middle.width - horizontalEnvelope >= 20);
    const yMin = (part) => part.y + part.height - hull.top + ROUTE_RULES.plannerMargin;
    const yMax = (top) => top - bottom - ROUTE_RULES.plannerMargin;
    const roof = Math.min(...obstacles.filter((part) => part.id === middle.id).map((part) => part.y));
    const scaffoldTop = Math.min(...obstacles.filter((part) => part.id === 'scaffolding').map((part) => part.y));
    for (const [min, max] of [[yMin(first), yMax(scaffoldTop)], [yMin(boom), yMax(roof)],
        [yMin(second), yMax(structure('building-b').y)]]) {
        assert.ok(max - min >= 20, `Passage reserve ${max - min}`);
    }

    for (const [i, x] of gates.entries()) {
        const [gap, ...bypasses] = freeAtCut(x, padded, bounds);
        assert.ok(gap && gap[1] - gap[0] >= 20);
        assert.equal(bypasses.length, 0);
        if (i === 1) assert.ok(gap[1] <= yMax(roof) + epsilon);
        else assert.ok(gap[0] >= yMin(structure(passageIds[i])) - epsilon);
    }
    const withoutBoom = referenceGeometry(obstacles.filter((part) => part.id !== boom.id));
    assert.equal(freeAtCut(gates[2], withoutBoom, bounds).length, 2, 'The cut detects an upper bypass when the boom is removed');
});

test('MEDIUM SVG slots use the same rectangles and group IDs as the collision geometry', () => {
    const markup = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    for (const part of MEDIUM_COURSE.visuals) assert.equal(markup.split(`id="${part.id}"`).length, 2, part.id);
    for (const { id, x, y, width, height } of structures) {
        const visual = MEDIUM_COURSE.visuals.find((part) => part.id === id);
        assert.deepEqual(visual.attributes, { x, y, width, height });
        assert.equal(visual.collisionOwner, id);
    }
    assert.ok(MEDIUM_COURSE.visuals.filter((part) => part.id.startsWith('scaffold-'))
        .every((part) => part.collisionOwner === 'scaffolding'));
});

test('the first B observation freezes local passages while later contacts still affect global C', () => {
    const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
    const attempt = new HelicopterAttempt(flight, () => {}, { course: MEDIUM_COURSE });
    attempt.start(0, { zone: { x: 70, y: 408, width: 120, height: 120 } });
    flight.start(0);
    const step = (now, x) => {
        flight.input(x, 0, now);
        attempt.update(now, 50, x === 0);
    };
    for (let now = 0; now <= 240; now += 10) step(now, 0);
    let now = 250;
    for (; now < 1000 && !attempt.passages.finished; now += 10) step(now, 1);
    assert.equal(attempt.passages.finished, true);
    const frozen = attempt.passages.snapshot();
    assert.equal(frozen[0].last_passage.ended_at_ms, attempt.route.arrivedAt);
    assert.equal(frozen[0].bypassed, true);
    assert.equal(frozen[0].collisions.count, 0);
    for (; now < 2500; now += 10) step(now, 1);
    assert.equal(attempt.route.snapshot().scored_contact_count, 1);
    assert.ok(attempt.route.snapshot().scored_contact_ms > 0);
    assert.deepEqual(attempt.passages.snapshot(), frozen);
});

for (const maxSpeed of [240, 276]) for (const offset of POSITION_OFFSETS) {
    test(`continuous MEDIUM flight delivers to B offset ${offset} at speed cap ${maxSpeed}`, () => {
        const flight = new HelicopterFlight({ maxSpeed, verticalMaxSpeed: 240, staleMs: 500 });
        const completed = [];
        const attempt = new HelicopterAttempt(flight, (_category, _type, data) => {
            if (data.phase === 'obstacle_passage' && data.state === 'completed') completed.push(data.passage);
        }, { course: MEDIUM_COURSE });
        let now = 0;
        attempt.start(now, { zone: { ...attempt.zone, x: attempt.zone.x + offset } });
        flight.start(now);

        const drive = (x, y, duration, force = 50) => {
            const end = now + duration;
            flight.input(x, y, now);
            while (now < end) {
                now = Math.min(end, now + 10);
                flight.input(x, y, now);
                attempt.update(now, force, x === 0 && y === 0);
                if (attempt.physics.mode !== 'attached') continue;
                const hull = hullBox(flight.x, flight.y);
                const cargo = cargoBox(attempt.cargo.x, attempt.cargo.y);
                const rope = attempt.physics.rope;
                assert.ok(Math.abs(Math.hypot(rope.hookX - rope.x, rope.hookY - rope.y) - CARGO_PHYSICS_RULES.ropeLength) < epsilon);
                assert.ok(flight.x >= flight.bounds.minX && flight.x <= flight.bounds.maxX);
                assert.ok(flight.y >= flight.bounds.minY && flight.y <= flight.bounds.maxY);
                for (const obstacle of obstacles) {
                    assert.ok(!(overlaps(hull, obstacle) || overlaps(cargo, obstacle) || ropeOverlaps(rope, obstacle)), obstacle.id);
                }
            }
        };
        const moveX = (x) => drive(Math.sign(x - flight.x), 0, 1000 * Math.abs(x - flight.x) / maxSpeed);
        const moveY = (y) => drive(0, Math.sign(y - flight.y), 1000 * Math.abs(y - flight.y) / flight.verticalMaxSpeed);
        drive(0, 0, 240);
        assert.equal(attempt.phase, 'carrying');
        const reference = attempt.route.reference;
        assert.ok(reference && reference.length > 0);
        const padded = referenceGeometry(obstacles);
        const departure = reference.departure_clearance_relaxed ? reference.departure_segments ?? 1 : 0;
        for (let i = departure + 1; i < reference.path.length; i++) {
            assert.ok(referenceSegmentFree(reference.path[i - 1], reference.path[i], padded, flight.bounds));
        }
        const end = reference.path.at(-1);
        assert.ok(end.x - 47 >= attempt.zone.x && end.x - 47 <= attempt.zone.x + attempt.zone.width);
        moveY(-160);
        moveX(442);
        moveY(-265);
        moveX(932);
        moveY(-26);
        moveX(attempt.zone.x + attempt.zone.width / 2 + 47);
        drive(0, 0, 3500);
        drive(0, 0, 240, 0);
        assert.equal(attempt.result?.status, 'success');
        assert.equal(attempt.result.collisions.count, 0);
        assert.ok(attempt.result.ended_at_ms < attempt.timeoutMs);
        assert.deepEqual(completed.map((passage) => passage.obstacle_id), passageIds);
        assert.deepEqual(completed.map((passage) => passage.route), expectedRoutes);
        assert.ok(completed.every((passage) => passage.direction === 'left_to_right'));
        assert.deepEqual(attempt.result.obstacle_passages.map((passage) => passage.obstacle_id), passageIds);
        assert.ok(attempt.result.obstacle_passages.every((passage) =>
            passage.reached && passage.completed_expected && passage.minimum_clearance > 0 && passage.Q === 100));
    });
}
