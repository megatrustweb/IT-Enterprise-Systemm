"use client";

import { ChangeEvent, DragEvent, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Clipboard,
  CloudUpload,
  Copy,
  CreditCard,
  Edit3,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Server,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

type PermissionRole = "Admin" | "Developer" | "DevOps";

type EmployeeOption = {
  id: number;
  full_name: string | null;
  job_title: string | null;
};

type ServerPermission = {
  id: string;
  employeeId: number;
  employeeName: string;
  role: PermissionRole;
};

type HetznerServer = {
  id: string;
  serverName: string;
  ip: string;
  username: string;
  monthlyUsd: number;
  description: string;
  permissions: ServerPermission[];
};

type HetznerNode = {
  id: string;
  name: string;
  description: string;
  servers: HetznerServer[];
};

type HetznerAccount = {
  id: string;
  name: string;
  dueDate: string;
  portalUrl: string;
  username: string;
  password: string;
  nodes: HetznerNode[];
};

type InvoiceRecord = {
  id: string;
  accountId: string;
  name: string;
  type: string;
  size: number;
  uploadedAt: string;
  dataUrl: string;
};

type NodeForm = {
  id?: string;
  name: string;
  description: string;
  servers: HetznerServer[];
};

const accountsStorageKey = "hetzner_accounts_v2";
const invoicesStorageKey = "hetzner_invoice_archive_v2";
const fallbackUsdEgpRate = 50.5;

const roleOptions: PermissionRole[] = ["Admin", "Developer", "DevOps"];

const createId = (prefix: string) => {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  return `${prefix}-${randomPart}`;
};

const emptyServer = (): HetznerServer => ({
  id: createId("server"),
  serverName: "",
  ip: "",
  username: "",
  monthlyUsd: 0,
  description: "",
  permissions: [],
});

const defaultAccounts: HetznerAccount[] = [
  {
    id: "hetzner-main",
    name: "Main Hetzner Account",
    dueDate: "2026-07-15",
    portalUrl: "https://accounts.hetzner.com/login",
    username: "it.megatrust@gmail.com",
    password: "",
    nodes: [
      {
        id: "node-production",
        name: "Production Core Node",
        description: "Primary production cloud node. Add servers from the edit popup.",
        servers: [],
      },
    ],
  },
];

function formatCurrency(value: number, currency: "USD" | "EGP") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "USD" ? 2 : 0,
  }).format(value);
}

function formatFileSize(size: number) {
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getCountdownParts(targetDate: string) {
  const now = new Date().getTime();
  const target = new Date(`${targetDate}T23:59:59`).getTime();
  const diff = Math.max(0, target - now);

  return {
    days: Math.floor(diff / (1000 * 60 * 60 * 24)),
    hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
    minutes: Math.floor((diff / (1000 * 60)) % 60),
  };
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function getNodeTotalUsd(node: HetznerNode) {
  return node.servers.reduce((total, server) => total + Number(server.monthlyUsd || 0), 0);
}

function getAccountTotalUsd(account: HetznerAccount) {
  return account.nodes.reduce((total, node) => total + getNodeTotalUsd(node), 0);
}

export default function HetznerServiceDashboardPage() {
  const [accounts, setAccounts] = useState<HetznerAccount[]>(defaultAccounts);
  const [selectedAccountId, setSelectedAccountId] = useState(defaultAccounts[0].id);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [copiedIp, setCopiedIp] = useState<string | null>(null);
  const [countdownTick, setCountdownTick] = useState(0);
  const [usdEgpRate, setUsdEgpRate] = useState(fallbackUsdEgpRate);
  const [rateStatus, setRateStatus] = useState("Fallback FX rate");
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isNodeModalOpen, setIsNodeModalOpen] = useState(false);
  const [accountForm, setAccountForm] = useState<HetznerAccount>(defaultAccounts[0]);
  const [nodeForm, setNodeForm] = useState<NodeForm>({
    name: "",
    description: "",
    servers: [emptyServer()],
  });
  const [permissionDrafts, setPermissionDrafts] = useState<
    Record<string, { employeeId: string; role: PermissionRole }>
  >({});

  const selectedAccount =
    accounts.find((account) => account.id === selectedAccountId) ?? accounts[0];
  const accountInvoices = invoices.filter((invoice) => invoice.accountId === selectedAccount.id);
  const countdown = useMemo(
    () => getCountdownParts(selectedAccount.dueDate),
    [countdownTick, selectedAccount.dueDate],
  );
  const accountTotalUsd = getAccountTotalUsd(selectedAccount);
  const accountTotalEgp = accountTotalUsd * usdEgpRate;

  useEffect(() => {
    try {
      const storedAccounts = localStorage.getItem(accountsStorageKey);
      if (storedAccounts) {
        const parsed = JSON.parse(storedAccounts) as HetznerAccount[];
        if (Array.isArray(parsed) && parsed.length) {
          setAccounts(parsed);
          setSelectedAccountId(parsed[0].id);
        }
      }

      const storedInvoices = localStorage.getItem(invoicesStorageKey);
      if (storedInvoices) setInvoices(JSON.parse(storedInvoices) as InvoiceRecord[]);
    } catch {
      setAccounts(defaultAccounts);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(accountsStorageKey, JSON.stringify(accounts));
  }, [accounts]);

  useEffect(() => {
    localStorage.setItem(invoicesStorageKey, JSON.stringify(invoices));
  }, [invoices]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdownTick((current) => current + 1);
    }, 60_000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const fetchEmployees = async () => {
      try {
        const res = await fetch("/api/employees");
        const payload = await res.json().catch(() => null);
        setEmployees(
          res.ok && payload?.ok ? ((payload.employees as EmployeeOption[]) ?? []) : [],
        );
      } catch {
        setEmployees([]);
      }
    };

    void fetchEmployees();
  }, []);

  useEffect(() => {
    let isMounted = true;

    const fetchRate = async () => {
      try {
        const response = await fetch("https://open.er-api.com/v6/latest/USD", {
          cache: "no-store",
        });
        const payload = await response.json();
        const rate = Number(payload?.rates?.EGP);

        if (isMounted && Number.isFinite(rate) && rate > 0) {
          setUsdEgpRate(rate);
          setRateStatus(`Live USD/EGP updated ${new Date().toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
          })}`);
        }
      } catch {
        if (isMounted) setRateStatus("Live FX unavailable. Using fallback rate.");
      }
    };

    void fetchRate();
    const timer = window.setInterval(fetchRate, 30 * 60 * 1000);

    return () => {
      isMounted = false;
      window.clearInterval(timer);
    };
  }, []);

  const persistSelectedAccount = (patch: Partial<HetznerAccount>) => {
    setAccounts((current) =>
      current.map((account) =>
        account.id === selectedAccount.id ? { ...account, ...patch } : account,
      ),
    );
  };

  const openAccountModal = (mode: "new" | "edit") => {
    setAccountForm(
      mode === "edit"
        ? selectedAccount
        : {
            id: createId("hetzner"),
            name: "",
            dueDate: new Date().toISOString().slice(0, 10),
            portalUrl: "https://accounts.hetzner.com/login",
            username: "",
            password: "",
            nodes: [],
          },
    );
    setIsAccountModalOpen(true);
  };

  const saveAccount = () => {
    const nextAccount = {
      ...accountForm,
      name: accountForm.name.trim() || "Untitled Hetzner Account",
    };

    setAccounts((current) => {
      const exists = current.some((account) => account.id === nextAccount.id);
      return exists
        ? current.map((account) => (account.id === nextAccount.id ? nextAccount : account))
        : [...current, nextAccount];
    });
    setSelectedAccountId(nextAccount.id);
    setIsAccountModalOpen(false);
  };

  const openNodeModal = (node?: HetznerNode) => {
    setNodeForm(
      node
        ? {
            id: node.id,
            name: node.name,
            description: node.description,
            servers: node.servers.length ? node.servers : [emptyServer()],
          }
        : {
            name: "",
            description: "",
            servers: [emptyServer()],
          },
    );
    setPermissionDrafts({});
    setIsNodeModalOpen(true);
  };

  const saveNode = () => {
    const nextNode: HetznerNode = {
      id: nodeForm.id ?? createId("node"),
      name: nodeForm.name.trim() || "Untitled Node",
      description: nodeForm.description.trim(),
      servers: nodeForm.servers.map((server) => ({
        ...server,
        serverName: server.serverName.trim() || "Unnamed Server",
      })),
    };

    setAccounts((current) =>
      current.map((account) => {
        if (account.id !== selectedAccount.id) return account;
        const exists = account.nodes.some((node) => node.id === nextNode.id);
        return {
          ...account,
          nodes: exists
            ? account.nodes.map((node) => (node.id === nextNode.id ? nextNode : node))
            : [...account.nodes, nextNode],
        };
      }),
    );
    setIsNodeModalOpen(false);
  };

  const deleteNode = (nodeId: string) => {
    setAccounts((current) =>
      current.map((account) =>
        account.id === selectedAccount.id
          ? { ...account, nodes: account.nodes.filter((node) => node.id !== nodeId) }
          : account,
      ),
    );
  };

  const patchServer = (serverId: string, patch: Partial<HetznerServer>) => {
    setNodeForm((current) => ({
      ...current,
      servers: current.servers.map((server) =>
        server.id === serverId ? { ...server, ...patch } : server,
      ),
    }));
  };

  const addPermissionToServer = (serverId: string) => {
    const draft = permissionDrafts[serverId];
    const employeeId = Number(draft?.employeeId);
    const employee = employees.find((item) => item.id === employeeId);
    if (!employee) return;

    const nextPermission: ServerPermission = {
      id: `${serverId}-${employee.id}-${draft.role}`,
      employeeId: employee.id,
      employeeName: employee.full_name ?? `Employee #${employee.id}`,
      role: draft.role,
    };

    setNodeForm((current) => ({
      ...current,
      servers: current.servers.map((server) =>
        server.id === serverId
          ? {
              ...server,
              permissions: [
                ...server.permissions.filter(
                  (permission) =>
                    !(
                      permission.employeeId === nextPermission.employeeId &&
                      permission.role === nextPermission.role
                    ),
                ),
                nextPermission,
              ],
            }
          : server,
      ),
    }));
  };

  const removePermission = (serverId: string, permissionId: string) => {
    setNodeForm((current) => ({
      ...current,
      servers: current.servers.map((server) =>
        server.id === serverId
          ? {
              ...server,
              permissions: server.permissions.filter((permission) => permission.id !== permissionId),
            }
          : server,
      ),
    }));
  };

  const copyIp = async (ip: string) => {
    if (!ip) return;
    await navigator.clipboard.writeText(ip);
    setCopiedIp(ip);
    window.setTimeout(() => setCopiedIp(null), 1600);
  };

  const handleFiles = async (files: FileList | File[]) => {
    const pickedFiles = Array.from(files).filter((file) =>
      file.type.includes("pdf") || file.type.includes("image"),
    );
    if (!pickedFiles.length) return;

    setIsUploading(true);
    const uploaded = await Promise.all(
      pickedFiles.map(async (file) => ({
        id: `${selectedAccount.id}-${Date.now()}-${file.name}`,
        accountId: selectedAccount.id,
        name: file.name,
        type: file.type,
        size: file.size,
        uploadedAt: new Date().toISOString(),
        dataUrl: await fileToDataUrl(file),
      })),
    );

    setInvoices((current) => [...uploaded, ...current]);
    setIsUploading(false);
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) void handleFiles(event.target.files);
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    void handleFiles(event.dataTransfer.files);
  };

  return (
    <main className="space-y-6 text-slate-100">
      <section className="relative overflow-hidden rounded-[2rem] border border-cyan-300/15 bg-slate-950/65 p-6 shadow-[0_0_80px_rgba(34,211,238,0.13)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(59,130,246,0.04)_1px,transparent_1px)] bg-[size:34px_34px] opacity-45" />
        <div className="pointer-events-none absolute -right-28 top-0 h-80 w-80 rounded-full bg-blue-500/15 blur-3xl" />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.24em] text-cyan-100">
              <Server className="h-3.5 w-3.5" />
              Hetzner Services Control
            </p>
            <h1 className="mt-4 text-3xl font-black tracking-tight text-white sm:text-5xl">
              Hetzner Nodes & Server Billing
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-300">
              Add accounts, secure login profiles, nodes, nested servers, employee access roles, and monthly USD billing with live EGP conversion.
            </p>
          </div>

          <div className="rounded-3xl border border-white/10 bg-slate-950/75 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <div className="text-4xl font-black tracking-tight text-red-500">Hetzner</div>
            <p className="mt-2 font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
              Cloud Infrastructure
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 rounded-3xl border border-white/10 bg-slate-950/55 p-5 backdrop-blur-2xl lg:grid-cols-[1.2fr_auto_auto_1fr]">
        <label className="block">
          <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            Account
          </span>
          <select
            value={selectedAccountId}
            onChange={(event) => setSelectedAccountId(event.target.value)}
            className="w-full rounded-2xl border border-cyan-300/25 bg-slate-950/80 px-4 py-3 text-sm text-cyan-50 outline-none transition focus:border-cyan-300/70"
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() => openAccountModal("edit")}
          className="self-end rounded-2xl border border-violet-300/35 bg-violet-500/15 px-4 py-3 text-sm font-bold text-violet-100 transition hover:-translate-y-0.5 hover:bg-violet-500/25"
          title="Account login profile"
        >
          <span className="inline-flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            Login Profile
          </span>
        </button>

        <button
          type="button"
          onClick={() => openAccountModal("new")}
          className="self-end rounded-2xl border border-cyan-300/35 bg-cyan-500/15 px-4 py-3 text-sm font-bold text-cyan-100 shadow-[0_0_24px_rgba(34,211,238,0.18)] transition hover:-translate-y-0.5 hover:bg-cyan-500/25"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="h-4 w-4" />
            Add Account
          </span>
        </button>

        <label className="block">
          <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            Monthly Due Date
          </span>
          <input
            type="date"
            value={selectedAccount.dueDate}
            onChange={(event) => persistSelectedAccount({ dueDate: event.target.value })}
            className="w-full rounded-2xl border border-blue-300/25 bg-slate-950/80 px-4 py-3 text-sm text-blue-50 outline-none transition focus:border-blue-300/70"
          />
        </label>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-cyan-300/15 bg-slate-950/45 p-4 backdrop-blur-xl">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
                Account Nodes
              </p>
              <h2 className="mt-1 text-xl font-black text-white">{selectedAccount.name}</h2>
              <p className="mt-1 text-xs text-slate-400">
                Login username: {selectedAccount.username || "Not registered"} · Password hidden
              </p>
            </div>
            <button
              type="button"
              onClick={() => openNodeModal()}
              className="inline-flex items-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-4 py-3 text-sm font-bold text-emerald-100 transition hover:-translate-y-0.5 hover:bg-emerald-500/25"
            >
              <Plus className="h-4 w-4" />
              Add Node / Server
            </button>
          </div>

          {selectedAccount.nodes.length ? (
            selectedAccount.nodes.map((node) => {
              const nodeTotalUsd = getNodeTotalUsd(node);
              const nodeTotalEgp = nodeTotalUsd * usdEgpRate;

              return (
                <motion.article
                  key={node.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="overflow-hidden rounded-3xl border border-cyan-300/15 bg-slate-950/55 shadow-[0_18px_55px_rgba(2,6,23,0.32)] backdrop-blur-2xl"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 p-5">
                    <div>
                      <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
                        Node
                      </p>
                      <h3 className="mt-2 text-2xl font-black text-white">{node.name}</h3>
                      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
                        {node.description || "No node description registered yet."}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => openNodeModal(node)}
                        className="rounded-xl border border-cyan-300/25 bg-cyan-500/10 p-2 text-cyan-100 transition hover:bg-cyan-500/20"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteNode(node.id)}
                        className="rounded-xl border border-rose-300/25 bg-rose-500/10 p-2 text-rose-100 transition hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3 p-5">
                    {node.servers.length ? (
                      node.servers.map((server) => (
                        <div
                          key={server.id}
                          className="rounded-2xl border border-white/10 bg-slate-900/35 p-4"
                        >
                          <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr_0.8fr]">
                            <div>
                              <p className="text-xs text-slate-500">Server Name</p>
                              <h4 className="mt-1 text-lg font-black text-white">
                                {server.serverName}
                              </h4>
                              <p className="mt-2 text-sm leading-6 text-slate-400">
                                {server.description || "No server description."}
                              </p>
                            </div>
                            <div className="space-y-3">
                              <div>
                                <p className="text-xs text-slate-500">Server IP</p>
                                <div className="mt-1 flex items-center gap-2">
                                  <span className="font-mono text-sm font-bold text-cyan-100">
                                    {server.ip || "0.0.0.0"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void copyIp(server.ip)}
                                    className="rounded-lg border border-cyan-300/25 bg-cyan-500/10 p-1.5 text-cyan-100"
                                  >
                                    {copiedIp === server.ip ? (
                                      <Clipboard className="h-3.5 w-3.5" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Username</p>
                                <p className="mt-1 font-mono text-sm text-slate-100">
                                  {server.username || "Not registered"}
                                </p>
                              </div>
                            </div>
                            <div className="rounded-2xl border border-emerald-300/20 bg-emerald-500/10 p-4">
                              <p className="text-xs text-emerald-100/70">Monthly Server Cost</p>
                              <p className="mt-1 text-2xl font-black text-white">
                                {formatCurrency(server.monthlyUsd, "USD")}
                              </p>
                              <p className="mt-1 font-mono text-xs text-cyan-100">
                                {formatCurrency(server.monthlyUsd * usdEgpRate, "EGP")}
                              </p>
                            </div>
                          </div>

                          <div className="mt-4 flex flex-wrap gap-2">
                            {server.permissions.length ? (
                              server.permissions.map((permission) => (
                                <span
                                  key={permission.id}
                                  className="inline-flex items-center gap-2 rounded-full border border-violet-300/25 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-100"
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  {permission.employeeName} · {permission.role}
                                </span>
                              ))
                            ) : (
                              <span className="rounded-full border border-amber-300/25 bg-amber-500/10 px-3 py-1 text-xs text-amber-100">
                                No employee permissions registered
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/35 p-8 text-center text-sm text-slate-400">
                        No servers inside this node yet.
                      </div>
                    )}
                  </div>

                  <div className="grid gap-3 border-t border-white/10 bg-slate-950/45 p-5 md:grid-cols-2">
                    <div className="rounded-2xl border border-white/10 bg-slate-900/45 p-4">
                      <p className="text-xs text-slate-500">Node Total USD</p>
                      <p className="mt-1 text-3xl font-black text-white">
                        {formatCurrency(nodeTotalUsd, "USD")}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-cyan-300/20 bg-cyan-500/10 p-4">
                      <p className="text-xs text-cyan-100/70">Node Total EGP</p>
                      <p className="mt-1 text-3xl font-black text-cyan-100">
                        {formatCurrency(nodeTotalEgp, "EGP")}
                      </p>
                    </div>
                  </div>
                </motion.article>
              );
            })
          ) : (
            <div className="rounded-3xl border border-dashed border-cyan-300/20 bg-slate-950/45 p-12 text-center text-slate-300">
              No nodes registered for this account yet. Add the first node from the popup.
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-3xl border border-cyan-300/20 bg-slate-950/70 p-5 shadow-[0_0_55px_rgba(34,211,238,0.12)] backdrop-blur-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
              Total Monthly Invoice
            </p>
            <div className="mt-4 space-y-3">
              <div className="rounded-2xl border border-white/10 bg-slate-900/45 p-4">
                <p className="text-xs text-slate-400">USD</p>
                <p className="mt-1 text-3xl font-black text-white">
                  {formatCurrency(accountTotalUsd, "USD")}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-blue-500/10 p-4">
                <p className="text-xs text-blue-200/80">EGP Converted</p>
                <p className="mt-1 text-3xl font-black text-cyan-100">
                  {formatCurrency(accountTotalEgp, "EGP")}
                </p>
                <p className="mt-2 text-xs text-slate-400">
                  USD/EGP {usdEgpRate.toFixed(2)} · {rateStatus}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-blue-300/20 bg-slate-950/70 p-5 backdrop-blur-2xl">
            <p className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-blue-300/80">
              <CalendarClock className="h-4 w-4" />
              Payment Countdown
            </p>
            <div className="mt-5 grid grid-cols-3 gap-2">
              {[
                ["Days", countdown.days],
                ["Hours", countdown.hours],
                ["Minutes", countdown.minutes],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-2xl border border-white/10 bg-slate-900/50 p-3 text-center"
                >
                  <p className="text-2xl font-black text-white">{value}</p>
                  <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-slate-500">
                    {label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </section>

      <section className="rounded-3xl border border-cyan-300/15 bg-slate-950/55 p-5 backdrop-blur-2xl">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-cyan-300/80">
              Invoice Storage
            </p>
            <h2 className="mt-1 text-xl font-black text-white">Upload & Archive</h2>
          </div>
          <span className="rounded-full border border-cyan-300/20 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
            {accountInvoices.length} saved invoices
          </span>
        </div>

        <label
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
          className="flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-3xl border border-dashed border-cyan-300/25 bg-slate-950/55 p-6 text-center transition hover:border-cyan-300/60 hover:bg-cyan-500/10"
        >
          {isUploading ? (
            <Loader2 className="mb-3 h-8 w-8 animate-spin text-cyan-300" />
          ) : (
            <CloudUpload className="mb-3 h-9 w-9 text-cyan-300" />
          )}
          <p className="font-bold text-white">Drag PDF/Image invoice here</p>
          <p className="mt-1 text-sm text-slate-400">
            or click to upload. Files are saved in this browser archive for this account.
          </p>
          <input
            type="file"
            accept="application/pdf,image/*"
            multiple
            onChange={handleFileInput}
            className="hidden"
          />
        </label>

        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {accountInvoices.map((invoice) => (
            <button
              key={invoice.id}
              type="button"
              onClick={() => setPreviewInvoice(invoice)}
              className="group rounded-2xl border border-white/10 bg-slate-900/35 p-4 text-left transition hover:-translate-y-0.5 hover:border-cyan-300/35 hover:bg-slate-900/60"
            >
              <div className="flex items-center gap-3">
                <span className="rounded-xl border border-cyan-300/20 bg-cyan-500/10 p-2 text-cyan-100">
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-white">{invoice.name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {new Date(invoice.uploadedAt).toLocaleDateString()} · {formatFileSize(invoice.size)}
                  </p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      <AnimatePresence>
        {isAccountModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ y: 20, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0 }}
              className="w-full max-w-2xl rounded-3xl border border-cyan-300/20 bg-slate-950/95 p-6 shadow-[0_0_60px_rgba(34,211,238,0.2)]"
            >
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-black text-white">Hetzner Account Login Profile</h3>
                  <p className="mt-1 text-sm text-slate-400">
                    Credentials are registered here. The password is never displayed next to the account selector.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAccountModalOpen(false)}
                  className="rounded-xl border border-white/10 bg-slate-900/60 p-2 text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-sm text-slate-300">
                  Account Name
                  <input
                    value={accountForm.name}
                    onChange={(event) => setAccountForm((current) => ({ ...current, name: event.target.value }))}
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                    placeholder="Main Hetzner Account"
                  />
                </label>
                <label className="block text-sm text-slate-300">
                  Due Date
                  <input
                    type="date"
                    value={accountForm.dueDate}
                    onChange={(event) =>
                      setAccountForm((current) => ({ ...current, dueDate: event.target.value }))
                    }
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                  />
                </label>
                <label className="block text-sm text-slate-300 md:col-span-2">
                  Portal URL
                  <input
                    value={accountForm.portalUrl}
                    onChange={(event) =>
                      setAccountForm((current) => ({ ...current, portalUrl: event.target.value }))
                    }
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                    placeholder="https://accounts.hetzner.com/login"
                  />
                </label>
                <label className="block text-sm text-slate-300">
                  Username / Email
                  <input
                    value={accountForm.username}
                    onChange={(event) =>
                      setAccountForm((current) => ({ ...current, username: event.target.value }))
                    }
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                    placeholder="it@example.com"
                  />
                </label>
                <label className="block text-sm text-slate-300">
                  Password
                  <div className="mt-2 flex items-center gap-2 rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3">
                    <EyeOff className="h-4 w-4 text-slate-500" />
                    <input
                      type="password"
                      value={accountForm.password}
                      onChange={(event) =>
                        setAccountForm((current) => ({ ...current, password: event.target.value }))
                      }
                      className="min-w-0 flex-1 bg-transparent text-slate-100 outline-none"
                      placeholder="Stored securely in this profile"
                    />
                  </div>
                </label>
              </div>

              <button
                type="button"
                onClick={saveAccount}
                className="mt-5 w-full rounded-2xl border border-cyan-300/35 bg-cyan-500/15 px-5 py-3 font-bold text-cyan-100 transition hover:bg-cyan-500/25"
              >
                <span className="inline-flex items-center gap-2">
                  <Save className="h-4 w-4" />
                  Save Account Profile
                </span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isNodeModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ y: 20, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0 }}
              className="mx-auto my-8 w-full max-w-6xl rounded-3xl border border-cyan-300/20 bg-slate-950/95 p-6 shadow-[0_0_60px_rgba(34,211,238,0.2)]"
            >
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-black text-white">
                    {nodeForm.id ? "Edit Node & Servers" : "Add Node & Servers"}
                  </h3>
                  <p className="mt-1 text-sm text-slate-400">
                    Register node details, nested servers, responsible employees, and role-based permissions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsNodeModalOpen(false)}
                  className="rounded-xl border border-white/10 bg-slate-900/60 p-2 text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-sm text-slate-300">
                  Node Name
                  <input
                    value={nodeForm.name}
                    onChange={(event) => setNodeForm((current) => ({ ...current, name: event.target.value }))}
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                    placeholder="EG Core Node"
                  />
                </label>
                <label className="block text-sm text-slate-300">
                  Node Description
                  <input
                    value={nodeForm.description}
                    onChange={(event) =>
                      setNodeForm((current) => ({ ...current, description: event.target.value }))
                    }
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                    placeholder="Production, backups, integrations..."
                  />
                </label>
              </div>

              <div className="mt-5 space-y-4">
                {nodeForm.servers.map((server, index) => (
                  <div key={server.id} className="rounded-3xl border border-white/10 bg-slate-900/35 p-4">
                    <div className="mb-4 flex items-center justify-between">
                      <h4 className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
                        Server #{index + 1}
                      </h4>
                      <button
                        type="button"
                        onClick={() =>
                          setNodeForm((current) => ({
                            ...current,
                            servers: current.servers.filter((item) => item.id !== server.id),
                          }))
                        }
                        className="rounded-xl border border-rose-300/25 bg-rose-500/10 p-2 text-rose-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                      <label className="block text-sm text-slate-300">
                        Server Name
                        <input
                          value={server.serverName}
                          onChange={(event) => patchServer(server.id, { serverName: event.target.value })}
                          className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                          placeholder="CRM Bridge VM"
                        />
                      </label>
                      <label className="block text-sm text-slate-300">
                        Server IP
                        <input
                          value={server.ip}
                          onChange={(event) => patchServer(server.id, { ip: event.target.value })}
                          className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 font-mono text-slate-100 outline-none focus:border-cyan-300/70"
                          placeholder="188.40.242.103"
                        />
                      </label>
                      <label className="block text-sm text-slate-300">
                        Username
                        <input
                          value={server.username}
                          onChange={(event) => patchServer(server.id, { username: event.target.value })}
                          className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                          placeholder="root"
                        />
                      </label>
                      <label className="block text-sm text-slate-300">
                        Monthly USD Cost
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={server.monthlyUsd}
                          onChange={(event) => patchServer(server.id, { monthlyUsd: Number(event.target.value) })}
                          className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                          placeholder="35.90"
                        />
                      </label>
                      <label className="block text-sm text-slate-300 md:col-span-2 xl:col-span-4">
                        Description
                        <textarea
                          value={server.description}
                          onChange={(event) => patchServer(server.id, { description: event.target.value })}
                          className="mt-2 min-h-24 w-full resize-none rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/70"
                          placeholder="Server workload, hosted services, notes..."
                        />
                      </label>
                    </div>

                    <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/45 p-4">
                      <div className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
                        <select
                          value={permissionDrafts[server.id]?.employeeId ?? ""}
                          onChange={(event) =>
                            setPermissionDrafts((current) => ({
                              ...current,
                              [server.id]: {
                                employeeId: event.target.value,
                                role: current[server.id]?.role ?? "Developer",
                              },
                            }))
                          }
                          className="rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-slate-100 outline-none focus:border-cyan-300/60"
                        >
                          <option value="">Select employee permission owner</option>
                          {employees.map((employee) => (
                            <option key={employee.id} value={employee.id}>
                              {employee.full_name} {employee.job_title ? `- ${employee.job_title}` : ""}
                            </option>
                          ))}
                        </select>
                        <select
                          value={permissionDrafts[server.id]?.role ?? "Developer"}
                          onChange={(event) =>
                            setPermissionDrafts((current) => ({
                              ...current,
                              [server.id]: {
                                employeeId: current[server.id]?.employeeId ?? "",
                                role: event.target.value as PermissionRole,
                              },
                            }))
                          }
                          className="rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-slate-100 outline-none focus:border-cyan-300/60"
                        >
                          {roleOptions.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => addPermissionToServer(server.id)}
                          className="inline-flex items-center justify-center gap-2 rounded-2xl border border-violet-300/30 bg-violet-500/15 px-4 py-3 text-sm font-bold text-violet-100 transition hover:bg-violet-500/25"
                        >
                          <UserPlus className="h-4 w-4" />
                          Add
                        </button>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {server.permissions.map((permission) => (
                          <button
                            key={permission.id}
                            type="button"
                            onClick={() => removePermission(server.id, permission.id)}
                            className="inline-flex items-center gap-2 rounded-full border border-violet-300/25 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-100 transition hover:border-rose-300/40 hover:bg-rose-500/10 hover:text-rose-100"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {permission.employeeName} · {permission.role}
                            <X className="h-3 w-3" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setNodeForm((current) => ({
                    ...current,
                    servers: [...current.servers, emptyServer()],
                  }))
                }
                className="mt-4 w-full rounded-2xl border border-dashed border-cyan-300/30 bg-cyan-500/10 px-5 py-3 font-bold text-cyan-100 transition hover:bg-cyan-500/20"
              >
                <span className="inline-flex items-center gap-2">
                  <Plus className="h-4 w-4" />
                  Add another server inside this node
                </span>
              </button>

              <div className="mt-5 grid gap-3 rounded-3xl border border-emerald-300/20 bg-emerald-500/10 p-4 md:grid-cols-2">
                <div>
                  <p className="text-xs text-emerald-100/70">Node Draft Total USD</p>
                  <p className="mt-1 text-2xl font-black text-white">
                    {formatCurrency(
                      nodeForm.servers.reduce((total, server) => total + Number(server.monthlyUsd || 0), 0),
                      "USD",
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-cyan-100/70">Node Draft Total EGP</p>
                  <p className="mt-1 text-2xl font-black text-cyan-100">
                    {formatCurrency(
                      nodeForm.servers.reduce((total, server) => total + Number(server.monthlyUsd || 0), 0) *
                        usdEgpRate,
                      "EGP",
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={saveNode}
                className="mt-5 w-full rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 font-bold text-emerald-100 transition hover:bg-emerald-500/25"
              >
                <span className="inline-flex items-center gap-2">
                  <Save className="h-4 w-4" />
                  Save Node & Servers
                </span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {previewInvoice && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ y: 18, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0 }}
              className="flex h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-cyan-300/20 bg-slate-950/95 shadow-[0_0_70px_rgba(34,211,238,0.2)]"
            >
              <div className="flex items-center justify-between border-b border-white/10 p-4">
                <div>
                  <h3 className="font-black text-white">{previewInvoice.name}</h3>
                  <p className="text-xs text-slate-500">
                    {new Date(previewInvoice.uploadedAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewInvoice(null)}
                  className="rounded-xl border border-white/10 bg-slate-900/60 p-2 text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {previewInvoice.type.includes("pdf") ? (
                <iframe src={previewInvoice.dataUrl} className="h-full w-full" title={previewInvoice.name} />
              ) : (
                <img
                  src={previewInvoice.dataUrl}
                  alt={previewInvoice.name}
                  className="h-full w-full object-contain p-4"
                />
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
