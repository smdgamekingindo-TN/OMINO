import { Pressable, Text, View } from "react-native";
import { callForRequest } from "@/lib/callForRequest";

export default function RequestScreen() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Pressable accessibilityRole="button" onPress={callForRequest} style={{ backgroundColor: "#006747", padding: 16, borderRadius: 12 }}>
        <Text style={{ color: "white", fontWeight: "700" }}>Call for a custom request</Text>
      </Pressable>
    </View>
  );
}
