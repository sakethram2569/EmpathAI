/**
 * persona.tsx
 *
 * Changes:
 *  - REPLACED: expo-speech voice presets → ElevenLabs dynamic voice dropdown + preview
 *  - Fetches all voices from ElevenLabs /v1/voices API on mount
 *  - Dropdown selection + "Preview" plays a short audio sample via ElevenLabs TTS
 *  - Saves voiceId (ElevenLabs voice_id string) to Firestore instead of old preset id
 *  - FIXED: MediaTypeOptions.Images → MediaType.images (deprecation fix)
 */

import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  StyleSheet, Alert, ActivityIndicator, Image, Modal, FlatList, DeviceEventEmitter,
} from "react-native";
import Slider from "@react-native-community/slider";
import { Audio } from "expo-av";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { auth, storage } from "../firebaseConfig";
import { savePersona, getPersona } from "../utils/firestoreHelpers";
import HamburgerMenu from "../components/HamburgerMenu";
import ScreenWrapper from "../components/ScreenWrapper";

const GROQ_API_KEY = process.env.EXPO_PUBLIC_GROQ_API_KEY;
const ELEVENLABS_API_KEY = process.env.EXPO_PUBLIC_ELEVENLABS_API_KEY;

const CONVERSATION_GOALS = [
  "Casual chat", "Emotional support", "Vent and be heard",
  "Intellectual discussion", "Practical advice", "Companionship",
];
const PERSONALITY_TRAITS = [
  "Warm", "Honest", "Humorous", "Calm", "Direct",
  "Intellectual", "Nurturing", "Playful", "Empathetic", "Serious",
];
const COMMUNICATION_STYLES = ["Casual", "Formal", "Gentle", "Blunt", "Poetic"];
const RELATIONSHIP_DYNAMICS = ["Friend", "Mentor", "Companion", "Therapist", "Philosopher", "Custom"];

const PREVIEW_TEXT = "Hey, I'm here for you. Just talk to me, okay?";

// ── ElevenLabs voice type ────────────────────────────────────────────────────
type ELVoice = {
  voice_id: string;
  name: string;
  labels?: { gender?: string; accent?: string; age?: string; description?: string };
  preview_url?: string;
};

export default function Persona() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showSavedBanner, setShowSavedBanner] = useState(false);
  const [polishing, setPolishing] = useState(false);

  // About You
  const [personaName, setPersonaName] = useState("");
  const [userNickname, setUserNickname] = useState("");
  const [conversationGoals, setConversationGoals] = useState<string[]>([]);
  const [aboutYou, setAboutYou] = useState("");
  const [additionalInfo, setAdditionalInfo] = useState("");

  // Chatbot Persona
  const [botDescription, setBotDescription] = useState("");
  const [botTraits, setBotTraits] = useState<string[]>([]);
  const [commStyle, setCommStyle] = useState("Casual");
  const [relationship, setRelationship] = useState("Friend");
  const [botDoNot, setBotDoNot] = useState("");
  const [botOther, setBotOther] = useState("");
  const [botAvatar, setBotAvatar] = useState<string | null>(null);
  const [botAvatarEmoji, setBotAvatarEmoji] = useState("🤖");
  const [useEmojiForBot, setUseEmojiForBot] = useState(true);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // ElevenLabs voices
  const [voices, setVoices] = useState<ELVoice[]>([]);
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [voiceDropdownOpen, setVoiceDropdownOpen] = useState(false);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>("");
  const [selectedVoiceName, setSelectedVoiceName] = useState<string>("Select a voice");
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);

  // Temperature
  const [temperature, setTemperature] = useState(0.8);

  // AI Polish
  const [polishedDescription, setPolishedDescription] = useState("");
  const [showPolishPreview, setShowPolishPreview] = useState(false);
  const [usePolished, setUsePolished] = useState(true);

  // ── LLM Provider settings ─────────────────────────────────────────────────
  // "groq" = use Groq cloud API (works anywhere, no LAN needed)
  // "gpu"  = use the OpenLLaMA model running on the IIT KGP GPU server (campus LAN only)
  const [llmProvider, setLlmProvider] = useState<"groq" | "gpu">("groq");

  // The GPU server address — must match what's in api_server1.py on the server.
  // Pre-filled with the current known IP; user can edit it if the IP changes.
  const [gpuServerUrl, setGpuServerUrl] = useState("http://10.5.18.78:8000");
  const [testingConnection, setTestingConnection] = useState(false);
  const [stressBackendUrl, setStressBackendUrl] = useState("http://192.168.0.107:8000");
  const [testingBackend, setTestingBackend] = useState(false);

  useEffect(() => {
    loadExistingPersona();
    fetchVoices();
    return () => {
      // Cleanup audio on unmount
      if (soundRef.current) {
        soundRef.current.unloadAsync();
      }
    };
  }, []);

  // ── Fetch voices from ElevenLabs ─────────────────────────────────────────
  const fetchVoices = async () => {
    setVoicesLoading(true);
    try {
      const res = await fetch("https://api.elevenlabs.io/v1/voices", {
        headers: { "xi-api-key": ELEVENLABS_API_KEY },
      });
      const data = await res.json();
      console.log("EL voices response status:", res.status);
      console.log("EL response:", JSON.stringify(data).slice(0, 300));
      if (!res.ok) {
        console.log("ElevenLabs API error:", data?.detail?.message || data?.detail || res.status);
        Alert.alert("Voice load failed", `ElevenLabs error ${res.status}: ${data?.detail?.message || "Check API key"}`);
        return;
      }
      if (data.voices && data.voices.length > 0) {
        const sorted = [...data.voices].sort((a: ELVoice, b: ELVoice) =>
          a.name.localeCompare(b.name)
        );
        setVoices(sorted);
      } else {
        console.log("No voices returned. Full response:", JSON.stringify(data));
      }
    } catch (e) {
      console.log("ElevenLabs voices fetch error:", e);
      Alert.alert("Voice load failed", "Could not reach ElevenLabs. Check internet connection.");
    } finally {
      setVoicesLoading(false);
    }
  };

  // ── Preview a voice via ElevenLabs TTS ───────────────────────────────────
  const previewVoice = async (voice: ELVoice) => {
    // Stop any currently playing preview
    if (soundRef.current) {
      await soundRef.current.stopAsync();
      await soundRef.current.unloadAsync();
      soundRef.current = null;
    }

    // Toggle off if tapping same voice
    if (previewingVoiceId === voice.voice_id) {
      setPreviewingVoiceId(null);
      return;
    }

    setPreviewingVoiceId(voice.voice_id);

    try {
      // If ElevenLabs provides a preview_url, use it (free, no char cost)
      if (voice.preview_url) {
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        const { sound } = await Audio.Sound.createAsync(
          { uri: voice.preview_url },
          { shouldPlay: true }
        );
        soundRef.current = sound;
        sound.setOnPlaybackStatusUpdate((status) => {
          if (status.isLoaded && status.didJustFinish) {
            setPreviewingVoiceId(null);
            sound.unloadAsync();
            soundRef.current = null;
          }
        });
        return;
      }

      // Fallback: generate TTS for preview text (uses chars from quota)
      const res = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voice.voice_id}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "xi-api-key": ELEVENLABS_API_KEY,
          },
          body: JSON.stringify({
            text: PREVIEW_TEXT,
            model_id: "eleven_monolingual_v1",
            voice_settings: { stability: 0.5, similarity_boost: 0.75 },
          }),
        }
      );

      if (!res.ok) {
        Alert.alert("Preview failed", "Could not load voice preview.");
        setPreviewingVoiceId(null);
        return;
      }

      // Convert response to base64 URI for expo-av
      const blob = await res.blob();
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = (reader.result as string).split(",")[1];
        const uri = `data:audio/mpeg;base64,${base64}`;
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        const { sound } = await Audio.Sound.createAsync(
          { uri },
          { shouldPlay: true }
        );
        soundRef.current = sound;
        sound.setOnPlaybackStatusUpdate((status) => {
          if (status.isLoaded && status.didJustFinish) {
            setPreviewingVoiceId(null);
            sound.unloadAsync();
            soundRef.current = null;
          }
        });
      };
      reader.readAsDataURL(blob);

    } catch (e) {
      console.log("Voice preview error:", e);
      setPreviewingVoiceId(null);
      Alert.alert("Preview failed", "Could not play voice preview.");
    }
  };

  const loadExistingPersona = async () => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const persona = await getPersona(userId);
      if (persona) {
        setPersonaName(persona.personaName || "");
        setUserNickname(persona.userNickname || "");
        setConversationGoals(persona.conversationGoals || []);
        setAboutYou(persona.aboutYou || "");
        setAdditionalInfo(persona.additionalInfo || "");
        setBotDescription(persona.botDescription || "");
        setBotTraits(persona.botTraits || []);
        setCommStyle(persona.commStyle || "Casual");
        setRelationship(persona.relationship || "Friend");
        setBotDoNot(persona.botDoNot || "");
        setBotOther(persona.botOther || "");
        setBotAvatar(persona.botAvatar || null);
        setBotAvatarEmoji(persona.botAvatarEmoji || "🤖");
        setUseEmojiForBot(persona.useEmojiForBot ?? true);
        // Load saved ElevenLabs voice
        if (persona.voiceId) {
          setSelectedVoiceId(persona.voiceId);
          setSelectedVoiceName(persona.voiceName || "Selected voice");
        }
        setTemperature(persona.temperature ?? 0.8);
        setPolishedDescription(persona.polishedDescription || "");
        setUsePolished(persona.usePolished ?? true);
        // Load LLM provider settings saved from the last session
        setLlmProvider(persona.llmProvider ?? "groq");
        setGpuServerUrl(persona.gpuServerUrl ?? "http://10.5.18.78:8000");
        setStressBackendUrl(persona.stressBackendUrl ?? "http://192.168.0.107:8000");
      }
    } catch (e) {
      console.log("Load error", e);
    } finally {
      setLoading(false);
    }
  };

  const toggleGoal = (goal: string) =>
    setConversationGoals(prev => prev.includes(goal) ? prev.filter(g => g !== goal) : [...prev, goal]);

  const toggleTrait = (trait: string) =>
    setBotTraits(prev => prev.includes(trait) ? prev.filter(t => t !== trait) : [...prev, trait]);

  // ── Bot avatar upload ────────────────────────────────────────────────────
  const pickBotAvatar = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Please allow photo library access in Settings.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaType.images,
      allowsEditing: true, aspect: [1, 1], quality: 0.7,
    });
    if (result.canceled) return;
    setUploadingAvatar(true);
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      const localUri = result.assets[0].uri;
      const response = await fetch(localUri);
      const blob = await response.blob();
      const storageRef = ref(storage, `users/${uid}/botAvatar.jpg`);
      await uploadBytes(storageRef, blob);
      const url = await getDownloadURL(storageRef);
      setBotAvatar(url);
      setUseEmojiForBot(false);
    } catch (e) {
      Alert.alert("Upload failed", "Could not upload avatar. Check Firebase Storage rules.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  // ── AI Polish ────────────────────────────────────────────────────────────
  const polishDescription = async () => {
    if (!botDescription.trim()) {
      Alert.alert("Missing", "Please describe your chatbot persona first.");
      return;
    }
    setPolishing(true);
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          // was llama-3.3-70b-versatile, deprecated by Groq, shutdown 08/16/26
          model: "openai/gpt-oss-120b",
          messages: [
            {
              role: "system",
              content: "You are an expert at writing clear, effective system prompts for AI chatbots. Rewrite the user's chatbot persona description into a well-structured, detailed system prompt. Keep the personality and intent intact. Return only the polished prompt, no explanation.",
            },
            {
              role: "user",
              content: `Please polish this chatbot persona description:\n\n${botDescription}\n\nAdditional traits: ${botTraits.join(", ")}\nCommunication style: ${commStyle}\nRelationship dynamic: ${relationship}\nDo NOT: ${botDoNot}`,
            },
          ],
          max_tokens: 500,
        }),
      });
      const data = await response.json();
      setPolishedDescription(data.choices?.[0]?.message?.content || "");
      setShowPolishPreview(true);
    } catch (e) {
      Alert.alert("Error", "Could not polish description. Check your API key.");
    } finally {
      setPolishing(false);
    }
  };

  // ── Test GPU server connection ──────────────────────────────────────────
  // Hits /health directly from the phone so you can verify reachability
  // without needing a laptop + curl. Times out at 6s instead of hanging.
  const testGpuConnection = async () => {
    if (!gpuServerUrl.trim()) {
      Alert.alert("Missing URL", "Enter a GPU server URL first.");
      return;
    }
    setTestingConnection(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const started = Date.now();
    try {
      const res = await fetch(`${gpuServerUrl}/health`, { signal: controller.signal });
      const elapsed = Date.now() - started;
      if (!res.ok) {
        Alert.alert("Server error", `Reached it but got HTTP ${res.status}.`);
        return;
      }
      const data = await res.json();
      Alert.alert(
        "Connected ✅",
        `${data.model || "Model"} is up (${data.status}), mode: ${data.mode || "unknown"}.\nResponded in ${elapsed}ms.`
      );
    } catch (e: any) {
      if (e.name === "AbortError") {
        Alert.alert(
          "Timed out",
          "No response in 6s. The node is likely unreachable from this WiFi, or api_server1.py isn't running there."
        );
      } else {
        Alert.alert("Not reachable", "Could not connect. Check the IP/port and that you're on campus WiFi.");
      }
    } finally {
      clearTimeout(timeout);
      setTestingConnection(false);
    }
  };

  // ── Test stress-detection backend connection ────────────────────────────
  // Hits /status on the backend (backend/main.py) that receives Jetson
  // updates and pushes stress_trigger over Socket.IO to this phone.
  const testStressBackend = async () => {
    if (!stressBackendUrl.trim()) {
      Alert.alert("Missing URL", "Enter a Stress Backend URL first.");
      return;
    }
    setTestingBackend(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const started = Date.now();
    try {
      const res = await fetch(`${stressBackendUrl}/status`, { signal: controller.signal });
      const elapsed = Date.now() - started;
      if (!res.ok) {
        Alert.alert("Server error", `Reached it but got HTTP ${res.status}.`);
        return;
      }
      const data = await res.json();
      Alert.alert(
        "Connected ✅",
        `Backend reachable. Last known stress: ${data.stress_label || "none yet"}.\nResponded in ${elapsed}ms.`
      );
    } catch (e: any) {
      if (e.name === "AbortError") {
        Alert.alert(
          "Timed out",
          "No response in 6s. Make sure backend/main.py (uvicorn) is running and you're on the same WiFi."
        );
      } else {
        Alert.alert("Not reachable", "Could not connect. Check the IP/port and that you're on campus WiFi.");
      }
    } finally {
      clearTimeout(timeout);
      setTestingBackend(false);
    }
  };

  // ── Save ─────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!personaName.trim()) {
      Alert.alert("Missing", "Please give your persona a name.");
      return;
    }
    setSaving(true);
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;

      // Always persist current field values first. This guarantees settings
      // like GPU Server URL / LLM provider save on every tap, including the
      // very first tap, which used to only kick off the AI polish preview
      // below and return without saving anything.
      await savePersona(userId, {
        personaName, userNickname, conversationGoals,
        aboutYou, additionalInfo,
        botDescription, botTraits, commStyle, relationship,
        botDoNot, botOther, botAvatar, botAvatarEmoji, useEmojiForBot,
        voiceId: selectedVoiceId,
        voiceName: selectedVoiceName,
        temperature,
        polishedDescription, usePolished,
        // LLM provider choice and GPU URL so chat.tsx can read them
        llmProvider,
        gpuServerUrl,
        // Stress backend URL so _layout.tsx can read it for the socket connection
        stressBackendUrl,
      });

      // Let the root layout know the stress backend URL may have changed,
      // so it can drop the old socket connection and open a new one right
      // now — no more needing to close/reopen the app or log out and back
      // in for a URL change to actually take effect.
      DeviceEventEmitter.emit("stressBackendUrlChanged", stressBackendUrl);

      // Inline confirmation so it's obvious the save actually went through,
      // even if the user dismisses/ignores the alert below or taps "Stay Here".
      setShowSavedBanner(true);
      setTimeout(() => setShowSavedBanner(false), 4000);

      if (!showPolishPreview && botDescription.trim()) {
        await polishDescription();
        setSaving(false);
        return; // wait for the user to review the polished text, then tap again
      }

      Alert.alert("Saved!", "Your companion is ready.", [
        { text: "Start Chatting", onPress: () => router.replace("/chat") },
        { text: "Stay Here" },
      ]);
    } catch (e) {
      Alert.alert("Error", "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator color="#7C9EBF" size="large" />
      </View>
    );
  }

  const tempLabel = temperature < 0.5
    ? "Very Predictable"
    : temperature < 0.9
    ? "Balanced"
    : temperature < 1.2
    ? "Creative"
    : "Very Creative";

  // ── Voice label helper ───────────────────────────────────────────────────
  const getVoiceSubtitle = (v: ELVoice) => {
    const parts = [];
    if (v.labels?.gender) parts.push(v.labels.gender);
    if (v.labels?.accent) parts.push(v.labels.accent);
    if (v.labels?.age) parts.push(v.labels.age);
    return parts.join(" · ") || v.labels?.description || "";
  };

  return (
    <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8">
      <View style={styles.header}>
        <HamburgerMenu />
        <Text style={styles.headerTitle}>My Companion</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Persona Name */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Persona Name</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. My calm philosopher, Study buddy"
            placeholderTextColor="#90A4AE"
            value={personaName}
            onChangeText={setPersonaName}
          />
        </View>

        {/* A — About You */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeaderText}>A — About You</Text>
        </View>
        <View style={styles.section}>
          <Text style={styles.label}>How should the chatbot address you?</Text>
          <TextInput
            style={styles.input}
            placeholder="Your name or nickname"
            placeholderTextColor="#90A4AE"
            value={userNickname}
            onChangeText={setUserNickname}
          />

          <Text style={styles.label}>What do you want from this conversation?</Text>
          <View style={styles.tagContainer}>
            {CONVERSATION_GOALS.map(goal => (
              <TouchableOpacity
                key={goal}
                style={[styles.tag, conversationGoals.includes(goal) && styles.tagSelected]}
                onPress={() => toggleGoal(goal)}
              >
                <Text style={[styles.tagText, conversationGoals.includes(goal) && styles.tagTextSelected]}>
                  {goal}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Tell the chatbot about yourself</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Your life situation, what you're going through, anything you want it to know..."
            placeholderTextColor="#90A4AE"
            value={aboutYou}
            onChangeText={setAboutYou}
            multiline numberOfLines={4}
          />

          <Text style={styles.label}>Additional information (optional)</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Anything else you'd like to share..."
            placeholderTextColor="#90A4AE"
            value={additionalInfo}
            onChangeText={setAdditionalInfo}
            multiline numberOfLines={3}
          />
        </View>

        {/* B — Chatbot Persona */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeaderText}>B — Your Chatbot Persona</Text>
        </View>
        <View style={styles.section}>
          <Text style={styles.label}>What kind of chatbot do you want to talk to?</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Describe the character, personality, background..."
            placeholderTextColor="#90A4AE"
            value={botDescription}
            onChangeText={e => { setBotDescription(e); setShowPolishPreview(false); }}
            multiline numberOfLines={4}
          />

          <Text style={styles.label}>Personality traits</Text>
          <View style={styles.tagContainer}>
            {PERSONALITY_TRAITS.map(trait => (
              <TouchableOpacity
                key={trait}
                style={[styles.tag, botTraits.includes(trait) && styles.tagSelected]}
                onPress={() => toggleTrait(trait)}
              >
                <Text style={[styles.tagText, botTraits.includes(trait) && styles.tagTextSelected]}>
                  {trait}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Communication style</Text>
          <View style={styles.tagContainer}>
            {COMMUNICATION_STYLES.map(s => (
              <TouchableOpacity
                key={s}
                style={[styles.tag, commStyle === s && styles.tagSelected]}
                onPress={() => setCommStyle(s)}
              >
                <Text style={[styles.tagText, commStyle === s && styles.tagTextSelected]}>{s}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Relationship dynamic</Text>
          <View style={styles.tagContainer}>
            {RELATIONSHIP_DYNAMICS.map(rel => (
              <TouchableOpacity
                key={rel}
                style={[styles.tag, relationship === rel && styles.tagSelected]}
                onPress={() => setRelationship(rel)}
              >
                <Text style={[styles.tagText, relationship === rel && styles.tagTextSelected]}>{rel}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>What should the chatbot NOT do?</Text>
          <TextInput
            style={styles.textArea}
            placeholder="e.g. Don't give advice, just listen. Don't be overly positive."
            placeholderTextColor="#90A4AE"
            value={botDoNot}
            onChangeText={setBotDoNot}
            multiline numberOfLines={3}
          />

          <Text style={styles.label}>Any other description</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Any additional characteristics..."
            placeholderTextColor="#90A4AE"
            value={botOther}
            onChangeText={setBotOther}
            multiline numberOfLines={3}
          />

          {/* Bot Avatar */}
          <Text style={styles.label}>Chatbot avatar</Text>
          <View style={styles.avatarRow}>
            <TouchableOpacity
              style={[styles.avatarOption, useEmojiForBot && styles.avatarOptionSelected]}
              onPress={() => setUseEmojiForBot(true)}
            >
              <Text style={styles.avatarOptionText}>Use Emoji</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.avatarOption, !useEmojiForBot && styles.avatarOptionSelected]}
              onPress={() => setUseEmojiForBot(false)}
            >
              <Text style={styles.avatarOptionText}>Use Photo</Text>
            </TouchableOpacity>
          </View>

          {useEmojiForBot ? (
            <View>
              <Text style={styles.sublabel}>Pick an emoji for your companion:</Text>
              <View style={styles.emojiRow}>
                {["🤖","😊","🦋","🌙","⭐","🌸","🦁","🐶","🧙","👾"].map(emoji => (
                  <TouchableOpacity
                    key={emoji}
                    style={[styles.emojiBtn, botAvatarEmoji === emoji && styles.emojiBtnSelected]}
                    onPress={() => setBotAvatarEmoji(emoji)}
                  >
                    <Text style={styles.emojiText}>{emoji}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : (
            <View style={styles.photoRow}>
              {uploadingAvatar ? (
                <ActivityIndicator color="#7C9EBF" />
              ) : botAvatar ? (
                <>
                  <Image source={{ uri: botAvatar }} style={styles.photoPreview} />
                  <TouchableOpacity style={styles.photoBtn} onPress={pickBotAvatar}>
                    <Text style={styles.photoBtnText}>🔄 Change</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.photoBtn}
                    onPress={() => { setBotAvatar(null); setUseEmojiForBot(true); }}
                  >
                    <Text style={styles.photoBtnText}>🗑 Remove</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <TouchableOpacity style={styles.photoBtn} onPress={pickBotAvatar}>
                  <Text style={styles.photoBtnText}>🖼 Upload Avatar</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* C — Voice (ElevenLabs) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeaderText}>C — Chatbot Voice</Text>
        </View>
        <View style={styles.section}>
          <Text style={styles.sublabel}>
            Choose a voice for your companion. Select from the dropdown, then tap Preview to hear it.
          </Text>

          {/* Dropdown trigger */}
          <TouchableOpacity
            style={styles.dropdownTrigger}
            onPress={() => setVoiceDropdownOpen(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.dropdownTriggerText}>
              {selectedVoiceName}
            </Text>
            <Text style={styles.dropdownArrow}>▾</Text>
          </TouchableOpacity>

          {/* Preview button — only shown after a voice is selected */}
          {selectedVoiceId ? (
            <TouchableOpacity
              style={[
                styles.previewSelectedBtn,
                previewingVoiceId === selectedVoiceId && styles.previewSelectedBtnActive,
              ]}
              onPress={() => {
                const v = voices.find(v => v.voice_id === selectedVoiceId);
                if (v) previewVoice(v);
              }}
              disabled={voicesLoading}
            >
              <Text style={styles.previewSelectedBtnText}>
                {previewingVoiceId === selectedVoiceId ? "⏹ Stop Preview" : "▶ Preview Voice"}
              </Text>
            </TouchableOpacity>
          ) : null}

          {voicesLoading && (
            <View style={styles.voicesLoadingRow}>
              <ActivityIndicator size="small" color="#7C9EBF" />
              <Text style={styles.voicesLoadingText}>Loading voices...</Text>
            </View>
          )}
        </View>

        {/* D — Response Creativity */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeaderText}>D — Response Creativity</Text>
        </View>
        <View style={styles.section}>
          <Text style={styles.sublabel}>
            Controls how creative or predictable the chatbot's replies are.
          </Text>
          <View style={styles.sliderRow}>
            <Text style={styles.sliderEdge}>Predictable</Text>
            <Slider
              style={styles.slider}
              minimumValue={0.1}
              maximumValue={1.5}
              step={0.1}
              value={temperature}
              onValueChange={setTemperature}
              minimumTrackTintColor="#7C9EBF"
              maximumTrackTintColor="#CBD5E0"
              thumbTintColor="#7C9EBF"
            />
            <Text style={styles.sliderEdge}>Creative</Text>
          </View>
          <View style={styles.sliderLabelRow}>
            <Text style={styles.sliderValue}>{temperature.toFixed(1)}</Text>
            <Text style={styles.sliderLabelText}>{tempLabel}</Text>
          </View>
        </View>

        {/* E — LLM Provider */}
        {/* This section lets the user switch between two chat backends:          */}
        {/* Groq (cloud, works anywhere) or the GPU model (campus LAN only).     */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeaderText}>E — LLM Provider</Text>
        </View>
        <View style={styles.section}>
          <Text style={styles.sublabel}>
            Choose which AI model powers your companion's replies.
          </Text>

          {/* Toggle buttons: Groq or GPU Model */}
          <View style={styles.avatarRow}>
            {/* Groq option — cloud API, no LAN needed */}
            <TouchableOpacity
              style={[styles.avatarOption, llmProvider === "groq" && styles.avatarOptionSelected]}
              onPress={() => setLlmProvider("groq")}
            >
              <Text style={styles.avatarOptionText}>☁️ Groq</Text>
            </TouchableOpacity>

            {/* GPU option — fine-tuned model on IIT KGP server */}
            <TouchableOpacity
              style={[styles.avatarOption, llmProvider === "gpu" && styles.avatarOptionSelected]}
              onPress={() => setLlmProvider("gpu")}
            >
              <Text style={styles.avatarOptionText}>🖥️ GPU Model</Text>
            </TouchableOpacity>
          </View>

          {/* Description of whichever mode is currently selected */}
          {llmProvider === "groq" ? (
            <Text style={[styles.sublabel, { marginTop: 10 }]}>
              ☁️ Groq uses the cloud — works on any network, always available, no server to start.
            </Text>
          ) : (
            <Text style={[styles.sublabel, { marginTop: 10, color: "#E07B39" }]}>
              🖥️ GPU Model uses the fine-tuned OpenLLaMA on the IIT KGP server.
              Requires campus WiFi. The server must be running manually.
            </Text>
          )}

          {/* GPU URL field — only shown when GPU mode is selected */}
          {llmProvider === "gpu" && (
            <View style={{ marginTop: 12 }}>
              <Text style={styles.label}>GPU Server URL</Text>

              {/* ⚠️ Warning: this URL must also match what is in api_server1.py */}
              <View style={styles.llmWarningBox}>
                <Text style={styles.llmWarningText}>
                  ⚠️ This IP must match the server address in <Text style={{ fontWeight: "700" }}>api_server1.py</Text>.{"\n"}
                  If the server IP changes, update it here and in that file.
                </Text>
              </View>

              {/* Editable text field for the GPU server URL */}
              <TextInput
                style={[styles.input, { marginTop: 8, fontFamily: "monospace" }]}
                value={gpuServerUrl}
                onChangeText={setGpuServerUrl}
                placeholder="http://10.5.18.78:8000"
                placeholderTextColor="#90A4AE"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />

              {/* Test Connection — pings /health directly from the phone so you
                  can confirm reachability before ever opening chat */}
              <TouchableOpacity
                style={[styles.avatarOption, { marginTop: 10, opacity: testingConnection ? 0.6 : 1 }]}
                onPress={testGpuConnection}
                disabled={testingConnection}
              >
                <Text style={styles.avatarOptionText}>
                  {testingConnection ? "Testing..." : "🔌 Test Connection"}
                </Text>
              </TouchableOpacity>

              {/* Help link — directs user to the GitHub README for more details */}
              <Text style={[styles.sublabel, { marginTop: 8 }]}>
                Need help?{" "}
                <Text
                  style={{ color: "#7C9EBF", textDecorationLine: "underline" }}
                  onPress={() => {
                    // Opens the README section on GPU server setup in the browser
                    // Note: Linking.openURL requires expo-linking or react-native Linking
                    const { Linking } = require("react-native");
                    Linking.openURL(
                      "https://github.com/sakethram2569/EmpathAI/blob/main/README.md"
                    );
                  }}
                >
                  See setup guide in README
                </Text>
              </Text>
            </View>
          )}

          {/* Stress Backend URL — always shown, independent of chat LLM choice.
              This is where the phone connects via Socket.IO to receive
              stress_trigger events forwarded from the Jetson/stress pipeline. */}
          <View style={{ marginTop: 16 }}>
            <Text style={styles.label}>Stress Backend URL</Text>
            <View style={styles.llmWarningBox}>
              <Text style={styles.llmWarningText}>
                ⚠️ This must match wherever <Text style={{ fontWeight: "700" }}>backend/main.py</Text> is
                currently running (uvicorn --host 0.0.0.0 --port 8000), and must also match the forward
                target inside <Text style={{ fontWeight: "700" }}>app.py</Text> on the stress-detection side.
              </Text>
            </View>
            <TextInput
              style={[styles.input, { marginTop: 8, fontFamily: "monospace" }]}
              value={stressBackendUrl}
              onChangeText={setStressBackendUrl}
              placeholder="http://192.168.0.107:8000"
              placeholderTextColor="#90A4AE"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <TouchableOpacity
              style={[styles.avatarOption, { marginTop: 10, opacity: testingBackend ? 0.6 : 1 }]}
              onPress={testStressBackend}
              disabled={testingBackend}
            >
              <Text style={styles.avatarOptionText}>
                {testingBackend ? "Testing..." : "🔌 Test Connection"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* AI Polish Preview */}
        {showPolishPreview && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>✨ AI Polished Description</Text>
            <Text style={styles.sublabel}>
              Our AI has refined your persona description. Review and edit if needed.
            </Text>
            <TextInput
              style={styles.textArea}
              value={polishedDescription}
              onChangeText={setPolishedDescription}
              multiline numberOfLines={6}
            />
            <View style={styles.toggleRow}>
              <Text style={styles.label}>Use polished version?</Text>
              <View style={styles.toggleOptions}>
                <TouchableOpacity
                  style={[styles.toggleBtn, usePolished && styles.toggleBtnSelected]}
                  onPress={() => setUsePolished(true)}
                >
                  <Text style={[styles.toggleBtnText, usePolished && styles.toggleBtnTextSelected]}>
                    ✨ Polished
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.toggleBtn, !usePolished && styles.toggleBtnSelected]}
                  onPress={() => setUsePolished(false)}
                >
                  <Text style={[styles.toggleBtnText, !usePolished && styles.toggleBtnTextSelected]}>
                    📝 My Original
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {/* Save */}
        <View style={styles.saveSection}>
          <TouchableOpacity
            style={styles.saveButton}
            onPress={handleSave}
            disabled={saving || polishing}
          >
            {saving || polishing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveButtonText}>
                {showPolishPreview ? "Save Companion ✓" : "Polish & Save ✨"}
              </Text>
            )}
          </TouchableOpacity>
          {showSavedBanner && (
            <Text style={{
              color: "#2E7D32",
              fontWeight: "600",
              fontSize: 13,
              textAlign: "center",
              marginTop: 8,
            }}>
              ✓ Companion updated
            </Text>
          )}
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* ── Voice Dropdown Modal ─────────────────────────────────────────── */}
      <Modal
        visible={voiceDropdownOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setVoiceDropdownOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            onPress={() => setVoiceDropdownOpen(false)}
          />
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Choose a Voice</Text>
              <TouchableOpacity onPress={() => setVoiceDropdownOpen(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            {voicesLoading ? (
              <View style={styles.modalLoading}>
                <ActivityIndicator color="#7C9EBF" size="large" />
                <Text style={styles.voicesLoadingText}>Fetching voices...</Text>
              </View>
            ) : (
              <FlatList
                data={voices}
                keyExtractor={item => item.voice_id}
                contentContainerStyle={{ paddingBottom: 20 }}
                renderItem={({ item }) => {
                  const isSelected = selectedVoiceId === item.voice_id;
                  const isPreviewing = previewingVoiceId === item.voice_id;
                  const subtitle = getVoiceSubtitle(item);
                  return (
                    <TouchableOpacity
                      style={[styles.voiceRow, isSelected && styles.voiceRowSelected]}
                      onPress={() => {
                        setSelectedVoiceId(item.voice_id);
                        setSelectedVoiceName(item.name);
                        setVoiceDropdownOpen(false);
                      }}
                      activeOpacity={0.75}
                    >
                      <View style={styles.voiceRowInfo}>
                        <Text style={[styles.voiceRowName, isSelected && styles.voiceRowNameSelected]}>
                          {item.name}
                          {isSelected ? " ✓" : ""}
                        </Text>
                        {subtitle ? (
                          <Text style={styles.voiceRowSubtitle}>{subtitle}</Text>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        style={[styles.inlinePreviewBtn, isPreviewing && styles.inlinePreviewBtnActive]}
                        onPress={(e) => {
                          e.stopPropagation();
                          previewVoice(item);
                        }}
                      >
                        <Text style={styles.inlinePreviewBtnText}>
                          {isPreviewing ? "⏹" : "▶"}
                        </Text>
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "center", paddingHorizontal: 16, paddingVertical: 14,
    backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#E2E8F0",
  },
  headerTitle: { fontSize: 20, fontWeight: "bold", color: "#7C9EBF" },
  scroll: { flex: 1 },
  sectionHeader: {
    backgroundColor: "#7C9EBF", paddingHorizontal: 20,
    paddingVertical: 10, marginTop: 12,
  },
  sectionHeaderText: { color: "#fff", fontWeight: "700", fontSize: 14, letterSpacing: 0.5 },
  section: { backgroundColor: "#fff", paddingHorizontal: 20, paddingVertical: 20 },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: "#2D3748", marginBottom: 12 },
  label: { fontSize: 14, fontWeight: "600", color: "#2D3748", marginTop: 16, marginBottom: 6 },
  sublabel: { fontSize: 12, color: "#718096", marginBottom: 10, lineHeight: 18 },
  input: {
    backgroundColor: "#F0F4F8", borderRadius: 10,
    padding: 12, fontSize: 14, color: "#2D3748",
  },
  textArea: {
    backgroundColor: "#F0F4F8", borderRadius: 10, padding: 12,
    fontSize: 14, color: "#2D3748", minHeight: 90, textAlignVertical: "top",
  },
  tagContainer: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  tag: {
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20,
    borderWidth: 1.5, borderColor: "#CBD5E0", backgroundColor: "#fff",
  },
  tagSelected: { backgroundColor: "#7C9EBF", borderColor: "#7C9EBF" },
  tagText: { fontSize: 13, color: "#4A5568" },
  tagTextSelected: { color: "#fff", fontWeight: "600" },
  photoRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8, flexWrap: "wrap" },
  photoPreview: { width: 60, height: 60, borderRadius: 30 },
  photoBtn: {
    paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "#F0F4F8",
    borderRadius: 8, borderWidth: 1, borderColor: "#CBD5E0",
  },
  photoBtnText: { fontSize: 13, color: "#4A5568" },
  avatarRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  avatarOption: {
    flex: 1, paddingVertical: 10, borderRadius: 8,
    borderWidth: 1.5, borderColor: "#CBD5E0", alignItems: "center",
  },
  avatarOptionSelected: { borderColor: "#7C9EBF", backgroundColor: "#EBF4FF" },
  avatarOptionText: { fontSize: 13, fontWeight: "600", color: "#4A5568" },
  emojiRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  emojiBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: "#F0F4F8",
    justifyContent: "center", alignItems: "center",
    borderWidth: 1.5, borderColor: "#E2E8F0",
  },
  emojiBtnSelected: { borderColor: "#7C9EBF", backgroundColor: "#EBF4FF" },
  emojiText: { fontSize: 22 },

  // Voice dropdown
  dropdownTrigger: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    backgroundColor: "#F0F4F8", borderRadius: 10, padding: 14,
    borderWidth: 1.5, borderColor: "#CBD5E0", marginTop: 4,
  },
  dropdownTriggerText: { fontSize: 15, color: "#2D3748", fontWeight: "500", flex: 1 },
  dropdownArrow: { fontSize: 18, color: "#718096" },
  previewSelectedBtn: {
    marginTop: 12, paddingVertical: 10, borderRadius: 10,
    backgroundColor: "#EBF4FF", borderWidth: 1.5, borderColor: "#7C9EBF",
    alignItems: "center",
  },
  previewSelectedBtnActive: { backgroundColor: "#FFF3CD", borderColor: "#F6AD55" },
  previewSelectedBtnText: { fontSize: 14, fontWeight: "600", color: "#7C9EBF" },
  voicesLoadingRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  voicesLoadingText: { fontSize: 13, color: "#718096" },

  // Slider
  sliderRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 },
  sliderEdge: { fontSize: 11, color: "#A0AEC0", width: 72, textAlign: "center" },
  slider: { flex: 1 },
  sliderLabelRow: {
    flexDirection: "row", justifyContent: "center",
    alignItems: "center", gap: 8, marginTop: 6,
  },
  sliderValue: { fontSize: 20, fontWeight: "800", color: "#7C9EBF" },
  sliderLabelText: { fontSize: 14, color: "#718096" },
  toggleRow: { marginTop: 12 },
  toggleOptions: { flexDirection: "row", gap: 10, marginTop: 8 },
  toggleBtn: {
    flex: 1, paddingVertical: 10, borderRadius: 8,
    borderWidth: 1.5, borderColor: "#CBD5E0", alignItems: "center",
  },
  toggleBtnSelected: { borderColor: "#7C9EBF", backgroundColor: "#EBF4FF" },
  toggleBtnText: { fontSize: 13, fontWeight: "600", color: "#4A5568" },
  toggleBtnTextSelected: { color: "#7C9EBF" },
  saveSection: { padding: 20 },
  saveButton: {
    backgroundColor: "#7C9EBF", borderRadius: 12,
    padding: 16, alignItems: "center",
  },
  saveButtonText: { color: "#fff", fontSize: 16, fontWeight: "600" },

  // Voice modal
  modalOverlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20,
    maxHeight: "75%", paddingBottom: 0,
  },
  modalHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: 20, paddingVertical: 16,
    borderBottomWidth: 1, borderBottomColor: "#E2E8F0",
  },
  modalTitle: { fontSize: 17, fontWeight: "700", color: "#2D3748" },
  modalClose: { fontSize: 18, color: "#718096", paddingHorizontal: 4 },
  modalLoading: { padding: 40, alignItems: "center", gap: 12 },
  voiceRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: "#F0F4F8",
  },
  voiceRowSelected: { backgroundColor: "#EBF4FF" },
  voiceRowInfo: { flex: 1 },
  voiceRowName: { fontSize: 15, fontWeight: "600", color: "#2D3748" },
  voiceRowNameSelected: { color: "#7C9EBF" },
  voiceRowSubtitle: { fontSize: 12, color: "#A0AEC0", marginTop: 2 },
  inlinePreviewBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "#F0F4F8", justifyContent: "center", alignItems: "center",
    borderWidth: 1, borderColor: "#CBD5E0",
  },
  inlinePreviewBtnActive: { backgroundColor: "#FFF3CD", borderColor: "#F6AD55" },
  inlinePreviewBtnText: { fontSize: 14, color: "#4A5568" },

  // LLM Provider section — warning box shown when GPU mode is selected
  llmWarningBox: {
    backgroundColor: "#FFF8E6",
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: "#E07B39",
    padding: 10,
    marginTop: 10,
  },
  llmWarningText: {
    fontSize: 12,
    color: "#7B5520",
    lineHeight: 18,
  },
});