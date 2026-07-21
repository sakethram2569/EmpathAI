# EmpathAI — Proactive Emotional Support Chatbot

EmpathAI is an Android emotional support chatbot built with React Native and Expo, developed under the supervision of **Prof. Bivas Mitra** at **IIT Kharagpur**.

The core idea is to make mental health support **proactive rather than reactive**. Instead of waiting for a user to open the app, EmpathAI monitors physiological signals through a wearable device. When stress is detected, the app reaches out on its own — starting a personalised conversation at the moment the user needs it most.

The project also includes a research pipeline: an LLM fine-tuned on physiological and EMA (Ecological Momentary Assessment) data for stress-aware, empathetic responses. A sub-project, **StressEMA SurveyApp**, collects the ground-truth EMA labels used to train that model.

---

## Team

| Name | Role |
|---|---|
| Prof. Bivas Mitra | Supervisor |
| Ms. Sudipa Garain | PhD Scholar |
| Ms. Tarannum Ara | MS Scholar |
| Devanaboyina Saketh Ram | Frontend developer (full app) + GPU LLM backend integration |
| Aryan Sasane | Stress detection pipeline & stress-event backend |

**A note on scope:** the frontend (all screens, Firebase/Firestore wiring, voice, camera, history) and the GPU LLM server integration (`api_server1.py`, `api_server2.py`, the diagnosis of why the model was producing garbage output, and confirming the base checkpoint was correct) were both done by Devanaboyina Saketh Ram. The stress detection pipeline (wearable signal capture, Jetson Nano classifier, stress-event backend) is a separate, independently maintained component — see [Stress Detection Pipeline](#stress-detection-pipeline) below.

---

## App Structure — Screen by Screen

```
frontend/app/
  index.tsx          → Login / signup (Firebase Auth)
  onboarding.tsx      → Post-login landing screen, routes into the app
  persona.tsx         → Create/edit the chatbot persona
  chat.tsx            → Main chat screen
  history.tsx          → Past session browser
  diary.tsx           → Private journaling screen
  profile.tsx         → Account settings
  _layout.tsx         → Expo Router root layout (navigation shell)
```

### `index.tsx` — Auth
Email/password sign in and sign up via Firebase Authentication. No anonymous/guest mode — every user has a persistent UID, which is required since all persona, chat, and diary data is scoped to `users/{userId}` in Firestore.

### `onboarding.tsx` — Landing
Routes the logged-in user into the app. Also the screen the user is sent back to after a password reset, since at that point persona/session state shouldn't be assumed to still be valid.

### `persona.tsx` — Persona Builder
Lets the user define who the chatbot is, rather than hardcoding one fixed bot personality for everyone — this was a deliberate choice so the bot can speak in a tone (voice, name, traits) the user is actually comfortable opening up to. Sections:
- Persona name, "About you" notes, personality traits
- ElevenLabs voice picker (live dropdown + audio preview, fetched from the ElevenLabs API on screen mount)
- Response creativity slider (maps to the LLM's `temperature`)
- **AI Polish** — sends the raw persona fields to Groq, which rewrites them into a clean system prompt; user can review/edit/toggle this before saving. Reason: most users write personas as short fragments ("funny, calm, likes movies"), and a raw concatenation of those fragments makes a weak system prompt — running it through Groq once at save-time produces a much more usable prompt without extra runtime cost per message.
- **LLM provider toggle** — Groq (cloud) vs GPU model (research server). Decision: kept this user-switchable rather than hardcoded, because Groq is reliable for daily use but the GPU model is what the research team needs to evaluate. The GPU server URL field is editable (defaults to `http://10.5.18.78:8000`) so it can be repointed without a rebuild if the server moves.
- Bot avatar (emoji or photo) — **photo upload disabled**, see [Known Limitations](#known-limitations)

All fields persist to `users/{userId}/persona/current` in Firestore.

### `chat.tsx` — Chat
- No forced opening line from the bot — the user speaks first. Decision: an unprompted "Hi! How are you feeling?" from a bot felt scripted and reduced trust during testing; letting the user initiate (or being initiated via a stress trigger, see below) reads as more natural.
- Typing indicator (WhatsApp-style animated dots) appears immediately on send; reply is delayed by `min(max(words × 60ms, 1500ms), 5000ms)` so responses don't feel instant/robotic.
- Routes the message to either Groq or the GPU model depending on the persona's saved LLM provider.
- **Groq path**: full persona system prompt + conversation history + temperature are all sent — this is the "complete" experience.
- **GPU path**: currently stateless — only the latest message is sent, no history or persona injection. This is a known limitation of the current model checkpoint, not a server bug — see [GPU LLM Server](#gpu-llm-server-extes--iit-kgp-gpu-cluster) for why.
- Camera button: tap → photo, long-press (600ms) → video note (max 15s). Both are analysed by Groq vision and converted to a text description, which is what's actually sent to the LLM — the LLM itself never receives raw images, only "the user sent a photo, it shows: …". Reason: keeps the LLM call provider-agnostic (works the same whether routed to Groq or GPU) since neither integration path needs to handle multimodal input.
- Text-to-speech via ElevenLabs, with a header-level auto-play toggle and per-message play/pause when auto-play is off.
- Every message is saved to Firestore as it's sent, so a session can be resumed later from `history.tsx` with full message history intact.

### `history.tsx` — Session History
Lists past sessions (newest first) with date, persona name, and a stress badge if the session was triggered by a detected stress event rather than opened manually. Tapping a session opens a read-only bubble view; "Continue this conversation" resumes it in `chat.tsx` with full history loaded. Long-press enables multi-select delete.

### `diary.tsx` — Diary
Deliberately kept separate from chat rather than folded into it — journaling and conversing are different mental modes, and mixing them in one thread would make both harder to review later.

### `profile.tsx` — Profile
Display name (Firebase Auth) and password change (via email reset link — no in-app password field, to avoid handling raw passwords client-side).

---

## Folder / File Structure (current)

```
EmpathAI/
  backend/
    main.py                       ← stress-event backend (FastAPI + Socket.IO)
  frontend/
    app/
      _layout.tsx
      index.tsx
      onboarding.tsx
      persona.tsx
      chat.tsx
      history.tsx
      diary.tsx
      profile.tsx
    components/
      HamburgerMenu.tsx
      ScreenWrapper.tsx
    utils/
      firestoreHelpers.ts          ← all Firestore read/write functions
    firebaseConfig.js               ← Firebase project config + exports (auth, db, storage)
```

`firestoreHelpers.ts` exports:
```typescript
savePersona(userId, persona)
getPersona(userId) → persona | null
saveSession(userId, sessionData) → sessionId
saveMessage(userId, sessionId, message)
getSessions(userId) → array, desc by startedAt
getMessages(userId, sessionId) → array, asc by timestamp
deleteSession(userId, sessionId)   // deletes messages subcollection first, then the session doc
```
Decision: all Firestore calls are centralised in this one file rather than scattered across screens, so the document structure only needs to be known/changed in one place.

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React Native + Expo (Android), Expo Router | Expo avoids native build setup for day-to-day development; only needed for the final APK build |
| Auth + Database | Firebase Authentication + Firestore | Free tier sufficient for current scale, real-time sync needed for stress-trigger push into an open chat session |
| LLM (cloud) | Groq API — `llama-3.3-70b-versatile` | Fast inference, supports full persona + history injection |
| LLM (research/GPU) | OpenLLaMA-7B + LoRA (ExTES) on IIT KGP GPU cluster | The model under active research — needed to evaluate it inside the real app, not just offline |
| Vision | Groq — `meta-llama/llama-4-scout-17b-16e-instruct` | Used to describe photos/videos as text so the rest of the pipeline stays provider-agnostic |
| Voice (TTS) | ElevenLabs — `eleven_turbo_v2_5` | Natural-sounding voice output, fast enough for chat-paced turnaround |
| Stress backend | FastAPI + Socket.IO | Socket.IO needed for a persistent connection so the backend can push a stress event into the app without the user polling |
| Stress detection hardware | PyTorch classifier on Jetson Nano + Embrace Plus wearable | Maintained as a separate component — see [Stress Detection Pipeline](#stress-detection-pipeline) |

---

## Firebase & Storage Details

### Firestore Structure

```
users/{userId}/
  persona/current          ← persona fields, LLM provider choice, GPU server URL
  sessions/{sessionId}/
    messages/{messageId}
  diary/{entryId}
```
Decision: persona is a single document (`current`) rather than a collection, since a user only ever has one active persona — no need for the extra indirection of a collection with one doc in it.

### Security Rules

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

> ⚠️ Firestore security rules on the free tier expire every **30 days**. If the app suddenly loses read/write access with permission-denied errors, go to **Firebase Console → Firestore Database → Rules** and re-publish the rules above.

### Firebase Storage

Currently on the **Spark (free) plan**, which does not support Storage uploads from the client in the way this app needs. As a result, **profile photo upload and bot avatar photo upload are both disabled** until the project is upgraded to the **Blaze (pay-as-you-go) plan**. This was left disabled rather than worked around, since a workaround (e.g. base64-encoding images into Firestore documents) would hit Firestore's 1MB document size limit and degrade badly at scale.

---

## Running the App (Development)

### Prerequisites — install these first

1. **Node.js** — download and install from [nodejs.org](https://nodejs.org/)
2. **Expo CLI** — install globally:
   ```bash
   npm install -g expo
   ```
3. **Expo Go** app — install on your Android phone from the Play Store
4. Your laptop and phone must be on the **same WiFi network** (Expo's dev server is discovered over LAN — it will not work if the phone is on mobile data or a different network)

### Start the development server

```bash
cd frontend
npm install
npx expo start
```

A QR code appears in the terminal. Open **Expo Go** on your phone and scan it — the app loads on your device with live reload enabled.

> 💡 If the phone can't connect, double-check both devices are on the same WiFi (not a mobile hotspot, which sometimes isolates devices from each other). If it still fails, run `npx expo start --tunnel` instead — slower, but routes through Expo's relay instead of relying on LAN discovery.

---

## Building an APK

Use this once development is done and you want an installable Android app rather than running through Expo Go.

### 1. Install the EAS CLI

```bash
npm install -g eas-cli
```

### 2. Log in to your Expo account

```bash
eas login
```

### 3. Configure the project for builds (first time only)

```bash
cd frontend
eas build:configure
```

### 4. Build the APK

```bash
eas build -p android --profile preview
```

`preview` is used here instead of the default `production` profile because it produces a directly installable `.apk`, whereas `production` produces an `.aab` (App Bundle) intended for Play Store submission, which can't be installed directly on a device.

This uploads the build to Expo's servers and queues it — you'll get a link in the terminal to track progress, and a download link for the `.apk` once it finishes.

### 5. Install on a device

Download the `.apk` from the link, transfer it to the phone, and open it (enable "Install from unknown sources" if prompted).

---

## Running the Stress Detection Backend

This is the FastAPI + Socket.IO server that receives stress events from the stress detection pipeline and forwards them to the app in real time.

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

`--host 0.0.0.0` is required (not `127.0.0.1`) — the phone connects to this server over the LAN, and binding to localhost only would make it unreachable from another device.

> ⚠️ **Network constraint:** the stress detection hardware, this backend, and the phone running the app must all be on the **same local network**. There is currently no internet-facing deployment — this is a known limitation, not yet on the roadmap to fix.

---

## GPU LLM Server (ExTES — IIT KGP GPU Cluster)

This is the research-grade LLM: OpenLLaMA-7B fine-tuned with LoRA on the ExTES dataset, served via FastAPI on the IIT KGP CSE GPU cluster.

> 🔒 Access restricted to authorised IIT KGP accounts on the campus network.

### Connect and prepare

```bash
ssh <your-roll-number>@10.5.18.78
conda activate extes
cd ~/ExTES/code/
```

### Always free port 8000 before starting a new server

```bash
fuser -k 8000/tcp
```
Only one process can hold port 8000 at a time — skipping this step is the most common reason the server "won't start."

### Start the server

```bash
python api_server1.py
```

### Test it

```bash
curl -X POST http://localhost:8000/generate \
  -H "Content-Type: application/json" \
  -d '{"text": "I feel overwhelmed today"}'
```

### Health check

```bash
curl http://localhost:8000/health
```

The app itself talks to `http://10.5.18.78:8000/generate` directly over campus WiFi — no SSH tunnel needed once the server is running.

### Why two server files exist, and what was learned getting here

The base checkpoint (`out/lora/extes_hf`, loaded via the untouched `generate_new_lora_hf.py`) was never the problem — running it interactively always produced correct, coherent output. The original history-aware server, however, produced hallucinated scenarios, raw training artifacts, and inconsistent answers. Root cause: the server was building prompts in a structure the model had never seen during training — adding a header (`### Conversation so far:`) that doesn't exist in the training format, and removing blank lines between prompt sections that were present at training time. A second bug compounded it: every generated response (including garbage) was being fed back into the next prompt as history, so errors compounded turn over turn.

This led to two separate server files instead of patching one:

| File | Mode | Status | Why it's built this way |
|---|---|---|---|
| `api_server1.py` | Stateless | ✅ Working, deployed | Calls `generate_response()` from `generate_new_lora_hf.py` directly — the one function already proven correct — instead of reconstructing the prompt manually. No history is injected, so there's no way to drift from the trained format. |
| `api_server2.py` | History-aware | ⚠️ Partial | Injects prior turns *inside* the existing `Text:` field rather than adding a new section, since adding a new section is exactly what broke the original version. Works for longer, self-contained follow-ups, but fails on short contextual questions (e.g. "what's my name?") — the model has no learned behavior for attending to injected context, since it was only fine-tuned on single-turn pairs. |

**What this means going forward:** true multi-turn memory and persona-conditioned responses both require retraining/fine-tuning the model on multi-turn dialogue data — this cannot be fixed by changing server code further. That discussion is pending with Ms. Tarannum Ara (multi-turn) and Ms. Sudipa Garain (persona).

> ⚠️ **GPU OOM risk:** the GPU server shares hardware with other users' jobs on the cluster. If the server needs a restart while other jobs are holding most of the GPU memory, the model may fail to load. Check `nvidia-smi` to see current usage before restarting, and flag it to the TA if it's blocked.

---

## Stress Detection Pipeline

> 📌 This lives in a **separate repository**, maintained independently of this one. See that repository's README for full setup: wearable pairing, Jetson Nano configuration, the PyTorch classifier, and how it talks to the backend above.
> **Repo link:** *[Stress Detection Model - GitHub Repository](https://github.com/sakethram2569/Stress_Detection.git)* (tip: Ctrl/Cmd-click to open in a new tab)

High-level flow:

1. The **Embrace Plus wearable** collects physiological signals (EDA, heart rate, skin temperature, accelerometer)
2. The **Jetson Nano** runs a PyTorch stress classifier on those signals in real time
3. On detecting stress, the Jetson Nano sends a POST request to the stress detection backend (`backend/main.py`, above)
4. The backend generates a short, warm opening message via Groq and emits a **Socket.IO** `stress_trigger` event to the connected phone
5. The app (`_layout.tsx`) shows an in-app alert — "High stress detected" / "You seem a bit stressed", with **"Yes, let's talk 💬"** and **"Not now"** — the proactive chat only opens (pre-loaded with the generated opening message) if the user taps "Yes, let's talk"

> ⚠️ Same-network requirement applies here too — Jetson Nano, backend, and phone all need to be on the same LAN.

---

## StressEMA SurveyApp

A native Android app used to collect ground-truth stress labels (via EMA surveys) from real users. These labels are what the GPU model above is trained and evaluated against — it's the data-collection counterpart to EmpathAI, not part of the live app itself.

> 📌 Lives in its own repository, with its own README covering full setup and APK build instructions.
> **Repo link:** *[StressEMA_SurveyApp - GitHub Repository](https://github.com/sakethram2569/StressEMA_SurveyApp.git)* (tip: Ctrl/Cmd-click to open in a new tab)

---

---

## Known Limitations

| Item | Status | Why |
|---|---|---|
| Firebase Storage (Blaze upgrade) | ❌ Pending | Spark plan doesn't support the upload flow used; left disabled rather than hacked around with base64-in-Firestore, which would hit document size limits |
| GPU LLM — conversation history | ❌ Not supported | Model was only fine-tuned on single-turn pairs; needs retraining, not a server fix |
| GPU LLM — persona injection | ❌ Not supported | Same reason — pending TA discussion |
| Stress detection — same network only | ⚠️ | No internet-facing deployment built yet |
| API keys hardcoded | ⚠️ | Groq and ElevenLabs keys are currently in source files (`chat.tsx`, `persona.tsx`) rather than environment variables — flagged, not yet moved |
| Firestore rules — 30-day expiry | ⚠️ | Free-tier Firestore rules auto-expire; needs manual renewal in the console |
| FCM push notifications | ❌ Planned (v1.0) | Currently the app must be open (or recently backgrounded) to receive a stress trigger via Socket.IO |

---

## Version Roadmap

| Version | Description |
|---|---|
| **v0 (current)** | Core chat, persona, voice, camera, history, diary, GPU LLM (stateless), stress trigger via Socket.IO |
| **v1.0** | FCM push notifications, so a stress trigger doesn't require the app to already be open |
| **v2.0** | GPU LLM with multi-turn history and persona injection, after model retraining |

---

## Contact

**Devanaboyina Saketh Ram**
> Email: sakethram2569@gmail.com
> GitHub: [github.com/sakethram2569](https://github.com/sakethram2569)