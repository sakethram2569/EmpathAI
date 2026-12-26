"""Tests for the Groq / ElevenLabs proxy. No real network calls: the
outgoing HTTP client is replaced with one that records requests."""
import httpx
import pytest
from fastapi.testclient import TestClient

import main


@pytest.fixture
def client(monkeypatch):
    sent = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        if "groq" in request.url.host:
            return httpx.Response(200, json={"choices": [{"message": {"content": "hi"}}]})
        if request.url.path.endswith("/voices"):
            return httpx.Response(200, json={"voices": [{"voice_id": "abc"}]})
        return httpx.Response(200, content=b"MP3BYTES", headers={"content-type": "audio/mpeg"})

    monkeypatch.setenv("GROQ_API_KEY", "server-groq-key")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "server-eleven-key")
    monkeypatch.setattr(main, "http_client", httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    test_client = TestClient(main.app)
    test_client.sent = sent
    return test_client


def test_groq_chat_adds_server_key_and_returns_reply(client):
    r = client.post("/api/groq/chat", json={"model": "openai/gpt-oss-120b", "messages": [], "max_tokens": 300})

    assert r.status_code == 200
    assert r.json()["choices"][0]["message"]["content"] == "hi"
    assert client.sent[0].headers["authorization"] == "Bearer server-groq-key"


def test_groq_chat_rejects_models_the_app_does_not_use(client):
    r = client.post("/api/groq/chat", json={"model": "some/expensive-model", "messages": []})

    assert r.status_code == 400
    assert client.sent == []


def test_groq_chat_caps_max_tokens(client):
    client.post("/api/groq/chat", json={"model": "qwen/qwen3.6-27b", "messages": [], "max_tokens": 99999})

    import json
    assert json.loads(client.sent[0].content)["max_tokens"] == main.MAX_TOKENS_CAP


def test_tts_returns_audio_bytes_with_server_key(client):
    r = client.post("/api/tts/abc123", json={"text": "hello"})

    assert r.status_code == 200
    assert r.content == b"MP3BYTES"
    assert r.headers["content-type"] == "audio/mpeg"
    assert client.sent[0].headers["xi-api-key"] == "server-eleven-key"


def test_tts_rejects_unsafe_voice_id(client):
    r = client.post("/api/tts/abc..evil", json={"text": "hello"})

    assert r.status_code == 400
    assert client.sent == []


def test_voices_list_is_forwarded(client):
    r = client.get("/api/voices")

    assert r.status_code == 200
    assert r.json()["voices"][0]["voice_id"] == "abc"


def test_missing_key_gives_clear_error(client, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY")

    r = client.post("/api/groq/chat", json={"model": "openai/gpt-oss-120b", "messages": []})

    assert r.status_code == 500
    assert "GROQ_API_KEY" in r.json()["detail"]
