/**
 * RehaPiano Game Events Logger
 *
 * Logs game events (stimuli, responses, state changes) with timestamps for later analysis.
 * Events are synchronized with streamer frame IDs for correlation with sensor data recordings.
 *
 * @module game-events
 * @version 2.0.0
 *
 * Event Categories:
 * - visual_stimulus: Visual events (targets, animations, UI changes)
 * - audio_stimulus: Sound events (beeps, music, voice)
 * - haptic_stimulus: Vibration motor events
 * - user_input: Patient responses (finger presses, gestures)
 * - game_state: Game lifecycle and state changes
 * - device_event: Hardware connection and control events
 * - recording_event: Sensor data recording events
 * - system_event: Application and network events
 *
 * MEDICAL DATA NOTICE:
 * Event timing is critical for reaction time analysis and stimulus-response correlation.
 * Ensure accurate timestamps and frame IDs are recorded for all stimuli.
 *
 * @see EVENT_SCHEMA.md for complete event type reference
 */

import { DEV_MODE } from './config.js';

// ============================================
// Event Categories
// ============================================

/**
 * Valid event categories.
 * @enum {string}
 */
const EventCategory = {
    /** Visual stimuli and UI changes */
    VISUAL: 'visual_stimulus',

    /** Audio stimuli (beeps, music, voice) */
    AUDIO: 'audio_stimulus',

    /** Haptic/vibration stimuli */
    HAPTIC: 'haptic_stimulus',

    /** User input and responses */
    USER_INPUT: 'user_input',

    /** Game state and lifecycle */
    GAME_STATE: 'game_state',

    /** Device connection and control */
    DEVICE: 'device_event',

    /** Sensor data recording */
    RECORDING: 'recording_event',

    /** System and application events */
    SYSTEM: 'system_event',
};

// ============================================
// Predefined Event Types
// ============================================

/**
 * Predefined event types for each category.
 * Use these constants for consistency across games.
 * @enum {Object}
 */
const EventTypes = {
    // Visual Stimulus Types
    VISUAL: {
        TARGET_SHOWN: 'target_shown',
        TARGET_HIDDEN: 'target_hidden',
        TARGET_HIT: 'target_hit',
        TARGET_MISSED: 'target_missed',
        TARGET_MOVED: 'target_moved',
        FEEDBACK_SUCCESS: 'feedback_success',
        FEEDBACK_ERROR: 'feedback_error',
        FEEDBACK_WARNING: 'feedback_warning',
        SCREEN_TRANSITION: 'screen_transition',
        OVERLAY_SHOWN: 'overlay_shown',
        OVERLAY_HIDDEN: 'overlay_hidden',
        PROGRESS_UPDATED: 'progress_updated',
        SCORE_DISPLAYED: 'score_displayed',
        ANIMATION_START: 'animation_start',
        ANIMATION_END: 'animation_end',
        CUE_FINGER: 'cue_finger',
        CUE_HAND: 'cue_hand',
        CUE_DIRECTION: 'cue_direction',
        CUE_INSTRUCTION: 'cue_instruction',
        COLOR_CHANGE: 'color_change',
    },

    // Audio Stimulus Types
    AUDIO: {
        BEEP_START: 'beep_start',
        BEEP_SUCCESS: 'beep_success',
        BEEP_ERROR: 'beep_error',
        BEEP_WARNING: 'beep_warning',
        BEEP_TARGET: 'beep_target',
        BEEP_CUSTOM: 'beep_custom',
        MUSIC_START: 'music_start',
        MUSIC_STOP: 'music_stop',
        MUSIC_PAUSE: 'music_pause',
        MUSIC_RESUME: 'music_resume',
        VOICE_INSTRUCTION: 'voice_instruction',
        VOICE_COUNTDOWN: 'voice_countdown',
        VOICE_FEEDBACK: 'voice_feedback',
        SFX_CLICK: 'sfx_click',
        SFX_WHOOSH: 'sfx_whoosh',
        SFX_IMPACT: 'sfx_impact',
    },

    // Haptic Stimulus Types
    HAPTIC: {
        VIBRATION_CUE: 'vibration_cue',
        VIBRATION_TARGET: 'vibration_target',
        VIBRATION_ATTENTION: 'vibration_attention',
        VIBRATION_SUCCESS: 'vibration_success',
        VIBRATION_ERROR: 'vibration_error',
        VIBRATION_CONFIRM: 'vibration_confirm',
        VIBRATION_PULSE: 'vibration_pulse',
        VIBRATION_DOUBLE: 'vibration_double',
        VIBRATION_LONG: 'vibration_long',
        VIBRATION_PATTERN: 'vibration_pattern',
        CALIBRATION_VIBRATE: 'calibration_vibrate',
    },

    // User Input Types
    USER_INPUT: {
        FINGER_PRESS: 'finger_press',
        FINGER_RELEASE: 'finger_release',
        FINGER_HOLD_START: 'finger_hold_start',
        FINGER_HOLD_END: 'finger_hold_end',
        FINGER_FORCE_CHANGE: 'finger_force_change',
        HAND_TILT: 'hand_tilt',
        HAND_ROTATE: 'hand_rotate',
        HAND_SHAKE: 'hand_shake',
        HAND_STABLE: 'hand_stable',
        BUTTON_CLICK: 'button_click',
        RESPONSE_CORRECT: 'response_correct',
        RESPONSE_INCORRECT: 'response_incorrect',
        RESPONSE_TIMEOUT: 'response_timeout',
        RESPONSE_EARLY: 'response_early',
        GESTURE_DETECTED: 'gesture_detected',
        GESTURE_COMPLETED: 'gesture_completed',
    },

    // Game State Types
    GAME_STATE: {
        GAME_INIT: 'game_init',
        GAME_START: 'game_start',
        GAME_PAUSE: 'game_pause',
        GAME_RESUME: 'game_resume',
        GAME_END: 'game_end',
        GAME_ABORT: 'game_abort',
        GAME_ERROR: 'game_error',
        ROUND_START: 'round_start',
        ROUND_END: 'round_end',
        PHASE_CHANGE: 'phase_change',
        LEVEL_UP: 'level_up',
        LEVEL_DOWN: 'level_down',
        TIMER_START: 'timer_start',
        TIMER_TICK: 'timer_tick',
        TIMER_WARNING: 'timer_warning',
        TIMER_EXPIRED: 'timer_expired',
        PROGRESS_UPDATE: 'progress_update',
        MILESTONE_REACHED: 'milestone_reached',
        SCORE_UPDATE: 'score_update',
        STREAK_UPDATE: 'streak_update',
        CONFIG_LOADED: 'config_loaded',
        DIFFICULTY_CHANGED: 'difficulty_changed',
        CALIBRATION_START: 'calibration_start',
        CALIBRATION_STEP: 'calibration_step',
        CALIBRATION_COMPLETE: 'calibration_complete',
        CALIBRATION_FAILED: 'calibration_failed',
    },

    // Device Event Types
    DEVICE: {
        DEVICE_CONNECTED: 'device_connected',
        DEVICE_DISCONNECTED: 'device_disconnected',
        DEVICE_RECONNECTING: 'device_reconnecting',
        DEVICE_RECONNECTED: 'device_reconnected',
        STREAMER_CONNECTED: 'streamer_connected',
        STREAMER_DISCONNECTED: 'streamer_disconnected',
        STREAMER_ERROR: 'streamer_error',
        DEVICE_REBOOT: 'device_reboot',
        DEVICE_CALIBRATE: 'device_calibrate',
        DEVICE_RESET: 'device_reset',
        DEVICE_IDENTIFIED: 'device_identified',
        DEVICE_ERROR: 'device_error',
        DEVICE_CHECKSUM_FAIL: 'device_checksum_fail',
        DEVICE_TIMEOUT: 'device_timeout',
    },

    // Recording Event Types
    RECORDING: {
        RECORDING_START: 'recording_start',
        RECORDING_STOP: 'recording_stop',
        RECORDING_PAUSE: 'recording_pause',
        RECORDING_SAVED: 'recording_saved',
        RECORDING_ERROR: 'recording_error',
        RECORDING_ID_ASSIGNED: 'recording_id_assigned',
    },

    // System Event Types
    SYSTEM: {
        NETWORK_ONLINE: 'network_online',
        NETWORK_OFFLINE: 'network_offline',
        API_ERROR: 'api_error',
        APP_FOCUS: 'app_focus',
        APP_BLUR: 'app_blur',
        APP_VISIBLE: 'app_visible',
        APP_HIDDEN: 'app_hidden',
        ERROR_RUNTIME: 'error_runtime',
        ERROR_VALIDATION: 'error_validation',
        ERROR_UNKNOWN: 'error_unknown',
    },
};

// ============================================
// Game Event Class
// ============================================

/**
 * Represents a single game event.
 * @typedef {Object} GameEvent
 * @property {string} id - Unique event ID
 * @property {string} category - Event category (visual_stimulus, audio_stimulus, etc.)
 * @property {string} type - Specific event type
 * @property {number} timestamp_ms - Timestamp in milliseconds since game start
 * @property {number} frame_id - Approximate streamer frame ID
 * @property {number} system_time - System timestamp (Date.now())
 * @property {Object} data - Event-specific data
 */

// ============================================
// Game Events Logger Class
// ============================================

/**
 * Logs and manages game events for analysis.
 *
 * @example
 * const events = new GameEventsLogger();
 * events.start();
 *
 * // Log visual stimulus
 * events.logVisual('target_shown', { position: 'left', color: 'red' });
 *
 * // Log audio stimulus
 * events.logAudio('beep_played', { frequency: 440, duration: 200 });
 *
 * // Log haptic stimulus
 * events.logHaptic('vibration', { hand: 'left', finger: 1, pwm: 180 });
 *
 * // Get all events for saving
 * const allEvents = events.getEvents();
 */
class GameEventsLogger {
    /**
     * Create a GameEventsLogger.
     */
    constructor() {
        /** @type {GameEvent[]} All logged events */
        this.events = [];

        /** @type {number} Game start timestamp */
        this.startTime = 0;

        /** @type {boolean} Is logging active */
        this.active = false;

        /** @type {number} Event ID counter */
        this._eventCounter = 0;

        /** @type {number} Estimated frame rate (samples per second) */
        this._frameRate = 100;

        /** @type {number} Last known frame ID from streamer */
        this._lastFrameId = 0;

        /** @type {number} Timestamp of last frame ID update */
        this._lastFrameTime = 0;
    }

    /**
     * Start event logging.
     * Call this when the game starts.
     */
    start() {
        this.startTime = Date.now();
        this.active = true;
        this.events = [];
        this._eventCounter = 0;

        if (DEV_MODE) {
            console.log('[EVENTS] Logging started');
        }

        // Log game start event
        this.log(EventCategory.GAME_STATE, EventTypes.GAME_STATE.GAME_START, {});
    }

    /**
     * Stop event logging.
     * Call this when the game ends.
     */
    stop() {
        // Log game end event
        this.log(EventCategory.GAME_STATE, EventTypes.GAME_STATE.GAME_END, {
            total_events: this.events.length,
            duration_ms: this.getElapsedTime(),
        });

        this.active = false;

        if (DEV_MODE) {
            console.log(`[EVENTS] Logging stopped. Total events: ${this.events.length}`);
        }
    }

    /**
     * Update frame ID from streamer sample.
     * Call this on each sample to maintain frame synchronization.
     * @param {number} frameId - Frame ID from streamer (sys_mono * 100)
     */
    updateFrameId(frameId) {
        this._lastFrameId = frameId;
        this._lastFrameTime = Date.now();
    }

    /**
     * Get estimated current frame ID.
     * @returns {number} Estimated frame ID
     */
    _estimateFrameId() {
        if (this._lastFrameTime === 0) {
            // No frame data yet, estimate from start time
            return Math.floor((Date.now() - this.startTime) * this._frameRate / 1000);
        }

        // Estimate based on last known frame + elapsed time
        const elapsed = Date.now() - this._lastFrameTime;
        return this._lastFrameId + Math.floor(elapsed * this._frameRate / 1000);
    }

    /**
     * Get elapsed time since start in milliseconds.
     * @returns {number} Elapsed time in ms
     */
    getElapsedTime() {
        if (!this.startTime) return 0;
        return Date.now() - this.startTime;
    }

    /**
     * Log a generic event.
     * @param {string} category - Event category
     * @param {string} type - Event type
     * @param {Object} data - Event data
     * @returns {GameEvent} The logged event
     */
    log(category, type, data = {}) {
        if (!this.active && category !== EventCategory.GAME_STATE) {
            if (DEV_MODE) {
                console.warn('[EVENTS] Logging not active, event ignored:', type);
            }
            return null;
        }

        const event = {
            id: `evt_${++this._eventCounter}`,
            category,
            type,
            timestamp_ms: this.getElapsedTime(),
            frame_id: this._estimateFrameId(),
            system_time: Date.now(),
            data,
        };

        this.events.push(event);

        if (DEV_MODE) {
            console.log(`[EVENTS] ${category}/${type}:`, data);
        }

        return event;
    }

    // ============================================
    // Convenience Methods for Event Categories
    // ============================================

    /**
     * Log a visual stimulus event.
     * @param {string} type - Event type (e.g., 'target_shown', 'color_change')
     * @param {Object} data - Event data (e.g., position, color, size)
     * @returns {GameEvent}
     */
    logVisual(type, data = {}) {
        return this.log(EventCategory.VISUAL, type, data);
    }

    /**
     * Log an audio stimulus event.
     * @param {string} type - Event type (e.g., 'beep_played', 'music_start')
     * @param {Object} data - Event data (e.g., frequency, duration, volume)
     * @returns {GameEvent}
     */
    logAudio(type, data = {}) {
        return this.log(EventCategory.AUDIO, type, data);
    }

    /**
     * Log a haptic stimulus event.
     * @param {string} type - Event type (e.g., 'vibration', 'feedback')
     * @param {Object} data - Event data (e.g., hand, finger, pwm, duration)
     * @returns {GameEvent}
     */
    logHaptic(type, data = {}) {
        return this.log(EventCategory.HAPTIC, type, data);
    }

    /**
     * Log a user input event.
     * @param {string} type - Event type (e.g., 'button_press', 'response')
     * @param {Object} data - Event data
     * @returns {GameEvent}
     */
    logUserInput(type, data = {}) {
        return this.log(EventCategory.USER_INPUT, type, data);
    }

    /**
     * Log a game state change event.
     * @param {string} type - Event type (e.g., 'phase_change', 'round_start')
     * @param {Object} data - Event data
     * @returns {GameEvent}
     */
    logGameState(type, data = {}) {
        return this.log(EventCategory.GAME_STATE, type, data);
    }

    /**
     * Log a device event.
     * @param {string} type - Event type (e.g., 'device_connected', 'device_reboot')
     * @param {Object} data - Event data (e.g., hand, port, reason)
     * @returns {GameEvent}
     */
    logDevice(type, data = {}) {
        return this.log(EventCategory.DEVICE, type, data);
    }

    /**
     * Log a recording event.
     * @param {string} type - Event type (e.g., 'recording_start', 'recording_stop')
     * @param {Object} data - Event data (e.g., recording_id, duration)
     * @returns {GameEvent}
     */
    logRecording(type, data = {}) {
        return this.log(EventCategory.RECORDING, type, data);
    }

    /**
     * Log a system event.
     * @param {string} type - Event type (e.g., 'network_offline', 'error_runtime')
     * @param {Object} data - Event data
     * @returns {GameEvent}
     */
    logSystem(type, data = {}) {
        return this.log(EventCategory.SYSTEM, type, data);
    }

    // ============================================
    // Event Retrieval
    // ============================================

    /**
     * Get all logged events.
     * @returns {GameEvent[]}
     */
    getEvents() {
        return [...this.events];
    }

    /**
     * Get events by category.
     * @param {string} category - Event category
     * @returns {GameEvent[]}
     */
    getEventsByCategory(category) {
        return this.events.filter(e => e.category === category);
    }

    /**
     * Get events by type.
     * @param {string} type - Event type
     * @returns {GameEvent[]}
     */
    getEventsByType(type) {
        return this.events.filter(e => e.type === type);
    }

    /**
     * Get events in a time range.
     * @param {number} startMs - Start time in ms from game start
     * @param {number} endMs - End time in ms from game start
     * @returns {GameEvent[]}
     */
    getEventsInRange(startMs, endMs) {
        return this.events.filter(e =>
            e.timestamp_ms >= startMs && e.timestamp_ms <= endMs
        );
    }

    /**
     * Get the last event of a specific type.
     * @param {string} type - Event type
     * @returns {GameEvent|null}
     */
    getLastEventOfType(type) {
        for (let i = this.events.length - 1; i >= 0; i--) {
            if (this.events[i].type === type) {
                return this.events[i];
            }
        }
        return null;
    }

    /**
     * Get event count.
     * @returns {number}
     */
    getEventCount() {
        return this.events.length;
    }

    /**
     * Get event summary for saving with game results.
     * @returns {Object} Summary object
     */
    getSummary() {
        const categoryCounts = {};
        const typeCounts = {};

        for (const event of this.events) {
            categoryCounts[event.category] = (categoryCounts[event.category] || 0) + 1;
            typeCounts[event.type] = (typeCounts[event.type] || 0) + 1;
        }

        return {
            total_events: this.events.length,
            start_time: this.startTime,
            duration_ms: this.getElapsedTime(),
            categories: categoryCounts,
            types: typeCounts,
        };
    }

    /**
     * Export events in format suitable for saving.
     * Include with game results when sending to main-app.
     * @returns {Object} Export object
     */
    export() {
        return {
            game_events: this.events,
            summary: this.getSummary(),
        };
    }

    /**
     * Clear all events.
     */
    clear() {
        this.events = [];
        this._eventCounter = 0;
    }

    /**
     * Get reaction times between stimulus and response events.
     * @param {string} stimulusType - Stimulus event type to look for
     * @param {string} responseType - Response event type to look for
     * @returns {number[]} Array of reaction times in ms
     */
    getReactionTimes(stimulusType = 'target_shown', responseType = 'finger_press') {
        const reactionTimes = [];
        const stimuli = this.getEventsByType(stimulusType);

        for (const stimulus of stimuli) {
            // Find the next response after this stimulus
            const response = this.events.find(e =>
                e.type === responseType &&
                e.timestamp_ms > stimulus.timestamp_ms
            );

            if (response) {
                reactionTimes.push(response.timestamp_ms - stimulus.timestamp_ms);
            }
        }

        return reactionTimes;
    }
}

// ============================================
// Exports
// ============================================

export {
    EventCategory,
    EventTypes,
    GameEventsLogger,
};
