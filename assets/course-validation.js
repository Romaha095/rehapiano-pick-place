import { COLLISION_RULES } from './building-collisions.js';
import { CARGO_PHYSICS_RULES } from './cargo-physics.js';
import { CARGO_RULES, HelicopterAttempt } from './helicopter-attempt.js';
import { HelicopterFlight } from './helicopter-flight.js';
import { POSITION_OFFSETS } from './helicopter-session.js';
import { ROUTE_RULES, referenceGeometry } from './route-quality.js';

export const MINIMUM_COURSE_RESERVE = 20;
const passageIds = ['crane-beam-1', 'building-middle', 'crane-beam-2', 'building-over-2'];
const expectedRoutes = ['below', 'above', 'below', 'above'];
const margin = ROUTE_RULES.plannerMargin;
const { hull, cargoHalfSize } = COLLISION_RULES;
const { ropeLength, maximumAngle } = CARGO_PHYSICS_RULES;
const cargoBottom = hull.bottom + ropeLength + 2 * cargoHalfSize;
const cargoCenter = cargoBottom - cargoHalfSize;
const midpoint = ([from, to]) => (from + to) / 2;
const width = ([from, to]) => to - from;
const epsilon = 1e-7;

function bandBelow(part, floorTop) {
    return [part.y + part.height - hull.top + margin, floorTop - cargoBottom - margin];
}

function bandBetween(leftEdge, rightEdge) {
    return [leftEdge - hull.left + margin, rightEdge - hull.right - margin];
}

/** Measure vertical passages and horizontal transitions in the full-swing envelope. */
export function measureCourseDifficulty(course) {
    const parts = Object.fromEntries(course.structures.map((part) => [part.id, part]));
    const { 'crane-beam-1': first, 'building-middle': middle, 'crane-beam-2': second, 'crane-boom': boom,
        'building-b': delivery, 'building-over-2': finalBuilding, ground } = parts;
    if (!first || !middle || !boom || !delivery || !ground || (finalBuilding && !second)) return null;
    const scaffolding = course.obstacles.filter((part) => part.id === 'scaffolding');
    const building = course.obstacles.filter((part) => part.id === middle.id);
    if (!scaffolding.length) return null;
    const roof = Math.min(...building.map((part) => part.y));
    const scaffoldTop = Math.min(...scaffolding.map((part) => part.y));
    const buildingLeft = Math.min(...building.map((part) => part.x));
    const buildingRight = Math.max(...building.map((part) => part.x + part.width));
    const bands = {
        under1: bandBelow(first, scaffoldTop),
        over1: bandBelow(boom, roof),
        ascent: bandBetween(first.x + first.width, buildingLeft),
    };
    if (second) {
        bands.under2 = bandBelow(second, delivery.y);
        bands.descent = bandBetween(buildingRight, second.x);
    }
    if (finalBuilding) {
        bands.over2 = bandBelow(boom, finalBuilding.y);
        bands.secondAscent = bandBetween(second.x + second.width, finalBuilding.x);
    }
    const altitudeChanges = { ascent: bands.under1[0] - bands.over1[1] };
    if (second) altitudeChanges.descent = bands.under2[0] - bands.over1[1];
    if (finalBuilding) altitudeChanges.secondAscent = bands.under2[0] - bands.over2[1];
    return { bands, altitudeChanges, reserve: Object.fromEntries(Object.entries(bands).map(([name, band]) => [name, width(band)])) };
}

/** Free intervals along a continuous cut of the planner's inflated obstacle map. */
export function freeAtCut(x, rectangles, { minY, maxY }) {
    const blocked = rectangles.filter((rect) => rect.left < x && x < rect.right).sort((a, b) => a.top - b.top);
    const gaps = [];
    let top = minY;
    for (const rect of blocked) {
        if (rect.top > top && top < maxY) gaps.push([top, Math.min(maxY, rect.top)]);
        top = Math.max(top, rect.bottom);
    }
    if (top < maxY) gaps.push([top, maxY]);
    return gaps;
}

function topologyError(course, bounds, zones) {
    const level = course.config.genotype?.courseLevel;
    const routes = course.routeObstacles;
    if (![0, 1, 2].includes(level) || routes.length !== level + 2 || routes.some((part, i) => part.id !== passageIds[i] ||
        part.expectedRoute !== expectedRoutes[i])) return 'route_order';
    const boom = course.structures.find((part) => part.id === 'crane-boom');
    const floor = course.structures.find((part) => part.id === 'ground');
    const cuts = routes.map((part) => part.x + part.width / 2 + 47);
    const swingWidth = ropeLength * Math.sin(maximumAngle);
    const last = routes.at(-1);
    const lastExit = last.x + last.width - hull.left;
    if (cuts[0] <= 0 || cuts.some((cut, i) => i > 0 && cut <= cuts[i - 1]) ||
        zones.some((zone) => zone.x + 47 - swingWidth <= lastExit)) {
        return 'route_order';
    }

    // A compact physical stack still cannot fit above a module or above the boom.
    // At each cut the rope endpoints remain inside the corresponding obstacle width.
    const compactBottom = hull.bottom + ropeLength * Math.cos(maximumAngle) + 2 * cargoHalfSize;
    if (bounds.minY + compactBottom <= boom.y) return 'route_bypass';
    for (const obstacle of routes) {
        if (obstacle.width / 2 <= swingWidth || obstacle.x < boom.x || obstacle.x + obstacle.width > boom.x + boom.width) {
            return 'route_bypass';
        }
        if (obstacle.expectedRoute === 'below' ? obstacle.y - (boom.y + boom.height) >= compactBottom - hull.top :
            obstacle.y + obstacle.height < floor.y) return 'route_bypass';
    }
    const padded = referenceGeometry(course.obstacles);
    for (const [i, cut] of cuts.entries()) {
        const obstacle = routes[i];
        const [gap, ...bypasses] = freeAtCut(cut, padded, bounds);
        if (bypasses.length) return 'route_bypass';
        if (!gap) return 'route_unreachable';
        if (expectedRoutes[i] === 'below' ? gap[0] < obstacle.y + obstacle.height - hull.top + margin - epsilon :
            gap[1] > obstacle.y - cargoBottom - margin + epsilon) return 'route_bypass';
    }
    return null;
}

function verifyFlight(course, zone, bands, context) {
    const flight = new HelicopterFlight(context.flight);
    flight.bounds = { ...context.flight.bounds };
    const attempt = new HelicopterAttempt(flight, undefined, { course, timeoutMs: context.timeoutMs });
    const rules = { ...CARGO_RULES, ...context.rules };
    const force = (rules.forceMin + rules.forceMax) / 2;
    const heldForce = Math.max(force, rules.pickupThreshold + 1);
    attempt.start(0, { zone, configuration: { rules } });
    flight.start(0);
    let now = 0;

    // Exercise the normal pickup, flight, pendulum, delivery window and release with bounded commands.
    function drive(x, y, duration, grip) {
        const end = now + duration;
        flight.input(x, y, now);
        while (now < end && attempt.active) {
            now = Math.min(end, now + 20, attempt.timeoutMs ?? Infinity);
            flight.input(x, y, now);
            attempt.update(now, grip, x === 0 && y === 0);
        }
    }
    const moveX = (target) => drive(Math.sign(target - flight.x), 0,
        Math.abs(target - flight.x) / flight.maxSpeed * 1000, force);
    const moveY = (target) => drive(0, Math.sign(target - flight.y),
        Math.abs(target - flight.y) / flight.verticalMaxSpeed * 1000, force);
    const result = (reason) => ({ reason: attempt.result?.reason === 'timeout' ? 'route_timeout' : reason });
    drive(0, 0, rules.confirmationMs + 40, heldForce);
    if (!attempt.route.reference) return result('route_reference_unavailable');
    moveY(midpoint(bands.under1));
    moveX(midpoint(bands.ascent));
    moveY(midpoint(bands.over1));
    if (bands.descent) {
        moveX(midpoint(bands.descent));
        moveY(midpoint(bands.under2));
    }
    if (bands.secondAscent) {
        moveX(midpoint(bands.secondAscent));
        moveY(midpoint(bands.over2));
    }
    moveX(zone.x + zone.width / 2 + 47);
    moveY(zone.y + zone.height / 2 - cargoCenter);
    drive(0, 0, rules.preparationMs + rules.stabilizationMs + 1000, force);
    drive(0, 0, rules.confirmationMs + 40, 0);
    if (attempt.result?.status !== 'success' || attempt.result.collisions.count) return result('route_physics_unavailable');
    const passages = attempt.result.obstacle_passages;
    if (passages.length !== course.routeObstacles.length || passages.some((passage, i) => passage.obstacle_id !== passageIds[i] || !passage.completed_expected ||
        (i > 0 && passage.last_passage.ended_at_ms < passages[i - 1].last_passage.ended_at_ms))) return result('route_order');
    return { elapsed_ms: attempt.result.elapsed_ms, reference_length: attempt.result.route_quality.reference_length };
}

/** Check geometry, mandatory passages and a contact-free timed delivery for every supplied B position. */
export function validateCourseGeometry(course, context = {}) {
    const difficulty = measureCourseDifficulty(course);
    if (!difficulty) return { ok: false, reason: 'inactive_geometry' };
    const { reserve, bands, altitudeChanges } = difficulty;
    const insufficient = Object.entries(reserve).find(([, value]) => !Number.isFinite(value) || value < MINIMUM_COURSE_RESERVE - epsilon);
    if (insufficient) return { ok: false, reason: 'insufficient_clearance', section: insufficient[0], reserve };
    const { zones, flight, timeoutMs } = context;
    if (!Array.isArray(zones) || zones.length !== POSITION_OFFSETS.length || zones.some((zone) => !zone ||
        ![zone.x, zone.y, zone.width, zone.height].every(Number.isFinite) || zone.width <= 0 || zone.height <= 0) ||
        ![flight?.maxSpeed, flight?.verticalMaxSpeed, flight?.staleMs].every((value) => Number.isFinite(value) && value > 0) ||
        flight.verticalMaxSpeed > flight.maxSpeed || !flight.bounds ||
        ![flight.bounds.minX, flight.bounds.maxX, flight.bounds.minY, flight.bounds.maxY].every(Number.isFinite) ||
        (timeoutMs !== null && (!Number.isFinite(timeoutMs) || timeoutMs <= 0))) {
        return { ok: false, reason: 'invalid_flight_context' };
    }
    if (zones.some((zone, i) => zone.x !== zones[0].x + POSITION_OFFSETS[i] ||
        zone.y !== zones[0].y || zone.width !== zones[0].width || zone.height !== zones[0].height)) {
        return { ok: false, reason: 'invalid_position_sequence' };
    }
    const bounds = { ...flight.bounds, maxY: Math.min(flight.bounds.maxY, 900 - cargoBottom) };
    const ground = course.structures.find((part) => part.id === 'ground');
    if (course.obstacles.some((part) => ![part.x, part.y, part.width, part.height].every(Number.isFinite) ||
        part.width <= 0 || part.height <= 0 || part.x < ground.x || part.x + part.width > ground.x + ground.width ||
        part.y < -342 || part.y + part.height > ground.y + ground.height)) return { ok: false, reason: 'scene_bounds' };
    const topology = topologyError(course, bounds, zones);
    if (topology) return { ok: false, reason: topology, reserve };
    const positions = [];
    for (const zone of zones) {
        const flightResult = verifyFlight(course, zone, bands, context);
        if (flightResult.reason) return { ok: false, reason: flightResult.reason, zone: { ...zone }, reserve };
        positions.push({ zone: { ...zone }, ...flightResult });
    }
    return { ok: true, reserve, altitudeChanges, passage_order: course.routeObstacles.map((part) => part.id), positions };
}
