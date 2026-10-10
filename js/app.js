/**
 * RehaPiano Game Application Entry Point
 *
 * Main controller that orchestrates the game lifecycle:
 * 1. Initialize services (streamer, health checker)
 * 2. Wait for device connections
 * 3. Run calibration
 * 4. Execute game loop
 * 5. Save results and cleanup
 *
 * @module app
 * @version 1.0.0
 *
 * MEDICAL DATA NOTICE:
 * This template handles medical rehabilitation data.
 * Ensure proper data handling and logging.
 */

import { DEV_MODE, SERVICES, parseConfig, FINGER_MAP } from './config.js';
import { StreamerClient, calibrate, triggerHaptic, startRecording, stopRecording } from './streamer.js';
import { SensorSample, HandState } from './data-model.js';
import { HealthChecker } from './health-checker.js';
import { GameEventsLogger } from './game-events.js';
import { i18n, t } from './translations.js';

// ============================================
// Game States
// ============================================

/**
 * Game state machine states.
 * @enum {string}
 */
const GameState = {
    INIT: 'init',
    CONNECTING: 'connecting',
    HEALTH_CHECK: 'health_check',
    CALIBRATING: 'calibrating',
    COUNTDOWN: 'countdown',
    RUNNING: 'running',
    PAUSED: 'paused',
    FINISHING: 'finishing',
    RESULTS: 'results',
    ERROR: 'error',
};

// ============================================
// Game Application Class
// ============================================

/**
 * Main game application controller.
 *
 * @example
 * const app = new GameApp();
 * await app.initialize();
 * await app.start();
 */
class GameApp {
    constructor() {
        // Configuration
        this.config = parseConfig();

        // Services
        this.streamer = new StreamerClient();
        this.healthChecker = new HealthChecker(this.streamer);
        this.events = new GameEventsLogger();

        // Hand state
        this.leftHand = new HandState('left');
        this.rightHand = new HandState('right');

        // Game state
        this.state = GameState.INIT;
        this.recordingId = null;

        // UI Elements (to be set by game implementation)
        this.ui = {
            status: null,
            countdown: null,
            game: null,
            results: null,
            debug: null,
        };

        // Game results (to be populated by game implementation)
        this.results = {
            score: 0,
            rounds: [],
            startTime: null,
            endTime: null,
        };

        // Callbacks (to be set by game implementation)
        this.callbacks = {
            onStateChange: null,
            onSample: null,
            onGameTick: null,
            onGameEnd: null,
        };

        // Internal state
        this._gameLoop = null;
        this._countdownTimer = null;
    }

    // ============================================
    // Initialization
    // ============================================

    /**
     * Initialize the application.
     * Sets up streamer connection and loads translations.
     */
    async initialize() {
        this._setState(GameState.INIT);

        if (DEV_MODE) {
            console.log('[APP] Initializing...');
            console.log('[APP] Config:', this.config);
        }

        // Set language
        i18n.setLanguage(this.config.language);

        // Load external translations
        await i18n.loadTranslations('./i18n');

        // Setup streamer event handlers
        this._setupStreamerHandlers();

        // Setup UI
        this._setupUI();

        if (DEV_MODE) {
            console.log('[APP] Initialization complete');
        }
    }

    /**
     * Setup streamer event handlers.
     */
    _setupStreamerHandlers() {
        // Handle connection events
        this.streamer.on('connect', () => {
            if (DEV_MODE) console.log('[APP] Streamer connected');
            this._updateStatus(t('health.streamer_ok'));
        });

        this.streamer.on('disconnect', () => {
            if (DEV_MODE) console.log('[APP] Streamer disconnected');
            this._updateStatus(t('health.streamer_fail'));

            // If game is running, pause it
            if (this.state === GameState.RUNNING) {
                this._setState(GameState.PAUSED);
            }
        });

        // Handle sample data
        this.streamer.on('sample', (raw) => {
            const sample = new SensorSample(raw);

            // Update hand state
            if (sample.isLeftHand()) {
                this.leftHand.update(sample);
            } else if (sample.isRightHand()) {
                this.rightHand.update(sample);
            }

            // Update event logger frame ID
            this.events.updateFrameId(sample.frameId);

            // Call game sample handler
            if (this.callbacks.onSample && this.state === GameState.RUNNING) {
                this.callbacks.onSample(sample);
            }

            // Update debug display
            this._updateDebug(sample);
        });

        // Handle device events
        this.streamer.on('identifier', (msg) => {
            if (DEV_MODE) {
                console.log('[APP] Device identified:', msg.hand, msg.uid_hex);
            }
        });

        this.streamer.on('device_removed', (msg) => {
            if (msg.port === this.leftHand.port) {
                this.leftHand.disconnect();
            } else if (msg.port === this.rightHand.port) {
                this.rightHand.disconnect();
            }
        });
    }

    /**
     * Setup UI elements.
     * Override this in game implementation to bind specific elements.
     */
    _setupUI() {
        // Default UI binding - override in game implementation
        this.ui.status = document.getElementById('status');
        this.ui.countdown = document.getElementById('countdown');
        this.ui.game = document.getElementById('game');
        this.ui.results = document.getElementById('results');
        this.ui.debug = document.getElementById('debug');

        // Setup exit button
        const exitBtn = document.getElementById('exit-btn');
        if (exitBtn) {
            exitBtn.addEventListener('click', () => this.exit());
        }

        // Show/hide debug based on mode
        if (this.ui.debug) {
            this.ui.debug.style.display = DEV_MODE ? 'block' : 'none';
        }
    }

    // ============================================
    // Game Lifecycle
    // ============================================

    /**
     * Start the game flow.
     * Connects to streamer, runs health check, calibration, then game.
     */
    async start() {
        try {
            // Connect to streamer
            this._setState(GameState.CONNECTING);
            this._updateStatus(t('game.connecting'));
            await this.streamer.connect();

            // Health check
            this._setState(GameState.HEALTH_CHECK);
            this._updateStatus(t('health.checking'));
            const health = await this.healthChecker.waitForReady(30000);

            if (!health.ready) {
                throw new Error(t('health.not_ready'));
            }

            // Start recording
            if (DEV_MODE) {
                console.log('[APP] Starting recording...');
            }
            try {
                const recording = await startRecording(
                    this.config.durationSeconds + 60, // Extra buffer
                    true,
                    `Game: ${this.config.gameId}`
                );
                this.recordingId = recording.recording_id;
            } catch (err) {
                console.warn('[APP] Recording start failed:', err.message);
            }

            // Calibration
            this._setState(GameState.CALIBRATING);
            this._updateStatus(t('game.calibrating'));
            await this._runCalibration();

            // Countdown
            await this._runCountdown();

            // Start game
            this._startGame();

        } catch (err) {
            console.error('[APP] Start error:', err);
            this._setState(GameState.ERROR);
            this._updateStatus(`${t('error')}: ${err.message}`);
        }
    }

    /**
     * Run calibration sequence.
     */
    async _runCalibration() {
        this.events.logGameState('calibration_start', {});

        try {
            await calibrate('all');

            // Wait for calibration to settle
            await this._delay(2000);

            this.events.logGameState('calibration_end', { success: true });

        } catch (err) {
            console.warn('[APP] Calibration failed:', err.message);
            this.events.logGameState('calibration_end', { success: false, error: err.message });
        }
    }

    /**
     * Run countdown before game starts.
     */
    async _runCountdown() {
        this._setState(GameState.COUNTDOWN);

        const seconds = this.config.countdownSeconds;

        for (let i = seconds; i > 0; i--) {
            this._updateStatus(t('game.countdown', { seconds: i }));
            this.events.logVisual('countdown', { seconds: i });

            // Show countdown in UI
            if (this.ui.countdown) {
                this.ui.countdown.textContent = i;
                this.ui.countdown.style.display = 'block';
            }

            await this._delay(1000);
        }

        // Hide countdown
        if (this.ui.countdown) {
            this.ui.countdown.style.display = 'none';
        }
    }

    /**
     * Start the main game loop.
     */
    _startGame() {
        this._setState(GameState.RUNNING);
        this._updateStatus(t('game.running'));

        // Start event logging
        this.events.start();

        // Record start time
        this.results.startTime = Date.now();

        // Log game start
        this.events.logGameState('game_start', {
            config: this.config,
            hands: {
                left: this.leftHand.connected,
                right: this.rightHand.connected,
            },
        });

        // Start game timer
        this._startGameTimer();

        // Show game UI
        if (this.ui.game) {
            this.ui.game.style.display = 'block';
        }

        if (DEV_MODE) {
            console.log('[APP] Game started');
        }
    }

    /**
     * Start game duration timer.
     */
    _startGameTimer() {
        const duration = this.config.durationSeconds * 1000;
        const startTime = Date.now();

        this._gameLoop = setInterval(() => {
            const elapsed = Date.now() - startTime;
            const remaining = Math.max(0, duration - elapsed);

            // Call game tick handler
            if (this.callbacks.onGameTick) {
                this.callbacks.onGameTick(elapsed, remaining);
            }

            // Check if time is up
            if (remaining <= 0) {
                this._endGame();
            }
        }, 100); // 10 Hz tick rate
    }

    /**
     * End the game.
     */
    _endGame() {
        if (this.state !== GameState.RUNNING) return;

        this._setState(GameState.FINISHING);

        // Stop game loop
        if (this._gameLoop) {
            clearInterval(this._gameLoop);
            this._gameLoop = null;
        }

        // Record end time
        this.results.endTime = Date.now();

        // Stop event logging
        this.events.stop();

        // Log game end
        this.events.logGameState('game_end', {
            duration_ms: this.results.endTime - this.results.startTime,
            score: this.results.score,
        });

        // Call game end handler
        if (this.callbacks.onGameEnd) {
            this.callbacks.onGameEnd(this.results);
        }

        // Save results
        this._saveResults();
    }

    /**
     * Save game results to main-app.
     */
    async _saveResults() {
        this._updateStatus(t('result.saving'));

        try {
            // Stop recording
            if (this.recordingId) {
                try {
                    await stopRecording();
                } catch (err) {
                    console.warn('[APP] Stop recording failed:', err.message);
                }
            }

            // Prepare result data
            const resultData = {
                game_id: this.config.gameId,
                player_number: this.config.playerNumber,
                config: this.config,
                results: this.results,
                events: this.events.export(),
                recording_id: this.recordingId,
                timestamp: new Date().toISOString(),
            };

            // Send to main-app
            const response = await fetch(
                SERVICES.mainApp.gameDataUrl(this.config.gameId),
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(resultData),
                }
            );

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            this._updateStatus(t('result.saved'));
            this._setState(GameState.RESULTS);

            // Show results UI
            this._showResults();

        } catch (err) {
            console.error('[APP] Save results error:', err);
            this._updateStatus(`${t('result.save_error')}: ${err.message}`);
        }
    }

    /**
     * Show results screen.
     * Override in game implementation for custom results display.
     */
    _showResults() {
        if (this.ui.game) {
            this.ui.game.style.display = 'none';
        }
        if (this.ui.results) {
            this.ui.results.style.display = 'block';
        }

        if (DEV_MODE) {
            console.log('[APP] Results:', this.results);
        }
    }

    // ============================================
    // Exit and Cleanup
    // ============================================

    /**
     * Exit the game.
     * Saves results and notifies main-app to close.
     */
    async exit() {
        if (DEV_MODE) {
            console.log('[APP] Exit requested');
        }

        // If game is running, end it first
        if (this.state === GameState.RUNNING) {
            this._endGame();
            await this._delay(500); // Wait for save to start
        }

        this._updateStatus(t('exit.saving'));

        try {
            // Stop recording if active
            if (this.recordingId) {
                try {
                    await stopRecording();
                } catch (err) {
                    console.warn('[APP] Stop recording failed:', err.message);
                }
            }

            // Notify main-app to stop game
            await fetch(
                SERVICES.mainApp.stopGameUrl(this.config.gameId),
                { method: 'POST' }
            );

        } catch (err) {
            console.error('[APP] Exit error:', err);
        }

        // Close browser tab (works if opened via window.open)
        try {
            window.close();
        } catch (err) {
            // If close fails, show message
            this._updateStatus('Zatvorte tuto kartu / Close this tab');
        }
    }

    // ============================================
    // State Management
    // ============================================

    /**
     * Set game state and notify listeners.
     * @param {GameState} newState - New state
     */
    _setState(newState) {
        const oldState = this.state;
        this.state = newState;

        if (DEV_MODE) {
            console.log(`[APP] State: ${oldState} → ${newState}`);
        }

        // Log state change
        if (this.events.active) {
            this.events.logGameState('state_change', {
                from: oldState,
                to: newState,
            });
        }

        // Notify callback
        if (this.callbacks.onStateChange) {
            this.callbacks.onStateChange(newState, oldState);
        }
    }

    // ============================================
    // UI Helpers
    // ============================================

    /**
     * Update status display.
     * @param {string} message - Status message
     */
    _updateStatus(message) {
        if (this.ui.status) {
            this.ui.status.textContent = message;
        }
    }

    /**
     * Update debug display with sample data.
     * @param {SensorSample} sample - Sensor sample
     */
    _updateDebug(sample) {
        if (!DEV_MODE || !this.ui.debug) return;

        const hand = sample.isLeftHand() ? 'L' : 'R';
        const forces = Object.values(sample.fingers).map(f => f.toFixed(0)).join(', ');
        const tilt = sample.getTilt();

        this.ui.debug.innerHTML = `
            <div>Hand: ${hand} | Frame: ${sample.frameId}</div>
            <div>Forces: [${forces}]</div>
            <div>Pitch: ${tilt.pitch.toFixed(1)}° | Roll: ${tilt.roll.toFixed(1)}°</div>
        `;
    }

    // ============================================
    // Utilities
    // ============================================

    /**
     * Delay execution.
     * @param {number} ms - Milliseconds to delay
     * @returns {Promise<void>}
     */
    _delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Get hand state by name.
     * @param {string} hand - 'left' or 'right'
     * @returns {HandState}
     */
    getHand(hand) {
        return hand === 'left' ? this.leftHand : this.rightHand;
    }

    /**
     * Trigger haptic feedback on specified hand/finger.
     * @param {string} hand - 'left' or 'right'
     * @param {number} fingerIndex - Finger config index (0-4)
     * @param {number} [pwm=180] - PWM intensity
     * @param {number} [duration=300] - Duration in ms
     */
    async triggerHaptic(hand, fingerIndex, pwm = 180, duration = 300) {
        const handDevice = hand === 'left'
            ? this.streamer.getDeviceByHand('left')
            : this.streamer.getDeviceByHand('right');

        if (!handDevice) {
            console.warn(`[APP] Cannot trigger haptic: ${hand} hand not connected`);
            return;
        }

        // Convert finger index to haptic index
        const hapticIndex = FINGER_MAP[fingerIndex]?.hapticIndex ?? 1;

        // Log haptic event
        this.events.logHaptic('vibration', {
            hand,
            finger: fingerIndex,
            haptic_index: hapticIndex,
            pwm,
            duration,
        });

        try {
            await triggerHaptic(handDevice.port, hapticIndex, pwm, duration);
        } catch (err) {
            console.warn('[APP] Haptic trigger failed:', err.message);
        }
    }
}

// ============================================
// Exports
// ============================================

export {
    GameState,
    GameApp,
};
