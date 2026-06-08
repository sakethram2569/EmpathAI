from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import socketio
import httpx
import asyncio

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

JETSON_IP = "10.145.87.237"
JETSON_PORT = 5000
GROQ_API_KEY = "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"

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
        opening_msg = await generate_opening_message(
            stress_label, data.get("tips", "")
        )
        print(f"Opening msg result: {opening_msg[:60]}")
        for sid in list(connected_users.keys()):
            await sio_server.emit("stress_trigger", {
                "stress_label": stress_label,
                "opening_message": opening_msg,
                "tips": data.get("tips", "")
            }, to=sid)

    return {"status": "ok"}


async def generate_opening_message(stress_label: str, tips: str) -> str:
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {GROQ_API_KEY}",
                    "Content-Type": "application/json"
                },
                json={
                    "model": "llama-3.3-70b-versatile",
                    "messages": [
                        {
                            "role": "system",
                            "content": "You are a warm, empathetic emotional support companion. Keep responses short and gentle."
                        },
                        {
                            "role": "user",
                            "content": f"The user's wearable detected {stress_label} stress. Write ONE short opening message (2-3 sentences max) to start a supportive conversation. Be warm, not clinical. Don't list tips. Just open the conversation gently."
                        }
                    ],
                    "max_tokens": 80
                },
                timeout=10.0
            )
            data = response.json()
            return data["choices"][0]["message"]["content"]
    except Exception as e:
        print(f"Groq error: {e}")
        # Fallback based on stress level — so something always shows
        if stress_label == "High":
            return "Hey, I noticed you might be going through something intense right now. I'm here — want to talk about what's on your mind? 💙"
        elif stress_label == "Medium":
            return "Hey, it seems like things might be a bit overwhelming. I'm here for you — what's going on? 😊"
        else:
            return "Hey! How are you feeling? I'm here if you want to chat. 😊"

    print(f"Opening message generated: {opening_msg[:50]}...")
@app.get("/status")
async def get_status():
    return latest_stress