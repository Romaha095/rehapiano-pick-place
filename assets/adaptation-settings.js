/** User-agreed game difficulty bounds; these are game settings, not clinical limits. */
export const ADAPTATION_OPTIONS = Object.freeze({
    settings: Object.freeze({
        mode: 'device',
        force: Object.freeze({ min: 20, max: 80, step: 10 }),
        zone: Object.freeze({ min: 80, max: 160, step: 10 }),
    }),
});
