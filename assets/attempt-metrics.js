import { ROUTE_RULES } from './route-quality.js';

/** Weighted performance score, or null when any component is unavailable/invalid. */
export function calculateFit(g, w, s, r = 0) {
    if (![g, w, s, r].every((value) => Number.isFinite(value) && value >= 0 && value <= 100)) return null;
    const weights = ROUTE_RULES.fitWeights;
    return (g + w + r) / 3 * (weights.G + weights.W + weights.R) + weights.S * s;
}

/**
 * Constant-memory elapsed-time accumulator. Observations hold on [time, nextTime).
 * Call advance before replacing a predicate; rendering must never supply observations.
 */
export class AttemptMetrics {
    constructor(windowMs = 2000, { preparationMs = 500, graceMs = 150 } = {}) {
        if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error('Invalid metric window');
        if (![preparationMs, graceMs].every((value) => Number.isFinite(value) && value >= 0)) throw new Error('Invalid preparation settings');
        this.windowMs = windowMs;
        this.preparationMs = preparationMs;
        this.graceMs = graceMs;
        this.preparedMs = 0;
        this.neutralGapSince = null;
        this.lastTime = null;
        this.windowStart = null;
        this.carryingMs = 0;
        this.inBandMs = 0;
        this.insideNeutralMs = 0;
        this.insideNotNeutralMs = 0;
        this.outsideZoneMs = 0;
        this.state = null;
        this.valid = true;
    }

    /** Account for the previous observation; freeze G durations and W at the window deadline. */
    advance(now) {
        if (!Number.isFinite(now) || (this.lastTime !== null && now < this.lastTime)) {
            this.valid = false;
            return;
        }
        if (this.state?.carrying) {
            const dt = now - this.lastTime;
            if (this.windowStart === null && this.state.inside) {
                if (this.state.neutral) {
                    const neededMs = this.preparationMs - this.preparedMs;
                    if (dt >= neededMs) this.windowStart = this.lastTime + neededMs;
                    this.preparedMs = Math.min(this.preparationMs, this.preparedMs + dt);
                } else if (this.neutralGapSince !== null && now - this.neutralGapSince > this.graceMs) {
                    this.preparedMs = 0;
                }
            }
            const scoringEnd = this.windowStart === null ? now : Math.min(now, this.windowStart + this.windowMs);
            const carryingDt = Math.max(0, scoringEnd - this.lastTime);
            this.carryingMs += carryingDt;
            if (this.state.inBand) this.inBandMs += carryingDt;
            if (this.windowStart !== null) {
                const windowDt = Math.max(0, Math.min(now, this.windowStart + this.windowMs) -
                    Math.max(this.lastTime, this.windowStart));
                if (!this.state.inside) this.outsideZoneMs += windowDt;
                else if (!this.state.neutral) this.insideNotNeutralMs += windowDt;
                else this.insideNeutralMs += windowDt;
            }
        }
        this.lastTime = now;
    }

    /** Both neutral axes must already have been validated by the calibrated input adapter. */
    observe(now, { carrying, inBand, inside, neutral }) {
        this.advance(now);
        if (![carrying, inBand, inside, neutral].every((value) => typeof value === 'boolean')) {
            this.valid = false;
            return;
        }
        if (this.windowStart === null) {
            if (!carrying || !inside) {
                this.preparedMs = 0;
                this.neutralGapSince = null;
            } else if (neutral) {
                this.neutralGapSince = null;
                if (this.preparationMs === 0) this.windowStart = now;
            } else if (this.neutralGapSince === null) {
                this.neutralGapSince = now;
            }
        }
        this.state = { carrying, inBand, inside, neutral };
    }

    /** Invalid/interrupted attempts never acquire scores. A reliable no-pickup failure has G=0. */
    result(status, route = { C: null, E: 0, R: 0 }) {
        if (!route || !this.valid || !this.state || !['success', 'failure'].includes(status) ||
            (this.state?.carrying && this.carryingMs === 0)) return null;
        const G = this.carryingMs > 0 ? Math.min(100, 100 * this.inBandMs / this.carryingMs) : 0;
        const W = Math.min(100, 100 * this.insideNeutralMs / this.windowMs);
        const S = status === 'success' ? 100 : 0;
        return { G, W, S, ...route, FIT: calculateFit(G, W, S, route.R), carrying_ms: this.carryingMs,
            in_band_ms: this.inBandMs, inside_neutral_ms: this.insideNeutralMs,
            inside_not_neutral_ms: this.insideNotNeutralMs, outside_zone_ms: this.outsideZoneMs };
    }
}
