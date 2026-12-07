import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareReference, RouteQuality, referenceGeometry, referenceSegmentFree, ROUTE_RULES } from '../assets/route-quality.js';
import { OBSTACLES, COLLISION_RULES, overlaps, hullBox, cargoBox } from '../assets/building-collisions.js';
import { calculateFit } from '../assets/attempt-metrics.js';
import { calculateSeriesMetrics } from '../assets/helicopter-session.js';
import { CARGO_PHYSICS_RULES } from '../assets/cargo-physics.js';

const bounds = { minX: -408, maxX: 1806, minY: -436.5, maxY: 447 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const contact = (obstacle_id = 'building-middle', body = 'helicopter', side = 'left') => ({ obstacle_id, body, side });
function quality(referenceLength = 1000) {
    const q = new RouteQuality({ from: () => ({ length: referenceLength, path: [{ x: 0, y: 0 }], model: 'test' }) });
    q.begin(0, { x: 0, y: 0 });
    return q;
}

test('reference paths clear the full carried envelope for all three target positions and sizes', () => {
    for (const offset of [0, -40, 40]) for (const size of [80, 120, 160]) {
        const zone = { x: 1355 + offset - size / 2, y: 468 - size / 2, width: size, height: size };
        const plan = prepareReference(zone, bounds).from({ x: 0, y: -7.401, unwanted: () => {} });
        assert.ok(plan && plan.path.length >= 4);
        assert.doesNotThrow(() => structuredClone(plan));
        let length = 0;
        for (let i = 1; i < plan.path.length; i++) {
            const a = plan.path[i - 1], b = plan.path[i];
            length += Math.hypot(b.x - a.x, b.y - a.y);
            for (let t = 0; t <= 100; t++) {
                const x = a.x + (b.x - a.x) * t / 100, y = a.y + (b.y - a.y) * t / 100;
                const m = ROUTE_RULES.plannerMargin, h = COLLISION_RULES.hull;
                const swing = CARGO_PHYSICS_RULES.ropeLength * Math.sin(CARGO_PHYSICS_RULES.maximumAngle);
                const box = { left: x + Math.min(h.left, -47 - swing - COLLISION_RULES.cargoHalfSize) - m,
                    right: x + Math.max(h.right, -47 + swing + COLLISION_RULES.cargoHalfSize) + m,
                    top: y + h.top - m, bottom: y + 453 + 2 * COLLISION_RULES.cargoHalfSize + m };
                const bodies = i <= (plan.departure_segments || 0) ? [hullBox(x, y), cargoBox(x - 47, y + 453 + COLLISION_RULES.cargoHalfSize)] : [box];
                assert.ok(bodies.every((body) => OBSTACLES.every((o) => !overlaps(body, o))), 'reference must not cross a building, beam or ground');
            }
        }
        near(length, plan.length);
        const end = plan.path.at(-1);
        assert.ok(end.x - 47 >= zone.x - 1e-6 && end.x - 47 <= zone.x + zone.width + 1e-6);
        assert.ok(end.y + 453 + COLLISION_RULES.cargoHalfSize >= zone.y - 1e-6 && end.y + 453 + COLLISION_RULES.cargoHalfSize <= zone.y + zone.height + 1e-6);
    }
});

test('unreachable reference is unavailable rather than a fabricated straight path or zero score', () => {
    const wall = [{ id: 'wall', x: 600, y: -1000, width: 50, height: 2000 }];
    assert.ok(referenceGeometry(wall).length === 1);
    const field = prepareReference({ x: 1295, y: 408, width: 120, height: 120 }, bounds, wall);
    assert.equal(field.from({ x: 0, y: 0 }), null);
    const q = new RouteQuality(field);
    q.begin(0, { x: 0, y: 0 });
    q.observe(1000, { x: 1400, y: 0 }, true, []);
    assert.equal(q.scores(), null);
});

test('twenty percent length allowance is free; pauses/time do not lower efficiency', () => {
    const q = quality();
    q.observe(1000, { x: 1200, y: 0 }, true, []);
    assert.deepEqual(q.scores(), { C: 100, E: 100, R: 100 });
    q.observe(20000, { x: 1200, y: 0 }, true, []);
    assert.deepEqual(q.scores(), { C: 100, E: 100, R: 100 });
    const longer = quality();
    longer.observe(1000, { x: 1500, y: 0 }, true, []);
    near(longer.scores().E, 80);
    near(longer.scores().R, 96);
});

test('C counts episodes and union duration, including after first B while path/E stay frozen', () => {
    const q = quality();
    q.observe(100, { x: 100, y: 0 }, false, [contact()]);
    q.observe(1100, { x: 1000, y: 0 }, true, [contact(), contact('crane-beam', 'cargo', 'bottom')]);
    near(q.scores().C, 100 * Math.exp(-0.15));
    near(q.scores().R, 0.8 * 100 * Math.exp(-0.15) + 0.2 * 100);
    assert.equal(q.count, 1);
    assert.equal(q.contactMs, 1000);
    const path = q.pathLength;
    q.observe(2100, { x: 1100, y: 0 }, true, []);
    assert.equal(q.pathLength, path);
    assert.equal(q.contactMs, 2000);
    q.observe(2350, { x: 1100, y: 0 }, true, [contact()]);
    assert.equal(q.count, 2);
    near(q.scores().C, 100 * Math.exp(-0.30));
    assert.equal(q.snapshot().path_duration_ms, 1100);
});

test('allowed B cargo/roof contact is exempt; body, side, ground and outside-B roof contacts still count', () => {
    const q = quality(100);
    q.observe(100, { x: 100, y: 0 }, true, [contact('building-b', 'cargo', 'top')]);
    q.observe(1100, { x: 100, y: 0 }, true, [contact('building-b', 'cargo', 'top')]);
    assert.equal(q.scores().C, 100);
    for (const [id, body, side, inside] of [['building-b', 'helicopter', 'top', true],
        ['building-b', 'cargo', 'left', true], ['ground', 'cargo', 'top', true], ['building-b', 'cargo', 'top', false]]) {
        const r = quality(100);
        r.observe(100, { x: 100, y: 0 }, inside, [contact(id, body, side)]);
        r.observe(1100, { x: 100, y: 0 }, inside, [contact(id, body, side)]);
        assert.equal(r.count, 1);
        near(r.scores().C, 100 * Math.exp(-0.15));
    }
});

test('inactivity and incomplete transfers never earn high R; reaching B preserves R on delivery failure', () => {
    assert.deepEqual(new RouteQuality(null).scores(), { C: null, E: 0, R: 0 });
    const q = quality();
    q.observe(1000, { x: 100, y: 0 }, false, []);
    assert.deepEqual(q.scores(), { C: 100, E: 0, R: 0 });
    q.observe(2000, { x: 1200, y: 0 }, true, []);
    assert.equal(q.scores().R, 100);
    assert.equal(calculateFit(100, 100, 0, q.scores().R), 80);
});

test('series R is an arithmetic attempt mean and unavailable C is not a measured zero', () => {
    const attempts = [0, 50, 100].map((R, i) => ({ status: i ? 'success' : 'failure',
        metrics: { G: 80, W: 75, C: i ? R : null, E: R, R, S: i ? 100 : 0, FIT: calculateFit(80, 75, i ? 100 : 0, R) } }));
    const series = calculateSeriesMetrics(attempts);
    assert.equal(series.R, 50);
    assert.equal(series.E, 50);
    assert.equal(series.C, null);
    near(series.FIT, calculateFit(80, 75, 200 / 3, 50));
    attempts[0].metrics.R = NaN;
    assert.equal(calculateSeriesMetrics(attempts), null);
});

test('FIT rejects unavailable/out-of-range route scores rather than treating them as measured zero', () => {
    for (const R of [null, NaN, Infinity, -1, 101]) assert.equal(calculateFit(100, 100, 100, R), null);
    assert.equal(calculateFit(100, 100, 100, 100), 100);
    assert.equal(calculateFit(20, 50, 100, 90), calculateFit(90, 20, 100, 50));
    assert.equal(calculateFit(20, 50, 100, 90), calculateFit(50, 90, 100, 20));
});

test('valid roof-adjacent pickup gets a short physical departure into padded space', () => {
    const field = prepareReference({ x: 1295, y: 408, width: 120, height: 120 }, bounds);
    const physical = referenceGeometry(OBSTACLES, 0);
    const padded = referenceGeometry();
    for (const y of [-11.4, -10.6, -9.4, -7.4]) {
        const start = { x: 0, y };
        const plan = field.from(start);
        assert.ok(plan, `valid pickup at y=${y} must have a reference`);
        assert.equal(plan.departure_clearance_relaxed, true);
        assert.deepEqual(plan.path[0], start);
        assert.ok(plan.length > 1400);
        if (plan.departure_segments) {
            for (let i = 1; i <= plan.departure_segments; i++) {
                const a = plan.path[i - 1], b = plan.path[i];
                for (let t = 0; t <= 100; t++) {
                    const x = a.x + (b.x - a.x) * t / 100, y = a.y + (b.y - a.y) * t / 100;
                    assert.ok([hullBox(x, y), cargoBox(x - 47, y + 453 + COLLISION_RULES.cargoHalfSize)].every((body) => OBSTACLES.every((o) => !overlaps(body, o))));
                }
            }
        } else assert.ok(referenceSegmentFree(plan.path[0], plan.path[1], physical, bounds));
        for (let i = (plan.departure_segments || 1) + 1; i < plan.path.length; i++) assert.ok(referenceSegmentFree(plan.path[i - 1], plan.path[i], padded, bounds));
    }
    assert.equal(field.from({ x: 0, y: -6.4 }), null, 'an actually penetrating start must not be disguised as safe');
});

test('route contact episodes merge brief gaps without adding gap time to the score', () => {
    const q = quality();
    q.observe(100, { x: 100, y: 0 }, false, [contact()]);
    q.observe(200, { x: 100, y: 0 }, false, []);
    q.observe(300, { x: 100, y: 0 }, false, [contact()]);
    q.observe(400, { x: 100, y: 0 }, false, []);
    assert.equal(q.count, 1);
    assert.equal(q.contactMs, 200);
    near(q.scores().C, 100 * Math.exp(-0.10 - 0.05 * 0.2));
    q.observe(650, { x: 100, y: 0 }, false, [contact()]);
    assert.equal(q.count, 2);
});
