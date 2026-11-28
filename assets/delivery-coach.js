import { setUiText } from './ui-text.js';
/** Render the latest measured dot/arrow at display cadence, without layout reads or game updates. */
export function renderDeliveryMotion(root, attempt, state) {
    const indicator = root.getElementById('neutral-indicator');
    if (!state || !attempt.active || attempt.phase === 'pickup') {
        indicator.hidden = true;
        root.getElementById('delivery-coach').hidden = true;
        return;
    }
    indicator.setAttribute('data-neutral', String(state.neutral));
    const x = state.x / state.toleranceX;
    const y = state.y / state.toleranceY;
    const position = (value) => 50 + Math.max(-44, Math.min(44, 25 * value));
    const dot = root.getElementById('neutral-dot');
    dot.style.left = `${position(x)}%`;
    dot.style.top = `${position(y)}%`;
    const arrow = root.getElementById('neutral-arrow');
    arrow.hidden = state.neutral || !attempt.inside();
    setUiText(arrow, '➜');
    arrow.style.transform = `rotate(${Math.atan2(-y, -x) * 180 / Math.PI}deg)`;
}

/** Update accessible descriptions and progress in the fixed lower-left indicator at UI cadence; never advance game state. */
export function updateDeliveryCoach(root, attempt, state, t) {
    const coach = root.getElementById('delivery-coach');
    const indicator = root.getElementById('neutral-indicator');
    const visible = Boolean(state && attempt.active && attempt.phase !== 'pickup');
    coach.hidden = !visible;
    indicator.hidden = !visible;
    if (!visible) return null;

    const inside = attempt.inside();
    const preparing = attempt.metrics.preparedMs > 0;
    const stage = !inside ? 'return' : attempt.windowComplete ? 'release' :
        attempt.windowStartedAt !== null ? 'measure' : preparing ? 'prepare' : 'centre';
    coach.setAttribute('data-stage', stage);
    indicator.setAttribute('data-neutral', String(state.neutral));
    const title = t(`cargo.coach.${stage}`, { seconds: Math.max(1, Math.ceil((1 - attempt.progress) * 2)) });
    const heading = root.getElementById('coach-title');
    if (heading.textContent !== title) setUiText(heading, title);
    setUiText(root.getElementById('coach-step'), t(attempt.windowStartedAt === null ? 'cargo.coach.step_prepare' :
        attempt.windowComplete ? 'cargo.coach.step_release' : 'cargo.coach.step_measure'));
    setUiText(root.getElementById('coach-hint'), t(stage === 'return' ? 'cargo.coach.b_hint' : stage === 'prepare' ? 'cargo.coach.gentle' :
        stage === 'measure' ? 'cargo.coach.keep' : stage === 'release' ? 'cargo.coach.let_go' : 'cargo.coach.dot_help'));

    const x = state.x / state.toleranceX;
    const y = state.y / state.toleranceY;
    renderDeliveryMotion(root, attempt, state);
    const clipped = Math.abs(x) > 1.76 || Math.abs(y) > 1.76;
    // Keep the preparation message steady during short tremor excursions; the dot remains truthful.
    setUiText(root.getElementById('neutral-status'), t(stage === 'prepare' ? 'cargo.coach.preparing' :
        state.neutral ? 'cargo.neutral_inside' : clipped ? 'cargo.neutral_offscale' : 'cargo.neutral_outside'));
    setUiText(root.getElementById('neutral-limits'), t(state.inZone ? 'cargo.neutral_zone_limits' : 'cargo.neutral_flight_limits', {
        x: (state.toleranceX * 180 / Math.PI).toFixed(2), y: (state.toleranceY * 180 / Math.PI).toFixed(2),
    }));

    const progress = attempt.windowStartedAt !== null ? attempt.progress :
        attempt.metrics.preparedMs / attempt.metrics.preparationMs;
    const ring = root.getElementById('coach-ring');
    ring.style.background = `conic-gradient(#467b54 ${progress * 100}%, #dde6df 0)`;
    ring.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    ring.setAttribute('aria-label', title);

    return stage;
}
