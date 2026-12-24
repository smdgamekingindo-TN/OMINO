import { PartnerForm } from "../../../../web/src/components/PartnerForm";
import { API_URL } from "@/lib/api";

export const metadata = { title: "Register as a rider | OMINO" };

export default function RegisterPage() {
  return <PartnerForm role="rider" base={API_URL} />;
}
