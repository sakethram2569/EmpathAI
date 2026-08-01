/**
 * chat.tsx — Main chat screen
 *
 * Changes in this version:
 *  - NEW: Camera button replaces video-only 🎥 button
 *         · Tap = take photo (single frame, sent to Groq vision)
 *         · Long press = record video note (same as before, ≤15s)
 *         · Fill animation on press-in: red ring charges up over 600ms
 *           to signal "hold for video" — resets if user releases early
 *  - NEW: Photo support in chat
 *         · analyzePhotoWithGroq() sends single base64 image to Groq vision
 *         · PhotoBubble renders inline thumbnail (aspect-ratio-aware)
 *         · Tap thumbnail → full-screen modal with dark backdrop
 *         · Modal dismisses via backdrop tap, close button, or hardware back
 *  - NEW: processingMedia replaces processingVideo (covers both photo + video)
 *  - UPDATED: LLM prompt for visual messages now references persona by name
 *             so bot reacts in character, not generically
 *  - UPDATED: All code blocks have explanatory comments for debugging
 *  - All previous features retained (voice toggle, TTS, typing delay, etc.)
 */

import { useLocalSearchParams } from "expo-router";
import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList,
  StyleSheet, ActivityIndicator, Alert, Image,
  Animated, Modal, TouchableWithoutFeedback, Dimensions,
  BackHandler,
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
import * as VideoThumbnails from "expo-video-thumbnails";

// ─────────────────────────────────────────────────────────────────────────────
// API Keys
// ─────────────────────────────────────────────────────────────────────────────
const GROQ_API_KEY = process.env.EXPO_PUBLIC_GROQ_API_KEY;
const ELEVENLABS_API_KEY = process.env.EXPO_PUBLIC_ELEVENLABS_API_KEY;

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
// Duration (ms) the user must hold the camera button to trigger video mode.
// Matches delayLongPress on the TouchableOpacity so animation and trigger align.
const LONG_PRESS_DURATION = 600;

// Max width for photo thumbnails in the chat bubble.
// Height is derived from the image's actual aspect ratio.
const THUMBNAIL_MAX_WIDTH = 200;
const THUMBNAIL_MAX_HEIGHT = 260; // cap for very tall portrait images

// Screen dimensions used for the full-screen photo modal
const SCREEN_WIDTH = Dimensions.get("window").width;
const SCREEN_HEIGHT = Dimensions.get("window").height;

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
// "photo" added alongside "text" and "video"
type MessageType = "text" | "video" | "photo";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  type?: MessageType;
  videoUri?: string;       // local URI for video note playback
  photoUri?: string;       // local URI for photo display
  photoWidth?: number;     // original photo width (for aspect ratio calc)
  photoHeight?: number;    // original photo height (for aspect ratio calc)
  videoContext?: string;   // Groq vision description (video)
  photoContext?: string;   // Groq vision description (photo)
  audioUri?: string;       // local URI for ElevenLabs TTS audio
};

// ─────────────────────────────────────────────────────────────────────────────
// humanTypingDelay
// Calculates a realistic typing delay before the bot message appears.
// Based on word count: ~60ms per word, clamped between 1500ms and 5000ms.
// This makes longer replies feel like they take more time to "type".
// ─────────────────────────────────────────────────────────────────────────────
function humanTypingDelay(text: string): number {
  const words = text.trim().split(/\s+/).length;
  return Math.min(Math.max(words * 60, 1500), 5000);
}

// ─────────────────────────────────────────────────────────────────────────────
// buildSystemPrompt
// Constructs the full system prompt sent to the LLM on every message.
// Encodes persona identity, communication style, mood awareness,
// relationship context, and hard formatting rules into a single string.
// The persona name is passed explicitly so visual-response prompts can
// reference it for in-character reactions to photos/videos.
// ─────────────────────────────────────────────────────────────────────────────
function buildSystemPrompt(p: any, selectedMood: string): string {
  // Use polished description if the user opted for it, otherwise raw
  const description = p.usePolished && p.polishedDescription
    ? p.polishedDescription
    : p.botDescription;

  // Maps each communication style to a set of concrete behavioural rules.
  // These are injected into the prompt so the LLM has specific guidance,
  // not just a label like "be casual".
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

  // Mood instruction: if a mood is known, guide the bot to adapt silently
  // (don't announce the mood, just let it shape tone and pacing)
  const moodInstruction = selectedMood && selectedMood !== "Not specified"
    ? `The person's current emotional state: ${selectedMood}

Don't announce you noticed. Don't say "I can see you're feeling X". Just let it shape how you show up.
- If they're anxious: slow down, be a steady presence, don't pile on information
- If they're sad: don't try to fix it immediately. Sit with them first
- If they're frustrated: don't be chipper. Match their energy then gradually ground it
- If they're tired: keep things light, low-effort for them to respond to
- If they're good: be genuinely glad, let the conversation flow freely`
    : `You don't know their mood yet. Start present and warm, read their first message, adjust.`;

  // Detect non-human personas (animals, spirits, robots, etc.)
  // so we can adjust the AI-deflection script and response length accordingly
  const descLower = (description || "").toLowerCase();
  const isNonHuman = ["dog", "cat", "animal", "spirit", "ghost", "dragon",
    "robot", "alien", "creature", "beast", "wolf"].some(w => descLower.includes(w));

  // How the persona deflects "are you an AI?" questions — style varies by persona type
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

  // Response length guidance varies by style and persona type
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

// ─────────────────────────────────────────────────────────────────────────────
// speakWithElevenLabs
// Converts text to speech via ElevenLabs API and saves it as a local MP3.
// Returns the Sound object (for playback control) and the local file URI
// (so the ▶ button can replay it later without re-fetching).
// Does NOT auto-play — the caller decides whether to play immediately
// based on the autoPlayVoice toggle.
// ─────────────────────────────────────────────────────────────────────────────
async function speakWithElevenLabs(
  text: string,
  voiceId: string,
): Promise<{ sound: Audio.Sound; uri: string } | null> {
  if (!voiceId) return null;
  try {
    // POST to ElevenLabs TTS endpoint with turbo model for low latency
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

    // React Native doesn't have FileReader, so we manually convert
    // the ArrayBuffer response to base64 using btoa + String.fromCharCode
    const arrayBuffer = await res.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);

    // Write the base64 audio to a temp file in the app cache directory
    const localUri = FileSystem.cacheDirectory + `tts_${Date.now()}.mp3`;
    await FileSystem.writeAsStringAsync(localUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });

    // Create the Sound object without starting playback — the caller
    // decides whether to play now (autoPlayVoice) or leave it for the
    // ▶ button (toggleMessageAudio creates its own Sound when tapped).
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      allowsRecordingIOS: false,
    });
    const { sound } = await Audio.Sound.createAsync(
      { uri: localUri },
      { shouldPlay: false }
    );
    console.log("ElevenLabs TTS ready ✅");
    return { sound, uri: localUri };
  } catch (e) {
    console.log("ElevenLabs TTS playback error:", e);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// analyzePhotoWithGroq
// Sends a single photo to the Groq vision model as a base64 image_url block.
// Returns a 2-4 sentence description of what the photo shows —
// used to inject visual context into the LLM prompt so the bot can
// react to the photo in character.
// ─────────────────────────────────────────────────────────────────────────────
async function analyzePhotoWithGroq(photoUri: string): Promise<string> {
  try {
    console.log("Groq vision (photo): reading image from", photoUri);

    // Read the image file as base64 so it can be sent inline in the API request
    const base64 = await FileSystem.readAsStringAsync(photoUri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    // Build the vision request with a single image_url block
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: "qwen/qwen3.6-27b", // was meta-llama/llama-4-scout-17b-16e-instruct, deprecated (shutdown 07/17/26)
        max_tokens: 300,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: {
                  url: `data:image/jpeg;base64,${base64}`,
                },
              },
              {
                type: "text",
                // Prompt is intentionally observation-only — no assumptions.
                // The LLM (main chat model) will handle the emotional reaction.
                text: "Describe this photo in 2-4 sentences. If a person is visible, describe their expression, body language, setting, and how they appear to be feeling. If it shows a place or object, describe what it is and its mood or atmosphere. Only describe what is actually visible — do not assume or invent details.",
              },
            ],
          },
        ],
      }),
    });

    console.log("Groq vision (photo): response status =", res.status);
    const data = await res.json();

    if (!res.ok) {
      console.log("Groq vision (photo) error:", JSON.stringify(data).slice(0, 300));
      return "The user sent a photo.";
    }

    const description = data.choices?.[0]?.message?.content || "The user sent a photo.";
    console.log("Groq vision (photo) description:", description);
    return description;
  } catch (e) {
    console.log("Groq vision (photo) error:", e);
    return "The user sent a photo.";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// analyzeVideoWithGroq
// Extracts 5 frames spread evenly across the video (5%→95% of duration)
// using expo-video-thumbnails, reads each as base64, and sends all 5 to
// the Groq vision model in a single request.
// Returns a 2-4 sentence description for LLM context injection.
// Frame count is capped at 5 — this model's image limit per request.
// ─────────────────────────────────────────────────────────────────────────────
async function analyzeVideoWithGroq(videoUri: string, durationMs: number): Promise<string> {
  try {
    // 5 frames is the model's per-request image limit
    const FRAME_COUNT = 5;

    console.log("Groq vision (video): extracting frames from duration =", durationMs);

    // Build timestamp array spread from 5% to 95% of video duration.
    // Avoiding t=0 (often a black frame) and t=end (may be incomplete).
    const framePromises = Array.from({ length: FRAME_COUNT }, (_, i) => {
      const fraction = 0.05 + (i / (FRAME_COUNT - 1)) * 0.90;
      const timeMs = Math.floor(fraction * durationMs);
      return VideoThumbnails.getThumbnailAsync(videoUri, {
        time: timeMs,
        quality: 0.6,
      });
    });

    // Use allSettled so one failed frame doesn't abort the whole batch
    const frameResults = await Promise.allSettled(framePromises);
    const validFrames = frameResults
      .filter((r): r is PromiseFulfilledResult<VideoThumbnails.VideoThumbnailsResult> =>
        r.status === "fulfilled"
      )
      .map(r => r.value);

    console.log(`Groq vision (video): got ${validFrames.length} frames`);

    if (validFrames.length === 0) {
      console.log("Groq vision (video): no frames extracted, returning fallback");
      return "The user sent a short video note.";
    }

    // Read each extracted thumbnail file as base64
    const base64Frames = await Promise.all(
      validFrames.map(frame =>
        FileSystem.readAsStringAsync(frame.uri, {
          encoding: FileSystem.EncodingType.Base64,
        })
      )
    );

    // Build one image_url content block per frame
    const imageBlocks = base64Frames.map(b64 => ({
      type: "image_url",
      image_url: {
        url: `data:image/jpeg;base64,${b64}`,
      },
    }));

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: "qwen/qwen3.6-27b", // was meta-llama/llama-4-scout-17b-16e-instruct, deprecated (shutdown 07/17/26)
        max_tokens: 300,
        messages: [
          {
            role: "user",
            content: [
              ...imageBlocks,
              {
                type: "text",
                text: "These are frames taken from a short video note. Look at them in sequence and describe in 2-4 sentences what you observe. If a person is visible, describe their expression, body language, and how they appear to be feeling. If it shows a place or environment, describe the setting and its mood or atmosphere. Only describe what is actually visible — do not assume or invent details.",
              },
            ],
          },
        ],
      }),
    });

    console.log("Groq vision (video): response status =", res.status);
    const data = await res.json();

    if (!res.ok) {
      console.log("Groq vision (video) error:", JSON.stringify(data).slice(0, 300));
      return "The user sent a short video note.";
    }

    const description = data.choices?.[0]?.message?.content || "The user sent a short video note.";
    console.log("Groq vision (video) description:", description);

    // Clean up thumbnail temp files after we're done with them
    validFrames.forEach(frame => {
      FileSystem.deleteAsync(frame.uri, { idempotent: true }).catch(() => {});
    });

    return description;
  } catch (e) {
    console.log("Groq vision (video) error:", e);
    return "The user sent a short video note.";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// VideoNoteBubble
// Renders a video note inside a chat bubble using expo-video's VideoView.
// The player is created from the local URI (already on device after recording).
// allowsFullscreen and allowsPictureInPicture give the user playback controls.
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
// PhotoBubble
// Renders a photo inside a chat bubble with aspect-ratio-aware thumbnail sizing.
// Tapping the thumbnail opens a full-screen modal for viewing.
//
// Sizing logic:
//   - If image is wider than tall (landscape): constrain to THUMBNAIL_MAX_WIDTH,
//     derive height from aspect ratio
//   - If image is taller than wide (portrait): constrain to THUMBNAIL_MAX_HEIGHT,
//     derive width from aspect ratio
//   - Both dimensions are also capped to avoid overflow either direction
//
// Modal:
//   - Dark semi-transparent backdrop (TouchableWithoutFeedback to dismiss)
//   - Image fills available screen width while maintaining aspect ratio
//   - Hardware back button also dismisses (via BackHandler in parent component)
// ─────────────────────────────────────────────────────────────────────────────
function PhotoBubble({
  uri,
  width,
  height,
  isUser,
}: {
  uri: string;
  width?: number;
  height?: number;
  isUser: boolean;
}) {
  // Controls whether the full-screen modal is visible
  const [modalVisible, setModalVisible] = useState(false);

  // ── Calculate thumbnail dimensions ────────────────────────────────────────
  // Fall back to square if dimensions weren't captured from ImagePicker
  const srcW = width || 200;
  const srcH = height || 200;
  const aspectRatio = srcW / srcH;

  let thumbW: number;
  let thumbH: number;

  if (aspectRatio >= 1) {
    // Landscape or square: width-constrained
    thumbW = THUMBNAIL_MAX_WIDTH;
    thumbH = Math.round(THUMBNAIL_MAX_WIDTH / aspectRatio);
  } else {
    // Portrait: height-constrained
    thumbH = Math.min(THUMBNAIL_MAX_HEIGHT, Math.round(THUMBNAIL_MAX_WIDTH / aspectRatio));
    thumbW = Math.round(thumbH * aspectRatio);
  }

  // ── Calculate full-screen modal image dimensions ───────────────────────────
  // Image fills screen width, height derived from aspect ratio
  const modalImgW = SCREEN_WIDTH - 32; // 16px padding each side
  const modalImgH = Math.round(modalImgW / aspectRatio);

  return (
    <View>
      {/* Thumbnail — tapping opens the modal */}
      <TouchableOpacity
        onPress={() => setModalVisible(true)}
        activeOpacity={0.85}
      >
        <Image
          source={{ uri }}
          style={{
            width: thumbW,
            height: thumbH,
            borderRadius: 10,
          }}
          resizeMode="cover"
        />
      </TouchableOpacity>

      {/* Caption below thumbnail */}
      <Text style={{ fontSize: 12, color: isUser ? "#e0eaf3" : "#718096", marginTop: 4 }}>
        📷 Photo
      </Text>

      {/* ── Full-screen modal ──────────────────────────────────────────────── */}
      {/* TouchableWithoutFeedback on the backdrop dismisses on outside tap.   */}
      {/* The inner TouchableWithoutFeedback stops tap events from bubbling    */}
      {/* through the image itself to the backdrop.                            */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)} // handles hardware back button
      >
        <TouchableWithoutFeedback onPress={() => setModalVisible(false)}>
          <View style={photoBubbleStyles.modalBackdrop}>
            {/* Stop tap propagation so tapping the image doesn't close modal */}
            <TouchableWithoutFeedback onPress={() => {}}>
              <View style={photoBubbleStyles.modalImageWrapper}>
                <Image
                  source={{ uri }}
                  style={{ width: modalImgW, height: modalImgH, borderRadius: 12 }}
                  resizeMode="contain"
                />
                {/* Close button — top-right corner of the image wrapper */}
                <TouchableOpacity
                  style={photoBubbleStyles.modalCloseBtn}
                  onPress={() => setModalVisible(false)}
                >
                  <Text style={photoBubbleStyles.modalCloseBtnText}>✕</Text>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
}

// Styles scoped to PhotoBubble — defined outside component to avoid re-creation
const photoBubbleStyles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.88)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalImageWrapper: {
    position: "relative",
    alignItems: "center",
  },
  modalCloseBtn: {
    position: "absolute",
    top: -14,
    right: -14,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.18)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalCloseBtnText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// CameraButton
// A single button that handles both tap (photo) and long-press (video).
// On press-in, a red fill ring animates around the button over LONG_PRESS_DURATION ms.
// If the user holds long enough, onLongPress fires and the animation completes.
// If released early (onPressOut fires before onLongPress), the animation resets.
//
// Animation mechanics:
//   - fillAnim is an Animated.Value from 0 to 1
//   - A borderWidth on the button's outer ring is interpolated from 0 to 3
//   - The ring color transitions from transparent to red (#E53E3E)
//   - This creates the "charging up" ring fill effect
// ─────────────────────────────────────────────────────────────────────────────
function CameraButton({
  onTap,
  onLongPress,
  disabled,
}: {
  onTap: () => void;
  onLongPress: () => void;
  disabled: boolean;
}) {
  const fillAnim = useRef(new Animated.Value(0)).current;
  const longPressTriggered = useRef(false);

  const [showCameraTooltip, setShowCameraTooltip] = useState(false);
  const cameraTooltipOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setShowCameraTooltip(true);
    Animated.sequence([
      Animated.timing(cameraTooltipOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.delay(2500),
      Animated.timing(cameraTooltipOpacity, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start(() => setShowCameraTooltip(false));
  }, []);

  const handlePressIn = () => {
    longPressTriggered.current = false;
    Animated.timing(fillAnim, {
      toValue: 1,
      duration: LONG_PRESS_DURATION,
      useNativeDriver: false,
    }).start();
  };

  const handleLongPress = () => {
    longPressTriggered.current = true;
    onLongPress();
    setTimeout(() => {
      Animated.timing(fillAnim, {
        toValue: 0,
        duration: 200,
        useNativeDriver: false,
      }).start();
    }, 300);
  };

  const handlePressOut = () => {
    if (!longPressTriggered.current) {
      Animated.timing(fillAnim, {
        toValue: 0,
        duration: 150,
        useNativeDriver: false,
      }).start();
      onTap();
    }
  };

  const ringBorderWidth = fillAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 3],
  });
  const ringBorderColor = fillAnim.interpolate({
    inputRange: [0, 0.3, 1],
    outputRange: ["rgba(229,62,62,0)", "rgba(229,62,62,0.5)", "rgba(229,62,62,1)"],
  });

  return (
    <View style={{ position: "relative" }}>
      {showCameraTooltip && (
        <Animated.View style={[cameraButtonStyles.tooltip, { opacity: cameraTooltipOpacity }]}>
          <Text style={cameraButtonStyles.tooltipLine1}>tap for photo</Text>
          <Text style={cameraButtonStyles.tooltipLine2}>hold for video</Text>
          <View style={cameraButtonStyles.tooltipArrow} />
        </Animated.View>
      )}
      <Animated.View
        style={[
          cameraButtonStyles.ring,
          {
            borderWidth: ringBorderWidth,
            borderColor: ringBorderColor,
          },
        ]}
      >
        <TouchableOpacity
          style={[
            cameraButtonStyles.btn,
            disabled && cameraButtonStyles.btnDisabled,
          ]}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          onLongPress={handleLongPress}
          delayLongPress={LONG_PRESS_DURATION}
          disabled={disabled}
          activeOpacity={0.75}
        >
          <Text style={cameraButtonStyles.icon}>📷</Text>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const cameraButtonStyles = StyleSheet.create({
  ring: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: "center",
    alignItems: "center",
  },
  btn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  btnDisabled: {
    backgroundColor: "#CBD5E0",
  },
  icon: {
    fontSize: 20,
  },
  tooltip: {
    position: "absolute",
    bottom: 58,
    right: -8,
    backgroundColor: "#2D3748",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    width: 130,
    zIndex: 100,
    alignItems: "center",
  },
  tooltipLine1: {
    color: "#fff",
    fontSize: 12,
    textAlign: "center",
  },
  tooltipLine2: {
    color: "#A0AEC0",
    fontSize: 11,
    textAlign: "center",
    marginTop: 2,
  },
  tooltipArrow: {
    position: "absolute",
    bottom: -6,
    right: 18,
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 6,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: "#2D3748",
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Chat — main screen component
// ─────────────────────────────────────────────────────────────────────────────
export default function Chat() {
  const router = useRouter();
  const flatListRef = useRef<FlatList>(null);
  const params = useLocalSearchParams();

  // ── Core state ─────────────────────────────────────────────────────────────
  const [persona, setPersona] = useState<any>(null);
  const [personaLoading, setPersonaLoading] = useState(true);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);

  // ── LLM provider config — loaded from Firestore alongside the persona ──────
  // provider: "groq" = Groq cloud API | "gpu" = IIT KGP GPU server (LAN only)
  // gpuServerUrl: the IP address/URL of the GPU server, editable from Persona page
  const [llmConfig, setLlmConfig] = useState<{
    provider: "groq" | "gpu";
    gpuServerUrl: string;
  }>({
    provider: "groq",                        // safe default: cloud API, always works
    gpuServerUrl: "http://10.5.18.78:8000", // pre-filled with known GPU server IP
  });

  // ── Media processing state (photo or video, one at a time) ────────────────
  const [processingMedia, setProcessingMedia] = useState(false);

  // ── Voice auto-play toggle — OFF by default ────────────────────────────────
  // When OFF: TTS audio is generated and attached to the bubble (▶ button visible)
  // but doesn't play automatically. User taps ▶ to hear it.
  const [autoPlayVoice, setAutoPlayVoice] = useState(false);

  // ── Tooltip — fades in briefly on chat open to hint at voice toggle ───────
  const [showVoiceTooltip, setShowVoiceTooltip] = useState(false);
  const tooltipOpacity = useRef(new Animated.Value(0)).current;

  // ── Animated typing dots state ─────────────────────────────────────────────
  const [dotCount, setDotCount] = useState(1);
  const dotIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── ElevenLabs audio playback refs ────────────────────────────────────────
  // currentSoundRef holds the active Sound object so we can stop it
  // when the user sends a new message or taps ▶ on a different bubble
  const currentSoundRef = useRef<Audio.Sound | null>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);

  const resumeSessionId = params.resumeSessionId as string | undefined;
  const resumeMood = params.resumeMood as string | undefined;

  // ── Dot animation ──────────────────────────────────────────────────────────
  // Cycles dotCount 1→2→3→1 every 400ms while typing indicator is visible.
  // Cleared when typing ends to avoid memory leaks.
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

  // ── Mount effect: load persona + cleanup audio on unmount ─────────────────
  useEffect(() => {
    loadPersona();
    return () => {
      // Unload any playing audio when user navigates away from chat
      if (currentSoundRef.current) {
        currentSoundRef.current.stopAsync();
        currentSoundRef.current.unloadAsync();
      }
    };
  }, []);

  // ── Persona loaded effect: show tooltip + start session ───────────────────
  // Runs once after persona is fetched from Firestore.
  // Tooltip animation: fade in (300ms) → hold (2500ms) → fade out (400ms)
  useEffect(() => {
    if (!persona) return;

    // Show voice hint tooltip briefly on every chat open
    setShowVoiceTooltip(true);
    Animated.sequence([
      Animated.timing(tooltipOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.delay(2500),
      Animated.timing(tooltipOpacity, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start(() => setShowVoiceTooltip(false));

    // Resume existing session if navigated here from history
    if (resumeSessionId && resumeMood) {
      setSessionId(resumeSessionId);
      loadExistingMessages(resumeSessionId);
      return;
    }

    // Stress-triggered session: bot opens with a generated message
    if (params.stressOpeningMsg && params.stressLabel) {
      const openingMsg = params.stressOpeningMsg as string;
      const label = params.stressLabel as string;
      startSessionWithMessage(openingMsg, label, persona);
      return;
    }

    // Normal fresh session
    startSession(persona);
  }, [persona]);

  // ── Load persona from Firestore ────────────────────────────────────────────
  const loadPersona = async () => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const p = await getPersona(userId);
      setPersona(p);

      // Pull the LLM provider settings saved from the Persona page.
      // These live in the same Firestore document as the rest of the persona.
      if (p) {
        setLlmConfig({
          provider: p.llmProvider ?? "groq",            // default to Groq if not set
          gpuServerUrl: p.gpuServerUrl ?? "http://10.5.18.78:8000",
        });
      }
    } catch (e) {
      console.log("Persona load error", e);
    } finally {
      setPersonaLoading(false);
    }
  };

  // ── Load messages for a resumed session ───────────────────────────────────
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

  // ── Create a new fresh session in Firestore ────────────────────────────────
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

  // ── Create session triggered by wearable stress detection ─────────────────
  // Bot opens with a pre-generated empathetic message referencing the stress label.
  // TTS is triggered for the opening message as well.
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

      // Speak the opening message if a voice is configured, only if
      // auto-play is on. Otherwise still attach the audioUri so the
      // ▶ button can play it manually.
      const voiceId = p.voiceId;
      if (voiceId) {
        const result = await speakWithElevenLabs(openingMsg, voiceId);
        if (result) {
          const { sound, uri } = result;
          setMessages(prev => prev.map(m =>
            m.id === msgId ? { ...m, audioUri: uri } : m
          ));
          if (autoPlayVoice) {
            currentSoundRef.current = sound;
            setPlayingMessageId(msgId);
            sound.setOnPlaybackStatusUpdate((status) => {
              if (status.isLoaded && status.didJustFinish) {
                sound.unloadAsync();
                FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
                currentSoundRef.current = null;
                setPlayingMessageId(null);
              }
            });
            await sound.playAsync();
          } else {
            sound.unloadAsync().catch(() => {});
          }
        }
      }
    } catch (e) {
      console.log("Stress session error", e);
    }
  };

  // ── Stop currently playing TTS audio ──────────────────────────────────────
  // Called before sending a new message so audio doesn't overlap with typing.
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

  // ── Toggle play/pause for a specific message's audio ──────────────────────
  // If the tapped message is already playing, stop it.
  // Otherwise stop whatever is playing and start this one.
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

  // ── Core send message function ─────────────────────────────────────────────
  // Handles text, photo, and video messages.
  // For visual messages, the Groq vision description is injected into the
  // LLM prompt so the bot reacts to what it "sees" in character.
  const sendMessage = async (
    overrideContent?: string,
    videoContext?: string,
    videoUri?: string,
    photoContext?: string,
    photoUri?: string,
    photoWidth?: number,
    photoHeight?: number,
  ) => {
    const textContent = overrideContent ?? input.trim();
    if (!textContent && !videoUri && !photoUri) return;
    if (sending || typing) return;

    const userId = auth.currentUser?.uid;
    if (!userId || !sessionId || !persona) return;

    // Stop any playing bot audio before sending
    await stopCurrentAudio();

    // Determine display label for Firestore (what gets saved as message content)
    const displayContent = videoUri ? "🎥 Video note" : photoUri ? "📷 Photo" : textContent;

    // Build the user message object — includes media URIs and context for rendering
    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: textContent,
      type: videoUri ? "video" : photoUri ? "photo" : "text",
      videoUri,
      videoContext,
      photoUri,
      photoContext,
      photoWidth,
      photoHeight,
    };

    setMessages(prev => [...prev, userMessage]);
    if (!videoUri && !photoUri) setInput("");

    // Show typing indicator immediately — before the API call returns
    setSending(true);
    setTyping(true);

    await saveMessage(userId, sessionId, {
      role: "user",
      content: displayContent,
    });

    try {
      // Build conversation history for the LLM (text content only — no URIs)
      const history = messages.map(m => ({ role: m.role, content: m.content }));

      // ── Build the LLM user message ─────────────────────────────────────────
      // For visual messages, we inject the Groq vision description and instruct
      // the bot to react in character (not generically).
      // The persona name is referenced so the LLM stays anchored to the character.
      let llmUserContent = textContent;

      if (videoContext) {
        llmUserContent = `[The user sent you a video note. Here is what it shows: ${videoContext}]

React as ${persona.personaName || "yourself"} would. Stay completely in character. If the user appears in the video, acknowledge how they look and seem — the way this specific person with your personality would. If it's a place or environment, react the way you naturally would to someone showing you where they are.`;
      } else if (photoContext) {
        llmUserContent = `[The user sent you a photo. Here is what it shows: ${photoContext}]

React as ${persona.personaName || "yourself"} would. Stay completely in character. If the user appears in the photo, respond to how they look or seem — naturally, the way you would. If it's a place, object, or something else, react the way your character genuinely would.`;
      }

      // ── LLM Request — switches between Groq (cloud) and GPU (LAN) ──────────
      // llmConfig is loaded from Firestore when the persona is fetched.
      // To change provider: go to Persona page → section E → toggle + save.
      let botReply = "";

      if (llmConfig.provider === "groq") {
        // ── Groq cloud API ──────────────────────────────────────────────────
        // Works on any network. Uses the full system prompt + conversation history.
        // Model: openai/gpt-oss-120b (was llama-3.3-70b-versatile, deprecated, shutdown 08/16/26)
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${GROQ_API_KEY}`,
          },
          body: JSON.stringify({
            model: "openai/gpt-oss-120b",
            temperature: persona.temperature ?? 0.8,
            messages: [
              {
                role: "system",
                // buildSystemPrompt encodes persona identity, style, and mood rules
                content: buildSystemPrompt(persona, "Not specified"),
              },
              ...history,                               // full conversation so far
              { role: "user", content: llmUserContent }, // current message
            ],
            max_tokens: 300,
          }),
        });
        const data = await response.json();
        botReply = data.choices?.[0]?.message?.content || "hmm give me a sec...";

      } else {
        // ── GPU server (OpenLLaMA + LoRA, ExTES fine-tune) ──────────────────
        // Only works on campus WiFi (LAN IP). Server must be started manually via:
        //   conda activate extes && python api_server1.py
        // The URL comes from the Persona page — user can edit it if the IP changes.
        // Note: this is stateless — conversation history is NOT sent (api_server1.py
        // does not support it). The system prompt is also not injected yet (deferred).
        const response = await fetch(`${llmConfig.gpuServerUrl}/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: llmUserContent }),
        });
        const data = await response.json();
        botReply = data.response || "hmm give me a sec...";
      }

      setSending(false);

      // ── Human typing delay ─────────────────────────────────────────────────
      // Dots continue showing while we wait, then the bot message appears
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

        // ── ElevenLabs TTS ─────────────────────────────────────────────────
        // Always generate audio and attach URI to the bubble (▶ button shows).
        // Only auto-play if the toggle is ON.
        const voiceId = persona.voiceId;
        console.log("TTS voiceId:", voiceId, "| autoPlay:", autoPlayVoice);
        if (voiceId) {
          const result = await speakWithElevenLabs(botReply, voiceId);
          if (result) {
            const { sound, uri } = result;
            // Attach audioUri to the bubble regardless of auto-play setting
            setMessages(prev => prev.map(m =>
              m.id === botMessage.id ? { ...m, audioUri: uri } : m
            ));
            if (autoPlayVoice) {
              // Wire up sound for auto-playback with cleanup on finish
              currentSoundRef.current = sound;
              setPlayingMessageId(botMessage.id);
              sound.setOnPlaybackStatusUpdate((status) => {
                if (status.isLoaded && status.didJustFinish) {
                  sound.unloadAsync();
                  FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
                  currentSoundRef.current = null;
                  setPlayingMessageId(null);
                }
              });
              await sound.playAsync();
            } else {
              // Not auto-playing — unload Sound object but keep the URI
              // so the user can tap ▶ later via toggleMessageAudio
              sound.unloadAsync().catch(() => {});
            }
          }
        }
      }, delay);

    } catch (e) {
      setSending(false);
      setTyping(false);
      Alert.alert("Error", "Could not get response. Check your connection.");
    }
  };

  // ── Handle photo capture (tap on camera button) ────────────────────────────
  // Opens camera in photo mode, reads dimensions from the asset,
  // runs Groq vision analysis, then sends the message.
  const handleTakePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Please allow camera access in Settings.");
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: "images" as any,
        allowsEditing: false, // don't force crop — user's natural framing is useful
        quality: 0.8,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const photoUri = asset.uri;
      const photoWidth = asset.width;
      const photoHeight = asset.height;

      setProcessingMedia(true);
      const photoContext = await analyzePhotoWithGroq(photoUri);
      setProcessingMedia(false);

      await sendMessage("", undefined, undefined, photoContext, photoUri, photoWidth, photoHeight);

    } catch (e) {
      setProcessingMedia(false);
      console.log("Photo capture error:", e);
      Alert.alert("Error", "Could not take photo.");
    }
  };

  // ── Handle video note recording (long press on camera button) ─────────────
  // Opens camera in video mode (same flow as before, just triggered by long press).
  const handleRecordVideo = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Please allow camera access in Settings.");
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: "videos" as any,
        videoMaxDuration: 15,
        allowsEditing: true,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const videoUri = asset.uri;
      // duration from ImagePicker is in ms; fallback to 10s if not provided
      const durationMs = asset.duration ?? 10000;

      setProcessingMedia(true);
      const videoContext = await analyzeVideoWithGroq(videoUri, durationMs);
      setProcessingMedia(false);

      await sendMessage("", videoContext, videoUri);

    } catch (e) {
      setProcessingMedia(false);
      console.log("Video note error:", e);
      Alert.alert("Error", "Could not record video note.");
    }
  };

  // ── Bot avatar renderer — shared by message bubbles and typing indicator ───
  // Renders either a Firebase Storage photo or an emoji in a circle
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

  // ── Message bubble renderer ────────────────────────────────────────────────
  // Routes to VideoNoteBubble, PhotoBubble, or plain Text based on message type.
  // Bot messages also get the audio bar (▶ / ⏸) if TTS was generated.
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

          {/* Route to correct content renderer based on message type */}
          {item.type === "video" && item.videoUri ? (
            <VideoNoteBubble uri={item.videoUri} isUser={isUser} />
          ) : item.type === "photo" && item.photoUri ? (
            <PhotoBubble
              uri={item.photoUri}
              width={item.photoWidth}
              height={item.photoHeight}
              isUser={isUser}
            />
          ) : (
            <Text style={[styles.bubbleText, isUser ? styles.bubbleTextUser : styles.bubbleTextBot]}>
              {item.content}
            </Text>
          )}

          {/* TTS audio bar — only on bot messages with generated audio */}
          {hasAudio && (
            <TouchableOpacity
              style={styles.audioBar}
              onPress={() => toggleMessageAudio(item)}
              activeOpacity={0.75}
            >
              <Text style={styles.audioPlayBtn}>{isPlaying ? "⏸" : "▶"}</Text>
              {/* Decorative waveform using sin/cos to vary bar heights */}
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

  // ── Header avatar renderer ─────────────────────────────────────────────────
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

  // ── Loading state: persona fetch in progress ───────────────────────────────
  if (personaLoading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F0F4F8" }}>
        <ActivityIndicator color="#7C9EBF" size="large" />
      </View>
    );
  }

  // ── No persona state: prompt user to set one up ────────────────────────────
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

  // ── Main chat UI ───────────────────────────────────────────────────────────
  return (
    <ScreenWrapper statusBarStyle="dark-content" statusBarBg="#fff" bg="#F0F4F8">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <HamburgerMenu />
          {renderHeaderAvatar()}
          <View>
            <Text style={styles.headerName}>{persona.personaName || "My Companion"}</Text>
            {persona.voiceName ? (
              <Text style={styles.headerVoiceName}>🎙 {persona.voiceName}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.headerRight}>
          {/* Voice auto-play toggle with fade-in tooltip */}
          <View>
            <TouchableOpacity
              style={styles.voiceToggleBtn}
              onPress={() => setAutoPlayVoice(v => !v)}
              activeOpacity={0.75}
            >
              <Text style={styles.voiceToggleIcon}>{autoPlayVoice ? "🔊" : "🔇"}</Text>
            </TouchableOpacity>
            {showVoiceTooltip && (
              <Animated.View style={[styles.voiceTooltip, { opacity: tooltipOpacity }]}>
                <Text style={styles.voiceTooltipText}>
                  {autoPlayVoice ? "Voice: auto-play on" : "Voice: tap ▶ to play"}
                </Text>
                <View style={styles.voiceTooltipArrow} />
              </Animated.View>
            )}
          </View>
          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => router.push("/persona")}
          >
            <Text style={styles.editBtnText}>Edit</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Message list ───────────────────────────────────────────────────── */}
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

        {/* Typing indicator — shows while waiting for LLM response */}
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

        {/* Media processing indicator — shows while Groq vision is running */}
        {processingMedia && (
          <View style={styles.processingRow}>
            <ActivityIndicator size="small" color="#7C9EBF" />
            <Text style={styles.processingText}>Processing media...</Text>
          </View>
        )}
      </View>

      {/* ── Input row ──────────────────────────────────────────────────────── */}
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

        {/* Camera button: tap = photo, long press = video */}
        <CameraButton
          onTap={handleTakePhoto}
          onLongPress={handleRecordVideo}
          disabled={sending || typing || processingMedia}
        />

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
  processingRow: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 16, paddingBottom: 8,
  },
  processingText: { fontSize: 13, color: "#718096" },
  inputRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E2E8F0", gap: 8,
  },
  inputBox: {
    flex: 1, backgroundColor: "#F0F4F8", borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 10,
    fontSize: 15, color: "#2D3748", maxHeight: 100,
  },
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
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  voiceToggleBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "#F0F4F8", justifyContent: "center", alignItems: "center",
  },
  voiceToggleIcon: { fontSize: 18 },
  voiceTooltip: {
    position: "absolute",
    bottom: -46, right: -8,
    backgroundColor: "#2D3748",
    borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 6,
    width: 160, zIndex: 100, alignItems: "center",
  },
  voiceTooltipText: { color: "#fff", fontSize: 11, textAlign: "center" },
  voiceTooltipArrow: {
    position: "absolute", top: -6, right: 18,
    width: 0, height: 0,
    borderLeftWidth: 6, borderRightWidth: 6, borderBottomWidth: 6,
    borderLeftColor: "transparent", borderRightColor: "transparent",
    borderBottomColor: "#2D3748",
  },
  audioWaveform: { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, height: 24 },
  audioWaveBar: { width: 2.5, borderRadius: 2, backgroundColor: "#B0C9DC" },
  audioWaveBarActive: { backgroundColor: "#7C9EBF" },
  audioDuration: { fontSize: 11, color: "#A0AEC0", width: 16 },
});