# EVENT_SCHEMA.md - Game Events Reference

> **Purpose**: Complete reference for all game events used in RehaPiano rehabilitation applications.
> Events enable precise analysis of patient responses, stimuli timing, and game progression.

---

## Overview / Prehľad

Game events are critical for medical research and patient progress tracking. Every stimulus (visual, audio, haptic) and response must be logged with precise timestamps synchronized with sensor recordings via `frame_id`.

### Why Events Matter / Prečo sú udalosti dôležité

1. **Reaction Time Analysis** - Correlate stimulus presentation with patient response
2. **Stimulus-Response Mapping** - Match what was shown/heard/felt with how patient reacted
3. **Session Reconstruction** - Replay exact game session for clinical review
4. **Research Data** - Aggregate data across patients for clinical studies
5. **Quality Assurance** - Verify game logic worked correctly

---

## Event Structure / Štruktúra udalosti

Every event contains these fields:

```javascript
{
    id: "evt_1",                    // Unique event identifier
    category: "visual_stimulus",    // Event category (see tree below)
    type: "target_shown",           // Specific event type
    timestamp_ms: 1234,             // Milliseconds since game start
    frame_id: 56789,                // Streamer frame ID for sensor correlation
    system_time: 1705312800000,     // Unix timestamp (Date.now())
    data: {                         // Event-specific data
        // ... varies by event type
    }
}
```

---

## Event Categories Tree / Strom kategórií udalostí

```
📦 RehaPiano Game Events
│
├── 📁 visual_stimulus (Vizuálne podnety)
│   │   Events for anything the patient SEES
│   │
│   ├── 🎯 Target Events (Ciele)
│   │   ├── target_shown          - Target appeared on screen
│   │   ├── target_hidden         - Target removed from screen
│   │   ├── target_hit            - Target was successfully hit
│   │   ├── target_missed         - Target was missed (timeout)
│   │   └── target_moved          - Target position changed
│   │
│   ├── 🎨 Visual Feedback (Vizuálna spätná väzba)
│   │   ├── feedback_success      - Success indicator shown (green flash, checkmark)
│   │   ├── feedback_error        - Error indicator shown (red flash, X)
│   │   ├── feedback_warning      - Warning indicator shown
│   │   └── feedback_neutral      - Neutral feedback (info display)
│   │
│   ├── 🖼️ UI Changes (Zmeny UI)
│   │   ├── screen_transition     - Screen/view changed
│   │   ├── overlay_shown         - Modal/overlay appeared
│   │   ├── overlay_hidden        - Modal/overlay closed
│   │   ├── progress_updated      - Progress bar/indicator changed
│   │   └── score_displayed       - Score update shown
│   │
│   ├── ✨ Animations (Animácie)
│   │   ├── animation_start       - Animation began
│   │   ├── animation_end         - Animation completed
│   │   └── animation_frame       - Animation keyframe (if needed)
│   │
│   ├── 💡 Visual Cues (Vizuálne pokyny)
│   │   ├── cue_finger            - Finger indicator shown
│   │   ├── cue_hand              - Hand indicator shown
│   │   ├── cue_direction         - Direction indicator shown
│   │   └── cue_instruction       - Instruction text shown
│   │
│   └── 🔄 Visual State (Vizuálny stav)
│       ├── color_change          - Color scheme changed
│       ├── brightness_change     - Brightness adjusted
│       └── contrast_change       - Contrast adjusted
│
├── 📁 audio_stimulus (Zvukové podnety)
│   │   Events for anything the patient HEARS
│   │
│   ├── 🔔 Beeps & Tones (Pípnutia a tóny)
│   │   ├── beep_start            - Start cue sound
│   │   ├── beep_success          - Success sound
│   │   ├── beep_error            - Error sound
│   │   ├── beep_warning          - Warning sound
│   │   ├── beep_target           - Target appearance sound
│   │   └── beep_custom           - Custom frequency beep
│   │
│   ├── 🎵 Music (Hudba)
│   │   ├── music_start           - Background music started
│   │   ├── music_stop            - Background music stopped
│   │   ├── music_pause           - Background music paused
│   │   └── music_resume          - Background music resumed
│   │
│   ├── 🗣️ Voice (Hlas)
│   │   ├── voice_instruction     - Voice instruction played
│   │   ├── voice_countdown       - Countdown voice ("3... 2... 1...")
│   │   ├── voice_feedback        - Voice feedback ("Good job!")
│   │   └── voice_prompt          - Voice prompt for action
│   │
│   └── 🔊 Sound Effects (Zvukové efekty)
│       ├── sfx_click             - Click/tap sound
│       ├── sfx_whoosh            - Movement/whoosh sound
│       ├── sfx_impact            - Impact/collision sound
│       └── sfx_ambient           - Ambient sound change
│
├── 📁 haptic_stimulus (Haptické podnety)
│   │   Events for vibration motor activation
│   │
│   ├── 📳 Vibration Cues (Vibračné pokyny)
│   │   ├── vibration_cue         - Vibration as instruction/cue
│   │   ├── vibration_target      - Vibration indicating target finger
│   │   └── vibration_attention   - Vibration to get attention
│   │
│   ├── 📳 Vibration Feedback (Vibračná spätná väzba)
│   │   ├── vibration_success     - Success haptic feedback
│   │   ├── vibration_error       - Error haptic feedback
│   │   └── vibration_confirm     - Confirmation haptic
│   │
│   ├── 📳 Vibration Patterns (Vibračné vzory)
│   │   ├── vibration_pulse       - Single pulse
│   │   ├── vibration_double      - Double pulse
│   │   ├── vibration_long        - Long sustained vibration
│   │   └── vibration_pattern     - Custom pattern
│   │
│   └── 📳 Calibration Haptic (Kalibračná haptica)
│       ├── calibration_vibrate   - Calibration sequence vibration
│       └── calibration_test      - Haptic test during setup
│
├── 📁 user_input (Vstup používateľa)
│   │   Events for patient ACTIONS and RESPONSES
│   │
│   ├── 👆 Finger Input (Vstup prstov)
│   │   ├── finger_press          - Finger pressed (force > threshold)
│   │   ├── finger_release        - Finger released (force < threshold)
│   │   ├── finger_hold_start     - Started holding finger down
│   │   ├── finger_hold_end       - Stopped holding finger down
│   │   └── finger_force_change   - Significant force change detected
│   │
│   ├── 🖐️ Hand Input (Vstup ruky)
│   │   ├── hand_tilt             - Hand tilted (IMU pitch/roll)
│   │   ├── hand_rotate           - Hand rotated (IMU yaw)
│   │   ├── hand_shake            - Shake gesture detected
│   │   └── hand_stable           - Hand returned to stable position
│   │
│   ├── 📱 UI Input (Vstup UI)
│   │   ├── button_click          - Button clicked
│   │   ├── button_press          - Button press started
│   │   ├── button_release        - Button press ended
│   │   └── touch_event           - Touch screen event
│   │
│   ├── ✅ Response Events (Udalosti odpovedí)
│   │   ├── response_correct      - Correct response to stimulus
│   │   ├── response_incorrect    - Incorrect response to stimulus
│   │   ├── response_timeout      - No response within time limit
│   │   ├── response_early        - Response before stimulus (false start)
│   │   └── response_late         - Response after timeout
│   │
│   └── 🎮 Gesture Input (Gestá)
│       ├── gesture_detected      - Gesture recognized
│       ├── gesture_completed     - Gesture completed successfully
│       └── gesture_failed        - Gesture failed/cancelled
│
├── 📁 game_state (Stav hry)
│   │   Events for game LIFECYCLE and PROGRESSION
│   │
│   ├── 🎮 Lifecycle (Životný cyklus)
│   │   ├── game_init             - Game initialization started
│   │   ├── game_start            - Game started (after countdown)
│   │   ├── game_pause            - Game paused
│   │   ├── game_resume           - Game resumed from pause
│   │   ├── game_end              - Game ended normally
│   │   ├── game_abort            - Game aborted by user
│   │   └── game_error            - Game ended due to error
│   │
│   ├── 🔄 Round/Phase Events (Kolo/fáza)
│   │   ├── round_start           - New round started
│   │   ├── round_end             - Round completed
│   │   ├── phase_change          - Game phase changed
│   │   ├── level_up              - Difficulty increased
│   │   └── level_down            - Difficulty decreased
│   │
│   ├── ⏱️ Timer Events (Časovač)
│   │   ├── timer_start           - Timer started
│   │   ├── timer_tick            - Timer tick (periodic)
│   │   ├── timer_warning         - Timer warning (e.g., 10s left)
│   │   ├── timer_expired         - Timer reached zero
│   │   └── timer_stop            - Timer stopped
│   │
│   ├── 📊 Progress Events (Pokrok)
│   │   ├── progress_update       - Progress metric updated
│   │   ├── milestone_reached     - Milestone/achievement reached
│   │   ├── score_update          - Score changed
│   │   └── streak_update         - Combo/streak changed
│   │
│   ├── ⚙️ Config Events (Konfigurácia)
│   │   ├── config_loaded         - Configuration loaded
│   │   ├── config_applied        - Configuration applied
│   │   ├── difficulty_changed    - Difficulty setting changed
│   │   └── parameter_changed     - Game parameter changed
│   │
│   └── 🔧 Calibration (Kalibrácia)
│       ├── calibration_start     - Calibration sequence started
│       ├── calibration_step      - Calibration step completed
│       ├── calibration_complete  - Calibration finished successfully
│       └── calibration_failed    - Calibration failed
│
├── 📁 device_event (Udalosti zariadenia)
│   │   Events related to HARDWARE and CONNECTIVITY
│   │
│   ├── 🔌 Connection (Pripojenie)
│   │   ├── device_connected      - Device connected to streamer
│   │   ├── device_disconnected   - Device disconnected from streamer
│   │   ├── device_reconnecting   - Attempting to reconnect
│   │   └── device_reconnected    - Successfully reconnected
│   │
│   ├── 📡 Streamer (Streamer)
│   │   ├── streamer_connected    - WebSocket connected to streamer
│   │   ├── streamer_disconnected - WebSocket disconnected from streamer
│   │   └── streamer_error        - Streamer communication error
│   │
│   ├── 🔄 Device Control (Ovládanie zariadenia)
│   │   ├── device_reboot         - Device reboot initiated
│   │   ├── device_calibrate      - Device calibration command sent
│   │   └── device_reset          - Device reset command sent
│   │
│   ├── 📊 Device Status (Stav zariadenia)
│   │   ├── device_identified     - Device identification received
│   │   ├── device_battery_low    - Low battery warning (if applicable)
│   │   └── device_firmware_info  - Firmware version info received
│   │
│   └── ⚠️ Device Errors (Chyby zariadenia)
│       ├── device_error          - General device error
│       ├── device_checksum_fail  - Frame checksum failure
│       └── device_timeout        - Device communication timeout
│
├── 📁 recording_event (Udalosti nahrávania)
│   │   Events related to SENSOR DATA RECORDING
│   │
│   ├── 📹 Recording Control (Ovládanie nahrávania)
│   │   ├── recording_start       - Recording started
│   │   ├── recording_stop        - Recording stopped
│   │   └── recording_pause       - Recording paused
│   │
│   └── 📊 Recording Status (Stav nahrávania)
│       ├── recording_saved       - Recording saved to file
│       ├── recording_error       - Recording error occurred
│       └── recording_id_assigned - Recording ID assigned
│
└── 📁 system_event (Systémové udalosti)
    │   Events related to APPLICATION SYSTEM
    │
    ├── 🌐 Network (Sieť)
    │   ├── network_online        - Network connection restored
    │   ├── network_offline       - Network connection lost
    │   └── api_error             - API call failed
    │
    ├── 📱 Application (Aplikácia)
    │   ├── app_focus             - App gained focus
    │   ├── app_blur              - App lost focus
    │   ├── app_visible           - App became visible
    │   └── app_hidden            - App became hidden
    │
    └── ⚠️ Errors (Chyby)
        ├── error_runtime         - Runtime error occurred
        ├── error_validation      - Data validation error
        └── error_unknown         - Unknown error occurred
```

---

## Data Fields by Event Type / Dátové polia podľa typu udalosti

### Visual Stimulus Events

#### `target_shown`
```javascript
{
    position: { x: 100, y: 200 },   // Screen coordinates
    size: { width: 50, height: 50 }, // Target dimensions
    color: "#FF0000",                // Target color
    shape: "circle",                 // circle, square, custom
    target_finger: 3,                // Expected finger (config index)
    target_hand: "left",             // Expected hand
    duration_ms: 2000,               // How long target will be shown
    difficulty: "medium"             // Current difficulty level
}
```

#### `feedback_success` / `feedback_error`
```javascript
{
    message: "Good!",               // Feedback message
    position: { x: 100, y: 200 },   // Display position
    duration_ms: 500,               // Display duration
    intensity: "high"               // low, medium, high
}
```

### Audio Stimulus Events

#### `beep_success` / `beep_error` / `beep_target`
```javascript
{
    frequency: 440,                 // Hz (if applicable)
    duration_ms: 200,               // Sound duration
    volume: 0.8,                    // 0.0 - 1.0
    file: "success.mp3"             // Audio file used
}
```

#### `voice_instruction`
```javascript
{
    text: "Press your index finger", // Spoken text
    language: "sk",                   // Language code
    duration_ms: 2000,                // Estimated duration
    file: "instruction_01.mp3"        // Audio file
}
```

### Haptic Stimulus Events

#### `vibration_cue` / `vibration_success` / `vibration_error`
```javascript
{
    hand: "left",                   // "left" or "right"
    finger: 3,                      // Finger config index (0-4)
    finger_name: "index",           // Finger name
    pwm: 180,                       // PWM value (0-255)
    duration_ms: 300,               // Vibration duration
    pattern: "single"               // single, double, long, custom
}
```

### User Input Events

#### `finger_press` / `finger_release`
```javascript
{
    hand: "left",                   // "left" or "right"
    finger: 3,                      // Finger config index
    finger_name: "index",           // Finger name
    force: 150.5,                   // Current force value
    threshold: 100,                 // Force threshold used
    reaction_time_ms: 450,          // Time since last stimulus
    expected_finger: 3,             // Which finger was expected
    correct: true,                  // Was this the correct finger?
    frame_id_press: 12345           // Frame ID at press time
}
```

#### `response_correct` / `response_incorrect`
```javascript
{
    stimulus_id: "evt_15",          // ID of stimulus event
    stimulus_type: "target_shown",  // Type of stimulus
    reaction_time_ms: 450,          // Response latency
    hand: "left",
    finger: 3,
    force: 150.5,
    expected_finger: 3,
    expected_hand: "left"
}
```

### Game State Events

#### `round_start` / `round_end`
```javascript
{
    round_number: 5,                // Current round
    total_rounds: 10,               // Total planned rounds
    difficulty: "medium",
    score_at_start: 45,             // Score when round started
    score_at_end: 55,               // Score when round ended (round_end only)
    correct_in_round: 2,            // Correct responses in round
    errors_in_round: 1              // Errors in round
}
```

#### `game_start` / `game_end`
```javascript
{
    game_id: "reaction-trainer-001",
    config: { /* game configuration */ },
    duration_planned_seconds: 60,
    // For game_end only:
    duration_actual_seconds: 58.5,
    final_score: 450,
    total_stimuli: 20,
    correct_responses: 18,
    accuracy_percent: 90.0,
    average_reaction_time_ms: 425
}
```

### Device Events

#### `device_connected` / `device_disconnected`
```javascript
{
    hand: "left",
    port: "/dev/tty.usbmodem001",
    uid: 12345,
    uid_hex: "0x3039",
    firmware_version: 231,          // FW 2.31
    timestamp: 1705312800000
}
```

#### `device_reboot`
```javascript
{
    hand: "left",
    port: "/dev/tty.usbmodem001",
    reason: "user_request",         // user_request, calibration_failed, error
    initiated_by: "game"            // game, user, system
}
```

---

## Usage Examples / Príklady použitia

### Basic Event Logging

```javascript
import { GameEventsLogger } from './js/game-events.js';

const events = new GameEventsLogger();

// Start logging when game begins
events.start();

// Log visual stimulus
events.logVisual('target_shown', {
    position: { x: 200, y: 150 },
    color: '#FF0000',
    target_finger: 3,
    target_hand: 'left'
});

// Log audio
events.logAudio('beep_target', {
    frequency: 440,
    duration_ms: 100
});

// Log user response
events.logUserInput('finger_press', {
    hand: 'left',
    finger: 3,
    force: 175,
    reaction_time_ms: 423,
    correct: true
});

// Log game state
events.logGameState('round_end', {
    round_number: 5,
    score_at_end: 150
});

// Stop logging when game ends
events.stop();

// Export for saving
const exportData = events.export();
```

### Correlating Events with Sensor Data

```javascript
// Update frame ID on each sample for accurate correlation
game.callbacks.onSample = (sample) => {
    events.updateFrameId(sample.frameId);
    // ... process sample
};

// Events will now have accurate frame_id for correlation
events.logVisual('target_shown', { ... });
// This event's frame_id can be used to find corresponding sensor data
```

### Filtering Events for Analysis

```javascript
// Get all visual stimuli
const visualEvents = events.getEventsByCategory('visual_stimulus');

// Get all user responses
const responses = events.getEventsByCategory('user_input');

// Calculate reaction times
const reactionTimes = responses
    .filter(e => e.type === 'response_correct')
    .map(e => e.data.reaction_time_ms);

const avgReactionTime = reactionTimes.reduce((a, b) => a + b, 0) / reactionTimes.length;
```

---

## Best Practices / Osvedčené postupy

### 1. Log Every Stimulus
```javascript
// BAD - stimulus not logged
showTarget();

// GOOD - stimulus logged before display
events.logVisual('target_shown', { ... });
showTarget();
```

### 2. Include Complete Data
```javascript
// BAD - missing context
events.logUserInput('finger_press', { force: 150 });

// GOOD - complete context
events.logUserInput('finger_press', {
    hand: 'left',
    finger: 3,
    finger_name: 'index',
    force: 150,
    threshold: 100,
    reaction_time_ms: 423,
    expected_finger: 3,
    correct: true
});
```

### 3. Log State Transitions
```javascript
// Log all significant state changes
events.logGameState('difficulty_changed', {
    from: 'easy',
    to: 'medium',
    reason: 'performance_threshold'
});
```

### 4. Handle Device Events
```javascript
// Log device events for troubleshooting
streamer.on('device_disconnected', (data) => {
    events.log('device_event', 'device_disconnected', {
        hand: data.hand,
        port: data.port,
        during_gameplay: game.state === 'RUNNING'
    });
});
```

---

## Event Export Format / Formát exportu udalostí

When saving game results, events are exported in this format:

```javascript
{
    "game_events": [
        {
            "id": "evt_1",
            "category": "game_state",
            "type": "game_start",
            "timestamp_ms": 0,
            "frame_id": 0,
            "system_time": 1705312800000,
            "data": {}
        },
        // ... more events
    ],
    "summary": {
        "total_events": 156,
        "start_time": 1705312800000,
        "duration_ms": 60000,
        "categories": {
            "visual_stimulus": 40,
            "audio_stimulus": 40,
            "haptic_stimulus": 20,
            "user_input": 45,
            "game_state": 11
        }
    }
}
```

---

## Version History / História verzií

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2025-01-15 | Initial schema definition |
| 1.1.0 | 2025-XX-XX | Added device_event, recording_event, system_event categories |
