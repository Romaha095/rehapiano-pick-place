const baseline = {
    version: 1,
    structures: [
        { id: 'building-a', role: 'pickup', x: -170, y: 508, width: 250, height: 154 },
        { id: 'building-middle', role: 'route_obstacle', expectedRoute: 'above', x: 515, y: 340, width: 250, height: 322 },
        { id: 'building-b', role: 'delivery', x: 1230, y: 508, width: 250, height: 154 },
        { id: 'ground', role: 'boundary', x: -560, y: 662, width: 2400, height: 238 },
        { id: 'crane-mast', role: 'support', x: 1730, y: -140, width: 40, height: 802 },
        { id: 'crane-boom', role: 'support', x: 870, y: -60, width: 920, height: 30 },
        { id: 'crane-beam', role: 'route_obstacle', expectedRoute: 'below', x: 971, y: 170, width: 198, height: 71.874 },
    ],
    scaffolding: { x: 250, y: 416 },
};

export const MEDIUM_GENOTYPE = Object.freeze({
    version: 2, courseLevel: 1, firstModuleBottom: 90, secondModuleBottom: 230, secondModuleX: 1010, buildingHeight: 322,
});

export const COURSE_LEVELS = Object.freeze(['EASY', 'MEDIUM', 'HARD']);
const moduleHeight = 71.874;

const sharedStructures = baseline.structures.filter((part) => !['crane-boom', 'crane-beam'].includes(part.id)).map((part) => {
    if (part.id === 'ground') return { ...part, width: 2580 };
    if (part.id === 'building-b') return { ...part, x: 1600 };
    if (part.id === 'crane-mast') return { ...part, x: 1900 };
    return part;
});

/** Resolve the nested course genotype into the geometry shared by play and preview. */
export function buildCourse(genotype = MEDIUM_GENOTYPE) {
    if (!Number.isInteger(genotype.courseLevel) || !COURSE_LEVELS[genotype.courseLevel]) throw new Error('Invalid course level');
    const structures = sharedStructures.map((part) => part.id === 'building-middle'
        ? { ...part, y: part.y + part.height - genotype.buildingHeight, height: genotype.buildingHeight } : part);
    structures.push(
        { id: 'crane-boom', role: 'support', passageGroup: 'building-middle', x: 155, y: -60, width: 1805, height: 30 },
        { id: 'crane-beam-1', role: 'route_obstacle', expectedRoute: 'below', x: 185,
            y: genotype.firstModuleBottom - moduleHeight, width: 100, height: moduleHeight },
    );
    if (genotype.courseLevel >= 1) structures.push(
        { id: 'crane-beam-2', role: 'route_obstacle', expectedRoute: 'below', x: genotype.secondModuleX,
            y: genotype.secondModuleBottom - moduleHeight, width: 130, height: moduleHeight });
    if (genotype.courseLevel === 2) structures.push(
        { id: 'building-over-2', role: 'route_obstacle', expectedRoute: 'above', x: 1375, y: 340, width: 100, height: 322 });
    return buildCourseGeometry({ version: 3, genotype, structures,
        scaffolding: { ...baseline.scaffolding, id: 'scaffolding', passageGroup: 'crane-beam-1' } });
}

export { buildCourse as buildMediumCourse };

const rect = (x, y, width, height) => ({ x, y, width, height });

/** Build the immutable collision, passage and SVG geometry for one course configuration. */
export function buildCourseGeometry(configuration = baseline) {
    const structures = Object.freeze(configuration.structures.map((part) => Object.freeze({ ...part })));
    const scaffolding = Object.freeze({ ...configuration.scaffolding });
    const config = Object.freeze({ version: configuration.version, structures, scaffolding,
        ...(configuration.genotype ? { genotype: Object.freeze({ ...configuration.genotype }) } : {}) });
    const byId = Object.fromEntries(structures.map((part) => [part.id, part]));
    const ground = byId.ground;
    const pickup = byId['building-a'];
    const middle = byId['building-middle'];
    const delivery = byId['building-b'];
    const boom = byId['crane-boom'];
    const mast = byId['crane-mast'];
    const visuals = [];
    const decorationColliders = [];
    const scene = Object.freeze({ left: ground.x, right: ground.x + ground.width, top: -342, height: 1080 });
    const defaultZone = Object.freeze({ x: delivery.x + 65, y: delivery.y - 100, width: 120, height: 120 });

    function addVisual(id, attributes, collisionOwner = null) {
        visuals.push(Object.freeze({ id, attributes: Object.freeze(attributes), collisionOwner }));
    }

    function addDecoration(id, owner, box, collider = box, passageGroup = null) {
        addVisual(id, box, owner);
        if (collider) decorationColliders.push(Object.freeze({ id: owner, role: 'decoration',
            ...(passageGroup ? { passageGroup } : {}), ...collider }));
    }

    for (const { id, x, y, width, height } of structures) addVisual(id, rect(x, y, width, height), id);
    addVisual('scene-background', { width: ground.width });
    addVisual('scene-horizon', { d: `M${scene.left} 663H${scene.right}` });
    addVisual('skyline-right', { width: scene.right - 1040 });
    addVisual('delivery-shadow', { cx: delivery.x + delivery.width / 2 });

    addDecoration('pickup-vent', pickup.id, rect(pickup.x + 12, pickup.y - 34.5, 54, 38));
    addDecoration('middle-railing', middle.id, rect(middle.x + 15, middle.y - 25.3, 145, 28));
    addDecoration('middle-vent', middle.id, rect(middle.x + 166, middle.y - 53.4, 84, 57));
    addDecoration('middle-pipes', middle.id, rect(middle.x + 105, middle.y - 50.4, 57, 53));
    addDecoration('middle-ladder', middle.id, rect(middle.x - 10, middle.y - 6, 33, middle.height + 9));

    const { x, y, id: scaffoldId = ground.id } = scaffolding;
    const addScaffoldPart = (id, box, collider) => addDecoration(id, scaffoldId, box, collider, scaffolding.passageGroup);
    // The three drawn sections share one solid rectangle, with the original conservative top.
    addScaffoldPart('scaffold-top', rect(x, y + 30, 160, 72), rect(x, y, 160, 246));
    addScaffoldPart('scaffold-middle', rect(x, y + 102, 160, 72), null);
    addScaffoldPart('scaffold-base', rect(x, y + 174, 160, 72), null);
    addScaffoldPart('scaffold-railing', rect(x, y, 160, 30), rect(x, y - 30, 160, 30));
    addScaffoldPart('scaffold-light-left', rect(x + 5, y - 40, 32, 48));
    addScaffoldPart('scaffold-light-right', rect(x + 124, y - 40, 32, 48));
    addScaffoldPart('scaffold-tarp', rect(x + 75, y + 107, 76, 55), null);
    addScaffoldPart('scaffold-bricks', rect(x + 52, y + 65, 70, 40), null);
    addScaffoldPart('scaffold-planks', rect(x + 37, y + 214, 72, 31), null);

    addDecoration('fence-left', ground.id, rect(-490, ground.y - 85, 144, 85));
    addDecoration('fence-middle', ground.id, rect(300, ground.y - 85, 144, 85));
    addDecoration('fence-right', ground.id, rect(780, ground.y - 85, 144, 85));
    addDecoration('bricks-left', ground.id, rect(-300, ground.y - 28, 50, 28));
    addDecoration('ground-pipes', ground.id, rect(800, ground.y - 67, 70, 66));
    addDecoration('ground-sand', ground.id, rect(865, ground.y - 37, 105, 38));
    addDecoration('barrier-left', ground.id, rect(325, ground.y - 37, 68, 37));
    addDecoration('barrier-right', ground.id, rect(930, ground.y - 37, 68, 37));
    addDecoration('cone-left', ground.id, rect(900, ground.y - 34, 29, 34));
    addDecoration('cone-right', ground.id, rect(1154, ground.y - 34, 29, 34));
    addDecoration('bricks-right', ground.id, rect(delivery.x + delivery.width + 25, ground.y - 28, 50, 28));

    // Anchor the reusable cab/tower-head artwork to the mast even when the jib is extended.
    const rigX = mast.x + mast.width / 2 - 880;
    addVisual('crane-rig', rect(rigX, boom.y - 110, 960, 180));
    if (boom.x < rigX) {
        addVisual('crane-stay', { d: `M${boom.x + 12} ${boom.y}L${mast.x + mast.width / 2} ${boom.y - 88}` });
    }
    for (const beam of structures.filter((part) => part.id.startsWith('crane-beam'))) {
        const suffix = beam.id.slice('crane-beam'.length);
        const loadX = beam.x + beam.width / 2;
        if (suffix === '-2') addVisual('crane-trolley-2', { transform: `translate(${loadX} ${boom.y})` });
        const jibBottom = boom.y + boom.height;
        const scale = Math.min(1, (beam.y - jibBottom) / 105);
        addVisual(`crane-cables${suffix}`, { d: [
            `M${loadX - 3} ${jibBottom}V${beam.y - 87 * scale}`,
            `M${loadX + 3} ${jibBottom}V${beam.y - 87 * scale}`,
            ...[20 / 320, 300 / 320].map((fraction) =>
                `M${loadX} ${beam.y - 60 * scale}L${beam.x + beam.width * fraction} ${beam.y + beam.height * 0.0625}`),
        ].join('') });
        addVisual(`crane-hook${suffix}`, rect(loadX - 15 * scale, beam.y - 90 * scale, 30 * scale, 34 * scale));
    }

    const obstacles = Object.freeze([...structures, ...decorationColliders]);
    const landingSurfaces = Object.freeze([
        ...obstacles.map((obstacle) => Object.freeze({ left: obstacle.x, right: obstacle.x + obstacle.width, y: obstacle.y })),
        // Fallback floor when released cargo has already passed through a surface.
        Object.freeze({ left: ground.x, right: ground.x + ground.width, y: ground.y + ground.height }),
    ]);
    return Object.freeze({ config, scene, defaultZone, structures, decorationColliders: Object.freeze(decorationColliders), obstacles,
        routeObstacles: Object.freeze(structures.filter((part) => part.role === 'route_obstacle').sort((a, b) => a.x - b.x)),
        visuals: Object.freeze(visuals), landingSurfaces });
}

export const BASELINE_COURSE = buildCourseGeometry();
export const EASY_COURSE = buildCourse({ ...MEDIUM_GENOTYPE, courseLevel: 0 });
export const MEDIUM_COURSE = buildCourse();
