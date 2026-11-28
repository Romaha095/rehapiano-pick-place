import { setUiText } from './ui-text.js';
import { SCENE_OBSTACLES, CRANE_PARTS } from './building-collisions.js';

/** Choose the cargo artwork from the active force-band width, in percentage points. */
export function cargoImageForBand(min, max) {
    const width = max - min;
    const cargo = !Number.isFinite(width) || width >= 60 ? 'concrete-block' : width >= 40 ? 'ceramic-tiles' : 'glass-window';
    return `assets/images/cargo/cargo-${cargo}.svg?v=2`;
}

/** Render the SVG and decorative pitch without owning sensor input or flight physics. */
export class HelicopterRenderer {
    constructor(root = document, { reducedMotion = false } = {}) {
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
        this.cargoImagePath = null;
        this.pickupMarker = root.getElementById('pickup-marker');
        this.rope = root.getElementById('cargo-rope');
        this.hook = root.getElementById('cargo-hook');
        this.zone = root.getElementById('delivery-zone');
        this.deliveryLetter = root.getElementById('delivery-letter');
        this.deliveryCaption = root.getElementById('delivery-caption');
        this.deliveryPlatform = root.getElementById('delivery-platform');
        this.window = root.getElementById('stabilization-window');
        this.progress = root.getElementById('stabilization-progress');
        this.progressFill = root.getElementById('stabilization-fill');
        this.collisionGlow = root.getElementById('collision-glow');
        this.decorations = [...(root.querySelectorAll?.('[data-collision-owner]') || [])];
        const boom = CRANE_PARTS.find((part) => part.id === 'crane-boom');
        const beam = CRANE_PARTS.find((part) => part.id === 'crane-beam');
        const cable = root.getElementById('crane-cables');
        const loadX = beam.x + beam.width / 2;
        cable?.setAttribute('d', [
            `M${loadX - 3} ${boom.y + boom.height}V${beam.y - 87}`,
            `M${loadX + 3} ${boom.y + boom.height}V${beam.y - 87}`,
            ...[0.2, 0.8].map((fraction) => `M${loadX} ${beam.y - 60}L${beam.x + beam.width * fraction} ${beam.y}`),
        ].join(''));
        const hook = root.getElementById('crane-hook');
        hook?.setAttribute('x', String(loadX - 15));
        hook?.setAttribute('y', String(beam.y - 90));
        const rig = root.getElementById('crane-rig');
        rig?.setAttribute('x', String(boom.x));
        rig?.setAttribute('y', String(boom.y - 110));
        this.buildings = SCENE_OBSTACLES.map((building) => {
            const element = root.getElementById(building.id);
            if (element) for (const key of ['x', 'y', 'width', 'height']) element.setAttribute(key, String(building[key]));
            return { id: building.id, element };
        });
    }

    /** Ease the decorative pitch using monotonic elapsed time, independently of flight physics. */
    render(flight, reading, forceMessage, now = performance.now(), attempt = null, forceValueText = null) {
        this.collisionGlow?.setAttribute('data-active',
            String(Boolean(attempt?.active && attempt.collisions.contacts.length)));
        for (const building of this.buildings) building.element?.setAttribute('data-collision',
            String(Boolean(attempt?.active && attempt.collisions.contacts.includes(building.id))));
        for (const decoration of this.decorations) decoration.setAttribute('data-collision',
            String(Boolean(attempt?.active && attempt.collisions.contacts.includes(decoration.dataset.collisionOwner))));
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
        const cargoImagePath = cargoImageForBand(attempt?.rules?.forceMin, attempt?.rules?.forceMax);
        if (this.cargoImage && this.cargoImagePath !== cargoImagePath) {
            this.cargoImage.setAttribute('href', cargoImagePath);
            this.cargoImagePath = cargoImagePath;
        }
        this.pickupMarker?.setAttribute('visibility', !attempt || attempt.phase === 'pickup' ? 'visible' : 'hidden');
        const attached = attempt?.physics.mode === 'attached';
        const hookX = attached ? attempt.physics.hook.x - flight.x : -47;
        const hookY = attached ? attempt.physics.hook.y - flight.y : 453;
        this.rope.setAttribute('d', `M-47 337L${hookX} ${hookY - 18}`);
        this.hook.setAttribute('x', String(hookX - 7));
        this.hook.setAttribute('y', String(hookY - 21));
        this.zone.setAttribute('data-state', attempt?.result?.status || (attempt?.inside() ? 'inside' : 'waiting'));
        if (attempt) {
            const zone = attempt.zone;
            for (const key of ['x', 'y', 'width', 'height']) this.zone.setAttribute(key, String(zone[key]));
            this.deliveryLetter.setAttribute('x', String(zone.x + 6));
            this.deliveryLetter.setAttribute('y', String(zone.y - 15));
            this.deliveryCaption.setAttribute('x', String(zone.x + zone.width / 2));
            this.deliveryPlatform.setAttribute('x', String(zone.x + zone.width / 2 - 56));
        }
        const progress = attempt ? attempt.progress * 100 : 0;
        this.window.hidden = true; // The large coach ring now presents preparation and measured-window progress.
        this.progress.setAttribute('aria-valuenow', String(Math.round(progress)));
        this.progressFill.style.width = `${progress}%`;
    }
}
