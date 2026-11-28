const steps = ['rest', 'up', 'down', 'left', 'right'];
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const length = (v) => Math.sqrt(dot(v, v));
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)];

/** Accept unit or fixed-point quaternions by checking the norm of the whole vector. */
function readQuaternion(sample) {
    const raw = sample.rawImu;
    if (!raw || !['quatW', 'quatX', 'quatY', 'quatZ'].every((key) => Number.isFinite(raw[key]))) return null;
    const q = sample.imu?.quaternion;
    if (!q) return null;
    const normalized = [q.w, q.x, q.y, q.z];
    const sdkNorm = length(normalized);
    if (Number.isFinite(sdkNorm) && sdkNorm >= 0.8 && sdkNorm <= 1.2) {
        return normalized.map((value) => value / sdkNorm);
    }
    // Some streamers already emit unit quaternions, while the SDK divides
    // every component by 16384. Validate the complete raw vector in that case.
    const values = [raw.quatW, raw.quatX, raw.quatY, raw.quatZ];
    const rawNorm = length(values);
    if (!Number.isFinite(rawNorm) || rawNorm < 0.8 || rawNorm > 1.2) return null;
    return values.map((value) => value / rawNorm);
}

/** Average orientations after aligning quaternion signs (q and -q are identical). */
function average(samples) {
    const sum = [0, 0, 0, 0];
    for (const q of samples) {
        const sign = dot(q, samples[0]) < 0 ? -1 : 1;
        q.forEach((value, i) => { sum[i] += sign * value; });
    }
    const norm = length(sum);
    return sum.map((value) => value / norm);
}

/** Compose Hamilton quaternions stored in w,x,y,z order. */
function multiply(q, r) {
    const [w, x, y, z] = q;
    const [a, b, c, d] = r;
    return [w * a - x * b - y * c - z * d,
        w * b + x * a + y * d - z * c,
        w * c - x * d + y * a + z * b,
        w * d + x * c - y * b + z * a];
}

/** Relative rotation vector in the neutral sensor frame, using Hamilton w,x,y,z. */
function relative(neutral, q) {
    const [w, x, y, z] = neutral;
    const [a, b, c, d] = q;
    const result = [w * a + x * b + y * c + z * d,
        w * b - x * a - y * d + z * c,
        w * c + x * d - y * a - z * b,
        w * d - x * c + y * b - z * a];
    if (result[0] < 0) result.forEach((value, i) => { result[i] = -value; });
    const norm = Math.hypot(...result.slice(1));
    const scale = norm < 1e-8 ? 2 : 2 * Math.atan2(norm, result[0]) / norm;
    return result.slice(1).map((value) => value * scale);
}

/** Game-specific orientation calibration; each hand owns an independent profile. */
export class MovementController {
    /**
     * @param {Object} options
     * @param {number} options.commandGain - Gain for flight commands; preview position is unchanged.
     * @param {number} options.commandDeadzoneScale - Fraction of the calibrated dead zone for commands.
     * @param {number} options.commandHorizontalRangeScale - Scale for horizontal tilt beyond the command dead zone.
     */
    constructor({ commandGain = 1, commandDeadzoneScale = 1, commandHorizontalRangeScale = 1 } = {}) {
        if (!Number.isFinite(commandGain) || commandGain <= 0 ||
            !Number.isFinite(commandDeadzoneScale) || commandDeadzoneScale <= 0 ||
            !Number.isFinite(commandHorizontalRangeScale) || commandHorizontalRangeScale <= 0) {
            throw new Error('Invalid movement response settings');
        }
        this.commandGain = commandGain;
        this.commandDeadzoneScale = commandDeadzoneScale;
        this.commandHorizontalRangeScale = commandHorizontalRangeScale;
        this.profiles = { left: { poses: {} }, right: { poses: {} } };
        this.capture = null;
        this.lastSeen = { left: -Infinity, right: -Infinity };
        this.lastFrame = {};
        this.position = { x: 0, y: 0 };
        // Unsmoothed calibrated tilt for velocity control; preview position stays compatible.
        this.command = { x: 0, y: 0 };
        // Current unsmoothed projections in radians; null means no measured pose.
        this.tilt = null;
        this.lastUpdate = null;
        this.error = null;
    }

    /** Begin a one second settling period followed by two seconds of holding. */
    start(hand, step, now) {
        if (step === 'down') return;
        if (step !== 'rest' && !this.profiles[hand].poses.rest) throw new Error('rest_first');
        if (step === 'rest') this.profiles[hand].poses = {};
        else delete this.profiles[hand].poses[step];
        if (step === 'up') delete this.profiles[hand].poses.down;
        this.profiles[hand].mapping = null;
        this.resetPosition();
        this.capture = { hand, step, started: now, samples: [], lastSample: -Infinity, invalid: false };
        this.error = null;
    }

    /** Capture session neutral without changing the learned local axes or ranges. */
    startNeutral(hand, now) {
        if (!this.profiles[hand].mapping) throw new Error('missing_steps');
        this.invalidateNeutral(hand);
        this.capture = { hand, step: 'neutral', started: now, duration: 1500,
            settleMs: 500, samples: [], lastSample: -Infinity, invalid: false };
        this.error = null;
    }

    /** A disconnected device must establish a new reference before commanding flight. */
    invalidateNeutral(hand) {
        const mapping = this.profiles[hand].mapping;
        if (mapping) mapping.neutral = null;
        if (this.capture?.hand === hand) this.capture = null;
        if (hand === this.activeHand) this.resetPosition();
    }

    /** Process a sample with bounded calibration storage and constant runtime work. */
    sample(sample, hand, now) {
        this.activeHand = hand;
        if (!(sample.hand in this.profiles)) return;
        const q = readQuaternion(sample);
        this.lastFrame[sample.hand] = sample.frameId;
        if (q) this.lastSeen[sample.hand] = now;
        const capture = this.capture;
        if (capture && sample.hand === capture.hand && now - capture.started >= (capture.settleMs ?? 1000) && now - capture.started <= (capture.duration || 3000)) {
            if (!q) capture.invalid = true;
            else if (now - capture.lastSample >= 10 && capture.samples.length < 220) {
                capture.samples.push(q);
                capture.lastSample = now;
            }
        }
        if (sample.hand !== hand) return;
        if (!q) {
            this.tilt = null;
            this.command.x = 0;
            this.command.y = 0;
            this.lastSeen[hand] = -Infinity;
            this.lastUpdate = null;
            return;
        }
        const mapping = this.profiles[hand].mapping;
        if (!mapping?.neutral || capture) return;
        const v = relative(mapping.neutral, q);
        const [horizontal, vertical] = this.project(v, mapping);
        this.tilt ??= { x: 0, y: 0 };
        this.tilt.x = horizontal;
        this.tilt.y = vertical;
        const target = (value, positive, negative, deadzone, rangeScale = 1) => {
            const magnitude = Math.abs(value);
            if (magnitude <= deadzone) return 0;
            const range = (value > 0 ? positive : negative) - deadzone;
            return Math.sign(value) * Math.min(1, (magnitude - deadzone) / (range * rangeScale));
        };
        const x = target(horizontal, mapping.right, mapping.left, mapping.deadzoneX);
        const y = target(vertical, mapping.down, mapping.up, mapping.deadzoneY);
        const commandX = target(horizontal, mapping.right, mapping.left,
            mapping.deadzoneX * this.commandDeadzoneScale, this.commandHorizontalRangeScale);
        const commandY = target(vertical, mapping.down, mapping.up, mapping.deadzoneY * this.commandDeadzoneScale);
        this.command.x = Math.max(-1, Math.min(1, commandX * this.commandGain));
        this.command.y = Math.max(-1, Math.min(1, commandY * this.commandGain));
        const dt = this.lastUpdate === null ? 0 : Math.max(0, (now - this.lastUpdate) / 1000);
        const alpha = this.lastUpdate === null || dt > 0.5 ? 1 : 1 - Math.exp(-dt / 0.08);
        this.position.x += alpha * (x - this.position.x);
        this.position.y += alpha * (y - this.position.y);
        this.lastUpdate = now;
    }

    /** Finish capture only when the orientation remained stable and samples arrived. */
    finish(now) {
        const capture = this.capture;
        if (!capture || now - capture.started < (capture.duration || 3000)) return null;
        this.capture = null;
        const { hand, step, samples } = capture;
        if (capture.invalid || samples.length < 80 || now - this.lastSeen[hand] > 500 || capture.lastSample - capture.started < (capture.duration || 3000) - 200) {
            throw new Error('no_data');
        }
        const q = average(samples);
        const deviations = samples.map((value) => length(relative(q, value)));
        const noise = percentile(deviations, 0.95);
        // Technical stability limit, not a prescribed patient range of motion.
        if (noise > 0.035) throw new Error('unstable');
        const profile = this.profiles[hand];
        if (step === 'neutral') {
            // Reject slow drift too: low instantaneous motion alone is not a stable pose.
            if (length(relative(samples[0], samples.at(-1))) > 0.035) throw new Error('unstable');
            profile.mapping.neutral = q;
            this.resetPosition();
            return { hand, step, samples: samples.length, noise, neutral: q, frame_id: this.lastFrame[hand] };
        }
        if (step === 'rest') profile.poses = {};
        profile.poses[step] = { q, noise };
        if (step === 'up') {
            const neutral = profile.poses.rest.q;
            const inverseUp = [q[0], -q[1], -q[2], -q[3]];
            // qDown = qNeutral * inverse(qUp) * qNeutral:
            // invert the relative upward rotation, not the absolute orientation.
            profile.poses.down = {
                q: multiply(multiply(neutral, inverseUp), neutral),
                noise,
                source: 'mirrored_up',
            };
        }
        profile.mapping = null;
        this.resetPosition();
        return { hand, step, samples: samples.length, noise,
            automatic_down: step === 'up', frame_id: this.lastFrame[hand] };
    }

    /** Fit two independent motion axes and asymmetric comfortable ranges. */
    apply(hand) {
        const profile = this.profiles[hand];
        const poses = profile.poses;
        if (!steps.every((step) => poses[step])) throw new Error('missing_steps');
        const vectors = {};
        for (const step of steps.slice(1)) vectors[step] = relative(poses.rest.q, poses[step].q);
        const basis = (positive, negative) => {
            const v = positive.map((value, i) => value - negative[i]);
            const norm = length(v);
            if (norm < 1e-8) throw new Error('directions');
            return v.map((value) => value / norm);
        };
        const xBasis = basis(vectors.right, vectors.left);
        const yBasis = basis(vectors.down, vectors.up);
        const cross = dot(xBasis, yBasis);
        if (1 - cross * cross < 0.25) throw new Error('directions');
        const mapping = { neutral: poses.rest.q, xBasis, yBasis, cross };
        const projected = Object.fromEntries(Object.entries(vectors).map(([step, v]) => [step, this.project(v, mapping)]));
        mapping.right = projected.right[0];
        mapping.left = -projected.left[0];
        mapping.down = projected.down[1];
        mapping.up = -projected.up[1];
        const noise = Math.max(...steps.map((step) => poses[step].noise));
        const minimum = Math.max(0.005, noise * 3 / Math.sqrt(1 - cross * cross));
        for (const step of steps.slice(1)) {
            const v = vectors[step];
            const p = projected[step];
            const residual = v.map((value, i) => value - p[0] * xBasis[i] - p[1] * yBasis[i]);
            if (mapping[step] <= minimum * 2 || length(residual) > Math.max(minimum, length(v) * 0.3)) throw new Error('directions');
        }
        if (dot(vectors.left, vectors.right) >= 0 || dot(vectors.up, vectors.down) >= 0) throw new Error('directions');
        mapping.deadzoneX = minimum;
        mapping.deadzoneY = minimum;
        profile.mapping = mapping;
        this.resetPosition();
        return mapping;
    }

    project(v, mapping) {
        const x = dot(v, mapping.xBasis);
        const y = dot(v, mapping.yBasis);
        const determinant = 1 - mapping.cross * mapping.cross;
        return [(x - mapping.cross * y) / determinant, (y - mapping.cross * x) / determinant];
    }

    resetPosition() {
        this.tilt = null;
        this.command.x = 0;
        this.command.y = 0;
        this.position.x = 0;
        this.position.y = 0;
        this.lastUpdate = null;
    }

    reset(hand) {
        this.profiles[hand] = { poses: {} };
        this.capture = null;
        this.error = null;
        this.resetPosition();
    }
}
