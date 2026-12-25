import type { ExpoConfig, ConfigContext } from "expo/config";

const variants = {
  client: { name: "OMINO", scheme: "ominoclient", package: "com.omino.client" },
  admin: { name: "OMINO Admin", scheme: "ominoadmin", package: "com.omino.admin" },
  rider: { name: "OMINO Rider", scheme: "ominorider", package: "com.omino.rider" },
  merchant: { name: "OMINO Merchant", scheme: "ominomerchant", package: "com.omino.merchant" },
} as const;

export default ({ config }: ConfigContext): ExpoConfig => {
  const requested = process.env.OMINO_APP_VARIANT ?? "client";
  if (!(requested in variants)) throw new Error(`Unsupported OMINO_APP_VARIANT: ${requested}`);
  const variant = variants[requested as keyof typeof variants];
  let apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "https://omino-balancer.de.deplexo.com";
  while (apiUrl.endsWith("/")) apiUrl = apiUrl.slice(0, -1);
  if (!apiUrl.startsWith("https://")) {
    throw new Error("OMINO release builds must use the deployed HTTPS API.");
  }

  return {
    ...config,
    owner: "ominoservices912",
    name: variant.name,
    icon: `./assets/omino-${requested}.png`,
    // All app variants share one EAS project; keep its registered slug stable.
    slug: "omino-services",
    scheme: variant.scheme,
    plugins: [...(config.plugins ?? []), ["expo-secure-store", { configureAndroidBackup: true }], ["expo-notifications", { defaultChannel: "omino_updates", color: "#B7F36B" }]],
    version: process.env.OMINO_APP_VERSION ?? config.version ?? "1.0.0",
    android: {
      ...config.android,
      package: variant.package,
      icon: `./assets/omino-${requested}.png`,
      adaptiveIcon: {
        foregroundImage: `./assets/omino-${requested}.png`,
        backgroundColor: "#07391C",
      },
      googleServicesFile: "./google-services.json",
      versionCode: Number(process.env.OMINO_ANDROID_VERSION_CODE ?? 1),
    },
    extra: {
      ...config.extra,
      ominoAppVariant: requested,
      publisher: "ArcOrganization",
      apiUrl,
      eas: {
        ...config.extra?.eas,
        projectId: "ff3dc785-cc6b-48ae-a5f3-8569a2ebfad6",
      },
    },
  };
};
