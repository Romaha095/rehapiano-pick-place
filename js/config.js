/**
 * RehaPiano App Configuration
 *
 * This module handles all configuration for the application including:
 * - URL parameters parsing
 * - Service endpoints (streamer, main-app)
 * - Finger mapping constants
 * - DEV/PROD mode settings
 *
 * @module config
 * @version 1.0.0
 *
 * MEDICAL DATA NOTICE:
 * This application handles medical rehabilitation data.
 * All data must be handled securely and in compliance with data protection regulations.
 */

// ============================================
// Environment Mode
// ============================================

/**
 * Check if running in development mode
 * Set via URL parameter: ?dev=true or ?mode=dev
 */
const urlParams = new URLSearchParams(window.location.search);
const DEV_MODE = urlParams.get('dev') === 'true' || urlParams.get('mode') === 'dev';
const PROD_MODE = !DEV_MODE;

// ============================================
// Service URLs (Hardcoded Convention)
// ============================================

/**
 * Service endpoints - these are fixed conventions for RehaPiano apps.
 * Games run in browser on host machine, so they use localhost.
 */
const SERVICES = {
    streamer: {
        host: 'localhost',
        port: 5555,
        get wsUrl() { return `ws://${this.host}:${this.port}/ws`; },
        get httpUrl() { return `http://${this.host}:${this.port}`; },
    },
    mainApp: {
        host: 'localhost',
        port: 8081,
        get baseUrl() { return `http://${this.host}:${this.port}`; },
        get healthUrl() { return `${this.baseUrl}/api/health`; },
        get gameDataUrl() { return (gameId) => `${this.baseUrl}/api/game-data/${gameId}`; },
        get stopGameUrl() { return (gameId) => `${this.baseUrl}/api/stop-game/${gameId}`; },
    }
};

// ============================================
// Finger Mapping Constants
// ============================================

/**
 * Finger mapping for ADC sensors and Haptic API.
 *
 * ADC Indices (from streamer WebSocket sample.adc array):
 *   adc[0] = dummy (always 0)
 *   adc[1] = little finger (malicek)
 *   adc[2] = ring finger (prstenik)
 *   adc[3] = middle finger (prostrednik)
 *   adc[4] = index finger (ukazovak)
 *   adc[5] = thumb (palec)
 *
 * Haptic API Indices (for POST /api/haptic):
 *   0 = thumb
 *   1 = index
 *   2 = middle
 *   3 = ring
 *   4 = little
 *
 * @type {Object.<number, {sk: string, en: string, adcIndex: number, hapticIndex: number}>}
 */
const FINGER_MAP = {
    0: { sk: 'MALICEK', en: 'little', adcIndex: 1, hapticIndex: 4 },
    1: { sk: 'PRSTENIK', en: 'ring', adcIndex: 2, hapticIndex: 3 },
    2: { sk: 'PROSTREDNIK', en: 'middle', adcIndex: 3, hapticIndex: 2 },
    3: { sk: 'UKAZOVAK', en: 'index', adcIndex: 4, hapticIndex: 1 },
    4: { sk: 'PALEC', en: 'thumb', adcIndex: 5, hapticIndex: 0 },
};

/**
 * Get finger info by config index (0-4)
 * @param {number} fingerIndex - Finger index from config (0=little, 4=thumb)
 * @returns {{sk: string, en: string, adcIndex: number, hapticIndex: number}}
 */
function getFingerInfo(fingerIndex) {
    return FINGER_MAP[fingerIndex] || FINGER_MAP[3]; // Default to index finger
}

// ============================================
// Application Configuration
// ============================================

/**
 * Parse application configuration from URL parameters.
 *
 * @param {Object} defaults - Default values for configuration
 * @returns {Object} Parsed configuration object
 *
 * Common URL parameters:
 * - game_id: Unique game identifier (required by main-app)
 * - player_number: Player number (1 or 2)
 * - finger: Finger index (0-4, default: 3=index)
 * - duration: Game duration in seconds
 * - dev: Enable dev mode (true/false)
 * - lang: Language code (sk/en)
 */
function parseConfig(defaults = {}) {
    const params = new URLSearchParams(window.location.search);

    return {
        // Game identification
        gameId: params.get('game_id') || defaults.gameId || 'unknown-game',
        playerNumber: parseInt(params.get('player_number') || defaults.playerNumber || '1'),

        // Finger selection
        finger: parseInt(params.get('finger') || defaults.finger || '3'),

        // Timing
        countdownSeconds: parseInt(params.get('countdown') || defaults.countdown || '3'),
        durationSeconds: parseInt(params.get('duration') || defaults.duration || '60'),

        // Language
        language: params.get('lang') || defaults.language || 'sk',

        // Mode
        devMode: DEV_MODE,

        // Service URLs (derived)
        streamerWsUrl: SERVICES.streamer.wsUrl,
        streamerHttpUrl: SERVICES.streamer.httpUrl,
        mainAppUrl: SERVICES.mainApp.baseUrl,

        // Custom parameters (app-specific)
        ...defaults.custom,
    };
}

// ============================================
// TODO: Manifesto Integration
// ============================================

/**
 * TODO: Manifesto loading is not yet implemented.
 *
 * The manifesto will contain game configuration from the doctor portal,
 * including parameters like:
 * - Number of repetitions/rounds
 * - Difficulty settings
 * - Target values
 * - Custom game parameters
 *
 * When implemented, this should:
 * 1. Fetch manifesto from main-app API
 * 2. Merge with URL parameters (URL takes precedence)
 * 3. Validate required fields
 */
async function loadManifesto(gameId) {
    console.warn('[CONFIG] Manifesto loading not yet implemented. Using URL parameters only.');
    console.warn('[CONFIG] TODO: Implement manifesto integration when API is defined.');
    return null;
}

// ============================================
// Exports
// ============================================

export {
    DEV_MODE,
    PROD_MODE,
    SERVICES,
    FINGER_MAP,
    getFingerInfo,
    parseConfig,
    loadManifesto,
};
