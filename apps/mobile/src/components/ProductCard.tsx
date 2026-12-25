import { Artwork, Icon, imageSource } from "@/components/Artwork";
import Animated from "react-native-reanimated";
import { popIn } from "@/components/Motion";
import { useEffect, useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { createPendingQuantityAction, discountPercent, displayQuantity, formatInr, type PendingQuantity, type Product } from "@omino/shared";
import { OminoTheme } from "@/constants/theme";
import { useOmino } from "@/context/OminoContext";
import { api } from "@/lib/api";

type Props = {
  product: Product;
  compact?: boolean;
  onSelect?: (product: Product) => void;
};

/** Mirrors apps/web/src/components/ProductCard.tsx (mobile view). */
export function ProductCard({ product, compact = false, onSelect }: Props) {
  const { getQty, setItemQty, isFavorite, toggleFavorite } = useOmino();
  const [detailOpen, setDetailOpen] = useState(false);
  const [activeProduct, setActiveProduct] = useState<Product>(product);
  const [variants, setVariants] = useState<Product["variants"]>(undefined);
  const [imgFailed, setImgFailed] = useState(false);
  const [pending, setPending] = useState<PendingQuantity | null>(null);
  const [runQuantityUpdate] = useState(() => createPendingQuantityAction(setPending));
  const quantityBusy = pending !== null;

  useEffect(() => {
    setActiveProduct(product);
    setImgFailed(false);
  }, [product]);

  useEffect(() => {
    if (!detailOpen) return;
    let mounted = true;
    api
      .product(activeProduct.id)
      .then((res) => {
        if (mounted) setVariants(res.product.variants);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [detailOpen, activeProduct.id]);

  const qty = displayQuantity(getQty(product.id), pending, product.id);
  const activeQty = displayQuantity(getQty(activeProduct.id), pending, activeProduct.id);
  const fav = isFavorite(product.id);
  const discount = discountPercent(product.pricePaise, product.mrpPaise);
  const activeDiscount = discountPercent(activeProduct.pricePaise, activeProduct.mrpPaise);
  const imageUrl = (activeProduct as Product & { imageUrl?: string | null }).imageUrl;

  function openDetail() {
    if (onSelect) onSelect(product);
    else setDetailOpen(true);
  }

  async function changeQty(productId: string, next: number) {
    try {
      await runQuantityUpdate(productId, next, setItemQty);
    } catch {
      Alert.alert("Cart not updated", "Check your connection or try a smaller quantity.");
    }
  }

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      {discount > 0 && (
        <View style={styles.discountBadge}>
          <Text style={styles.discountText}>{discount}% OFF</Text>
        </View>
      )}

      <Pressable onPress={() => toggleFavorite(product.id)} style={styles.favBtn} accessibilityLabel="Save product">
        <Icon name={fav ? "Saved" : "Heart"} size={17} color={fav ? OminoTheme.rose : OminoTheme.zinc} />
      </Pressable>

      <Pressable onPress={openDetail}>
        <View style={[styles.artwork, compact && styles.artworkCompact, { backgroundColor: product.tint }]}>
          {product.imageUrl && !imgFailed ? (
            <Image
              source={{ uri: imageSource(product.imageUrl) }}
              style={styles.image}
              resizeMode="cover"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <>
              <Artwork item={product} size={58} fallbackOnly />
              <View style={styles.brandPill}>
                <Text style={styles.brandPillText}>{product.brand}</Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.etaRow}>
          <View style={styles.etaPill}>
            <View style={styles.etaDot} />
            <Text style={styles.eta}>10 MINS</Text>
          </View>
        </View>

        <Text numberOfLines={2} style={styles.name}>
          {product.name}
        </Text>
        <Text style={styles.meta}>{product.unit}</Text>
      </Pressable>

      <View style={styles.footer}>
        <View>
          <Text style={styles.price}>{formatInr(product.pricePaise)}</Text>
          {product.mrpPaise > product.pricePaise && (
            <Text style={styles.mrp}>{formatInr(product.mrpPaise)}</Text>
          )}
        </View>

        {qty === 0 ? (
          <Pressable disabled={quantityBusy} accessibilityState={{ busy: quantityBusy, disabled: quantityBusy }} onPress={() => void changeQty(product.id, 1)} style={styles.addBtn}>
            <Text style={styles.addBtnText}>ADD</Text>
          </Pressable>
        ) : (
          <View style={styles.stepper}>
            <Pressable disabled={quantityBusy} accessibilityState={{ busy: quantityBusy, disabled: quantityBusy }} onPress={() => void changeQty(product.id, qty - 1)} style={styles.stepBtn}>
              <Text style={styles.stepText}>−</Text>
            </Pressable>
            <Animated.Text key={qty} entering={popIn} style={styles.qtyText}>{qty}</Animated.Text>
            <Pressable disabled={quantityBusy} accessibilityState={{ busy: quantityBusy, disabled: quantityBusy }} onPress={() => void changeQty(product.id, qty + 1)} style={styles.stepBtn}>
              <Text style={styles.stepText}>+</Text>
            </Pressable>
          </View>
        )}
      </View>

      <Modal
        visible={detailOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setDetailOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismissArea} onPress={() => setDetailOpen(false)} />
          <View style={styles.modalCard}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={[styles.modalHero, { backgroundColor: activeProduct.tint }]}>
                <View style={styles.modalHeroActions}>
                  {activeDiscount > 0 && (
                    <View style={styles.modalDiscount}>
                      <Text style={styles.modalDiscountText}>{activeDiscount}% OFF</Text>
                    </View>
                  )}
                  <Pressable
                    onPress={() => toggleFavorite(activeProduct.id)}
                    style={styles.modalRoundBtn}
                  >
                    <Icon name={isFavorite(activeProduct.id) ? "Saved" : "Heart"} size={17} color={isFavorite(activeProduct.id) ? OminoTheme.rose : OminoTheme.zinc} />
                  </Pressable>
                  <Pressable onPress={() => setDetailOpen(false)} style={styles.modalRoundBtn}>
                    <Text style={styles.modalCloseText}>✕</Text>
                  </Pressable>
                </View>
                {imageUrl && !imgFailed ? (
                  <Image
                    source={{ uri: imageSource(imageUrl) }}
                    style={styles.modalImage}
                    resizeMode="contain"
                    onError={() => setImgFailed(true)}
                  />
                ) : (
                  <Artwork item={activeProduct} size={90} fallbackOnly />
                )}
              </View>

              <View style={styles.modalBody}>
                <Text style={styles.modalCat}>
                  {activeProduct.categoryName} · 10 mins
                </Text>
                <Text style={styles.modalTitle}>{activeProduct.name}</Text>
                <Text style={styles.modalMeta}>
                  {activeProduct.brand} · {activeProduct.unit}
                </Text>
                <Text style={styles.modalDesc}>{activeProduct.description}</Text>

                {variants && variants.length > 1 && (
                  <>
                    <Text style={styles.modalSectionLabel}>SELECT PACK / OPTION</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.variantsRow}>
                      {variants.map((v) => {
                        const selected = v.id === activeProduct.id;
                        return (
                          <Pressable
                            key={v.id}
                            onPress={() => {
                              if (selected) return;
                              api
                                .product(v.id)
                                .then((res) => {
                                  setActiveProduct(res.product);
                                  setImgFailed(false);
                                })
                                .catch(() => undefined);
                            }}
                            style={[styles.variantChip, selected && styles.variantChipActive]}
                          >
                            <Text style={[styles.variantText, selected && styles.variantTextActive]}>
                              {v.unit} · {formatInr(v.pricePaise)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </>
                )}

                <View style={styles.trustRow}>
                  <View style={styles.trustChip}><Text style={styles.trustText}><Icon name="Snowflake" size={12} /> Cold-Chain</Text></View>
                  <View style={styles.trustChip}><Text style={styles.trustText}><Icon name="Zap" size={12} /> 10-Min Dispatch</Text></View>
                  <View style={styles.trustChip}><Text style={styles.trustText}><Icon name="Check" size={12} /> Quality Checked</Text></View>
                </View>

                <View style={styles.modalFooter}>
                  <View>
                    <Text style={styles.modalPrice}>{formatInr(activeProduct.pricePaise)}</Text>
                    {activeProduct.mrpPaise > activeProduct.pricePaise && (
                      <Text style={styles.modalMrp}>MRP {formatInr(activeProduct.mrpPaise)}</Text>
                    )}
                  </View>

                  {activeQty === 0 ? (
                    <Pressable
                      disabled={quantityBusy} accessibilityState={{ busy: quantityBusy, disabled: quantityBusy }}
                      onPress={() => void changeQty(activeProduct.id, 1)}
                      style={styles.modalAddBtn}
                    >
                      <Text style={styles.modalAddText}>Add to Cart</Text>
                    </Pressable>
                  ) : (
                    <View style={styles.modalStepper}>
                      <Pressable
                        disabled={quantityBusy} accessibilityState={{ busy: quantityBusy, disabled: quantityBusy }}
                      onPress={() => void changeQty(activeProduct.id, activeQty - 1)}
                        style={styles.modalStepBtn}
                      >
                        <Text style={styles.modalStepText}>−</Text>
                      </Pressable>
                      <Text style={styles.modalQty}>{activeQty}</Text>
                      <Pressable
                        disabled={quantityBusy} accessibilityState={{ busy: quantityBusy, disabled: quantityBusy }}
                      onPress={() => void changeQty(activeProduct.id, activeQty + 1)}
                        style={styles.modalStepBtn}
                      >
                        <Text style={styles.modalStepText}>+</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 172,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: OminoTheme.border,
    backgroundColor: OminoTheme.surface,
    padding: 12,
    justifyContent: "space-between",
    shadowColor: "#1F184C",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardCompact: {
    width: "48%",
  },
  discountBadge: {
    position: "absolute",
    top: 0,
    left: 12,
    zIndex: 2,
    backgroundColor: OminoTheme.dealBlue,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  discountText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  favBtn: {
    position: "absolute",
    top: 12,
    right: 12,
    zIndex: 2,
    backgroundColor: "rgba(255,255,255,0.88)",
    borderRadius: 14,
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  artwork: {
    height: 136,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.04)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  artworkCompact: {
    height: 124,
  },
  image: {
    width: "100%",
    height: "100%",
  },
  brandPill: {
    position: "absolute",
    bottom: 6,
    left: 6,
    borderRadius: 6,
    backgroundColor: "rgba(255,255,255,0.92)",
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  brandPillText: {
    fontSize: 9,
    fontWeight: "700",
    color: "#52525B",
  },
  etaRow: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
  },
  etaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F4F6F9",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  etaDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: OminoTheme.primary,
  },
  eta: {
    fontSize: 9,
    fontWeight: "800",
    color: "#363636",
    letterSpacing: 0.4,
  },
  name: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 17,
    minHeight: 34,
    color: OminoTheme.title,
  },
  meta: {
    marginTop: 2,
    fontSize: 12,
    color: "#6B7280",
  },
  footer: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  price: {
    fontSize: 14,
    fontWeight: "800",
    color: OminoTheme.title,
  },
  mrp: {
    fontSize: 11,
    color: "#9CA3AF",
    textDecorationLine: "line-through",
  },
  addBtn: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: OminoTheme.primary,
    backgroundColor: "#F4FBF5",
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: OminoTheme.primary,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 8,
    backgroundColor: OminoTheme.primary,
    shadowColor: "#1F184C",
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  stepBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  stepText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  qtyText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    minWidth: 18,
    textAlign: "center",
  },

  /* Product detail modal (mirrors web ProductModal) */
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalDismissArea: {
    flex: 1,
  },
  modalCard: {
    backgroundColor: OminoTheme.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    overflow: "hidden",
    maxHeight: "90%",
  },
  modalHero: {
    height: 224,
    alignItems: "center",
    justifyContent: "center",
  },
  modalHeroActions: {
    position: "absolute",
    top: 16,
    right: 16,
    zIndex: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  modalDiscount: {
    borderRadius: 6,
    backgroundColor: OminoTheme.dealBlue,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  modalDiscountText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  modalRoundBtn: {
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.9)",
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#3F3F46",
  },
  modalImage: {
    width: "100%",
    height: "100%",
  },
  modalBody: {
    padding: 24,
    gap: 4,
  },
  modalCat: {
    fontSize: 12,
    fontWeight: "800",
    color: OminoTheme.primary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  modalTitle: {
    marginTop: 2,
    fontSize: 20,
    fontWeight: "800",
    color: OminoTheme.title,
  },
  modalMeta: {
    marginTop: 2,
    fontSize: 14,
    color: OminoTheme.zinc,
  },
  modalDesc: {
    marginTop: 10,
    fontSize: 14,
    lineHeight: 21,
    color: "#52525B",
  },
  modalSectionLabel: {
    marginTop: 16,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
    color: "#A1A1AA",
  },
  variantsRow: {
    gap: 6,
    marginTop: 8,
    paddingRight: 8,
  },
  variantChip: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  variantChipActive: {
    borderColor: OminoTheme.primary,
    backgroundColor: OminoTheme.primarySoft,
  },
  variantText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#3F3F46",
  },
  variantTextActive: {
    color: OminoTheme.primary,
  },
  trustRow: {
    marginTop: 16,
    flexDirection: "row",
    gap: 8,
  },
  trustChip: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: OminoTheme.border,
    backgroundColor: "#F8FAFC",
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: "center",
  },
  trustText: {
    fontSize: 10,
    fontWeight: "700",
    color: OminoTheme.ink,
    textAlign: "center",
  },
  modalFooter: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#F4F4F5",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalPrice: {
    fontSize: 18,
    fontWeight: "800",
    color: OminoTheme.title,
  },
  modalMrp: {
    fontSize: 12,
    color: "#A1A1AA",
    textDecorationLine: "line-through",
  },
  modalAddBtn: {
    backgroundColor: OminoTheme.primary,
    borderRadius: 12,
    paddingHorizontal: 24,
    paddingVertical: 10,
  },
  modalAddText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  modalStepper: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    backgroundColor: OminoTheme.primary,
  },
  modalStepBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  modalStepText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  modalQty: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
    minWidth: 32,
    textAlign: "center",
  },
});
