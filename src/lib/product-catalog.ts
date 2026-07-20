/**
 * Product catalog for Birdie (KSA) and Melsya. Prices are in SAR. Used by the
 * sale-recording flow so a rep picks the exact device sold and the amount is
 * pre-filled (they can still override).
 */
export type CatalogProduct = {
  id: string;
  brand: "birdie" | "melsya";
  ar: string;
  en: string;
  price: number; // SAR
};

export const PRODUCT_CATALOG: CatalogProduct[] = [
  // ---- Birdie (KSA) ----
  { id: "birdie_mirror", brand: "birdie", ar: "مرآة بيردي الذكية", en: "Birdie Smart Mirror", price: 1595 },
  { id: "birdie_eagle", brand: "birdie", ar: "بيردي كام ايجل (2 كاميرا)", en: "Birdie Cam Eagle (2 CAM)", price: 1199 },
  { id: "birdie_pro", brand: "birdie", ar: "داش كام برو (3 كاميرا)", en: "Dash Cam Pro (3 CAM)", price: 1399 },
  { id: "birdie_gps", brand: "birdie", ar: "جهاز جي بي اس (اشتراك 24 شهر)", en: "GPS Tracker (24-month sub)", price: 649 },
  // ---- Melsya ----
  { id: "melsya_m5", brand: "melsya", ar: "مليسة M5 - ليزر IPL", en: "Melsya M5 - IPL Laser", price: 899 },
  { id: "melsya_m6", brand: "melsya", ar: "مليسة M6 - ليزر بالتبريد", en: "Melsya M6 - Cooling Laser", price: 1799 },
  { id: "melsya_m6_gift", brand: "melsya", ar: "مليسة M6 + عدستين هدية", en: "Melsya M6 + 2 Free Lenses", price: 1999 },
];

export function productsForBrand(brand?: string | null): CatalogProduct[] {
  const b = String(brand || "").toLowerCase();
  if (b === "birdie" || b === "melsya") return PRODUCT_CATALOG.filter((p) => p.brand === b);
  return PRODUCT_CATALOG;
}

export function findProduct(id?: string | null): CatalogProduct | null {
  return PRODUCT_CATALOG.find((p) => p.id === id) || null;
}
