/**
 * Product catalog for the WhatsApp sale flow. IDs are the REAL Odoo product
 * default_codes, so a recorded sale links straight to the Odoo product (accurate
 * product/brand reporting). Prices (SAR) are pre-fill defaults the rep can edit.
 *
 * Moderation sells four brands, each with versions: Birdie, Melsya, Iboria,
 * Mismon. Iboria & Mismon are Melsya lines, so they sit under brand "melsya"
 * for the picker; the report splits them out by product.
 */
export type CatalogProduct = {
  id: string; // == Odoo default_code
  brand: "birdie" | "melsya";
  ar: string;
  en: string;
  price: number; // SAR
};

export const PRODUCT_CATALOG: CatalogProduct[] = [
  // ---- Birdie (KSA) ----
  { id: "BRD-MIR2", brand: "birdie", ar: "مراية بيردي 2 كام", en: "Birdie Mirror 2 Cam", price: 1595 },
  { id: "BRD-MIR3", brand: "birdie", ar: "مراية بيردي 3 كام", en: "Birdie Mirror 3 Cam", price: 2450 },
  { id: "BRD-EAGLE", brand: "birdie", ar: "بيردي داش كام ايجل", en: "Birdie DVR Eagle Dash Cam", price: 1750 },
  { id: "BRD-PRO", brand: "birdie", ar: "بيردي داش كام برو", en: "Birdie Dash Cam Pro", price: 1399 },
  { id: "BRD-GPS", brand: "birdie", ar: "جهاز جي بي اس بيردي", en: "Birdie GPS Tracker", price: 499 },
  // ---- Melsya + Iboria + Mismon (KSA) ----
  { id: "MLS-M5", brand: "melsya", ar: "مليسة M5 - ليزر IPL", en: "Melsya M5 IPL", price: 1500 },
  { id: "MLS-M6", brand: "melsya", ar: "مليسة M6 - ليزر بالتبريد", en: "Melsya M6 Cooling IPL", price: 1799 },
  { id: "MLS-IBORIA", brand: "melsya", ar: "جهاز ايبوريا - ليزر IPL", en: "Iboria IPL", price: 899 },
  { id: "MLS-MISMON", brand: "melsya", ar: "جهاز ميس مون - ليزر IPL", en: "Mismon IPL", price: 699 },
];

export function productsForBrand(brand?: string | null): CatalogProduct[] {
  const b = String(brand || "").toLowerCase();
  if (b === "birdie" || b === "melsya") return PRODUCT_CATALOG.filter((p) => p.brand === b);
  return PRODUCT_CATALOG;
}

export function findProduct(id?: string | null): CatalogProduct | null {
  return PRODUCT_CATALOG.find((p) => p.id === id) || null;
}
