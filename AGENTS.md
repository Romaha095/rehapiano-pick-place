# Repository Guidelines

## Project Structure & Module Organization

Этот репозиторий — шаблон веб‑игры для RehaPiano. Основная точка входа — `index.html` (UI и игровая логика). Код SDK модулей лежит в `js/` (`app.js`, `streamer.js`, `data-model.js`, `health-checker.js`, `game-events.js`, `translations.js`). Стили — в `css/`, локализации — в `i18n/`, ассеты — в `assets/`. Конфигурация игры описывается в `game-config.yaml`, спецификация — в `APP_DESCRIPTION.md`. Для глубокого контекста есть `DEVELOPER_GUIDE.md` и `EVENT_SCHEMA.md`.

## Build, Test, and Development Commands

- `python -m http.server 8080` — локальный запуск без Docker; открыть `http://localhost:8080?dev=true&game_id=test-game`.
- `docker-compose up -d` — запуск контейнера nginx; открыть `http://localhost:8080?game_id=test-game`.

## Coding Style & Naming Conventions

Код — ES modules, 4 пробела, именование функций/классов в `camelCase`/`PascalCase`. Для игровых коллбеков используйте `game.callbacks.*`. Для публичных функций и сложной логики требуется JSDoc. В hot‑path (`onSample`, ~100Hz) избегайте лишних аллокаций и O(n) операций; используйте буферы и инкрементальные расчёты.

## Testing Guidelines

Автоматических тестов в репозитории нет. Для ручной проверки используйте DEV‑режим `?dev=true` и следите за логами консоли и событием `game.events.*`.

## Commit & Pull Request Guidelines

История Git в этом каталоге отсутствует, поэтому принятые правила коммитов не определены. Рекомендуемый формат: `type(scope): summary` (например, `feat(ui): add calibration hint`). В PR добавляйте краткое описание, параметры запуска (URL), скриншоты/видео UI, и перечень проверенных сценариев.

## Agent-Specific Instructions

Перед изменениями прочитайте `CLAUDE.md` и разделы архитектуры в `DEVELOPER_GUIDE.md` — они содержат обязательные требования к структуре кода и логированию событий.
