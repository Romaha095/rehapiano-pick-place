import { COMBINED_ADAPTATION_RULES as rules } from './adaptation-settings.js';
import { validateCourseGeometry } from './course-validation.js';
import { positionSequenceForZone, SERIES_LENGTH } from './helicopter-session.js';
import { courseForValidation, courseValidationContext, measuredPassages, routeEligibility,
    selectRouteMutation } from './route-adaptation.js';

function forceObservation({ metrics, route_quality: route }) {
    if (route?.picked_up !== true || !(metrics.carrying_ms > 0) || !Number.isFinite(metrics.carrying_ms)) return null;
    return { quality: metrics.G, problem: metrics.G < rules.easeBelow };
}

function zoneObservation({ metrics, window_started_at_ms, route_quality: route }, windowMs) {
    if (!Number.isFinite(route?.first_arrival_at_ms) || !Number.isFinite(window_started_at_ms) || !(windowMs > 0)) return null;
    const { inside_neutral_ms: neutral, inside_not_neutral_ms: tilted, outside_zone_ms: outside } = metrics;
    if (![neutral, tilted, outside].every((ms) => Number.isFinite(ms) && ms >= 0)) return null;
    const observed = neutral + tilted + outside;
    if (observed <= 0 || observed > windowMs + 1e-6) return null;
    return { quality: metrics.W, outside_fraction: outside / observed, outside_ms: outside, tilted_ms: tilted,
        problem: metrics.W < rules.easeBelow && outside > tilted && outside > windowMs * (100 - rules.easeBelow) / 100 };
}

function summarize(observations) {
    const measured = observations.filter(Boolean);
    return { observations, measured_count: measured.length,
        problem_count: measured.filter(({ problem }) => problem).length,
        quality: measured.length ? measured.reduce((sum, { quality }) => sum + quality, 0) / measured.length : null };
}

function deliveryEvidence(series) {
    return {
        force: summarize(series.valid_attempts.map(forceObservation)),
        zone: summarize(series.valid_attempts.map((attempt) => zoneObservation(attempt, series.configuration.rules.stabilizationMs))),
    };
}

function blockedAttempts(series, problems) {
    const ids = new Set(problems.map(({ obstacle_id }) => obstacle_id));
    return series.valid_attempts.filter(({ route_quality: route, obstacle_passages: passages }) => route?.picked_up === true &&
        route.first_arrival_at_ms === null && passages?.some((passage) => ids.has(passage.obstacle_id) && passage.reached &&
            (!passage.completed_expected || passage.abandoned || passage.unfinished || passage.collisions.count))).length;
}

/** Rank only components with qualifying observations. Keep a repeatably blocked approach first. */
function* rankChoices(eligible, evidence, harder, nextIndex) {
    const choices = eligible.slice();
    if (evidence.route.blocked_count >= rules.minimumEvidence && evidence.route.eligible) {
        choices.splice(choices.findIndex(([component]) => component === 'route'), 1);
        yield 'route';
    }
    const score = ([, entry]) => harder ? entry.quality : entry.problem_count;
    choices.sort((a, b) => score(b) - score(a));
    // Resolve ties lazily so untried alternatives do not consume RNG draws.
    while (choices.length) {
        const best = score(choices[0]);
        const peers = choices.filter((entry) => harder ? best - score(entry) < rules.qualityTieRange : score(entry) === best);
        const pick = peers.length > 1 ? nextIndex(peers.length) : 0;
        yield choices.splice(pick, 1)[0][0];
    }
}

/** Consider all three families, validate one step at a time, and retain a single playable candidate. */
export function selectCombinedMutation(series, mutate, nextIndex, rejected) {
    const observations = deliveryEvidence(series);
    const passages = measuredPassages(series);
    const { problems, canEase, canHarden } = routeEligibility(series.metrics, passages);
    const { FIT, R, successful_deliveries: deliveries } = series.metrics;
    const canEaseDelivery = FIT < rules.easeBelow;
    const hasRepeatedProblem = Object.values(observations).some(({ problem_count }) => problem_count >= rules.minimumEvidence);
    const harder = !canEase && !hasRepeatedProblem && FIT > rules.hardenFitAbove && deliveries === SERIES_LENGTH;
    const direction = harder ? 'harder' : 'easier';
    const evidence = { route: { quality: R, problem_count: Math.max(0, ...problems.map(({ error_attempt_count }) => error_attempt_count)),
        blocked_count: blockedAttempts(series, problems), eligible: harder ? canHarden : canEase }, ...observations };
    for (const component of ['force', 'zone']) {
        const entry = evidence[component];
        entry.eligible = harder ? entry.measured_count === SERIES_LENGTH && entry.quality >= rules.masteryAt :
            canEaseDelivery && entry.problem_count >= rules.minimumEvidence;
    }
    const eligible = Object.entries(evidence).filter(([, entry]) => entry.eligible);
    const result = { reason: eligible.length ? 'combined_no_eligible_step' : 'combined_no_evidence',
        direction: eligible.length ? direction : null, candidate_configuration: null, component: null,
        component_evidence: evidence, checked_steps: [] };

    for (const component of rankChoices(eligible, evidence, harder, nextIndex)) {
        if (component === 'route') {
            const route = selectRouteMutation(series, passages, nextIndex, rejected);
            result.route_selection = route.reason;
            result.checked_steps.push(...route.checked_steps.map((step) => ({ component, ...step })));
            if (route.candidate_configuration) {
                return { ...result, ...route, checked_steps: result.checked_steps,
                    component: route.mutation.gene === 'courseLevel' ? 'structural' : 'geometric' };
            }
            continue;
        }
        const remembered = rejected.get(component);
        if (remembered?.direction === direction) {
            result.checked_steps.push({ ...remembered, eligible: false, reason: 'previously_rejected' });
            continue;
        }
        const configuration = mutate(series.configuration, component, direction);
        const course = configuration && courseForValidation(configuration);
        const feasibility = course ? validateCourseGeometry(course, courseValidationContext(configuration,
            positionSequenceForZone(configuration.zone).zones)) : null;
        const step = { component, direction, eligible: feasibility?.ok === true, feasibility,
            reason: !configuration ? 'bounds' : feasibility?.reason ?? (feasibility?.ok ? 'validated' : 'inactive_geometry') };
        result.checked_steps.push(step);
        if (step.eligible) {
            return { ...result, component, candidate_configuration: configuration, feasibility,
                reason: harder ? 'combined_mastered_step' : 'combined_repeated_error_step' };
        }
        rejected.set(component, step);
    }
    return result;
}

/** Evaluate force or zone against comparable observations from the same target slots. */
export function combinedDeliveryDecision(proposal, candidate, parentDistance, candidateDistance) {
    const evidence = deliveryEvidence(candidate);
    const { FIT, successful_deliveries: deliveries } = candidate.metrics;
    if (proposal.direction === 'harder') {
        return { evidence, reason: FIT >= rules.easeBelow && deliveries >= rules.minimumHarderDeliveries
            ? 'combined_candidate_accepted' : 'combined_harder_gates_not_met' };
    }
    if (deliveries < proposal.parent.metrics.successful_deliveries || candidateDistance >= parentDistance) {
        return { evidence, reason: 'combined_easier_gates_not_met' };
    }
    const { component } = proposal;
    const before = proposal.component_evidence[component].observations;
    const after = evidence[component].observations;
    let pairs = 0;
    let qualityGain = 0;
    let containmentGain = 0;
    for (let i = 0; i < before.length; i++) {
        if (!before[i] || !after[i]) continue;
        pairs++;
        qualityGain += after[i].quality - before[i].quality;
        if (component === 'zone') containmentGain += before[i].outside_fraction - after[i].outside_fraction;
    }
    const improved = component === 'force' ? qualityGain > 1e-7 : containmentGain > 1e-7 && qualityGain >= -1e-7;
    return { evidence, reason: pairs >= rules.minimumEvidence && improved
        ? 'combined_candidate_accepted' : 'combined_local_improvement_required' };
}
