import { setUiText } from './ui-text.js';
import { MEDIUM_COURSE } from './course-geometry.js';

/** Choose the cargo artwork from the active force-band width, in percentage points. */
export function cargoImageForBand(min, max) {
    const width = max - min;
    const cargo = !Number.isFinite(width) || width >= 60 ? 'concrete-block' : width >= 40 ? 'ceramic-tiles' : 'glass-window';
    return `assets/images/cargo/cargo-${cargo}.svg?v=2`;
}

/** Render the SVG and decorative pitch without owning sensor input or flight physics. */
export class HelicopterRenderer {
    constructor(root = document, { reducedMotion = false } = {}) {
        this.root = root;
        this.aircraft = root.getElementById('aircraft');
        this.body = root.getElementById('aircraft-body');
        this.reducedMotion = reducedMotion;
        this.tilt = 0;
        this.lastRenderTime = null;
        this.forceValue = root.getElementById('force-value');
        this.forceMarker = root.getElementById('force-marker');
        this.forceStatus = root.getElementById('force-status');
        this.cargo = root.getElementById('cargo');
        this.cargoImage = root.getElementById('cargo-image');
        this.nextCargoImage = root.getElementById('cargo-image-next');
        this.cargoImagePath = null;
        this.pickupMarker = root.getElementById('pickup-marker');
        this.rope = root.getElementById('cargo-rope');
        this.hook = root.getElementById('cargo-hook');
        this.zone = root.getElementById('delivery-zone');
        this.deliveryLetter = root.getElementById('delivery-letter');
        this.deliveryCaption = root.getElementById('delivery-caption');
        this.window = root.getElementById('stabilization-window');
        this.progress = root.getElementById('stabilization-progress');
        this.progressFill = root.getElementById('stabilization-fill');
        this.collisionGlow = root.getElementById('collision-glow');
        this.course = null;
        this.collisionParts = [];
        this.courseTransition = null;
        this.seriesKey = null;
    }

    /** Update course artwork only when the immutable geometry changes. */
    applyCourse(course, now, seriesKey) {
        if (this.course === course) {
            this.seriesKey = seriesKey;
            return;
        }
        const previous = this.course;
        const animate = previous && seriesKey && this.seriesKey &&
            seriesKey.session === this.seriesKey.session && seriesKey.mode === this.seriesKey.mode &&
            seriesKey.series === this.seriesKey.series + 1;
        // Finish an interrupted transition before preparing the next one.
        this.finishCourseTransition();
        const oldParts = new Map((previous?.visuals ?? []).map((part) => [part.id, part]));
        const newParts = new Map(course.visuals.map((part) => [part.id, part]));
        const changedOwners = new Set();
        if (animate) {
            for (const id of new Set([...oldParts.keys(), ...newParts.keys()])) {
                const before = oldParts.get(id);
                const after = newParts.get(id);
                const owner = after?.collisionOwner ?? before?.collisionOwner;
                if (owner && JSON.stringify(before?.attributes) !== JSON.stringify(after?.attributes)) changedOwners.add(owner);
            }
        }
        const transitions = [];
        if (animate && changedOwners.size) {
            for (const id of new Set([...oldParts.keys(), ...newParts.keys()])) {
                const before = oldParts.get(id);
                const after = newParts.get(id);
                const owner = after?.collisionOwner ?? before?.collisionOwner;
                // Crane cables, hook and trolley follow their corresponding suspended load.
                const beam = id.match(/^crane-(?:cables|hook|trolley)(-\d+)$/);
                if (!changedOwners.has(owner) && !(beam && changedOwners.has(`crane-beam${beam[1]}`))) continue;
                const element = this.root.getElementById(id);
                if (element) transitions.push({ element, before, after, highlight: changedOwners.has(owner) });
            }
        }
        this.seriesKey = seriesKey;
        if (this.course) {
            const visibleIds = new Set(course.visuals.map((part) => part.id));
            for (const { id } of this.course.visuals) {
                if (!visibleIds.has(id)) {
                    const element = this.root.getElementById(id);
                    element?.setAttribute('display', 'none');
                    element?.setAttribute('data-collision', 'false');
                }
            }
        }
        this.course = course;
        const { left, right, top, height } = course.scene;
        this.root.getElementById('rescue-scene')?.setAttribute('viewBox', `${left} ${top} ${right - left} ${height}`);
        this.collisionParts = [];
        for (const { id, attributes, collisionOwner } of course.visuals) {
            const element = this.root.getElementById(id);
            if (!element) continue;
            element.setAttribute('display', 'inline');
            for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
            if (collisionOwner) {
                if (collisionOwner !== id) element.setAttribute('data-collision-owner', collisionOwner);
                this.collisionParts.push({ element, collisionOwner });
            }
        }
        if (transitions.length) {
            this.courseTransition = { started: now, parts: transitions };
            this.updateCourseTransition(now);
        }
    }

    /** Restore normal styles and hide any artwork removed by the transition. */
    finishCourseTransition() {
        if (!this.courseTransition) return;
        for (const { element, after } of this.courseTransition.parts) {
            element.style.removeProperty('opacity');
            element.style.removeProperty('--course-glow');
            element.removeAttribute('data-course-change');
            if (!after) element.setAttribute('display', 'none');
        }
        this.courseTransition = null;
    }

    /** Interpolate SVG geometry and fade the cyan change cue independently of collision feedback. */
    updateCourseTransition(now) {
        const transition = this.courseTransition;
        if (!transition) return;
        const duration = this.reducedMotion ? 0 : 1200;
        const elapsed = Math.max(0, now - transition.started);
        const t = duration ? Math.min(1, elapsed / duration) : 1;
        const eased = t * t * (3 - 2 * t);
        const glow = Math.max(0, Math.min(1, (duration + 700 - elapsed) / 700));
        for (const { element, before, after, highlight } of transition.parts) {
            element.setAttribute('display', 'inline');
            if (highlight) {
                element.setAttribute('data-course-change', 'true');
                element.style.setProperty('--course-glow', String(glow));
            }
            if (!before || !after) element.style.opacity = String(after ? eased : 1 - eased);
            if (before && after) {
                for (const [name, end] of Object.entries(after.attributes)) {
                    const start = before.attributes[name];
                    if (start === undefined || start === end) continue;
                    const pattern = /-?\d*\.?\d+(?:e[+-]?\d+)?/gi;
                    const startText = String(start);
                    const endText = String(end);
                    const from = startText.match(pattern)?.map(Number) ?? [];
                    const to = endText.match(pattern)?.map(Number) ?? [];
                    if (from.length && from.length === to.length && startText.replace(pattern, '#') === endText.replace(pattern, '#')) {
                        let i = 0;
                        element.setAttribute(name, endText.replace(pattern, () => String(from[i] + (to[i] - from[i++]) * eased)));
                    }
                }
            }
        }
        if (elapsed >= duration + 700) this.finishCourseTransition();
    }

    /** Ease the decorative pitch using monotonic elapsed time, independently of flight physics. */
    render(flight, reading, forceMessage, now = performance.now(), attempt = null, forceValueText = null, course = attempt?.course ?? MEDIUM_COURSE, seriesKey = null, forcePreview = null, displayRules = attempt?.rules) {
        this.applyCourse(course, now, seriesKey);
        this.updateCourseTransition(now);
        const contacts = attempt?.active ? attempt.collisions.contacts : [];
        this.collisionGlow?.setAttribute('data-active',
            String(contacts.length > 0));
        for (const { element, collisionOwner } of this.collisionParts) {
            element.setAttribute('data-collision', String(contacts.includes(collisionOwner)));
        }
        this.aircraft.setAttribute('transform', `translate(${flight.x} ${flight.y})`);
        const horizontal = flight.running && Number.isFinite(flight.vx) && flight.maxSpeed > 0
            ? Math.max(-1, Math.min(1, flight.vx / flight.maxSpeed)) : 0;
        const targetTilt = this.reducedMotion ? 0 : horizontal * 8;
        const dt = this.lastRenderTime === null ? 0 : Math.max(0, (now - this.lastRenderTime) / 1000);
        this.lastRenderTime = now;
        this.tilt += (targetTilt - this.tilt) * (1 - Math.exp(-dt / 0.12));
        if (Math.abs(targetTilt - this.tilt) < 0.001) this.tilt = targetTilt;
        // Rotate around the rope attachment so the fixed, vertical rope stays connected.
        this.body.setAttribute('transform', `rotate(${this.tilt} -47 337)`);
        const calibrated = reading.kind === 'calibrated';
        setUiText(this.forceValue, forceValueText ?? (calibrated ? `${reading.value}%` : '—'));
        this.forceMarker.hidden = !calibrated;
        if (calibrated) this.forceMarker.style.left = `${reading.value}%`;
        setUiText(this.forceStatus, forceMessage);
        this.cargo.setAttribute('transform', attempt ? `translate(${attempt.cargo.x + 47} ${attempt.cargo.y - 476.8})` : 'translate(0 0)');
        const cargoImagePath = forcePreview?.cargoChanged
            ? cargoImageForBand(forcePreview.from.forceMin, forcePreview.from.forceMax)
            : cargoImageForBand(displayRules?.forceMin, displayRules?.forceMax);
        if (this.cargoImage && this.cargoImagePath !== cargoImagePath) {
            this.cargoImage.setAttribute('href', cargoImagePath);
            this.cargoImagePath = cargoImagePath;
        }
        const changingCargo = Boolean(forcePreview?.cargoChanged && this.nextCargoImage);
        if (changingCargo) {
            this.nextCargoImage.setAttribute('href', cargoImageForBand(forcePreview.to.forceMin, forcePreview.to.forceMax));
            this.nextCargoImage.setAttribute('opacity', String(forcePreview.progress));
            this.cargoImage.setAttribute('opacity', String(1 - forcePreview.progress));
        } else {
            this.nextCargoImage?.setAttribute('opacity', '0');
            this.cargoImage?.setAttribute('opacity', '1');
        }
        for (const image of [this.cargoImage, this.nextCargoImage]) {
            if (!image) continue;
            if (changingCargo && forcePreview.glow > 0) {
                image.setAttribute('data-course-change', 'true');
                image.style.setProperty('--course-glow', String(forcePreview.glow));
            } else {
                image.removeAttribute('data-course-change');
                image.style.removeProperty('--course-glow');
            }
        }
        this.pickupMarker?.setAttribute('visibility', !attempt || attempt.phase === 'pickup' ? 'visible' : 'hidden');
        const attached = attempt?.physics.mode === 'attached';
        const hookX = attached ? attempt.physics.hook.x - flight.x : -47;
        const hookY = attached ? attempt.physics.hook.y - flight.y : 453;
        const angle = attached ? attempt.physics.angle : 0;
        this.rope.setAttribute('d', `M-47 337L${hookX - 18 * Math.sin(angle)} ${hookY - 18 * Math.cos(angle)}`);
        this.hook.setAttribute('x', String(hookX - 7));
        this.hook.setAttribute('y', String(hookY - 21));
        this.hook.setAttribute('transform', `rotate(${-angle * 180 / Math.PI} ${hookX} ${hookY})`);
        this.zone.setAttribute('data-state', attempt?.result?.status || (attempt?.inside() ? 'inside' : 'waiting'));
        const zone = attempt?.zone ?? course.defaultZone;
        for (const key of ['x', 'y', 'width', 'height']) this.zone.setAttribute(key, String(zone[key]));
        this.deliveryLetter.setAttribute('x', String(zone.x + 6));
        this.deliveryLetter.setAttribute('y', String(zone.y - 15));
        this.deliveryCaption.setAttribute('x', String(zone.x + zone.width / 2));
        const progress = attempt ? attempt.progress * 100 : 0;
        this.window.hidden = true; // The large coach ring now presents preparation and measured-window progress.
        this.progress.setAttribute('aria-valuenow', String(Math.round(progress)));
        this.progressFill.style.width = `${progress}%`;
    }
}
