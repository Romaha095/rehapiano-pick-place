const baseline = {
    version: 1,
    structures: [
        { id: 'building-a', role: 'pickup', x: -170, y: 508, width: 250, height: 154 },
        { id: 'building-middle', role: 'route_obstacle', x: 515, y: 340, width: 250, height: 322 },
        { id: 'building-b', role: 'delivery', x: 1230, y: 508, width: 250, height: 154 },
        { id: 'ground', role: 'boundary', x: -560, y: 662, width: 2400, height: 238 },
        { id: 'crane-mast', role: 'support', x: 1730, y: -140, width: 40, height: 802 },
        { id: 'crane-boom', role: 'support', x: 870, y: -60, width: 920, height: 30 },
        { id: 'crane-beam', role: 'route_obstacle', x: 971, y: 170, width: 198, height: 71.874 },
    ],
    scaffolding: { x: 250, y: 416 },
};

const rect = (x, y, width, height) => ({ x, y, width, height });

/** Build the immutable collision, passage and SVG geometry for one course configuration. */
export function buildCourseGeometry(configuration = baseline) {
    const structures = Object.freeze(configuration.structures.map((part) => Object.freeze({ ...part })));
    const scaffolding = Object.freeze({ ...configuration.scaffolding });
    const config = Object.freeze({ version: configuration.version, structures, scaffolding });
    const byId = Object.fromEntries(structures.map((part) => [part.id, part]));
    const ground = byId.ground;
    const pickup = byId['building-a'];
    const middle = byId['building-middle'];
    const boom = byId['crane-boom'];
    const beam = byId['crane-beam'];
    const visuals = [];
    const decorationColliders = [];

    function addVisual(id, attributes, collisionOwner = null) {
        visuals.push(Object.freeze({ id, attributes: Object.freeze(attributes), collisionOwner }));
    }

    function addDecoration(id, owner, box, collider = box) {
        addVisual(id, box, owner);
        if (collider) decorationColliders.push(Object.freeze({ id: owner, role: 'decoration', ...collider }));
    }

    for (const { id, x, y, width, height } of structures) addVisual(id, rect(x, y, width, height), id);

    addDecoration('pickup-vent', pickup.id, rect(pickup.x + 12, pickup.y - 34.5, 54, 38));
    addDecoration('middle-railing', middle.id, rect(middle.x + 15, middle.y - 25.3, 145, 28));
    addDecoration('middle-vent', middle.id, rect(middle.x + 166, middle.y - 53.4, 84, 57));
    addDecoration('middle-pipes', middle.id, rect(middle.x + 105, middle.y - 50.4, 57, 53));
    addDecoration('middle-ladder', middle.id, rect(middle.x - 10, middle.y - 6, 33, middle.height + 9));

    const { x, y } = scaffolding;
    // The three drawn sections share one solid rectangle, with the original conservative top.
    addDecoration('scaffold-top', ground.id, rect(x, y + 30, 160, 72), rect(x, y, 160, 246));
    addDecoration('scaffold-middle', ground.id, rect(x, y + 102, 160, 72), null);
    addDecoration('scaffold-base', ground.id, rect(x, y + 174, 160, 72), null);
    addDecoration('scaffold-railing', ground.id, rect(x, y, 160, 30), rect(x, y - 30, 160, 30));
    addDecoration('scaffold-light-left', ground.id, rect(x + 5, y - 40, 32, 48));
    addDecoration('scaffold-light-right', ground.id, rect(x + 124, y - 40, 32, 48));
    addDecoration('scaffold-tarp', ground.id, rect(x + 75, y + 107, 76, 55), null);
    addDecoration('scaffold-bricks', ground.id, rect(x + 52, y + 65, 70, 40), null);
    addDecoration('scaffold-planks', ground.id, rect(x + 37, y + 214, 72, 31), null);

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
    addDecoration('bricks-right', ground.id, rect(1505, ground.y - 28, 50, 28));

    const loadX = beam.x + beam.width / 2;
    addVisual('crane-rig', rect(boom.x, boom.y - 110, boom.width + 40, 180));
    addVisual('crane-cables', { d: [
        `M${loadX - 3} ${boom.y + boom.height}V${beam.y - 87}`,
        `M${loadX + 3} ${boom.y + boom.height}V${beam.y - 87}`,
        ...[20 / 320, 300 / 320].map((fraction) => `M${loadX} ${beam.y - 60}L${beam.x + beam.width * fraction} ${beam.y + beam.height * 0.0625}`),
    ].join('') });
    addVisual('crane-hook', rect(loadX - 15, beam.y - 90, 30, 34));

    const obstacles = Object.freeze([...structures, ...decorationColliders]);
    const landingSurfaces = Object.freeze([
        ...obstacles.map((obstacle) => Object.freeze({ left: obstacle.x, right: obstacle.x + obstacle.width, y: obstacle.y })),
        // Fallback floor when released cargo has already passed through a surface.
        Object.freeze({ left: ground.x, right: ground.x + ground.width, y: ground.y + ground.height }),
    ]);
    return Object.freeze({ config, structures, decorationColliders: Object.freeze(decorationColliders), obstacles,
        routeObstacles: Object.freeze(structures.filter((part) => part.role === 'route_obstacle')),
        visuals: Object.freeze(visuals), landingSurfaces });
}

export const BASELINE_COURSE = buildCourseGeometry();
