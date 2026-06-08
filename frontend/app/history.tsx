import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, FlatList, TouchableOpacity,
  StyleSheet, SafeAreaView, ActivityIndicator, Alert, Modal
} from "react-native";
import { useRouter } from "expo-router";
import { auth } from "../firebaseConfig";
import { getSessions, getMessages, deleteSession } from "../utils/firestoreHelpers";
import HamburgerMenu from "../components/HamburgerMenu";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type Session = {
  id: string;
  startedAt: any;
  mood: string;
  personaName: string;
  stressTriggered?: boolean;
};

export default function History() {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  // Three-dot menu state
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuSession, setMenuSession] = useState<Session | null>(null);

  useEffect(() => {
    loadSessions();
  }, []);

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

  const openMenu = (session: Session) => {
    setMenuSession(session);
    setMenuVisible(true);
  };

  const handleDelete = (session: Session) => {
    setMenuVisible(false);
    Alert.alert(
      "Delete conversation?",
      "This will permanently delete this chat and all its messages.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const userId = auth.currentUser?.uid;
              if (!userId) return;
              await deleteSession(userId, session.id);
              setSessions(prev => prev.filter(s => s.id !== session.id));
              if (selectedSession?.id === session.id) setSelectedSession(null);
            } catch (e) {
              Alert.alert("Error", "Could not delete conversation.");
            }
          },
        },
      ]
    );
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp) return "Unknown time";
    try {
      const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      return date.toLocaleDateString("en-IN", {
        day: "numeric", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
    } catch {
      return "Unknown time";
    }
  };

  const renderSessionCard = ({ item }: { item: Session }) => (
    // Tapping the card goes directly into chat-continue mode
    <TouchableOpacity
      style={styles.sessionCard}
      onPress={() => router.push({
        pathname: "/chat",
        params: { resumeSessionId: item.id, resumeMood: item.mood },
      })}
    >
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
      {/* Three-dot button */}
      <TouchableOpacity
        style={styles.menuBtn}
        onPress={(e) => { e.stopPropagation(); openMenu(item); }}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        <Text style={styles.menuBtnText}>⋮</Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );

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

  // Session detail — shows history and then user can continue (input at bottom)
  if (selectedSession) {
    return (
      <SafeAreaView style={styles.safe}>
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
            style={styles.menuBtn}
            onPress={() => openMenu(selectedSession)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.menuBtnText}>⋮</Text>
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

        {/* Continue button at the very bottom */}
        <View style={styles.continueBar}>
          <TouchableOpacity
            style={styles.continueBarBtn}
            onPress={() => router.push({
              pathname: "/chat",
              params: { resumeSessionId: selectedSession.id, resumeMood: selectedSession.mood },
            })}
          >
            <Text style={styles.continueBarBtnText}>Continue this conversation 💬</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Session list
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Chat History</Text>
        <HamburgerMenu />
      </View>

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
          <TouchableOpacity style={styles.startBtn} onPress={() => router.push("/chat")}>
            <Text style={styles.startBtnText}>Start Chatting</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={sessions}
          keyExtractor={item => item.id}
          renderItem={renderSessionCard}
          contentContainerStyle={styles.sessionList}
        />
      )}

      {/* Three-dot dropdown modal */}
      <Modal visible={menuVisible} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setMenuVisible(false)}
        >
          <View style={styles.menuCard}>
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => menuSession && handleDelete(menuSession)}
            >
              <Text style={styles.menuItemDelete}>🗑  Delete conversation</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItemCancel} onPress={() => setMenuVisible(false)}>
              <Text style={styles.menuItemCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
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
  headerTitle: { fontSize: 18, fontWeight: "700", color: "#2D3748" },
  headerSub: { fontSize: 12, color: "#718096", marginTop: 2 },
  headerCenter: { flex: 1, marginHorizontal: 12 },
  backBtn: { fontSize: 18, color: "#7C9EBF", fontWeight: "600" },
  sessionList: { padding: 16, gap: 12 },
  sessionCard: {
    backgroundColor: "#fff", borderRadius: 14, padding: 16,
    flexDirection: "row", alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  sessionLeft: { marginRight: 12 },
  sessionIcon: { fontSize: 28 },
  sessionInfo: { flex: 1 },
  sessionTitle: { fontSize: 15, fontWeight: "600", color: "#2D3748", marginBottom: 4 },
  sessionMeta: { fontSize: 13, color: "#718096" },
  stressTag: { fontSize: 11, color: "#E57373", fontWeight: "600", marginTop: 4 },
  menuBtn: {
    padding: 6, marginLeft: 8,
  },
  menuBtnText: { fontSize: 22, color: "#718096", fontWeight: "700" },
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
  startBtn: { backgroundColor: "#7C9EBF", borderRadius: 12, paddingHorizontal: 24, paddingVertical: 12 },
  startBtnText: { color: "#fff", fontSize: 15, fontWeight: "600" },
  // Three-dot modal
  modalOverlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.35)",
    justifyContent: "flex-end",
  },
  menuCard: {
    backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32,
  },
  menuItem: {
    paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#F0F4F8",
  },
  menuItemDelete: { fontSize: 16, color: "#E53E3E" },
  menuItemCancel: { paddingVertical: 14, alignItems: "center" },
  menuItemCancelText: { fontSize: 15, color: "#718096", fontWeight: "600" },
});