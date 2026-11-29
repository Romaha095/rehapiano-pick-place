import { ROUTE_RULES } from './route-quality.js';
import { setUiText } from './ui-text.js';
import { i18n, t } from '../js/translations.js';
import { HelicopterFlight } from './helicopter-flight.js';
import { DEVICE_FLIGHT_SPEEDS, HelicopterInput } from './helicopter-input.js';
import { HelicopterRenderer } from './helicopter-renderer.js';
import { CARGO_RULES } from './helicopter-attempt.js';
import { updateDeliveryCoach, renderDeliveryMotion } from './delivery-coach.js';
import { ADAPTATION_OPTIONS, COMBINED_ADAPTATION_OPTIONS, ROUTE_ADAPTATION_OPTIONS } from './adaptation-settings.js';
import { buildCourse, COURSE_LEVELS, MEDIUM_COURSE, MEDIUM_GENOTYPE } from './course-geometry.js';
import { SERIES_LENGTH } from './helicopter-session.js';
import { KeyboardSimulation } from './keyboard-simulation.js';

/** Localize the device flight check; connection and flight both require explicit actions. */
async function initializeFlight() {
    const language = new URLSearchParams(window.location.search).get('lang') === 'en' ? 'en' : 'sk';
    await i18n.loadTranslations();
    i18n.setLanguage(language);
    document.documentElement.lang = language;
    document.title = `${t('helicopter.title')} | RehaPiano`;
    document.querySelectorAll('[data-i18n]').forEach((element) => {
        setUiText(element, t(element.dataset.i18n));
    });
    document.querySelectorAll('[data-i18n-label]').forEach((element) => {
        element.setAttribute('aria-label', t(element.dataset.i18nLabel));
    });
    document.querySelectorAll('[data-i18n-title]').forEach((element) => {
        element.title = t(element.dataset.i18nTitle);
    });

    const flight = new HelicopterFlight({ ...DEVICE_FLIGHT_SPEEDS, staleMs: 500 });
    const launch = new URLSearchParams(window.location.search);
    const hand = launch.get('hand') === 'right' ? 'right' : 'left';
    const policy = launch.get('adaptation');
    const options = policy === 'force-zone' ? ADAPTATION_OPTIONS : policy === 'route-only' ? ROUTE_ADAPTATION_OPTIONS : COMBINED_ADAPTATION_OPTIONS;
    const input = new HelicopterInput(flight, hand, options);
    if (launch.get('dev') === 'true' && launch.has('course_gene')) {
        input.requestCourseMutation(launch.get('course_gene'), launch.get('course_direction'));
    }
    const keyboard = new KeyboardSimulation();
    const renderer = new HelicopterRenderer(document, {
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    const listeners = new AbortController();
    const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: listeners.signal });
    let lastRefresh = -Infinity;
    let lastCue = '';
    let lastAdaptation = '';
    let lastCoachStage = null;
    let lastForce = null;
    let lastTilt = null;
    let lastPosition = null;
    let preview = false;
    let simulation = false;
    let profileLoading = false;
    let downloadUrl = null;
    let resultsDownloadUrl = null;
    const previewState = { x: 0, y: -16 };
    const previewReading = { kind: 'missing', value: null };
    const previewLevels = document.querySelectorAll('[data-preview-level]');
    const previewCourses = COURSE_LEVELS.map((_, courseLevel) => courseLevel === MEDIUM_GENOTYPE.courseLevel
        ? MEDIUM_COURSE : buildCourse({ ...MEDIUM_GENOTYPE, courseLevel }));
    let previewCourse = MEDIUM_COURSE;

    /** Switch views in place, retaining the live connection and per-hand profiles. */
    function showScreen(next) {
        preview = next === 'preview';
        simulation = next === 'simulation';
        document.getElementById('simulation-controls').hidden = !simulation;
        document.getElementById('device-flight-controls').hidden = simulation;
        document.getElementById('preview-course-controls').hidden = !preview;
        setUiText(document.getElementById('force-heading'), t(simulation ? 'simulation.force_title' : 'helicopter.force_title'));
        setUiText(document.getElementById('force-scale-min'), simulation ? '0' : '0%');
        setUiText(document.getElementById('force-scale-max'), simulation ? '100' : '100%');
        const mapVisible = next !== 'calibration';
        document.getElementById('calibration-screen').hidden = next !== 'calibration';
        document.getElementById('flight-screen').hidden = !mapVisible;
        document.body.classList.toggle('flight-mode', mapVisible);
        document.getElementById('start-flight').hidden = preview;
        document.getElementById('stop-flight').hidden = preview;
        document.getElementById('restart-attempt').hidden = preview;
        for (const id of ['next-series', 'end-session', 'new-session', 'save-results']) {
            document.getElementById(id).hidden = preview;
        }
        document.querySelectorAll('[data-center]').forEach((element) => { element.hidden = preview; });
        input.log('visual_stimulus', 'screen_transition', { screen: next });
        document.getElementById(mapVisible ? 'flight-screen' : 'calibration-screen').focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: 'instant' });
    }

    /** Update accessible controls and guidance at 10 Hz, separately from rendering. */
    function refresh(now) {
        const collisionAttempt = simulation ? keyboard.attempt : input.attempt;
        const collisionStatus = document.getElementById('collision-status');
        collisionStatus.hidden = preview || collisionAttempt.phase === 'idle';
        const collisionData = collisionAttempt.result?.collisions || collisionAttempt.collisions.snapshot();
        const contactActive = collisionAttempt.active && collisionAttempt.collisions.contacts.length > 0;
        collisionStatus.setAttribute('data-active', String(contactActive));
        setUiText(collisionStatus, t(contactActive ? 'collision.active' : 'collision.summary', {
            count: collisionData.count, seconds: (collisionData.contact_ms / 1000).toFixed(1),
        }));
        const detailsPanel = document.getElementById('collision-details');
        const hasDetails = collisionAttempt.result?.collisions.details?.length || collisionAttempt.collisions.detailRecords.size;
        detailsPanel.hidden = preview || !hasDetails;
        if (!detailsPanel.hidden && (detailsPanel.open || collisionAttempt.result)) {
            const records = collisionAttempt.result?.collisions.details || collisionAttempt.collisions.detailsSnapshot();
            setUiText(document.getElementById('collision-detail-lines'), records.map((record) => t('collision.detail_line', {
                obstacle: t(`obstacle.${record.obstacle_id}`), body: t(`collision.body.${record.body}`),
                side: t(`collision.side.${record.side}`), count: record.count,
                seconds: (record.contact_ms / 1000).toFixed(1), into: (record.command_ms.into / 1000).toFixed(1),
            })).join('\n'));
        }
        const formula = document.getElementById('fit-formula');
        formula.hidden = preview || !collisionAttempt.result?.metrics;
        document.getElementById('score-explanation').hidden = formula.hidden;
        if (!formula.hidden) {
            const weights = ROUTE_RULES.fitWeights;
            setUiText(formula, t('scoring.formula', {
                skills: (weights.G + weights.W + weights.R).toFixed(2), s: weights.S.toFixed(2),
                c: ROUTE_RULES.collisionWeight.toFixed(2), e: ROUTE_RULES.efficiencyWeight.toFixed(2),
            }));
        }
        const routeResult = collisionAttempt.result?.route_quality;
        const routeText = document.getElementById('route-measurement');
        routeText.hidden = preview || !collisionAttempt.result?.metrics;
        if (!routeText.hidden) setUiText(routeText, t('route.measurement', {
            length: routeResult.path_length.toFixed(0), reference: routeResult.reference_length?.toFixed(0) ?? '—',
            count: routeResult.scored_contact_count, seconds: (routeResult.scored_contact_ms / 1000).toFixed(1),
        }));
        const passagePanel = document.getElementById('passage-details');
        const passages = (collisionAttempt.result?.obstacle_passages ?? collisionAttempt.passages.snapshot(false))
            .filter((record) => record.reached ?? record.approaches > 0);
        passagePanel.hidden = preview || !passages.length;
        if (!passagePanel.hidden && (passagePanel.open || collisionAttempt.result)) {
            setUiText(document.getElementById('passage-lines'), passages.map((record) => {
                const collision = record.collisions;
                const contacts = collision.count || collision.contact_ms
                    ? t('passage.contacts', { count: collision.count, seconds: (collision.contact_ms / 1000).toFixed(1),
                        details: collision.details.map((detail) => t('passage.contact_detail', {
                            obstacle: t(`obstacle.${detail.obstacle_id ?? record.obstacle_id}`),
                            body: t(`collision.body.${detail.body}`), side: t(`collision.side.${detail.side}`),
                            count: detail.count, seconds: (detail.contact_ms / 1000).toFixed(1),
                        })).join('; ') })
                    : t('passage.no_contacts');
                return t('passage.line', {
                    obstacle: t(`obstacle.${record.obstacle_id}`),
                    route: t(`passage.route.${record.active ? 'pending' : record.last_passage?.route || 'pending'}`),
                    state: t(`passage.state.${record.active ? 'active' : record.last_passage.status}`),
                    approaches: record.approaches, retries: record.retries, contacts,
                }) + '\n' + t('passage.measurements', {
                    seconds: ((record.time_ms + (record.active?.time_ms || 0)) / 1000).toFixed(1),
                    length: (record.path_length + (record.active?.path_length || 0)).toFixed(0),
                });
            }).join('\n\n'));
        }
        if (simulation) {
            refreshSimulation();
            return;
        }
        const busy = input.busy;
        const locked = busy || flight.running || profileLoading;
        document.getElementById('load-profile').disabled = locked || input.session.configurationLocked || input.difficultyLocked;
        document.getElementById('save-profile').disabled = locked ||
            !input.movement.profiles[input.hand].mapping || !input.force.profiles[input.hand].mapping;
        document.querySelectorAll('[data-center]').forEach((element) => {
            element.disabled = busy || profileLoading || !input.fresh(input.movement, now) || !input.movement.profiles[input.hand].mapping;
        });
        document.getElementById('preview-map').disabled = locked;
        document.getElementById('open-simulation').disabled = locked;
        document.getElementById('connect-device').disabled = input.connecting || input.streamer.connected;
        document.querySelectorAll('[data-hand]').forEach((element) => {
            element.disabled = locked || input.session.active;
            element.setAttribute('aria-pressed', String(element.dataset.hand === input.hand));
        });
        setUiText(document.getElementById('device-status'), t(input.connecting ? 'game.connecting' :
            input.streamer.connected ? 'health.streamer_ok' : 'health.streamer_fail'));

        for (const mode of ['movement', 'force']) {
            const controller = input[mode];
            const profile = controller.profiles[input.hand];
            const stages = mode === 'force' ? profile.steps : profile.poses;
            const available = input.fresh(controller, now);
            const required = mode === 'force' ? ['rest', 'squeeze', 'hold'] : ['rest', 'up', 'down', 'left', 'right'];
            document.querySelectorAll(`[data-mode="${mode}"]`).forEach((element) => {
                const action = element.dataset.action;
                element.disabled = locked || input.session.configurationLocked || input.difficultyLocked || (action !== 'reset' && !available) ||
                    (action === 'apply' && !required.every((step) => stages[step])) ||
                    (!['rest', 'reset', 'apply'].includes(action) && !stages.rest);
                element.classList.toggle('completed', Boolean(stages[action]));
            });
            let message;
            if (controller.error) {
                const prefix = mode === 'force' && ['hold_range', 'unstable', 'missing_steps'].includes(controller.error)
                    ? 'flight.force_error' : `${mode}.error`;
                message = t(`${prefix}.${controller.error}`, { finger: controller.errorFinger ? t(`finger.${controller.errorFinger}`) : '' });
            } else if (controller.capture) {
                const capture = controller.capture;
                const seconds = Math.max(1, Math.ceil(((capture.duration || 3000) - now + capture.started) / 1000));
                const key = mode === 'movement' ? `flight.instruction.${capture.step}` :
                    capture.step === 'squeeze' ? 'flight.force_squeeze' : 'force.instruction.rest';
                message = t(key, { seconds });
            } else if (!available) message = t(mode === 'movement' ? 'movement.no_sensor' : 'force.error.no_data');
            else if (profile.mapping) message = t(mode === 'movement'
                ? (profile.mapping.neutral ? 'flight.applied' : 'profile.start_ready') : 'force.applied');
            else message = t(mode === 'force' ? 'flight.force_ready' : 'movement.ready', {
                steps: Object.keys(stages).filter((step) => mode !== 'force' || step !== 'hold').map((step) => t(`movement.step.${step}`)).join(', ') || '—',
            });
            setUiText(document.getElementById(mode === 'movement' ? 'movement-status' : 'force-calibration-status'), message);
        }
        const ready = input.ready(now);
        const blocker = input.blocker(now);
        document.getElementById('continue-flight').disabled = !ready || profileLoading || document.hidden;
        setUiText(document.getElementById('calibration-status'), t(input.movement.capture?.step === 'neutral' ? 'profile.centering' :
            ready ? (input.movement.profiles[input.hand].mapping.neutral ? 'flight.continue_ready' : 'profile.start_ready') : `flight.blocker.${blocker}`));
        const attempt = input.attempt;
        const session = input.session;
        const currentSeries = session.series;
        document.getElementById('session-calibration-status').hidden = !(session.configurationLocked || input.difficultyLocked);
        document.getElementById('calibration-end-session').hidden = !session.active;
        setUiText(document.getElementById('continue-flight'), t(session.current?.status === 'ended' ? 'series.new_session' :
            currentSeries?.status === 'complete' ? 'series.next_series' : session.current ? 'series.continue' : 'series.start_session'));
        document.getElementById('continue-flight').disabled ||= session.active && !session.canStartAttempt && currentSeries?.status !== 'complete';
        const progressText = document.getElementById('session-progress');
        progressText.hidden = preview || !session.current;
        const progressLabel = t('series.progress', { series: currentSeries?.series_id || 1, count: session.validCount, total: SERIES_LENGTH });
        if (progressText.textContent !== progressLabel) setUiText(progressText, progressLabel);
        const summary = document.getElementById('series-results');
        summary.hidden = preview || !currentSeries || currentSeries.status === 'running';
        setUiText(summary, currentSeries?.metrics ? t('series.results', {
            series: currentSeries.series_id, g: currentSeries.metrics.G.toFixed(1), w: currentSeries.metrics.W.toFixed(1),
            r: currentSeries.metrics.R.toFixed(1), c: currentSeries.metrics.C?.toFixed(1) ?? '—', e: currentSeries.metrics.E.toFixed(1),
            s: currentSeries.metrics.S.toFixed(1), fit: currentSeries.metrics.FIT.toFixed(1),
            successes: currentSeries.metrics.successful_deliveries, total: SERIES_LENGTH,
        }) : '');
        const adaptationStatus = document.getElementById('adaptation-status');
        const change = input.adaptation.last;
        adaptationStatus.hidden = preview || !change;
        if (change) setUiText(adaptationStatus, [input.adaptation.lastDecision, change].filter(Boolean).map((change) => {
            const restoring = ['rollback', 'cancel'].includes(change.decision);
            const before = restoring ? change.candidate_configuration : change.parent.configuration;
            const after = restoring ? change.parent.configuration : change.candidate_configuration || before;
            let details = change.component === 'force'
                ? t('adaptation.force_change', { fromMin: before.rules.forceMin, fromMax: before.rules.forceMax,
                    toMin: after.rules.forceMin, toMax: after.rules.forceMax })
                : change.component === 'zone' ? t('adaptation.zone_change', { from: before.zone.width, to: after.zone.width }) : '';
            if (change.mutation) {
                const { gene } = change.mutation;
                const from = before.course_config.genotype[gene];
                const to = after.course_config.genotype[gene];
                details = gene === 'courseLevel'
                    ? t('adaptation.course_level_change', { from: t(`adaptation.level.${COURSE_LEVELS[from]}`),
                        to: t(`adaptation.level.${COURSE_LEVELS[to]}`) })
                    : t('adaptation.course_gene_change', { gene: t(`adaptation.gene.${gene}`), from, to });
            }
            return t('adaptation.summary', {
                decision: t(`adaptation.decision.${change.decision}`),
                direction: change.component ? t(`adaptation.direction.${restoring ? 'restore' : change.direction}`) : '',
                details, reason: t(`adaptation.reason.${change.reason}`, { fit: change.parent.metrics.FIT.toFixed(1) }),
            });
        }).join(' '));
        if (!adaptationStatus.hidden && adaptationStatus.textContent !== lastAdaptation) {
            input.log('visual_stimulus', 'feedback_neutral', { target: 'adaptation',
                decision: change.decision, reason: change.reason, text: adaptationStatus.textContent });
            lastAdaptation = adaptationStatus.textContent;
        }
        const activeRules = currentSeries?.configuration.rules || input.runtimeRules;
        setUiText(document.getElementById('force-band-label'), t('cargo.band', { min: activeRules.forceMin, max: activeRules.forceMax }));
        const forceBand = document.getElementById('force-band');
        forceBand.style.left = `${activeRules.forceMin}%`;
        forceBand.style.width = `${activeRules.forceMax - activeRules.forceMin}%`;
        const neutralState = flight.running && !preview ? input.getNeutralState() : null;
        const coachStage = updateDeliveryCoach(document, attempt, neutralState, t);
        const coachVisible = Boolean(coachStage);
        if (coachStage !== lastCoachStage) {
            if (input.events.active && coachStage) input.log('visual_stimulus', 'cue_instruction', {
                instruction: `cargo.coach.${coachStage}`, target: 'delivery_coach',
            });
            lastCoachStage = coachStage;
        }
        const timeText = document.getElementById('attempt-time');
        timeText.hidden = preview || attempt.phase === 'idle' || attempt.remainingMs === null;
        setUiText(timeText, t('cargo.time_remaining', { seconds: Math.ceil(attempt.remainingMs / 1000) }));
        const metricText = document.getElementById('attempt-metrics');
        const currentResult = attempt.result?.session_id === session.current?.session_id &&
            attempt.result?.series_id === currentSeries?.series_id ? attempt.result : null;
        metricText.hidden = !currentResult;
        const scores = currentResult?.metrics;
        setUiText(metricText, scores ? t('cargo.metrics', {
            g: scores.G.toFixed(1), w: scores.W.toFixed(1), r: scores.R.toFixed(1), c: scores.C?.toFixed(1) ?? '—', e: scores.E.toFixed(1), s: scores.S.toFixed(0), fit: scores.FIT.toFixed(1),
        }) : t('cargo.metrics_unavailable'));
        const wBreakdown = document.getElementById('w-breakdown');
        wBreakdown.hidden = preview || !scores || attempt.windowStartedAt === null;
        const measured = scores || attempt.metrics;
        const goodMs = scores ? measured.inside_neutral_ms : measured.insideNeutralMs;
        const tiltMs = scores ? measured.inside_not_neutral_ms : measured.insideNotNeutralMs;
        const outsideMs = scores ? measured.outside_zone_ms : measured.outsideZoneMs;
        setUiText(wBreakdown, t('cargo.w_breakdown', {
            good: (goodMs / 1000).toFixed(2), tilt: (tiltMs / 1000).toFixed(2),
            outside: (outsideMs / 1000).toFixed(2),
            unused: (Math.max(0, CARGO_RULES.stabilizationMs - goodMs - tiltMs - outsideMs) / 1000).toFixed(2),
        }));
        const canAct = ready && !profileLoading && !document.hidden && !input.busy;
        const showStart = !session.current || (session.canStartAttempt && !attempt.active && !currentResult);
        document.getElementById('start-flight').hidden = preview || !showStart;
        setUiText(document.getElementById('start-flight'), t(session.current ? 'series.continue' : 'series.start_session'));
        document.getElementById('start-flight').disabled = !canAct || flight.running || !showStart;
        document.getElementById('restart-attempt').hidden = preview || !session.canStartAttempt || attempt.active || !currentResult || Boolean(input.pendingStart);
        setUiText(document.getElementById('restart-attempt'), t(currentResult && ['success', 'failure'].includes(currentResult.status) ? 'series.next_attempt' : 'series.retry'));
        document.getElementById('restart-attempt').disabled = !canAct;
        document.getElementById('next-series').hidden = preview || !session.active || currentSeries?.status !== 'complete';
        document.getElementById('next-series').disabled = !canAct;
        document.getElementById('end-session').hidden = preview || !session.active;
        document.getElementById('new-session').hidden = preview || session.current?.status !== 'ended';
        document.getElementById('new-session').disabled = !canAct;
        document.getElementById('save-results').hidden = preview || session.sessions.length === 0 ||
            (session.active && currentSeries?.status === 'running');
        document.getElementById('stop-flight').disabled = !flight.running && input.movement.capture?.step !== 'neutral';
        let cueKey = 'flight.state.stopped';
        if (preview) cueKey = 'flight.preview';
        else if (input.reason === 'session_ended') cueKey = 'series.session_ended';
        else if (session.current?.status === 'ended') cueKey = 'series.session_ended';
        else if (input.movement.capture?.step === 'neutral') cueKey = 'profile.centering';
        else if (input.movement.error && !input.movement.profiles[input.hand].mapping?.neutral) cueKey = `movement.error.${input.movement.error}`;
        else if (input.reason === 'neutral_ready' && !attempt.active) cueKey = 'series.neutral_ready';
        else if (currentSeries?.status === 'complete') cueKey = 'series.complete';
        else if (currentResult?.status === 'success' || currentResult?.status === 'failure') cueKey = `cargo.result.${currentResult.reason}`;
        else if (blocker) cueKey = `flight.blocker.${blocker}`;
        else if (currentResult?.status === 'invalid') cueKey = ['route_reference_unavailable', 'invalid_measurement'].includes(currentResult.reason)
            ? `cargo.result.${currentResult.reason}` : 'cargo.result.invalid';
        else if (currentResult?.status === 'interrupted') cueKey = 'series.interrupted';
        else if (attempt.active) {
            cueKey = attempt.phase === 'pickup' ? 'cargo.pickup' : attempt.windowStartedAt === null
                ? (attempt.inside() ? 'cargo.await_neutral' : 'cargo.carry') :
                !attempt.inside() ? 'cargo.return_zone' : attempt.windowComplete ? 'cargo.release' :
                attempt.neutral ? 'cargo.stabilize' : 'cargo.neutral';
        }
        const cue = t(cueKey);
        setUiText(document.getElementById('flight-status'), cue);
        document.getElementById('flight-feedback').hidden = coachVisible;
        document.getElementById('flight-status').hidden = coachVisible;
        document.getElementById('flight-direction').hidden = coachVisible;
        if (input.events.active && cue !== lastCue && document.getElementById('flight-status').textContent === cue) {
            input.log('visual_stimulus', 'cue_instruction', { instruction: cueKey });
            lastCue = cue;
        }
        const command = { x: flight.vx / flight.maxSpeed, y: flight.vy / flight.verticalMaxSpeed };
        const directions = [];
        if (command.x !== 0) directions.push(t(command.x > 0 ? 'movement.step.right' : 'movement.step.left'));
        if (command.y !== 0) directions.push(t(command.y > 0 ? 'movement.step.down' : 'movement.step.up'));
        setUiText(document.getElementById('flight-direction'), flight.running
            ? t('flight.direction', { direction: directions.join(' + ') || t('flight.neutral') }) : '');
        const reading = input.force.reading(input.hand, now);
        if (reading.kind === 'calibrated' && (lastForce === null || Math.abs(reading.value - lastForce) >= 5)) {
            input.log('user_input', 'finger_force_change', { force_percent: reading.value, source: 'aggregate_grip' }, true);
            lastForce = reading.value;
        } else if (reading.kind !== 'calibrated') lastForce = null;
        if (flight.running) {
            const neutral = command.x === 0 && command.y === 0;
            if (!lastTilt || neutral !== lastTilt.neutral || Math.hypot(command.x - lastTilt.x, command.y - lastTilt.y) >= 0.05) {
                input.log('user_input', neutral ? 'hand_stable' : 'hand_tilt', { x: command.x, y: command.y, neutral }, true);
                lastTilt = { x: command.x, y: command.y, neutral };
            }
            if (!lastPosition || Math.hypot(flight.x - lastPosition.x, flight.y - lastPosition.y) >= 5) {
                input.log('visual_stimulus', 'target_moved', { target: 'helicopter', x: flight.x, y: flight.y }, true);
                lastPosition = { x: flight.x, y: flight.y };
            }
        } else lastTilt = null;
    }

    /** Display single keyboard attempts without touching device sessions or adaptation. */
    function refreshSimulation() {
        const attempt = keyboard.attempt;
        for (const id of ['session-progress', 'series-results', 'adaptation-status', 'w-breakdown', 'delivery-coach', 'neutral-indicator', 'flight-direction']) {
            document.getElementById(id).hidden = true;
        }
        document.getElementById('flight-feedback').hidden = false;
        document.getElementById('flight-status').hidden = false;
        document.getElementById('simulation-stop').disabled = !keyboard.flight.running;
        const time = document.getElementById('attempt-time');
        time.hidden = attempt.phase === 'idle';
        setUiText(time, t('cargo.time_remaining', { seconds: Math.ceil(attempt.remainingMs / 1000) }));
        setUiText(document.getElementById('force-band-label'), t('simulation.band'));
        document.getElementById('force-band').style.left = '20%';
        document.getElementById('force-band').style.width = '60%';
        const score = document.getElementById('attempt-metrics');
        const metrics = attempt.result?.metrics;
        score.hidden = !attempt.result;
        setUiText(score, metrics ? t('cargo.metrics', { g: metrics.G.toFixed(1), w: metrics.W.toFixed(1),
            r: metrics.R.toFixed(1), c: metrics.C?.toFixed(1) ?? '—', e: metrics.E.toFixed(1), s: metrics.S.toFixed(0), fit: metrics.FIT.toFixed(1) }) : t('cargo.metrics_unavailable'));
        let cue;
        if (!attempt.active) cue = attempt.result && ['success', 'failure'].includes(attempt.result.status)
            ? t(`cargo.result.${attempt.result.reason}`) : attempt.result?.status === 'invalid'
                ? t(['route_reference_unavailable', 'invalid_measurement'].includes(attempt.result.reason)
                    ? `cargo.result.${attempt.result.reason}` : 'cargo.result.invalid') : t('simulation.stopped');
        else if (attempt.phase === 'pickup') cue = t('simulation.pickup');
        else if (attempt.windowComplete) cue = t('simulation.release');
        else if (!attempt.inside()) cue = t('simulation.carry');
        else cue = t('simulation.stabilize', { seconds: attempt.windowStartedAt === null ? '2.5' :
            ((1 - attempt.progress) * 2).toFixed(1) });
        setUiText(document.getElementById('flight-status'), cue);
        if (cue !== keyboard.lastCue && document.getElementById('flight-status').textContent === cue) {
            keyboard.log('visual_stimulus', 'cue_instruction', { text: cue });
            keyboard.lastCue = cue;
        }
    }

    listen(document.getElementById('connect-device'), 'click', () => input.connect());
    listen(document.getElementById('save-profile'), 'click', () => {
        const status = document.getElementById('profile-status');
        try {
            const json = input.exportProfile();
            if (downloadUrl) URL.revokeObjectURL(downloadUrl);
            downloadUrl = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            const link = document.getElementById('profile-download');
            link.href = downloadUrl;
            link.click();
            setUiText(status, t('profile.saved'));
        } catch {
            setUiText(status, t('profile.save_error'));
        }
    });
    listen(document.getElementById('load-profile'), 'change', async () => {
        const element = document.getElementById('load-profile');
        const file = element.files?.[0];
        if (!file) return;
        profileLoading = true;
        refresh(performance.now());
        try {
            if (file.size > 65536) throw new Error('invalid_profile');
            const json = await file.text();
            input.loadProfile(json);
            setUiText(document.getElementById('profile-status'), t('profile.loaded'));
        } catch {
            setUiText(document.getElementById('profile-status'), t('profile.load_error'));
            input.log('game_state', 'calibration_failed', { calibration: 'profile', reason: 'invalid_profile' });
        } finally {
            element.value = '';
            profileLoading = false;
            refresh(performance.now());
        }
    });
    document.querySelectorAll('[data-center]').forEach((element) => listen(element, 'click', () => {
        input.log('user_input', 'button_click', { button: 'center_neutral' });
        input.center(performance.now());
        refresh(performance.now());
    }));
    listen(document.getElementById('preview-map'), 'click', () => {
        if (input.busy || flight.running) return;
        showScreen('preview');
        refresh(performance.now());
    });
    previewLevels.forEach((button) => listen(button, 'click', () => {
        if (!preview) return;
        const level = Number(button.dataset.previewLevel);
        previewCourse = previewCourses[level];
        previewLevels.forEach((option) => option.setAttribute('aria-pressed', String(option === button)));
        input.log('user_input', 'button_click', { button: 'preview_course_level', course_level: COURSE_LEVELS[level] });
    }));
    listen(document.getElementById('open-simulation'), 'click', () => {
        if (input.busy || flight.running || profileLoading) return;
        showScreen('simulation');
        keyboard.start(performance.now());
        refresh(performance.now());
    });
    listen(document.getElementById('simulation-restart'), 'click', () => {
        keyboard.start(performance.now());
        document.getElementById('flight-screen').focus({ preventScroll: true });
        refresh(performance.now());
    });
    listen(document.getElementById('simulation-stop'), 'click', () => {
        keyboard.stop('stopped', performance.now());
        refresh(performance.now());
    });
    listen(document.getElementById('simulation-back'), 'click', () => {
        keyboard.stop('setup', performance.now());
        showScreen('calibration');
        refresh(performance.now());
    });
    for (const type of ['keydown', 'keyup']) listen(window, type, (event) => {
        if (simulation && !document.hidden && keyboard.key(event, type === 'keydown', performance.now())) {
            event.preventDefault();
        }
    });
    document.querySelectorAll('[data-hand]').forEach((element) => listen(element, 'click', () => {
        input.selectHand(element.dataset.hand);
        lastForce = null;
        refresh(performance.now());
    }));
    document.querySelectorAll('[data-mode]').forEach((element) => listen(element, 'click', () => {
        input.calibrate(element.dataset.mode, element.dataset.action, performance.now());
        refresh(performance.now());
    }));
    listen(document.getElementById('continue-flight'), 'click', () => {
        const started = input.session.current?.status === 'ended' ? input.newSession(performance.now()) :
            input.session.series?.status === 'complete' ? input.nextSeries(performance.now()) : input.start(performance.now());
        if (started) showScreen('flight');
        refresh(performance.now());
    });
    listen(document.getElementById('back-calibration'), 'click', () => {
        input.stop('setup');
        showScreen('calibration');
        refresh(performance.now());
    });
    listen(document.getElementById('start-flight'), 'click', () => {
        if (preview) return;
        input.start(performance.now());
        refresh(performance.now());
    });
    listen(document.getElementById('restart-attempt'), 'click', () => {
        if (preview) return;
        input.restart(performance.now());
        refresh(performance.now());
    });
    listen(document.getElementById('next-series'), 'click', () => {
        if (!preview) input.nextSeries(performance.now());
        refresh(performance.now());
    });
    listen(document.getElementById('new-session'), 'click', () => {
        if (!preview) input.newSession(performance.now());
        refresh(performance.now());
    });
    document.querySelectorAll('[data-end-session]').forEach((element) => listen(element, 'click', () => {
        if (input.endSession(performance.now())) showScreen('flight');
        refresh(performance.now());
    }));
    listen(document.getElementById('save-results'), 'click', () => {
        if (resultsDownloadUrl) URL.revokeObjectURL(resultsDownloadUrl);
        resultsDownloadUrl = URL.createObjectURL(new Blob([input.session.exportJson()], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = resultsDownloadUrl;
        link.download = 'helicopter-sessions.json';
        link.click();
        input.log('user_input', 'button_click', { button: 'save_results' });
    });
    listen(document.getElementById('stop-flight'), 'click', () => {
        input.log('user_input', 'button_click', { button: 'stop_flight' });
        input.stop('stopped');
        refresh(performance.now());
    });
    function loseFocus() {
        input.loseFocus();
        keyboard.stop('focus_lost', performance.now());
    }
    listen(window, 'blur', loseFocus);
    listen(document, 'visibilitychange', () => {
        if (document.hidden) loseFocus();
    });
    const timer = setInterval(() => {
        const now = performance.now();
        input.tick(now);
        if (simulation) keyboard.tick(now);
        if (now - lastRefresh >= 100) {
            refresh(now);
            lastRefresh = now;
        }
    }, 20);
    let animationFrame;
    function render() {
        if (simulation) {
            const attempt = keyboard.attempt;
            renderer.render(keyboard.flight, { kind: 'calibrated', value: keyboard.force }, t('simulation.force_title'),
                performance.now(), attempt, `${keyboard.force} / 100`);
            setUiText(document.getElementById('force-guidance'), t('simulation.grip'));
            document.getElementById('force-guidance').setAttribute('data-band', keyboard.force ? 'in' : 'low');
            animationFrame = requestAnimationFrame(render);
            return;
        }
        renderDeliveryMotion(document, input.attempt, flight.running && !preview ? input.getNeutralState() : null);
        const reading = input.force.reading(input.hand, performance.now());
        renderer.render(preview ? previewState : flight, preview ? previewReading : reading,
            t(preview ? 'flight.preview' : ['raw', 'preview'].includes(reading.kind) ? 'flight.force_pending' : `force.display.${reading.kind}`),
            performance.now(), preview ? null : input.attempt, null, preview ? previewCourse : input.attempt.course);
        const band = preview || reading.kind !== 'calibrated' ? 'missing' : reading.value < input.attempt.rules.forceMin ? 'low' : reading.value > input.attempt.rules.forceMax ? 'high' : 'in';
        const forceGuidance = document.getElementById('force-guidance');
        setUiText(forceGuidance, t(`cargo.force.${band}`));
        forceGuidance.setAttribute('data-band', band);
        animationFrame = requestAnimationFrame(render);
    }
    render();
    refresh(performance.now());
    listen(window, 'pagehide', () => {
        if (downloadUrl) URL.revokeObjectURL(downloadUrl);
        if (resultsDownloadUrl) URL.revokeObjectURL(resultsDownloadUrl);
        input.endSession(performance.now(), 'page_closed');
        keyboard.stop('page_closed', performance.now());
        clearInterval(timer);
        cancelAnimationFrame(animationFrame);
        input.dispose();
        listeners.abort();
    });

    const button = document.getElementById('motion-toggle');
    const icon = document.getElementById('motion-icon');
    let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderMotion = () => {
        document.body.classList.toggle('motion-paused', paused);
        document.body.classList.toggle('motion-enabled', !paused);
        button.setAttribute('aria-pressed', String(paused));
        const label = t(paused ? 'helicopter.resume_motion' : 'helicopter.pause_motion');
        button.setAttribute('aria-label', label);
        button.title = label;
        icon.setAttribute('d', paused ? 'M7 4l8 6-8 6Z' : 'M7 5v10M13 5v10');
    };
    renderMotion();
    button.disabled = false;
    listen(button, 'click', () => {
        paused = !paused;
        renderMotion();
    });
    if (new URLSearchParams(window.location.search).get('preview') === 'true') {
        showScreen('preview');
        refresh(performance.now());
    }
    document.querySelector('main').setAttribute('aria-busy', 'false');
}

initializeFlight().catch((error) => {
    console.error('Unable to initialize scene preview:', error);
    const status = document.querySelector('.preview-status');
    status.setAttribute('role', 'alert');
    setUiText(status, t('helicopter.load_error'));
    document.querySelector('main').setAttribute('aria-busy', 'false');
});
