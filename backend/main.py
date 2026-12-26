import os
import random
import re

import httpx
import socketio
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

# API keys are read from backend/.env (never committed, never in the app).
load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

sio_server = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*")
socket_app = socketio.ASGIApp(sio_server, app)

latest_stress = {"stress_level": 0, "stress_label": "Low", "tips": ""}
connected_users = {}


@sio_server.event
async def connect(sid, environ):
    print(f"App connected: {sid}")


@sio_server.event
async def disconnect(sid):
    print(f"App disconnected: {sid}")
    connected_users.pop(sid, None)


@sio_server.event
async def register_user(sid, data):
    user_id = data.get("user_id")
    connected_users[sid] = user_id
    print(f"Registered user {user_id} with sid {sid}")
    await sio_server.emit("stress_update", latest_stress, to=sid)


# ─── RECEIVE STRESS FROM JETSON VIA REST ──────────────
@app.post("/jetson_update")
async def jetson_update(data: dict):
    global latest_stress
    latest_stress = data
    print(f"Stress received from Jetson: {data}")

    stress_label = data.get("stress_label", "Medium")
    print(f"Stress label: {stress_label}, connected users: {list(connected_users.keys())}")

    if stress_label in ["Medium", "High"]:
        opening_msg = get_opening_message(stress_label)
        print(f"Opening msg result: {opening_msg[:60]}")
        for sid in list(connected_users.keys()):
            await sio_server.emit("stress_trigger", {
                "stress_label": stress_label,
                "opening_message": opening_msg,
                "tips": data.get("tips", "")
            }, to=sid)

    return {"status": "ok"}


# ─── FIXED OPENING MESSAGES ──────────────────────────────
# We already know the reason (a Medium/High stress reading) and roughly
# what the first message should do: be short, warm, and invite the user
# to share, nothing clinical, no lists. No need to burn a Groq call (or
# wait on one) for something this predictable. A small pool per level
# keeps it from feeling like the exact same line every time.
OPENING_MESSAGES = {
    "Medium": [
        "Hey, feeling a bit stressed? What happened?",
        "Sometimes things feel overwhelming, and that's alright. Want to talk about it?",
        "Sharing makes it feel lighter. Wanna tell me what's going on?",
        "Hey, you okay? I'm here if you want to talk it through.",
    ],
    "High": [
        "Hey, I can tell things feel heavy right now. Are you alright?",
        "It's okay to feel overwhelmed sometimes. I'm here, take your time.",
        "Whatever happened, you don't have to carry it alone. Want to share?",
        "No rush, take your time. I'll be here for you.",
    ],
}


def get_opening_message(stress_label: str) -> str:
    messages = OPENING_MESSAGES.get(stress_label, OPENING_MESSAGES["Medium"])
    return random.choice(messages)


@app.get("/status")
async def get_status():
    return latest_stress


# ─── KEYED API PROXY ─────────────────────────────────────
# The app used to call Groq and ElevenLabs directly with keys stored in
# EXPO_PUBLIC_ variables. Those get bundled into the APK, so anyone with
# the app could extract them. The app now calls these endpoints instead,
# and only this server knows the keys.

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
ELEVENLABS_URL = "https://api.elevenlabs.io/v1"

# Only the models the app actually uses, so the proxy can't be used to run
# arbitrary (or expensive) models on our key.
ALLOWED_GROQ_MODELS = {"openai/gpt-oss-120b", "qwen/qwen3.6-27b"}
MAX_TOKENS_CAP = 1024
VOICE_ID_PATTERN = re.compile(r"^[A-Za-z0-9]+$")

http_client = httpx.AsyncClient(timeout=60)


def require_key(name: str) -> str:
    key = os.getenv(name)
    if not key:
        raise HTTPException(status_code=500, detail=f"{name} is not set on the server")
    return key


def upstream_json(r: httpx.Response) -> JSONResponse:
    try:
        content = r.json()
    except ValueError:
        content = {"error": r.text[:500]}
    return JSONResponse(status_code=r.status_code, content=content)


@app.post("/api/groq/chat")
async def groq_chat(body: dict):
    key = require_key("GROQ_API_KEY")
    if body.get("model") not in ALLOWED_GROQ_MODELS:
        raise HTTPException(status_code=400, detail="model not allowed")
    body["max_tokens"] = min(int(body.get("max_tokens", 300)), MAX_TOKENS_CAP)
    r = await http_client.post(GROQ_URL, json=body, headers={"Authorization": f"Bearer {key}"})
    return upstream_json(r)


@app.post("/api/tts/{voice_id}")
async def text_to_speech(voice_id: str, body: dict):
    key = require_key("ELEVENLABS_API_KEY")
    if not VOICE_ID_PATTERN.match(voice_id):
        raise HTTPException(status_code=400, detail="invalid voice id")
    r = await http_client.post(
        f"{ELEVENLABS_URL}/text-to-speech/{voice_id}", json=body, headers={"xi-api-key": key}
    )
    return Response(
        content=r.content,
        status_code=r.status_code,
        media_type=r.headers.get("content-type", "audio/mpeg"),
    )


@app.get("/api/voices")
async def list_voices():
    key = require_key("ELEVENLABS_API_KEY")
    r = await http_client.get(f"{ELEVENLABS_URL}/voices", headers={"xi-api-key": key})
    return upstream_json(r)
