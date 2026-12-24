import { PartnerForm } from "../../../../web/src/components/PartnerForm";
import { API_URL } from "@/lib/api";

export const metadata = { title: "Register your store | OMINO" };

export default function RegisterPage() {
  return <PartnerForm role="merchant" base={API_URL} />;
}
