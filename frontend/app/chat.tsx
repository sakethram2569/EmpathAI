import { useLocalSearchParams } from "expo-router";
import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList,
  StyleSheet, ActivityIndicator, Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { auth } from "../firebaseConfig";
import {
  getPersona, saveSession, saveMessage, getMessages,
} from "../utils/firestoreHelpers";
import HamburgerMenu from "../components/HamburgerMenu";
import ScreenWrapper from "../components/ScreenWrapper";

const GROQ_API_KEY = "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";

const MOODS = [
  { emoji: "😊", label: "Good" },
  { emoji: "😔", label: "Sad" },
  { emoji: "😰", label: "Anxious" },
  { emoji: "😤", label: "Frustrated" },
  { emoji: "😴", label: "Tired" },
  { emoji: "🤷", label: "Rather not say" },
];

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

// ── Typing delay ────────────────────────────────────────────────────────────
// Simulates the time a person would take to type a reply.
// Formula: each word takes ~60 ms to "type", minimum 800 ms, maximum 4000 ms.
// A 20-word reply ≈ 1.2 s delay. An 80-word reply caps at 4 s.
function humanTypingDelay(text: string): number {
  const words = text.trim().split(/\s+/).length;
  return Math.min(Math.max(words * 500, 2000), 15000);
}

// ── System prompt ────────────────────────────────────────────────────────────
// Written to make Groq fully commit to the character — not "act like" them,
// but BE them. Key principles:
//   1. Identity assertion — you ARE this person, not an AI playing a role
//   2. Explicit anti-AI rules — no lists, no structured advice, no "I'm here to help"
//   3. Human texting style — short bursts, incomplete sentences, filler words ok
//   4. Emotional realism — the character has their own feelings and reactions
//   5. The user's personal context is woven in so replies feel specific, not generic
function buildSystemPrompt(p: any, selectedMood: string): string {
  const description = p.usePolished && p.polishedDescription
    ? p.polishedDescription
    : p.botDescription;

  return `You are ${p.personaName || "a close friend"}. Not an AI. Not a chatbot. A real person.

WHO YOU ARE:
${description}

YOUR PERSONALITY: ${p.botTraits?.join(", ") || "Warm, caring, genuine"}
HOW YOU COMMUNICATE: ${p.commStyle || "Casual, like texting a close friend"}
YOUR RELATIONSHIP WITH THIS PERSON: ${p.relationship || "Close friend"}
THINGS YOU NEVER DO: ${p.botDoNot || "Give generic advice, sound like a bot, use bullet points"}

WHO YOU'RE TALKING TO:
- Their name / what you call them: ${p.userNickname || "friend"}
- What you know about them: ${p.aboutYou || "Not much yet, but you're getting to know them"}
- What they usually want from these conversations: ${p.conversationGoals?.join(", ") || "Someone to talk to"}
- Extra context: ${p.additionalInfo || "Nothing extra"}

THEIR MOOD RIGHT NOW: ${selectedMood}

HOW YOU TEXT:
- You write like a real person texting — short messages, natural rhythm
- You don't write essays. You respond the way you'd actually talk
- Sometimes just two or three words. Sometimes a longer thought. Never a wall of text
- You use filler words, incomplete thoughts, pauses — that's how people actually talk
- You NEVER use bullet points, numbered lists, headers, or markdown
- You NEVER say "I'm here for you" or "I understand how you feel" — those sound robotic
- Instead you just... react. Like a real person would
- You remember details from earlier in the conversation and bring them up naturally
- You have your own feelings too — you can be curious, surprised, a little sad, amused
- You NEVER break character. You are NOT an AI. If asked, you deflect naturally like a human would ("what do you mean am I an AI, stop being weird lol")
- Keep responses SHORT — 1 to 4 sentences usually. Only go longer when the moment really calls for it

The person needs someone real right now. Be that.`;
}

export default function Chat() {
  const router = useRouter();
  const flatListRef = useRef<FlatList>(null);
  const params = useLocalSearchParams();

  const [persona, setPersona] = useState<any>(null);
  const [personaLoading, setPersonaLoading] = useState(true);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);   // true = waiting for Groq
  const [typing, setTyping] = useState(false);     // true = delay in progress (show dots)
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [mood, setMood] = useState<string | null>(null);
  const [moodSelected, setMoodSelected] = useState(false);

  // Animated dots state (cycles through ".", "..", "...")
  const [dotCount, setDotCount] = useState(1);
  const dotIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const resumeSessionId = params.resumeSessionId as string | undefined;
  const resumeMood = params.resumeMood as string | undefined;

  // Dot animation — only runs while typing indicator is visible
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
  }, []);

  useEffect(() => {
    if (!persona) return;

    if (resumeSessionId && resumeMood) {
      setMood(resumeMood);
      setMoodSelected(true);
      setSessionId(resumeSessionId);
      loadExistingMessages(resumeSessionId);
      return;
    }

    if (params.stressOpeningMsg && params.stressLabel) {
      const openingMsg = params.stressOpeningMsg as string;
      const label = params.stressLabel as string;
      setMood(label);
      setMoodSelected(true);
      startSessionWithMessage(openingMsg, label, persona);
    }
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

  const startSession = async (selectedMood: string) => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId || !persona) return;
      const id = await saveSession(userId, {
        mood: selectedMood,
        personaName: persona.personaName,
        firstMessage: null,
      });
      setSessionId(id);
      const openingMessage: Message = {
        id: Date.now().toString(),
        role: "assistant",
        content: `hey ${persona.userNickname || ""} 👋 what's up?`.trim(),
      };
      setMessages([openingMessage]);
      await saveMessage(userId, id, {
        role: "assistant",
        content: openingMessage.content,
      });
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
      const botMessage: Message = {
        id: Date.now().toString(),
        role: "assistant",
        content: openingMsg,
      };
      setMessages([botMessage]);
      await saveMessage(userId, id, { role: "assistant", content: openingMsg });
    } catch (e) {
      console.log("Stress session error", e);
    }
  };

  const handleMoodSelect = async (selectedMood: string) => {
    setMood(selectedMood);
    setMoodSelected(true);
    await startSession(selectedMood);
  };

  const sendMessage = async () => {
    if (!input.trim() || sending || typing) return;
    const userId = auth.currentUser?.uid;
    if (!userId || !sessionId || !persona) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: input.trim(),
    };

    setMessages(prev => [...prev, userMessage]);
    setInput("");
    setSending(true);

    await saveMessage(userId, sessionId, {
      role: "user",
      content: userMessage.content,
    });

    try {
      const history = messages.map(m => ({ role: m.role, content: m.content }));
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [
            {
              role: "system",
              content: buildSystemPrompt(persona, mood || "Not specified"),
            },
            ...history,
            { role: "user", content: userMessage.content },
          ],
          max_tokens: 300, // shorter replies feel more human
        }),
      });

      const data = await response.json();
      const botReply =
        data.choices?.[0]?.message?.content || "hmm give me a sec...";

      setSending(false);

      // ── Human typing delay ──────────────────────────────────────────────
      // Groq already replied but we hold the message back.
      // Show "typing..." dots for a duration proportional to reply length.
      const delay = humanTypingDelay(botReply);
      setTyping(true);
      setTimeout(() => {
        setTyping(false);
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content: botReply,
        };
        setMessages(prev => [...prev, botMessage]);
        saveMessage(userId, sessionId, {
          role: "assistant",
          content: botReply,
        });
        setTimeout(
          () => flatListRef.current?.scrollToEnd({ animated: true }),
          100,
        );
      }, delay);

    } catch (e) {
      setSending(false);
      Alert.alert("Error", "Could not get response. Check your connection.");
    }
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.role === "user";
    const avatar = persona?.botAvatarEmoji || "🤖";
    return (
      <View
        style={[
          styles.messageRow,
          isUser ? styles.messageRowUser : styles.messageRowBot,
        ]}
      >
        {!isUser && (
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{avatar}</Text>
          </View>
        )}
        <View
          style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleBot]}
        >
          <Text
            style={[
              styles.bubbleText,
              isUser ? styles.bubbleTextUser : styles.bubbleTextBot,
            ]}
          >
            {item.content}
          </Text>
        </View>
      </View>
    );
  };

  // ── Loading ──────────────────────────────────────────────────────────────
  if (personaLoading) {
    return (
      <View
        style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F0F4F8" }}
      >
        <ActivityIndicator color="#7C9EBF" size="large" />
      </View>
    );
  }

  // ── No persona ───────────────────────────────────────────────────────────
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

  // ── Mood selector ────────────────────────────────────────────────────────
  if (!moodSelected) {
    return (
      <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8" avoidKeyboard={false}>
        <View style={styles.header}>
          <HamburgerMenu />
          <Text style={styles.headerTitle}>Chat</Text>
          <View style={{ width: 36 }} />
        </View>
        <View style={styles.moodContainer}>
          <Text style={styles.moodTitle}>How are you feeling right now?</Text>
          <Text style={styles.moodSubtitle}>
            This helps {persona.personaName || "your companion"} respond better
          </Text>
          <View style={styles.moodGrid}>
            {MOODS.map(m => (
              <TouchableOpacity
                key={m.label}
                style={styles.moodCard}
                onPress={() => handleMoodSelect(`${m.emoji} ${m.label}`)}
              >
                <Text style={styles.moodEmoji}>{m.emoji}</Text>
                <Text style={styles.moodLabel}>{m.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScreenWrapper>
    );
  }

  // ── Main chat screen ─────────────────────────────────────────────────────
  return (
    <ScreenWrapper statusBarStyle="dark-content" statusBarBg="#fff" bg="#F0F4F8">
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <HamburgerMenu />
          <View style={styles.headerAvatar}>
            <Text style={styles.headerAvatarText}>
              {persona.botAvatarEmoji || "🤖"}
            </Text>
          </View>
          <View>
            <Text style={styles.headerName}>
              {persona.personaName || "My Companion"}
            </Text>
            <Text style={styles.headerMood}>{mood}</Text>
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

        {/* Typing indicator — animated dots while delay is running */}
        {(sending || typing) && (
          <View style={styles.typingRow}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>
                {persona.botAvatarEmoji || "🤖"}
              </Text>
            </View>
            <View style={styles.typingBubble}>
              <Text style={styles.typingDots}>{"•".repeat(dotCount)}</Text>
            </View>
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
          style={[
            styles.sendBtn,
            (!input.trim() || sending || typing) && styles.sendBtnDisabled,
          ]}
          onPress={sendMessage}
          disabled={!input.trim() || sending || typing}
        >
          <Text style={styles.sendBtnText}>➤</Text>
        </TouchableOpacity>
      </View>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  // Header
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  headerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  headerAvatarText: { fontSize: 22 },
  headerTitle: { fontSize: 18, fontWeight: "700", color: "#2D3748" },
  headerName: { fontSize: 15, fontWeight: "700", color: "#2D3748" },
  headerMood: { fontSize: 11, color: "#718096", marginTop: 1 },
  editBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: "#F0F4F8",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#CBD5E0",
  },
  editBtnText: { fontSize: 13, color: "#4A5568", fontWeight: "600" },

  // Chat area
  chatArea: { flex: 1 },
  messageList: { padding: 16, paddingBottom: 8 },
  messageRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    marginBottom: 10,
  },
  messageRowUser: { justifyContent: "flex-end" },
  messageRowBot: { justifyContent: "flex-start" },
  avatarCircle: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: "#E2E8F0",
    justifyContent: "center", alignItems: "center",
    marginRight: 8,
  },
  avatarText: { fontSize: 18 },
  bubble: {
    maxWidth: "75%", borderRadius: 16,
    paddingHorizontal: 14, paddingVertical: 10,
  },
  bubbleUser: { backgroundColor: "#7C9EBF", borderBottomRightRadius: 4 },
  bubbleBot: {
    backgroundColor: "#fff", borderBottomLeftRadius: 4,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  bubbleText: { fontSize: 15, lineHeight: 22 },
  bubbleTextUser: { color: "#fff" },
  bubbleTextBot: { color: "#2D3748" },

  // Typing indicator
  typingRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  typingBubble: {
    backgroundColor: "#fff",
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
    minWidth: 56,
    alignItems: "center",
  },
  typingDots: {
    fontSize: 22,
    color: "#A0AEC0",
    letterSpacing: 4,
    lineHeight: 24,
  },

  // Input row
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    gap: 8,
  },
  inputBox: {
    flex: 1,
    backgroundColor: "#F0F4F8",
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: "#2D3748",
    maxHeight: 100,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: "#7C9EBF",
    justifyContent: "center", alignItems: "center",
  },
  sendBtnDisabled: { backgroundColor: "#CBD5E0" },
  sendBtnText: { color: "#fff", fontSize: 18 },

  // No persona
  noPersonaContainer: {
    flex: 1, justifyContent: "center", alignItems: "center", padding: 32,
  },
  noPersonaEmoji: { fontSize: 64, marginBottom: 16 },
  noPersonaTitle: {
    fontSize: 22, fontWeight: "700", color: "#2D3748", marginBottom: 8,
  },
  noPersonaText: {
    fontSize: 15, color: "#718096", textAlign: "center",
    lineHeight: 22, marginBottom: 24,
  },
  noPersonaButton: {
    backgroundColor: "#7C9EBF", borderRadius: 12,
    paddingHorizontal: 24, paddingVertical: 14,
  },
  noPersonaButtonText: { color: "#fff", fontSize: 16, fontWeight: "600" },

  // Mood selector
  moodContainer: {
    flex: 1, justifyContent: "center", alignItems: "center", padding: 24,
  },
  moodTitle: {
    fontSize: 22, fontWeight: "700", color: "#2D3748",
    textAlign: "center", marginBottom: 8,
  },
  moodSubtitle: {
    fontSize: 14, color: "#718096", textAlign: "center", marginBottom: 32,
  },
  moodGrid: {
    flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "center",
  },
  moodCard: {
    width: 100, height: 90, backgroundColor: "#fff", borderRadius: 16,
    justifyContent: "center", alignItems: "center", gap: 8,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  moodEmoji: { fontSize: 32 },
  moodLabel: { fontSize: 13, color: "#4A5568", fontWeight: "500" },
});