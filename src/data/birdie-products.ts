/**
 * Birdie's catalog, read from the public store https://store.birdieksa.com (Salla) on
 * 28 Nov 2026: the sitemap's product pages and each page's schema.org Product block
 * (name + price in SAR). Used for the renewals "device" list and the
 * "عميل تجديد (device)" label. When the store adds a product, add it here.
 *
 * `kind`: "device" is something a customer owns and renews a service on;
 * "subscription" is the renewable service itself.
 */
export type BirdieProduct = {
  id: string;
  name: string;
  /** English name for the English screen (the store itself is Arabic). */
  en: string;
  kind: "device" | "subscription";
  price: number;
  url: string;
  note?: string;
};

export const BIRDIE_PRODUCTS: BirdieProduct[] = [
  { id: "p1358686348", name: "داش كام الترا", en: "Dash Cam Ultra", kind: "device", price: 1399, url: "https://store.birdieksa.com/داش-كام-الترا/p1358686348" },
  { id: "p421371179", name: "مرآة بيردي", en: "Birdie Mirror", kind: "device", price: 1399, url: "https://store.birdieksa.com/مرآة-بيردي/p421371179" },
  { id: "p293038708", name: "داش كام برو", en: "Dash Cam Pro", kind: "device", price: 1199, url: "https://store.birdieksa.com/داش-كام-برو/p293038708" },
  { id: "p267056753", name: "بيردي ايجل", en: "Birdie Eagle", kind: "device", price: 999, url: "https://store.birdieksa.com/بيردي-ايجل/p267056753" },
  { id: "p608745040", name: "جهاز جي بي اس GPS", en: "GPS Tracker", kind: "device", price: 600, url: "https://store.birdieksa.com/جهاز-جي-بي-اس-gps-(اشتراك-لمدة-24-شهر)/p608745040", note: "باشتراك 12 أو 24 شهر" },
  { id: "p1620638747", name: "شريحة STC بيانات 5 جيجا لكاميرا السيارة", en: "STC 5 GB data SIM (car camera)", kind: "subscription", price: 90, url: "https://store.birdieksa.com/شريحة-stc-بيانات-5-جيجا-لكاميرا-السيارة/p1620638747", note: "شهرية — تتجدد" },
];

export const BIRDIE_DEVICES = BIRDIE_PRODUCTS.filter((p) => p.kind === "device");
export const isBirdieProductName = (name: string | null | undefined) => BIRDIE_PRODUCTS.some((p) => p.name === String(name || "").trim());
