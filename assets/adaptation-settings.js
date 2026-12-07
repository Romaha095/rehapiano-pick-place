/** User-agreed game difficulty bounds; these are game settings, not clinical limits. */
export const ADAPTATION_OPTIONS = Object.freeze({
    settings: Object.freeze({
        mode: 'device',
        force: Object.freeze({ min: 20, max: 80, step: 10 }),
        zone: Object.freeze({ min: 80, max: 160, step: 10 }),
    }),
});

export const ROUTE_ADAPTATION_OPTIONS = Object.freeze({ routeOnly: true });
export const COMBINED_ADAPTATION_OPTIONS = Object.freeze({ ...ADAPTATION_OPTIONS, combined: true });

export const ROUTE_ADAPTATION_RULES = Object.freeze({
    easeRouteBelow: 70, hardenFitAbove: 85, hardenRouteAt: 85, hardenCollisionAt: 85,
    minimumCandidateFit: 70, minimumHarderRoute: 70, minimumCandidateCompletions: 2,
    qualityTieRange: 10,
});

export const COMBINED_ADAPTATION_RULES = Object.freeze({
    easeBelow: 70, masteryAt: 85, hardenFitAbove: 85, minimumEvidence: 2,
    qualityTieRange: 10, minimumHarderDeliveries: 2,
});
