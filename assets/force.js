import { FINGER_MAP } from '../js/config.js';

const fingers = Object.values(FINGER_MAP).map((finger) => finger.en);
const durations = { rest: 4000, squeeze: 6000, hold: 4000 };
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)];
const newProfile = () => ({ steps: {}, mapping: null });

/** Calibrate signed ADC changes independently for each hand and finger. */
export class ForceController {
    constructor({ combinedCapture = false, retainCalibrationOnReconnect = false } = {}) {
        this.combinedCapture = combinedCapture;
        this.retainCalibrationOnReconnect = retainCalibrationOnReconnect;
        this.profiles = { left: newProfile(), right: newProfile() };
        this.lastSeen = { left: -Infinity, right: -Infinity };
        this.lastFrame = {};
        this.latest = {};
        this.filtered = {};
        this.capture = null;
        this.error = null;
        this.errorFinger = null;
        this.lostHands = new Set();
    }

    /** Capture legacy stages after preparation, or the full three-second combined squeeze. */
    start(hand, step, now) {
        const profile = this.profiles[hand];
        if (!(step in durations)) return;
        if (this.combinedCapture && step === 'hold') throw new Error('missing_steps');
        if (now - this.lastSeen[hand] > 500) throw new Error('no_data');
        if (step !== 'rest' && !profile.steps.rest) throw new Error('rest_first');
        if (step === 'hold' && !profile.steps.squeeze) throw new Error('squeeze_first');
        if (step === 'rest') profile.steps = {};
        if (step === 'squeeze') {
            delete profile.steps.squeeze;
            delete profile.steps.hold;
        }
        if (step === 'hold') delete profile.steps.hold;
        profile.mapping = null;
        const combined = this.combinedCapture && step === 'squeeze';
        this.capture = { hand, step, combined, started: now, duration: combined ? 3000 : durations[step],
            samples: [], holdSamples: [], lastSample: now, lastStored: -Infinity, invalid: false };
        this.error = null;
        this.errorFinger = null;
    }

    /** Read finite raw ADC values; do not accept the SDK's missing-value zero fallback. */
    sample(sample, now) {
        const hand = sample.hand;
        if (!(hand in this.profiles)) return;
        const values = fingers.map((finger, index) => {
            const raw = sample.rawAdc?.[FINGER_MAP[index].adcIndex];
            return Number.isFinite(raw) ? raw : NaN;
        });
        this.lastFrame[hand] = sample.frameId;
        const valid = values.every(Number.isFinite);
        const capture = this.capture;
        if (capture?.hand === hand && (!valid || now - capture.lastSample > 500)) capture.invalid = true;
        if (!valid) {
            this.lastSeen[hand] = -Infinity;
            return;
        }
        if (!this.retainCalibrationOnReconnect && now - this.lastSeen[hand] > 500 && Object.keys(this.profiles[hand].steps).length && !capture) {
            this.reset(hand, 'reconnect');
            this.lostHands.add(hand);
        }
        const dt = now - this.lastSeen[hand];
        const alpha = !Number.isFinite(dt) || dt > 500 ? 1 : 1 - Math.exp(-Math.max(0, dt) / 80);
        const filtered = this.filtered[hand] || values.slice();
        values.forEach((value, index) => { filtered[index] += alpha * (value - filtered[index]); });
        this.filtered[hand] = filtered;
        this.latest[hand] = values;
        this.lastSeen[hand] = now;
        if (capture?.hand !== hand) return;
        const elapsed = now - capture.started;
        if (elapsed >= (capture.combined ? 0 : 1000) && elapsed <= capture.duration && now - capture.lastStored >= 10 && capture.samples.length < 600) {
            capture.samples.push(values);
            if (capture.combined && elapsed >= capture.duration - 1000) capture.holdSamples.push(values);
            capture.lastStored = now;
        }
        capture.lastSample = now;
    }

    /** Validate continuity and derive robust per-finger values when a capture ends. */
    finish(now) {
        const capture = this.capture;
        if (!capture || now - capture.started < capture.duration) return null;
        this.capture = null;
        const { hand, step, samples } = capture;
        if (capture.invalid || samples.length < (capture.duration - 1000) / 25 || now - this.lastSeen[hand] > 500 || capture.lastSample - capture.started < capture.duration - 250) {
            throw new Error('no_data');
        }
        const summarize = (records) => fingers.map((finger, index) => {
            const values = records.map((sample) => sample[index]);
            return { median: percentile(values, 0.5), low: percentile(values, 0.05), high: percentile(values, 0.95),
                min: Math.min(...values), max: Math.max(...values) };
        });
        const stats = summarize(samples);
        this.profiles[hand].steps[step] = stats;
        try {
            if (capture.combined) {
                if (capture.holdSamples.length < 40) throw new Error('no_data');
                this.profiles[hand].steps.hold = summarize(capture.holdSamples);
            }
            if (step !== 'rest') this.buildMapping(hand, step === 'hold' || capture.combined);
        } catch (error) {
            delete this.profiles[hand].steps[step];
            if (capture.combined) delete this.profiles[hand].steps.hold;
            throw error;
        }
        return { hand, step, samples: samples.length, stats, combined_hold: capture.combined,
            hold_stats: capture.combined ? this.profiles[hand].steps.hold : undefined, frame_id: this.lastFrame[hand] };
    }

    /** Reject channels whose comfortable response cannot be separated from rest noise. */
    buildMapping(hand, requireHold = true) {
        const steps = this.profiles[hand].steps;
        if (!steps.rest || !steps.squeeze || (requireHold && !steps.hold)) throw new Error('missing_steps');
        return fingers.map((finger, index) => {
            const rest = steps.rest[index];
            const squeeze = steps.squeeze[index];
            const zero = rest.median;
            const direction = Math.abs(squeeze.high - zero) >= Math.abs(squeeze.low - zero) ? 1 : -1;
            const peak = direction > 0 ? squeeze.high - zero : zero - squeeze.low;
            const noise = Math.max(zero - rest.low, rest.high - zero);
            // Relative signal quality checks, not clinical force limits.
            const deadzone = Math.max(noise * 3, Number.EPSILON * Math.max(1, Math.abs(zero)) * 16);
            const fail = (message) => {
                this.errorFinger = finger;
                throw new Error(message);
            };
            if (peak <= deadzone * 2) fail('range');
            let span = peak;
            if (requireHold) {
                const hold = steps.hold[index];
                span = direction * (hold.median - zero);
                // A transient squeeze peak need not persist while the fingers stay
                // pressed. Hold defines the sustainable reference independently;
                // require a signed response above rest noise, not a peak ratio.
                if (span <= deadzone * 2) fail('hold_range');
                if (hold.high - hold.low > span * 0.3) fail('unstable');
            }
            return { finger, zero, direction, noise, deadzone, span,
                peakAdc: direction > 0 ? (squeeze.max ?? squeeze.high) : (squeeze.min ?? squeeze.low),
                peakResponse: direction > 0 ? (squeeze.max ?? squeeze.high) - zero : zero - (squeeze.min ?? squeeze.low) };
        });
    }

    /** Apply validated rest, peak and holding data atomically for the selected hand. */
    apply(hand) {
        const mapping = this.buildMapping(hand);
        this.profiles[hand].mapping = mapping;
        this.error = null;
        this.errorFinger = null;
        return mapping;
    }

    /** Return a calibrated or provisional aggregate; raw ADC has no physical unit. */
    reading(hand, now) {
        if (now - this.lastSeen[hand] > 500 || !this.filtered[hand]) return { kind: 'missing', value: null };
        let mapping = this.profiles[hand].mapping;
        const applied = Boolean(mapping);
        if (!mapping && this.profiles[hand].steps.squeeze) {
            try { mapping = this.buildMapping(hand, false); } catch { mapping = null; }
        }
        if (!mapping) return { kind: 'raw', value: Math.round(this.filtered[hand].reduce((sum, value) => sum + value, 0)) };
        let response = 0;
        let range = 0;
        mapping.forEach((channel, index) => {
            response += Math.max(0, channel.direction * (this.filtered[hand][index] - channel.zero) - channel.deadzone);
            range += channel.span - channel.deadzone;
        });
        return { kind: applied ? 'calibrated' : 'preview', value: Math.round(Math.max(0, Math.min(100, response / range * 100))) };
    }

    /** Clear only this hand's force profile, leaving movement calibration intact. */
    reset(hand, reason = null) {
        this.profiles[hand] = newProfile();
        delete this.filtered[hand];
        this.error = reason;
        this.errorFinger = null;
    }
}
