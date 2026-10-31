import assert from 'node:assert/strict';
import test from 'node:test';
import { updateDeliveryCoach, renderDeliveryMotion } from '../assets/delivery-coach.js';
import { AttemptMetrics } from '../assets/attempt-metrics.js';

function setup() {
    const elements = new Map();
    const root = { getElementById(id) {
        if (!elements.has(id)) elements.set(id, { hidden: false, style: {}, attrs: {}, textContent: '',
            setAttribute(key, value) { this.attrs[key] = value; } });
        return elements.get(id);
    } };
    const attempt = { active: true, phase: 'carrying', inside: () => true,
        windowStartedAt: null, windowComplete: false, progress: 0,
        metrics: new AttemptMetrics(), zone: { x: 1295, y: 408, width: 120, height: 120 } };
    const state = { x: 0, y: 0, toleranceX: 0.05, toleranceY: 0.05, inZone: true, neutral: true };
    const t = (key, params = {}) => `${key}${params.seconds ? `:${params.seconds}` : ''}`;
    const render = () => updateDeliveryCoach(root, attempt, state, t);
    return { root, get: root.getElementById, attempt, state, render };
}

test('coach shows a central dot and preparation ring that stays steady during a short excursion', () => {
    const { get, attempt, state, render } = setup();
    assert.equal(render(), 'centre');
    assert.equal(get('neutral-dot').style.left, '50%');
    assert.equal(get('neutral-dot').style.top, '50%');
    attempt.metrics.preparedMs = 250;
    assert.equal(render(), 'prepare');
    assert.equal(get('coach-ring').attrs['aria-valuenow'], '50');
    const title = get('coach-title').textContent;
    state.x = 0.06;
    state.neutral = false;
    assert.equal(render(), 'prepare');
    assert.equal(get('coach-title').textContent, title);
    assert.equal(get('neutral-arrow').hidden, false);
    assert.equal(get('neutral-status').textContent, 'cargo.coach.preparing');
    attempt.metrics.preparedMs = 0;
    assert.equal(render(), 'centre');
});

test('measurement ring advances without restarting; release cue requires cargo inside B', () => {
    const { get, attempt, render } = setup();
    attempt.windowStartedAt = 1000;
    attempt.progress = 0.6;
    assert.equal(render(), 'measure');
    assert.equal(get('coach-title').textContent, 'cargo.coach.measure:1');
    assert.equal(get('coach-ring').attrs['aria-valuenow'], '60');
    attempt.windowComplete = true;
    attempt.progress = 1;
    attempt.inside = () => false;
    assert.equal(render(), 'return');
    attempt.inside = () => true;
    assert.equal(render(), 'release');
    assert.equal(get('coach-ring').attrs['aria-valuenow'], '100');
});

test('off-scale tilt is indicated with text and a correction arrow; results/missing poses hide the coach', () => {
    const { root, get, attempt, state, render } = setup();
    state.x = 10;
    state.neutral = false;
    render();
    assert.equal(get('neutral-dot').style.left, '94%');
    assert.equal(get('neutral-status').textContent, 'cargo.neutral_offscale');
    assert.equal(get('neutral-arrow').style.transform, 'rotate(-180deg)');
    attempt.active = false;
    assert.equal(render(), null);
    assert.equal(get('delivery-coach').hidden, true);
    attempt.active = true;
    updateDeliveryCoach(root, attempt, null, (key) => key);
    assert.equal(get('delivery-coach').hidden, true);
});

test('fixed lower-left indicator has no B-relative positioning or layout reads', () => {
    const { get, render } = setup();
    get('rescue-scene').getBoundingClientRect = () => { throw new Error('Map-dependent placement'); };
    render();
    assert.equal(get('delivery-coach').style.left, undefined);
    assert.equal(get('delivery-coach').style.top, undefined);
    assert.equal(get('delivery-coach').style.width, undefined);
});

test('motion updates between text refreshes without advancing metrics or reading layout', () => {
    const { root, get, attempt, state, render } = setup();
    render();
    const title = get('coach-title').textContent;
    const metrics = JSON.stringify(attempt.metrics);
    get('rescue-scene').getBoundingClientRect = () => { throw new Error('Layout read in animation'); };
    for (let frame = 0; frame < 60; frame++) {
        state.x = frame * state.toleranceX / 60;
        renderDeliveryMotion(root, attempt, state);
        assert.ok(Math.abs(parseFloat(get('neutral-dot').style.left) - (50 + 25 * frame / 60)) < 1e-9);
        assert.equal(get('coach-title').textContent, title);
    }
    assert.equal(JSON.stringify(attempt.metrics), metrics);
    renderDeliveryMotion(root, attempt, null);
    assert.equal(get('delivery-coach').hidden, true);
});
