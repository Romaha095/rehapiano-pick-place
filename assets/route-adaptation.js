import { ROUTE_ADAPTATION_RULES as rules } from './adaptation-settings.js';
import { buildCourse, COURSE_LEVELS } from './course-geometry.js';
import { mutateCourse } from './course-mutations.js';
import { SERIES_LENGTH } from './helicopter-session.js';
import { PASSAGE_RULES, summarizeSeriesPassages } from './obstacle-passages.js';

const passageGenes = Object.freeze({
    'crane-beam-1': ['firstModuleBottom'],
    'building-middle': ['buildingHeight'],
    'crane-beam-2': ['secondModuleBottom', 'secondModuleX'],
});

/** Resolve only the canonical, nested course snapshot used by V3. */
export function courseForValidation(configuration) {
    const genotype = configuration.course_config?.genotype;
    if (!Number.isInteger(genotype?.courseLevel) || !COURSE_LEVELS[genotype.courseLevel]) return null;
    const course = buildCourse(genotype);
    return JSON.stringify(course.config) === JSON.stringify(configuration.course_config) &&
        JSON.stringify(course.obstacles) === JSON.stringify(configuration.obstacles) ? course : null;
}

/** Use the actual candidate setup for topology and timed-flight checks. */
export function courseValidationContext(configuration, zones) {
    const { max_speed, vertical_max_speed, stale_ms, bounds } = configuration.flight ?? {};
    return { zones, timeoutMs: configuration.timeout_ms, rules: configuration.rules,
        flight: { maxSpeed: max_speed, verticalMaxSpeed: vertical_max_speed, staleMs: stale_ms, bounds } };
}

/** Compute the V3 gates before selecting and validating any geometry step. */
export function routeEligibility(metrics, passages) {
    const mastered = passages?.filter((passage) => passage.mastered) ?? [];
    const problems = passages?.filter((passage) => passage.repeated_problem) ?? [];
    const { FIT, R, C, successful_deliveries: deliveries } = metrics;
    const allMastered = Boolean(passages?.length) && mastered.length === passages.length;
    const canHarden = FIT > rules.hardenFitAbove && R >= rules.hardenRouteAt && C >= rules.hardenCollisionAt &&
        deliveries === SERIES_LENGTH && Boolean(passages?.length) && passages.every((passage) => passage.completed_count === SERIES_LENGTH);
    const canEase = R < rules.easeRouteBelow && problems.length > 0;
    return { mastered, problems, allMastered, canHarden, canEase };
}

/** Recompute local aggregates from the contributing attempts before using the measured route. */
export function measuredPassages(series) {
    const summary = summarizeSeriesPassages(series.valid_attempts, SERIES_LENGTH, series.configuration.obstacles);
    const saved = series.passage_summary;
    if (!summary || saved?.version !== summary.version || saved.passages?.length !== summary.passages.length) return null;
    const matches = summary.passages.every((passage, i) => {
        const record = saved.passages[i];
        const { faces, ...legacyContacts } = passage.collisions;
        const comparable = faces.length || record?.collisions?.faces !== undefined ? passage : { ...passage, collisions: legacyContacts };
        return JSON.stringify(comparable) === JSON.stringify(record);
    });
    return matches ? summary.passages : null;
}

function contactGene({ obstacle_id: id, side }) {
    if ((id === 'crane-beam-1' && side === 'bottom') || (id === 'scaffolding' && side === 'top')) return 'firstModuleBottom';
    if ((id === 'building-middle' && side === 'top') || (id === 'crane-boom' && side === 'bottom')) return 'buildingHeight';
    if (id === 'crane-beam-2' && side === 'left') return 'secondModuleX';
    if (id === 'crane-beam-2' && side === 'bottom') return 'secondModuleBottom';
    return null;
}

function localCauses(series, passageId) {
    const scores = new Map();
    let interrupted = 0;
    for (const attempt of series.valid_attempts) {
        const passage = attempt.obstacle_passages.find((record) => record.obstacle_id === passageId);
        if (!passage.reached) continue;
        if (passage.abandoned || passage.unfinished || !passage.completed_expected) interrupted++;
        const seen = new Set();
        for (const face of passage.collisions.faces ?? passage.collisions.details) {
            const gene = contactGene(face);
            if (!gene || !face.count) continue;
            const score = scores.get(gene) ?? { gene, attempts: 0, episodes: 0, contact_ms: 0 };
            if (!seen.has(gene)) score.attempts++;
            score.episodes += face.count;
            score.contact_ms += face.contact_ms;
            seen.add(gene);
            scores.set(gene, score);
        }
    }
    return { contacts: [...scores.values()], interrupted_attempts: interrupted };
}

const byCause = (a, b) => b.attempts - a.attempts || b.episodes - a.episodes || b.contact_ms - a.contact_ms;
const matchesQuality = (passage, best) => Math.abs(passage.Q - best.Q) < rules.qualityTieRange;

function pickIndex(options, nextIndex) {
    return options.length > 1 ? nextIndex(options.length) : 0;
}

/** Rank checked geometric steps, using the LCG only among feasible peers. */
function chooseGeometry(series, passages, direction, check, nextIndex, diagnostics) {
    const harder = direction === 'harder';
    const options = [];
    for (const passage of passages) {
        const passageId = passage.obstacle_id;
        const genes = passageGenes[passageId] ?? [];
        if (!genes.length) continue;
        if (harder) {
            const checked = genes.map((gene) => check(gene, passageId, 'mastered_passage')).filter(Boolean);
            if (checked.length) options.push({ passage, checked });
            continue;
        }
        const evidence = localCauses(series, passageId);
        diagnostics[passageId] = evidence;
        const contacts = evidence.contacts.sort(byCause).map((score) => ({ score,
            mutation: check(score.gene, passageId, 'contact_evidence') })).filter(({ mutation }) => mutation);
        const ambiguous = passageId === 'crane-beam-2' ? ['secondModuleX', 'secondModuleBottom'] : genes;
        const fallback = evidence.interrupted_attempts ? ambiguous.filter((gene) =>
            !evidence.contacts.some((score) => score.gene === gene)).map((gene) => check(gene, passageId, 'approach_evidence')) : [];
        const checked = [...contacts.map(({ mutation }) => mutation), ...fallback.filter(Boolean)];
        if (checked.length) options.push({ passage, checked, contacts });
    }
    if (!options.length) return null;
    options.sort((a, b) => harder ? b.passage.Q - a.passage.Q : a.passage.Q - b.passage.Q);
    const peers = options.filter(({ passage }) => matchesQuality(passage, options[0].passage));
    const { checked, contacts } = peers[pickIndex(peers, nextIndex)];
    const tied = contacts?.filter(({ score }) => byCause(score, contacts[0].score) === 0) ?? [];
    return checked[pickIndex(tied, nextIndex)];
}

/** Select one route-only step from a completed series and record every validation attempted. */
export function selectRouteMutation(series, passages, nextIndex, rejected) {
    const result = { direction: null, reason: 'route_evidence_unavailable', mutation: null,
        candidate_configuration: null, feasibility: null, passage_id: null, priority: null,
        allMastered: false, problemCount: 0, canHarden: false, canEase: false, checked_steps: [], local_causes: {} };
    const configuration = series.configuration;
    const course = passages?.length ? courseForValidation(configuration) : null;
    if (!course) return result;
    const genotype = course.config.genotype;
    const { FIT } = series.metrics;
    const { mastered, problems, allMastered, canHarden, canEase } = routeEligibility(series.metrics, passages);
    Object.assign(result, { allMastered, problemCount: problems.length, canHarden, canEase, reason: 'route_gates_not_met' });
    if (!canHarden && !canEase) return result;

    const direction = canHarden ? 'harder' : 'easier';
    result.direction = direction;
    const context = courseValidationContext(configuration, series.position_sequence.zones);
    const evaluated = new Map();
    const check = (gene, passageId, priority) => {
        if (evaluated.has(gene)) return evaluated.get(gene);
        // In this measured parent, a gene and direction always resolve to the same exact value.
        const previous = rejected.get(gene);
        const remembered = previous?.mutation.direction === direction ? previous : null;
        const step = remembered ? { ...remembered, ok: false, reason: 'previously_rejected' } : mutateCourse(course, gene, direction, context);
        const { mutation, feasibility, ok } = step;
        result.checked_steps.push({ ...mutation, passage_id: passageId, priority, feasibility,
            eligible: ok, reason: ok ? 'validated' : step.reason });
        const option = ok ? { mutation, feasibility, course: step.course, passage_id: passageId, priority } : null;
        evaluated.set(gene, option);
        if (!ok && !remembered) rejected.set(gene, { mutation, feasibility });
        return option;
    };
    const removed = course.routeObstacles.at(-1).id;
    const related = problems.some((passage) => passage.obstacle_id === removed);
    const allowDowngrade = canEase && FIT < rules.minimumCandidateFit && genotype.courseLevel > 0 && related;
    let selected;
    if (allMastered && canHarden && genotype.courseLevel < COURSE_LEVELS.length - 1) {
        selected = check('courseLevel', null, 'all_passages_mastered');
    } else if (allowDowngrade && problems.length >= 2) {
        selected = check('courseLevel', removed, 'multiple_problems_include_removed_passage');
    }
    selected ??= chooseGeometry(series, canHarden ? mastered : problems, direction, check, nextIndex, result.local_causes);
    if (!selected && allowDowngrade && problems.length === 1) {
        selected = check('courseLevel', removed, 'local_steps_exhausted_for_removed_passage');
    }
    if (!selected) return { ...result, reason: 'route_no_eligible_step' };
    const { course: candidate, ...choice } = selected;
    return { ...result, ...choice, reason: 'route_step_validated',
        candidate_configuration: { ...configuration, course_config: candidate.config, obstacles: candidate.obstacles } };
}

function improvesPassage(previous, next) {
    return next?.reached_count >= PASSAGE_RULES.minimumEvidence &&
        (next.Q > previous.Q || next.completed_count > previous.completed_count);
}

/** Evaluate only the observed candidate, with separate rules for removed and surviving passages. */
export function routeCandidateReason(proposal, candidate, parentDistance, candidateDistance) {
    const parent = proposal.parent;
    const before = measuredPassages(parent);
    const after = measuredPassages(candidate);
    if (!before || !after) return 'route_evidence_unavailable';
    const { FIT, R, successful_deliveries: deliveries } = candidate.metrics;
    const enoughCompletions = after.every((passage) => passage.completed_count >= rules.minimumCandidateCompletions);
    if (proposal.direction === 'harder') {
        const passes = FIT >= rules.minimumCandidateFit && R >= rules.minimumHarderRoute &&
            deliveries >= rules.minimumCandidateCompletions && enoughCompletions;
        return passes ? 'route_candidate_accepted' : 'route_harder_gates_not_met';
    }
    const fits = parent.metrics.FIT < rules.minimumCandidateFit ? candidateDistance < parentDistance : FIT >= rules.minimumCandidateFit;
    if (!fits || R <= parent.metrics.R || deliveries < parent.metrics.successful_deliveries) return 'route_easier_gates_not_met';

    const { passage_id: target, mutation } = proposal;
    const afterById = new Map(after.map((passage) => [passage.obstacle_id, passage]));
    if (mutation.gene === 'courseLevel') {
        const removed = before.find((passage) => passage.obstacle_id === target);
        const surviving = before.filter((passage) => afterById.has(passage.obstacle_id));
        if (!removed?.repeated_problem || afterById.has(target) || !proposal.priority || !enoughCompletions ||
            surviving.some((passage) => afterById.get(passage.obstacle_id).completed_count < passage.completed_count ||
                (passage.repeated_problem && !improvesPassage(passage, afterById.get(passage.obstacle_id))))) {
            return 'route_local_improvement_required';
        }
    } else if (!improvesPassage(before.find((passage) => passage.obstacle_id === target), afterById.get(target))) {
        return 'route_local_improvement_required';
    }
    return 'route_candidate_accepted';
}
