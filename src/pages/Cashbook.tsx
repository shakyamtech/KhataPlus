import { useEffect, useState, useMemo } from "react";
import { db } from "@/lib/firebase";
import { collection, doc, query, where, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, increment, orderBy, limit } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmt } from "@/lib/format";
import { Plus, ArrowDownCircle, ArrowUpCircle, Wallet, Trash2, Printer, Loader2, Search, Smartphone, Building2, Banknote } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { printHTML, escapeHtml } from "@/lib/print";
import { getShopInfo } from "@/lib/shop";
import { isDateLocked, getLockedPeriodMessage } from "@/lib/periodLock";
import { format, subDays } from "date-fns";
import { useLanguage } from "@/contexts/LanguageContext";
import { CustomDatePicker } from "@/components/CustomDatePicker";
import { formatNepaliDate } from "@/lib/fiscalYear";
import { PaymentMethodIcon } from "@/components/PaymentMethodIcon";
import { cn } from "@/lib/utils";
import { deleteVoucher, createCashbookVoucher, syncUnsyncedCashTransactions } from "@/lib/accounting";

const inCategories = [
  "sale",
  "customer_payment",
  "opening",
  "capital",
  "loan",
  "other"
];

const outCategories = [
  "purchase",
  "expense",
  "salary",
  "rent",
  "electricity",
  "maintenance",
  "fixed_asset",
  "loan_repayment",
  "supplier_payment",
  "payment",
  "personal",
  "other"
];

const categoryLabel: Record<string, string> = {
  opening: "Opening Balance (सुरुवाती मौज्दात)",
  capital: "Owner's Investment (साहुको थप लगानी)",
  loan: "Bank / Personal Loan (ऋण लिएको)",
  fixed_asset: "Fixed Asset (सम्पत्ति खरिद: गाडी, फर्निचर, मेसिन)",
  loan_repayment: "Loan Repayment (ऋण भुक्तानी)",
  personal: "Owner's Personal / Drawings (व्यक्तिगत खर्च)"
};

const getCategoryLabel = (c: string) =>
  categoryLabel[c] ?? c.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());

const Cashbook = () => {
  const { user } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState(""); const [note, setNote] = useState("");
  const [category, setCategory] = useState("");
  const [partyId, setPartyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "in" | "out">("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest">("newest");
  const [entryDate, setEntryDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const { lang, t } = useLanguage();
  const [salesDetails, setSalesDetails] = useState<Record<string, { customer: string; products: string; mode: string }>>({});
  const [purchaseDetails, setPurchaseDetails] = useState<Record<string, { supplier: string; products: string; mode: string }>>({});
  const [paymentFilter, setPaymentFilter] = useState<"all" | "cash" | "esewa" | "khalti" | "bank">("all");
  const [paymentMode, setPaymentMode] = useState<string>("cash");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null);
  const [confirmDeleteRow, setConfirmDeleteRow] = useState<any | null>(null);

  // Custom Categories
  interface CustomCategory {
    id: string;
    name: string;
    group?: "expense" | "income" | "fixed_asset" | "loan" | "capital" | "drawings";
    direction?: "in" | "out";
  }
  const [customCategories, setCustomCategories] = useState<CustomCategory[]>([]);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatGroup, setNewCatGroup] = useState<string>("expense");
  const [savingCat, setSavingCat] = useState(false);
  const [syncingToDaybook, setSyncingToDaybook] = useState(false);

  const unsyncedCount = useMemo(() => {
    return rows.filter((r) => {
      if (r.voucher_id || r.reference_id) return false;
      const cat = (r.category || "").toLowerCase();
      if (["sale", "sales", "purchase", "purchases", "voucher_payment", "voucher_receipt", "contra_bank_deposit", "contra_bank_withdrawal"].includes(cat)) return false;
      return true;
    }).length;
  }, [rows]);

  const handleSyncToDaybook = async () => {
    if (!user || unsyncedCount === 0 || syncingToDaybook) return;
    setSyncingToDaybook(true);
    const toastId = toast.loading(lang === "NEP" ? "रोकड किताबबाट Daybook भाउचर सिङ्क हुँदैछ..." : "Syncing Cashbook to Daybook vouchers...");
    try {
      const res = await syncUnsyncedCashTransactions(user.uid);
      toast.success(
        lang === "NEP"
          ? `${res.syncedCount} वटा पुराना कारोबारको Daybook भाउचर सफलतापूर्वक बन्यो!`
          : `Successfully synced ${res.syncedCount} past entries to Daybook!`,
        { id: toastId }
      );
      await load();
    } catch (err: any) {
      toast.error(err.message || "Sync failed", { id: toastId });
    } finally {
      setSyncingToDaybook(false);
    }
  };

  const load = async () => {
    if (!user) return;
    try {
      const txQ = query(collection(db, "cash_transactions"), where("user_id", "==", user.uid), orderBy("created_at", "desc"));
      const custQ = query(collection(db, "customers"), where("user_id", "==", user.uid));
      const suppQ = query(collection(db, "suppliers"), where("user_id", "==", user.uid));
      const salesQ = query(collection(db, "sales"), where("user_id", "==", user.uid), orderBy("created_at", "desc"), limit(200));
      const purQ = query(collection(db, "purchases"), where("user_id", "==", user.uid), orderBy("created_at", "desc"), limit(200));
      const ledgerQ = query(collection(db, "ledger_entries"), where("user_id", "==", user.uid));
      const catQ = query(collection(db, "cash_categories"), where("user_id", "==", user.uid));
      const vQ = query(collection(db, "vouchers"), where("user_id", "==", user.uid));

      const accQ = query(collection(db, "accounts"), where("user_id", "==", user.uid));
      
      const [txSnap, cSnap, sSnap, salesSnap, purSnap, lSnap, catSnap, vSnap, accSnap] = await Promise.all([
        getDocs(txQ), getDocs(custQ), getDocs(suppQ), getDocs(salesQ), getDocs(purQ), getDocs(ledgerQ), getDocs(catQ), getDocs(vQ), getDocs(accQ)
      ]);

      let tx = txSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const cust = cSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const supp = sSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const salesData = salesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const purchasesData = purSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const ledger = lSnap.docs.map(d => d.data());
      const loadedCats = catSnap.docs.map(d => ({ id: d.id, ...d.data() } as CustomCategory));
      const vouchersData = vSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
      const accountsData = accSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
      const accMap = new Map<string, any>(accountsData.map(a => [a.id, a]));

      const getLiquidMode = (accId?: string, accName?: string, fallbackContra?: "bank" | "cash"): "cash" | "bank" | "esewa" | "khalti" | null => {
        if (accId && accMap.has(accId)) {
          const a = accMap.get(accId);
          if (a?.group === "bank_accounts") return "bank";
          if (a?.group === "cash") return "cash";
        }
        const str = `${accName || ""} ${accId || ""}`.toLowerCase();
        if (
          str.includes("loan") || str.includes("ऋण") ||
          str.includes("advance") || str.includes("पेस्की") || str.includes("सापटी") ||
          str.includes("charges") || str.includes("शुल्क") ||
          str.includes("interest") || str.includes("ब्याज") ||
          str.includes("discount") || str.includes("छुट") ||
          str.includes("salary") || str.includes("तलब") ||
          str.includes("rent") || str.includes("भाडा")
        ) {
          return null;
        }
        if (str.includes("esewa") || str.includes("ईसेवा")) return "esewa";
        if (str.includes("khalti") || str.includes("खल्ती")) return "khalti";
        if (str.includes("bank") || str.includes("बैंक") || str.includes("nabil") || str.includes("nic") || str.includes("prabhu") || str.includes("nmb") || str.includes("sanima") || str.includes("siddhartha") || str.includes("global") || str.includes("kumari") || str.includes("everest") || str.includes("prime") || str.includes("machhapuchchhre") || str.includes("himalayan") || str.includes("sbi") || str.includes("citizens") || str.includes("rbb") || str.includes("rastriya") || str.includes("agriculture") || str.includes("laxmi") || str.includes("standard")) return "bank";
        if (str.includes("cash") || str.includes("नगद") || str.includes("गल्ला")) return "cash";
        return fallbackContra || null;
      };

      const missingTxBatch = writeBatch(db);
      let missingCount = 0;

      // Clean up any duplicate voucher_payment / voucher_receipt rows that were previously
      // auto-created for a voucher already linked via supplier_payment / customer_payment.voucher_id
      const linkedPartyVoucherIds = new Set(
        tx
          .filter((t: any) => t.voucher_id && (t.category === "supplier_payment" || t.category === "customer_payment"))
          .map((t: any) => t.voucher_id)
      );
      if (linkedPartyVoucherIds.size > 0) {
        const dupIds = new Set<string>();
        tx.forEach((t: any) => {
          if (
            (t.category === "voucher_payment" || t.category === "voucher_receipt") &&
            t.reference_id &&
            linkedPartyVoucherIds.has(t.reference_id)
          ) {
            dupIds.add(t.id);
            missingTxBatch.delete(doc(db, "cash_transactions", t.id));
            missingCount++;
          }
        });
        if (dupIds.size > 0) {
          tx = tx.filter((t: any) => !dupIds.has(t.id));
        }
      }

      const hasVoucherCashTx = (v: any, mode: string, dir: "in" | "out", amt: number) =>
        tx.some((t: any) => {
          const modeMatches = t.payment_mode === mode || (mode === "cash" && (!t.payment_mode || t.payment_mode === "cash"));
          if (!modeMatches || t.direction !== dir) return false;
          if (t.reference_id === v.id || t.voucher_id === v.id) return true;
          if (v.voucher_no && t.note && t.note.includes(v.voucher_no) && Number(t.amount) === amt) return true;
          return false;
        });

      vouchersData.forEach((v: any) => {
        if (v.entries && Array.isArray(v.entries) && v.entries.length > 0) {
          v.entries.forEach((e: any) => {
            const mode = getLiquidMode(e.account_id, e.account_name);
            if (!mode || !Number(e.amount)) return;
            const dir = e.type === "debit" ? "in" : "out";
            const exists = hasVoucherCashTx(v, mode, dir, Number(e.amount));
            if (!exists) {
              const cat = v.voucher_type === "contra"
                ? (mode === "bank" ? "contra_bank_deposit" : "contra_bank_withdrawal")
                : (dir === "in" ? "voucher_receipt" : "voucher_payment");
              const newRef = doc(collection(db, "cash_transactions"));
              const item = {
                id: newRef.id,
                user_id: user.uid,
                direction: dir,
                amount: Number(e.amount),
                category: cat,
                payment_mode: mode,
                note: `${v.voucher_no || ""}: ${v.narration || "Voucher Entry"}`.trim(),
                reference_id: v.id,
                bank_account_id: mode === "bank" ? (e.account_id || null) : null,
                bank_account_name: mode === "bank" ? (e.account_name || null) : null,
                created_at: v.created_at || v.date || new Date().toISOString()
              };
              missingTxBatch.set(newRef, item);
              tx.push(item);
              missingCount++;
            }
          });
        } else {
          const debMode = getLiquidMode(v.debit_account_id, v.debit_account_name, v.voucher_type === "contra" ? "bank" : undefined);
          const credMode = getLiquidMode(v.credit_account_id, v.credit_account_name, v.voucher_type === "contra" ? "cash" : undefined);
          const amt = Number(v.amount || 0);
          if (debMode && amt > 0) {
            const exists = hasVoucherCashTx(v, debMode, "in", amt);
            if (!exists) {
              const cat = v.voucher_type === "contra"
                ? (debMode === "bank" ? "contra_bank_deposit" : "contra_bank_withdrawal")
                : "voucher_receipt";
              const newRef = doc(collection(db, "cash_transactions"));
              const item = {
                id: newRef.id,
                user_id: user.uid,
                direction: "in",
                amount: amt,
                category: cat,
                payment_mode: debMode,
                note: `${v.voucher_no || ""}: ${v.narration || "Voucher Entry"}`.trim(),
                reference_id: v.id,
                bank_account_id: debMode === "bank" ? (v.debit_account_id || null) : null,
                bank_account_name: debMode === "bank" ? (v.debit_account_name || null) : null,
                created_at: v.created_at || v.date || new Date().toISOString()
              };
              missingTxBatch.set(newRef, item);
              tx.push(item);
              missingCount++;
            }
          }
          if (credMode && amt > 0) {
            const exists = hasVoucherCashTx(v, credMode, "out", amt);
            if (!exists) {
              const cat = v.voucher_type === "contra"
                ? (credMode === "cash" ? "contra_bank_deposit" : "contra_bank_withdrawal")
                : "voucher_payment";
              const newRef = doc(collection(db, "cash_transactions"));
              const item = {
                id: newRef.id,
                user_id: user.uid,
                direction: "out",
                amount: amt,
                category: cat,
                payment_mode: credMode,
                note: `${v.voucher_no || ""}: ${v.narration || "Voucher Entry"}`.trim(),
                reference_id: v.id,
                bank_account_id: credMode === "bank" ? (v.credit_account_id || null) : null,
                bank_account_name: credMode === "bank" ? (v.credit_account_name || null) : null,
                created_at: v.created_at || v.date || new Date().toISOString()
              };
              missingTxBatch.set(newRef, item);
              tx.push(item);
              missingCount++;
            }
          }
        }
      });

      if (missingCount > 0) {
        missingTxBatch.commit().catch(e => console.error("Error auto-syncing missing voucher cash transactions:", e));
      }

      setRows(tx);
      setCustomCategories(loadedCats);

      const calcBalance = (partyId: string) => {
        const partyEntries = ledger.filter((e: any) => e.party_id === partyId);
        const bal = partyEntries.reduce((acc: number, e: any) => {
          const isDebt = ["sale", "purchase", "debit", "credit"].includes(e.entry_type);
          const isPayment = ["payment_in", "payment_out", "payment", "credit_note", "debit_note"].includes(e.entry_type);
          if (isDebt) return acc + Number(e.amount);
          if (isPayment) return acc - Number(e.amount);
          return acc;
        }, 0);
        return Math.round(bal * 100) / 100;
      };

      setCustomers(cust.map((c: any) => ({ ...c, balance: calcBalance(c.id) })).sort((a: any, b: any) => a.name.localeCompare(b.name)));
      setSuppliers(supp.map((s: any) => ({ ...s, balance: calcBalance(s.id) })).sort((a: any, b: any) => a.name.localeCompare(b.name)));

      const custMap = new Map(cust.map((c: any) => [c.id, c.name]));
      const suppMap = new Map(supp.map((s: any) => [s.id, s.name]));

      const salesMap: Record<string, { customer: string; products: string; mode: string }> = {};
      salesData.forEach((s: any) => {
        const custName = s.customer_id ? custMap.get(s.customer_id) : "Walk-in";
        salesMap[s.id] = { customer: custName || "Unknown", products: "", mode: s.payment_mode || "cash" };
      });

      const txSaleIds = tx.filter((t: any) => (t.category === "sale" || t.category === "sales") && t.reference_id).map((t: any) => t.reference_id);
      const chunks = [];
      for (let i = 0; i < txSaleIds.length; i += 10) chunks.push(txSaleIds.slice(i, i + 10));
      for (const chunk of chunks) {
        if (chunk.length > 0) {
          const chunkQ = query(collection(db, "sale_items"), where("sale_id", "in", chunk));
          const chunkSnap = await getDocs(chunkQ);
          chunkSnap.docs.forEach(d => {
            const data = d.data();
            if (salesMap[data.sale_id]) {
              salesMap[data.sale_id].products += (salesMap[data.sale_id].products ? ", " : "") + `${data.product_name} ×${data.qty}`;
            }
          });
        }
      }
      setSalesDetails(salesMap);

      const purchasesMap: Record<string, { supplier: string; products: string; mode: string }> = {};
      purchasesData.forEach((p: any) => {
        const suppName = p.supplier_id ? suppMap.get(p.supplier_id) : "Unknown Supplier";
        purchasesMap[p.id] = { supplier: suppName || "Unknown Supplier", products: "", mode: p.payment_mode || "cash" };
      });

      const txPurIds = tx.filter((t: any) => (t.category === "purchase" || t.category === "purchases") && t.reference_id).map((t: any) => t.reference_id);
      const purChunks = [];
      for (let i = 0; i < txPurIds.length; i += 10) purChunks.push(txPurIds.slice(i, i + 10));
      for (const chunk of purChunks) {
        if (chunk.length > 0) {
          const chunkQ = query(collection(db, "purchase_items"), where("purchase_id", "in", chunk));
          const chunkSnap = await getDocs(chunkQ);
          chunkSnap.docs.forEach(d => {
            const data = d.data();
            if (purchasesMap[data.purchase_id]) {
              purchasesMap[data.purchase_id].products += (purchasesMap[data.purchase_id].products ? ", " : "") + `${data.product_name} ×${data.qty}`;
            }
          });
        }
      }
      setPurchaseDetails(purchasesMap);
    } catch (e: any) {
      console.error(e);
      toast.error(e.message);
    }
  };
  useEffect(() => { if (user) load(); }, [user]);

  const dateFilteredRows = rows.filter((r) => {
    if (startDate) {
      const [y, m, d] = startDate.split("-").map(Number);
      const start = new Date(y, m - 1, d, 0, 0, 0, 0);
      const rowDate = r.created_at ? new Date(r.created_at) : new Date();
      if (rowDate < start) return false;
    }
    if (endDate) {
      const [y, m, d] = endDate.split("-").map(Number);
      const end = new Date(y, m - 1, d, 23, 59, 59, 999);
      const rowDate = r.created_at ? new Date(r.created_at) : new Date();
      if (rowDate > end) return false;
    }
    return true;
  });

  const balance = Math.round(dateFilteredRows.reduce((s, r) => s + (r.direction === "in" ? Number(r.amount) : -Number(r.amount)), 0) * 100) / 100;
  const totalIn = Math.round(dateFilteredRows.filter((r) => r.direction === "in").reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;
  const totalOut = Math.round(dateFilteredRows.filter((r) => r.direction === "out").reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;

  const getRowPaymentMode = (r: any): "cash" | "esewa" | "khalti" | "bank" => {
    const rawMode = r.payment_mode ||
      ((r.category === "sale" || r.category === "sales") && r.reference_id && salesDetails[r.reference_id]?.mode) ||
      ((r.category === "purchase" || r.category === "purchases") && r.reference_id && purchaseDetails[r.reference_id]?.mode) ||
      "cash";
    const mode = String(rawMode).toLowerCase();
    if (mode === "esewa") return "esewa";
    if (mode === "khalti") return "khalti";
    if (mode === "bank") return "bank";
    return "cash";
  };

  const paymentModes = ["cash", "esewa", "khalti", "bank"] as const;
  const paymentModeTotals = paymentModes.reduce((acc, mode) => {
    const modeRows = dateFilteredRows.filter(r => getRowPaymentMode(r) === mode);
    acc[mode] = {
      in: Math.round(modeRows.filter(r => r.direction === "in").reduce((s, r) => s + Number(r.amount), 0) * 100) / 100,
      out: Math.round(modeRows.filter(r => r.direction === "out").reduce((s, r) => s + Number(r.amount), 0) * 100) / 100,
      count: modeRows.length,
    };
    return acc;
  }, {} as Record<string, { in: number; out: number; count: number }>);

  // Channel net balances
  const channelBalances = useMemo(() => {
    const getNet = (mode: string) => {
      const t = paymentModeTotals[mode as keyof typeof paymentModeTotals];
      return t ? Math.round((t.in - t.out) * 100) / 100 : 0;
    };
    const cash = getNet("cash");
    const esewa = getNet("esewa");
    const khalti = getNet("khalti");
    const bank = getNet("bank");
    const liquidTotal = Math.round((cash + esewa + khalti + bank) * 100) / 100;
    return { cash, esewa, khalti, bank, liquidTotal };
  }, [paymentModeTotals]);

  // Active filter summary amounts for top cards
  const activeSummary = useMemo(() => {
    if (paymentFilter === "all") {
      const liquidIn = Math.round(
        (["cash", "esewa", "khalti", "bank"] as const).reduce((s, m) => s + (paymentModeTotals[m]?.in || 0), 0) * 100
      ) / 100;
      const liquidOut = Math.round(
        (["cash", "esewa", "khalti", "bank"] as const).reduce((s, m) => s + (paymentModeTotals[m]?.out || 0), 0) * 100
      ) / 100;
      return {
        labelIn: lang === "NEP" ? "कुल आम्दानी (Total In)" : "Total In",
        labelOut: lang === "NEP" ? "कुल खर्च (Total Out)" : "Total Out",
        labelBal: lang === "NEP" ? "कुल मौज्दात (Liquid Funds)" : "Total Balance",
        totalIn: liquidIn,
        totalOut: liquidOut,
        balance: channelBalances.liquidTotal,
      };
    }

    const t = paymentModeTotals[paymentFilter as keyof typeof paymentModeTotals] || { in: 0, out: 0, count: 0 };
    const net = Math.round((t.in - t.out) * 100) / 100;

    const labels: Record<string, { inNp: string; inEn: string; outNp: string; outEn: string; balNp: string; balEn: string }> = {
      cash: {
        inNp: "नगद आम्दानी (Cash In)",
        inEn: "Cash In",
        outNp: "नगद खर्च (Cash Out)",
        outEn: "Cash Out",
        balNp: "गल्ला मौज्दात (Drawer Cash)",
        balEn: "Cash Balance"
      },
      esewa: {
        inNp: "eSewa आम्दानी (In)",
        inEn: "eSewa In",
        outNp: "eSewa भुक्तानी (Out)",
        outEn: "eSewa Out",
        balNp: "eSewa मौज्दात (Balance)",
        balEn: "eSewa Balance"
      },
      khalti: {
        inNp: "Khalti आम्दानी (In)",
        inEn: "Khalti In",
        outNp: "Khalti भुक्तानी (Out)",
        outEn: "Khalti Out",
        balNp: "Khalti मौज्दात (Balance)",
        balEn: "Khalti Balance"
      },
      bank: {
        inNp: "बैंक आम्दानी (Bank In)",
        inEn: "Bank In",
        outNp: "बैंक भुक्तानी (Bank Out)",
        outEn: "Bank Out",
        balNp: "बैंक मौज्दात (Bank Balance)",
        balEn: "Bank Balance"
      }
    };

    const l = labels[paymentFilter] || {
      inNp: "Inflow",
      inEn: "Inflow",
      outNp: "Outflow",
      outEn: "Outflow",
      balNp: "Balance",
      balEn: "Balance"
    };

    return {
      labelIn: lang === "NEP" ? l.inNp : l.inEn,
      labelOut: lang === "NEP" ? l.outNp : l.outEn,
      labelBal: lang === "NEP" ? l.balNp : l.balEn,
      totalIn: t.in,
      totalOut: t.out,
      balance: net,
    };
  }, [paymentFilter, paymentModeTotals, channelBalances, lang]);

  const runningBalances = useMemo(() => {
    const chrono = [...rows].sort((a, b) => {
      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return dateA - dateB;
    });

    let cumulative = 0;
    const map = new Map<string, number>();
    chrono.forEach((r) => {
      const amt = Number(r.amount) || 0;
      if (r.direction === "in") {
        cumulative += amt;
      } else {
        cumulative -= amt;
      }
      map.set(r.id, Math.round(cumulative * 100) / 100);
    });
    return map;
  }, [rows]);

  const filtered = dateFilteredRows
    .filter((r) => filter === "all" || r.direction === filter)
    .filter((r) => paymentFilter === "all" || getRowPaymentMode(r) === paymentFilter)
    .filter((r) => {
      const q = search.toLowerCase().trim();
      if (!q) return true;
      const sDetail = (r.category === "sale" || r.category === "sales") && r.reference_id ? salesDetails[r.reference_id] : null;
      const pDetail = (r.category === "purchase" || r.category === "purchases") && r.reference_id ? purchaseDetails[r.reference_id] : null;

      const party = (sDetail ? sDetail.customer : pDetail ? pDetail.supplier : r.party_name || "").toLowerCase();
      const category = (r.category || "").toLowerCase();
      const note = (r.note || "").toLowerCase();
      const products = (sDetail?.products || pDetail?.products || "").toLowerCase();
      const mode = getRowPaymentMode(r).toLowerCase();
      const amountStr = String(r.amount);

      return party.includes(q) || category.includes(q) || note.includes(q) || products.includes(q) || mode.includes(q) || amountStr.includes(q);
    });

  const resetForm = () => {
    setEditId(null); setAmount(""); setNote(""); setCategory(""); setDirection("in"); setPartyId(null); setPaymentMode("cash");
    setCategoryDialogOpen(false); setNewCatName(""); setNewCatGroup(direction === "in" ? "income" : "expense");
    setEntryDate(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
  };

  const openEdit = (r: any) => {
    const cat = (r.category || "").toLowerCase();
    const isLinkedSystemEntry =
      Boolean(r.voucher_id || r.reference_id) ||
      [
        "sale", "sales", "purchase", "purchases",
        "voucher_payment", "voucher_receipt",
        "contra_bank_deposit", "contra_bank_withdrawal",
        "sales_refund", "purchase_refund"
      ].includes(cat);

    if (isLinkedSystemEntry) {
      toast.info(
        lang === "NEP"
          ? "यो कारोबार बिल/भाउचर/पार्टी खातासँग जोडिएको छ। सच्याउनुपरेमा सम्बन्धित मेनु (Purchases / Parties / Accounting) बाट सच्याउनुहोस् वा मेटाएर पुनः प्रविष्ट गर्नुहोस्।"
          : "This entry is linked to a Bill, Voucher, or Party Ledger. Please edit it from its source module (Purchases / Parties / Accounting) or delete and re-enter it to keep accounts balanced."
      );
      return;
    }

    setEditId(r.id); setDirection(r.direction); setAmount(String(r.amount));
    setCategory(r.category || ""); setNote(r.note ?? ""); setPartyId(r.party_id); setPaymentMode(r.payment_mode || "cash");
    setCategoryDialogOpen(false); setNewCatName("");
    setEntryDate(r.created_at ? format(new Date(r.created_at), "yyyy-MM-dd'T'HH:mm") : format(new Date(), "yyyy-MM-dd'T'HH:mm"));
    setOpen(true);
  };

  const saveCategory = async () => {
    const trimmed = newCatName.trim();
    if (!trimmed) {
      toast.error(lang === "NEP" ? "कृपया क्याटेगोरीको नाम लेख्नुहोस्" : "Please enter category name");
      return;
    }
    if (!user) return;

    const lower = trimmed.toLowerCase();
    const existingCustom = customCategories.find(c => c.name.toLowerCase() === lower);
    if (existingCustom) {
      setCategory(existingCustom.name);
      setCategoryDialogOpen(false);
      setNewCatName("");
      toast.info(lang === "NEP" ? "यो क्याटेगोरी पहिले नै छ, छनोट गरियो" : "Category already exists, selected");
      return;
    }

    const existingDefault = (direction === "in" ? inCategories : outCategories).find(c => c.toLowerCase() === lower);
    if (existingDefault) {
      setCategory(existingDefault);
      setCategoryDialogOpen(false);
      setNewCatName("");
      toast.info(lang === "NEP" ? "यो क्याटेगोरी पहिले नै छ, छनोट गरियो" : "Category already exists, selected");
      return;
    }

    setSavingCat(true);
    try {
      const catRef = doc(collection(db, "cash_categories"));
      const newCat: CustomCategory = {
        id: catRef.id,
        name: trimmed,
        group: newCatGroup as any,
        direction
      };
      await setDoc(catRef, {
        ...newCat,
        user_id: user.uid,
        created_at: new Date().toISOString()
      });

      setCustomCategories(prev => [...prev, newCat]);
      setCategory(trimmed);
      setNewCatName("");
      setCategoryDialogOpen(false);
      toast.success(lang === "NEP" ? "नयाँ क्याटेगोरी सफलतापूर्वक थपियो" : "New category added successfully");
    } catch (err: any) {
      console.error("Error creating category:", err);
      toast.error(err.message || "Failed to add category");
    } finally {
      setSavingCat(false);
    }
  };

  const save = async () => {
    if (!amount) return toast.error("Amount required");
    if (!category) return toast.error("Please select a category");

    const needsParty = ["customer_payment", "supplier_payment", "payment"];
    if (needsParty.includes(category) && !partyId) {
      return toast.error("Please select a Customer or Supplier");
    }

    let pName = null;
    if (partyId) {
      const p = [...customers, ...suppliers].find(x => x.id === partyId);
      if (p) pName = p.name;
    }

    // Determine account group automatically for Balance Sheet
    let determinedGroup: string = direction === "in" ? "income" : "expense";
    if (category === "capital" || category === "opening") {
      determinedGroup = "capital";
    } else if (category === "loan") {
      determinedGroup = "loan";
    } else if (category === "fixed_asset") {
      determinedGroup = "fixed_asset";
    } else if (category === "loan_repayment") {
      determinedGroup = "loan_repayment";
    } else if (category === "personal") {
      determinedGroup = "drawings";
    } else if (category === "sale" || category === "customer_payment") {
      determinedGroup = "sale";
    } else if (category === "purchase" || category === "supplier_payment") {
      determinedGroup = "purchase";
    } else {
      const matchedCustom = customCategories.find(c => c.name.toLowerCase() === category.toLowerCase());
      if (matchedCustom?.group) {
        determinedGroup = matchedCustom.group;
      }
    }

    setBusy(true);
    try {
      const shop = await getShopInfo();
      const checkDate = entryDate ? new Date(entryDate) : new Date();
      if (isDateLocked(checkDate, shop.books_locked_until)) {
        setBusy(false);
        return toast.error(getLockedPeriodMessage(shop.books_locked_until!, lang));
      }
      const payload = {
        direction, amount: Number(amount), category, note: note || null,
        party_id: partyId, party_name: pName, payment_mode: paymentMode,
        account_group: determinedGroup,
        created_at: entryDate ? new Date(entryDate).toISOString() : new Date().toISOString()
      };

      if (editId) {
        const ref = doc(db, "cash_transactions", editId);
        await updateDoc(ref, payload);
        toast.success("Entry updated");
      } else {
        const vResult = await createCashbookVoucher(user!.uid, {
          direction,
          amount: Number(amount),
          category,
          note: note || null,
          payment_mode: paymentMode,
          party_id: partyId,
          party_name: pName,
          created_at: payload.created_at
        });

        if (category === "customer_payment" || category === "supplier_payment") {
          const pType = category === "customer_payment" ? "customer" : "supplier";
          const lRef = doc(collection(db, "ledger_entries"));
          await setDoc(lRef, {
            id: lRef.id,
            user_id: user!.uid,
            party_type: pType,
            party_id: partyId,
            party_name: pName,
            entry_type: pType === "customer" ? "payment_in" : "payment_out",
            amount: Number(amount),
            voucher_id: vResult.voucherId,
            note: note || null,
            created_at: payload.created_at
          });
        }
        toast.success(
          lang === "NEP"
            ? `कारोबार थपियो र भाउचर (${vResult.voucherNo}) सिङ्क भयो`
            : `Entry added & voucher ${vResult.voucherNo} synced`
        );
      }
      setOpen(false); resetForm(); load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: any) => {
    if (deletingRowId) return;
    setDeletingRowId(row.id);
    const toastId = toast.loading(
      lang === "NEP" ? "रेकर्ड र स्टक मिलाउँदै मेटिँदैछ..." : "Deleting & syncing records..."
    );
    try {
      if (row.reference_id && (row.category === "sale" || row.category === "sales")) {
        const batch = writeBatch(db);

        const siQ = query(collection(db, "sale_items"), where("sale_id", "==", row.reference_id));
        const siSnap = await getDocs(siQ);
        for (const d of siSnap.docs) {
          const item = d.data();
          const pRef = doc(db, "products", item.product_id);
          const pSnap = await getDoc(pRef);
          if (pSnap.exists()) {
            batch.update(pRef, { stock_qty: increment(item.qty) });
          }

          if (item.batch_id && item.batch_id !== "no-batch") {
            const bRef = doc(db, "product_batches", item.batch_id);
            const bSnap = await getDoc(bRef);
            if (bSnap.exists()) {
              batch.update(bRef, { remaining_qty: increment(item.qty) });
            }
          }

          batch.delete(d.ref);
        }

        const cashQ = query(collection(db, "cash_transactions"), where("reference_id", "==", row.reference_id));
        const cashSnap = await getDocs(cashQ);
        cashSnap.docs.forEach(d => batch.delete(d.ref));

        const lQ = query(collection(db, "ledger_entries"), where("reference_id", "==", row.reference_id));
        const lSnap = await getDocs(lQ);
        lSnap.docs.forEach(d => batch.delete(d.ref));

        batch.delete(doc(db, "sales", row.reference_id));

        await batch.commit();
      } else if (row.reference_id && (row.category === "purchase" || row.category === "purchases")) {
        const batch = writeBatch(db);

        const piQ = query(collection(db, "purchase_items"), where("purchase_id", "==", row.reference_id));
        const piSnap = await getDocs(piQ);
        for (const d of piSnap.docs) {
          const item = d.data();
          const pRef = doc(db, "products", item.product_id);
          const pSnap = await getDoc(pRef);
          if (pSnap.exists()) {
            batch.update(pRef, { stock_qty: increment(-Number(item.qty)) });
          }
          batch.delete(d.ref);
        }

        const pbQ = query(collection(db, "product_batches"), where("purchase_id", "==", row.reference_id));
        const pbSnap = await getDocs(pbQ);
        pbSnap.docs.forEach((d) => batch.delete(d.ref));

        const cashQ = query(collection(db, "cash_transactions"), where("reference_id", "==", row.reference_id));
        const cashSnap = await getDocs(cashQ);
        cashSnap.docs.forEach((d) => batch.delete(d.ref));

        const lQ = query(collection(db, "ledger_entries"), where("reference_id", "==", row.reference_id));
        const lSnap = await getDocs(lQ);
        lSnap.docs.forEach((d) => batch.delete(d.ref));

        batch.delete(doc(db, "purchases", row.reference_id));

        await batch.commit();
      } else {
        const linkedVoucherId = row.voucher_id || row.reference_id;
        let isVoucher = false;
        if (linkedVoucherId && user?.uid) {
          const vRef = doc(db, "vouchers", linkedVoucherId);
          const vSnap = await getDoc(vRef);
          if (vSnap.exists()) {
            isVoucher = true;
            await deleteVoucher(user.uid, linkedVoucherId);
          }
        }
        if (!isVoucher) {
          await deleteDoc(doc(db, "cash_transactions", row.id));
        }
      }
      toast.success(
        lang === "NEP" ? "रेकर्ड मेटियो र हिसाब मिलान भयो" : "Entry deleted and records synced",
        { id: toastId }
      );
      setConfirmDeleteRow(null);
      await load();
    } catch (e: any) {
      toast.error(e.message, { id: toastId });
    } finally {
      setDeletingRowId(null);
    }
  };

  const printBook = async () => {
    const shop = await getShopInfo();
    const preparedByName = (shop.owner_name || user?.displayName || "").trim();
    const sortedPrintRows = [...filtered].sort((a, b) => {
      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return sortBy === "newest" ? dateB - dateA : dateA - dateB;
    });

    const printIn = Math.round(filtered.filter((r) => r.direction === "in").reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;
    const printOut = Math.round(filtered.filter((r) => r.direction === "out").reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;
    const printBalance = Math.round(filtered.reduce((s, r) => s + (r.direction === "in" ? Number(r.amount) : -Number(r.amount)), 0) * 100) / 100;

    const rowsHtml = sortedPrintRows.map((r, idx) => {
      const mode = getRowPaymentMode(r);
      const sDetail = (r.category === "sale" || r.category === "sales") && r.reference_id ? salesDetails[r.reference_id] : null;
      const pDetail = (r.category === "purchase" || r.category === "purchases") && r.reference_id ? purchaseDetails[r.reference_id] : null;
      const title = sDetail ? `${sDetail.customer} (Sale)` : pDetail ? `${pDetail.supplier} (Purchase)` : r.party_name ? `${r.party_name} (${(r.category || "other").replace("_", " ")})` : (r.category || "other").replace("_", " ");

      return `<tr>
        <td style="text-align:center; width:35px; border:1px solid #111; padding:6px 5px;">${idx + 1}</td>
        <td style="white-space:nowrap; border:1px solid #111; padding:6px 8px; font-size:11px; color:#374151;">${r.created_at ? `${formatNepaliDate(r.created_at) || format(new Date(r.created_at), "dd/MM/yyyy")}` : "—"}</td>
        <td style="border:1px solid #111; padding:6px 8px;">
          <strong style="text-transform:capitalize;">${escapeHtml(title)}</strong>
          ${sDetail?.products ? `<div style="font-size:11px; color:#4b5563; margin-top:2px;">📦 ${escapeHtml(sDetail.products)}</div>` : ""}
          ${pDetail?.products ? `<div style="font-size:11px; color:#4b5563; margin-top:2px;">📦 ${escapeHtml(pDetail.products)}</div>` : ""}
          ${r.note ? `<div style="font-size:11px; color:#6b7280; margin-top:2px;">💬 ${escapeHtml(r.note)}</div>` : ""}
        </td>
        <td style="text-align:center; border:1px solid #111; padding:6px 8px; font-size:11px; font-weight:600; text-transform:uppercase;">${escapeHtml(mode)}</td>
        <td style="text-align:right; border:1px solid #111; padding:6px 8px; font-weight:600; color:#059669;">
          ${r.direction === "in" ? fmt(r.amount) : "—"}
        </td>
        <td style="text-align:right; border:1px solid #111; padding:6px 8px; font-weight:600; color:#dc2626;">
          ${r.direction === "out" ? fmt(r.amount) : "—"}
        </td>
      </tr>`;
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
            रोकड तथा बैंक खाता विवरण (Cash & Bank Financial Statement)
          </div>
          <div style="font-size:11px; color:#333; margin-top:6px;">
            कारोबार प्रकार: <strong>${paymentFilter === "all" ? "सबै माध्यम (All Payment Modes)" : paymentFilter.toUpperCase() + " Transactions"}</strong> · तयार मिति: <strong>${formatNepaliDate(new Date())} (${format(new Date(), "dd/MM/yyyy, hh:mm a")})</strong>
          </div>
        </div>

        <!-- Summary Cards Box -->
        <div style="display:flex; justify-content:space-between; gap:12px; margin-bottom:16px;">
          <div style="flex:1; background:#f0fdf4; border:1.5px solid #059669; border-radius:6px; padding:8px 12px;">
            <div style="font-size:11px; color:#166534; font-weight:600; text-transform:uppercase;">जम्मा आम्दानी (Total Cash In)</div>
            <div style="font-size:16px; font-weight:800; color:#059669; margin-top:2px;">+${fmt(printIn)}</div>
          </div>
          <div style="flex:1; background:#fef2f2; border:1.5px solid #dc2626; border-radius:6px; padding:8px 12px;">
            <div style="font-size:11px; color:#991b1b; font-weight:600; text-transform:uppercase;">जम्मा खर्च (Total Cash Out)</div>
            <div style="font-size:16px; font-weight:800; color:#dc2626; margin-top:2px;">−${fmt(printOut)}</div>
          </div>
          <div style="flex:1; background:#f8fafc; border:1.5px solid #111; border-radius:6px; padding:8px 12px;">
            <div style="font-size:11px; color:#334155; font-weight:600; text-transform:uppercase;">खुद बाँकी (Net Balance)</div>
            <div style="font-size:16px; font-weight:800; color:${printBalance >= 0 ? '#059669' : '#dc2626'}; margin-top:2px;">${fmt(printBalance)}</div>
          </div>
        </div>

        <!-- Ledger Table -->
        <div style="margin-bottom:20px;">
          <table style="width:100%; border-collapse:collapse; font-size:11.5px; border:1px solid #111;">
            <thead>
              <tr style="background:#e5e7eb; font-weight:700;">
                <th style="border:1px solid #111; padding:6px 5px; text-align:center; width:35px;">क्र.सं.</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:left; width:135px;">मिति तथा समय</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:left;">विवरण तथा पार्टी (Particulars)</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:center; width:90px;">माध्यम</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:right; width:105px;">आम्दानी (In +)</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:right; width:105px;">खर्च (Out −)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml.length > 0 ? rowsHtml : `<tr><td colspan="6" style="text-align:center; padding:16px; color:#6b7280; border:1px solid #111;">कुनै कारोबार फेला परेन।</td></tr>`}
            </tbody>
            <tfoot>
              <tr style="background:#f3f4f6; font-weight:bold; border-top:2px solid #111;">
                <td colspan="4" style="border:1px solid #111; padding:7px 8px; text-align:right;">कुल जम्मा (Total):</td>
                <td style="border:1px solid #111; padding:7px 8px; text-align:right; color:#059669; font-weight:700;">+${fmt(printIn)}</td>
                <td style="border:1px solid #111; padding:7px 8px; text-align:right; color:#dc2626; font-weight:700;">−${fmt(printOut)}</td>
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
          <div style="border-top:1px dashed #444; width:180px; text-align:center; padding-top:4px; font-weight:700;">
            आधिकारिक हस्ताक्षर (Authorized Signature)
          </div>
        </div>

      </div>
    `;
    printHTML(`Cash_Bank_Statement_${format(new Date(), "yyyyMMdd")}`, body, { paperSize: "a4" });
  };

  return (
    <div className="p-3 sm:p-4 md:p-8 max-w-5xl mx-auto space-y-4 pb-24">
      <PageHeader
        title={lang === "NEP" ? "रोकड तथा बैंक (Cash & Bank)" : "Cash & Bank"}
        subtitle={lang === "NEP" ? "नगद, डिजिटल वालेट तथा बैंक कारोबार" : "All cash, wallets & bank in/out"}
        actions={
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {unsyncedCount > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSyncToDaybook}
                disabled={syncingToDaybook}
                className="h-9 px-2.5 sm:px-3 text-xs border border-primary/30 text-primary hover:bg-primary/10 font-medium"
                title={lang === "NEP" ? "भाउचर नबनेका पुराना कारोबारलाई Daybook मा सिङ्क गर्नुहोस्" : "Sync past entries to Daybook"}
              >
                {syncingToDaybook ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <span className="mr-1">🔄</span>
                )}
                {lang === "NEP" ? `Daybook सिङ्क (${unsyncedCount})` : `Sync Daybook (${unsyncedCount})`}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={printBook} className="h-9 px-2.5 sm:px-3 text-xs"><Printer className="h-4 w-4 mr-1" />Print</Button>
            <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) resetForm(); }}>
              <DialogTrigger asChild><Button onClick={resetForm} size="sm" className="h-9 px-2.5 sm:px-3 text-xs bg-gradient-primary text-primary-foreground"><Plus className="h-4 w-4 mr-1" />New Entry</Button></DialogTrigger>
              <DialogContent>
                <DialogHeader><DialogTitle>{editId ? (lang === "NEP" ? "कारोबार सम्पादन" : "Edit Entry") : (lang === "NEP" ? "नयाँ कारोबार (Cash & Bank Entry)" : "New Cash & Bank Entry")}</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  {/* Row 1: Type + Amount */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Type</Label>
                      <Select value={direction} onValueChange={(v: any) => { setDirection(v); setCategory(""); setPartyId(null); }}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="in">Cash In</SelectItem><SelectItem value="out">Cash Out</SelectItem></SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Amount</Label>
                      <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
                    </div>
                  </div>

                  {/* Row 2: Category + Payment Mode */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>{lang === "NEP" ? "वर्ग / शीर्षक (Category)" : "Category"}</Label>
                      <div className="flex gap-2">
                        <Select value={category} onValueChange={(v) => { setCategory(v); setPartyId(null); }}>
                          <SelectTrigger><SelectValue placeholder="Select..." /></SelectTrigger>
                          <SelectContent className="max-h-60">
                            <div className="text-[10px] uppercase font-bold text-muted-foreground px-2 py-1">
                              {lang === "NEP" ? "साधारण क्याटेगोरी" : "Standard Categories"}
                            </div>
                            {(direction === "in" ? inCategories : outCategories).map((c) => (
                              <SelectItem key={c} value={c}>{getCategoryLabel(c)}</SelectItem>
                            ))}

                            {customCategories.length > 0 && (
                              <>
                                <div className="text-[10px] uppercase font-bold text-primary px-2 py-1 mt-1 border-t border-border/50">
                                  {lang === "NEP" ? "कस्टम क्याटेगोरी" : "Custom Categories"}
                                </div>
                                {customCategories.map((c) => {
                                  let groupTag = "";
                                  if (c.group === "fixed_asset") groupTag = " (सम्पत्ति/Asset)";
                                  else if (c.group === "loan") groupTag = " (ऋण/Loan)";
                                  else if (c.group === "capital") groupTag = " (पुँजी/Capital)";
                                  else if (c.group === "drawings") groupTag = " (व्यक्तिगत/Drawings)";
                                  return (
                                    <SelectItem key={c.id} value={c.name}>
                                      {c.name}{groupTag}
                                    </SelectItem>
                                  );
                                })}
                              </>
                            )}

                            {category &&
                              !(direction === "in" ? inCategories : outCategories).includes(category) &&
                              !customCategories.some(c => c.name === category) && (
                                <SelectItem value={category}>{category}</SelectItem>
                              )}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          onClick={() => {
                            setNewCatGroup(direction === "in" ? "income" : "expense");
                            setCategoryDialogOpen(true);
                          }}
                          title={lang === "NEP" ? "नयाँ क्याटेगोरी थप्नुहोस्" : "Add New Category"}
                          className="shrink-0"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div>
                      <Label>{lang === "NEP" ? "भुक्तानी माध्यम" : "Payment Mode"}</Label>
                      <Select value={paymentMode} onValueChange={setPaymentMode}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="cash">
                            <div className="flex items-center gap-2">
                              <PaymentMethodIcon mode="cash" size={18} />
                              <span>Cash (नगद)</span>
                            </div>
                          </SelectItem>
                          <SelectItem value="esewa">
                            <div className="flex items-center gap-2">
                              <PaymentMethodIcon mode="esewa" size={18} />
                              <span>eSewa वालेट</span>
                            </div>
                          </SelectItem>
                          <SelectItem value="khalti">
                            <div className="flex items-center gap-2">
                              <PaymentMethodIcon mode="khalti" size={18} />
                              <span>Khalti वालेट</span>
                            </div>
                          </SelectItem>
                          <SelectItem value="bank">
                            <div className="flex items-center gap-2">
                              <PaymentMethodIcon mode="bank" size={18} />
                              <span>Bank Account</span>
                            </div>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Customer / Supplier (conditional) */}
                  {(category === "customer_payment" || category === "supplier_payment" || category === "payment" || category === "salary") && (
                    <div>
                      <Label>{direction === "in" ? "Customer" : "Payee / Supplier"}</Label>
                      <Select value={partyId || ""} onValueChange={setPartyId}>
                        <SelectTrigger><SelectValue placeholder={`Select ${direction === "in" ? "Customer" : "Supplier"}...`} /></SelectTrigger>
                        <SelectContent>
                          {direction === "in"
                            ? customers.map((c) => <SelectItem key={c.id} value={c.id}>
                              {c.name} {Number(c.balance) !== 0 ? `(Due: ${Number(c.balance) < 0 ? "-" : ""}${fmt(Math.abs(Number(c.balance)))})` : ""}
                            </SelectItem>)
                            : suppliers.map((s) => <SelectItem key={s.id} value={s.id}>
                              {s.name} {Number(s.balance) !== 0 ? `(Due: ${Number(s.balance) < 0 ? "-" : ""}${fmt(Math.abs(Number(s.balance)))})` : ""}
                            </SelectItem>)
                          }
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Date & Time */}
                  <div>
                    <Label>{lang === "NEP" ? "मिति र समय" : "Date & Time"}</Label>
                    <Input
                      type="datetime-local"
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      className="bg-card"
                    />
                  </div>

                  {/* Note */}
                  <div><Label>Note</Label><Input value={note} placeholder="Add a note (optional)" onChange={(e) => setNote(e.target.value)} /></div>

                  <Button onClick={save} disabled={busy} className="w-full bg-gradient-primary text-primary-foreground">
                    {busy ? (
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
          </div>
        } />

      <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-3">
        <Card className="p-2.5 sm:p-4 shadow-card border-0">
          <div className="text-[10px] sm:text-xs text-muted-foreground uppercase font-semibold tracking-tight truncate">{activeSummary.labelIn}</div>
          <div className="font-display text-xs sm:text-lg md:text-xl text-success mt-1 font-bold truncate" title={fmt(activeSummary.totalIn)}>{fmt(activeSummary.totalIn)}</div>
        </Card>
        <Card className="p-2.5 sm:p-4 shadow-card border-0">
          <div className="text-[10px] sm:text-xs text-muted-foreground uppercase font-semibold tracking-tight truncate">{activeSummary.labelOut}</div>
          <div className="font-display text-xs sm:text-lg md:text-xl text-destructive mt-1 font-bold truncate" title={fmt(activeSummary.totalOut)}>{fmt(activeSummary.totalOut)}</div>
        </Card>
        <Card className={`p-2.5 sm:p-4 shadow-elegant border-0 ${activeSummary.balance < 0 ? "bg-destructive text-white shadow-[0_4px_14px_0_rgba(239,68,68,0.39)]" : "bg-gradient-primary text-primary-foreground"}`}>
          <div className="text-[10px] sm:text-xs uppercase opacity-90 flex items-center gap-1 font-semibold tracking-tight truncate">
            <Wallet className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
            <span className="truncate">{activeSummary.labelBal}</span>
          </div>
          <div className="font-display text-xs sm:text-lg md:text-xl mt-1 font-bold truncate" title={fmt(activeSummary.balance)}>{fmt(activeSummary.balance)}</div>
        </Card>
      </div>

      {/* Multi-Channel Balance Strip Header */}
      <div className="flex items-center justify-between gap-2 mb-2 px-1">
        <div className="flex items-center gap-2">
          <span className="text-[11.5px] font-bold text-muted-foreground uppercase tracking-wider">
            {lang === "NEP" ? "तरल मौज्दात खाताहरू (Liquid Accounts)" : "Liquid Accounts"}
          </span>
          <span className="text-[11px] font-semibold text-muted-foreground">
            · {dateFilteredRows.length} {lang === "NEP" ? "कुल कारोबार" : "total txns"}
          </span>
        </div>
        {paymentFilter !== "all" ? (
          <button
            type="button"
            onClick={() => setPaymentFilter("all")}
            className="text-[11.5px] font-bold text-primary hover:underline flex items-center gap-1.5 bg-primary/10 hover:bg-primary/20 px-2.5 py-1 rounded-lg transition-all cursor-pointer"
          >
            <span>{lang === "NEP" ? "सबै कारोबार देखाउनुहोस्" : "Show All Transactions"}</span>
            <span className="bg-primary text-primary-foreground text-[10px] font-mono px-1.5 py-0.2 rounded-full">
              {dateFilteredRows.length}
            </span>
          </button>
        ) : (
          <span className="text-[11px] font-medium text-muted-foreground">
            {lang === "NEP" ? "खाता छानेर फिल्टर गर्नुहोस्" : "Click card to filter"}
          </span>
        )}
      </div>

      {/* Multi-Channel Balance Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
        {/* Cash in Hand */}
        <button
          type="button"
          onClick={() => setPaymentFilter(paymentFilter === "cash" ? "all" : "cash")}
          className={cn(
            "p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 shadow-xs cursor-pointer",
            paymentFilter === "cash"
              ? "bg-emerald-500/15 border-emerald-500/50 ring-2 ring-emerald-500/30"
              : "bg-card hover:bg-muted/60 border-border/50"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <PaymentMethodIcon mode="cash" size={36} className="shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground truncate">
                  {lang === "NEP" ? "गल्लाको नगद" : "Cash in Hand"}
                </span>
                <span className={cn(
                  "text-[9.5px] font-bold px-1.5 py-0.2 rounded-full font-mono",
                  paymentFilter === "cash" ? "bg-emerald-600 text-white" : "bg-secondary text-muted-foreground"
                )}>
                  {paymentModeTotals.cash?.count || 0}
                </span>
              </div>
              <div className="text-xs sm:text-sm font-bold text-foreground font-mono truncate mt-0.5">
                {fmt(channelBalances.cash)}
              </div>
            </div>
          </div>
          {paymentFilter === "cash" && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white shrink-0">
              Active
            </span>
          )}
        </button>

        {/* eSewa */}
        <button
          type="button"
          onClick={() => setPaymentFilter(paymentFilter === "esewa" ? "all" : "esewa")}
          className={cn(
            "p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 shadow-xs cursor-pointer",
            paymentFilter === "esewa"
              ? "bg-green-500/15 border-green-500/50 ring-2 ring-green-500/30"
              : "bg-card hover:bg-muted/60 border-border/50"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <PaymentMethodIcon mode="esewa" size={36} className="shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground truncate">
                  eSewa वालेट
                </span>
                <span className={cn(
                  "text-[9.5px] font-bold px-1.5 py-0.2 rounded-full font-mono",
                  paymentFilter === "esewa" ? "bg-green-600 text-white" : "bg-secondary text-muted-foreground"
                )}>
                  {paymentModeTotals.esewa?.count || 0}
                </span>
              </div>
              <div className="text-xs sm:text-sm font-bold text-foreground font-mono truncate mt-0.5">
                {fmt(channelBalances.esewa)}
              </div>
            </div>
          </div>
          {paymentFilter === "esewa" && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-green-600 text-white shrink-0">
              Active
            </span>
          )}
        </button>

        {/* Khalti */}
        <button
          type="button"
          onClick={() => setPaymentFilter(paymentFilter === "khalti" ? "all" : "khalti")}
          className={cn(
            "p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 shadow-xs cursor-pointer",
            paymentFilter === "khalti"
              ? "bg-purple-500/15 border-purple-500/50 ring-2 ring-purple-500/30"
              : "bg-card hover:bg-muted/60 border-border/50"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <PaymentMethodIcon mode="khalti" size={36} className="shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground truncate">
                  Khalti वालेट
                </span>
                <span className={cn(
                  "text-[9.5px] font-bold px-1.5 py-0.2 rounded-full font-mono",
                  paymentFilter === "khalti" ? "bg-purple-600 text-white" : "bg-secondary text-muted-foreground"
                )}>
                  {paymentModeTotals.khalti?.count || 0}
                </span>
              </div>
              <div className="text-xs sm:text-sm font-bold text-foreground font-mono truncate mt-0.5">
                {fmt(channelBalances.khalti)}
              </div>
            </div>
          </div>
          {paymentFilter === "khalti" && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-600 text-white shrink-0">
              Active
            </span>
          )}
        </button>

        {/* Bank */}
        <button
          type="button"
          onClick={() => setPaymentFilter(paymentFilter === "bank" ? "all" : "bank")}
          className={cn(
            "p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 shadow-xs cursor-pointer",
            paymentFilter === "bank"
              ? "bg-blue-500/15 border-blue-500/50 ring-2 ring-blue-500/30"
              : "bg-card hover:bg-muted/60 border-border/50"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <PaymentMethodIcon mode="bank" size={36} className="shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground truncate">
                  {lang === "NEP" ? "बैंक खाता" : "Bank Account"}
                </span>
                <span className={cn(
                  "text-[9.5px] font-bold px-1.5 py-0.2 rounded-full font-mono",
                  paymentFilter === "bank" ? "bg-blue-600 text-white" : "bg-secondary text-muted-foreground"
                )}>
                  {paymentModeTotals.bank?.count || 0}
                </span>
              </div>
              <div className="text-xs sm:text-sm font-bold text-foreground font-mono truncate mt-0.5">
                {fmt(channelBalances.bank)}
              </div>
            </div>
          </div>
          {paymentFilter === "bank" && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-600 text-white shrink-0">
              Active
            </span>
          )}
        </button>
      </div>

      {/* Date Range Filter Panel */}
      <Card className="p-3 mb-4 shadow-card border-0 bg-card space-y-2.5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1 flex-1 min-w-[140px]">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{lang === "NEP" ? "मिति देखि (From)" : "From Date"}</Label>
            <CustomDatePicker
              value={startDate}
              onChange={setStartDate}
              placeholder="DD/MM/YYYY"
            />
          </div>
          <div className="space-y-1 flex-1 min-w-[140px]">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{lang === "NEP" ? "मिति सम्म (To)" : "To Date"}</Label>
            <CustomDatePicker
              value={endDate}
              onChange={setEndDate}
              placeholder="DD/MM/YYYY"
            />
          </div>
          {(startDate || endDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setStartDate(""); setEndDate(""); }}
              className="h-9 px-3 text-xs font-bold text-destructive hover:bg-destructive/10 shrink-0"
            >
              {lang === "NEP" ? "रिसेट गर्नुहोस्" : "Clear Filters"}
            </Button>
          )}
        </div>

        {/* Quick Date Presets */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-border/40 text-xs">
          <span className="text-[11px] text-muted-foreground mr-1 font-medium">{lang === "NEP" ? "द्रुत छनौट:" : "Quick Filter:"}</span>
          <button
            type="button"
            onClick={() => {
              const todayStr = format(new Date(), "yyyy-MM-dd");
              setStartDate(todayStr);
              setEndDate(todayStr);
            }}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-secondary/80 hover:bg-secondary text-foreground border border-border/60 transition-colors"
          >
            {lang === "NEP" ? "आज (Today)" : "Today"}
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              const firstDay = format(new Date(now.getFullYear(), now.getMonth(), 1), "yyyy-MM-dd");
              const todayStr = format(now, "yyyy-MM-dd");
              setStartDate(firstDay);
              setEndDate(todayStr);
            }}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-secondary/80 hover:bg-secondary text-foreground border border-border/60 transition-colors"
          >
            {lang === "NEP" ? "यस महिना (This Month)" : "This Month"}
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              const past30 = format(subDays(now, 30), "yyyy-MM-dd");
              const todayStr = format(now, "yyyy-MM-dd");
              setStartDate(past30);
              setEndDate(todayStr);
            }}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-secondary/80 hover:bg-secondary text-foreground border border-border/60 transition-colors"
          >
            {lang === "NEP" ? "अघिल्लो ३० दिन (Last 30 Days)" : "Last 30 Days"}
          </button>
          <button
            type="button"
            onClick={() => {
              setStartDate("");
              setEndDate("");
            }}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-secondary/80 hover:bg-secondary text-foreground border border-border/60 transition-colors"
          >
            {lang === "NEP" ? "सबै (All)" : "All Time"}
          </button>
        </div>
      </Card>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9 h-9 bg-card border-border text-sm"
            placeholder={lang === "NEP" ? "खर्च, पार्टी, सामान वा नोट खोज्नुहोस्..." : "Search by note, party, item, category..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 justify-between sm:justify-end">
          <Tabs value={filter} onValueChange={(v: any) => setFilter(v)} className="w-fit">
            <TabsList className="h-9">
              <TabsTrigger value="all" className="text-xs">{lang === "NEP" ? "सबै" : "All"}</TabsTrigger>
              <TabsTrigger value="in" className="text-xs">{lang === "NEP" ? "भित्र" : "In"}</TabsTrigger>
              <TabsTrigger value="out" className="text-xs">{lang === "NEP" ? "बाहिर" : "Out"}</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-1.5">
            <Select value={sortBy} onValueChange={(v: any) => setSortBy(v)}>
              <SelectTrigger className="w-[140px] h-9 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest" className="text-xs">{lang === "NEP" ? "नयाँ पहिले" : "Newest First"}</SelectItem>
                <SelectItem value="oldest" className="text-xs">{lang === "NEP" ? "पुरानो पहिले" : "Oldest First"}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <Card className="shadow-card border-0 divide-y">
        {(() => {
          const sortedAndFiltered = [...filtered].sort((a, b) => {
            const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
            const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
            return sortBy === "newest" ? dateB - dateA : dateA - dateB;
          });
          return sortedAndFiltered.map((r) => {
            const sDetail = (r.category === "sale" || r.category === "sales") && r.reference_id ? salesDetails[r.reference_id] : null;
            const pDetail = (r.category === "purchase" || r.category === "purchases") && r.reference_id ? purchaseDetails[r.reference_id] : null;
            const isDeletingThis = deletingRowId === r.id;
            return (
              <div
                key={r.id}
                className={cn(
                  "p-3 flex items-center gap-3 hover:bg-secondary/35 transition-all cursor-pointer",
                  isDeletingThis && "opacity-40 pointer-events-none bg-muted/40"
                )}
                onClick={() => openEdit(r)}
              >
                {r.direction === "in" ? <ArrowDownCircle className="h-5 w-5 text-success shrink-0" /> : <ArrowUpCircle className="h-5 w-5 text-destructive shrink-0" />}
                <div className="flex-1 min-w-0">
                  <div className="font-medium flex items-center gap-2">
                    <span className="capitalize truncate">
                      {sDetail ? `${sDetail.customer} (Sale)` : pDetail ? `${pDetail.supplier} (Purchase)` : r.party_name ? r.party_name : (r.category || "other").replace("_", " ")}
                    </span>
                    {r.party_name && !sDetail && <span className="text-[10px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground font-normal uppercase tracking-wider shrink-0">{(r.category || "other").replace("_", " ")}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {r.created_at ? format(new Date(r.created_at), "dd MMM yyyy, hh:mm a") : "-"}
                    {sDetail?.products ? <span className="font-medium text-foreground/80 block mt-0.5 truncate">📦 {sDetail.products}</span> : null}
                    {pDetail?.products ? <span className="font-medium text-foreground/80 block mt-0.5 truncate">📦 {pDetail.products}</span> : null}
                    {sDetail ? (
                      <span className="italic block text-[11px] mt-0.5 truncate capitalize">
                        💬 Payment through {getRowPaymentMode(r)}
                      </span>
                    ) : pDetail ? (
                      <span className="italic block text-[11px] mt-0.5 truncate capitalize">
                        💬 Payment through {getRowPaymentMode(r)}
                      </span>
                    ) : r.note ? (
                      <span className="italic block text-[11px] mt-0.5 truncate">💬 {r.note}</span>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <div className="text-right">
                    <div className={`font-semibold text-xs sm:text-sm ${r.direction === "in" ? "text-success" : "text-destructive"}`}>
                      {r.direction === "in" ? "+" : "−"}{fmt(r.amount)}
                    </div>
                    {runningBalances.has(r.id) && (
                      <div className="text-[10px] sm:text-[11px] text-muted-foreground font-normal mt-0.5 font-mono">
                        Bal: {fmt(runningBalances.get(r.id) || 0)}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {r.reference_id && (
                      <span className="text-[10px] text-muted-foreground italic px-1 select-none">auto</span>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={deletingRowId === r.id}
                      onClick={() => setConfirmDeleteRow(r)}
                      className="h-7 w-7 text-destructive hover:bg-destructive/10 active:scale-95"
                      title="डिलिट गर्नुहोस्"
                    >
                      {deletingRowId === r.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-destructive" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            );
          });
        })()}
        {rows.length === 0 ? (
          <div className="p-6 text-center text-muted-foreground text-sm">No entries yet</div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center text-muted-foreground text-sm">No entries found matching "{search}"</div>
        ) : null}
      </Card>

      {/* Controlled Confirm Delete Dialog */}
      <AlertDialog
        open={!!confirmDeleteRow}
        onOpenChange={(open) => {
          if (!open && !deletingRowId) setConfirmDeleteRow(null);
        }}
      >
        <AlertDialogContent className="z-[85]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {lang === "NEP" ? "रेकर्ड डिलिट गर्ने?" : "Delete entry?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDeleteRow && (
                confirmDeleteRow.category === "sale" || confirmDeleteRow.category === "sales"
                  ? (lang === "NEP"
                    ? "के तपाईं पक्का हुनुहुन्छ? यसले बिक्री बिल मेटाउनेछ, बिक्री भएको सामान स्टकमा फिर्ता गर्नेछ, ग्राहकको खाताबाट हिसाब हटाउनेछ र क्यास ब्यालेन्स घटाउनेछ।"
                    : "Are you sure? This will delete the Sale, return the sold items to Stock, remove the customer's ledger entry, and deduct the cash balance.")
                  : (confirmDeleteRow.category === "purchase" || confirmDeleteRow.category === "purchases")
                    ? (lang === "NEP"
                      ? "के तपाईं पक्का हुनुहुन्छ? यसले खरिद बिल मेटाउनेछ, खरिद गरिएको सामान स्टकबाट घटाउनेछ, सप्लायरको खाताबाट हिसाब हटाउनेछ र तिरेको क्यास फिर्ता जोड्नेछ।"
                      : "Are you sure? This will delete the Purchase, remove the purchased items from Stock, remove the supplier's ledger entry, and restore the cash balance.")
                    : (lang === "NEP"
                      ? "यो क्यास रेकर्ड मेटिनेछ र क्यास ब्यालेन्स स्वतः मिलान हुनेछ।"
                      : "This cash entry will be permanently removed. The cash balance will be updated accordingly.")
              )}
              <div className="mt-2 font-semibold text-destructive">
                {lang === "NEP" ? "चेतावनी: यो काम फेरि उल्टाउन सकिँदैन!" : "Warning: This action cannot be undone!"}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!deletingRowId}>
              {lang === "NEP" ? "रद्द गर्नुहोस्" : "Cancel"}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!!deletingRowId}
              onClick={() => confirmDeleteRow && remove(confirmDeleteRow)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 min-w-[100px]"
            >
              {deletingRowId ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  {lang === "NEP" ? "मेटिँदैछ..." : "Deleting..."}
                </>
              ) : (
                lang === "NEP" ? "डिलिट गर्नुहोस्" : "Delete"
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* New Category Dialog */}
      <Dialog open={categoryDialogOpen} onOpenChange={setCategoryDialogOpen}>
        <DialogContent className="z-[70]">
          <DialogHeader>
            <DialogTitle>{lang === "NEP" ? "नयाँ क्याटेगोरी" : "New Category"}</DialogTitle>
            <DialogDescription>
              {lang === "NEP" ? "खर्च वा आम्दानीको नयाँ क्याटेगोरी थप्नुहोस्।" : "Add a new transaction category."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 pt-1">
            <div>
              <Label>{lang === "NEP" ? "क्याटेगोरीको नाम *" : "Category Name *"}</Label>
              <Input
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder={lang === "NEP" ? (direction === "in" ? "जस्तै: घरभाडा आम्दानी, कमिसन, ऋण..." : "जस्तै: इन्टरनेट, पेट्रोल, बाइक खरिद, फर्निचर...") : "e.g. Internet, Fuel, Bike, Furniture..."}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    saveCategory();
                  }
                }}
              />
            </div>

            <div>
              <Label className="text-xs">{lang === "NEP" ? "खाता समूह (Account Group) *" : "Account Group *"}</Label>
              <Select value={newCatGroup} onValueChange={setNewCatGroup}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[80]">
                  {direction === "in" ? (
                    <>
                      <SelectItem value="income">{lang === "NEP" ? "व्यापारिक आम्दानी (Revenue / Income)" : "Revenue / Income"}</SelectItem>
                      <SelectItem value="capital">{lang === "NEP" ? "साहुको पुँजी लगानी (Capital / Equity)" : "Capital / Equity"}</SelectItem>
                      <SelectItem value="loan">{lang === "NEP" ? "ऋण लिएको (Bank / Personal Loan)" : "Bank / Personal Loan"}</SelectItem>
                    </>
                  ) : (
                    <>
                      <SelectItem value="expense">{lang === "NEP" ? "व्यापारिक खर्च (Business Expense)" : "Business Expense"}</SelectItem>
                      <SelectItem value="fixed_asset">{lang === "NEP" ? "सम्पत्ति खरिद (Fixed Asset: गाडी, फर्निचर, मेसिन)" : "Fixed Asset (Vehicle, Furniture)"}</SelectItem>
                      <SelectItem value="loan">{lang === "NEP" ? "ऋण भुक्तानी (Loan Repayment)" : "Loan Repayment"}</SelectItem>
                      <SelectItem value="drawings">{lang === "NEP" ? "साहुको व्यक्तिगत खर्च (Personal / Drawings)" : "Personal / Drawings"}</SelectItem>
                    </>
                  )}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground mt-1">
                {lang === "NEP"
                  ? "💡 यसले गर्दा गाडी वा फर्निचर किन्दा ब्यालेन्स सिटमा घाटा नदेखिई सिधै सम्पत्ति (Fixed Asset) मा जोडिन्छ।"
                  : "💡 Ensures Balance Sheet correctly classifies this as Asset, Liability, or Expense."}
              </p>
            </div>

            <Button
              type="button"
              onClick={saveCategory}
              disabled={!newCatName.trim() || savingCat}
              className="w-full bg-gradient-primary text-primary-foreground"
            >
              {savingCat ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Saving...
                </>
              ) : (
                lang === "NEP" ? "सेभ गर्नुहोस्" : "Save"
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Cashbook;
