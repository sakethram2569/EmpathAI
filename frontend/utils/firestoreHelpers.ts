import { db } from "../firebaseConfig";
import {
  collection, addDoc, getDocs, doc, setDoc, writeBatch, deleteDoc,
  getDoc, query, orderBy, serverTimestamp
} from "firebase/firestore";

export const savePersona = async (userId: string, persona: any) => {
  const ref = doc(db, "users", userId, "persona", "current");
  await setDoc(ref, { ...persona, updatedAt: serverTimestamp() });
};

export const getPersona = async (userId: string) => {
  const ref = doc(db, "users", userId, "persona", "current");
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data() : null;
};

export const saveSession = async (userId: string, sessionData: any) => {
  const ref = collection(db, "users", userId, "sessions");
  const docRef = await addDoc(ref, { ...sessionData, startedAt: serverTimestamp() });
  return docRef.id;
};

export const saveMessage = async (userId: string, sessionId: string, message: any) => {
  const ref = collection(db, "users", userId, "sessions", sessionId, "messages");
  await addDoc(ref, { ...message, timestamp: serverTimestamp() });
};

export const getSessions = async (userId: string) => {
  const ref = collection(db, "users", userId, "sessions");
  const q = query(ref, orderBy("startedAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
};

export const getMessages = async (userId: string, sessionId: string) => {
  const ref = collection(db, "users", userId, "sessions", sessionId, "messages");
  const q = query(ref, orderBy("timestamp", "asc"));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
};

export const deleteSession = async (userId: string, sessionId: string) => {
  // Delete all messages in the subcollection first
  const messagesRef = collection(db, "users", userId, "sessions", sessionId, "messages");
  const snapshot = await getDocs(messagesRef);
  if (!snapshot.empty) {
    const batch = writeBatch(db);
    snapshot.docs.forEach(docSnap => batch.delete(docSnap.ref));
    await batch.commit();
  }
  // Then delete the session document itself
  await deleteDoc(doc(db, "users", userId, "sessions", sessionId));
};