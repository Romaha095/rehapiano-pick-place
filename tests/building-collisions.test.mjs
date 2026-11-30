import assert from 'node:assert/strict';
import test from 'node:test';
import { OBSTACLES, GROUND, COLLISION_RULES, CollisionTracker, cargoBox, hullBox, overlaps, slideBodies, contactDetails, constrainSwing } from '../assets/building-collisions.js';

test('decorative solids block movement and report the supporting object', () => {
    const checks = [
        { box: { left: 700, right: 720, top: 240, bottom: 260 }, dy: 70, parent: 'building-middle' },
        { box: { left: 1030, right: 1050, top: 250, bottom: 270 }, dy: -90, parent: 'crane-beam' },
        { box: { left: 300, right: 320, top: 340, bottom: 360 }, dy: 80, parent: 'ground' },
    ];
    for (const { box, dy, parent } of checks) {
        const hits = new Set();
        const details = [];
        const movement = slideBodies([box], 0, dy, OBSTACLES, hits, details);
        assert.ok(Math.abs(movement.y) < Math.abs(dy));
        assert.ok(hits.has(parent));
        assert.ok(details.some((detail) => detail.obstacle_id === parent));
    }
});
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { CargoPhysics, CARGO_PHYSICS_RULES } from '../assets/cargo-physics.js';

test('swept bodies cannot tunnel through thin walls and retain tangential movement or retreat', () => {
    const box = { left: 0, right: 2, top: 0, bottom: 2 };
    const wall = { id: 'wall', x: 10, y: -100, width: 1, height: 200 };
    assert.deepEqual(slideBodies([box], 1000, 0, [wall]), { x: 8, y: 0 });
    assert.deepEqual(slideBodies([box], 20, 5, [wall]), { x: 8, y: 5 });
    const touching = { ...box, left: 8, right: 10 };
    assert.deepEqual(slideBodies([touching], 10, 10, [wall]), { x: 0, y: 10 });
    assert.deepEqual(slideBodies([touching], -5, 0, [wall]), { x: -5, y: 0 });
});

test('the earliest helicopter or cargo hit blocks their common translation', () => {
    const bodies = [{ left: 0, right: 2, top: 0, bottom: 2 }, { left: 3, right: 5, top: 10, bottom: 12 }];
    const wall = { id: 'wall', x: 10, y: 9, width: 10, height: 20 };
    assert.deepEqual(slideBodies(bodies, 20, 0, [wall]), { x: 5, y: 0 });
    const floor = { id: 'floor', x: -100, y: 10, width: 200, height: 1 };
    assert.deepEqual(slideBodies([bodies[0]], 0, 1000, [floor]), { x: 0, y: 8 });
});

test('continuous contact is one episode, duration is union time, separation permits a new episode', () => {
    const tracker = new CollisionTracker(0);
    tracker.observe(100, ['a']);
    tracker.observe(1100, ['a', 'b']);
    tracker.observe(2100, []);
    assert.deepEqual(tracker.snapshot(), { count: 1, contact_ms: 2000 });
    tracker.observe(2500, ['b']);
    tracker.observe(3000, []);
    assert.deepEqual(tracker.snapshot(), { count: 2, contact_ms: 2500 });
});

test('cargo swing is constrained without shortening the rope or penetrating a wall', () => {
    const cargo = { x: 0, y: 0 };
    const physics = new CargoPhysics(cargo);
    physics.attach(0, 0, 0);
    const wall = { id: 'wall', x: 40, y: 80, width: 20, height: 100 };
    physics.angle = constrainSwing(physics, 0, 0.3, CARGO_PHYSICS_RULES.ropeLength, [wall]);
    physics.place();
    assert.ok(physics.angle > 0 && physics.angle < 0.3);
    assert.ok(!overlaps(cargoBox(cargo.x, cargo.y), wall));
    assert.ok(Math.abs(Math.hypot(physics.hook.x, physics.hook.y) - 116) < 1e-9);
    assert.ok(constrainSwing(physics, physics.angle, -0.2, 116, [wall]) < 0);
});

function setup() {
    const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
    const events = [];
    const attempt = new HelicopterAttempt(flight, (category, type, data, sensor) => events.push({ category, type, data, sensor }));
    let now = 0;
    attempt.start(now);
    flight.start(now);
    const move = (x, y, ms, force = 50) => {
        flight.input(x, y, now);
        const end = now + ms;
        while (now < end) {
            now = Math.min(now + 10, end);
            flight.input(x, y, now);
            attempt.update(now, force, x === 0 && y === 0);
            for (const building of OBSTACLES) {
                assert.ok(!overlaps(hullBox(flight.x, flight.y), building), `hull penetrated ${building.id}`);
                if (attempt.physics.mode === 'attached') assert.ok(!overlaps(cargoBox(attempt.cargo.x, attempt.cargo.y), building), `cargo penetrated ${building.id}`);
            }
        }
    };
    return { flight, attempt, events, move };
}

test('attached cargo blocks below the hull; pushing, sliding, retreat and a second impact preserve attachment', () => {
    const r = setup();
    r.move(0, 0, 240);
    r.move(0, -1, 400); // The hull clears the scaffolding, but the cargo hits it.
    r.move(1, 0, 4000);
    assert.ok(r.flight.x > 250 && r.flight.x < 300);
    assert.ok(r.attempt.collisions.detailsSnapshot().some((c) => c.obstacle_id === 'ground' && c.body === 'cargo'));
    assert.equal(r.attempt.collisions.count, 1);
    assert.ok(r.attempt.collisions.contactMs > 1000);
    assert.equal(r.attempt.physics.mode, 'attached');
    const count = r.attempt.collisions.count;
    r.move(1, -1, 1000); // Slide up the wall and clear the building.
    assert.ok(r.flight.y < -200);
    r.move(-1, 0, 500);
    r.move(0, 1, 500);
    r.move(1, 0, 1000);
    assert.ok(r.attempt.collisions.count > count);
    assert.equal(r.attempt.active, true);
    assert.ok(r.events.some((e) => e.data.target === 'ground_collision' && e.data.state === 'contact_start'));
    assert.ok(r.events.some((e) => e.data.target === 'ground_collision' && e.data.state === 'contact_end'));
});

test('pickup and delivery roofs remain usable; results freeze diagnostics and restart resets them', () => {
    const r = setup();
    r.move(0, 0, 240);
    r.move(0, 1, 1000);
    assert.ok(r.flight.y <= 7.000001);
    assert.equal(r.attempt.phase, 'carrying');
    r.move(0, -1, 1050);
    r.move(0, 0, 300);
    r.move(1, 0, 3834);
    r.move(0, 0, 300);
    r.move(0, 1, (-28 - r.flight.y) / 240 * 1000);
    r.move(0, 0, 300);
    r.move(1, 0, 1950);
    r.move(0, 0, 4000);
    r.move(0, 0, 240, 0);
    assert.equal(r.attempt.result.status, 'success');
    const passages = r.attempt.result.obstacle_passages;
    assert.ok(passages.find((p) => p.obstacle_id === 'building-middle').routes.above >= 1);
    assert.ok(passages.find((p) => p.obstacle_id === 'crane-beam').routes.below >= 1);
    assert.ok(r.attempt.result.collisions.count >= 1);
    const saved = structuredClone(r.attempt.result.collisions);
    r.attempt.advanceVisual(30000);
    assert.deepEqual(r.attempt.result.collisions, saved);
    r.attempt.start(31000);
    assert.deepEqual(r.attempt.collisions.snapshot(), { count: 0, contact_ms: 0 });
});

test('unloaded helicopter stops on visible ground, slides, takes off and counts another landing', () => {
    const r = setup();
    r.flight.x = 1690; // Start above a clear section of ground beyond B.
    r.move(0, 1, 2000, 0);
    assert.ok(Math.abs(hullBox(r.flight.x, r.flight.y).bottom - GROUND.y) < 1e-6);
    assert.equal(r.attempt.collisions.count, 1);
    assert.ok(r.attempt.collisions.contactMs > 500);
    const x = r.flight.x;
    r.move(-1, 0, 20, 0);
    assert.ok(r.flight.x < x);
    assert.equal(r.attempt.collisions.count, 1);
    r.move(0, -1, 400, 0);
    assert.deepEqual(r.attempt.collisions.contacts, []);
    r.move(0, 1, 500, 0);
    assert.equal(r.attempt.collisions.count, 2);
    assert.equal(r.attempt.phase, 'pickup');
    assert.ok(r.events.some((e) => e.data.target === 'ground_collision' && e.data.state === 'contact_start' && e.data.obstacles.includes('ground')));
    assert.ok(r.events.some((e) => e.data.target === 'ground_collision' && e.data.state === 'contact_end'));
});

test('attached cargo blocks descent at ground level while preserving flight, rope length and grip', () => {
    const r = setup();
    r.move(0, 0, 240);
    r.flight.x = 1690;
    r.attempt.physics.attach(240, r.flight.x - 47, r.flight.y + 337);
    r.move(0, 1, 2000);
    assert.ok(r.attempt.cargo.y + COLLISION_RULES.cargoHalfSize <= GROUND.y + 1e-6);
    assert.ok(r.flight.y > 145 && r.flight.y < 148);
    assert.equal(r.attempt.collisions.count, 1);
    assert.ok(r.attempt.collisions.contactMs > 1000);
    assert.ok(hullBox(r.flight.x, r.flight.y).bottom < GROUND.y);
    assert.equal(r.attempt.physics.mode, 'attached');
    const x = r.flight.x;
    r.move(1, 0, 100);
    assert.ok(r.flight.x > x);
    r.move(0, -1, 300);
    assert.ok(r.attempt.cargo.y + COLLISION_RULES.cargoHalfSize < GROUND.y);
    assert.ok(!r.attempt.collisions.contacts.includes('ground'));
    assert.equal(r.attempt.physics.mode, 'attached');
    assert.ok(Math.abs(Math.hypot(r.attempt.physics.hook.x - (r.flight.x - 47),
        r.attempt.physics.hook.y - (r.flight.y + 337)) - 116) < 1e-9);
});

test('detailed episodes distinguish bodies/faces and integrate held command independently of global union', () => {
    const t = new CollisionTracker(0);
    const hull = { obstacle_id: 'beam', body: 'helicopter', side: 'bottom' };
    const cargo = { obstacle_id: 'beam', body: 'cargo', side: 'left' };
    t.observe(100, ['beam'], [hull, hull], { x: 0, y: -1 });
    assert.equal(t.transitions.length, 1);
    t.observe(300, ['beam'], [hull, cargo], { x: 1, y: 0 });
    t.observe(500, ['beam'], [cargo], { x: 0, y: 0 });
    t.observe(700, [], []);
    assert.deepEqual(t.snapshot(), { count: 1, contact_ms: 600 });
    assert.deepEqual(t.obstacleSnapshot(), [{ obstacle_id: 'beam', count: 1, contact_ms: 600 }]);
    const records = t.detailsSnapshot();
    assert.equal(records[0].contact_ms, 400);
    assert.equal(records[0].command_ms.into, 200);
    assert.equal(records[0].command_ms.along, 200);
    assert.equal(records[1].contact_ms, 400);
    assert.equal(records[1].command_ms.right, 200);
    assert.equal(records[1].command_ms.neutral, 200);
    t.observe(800, ['beam'], [hull], { x: 0, y: 1 });
    t.observe(900, [], []);
    assert.equal(t.detailsSnapshot()[0].count, 2);
    assert.equal(t.detailsSnapshot()[0].command_ms.away, 100);
    assert.equal(records[0].count, 1, 'Snapshots must not retain live references');
});

test('swept and resting attribution use obstacle faces including corner contacts', () => {
    const obstacle = { id: 'box', x: 10, y: 10, width: 10, height: 10 };
    const contacts = [];
    slideBodies([{ left: 0, right: 2, top: 0, bottom: 2 }], 20, 20, [obstacle], new Set(), contacts);
    assert.deepEqual(contacts.map((c) => c.side).sort(), ['left', 'top']);
    const bottom = contactDetails([{ left: 12, right: 14, top: 20, bottom: 22 }], [obstacle]);
    assert.deepEqual(bottom, [{ obstacle_id: 'box', body: 'helicopter', side: 'bottom' }]);
});

test('crane beam blocks high flight but permits descent underneath and identifies an underside impact', () => {
    const r = setup();
    r.move(0, 0, 240);
    r.move(0, -1, 1050);
    r.move(1, 0, 4300);
    assert.ok(r.attempt.collisions.detailsSnapshot().some((c) => c.obstacle_id === 'crane-beam' && c.side === 'left' && c.body === 'cargo'));
    r.move(-1, 0, 300); // Back away from the suspended module before descending.
    r.move(0, 0, 300);
    r.move(0, 1, (-28 - r.flight.y) / 240 * 1000);
    r.move(0, 0, 300);
    r.move(1, 0, 900);
    assert.ok(r.flight.x > 1080);
    r.move(0, -1, 500);
    assert.ok(Math.abs(hullBox(r.flight.x, r.flight.y).top - 241.874) < 1e-6);
    assert.ok(r.attempt.collisions.detailsSnapshot().some((c) => c.obstacle_id === 'crane-beam' && c.side === 'bottom' && c.body === 'helicopter'));
    r.move(0, 1, 200);
    assert.ok(r.attempt.active);
    assert.equal(r.attempt.physics.mode, 'attached');
    r.attempt.interrupt('stopped');
    const saved = r.attempt.result.collisions;
    assert.ok(saved.details.some((c) => c.obstacle_id === 'crane-beam'));
    assert.ok(saved.by_obstacle.some((c) => c.obstacle_id === 'crane-beam'));
    assert.equal(r.attempt.collisions.activeDetails.size, 0);
    assert.ok(r.events.some((e) => e.data.target === 'obstacle_contact' && e.data.side === 'bottom' && e.data.command.y < 0));
    r.attempt.start(30000);
    assert.deepEqual(r.attempt.collisions.detailsSnapshot(), []);
    assert.ok(saved.details.length > 0);
});

test('brief contact gaps merge counts without extending contact duration or physical contact', () => {
    const t = new CollisionTracker(0);
    const hit = { obstacle_id: 'wall', body: 'cargo', side: 'left' };
    t.observe(0, ['wall'], [hit]);
    for (let n = 0; n < 10; n++) {
        const end = n * 20 + 10;
        t.observe(end, [], []);
        assert.deepEqual(t.contacts, []);
        t.observe(end + 10, ['wall'], [hit]);
    }
    t.observe(210, [], []);
    assert.equal(t.count, 1);
    assert.equal(t.contactMs, 110);
    assert.equal(t.obstacleSnapshot()[0].count, 1);
    assert.equal(t.detailsSnapshot()[0].count, 1);
    assert.equal(t.detailsSnapshot()[0].contact_ms, 110);
    t.observe(460, ['wall'], [hit]);
    assert.equal(t.count, 2);
    assert.equal(t.obstacleSnapshot()[0].count, 2);
    assert.equal(t.detailsSnapshot()[0].count, 2);
});
