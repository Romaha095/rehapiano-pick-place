import { FINGER_MAP } from '../js/config.js';

const format = 'rehapiano-helicopter-calibration';
const convention = 'hamilton-wxyz-local-v1';
const movementKeys = ['xBasis', 'yBasis', 'left', 'right', 'up', 'down', 'deadzoneX', 'deadzoneY'];
const forceKeys = ['finger', 'zero', 'direction', 'noise', 'deadzone', 'span', 'peakAdc', 'peakResponse'];
const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
const fail = () => { throw new Error('invalid_profile'); };

/** Validate untrusted JSON and copy only supported fields before changing live state. */
export function parseCalibrationProfile(value) {
    if (typeof value === 'string') {
        try { value = JSON.parse(value); } catch { fail(); }
    }
    if (!value || value.format !== format || value.version !== 1 || value.convention !== convention ||
        !value.hands || typeof value.hands !== 'object' || Array.isArray(value.hands)) fail();
    const hands = Object.keys(value.hands);
    if (!hands.length || hands.some((hand) => !['left', 'right'].includes(hand))) fail();
    const response = value.response;
    if (!response || !Number.isFinite(response.commandGain) || response.commandGain <= 0 || response.commandGain > 10 ||
        !Number.isFinite(response.commandDeadzoneScale) || response.commandDeadzoneScale <= 0 || response.commandDeadzoneScale > 1) fail();
    const result = { hands: {}, response: { commandGain: response.commandGain, commandDeadzoneScale: response.commandDeadzoneScale } };
    for (const hand of hands) {
        const entry = value.hands[hand];
        const source = entry?.movement;
        if (!source) fail();
        const movement = {};
        for (const key of movementKeys) {
            if (key.endsWith('Basis')) {
                const axis = source[key];
                if (!Array.isArray(axis) || axis.length !== 3 || !axis.every(Number.isFinite) || Math.abs(Math.hypot(...axis) - 1) > 0.00001) fail();
                movement[key] = axis.slice();
            } else {
                if (!Number.isFinite(source[key]) || source[key] <= 0 || source[key] > Math.PI) fail();
                movement[key] = source[key];
            }
        }
        movement.cross = dot(movement.xBasis, movement.yBasis);
        if (1 - movement.cross ** 2 < 0.25 ||
            movement.deadzoneX * 2 >= Math.min(movement.left, movement.right) ||
            movement.deadzoneY * 2 >= Math.min(movement.up, movement.down)) fail();
        // Session references and captured absolute poses never come from the file.
        movement.neutral = null;
        if (!Array.isArray(entry.force) || entry.force.length !== 5) fail();
        const force = entry.force.map((channel, index) => {
            if (!channel || channel.finger !== FINGER_MAP[index].en ||
                forceKeys.slice(1).some((key) => !Number.isFinite(channel[key]) || Math.abs(channel[key]) > Number.MAX_SAFE_INTEGER) ||
                ![1, -1].includes(channel.direction) || channel.noise < 0 || channel.deadzone <= 0 ||
                channel.deadzone < channel.noise * 3 || channel.span <= channel.deadzone * 2 ||
                channel.peakResponse < channel.span ||
                Math.abs(channel.direction * (channel.peakAdc - channel.zero) - channel.peakResponse) > 0.000001) fail();
            return Object.fromEntries(forceKeys.map((key) => [key, channel[key]]));
        });
        result.hands[hand] = { movement, force };
    }
    return result;
}

/** Export complete hand calibrations, excluding neutral, samples, identifiers and logs. */
export function serializeCalibrationProfile(movement, force) {
    const hands = {};
    for (const hand of ['left', 'right']) {
        const mapping = movement.profiles[hand].mapping;
        const channels = force.profiles[hand].mapping;
        if (!mapping || !channels) continue;
        hands[hand] = {
            movement: Object.fromEntries(movementKeys.map((key) => [key, mapping[key]])),
            force: channels.map((channel) => Object.fromEntries(forceKeys.map((key) => [key, channel[key]]))),
        };
    }
    const value = { format, version: 1, convention, units: { movement: 'radians', force: 'adc' },
        response: { commandGain: movement.commandGain, commandDeadzoneScale: movement.commandDeadzoneScale }, hands };
    parseCalibrationProfile(value);
    return JSON.stringify(value, null, 4);
}
