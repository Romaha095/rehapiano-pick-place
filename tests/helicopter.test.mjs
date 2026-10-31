import assert from 'node:assert/strict';
import test from 'node:test';

// Only the SDK configuration reader needs a browser global for these logic checks.
globalThis.window = { location: { search: '' } };
const { HelicopterFlight } = await import('../assets/helicopter-flight.js');
const { HelicopterInput } = await import('../assets/helicopter-input.js');
const { EventTypes } = await import('../js/game-events.js');
const { ForceController } = await import('../assets/force.js');
const { MovementController } = await import('../assets/movement.js');
const { SensorSample } = await import('../js/data-model.js');

const newFlight = () => new HelicopterFlight({ maxSpeed: 240, staleMs: 500 });
const quaternion = (axis, angle) => {
    const q = { quatW: Math.cos(angle / 2), quatX: 0, quatY: 0, quatZ: 0 };
    q[`quat${axis}`] = Math.sin(angle / 2);
    return q;
};

/** Drive the real controllers through all captures with deterministic synthetic samples. */
function calibratedInput(hand = 'left') {
    const input = new HelicopterInput(newFlight(), hand);
    input.streamer.connected = true;
    input.events.start();
    let now = 100;
    const send = (q = quaternion('X', 0), adc = 1000, selected = hand) => {
        now += 10;
        input.sample({ hand: selected, port: selected, sys_mono: now / 1000, frame_id: now,
            adc: [0, adc, adc, adc, adc, adc], imu: q }, now);
        input.tick(now);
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
    assert.ok(input.movement.command.x > preview.command.x * 2);
    compare(0);
    assert.equal(input.movement.command.x, 0);
    assert.equal(input.movement.command.y, 0);
});

test('increased sensitivity retains the speed cap and records response settings', () => {
    const { input, send, now } = calibratedInput();
    input.start(now());
    send(quaternion('Y', 0.3), 1200);
    assert.equal(input.flight.vx, 240);
    const start = input.events.events.find((event) => event.type === 'phase_change' && event.data.phase === 'flight_check');
    assert.equal(start.data.command_gain, 2);
    assert.equal(start.data.command_deadzone_scale, 0.25);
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
        assert.ok(Math.abs(input.movement.command.x + input.movement.command.y) < 0.001);
        assert.deepEqual(input.movement.profiles.left.mapping.neutral.map((value) => Math.round(value * 1e8)),
            Object.values(neutral).map((value) => Math.round(value * 1e8)));
        send(neutral);
        assert.equal(input.flight.vx, 0);
        assert.equal(input.flight.vy, 0);
    });
}

test('neutral accepts quaternion sign flips; manual centering stops without auto restart', () => {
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
    assert.equal(input.flight.running, false);
    assert.equal(input.movement.capture, null);
    assert.ok(input.movement.profiles.left.mapping.neutral);
    input.start(now());
    assert.equal(input.flight.running, true);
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
