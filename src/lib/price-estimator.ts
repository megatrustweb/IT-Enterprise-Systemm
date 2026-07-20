export type DepreciatedPriceEstimate = {
  originalPrice: number;
  depreciatedPrice: number;
  formattedOriginal: string;
  formattedDepreciated: string;
};

const DEPRECIATION_RATE = 0.6;

const modelMarketPricesEgp: Record<string, number> = {
  "Vostro 3520": 24500,
  "Latitude 3540": 33500,
  "Latitude 5440": 42000,
  "Latitude 7440": 55000,
  "XPS 15 9530": 98000,
  "Essential 250 G9": 20500,
  "ProBook 450 G10": 38000,
  "EliteBook 840 G10": 62000,
  "ZBook Power G10 Workstation": 92000,
  "IdeaPad 3 15IAU7": 23500,
  "ThinkPad E14 Gen 5": 41000,
  "ThinkPad T14 Gen 4": 65000,
  "ThinkPad P16s Gen 2": 88000,
  'MacBook Air M3 13"': 82000,
  'MacBook Pro M3 Pro 14"': 115000,
  'MacBook Pro M3 Max 16"': 178000,
  "OptiPlex 3000 Tower": 28500,
  "OptiPlex 5000 SFF": 35500,
  "OptiPlex 7010 Micro": 45500,
  "ProDesk 400 G9 Tower": 29500,
  "EliteDesk 800 G9 SFF": 47000,
  "PowerEdge T350 Tower Server": 85000,
  "PowerEdge R450 Rack Server": 145000,
  "PowerEdge R760 Rack Server": 285000,
  "ProLiant ML30 Gen11 Tower": 82000,
  "ProLiant DL360 Gen11 Rack": 165000,
  "ProLiant DL380 Gen11 Rack": 295000,
  "NAS DiskStation DS923+": 42000,
  "NAS RackStation RS2423+": 138000,
  "Business CBS250-24T-4G": 24500,
  "Business CBS350-24P-4G (PoE)": 46500,
  "Catalyst C9200L-24T-4G": 118000,
  "Catalyst C9300-48P (PoE+)": 245000,
  "hEX gr3 (RB750Gr3)": 4200,
  "RB5009UG+S+IN": 14000,
  "CCR2004-16G-2S+": 32000,
  "Cloud Smart Switch CSS326": 9800,
  "Instant On 1930 24G": 18500,
  "Instant On 1960 48G PoE": 52000,
  "UniFi Dream Machine Pro": 36000,
  "UniFi Switch Pro 24 PoE": 52000,
  "XGS 116 Firewall": 45000,
  "XGS 2100 Firewall": 138000,
  "FortiGate FG-40F": 33000,
  "FortiGate FG-60F": 52000,
  "FortiGate FG-100F": 135000,
  "Netgate 4100 Base": 38500,
  "Netgate 6100 Max": 72000,
  "SIP-T31P IP Phone": 2500,
  "SIP-T46U IP Phone": 7200,
  "CP965 Conference Phone": 26000,
  "GRP2602P IP Phone": 2300,
  "UCM6302 IP PBX Appliance": 36000,
  "Easy UPS BV1000I-MS": 4700,
  "Smart-UPS SMT1500IC": 28500,
  "Smart-UPS SRT3000XLI": 78000,
  "UT1500E-AS UPS": 6200,
  "PR3000ERTXL2U Professional": 56000,
  "RAM Fury Beast 16GB DDR5 5600MHz": 3200,
  "RAM Fury Beast 16GB DDR5": 3200,
  "RAM KVR 8GB DDR4 3200MHz Laptop": 1250,
  "SSD NV2 1TB NVMe M.2": 2900,
  "SSD NV2 1TB NVMe": 2900,
  "RAM 16GB DDR4 3200MHz Desktop": 1800,
  "SSD P3 Plus 500GB NVMe": 2100,
  "SSD 990 PRO 1TB NVMe M.2": 5400,
  'HDD Blue 1TB SATA 3.5"': 2600,
  "HDD Purple 4TB Surveillance": 5200,
  'Essential Monitor S3 S31C 24"': 5200,
  'Odyssey G3 27" Gaming': 9200,
  'Professional P2422H 24"': 7800,
  'UltraSharp U2424H 24"': 16800,
  '24MR400-B 24"': 5200,
  "MK270 Wireless Combo": 1400,
  "K120 Wired USB Keyboard": 550,
  "B100 Optical USB Mouse": 320,
  "MX Master 3S Wireless": 6200,
  "150 Wired Mouse & Keyboard Combo": 850,
  "KM3322W Wireless Combo": 1450,
  "H390 USB Computer Headset": 1800,
  "Soundcore Life Q30 Wireless": 3600,
  "H510 Zeus Wired Headset": 2600,
  "Cruzer Blade 64GB USB 2.0": 250,
  "Ultra Shift 128GB USB 3.0": 480,
  "DataTraveler Exodia 64GB USB 3.2": 320,
  "Elements Portable 2TB External": 4300,
  "HDMI 2.0 Cable 3 Meters": 450,
  "USB-C to Ethernet Adapter": 950,
  "DisplayPort to HDMI Cable 1.8m": 420,
  "Desktop PC Power Cable 1.5m": 180,
  "Cat6 Network Patch Cord 2m": 120,
  "iPhone 11": 18000,
  "iPhone 13": 32000,
  "iPhone 15 Pro": 60000,
  "Galaxy A15": 7500,
  "Galaxy A55 5G": 21000,
  "Galaxy S24 Ultra": 58000,
  "Redmi Note 13": 10000,
  "Poco X6 Pro": 18500,
  "Realme C67": 8500,
};

const categoryAveragePricesEgp: Record<string, number> = {
  "أجهزة لابتوب (Laptops)": 45000,
  "أجهزة مكتبية (Desktops)": 34000,
  "سيرفرات ووحدات تخزين (Servers & Storage)": 165000,
  "شبكات وربط (Networking & Switches)": 42000,
  "جدران حماية وأمن معلومات (Firewalls)": 85000,
  "أنظمة تليفونات وصوتيات (VoIP Telephony)": 9000,
  "أجهزة طاقة غير منقطعة (UPS)": 28000,
  "قطع غيار ومكونات داخلية (PC Components)": 3200,
  "شاشات وعرض (Monitors & Displays)": 7800,
  "ملحقات وإدخال (Keyboards & Mice)": 1200,
  "صوتيات وسماعات (Audio & Headsets)": 2400,
  "وسائط تخزين محمولة (Flash Drives & Portable)": 1500,
  "كابلات ووصلات الطاقة والداتا (Cables & Adapters)": 450,
  "هواتف ذكية وموبايلات (Mobile Phones)": 24000,
};

const manufacturerAveragePricesEgp: Record<string, number> = {
  Dell: 48000,
  HP: 44000,
  Lenovo: 42000,
  "Apple (MacBook)": 115000,
  Cisco: 95000,
  MikroTik: 15000,
  Aruba: 36000,
  "Ubiquiti (UniFi)": 44000,
  Sophos: 75000,
  Fortinet: 72000,
  "Netgate (pfSense)": 52000,
  Kingston: 2500,
  Crucial: 2000,
  Samsung: 7000,
  "Western Digital": 4200,
  Logitech: 1800,
  Ugreen: 600,
  Generic: 200,
  "Apple (iPhone)": 36000,
  Xiaomi: 14000,
  Realme: 8500,
};

function formatEgp(value: number) {
  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(value);
}

function findBaseMarketPrice(
  category: string,
  manufacturer: string,
  model: string
) {
  return (
    modelMarketPricesEgp[model] ??
    manufacturerAveragePricesEgp[manufacturer] ??
    categoryAveragePricesEgp[category] ??
    5000
  );
}

function extractRamGb(specsText: string) {
  const normalized = specsText.toLowerCase();
  const ramPatterns = [
    /(\d+)\s*gb\s*(?:ram|memory)/i,
    /(?:ram|memory)\D{0,12}(\d+)\s*gb/i,
    /(\d+)\s*(?:جيجا|ج\.?ب)?\s*(?:رام|راما|ذاكرة)/i,
    /(?:رام|راما|ذاكرة)\D{0,12}(\d+)/i,
  ];

  for (const pattern of ramPatterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) return Number(match[1]);
  }

  return null;
}

function hasBase512GbStorage(baseModelSpecs: string) {
  return /512\s*gb/i.test(baseModelSpecs);
}

function hasOneTbSsdUpgrade(specsText: string) {
  return /1\s*tb[^|,\n]*(?:ssd|nvme)|(?:ssd|nvme)[^|,\n]*1\s*tb/i.test(
    specsText
  );
}

function hasTwoTbSsdUpgrade(specsText: string) {
  return /2\s*tb[^|,\n]*ssd|ssd[^|,\n]*2\s*tb/i.test(specsText);
}

function hasExtraStorageDrive(specsText: string) {
  const normalized = specsText.toLowerCase();
  const hasExtraSignal =
    normalized.includes("+") ||
    normalized.includes("زائد هارد") ||
    normalized.includes("إضافة هارد") ||
    normalized.includes("اضافة هارد") ||
    normalized.includes("extra drive");
  const hasDriveSize =
    /1\s*tb\s*hdd/i.test(normalized) ||
    /512\s*gb\s*ssd/i.test(normalized) ||
    /1\s*tb\s*ssd/i.test(normalized) ||
    /2\s*tb\s*hdd/i.test(normalized);

  return hasExtraSignal && hasDriveSize;
}

export function calculateCustomSpecsModifier(
  specsText: string,
  baseModelSpecs: string
): number {
  let modifier = 0;
  const parsedRam = extractRamGb(specsText);
  const baseRam = extractRamGb(baseModelSpecs);

  if (parsedRam !== null && baseRam !== null && parsedRam !== baseRam) {
    const ramDifference = parsedRam - baseRam;
    modifier +=
      ramDifference > 0 ? ramDifference * 200 : Math.abs(ramDifference) * -150;
  }

  if (hasBase512GbStorage(baseModelSpecs)) {
    if (hasTwoTbSsdUpgrade(specsText)) {
      modifier += 5500;
    } else if (hasOneTbSsdUpgrade(specsText)) {
      modifier += 2500;
    }
  }

  if (hasExtraStorageDrive(specsText)) {
    modifier += 2000;
  }

  return modifier;
}

export function getDepreciatedPrice(
  category: string,
  manufacturer: string,
  model: string,
  specsText?: string,
  baseModelSpecs?: string
): DepreciatedPriceEstimate {
  const baseMarketPrice = findBaseMarketPrice(category, manufacturer, model);
  const specsModifier =
    specsText && baseModelSpecs
      ? calculateCustomSpecsModifier(specsText, baseModelSpecs)
      : 0;
  const originalPrice = Math.max(baseMarketPrice + specsModifier, 0);
  const depreciatedPrice = originalPrice * DEPRECIATION_RATE;

  return {
    originalPrice,
    depreciatedPrice,
    formattedOriginal: formatEgp(originalPrice),
    formattedDepreciated: formatEgp(depreciatedPrice),
  };
}
