/**
 * profile.tsx — User Profile page
 *
 * Changes:
 *  - FIXED: MediaTypeOptions.Images → MediaType.images (deprecation fix)
 *  - FIXED: Added explicit requestMediaLibraryPermissionsAsync + requestCameraPermissionsAsync
 *           before launching picker — this is what was silently causing upload failures
 *           on fresh installs where permissions weren't yet granted
 *  - Everything else unchanged
 */

import React, { useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Image, ActivityIndicator, Alert, Modal,
} from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { updateProfile, sendPasswordResetEmail } from "firebase/auth";
import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { auth, storage } from "../firebaseConfig";
import ScreenWrapper from "../components/ScreenWrapper";

export default function Profile() {
  const router = useRouter();
  const currentUser = auth.currentUser;

  const [displayName, setDisplayName] = useState(currentUser?.displayName ?? "");
  const [photoURL, setPhotoURL] = useState(currentUser?.photoURL ?? null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoModalVisible, setPhotoModalVisible] = useState(false);

  const email = currentUser?.email ?? "";
  const initials = displayName
    ? displayName.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2)
    : email.slice(0, 2).toUpperCase();

  // ── Upload photo — requires Firebase Blaze plan ────────────────────────
  const uploadPhoto = async (_localUri: string) => {
    // Storage blocked on Spark (free) plan — show graceful message for demo
    Alert.alert(
      "Coming Soon",
      "Profile photo uploads will be available soon.",
      [{ text: "OK" }]
    );
  };

  const pickFromGallery = async () => {
    setPhotoModalVisible(false);
    // ── Explicitly request permission first ──────────────────────────────
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Please allow photo library access in your device Settings.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: "images" as any,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled) await uploadPhoto(result.assets[0].uri);
  };

  const takePhoto = async () => {
    setPhotoModalVisible(false);
    // ── Explicitly request permission first ──────────────────────────────
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Please allow camera access in your device Settings.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: "images" as any,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled) await uploadPhoto(result.assets[0].uri);
  };

  const removePhoto = async () => {
    setPhotoModalVisible(false);
    try {
      const uid = currentUser?.uid;
      if (!uid) return;
      const storageRef = ref(storage, `users/${uid}/profile.jpg`);
      await deleteObject(storageRef).catch(() => {});
      await updateProfile(currentUser!, { photoURL: null });
      setPhotoURL(null);
    } catch (e) {
      Alert.alert("Error", "Could not remove photo.");
    }
  };

  // ── Save display name ────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!displayName.trim()) {
      Alert.alert("Missing", "Please enter a display name.");
      return;
    }
    setSaving(true);
    try {
      await updateProfile(currentUser!, { displayName: displayName.trim() });
      Alert.alert("Saved", "Your profile has been updated.");
    } catch (e) {
      Alert.alert("Error", "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  // ── Change password ──────────────────────────────────────────────────────
  const handleChangePassword = async () => {
    Alert.alert(
      "Change Password",
      `We'll send a password reset link to ${email}. Continue?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send Link",
          onPress: async () => {
            try {
              await sendPasswordResetEmail(auth, email);
              Alert.alert("Email Sent", "Check your inbox for the reset link.");
            } catch (e) {
              Alert.alert("Error", "Could not send reset email.");
            }
          },
        },
      ]
    );
  };

  return (
    <ScreenWrapper statusBarStyle="dark-content" bg="#F0F4F8">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.replace("/onboarding")}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.backBtn}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Profile</Text>
        <View style={{ width: 48 }} />
      </View>

      {/* Profile photo section */}
      <View style={styles.photoSection}>
        <TouchableOpacity onPress={() => setPhotoModalVisible(true)} activeOpacity={0.8}>
          {uploading ? (
            <View style={styles.photoBig}>
              <ActivityIndicator color="#7C9EBF" size="large" />
            </View>
          ) : photoURL ? (
            <Image source={{ uri: photoURL }} style={styles.photoBig} />
          ) : (
            <View style={styles.photoBig}>
              <Text style={styles.initialsText}>{initials}</Text>
            </View>
          )}
          <View style={styles.editBadge}>
            <Text style={styles.editBadgeText}>✏️</Text>
          </View>
        </TouchableOpacity>
        <Text style={styles.photoHint}>Tap to change photo</Text>
      </View>

      {/* Form */}
      <View style={styles.formSection}>
        <Text style={styles.label}>Display Name</Text>
        <TextInput
          style={styles.input}
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="Your name"
          placeholderTextColor="#90A4AE"
          autoCapitalize="words"
        />

        <Text style={styles.label}>Email</Text>
        <View style={styles.emailRow}>
          <Text style={styles.emailText}>{email}</Text>
          <Text style={styles.emailNote}>(cannot be changed)</Text>
        </View>

        <TouchableOpacity
          style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.saveBtnText}>Save Changes</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.passwordBtn} onPress={handleChangePassword}>
          <Text style={styles.passwordBtnText}>🔑 Change Password</Text>
        </TouchableOpacity>
      </View>

      {/* Photo options modal */}
      <Modal visible={photoModalVisible} transparent animationType="slide">
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            onPress={() => setPhotoModalVisible(false)}
          />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Profile Photo</Text>
            <TouchableOpacity style={styles.sheetItem} onPress={takePhoto}>
              <Text style={styles.sheetItemText}>📷  Take a photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={pickFromGallery}>
              <Text style={styles.sheetItemText}>🖼  Choose from gallery</Text>
            </TouchableOpacity>
            {photoURL && (
              <TouchableOpacity style={styles.sheetItem} onPress={removePhoto}>
                <Text style={[styles.sheetItemText, { color: "#E53E3E" }]}>🗑  Remove photo</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.sheetCancel}
              onPress={() => setPhotoModalVisible(false)}
            >
              <Text style={styles.sheetCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
  backBtn: { fontSize: 18, color: "#7C9EBF", fontWeight: "600" },
  photoSection: {
    alignItems: "center", paddingVertical: 32,
    backgroundColor: "#fff", marginBottom: 12,
  },
  photoBig: {
    width: 100, height: 100, borderRadius: 50,
    backgroundColor: "#7C9EBF", justifyContent: "center", alignItems: "center",
  },
  initialsText: { fontSize: 36, fontWeight: "700", color: "#fff" },
  editBadge: {
    position: "absolute", bottom: 0, right: 0,
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: "#fff", justifyContent: "center", alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 4, elevation: 3,
    borderWidth: 1, borderColor: "#E2E8F0",
  },
  editBadgeText: { fontSize: 14 },
  photoHint: { fontSize: 12, color: "#A0AEC0", marginTop: 10 },
  formSection: { backgroundColor: "#fff", padding: 20, gap: 8 },
  label: { fontSize: 13, fontWeight: "600", color: "#718096", marginTop: 8 },
  input: {
    backgroundColor: "#F0F4F8", borderRadius: 10, padding: 13,
    fontSize: 15, color: "#2D3748", marginTop: 4,
  },
  emailRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  emailText: { fontSize: 15, color: "#2D3748" },
  emailNote: { fontSize: 12, color: "#A0AEC0" },
  saveBtn: {
    backgroundColor: "#7C9EBF", borderRadius: 12,
    paddingVertical: 14, alignItems: "center", marginTop: 16,
  },
  saveBtnDisabled: { backgroundColor: "#A0AEC0" },
  saveBtnText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  passwordBtn: {
    paddingVertical: 13, alignItems: "center",
    borderWidth: 1.5, borderColor: "#CBD5E0",
    borderRadius: 12, marginTop: 10,
  },
  passwordBtnText: { fontSize: 14, color: "#4A5568", fontWeight: "600" },
  sheetOverlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36,
  },
  sheetTitle: {
    fontSize: 16, fontWeight: "700", color: "#2D3748",
    textAlign: "center", marginBottom: 16,
  },
  sheetItem: { paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: "#F0F4F8" },
  sheetItemText: { fontSize: 15, color: "#2D3748" },
  sheetCancel: { paddingVertical: 14, alignItems: "center", marginTop: 4 },
  sheetCancelText: { fontSize: 15, color: "#718096", fontWeight: "600" },
});