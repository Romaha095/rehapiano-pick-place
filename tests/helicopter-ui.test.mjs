import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/** Small DOM/event harness: executes the real UI module, without claiming browser coverage. */
class Element {
    get textContent() { return this.text; }
    set textContent(value) { this.text = value; this.textWrites = (this.textWrites || 0) + 1; }
    constructor(tag, attributes = {}) {
        this.tag = tag;
        this.attributes = attributes;
        this.dataset = {};
        for (const [key, value] of Object.entries(attributes)) {
            if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
        }
        this.hidden = 'hidden' in attributes;
        this.disabled = 'disabled' in attributes;
        this.style = { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } };
        this.textContent = '';
        this.handlers = {};
        this.classList = { toggle() {} };
    }
    addEventListener(type, listener) {
        (this.handlers[type] ||= []).push(listener);
    }
    dispatch(type, event = {}) {
        for (const listener of this.handlers[type] || []) listener(event);
    }
    click() {
        assert.equal(this.disabled, false, `Disabled button: ${this.attributes.id || JSON.stringify(this.dataset)}`);
        this.dispatch('click');
    }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    focus() {}
}

async function checkFlightUI(t, combined, keyboardDev = false) {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const elements = [...html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)].map((match) => {
        const attrs = {};
        for (const attr of match[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[attr[1]] = attr[2] ?? '';
        return new Element(match[1], attrs);
    });
    const get = (id) => elements.find((element) => element.attributes.id === id);
    const queryAll = (selector) => {
        const match = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        assert.ok(match, selector);
        return elements.filter((element) => match[1] in element.attributes && (match[2] === undefined || element.attributes[match[1]] === match[2]));
    };
    const doc = new Element('document');
    Object.assign(doc, {
        documentElement: {}, hidden: false, hasFocus: () => false,
        getElementById: get, querySelectorAll: queryAll,
        createElement: (tag) => new Element(tag),
        querySelector: (selector) => elements.find((element) => selector.startsWith('.')
            ? element.attributes.class?.split(' ').includes(selector.slice(1)) : element.tag === selector),
        body: new Element('body'),
    });
    const win = new Element('window');
    const search = keyboardDev ? '?lang=en&wasd=true&dev=true&course_gene=courseLevel&course_direction=harder'
        : combined ? '?lang=en&preview=true' : '?lang=en&preview=true&adaptation=force-zone';
    Object.assign(win, { location: { search }, matchMedia: () => ({ matches: false }), scrollTo() {} });
    let now = 100;
    let socket;
    let render;
    let savedProfile;
    t.mock.method(URL, 'createObjectURL', (blob) => { savedProfile = blob; return 'blob:calibration-test'; });
    t.mock.method(URL, 'revokeObjectURL', () => {});
    const intervals = new Set();
    const locales = Object.fromEntries(['sk', 'en'].map((lang) => [lang,
        JSON.parse(readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8'))]));
    const globals = {
        crypto: { getRandomValues: (values) => { values[0] = 1; return values; } },
        window: win, document: doc, performance: { now: () => now },
        fetch: async (url) => ({ ok: true, json: async () => locales[url.includes('/en.') ? 'en' : 'sk'] }),
        requestAnimationFrame: (callback) => { render = callback; return 1; }, cancelAnimationFrame() {},
        setInterval: (callback) => { intervals.add(callback); return callback; },
        clearInterval: (callback) => intervals.delete(callback),
        WebSocket: class {
            static OPEN = 1;
            constructor() { socket = this; this.readyState = 1; }
            close() {}
        },
    };
    const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
        for (const [key, descriptor] of Object.entries(previous)) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
        }
    });
    await import(keyboardDev ? '../assets/helicopter-ui.js?keyboard-dev' : combined ? '../assets/helicopter-ui.js?combined' : '../assets/helicopter-ui.js');
    await new Promise(setImmediate);
    assert.equal(doc.querySelector('main').attributes['aria-busy'], 'false');
    assert.equal(get('flight-screen').hidden, false);
    assert.equal(get('calibration-screen').hidden, true);
    const simulate = (ms) => {
        for (let elapsed = 0; elapsed < ms; elapsed += 20) {
            now += 20;
            for (const tick of intervals) tick();
            render();
        }
    };
    if (keyboardDev) {
        assert.equal(socket, undefined);
        assert.equal(get('simulation-controls').hidden, false);
        assert.equal(get('simulation-route-level').textContent, 'Route: Medium');
        for (let slot = 0; slot < 3; slot++) {
            if (slot) get('simulation-restart').click();
            simulate(45100);
        }
        assert.equal(get('simulation-next-series').hidden, false);
        assert.equal(get('simulation-next-series').disabled, true);
        assert.equal(get('building-over-2').attributes.display, 'none');
        simulate(1100);
        assert.equal(get('building-over-2').attributes.display, 'inline');
        assert.equal(get('building-over-2').attributes['data-course-change'], 'true');
        assert.equal(get('simulation-next-series').disabled, true);
        simulate(2100);
        assert.equal(get('simulation-next-series').disabled, false);
        assert.equal(get('simulation-route-level').textContent, 'Route: Medium');
        get('simulation-next-series').click();
        render();
        assert.equal(get('simulation-route-level').textContent, 'Route: Hard');
        assert.equal(get('building-over-2').attributes.display, 'inline');
        assert.equal(get('simulation-adaptation-status').textContent, 'Requested route change applied.');
        get('simulation-end-session').click();
        render();
        assert.equal(get('simulation-route-level').textContent, 'Route: Medium');
        assert.equal(get('building-over-2').attributes.display, 'none');
        win.dispatch('pagehide');
        assert.equal(intervals.size, 0);
        return;
    }
    assert.equal(get('flight-status').textContent, 'Map preview');
    assert.equal(get('start-flight').hidden, true);
    assert.equal(get('stop-flight').hidden, true);
    assert.equal(socket, undefined);
    assert.equal(get('collision-glow').attributes['data-active'], 'false');
    assert.equal(get('crane-boom').attributes.width, '1805');
    assert.equal(get('crane-beam-1').attributes.x, '185');
    assert.equal(get('crane-beam-2').attributes.x, '1010');
    assert.match(get('crane-cables-1').attributes.d, /^M232 -30V/);
    assert.equal(get('crane-hook-2').attributes.y, '68.126');
    assert.equal(get('scaffold-top').attributes.x, '250');
    assert.equal(get('scaffold-top').attributes['data-collision-owner'], 'scaffolding');
    const levels = queryAll('[data-preview-level]');
    const previewControls = get('preview-course-controls');
    assert.equal(previewControls.hidden, false);
    assert.equal(previewControls.attributes['aria-label'], 'Route difficulty');
    assert.deepEqual(levels.map((level) => level.textContent), ['Easy', 'Medium', 'Hard']);
    assert.deepEqual(levels.map((level) => level.attributes['aria-pressed']), ['false', 'true', 'false']);
    const secondModule = ['crane-beam-2', 'crane-cables-2', 'crane-hook-2', 'crane-trolley-2'];
    levels[0].click();
    render();
    assert.ok(secondModule.every((id) => get(id).attributes.display === 'none'));
    assert.equal(get('building-over-2').attributes.display, 'none');
    assert.equal(get('crane-beam-1').attributes.display, 'inline');
    levels[2].click();
    render();
    assert.ok(secondModule.every((id) => get(id).attributes.display === 'inline'));
    assert.equal(get('building-over-2').attributes.display, 'inline');
    assert.equal(get('building-over-2').attributes.x, '1375');
    assert.deepEqual(levels.map((level) => level.attributes['aria-pressed']), ['false', 'false', 'true']);
    levels[1].click();
    render();
    assert.equal(get('building-over-2').attributes.display, 'none');
    assert.ok(secondModule.every((id) => get(id).attributes.display === 'inline'));
    levels[2].click();
    get('back-calibration').click();
    assert.equal(get('flight-screen').hidden, true);
    assert.equal(get('calibration-screen').hidden, false);
    assert.equal(previewControls.hidden, true);
    get('preview-map').click();
    render();
    assert.equal(get('flight-screen').hidden, false);
    assert.equal(get('flight-status').textContent, 'Map preview');
    assert.equal(get('building-over-2').attributes.display, 'inline');
    assert.equal(socket, undefined);
    get('back-calibration').click();
    assert.equal(queryAll('[data-mode="force"]').some((element) => element.dataset.action === 'hold'), false);
    get('open-simulation').click();
    assert.equal(socket, undefined);
    assert.equal(get('calibration-screen').hidden, true);
    assert.equal(get('simulation-controls').hidden, false);
    assert.equal(get('device-flight-controls').hidden, true);
    assert.equal(previewControls.hidden, true);
    render();
    assert.equal(get('simulation-route-level').textContent, 'Route: Easy');
    assert.equal(get('crane-beam-2').attributes.display, 'none');
    assert.equal(get('building-over-2').attributes.display, 'none');
    assert.match(get('flight-status').textContent, /Hold Space/);
    const key = (code, pressed = true) => {
        let prevented = false;
        win.dispatch(pressed ? 'keydown' : 'keyup', { code, preventDefault() { prevented = true; } });
        return prevented;
    };
    assert.equal(key('Space'), true);
    simulate(240);
    assert.match(get('flight-status').textContent, /Keep holding Space/);
    key('KeyD');
    simulate(3500);
    key('KeyD', false);
    assert.equal(get('collision-status').attributes['data-active'], 'true');
    assert.match(get('collision-status').textContent, /Contact.*collisions: 1/);
    assert.equal(get('scaffold-top').attributes['data-collision'], 'true');
    assert.equal(get('collision-glow').attributes['data-active'], 'true');
    get('collision-details').open = true;
    get('passage-details').open = true;
    simulate(120);
    assert.equal(get('collision-details').hidden, false);
    assert.match(get('collision-detail-lines').textContent, /Scaffolding.*left face/);
    assert.ok(queryAll('[data-collision-owner="scaffolding"]').every((element) => element.attributes['data-collision'] === 'true'));
    key('KeyA');
    simulate(300);
    key('KeyA', false);
    assert.equal(get('collision-glow').attributes['data-active'], 'false');
    get('simulation-restart').click();
    assert.match(get('collision-status').textContent, /Collisions: 0/);
    key('KeyD');
    simulate(1200);
    key('KeyD', false);
    key('KeyS');
    simulate(2000);
    key('KeyS', false);
    assert.equal(get('scaffold-top').attributes['data-collision'], 'true');
    assert.equal(get('collision-glow').attributes['data-active'], 'true');
    assert.match(get('collision-status').textContent, /Contact.*collisions: 1/);
    key('KeyW');
    simulate(300);
    key('KeyW', false);
    assert.equal(get('scaffold-top').attributes['data-collision'], 'false');
    assert.equal(get('collision-glow').attributes['data-active'], 'false');
    get('simulation-restart').click();
    key('Space');
    simulate(240);
    for (const [code, duration] of [['KeyW', 600], ['KeyD', 1840], ['KeyW', 440],
        ['KeyD', 2040], ['KeyS', 1000], ['KeyD', 3500]]) {
        key(code);
        simulate(duration);
        key(code, false);
    }
    simulate(4000);
    assert.match(get('flight-status').textContent, /Release Space inside B/);
    assert.equal(get('session-progress').hidden, false);
    assert.match(get('session-progress').textContent, /Series 1 · valid attempts: 0 \/ 3/);
    assert.equal(get('adaptation-status').hidden, true);
    key('Space', false);
    simulate(400);
    assert.match(get('attempt-metrics').textContent, /100/);
    assert.equal(get('passage-details').hidden, false);
    assert.equal(get('fit-formula').hidden, false);
    assert.match(get('fit-formula').textContent, /FIT = 0.80 × \(G \+ W \+ R\) \/ 3 \+ 0.20S/);
    assert.match(get('fit-formula').textContent, /R = 0.80C \+ 0.20E/);
    assert.match(get('passage-lines').textContent, /Middle building: above, completed/);
    assert.match(get('passage-lines').textContent, /First suspended module: below, completed/);
    assert.doesNotMatch(get('passage-lines').textContent, /Second suspended module/);
    assert.doesNotMatch(get('passage-lines').textContent, /Building B|Crane boom|Crane mast/);
    assert.match(get('passage-lines').textContent, /No contacts/);
    const stableTextIds = ['fit-formula', 'passage-lines', 'collision-detail-lines', 'attempt-metrics', 'force-value'];
    const writesBefore = stableTextIds.map((id) => get(id).textWrites);
    simulate(200);
    assert.deepEqual(stableTextIds.map((id) => get(id).textWrites), writesBefore,
        'Idle render/scheduler updates must retain text nodes so selection survives');
    assert.equal(get('simulation-stop').disabled, true);
    get('simulation-restart').click();
    key('KeyD');
    simulate(100);
    win.dispatch('blur');
    simulate(100);
    assert.match(get('flight-status').textContent, /Simulation stopped/);
    const simulationStoppedTransform = get('aircraft').attributes.transform;
    simulate(100);
    assert.equal(get('aircraft').attributes.transform, simulationStoppedTransform);
    get('simulation-restart').click();
    key('ArrowRight');
    simulate(100);
    doc.hidden = true;
    doc.dispatch('visibilitychange');
    doc.hidden = false;
    simulate(100);
    assert.match(get('flight-status').textContent, /Simulation stopped/);
    assert.equal(get('simulation-stop').disabled, true);
    if (combined) {
        for (let slot = 0; slot < 2; slot++) {
            get('simulation-restart').click();
            for (let press = 0; press < 7; press++) { key('KeyE'); key('KeyE', false); }
            key('Space');
            simulate(45100);
        }
        assert.match(get('session-progress').textContent, /Series 1 · valid attempts: 3 \/ 3/);
        assert.match(get('simulation-adaptation-status').textContent, /Candidate.*Grip band 20–80 → 15–85 game units/);
        get('simulation-save-results').click();
        const exported = JSON.parse(await savedProfile.text());
        assert.equal(exported.sessions[0].mode, 'simulation');
        assert.equal(exported.sessions[0].series[0].metrics.successful_deliveries, 1);
        assert.equal(get('simulation-next-series').disabled, true);
        simulate(1300);
        assert.equal(get('force-band').attributes['data-force-change'], 'true');
        assert.ok(parseFloat(get('force-band').style.left) < 20);
        assert.ok(parseFloat(get('force-band').style.left) > 15);
        simulate(2100);
        assert.equal(get('force-band-label').textContent, 'Target: 15–85 game units');
        assert.equal(get('force-band').attributes['data-force-change'], undefined);
        get('simulation-next-series').click();
        assert.match(get('session-progress').textContent, /Series 2 · valid attempts: 0 \/ 3/);
        assert.equal(get('force-band-label').textContent, 'Target: 15–85 game units');
        get('simulation-end-session').click();
        assert.equal(get('force-band-label').textContent, 'Target: 20–80 game units');
    }
    get('simulation-back').click();
    assert.equal(get('calibration-screen').hidden, false);
    assert.equal(get('device-flight-controls').hidden, false);
    assert.equal(get('force-heading').textContent, locales.en['helicopter.force_title']);
    assert.equal(socket, undefined);
    get('connect-device').click();
    socket.onopen();
    await new Promise(setImmediate);
    // Establish a fresh UI cadence after the independent keyboard simulation.
    now += 100;
    for (const tick of intervals) tick();

    function send(axis = 'X', angle = 0, adc = 1000, runScheduler = true, intervalMs = 10) {
        now += intervalMs;
        const imu = { quatW: Math.cos(angle / 2), quatX: 0, quatY: 0, quatZ: 0 };
        imu[`quat${axis}`] = Math.sin(angle / 2);
        socket.onmessage({ data: JSON.stringify({ kind: 'sample', hand: 'left', port: 'left',
            frame_id: now, sys_mono: now / 1000, adc: [0, adc, adc, adc, adc, adc], imu }) });
        if (runScheduler) for (const tick of intervals) tick();
        render();
    }
    const button = (mode, action) => queryAll(`[data-mode="${mode}"]`).find((element) => element.dataset.action === action);
    for (let i = 0; i < 10; i++) send();
    for (const [step, axis, angle] of [['rest', 'X', 0], ['up', 'X', 0.3], ['left', 'Y', -0.3], ['right', 'Y', 0.3]]) {
        button('movement', step).click();
        for (let i = 0; i < 300; i++) send(axis, angle);
    }
    button('movement', 'apply').click();
    button('force', 'rest').click();
    for (let i = 0; i < 400; i++) send();
    button('force', 'squeeze').click();
    for (let i = 0; i < 300; i++) send('X', 0, i < 150 ? 1400 : 1200);
    button('force', 'apply').click();
    assert.equal(get('continue-flight').disabled, false);
    get('save-profile').click();
    assert.equal(get('profile-download').href, 'blob:calibration-test');
    const profileJson = await savedProfile.text();
    assert.equal(JSON.parse(profileJson).hands.left.force.length, 5);
    const upload = get('load-profile');
    upload.files = [{ size: 7, text: async () => '{broken' }];
    upload.dispatch('change');
    await new Promise(setImmediate);
    assert.match(get('profile-status').textContent, /Unable to load/);
    assert.equal(get('continue-flight').disabled, false);
    upload.files = [{ size: profileJson.length, text: async () => profileJson }];
    upload.dispatch('change');
    await new Promise(setImmediate);
    assert.match(get('profile-status').textContent, /Movement and force profile loaded/);
    for (let i = 0; i < 10; i++) send();
    get('continue-flight').click();
    assert.equal(get('flight-screen').hidden, false);
    assert.equal(get('calibration-screen').hidden, true);
    assert.equal(get('start-flight').hidden, false);
    assert.match(get('flight-status').textContent, /Setting neutral/);
    assert.equal(get('stop-flight').disabled, false);
    for (let i = 0; i < 150; i++) send();
    assert.equal(get('attempt-time').hidden, false);
    assert.match(get('attempt-time').textContent, /Time remaining: 4[0-5] s/);
    assert.match(get('flight-status').textContent, /squeeze above 30%/);
    for (let i = 0; i < 60; i++) send('X', 0, 1100);
    assert.match(get('flight-status').textContent, /Cargo attached/);
    assert.equal(get('neutral-indicator').hidden, false);
    assert.equal(get('neutral-indicator').attributes['data-neutral'], 'true');
    assert.equal(get('neutral-dot').style.left, '50%');
    const initialTransform = get('aircraft').attributes.transform;
    for (let i = 0; i < 30; i++) send('Y', 0.3, 1200);
    assert.notEqual(get('aircraft').attributes.transform, initialTransform);
    const movingTilt = Number(get('aircraft-body').attributes.transform.match(/^rotate\(([^ ]+)/)[1]);
    assert.ok(movingTilt > 0 && movingTilt <= 8);
    assert.match(get('flight-direction').textContent, /Right/);
    assert.equal(get('neutral-indicator').attributes['data-neutral'], 'false');
    assert.match(get('neutral-status').textContent, /Beyond the chart/);
    // Complete a real UI/input delivery, including the fixed window and filtered release.
    const position = () => get('aircraft').attributes.transform.match(/^translate\(([^ ]+) ([^)]+)/).slice(1).map(Number);
    const moveUntil = (axis, angle, reached) => {
        for (let i = 0; i < 400 && !reached(position()); i++) send(axis, angle, 1100);
        assert.ok(reached(position()), `Flight blocked at ${position()}`);
    };
    moveUntil('X', 0.3, ([, y]) => y <= -160);
    moveUntil('Y', 0.3, ([x]) => x >= 442);
    moveUntil('X', 0.3, ([, y]) => y <= -265);
    moveUntil('Y', 0.3, ([x]) => x >= 932);
    moveUntil('X', -0.3, ([, y]) => y >= -26);
    moveUntil('Y', 0.3, ([x]) => x >= 1772);
    for (let i = 0; i < 10; i++) send('Y', 0.3, 1100);
    assert.match(get('flight-status').textContent, /Centre your hand and hold briefly/);
    assert.equal(get('stabilization-window').hidden, true);
    assert.equal(get('delivery-coach').hidden, false);
    assert.equal(get('flight-feedback').hidden, true);
    assert.equal(get('delivery-coach').attributes['data-stage'], 'centre');
    assert.equal(get('neutral-arrow').hidden, false);
    for (let i = 0; i < 250 && get('delivery-coach').attributes['data-stage'] !== 'prepare'; i++) send('X', 0, 1100);
    assert.equal(get('delivery-coach').attributes['data-stage'], 'prepare');
    assert.match(get('coach-title').textContent, /Good, keep holding/);
    assert.ok(Number(get('coach-ring').attributes['aria-valuenow']) > 0);
    const markerBefore = get('neutral-dot').style.left;
    const titleBefore = get('coach-title').textContent;
    send('Y', 0.01, 1100, false);
    assert.notEqual(get('neutral-dot').style.left, markerBefore, 'Animation must read new pose before the 100 ms text refresh');
    assert.equal(get('coach-title').textContent, titleBefore);
    send('X', 0, 1100, false);
    assert.equal(get('neutral-dot').style.left, markerBefore);
    for (let i = 0; i < 250 && get('delivery-coach').attributes['data-stage'] !== 'measure'; i++) send('X', 0, 1100);
    assert.equal(get('delivery-coach').attributes['data-stage'], 'measure');
    for (let i = 0; i < 300 && get('delivery-coach').attributes['data-stage'] !== 'release'; i++) send('X', 0, 1100);
    assert.equal(get('delivery-coach').attributes['data-stage'], 'release');
    assert.match(get('flight-status').textContent, /Release below 10%/);
    assert.match(get('neutral-limits').textContent, /In B.*±3.00°/);
    assert.equal(get('stabilization-progress').attributes['aria-valuenow'], '100');
    assert.equal(get('w-breakdown').hidden, true);
    assert.match(get('w-breakdown').textContent, /Later holding does not change W/);
    for (let i = 0; i < 70; i++) send('X', 0, 1000);
    assert.equal(get('flight-status').textContent, 'Delivered successfully.');
    assert.equal(get('delivery-coach').hidden, true);
    assert.equal(get('flight-feedback').hidden, false);
    assert.equal(get('w-breakdown').hidden, false);
    assert.match(get('attempt-metrics').textContent, /G: [\d.]+% · W: [\d.]+% · S: 100% · FIT: [\d.]+ \/ 100/);
    assert.equal(get('start-flight').disabled, true);
    get('restart-attempt').click();
    render();
    assert.equal(get('cargo').attributes.transform, 'translate(0 0)');
    for (let i = 0; i < 60; i++) send('X', 0, 1100);
    for (let i = 0; i < 30; i++) send('Y', 0.3, 1100);
    win.dispatch('blur');
    render();
    const stoppedTransform = get('aircraft').attributes.transform;
    for (let i = 0; i < 30; i++) send('Y', 0.3, 1200);
    assert.equal(get('aircraft').attributes.transform, stoppedTransform);
    const stoppedTilt = Number(get('aircraft-body').attributes.transform.match(/^rotate\(([^ ]+)/)[1]);
    assert.ok(Math.abs(stoppedTilt) < Math.abs(movingTilt));
    assert.match(get('flight-status').textContent, /Attempt interrupted/);
    assert.equal(get('neutral-indicator').hidden, true);
    assert.equal(get('attempt-metrics').textContent, 'G / W / R / S / FIT: unavailable');
    assert.equal(get('w-breakdown').hidden, true);
    get('restart-attempt').click();
    for (let i = 0; i < 4510; i++) send('X', 0, 1000);
    assert.equal(get('flight-status').textContent, 'Delivery failed: time limit reached.');
    assert.equal(get('attempt-time').textContent, 'Time remaining: 0 s');
    assert.equal(get('attempt-metrics').textContent, 'G: 0.0% · W: 0.0% · S: 0% · FIT: 0.0 / 100 · R: 0.0% · C: — · E: 0.0');
    assert.match(get('session-progress').textContent, /Series 1 · valid attempts: 2 \/ 3/);
    // First series: one real delivery, two real timeouts, and one excluded focus interruption.
    for (let i = 0; i < 1; i++) {
        get('restart-attempt').click();
        for (let frame = 0; frame < 4510; frame++) send('X', 0, 1000);
    }
    assert.match(get('flight-status').textContent, /Series complete/);
    assert.match(get('session-progress').textContent, /3 \/ 3/);
    assert.match(get('series-results').textContent, /S 33.3%.*Delivered: 1 \/ 3/);
    assert.equal(get('restart-attempt').hidden, true);
    assert.equal(get('next-series').hidden, false);
    get('save-results').click();
    const completeHistory = JSON.parse(await savedProfile.text());
    assert.equal(completeHistory.version, 2);
    assert.ok(completeHistory.sessions[0].series[0].valid_attempts[0].route_quality.reference_length > 0);
    assert.equal(completeHistory.sessions[0].series[0].configuration.course_config.genotype.courseLevel, 0);
    assert.ok(Number.isFinite(completeHistory.sessions[0].series[0].metrics.R));
    assert.equal(completeHistory.sessions[0].adaptation_seed, 1);
    assert.equal(completeHistory.sessions[0].adaptation_history[0].initial_seed, 1);
    assert.equal(completeHistory.sessions[0].series[0].valid_attempts.length, 3);
    assert.equal(completeHistory.sessions[0].series[0].interrupted_attempts.length, 1);
    assert.equal(completeHistory.sessions[0].series[0].metrics.S, 100 / 3);
    const zones = completeHistory.sessions[0].series[0].valid_attempts.map((a) => a.zone.x);
    assert.deepEqual(zones, [1665, 1625, 1705]);
    if (combined) {
        assert.equal(completeHistory.sessions[0].adaptation_history[0].mode, 'combined');
        assert.equal(completeHistory.sessions[0].adaptation_history[0].decision, 'keep');
        assert.match(get('adaptation-status').textContent, /The series did not show enough evidence/);
        get('next-series').click();
        assert.equal(get('force-band-label').textContent, 'Target: 20–80%');
        assert.match(get('session-progress').textContent, /Series 2 · valid attempts: 0 \/ 3/);
        for (let slot = 0; slot < 3; slot++) {
            if (slot) get('restart-attempt').click();
            for (let frame = 0; frame < 455; frame++) send('X', 0, 1400, true, 100);
        }
        assert.match(get('adaptation-status').textContent, /Candidate.*Easier.*Force band 20–80% → 15–85%/);
        assert.equal(get('force-band-label').textContent, 'Target: 20–80%');
        for (let frame = 0; frame < 35; frame++) send('X', 0, 1400, true, 100);
        get('next-series').click();
        assert.equal(get('force-band-label').textContent, 'Target: 15–85%');
        assert.match(get('session-progress').textContent, /Series 3 · valid attempts: 0 \/ 3/);
        get('end-session').click();
        get('save-results').click();
        const ended = JSON.parse(await savedProfile.text()).sessions[0];
        assert.equal(ended.adaptation_history.at(-1).decision, 'cancel');
        assert.equal(ended.adaptation_history.at(-1).parent.configuration.rules.forceMin, 20);
        win.dispatch('pagehide');
        assert.equal(intervals.size, 0);
        return;
    }
    assert.match(get('adaptation-status').textContent, /Candidate.*Easier.*Force band 20–80% → 15–85%/);
    for (let frame = 0; frame < 35; frame++) send('X', 0, 1400, true, 100);
    get('next-series').click();
    assert.equal(get('force-band-label').textContent, 'Target: 15–85%');
    assert.equal(get('force-band').style.left, '15%');
    assert.equal(get('force-band').style.width, '70%');
    for (let i = 0; i < 10; i++) send('X', 0, 1000);
    assert.match(get('session-progress').textContent, /Series 2 · valid attempts: 0 \/ 3/);
    assert.equal(get('delivery-zone').attributes.x, '1665');
    get('end-session').click();
    assert.match(get('flight-status').textContent, /Session ended/);
    assert.match(get('series-results').textContent, /Delivered: 1 \/ 3/);
    get('save-results').click();
    const endedHistory = JSON.parse(await savedProfile.text());
    assert.equal(endedHistory.sessions[0].series[0].status, 'complete');
    assert.equal(endedHistory.sessions[0].series.length, 1);
    assert.equal(endedHistory.sessions[0].attempts.length, 4);
    assert.equal(endedHistory.sessions[0].adaptation_history.at(-1).decision, 'cancel');
    assert.equal(endedHistory.sessions[0].adaptation_history.at(-1).candidate, null);
    get('new-session').click();
    for (let i = 0; i < 10; i++) send('X', 0, 1000);
    assert.match(get('session-progress').textContent, /Series 1 · valid attempts: 0 \/ 3/);
    // Complete a parent and its easier candidate; the third series must immediately be a new candidate.
    for (let series = 0; series < 2; series++) {
        for (let slot = 0; slot < 3; slot++) {
            if (slot) get('restart-attempt').click();
            for (let frame = 0; frame < 4510; frame++) send('X', 0, 1000);
        }
        for (let frame = 0; frame < 35; frame++) send('X', 0, 1000, true, 100);
        if (series === 0) get('next-series').click();
    }
    assert.match(get('adaptation-status').textContent, /Candidate rejected; parent retained:.*Candidate for the next three-attempt series:/);
    get('next-series').click();
    assert.match(get('session-progress').textContent, /Series 3 · valid attempts: 0 \/ 3/);
    assert.equal(get('force-band-label').textContent, 'Target: 15–85%');
    get('back-calibration').click();
    assert.equal(get('flight-screen').hidden, true);
    assert.equal(get('calibration-screen').hidden, false);
    win.dispatch('pagehide');
    assert.equal(intervals.size, 0);
}

test('real UI flow calibrates, opens flight, changes SVG transform and stops on focus loss', (t) => checkFlightUI(t, false));

test('default device UI retains difficulty without evidence and applies a measured combined force proposal on Next series',
    (t) => checkFlightUI(t, true));

test('the direct WASD DEV URL applies HARD on Next series and restores MEDIUM on cancellation',
    (t) => checkFlightUI(t, true, true));

test('SK/EN metric and timeout copy retains matching interpolation parameters', () => {
    const read = (lang) => JSON.parse(readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8'));
    const en = read('en');
    const sk = read('sk');
    for (const key of ['cargo.metrics', 'cargo.metrics_unavailable', 'cargo.time_remaining', 'cargo.result.timeout', 'cargo.window', 'cargo.w_breakdown',
        'cargo.neutral_title', 'cargo.neutral_help', 'cargo.neutral_inside', 'cargo.neutral_outside', 'cargo.neutral_offscale',
        'cargo.neutral_zone_limits', 'cargo.neutral_flight_limits', 'cargo.await_neutral',
        ...Object.keys(en).filter((key) => ['cargo.coach.', 'series.', 'simulation.', 'collision.', 'passage.', 'adaptation.']
            .some((prefix) => key.startsWith(prefix))),
        'flight.blocker.series_configuration', 'flight.preview_course_level']) {
        assert.ok(en[key] && sk[key]);
        assert.deepEqual(en[key].match(/\{\w+\}/g), sk[key].match(/\{\w+\}/g));
    }
});

test('original force/timer and action groups remain in the full map layout without a sidebar', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /id="flight-sidebar"|class="flight-guidance"/);
    const scene = html.slice(html.indexOf('<section class="scene-card">'));
    const force = scene.slice(scene.indexOf('<section class="force-panel"'), scene.indexOf('<div id="simulation-controls"'));
    assert.match(force, /id="attempt-time"/);
    assert.match(force, /id="force-value"/);
    for (const id of ['start-flight', 'stop-flight', 'restart-attempt', 'back-calibration']) {
        assert.match(scene, new RegExp(`<button id="${id}" type="button"`));
    }
});
