import { Phone } from "lucide-react";

export default function RequestPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <a href="tel:+917396019603" className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-5 py-4 font-bold text-white">
        <Phone size={20} /> Call for a custom request
      </a>
    </main>
  );
}
