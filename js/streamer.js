/**
 * RehaPiano Streamer Client
 *
 * Handles WebSocket connection to the RehaPiano Streamer service.
 * Provides real-time sensor data from connected hand devices.
 *
 * @module streamer
 * @version 1.0.0
 *
 * WebSocket Message Types:
 * - device_added: New device connected
 * - device_removed: Device disconnected
 * - identifier: Device identification (UID, firmware, hand)
 * - sample: Sensor data (ADC, IMU) - ~100 Hz
 * - haptic: Haptic feedback event
 * - calibration: Calibration command sent
 * - reboot: Device reboot command sent
 *
 * MEDICAL DATA NOTICE:
 * This module handles real-time medical sensor data.
 * Ensure proper data handling and logging.
 */

import { SERVICES, DEV_MODE } from './config.js';

// ============================================
// Streamer Client Class
// ============================================

/**
 * WebSocket client for RehaPiano Streamer.
 *
 * @example
 * const streamer = new StreamerClient();
 * streamer.on('sample', (data) => console.log(data));
 * streamer.connect();
 */
class StreamerClient {
    /**
     * Create a new StreamerClient.
     * @param {string} [wsUrl] - WebSocket URL (defaults to SERVICES.streamer.wsUrl)
     */
    constructor(wsUrl = null) {
        this.wsUrl = wsUrl || SERVICES.streamer.wsUrl;
        this.ws = null;
        this.connected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 10;
        this.reconnectDelay = 1000;

        // Event listeners
        this._listeners = {
            connect: [],
            disconnect: [],
            error: [],
            sample: [],
            identifier: [],
            device_added: [],
            device_removed: [],
            haptic: [],
            calibration: [],
            reboot: [],
            message: [], // Raw message listener
        };

        // Device state
        this.devices = {};
    }

    /**
     * Register event listener.
     * @param {string} event - Event name
     * @param {Function} callback - Callback function
     */
    on(event, callback) {
        if (this._listeners[event]) {
            this._listeners[event].push(callback);
        } else {
            console.warn(`[STREAMER] Unknown event type: ${event}`);
        }
    }

    /**
     * Remove event listener.
     * @param {string} event - Event name
     * @param {Function} callback - Callback function to remove
     */
    off(event, callback) {
        if (this._listeners[event]) {
            this._listeners[event] = this._listeners[event].filter(cb => cb !== callback);
        }
    }

    /**
     * Emit event to all registered listeners.
     * @param {string} event - Event name
     * @param {*} data - Event data
     */
    _emit(event, data) {
        if (this._listeners[event]) {
            this._listeners[event].forEach(callback => {
                try {
                    callback(data);
                } catch (err) {
                    console.error(`[STREAMER] Error in ${event} listener:`, err);
                }
            });
        }
    }

    /**
     * Connect to the Streamer WebSocket.
     * @returns {Promise<void>} Resolves when connected
     */
    connect() {
        return new Promise((resolve, reject) => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                resolve();
                return;
            }

            if (DEV_MODE) {
                console.log(`[STREAMER] Connecting to ${this.wsUrl}...`);
            }

            this.ws = new WebSocket(this.wsUrl);

            this.ws.onopen = () => {
                this.connected = true;
                this.reconnectAttempts = 0;
                if (DEV_MODE) {
                    console.log('[STREAMER] Connected');
                }
                this._emit('connect', { url: this.wsUrl });
                resolve();
            };

            this.ws.onclose = (event) => {
                this.connected = false;
                if (DEV_MODE) {
                    console.log(`[STREAMER] Disconnected (code: ${event.code})`);
                }
                this._emit('disconnect', { code: event.code, reason: event.reason });
                this._tryReconnect();
            };

            this.ws.onerror = (error) => {
                console.error('[STREAMER] WebSocket error:', error);
                this._emit('error', error);
                if (!this.connected) {
                    reject(error);
                }
            };

            this.ws.onmessage = (event) => {
                this._handleMessage(event.data);
            };
        });
    }

    /**
     * Disconnect from the Streamer.
     */
    disconnect() {
        if (this.ws) {
            this.maxReconnectAttempts = 0; // Prevent reconnection
            this.ws.close();
            this.ws = null;
        }
    }

    /**
     * Handle incoming WebSocket message.
     * @param {string} data - Raw message data
     */
    _handleMessage(data) {
        try {
            const msg = JSON.parse(data);

            // Emit raw message
            this._emit('message', msg);

            // Handle by message type
            switch (msg.kind) {
                case 'sample':
                    this._handleSample(msg);
                    break;
                case 'identifier':
                    this._handleIdentifier(msg);
                    break;
                case 'device_added':
                    this._handleDeviceAdded(msg);
                    break;
                case 'device_removed':
                    this._handleDeviceRemoved(msg);
                    break;
                case 'haptic':
                    this._emit('haptic', msg);
                    break;
                case 'calibration':
                    this._emit('calibration', msg);
                    break;
                case 'reboot':
                    this._emit('reboot', msg);
                    break;
                default:
                    if (DEV_MODE) {
                        console.log(`[STREAMER] Unknown message kind: ${msg.kind}`);
                    }
            }
        } catch (err) {
            console.error('[STREAMER] Failed to parse message:', err);
        }
    }

    /**
     * Handle sample message (sensor data).
     * @param {Object} msg - Sample message
     */
    _handleSample(msg) {
        // Samples may be the first message containing the device identity.
        if (msg.port) {
            const handCode = msg.hand_code ?? msg.type;
            const hand = msg.hand === 'left' || msg.hand === 'right'
                ? msg.hand
                : handCode === 0x01 || handCode === 1
                    ? 'left'
                    : handCode === 0x81 || handCode === 129
                        ? 'right'
                        : null;
            const device = this.devices[msg.port] || { port: msg.port };

            Object.assign(device, {
                lastSample: msg,
                lastSeen: Date.now(),
                online: true,
            });

            if (hand) {
                Object.assign(device, {
                    uid: msg.uid,
                    uidHex: msg.uid_hex,
                    fw: msg.fw,
                    hand,
                    identified: true,
                });
            }

            this.devices[msg.port] = device;
        }

        this._emit('sample', msg);
    }

    /**
     * Handle identifier message (device identification).
     * @param {Object} msg - Identifier message
     */
    _handleIdentifier(msg) {
        if (msg.port) {
            this.devices[msg.port] = {
                ...this.devices[msg.port],
                uid: msg.uid,
                uidHex: msg.uid_hex,
                fw: msg.fw,
                hand: msg.hand || this._determineHand(msg.type),
                identified: true,
            };
        }

        this._emit('identifier', msg);
    }

    /**
     * Handle device_added message.
     * @param {Object} msg - Device added message
     */
    _handleDeviceAdded(msg) {
        if (msg.port) {
            this.devices[msg.port] = {
                port: msg.port,
                online: true,
                identified: false,
                lastSeen: Date.now(),
            };
        }

        this._emit('device_added', msg);
    }

    /**
     * Handle device_removed message.
     * @param {Object} msg - Device removed message
     */
    _handleDeviceRemoved(msg) {
        if (msg.port && this.devices[msg.port]) {
            delete this.devices[msg.port];
        }

        this._emit('device_removed', msg);
    }

    /**
     * Determine hand from type code.
     * @param {number} type - Type code (0x01=left, 0x81=right)
     * @returns {string} 'left' or 'right'
     */
    _determineHand(type) {
        return type === 0x81 || type === 129 ? 'right' : 'left';
    }

    /**
     * Try to reconnect after disconnection.
     */
    _tryReconnect() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('[STREAMER] Max reconnection attempts reached');
            return;
        }

        this.reconnectAttempts++;
        const delay = this.reconnectDelay * this.reconnectAttempts;

        if (DEV_MODE) {
            console.log(`[STREAMER] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
        }

        setTimeout(() => {
            this.connect().catch(() => {
                // Reconnection failed, will retry
            });
        }, delay);
    }

    // ============================================
    // Convenience Methods
    // ============================================

    /**
     * Get device by hand ('left' or 'right').
     * @param {string} hand - 'left' or 'right'
     * @returns {Object|null} Device info or null
     */
    getDeviceByHand(hand) {
        for (const port in this.devices) {
            if (this.devices[port].hand === hand) {
                return { port, ...this.devices[port] };
            }
        }
        return null;
    }

    /**
     * Check if a specific hand is connected.
     * @param {string} hand - 'left' or 'right'
     * @returns {boolean}
     */
    isHandConnected(hand) {
        const device = this.getDeviceByHand(hand);
        return device !== null && device.identified;
    }

    /**
     * Get connected hands.
     * @returns {{left: boolean, right: boolean}}
     */
    getConnectedHands() {
        return {
            left: this.isHandConnected('left'),
            right: this.isHandConnected('right'),
        };
    }
}

// ============================================
// Streamer HTTP API Functions
// ============================================

/**
 * Call calibration endpoint on streamer.
 * @param {string} [port='all'] - Device port or 'all'
 * @returns {Promise<Object>} API response
 */
async function calibrate(port = 'all') {
    const response = await fetch(`${SERVICES.streamer.httpUrl}/api/calibration`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ port }),
    });

    if (!response.ok) {
        throw new Error(`Calibration failed: ${response.status}`);
    }

    return response.json();
}

/**
 * Trigger haptic feedback.
 * @param {string} port - Device port (e.g., '/dev/cu.usbserial-1120')
 * @param {number} finger - Haptic finger index (0=thumb, 1=index, 2=middle, 3=ring, 4=little)
 * @param {number} [pwm=180] - PWM intensity (0-255)
 * @param {number} [durationMs=300] - Duration in milliseconds (max 3000)
 * @returns {Promise<Object>} API response
 */
async function triggerHaptic(port, finger, pwm = 180, durationMs = 300) {
    const response = await fetch(`${SERVICES.streamer.httpUrl}/api/haptic`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            port,
            finger,
            pwm,
            duration_ms: durationMs,
        }),
    });

    if (!response.ok) {
        throw new Error(`Haptic trigger failed: ${response.status}`);
    }

    return response.json();
}

/**
 * Start recording WebSocket stream.
 * @param {number} [durationSeconds=300] - Recording duration in seconds
 * @param {boolean} [compress=true] - Use gzip compression
 * @param {string} [notes=''] - Recording notes
 * @returns {Promise<Object>} Recording info including recording_id
 */
async function startRecording(durationSeconds = 300, compress = true, notes = '') {
    const response = await fetch(`${SERVICES.streamer.httpUrl}/api/ws-recording/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            duration_s: durationSeconds,
            compress,
            notes,
        }),
    });

    if (!response.ok) {
        const error = await response.json();
        throw new Error(`Start recording failed: ${error.error || response.status}`);
    }

    return response.json();
}

/**
 * Stop current recording.
 * @returns {Promise<Object>} Recording info
 */
async function stopRecording() {
    const response = await fetch(`${SERVICES.streamer.httpUrl}/api/ws-recording/stop`, {
        method: 'POST',
    });

    if (!response.ok) {
        const error = await response.json();
        throw new Error(`Stop recording failed: ${error.error || response.status}`);
    }

    return response.json();
}

/**
 * Get current recording status.
 * @returns {Promise<Object>} Recording status
 */
async function getRecordingStatus() {
    const response = await fetch(`${SERVICES.streamer.httpUrl}/api/ws-recording`);

    if (!response.ok) {
        throw new Error(`Get recording status failed: ${response.status}`);
    }

    return response.json();
}

// ============================================
// Exports
// ============================================

export {
    StreamerClient,
    calibrate,
    triggerHaptic,
    startRecording,
    stopRecording,
    getRecordingStatus,
};
