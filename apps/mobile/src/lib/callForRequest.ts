import { Alert, Linking } from "react-native";

export function callForRequest() {
  void Linking.openURL("tel:+917396019603").catch(() =>
    Alert.alert("Couldn’t open the dialer", "Call OMINO at +91 73960 19603 for a custom request.")
  );
}
