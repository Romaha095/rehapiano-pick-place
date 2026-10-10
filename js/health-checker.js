/**
 * RehaPiano Health Checker
 *
 * Monitors connection status of all required services:
 * - Streamer WebSocket
 * - Left hand device
 * - Right hand device
 * - Main App API
 *
 * Provides unified health status for game readiness checks.
 *
 * @module health-checker
 * @version 1.0.0
 *
 * MEDICAL DATA NOTICE:
 * Games should not start without proper device connections.
 * This ensures data quality and patient safety.
 */

import { SERVICES, DEV_MODE } from './config.js';

// ============================================
// Health Status Class
// ============================================

/**
 * Health status result.
 * @typedef {Object} HealthStatus
 * @property {boolean} ready - All required checks passed
 * @property {Object} services - Individual service status
 * @property {string[]} errors - List of error messages
 * @property {string[]} warnings - List of warning messages
 */

/**
 * Health Checker for monitoring service connectivity.
 *
 * @example
 * const checker = new HealthChecker(streamer);
 * const status = await checker.checkAll();
 * if (status.ready) {
 *     startGame();
 * }
 */
class HealthChecker {
    /**
     * Create a HealthChecker.
     * @param {StreamerClient} streamerClient - StreamerClient instance
     * @param {Object} [options] - Configuration options
     * @param {boolean} [options.requireBothHands=false] - Require both hands to be connected
     * @param {boolean} [options.requireMainApp=true] - Require main-app to be available
     */
    constructor(streamerClient, options = {}) {
        this.streamer = streamerClient;
        this.options = {
            requireBothHands: options.requireBothHands || false,
            requireMainApp: options.requireMainApp !== undefined
                ? options.requireMainApp
                : !DEV_MODE,
        };

        // Cached status
        this._lastStatus = null;
        this._statusTimestamp = 0;
        this._statusCacheDuration = 1000; // 1 second cache
    }

    /**
     * Check all services and return health status.
     * @param {boolean} [useCache=false] - Use cached status if available
     * @returns {Promise<HealthStatus>} Health status result
     */
    async checkAll(useCache = false) {
        // Return cached status if valid
        if (useCache && this._lastStatus && Date.now() - this._statusTimestamp < this._statusCacheDuration) {
            return this._lastStatus;
        }

        const status = {
            ready: true,
            services: {
                streamer: { connected: false, message: '' },
                leftHand: { connected: false, message: '' },
                rightHand: { connected: false, message: '' },
                mainApp: { connected: false, message: '' },
            },
            errors: [],
            warnings: [],
        };

        // Check streamer
        status.services.streamer = this._checkStreamer();
        if (!status.services.streamer.connected) {
            status.ready = false;
            status.errors.push(status.services.streamer.message);
        }

        // Check hands
        const handsStatus = this._checkHands();
        status.services.leftHand = handsStatus.left;
        status.services.rightHand = handsStatus.right;

        if (this.options.requireBothHands) {
            if (!handsStatus.left.connected || !handsStatus.right.connected) {
                status.ready = false;
                if (!handsStatus.left.connected) {
                    status.errors.push(handsStatus.left.message);
                }
                if (!handsStatus.right.connected) {
                    status.errors.push(handsStatus.right.message);
                }
            }
        } else {
            // At least one hand required
            if (!handsStatus.left.connected && !handsStatus.right.connected) {
                status.ready = false;
                status.errors.push('Ziadna ruka nie je pripojena / No hand connected');
            } else if (!handsStatus.left.connected || !handsStatus.right.connected) {
                const missing = !handsStatus.left.connected ? 'lava/left' : 'prava/right';
                status.warnings.push(`${missing} ruka nie je pripojena / ${missing} hand not connected`);
            }
        }

        // Check main-app
        if (this.options.requireMainApp) {
            status.services.mainApp = await this._checkMainApp();
            if (!status.services.mainApp.connected) {
                status.ready = false;
                status.errors.push(status.services.mainApp.message);
            }
        }

        // Cache status
        this._lastStatus = status;
        this._statusTimestamp = Date.now();

        if (DEV_MODE) {
            console.log('[HEALTH] Status:', status);
        }

        return status;
    }

    /**
     * Check streamer connection.
     * @returns {{connected: boolean, message: string}}
     */
    _checkStreamer() {
        if (this.streamer && this.streamer.connected) {
            return { connected: true, message: 'Streamer pripojeny / Streamer connected' };
        }
        return { connected: false, message: 'Streamer nepripojeny / Streamer not connected' };
    }

    /**
     * Check hand device connections.
     * @returns {{left: {connected: boolean, message: string}, right: {connected: boolean, message: string}}}
     */
    _checkHands() {
        const result = {
            left: { connected: false, message: 'Lava ruka nepripojena / Left hand not connected' },
            right: { connected: false, message: 'Prava ruka nepripojena / Right hand not connected' },
        };

        if (!this.streamer) return result;

        const hands = this.streamer.getConnectedHands();

        if (hands.left) {
            result.left = { connected: true, message: 'Lava ruka pripojena / Left hand connected' };
        }
        if (hands.right) {
            result.right = { connected: true, message: 'Prava ruka pripojena / Right hand connected' };
        }

        return result;
    }

    /**
     * Check main-app API availability.
     * @returns {Promise<{connected: boolean, message: string}>}
     */
    async _checkMainApp() {
        try {
            const response = await fetch(SERVICES.mainApp.healthUrl, {
                method: 'GET',
                signal: AbortSignal.timeout(3000), // 3 second timeout
            });

            if (response.ok) {
                const data = await response.json();
                return {
                    connected: true,
                    message: `Main App pripojeny / Main App connected (docker: ${data.docker})`,
                };
            }

            return {
                connected: false,
                message: `Main App nedostupny / Main App unavailable (${response.status})`,
            };
        } catch (err) {
            return {
                connected: false,
                message: `Main App nedostupny / Main App unavailable (${err.message})`,
            };
        }
    }

    /**
     * Quick check if system is ready (uses cache).
     * @returns {Promise<boolean>}
     */
    async isReady() {
        const status = await this.checkAll(true);
        return status.ready;
    }

    /**
     * Wait until system is ready.
     * @param {number} [timeout=30000] - Maximum wait time in milliseconds
     * @param {number} [interval=500] - Check interval in milliseconds
     * @returns {Promise<HealthStatus>} Final health status
     * @throws {Error} If timeout reached
     */
    async waitForReady(timeout = 30000, interval = 500) {
        const startTime = Date.now();

        while (Date.now() - startTime < timeout) {
            const status = await this.checkAll(false);
            if (status.ready) {
                return status;
            }

            if (DEV_MODE) {
                console.log(`[HEALTH] Waiting for ready... Errors: ${status.errors.join(', ')}`);
            }

            await new Promise(resolve => setTimeout(resolve, interval));
        }

        const finalStatus = await this.checkAll(false);
        throw new Error(`Health check timeout. Status: ${JSON.stringify(finalStatus.errors)}`);
    }
}

// ============================================
// Exports
// ============================================

export { HealthChecker };
