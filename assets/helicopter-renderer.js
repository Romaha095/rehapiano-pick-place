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
    }

    /** Ease the decorative pitch using monotonic elapsed time, independently of flight physics. */
    render(flight, reading, forceMessage, now = performance.now()) {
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
        this.forceValue.textContent = calibrated ? `${reading.value}%` : '—';
        this.forceMarker.hidden = !calibrated;
        if (calibrated) this.forceMarker.style.left = `${reading.value}%`;
        this.forceStatus.textContent = forceMessage;
    }
}
