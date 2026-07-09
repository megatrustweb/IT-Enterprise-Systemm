export type AssetCategoryKey = "laptops" | "mobiles_tablets" | "desktop_pcs";

export type AssetCatalogCategory = {
  label: string;
  manufacturers: Record<string, string[]>;
};

export const assetCatalog: Record<AssetCategoryKey, AssetCatalogCategory> = {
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

export const assetCategoryKeys = Object.keys(assetCatalog) as AssetCategoryKey[];

export const assetCategoryPrefixes: Record<AssetCategoryKey, string> = {
  laptops: "LAP",
  mobiles_tablets: "MOB",
  desktop_pcs: "PC",
};

export function isAssetCategoryKey(value: string): value is AssetCategoryKey {
  return value in assetCatalog;
}

export function getAssetCategoryLabel(categoryKey: string) {
  if (!isAssetCategoryKey(categoryKey)) return categoryKey;
  return assetCatalog[categoryKey].label;
}

export function resolveAssetCategoryKey(value: string): AssetCategoryKey | "" {
  if (!value) return "";
  if (isAssetCategoryKey(value)) return value;

  const matched = assetCategoryKeys.find(
    (key) => assetCatalog[key].label === value,
  );
  return matched ?? "";
}

export function getAssetManufacturers(categoryKey: string) {
  if (!isAssetCategoryKey(categoryKey)) return [];
  return Object.keys(assetCatalog[categoryKey].manufacturers);
}

export function getAssetModels(categoryKey: string, manufacturer: string) {
  if (!isAssetCategoryKey(categoryKey) || !manufacturer) return [];

  const models = assetCatalog[categoryKey].manufacturers[manufacturer] ?? [];
  return Array.from(new Set(models.map((model) => model.trim()).filter(Boolean)));
}

export function getCategoryKeyForSave(categoryKey: string) {
  return getAssetCategoryLabel(categoryKey) || categoryKey || "معدات تقنية";
}
