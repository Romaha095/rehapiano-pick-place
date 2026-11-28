/** Shared scene rectangles: rendering, attached-body collisions and visual landing surfaces. */
export const BUILDINGS = Object.freeze([
    Object.freeze({ id: 'building-a', role: 'pickup', x: -170, y: 508, width: 250, height: 154 }),
    Object.freeze({ id: 'building-middle', role: 'route_obstacle', x: 515, y: 340, width: 250, height: 322 }),
    Object.freeze({ id: 'building-b', role: 'delivery', x: 1230, y: 508, width: 250, height: 154 }),
]);
export const GROUND = Object.freeze({ id: 'ground', role: 'boundary', x: -560, y: 662, width: 2400, height: 238 });
export const CRANE_PARTS = Object.freeze([
    Object.freeze({ id: 'crane-mast', role: 'support', x: 1730, y: -140, width: 40, height: 802 }),
    Object.freeze({ id: 'crane-boom', role: 'support', x: 870, y: -60, width: 920, height: 30 }),
    Object.freeze({ id: 'crane-beam', role: 'route_obstacle', x: 980, y: 140, width: 180, height: 40 }),
]);
/** The visible structures retain their original IDs; additional rectangles belong to their support. */
export const SCENE_OBSTACLES = Object.freeze([...BUILDINGS, GROUND, ...CRANE_PARTS]);
const decorativePart = (id, x, y, width, height) => Object.freeze({ id, role: 'decoration', x, y, width, height });
export const DECOR_COLLIDERS = Object.freeze([
    decorativePart('building-a', -158, 470, 54, 38),
    decorativePart('building-middle', 530, 312, 145, 28),
    decorativePart('building-middle', 681, 283, 84, 57),
    decorativePart('building-middle', 620, 287, 57, 53),
    decorativePart('building-middle', 505, 331, 33, 331),
    decorativePart('building-b', 1421, 470, 54, 38),
    decorativePart('crane-beam', 980, 170, 180, 54),
    decorativePart('ground', 250, 416, 160, 246),
    decorativePart('ground', 250, 416 - 30, 160, 30),
    decorativePart('ground', 255, 376, 32, 48),
    decorativePart('ground', 374, 376, 32, 48),
    decorativePart('ground', -490, 577, 144, 85),
    decorativePart('ground', 300, 577, 144, 85),
    decorativePart('ground', 780, 577, 144, 85),
    decorativePart('ground', -300, 634, 50, 28),
    decorativePart('ground', 800, 595, 70, 66),
    decorativePart('ground', 865, 625, 105, 38),
    decorativePart('ground', 325, 625, 68, 37),
    decorativePart('ground', 930, 625, 68, 37),
    decorativePart('ground', 900, 628, 29, 34),
    decorativePart('ground', 1154, 628, 29, 34),
    decorativePart('ground', 1505, 634, 50, 28),
]);
export const OBSTACLES = Object.freeze([...SCENE_OBSTACLES, ...DECOR_COLLIDERS]);

export const COLLISION_RULES = Object.freeze({
    stepMs: 1000 / 120,
    // Visible rotor tips, tail and skids; exclude transparent SVG margins and extra padding.
    hull: Object.freeze({ left: -136, right: 18, top: 278.5, bottom: 345 }),
    cargoHalfSize: 31.2,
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

/** Move the rigidly translated hull/cargo as one system, retaining unblocked tangential displacement. */
export function slideBodies(bodies, dx, dy, buildings = OBSTACLES, contacts = null, details = null) {
    let x = 0;
    let y = 0;
    // At most two independent normals are needed in this 2D rectangular scene.
    for (let pass = 0; pass < 3 && (Math.abs(dx) > epsilon || Math.abs(dy) > epsilon); pass++) {
        let first = 1;
        let blockX = false;
        let blockY = false;
        let hitBuildings = [];
        let hitDetails = [];
        for (const [index, box] of bodies.entries()) for (const building of buildings) {
            const moved = { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
            const hit = sweep(moved, building, dx, dy);
            if (!hit || hit.time > first + epsilon) continue;
            if (hit.time < first - epsilon) {
                first = hit.time;
                blockX = false;
                blockY = false;
                hitBuildings = [];
                hitDetails = [];
            }
            blockX ||= hit.x;
            blockY ||= hit.y;
            hitBuildings.push(building.id);
            const body = index === 0 ? 'helicopter' : 'cargo';
            if (hit.x) hitDetails.push({ obstacle_id: building.id, body, side: dx > 0 ? 'left' : 'right' });
            if (hit.y) hitDetails.push({ obstacle_id: building.id, body, side: dy > 0 ? 'top' : 'bottom' });
        }
        if (contacts) for (const id of hitBuildings) contacts.add(id);
        if (details) details.push(...hitDetails);
        x += dx * first;
        y += dy * first;
        dx = blockX ? 0 : dx * (1 - first);
        dy = blockY ? 0 : dy * (1 - first);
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

/** Contact includes rest/sliding, but ends as soon as the bodies separate. Rope is not a collider. */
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
export function contactDetails(bodies, obstacles = OBSTACLES) {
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
        return buildings.some((building) => overlaps(envelope, building));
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
    }

    observe(now, contacts, details = [], command = { x: 0, y: 0 }) {
        const dt = Math.max(0, now - this.lastTime);
        for (const id of this.contacts) this.obstacleRecords.get(id).contact_ms += dt;
        for (const id of new Set(contacts)) {
            if (!this.obstacleRecords.has(id)) this.obstacleRecords.set(id, { obstacle_id: id, count: 0, contact_ms: 0 });
            if (!this.contacts.includes(id)) this.obstacleRecords.get(id).count++;
        }
        for (const record of this.activeDetails.values()) {
            record.contact_ms += dt;
            const c = this.command;
            if (c.x < 0) record.command_ms.left += dt;
            if (c.x > 0) record.command_ms.right += dt;
            if (c.y < 0) record.command_ms.up += dt;
            if (c.y > 0) record.command_ms.down += dt;
            if (c.x === 0 && c.y === 0) record.command_ms.neutral += dt;
            const normal = record.side === 'left' ? c.x : record.side === 'right' ? -c.x :
                record.side === 'top' ? c.y : -c.y;
            record.command_ms[normal > 0 ? 'into' : normal < 0 ? 'away' : 'along'] += dt;
        }
        const next = new Map();
        this.transitions = [];
        for (const detail of details) {
            const key = `${detail.obstacle_id}:${detail.body}:${detail.side}`;
            if (next.has(key)) continue;
            let record = this.detailRecords.get(key);
            if (!record) {
                record = { ...detail, count: 0, contact_ms: 0, first_contact_at_ms: now, last_contact_at_ms: now,
                    command_ms: { left: 0, right: 0, up: 0, down: 0, neutral: 0, into: 0, away: 0, along: 0 } };
                this.detailRecords.set(key, record);
            }
            if (!this.activeDetails.has(key)) {
                record.count++;
                this.transitions.push({ ...detail, state: 'contact_start', contact_at_ms: now, command: { ...command } });
            }
            record.last_contact_at_ms = now;
            next.set(key, record);
        }
        for (const [key, record] of this.activeDetails) if (!next.has(key)) {
            record.last_contact_at_ms = now;
            this.transitions.push({ obstacle_id: record.obstacle_id, body: record.body, side: record.side,
                state: 'contact_end', contact_at_ms: now, count: record.count, contact_ms: record.contact_ms,
                command: { ...command } });
        }
        this.activeDetails = next;
        this.command = { ...command };
        const wasActive = this.contacts.length > 0;
        if (wasActive) this.contactMs += Math.max(0, now - this.lastTime);
        this.lastTime = now;
        if (contacts.length && !wasActive) this.count++;
        this.contacts = contacts;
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
