export type HardwareRegistryItem = {
  model: string;
  specs: string;
};

export const IT_HARDWARE_REGISTRY: Record<
  string,
  Record<string, HardwareRegistryItem[]>
> = {
  "أجهزة لابتوب (Laptops)": {
    Dell: [
      {
        model: "Vostro 3520",
        specs: "Core i5-1235U | 8GB RAM | 512GB SSD | 15.6 FHD",
      },
      {
        model: "Latitude 3540",
        specs: "Core i5-1335U | 8GB RAM | 512GB SSD | 15.6 FHD",
      },
      {
        model: "Latitude 5440",
        specs: "Core i7-1355U | 16GB RAM | 512GB SSD | 14.0 FHD",
      },
      {
        model: "Latitude 7440",
        specs: "Core i7-1365U vPro | 16GB RAM | 1TB SSD | 14.0 FHD Touch",
      },
      {
        model: "XPS 15 9530",
        specs: "Core i7-13700H | 32GB RAM | 1TB SSD | RTX 4060 | 15.6 OLED",
      },
    ],
    HP: [
      {
        model: "Essential 250 G9",
        specs: "Core i3-1215U | 8GB RAM | 256GB SSD | 15.6 HD",
      },
      {
        model: "ProBook 450 G10",
        specs: "Core i5-1335U | 16GB RAM | 512GB SSD | 15.6 FHD",
      },
      {
        model: "EliteBook 840 G10",
        specs: "Core i7-1355U | 16GB RAM | 512GB SSD | 14.0 WUXGA",
      },
      {
        model: "ZBook Power G10 Workstation",
        specs: "Core i7-13700H | 32GB RAM | 1TB SSD | RTX A1000",
      },
    ],
    Lenovo: [
      {
        model: "IdeaPad 3 15IAU7",
        specs: "Core i5-1235U | 8GB RAM | 512GB SSD | 15.6 FHD",
      },
      {
        model: "ThinkPad E14 Gen 5",
        specs: "Core i5-1335U | 16GB RAM | 512GB SSD | 14.0 FHD",
      },
      {
        model: "ThinkPad T14 Gen 4",
        specs: "Core i7-1355U | 16GB RAM | 512GB SSD | 14.0 WUXGA",
      },
      {
        model: "ThinkPad P16s Gen 2",
        specs: "Core i7-13700H | 32GB RAM | 1TB SSD | RTX A500",
      },
    ],
    "Apple (MacBook)": [
      {
        model: 'MacBook Air M3 13"',
        specs: "Apple M3 Chip (8-Core CPU / 10-Core GPU) | 16GB Unified | 512GB SSD",
      },
      {
        model: 'MacBook Pro M3 Pro 14"',
        specs: "Apple M3 Pro (12-Core CPU / 18-Core GPU) | 18GB Unified | 512GB SSD",
      },
      {
        model: 'MacBook Pro M3 Max 16"',
        specs: "Apple M3 Max (14-Core CPU / 30-Core GPU) | 36GB Unified | 1TB SSD",
      },
    ],
  },
  "أجهزة مكتبية (Desktops)": {
    Dell: [
      {
        model: "OptiPlex 3000 Tower",
        specs: "Core i5-12500 | 8GB RAM | 512GB SSD",
      },
      {
        model: "OptiPlex 5000 SFF",
        specs: "Core i5-12500 | 16GB RAM | 512GB SSD",
      },
      {
        model: "OptiPlex 7010 Micro",
        specs: "Core i7-13700 | 16GB RAM | 512GB SSD | Ultra Compact",
      },
    ],
    HP: [
      {
        model: "ProDesk 400 G9 Tower",
        specs: "Core i5-12500 | 8GB RAM | 512GB SSD",
      },
      {
        model: "EliteDesk 800 G9 SFF",
        specs: "Core i7-13700 | 16GB RAM | 1TB SSD",
      },
    ],
  },
  "سيرفرات ووحدات تخزين (Servers & Storage)": {
    Dell: [
      {
        model: "PowerEdge T350 Tower Server",
        specs: "1x Intel Xeon E-2336 | 16GB RAM | 2x 2TB SATA Enterprise HDD",
      },
      {
        model: "PowerEdge R450 Rack Server",
        specs: "1x Intel Xeon Silver 4310 | 32GB RAM RDIMM | 2x 1.2TB SAS HDD | PERC H755",
      },
      {
        model: "PowerEdge R760 Rack Server",
        specs: "2x Intel Xeon Silver 4410Y | 64GB RAM DDR5 | 4x 2.4TB SAS | Dual Hot-Plug PSU",
      },
    ],
    HP: [
      {
        model: "ProLiant ML30 Gen11 Tower",
        specs: "1x Intel Xeon E-2434 | 16GB RAM | 2x 2TB SATA",
      },
      {
        model: "ProLiant DL360 Gen11 Rack",
        specs: "1x Intel Xeon Silver 4410Y | 32GB DDR5 | 2x 1.2TB SAS",
      },
      {
        model: "ProLiant DL380 Gen11 Rack",
        specs: "2x Intel Xeon Silver 5415+ | 64GB DDR5 | 4x 2.4TB SAS | Redundant PSU",
      },
    ],
    Synology: [
      {
        model: "NAS DiskStation DS923+",
        specs: "AMD Ryzen R1600 | 4GB DDR4 ECC | 4-Bay Desktop Tower",
      },
      {
        model: "NAS RackStation RS2423+",
        specs: "AMD Ryzen V1780B | 8GB DDR4 ECC | 12-Bay Storage Chassis",
      },
    ],
  },
  "شبكات وربط (Networking & Switches)": {
    Cisco: [
      {
        model: "Business CBS250-24T-4G",
        specs: "24 Ports Gigabit | 4x 1G SFP Smart Managed Switch",
      },
      {
        model: "Business CBS350-24P-4G (PoE)",
        specs: "24 Ports Gigabit PoE+ (195W) | 4x 1G SFP Layer 3 Switch",
      },
      {
        model: "Catalyst C9200L-24T-4G",
        specs: "24 Ports Data Only | 4x 1G Uplinks | Network Essentials",
      },
      {
        model: "Catalyst C9300-48P (PoE+)",
        specs: "48 Ports PoE+ | Modular Uplinks | StackWise-480",
      },
    ],
    MikroTik: [
      {
        model: "hEX gr3 (RB750Gr3)",
        specs: "2-Core 880MHz CPU | 256MB RAM | 5x Gigabit LAN | RouterOS L4",
      },
      {
        model: "RB5009UG+S+IN",
        specs: "Marvell Amethyst 4-Core | 1GB RAM | 7x Gig LAN | 1x 2.5G | 1x SFP+",
      },
      {
        model: "CCR2004-16G-2S+",
        specs: "AL32400 4-Core 1.7GHz | 4GB RAM | 16x Gigabit LAN | 2x 10G SFP+",
      },
      {
        model: "Cloud Smart Switch CSS326",
        specs: "24x Gigabit Ethernet Ports | 2x SFP+ Cages | SwOS",
      },
    ],
    Aruba: [
      {
        model: "Instant On 1930 24G",
        specs: "24 Ports Gig | 4x SFP/SFP+ Slots | Smart Managed Layer 2+",
      },
      {
        model: "Instant On 1960 48G PoE",
        specs: "48 Ports Gig PoE (370W) | 2x 10G Base-T | 2x SFP+ Slots",
      },
    ],
    "Ubiquiti (UniFi)": [
      {
        model: "UniFi Dream Machine Pro",
        specs: "Enterprise Security Gateway & Network Appliance | 10G SFP+",
      },
      {
        model: "UniFi Switch Pro 24 PoE",
        specs: "24 Ports Layer 3 Switch | 16x PoE+ & 8x PoE++ | 2x 10G SFP+",
      },
    ],
  },
  "جدران حماية وأمن معلومات (Firewalls)": {
    Sophos: [
      {
        model: "XGS 116 Firewall",
        specs: 'Form Factor: Desktop | Throughput: 7.7 Gbps | 8x Gig copper | 1x SFP',
      },
      {
        model: "XGS 2100 Firewall",
        specs: "Form Factor: 1U Rackmount | Throughput: 30 Gbps | 8x Gig copper | 2x SFP+",
      },
    ],
    Fortinet: [
      {
        model: "FortiGate FG-40F",
        specs: "Firewall: 5 Gbps | IPS: 1 Gbps | NGFW: 800 Mbps | 5x GE RJ45",
      },
      {
        model: "FortiGate FG-60F",
        specs: "Firewall: 10 Gbps | IPS: 1.4 Gbps | NGFW: 1 Gbps | 10x GE RJ45",
      },
      {
        model: "FortiGate FG-100F",
        specs: "Firewall: 20 Gbps | IPS: 2.6 Gbps | NGFW: 1.6 Gbps | 2x 10G SFP+",
      },
    ],
    "Netgate (pfSense)": [
      {
        model: "Netgate 4100 Base",
        specs: "Intel Atom 2-Core | 4GB DDR4 | 2x 1GbE / SFP Combo | 4x 2.5 GbE",
      },
      {
        model: "Netgate 6100 Max",
        specs: "Intel Atom 4-Core | 8GB DDR4 | 2x 10G SFP+ | 2x 2.5G | 4x 1G",
      },
    ],
  },
  "أنظمة تليفونات وصوتيات (VoIP Telephony)": {
    Yealink: [
      {
        model: "SIP-T31P IP Phone",
        specs: '2 Lines | 2.3" Backlit LCD | HD Voice | Dual 10/100M Ports PoE',
      },
      {
        model: "SIP-T46U IP Phone",
        specs: '16 Lines | 4.3" Color Display | Dual USB Ports | Gigabit PoE',
      },
      {
        model: "CP965 Conference Phone",
        specs: "Android 9.0 | 5-inch Touch Screen | 20-foot Microphone Pickup",
      },
    ],
    Grandstream: [
      {
        model: "GRP2602P IP Phone",
        specs: "2 Lines / 4 SIP Accounts | HD Audio | Backlit Display | PoE Integrated",
      },
      {
        model: "UCM6302 IP PBX Appliance",
        specs: "Up to 1000 Users | 150 Concurrent Calls | 2x FXS | 2x FXO Ports",
      },
    ],
  },
  "أجهزة طاقة غير منقطعة (UPS)": {
    APC: [
      {
        model: "Easy UPS BV1000I-MS",
        specs: "1000VA / 600W | 230V | 4x Universal Outlets | AVR",
      },
      {
        model: "Smart-UPS SMT1500IC",
        specs: "1500VA / 1000W | Line-Interactive | LCD | Cloud-Monitoring",
      },
      {
        model: "Smart-UPS SRT3000XLI",
        specs: "3000VA / 2700W | Online Double-Conversion | 3U Rackmount",
      },
    ],
    CyberPower: [
      {
        model: "UT1500E-AS UPS",
        specs: "1500VA / 900W | Line-Interactive | 4x Universal Outlets | AVR",
      },
      {
        model: "PR3000ERTXL2U Professional",
        specs: "3000VA / 3000W | Pure Sine Wave | Line-Interactive | 2U Rack",
      },
    ],
  },
  "قطع غيار ومكونات داخلية (PC Components)": {
    Kingston: [
      {
        model: "RAM Fury Beast 16GB DDR5 5600MHz",
        specs: "Desktop Gaming/Workstation RAM | CL40 | Single Module",
      },
      {
        model: "RAM KVR 8GB DDR4 3200MHz Laptop",
        specs: "Notebook Sodimm RAM | CL22 | 1.2V",
      },
      {
        model: "SSD NV2 1TB NVMe M.2",
        specs: "PCIe 4.0 x4 | Read 3500MB/s | Write 2100MB/s",
      },
    ],
    Crucial: [
      {
        model: "RAM 16GB DDR4 3200MHz Desktop",
        specs: "Crucial Basics | CL22 | 1.2V UDIMM",
      },
      {
        model: "SSD P3 Plus 500GB NVMe",
        specs: "Gen4 PCIe M.2 2280 | up to 4700MB/s",
      },
    ],
    Samsung: [
      {
        model: "SSD 990 PRO 1TB NVMe M.2",
        specs: "PCIe Gen 4.0 | Read 7450MB/s | For High-End Dev Stations",
      },
    ],
    "Western Digital": [
      {
        model: 'HDD Blue 1TB SATA 3.5"',
        specs: "Desktop Storage | 7200 RPM | 64MB Cache",
      },
      {
        model: "HDD Purple 4TB Surveillance",
        specs: "CCTV & DVR Storage | 24/7 Reliable | 5400 RPM",
      },
    ],
  },
  "شاشات وعرض (Monitors & Displays)": {
    Samsung: [
      {
        model: 'Essential Monitor S3 S31C 24"',
        specs: "FHD Flat Panel | 75Hz | IPS | HDMI & D-Sub",
      },
      {
        model: 'Odyssey G3 27" Gaming',
        specs: "FHD | 165Hz | 1ms | VA Panel | DP & HDMI",
      },
    ],
    Dell: [
      {
        model: 'Professional P2422H 24"',
        specs: "FHD 1080p | 60Hz | IPS | HDMI / DP / VGA / USB Hub",
      },
      {
        model: 'UltraSharp U2424H 24"',
        specs: "Premium Color Accuracy | 120Hz | IPS Black | Slim Bezel",
      },
    ],
    LG: [
      {
        model: '24MR400-B 24"',
        specs: "FHD | 100Hz | IPS | AMD FreeSync | Borderless Design",
      },
    ],
  },
  "ملحقات وإدخال (Keyboards & Mice)": {
    Logitech: [
      {
        model: "MK270 Wireless Combo",
        specs: "Full-Size Keyboard + Compact Mouse | USB Nano Receiver",
      },
      {
        model: "K120 Wired USB Keyboard",
        specs: "Standard Arab/Eng Layout | Spill-Resistant | Durable",
      },
      {
        model: "B100 Optical USB Mouse",
        specs: "Wired Mouse | 800 DPI | Ambidextrous Design",
      },
      {
        model: "MX Master 3S Wireless",
        specs: "Premium Ergonomic Mouse | 8K DPI | Silent Clicks | Bluetooth",
      },
    ],
    HP: [
      {
        model: "150 Wired Mouse & Keyboard Combo",
        specs: "Ergonomic Business Combo | Plug and Play USB",
      },
    ],
    Dell: [
      {
        model: "KM3322W Wireless Combo",
        specs: "Anti-fade Keys | Long Battery Life | Slim Design",
      },
    ],
  },
  "صوتيات وسماعات (Audio & Headsets)": {
    Logitech: [
      {
        model: "H390 USB Computer Headset",
        specs: "Wired Business Headset | Noise-Cancelling Mic | In-line Controls",
      },
    ],
    Anker: [
      {
        model: "Soundcore Life Q30 Wireless",
        specs: "Over-Ear Headset | Hybrid Active Noise Cancelling | Bluetooth",
      },
    ],
    Redragon: [
      {
        model: "H510 Zeus Wired Headset",
        specs: "7.1 Surround Sound | Detachable Microphone | Multi-Platform",
      },
    ],
  },
  "وسائط تخزين محمولة (Flash Drives & Portable)": {
    SanDisk: [
      {
        model: "Cruzer Blade 64GB USB 2.0",
        specs: "Compact Plastic Flash Drive | Black & Red",
      },
      {
        model: "Ultra Shift 128GB USB 3.0",
        specs: "High-Speed Flash Drive | Up to 100MB/s Read",
      },
    ],
    Kingston: [
      {
        model: "DataTraveler Exodia 64GB USB 3.2",
        specs: "Protective Cap Design | Light Loop attachment",
      },
    ],
    "Western Digital": [
      {
        model: 'Elements Portable 2TB External',
        specs: '2.5" External Hard Drive | USB 3.0 | Plug & Play',
      },
    ],
  },
  "كابلات ووصلات الطاقة والداتا (Cables & Adapters)": {
    Ugreen: [
      {
        model: "HDMI 2.0 Cable 3 Meters",
        specs: "4K@60Hz High-Speed | Braided Nylon | Gold-Plated",
      },
      {
        model: "USB-C to Ethernet Adapter",
        specs: "Gigabit 1000Mbps RJ45 | Aluminum Shell",
      },
      {
        model: "DisplayPort to HDMI Cable 1.8m",
        specs: "1080p Resolution | Uni-Directional Male to Male",
      },
    ],
    Generic: [
      {
        model: "Desktop PC Power Cable 1.5m",
        specs: "Standard 3-Pin UK/EG Plug | 10A Heavy Duty",
      },
      {
        model: "Cat6 Network Patch Cord 2m",
        specs: "Pure Copper RJ45 LAN Cable | Molded Boot Snagless",
      },
    ],
  },
  "هواتف ذكية وموبايلات (Mobile Phones)": {
    "Apple (iPhone)": [
      {
        model: "iPhone 11",
        specs: '64GB Storage | 4GB RAM | Liquid Retina HD 6.1" (Corporate Standard Legacy)',
      },
      {
        model: "iPhone 13",
        specs: '128GB Storage | 4GB RAM | Super Retina XDR 6.1" | A15 Bionic',
      },
      {
        model: "iPhone 15 Pro",
        specs: "256GB Storage | 8GB RAM | Titanium Design | Pro Camera System",
      },
    ],
    Samsung: [
      {
        model: "Galaxy A15",
        specs: "128GB Storage | 4GB RAM | Super AMOLED 90Hz | (Budget Corporate Fleet)",
      },
      {
        model: "Galaxy A53 5G",
        specs: "128GB Storage | 6GB RAM | Super AMOLED 120Hz | 5G",
      },
      {
        model: "Galaxy A55 5G",
        specs: "256GB Storage | 8GB RAM | Knox Vault Security | Optimized for Business",
      },
      {
        model: "Galaxy S24 Ultra",
        specs: "512GB Storage | 12GB RAM | Dynamic AMOLED 2X | S-Pen Included (VIP Hub)",
      },
    ],
    Xiaomi: [
      {
        model: "Redmi Note 13",
        specs: "128GB Storage | 8GB RAM | 108MP Triple Camera | 33W Fast Charge",
      },
      {
        model: "Poco X6 Pro",
        specs: "512GB Storage | 12GB RAM | Dimensity 8300-Ultra | High Performance",
      },
    ],
    Realme: [
      {
        model: "Realme C67",
        specs: "128GB Storage | 8GB RAM | Snapdragon 685 | Ultra Durable Battery",
      },
    ],
  },
};
