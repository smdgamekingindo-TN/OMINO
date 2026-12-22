import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { AudioModule, createAudioPlayer, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import type { CustomRequest, CustomRequestMessage, NearbyRiderMatch } from "@omino/shared";
import { api, mobileStorage } from "@/lib/api";
import { useOmino } from "@/context/OminoContext";

const QUICK_PROMPTS = [
  "Bring medicines from a nearby medical store",
  "Pick up food from a nearby restaurant",
  "Collect or deliver a document or parcel",
  "Buy groceries or fruits from a nearby shop",
];

export default function RequestScreen() {
  const router = useRouter();
  const { user, pincode, checkPincode } = useOmino();
  const [pin, setPin] = useState(pincode);
  const [description, setDescription] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [contactPhone, setContactPhone] = useState(user?.phone ?? "");
  const [coordinates, setCoordinates] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState<CustomRequest[]>([]);
  const [matchedRiders, setMatchedRiders] = useState<NearbyRiderMatch[]>([]);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [chatRequestId, setChatRequestId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<CustomRequestMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatMediaSending, setChatMediaSending] = useState(false);
  const chatPollInFlightRef = useRef<string | null>(null);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);
  const audioPlayerRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);

  useEffect(() => setPin(pincode), [pincode]);
  useEffect(() => () => {
    if (audioRecorder.getStatus().isRecording) void audioRecorder.stop();
    audioPlayerRef.current?.remove();
  }, [audioRecorder]);
  useEffect(() => {
    if (recorderState.isRecording && recorderState.durationMillis >= 120_000) {
      void toggleChatRecording();
    }
  }, [recorderState.isRecording, recorderState.durationMillis]);
  useEffect(() => {
    if (!chatRequestId && recorderState.isRecording) void audioRecorder.stop();
  }, [chatRequestId, recorderState.isRecording, audioRecorder]);
  useEffect(() => { if (user?.phone) setContactPhone(user.phone); }, [user?.phone]);

  const loadRequests = useCallback(async () => {
    if (!user?.id) { setRequests([]); return; }
    try {
      const result = await api.customRequests();
      setRequests(result.requests);
      setChatRequestId(current => current && result.requests.some(item => item.id === current && item.status === "accepted") ? current : null);
    } catch {
      // Keep the last successful list visible during temporary connection failures.
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user) { setRequests([]); return; }
    void loadRequests();
    const timer = setInterval(() => void loadRequests(), 8000);


  return () => clearInterval(timer);
  }, [user?.id, loadRequests]);

  async function sendChatPhoto() {
  if (!chatRequestId || chatMediaSending) return;
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) { setError("Allow photo library access to attach an image."); return; }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 0.85,
  });
  if (result.canceled || !result.assets[0]) return;
  const asset = result.assets[0];
  if (asset.fileSize && asset.fileSize > 8 * 1024 * 1024) {
    setError("Choose an image smaller than 8 MB.");
    return;
  }
  setChatMediaSending(true); setError("");
  try {
    const form = new FormData();
    form.append("file", {
      uri: asset.uri,
      name: asset.fileName ?? "chat-photo.jpg",
      type: asset.mimeType ?? "image/jpeg",
    } as unknown as Blob);
    const uploaded = await api.sendCustomRequestMedia(chatRequestId, form);
    setChatMessages(current => [...current, uploaded.message]);
  } catch (e) {
    setError(e instanceof Error ? e.message : "Could not upload photo");
  } finally { setChatMediaSending(false); }
  }


  async function toggleChatRecording() {
    if (!chatRequestId || chatMediaSending) return;
    try {
      if (recorderState.isRecording) {
        const durationSeconds = Math.min(120, Math.max(1, Math.round(audioRecorder.getStatus().durationMillis / 1000)));
        await audioRecorder.stop();
        const uri = audioRecorder.uri;
        if (!uri) throw new Error("Recording file was not created.");
        const form = new FormData();
        form.append("file", {
          uri,
          name: "voice-message.m4a",
          type: "audio/mp4",
        } as unknown as Blob);
        form.append("durationSeconds", String(durationSeconds));
        setChatMediaSending(true);
        const uploaded = await api.sendCustomRequestMedia(chatRequestId, form);
        setChatMessages(current => [...current, uploaded.message]);
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      } else {
        const permission = await AudioModule.requestRecordingPermissionsAsync();
        if (!permission.granted) throw new Error("Allow microphone access to record a voice message.");
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await audioRecorder.prepareToRecordAsync();
        audioRecorder.record();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record voice message");
      if (audioRecorder.getStatus().isRecording) await audioRecorder.stop().catch(() => undefined);
    } finally {
      setChatMediaSending(false);
    }
  }

  function playChatAudio(message: CustomRequestMessage) {
    if (!message.mediaUrl) return;
    try {
      if (playingMessageId === message.id && audioPlayerRef.current?.playing) {
        audioPlayerRef.current.pause();
        setPlayingMessageId(null);
        return;
      }
      audioPlayerRef.current?.remove();
      const player = createAudioPlayer({
        uri: message.mediaUrl,
        headers: { Authorization: `Bearer ${mobileStorage.getToken() ?? ""}` },
      });
      audioPlayerRef.current = player;
      player.addListener("playbackStatusUpdate", status => {
        if (status.didJustFinish) {
          player.remove();
          if (audioPlayerRef.current === player) audioPlayerRef.current = null;
          setPlayingMessageId(null);
        }
      });
      setPlayingMessageId(message.id);
      player.play();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not play voice message");
    }
  }

  const chatIsActive = requests.some(item => item.id === chatRequestId && item.status === "accepted");
  useEffect(() => {
    if (!user || !chatRequestId || !chatIsActive) {
      setChatMessages([]);
      setChatDraft("");
      return;
    }
    let cancelled = false;
    const loadMessages = async () => {
      if (chatPollInFlightRef.current === chatRequestId) return;
      chatPollInFlightRef.current = chatRequestId;
      try {
        const result = await api.customRequestMessages(chatRequestId);
        if (cancelled) return;
        await api.markCustomRequestMessagesRead(chatRequestId);
        if (!cancelled) setChatMessages(result.messages);
      } catch {
        // Preserve visible messages and retry on the next poll.
      } finally {
        if (chatPollInFlightRef.current === chatRequestId) chatPollInFlightRef.current = null;
      }
    };
    void loadMessages();
    const timer = setInterval(() => void loadMessages(), 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      if (chatPollInFlightRef.current === chatRequestId) chatPollInFlightRef.current = null;
    };
  }, [user?.id, chatRequestId, chatIsActive]);

  async function useCurrentLocation() {
    setLocating(true); setError("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") throw new Error("Allow location access to attach your current location.");
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoordinates({ lat: position.coords.latitude, lng: position.coords.longitude });
      setSuccess("Current location attached to your request.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to get your location");
    } finally { setLocating(false); }
  }

  async function submitRequest() {
    if (!user) { router.push("/orders"); return; }
    const cleanPin = pin.replace(/\D/g, "").slice(0, 6);
    if (description.trim().length < 3) { setError("Describe what you need (at least 3 characters)."); return; }
    if (!/^\d{6}$/.test(cleanPin)) { setError("Enter a valid 6-digit delivery pincode."); return; }
    if (contactPhone.trim().length < 6) { setError("Enter a contact phone number for the rider."); return; }
    setSubmitting(true); setError(""); setSuccess(""); setMatchedRiders([]);
    try {
      if (cleanPin !== pincode) await checkPincode(cleanPin);
      const result = await api.createCustomRequest({
        description: description.trim(), pincode: cleanPin,
        addressLine: addressLine.trim(), contactPhone: contactPhone.trim(),
        ...(coordinates ?? {}),
      });
      setRequests(current => [result.request, ...current.filter(item => item.id !== result.request.id)]);
      setMatchedRiders(result.nearbyRiders ?? []);
      setDescription("");
      setSuccess(result.nearbyRiders.length ? `Request sent to ${result.nearbyRiders.length} nearby rider(s).` : "Request created. We will notify you when a rider is available.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your request");
    } finally { setSubmitting(false); }
  }

  async function sendChatMessage() {
    const message = chatDraft.trim();
    if (!chatRequestId || !message || chatSending) return;
    setChatSending(true); setError("");
    try {
      await api.sendCustomRequestMessage(chatRequestId, message);
      setChatDraft("");
      const result = await api.customRequestMessages(chatRequestId);
      setChatMessages(result.messages);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send chat message");
    } finally { setChatSending(false); }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>OMINO · ON-DEMAND HELP</Text>
          <Text style={styles.title}>Custom Request</Text>
          <Text style={styles.heroText}>Need something that is not in the catalogue? Tell us what to pick up or deliver. We will find nearby riders.</Text>
        </View>
        {!user ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sign in required</Text>
            <Text style={styles.muted}>Sign in to create a custom request and chat with the assigned rider.</Text>
            <Pressable onPress={() => router.push("/orders")} style={styles.primary}><Text style={styles.primaryText}>Sign in / Create account</Text></Pressable>
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>What do you need?</Text>
              <TextInput value={description} onChangeText={setDescription} placeholder="Describe the item, shop, pickup or delivery instructions…" placeholderTextColor="#706D83" style={[styles.input, styles.description]} multiline maxLength={500} textAlignVertical="top" />
              <Text style={styles.counter}>{description.length}/500</Text>
              <Text style={styles.fieldLabel}>Quick prompts</Text>
              <View style={styles.promptList}>{QUICK_PROMPTS.map(prompt => <Pressable key={prompt} onPress={() => setDescription(prompt)} style={styles.prompt}><Text style={styles.promptText}>{prompt}</Text></Pressable>)}</View>
              <Text style={styles.fieldLabel}>Delivery details</Text>
              <TextInput value={pin} onChangeText={value => setPin(value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit pincode" placeholderTextColor="#706D83" keyboardType="number-pad" maxLength={6} style={styles.input} />
              <TextInput value={addressLine} onChangeText={setAddressLine} placeholder="Full delivery / pickup address (optional)" placeholderTextColor="#706D83" style={styles.input} maxLength={200} />
              <TextInput value={contactPhone} onChangeText={setContactPhone} placeholder="Contact phone" placeholderTextColor="#706D83" keyboardType="phone-pad" style={styles.input} maxLength={20} />
              <Pressable onPress={useCurrentLocation} disabled={locating} style={styles.locationButton}><Text style={styles.locationText}>{locating ? "Getting location…" : coordinates ? "✓ Current location attached · Update" : "📍 Attach current location"}</Text></Pressable>
              <Pressable onPress={submitRequest} disabled={submitting || description.trim().length < 3} style={[styles.primary, (submitting || description.trim().length < 3) && styles.disabled]}>
                {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Send custom request</Text>}
              </Pressable>
            </View>
            {!!success && <View style={styles.success}><Text style={styles.successText}>{success}</Text></View>}
            {!!matchedRiders.length && <View style={styles.card}>
              <Text style={styles.cardTitle}>Nearby riders found</Text>
              {matchedRiders.map((rider, index) => <View key={rider.phone + index} style={styles.riderRow}>
                <View style={{ flex: 1 }}><Text style={styles.riderName}>{rider.name}</Text><Text style={styles.muted}>{rider.vehicle} · {rider.distanceKm.toFixed(1)} km away</Text></View>
                <Text style={styles.eta}>{rider.etaMinutes} min</Text>
              </View>)}
            </View>}
            <View style={styles.card}>
              <View style={styles.listHeader}><Text style={styles.cardTitle}>Your requests</Text><Pressable onPress={() => void loadRequests()}><Text style={styles.refresh}>Refresh</Text></Pressable></View>
              {!requests.length ? <Text style={styles.muted}>Your submitted custom requests will appear here.</Text> : requests.map(request => (
                <View key={request.id} style={styles.requestCard}>
                  <View style={styles.requestTop}><Text style={styles.status}>{request.status.replaceAll("_", " ").toUpperCase()}</Text><Text style={styles.muted}>{new Date(request.createdAt).toLocaleString()}</Text></View>
                  <Text style={styles.requestDescription}>{request.description}</Text>
                  <Text style={styles.muted}>PIN {request.pincode} · {request.nearbyRidersCount} nearby rider(s)</Text>
                  {!!request.assignedRiderName && <Text style={styles.riderName}>Rider: {request.assignedRiderName}</Text>}
                  {request.status === "accepted" && <Pressable onPress={() => { setChatMessages([]); setChatRequestId(current => current === request.id ? null : request.id); }} style={styles.chatToggle}><Text style={styles.chatToggleText}>{chatRequestId === request.id ? "Close rider chat" : "Chat with rider"}</Text></Pressable>}
                  {chatRequestId === request.id && request.status === "accepted" && <View style={styles.chatPanel}>
                    <ScrollView style={styles.messages} nestedScrollEnabled>
                      {chatMessages.length === 0 ? <Text style={styles.muted}>Start the conversation with your rider.</Text> : chatMessages.map(message => (
                        <View key={message.id} style={[styles.messageBubble, message.senderRole === "customer" ? styles.ownMessage : styles.otherMessage]}>
                          <Text style={styles.messageSender}>{message.senderRole === "customer" ? "You" : "Rider"}</Text>
                          {message.mediaType === "image" && message.mediaUrl ? <Image source={{ uri: message.mediaUrl, headers: { Authorization: `Bearer ${mobileStorage.getToken() ?? ""}` } }} style={styles.chatImage} resizeMode="contain" /> : null}
                          {message.mediaType === "audio" && message.mediaUrl ? <Pressable onPress={() => playChatAudio(message)} style={styles.audioMessage}><Text style={styles.audioMessageText}>{playingMessageId === message.id ? "Ⅱ Pause voice message" : "▶ Play voice message"}</Text></Pressable> : null}
                          {!!message.message && <Text style={styles.messageText}>{message.message}</Text>}
                          <Text style={styles.messageTime}>{new Date(message.createdAt).toLocaleTimeString()}</Text>
                        </View>
                      ))}
                    </ScrollView>
                    <View style={styles.composer}>
                      <TextInput value={chatDraft} onChangeText={setChatDraft} placeholder="Message your rider…" placeholderTextColor="#706D83" style={[styles.input, styles.chatInput]} multiline maxLength={2000} />
                      <Pressable onPress={() => void sendChatPhoto()} disabled={chatMediaSending || recorderState.isRecording} style={[styles.mediaButton, (chatMediaSending || recorderState.isRecording) && styles.disabled]}><Text style={styles.mediaButtonText}>📷</Text></Pressable>
                      <Pressable onPress={() => void toggleChatRecording()} disabled={chatMediaSending} style={[styles.mediaButton, recorderState.isRecording && styles.recordingButton, chatMediaSending && styles.disabled]}><Text style={styles.mediaButtonText}>{recorderState.isRecording ? "■" : "🎙️"}</Text></Pressable>
                      <Pressable onPress={sendChatMessage} disabled={chatSending || chatMediaSending || !chatDraft.trim()} style={[styles.sendButton, (chatSending || chatMediaSending || !chatDraft.trim()) && styles.disabled]}><Text style={styles.primaryText}>{recorderState.isRecording ? "Recording…" : chatSending ? "…" : "Send"}</Text></Pressable>
                    </View>
                  </View>}
                </View>
              ))}
            </View>
          </>
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F6FC" }, content: { flexGrow: 1, padding: 16, paddingBottom: 150, gap: 14 },
  hero: { backgroundColor: "#6554D9", borderRadius: 18, padding: 20, gap: 8 }, eyebrow: { color: "#6554D9", fontSize: 10, fontWeight: "900", letterSpacing: 1.5 },
  title: { color: "#FFFFFF", fontSize: 27, fontWeight: "900" }, heroText: { color: "#D7D1FF", fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 16, gap: 12, borderWidth: 1, borderColor: "#E8E5F2" },
  cardTitle: { color: "#14181F", fontSize: 16, fontWeight: "900" }, muted: { color: "#706D83", fontSize: 12, lineHeight: 18 },
  input: { backgroundColor: "#F7F6FC", borderWidth: 1, borderColor: "#DDE2E7", borderRadius: 11, padding: 12, color: "#14181F", fontSize: 13 },
  description: { minHeight: 110, textAlignVertical: "top" }, counter: { color: "#7A8491", textAlign: "right", fontSize: 10, marginTop: -8 },
  fieldLabel: { color: "#525C6A", fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: 1 },
  promptList: { gap: 7 }, prompt: { borderWidth: 1, borderColor: "#D7D1FF", backgroundColor: "#EFEDFF", borderRadius: 10, padding: 10 },
  promptText: { color: "#5141C5", fontSize: 12, fontWeight: "700" }, locationButton: { borderWidth: 1, borderColor: "#6554D9", borderRadius: 11, padding: 12, alignItems: "center" },
  locationText: { color: "#6554D9", fontSize: 12, fontWeight: "900" }, primary: { backgroundColor: "#6554D9", borderRadius: 11, padding: 14, alignItems: "center" },
  primaryText: { color: "#FFFFFF", fontWeight: "900", fontSize: 13 }, disabled: { opacity: 0.5 },
  success: { backgroundColor: "#EFEDFF", borderRadius: 12, padding: 12 }, successText: { color: "#5141C5", fontSize: 12, fontWeight: "800" },
  riderRow: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderColor: "#EEF0F2", paddingTop: 10 }, riderName: { color: "#14181F", fontSize: 13, fontWeight: "900" },
  eta: { color: "#6554D9", fontSize: 13, fontWeight: "900" }, listHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  refresh: { color: "#6554D9", fontSize: 12, fontWeight: "900" }, requestCard: { borderTopWidth: 1, borderColor: "#EEF0F2", paddingTop: 12, gap: 7 },
  requestTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }, status: { color: "#6554D9", fontSize: 10, fontWeight: "900" },
  requestDescription: { color: "#14181F", fontSize: 13, lineHeight: 19, fontWeight: "700" }, chatToggle: { borderWidth: 1, borderColor: "#6554D9", borderRadius: 10, padding: 11, alignItems: "center" },
  chatToggleText: { color: "#5141C5", fontWeight: "900", fontSize: 12 }, chatPanel: { backgroundColor: "#F7F6FC", borderRadius: 12, padding: 10, gap: 10 },
  messages: { maxHeight: 230 }, messageBubble: { borderRadius: 10, padding: 9, marginBottom: 7, maxWidth: "92%" },
  ownMessage: { backgroundColor: "#EFEDFF", alignSelf: "flex-end" }, otherMessage: { backgroundColor: "#FFFFFF", alignSelf: "flex-start" },
  messageSender: { color: "#6554D9", fontSize: 10, fontWeight: "900", marginBottom: 3 }, messageText: { color: "#14181F", fontSize: 13, lineHeight: 18 },
  messageTime: { color: "#7A8491", fontSize: 9, marginTop: 4, textAlign: "right" }, chatImage: { width: 220, height: 180, borderRadius: 9, marginBottom: 5 }, audioMessage: { backgroundColor: "#EFEDFF", borderRadius: 9, padding: 10, marginBottom: 5 }, audioMessageText: { color: "#5141C5", fontWeight: "900", fontSize: 12 }, mediaButton: { borderWidth: 1, borderColor: "#DDE2E7", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 11 }, recordingButton: { backgroundColor: "#FEE2E2", borderColor: "#DC2626" }, mediaButtonText: { fontSize: 17 }, composer: { flexDirection: "row", alignItems: "flex-end", gap: 7 },
  chatInput: { flex: 1, minHeight: 42, maxHeight: 100, textAlignVertical: "top" }, sendButton: { backgroundColor: "#6554D9", borderRadius: 10, paddingHorizontal: 15, paddingVertical: 13 },
  error: { color: "#B42318", backgroundColor: "#FEECEB", borderRadius: 10, padding: 12, fontSize: 12 },
});
