import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Pressable,
  Animated,
  Dimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { signOut } from "firebase/auth";
import { auth } from "../firebaseConfig";

const DRAWER_WIDTH = 270;
const SIDE: "left" | "right" = "left"; // Change to "right" if menu icon is on the right

export default function HamburgerMenu() {
  const [visible, setVisible] = useState(false);
  const slideAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const overlayAnim = useRef(new Animated.Value(0)).current;
  const router = useRouter();

  const openMenu = () => {
    setVisible(true);
    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        damping: 20,
        stiffness: 180,
        mass: 0.8,
      }),
      Animated.timing(overlayAnim, {
        toValue: 1,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const closeMenu = (callback?: () => void) => {
    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: SIDE === "left" ? -DRAWER_WIDTH : DRAWER_WIDTH,
        useNativeDriver: true,
        damping: 20,
        stiffness: 180,
        mass: 0.8,
      }),
      Animated.timing(overlayAnim, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setVisible(false);
      callback?.();
    });
  };

  // Set initial position based on side
  useEffect(() => {
    slideAnim.setValue(SIDE === "left" ? -DRAWER_WIDTH : DRAWER_WIDTH);
  }, []);

  const navigate = (path: string) => {
    closeMenu(() => router.replace(path as any));
  };

  const handleLogout = async () => {
    closeMenu(async () => {
      await signOut(auth);
      router.replace("/");
    });
  };

  return (
    <View>
      <TouchableOpacity
        onPress={openMenu}
        style={styles.hamburger}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <View style={styles.line} />
        <View style={styles.line} />
        <View style={styles.lineShort} />
      </TouchableOpacity>

      <Modal transparent visible={visible} animationType="none">
        {/* Dim overlay */}
        <Animated.View
          style={[styles.overlay, { opacity: overlayAnim }]}
          pointerEvents="none"
        />

        {/* Tap-to-close area */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => closeMenu()}
        />

        {/* Sliding drawer */}
        <Animated.View
          style={[
            styles.menu,
            SIDE === "right" && styles.menuRight,
            { transform: [{ translateX: slideAnim }] },
          ]}
        >
          <Pressable onPress={(e) => e.stopPropagation()} style={{ flex: 1 }}>
            <View style={styles.menuHeader}>
              <Text style={styles.menuTitle}>EmpathAI</Text>
              <Text style={styles.menuTagline}>Your companion, always</Text>
            </View>

            <View style={styles.menuItems}>
              <TouchableOpacity style={styles.menuItem} onPress={() => navigate("/onboarding")}>
                <Text style={styles.menuIcon}>🏠</Text>
                <Text style={styles.menuText}>Home</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.menuItem} onPress={() => navigate("/persona")}>
                <Text style={styles.menuIcon}>🎭</Text>
                <Text style={styles.menuText}>My Companion</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.menuItem} onPress={() => navigate("/chat")}>
                <Text style={styles.menuIcon}>💬</Text>
                <Text style={styles.menuText}>Chat</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.menuItem} onPress={() => navigate("/history")}>
                <Text style={styles.menuIcon}>📖</Text>
                <Text style={styles.menuText}>History</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.menuItem} onPress={() => navigate("/diary")}>
                <Text style={styles.menuIcon}>📔</Text>
                <Text style={styles.menuText}>Experience Diary</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.divider} />

            <TouchableOpacity style={styles.menuItem} onPress={handleLogout}>
              <Text style={styles.menuIcon}>🚪</Text>
              <Text style={[styles.menuText, styles.logoutText]}>Logout</Text>
            </TouchableOpacity>
          </Pressable>
        </Animated.View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  hamburger: {
    padding: 4,
    gap: 5,
    justifyContent: "center",
  },
  line: {
    width: 24,
    height: 2.5,
    backgroundColor: "#2D3748",
    borderRadius: 2,
  },
  lineShort: {
    width: 16,
    height: 2.5,
    backgroundColor: "#2D3748",
    borderRadius: 2,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  menu: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: "#fff",
    width: DRAWER_WIDTH,
    paddingTop: 56,
    paddingBottom: 32,
    paddingHorizontal: 24,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 10,
  },
  menuRight: {
    left: undefined,
    right: 0,
  },
  menuHeader: {
    marginBottom: 32,
  },
  menuTitle: {
    fontSize: 24,
    fontWeight: "800",
    color: "#7C9EBF",
    letterSpacing: -0.5,
  },
  menuTagline: {
    fontSize: 12,
    color: "#A0AEC0",
    marginTop: 2,
  },
  menuItems: {
    flex: 1,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    gap: 14,
    borderRadius: 10,
    paddingHorizontal: 4,
  },
  menuIcon: {
    fontSize: 20,
    width: 28,
    textAlign: "center",
  },
  menuText: {
    fontSize: 16,
    color: "#2D3748",
    fontWeight: "500",
  },
  logoutText: {
    color: "#E57373",
  },
  divider: {
    height: 1,
    backgroundColor: "#E2E8F0",
    marginVertical: 12,
  },
});