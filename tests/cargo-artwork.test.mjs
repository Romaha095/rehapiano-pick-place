import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { HelicopterRenderer, cargoImageForBand } from '../assets/helicopter-renderer.js';
import { HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { COLLISION_RULES } from '../assets/building-collisions.js';

test('pickup marker, artwork, collision size and attached hook agree', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const image = html.match(/<image id="cargo-image"[^>]+>/)[0];
    const marker = html.match(/<g id="pickup-marker">([\s\S]*?)<\/g>/)[1];
    const width = Number(image.match(/width="([\d.]+)"/)[1]);
    const top = Number(image.match(/y="([\d.]+)"/)[1]);
    const markerY = Number(marker.match(/cy="([\d.]+)"/)[1]);
    assert.equal(width, 2 * COLLISION_RULES.cargoHalfSize);
    assert.ok(Math.abs(top - markerY - 1.6) < 1e-9);
    const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
    const attempt = new HelicopterAttempt(flight);
    attempt.start(0);
    assert.ok(Math.abs(attempt.cargo.y - COLLISION_RULES.cargoHalfSize - markerY) < 1e-9);
    attempt.update(0, 50, true);
    attempt.update(200, 50, true);
    assert.equal(attempt.phase, 'carrying');
    assert.ok(Math.abs(attempt.cargo.y - COLLISION_RULES.cargoHalfSize - attempt.physics.hook.y) < 1e-9);
});

test('all supported force bands select the agreed cargo artwork', () => {
    for (const [min, max, name] of [
        [10, 90, 'concrete-block'], [15, 85, 'concrete-block'], [20, 80, 'concrete-block'],
        [25, 75, 'ceramic-tiles'], [30, 70, 'ceramic-tiles'],
        [35, 65, 'glass-window'], [40, 60, 'glass-window'],
    ]) assert.equal(cargoImageForBand(min, max), `assets/images/cargo/cargo-${name}.svg?v=2`);
});

test('renderer follows applied attempt rules across new series and rollback', () => {
    const elements = new Map();
    const root = { getElementById(id) {
        if (!elements.has(id)) elements.set(id, { dataset: {}, style: { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } }, attributes: {},
            setAttribute(key, value) { this.attributes[key] = value; },
            removeAttribute(key) { delete this.attributes[key]; } });
        return elements.get(id);
    }, querySelectorAll() { return []; } };
    const renderer = new HelicopterRenderer(root);
    const flight = new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
    const attempt = new HelicopterAttempt(flight);
    const render = (now) => renderer.render(flight, { kind: 'calibrated', value: 50 }, '', now, attempt);
    const image = root.getElementById('cargo-image');

    attempt.start(0, { configuration: { rules: { forceMin: 20, forceMax: 80 } } });
    render(0);
    assert.match(image.attributes.href, /concrete-block\.svg\?v=2$/);
    attempt.start(100, { configuration: { rules: { forceMin: 25, forceMax: 75 } } });
    render(100);
    assert.match(image.attributes.href, /ceramic-tiles\.svg\?v=2$/);
    attempt.start(200, { configuration: { rules: { forceMin: 35, forceMax: 65 } } });
    render(200);
    assert.match(image.attributes.href, /glass-window\.svg\?v=2$/);
    attempt.start(300, { configuration: { rules: { forceMin: 20, forceMax: 80 } } });
    render(300);
    assert.match(image.attributes.href, /concrete-block\.svg\?v=2$/);
});
