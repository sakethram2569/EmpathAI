/**
 * diary.tsx — Experience Diary page
 *
 * Each entry has:
 *  - Auto timestamp (date + time of submission)
 *  - Optional short title
 *  - 4 fixed questions from the research paper
 *
 * Stored in Firestore: users/{userId}/diary/{entryId}
 *
 * Two views: list of past entries, and write-new-entry form
 */

import React, { useState, useEffect } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList,
  StyleSheet, ActivityIndicator, Alert, ScrollView,
} from "react-native";
import { useRouter } from "expo-router";
import {
  collection, addDoc, getDocs, deleteDoc, doc,
  serverTimestamp, query, orderBy,
} from "firebase/firestore";
import { auth, db } from "../firebaseConfig";
import HamburgerMenu from "../components/HamburgerMenu";
import ScreenWrapper from "../components/ScreenWrapper";

type DiaryEntry = {
  id: string;
  title: string;
  q1: string; q2: string; q3: string; q4: string;
  submittedAt: any;
};

const QUESTIONS = [
  {
    key: "q1",
    text: "In what situation did you start interacting with the chatbot today? If possible, please list the situation.",
  },
  {
    key: "q2",
    text: "Was there any part of today's interaction with the chatbot that left a strong impression on you? If possible, please share specific examples.",
  },
  {
    key: "q3",
    text: "Based on the latest chatbot settings, did you try making any changes today? If so, please share the reason for these changes.",
  },
  {
    key: "q4",
    text: "Feel free to share any additional information about your interaction experience today (optional).",
  },
];

export default function Diary() {
  const router = useRouter();
  const [view, setView] = useState<"list" | "write">("list");
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<DiaryEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Form state
  const [title, setTitle] = useState("");
  const [answers, setAnswers] = useState({ q1: "", q2: "", q3: "", q4: "" });

  useEffect(() => { loadEntries(); }, []);

  const loadEntries = async () => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const ref = collection(db, "users", userId, "diary");
      const q = query(ref, orderBy("submittedAt", "desc"));
      const snap = await getDocs(q);
      const data = snap.docs.map(d => ({ id: d.id, ...d.data() } as DiaryEntry));
      setEntries(data);
    } catch (e) {
      console.log("Diary load error", e);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!answers.q1.trim() && !answers.q2.trim() && !answers.q3.trim()) {
      Alert.alert("Empty entry", "Please answer at least one question before submitting.");
      return;
    }
    setSaving(true);
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const ref = collection(db, "users", userId, "diary");
      await addDoc(ref, {
        title: title.trim() || "",
        q1: answers.q1.trim(),
        q2: answers.q2.trim(),
        q3: answers.q3.trim(),
        q4: answers.q4.trim(),
        submittedAt: serverTimestamp(),
      });
      setTitle("");
      setAnswers({ q1: "", q2: "", q3: "", q4: "" });
      await loadEntries();
      setView("list");
      Alert.alert("Saved", "Your diary entry has been saved.");
    } catch (e) {
      Alert.alert("Error", "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (entry: DiaryEntry) => {
    Alert.alert(
      "Delete entry?",
      "This diary entry will be permanently deleted.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete", style: "destructive",
          onPress: async () => {
            try {
              const userId = auth.currentUser?.uid;
              if (!userId) return;
              await deleteDoc(doc(db, "users", userId, "diary", entry.id));
              setEntries(prev => prev.filter(e => e.id !== entry.id));
              if (selectedEntry?.id === entry.id) setSelectedEntry(null);
            } catch (e) {
              Alert.alert("Error", "Could not delete entry.");
            }
          },
        },
      ]
    );
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp) return "Just now";
    try {
      const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      return date.toLocaleDateString("en-IN", {
        day: "numeric", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
    } catch { return "Unknown time"; }
  };

  // ── Entry detail view ────────────────────────────────────────────────────
  if (selectedEntry) {
    return (
      <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8" avoidKeyboard={false}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setSelectedEntry(null)}>
            <Text style={styles.backBtn}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {selectedEntry.title || formatDate(selectedEntry.submittedAt)}
          </Text>
          <TouchableOpacity onPress={() => handleDelete(selectedEntry)}>
            <Text style={styles.deleteIcon}>🗑</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.detailScroll}>
          <Text style={styles.detailDate}>{formatDate(selectedEntry.submittedAt)}</Text>
          {QUESTIONS.map((q) => {
            const answer = selectedEntry[q.key as keyof DiaryEntry] as string;
            if (!answer) return null;
            return (
              <View key={q.key} style={styles.detailBlock}>
                <Text style={styles.detailQuestion}>{q.text}</Text>
                <Text style={styles.detailAnswer}>{answer}</Text>
              </View>
            );
          })}
        </ScrollView>
      </ScreenWrapper>
    );
  }

  // ── Write entry form ─────────────────────────────────────────────────────
  if (view === "write") {
    return (
      <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8">
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setView("list")}>
            <Text style={styles.backBtn}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>New Entry</Text>
          <View style={{ width: 36 }} />
        </View>
        <ScrollView contentContainerStyle={styles.formScroll} showsVerticalScrollIndicator={false}>

          {/* Optional title */}
          <View style={styles.formSection}>
            <TextInput
              style={styles.titleInput}
              placeholder="Entry title (optional)"
              placeholderTextColor="#90A4AE"
              value={title}
              onChangeText={setTitle}
            />
          </View>

          {/* 4 questions */}
          {QUESTIONS.map((q, i) => (
            <View key={q.key} style={styles.formSection}>
              <Text style={styles.questionNumber}>{i + 1}.</Text>
              <Text style={styles.questionText}>{q.text}</Text>
              <TextInput
                style={styles.answerInput}
                placeholder="Your answer..."
                placeholderTextColor="#90A4AE"
                value={answers[q.key as keyof typeof answers]}
                onChangeText={(val) => setAnswers(prev => ({ ...prev, [q.key]: val }))}
                multiline
                textAlignVertical="top"
              />
            </View>
          ))}

          <TouchableOpacity
            style={[styles.submitBtn, saving && styles.submitBtnDisabled]}
            onPress={handleSubmit}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.submitBtnText}>Submit Entry</Text>
            )}
          </TouchableOpacity>

          <View style={{ height: 40 }} />
        </ScrollView>
      </ScreenWrapper>
    );
  }

  // ── Entry list ───────────────────────────────────────────────────────────
  return (
    <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8" avoidKeyboard={false}>
      <View style={styles.header}>
        <HamburgerMenu />
        <Text style={styles.headerTitle}>Experience Diary</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color="#7C9EBF" size="large" />
        </View>
      ) : entries.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyEmoji}>📔</Text>
          <Text style={styles.emptyTitle}>No entries yet</Text>
          <Text style={styles.emptySubtitle}>
            Reflect on your interactions and write your first diary entry.
          </Text>
          <TouchableOpacity style={styles.newEntryBtn} onPress={() => setView("write")}>
            <Text style={styles.newEntryBtnText}>Write First Entry ✏️</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <FlatList
            data={entries}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.entryList}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.entryCard}
                onPress={() => setSelectedEntry(item)}
                activeOpacity={0.8}
              >
                <View style={styles.entryCardLeft}>
                  <Text style={styles.entryCardDate}>{formatDate(item.submittedAt)}</Text>
                  {item.title ? (
                    <Text style={styles.entryCardTitle}>{item.title}</Text>
                  ) : null}
                  {item.q1 ? (
                    <Text style={styles.entryCardPreview} numberOfLines={2}>{item.q1}</Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  onPress={(e) => { e.stopPropagation(); handleDelete(item); }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.deleteIcon}>🗑</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            )}
          />
          <View style={styles.fabWrap}>
            <TouchableOpacity style={styles.fab} onPress={() => setView("write")}>
              <Text style={styles.fabText}>✏️ New Entry</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "center", paddingHorizontal: 16, paddingVertical: 14,
    backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#E2E8F0",
  },
  headerTitle: { fontSize: 18, fontWeight: "700", color: "#2D3748", flex: 1, textAlign: "center" },
  backBtn: { fontSize: 18, color: "#7C9EBF", fontWeight: "600" },
  deleteIcon: { fontSize: 18 },

  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32 },
  emptyEmoji: { fontSize: 56, marginBottom: 16 },
  emptyTitle: { fontSize: 20, fontWeight: "700", color: "#2D3748", marginBottom: 8 },
  emptySubtitle: {
    fontSize: 14, color: "#718096", textAlign: "center",
    lineHeight: 22, marginBottom: 24,
  },
  newEntryBtn: {
    backgroundColor: "#7C9EBF", borderRadius: 12,
    paddingHorizontal: 24, paddingVertical: 13,
  },
  newEntryBtnText: { color: "#fff", fontSize: 15, fontWeight: "600" },

  entryList: { padding: 16, gap: 12, paddingBottom: 100 },
  entryCard: {
    backgroundColor: "#fff", borderRadius: 14, padding: 16,
    flexDirection: "row", alignItems: "flex-start", gap: 12,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  entryCardLeft: { flex: 1 },
  entryCardDate: { fontSize: 12, color: "#A0AEC0", marginBottom: 4 },
  entryCardTitle: { fontSize: 15, fontWeight: "700", color: "#2D3748", marginBottom: 4 },
  entryCardPreview: { fontSize: 13, color: "#718096", lineHeight: 20 },

  fabWrap: {
    position: "absolute", bottom: 24, left: 0, right: 0,
    alignItems: "center",
  },
  fab: {
    backgroundColor: "#7C9EBF", borderRadius: 24,
    paddingHorizontal: 28, paddingVertical: 13,
    shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 8, elevation: 6,
  },
  fabText: { color: "#fff", fontSize: 15, fontWeight: "700" },

  // Write form
  formScroll: { padding: 16, gap: 16 },
  formSection: {
    backgroundColor: "#fff", borderRadius: 14,
    padding: 16,
    shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
  },
  titleInput: {
    fontSize: 16, color: "#2D3748",
    paddingVertical: 4,
  },
  questionNumber: {
    fontSize: 13, fontWeight: "700", color: "#7C9EBF", marginBottom: 4,
  },
  questionText: {
    fontSize: 14, color: "#2D3748", lineHeight: 20,
    fontWeight: "600", marginBottom: 12,
  },
  answerInput: {
    backgroundColor: "#F0F4F8", borderRadius: 10,
    padding: 12, fontSize: 14, color: "#2D3748",
    minHeight: 90,
  },
  submitBtn: {
    backgroundColor: "#7C9EBF", borderRadius: 12,
    paddingVertical: 14, alignItems: "center", marginTop: 8,
  },
  submitBtnDisabled: { backgroundColor: "#A0AEC0" },
  submitBtnText: { color: "#fff", fontSize: 16, fontWeight: "700" },

  // Detail view
  detailScroll: { padding: 20, gap: 20 },
  detailDate: { fontSize: 13, color: "#A0AEC0", marginBottom: 8 },
  detailBlock: {
    backgroundColor: "#fff", borderRadius: 14, padding: 16,
    shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
  },
  detailQuestion: {
    fontSize: 13, fontWeight: "700", color: "#7C9EBF",
    lineHeight: 18, marginBottom: 10,
  },
  detailAnswer: { fontSize: 14, color: "#2D3748", lineHeight: 22 },
});