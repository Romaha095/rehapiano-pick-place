# APP_DESCRIPTION.md - Game Definition Template

> **Purpose**: This file serves as the primary specification document for your rehabilitation game/application.
> Fill out all sections to provide a complete description of your game for developers, stakeholders, and AI assistants.

---

## 1. Basic Information / Základné informácie

| Field / Pole | Value / Hodnota |
|--------------|-----------------|
| **App Name / Názov aplikácie** | `[Your Game Name / Názov vašej hry]` |
| **App ID** (unique identifier) | `[e.g., reaction-trainer-v1]` |
| **Version / Verzia** | `1.0.0` |
| **Category / Kategória** | `[rehabilitation / diagnostic / benchmark / demo]` |
| **Author / Autor** | `[Name / Meno]` |
| **Contact / Kontakt** | `[email@example.com]` |
| **Created / Vytvorené** | `[YYYY-MM-DD]` |
| **Last Updated / Posledná aktualizácia** | `[YYYY-MM-DD]` |

---

## 2. Purpose & Goals / Účel a ciele

### 2.1 Main Purpose / Hlavný účel
<!-- Describe what this game/application does and why it exists -->
<!-- Opíšte, čo táto hra/aplikácia robí a prečo existuje -->

```
[Write here / Napíšte sem]
```

### 2.2 Therapeutic Goals / Terapeutické ciele
<!-- What rehabilitation outcomes should this game achieve? -->
<!-- Aké rehabilitačné výsledky by mala táto hra dosiahnuť? -->

- [ ] Fine motor control / Jemná motorika
- [ ] Grip strength / Sila úchopu
- [ ] Finger dexterity / Obratnosť prstov
- [ ] Reaction time improvement / Zlepšenie reakčného času
- [ ] Hand-eye coordination / Koordinácia ruka-oko
- [ ] Range of motion / Rozsah pohybu
- [ ] Proprioception / Propriocepcia
- [ ] Other / Iné: `[specify / špecifikujte]`

### 2.3 Clinical Use Cases / Klinické použitie
<!-- Which patient conditions is this designed for? -->
<!-- Pre aké stavy pacientov je toto navrhnuté? -->

- [ ] Stroke rehabilitation / Rehabilitácia po mozgovej príhode
- [ ] Parkinson's disease / Parkinsonova choroba
- [ ] Multiple sclerosis (MS) / Skleróza multiplex
- [ ] Traumatic brain injury / Traumatické poranenie mozgu
- [ ] Peripheral nerve injury / Periférne poranenie nervov
- [ ] Post-surgical recovery / Pooperačná rehabilitácia
- [ ] General assessment / Všeobecné hodnotenie
- [ ] Research / benchmark / Výskum / benchmark
- [ ] Other / Iné: `[specify / špecifikujte]`

---

## 3. Target Audience / Cieľová skupina

### 3.1 Primary Users / Primárni používatelia
<!-- Who will use this game? -->

- [ ] Patients (adults) / Pacienti (dospelí)
- [ ] Patients (children) / Pacienti (deti)
- [ ] Patients (elderly) / Pacienti (seniori)
- [ ] Clinicians/therapists / Klinici/terapeuti
- [ ] Researchers / Výskumníci
- [ ] Developers (demo/test) / Vývojári (demo/test)

### 3.2 Required Abilities / Požadované schopnosti
<!-- What minimum abilities does the patient need? -->

| Ability / Schopnosť | Required / Požadované | Notes / Poznámky |
|---------------------|----------------------|------------------|
| Vision / Zrak | Yes/No/Partial | `[details]` |
| Hearing / Sluch | Yes/No/Partial | `[details]` |
| Finger movement / Pohyb prstov | Yes/No/Partial | `[details]` |
| Wrist movement / Pohyb zápästia | Yes/No/Partial | `[details]` |
| Cognitive function / Kognitívne funkcie | Yes/No/Partial | `[details]` |

---

## 4. Game Concept / Koncept hry

### 4.1 Core Gameplay / Základná hrateľnosť
<!-- Describe the main game mechanic in 2-3 sentences -->
<!-- Opíšte hlavnú hernú mechaniku v 2-3 vetách -->

```
[Write here / Napíšte sem]
```

### 4.2 Game Flow / Priebeh hry
<!-- Step-by-step description of how the game progresses -->
<!-- Krok za krokom opíšte, ako hra prebieha -->

1. **Start / Štart**: `[What happens when game starts]`
2. **Main loop / Hlavná slučka**: `[Core gameplay repeated]`
3. **Progression / Progresia**: `[How difficulty/challenge changes]`
4. **End condition / Podmienka ukončenia**: `[When/how game ends]`
5. **Results / Výsledky**: `[What metrics are shown]`

### 4.3 Input Methods / Vstupné metódy
<!-- What sensors/inputs does the game use? -->

| Input Type / Typ vstupu | Used / Používané | Description / Popis |
|-------------------------|------------------|---------------------|
| Finger force (tensometers) | Yes/No | `[which fingers, how]` |
| IMU - Tilt (pitch/roll) | Yes/No | `[for what purpose]` |
| IMU - Rotation (yaw) | Yes/No | `[for what purpose]` |
| IMU - Acceleration | Yes/No | `[for what purpose]` |
| Single hand | Yes/No | `[left/right/configurable]` |
| Both hands | Yes/No | `[simultaneous/alternating]` |

### 4.4 Success Criteria / Kritériá úspechu
<!-- How does the player succeed/fail? -->

```
[Describe what constitutes success, partial success, or failure]
[Opíšte, čo predstavuje úspech, čiastočný úspech alebo neúspech]
```

---

## 5. Visual Design / Vizuálny dizajn

### 5.1 Overall Style / Celkový štýl
<!-- Describe the visual aesthetic -->

- [ ] Minimalist / Minimalistický
- [ ] Colorful / Farebný
- [ ] Medical/clinical / Medicínsky/klinický
- [ ] Gamified / Herný
- [ ] Abstract / Abstraktný
- [ ] Realistic / Realistický
- [ ] Other / Iné: `[specify]`

### 5.2 Color Scheme / Farebná schéma
<!-- Define primary colors used -->

| Purpose / Účel | Color / Farba | Hex Code |
|----------------|---------------|----------|
| Background / Pozadie | `[e.g., dark gray]` | `#2d2d2d` |
| Primary action / Primárna akcia | `[e.g., blue]` | `#2196F3` |
| Success / Úspech | `[e.g., green]` | `#4CAF50` |
| Error / Chyba | `[e.g., red]` | `#F44336` |
| Target/stimulus / Cieľ/podnet | `[e.g., yellow]` | `#FFEB3B` |

### 5.3 UI Layout Sketch / Náčrt rozloženia UI
<!-- ASCII art or description of screen layout -->

```
┌──────────────────────────────────────────┐
│ [Header: Timer | Score | Status]         │
├──────────────────────────────────────────┤
│                                          │
│                                          │
│           [Main Game Area]               │
│                                          │
│                                          │
├──────────────────────────────────────────┤
│ [Footer: Instructions | Hand Status]     │
└──────────────────────────────────────────┘
```

### 5.4 Visual Assets Required / Potrebné vizuálne prvky
<!-- List images, icons, animations needed -->

| Asset | Description / Popis | Format | Size |
|-------|---------------------|--------|------|
| `[asset_name.png]` | `[description]` | PNG/SVG | `[WxH]` |

### 5.5 Reference Images / Referenčné obrázky
<!-- Link or attach reference images, mockups, wireframes -->

![Mockup 1](./assets/images/mockup-1.png)
*Caption: [Description of mockup]*

---

## 6. Audio Design / Zvukový dizajn

### 6.1 Sound Effects / Zvukové efekty

| Sound / Zvuk | Trigger / Spúšťač | File / Súbor | Duration |
|--------------|-------------------|--------------|----------|
| Success beep / Úspešný tón | Correct response | `success.mp3` | 200ms |
| Error beep / Chybový tón | Wrong response | `error.mp3` | 300ms |
| Start cue / Štartovací signál | Game start | `start.mp3` | 500ms |
| Target appear / Objavenie cieľa | Stimulus shown | `target.mp3` | 100ms |

### 6.2 Background Music / Hudba na pozadí
<!-- Is background music used? -->

- [ ] No background music / Bez hudby
- [ ] Ambient/calm / Ambientná/pokojná
- [ ] Motivational / Motivačná
- [ ] Adaptive (changes with gameplay) / Adaptívna

---

## 7. Haptic Feedback / Haptická spätná väzba

### 7.1 Vibration Patterns / Vzory vibrácií

| Event / Udalosť | Fingers / Prsty | PWM | Duration (ms) | Pattern |
|-----------------|-----------------|-----|---------------|---------|
| Target finger cue | Active finger | 180 | 200 | Single pulse |
| Success feedback | All fingers | 150 | 100 | Short pulse |
| Error feedback | Active finger | 200 | 500 | Long buzz |

### 7.2 Haptic Strategy / Haptická stratégia

```
[Describe when and how haptic feedback is used for guidance, feedback, or stimulation]
[Opíšte, kedy a ako sa haptická spätná väzba používa na vedenie, spätnú väzbu alebo stimuláciu]
```

---

## 8. Game Logic / Herná logika

### 8.1 State Diagram / Stavový diagram
<!-- Describe game states and transitions -->

```
[INIT] → [CONNECTING] → [HEALTH_CHECK] → [CALIBRATING]
                                              ↓
[RESULTS] ← [FINISHING] ← [RUNNING] ← [COUNTDOWN]
```

### 8.2 Difficulty Levels / Úrovne obtiažnosti

| Level | Parameter Changes | Target Audience |
|-------|-------------------|-----------------|
| Easy / Ľahká | `[slower timing, larger targets, lower threshold]` | `[beginners, severe impairment]` |
| Medium / Stredná | `[default values]` | `[moderate impairment]` |
| Hard / Ťažká | `[faster timing, smaller targets, higher threshold]` | `[mild impairment, assessment]` |

### 8.3 Scoring System / Bodovací systém

```
[Describe how score is calculated]
[Opíšte, ako sa vypočítava skóre]

Example:
- Base points per correct response: 10
- Time bonus: +5 points if reaction < 500ms
- Streak bonus: 2x multiplier after 5 consecutive correct
- Penalty for wrong response: -5 points
```

### 8.4 Algorithm / Algoritmus
<!-- Pseudocode or flowchart of main game algorithm -->

```javascript
// Pseudocode example
while (gameRunning) {
    showStimulus(randomFinger);
    startTimer();

    waitForResponse(timeout);

    if (correctFingerPressed) {
        calculateReactionTime();
        addScore();
        playSuccessSound();
    } else {
        playErrorSound();
    }

    wait(intervalBetweenStimuli);
}
```

---

## 9. Configuration Parameters / Konfiguračné parametre

### 9.1 Doctor-Configurable Parameters / Parametre konfigurovateľné lekárom
<!-- List parameters that doctors can adjust per patient -->
<!-- Mark which are REQUIRED (max 10) vs OPTIONAL -->

| Parameter | Type | Default | Range | Required | Description |
|-----------|------|---------|-------|----------|-------------|
| `game_duration_seconds` | integer | 60 | 30-300 | **YES** | Game duration |
| `finger` | enum | 3 | 0-4 | **YES** | Active finger index |
| `difficulty` | enum | medium | easy/medium/hard | **YES** | Difficulty level |
| `force_threshold` | float | 100 | 50-500 | NO | Press detection threshold |
| `haptic_feedback` | boolean | true | - | NO | Enable haptics |
| `countdown_seconds` | integer | 3 | 1-10 | NO | Countdown duration |

### 9.2 Hidden/Advanced Parameters / Skryté/pokročilé parametre
<!-- Parameters not shown to doctors but can be configured -->

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `sample_rate_hz` | integer | 100 | Sensor polling rate |
| `debug_mode` | boolean | false | Enable debug logging |

---

## 10. Output Data / Výstupné dáta

### 10.1 Result Schema / Schéma výsledkov
<!-- What data does this game produce? -->

| Field | Type | Required | Unit | Description |
|-------|------|----------|------|-------------|
| `final_score` | integer | YES | - | Total game score |
| `actual_duration_seconds` | float | YES | s | Actual play time |
| `total_stimuli` | integer | NO | - | Number of stimuli shown |
| `correct_responses` | integer | NO | - | Correct response count |
| `accuracy_percent` | float | NO | % | Accuracy rate |
| `average_reaction_time_ms` | float | NO | ms | Mean reaction time |
| `min_reaction_time_ms` | float | NO | ms | Fastest reaction |
| `max_reaction_time_ms` | float | NO | ms | Slowest reaction |
| `force_profile` | array | NO | - | Force values per response |

### 10.2 Event Types Generated / Generované typy udalostí
<!-- Which events will this game log? See EVENT_SCHEMA.md -->

| Category | Event Types |
|----------|-------------|
| visual_stimulus | `target_shown`, `target_hidden`, `feedback_displayed` |
| audio_stimulus | `beep_success`, `beep_error`, `cue_played` |
| haptic_stimulus | `vibration_cue`, `vibration_feedback` |
| user_input | `finger_press`, `finger_release` |
| game_state | `round_start`, `round_end`, `difficulty_changed` |

---

## 11. Accessibility / Prístupnosť

### 11.1 Accessibility Features / Funkcie prístupnosti

- [ ] High contrast mode / Režim vysokého kontrastu
- [ ] Large text option / Možnosť veľkého textu
- [ ] Audio cues for visual impairment / Zvukové signály pre zrakovo postihnutých
- [ ] Visual cues for hearing impairment / Vizuálne signály pre sluchovo postihnutých
- [ ] Single-hand mode / Režim jednej ruky
- [ ] Adjustable timing / Nastaviteľné časovanie
- [ ] Screen reader compatible / Kompatibilné s čítačkou obrazovky

### 11.2 Localization / Lokalizácia

- [x] Slovak (SK) / Slovenčina
- [x] English (EN) / Angličtina
- [ ] Other / Iné: `[specify]`

---

## 12. Technical Requirements / Technické požiadavky

### 12.1 Browser Support / Podpora prehliadačov

- [x] Chrome 90+
- [x] Firefox 88+
- [x] Edge 90+
- [ ] Safari 14+ (if needed)

### 12.2 Performance Targets / Výkonnostné ciele

| Metric | Target | Notes |
|--------|--------|-------|
| Frame rate | 60 FPS | Smooth animations |
| Input latency | < 10ms | Critical for reaction time games |
| Memory usage | < 100MB | Efficient for edge devices |
| Load time | < 3s | Fast startup |

### 12.3 External Dependencies / Externé závislosti
<!-- List any external libraries or APIs -->

| Dependency | Version | Purpose | Required |
|------------|---------|---------|----------|
| None (vanilla JS) | - | - | - |

---

## 13. Testing Checklist / Kontrolný zoznam testovania

### 13.1 Functional Tests / Funkčné testy

- [ ] Game starts without hardware (shows appropriate error)
- [ ] Game connects to streamer
- [ ] Health check identifies connected hands
- [ ] Calibration runs correctly
- [ ] Countdown displays and counts down
- [ ] Main gameplay responds to sensor input
- [ ] Score updates correctly
- [ ] Timer counts down accurately
- [ ] Game ends at correct time
- [ ] Results are saved to main-app
- [ ] Exit button works correctly
- [ ] All events are logged

### 13.2 Edge Cases / Hraničné prípady

- [ ] Device disconnection during gameplay
- [ ] Rapid repeated inputs
- [ ] Very slow/no inputs (timeout handling)
- [ ] Maximum duration reached
- [ ] Network disconnection

---

## 14. Version History / História verzií

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | YYYY-MM-DD | Initial release |

---

## 15. Additional Notes / Ďalšie poznámky

<!-- Any additional information, constraints, or considerations -->

```
[Write any additional notes here]
[Napíšte akékoľvek ďalšie poznámky sem]
```

---

## 16. Attachments / Prílohy

<!-- Link to additional documents, research papers, design files -->

- [ ] Wireframes / mockups
- [ ] Research papers / references
- [ ] Clinical protocol documents
- [ ] User testing feedback

---

**Document Status / Stav dokumentu**: `[Draft / Review / Approved / Final]`

**Last Reviewed By / Naposledy skontroloval**: `[Name, Date]`
