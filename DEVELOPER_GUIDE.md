# DEVELOPER_GUIDE.md

# RehaPiano Game Developer Guide
# Príručka pre vývojárov hier RehaPiano

> **EN**: Complete guide for developing rehabilitation games for the RehaPiano platform.
> **SK**: Kompletná príručka pre vývoj rehabilitačných hier pre platformu RehaPiano.

---

## Table of Contents / Obsah

1. [Quick Start / Rýchly štart](#1-quick-start--rýchly-štart)
2. [System Architecture / Architektúra systému](#2-system-architecture--architektúra-systému)
3. [Repository Structure / Štruktúra repozitárov](#3-repository-structure--štruktúra-repozitárov)
4. [API Endpoints / API koncové body](#4-api-endpoints--api-koncové-body)
5. [Sensor Data / Senzorové dáta](#5-sensor-data--senzorové-dáta)
6. [Game Development / Vývoj hier](#6-game-development--vývoj-hier)
7. [Technologies / Technológie](#7-technologies--technológie)
8. [Testing / Testovanie](#8-testing--testovanie)
9. [Deployment / Nasadenie](#9-deployment--nasadenie)
10. [Troubleshooting / Riešenie problémov](#10-troubleshooting--riešenie-problémov)

---

## 1. Quick Start / Rýchly štart

### EN: Create Your First Game in 5 Minutes
### SK: Vytvorte svoju prvú hru za 5 minút

```bash
# 1. Clone the template / Klonujte šablónu
cp -r app-template-web-client my-new-game
cd my-new-game

# 2. Start local server / Spustite lokálny server
python -m http.server 8080

# 3. Open in browser (DEV mode) / Otvorte v prehliadači (DEV režim)
# http://localhost:8080?dev=true&game_id=my-game-001
```

### Required Files to Modify / Povinné súbory na úpravu

| File | Purpose | Must Modify |
|------|---------|-------------|
| `APP_DESCRIPTION.md` | Game specification / Špecifikácia hry | **YES** |
| `game-config.yaml` | Parameters & results / Parametre a výsledky | **YES** |
| `index.html` | Game UI & logic / UI a logika hry | **YES** |
| `i18n/sk.json`, `i18n/en.json` | Translations / Preklady | **YES** |
| `css/styles.css` | Styling / Štýly | Optional |

---

## 2. System Architecture / Architektúra systému

### High-Level Overview / Prehľad na vysokej úrovni

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              CLOUD TIER                                      │
│  ┌─────────────┐  ┌──────────────────┐  ┌──────────────────┐               │
│  │  Keycloak   │  │  Device API      │  │  Admin Portal    │               │
│  │  (Auth)     │  │  :8002           │  │  :8000 (BE)      │               │
│  └─────────────┘  └────────┬─────────┘  │  :3000 (FE)      │               │
│                            │            └──────────────────┘               │
│  ┌─────────────┐  ┌────────┴─────────┐  ┌──────────────────┐               │
│  │  PostgreSQL │  │  MinIO (S3)      │  │  Harbor Registry │               │
│  │  MongoDB    │  │  File Storage    │  │  Docker Images   │               │
│  └─────────────┘  └──────────────────┘  └──────────────────┘               │
└─────────────────────────────────┬───────────────────────────────────────────┘
                                  │ HTTPS
┌─────────────────────────────────▼───────────────────────────────────────────┐
│                           EDGE / DEVICE TIER                                 │
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                     Mother App (Flet)                                │    │
│  │  ┌─────────────┐  ┌─────────────────┐  ┌────────────────────────┐   │    │
│  │  │ Patient UI  │  │ Game Data API   │  │ Docker Game Manager    │   │    │
│  │  │ :8080       │  │ :8081           │  │ Ports 9000-9099        │   │    │
│  │  └─────────────┘  └────────┬────────┘  └───────────┬────────────┘   │    │
│  └─────────────────────────────┼──────────────────────┼─────────────────┘    │
│                                │                      │                      │
│  ┌─────────────────────────────▼──────────────────────▼─────────────────┐    │
│  │                          WEB GAMES                                    │    │
│  │        ┌────────────┐  ┌────────────┐  ┌────────────┐                │    │
│  │        │  Game 1    │  │  Game 2    │  │  Game N    │                │    │
│  │        │  :9000     │  │  :9001     │  │  :900N     │                │    │
│  │        └─────┬──────┘  └─────┬──────┘  └─────┬──────┘                │    │
│  └──────────────┼───────────────┼───────────────┼───────────────────────┘    │
│                 │               │               │                            │
│  ┌──────────────▼───────────────▼───────────────▼───────────────────────┐    │
│  │                     Streamer Service                                  │    │
│  │  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐       │    │
│  │  │ WebSocket :5555 │  │ HTTP API        │  │ Recording       │       │    │
│  │  │ Sensor Stream   │  │ Haptic/Calib    │  │ NDJSON files    │       │    │
│  │  └────────┬────────┘  └─────────────────┘  └─────────────────┘       │    │
│  └───────────┼──────────────────────────────────────────────────────────┘    │
│              │ USB Serial 1Mbaud                                             │
│  ┌───────────▼──────────────────────────────────────────────────────────┐    │
│  │                     Data Sync Service :8000                           │    │
│  │        Watches folders → Uploads to MinIO S3                          │    │
│  └───────────────────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────────────────┘
                                  │
                                  │ USB Serial
┌─────────────────────────────────▼───────────────────────────────────────────┐
│                           HARDWARE TIER                                      │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                   RehaPiano Device (PIC32, FW 2.31)                    │  │
│  │  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐       │  │
│  │  │ 5x Force   │  │ BNO055 IMU │  │ 5x Haptic  │  │ USB Serial │       │  │
│  │  │ Tensometers│  │ 9-DOF      │  │ Motors     │  │ 1Mbaud     │       │  │
│  │  └────────────┘  └────────────┘  └────────────┘  └────────────┘       │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Data Flow / Tok dát

```
1. Patient starts game in Mother App
   └── Mother App pulls Docker image from Harbor
       └── Assigns port 9000-9099
           └── Opens game URL in browser

2. Game connects to Streamer WebSocket
   └── Streamer sends sensor data at ~100Hz
       └── Game processes samples in onSample callback
           └── Game logic updates UI, logs events

3. Game ends (timer or user exit)
   └── Game POSTs results to Game Data API (:8081)
       └── Mother App saves to local storage
           └── Data Sync uploads to MinIO when online
```

---

## 3. Repository Structure / Štruktúra repozitárov

### Main Repositories / Hlavné repozitáre

| Repository | Purpose | URL |
|------------|---------|-----|
| **rehapiano-streamer** | USB-to-WebSocket gateway | `_repos/Device/rehapiano-streamer` |
| **main-app** | Mother App (Flet) | `_repos/Device/main-app` |
| **rehapiano-data-sync** | File sync to MinIO | `_repos/Device/rehapiano-data-sync` |
| **rehapiano-device-api** | Cloud API for devices | `_repos/Platform/rehapiano-device-api` |
| **rehapiano-admin-portal-be** | Admin backend | `_repos/Platform/rehapiano-admin-portal-be` |
| **rehapiano-admin-portal-fe** | Admin frontend | `_repos/Platform/rehapiano-admin-portal-fe` |
| **app-template-web-client** | Game template (THIS) | `_repos/Apps/app-template-web-client` |

### This Template Structure / Štruktúra tejto šablóny

```
app-template-web-client/
├── Documentation / Dokumentácia
│   ├── README.md                 # Quick start guide
│   ├── DEVELOPER_GUIDE.md        # This file (comprehensive guide)
│   ├── CLAUDE.md                 # AI assistant instructions
│   ├── APP_DESCRIPTION.md        # Game definition template
│   └── EVENT_SCHEMA.md           # Event types reference
│
├── Configuration / Konfigurácia
│   ├── game-config.yaml          # Game parameters (MUST CUSTOMIZE)
│   ├── Dockerfile                # Docker build
│   ├── docker-compose.yml        # Local Docker setup
│   ├── nginx.conf                # Nginx config
│   └── .gitlab-ci.yml            # CI/CD pipeline
│
├── Source Code / Zdrojový kód
│   ├── index.html                # Main entry point (MODIFY THIS)
│   ├── css/
│   │   └── styles.css            # Base styles (customize if needed)
│   ├── js/
│   │   ├── app.js                # Game lifecycle controller
│   │   ├── config.js             # Configuration & constants
│   │   ├── streamer.js           # WebSocket client
│   │   ├── data-model.js         # Sensor data structures
│   │   ├── health-checker.js     # Service readiness checks
│   │   ├── game-events.js        # Event logging system
│   │   └── translations.js       # i18n system
│   └── i18n/
│       ├── sk.json               # Slovak translations
│       └── en.json               # English translations
│
└── Assets / Assety
    └── assets/
        ├── images/               # Game images
        └── audio/                # Game sounds
```

---

## 4. API Endpoints / API koncové body

### Streamer Service (Port 5555)

#### WebSocket: `ws://localhost:5555/ws`

**Message Types Received / Typy prijímaných správ:**

| Type | Description | Frequency |
|------|-------------|-----------|
| `sample` | Sensor data | ~100 Hz per device |
| `identifier` | Device info | Once per device |
| `device_added` | Device connected | On connection |
| `device_removed` | Device disconnected | On disconnection |

**Sample Message Structure:**
```javascript
{
    "kind": "sample",
    "ts": 123456,               // Device timestamp
    "sys_ts": 1705312800000,    // System timestamp (ms)
    "sys_mono": 12345,          // Monotonic timestamp
    "frame_id": 12345,          // Frame sequence number
    "port": "/dev/tty.usbmodem001",
    "uid": 12345,               // Device UID
    "uid_hex": "0x3039",
    "fw": 231,                  // Firmware 2.31
    "hand": "left",             // "left" or "right"
    "hand_code": 1,             // 0x01=left, 0x81=right
    "adc": [0, 150, 120, 80, 200, 100],  // [dummy, little, ring, middle, index, thumb]
    "imu": {
        "linAccX": 0.1, "linAccY": 0.2, "linAccZ": 9.8,
        "pitch": 5.0, "roll": -3.0, "yaw": 45.0,
        "gyroX": 0.0, "gyroY": 0.0, "gyroZ": 0.0,
        "gravX": 0.0, "gravY": 0.0, "gravZ": 9.8,
        "magX": 25.0, "magY": 10.0, "magZ": 40.0,
        "quatW": 1.0, "quatX": 0.0, "quatY": 0.0, "quatZ": 0.0,
        "temp": 25.0
    }
}
```

#### HTTP Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/devices` | List connected devices |
| `POST` | `/api/haptic` | Trigger vibration motor |
| `POST` | `/api/calibration` | Run calibration |
| `POST` | `/api/reboot` | Reboot device |
| `GET` | `/api/ws-recording` | Recording status |
| `POST` | `/api/ws-recording/start` | Start recording |
| `POST` | `/api/ws-recording/stop` | Stop recording |

**Haptic Request:**
```javascript
// POST /api/haptic
{
    "port": "/dev/tty.usbmodem001",
    "finger": 1,        // Haptic index (0=thumb, 4=little)
    "pwm": 180,         // Intensity 0-255
    "duration": 300     // Duration in ms
}
```

**Calibration Request:**
```javascript
// POST /api/calibration
{
    "port": "/dev/tty.usbmodem001"
}
```

---

### Game Data API (Port 8081)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Health check |
| `POST` | `/api/game-data/{game_id}` | Save game results |
| `POST` | `/api/stop-game/{game_id}` | Signal game exit |

**Save Game Results:**
```javascript
// POST /api/game-data/{game_id}
{
    "game_id": "reaction-trainer-001",
    "player_number": 1,
    "config": {
        "game_duration_seconds": 60,
        "finger": 3,
        "difficulty": "medium"
    },
    "results": {
        "final_score": 450,
        "accuracy_percent": 90.0,
        "average_reaction_time_ms": 425,
        "total_stimuli": 20,
        "correct_responses": 18
    },
    "events": {
        "game_events": [ /* ... */ ],
        "summary": { /* ... */ }
    },
    "recording_id": "rec_abc123",
    "timestamp": "2025-01-15T10:30:00Z"
}
```

---

## 5. Sensor Data / Senzorové dáta

### Finger Force Data / Dáta o sile prstov

**ADC Array Mapping:**
```
adc[0] = DUMMY (always 0, ignore)
adc[1] = Little finger (Malíček)
adc[2] = Ring finger (Prsteník)
adc[3] = Middle finger (Prostredník)
adc[4] = Index finger (Ukazovák)
adc[5] = Thumb (Palec)
```

### CRITICAL: Finger Index Mapping / KRITICKÉ: Mapovanie indexov prstov

**Different systems use different indexing!**
**Rôzne systémy používajú rôzne indexovanie!**

| Config Index | Finger | ADC Index | Haptic Index |
|--------------|--------|-----------|--------------|
| 0 | Little (Malíček) | 1 | 4 |
| 1 | Ring (Prsteník) | 2 | 3 |
| 2 | Middle (Prostredník) | 3 | 2 |
| 3 | Index (Ukazovák) | 4 | 1 |
| 4 | Thumb (Palec) | 5 | 0 |

**Always use FINGER_MAP for conversion:**
```javascript
import { FINGER_MAP } from './js/config.js';

const configIndex = 3;  // Index finger from config
const fingerInfo = FINGER_MAP[configIndex];

// Get force from sample
const force = sample.fingers[fingerInfo.en];  // sample.fingers.index

// Trigger haptic
await game.triggerHaptic('left', configIndex, 180, 300);
// Internally converts to hapticIndex = 1
```

### IMU Data / IMU dáta

| Field | Description | Unit | Range |
|-------|-------------|------|-------|
| `pitch` | Tilt forward/backward | degrees | -180 to +180 |
| `roll` | Tilt left/right | degrees | -180 to +180 |
| `yaw` | Rotation heading | degrees | 0 to 360 |
| `linAccX/Y/Z` | Linear acceleration | m/s² | typical ±20 |
| `gyroX/Y/Z` | Angular velocity | °/s | typical ±2000 |
| `gravX/Y/Z` | Gravity vector | m/s² | ~9.8 magnitude |
| `quatW/X/Y/Z` | Rotation quaternion | - | normalized |
| `temp` | Sensor temperature | °C | typical 20-40 |

### Using IMU for Balance Games:
```javascript
game.callbacks.onSample = (sample) => {
    const { pitch, roll } = sample.getTilt();

    // Map pitch (-30 to +30 degrees) to Y position
    const y = mapRange(pitch, -30, 30, 0, canvasHeight);

    // Map roll (-30 to +30 degrees) to X position
    const x = mapRange(roll, -30, 30, 0, canvasWidth);

    updatePlayerPosition(x, y);
};

function mapRange(value, inMin, inMax, outMin, outMax) {
    const clamped = Math.max(inMin, Math.min(inMax, value));
    return (clamped - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
}
```

---

## 6. Game Development / Vývoj hier

### Game Lifecycle / Životný cyklus hry

```
┌─────────┐   ┌────────────┐   ┌──────────────┐   ┌─────────────┐
│  INIT   │ → │ CONNECTING │ → │ HEALTH_CHECK │ → │ CALIBRATING │
└─────────┘   └────────────┘   └──────────────┘   └──────────────┘
                                                         │
┌─────────┐   ┌───────────┐   ┌─────────┐   ┌───────────▼┐
│ RESULTS │ ← │ FINISHING │ ← │ RUNNING │ ← │ COUNTDOWN  │
└─────────┘   └───────────┘   └─────────┘   └────────────┘
```

### Core Callbacks / Základné callbacky

```javascript
// 1. Called on each sensor sample (~100Hz per hand)
game.callbacks.onSample = (sample) => {
    // sample.fingers.index, sample.fingers.thumb, etc.
    // sample.imu.euler.pitch, sample.imu.euler.roll, etc.
    // sample.hand === 'left' || 'right'
    // sample.frameId for event correlation
};

// 2. Called 10 times per second during gameplay
game.callbacks.onGameTick = (elapsed, remaining) => {
    // elapsed: ms since game started
    // remaining: ms until game ends
    // Use for spawning targets, checking conditions, updating UI
};

// 3. Called when game ends (before results screen)
game.callbacks.onGameEnd = (results) => {
    // Populate results object with your metrics
    results.final_score = calculateScore();
    results.accuracy_percent = correct / total * 100;
    results.average_reaction_time_ms = avgTime;
};

// 4. Called on state transitions
game.callbacks.onStateChange = (newState, oldState) => {
    console.log(`State: ${oldState} → ${newState}`);
};
```

### Event Logging (CRITICAL) / Logovanie udalostí (KRITICKÉ)

**Every stimulus must be logged for medical research!**
**Každý podnet musí byť zalogovaný pre medicínsky výskum!**

```javascript
// Visual stimulus
game.events.logVisual('target_shown', {
    position: { x: 100, y: 200 },
    color: '#FF0000',
    target_finger: 3,
    target_hand: 'left',
    difficulty: 'medium'
});

// Audio stimulus
game.events.logAudio('beep_played', {
    frequency: 440,
    duration_ms: 200,
    type: 'success'
});

// Haptic stimulus
game.events.logHaptic('vibration_cue', {
    hand: 'left',
    finger: 3,
    pwm: 180,
    duration_ms: 300
});

// User response
game.events.logUserInput('finger_press', {
    hand: 'left',
    finger: 3,
    force: 175,
    reaction_time_ms: 423,
    expected_finger: 3,
    correct: true
});

// Game state
game.events.logGameState('round_end', {
    round_number: 5,
    score: 150,
    errors: 2
});
```

### Game Types / Typy hier

#### Force-Based (Silové)
```javascript
const THRESHOLD = 100;
let pressed = false;

game.callbacks.onSample = (sample) => {
    const force = sample.fingers[FINGER_MAP[config.finger].en];

    if (force > THRESHOLD && !pressed) {
        pressed = true;
        handlePress(sample.hand, force);
    } else if (force < THRESHOLD * 0.8 && pressed) {
        pressed = false;
        handleRelease(sample.hand);
    }
};
```

#### Reaction Time (Reakčný čas)
```javascript
let stimulusTime = null;
let awaitingResponse = false;

function showStimulus() {
    stimulusTime = Date.now();
    awaitingResponse = true;
    game.events.logVisual('target_shown', { ... });
    // Show target visually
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

#### Balance/Tilt (Balančné)
```javascript
game.callbacks.onSample = (sample) => {
    const { pitch, roll } = sample.getTilt();

    // Map to game coordinates
    const x = mapRange(roll, -30, 30, 0, canvas.width);
    const y = mapRange(pitch, -30, 30, 0, canvas.height);

    updateBallPosition(x, y);
    checkCollisions();
};
```

---

## 7. Technologies / Technológie

### Recommended Stack / Odporúčaný stack

| Layer | Technology | Notes |
|-------|------------|-------|
| **HTML** | HTML5 | Semantic markup |
| **CSS** | CSS3 + CSS Variables | No preprocessors needed |
| **JavaScript** | ES6+ Modules | Native browser modules |
| **Build** | None | Zero build step |
| **Container** | Docker + nginx | For deployment |

### Code Standards / Štandardy kódu

#### Required / Povinné

1. **Clean, readable code** - Self-documenting variable names
2. **JSDoc annotations** for all functions
3. **Structured functions** - Single responsibility
4. **Low latency** - Optimize for real-time performance
5. **Memory efficient** - Clean up resources, avoid leaks

#### Example Function:
```javascript
/**
 * Process a finger press event and update game state.
 *
 * @param {string} hand - "left" or "right"
 * @param {number} finger - Finger config index (0-4)
 * @param {number} force - Current force value
 * @param {number} frameId - Frame ID for event correlation
 * @returns {boolean} True if press was valid
 */
function handleFingerPress(hand, finger, force, frameId) {
    // Validate input
    if (!['left', 'right'].includes(hand)) {
        console.warn(`Invalid hand: ${hand}`);
        return false;
    }

    // Log event
    game.events.logUserInput('finger_press', {
        hand,
        finger,
        force,
        frame_id: frameId,
        reaction_time_ms: Date.now() - lastStimulusTime
    });

    // Update state
    score += calculatePoints(force);
    updateScoreDisplay();

    return true;
}
```

### Performance Guidelines / Výkonnostné pokyny

```javascript
// BAD - Creating objects in hot path
game.callbacks.onSample = (sample) => {
    const position = { x: sample.imu.euler.roll, y: sample.imu.euler.pitch };
    updatePosition(position);
};

// GOOD - Reuse objects
const position = { x: 0, y: 0 };
game.callbacks.onSample = (sample) => {
    position.x = sample.imu.euler.roll;
    position.y = sample.imu.euler.pitch;
    updatePosition(position);
};

// BAD - Heavy computation every sample
game.callbacks.onSample = (sample) => {
    const avgForce = calculateRunningAverage(allSamples); // O(n)
};

// GOOD - Incremental updates
let forceSum = 0;
let sampleCount = 0;
game.callbacks.onSample = (sample) => {
    forceSum += sample.fingers.index;
    sampleCount++;
    const avgForce = forceSum / sampleCount; // O(1)
};
```

### External Libraries / Externé knižnice

**Preferred: Vanilla JavaScript** - No dependencies

If you need libraries:

| Use Case | Recommended | Avoid |
|----------|-------------|-------|
| Charts | Chart.js (lightweight) | D3.js (heavy) |
| Animation | CSS animations, requestAnimationFrame | jQuery animate |
| Audio | Web Audio API | Howler.js |
| UI Framework | None (vanilla) | React, Vue (too heavy) |

---

## 8. Testing / Testovanie

### DEV Mode / DEV režim

```
http://localhost:8080?dev=true&game_id=test-001
```

Features in DEV mode:
- Debug panel with sensor values
- Console logging enabled
- `window.game` exposed for debugging
- Manual sample injection

### Manual Testing Checklist / Kontrolný zoznam manuálneho testovania

```
[ ] Game loads without errors
[ ] Health check shows connected devices
[ ] Calibration runs correctly
[ ] Countdown displays and counts down
[ ] Game responds to sensor input
[ ] Force threshold detection works
[ ] Haptic feedback triggers correctly
[ ] Events are logged (check console)
[ ] Timer counts down accurately
[ ] Score updates correctly
[ ] Game ends at correct time
[ ] Results are saved to main-app
[ ] Exit button works
[ ] Browser tab closes after exit
```

### Testing Without Hardware / Testovanie bez hardvéru

```javascript
// In browser console (DEV mode)
game.callbacks.onSample({
    fingers: { little: 0, ring: 0, middle: 0, index: 200, thumb: 0 },
    imu: { euler: { pitch: 10, roll: -5, yaw: 0 } },
    hand: 'left',
    frameId: 12345,
    getTilt: () => ({ pitch: 10, roll: -5 })
});
```

### Simulating Device Connection:
```javascript
// Simulate device connection events
window.game.streamer.emit('device_added', {
    hand: 'left',
    port: '/dev/test',
    uid: 12345
});
```

---

## 9. Deployment / Nasadenie

### Docker Build / Docker zostavenie

```bash
# Build image
docker build -t my-game:1.0.0 .

# Test locally
docker run -d -p 8080:80 my-game:1.0.0
# Open http://localhost:8080?dev=true&game_id=test

# Push to Harbor registry
docker tag my-game:1.0.0 harbor.rehapiano.com/rehapiano/my-game:1.0.0
docker login harbor.rehapiano.com
docker push harbor.rehapiano.com/rehapiano/my-game:1.0.0
```

### CI/CD Pipeline / CI/CD pipeline

The `.gitlab-ci.yml` handles:
1. **Lint** - Check code quality
2. **Build** - Create Docker image
3. **Push** - Upload to Harbor registry
4. **Deploy** - Update game registry in admin portal

### Version Management / Správa verzií

```yaml
# In game-config.yaml
metadata:
  version: "1.0.0"  # Semantic versioning
  # 1.0.0 - Initial release
  # 1.1.0 - New feature
  # 1.0.1 - Bug fix
```

---

## 10. Troubleshooting / Riešenie problémov

### Common Issues / Bežné problémy

| Issue | Cause | Solution |
|-------|-------|----------|
| No devices detected | USB cable, port filter | Check cable, verify port name contains "usb" |
| Frame checksum errors | Baud rate, EMI | Verify 1Mbaud, check USB cable quality |
| Game won't start | Missing game_id | Add `?game_id=xxx` to URL |
| Results not saving | Port 8081 unreachable | Verify Mother App is running |
| Haptic not working | Wrong finger index | Use `FINGER_MAP` for conversion |
| Events not logged | Logger not started | Call `game.events.start()` |

### Debug Commands / Ladiace príkazy

```javascript
// In browser console (DEV mode)

// Check game state
console.log(game.state);

// Check connected devices
console.log(game.leftHand, game.rightHand);

// Check configuration
console.log(game.config);

// Check logged events
console.log(game.events.getEvents());

// Check event summary
console.log(game.events.getSummary());

// Force state change
game.setState(GameState.RUNNING);
```

### Network Debugging:

```bash
# Check Streamer
curl http://localhost:5555/api/devices

# Check Main App
curl http://localhost:8081/api/health

# Test WebSocket
wscat -c ws://localhost:5555/ws
```

---

## Appendix A: URL Parameters / Príloha A: URL parametre

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `game_id` | string | required | Unique game session ID |
| `player_number` | int | 1 | Player number (1 or 2) |
| `finger` | int | 3 | Finger index (0-4) |
| `duration` | int | 60 | Game duration (seconds) |
| `countdown` | int | 3 | Countdown duration (seconds) |
| `lang` | string | "sk" | Language code (sk/en) |
| `dev` | boolean | false | Enable DEV mode |
| `difficulty` | string | "medium" | Difficulty (easy/medium/hard) |

---

## Appendix B: Useful Links / Príloha B: Užitočné odkazy

| Resource | URL |
|----------|-----|
| RehaPiano Docs | `_repos/Docs/` (MkDocs) |
| Streamer Repo | `_repos/Device/rehapiano-streamer/` |
| Main App Repo | `_repos/Device/main-app/` |
| Device API Repo | `_repos/Platform/rehapiano-device-api/` |
| Admin Portal | `_repos/Platform/rehapiano-admin-portal-*/` |
| Harbor Registry | `harbor.rehapiano.com` |
| GitLab CI | Project GitLab |

---

## Appendix C: Changelog / Príloha C: Zoznam zmien

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0.0 | 2025-01-15 | Team | Initial template release |

---

**Document maintained by**: RehaPiano Development Team
**Last updated**: 2025-01-15
