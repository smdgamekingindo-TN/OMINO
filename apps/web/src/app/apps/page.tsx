import { ArrowUpRight, Bike, Download, ShoppingBasket, Store } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "OMINO apps | Shop, deliver or sell" };

// Set this only on the directory deployment. The storefront keeps its own root.
const customerUrl = process.env.OMINO_CUSTOMER_WEB_URL || "/";
const apps = [
  { role: "customer", title: "Customer", Icon: ShoppingBasket, color: "#ceefbb", ink: "#174721",
    text: "Shop for daily essentials, save favourites and follow your delivery.", scheme: "ominoclient", web: customerUrl },
  { role: "rider", title: "Rider", Icon: Bike, color: "#ffdf9c", ink: "#603501",
    text: "See assigned orders, get directions and share delivery updates.", scheme: "ominorider", web: process.env.OMINO_RIDER_WEB_URL || "https://omino-rider.vercel.app" },
  { role: "merchant", title: "Merchant", Icon: Store, color: "#dfd6ff", ink: "#402394",
    text: "Receive orders, prepare items and let riders know when to collect.", scheme: "ominomerchant", web: process.env.OMINO_MERCHANT_WEB_URL || "https://omino-marchant.vercel.app" },
] as const;

export default function AppsPage() {
  return (
    <div className="min-h-screen bg-[#f8f7fc] px-5 pb-16 text-[#191530]">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between py-6">
          <Link href={customerUrl} className="flex items-center gap-2 text-2xl font-black tracking-tight">
            <span className="relative size-8 rounded-full border-[7px] border-[#6554d9]">
              <span className="absolute -right-2 -top-2 size-3 rounded-full bg-lime-400 ring-2 ring-white" />
            </span> OMINO
          </Link>
          <Link href={customerUrl} className="flex items-center gap-1 text-sm font-bold">Shop online <ArrowUpRight size={17}/></Link>
        </header>
        <section className="relative isolate overflow-hidden rounded-[2rem] bg-[#241c4b] px-7 py-12 text-white sm:p-14">
          <div aria-hidden className="absolute -right-28 -top-32 -z-10 size-[480px] rounded-full border-[75px] border-[#6752cf] opacity-30 md:opacity-100">
            <span className="absolute bottom-1 left-3 size-20 rounded-full bg-[#c1f880]" />
          </div>
          <p className="mb-4 text-xs font-black uppercase tracking-[.22em] text-[#c1f880]">OMINO for Android</p>
          <h1 className="max-w-xl text-4xl font-black tracking-tight sm:text-6xl">Shop, deliver or sell<br/>with OMINO.</h1>
          <p className="mt-5 max-w-md text-base leading-7 text-violet-100">Choose your app below. New riders and merchants can register on their own portal.</p>
        </section>
        <main className="omino-stagger mt-6 grid items-start gap-5 md:grid-cols-3">
          {apps.map(({ role, title, text, scheme, web, color, ink, Icon }) => (
            <article key={role} className="rounded-3xl border border-[#e7e4f1] bg-white p-6 shadow-sm">
              <div className="mb-6 flex h-28 items-center justify-center rounded-2xl" style={{ background: color, color: ink }}>
                <Icon size={62} strokeWidth={1.65} aria-hidden />
              </div>
              <h2 className="text-2xl font-black">{title}</h2>
              <p className="mt-2 min-h-20 text-sm leading-6 text-[#635f77]">{text}</p>
              <a className="flex items-center justify-center gap-2 rounded-xl bg-[#5541c4] px-3 py-3 text-sm font-bold text-white hover:bg-[#3e2e9c]"
                href={`${process.env.NEXT_PUBLIC_APP_DIRECTORY ?? ""}/apps/download/${role}`} aria-label={`Download OMINO ${title} for Android`}>
                <Download size={17} /> Download for Android
              </a>
              <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm font-bold text-[#5141c5]">
                <a href={`${scheme}://`}>Open installed app</a>
                {web && <a href={web}>Open web app <ArrowUpRight aria-hidden className="inline-block align-middle" size="1.1em" /></a>}
              </div>
              {role !== "customer" && web && (
                <a className="mt-5 block rounded-xl border border-violet-200 p-3 text-center text-sm font-bold text-violet-800 hover:bg-violet-50"
                  href={web.replace(/\/+$/, "") + "/register"}>
                  {role === "merchant" ? "Register your store" : "Register as a rider"}
                </a>
              )}
            </article>
          ))}
        </main>
        <footer className="mt-7 flex flex-wrap justify-between gap-3 text-xs leading-5 text-[#635f77]">
          <p>Open the downloaded APK to install. If only a GitHub Actions ZIP is available, sign in and extract it first.</p>
          <Link href="/privacy-policy" className="underline">Privacy policy</Link>
        </footer>
      </div>
    </div>
  );
}
