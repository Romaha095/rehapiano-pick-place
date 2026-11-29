const epsilon = 1e-7;
const noContacts = Object.freeze([]);

/** Straight rope from the aircraft attachment to the cargo hook. */
export function ropeSegment(x, y, length, angle = 0) {
    return { x, y, hookX: x + length * Math.sin(angle), hookY: y + length * Math.cos(angle) };
}

/** Clip the finite segment against a rectangle, including its boundary. */
function intersects(rope, left, top, right, bottom) {
    if (Math.max(rope.x, rope.hookX) < left || Math.min(rope.x, rope.hookX) > right ||
        Math.max(rope.y, rope.hookY) < top || Math.min(rope.y, rope.hookY) > bottom) return false;
    let enter = 0;
    let exit = 1;
    for (const [start, end, min, max] of [[rope.x, rope.hookX, left, right], [rope.y, rope.hookY, top, bottom]]) {
        const delta = end - start;
        if (Math.abs(delta) < epsilon) continue; // The broad-phase check already covers a parallel segment.
        const a = (min - start) / delta;
        const b = (max - start) / delta;
        enter = Math.max(enter, Math.min(a, b));
        exit = Math.min(exit, Math.max(a, b));
    }
    return enter <= exit;
}

/** Boundary contact permits sliding; interior intersections block motion. */
export function ropeOverlaps(rope, obstacle) {
    return intersects(rope, obstacle.x + epsilon, obstacle.y + epsilon,
        obstacle.x + obstacle.width - epsilon, obstacle.y + obstacle.height - epsilon);
}

/** Squared distance from a finite rope segment to a solid rectangle. */
export function ropeDistanceSquared(rope, left, top, right, bottom) {
    if (intersects(rope, left, top, right, bottom)) return 0;
    const pointDistance = (x, y) => Math.max(left - x, 0, x - right) ** 2 + Math.max(top - y, 0, y - bottom) ** 2;
    let minimum = Math.min(pointDistance(rope.x, rope.y), pointDistance(rope.hookX, rope.hookY));
    const dx = rope.hookX - rope.x;
    const dy = rope.hookY - rope.y;
    const lengthSquared = dx * dx + dy * dy;
    if (!lengthSquared) return minimum;
    for (const x of [left, right]) for (const y of [top, bottom]) {
        const t = Math.max(0, Math.min(1, ((x - rope.x) * dx + (y - rope.y) * dy) / lengthSquared));
        minimum = Math.min(minimum, (x - rope.x - t * dx) ** 2 + (y - rope.y - t * dy) ** 2);
    }
    return minimum;
}

function axisTimes(low, high, obstacleLow, obstacleHigh, velocity) {
    if (Math.abs(velocity) < epsilon) {
        return high <= obstacleLow + epsilon || low >= obstacleHigh - epsilon ? null : [-Infinity, Infinity];
    }
    const a = (obstacleLow - high) / velocity;
    const b = (obstacleHigh - low) / velocity;
    return [Math.min(a, b), Math.max(a, b)];
}

/** Continuous segment/AABB sweep using the rectangle axes and the rope's normal. */
export function sweepRope(rope, obstacle, dx, dy) {
    const left = obstacle.x;
    const right = left + obstacle.width;
    const top = obstacle.y;
    const bottom = top + obstacle.height;
    const minX = Math.min(rope.x, rope.hookX);
    const maxX = Math.max(rope.x, rope.hookX);
    const minY = Math.min(rope.y, rope.hookY);
    const maxY = Math.max(rope.y, rope.hookY);
    if (maxX + Math.max(0, dx) < left || minX + Math.min(0, dx) > right ||
        maxY + Math.max(0, dy) < top || minY + Math.min(0, dy) > bottom) return null;
    const x = axisTimes(minX, maxX, left, right, dx);
    const y = axisTimes(minY, maxY, top, bottom, dy);
    if (!x || !y || Math.max(x[0], y[0]) > 1 || Math.min(x[1], y[1]) < 0) return null;

    const length = Math.hypot(rope.hookX - rope.x, rope.hookY - rope.y);
    const nx = (rope.hookY - rope.y) / length;
    const ny = (rope.x - rope.hookX) / length;
    const project = (x, y) => nx * (x - rope.x) + ny * (y - rope.y);
    const near = project(nx >= 0 ? left : right, ny >= 0 ? top : bottom);
    const far = project(nx >= 0 ? right : left, ny >= 0 ? bottom : top);
    const velocity = nx * dx + ny * dy;
    const normal = axisTimes(0, 0, near, far, velocity);
    if (!normal) return null;
    const enter = Math.max(x[0], y[0], normal[0]);
    const exit = Math.min(x[1], y[1], normal[1]);
    if (enter > 1 || exit <= Math.max(0, enter) + epsilon || (enter < -epsilon && ropeOverlaps(rope, obstacle))) return null;
    const hitX = x[0] >= enter - epsilon;
    const hitY = y[0] >= enter - epsilon;
    const sign = velocity > 0 ? -1 : 1;
    return { time: Math.max(0, enter), x: hitX, y: hitY,
        cornerNormal: hitX || hitY ? null : { x: sign * nx, y: sign * ny } };
}

/** Collect actual face contacts at rest, after sliding or after rotating the rope. */
export function ropeContacts(rope, obstacle, tolerance) {
    const { x: left, y: top, width, height } = obstacle;
    const right = left + width;
    const bottom = top + height;
    if (!intersects(rope, left - tolerance, top - tolerance, right + tolerance, bottom + tolerance)) return noContacts;
    const sides = [];
    if (intersects(rope, left - tolerance, top - tolerance, left + tolerance, bottom + tolerance)) sides.push('left');
    if (intersects(rope, right - tolerance, top - tolerance, right + tolerance, bottom + tolerance)) sides.push('right');
    if (intersects(rope, left - tolerance, top - tolerance, right + tolerance, top + tolerance)) sides.push('top');
    if (intersects(rope, left - tolerance, bottom - tolerance, right + tolerance, bottom + tolerance)) sides.push('bottom');
    return sides;
}

/** Test the whole swept circular sector, including hits between two otherwise clear angles. */
export function ropeSectorBlocked(x, y, length, from, to, obstacle) {
    const closestX = Math.max(obstacle.x + epsilon, Math.min(x, obstacle.x + obstacle.width - epsilon));
    const closestY = Math.max(obstacle.y + epsilon, Math.min(y, obstacle.y + obstacle.height - epsilon));
    const dx = closestX - x;
    const dy = closestY - y;
    if (dx * dx + dy * dy > length * length || obstacle.y + obstacle.height <= y) return false;
    if (dx === 0 && dy === 0) return true;
    const angle = Math.atan2(dx, dy);
    // If the closest point is outside the sector, its closest in-sector point lies on a boundary ray.
    return (angle >= Math.min(from, to) && angle <= Math.max(from, to)) ||
        ropeOverlaps(ropeSegment(x, y, length, from), obstacle) ||
        ropeOverlaps(ropeSegment(x, y, length, to), obstacle);
}
