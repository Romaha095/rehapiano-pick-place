import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/** Small DOM/event harness: executes the real UI module, without claiming browser coverage. */
class Element {
    constructor(tag, attributes = {}) {
        this.tag = tag;
        this.attributes = attributes;
        this.dataset = {};
        for (const [key, value] of Object.entries(attributes)) {
            if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
        }
        this.hidden = 'hidden' in attributes;
        this.disabled = 'disabled' in attributes;
        this.style = {};
        this.textContent = '';
        this.handlers = {};
        this.classList = { toggle() {} };
    }
    addEventListener(type, listener) {
        (this.handlers[type] ||= []).push(listener);
    }
    dispatch(type) {
        for (const listener of this.handlers[type] || []) listener();
    }
    click() {
        assert.equal(this.disabled, false, `Disabled button: ${this.attributes.id || JSON.stringify(this.dataset)}`);
        this.dispatch('click');
    }
    setAttribute(key, value) { this.attributes[key] = value; }
    focus() {}
}

test('real UI flow calibrates, opens flight, changes SVG transform and stops on focus loss', async (t) => {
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
        querySelector: (selector) => elements.find((element) => selector.startsWith('.')
            ? element.attributes.class?.split(' ').includes(selector.slice(1)) : element.tag === selector),
        body: new Element('body'),
    });
    const win = new Element('window');
    Object.assign(win, { location: { search: '?lang=en&preview=true' }, matchMedia: () => ({ matches: false }), scrollTo() {} });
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
    await import('../assets/helicopter-ui.js');
    await new Promise(setImmediate);
    assert.equal(doc.querySelector('main').attributes['aria-busy'], 'false');
    assert.equal(get('flight-screen').hidden, false);
    assert.equal(get('calibration-screen').hidden, true);
    assert.equal(get('flight-status').textContent, 'Map preview');
    assert.equal(get('start-flight').hidden, true);
    assert.equal(get('stop-flight').hidden, true);
    assert.equal(socket, undefined);
    get('back-calibration').click();
    assert.equal(get('flight-screen').hidden, true);
    assert.equal(get('calibration-screen').hidden, false);
    get('preview-map').click();
    assert.equal(get('flight-screen').hidden, false);
    assert.equal(get('flight-status').textContent, 'Map preview');
    assert.equal(socket, undefined);
    get('back-calibration').click();
    assert.equal(queryAll('[data-mode="force"]').some((element) => element.dataset.action === 'hold'), false);
    get('connect-device').click();
    socket.onopen();
    await new Promise(setImmediate);

    function send(axis = 'X', angle = 0, adc = 1000) {
        now += 10;
        const imu = { quatW: Math.cos(angle / 2), quatX: 0, quatY: 0, quatZ: 0 };
        imu[`quat${axis}`] = Math.sin(angle / 2);
        socket.onmessage({ data: JSON.stringify({ kind: 'sample', hand: 'left', port: 'left',
            frame_id: now, sys_mono: now / 1000, adc: [0, adc, adc, adc, adc, adc], imu }) });
        for (const tick of intervals) tick();
        render();
    }
    const button = (mode, action) => queryAll(`[data-mode="${mode}"]`).find((element) => element.dataset.action === action);
    send();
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
    assert.match(get('flight-status').textContent, /squeeze above 30%/);
    for (let i = 0; i < 60; i++) send('X', 0, 1100);
    assert.match(get('flight-status').textContent, /Cargo attached/);
    const initialTransform = get('aircraft').attributes.transform;
    for (let i = 0; i < 30; i++) send('Y', 0.3, 1200);
    assert.notEqual(get('aircraft').attributes.transform, initialTransform);
    const movingTilt = Number(get('aircraft-body').attributes.transform.match(/^rotate\(([^ ]+)/)[1]);
    assert.ok(movingTilt > 0 && movingTilt <= 8);
    assert.match(get('flight-direction').textContent, /Right/);
    // Complete a real UI/input delivery, including the fixed window and filtered release.
    let frames = 0;
    const flightX = () => Number(get('aircraft').attributes.transform.match(/^translate\(([^ ]+)/)[1]);
    while (flightX() < 1402 && frames++ < 700) send('Y', 0.3, 1100);
    assert.ok(frames < 700);
    for (let i = 0; i < 250; i++) send('X', 0, 1100);
    assert.match(get('flight-status').textContent, /Release below 10%/);
    assert.equal(get('stabilization-progress').attributes['aria-valuenow'], '100');
    for (let i = 0; i < 70; i++) send('X', 0, 1000);
    assert.equal(get('flight-status').textContent, 'Delivered successfully.');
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
    assert.equal(get('flight-status').textContent, 'Stopped');
    get('back-calibration').click();
    assert.equal(get('flight-screen').hidden, true);
    assert.equal(get('calibration-screen').hidden, false);
    win.dispatch('pagehide');
    assert.equal(intervals.size, 0);
});
