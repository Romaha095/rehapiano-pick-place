import { OBSTACLES } from './building-collisions.js';

/** Game-space observation settings, not clinical movement thresholds. */
export const PASSAGE_RULES = Object.freeze({ approachDistance: 120, retreatDistance: 24, version: 2 });
const epsilon = 1e-6;

function envelope(bodies) {
    return { left: Math.min(...bodies.map((b) => b.left)), right: Math.max(...bodies.map((b) => b.right)) };
}

function collisionTotals(collisions, id) {
    return { ...(collisions.obstacleRecords.get(id) || { count: 0, contact_ms: 0 }),
        details: collisions.detailsSnapshot().filter((d) => d.obstacle_id === id) };
}

function contactDelta(active, totals) {
    return { count: totals.count - active.baseline.count, contact_ms: totals.contact_ms - active.baseline.contact_ms,
        details: totals.details.map((detail) => {
            const base = active.baseline.details.find((d) => d.body === detail.body && d.side === detail.side);
            return { body: detail.body, side: detail.side, count: detail.count - (base?.count || 0),
                contact_ms: detail.contact_ms - (base?.contact_ms || 0) };
        }).filter((d) => d.count > 0 || d.contact_ms > 0) };
}

function mergeContacts(target, source) {
    target.count += source.count;
    target.contact_ms += source.contact_ms;
    for (const contact of source.details) {
        let summary = target.details.find((d) => d.body === contact.body && d.side === contact.side);
        if (!summary) { summary = { body: contact.body, side: contact.side, count: 0, contact_ms: 0 }; target.details.push(summary); }
        summary.count += contact.count;
        summary.contact_ms += contact.contact_ms;
    }
}

/** Bounded per-obstacle passage aggregates. Only carried, physics-observed motion is measured. */
export class ObstaclePassages {
    constructor(obstacles = OBSTACLES) {
        this.entries = obstacles.filter((o) => o.role === 'route_obstacle').map((obstacle) => ({ obstacle, side: null,
            active: null, record: { obstacle_id: obstacle.id, approaches: 0, retries: 0, completed: 0, abandoned: 0,
                unfinished: 0, time_ms: 0, path_length: 0, routes: { above: 0, below: 0, mixed: 0 }, collisions: { count: 0, contact_ms: 0, details: [] }, last_passage: null } }));
        this.finished = false;
        this.previous = null;
        this.transitions = [];
    }

    begin(now, flight, bodies) {
        this.previous = { now, x: flight.x, y: flight.y };
        const bounds = envelope(bodies);
        for (const entry of this.entries) entry.side = bounds.right <= entry.obstacle.x ? 'left' :
            bounds.left >= entry.obstacle.x + entry.obstacle.width ? 'right' : null;
    }

    observe(now, flight, bodies, collisions) {
        this.transitions = [];
        if (this.finished || !this.previous || now < this.previous.now) return;
        this.collisions = collisions;
        const dt = now - this.previous.now;
        const dx = flight.x - this.previous.x;
        const length = Math.hypot(dx, flight.y - this.previous.y);
        const bounds = envelope(bodies);
        for (const entry of this.entries) {
            const o = entry.obstacle;
            const side = bounds.right <= o.x ? 'left' : bounds.left >= o.x + o.width ? 'right' : null;
            if (!entry.side) { entry.side = side; continue; } // Pickup inside A is a departure, not a completed bypass.
            if (!entry.active) {
                const gap = entry.side === 'left' ? o.x - bounds.right : bounds.left - o.x - o.width;
                const approaching = entry.side === 'left' ? dx > epsilon : dx < -epsilon;
                if (gap <= PASSAGE_RULES.approachDistance && (side === null || side === entry.side) && approaching) {
                    if (entry.record.last_passage?.status === 'abandoned' && entry.record.last_passage.entry_side === entry.side) entry.record.retries++;
                    entry.record.approaches++;
                    entry.active = { started_at_ms: now, entry_side: entry.side, time_ms: 0, path_length: 0,
                        above: true, below: true, baseline: collisionTotals(collisions, o.id) };
                    this.transitions.push({ state: 'started', obstacle_id: o.id, at_ms: now, entry_side: entry.side });
                } else if (side) entry.side = side;
            }
            const active = entry.active;
            if (!active) continue;
            if (active.started_at_ms !== now) { active.time_ms += dt; active.path_length += length; }
            for (const box of bodies) if (box.right > o.x + epsilon && box.left < o.x + o.width - epsilon) {
                active.above &&= box.bottom <= o.y + epsilon;
                active.below &&= box.top >= o.y + o.height - epsilon;
            }
            const opposite = side && side !== active.entry_side;
            const retreated = side === active.entry_side && (side === 'left'
                ? o.x - bounds.right : bounds.left - o.x - o.width) >= PASSAGE_RULES.retreatDistance;
            // Retreat only after some actual backward movement, not while approaching from the near region.
            const movingBack = active.entry_side === 'left' ? dx < -epsilon : dx > epsilon;
            if (opposite || (retreated && movingBack)) {
                this.close(entry, now, opposite ? 'completed' : 'abandoned', collisions);
                entry.side = side;
            }
        }
        this.previous = { now, x: flight.x, y: flight.y };
    }

    close(entry, now, status, collisions) {
        const a = entry.active;
        const totals = collisionTotals(collisions, entry.obstacle.id);
        const passage = { obstacle_id: entry.obstacle.id, status, entry_side: a.entry_side,
            direction: a.entry_side === 'left' ? 'left_to_right' : 'right_to_left',
            route: status === 'completed' ? (a.above ? 'above' : a.below ? 'below' : 'mixed') : null,
            started_at_ms: a.started_at_ms, ended_at_ms: now, time_ms: a.time_ms, path_length: a.path_length,
            collisions: contactDelta(a, totals) };
        mergeContacts(entry.record.collisions, passage.collisions);
        entry.record[status]++;
        entry.record.time_ms += a.time_ms;
        entry.record.path_length += a.path_length;
        if (passage.route) entry.record.routes[passage.route]++;
        entry.record.last_passage = passage;
        entry.active = null;
        this.transitions.push({ state: status, obstacle_id: entry.obstacle.id, at_ms: now, passage: structuredClone(passage) });
    }

    /** End at the last observed physics time; never charge a missing-input interval. */
    finish(collisions) {
        this.transitions = [];
        if (this.finished) return;
        this.finished = true;
        for (const entry of this.entries) if (entry.active) this.close(entry, this.previous.now, 'unfinished', collisions);
    }

    snapshot() {
        return this.entries.filter((e) => e.record.approaches).map((e) => {
            const record = structuredClone(e.record);
            if (e.active) mergeContacts(record.collisions, contactDelta(e.active, collisionTotals(this.collisions, e.obstacle.id)));
            return { ...record, active: e.active ? { entry_side: e.active.entry_side,
                time_ms: e.active.time_ms, path_length: e.active.path_length } : null };
        });
    }
}
