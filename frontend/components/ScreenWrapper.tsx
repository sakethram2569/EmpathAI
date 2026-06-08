/**
 * ScreenWrapper.tsx
 * Drop-in wrapper for every page in EmpathAI.
 *
 * Solves automatically:
 *   ✅ Android status-bar overlap  (SafeAreaView from safe-area-context)
 *   ✅ iOS / Android keyboard push  (KeyboardAvoidingView)
 *   ✅ Status-bar icon colour       (StatusBar)
 *   ✅ Background colour            (customisable, defaults to #F0F4F8)
 *
 * Usage:
 *   import ScreenWrapper from "../components/ScreenWrapper";
 *
 *   // Basic — dark icons, light background
 *   <ScreenWrapper>...</ScreenWrapper>
 *
 *   // Light icons for dark/coloured hero headers (e.g. onboarding)
 *   <ScreenWrapper statusBarStyle="light-content" statusBarBg="#7C9EBF">
 *     ...
 *   </ScreenWrapper>
 *
 *   // Disable keyboard avoidance on pages that don't need it
 *   <ScreenWrapper avoidKeyboard={false}>...</ScreenWrapper>
 */

import React from "react";
import {
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type StatusBarStyle = "dark-content" | "light-content";

interface ScreenWrapperProps {
  children: React.ReactNode;

  /** Background colour of the screen. Defaults to EmpathAI page bg. */
  bg?: string;

  /** Status-bar icon colour. "dark-content" = dark icons on light bg (default).
   *  "light-content" = white icons on dark / coloured bg. */
  statusBarStyle?: StatusBarStyle;

  /** Colour shown behind the status-bar icons (Android only).
   *  Defaults to same as `bg`. */
  statusBarBg?: string;

  /** Whether to wrap children in a KeyboardAvoidingView.
   *  Defaults to true — safe to leave on for all pages. */
  avoidKeyboard?: boolean;

  /** Extra style applied to the SafeAreaView root. */
  style?: ViewStyle;
}

export default function ScreenWrapper({
  children,
  bg = "#F0F4F8",
  statusBarStyle = "dark-content",
  statusBarBg,
  avoidKeyboard = true,
  style,
}: ScreenWrapperProps) {
  const barBg = statusBarBg ?? bg;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: bg }, style]}
      edges={["top", "left", "right"]} // "bottom" omitted — nav bar handled per-page
    >
      {/* StatusBar is declarative in RN — this controls icon colour + bg on Android */}
      <StatusBar
        barStyle={statusBarStyle}
        backgroundColor={barBg}
        translucent={false}
      />

      {avoidKeyboard ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
        >
          {children}
        </KeyboardAvoidingView>
      ) : (
        children
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
});