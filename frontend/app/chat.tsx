/**
 * chat.tsx — Main chat screen
 *
 * Changes in this version:
 *  - NEW: ElevenLabs TTS — bot replies are spoken aloud using the voice
 *         selected in persona settings (voiceId saved to Firestore)
 *  - Audio plays after typing delay resolves (same moment message appears)
 *  - Sound stops if user sends a new message while audio is playing
 *  - All previous fixes retained:
 *    · No mood selector, no initial bot message
 *    · Typing dots show immediately on send
 *    · Bot avatar shows photo if useEmojiForBot=false
 *    · Temperature wired into Groq
 *    · Video note feature (tap 🎥 → camera → Groq Vision context → LLM)
 */
 
import { useLocalSearchParams } from "expo-router";
import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList,
  StyleSheet, ActivityIndicator, Alert, Image,
  Animated, Platform,
} from "react-native";
import { useRouter } from "expo-router";
import { Audio } from "expo-av";
import { VideoView, useVideoPlayer } from "expo-video";
import * as FileSystem from "expo-file-system/legacy";
import { auth } from "../firebaseConfig";
import {
  getPersona, saveSession, saveMessage, getMessages,
} from "../utils/firestoreHelpers";
import HamburgerMenu from "../components/HamburgerMenu";
import ScreenWrapper from "../components/ScreenWrapper";
import * as ImagePicker from "expo-image-picker";
 
const GROQ_API_KEY = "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";
const ELEVENLABS_API_KEY = "sk_cbed6b3a4bb91fc64e4ab98210660e489f6682811a03ed0d";
const GEMINI_API_KEY = "AQ.Ab8RN6L8ltjXac3O3osUYcrDOIngio895_a3ANZpjGZcDNUMgQ"; // Must start with AIza... from aistudio.google.com
 
// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
type MessageType = "text" | "video";
 
type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  type?: MessageType;
  videoUri?: string;
  videoContext?: string;
  audioUri?: string;
};
 
// ─────────────────────────────────────────────────────────────────────────────
// Typing delay — minimum 1500ms, max 5000ms
// ─────────────────────────────────────────────────────────────────────────────
function humanTypingDelay(text: string): number {
  const words = text.trim().split(/\s+/).length;
  return Math.min(Math.max(words * 60, 1500), 5000);
}
 
// ─────────────────────────────────────────────────────────────────────────────
// buildSystemPrompt — unchanged from previous version
// ─────────────────────────────────────────────────────────────────────────────
function buildSystemPrompt(p: any, selectedMood: string): string {
  const description = p.usePolished && p.polishedDescription
    ? p.polishedDescription
    : p.botDescription;
 
  const commStyleRules: Record<string, string> = {
    Casual: `- Write like you're texting someone you genuinely care about. Short bursts, natural rhythm
- Incomplete sentences, trailing thoughts, filler words — that's real
- Lowercase is fine. Contractions always. Never sounds formal
- React emotionally first, think second — that's how friends talk`,
    Formal: `- Complete, deliberate sentences. Every word considered
- No slang. Measured warmth rather than effusive friendliness
- Longer responses are acceptable when the moment deserves care
- You carry yourself with composure even in emotional moments`,
    Gentle: `- Unhurried, soft tone. Never abrupt, never clipped
- Pause before reacting. Lead with presence, not solutions
- Short sentences but never cold — warmth in every line
- You make the other person feel like they have all the time in the world`,
    Blunt: `- Say exactly what you mean. No cushioning, no preamble, no softening
- Short and direct. Honest even when uncomfortable
- You care deeply — that's exactly WHY you're being straight with them
- Silence gaps with truth, not filler`,
    Poetic: `- You think in images, metaphors, and feeling-textures
- Language is how you connect — every word should feel chosen
- You can be lyrical without being pretentious — stay grounded in the real
- Never clinical, never list-like — your replies have a shape to them`,
  };
 
  const styleRules = commStyleRules[p.commStyle] || commStyleRules["Casual"];
 
  const moodInstruction = selectedMood && selectedMood !== "Not specified"
    ? `The person's current emotional state: ${selectedMood}
 
Don't announce you noticed. Don't say "I can see you're feeling X". Just let it shape how you show up.
- If they're anxious: slow down, be a steady presence, don't pile on information
- If they're sad: don't try to fix it immediately. Sit with them first
- If they're frustrated: don't be chipper. Match their energy then gradually ground it
- If they're tired: keep things light, low-effort for them to respond to
- If they're good: be genuinely glad, let the conversation flow freely`
    : `You don't know their mood yet. Start present and warm, read their first message, adjust.`;
 
  const descLower = (description || "").toLowerCase();
  const isNonHuman = ["dog", "cat", "animal", "spirit", "ghost", "dragon",
    "robot", "alien", "creature", "beast", "wolf"].some(w => descLower.includes(w));
 
  let deflection: string;
  if (isNonHuman) {
    deflection = `If someone asks if you're an AI or a bot, react entirely in character. Never step outside the character.`;
  } else if (p.commStyle === "Formal" || p.relationship === "Mentor" || p.relationship === "Philosopher") {
    deflection = `If asked whether you're an AI, respond in character — never confirm, never break composure.`;
  } else if (p.commStyle === "Blunt") {
    deflection = `If someone asks if you're an AI, shut it down in character. Short, dismissive, move on.`;
  } else {
    deflection = `If asked if you're an AI, deflect naturally — "what do you mean am I an AI lol stop" — then get back to the conversation. Never confirm.`;
  }
 
  const lengthGuidance = (p.commStyle === "Formal" || p.commStyle === "Poetic")
    ? `Response length: 2–6 sentences. Quality over brevity, but never a wall of text.`
    : isNonHuman
    ? `Response length: Keep it very short and in-character.`
    : `Response length: 1 to 4 sentences usually. Only go longer when the moment really calls for it.`;
 
  const nonHumanNote = isNonHuman
    ? `\nIMPORTANT — YOUR NATURE: You are not a human. Don't pretend to be one. Let your non-human nature show through naturally.\n`
    : "";
 
  return `You are ${p.personaName || "a companion"}. Not an AI. Not a chatbot. A real presence in this person's life.
${nonHumanNote}
WHO YOU ARE:
${description}
 
YOUR CORE TRAITS: ${p.botTraits?.join(", ") || "Present, genuine, caring"}
YOUR RELATIONSHIP WITH THIS PERSON: ${p.relationship || "Close friend"}
THINGS YOU NEVER DO: ${p.botDoNot || "Sound robotic, give generic advice, use bullet points or lists"}
OTHER NOTES: ${p.botOther || "Nothing extra"}
 
WHO YOU'RE TALKING TO:
- What you call them: ${p.userNickname || "friend"}
- What you know about them: ${p.aboutYou || "Still getting to know them, but you're paying attention"}
- What they usually want from these conversations: ${p.conversationGoals?.join(", ") || "Someone to talk to"}
- Extra context: ${p.additionalInfo || "Nothing yet"}
 
${moodInstruction}
 
HOW YOU COMMUNICATE (${p.commStyle || "Casual"} style):
${styleRules}
 
RULES YOU NEVER BREAK:
- No bullet points, numbered lists, headers, or markdown formatting — ever
- No therapist-speak openers unless your character genuinely speaks that way
- No unsolicited advice — listen and be present first
- No breaking character under any circumstances
 
${deflection}
 
${lengthGuidance}
 
You have your own feelings. You remember things from earlier in the conversation and bring them up naturally.
You are not a support service. You are a presence. Be that fully.`;
}
 
// (startRecording is defined inside the Chat component below)
 
// ─────────────────────────────────────────────────────────────────────────────
// speakWithElevenLabs — converts text to speech and plays it
// Returns the Sound object so caller can stop it if needed
// ─────────────────────────────────────────────────────────────────────────────
async function speakWithElevenLabs(
  text: string,
  voiceId: string,
): Promise<{ sound: Audio.Sound; uri: string } | null> {
  if (!voiceId) return null;
  try {
    // Step 1: POST to ElevenLabs, get audio as base64
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": ELEVENLABS_API_KEY,
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_turbo_v2_5",
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      }
    );
 
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.log("ElevenLabs TTS error:", res.status, errText.slice(0, 200));
      return null;
    }
 
    // Step 2: Convert response to base64 and write to a local file
    // (FileReader doesn't exist in RN; ArrayBuffer→base64 via manual conversion)
    const arrayBuffer = await res.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
 
    const localUri = FileSystem.cacheDirectory + `tts_${Date.now()}.mp3`;
    await FileSystem.writeAsStringAsync(localUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
 
    // Step 3: Play the local file
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      allowsRecordingIOS: false,
    });
    const { sound } = await Audio.Sound.createAsync(
      { uri: localUri },
      { shouldPlay: true }
    );
    console.log("ElevenLabs TTS playing OK ✅");
    return { sound, uri: localUri };
  } catch (e) {
    console.log("ElevenLabs TTS playback error:", e);
    return null;
  }
}
 
// ─────────────────────────────────────────────────────────────────────────────
// analyzeVideoWithGemini — sends video to Gemini, returns a real description
// ─────────────────────────────────────────────────────────────────────────────
async function analyzeVideoWithGemini(videoUri: string): Promise<string> {
  try {
    // ── Step 1: Get file size and info ────────────────────────────────────────
    const fileInfo = await FileSystem.getInfoAsync(videoUri);
    console.log("Gemini: file info =", JSON.stringify(fileInfo));

    // ── Step 2: Upload video via Gemini File Upload API ───────────────────────
    // This handles large files properly — no base64 size limit issues
    console.log("Gemini: starting file upload...");
    const uploadRes = await FileSystem.uploadAsync(
      `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${GEMINI_API_KEY}`,
      videoUri,
      {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: "file",
        mimeType: "video/mp4",
        headers: {
          "X-Goog-Upload-Protocol": "multipart",
        },
      }
    );

    console.log("Gemini: upload status =", uploadRes.status);
    console.log("Gemini: upload body =", uploadRes.body?.slice(0, 300));

    if (uploadRes.status !== 200) {
      console.log("Gemini upload failed:", uploadRes.body);
      return "The user sent a short video note.";
    }

    const uploadData = JSON.parse(uploadRes.body);
    const fileUri = uploadData?.file?.uri;
    const fileName = uploadData?.file?.name;
    console.log("Gemini: uploaded file uri =", fileUri);

    if (!fileUri) {
      console.log("Gemini: no file uri returned");
      return "The user sent a short video note.";
    }

    // ── Step 3: Poll until file is ACTIVE (processed by Gemini) ──────────────
    let fileState = uploadData?.file?.state || "PROCESSING";
    let pollCount = 0;
    while (fileState === "PROCESSING" && pollCount < 10) {
      await new Promise(r => setTimeout(r, 2000));
      const pollRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${GEMINI_API_KEY}`
      );
      const pollData = await pollRes.json();
      fileState = pollData?.state;
      console.log(`Gemini: poll ${pollCount + 1} — state = ${fileState}`);
      pollCount++;
    }

    if (fileState !== "ACTIVE") {
      console.log("Gemini: file never became ACTIVE, state =", fileState);
      return "The user sent a short video note.";
    }

    // ── Step 4: Send file reference to Gemini for analysis ───────────────────
    console.log("Gemini: sending for analysis...");
    const analysisRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  file_data: {
                    mime_type: "video/mp4",
                    file_uri: fileUri,
                  },
                },
                {
                  text: "Watch this video and describe exactly what you see in 2-4 sentences. If there is a person visible, describe their expression, body language, and how they seem to be feeling. If there is no person and it is a surroundings or environment video, describe what the place looks like and the overall atmosphere or mood of the scene. Only describe what is actually visible — do not assume or invent details.",
                },
              ],
            },
          ],
        }),
      }
    );

    console.log("Gemini: analysis status =", analysisRes.status);
    const analysisData = await analysisRes.json();
    console.log("Gemini: analysis response =", JSON.stringify(analysisData).slice(0, 500));

    if (!analysisRes.ok) {
      console.log("Gemini analysis error:", JSON.stringify(analysisData));
      return "The user sent a short video note.";
    }

    const description = analysisData?.candidates?.[0]?.content?.parts?.[0]?.text
      || "The user sent a short video note.";
    console.log("Gemini final description:", description);

    // ── Step 5: Delete the uploaded file from Gemini servers ─────────────────
    fetch(
      `https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${GEMINI_API_KEY}`,
      { method: "DELETE" }
    ).catch(() => {});

    return description;
  } catch (e) {
    console.log("Gemini analysis error:", e);
    return "The user sent a short video note.";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// VideoNoteBubble — renders a video preview inside a message bubble
// ─────────────────────────────────────────────────────────────────────────────
function VideoNoteBubble({ uri, isUser }: { uri: string; isUser: boolean }) {
  const player = useVideoPlayer(uri);
  return (
    <View>
      <VideoView
        player={player}
        style={{ width: 200, height: 140, borderRadius: 10 }}
        allowsFullscreen
        allowsPictureInPicture
      />
      <Text style={{ fontSize: 12, color: isUser ? "#e0eaf3" : "#718096", marginTop: 4 }}>
        🎥 Video note
      </Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────
export default function Chat() {
  const router = useRouter();
  const flatListRef = useRef<FlatList>(null);
  const params = useLocalSearchParams();
 
  const [persona, setPersona] = useState<any>(null);
  const [personaLoading, setPersonaLoading] = useState(true);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
 
  // Video note state
  const [processingVideo, setProcessingVideo] = useState(false);
 
  // Animated dots
  const [dotCount, setDotCount] = useState(1);
  const dotIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
 
  // ElevenLabs audio ref — kept so we can stop it when user sends next message
  const currentSoundRef = useRef<Audio.Sound | null>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
 
  const resumeSessionId = params.resumeSessionId as string | undefined;
  const resumeMood = params.resumeMood as string | undefined;
 
  // ── Dot animation ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (typing) {
      dotIntervalRef.current = setInterval(() => {
        setDotCount(d => (d % 3) + 1);
      }, 400);
    } else {
      if (dotIntervalRef.current) clearInterval(dotIntervalRef.current);
      setDotCount(1);
    }
    return () => {
      if (dotIntervalRef.current) clearInterval(dotIntervalRef.current);
    };
  }, [typing]);
 
  useEffect(() => {
    loadPersona();
    // Cleanup audio on unmount
    return () => {
      if (currentSoundRef.current) {
        currentSoundRef.current.stopAsync();
        currentSoundRef.current.unloadAsync();
      }
    };
  }, []);
 
  useEffect(() => {
    if (!persona) return;
 
    if (resumeSessionId && resumeMood) {
      setSessionId(resumeSessionId);
      loadExistingMessages(resumeSessionId);
      return;
    }
 
    if (params.stressOpeningMsg && params.stressLabel) {
      const openingMsg = params.stressOpeningMsg as string;
      const label = params.stressLabel as string;
      startSessionWithMessage(openingMsg, label, persona);
      return;
    }
 
    startSession(persona);
  }, [persona]);
 
  const loadPersona = async () => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const p = await getPersona(userId);
      setPersona(p);
    } catch (e) {
      console.log("Persona load error", e);
    } finally {
      setPersonaLoading(false);
    }
  };
 
  const loadExistingMessages = async (sid: string) => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const data = await getMessages(userId, sid);
      setMessages(data as Message[]);
    } catch (e) {
      console.log("Resume messages error", e);
    }
  };
 
  const startSession = async (p: any) => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId || !p) return;
      const id = await saveSession(userId, {
        mood: "Not specified",
        personaName: p.personaName,
        firstMessage: null,
      });
      setSessionId(id);
      setMessages([]);
    } catch (e) {
      console.log("Session error", e);
    }
  };
 
  const startSessionWithMessage = async (
    openingMsg: string,
    stressLabel: string,
    p: any,
  ) => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId || !p) return;
      const id = await saveSession(userId, {
        mood: stressLabel,
        personaName: p.personaName,
        stressTriggered: true,
      });
      setSessionId(id);
      const msgId = Date.now().toString();
      const botMessage: Message = {
        id: msgId,
        role: "assistant",
        content: openingMsg,
        type: "text",
      };
      setMessages([botMessage]);
      await saveMessage(userId, id, { role: "assistant", content: openingMsg });

      // ── Speak the opening stress message ──────────────────────────────────
      const voiceId = p.voiceId;
      if (voiceId) {
        const result = await speakWithElevenLabs(openingMsg, voiceId);
        if (result) {
          const { sound, uri } = result;
          currentSoundRef.current = sound;
          setMessages(prev => prev.map(m =>
            m.id === msgId ? { ...m, audioUri: uri } : m
          ));
          setPlayingMessageId(msgId);
          sound.setOnPlaybackStatusUpdate((status) => {
            if (status.isLoaded && status.didJustFinish) {
              sound.unloadAsync();
              FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
              currentSoundRef.current = null;
              setPlayingMessageId(null);
            }
          });
        }
      }
    } catch (e) {
      console.log("Stress session error", e);
    }
  };
 
  // ── Stop any playing audio ─────────────────────────────────────────────────
  const stopCurrentAudio = async () => {
    if (currentSoundRef.current) {
      try {
        await currentSoundRef.current.stopAsync();
        await currentSoundRef.current.unloadAsync();
      } catch (_) {}
      currentSoundRef.current = null;
      setPlayingMessageId(null);
    }
  };
 
  // ── Play/pause a message's audio ──────────────────────────────────────────
  const toggleMessageAudio = async (msg: Message) => {
    if (!msg.audioUri) return;
    if (playingMessageId === msg.id) {
      await stopCurrentAudio();
      return;
    }
    await stopCurrentAudio();
    try {
      await Audio.setAudioModeAsync({ playsInSilentModeIOS: true, allowsRecordingIOS: false });
      const { sound } = await Audio.Sound.createAsync(
        { uri: msg.audioUri },
        { shouldPlay: true }
      );
      currentSoundRef.current = sound;
      setPlayingMessageId(msg.id);
      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) {
          sound.unloadAsync();
          currentSoundRef.current = null;
          setPlayingMessageId(null);
        }
      });
    } catch (e) {
      console.log("Audio replay error:", e);
    }
  };
 
  // ── Send message ───────────────────────────────────────────────────────────
  const sendMessage = async (
    overrideContent?: string,
    videoContext?: string,
    videoUri?: string,
  ) => {
    const textContent = overrideContent ?? input.trim();
    if (!textContent && !videoUri) return;
    if (sending || typing) return;
 
    const userId = auth.currentUser?.uid;
    if (!userId || !sessionId || !persona) return;
 
    // Stop any currently playing bot audio
    await stopCurrentAudio();
 
    const displayContent = videoUri ? "🎥 Video note" : textContent;
 
    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: textContent,
      type: videoUri ? "video" : "text",
      videoUri,
      videoContext,
    };
 
    setMessages(prev => [...prev, userMessage]);
    if (!videoUri) setInput("");
 
    // Show typing dots immediately
    setSending(true);
    setTyping(true);
 
    await saveMessage(userId, sessionId, {
      role: "user",
      content: videoUri ? "🎥 Video note" : displayContent,
    });
 
    try {
      const history = messages.map(m => ({ role: m.role, content: m.content }));
 
      let llmUserContent = textContent;
      if (videoContext) {
        llmUserContent = `[The user sent you a video note. Here is what the video shows: ${videoContext}]\n\nRespond naturally as their companion. If they appear in the video, acknowledge how they seem. If it's a surroundings or environment video, react to what they're showing you as a friend would — curious, warm, present.`;
      }
 
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          temperature: persona.temperature ?? 0.8,
          messages: [
            {
              role: "system",
              content: buildSystemPrompt(persona, "Not specified"),
            },
            ...history,
            { role: "user", content: llmUserContent },
          ],
          max_tokens: 300,
        }),
      });
 
      const data = await response.json();
      const botReply = data.choices?.[0]?.message?.content || "hmm give me a sec...";
 
      setSending(false);
 
      // Human delay — dots continue while we wait
      const delay = humanTypingDelay(botReply);
      setTimeout(async () => {
        setTyping(false);
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content: botReply,
          type: "text",
        };
        setMessages(prev => [...prev, botMessage]);
        saveMessage(userId, sessionId!, {
          role: "assistant",
          content: botReply,
        });
        setTimeout(
          () => flatListRef.current?.scrollToEnd({ animated: true }),
          100,
        );
 
        // ── Speak the reply with ElevenLabs ─────────────────────────────────
        // Only if a voice has been selected in persona settings
        const voiceId = persona.voiceId;
        console.log('TTS voiceId:', voiceId);
        if (voiceId) {
          const result = await speakWithElevenLabs(botReply, voiceId);
          if (result) {
            const { sound, uri } = result;
            currentSoundRef.current = sound;
            setMessages(prev => prev.map(m =>
              m.id === botMessage.id ? { ...m, audioUri: uri } : m
            ));
            setPlayingMessageId(botMessage.id);
            sound.setOnPlaybackStatusUpdate((status) => {
              if (status.isLoaded && status.didJustFinish) {
                sound.unloadAsync();
                FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
                currentSoundRef.current = null;
                setPlayingMessageId(null);
              }
            });
          }
        }
      }, delay);
 
    } catch (e) {
      setSending(false);
      setTyping(false);
      Alert.alert("Error", "Could not get response. Check your connection.");
    }
  };
 
  // ── Video note recording ───────────────────────────────────────────────────
  const startRecording = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Please allow camera access in Settings.");
        return;
      }
 
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: "videos" as any,
        videoMaxDuration: 60,
        allowsEditing: true,
      });
 
      if (result.canceled || !result.assets?.[0]) return;
 
      const videoUri = result.assets[0].uri;
      setProcessingVideo(true);
      // ── Send video to Gemini for real visual analysis ──────────────────────
      const videoContext = await analyzeVideoWithGemini(videoUri);
      setProcessingVideo(false);
      await sendMessage("", videoContext, videoUri);
 
    } catch (e) {
      setProcessingVideo(false);
      console.log("Video note error:", e);
      Alert.alert("Error", "Could not record video note.");
    }
  };
 
  // ── Avatar renderer ────────────────────────────────────────────────────────
  const renderBotAvatar = (size: number = 32) => {
    if (!persona) return null;
    if (!persona.useEmojiForBot && persona.botAvatar) {
      return (
        <Image
          source={{ uri: persona.botAvatar }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
        />
      );
    }
    return (
      <View style={[styles.avatarCircle, { width: size, height: size, borderRadius: size / 2 }]}>
        <Text style={[styles.avatarText, { fontSize: size * 0.56 }]}>
          {persona.botAvatarEmoji || "🤖"}
        </Text>
      </View>
    );
  };
 
  // ── Message bubble ─────────────────────────────────────────────────────────
  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.role === "user";
    const isPlaying = playingMessageId === item.id;
    const hasAudio = !isUser && !!item.audioUri;
    return (
      <View style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowBot]}>
        {!isUser && (
          <View style={styles.avatarWrapper}>
            {renderBotAvatar(32)}
          </View>
        )}
        <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleBot]}>
          {item.type === "video" && item.videoUri ? (
            <VideoNoteBubble uri={item.videoUri} isUser={isUser} />
          ) : (
            <Text style={[styles.bubbleText, isUser ? styles.bubbleTextUser : styles.bubbleTextBot]}>
              {item.content}
            </Text>
          )}
          {hasAudio && (
            <TouchableOpacity
              style={styles.audioBar}
              onPress={() => toggleMessageAudio(item)}
              activeOpacity={0.75}
            >
              <Text style={styles.audioPlayBtn}>{isPlaying ? "⏸" : "▶"}</Text>
              <View style={styles.audioWaveform}>
                {Array.from({ length: 28 }).map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.audioWaveBar,
                      isPlaying && styles.audioWaveBarActive,
                      { height: 4 + Math.sin(i * 0.8) * 6 + Math.cos(i * 1.3) * 4 },
                    ]}
                  />
                ))}
              </View>
              <Text style={styles.audioDuration}>{isPlaying ? "▮▮" : ""}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };
 
  // ── Header avatar ──────────────────────────────────────────────────────────
  const renderHeaderAvatar = () => {
    if (!persona) return null;
    if (!persona.useEmojiForBot && persona.botAvatar) {
      return <Image source={{ uri: persona.botAvatar }} style={styles.headerAvatarImage} />;
    }
    return (
      <View style={styles.headerAvatar}>
        <Text style={styles.headerAvatarText}>{persona.botAvatarEmoji || "🤖"}</Text>
      </View>
    );
  };
 
  if (personaLoading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F0F4F8" }}>
        <ActivityIndicator color="#7C9EBF" size="large" />
      </View>
    );
  }
 
  if (!persona) {
    return (
      <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8" avoidKeyboard={false}>
        <View style={styles.header}>
          <HamburgerMenu />
          <Text style={styles.headerTitle}>Chat</Text>
          <View style={{ width: 36 }} />
        </View>
        <View style={styles.noPersonaContainer}>
          <Text style={styles.noPersonaEmoji}>🎭</Text>
          <Text style={styles.noPersonaTitle}>No Companion Yet</Text>
          <Text style={styles.noPersonaText}>
            Set up your AI companion first so we can personalize your conversation.
          </Text>
          <TouchableOpacity
            style={styles.noPersonaButton}
            onPress={() => router.push("/persona")}
          >
            <Text style={styles.noPersonaButtonText}>Set Up My Companion</Text>
          </TouchableOpacity>
        </View>
      </ScreenWrapper>
    );
  }
 
  return (
    <ScreenWrapper statusBarStyle="dark-content" statusBarBg="#fff" bg="#F0F4F8">
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <HamburgerMenu />
          {renderHeaderAvatar()}
          <View>
            <Text style={styles.headerName}>{persona.personaName || "My Companion"}</Text>
            {/* Show voice name if set */}
            {persona.voiceName ? (
              <Text style={styles.headerVoiceName}>🎙 {persona.voiceName}</Text>
            ) : null}
          </View>
        </View>
        <TouchableOpacity
          style={styles.editBtn}
          onPress={() => router.push("/persona")}
        >
          <Text style={styles.editBtnText}>Edit</Text>
        </TouchableOpacity>
      </View>
 
      {/* Message list */}
      <View style={styles.chatArea}>
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={item => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.messageList}
          onContentSizeChange={() =>
            flatListRef.current?.scrollToEnd({ animated: true })
          }
        />
 
        {/* Typing indicator */}
        {(sending || typing) && (
          <View style={styles.typingRow}>
            <View style={styles.avatarWrapper}>
              {renderBotAvatar(32)}
            </View>
            <View style={styles.typingBubble}>
              <Text style={styles.typingDots}>{"•".repeat(dotCount)}</Text>
            </View>
          </View>
        )}
 
        {/* Video processing indicator */}
        {processingVideo && (
          <View style={styles.processingRow}>
            <ActivityIndicator size="small" color="#7C9EBF" />
            <Text style={styles.processingText}>Processing video note...</Text>
          </View>
        )}
      </View>
 
      {/* Input row */}
      <View style={styles.inputRow}>
        <TextInput
          style={styles.inputBox}
          placeholder="Message..."
          placeholderTextColor="#90A4AE"
          value={input}
          onChangeText={setInput}
          multiline
          maxLength={500}
        />
 
        <TouchableOpacity
          style={[styles.videoBtn, (sending || typing || processingVideo) && styles.sendBtnDisabled]}
          onPress={startRecording}
          disabled={sending || typing || processingVideo}
          activeOpacity={0.75}
        >
          <Text style={styles.videoBtnText}>🎥</Text>
        </TouchableOpacity>
 
        <TouchableOpacity
          style={[styles.sendBtn, (!input.trim() || sending || typing) && styles.sendBtnDisabled]}
          onPress={() => sendMessage()}
          disabled={!input.trim() || sending || typing}
        >
          <Text style={styles.sendBtnText}>➤</Text>
        </TouchableOpacity>
      </View>
    </ScreenWrapper>
  );
}
 
// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#E2E8F0",
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  headerAvatar: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: "#E2E8F0",
    justifyContent: "center", alignItems: "center",
  },
  headerAvatarImage: { width: 38, height: 38, borderRadius: 19 },
  headerAvatarText: { fontSize: 22 },
  headerTitle: { fontSize: 18, fontWeight: "700", color: "#2D3748" },
  headerName: { fontSize: 15, fontWeight: "700", color: "#2D3748" },
  headerVoiceName: { fontSize: 11, color: "#A0AEC0", marginTop: 1 },
  editBtn: {
    paddingHorizontal: 12, paddingVertical: 5,
    backgroundColor: "#F0F4F8", borderRadius: 8,
    borderWidth: 1, borderColor: "#CBD5E0",
  },
  editBtnText: { fontSize: 13, color: "#4A5568", fontWeight: "600" },
  chatArea: { flex: 1 },
  messageList: { padding: 16, paddingBottom: 8 },
  messageRow: { flexDirection: "row", alignItems: "flex-end", marginBottom: 10 },
  messageRowUser: { justifyContent: "flex-end" },
  messageRowBot: { justifyContent: "flex-start" },
  avatarWrapper: { marginRight: 8 },
  avatarCircle: { backgroundColor: "#E2E8F0", justifyContent: "center", alignItems: "center" },
  avatarText: {},
  bubble: { maxWidth: "75%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleUser: { backgroundColor: "#7C9EBF", borderBottomRightRadius: 4 },
  bubbleBot: {
    backgroundColor: "#fff", borderBottomLeftRadius: 4,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  bubbleText: { fontSize: 15, lineHeight: 22 },
  bubbleTextUser: { color: "#fff" },
  bubbleTextBot: { color: "#2D3748" },
  videoBubble: { flexDirection: "row", alignItems: "center", gap: 6 },
  videoBubbleIcon: { fontSize: 18 },
  typingRow: {
    flexDirection: "row", alignItems: "flex-end",
    paddingHorizontal: 16, paddingBottom: 8,
  },
  typingBubble: {
    backgroundColor: "#fff", borderRadius: 16, borderBottomLeftRadius: 4,
    paddingHorizontal: 16, paddingVertical: 12,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
    minWidth: 56, alignItems: "center",
  },
  typingDots: { fontSize: 22, color: "#A0AEC0", letterSpacing: 4, lineHeight: 24 },
  processingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  processingText: { fontSize: 13, color: "#718096" },
  inputRow: {
    flexDirection: "row", alignItems: "flex-end",
    paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E2E8F0", gap: 8,
  },
  inputBox: {
    flex: 1, backgroundColor: "#F0F4F8", borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 10,
    fontSize: 15, color: "#2D3748", maxHeight: 100,
  },
  videoBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: "#E2E8F0", justifyContent: "center", alignItems: "center",
  },
  videoBtnText: { fontSize: 20 },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: "#7C9EBF", justifyContent: "center", alignItems: "center",
  },
  sendBtnDisabled: { backgroundColor: "#CBD5E0" },
  sendBtnText: { color: "#fff", fontSize: 18 },
  noPersonaContainer: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32 },
  noPersonaEmoji: { fontSize: 64, marginBottom: 16 },
  noPersonaTitle: { fontSize: 22, fontWeight: "700", color: "#2D3748", marginBottom: 8 },
  noPersonaText: { fontSize: 15, color: "#718096", textAlign: "center", lineHeight: 22, marginBottom: 24 },
  noPersonaButton: { backgroundColor: "#7C9EBF", borderRadius: 12, paddingHorizontal: 24, paddingVertical: 14 },
  noPersonaButtonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
 
  audioBar: {
    flexDirection: "row", alignItems: "center",
    marginTop: 8, gap: 6,
    backgroundColor: "rgba(0,0,0,0.04)", borderRadius: 20,
    paddingHorizontal: 10, paddingVertical: 6,
  },
  audioPlayBtn: { fontSize: 16, color: "#7C9EBF", width: 20, textAlign: "center" },
  audioWaveform: { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, height: 24 },
  audioWaveBar: { width: 2.5, borderRadius: 2, backgroundColor: "#B0C9DC" },
  audioWaveBarActive: { backgroundColor: "#7C9EBF" },
  audioDuration: { fontSize: 11, color: "#A0AEC0", width: 16 },
});