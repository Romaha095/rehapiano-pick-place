import assert from 'node:assert/strict';
import test from 'node:test';

// Only the SDK configuration reader needs a browser global for these logic checks.
globalThis.window = { location: { search: '' } };
const { HelicopterFlight } = await import('../assets/helicopter-flight.js');
const { DEVICE_FLIGHT_SPEEDS, HelicopterInput } = await import('../assets/helicopter-input.js');
const { EventTypes } = await import('../js/game-events.js');
const { ForceController } = await import('../assets/force.js');
const { MovementController } = await import('../assets/movement.js');
const { ADAPTATION_OPTIONS, COMBINED_ADAPTATION_OPTIONS, ROUTE_ADAPTATION_OPTIONS } = await import('../assets/adaptation-settings.js');
const { SensorSample } = await import('../js/data-model.js');
const { OBSTACLES } = await import('../assets/building-collisions.js');
const { BASELINE_COURSE, MEDIUM_COURSE, buildCourseGeometry } = await import('../assets/course-geometry.js');
const { prepareReference } = await import('../assets/route-quality.js');

const newFlight = () => new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
const quaternion = (axis, angle) => {
    const q = { quatW: Math.cos(angle / 2), quatX: 0, quatY: 0, quatZ: 0 };
    q[`quat${axis}`] = Math.sin(angle / 2);
    return q;
};

/** Drive the real controllers through all captures with deterministic synthetic samples. */
function calibratedInput(hand = 'left', adaptationOptions = {}, course = BASELINE_COURSE) {
    const flight = new HelicopterFlight({ ...DEVICE_FLIGHT_SPEEDS, staleMs: 500, scene: course.scene });
    const input = new HelicopterInput(flight, hand, adaptationOptions, course);
    input.streamer.connected = true;
    input.events.start();
    let now = 100;
    const send = (q = quaternion('X', 0), adc = 1000, selected = hand, intervalMs = 10, runTick = true) => {
        now += intervalMs;
        input.sample({ hand: selected, port: selected, sys_mono: now / 1000, frame_id: now,
            adc: [0, adc, adc, adc, adc, adc], imu: q }, now);
        if (runTick) input.tick(now);
    };
    send();
    for (const [step, q] of [
        ['rest', quaternion('X', 0)], ['up', quaternion('X', 0.3)],
        ['left', quaternion('Y', -0.3)], ['right', quaternion('Y', 0.3)],
    ]) {
        input.calibrate('movement', step, now);
        for (let i = 0; i < 300; i++) send(q);
    }
    input.calibrate('movement', 'apply', now);
    assert.ok(input.movement.profiles[hand].mapping);
    for (const [step, adc, count] of [['rest', 1000, 400], ['squeeze', 1400, 300]]) {
        input.calibrate('force', step, now);
        for (let i = 0; i < count; i++) send(quaternion('X', 0), step === 'squeeze' && i >= 150 ? 1200 : adc);
    }
    input.calibrate('force', 'apply', now);
    assert.ok(input.force.profiles[hand].mapping);
    assert.ok(input.ready(now));
    return { input, send, now: () => now };
}

test('a device series uses its own immutable course for motion, planning, diagnostics and retries', () => {
    const config = structuredClone(BASELINE_COURSE.config);
    const beam = config.structures.find((part) => part.id === 'crane-beam');
    Object.assign(beam, { x: 400, y: 280 });
    const course = buildCourseGeometry(config);
    beam.x = 500;
    const { input, send, now } = calibratedInput('left', { seed: 1 }, course);
    assert.equal(input.start(now()), true);
    for (let i = 0; i < 160; i++) send();

    const { attempt, flight } = input;
    const seriesConfig = input.session.series.configuration;
    const frozenBeam = course.obstacles.find((part) => part.id === 'crane-beam');
    assert.equal(frozenBeam.x, 400);
    assert.equal(Object.isFrozen(frozenBeam), true);
    assert.deepEqual(seriesConfig.course_config, course.config);
    assert.deepEqual(seriesConfig.obstacles, course.obstacles);
    assert.equal(attempt.passages.entries.find((entry) => entry.obstacle.id === frozenBeam.id).obstacle, frozenBeam);
    assert.equal(attempt.physics.landingSurfaces, course.landingSurfaces);
    assert.equal(attempt.route.field, prepareReference(attempt.zone, flight.bounds, course.obstacles));
    assert.notEqual(attempt.route.field, prepareReference(attempt.zone, flight.bounds, OBSTACLES));

    for (let i = 0; i < 200; i++) send(quaternion('Y', 0.3));
    assert.equal(flight.x + 39, frozenBeam.x);
    assert.ok(attempt.collisions.detailsSnapshot().some((contact) =>
        contact.obstacle_id === frozenBeam.id && contact.side === 'left' && contact.body === 'helicopter'));
    input.stop('focus_lost', now());
    assert.equal(input.restart(now()), true);
    assert.equal(attempt.course, course);
    assert.deepEqual(attempt.context.configuration, seriesConfig);
    assert.equal(attempt.context.try_number, 2);
});

test('a MEDIUM series distinguishes repeated first-passage trouble from unreached and excluded attempts', () => {
    const { input, send, now } = calibratedInput('right', { seed: 1 }, MEDIUM_COURSE);
    input.attempt.timeoutMs = 2000;
    const start = (first = false) => {
        assert.equal(first ? input.start(now()) : input.restart(now()), true);
        for (let i = 0; i < 180 && !input.attempt.active; i++) send();
        assert.equal(input.attempt.active, true);
    };
    const approach = () => {
        for (let i = 0; i < 40; i++) send(quaternion('X', 0), 1100);
        for (let i = 0; i < 125; i++) send(quaternion('Y', 0.3), 1100);
        assert.equal(input.attempt.passages.snapshot()[0].reached, true);
    };
    start(true);
    approach();
    const beforeGap = input.attempt.passages.snapshot(false)[0].collisions.contact_ms;
    input.tick(now() + input.flight.staleMs);
    const gap = input.session.series.invalid_attempts[0];
    assert.equal(gap.reason, 'signal_lost');
    assert.equal(gap.obstacle_passages[0].Q, null);
    assert.equal(gap.obstacle_passages[0].collisions.contact_ms, beforeGap);
    for (let i = 0; i < 20; i++) send();

    start();
    approach();
    input.stop('focus_lost', now());
    assert.equal(input.session.series.interrupted_attempts[0].obstacle_passages[0].Q, null);
    assert.equal(input.session.validCount, 0);
    assert.equal(input.session.series.passage_summary, null);

    start();
    for (let i = 0; i < 205 && input.attempt.active; i++) send();
    const first = input.session.series.valid_attempts[0];
    assert.equal(first.reason, 'timeout');
    assert.ok(first.obstacle_passages.every((passage) => !passage.reached && passage.Q === null));
    for (let i = 0; i < 2; i++) {
        start();
        approach();
        for (let j = 0; j < 50 && input.attempt.active; j++) send(quaternion('Y', 0.3), 1100);
        assert.equal(input.attempt.result.reason, 'timeout');
        assert.equal(input.attempt.result.obstacle_passages[0].Q, 0);
    }
    const { metrics, passage_summary: summary } = input.session.series;
    const [under1, ...later] = summary.passages;
    assert.equal(under1.reached_count, 2);
    assert.equal(under1.completed_count, 0);
    assert.equal(under1.error_attempt_count, 2);
    assert.equal(under1.Q, 0);
    assert.equal(under1.repeated_problem, true);
    assert.ok(under1.collisions.details.some((detail) => detail.obstacle_id === 'scaffolding' && detail.attempt_count === 2));
    assert.ok(later.every((passage) => !passage.sufficient_evidence && passage.Q === null));
    assert.equal(metrics.Q, undefined);
    assert.ok(Object.isFrozen(under1));
    assert.deepEqual(JSON.parse(input.session.exportJson()).sessions[0].series[0].passage_summary, summary);
    const observed = input.events.events.filter((entry) => entry.data.phase === 'obstacle_passage' && entry.data.state === 'started');
    assert.ok(observed.length >= 4);
    assert.ok(observed.every((entry) => entry.data.hand === 'right' && Number.isFinite(entry.frame_id)));
});

for (const [mode, options] of [['route-only', ROUTE_ADAPTATION_OPTIONS], ['combined', COMBINED_ADAPTATION_OPTIONS]]) {
    for (const hand of ['left', 'right']) test(`${hand}: ${mode} route validation runs off the sample callback and restores the parent on cancellation`, () => {
        const { input, send, now } = calibratedInput(hand, { ...options, seed: 1 }, MEDIUM_COURSE);
        const neutral = quaternion('X', 0);
        assert.equal(input.start(now()), true);
        for (let i = 0; i < 180 && !input.attempt.active; i++) send();
        for (let slot = 0; slot < 3; slot++) {
            assert.equal(input.attempt.active, true);
            for (let i = 0; i < 40; i++) send(neutral, 1100);
            for (let i = 0; i < 125; i++) send(quaternion('Y', 0.3), 1100);
            assert.equal(input.attempt.passages.snapshot()[0].reached, true);
            while (input.attempt.active) send(neutral, 1100, hand, 100, slot !== 2);
            assert.equal(input.attempt.result.reason, 'timeout');
            if (slot < 2) {
                assert.equal(input.adaptation.pending, null);
                assert.equal(input.restart(now()), true);
            }
        }
        const parent = input.session.series;
        const completionFrame = parent.valid_attempts.at(-1).frame_id;
        assert.equal(input.adaptation.pending, null);
        assert.equal(input.difficultyLocked, true);
        send(neutral, 1100, hand, 10, false);
        assert.notEqual(input.frames[hand], completionFrame);
        input.tick(now());
        const proposal = input.adaptation.pending;
        assert.equal(proposal.mode, mode);
        assert.equal(proposal.mutation.gene, 'firstModuleBottom');
        assert.equal(proposal.mutation.to, 80);
        const decision = input.events.events.findLast((event) => event.type === 'difficulty_changed');
        assert.equal(decision.frame_id, completionFrame);
        assert.equal(decision.data.hand, hand);
        assert.equal(input.course, MEDIUM_COURSE);

        assert.equal(input.nextSeries(now()), true);
        const candidate = input.course;
        assert.deepEqual(input.session.series.configuration, proposal.candidate_configuration);
        assert.deepEqual(input.session.series.position_sequence, parent.position_sequence);
        assert.equal(input.attempt.course, candidate);
        assert.equal(input.attempt.physics.landingSurfaces, candidate.landingSurfaces);
        input.stop('focus_lost', now());
        assert.equal(input.restart(now()), true);
        assert.equal(input.attempt.context.attempt_number, 1);
        assert.equal(input.attempt.context.try_number, 2);
        assert.equal(input.attempt.course, candidate);
        assert.equal(input.endSession(now()), true);
        assert.deepEqual(input.sessionConfiguration(), parent.configuration);
        assert.equal(input.attempt.course, input.course);
        assert.equal(input.attempt.physics.landingSurfaces, input.course.landingSurfaces);
        assert.deepEqual(input.session.current.series, [parent]);
        assert.equal(input.session.current.adaptation_history.at(-1).decision, 'cancel');
        assert.equal(Object.isFrozen(input.session.current.adaptation_history[0].candidate_configuration), true);
    });
}

for (const [hand, finishCandidate] of [['left', true], ['right', false]]) {
    test(`${hand}: explicit MEDIUM mutation applies only on Next series and locks all three slots and retries`, () => {
        const { input, send, now } = calibratedInput(hand, { ...ADAPTATION_OPTIONS, seed: 1 }, MEDIUM_COURSE);
        assert.equal(input.requestCourseMutation('secondModuleBottom', 'harder'), true);
        assert.equal(input.start(now()), true);
        for (let i = 0; i < 180 && !input.attempt.active; i++) send();
        assert.ok(input.attempt.active);
        const parent = input.session.series;
        assert.equal(input.requestCourseMutation('buildingHeight', 'harder'), false);
        const timeout = () => {
            send();
            input.attempt.timeout(now());
            assert.equal(input.attempt.result.reason, 'timeout');
        };
        for (let i = 0; i < 3; i++) {
            timeout();
            if (i < 2) assert.equal(input.restart(now()), true);
        }
        assert.equal(input.course, MEDIUM_COURSE);
        assert.equal(input.session.current.course_mutation, undefined);
        assert.equal(input.adaptation.pending, null);
        assert.equal(input.nextSeries(now() - 1), false);
        assert.equal(input.course, MEDIUM_COURSE);
        assert.equal(input.nextSeries(now()), true);

        const candidate = input.course;
        const series = input.session.series;
        assert.equal(candidate.config.genotype.secondModuleBottom, 240);
        assert.equal(input.attempt.course, candidate);
        assert.equal(input.attempt.physics.landingSurfaces, candidate.landingSurfaces);
        assert.deepEqual(series.configuration, { ...parent.configuration, course_config: candidate.config, obstacles: candidate.obstacles });
        assert.deepEqual(series.position_sequence, parent.position_sequence);
        const record = input.session.current.course_mutation;
        assert.equal(record.decision, 'applied');
        assert.deepEqual(record.feasibility.positions.map(({ zone }) => zone), series.position_sequence.zones);
        assert.equal(input.events.events.filter((entry) => entry.type === 'difficulty_changed' &&
            entry.data.component === 'course_geometry').length, 1);

        input.stop('focus_lost', now());
        assert.equal(input.restart(now()), true);
        assert.equal(input.attempt.context.try_number, 2);
        assert.equal(input.attempt.course, candidate);
        assert.equal(input.endSession(NaN), false);
        assert.equal(input.attempt.course, candidate);
        assert.equal(input.attempt.active, true);
        if (finishCandidate) {
            for (let i = 0; i < 3; i++) {
                assert.equal(input.attempt.course, candidate);
                assert.deepEqual(input.attempt.zone, series.position_sequence.zones[i]);
                timeout();
                if (i < 2) assert.equal(input.restart(now()), true);
            }
        }
        assert.equal(input.endSession(now()), true);
        const session = JSON.parse(input.session.exportJson()).sessions[0];
        assert.equal(session.course_mutation.decision, finishCandidate ? 'applied' : 'cancelled');
        assert.equal(input.course, finishCandidate ? candidate : MEDIUM_COURSE);
        assert.equal(input.attempt.course, input.course);
        assert.equal(session.series.length, finishCandidate ? 2 : 1);
    });
}

test('an invalid explicit geometry change retains the parent at Next series and records the rejection', () => {
    const { input, send, now } = calibratedInput('left', { seed: 1 }, MEDIUM_COURSE);
    input.requestCourseMutation('ropeLength', 'harder');
    assert.equal(input.start(now()), true);
    for (let i = 0; i < 180 && !input.attempt.active; i++) send();
    const parent = input.session.series.configuration;
    for (let i = 0; i < 3; i++) {
        send();
        input.attempt.timeout(now());
        if (i < 2) assert.equal(input.restart(now()), true);
    }
    assert.equal(input.nextSeries(now()), true);
    assert.equal(input.course, MEDIUM_COURSE);
    assert.deepEqual(input.session.series.configuration, parent);
    assert.equal(input.session.current.course_mutation.decision, 'rejected');
    assert.equal(input.session.current.course_mutation.reason, 'inactive_gene');
    assert.equal(input.session.current.course_mutation.candidate_series_id, null);
});

for (const [hand, direction, level, routeIds] of [
    ['left', 'easier', 0, ['crane-beam-1', 'building-middle']],
    ['right', 'harder', 2, ['crane-beam-1', 'building-middle', 'crane-beam-2', 'building-over-2']],
]) {
    test(`${hand}: Next series applies the requested adjacent layout with the same goals`, () => {
        const { input, send, now } = calibratedInput(hand, { ...ADAPTATION_OPTIONS, seed: 1 }, MEDIUM_COURSE);
        assert.equal(input.requestCourseMutation('courseLevel', direction), true);
        assert.equal(input.start(now()), true);
        for (let i = 0; i < 180 && !input.attempt.active; i++) send();
        assert.equal(input.attempt.active, true);
        const parent = input.session.series;
        for (let i = 0; i < 3; i++) {
            send();
            input.attempt.timeout(now());
            if (i < 2) assert.equal(input.restart(now()), true);
        }
        assert.equal(input.course, MEDIUM_COURSE);
        assert.equal(input.nextSeries(now()), true);
        const candidate = input.course;
        assert.equal(candidate.config.genotype.courseLevel, level);
        assert.equal(input.attempt.course, candidate);
        assert.deepEqual(input.session.series.position_sequence, parent.position_sequence);
        assert.deepEqual(input.attempt.passages.entries.map(({ obstacle }) => obstacle.id), routeIds);
        assert.deepEqual(input.session.current.course_mutation.feasibility.passage_order, routeIds);
        input.stop('focus_lost', now());
        assert.equal(input.restart(now()), true);
        assert.equal(input.attempt.context.try_number, 2);
        assert.equal(input.attempt.course, candidate);
        assert.equal(input.endSession(now()), true);
        assert.equal(input.course, MEDIUM_COURSE);
    });
}

test('three actual attempt results advance slots once, preserve zone/config snapshots and wait for Next series', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    const configuration = structuredClone(input.session.series.configuration);
    assert.equal(input.restart(now()), false, 'Active restart must not replace a running attempt');
    for (let i = 0; i < 3; i++) {
        assert.equal(input.attempt.zone.x, [1295, 1255, 1335][i]);
        send();
        input.attempt.timeout(now());
        assert.equal(input.session.validCount, i + 1);
        assert.deepEqual(input.session.current.attempts[i].configuration, configuration);
        assert.equal(input.session.current.attempts[i].attempt_number, i + 1);
        assert.equal(input.session.current.attempts[i].mode, 'device');
        if (i < 2) assert.equal(input.restart(now()), true);
    }
    assert.equal(input.session.series.status, 'complete');
    assert.equal(input.restart(now()), false);
    assert.equal(input.start(now()), false);
    assert.equal(input.session.current.attempts.length, 3);
    assert.equal(input.nextSeries(now()), true);
    assert.equal(input.session.series.series_id, 2);
    assert.equal(input.attempt.zone.x, 1295);
    assert.equal(input.session.current.series[0].valid_attempts.length, 3);
});

for (const hand of ['left', 'right']) {
    test(`${hand}: invalid input retains the slot and configuration through signal recovery and neutral recapture`, () => {
        const { input, send, now } = calibratedInput(hand);
        input.start(now());
        send();
        const context = input.attempt.context;
        input.loseHand(hand);
        assert.equal(input.session.validCount, 0);
        assert.equal(input.session.current.invalid_attempts.length, 1);
        assert.equal(input.session.current.invalid_attempts[0].reason, 'signal_lost');
        send();
        assert.equal(input.restart(now()), true);
        for (let i = 0; i < 151; i++) send();
        assert.equal(input.attempt.context.attempt_number, context.attempt_number);
        assert.equal(input.attempt.context.try_number, 2);
        assert.deepEqual(input.attempt.zone, context.zone);
        assert.deepEqual(input.attempt.context.configuration, context.configuration);
        assert.equal(input.attempt.context.selected_hand, hand);
        input.attempt.timeout(now());
        assert.equal(input.session.validCount, 1);
        assert.equal(input.session.current.attempts.length, 2);
        assert.equal(input.session.current.attempts[0].metrics, null);
    });
}

test('series locks hand/profile/response settings while allowing explicit interruption and retry', () => {
    const { input, send, now } = calibratedInput();
    const profile = input.exportProfile();
    input.start(now());
    send();
    input.stop('stopped', now());
    assert.equal(input.session.current.interrupted_attempts[0].reason, 'stopped');
    assert.equal(input.session.validCount, 0);
    const mapping = input.movement.profiles.left.mapping;
    input.selectHand('right');
    assert.equal(input.hand, 'left');
    assert.throws(() => input.loadProfile(profile), /profile_busy/);
    input.calibrate('movement', 'reset', now());
    assert.equal(input.movement.profiles.left.mapping, mapping);
    const gain = input.movement.commandGain;
    input.movement.commandGain += 1;
    assert.equal(input.blocker(now()), 'series_configuration');
    assert.equal(input.restart(now()), false);
    input.movement.commandGain = gain;
    assert.equal(input.restart(now()), true);
    assert.equal(input.attempt.context.attempt_number, 1);
    assert.equal(input.attempt.context.try_number, 2);
});

test('ending active or pending unfinished play deletes it and cancels pending start', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    send();
    input.attempt.timeout(now());
    input.restart(now());
    send();
    assert.equal(input.endSession(now()), true);
    assert.equal(input.session.series, null);
    assert.equal(input.session.current, null);
    assert.equal(input.session.sessions.length, 0);
    assert.equal(input.newSession(now()), true);
    assert.equal(input.session.sessions.length, 1);
    input.endSession(now());
    input.loadProfile(input.exportProfile());
    send();
    assert.equal(input.newSession(now()), true);
    assert.ok(input.pendingStart);
    input.endSession(now());
    for (let i = 0; i < 160; i++) send();
    assert.equal(input.flight.running, false);
    assert.equal(input.session.current, null);
    assert.equal(input.session.sessions.length, 0);
    assert.equal(input.session.series, null);
});

test('flight displacement depends on elapsed time, not scheduler/render count', () => {
    const run = (step) => {
        const flight = newFlight();
        flight.start(0);
        flight.input(0.5, 0, 0);
        for (let now = step; now <= 400; now += step) flight.advance(now);
        return flight.x;
    };
    assert.ok(Math.abs(run(10) - 48) < 1e-9);
    assert.ok(Math.abs(run(100) - 48) < 1e-9);
});

test('W neutral uses both calibrated flight dead zones independently for either hand', () => {
    for (const hand of ['left', 'right']) {
        const { input, send, now } = calibratedInput(hand);
        send();
        input.start(now());
        const mapping = input.movement.profiles[hand].mapping;
        for (const [axis, tolerance] of [['Y', mapping.deadzoneX * 0.25], ['X', mapping.deadzoneY * 0.25]]) {
            send(quaternion(axis, tolerance * 0.99), 1100);
            assert.equal(input.attempt.neutral, true);
            send(quaternion(axis, tolerance * 1.01), 1100);
            assert.equal(input.attempt.neutral, false);
            send(quaternion(axis, -tolerance * 1.01), 1100);
            assert.equal(input.attempt.neutral, false);
            send(quaternion(axis, 0), 1100);
            assert.equal(input.attempt.neutral, true);
        }
        const before = input.attempt.lastNow;
        send(quaternion('X', 0.3), 1100, hand === 'left' ? 'right' : 'left');
        assert.equal(input.attempt.neutral, true);
        assert.ok(input.attempt.lastNow >= before);
        input.handlers.disconnect();
        assert.equal(input.attempt.result.status, 'invalid');
        assert.equal(input.attempt.result.metrics, null);
    }
});

test('delivery tolerance accepts the small tilt that previously produced W=3.8', () => {
    const { input, send, now } = calibratedInput();
    send();
    input.start(now());
    for (let i = 0; i < 40; i++) send(quaternion('X', 0), 1100);
    assert.equal(input.attempt.phase, 'carrying');
    input.flight.x = 1402;
    input.attempt.physics.attach(now(), input.flight.x - 47, input.flight.y + 337);
    send(quaternion('X', 0), 1100);
    const entry = now();
    assert.equal(input.attempt.windowStartedAt, null);
    send(quaternion('X', 0.01), 1100, 'left', 76); // 0.57 degrees is now neutral inside B.
    assert.equal(input.attempt.neutral, true);
    assert.notEqual(input.movement.command.y, 0);
    assert.equal(input.flight.vy, 0);
    for (let i = 0; i < 192; i++) send(quaternion('X', 0.01), 1100);
    send(quaternion('X', 0), 1100, 'left', 4);
    assert.equal(now() - entry, 2000);
    assert.equal(input.attempt.windowStartedAt, entry + 500);
    for (let i = 0; i < 300; i++) send(quaternion('X', 0), 1100);
    for (let i = 0; i < 70; i++) send(quaternion('X', 0), 1000);
    assert.equal(input.attempt.result.status, 'success');
    assert.equal(input.attempt.result.metrics.W, 100);
    assert.equal(input.attempt.result.metrics.inside_neutral_ms, 2000);
    assert.equal(input.attempt.result.metrics.inside_not_neutral_ms, 0);
    assert.equal(input.attempt.result.metrics.outside_zone_ms, 0);
});

test('expanded neutral applies only to carried cargo in B and uses both inclusive axes for either hand', () => {
    for (const hand of ['left', 'right']) {
        const { input, send, now } = calibratedInput(hand);
        send();
        input.start(now());
        for (let i = 0; i < 40; i++) send(quaternion('X', 0), 1100);
        send(quaternion('Y', 0.01), 1100);
        assert.equal(input.getNeutralState().neutral, false);
        assert.notEqual(input.flight.vx, 0);
        input.flight.x = 1402;
        input.attempt.physics.attach(now(), input.flight.x - 47, input.flight.y + 337);
        send(quaternion('Y', 0.01), 1100);
        assert.equal(input.getNeutralState().inZone, true);
        assert.equal(input.getNeutralState().neutral, true);
        assert.equal(input.attempt.neutral, true);
        assert.equal(input.flight.vx, 0);
        const tolerance = 3 * Math.PI / 180;
        for (const axis of ['x', 'y']) {
            for (const sign of [-1, 1]) {
                input.movement.tilt = { x: 0, y: 0, [axis]: sign * tolerance };
                assert.equal(input.getNeutralState().neutral, true);
                input.movement.tilt[axis] *= 1.001;
                assert.equal(input.getNeutralState().neutral, false);
            }
        }
        send(quaternion('Y', 0.01), 1100);
        input.flight.x = 0;
        input.attempt.physics.attach(now(), input.flight.x - 47, input.flight.y + 337);
        input.updateAttempt(now());
        assert.equal(input.attempt.neutral, false);
        assert.equal(input.getNeutralState().inZone, false);
        assert.notEqual(input.flight.vx, 0);
        assert.equal(input.attempt.windowStartedAt, null);
        assert.equal(input.attempt.metrics.preparedMs, 0);
        const lastSample = input.flight.lastSample;
        input.tick(now() + 100);
        assert.equal(input.flight.lastSample, lastSample, 'Zone updates must not extend sensor freshness');
        input.loseHand(hand);
        assert.equal(input.getNeutralState(), null);
        assert.equal(input.attempt.result.metrics, null);
    }
});

test('neutral stops immediately; greater tilt increases speed and diagonal speed is capped', () => {
    const flight = newFlight();
    flight.start(0);
    flight.input(1, 1, 0);
    assert.ok(Math.abs(Math.hypot(flight.vx, flight.vy) - 240) < 1e-9);
    flight.input(0.25, 0, 100);
    assert.equal(flight.vx, 60);
    flight.input(0, 0, 200);
    const position = [flight.x, flight.y];
    flight.advance(300);
    assert.deepEqual([flight.x, flight.y], position);
});

test('flight clamps the complete existing aircraft/rope/hook geometry to the scene', () => {
    const flight = newFlight();
    flight.start(0);
    for (let now = 10; now < 20000; now += 10) flight.input(1, 1, now);
    assert.equal(flight.x, flight.bounds.maxX);
    assert.equal(flight.y, flight.bounds.maxY);
    for (let now = 20000; now < 50000; now += 10) flight.input(-1, -1, now);
    assert.equal(flight.x, flight.bounds.minX);
    assert.equal(flight.y, flight.bounds.minY);
});

test('expired input gap never integrates stale movement or restarts automatically', () => {
    const flight = newFlight();
    flight.start(0);
    flight.input(1, 0, 0);
    flight.advance(500);
    assert.equal(flight.running, false);
    assert.equal(flight.x, 0);
    flight.input(1, 0, 510);
    assert.equal(flight.running, false);
});

for (const hand of ['left', 'right']) {
    test(`${hand}: real calibration controllers drive tilt velocity, neutral and force`, () => {
        const { input, send, now } = calibratedInput(hand);
        assert.equal(input.movement.profiles[hand].poses.down.source, 'mirrored_up');
        input.start(now());
        send(quaternion('Y', 0.15), 1200);
        assert.ok(input.flight.vx > 0 && input.flight.vx < 240);
        send(quaternion('Y', -0.3), 1200);
        assert.ok(input.flight.vx < 0);
        send(quaternion('X', 0.3), 1200);
        assert.ok(input.flight.vy < 0);
        send(quaternion('X', -0.3), 1200);
        assert.ok(input.flight.vy > 0);
        send(quaternion('X', 0), 1200);
        assert.equal(input.flight.vx, 0);
        assert.equal(input.flight.vy, 0);
        assert.equal(input.force.reading(hand, now()).kind, 'calibrated');
        assert.ok(input.force.reading(hand, now()).value >= 95);
        assert.equal(input.movement.profiles[hand === 'left' ? 'right' : 'left'].mapping, undefined);
    });
}

test('other hand input and signal loss do not command or stop the selected hand', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    send(quaternion('Y', 0.3), 1200);
    const vx = input.flight.vx;
    send(quaternion('Y', -0.3), 1200, 'right');
    assert.equal(input.flight.vx, vx);
    input.loseHand('right');
    assert.equal(input.flight.running, true);
    assert.equal(input.flight.vx, vx);
    assert.ok(input.ready(now()));
});

test('missing selected-hand ADC retains both mappings, invalidates neutral and never resumes flight', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    input.sample({ hand: 'left', sys_mono: (now() + 10) / 1000, frame_id: 90000,
        imu: quaternion('X', 0), adc: [0, 1000] }, now() + 10);
    assert.equal(input.flight.running, false);
    assert.equal(input.reason, 'signal_lost');
    assert.ok(input.force.profiles.left.mapping);
    assert.equal(input.movement.profiles.left.mapping.neutral, null);
    send();
    input.start(now());
    assert.equal(input.flight.running, false);
});

test('focus loss stops in place and requires explicit restart', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    send(quaternion('Y', 0.3), 1200);
    input.loseFocus();
    const x = input.flight.x;
    send(quaternion('Y', 0.3), 1200);
    assert.equal(input.flight.x, x);
    assert.equal(input.flight.running, false);
    input.start(now());
    assert.equal(input.flight.running, true);
    assert.equal(input.flight.vx, 0);
});

test('source events preserve hand-specific frames; UI events have no fabricated frame', () => {
    const { input, now } = calibratedInput('right');
    input.start(now());
    const sensorEvent = input.log('user_input', 'hand_tilt', {}, true);
    assert.equal(sensorEvent.frame_id, input.frames.right);
    const uiEvent = input.log('user_input', 'button_click');
    assert.equal(uiEvent.frame_id, null);
    const supported = new Set(Object.values(EventTypes).flatMap((types) => Object.values(types)));
    for (const event of input.events.events) assert.ok(supported.has(event.type), event.type);
});

test('duplicate/out-of-order source samples are ignored without changing calibrated input', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    send(quaternion('Y', 0.3), 1200);
    const frame = input.frames.left;
    input.sample({ hand: 'left', sys_mono: now() / 1000, frame_id: 1,
        imu: quaternion('Y', -0.3), adc: [0, 1200, 1200, 1200, 1200, 1200] }, now() + 1);
    assert.equal(input.frames.left, frame);
    assert.ok(input.flight.vx > 0);
});

test('selected-hand silence retains calibration and invalidates neutral after 500 ms', () => {
    const { input, now } = calibratedInput();
    input.start(now());
    input.tick(now() + 500);
    assert.equal(input.flight.running, false);
    assert.equal(input.reason, 'signal_lost');
    assert.equal(input.movement.profiles.left.mapping.neutral, null);
    assert.ok(input.force.profiles.left.mapping);
});

test('device removal by port immediately stops the selected hand', () => {
    const { input, now } = calibratedInput();
    input.start(now());
    input.streamer._emit('device_removed', { port: 'left' });
    assert.equal(input.flight.running, false);
    assert.equal(input.reason, 'signal_lost');
});

test('interrupted recapture cannot silently restore a previous movement calibration', () => {
    const { input, now } = calibratedInput();
    input.calibrate('movement', 'rest', now());
    assert.equal(input.busy, true);
    input.loseFocus();
    assert.equal(input.busy, false);
    input.calibrate('movement', 'apply', now());
    assert.equal(input.movement.error, 'missing_steps');
    assert.equal(input.movement.profiles.left.mapping, null);
    assert.equal(input.ready(now()), false);
});

test('absent frame_id is not replaced by the SDK-generated estimate', () => {
    const { input, now } = calibratedInput();
    input.sample({ hand: 'left', sys_mono: (now() + 10) / 1000,
        imu: quaternion('X', 0), adc: [0, 1200, 1200, 1200, 1200, 1200] }, now() + 10);
    const event = input.log('user_input', 'hand_stable', {}, true);
    assert.equal(event.frame_id, null);
});

test('one three-second squeeze records both peak force and a separate holding reference', () => {
    const { input } = calibratedInput();
    const profile = input.force.profiles.left;
    assert.equal(profile.steps.squeeze[0].max, 1400);
    assert.equal(profile.steps.hold[0].median, 1200);
    assert.equal(profile.mapping[0].peakAdc, 1400);
    assert.equal(profile.mapping[0].peakResponse, 400);
    assert.equal(profile.mapping[0].span, 200);
    const captures = input.events.events.filter((event) => event.type === 'calibration_step' && event.data.calibration === 'force');
    assert.deepEqual(captures.map((event) => event.data.step), ['rest', 'squeeze']);
    assert.equal(captures[1].data.combined_hold, true);
    const cue = input.events.events.find((event) => event.type === 'cue_instruction' && event.data.calibration === 'force' && event.data.step === 'squeeze');
    assert.equal(cue.data.duration_ms, 3000);
});

test('start reports a blocked action and identifies missing calibration explicitly', () => {
    const input = new HelicopterInput(newFlight());
    assert.equal(input.start(0), false);
    assert.equal(input.blocker(0), 'connection');
    input.streamer.connected = true;
    input.sample({ hand: 'left', frame_id: 1, sys_mono: 1,
        imu: quaternion('X', 0), adc: [0, 1000, 1000, 1000, 1000, 1000] }, 100);
    assert.equal(input.blocker(100), 'movement_calibration');
    assert.equal(input.start(100), false);
});

test('separate movement-test preview retains the original three-stage force procedure', () => {
    const force = new ForceController();
    let now = 100;
    const send = (adc) => {
        now += 10;
        force.sample({ hand: 'left', frameId: now, rawAdc: [0, adc, adc, adc, adc, adc] }, now);
    };
    send(1000);
    for (const [step, adc, count] of [['rest', 1000, 400], ['squeeze', 1400, 600], ['hold', 1200, 400]]) {
        force.start('left', step, now);
        assert.equal(force.capture.duration, count * 10);
        for (let i = 0; i < count; i++) send(adc);
        force.finish(now);
        if (step === 'squeeze') assert.throws(() => force.apply('left'), /missing_steps/);
    }
    force.apply('left');
    assert.equal(force.reading('left', now).value, 100);
});

test('flight detects small tilts previously inside the preview dead zone, while neutral stays stopped', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    const preview = new MovementController();
    preview.profiles.left.mapping = input.movement.profiles.left.mapping;
    const compare = (angle) => {
        send(quaternion('Y', angle), 1200);
        const sample = new SensorSample({ hand: 'left', sys_mono: now() / 1000,
            frame_id: now(), imu: quaternion('Y', angle), adc: [0, 1200, 1200, 1200, 1200, 1200] });
        preview.sample(sample, 'left', now());
    };
    compare(0.003);
    assert.equal(preview.command.x, 0);
    assert.ok(input.movement.command.x > 0);
    compare(0.03);
    assert.ok(input.flight.vx > 240 * preview.command.x * 2);
    compare(0);
    assert.equal(input.movement.command.x, 0);
    assert.equal(input.movement.command.y, 0);
});

test('device flight extends horizontal tilt and speed while retaining the vertical response', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    const { left, right, up, down, deadzoneX, deadzoneY } = input.movement.profiles.left.mapping;
    for (const [sign, horizontalRange, verticalRange] of [[-1, left, up], [1, right, down]]) {
        const xDeadzone = deadzoneX * 0.25;
        const oldXSpan = (horizontalRange - xDeadzone) / 2;
        for (const [spanScale, expectedSpeed] of [[0.5, 120], [1, 240], [1.1, 264], [1.15, 276], [1.2, 276]]) {
            send(quaternion('Y', sign * (xDeadzone + oldXSpan * spanScale)), 1200);
            assert.ok(Math.abs(input.flight.vx - sign * expectedSpeed) < 1e-9);
        }
        const yDeadzone = deadzoneY * 0.25;
        const ySpan = (verticalRange - yDeadzone) / 2;
        for (const [spanScale, expectedSpeed] of [[0.5, 120], [1, 240], [1.15, 240]]) {
            send(quaternion('X', -sign * (yDeadzone + ySpan * spanScale)), 1200);
            assert.ok(Math.abs(input.flight.vy - sign * expectedSpeed) < 1e-9);
        }
    }
    input.flight.setCommand(1, 1);
    assert.ok(Math.abs(input.flight.vx / 276 - Math.SQRT1_2) < 1e-9);
    assert.ok(Math.abs(input.flight.vy / 240 - Math.SQRT1_2) < 1e-9);
    const start = input.events.events.find((event) => event.type === 'phase_change' && event.data.phase === 'flight_check');
    assert.equal(start.data.command_gain, 2);
    assert.equal(start.data.command_deadzone_scale, 0.25);
    assert.equal(start.data.command_horizontal_range_scale, 1.15);
    assert.equal(input.session.series.configuration.flight.command_horizontal_range_scale, 1.15);
    assert.equal(input.session.series.configuration.flight.max_speed, 276);
    assert.equal(input.session.series.configuration.flight.vertical_max_speed, 240);
});

for (const hand of ['left', 'right']) {
    test(`${hand}: JSON restores movement and force but requires fresh input and neutral`, () => {
        const { input, send, now } = calibratedInput(hand);
        const json = input.exportProfile();
        const data = JSON.parse(json);
        assert.deepEqual(Object.keys(data.hands), [hand]);
        assert.equal('neutral' in data.hands[hand].movement, false);
        assert.equal('poses' in data.hands[hand], false);
        const force = structuredClone(input.force.profiles[hand].mapping);
        input.loadProfile(json);
        assert.deepEqual(input.force.profiles[hand].mapping, force);
        assert.equal(input.movement.profiles[hand].mapping.neutral, null);
        assert.equal(input.start(now()), false);
        send(quaternion('Z', 1.7), 1100);
        assert.equal(input.force.reading(hand, now()).value, 50);
        assert.equal(input.start(now()), true);
        assert.equal(input.flight.running, false);
        assert.equal(input.attempt.active, false);
        for (let i = 0; i < 150; i++) send(quaternion('Z', 1.7), 1100);
        assert.equal(input.flight.running, true);
        assert.equal(input.movement.command.x, 0);
        assert.equal(input.movement.command.y, 0);
        assert.deepEqual(input.force.profiles[hand].mapping, force);
        assert.ok(input.events.events.some((event) => event.type === 'calibration_complete' && event.data.step === 'neutral' && event.frame_id === input.frames[hand]));
        const loaded = input.events.events.find((event) => event.type === 'calibration_complete' &&
            event.data.calibration === 'movement' && event.data.source === 'json_profile');
        assert.equal(loaded.data.mapping.neutral, null);
    });
}

const multiplyQuaternion = (q, r) => ({
    quatW: q.quatW * r.quatW - q.quatX * r.quatX - q.quatY * r.quatY - q.quatZ * r.quatZ,
    quatX: q.quatW * r.quatX + q.quatX * r.quatW + q.quatY * r.quatZ - q.quatZ * r.quatY,
    quatY: q.quatW * r.quatY - q.quatX * r.quatZ + q.quatY * r.quatW + q.quatZ * r.quatX,
    quatZ: q.quatW * r.quatZ + q.quatX * r.quatY - q.quatY * r.quatX + q.quatZ * r.quatW,
});

for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    test(`loaded profile preserves held/diagonal commands at world heading ${heading}`, () => {
        const { input, send, now } = calibratedInput();
        input.loadProfile(input.exportProfile());
        const neutral = multiplyQuaternion(quaternion('Z', heading), quaternion('X', -0.4));
        send(neutral);
        input.start(now());
        for (let i = 0; i < 150; i++) send(neutral);
        const diagonal = multiplyQuaternion(neutral,
            multiplyQuaternion(quaternion('Y', 0.1), quaternion('X', 0.1)));
        for (let i = 0; i < 300; i++) send(diagonal);
        assert.ok(input.flight.vx > 0 && input.flight.vy < 0);
        assert.ok(Math.abs(input.flight.vx + input.flight.vy) < 0.24);
        assert.deepEqual(input.movement.profiles.left.mapping.neutral.map((value) => Math.round(value * 1e8)),
            Object.values(neutral).map((value) => Math.round(value * 1e8)));
        send(neutral);
        assert.equal(input.flight.vx, 0);
        assert.equal(input.flight.vy, 0);
    });
}

test('menu neutral capture followed by Start produces actual movement', () => {
    const { input, send, now } = calibratedInput();
    input.center(now());
    for (let i = 0; i < 150; i++) send(quaternion('Y', 0.1));
    assert.equal(input.flight.running, false);
    assert.equal(input.reason, 'neutral_ready');
    assert.equal(input.start(now()), true);
    for (let i = 0; i < 20; i++) send(quaternion('Y', 0.25));
    assert.equal(input.flight.running, true);
    assert.ok(input.flight.x > 0);
    assert.equal(input.attempt.active, true);
});

test('in-flight neutral capture automatically restarts the same slot and movement works', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    assert.equal(input.center(now()), true);
    assert.equal(input.flight.running, false);
    for (let i = 0; i < 150; i++) {
        const q = quaternion('Z', 0.9);
        if (i % 2) for (const key of Object.keys(q)) q[key] *= -1;
        send(q);
    }
    assert.equal(input.movement.error, null);
    assert.equal(input.flight.running, true);
    assert.equal(input.movement.capture, null);
    assert.equal(input.attempt.context.try_number, 2);
    assert.equal(input.session.validCount, 0);
    const z = 0.9 / 2;
    const y = 0.2 / 2;
    const tilt = { quatW: Math.cos(z) * Math.cos(y), quatX: -Math.sin(z) * Math.sin(y),
        quatY: Math.cos(z) * Math.sin(y), quatZ: Math.sin(z) * Math.cos(y) };
    for (let i = 0; i < 20; i++) send(tilt);
    assert.ok(input.flight.x > 0);
    assert.equal(input.reason, 'flying');
});

test('moving during neutral capture fails without starting an attempt; retry succeeds', () => {
    const { input, send, now } = calibratedInput();
    input.loadProfile(input.exportProfile());
    send();
    input.start(now());
    for (let i = 0; i < 150; i++) send(quaternion('Z', i * 0.003));
    assert.equal(input.movement.error, 'unstable');
    assert.equal(input.movement.profiles.left.mapping.neutral, null);
    assert.equal(input.pendingStart, null);
    assert.equal(input.flight.running, false);
    assert.equal(input.attempt.active, false);
    input.start(now());
    for (let i = 0; i < 150; i++) send();
    assert.equal(input.flight.running, true);
});

for (const interruption of ['stop', 'focus', 'disconnect', 'gap']) {
    test(`pending neutral capture is canceled by ${interruption}`, () => {
        const { input, send, now } = calibratedInput();
        input.loadProfile(input.exportProfile());
        send();
        input.start(now());
        for (let i = 0; i < 70; i++) send();
        if (interruption === 'stop') input.stop('stopped');
        if (interruption === 'focus') input.loseFocus();
        if (interruption === 'disconnect') input.handlers.disconnect();
        if (interruption === 'gap') input.tick(now() + 500);
        assert.equal(input.pendingStart, null);
        assert.equal(input.movement.capture, null);
        assert.equal(input.movement.profiles.left.mapping.neutral, null);
        for (let i = 0; i < 200; i++) send();
        assert.equal(input.flight.running, false);
        assert.ok(input.force.profiles.left.mapping);
    });
}

test('JSON validation is atomic for malformed versions, axes, ranges and force channels', () => {
    const { input } = calibratedInput();
    const original = input.movement.profiles.left.mapping;
    const force = input.force.profiles.left.mapping;
    const json = input.exportProfile();
    for (const mutate of [
        (p) => { p.version = 2; },
        (p) => { p.hands = {}; },
        (p) => { p.hands.both = p.hands.left; },
        (p) => { p.hands.left.movement.xBasis = [0, 0, 0]; },
        (p) => { p.hands.left.movement.yBasis = p.hands.left.movement.xBasis; },
        (p) => { p.hands.left.movement.left = null; },
        (p) => { p.hands.left.movement.deadzoneX = 1; },
        (p) => { p.response.commandDeadzoneScale = 0; },
        (p) => { p.hands.left.force.pop(); },
        (p) => { p.hands.left.force[0].finger = 'thumb'; },
        (p) => { p.hands.left.force[0].direction = 0; },
        (p) => { p.hands.left.force[0].span = 0; },
        (p) => { p.hands.left.force[0].zero = null; },
        (p) => { p.hands.left.force[0].peakResponse = -10; },
        (p) => { p.hands.right = structuredClone(p.hands.left); p.hands.right.force = []; },
    ]) {
        const value = JSON.parse(json);
        mutate(value);
        assert.throws(() => input.loadProfile(JSON.stringify(value)), /invalid_profile/);
        assert.equal(input.movement.profiles.left.mapping, original);
        assert.equal(input.force.profiles.left.mapping, force);
        assert.equal(input.movement.profiles.right.mapping, undefined);
    }
    assert.throws(() => input.loadProfile('{broken'), /invalid_profile/);
});

test('both hands round-trip independently and loaded negative ADC response stays calibrated', () => {
    const left = calibratedInput();
    const right = calibratedInput('right');
    left.input.movement.profiles.right = right.input.movement.profiles.right;
    left.input.force.profiles.right = right.input.force.profiles.right;
    const json = JSON.parse(left.input.exportProfile());
    for (const channel of json.hands.right.force) {
        channel.direction = -1;
        channel.peakAdc = channel.zero - channel.peakResponse;
    }
    left.input.loadProfile(JSON.stringify(json));
    assert.ok(left.input.movement.profiles.left.mapping);
    assert.ok(left.input.movement.profiles.right.mapping);
    left.input.selectHand('right');
    left.send(quaternion('X', 0), 900, 'right');
    assert.equal(left.input.force.reading('right', left.now()).value, 50);
    assert.equal(left.input.hand, 'right');
});

test('repeated invalid samples do not flood calibration failure events', () => {
    const { input, now } = calibratedInput();
    const raw = { hand: 'left', imu: quaternion('X', 0), adc: [] };
    for (let i = 1; i <= 100; i++) input.sample(raw, now() + i * 10);
    assert.equal(input.events.events.filter((event) => event.type === 'calibration_failed' && event.data.reason === 'signal_lost').length, 2);
});

test('neutral rejects slow endpoint drift even when dispersion is below the limit', () => {
    const { input, send, now } = calibratedInput();
    input.loadProfile(input.exportProfile());
    send();
    input.start(now());
    for (let i = 0; i < 150; i++) send(quaternion('Z', Math.max(0, i - 49) * 0.0004));
    assert.equal(input.movement.error, 'unstable');
    assert.equal(input.flight.running, false);
    assert.equal(input.pendingStart, null);
});

test('loading a single opposite-hand profile selects that hand without reusing old input', () => {
    const left = calibratedInput();
    const right = calibratedInput('right');
    left.input.loadProfile(right.input.exportProfile());
    assert.equal(left.input.hand, 'right');
    assert.equal(left.input.ready(left.now()), false);
    assert.equal(left.input.movement.profiles.right.mapping.neutral, null);
    assert.ok(left.input.force.profiles.right.mapping);
});

for (const hand of ['left', 'right']) {
    test(`${hand}: real timeout series proposes one mutation, evaluates three attempts and immediately reproposes after a tie`, () => {
        const { input, send, now } = calibratedInput(hand, { ...ADAPTATION_OPTIONS, seed: 1 });
        input.start(now());
        const parent = structuredClone(input.session.series.configuration);
        const completeTimeouts = () => {
            for (let i = 0; i < 3; i++) {
                send();
                input.attempt.timeout(now());
                if (i < 2) assert.equal(input.restart(now()), true);
            }
        };
        completeTimeouts();
        assert.equal(input.adaptation.last.decision, 'propose');
        assert.equal(input.runtimeRules.forceMin, 20, 'No live mutation before explicit Next series');
        assert.equal(input.nextSeries(now()), true);
        assert.equal(input.attempt.rules.forceMin, 15);
        assert.equal(input.attempt.rules.forceMax, 85);
        const mapping = input.force.profiles[hand].mapping;
        input.calibrate('force', 'reset', now());
        assert.equal(input.force.profiles[hand].mapping, mapping, 'Calibration locked during candidate comparison');
        completeTimeouts();
        assert.equal(input.adaptation.lastDecision.decision, 'rollback');
        assert.equal(input.adaptation.last.decision, 'propose');
        assert.equal(input.adaptation.lastDecision.reason, 'tie');
        assert.equal(input.nextSeries(now()), true);
        assert.deepEqual(input.adaptation.pending.parent.configuration, parent);
        assert.deepEqual(input.session.series.configuration, input.adaptation.pending.candidate_configuration);
        assert.equal(input.attempt.rules.forceMin, 15);
        assert.equal(input.attempt.rules.forceMax, 85);
        assert.equal(input.session.current.adaptation_history.length, 3);
        const history = JSON.parse(input.session.exportJson()).sessions[0].adaptation_history;
        assert.equal(history[1].candidate.valid_attempts.length, 3);
        assert.equal(history[2].parent.series_id, 1);
        assert.equal(input.session.series.series_id, 3);
        input.endSession(now());
        assert.equal(input.runtimeRules.forceMin, 20);
        assert.equal(input.runtimeRules.forceMax, 80);
        assert.ok(input.events.events.some((e) => e.type === 'difficulty_changed'));
    });
}

for (const hand of ['left', 'right']) {
    test(`${hand}: collisions preserve source frames, attempt diagnostics and immutable exported history`, () => {
        const { input, send, now } = calibratedInput(hand);
        input.start(now());
        for (let i = 0; i < 160; i++) send(); // Acquire session neutral before pickup.
        for (let i = 0; i < 50; i++) send(quaternion('X', 0), 1100);
        assert.equal(input.attempt.physics.mode, 'attached');
        for (let i = 0; i < 40; i++) send(quaternion('X', 0.3), 1100);
        for (let i = 0; i < 400; i++) send(quaternion('Y', 0.3), 1100);
        assert.equal(input.attempt.collisions.count, 1);
        assert.ok(input.attempt.collisions.contactMs > 1000);
        const contacts = input.events.events.filter((event) => event.data.target === 'ground_collision');
        assert.ok(contacts.length > 0);
        for (const event of contacts) {
            assert.equal(event.data.hand, hand);
            assert.equal(event.data.mode, 'device');
            assert.ok(Number.isFinite(event.frame_id));
            assert.ok(event.data.contact_at_ms >= event.frame_id - 10 && event.data.contact_at_ms <= event.frame_id);
            assert.equal(event.data.attempt_time_ms, event.data.contact_at_ms - input.attempt.startedAt);
            assert.ok(event.data.obstacles.includes('ground'));
        }
        for (let i = 0; i < 100; i++) send(quaternion('X', 0), 1000); // Confirm an ordinary failed release.
        const record = input.session.current.attempts[0];
        assert.equal(record.status, 'failure');
        assert.ok(record.obstacle_passages.length > 0);
        assert.ok(record.obstacle_passages.every((passage) => !passage.reached && passage.Q === null));
        assert.ok(Object.isFrozen(record.obstacle_passages));
        const passageEvents = input.events.events.filter((event) => event.data.phase === 'obstacle_passage');
        for (const event of passageEvents) {
            assert.equal(event.data.hand, hand);
            assert.equal(event.data.mode, 'device');
            assert.ok(Number.isFinite(event.frame_id));
            assert.ok(event.data.at_ms >= event.frame_id - 10 && event.data.at_ms <= event.frame_id);
        }
        assert.deepEqual(JSON.parse(input.session.exportJson()).sessions[0].attempts[0].obstacle_passages, record.obstacle_passages);
        assert.ok(record.collisions.count >= 1);
        assert.ok(record.collisions.contact_ms > 1000);
        assert.ok(record.collisions.details.some((detail) => detail.obstacle_id === 'ground' && detail.command_ms.into > 0));
        assert.ok(Object.isFrozen(record.collisions.details));
        const detailEvents = input.events.events.filter((event) => event.data.target === 'obstacle_contact');
        assert.ok(detailEvents.length > 0);
        for (const event of detailEvents) {
            assert.equal(event.data.hand, hand);
            assert.ok(Number.isFinite(event.frame_id));
            assert.ok(['helicopter', 'cargo'].includes(event.data.body));
            assert.ok(['left', 'right', 'top', 'bottom'].includes(event.data.side));
        }
        assert.ok(Object.isFrozen(record.collisions));
        const roundEnd = input.events.events.find((event) => event.type === 'round_end');
        assert.deepEqual(roundEnd.data.collisions, record.collisions);
        const exported = JSON.parse(input.session.exportJson());
        assert.deepEqual(exported.sessions[0].attempts[0].collisions, record.collisions);
        assert.deepEqual(exported.sessions[0].series[0].configuration.obstacles, OBSTACLES);
        assert.ok(exported.sessions[0].series[0].configuration.obstacles.some((obstacle) => obstacle.id === 'ground' && obstacle.y === 662));
        const saved = structuredClone(record.collisions);
        input.restart(now());
        send();
        assert.deepEqual(input.attempt.collisions.snapshot(), { count: 0, contact_ms: 0 });
        assert.deepEqual(input.session.current.attempts[0].collisions, saved);
    });
}

test('session starts draw and export their own seed; retries and next series retain the generator', (t) => {
    let draws = 0;
    const seeds = [1, 1000, 1001];
    t.mock.method(globalThis.crypto, 'getRandomValues', (values) => {
        values[0] = seeds[draws++];
        return values;
    });
    const { input, send, now } = calibratedInput('left', ADAPTATION_OPTIONS);
    assert.equal(draws, 0, 'Calibration/setup must not consume a session seed');
    input.start(now());
    const firstController = input.adaptation;
    assert.equal(input.session.current.adaptation_seed, 1);
    for (let i = 0; i < 3; i++) {
        send();
        input.attempt.timeout(now());
        if (i < 2) input.restart(now());
    }
    assert.equal(input.adaptation, firstController);
    assert.equal(input.session.current.adaptation_history[0].initial_seed, 1);
    input.nextSeries(now());
    assert.equal(input.adaptation, firstController);
    assert.equal(draws, 1);
    input.endSession(now());
    input.newSession(now());
    assert.equal(draws, 2);
    assert.equal(input.session.current.adaptation_seed, 1000);
    const exported = JSON.parse(input.session.exportJson());
    assert.deepEqual(exported.sessions.map((s) => s.adaptation_seed), [1, 1000]);
    input.endSession(now()); // Discard empty unfinished session, then use the ordinary Start path.
    input.start(now());
    assert.equal(draws, 3);
    assert.equal(input.session.current.adaptation_seed, 1001);
    assert.equal(input.adaptation.initialSeed, 1001);
});
