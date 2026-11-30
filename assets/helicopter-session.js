import { calculateFit } from './attempt-metrics.js';
import { summarizeSeriesPassages } from './obstacle-passages.js';

export const SERIES_LENGTH = 3;
export const POSITION_OFFSETS = Object.freeze([0, -40, 40]);

/** Resolve the same ordered target centers for every series, including a resized zone. */
export function positionSequenceForZone(zone) {
    return { id: 'horizontal-v2', offsets: POSITION_OFFSETS,
        zones: POSITION_OFFSETS.map((offset) => ({ ...zone, x: zone.x + offset })) };
}

/** Copy and recursively freeze record data, keeping live controllers out of history. */
function snapshot(value) {
    const freeze = (item) => {
        if (item && typeof item === 'object') {
            Object.values(item).forEach(freeze);
            Object.freeze(item);
        }
        return item;
    };
    return freeze(structuredClone(value));
}

function scored(result) {
    const m = result.metrics;
    return ['success', 'failure'].includes(result.status) && m && Number.isFinite(m.R) &&
        Number.isFinite(m.E) && m.E >= 0 && m.E <= 100 &&
        (m.C === null ? m.R === 0 && m.E === 0 : Number.isFinite(m.C) && m.C >= 0 && m.C <= 100) &&
        calculateFit(m.G, m.W, m.S, m.R) !== null &&
        m.S === (result.status === 'success' ? 100 : 0) && Number.isFinite(m.FIT) &&
        Math.abs(m.FIT - calculateFit(m.G, m.W, m.S, m.R)) < 1e-7;
}

/** Arithmetic means of exactly three valid outcomes; incomplete data never has a series score. */
export function calculateSeriesMetrics(attempts) {
    if (attempts.length !== SERIES_LENGTH || !attempts.every(scored)) return null;
    const G = attempts.reduce((sum, a) => sum + a.metrics.G, 0) / SERIES_LENGTH;
    const W = attempts.reduce((sum, a) => sum + a.metrics.W, 0) / SERIES_LENGTH;
    const successes = attempts.filter((a) => a.status === 'success').length;
    const S = 100 * successes / SERIES_LENGTH;
    const mean = (key) => attempts.reduce((sum, a) => sum + a.metrics[key], 0) / SERIES_LENGTH;
    const R = mean('R');
    const E = mean('E');
    const C = attempts.every((a) => Number.isFinite(a.metrics.C)) ? mean('C') : null;
    return { G, W, C, E, R, S, FIT: calculateFit(G, W, S, R), successful_deliveries: successes };
}

/** Session/series lifecycle. All externally visible records are immutable, with explicit transitions. */
export class HelicopterSession {
    constructor(emit = () => {}) {
        this.emit = emit;
        this.sessions = [];
        this.current = null;
        this.series = null;
        this.activeAttempt = null;
        this.nextSessionId = 1;
    }

    get active() { return this.current?.status === 'active'; }
    get configurationLocked() { return this.active && this.series?.status === 'running'; }
    get validCount() { return this.series?.valid_attempts.length || 0; }
    get canStartAttempt() { return this.configurationLocked && !this.activeAttempt && this.validCount < SERIES_LENGTH; }

    /** Start explicitly; earlier sessions remain in history. Times use the page's monotonic clock. */
    start(now, configuration) {
        if (this.active || !Number.isFinite(now)) return false;
        const zone = configuration.zone;
        const validInput = configuration.mode === 'device' ? ['left', 'right'].includes(configuration.hand) :
            configuration.mode === 'simulation' && configuration.hand === null;
        if (!validInput || !zone ||
            ![zone.x, zone.y, zone.width, zone.height].every(Number.isFinite) || zone.width <= 0 || zone.height <= 0) return false;
        this.series = null;
        this.current = snapshot({ session_id: this.nextSessionId++, status: 'active',
            mode: configuration.mode, selected_hand: configuration.hand, configuration,
            started_at_ms: now, ended_at_ms: null, completion: null, reason: null,
            series: [], attempts: [], invalid_attempts: [], interrupted_attempts: [], adaptation_history: [] });
        this.sessions.push(this.current);
        this.emit('game_start', { session_id: this.current.session_id, configuration: this.current.configuration });
        return this.nextSeries(now, configuration);
    }

    /** Begin a series only on explicit selection; its entire position sequence is fixed up front. */
    nextSeries(now, configuration) {
        if (!this.active || this.activeAttempt || (this.series && this.series.status === 'running') ||
            !Number.isFinite(now) || now < (this.series?.ended_at_ms ?? this.current.started_at_ms) ||
            configuration.mode !== this.current.mode || configuration.hand !== this.current.selected_hand) return false;
        const zone = configuration.zone;
        if (!zone || ![zone.x, zone.y, zone.width, zone.height].every(Number.isFinite) || zone.width <= 0 || zone.height <= 0) return false;
        this.series = snapshot({ series_id: this.current.series.length + 1, session_id: this.current.session_id,
            status: 'running', started_at_ms: now, ended_at_ms: null, configuration, attempt_limit: SERIES_LENGTH,
            position_sequence: positionSequenceForZone(zone),
            attempts: [], valid_attempts: [], invalid_attempts: [], interrupted_attempts: [], metrics: null, passage_summary: null });
        this.updateCurrent({ series: [...this.current.series, this.series] });
        this.emit('phase_change', { phase: 'series_start', session_id: this.current.session_id,
            series_id: this.series.series_id, configuration: this.series.configuration,
            position_sequence: this.series.position_sequence });
        return true;
    }

    matches(configuration) {
        return !this.configurationLocked || JSON.stringify(configuration) === JSON.stringify(this.series.configuration);
    }

    /** Allocate a slot only when a real attempt starts, after session-neutral acquisition. */
    beginAttempt(now, attemptId, configuration, sourceFrame = null) {
        if (!this.canStartAttempt || !this.matches(configuration) || !Number.isFinite(now) ||
            now < (this.series.attempts.at(-1)?.ended_at_ms ?? this.series.started_at_ms)) return null;
        const attemptNumber = this.validCount + 1;
        this.activeAttempt = snapshot({ session_id: this.current.session_id, series_id: this.series.series_id,
            attempt_id: attemptId, attempt_number: attemptNumber,
            try_number: this.series.attempts.filter((a) => a.attempt_number === attemptNumber).length + 1,
            mode: this.current.mode, selected_hand: this.current.selected_hand,
            started_at_ms: now, configuration: this.series.configuration,
            zone: this.series.position_sequence.zones[attemptNumber - 1],
            source_frame_id_at_start: Number.isFinite(sourceFrame) ? sourceFrame : null });
        return this.activeAttempt;
    }

    /** Preserve every finished record; only valid success/failure advances the three-attempt count. */
    recordAttempt(result, now, frameId = null) {
        if (!this.activeAttempt || result.attempt_id !== this.activeAttempt.attempt_id) return false;
        const validTime = Number.isFinite(now) && now >= this.activeAttempt.started_at_ms;
        const counted = validTime && Boolean(scored(result));
        const status = counted ? result.status : result.status === 'interrupted' ? 'interrupted' : 'invalid';
        const record = snapshot({ ...result, ...this.activeAttempt, ended_at_ms: validTime ? now : this.activeAttempt.started_at_ms,
            status, reason: !validTime ? 'invalid_time' : !counted && ['success', 'failure'].includes(result.status) ? 'invalid_metrics' : result.reason,
            ...(!counted && Array.isArray(result.obstacle_passages) ? {
                obstacle_passages: result.obstacle_passages.map((passage) => ({ ...passage, Q: null })),
            } : {}),
            metrics: counted ? result.metrics : null, counted,
            frame_id: Number.isFinite(frameId) ? frameId : null });
        this.activeAttempt = null;
        const valid = [...this.series.valid_attempts, ...(counted ? [record] : [])];
        const invalid = [...this.series.invalid_attempts, ...(status === 'invalid' ? [record] : [])];
        const interrupted = [...this.series.interrupted_attempts, ...(status === 'interrupted' ? [record] : [])];
        this.series = snapshot({ ...this.series, attempts: [...this.series.attempts, record],
            valid_attempts: valid, invalid_attempts: invalid, interrupted_attempts: interrupted,
            status: valid.length === SERIES_LENGTH ? 'complete' : 'running',
            ended_at_ms: valid.length === SERIES_LENGTH ? now : null, metrics: calculateSeriesMetrics(valid),
            passage_summary: summarizeSeriesPassages(valid, SERIES_LENGTH, this.series.configuration.obstacles) });
        this.updateCurrent({ attempts: [...this.current.attempts, record],
            invalid_attempts: [...this.current.invalid_attempts, ...(status === 'invalid' ? [record] : [])],
            interrupted_attempts: [...this.current.interrupted_attempts, ...(status === 'interrupted' ? [record] : [])],
            series: this.current.series.map((s) => s.series_id === this.series.series_id ? this.series : s) });
        if (this.series.status === 'complete') this.emit('phase_change', { phase: 'series_complete',
            session_id: this.current.session_id, series_id: this.series.series_id, metrics: this.series.metrics,
            passage_summary: this.series.passage_summary }, record.frame_id);
        return true;
    }

    /** Keep completed series only; discard a session entirely if it has no completed series. */
    end(now, reason = 'user_end') {
        if (!this.active || this.activeAttempt || !Number.isFinite(now)) return false;
        now = Math.max(now, this.series.started_at_ms, this.current.attempts.at(-1)?.ended_at_ms || 0);
        const sessionId = this.current.session_id;
        const completed = this.current.series.filter((s) => s.status === 'complete');
        if (completed.length === 0) {
            this.sessions.pop();
            this.current = null;
            this.series = null;
            this.emit('game_end', { session_id: sessionId, completion: 'discarded', completed_series: 0, reason });
            return true;
        }
        const keep = new Set(completed.map((s) => s.series_id));
        this.series = completed.at(-1);
        this.updateCurrent({ status: 'ended', ended_at_ms: now, reason,
            completion: 'after_complete_series', series: completed,
            attempts: this.current.attempts.filter((a) => keep.has(a.series_id)),
            invalid_attempts: this.current.invalid_attempts.filter((a) => keep.has(a.series_id)),
            interrupted_attempts: this.current.interrupted_attempts.filter((a) => keep.has(a.series_id)) });
        this.emit('game_end', { session_id: this.current.session_id, completion: this.current.completion,
            completed_series: this.current.series.filter((s) => s.status === 'complete').length, reason });
        return true;
    }

    updateCurrent(changes) {
        this.current = snapshot({ ...this.current, ...changes });
        this.sessions[this.sessions.length - 1] = this.current;
    }

    /** Downloadable page-local history, including partial series; no platform payload is implied. */
    exportJson() {
        return JSON.stringify({ format: 'rehapiano-helicopter-sessions', version: 2,
            time_origin: 'performance.now_ms_per_page', sessions: this.sessions, active_attempt: this.activeAttempt }, null, 2);
    }
}
