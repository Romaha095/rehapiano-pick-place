/** Apply state to the existing SVG without owning input, timing or flight logic. */
export class HelicopterRenderer {
    constructor(root = document) {
        this.aircraft = root.getElementById('aircraft');
        this.forceValue = root.getElementById('force-value');
        this.forceMarker = root.getElementById('force-marker');
        this.forceStatus = root.getElementById('force-status');
    }

    render(flight, reading, forceMessage) {
        this.aircraft.setAttribute('transform', `translate(${flight.x} ${flight.y})`);
        const calibrated = reading.kind === 'calibrated';
        this.forceValue.textContent = calibrated ? `${reading.value}%` : '—';
        this.forceMarker.hidden = !calibrated;
        if (calibrated) this.forceMarker.style.left = `${reading.value}%`;
        this.forceStatus.textContent = forceMessage;
    }
}
