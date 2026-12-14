# VoiceTodo — Low-Fidelity Wireframes, Accessibility & Mascot Spec

**Viewport Baseline:** Mobile-first `375px–430px`  
**Themes:** Light & Dark mode (token-driven)  
**Accessibility:** Minimum `48x48dp` touch targets, explicit `accessibilityLabel` / `accessibilityRole` / `accessibilityLiveRegion`, **WCAG 2.1 AA** contrast (`>= 4.5:1` normal text, `>= 3:1` large text & UI borders/icons).

---

## 1. Mascot States (Remi the White Rabbit)

Base placeholder asset stored at `/mobile/assets/remi-mascot-placeholder.jpg` (swap-ready in `/mobile/assets/`). Final custom state artwork & licensing check are deferred to **Later**.

| State | Visual Treatment (Placeholder + UI Overlay) | Where Shown | Screen-Reader Label |
|---|---|---|---|
| **Listening** | Remi centered with perked ears + animated concentric sound ring (`#0EA5E9` / `#38BDF8`) | Voice Listening Sheet & Wake-Word active pill | `"Remi is listening for your voice"` (`liveRegion="polite"`) |
| **Speaking** | Remi with animated speech-wave badge beside mouth while `expo-speech` speaks | Active reminder banner / Read My Day modal | `"Remi is speaking your reminder"` |
| **Empty** | Calm Remi illustration with subtle soft shadow + encouraging copy | Empty Today / Upcoming / Done tabs | `"All caught up. Tap the microphone to add a reminder."` |
| **Sleeping** | Dimmed/soft-opacity Remi with `zZz` badge | Always-listening paused/off or quiet hours | `"Remi is resting. Always-listening is off."` |

---

## 2. Color & Accessibility Tokens (WCAG AA)

| Token | Light Theme | Dark Theme | Contrast Target |
|---|---|---|---|
| `bg.primary` | `#FFFFFF` | `#0F172A` | Canvas background |
| `bg.card` | `#F8FAFC` | `#1E293B` | Task card surface |
| `bg.calendarEvent` | `#EFF6FF` (border `#3B82F6`) | `#172554` (border `#60A5FA`) | Distinct Google Calendar event card |
| `text.primary` | `#0F172A` | `#F8FAFC` | `>= 12:1` on primary bg |
| `text.secondary` | `#475569` | `#CBD5E1` | `>= 5.5:1` (passes AA 4.5:1) |
| `accent.mic` | `#0284C7` (text `#FFFFFF`) | `#38BDF8` (text `#0F172A`) | `>= 4.5:1` on Hero Mic FAB |
| `status.overdue` | `#B91C1C` | `#FCA5A5` | `>= 4.5:1` |

---

## 3. Low-Fidelity Wireframes

### 3.0 Auth Screens (Sign In & User Registration)

```text
SIGN IN:                                  CREATE ACCOUNT (REGISTRATION):
+------------------------------------+    +------------------------------------+
|           ( 🐰 Remi )              |    |           ( 🐰 Remi )              |
|     Welcome back to VoiceTodo      |    |     Create your VoiceTodo account  |
|                                    |    |                                    |
|  Email                             |    |  Email                             |
|  [ alex@example.com              ] |    |  [ alex@example.com              ] |
|                                    |    |                                    |
|  Password                          |    |  Password (min 8 characters)       |
|  [ ••••••••••••                  ] |    |  [ ••••••••••••                  ] |
|                                    |    |                                    |
|                                    |    |  Confirm Password                  |
|                                    |    |  [ ••••••••••••                  ] |
|                                    |    |                                    |
|                                    |    |  Timezone (auto-detected)          |
|                                    |    |  [ Asia/Tashkent          Edit v ] |
|                                    |    |                                    |
|  [           Sign In            ]  |    |  [        Create Account        ]  |
|                                    |    |                                    |
|  New here? [ Create an account ]   |    |  Already registered? [ Sign In ]   |
+------------------------------------+    +------------------------------------+
```
*All inputs and buttons meet >= 48dp height; password errors and invalid timezone feedback are announced via `accessibilityLiveRegion="polite"`.*

### 3.1 Today Tab (Main Screen)

```text
+------------------------------------------+
| VoiceTodo   [🔊 Read day]  [+]           |  <- 48x48dp header buttons
| [● Offline: 2 pending sync]  (optional)  |  <- Shown only if offline/queued
| [🐰 Remi listening · Tap to pause]       |  <- Visible indicator when opt-in WW ON
+------------------------------------------+
| OVERDUE (1)                              |
| +--------------------------------------+ |
| | ( ) Pay electric bill                | |  <- 48dp checkbox target
| |     Yesterday 6:00 PM      [Snooze]  | |  <- 48dp Snooze target
| +--------------------------------------+ |
|                                          |
| TODAY — TASKS & CALENDAR (3)             |
| +--------------------------------------+ |
| | 📅 Dentist appointment   [G-Cal]     | |  <- Distinct calendar style
| |    3:00 PM – 4:00 PM · Main St       | |     (blue accent border + badge)
| +--------------------------------------+ |
| | ( ) Call mom                         | |
| |     5:00 PM · 🔁 Weekly              | |
| +--------------------------------------+ |
| | ( ) Drink water                      | |
| |     6:30 PM                          | |
| +--------------------------------------+ |
|                                          |
|              +------------+              |
|              |     🎙️     |              |  <- Hero Mic FAB (64x64dp)
|              |   Speak    |              |     label="Speak a reminder or ask Remi"
|              +------------+              |
+------------------------------------------+
| [Today]   [Upcoming]   [Done]  [Settings]|  <- Bottom Tab Bar (56dp height)
+------------------------------------------+
```

### 3.2 Listening Overlay & Confirmation Card

```text
+------------------------------------------+
| VoiceTodo (dimmed background)            |
+==========================================+
|               [Cancel ✕]                 |  <- 48x48dp close target
|                                          |
|           (( 🐰 Remi ))                  |  <- "listening" mascot state
|           Listening...                   |  <- aria/accessibilityLiveRegion="polite"
|                                          |
|    "Remind me to call mom tomorrow       |
|     at 5 pm"                             |  <- Live partial transcript
|                                          |
|          [ Done Speaking ]               |  <- Optional manual stop (48dp)
+==========================================+

--- Transitions to Confirmation Card ---

+==========================================+
|  Confirm Reminder                        |
|  +------------------------------------+  |
|  | 📌 Call mom                        |  |
|  | 🕒 Tomorrow · 5:00 PM              |  |
|  | Source: Voice                      |  |
|  +------------------------------------+  |
|                                          |
|  [  Edit  ]            [   Confirm   ]   |  <- Both >= 48dp height
+==========================================+

--- Variant: Calendar Event Card ---
|  Confirm Calendar Event                  |
|  +------------------------------------+  |
|  | 📅 Dentist                         |  |
|  | 🕒 Fri, Dec 11 · 3:00 PM – 4:00 PM |  |
|  | 🗓️ Target: Primary Google Calendar |  |
|  +------------------------------------+  |
|  [  Edit  ]            [   Confirm   ]   |
```

### 3.3 Agenda Answer ("What's on my calendar today?")

```text
+==========================================+
|  🐰🔊  Speaking your day...              |  <- "speaking" mascot state
|                                          |
|  "You have 1 calendar event and 2 tasks  |
|   today: Dentist at 3 PM, Call mom at    |
|   5 PM, and Drink water at 6:30 PM."     |
|                                          |
|  [ Stop Speaking ]         [ Close ]     |  <- >= 48dp targets
+==========================================+
```

### 3.4 Upcoming & Done Tabs

```text
UPCOMING TAB:
+------------------------------------------+
| Upcoming                                 |
+------------------------------------------+
| TOMORROW · DEC 8                         |
| +--------------------------------------+ |
| | ( ) Call mom                 5:00 PM | |
| +--------------------------------------+ |
| FRI · DEC 11                             |
| +--------------------------------------+ |
| | 📅 Dentist  [G-Cal]          3:00 PM | |
| +--------------------------------------+ |
+------------------------------------------+

DONE TAB (Empty state example):
+------------------------------------------+
| Done                        [Clear old]  |
+------------------------------------------+
|                                          |
|              ( 🐰 )                      |  <- "empty" mascot state
|      No completed tasks yet.             |
|   Finish a reminder and it shows here.   |
+------------------------------------------+
```

### 3.5 Settings Tab

```text
+------------------------------------------+
| Settings                                 |
+------------------------------------------+
| ACCOUNT & TIMEZONE                       |
|  alex@example.com                        |
|  Timezone: Asia/Tashkent         [Edit]  |
+------------------------------------------+
| GOOGLE CALENDAR                          |
|  [ Connect Google Calendar ]             |  <- Primary button when disconnected
|  (When connected:)                       |
|  Connected: alex@gmail.com               |
|  Calendars to read: 2 selected   [Pick]  |
|  Spoken event lead time: 15 min  [Edit]  |
|  [ Disconnect Google Calendar ]          |  <- Opens confirmation dialog
+------------------------------------------+
| HEY REMI (WAKE WORD)                     |
|  Always-listening (Opt-in)       [ OFF ] |  <- Default OFF; opens Consent Modal
|  Sensitivity: [----●-----]               |
|  Listen only while charging      [ ON  ] |
|  Listen only while app is open   [ OFF ] |
|  Android battery setup guide        [ > ]|
|  Note (iOS): "Hey Remi" works only       |
|  while the app is open on iOS.           |
+------------------------------------------+
| VOICE & SPEECH                           |
|  Speech language: en-US          [Edit]  |
|  Auto-save high confidence       [ OFF ] |
|  [ Test Spoken Reminder ]                |
+------------------------------------------+
| [ Sign Out (Leave Account) ]             |  <- Opens Leave Account confirmation
+------------------------------------------+
```

### 3.6 Always-Listening Consent Modal

```text
+------------------------------------------+
| Enable "Hey Remi" Wake Word?             |
+------------------------------------------+
|  ( 🐰💤 )  (sleeping -> ready)           |
|                                          |
|  • Wake word detection runs 100% on      |
|    your device.                          |
|  • No audio is recorded or sent until    |
|    you say "Hey Remi".                   |
|  • A visible indicator is shown while    |
|    listening.                            |
|  • Android background mode shows a       |
|    persistent notification & uses extra  |
|    battery.                              |
|  • iOS works only while app is open.     |
|                                          |
|  [ Not Now ]        [ Enable Listening ] |
+------------------------------------------+
```

### 3.7 Sign Out / Leave Account Confirmation Modal

```text
NORMAL STATE:                             WITH PENDING OFFLINE SYNC:
+------------------------------------+    +------------------------------------+
| Leave Account on This Device?      |    | Unsynced Reminders Waiting         |
+------------------------------------+    +------------------------------------+
|                                    |    |                                    |
|  You will be signed out of         |    |  You have 2 offline changes that   |
|  alex@example.com on this phone.   |    |  have not synced to the server.    |
|                                    |    |                                    |
|  • Your synced tasks stay safely   |    |  • Leaving now without syncing     |
|    in your account.                |    |    will discard unsynced changes.  |
|  • "Hey Remi" listening & local    |    |  • Connect to the internet to sync |
|    cache on this device will stop  |    |    before signing out.             |
|    and be cleared.                 |    |                                    |
|                                    |    |  [ Sync & Leave ]  (if online)     |
|  [ Cancel ]       [ Sign Out ]     |    |  [ Cancel ]    [ Discard & Leave ] |
+------------------------------------+    +------------------------------------+
```
