import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { db } from "@/lib/firebase";
import { collection, doc, query, where, getDocs, setDoc, updateDoc, deleteDoc, writeBatch } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { fmt, fmtQty } from "@/lib/format";
import { Plus, Trash2, BookOpen, ArrowLeft, Wallet, Printer, ShoppingCart, Loader2, Search, Pencil, CheckCircle2, Receipt, Landmark, Coins, AlertCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { printHTML, escapeHtml } from "@/lib/print";
import { getShopInfo } from "@/lib/shop";
import { printSaleInvoice, printPurchaseVoucher } from "@/lib/invoicePrinter";
import { formatNepaliDate } from "@/lib/fiscalYear";
import { getAccounts, Account, getNextVoucherNo } from "@/lib/accounting";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";


type OrderItem = {
  product_id?: string;
  product_name: string;
  qty: number;
  unit: string;
  price?: number;
  total?: number;
  hs_code?: string;
};

type Party = { id: string; name: string; phone: string | null; balance: number; pan?: string; address?: string; txCount?: number };
type Entry = {
  id: string;
  entry_type?: string;
  title: string;
  amount: number;
  paid_amount?: number;
  due_amount?: number;
  payment_mode?: string;
  paid_via?: string | null;
  note?: string | null;
  created_at: string;
  products?: string;
  order_items?: OrderItem[];
  is_order?: boolean;
  invoice_type?: string;
  buyer_pan?: string | null;
  buyer_address?: string | null;
  non_taxable_amount?: number;
  taxable_amount?: number;
  vat_amount?: number;
  subtotal?: number;
  discount?: number;
  discount_percent?: number | null;
  is_vat_bill?: boolean;
  supplier_bill_no?: string;
  bill_no?: string;
  voucher_no?: string;
  reference_id?: string;
  is_settlement?: boolean;
  reconcile_info?: string;
  reconcile_type?: "direct" | "auto" | "mixed";
  has_returnable_stock?: boolean;
};

type UnpaidBill = {
  id: string;
  bill_no: string;
  supplier_bill_no?: string;
  created_at: string;
  total: number;
  paid_amount: number;
  due_amount: number;
  type: "sale" | "purchase";
};

function PartyAvatarRing({
  name,
  balance = 0,
  className,
  size = "md",
}: {
  name: string;
  balance?: number;
  className?: string;
  size?: "sm" | "md";
}) {
  const getInitials = (val: string) => {
    if (!val || typeof val !== "string") return "?";
    const cleaned = val.trim().replace(/[^\p{L}\p{N}\s]/gu, "");
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return val.slice(0, 2).toUpperCase() || "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const bal = Number(balance || 0);
  const isDebt = bal > 0;
  const isAdv = bal < 0;

  // Status Ring colors (Idea 1: Financial Status Ring)
  // Debt (उधारो बाँकी) -> warm orange ring with soft glow
  // Advance (अग्रिम जम्मा) -> emerald ring
  // Settled (चुक्ता) -> primary cyan/blue ring
  const ringClass = isDebt
    ? "ring-2 ring-orange-500/80 ring-offset-2 ring-offset-background shadow-md shadow-orange-500/10"
    : isAdv
      ? "ring-2 ring-emerald-500/80 ring-offset-2 ring-offset-background shadow-md shadow-emerald-500/10"
      : "ring-2 ring-primary/60 ring-offset-2 ring-offset-background shadow-md shadow-primary/10";

  const bgGradient = isDebt
    ? "bg-gradient-to-br from-orange-500/20 via-amber-500/10 to-orange-600/30 text-orange-600 dark:text-orange-400 border border-orange-500/30"
    : isAdv
      ? "bg-gradient-to-br from-emerald-500/20 via-teal-500/10 to-emerald-600/30 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
      : "bg-gradient-to-br from-primary/20 via-sky-500/10 to-primary/30 text-primary border border-primary/30";

  const dotColor = isDebt ? "bg-orange-500" : isAdv ? "bg-emerald-500" : "bg-primary";
  const statusTitle = isDebt
    ? "Outstanding Due (तिर्न/उठाउन बाँकी)"
    : isAdv
      ? "Advance Balance (अग्रिम जम्मा)"
      : "Account Settled (हिसाब चुक्ता)";

  const isSmall = size === "sm";

  return (
    <div
      className={cn("relative group shrink-0 cursor-default select-none", className)}
      title={`${name} • ${statusTitle}`}
    >
      <div
        className={cn(
          "rounded-full flex items-center justify-center font-display font-bold tracking-wider transition-all duration-200 group-hover:scale-105",
          isSmall ? "w-10 h-10 text-xs" : "w-12 h-12 sm:w-14 sm:h-14 text-sm sm:text-base",
          ringClass,
          bgGradient
        )}
      >
        {getInitials(name)}
      </div>
      <span
        className={cn(
          "absolute rounded-full ring-2 ring-background transition-colors duration-200",
          isSmall ? "-bottom-0.5 -right-0.5 w-2.5 h-2.5" : "-bottom-0.5 -right-0.5 w-3.5 h-3.5",
          dotColor
        )}
        title={statusTitle}
      />
    </div>
  );
}

export const PartiesPage = ({ type }: { type: "customer" | "supplier" }) => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const table = type === "customer" ? "customers" : "suppliers";
  const labelPlural = type === "customer" ? "Customers" : "Suppliers";
  const dueLabel = type === "customer" ? "Receivable (Udhaar)" : "Payable";

  const [items, setItems] = useState<Party[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [pan, setPan] = useState(""); const [address, setAddress] = useState("");
  const [openingBalance, setOpeningBalance] = useState("");
  const [balanceType, setBalanceType] = useState<"payable" | "receivable">(type === "customer" ? "receivable" : "payable");
  const [selected, setSelected] = useState<Party | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [unpaidBills, setUnpaidBills] = useState<UnpaidBill[]>([]);
  const [settlementMode, setSettlementMode] = useState<"specific" | "fifo" | "on_account">("specific");
  const [selectedBillId, setSelectedBillId] = useState<string>("");
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState(""); const [payNote, setPayNote] = useState("");
  const [payPaymentMode, setPayPaymentMode] = useState<string>("cash");
  const [bankAccounts, setBankAccounts] = useState<Account[]>([]);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>("");
  const [liquidBalances, setLiquidBalances] = useState<{
    cash: number;
    esewa: number;
    khalti: number;
    bank: number;
    total: number;
  }>({ cash: 0, esewa: 0, khalti: 0, bank: 0, total: 0 });
  const [bankBalances, setBankBalances] = useState<Record<string, number>>({});
  const [busyAdd, setBusyAdd] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPan, setEditPan] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [busyEdit, setBusyEdit] = useState(false);
  const [busyPayment, setBusyPayment] = useState(false);
  const [analysisItems, setAnalysisItems] = useState<any[]>([]);
  const [busyAnalysis, setBusyAnalysis] = useState(false);
  const [activeTab, setActiveTab] = useState("ledger");
  const [ledgerFilter, setLedgerFilter] = useState<"all" | "pending" | "settled">("all");
  const [search, setSearch] = useState("");
  const [shopInfo, setShopInfo] = useState<any>(null);

  const pendingCount = useMemo(() => entries.filter(e => e.is_order && Number(e.due_amount || 0) > 0).length, [entries]);
  const settledCount = useMemo(() => entries.filter(e => e.is_order && Number(e.due_amount || 0) === 0).length, [entries]);

  const displayedEntries = useMemo(() => {
    if (ledgerFilter === "pending") {
      return entries.filter(e => e.is_order ? Number(e.due_amount || 0) > 0 : false);
    }
    if (ledgerFilter === "settled") {
      return entries.filter(e => e.is_order ? Number(e.due_amount || 0) === 0 : false);
    }
    return entries;
  }, [entries, ledgerFilter]);

  const selectedModeBalance = useMemo(() => {
    if (payPaymentMode === "cash") return liquidBalances.cash;
    if (payPaymentMode === "esewa") return liquidBalances.esewa;
    if (payPaymentMode === "khalti") return liquidBalances.khalti;
    if (payPaymentMode === "bank") {
      if (selectedBankAccountId && bankBalances[selectedBankAccountId] !== undefined) {
        return bankBalances[selectedBankAccountId];
      }
      return liquidBalances.bank;
    }
    return liquidBalances.cash;
  }, [payPaymentMode, selectedBankAccountId, liquidBalances, bankBalances]);

  const loadLiquidBalances = async () => {
    if (!user) return;
    try {
      const [cSnap, sSnap, purSnap, accs] = await Promise.all([
        getDocs(query(collection(db, "cash_transactions"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "sales"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "purchases"), where("user_id", "==", user.uid))),
        getAccounts(user.uid),
      ]);

      const banks = accs.filter(a => a.group === "bank_accounts");
      setBankAccounts(banks);
      if (banks.length > 0) {
        setSelectedBankAccountId(prev => prev || banks[0].id);
      }

      const salesMap = new Map(sSnap.docs.map(d => [d.id, d.data().payment_mode || "cash"]));
      const purchasesMap = new Map(purSnap.docs.map(d => [d.id, d.data().payment_mode || "cash"]));

      const getMode = (r: any): "cash" | "esewa" | "khalti" | "bank" => {
        const rawMode = r.payment_mode ||
          ((r.category === "sale" || r.category === "sales") && r.reference_id && salesMap.get(r.reference_id)) ||
          ((r.category === "purchase" || r.category === "purchases") && r.reference_id && purchasesMap.get(r.reference_id)) ||
          "cash";
        const m = String(rawMode).toLowerCase();
        if (m === "esewa") return "esewa";
        if (m === "khalti") return "khalti";
        if (m === "bank") return "bank";
        return "cash";
      };

      const bals = { cash: 0, esewa: 0, khalti: 0, bank: 0 };
      const perBank: Record<string, number> = {};

      banks.forEach(b => {
        const op = Number(b.opening_balance) || 0;
        if (op !== 0) {
          perBank[b.id] = (perBank[b.id] || 0) + op;
        }
      });

      cSnap.docs.forEach(docSnap => {
        const r = docSnap.data();
        const mode = getMode(r);
        const amt = Number(r.amount) || 0;
        const delta = r.direction === "in" ? amt : -amt;
        bals[mode] += delta;

        if (r.bank_account_id) {
          perBank[r.bank_account_id] = (perBank[r.bank_account_id] || 0) + delta;
        }
      });

      const rounded = {
        cash: Math.round(bals.cash * 100) / 100,
        esewa: Math.round(bals.esewa * 100) / 100,
        khalti: Math.round(bals.khalti * 100) / 100,
        bank: Math.round(bals.bank * 100) / 100,
        total: Math.round((bals.cash + bals.esewa + bals.khalti + bals.bank) * 100) / 100,
      };

      setLiquidBalances(rounded);
      setBankBalances(perBank);
    } catch (err) {
      console.error("Error loading liquid balances:", err);
    }
  };

  const load = async () => {
    if (!user) return;
    try {
      getShopInfo().then(setShopInfo);
      loadLiquidBalances();
      getAccounts(user.uid).then(accs => {
        const banks = accs.filter(a => a.group === "bank_accounts");
        setBankAccounts(banks);
        if (banks.length > 0) {
          setSelectedBankAccountId(prev => prev || banks[0].id);
        }
      }).catch(err => console.error("Error loading bank accounts:", err));

      const pQ = query(collection(db, type === "customer" ? "customers" : "suppliers"), where("user_id", "==", user.uid));
      const pSnap = await getDocs(pQ);
      const p = pSnap.docs.map(d => ({ id: d.id, ...d.data() }));

      const lQ = query(collection(db, "ledger_entries"), where("user_id", "==", user.uid), where("party_type", "==", type));
      const lSnap = await getDocs(lQ);
      const l = lSnap.docs.map(d => d.data());

      const parties = p.map((party: any) => {
        const partyEntries = l.filter((e: any) => e.party_id === party.id);
        const balance = partyEntries.reduce((acc: number, e: any) => {
          const isDebt = ["sale", "purchase", "debit", "credit"].includes(e.entry_type);
          const isPayment = ["payment_in", "payment_out", "payment", "credit_note", "debit_note"].includes(e.entry_type);
          if (isDebt) return acc + Number(e.amount);
          if (isPayment) return acc - Number(e.amount);
          return acc;
        }, 0);
        const orderCount = partyEntries.filter((e: any) => type === "customer" ? e.entry_type === "sale" : e.entry_type === "purchase").length;
        const txCount = orderCount > 0 ? orderCount : partyEntries.length;
        return { ...party, balance: Math.round(balance * 100) / 100, txCount };
      });

      setItems(parties.sort((a, b) => a.name.localeCompare(b.name)));
      setSelected(prev => {
        if (!prev) return prev;
        const updated = parties.find(x => x.id === prev.id);
        return updated || prev;
      });
    } catch (e: any) {
      console.error(e);
    }
  };
  useEffect(() => { if (user) load(); }, [user]);
  useEffect(() => { if (payOpen) loadLiquidBalances(); }, [payOpen]);
  useEffect(() => { if (open) { setBalanceType(type === "customer" ? "receivable" : "payable"); } }, [open, type]);

  const filtered = items.filter((p) => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    const nameMatch = p.name.toLowerCase().includes(q);
    const phoneMatch = p.phone ? p.phone.toLowerCase().includes(q) : false;
    return nameMatch || phoneMatch;
  });

  const openLedger = async (p: Party) => {
    setSelected(p);
    setActiveTab("ledger");
    setLedgerFilter("all");
    try {
      if (type === "customer") {
        const sQ = query(collection(db, "sales"), where("customer_id", "==", p.id));
        const lQ = query(collection(db, "ledger_entries"), where("party_type", "==", type), where("party_id", "==", p.id));

        const [sSnap, lSnap] = await Promise.all([getDocs(sQ), getDocs(lQ)]);
        const salesData = sSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        const ledgerData = lSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        const prodsMap: Record<string, OrderItem[]> = {};
        const saleIds = salesData.map(s => s.id);
        const chunks = [];
        for (let i = 0; i < saleIds.length; i += 10) chunks.push(saleIds.slice(i, i + 10));
        for (const chunk of chunks) {
          if (chunk.length > 0) {
            const chunkQ = query(collection(db, "sale_items"), where("sale_id", "in", chunk));
            const chunkSnap = await getDocs(chunkQ);

            const missingHsProductIds = new Set<string>();
            chunkSnap.docs.forEach(d => {
              const data = d.data();
              if (!data.hs_code && data.product_id) {
                missingHsProductIds.add(data.product_id);
              }
            });

            const productHsMap: Record<string, string> = {};
            if (missingHsProductIds.size > 0) {
              const prodIdChunks = [];
              const idsArr = Array.from(missingHsProductIds);
              for (let j = 0; j < idsArr.length; j += 10) prodIdChunks.push(idsArr.slice(j, j + 10));
              for (const pChunk of prodIdChunks) {
                try {
                  const pQuery = query(collection(db, "products"), where("__name__", "in", pChunk));
                  const pSnap = await getDocs(pQuery);
                  pSnap.docs.forEach(pd => {
                    if (pd.data().hs_code) productHsMap[pd.id] = pd.data().hs_code;
                  });
                } catch (_) { }
              }
            }

            chunkSnap.docs.forEach(d => {
              const data = d.data();
              if (!prodsMap[data.sale_id]) prodsMap[data.sale_id] = [];
              const price = Number(data.sell_price ?? data.price ?? 0);
              const qty = Number(data.qty ?? data.quantity ?? 1);
              const resolvedHs = (data.hs_code || (data.product_id ? productHsMap[data.product_id] : "") || "").trim() || undefined;
              prodsMap[data.sale_id].push({
                product_name: data.product_name || "Item",
                qty,
                unit: data.unit || "pcs",
                price,
                total: price * qty,
                hs_code: resolvedHs
              });
            });
          }
        }

        const items: Entry[] = [];
        const saleIdsSet = new Set<string>();

        // Sort sales chronologically (oldest first) for accurate FIFO settlement
        const sortedSales = [...salesData].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        sortedSales.forEach((s: any) => saleIdsSet.add(s.id));

        // Available payments for customer (chronologically)
        const paymentEntries = ledgerData
          .filter((l: any) => ["payment_in", "payment", "credit_note"].includes(l.entry_type))
          .sort((a: any, b: any) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());
        const paymentConsumed = new Map<string, number>();

        const salePaymentsMap = new Map<string, number>();
        const directPaymentIds = new Set<string>();
        const saleAuditSources = new Map<string, string[]>();
        const saleDirectMatchCounts = new Map<string, number>();
        const saleAutoMatchCounts = new Map<string, number>();

        // Phase 1: Exact reference_id === s.id matches
        sortedSales.forEach((s: any) => {
          const sTotal = Number(s.total || 0);
          let currentPaid = salePaymentsMap.get(s.id) || 0;
          let dueAmt = Math.max(0, sTotal - currentPaid);
          if (dueAmt <= 0) return;

          const exactPayments = paymentEntries.filter((l: any) => l.reference_id === s.id);
          exactPayments.forEach((l: any) => {
            if (dueAmt <= 0) return;
            const payAmt = Number(l.amount || 0);
            const used = paymentConsumed.get(l.id) || 0;
            const rem = Math.max(0, payAmt - used);
            if (rem > 0) {
              const alloc = Math.min(dueAmt, rem);
              paymentConsumed.set(l.id, used + alloc);
              currentPaid += alloc;
              dueAmt -= alloc;
              directPaymentIds.add(l.id);
              saleDirectMatchCounts.set(s.id, (saleDirectMatchCounts.get(s.id) || 0) + 1);
              const payDateStr = l.created_at ? format(new Date(l.created_at), "dd MMM yyyy") : "";
              const srcList = saleAuditSources.get(s.id) || [];
              srcList.push(`मिति ${payDateStr} को ${fmt(alloc)} को भुक्तानीबाट`);
              saleAuditSources.set(s.id, srcList);
            }
          });
          salePaymentsMap.set(s.id, currentPaid);
        });

        // Phase 2: Direct specific matches by bill_no / note
        sortedSales.forEach((s: any) => {
          const sTotal = Number(s.total || 0);
          let currentPaid = salePaymentsMap.get(s.id) || 0;
          let dueAmt = Math.max(0, sTotal - currentPaid);
          if (dueAmt <= 0 || !s.bill_no) return;

          const billPayments = paymentEntries.filter((l: any) => {
            if (l.reference_id === s.bill_no || l.bill_no === s.bill_no) return true;
            if (l.note && l.note.includes(s.bill_no)) return true;
            return false;
          });

          billPayments.forEach((l: any) => {
            if (dueAmt <= 0) return;
            const payAmt = Number(l.amount || 0);
            const used = paymentConsumed.get(l.id) || 0;
            const rem = Math.max(0, payAmt - used);
            if (rem > 0) {
              const alloc = Math.min(dueAmt, rem);
              paymentConsumed.set(l.id, used + alloc);
              currentPaid += alloc;
              dueAmt -= alloc;
              directPaymentIds.add(l.id);
              saleDirectMatchCounts.set(s.id, (saleDirectMatchCounts.get(s.id) || 0) + 1);
              const payDateStr = l.created_at ? format(new Date(l.created_at), "dd MMM yyyy") : "";
              const srcList = saleAuditSources.get(s.id) || [];
              srcList.push(`मिति ${payDateStr} को ${fmt(alloc)} को भुक्तानीबाट`);
              saleAuditSources.set(s.id, srcList);
            }
          });
          salePaymentsMap.set(s.id, currentPaid);
        });

        // Phase 3: FIFO Auto-Reconciliation of remaining unallocated / on-account payments
        const unallocatedPayments = paymentEntries
          .filter((l: any) => !directPaymentIds.has(l.id) || (Number(l.amount || 0) > (paymentConsumed.get(l.id) || 0)))
          .sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());

        sortedSales.forEach((s: any) => {
          const sTotal = Number(s.total || 0);
          let currentPaid = salePaymentsMap.get(s.id) || 0;
          let dueAmt = Math.max(0, sTotal - currentPaid);

          if (dueAmt > 0) {
            for (const pay of unallocatedPayments) {
              const payAmt = Number(pay.amount || 0);
              const used = paymentConsumed.get(pay.id) || 0;
              const rem = Math.max(0, payAmt - used);

              if (rem > 0 && dueAmt > 0) {
                const alloc = Math.min(dueAmt, rem);
                paymentConsumed.set(pay.id, used + alloc);
                currentPaid += alloc;
                dueAmt -= alloc;
                saleAutoMatchCounts.set(s.id, (saleAutoMatchCounts.get(s.id) || 0) + 1);
                const payDateStr = pay.created_at ? format(new Date(pay.created_at), "dd MMM yyyy") : "";
                const srcList = saleAuditSources.get(s.id) || [];
                srcList.push(`मिति ${payDateStr} मा प्राप्त ${fmt(payAmt)} को अन-अकाउन्ट रकमबाट ${fmt(alloc)}`);
                saleAuditSources.set(s.id, srcList);
              }
              if (dueAmt <= 0) break;
            }
            salePaymentsMap.set(s.id, currentPaid);
          }
        });

        // Sales items push with audit notes
        sortedSales.forEach((s: any) => {
          const sTotal = Number(s.total || 0);
          const paid = salePaymentsMap.get(s.id) || 0;
          const due = Math.max(0, sTotal - paid);
          const sources = saleAuditSources.get(s.id) || [];
          let reconcileNote: string | undefined;
          if (sources.length > 0) {
            const statusTag = due <= 0
              ? (lang === "NEP" ? "(बिल चुक्ता ✓)" : "(Bill Settled ✓)")
              : (lang === "NEP" ? `(बाँकी: ${fmt(due)})` : `(Due: ${fmt(due)})`);
            reconcileNote = `${sources.join(", ")} यो बिल मिलान भयो ${statusTag}।`;
          }

          const dirCount = saleDirectMatchCounts.get(s.id) || 0;
          const autoCount = saleAutoMatchCounts.get(s.id) || 0;
          let rType: "direct" | "auto" | "mixed" | undefined;
          if (dirCount > 0 && autoCount === 0) rType = "direct";
          else if (autoCount > 0 && dirCount === 0) rType = "auto";
          else if (dirCount > 0 && autoCount > 0) rType = "mixed";

          const orderItems = prodsMap[s.id] || [];

          items.push({
            id: s.id,
            is_order: true,
            title: `Sale`,
            bill_no: s.bill_no || s.id.slice(-6).toUpperCase(),
            payment_mode: s.payment_mode || "cash",
            paid_via: s.paid_via || null,
            amount: sTotal,
            paid_amount: paid,
            due_amount: due,
            reconcile_info: reconcileNote,
            reconcile_type: rType,
            created_at: s.created_at,
            note: s.note,
            invoice_type: s.invoice_type,
            buyer_pan: s.buyer_pan,
            buyer_address: s.buyer_address,
            non_taxable_amount: s.non_taxable_amount,
            taxable_amount: s.taxable_amount,
            vat_amount: s.vat_amount,
            subtotal: Number(s.subtotal || 0),
            discount: Number(s.discount || 0),
            discount_percent: s.discount_percent ?? null,
            order_items: orderItems,
            products: orderItems.map(it => `${it.product_name} ×${it.qty}`).join(", ")
          });
        });

        // 3. Ledger entries display
        ledgerData.forEach((l: any) => {
          if (l.reference_id && saleIdsSet.has(l.reference_id) && !l.is_settlement) return;
          if (l.entry_type === "sale") return;

          const usedAmt = paymentConsumed.get(l.id) || 0;
          let reconcileText: string | undefined;

          if (usedAmt > 0 && !directPaymentIds.has(l.id)) {
            reconcileText = lang === "NEP"
              ? `स्वतः मिलान: ${fmt(usedAmt)} पुराना बिलहरूमा घटाइयो`
              : `Auto-Allocated: ${fmt(usedAmt)} applied to pending bills`;
          }

          items.push({
            id: l.id,
            entry_type: l.entry_type,
            is_order: false,
            title: l.entry_type === "payment_in"
              ? "Payment Received"
              : l.entry_type === "credit_note"
              ? (lang === "NEP" ? "बिक्री फिर्ता (Credit Note)" : "Credit Note (Sales Return)")
              : l.entry_type.replace("_", " "),
            amount: Number(l.amount),
            created_at: l.created_at,
            payment_mode: l.payment_mode,
            bill_no: l.bill_no,
            reference_id: l.reference_id,
            is_settlement: l.is_settlement,
            note: l.note,
            reconcile_info: reconcileText
          });
        });

        items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setEntries(items);

        const unpaid = items
          .filter((it) => it.is_order && Number(it.due_amount || 0) > 0)
          .map((it) => ({
            id: it.id,
            bill_no: it.bill_no || it.id.slice(-6).toUpperCase(),
            created_at: it.created_at,
            total: it.amount,
            paid_amount: it.paid_amount || 0,
            due_amount: it.due_amount || it.amount,
            type: "sale" as const
          }))
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        setUnpaidBills(unpaid);

      } else {
        const pQ = query(collection(db, "purchases"), where("supplier_id", "==", p.id));
        const lQ = query(collection(db, "ledger_entries"), where("party_type", "==", type), where("party_id", "==", p.id));

        const [pSnap, lSnap] = await Promise.all([getDocs(pQ), getDocs(lQ)]);
        const purData = pSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        const ledgerData = lSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        const prodsMap: Record<string, OrderItem[]> = {};
        const productHsMap: Record<string, string> = {};
        const productStockMap: Record<string, number> = {};
        const purIds = purData.map(p => p.id);
        const purChunks = [];
        for (let i = 0; i < purIds.length; i += 10) purChunks.push(purIds.slice(i, i + 10));
        for (const chunk of purChunks) {
          if (chunk.length > 0) {
            const chunkQ = query(collection(db, "purchase_items"), where("purchase_id", "in", chunk));
            const chunkSnap = await getDocs(chunkQ);

            // Gather product_ids to check current store stock and hs_code fallback
            const missingHsProductIds = new Set<string>();
            const allProductIds = new Set<string>();
            chunkSnap.docs.forEach(d => {
              const data = d.data();
              if (data.product_id) {
                allProductIds.add(data.product_id);
                if (!data.hs_code) missingHsProductIds.add(data.product_id);
              }
            });

            if (allProductIds.size > 0) {
              const prodIdChunks = [];
              const idsArr = Array.from(allProductIds);
              for (let j = 0; j < idsArr.length; j += 10) prodIdChunks.push(idsArr.slice(j, j + 10));
              for (const pChunk of prodIdChunks) {
                try {
                  const pQuery = query(collection(db, "products"), where("__name__", "in", pChunk));
                  const pSnap = await getDocs(pQuery);
                  pSnap.docs.forEach(pd => {
                    const pData = pd.data();
                    if (pData.hs_code) productHsMap[pd.id] = pData.hs_code;
                    productStockMap[pd.id] = Number(pData.stock_qty || 0);
                  });
                } catch (_) { }
              }
            }

            chunkSnap.docs.forEach(d => {
              const data = d.data();
              if (!prodsMap[data.purchase_id]) prodsMap[data.purchase_id] = [];
              const price = Number(data.cost_price ?? data.price ?? 0);
              const qty = Number(data.qty ?? data.quantity ?? 1);
              const resolvedHs = (data.hs_code || (data.product_id ? productHsMap[data.product_id] : "") || "").trim() || undefined;
              prodsMap[data.purchase_id].push({
                product_id: data.product_id,
                product_name: data.product_name || "Item",
                qty,
                unit: data.unit || "pcs",
                price,
                total: price * qty,
                hs_code: resolvedHs
              });
            });
          }
        }

        const items: Entry[] = [];
        const purIdsSet = new Set<string>();
        const purVoucherNosSet = new Set<string>();

        // Sort purchases chronologically (oldest first) for accurate FIFO settlement
        const sortedPurchases = [...purData].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        sortedPurchases.forEach((pu: any) => {
          purIdsSet.add(pu.id);
          if (pu.voucher_no) purVoucherNosSet.add(pu.voucher_no);
          if (pu.supplier_bill_no) purVoucherNosSet.add(pu.supplier_bill_no);
        });

        // Available payments for supplier (chronologically)
        const paymentEntries = ledgerData
          .filter((l: any) => ["payment_out", "payment", "debit_note"].includes(l.entry_type))
          .sort((a: any, b: any) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());
        const paymentConsumed = new Map<string, number>();

        const purPaymentsMap = new Map<string, number>();
        const directPaymentIds = new Set<string>();
        const purAuditSources = new Map<string, string[]>();
        const purDirectMatchCounts = new Map<string, number>();
        const purAutoMatchCounts = new Map<string, number>();

        // Phase 1: Exact matches by id (l.reference_id === pu.id)
        sortedPurchases.forEach((pu: any) => {
          const puTotal = Number(pu.total || 0);
          let currentPaid = purPaymentsMap.get(pu.id) || 0;
          let dueAmt = Math.max(0, puTotal - currentPaid);
          if (dueAmt <= 0) return;

          const exactPayments = paymentEntries.filter((l: any) => l.reference_id === pu.id);
          exactPayments.forEach((l: any) => {
            if (dueAmt <= 0) return;
            const payAmt = Number(l.amount || 0);
            const used = paymentConsumed.get(l.id) || 0;
            const rem = Math.max(0, payAmt - used);
            if (rem > 0) {
              const alloc = Math.min(dueAmt, rem);
              paymentConsumed.set(l.id, used + alloc);
              currentPaid += alloc;
              dueAmt -= alloc;
              directPaymentIds.add(l.id);
              purDirectMatchCounts.set(pu.id, (purDirectMatchCounts.get(pu.id) || 0) + 1);
              const payDateStr = l.created_at ? format(new Date(l.created_at), "dd MMM yyyy") : "";
              const srcList = purAuditSources.get(pu.id) || [];
              srcList.push(`मिति ${payDateStr} को ${fmt(alloc)} को भुक्तानीबाट`);
              purAuditSources.set(pu.id, srcList);
            }
          });
          purPaymentsMap.set(pu.id, currentPaid);
        });

        // Phase 2: Specific voucher_no / supplier_bill_no / note matches
        sortedPurchases.forEach((pu: any) => {
          const puTotal = Number(pu.total || 0);
          let currentPaid = purPaymentsMap.get(pu.id) || 0;
          let dueAmt = Math.max(0, puTotal - currentPaid);
          if (dueAmt <= 0) return;

          const billPayments = paymentEntries.filter((l: any) => {
            if (pu.voucher_no && (l.reference_id === pu.voucher_no || l.voucher_no === pu.voucher_no || (l.note && l.note.includes(pu.voucher_no)))) return true;
            if (pu.supplier_bill_no && (l.reference_id === pu.supplier_bill_no || (l.note && l.note.includes(pu.supplier_bill_no)))) return true;
            return false;
          });

          billPayments.forEach((l: any) => {
            if (dueAmt <= 0) return;
            const payAmt = Number(l.amount || 0);
            const used = paymentConsumed.get(l.id) || 0;
            const rem = Math.max(0, payAmt - used);
            if (rem > 0) {
              const alloc = Math.min(dueAmt, rem);
              paymentConsumed.set(l.id, used + alloc);
              currentPaid += alloc;
              dueAmt -= alloc;
              directPaymentIds.add(l.id);
              purDirectMatchCounts.set(pu.id, (purDirectMatchCounts.get(pu.id) || 0) + 1);
              const payDateStr = l.created_at ? format(new Date(l.created_at), "dd MMM yyyy") : "";
              const srcList = purAuditSources.get(pu.id) || [];
              srcList.push(`मिति ${payDateStr} को ${fmt(alloc)} को भुक्तानीबाट`);
              purAuditSources.set(pu.id, srcList);
            }
          });
          purPaymentsMap.set(pu.id, currentPaid);
        });

        // Phase 3: FIFO Auto-Reconciliation of unallocated / remaining payments
        const unallocatedPayments = paymentEntries
          .filter((l: any) => !directPaymentIds.has(l.id) || (Number(l.amount || 0) > (paymentConsumed.get(l.id) || 0)))
          .sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());

        sortedPurchases.forEach((pu: any) => {
          const puTotal = Number(pu.total || 0);
          let currentPaid = purPaymentsMap.get(pu.id) || 0;
          let dueAmt = Math.max(0, puTotal - currentPaid);

          if (dueAmt > 0) {
            for (const pay of unallocatedPayments) {
              const payAmt = Number(pay.amount || 0);
              const used = paymentConsumed.get(pay.id) || 0;
              const rem = Math.max(0, payAmt - used);

              if (rem > 0 && dueAmt > 0) {
                const alloc = Math.min(dueAmt, rem);
                paymentConsumed.set(pay.id, used + alloc);
                currentPaid += alloc;
                dueAmt -= alloc;
                purAutoMatchCounts.set(pu.id, (purAutoMatchCounts.get(pu.id) || 0) + 1);
                const payDateStr = pay.created_at ? format(new Date(pay.created_at), "dd MMM yyyy") : "";
                const srcList = purAuditSources.get(pu.id) || [];
                srcList.push(`मिति ${payDateStr} मा भुक्तानी ${fmt(payAmt)} को अन-अकाउन्ट रकमबाट ${fmt(alloc)}`);
                purAuditSources.set(pu.id, srcList);
              }
              if (dueAmt <= 0) break;
            }
            purPaymentsMap.set(pu.id, currentPaid);
          }
        });

        // Purchases items push with audit notes
        sortedPurchases.forEach((pu: any) => {
          const puTotal = Number(pu.total || 0);
          const paid = purPaymentsMap.get(pu.id) || 0;
          const due = Math.max(0, puTotal - paid);
          const sources = purAuditSources.get(pu.id) || [];
          let reconcileNote: string | undefined;
          if (sources.length > 0) {
            const statusTag = due <= 0
              ? (lang === "NEP" ? "(बिल चुक्ता ✓)" : "(Bill Settled ✓)")
              : (lang === "NEP" ? `(बाँकी: ${fmt(due)})` : `(Due: ${fmt(due)})`);
            reconcileNote = `${sources.join(", ")} यो बिल मिलान भयो ${statusTag}।`;
          }

          const dirCount = purDirectMatchCounts.get(pu.id) || 0;
          const autoCount = purAutoMatchCounts.get(pu.id) || 0;
          let rType: "direct" | "auto" | "mixed" | undefined;
          if (dirCount > 0 && autoCount === 0) rType = "direct";
          else if (autoCount > 0 && dirCount === 0) rType = "auto";
          else if (dirCount > 0 && autoCount > 0) rType = "mixed";

          const orderItems = prodsMap[pu.id] || [];
          const hasReturnableStock = orderItems.length > 0
            ? orderItems.some(it => (it.product_id && (productStockMap[it.product_id] || 0) > 0))
            : true;

          items.push({
            id: pu.id,
            is_order: true,
            title: `Purchase`,
            voucher_no: pu.voucher_no || pu.id.slice(-6).toUpperCase(),
            supplier_bill_no: pu.supplier_bill_no,
            payment_mode: pu.payment_mode || "cash",
            paid_via: pu.paid_via || null,
            amount: puTotal,
            paid_amount: paid,
            due_amount: due,
            reconcile_info: reconcileNote,
            reconcile_type: rType,
            created_at: pu.created_at,
            note: pu.note,
            is_vat_bill: pu.is_vat_bill,
            subtotal: Number(pu.subtotal || 0),
            discount: Number(pu.discount || 0),
            discount_percent: pu.discount_percent ?? null,
            taxable_amount: pu.taxable_amount,
            vat_amount: pu.vat_amount,
            order_items: orderItems,
            has_returnable_stock: hasReturnableStock,
            products: orderItems.map(it => `${it.product_name} ×${it.qty}`).join(", ")
          });
        });

        // 3. Ledger entries display
        ledgerData.forEach((l: any) => {
          if (l.reference_id && (purIdsSet.has(l.reference_id) || purVoucherNosSet.has(l.reference_id)) && !l.is_settlement) return;
          if (l.entry_type === "purchase") return;

          const usedAmt = paymentConsumed.get(l.id) || 0;
          let reconcileText: string | undefined;

          if (usedAmt > 0 && !directPaymentIds.has(l.id)) {
            reconcileText = lang === "NEP"
              ? `स्वतः मिलान: ${fmt(usedAmt)} पुराना बिलहरूमा घटाइयो`
              : `Auto-Allocated: ${fmt(usedAmt)} applied to pending bills`;
          }

          items.push({
            id: l.id,
            entry_type: l.entry_type,
            is_order: false,
            title: l.entry_type === "payment_out"
              ? "Payment Made"
              : l.entry_type === "debit_note"
              ? (lang === "NEP" ? "खरिद फिर्ता (Debit Note)" : "Debit Note (Purchase Return)")
              : l.entry_type.replace("_", " "),
            amount: Number(l.amount),
            created_at: l.created_at,
            payment_mode: l.payment_mode,
            voucher_no: l.voucher_no || l.bill_no,
            reference_id: l.reference_id,
            is_settlement: l.is_settlement,
            note: l.note,
            reconcile_info: reconcileText
          });
        });

        items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setEntries(items);

        const unpaid = items
          .filter((it) => it.is_order && Number(it.due_amount || 0) > 0)
          .map((it) => ({
            id: it.id,
            bill_no: it.voucher_no || (it.supplier_bill_no ? `Bill #${it.supplier_bill_no}` : it.id.slice(-6).toUpperCase()),
            supplier_bill_no: it.supplier_bill_no,
            created_at: it.created_at,
            total: it.amount,
            paid_amount: it.paid_amount || 0,
            due_amount: it.due_amount || it.amount,
            type: "purchase" as const
          }))
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        setUnpaidBills(unpaid);
      }
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const loadAnalysis = async () => {
    if (type !== "supplier" || !selected || !user) return;
    setBusyAnalysis(true);
    try {
      const allPurQ = query(collection(db, "purchases"), where("user_id", "==", user.uid));
      const allPurSnap = await getDocs(allPurQ);
      const allPurDocs = allPurSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const allPurIds = allPurDocs.map(d => d.id);

      const allPi: any[] = [];
      const chunkSize = 10;
      for (let i = 0; i < allPurIds.length; i += chunkSize) {
        const chunkIds = allPurIds.slice(i, i + chunkSize);
        if (chunkIds.length > 0) {
          const piQ = query(collection(db, "purchase_items"), where("purchase_id", "in", chunkIds));
          const piSnap = await getDocs(piQ);
          piSnap.docs.forEach(d => allPi.push(d.data()));
        }
      }

      const itemMap: Record<string, { min: number; max: number; prices: number[] }> = {};
      allPi.forEach(pi => {
        const name = pi.product_name;
        const price = Number(pi.cost_price || 0);
        if (!name || isNaN(price) || price <= 0) return;
        if (!itemMap[name]) {
          itemMap[name] = { min: price, max: price, prices: [price] };
        } else {
          itemMap[name].min = Math.min(itemMap[name].min, price);
          itemMap[name].max = Math.max(itemMap[name].max, price);
          itemMap[name].prices.push(price);
        }
      });

      const supplierPurIds = allPurDocs.filter(d => d.supplier_id === selected.id).map(d => d.id);
      const supplierPi = allPi.filter(pi => supplierPurIds.includes(pi.purchase_id));

      const uniqueSupplierItems: Record<string, any> = {};
      supplierPi.forEach(pi => {
        const name = pi.product_name;
        if (!name) return;
        if (!uniqueSupplierItems[name]) {
          uniqueSupplierItems[name] = pi;
        }
      });

      const analysisList = Object.values(uniqueSupplierItems).map(pi => {
        const name = pi.product_name;
        const currentPrice = Number(pi.cost_price || 0);
        const stats = itemMap[name] || { min: currentPrice, max: currentPrice, prices: [currentPrice] };

        let status: "cheapest" | "expensive" | "average" | "only" = "only";
        if (stats.prices.length > 1) {
          if (currentPrice === stats.min && currentPrice < stats.max) status = "cheapest";
          else if (currentPrice === stats.max && currentPrice > stats.min) status = "expensive";
          else status = "average";
        }

        return {
          id: pi.id || name,
          name,
          unit: pi.unit || "pcs",
          supplierPrice: currentPrice,
          globalMin: stats.min,
          globalMax: stats.max,
          status
        };
      });

      setAnalysisItems(analysisList);
    } catch (e: any) {
      console.error("Error loading price analysis:", e);
      toast.error("Failed to load price analysis");
    } finally {
      setBusyAnalysis(false);
    }
  };

  useEffect(() => {
    if (activeTab === "analysis" && selected) {
      loadAnalysis();
    }
  }, [activeTab, selected]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Name is required");
    const cleanName = name.trim();
    const cleanPhone = phone.trim();

    if (cleanName.toLowerCase() === "walk-in" || cleanName.toLowerCase() === "walkin") {
      return toast.error('"Walk-in" is a reserved system name. Please use another name.');
    }

    const dupName = items.some(p => p.name.toLowerCase() === cleanName.toLowerCase());
    if (dupName) {
      return toast.error(`A ${type} named "${cleanName}" already exists.`);
    }

    if (cleanPhone) {
      const dupPhone = items.some(p => p.phone && p.phone.trim() === cleanPhone);
      if (dupPhone) {
        return toast.error(`Phone number "${cleanPhone}" is already registered with another ${type}.`);
      }
    }

    const cleanPan = pan.trim();
    const cleanAddress = address.trim();

    if (cleanPan && !/^\d{9}$/.test(cleanPan)) {
      return toast.error("PAN नम्बर ९ अङ्कको हुनुपर्छ (PAN must be 9 digits)");
    }

    setBusyAdd(true);
    try {
      const partyRef = doc(collection(db, table));
      const initBal = Number(openingBalance || 0);
      const batch = writeBatch(db);

      batch.set(partyRef, {
        id: partyRef.id,
        user_id: user?.uid,
        name: cleanName,
        phone: cleanPhone || null,
        pan: cleanPan || null,
        address: cleanAddress || null,
        balance: 0,
        created_at: new Date().toISOString(),
      });

      if (initBal > 0) {
        const ledgerRef = doc(collection(db, "ledger_entries"));
        const isReceivable = balanceType === "receivable";
        const entryType = isReceivable ? "debit" : "credit";

        batch.set(ledgerRef, {
          id: ledgerRef.id,
          user_id: user?.uid,
          party_type: type,
          party_id: partyRef.id,
          party_name: cleanName,
          entry_type: entryType,
          amount: initBal,
          note: `Opening Balance (${balanceType})`,
          created_at: new Date().toISOString()
        });
      }

      await batch.commit();

      setName(""); setPhone(""); setPan(""); setAddress(""); setOpeningBalance("");
      setOpen(false);
      load();
      toast.success(`${type === "customer" ? "Customer" : "Supplier"} added successfully!`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusyAdd(false);
    }
  };

  const saveEditParty = async () => {
    if (!selected) return;
    const cleanName = editName.trim();
    const cleanPhone = editPhone.trim();
    const cleanPan = editPan.trim();
    const cleanAddress = editAddress.trim();

    if (!cleanName) return toast.error("Name is required");

    if (cleanPan && !/^\d{9}$/.test(cleanPan)) {
      return toast.error("PAN नम्बर ९ अङ्कको हुनुपर्छ (PAN must be 9 digits)");
    }

    setBusyEdit(true);
    try {
      await updateDoc(doc(db, table, selected.id), {
        name: cleanName,
        phone: cleanPhone || null,
        pan: cleanPan || null,
        address: cleanAddress || null,
      });

      setSelected(prev => prev ? {
        ...prev,
        name: cleanName,
        phone: cleanPhone || null,
        pan: cleanPan || null,
        address: cleanAddress || null,
      } : null);

      toast.success(`${type === "customer" ? "Customer" : "Supplier"} updated successfully!`);
      setEditOpen(false);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusyEdit(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm(`Are you sure you want to delete this ${type}? All ledger entries will remain.`)) return;
    try {
      await deleteDoc(doc(db, table, id));
      setSelected(null);
      load();
      toast.success("Deleted");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const openPaymentModal = () => {
    if (!selected) return;
    if (unpaidBills.length > 0) {
      setSettlementMode("specific");
      setSelectedBillId(unpaidBills[0].id);
      setPayAmount(unpaidBills[0].due_amount.toString());
    } else {
      setSettlementMode("on_account");
      setSelectedBillId("");
      const bal = Math.abs(Number(selected.balance || 0));
      setPayAmount(bal > 0 ? bal.toString() : "");
    }
    setPayNote("");
    setPayPaymentMode("cash");
    setPayOpen(true);
  };

  const handlePaySingleBill = (e: Entry) => {
    setSettlementMode("specific");
    setSelectedBillId(e.id);
    setPayAmount(String(e.due_amount ?? e.amount));
    setPayNote("");
    setPayPaymentMode("cash");
    setPayOpen(true);
  };

  const handleBillSelect = (billId: string) => {
    setSelectedBillId(billId);
    const b = unpaidBills.find(x => x.id === billId);
    if (b) {
      setPayAmount(b.due_amount.toString());
    }
  };

  const recordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const amt = Number(payAmount);
    if (isNaN(amt) || amt <= 0) return toast.error("Enter a valid amount");

    setBusyPayment(true);
    try {
      const batch = writeBatch(db);
      const isReceived = type === "customer";
      const now = new Date().toISOString();

      let selectedBank: Account | null = null;
      let paymentAccount = { id: "cash_in_hand", name: "Cash in Hand (नगद मौज्दात)" };

      if (payPaymentMode === "bank") {
        selectedBank = bankAccounts.find(b => b.id === selectedBankAccountId) || (bankAccounts.length > 0 ? bankAccounts[0] : null);
        if (!selectedBank && bankAccounts.length > 0) {
          setBusyPayment(false);
          return toast.error("कृपया बैंक खाता छान्नुहोस् (Please select a bank account)");
        }
        if (selectedBank) {
          paymentAccount = { id: selectedBank.id, name: selectedBank.name };
        }
      } else if (payPaymentMode === "esewa") {
        paymentAccount = { id: "digital_wallet_esewa", name: "eSewa Wallet" };
      } else if (payPaymentMode === "khalti") {
        paymentAccount = { id: "digital_wallet_khalti", name: "Khalti Wallet" };
      }

      let vRef: any = null;
      const targetBill = settlementMode === "specific" ? unpaidBills.find(b => b.id === selectedBillId) : null;
      const billLabel = targetBill ? targetBill.bill_no : "";

      if (user) {
        const vType = isReceived ? "receipt" : "payment";
        const vNo = await getNextVoucherNo(user.uid, vType);
        vRef = doc(collection(db, "vouchers"));
        const dateBs = formatNepaliDate(new Date());
        const partyLabel = `${selected.name} (${type === "supplier" ? "सप्लायर" : "ग्राहक"})`;

        const voucherData = {
          id: vRef.id,
          user_id: user.uid,
          voucher_no: vNo,
          voucher_type: vType,
          date: now.slice(0, 10),
          date_bs: dateBs,
          amount: amt,
          debit_account_id: isReceived ? paymentAccount.id : selected.id,
          debit_account_name: isReceived ? paymentAccount.name : partyLabel,
          credit_account_id: isReceived ? selected.id : paymentAccount.id,
          credit_account_name: isReceived ? partyLabel : paymentAccount.name,
          party_id: selected.id,
          party_type: type,
          party_name: selected.name,
          settlement_mode: settlementMode,
          bill_id: targetBill?.id || undefined,
          bill_no: billLabel || undefined,
          narration: isReceived
            ? `Payment received from customer ${selected.name} via ${paymentAccount.name}${billLabel ? ` for Bill #${billLabel}` : ''}${payNote ? ' · ' + payNote.trim() : ''}`
            : `Payment made to supplier ${selected.name} via ${paymentAccount.name}${billLabel ? ` for Bill #${billLabel}` : ''}${payNote ? ' · ' + payNote.trim() : ''}`,
          reference_no: billLabel || "",
          created_at: now
        };
        batch.set(vRef, voucherData);
      }

      if (settlementMode === "specific") {
        if (!targetBill) {
          setBusyPayment(false);
          return toast.error("Please select a valid bill to settle");
        }
        if (amt > targetBill.due_amount) {
          setBusyPayment(false);
          return toast.error(`Amount cannot exceed remaining bill due (${fmt(targetBill.due_amount)}). For larger payments, choose Auto FIFO or On-Account.`);
        }

        const lRef = doc(collection(db, "ledger_entries"));
        const noteDetail = (payNote ? payNote.trim() + " · " : "") +
          (isReceived ? `Payment for Bill #${billLabel}` : `Payment for Bill #${billLabel}` + (targetBill.supplier_bill_no ? ` (Supplier Bill: #${targetBill.supplier_bill_no})` : "")) +
          (selectedBank ? ` · via ${selectedBank.name}` : "");

        batch.set(lRef, {
          id: lRef.id,
          user_id: user?.uid,
          party_type: type,
          party_id: selected.id,
          entry_type: isReceived ? "payment_in" : "payment_out",
          party_name: selected.name,
          amount: amt,
          payment_mode: payPaymentMode,
          bank_account_id: selectedBank ? selectedBank.id : null,
          bank_account_name: selectedBank ? selectedBank.name : null,
          voucher_id: vRef ? vRef.id : null,
          reference_id: targetBill.id,
          bill_no: billLabel,
          is_settlement: true,
          note: noteDetail,
          created_at: now
        });

        const cashRef = doc(collection(db, "cash_transactions"));
        batch.set(cashRef, {
          id: cashRef.id,
          user_id: user?.uid,
          direction: isReceived ? "in" : "out",
          category: isReceived ? "customer_payment" : "supplier_payment",
          party_id: selected.id,
          party_name: selected.name,
          amount: amt,
          payment_mode: payPaymentMode,
          bank_account_id: selectedBank ? selectedBank.id : null,
          bank_account_name: selectedBank ? selectedBank.name : null,
          voucher_id: vRef ? vRef.id : null,
          reference_id: targetBill.id,
          note: noteDetail,
          created_at: now
        });

      } else if (settlementMode === "fifo") {
        let remaining = amt;
        const sorted = [...unpaidBills].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

        for (const bill of sorted) {
          if (remaining <= 0) break;
          const alloc = Math.min(remaining, bill.due_amount);
          if (alloc <= 0) continue;

          const lRef = doc(collection(db, "ledger_entries"));
          const curBillLabel = bill.bill_no;
          const noteDetail = (payNote ? payNote.trim() + " · " : "") +
            `Settlement for Bill #${curBillLabel}` + (bill.supplier_bill_no ? ` (Supplier Bill: #${bill.supplier_bill_no})` : "") +
            (selectedBank ? ` · via ${selectedBank.name}` : "");

          batch.set(lRef, {
            id: lRef.id,
            user_id: user?.uid,
            party_type: type,
            party_id: selected.id,
            entry_type: isReceived ? "payment_in" : "payment_out",
            party_name: selected.name,
            amount: alloc,
            payment_mode: payPaymentMode,
            bank_account_id: selectedBank ? selectedBank.id : null,
            bank_account_name: selectedBank ? selectedBank.name : null,
            voucher_id: vRef ? vRef.id : null,
            reference_id: bill.id,
            bill_no: curBillLabel,
            is_settlement: true,
            note: noteDetail,
            created_at: now
          });

          remaining -= alloc;
        }

        if (remaining > 0) {
          const lRef = doc(collection(db, "ledger_entries"));
          batch.set(lRef, {
            id: lRef.id,
            user_id: user?.uid,
            party_type: type,
            party_id: selected.id,
            entry_type: isReceived ? "payment_in" : "payment_out",
            party_name: selected.name,
            amount: remaining,
            payment_mode: payPaymentMode,
            bank_account_id: selectedBank ? selectedBank.id : null,
            bank_account_name: selectedBank ? selectedBank.name : null,
            voucher_id: vRef ? vRef.id : null,
            is_settlement: true,
            note: (payNote ? payNote.trim() + " · " : "") + "Advance / On-Account Balance" + (selectedBank ? ` · via ${selectedBank.name}` : ""),
            created_at: now
          });
        }

        const cashRef = doc(collection(db, "cash_transactions"));
        batch.set(cashRef, {
          id: cashRef.id,
          user_id: user?.uid,
          direction: isReceived ? "in" : "out",
          category: isReceived ? "customer_payment" : "supplier_payment",
          party_id: selected.id,
          party_name: selected.name,
          amount: amt,
          payment_mode: payPaymentMode,
          bank_account_id: selectedBank ? selectedBank.id : null,
          bank_account_name: selectedBank ? selectedBank.name : null,
          voucher_id: vRef ? vRef.id : null,
          note: (payNote ? payNote.trim() + " · " : "") + (isReceived ? `Payment received from ${selected.name} (FIFO Settlement)` : `Payment made to ${selected.name} (FIFO Settlement)`) + (selectedBank ? ` · via ${selectedBank.name}` : ""),
          created_at: now
        });

      } else {
        const lRef = doc(collection(db, "ledger_entries"));
        batch.set(lRef, {
          id: lRef.id,
          user_id: user?.uid,
          party_type: type,
          party_id: selected.id,
          entry_type: isReceived ? "payment_in" : "payment_out",
          party_name: selected.name,
          amount: amt,
          payment_mode: payPaymentMode,
          bank_account_id: selectedBank ? selectedBank.id : null,
          bank_account_name: selectedBank ? selectedBank.name : null,
          voucher_id: vRef ? vRef.id : null,
          note: (payNote ? payNote.trim() + " · " : "") + "(On-Account Payment)" + (selectedBank ? ` · via ${selectedBank.name}` : ""),
          created_at: now
        });

        const cashRef = doc(collection(db, "cash_transactions"));
        batch.set(cashRef, {
          id: cashRef.id,
          user_id: user?.uid,
          direction: isReceived ? "in" : "out",
          category: isReceived ? "customer_payment" : "supplier_payment",
          party_id: selected.id,
          party_name: selected.name,
          amount: amt,
          payment_mode: payPaymentMode,
          bank_account_id: selectedBank ? selectedBank.id : null,
          bank_account_name: selectedBank ? selectedBank.name : null,
          voucher_id: vRef ? vRef.id : null,
          note: (payNote ? payNote.trim() + " · " : "") + `(On-Account Payment · ${selected.name})` + (selectedBank ? ` · via ${selectedBank.name}` : ""),
          created_at: now
        });
      }

      await batch.commit();

      toast.success("Payment recorded successfully!");
      setPayOpen(false);
      setPayAmount("");
      setPayNote("");
      setPayPaymentMode("cash");
      setSelectedBillId("");

      await openLedger(selected);
      load();
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Failed to record payment");
    } finally {
      setBusyPayment(false);
    }
  };
  const printSingleEntry = async (e: Entry) => {
    if (!selected) return;
    const shop = await getShopInfo();

    if (e.is_order) {
      const isSale = type === "customer";
      if (isSale) {
        // Universal Centralized Invoice Printer (mirrors POS exactly)
        printSaleInvoice({
          shop,
          customer: {
            name: selected.name,
            phone: selected.phone,
            pan: e.buyer_pan || selected.pan,
            address: e.buyer_address || selected.address
          },
          billNo: e.id.slice(-6).toUpperCase(),
          date: e.created_at,
          paymentMode: e.payment_mode || "cash",
          paidVia: e.paid_via || null,
          items: (e.order_items || []).map(it => ({
            product_name: it.product_name,
            qty: it.qty,
            unit: it.unit,
            price: Number(it.price || 0),
            total: it.total ?? (Number(it.qty) * Number(it.price || 0)),
            hs_code: it.hs_code
          })),
          total: e.amount,
          subtotal: e.subtotal || undefined,
          discount: e.discount || undefined,
          discountPercent: e.discount_percent || undefined,
          paidAmount: e.paid_amount,
          dueAmount: e.due_amount,
          nonTaxableAmount: e.non_taxable_amount,
          taxableAmount: e.taxable_amount,
          vatAmount: e.vat_amount,
          note: e.note,
          invoiceType: e.invoice_type,
          preparedBy: (e as any).prepared_by || (user?.displayName) || shop.owner_name || null,
          isCopy: true
        });
        return;
      } else {
        // Universal Centralized Purchase Inward Voucher Printer (खरिद भौचर)
        printPurchaseVoucher({
          shop,
          supplier: {
            name: selected.name,
            phone: selected.phone,
            pan: selected.pan,
            address: selected.address
          },
          voucherNo: e.voucher_no || e.id.slice(-6).toUpperCase(),
          supplierBillNo: e.supplier_bill_no,
          date: e.created_at,
          paymentMode: e.payment_mode || "cash",
          paidVia: e.paid_via || null,
          items: (e.order_items || []).map(it => ({
            product_name: it.product_name,
            qty: it.qty,
            unit: it.unit,
            price: Number(it.price || 0),
            total: it.total ?? (Number(it.qty) * Number(it.price || 0)),
            hs_code: it.hs_code
          })),
          total: e.amount,
          subtotal: e.subtotal || undefined,
          discount: e.discount || undefined,
          discountPercent: e.discount_percent || undefined,
          paidAmount: e.paid_amount,
          dueAmount: e.due_amount,
          taxableAmount: e.taxable_amount,
          vatAmount: e.vat_amount,
          note: e.note,
          isVatBill: e.is_vat_bill,
          preparedBy: (e as any).prepared_by || (e as any).entered_by || (user?.displayName) || shop.owner_name || null
        });
        return;
      }

    } else {
      const isReceived = type === "customer";
      const voucherTitle = isReceived ? "Payment Receipt" : "Payment Voucher";
      const docTypeLabel = isReceived ? "Official Payment Receipt (रसिद)" : "Payment Out Voucher (भुक्तानी भौचर)";

      const body = `
        <div class="receipt-card">
          <div class="shop-header">
            <div class="shop-title">${escapeHtml(shop.name)}</div>
            <div class="shop-meta">
              ${shop.phone ? `<div>Phone: <strong>${escapeHtml(shop.phone)}</strong></div>` : ""}
              ${shop.pan ? `<div>PAN / VAT: <strong>${escapeHtml(shop.pan)}</strong></div>` : ""}
              <div style="margin-top:2px; font-weight:700; color:#111827; letter-spacing:0.04em;">${docTypeLabel}</div>
            </div>
          </div>

          <div class="bill-info">
            <div class="bill-info-item">
              <span class="bill-info-label">${isReceived ? "Received From" : "Paid To"}</span>
              <span class="bill-info-value" style="font-size:13px; font-weight:700;">${escapeHtml(selected.name)}</span>
            </div>
            <div class="bill-info-item" style="text-align:right;">
              <span class="bill-info-label">Voucher Date (AD / BS)</span>
              <span class="bill-info-value" style="font-size:10px; font-weight:600; line-height:1.35;">
                <div>(AD): ${format(new Date(e.created_at), "dd MMM yyyy")}</div>
                ${formatNepaliDate(e.created_at) ? `<div style="color:#4b5563;">(BS): ${formatNepaliDate(e.created_at)}</div>` : ""}
              </span>
            </div>
            <div class="bill-info-item" style="margin-top:4px;">
              <span class="bill-info-label">Payment Mode</span>
              <span class="bill-info-value" style="font-weight:700; text-transform:uppercase; color:${isReceived ? '#059669' : '#1e40af'};">${escapeHtml(e.payment_mode || "Cash")}</span>
            </div>
            <div class="bill-info-item" style="text-align:right; margin-top:4px;">
              <span class="bill-info-label">Entry Type</span>
              <span class="bill-info-value" style="text-transform:capitalize; color:${isReceived ? '#059669' : '#1d4ed8'}; font-weight:700;">${escapeHtml(e.title)}</span>
            </div>
            ${(e.bill_no || e.voucher_no) ? `
            <div class="bill-info-item" style="margin-top:4px; grid-column:span 2;">
              <span class="bill-info-label">Settled Bill</span>
              <span class="bill-info-value" style="font-family:monospace; font-weight:700; color:#2563eb;">#${escapeHtml(e.bill_no || e.voucher_no || "")}</span>
            </div>
            ` : ""}
          </div>

          <div style="background:${isReceived ? '#f0fdf4' : '#eff6ff'}; border:1.5px solid ${isReceived ? '#86efac' : '#93c5fd'}; border-radius:10px; padding:16px; text-align:center; margin:16px 0;">
            <div style="font-size:11px; text-transform:uppercase; font-weight:700; color:${isReceived ? '#166534' : '#1e40af'}; letter-spacing:0.06em; margin-bottom:4px;">
              ${isReceived ? "Amount Received (प्राप्त रकम)" : "Amount Paid (भुक्तानी रकम)"}
            </div>
            <div style="font-size:26px; font-weight:800; color:${isReceived ? '#15803d' : '#1e3a8a'}; letter-spacing:-0.02em;">
              ${fmt(e.amount)}
            </div>
          </div>

          ${e.note ? `
            <div style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:8px; padding:10px 12px; margin-bottom:16px; font-size:12px; color:#374151;">
              <span style="font-weight:600; color:#6b7280; font-size:10.5px; text-transform:uppercase; display:block; margin-bottom:2px;">Remarks / Note</span>
              ${escapeHtml(e.note)}
            </div>
          ` : ""}

          <div class="summary-section" style="margin-top:14px; margin-bottom:24px;">
            <div class="summary-row grand-total" style="font-size:13.5px;">
              <span>Current Outstanding ${dueLabel}</span>
              <span>${fmt(Math.abs(Number(selected.balance)))}</span>
            </div>
          </div>

          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:20px; margin-top:35px; padding-top:10px;">
            <div style="border-top:1px dashed #9ca3af; text-align:center; padding-top:4px; font-size:11px; color:#6b7280;">
              ${isReceived ? "Payer's Signature" : "Receiver's Signature"}
            </div>
            <div style="border-top:1px dashed #9ca3af; text-align:center; padding-top:4px; font-size:11px; color:#6b7280;">
              Authorized Signature
            </div>
          </div>

          <div class="receipt-footer" style="margin-top:20px;">
            <div class="footer-highlight">Thank you for your transaction!</div>
            <div class="brand-tag">KhataPlus Store Management System</div>
          </div>
        </div>
      `;
      printHTML(`${selected.name} — ${voucherTitle}`, body);
    }
  };

  const renderPaymentDialog = () => (
    <Dialog open={payOpen} onOpenChange={setPayOpen}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader className="pb-1">
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Wallet className="h-5 w-5 text-primary" />
            <span>
              {type === "customer"
                ? (lang === "NEP" ? "उधारो असुली (Payment Received)" : "Record Payment Received")
                : (lang === "NEP" ? "खरिद भुक्तानी (Payment Made)" : "Record Payment Made")}
            </span>
          </DialogTitle>
          <DialogDescription className="flex items-center justify-between text-xs pt-0.5">
            <span>{selected ? `Party: ${selected.name}` : "Process a payment entry"}</span>
            {selected && (
              <span className="font-semibold text-foreground">
                {type === "customer" ? (lang === "NEP" ? "बाँकी लिनुपर्ने: " : "Receivable: ") : (lang === "NEP" ? "बाँकी तिर्नुपर्ने: " : "Payable: ")}
                <span className={cn(selected.balance > 0 ? (type === "customer" ? "text-amber-600 dark:text-amber-400" : "text-rose-600 dark:text-rose-400") : "text-emerald-600 dark:text-emerald-400 font-mono")}>
                  {fmt(selected.balance)}
                </span>
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Live Liquid Balances Strip (Top Only) */}
        <div className="rounded-xl border border-border/70 bg-secondary/30 p-2.5 space-y-1.5 mt-1">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              <Coins className="h-3.5 w-3.5 text-primary" />
              <span>{lang === "NEP" ? "उपलब्ध मौज्दात (Available Balance)" : "Available Balances"}</span>
            </div>
            <div className="text-[11px] text-muted-foreground">
              {lang === "NEP" ? "जम्मा: " : "Total: "}
              <span className={cn("font-mono font-bold", liquidBalances.total >= 0 ? "text-foreground" : "text-rose-600 dark:text-rose-400")}>
                {fmt(liquidBalances.total)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {/* Cash */}
            <button
              type="button"
              onClick={() => setPayPaymentMode("cash")}
              className={cn(
                "flex flex-col p-2 rounded-lg border text-left transition-all duration-150 relative",
                payPaymentMode === "cash"
                  ? "border-emerald-500/70 bg-emerald-500/10 dark:bg-emerald-500/15 shadow-xs ring-1 ring-emerald-500/50"
                  : "border-border/60 bg-background/80 hover:bg-muted/60"
              )}
            >
              <div className="flex items-center justify-between w-full mb-0.5">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  💵 {lang === "NEP" ? "नगद" : "Cash"}
                </span>
                {payPaymentMode === "cash" && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                )}
              </div>
              <span className={cn("text-xs font-mono font-bold truncate", liquidBalances.cash < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}>
                {fmt(liquidBalances.cash)}
              </span>
            </button>

            {/* eSewa */}
            <button
              type="button"
              onClick={() => setPayPaymentMode("esewa")}
              className={cn(
                "flex flex-col p-2 rounded-lg border text-left transition-all duration-150 relative",
                payPaymentMode === "esewa"
                  ? "border-green-500/70 bg-green-500/10 dark:bg-green-500/15 shadow-xs ring-1 ring-green-500/50"
                  : "border-border/60 bg-background/80 hover:bg-muted/60"
              )}
            >
              <div className="flex items-center justify-between w-full mb-0.5">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  🟢 eSewa
                </span>
                {payPaymentMode === "esewa" && (
                  <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                )}
              </div>
              <span className={cn("text-xs font-mono font-bold truncate", liquidBalances.esewa < 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>
                {fmt(liquidBalances.esewa)}
              </span>
            </button>

            {/* Khalti */}
            <button
              type="button"
              onClick={() => setPayPaymentMode("khalti")}
              className={cn(
                "flex flex-col p-2 rounded-lg border text-left transition-all duration-150 relative",
                payPaymentMode === "khalti"
                  ? "border-purple-500/70 bg-purple-500/10 dark:bg-purple-500/15 shadow-xs ring-1 ring-purple-500/50"
                  : "border-border/60 bg-background/80 hover:bg-muted/60"
              )}
            >
              <div className="flex items-center justify-between w-full mb-0.5">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  🟣 Khalti
                </span>
                {payPaymentMode === "khalti" && (
                  <span className="h-1.5 w-1.5 rounded-full bg-purple-500" />
                )}
              </div>
              <span className={cn("text-xs font-mono font-bold truncate", liquidBalances.khalti < 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>
                {fmt(liquidBalances.khalti)}
              </span>
            </button>

            {/* Bank */}
            <button
              type="button"
              onClick={() => {
                setPayPaymentMode("bank");
                if (bankAccounts.length > 0 && !selectedBankAccountId) {
                  setSelectedBankAccountId(bankAccounts[0].id);
                }
              }}
              className={cn(
                "flex flex-col p-2 rounded-lg border text-left transition-all duration-150 relative",
                payPaymentMode === "bank"
                  ? "border-blue-500/70 bg-blue-500/10 dark:bg-blue-500/15 shadow-xs ring-1 ring-blue-500/50"
                  : "border-border/60 bg-background/80 hover:bg-muted/60"
              )}
            >
              <div className="flex items-center justify-between w-full mb-0.5">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  🏛️ {lang === "NEP" ? "बैंक" : "Bank"}
                </span>
                {payPaymentMode === "bank" && (
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                )}
              </div>
              <span className={cn("text-xs font-mono font-bold truncate", liquidBalances.bank < 0 ? "text-rose-600 dark:text-rose-400" : "text-blue-700 dark:text-blue-400")}>
                {fmt(liquidBalances.bank)}
              </span>
            </button>
          </div>
        </div>

        {/* Soft balance warning if paying a supplier with more than available in selected mode */}
        {type === "supplier" && Number(payAmount) > 0 && Number(payAmount) > selectedModeBalance && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {lang === "NEP"
                ? `सावधानी: छनोट गरिएको माध्यममा मौज्दात (${fmt(selectedModeBalance)}) भन्दा भुक्तानी रकम (${fmt(Number(payAmount))}) बढी छ।`
                : `Caution: Payment amount (${fmt(Number(payAmount))}) exceeds balance in selected mode (${fmt(selectedModeBalance)}).`}
            </span>
          </div>
        )}

        <form onSubmit={recordPayment} className="space-y-4 pt-1">
          {/* Settlement Mode Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase text-muted-foreground">Settlement Method / समायोजन विधि</Label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSettlementMode("specific");
                  if (unpaidBills.length > 0) {
                    const b = unpaidBills.find(x => x.id === selectedBillId) || unpaidBills[0];
                    setSelectedBillId(b.id);
                    setPayAmount(b.due_amount.toString());
                  }
                }}
                className={cn(
                  "flex flex-col items-center justify-center p-2.5 rounded-lg border text-center text-xs transition-all",
                  settlementMode === "specific"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border hover:bg-muted/50 text-muted-foreground"
                )}
              >
                <span className="font-medium text-xs">Specific Bill</span>
                <span className="text-[10px] opacity-80">निश्चित बिल</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettlementMode("fifo");
                  if (unpaidBills.length > 0) {
                    const totalUnpaid = unpaidBills.reduce((s, b) => s + b.due_amount, 0);
                    setPayAmount(totalUnpaid.toString());
                  }
                }}
                className={cn(
                  "flex flex-col items-center justify-center p-2.5 rounded-lg border text-center text-xs transition-all",
                  settlementMode === "fifo"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border hover:bg-muted/50 text-muted-foreground"
                )}
              >
                <span className="font-medium text-xs">Auto FIFO</span>
                <span className="text-[10px] opacity-80">पुरानोबाट क्रमशः</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettlementMode("on_account");
                  setSelectedBillId("");
                }}
                className={cn(
                  "flex flex-col items-center justify-center p-2.5 rounded-lg border text-center text-xs transition-all",
                  settlementMode === "on_account"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border hover:bg-muted/50 text-muted-foreground"
                )}
              >
                <span className="font-medium text-xs">On-Account</span>
                <span className="text-[10px] opacity-80">खातागत लम्पसम</span>
              </button>
            </div>
          </div>

          {/* Specific Bill Dropdown */}
          {settlementMode === "specific" && (
            <div className="space-y-1.5 p-3 rounded-lg bg-muted/40 border">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Select Bill to Settle / चुक्ता गर्ने बिल</Label>
                <span className="text-[11px] text-muted-foreground">
                  {unpaidBills.length} unpaid bill{unpaidBills.length !== 1 ? "s" : ""}
                </span>
              </div>
              {unpaidBills.length === 0 ? (
                <div className="text-xs text-amber-600 dark:text-amber-400 py-2">
                  कुनै पनि बाँकी बिल भेटिएन। तपाईंले <strong>On-Account</strong> भुक्तानी रोज्न सक्नुहुन्छ।
                </div>
              ) : (
                <Select value={selectedBillId} onValueChange={handleBillSelect}>
                  <SelectTrigger className="w-full bg-background">
                    <SelectValue placeholder="Select a bill" />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    {unpaidBills.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        <div className="flex items-center justify-between gap-4 w-full">
                          <span>
                            <strong>#{b.bill_no || b.id.slice(-6).toUpperCase()}</strong> ({format(new Date(b.created_at), "dd MMM yyyy")})
                          </span>
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            Due: {fmt(b.due_amount)}
                          </span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          {/* FIFO Helper Banner */}
          {settlementMode === "fifo" && (
            <div className="text-xs p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 dark:bg-blue-950/40 dark:border-blue-900 dark:text-blue-300">
              💡 तपाईंले जति रकम राख्नुहुन्छ, सिस्टमले सबैभन्दा पुरानो बाँकी बिलबाट सुरु गरेर स्वतः चुक्ता (settle) गर्दै जानेछ।
            </div>
          )}

          {/* On-Account Helper Banner */}
          {settlementMode === "on_account" && (
            <div className="text-xs p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-300">
              ℹ️ यो रकम कुनै निश्चित बिलमा नबाँधी सामान्य खातागत लम्पसम भुक्तानी/क्रेडिटको रूपमा लेजरमा दर्ता हुनेछ।
            </div>
          )}

          {/* Amount & Mode */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-semibold">Payment Amount (रकम) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="0.00"
                autoFocus
                required
              />
            </div>
            <div>
              <Label className="text-xs font-semibold">Payment Mode (माध्यम)</Label>
              <Select
                value={payPaymentMode}
                onValueChange={(val) => {
                  setPayPaymentMode(val);
                  if (val === "bank" && bankAccounts.length > 0 && !selectedBankAccountId) {
                    setSelectedBankAccountId(bankAccounts[0].id);
                  }
                }}
              >
                <SelectTrigger className="bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">
                    Cash (नगद) · {fmt(liquidBalances.cash)}
                  </SelectItem>
                  <SelectItem value="esewa">
                    eSewa · {fmt(liquidBalances.esewa)}
                  </SelectItem>
                  <SelectItem value="khalti">
                    Khalti · {fmt(liquidBalances.khalti)}
                  </SelectItem>
                  <SelectItem value="bank">
                    Bank Transfer / Cheque · {fmt(liquidBalances.bank)}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Bank Account Selection Dropdown */}
          {payPaymentMode === "bank" && (
            <div className="space-y-1.5 p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-blue-600" />
                  Select Bank Account / बैंक खाता छान्नुहोस् *
                </Label>
                {bankAccounts.length > 0 && (
                  <span className="text-[10px] text-muted-foreground">
                    {bankAccounts.length} bank account{bankAccounts.length > 1 ? "s" : ""}
                  </span>
                )}
              </div>
              {bankAccounts.length === 0 ? (
                <div className="text-xs text-amber-700 dark:text-amber-400 py-1">
                  ⚠️ Accounting मा कुनै पनि बैंक खाता भेटिएन। पहिले <strong>Accounting &gt; Add Account</strong> मा गएर बैंक खाता (जस्तै NIC Asia Bank) बनाउनुहोला।
                </div>
              ) : (
                <Select value={selectedBankAccountId} onValueChange={setSelectedBankAccountId}>
                  <SelectTrigger className="w-full bg-background border-blue-300 dark:border-blue-800">
                    <SelectValue placeholder="बैंक खाता रोज्नुहोस्..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    {bankAccounts.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        <div className="flex items-center justify-between gap-4 w-full">
                          <span className="font-semibold text-foreground">{b.name}</span>
                          <div className="flex items-center gap-2">
                            {b.account_number && (
                              <span className="text-[11px] text-muted-foreground font-mono">A/C: {b.account_number}</span>
                            )}
                            {bankBalances[b.id] !== undefined && (
                              <span className={cn(
                                "text-[11px] font-mono font-semibold",
                                bankBalances[b.id] < 0 ? "text-rose-600 dark:text-rose-400" : "text-blue-600 dark:text-blue-400"
                              )}>
                                {fmt(bankBalances[b.id])}
                              </span>
                            )}
                          </div>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <div>
            <Label className="text-xs font-semibold">Remarks / Note (कैफियत)</Label>
            <Input
              value={payNote}
              placeholder="e.g., Paid via cheque / Online / Clearance note"
              onChange={(e) => setPayNote(e.target.value)}
            />
          </div>

          <Button
            type="submit"
            disabled={busyPayment || !payAmount || Number(payAmount) <= 0}
            className="w-full bg-gradient-primary text-primary-foreground font-semibold h-10 shadow-sm"
          >
            {busyPayment ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Processing Settlement...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Confirm & Save Payment
              </>
            )}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );

  const renderEditDialog = () => (
    <Dialog open={editOpen} onOpenChange={setEditOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {type === "customer" ? "Customer" : "Supplier"} Profile</DialogTitle>
          <DialogDescription>
            Update contact, PAN and address details for {selected?.name || "this party"}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div><Label>Name *</Label><Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Full Name" /></div>
          <div><Label>Phone (Optional)</Label><Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="Mobile Number" /></div>
          <div className="grid grid-cols-2 gap-3">
            {(type === "supplier" || shopInfo?.is_vat_registered) && (
              <div>
                <Label>PAN No. (Optional{type === "customer" ? " · B2B" : ""})</Label>
                <Input
                  placeholder="९-अङ्कको PAN"
                  maxLength={9}
                  value={editPan}
                  onChange={(e) => setEditPan(e.target.value.replace(/\D/g, '').slice(0, 9))}
                />
              </div>
            )}
            <div className={(type === "customer" && !shopInfo?.is_vat_registered) ? "col-span-2" : ""}>
              <Label>Address (Optional)</Label>
              <Input
                placeholder="Location / City"
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
              />
            </div>
          </div>
          <Button onClick={saveEditParty} disabled={busyEdit} className="w-full bg-gradient-primary text-primary-foreground">
            {busyEdit ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Saving Changes...
              </>
            ) : (
              "Save Changes"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );

  const renderLedgerHeader = () => (
    <div className="p-3 sm:p-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="font-display text-lg flex items-center gap-2">
        <BookOpen className="h-4 w-4 text-primary" />
        <span>Ledger</span>
      </div>
      <div className="flex items-center gap-1 bg-secondary/80 p-1 rounded-lg border border-border/50 text-xs self-start sm:self-auto">
        <button
          type="button"
          onClick={() => setLedgerFilter("all")}
          className={cn(
            "px-2.5 py-1 rounded-md transition-all font-medium",
            ledgerFilter === "all"
              ? "bg-background text-foreground shadow-xs font-semibold"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          सबै (All) ({entries.length})
        </button>
        <button
          type="button"
          onClick={() => setLedgerFilter("pending")}
          className={cn(
            "px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 font-medium",
            ledgerFilter === "pending"
              ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 shadow-xs font-semibold"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span>बाँकी (Pending)</span>
          {pendingCount > 0 && (
            <span className={cn(
              "px-1.5 py-0.2 rounded-full text-[10px] font-bold",
              ledgerFilter === "pending" ? "bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100" : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"
            )}>
              {pendingCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setLedgerFilter("settled")}
          className={cn(
            "px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 font-medium",
            ledgerFilter === "settled"
              ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200 shadow-xs font-semibold"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span>चुक्ता (Settled)</span>
          {settledCount > 0 && (
            <span className={cn(
              "px-1.5 py-0.2 rounded-full text-[10px] font-bold",
              ledgerFilter === "settled" ? "bg-emerald-200 dark:bg-emerald-800 text-emerald-900 dark:text-emerald-100" : "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300"
            )}>
              {settledCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );

  if (selected) {
    return (
      <div className="p-3 sm:p-4 md:p-8 max-w-4xl mx-auto space-y-4 pb-20">
        <PageHeader
          avatar={<PartyAvatarRing name={selected.name} balance={selected.balance} />}
          title={selected.name}
          subtitle={`${selected.phone || "No phone"}${selected.pan ? ` • PAN: ${selected.pan}` : ""}${selected.address ? ` • 📍 ${selected.address}` : ""}`}
          actions={
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setEditName(selected.name || "");
                  setEditPhone(selected.phone || "");
                  setEditPan(selected.pan || "");
                  setEditAddress(selected.address || "");
                  setEditOpen(true);
                }}
              >
                <Pencil className="h-4 w-4 mr-1" /> Edit Profile
              </Button>
              <Button variant="outline" onClick={async () => {
                const shop = await getShopInfo();
                const preparedByName = (shop.owner_name || user?.displayName || "").trim();
                const isDebt = Number(selected.balance) > 0;
                const isAdvance = Number(selected.balance) < 0;

                const sortedEntries = [...entries].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
                const totalBilled = sortedEntries.filter(e => e.is_order).reduce((s, e) => s + Number(e.amount || 0), 0);
                const totalPaid = sortedEntries.reduce((s, e) => s + (e.is_order ? Number(e.paid_amount || 0) : Number(e.amount || 0)), 0);

                const rowsHtml = sortedEntries.map((e, idx) => {
                  const isOrder = e.is_order;
                  const billedAmt = isOrder ? e.amount : 0;
                  const paidAmt = isOrder ? Number(e.paid_amount || 0) : Number(e.amount || 0);

                  return `
                    <tr>
                      <td style="text-align:center; border:1px solid #111; padding:6px 5px; vertical-align:top;">${idx + 1}</td>
                      <td style="white-space:nowrap; border:1px solid #111; padding:6px 8px; font-size:11px; color:#374151; vertical-align:top;">
                        ${formatNepaliDate(e.created_at) || format(new Date(e.created_at), "dd/MM/yyyy")}
                      </td>
                      <td style="border:1px solid #111; padding:6px 8px; vertical-align:top;">
                        <div style="font-weight:700; color:#111827;">
                          ${escapeHtml(e.title)}
                          ${e.voucher_no || e.supplier_bill_no ? `<span style="font-family:monospace; font-weight:600; color:#2563eb; margin-left:4px;">#${escapeHtml(e.supplier_bill_no || e.voucher_no || "")}</span>` : ""}
                        </div>
                        ${e.order_items && e.order_items.length > 0 ? `
                          <div style="margin-top:3px; font-size:11px; color:#4b5563; background:#f9fafb; padding:4px 6px; border-radius:4px; border:1px solid #f3f4f6;">
                            ${e.order_items.map((it: any) => `${escapeHtml(it.product_name)} ×${it.qty}${it.price ? ` (@${fmt(it.price)})` : ""}`).join(", ")}
                          </div>
                        ` : e.products ? `
                          <div style="margin-top:2px; font-size:11px; color:#4b5563;">📦 ${escapeHtml(e.products)}</div>
                        ` : ""}
                        ${e.note ? `<div style="margin-top:2px; font-size:10.5px; color:#6b7280; font-style:italic;">💬 ${escapeHtml(e.note)}</div>` : ""}
                      </td>
                      <td style="text-align:center; border:1px solid #111; padding:6px 8px; font-size:11px; font-weight:600; text-transform:uppercase; vertical-align:top;">
                        ${escapeHtml(e.payment_mode || "—")}
                      </td>
                      <td style="text-align:right; border:1px solid #111; padding:6px 8px; font-weight:600; vertical-align:top; color:#111827;">
                        ${billedAmt > 0 ? fmt(billedAmt) : "—"}
                      </td>
                      <td style="text-align:right; border:1px solid #111; padding:6px 8px; font-weight:600; vertical-align:top; color:#059669;">
                        ${paidAmt > 0 ? fmt(paidAmt) : "—"}
                      </td>
                    </tr>
                  `;
                }).join("");

                const body = `
                  <div class="a4-container" style="background:#ffffff; color:#000000; padding:28px 32px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; font-size:12px; line-height:1.4;">
                    
                    <!-- Header -->
                    <div style="text-align:center; border-bottom:2px solid #000; padding-bottom:10px; margin-bottom:16px;">
                      <h1 style="font-size:20px; font-weight:800; text-transform:uppercase; margin-bottom:2px; letter-spacing:0.02em;">${escapeHtml(shop.name)}</h1>
                      ${shop.address ? `<div style="font-size:12px; font-weight:500;">${escapeHtml(shop.address)}</div>` : ''}
                      <div style="font-size:12px; font-weight:600; margin-top:2px;">
                        VAT / PAN: <strong>${escapeHtml(shop.pan || 'N/A')}</strong> ${shop.phone ? `· Ph: <strong>${escapeHtml(shop.phone)}</strong>` : ''}
                      </div>
                      <div style="display:inline-block; margin-top:10px; padding:4px 18px; font-size:13px; font-weight:700; background:#f3f4f6; border:1.5px solid #111; border-radius:4px; text-transform:uppercase;">
                        ${type === "customer" ? "ग्राहक खाता हिसाब विवरण (Customer Ledger Statement)" : "सप्लायर खाता हिसाब विवरण (Supplier Ledger Statement)"}
                      </div>
                      <div style="font-size:11px; color:#333; margin-top:6px;">
                        तयार मिति (Statement Date): <strong>${formatNepaliDate(new Date())} (${format(new Date(), "dd/MM/yyyy, hh:mm a")})</strong>
                      </div>
                    </div>

                    <!-- Party Information & Balance Summary Box -->
                    <div style="display:grid; grid-template-columns: 1.2fr 1fr; gap:16px; border:1px solid #111; padding:12px 16px; border-radius:6px; margin-bottom:16px; background:#f9fafb;">
                      <div>
                        <div style="font-size:10.5px; text-transform:uppercase; color:#6b7280; font-weight:700;">पार्टी विवरण (Party Details):</div>
                        <div style="font-size:15px; font-weight:800; color:#111827; margin-top:2px;">${escapeHtml(selected.name)}</div>
                        ${selected.address ? `<div style="font-size:11.5px; color:#374151; margin-top:2px;">📍 ${escapeHtml(selected.address)}</div>` : ""}
                        <div style="font-size:11.5px; color:#374151; margin-top:2px;">
                          ${selected.phone ? `📞 फोन: <strong>${escapeHtml(selected.phone)}</strong>` : ""}
                          ${selected.pan ? ` · PAN: <strong>${escapeHtml(selected.pan)}</strong>` : ""}
                        </div>
                      </div>
                      <div style="text-align:right; display:flex; flex-direction:column; justify-content:center;">
                        <div style="font-size:10.5px; text-transform:uppercase; color:#6b7280; font-weight:700;">हालको खाता स्थिति (Account Balance):</div>
                        <div style="font-size:18px; font-weight:900; margin-top:2px; color:${isDebt ? '#dc2626' : isAdvance ? '#059669' : '#111827'};">
                          ${isDebt ? `बाँकी (Due): ${fmt(selected.balance)}` : isAdvance ? `अग्रिम (Advance): ${fmt(Math.abs(selected.balance))}` : "हिसाब चुक्ता (Settled)"}
                        </div>
                        <div style="font-size:10.5px; color:#6b7280; margin-top:1px;">
                          ${type === 'customer' ? (isDebt ? 'ग्राहकबाट लिनुपर्ने रकम' : 'ग्राहकलाई दिनुपर्ने अग्रिम') : (isDebt ? 'सप्लायरलाई तिर्नुपर्ने रकम' : 'सप्लायरमा रहेको अग्रिम')}
                        </div>
                      </div>
                    </div>

                    <!-- Summary KPI Cards -->
                    <div style="display:flex; justify-content:space-between; gap:12px; margin-bottom:16px;">
                      <div style="flex:1; background:#ffffff; border:1.5px solid #111; border-radius:6px; padding:8px 12px;">
                        <div style="font-size:10.5px; color:#4b5563; font-weight:700; text-transform:uppercase;">
                          ${type === "customer" ? "कुल बिक्री बिल (Total Invoiced)" : "कुल खरिद बिल (Total Inward)"}
                        </div>
                        <div style="font-size:15px; font-weight:800; color:#111827; margin-top:2px;">
                          ${fmt(totalBilled)}
                        </div>
                      </div>
                      <div style="flex:1; background:#ffffff; border:1.5px solid #059669; border-radius:6px; padding:8px 12px;">
                        <div style="font-size:10.5px; color:#166534; font-weight:700; text-transform:uppercase;">
                          ${type === "customer" ? "कुल प्राप्त रकम (Total Received)" : "कुल भुक्तानी गरिएको (Total Paid Out)"}
                        </div>
                        <div style="font-size:15px; font-weight:800; color:#059669; margin-top:2px;">
                          ${fmt(totalPaid)}
                        </div>
                      </div>
                      <div style="flex:1; background:${isDebt ? '#fef2f2' : '#f0fdf4'}; border:1.5px solid ${isDebt ? '#dc2626' : '#059669'}; border-radius:6px; padding:8px 12px;">
                        <div style="font-size:10.5px; color:${isDebt ? '#991b1b' : '#166534'}; font-weight:700; text-transform:uppercase;">
                          अन्तिम बाँकी (Outstanding Balance)
                        </div>
                        <div style="font-size:15px; font-weight:800; color:${isDebt ? '#dc2626' : '#059669'}; margin-top:2px;">
                          ${fmt(Math.abs(Number(selected.balance)))}
                        </div>
                      </div>
                    </div>

                    <!-- Ledger Table -->
                    <div style="margin-bottom:20px;">
                      <table style="width:100%; border-collapse:collapse; font-size:11.5px; border:1px solid #111;">
                        <thead>
                          <tr style="background:#e5e7eb; font-weight:700;">
                            <th style="border:1px solid #111; padding:6px 5px; text-align:center; width:35px;">क्र.सं.</th>
                            <th style="border:1px solid #111; padding:6px 8px; text-align:left; width:130px;">मिति तथा समय</th>
                            <th style="border:1px solid #111; padding:6px 8px; text-align:left;">कारोबार विवरण (Particulars & Items)</th>
                            <th style="border:1px solid #111; padding:6px 8px; text-align:center; width:85px;">माध्यम</th>
                            <th style="border:1px solid #111; padding:6px 8px; text-align:right; width:100px;">
                              ${type === "customer" ? "बिल रकम (Debit)" : "बिल रकम (Credit)"}
                            </th>
                            <th style="border:1px solid #111; padding:6px 8px; text-align:right; width:100px;">
                              ${type === "customer" ? "भुक्तानी (Credit)" : "भुक्तानी (Debit)"}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          ${rowsHtml.length > 0 ? rowsHtml : `<tr><td colspan="6" style="text-align:center; padding:16px; color:#6b7280; border:1px solid #111;">कुनै कारोबार फेला परेन।</td></tr>`}
                        </tbody>
                        <tfoot>
                          <tr style="background:#f3f4f6; font-weight:bold; border-top:2px solid #111;">
                            <td colspan="4" style="border:1px solid #111; padding:7px 8px; text-align:right;">कुल जम्मा (Total):</td>
                            <td style="border:1px solid #111; padding:7px 8px; text-align:right; color:#111827; font-weight:700;">${fmt(totalBilled)}</td>
                            <td style="border:1px solid #111; padding:7px 8px; text-align:right; color:#059669; font-weight:700;">${fmt(totalPaid)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    <!-- Official Signatures -->
                    <div style="display:flex; justify-content:space-between; margin-top:35px; padding-top:10px; page-break-inside:avoid;">
                      <div style="border-top:1px dashed #444; width:180px; text-align:center; padding-top:4px; font-weight:600;">
                        तयार गर्ने (Prepared By)
                        ${preparedByName ? `<div style="font-size:11px; font-weight:normal; color:#374151; margin-top:2px;">${escapeHtml(preparedByName)}</div>` : ""}
                      </div>
                      <div style="border-top:1px dashed #444; width:180px; text-align:center; padding-top:4px; font-weight:600;">
                        पार्टीको हस्ताक्षर (Party Signature)
                      </div>
                      <div style="border-top:1px dashed #444; width:180px; text-align:center; padding-top:4px; font-weight:700;">
                        आधिकारिक हस्ताक्षर (Authorized Signature)
                      </div>
                    </div>

                  </div>
                `;
                printHTML(`${selected.name} — Ledger Statement`, body, { paperSize: "a4" });
              }}><Printer className="h-4 w-4 mr-1" />Print Ledger</Button>

              <Button onClick={openPaymentModal}>
                <Wallet className="h-4 w-4 mr-1" /> Record Payment
              </Button>
            </div>
          } />

        <Card className="p-6 mb-6 shadow-card border-0">
          <div className="flex items-center justify-between">
            <div className="text-xs uppercase font-bold tracking-wider text-muted-foreground">
              {Number(selected.balance) > 0
                ? `Outstanding ${dueLabel}`
                : Number(selected.balance) < 0
                  ? (type === "customer" ? "Customer Advance (अग्रिम/जम्मा रकम)" : "Supplier Advance (अग्रिम भुक्तानी)")
                  : "Account Status"}
            </div>
            {Number(selected.balance) < 0 && (
              <span className="text-xs bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-bold px-2.5 py-0.5 rounded-full">
                Advance (अग्रिम जम्मा)
              </span>
            )}
            {Number(selected.balance) > 0 && (
              <span className="text-xs bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300 font-bold px-2.5 py-0.5 rounded-full">
                Due (तिर्न बाँकी उधारो)
              </span>
            )}
            {Number(selected.balance) === 0 && (
              <span className="text-xs bg-secondary text-foreground font-semibold px-2.5 py-0.5 rounded-full">
                All Settled (हिसाब चुक्ता)
              </span>
            )}
          </div>

          <div className={`font-display text-3xl mt-1.5 font-extrabold ${Number(selected.balance) > 0
            ? "text-orange-600 dark:text-orange-400"
            : Number(selected.balance) < 0
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-muted-foreground"
            }`}>
            {Number(selected.balance) === 0 ? "Rs. 0" : fmt(Math.abs(Number(selected.balance)))}
          </div>

          {Number(selected.balance) < 0 && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1.5 font-medium">
              💡 {type === "customer"
                ? "यो ग्राहकको कुनै बिल बाँकी छैन, उहाँको खातामा " + fmt(Math.abs(Number(selected.balance))) + " अग्रिम (Advance) जम्मा छ।"
                : "हामीले यो सप्लायरलाई " + fmt(Math.abs(Number(selected.balance))) + " अग्रिम (Advance) भुक्तानी दिएका छौँ।"}
            </p>
          )}
          {Number(selected.balance) > 0 && (
            <p className="text-xs text-orange-700 dark:text-orange-400 mt-1.5 font-medium">
              💡 {type === "customer"
                ? "यो ग्राहकबाट हामीले " + fmt(Number(selected.balance)) + " उधारो रकम उठाउन बाँकी छ।"
                : "हामीले यो सप्लायरलाई " + fmt(Number(selected.balance)) + " भुक्तानी गर्न बाँकी छ।"}
            </p>
          )}
        </Card>

        {type === "supplier" ? (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="mb-4">
              <TabsTrigger value="ledger">Ledger</TabsTrigger>
              <TabsTrigger value="analysis">Price Analysis</TabsTrigger>
            </TabsList>

            <TabsContent value="ledger">
              <Card className="shadow-card border-0">
                {renderLedgerHeader()}
                <div className="divide-y">
                  {displayedEntries.map((e) => (
                    <div key={e.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-secondary/20 transition-colors">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold capitalize text-foreground">{e.title}</span>
                          {(e.voucher_no || e.bill_no) && (
                            <span className="font-mono text-xs font-bold text-primary bg-primary/10 border border-primary/20 px-1.5 py-0.5 rounded">
                              #{e.voucher_no || e.bill_no}
                            </span>
                          )}
                          {e.supplier_bill_no && (
                            <span className="text-[11px] font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                              Bill #{e.supplier_bill_no}
                            </span>
                          )}
                          {e.is_order && (
                            <span className="text-[10px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground uppercase font-medium">
                              {e.payment_mode || "Bill"}
                            </span>
                          )}
                          {e.is_order && (
                            Number(e.due_amount || 0) === 0 ? (
                              <span className="text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold px-1.5 py-0.5 rounded">
                                Fully Paid
                              </span>
                            ) : Number(e.paid_amount || 0) > 0 ? (
                              <span className="text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded">
                                Partial
                              </span>
                            ) : (
                              <span className="text-[10px] bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 font-bold px-1.5 py-0.5 rounded">
                                Unpaid
                              </span>
                            )
                          )}
                        </div>

                        <div className="text-xs text-muted-foreground">
                          {format(new Date(e.created_at), "dd MMM yyyy, hh:mm a")}
                        </div>

                        {e.order_items && e.order_items.length > 0 ? (
                          <div className="mt-2 bg-secondary/40 border border-border/40 rounded-lg p-2.5 space-y-1.5 text-xs">
                            {e.order_items.map((it, idx) => (
                              <div key={idx} className="flex items-center justify-between text-foreground/90 gap-2">
                                <div className="flex items-center gap-1.5 truncate">
                                  <span className="text-[11px]">{type === "customer" ? "🛒" : "📦"}</span>
                                  <span className="font-semibold truncate">{it.product_name}</span>
                                </div>
                                <div className="shrink-0 text-muted-foreground font-mono text-[11px] flex items-center gap-2">
                                  <span>{fmtQty(it.qty)} {it.unit}</span>
                                  {it.price ? <span>@ {fmt(it.price)}</span> : null}
                                  <span className="font-bold text-foreground">{fmt(it.total ?? ((it.price || 0) * it.qty))}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : e.products ? (
                          <div className="text-xs font-medium text-foreground/90 flex items-center gap-1.5 mt-1">
                            {type === "customer" ? <ShoppingCart className="h-3.5 w-3.5 shrink-0 text-primary" /> : <span>📦</span>}
                            <span className="truncate">{e.products}</span>
                          </div>
                        ) : null}

                        {e.is_order && (
                          <div className="text-xs flex items-center gap-3 pt-0.5">
                            <span className="text-blue-600 dark:text-blue-400 font-medium">
                              Paid: {fmt(e.paid_amount ?? e.amount)}
                            </span>
                            {Number(e.due_amount || 0) > 0 ? (
                              <span className="text-orange-600 dark:text-orange-400 font-semibold">
                                Due: {fmt(e.due_amount!)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground text-[11px] font-normal">
                                (Fully Paid)
                              </span>
                            )}
                          </div>
                        )}

                        {e.note ? <div className="italic text-[11px] text-muted-foreground truncate">💬 {e.note}</div> : null}
                        {e.reconcile_info && (
                          <div className={`mt-2 p-2.5 rounded-r-xl border-l-4 text-xs space-y-0.5 border-y border-r ${
                            e.reconcile_type === "direct"
                              ? "border-l-emerald-500 bg-emerald-950/20 dark:bg-emerald-950/30 border-emerald-500/20"
                              : e.reconcile_type === "mixed"
                              ? "border-l-amber-500 bg-amber-950/20 dark:bg-amber-950/30 border-amber-500/20"
                              : "border-l-cyan-500 bg-cyan-950/20 dark:bg-cyan-950/30 border-cyan-500/20"
                          }`}>
                            <div className={`font-bold flex items-center gap-1.5 text-xs ${
                              e.reconcile_type === "direct"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : e.reconcile_type === "mixed"
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-cyan-600 dark:text-cyan-400"
                            }`}>
                              <span>
                                {e.reconcile_type === "direct"
                                  ? (lang === "NEP" ? "🧾 बिल भुक्तानी (Direct Settlement):" : "🧾 Direct Bill Settlement:")
                                  : e.reconcile_type === "mixed"
                                  ? (lang === "NEP" ? "🔄 भुक्तानी तथा स्वतः मिलान (Settlement & Allocation):" : "🔄 Settlement & Allocation:")
                                  : (lang === "NEP" ? "⚡ स्वतः मिलान (Auto-Reconciled / FIFO):" : "⚡ Auto-Reconciled:")}
                              </span>
                            </div>
                            <div className="italic text-[11px] text-foreground/90 font-normal leading-relaxed">
                              {e.reconcile_info}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                        <div className={`font-bold text-base ${!e.is_order
                          ? "text-blue-600 dark:text-blue-400"
                          : Number(e.due_amount || 0) > 0
                            ? "text-orange-600 dark:text-orange-500"
                            : "text-foreground"
                          }`}>
                          {fmt(e.amount)}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {e.is_order && Number(e.due_amount || 0) > 0 && (
                            <Button
                              size="sm"
                              className={`h-7 px-2.5 text-xs font-semibold text-white flex items-center gap-1 shadow-xs transition-colors ${
                                type === "customer"
                                  ? "bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700"
                                  : "bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-700"
                              }`}
                              onClick={(evt) => {
                                evt.stopPropagation();
                                handlePaySingleBill(e);
                              }}
                              title={type === "customer" ? `Receive remaining Rs. ${e.due_amount} for this bill` : `Pay remaining Rs. ${e.due_amount} for this bill`}
                            >
                              <Wallet className="h-3.5 w-3.5" />
                              <span>
                                {type === "customer"
                                  ? (lang === "NEP" ? "रकम लिने" : "Receive")
                                  : (lang === "NEP" ? "बिल तिर्ने" : "Pay Bill")}
                              </span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs flex items-center gap-1 hover:bg-primary/10 hover:text-primary transition-colors"
                            onClick={(evt) => {
                              evt.stopPropagation();
                              printSingleEntry(e);
                            }}
                            title={e.is_order ? "Print Bill" : "Print Payment Voucher"}
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>{e.is_order ? "Bill" : "Voucher"}</span>
                          </Button>
                          {e.is_order && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={type === "supplier" && e.has_returnable_stock === false}
                              className={`h-7 px-2 text-xs flex items-center gap-1 border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors ${
                                type === "supplier" && e.has_returnable_stock === false ? "opacity-50 cursor-not-allowed hover:bg-transparent border-dashed text-muted-foreground dark:text-muted-foreground" : ""
                              }`}
                              onClick={(evt) => {
                                evt.stopPropagation();
                                if (!selected) return;
                                if (type === "supplier" && e.has_returnable_stock === false) {
                                  toast.error(lang === "NEP" ? "यस बिलका सबै सामानहरू बिक्री भइसकेका छन् (स्टक उपलब्ध छैन)" : "All items in this bill are sold out (no stock available to return)");
                                  return;
                                }
                                navigate(`/accounting?tab=vouchers&action=return&type=debit_note&partyId=${selected.id}&partyName=${encodeURIComponent(selected.name)}&billId=${e.id}&billNo=${encodeURIComponent(e.bill_no || (e as any).voucher_no || e.id)}`);
                              }}
                              title={
                                type === "supplier" && e.has_returnable_stock === false
                                  ? (lang === "NEP" ? "सबै सामान बिक्री भइसकेको छ (स्टक उपलब्ध छैन)" : "All items sold out (No stock remaining to return)")
                                  : (lang === "NEP" ? "खरिद फिर्ता (Debit Note) भाउचर जारी गर्नुहोस्" : "Issue Purchase Return (Debit Note)")
                              }
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>{lang === "NEP" ? "फिर्ता" : "Return"}</span>
                              {type === "supplier" && e.has_returnable_stock === false && (
                                <span className="text-[9px] font-mono text-destructive dark:text-rose-400 font-bold ml-0.5">(0 Stock)</span>
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {displayedEntries.length === 0 && (
                    <div className="p-8 text-center text-muted-foreground text-sm">
                      {ledgerFilter === "pending" ? (
                        <div className="space-y-1">
                          <div className="text-base font-semibold text-foreground">🎉 कुनै बाँकी (Pending) बिल छैन!</div>
                          <p className="text-xs text-muted-foreground">सबै बिलहरूको हिसाब चुक्ता भइसकेको छ।</p>
                        </div>
                      ) : ledgerFilter === "settled" ? (
                        <div className="space-y-1">
                          <div className="text-base font-semibold text-foreground">कुनै चुक्ता (Settled) बिल फेला परेन</div>
                          <p className="text-xs text-muted-foreground">अहिलेसम्म कुनै पनि बिल पूर्ण चुक्ता भएको छैन।</p>
                        </div>
                      ) : (
                        "No entries yet"
                      )}
                    </div>
                  )}
                </div>
              </Card>
            </TabsContent>

            <TabsContent value="analysis">
              <Card className="shadow-card border-0">
                <div className="p-4 border-b font-display text-lg flex items-center gap-2">🛒 Sourced Items & Prices</div>
                <div className="divide-y">
                  {busyAnalysis ? (
                    <div className="p-8 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto text-primary" /></div>
                  ) : analysisItems.length > 0 ? (
                    analysisItems.map((item) => (
                      <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-base truncate">{item.name}</div>
                          <div className="text-sm text-muted-foreground mt-0.5">
                            Supplier Price: <strong className="text-foreground">{fmt(item.supplierPrice)}</strong> /{item.unit}
                          </div>
                          {item.globalMin !== item.globalMax && (
                            <div className="text-xs text-muted-foreground mt-1">
                              Market Range: {fmt(item.globalMin)} - {fmt(item.globalMax)}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {item.status === "only" && <span className="px-2 py-1 bg-blue-100 text-blue-700 text-[11px] font-bold uppercase rounded tracking-wide border border-blue-200">Sole Supplier</span>}
                          {item.status === "cheapest" && <span className="px-2 py-1 bg-green-100 text-green-700 text-[11px] font-bold uppercase rounded tracking-wide border border-green-200">Cheapest</span>}
                          {item.status === "expensive" && <span className="px-2 py-1 bg-red-100 text-red-700 text-[11px] font-bold uppercase rounded tracking-wide border border-red-200">Expensive</span>}
                          {item.status === "average" && <span className="px-2 py-1 bg-gray-100 text-gray-700 text-[11px] font-bold uppercase rounded tracking-wide border border-gray-200">Average</span>}

                          <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => window.open(`https://www.google.com/search?q=${encodeURIComponent(item.name)}&tbm=shop`, "_blank")}>
                            Web Search
                          </Button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-6 text-center text-muted-foreground text-sm">No items purchased from this supplier yet.</div>
                  )}
                </div>
              </Card>
            </TabsContent>
          </Tabs>
        ) : (
          <Card className="shadow-card border-0">
            {renderLedgerHeader()}
            <div className="divide-y">
              {displayedEntries.map((e) => (
                <div key={e.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-secondary/20 transition-colors">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold capitalize text-foreground">{e.title}</span>
                      {e.bill_no && (
                        <span className="font-mono text-xs font-bold text-primary bg-primary/10 border border-primary/20 px-1.5 py-0.5 rounded">
                          #{e.bill_no}
                        </span>
                      )}
                      {e.is_order && (
                        <span className="text-[10px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground uppercase font-medium">
                          {e.payment_mode || "Bill"}
                        </span>
                      )}
                      {e.is_order && (
                        Number(e.due_amount || 0) === 0 ? (
                          <span className="text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold px-1.5 py-0.5 rounded">
                            Fully Paid
                          </span>
                        ) : Number(e.paid_amount || 0) > 0 ? (
                          <span className="text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded">
                            Partial
                          </span>
                        ) : (
                          <span className="text-[10px] bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 font-bold px-1.5 py-0.5 rounded">
                            Unpaid
                          </span>
                        )
                      )}
                    </div>

                    <div className="text-xs text-muted-foreground">
                      {format(new Date(e.created_at), "dd MMM yyyy, hh:mm a")}
                    </div>

                    {e.order_items && e.order_items.length > 0 ? (
                      <div className="mt-2 bg-secondary/40 border border-border/40 rounded-lg p-2.5 space-y-1.5 text-xs">
                        {e.order_items.map((it, idx) => (
                          <div key={idx} className="flex items-center justify-between text-foreground/90 gap-2">
                            <div className="flex items-center gap-1.5 truncate">
                              <span className="text-[11px]">{type === "customer" ? "🛒" : "📦"}</span>
                              <span className="font-semibold truncate">{it.product_name}</span>
                            </div>
                            <div className="shrink-0 text-muted-foreground font-mono text-[11px] flex items-center gap-2">
                              <span>{fmtQty(it.qty)} {it.unit}</span>
                              {it.price ? <span>@ {fmt(it.price)}</span> : null}
                              <span className="font-bold text-foreground">{fmt(it.total ?? ((it.price || 0) * it.qty))}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : e.products ? (
                      <div className="text-xs font-medium text-foreground/90 flex items-center gap-1.5 mt-1">
                        {type === "customer" ? <ShoppingCart className="h-3.5 w-3.5 shrink-0 text-primary" /> : <span>📦</span>}
                        <span className="truncate">{e.products}</span>
                      </div>
                    ) : null}

                    {e.is_order && (
                      <div className="text-xs flex items-center gap-3 pt-0.5">
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          Paid: {fmt(e.paid_amount ?? e.amount)}
                        </span>
                        {Number(e.due_amount || 0) > 0 ? (
                          <span className="text-orange-600 dark:text-orange-400 font-semibold">
                            Due: {fmt(e.due_amount!)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-[11px] font-normal">
                            (Fully Paid)
                          </span>
                        )}
                      </div>
                    )}

                    {e.note ? <div className="italic text-[11px] text-muted-foreground truncate">💬 {e.note}</div> : null}
                    {e.reconcile_info && (
                      <div className={`mt-2 p-2.5 rounded-r-xl border-l-4 text-xs space-y-0.5 border-y border-r ${
                        e.reconcile_type === "direct"
                          ? "border-l-emerald-500 bg-emerald-950/20 dark:bg-emerald-950/30 border-emerald-500/20"
                          : e.reconcile_type === "mixed"
                          ? "border-l-amber-500 bg-amber-950/20 dark:bg-amber-950/30 border-amber-500/20"
                          : "border-l-cyan-500 bg-cyan-950/20 dark:bg-cyan-950/30 border-cyan-500/20"
                      }`}>
                        <div className={`font-bold flex items-center gap-1.5 text-xs ${
                          e.reconcile_type === "direct"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : e.reconcile_type === "mixed"
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-cyan-600 dark:text-cyan-400"
                        }`}>
                          <span>
                            {e.reconcile_type === "direct"
                              ? (lang === "NEP" ? "🧾 बिल भुक्तानी (Direct Settlement):" : "🧾 Direct Bill Settlement:")
                              : e.reconcile_type === "mixed"
                              ? (lang === "NEP" ? "🔄 भुक्तानी तथा स्वतः मिलान (Settlement & Allocation):" : "🔄 Settlement & Allocation:")
                              : (lang === "NEP" ? "⚡ स्वतः मिलान (Auto-Reconciled / FIFO):" : "⚡ Auto-Reconciled:")}
                          </span>
                        </div>
                        <div className="italic text-[11px] text-foreground/90 font-normal leading-relaxed">
                          {e.reconcile_info}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                    <div className={`font-bold text-base ${!e.is_order
                      ? "text-emerald-600 dark:text-emerald-400"
                      : Number(e.due_amount || 0) > 0
                        ? "text-orange-600 dark:text-orange-500"
                        : "text-foreground"
                      }`}>
                      {fmt(e.amount)}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {e.is_order && Number(e.due_amount || 0) > 0 && (
                        <Button
                          size="sm"
                          className="h-7 px-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 shadow-xs"
                          onClick={(evt) => {
                            evt.stopPropagation();
                            handlePaySingleBill(e);
                          }}
                        >
                          <Wallet className="h-3.5 w-3.5" />
                          <span>Receive</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs flex items-center gap-1 hover:bg-primary/10 hover:text-primary transition-colors"
                        onClick={(evt) => {
                          evt.stopPropagation();
                          printSingleEntry(e);
                        }}
                        title={e.is_order ? "Print Bill" : "Print Payment Receipt"}
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{e.is_order ? "Bill" : "Receipt"}</span>
                      </Button>
                      {e.is_order && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs flex items-center gap-1 border-cyan-500/40 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 transition-colors"
                          onClick={(evt) => {
                            evt.stopPropagation();
                            if (!selected) return;
                            navigate(`/accounting?tab=vouchers&action=return&type=credit_note&partyId=${selected.id}&partyName=${encodeURIComponent(selected.name)}&billId=${e.id}&billNo=${encodeURIComponent(e.bill_no || e.id)}`);
                          }}
                          title={lang === "NEP" ? "बिक्री फिर्ता (Credit Note) भाउचर जारी गर्नुहोस्" : "Issue Sales Return (Credit Note)"}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{lang === "NEP" ? "फिर्ता" : "Return"}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {displayedEntries.length === 0 && (
                <div className="p-8 text-center text-muted-foreground text-sm">
                  {ledgerFilter === "pending" ? (
                    <div className="space-y-1">
                      <div className="text-base font-semibold text-foreground">🎉 कुनै बाँकी (Pending) बिल छैन!</div>
                      <p className="text-xs text-muted-foreground">सबै बिलहरूको हिसाब चुक्ता भइसकेको छ।</p>
                    </div>
                  ) : ledgerFilter === "settled" ? (
                    <div className="space-y-1">
                      <div className="text-base font-semibold text-foreground">कुनै चुक्ता (Settled) बिल फेला परेन</div>
                      <p className="text-xs text-muted-foreground">अहिलेसम्म कुनै पनि बिल पूर्ण चुक्ता भएको छैन।</p>
                    </div>
                  ) : (
                    "No entries yet"
                  )}
                </div>
              )}
            </div>
          </Card>
        )}

        {renderPaymentDialog()}
        {renderEditDialog()}
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 md:p-8 max-w-5xl mx-auto space-y-4 pb-20">
      <PageHeader title={labelPlural} subtitle={`Manage ${type} accounts and ${dueLabel.toLowerCase()}`} actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button className="bg-gradient-primary text-primary-foreground"><Plus className="h-4 w-4 mr-1" />Add</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New {type}</DialogTitle>
              <DialogDescription>
                Enter the contact details for this {type}.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div><Label>Name *</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full Name" /></div>
              <div><Label>Phone (Optional)</Label><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile Number" /></div>
              <div className="grid grid-cols-2 gap-3">
                {(type === "supplier" || shopInfo?.is_vat_registered) && (
                  <div>
                    <Label>PAN No. (Optional{type === "customer" ? " · B2B" : ""})</Label>
                    <Input
                      placeholder="९-अङ्कको PAN"
                      maxLength={9}
                      value={pan}
                      onChange={(e) => setPan(e.target.value.replace(/\D/g, '').slice(0, 9))}
                    />
                  </div>
                )}
                <div className={(type === "customer" && !shopInfo?.is_vat_registered) ? "col-span-2" : ""}>
                  <Label>Address (Optional)</Label>
                  <Input
                    placeholder="Location / City"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Opening Balance</Label>
                  <Input type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} placeholder="0" />
                </div>
                <div>
                  <Label>Balance Type</Label>
                  <Select value={balanceType} onValueChange={(val: any) => setBalanceType(val)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {type === "customer" ? (
                        <>
                          <SelectItem value="receivable">To Receive (Overdue)</SelectItem>
                          <SelectItem value="payable">To Give (Advance)</SelectItem>
                        </>
                      ) : (
                        <>
                          <SelectItem value="payable">To Give (Overdue)</SelectItem>
                          <SelectItem value="receivable">To Receive (Advance)</SelectItem>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button onClick={add} disabled={busyAdd} className="w-full bg-gradient-primary text-primary-foreground">
                {busyAdd ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Saving...
                  </>
                ) : (
                  "Save"
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      } />

      <div className="relative max-w-sm mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          className="pl-9 bg-card border-border text-sm"
          placeholder={`Search ${type === "customer" ? "customers" : "suppliers"} by name or phone...`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        {filtered.map((p) => (
          <Card key={p.id} className="p-3.5 sm:p-4 shadow-card border border-transparent cursor-pointer hover:shadow-elegant hover:-translate-y-1 hover:border-primary/40 transition-all duration-300 outline-none group overflow-hidden" onClick={() => openLedger(p)}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <PartyAvatarRing name={p.name} balance={p.balance} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="font-display text-base sm:text-lg truncate leading-tight" title={p.name}>{p.name}</div>
                  {p.phone && <div className="text-xs text-muted-foreground truncate mt-0.5">{p.phone}</div>}
                </div>
              </div>
              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                <div
                  className="flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-secondary/80 border border-border/50 text-[11px] sm:text-xs font-semibold text-muted-foreground select-none transition-colors hover:text-foreground hover:bg-secondary"
                  title={type === "customer" ? `${p.txCount || 0} वटा बिक्री / अर्डर (Total Orders)` : `${p.txCount || 0} वटा खरिद बिल (Total Purchase Bills)`}
                >
                  {type === "customer" ? (
                    <ShoppingCart className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-primary" />
                  ) : (
                    <Receipt className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-primary" />
                  )}
                  <span>{p.txCount || 0}</span>
                </div>
                <Button size="icon" variant="ghost" className="h-8 w-8 active:scale-95" onClick={(e) => {
                  e.stopPropagation();
                  openLedger(p).then(() => {
                    openPaymentModal();
                  });
                }}>
                  <Wallet className="h-4 w-4 text-primary" />
                </Button>
                <Button size="icon" variant="ghost" className="h-8 w-8 active:scale-95 text-destructive hover:text-destructive" onClick={(e) => { e.stopPropagation(); remove(p.id); }}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between bg-secondary/80 rounded-lg px-3 py-2">
              <span className="text-xs text-muted-foreground font-medium shrink-0">
                {Number(p.balance) > 0 ? dueLabel : Number(p.balance) < 0 ? "Advance" : "Settled"}
              </span>
              <span className={`font-bold text-xs sm:text-sm truncate ml-2 text-right ${Number(p.balance) > 0 ? "text-orange-600 dark:text-orange-400" : Number(p.balance) < 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
                {Number(p.balance) === 0 ? "Rs. 0" : fmt(Math.abs(Number(p.balance)))}
              </span>
            </div>
          </Card>
        ))}

        {renderPaymentDialog()}
        {renderEditDialog()}

        {items.length === 0 ? (
          <div className="col-span-full text-center text-muted-foreground py-12">No {type}s yet. Click + Add to add one.</div>
        ) : filtered.length === 0 ? (
          <div className="col-span-full text-center text-muted-foreground py-12">No {type}s found matching "{search}"</div>
        ) : null}
      </div>
    </div>
  );
};
