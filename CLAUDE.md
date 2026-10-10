# CLAUDE.md - AI Assistant Instructions for RehaPiano Game Development

> **Purpose**: This file provides comprehensive guidance to AI assistants (Claude, GPT, Copilot, etc.) when developing rehabilitation games for the RehaPiano platform.

---

## Quick Reference: Key Files

| File | Purpose | Read When |
|------|---------|-----------|
| `APP_DESCRIPTION.md` | Game specification template | Starting new game, understanding requirements |
| `DEVELOPER_GUIDE.md` | Complete technical documentation | API endpoints, architecture, data structures |
| `EVENT_SCHEMA.md` | Event types and categories | Implementing event logging |
| `game-config.yaml` | Game parameters definition | Configuring game settings |
| `README.md` | Quick start guide | First-time setup |

---

## System Architecture Understanding

Before writing any code, understand the system:

```
USER DEVICE                    EDGE SERVICES                      YOUR GAME
┌─────────────┐               ┌──────────────┐                  ┌──────────────┐
│ RehaPiano   │───USB 1Mb────►│ Streamer     │──WebSocket──────►│ Web Game    │
│ Hardware    │               │ :5555        │  ~100Hz samples  │ (This Code) │
│ 5x Force    │               └──────────────┘                  └──────┬───────┘
│ IMU 9-DOF   │                                                        │
│ 5x Haptic   │◄──────────────────────POST /api/haptic─────────────────┘
└─────────────┘
                              ┌──────────────┐                  ┌──────────────┐
                              │ Mother App   │◄──POST results───│ Your Game   │
                              │ :8081        │                  │             │
                              └──────────────┘                  └──────────────┘
```

**Read `DEVELOPER_GUIDE.md` Section 2** for complete architecture.

---

## Code Quality Requirements

### MANDATORY: Follow These Standards

#### 1. Clean, Readable Code
```javascript
// BAD - Unclear names, magic numbers
function p(s, f) {
    if (s.adc[4] > 100) {
        return true;
    }
}

// GOOD - Self-documenting
/**
 * Check if the specified finger is pressed above the force threshold.
 * @param {Object} sample - Sensor sample from streamer
 * @param {number} fingerConfigIndex - Finger index (0-4 from config)
 * @returns {boolean} True if finger force exceeds threshold
 */
function isFingerPressed(sample, fingerConfigIndex) {
    const fingerInfo = FINGER_MAP[fingerConfigIndex];
    const currentForce = sample.fingers[fingerInfo.en];
    const threshold = game.config.force_threshold;

    return currentForce > threshold;
}
```

#### 2. JSDoc Annotations (Required)
```javascript
/**
 * Trigger haptic feedback on the specified finger.
 *
 * @param {string} hand - Target hand ("left" or "right")
 * @param {number} fingerConfigIndex - Finger index from config (0=little, 4=thumb)
 * @param {number} pwm - Vibration intensity (0-255)
 * @param {number} durationMs - Vibration duration in milliseconds
 * @returns {Promise<boolean>} True if haptic was triggered successfully
 * @throws {Error} If hand or finger is invalid
 *
 * @example
 * await triggerFingerHaptic('left', 3, 180, 300);
 */
async function triggerFingerHaptic(hand, fingerConfigIndex, pwm, durationMs) {
    // Implementation
}
```

#### 3. Structured Functions (Single Responsibility)
```javascript
// BAD - One function doing everything
function handleGame(sample) {
    // 50 lines of mixed logic
}

// GOOD - Separated concerns
function handleSample(sample) {
    updateSensorDisplay(sample);
    checkFingerPress(sample);
    updateGameState(sample);
}

function updateSensorDisplay(sample) { /* Display logic */ }
function checkFingerPress(sample) { /* Input logic */ }
function updateGameState(sample) { /* Game logic */ }
```

#### 4. Low Latency Optimization (CRITICAL for medical devices)
```javascript
// BAD - Object allocation in hot path (100Hz = 100x per second)
game.callbacks.onSample = (sample) => {
    const position = { x: 0, y: 0 };  // Creates garbage
    position.x = sample.imu.euler.roll;
    updatePosition(position);
};

// GOOD - Reuse objects
const cachedPosition = { x: 0, y: 0 };
game.callbacks.onSample = (sample) => {
    cachedPosition.x = sample.imu.euler.roll;
    cachedPosition.y = sample.imu.euler.pitch;
    updatePosition(cachedPosition);
};

// BAD - O(n) operation every sample
game.callbacks.onSample = (sample) => {
    const avg = samples.reduce((a, b) => a + b) / samples.length;
};

// GOOD - O(1) incremental calculation
let sum = 0;
let count = 0;
game.callbacks.onSample = (sample) => {
    sum += sample.fingers.index;
    count++;
    const avg = sum / count;
};
```

#### 5. Memory Optimization
```javascript
// BAD - Unbounded array growth
const allSamples = [];
game.callbacks.onSample = (sample) => {
    allSamples.push(sample);  // Memory leak!
};

// GOOD - Bounded circular buffer
const BUFFER_SIZE = 100;
const sampleBuffer = new Array(BUFFER_SIZE);
let bufferIndex = 0;

game.callbacks.onSample = (sample) => {
    sampleBuffer[bufferIndex] = sample;
    bufferIndex = (bufferIndex + 1) % BUFFER_SIZE;
};

// GOOD - Clean up resources
function cleanup() {
    eventListeners.forEach(([el, event, handler]) => {
        el.removeEventListener(event, handler);
    });
    eventListeners.length = 0;
}
```

---

## Development Workflow

### Step 1: Understand Requirements
1. **Read `APP_DESCRIPTION.md`** - The game specification document
2. Check which inputs are needed (force, IMU, haptic)
3. Identify required outputs (score, reaction time, accuracy)

### Step 2: Configure the Game
1. **Edit `game-config.yaml`** - Define parameters and results
2. Focus on required parameters (max 10)
3. Mark optional parameters with `optional: true`

### Step 3: Implement Game Logic
1. **Edit `index.html`** - Main game implementation
2. Implement the three key callbacks:
   - `onSample()` - Process sensor data (~100Hz)
   - `onGameTick()` - Game loop (10Hz)
   - `onGameEnd()` - Calculate final results

### Step 4: Add Event Logging
1. **Reference `EVENT_SCHEMA.md`** for event types
2. Log ALL stimuli (visual, audio, haptic)
3. Log ALL user responses
4. Include frame_id for sensor correlation

### Step 5: Test
1. Use DEV mode: `?dev=true&game_id=test`
2. Check console for errors
3. Verify events are logged
4. Test without hardware using manual sample injection

---

## File Modification Rules

| File | Modify? | Notes |
|------|---------|-------|
| `index.html` | **YES** | Main game implementation |
| `game-config.yaml` | **YES** | MUST customize parameters |
| `APP_DESCRIPTION.md` | **YES** | Fill in game specification |
| `css/styles.css` | YES | Add game-specific styles |
| `i18n/*.json` | YES | Add translations |
| `js/app.js` | MAYBE | Extend if needed |
| `js/game-events.js` | MAYBE | Add new event categories if needed |
| `js/config.js` | **NO** | Shared constants |
| `js/streamer.js` | **NO** | Stable API |
| `js/data-model.js` | **NO** | Data structures |
| `js/health-checker.js` | **NO** | Health checks |
| `js/translations.js` | **NO** | i18n system |

---

## Critical Implementation Details

### Finger Index Mapping (MOST COMMON BUG)

**Different systems use different indices!**

```javascript
// FINGER_MAP in config.js
const FINGER_MAP = {
    0: { sk: 'MALICEK', en: 'little', adcIndex: 1, hapticIndex: 4 },
    1: { sk: 'PRSTENIK', en: 'ring', adcIndex: 2, hapticIndex: 3 },
    2: { sk: 'PROSTREDNIK', en: 'middle', adcIndex: 3, hapticIndex: 2 },
    3: { sk: 'UKAZOVAK', en: 'index', adcIndex: 4, hapticIndex: 1 },
    4: { sk: 'PALEC', en: 'thumb', adcIndex: 5, hapticIndex: 0 },
};

// ALWAYS use FINGER_MAP for any finger operation:
const fingerInfo = FINGER_MAP[game.config.finger];
const force = sample.fingers[fingerInfo.en];  // Correct
const force = sample.adc[game.config.finger]; // WRONG!
```

### Event Logging (Medical Requirement)

```javascript
// EVERY stimulus must be logged
function showTarget(x, y, finger) {
    // Log BEFORE showing
    game.events.logVisual('target_shown', {
        position: { x, y },
        target_finger: finger,
        timestamp_ms: game.events.getElapsedTime()
    });

    // Then show
    targetElement.style.left = `${x}px`;
    targetElement.style.top = `${y}px`;
    targetElement.style.display = 'block';
}

// EVERY response must be logged
function handleFingerPress(hand, finger, force) {
    game.events.logUserInput('finger_press', {
        hand,
        finger,
        force,
        reaction_time_ms: Date.now() - lastStimulusTime,
        correct: finger === expectedFinger
    });
}
```

### Haptic Feedback

```javascript
// Use the game.triggerHaptic helper - it handles index conversion
await game.triggerHaptic('left', fingerConfigIndex, 180, 300);

// It also logs the haptic event automatically
```

---

## Game Types Reference

### Force-Based (Silové hry)
```javascript
const FORCE_THRESHOLD = 100;
let fingerPressed = false;

game.callbacks.onSample = (sample) => {
    const fingerInfo = FINGER_MAP[game.config.finger];
    const force = sample.fingers[fingerInfo.en];

    if (force > FORCE_THRESHOLD && !fingerPressed) {
        fingerPressed = true;
        handlePress(sample.hand, force);
    } else if (force < FORCE_THRESHOLD * 0.8 && fingerPressed) {
        fingerPressed = false;
        handleRelease(sample.hand);
    }
};
```

### Reaction Time (Reakčné hry)
```javascript
let stimulusTime = null;
let awaitingResponse = false;

function showStimulus() {
    stimulusTime = Date.now();
    awaitingResponse = true;
    game.events.logVisual('stimulus_shown', { ... });
    // Display stimulus
}

game.callbacks.onSample = (sample) => {
    if (!awaitingResponse) return;

    const force = sample.fingers[FINGER_MAP[targetFinger].en];
    if (force > THRESHOLD) {
        const reactionTime = Date.now() - stimulusTime;
        awaitingResponse = false;

        game.events.logUserInput('response', {
            reaction_time_ms: reactionTime,
            correct: true
        });

        processResponse(reactionTime);
    }
};
```

### Balance/Tilt (Balančné hry)
```javascript
game.callbacks.onSample = (sample) => {
    const { pitch, roll } = sample.getTilt();

    // Map tilt to position
    const x = mapRange(roll, -30, 30, 0, canvasWidth);
    const y = mapRange(pitch, -30, 30, 0, canvasHeight);

    updatePlayerPosition(x, y);
};
```

---

## Common Mistakes to Avoid

### 1. Wrong Finger Index
```javascript
// WRONG
const force = sample.adc[game.config.finger];

// CORRECT
const fingerInfo = FINGER_MAP[game.config.finger];
const force = sample.fingers[fingerInfo.en];
```

### 2. Missing Event Logging
```javascript
// WRONG - stimulus not logged
showTarget();

// CORRECT - log then show
game.events.logVisual('target_shown', { ... });
showTarget();
```

### 3. Ignoring Hand Side
```javascript
// WRONG - assumes single hand
game.callbacks.onSample = (sample) => {
    handleInput(sample.fingers.index);
};

// CORRECT - check which hand
game.callbacks.onSample = (sample) => {
    if (sample.hand === game.config.target_hand || game.config.target_hand === 'both') {
        handleInput(sample.hand, sample.fingers.index);
    }
};
```

### 4. Memory Leaks
```javascript
// WRONG - unbounded storage
const history = [];
game.callbacks.onSample = (sample) => {
    history.push(sample);
};

// CORRECT - bounded buffer
game.callbacks.onSample = (sample) => {
    game.leftHand.history.push(sample);  // Uses built-in bounded buffer
};
```

### 5. Hardcoded Values
```javascript
// WRONG
if (force > 100) { ... }

// CORRECT
if (force > game.config.force_threshold) { ... }
```

---

## Testing Checklist

Before submitting, verify:

```
[ ] Game starts without hardware (shows appropriate error)
[ ] Health check identifies connected devices
[ ] Calibration runs correctly
[ ] Countdown displays properly
[ ] Game responds to sensor input
[ ] FINGER_MAP is used for all finger operations
[ ] All visual stimuli are logged
[ ] All audio stimuli are logged
[ ] All haptic stimuli are logged
[ ] All user responses are logged
[ ] Events include frame_id for correlation
[ ] Timer counts down accurately
[ ] Score updates correctly
[ ] Results include all required fields
[ ] Results are saved to main-app
[ ] Exit button works correctly
[ ] No console errors in production mode
[ ] Memory usage is stable over time
```

---

## Questions to Ask Human Developer

When requirements are unclear, ask:

1. **Game type?** Force-based, balance, reaction time, combination?
2. **Which hand(s)?** Left, right, both, alternating?
3. **Which finger(s)?** Single, multiple, all, configurable?
4. **Duration?** Timed, rounds-based, until completion?
5. **Success criteria?** Force threshold, accuracy, speed?
6. **Scoring system?** How are points calculated?
7. **Difficulty levels?** What changes between levels?
8. **Haptic feedback?** When and how to vibrate?

---

## Project Background

For complete system overview, read the root `CLAUDE.md` in the main APVV-RehaPiano directory.

**Medical Notice**: This system handles rehabilitation data. Ensure:
- Accurate timestamps on all events
- No PII in game code
- Complete event logging for research analysis

---

## Quick Reference Card

```javascript
// === FINGER FORCE ===
const fingerInfo = FINGER_MAP[configIndex];  // 0-4
const force = sample.fingers[fingerInfo.en]; // 'little', 'ring', etc.

// === HAPTIC ===
await game.triggerHaptic(hand, configIndex, pwm, duration);

// === EVENTS ===
game.events.logVisual(type, data);
game.events.logAudio(type, data);
game.events.logHaptic(type, data);
game.events.logUserInput(type, data);
game.events.logGameState(type, data);

// === TRANSLATIONS ===
t('key');
t('key', { variable: 'value' });

// === GAME STATE ===
game.state;                    // Current state
game.leftHand.connected;       // Left hand status
game.rightHand.connected;      // Right hand status
game.config.finger;            // Selected finger
game.results.score;            // Current score

// === IMU ===
const { pitch, roll } = sample.getTilt();
const heading = sample.getHeading();
```

---

**Document Version**: 2.0.0
**Last Updated**: 2025-01-15
