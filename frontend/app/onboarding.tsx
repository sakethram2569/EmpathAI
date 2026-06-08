import React from "react";
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
} from "react-native";
import { useRouter } from "expo-router";
import HamburgerMenu from "../components/HamburgerMenu";
import ScreenWrapper from "../components/ScreenWrapper";

export default function Onboarding() {
  const router = useRouter();

  return (
    // light-content = white status bar icons (looks good over the blue hero)
    // statusBarBg matches the hero section colour
    // avoidKeyboard={false} — no inputs on this page, no need for it
    <ScreenWrapper
      statusBarStyle="light-content"
      statusBarBg="#7C9EBF"
      bg="#F0F4F8"
      avoidKeyboard={false}
    >
      {/* Header */}
      <View style={styles.header}>
        {/* Hamburger on the LEFT */}
        <HamburgerMenu />
        <Text style={styles.headerTitle}>EmpathAI</Text>
        {/* Empty view to keep title centred */}
        <View style={{ width: 36 }} />
      </View>

      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Hero */}
        <View style={styles.hero}>
          <Text style={styles.heroEmoji}>🤍</Text>
          <Text style={styles.heroTitle}>Someone to Talk To,{"\n"}Anytime</Text>
          <Text style={styles.heroSub}>
            An AI companion that knows when you need it most
          </Text>
        </View>

        {/* What is EmpathAI */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>What is EmpathAI?</Text>
          <Text style={styles.sectionText}>
            EmpathAI is a research project developed at IIT Kharagpur that combines
            real-time physiological stress detection with a personalized AI chatbot.
            When our system detects stress from your body signals, EmpathAI reaches
            out to you — like a friend who notices before you even say a word.
          </Text>
        </View>

        {/* How it works */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>How It Works</Text>
          <View style={styles.stepCard}>
            <Text style={styles.stepNumber}>01</Text>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>Customize Your Companion</Text>
              <Text style={styles.stepDesc}>
                Design your AI companion's personality, communication style, and
                relationship dynamic
              </Text>
            </View>
          </View>
          <View style={styles.stepCard}>
            <Text style={styles.stepNumber}>02</Text>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>We Listen Beyond Words</Text>
              <Text style={styles.stepDesc}>
                Our wearable system reads your physiological signals in real time
                to detect stress
              </Text>
            </View>
          </View>
          <View style={styles.stepCard}>
            <Text style={styles.stepNumber}>03</Text>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>Your Companion Reaches Out</Text>
              <Text style={styles.stepDesc}>
                When stress is detected, EmpathAI proactively initiates a
                conversation with you
              </Text>
            </View>
          </View>
        </View>

        {/* Persona Customization */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Your Persona, Your Rules</Text>
          <Text style={styles.sectionText}>
            You design your AI companion from scratch. Give it a name, personality,
            communication style, and even a photo or emoji to represent it. The more
            you personalize, the more natural the conversation feels.
          </Text>
          <View style={styles.infoBox}>
            <Text style={styles.infoIcon}>✨</Text>
            <Text style={styles.infoText}>
              <Text style={{ fontWeight: "600" }}>AI Polish: </Text>
              When you save your persona, our AI refines your description into a
              more effective prompt. You can preview the polished version, edit it,
              and choose whether to use it or keep your original words.
            </Text>
          </View>
        </View>

        {/* Team */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>The Team</Text>
          <Text style={styles.teamInstitute}>
            Indian Institute of Technology Kharagpur
          </Text>

          <Text style={styles.teamRole}>Under the Guidance of</Text>
          <Text style={styles.teamName}>Prof. Bivas Mitra</Text>

          <Text style={styles.teamRole}>PhD Scholars</Text>
          <Text style={styles.teamName}>Ms. Sudipa Garain</Text>
          <Text style={styles.teamName}>Ms. Tarannum Ara</Text>

          <Text style={styles.teamRole}>Developers</Text>
          <Text style={styles.teamName}>Devanaboyina Saketh Ram</Text>
          <Text style={styles.teamName}>Aryan Sasane</Text>
        </View>

        {/* CTA */}
        <View style={styles.ctaSection}>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={() => router.push("/persona")}
          >
            <Text style={styles.primaryButtonText}>Set Up My Companion 🎭</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => router.push("/chat")}
          >
            <Text style={styles.secondaryButtonText}>Start Chatting 💬</Text>
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  // Header — hamburger LEFT, title centre, spacer RIGHT
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#7C9EBF",
  },
  scroll: { flex: 1 },
  hero: {
    alignItems: "center",
    paddingVertical: 40,
    paddingHorizontal: 24,
    backgroundColor: "#7C9EBF",
  },
  heroEmoji: { fontSize: 48, marginBottom: 12 },
  heroTitle: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#fff",
    textAlign: "center",
    marginBottom: 10,
  },
  heroSub: { fontSize: 15, color: "#E8F0F7", textAlign: "center" },
  section: {
    backgroundColor: "#fff",
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#2D3748",
    marginBottom: 12,
  },
  sectionText: { fontSize: 14, color: "#4A5568", lineHeight: 22 },
  stepCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 16,
    gap: 14,
  },
  stepNumber: {
    fontSize: 22,
    fontWeight: "800",
    color: "#A8D5BA",
    width: 36,
  },
  stepContent: { flex: 1 },
  stepTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#2D3748",
    marginBottom: 4,
  },
  stepDesc: { fontSize: 13, color: "#718096", lineHeight: 20 },
  infoBox: {
    flexDirection: "row",
    backgroundColor: "#F0F4F8",
    borderRadius: 10,
    padding: 14,
    marginTop: 14,
    gap: 10,
    alignItems: "flex-start",
  },
  infoIcon: { fontSize: 18 },
  infoText: { flex: 1, fontSize: 13, color: "#4A5568", lineHeight: 20 },
  teamInstitute: {
    fontSize: 13,
    color: "#7C9EBF",
    fontWeight: "600",
    marginBottom: 16,
  },
  teamRole: {
    fontSize: 12,
    color: "#A0AEC0",
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginTop: 12,
    marginBottom: 4,
  },
  teamName: {
    fontSize: 15,
    color: "#2D3748",
    fontWeight: "500",
    marginBottom: 2,
  },
  ctaSection: { padding: 24, gap: 12 },
  primaryButton: {
    backgroundColor: "#7C9EBF",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
  },
  primaryButtonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  secondaryButton: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#7C9EBF",
  },
  secondaryButtonText: { color: "#7C9EBF", fontSize: 16, fontWeight: "600" },
});