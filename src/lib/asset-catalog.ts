import { IT_HARDWARE_REGISTRY } from "@/lib/hardware-registry";

export type AssetCategoryKey = "laptops" | "mobiles_tablets" | "desktop_pcs" | string;

export type AssetCatalogCategory = {
  label: string;
  manufacturers: Record<string, string[]>;
};

/** New extracted catalog — keep exactly as last update */
export const assetCatalog: Record<"laptops" | "mobiles_tablets" | "desktop_pcs", AssetCatalogCategory> = {
  laptops: {
    label: "أجهزة لابتوب (Laptops)",
    manufacturers: {
      HP: [
        "HP ProBook 640 G1",
        "HP EliteBook 850 G3",
        "HP EliteBook 840 G3",
        "HP 250 G6 Notebook",
        "HP Elite Laptop",
        "HP ZBook Workstation",
      ],
      Lenovo: ["Lenovo IdeaPad L3", "Lenovo Laptop 81DE", "Lenovo 81DC"],
      Acer: ["Acer Aspire A315"],
    },
  },
  mobiles_tablets: {
    label: "أجهزة موبايل / تابلت (Mobiles & Tablets)",
    manufacturers: {
      Samsung: [
        "Samsung Galaxy S9+",
        "Samsung Galaxy A10",
        "Samsung Galaxy A12",
        "Samsung Galaxy A20",
        "Samsung Galaxy A30",
        "Samsung Galaxy A31",
        "Samsung Galaxy A33",
        "Samsung Galaxy A50",
        "Samsung Galaxy A51",
        "Samsung Galaxy A53 5G",
        "Samsung Galaxy A05",
        "Samsung Galaxy A05s",
        "Samsung Galaxy A90",
        "Samsung Galaxy S10",
        "Samsung Galaxy S10+",
        "Samsung Galaxy Note 9",
      ],
      Huawei: ["Huawei MediaPad M5", "Huawei Y9 Prime", "Huawei SHT-AL09 Tablet"],
      Honor: ["Honor 9X STK-LX1", "Honor 7X", "Honor 8A"],
      Redmi: ["Redmi Note 9", "Redmi Note 9S", "Redmi 9C", "Redmi 9T", "Redmi 10C"],
      Xiaomi: ["Xiaomi Mi A2 Lite"],
      Oppo: ["Oppo A6", "Oppo Reno5", "Oppo A53"],
      Nokia: ["Nokia 7i"],
    },
  },
  desktop_pcs: {
    label: "أجهزة كمبيوتر مكتبي / Workstations (Desktop PCs)",
    manufacturers: {
      HP: [
        "HP Compaq 6200 Pro MT PC",
        "HP Compaq 8300 CMT",
        "HP Z600 Workstation",
        "HP ProDesk 600 G1 TWR",
      ],
      Gigabyte: ["H310M S2H"],
      Zotac: ["ZBOX ECM73070C", "ZBOX ECM53060C"],
    },
  },
};

const NEW_CATEGORY_KEYS = ["laptops", "mobiles_tablets", "desktop_pcs"] as const;
type NewCategoryKey = (typeof NEW_CATEGORY_KEYS)[number];

const NEW_CATEGORY_LABELS = new Set(
  NEW_CATEGORY_KEYS.map((key) => assetCatalog[key].label),
);

function buildLegacyCatalog(): Record<string, AssetCatalogCategory> {
  const legacy: Record<string, AssetCatalogCategory> = {};
  const excludedLegacyLabels = new Set([
    "هواتف ذكية وموبايلات (Mobile Phones)",
  ]);

  for (const [label, manufacturers] of Object.entries(IT_HARDWARE_REGISTRY)) {
    // Skip old laptop category — replaced by the new `laptops` catalog entry
    if (NEW_CATEGORY_LABELS.has(label)) continue;
    if (excludedLegacyLabels.has(label)) continue;

    const mapped: Record<string, string[]> = {};
    for (const [manufacturer, items] of Object.entries(manufacturers)) {
      mapped[manufacturer] = Array.from(
        new Set(items.map((item) => item.model.trim()).filter(Boolean)),
      );
    }

    legacy[label] = {
      label,
      manufacturers: mapped,
    };
  }

  return legacy;
}

/** Unified catalog: 3 new categories first, then all remaining old categories */
export const fullAssetCatalog: Record<string, AssetCatalogCategory> = {
  ...assetCatalog,
  ...buildLegacyCatalog(),
};

export const assetCategoryKeys = [
  ...NEW_CATEGORY_KEYS,
  ...Object.keys(buildLegacyCatalog()),
];

export const assetCategoryPrefixes: Record<string, string> = {
  laptops: "LAP",
  mobiles_tablets: "MOB",
  desktop_pcs: "PC",
  "أجهزة مكتبية (Desktops)": "PC",
  "سيرفرات ووحدات تخزين (Servers & Storage)": "SRV",
  "شبكات وربط (Networking & Switches)": "NET",
  "جدران حماية وأمن معلومات (Firewalls)": "FW",
  "أنظمة تليفونات وصوتيات (VoIP Telephony)": "VOIP",
  "أجهزة طاقة غير منقطعة (UPS)": "UPS",
  "قطع غيار ومكونات داخلية (PC Components)": "PART",
  "شاشات وعرض (Monitors & Displays)": "MON",
  "ملحقات وإدخال (Keyboards & Mice)": "ACC",
  "صوتيات وسماعات (Audio & Headsets)": "AUD",
  "وسائط تخزين محمولة (Flash Drives & Portable)": "STR",
  "كابلات ووصلات الطاقة والداتا (Cables & Adapters)": "CBL",
};

function isNewCategoryKey(value: string): value is NewCategoryKey {
  return (NEW_CATEGORY_KEYS as readonly string[]).includes(value);
}

export function isAssetCategoryKey(value: string): boolean {
  return value in fullAssetCatalog;
}

export function getAssetCategoryLabel(categoryKey: string) {
  if (isNewCategoryKey(categoryKey)) return assetCatalog[categoryKey].label;
  return fullAssetCatalog[categoryKey]?.label || categoryKey;
}

export function resolveAssetCategoryKey(value: string): string {
  if (!value) return "";
  if (value in fullAssetCatalog) return value;

  const matched = assetCategoryKeys.find(
    (key) => fullAssetCatalog[key]?.label === value,
  );
  return matched ?? "";
}

export function getAssetManufacturers(categoryKey: string) {
  const category = fullAssetCatalog[categoryKey];
  if (!category) return [];
  return Object.keys(category.manufacturers);
}

export function getAssetModels(categoryKey: string, manufacturer: string) {
  if (!categoryKey || !manufacturer) return [];

  const models = fullAssetCatalog[categoryKey]?.manufacturers[manufacturer] ?? [];
  return Array.from(new Set(models.map((model) => model.trim()).filter(Boolean)));
}

export function getCategoryKeyForSave(categoryKey: string) {
  return getAssetCategoryLabel(categoryKey) || categoryKey || "معدات تقنية";
}

/** Specs from legacy registry when available (new catalog models have no specs) */
export function getLegacyModelSpecs(
  categoryKey: string,
  manufacturer: string,
  model: string,
) {
  const label = getAssetCategoryLabel(categoryKey);
  const items = IT_HARDWARE_REGISTRY[label]?.[manufacturer] ?? [];
  return items.find((item) => item.model === model)?.specs ?? "";
}
