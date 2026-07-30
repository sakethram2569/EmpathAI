from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import socketio
import random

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
        "Hey, I'm here. Want to talk about what's on your mind?",
        "Things feel a little heavy right now. I'm around if you want to talk.",
        "Just checking in on you. I'm here.",
        "Hey, got a minute? I'm here if you want to talk it out.",
    ],
    "High": [
        "Hey, I'm right here with you. Take a breath, whenever you're ready.",
        "I'm here. You don't have to carry this alone right now.",
        "Take a moment. I'm here whenever you want to talk.",
        "I'm here for you. No rush, just start whenever you're ready.",
    ],
}


def get_opening_message(stress_label: str) -> str:
    messages = OPENING_MESSAGES.get(stress_label, OPENING_MESSAGES["Medium"])
    return random.choice(messages)


@app.get("/status")
async def get_status():
    return latest_stress