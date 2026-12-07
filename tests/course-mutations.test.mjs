import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MEDIUM_COURSE, MEDIUM_GENOTYPE, buildCourse, buildCourseGeometry, buildMediumCourse } from '../assets/course-geometry.js';
import { COURSE_GENES, mutateCourse } from '../assets/course-mutations.js';
import { MINIMUM_COURSE_RESERVE, measureCourseDifficulty, validateCourseGeometry } from '../assets/course-validation.js';
import { CARGO_RULES, HelicopterAttempt } from '../assets/helicopter-attempt.js';
import { HelicopterFlight } from '../assets/helicopter-flight.js';
import { HelicopterRenderer } from '../assets/helicopter-renderer.js';
import { POSITION_OFFSETS } from '../assets/helicopter-session.js';
import { prepareReference } from '../assets/route-quality.js';

const zonesAt = (x = MEDIUM_COURSE.defaultZone.x) => POSITION_OFFSETS.map((offset) => ({ ...MEDIUM_COURSE.defaultZone, x: x + offset }));
const makeContext = (maxSpeed = 276) => ({
    zones: zonesAt(), flight: new HelicopterFlight({ maxSpeed, verticalMaxSpeed: 240, staleMs: 500 }),
    timeoutMs: CARGO_RULES.timeoutMs,
});

test('the MEDIUM genotype is immutable and the second module has one step available on each side of the start', () => {
    assert.deepEqual(MEDIUM_COURSE.config.genotype, { version: 2, courseLevel: 1, firstModuleBottom: 90,
        secondModuleBottom: 230, secondModuleX: 1010, buildingHeight: 322 });
    assert.throws(() => { MEDIUM_COURSE.config.genotype.secondModuleBottom = 250; }, TypeError);
    assert.equal(Object.isFrozen(MEDIUM_GENOTYPE), true);
    const context = makeContext();
    assert.equal(mutateCourse(MEDIUM_COURSE, 'secondModuleBottom', 'harder', context).mutation.to, 240);
    assert.equal(mutateCourse(MEDIUM_COURSE, 'secondModuleBottom', 'easier', context).mutation.to, 220);
    const aboveLimit = validateCourseGeometry(buildMediumCourse({ ...MEDIUM_GENOTYPE, secondModuleBottom: 250 }), context);
    assert.equal(aboveLimit.reason, 'insufficient_clearance');
    assert.equal(aboveLimit.section, 'under2');
    assert.ok(Math.abs(aboveLimit.reserve.under2 - 12.2) < 1e-7);
});

for (const [gene, spec] of Object.entries(COURSE_GENES)) {
    test(`${gene} moves exactly one grid step and changes only its intended clearance`, () => {
        const context = makeContext();
        for (let value = spec.min; value <= spec.max; value += spec.step) {
            const parent = buildMediumCourse({ ...MEDIUM_GENOTYPE, [gene]: value });
            const before = measureCourseDifficulty(parent).reserve;
            for (const [direction, sign] of [['harder', spec.harderSign], ['easier', -spec.harderSign]]) {
                const next = value + sign * spec.step;
                const result = mutateCourse(parent, gene, direction, context);
                if (next < spec.min || next > spec.max) {
                    assert.equal(result.reason, 'gene_bound');
                    continue;
                }
                assert.equal(result.ok, true, JSON.stringify(result));
                assert.equal(result.mutation.to, next);
                const candidate = result.course;
                assert.deepEqual(candidate.config.genotype, { ...parent.config.genotype, [gene]: next });
                for (const name of Object.keys(before)) {
                    const change = name === spec.reserve ? (direction === 'harder' ? -spec.step : spec.step) : 0;
                    assert.ok(Math.abs(result.feasibility.reserve[name] - before[name] - change) < 1e-7);
                }
                assert.deepEqual(result.feasibility.positions.map((position) => position.zone), context.zones);
                assert.equal(parent.config.genotype[gene], value);
            }
        }
    });
}

test('the moving roof fixtures retain their offsets and the middle building stays on the ground', () => {
    const markup = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(markup, /id="building-middle"[^>]*preserveAspectRatio="none"/);
    const raised = mutateCourse(MEDIUM_COURSE, 'buildingHeight', 'harder', makeContext()).course;
    const baseline = MEDIUM_COURSE.structures.find((part) => part.id === 'building-middle');
    const building = raised.structures.find((part) => part.id === 'building-middle');
    assert.equal(building.y, baseline.y - 10);
    assert.equal(building.y + building.height, baseline.y + baseline.height);
    for (const id of ['middle-vent', 'middle-railing', 'middle-pipes', 'middle-ladder']) {
        const before = MEDIUM_COURSE.visuals.find((part) => part.id === id).attributes;
        const after = raised.visuals.find((part) => part.id === id).attributes;
        assert.equal(after.y, before.y - 10);
        assert.ok(raised.obstacles.some((part) => part.id === building.id && part.y === after.y && part.height === after.height));
        assert.ok(raised.landingSurfaces.some((surface) => surface.left === after.x && surface.y === after.y));
    }
    const moved = mutateCourse(MEDIUM_COURSE, 'secondModuleX', 'harder', makeContext()).course;
    const hook = (course) => course.visuals.find((part) => part.id === 'crane-hook-2').attributes.x;
    assert.equal(hook(moved), hook(MEDIUM_COURSE) - 10);
    assert.equal(moved.visuals.find((part) => part.id === 'crane-trolley-2').attributes.transform, 'translate(1065 -60)');
});

test('a rejected mutation reports its gene, direction, wrong order, bypass, reference or deadline', () => {
    const context = makeContext();
    const propose = (overrides) => mutateCourse(MEDIUM_COURSE, 'firstModuleBottom', 'harder', { ...context, ...overrides });
    assert.equal(mutateCourse(MEDIUM_COURSE, 'ropeLength', 'harder', context).reason, 'inactive_gene');
    assert.equal(mutateCourse(MEDIUM_COURSE, 'buildingHeight', 'up', context).reason, 'invalid_direction');
    assert.equal(mutateCourse(buildMediumCourse({ ...MEDIUM_GENOTYPE, secondModuleX: 1015 }),
        'buildingHeight', 'easier', context).reason, 'invalid_genotype');
    const edited = structuredClone(MEDIUM_COURSE.config);
    edited.structures.find((part) => part.id === 'building-middle').x += 10;
    assert.equal(mutateCourse(buildCourseGeometry(edited), 'buildingHeight', 'easier', context).reason, 'invalid_genotype');
    assert.equal(propose({ zones: zonesAt(500) }).reason, 'route_order');
    assert.equal(propose({ zones: context.zones.slice(0, 2) }).reason, 'invalid_flight_context');
    assert.equal(propose({ zones: context.zones.toReversed() }).reason, 'invalid_position_sequence');
    assert.equal(propose({ flight: { ...context.flight, bounds: { ...context.flight.bounds, minY: -600 } } }).reason, 'route_bypass');
    assert.equal(propose({ zones: zonesAt(2200) }).reason, 'route_reference_unavailable');
    const timedOut = propose({ timeoutMs: 1000 });
    assert.equal(timedOut.reason, 'route_timeout');
    assert.equal(timedOut.course, undefined);
    assert.equal(timedOut.mutation.to, 100);
});

test('all four adjacent level changes preserve shared geometry and add or remove a required transition', () => {
    const context = makeContext();
    const genotype = { ...MEDIUM_GENOTYPE, secondModuleX: 1030, secondModuleBottom: 220, buildingHeight: 342 };
    const courses = [0, 1, 2].map((courseLevel) => buildCourse({ ...genotype, courseLevel }));
    const transitions = [
        [0, 1, 'harder', 'crane-beam-2', 'descent'],
        [1, 0, 'easier', 'crane-beam-2', 'descent'],
        [1, 2, 'harder', 'building-over-2', 'secondAscent'],
        [2, 1, 'easier', 'building-over-2', 'secondAscent'],
    ];
    for (const [from, to, direction, obstacleId, transition] of transitions) {
        const parent = courses[from];
        const expected = courses[to];
        const result = mutateCourse(parent, 'courseLevel', direction, context);
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.deepEqual(result.mutation, { gene: 'courseLevel', direction, from, to });
        assert.deepEqual(result.course.config, expected.config);
        assert.deepEqual(result.course.defaultZone, parent.defaultZone);
        assert.deepEqual(result.course.scene, parent.scene);
        const simple = courses[Math.min(from, to)];
        const complex = courses[Math.max(from, to)];
        assert.deepEqual(complex.obstacles.filter((part) => part.id !== obstacleId), simple.obstacles);
        const baseClearance = measureCourseDifficulty(simple);
        const expandedClearance = measureCourseDifficulty(complex);
        assert.equal(baseClearance.altitudeChanges[transition], undefined);
        assert.ok(expandedClearance.altitudeChanges[transition] > 100);
        assert.ok(expandedClearance.reserve[transition] >= MINIMUM_COURSE_RESERVE);
        for (const zone of context.zones) {
            const field = prepareReference(zone, context.flight.bounds, parent.obstacles);
            const candidateField = prepareReference(zone, context.flight.bounds, result.course.obstacles);
            const start = { x: 0, y: -16 };
            assert.notEqual(field, candidateField);
            assert.notDeepEqual(field.from(start).path, candidateField.from(start).path);
        }
    }
    assert.equal(mutateCourse(courses[0], 'courseLevel', 'easier', context).reason, 'gene_bound');
    assert.equal(mutateCourse(courses[2], 'courseLevel', 'harder', context).reason, 'gene_bound');
    for (const gene of ['secondModuleBottom', 'secondModuleX']) {
        assert.equal(mutateCourse(courses[0], gene, 'harder', context).reason, 'inactive_gene');
        assert.equal(courses[0].config.genotype[gene], genotype[gene]);
    }
    const otherEasy = buildCourse({ ...courses[0].config.genotype, secondModuleBottom: 240, secondModuleX: 990 });
    assert.deepEqual(otherEasy.obstacles, courses[0].obstacles);
    assert.deepEqual(otherEasy.visuals, courses[0].visuals);
    assert.equal(mutateCourse(courses[0], 'buildingHeight', 'easier', context).ok, true);
    assert.equal(mutateCourse(courses[2], 'secondModuleBottom', 'harder', context).ok, true);
    for (const direction of ['harder', 'easier']) {
        const conflict = mutateCourse(buildCourse({ ...genotype, courseLevel: 2, secondModuleX: 1010 }),
            'secondModuleX', direction, context);
        assert.equal(conflict.reason, 'other_passage_changed');
        const { before, after } = conflict.feasibility;
        assert.ok((after.descent - before.descent) * (after.secondAscent - before.secondAscent) < 0);
    }
});

test('structural changes swap artwork, colliders and tracked passages together', () => {
    const easy = buildCourse({ ...MEDIUM_GENOTYPE, courseLevel: 0 });
    const hard = buildCourse({ ...MEDIUM_GENOTYPE, courseLevel: 2 });
    const elements = new Map();
    const getElementById = (id) => {
        if (!elements.has(id)) elements.set(id, { attrs: new Map(), setAttribute(key, value) { this.attrs.set(key, value); } });
        return elements.get(id);
    };
    const markup = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const optional = ['crane-beam-2', 'crane-cables-2', 'crane-hook-2', 'crane-trolley-2'];
    for (const id of [...optional, 'building-over-2']) {
        assert.match(markup, new RegExp(`id="${id}"[^>]*display="none"`));
    }
    const view = new HelicopterRenderer({ getElementById });
    view.applyCourse(MEDIUM_COURSE);
    view.applyCourse(easy);
    assert.ok(optional.every((id) => getElementById(id).attrs.get('display') === 'none'));
    assert.ok(!easy.obstacles.some((part) => part.id === 'crane-beam-2'));
    view.applyCourse(hard);
    assert.ok(optional.every((id) => getElementById(id).attrs.get('display') === 'inline'));
    assert.equal(getElementById('building-over-2').attrs.get('display'), 'inline');
    assert.equal(getElementById('building-over-2').attrs.get('x'), '1375');
    assert.ok(hard.obstacles.some((part) => part.id === 'building-over-2' && part.x === 1375));
    view.applyCourse(MEDIUM_COURSE);
    assert.equal(getElementById('building-over-2').attrs.get('display'), 'none');
    for (const course of [easy, MEDIUM_COURSE, hard]) {
        const flight = makeContext().flight;
        const attempt = new HelicopterAttempt(flight, undefined, { course });
        attempt.start(0);
        attempt.timeout(45000);
        assert.deepEqual(attempt.result.obstacle_passages.map((passage) => passage.obstacle_id),
            course.routeObstacles.map((part) => part.id));
    }
});

test('every active EASY, MEDIUM and HARD combination delivers to all three B positions at both caps', () => {
    const genotypes = [];
    for (const courseLevel of [0, 1, 2]) {
        let layouts = [{ ...MEDIUM_GENOTYPE, courseLevel }];
        for (const [gene, { min, max, step }] of Object.entries(COURSE_GENES)) {
            if (courseLevel === 0 && (gene === 'secondModuleBottom' || gene === 'secondModuleX')) continue;
            const values = Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step);
            layouts = layouts.flatMap((genotype) => values.map((value) => ({ ...genotype, [gene]: value })));
        }
        genotypes.push(...layouts);
    }
    assert.equal(genotypes.length, 775);
    let flights = 0;
    for (const maxSpeed of [240, 276]) {
        const context = makeContext(maxSpeed);
        for (const genotype of genotypes) {
            const result = validateCourseGeometry(buildCourse(genotype), context);
            assert.equal(result.ok, true, JSON.stringify({ maxSpeed, genotype, result }));
            assert.ok(Math.min(...Object.values(result.reserve)) >= MINIMUM_COURSE_RESERVE - 1e-7);
            assert.equal(result.positions.length, POSITION_OFFSETS.length);
            assert.ok(result.positions.every((item) => item.reference_length > 0 && item.elapsed_ms < context.timeoutMs));
            flights += result.positions.length;
        }
    }
    assert.equal(flights, 4650);
});
