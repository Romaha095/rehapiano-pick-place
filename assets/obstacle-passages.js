import { CONTACT_EPISODE_GAP_MS } from './contact-episodes.js';
import { OBSTACLES } from './building-collisions.js';
import { emptyPassageContacts, mergePassageContacts, PassageContacts } from './passage-contacts.js';
import { ropeDistanceSquared } from './rope-collisions.js';

/** Game-space observation and quality settings. */
export const PASSAGE_RULES = Object.freeze({
    version: 3, approachDistance: 120, retreatDistance: 24,
    contactPenalty: 0.10, contactSecondPenalty: 0.05, contactEpisodeGapMs: CONTACT_EPISODE_GAP_MS, interruptedApproachPenalty: 0.15,
    minimumEvidence: 2, masteryThreshold: 85,
});
const epsilon = 1e-6;

function span(bodies, rope) {
    let left = rope ? Math.min(rope.x, rope.hookX) : Infinity;
    let right = rope ? Math.max(rope.x, rope.hookX) : -Infinity;
    for (const body of bodies) {
        left = Math.min(left, body.left);
        right = Math.max(right, body.right);
    }
    return { left, right };
}

function sideOf(bounds, obstacle) {
    if (bounds.right <= obstacle.x) return 'left';
    if (bounds.left >= obstacle.x + obstacle.width) return 'right';
    return null;
}

function observeHeight(active, top, bottom, obstacle) {
    active.observedOverlap = true;
    active.above &&= bottom <= obstacle.y + epsilon;
    active.below &&= top >= obstacle.y + obstacle.height - epsilon;
}

/** Classify the portions of the bodies and rope occupying the primary obstacle's horizontal span. */
function observeTraversal(active, bodies, rope, obstacle) {
    const left = obstacle.x + epsilon;
    const right = obstacle.x + obstacle.width - epsilon;
    for (const body of bodies) {
        if (body.right > left && body.left < right) observeHeight(active, body.top, body.bottom, obstacle);
    }
    if (!rope || Math.max(rope.x, rope.hookX) <= left || Math.min(rope.x, rope.hookX) >= right) return;
    const dx = rope.hookX - rope.x;
    const dy = rope.hookY - rope.y;
    if (Math.abs(dx) <= epsilon) {
        observeHeight(active, Math.min(rope.y, rope.hookY), Math.max(rope.y, rope.hookY), obstacle);
        return;
    }
    const yA = rope.y + dy * Math.max(0, Math.min(1, (left - rope.x) / dx));
    const yB = rope.y + dy * Math.max(0, Math.min(1, (right - rope.x) / dx));
    observeHeight(active, Math.min(yA, yB), Math.max(yA, yB), obstacle);
}

function clearanceSquared(colliders, bodies, rope, minimum) {
    for (const { x, y, width, height } of colliders) {
        for (const { left, right, top, bottom } of bodies) {
            const dx = Math.max(0, x - right, left - x - width);
            const dy = Math.max(0, y - bottom, top - y - height);
            minimum = Math.min(minimum, dx * dx + dy * dy);
        }
        if (rope && minimum > 0) {
            const dx = Math.max(0, x - Math.max(rope.x, rope.hookX), Math.min(rope.x, rope.hookX) - x - width);
            const dy = Math.max(0, y - Math.max(rope.y, rope.hookY), Math.min(rope.y, rope.hookY) - y - height);
            if (dx * dx + dy * dy < minimum) minimum = Math.min(minimum, ropeDistanceSquared(rope, x, y, x + width, y + height));
        }
        if (minimum === 0) break;
    }
    return minimum;
}

function minimumClearance(value) {
    return Number.isFinite(value) ? Math.sqrt(value) : null;
}

function localQuality(record) {
    if (!record.reached) return null;
    if (!record.completed_expected) return 0;
    const { count, contact_ms: contactMs } = record.collisions;
    return 100 * Math.exp(-PASSAGE_RULES.contactPenalty * count -
        PASSAGE_RULES.contactSecondPenalty * contactMs / 1000 -
        PASSAGE_RULES.interruptedApproachPenalty * (record.abandoned + record.unfinished));
}

function passageExtent(obstacle, colliders) {
    let left = obstacle.x;
    let right = obstacle.x + obstacle.width;
    for (const part of colliders) {
        if (part.role === 'support') continue; // The overhead boom spans several passages.
        left = Math.min(left, part.x);
        right = Math.max(right, part.x + part.width);
    }
    return { x: left, width: right - left };
}

/** Bounded diagnostics for route obstacles and their associated collision surfaces. */
export class ObstaclePassages {
    constructor(obstacles = OBSTACLES, routeObstacles = obstacles.filter((o) => o.role === 'route_obstacle')) {
        this.entries = routeObstacles.map((obstacle) => {
            const colliders = obstacles.filter((part) => (part.passageGroup ?? part.id) === obstacle.id);
            return { obstacle, extent: passageExtent(obstacle, colliders), colliders,
                group: new Set(colliders.map((part) => part.id)), side: null,
                clearanceSquared: Infinity, active: null, record: {
                    obstacle_id: obstacle.id, expected_route: obstacle.expectedRoute ?? 'above', reached: false,
                    completed_expected: false, wrong_route_count: 0, reverse_count: 0, bypassed: false,
                    approaches: 0, retries: 0, completed: 0, abandoned: 0, unfinished: 0,
                    time_ms: 0, path_length: 0, routes: { above: 0, below: 0, mixed: 0 },
                    collisions: emptyPassageContacts(), last_passage: null,
                } };
        });
        this.finished = false;
        this.previous = null;
        this.transitions = [];
    }

    begin(now, flight, bodies, rope = null) {
        this.previous = { now, x: flight.x, y: flight.y };
        const bounds = span(bodies, rope);
        for (const entry of this.entries) entry.side = sideOf(bounds, entry.extent);
    }

    /** Update at each observed physics step, closing the contact window at the first B arrival. */
    observe(now, flight, bodies, collisions, rope = null, arrived = false) {
        this.transitions = [];
        if (this.finished || !this.previous || now < this.previous.now) return;
        const dt = now - this.previous.now;
        const dx = flight.x - this.previous.x;
        const length = Math.hypot(dx, flight.y - this.previous.y);
        const bounds = span(bodies, rope);
        for (const entry of this.entries) {
            const { obstacle, extent, record } = entry;
            const side = sideOf(bounds, extent);
            if (!entry.side) {
                entry.side = side; // Leaving an initial overlap does not create a crossing.
                continue;
            }
            const fromLeft = entry.side === 'left';
            const gap = fromLeft ? extent.x - bounds.right : bounds.left - extent.x - extent.width;
            const progress = fromLeft ? dx : -dx;
            const groupContact = !arrived && collisions.contacts.some((id) => entry.group.has(id));
            if (!entry.active) {
                const towardContact = groupContact && progress >= -epsilon &&
                    (!record.completed || (fromLeft ? collisions.command.x > 0 : collisions.command.x < 0));
                if (gap <= PASSAGE_RULES.approachDistance && (side === null || side === entry.side) &&
                    (progress > epsilon || towardContact)) {
                    if (record.last_passage?.status === 'abandoned' && record.last_passage.entry_side === entry.side) record.retries++;
                    record.reached = true;
                    record.approaches++;
                    entry.active = { started_at_ms: now, entry_side: entry.side, time_ms: 0, path_length: 0,
                        above: true, below: true, observedOverlap: false, clearanceSquared: Infinity,
                        contacts: new PassageContacts(entry.group, now) };
                    this.transitions.push({ state: 'started', obstacle_id: obstacle.id, at_ms: now, entry_side: entry.side });
                } else if (side) entry.side = side;
            }
            const active = entry.active;
            if (!active) continue;
            if (active.started_at_ms !== now) {
                active.time_ms += dt;
                active.path_length += length;
            }
            active.contacts.observe(now, collisions, groupContact);
            if (groupContact) active.clearanceSquared = 0;
            else if (active.clearanceSquared > 0) {
                active.clearanceSquared = clearanceSquared(entry.colliders, bodies, rope, active.clearanceSquared);
            }
            observeTraversal(active, bodies, rope, obstacle);
            if (side && side !== active.entry_side) {
                this.close(entry, now, 'completed');
                entry.side = side;
            } else if (progress < -epsilon && side === entry.side && gap >= PASSAGE_RULES.retreatDistance) {
                this.close(entry, now, 'abandoned');
            }
        }
        this.previous = { now, x: flight.x, y: flight.y };
    }

    close(entry, now, status) {
        const { active, record } = entry;
        const direction = active.entry_side === 'left' ? 'left_to_right' : 'right_to_left';
        let route = null;
        if (status === 'completed') {
            route = active.observedOverlap && active.above ? 'above' : active.observedOverlap && active.below ? 'below' : 'mixed';
            record.routes[route]++;
            if (direction === 'right_to_left') record.reverse_count++;
            if (route !== record.expected_route) record.wrong_route_count++;
            if (direction === 'left_to_right' && route === record.expected_route) record.completed_expected = true;
        }
        const passage = { obstacle_id: entry.obstacle.id, status, entry_side: active.entry_side,
            direction, route, started_at_ms: active.started_at_ms, ended_at_ms: now,
            time_ms: active.time_ms, path_length: active.path_length, minimum_clearance: minimumClearance(active.clearanceSquared),
            collisions: active.contacts.snapshot() };
        mergePassageContacts(record.collisions, passage.collisions);
        record[status]++;
        record.time_ms += active.time_ms;
        record.path_length += active.path_length;
        entry.clearanceSquared = Math.min(entry.clearanceSquared, active.clearanceSquared);
        record.last_passage = passage;
        entry.active = null;
        this.transitions.push({ state: status, obstacle_id: entry.obstacle.id, at_ms: now, passage: structuredClone(passage) });
    }

    /** Close at the last observed physics time, without charging any missing-input interval. */
    finish(arrived = false) {
        this.transitions = [];
        if (this.finished) return;
        this.finished = true;
        for (const entry of this.entries) {
            if (entry.active) this.close(entry, this.previous.now, 'unfinished');
            entry.record.bypassed = arrived === true && !entry.record.completed_expected;
        }
    }

    snapshot(score = true) {
        return this.entries.map((entry) => {
            const record = structuredClone(entry.record);
            const { active } = entry;
            if (active) mergePassageContacts(record.collisions, active.contacts.snapshot());
            const minimum = Math.min(entry.clearanceSquared, active?.clearanceSquared ?? Infinity);
            return { ...record, minimum_clearance: minimumClearance(minimum), Q: score ? localQuality(record) : null,
                active: active ? { entry_side: active.entry_side, time_ms: active.time_ms, path_length: active.path_length } : null };
        });
    }
}

/** Summarize versioned records from a completed valid series. Missing evidence remains unavailable. */
export function summarizeSeriesPassages(attempts, seriesLength, obstacles = null) {
    if (!attempts.length || attempts.length !== seriesLength) return null;
    const passages = attempts.map((attempt) => attempt.obstacle_passages);
    if (!passages.every((list) => Array.isArray(list) && list.length && list.length === passages[0].length)) return null;
    if (passages.some((list) => list.some((record) => typeof record?.obstacle_id !== 'string'))) return null;
    const byId = passages.map((list) => new Map(list.map((record) => [record.obstacle_id, record])));
    if (byId.some((map) => map.size !== passages[0].length)) return null;
    const expected = Array.isArray(obstacles) ? obstacles.filter((part) => part.role === 'route_obstacle') : null;
    if (expected && (expected.length !== byId[0].size ||
        expected.some((part) => byId[0].get(part.id)?.expected_route !== (part.expectedRoute ?? 'above')))) return null;
    const overview = [];
    for (const { obstacle_id, expected_route } of passages[0]) {
        const records = byId.map((map) => map.get(obstacle_id));
        if (!['above', 'below'].includes(expected_route) || !records.every((record) => record?.expected_route === expected_route &&
            typeof record?.reached === 'boolean' && typeof record.completed_expected === 'boolean' &&
            (record.reached ? Number.isFinite(record.Q) && record.Q >= 0 && record.Q <= 100 :
                record.Q === null && !record.completed_expected) &&
            Number.isFinite(record.collisions?.count) && Number.isFinite(record.collisions.contact_ms) &&
            Array.isArray(record.collisions.details) && record.collisions.details.every((detail) => detail?.command_ms) &&
            (record.collisions.faces === undefined || Array.isArray(record.collisions.faces) && record.collisions.faces.every((face) =>
                typeof face?.obstacle_id === 'string' && ['top', 'bottom', 'left', 'right'].includes(face.side) &&
                Number.isInteger(face.count) && face.count > 0 && Number.isFinite(face.contact_ms) && face.contact_ms >= 0)))) return null;
        const reached = records.filter((record) => record.reached);
        const completedCount = reached.filter((record) => record.completed_expected).length;
        const errorCount = reached.filter((record) => !record.completed_expected ||
            record.abandoned || record.unfinished || record.collisions.count).length;
        const Q = reached.length ? reached.reduce((sum, record) => sum + record.Q, 0) / reached.length : null;
        const sufficient = reached.length >= PASSAGE_RULES.minimumEvidence;
        const collisions = emptyPassageContacts();
        for (const record of reached) mergePassageContacts(collisions, record.collisions, true);
        overview.push({ obstacle_id, expected_route, reached_count: reached.length, completed_count: completedCount,
            error_attempt_count: errorCount, Q, sufficient_evidence: sufficient,
            mastered: completedCount === seriesLength && Q >= PASSAGE_RULES.masteryThreshold,
            repeated_problem: sufficient && errorCount >= PASSAGE_RULES.minimumEvidence, collisions });
    }
    return { version: PASSAGE_RULES.version, passages: overview };
}
