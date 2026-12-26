"use client";
import { DeliveryAreas, type Zone } from "@/components/DeliveryAreas";
import { ShopEditor } from "@/components/ShopEditor";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  type PricingConfig,
  type Bill,
  discountPercent,
  formatInr,
  type PartnerApplication,
  type AdminOrder,
  type Merchant,
  type AdminStats,
  type Banner,
  type Category,
  type DynamicCoupon,
  type OrderStatus,
  type Product,
  type RiderProfile,
  type SupportClaim,
} from "@omino/shared";
import { ProductImport } from "@/components/ProductImport";
import { AdminPhoto, CategoryPhoto, photoUrl } from "@/components/AdminPhoto";
import { API_URL } from "@/lib/api";
import {
  notifyBrowser,
  playChime,
  requestNotificationPermission,
} from "@/lib/sound";

type AdminTab =
  | "areas"
  | "charges"
  | "applications"
  | "orders"
  | "products"
  | "riders"
  | "merchants"
  | "coupons"
  | "claims"
  | "notifications"
  | "shop"
  | "banners"
  | "refunds";

type RefundLedgerRow = {
  id: string;
  userId: string;
  orderId: string | null;
  gatewayOrderId: string;
  gatewayPaymentId: string | null;
  amountPaise: number;
  currency: string;
  purpose: string;
  paymentStatus: string;
  paidAt: string | null;
  refundedAt: string | null;
  walletCreditedAt: string | null;
  gatewayRefundId: string | null;
  gatewayRefundStatus: string | null;
  gatewayRefundAmountPaise: number | null;
  gatewayRefundUpdatedAt: string | null;
  refundReason?: string | null;
  refundAdminName?: string | null;
  refundAdminId?: string | null;
  refundAuditStatus?: string | null;
  refundAuditCreatedAt?: string | null;
  refundAuditUpdatedAt?: string | null;
  customerPhone: string;
  customerName: string | null;
};

type AdminCategory = Omit<Category, "children"> & { imageUrl?: string | null; children?: AdminCategory[] };
const emptyBanner = { title: "", subtitle: "", tint: "#1f4d3a", emoji: "" };

type OverviewPayload = {
  serviceAreas?: {pincode:string;zones?:Zone[] | null}[];
  applications?: PartnerApplication[];
  stats: AdminStats;
  products: Product[];
  orders: AdminOrder[];
  categories: AdminCategory[];
  banners: (Banner & { imageUrl?: string | null })[];
  merchants: Merchant[];
  coupons?: DynamicCoupon[];
  claims?: SupportClaim[];
  riders?: RiderProfile[];
};

const ORDER_STATUSES: OrderStatus[] = [
  "placed",
  "packing",
  "out_for_delivery",
  "delivered",
  "cancelled",
];

export default function AdminPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [showRiderPassword, setShowRiderPassword] = useState(false);
  const [showRiderPasswordConfirm, setShowRiderPasswordConfirm] = useState(false);
  const [riderPasswordConfirm, setRiderPasswordConfirm] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminInfo, setAdminInfo] = useState<{
    email: string;
    name: string;
    role: string;
  } | null>(null);
  const [tab, setTab] = useState<AdminTab>("orders");
  const [navOpen, setNavOpen] = useState(true);

  useEffect(() => {
    function openShortcut() {
      const section = window.location.hash.slice(1);
      if (section === "areas" || section === "charges") {
        setTab(section);
        setNavOpen(false);
      }
    }
    openShortcut();
    window.addEventListener("hashchange", openShortcut);
    return () => window.removeEventListener("hashchange", openShortcut);
  }, []);

  function selectSection(section: AdminTab) {
    setTab(section);
    setNavOpen(false);
    const hash = section === "charges" || section === "areas" ? "#" + section : "";
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + hash);
  }
  const [merchantSearch, setMerchantSearch] = useState("");
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [orderPage, setOrderPage] = useState(0);
  const [orderTotal, setOrderTotal] = useState(0);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const ordersPerPage = 25;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [refunds, setRefunds] = useState<RefundLedgerRow[]>([]);
  const [refundsLoading, setRefundsLoading] = useState(false);
  const [refundsError, setRefundsError] = useState<string | null>(null);
  const [refundSearch, setRefundSearch] = useState("");
  const [refundStatusFilter, setRefundStatusFilter] = useState("all");
  const [reconcilingRefund, setReconcilingRefund] = useState<string | null>(null);
  const [refundReasons, setRefundReasons] = useState<Record<string, string>>({});

  const [prodSearch, setProdSearch] = useState("");
  const [showNewProd, setShowNewProd] = useState(false);
  const [showCategoryCreator, setShowCategoryCreator] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryParentId, setNewCategoryParentId] = useState("");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [newMerchant, setNewMerchant] = useState({ name: "", phone: "", email: "", password: "", confirmPassword: "", address: "" });
  const [showMerchantPassword, setShowMerchantPassword] = useState(false);
  const [showMerchantConfirmPassword, setShowMerchantConfirmPassword] = useState(false);
  const [showMerchantAccessPassword, setShowMerchantAccessPassword] = useState(false);
  const [productMerchantDropdownOpen, setProductMerchantDropdownOpen] = useState(false);
  const [merchantAccess, setMerchantAccess] = useState({ merchantId: "", email: "", password: "" });
  const [merchantAccessBusy, setMerchantAccessBusy] = useState(false);
  const [merchantBusy, setMerchantBusy] = useState(false);
  const [newProd, setNewProd] = useState({
    name: "",
    brand: "Farmcart",
    unit: "500 g",
    emoji: "",
    tint: "#EFEDFF",
    priceRupees: "49",
    mrpRupees: "59",
    merchantId: "",
    categoryId: "",
    imageDataUrl: null as string | null,
  });

  const [photoVersions, setPhotoVersions] = useState<Record<string, number>>({});
  function refreshPhoto(id: string) {
    const version = Date.now();
    setPhotoVersions(previous => ({ ...previous, [id]: version }));
  }
  function savedPhoto(item: { id?: string; imageUrl?: string | null }) {
    const url = item.imageUrl;
    const version = item.id && photoVersions[item.id];
    return version && url?.startsWith("/") ? url + (url.includes("?") ? "&" : "?") + "v=" + version : url;
  }

  const [categoryImage, setCategoryImage] = useState<string>();
  const [bannerBusy, setBannerBusy] = useState(false);
  const [newBanner, setNewBanner] = useState<typeof emptyBanner & {
    id?: string;
    imageUrl?: string | null;
    imageDataUrl?: string;
  }>({
    ...emptyBanner,
  });

  const [broadcast, setBroadcast] = useState({
    title: "",
    body: "",
    userId: "",
  });

  const [newCoupon, setNewCoupon] = useState({
    code: "",
    label: "",
    description: "",
    discountType: "flat" as "flat" | "percent" | "free_delivery",
    discountValueRupees: "40",
    maxDiscountRupees: "60",
    minOrderRupees: "199",
  });

  useEffect(() => {
    try { setDarkMode(window.localStorage.getItem("omino_admin_dark_mode") === "true"); } catch {}
  }, []);
  useEffect(() => {
    try { window.localStorage.setItem("omino_admin_dark_mode", String(darkMode)); } catch {}
  }, [darkMode]);

  const [newRider, setNewRider] = useState({
    name: "",
    phone: "",
    email: "",
    password: "",
    vehicle: "EV Scooter · KA-01-EV-1010",
    pincode: "560034",
  });

  const [editModal, setEditModal] = useState<{
    product: Product;
    priceRupees: string;
    mrpRupees: string;
    discountPct: string;
    isBestseller: boolean;
    isDeal: boolean;
    imageDataUrl?: string | null;
  } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const openEditProductModal = (p: Product) => {
    const price = p.pricePaise / 100;
    const mrp = p.mrpPaise / 100;
    const pct = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
    setEditModal({
      product: p,
      priceRupees: String(price),
      mrpRupees: String(mrp),
      discountPct: String(pct),
      isBestseller: p.isBestseller ?? false,
      isDeal: p.isDeal ?? false,
      imageDataUrl: undefined,
    });
  };

  function downloadSampleProductsXlsx() {
    const categories = (data?.categories ?? []).flatMap(c=>c.children?.length ? c.children : [c]);
    const ws = XLSX.utils.json_to_sheet([
      {name:"Organic Honey",brand:"OMINO Pure",unit:"250 g",priceRupees:149,mrpRupees:199,
        category:categories[0]?.slug ?? "replace-with-category",sku:"HONEY250",image:"honey.jpg",emoji:"🍯",tint:"#FFF8E1"},
      {name:"Organic Honey",brand:"OMINO Pure",unit:"500 g",priceRupees:279,mrpRupees:349,
        category:categories[0]?.slug ?? "replace-with-category",sku:"HONEY500",image:"",emoji:"🍯",tint:"#FFF8E1"},
    ]);
    ws["!cols"] = [26,20,12,16,16,28,18,28,10,12].map(wch=>({wch}));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Products");
    const guide = XLSX.utils.aoa_to_sheet([
      ["Replace both sample rows. Select a real category slug from the Categories tab."],
      ["Price and MRP are in rupees. Example: 49.50. Use up to 500 products and 50 photo rows."],
      ["Choose a ZIP or select photos together with this workbook in Admin."],
      ["Row 2: type a filename in image, e.g. honey.jpg, or use a direct HTTPS image URL."],
      ["Row 3: leave image blank and select HONEY500.jpg to match SKU HONEY500."],
      ["Without SKU or image, name the photo after the product. SKU only matches photos and is not saved."],
      ["Use JPEG, PNG or WebP up to 8 MB each. Do not paste pictures into cells."],
      ["Preview the batch. Add or change photos in the preview before importing."],
    ]);
    guide["!cols"] = [{wch:115}];
    XLSX.utils.book_append_sheet(wb,guide,"Instructions");
    const lookup = XLSX.utils.aoa_to_sheet([["Category","Slug"],...categories.map(c=>[c.name,c.slug])]);
    lookup["!cols"] = [{wch:42},{wch:42}];
    XLSX.utils.book_append_sheet(wb,lookup,"Categories");
    XLSX.writeFile(wb, "omino-products-sample.xlsx");
  }

  function downloadSampleRidersXlsx() {
    const ws = XLSX.utils.json_to_sheet([
      {
        name: "Rahul V.",
        phone: "+91 98450 55667",
        vehicle: "EV Scooter · KA-01-EV-8821",
        pincode: "560034",
      },
      {
        name: "Manoj K.",
        phone: "+91 99001 77880",
        vehicle: "EV Bike · KA-05-EV-3344",
        pincode: "560038",
      },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Riders");
    XLSX.writeFile(wb, "omino-riders-sample.xlsx");
  }

  async function handleBulkRidersUpload(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBulkBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      const ridersList = rows
        .map((r) => ({
          name: String(r.name ?? r.Name ?? "").trim(),
          phone: String(r.phone ?? r.Phone ?? "").trim(),
          vehicle:
            String(r.vehicle ?? r.Vehicle ?? "EV Scooter").trim() ||
            "EV Scooter",
          pincode: String(r.pincode ?? r.Pincode ?? "560034")
            .replace(/\D/g, "")
            .slice(0, 6),
        }))
        .filter(
          (r) =>
            r.name.length >= 2 &&
            r.phone.length >= 6 &&
            r.pincode.length === 6,
        );

      if (ridersList.length === 0) {
        throw new Error(
          "No valid rider rows found (need name, phone, vehicle, 6-digit pincode)",
        );
      }
      const res = await adminFetch<{ createdCount: number }>(
        "/admin/riders/bulk",
        {
          method: "POST",
          body: JSON.stringify({ riders: ridersList }),
        },
      );
      notify(`Registered ${res.createdCount} riders from Excel!`);
      loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Rider Excel import failed");
    } finally {
      setBulkBusy(false);
    }
  }

  const prevOrderCountRef = useRef<number | null>(null);
  const ordersRequestRef = useRef(0);
  const overviewRequestRef = useRef(0);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  const adminFetch = useCallback(
    async <T,>(path: string, init: RequestInit = {}, tokenOverride?: string) => {
      const token = tokenOverride ?? adminToken;
      const res = await fetch(`${API_URL}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.headers ?? {}),
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          try {
            window.sessionStorage.removeItem("omino_admin_token");
          } catch {
            // ignore
          }
          setAdminToken(null);
        }
        throw new Error(json.error ?? `Request failed (${res.status})`);
      }
      return json as T;
    },
    [adminToken],
  );

  const loadOrders = useCallback(async (requestedPage: number) => {
    const requestId = ++ordersRequestRef.current;
    const safeRequestedPage = Math.max(0, Math.floor(requestedPage));
    setOrdersLoading(true);
    try {
      let page = safeRequestedPage;
      let result = await adminFetch<{ orders: AdminOrder[]; total: number; limit: number; offset: number }>(
        `/admin/orders?limit=${ordersPerPage}&offset=${page * ordersPerPage}`,
      );
      if (requestId !== ordersRequestRef.current) return;

      // If orders were deleted while an admin was viewing the last page, load
      // the new last page immediately instead of leaving an empty page visible.
      const lastPage = Math.max(0, Math.ceil(result.total / ordersPerPage) - 1);
      if (page > lastPage) {
        page = lastPage;
        result = await adminFetch<{ orders: AdminOrder[]; total: number; limit: number; offset: number }>(
          `/admin/orders?limit=${ordersPerPage}&offset=${page * ordersPerPage}`,
        );
        if (requestId !== ordersRequestRef.current) return;
      }

      if (prevOrderCountRef.current !== null && result.total > prevOrderCountRef.current) {
        playChime("order");
        notifyBrowser(
          "New OMINO Order!",
          page === 0 && result.orders[0]
            ? `Order #${result.orders[0].id.slice(0, 8)} just arrived.`
            : "A new order just arrived.",
        );
      }
      prevOrderCountRef.current = result.total;
      setOrders(result.orders);
      setOrderTotal(result.total);
      setOrderPage(page);
      setData((previous) =>
        previous
          ? { ...previous, stats: { ...previous.stats, totalOrders: result.total } }
          : previous,
      );
    } catch (err) {
      if (requestId === ordersRequestRef.current) {
        notify(err instanceof Error ? err.message : "Could not load orders");
      }
    } finally {
      if (requestId === ordersRequestRef.current) setOrdersLoading(false);
    }
  }, [adminFetch, notify]);

  const loadRefunds = useCallback(async () => {
    setRefundsLoading(true);
    setRefundsError(null);
    try {
      const result = await adminFetch<{ refunds: RefundLedgerRow[] }>("/admin/payments/refunds");
      setRefunds(result.refunds ?? []);
    } catch (err) {
      setRefundsError(err instanceof Error ? err.message : "Could not load refund ledger");
    } finally {
      setRefundsLoading(false);
    }
  }, [adminFetch]);

  const loadOverview = useCallback(
    async (keyOverride?: string) => {
      const requestId = ++overviewRequestRef.current;
      const requestToken = keyOverride ?? adminToken;
      if (!requestToken) return;
      setLoading(true);
      setError(null);
      try {
        const res = await adminFetch<OverviewPayload>(
          "/admin/overview",
          {},
          requestToken,
        );
        if (requestId !== overviewRequestRef.current) return;
        if (
          prevOrderCountRef.current !== null &&
          res.stats.totalOrders > prevOrderCountRef.current
        ) {
          playChime("order");
          notifyBrowser(
            "New OMINO Order!",
            `Order #${res.orders[0]?.id.slice(0, 8) ?? ""} just arrived.`,
          );
        }
        prevOrderCountRef.current = res.stats.totalOrders;
        setData(res);
        setOrders(res.orders);
        setOrderTotal(res.stats.totalOrders);
        setOrderPage(0);
        const firstSub = res.categories[0]?.children?.[0]?.id ?? "";
        setNewProd((prev) =>
          prev.categoryId ? prev : { ...prev, categoryId: firstSub },
        );
      } catch (err) {
        if (requestId === overviewRequestRef.current) {
          setError(err instanceof Error ? err.message : "Failed to load admin");
        }
      } finally {
        if (requestId === overviewRequestRef.current) setLoading(false);
      }
    },
    [adminFetch, adminToken],
  );

  useEffect(() => {
    if (adminToken && tab === "refunds") void loadRefunds();
  }, [adminToken, tab, loadRefunds]);

  useEffect(() => {
    try {
      const t = window.sessionStorage.getItem("omino_admin_token");
      if (t) {
        setAdminToken(t);
        void adminFetch<{ admin: { email: string; name: string; role: string } | null }>(
          "/admin/auth/me",
          {},
          t,
        )
          .then((res) => {
            if (res.admin) setAdminInfo(res.admin);
            return loadOverview(t);
          })
          .catch(() => {
            setAdminToken(null);
          });
      }
    } catch {
      // ignore
    }
  }, [adminFetch, loadOverview]);

  useEffect(() => {
    // Refresh only the current order page instead of downloading the full overview.
    if (!adminToken || tab !== "orders") return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void loadOrders(orderPage);
    }, 10000);
    return () => clearInterval(timer);
  }, [adminToken, tab, orderPage, loadOrders]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch(`${API_URL}/admin/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error ?? "Invalid email or password");
      }
      try {
        window.sessionStorage.setItem("omino_admin_token", json.token);
      } catch {
        // ignore
      }
      void requestNotificationPermission();
      setAdminToken(json.token);
      setAdminInfo(json.admin);
      setPassword("");
      await loadOverview(json.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    // Invalidate in-flight dashboard and paginated-order requests immediately.
    overviewRequestRef.current += 1;
    ordersRequestRef.current += 1;
    if (adminToken) {
      await fetch(`${API_URL}/admin/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => undefined);
    }
    try {
      window.sessionStorage.removeItem("omino_admin_token");
    } catch {
      // ignore
    }
    setAdminToken(null);
    setAdminInfo(null);
    setData(null);
  }

  const leafCategories = useMemo(() => {
    const list: { id: string; label: string }[] = [];
    for (const parent of data?.categories ?? []) {
      if (!parent.children?.length) list.push({ id: parent.id, label: parent.name });
      for (const child of parent.children ?? []) {
        list.push({ id: child.id, label: `${parent.name} → ${child.name}` });
      }
    }
    return list;
  }, [data?.categories]);

  useEffect(() => {
    if (!leafCategories.length) return;
    setNewProd((current) =>
      leafCategories.some((category) => category.id === current.categoryId)
        ? current
        : { ...current, categoryId: leafCategories[0].id },
    );
  }, [leafCategories]);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    const list = (data?.products ?? []).filter((product) => {
      return !q ||
        product.name.toLowerCase().includes(q) ||
        product.brand.toLowerCase().includes(q) ||
        product.categoryName.toLowerCase().includes(q);
    });
    return list;
  }, [data?.products, prodSearch]);




  async function reviewApplication(application: PartnerApplication, decision: "approve" | "reject") {
    const action = decision === "approve" ? "Approve" : "Reject";
    if (reviewing || !window.confirm(`${action} ${application.role} application for ${application.email}?`)) return;
    setReviewing(true);
    try {
      await adminFetch(`/admin/partner-applications/${application.id}/review`, {
        method: "POST", body: JSON.stringify({ decision }),
      });
      notify(decision === "approve" ? "Partner account activated" : "Application rejected");
      await loadOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Review failed");
    } finally {
      setReviewing(false);
    }
  }

  if (!adminToken) {
    return (
      <div className={`omino-admin-shell flex min-h-screen items-center justify-center p-4 ${darkMode ? "omino-admin-dark bg-[#0B0B14] text-white" : "bg-[#F7F6FC] text-[#14181F]"}`}>
        <style>{'.omino-admin-dark input,.omino-admin-dark select,.omino-admin-dark textarea{background:#171725!important;color:#f4f2ff!important;border-color:#38364b!important}.omino-admin-dark input::placeholder,.omino-admin-dark textarea::placeholder{color:#aaa6bd!important}.omino-admin-dark .bg-white{background:#171725!important}.omino-admin-dark .border-zinc-200,.omino-admin-dark .border-zinc-300{border-color:#38364b!important}.omino-admin-dark .text-zinc-600{color:#f4f2ff!important}.omino-admin-dark .omino-page-enter{background:#0b0b14!important;color:#f4f2ff!important}'}</style>
        <button type="button" onClick={() => setDarkMode((value) => !value)} className="absolute right-4 top-4 rounded-xl border border-zinc-300 px-3 py-2 text-xs font-bold">{darkMode ? "☀ Light mode" : "☾ Dark mode"}</button>
        <div className="w-full max-w-md rounded-2xl border border-[#E8E5F2] bg-white p-6 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="rounded-xl bg-[#17152B] px-3 py-1.5 text-lg font-black tracking-tight text-white">
              om<span className="text-[#6554D9]">ino</span> ADMIN
            </span>
            <span className="rounded-full bg-[#EFEDFF] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#6554D9]">
              Private Console
            </span>
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#14181F]">
            Admin Sign In
          </h1>
          <p className="mt-1 text-xs text-[#706D83]">
            Sign in with your administrator email and password.
          </p>

          <form onSubmit={handleLogin} className="mt-4 space-y-3">
            <input
              required
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@omino.app"
              className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-[#6554D9] focus:outline-none"
            />
            <div className="flex gap-2"><input required type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" className="min-w-0 flex-1 rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm text-[#14181F] focus:border-[#6554D9] focus:outline-none" /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)} className="relative z-10 shrink-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-[#6554D9] active:bg-[#EFEDFF]">{showPassword ? "Hide" : "Show"}</button></div>
            {authError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                {authError}
              </div>
            )}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full rounded-xl bg-[#6554D9] py-2.5 text-sm font-extrabold text-white hover:bg-[#5141C5] disabled:opacity-60"
            >
              {authBusy ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className={`omino-admin-shell min-h-screen ${darkMode ? "omino-admin-dark bg-[#0B0B14] text-white" : "bg-[#F7F6FC] text-[#14181F]"}`}>
        <style>{'.omino-admin-dark input,.omino-admin-dark select,.omino-admin-dark textarea{background:#171725!important;color:#f4f2ff!important;border-color:#38364b!important}.omino-admin-dark input::placeholder,.omino-admin-dark textarea::placeholder{color:#aaa6bd!important}.omino-admin-dark .bg-white{background:#171725!important}.omino-admin-dark .border-zinc-200,.omino-admin-dark .border-zinc-300{border-color:#38364b!important}.omino-admin-dark .text-zinc-600{color:#f4f2ff!important}.omino-admin-dark .omino-page-enter{background:#0b0b14!important;color:#f4f2ff!important}'}</style>
      <header className="sticky top-0 z-30 border-b border-[#E8E5F2] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-[#17152B] px-3 py-1.5 text-lg font-black tracking-tight text-white">
              om<span className="text-[#6554D9]">ino</span> ADMIN
            </span>
            {adminInfo && (
              <span className="hidden text-xs font-bold text-[#706D83] sm:inline-block">
                {adminInfo.name} ({adminInfo.email})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setDarkMode((value) => !value)} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-bold">{darkMode ? "☀ Light" : "☾ Dark"}</button>
            <button
              type="button"
              onClick={() => loadOverview()}
              className="rounded-lg border border-[#6554D9] bg-[#EFEDFF] px-3 py-1.5 text-xs font-extrabold text-[#6554D9]"
            >
              ↻ Refresh
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-bold text-zinc-600 hover:bg-zinc-50"
            >
              Lock
            </button>
            <button type="button" className="text-xs font-bold text-red-800" onClick={async()=>{
              try {
                await adminFetch("/admin/auth/logout-all",{method:"POST"});
                await handleLogout();
              } catch { notify("Could not revoke sessions. Please retry."); }
            }}>Sign out all devices</button>
          </div>
        </div>
      </header>

      <main className="omino-page-enter mx-auto max-w-7xl space-y-6 px-4 py-6">
        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">
            {error}
          </div>
        )}

        {data?.stats && (
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: "Revenue",
                value: formatInr(data.stats.revenuePaise),
              },
              { label: "Total Orders", value: data.stats.totalOrders },
              { label: "Active Orders", value: data.stats.activeOrders },
              { label: "Products", value: data.stats.totalProducts },


            ].map((kpi) => (
              <div
                key={kpi.label}
                className="omino-interactive-card rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs"
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#706D83]">
                  {kpi.label}
                </div>
                <div className="tabular-nums mt-1 text-xl font-black text-[#14181F]">
                  {kpi.value}
                </div>
              </div>
            ))}
          </section>
        )}

        <div className="rounded-2xl border border-[#E8E5F2] bg-white p-3 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-xs font-extrabold text-[#14181F]">Admin navigation</p><p className="mt-0.5 text-[11px] text-[#706D83]">Current section: {tab === "areas" ? "Delivery areas" : tab === "notifications" ? "Broadcasts" : tab.charAt(0).toUpperCase() + tab.slice(1)}</p></div>
            <button type="button" aria-expanded={navOpen} onClick={() => setNavOpen((open) => !open)} className="rounded-xl border border-[#DCD6FF] bg-[#F4F2FF] px-4 py-2 text-xs font-extrabold text-[#5143B8]">{navOpen ? "Hide navigation" : "☰ Navigation"}</button>
          </div>
          <nav aria-label="Delivery settings" className="mt-3 grid grid-cols-2 gap-2">
            {([
              { id: "areas", label: "Delivery areas", hint: "Map & radius" },
              { id: "charges", label: "Charges", hint: "Fees & thresholds" },
            ] as const).map(item => (
              <button key={item.id} type="button" aria-pressed={tab === item.id}
                onClick={() => selectSection(item.id)}
                className={`rounded-xl border px-3 py-3 text-left transition ${tab === item.id
                  ? "border-[#5143B8] bg-[#5143B8] text-white"
                  : "border-[#DCD6FF] bg-[#F4F2FF] text-[#423594]"}`}>
                <span className="block text-sm font-extrabold">{item.label}</span>
                <span className="mt-0.5 block text-xs">{item.hint}</span>
              </button>
            ))}
          </nav>
          {navOpen && <nav aria-label="Admin sections" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {([
              { id: "orders", label: `Orders (${orderTotal})` },
              { id: "products", label: `Products (${data?.products.length ?? 0})` },
              { id: "applications", label: `Applications (${data?.applications?.length ?? 0})` },
              { id: "merchants", label: `Merchants (${data?.merchants.length ?? 0})` },
              { id: "riders", label: `Riders (${data?.riders?.length ?? 0})` },
              { id: "coupons", label: `Coupons (${data?.coupons?.length ?? 0})` },
              { id: "claims", label: `Claims (${data?.claims?.filter((c) => c.status === "open").length ?? 0})` },
              { id: "notifications", label: "Broadcasts" },
              { id: "shop", label: "Shop homepage" },
              { id: "banners", label: `Banners (${data?.banners.length ?? 0})` },
              { id: "refunds", label: `Refunds (${refunds.length})` },
            ] as const).map((item) => <button key={item.id} type="button" onClick={() => selectSection(item.id)} className={`rounded-xl px-3 py-3 text-left text-xs font-extrabold transition ${tab === item.id ? "bg-[#6554D9] text-white shadow-xs" : "border border-[#E8E5F2] bg-white text-[#706D83] hover:bg-[#F8F7FF]"}`}>{item.label}</button>)}
          </nav>}
        </div>

        {loading && !data ? (
          <div className="h-64 animate-pulse rounded-2xl bg-zinc-200" />
        ) : tab === "applications" ? (
          <section className="space-y-3">
            <h2 className="text-xl font-black">Partner applications</h2>
            <p className="text-sm">Verify the identity and contact details before approving access. Rejecting deletes the application.</p>
            {!data?.applications?.length && <p className="rounded-xl bg-white p-5">No applications waiting for review.</p>}
            {data?.applications?.map(item => (
              <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-violet-100 bg-white p-5">
                <div className="min-w-0 space-y-1 text-sm break-words">
                  <p className="text-xs font-bold uppercase text-violet-700">{item.role} · {new Date(item.createdAt).toLocaleDateString()}</p>
                  <h3 className="text-lg font-bold">{item.name}</h3>
                  <p>{item.email} · {item.phone}</p>
                  <p>{item.details}</p>
                </div>
                <div className="flex gap-2">
                  <button disabled={reviewing} onClick={() => reviewApplication(item, "reject")} className="rounded-xl border px-4 py-2 font-bold text-red-700">Reject</button>
                  <button disabled={reviewing} onClick={() => reviewApplication(item, "approve")} className="rounded-xl bg-violet-700 px-4 py-2 font-bold text-white">Approve</button>
                </div>
              </article>
            ))}
          </section>
        ) : tab === "orders" ? (
          <section className="space-y-3">
            {orders.length === 0 ? (
              <div className="rounded-2xl border border-[#E8E5F2] bg-white p-10 text-center text-sm text-[#706D83]">
                No orders yet.
              </div>
            ) : (
              orders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-extrabold text-[#6554D9]">
                        #{order.id.slice(0, 8)} ·{" "}
                        {order.status.replaceAll("_", " ").toUpperCase()}
                      </div>
                      <div className="mt-0.5 text-sm font-extrabold text-[#14181F]">
                        {order.address.pincode} · {order.address.city}
                      </div>
                      <div className="text-xs text-[#706D83]">
                        {order.address.label}: {order.address.line1},{" "}
                        {order.address.pincode} ·{" "}
                        {order.paymentMethod.toUpperCase()} (
                        {order.paymentStatus})
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="tabular-nums text-base font-black text-[#14181F]">
                        {formatInr(order.bill.grandTotalPaise)}
                      </div>
                      <div className="text-[11px] text-[#706D83]">
                        {order.items.length} item
                        {order.items.length === 1 ? "" : "s"}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-zinc-100 pt-3">
                    {ORDER_STATUSES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/orders/${order.id}/status`, {
                            method: "PATCH",
                            body: JSON.stringify({ status: st }),
                          });
                          notify(`Order #${order.id.slice(0, 8)} → ${st}`);
                          void loadOrders(orderPage);
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          order.status === st
                            ? "border-[#6554D9] bg-[#6554D9] text-white"
                            : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                        }`}
                      >
                        {st.replaceAll("_", " ")}
                      </button>
                    ))}
                    {(data?.riders?.length ?? 0) > 0 && (
                      <select
                        defaultValue=""
                        onChange={async (e) => {
                          const riderId = e.target.value || null;
                          await adminFetch(
                            `/admin/orders/${order.id}/assign-rider`,
                            {
                              method: "PATCH",
                              body: JSON.stringify({ riderId }),
                            },
                          );
                          notify(`Updated rider for #${order.id.slice(0, 8)}`);
                          void loadOrders(orderPage);
                        }}
                        className="ml-auto rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#14181F]"
                      >
                        <option value="">
                          Rider: {order.tracking?.rider.name ?? "Auto"}
                        </option>
                        {(data?.riders ?? [])
                          .filter((r) => r.isActive)
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              Assign {r.name} ({r.pincode})
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                </div>
              ))
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E5F2] bg-white px-4 py-3">
              <div className="text-xs font-semibold text-[#706D83]" aria-live="polite">
                {orderTotal === 0 ? "No orders" : `Showing ${orderPage * ordersPerPage + 1}–${Math.min((orderPage + 1) * ordersPerPage, orderTotal)} of ${orderTotal} orders`}
                {ordersLoading ? " · Updating…" : ""}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" disabled={orderPage === 0 || ordersLoading} onClick={() => void loadOrders(orderPage - 1)} className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-bold text-[#14181F] disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
                <span className="min-w-16 text-center text-xs font-bold text-[#706D83]">Page {orderTotal === 0 ? 0 : orderPage + 1} / {Math.max(1, Math.ceil(orderTotal / ordersPerPage))}</span>
                <button type="button" disabled={(orderPage + 1) * ordersPerPage >= orderTotal || ordersLoading} onClick={() => void loadOrders(orderPage + 1)} className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-bold text-[#14181F] disabled:cursor-not-allowed disabled:opacity-40">Next</button>
              </div>
            </div>
          </section>
        ) : tab === "merchants" ? (
          <section className="space-y-4">
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (newMerchant.password !== newMerchant.confirmPassword) { notify("Passwords do not match"); return; }
              setMerchantBusy(true);
              try {
                const { confirmPassword, ...merchantPayload } = newMerchant;
                await adminFetch("/admin/merchants", { method: "POST", body: JSON.stringify(merchantPayload) });
                setNewMerchant({ name: "", phone: "", email: "", password: "", confirmPassword: "", address: "" });
                setShowMerchantPassword(false); setShowMerchantConfirmPassword(false);
                notify("Merchant added"); await loadOverview();
              } catch (err) { notify(err instanceof Error ? err.message : "Could not add merchant"); }
              finally { setMerchantBusy(false); }
            }} className="grid gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><h2 className="text-sm font-extrabold text-[#14181F]">Merchants</h2><p className="mt-1 text-xs text-[#706D83]">Add stores here, set their login credentials, then assign products to them.</p></div>
              <input required value={newMerchant.name} onChange={(e) => setNewMerchant((m) => ({ ...m, name: e.target.value }))} placeholder="Merchant name" className="rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
              <input value={newMerchant.phone} onChange={(e) => setNewMerchant((m) => ({ ...m, phone: e.target.value }))} placeholder="Contact phone" className="rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
              <input required type="email" value={newMerchant.email} onChange={(e) => setNewMerchant((m) => ({ ...m, email: e.target.value }))} placeholder="Merchant login email" className="rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
              <div className="relative"><input required type={showMerchantPassword ? "text" : "password"} minLength={10} value={newMerchant.password} onChange={(e) => setNewMerchant((m) => ({ ...m, password: e.target.value }))} placeholder="Password (10+ characters)" className="w-full rounded-xl border border-zinc-200 px-3 py-2 pr-16 text-xs" /><button type="button" onClick={() => setShowMerchantPassword((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-[10px] font-bold text-[#5143B8]">{showMerchantPassword ? "Hide" : "Show"}</button></div>
              <div className="relative"><input required type={showMerchantConfirmPassword ? "text" : "password"} minLength={10} value={newMerchant.confirmPassword} onChange={(e) => setNewMerchant((m) => ({ ...m, confirmPassword: e.target.value }))} placeholder="Confirm password" className="w-full rounded-xl border border-zinc-200 px-3 py-2 pr-16 text-xs" /><button type="button" onClick={() => setShowMerchantConfirmPassword((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-[10px] font-bold text-[#5143B8]">{showMerchantConfirmPassword ? "Hide" : "Show"}</button></div>
              <input value={newMerchant.address} onChange={(e) => setNewMerchant((m) => ({ ...m, address: e.target.value }))} placeholder="Address (optional)" className="rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
              <button disabled={merchantBusy || newMerchant.password.length < 10 || newMerchant.password !== newMerchant.confirmPassword} className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50">{merchantBusy ? "Saving…" : "+ Add Merchant"}</button>
              <div className="sm:col-span-2 space-y-2">
                <p className="text-[11px] font-extrabold text-[#706D83]">Existing stores · select one to set or reset its login</p>
                <div className="flex flex-wrap gap-2">{(data?.merchants ?? []).map((merchant) => <button type="button" key={merchant.id} onClick={() => setMerchantAccess({ merchantId: merchant.id, email: merchant.email ?? "", password: "" })} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${merchantAccess.merchantId === merchant.id ? "bg-[#6554D9] text-white" : "bg-[#F4F2FF] text-[#5143B8]"}`}>{merchant.name}{merchant.email ? ` · ${merchant.email}` : " · Login not set"}</button>)}</div>
              </div>
              {merchantAccess.merchantId && <div className="sm:col-span-2 grid gap-2 rounded-xl border border-[#DCD6FF] bg-[#F8F7FF] p-3 sm:grid-cols-2">
                <p className="sm:col-span-2 text-xs font-extrabold text-[#5143B8]">Set login credentials for selected store</p>
                <input type="email" value={merchantAccess.email} onChange={(event) => setMerchantAccess((current) => ({ ...current, email: event.target.value }))} placeholder="Login email" className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs" />
                <div className="relative"><input type={showMerchantAccessPassword ? "text" : "password"} minLength={10} value={merchantAccess.password} onChange={(event) => setMerchantAccess((current) => ({ ...current, password: event.target.value }))} placeholder="New password (10+ characters)" className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 pr-16 text-xs" /><button type="button" onClick={() => setShowMerchantAccessPassword((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-[10px] font-bold text-[#5143B8]">{showMerchantAccessPassword ? "Hide" : "Show"}</button></div>
                <button type="button" disabled={merchantAccessBusy || !/^\\S+@\\S+\\.\\S+$/.test(merchantAccess.email) || merchantAccess.password.length < 10} onClick={async () => { setMerchantAccessBusy(true); try { await adminFetch(`/admin/merchants/${merchantAccess.merchantId}/credentials`, { method: "PATCH", body: JSON.stringify({ email: merchantAccess.email, password: merchantAccess.password }) }); notify("Merchant login credentials saved"); setMerchantAccess((current) => ({ ...current, password: "" })); await loadOverview(); } catch (err) { notify(err instanceof Error ? err.message : "Could not save merchant login"); } finally { setMerchantAccessBusy(false); } }} className="rounded-xl bg-[#5143B8] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50">{merchantAccessBusy ? "Saving…" : "Save merchant login"}</button>
              </div>}
            </form>
            <div className="rounded-2xl border border-[#E8E5F2] bg-white p-4">
              <h2 className="text-sm font-extrabold text-[#14181F]">Registered merchants</h2>
              <input type="search" value={merchantSearch} onChange={(event) => setMerchantSearch(event.target.value)} placeholder="Search merchant name, email or phone..." className="mt-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-[#6554D9]" />
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(data?.merchants ?? []).filter((merchant) => { const query = merchantSearch.trim().toLowerCase(); return !query || [merchant.name, merchant.email ?? "", merchant.phone ?? ""].some((value) => value.toLowerCase().includes(query)); }).map((merchant) => <div key={merchant.id} className="rounded-xl border border-[#E8E5F2] p-3"><div className="text-sm font-extrabold text-[#14181F]">{merchant.name}</div><div className="mt-1 text-[11px] text-[#706D83]">{merchant.email || "No login email"} · {merchant.phone || "No phone"}</div><span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${merchant.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"}`}>{merchant.isActive ? "Active" : "Inactive"}</span></div>)}
              </div>
            </div>
          </section>
        ) : tab === "products" ? (
          <section className="space-y-4">

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex w-full flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={prodSearch}
                  onChange={(e) => setProdSearch(e.target.value)}
                  placeholder="Search products by name, brand, or category..."
                  className="w-full min-w-[220px] max-w-md flex-1 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-[#6554D9] focus:outline-none"
                />
                </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={downloadSampleProductsXlsx}
                  className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold text-[#14181F] hover:bg-zinc-50"
                >
                  ⬇ Sample Excel
                </button>
                <ProductImport categories={(data?.categories ?? []).flatMap(c => c.children?.length ? c.children : [c])}
                  products={data?.products ?? []} save={adminFetch} refresh={() => loadOverview()} />
                <button
                  type="button"
                  onClick={() => setShowNewProd((v) => !v)}
                  className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white"
                >
                  {showNewProd ? "Cancel" : "+ Add Product"}
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E8E5F2] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-sm font-extrabold text-[#14181F]">Categories</h2><p className="mt-1 text-xs text-[#706D83]">Create main categories and nested subcategories for products.</p></div>
                <button type="button" onClick={() => setShowCategoryCreator((value) => !value)} className="rounded-xl border border-[#6554D9] bg-[#EFEDFF] px-3 py-2 text-xs font-extrabold text-[#5143B8]">{showCategoryCreator ? "Close" : "+ Create Category"}</button>
              </div>
              {showCategoryCreator && <form onSubmit={async (event) => {
                event.preventDefault();
                const name = newCategoryName.trim();
                if (name.length < 2) { notify("Category name must contain at least 2 characters."); return; }
                setCategoryBusy(true);
                try {
                  await adminFetch("/admin/categories", { method: "POST", body: JSON.stringify({ name, imageDataUrl: categoryImage, parentId: newCategoryParentId || null, tint: "#EFEDFF" }) });
                  setNewCategoryName("");
                  setCategoryImage(undefined);
                  await loadOverview();
                  notify(newCategoryParentId ? "Subcategory created." : "Main category created. You can now add subcategories.");
                } catch (err) { notify(err instanceof Error ? err.message : "Could not create category"); }
                finally { setCategoryBusy(false); }
              }} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input required minLength={2} maxLength={60} value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} placeholder="Category name (e.g. Dairy)" className="rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
                <select value={newCategoryParentId} onChange={(event) => setNewCategoryParentId(event.target.value)} className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"><option value="">Main category (no parent)</option>{(data?.categories ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
                <button type="submit" disabled={categoryBusy || newCategoryName.trim().length < 2} className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50">{categoryBusy ? "Creating…" : "Create"}</button>
                <div className="sm:col-span-3"><AdminPhoto label="category photo" value={categoryImage} onChange={setCategoryImage} disabled={categoryBusy} /></div>
              </form>}
              <div className="mt-3 grid gap-2 lg:grid-cols-2">
                {data?.categories.flatMap(parent => [parent, ...(parent.children ?? [])].map(category => (
                  <CategoryPhoto key={category.id} name={category === parent ? parent.name : parent.name + " → " + category.name}
                    current={savedPhoto(category)} save={async imageDataUrl => {
                      await adminFetch(`/admin/categories/${category.id}`, { method: "PATCH", body: JSON.stringify({ imageDataUrl }) });
                      refreshPhoto(category.id);
                      await loadOverview();
                      notify("Category photo saved.");
                    }} />
                )))}
                {!(data?.categories ?? []).length && <p className="text-xs text-[#706D83]">No categories yet. Create your first main category.</p>}</div>
            </div>

            {showNewProd && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newProd.merchantId) { notify("Choose an active merchant."); return; }
                  if (!newProd.categoryId || !leafCategories.some((category) => category.id === newProd.categoryId)) { notify("Choose a valid product category."); return; }
                  const pricePaise = Math.round(Number(newProd.priceRupees) * 100);
                  const mrpPaise = Math.round(Number(newProd.mrpRupees) * 100);
                  if (!Number.isFinite(pricePaise) || pricePaise < 100 || !Number.isFinite(mrpPaise) || mrpPaise < 100) { notify("Price and MRP must each be at least ₹1."); return; }
                  try {
                  await adminFetch("/admin/products", {
                    method: "POST",
                    body: JSON.stringify({
                      name: newProd.name,
                      brand: newProd.brand,
                      unit: newProd.unit,
                      emoji: newProd.emoji.trim() || undefined,
                      tint: newProd.tint,
                      pricePaise,
                      mrpPaise,
                      merchantId: newProd.merchantId,
                      categoryId: newProd.categoryId,
                      imageDataUrl: newProd.imageDataUrl,
                    }),
                  });
                  setShowNewProd(false);
                  setNewProd((p) => ({ ...p, name: "", imageDataUrl: null }));
                  notify("Product created");
                  await loadOverview();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : "Could not create product");
                  }
                }}
                className="grid gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 sm:grid-cols-4"
              >
                <input
                  required
                  value={newProd.name}
                  onChange={(e) =>
                    setNewProd((p) => ({ ...p, name: e.target.value }))
                  }
                  placeholder="Product name"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={newProd.brand}
                  onChange={(e) =>
                    setNewProd((p) => ({ ...p, brand: e.target.value }))
                  }
                  placeholder="Brand"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={newProd.unit}
                  onChange={(e) =>
                    setNewProd((p) => ({ ...p, unit: e.target.value }))
                  }
                  placeholder="Unit (e.g. 500 g)"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
                <input
                  maxLength={8}
                  value={newProd.emoji}
                  onChange={(e) =>
                    setNewProd((p) => ({ ...p, emoji: e.target.value }))
                  }
                  placeholder="Emoji (optional)"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
                <input
                  required
                  type="number"
                  value={newProd.priceRupees}
                  onChange={(e) =>
                    setNewProd((p) => ({ ...p, priceRupees: e.target.value }))
                  }
                  placeholder="Price (₹)"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
                <input
                  required
                  type="number"
                  value={newProd.mrpRupees}
                  onChange={(e) =>
                    setNewProd((p) => ({ ...p, mrpRupees: e.target.value }))
                  }
                  placeholder="MRP (₹)"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
                <div className="relative space-y-1">
                  <label className="text-[11px] font-bold text-[#706D83]">Merchant</label>
                  <input type="search" value={merchantSearch} onFocus={() => setProductMerchantDropdownOpen(true)} onChange={(e) => { setMerchantSearch(e.target.value); setProductMerchantDropdownOpen(true); setNewProd((p) => ({ ...p, merchantId: "" })); }} placeholder="Search and choose a merchant..." className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs" aria-label="Search and choose merchant" aria-expanded={productMerchantDropdownOpen} />
                  {productMerchantDropdownOpen && <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-[#DCD6FF] bg-white p-1 shadow-xl">
                    {(data?.merchants ?? []).filter((merchant) => merchant.isActive && (!merchantSearch.trim() || [merchant.name, merchant.email ?? "", merchant.phone ?? ""].some((value) => value.toLowerCase().includes(merchantSearch.trim().toLowerCase())))).map((merchant) => <button type="button" key={merchant.id} onClick={() => { setNewProd((p) => ({ ...p, merchantId: merchant.id })); setMerchantSearch(merchant.name); setProductMerchantDropdownOpen(false); }} className={`block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[#EFEDFF] ${newProd.merchantId === merchant.id ? "bg-[#EFEDFF] font-bold text-[#5143B8]" : "text-[#14181F]"}`}>{merchant.name}{merchant.email ? ` · ${merchant.email}` : ""}</button>)}
                    {(data?.merchants ?? []).filter((merchant) => merchant.isActive && (!merchantSearch.trim() || [merchant.name, merchant.email ?? "", merchant.phone ?? ""].some((value) => value.toLowerCase().includes(merchantSearch.trim().toLowerCase())))).length === 0 && <p className="px-3 py-2 text-xs text-[#706D83]">No active merchants found.</p>}
                  </div>}
                  {!productMerchantDropdownOpen && newProd.merchantId && <p className="text-[10px] font-semibold text-emerald-700">Merchant selected</p>}
                  <input required readOnly value={newProd.merchantId} className="sr-only" aria-label="Selected merchant ID" />
                </div>
                <select
                  required
                  value={newProd.categoryId}
                  onChange={(e) =>
                    setNewProd((p) => ({ ...p, categoryId: e.target.value }))
                  }
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                >
                  <option value="">Choose category</option>
                  {leafCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap items-center gap-3 sm:col-span-4">
                  <AdminPhoto label="product photo" value={newProd.imageDataUrl}
                    onChange={value => setNewProd(p => ({ ...p, imageDataUrl: value ?? null }))} />
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white sm:col-span-4"
                >
                  Create Product
                </button>
              </form>
            )}

            <div className="space-y-2">
              {filteredProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-3.5 shadow-xs"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-11 w-11 items-center justify-center rounded-xl text-2xl"
                      style={{ backgroundColor: p.tint }}
                    >
                      {p.imageUrl ? <img src={photoUrl(savedPhoto(p) || p.imageUrl)} alt="" className="h-full w-full rounded-xl object-cover" /> : p.emoji}
                    </span>
                    <div>
                      <div className="text-sm font-extrabold text-[#14181F]">
                        {p.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#706D83]">
                        <span>
                          {p.brand} · {p.unit} · {p.categoryName} · {p.merchantName ?? "OMINO"} ·
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditProductModal(p)}
                          title="Click to edit price and discount"
                          className="rounded-md bg-[#EFEDFF] px-1.5 py-0.5 font-extrabold text-[#6554D9] underline decoration-dotted hover:bg-[#ddf7e8]"
                        >
                          {formatInr(p.pricePaise)}
                        </button>
                        {p.mrpPaise > p.pricePaise && (
                          <>
                            <span className="line-through text-zinc-400">
                              {formatInr(p.mrpPaise)}
                            </span>
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-[#6554D9]">
                              {discountPercent(p.pricePaise, p.mrpPaise)}% OFF
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditProductModal(p)}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : tab === "riders" ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8E5F2] bg-white px-4 py-3 shadow-xs">
              <div className="text-xs font-bold text-[#706D83]">
                Register riders individually or bulk import from Excel/CSV:
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={downloadSampleRidersXlsx}
                  className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-bold text-[#14181F] hover:bg-zinc-50"
                >
                  ⬇ Sample Rider Excel
                </button>
                <label className="cursor-pointer rounded-xl border border-[#6554D9] bg-[#EFEDFF] px-3 py-1.5 text-xs font-extrabold text-[#6554D9] hover:bg-[#ddf7e8]">
                  {bulkBusy ? "Importing..." : "Bulk Register Riders (Excel)"}
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    disabled={bulkBusy}
                    onChange={handleBulkRidersUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  if (newRider.password !== riderPasswordConfirm) {
                    notify("Passwords do not match");
                    return;
                  }
                  await adminFetch("/admin/riders", { method: "POST", body: JSON.stringify(newRider) });
                  setNewRider({ name: "", phone: "", email: "", password: "", vehicle: "EV Scooter · KA-01-EV-1010", pincode: "560034" });
                  setRiderPasswordConfirm("");
                  setShowRiderPassword(false);
                  setShowRiderPasswordConfirm(false);
                  notify("Added delivery partner");
                  await loadOverview();
                } catch (err) {
                  notify(err instanceof Error ? err.message : "Could not add rider");
                }
              }}
              className="grid gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-3"
            >
              <input
                required
                value={newRider.name}
                onChange={(e) =>
                  setNewRider((r) => ({ ...r, name: e.target.value }))
                }
                placeholder="Rider Name"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input
                required
                value={newRider.phone}
                onChange={(e) =>
                  setNewRider((r) => ({ ...r, phone: e.target.value }))
                }
                placeholder="Phone (+91 ...)"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input required type="email" value={newRider.email} onChange={(e) => setNewRider((r) => ({ ...r, email: e.target.value }))} placeholder="Rider email" className="rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
              <div className="flex min-w-0 gap-2">
                <input required type={showRiderPassword ? "text" : "password"} minLength={10} value={newRider.password} onChange={(e) => setNewRider((r) => ({ ...r, password: e.target.value }))} placeholder="Initial password (10+ chars)" autoComplete="new-password" className="min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
                <button type="button" onClick={() => setShowRiderPassword((value) => !value)} className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-[#6554D9]">{showRiderPassword ? "Hide" : "Show"}</button>
              </div>
              <div className="flex min-w-0 gap-2">
                <input required type={showRiderPasswordConfirm ? "text" : "password"} minLength={10} value={riderPasswordConfirm} onChange={(e) => setRiderPasswordConfirm(e.target.value)} placeholder="Confirm password" autoComplete="new-password" className="min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-xs" />
                <button type="button" onClick={() => setShowRiderPasswordConfirm((value) => !value)} className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-[#6554D9]">{showRiderPasswordConfirm ? "Hide" : "Show"}</button>
              </div>
              {riderPasswordConfirm && newRider.password !== riderPasswordConfirm && <p className="text-xs font-semibold text-red-600 sm:col-span-2 lg:col-span-3">Passwords do not match.</p>}
              <input
                required
                value={newRider.vehicle}
                onChange={(e) =>
                  setNewRider((r) => ({ ...r, vehicle: e.target.value }))
                }
                placeholder="Vehicle (EV Scooter...)"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input
                required
                maxLength={6}
                value={newRider.pincode}
                onChange={(e) =>
                  setNewRider((r) => ({
                    ...r,
                    pincode: e.target.value.replace(/\D/g, ""),
                  }))
                }
                placeholder="Delivery Pincode"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white"
              >
                + Add Rider
              </button>
            </form>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(data?.riders ?? []).length === 0 ? (
                <div className="col-span-full rounded-2xl border border-[#E8E5F2] bg-white p-8 text-center text-xs text-[#706D83]">
                  No custom riders added yet. Add a delivery partner above to appear in Order Assignment and Nearby Rider Radar.
                </div>
              ) : (
                (data?.riders ?? []).map((rider) => (
                  <div
                    key={rider.id}
                    className="flex items-start justify-between gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-[#14181F]">
                          {rider.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            rider.isActive
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-zinc-100 text-zinc-500"
                          }`}
                        >
                          {rider.isActive ? "Active" : "Paused"}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-[#706D83]">
                        {rider.phone} · {rider.pincode}
                      </div>
                      <div className="text-[11px] text-[#706D83]">
                        {rider.vehicle} · {rider.rating}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/riders/${rider.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ isActive: !rider.isActive }),
                          });
                          notify(
                            `${rider.name} ${rider.isActive ? "paused" : "activated"}`,
                          );
                          loadOverview();
                        }}
                        className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-bold text-[#14181F]"
                      >
                        {rider.isActive ? "Pause" : "Enable"}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/riders/${rider.id}`, {
                            method: "DELETE",
                          });
                          notify(`Removed ${rider.name}`);
                          loadOverview();
                        }}
                        className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-600"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        ) : tab === "notifications" ? (
          <section className="rounded-2xl border border-[#E8E5F2] bg-white p-5 shadow-xs">
            <h2 className="text-base font-extrabold text-[#14181F]">
              Send Push / In-App Notification
            </h2>
            <p className="mt-1 text-xs text-[#706D83]">
              Broadcast live announcements &amp; offers to all OMINO users.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await adminFetch("/admin/notifications", {
                  method: "POST",
                  body: JSON.stringify({
                    title: broadcast.title,
                    body: broadcast.body,
                  }),
                });
                setBroadcast({ title: "", body: "", userId: "" });
                notify("Notification sent!");
              }}
              className="mt-4 space-y-3"
            >
              <input
                required
                value={broadcast.title}
                onChange={(e) =>
                  setBroadcast((b) => ({ ...b, title: e.target.value }))
                }
                placeholder="Notification title (e.g. ⚡ Flash Sale: 20% OFF)"
                className="w-full rounded-xl border border-zinc-200 px-3.5 py-2 text-sm"
              />
              <input
                required
                value={broadcast.body}
                onChange={(e) =>
                  setBroadcast((b) => ({ ...b, body: e.target.value }))
                }
                placeholder="Message body (e.g. Use code OMINO50 on orders ₹299+)"
                className="w-full rounded-xl border border-zinc-200 px-3.5 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#6554D9] px-5 py-2.5 text-xs font-extrabold text-white"
              >
                Send Notification
              </button>
            </form>
          </section>
        ) : tab === "areas" ? (
          data?.serviceAreas?.some(area=>area.pincode==="533001") ? (
            <DeliveryAreas initial={data.serviceAreas.find(area=>area.pincode==="533001")?.zones ?? []} save={async zones=>{
              await adminFetch("/admin/delivery-zones",{method:"PUT",body:JSON.stringify(zones)});
              await loadOverview();
            }}/>
          ) : <p>Delivery areas require area management access and the Kakinada hub.</p>
        ) : tab === "shop" ? (
          <ShopEditor token={adminToken} />
        ) : tab === "banners" ? (
          <section className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (bannerBusy) return;
                const { id, title, subtitle, tint, emoji, imageDataUrl } = newBanner;
                setBannerBusy(true);
                try {
                  await adminFetch(id ? `/admin/banners/${id}` : "/admin/banners", {
                    method: id ? "PATCH" : "POST",
                    body: JSON.stringify({ title, subtitle, tint, emoji: emoji.trim() || undefined, imageDataUrl }),
                  });
                  if (id && imageDataUrl) refreshPhoto(id);
                  setNewBanner(emptyBanner);
                  notify(id ? "Banner updated" : "Banner added");
                  await loadOverview();
                } catch (err) {
                  notify(err instanceof Error ? err.message : "Could not save banner");
                } finally {
                  setBannerBusy(false);
                }
              }}
              className="grid gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 sm:grid-cols-5"
            >
              <input
                required
                minLength={2} maxLength={60} value={newBanner.title}
                onChange={(e) =>
                  setNewBanner((b) => ({ ...b, title: e.target.value }))
                }
                placeholder="Banner title"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input
                required
                minLength={2} maxLength={100} value={newBanner.subtitle}
                onChange={(e) =>
                  setNewBanner((b) => ({ ...b, subtitle: e.target.value }))
                }
                placeholder="Subtitle"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input
                required pattern="#[0-9A-Fa-f]{6}" value={newBanner.tint}
                onChange={(e) =>
                  setNewBanner((b) => ({ ...b, tint: e.target.value }))
                }
                placeholder="Hex color"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input
                maxLength={8} value={newBanner.emoji}
                onChange={(e) =>
                  setNewBanner((b) => ({ ...b, emoji: e.target.value }))
                }
                placeholder="Emoji (optional)"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <button
                type="submit" disabled={bannerBusy}
                className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white"
              >
                {bannerBusy ? "Saving…" : newBanner.id ? "Save banner" : "+ Add Banner"}
              </button>
              <div className="flex items-center gap-3 sm:col-span-5">
                <AdminPhoto key={newBanner.id ?? "new"} label="banner photo" current={savedPhoto(newBanner)}
                  value={newBanner.imageDataUrl} disabled={bannerBusy}
                  onChange={imageDataUrl => setNewBanner(b => ({ ...b, imageDataUrl }))} />
                {newBanner.id && <button type="button" disabled={bannerBusy} onClick={() => setNewBanner(emptyBanner)} className="text-xs font-bold">Cancel editing</button>}
              </div>
            </form>

            <div className="grid gap-3 md:grid-cols-3">
              {data?.banners.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-white"
                  style={{ backgroundColor: b.tint }}
                >
                  <div>
                    <div className="text-sm font-extrabold">{b.title}</div>
                    <div className="text-xs text-white/80">{b.subtitle}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {b.imageUrl ? <img src={photoUrl(savedPhoto(b) || b.imageUrl)} alt="" className="h-12 w-16 rounded-lg object-contain" /> : <span className="text-2xl">{b.emoji}</span>}
                    <button type="button" disabled={bannerBusy} className="rounded-lg bg-black/30 px-2 py-1 text-xs font-bold"
                      onClick={() => setNewBanner({ ...b, emoji: b.emoji ?? "" })}>Edit</button>
                    <button
                      type="button" disabled={bannerBusy} aria-label={`Delete ${b.title}`}
                      onClick={async () => {
                        if (!window.confirm(`Delete banner “${b.title}”?`)) return;
                        setBannerBusy(true);
                        try {
                          await adminFetch(`/admin/banners/${b.id}`, { method: "DELETE" });
                          if (newBanner.id === b.id) setNewBanner(emptyBanner);
                          notify("Banner deleted");
                          await loadOverview();
                        } catch (err) {
                          notify(err instanceof Error ? err.message : "Could not delete banner");
                        } finally {
                          setBannerBusy(false);
                        }
                      }}
                      className="rounded-lg bg-black/30 px-2 py-1 text-xs font-bold"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {tab === "charges" && <CheckoutPricing request={adminFetch} />}
        {tab === "coupons" && (
          <section className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await adminFetch("/admin/coupons", {
                  method: "POST",
                  body: JSON.stringify({
                    code: newCoupon.code.trim().toUpperCase(),
                    label: newCoupon.label.trim(),
                    description: newCoupon.description.trim(),
                    discountType: newCoupon.discountType,
                    discountValue:
                      newCoupon.discountType === "percent"
                        ? Number(newCoupon.discountValueRupees)
                        : Number(newCoupon.discountValueRupees) * 100,
                    maxDiscountPaise: Number(newCoupon.maxDiscountRupees) * 100,
                    minOrderPaise: Number(newCoupon.minOrderRupees) * 100,
                  }),
                });
                setNewCoupon({
                  code: "",
                  label: "",
                  description: "",
                  discountType: "flat",
                  discountValueRupees: "40",
                  maxDiscountRupees: "60",
                  minOrderRupees: "199",
                });
                notify("Promo coupon created");
                loadOverview();
              }}
              className="grid gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs sm:grid-cols-3 lg:grid-cols-7"
            >
              <input
                required
                value={newCoupon.code}
                onChange={(e) =>
                  setNewCoupon((c) => ({ ...c, code: e.target.value.toUpperCase() }))
                }
                placeholder="Code (e.g. SAVE40)"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs uppercase"
              />
              <input
                required
                value={newCoupon.label}
                onChange={(e) =>
                  setNewCoupon((c) => ({ ...c, label: e.target.value }))
                }
                placeholder="Label (Flat ₹40 OFF)"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input
                required
                value={newCoupon.description}
                onChange={(e) =>
                  setNewCoupon((c) => ({ ...c, description: e.target.value }))
                }
                placeholder="Description"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <select
                value={newCoupon.discountType}
                onChange={(e) =>
                  setNewCoupon((c) => ({
                    ...c,
                    discountType: e.target.value as "flat" | "percent" | "free_delivery",
                  }))
                }
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              >
                <option value="flat">Flat ₹ Off</option>
                <option value="percent">% Off</option>
                <option value="free_delivery">Free Delivery</option>
              </select>
              <input
                required
                type="number"
                value={newCoupon.discountValueRupees}
                onChange={(e) =>
                  setNewCoupon((c) => ({
                    ...c,
                    discountValueRupees: e.target.value,
                  }))
                }
                placeholder={
                  newCoupon.discountType === "percent" ? "% Value" : "₹ Off"
                }
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <input
                required
                type="number"
                value={newCoupon.minOrderRupees}
                onChange={(e) =>
                  setNewCoupon((c) => ({ ...c, minOrderRupees: e.target.value }))
                }
                placeholder="Min Order (₹)"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white"
              >
                + Add Coupon
              </button>
            </form>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(data?.coupons ?? []).map((coupon) => (
                <div
                  key={coupon.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-[#EFEDFF] px-2 py-0.5 text-xs font-black text-[#6554D9]">
                        {coupon.code}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          coupon.isActive
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-zinc-100 text-zinc-500"
                        }`}
                      >
                        {coupon.isActive ? "Active" : "Paused"}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-extrabold text-[#14181F]">
                      {coupon.label}
                    </div>
                    <div className="text-xs text-[#706D83]">
                      {coupon.description} · Min {formatInr(coupon.minOrderPaise)}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminFetch(`/admin/coupons/${coupon.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ isActive: !coupon.isActive }),
                        });
                        notify(
                          `${coupon.code} ${coupon.isActive ? "paused" : "activated"}`,
                        );
                        loadOverview();
                      }}
                      className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-bold text-[#14181F]"
                    >
                      {coupon.isActive ? "Pause" : "Enable"}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminFetch(`/admin/coupons/${coupon.id}`, {
                          method: "DELETE",
                        });
                        notify(`Deleted ${coupon.code}`);
                        loadOverview();
                      }}
                      className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-600"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === "claims" && (
          <section className="space-y-3">
            {(data?.claims ?? []).length === 0 ? (
              <div className="rounded-2xl border border-[#E8E5F2] bg-white p-8 text-center text-sm text-[#706D83]">
                No support claims filed yet.
              </div>
            ) : (
              (data?.claims ?? []).map((claim) => (
                <div
                  key={claim.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-[#14181F]">
                        Order #{claim.orderId.slice(0, 8)}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          claim.status === "approved"
                            ? "bg-emerald-100 text-emerald-700"
                            : claim.status === "rejected"
                              ? "bg-red-100 text-red-700"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {claim.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#706D83]">
                      Reason: {claim.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black text-[#14181F]">
                      {formatInr(claim.amountPaise)}
                    </span>
                    {claim.status === "open" && (
                      <>
                        <span>Wallet refunds paused</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/claims/${claim.id}/resolve`, {
                              method: "POST",
                              body: JSON.stringify({ status: "rejected" }),
                            });
                            notify("Claim rejected");
                            loadOverview();
                          }}
                          className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        )}
      </main>

      {editModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setEditModal(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await adminFetch(`/admin/products/${editModal.product.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    name: editModal.product.name,
                    brand: editModal.product.brand,
                    unit: editModal.product.unit,
                    description: editModal.product.description,
                    categoryId: editModal.product.categoryId,
                    pricePaise: Math.max(
                      100,
                      Math.round(Number(editModal.priceRupees) * 100),
                    ),
                    mrpPaise: Math.max(
                      100,
                      Math.round(Number(editModal.mrpRupees) * 100),
                    ),
                    isBestseller: editModal.isBestseller,
                    isDeal: editModal.isDeal,
                    ...(editModal.imageDataUrl !== undefined
                      ? { imageDataUrl: editModal.imageDataUrl }
                      : {}),
                  }),
                });
                if (editModal.imageDataUrl) refreshPhoto(editModal.product.id);
                notify(`Saved ${editModal.product.name}`);
                setEditModal(null);
                loadOverview();
              } catch (err) {
                notify(err instanceof Error ? err.message : "Unable to save product");
              }
            }}
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto space-y-4 rounded-2xl border border-[#E8E5F2] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className="flex h-12 w-12 items-center justify-center rounded-xl text-2xl"
                  style={{ backgroundColor: editModal.product.tint }}
                >
                  {editModal.product.emoji}
                </span>
                <div>
                  <h2 className="text-base font-black text-[#14181F]">
                    {editModal.product.name}
                  </h2>
                  <p className="text-xs text-[#706D83]">
                    {editModal.product.brand} · {editModal.product.unit}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="rounded-lg px-2 py-1 text-sm font-bold text-zinc-500 hover:bg-zinc-100"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {(["name", "brand", "unit", "description"] as const).map((field) => (
                <label key={field} className={`text-xs font-bold capitalize ${field === "name" || field === "description" ? "col-span-2" : ""}`}>
                  {field}
                  <input
                    required={field !== "description"}
                    minLength={field === "name" ? 2 : undefined}
                    maxLength={{ name: 80, brand: 60, unit: 30, description: 300 }[field]}
                    value={editModal.product[field]}
                    onChange={(e) => setEditModal({
                      ...editModal,
                      product: { ...editModal.product, [field]: e.target.value },
                    })}
                    className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm font-normal"
                  />
                </label>
              ))}
              <label className="col-span-2 text-xs font-bold">
                Category
                <select
                  value={editModal.product.categoryId}
                  onChange={(e) => setEditModal({
                    ...editModal,
                    product: { ...editModal.product, categoryId: e.target.value },
                  })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm font-normal"
                >
                  {!leafCategories.some(c => c.id === editModal.product.categoryId) && (
                    <option value={editModal.product.categoryId}>{editModal.product.categoryName}</option>
                  )}
                  {leafCategories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-extrabold uppercase text-[#706D83]">
                  MRP (₹)
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  step="0.01"
                  value={editModal.mrpRupees}
                  onChange={(e) => {
                    const mrp = Number(e.target.value) || 0;
                    const price = Number(editModal.priceRupees) || 0;
                    const pct =
                      mrp > price && mrp > 0
                        ? Math.round(((mrp - price) / mrp) * 100)
                        : 0;
                    setEditModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            mrpRupees: e.target.value,
                            discountPct: String(pct),
                          }
                        : prev,
                    );
                  }}
                  className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-[11px] font-extrabold uppercase text-[#706D83]">
                  Price (₹)
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  step="0.01"
                  max={editModal.mrpRupees}
                  value={editModal.priceRupees}
                  onChange={(e) => {
                    const price = Number(e.target.value) || 0;
                    const mrp = Number(editModal.mrpRupees) || 0;
                    const pct =
                      mrp > price && mrp > 0
                        ? Math.round(((mrp - price) / mrp) * 100)
                        : 0;
                    setEditModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            priceRupees: e.target.value,
                            discountPct: String(pct),
                          }
                        : prev,
                    );
                  }}
                  className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-[#6554D9]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-extrabold uppercase text-[#706D83]">
                  Discount (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={95}
                  value={editModal.discountPct}
                  onChange={(e) => {
                    const pct = Math.max(
                      0,
                      Math.min(95, Number(e.target.value) || 0),
                    );
                    const mrp = Number(editModal.mrpRupees) || 0;
                    const newPrice = Math.max(
                      1,
                      Math.round(mrp * (100 - pct)) / 100,
                    );
                    setEditModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            discountPct: e.target.value,
                            priceRupees: String(newPrice),
                          }
                        : prev,
                    );
                  }}
                  className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-amber-700"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-xs font-bold text-[#14181F]">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={editModal.isBestseller}
                  onChange={(e) =>
                    setEditModal((prev) =>
                      prev
                        ? { ...prev, isBestseller: e.target.checked }
                        : prev,
                    )
                  }
                />
                Bestseller
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={editModal.isDeal}
                  onChange={(e) =>
                    setEditModal((prev) =>
                      prev ? { ...prev, isDeal: e.target.checked } : prev,
                    )
                  }
                />
                Hot Deal / Offer
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5">
              <AdminPhoto key={editModal.product.id} label="product photo" current={savedPhoto(editModal.product)}
                value={editModal.imageDataUrl} onChange={imageDataUrl => setEditModal(prev => prev && ({ ...prev, imageDataUrl }))} />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm("Permanently delete this product?")) return;
                  try {
                    await adminFetch(`/admin/products/${editModal.product.id}`, {
                      method: "DELETE",
                    });
                    notify(`Deleted ${editModal.product.name}`);
                    setEditModal(null);
                    loadOverview();
                  } catch (err) {
                    notify(
                      err instanceof Error ? err.message : "Cannot delete",
                    );
                  }
                }}
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-100"
              >
                Delete Item
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditModal(null)}
                  className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-bold text-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#6554D9] px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-[#5141C5]"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {tab === "refunds" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs">
            <div>
              <h2 className="text-base font-extrabold text-[#14181F]">Payment &amp; refund ledger</h2>
              <p className="mt-1 text-xs text-[#706D83]">Wallet credits and Razorpay refunds are shown separately. Reconcile checks the refund status directly with Razorpay.</p>
            </div>
            <button type="button" onClick={() => void loadRefunds()} disabled={refundsLoading} className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50">{refundsLoading ? "Refreshing…" : "Refresh ledger"}</button>
          </div>
          <div className="flex flex-wrap gap-2 rounded-2xl border border-[#E8E5F2] bg-white p-3">
            <input value={refundSearch} onChange={(e) => setRefundSearch(e.target.value)} placeholder="Search order, refund, payment, phone…" className="min-w-[220px] flex-1 rounded-xl border border-[#E8E5F2] px-3 py-2 text-xs outline-none focus:border-[#6554D9]" />
            <select value={refundStatusFilter} onChange={(e) => setRefundStatusFilter(e.target.value)} className="rounded-xl border border-[#E8E5F2] px-3 py-2 text-xs">
              <option value="all">All records</option><option value="paid">Eligible paid orders</option><option value="refund_requested">Refund request pending</option><option value="wallet_credited">Wallet credited</option><option value="pending">Refund pending</option><option value="processed">Refund processed</option><option value="failed">Refund failed</option>
            </select>
          </div>
          {refundsError && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">{refundsError}</div>}
          {refundsLoading && refunds.length === 0 ? <div className="h-32 animate-pulse rounded-2xl bg-zinc-200" /> : (() => {
            const q = refundSearch.trim().toLowerCase();
            const visible = refunds.filter((row) => {
              const status = row.gatewayRefundStatus ?? (row.paymentStatus === "wallet_credited" ? "wallet_credited" : row.paymentStatus);
              const matchesStatus = refundStatusFilter === "all" || status === refundStatusFilter;
              const matchesQuery = !q || [row.id, row.orderId, row.gatewayRefundId, row.gatewayPaymentId, row.gatewayOrderId, row.customerName, row.customerPhone, row.refundReason, row.refundAdminName].some((value) => String(value ?? "").toLowerCase().includes(q));
              return matchesStatus && matchesQuery;
            });
            return visible.length === 0 ? <div className="rounded-2xl border border-[#E8E5F2] bg-white p-10 text-center text-sm text-[#706D83]">No matching payment or refund records.</div> : <div className="space-y-3">{visible.map((row) => {
              const walletCredit = row.paymentStatus === "wallet_credited";
              const status = walletCredit ? "Wallet credited" : (row.gatewayRefundStatus ?? row.paymentStatus).replaceAll("_", " ");
              const statusClass = walletCredit ? "bg-blue-50 text-blue-700" : row.gatewayRefundStatus === "processed" ? "bg-green-50 text-green-700" : row.gatewayRefundStatus === "failed" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700";
              return <article key={row.id} className="rounded-2xl border border-[#E8E5F2] bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><div className="text-xs font-extrabold text-[#6554D9]">{row.orderId ? `Order #${row.orderId.slice(0, 8)}` : "Payment intent"}</div><div className="mt-1 text-sm font-bold text-[#14181F]">{row.customerName || "OMINO customer"} · {row.customerPhone}</div><div className="mt-1 text-[11px] text-[#706D83]">Intent {row.id.slice(0, 12)} · {row.purpose}</div></div>
                  <span className={`rounded-full px-3 py-1 text-[10px] font-extrabold uppercase ${statusClass}`}>{status}</span>
                </div>
                <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div><div className="text-[10px] font-bold uppercase text-[#7A8491]">Original payment</div><div className="mt-1 font-extrabold text-[#14181F]">{formatInr(row.amountPaise)}</div></div>
                  <div><div className="text-[10px] font-bold uppercase text-[#7A8491]">Razorpay refund</div><div className="mt-1 font-extrabold text-[#14181F]">{row.gatewayRefundAmountPaise == null ? "—" : formatInr(row.gatewayRefundAmountPaise)}</div></div>
                  <div><div className="text-[10px] font-bold uppercase text-[#7A8491]">Refund ID</div><div className="mt-1 break-all font-semibold text-[#14181F]">{row.gatewayRefundId ?? "Not created"}</div></div>
                  <div><div className="text-[10px] font-bold uppercase text-[#7A8491]">Payment ID</div><div className="mt-1 break-all font-semibold text-[#14181F]">{row.gatewayPaymentId ?? "—"}</div></div>
                </div>
                <div className="mt-4 rounded-xl bg-[#F8FAFC] p-3 text-xs"><div className="font-extrabold text-[#14181F]">Refund audit</div><div className="mt-1 text-[#706D83]">Reason: {row.refundReason || "No audit record yet"} · Initiated by: {row.refundAdminName || (row.refundAdminId ? "Admin account" : "Legacy admin key / unknown")}</div><div className="mt-1 text-[10px] text-[#7A8491]">Requested: {row.refundAuditCreatedAt ? new Date(row.refundAuditCreatedAt).toLocaleString() : "—"} · Audit status: {row.refundAuditStatus || "—"}</div></div>
                {(row.paymentStatus === "paid" || row.paymentStatus === "refund_requested") && !row.gatewayRefundId && <div className="mt-3"><label className="mb-1 block text-[10px] font-extrabold uppercase text-[#706D83]">Reason for refund (required)</label><textarea value={refundReasons[row.id] ?? ""} onChange={(e) => setRefundReasons((prev) => ({ ...prev, [row.id]: e.target.value }))} maxLength={500} rows={2} placeholder="Explain why this order is being refunded…" className="w-full rounded-xl border border-[#E8E5F2] px-3 py-2 text-xs outline-none focus:border-[#6554D9]" /></div>}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8E5F2] pt-3"><div className="text-[10px] text-[#7A8491]">{walletCredit ? `Wallet credited ${row.walletCreditedAt ? new Date(row.walletCreditedAt).toLocaleString() : "—"}` : `Last provider update ${row.gatewayRefundUpdatedAt ? new Date(row.gatewayRefundUpdatedAt).toLocaleString() : "—"}`}</div>{(row.paymentStatus === "paid" || row.paymentStatus === "refund_requested") && !row.gatewayRefundId && <button type="button" disabled={reconcilingRefund === row.id} onClick={async () => { const retry = row.paymentStatus === "refund_requested"; const confirmed = window.confirm(`${retry ? "Retry the same pending refund request" : "Issue a FULL Razorpay refund"} of ${formatInr(row.amountPaise)} to ${row.customerName || row.customerPhone}? This sends a real refund request to Razorpay.`); if (!confirmed) return; const reason = (refundReasons[row.id] ?? "").trim(); if (reason.length < 5) { notify("Enter a refund reason (at least 5 characters)"); return; } setReconcilingRefund(row.id); try { const result = await adminFetch<{ refund: { id: string; status: string } }>(`/admin/payments/intents/${encodeURIComponent(row.id)}/refund`, { method: "POST", body: JSON.stringify({ reason }) }); notify(`Razorpay refund ${result.refund.id}: ${result.refund.status}`); await loadRefunds(); } catch (err) { notify(err instanceof Error ? err.message : "Refund request failed"); await loadRefunds(); } finally { setReconcilingRefund(null); } }} className="rounded-lg bg-red-600 px-3 py-2 text-[11px] font-extrabold text-white disabled:opacity-50">{reconcilingRefund === row.id ? "Submitting refund…" : row.paymentStatus === "refund_requested" ? "Retry same refund request" : "Issue full refund"}</button>}{row.gatewayRefundId && <button type="button" disabled={reconcilingRefund === row.gatewayRefundId} onClick={async () => { setReconcilingRefund(row.gatewayRefundId); try { const result = await adminFetch<{ refund: { status: string } }>(`/admin/payments/refunds/${encodeURIComponent(row.gatewayRefundId!)}/reconcile`, { method: "POST" }); notify(`Razorpay refund status: ${result.refund.status}`); await loadRefunds(); } catch (err) { notify(err instanceof Error ? err.message : "Refund reconciliation failed"); } finally { setReconcilingRefund(null); } }} className="rounded-lg border border-[#6554D9] px-3 py-2 text-[11px] font-extrabold text-[#6554D9] disabled:opacity-50">{reconcilingRefund === row.gatewayRefundId ? "Checking Razorpay…" : "Reconcile with Razorpay"}</button>}</div>
              </article>;
            })}</div>;
          })()}
        </section>
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#14181F] px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}



const variableFields = [
  ["perKmPaise","Delivery per extra km","₹",100,1000],
  ["includedMeters","Distance included","km",1000,100],
  ["perItemPaise","Handling per extra unit","₹",100,1000],
  ["includedItems","Units included","units",1,10000],
] as const;

function variableSummary(pricing:PricingConfig) {
  return "Delivery +" + formatInr(pricing.perKmPaise ?? 0) + "/km after " + (pricing.includedMeters ?? 0)/1000 +
    " km · Handling +" + formatInr(pricing.perItemPaise ?? 0) + "/unit after " + (pricing.includedItems ?? 0) + " units";
}

const priceFields = [
  ["deliveryFeePaise", "Delivery"],
  ["handlingFeePaise", "Handling"],
  ["smallCartFeePaise", "Small cart fee"],
  ["freeDeliveryThresholdPaise", "Free delivery from"],
  ["smallCartThresholdPaise", "Small cart below"],
] as const;

type PricingState = {
  active: { id: string | null; version: number; pricing: PricingConfig };
  events: { configurationId: string | null }[];
  history: (PricingConfig & { id: string; changedBy: string; createdAt: string })[];
};

function CheckoutPricing({ request }: { request: <T>(path: string, init?: RequestInit) => Promise<T> }) {
  const [data, setData] = useState<PricingState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    setData(await request<PricingState>("/admin/pricing"));
  }, [request]);
  useEffect(() => { void load().catch(err => setMessage(err instanceof Error ? err.message : "Could not load pricing.")); }, [load]);

  async function run(task: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    try { setMessage(await task()); }
    catch (err) { setMessage(err instanceof Error ? err.message : "Pricing request failed."); }
    finally { setBusy(false); }
  }

  const draft = data?.history[0];
  const previous = data?.events[1]?.configurationId ?? null;
  function activate(configurationId: string | null, label: string) {
    if (!data || !window.confirm(label + " for all new checkouts?")) return;
    void run(async () => {
      await request("/admin/pricing/activate", {
        method: "POST", body: JSON.stringify({ configurationId, version: data.active.version }),
      });
      await load();
      return "Checkout pricing updated.";
    });
  }

  return (
    <section className="mb-5 space-y-3 rounded-2xl bg-white p-4 text-sm sm:p-5">
      <h2 className="text-xl font-bold">Checkout charges</h2>
      <p>Set delivery, handling and small cart fees in rupees. Save a draft and preview an order before activating changes.</p>
      <button type="button" disabled={busy} onClick={() => void run(async () => { await load(); return "Pricing reloaded."; })}>Reload pricing</button>
      <p role="status">{message}</p>
      {data && <fieldset disabled={busy} className="space-y-4">
        <p>Live · {data.active.id ? "Custom" : "Default"} · {priceFields.map(([key, name]) => name + " " + formatInr(data.active.pricing[key])).join(" · ")}</p>
        <p>{variableSummary(data.active.pricing)}</p>
        <form key={draft?.id ?? "default"} className="flex flex-wrap items-end gap-3" onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const input = Object.fromEntries([
            ...priceFields.map(([key]) => [key, Math.round(Number(values.get(key)) * 100)]),
            ...variableFields.map(([key,,,scale]) => [key, Math.round(Number(values.get(key))*scale)]),
          ]);
          void run(async () => {
            await request("/admin/pricing", { method: "PUT", body: JSON.stringify(input) });
            await load();
            return "Draft saved. Live prices are unchanged.";
          });
        }}>
          {priceFields.map(([key, name]) => <label key={key}>{name} (₹)
            <input className="block w-full max-w-40 rounded border p-2" type="number" min="0" max={key.includes("Threshold") ? 100000 : 1000} required step="0.01" name={key} defaultValue={(draft ?? data.active.pricing)[key] / 100} />
          </label>)}
          <div className="w-full rounded-xl bg-emerald-50 p-3 text-emerald-950">
            <h3 className="font-bold">Distance and quantity</h3>
            <p className="my-2 text-xs leading-5">Set either rate to zero to switch it off. Distance is measured in a straight line from the nearest covering area centre. Free delivery waives the distance charge. Quantity counts all units, including repeats.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {variableFields.map(([key,label,unit,scale,max])=><label key={key}>{label} ({unit})
                <input className="mt-1 block w-full rounded-lg border bg-white p-2" type="number" name={key} required min={0} max={max}
                  step={1/scale} defaultValue={((draft ?? data.active.pricing)[key] ?? 0)/scale} />
              </label>)}
            </div>
          </div>
          <button className="rounded-xl bg-emerald-800 px-4 py-3 font-bold text-white" type="submit">Save draft</button>
        </form>
        {draft && <p>Latest saved · {priceFields.map(([key, name]) => name + " " + formatInr(draft[key])).join(" · ")} · {variableSummary(draft)} · {draft.changedBy}</p>}
        {draft && <form className="flex flex-wrap items-center gap-3" onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          void run(async () => {
            const result = await request<{ bill: Bill; configurationId: string }>("/admin/pricing/preview", {
              method: "POST", body: JSON.stringify({
                itemTotalPaise: Math.round(Number(values.get("subtotal")) * 100),
                itemCount:Number(values.get("itemCount")), distanceMeters:Math.round(Number(values.get("km"))*1000),
                couponCode: values.get("coupon"), hasOminoPass: values.has("pass"),
              }),
            });
            if (result.configurationId !== draft.id) return "Draft changed. Reload pricing.";
            const b = result.bill;
            return "Preview · Distance add-on " + formatInr(b.distanceChargePaise ?? 0) + " · Quantity add-on " + formatInr(b.itemChargePaise ?? 0) + " · Delivery including add-on " + formatInr(b.deliveryFeePaise) + " · Handling " + formatInr(b.handlingFeePaise) + " · Small cart " + formatInr(b.smallCartFeePaise) + " · Discount " + formatInr(b.discountPaise) + " · Total " + formatInr(b.grandTotalPaise);
          });
        }}>
          <label>Distance (km) <input className="w-24 rounded border p-2" type="number" name="km" min="0" max="100" step="0.001" required defaultValue="2.5" /></label>
          <label>Units <input className="w-20 rounded border p-2" type="number" name="itemCount" min="1" max="10000" required defaultValue="3" /></label>
          <label>Subtotal ₹ <input className="w-24 border p-2" name="subtotal" type="number" required min="0" step="0.01" defaultValue="150" /></label>
          <input className="min-w-0 max-w-full rounded border p-2" name="coupon" placeholder="Coupon code" maxLength={24} />
          <label><input type="checkbox" name="pass" /> OMINO Pass</label>
          <button className="rounded border p-2">Preview saved draft</button>
        </form>}
        <div className="flex flex-wrap gap-4">
          {draft && draft.id !== data.active.id && <button className="rounded bg-green-700 p-2 text-white" type="button" onClick={() => activate(draft.id, "Activate the latest saved prices")}>Activate saved prices</button>}
          {data.active.version > 0 && <button type="button" onClick={() => activate(previous, "Restore the previous prices")}>Roll back</button>}
          {data.active.id && <button type="button" onClick={() => activate(null, "Restore default prices")}>Restore defaults</button>}
        </div>
      </fieldset>}
    </section>
  );
}
