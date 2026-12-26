"use client";

import { api } from "@/lib/api";

import { Bell, Clock, Flame, Heart, Moon, Search, ShoppingCart, Sun, Phone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { formatInr } from "@omino/shared";
import { useOmino } from "./OminoProvider";

const SEARCH_HINTS = [
  'Search "paracetamol"',
  'Search "biryani"',
  'Search "milk"',
  'Search "band-aid"',
  'Search "cold coffee"',
  'Search "atta"',
];

export function WebHeader({
  search = "",
  onSearchChange,
  onOpenPincode,
  onOpenCart,
  onOpenOrders,
  onToggleSaved,
  showSaved = false,
  onResetHome,
}: {
  search?: string;
  onSearchChange?: (value: string) => void;
  onOpenPincode: () => void;
  onOpenCart: () => void;
  onOpenOrders: () => void;
  onToggleSaved?: () => void;
  showSaved?: boolean;
  onResetHome?: () => void;
}) {
  const router = useRouter();
  const {
    cart,
    user,
    orders,
    favorites,
    pincode, serviceability,
    darkMode,
    toggleDarkMode,
    notifications,
    unreadCount,
    notificationsError,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    logout,
  } = useOmino();
  const [hintIdx, setHintIdx] = useState(0);
  const [localSearch, setLocalSearch] = useState(search);
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("omino_recent_searches");
      if (raw) setRecentSearches(JSON.parse(raw));
    } catch {
      // ignore
    }
  }, []);

  const recordSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
      try {
        window.localStorage.setItem("omino_recent_searches", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    setLocalSearch(search);
  }, [search]);

  useEffect(() => {
    const timer = setInterval(() => {
      setHintIdx((i) => (i + 1) % SEARCH_HINTS.length);
    }, 2600);
    return () => clearInterval(timer);
  }, []);

  function handleSearchInput(value: string) {
    setLocalSearch(value);
    onSearchChange?.(value);
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (localSearch.trim()) {
      recordSearch(localSearch);
      if (!onSearchChange) {
        router.push(`/?q=${encodeURIComponent(localSearch.trim())}`);
      }
      setSearchFocused(false);
    }
  }

  return (
    <header className="omino-store-header sticky top-0 z-30 border-b border-[#EEEEEE] bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-3 py-2.5 sm:px-4 xl:flex-row xl:items-center xl:gap-4 xl:py-3">
        <div className="flex items-center justify-between gap-3 xl:justify-start">
          <div className="flex items-center gap-3">
            {onResetHome ? (
              <button
                type="button"
                onClick={() => {
                  onResetHome();
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="flex items-center gap-1.5 text-left"
              >
                <Image src="/customer-192.png" alt="" width={40} height={40} unoptimized priority className="rounded-xl" />
                <span className="omino-wordmark text-xl font-black tracking-tight text-[#00663c] sm:text-2xl">OMINO</span>
              </button>
            ) : (
              <Link href="/" className="flex items-center gap-1.5 text-left">
                <Image src="/customer-192.png" alt="" width={40} height={40} unoptimized priority className="rounded-xl" />
                <span className="omino-wordmark text-xl font-black tracking-tight text-[#00663c] sm:text-2xl">OMINO</span>
              </Link>
            )}

            <div className="hidden h-8 w-px bg-[#EEEEEE] md:block" />

            <button
              type="button"
              onClick={onOpenPincode}
              className="text-left transition hover:opacity-80"
            >
              <div className="text-xs font-extrabold leading-tight text-[#1F1F1F] sm:text-sm">{serviceability?.zoneName || serviceability?.city || "Check area"}</div>
              <div className="text-[11px] text-[#666666] max-[380px]:hidden sm:text-xs">{serviceability?.serviceable ? (serviceability.zoneName ? "Delivery available" : pincode) : "Check location"}</div>
            </button>
          </div>

          <div className="flex items-center gap-1.5 xl:hidden">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle theme"
              className="rounded-xl border border-zinc-200 px-2.5 py-1.5 text-xs"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenOrders}
              className="max-w-[104px] truncate rounded-xl border border-zinc-200 px-2.5 py-1.5 text-xs font-bold text-[#1F1F1F] sm:max-w-none sm:px-3"
            >
              {user ? user.name || "Account" : "Login"}
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="relative w-full xl:min-w-[240px] xl:flex-1"
        >
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-zinc-400">
            <Search aria-hidden className="inline-block align-middle" size="1.1em" />
          </span>
          <input
            ref={searchInputRef}
            type="search"
            value={localSearch}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
            onChange={(e) => handleSearchInput(e.target.value)}
            placeholder={SEARCH_HINTS[hintIdx]}
            className="w-full rounded-xl border border-[#E8E8E8] bg-[#F8F8F8] py-2 pl-9 pr-4 text-sm text-[#1F1F1F] placeholder:text-zinc-500 focus:border-[#00663c] focus:bg-white focus:outline-none md:py-2.5"
          />
          {searchFocused && !localSearch.trim() && (
            <div className="omino-modal-in absolute inset-x-0 top-11 z-40 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xl">
              {recentSearches.length > 0 && (
                <div className="mb-3">
                  <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                    <span>Recent searches</span>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setRecentSearches([]);
                        try {
                          window.localStorage.removeItem("omino_recent_searches");
                        } catch {
                          // ignore
                        }
                      }}
                      className="text-[10px] font-bold text-zinc-400 hover:text-red-500"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {recentSearches.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSearchInput(term);
                          if (!onSearchChange) {
                            router.push(`/?q=${encodeURIComponent(term)}`);
                          }
                          setSearchFocused(false);
                        }}
                        className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-semibold text-zinc-700 hover:border-[#00663c] hover:text-[#00663c]"
                      >
                        <Clock aria-hidden className="inline-block align-middle" size="1.1em" /> {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                Trending searches
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {["Milk", "Paneer", "Atta", "Chips", "Eggs", "Maggi"].map(
                  (term) => (
                    <button
                      key={term}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        recordSearch(term);
                        handleSearchInput(term);
                        if (!onSearchChange) {
                          router.push(`/?q=${encodeURIComponent(term)}`);
                        }
                        setSearchFocused(false);
                      }}
                      className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-semibold text-zinc-700 hover:border-[#00663c] hover:bg-[#ECFDF3] hover:text-[#00663c]"
                    >
                      <Flame aria-hidden className="inline-block align-middle" size="1.1em" /> {term}
                    </button>
                  ),
                )}
              </div>
            </div>
          )}
        </form>

        <div className="hidden items-center gap-2 xl:flex">
          <a
            href="tel:+917396019603"
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-3 py-2 text-xs font-black text-white transition hover:brightness-95"
          >
            <Phone className="h-3.5 w-3.5" /> Call for a custom request</a>
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Notifications"
              className="relative rounded-xl border border-zinc-200 px-2.5 py-2 text-xs transition hover:bg-zinc-100"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-extrabold text-white">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="omino-modal-in absolute right-0 top-11 z-40 w-80 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xl">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                  <span className="text-xs font-extrabold text-[#14181F]">
                    Notifications
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => markAllNotificationsRead().catch(() => undefined)}
                      className="text-[11px] font-bold text-[#0C831F] hover:underline"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
                  {notificationsError && (
                    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-700">
                      <p>{notificationsError}</p>
                      <button type="button" onClick={() => refreshNotifications().catch(() => undefined)} className="mt-1 font-bold underline">
                        Retry notifications
                      </button>
                    </div>
                  )}
                  {notifications.length === 0 ? (
                    <p className="py-6 text-center text-xs text-zinc-500">
                      No notifications yet
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          markNotificationRead(n.id).catch(() => undefined);
                          setNotifOpen(false);
                          if (n.orderId) router.push(`/track/${n.orderId}`);
                        }}
                        className={`w-full rounded-xl border p-2.5 text-left text-xs transition ${
                          n.isRead
                            ? "border-zinc-100 bg-white"
                            : "border-[#BCEAD0] bg-[#ECFDF3]"
                        }`}
                      >
                        <div className="font-bold text-[#14181F]">{n.title}</div>
                        <div className="mt-0.5 text-[11px] text-zinc-600">
                          {n.body}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label="Toggle theme"
            className="rounded-xl border border-zinc-200 px-2.5 py-2 text-xs transition hover:bg-zinc-100"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <Link
            href="/categories"
            className="rounded-xl px-3 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100"
          >
            Categories
          </Link>

          {onToggleSaved ? (
            <button
              type="button"
              onClick={onToggleSaved}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                showSaved
                  ? "border-rose-300 bg-rose-50 text-rose-600"
                  : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              <span className={favorites.length > 0 ? "text-rose-500" : ""}>
                <Heart size={18} fill={favorites.length > 0 ? "currentColor" : "none"} />
              </span>
              <span>Saved ({favorites.length})</span>
            </button>
          ) : (
            <Link
              href="/?saved=1"
              className="flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50"
            >
              <span className={favorites.length > 0 ? "text-rose-500" : ""}>
                <Heart size={18} fill={favorites.length > 0 ? "currentColor" : "none"} />
              </span>
              <span>Saved ({favorites.length})</span>
            </Link>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  onOpenOrders();
                } else {
                  setAccountMenuOpen((v) => !v);
                }
              }}
              className="rounded-xl px-3 py-2 text-sm font-semibold text-[#1F1F1F] hover:bg-zinc-100"
            >
              {user ? `${user.name ? user.name : "Account"} ▾` : "Login"}
            </button>

            {user && accountMenuOpen && (
              <div className="omino-modal-in absolute right-0 top-11 z-40 w-48 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-xl">
                <Link
                  href="/orders"
                  onClick={() => setAccountMenuOpen(false)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  <span>My Orders</span>
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold">
                    {orders.length}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onOpenOrders();
                  }}
                  className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  Quick Track
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    logout();
                  }}
                  className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50"
                >
                  Logout
                </button>
                <button
                  type="button"
                  className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50"
                  onClick={async () => {
                    if (!window.confirm("Sign out of OMINO on all phones and browsers, including this one?")) return;
                    try {
                      await api.logoutEverywhere();
                      setAccountMenuOpen(false);
                      logout();
                    } catch {
                      window.alert("Sign-out could not be confirmed. Check your connection and try again.");
                    }
                  }}
                >
                  Sign out everywhere
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenCart}
            key={cart?.itemCount ?? 0}
            className="omino-pop flex items-center gap-2 rounded-xl bg-[#0C831F] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#096b19] active:scale-95"
          >
            <span><ShoppingCart aria-hidden className="inline-block align-middle" size="1.1em" /></span>
            {(cart?.itemCount ?? 0) > 0 ? (
              <div className="text-left leading-tight">
                <div>
                  {cart?.itemCount} item{cart?.itemCount === 1 ? "" : "s"}
                </div>
                <div className="text-[11px] font-bold">
                  {formatInr(cart?.bill.grandTotalPaise ?? 0)}
                </div>
              </div>
            ) : (
              <span>My Cart</span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
