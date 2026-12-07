import { calculateSeriesMetrics, positionSequenceForZone, SERIES_LENGTH } from './helicopter-session.js';
import { measuredPassages, routeCandidateReason, selectRouteMutation } from './route-adaptation.js';
import { combinedDeliveryDecision, selectCombinedMutation } from './combined-adaptation.js';
import { COMBINED_ADAPTATION_RULES, ROUTE_ADAPTATION_RULES } from './adaptation-settings.js';

/** Distance of a measured FIT from the target interval [70, 80]. */
export function fitnessDistance(fit) {
    if (!Number.isFinite(fit) || fit < 0 || fit > 100) return null;
    return fit < 70 ? 70 - fit : fit > 80 ? fit - 80 : 0;
}

function copy(value) {
    return structuredClone(value);
}

function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

/** Require actual completed records and recompute aggregates instead of trusting supplied FIT. */
function reliable(series) {
    if (!series || series.status !== 'complete' || !series.configuration?.rules || !series.configuration?.zone ||
        !['device', 'simulation'].includes(series.configuration.mode) ||
        !Array.isArray(series.valid_attempts) || !series.valid_attempts.every((a) => a && typeof a === 'object') ||
        !Array.isArray(series.position_sequence?.zones) || series.position_sequence.zones.some((z) => !z ||
            ![z.x, z.y, z.width, z.height].every(Number.isFinite) || z.width <= 0 || z.height <= 0) ||
        series.attempt_limit !== SERIES_LENGTH ||
        series.valid_attempts?.length !== SERIES_LENGTH || series.position_sequence?.zones?.length !== SERIES_LENGTH) return false;
    const metrics = calculateSeriesMetrics(series.valid_attempts);
    if (!Number.isFinite(series.started_at_ms) || !Number.isFinite(series.ended_at_ms) ||
        series.ended_at_ms < series.started_at_ms ||
        new Set(series.valid_attempts.map((a) => a.attempt_id)).size !== SERIES_LENGTH) return false;
    return metrics && (metrics.C === null ? series.metrics?.C === null :
        Number.isFinite(series.metrics?.C) && Math.abs(series.metrics.C - metrics.C) < 1e-7) &&
        series.metrics?.successful_deliveries === metrics.successful_deliveries &&
        ['G', 'W', 'R', 'E', 'S', 'FIT'].every((key) =>
        Number.isFinite(series.metrics?.[key]) && Math.abs(series.metrics[key] - metrics[key]) < 1e-7) &&
        series.valid_attempts.every((a, i) => a.counted && a.attempt_number === i + 1 &&
            Number.isFinite(a.started_at_ms) && Number.isFinite(a.ended_at_ms) &&
            a.started_at_ms >= (i ? series.valid_attempts[i - 1].ended_at_ms : series.started_at_ms) &&
            a.ended_at_ms >= a.started_at_ms && a.ended_at_ms <= series.ended_at_ms &&
            a.mode === series.configuration.mode && a.selected_hand === series.configuration.hand &&
            same(a.configuration, series.configuration) && same(a.zone, series.position_sequence.zones[i]));
}

/**
 * (1+1) ES controller. Called only at series boundaries; never generates scored attempts.
 * Numeric steps/bounds must be explicitly supplied for the selected input mode.
 * Zone bounds apply to both sides; width and height change together around the same center.
 */
export class EvolutionStrategy {
    constructor({ settings = null, routeOnly = false, combined = false, inputMode = settings?.mode ?? 'device',
        seed = globalThis.crypto.getRandomValues(new Uint32Array(1))[0] } = {}) {
        if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Invalid adaptation seed');
        if (!['device', 'simulation'].includes(inputMode) || routeOnly && (settings || combined) ||
            combined && settings?.mode !== inputMode) throw new Error('Invalid adaptation mode');
        if (settings && (!['device', 'simulation'].includes(settings.mode) ||
            !['force', 'zone'].every((key) => {
                const p = settings[key];
                return p && [p.min, p.max, p.step].every(Number.isFinite) && p.min > 0 && p.max > p.min && p.step > 0;
            }))) throw new Error('Invalid adaptation settings');
        this.settings = settings ? copy(settings) : null;
        this.routeOnly = routeOnly;
        this.combined = combined;
        this.usesRoute = routeOnly || combined;
        this.inputMode = inputMode;
        this.initialSeed = seed >>> 0;
        this.randomState = this.initialSeed;
        this.pending = null;
        this.last = null;
        this.lastDecision = null;
        this.processed = new Set();
        this.routeParent = null;
        this.rejectedSteps = new Map();
    }

    /** Draw an index using the session's deterministic 32-bit LCG. */
    randomIndex(count) {
        this.randomState = (Math.imul(1664525, this.randomState) + 1013904223) >>> 0;
        return Math.floor(this.randomState / 0x100000000 * count);
    }

    randomComponent() {
        return ['force', 'zone'][this.randomIndex(2)];
    }

    /** Make one bounded width mutation, preserving all unrelated configuration fields. */
    mutate(configuration, component, direction) {
        const candidate = copy(configuration);
        const bounds = this.settings[component];
        const sign = direction === 'harder' ? -1 : 1;
        const width = component === 'force' ? configuration.rules.forceMax - configuration.rules.forceMin : configuration.zone.width;
        if (!Number.isFinite(width) || width < bounds.min || width > bounds.max) return null;
        const next = Math.max(bounds.min, Math.min(bounds.max, width + sign * bounds.step));
        if (next === width) return null;
        if (component === 'force') {
            const target = (configuration.rules.forceMax + configuration.rules.forceMin) / 2;
            candidate.rules.forceMin = target - next / 2;
            candidate.rules.forceMax = target + next / 2;
        } else {
            const zone = candidate.zone;
            if (!Number.isFinite(zone.height) || zone.height < bounds.min || zone.height > bounds.max) return null;
            const delta = sign < 0 ? Math.max(next - width, bounds.min - zone.height)
                : Math.min(next - width, bounds.max - zone.height);
            if (delta === 0) return null;
            zone.x -= delta / 2;
            zone.y -= delta / 2;
            zone.width += delta;
            zone.height += delta;
        }
        return candidate;
    }

    /** Return a next configuration plus a durable decision/proposal record, or null for untrusted data. */
    complete(series) {
        if (!reliable(series) || (this.usesRoute && series.configuration.mode !== this.inputMode)) return null;
        if (this.combined && !same(series.position_sequence, positionSequenceForZone(series.configuration.zone))) return null;
        const key = `${series.session_id}:${series.series_id}`;
        if (this.processed.has(key)) return null;
        if (this.pending) return this.evaluate(series, key);
        this.processed.add(key);
        this.lastDecision = null;
        return this.propose(series, series.ended_at_ms);
    }

    /** Reuse the winning completed measurement directly; never require a parent-only replay. */
    propose(series, decidedAt) {
        const parent = copy(series);
        const record = { decided_at_ms: decidedAt, parent, candidate_configuration: null, candidate: null, decision: 'keep', reason: 'hold',
            direction: null, component: null, initial_seed: this.initialSeed, seed_state: this.randomState, settings: copy(this.settings) };
        if (this.usesRoute) {
            const key = `${series.session_id}:${series.series_id}`;
            if (this.routeParent !== key) {
                this.routeParent = key;
                this.rejectedSteps.clear();
            }
            const nextIndex = (count) => this.randomIndex(count);
            const selection = this.combined
                ? selectCombinedMutation(series, (configuration, component, direction) => this.mutate(configuration, component, direction),
                    nextIndex, this.rejectedSteps)
                : selectRouteMutation(series, measuredPassages(series), nextIndex, this.rejectedSteps);
            const settings = this.combined ? { ...this.settings, combined: COMBINED_ADAPTATION_RULES, route: ROUTE_ADAPTATION_RULES }
                : ROUTE_ADAPTATION_RULES;
            Object.assign(record, selection, { mode: this.combined ? 'combined' : 'route-only', settings, random_state_after: this.randomState });
            if (selection.candidate_configuration) {
                record.decision = 'propose';
                if (selection.mutation) record.component = selection.mutation.gene === 'courseLevel' ? 'structural' : 'geometric';
                this.pending = copy(record);
            }
            this.last = copy(record);
            return { configuration: copy(record.candidate_configuration || series.configuration), record: copy(record) };
        }
        const fit = series.metrics.FIT;
        if (fit > 85 || fit < 70) {
            record.direction = fit > 85 ? 'harder' : 'easier';
            if (!this.settings || this.settings.mode !== series.configuration.mode) record.reason = 'settings_required';
            else {
                const { G, W } = series.metrics;
                const preferred = Math.abs(G - W) >= 10
                    ? ((record.direction === 'harder' ? G > W : G < W) ? 'force' : 'zone') : this.randomComponent();
                record.preferred_component = preferred;
                record.random_state_after = this.randomState;
                for (const component of [preferred, preferred === 'force' ? 'zone' : 'force']) {
                    const configuration = this.mutate(series.configuration, component, record.direction);
                    if (!configuration) continue;
                    Object.assign(record, { candidate_configuration: configuration, component, decision: 'propose',
                        reason: component === preferred ? 'threshold' : 'alternate_at_bound' });
                    this.pending = copy(record);
                    break;
                }
                if (!record.candidate_configuration) record.reason = 'bounds';
            }
        }
        this.last = copy(record);
        return { configuration: copy(record.candidate_configuration || series.configuration), record: copy(record) };
    }

    /** Abandon an unevaluated proposal at session end without scoring incomplete data. */
    cancel(now) {
        if (!this.pending) return null;
        const record = { ...copy(this.pending), decided_at_ms: now, decision: 'cancel', reason: 'session_ended' };
        this.pending = null;
        this.lastDecision = null;
        this.last = copy(record);
        return { configuration: copy(record.parent.configuration), record };
    }

    /** Compare only a separate, matching completed series. Incompatible data cannot consume a proposal. */
    evaluate(series, key) {
        const proposal = this.pending;
        const parent = proposal.parent;
        const centers = (s) => s.position_sequence.zones.map((z) => [z.x + z.width / 2, z.y + z.height / 2]);
        if (series.session_id !== parent.session_id || series.series_id <= parent.series_id || series.started_at_ms < parent.ended_at_ms ||
            !same(series.configuration, proposal.candidate_configuration) ||
            !(proposal.mutation ? same(series.position_sequence, parent.position_sequence) : same(centers(series), centers(parent)))) return null;
        this.processed.add(key);
        const parentDistance = fitnessDistance(parent.metrics.FIT);
        const candidateDistance = fitnessDistance(series.metrics.FIT);
        const unsafe = proposal.direction === 'harder' && series.metrics.FIT < 70;
        const harder = proposal.direction === 'harder';
        const routeReason = proposal.mutation ? routeCandidateReason(proposal, series, parentDistance, candidateDistance) : null;
        const deliveryDecision = this.combined && !proposal.mutation ? combinedDeliveryDecision(proposal, series, parentDistance, candidateDistance) : null;
        const accepted = routeReason ? routeReason === 'route_candidate_accepted' : deliveryDecision ?
            deliveryDecision.reason === 'combined_candidate_accepted' : harder ? !unsafe : candidateDistance < parentDistance;
        const record = { ...copy(proposal), decided_at_ms: series.ended_at_ms, candidate: copy(series), decision: accepted ? 'accept' : 'rollback',
            reason: routeReason ?? deliveryDecision?.reason ?? (unsafe ? 'harder_below_70' : harder ? (series.metrics.FIT > 85 ? 'still_easy' : 'adequate')
                : accepted ? 'improved' : candidateDistance === parentDistance ? 'tie' : 'worse'),
            parent_distance: parentDistance, candidate_distance: candidateDistance };
        if (deliveryDecision) record.candidate_evidence = deliveryDecision.evidence;
        if (!accepted && proposal.mutation) {
            this.rejectedSteps.set(proposal.mutation.gene, { mutation: proposal.mutation, feasibility: proposal.feasibility });
        } else if (!accepted && this.combined) {
            this.rejectedSteps.set(proposal.component, { component: proposal.component, direction: proposal.direction,
                feasibility: proposal.feasibility });
        }
        this.pending = null;
        const winner = accepted ? series : parent;
        const next = this.propose(winner, series.ended_at_ms);
        this.lastDecision = copy(record);
        return { configuration: next.configuration, selected_configuration: copy(winner.configuration),
            record: copy(record), next_record: next.record };
    }
}
