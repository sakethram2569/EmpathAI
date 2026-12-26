// All calls that need an API key (Groq, ElevenLabs) go through our FastAPI
// backend. The keys live only on the server, so they are no longer bundled
// into the APK where anyone could extract them.
//
// The backend URL is the same "Stress Backend URL" set on the Persona page.
// _layout.tsx calls setBackendUrl() at login and whenever that URL changes.

let backendUrl = "http://192.168.0.107:8000";

export function setBackendUrl(url: string) {
  backendUrl = url.trim().replace(/\/+$/, ""); // drop any trailing slash
}

export function getBackendUrl() {
  return backendUrl;
}

// Groq chat completion (text or vision). `body` is the same JSON that was
// previously sent to api.groq.com; the backend adds the key and forwards it.
export function groqChat(body: object): Promise<Response> {
  return fetch(`${backendUrl}/api/groq/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ElevenLabs text-to-speech. Returns the MP3 audio bytes, as before.
export function elevenLabsTTS(voiceId: string, body: object): Promise<Response> {
  return fetch(`${backendUrl}/api/tts/${encodeURIComponent(voiceId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ElevenLabs voice list.
export function elevenLabsVoices(): Promise<Response> {
  return fetch(`${backendUrl}/api/voices`);
}
