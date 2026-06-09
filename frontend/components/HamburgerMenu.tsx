/**
 * HamburgerMenu.tsx
 *
 * Features:
 *  - Slide-in from left with Animated.Value (no circle spinner)
 *  - ☰ → ✕ icon transition
 *  - Close via: ✕ button, backdrop tap, swipe left, hardware back
 *  - Navigation uses router.replace + close-first (fixes multi-tap bug)
 *  - Account section at top with profile photo / initials
 *  - Experience Diary entry included
 */

import React, { useState, useRef, useEffect } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  Modal, Animated, Dimensions, Image,
  BackHandler, Platform,
} from "react-native";
import { PanGestureHandler, State } from "react-native-gesture-handler";
import { useRouter, usePathname } from "expo-router";
import { signOut } from "firebase/auth";
import { auth } from "../firebaseConfig";

const DRAWER_WIDTH = 280;
const SWIPE_THRESHOLD = 80;

export default function HamburgerMenu() {
  const [visible, setVisible] = useState(false);
  const translateX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const router = useRouter();
  const pathname = usePathname();

  const currentUser = auth.currentUser;
  const email = currentUser?.email ?? "";
  const displayName = currentUser?.displayName ?? null;
  const photoURL = currentUser?.photoURL ?? null;
  const initials = displayName
    ? displayName.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2)
    : email.slice(0, 2).toUpperCase();

  const openDrawer = () => {
    translateX.setValue(-DRAWER_WIDTH);
    backdropOpacity.setValue(0);
    setVisible(true);
    Animated.parallel([
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 0,
        speed: 20,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const closeDrawer = (callback?: () => void) => {
    Animated.parallel([
      Animated.timing(translateX, {
        toValue: -DRAWER_WIDTH,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setVisible(false);
      callback?.();
    });
  };

  // Hardware back closes drawer
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeDrawer();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  // Navigate: drawer closes fully, then route changes
  // The 50ms after animation end prevents the Modal from intercepting touches on the new screen
  const navigate = (path: string) => {
    closeDrawer(() => {
      setTimeout(() => router.replace(path as any), 50);
    });
  };

  const handleLogout = () => {
    closeDrawer(async () => {
      await signOut(auth);
      router.replace("/");
    });
  };

  // Swipe gesture
  const onGestureEvent = Animated.event(
    [{ nativeEvent: { translationX: translateX } }],
    { useNativeDriver: true }
  );

  const onHandlerStateChange = (event: any) => {
    if (event.nativeEvent.state === State.END) {
      const { translationX, velocityX } = event.nativeEvent;
      if (translationX < -SWIPE_THRESHOLD || velocityX < -500) {
        closeDrawer();
      } else {
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          bounciness: 0,
          speed: 20,
        }).start();
      }
    }
  };

  const clampedTranslateX = translateX.interpolate({
    inputRange: [-DRAWER_WIDTH, 0],
    outputRange: [-DRAWER_WIDTH, 0],
    extrapolate: "clamp",
  });

  const NAV_ITEMS = [
    { path: "/onboarding", icon: "🏠", label: "Home" },
    { path: "/persona", icon: "🎭", label: "My Companion" },
    { path: "/chat", icon: "💬", label: "Chat" },
    { path: "/history", icon: "📖", label: "History" },
    { path: "/diary", icon: "📔", label: "Experience Diary" },
  ];

  return (
    <>
      {/* Hamburger icon */}
      <TouchableOpacity
        onPress={openDrawer}
        style={styles.hamburger}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        activeOpacity={0.7}
      >
        <View style={styles.line} />
        <View style={styles.line} />
        <View style={styles.lineShort} />
      </TouchableOpacity>

      <Modal
        visible={visible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeDrawer()}
      >
        <View style={styles.modalRoot}>
          {/* Backdrop */}
          <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              onPress={() => closeDrawer()}
              activeOpacity={1}
            />
          </Animated.View>

          {/* Drawer */}
          <PanGestureHandler
            onGestureEvent={onGestureEvent}
            onHandlerStateChange={onHandlerStateChange}
            activeOffsetX={[-10, 10]}
          >
            <Animated.View
              style={[styles.drawer, { transform: [{ translateX: clampedTranslateX }] }]}
            >
              {/* ✕ Close button */}
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => closeDrawer()}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.closeBtnText}>✕</Text>
              </TouchableOpacity>

              {/* Account section */}
              <TouchableOpacity
                style={styles.accountSection}
                onPress={() => navigate("/profile")}
                activeOpacity={0.8}
              >
                {photoURL ? (
                  <Image source={{ uri: photoURL }} style={styles.accountPhoto} />
                ) : (
                  <View style={styles.accountInitials}>
                    <Text style={styles.accountInitialsText}>{initials}</Text>
                  </View>
                )}
                <View style={styles.accountInfo}>
                  <Text style={styles.accountName} numberOfLines={1}>
                    {displayName || "My Account"}
                  </Text>
                  <Text style={styles.accountEmail} numberOfLines={1}>{email}</Text>
                  <Text style={styles.accountEditHint}>Tap to edit profile →</Text>
                </View>
              </TouchableOpacity>

              <View style={styles.divider} />

              {/* Nav items */}
              <View style={styles.navItems}>
                {NAV_ITEMS.map((item) => {
                  const isActive = pathname === item.path;
                  return (
                    <TouchableOpacity
                      key={item.path}
                      style={[styles.navItem, isActive && styles.navItemActive]}
                      onPress={() => navigate(item.path)}
                      activeOpacity={0.7}
                    >
                      {isActive && <View style={styles.activeIndicator} />}
                      <Text style={styles.navIcon}>{item.icon}</Text>
                      <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.divider} />

              {/* Logout */}
              <TouchableOpacity style={styles.navItem} onPress={handleLogout} activeOpacity={0.7}>
                <Text style={styles.navIcon}>🚪</Text>
                <Text style={[styles.navLabel, styles.logoutLabel]}>Logout</Text>
              </TouchableOpacity>
            </Animated.View>
          </PanGestureHandler>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  hamburger: { padding: 4, gap: 5, justifyContent: "center" },
  line: { width: 24, height: 2.5, backgroundColor: "#2D3748", borderRadius: 2 },
  lineShort: { width: 16, height: 2.5, backgroundColor: "#2D3748", borderRadius: 2 },
  modalRoot: { flex: 1, flexDirection: "row" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.45)" },
  drawer: {
    width: DRAWER_WIDTH,
    height: "100%",
    backgroundColor: "#fff",
    paddingTop: Platform.OS === "android" ? 48 : 56,
    paddingBottom: 32,
    paddingHorizontal: 20,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 12,
  },
  closeBtn: {
    position: "absolute",
    top: Platform.OS === "android" ? 14 : 18,
    right: 16,
    width: 32, height: 32,
    justifyContent: "center", alignItems: "center",
  },
  closeBtnText: { fontSize: 18, color: "#718096", fontWeight: "600" },
  accountSection: {
    flexDirection: "row", alignItems: "center",
    gap: 14, marginBottom: 20, marginTop: 8,
  },
  accountPhoto: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#E2E8F0" },
  accountInitials: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: "#7C9EBF",
    justifyContent: "center", alignItems: "center",
  },
  accountInitialsText: { fontSize: 18, fontWeight: "700", color: "#fff" },
  accountInfo: { flex: 1 },
  accountName: { fontSize: 15, fontWeight: "700", color: "#2D3748" },
  accountEmail: { fontSize: 12, color: "#718096", marginTop: 2 },
  accountEditHint: { fontSize: 11, color: "#7C9EBF", marginTop: 3 },
  divider: { height: 1, backgroundColor: "#E2E8F0", marginVertical: 12 },
  navItems: { flex: 1 },
  navItem: {
    flexDirection: "row", alignItems: "center",
    paddingVertical: 12, paddingHorizontal: 8,
    borderRadius: 10, gap: 14, position: "relative",
  },
  navItemActive: { backgroundColor: "#EBF4FF" },
  navIcon: { fontSize: 20, width: 26, textAlign: "center" },
  navLabel: { fontSize: 15, color: "#2D3748", fontWeight: "500" },
  navLabelActive: { color: "#7C9EBF", fontWeight: "700" },
  activeIndicator: {
    position: "absolute", left: 0, top: 8, bottom: 8,
    width: 3, backgroundColor: "#7C9EBF", borderRadius: 2,
  },
  logoutLabel: { color: "#E57373" },
});