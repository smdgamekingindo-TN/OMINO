import { useState } from "react";
import { API_URL } from "@/lib/api";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Animated from "react-native-reanimated";
import { enterPanel, LoadingMark } from "./Motion";
import { PartnerForm } from "./PartnerForm";

export const palette = {
  ink: "#14251A", muted: "#526558", iris: "#0D512A", lavender: "#EAF5E8",
  canvas: "#F5F8F3", divider: "#DDE7DA", field: "#687B6D",
};

type ActionProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
};

export function PartnerButton({ label, onPress, disabled = false, secondary }: ActionProps) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [
        styles.button, secondary && styles.secondary, pressed && styles.pressed, disabled && styles.disabled,
      ]}>
      <Text style={[styles.buttonText, secondary && styles.secondaryText, disabled && styles.disabledText]}>{label}</Text>
    </Pressable>
  );
}

export function PartnerNav<T extends string>({ items, current, onSelect }: {
  items: { id: T; label: string }[];
  current: T;
  onSelect: (id: T) => void;
}) {
  return (
    <View style={styles.nav}>
      {items.map(({ id, label }) => (
        <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: current === id }}
          onPress={() => onSelect(id)} style={({ pressed }) => [
            styles.tab, current === id && styles.selected, pressed && styles.pressed,
          ]}>
          <Text style={[styles.tabText, current === id && styles.secondaryText]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function PartnerLogin({ role, ready, busy, error, email, setEmail, password, setPassword, signIn }: {
  role: "rider" | "merchant";
  ready: boolean;
  busy: boolean;
  error: string;
  email: string;
  setEmail: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  signIn: () => void;
}) {
  const [show, setShow] = useState(false);
  const [authView, setAuthView] = useState<"login" | "register">("login");
  const [resetMode, setResetMode] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  async function resetRequest(action: "forgot" | "reset") {
    if (!email.trim() || resetBusy) return;
    setResetBusy(true);
    setResetMessage("");
    try {
      const response = await fetch(`${API_URL}/${role}/auth/password/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "forgot" ? { email: email.trim() } : {
          email: email.trim(), code: resetCode.trim(), password: newPassword,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Request failed. Please retry.");
      setResetMessage(action === "forgot"
        ? "If this account exists, a reset code has been emailed. Check Inbox and Spam/Junk."
        : "Password updated. You can now sign in.");
      if (action === "reset") { setResetCode(""); setNewPassword(""); }
    } catch (err) {
      setResetMessage(err instanceof Error ? err.message : "Connection failed. Check your internet and retry.");
    } finally { setResetBusy(false); }
  }

  const merchant = role === "merchant";
  const disabled = busy || !email.trim() || !password;
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.login}>
        {!ready ? <LoadingMark label="Restoring your session…" /> : (
          <Animated.View entering={enterPanel} style={styles.panel}>
            <Text style={styles.brand}>OMINO {role.toUpperCase()}</Text>
            <PartnerNav<"login" | "register"> items={[{ id: "login", label: "Sign in" }, { id: "register", label: "Register" }]} current={authView} onSelect={(view) => { setAuthView(view); setResetMode(false); setResetMessage(""); }} />
            {authView === "register" ? <>
              <Text accessibilityRole="header" style={styles.heading}>{merchant ? "Register your store" : "Become a delivery partner"}</Text>
              <PartnerForm role={role} />
              <PartnerButton label="Already registered? Sign in" secondary onPress={() => setAuthView("login")} />
            </> : <>
            <Text accessibilityRole="header" style={styles.heading}>{merchant ? "Merchant" : "Rider"} sign in</Text>
            <Text style={styles.copy}>{merchant ? "Prepare store orders and mark items ready for pickup." : "Manage deliveries and customer requests."}</Text>
            <Text style={styles.label}>Email address</Text>
            <TextInput accessibilityLabel="Email address" value={email} onChangeText={setEmail}
              placeholder={merchant ? "store@example.com" : "rider@example.com"} placeholderTextColor={palette.muted}
              autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" style={styles.input} />
            <Text style={styles.label}>Password</Text>
            <View style={styles.row}>
              <TextInput accessibilityLabel="Password" value={password} onChangeText={setPassword}
                secureTextEntry={!show} autoComplete="current-password" autoCapitalize="none" autoCorrect={false}
                onSubmitEditing={() => { if (!disabled) signIn(); }} style={[styles.input, { flex: 1 }]} />
              <PartnerButton label={show ? "Hide" : "Show"} secondary onPress={() => setShow(!show)} />
            </View>
            {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <PartnerButton label={busy ? "Signing in…" : merchant ? "Sign in to store" : "Sign in"} disabled={disabled} onPress={signIn} />
            <Pressable onPress={() => { setResetMode(!resetMode); setResetMessage(""); }} accessibilityRole="button">
              <Text style={{ color: palette.iris, fontWeight: "700", paddingVertical: 12 }}>
                {resetMode ? "Back to sign in" : "Forgot password?"}
              </Text>
            </Pressable>
            {resetMode && (
              <View style={{ gap: 10 }}>
                <Text style={styles.copy}>Enter your email above to request a six-digit reset code.</Text>
                <PartnerButton label={resetBusy ? "Please wait…" : "Email reset code"} disabled={resetBusy || !email.trim()} secondary onPress={() => resetRequest("forgot")} />
                <TextInput accessibilityLabel="Six-digit reset code" placeholder="6-digit email code" value={resetCode} onChangeText={setResetCode} keyboardType="number-pad" maxLength={6} style={styles.input} />
                <TextInput accessibilityLabel="New password" placeholder="New password (8+ characters)" secureTextEntry value={newPassword} onChangeText={setNewPassword} style={styles.input} />
                <PartnerButton label="Set new password" disabled={resetBusy || resetCode.length !== 6 || newPassword.length < 8} onPress={() => resetRequest("reset")} />
                {!!resetMessage && <Text accessibilityRole="alert" style={styles.copy}>{resetMessage}</Text>}
              </View>
            )}
            </>}
          </Animated.View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.canvas },
  login: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 16 },
  panel: { width: "100%", maxWidth: 480, padding: 18, gap: 12, borderRadius: 22, backgroundColor: "white", borderColor: palette.divider, borderWidth: 1 },
  brand: { alignSelf: "flex-start", backgroundColor: palette.ink, color: "white", fontWeight: "900", letterSpacing: 1, borderRadius: 10, padding: 10, overflow: "hidden" },
  heading: { color: palette.ink, fontSize: 25, fontWeight: "900" },
  copy: { color: palette.muted, fontSize: 14, lineHeight: 20 },
  label: { color: palette.ink, fontSize: 14, fontWeight: "700" },
  input: { minWidth: 0, minHeight: 48, padding: 12, color: palette.ink, fontSize: 16, borderRadius: 12, borderColor: palette.field, borderWidth: 1 },
  row: { flexDirection: "row", gap: 8 },
  error: { color: "#A31131", fontWeight: "600" },
  button: { minHeight: 48, padding: 12, justifyContent: "center", alignItems: "center", borderRadius: 12, backgroundColor: palette.iris },
  buttonText: { color: "white", fontSize: 15, textAlign: "center", fontWeight: "800" },
  secondary: { borderColor: palette.iris, borderWidth: 1, backgroundColor: "white" },
  secondaryText: { color: palette.iris },
  disabled: { backgroundColor: palette.divider },
  disabledText: { color: "#405748" },
  pressed: { transform: [{ scale: 0.97 }] },
  nav: { flexDirection: "row", padding: 8, backgroundColor: "white", borderTopColor: palette.divider, borderTopWidth: 1 },
  tab: { flex: 1, borderRadius: 12, minHeight: 52, padding: 4, justifyContent: "center" },
  selected: { backgroundColor: palette.lavender },
  tabText: { color: palette.muted, fontSize: 13, textAlign: "center", fontWeight: "800" },
});
