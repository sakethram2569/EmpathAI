import { Stack } from "expo-router";
import { io } from "socket.io-client";
import { useRouter } from "expo-router";
import { useRef, useEffect, useState } from "react";
import { Modal, View, Text, TouchableOpacity, StyleSheet, BackHandler } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { auth } from "../firebaseConfig";

const BACKEND_URL = "http://192.168.0.107:8000";

export default function RootLayout() {
  const router = useRouter();
  const socketRef = useRef<any>(null);
  const [stressAlert, setStressAlert] = useState<{
    visible: boolean;
    label: string;
    openingMsg: string;
  }>({ visible: false, label: "", openingMsg: "" });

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
    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (!user) return;
      if (socketRef.current?.connected) return;

      const socket = io(BACKEND_URL, {
        transports: ["websocket"],
        reconnection: true,
        reconnectionDelay: 3000,
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        console.log("[Layout] Socket connected, registering:", user.uid);
        socket.emit("register_user", { user_id: user.uid });
      });

      socket.on("stress_trigger", (data: any) => {
        console.log("[Layout] Stress trigger received:", data);
        setStressAlert({
          visible: true,
          label: data.stress_label,
          openingMsg: data.opening_message || "",
        });
      });
    });

    return () => {
      unsubscribe();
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