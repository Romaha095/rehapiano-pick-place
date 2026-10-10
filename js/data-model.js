/**
 * RehaPiano Sensor Data Types (SDT)
 *
 * Provides structured access to sensor data from the RehaPiano streamer.
 * Converts raw WebSocket sample messages into easy-to-use objects.
 *
 * @module data-model
 * @version 1.0.0
 *
 * Data Flow:
 * Streamer WS sample → SensorSample → Access via getters
 *
 * MEDICAL DATA NOTICE:
 * This module handles medical sensor data.
 * Ensure proper data handling and logging for analysis.
 */

import { FINGER_MAP } from './config.js';

// ============================================
// Sensor Sample Class
// ============================================

/**
 * Structured representation of a sensor sample from RehaPiano device.
 *
 * @example
 * streamer.on('sample', (raw) => {
 *     const sample = new SensorSample(raw);
 *     console.log(sample.getFingerForce('index')); // Force on index finger
 *     console.log(sample.imu.pitch); // IMU pitch angle
 * });
 */
class SensorSample {
    /**
     * Create a SensorSample from raw WebSocket message.
     * @param {Object} raw - Raw sample message from streamer
     */
    constructor(raw) {
        this.raw = raw;
        this._parseTimestamps(raw);
        this._parseAdc(raw.adc);
        this._parseImu(raw.imu);
        this._parseDevice(raw);
    }

    /**
     * Parse timestamp fields.
     * @param {Object} raw - Raw message
     */
    _parseTimestamps(raw) {
        /** @type {number} Device timestamp */
        this.timestamp = raw.ts;

        /** @type {number} System timestamp (server) */
        this.systemTimestamp = raw.sys_ts;

        /** @type {number} Monotonic timestamp (server) */
        this.monoTimestamp = raw.sys_mono;

        /** @type {number} Frame sequence number (if available) */
        this.frameId = raw.frame_id || Math.floor(this.monoTimestamp * 100);
    }

    /**
     * Parse ADC (tensometer) values.
     * ADC array: [dummy, little, ring, middle, index, thumb]
     * @param {number[]} adc - Raw ADC array from sample
     */
    _parseAdc(adc) {
        /**
         * Force values for each finger (after normalization).
         * Access via this.fingers or getFingerForce() method.
         * @type {{little: number, ring: number, middle: number, index: number, thumb: number}}
         */
        this.fingers = {
            little: adc[1] || 0,
            ring: adc[2] || 0,
            middle: adc[3] || 0,
            index: adc[4] || 0,
            thumb: adc[5] || 0,
        };

        /** @type {number[]} Raw ADC array */
        this.rawAdc = adc;
    }

    /**
     * Parse IMU (Inertial Measurement Unit) values.
     * Values are pre-normalized by the streamer.
     * @param {Object} imu - Raw IMU object from sample
     */
    _parseImu(imu) {
        /**
         * IMU data with all sensor readings.
         * @type {Object}
         */
        this.imu = {
            // Linear acceleration (gravity compensated) in m/s^2
            linearAcceleration: {
                x: (imu.linAccX || 0) / 100,
                y: (imu.linAccY || 0) / 100,
                z: (imu.linAccZ || 0) / 100,
            },

            // Euler angles in degrees
            euler: {
                pitch: (imu.pitch || 0) / 16,
                roll: (imu.roll || 0) / 16,
                yaw: (imu.yaw || 0) / 16,
            },

            // Angular velocity in degrees/second
            gyroscope: {
                x: (imu.gyroX || 0) / 16,
                y: (imu.gyroY || 0) / 16,
                z: (imu.gyroZ || 0) / 16,
            },

            // Gravity vector in m/s^2
            gravity: {
                x: (imu.gravX || 0) / 100,
                y: (imu.gravY || 0) / 100,
                z: (imu.gravZ || 0) / 100,
            },

            // Magnetic field in microTesla
            magnetometer: {
                x: (imu.magX || 0) / 16,
                y: (imu.magY || 0) / 16,
                z: (imu.magZ || 0) / 16,
            },

            // Quaternion (normalized rotation)
            quaternion: {
                w: (imu.quatW || 0) / 16384,
                x: (imu.quatX || 0) / 16384,
                y: (imu.quatY || 0) / 16384,
                z: (imu.quatZ || 0) / 16384,
            },

            // Temperature in Celsius
            temperature: imu.temp || 0,
        };

        /** @type {Object} Raw IMU object */
        this.rawImu = imu;
    }

    /**
     * Parse device information.
     * @param {Object} raw - Raw message
     */
    _parseDevice(raw) {
        /** @type {string} Serial port path */
        this.port = raw.port;

        /** @type {number} Device UID */
        this.uid = raw.uid;

        /** @type {string} Device UID in hex format */
        this.uidHex = raw.uid_hex;

        /** @type {number} Firmware version */
        this.firmware = raw.fw;

        /** @type {string} Hand identifier ('left' or 'right') */
        this.hand = raw.hand;

        /** @type {number} Hand code (0x01=left, 0x81=right) */
        this.handCode = raw.hand_code || raw.type;
    }

    // ============================================
    // Convenience Methods
    // ============================================

    /**
     * Get force value for a specific finger.
     * @param {string|number} finger - Finger name ('little', 'ring', 'middle', 'index', 'thumb') or index (0-4)
     * @returns {number} Force value
     */
    getFingerForce(finger) {
        if (typeof finger === 'number') {
            // Convert index to name
            const info = FINGER_MAP[finger];
            finger = info ? info.en : 'index';
        }
        return this.fingers[finger] || 0;
    }

    /**
     * Get ADC index for a specific finger.
     * @param {string|number} finger - Finger name or config index
     * @returns {number} ADC array index (1-5)
     */
    getAdcIndex(finger) {
        if (typeof finger === 'number') {
            return FINGER_MAP[finger]?.adcIndex || 4;
        }
        // Find by name
        for (const key in FINGER_MAP) {
            if (FINGER_MAP[key].en === finger) {
                return FINGER_MAP[key].adcIndex;
            }
        }
        return 4; // Default to index finger
    }

    /**
     * Get the total force across all fingers.
     * @returns {number} Sum of all finger forces
     */
    getTotalForce() {
        return Object.values(this.fingers).reduce((sum, val) => sum + Math.abs(val), 0);
    }

    /**
     * Check if this is a left hand sample.
     * @returns {boolean}
     */
    isLeftHand() {
        return this.hand === 'left' || this.handCode === 0x01 || this.handCode === 1;
    }

    /**
     * Check if this is a right hand sample.
     * @returns {boolean}
     */
    isRightHand() {
        return this.hand === 'right' || this.handCode === 0x81 || this.handCode === 129;
    }

    /**
     * Get device tilt (pitch and roll).
     * Useful for balance/orientation games.
     * @returns {{pitch: number, roll: number}}
     */
    getTilt() {
        return {
            pitch: this.imu.euler.pitch,
            roll: this.imu.euler.roll,
        };
    }

    /**
     * Get device rotation (yaw/heading).
     * Useful for compass-based features.
     * @returns {number} Yaw angle in degrees (0-360)
     */
    getHeading() {
        return this.imu.euler.yaw;
    }
}

// ============================================
// Hand State Class
// ============================================

/**
 * Tracks state of a connected hand device.
 * Maintains history and provides statistics.
 */
class HandState {
    /**
     * Create a HandState for tracking hand data.
     * @param {string} hand - 'left' or 'right'
     * @param {number} [historySize=100] - Number of samples to keep in history
     */
    constructor(hand, historySize = 100) {
        this.hand = hand;
        this.historySize = historySize;

        /** @type {boolean} Is hand connected */
        this.connected = false;

        /** @type {string|null} Serial port path */
        this.port = null;

        /** @type {SensorSample|null} Latest sample */
        this.lastSample = null;

        /** @type {SensorSample[]} Sample history */
        this.history = [];

        /** @type {Object} Running statistics */
        this.stats = {
            maxForce: {},
            minForce: {},
            sampleCount: 0,
        };

        // Initialize finger stats
        for (const finger of ['little', 'ring', 'middle', 'index', 'thumb']) {
            this.stats.maxForce[finger] = 0;
            this.stats.minForce[finger] = 0;
        }
    }

    /**
     * Update state with new sample.
     * @param {SensorSample} sample - New sensor sample
     */
    update(sample) {
        this.lastSample = sample;
        this.connected = true;
        this.port = sample.port;

        // Update history
        this.history.push(sample);
        if (this.history.length > this.historySize) {
            this.history.shift();
        }

        // Update statistics
        this.stats.sampleCount++;
        for (const finger of ['little', 'ring', 'middle', 'index', 'thumb']) {
            const force = sample.fingers[finger];
            if (force > this.stats.maxForce[finger]) {
                this.stats.maxForce[finger] = force;
            }
            if (force < this.stats.minForce[finger]) {
                this.stats.minForce[finger] = force;
            }
        }
    }

    /**
     * Get current force for a finger.
     * @param {string} finger - Finger name
     * @returns {number} Current force value
     */
    getForce(finger) {
        return this.lastSample?.fingers[finger] || 0;
    }

    /**
     * Get average force over recent history.
     * @param {string} finger - Finger name
     * @param {number} [samples=10] - Number of recent samples to average
     * @returns {number} Average force
     */
    getAverageForce(finger, samples = 10) {
        const recent = this.history.slice(-samples);
        if (recent.length === 0) return 0;

        const sum = recent.reduce((acc, s) => acc + (s.fingers[finger] || 0), 0);
        return sum / recent.length;
    }

    /**
     * Reset statistics.
     */
    resetStats() {
        for (const finger of ['little', 'ring', 'middle', 'index', 'thumb']) {
            this.stats.maxForce[finger] = 0;
            this.stats.minForce[finger] = 0;
        }
        this.stats.sampleCount = 0;
    }

    /**
     * Clear history.
     */
    clearHistory() {
        this.history = [];
    }

    /**
     * Mark as disconnected.
     */
    disconnect() {
        this.connected = false;
        this.port = null;
    }
}

// ============================================
// Exports
// ============================================

export {
    SensorSample,
    HandState,
};
