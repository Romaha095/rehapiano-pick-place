import { CONTACT_EPISODE_GAP_MS, ContactEpisodes } from './contact-episodes.js';
import { OBSTACLES, COLLISION_RULES, cargoBox, hullBox, overlaps, slideBodies } from './building-collisions.js';
import { CARGO_PHYSICS_RULES } from './cargo-physics.js';
import { ropeOverlaps, ropeSegment } from './rope-collisions.js';

export const ROUTE_RULES = Object.freeze({ version: 2, contactPenalty: 0.10, contactSecondPenalty: 0.05, contactEpisodeGapMs: CONTACT_EPISODE_GAP_MS,
    efficiencyAllowance: 1.20, collisionWeight: 0.80, efficiencyWeight: 0.20, plannerMargin: 4,
    fitWeights: Object.freeze({ G: 0.80 / 3, W: 0.80 / 3, R: 0.80 / 3, S: 0.20 }) });
const epsilon = 1e-6;
const cache = new Map();
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const cargoCenterOffset = 453 + COLLISION_RULES.cargoHalfSize;
const cargoBottomOffset = cargoCenterOffset + COLLISION_RULES.cargoHalfSize;

/** Conservative whole carried-system envelope (including the full permitted pendulum swing). */
export function referenceGeometry(obstacles = OBSTACLES, margin = ROUTE_RULES.plannerMargin) {
    const h = COLLISION_RULES.hull;
    const swingExtent = CARGO_PHYSICS_RULES.ropeLength * Math.sin(CARGO_PHYSICS_RULES.maximumAngle);
    const left = Math.min(h.left, -47 - swingExtent - COLLISION_RULES.cargoHalfSize);
    const right = Math.max(h.right, -47 + swingExtent + COLLISION_RULES.cargoHalfSize);
    return obstacles.map((o) => ({ left: o.x - right - margin,
        right: o.x + o.width - left + margin, top: o.y - cargoBottomOffset - margin,
        bottom: o.y + o.height - h.top + margin }));
}

function pointFree(p, rectangles, bounds) {
    return p.x >= bounds.minX - epsilon && p.x <= bounds.maxX + epsilon &&
        p.y >= bounds.minY - epsilon && p.y <= bounds.maxY + epsilon &&
        !rectangles.some((r) => p.x > r.left + epsilon && p.x < r.right - epsilon && p.y > r.top + epsilon && p.y < r.bottom - epsilon);
}

/** Segment test against inflated obstacles; edges already include the explicit safety margin. */
export function referenceSegmentFree(a, b, rectangles, bounds) {
    if (!pointFree(a, rectangles, bounds) || !pointFree(b, rectangles, bounds)) return false;
    return !rectangles.some((r) => {
        let enter = 0;
        let exit = 1;
        for (const [axis, low, high] of [['x', r.left, r.right], ['y', r.top, r.bottom]]) {
            const d = b[axis] - a[axis];
            if (Math.abs(d) < epsilon) {
                if (a[axis] <= low + epsilon || a[axis] >= high - epsilon) return false;
            } else {
                const first = (low + epsilon - a[axis]) / d;
                const last = (high - epsilon - a[axis]) / d;
                enter = Math.max(enter, Math.min(first, last));
                exit = Math.min(exit, Math.max(first, last));
            }
        }
        return enter < exit - epsilon;
    });
}

/** Build a reverse visibility graph at attempt boundaries; never run graph search in onSample. */
export function prepareReference(zone, flightBounds, obstacles = OBSTACLES) {
    const bounds = { ...flightBounds, maxY: Math.min(flightBounds.maxY, 900 - cargoBottomOffset) };
    const key = JSON.stringify([zone, bounds, obstacles, ROUTE_RULES]);
    if (cache.has(key)) return cache.get(key);
    const rectangles = referenceGeometry(obstacles);
    const physicalRectangles = referenceGeometry(obstacles, 0);
    const goal = { left: zone.x + 47, right: zone.x + zone.width + 47,
        top: zone.y - cargoCenterOffset, bottom: zone.y + zone.height - cargoCenterOffset };
    const project = (p) => ({ x: clamp(p.x, goal.left, goal.right), y: clamp(p.y, goal.top, goal.bottom) });
    const corners = (r) => [{ x: r.left, y: r.top }, { x: r.right, y: r.top }, { x: r.left, y: r.bottom }, { x: r.right, y: r.bottom }];
    const base = [...rectangles.flatMap(corners), ...corners({ left: bounds.minX, right: bounds.maxX, top: bounds.minY, bottom: bounds.maxY })];
    const nodes = [];
    const add = (p) => {
        if (pointFree(p, rectangles, bounds) && !nodes.some((q) => distance(q, p) < epsilon)) nodes.push(p);
    };
    [...base, ...corners(goal), ...base.map(project)].forEach(add);
    const inGoal = (p) => p.x >= goal.left - epsilon && p.x <= goal.right + epsilon && p.y >= goal.top - epsilon && p.y <= goal.bottom + epsilon;
    const costs = nodes.map((p) => inGoal(p) ? 0 : Infinity);
    const next = nodes.map(() => -1);
    const visited = new Set();
    for (let iteration = 0; iteration < nodes.length; iteration++) {
        let best = -1;
        for (let i = 0; i < nodes.length; i++) if (!visited.has(i) && Number.isFinite(costs[i]) && (best < 0 || costs[i] < costs[best])) best = i;
        if (best < 0) break;
        visited.add(best);
        for (let i = 0; i < nodes.length; i++) if (!visited.has(i) && referenceSegmentFree(nodes[best], nodes[i], rectangles, bounds)) {
            const cost = costs[best] + distance(nodes[best], nodes[i]);
            if (cost < costs[i]) { costs[i] = cost; next[i] = best; }
        }
    }
    const field = { from(start) {
        start = { x: start.x, y: start.y };
        // A valid pickup may touch the roof: relax only the tiny departure segment,
        // then rejoin the same padded graph. Never allow a segment through a solid.
        if (!pointFree(start, rectangles, bounds)) {
            if (!pointFree(start, physicalRectangles, bounds)) {
                // The whole-system envelope can overlap a rooftop fitting even when both
                // bodies are clear. Find a short, physically swept departure into it.
                const boxes = [hullBox(start.x, start.y), cargoBox(start.x - 47, start.y + cargoCenterOffset)];
                const rope = ropeSegment(start.x - 47, start.y + 337, CARGO_PHYSICS_RULES.ropeLength);
                if (obstacles.some((obstacle) => boxes.some((box) => overlaps(box, obstacle)) || ropeOverlaps(rope, obstacle))) return null;
                const containing = rectangles.filter((r) => start.x > r.left + epsilon && start.x < r.right - epsilon &&
                    start.y > r.top + epsilon && start.y < r.bottom - epsilon);
                const xs = [start.x, ...containing.flatMap((r) => [r.left, r.right])];
                const ys = [start.y, ...containing.flatMap((r) => [r.top, r.bottom])];
                let best = null;
                for (const x of xs) for (const y of ys) {
                    const exit = { x, y };
                    if (!pointFree(exit, rectangles, bounds)) continue;
                    const dx = x - start.x;
                    const dy = y - start.y;
                    const horizontal = slideBodies(boxes, dx, 0, obstacles, null, null, rope);
                    if (Math.abs(horizontal.x - dx) > epsilon) continue;
                    const moved = boxes.map((box) => ({ left: box.left + dx, right: box.right + dx, top: box.top, bottom: box.bottom }));
                    const movedRope = ropeSegment(rope.x + dx, rope.y, CARGO_PHYSICS_RULES.ropeLength);
                    const vertical = slideBodies(moved, 0, dy, obstacles, null, null, movedRope);
                    if (Math.abs(vertical.y - dy) > epsilon) continue;
                    const tail = field.from(exit);
                    if (!tail) continue;
                    const length = Math.abs(dx) + Math.abs(dy) + tail.length;
                    if (!best || length < best.length) best = { ...tail, length,
                        path: [{ ...start }, { x, y: start.y }, ...tail.path], departure_clearance_relaxed: true,
                        departure_segments: 2 };
                }
                return best;
            }
            const xs = [start.x], ys = [start.y];
            for (const r of rectangles) {
                if (Math.abs(r.left - start.x) <= ROUTE_RULES.plannerMargin + epsilon) xs.push(r.left);
                if (Math.abs(r.right - start.x) <= ROUTE_RULES.plannerMargin + epsilon) xs.push(r.right);
                if (Math.abs(r.top - start.y) <= ROUTE_RULES.plannerMargin + epsilon) ys.push(r.top);
                if (Math.abs(r.bottom - start.y) <= ROUTE_RULES.plannerMargin + epsilon) ys.push(r.bottom);
            }
            let best = null;
            for (const x of xs) for (const y of ys) {
                const exit = { x, y };
                if (!pointFree(exit, rectangles, bounds) || !referenceSegmentFree(start, exit, physicalRectangles, bounds)) continue;
                const tail = field.from(exit);
                if (!tail) continue;
                const length = distance(start, exit) + tail.length;
                if (!best || length < best.length) best = { ...tail, length, path: [{ ...start }, ...tail.path], departure_clearance_relaxed: true };
            }
            return best;
        }
        let length = Infinity;
        let path = null;
        const direct = project(start);
        if (referenceSegmentFree(start, direct, rectangles, bounds)) { length = distance(start, direct); path = [{ ...start }, direct]; }
        for (let i = 0; i < nodes.length; i++) {
            const candidate = distance(start, nodes[i]) + costs[i];
            if (candidate >= length || !referenceSegmentFree(start, nodes[i], rectangles, bounds)) continue;
            length = candidate;
            path = [{ ...start }];
            for (let j = i, limit = 0; j >= 0 && limit <= nodes.length; j = next[j], limit++) path.push({ ...nodes[j] });
        }
        return path ? { length, path, model: 'whole-system-envelope-visibility-v2.1', margin: ROUTE_RULES.plannerMargin } : null;
    } };
    if (cache.size >= 12) cache.delete(cache.keys().next().value);
    cache.set(key, field);
    return field;
}

/** Per-attempt route measurement: actual path until first B; penalized contacts until release/timeout. */
export class RouteQuality {
    constructor(field) {
        this.field = field;
        this.previous = null;
        this.reference = null;
        this.pathLength = 0;
        this.arrivedAt = null;
        this.count = 0;
        this.contactMs = 0;
        this.contactActive = false;
        this.episodes = new ContactEpisodes();
        this.startedAt = null;
    }

    begin(now, flight) {
        this.startedAt = now;
        this.previous = { now, x: flight.x, y: flight.y };
        this.reference = this.field.from(flight);
    }

    observe(now, flight, inside, details) {
        if (!this.previous || now < this.previous.now) return;
        if (this.contactActive) this.contactMs += now - this.previous.now;
        if (this.arrivedAt === null) {
            this.pathLength += distance(this.previous, flight);
            if (inside) this.arrivedAt = now;
        }
        const active = details.some((d) => !(inside && d.obstacle_id === 'building-b' && d.body === 'cargo' && d.side === 'top'));
        if (!active && this.contactActive) this.episodes.end('route', now);
        if (active && !this.contactActive && this.episodes.startsEpisode('route', now)) this.count++;
        this.contactActive = active;
        this.previous = { now, x: flight.x, y: flight.y };
    }

    scores() {
        const C = this.previous ? 100 * Math.exp(-ROUTE_RULES.contactPenalty * this.count - ROUTE_RULES.contactSecondPenalty * this.contactMs / 1000) : null;
        if (this.arrivedAt === null) return { C, E: 0, R: 0 };
        if (!this.reference || this.pathLength <= 0) return null;
        const E = 100 * Math.min(1, ROUTE_RULES.efficiencyAllowance * this.reference.length / this.pathLength);
        return { C, E, R: ROUTE_RULES.collisionWeight * C + ROUTE_RULES.efficiencyWeight * E };
    }

    snapshot() {
        return { version: ROUTE_RULES.version, picked_up: Boolean(this.previous), pickup_at_ms: this.startedAt,
            first_arrival_at_ms: this.arrivedAt,
            path_duration_ms: this.previous ? (this.arrivedAt ?? this.previous.now) - this.startedAt : null,
            path_length: this.pathLength, reference_length: this.reference?.length ?? null,
            reference_path: this.reference?.path ?? null, reference_model: this.reference?.model ?? null,
            departure_clearance_relaxed: Boolean(this.reference?.departure_clearance_relaxed),
            reference_status: !this.previous ? 'not_started' : this.reference ? 'ready' : 'unavailable',
            scored_contact_count: this.count, scored_contact_ms: this.contactMs };
    }
}
