import React, { useState, useEffect } from "react";
import {
  View, Text, FlatList, TouchableOpacity,
  StyleSheet, ActivityIndicator, Alert, Modal,
} from "react-native";
import { useRouter } from "expo-router";
import { auth } from "../firebaseConfig";
import { getSessions, getMessages, deleteSession } from "../utils/firestoreHelpers";
import HamburgerMenu from "../components/HamburgerMenu";
import ScreenWrapper from "../components/ScreenWrapper";

type Message = { id: string; role: "user" | "assistant"; content: string };
type Session = {
  id: string; startedAt: any; mood: string;
  personaName: string; stressTriggered?: boolean;
};

export default function History() {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);

  // Multi-select state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Delete confirm popup
  const [deletePopupVisible, setDeletePopupVisible] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<"single" | "multi">("single");
  const [singleDeleteSession, setSingleDeleteSession] = useState<Session | null>(null);

  useEffect(() => { loadSessions(); }, []);

  const loadSessions = async () => {
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const data = await getSessions(userId);
      setSessions(data as Session[]);
    } catch (e) {
      console.log("Sessions error", e);
    } finally {
      setLoading(false);
    }
  };

  const loadMessages = async (session: Session) => {
    setSelectedSession(session);
    setMessagesLoading(true);
    try {
      const userId = auth.currentUser?.uid;
      if (!userId) return;
      const data = await getMessages(userId, session.id);
      setMessages(data as Message[]);
    } catch (e) {
      console.log("Messages error", e);
    } finally {
      setMessagesLoading(false);
    }
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp) return "Unknown time";
    try {
      const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      return date.toLocaleDateString("en-IN", {
        day: "numeric", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
    } catch { return "Unknown time"; }
  };

  // ── Selection logic ──────────────────────────────────────────────────────
  const enterSelectMode = (sessionId: string) => {
    setSelectMode(true);
    setSelectedIds(new Set([sessionId]));
  };

  const toggleSelect = (sessionId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(sessionId) ? next.delete(sessionId) : next.add(sessionId);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(sessions.map(s => s.id)));
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  // ── Delete flows ─────────────────────────────────────────────────────────
  const confirmDeleteSingle = (session: Session) => {
    setSingleDeleteSession(session);
    setDeleteTarget("single");
    setDeletePopupVisible(true);
  };

  const confirmDeleteMulti = () => {
    setDeleteTarget("multi");
    setDeletePopupVisible(true);
  };

  const executeDelete = async () => {
    setDeletePopupVisible(false);
    const userId = auth.currentUser?.uid;
    if (!userId) return;
    try {
      if (deleteTarget === "single" && singleDeleteSession) {
        await deleteSession(userId, singleDeleteSession.id);
        setSessions(prev => prev.filter(s => s.id !== singleDeleteSession.id));
        if (selectedSession?.id === singleDeleteSession.id) setSelectedSession(null);
      } else {
        await Promise.all([...selectedIds].map(id => deleteSession(userId, id)));
        setSessions(prev => prev.filter(s => !selectedIds.has(s.id)));
        if (selectedSession && selectedIds.has(selectedSession.id)) setSelectedSession(null);
        exitSelectMode();
      }
    } catch (e) {
      Alert.alert("Error", "Could not delete. Please try again.");
    }
  };

  const deletePopupMessage = deleteTarget === "single"
    ? "Delete this conversation?\nThis action cannot be undone."
    : `Delete ${selectedIds.size} conversation${selectedIds.size > 1 ? "s" : ""}?\nThis action cannot be undone.`;

  // ── Render session card ──────────────────────────────────────────────────
  const renderSessionCard = ({ item }: { item: Session }) => {
    const isSelected = selectedIds.has(item.id);
    return (
      <TouchableOpacity
        style={[styles.sessionCard, isSelected && styles.sessionCardSelected]}
        onPress={() => {
          if (selectMode) {
            toggleSelect(item.id);
          } else {
            loadMessages(item);
          }
        }}
        onLongPress={() => {
          if (!selectMode) enterSelectMode(item.id);
        }}
        delayLongPress={350}
        activeOpacity={0.75}
      >
        {/* Checkbox shown in select mode */}
        {selectMode && (
          <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
            {isSelected && <Text style={styles.checkmark}>✓</Text>}
          </View>
        )}

        <View style={styles.sessionLeft}>
          <Text style={styles.sessionIcon}>{item.stressTriggered ? "🔔" : "💬"}</Text>
        </View>

        <View style={styles.sessionInfo}>
          <Text style={styles.sessionTitle}>{formatDate(item.startedAt)}</Text>
          <Text style={styles.sessionMeta}>
            {item.personaName || "Companion"} • {item.mood || "No mood"}
          </Text>
          {item.stressTriggered && <Text style={styles.stressTag}>Stress triggered</Text>}
        </View>

        {/* Single-item delete button (only shown when NOT in select mode) */}
        {!selectMode && (
          <TouchableOpacity
            style={styles.deleteIconBtn}
            onPress={(e) => { e.stopPropagation(); confirmDeleteSingle(item); }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.deleteIconText}>🗑</Text>
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.role === "user";
    return (
      <View style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowBot]}>
        <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleBot]}>
          <Text style={[styles.bubbleText, isUser ? styles.bubbleTextUser : styles.bubbleTextBot]}>
            {item.content}
          </Text>
        </View>
      </View>
    );
  };

  // ── Delete confirmation popup ────────────────────────────────────────────
  const DeletePopup = () => (
    <Modal visible={deletePopupVisible} transparent animationType="fade">
      <View style={styles.popupOverlay}>
        <View style={styles.popupCard}>
          <View style={styles.popupIconWrap}>
            <Text style={styles.popupIcon}>⚠️</Text>
          </View>
          <Text style={styles.popupTitle}>
            {deleteTarget === "single" ? "Delete conversation?" : `Delete ${selectedIds.size} conversations?`}
          </Text>
          <Text style={styles.popupSubtitle}>This action cannot be undone.</Text>
          <View style={styles.popupButtons}>
            <TouchableOpacity
              style={styles.popupCancelBtn}
              onPress={() => setDeletePopupVisible(false)}
            >
              <Text style={styles.popupCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.popupDeleteBtn} onPress={executeDelete}>
              <Text style={styles.popupDeleteText}>Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  // ── Session detail view ──────────────────────────────────────────────────
  if (selectedSession) {
    return (
      <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8" avoidKeyboard={false}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setSelectedSession(null)}>
            <Text style={styles.backBtn}>‹ Back</Text>
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {formatDate(selectedSession.startedAt)}
            </Text>
            <Text style={styles.headerSub}>
              {selectedSession.personaName} • {selectedSession.mood}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => confirmDeleteSingle(selectedSession)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.deleteIconText}>🗑</Text>
          </TouchableOpacity>
        </View>

        {messagesLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color="#7C9EBF" size="large" />
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.emptyText}>No messages in this session.</Text>
          </View>
        ) : (
          <FlatList
            data={messages}
            keyExtractor={item => item.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.messageList}
          />
        )}

        <View style={styles.continueBar}>
          <TouchableOpacity
            style={styles.continueBarBtn}
            onPress={() => router.replace({
              pathname: "/chat",
              params: { resumeSessionId: selectedSession.id, resumeMood: selectedSession.mood },
            })}
          >
            <Text style={styles.continueBarBtnText}>Continue this conversation 💬</Text>
          </TouchableOpacity>
        </View>
        <DeletePopup />
      </ScreenWrapper>
    );
  }

  // ── Session list ─────────────────────────────────────────────────────────
  return (
    <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8" avoidKeyboard={false}>
      {/* Header — changes based on select mode */}
      {selectMode ? (
        <View style={styles.header}>
          <TouchableOpacity onPress={exitSelectMode}>
            <Text style={styles.backBtn}>✕</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{selectedIds.size} selected</Text>
          <View style={styles.headerRight}>
            <TouchableOpacity onPress={selectAll} style={styles.selectAllBtn}>
              <Text style={styles.selectAllText}>All</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={confirmDeleteMulti}
              disabled={selectedIds.size === 0}
              style={[styles.multiDeleteBtn, selectedIds.size === 0 && styles.multiDeleteBtnDisabled]}
            >
              <Text style={styles.multiDeleteText}>🗑 Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.header}>
          <HamburgerMenu />
          <Text style={styles.headerTitle}>Chat History</Text>
          <View style={{ width: 36 }} />
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color="#7C9EBF" size="large" />
        </View>
      ) : sessions.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyEmoji}>💬</Text>
          <Text style={styles.emptyTitle}>No conversations yet</Text>
          <Text style={styles.emptyText}>
            Your chat history will appear here after your first conversation.
          </Text>
          <TouchableOpacity style={styles.startBtn} onPress={() => router.replace("/chat")}>
            <Text style={styles.startBtnText}>Start Chatting</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {!selectMode && (
            <Text style={styles.longPressHint}>Long press a chat to select multiple</Text>
          )}
          <FlatList
            data={sessions}
            keyExtractor={item => item.id}
            renderItem={renderSessionCard}
            contentContainerStyle={styles.sessionList}
          />
        </>
      )}

      <DeletePopup />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "center", paddingHorizontal: 16, paddingVertical: 14,
    backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#E2E8F0",
  },
  headerTitle: { fontSize: 18, fontWeight: "700", color: "#2D3748" },
  headerSub: { fontSize: 12, color: "#718096", marginTop: 2 },
  headerCenter: { flex: 1, marginHorizontal: 12 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  backBtn: { fontSize: 18, color: "#7C9EBF", fontWeight: "600" },
  longPressHint: {
    fontSize: 12, color: "#A0AEC0", textAlign: "center",
    paddingVertical: 8, backgroundColor: "#F0F4F8",
  },

  // Select mode header buttons
  selectAllBtn: {
    paddingHorizontal: 12, paddingVertical: 6,
    backgroundColor: "#F0F4F8", borderRadius: 8,
    borderWidth: 1, borderColor: "#CBD5E0",
  },
  selectAllText: { fontSize: 13, color: "#4A5568", fontWeight: "600" },
  multiDeleteBtn: {
    paddingHorizontal: 14, paddingVertical: 6,
    backgroundColor: "#FED7D7", borderRadius: 8,
  },
  multiDeleteBtnDisabled: { backgroundColor: "#F0F4F8" },
  multiDeleteText: { fontSize: 13, color: "#E53E3E", fontWeight: "600" },

  // Session list
  sessionList: { padding: 16, gap: 12 },
  sessionCard: {
    backgroundColor: "#fff", borderRadius: 14, padding: 16,
    flexDirection: "row", alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  sessionCardSelected: {
    backgroundColor: "#EBF4FF",
    borderWidth: 1.5, borderColor: "#7C9EBF",
  },

  // Checkbox
  checkbox: {
    width: 22, height: 22, borderRadius: 11,
    borderWidth: 2, borderColor: "#CBD5E0",
    marginRight: 12, justifyContent: "center", alignItems: "center",
    backgroundColor: "#fff",
  },
  checkboxSelected: {
    backgroundColor: "#7C9EBF", borderColor: "#7C9EBF",
  },
  checkmark: { fontSize: 13, color: "#fff", fontWeight: "700" },

  sessionLeft: { marginRight: 12 },
  sessionIcon: { fontSize: 28 },
  sessionInfo: { flex: 1 },
  sessionTitle: { fontSize: 15, fontWeight: "600", color: "#2D3748", marginBottom: 4 },
  sessionMeta: { fontSize: 13, color: "#718096" },
  stressTag: { fontSize: 11, color: "#E57373", fontWeight: "600", marginTop: 4 },

  deleteIconBtn: { padding: 6, marginLeft: 4 },
  deleteIconText: { fontSize: 18 },

  // Message view
  messageList: { padding: 16, gap: 8, paddingBottom: 80 },
  messageRow: { flexDirection: "row", marginBottom: 8 },
  messageRowUser: { justifyContent: "flex-end" },
  messageRowBot: { justifyContent: "flex-start" },
  bubble: { maxWidth: "75%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleUser: { backgroundColor: "#7C9EBF", borderBottomRightRadius: 4 },
  bubbleBot: {
    backgroundColor: "#fff", borderBottomLeftRadius: 4,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  bubbleText: { fontSize: 15, lineHeight: 22 },
  bubbleTextUser: { color: "#fff" },
  bubbleTextBot: { color: "#2D3748" },

  continueBar: {
    paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E2E8F0",
  },
  continueBarBtn: {
    backgroundColor: "#7C9EBF", borderRadius: 12,
    paddingVertical: 13, alignItems: "center",
  },
  continueBarBtnText: { color: "#fff", fontSize: 15, fontWeight: "600" },

  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32 },
  emptyEmoji: { fontSize: 56, marginBottom: 16 },
  emptyTitle: { fontSize: 20, fontWeight: "700", color: "#2D3748", marginBottom: 8 },
  emptyText: { fontSize: 14, color: "#718096", textAlign: "center", lineHeight: 22, marginBottom: 24 },
  startBtn: {
    backgroundColor: "#7C9EBF", borderRadius: 12,
    paddingHorizontal: 24, paddingVertical: 12,
  },
  startBtnText: { color: "#fff", fontSize: 15, fontWeight: "600" },

  // Delete popup
  popupOverlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center", alignItems: "center", padding: 32,
  },
  popupCard: {
    backgroundColor: "#fff", borderRadius: 20,
    padding: 28, alignItems: "center", width: "100%",
    shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 16, elevation: 8,
  },
  popupIconWrap: {
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: "#FFF5F5", justifyContent: "center",
    alignItems: "center", marginBottom: 16,
  },
  popupIcon: { fontSize: 28 },
  popupTitle: {
    fontSize: 17, fontWeight: "700", color: "#2D3748",
    textAlign: "center", marginBottom: 8,
  },
  popupSubtitle: { fontSize: 14, color: "#718096", textAlign: "center", marginBottom: 24 },
  popupButtons: { flexDirection: "row", gap: 12, width: "100%" },
  popupCancelBtn: {
    flex: 1, paddingVertical: 12, borderRadius: 12,
    borderWidth: 1.5, borderColor: "#CBD5E0", alignItems: "center",
  },
  popupCancelText: { fontSize: 15, color: "#4A5568", fontWeight: "600" },
  popupDeleteBtn: {
    flex: 1, paddingVertical: 12, borderRadius: 12,
    backgroundColor: "#E53E3E", alignItems: "center",
  },
  popupDeleteText: { fontSize: 15, color: "#fff", fontWeight: "700" },
});