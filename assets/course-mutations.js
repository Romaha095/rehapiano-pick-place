import { COURSE_LEVELS, MEDIUM_GENOTYPE, buildCourse } from './course-geometry.js';
import { measureCourseDifficulty, validateCourseGeometry } from './course-validation.js';

export const COURSE_GENES = Object.freeze({
    firstModuleBottom: Object.freeze({ min: 70, max: 110, step: 10, harderSign: 1, reserve: 'under1' }),
    secondModuleBottom: Object.freeze({ min: 220, max: 240, step: 10, harderSign: 1, reserve: 'under2' }),
    secondModuleX: Object.freeze({ min: 990, max: 1030, step: 10, harderSign: -1, reserve: 'descent' }),
    buildingHeight: Object.freeze({ min: 302, max: 342, step: 10, harderSign: 1, reserve: 'over1' }),
});
const epsilon = 1e-7;
const levelGene = Object.freeze({ min: 0, max: COURSE_LEVELS.length - 1, step: 1, harderSign: 1 });
const variantObstacle = ['crane-beam-2', 'building-over-2'];

function validGenotype(genotype) {
    return genotype && Object.keys(genotype).length === Object.keys(MEDIUM_GENOTYPE).length &&
        genotype.version === MEDIUM_GENOTYPE.version && Number.isInteger(genotype.courseLevel) &&
        COURSE_LEVELS[genotype.courseLevel] &&
        Object.entries(COURSE_GENES).every(([gene, { min, max, step }]) =>
            Number.isInteger(genotype[gene]) && genotype[gene] >= min && genotype[gene] <= max &&
            (genotype[gene] - min) % step === 0);
}

/** Confirm an adjacent level introduces one required manoeuvre and preserves the common solids. */
function checkStructuralChange(easier, harder, easierDifficulty, harderDifficulty) {
    const level = easier.config.genotype.courseLevel;
    const added = variantObstacle[level];
    const transition = level === 0 ? 'descent' : 'secondAscent';
    if (harder.routeObstacles.at(-1)?.id !== added ||
        harder.routeObstacles.length !== easier.routeObstacles.length + 1 ||
        JSON.stringify(easier.obstacles) !== JSON.stringify(harder.obstacles.filter((part) => part.id !== added)) ||
        JSON.stringify(easier.defaultZone) !== JSON.stringify(harder.defaultZone)) return 'structural_geometry_changed';
    if (Object.entries(easierDifficulty.reserve).some(([name, value]) => {
        const reserve = harderDifficulty.reserve[name];
        return !Number.isFinite(reserve) || Math.abs(value - reserve) > epsilon;
    })) return 'other_passage_changed';
    if (!(harderDifficulty.altitudeChanges[transition] > epsilon)) return 'structural_manoeuvre_missing';
    return null;
}

/** Propose one exact step from a course snapshot. Validate it before returning playable geometry. */
export function mutateCourse(parent, gene, direction, context) {
    const mutation = { gene, direction, from: null, to: null };
    const reject = (reason, feasibility = null) => ({ ok: false, reason, mutation, feasibility });
    const structural = gene === 'courseLevel';
    if (!structural && !Object.hasOwn(COURSE_GENES, gene)) return reject('inactive_gene');
    if (direction !== 'harder' && direction !== 'easier') return reject('invalid_direction');
    const genotype = parent?.config?.genotype;
    if (!validGenotype(genotype) || JSON.stringify(parent.config) !== JSON.stringify(buildCourse(genotype).config)) {
        return reject('invalid_genotype');
    }
    if (genotype.courseLevel === 0 && (gene === 'secondModuleBottom' || gene === 'secondModuleX')) return reject('inactive_gene');
    const { min, max, step, harderSign, reserve: section } = structural ? levelGene : COURSE_GENES[gene];
    mutation.from = genotype[gene];
    mutation.to = mutation.from + (direction === 'harder' ? harderSign : -harderSign) * step;
    if (mutation.to < min || mutation.to > max) return reject('gene_bound');

    const candidate = buildCourse({ ...genotype, [gene]: mutation.to });
    const before = measureCourseDifficulty(parent);
    const after = measureCourseDifficulty(candidate);
    if (structural) {
        const error = direction === 'harder' ? checkStructuralChange(parent, candidate, before, after) :
            checkStructuralChange(candidate, parent, after, before);
        if (error) return reject(error);
    } else {
        const change = after.reserve[section] - before.reserve[section];
        if (direction === 'harder' ? change >= -epsilon : change <= epsilon) {
            return reject('wrong_direction', { section, before: before.reserve, after: after.reserve });
        }
        if (Object.keys(before.reserve).some((name) => name !== section && Math.abs(before.reserve[name] - after.reserve[name]) > epsilon)) {
            return reject('other_passage_changed', { section, before: before.reserve, after: after.reserve });
        }
    }
    const feasibility = validateCourseGeometry(candidate, context);
    if (!feasibility.ok) return reject(feasibility.reason, feasibility);
    return { ok: true, mutation, course: candidate, feasibility };
}
