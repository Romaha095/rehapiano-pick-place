# RehaPiano Web Client Template

Template pre vytvorenie rehabilitacnych hier pre RehaPiano system.

## Prehled

Tento template poskytuje zakladnu strukturu a funkcionalitu pre webove hry RehaPiano:

- **WebSocket pripojenie** k streameru (senzorove data)
- **Datovy model (SDT)** pre pracu so senzorovymi datami
- **Health checker** pre overenie pripojenia zariadeni
- **Kalibracia** pred zaciatkom hry
- **Logovanie udalosti** (vizualne, zvukove, hapticke stimuly)
- **Preklady** (SK/EN)
- **Docker** kontajnerizacia
- **CI/CD** pipeline pre GitLab

## Rychly start

### Lokalne testovanie

```bash
# Otvorte index.html priamo v prehliadaci
# Alebo pouzite lokalny HTTP server:
python -m http.server 8080

# Pristup na:
# http://localhost:8080?dev=true&game_id=test-game
```

### Docker

```bash
# Build a spustenie
docker-compose up -d

# Pristup na:
# http://localhost:8080?game_id=test-game
```

## Struktura projektu

```
app-template-web-client/
├── index.html              # Hlavna HTML stranka
├── game-config.yaml        # Konfiguracia pre doctor portal (DOLEZITE!)
├── css/
│   └── styles.css          # Zakladne styly
├── js/
│   ├── config.js           # Konfiguracia a konstanty
│   ├── streamer.js         # WebSocket klient pre streamer
│   ├── data-model.js       # SDT - datove modely (SensorSample, HandState)
│   ├── health-checker.js   # Kontrola pripojenia zariadeni
│   ├── game-events.js      # Logovanie udalosti hry
│   ├── translations.js     # i18n system
│   └── app.js              # Hlavny kontroler hry
├── i18n/
│   ├── sk.json             # Slovenske preklady
│   └── en.json             # Anglicke preklady
├── assets/
│   ├── images/             # Obrazky
│   └── audio/              # Zvuky
├── Dockerfile              # Docker build
├── nginx.conf              # Nginx konfiguracia
├── docker-compose.yml      # Docker Compose
└── .gitlab-ci.yml          # CI/CD pipeline
```

## Game Config (game-config.yaml)

**DOLEZITE:** Kazda hra musi mat `game-config.yaml` subor!

Tento subor definuje:
- **Metadata** - nazov, popis, kategoria hry
- **Parameters** - parametre konfigurovatelne doktorom
- **Result Schema** - struktura vysledkov hry
- **Localization** - preklady pre UI
- **Accessibility** - pristupnost pre pacientov

### Priklad parametra

```yaml
parameters:
  - name: game_duration_seconds
    type: integer
    default: 60
    min: 30
    max: 300
    unit: "s"
    doctor_configurable: true
    importance: high
    description:
      sk: "Celkova dlzka hry"
      en: "Total game duration"
```

### Typy parametrov

| Typ | Popis | Priklad |
|-----|-------|---------|
| `integer` | Cele cislo | `min: 1, max: 100` |
| `float` | Desatinne cislo | `min: 0.0, max: 1.0, step: 0.1` |
| `boolean` | Ano/Nie | `default: true` |
| `enum` | Vyber z hodnot | `values: ["easy", "medium", "hard"]` |

### Result Schema

Kazda hra musi vraciat tieto zakladne polia:
- `game_id` - ID hernej session
- `actual_duration_seconds` - Skutocna dlzka hry
- `timestamp` - Casova znacka dokoncenia

Plus game-specific polia (score, accuracy, atd.)

## URL Parametre

Hra prijima konfiguracne parametre cez URL:

| Parameter | Popis | Priklad |
|-----------|-------|---------|
| `game_id` | Jedinecny identifikator hry (povinny) | `my-game-123` |
| `player_number` | Cislo hraca (1 alebo 2) | `1` |
| `finger` | Index prsta (0-4) | `3` (ukazovak) |
| `duration` | Trvanie hry v sekundach | `60` |
| `countdown` | Odpocet pred hrou v sekundach | `3` |
| `lang` | Jazyk (sk/en) | `sk` |
| `dev` | DEV mod (true/false) | `true` |

Priklad URL:
```
http://localhost:8080?game_id=balance-123&finger=3&duration=60&lang=sk&dev=true
```

## Indexovanie prstov

**DOLEZITE:** Rozne casti systemu pouzivaju rozne indexovanie!

### Config Index (URL parameter `finger`)

| Index | Prst SK | Prst EN |
|-------|---------|---------|
| 0 | Malicek | Little |
| 1 | Prstenik | Ring |
| 2 | Prostrednik | Middle |
| 3 | Ukazovak | Index |
| 4 | Palec | Thumb |

### ADC Index (v sample.adc[])

| Index | Prst |
|-------|------|
| 0 | (dummy) |
| 1 | Malicek |
| 2 | Prstenik |
| 3 | Prostrednik |
| 4 | Ukazovak |
| 5 | Palec |

### Haptic Index (API /api/haptic)

| Index | Prst |
|-------|------|
| 0 | Palec |
| 1 | Ukazovak |
| 2 | Prostrednik |
| 3 | Prstenik |
| 4 | Malicek |

Pouzivajte `FINGER_MAP` z `config.js` pre konverziu:

```javascript
import { FINGER_MAP } from './js/config.js';

const fingerInfo = FINGER_MAP[configIndex];
// fingerInfo.adcIndex - pre citanie ADC hodnoty
// fingerInfo.hapticIndex - pre hapticku spatnu vazbu
```

## Implementacia vlastnej hry

### 1. Upravte `index.html`

Nahradte obsah `<main id="game">` vlastnou hernou logikou.

### 2. Implementujte callbacks v `<script type="module">`

```javascript
// Spracovanie senzorovych dat
game.callbacks.onSample = (sample) => {
    const force = sample.fingers.index; // Sila ukazovakom
    const tilt = sample.getTilt(); // Naklon ruky

    // Vasa herna logika...
};

// Aktualizacia hry (10 Hz)
game.callbacks.onGameTick = (elapsed, remaining) => {
    // Aktualizacia UI, kontrola podmienok...
};

// Koniec hry
game.callbacks.onGameEnd = (results) => {
    // Vypocet finalneho skore
    results.score = calculateScore();
};
```

### 3. Logovanie udalosti

Pre neskorsi vyskum je dolezite logovat vsetky stimuly:

```javascript
// Vizualny stimul
game.events.logVisual('target_shown', { position: 'left', color: 'red' });

// Zvukovy stimul
game.events.logAudio('beep', { frequency: 440, duration: 200 });

// Hapticka spatna vazba
game.events.logHaptic('vibration', { hand: 'left', finger: 3, pwm: 180 });

// Reakcia uzivatela
game.events.logUserInput('finger_press', { finger: 3, force: 150 });
```

### 4. Hapticka spatna vazba

```javascript
// Trigger vibracie na lavej ruke, ukazovak, 180 PWM, 300ms
await game.triggerHaptic('left', 3, 180, 300);
```

## DEV vs PROD mod

- **DEV mod** (`?dev=true`):
  - Zobrazuje debug panel s aktualnymi hodnotami
  - Loguje do konzoly
  - Ulahcuje vyvoj a testovanie

- **PROD mod** (predvoleny):
  - Debug panel skryty
  - Minimalne logovanie
  - Produkcia

## Zivotny cyklus hry

1. **INIT** - Inicializacia, nacitanie prekladov
2. **CONNECTING** - Pripajanie k streameru
3. **HEALTH_CHECK** - Overenie pripojenia zariadeni
4. **CALIBRATING** - Kalibracia senzorov
5. **COUNTDOWN** - Odpocet pred hrou
6. **RUNNING** - Hra bezi
7. **FINISHING** - Ukoncovanie, ukladanie
8. **RESULTS** - Zobrazenie vysledkov

## API Endpointy

### Streamer (port 5555)

- `ws://localhost:5555/ws` - WebSocket pre senzorove data
- `POST /api/calibration` - Kalibracia
- `POST /api/haptic` - Hapticka spatna vazba
- `POST /api/ws-recording/start` - Spustenie nahravania
- `POST /api/ws-recording/stop` - Zastavenie nahravania

### Main App (port 8081)

- `GET /api/health` - Health check
- `POST /api/game-data/{game_id}` - Odoslanie vysledkov
- `POST /api/stop-game/{game_id}` - Ukoncenie hry

## Preklady

Pridajte vlastne preklady do `i18n/sk.json` a `i18n/en.json`:

```json
{
    "mygame.instruction": "Stlacte prst ked svieti zelena",
    "mygame.success": "Spravne!",
    "mygame.fail": "Nespravne, skuste znova"
}
```

Pouzitie:

```javascript
import { t } from './js/translations.js';

instructionEl.textContent = t('mygame.instruction');
```

## Docker nasadenie

### Build

```bash
docker build -t my-game:1.0.0 .
```

### Push do Harbor

```bash
docker login harbor.stuba.sk
docker tag my-game:1.0.0 harbor.stuba.sk/rehapiano/my-game:1.0.0
docker push harbor.stuba.sk/rehapiano/my-game:1.0.0
```

### CI/CD

Pipeline automaticky:
1. Kontroluje kvalitu kodu (lint)
2. Buduje Docker image
3. Pushuje do Harbor registra

Potrebne CI/CD premenne:
- `HARBOR_URL`
- `HARBOR_USER`
- `HARBOR_PASSWORD`
- `HARBOR_PROJECT`

## Troubleshooting

### Streamer nepripojeny

- Overte ci bezi streamer na porte 5555
- Skontrolujte konzolu pre chybove hlasenia

### Zariadenie nepripojena

- Overte USB pripojenie RehaPiano zariadenia
- Skontrolujte ci streamer rozpoznal zariadenie

### Haptic nefunguje

- Overte spravne indexovanie prsta (hapticIndex)
- Skontrolujte ci je zariadenie pripojena

### Vysledky sa neulozili

- Overte ci bezi main-app na porte 8081
- Skontrolujte network tab v dev tools

## Dokumentacia pre AI asistentov

Pozrite `CLAUDE.md` pre podrobne instrukcie pre AI asistentov pri generovani hier.

## Licencia

Tento projekt je sucastou APVV vyskumneho projektu RehaPiano.
