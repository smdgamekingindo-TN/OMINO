// Production API used by the Merchant web and Android Capacitor app.
export const API_URL = process.env.NEXT_PUBLIC_CAPACITOR_BUILD !== "1" ? "/api" : process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "") ||
  "https://omino-balancer.de.deplexo.com";
