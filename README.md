# EmpathAI — Proactive Emotional Support Chatbot

EmpathAI is an Android emotional support chatbot built with React Native and Expo, developed under the supervision of **Prof. Bivas Mitra** at **IIT Kharagpur**.

The core idea is to make mental health support **proactive rather than reactive**. Instead of waiting for a user to open the app, EmpathAI monitors physiological signals through a wearable device. When stress is detected, the app reaches out on its own — starting a personalised conversation at the moment the user needs it most.

The project also includes a research pipeline: an LLM fine-tuned on physiological and EMA (Ecological Momentary Assessment) data for stress-aware, empathetic responses. A sub-project, **StressEMA SurveyApp**, collects the ground-truth EMA labels used to train that model.

![EmpathAI screens: landing, persona builder, stress popup, stress-triggered conversation, history](docs/overview.png)

**Design report:** [docs/EmpathAI_Design_Report.pdf](docs/EmpathAI_Design_Report.pdf) covers the architecture, every screen, the proactive stress-trigger flow, the two model paths, the GPU model diagnosis, data design, the API key proxy and testing.

### Screenshots

Taken from development builds during the internship.

| Sign in | Persona builder | Model provider | New chat |
|---|---|---|---|
| ![Sign in](docs/screenshots/01-login.jpg) | ![Persona builder](docs/screenshots/03-persona.jpg) | ![LLM provider and server URLs](docs/screenshots/04-llm-provider.jpg) | ![New chat with voice and camera tips](docs/screenshots/05-new-chat.jpg) |
| **Stress popup** | **Stress-triggered conversation** | **Chat history** | **Diary** |
| ![High stress detected popup](docs/screenshots/06-stress-popup.jpg) | ![Conversation that began with a stress trigger, with voice replies](docs/screenshots/12-stress-conversation.jpg) | ![Chat history](docs/screenshots/08-history.jpg) | ![New diary entry](docs/screenshots/09-diary-entry.jpg) |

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
- **LLM provider toggle** — Groq (cloud) vs GPU model (research server). Decision: kept this user-switchable rather than hardcoded, because Groq is reliable for daily use but the GPU model is what the research team needs to evaluate. The GPU server URL field is editable (defaults to `http://10.5.18.78:8000`) so it can be repointed without a rebuild if the server moves. See [GPU Server URL — how to find it and set it](#gpu-server-url--how-to-find-it-and-set-it) below.
- **Test Connection button** (GPU) — pings `/health` on the GPU server directly from the phone, before you ever open chat, so you know immediately whether the URL you entered is actually reachable instead of finding out from a generic "Could not get response" error mid-conversation.
- **Stress Backend URL field** — a second, independent URL field (unrelated to the LLM provider choice) that tells the app where to open its Socket.IO connection to receive stress-trigger pushes. Has its own **Test Connection** button hitting `/status`. See [Stress Backend URL — how to find it and set it](#stress-backend-url--how-to-find-it-and-set-it) below.
- Bot avatar (emoji or photo) — **photo upload disabled**, see [Known Limitations](#known-limitations)

All fields persist to `users/{userId}/persona/current` in Firestore.

### `chat.tsx` — Chat
- No forced opening line from the bot — the user speaks first. Decision: an unprompted "Hi! How are you feeling?" from a bot felt scripted and reduced trust during testing; letting the user initiate (or being initiated via a stress trigger, see below) reads as more natural.
- Typing indicator (WhatsApp-style animated dots) appears immediately on send; reply is delayed by `min(max(words × 60ms, 1500ms), 5000ms)` so responses don't feel instant/robotic.
- Routes the message to either Groq or the GPU model depending on the persona's saved LLM provider.
- **Groq path**: full persona system prompt + conversation history + temperature are all sent — this is the "complete" experience.
- **GPU path**: currently stateless — only the latest message is sent, no history or persona injection. This is a known limitation of the current model checkpoint, not a server bug — see [GPU LLM Server](#gpu-llm-server-extes--iit-kgp-gpu-cluster) for why.
- Camera button: tap → photo, long-press (600ms) → video note (max 15s). Both are analysed by Groq vision and converted to a text description, which is what's actually sent to the LLM — the LLM itself never receives raw images, only "the user sent a photo, it shows: …". Reason: keeps the LLM call provider-agnostic (works the same whether routed to Groq or GPU) since neither integration path needs to handle multimodal input.
- Text-to-speech via ElevenLabs, with a header-level auto-play toggle and per-message play/pause when auto-play is off. Applies consistently to every bot message, including the opening message shown when chat is entered via a stress trigger — audio is always attached to the bubble for manual playback, but only auto-plays itself when the toggle is on.
- Every message is saved to Firestore as it's sent, so a session can be resumed later from `history.tsx` with full message history intact.

### `history.tsx` — Session History
Lists past sessions (newest first) with date, persona name, and a stress badge if the session was triggered by a detected stress event rather than opened manually. Tapping a session opens a read-only bubble view; "Continue this conversation" resumes it in `chat.tsx` with full history loaded. Long-press enables multi-select delete.

### `diary.tsx` — Diary
Deliberately kept separate from chat rather than folded into it — journaling and conversing are different mental modes, and mixing them in one thread would make both harder to review later.

### `profile.tsx` — Profile
Display name (Firebase Auth) and password change (via email reset link — no in-app password field, to avoid handling raw passwords client-side).

### `_layout.tsx` — Root Layout & Stress Trigger Socket
Wraps the whole app (Expo Router root layout) and owns the persistent Socket.IO connection to the stress backend, so a stress trigger can be received no matter which screen the user is currently on. Connects once per app session, right after login, using the **Stress Backend URL** saved on the persona screen (falls back to a default if none is saved yet).

**Popup suppression while already chatting:** if a `stress_trigger` event arrives while the current screen is `chat.tsx`, the popup is intentionally not shown — the assumption is that if the user is already in a conversation (whether they got there normally or by tapping "Yes, let's talk" on an earlier popup), interrupting with another popup would be counter-productive. The moment the user navigates away from chat, the next trigger shows the popup again as normal. This is done by tracking the current route in a ref (`usePathname()` mirrored into a ref) so the long-lived socket handler — set up once at connection time — always checks the *live* current screen rather than whatever screen was active when the handler was first registered.

> 💡 **Future idea (not yet built):** rather than suppressing stress updates entirely while in chat, a later version could instead feed the live stress level into the LLM's context while the user is mid-conversation, so the bot's tone adapts without a popup ever needing to interrupt. The suppression point in `_layout.tsx` is where this would hook in.

---

## Folder / File Structure (current)

```
EmpathAI/
  backend/
    main.py                       ← stress-event backend (FastAPI + Socket.IO) + Groq/ElevenLabs proxy
    requirements.txt               ← fastapi, uvicorn, python-socketio, httpx, python-dotenv
    requirements-dev.txt           ← adds pytest
    .env.example                   ← template for backend/.env (API keys, git-ignored)
    tests/test_api_proxy.py        ← proxy tests (no real network calls)
  docs/
    EmpathAI_Design_Report.pdf     ← design and implementation report
    report/empathai_report.tex     ← LaTeX source of the report
    overview.png                   ← five-screen overview shown at the top
    screenshots/                   ← app screenshots from development builds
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
      backendApi.ts                ← Groq / ElevenLabs calls, routed through the backend
    firebaseConfig.js               ← Firebase project config + exports (auth, db, storage)
```

> 🔑 **API keys live only in `backend/.env`.** The stress-trigger opening message needs no key (it's a small pool of fixed messages, see [Stress Detection Pipeline](#stress-detection-pipeline)). But every Groq call (chat, photo and video description, persona polishing) and every ElevenLabs call (voices, text-to-speech) now goes through the backend's `/api/...` endpoints, which add the keys server-side. Earlier versions put the keys in `EXPO_PUBLIC_` variables, which Expo bundles into the APK, so anyone with the app could extract them. See [API keys](#api-keys-groq-elevenlabs).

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
| LLM (cloud) | Groq API — `openai/gpt-oss-120b` | Fast inference, supports full persona + history injection. (Was `llama-3.3-70b-versatile`, deprecated by Groq, shutdown 08/16/26 — swap made proactively, check [Groq's deprecations page](https://console.groq.com/docs/deprecations) periodically since their lineup changes often) |
| LLM (research/GPU) | OpenLLaMA-7B + LoRA (ExTES) on IIT KGP GPU cluster | The model under active research — needed to evaluate it inside the real app, not just offline |
| Vision | Groq — `qwen/qwen3.6-27b` | Used to describe photos/videos as text so the rest of the pipeline stays provider-agnostic. (Was `meta-llama/llama-4-scout-17b-16e-instruct`, deprecated, shutdown 07/17/26) |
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
uvicorn main:socket_app --host 0.0.0.0 --port 8000
```

> ⚠️ **Run `main:socket_app`, not `main:app`.** `main.py` defines two separate ASGI objects: `app` (the plain FastAPI instance, handles `/status` and `/jetson_update`) and `socket_app` (wraps `app` together with the Socket.IO server, and is the only one that understands `/socket.io/*` requests). Running `main:app` looks like it works — the plain HTTP endpoints respond fine — but every WebSocket handshake from the phone will fail with `403`, and no stress popup will ever arrive, because the phone connects over Socket.IO, not plain HTTP. This is the single most common way this backend "half-works."

`--host 0.0.0.0` is required (not `127.0.0.1`) — the phone connects to this server over the LAN, and binding to localhost only would make it unreachable from another device.

> ⚠️ **Network constraint:** the stress detection hardware, this backend, and the phone running the app must all be on the **same local network**. There is currently no internet-facing deployment — this is a known limitation, not yet on the roadmap to fix.

### API keys (Groq, ElevenLabs)

```bash
cd backend
cp .env.example .env        # then put your keys in .env
```

`backend/.env`:
```
GROQ_API_KEY=...
ELEVENLABS_API_KEY=...
```

The app sends Groq and ElevenLabs requests to this backend (the same **Stress Backend URL** set on the persona screen), and the backend forwards them with the keys attached:

| Endpoint | Forwards to |
|---|---|
| `POST /api/groq/chat` | Groq chat completions (text and vision) |
| `POST /api/tts/{voice_id}` | ElevenLabs text-to-speech, returns MP3 bytes |
| `GET /api/voices` | ElevenLabs voice list |

Safeguards: only the two Groq models the app uses are accepted, `max_tokens` is capped at 1024, and voice IDs must be alphanumeric. If a key is missing, the endpoint returns a clear `500` naming it.

**Trade-off:** Groq replies and voice now need the backend to be reachable, like the stress trigger already does. Before, Groq worked on any network because the key was inside the app, which was exactly the security problem. Deploying the backend publicly would remove this limitation.

Run the backend tests (the outgoing HTTP calls are mocked, so no keys or network are needed):

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest -q
```

### Stress Backend URL — how to find it and set it

This is the address of whatever machine is currently running `backend/main.py` above (usually your own laptop, not the Jetson). Two places need it, and they must both point at the exact same address:

1. **The app** — persona screen → **Stress Backend URL** field.
2. **The stress-detection side** — the `.env` file in the [Stress_Detection](https://github.com/sakethram2569/Stress_Detection) repo, under `EMPATHAI_BACKEND_URL`. See that repo's README, section **"Changing the backend URL"**, for exactly how.

**If you don't know your own machine's IP:**
1. Open a terminal (PowerShell on Windows, Terminal on Mac/Linux) on the machine that's about to run `backend/main.py`.
2. Run `ipconfig` (Windows) or `ifconfig` / `ip addr` (Mac/Linux).
3. Look for the line under your active WiFi adapter labeled **IPv4 Address**, something like `10.145.49.126`.
4. Your Stress Backend URL is `http://<that IP>:8000` — e.g. `http://10.145.49.126:8000`.

Enter that same value in both places above, then use **Test Connection** on the persona screen to confirm the phone can actually reach it before relying on it. Note this only works while `uvicorn` is actually running (see the note above about which target to run) — Test Connection will correctly report "not reachable" if the server isn't up yet, that's expected, not a bug.

> 💡 This IP changes whenever the machine reconnects to WiFi (campus DHCP), so treat it as something to re-check each session, not a one-time setup. If you restart your laptop/reconnect and stress triggers suddenly stop arriving, this is the first thing to check.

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

The app itself talks to `${gpuServerUrl}/generate` directly over campus WiFi — no SSH tunnel needed once the server is running and reachable (see network note below if it isn't).

### GPU Server URL — how to find it and set it

The URL is just `http://<node's IP>:8000` — whichever node you actually ran `python api_server1.py` (or `api_server2.py`) on, above. There's no separate lookup step: the IP you SSH'd into **is** the IP that goes in the URL.

**Example:** if you started the server on `10.5.18.76`, the URL is `http://10.5.18.76:8000`. If you're on `10.5.18.xx`, the URL is `http://10.5.18.xx:8000`. That's the entire pattern.

Set it on the persona screen → **GPU Server URL** field → save.

> ⚠️ **Order matters.** `api_server1.py`/`api_server2.py` must already be running on the node whose IP you're about to enter *before* you test the connection. Testing against a URL where nothing is listening yet will correctly report "not reachable," that's expected, not a bug, start the server first.

Once it's running, tap **Test Connection** on the persona screen. It hits `/health` directly from the phone and tells you in a few seconds whether that node is actually reachable, instead of finding out later from a generic error mid-chat.

**Known node ranges on the CSE cluster** (from the TA, current as of this writing — may change):
| Range | Type | Notes |
|---|---|---|
| `10.5.18.100`, `.114`–`.116` | GPU Servers | |
| `10.5.18.75`–`.78` | Standalone Servers | Where this project has typically run — the intended range for `api_server1.py`/`api_server2.py` |
| `10.5.18.72`, `.73`, `.101`–`.103` | CPU Servers | **Do not use for the LLM** — no working GPU, loading the model here fails with a CUDA/ECC error, not a code bug |

> 💡 Not every node in the standalone range is guaranteed reachable from campus WiFi at any given moment (port-level firewall behavior has been observed to vary node-to-node, separate from whether the node itself is up). If Test Connection reports "not reachable" on one node, try another in the same range before assuming something in the app is broken.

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
2. **`inference.py`** (on the Jetson, or wherever the classifier runs) runs a PyTorch stress classifier on those signals and, whenever the predicted class changes, POSTs the result to **`app.py`** (Flask, port 5000) running on the same machine
3. **`app.py`** generates a short set of coping tips via Groq, then forwards the result over HTTP to this repo's stress-event backend (`backend/main.py`, port 8000) — the address it forwards to is read from `EMPATHAI_BACKEND_URL` in its own `.env`, see the [Stress_Detection repo](https://github.com/sakethram2569/Stress_Detection)'s README for how to set this
4. **`backend/main.py`** (this repo) picks a short, warm opening message from a small fixed pool based on the stress level — Medium and High each have their own set of pre-written lines, no LLM call needed for this step, since the situation (a stress reading came in, the message needs to be brief and inviting) is fully known in advance — and emits a **Socket.IO** `stress_trigger` event to every connected phone
5. The app (`_layout.tsx`) shows an in-app alert — "High stress detected" / "You seem a bit stressed", with **"Yes, let's talk 💬"** and **"Not now"** — the proactive chat only opens (pre-loaded with the chosen opening message) if the user taps "Yes, let's talk"

**Popup suppression while already in chat:** if a `stress_trigger` arrives while the user is currently on the chat screen — whether they got there normally or via an earlier popup — no popup is shown. The assumption is that a user already mid-conversation shouldn't be interrupted by another alert; the next trigger will show normally once they leave chat. See [`_layout.tsx` — Root Layout & Stress Trigger Socket](#_layouttsx--root-layout--stress-trigger-socket) above for how this is implemented.

> ⚠️ Same-network requirement applies here too — the machine running `inference.py`/`app.py`, this backend, and the phone all need to be on the same LAN.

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
| API keys in the app | ✅ Fixed (rotation pending) | Groq/ElevenLabs calls now go through the backend's `/api/...` proxy, which reads the keys from `backend/.env`; the app bundle contains no keys. Keys committed in earlier versions are still in git history and should be revoked, since `.gitignore` doesn't remove them from history |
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