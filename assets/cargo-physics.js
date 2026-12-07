import { COLLISION_RULES } from './building-collisions.js';
import { BASELINE_COURSE } from './course-geometry.js';

export const CARGO_PHYSICS_RULES = Object.freeze({ ropeLength: 116, gravity: 1000, damping: 2,
    maximumAngle: Math.PI / 9, stepSeconds: 1 / 120 });
const { ropeLength, gravity, damping, maximumAngle, stepSeconds } = CARGO_PHYSICS_RULES;

/** A damped fixed-length pendulum and a post-release fall in logical scene units. */
export class CargoPhysics {
    constructor(cargo, landingSurfaces = BASELINE_COURSE.landingSurfaces, scene = BASELINE_COURSE.scene) {
        this.cargo = cargo;
        this.landingSurfaces = landingSurfaces;
        this.scene = scene;
        this.reset();
    }

    reset() {
        this.mode = 'idle';
        this.angle = 0;
        this.angularVelocity = 0;
        this.vx = 0;
        this.vy = 0;
        this.lastTime = null;
        this.anchorX = -47;
        this.anchorY = 337;
        this.hook = { x: -47, y: 453 };
    }

    attach(now, x, y) {
        this.reset();
        this.mode = 'attached';
        this.lastTime = now;
        this.anchorX = x;
        this.anchorY = y;
        this.place();
    }

    /** Current world-space segment, valid while the cargo is attached. */
    get rope() {
        return { x: this.anchorX, y: this.anchorY, hookX: this.hook.x, hookY: this.hook.y };
    }

    place() {
        this.hook.x = this.anchorX + ropeLength * Math.sin(this.angle);
        this.hook.y = this.anchorY + ropeLength * Math.cos(this.angle);
        this.cargo.x = this.hook.x;
        this.cargo.y = this.hook.y + COLLISION_RULES.cargoHalfSize;
    }

    /** Actual anchor displacement supplies the acceleration impulse, including stops at scene edges. */
    carry(now, x, y) {
        if (this.mode !== 'attached' || now <= this.lastTime) return;
        const previousAngle = this.angle;
        const dt = (now - this.lastTime) / 1000;
        const vx = (x - this.anchorX) / dt;
        const vy = (y - this.anchorY) / dt;
        this.angularVelocity += (-(vx - this.vx) * Math.cos(this.angle) + (vy - this.vy) * Math.sin(this.angle)) / (ropeLength + COLLISION_RULES.cargoHalfSize);
        this.vx = vx;
        this.vy = vy;
        // Bound catch-up work after scheduler delays; active sensor gaps are invalidated separately.
        let remaining = Math.min(dt, 0.5);
        while (remaining > 1e-9) {
            const step = Math.min(stepSeconds, remaining);
            this.angularVelocity += -gravity / (ropeLength + COLLISION_RULES.cargoHalfSize) * Math.sin(this.angle) * step;
            this.angularVelocity *= Math.exp(-damping * step);
            this.angle += this.angularVelocity * step;
            if (Math.abs(this.angle) > maximumAngle) {
                this.angle = Math.sign(this.angle) * maximumAngle;
                if (this.angle * this.angularVelocity > 0) this.angularVelocity = 0;
            }
            remaining -= step;
        }
        this.anchorX = x;
        this.anchorY = y;
        this.lastTime = now;
        if (this.constrainAngle) {
            const constrained = this.constrainAngle(previousAngle, this.angle);
            if (Math.abs(constrained - this.angle) > 1e-10) this.angularVelocity = 0;
            this.angle = constrained;
        }
        this.place();
    }

    release(now) {
        this.mode = 'falling';
        this.lastTime = now;
        this.vx += ropeLength * Math.cos(this.angle) * this.angularVelocity;
        this.vy -= ropeLength * Math.sin(this.angle) * this.angularVelocity;
    }

    /** Animate only: landing never changes the outcome already recorded at release. */
    fall(now) {
        if (this.mode !== 'falling' || now <= this.lastTime) return false;
        let remaining = Math.min((now - this.lastTime) / 1000, 0.5);
        this.lastTime = now;
        const half = COLLISION_RULES.cargoHalfSize;
        const left = this.scene.left + half;
        const right = this.scene.right - half;
        while (remaining > 1e-9) {
            const step = Math.min(stepSeconds, remaining);
            const previousBottom = this.cargo.y + half;
            this.vy += gravity * step;
            this.cargo.x = Math.max(left, Math.min(right, this.cargo.x + this.vx * step));
            this.cargo.y += this.vy * step;
            if (this.cargo.x === left || this.cargo.x === right) this.vx = 0;
            const surface = this.landingSurfaces.find((item) => this.vy >= 0 && this.cargo.x >= item.left && this.cargo.x <= item.right &&
                previousBottom <= item.y && this.cargo.y + half >= item.y);
            if (surface) {
                this.cargo.y = surface.y - half;
                this.vx = 0;
                this.vy = 0;
                this.mode = 'landed';
                return true;
            }
            remaining -= step;
        }
        return false;
    }
}
