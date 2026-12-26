import { Stack } from "expo-router";
import { io } from "socket.io-client";
import { useRouter, usePathname } from "expo-router";
import { useRef, useEffect, useState } from "react";
import { Modal, View, Text, TouchableOpacity, StyleSheet, BackHandler, DeviceEventEmitter } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { auth } from "../firebaseConfig";
import { getPersona } from "../utils/firestoreHelpers";
import { setBackendUrl } from "../utils/backendApi";

// Used only if the user hasn't saved a Stress Backend URL yet on the
// persona screen. Update the default here once if the fallback should
// change, but the real fix is to set it per-device on the persona screen.
const DEFAULT_BACKEND_URL = "http://192.168.0.107:8000";

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const socketRef = useRef<any>(null);
  const [stressAlert, setStressAlert] = useState<{
    visible: boolean;
    label: string;
    openingMsg: string;
  }>({ visible: false, label: "", openingMsg: "" });

  // The stress_trigger handler below is registered once (effect runs with
  // [] deps) and would otherwise only ever see the pathname from that first
  // render. This ref keeps it current as the user navigates.
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  // ── Back button: always go to onboarding, never into stale history ──────
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      router.replace("/onboarding");
      return true; // true = we handled it, suppress default back behaviour
    });
    return () => sub.remove();
  }, []);

  // ── Socket.IO stress trigger ─────────────────────────────────────────────
  useEffect(() => {
    let currentUserId: string | null = null;

    // Pulled out so it can be called both on initial login and whenever
    // the Stress Backend URL changes on the persona screen — tears down
    // any existing connection first, so a URL change takes effect right
    // away instead of needing the app closed and reopened.
    const connectSocket = (backendUrl: string, userId: string) => {
      socketRef.current?.disconnect();
      // The same backend also forwards Groq/ElevenLabs calls (keys stay on the server)
      setBackendUrl(backendUrl);

      const socket = io(backendUrl, {
        transports: ["websocket"],
        reconnection: true,
        // While the backend is unreachable, retry every 60s (capped at
        // 120s backoff) instead of every few seconds — a dead/unreachable
        // server doesn't need to be hammered that often, and it was
        // spamming the console.
        reconnectionDelay: 60000,
        reconnectionDelayMax: 120000,
      });
      socketRef.current = socket;
      console.log("[Layout] Attempting socket connection to:", backendUrl);

      socket.on("connect_error", (err) => {
        console.log("[Layout] Socket connect_error:", err.message);
      });

      socket.on("disconnect", (reason) => {
        console.log("[Layout] Socket disconnected:", reason);
      });

      socket.on("connect", () => {
        console.log("[Layout] Socket connected, registering:", userId);
        socket.emit("register_user", { user_id: userId });
      });

      socket.on("stress_trigger", (data: any) => {
        console.log("[Layout] Stress trigger received:", data);

        if (pathnameRef.current === "/chat") {
          // Already talking, or already navigated in via a previous trigger.
          // Don't interrupt with another popup.
          // (Future: this is where a live stress update could instead be
          // fed into the chat context so the LLM knows the current level,
          // without showing a popup.)
          console.log("[Layout] On chat screen, suppressing popup.");
          return;
        }

        setStressAlert({
          visible: true,
          label: data.stress_label,
          openingMsg: data.opening_message || "",
        });
      });
    };

    const unsubscribeAuth = auth.onAuthStateChanged(async (user) => {
      if (!user) return;
      currentUserId = user.uid;
      if (socketRef.current?.connected) return;

      // Read the backend URL from the persona doc so it can be changed
      // from the app (persona screen) without a rebuild, the same way
      // the GPU Server URL works.
      let backendUrl = DEFAULT_BACKEND_URL;
      try {
        const persona = await getPersona(user.uid);
        if (persona?.stressBackendUrl) {
          backendUrl = persona.stressBackendUrl;
        }
      } catch (e) {
        console.log("[Layout] Could not load stressBackendUrl, using default:", e);
      }

      connectSocket(backendUrl, user.uid);
    });

    // Fired by persona.tsx right after a successful save. Reconnects
    // immediately using the new URL, so the user never has to close and
    // reopen the app (or log out/in) for a URL change to take effect.
    const urlChangeSub = DeviceEventEmitter.addListener(
      "stressBackendUrlChanged",
      (newUrl: string) => {
        if (!currentUserId || !newUrl) return;
        console.log("[Layout] Stress Backend URL changed, reconnecting to:", newUrl);
        connectSocket(newUrl, currentUserId);
      }
    );

    return () => {
      unsubscribeAuth();
      urlChangeSub.remove();
      socketRef.current?.disconnect();
    };
  }, []);

  const handleGoToChat = () => {
    const { openingMsg, label } = stressAlert;
    setStressAlert({ visible: false, label: "", openingMsg: "" });
    router.push({
      pathname: "/chat",
      params: {
        stressOpeningMsg: openingMsg,
        stressLabel: label,
      },
    });
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Stack screenOptions={{ headerShown: false }} />

        <Modal visible={stressAlert.visible} transparent animationType="fade">
          <View style={styles.overlay}>
            <View style={styles.card}>
              <Text style={styles.emoji}>
                {stressAlert.label === "High" ? "🔴" : "🟡"}
              </Text>
              <Text style={styles.title}>
                {stressAlert.label === "High"
                  ? "High stress detected"
                  : "You seem a bit stressed"}
              </Text>
              <Text style={styles.subtitle}>
                Your wearable picked up elevated stress levels. Want to talk?
              </Text>
              <TouchableOpacity style={styles.btn} onPress={handleGoToChat}>
                <Text style={styles.btnText}>Yes, let's talk 💬</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  setStressAlert({ visible: false, label: "", openingMsg: "" })
                }
              >
                <Text style={styles.dismiss}>Not now</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 28,
    margin: 24,
    alignItems: "center",
  },
  emoji: { fontSize: 48, marginBottom: 12 },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: "#2D3748",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 14,
    color: "#718096",
    textAlign: "center",
    marginTop: 8,
    marginBottom: 20,
    lineHeight: 20,
  },
  btn: {
    backgroundColor: "#7C9EBF",
    borderRadius: 12,
    paddingHorizontal: 28,
    paddingVertical: 12,
    marginBottom: 12,
  },
  btnText: { color: "#fff", fontSize: 15, fontWeight: "600" },
  dismiss: { color: "#A0AEC0", fontSize: 14 },
});