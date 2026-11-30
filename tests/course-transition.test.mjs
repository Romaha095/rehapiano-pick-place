import assert from 'node:assert/strict';
import test from 'node:test';
import { HelicopterRenderer } from '../assets/helicopter-renderer.js';
import { buildCourse, MEDIUM_GENOTYPE } from '../assets/course-geometry.js';

function renderer(reducedMotion = false) {
    const elements = new Map();
    const root = { getElementById(id) {
        if (!elements.has(id)) elements.set(id, {
            attributes: {}, style: { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } },
            setAttribute(key, value) { this.attributes[key] = value; },
            removeAttribute(key) { delete this.attributes[key]; },
        });
        return elements.get(id);
    } };
    return { view: new HelicopterRenderer(root, { reducedMotion }), elements };
}
const key = (series) => ({ mode: 'simulation', session: 1, series });

test('course changes animate building and crane geometry and fade highlights', () => {
    const { view, elements } = renderer();
    const before = buildCourse(MEDIUM_GENOTYPE);
    const after = buildCourse({ ...MEDIUM_GENOTYPE, buildingHeight: 370 });
    view.applyCourse(before, 0, key(1));
    view.applyCourse(after, 100, key(2));
    const building = elements.get('building-middle');
    assert.equal(Number(building.attributes.height), 322);
    assert.equal(building.attributes['data-course-change'], 'true');
    view.updateCourseTransition(700);
    assert.equal(Number(building.attributes.height), 346);
    assert.equal(Number(elements.get('middle-vent').attributes.y), (before.visuals.find(v => v.id === 'middle-vent').attributes.y + after.visuals.find(v => v.id === 'middle-vent').attributes.y) / 2);
    view.updateCourseTransition(2000);
    assert.equal(Number(building.attributes.height), 370);
    assert.equal(building.attributes['data-course-change'], undefined);

    const moved = buildCourse({ ...MEDIUM_GENOTYPE, buildingHeight: 370, secondModuleX: 1060 });
    view.applyCourse(moved, 2100, key(3));
    view.updateCourseTransition(2700);
    assert.equal(Number(elements.get('crane-beam-2').attributes.x), 1035);
    assert.match(elements.get('crane-cables-2').attributes.d, /1100/);
});

test('added and removed obstacles fade, and reduced motion skips geometry animation', () => {
    const { view, elements } = renderer();
    const easy = buildCourse({ ...MEDIUM_GENOTYPE, courseLevel: 0 });
    const medium = buildCourse(MEDIUM_GENOTYPE);
    view.applyCourse(easy, 0, key(1));
    view.applyCourse(medium, 10, key(2));
    const beam = elements.get('crane-beam-2');
    assert.equal(beam.style.opacity, '0');
    view.updateCourseTransition(610);
    assert.equal(beam.style.opacity, '0.5');
    view.updateCourseTransition(1910);
    view.applyCourse(easy, 2000, key(3));
    view.updateCourseTransition(3900);
    assert.equal(beam.attributes.display, 'none');
    const reduced = renderer(true);
    reduced.view.applyCourse(easy, 0, key(1));
    reduced.view.applyCourse(medium, 10, key(2));
    assert.equal(reduced.elements.get('crane-beam-2').style.opacity, '1');
});

test('cargo artwork crossfades only when the force band changes its type', () => {
    const { view, elements } = renderer();
    const flight = { x: 0, y: 0, running: false };
    const reading = { kind: 'missing' };
    const preview = { from: { forceMin: 20, forceMax: 80 }, to: { forceMin: 30, forceMax: 70 },
        progress: 0.5, glow: 1, cargoChanged: true };
    view.render(flight, reading, '', 0, null, null, undefined, null, preview);
    const current = elements.get('cargo-image');
    const next = elements.get('cargo-image-next');
    assert.match(current.attributes.href, /concrete-block/);
    assert.match(next.attributes.href, /ceramic-tiles/);
    assert.equal(current.attributes.opacity, '0.5');
    assert.equal(next.attributes.opacity, '0.5');
    assert.equal(next.attributes['data-course-change'], 'true');
    view.render(flight, reading, '', 100, null, null, undefined, null, { ...preview, progress: 1, glow: 0 });
    assert.equal(next.attributes.opacity, '1');
    assert.equal(next.attributes['data-course-change'], undefined);
    view.render(flight, reading, '', 200);
    assert.equal(next.attributes.opacity, '0');
    assert.equal(current.attributes.opacity, '1');
});
