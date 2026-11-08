/** Shared scene rectangles: rendering, attached-body collisions and visual landing surfaces. */
export const BUILDINGS = Object.freeze([
    Object.freeze({ id: 'building-a', x: -170, y: 508, width: 250, height: 154 }),
    Object.freeze({ id: 'building-middle', x: 515, y: 340, width: 250, height: 322 }),
    Object.freeze({ id: 'building-b', x: 1230, y: 508, width: 250, height: 154 }),
]);
export const GROUND = Object.freeze({ id: 'ground', x: -560, y: 662, width: 2400, height: 238 });
export const OBSTACLES = Object.freeze([...BUILDINGS, GROUND]);

export const COLLISION_RULES = Object.freeze({
    stepMs: 1000 / 120,
    hull: Object.freeze({ left: -152, right: 34, top: 256.5, bottom: 363.5 }),
    cargoHalfSize: 24,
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
export function slideBodies(bodies, dx, dy, buildings = OBSTACLES, contacts = null) {
    let x = 0;
    let y = 0;
    // At most two independent normals are needed in this 2D rectangular scene.
    for (let pass = 0; pass < 3 && (Math.abs(dx) > epsilon || Math.abs(dy) > epsilon); pass++) {
        let first = 1;
        let blockX = false;
        let blockY = false;
        let hitBuildings = [];
        for (const box of bodies) for (const building of buildings) {
            const moved = { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
            const hit = sweep(moved, building, dx, dy);
            if (!hit || hit.time > first + epsilon) continue;
            if (hit.time < first - epsilon) {
                first = hit.time;
                blockX = false;
                blockY = false;
                hitBuildings = [];
            }
            blockX ||= hit.x;
            blockY ||= hit.y;
            hitBuildings.push(building.id);
        }
        if (contacts) for (const id of hitBuildings) contacts.add(id);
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
    }

    observe(now, contacts) {
        const wasActive = this.contacts.length > 0;
        if (wasActive) this.contactMs += Math.max(0, now - this.lastTime);
        this.lastTime = now;
        if (contacts.length && !wasActive) this.count++;
        this.contacts = contacts;
        return wasActive !== (contacts.length > 0);
    }

    snapshot() {
        return { count: this.count, contact_ms: this.contactMs };
    }
}
