import { ContactEpisodes } from './contact-episodes.js';
import { BASELINE_COURSE } from './course-geometry.js';
import { ropeContacts, ropeSectorBlocked, sweepRope } from './rope-collisions.js';

// Baseline exports keep standalone collision and planning callers compatible.
export const SCENE_OBSTACLES = BASELINE_COURSE.structures;
export const BUILDINGS = Object.freeze(SCENE_OBSTACLES.slice(0, 3));
export const GROUND = SCENE_OBSTACLES[3];
export const CRANE_PARTS = Object.freeze(SCENE_OBSTACLES.slice(4));
export const DECOR_COLLIDERS = BASELINE_COURSE.decorationColliders;
export const OBSTACLES = BASELINE_COURSE.obstacles;

export const COLLISION_RULES = Object.freeze({
    stepMs: 1000 / 120,
    // Visible drone body and rotor housings, excluding transparent SVG margins.
    hull: Object.freeze({ left: -133, right: 39, top: 277.6, bottom: 337 }),
    cargoHalfSize: 31.2,
    ropeCollision: true,
    pickupImmunityMs: 750,
});
const epsilon = 1e-7;

/** Strict overlap permits touching and sliding along a surface without penetration. */
export function overlaps(box, building) {
    return box.left < building.x + building.width - epsilon && box.right > building.x + epsilon &&
        box.top < building.y + building.height - epsilon && box.bottom > building.y + epsilon;
}

/** Swept AABB hit; zero movement along a touching surface must not block tangential motion. */
function sweep(box, building, dx, dy) {
    const axis = (low, high, obstacleLow, obstacleHigh, delta) => {
        if (Math.abs(delta) < epsilon) {
            return high <= obstacleLow + epsilon || low >= obstacleHigh - epsilon ? null : [-Infinity, Infinity];
        }
        const a = (obstacleLow - high) / delta;
        const b = (obstacleHigh - low) / delta;
        return [Math.min(a, b), Math.max(a, b)];
    };
    const x = axis(box.left, box.right, building.x, building.x + building.width, dx);
    const y = axis(box.top, box.bottom, building.y, building.y + building.height, dy);
    if (!x || !y) return null;
    const enter = Math.max(x[0], y[0]);
    const exit = Math.min(x[1], y[1]);
    if ((enter < 0 && overlaps(box, building)) || enter > 1 || exit <= Math.max(0, enter) + epsilon) return null;
    return { time: Math.max(0, enter), x: x[0] >= y[0] - epsilon, y: y[0] >= x[0] - epsilon };
}

/** Move the hull and any attached cargo and rope together, retaining unblocked tangential motion. */
export function slideBodies(bodies, dx, dy, buildings = OBSTACLES, contacts = null, details = null, rope = null) {
    let x = 0;
    let y = 0;
    // At most two independent normals are needed in this 2D rectangular scene.
    for (let pass = 0; pass < 3 && (Math.abs(dx) > epsilon || Math.abs(dy) > epsilon); pass++) {
        let first = 1;
        let blockX = false;
        let blockY = false;
        let hitBuildings = [];
        let hitDetails = [];
        let cornerNormals = [];
        const record = (hit, building, body) => {
            if (!hit || hit.time > first + epsilon) return;
            if (hit.time < first - epsilon) {
                blockX = false;
                blockY = false;
                hitBuildings = [];
                hitDetails = [];
                cornerNormals = [];
            }
            first = Math.min(first, hit.time);
            blockX ||= hit.x;
            blockY ||= hit.y;
            hitBuildings.push(building.id);
            if (hit.x) hitDetails.push({ obstacle_id: building.id, body, side: dx > 0 ? 'left' : 'right' });
            if (hit.y) hitDetails.push({ obstacle_id: building.id, body, side: dy > 0 ? 'top' : 'bottom' });
            if (hit.cornerNormal) {
                const normal = hit.cornerNormal;
                cornerNormals.push(normal);
                hitDetails.push({ obstacle_id: building.id, body, side: normal.x < 0 ? 'left' : 'right' },
                    { obstacle_id: building.id, body, side: normal.y < 0 ? 'top' : 'bottom' });
            }
        };
        for (const [index, box] of bodies.entries()) {
            const moved = { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
            for (const building of buildings) record(sweep(moved, building, dx, dy), building, index === 0 ? 'helicopter' : 'cargo');
        }
        if (rope) {
            const moved = { x: rope.x + x, y: rope.y + y, hookX: rope.hookX + x, hookY: rope.hookY + y };
            for (const building of buildings) record(sweepRope(moved, building, dx, dy), building, 'rope');
        }
        if (contacts) for (const id of hitBuildings) contacts.add(id);
        if (details) details.push(...hitDetails);
        x += dx * first;
        y += dy * first;
        dx = blockX ? 0 : dx * (1 - first);
        dy = blockY ? 0 : dy * (1 - first);
        for (const normal of cornerNormals) {
            const inward = dx * normal.x + dy * normal.y;
            if (inward >= -epsilon) continue;
            // Preserve the tangential part without exceeding either bounds-clamped axis request.
            const inwardX = Math.min(0, dx * normal.x);
            const inwardY = Math.min(0, dy * normal.y);
            const retained = 1 - inward / (inwardX + inwardY);
            if (inwardX < 0) dx *= retained;
            if (inwardY < 0) dy *= retained;
        }
    }
    return { x, y };
}

export function hullBox(x, y) {
    const hull = COLLISION_RULES.hull;
    return { left: x + hull.left, right: x + hull.right, top: y + hull.top, bottom: y + hull.bottom };
}

export function cargoBox(x, y) {
    const half = COLLISION_RULES.cargoHalfSize;
    return { left: x - half, right: x + half, top: y - half, bottom: y + half };
}

/** Rectangle contacts include rest/sliding and end when the bodies separate. */
export function touchingBuildings(bodies, buildings = OBSTACLES) {
    const contactEpsilon = 1e-4;
    return buildings.filter((building) => bodies.some((box) =>
        box.left <= building.x + building.width + contactEpsilon && box.right >= building.x - contactEpsilon &&
        box.top <= building.y + building.height + contactEpsilon && box.bottom >= building.y - contactEpsilon &&
        (Math.abs(box.right - building.x) <= contactEpsilon || Math.abs(box.left - building.x - building.width) <= contactEpsilon ||
            Math.abs(box.bottom - building.y) <= contactEpsilon || Math.abs(box.top - building.y - building.height) <= contactEpsilon)
    )).map((building) => building.id);
}

/** Attribute resting/swing contacts to the obstacle face and actual body, including corners. */
export function contactDetails(bodies, obstacles = OBSTACLES, rope = null) {
    const details = [];
    const tolerance = 1e-4;
    for (const [index, box] of bodies.entries()) for (const obstacle of obstacles) {
        if (box.right < obstacle.x - tolerance || box.left > obstacle.x + obstacle.width + tolerance ||
            box.bottom < obstacle.y - tolerance || box.top > obstacle.y + obstacle.height + tolerance) continue;
        const faces = { left: box.right - obstacle.x, right: box.left - obstacle.x - obstacle.width,
            top: box.bottom - obstacle.y, bottom: box.top - obstacle.y - obstacle.height };
        for (const [side, distance] of Object.entries(faces)) if (Math.abs(distance) <= tolerance) {
            details.push({ obstacle_id: obstacle.id, body: index === 0 ? 'helicopter' : 'cargo', side });
        }
    }
    if (rope) for (const obstacle of obstacles) for (const side of ropeContacts(rope, obstacle, tolerance)) {
        details.push({ obstacle_id: obstacle.id, body: 'rope', side });
    }
    return details;
}

/** Clamp a swinging cargo along its circular path, keeping the rope length exactly unchanged. */
export function constrainSwing(physics, previous, target, ropeLength, buildings = OBSTACLES) {
    const boxAt = (angle) => cargoBox(physics.anchorX + ropeLength * Math.sin(angle),
        physics.anchorY + ropeLength * Math.cos(angle) + COLLISION_RULES.cargoHalfSize);
    const segmentBlocked = (from, to) => {
        const a = boxAt(from);
        const b = boxAt(to);
        // Include the vertical extremum when the swing crosses zero.
        const bottom = from * to < 0 ? boxAt(0).bottom : Math.max(a.bottom, b.bottom);
        const envelope = { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right),
            top: Math.min(a.top, b.top), bottom };
        return buildings.some((building) => overlaps(envelope, building) ||
            ropeSectorBlocked(physics.anchorX, physics.anchorY, ropeLength, from, to, building));
    };
    const steps = Math.max(1, Math.ceil(Math.abs(target - previous) / 0.005));
    let angle = previous;
    for (let i = 1; i <= steps; i++) {
        const next = previous + (target - previous) * i / steps;
        if (segmentBlocked(angle, next)) {
            let low = angle;
            let high = next;
            for (let iteration = 0; iteration < 30; iteration++) {
                const middle = (low + high) / 2;
                if (segmentBlocked(angle, middle)) high = middle;
                else low = middle;
            }
            return low;
        }
        angle = next;
    }
    return target;
}

/** Time in requested directions and relative to an obstacle face. */
export function contactCommandTimes() {
    return { left: 0, right: 0, up: 0, down: 0, neutral: 0, into: 0, away: 0, along: 0 };
}

/** Extend a contact record with its held command for one observed interval. */
export function accumulateContactTime(record, command, duration) {
    record.contact_ms += duration;
    const { x, y } = command;
    if (x < 0) record.command_ms.left += duration;
    if (x > 0) record.command_ms.right += duration;
    if (y < 0) record.command_ms.up += duration;
    if (y > 0) record.command_ms.down += duration;
    if (x === 0 && y === 0) record.command_ms.neutral += duration;
    const normal = record.side === 'left' ? x : record.side === 'right' ? -x : record.side === 'top' ? y : -y;
    record.command_ms[normal > 0 ? 'into' : normal < 0 ? 'away' : 'along'] += duration;
}

/** Global contact episodes and union duration, sampled at bounded physics steps, never per render frame. */
export class CollisionTracker {
    constructor(now) {
        this.count = 0;
        this.contactMs = 0;
        this.lastTime = now;
        this.contacts = [];
        this.detailRecords = new Map();
        this.activeDetails = new Map();
        this.command = { x: 0, y: 0 };
        this.transitions = [];
        this.obstacleRecords = new Map();
        this.episodes = new ContactEpisodes();
    }

    observe(now, contacts, details = [], command = { x: 0, y: 0 }) {
        const dt = Math.max(0, now - this.lastTime);
        for (const id of this.contacts) this.obstacleRecords.get(id).contact_ms += dt;
        const nextIds = new Set(contacts);
        for (const id of this.contacts) if (!nextIds.has(id)) this.episodes.end(`obstacle:${id}`, now);
        for (const id of nextIds) {
            if (!this.obstacleRecords.has(id)) this.obstacleRecords.set(id, { obstacle_id: id, count: 0, contact_ms: 0 });
            if (!this.contacts.includes(id) && this.episodes.startsEpisode(`obstacle:${id}`, now)) this.obstacleRecords.get(id).count++;
        }
        for (const record of this.activeDetails.values()) {
            accumulateContactTime(record, this.command, dt);
        }
        const next = new Map();
        this.transitions = [];
        for (const detail of details) {
            const key = `${detail.obstacle_id}:${detail.body}:${detail.side}`;
            if (next.has(key)) continue;
            let record = this.detailRecords.get(key);
            if (!record) {
                record = { ...detail, count: 0, contact_ms: 0, first_contact_at_ms: now, last_contact_at_ms: now,
                    command_ms: contactCommandTimes() };
                this.detailRecords.set(key, record);
            }
            if (!this.activeDetails.has(key)) {
                if (this.episodes.startsEpisode(`detail:${key}`, now)) record.count++;
                this.transitions.push({ ...detail, state: 'contact_start', contact_at_ms: now, command: { ...command } });
            }
            record.last_contact_at_ms = now;
            next.set(key, record);
        }
        for (const [key, record] of this.activeDetails) if (!next.has(key)) {
            record.last_contact_at_ms = now;
            this.episodes.end(`detail:${key}`, now);
            this.transitions.push({ obstacle_id: record.obstacle_id, body: record.body, side: record.side,
                state: 'contact_end', contact_at_ms: now, count: record.count, contact_ms: record.contact_ms,
                command: { ...command } });
        }
        this.activeDetails = next;
        this.command = { ...command };
        const wasActive = this.contacts.length > 0;
        if (wasActive) this.contactMs += Math.max(0, now - this.lastTime);
        this.lastTime = now;
        if (wasActive && !nextIds.size) this.episodes.end('global', now);
        if (nextIds.size && !wasActive && this.episodes.startsEpisode('global', now)) this.count++;
        this.contacts = nextIds.size === contacts.length ? contacts : [...nextIds];
        return wasActive !== (contacts.length > 0);
    }

    /** Bounded aggregates: at most one record per obstacle/body/face, without raw sample history. */
    detailsSnapshot() {
        return structuredClone([...this.detailRecords.values()]);
    }

    obstacleSnapshot() {
        return structuredClone([...this.obstacleRecords.values()]);
    }

    snapshot() {
        return { count: this.count, contact_ms: this.contactMs };
    }
}
