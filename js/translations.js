/**
 * RehaPiano Translations Module
 *
 * Handles internationalization (i18n) for game UI.
 * Supports Slovak (sk) and English (en) languages.
 *
 * @module translations
 * @version 1.0.0
 *
 * Usage:
 * - Load translations from JSON files in i18n/ folder
 * - Use t('key') function to get translated string
 * - Use t('key', {name: 'value'}) for interpolation
 */

import { DEV_MODE } from './config.js';

// ============================================
// Default Translations (Fallback)
// ============================================

/**
 * Default Slovak translations (embedded fallback).
 * Full translations should be loaded from i18n/sk.json
 */
const DEFAULT_SK = {
    // Common UI
    'loading': 'Nacitavam...',
    'error': 'Chyba',
    'ok': 'OK',
    'cancel': 'Zrusit',
    'start': 'Spustit',
    'stop': 'Zastavit',
    'exit': 'Ukoncit',
    'retry': 'Skusit znova',

    // Game states
    'game.connecting': 'Pripajam sa...',
    'game.calibrating': 'Kalibrujem...',
    'game.ready': 'Pripraveny',
    'game.countdown': 'Zacina o {seconds}...',
    'game.running': 'Hra bezi',
    'game.paused': 'Pozastavene',
    'game.finished': 'Dokoncene',
    'game.error': 'Chyba hry',

    // Health check
    'health.checking': 'Kontrolujem pripojenie...',
    'health.streamer_ok': 'Streamer pripojeny',
    'health.streamer_fail': 'Streamer nepripojeny',
    'health.left_hand_ok': 'Lava ruka pripojena',
    'health.left_hand_fail': 'Lava ruka nepripojena',
    'health.right_hand_ok': 'Prava ruka pripojena',
    'health.right_hand_fail': 'Prava ruka nepripojena',
    'health.main_app_ok': 'Main App pripojeny',
    'health.main_app_fail': 'Main App nepripojeny',
    'health.ready': 'System pripraveny',
    'health.not_ready': 'System nie je pripraveny',

    // Fingers
    'finger.thumb': 'Palec',
    'finger.index': 'Ukazovak',
    'finger.middle': 'Prostrednik',
    'finger.ring': 'Prstenik',
    'finger.little': 'Malicek',

    // Hands
    'hand.left': 'Lava ruka',
    'hand.right': 'Prava ruka',
    'hand.both': 'Obe ruky',

    // Instructions
    'instruction.press_finger': 'Stlacte prst {finger}',
    'instruction.hold': 'Drzat',
    'instruction.release': 'Pustit',
    'instruction.wait': 'Cakajte...',

    // Results
    'result.score': 'Skore',
    'result.time': 'Cas',
    'result.accuracy': 'Presnost',
    'result.reaction_time': 'Reakcny cas',
    'result.saving': 'Ukladam vysledky...',
    'result.saved': 'Vysledky ulozene',
    'result.save_error': 'Chyba pri ukladani',

    // Exit dialog
    'exit.confirm': 'Naozaj chcete ukoncit hru?',
    'exit.saving': 'Ukladam a ukoncujem...',
};

/**
 * Default English translations (embedded fallback).
 * Full translations should be loaded from i18n/en.json
 */
const DEFAULT_EN = {
    // Common UI
    'loading': 'Loading...',
    'error': 'Error',
    'ok': 'OK',
    'cancel': 'Cancel',
    'start': 'Start',
    'stop': 'Stop',
    'exit': 'Exit',
    'retry': 'Retry',

    // Game states
    'game.connecting': 'Connecting...',
    'game.calibrating': 'Calibrating...',
    'game.ready': 'Ready',
    'game.countdown': 'Starting in {seconds}...',
    'game.running': 'Game running',
    'game.paused': 'Paused',
    'game.finished': 'Finished',
    'game.error': 'Game error',

    // Health check
    'health.checking': 'Checking connection...',
    'health.streamer_ok': 'Streamer connected',
    'health.streamer_fail': 'Streamer not connected',
    'health.left_hand_ok': 'Left hand connected',
    'health.left_hand_fail': 'Left hand not connected',
    'health.right_hand_ok': 'Right hand connected',
    'health.right_hand_fail': 'Right hand not connected',
    'health.main_app_ok': 'Main App connected',
    'health.main_app_fail': 'Main App not connected',
    'health.ready': 'System ready',
    'health.not_ready': 'System not ready',

    // Fingers
    'finger.thumb': 'Thumb',
    'finger.index': 'Index',
    'finger.middle': 'Middle',
    'finger.ring': 'Ring',
    'finger.little': 'Little',

    // Hands
    'hand.left': 'Left hand',
    'hand.right': 'Right hand',
    'hand.both': 'Both hands',

    // Instructions
    'instruction.press_finger': 'Press {finger} finger',
    'instruction.hold': 'Hold',
    'instruction.release': 'Release',
    'instruction.wait': 'Wait...',

    // Results
    'result.score': 'Score',
    'result.time': 'Time',
    'result.accuracy': 'Accuracy',
    'result.reaction_time': 'Reaction time',
    'result.saving': 'Saving results...',
    'result.saved': 'Results saved',
    'result.save_error': 'Error saving results',

    // Exit dialog
    'exit.confirm': 'Are you sure you want to exit?',
    'exit.saving': 'Saving and exiting...',
};

// ============================================
// Translation Manager Class
// ============================================

/**
 * Manages translations and provides t() function.
 */
class TranslationManager {
    constructor() {
        /** @type {string} Current language code */
        this.currentLang = 'sk';

        /** @type {Object} Loaded translations by language */
        this.translations = {
            sk: { ...DEFAULT_SK },
            en: { ...DEFAULT_EN },
        };

        /** @type {boolean} Are external translations loaded */
        this.loaded = false;
    }

    /**
     * Set current language.
     * @param {string} lang - Language code ('sk' or 'en')
     */
    setLanguage(lang) {
        if (this.translations[lang]) {
            this.currentLang = lang;
            if (DEV_MODE) {
                console.log(`[I18N] Language set to: ${lang}`);
            }
        } else {
            console.warn(`[I18N] Unknown language: ${lang}, using 'sk'`);
            this.currentLang = 'sk';
        }
    }

    /**
     * Load translations from external JSON files.
     * @param {string} basePath - Base path to i18n folder (default: './i18n')
     * @returns {Promise<void>}
     */
    async loadTranslations(basePath = './i18n') {
        const languages = ['sk', 'en'];

        for (const lang of languages) {
            try {
                const response = await fetch(`${basePath}/${lang}.json`);
                if (response.ok) {
                    const data = await response.json();
                    this.translations[lang] = {
                        ...this.translations[lang],
                        ...data,
                    };
                    if (DEV_MODE) {
                        console.log(`[I18N] Loaded ${lang}.json (${Object.keys(data).length} keys)`);
                    }
                }
            } catch (err) {
                if (DEV_MODE) {
                    console.warn(`[I18N] Could not load ${lang}.json, using defaults`);
                }
            }
        }

        this.loaded = true;
    }

    /**
     * Get translated string.
     * @param {string} key - Translation key (e.g., 'game.ready')
     * @param {Object} [params] - Interpolation parameters
     * @returns {string} Translated string or key if not found
     */
    t(key, params = {}) {
        let text = this.translations[this.currentLang]?.[key];

        if (!text) {
            // Fallback to Slovak
            text = this.translations.sk?.[key];
        }

        if (!text) {
            if (DEV_MODE) {
                console.warn(`[I18N] Missing translation: ${key}`);
            }
            return key;
        }

        // Interpolate parameters
        for (const [param, value] of Object.entries(params)) {
            text = text.replace(new RegExp(`\\{${param}\\}`, 'g'), value);
        }

        return text;
    }

    /**
     * Get all translations for current language.
     * @returns {Object} All translations
     */
    getAll() {
        return { ...this.translations[this.currentLang] };
    }

    /**
     * Add custom translations (for game-specific keys).
     * @param {string} lang - Language code
     * @param {Object} translations - Key-value pairs
     */
    addTranslations(lang, translations) {
        if (this.translations[lang]) {
            this.translations[lang] = {
                ...this.translations[lang],
                ...translations,
            };
        }
    }
}

// ============================================
// Global Instance and Helper
// ============================================

/**
 * Global translation manager instance.
 */
const i18n = new TranslationManager();

/**
 * Translate a key with optional parameters.
 * Shorthand for i18n.t()
 *
 * @param {string} key - Translation key
 * @param {Object} [params] - Interpolation parameters
 * @returns {string} Translated string
 *
 * @example
 * t('game.ready') // "Pripraveny" or "Ready"
 * t('game.countdown', { seconds: 3 }) // "Zacina o 3..."
 */
function t(key, params = {}) {
    return i18n.t(key, params);
}

// ============================================
// Exports
// ============================================

export {
    TranslationManager,
    i18n,
    t,
    DEFAULT_SK,
    DEFAULT_EN,
};
