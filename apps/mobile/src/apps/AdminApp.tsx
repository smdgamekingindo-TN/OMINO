import { ShopEditor } from "@/components/ShopEditor";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated from "react-native-reanimated";
import { enterPanel, LoadingMark } from "@/components/Motion";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { prepareMobilePhoto } from "@/lib/prepare-photo";
import { API_URL, mobileStorage } from "@/lib/api";
import type { PartnerApplication, AdminServiceArea, Category, DynamicCoupon } from "@omino/shared";

type AdminOrder = {
  id: string;
  status: string;
  paymentMethod: string;
  paymentStatus?: string;
  bill: { grandTotalPaise: number };
  createdAt: string;
  address?: { city?: string; pincode?: string; label?: string };
  items?: Array<{ name: string; quantity: number; unit?: string }>;
  assignedRiderId?: string | null;
};
type AdminRider = { id: string; name: string; phone: string; vehicle: string; pincode: string; rating: string; paused?:boolean; isActive: boolean; createdAt: string };
type AdminProduct = {
  id: string; name: string; brand: string; unit: string; pricePaise: number; mrpPaise: number;
  imageUrl?: string | null; categoryName?: string; isBestseller?: boolean; isDeal?: boolean;
};
type InventoryMovement = {
  id: string; productName: string; movementType: string; quantityDelta: number;
  quantityBefore: number; quantityAfter: number; reason: string; createdAt: string; actorLabel?: string;
};
type InventoryAnalytics = {
  movementCount: number; sold: number; restocked: number; returned: number;
  adjustmentCount: number; adjustmentUnits: number;
  daily: Array<{ date: string; sold: number; restocked: number }>;
  topSelling: Array<{ name: string; quantity: number }>;
  topRestocked: Array<{ name: string; quantity: number }>;
};
type AdminClaim = { id: string; orderId: string; userId: string; reason: string; amountPaise: number; status: "open" | "approved" | "rejected"; createdAt: string; };
type RefundLedgerRow = {
  id: string; orderId: string | null; gatewayOrderId: string; gatewayPaymentId: string | null;
  amountPaise: number; currency: string; purpose: string; paymentStatus: string;
  walletCreditedAt: string | null; gatewayRefundId: string | null; gatewayRefundStatus: string | null;
  gatewayRefundAmountPaise: number | null; gatewayRefundUpdatedAt: string | null;
  refundReason?: string | null; refundAdminName?: string | null; refundAuditStatus?: string | null;
  refundAuditCreatedAt?: string | null; customerPhone: string; customerName: string | null;
};

type Partner={id:string;name:string;isActive:boolean;paused?:boolean};
type Overview = {
  merchants?:Partner[];
  applications?: PartnerApplication[];
  claims: AdminClaim[];
  banners: AdminBanner[];
  stats: { revenuePaise: number; totalOrders: number; activeOrders: number; totalProducts: number; outOfStockCount: number; serviceAreasCount: number };
  orders: AdminOrder[];
  products: AdminProduct[];
  inventoryMovements: InventoryMovement[];
  serviceAreas?: AdminServiceArea[];
  coupons?: DynamicCoupon[];
};
type AdminCategory = Omit<Category, "children"> & { imageUrl?: string | null; children?: AdminCategory[] };
type AdminBanner = { imageUrl?: string | null; id: string; title: string; subtitle: string; tint: string; emoji: string; sortOrder: number };
type AdminSupplier = { id: string; name: string; phone: string; email: string; isActive: boolean };
type PurchaseOrderItem = { id: string; productId: string; productName: string; unit: string; quantityOrdered: number; quantityReceived: number; unitCostPaise: number };
type AdminPurchaseOrder = { id: string; supplierId: string; supplierName: string; status: "ordered" | "partially_received" | "received" | "cancelled"; reference: string; notes: string; totalCostPaise: number; createdAt: string; items: PurchaseOrderItem[] };
type ProcurementData = { suppliers: AdminSupplier[]; purchaseOrders: AdminPurchaseOrder[] };
type ForecastProduct = { productId: string; name: string; stock: number; soldLast30Days: number; averageDailySales: number; daysRemaining: number | null; recommendedReorder: number; status: "out_of_stock" | "critical" | "reorder" | "plan" | "healthy" };
type InventoryForecast = { lookbackDays: number; targetCoverDays: number; generatedAt: string; products: ForecastProduct[]; summary: { outOfStock: number; critical: number; reorder: number; recommendedUnits: number } };
type AdminTab = "shop" | "pricing" | "overview" | "applications" | "merchants" | "orders" | "products" | "riders" | "support" | "banners" | "announcements" | "procurement" | "forecast" | "areas" | "coupons" | "refunds";
const ORDER_STATUSES = ["placed", "packing", "out_for_delivery", "delivered", "cancelled"] as const;

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

export default function AdminApp() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [manageCategories, setManageCategories] = useState(false);
  const [categoryParent, setCategoryParent] = useState("");
  const [categoryImage, setCategoryImage] = useState<string>();
  const [bannerImage, setBannerImage] = useState<string>();
  const [productEmoji, setProductEmoji] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [adminOrders, setAdminOrders] = useState<AdminOrder[]>([]);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [productSearch, setProductSearch] = useState("");
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [mrpDrafts, setMrpDrafts] = useState<Record<string, string>>({});
  const [savingProduct, setSavingProduct] = useState<string | null>(null);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [showProductForm, setShowProductForm] = useState(false);
  const [newProduct, setNewProduct] = useState({ name: "", brand: "", description: "", unit: "1 pc", tint: "#ECFDF3", price: "", mrp: "", categoryId: "", isBestseller: false, isDeal: false });
  const [riders, setRiders] = useState<AdminRider[]>([]);
  const [riderName, setRiderName] = useState("");
  const [riderPhone, setRiderPhone] = useState("");
  const [riderEmail, setRiderEmail] = useState("");
  const [riderPassword, setRiderPassword] = useState("");
  const [riderVehicle, setRiderVehicle] = useState("");
  const [riderPincode, setRiderPincode] = useState("");
  const [riderSearch, setRiderSearch] = useState("");
  const [bannerTitle, setBannerTitle] = useState("");
  const [bannerSubtitle, setBannerSubtitle] = useState("");
  const [bannerEmoji, setBannerEmoji] = useState("");
  const [bannerTint, setBannerTint] = useState("#1f4d3a");
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementBody, setAnnouncementBody] = useState("");
  const [procurement, setProcurement] = useState<ProcurementData>({ suppliers: [], purchaseOrders: [] });
  const [productImage, setProductImage] = useState<string>();
  const [supplierName, setSupplierName] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierEmail, setSupplierEmail] = useState("");
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poProductId, setPoProductId] = useState("");
  const [poQuantity, setPoQuantity] = useState("1");
  const [poUnitCost, setPoUnitCost] = useState("");
  const [poReference, setPoReference] = useState("");
  const [refunds, setRefunds] = useState<RefundLedgerRow[]>([]);
  const [refundSearch, setRefundSearch] = useState("");
  const [refundReasons, setRefundReasons] = useState<Record<string, string>>({});
  const [refundBusyId, setRefundBusyId] = useState<string | null>(null);
  const [areaPincode, setAreaPincode] = useState("");
  const [areaCity, setAreaCity] = useState("Bengaluru");
  const [areaStoreName, setAreaStoreName] = useState("");
  const [areaEta, setAreaEta] = useState("10");
  const [couponCode, setCouponCode] = useState("");
  const [couponLabel, setCouponLabel] = useState("");
  const [couponDescription, setCouponDescription] = useState("");
  const [couponType, setCouponType] = useState<DynamicCoupon["discountType"]>("flat");
  const [couponValue, setCouponValue] = useState("40");
  const [couponMaxDiscount, setCouponMaxDiscount] = useState("60");
  const [couponMinOrder, setCouponMinOrder] = useState("199");
  const [busy, setBusy] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [error, setError] = useState("");

  function reviewApplication(item: PartnerApplication, decision: "approve" | "reject") {
    if (!token || busy) return;
    const approve = decision === "approve";
    Alert.alert(approve ? "Activate partner account?" : "Delete application?",
      `${item.name} · ${item.email}\nVerify contact details before approving.`, [
        { text: "Cancel", style: "cancel" },
        { text: approve ? "Approve" : "Reject", style: approve ? "default" : "destructive",
          onPress: async () => {
            setBusy(true);
            setError("");
            try {
              const response = await fetch(`${API_URL}/admin/partner-applications/${item.id}/review`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify({ decision }),
              });
              if (!response.ok) throw new Error((await response.json()).error ?? "Review failed");
              await loadOverview(token);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Review failed");
            } finally { setBusy(false); }
          },
        },
      ]);
  }

  const loadOverview = useCallback(async (auth: string) => {
    const response = await fetch(`${API_URL}/admin/overview`, { headers: { Authorization: `Bearer ${auth}` } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        await mobileStorage.setToken(null);
        setToken(current => current === auth ? null : current);
        setOverview(null);
      }
      throw new Error(data.error ?? "Unable to load admin dashboard");
    }
    setOverview(data as Overview);
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await mobileStorage.initialize();
        const saved = mobileStorage.getToken();
        if (saved) {
          const response = await fetch(`${API_URL}/admin/auth/me`, { headers: { Authorization: `Bearer ${saved}` } });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            if (response.status === 401) await mobileStorage.setToken(null);
            else if (active) setError(data.error ?? "Unable to verify the saved admin session. Check your connection and retry.");
          } else {
            if (active) setToken(saved);
            try {
              await loadOverview(saved);
            } catch (e) {
              if (active) setError(e instanceof Error ? e.message : "Unable to load admin dashboard");
            }
          }
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Unable to restore secure session");
      } finally {
        if (active) setAuthReady(true);
      }
    })();
    return () => { active = false; };
  }, [loadOverview]);


  const loadCategories = useCallback(async () => {
    const response = await fetch(`${API_URL}/categories`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Unable to load categories");
    setCategories((data.categories ?? []) as AdminCategory[]);
  }, []);

  async function createCategory() {
    if (!token || creatingCategory) return;
    const name = newCategoryName.trim();
    if (name.length < 2) { setError("Category name must contain at least 2 characters."); return; }
    setCreatingCategory(true); setError("");
    try {
      const response = await fetch(`${API_URL}/admin/categories`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ name, parentId: categoryParent || null, imageDataUrl: categoryImage, tint: "#ECFDF3" }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.category?.id) throw new Error(data.error ?? "Unable to create category");
      setCategoryImage(undefined);
      setNewProduct(current => ({ ...current, categoryId: data.category.id }));
      setNewCategoryName("");
      await loadCategories();
    } catch (e) { setError(e instanceof Error ? e.message : "Category creation failed"); }
    finally { setCreatingCategory(false); }
  }

  async function replacePhoto(resource: "categories" | "products", id: string, imageDataUrl: string) {
    if (!token) throw new Error("Sign in again to save this photo.");
    const response = await fetch(`${API_URL}/admin/${resource}/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ imageDataUrl }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error ?? "Unable to save photo.");
    }
    if (resource === "categories") await loadCategories();
    else await loadOverview(token);
  }

  function flattenCategories(items: Category[], parentPath = ""): Array<{ id: string; name: string }> {
    return items.flatMap((item) => {
      const path = parentPath ? `${parentPath} / ${item.name}` : item.name;
      return item.children?.length ? flattenCategories(item.children, path) : [{ id: item.id, name: path }];
    });
  }
  const categoryOptions = flattenCategories(categories);

  async function createProduct() {
    if (!token || busy) return;
    const pricePaise = Math.round(Number(newProduct.price) * 100);
    const mrpPaise = Math.round(Number(newProduct.mrp || newProduct.price) * 100);
    if (newProduct.name.trim().length < 2 || !newProduct.brand.trim() || !newProduct.categoryId || !newProduct.unit.trim()) {
      setError("Enter product name, brand, unit and select a category."); return;
    }
    if (!Number.isSafeInteger(pricePaise) || pricePaise < 100 || !Number.isSafeInteger(mrpPaise) || mrpPaise < pricePaise) { setError("Enter a valid selling price and MRP. MRP cannot be lower than selling price."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_URL}/admin/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: newProduct.name.trim(), brand: newProduct.brand.trim(), description: newProduct.description.trim(),
          unit: newProduct.unit.trim(), tint: newProduct.tint,
          pricePaise, mrpPaise, stock: 24, categoryId: newProduct.categoryId,
          imageDataUrl: productImage, emoji: productEmoji.trim() || undefined,
          isBestseller: newProduct.isBestseller, isDeal: newProduct.isDeal,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to create product");
      setNewProduct({ name: "", brand: "", description: "", unit: "1 pc", tint: "#ECFDF3", price: "", mrp: "", categoryId: "", isBestseller: false, isDeal: false });
      setProductImage(undefined);
      setProductEmoji("");
      setShowProductForm(false);
      await loadOverview(token);
      Alert.alert("Product added", "The product is now in your catalogue.");
    } catch (e) { setError(e instanceof Error ? e.message : "Product creation failed"); }
    finally { setBusy(false); }
  }

  const loadOrders = useCallback(async (auth: string) => {
    const response = await fetch(`${API_URL}/admin/orders?limit=50&offset=0`, {
      headers: { Authorization: `Bearer ${auth}` },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Unable to load orders");
    setAdminOrders((data.orders ?? []) as AdminOrder[]);
  }, []);

  const loadRefunds = useCallback(async (auth: string) => {
    const response = await fetch(`${API_URL}/admin/payments/refunds`, { headers: { Authorization: `Bearer ${auth}` } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? "Unable to load refund ledger");
    setRefunds((data.refunds ?? []) as RefundLedgerRow[]);
  }, []);

  const loadProcurement = useCallback(async (auth: string) => {
    const response = await fetch(`${API_URL}/admin/procurement`, { headers: { Authorization: `Bearer ${auth}` } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Unable to load procurement");
    setProcurement({ suppliers: data.suppliers ?? [], purchaseOrders: data.purchaseOrders ?? [] });
  }, []);

  async function createSupplier() {
    if (!token || supplierName.trim().length < 2) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(API_URL + "/admin/suppliers", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ name: supplierName.trim(), phone: supplierPhone.trim(), email: supplierEmail.trim() }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to create supplier");
      setSupplierName(""); setSupplierPhone(""); setSupplierEmail("");
      await loadProcurement(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Supplier creation failed"); }
    finally { setBusy(false); }
  }

  async function createPurchaseOrder() {
    if (!token) return;
    const quantity = Number(poQuantity), unitCostPaise = Math.round(Number(poUnitCost) * 100);
    if (!poSupplierId || !poProductId || !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(unitCostPaise) || unitCostPaise < 0) { setError("Select a supplier and product, then enter a valid quantity and unit cost."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch(API_URL + "/admin/purchase-orders", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ supplierId: poSupplierId, reference: poReference.trim(), items: [{ productId: poProductId, quantity, unitCostPaise }] }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to create purchase order");
      setPoQuantity("1"); setPoUnitCost(""); setPoReference("");
      await Promise.all([loadProcurement(token), loadOverview(token)]);
    } catch (e) { setError(e instanceof Error ? e.message : "Purchase order creation failed"); }
    finally { setBusy(false); }
  }

  async function receivePurchaseOrder(order: AdminPurchaseOrder) {
    if (!token) return;
    const items = order.items.filter(item => item.quantityOrdered > item.quantityReceived).map(item => ({ itemId: item.id, quantity: item.quantityOrdered - item.quantityReceived }));
    if (!items.length) return;
    Alert.alert("Receive remaining stock?", "This will add all outstanding quantities to inventory and record restock movements.", [{ text: "Cancel", style: "cancel" }, { text: "Receive stock", onPress: () => { void (async () => {
      setBusy(true); setError("");
      try {
        const response = await fetch(API_URL + "/admin/purchase-orders/" + order.id + "/receive", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ items }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "Unable to receive stock");
        await Promise.all([loadProcurement(token), loadOverview(token)]);
      } catch (e) { setError(e instanceof Error ? e.message : "Stock receiving failed"); }
      finally { setBusy(false); }
    })(); } }]);
  }

  async function cancelPurchaseOrder(order: AdminPurchaseOrder) {
    if (!token) return;
    Alert.alert("Cancel purchase order?", "Already received stock stays in inventory. Remaining quantities will be cancelled.", [{ text: "Keep order", style: "cancel" }, { text: "Cancel order", style: "destructive", onPress: () => { void (async () => {
      setBusy(true); setError("");
      try {
        const response = await fetch(API_URL + "/admin/purchase-orders/" + order.id + "/cancel", { method: "POST", headers: { Authorization: "Bearer " + token } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "Unable to cancel purchase order");
        await loadProcurement(token);
      } catch (e) { setError(e instanceof Error ? e.message : "Purchase order cancellation failed"); }
      finally { setBusy(false); }
    })(); } }]);
  }

  async function sendAnnouncement() {
    if (!token) return;
    const title = announcementTitle.trim();
    const body = announcementBody.trim();
    if (title.length < 2 || title.length > 80 || body.length < 2 || body.length > 240) {
      setError("Announcement title must be 2–80 characters and message 2–240 characters.");
      return;
    }
    Alert.alert("Send announcement to all customers?", "This creates an in-app notification for every OMINO customer. This action cannot be recalled.", [
      { text: "Cancel", style: "cancel" },
      { text: "Send to everyone", style: "destructive", onPress: () => { void (async () => {
        setBusy(true); setError("");
        try {
          const response = await fetch(API_URL + "/admin/notifications", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({ title, body }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error ?? "Unable to send announcement");
          setAnnouncementTitle(""); setAnnouncementBody("");
          Alert.alert("Announcement sent", "The in-app announcement was saved for all customers.");
        } catch (e) { setError(e instanceof Error ? e.message : "Announcement failed"); }
        finally { setBusy(false); }
      })(); } },
    ]);
  }

  const [bannerVersions, setBannerVersions] = useState<Record<string, number>>({});
  function savedBannerPhoto(banner?: AdminBanner) {
    return banner && versionedPhoto(banner.imageUrl, bannerVersions[banner.id]);
  }
  const currentBannerPhoto = savedBannerPhoto(overview?.banners.find(b => b.id === editingBannerId));
  const bannerPreview = bannerImage || currentBannerPhoto;

  function resetBanner() {
    setBannerImage(undefined);
    setEditingBannerId(null);
    setBannerTitle("");
    setBannerSubtitle("");
    setBannerEmoji("");
    setBannerTint("#1f4d3a");
  }

  async function saveBanner() {
    if (!token) return;
    if (bannerTitle.trim().length < 2 || bannerSubtitle.trim().length < 2 || !/^#[0-9a-fA-F]{6}$/.test(bannerTint)) {
      setError("Enter a title, subtitle and a valid six-digit hex colour.");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch(editingBannerId ? API_URL + "/admin/banners/" + editingBannerId : API_URL + "/admin/banners", {
        method: editingBannerId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ title: bannerTitle.trim(), subtitle: bannerSubtitle.trim(), emoji: bannerEmoji.trim() || undefined, imageDataUrl: bannerImage, tint: bannerTint }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to save banner");
      if (editingBannerId && bannerImage) {
        const version = Date.now();
        setBannerVersions(previous => ({ ...previous, [editingBannerId]: version }));
      }
      resetBanner();
      await loadOverview(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Banner save failed"); }
    finally { setBusy(false); }
  }

  function editBanner(banner: AdminBanner) {
    setEditingBannerId(banner.id); setBannerTitle(banner.title); setBannerSubtitle(banner.subtitle);
    setBannerImage(undefined);
    setBannerEmoji(banner.emoji ?? ""); setBannerTint(banner.tint);
  }

  async function deleteBanner(banner: AdminBanner) {
    if (!token) return;
    Alert.alert("Delete homepage banner?", '"' + banner.title + '" will be removed from the customer storefront.', [
      { text: "Keep banner", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => { void (async () => {
        setBusy(true); setError("");
        try {
          const response = await fetch(API_URL + "/admin/banners/" + banner.id, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error ?? "Unable to delete banner");
          if (editingBannerId === banner.id) resetBanner();
          await loadOverview(token);
        } catch (e) { setError(e instanceof Error ? e.message : "Banner deletion failed"); }
        finally { setBusy(false); }
      })(); } },
    ]);
  }

  async function moveBanner(banner: AdminBanner, direction: -1 | 1) {
    if (!token || !overview) return;
    const ordered = [...overview.banners].sort((a, b) => a.sortOrder - b.sortOrder);
    const index = ordered.findIndex(item => item.id === banner.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    ordered.splice(index, 1);
    ordered.splice(target, 0, banner);
    setBusy(true); setError("");
    try {
      for (let position = 0; position < ordered.length; position++) {
        const response = await fetch(API_URL + "/admin/banners/" + ordered[position].id, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ sortOrder: (position + 1) * 10 }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "Unable to reorder banners");
      }
      await loadOverview(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Banner reorder failed"); await loadOverview(token); }
    finally { setBusy(false); }
  }

  async function resolveClaim(claim: AdminClaim, status: "approved" | "rejected") {
    if (!token || claim.status !== "open") return;
    const action = status === "approved"
      ? `Credit ${money(claim.amountPaise)} to the customer wallet for order #${claim.orderId.slice(0, 8)}?`
      : `Reject the ${money(claim.amountPaise)} claim for order #${claim.orderId.slice(0, 8)}?`;
    Alert.alert(status === "approved" ? "Approve refund?" : "Reject claim?", action, [
      { text: "Go back", style: "cancel" },
      { text: status === "approved" ? "Approve & credit" : "Reject claim", style: status === "rejected" ? "destructive" : "default", onPress: () => { void (async () => {
        setBusy(true); setError("");
        try {
          const response = await fetch(`${API_URL}/admin/claims/${claim.id}/resolve`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ status }) });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error ?? "Unable to resolve claim");
          await loadOverview(token);
        } catch (e) { setError(e instanceof Error ? e.message : "Claim resolution failed"); }
        finally { setBusy(false); }
      })(); } },
    ]);
  }

  async function createServiceArea() {
    if (!token) return;
    const etaMinutes = Number(areaEta);
    if (!/^\d{6}$/.test(areaPincode) || areaCity.trim().length < 2 || areaStoreName.trim().length < 2 || !Number.isInteger(etaMinutes) || etaMinutes < 5 || etaMinutes > 60) {
      setError("Enter a valid 6-digit pincode, city, store name and ETA between 5 and 60 minutes.");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch(API_URL + "/admin/service-areas", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ pincode: areaPincode, city: areaCity.trim(), storeName: areaStoreName.trim(), etaMinutes }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to save service area");
      setAreaPincode(""); setAreaStoreName("");
      await loadOverview(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Service area creation failed"); }
    finally { setBusy(false); }
  }

  async function deleteServiceArea(area: AdminServiceArea) {
    if (!token) return;
    Alert.alert("Remove service area?", `Pincode ${area.pincode} will no longer be available for delivery.`, [
      { text: "Keep", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => { void (async () => {
        setBusy(true); setError("");
        try {
          const response = await fetch(API_URL + "/admin/service-areas/" + area.id, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error ?? "Unable to remove service area");
          await loadOverview(token);
        } catch (e) { setError(e instanceof Error ? e.message : "Service area removal failed"); }
        finally { setBusy(false); }
      })(); } },
    ]);
  }

  async function createCoupon() {
    if (!token) return;
    const value = Number(couponValue);
    const maxDiscountPaise = Math.round(Number(couponMaxDiscount) * 100);
    const minOrderPaise = Math.round(Number(couponMinOrder) * 100);
    const discountValue = couponType === "percent" ? Math.round(value) : couponType === "free_delivery" ? 0 : Math.round(value * 100);
    if (couponCode.trim().length < 3 || couponLabel.trim().length < 2 || couponDescription.trim().length < 2 || !Number.isFinite(value) || value < 0 || (couponType === "percent" && (value < 1 || value > 100)) || !Number.isSafeInteger(maxDiscountPaise) || maxDiscountPaise < 0 || !Number.isSafeInteger(minOrderPaise) || minOrderPaise < 0) {
      setError("Enter valid coupon details. Percentage discounts must be between 1 and 100.");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch(API_URL + "/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ code: couponCode.trim().toUpperCase(), label: couponLabel.trim(), description: couponDescription.trim(), discountType: couponType, discountValue, maxDiscountPaise, minOrderPaise }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to create coupon");
      setCouponCode(""); setCouponLabel(""); setCouponDescription("");
      setCouponType("flat"); setCouponValue("40"); setCouponMaxDiscount("60"); setCouponMinOrder("199");
      await loadOverview(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Coupon creation failed"); }
    finally { setBusy(false); }
  }

  async function toggleCoupon(coupon: DynamicCoupon) {
    if (!token) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(API_URL + "/admin/coupons/" + coupon.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ isActive: !coupon.isActive }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to update coupon");
      await loadOverview(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Coupon update failed"); }
    finally { setBusy(false); }
  }

  async function deleteCoupon(coupon: DynamicCoupon) {
    if (!token) return;
    Alert.alert("Delete coupon?", `Customers will no longer be able to use ${coupon.code}.`, [
      { text: "Keep", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => { void (async () => {
        setBusy(true); setError("");
        try {
          const response = await fetch(API_URL + "/admin/coupons/" + coupon.id, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error ?? "Unable to delete coupon");
          await loadOverview(token);
        } catch (e) { setError(e instanceof Error ? e.message : "Coupon deletion failed"); }
        finally { setBusy(false); }
      })(); } },
    ]);
  }

  function canIssueRefund(row: RefundLedgerRow) {
    return row.purpose === "order" && !!row.gatewayPaymentId && !row.gatewayRefundId &&
      !row.walletCreditedAt && (row.paymentStatus === "paid" || row.paymentStatus === "refund_requested");
  }

  async function issueRefund(row: RefundLedgerRow) {
    if (!token || busy || refundBusyId || !canIssueRefund(row)) return;
    const retry = row.paymentStatus === "refund_requested";
    const reason = (refundReasons[row.id] ?? "").trim();
    if (reason.length < 5) { setError("Enter a refund reason with at least 5 characters."); return; }
    Alert.alert(retry ? "Retry pending refund?" : "Issue full refund?", `${retry ? "Retry the same refund" : "Send a full refund"} of ${money(row.amountPaise)} for ${row.orderId ? "order #" + row.orderId.slice(0, 8) : "this payment"} to ${row.customerName || row.customerPhone}? This sends a real refund request to Razorpay.`, [
      { text: "Cancel", style: "cancel" },
      { text: retry ? "Retry refund" : "Issue full refund", style: "destructive", onPress: () => { void (async () => {
        setRefundBusyId(row.id); setError("");
        try {
          const response = await fetch(API_URL + "/admin/payments/intents/" + encodeURIComponent(row.id) + "/refund", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({ reason }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error ?? "Refund request failed");
          await loadRefunds(token);
        } catch (e) { setError(e instanceof Error ? e.message : "Refund request failed"); await loadRefunds(token).catch(() => undefined); }
        finally { setRefundBusyId(null); }
      })(); } },
    ]);
  }

  async function reconcileRefund(row: RefundLedgerRow) {
    if (!token || !row.gatewayRefundId) return;
    setRefundBusyId(row.gatewayRefundId); setError("");
    try {
      const response = await fetch(API_URL + "/admin/payments/refunds/" + encodeURIComponent(row.gatewayRefundId) + "/reconcile", {
        method: "POST", headers: { Authorization: "Bearer " + token },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Refund reconciliation failed");
      await loadRefunds(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Refund reconciliation failed"); }
    finally { setRefundBusyId(null); }
  }

  async function signIn() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_URL}/admin/auth/login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const responseText = await response.text();
      let data: { token?: string; error?: string } = {};
      try {
        data = responseText ? JSON.parse(responseText) as { token?: string; error?: string } : {};
      } catch {
        const isHtml = /^\s*</.test(responseText);
        throw new Error(isHtml
          ? `Admin API returned an HTML response (HTTP ${response.status}). Check the API deployment and endpoint.`
          : `Admin API returned an invalid response (HTTP ${response.status}).`);
      }
      if (!response.ok) throw new Error(data.error ?? `Admin sign-in failed (HTTP ${response.status})`);
      if (!data.token) throw new Error("Admin API did not return a session token.");
      await loadOverview(data.token);
      await mobileStorage.setToken(data.token);
      setPassword("");
      setShowPassword(false);
      setToken(data.token);
    } catch (e) { setError(e instanceof Error ? e.message : "Connection failed"); }
    finally { setBusy(false); }
  }

  async function refresh() {
    if (!token) return;
    setBusy(true); setError("");
    try {
      if (activeTab === "orders") await Promise.all([loadOrders(token), loadRiders(token)]);
      else if (activeTab === "riders") await loadRiders(token);
      else if (activeTab === "products") await loadCategories();
      else if (activeTab === "refunds") await loadRefunds(token);
      else await loadOverview(token);
    }
    catch (e) { setError(e instanceof Error ? e.message : "Refresh failed"); }
    finally { setBusy(false); }
  }

  async function openTab(tab: AdminTab) {
    setActiveTab(tab);
    setMenuOpen(false);
    if (!token) return;
    setBusy(true); setError("");
    try {
      if (tab === "orders") await Promise.all([loadOrders(token), loadRiders(token)]);
      else if (tab === "products") await loadCategories();
      else if (tab === "refunds") await loadRefunds(token);
      else if (tab === "riders") await loadRiders(token);
      else await loadOverview(token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load section");
    } finally { setBusy(false); }
  }

  const loadRiders = useCallback(async (auth: string) => {
    const response = await fetch(`${API_URL}/admin/riders`, { headers: { Authorization: `Bearer ${auth}` } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Unable to load riders");
    setRiders((data.riders ?? []) as AdminRider[]);
  }, []);

  async function createRider() {
    if (!token) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_URL}/admin/riders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: riderName.trim(), phone: riderPhone.trim(), email: riderEmail.trim(), password: riderPassword, vehicle: riderVehicle.trim(), pincode: riderPincode.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to create rider");
      setRiderName(""); setRiderPhone(""); setRiderEmail(""); setRiderPassword(""); setRiderVehicle(""); setRiderPincode("");
      await loadRiders(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Rider creation failed"); }
    finally { setBusy(false); }
  }

  function controls(kind:"merchants"|"riders",partner:Partner){
    const actions=partner.isActive?[partner.paused?"Activate":"Pause","Deactivate","Delete"]:["Activate","Delete"];
    return actions.map(action=><Pressable key={action} disabled={busy} style={styles.secondary}
      onPress={()=>Alert.alert(action+" "+partner.name+"?",action==="Delete"?"Permanently remove access and retain order history.":action==="Pause"?"Stops new orders while existing work continues.":"This changes account access.",[
        {text:"Cancel",style:"cancel"},{text:action,onPress:async()=>{
          if(!token)return;
          setBusy(true);setError("");
          try{
            const response=await fetch(`${API_URL}/admin/${kind}/${partner.id}`,{
              headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},
              method:action==="Delete"?"DELETE":"PATCH",
              body:action==="Delete"?undefined:JSON.stringify({state:action.toLowerCase()})
            });
            if(!response.ok)throw new Error((await response.json()).error??"Could not update account");
            if(kind==="riders")await loadRiders(token);else await loadOverview(token);
          }catch(e){setError(e instanceof Error?e.message:"Could not update partner")}
          finally{setBusy(false)}
        }}
      ])}><Text style={styles.secondaryText}>{action}</Text></Pressable>);
  }

  async function assignRider(order: AdminOrder, riderId: string | null) {
    if (!token) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_URL}/admin/orders/${order.id}/assign-rider`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ riderId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to assign rider");
      await Promise.all([loadOrders(token), loadOverview(token), loadRiders(token)]);
    } catch (e) { setError(e instanceof Error ? e.message : "Rider assignment failed"); }
    finally { setBusy(false); }
  }

  async function saveProduct(product: AdminProduct) {
    if (!token || savingProduct === product.id) return;
    const priceText = priceDrafts[product.id] ?? String((product.pricePaise / 100).toFixed(2));
    const mrpText = mrpDrafts[product.id] ?? String((product.mrpPaise / 100).toFixed(2));
    const priceRupees = Number(priceText);
    const mrpRupees = Number(mrpText);
    if (!Number.isFinite(priceRupees) || priceRupees < 1 || priceRupees > 100000 || !Number.isFinite(mrpRupees) || mrpRupees < priceRupees || mrpRupees > 100000) {
      setError("Enter valid prices. MRP must be equal to or greater than the selling price.");
      return;
    }
    setSavingProduct(product.id); setError("");
    try {
      const response = await fetch(`${API_URL}/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ pricePaise: Math.round(priceRupees * 100), mrpPaise: Math.round(mrpRupees * 100), isBestseller: product.isBestseller ?? false, isDeal: product.isDeal ?? false }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to update product");
      await loadOverview(token);
      setPriceDrafts(current => { const next = { ...current }; delete next[product.id]; return next; });
      setMrpDrafts(current => { const next = { ...current }; delete next[product.id]; return next; });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Product update failed");
    } finally { setSavingProduct(null); }
  }

  async function changeOrderStatus(order: AdminOrder, status: typeof ORDER_STATUSES[number]) {
    if (!token) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_URL}/admin/orders/${order.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to update order status");
      await Promise.all([loadOrders(token), loadOverview(token)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Order update failed");
    } finally { setBusy(false); }
  }

  async function signOut() {
    if (token) await fetch(`${API_URL}/admin/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
    await mobileStorage.setToken(null);
    setToken(null); setOverview(null); setPassword("");
    setRefunds([]); setRefundReasons({}); setRefundSearch("");
  }

  const claims = overview?.claims ?? [];
  const query = refundSearch.trim().toLowerCase();
  const visibleRefunds = activeTab === "refunds" ? refunds.filter(row => !query || [
    row.id, row.orderId, row.customerName, row.customerPhone, row.gatewayOrderId, row.gatewayPaymentId,
    row.gatewayRefundId, row.paymentStatus, row.gatewayRefundStatus, row.refundReason, row.refundAdminName,
  ].some(value => value?.toLowerCase().includes(query))) : [];
  const refundLocked = busy || refundBusyId !== null;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={!token ? [styles.content, styles.authContent] : styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>OMINO <Text style={styles.accent}>ADMIN</Text></Text>
        <Text style={styles.sub}>ArcOrganization · Operations console</Text>
        {!authReady ? <LoadingMark label="Restoring your session…" /> : !token ? (
          <Animated.View entering={enterPanel} style={[styles.panel, { width: "100%", maxWidth: 480, alignSelf: "center" }]}>
            <Text style={styles.heading}>Administrator sign in</Text>
            <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Admin email" placeholderTextColor="#A1A1AA" style={styles.input} />
            <View style={styles.passwordRow}><TextInput value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} placeholder="Password" placeholderTextColor="#A1A1AA" style={[styles.input, styles.passwordInput]} /><Pressable accessibilityRole="button" onPress={() => setShowPassword(v => !v)} style={styles.visibilityButton}><Text style={styles.visibilityText}>{showPassword ? "Hide" : "Show"}</Text></Pressable></View>
            <Pressable disabled={busy || !email || !password} onPress={signIn} style={styles.primary}>{busy ? <ActivityIndicator color="#101820" /> : <Text style={styles.primaryText}>Sign in securely</Text>}</Pressable>
          </Animated.View>
        ) : (
          <>
            <View style={styles.toolbar}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: menuOpen }} onPress={() => setMenuOpen(v => !v)} style={styles.secondary}><Text style={styles.secondaryText}>{menuOpen ? "Close menu" : "☰ Menu"}</Text></Pressable>
              <Text style={styles.heading}>{activeTab === "pricing" ? "Pricing" : activeTab === "areas" ? "Service areas" : activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}</Text>
              <Pressable accessibilityRole="button" onPress={refresh} disabled={busy}><Text style={styles.link}>Refresh</Text></Pressable>
            </View>
            {menuOpen && <View style={styles.menuPanel}>
              {([{ title: "Operations", items: [["overview", "Overview"], ["orders", "Orders"], ["products", "Products"], ["areas", "Service areas"]] }, { title: "Partners", items: [["applications", "Approvals"], ["merchants", "Merchants"], ["riders", "Riders"]] }, { title: "Finance", items: [["pricing", "Pricing & charges"]] }, { title: "Growth & support", items: [["coupons", "Coupons"], ["shop", "Shop homepage"], ["banners", "Banners"], ["announcements", "Announcements"], ["support", "Support"], ["refunds", "Refunds"]] }] as { title: string; items: [AdminTab, string][] }[]).map(group => <View key={group.title} style={{ gap: 8 }}>
                <Text style={styles.menuHeading}>{group.title}</Text>
                <View style={styles.grid}>{group.items.map(([id, label]) => <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: activeTab === id }} onPress={() => void openTab(id)} style={[styles.menuItem, activeTab === id && styles.tabActive]}><Text style={[styles.tabText, activeTab === id && styles.tabTextActive]}>{label}{id === "applications" ? " (" + (overview?.applications?.length ?? 0) + ")" : ""}</Text></Pressable>)}</View>
              </View>)}
            </View>}
            {busy && <ActivityIndicator color="#176B38" />}
            {activeTab === "pricing" ? <PricingPanel token={token} /> : (activeTab === "applications" || activeTab === "merchants") ? (
              <View style={{ gap: 12 }}>
                {activeTab==="merchants"&&overview?.merchants?.map(m=><View key={m.id} style={styles.productCard}>
                  <Text style={styles.orderTitle}>{m.name} · {!m.isActive?"Inactive":m.paused?"Paused":"Active"}</Text>
                  {controls("merchants",m)}</View>)}
                <Text style={styles.heading}>{activeTab === "merchants" ? "Merchant approvals" : "Rider and merchant approvals"}</Text>
                {(overview?.applications ?? []).filter(item => activeTab !== "merchants" || item.role === "merchant").map(item => (
                  <View key={item.id} style={styles.panel}>
                    <Text style={styles.heading}>{item.name} · {item.role}</Text>
                    <Text style={styles.muted}>{item.email} · {item.phone}</Text>
                    <Text style={styles.muted}>{item.details}</Text>
                    <Pressable disabled={busy} style={styles.primary} onPress={() => reviewApplication(item, "approve")}><Text style={styles.primaryText}>Approve account</Text></Pressable>
                    <Pressable disabled={busy} onPress={() => reviewApplication(item, "reject")}><Text style={styles.link}>Reject application</Text></Pressable>
                  </View>
                ))}
                {!(overview?.applications ?? []).some(item => activeTab !== "merchants" || item.role === "merchant") && <Text style={styles.muted}>No applications waiting for approval.</Text>}
              </View>
            ) : activeTab === "overview" ? (
              <>
                <Text style={styles.heading}>Partner applications · {overview?.applications?.length ?? 0}</Text>
                {overview?.applications?.map(item => (
                  <View key={item.id} style={styles.panel}>
                    <Text style={styles.heading}>{item.name} · {item.role}</Text>
                    <Text style={styles.muted}>{item.email} · {item.phone}</Text>
                    <Text style={styles.muted}>{item.details}</Text>
                    <Pressable disabled={busy} style={styles.primary} onPress={() => reviewApplication(item, "approve")}>
                      <Text style={styles.primaryText}>Approve account</Text>
                    </Pressable>
                    <Pressable disabled={busy} onPress={() => reviewApplication(item, "reject")}>
                      <Text style={styles.link}>Reject application</Text>
                    </Pressable>
                  </View>
                ))}
                {overview ? (
                  <View style={styles.grid}>
                    <Metric label="Revenue" value={money(overview.stats.revenuePaise)} />
                    <Metric label="Total orders" value={String(overview.stats.totalOrders)} />
                    <Metric label="Active orders" value={String(overview.stats.activeOrders)} />
                    <Metric label="Products" value={String(overview.stats.totalProducts)} />
                    <Metric label="Service areas" value={String(overview.stats.serviceAreasCount)} />
                  </View>
                ) : <Text style={styles.muted}>Dashboard data is not loaded yet.</Text>}
                <Text style={styles.heading}>Recent orders</Text>
                {(overview?.orders ?? []).slice(0, 10).map(order => (
                  <View key={order.id} style={styles.order}>
                    <View style={{ flex: 1 }}><Text style={styles.orderTitle}>Order #{order.id.slice(0, 8)}</Text><Text style={styles.muted}>{order.status.replaceAll("_", " ")} · {order.paymentMethod.toUpperCase()}</Text></View>
                    <Text style={styles.amount}>{money(order.bill.grandTotalPaise)}</Text>
                  </View>
                ))}
                <Pressable onPress={() => openTab("orders")} style={styles.secondary}><Text style={styles.secondaryText}>Manage all orders</Text></Pressable>
              </>
            ) : activeTab === "orders" ? (
              <>
                <Text style={styles.sectionHint}>Review orders and update their fulfilment status.</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
                  {["all", ...ORDER_STATUSES].map(status => (
                    <Pressable key={status} onPress={() => setStatusFilter(status)} style={[styles.filter, statusFilter === status && styles.filterActive]}>
                      <Text style={[styles.filterText, statusFilter === status && styles.filterTextActive]}>{status === "all" ? "All" : status.replaceAll("_", " ")}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                {adminOrders.filter(order => statusFilter === "all" || order.status === statusFilter).map(order => (
                  <View key={order.id} style={styles.orderCard}>
                    <View style={styles.orderTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.orderTitle}>Order #{order.id.slice(0, 8)}</Text>
                        <Text style={styles.muted}>{new Date(order.createdAt).toLocaleString()} · {order.paymentMethod.toUpperCase()}</Text>
                      </View>
                      <Text style={styles.amount}>{money(order.bill.grandTotalPaise)}</Text>
                    </View>
                    {!!order.address && <Text style={styles.muted}>{order.address.city ?? "Delivery"} · {order.address.pincode ?? ""}</Text>}
                    {!!order.items?.length && <Text style={styles.itemSummary}>{order.items.map(item => `${item.quantity}× ${item.name}`).join("  ·  ")}</Text>}
                    <View style={styles.statusRow}>
                      <Text style={styles.statusLabel}>{order.status.replaceAll("_", " ")}</Text>
                      <Text style={styles.muted}>{order.paymentStatus ?? order.paymentMethod.toUpperCase()}</Text>
                    </View>
                    {(order.status === "placed" || order.status === "packing") && (
                      <View style={{ gap: 7 }}>
                        <Text style={styles.fieldLabel}>Delivery rider · {order.address?.pincode ?? "Pincode unavailable"}</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
                          <Pressable disabled={busy} onPress={() => assignRider(order, null)} style={[styles.filter, !order.assignedRiderId && styles.filterActive]}>
                            <Text style={[styles.filterText, !order.assignedRiderId && styles.filterTextActive]}>Unassigned</Text>
                          </Pressable>
                          {riders.filter(r => r.isActive && !r.paused && r.pincode === order.address?.pincode).map(rider => (
                            <Pressable key={rider.id} disabled={busy} onPress={() => assignRider(order, rider.id)} style={[styles.filter, order.assignedRiderId === rider.id && styles.filterActive]}>
                              <Text style={[styles.filterText, order.assignedRiderId === rider.id && styles.filterTextActive]}>{rider.name}</Text>
                            </Pressable>
                          ))}
                        </ScrollView>
                      </View>
                    )}
                    {order.status !== "delivered" && order.status !== "cancelled" && (
                      <View style={styles.actionRow}>
                        {order.status === "placed" && <Pressable disabled={busy} onPress={() => changeOrderStatus(order, "packing")} style={styles.action}><Text style={styles.actionText}>Start packing</Text></Pressable>}
                        {order.status === "placed" && <Pressable disabled={busy} onPress={() => Alert.alert("Cancel this order?", "This will cancel the order, restore its inventory, and process any eligible payment return to the customer's wallet.", [{ text: "Keep order", style: "cancel" }, { text: "Confirm cancellation", style: "destructive", onPress: () => { void changeOrderStatus(order, "cancelled"); } }])} style={styles.cancelAction}><Text style={styles.cancelText}>Cancel</Text></Pressable>}
                      </View>
                    )}
                  </View>
                ))}
                {!adminOrders.length && !busy && <Text style={styles.muted}>No orders found.</Text>}
              </>
            ) : activeTab === "products" ? (
              <>
                <View style={styles.toolbar}>
                  <Text style={styles.sectionHint}>Manage catalogue, product photos and pricing.</Text>
                  <Pressable onPress={() => { setShowProductForm((value) => !value); if (!categories.length) loadCategories().catch(e => setError(e instanceof Error ? e.message : "Category loading failed")); }} style={styles.primary}>
                    <Text style={styles.primaryText}>{showProductForm ? "Close form" : "+ Add product"}</Text>
                  </Pressable>
                </View>
                <Pressable onPress={() => setManageCategories(value => !value)} style={styles.secondary}>
                  <Text style={styles.secondaryText}>{manageCategories ? "Close categories" : "Create & manage categories"}</Text>
                </Pressable>
                {manageCategories && (
                  <View style={styles.categoryCreate}>
                    <Text style={styles.orderTitle}>Create category</Text>
                    <TextInput value={newCategoryName} onChangeText={setNewCategoryName} maxLength={60} placeholder="Category name" placeholderTextColor="#A1A1AA" style={styles.input} />
                    <Text style={styles.fieldLabel}>Parent category</Text>
                    <ScrollView horizontal>
                      {[{ id: "", name: "None (main category)" }, ...categories].map(parent => (
                        <Pressable key={parent.id} onPress={() => setCategoryParent(parent.id)} style={[styles.filter, categoryParent === parent.id && styles.filterActive]}>
                          <Text style={[styles.filterText, categoryParent === parent.id && styles.filterTextActive]}>{parent.name}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    <PhotoPicker label="category" value={categoryImage} onChange={setCategoryImage} disabled={creatingCategory} />
                    <Pressable disabled={creatingCategory || newCategoryName.trim().length < 2} onPress={createCategory} style={styles.primary}>
                      <Text style={styles.primaryText}>{creatingCategory ? "Creating…" : "Create category"}</Text>
                    </Pressable>
                    {categories.flatMap(parent => [parent, ...(parent.children ?? [])].map(category => (
                      <View key={category.id} style={styles.panel}>
                        <Text style={styles.fieldLabel}>{parent === category ? parent.name : parent.name + " / " + category.name}</Text>
                        <ReplacePhoto label="category" current={category.imageUrl} save={image => replacePhoto("categories", category.id, image)} />
                      </View>
                    )))}
                  </View>
                )}
                {showProductForm && (
                  <View style={styles.panel}>
                    <Text style={styles.orderTitle}>Create product</Text>
                    <Text style={styles.fieldLabel}>Product name</Text>
                    <TextInput value={newProduct.name} onChangeText={v => setNewProduct(p => ({ ...p, name: v }))} placeholder="e.g. Farm Fresh Milk" placeholderTextColor="#A1A1AA" style={styles.input} />
                    <Text style={styles.fieldLabel}>Brand</Text>
                    <TextInput value={newProduct.brand} onChangeText={v => setNewProduct(p => ({ ...p, brand: v }))} placeholder="Brand name" placeholderTextColor="#A1A1AA" style={styles.input} />
                    <Text style={styles.fieldLabel}>Description</Text>
                    <TextInput value={newProduct.description} onChangeText={v => setNewProduct(p => ({ ...p, description: v }))} placeholder="Product description (optional)" placeholderTextColor="#A1A1AA" style={styles.input} />
                    <Text style={styles.fieldLabel}>Category</Text>
                    <View style={styles.filters}>
                      {categoryOptions.map(category => (
                        <Pressable key={category.id} disabled={busy} onPress={() => setNewProduct(p => ({ ...p, categoryId: category.id }))} style={[styles.filter, newProduct.categoryId === category.id && styles.filterActive]}>
                          <Text style={[styles.filterText, newProduct.categoryId === category.id && styles.filterTextActive]}>{category.name}</Text>
                        </Pressable>
                      ))}
                    </View>

                    <Text style={styles.fieldLabel}>Selling price (₹) and MRP (₹)</Text>
                    <View style={styles.productFields}>
                      <TextInput value={newProduct.price} onChangeText={v => setNewProduct(p => ({ ...p, price: v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1") }))} keyboardType="decimal-pad" placeholder="Selling price" placeholderTextColor="#A1A1AA" style={[styles.input, { flex: 1 }]} />
                      <TextInput value={newProduct.mrp} onChangeText={v => setNewProduct(p => ({ ...p, mrp: v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1") }))} keyboardType="decimal-pad" placeholder="MRP" placeholderTextColor="#A1A1AA" style={[styles.input, { flex: 1 }]} />
                    </View>
                    <Text style={styles.fieldLabel}>Unit</Text>
                    <TextInput value={newProduct.unit} onChangeText={v => setNewProduct(p => ({ ...p, unit: v }))} placeholder="1 pc / 500 g" placeholderTextColor="#A1A1AA" style={styles.input} />
                    <Text style={styles.fieldLabel}>Product photo (optional)</Text>
                    <PhotoPicker label="product" value={productImage} onChange={setProductImage} disabled={busy} />
                    <TextInput value={productEmoji} onChangeText={setProductEmoji} maxLength={8} placeholder="Emoji (optional)" placeholderTextColor="#A1A1AA" style={styles.input} />
                    <View style={styles.actionRow}>
                      <Pressable onPress={() => setNewProduct(p => ({ ...p, isBestseller: !p.isBestseller }))} style={[styles.filter, newProduct.isBestseller && styles.filterActive]}><Text style={[styles.filterText, newProduct.isBestseller && styles.filterTextActive]}>Bestseller {newProduct.isBestseller ? "✓" : ""}</Text></Pressable>
                      <Pressable onPress={() => setNewProduct(p => ({ ...p, isDeal: !p.isDeal }))} style={[styles.filter, newProduct.isDeal && styles.filterActive]}><Text style={[styles.filterText, newProduct.isDeal && styles.filterTextActive]}>Deal {newProduct.isDeal ? "✓" : ""}</Text></Pressable>
                    </View>
                    <Pressable disabled={busy} onPress={createProduct} style={[styles.primary, busy && { opacity: 0.5 }]}><Text style={styles.primaryText}>{busy ? "Adding..." : "Add product to catalogue"}</Text></Pressable>
                  </View>
                )}
                <TextInput value={productSearch} onChangeText={setProductSearch} placeholder="Search products or brands" placeholderTextColor="#A1A1AA" style={styles.input} />
                {(overview?.products ?? []).filter(product => `${product.name} ${product.brand}`.toLowerCase().includes(productSearch.trim().toLowerCase())).map(product => (
                  <View key={product.id} style={styles.productCard}>
                    <View style={styles.orderTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.orderTitle}>{product.name}</Text>
                        <Text style={styles.muted}>{product.brand} · {product.unit}</Text>
                      </View>
                    </View>
                    <ReplacePhoto label="product" current={product.imageUrl ?? `/products/${product.id}/image`} save={image => replacePhoto("products", product.id, image)} />
                    <View style={styles.productFields}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fieldLabel}>Selling price (₹)</Text>
                        <TextInput value={priceDrafts[product.id] ?? String((product.pricePaise / 100).toFixed(2))} editable={savingProduct !== product.id} onChangeText={value => setPriceDrafts(current => ({ ...current, [product.id]: value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1") }))} keyboardType="decimal-pad" style={styles.smallInput} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fieldLabel}>MRP (₹)</Text>
                        <TextInput value={mrpDrafts[product.id] ?? String((product.mrpPaise / 100).toFixed(2))} editable={savingProduct !== product.id} onChangeText={value => setMrpDrafts(current => ({ ...current, [product.id]: value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1") }))} keyboardType="decimal-pad" style={styles.smallInput} />
                      </View>
                    </View>
                    <View style={styles.actionRow}>
                      <Pressable disabled={savingProduct === product.id} onPress={() => saveProduct({ ...product, isBestseller: !(product.isBestseller ?? false) })} style={[styles.filter, product.isBestseller && styles.filterActive, savingProduct === product.id && { opacity: 0.5 }]}><Text style={[styles.filterText, product.isBestseller && styles.filterTextActive]}>Bestseller {product.isBestseller ? "✓" : ""}</Text></Pressable>
                      <Pressable disabled={savingProduct === product.id} onPress={() => saveProduct({ ...product, isDeal: !(product.isDeal ?? false) })} style={[styles.filter, product.isDeal && styles.filterActive, savingProduct === product.id && { opacity: 0.5 }]}><Text style={[styles.filterText, product.isDeal && styles.filterTextActive]}>Deal {product.isDeal ? "✓" : ""}</Text></Pressable>
                    </View>
                    <Pressable disabled={savingProduct === product.id} onPress={() => saveProduct(product)} style={[styles.action, savingProduct === product.id && { opacity: 0.5 }]}>
                      <Text style={styles.actionText}>{savingProduct === product.id ? "Saving..." : "Save changes"}</Text>
                    </Pressable>
                  </View>
                ))}
                {!!overview?.products?.length && !overview.products.some(product => `${product.name} ${product.brand}`.toLowerCase().includes(productSearch.trim().toLowerCase())) && <Text style={styles.muted}>No products match “{productSearch.trim()}”. Try another name or brand.</Text>}{!overview?.products?.length && !busy && <Text style={styles.muted}>No products returned by the API.</Text>}
              </>
            ) : activeTab === "support" ? (
              <>
                <Text style={styles.heading}>Support claims · {claims.filter(claim => claim.status === "open").length} open</Text>
                <Text style={styles.sectionHint}>Wallet refunds are paused. Keep pending refund requests open.</Text>
                {claims.map(claim => (
                  <View key={claim.id} style={styles.productCard}>
                    <Text style={styles.orderTitle}>Order #{claim.orderId.slice(0, 8)} · {money(claim.amountPaise)}</Text>
                    <Text style={styles.muted}>{claim.status.toUpperCase()} · {new Date(claim.createdAt).toLocaleString()}</Text>
                    <Text style={styles.fieldLabel}>{claim.reason}</Text>
                    <Text selectable style={styles.muted}>Customer {claim.userId}</Text>
                    {claim.status === "open" && (
                      <View style={styles.actionRow}>
                        <Pressable disabled={busy} onPress={() => resolveClaim(claim, "rejected")} style={styles.cancelAction}>
                          <Text style={styles.cancelText}>Reject claim</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                ))}
                {!claims.length && !busy && !error && <Text style={styles.muted}>No support claims.</Text>}
              </>
            ) : activeTab === "refunds" ? (
              <>
                <Text style={styles.heading}>Refund ledger · {visibleRefunds.length}</Text>
                <TextInput value={refundSearch} onChangeText={setRefundSearch} autoCapitalize="none"
                  placeholder="Search customer, order, payment or status" placeholderTextColor="#A1A1AA" style={styles.input} />
                {visibleRefunds.map(row => {
                  const reason = refundReasons[row.id] ?? "";
                  const disabled = refundLocked || reason.trim().length < 5;
                  return (
                    <View key={row.id} style={styles.productCard}>
                      <Text style={styles.orderTitle}>{row.customerName || row.customerPhone} · {money(row.amountPaise)}</Text>
                      <Text selectable style={styles.muted}>{row.customerPhone} · {row.orderId ? "Order #" + row.orderId.slice(0, 8) : row.purpose}</Text>
                      <Text style={styles.fieldLabel}>Payment · {row.paymentStatus}</Text>
                      <Text selectable style={styles.muted}>Razorpay order {row.gatewayOrderId}</Text>
                      {!!row.gatewayPaymentId && <Text selectable style={styles.muted}>Payment {row.gatewayPaymentId}</Text>}
                      {!!row.walletCreditedAt && <Text style={styles.muted}>Wallet credited {new Date(row.walletCreditedAt).toLocaleString()}</Text>}
                      {!!row.refundReason && <Text style={styles.muted}>Reason · {row.refundReason}</Text>}
                      {!!row.refundAuditStatus && <Text style={styles.muted}>Audit · {row.refundAuditStatus} · {row.refundAdminName || "Unknown admin"}</Text>}
                      {row.gatewayRefundId ? (
                        <>
                          <Text selectable style={styles.fieldLabel}>Refund {row.gatewayRefundId} · {row.gatewayRefundStatus || "Unknown"}</Text>
                          {row.gatewayRefundAmountPaise != null && <Text style={styles.muted}>Refund amount · {money(row.gatewayRefundAmountPaise)}</Text>}
                          {!!row.gatewayRefundUpdatedAt && <Text style={styles.muted}>Updated {new Date(row.gatewayRefundUpdatedAt).toLocaleString()}</Text>}
                          <Pressable disabled={refundLocked} onPress={() => reconcileRefund(row)} style={styles.secondary}>
                            <Text style={styles.secondaryText}>{refundBusyId === row.gatewayRefundId ? "Checking…" : "Reconcile with Razorpay"}</Text>
                          </Pressable>
                        </>
                      ) : canIssueRefund(row) && (
                        <>
                          <TextInput value={reason} editable={!refundLocked} maxLength={500} multiline
                            onChangeText={value => setRefundReasons(previous => ({ ...previous, [row.id]: value }))}
                            placeholder="Refund reason (5–500 characters)" placeholderTextColor="#A1A1AA" style={styles.input} />
                          <Pressable disabled={disabled} onPress={() => issueRefund(row)} style={[styles.cancelAction, disabled && { opacity: 0.5 }]}>
                            <Text style={styles.cancelText}>{refundBusyId === row.id ? "Submitting…" : row.paymentStatus === "refund_requested" ? "Retry same refund request" : "Issue full refund"}</Text>
                          </Pressable>
                        </>
                      )}
                    </View>
                  );
                })}
                {!visibleRefunds.length && !busy && !error && <Text style={styles.muted}>{query ? "No matching payments." : "No payments in the refund ledger."}</Text>}
              </>
            ) : activeTab === "shop" ? (
              <ShopEditor token={token ?? ""} />
            ) : activeTab === "banners" ? (
              <>
                <Text style={styles.sectionHint}>Manage homepage banners shown to customers.</Text>
                <View style={styles.panel}>
                  <Text style={styles.orderTitle}>{editingBannerId ? "Edit homepage banner" : "Create homepage banner"}</Text>
                  <TextInput value={bannerTitle} onChangeText={setBannerTitle} placeholder="Banner title" placeholderTextColor="#A1A1AA" style={styles.input} maxLength={60} />
                  <TextInput value={bannerSubtitle} onChangeText={setBannerSubtitle} placeholder="Banner subtitle" placeholderTextColor="#A1A1AA" style={styles.input} maxLength={100} />
                  <View style={styles.productFields}>
                    <TextInput value={bannerEmoji} onChangeText={setBannerEmoji} placeholder="Emoji (optional)" placeholderTextColor="#A1A1AA" style={[styles.input, { flex: 1 }]} maxLength={8} />
                    <TextInput value={bannerTint} onChangeText={setBannerTint} autoCapitalize="none" placeholder="#1f4d3a" placeholderTextColor="#A1A1AA" style={[styles.input, { flex: 1 }]} maxLength={7} />
                  </View>
                  <PhotoPicker label="banner" value={bannerImage} onChange={setBannerImage} disabled={busy}
                    current={currentBannerPhoto} />
                  <View style={[styles.bannerPreview, { backgroundColor: /^#[0-9a-fA-F]{6}$/.test(bannerTint) ? bannerTint : "#1f4d3a" }]}>
                    {bannerPreview ? <Image source={{ uri: photoUrl(bannerPreview) }} style={{ width: 96, height: 64 }} contentFit="contain" /> : <Text style={styles.bannerEmoji}>{bannerEmoji || "🧺"}</Text>}
                    <View style={{ flex: 1 }}><Text style={styles.bannerTitle}>{bannerTitle || "Your banner title"}</Text><Text style={styles.bannerSubtitle}>{bannerSubtitle || "Your customer-facing message"}</Text></View>
                  </View>
                  <Pressable disabled={busy || bannerTitle.trim().length < 2 || bannerSubtitle.trim().length < 2} onPress={saveBanner} style={styles.primary}><Text style={styles.primaryText}>{editingBannerId ? "Save banner" : "Create banner"}</Text></Pressable>
                  {editingBannerId && <Pressable disabled={busy} onPress={resetBanner} style={styles.secondary}><Text style={styles.secondaryText}>Cancel editing</Text></Pressable>}
                </View>
                <View style={styles.grid}><Metric label="Homepage banners" value={String(overview?.banners?.length ?? 0)} /></View>
                {[...(overview?.banners ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map((banner, index, ordered) => (
                  <View key={banner.id} style={styles.productCard}>
                    <View style={[styles.bannerPreview, { backgroundColor: banner.tint }]}>
                      {banner.imageUrl ? <Image source={{ uri: photoUrl(savedBannerPhoto(banner) || banner.imageUrl) }} style={{ width: 96, height: 64 }} contentFit="contain" /> : <Text style={styles.bannerEmoji}>{banner.emoji}</Text>}
                      <View style={{ flex: 1 }}><Text style={styles.bannerTitle}>{banner.title}</Text><Text style={styles.bannerSubtitle}>{banner.subtitle}</Text></View>
                    </View>
                    <Text style={styles.muted}>Display position {index + 1} · Sort order {banner.sortOrder}</Text>
                    <View style={styles.actionRow}>
                      <Pressable disabled={busy || index === 0} onPress={() => moveBanner(banner, -1)} style={styles.action}><Text style={styles.actionText}>Move up</Text></Pressable>
                      <Pressable disabled={busy || index === ordered.length - 1} onPress={() => moveBanner(banner, 1)} style={styles.action}><Text style={styles.actionText}>Move down</Text></Pressable>
                      <Pressable disabled={busy} onPress={() => editBanner(banner)} style={styles.secondary}><Text style={styles.secondaryText}>Edit</Text></Pressable>
                      <Pressable disabled={busy} onPress={() => deleteBanner(banner)} style={styles.cancelAction}><Text style={styles.cancelText}>Delete</Text></Pressable>
                    </View>
                  </View>
                ))}
                {!overview?.banners?.length && !busy && <Text style={styles.muted}>No homepage banners created yet.</Text>}
              </>
            ) : activeTab === "announcements" ? (
              <>
                <Text style={styles.sectionHint}>Send an in-app announcement to every OMINO customer. Sending is immediate and cannot be undone.</Text>
                <View style={styles.panel}>
                  <Text style={styles.orderTitle}>New customer announcement</Text>
                  <TextInput value={announcementTitle} onChangeText={setAnnouncementTitle} placeholder="Announcement title" placeholderTextColor="#A1A1AA" style={styles.input} maxLength={80} />
                  <Text style={styles.muted}>{announcementTitle.length}/80 characters</Text>
                  <TextInput value={announcementBody} onChangeText={setAnnouncementBody} placeholder="Write your message to customers..." placeholderTextColor="#A1A1AA" style={[styles.input, { minHeight: 120, textAlignVertical: "top" }]} multiline maxLength={240} />
                  <Text style={styles.muted}>{announcementBody.length}/240 characters</Text>
                  <View style={styles.bannerPreview}>
                    <Text style={styles.bannerEmoji}>📣</Text>
                    <View style={{ flex: 1 }}><Text style={styles.bannerTitle}>{announcementTitle || "Announcement preview"}</Text><Text style={styles.bannerSubtitle}>{announcementBody || "Your message will appear in customer notifications."}</Text></View>
                  </View>
                  <Pressable disabled={busy || announcementTitle.trim().length < 2 || announcementBody.trim().length < 2} onPress={sendAnnouncement} style={styles.primary}><Text style={styles.primaryText}>Review & send to all customers</Text></Pressable>
                </View>
              </>
            ) : activeTab === "areas" ? (
              <>
                <Text style={styles.sectionHint}>Manage delivery pincodes, local service hubs and customer-facing delivery estimates.</Text>
                <View style={styles.panel}>
                  <Text style={styles.orderTitle}>Add service area</Text>
                  <TextInput value={areaPincode} onChangeText={value => setAreaPincode(value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit pincode" placeholderTextColor="#A1A1AA" keyboardType="number-pad" maxLength={6} style={styles.input} />
                  <TextInput value={areaCity} onChangeText={setAreaCity} placeholder="City" placeholderTextColor="#A1A1AA" style={styles.input} maxLength={60} />
                  <TextInput value={areaStoreName} onChangeText={setAreaStoreName} placeholder="Dark store / hub name" placeholderTextColor="#A1A1AA" style={styles.input} maxLength={80} />
                  <TextInput value={areaEta} onChangeText={value => setAreaEta(value.replace(/\D/g, "").slice(0, 2))} placeholder="ETA in minutes (5–60)" placeholderTextColor="#A1A1AA" keyboardType="number-pad" style={styles.input} />
                  <Pressable disabled={busy || areaPincode.length !== 6 || areaCity.trim().length < 2 || areaStoreName.trim().length < 2} onPress={createServiceArea} style={styles.primary}><Text style={styles.primaryText}>Save service area</Text></Pressable>
                </View>
                <Text style={styles.heading}>Configured areas · {overview?.serviceAreas?.length ?? 0}</Text>
                {(overview?.serviceAreas ?? []).map(area => (
                  <View key={area.id} style={styles.productCard}>
                    <View style={styles.orderTop}><View style={{ flex: 1 }}><Text style={styles.orderTitle}>{area.pincode} · {area.city}</Text><Text style={styles.muted}>{area.storeName} · {area.etaMinutes} mins ETA</Text></View><Pressable disabled={busy} onPress={() => deleteServiceArea(area)} style={styles.cancelAction}><Text style={styles.cancelText}>Remove</Text></Pressable></View>
                  </View>
                ))}
                {!overview?.serviceAreas?.length && !busy && <Text style={styles.muted}>No service areas configured.</Text>}
              </>
            ) : activeTab === "coupons" ? (
              <>
                <Text style={styles.sectionHint}>Create promotional codes and pause or remove offers without changing the customer app.</Text>
                <View style={styles.panel}>
                  <Text style={styles.orderTitle}>Create coupon</Text>
                  <TextInput value={couponCode} onChangeText={value => setCouponCode(value.toUpperCase().replace(/\s/g, "").slice(0, 24))} placeholder="Coupon code (e.g. SAVE40)" placeholderTextColor="#A1A1AA" autoCapitalize="characters" style={styles.input} maxLength={24} />
                  <TextInput value={couponLabel} onChangeText={setCouponLabel} placeholder="Offer label" placeholderTextColor="#A1A1AA" style={styles.input} maxLength={60} />
                  <TextInput value={couponDescription} onChangeText={setCouponDescription} placeholder="Short offer description" placeholderTextColor="#A1A1AA" style={styles.input} maxLength={140} />
                  <Text style={styles.fieldLabel}>Discount type</Text>
                  <View style={styles.actionRow}>
                    {(["flat", "percent", "free_delivery"] as const).map(type => <Pressable key={type} onPress={() => setCouponType(type)} style={[styles.filter, couponType === type && styles.filterActive]}><Text style={[styles.filterText, couponType === type && styles.filterTextActive]}>{type === "flat" ? "Flat ₹" : type === "percent" ? "% off" : "Free delivery"}</Text></Pressable>)}
                  </View>
                  {couponType !== "free_delivery" && <TextInput value={couponValue} onChangeText={setCouponValue} placeholder={couponType === "percent" ? "Percentage (1–100)" : "Discount amount (₹)"} placeholderTextColor="#A1A1AA" keyboardType="decimal-pad" style={styles.input} />}
                  <View style={styles.productFields}>
                    <TextInput value={couponMinOrder} onChangeText={setCouponMinOrder} placeholder="Minimum order (₹)" placeholderTextColor="#A1A1AA" keyboardType="decimal-pad" style={[styles.input, { flex: 1 }]} />
                    <TextInput value={couponMaxDiscount} onChangeText={setCouponMaxDiscount} placeholder="Max discount (₹)" placeholderTextColor="#A1A1AA" keyboardType="decimal-pad" style={[styles.input, { flex: 1 }]} />
                  </View>
                  <Pressable disabled={busy || couponCode.trim().length < 3 || couponLabel.trim().length < 2 || couponDescription.trim().length < 2} onPress={createCoupon} style={styles.primary}><Text style={styles.primaryText}>Create coupon</Text></Pressable>
                </View>
                <Text style={styles.heading}>Coupons · {overview?.coupons?.length ?? 0}</Text>
                {(overview?.coupons ?? []).map(coupon => (
                  <View key={coupon.id} style={styles.productCard}>
                    <View style={styles.orderTop}><View style={{ flex: 1 }}><Text style={styles.orderTitle}>{coupon.code} · {coupon.label}</Text><Text style={styles.muted}>{coupon.description}</Text><Text style={styles.muted}>Min order {money(coupon.minOrderPaise)} · {coupon.discountType === "percent" ? coupon.discountValue + "% off" : coupon.discountType === "free_delivery" ? "Free delivery" : money(coupon.discountValue)}</Text></View><Text style={[styles.stockBadge, coupon.isActive ? styles.stockGood : styles.stockEmpty]}>{coupon.isActive ? "Active" : "Paused"}</Text></View>
                    <View style={styles.actionRow}><Pressable disabled={busy} onPress={() => toggleCoupon(coupon)} style={styles.action}><Text style={styles.actionText}>{coupon.isActive ? "Pause coupon" : "Enable coupon"}</Text></Pressable><Pressable disabled={busy} onPress={() => deleteCoupon(coupon)} style={styles.cancelAction}><Text style={styles.cancelText}>Delete</Text></Pressable></View>
                  </View>
                ))}
                {!overview?.coupons?.length && !busy && <Text style={styles.muted}>No coupons created yet.</Text>}
              </>
            ) : (
              <>
                <Text style={styles.sectionHint}>Create rider profiles and manage delivery access. Riders can only be assigned to orders in their registered pincode.</Text>
                <View style={styles.panel}>
                  <Text style={styles.orderTitle}>Add delivery rider</Text>
                  <TextInput value={riderName} onChangeText={setRiderName} placeholder="Full name" placeholderTextColor="#A1A1AA" style={styles.input} />
                  <TextInput value={riderPhone} onChangeText={setRiderPhone} placeholder="Phone number" placeholderTextColor="#A1A1AA" keyboardType="phone-pad" style={styles.input} />
                  <TextInput value={riderEmail} onChangeText={setRiderEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Rider email" placeholderTextColor="#A1A1AA" style={styles.input} />
                  <TextInput value={riderPassword} onChangeText={setRiderPassword} placeholder="Initial password (10+ characters)" placeholderTextColor="#A1A1AA" secureTextEntry style={styles.input} />
                  <TextInput value={riderVehicle} onChangeText={setRiderVehicle} placeholder="Vehicle (e.g. Scooter)" placeholderTextColor="#A1A1AA" style={styles.input} />
                  <TextInput value={riderPincode} onChangeText={value => setRiderPincode(value.replace(/\D/g, "").slice(0, 6))} placeholder="Service pincode" placeholderTextColor="#A1A1AA" keyboardType="number-pad" maxLength={6} style={styles.input} />
                  <Pressable disabled={busy || riderName.trim().length < 2 || riderPhone.trim().length < 6 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(riderEmail.trim()) || riderPassword.length < 10 || riderVehicle.trim().length < 2 || !/^\d{6}$/.test(riderPincode)} onPress={createRider} style={styles.primary}>
                    <Text style={styles.primaryText}>Add rider</Text>
                  </Pressable>
                </View>
                <TextInput value={riderSearch} onChangeText={setRiderSearch} placeholder="Search riders, phone or pincode" placeholderTextColor="#A1A1AA" style={styles.input} />
                <View style={styles.grid}>
                  <Metric label="Total riders" value={String(riders.length)} />
                  <Metric label="Active riders" value={String(riders.filter(r => r.isActive).length)} />
                </View>
                {riders.filter(r => `${r.name} ${r.phone} ${r.pincode}`.toLowerCase().includes(riderSearch.trim().toLowerCase())).map(rider => (
                  <View key={rider.id} style={styles.productCard}>
                    <View style={styles.orderTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.orderTitle}>{rider.name}</Text>
                        <Text style={styles.muted}>{rider.phone} · {rider.vehicle}</Text>
                        <Text style={styles.muted}>Pincode {rider.pincode} · Rating {rider.rating}</Text>
                      </View>
                      <Text style={[styles.stockBadge, rider.isActive ? styles.stockGood : styles.stockEmpty]}>{!rider.isActive?"Inactive":rider.paused?"Paused":"Active"}</Text>
                    </View>
                    {controls("riders",rider)}
                  </View>
                ))}
                {!riders.length && !busy && <Text style={styles.muted}>No riders registered yet.</Text>}
              </>
            )}
            <Pressable style={styles.secondary} onPress={async()=>{
              try {
                const r=await fetch(API_URL+"/admin/auth/logout-all",{method:"POST",headers:{Authorization:"Bearer "+token}});
                if (!r.ok) throw Error();
                await signOut();
              } catch { setError("Could not revoke sessions. Please retry."); }
            }}><Text style={styles.secondaryText}>Sign out all devices</Text></Pressable>
            <Pressable onPress={signOut} style={styles.secondary}><Text style={styles.secondaryText}>Sign out</Text></Pressable>
          </>
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Text style={styles.footer}>Production app · OMINO · ArcOrganization</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function versionedPhoto(current?: string | null, version?: number) {
  return current && version && current.startsWith("/") ? current + (current.includes("?") ? "&" : "?") + "v=" + version : current;
}

function photoUrl(url: string) {
  return url.startsWith("/") ? API_URL + url : url;
}

type PhotoProps = {
  label: string;
  current?: string | null;
  value?: string;
  disabled?: boolean;
  onChange: (value?: string) => void;
};

function PhotoPicker({ label, current, value, disabled, onChange }: PhotoProps) {
  const [picking, setPicking] = useState(false);
  async function choose() {
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"], allowsEditing: label !== "banner", aspect: [1, 1], quality: 1,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) throw new Error("Choose a photo.");
      const image = await prepareMobilePhoto(asset, async (format, width, height, compress) => {
        const context = ImageManipulator.manipulate(asset.uri);
        context.resize({ width, height });
        const rendered = await context.renderAsync();
        const saved = await rendered.saveAsync({ format: format === "webp" ? SaveFormat.WEBP : SaveFormat.PNG, compress, base64: true });
        return saved.base64;
      });
      onChange(image);
    } catch (err) {
      Alert.alert("Cannot select photo", err instanceof Error ? err.message : "Try another image.");
    } finally {
      setPicking(false);
    }
  }
  const preview = value || current;
  return (
    <View style={styles.actionRow}>
      {preview && label !== "banner" && <Image source={{ uri: photoUrl(preview) }} style={{ width: 72, height: 72, borderRadius: 10 }} contentFit="contain" />}
      <Pressable disabled={disabled || picking} onPress={choose} style={styles.secondary}>
        <Text style={styles.secondaryText}>{picking ? "Preparing…" : (preview ? "Change " : "Choose ") + label + " photo"}</Text>
      </Pressable>
      {value && <Pressable disabled={disabled || picking} onPress={() => onChange()} style={styles.secondary}><Text style={styles.secondaryText}>Discard photo</Text></Pressable>}
    </View>
  );
}

function ReplacePhoto({ label, current, save }: Pick<PhotoProps, "label" | "current"> & { save: (value: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const url = versionedPhoto(current, version);
  return (
    <View>
      <PhotoPicker label={label} current={url} value={draft} onChange={setDraft} disabled={saving} />
      {draft && <Pressable disabled={saving} style={styles.action} onPress={async () => {
        setSaving(true);
        try {
          await save(draft);
          setVersion(Date.now());
          setDraft(undefined);
        } catch (err) {
          Alert.alert("Cannot save photo", err instanceof Error ? err.message : "Try again.");
        } finally {
          setSaving(false);
        }
      }}><Text style={styles.actionText}>{saving ? "Saving…" : "Save photo"}</Text></Pressable>}
    </View>
  );
}

const pricingFields = [
  ["perKmPaise","Delivery per extra km",1000],
  ["includedMeters","Distance included",100],
  ["perItemPaise","Handling per extra unit",1000],
  ["includedItems","Units included",10000],
  ["deliveryFeePaise", "Delivery fee", 1000],
  ["handlingFeePaise", "Handling fee", 1000],
  ["smallCartFeePaise", "Small-cart fee", 1000],
  ["freeDeliveryThresholdPaise", "Free delivery threshold", 100000],
  ["smallCartThresholdPaise", "Small-cart threshold", 100000],
] as const;
type PricingKey = typeof pricingFields[number][0];
const feeScale = (key:PricingKey) => key==="includedMeters" ? 1000 : key==="includedItems" ? 1 : 100;
const feeUnit = (key:PricingKey) => key==="includedMeters" ? "km" : key==="includedItems" ? "units" : "₹";
type PricingValues = Record<PricingKey, number>;
type PricingHistory = PricingValues & { id: string; changedBy: string; createdAt: string };

function PricingPanel({ token }: { token: string }) {
  const [draft, setDraft] = useState<Partial<Record<PricingKey, string>>>({});
  const [history, setHistory] = useState<PricingHistory[]>([]);
  const [active, setActive] = useState<{ id: string | null; version: number }>({ id: null, version: 0 });
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [sampleKm,setSampleKm] = useState("2.5");
  const [sampleUnits,setSampleUnits] = useState("3");
  const [previewTotal, setPreviewTotal] = useState("500");
  const load = useCallback(async () => {
    setLoading(true); setReady(false); setError("");
    try {
      const response = await fetch(API_URL + "/admin/pricing", { headers: { Authorization: "Bearer " + token } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load pricing");
      const values: Partial<Record<PricingKey, string>> = {};
      for (const [key] of pricingFields) values[key] = String((data.configuration[key] ?? 0) / feeScale(key));
      setDraft(values); setHistory(data.history ?? []); setActive({ id: data.active?.id ?? null, version: data.active?.version ?? 0 }); setReady(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load pricing"); }
    finally { setLoading(false); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    if (!ready || loading) return;
    const values = {} as PricingValues;
    for (const [key, label, max] of pricingFields) {
      const raw = (draft[key] ?? "").trim();
      const amount = Number(raw);
      if (!/^\d+(\.\d{1,3})?$/.test(raw) || (key === "includedItems" && !Number.isInteger(amount)) || (feeScale(key)===100 && (raw.split(".")[1]?.length ?? 0)>2) || !Number.isFinite(amount) || amount < 0 || amount > max) {
        setError(label + ": enter 0 to " + max + " " + feeUnit(key)); return;
      }
      values[key] = Math.round(amount * feeScale(key));
    }
    setLoading(true); setError(""); setMessage("");
    try {
      const response = await fetch(API_URL + "/admin/pricing", { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(values) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to save pricing");
      setHistory(current => [data.configuration, ...current].slice(0, 30));
      setMessage("Pricing draft saved. Customer checkout charges have not changed.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save pricing"); }
    finally { setLoading(false); }
  }
  async function previewCharges() {
    if (!/^\d+(\.\d{1,3})?$/.test(sampleKm) || Number(sampleKm)>100 ||
        !/^\d+$/.test(sampleUnits) || Number(sampleUnits)<1 || Number(sampleUnits)>10000) {
      setError("Use 0–100 km and 1–10,000 units."); return;
    }
    const amount = Number(previewTotal);
    if (!/^\d+(\.\d{1,2})?$/.test(previewTotal.trim()) || !Number.isFinite(amount) || amount < 0 || amount > 100000) {
      setError("Enter a valid sample cart amount (₹0–₹100,000).");
      return;
    }
    setLoading(true); setError(""); setPreview(null);
    try {
      const response = await fetch(API_URL + "/admin/pricing/preview", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ itemTotalPaise: Math.round(amount * 100), distanceMeters:Math.round(Number(sampleKm)*1000), itemCount:Number(sampleUnits), tipPaise: 0, hasOminoPass: false }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to preview charges");
      const bill = data.bill;
      setPreview("Cart ₹" + amount.toFixed(2) + " · Delivery ₹" + (bill.deliveryFeePaise / 100).toFixed(2) + " · Handling ₹" + (bill.handlingFeePaise / 100).toFixed(2) + " · Small-cart ₹" + (bill.smallCartFeePaise / 100).toFixed(2) + " · Total ₹" + (bill.grandTotalPaise / 100).toFixed(2));
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to preview charges"); }
    finally { setLoading(false); }
  }
  async function activate(configurationId: string | null) {
    if (loading) return;
    setLoading(true); setError(""); setMessage("");
    try {
      const response = await fetch(API_URL + "/admin/pricing/activate", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ configurationId, version: active.version }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to activate pricing");
      setActive({ id: data.active?.id ?? null, version: data.active?.version ?? active.version + 1 });
      setMessage(configurationId ? "Charges activated for customer checkout." : "Custom charges disabled; default checkout pricing restored.");
      setPreview(null);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to activate pricing"); }
    finally { setLoading(false); }
  }
  return <View style={{ gap: 12 }}>
    <View style={styles.productCard}>
      <Text style={styles.heading}>Pricing & charges</Text>
      <Text style={styles.sectionHint}>Set delivery, handling and small-cart fees. Save a draft, then activate it explicitly to apply charges at checkout. Zero rates disable add-ons. Distance is straight-line from the nearest covering centre. Each unit counts.</Text>
      {pricingFields.map(([key, label]) => <View key={key}>
        <Text style={styles.fieldLabel}>{label} ({feeUnit(key)})</Text>
        <TextInput accessibilityLabel={label} editable={ready && !loading} keyboardType="decimal-pad" value={draft[key] ?? ""} onChangeText={value => setDraft(current => ({ ...current, [key]: value }))} style={styles.input} />
      </View>)}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!!message && <Text style={styles.link}>{message}</Text>}
      <Pressable disabled={!ready || loading} style={[styles.primary, { opacity: !ready || loading ? 0.5 : 1 }]} onPress={() => Alert.alert("Save pricing draft?", "This records your settings without changing live customer charges.", [{ text: "Cancel", style: "cancel" }, { text: "Save draft", onPress: () => void save() }])}><Text style={styles.primaryText}>{loading ? "Working…" : "Save pricing draft"}</Text></Pressable>
      <Pressable disabled={loading} style={styles.secondary} onPress={() => void load()}><Text style={styles.secondaryText}>Reload saved settings</Text></Pressable>
    </View>
    <View style={styles.productCard}>
      <Text style={styles.heading}>Preview customer checkout</Text>
      <Text style={styles.sectionHint}>Preview uses the latest saved draft, which may differ from active checkout charges. Save your edits first to preview them. This does not activate charges.</Text>
      <Text style={styles.fieldLabel}>Sample distance (km)</Text>
      <TextInput keyboardType="decimal-pad" value={sampleKm} onChangeText={setSampleKm} style={styles.input} />
      <Text style={styles.fieldLabel}>Sample units</Text>
      <TextInput keyboardType="number-pad" value={sampleUnits} onChangeText={setSampleUnits} style={styles.input} />
      <Text style={styles.fieldLabel}>Sample subtotal (₹)</Text>
      <TextInput accessibilityLabel="Sample cart value in rupees" keyboardType="decimal-pad" value={previewTotal} onChangeText={setPreviewTotal} style={styles.input} />
      <Pressable disabled={loading} style={styles.secondary} onPress={() => void previewCharges()}><Text style={styles.secondaryText}>Preview charges</Text></Pressable>
      {!!preview && <Text style={styles.link}>{preview}</Text>}
    </View>
    <Text style={styles.heading}>Pricing history</Text>
    <Text style={styles.sectionHint}>{active.id ? "Custom checkout pricing active" : "Default checkout pricing active"}. Activate a saved version below to change customer charges.</Text>
    {active.id && <Pressable disabled={loading} style={styles.secondary} onPress={() => Alert.alert("Restore default charges?", "This will change customer checkout fees.", [{ text: "Cancel", style: "cancel" }, { text: "Restore defaults", onPress: () => void activate(null) }])}><Text style={styles.secondaryText}>Restore default charges</Text></Pressable>}
    {!history.length && <Text style={styles.muted}>No saved changes yet.</Text>}
    {history.map(row => <View key={row.id} style={styles.productCard}>
      <Text style={styles.orderTitle}>{new Date(row.createdAt).toLocaleString()}</Text>
      <Text style={styles.muted}>{row.changedBy}</Text>
      {pricingFields.map(([key, label]) => <View key={key} style={styles.toolbar}><Text style={styles.muted}>{label}</Text><Text style={styles.amount}>{(row[key] ?? 0)/feeScale(key)} {feeUnit(key)}</Text></View>)}
      <Pressable disabled={loading || active.id === row.id} style={[styles.primary, { opacity: loading || active.id === row.id ? 0.5 : 1 }]} onPress={() => Alert.alert("Activate these charges?", "This will change fees for new customer checkouts.", [{ text: "Cancel", style: "cancel" }, { text: "Activate", onPress: () => void activate(row.id) }])}><Text style={styles.primaryText}>{active.id === row.id ? "Active charges" : "Activate for checkout"}</Text></Pressable>
    </View>)}
  </View>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <View style={styles.metric}><Text style={styles.muted}>{label}</Text><Text style={styles.metricValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F5F8F3" },
  content: { flexGrow: 1, padding: 16, paddingBottom: 48, gap: 14 },
  authContent: { justifyContent: "center", alignItems: "center", paddingHorizontal: 20 },
  brand: { color: "#176B38", fontSize: 26, fontWeight: "900", letterSpacing: 0.5, textAlign: "center" },
  accent: { color: "#0D512A" },
  sub: { color: "#53665A", fontSize: 12, marginTop: -8, textAlign: "center" },
  panel: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DDE7DA", borderRadius: 16, padding: 18, gap: 12, marginTop: 16, width: "100%", maxWidth: 440 },
  heading: { color: "#14181F", fontSize: 18, fontWeight: "800", textAlign: "center" },
  input: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 12, padding: 12, color: "#14181F", width: "100%" },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  passwordInput: { flex: 1, minWidth: 0, width: undefined },
  visibilityButton: { borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12 },
  visibilityText: { color: "#176B38", fontWeight: "900" },
  categoryCreate: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: "#F5F8F3", borderWidth: 1, borderColor: "#DDE7DA" },
  primary: { backgroundColor: "#176B38", borderRadius: 12, padding: 13, alignItems: "center" },
  primaryText: { color: "#FFFFFF", fontWeight: "900" },
  toolbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  link: { color: "#176B38", fontWeight: "800" },
  menuPanel: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DDE7DA", borderRadius: 16, padding: 14, gap: 16 },
  menuHeading: { color: "#53665A", fontSize: 12, fontWeight: "800", textTransform: "uppercase" },
  menuItem: { width: "47%", flexGrow: 1, minHeight: 48, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: "#DDE7DA", justifyContent: "center" },
  tabs: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DDE7DA", padding: 5, borderRadius: 13 },
  tab: { minWidth: 84, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tabActive: { backgroundColor: "#EAF5E8" },
  tabText: { color: "#53665A", fontWeight: "800" },
  tabTextActive: { color: "#176B38" },
  sectionHint: { color: "#53665A", fontSize: 12 },
  filters: { gap: 8, paddingVertical: 2 },
  filter: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 20, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E4E4E7" },
  filterActive: { backgroundColor: "#EAF5E8", borderColor: "#176B38" },
  filterText: { color: "#52525B", fontSize: 11, fontWeight: "700", textTransform: "capitalize" },
  filterTextActive: { color: "#176B38" },
  orderCard: { backgroundColor: "#FFFFFF", borderRadius: 14, padding: 14, gap: 10, borderWidth: 1, borderColor: "#DDE7DA" },
  productCard: { backgroundColor: "#FFFFFF", borderRadius: 14, padding: 14, gap: 12, borderWidth: 1, borderColor: "#DDE7DA" },
  bannerPreview: { borderRadius: 12, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  bannerEmoji: { fontSize: 30 },
  bannerTitle: { color: "#ffffff", fontWeight: "900", fontSize: 16 },
  bannerSubtitle: { color: "rgba(255,255,255,0.9)", fontSize: 12, marginTop: 4 },
  productFields: { flexDirection: "row", gap: 10 },
  fieldLabel: { color: "#53665A", fontSize: 11, marginBottom: 6 },
  smallInput: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 9, padding: 10, color: "#14181F" },
  stockBadge: { overflow: "hidden", paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8, fontSize: 11, fontWeight: "800" },
  stockEmpty: { color: "#B42318", backgroundColor: "#FEECEB" },
  stockLow: { color: "#92400E", backgroundColor: "#FEF3C7" },
  stockGood: { color: "#1F4D3A", backgroundColor: "#DDF7E8" },
  movementRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DDE7DA", borderRadius: 11 },
  orderTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  itemSummary: { color: "#52525B", fontSize: 12, lineHeight: 18 },
  statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#F4F4F5", paddingTop: 9 },
  statusLabel: { color: "#176B38", fontWeight: "900", textTransform: "capitalize" },
  actionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  action: { backgroundColor: "#176B38", borderRadius: 9, paddingVertical: 11, paddingHorizontal: 14, minHeight: 44, justifyContent: "center", alignItems: "center" },
  actionText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  cancelAction: { borderColor: "#FECACA", backgroundColor: "#FEF2F2", borderWidth: 1, borderRadius: 9, paddingVertical: 10, paddingHorizontal: 13 },
  cancelText: { color: "#DC2626", fontSize: 12, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metric: { width: "48%", flexGrow: 1, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DDE7DA", borderRadius: 14, padding: 15, gap: 8 },
  metricValue: { color: "#14181F", fontSize: 21, fontWeight: "900" },
  muted: { color: "#53665A", fontSize: 12 },
  order: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DDE7DA", borderRadius: 12, padding: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  orderTitle: { color: "#14181F", fontWeight: "800" },
  amount: { color: "#176B38", fontWeight: "900" },
  secondary: { borderWidth: 1, borderColor: "#D4D4D8", backgroundColor: "#FFFFFF", padding: 13, borderRadius: 12, alignItems: "center" },
  secondaryText: { color: "#14181F", fontWeight: "800" },
  error: { color: "#B42318", backgroundColor: "#FEECEB", padding: 12, borderRadius: 10 },
  footer: { color: "#53665A", textAlign: "center", marginTop: 22, fontSize: 11 },
});
