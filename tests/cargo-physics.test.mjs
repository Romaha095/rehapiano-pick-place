import assert from 'node:assert/strict';
import test from 'node:test';
import { COLLISION_RULES } from '../assets/building-collisions.js';
import { CargoPhysics } from '../assets/cargo-physics.js';

test('acceleration causes lag and oscillations decay when the anchor stops', () => {
    const cargo = { x: 0, y: 0 };
    const physics = new CargoPhysics(cargo);
    physics.attach(0, 0, 200);
    physics.carry(100, 20, 200);
    assert.ok(physics.angle < 0);
    assert.ok(cargo.x < 20);
    for (let now = 110; now <= 6100; now += 10) physics.carry(now, 20, 200);
    assert.ok(Math.abs(physics.angle) < 0.005);
    assert.ok(Math.abs(Math.hypot(physics.hook.x - 20, physics.hook.y - 200) - 116) < 1e-9);
});

test('released cargo accelerates downward and lands on a roof from above', () => {
    const cargo = { x: 0, y: 0 };
    const physics = new CargoPhysics(cargo);
    physics.attach(0, 0, 200);
    const initialY = cargo.y;
    physics.release(0);
    physics.fall(100);
    assert.ok(cargo.y > initialY);
    assert.ok(physics.vy > 0);
    for (let now = 120; now <= 2000; now += 20) physics.fall(now);
    assert.equal(physics.mode, 'landed');
    assert.equal(cargo.y + COLLISION_RULES.cargoHalfSize, 508);
    assert.equal(physics.vy, 0);
});

test('scenery below already-crossed ground still has a visible landing limit', () => {
    const cargo = { x: 0, y: 0 };
    const physics = new CargoPhysics(cargo);
    physics.attach(0, 900, 600);
    physics.release(0);
    for (let now = 20; now <= 2000; now += 20) physics.fall(now);
    assert.equal(physics.mode, 'landed');
    assert.equal(cargo.y + COLLISION_RULES.cargoHalfSize, 900);
});

test('swing results are consistent across input scheduler frequencies', () => {
    const run = (step) => {
        const cargo = { x: 0, y: 0 };
        const physics = new CargoPhysics(cargo);
        physics.attach(0, 0, 200);
        for (let now = step; now <= 2000; now += step) physics.carry(now, Math.min(now, 500) * 0.1, 200);
        return physics.angle;
    };
    assert.ok(Math.abs(run(10) - run(20)) < 0.01);
});
