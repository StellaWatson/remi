# VoiceTodo Mobile (Phase 4)

Expo + React Native (TypeScript) mobile shell for VoiceTodo.

## What Phase 4 includes

- Expo Router app with auth guard (`Stack.Protected`)
- Auth screens: register + login (JWT access/refresh via backend)
- Task screens: Today / Upcoming / Done / Settings
- Manual task create/edit/delete + complete/reopen
- TanStack Query for server state
- Offline cache: persisted query cache (`expo-sqlite/kv-store`)
- Offline mutation queue: SQLite (`expo-sqlite`) with replay on reconnect
- Tokens stored in `expo-secure-store` (never AsyncStorage)
- EAS development-build config (`eas.json`)

## Prereqs

- Node 20+ / npm
- Xcode (iOS simulator, macOS only) and/or Android Studio + emulator
- Backend running locally (`../backend`)

## Setup

```bash
cd mobile
cp .env.example .env.local   # optional; defaults to Android emulator localhost mapping
npm install
```

Set the backend URL in `.env.local`:

```bash
# Android emulator -> host machine backend
EXPO_PUBLIC_API_URL=http://10.0.2.2:8000

# Physical device -> your computer LAN IP
# EXPO_PUBLIC_API_URL=http://192.168.1.20:8000

# iOS simulator
# EXPO_PUBLIC_API_URL=http://localhost:8000
```

Start the backend first (from `../backend`, with a configured `.env`/DB):

```bash
cd ../backend
source .venv/bin/activate
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

`--host 0.0.0.0` is required for Android emulator / physical devices.

## Run (development build)

This project includes native modules (`expo-sqlite`, `expo-secure-store`, dev client), so use a development build.

```bash
# install/build dev client on Android emulator or connected device
npx expo run:android

# or iOS simulator (macOS)
npx expo run:ios

# start Metro for an existing dev build
npm run start
```

EAS build (cloud):

```bash
npx eas build --profile development --platform android
```

## Tests / checks

```bash
npm run typecheck
npm run lint
npm test
```

## Manual verification (Phase 4 acceptance)

1. Start backend on `http://0.0.0.0:8000`.
2. Start app on Android emulator (`EXPO_PUBLIC_API_URL=http://10.0.2.2:8000`).
3. Register a new account (email + password + IANA timezone).
4. Create a task with title + due date/time; confirm it appears in Today/Upcoming.
5. Edit the task title/time; confirm change persists after pull-to-refresh.
6. Mark task done; confirm it moves to Done; reopen it.
7. Delete a task; confirm it disappears.
8. Offline sync:
   - turn off network (emulator airplane mode / disable wifi+data),
   - create/edit/complete a task,
   - confirm the UI shows “waiting to sync” / offline banner,
   - re-enable network,
   - confirm pending changes sync and the task list refreshes from server.
9. Kill and relaunch app; confirm session is restored (SecureStore token) and cached tasks render.

## Maestro smoke (optional)

```bash
maestro test .maestro/smoke.yaml
```

Requires Maestro installed and an Android emulator/device with the dev build installed.

## Notes / known limitations

- Emulator/device manual acceptance was **not** executed in this environment; only typecheck/lint/Jest were run here.
- Voice input is Phase 5; wake word is Phase 5b. The mic flow is intentionally not implemented.
- Google Calendar is Phase 6b (Settings shows a placeholder).
- Offline queue uses last-write-wins replay; conflicts across devices are resolved by server state on the next refetch.
- The sync queue stores task payloads locally in SQLite for replay (not auth tokens). Auth tokens remain in SecureStore.
- Web is not a supported target for the secure/offline native flow; use Android/iOS dev builds.
