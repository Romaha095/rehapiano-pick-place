import { MEDIUM_COURSE } from './course-geometry.js';

/** Flight state in logical scene pixels; independent of SVG and rendering frequency. */
export class HelicopterFlight {
    constructor({ maxSpeed, verticalMaxSpeed = maxSpeed, staleMs, scene = MEDIUM_COURSE.scene }) {
        if (!(maxSpeed > 0) || !(verticalMaxSpeed > 0 && verticalMaxSpeed <= maxSpeed) || !(staleMs > 0)) {
            throw new Error('Invalid flight settings');
        }
        this.maxSpeed = maxSpeed;
        this.verticalMaxSpeed = verticalMaxSpeed;
        this.staleMs = staleMs;
        this.x = 0;
        this.y = 0;
        this.vx = 0;
        this.vy = 0;
        this.running = false;
        this.lastTime = null;
        this.lastSample = -Infinity;
        // Reserve room for the drone's visible horizontal extent (-133..39).
        // Reserve 14 pixels around the hull for its decorative pitch of up to 8 degrees.
        this.bounds = { minX: scene.left + 147, maxX: scene.right - 53, minY: -436.5, maxY: 447 };
    }

    /** Begin a flight check explicitly; no previous command is carried into a new run. */
    start(now) {
        this.running = true;
        this.lastTime = now;
        this.lastSample = now;
        this.vx = 0;
        this.vy = 0;
    }

    /** Integrate the previous command before replacing it with a new calibrated tilt. */
    input(x, y, now) {
        this.advance(now);
        if (!this.running) return;
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            this.stop();
            return;
        }
        this.setCommand(x, y);
        this.lastSample = now;
    }

    /** Change velocity after a zone transition without refreshing sensor freshness. */
    setCommand(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            this.stop();
            return;
        }
        const magnitude = Math.max(1, Math.hypot(x, y));
        this.vx = x * (this.maxSpeed / magnitude);
        this.vy = y * (this.verticalMaxSpeed / magnitude);
    }

    /** Advance using monotonic elapsed time. Never integrate across an expired input gap. */
    advance(now) {
        if (!this.running || this.lastTime === null) return;
        if (!Number.isFinite(now) || now < this.lastTime || now - this.lastSample >= this.staleMs) {
            this.stop();
            return;
        }
        const dt = (now - this.lastTime) / 1000;
        if (this.resolveMotion) this.resolveMotion(this.lastTime, now);
        else {
            this.x = Math.max(this.bounds.minX, Math.min(this.bounds.maxX, this.x + this.vx * dt));
            this.y = Math.max(this.bounds.minY, Math.min(this.bounds.maxY, this.y + this.vy * dt));
        }
        this.lastTime = now;
    }

    /** Freeze in place; restarting always requires an explicit action. */
    stop() {
        this.running = false;
        this.vx = 0;
        this.vy = 0;
        this.lastTime = null;
    }
}
