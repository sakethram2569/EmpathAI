import React, { useState, useEffect } from "react";
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  StyleSheet, SafeAreaView, Alert, ActivityIndicator, Image
} from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { auth } from "../firebaseConfig";
import { savePersona, getPersona } from "../utils/firestoreHelpers";
import HamburgerMenu from "../components/HamburgerMenu";

const CONVERSATION_GOALS = [
  "Casual chat", "Emotional support", "Vent and be heard",
  "Intellectual discussion", "Practical advice", "Companionship"
];

const PERSONALITY_TRAITS = [
  "Warm", "Honest", "Humorous", "Calm", "Direct",
  "Intellectual", "Nurturing", "Playful", "Empathetic", "Serious"
];

const COMMUNICATION_STYLES = ["Casual", "Formal", "Gentle", "Blunt", "Poetic"];
const RELATIONSHIP_DYNAMICS = ["Friend", "Mentor", "Companion", "Therapist", "Philosopher", "Custom"];

export default function Persona() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [polishing, setPolishing] = useState(false);

  // About You
  const [personaName, setPersonaName] = useState("");
  const [userNickname, setUserNickname] = useState("");
  const [conversationGoals, setConversationGoals] = useState<string[]>([]);
  const [aboutYou, setAboutYou] = useState("");
  const [additionalInfo, setAdditionalInfo] = useState("");
  const [userPhoto, setUserPhoto] = useState<string | null>(null);
  const [userPhotoConsent, setUserPhotoConsent] = useState(false);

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

  // AI Polish
  const [polishedDescription, setPolishedDescription] = useState("");
  const [showPolishPreview, setShowPolishPreview] = useState(false);
  const [usePolished, setUsePolished] = useState(true);

  const GROQ_API_KEY = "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";

  useEffect(() => {
    loadExistingPersona();
  }, []);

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
        setUserPhoto(persona.userPhoto || null);
        setUserPhotoConsent(persona.userPhotoConsent || false);
        setBotDescription(persona.botDescription || "");
        setBotTraits(persona.botTraits || []);
        setCommStyle(persona.commStyle || "Casual");
        setRelationship(persona.relationship || "Friend");
        setBotDoNot(persona.botDoNot || "");
        setBotOther(persona.botOther || "");
        setBotAvatar(persona.botAvatar || null);
        setBotAvatarEmoji(persona.botAvatarEmoji || "🤖");
        setUseEmojiForBot(persona.useEmojiForBot ?? true);
        setPolishedDescription(persona.polishedDescription || "");
        setUsePolished(persona.usePolished ?? true);
      }
    } catch (e) {
      console.log("Load error", e);
    } finally {
      setLoading(false);
    }
  };

  const toggleGoal = (goal: string) => {
    setConversationGoals(prev =>
      prev.includes(goal) ? prev.filter(g => g !== goal) : [...prev, goal]
    );
  };

  const toggleTrait = (trait: string) => {
    setBotTraits(prev =>
      prev.includes(trait) ? prev.filter(t => t !== trait) : [...prev, trait]
    );
  };

  const pickUserPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
      base64: true,
    });
    if (!result.canceled) {
      setUserPhoto(result.assets[0].uri);
    }
  };

  const takeUserPhoto = async () => {
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });
    if (!result.canceled) {
      setUserPhoto(result.assets[0].uri);
    }
  };

  const pickBotAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });
    if (!result.canceled) {
      setBotAvatar(result.assets[0].uri);
      setUseEmojiForBot(false);
    }
  };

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
          model: "llama-3.3-70b-versatile",
          messages: [
            {
              role: "system",
              content: "You are an expert at writing clear, effective system prompts for AI chatbots. Rewrite the user's chatbot persona description into a well-structured, detailed system prompt. Keep the personality and intent intact. Return only the polished prompt, no explanation."
            },
            {
              role: "user",
              content: `Please polish this chatbot persona description:\n\n${botDescription}\n\nAdditional traits: ${botTraits.join(", ")}\nCommunication style: ${commStyle}\nRelationship dynamic: ${relationship}\nDo NOT: ${botDoNot}`
            }
          ],
          max_tokens: 500,
        }),
      });
      const data = await response.json();
      const polished = data.choices?.[0]?.message?.content || "";
      setPolishedDescription(polished);
      setShowPolishPreview(true);
    } catch (e) {
      Alert.alert("Error", "Could not polish description. Check your API key.");
    } finally {
      setPolishing(false);
    }
  };

  const handleSave = async () => {
    if (!personaName.trim()) {
      Alert.alert("Missing", "Please give your persona a name.");
      return;
    }
    setSaving(true);
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;

      if (!showPolishPreview && botDescription.trim()) {
        await polishDescription();
        setSaving(false);
        return;
      }

      const personaData = {
        personaName, userNickname, conversationGoals,
        aboutYou, additionalInfo, userPhoto, userPhotoConsent,
        botDescription, botTraits, commStyle, relationship,
        botDoNot, botOther, botAvatar, botAvatarEmoji,
        useEmojiForBot, polishedDescription, usePolished,
      };

      await savePersona(userId, personaData);
      Alert.alert("Saved!", "Your companion is ready.", [
        { text: "Start Chatting", onPress: () => router.push("/chat") },
        { text: "Stay Here" }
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

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Companion</Text>
        <HamburgerMenu />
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

        {/* Section A - About You */}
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
            multiline
            numberOfLines={4}
          />

          <Text style={styles.label}>Additional information (optional)</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Anything else you'd like to share..."
            placeholderTextColor="#90A4AE"
            value={additionalInfo}
            onChangeText={setAdditionalInfo}
            multiline
            numberOfLines={3}
          />

          {/* User Photo */}
          <Text style={styles.label}>Your photo (optional)</Text>
          <Text style={styles.sublabel}>
            We'll use this to personalize your experience. Your photo stays on your device.
          </Text>
          <View style={styles.consentRow}>
            <TouchableOpacity
              style={[styles.consentToggle, userPhotoConsent && styles.consentToggleOn]}
              onPress={() => setUserPhotoConsent(!userPhotoConsent)}
            >
              <Text style={styles.consentToggleText}>
                {userPhotoConsent ? "✓ I consent" : "Tap to consent"}
              </Text>
            </TouchableOpacity>
          </View>

          {userPhotoConsent && (
            <View style={styles.photoRow}>
              {userPhoto && (
                <Image source={{ uri: userPhoto }} style={styles.photoPreview} />
              )}
              <View style={styles.photoButtons}>
                <TouchableOpacity style={styles.photoBtn} onPress={takeUserPhoto}>
                  <Text style={styles.photoBtnText}>📷 Take Photo</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.photoBtn} onPress={pickUserPhoto}>
                  <Text style={styles.photoBtnText}>🖼 Upload Photo</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* Section B - Chatbot Persona */}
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
            multiline
            numberOfLines={4}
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
            {COMMUNICATION_STYLES.map(style => (
              <TouchableOpacity
                key={style}
                style={[styles.tag, commStyle === style && styles.tagSelected]}
                onPress={() => setCommStyle(style)}
              >
                <Text style={[styles.tagText, commStyle === style && styles.tagTextSelected]}>
                  {style}
                </Text>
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
                <Text style={[styles.tagText, relationship === rel && styles.tagTextSelected]}>
                  {rel}
                </Text>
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
            multiline
            numberOfLines={3}
          />

          <Text style={styles.label}>Any other description</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Any additional characteristics..."
            placeholderTextColor="#90A4AE"
            value={botOther}
            onChangeText={setBotOther}
            multiline
            numberOfLines={3}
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
                {["🤖", "😊", "🦋", "🌙", "⭐", "🌸", "🦁", "🐶", "🧙", "👾"].map(emoji => (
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
              {botAvatar && (
                <Image source={{ uri: botAvatar }} style={styles.photoPreview} />
              )}
              <TouchableOpacity style={styles.photoBtn} onPress={pickBotAvatar}>
                <Text style={styles.photoBtnText}>🖼 Upload Avatar</Text>
              </TouchableOpacity>
            </View>
          )}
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
              multiline
              numberOfLines={6}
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

        {/* Save Button */}
        <View style={styles.saveSection}>
          <TouchableOpacity style={styles.saveButton} onPress={handleSave} disabled={saving || polishing}>
            {saving || polishing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveButtonText}>
                {showPolishPreview ? "Save Companion ✓" : "Polish & Save ✨"}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F0F4F8" },
  header: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "center", paddingHorizontal: 20, paddingVertical: 14,
    backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#E2E8F0",
  },
  headerTitle: { fontSize: 20, fontWeight: "bold", color: "#7C9EBF" },
  scroll: { flex: 1 },
  sectionHeader: {
    backgroundColor: "#7C9EBF", paddingHorizontal: 20, paddingVertical: 10, marginTop: 12,
  },
  sectionHeaderText: { color: "#fff", fontWeight: "700", fontSize: 14, letterSpacing: 0.5 },
  section: { backgroundColor: "#fff", paddingHorizontal: 20, paddingVertical: 20 },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: "#2D3748", marginBottom: 12 },
  label: { fontSize: 14, fontWeight: "600", color: "#2D3748", marginTop: 16, marginBottom: 6 },
  sublabel: { fontSize: 12, color: "#718096", marginBottom: 8 },
  input: {
    backgroundColor: "#F0F4F8", borderRadius: 10, padding: 12,
    fontSize: 14, color: "#2D3748",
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
  consentRow: { marginVertical: 8 },
  consentToggle: {
    paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8,
    backgroundColor: "#E2E8F0", alignSelf: "flex-start",
  },
  consentToggleOn: { backgroundColor: "#A8D5BA" },
  consentToggleText: { fontSize: 13, fontWeight: "600", color: "#2D3748" },
  photoRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  photoPreview: { width: 60, height: 60, borderRadius: 30 },
  photoButtons: { flexDirection: "row", gap: 8 },
  photoBtn: {
    paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "#F0F4F8",
    borderRadius: 8, borderWidth: 1, borderColor: "#CBD5E0",
  },
  photoBtnText: { fontSize: 13, color: "#4A5568" },
  avatarRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  avatarOption: {
    flex: 1, paddingVertical: 10, borderRadius: 8, borderWidth: 1.5,
    borderColor: "#CBD5E0", alignItems: "center",
  },
  avatarOptionSelected: { borderColor: "#7C9EBF", backgroundColor: "#EBF4FF" },
  avatarOptionText: { fontSize: 13, fontWeight: "600", color: "#4A5568" },
  emojiRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  emojiBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: "#F0F4F8",
    justifyContent: "center", alignItems: "center", borderWidth: 1.5, borderColor: "#E2E8F0",
  },
  emojiBtnSelected: { borderColor: "#7C9EBF", backgroundColor: "#EBF4FF" },
  emojiText: { fontSize: 22 },
  toggleRow: { marginTop: 12 },
  toggleOptions: { flexDirection: "row", gap: 10, marginTop: 8 },
  toggleBtn: {
    flex: 1, paddingVertical: 10, borderRadius: 8, borderWidth: 1.5,
    borderColor: "#CBD5E0", alignItems: "center",
  },
  toggleBtnSelected: { borderColor: "#7C9EBF", backgroundColor: "#EBF4FF" },
  toggleBtnText: { fontSize: 13, fontWeight: "600", color: "#4A5568" },
  toggleBtnTextSelected: { color: "#7C9EBF" },
  saveSection: { padding: 20 },
  saveButton: {
    backgroundColor: "#7C9EBF", borderRadius: 12, padding: 16, alignItems: "center",
  },
  saveButtonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
});