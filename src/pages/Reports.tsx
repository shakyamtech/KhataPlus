import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { db } from "@/lib/firebase";
import { collection, query, where, getDocs } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fmt } from "@/lib/format";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { format, startOfDay, subDays, subMonths, startOfMonth, endOfMonth } from "date-fns";
import { getShopInfo, ShopInfo } from "@/lib/shop";
import { printHTML, escapeHtml } from "@/lib/print";
import { Printer, Receipt, FileText, ShoppingBag, ArrowDownRight, ArrowUpRight, Scale, ChevronLeft, ChevronRight, BookOpen, Search, AlertCircle, Info, Sparkles, X, Calendar, Landmark, ChevronDown, FileSpreadsheet, BarChart3, Package, LayoutDashboard, TrendingUp, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { printSaleInvoice, printPurchaseVoucher } from "@/lib/invoicePrinter";
import { getFiscalYearInfo, getFiscalYearForMonth, getRecentFiscalYears, isDateInFiscalYear, FiscalYearInfo, formatNepaliDate, resolveDualDates } from "@/lib/fiscalYear";
import { getAccounts, Account, Voucher, getVoucherAccountImpacts } from "@/lib/accounting";
import BalanceSheet from "@/pages/BalanceSheet";
import { TrialBalanceView } from "@/components/TrialBalanceView";
import { RatioAnalysisView } from "@/components/RatioAnalysisView";
import { StockSummaryView } from "@/components/StockSummaryView";
import { NepalTaxGuideView } from "@/components/NepalTaxGuideView";
import { PeriodLockCard } from "@/components/PeriodLockCard";
import { BankReconciliationView } from "@/components/BankReconciliationView";
import { TdsSummaryView } from "@/components/TdsSummaryView";
import { AccountingHealthCheckCard } from "@/components/AccountingHealthCheckCard";
import { StockSnapshotCard } from "@/components/StockSnapshotCard";
import { YearEndExcelPackCard } from "@/components/YearEndExcelPackCard";
import { InvoiceDesignerCard } from "@/components/InvoiceDesignerCard";
import { ExpiryReportCard } from "@/components/ExpiryReportCard";
import { AdvanceTaxCard } from "@/components/AdvanceTaxCard";
import { FixedAssetsCard } from "@/components/FixedAssetsCard";
import { LoanEmiCard } from "@/components/LoanEmiCard";
import { SerialWarrantyCard } from "@/components/SerialWarrantyCard";
import { SalaryTaxCalcCard } from "@/components/SalaryTaxCalcCard";
import { AuditTrailCard } from "@/components/AuditTrailCard";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

const Reports = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [shopInfo, setShopInfo] = useState<ShopInfo | null>(null);
  const [range, setRange] = useState<"7" | "30" | "90">("7");
  const [weekOffset, setWeekOffset] = useState(0);
  const [slideDirection, setSlideDirection] = useState<"left" | "right">("left");
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [sales, setSales] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [wastage, setWastage] = useState(0);
  const [allSales, setAllSales] = useState<any[]>([]);
  const [allPurchases, setAllPurchases] = useState<any[]>([]);
  const [allExpenses, setAllExpenses] = useState<any[]>([]);
  const [allWastage, setAllWastage] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [allVouchers, setAllVouchers] = useState<Voucher[]>([]);
  const [plPeriodMode, setPlPeriodMode] = useState<"month" | "days" | "fy">("month");
  const [plMonth, setPlMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [vatMonth, setVatMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [regMonth, setRegMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [regPeriodMode, setRegPeriodMode] = useState<"month" | "fy" | "all">("month");
  const [regSearch, setRegSearch] = useState("");
  const [regViewFilter, setRegViewFilter] = useState<"all" | "purchases" | "sales">("all");
  const [regPagePurchases, setRegPagePurchases] = useState(1);
  const [regPageSales, setRegPageSales] = useState(1);
  const [showTaxDetails, setShowTaxDetails] = useState(false);
  const [taxGuideOpen, setTaxGuideOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => searchParams.get("tab") || "overview");

  useEffect(() => {
    const t = searchParams.get("tab");
    if (t && t !== activeTab) {
      setActiveTab(t);
    }
  }, [searchParams]);

  const handleTabChange = (v: string) => {
    setActiveTab(v);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set("tab", v);
      return next;
    }, { replace: true });
  };

  const handleRangeChange = (v: "7" | "30" | "90") => {
    setRange(v);
    setWeekOffset(0);
    setSlideDirection("right");
  };

  const handlePrevWeek = () => {
    setSlideDirection("left");
    setWeekOffset(prev => prev + 1);
  };

  const handleNextWeek = () => {
    setSlideDirection("right");
    setWeekOffset(prev => Math.max(0, prev - 1));
  };

  const handleResetWeek = () => {
    setSlideDirection("right");
    setWeekOffset(0);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (range !== "7") return;
    setTouchStartX(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (range !== "7" || touchStartX === null) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchStartX - touchEndX;
    // Swipe Left: drag right-to-left -> go newer (towards today)
    if (diff > 45 && weekOffset > 0) {
      handleNextWeek();
    }
    // Swipe Right: drag left-to-right -> go older (previous week)
    else if (diff < -45) {
      handlePrevWeek();
    }
    setTouchStartX(null);
  };

  const loadData = async () => {
    if (!user) return;
    const since = startOfDay(subDays(new Date(), Number(range))).toISOString();
    try {
      const sQ = query(collection(db, "sales"), where("user_id", "==", user.uid));
      const purQ = query(collection(db, "purchases"), where("user_id", "==", user.uid));
      const suppQ = query(collection(db, "suppliers"), where("user_id", "==", user.uid));
      const custQ = query(collection(db, "customers"), where("user_id", "==", user.uid));
      const expQ = query(collection(db, "cash_transactions"), where("user_id", "==", user.uid));
      const wQ = query(collection(db, "stock_adjustments"), where("user_id", "==", user.uid));
      const vQ = query(collection(db, "vouchers"), where("user_id", "==", user.uid));

      const [sSnap, purSnap, suppSnap, custSnap, eSnap, wSnap, vSnap, accList, sInfo] = await Promise.all([
        getDocs(sQ),
        getDocs(purQ),
        getDocs(suppQ),
        getDocs(custQ),
        getDocs(expQ),
        getDocs(wQ),
        getDocs(vQ),
        getAccounts(user.uid),
        getShopInfo()
      ]);

      setShopInfo(sInfo);
      setAccounts(accList);
      setAllVouchers(vSnap.docs.map(d => ({ id: d.id, ...d.data() } as Voucher)));
      setSuppliers(suppSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setCustomers(custSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      // Store unfiltered data for monthly VAT and P&L calculations
      setAllSales(sSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setAllPurchases(purSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      const nonExpenseCategories = [
        "purchase", "purchases", "supplier_payment", "payment", "personal",
        "contra_bank_deposit", "contra_bank_withdrawal", "voucher_payment", "voucher_receipt",
        "fixed_asset", "loan_repayment"
      ];
      const allExp = eSnap.docs.map(d => d.data()).filter(tx => {
        if (tx.direction !== "out") return false;
        const cat = (tx.category || "").toLowerCase();
        if (nonExpenseCategories.includes(cat)) return false;
        if (tx.voucher_id) return false;
        if (tx.account_group && ["fixed_asset", "loan", "loan_repayment", "drawings", "capital"].includes(tx.account_group)) return false;
        return true;
      });
      const allLoss = wSnap.docs.map(d => d.data()).filter(d => d.responsibility === "loss");

      setAllExpenses(allExp);
      setAllWastage(allLoss);

      const s = sSnap.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => d.created_at >= since);
      const pur = purSnap.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => d.created_at >= since);
      const e = allExp.filter(tx => tx.created_at >= since);
      const wAll = allLoss.filter(d => d.created_at >= since);

      setSales(s);
      setPurchases(pur);
      setExpenses(e);
      setWastage(wAll.reduce((sum, r) => sum + Number(r.total_value || 0), 0));
    } catch (err: any) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
  }, [user, range]);

  const isVatShop = shopInfo?.is_vat_registered === true;

  const { periodStart, periodEnd, weekLabel } = useMemo(() => {
    const now = new Date();
    if (range === "7") {
      const end = weekOffset === 0
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
        : new Date(now.getFullYear(), now.getMonth(), now.getDate() - (weekOffset * 7), 23, 59, 59, 999);
      const start = startOfDay(subDays(end, 6));
      const isCurrentWeek = weekOffset === 0;
      const label = isCurrentWeek
        ? `${format(start, "dd MMM")} – ${format(end, "dd MMM")} (चालु हप्ता)`
        : `${format(start, "dd MMM")} – ${format(end, "dd MMM")}`;
      return { periodStart: start, periodEnd: end, weekLabel: label };
    }
    const start = startOfDay(subDays(now, Number(range)));
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { periodStart: start, periodEnd: end, weekLabel: "" };
  }, [range, weekOffset]);

  const overviewSales = useMemo(() => {
    const startIso = periodStart.toISOString();
    const endIso = periodEnd.toISOString();
    return allSales.filter(s => s.created_at >= startIso && s.created_at <= endIso);
  }, [allSales, periodStart, periodEnd]);

  const overviewPurchases = useMemo(() => {
    const startIso = periodStart.toISOString();
    const endIso = periodEnd.toISOString();
    return allPurchases.filter(p => p.created_at >= startIso && p.created_at <= endIso);
  }, [allPurchases, periodStart, periodEnd]);

  const overviewExpenses = useMemo(() => {
    const startIso = periodStart.toISOString();
    const endIso = periodEnd.toISOString();
    return allExpenses.filter(e => e.created_at >= startIso && e.created_at <= endIso);
  }, [allExpenses, periodStart, periodEnd]);

  const overviewWastage = useMemo(() => {
    const startIso = periodStart.toISOString();
    const endIso = periodEnd.toISOString();
    const wList = allWastage.filter(w => w.created_at >= startIso && w.created_at <= endIso);
    return wList.reduce((sum, r) => sum + Number(r.total_value || 0), 0);
  }, [allWastage, periodStart, periodEnd]);

  const overviewVouchers = useMemo(() => {
    const startIso = periodStart.toISOString();
    const endIso = periodEnd.toISOString();
    return allVouchers.filter(v => (v.date || v.created_at) >= startIso && (v.date || v.created_at) <= endIso);
  }, [allVouchers, periodStart, periodEnd]);

  const totals = useMemo(() => {
    const grossRevenue = overviewSales.reduce((s, r) => s + Number(r.total) + Number(r.discount || 0), 0);
    const discountAllowed = overviewSales.reduce((s, r) => s + Number(r.discount || 0), 0);
    const vatCollected = overviewSales.reduce((s, r) => s + Number(r.vat_amount || 0), 0);
    const discountReceived = overviewPurchases.reduce((s, r) => s + Number(r.discount || 0), 0);
    const revenue = overviewSales.reduce((s, r) => s + (Number(r.total || 0) - Number(r.vat_amount || 0)), 0);
    const cogs = overviewSales.reduce((s, r) => s + Number(r.cost_total || 0), 0);
    const exp = overviewExpenses.reduce((s, r) => s + Number(r.amount || 0), 0);
    
    // Add voucher expenses for the period
    const expAccounts = accounts.filter(a => a.type === "expense");
    let voucherExp = 0;
    expAccounts.forEach(e => {
      let bal = 0;
      overviewVouchers.forEach(v => {
        const impacts = getVoucherAccountImpacts(v);
        impacts.forEach(imp => {
          if (imp.account_id === e.id || (e.name && imp.account_name && e.name.trim().toLowerCase() === imp.account_name.trim().toLowerCase())) bal += (imp.debit - imp.credit);
        });
      });
      if (bal > 0) voucherExp += bal;
    });

    const totalExp = voucherExp + exp + overviewWastage;
    const gross = revenue - cogs;
    const net = gross + discountReceived - totalExp;
    return { grossRevenue, discountAllowed, vatCollected, discountReceived, revenue, cogs, gross, exp: totalExp, storeExp: exp + voucherExp, wastage: overviewWastage, net };
  }, [overviewSales, overviewPurchases, overviewExpenses, overviewVouchers, overviewWastage, accounts]);

  const vatTotals = useMemo(() => {
    const sMap = new Map(suppliers.map(s => [s.id, s]));
    const cMap = new Map(customers.map(c => [c.id, c]));

    // Sales (Output VAT)
    let taxableSales = 0;
    let outputVat = 0;
    let totalSalesWithVat = 0;
    let nonTaxableSales = 0;

    const salesList = sales.map(s => {
      const isTaxInv = s.invoice_type === "tax_invoice" || s.is_vat_invoice === true || Number(s.vat_amount) > 0;
      const nonTaxable = isTaxInv ? Number(s.non_taxable_amount || 0) : Number(s.total || 0);
      const taxable = isTaxInv ? Number(s.taxable_amount ?? ((Number(s.total || 0) - nonTaxable) / 1.13)) : 0;
      const vat = isTaxInv ? Number(s.vat_amount ?? (Number(s.total || 0) - taxable - nonTaxable)) : 0;
      const cust = s.customer_id ? cMap.get(s.customer_id) : null;
      const customerName = s.customer_name || cust?.name || "Walk-in Customer";
      const customerPan = s.buyer_pan || cust?.pan || "—";

      if (isTaxInv) {
        taxableSales += taxable;
        outputVat += vat;
        nonTaxableSales += nonTaxable;
        totalSalesWithVat += Number(s.total || 0);
      } else {
        nonTaxableSales += Number(s.total || 0);
      }

      return {
        ...s,
        isTaxInv,
        taxable,
        vat,
        customerName,
        customerPan
      };
    });

    // Purchases (Input VAT)
    let taxablePurchases = 0;
    let inputVat = 0;
    let totalPurchasesWithVat = 0;
    let nonTaxablePurchases = 0;

    const purchasesList = purchases.map(p => {
      const isVatBill = p.is_vat_bill === true || Number(p.vat_amount) > 0;
      const taxable = isVatBill ? Number(p.taxable_amount ?? (p.total / 1.13)) : Number(p.total || 0);
      const vat = isVatBill ? Number(p.vat_amount ?? (p.total - taxable)) : 0;
      const supp = p.supplier_id ? sMap.get(p.supplier_id) : null;
      const supplierName = p.supplier_name || supp?.name || "—";
      const supplierPan = p.supplier_pan || supp?.pan || "—";
      const billNo = p.supplier_bill_no || "—";

      if (isVatBill) {
        taxablePurchases += taxable;
        inputVat += vat;
        totalPurchasesWithVat += Number(p.total || 0);
      } else {
        nonTaxablePurchases += Number(p.total || 0);
      }

      return {
        ...p,
        isVatBill,
        taxable,
        vat,
        supplierName,
        supplierPan,
        billNo
      };
    });

    const netVat = outputVat - inputVat;

    return {
      taxableSales,
      outputVat,
      totalSalesWithVat,
      nonTaxableSales,
      taxablePurchases,
      inputVat,
      totalPurchasesWithVat,
      nonTaxablePurchases,
      netVat,
      salesList,
      purchasesList
    };
  }, [sales, purchases, suppliers, customers]);

  const MONTHS_EN = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];

  const vatMonthlyTotals = useMemo(() => {
    const sMap = new Map(suppliers.map(s => [s.id, s]));
    const cMap = new Map(customers.map(c => [c.id, c]));

    const isInMonth = (dateStr: string, y: number, m: number) => {
      if (!dateStr) return false;
      const d = new Date(dateStr);
      return d.getFullYear() === y && d.getMonth() === m;
    };
    const isBeforeMonth = (dateStr: string, y: number, m: number) => {
      if (!dateStr) return false;
      const d = new Date(dateStr);
      return d.getFullYear() < y || (d.getFullYear() === y && d.getMonth() < m);
    };

    // Carry forward: sum all months before selected
    let prevOutputVat = 0;
    let prevInputVat = 0;
    allSales.forEach(s => {
      if (!isBeforeMonth(s.created_at, vatMonth.year, vatMonth.month)) return;
      const isTaxInv = s.invoice_type === "tax_invoice" || s.is_vat_invoice === true || Number(s.vat_amount) > 0;
      if (isTaxInv) prevOutputVat += Number(s.vat_amount || 0);
    });
    allPurchases.forEach(p => {
      if (!isBeforeMonth(p.created_at, vatMonth.year, vatMonth.month)) return;
      const isVatBill = p.is_vat_bill === true || Number(p.vat_amount) > 0;
      if (isVatBill) prevInputVat += Number(p.vat_amount || 0);
    });
    const prevNet = prevOutputVat - prevInputVat;
    const openingCredit = prevNet < 0 ? Math.abs(prevNet) : 0;

    // Current month calculations
    let outputVat = 0, inputVat = 0, taxableSales = 0, taxablePurchases = 0;
    let totalSalesWithVat = 0, nonTaxableSales = 0, totalPurchasesWithVat = 0, nonTaxablePurchases = 0;
    const salesList: any[] = [];
    const purchasesList: any[] = [];

    allSales.forEach(s => {
      if (!isInMonth(s.created_at, vatMonth.year, vatMonth.month)) return;
      const isTaxInv = s.invoice_type === "tax_invoice" || s.is_vat_invoice === true || Number(s.vat_amount) > 0;
      const nonTaxable = isTaxInv ? Number(s.non_taxable_amount || 0) : Number(s.total || 0);
      const taxable = isTaxInv ? Number(s.taxable_amount ?? ((Number(s.total || 0) - nonTaxable) / 1.13)) : 0;
      const vat = isTaxInv ? Number(s.vat_amount ?? (Number(s.total || 0) - taxable - nonTaxable)) : 0;
      const cust = s.customer_id ? cMap.get(s.customer_id) : null;
      if (isTaxInv) { taxableSales += taxable; outputVat += vat; nonTaxableSales += nonTaxable; totalSalesWithVat += Number(s.total || 0); }
      else { nonTaxableSales += Number(s.total || 0); }
      salesList.push({ ...s, isTaxInv, taxable, vat, customerName: s.customer_name || cust?.name || "Walk-in Customer", customerPan: s.buyer_pan || cust?.pan || "—" });
    });

    allPurchases.forEach(p => {
      if (!isInMonth(p.created_at, vatMonth.year, vatMonth.month)) return;
      const isVatBill = p.is_vat_bill === true || Number(p.vat_amount) > 0;
      const taxable = isVatBill ? Number(p.taxable_amount ?? (Number(p.total || 0) / 1.13)) : Number(p.total || 0);
      const vat = isVatBill ? Number(p.vat_amount ?? (Number(p.total || 0) - taxable)) : 0;
      const supp = p.supplier_id ? sMap.get(p.supplier_id) : null;
      if (isVatBill) { taxablePurchases += taxable; inputVat += vat; totalPurchasesWithVat += Number(p.total || 0); }
      else { nonTaxablePurchases += Number(p.total || 0); }
      purchasesList.push({ ...p, isVatBill, taxable, vat, supplierName: p.supplier_name || supp?.name || "—", supplierPan: p.supplier_pan || supp?.pan || "—", billNo: p.supplier_bill_no || "—" });
    });

    const netAfterCredit = outputVat - inputVat - openingCredit;
    const netVat = netAfterCredit;
    const closingCredit = netAfterCredit < 0 ? Math.abs(netAfterCredit) : 0;
    const netPayable = netAfterCredit > 0 ? netAfterCredit : 0;

    return {
      outputVat, inputVat, taxableSales, taxablePurchases,
      totalSalesWithVat, nonTaxableSales, totalPurchasesWithVat, nonTaxablePurchases,
      openingCredit, netVat, netPayable, closingCredit,
      salesList, purchasesList
    };
  }, [allSales, allPurchases, vatMonth, suppliers, customers]);

  const goToPrevVatMonth = () => setVatMonth(prev =>
    prev.month === 0 ? { year: prev.year - 1, month: 11 } : { ...prev, month: prev.month - 1 }
  );
  const goToNextVatMonth = () => {
    const now = new Date();
    if (vatMonth.year === now.getFullYear() && vatMonth.month === now.getMonth()) return;
    setVatMonth(prev => prev.month === 11 ? { year: prev.year + 1, month: 0 } : { ...prev, month: prev.month + 1 });
  };
  const vatMonthLabel = `${MONTHS_EN[vatMonth.month]} ${vatMonth.year}`;

  const goToPrevPlMonth = () => setPlMonth(prev =>
    prev.month === 0 ? { year: prev.year - 1, month: 11 } : { ...prev, month: prev.month - 1 }
  );
  const goToNextPlMonth = () => {
    const now = new Date();
    if (plMonth.year === now.getFullYear() && plMonth.month === now.getMonth()) return;
    setPlMonth(prev => prev.month === 11 ? { year: prev.year + 1, month: 0 } : { ...prev, month: prev.month + 1 });
  };
  const plMonthLabel = `${MONTHS_EN[plMonth.month]} ${plMonth.year}`;

  const goToPrevRegMonth = () => {
    setRegPagePurchases(1);
    setRegPageSales(1);
    setRegMonth(prev =>
      prev.month === 0 ? { year: prev.year - 1, month: 11 } : { ...prev, month: prev.month - 1 }
    );
  };
  const goToNextRegMonth = () => {
    const now = new Date();
    if (regMonth.year === now.getFullYear() && regMonth.month === now.getMonth()) return;
    setRegPagePurchases(1);
    setRegPageSales(1);
    setRegMonth(prev => prev.month === 11 ? { year: prev.year + 1, month: 0 } : { ...prev, month: prev.month + 1 });
  };
  const currentFY = useMemo(() => getFiscalYearInfo(new Date()), []);
  const fyOptions = useMemo(() => getRecentFiscalYears(5), []);
  const plFiscalYear = useMemo(() => getFiscalYearForMonth(plMonth.year, plMonth.month), [plMonth]);
  const vatFiscalYear = useMemo(() => getFiscalYearForMonth(vatMonth.year, vatMonth.month), [vatMonth]);
  const regFiscalYear = useMemo(() => getFiscalYearForMonth(regMonth.year, regMonth.month), [regMonth]);
  const [annex13ShowAll, setAnnex13ShowAll] = useState(false);

  const annex13Data = useMemo(() => {
    const cMap = new Map(customers.map(c => [c.id, c]));
    const sMap = new Map(suppliers.map(s => [s.id, s]));

    type AnnexRow = {
      key: string;
      type: "sales" | "purchase";
      partyName: string;
      pan: string;
      billCount: number;
      nonTaxable: number;
      taxable: number;
      vat: number;
      total: number;
    };

    const grouped = new Map<string, AnnexRow>();

    allSales.forEach(s => {
      if (!isDateInFiscalYear(s.created_at, vatFiscalYear.bsStartYear)) return;
      const cust = s.customer_id ? cMap.get(s.customer_id) : null;
      const partyName = (s.customer_name || cust?.name || "").trim();
      const pan = (s.buyer_pan || cust?.pan || "").trim();
      if (!partyName && !pan) return; // Skip anonymous walk-in sales without party or PAN
      if (partyName.toLowerCase() === "walk-in" || partyName.toLowerCase() === "walk-in customer") {
        if (!pan) return;
      }

      const key = `sales_${pan || partyName.toLowerCase()}`;
      const total = Number(s.total || 0);
      const vat = Number(s.vat_amount || 0);
      const taxable = s.taxable_amount !== undefined && s.taxable_amount !== null
        ? Number(s.taxable_amount)
        : (vat > 0 ? Math.max(0, total - vat) : 0);
      const nonTaxable = s.non_taxable_amount !== undefined && s.non_taxable_amount !== null
        ? Number(s.non_taxable_amount)
        : (vat > 0 ? 0 : total);

      const prev = grouped.get(key) || {
        key,
        type: "sales" as const,
        partyName: partyName || `PAN ${pan}`,
        pan: pan || "—",
        billCount: 0,
        nonTaxable: 0,
        taxable: 0,
        vat: 0,
        total: 0
      };
      prev.billCount += 1;
      prev.nonTaxable += nonTaxable;
      prev.taxable += taxable;
      prev.vat += vat;
      prev.total += total;
      grouped.set(key, prev);
    });

    allPurchases.forEach(p => {
      if (!isDateInFiscalYear(p.created_at, vatFiscalYear.bsStartYear)) return;
      const supp = p.supplier_id ? sMap.get(p.supplier_id) : null;
      const partyName = (p.supplier_name || supp?.name || "").trim();
      const pan = (p.supplier_pan || supp?.pan || "").trim();
      if (!partyName && !pan) return;

      const key = `purchase_${pan || partyName.toLowerCase()}`;
      const total = Number(p.total || 0);
      const vat = Number(p.vat_amount ?? (p.is_vat_bill ? +(total - total / 1.13).toFixed(2) : 0));
      const taxable = p.taxable_amount !== undefined && p.taxable_amount !== null
        ? Number(p.taxable_amount)
        : (vat > 0 ? Math.max(0, total - vat) : 0);
      const nonTaxable = p.non_taxable_amount !== undefined && p.non_taxable_amount !== null
        ? Number(p.non_taxable_amount)
        : (vat > 0 ? 0 : total);

      const prev = grouped.get(key) || {
        key,
        type: "purchase" as const,
        partyName: partyName || `PAN ${pan}`,
        pan: pan || "—",
        billCount: 0,
        nonTaxable: 0,
        taxable: 0,
        vat: 0,
        total: 0
      };
      prev.billCount += 1;
      prev.nonTaxable += nonTaxable;
      prev.taxable += taxable;
      prev.vat += vat;
      prev.total += total;
      grouped.set(key, prev);
    });

    const allRows = Array.from(grouped.values()).sort((a, b) => b.total - a.total);
    const overThreshold = allRows.filter(r => (r.nonTaxable + r.taxable) >= 100000 || r.total >= 100000);
    return {
      rows: annex13ShowAll ? allRows : overThreshold,
      totalAllCount: allRows.length,
      overThresholdCount: overThreshold.length
    };
  }, [allSales, allPurchases, customers, suppliers, vatFiscalYear, annex13ShowAll]);

  const exportAnnex13Excel = async () => {
    try {
      const XLSX = await import("xlsx");
      const sheetRows = annex13Data.rows.map((r, idx) => ({
        "S.N. (क्र.सं.)": idx + 1,
        "Type (प्रकार)": r.type === "sales" ? "Sales (बिक्री)" : "Purchase (खरिद)",
        "Party Name (पार्टीको नाम)": r.partyName,
        "PAN / VAT No.": r.pan,
        "Bill Count (बिल संख्या)": r.billCount,
        "Non-Taxable (कर छुट)": +r.nonTaxable.toFixed(2),
        "Taxable Amount (करयोग्य)": +r.taxable.toFixed(2),
        "13% VAT (भ्याट)": +r.vat.toFixed(2),
        "Total Amount (कुल रकम)": +r.total.toFixed(2)
      }));
      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Annex-13");
      const safeFy = vatFiscalYear.shortCode.replace("/", "-");
      XLSX.writeFile(wb, `IRD_Annex13_FY_${safeFy}.xlsx`);
      toast.success(`Annex-13 Excel (${annex13Data.rows.length} parties) exported!`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to export Annex-13");
    }
  };

  const regMonthLabel = regPeriodMode === "all"
    ? "सबै समय (All Records)"
    : regPeriodMode === "fy"
      ? `पूरा ${regFiscalYear.labelNp} (${regFiscalYear.labelEn})`
      : `${MONTHS_EN[regMonth.month]} ${regMonth.year}`;

  const plPeriodLabel = plPeriodMode === "month"
    ? plMonthLabel
    : plPeriodMode === "fy"
      ? `पूरा ${plFiscalYear.labelNp} (${plFiscalYear.labelEn})`
      : `अघिल्लो ${range} दिन (Last ${range} Days)`;

  const handleSelectRegFiscalYear = (fy: FiscalYearInfo) => {
    setRegPagePurchases(1);
    setRegPageSales(1);
    if (fy.bsStartYear === currentFY.bsStartYear) {
      const now = new Date();
      setRegMonth({ year: now.getFullYear(), month: now.getMonth() });
    } else {
      setRegMonth({ year: fy.startDate.getFullYear(), month: 7 });
    }
  };

  const handleSelectPlFiscalYear = (fy: FiscalYearInfo) => {
    if (fy.bsStartYear === currentFY.bsStartYear) {
      const now = new Date();
      setPlMonth({ year: now.getFullYear(), month: now.getMonth() });
    } else {
      setPlMonth({ year: fy.startDate.getFullYear(), month: 7 });
    }
  };

  const handleSelectVatFiscalYear = (fy: FiscalYearInfo) => {
    if (fy.bsStartYear === currentFY.bsStartYear) {
      const now = new Date();
      setVatMonth({ year: now.getFullYear(), month: now.getMonth() });
    } else {
      setVatMonth({ year: fy.startDate.getFullYear(), month: 7 });
    }
  };

  const regMonthlyTotals = useMemo(() => {
    const sMap = new Map(suppliers.map(s => [s.id, s]));
    const cMap = new Map(customers.map(c => [c.id, c]));

    const isInMonth = (dateStr: string, y: number, m: number) => {
      if (!dateStr) return false;
      const d = new Date(dateStr);
      return d.getFullYear() === y && d.getMonth() === m;
    };

    const salesList: any[] = [];
    const purchasesList: any[] = [];
    let totalSalesAmount = 0;
    let totalPurchasesAmount = 0;

    allSales.forEach(s => {
      if (regPeriodMode === "month" && !isInMonth(s.created_at, regMonth.year, regMonth.month)) return;
      if (regPeriodMode === "fy" && !isDateInFiscalYear(s.created_at, regFiscalYear.bsStartYear)) return;
      const cust = s.customer_id ? cMap.get(s.customer_id) : null;
      const customerName = s.customer_name || cust?.name || "Walk-in Customer";
      const customerPan = s.buyer_pan || cust?.pan || "—";
      const billNo = s.bill_no || s.id?.slice(-6)?.toUpperCase() || "—";
      const total = Number(s.total || 0);
      totalSalesAmount += total;
      salesList.push({
        ...s,
        customerName,
        customerPan,
        billNo,
        total
      });
    });

    allPurchases.forEach(p => {
      if (regPeriodMode === "month" && !isInMonth(p.created_at, regMonth.year, regMonth.month)) return;
      if (regPeriodMode === "fy" && !isDateInFiscalYear(p.created_at, regFiscalYear.bsStartYear)) return;
      const supp = p.supplier_id ? sMap.get(p.supplier_id) : null;
      const supplierName = p.supplier_name || supp?.name || "—";
      const supplierPan = p.supplier_pan || supp?.pan || "—";
      const billNo = p.supplier_bill_no || "—";
      const voucherNo = p.voucher_no || p.id?.slice(-6)?.toUpperCase() || "—";
      const total = Number(p.total || 0);
      totalPurchasesAmount += total;
      purchasesList.push({
        ...p,
        supplierName,
        supplierPan,
        billNo,
        voucherNo,
        total
      });
    });

    salesList.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    purchasesList.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return {
      salesList,
      purchasesList,
      totalSalesAmount,
      totalPurchasesAmount
    };
  }, [allSales, allPurchases, suppliers, customers, regMonth, regPeriodMode, regFiscalYear]);

  const filteredRegSales = useMemo(() => {
    const q = regSearch.trim().toLowerCase();
    if (!q) return regMonthlyTotals.salesList;
    return regMonthlyTotals.salesList.filter(s =>
      (s.billNo && s.billNo.toLowerCase().includes(q)) ||
      (s.customerName && s.customerName.toLowerCase().includes(q)) ||
      (s.customerPan && s.customerPan.toLowerCase().includes(q)) ||
      (s.payment_mode && s.payment_mode.toLowerCase().includes(q)) ||
      (s.id && s.id.toLowerCase().includes(q))
    );
  }, [regMonthlyTotals.salesList, regSearch]);

  const filteredRegPurchases = useMemo(() => {
    const q = regSearch.trim().toLowerCase();
    if (!q) return regMonthlyTotals.purchasesList;
    return regMonthlyTotals.purchasesList.filter(p =>
      (p.voucherNo && p.voucherNo.toLowerCase().includes(q)) ||
      (p.billNo && p.billNo.toLowerCase().includes(q)) ||
      (p.supplierName && p.supplierName.toLowerCase().includes(q)) ||
      (p.supplierPan && p.supplierPan.toLowerCase().includes(q)) ||
      (p.payment_mode && p.payment_mode.toLowerCase().includes(q)) ||
      (p.id && p.id.toLowerCase().includes(q))
    );
  }, [regMonthlyTotals.purchasesList, regSearch]);

  const REG_PAGE_SIZE = 25;
  const pagedRegPurchases = useMemo(() => {
    const start = (regPagePurchases - 1) * REG_PAGE_SIZE;
    return filteredRegPurchases.slice(start, start + REG_PAGE_SIZE);
  }, [filteredRegPurchases, regPagePurchases]);

  const pagedRegSales = useMemo(() => {
    const start = (regPageSales - 1) * REG_PAGE_SIZE;
    return filteredRegSales.slice(start, start + REG_PAGE_SIZE);
  }, [filteredRegSales, regPageSales]);

  const totalPurPages = Math.max(1, Math.ceil(filteredRegPurchases.length / REG_PAGE_SIZE));
  const totalSalePages = Math.max(1, Math.ceil(filteredRegSales.length / REG_PAGE_SIZE));

  const taxCompliance = useMemo(() => {
    const now = new Date();
    const oneYearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
    const annualSalesList = allSales.filter(s => s.created_at && new Date(s.created_at) >= oneYearAgo);
    const annualSales = annualSalesList.reduce((sum, s) => sum + (Number(s.total || 0) - Number(s.vat_amount || 0)), 0);
    const annualCogs = annualSalesList.reduce((sum, s) => sum + Number(s.cost_total || 0), 0);
    const annualExp = allExpenses
      .filter(e => e.created_at && new Date(e.created_at) >= oneYearAgo)
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const annualNetProfit = Math.max(0, annualSales - annualCogs - annualExp);

    const localTier = shopInfo?.local_level_type || "municipality";
    const nature = shopInfo?.business_nature || "general_trading";
    const marital = shopInfo?.marital_status || "single";
    const entity = shopInfo?.entity_type || "proprietorship";
    const isVatShop = Boolean(shopInfo?.is_vat_registered);

    const isServiceOrHotel = nature === "services" || nature === "hotel_restaurant" || nature === "transport_logistics";
    const isGoldJewellery = nature === "gold_silver";
    const isHardwareSanitary = nature === "hardware_sanitary";
    const isUrbanArea = localTier === "metropolitan" || localTier === "municipality";

    // Mandatory VAT logic according to Nepal VAT Regulations (अनुसूची / नियम ७)
    let vatThreshold = 5000000;
    let vatThresholdLabel = "रु ५० लाख (वस्तु/व्यापार)";
    let vatSpecificNotice = "";

    if (isGoldJewellery) {
      vatThreshold = isUrbanArea ? 0 : 5000000;
      vatThresholdLabel = isUrbanArea ? "सहरी क्षेत्रमा सुनचाँदी अनिवार्य भ्याट" : "रु ५० लाख";
      vatSpecificNotice = "मूल्य अभिवृद्धि कर नियमावली अनुसार सहरी क्षेत्रमा सुन, चाँदी तथा बहुमूल्य गहना कारोबार गर्ने पसलहरू सुरुदेखि नै अनिवार्य भ्याट (VAT) मा दर्ता हुनुपर्ने र १० लाख माथिका गहनामा २% विलासिता शुल्क लाग्ने कानुनी व्यवस्था छ।";
    } else if (isHardwareSanitary && isUrbanArea) {
      vatThreshold = 0;
      vatThresholdLabel = "सहरी क्षेत्रमा हार्डवेयर अनिवार्य भ्याट";
      vatSpecificNotice = "सहरी क्षेत्रमा निर्माण सामग्री, हार्डवेयर, मार्बल तथा सेनिटरी व्यवसाय कारोबार रकम जतिसुकै भए पनि अनिवार्य भ्याटको दायरामा पर्दछ।";
    } else if (isServiceOrHotel) {
      vatThreshold = 2000000;
      vatThresholdLabel = "रु २० लाख (सेवा/होटल/परामर्श)";
    }

    const vatCrossed = vatThreshold === 0 ? true : annualSales >= vatThreshold;
    const vatAlert = !isVatShop && vatCrossed;

    let category: "D-01" | "D-02" | "D-03" = "D-01";
    let categoryTitle = "D-01 (सङ्क्षिप्त कर / Presumptive Tax)";
    let categoryDesc = "वार्षिक ३० लाखसम्मको कारोबार हुने साना व्यवसायी (D-01)";
    let estimatedTax = 0;
    let taxBasisExplanation = "";
    let filingPeriod = "पुस मसान्तभित्र (वार्षिक)";
    let progressPercent = 0;

    if (isVatShop) {
      // Once VAT Registered, business is LEGALLY a Regular Taxpayer (D-03) under Nepal Income Tax Act
      category = "D-03";
      // Dynamic progress towards 1 Crore milestone (100% at 1 Crore)
      progressPercent = Math.min(100, Math.round((annualSales / 10000000) * 100));
      categoryTitle = "D-03 (नियमित भ्याट करदाता / Regular VAT)";
      categoryDesc = "भ्याट दर्ता भएकाले D-01/D-02 लागू हुँदैन। मासिक भ्याट दाखिला तथा वर्षको अन्त्यमा P&L खुद नाफामा आयकर लाग्नेछ।";
      filingPeriod = "मासिक भ्याट (प्रत्येक २५ गते) + वार्षिक आयकर (असोज मसान्त)";

      const netProfit = annualNetProfit;
      let calculatedTax = 0;

      if (entity === "pvt_ltd") {
        calculatedTax = Math.round(netProfit * 0.25);
        taxBasisExplanation = "प्राइभेट लिमिटेड कम्पनी: खुद नाफाको २५% संस्थागत आयकर (मासिक भ्याट दायित्व VAT ट्याबमा हेर्नुहोस्)";
      } else {
        const isMarried = marital === "married";
        const basicLimit = isMarried ? 600000 : 500000;

        if (netProfit <= 0) {
          calculatedTax = 0;
          taxBasisExplanation = "खुद नाफा नभएको/नोक्सान भएकोले आयकर शून्य (मासिक भ्याट छुट्टै बुझाउनुपर्नेछ)";
        } else if (netProfit <= basicLimit) {
          calculatedTax = Math.round(netProfit * 0.01);
          taxBasisExplanation = `भ्याट दर्ता व्यक्तिगत खुद नाफा रु ${fmt(netProfit)} मा १% सामाजिक सुरक्षा कर`;
        } else {
          calculatedTax += basicLimit * 0.01;
          let remaining = netProfit - basicLimit;

          const slab2 = Math.min(remaining, 200000);
          calculatedTax += slab2 * 0.10;
          remaining -= slab2;

          if (remaining > 0) {
            const slab3Limit = isMarried ? 300000 : 300000;
            const slab3 = Math.min(remaining, slab3Limit);
            calculatedTax += slab3 * 0.20;
            remaining -= slab3;
          }

          if (remaining > 0) {
            const slab4Limit = isMarried ? 900000 : 1000000;
            const slab4 = Math.min(remaining, slab4Limit);
            calculatedTax += slab4 * 0.30;
            remaining -= slab4;
          }

          if (remaining > 0) {
            calculatedTax += remaining * 0.36;
          }

          taxBasisExplanation = `भ्याट दर्ता आयकर स्ल्याब (${isMarried ? "विवाहित ६L छुट" : "एकल ५L छुट"} अनुसार खुद नाफा रु ${fmt(netProfit)} मा)`;
        }
      }
      estimatedTax = Math.round(calculatedTax);
    } else if (annualSales <= 3000000) {
      // Non-VAT, <= 30 Lakhs
      category = "D-01";
      progressPercent = Math.min(100, Math.round((annualSales / 3000000) * 100));
      categoryTitle = "D-01 (सङ्क्षिप्त कर / Presumptive)";
      if (localTier === "metropolitan") {
        estimatedTax = 7500;
        taxBasisExplanation = "महानगर / उपमहानगरपालिका अन्तर्गत वार्षिक एकमुष्ट रु ७,५००";
      } else if (localTier === "rural_municipality") {
        estimatedTax = 2500;
        taxBasisExplanation = "गाउँपालिका क्षेत्र अन्तर्गत वार्षिक एकमुष्ट रु २,५००";
      } else {
        estimatedTax = 4000;
        taxBasisExplanation = "नगरपालिका क्षेत्र अन्तर्गत वार्षिक एकमुष्ट रु ४,०००";
      }
      categoryDesc = "३० लाखसम्म कारोबार: कुनै अडिट नचाहिने, तोकिएको एकमुष्ट रकम तिरेर चुक्ता हुने।";
      filingPeriod = "पुस मसान्तभित्र (वार्षिक कर चुक्ता)";
    } else if (annualSales <= 10000000) {
      // Non-VAT, 30L to 1 Crore
      category = "D-02";
      progressPercent = Math.min(100, Math.round(((annualSales - 3000000) / 7000000) * 100));
      categoryTitle = "D-02 (कारोबारमा आधारित कर / Turnover Tax)";
      filingPeriod = "चौमासिक (प्रत्येक ४ महिनामा बुझाउने)";

      if (nature === "low_margin") {
        const rate = 0.0025;
        estimatedTax = Math.round(annualSales * rate);
        taxBasisExplanation = "ग्यास, चुरोट, बिँडी आदि (न्यून नाफा ३% सम्म) - कारोबारको ०.२५%";
      } else if (isServiceOrHotel) {
        const rate = 0.02;
        estimatedTax = Math.round(annualSales * rate);
        taxBasisExplanation = "होटल, क्याफे, रेस्टुरेन्ट वा सेवा व्यवसाय - कारोबारको २.००%";
      } else if (nature === "auto_workshop") {
        const rate = 0.02;
        estimatedTax = Math.round(annualSales * rate);
        taxBasisExplanation = "वर्कसप, ग्यारेज तथा मर्मत सेवा - कारोबारको २.००% (पार्ट्स बिक्रीमा ०.७५%)";
      } else if (nature === "pharmacy_health") {
        const rate = 0.0075;
        estimatedTax = Math.round(annualSales * rate);
        taxBasisExplanation = "औषधि पसल / फार्मेसी (औषधि भ्याट छुट) - कारोबारको ०.७५%";
      } else if (nature === "hardware_sanitary") {
        const rate = 0.0075;
        estimatedTax = Math.round(annualSales * rate);
        taxBasisExplanation = "हार्डवेयर, सेनिटरी तथा निर्माण सामग्री - कारोबारको ०.७५% (सहरी क्षेत्रमा भ्याट अनिवार्य)";
      } else if (nature === "gold_silver") {
        const rate = 0.0075;
        estimatedTax = Math.round(annualSales * rate);
        taxBasisExplanation = "सुन चाँदी तथा गहना व्यापार - कारोबारको ०.७५% (सहरी क्षेत्रमा अनिवार्य भ्याट लागू)";
      } else if (nature === "manufacturing") {
        category = "D-03";
        categoryTitle = "D-03 (उत्पादन उद्योग / Audited P&L)";
        taxBasisExplanation = "साना उत्पादन तथा घरेलु उद्योग - आयव्यय (P&L) खुद नाफामा आधारित";
      } else {
        const rate = 0.0075;
        estimatedTax = Math.round(annualSales * rate);
        taxBasisExplanation = "सामान्य खुद्रा/थोक व्यापार (किराना, फेन्सी, आदि) - कारोबारको ०.७५%";
      }
      categoryDesc = "३० लाख देखि १ करोडसम्म कारोबार: अडिट बिना सिधै कारोबार रकममा निश्चित % कर।";
    } else {
      // Non-VAT, > 1 Crore
      category = "D-03";
      progressPercent = 100;
      categoryTitle = "D-03 (नियमित करदाता / Audited P&L)";
      categoryDesc = "१ करोडभन्दा माथि वा स्वेच्छिक अडिट: आयव्यय हिसाब (P&L) बाट खुद नाफामा कर।";
      filingPeriod = "असोज मसान्तभित्र (अडिट रिपोर्ट सहित)";

      const netProfit = annualNetProfit;
      let calculatedTax = 0;

      if (entity === "pvt_ltd") {
        calculatedTax = Math.round(netProfit * 0.25);
        taxBasisExplanation = "प्राइभेट लिमिटेड कम्पनी: खुद नाफाको २५% संस्थागत कर (Corporate Tax)";
      } else {
        const isMarried = marital === "married";
        const basicLimit = isMarried ? 600000 : 500000;

        if (netProfit <= basicLimit) {
          calculatedTax = Math.round(netProfit * 0.01);
          taxBasisExplanation = `${isMarried ? "विवाहित पहिलो ६ लाख" : "एकल पहिलो ५ लाख"} सम्म १% सामाजिक सुरक्षा कर`;
        } else {
          calculatedTax += basicLimit * 0.01;
          let remaining = netProfit - basicLimit;

          const slab2 = Math.min(remaining, 200000);
          calculatedTax += slab2 * 0.10;
          remaining -= slab2;

          if (remaining > 0) {
            const slab3Limit = isMarried ? 300000 : 300000;
            const slab3 = Math.min(remaining, slab3Limit);
            calculatedTax += slab3 * 0.20;
            remaining -= slab3;
          }

          if (remaining > 0) {
            const slab4Limit = isMarried ? 900000 : 1000000;
            const slab4 = Math.min(remaining, slab4Limit);
            calculatedTax += slab4 * 0.30;
            remaining -= slab4;
          }

          if (remaining > 0) {
            calculatedTax += remaining * 0.36;
          }

          taxBasisExplanation = `व्यक्तिगत आयकर स्ल्याब (${isMarried ? "विवाहित रु ६ लाख छुट" : "एकल रु ५ लाख छुट"} अनुसार खुद नाफा रु ${fmt(netProfit)} मा)`;
        }
      }
      estimatedTax = Math.round(calculatedTax);
    }

    return {
      annualSales,
      category,
      categoryTitle,
      categoryDesc,
      estimatedTax,
      taxBasisExplanation,
      filingPeriod,
      progressPercent,
      vatAlert,
      vatCrossed,
      vatThreshold,
      vatThresholdLabel,
      vatSpecificNotice,
      localTier,
      nature,
      marital,
      entity,
      isVatShop
    };
  }, [allSales, allExpenses, shopInfo]);

  const handleReprintSale = async (s: any) => {
    if (!shopInfo) return;
    try {
      const cust = s.customer_id ? customers.find(c => c.id === s.customer_id) : null;
      const customerName = s.customer_name || cust?.name || "Walk-in Customer";
      const customerPan = s.buyer_pan || cust?.pan || null;
      const customerPhone = s.buyer_phone || cust?.phone || null;
      const customerAddress = s.buyer_address || cust?.address || null;

      let rawItems = Array.isArray(s.items) && s.items.length > 0
        ? s.items
        : Array.isArray(s.order_items) && s.order_items.length > 0
          ? s.order_items
          : [];

      if (rawItems.length === 0 && s.id) {
        try {
          const siQ = query(collection(db, "sale_items"), where("sale_id", "==", s.id));
          const siSnap = await getDocs(siQ);
          if (!siSnap.empty) {
            rawItems = siSnap.docs.map(d => d.data());
          }
        } catch (err) {
          console.error("Error fetching sale_items", err);
        }
      }

      // Resolve HS Code from items or fetch from products collection
      const missingSaleHsProductIds = new Set<string>();
      const missingSaleHsProductNames = new Set<string>();

      rawItems.forEach((it: any) => {
        const hs = (it.hs_code || "").trim();
        if (!hs) {
          if (it.product_id) missingSaleHsProductIds.add(it.product_id);
          const pName = (it.product_name || it.name || "").trim();
          if (pName) missingSaleHsProductNames.add(pName);
        }
      });

      const saleProductHsMap: Record<string, string> = {};

      if (missingSaleHsProductIds.size > 0) {
        const prodIdArr = Array.from(missingSaleHsProductIds);
        for (let i = 0; i < prodIdArr.length; i += 10) {
          const chunk = prodIdArr.slice(i, i + 10);
          try {
            const pQuery = query(collection(db, "products"), where("__name__", "in", chunk));
            const pSnap = await getDocs(pQuery);
            pSnap.docs.forEach(pd => {
              const d = pd.data();
              if (d.hs_code) {
                saleProductHsMap[pd.id] = d.hs_code.trim();
                if (d.name) saleProductHsMap[d.name.trim().toLowerCase()] = d.hs_code.trim();
              }
            });
          } catch (e) {
            console.error("Error fetching product hs_code by ID for sale", e);
          }
        }
      }

      for (const name of Array.from(missingSaleHsProductNames)) {
        if (!saleProductHsMap[name.toLowerCase()]) {
          try {
            const pQuery = query(collection(db, "products"), where("name", "==", name));
            const pSnap = await getDocs(pQuery);
            if (!pSnap.empty) {
              const d = pSnap.docs[0].data();
              if (d.hs_code) {
                saleProductHsMap[name.toLowerCase()] = d.hs_code.trim();
              }
            }
          } catch (_) {}
        }
      }

      const itemsList = rawItems.map((it: any) => {
        const pName = (it.product_name || it.name || "Item").trim();
        const resolvedHs = (it.hs_code || (it.product_id ? saleProductHsMap[it.product_id] : "") || saleProductHsMap[pName.toLowerCase()] || "").trim() || undefined;

        const price = Number(it.sell_price ?? it.price ?? it.rate ?? 0);
        const qty = Number(it.qty ?? it.quantity ?? 1);
        const total = Number(it.total ?? (qty * price));

        return {
          product_name: pName,
          qty,
          unit: it.unit || "pcs",
          price,
          total,
          hs_code: resolvedHs
        };
      });

      const isTaxInv = s.invoice_type === "tax_invoice" || s.is_vat_invoice === true || Number(s.vat_amount) > 0;

      printSaleInvoice({
        shop: shopInfo,
        customer: {
          name: customerName,
          phone: customerPhone,
          pan: customerPan,
          address: customerAddress
        },
        billNo: s.bill_no || s.id?.slice(-6)?.toUpperCase() || "—",
        date: s.created_at ? new Date(s.created_at) : new Date(),
        paymentMode: s.payment_mode || "cash",
        paidVia: s.paid_via || null,
        items: itemsList,
        subtotal: s.subtotal ? Number(s.subtotal) : undefined,
        discount: s.discount ? Number(s.discount) : undefined,
        discountPercent: s.discount_percent ?? undefined,
        nonTaxableAmount: s.non_taxable_amount ? Number(s.non_taxable_amount) : undefined,
        taxableAmount: s.taxable_amount ? Number(s.taxable_amount) : undefined,
        vatAmount: s.vat_amount ? Number(s.vat_amount) : undefined,
        total: Number(s.total || 0),
        paidAmount: s.paid_amount !== undefined ? Number(s.paid_amount) : Number(s.total || 0),
        dueAmount: s.due_amount !== undefined ? Number(s.due_amount) : 0,
        tenderedAmount: s.tendered !== undefined ? Number(s.tendered) : undefined,
        changeAmount: s.change !== undefined ? Number(s.change) : undefined,
        isVatInvoice: isTaxInv,
        invoiceType: s.invoice_type || (isTaxInv ? "tax_invoice" : undefined),
        note: s.note,
        preparedBy: s.prepared_by || (user?.displayName) || shopInfo.owner_name || null,
        isCopy: true,
        printCount: Number(s.print_count || 1) + 1
      });
    } catch (err: any) {
      console.error(err);
      toast.error("बिल प्रिन्ट गर्न समस्या भयो: " + (err.message || err));
    }
  };

  const handleReprintPurchase = async (p: any) => {
    if (!shopInfo) return;
    try {
      const supp = p.supplier_id ? suppliers.find(s => s.id === p.supplier_id) : null;
      const supplierName = p.supplier_name || supp?.name || "Supplier";
      const supplierPan = p.supplier_pan || supp?.pan || null;
      const supplierPhone = p.supplier_phone || supp?.phone || null;
      const supplierAddress = p.supplier_address || supp?.address || null;

      let rawItems = Array.isArray(p.items) && p.items.length > 0
        ? p.items
        : Array.isArray(p.order_items) && p.order_items.length > 0
          ? p.order_items
          : [];

      if (rawItems.length === 0 && p.id) {
        try {
          const piQ = query(collection(db, "purchase_items"), where("purchase_id", "==", p.id));
          const piSnap = await getDocs(piQ);
          if (!piSnap.empty) {
            rawItems = piSnap.docs.map(d => d.data());
          }
        } catch (err) {
          console.error("Error fetching purchase_items", err);
        }
      }

      // Resolve HS Code from items or fetch from products collection
      const missingHsProductIds = new Set<string>();
      const missingHsProductNames = new Set<string>();

      rawItems.forEach((it: any) => {
        const hs = (it.hs_code || "").trim();
        if (!hs) {
          if (it.product_id) missingHsProductIds.add(it.product_id);
          const pName = (it.product_name || it.name || "").trim();
          if (pName) missingHsProductNames.add(pName);
        }
      });

      const productHsMap: Record<string, string> = {};

      if (missingHsProductIds.size > 0) {
        const prodIdArr = Array.from(missingHsProductIds);
        for (let i = 0; i < prodIdArr.length; i += 10) {
          const chunk = prodIdArr.slice(i, i + 10);
          try {
            const pQuery = query(collection(db, "products"), where("__name__", "in", chunk));
            const pSnap = await getDocs(pQuery);
            pSnap.docs.forEach(pd => {
              const d = pd.data();
              if (d.hs_code) {
                productHsMap[pd.id] = d.hs_code.trim();
                if (d.name) productHsMap[d.name.trim().toLowerCase()] = d.hs_code.trim();
              }
            });
          } catch (e) {
            console.error("Error fetching product hs_code by ID", e);
          }
        }
      }

      for (const name of Array.from(missingHsProductNames)) {
        if (!productHsMap[name.toLowerCase()]) {
          try {
            const pQuery = query(collection(db, "products"), where("name", "==", name));
            const pSnap = await getDocs(pQuery);
            if (!pSnap.empty) {
              const d = pSnap.docs[0].data();
              if (d.hs_code) {
                productHsMap[name.toLowerCase()] = d.hs_code.trim();
              }
            }
          } catch (_) {}
        }
      }

      const itemsList = rawItems.map((it: any) => {
        const pName = (it.product_name || it.name || "Item").trim();
        const resolvedHs = (it.hs_code || (it.product_id ? productHsMap[it.product_id] : "") || productHsMap[pName.toLowerCase()] || "").trim() || undefined;

        return {
          product_name: pName,
          qty: Number(it.qty ?? it.quantity ?? 1),
          unit: it.unit || "pcs",
          price: Number(it.cost_price ?? it.price ?? it.buy_price ?? 0),
          total: Number(it.total ?? (Number(it.qty ?? it.quantity ?? 1) * Number(it.cost_price ?? it.price ?? 0))),
          hs_code: resolvedHs
        };
      });

      const isVatBill = p.is_vat_bill === true || Number(p.vat_amount) > 0;

      printPurchaseVoucher({
        shop: shopInfo,
        supplier: {
          name: supplierName,
          phone: supplierPhone,
          pan: supplierPan,
          address: supplierAddress
        },
        voucherNo: p.voucher_no || p.id?.slice(-6)?.toUpperCase() || "—",
        supplierBillNo: p.supplier_bill_no,
        date: p.created_at ? new Date(p.created_at) : new Date(),
        paymentMode: p.payment_mode || "cash",
        paidVia: p.paid_via || null,
        items: itemsList,
        subtotal: p.subtotal ? Number(p.subtotal) : undefined,
        discount: p.discount ? Number(p.discount) : undefined,
        discountPercent: p.discount_percent ?? undefined,
        taxableAmount: p.taxable_amount ? Number(p.taxable_amount) : undefined,
        vatAmount: p.vat_amount ? Number(p.vat_amount) : undefined,
        total: Number(p.total || 0),
        paidAmount: p.amount_paid !== undefined ? Number(p.amount_paid) : (p.paid_amount !== undefined ? Number(p.paid_amount) : Number(p.total || 0)),
        dueAmount: p.due_amount !== undefined ? Number(p.due_amount) : 0,
        note: p.note,
        isVatBill,
        preparedBy: p.prepared_by || p.entered_by || (user?.displayName) || shopInfo.owner_name || null
      });
    } catch (err: any) {
      console.error(err);
      toast.error("खरिद भौचर प्रिन्ट गर्न समस्या भयो: " + (err.message || err));
    }
  };

  const handlePrintRegistersReport = () => {
    if (!shopInfo) return;
    const preparedByName = (shopInfo.owner_name || user?.displayName || "").trim();
    const reportDateBS = formatNepaliDate(new Date());
    const reportDateAD = format(new Date(), "dd/MM/yyyy, hh:mm a");
    const dateFormatted = `${reportDateBS} (${reportDateAD})`;

    const purchaseRows = regMonthlyTotals.purchasesList.map((p, idx) => `
      <tr>
        <td style="text-align:center; width:35px; border:1px solid #111; padding:5px 6px;">${idx + 1}</td>
        <td style="white-space:nowrap; border:1px solid #111; padding:5px 6px;">${p.created_at ? (formatNepaliDate(p.created_at) || format(new Date(p.created_at), "dd/MM/yyyy")) : "—"}</td>
        <td style="text-align:center; font-family:monospace; border:1px solid #111; padding:5px 6px;">${escapeHtml(p.voucherNo)}</td>
        <td style="border:1px solid #111; padding:5px 6px;"><strong>${escapeHtml(p.supplierName)}</strong></td>
        <td style="text-align:center; font-family:monospace; border:1px solid #111; padding:5px 6px;">${escapeHtml(p.supplierPan)}</td>
        <td style="text-align:center; border:1px solid #111; padding:5px 6px;">${escapeHtml(p.billNo)}</td>
        <td style="text-align:center; text-transform:uppercase; border:1px solid #111; padding:5px 6px;">${escapeHtml(p.payment_mode || "cash")}</td>
        <td style="text-align:right; font-weight:700; border:1px solid #111; padding:5px 6px;">${(p.total || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>
    `).join("");

    const salesRows = regMonthlyTotals.salesList.map((s, idx) => `
      <tr>
        <td style="text-align:center; width:35px; border:1px solid #111; padding:5px 6px;">${idx + 1}</td>
        <td style="white-space:nowrap; border:1px solid #111; padding:5px 6px;">${s.created_at ? (formatNepaliDate(s.created_at) || format(new Date(s.created_at), "dd/MM/yyyy")) : "—"}</td>
        <td style="text-align:center; font-family:monospace; font-weight:600; border:1px solid #111; padding:5px 6px;">${escapeHtml(s.billNo)}</td>
        <td style="border:1px solid #111; padding:5px 6px;"><strong>${escapeHtml(s.customerName)}</strong></td>
        <td style="text-align:center; font-family:monospace; border:1px solid #111; padding:5px 6px;">${escapeHtml(s.customerPan)}</td>
        <td style="text-align:center; text-transform:uppercase; border:1px solid #111; padding:5px 6px;">${escapeHtml(s.payment_mode || "cash")}</td>
        <td style="text-align:right; font-weight:700; border:1px solid #111; padding:5px 6px;">${(s.total || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>
    `).join("");

    const body = `
      <div class="a4-container" style="background:#ffffff; color:#000000; padding:24px 28px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; font-size:12px; line-height:1.4;">
        
        <!-- Header -->
        <div style="text-align:center; border-bottom:2px solid #000; padding-bottom:8px; margin-bottom:12px;">
          <h1 style="font-size:20px; font-weight:800; text-transform:uppercase; margin-bottom:2px; letter-spacing:0.02em;">${escapeHtml(shopInfo.name)}</h1>
          ${shopInfo.address ? `<div style="font-size:12px; font-weight:500;">${escapeHtml(shopInfo.address)}</div>` : ''}
          <div style="font-size:12px; font-weight:600; margin-top:2px;">
            ${isVatShop ? "VAT" : "PAN"} No: <strong>${escapeHtml(shopInfo.pan || 'N/A')}</strong> ${shopInfo.phone ? `· Ph: <strong>${escapeHtml(shopInfo.phone)}</strong>` : ''}
          </div>
          <div style="display:inline-block; margin-top:8px; padding:3px 14px; font-size:13px; font-weight:700; background:#f3f4f6; border:1.5px solid #111; border-radius:4px; text-transform:uppercase;">
            खरिद तथा बिक्री खाता (Monthly Purchase & Sales Register Book)
          </div>
          <div style="font-size:11.5px; color:#111; margin-top:5px; font-weight:600;">
            आर्थिक वर्ष (Fiscal Year): <strong>${(regPeriodMode === "month" || regPeriodMode === "fy") ? regFiscalYear.fullLabel : currentFY.fullLabel}</strong>
          </div>
          <div style="font-size:11px; color:#333; margin-top:2px;">
            अवधि (Period): <strong>${regMonthLabel}</strong> · तयार मिति (Report Date): <strong>${dateFormatted}</strong>
          </div>
        </div>

        <!-- Monthly Turnover Summary Box -->
        <div style="margin-bottom:16px; page-break-inside:avoid;">
          <table style="width:100%; border-collapse:collapse; font-size:12px; border:1px solid #111;">
            <thead>
              <tr style="background:#f3f4f6; text-transform:uppercase; font-size:11px;">
                <th style="border:1px solid #111; padding:6px 8px; text-align:left;">विवरण (Summary Particulars)</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:center;">कुल संख्या (Total Count)</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:right;">कुल रकम (Total Amount)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="border:1px solid #111; padding:6px 8px;"><strong>यस महिनाको कुल खरिद (Total Monthly Purchases)</strong></td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:center;">${regMonthlyTotals.purchasesList.length} वटा भौचर</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-weight:700;">Rs. ${regMonthlyTotals.totalPurchasesAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
              <tr>
                <td style="border:1px solid #111; padding:6px 8px;"><strong>यस महिनाको कुल बिक्री (Total Monthly Sales)</strong></td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:center;">${regMonthlyTotals.salesList.length} वटा बिल</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-weight:700;">Rs. ${regMonthlyTotals.totalSalesAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
              <tr style="background:#edf2f7; font-weight:bold;">
                <td colspan="2" style="border:1px solid #111; padding:6px 8px;">खुद व्यापार अन्तर (Net Turnover Balance: Sales - Purchases)</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-size:13px; color:${regMonthlyTotals.totalSalesAmount >= regMonthlyTotals.totalPurchasesAmount ? '#007a3d' : '#c00'};">
                  Rs. ${(regMonthlyTotals.totalSalesAmount - regMonthlyTotals.totalPurchasesAmount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Section 1: Purchase Register -->
        <div style="margin-bottom:18px;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; background:#e5e7eb; padding:4px 8px; border:1px solid #111; border-bottom:none; display:flex; justify-content:space-between;">
            <span>१. खरिद खाता (Purchase Register)</span>
            <span style="font-weight:normal; font-size:11px;">जम्मा खरिदहरू: ${regMonthlyTotals.purchasesList.length}</span>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid #111;">
            <thead>
              <tr style="background:#f9fafb;">
                <th style="border:1px solid #111; padding:5px 4px; text-align:center; width:35px;">क्र.सं.</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:left; width:80px;">मिति</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:center; width:75px;">भौचर नं.</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:left;">सप्लायरको नाम</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:center; width:85px;">PAN नं.</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:center; width:80px;">सप्लायर बिल</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:center; width:65px;">भुक्तानी</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:right; width:95px;">रकम (Rs.)</th>
              </tr>
            </thead>
            <tbody>
              ${purchaseRows || '<tr><td colspan="8" style="border:1px solid #111; padding:12px; text-align:center; color:#666;">यस महिनामा कुनै खरिद भएको छैन।</td></tr>'}
            </tbody>
            ${regMonthlyTotals.purchasesList.length > 0 ? `
            <tfoot>
              <tr style="background:#f3f4f6; font-weight:bold;">
                <td colspan="7" style="border:1px solid #111; padding:5px 6px; text-align:right;">कुल खरिद जम्मा (Total Purchases):</td>
                <td style="border:1px solid #111; padding:5px 6px; text-align:right;">${regMonthlyTotals.totalPurchasesAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            </tfoot>
            ` : ''}
          </table>
        </div>

        <!-- Section 2: Sales Register -->
        <div style="margin-bottom:18px;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; background:#e5e7eb; padding:4px 8px; border:1px solid #111; border-bottom:none; display:flex; justify-content:space-between;">
            <span>२. बिक्री खाता (Sales Register)</span>
            <span style="font-weight:normal; font-size:11px;">जम्मा बिक्री बिलहरू: ${regMonthlyTotals.salesList.length}</span>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid #111;">
            <thead>
              <tr style="background:#f9fafb;">
                <th style="border:1px solid #111; padding:5px 4px; text-align:center; width:35px;">क्र.सं.</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:left; width:80px;">मिति</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:center; width:80px;">बिल / भौचर नं.</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:left;">खरिदकर्ताको नाम</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:center; width:85px;">ग्राहक PAN</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:center; width:65px;">भुक्तानी</th>
                <th style="border:1px solid #111; padding:5px 6px; text-align:right; width:95px;">रकम (Rs.)</th>
              </tr>
            </thead>
            <tbody>
              ${salesRows || '<tr><td colspan="7" style="border:1px solid #111; padding:12px; text-align:center; color:#666;">यस महिनामा कुनै बिक्री भएको छैन।</td></tr>'}
            </tbody>
            ${regMonthlyTotals.salesList.length > 0 ? `
            <tfoot>
              <tr style="background:#f3f4f6; font-weight:bold;">
                <td colspan="6" style="border:1px solid #111; padding:5px 6px; text-align:right;">कुल बिक्री जम्मा (Total Sales):</td>
                <td style="border:1px solid #111; padding:5px 6px; text-align:right;">${regMonthlyTotals.totalSalesAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            </tfoot>
            ` : ''}
          </table>
        </div>

        <!-- Official Signatures -->
        <div class="signature-box" style="display:flex; justify-content:space-between; margin-top:28px; padding-top:10px; font-size:11.5px; page-break-inside:avoid;">
          <div style="border-top:1px dashed #444; width:170px; text-align:center; padding-top:4px; font-weight:600;">
            तयार गर्ने (Prepared By)
            ${preparedByName ? `<div style="font-size:11px; font-weight:normal; color:#374151; margin-top:2px;">${escapeHtml(preparedByName)}</div>` : ""}
          </div>
          <div style="border-top:1px dashed #444; width:150px; text-align:center; padding-top:4px; font-weight:600;">
            लेखापाल (Accountant)
          </div>
          <div style="border-top:1px dashed #444; width:170px; text-align:center; padding-top:4px; font-weight:700;">
            प्रमाणित गर्ने / प्रोप्राइटर (Authorized Signatory)
          </div>
        </div>

      </div>
    `;

    printHTML(`Purchase_Sales_Registers_${shopInfo.name}_${regMonthLabel.replace(" ", "_")}`, body, { paperSize: "a4" });
  };

  const plTotals = useMemo(() => {
    let targetSales = sales;
    let targetPurchases = purchases;
    let targetExpenses = expenses;
    let targetWastageVal = wastage;
    let targetVouchers = allVouchers;

    if (plPeriodMode === "month") {
      const isInMonth = (dateStr: string) => {
        if (!dateStr) return false;
        const d = new Date(dateStr);
        return d.getFullYear() === plMonth.year && d.getMonth() === plMonth.month;
      };

      targetSales = allSales.filter(s => isInMonth(s.created_at));
      targetPurchases = allPurchases.filter(p => isInMonth(p.created_at));
      targetExpenses = allExpenses.filter(e => isInMonth(e.created_at));
      targetVouchers = allVouchers.filter(v => isInMonth(v.date || v.created_at));
      const wLoss = allWastage.filter(w => isInMonth(w.created_at));
      targetWastageVal = wLoss.reduce((sum, r) => sum + Number(r.total_value || 0), 0);
    } else if (plPeriodMode === "fy") {
      targetSales = allSales.filter(s => isDateInFiscalYear(s.created_at, plFiscalYear.bsStartYear));
      targetPurchases = allPurchases.filter(p => isDateInFiscalYear(p.created_at, plFiscalYear.bsStartYear));
      targetExpenses = allExpenses.filter(e => isDateInFiscalYear(e.created_at, plFiscalYear.bsStartYear));
      targetVouchers = allVouchers.filter(v => isDateInFiscalYear(v.date || v.created_at, plFiscalYear.bsStartYear));
      const wLoss = allWastage.filter(w => isDateInFiscalYear(w.created_at, plFiscalYear.bsStartYear));
      targetWastageVal = wLoss.reduce((sum, r) => sum + Number(r.total_value || 0), 0);
    } else {
      const since = startOfDay(subDays(new Date(), Number(range))).toISOString();
      targetVouchers = allVouchers.filter(v => (v.date || v.created_at) >= since);
    }

    const grossRevenue = targetSales.reduce((s, r) => s + Number(r.total) + Number(r.discount || 0), 0);
    const discountAllowed = targetSales.reduce((s, r) => s + Number(r.discount || 0), 0);
    const vatCollected = targetSales.reduce((s, r) => s + Number(r.vat_amount || 0), 0);
    const discountReceived = targetPurchases.reduce((s, r) => s + Number(r.discount || 0), 0);
    const revenue = targetSales.reduce((s, r) => s + (Number(r.total || 0) - Number(r.vat_amount || 0)), 0);
    const cogs = targetSales.reduce((s, r) => s + Number(r.cost_total), 0);

    // Dynamic Expense Ledgers from Vouchers
    const expAccounts = accounts.filter(a => a.type === "expense");
    const itemizedExpenses: { id: string; name: string; amount: number }[] = [];
    let totalVoucherExp = 0;

    expAccounts.forEach(e => {
      let bal = 0;
      targetVouchers.forEach(v => {
        const impacts = getVoucherAccountImpacts(v);
        impacts.forEach(imp => {
          if (imp.account_id === e.id || (e.name && imp.account_name && e.name.trim().toLowerCase() === imp.account_name.trim().toLowerCase())) bal += (imp.debit - imp.credit);
        });
      });
      if (bal > 0) {
        itemizedExpenses.push({ id: e.id, name: e.name, amount: bal });
        totalVoucherExp += bal;
      }
    });

    // Unassigned Cash expenses (not linked to a voucher)
    const nonExpenseCategories = ["purchase", "purchases", "supplier_payment", "payment", "personal", "contra_bank_deposit", "contra_bank_withdrawal", "voucher_payment", "voucher_receipt", "fixed_asset", "loan_repayment"];
    const miscCashExp = targetExpenses
      .filter(tx => !nonExpenseCategories.includes(tx.category) && !tx.voucher_id && !(tx.account_group && ["fixed_asset", "loan", "loan_repayment", "drawings", "capital"].includes(tx.account_group)))
      .reduce((sum, r) => sum + Number(r.amount || 0), 0);

    if (miscCashExp > 0) {
      itemizedExpenses.push({
        id: "misc_cash",
        name: lang === "NEP" ? "दैनिक पसल खर्चहरू (Cash Expenses)" : "General Store Expenses",
        amount: miscCashExp
      });
    }

    if (targetWastageVal > 0) {
      itemizedExpenses.push({
        id: "wastage",
        name: lang === "NEP" ? "टुटफुट तथा म्याद नाघेको नोक्सान (Wastage & Loss)" : "Wastage & Damage Loss",
        amount: targetWastageVal
      });
    }

    const totalExp = totalVoucherExp + miscCashExp + targetWastageVal;
    const gross = revenue - cogs;
    const net = gross + discountReceived - totalExp;

    return {
      grossRevenue,
      discountAllowed,
      vatCollected,
      discountReceived,
      revenue,
      cogs,
      gross,
      exp: totalExp,
      storeExp: miscCashExp,
      wastage: targetWastageVal,
      itemizedExpenses,
      net,
      salesCount: targetSales.length
    };
  }, [plPeriodMode, plMonth, plFiscalYear, allSales, allPurchases, allExpenses, allWastage, allVouchers, accounts, sales, purchases, expenses, wastage, range, lang]);

  const handlePrintPlReport = () => {
    if (!shopInfo) return;
    const preparedByName = (shopInfo.owner_name || user?.displayName || "").trim();
    const reportDateBS = formatNepaliDate(new Date());
    const reportDateAD = format(new Date(), "dd/MM/yyyy, hh:mm a");
    const dateFormatted = `${reportDateBS} (${reportDateAD})`;
    const periodLabel = plPeriodLabel;

    const body = `
      <div class="a4-container" style="background:#ffffff; color:#000000; padding:28px 32px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; font-size:12px; line-height:1.5;">
        
        <!-- Header -->
        <div style="text-align:center; border-bottom:2px solid #000; padding-bottom:10px; margin-bottom:16px;">
          <h1 style="font-size:20px; font-weight:800; text-transform:uppercase; margin-bottom:2px; letter-spacing:0.02em;">${escapeHtml(shopInfo.name)}</h1>
          ${shopInfo.address ? `<div style="font-size:12px; font-weight:500;">${escapeHtml(shopInfo.address)}</div>` : ''}
          <div style="font-size:12px; font-weight:600; margin-top:2px;">
            VAT / PAN No: <strong>${escapeHtml(shopInfo.pan || 'N/A')}</strong> ${shopInfo.phone ? `· Ph: <strong>${escapeHtml(shopInfo.phone)}</strong>` : ''}
          </div>
          <div style="display:inline-block; margin-top:10px; padding:4px 18px; font-size:13px; font-weight:700; background:#f3f4f6; border:1.5px solid #111; border-radius:4px; text-transform:uppercase;">
            नाफा-नोक्सान हिसाब विवरण (Profit & Loss Statement)
          </div>
          <div style="font-size:11.5px; color:#111; margin-top:5px; font-weight:600;">
            आर्थिक वर्ष (Fiscal Year): <strong>${(plPeriodMode === "month" || plPeriodMode === "fy") ? plFiscalYear.fullLabel : currentFY.fullLabel}</strong>
          </div>
          <div style="font-size:11px; color:#333; margin-top:2px;">
            अवधि (Period): <strong>${escapeHtml(periodLabel)}</strong> · तयार मिति (Report Date): <strong>${dateFormatted}</strong>
          </div>
        </div>

        <!-- Table 1: Operating Income & Gross Profit -->
        <div style="margin-bottom:16px; page-break-inside:avoid;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; background:#e5e7eb; padding:5px 10px; border:1px solid #111; border-bottom:none;">
            १. व्यापार तथा बिक्री आम्दानी (Trading & Operating Income)
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:12px; border:1px solid #111;">
            <tbody>
              <tr>
                <td style="padding:7px 10px; border:1px solid #111;">Gross Sales (कुल बिक्री)</td>
                <td style="padding:7px 10px; text-align:right; font-weight:600; border:1px solid #111;">Rs. ${(plTotals.grossRevenue).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
              ${plTotals.discountAllowed > 0 ? `
              <tr>
                <td style="padding:7px 10px; border:1px solid #111; color:#c00;">Less: Discount Allowed (ग्राहकलाई दिएको छुट)</td>
                <td style="padding:7px 10px; text-align:right; font-weight:600; color:#c00; border:1px solid #111;">(Rs. ${(plTotals.discountAllowed).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</td>
              </tr>
              ` : ''}
              ${plTotals.vatCollected > 0 ? `
              <tr>
                <td style="padding:7px 10px; border:1px solid #111; color:#b45309;">Less: Government VAT (उठेको भ्याट कर)</td>
                <td style="padding:7px 10px; text-align:right; font-weight:600; color:#b45309; border:1px solid #111;">(Rs. ${(plTotals.vatCollected).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</td>
              </tr>
              ` : ''}
              <tr style="background:#f9fafb; font-weight:700;">
                <td style="padding:7px 10px; border:1px solid #111;">Net Sales Revenue (खुद बिक्री)</td>
                <td style="padding:7px 10px; text-align:right; border:1px solid #111;">Rs. ${(plTotals.revenue).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
              <tr>
                <td style="padding:7px 10px; border:1px solid #111; color:#555;">
                  Less: Cost of Goods Sold - COGS (बिक्री भएको सामानको लागत)
                  <div style="font-size:10px; color:#6b7280; margin-top:2px;">[सुरुवाती स्टक + कुल खरिद - अन्तिम स्टक मौज्दात (Opening Stock + Purchases - Closing Stock)]</div>
                </td>
                <td style="padding:7px 10px; text-align:right; font-weight:600; color:#555; border:1px solid #111;">(Rs. ${(plTotals.cogs).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</td>
              </tr>
              <tr style="background:#edf2f7; font-weight:800; font-size:13px;">
                <td style="padding:8px 10px; border:1.5px solid #111;">GROSS PROFIT (कुल नाफा)</td>
                <td style="padding:8px 10px; text-align:right; border:1.5px solid #111;">Rs. ${(plTotals.gross).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Table 2: Other Income & Operating Expenses -->
        <div style="margin-bottom:16px; page-break-inside:avoid;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; background:#e5e7eb; padding:5px 10px; border:1px solid #111; border-bottom:none;">
            २. थप आम्दानी तथा सञ्चालन खर्च (Other Income & Expenses)
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:12px; border:1px solid #111;">
            <tbody>
              ${plTotals.discountReceived > 0 ? `
              <tr style="color:#007a3d;">
                <td style="padding:7px 10px; border:1px solid #111;">Add: Discount Received on Purchases (खरिदमा पाएको छुट)</td>
                <td style="padding:7px 10px; text-align:right; font-weight:600; border:1px solid #111;">+Rs. ${(plTotals.discountReceived).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
              ` : ''}
              <tr>
                <td style="padding:7px 10px; border:1px solid #111;">
                  <div style="font-weight:600;">Operating Expenses (सञ्चालन तथा अन्य खर्चहरू)</div>
                  ${plTotals.itemizedExpenses && plTotals.itemizedExpenses.length > 0 ? `
                  <div style="margin-top:3px; padding-left:8px; font-size:10.5px; color:#4b5563; line-height:1.3;">
                    ${plTotals.itemizedExpenses.map(it => `• ${escapeHtml(it.name)}: <strong>(Rs. ${it.amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</strong>`).join('<br/>')}
                  </div>` : ''}
                </td>
                <td style="padding:7px 10px; text-align:right; font-weight:700; color:#c00; border:1px solid #111; vertical-align:top;">(Rs. ${(plTotals.exp).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Net Business Profit Banner -->
        <div style="border:2px solid #111; background:#f8fafc; padding:14px 16px; border-radius:6px; display:flex; justify-content:space-between; align-items:center; margin-bottom:30px; page-break-inside:avoid;">
          <div>
            <div style="font-size:14px; font-weight:800; text-transform:uppercase;">NET BUSINESS PROFIT (खुद व्यापारिक नाफा)</div>
            <div style="font-size:11px; color:#555; margin-top:2px;">Gross Profit ${plTotals.discountReceived > 0 ? '+ Other Income ' : ''}- Total Expenses</div>
          </div>
          <div style="font-size:22px; font-weight:900; ${plTotals.net >= 0 ? 'color:#007a3d;' : 'color:#c00;'}">
            Rs. ${(plTotals.net).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>

        <!-- Signatures -->
        <div style="display:flex; justify-content:space-between; margin-top:40px; padding-top:12px; page-break-inside:avoid;">
          <div style="text-align:center; width:200px;">
            <div style="border-top:1px dashed #333; padding-top:5px; font-weight:600;">
              तयार गर्ने (Prepared By)
              ${preparedByName ? `<div style="font-size:11px; font-weight:normal; color:#374151; margin-top:2px;">${escapeHtml(preparedByName)}</div>` : ""}
            </div>
          </div>
          <div style="text-align:center; width:200px;">
            <div style="border-top:1px dashed #333; padding-top:5px; font-weight:700;">आधिकारिक हस्ताक्षर (Authorized Signature)</div>
          </div>
        </div>

      </div>
    `;

    printHTML(`Profit_Loss_Statement_${periodLabel.replace(/[\s\/]+/g, '_')}`, body, { paperSize: "a4" });
  };

  const chartData = useMemo(() => {
    if (range === "7") {
      // 7 Days: Daily breakdown (7 slots based on current weekOffset window)
      const map = new Map<string, { day: string; sales: number; profit: number; periodLabel: string }>();
      for (let i = 0; i < 7; i++) {
        const d = new Date(periodStart.getFullYear(), periodStart.getMonth(), periodStart.getDate() + i);
        const dayKey = format(d, "dd MMM");
        map.set(dayKey, {
          day: dayKey,
          sales: 0,
          profit: 0,
          periodLabel: format(d, "dd MMMM yyyy")
        });
      }
      overviewSales.forEach((s) => {
        const d = format(new Date(s.created_at), "dd MMM");
        const ex = map.get(d);
        if (!ex) return;
        ex.sales += Number(s.total || 0);
        ex.profit += (Number(s.total || 0) - Number(s.vat_amount || 0)) - Number(s.cost_total || 0);
      });
      return Array.from(map.values());
    }

    if (range === "30") {
      // 30 Days: Weekly breakdown (4 consecutive weeks)
      const now = new Date();
      const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      const w4Start = startOfDay(subDays(now, 6));   // Current week (last 7 days)
      const w3Start = startOfDay(subDays(now, 13));  // 2nd week
      const w2Start = startOfDay(subDays(now, 20));  // 3rd week
      const w1Start = startOfDay(subDays(now, 29));  // 4th week (oldest)

      const weeks = [
        {
          label: `${format(w1Start, "dd")}-${format(subDays(now, 21), "dd MMM")}`,
          periodLabel: `${format(w1Start, "dd MMM")} - ${format(subDays(now, 21), "dd MMM yyyy")}`,
          startMs: w1Start.getTime(),
          endMs: w2Start.getTime(),
          sales: 0,
          profit: 0,
        },
        {
          label: `${format(w2Start, "dd")}-${format(subDays(now, 14), "dd MMM")}`,
          periodLabel: `${format(w2Start, "dd MMM")} - ${format(subDays(now, 14), "dd MMM yyyy")}`,
          startMs: w2Start.getTime(),
          endMs: w3Start.getTime(),
          sales: 0,
          profit: 0,
        },
        {
          label: `${format(w3Start, "dd")}-${format(subDays(now, 7), "dd MMM")}`,
          periodLabel: `${format(w3Start, "dd MMM")} - ${format(subDays(now, 7), "dd MMM yyyy")}`,
          startMs: w3Start.getTime(),
          endMs: w4Start.getTime(),
          sales: 0,
          profit: 0,
        },
        {
          label: `${format(w4Start, "dd")}-${format(now, "dd MMM")}`,
          periodLabel: `${format(w4Start, "dd MMM")} - ${format(now, "dd MMM yyyy")} (यो हप्ता)`,
          startMs: w4Start.getTime(),
          endMs: endOfToday.getTime(),
          sales: 0,
          profit: 0,
        },
      ];

      overviewSales.forEach((s) => {
        const t = new Date(s.created_at).getTime();
        const saleAmt = Number(s.total || 0);
        const profitAmt = (Number(s.total || 0) - Number(s.vat_amount || 0)) - Number(s.cost_total || 0);
        for (const w of weeks) {
          if (t >= w.startMs && t <= w.endMs) {
            w.sales += saleAmt;
            w.profit += profitAmt;
            break;
          }
        }
      });

      return weeks.map(w => ({
        day: w.label,
        sales: w.sales,
        profit: w.profit,
        periodLabel: w.periodLabel,
      }));
    }

    // range === "90": Monthly breakdown (3 calendar months)
    const now = new Date();
    const months = [
      { date: subMonths(now, 2), sales: 0, profit: 0 },
      { date: subMonths(now, 1), sales: 0, profit: 0 },
      { date: now, sales: 0, profit: 0 },
    ].map(m => {
      const start = startOfMonth(m.date);
      const end = endOfMonth(m.date);
      return {
        label: format(m.date, "MMMM yyyy"),
        shortLabel: format(m.date, "MMM yyyy"),
        startMs: start.getTime(),
        endMs: end.getTime(),
        sales: 0,
        profit: 0,
      };
    });

    overviewSales.forEach((s) => {
      const t = new Date(s.created_at).getTime();
      const saleAmt = Number(s.total || 0);
      const profitAmt = (Number(s.total || 0) - Number(s.vat_amount || 0)) - Number(s.cost_total || 0);
      for (const m of months) {
        if (t >= m.startMs && t <= m.endMs) {
          m.sales += saleAmt;
          m.profit += profitAmt;
          break;
        }
      }
    });

    return months.map(m => ({
      day: m.shortLabel,
      sales: m.sales,
      profit: m.profit,
      periodLabel: m.label,
    }));
  }, [overviewSales, range, periodStart]);

  const handlePrintVatReport = () => {
    if (!shopInfo) return;
    const preparedByName = (shopInfo.owner_name || user?.displayName || "").trim();
    const reportDateBS = formatNepaliDate(new Date());
    const reportDateAD = format(new Date(), "dd/MM/yyyy, hh:mm a");
    const dateFormatted = `${reportDateBS} (${reportDateAD})`;
    const isPayable = vatMonthlyTotals.netPayable > 0;
    const netStatusText = isPayable
      ? "सरकारलाई तिर्नुपर्ने खुद भ्याट (Net VAT Payable to IRD)"
      : vatMonthlyTotals.closingCredit > 0
        ? "अर्को महिना सर्ने भ्याट क्रेडिट (Closing VAT Credit Carried Forward)"
        : "खुद भ्याट दायित्व (Net VAT: Nil / Balanced)";
    const netFinalAmount = isPayable ? vatMonthlyTotals.netPayable : vatMonthlyTotals.closingCredit;

    const purchaseRows = vatMonthlyTotals.purchasesList.map((p, idx) => `
      <tr>
        <td style="text-align:center; width:35px; border:1px solid #111; padding:5px 6px;">${idx + 1}</td>
        <td style="white-space:nowrap; border:1px solid #111; padding:5px 6px;">${p.created_at ? (formatNepaliDate(p.created_at) || format(new Date(p.created_at), "dd/MM/yyyy")) : "—"}</td>
        <td style="border:1px solid #111; padding:5px 6px;"><strong>${escapeHtml(p.supplierName)}</strong></td>
        <td style="text-align:center; font-family:monospace; border:1px solid #111; padding:5px 6px;">${escapeHtml(p.supplierPan)}</td>
        <td style="text-align:center; border:1px solid #111; padding:5px 6px;">${escapeHtml(p.billNo)}</td>
        <td style="text-align:right; border:1px solid #111; padding:5px 6px;">${(p.taxable || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td style="text-align:right; font-weight:600; border:1px solid #111; padding:5px 6px;">${(p.vat || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td style="text-align:right; font-weight:700; border:1px solid #111; padding:5px 6px;">${(p.total || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>
    `).join("");

    const salesRows = vatMonthlyTotals.salesList.map((s, idx) => `
      <tr>
        <td style="text-align:center; width:35px; border:1px solid #111; padding:5px 6px;">${idx + 1}</td>
        <td style="white-space:nowrap; border:1px solid #111; padding:5px 6px;">${s.created_at ? (formatNepaliDate(s.created_at) || format(new Date(s.created_at), "dd/MM/yyyy")) : "—"}</td>
        <td style="text-align:center; font-family:monospace; font-weight:600; border:1px solid #111; padding:5px 6px;">${escapeHtml(s.bill_no || s.id.slice(-6).toUpperCase())}</td>
        <td style="border:1px solid #111; padding:5px 6px;"><strong>${escapeHtml(s.customerName)}</strong></td>
        <td style="text-align:center; font-family:monospace; border:1px solid #111; padding:5px 6px;">${escapeHtml(s.customerPan)}</td>
        <td style="text-align:right; border:1px solid #111; padding:5px 6px;">${(s.taxable || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td style="text-align:right; font-weight:600; border:1px solid #111; padding:5px 6px;">${(s.vat || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td style="text-align:right; font-weight:700; border:1px solid #111; padding:5px 6px;">${(s.total || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>
    `).join("");

    const body = `
      <div class="a4-container" style="background:#ffffff; color:#000000; padding:24px 28px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; font-size:12px; line-height:1.4;">
        
        <!-- Header -->
        <div style="text-align:center; border-bottom:2px solid #000; padding-bottom:8px; margin-bottom:12px;">
          <h1 style="font-size:20px; font-weight:800; text-transform:uppercase; margin-bottom:2px; letter-spacing:0.02em;">${escapeHtml(shopInfo.name)}</h1>
          ${shopInfo.address ? `<div style="font-size:12px; font-weight:500;">${escapeHtml(shopInfo.address)}</div>` : ''}
          <div style="font-size:12px; font-weight:600; margin-top:2px;">
            VAT / PAN No: <strong>${escapeHtml(shopInfo.pan || 'N/A')}</strong> ${shopInfo.phone ? `· Ph: <strong>${escapeHtml(shopInfo.phone)}</strong>` : ''}
          </div>
          <div style="display:inline-block; margin-top:8px; padding:3px 14px; font-size:13px; font-weight:700; background:#f3f4f6; border:1.5px solid #111; border-radius:4px; text-transform:uppercase;">
            मूल्य अभिवृद्धि कर मासिक विवरण तथा खाताहरू (Monthly VAT Return & Registers)
          </div>
          <div style="font-size:11.5px; color:#111; margin-top:5px; font-weight:600;">
            आर्थिक वर्ष (Fiscal Year): <strong>${vatFiscalYear.fullLabel}</strong>
          </div>
          <div style="font-size:11px; color:#333; margin-top:2px;">
            कर अवधि (Tax Period): <strong>${vatMonthLabel}</strong> · तयार मिति (Report Date): <strong>${dateFormatted}</strong>
          </div>
        </div>

        <!-- Section 1: VAT Summary (अनुसूची १०) -->
        <div style="margin-bottom:16px; page-break-inside:avoid;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; background:#e5e7eb; padding:4px 8px; border:1px solid #111; border-bottom:none;">
            १. भ्याट समरी विवरण (VAT Return Summary - अनुसूची १०)
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:11.5px; border:1px solid #111;">
            <thead>
              <tr style="background:#f9fafb;">
                <th style="border:1px solid #111; padding:6px 8px; text-align:left;">विवरण (Particulars)</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:right;">करयोग्य रकम (Taxable Amount)</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:right;">१३% भ्याट रकम (VAT Amount)</th>
                <th style="border:1px solid #111; padding:6px 8px; text-align:right;">कुल जम्मा (Total Amount)</th>
              </tr>
            </thead>
            <tbody>
              ${vatMonthlyTotals.openingCredit > 0 ? `
              <tr style="background:#fefce8;">
                <td style="border:1px solid #111; padding:6px 8px;"><strong>(क) अघिल्लो महिनाबाट सरेको क्रेडिट (Opening VAT Credit Carried Forward)</strong></td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right;">—</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-weight:600; color:#854d0e;">Rs. ${vatMonthlyTotals.openingCredit.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right;">—</td>
              </tr>
              ` : ''}
              <tr>
                <td style="border:1px solid #111; padding:6px 8px;"><strong>(ख) यस महिनाको कुल बिक्री (Output Tax on Current Month Sales)</strong></td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right;">Rs. ${vatMonthlyTotals.taxableSales.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-weight:600;">Rs. ${vatMonthlyTotals.outputVat.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-weight:700;">Rs. ${(vatMonthlyTotals.totalSalesWithVat + vatMonthlyTotals.nonTaxableSales).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
              <tr>
                <td style="border:1px solid #111; padding:6px 8px;"><strong>(ग) यस महिनाको कुल खरिद कट्टी (Input Tax Credit on Current Month Purchases)</strong></td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right;">Rs. ${vatMonthlyTotals.taxablePurchases.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-weight:600;">Rs. ${vatMonthlyTotals.inputVat.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:6px 8px; text-align:right; font-weight:700;">Rs. ${(vatMonthlyTotals.totalPurchasesWithVat + vatMonthlyTotals.nonTaxablePurchases).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
              <tr style="background:#f3f4f6; font-weight:bold;">
                <td colspan="2" style="border:1px solid #111; padding:6px 8px; font-size:12px;">
                  ${netStatusText}
                  <div style="font-size:10px; font-weight:normal; color:#555; margin-top:2px;">
                    हिसाब: बिक्री भ्याट (${vatMonthlyTotals.outputVat.toFixed(2)}) - खरिद भ्याट (${vatMonthlyTotals.inputVat.toFixed(2)})${vatMonthlyTotals.openingCredit > 0 ? ` - अघिल्लो क्रेडिट (${vatMonthlyTotals.openingCredit.toFixed(2)})` : ''}
                  </div>
                </td>
                <td colspan="2" style="border:1px solid #111; padding:6px 8px; text-align:right; font-size:13px; color:${isPayable ? '#166534' : '#1e40af'};">
                  Rs. ${netFinalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Section 2: Purchase Register (अनुसूची ८) -->
        <div style="margin-bottom:16px;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; background:#e5e7eb; padding:4px 8px; border:1px solid #111; border-bottom:none; display:flex; justify-content:space-between;">
            <span>२. खरिद खाता (Purchase Register - अनुसूची ८)</span>
            <span style="font-size:11px; font-weight:normal;">यस महिनाको जम्मा खरिद बिल: ${vatMonthlyTotals.purchasesList.length}</span>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid #111;">
            <thead>
              <tr style="background:#f9fafb;">
                <th style="border:1px solid #111; padding:4px 5px; width:30px; text-align:center;">क्र.सं.</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:left;">मिति</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:left;">सप्लायरको नाम</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:center;">PAN नं.</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:center;">बिल नं.</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:right;">करयोग्य खरिद</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:right;">१३% भ्याट</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:right;">कुल रकम</th>
              </tr>
            </thead>
            <tbody>
              ${purchaseRows || `<tr><td colspan="8" style="border:1px solid #111; padding:8px; text-align:center; color:#666;">यस महिना कुनै खरिद बिल फेला परेन।</td></tr>`}
            </tbody>
            <tfoot>
              <tr style="background:#f3f4f6; font-weight:bold; border-top:1.5px solid #111;">
                <td colspan="5" style="border:1px solid #111; padding:5px; text-align:right;">कुल जम्मा (Total Purchases):</td>
                <td style="border:1px solid #111; padding:5px; text-align:right;">Rs. ${vatMonthlyTotals.taxablePurchases.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:5px; text-align:right;">Rs. ${vatMonthlyTotals.inputVat.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:5px; text-align:right;">Rs. ${(vatMonthlyTotals.totalPurchasesWithVat + vatMonthlyTotals.nonTaxablePurchases).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <!-- Section 3: Sales Register (अनुसूची ९) -->
        <div style="margin-bottom:20px;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; background:#e5e7eb; padding:4px 8px; border:1px solid #111; border-bottom:none; display:flex; justify-content:space-between;">
            <span>३. बिक्री खाता (Sales Register - अनुसूची ९)</span>
            <span style="font-size:11px; font-weight:normal;">यस महिनाको जम्मा बिक्री बिल: ${vatMonthlyTotals.salesList.length}</span>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid #111;">
            <thead>
              <tr style="background:#f9fafb;">
                <th style="border:1px solid #111; padding:4px 5px; width:30px; text-align:center;">क्र.सं.</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:left;">मिति</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:center;">कर बिजक नं.</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:left;">खरिदकर्ताको नाम</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:center;">ग्राहक PAN</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:right;">करयोग्य बिक्री</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:right;">१३% भ्याट</th>
                <th style="border:1px solid #111; padding:4px 5px; text-align:right;">कुल रकम</th>
              </tr>
            </thead>
            <tbody>
              ${salesRows || `<tr><td colspan="8" style="border:1px solid #111; padding:8px; text-align:center; color:#666;">यस महिना कुनै बिक्री बिल फेला परेन।</td></tr>`}
            </tbody>
            <tfoot>
              <tr style="background:#f3f4f6; font-weight:bold; border-top:1.5px solid #111;">
                <td colspan="5" style="border:1px solid #111; padding:5px; text-align:right;">कुल जम्मा (Total Sales):</td>
                <td style="border:1px solid #111; padding:5px; text-align:right;">Rs. ${vatMonthlyTotals.taxableSales.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:5px; text-align:right;">Rs. ${vatMonthlyTotals.outputVat.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="border:1px solid #111; padding:5px; text-align:right;">Rs. ${(vatMonthlyTotals.totalSalesWithVat + vatMonthlyTotals.nonTaxableSales).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <!-- Official Signatures -->
        <div class="signature-box" style="display:flex; justify-content:space-between; margin-top:28px; padding-top:10px; font-size:11.5px;">
          <div style="border-top:1px dashed #444; width:170px; text-align:center; padding-top:4px; font-weight:600;">
            तयार गर्ने (Prepared By)
            ${preparedByName ? `<div style="font-size:11px; font-weight:normal; color:#374151; margin-top:2px;">${escapeHtml(preparedByName)}</div>` : ""}
          </div>
          <div style="border-top:1px dashed #444; width:150px; text-align:center; padding-top:4px; font-weight:600;">
            लेखापाल (Accountant)
          </div>
          <div style="border-top:1px dashed #444; width:170px; text-align:center; padding-top:4px; font-weight:700;">
            प्रमाणित गर्ने / प्रोप्राइटर (Authorized Signatory)
          </div>
        </div>

      </div>
    `;

    printHTML(`VAT_Report_${shopInfo.name}_${vatMonthLabel.replace(" ", "_")}`, body, { paperSize: "a4" });
  };

  return (
    <div className="p-3 sm:p-4 md:p-8 max-w-6xl mx-auto space-y-4 pb-12">
      <PageHeader title="Reports" subtitle="Sales, profit and tax registers" actions={
        activeTab === "overview" ? (
          <Tabs value={range} onValueChange={handleRangeChange}>
            <TabsList className="h-8 sm:h-9 bg-muted/80 p-0.5 shadow-xs">
              <TabsTrigger value="7" className="text-xs px-2.5 py-1">7d</TabsTrigger>
              <TabsTrigger value="30" className="text-xs px-2.5 py-1">30d</TabsTrigger>
              <TabsTrigger value="90" className="text-xs px-2.5 py-1">90d</TabsTrigger>
            </TabsList>
          </Tabs>
        ) : null
      } />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
        {/* Mobile-optimized scrollable pill strip with smooth swiping and subtle gradient fade indicator */}
        <div className="relative w-full">
          <div className="flex justify-start lg:justify-center w-full overflow-x-auto lg:overflow-visible pb-2">
            <TabsList className="inline-flex lg:flex lg:flex-wrap h-auto min-h-11 items-center justify-start lg:justify-center rounded-xl bg-muted/80 p-1 text-muted-foreground w-max lg:w-full gap-1 border border-border/50 shadow-xs">
              <TabsTrigger value="overview" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <LayoutDashboard className="h-3.5 w-3.5 text-sky-500" />
                <span>{lang === "NEP" ? "ओभरभ्यू" : "Overview"}</span>
              </TabsTrigger>
              <TabsTrigger value="pl" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
                <span>{lang === "NEP" ? "नाफा-नोक्सान" : "Profit & Loss"}</span>
              </TabsTrigger>
              <TabsTrigger value="balancesheet" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <FileSpreadsheet className="h-3.5 w-3.5 text-blue-500" />
                <span>{lang === "NEP" ? "वासलात" : "Balance Sheet"}</span>
              </TabsTrigger>
              <TabsTrigger value="trial" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <Scale className="h-3.5 w-3.5 text-emerald-500" />
                <span>{lang === "NEP" ? "सन्तुलन" : "Trial Balance"}</span>
              </TabsTrigger>
              <TabsTrigger value="stock" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <Package className="h-3.5 w-3.5 text-amber-500" />
                <span>{lang === "NEP" ? "स्टक सारांश" : "Stock Summary"}</span>
              </TabsTrigger>
              <TabsTrigger value="ratios" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <BarChart3 className="h-3.5 w-3.5 text-purple-500" />
                <span>{lang === "NEP" ? "अनुपात विश्लेषण" : "Ratio Analysis"}</span>
              </TabsTrigger>
              <TabsTrigger value="registers" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <BookOpen className="h-3.5 w-3.5 text-indigo-500" />
                <span>{lang === "NEP" ? "खाताहरू" : "Registers"}</span>
              </TabsTrigger>
              <TabsTrigger value="taxguide" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <Scale className="h-3.5 w-3.5 text-rose-500" />
                <span>{lang === "NEP" ? "कर दिग्दर्शन" : "Tax Guide"}</span>
              </TabsTrigger>
              {isVatShop && (
                <TabsTrigger value="vat" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                  <Receipt className="h-3.5 w-3.5 text-amber-500" />
                  <span>{lang === "NEP" ? "भ्याट रिपोर्ट" : "VAT Reports"}</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="compliance" className="shrink-0 flex items-center gap-1.5 text-xs px-3.5 py-2 font-medium whitespace-nowrap rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs active:scale-95 transition-all">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                <span>{lang === "NEP" ? "बैंक मिलान / eTDS / Lock" : "Bank Recon / eTDS"}</span>
              </TabsTrigger>
            </TabsList>
          </div>
          {/* Subtle mobile edge fade hint so users see more tabs exist to the right */}
          <div className="pointer-events-none absolute top-0 bottom-2 right-0 w-8 bg-gradient-to-l from-background to-transparent lg:hidden" />
        </div>

        <TabsContent value="overview" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between text-xs text-muted-foreground px-1 gap-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Landmark className="h-3.5 w-3.5 text-primary" />
              चालु आर्थिक वर्ष: <strong className="text-foreground">{currentFY.labelNp} ({currentFY.labelEn})</strong>
            </span>
            {range === "7" ? (
              <div className="flex items-center gap-1 bg-card border border-border/60 rounded-lg p-0.5 shadow-xs self-start sm:self-auto">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer active:scale-90 transition-transform"
                  onClick={handlePrevWeek}
                  title="अघिल्लो ७ दिन (Previous 7 days)"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <div
                  key={weekOffset}
                  className="px-2 text-xs font-semibold text-foreground flex items-center gap-1.5 whitespace-nowrap min-w-[150px] justify-center animate-in fade-in duration-200"
                >
                  <Calendar className="h-3.5 w-3.5 text-primary" />
                  <span>{weekLabel}</span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed active:scale-90 transition-transform"
                  onClick={handleNextWeek}
                  disabled={weekOffset === 0}
                  title="पछिल्लो ७ दिन (Next 7 days)"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                {weekOffset > 0 && (
                  <button
                    type="button"
                    onClick={handleResetWeek}
                    className="ml-1 px-2 py-0.5 text-[10px] font-bold text-primary bg-primary/10 hover:bg-primary/20 rounded-md border border-primary/25 transition-all cursor-pointer active:scale-95 animate-in fade-in zoom-in-95 duration-150"
                    title="चालु हप्तामा फर्किनुहोस्"
                  >
                    आज (Today)
                  </button>
                )}
              </div>
            ) : (
              <span className="text-[11px] sm:text-xs">
                {range === "30" && "विगत ३० दिनको साप्ताहिक कारोबार विवरण"}
                {range === "90" && "विगत ९० दिनको मासिक कारोबार विवरण"}
              </span>
            )}
          </div>

          <div key={weekOffset} className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 animate-in fade-in duration-250">
            <Card className="p-3 sm:p-4 shadow-card border-0 flex flex-col justify-between">
              <div>
                <div className="text-[11px] sm:text-xs uppercase text-muted-foreground font-semibold tracking-wider flex items-center justify-between">
                  <span>बिक्री आम्दानी</span>
                  <span className="text-[10px] opacity-70 font-normal">Revenue</span>
                </div>
                <div className="font-display text-lg sm:text-xl md:text-2xl mt-1.5 font-bold text-foreground truncate" title={fmt(totals.revenue)}>
                  {fmt(totals.revenue)}
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground/80 mt-1">कर बाहेकको कुल बिक्री</p>
            </Card>

            <Card className="p-3 sm:p-4 shadow-card border-0 flex flex-col justify-between">
              <div>
                <div className="text-[11px] sm:text-xs uppercase text-muted-foreground font-semibold tracking-wider flex items-center justify-between">
                  <span>सामानको लागत</span>
                  <span className="text-[10px] opacity-70 font-normal">COGS</span>
                </div>
                <div className="font-display text-lg sm:text-xl md:text-2xl mt-1.5 font-bold text-foreground truncate" title={fmt(totals.cogs)}>
                  {fmt(totals.cogs)}
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground/80 mt-1">बिकेको सामानको खरिद मूल्य</p>
            </Card>

            <Card className="p-3 sm:p-4 shadow-card border-0 flex flex-col justify-between bg-emerald-500/5 border-emerald-500/20">
              <div>
                <div className="text-[11px] sm:text-xs uppercase text-emerald-700 dark:text-emerald-400 font-semibold tracking-wider flex items-center justify-between">
                  <span>सकल नाफा</span>
                  <span className="text-[10px] opacity-80 font-normal">Gross Profit</span>
                </div>
                <div className="font-display text-lg sm:text-xl md:text-2xl mt-1.5 font-bold text-emerald-600 dark:text-emerald-400 truncate" title={fmt(totals.gross)}>
                  {fmt(totals.gross)}
                </div>
              </div>
              <p className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80 mt-1">बिक्री - खरिद लागत</p>
            </Card>

            <Card className={`p-3 sm:p-4 shadow-elegant border-0 flex flex-col justify-between ${
              totals.net >= 0 
                ? "bg-gradient-primary text-primary-foreground" 
                : "bg-gradient-to-br from-rose-600 to-rose-700 text-white"
            }`}>
              <div>
                <div className="text-[11px] sm:text-xs uppercase opacity-90 font-bold tracking-wider flex items-center justify-between">
                  <span>{totals.net >= 0 ? "खुद नाफा" : "खुद नोक्सान (घाटा)"}</span>
                  <span className="text-[10px] opacity-75 font-normal">{totals.net >= 0 ? "Net Profit" : "Net Loss"}</span>
                </div>
                <div className="font-display text-lg sm:text-xl md:text-2xl mt-1.5 font-extrabold truncate" title={fmt(Math.abs(totals.net))}>
                  {totals.net < 0 ? `Rs. -${fmt(Math.abs(totals.net)).replace("Rs.", "").trim()}` : fmt(totals.net)}
                </div>
              </div>
              <p className="text-[10px] opacity-85 mt-1">
                {totals.net >= 0 
                  ? "सबै खर्च कटाई बाँकी खुद नाफा" 
                  : `खर्च बढी भएकोले (खर्च: ${fmt(totals.exp)})`}
              </p>
            </Card>
          </div>

          {/* Educational Note on Profit Calculation (Bilingual Helper) */}
          <div className="rounded-xl border border-primary/20 bg-primary/5 dark:bg-primary/10 p-3 sm:p-3.5 text-xs text-foreground/90 space-y-2 shadow-xs">
            <div className="flex items-center gap-1.5 font-bold text-primary text-[12px] sm:text-xs">
              <Info className="h-4 w-4 shrink-0 text-primary" />
              <span>नाफा तथा खर्च गणनाको नियम (Note on Profit & Loss Calculation)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-4 text-[11px] sm:text-[11.5px] leading-relaxed text-muted-foreground border-t border-primary/15 pt-2">
              <div className="space-y-1">
                <div className="font-semibold text-foreground flex items-center gap-1">
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">१. नाफा कसरी हिसाब हुन्छ?</span>
                  <span className="text-[10px] opacity-75">(How Profit is Computed)</span>
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-muted-foreground/95">
                  <li><strong>सकल नाफा (Gross Profit)</strong> = बिक्री आम्दानी − बिकेको सामानको खरिद लागत (COGS)</li>
                  <li><strong>खुद नाफा (Net Profit)</strong> = सकल नाफा + खरिद छुट − पसलका सञ्चालन खर्चहरू (भाडा, बिजुली, तलब, नोक्सानी आदि)</li>
                </ul>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-foreground flex items-center gap-1">
                  <span className="text-amber-600 dark:text-amber-400 font-bold">२. नाफामा के समावेश हुँदैन?</span>
                  <span className="text-[10px] opacity-75">(Not Operational Expenses)</span>
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-muted-foreground/95">
                  <li><strong>बैंक जम्मा (Bank Deposit):</strong> गल्लाबाट बैंकमा पैसा सार्दा नाफा घट्दैन (सम्पत्ति मात्र सरेको हो)।</li>
                  <li><strong>साहुको घरखर्च (Drawings) र स्थिर सम्पत्ति खरिद:</strong> यी पुँजी तथा सम्पत्ति हुन्, नाफा-नोक्सानमा गणना हुँदैन।</li>
                </ul>
              </div>
            </div>
          </div>

          <Card className="p-3.5 sm:p-4 shadow-card border-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="font-display text-base sm:text-lg font-bold text-foreground">
                  {range === "7"
                    ? "Daily Sales & Profit"
                    : range === "30"
                      ? "Weekly Sales & Profit"
                      : "Monthly Sales & Profit"}
                </div>
                <span className="text-[10.5px] font-semibold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/20">
                  {range === "7"
                    ? "दैनिक (७ दिन)"
                    : range === "30"
                      ? "साप्ताहिक (४ हप्ता)"
                      : "मासिक (३ महिना)"}
                </span>
                {range === "7" && (
                  <span className="text-[10px] text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-md border border-border/40 font-medium sm:hidden">
                    👈 स्वाइप गर्नुहोस् 👉
                  </span>
                )}
              </div>
              <div className="text-[11px] text-muted-foreground flex items-center gap-3">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-primary inline-block" />
                  बिक्री (Sales)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-accent inline-block" />
                  नाफा (Profit)
                </span>
              </div>
            </div>
            <div
              className="overflow-x-auto pb-1 -mx-1 px-1 scrollbar-thin select-none touch-pan-y"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              <div
                key={`${range}-${weekOffset}`}
                className={`h-64 sm:h-72 w-full min-w-0 animate-in fade-in-50 duration-300 ease-out ${
                  slideDirection === "left" ? "slide-in-from-left-6" : "slide-in-from-right-6"
                }`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis
                      dataKey="day"
                      stroke="hsl(var(--muted-foreground))"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: "hsl(var(--border))" }}
                      interval={0}
                    />
                    <YAxis
                      stroke="hsl(var(--muted-foreground))"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}
                    />
                    <Tooltip
                      formatter={(value: any, name: string) => [
                        `Rs. ${Number(value || 0).toLocaleString("en-IN")}`,
                        name === "sales" ? "बिक्री (Sales)" : "नाफा (Profit)"
                      ]}
                      labelFormatter={(label: any, payload: any) => {
                        const item = payload?.[0]?.payload;
                        return item?.periodLabel || label;
                      }}
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: 8,
                        fontSize: 12,
                        boxShadow: "0 4px 12px rgba(0,0,0,0.12)"
                      }}
                      wrapperStyle={{ zIndex: 50 }}
                      cursor={{ fill: "hsl(var(--muted)/0.4)" }}
                    />
                    <Bar
                      dataKey="sales"
                      name="sales"
                      fill="hsl(var(--primary))"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={true}
                      animationDuration={350}
                      animationEasing="ease-out"
                      maxBarSize={range === "90" ? 48 : range === "30" ? 40 : 34}
                    />
                    <Bar
                      dataKey="profit"
                      name="profit"
                      fill="hsl(var(--accent))"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={true}
                      animationDuration={350}
                      animationEasing="ease-out"
                      maxBarSize={range === "90" ? 48 : range === "30" ? 40 : 34}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="pl" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-card p-4 rounded-xl shadow-card border border-border/40">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-foreground">
                {lang === "NEP" ? "नाफा-नोक्सान विवरण (Profit & Loss Statement)" : "Profit & Loss Statement"}
              </h2>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30 flex items-center gap-1 transition-all cursor-pointer shadow-xs active:scale-95"
                    title={lang === "NEP" ? "आर्थिक वर्ष परिवर्तन गर्नुहोस्" : "Change Fiscal Year"}
                  >
                    <Landmark className="h-3 w-3" />
                    <span>{lang === "NEP" ? `${plFiscalYear.labelNp} (${plFiscalYear.labelEn})` : plFiscalYear.labelEn}</span>
                    <ChevronDown className="h-3 w-3 opacity-70" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">
                    {lang === "NEP" ? "आर्थिक वर्ष छान्नुहोस् (Select Fiscal Year)" : "Select Fiscal Year"}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {fyOptions.map((fy) => {
                    const isSelected = fy.bsStartYear === plFiscalYear.bsStartYear;
                    return (
                      <DropdownMenuItem
                        key={fy.bsStartYear}
                        onClick={() => handleSelectPlFiscalYear(fy)}
                        className={`cursor-pointer text-xs font-medium flex items-center justify-between ${
                          isSelected ? "bg-primary/10 text-primary font-bold" : ""
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Landmark className="h-3.5 w-3.5 text-primary" />
                          <span>{lang === "NEP" ? `${fy.labelNp} (${fy.labelEn})` : fy.labelEn}</span>
                        </div>
                        {isSelected && <span className="text-[10px] font-bold text-primary">✓</span>}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Month Navigation */}
              <div className="flex items-center bg-muted/60 border border-border/60 rounded-lg p-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={goToPrevPlMonth}
                  title={lang === "NEP" ? "अघिल्लो महिना" : "Previous Month"}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="font-semibold text-xs px-2.5 py-1 min-w-[110px] text-center select-none text-foreground hover:bg-background/80 rounded transition-colors flex items-center justify-center gap-1 cursor-pointer"
                      title={lang === "NEP" ? "महिना छान्नुहोस् (Select Month)" : "Select Month"}
                    >
                      <span>{plMonthLabel}</span>
                      <ChevronDown className="h-3 w-3 opacity-60" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" className="w-48 max-h-72 overflow-y-auto">
                    <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
                      <span>{lang === "NEP" ? "महिना छान्नुहोस्" : "Select Month"}</span>
                      <span className="font-bold text-foreground">{plMonth.year}</span>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {MONTHS_EN.map((mName, mIdx) => {
                      const isFuture = plMonth.year === new Date().getFullYear() && mIdx > new Date().getMonth();
                      const isSelected = mIdx === plMonth.month;
                      return (
                        <DropdownMenuItem
                          key={mIdx}
                          disabled={isFuture}
                          onClick={() => setPlMonth({ year: plMonth.year, month: mIdx })}
                          className={`cursor-pointer text-xs flex items-center justify-between py-1.5 ${
                            isSelected ? "bg-primary/10 text-primary font-bold" : ""
                          } ${isFuture ? "opacity-35 cursor-not-allowed" : ""}`}
                        >
                          <span>{mName}</span>
                          {isSelected && <span className="text-[10px] font-bold text-primary">✓</span>}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={goToNextPlMonth}
                  disabled={plMonth.year === new Date().getFullYear() && plMonth.month === new Date().getMonth()}
                  title={lang === "NEP" ? "पछिल्लो महिना" : "Next Month"}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              {/* Print Button */}
              <Button onClick={handlePrintPlReport} variant="outline" size="sm" className="h-8 gap-1.5 shrink-0">
                <Printer className="h-3.5 w-3.5 text-primary" />
                {lang === "NEP" ? "प्रिन्ट / PDF" : "Print / PDF"}
              </Button>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4 sm:gap-6 items-stretch">
            {/* Left Column: Trading & Gross Profit (Operating Income & Cost of Sales) */}
            <Card className="p-4 sm:p-6 shadow-card border border-border/50 bg-card flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-3 mb-4 border-b border-border/60">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold text-xs tracking-wider">
                      TRADING
                    </span>
                    <div>
                      <h3 className="font-display text-lg font-bold text-foreground">
                        {lang === "NEP" ? "व्यापार तथा बिक्री आम्दानी (Trading Income)" : "Trading Income"}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        {lang === "NEP" ? "बिक्री आम्दानी, सामान लागत (COGS) र कुल नाफा" : "Sales Revenue, COGS & Gross Profit"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-1 divide-y divide-border/20">
                  {/* Gross Sales & Deductions */}
                  <div className="py-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground font-medium">
                        {lang === "NEP" ? "कुल बिक्री आम्दानी (Gross Sales)" : "Gross Sales Revenue"}
                      </span>
                      <span className="font-semibold">{fmt(plTotals.grossRevenue)}</span>
                    </div>
                    {(plTotals.discountAllowed > 0 || plTotals.vatCollected > 0) && (
                      <div className="mt-1.5 pl-3 border-l-2 border-primary/40 space-y-1">
                        {plTotals.discountAllowed > 0 && (
                          <div className="flex justify-between text-xs text-muted-foreground">
                            <span>{lang === "NEP" ? "• ग्राहकलाई दिएको छुट (Discount Allowed)" : "• Discount Allowed to Customers"}</span>
                            <span className="font-mono text-destructive">({fmt(plTotals.discountAllowed)})</span>
                          </div>
                        )}
                        {plTotals.vatCollected > 0 && (
                          <div className="flex justify-between text-xs text-muted-foreground">
                            <span>{lang === "NEP" ? "• उठेको सरकारी भ्याट (Government VAT)" : "• Government VAT Collected"}</span>
                            <span className="font-mono text-amber-600 dark:text-amber-400">({fmt(plTotals.vatCollected)})</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Net Sales */}
                  <div className="flex justify-between py-2 text-sm font-semibold">
                    <span className="text-foreground">
                      {lang === "NEP" ? "खुद बिक्री आम्दानी (Net Sales Revenue)" : "Net Sales Revenue"}
                    </span>
                    <span className="text-primary font-mono">{fmt(plTotals.revenue)}</span>
                  </div>

                  {/* COGS */}
                  <div className="py-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground font-medium">
                        {lang === "NEP" ? "बिक्री भएको सामानको लागत (Cost of Goods Sold - COGS)" : "Cost of Goods Sold (COGS)"}
                      </span>
                      <span className="font-semibold text-destructive font-mono">({fmt(plTotals.cogs)})</span>
                    </div>
                    <div className="mt-1 pl-3 border-l-2 border-amber-500/40 text-[11px] text-muted-foreground">
                      {lang === "NEP" ? "• सुरुवाती स्टक + कुल खरिद - अन्तिम स्टक मौज्दात" : "• Opening Stock + Total Purchases - Closing Stock"}
                    </div>
                  </div>

                  {/* Wastage Loss if any */}
                  {plTotals.wastage > 0 && (
                    <div className="py-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground font-medium">
                          {lang === "NEP" ? "स्टक नोक्सानी (Inventory Wastage / Loss)" : "Inventory Wastage & Loss"}
                        </span>
                        <span className="font-semibold text-destructive font-mono">({fmt(plTotals.wastage)})</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 pt-3 border-t-2 border-border/80">
                <div className="flex justify-between items-center py-2.5 px-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                  <span className="font-display font-bold text-sm text-foreground">
                    {lang === "NEP" ? "कुल नाफा (Gross Profit)" : "Gross Profit"}
                  </span>
                  <span className="font-mono font-extrabold text-base text-emerald-600 dark:text-emerald-400">{fmt(plTotals.gross)}</span>
                </div>
              </div>
            </Card>

            {/* Right Column: Other Income & Operating Expenses */}
            <Card className="p-4 sm:p-6 shadow-card border border-border/50 bg-card flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-3 mb-4 border-b border-border/60">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-1 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold text-xs tracking-wider">
                      EXPENSES
                    </span>
                    <div>
                      <h3 className="font-display text-lg font-bold text-foreground">
                        {lang === "NEP" ? "सञ्चालन खर्च तथा बचत (Expenses & Other Income)" : "Expenses & Other Income"}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        {lang === "NEP" ? "भाडा, बिजुली, ह्रासकट्टी र खरिद छुट आम्दानी" : "Rent, Utilities, Depreciation & Discounts"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-1 divide-y divide-border/20">
                  {/* Other Income / Discount Received */}
                  {plTotals.discountReceived > 0 && (
                    <div className="py-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground font-medium">
                          {lang === "NEP" ? "खरिदमा पाएको छुट (Discount Received)" : "Discount Received (Purchase Discount)"}
                        </span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400 font-mono">+{fmt(plTotals.discountReceived)}</span>
                      </div>
                      <div className="mt-1 pl-3 border-l-2 border-emerald-500/40 text-xs text-muted-foreground">
                        {lang === "NEP" ? "• खरिद बिलहरूबाट प्राप्त कुल व्यापारिक छुट" : "• Commercial discounts received on purchase bills"}
                      </div>
                    </div>
                  )}

                  {/* Operating & Indirect Expenses with Sub-ledger breakdown */}
                  <div className="py-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground font-medium">
                        {lang === "NEP" ? "सञ्चालन तथा अन्य खर्चहरू (Operating Expenses)" : "Operating & Administrative Expenses"}
                      </span>
                      <span className="font-semibold text-destructive font-mono">({fmt(plTotals.exp)})</span>
                    </div>
                    {plTotals.itemizedExpenses && plTotals.itemizedExpenses.length > 0 ? (
                      <div className="mt-1.5 pl-3 border-l-2 border-rose-500/40 space-y-1 max-h-56 overflow-y-auto pr-1">
                        {plTotals.itemizedExpenses.map(it => (
                          <div key={it.id} className="flex justify-between text-xs text-muted-foreground">
                            <span className="truncate pr-2">• {it.name}</span>
                            <span className="font-mono font-medium text-destructive shrink-0">({fmt(it.amount)})</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-1 pl-3 border-l-2 border-border/40 text-xs text-muted-foreground">
                        {lang === "NEP" ? "कुनै सञ्चालन खर्च प्रविष्टि छैन (Rs. ०.००)" : "No operating expenses recorded (Rs. 0.00)"}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-3 border-t-2 border-border/80">
                <div className={`flex justify-between items-center py-2.5 px-3.5 rounded-xl ${plTotals.net >= 0 ? "bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400" : "bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400"}`}>
                  <span className="font-display font-bold text-sm text-foreground">
                    {lang === "NEP" ? "खुद व्यापारिक नाफा / नोक्सान (Net Profit)" : (plTotals.net >= 0 ? "Net Profit" : "Net Loss")}
                  </span>
                  <span className="font-mono font-extrabold text-base">{fmt(plTotals.net)}</span>
                </div>
              </div>
            </Card>
          </div>

          {/* Net Business Profit Section (Full Width Banner) */}
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 p-5 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent border border-primary/25 rounded-2xl shadow-sm">
            <div>
              <div className="text-xs font-bold text-primary uppercase tracking-widest">
                {lang === "NEP" ? "अन्तिम खुद नाफा (Net Business Profit)" : "Net Business Profit"}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                {lang === "NEP"
                  ? `हिसाब: कुल नाफा ${plTotals.discountReceived > 0 ? "+ अन्य आम्दानी " : ""}- कुल खर्च`
                  : `Calculated as: Gross Profit ${plTotals.discountReceived > 0 ? "+ Other Income " : ""}- Total Expenses`}
              </div>
            </div>
            <div className={`text-3xl md:text-4xl font-display font-bold ${plTotals.net >= 0 ? "text-primary" : "text-destructive"}`}>
              {fmt(plTotals.net)}
            </div>
          </div>
        </TabsContent>

        {/* Balance Sheet Tab */}
        <TabsContent value="balancesheet" className="space-y-4">
          <BalanceSheet
            hideHeader
            onNavigateToTrial={() => handleTabChange("trial")}
          />
        </TabsContent>

        {/* Trial Balance Tab */}
        <TabsContent value="trial" className="space-y-4">
          <TrialBalanceView />
        </TabsContent>

        {/* Stock Summary Tab */}
        <TabsContent value="stock" className="space-y-4">
          <StockSummaryView />
        </TabsContent>

        {/* Ratio Analysis Tab */}
        <TabsContent value="ratios" className="space-y-4">
          <RatioAnalysisView />
        </TabsContent>

        {/* Registers Tab: Available for both PAN & VAT Shops */}
        <TabsContent value="registers" className="space-y-4">
          {/* Header, Month Navigation & Print Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-card p-4 rounded-xl shadow-card border border-border/40">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-foreground">खरिद तथा बिक्री खाता (Purchase & Sales Registers)</h2>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30 flex items-center gap-1 transition-all cursor-pointer shadow-xs active:scale-95"
                    title="आर्थिक वर्ष परिवर्तन गर्नुहोस्"
                  >
                    <Landmark className="h-3 w-3" />
                    <span>{regFiscalYear.labelNp} ({regFiscalYear.labelEn})</span>
                    <ChevronDown className="h-3 w-3 opacity-70" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">
                    आर्थिक वर्ष छान्नुहोस् (Select Fiscal Year)
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {fyOptions.map((fy) => {
                    const isSelected = fy.bsStartYear === regFiscalYear.bsStartYear;
                    return (
                      <DropdownMenuItem
                        key={fy.bsStartYear}
                        onClick={() => handleSelectRegFiscalYear(fy)}
                        className={`cursor-pointer text-xs font-medium flex items-center justify-between ${
                          isSelected ? "bg-primary/10 text-primary font-bold" : ""
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Landmark className="h-3.5 w-3.5 text-primary" />
                          <span>{fy.labelNp} ({fy.labelEn})</span>
                        </div>
                        {isSelected && <span className="text-[10px] font-bold text-primary">✓</span>}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-primary/15 text-primary border border-primary/30">
                {isVatShop ? "VAT Registered" : "PAN Registered"}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Month Picker Navigation */}
              <div className="flex items-center bg-muted/60 border border-border/60 rounded-lg p-0.5 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={goToPrevRegMonth}
                  title="Previous Month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="font-semibold text-xs px-2.5 py-1 min-w-[110px] text-center select-none text-foreground hover:bg-background/80 rounded transition-colors flex items-center justify-center gap-1 cursor-pointer"
                      title="महिना छान्नुहोस् (Select Month)"
                    >
                      <span>{MONTHS_EN[regMonth.month]} {regMonth.year}</span>
                      <ChevronDown className="h-3 w-3 opacity-60" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" className="w-48 max-h-72 overflow-y-auto">
                    <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
                      <span>महिना छान्नुहोस्</span>
                      <span className="font-bold text-foreground">{regMonth.year}</span>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {MONTHS_EN.map((mName, mIdx) => {
                      const isFuture = regMonth.year === new Date().getFullYear() && mIdx > new Date().getMonth();
                      const isSelected = mIdx === regMonth.month;
                      return (
                        <DropdownMenuItem
                          key={mIdx}
                          disabled={isFuture}
                          onClick={() => {
                            setRegPagePurchases(1);
                            setRegPageSales(1);
                            setRegMonth({ year: regMonth.year, month: mIdx });
                          }}
                          className={`cursor-pointer text-xs flex items-center justify-between py-1.5 ${
                            isSelected ? "bg-primary/10 text-primary font-bold" : ""
                          } ${isFuture ? "opacity-35 cursor-not-allowed" : ""}`}
                        >
                          <span>{mName}</span>
                          {isSelected && <span className="text-[10px] font-bold text-primary">✓</span>}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={goToNextRegMonth}
                  disabled={regMonth.year === new Date().getFullYear() && regMonth.month === new Date().getMonth()}
                  title="Next Month"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              <Button onClick={handlePrintRegistersReport} variant="outline" size="sm" className="h-8 gap-1.5 shrink-0">
                <Printer className="h-3.5 w-3.5 text-primary" />
                प्रिन्ट / PDF
              </Button>
            </div>
          </div>

          {/* Month Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Card
              onClick={() => setRegViewFilter("purchases")}
              className={`p-4 shadow-card border transition-all cursor-pointer hover:border-primary/50 ${
                regViewFilter === "purchases" ? "bg-primary/10 border-primary" : "bg-secondary/30 border-transparent"
              }`}
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold uppercase">
                <span>कुल खरिद (Total Purchases)</span>
                <ShoppingBag className="h-4 w-4 text-blue-500" />
              </div>
              <div className="font-display text-2xl font-bold text-foreground mt-2">
                {fmt(regMonthlyTotals.totalPurchasesAmount)}
              </div>
              <div className="text-xs text-muted-foreground mt-1 border-t border-border/40 pt-1.5 flex justify-between">
                <span>जम्मा खरिद प्रविष्टि:</span>
                <span className="font-semibold text-foreground">{regMonthlyTotals.purchasesList.length} वटा</span>
              </div>
            </Card>

            <Card
              onClick={() => setRegViewFilter("sales")}
              className={`p-4 shadow-card border transition-all cursor-pointer hover:border-primary/50 ${
                regViewFilter === "sales" ? "bg-primary/10 border-primary" : "bg-secondary/30 border-transparent"
              }`}
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold uppercase">
                <span>कुल बिक्री (Total Sales)</span>
                <Receipt className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="font-display text-2xl font-bold text-foreground mt-2">
                {fmt(regMonthlyTotals.totalSalesAmount)}
              </div>
              <div className="text-xs text-muted-foreground mt-1 border-t border-border/40 pt-1.5 flex justify-between">
                <span>जम्मा बिक्री बिल:</span>
                <span className="font-semibold text-foreground">{regMonthlyTotals.salesList.length} वटा</span>
              </div>
            </Card>

            {/* 3rd Card: Nepal Tax Status & Estimation (नेपाल आयकर तथा दायित्व) */}
            <Card
              onClick={() => setShowTaxDetails(!showTaxDetails)}
              className="p-4 shadow-elegant border transition-all cursor-pointer bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 text-white hover:border-indigo-400/50 relative overflow-hidden group"
            >
              <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-500/10 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none group-hover:bg-indigo-500/20 transition-all" />
              
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-indigo-200">
                <div className="flex items-center gap-1.5">
                  <Scale className="h-4 w-4 text-indigo-400" />
                  <span>नेपाल आयकर दायित्व ({taxCompliance.category})</span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  IRD Nepal
                </span>
              </div>

              <div className="flex items-baseline justify-between mt-2">
                <div className="font-display text-2xl font-bold text-white">
                  {fmt(taxCompliance.estimatedTax)}
                  <span className="text-xs font-normal text-indigo-300 ml-1.5">
                    (अनुमानित कर)
                  </span>
                </div>
              </div>

              <div className="text-[11px] text-indigo-200/90 mt-1 border-t border-indigo-500/20 pt-1.5 flex items-center justify-between">
                <span className="truncate pr-2">{taxCompliance.taxBasisExplanation}</span>
                <span className="text-[10px] text-indigo-300 underline font-semibold shrink-0">
                  {showTaxDetails ? "लुकाउनुहोस् ▲" : "विवरण हेर्नुहोस् ▼"}
                </span>
              </div>
            </Card>
          </div>

          {/* Mandatory VAT Registration Alert Banner */}
          {taxCompliance.vatAlert && (
            <div className="p-3.5 bg-amber-500/15 border-2 border-amber-500/40 rounded-xl text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in slide-in-from-top-1">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                  <AlertCircle className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <span>⚠️ भ्याट अनिवार्य दर्ता तथा कानुनी सूचना (Mandatory VAT Registration Alert)</span>
                  </div>
                  <p className="text-xs text-amber-900/90 dark:text-amber-200 mt-1 leading-relaxed">
                    {taxCompliance.vatSpecificNotice ? (
                      <>
                        {taxCompliance.vatSpecificNotice} <strong>(हालको वार्षिक कारोबार: {fmt(taxCompliance.annualSales)})</strong>
                      </>
                    ) : (
                      <>
                        तपाईंको पछिल्लो १२ महिनाको कुल कारोबार <strong>{fmt(taxCompliance.annualSales)}</strong> पुगेको छ, जुन नेपाल सरकार आन्तरिक राजस्व विभागले तोकेको भ्याट सीमा <strong>({taxCompliance.vatThresholdLabel})</strong> भन्दा बढी हो। मूल्य अभिवृद्धि कर ऐन अनुसार अब व्यवसाय <strong>भ्याट (VAT) मा दर्ता</strong> हुनु अनिवार्य छ।
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="shrink-0 flex items-center gap-2">
                <span className="text-xs px-2.5 py-1 rounded-md bg-amber-500/20 font-bold border border-amber-500/30">
                  सीमा: {taxCompliance.vatThresholdLabel}
                </span>
              </div>
            </div>
          )}

          {/* Expandable Tax Compliance Details Drawer */}
          {showTaxDetails && (
            <Card className="p-4 bg-secondary/30 border border-primary/20 rounded-xl space-y-4 animate-in fade-in duration-200">
              <div className="flex items-center justify-between border-b border-border/50 pb-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <h4 className="font-bold text-sm text-foreground">
                    नेपाल आन्तरिक राजस्व विभाग (IRD) आयकर तथा कारोबार विश्लेषण
                  </h4>
                </div>
                <span className="text-xs font-medium text-muted-foreground">
                  आर्थिक वर्ष २०८१/८२ - २०८३ नियम
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* 1. Category Card */}
                <div className="p-3 rounded-lg bg-background/60 border border-border/60">
                  <div className="text-[11px] font-semibold text-muted-foreground uppercase">करदाता वर्ग (Tax Category)</div>
                  <div className="font-bold text-base text-primary mt-1">{taxCompliance.categoryTitle}</div>
                  <div className="text-xs text-muted-foreground mt-1 leading-snug">{taxCompliance.categoryDesc}</div>
                  <div className="text-[11px] font-medium text-foreground/80 mt-2 pt-2 border-t border-border/40">
                    दाखिला समय: <span className="font-semibold text-primary">{taxCompliance.filingPeriod}</span>
                  </div>
                </div>

                {/* 2. Turnover Progress Card */}
                <div className="p-3 rounded-lg bg-background/60 border border-border/60">
                  <div className="text-[11px] font-semibold text-muted-foreground uppercase">वार्षिक कारोबार (12-Month Sales)</div>
                  <div className="font-bold text-base text-foreground mt-1">{fmt(taxCompliance.annualSales)}</div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {taxCompliance.annualSales >= 10000000
                      ? "१ करोड भन्दा माथि (नियमित अडिट करदाता)"
                      : taxCompliance.isVatShop
                        ? `१ करोड कारोबार सीमासम्म (हाल ${taxCompliance.progressPercent}%)`
                        : taxCompliance.category === "D-01" 
                          ? "D-01 अधिकतम सीमा रु ३०,००,००० सम्म"
                          : "D-02 अधिकतम सीमा रु १,००,००,००० सम्म"}
                  </div>
                  <div className="w-full bg-secondary rounded-full h-1.5 mt-2.5 overflow-hidden">
                    <div 
                      className={`h-full rounded-full transition-all duration-500 ${
                        taxCompliance.annualSales >= 5000000 ? "bg-amber-500" : "bg-primary"
                      }`}
                      style={{ width: `${Math.max(taxCompliance.annualSales > 0 ? 1 : 0, taxCompliance.progressPercent)}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-1.5 flex justify-between">
                    <span>०</span>
                    <span>{taxCompliance.category === "D-01" ? "३० लाख" : "१ करोड"}</span>
                  </div>
                </div>

                {/* 3. Estimated Tax & Base */}
                <div className="p-3 rounded-lg bg-background/60 border border-border/60">
                  <div className="text-[11px] font-semibold text-muted-foreground uppercase">अनुमानित आयकर (Est. Income Tax)</div>
                  <div className="font-display font-bold text-xl text-emerald-600 dark:text-emerald-400 mt-1">
                    {fmt(taxCompliance.estimatedTax)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">{taxCompliance.taxBasisExplanation}</div>
                  <div className="text-[11px] text-muted-foreground mt-2 pt-2 border-t border-border/40">
                    सेटिङ्स परिवर्तन गर्न: <span className="text-primary font-medium">Settings &rarr; Shop Information</span>
                  </div>
                </div>
              </div>

              {/* Legal Reference & Slabs Note with Short Bullets and Full Guide Action */}
              <div className="p-3.5 rounded-xl bg-muted/40 border border-border/50 text-xs space-y-2.5 text-muted-foreground">
                <div className="font-semibold text-foreground flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>{lang === "NEP" ? "आयकर ऐन, २०५८ तथा आर्थिक ऐनका मुख्य मापदण्डहरू (संक्षिप्त सारांश):" : "Official Nepal Tax & Statutory Highlights:"}</span>
                  </div>
                  <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                    IRD NEPAL
                  </span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-[11px] leading-relaxed pl-1 text-foreground/90">
                  <li><strong>D-01 (३० लाखसम्म कारोबार):</strong> अडिट नचाहिने; महानगर/उपमहानगरमा रु ७,५००, नगरपालिकामा रु ४,००० र गाउँपालिकामा रु २,५०० एकमुष्ट कर।</li>
                  <li><strong>D-02 (३० लाख देखि १ करोडसम्म):</strong> अडिट नचाहिने; ग्यास/चुरोटमा ०.२५%, सामान्य खुद्रा व्यापारमा ०.७५%, सेवा, होटल तथा क्याफेमा २% कर।</li>
                  <li><strong>D-03 (१ करोडभन्दा माथि वा भ्याट दर्ता):</strong> दर्तावाला अडिटरबाट लेखापरीक्षण गरी खुद नाफामा व्यक्तिगत स्ल्याब (१% देखि ३६%) वा कम्पनी २५% कर।</li>
                  <li><strong>D-04 (कर छुट निकायहरू):</strong> गैर-सरकारी संस्था (NGO), ट्रस्ट, गुठीका लागि ०% कर (वार्षिक सूचना विवरण मात्र पेश गर्नुपर्ने)।</li>
                  <li><strong>भ्याट सीमा:</strong> पछिल्लो १२ महिनामा सामान कारोबार रु ५० लाख (वा सेवा/होटल रु २० लाख) नाघेमा ३० दिनभित्र अनिवार्य भ्याट दर्ता गर्नुपर्ने।</li>
                </ul>
                <div className="pt-2 border-t border-border/40 flex flex-col sm:flex-row items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    {lang === "NEP" ? "सबै स्ल्याब, भ्याट, महिला उद्यमी छुट र पूर्ण कानुन पढ्न:" : "To read all slabs, VAT rules & exemptions:"}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveTab("taxguide")}
                    className="h-7 px-3 text-[11px] font-bold text-primary hover:text-primary border-primary/30 hover:bg-primary/10 gap-1.5 shrink-0"
                  >
                    <BookOpen className="h-3 w-3" />
                    <span>{lang === "NEP" ? "📖 सम्पूर्ण विस्तृत कर दिग्दर्शन हेर्नुहोस् ➜" : "View Full Tax Guide ➜"}</span>
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {/* Dedicated Register Control Bar (Direct Search & Register Tabs) */}
          <div className="bg-card p-3 rounded-xl shadow-card border border-border/50 flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Register Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-muted/60 border border-border/60 rounded-lg shrink-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => { setRegViewFilter("all"); setRegPagePurchases(1); setRegPageSales(1); }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
                  regViewFilter === "all"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                सबै खाताहरू (All)
              </button>
              <button
                type="button"
                onClick={() => { setRegViewFilter("purchases"); setRegPagePurchases(1); }}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
                  regViewFilter === "purchases"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ShoppingBag className="h-3.5 w-3.5 text-blue-500" />
                <span>१. खरिद खाता ({filteredRegPurchases.length})</span>
              </button>
              <button
                type="button"
                onClick={() => { setRegViewFilter("sales"); setRegPageSales(1); }}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
                  regViewFilter === "sales"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Receipt className="h-3.5 w-3.5 text-emerald-500" />
                <span>२. बिक्री खाता ({filteredRegSales.length})</span>
              </button>
            </div>

            {/* Direct Search Input with clear button and live count */}
            <div className="flex items-center gap-2 flex-1 max-w-md md:justify-end">
              <div className="relative w-full">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="बिल नं., भौचर नं., ग्राहक/सप्लायर वा PAN खोज्नुहोस्..."
                  value={regSearch}
                  onChange={(e) => {
                    setRegSearch(e.target.value);
                    setRegPagePurchases(1);
                    setRegPageSales(1);
                  }}
                  className="h-9 pl-9 pr-8 text-xs bg-background/90 font-medium"
                />
                {regSearch && (
                  <button
                    type="button"
                    onClick={() => { setRegSearch(""); setRegPagePurchases(1); setRegPageSales(1); }}
                    className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded-full"
                    title="खोजी खाली गर्नुहोस् (Clear)"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {regSearch.trim() && (
                <span className="text-xs px-2.5 py-1 rounded-md bg-primary/10 text-primary font-medium border border-primary/20 shrink-0 whitespace-nowrap">
                  {filteredRegPurchases.length + filteredRegSales.length} भेटियो
                </span>
              )}
            </div>
          </div>

          {/* Section 1: Purchase Register */}
          {(regViewFilter === "all" || regViewFilter === "purchases") && (
            <Card className="shadow-card border-0 overflow-hidden">
              <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-primary" />
                  <h3 className="font-bold text-sm text-foreground">१. खरिद खाता (Purchase Register)</h3>
                </div>
                <span className="text-xs text-muted-foreground font-medium">
                  {regMonthLabel} का खरिदहरू: {filteredRegPurchases.length}
                </span>
              </div>
              {/* Desktop View: Full 8-Column Table (Hidden on Mobile) */}
              <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                <table className="w-full text-left text-xs border-collapse min-w-[760px]">
                  <thead>
                    <tr className="bg-secondary/60 text-muted-foreground font-semibold border-b border-border/60">
                      <th className="p-3">मिति (Date)</th>
                      <th className="p-3">भौचर नं. (Voucher)</th>
                      <th className="p-3">सप्लायरको नाम</th>
                      <th className="p-3">सप्लायर PAN</th>
                      <th className="p-3">सप्लायर बिल नं.</th>
                      <th className="p-3">भुक्तानी</th>
                      <th className="p-3 text-right">कुल रकम</th>
                      <th className="p-3 text-center">प्रिन्ट</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {pagedRegPurchases.map((p: any) => (
                      <tr key={p.id} className="hover:bg-secondary/20 transition-colors">
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-semibold text-foreground">
                            {resolveDualDates(p.created_at || p.date, p.date_bs).primaryBsDisplay}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            ({p.created_at ? format(new Date(p.created_at), "dd/MM/yyyy") : p.date || "—"})
                          </div>
                        </td>
                        <td className="p-3 font-mono font-medium text-foreground">
                          {p.voucherNo}
                        </td>
                        <td className="p-3 font-semibold text-foreground truncate max-w-[160px]">
                          {p.supplierName}
                        </td>
                        <td className="p-3 text-muted-foreground font-mono">
                          {p.supplierPan}
                        </td>
                        <td className="p-3 font-medium text-foreground">
                          {p.billNo}
                        </td>
                        <td className="p-3">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            p.payment_mode === "credit" ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          }`}>
                            {p.payment_mode || "cash"}
                          </span>
                        </td>
                        <td className="p-3 text-right font-bold text-foreground">
                          {fmt(p.total)}
                        </td>
                        <td className="p-3 text-center">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-primary"
                            onClick={() => handleReprintPurchase(p)}
                            title="भौचर प्रिन्ट (Print Inward Voucher)"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {filteredRegPurchases.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-6 text-center text-muted-foreground">
                          {regSearch.trim() ? "खोजेको विवरणसँग मिल्ने कुनै खरिद फेला परेन।" : `${regMonthLabel} मा कुनै खरिद प्रविष्टि फेला परेन।`}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredRegPurchases.length > 0 && (
                    <tfoot>
                      <tr className="bg-muted/40 font-bold border-t border-border">
                        <td colSpan={6} className="p-3 uppercase text-muted-foreground">
                          कुल जम्मा (Total Purchases):
                        </td>
                        <td className="p-3 text-right text-primary">
                          {fmt(filteredRegPurchases.reduce((s: number, r: any) => s + Number(r.total || 0), 0))}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {/* Mobile View: Purchase Cards List (Visible on Mobile Only) */}
              <div className="block sm:hidden p-3 space-y-2.5">
                {pagedRegPurchases.map((p: any) => (
                  <div key={p.id} className="rounded-xl border bg-card p-3 shadow-xs space-y-2">
                    {/* Top: Date, Voucher & Payment Mode */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-xs text-muted-foreground">
                          {resolveDualDates(p.created_at || p.date, p.date_bs).primaryBsDisplay} ({p.created_at ? format(new Date(p.created_at), "dd/MM/yyyy") : p.date || "—"})
                        </span>
                        <span className="font-mono font-bold text-xs text-foreground truncate">
                          {p.voucherNo || p.billNo || "Voucher"}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0 ${
                        p.payment_mode === "credit" ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      }`}>
                        {p.payment_mode || "cash"}
                      </span>
                    </div>

                    {/* Middle: Supplier Details */}
                    <div className="bg-muted/40 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="font-semibold text-foreground truncate">
                        {p.supplierName}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                        <span>PAN: {p.supplierPan || "—"}</span>
                        <span>बिल नं: {p.billNo || "—"}</span>
                      </div>
                    </div>

                    {/* Bottom: Total & Print Button */}
                    <div className="flex items-center justify-between pt-1 border-t border-border/40">
                      <div>
                        <span className="text-[10px] text-muted-foreground uppercase mr-1">कुल खरिद:</span>
                        <span className="font-bold font-mono text-sm text-foreground">{fmt(p.total)}</span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs gap-1"
                        onClick={() => handleReprintPurchase(p)}
                        title="भौचर प्रिन्ट"
                      >
                        <Printer className="h-3.5 w-3.5 text-primary" />
                        <span>प्रिन्ट</span>
                      </Button>
                    </div>
                  </div>
                ))}

                {filteredRegPurchases.length === 0 && (
                  <div className="p-6 text-center text-muted-foreground text-xs rounded-xl border bg-card">
                    {regSearch.trim() ? "खोजेको विवरणसँग मिल्ने कुनै खरिद फेला परेन।" : `${regMonthLabel} मा कुनै खरिद प्रविष्टि फेला परेन।`}
                  </div>
                )}

                {/* Mobile Total Bar */}
                {filteredRegPurchases.length > 0 && (
                  <div className="rounded-xl border border-primary/20 bg-muted/60 p-3 flex items-center justify-between text-xs font-bold mt-2">
                    <span className="uppercase text-muted-foreground">कुल जम्मा:</span>
                    <span className="font-mono text-sm text-primary">
                      {fmt(filteredRegPurchases.reduce((s: number, r: any) => s + Number(r.total || 0), 0))}
                    </span>
                  </div>
                )}
              </div>

              {/* Purchase Table Pagination */}
              {totalPurPages > 1 && (
                <div className="p-3 border-t bg-muted/20 flex items-center justify-between text-xs text-muted-foreground flex-wrap gap-2">
                  <span>
                    देखाउँदै: {(regPagePurchases - 1) * REG_PAGE_SIZE + 1} - {Math.min(filteredRegPurchases.length, regPagePurchases * REG_PAGE_SIZE)} / कुल {filteredRegPurchases.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2.5"
                      disabled={regPagePurchases <= 1}
                      onClick={() => setRegPagePurchases(p => Math.max(1, p - 1))}
                    >
                      &larr; अघिल्लो
                    </Button>
                    <span className="font-semibold px-2 text-foreground">
                      {regPagePurchases} / {totalPurPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2.5"
                      disabled={regPagePurchases >= totalPurPages}
                      onClick={() => setRegPagePurchases(p => Math.min(totalPurPages, p + 1))}
                    >
                      पछिल्लो &rarr;
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}

          {/* Section 2: Sales Register */}
          {(regViewFilter === "all" || regViewFilter === "sales") && (
            <Card className="shadow-card border-0 overflow-hidden">
              <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-primary" />
                  <h3 className="font-bold text-sm text-foreground">२. बिक्री खाता (Sales Register)</h3>
                </div>
                <span className="text-xs text-muted-foreground font-medium">
                  {regMonthLabel} का बिलहरू: {filteredRegSales.length}
                </span>
              </div>
              {/* Desktop View: Full 7-Column Table (Hidden on Mobile) */}
              <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                <table className="w-full text-left text-xs border-collapse min-w-[720px]">
                  <thead>
                    <tr className="bg-secondary/60 text-muted-foreground font-semibold border-b border-border/60">
                      <th className="p-3">मिति (Date)</th>
                      <th className="p-3">बिल / भौचर नं. (Bill / Voucher No)</th>
                      <th className="p-3">ग्राहकको नाम (Customer)</th>
                      <th className="p-3">ग्राहक PAN</th>
                      <th className="p-3">भुक्तानी</th>
                      <th className="p-3 text-right">कुल रकम</th>
                      <th className="p-3 text-center">प्रिन्ट</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {pagedRegSales.map((s: any) => (
                      <tr key={s.id} className="hover:bg-secondary/20 transition-colors">
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-semibold text-foreground">
                            {resolveDualDates(s.created_at || s.date, s.date_bs).primaryBsDisplay}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            ({s.created_at ? format(new Date(s.created_at), "dd/MM/yyyy") : s.date || "—"})
                          </div>
                        </td>
                        <td className="p-3 font-mono font-semibold text-primary">
                          {s.billNo}
                        </td>
                        <td className="p-3 font-semibold text-foreground truncate max-w-[160px]">
                          {s.customerName}
                        </td>
                        <td className="p-3 text-muted-foreground font-mono">
                          {s.customerPan}
                        </td>
                        <td className="p-3">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            s.payment_mode === "credit" ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          }`}>
                            {s.payment_mode || "cash"}
                          </span>
                        </td>
                        <td className="p-3 text-right font-bold text-foreground">
                          {fmt(s.total)}
                        </td>
                        <td className="p-3 text-center">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-primary"
                            onClick={() => handleReprintSale(s)}
                            title="बिल प्रिन्ट (Print Sales Invoice)"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {filteredRegSales.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-6 text-center text-muted-foreground">
                          {regSearch.trim() ? "खोजेको विवरणसँग मिल्ने कुनै बिक्री फेला परेन।" : `${regMonthLabel} मा कुनै बिक्री बिल फेला परेन।`}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredRegSales.length > 0 && (
                    <tfoot>
                      <tr className="bg-muted/40 font-bold border-t border-border">
                        <td colSpan={5} className="p-3 uppercase text-muted-foreground">
                          कुल जम्मा (Total Sales):
                        </td>
                        <td className="p-3 text-right text-primary">
                          {fmt(filteredRegSales.reduce((s: number, r: any) => s + Number(r.total || 0), 0))}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {/* Mobile View: Sales Cards List (Visible on Mobile Only) */}
              <div className="block sm:hidden p-3 space-y-2.5">
                {pagedRegSales.map((s: any) => (
                  <div key={s.id} className="rounded-xl border bg-card p-3 shadow-xs space-y-2">
                    {/* Top: Date, Bill No & Payment Mode */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-xs text-muted-foreground">
                          {resolveDualDates(s.created_at || s.date, s.date_bs).primaryBsDisplay} ({s.created_at ? format(new Date(s.created_at), "dd/MM/yyyy") : s.date || "—"})
                        </span>
                        <span className="font-mono font-bold text-xs text-primary truncate">
                          {s.billNo}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0 ${
                        s.payment_mode === "credit" ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      }`}>
                        {s.payment_mode || "cash"}
                      </span>
                    </div>

                    {/* Middle: Customer Details */}
                    <div className="bg-muted/40 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="font-semibold text-foreground truncate">
                        {s.customerName || "सामान्य ग्राहक (General Customer)"}
                      </div>
                      {s.customerPan && (
                        <div className="text-[11px] text-muted-foreground font-mono">
                          PAN: {s.customerPan}
                        </div>
                      )}
                    </div>

                    {/* Bottom: Total & Print Button */}
                    <div className="flex items-center justify-between pt-1 border-t border-border/40">
                      <div>
                        <span className="text-[10px] text-muted-foreground uppercase mr-1">कुल बिक्री:</span>
                        <span className="font-bold font-mono text-sm text-foreground">{fmt(s.total)}</span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs gap-1"
                        onClick={() => handleReprintSale(s)}
                        title="बिल प्रिन्ट"
                      >
                        <Printer className="h-3.5 w-3.5 text-primary" />
                        <span>प्रिन्ट</span>
                      </Button>
                    </div>
                  </div>
                ))}

                {filteredRegSales.length === 0 && (
                  <div className="p-6 text-center text-muted-foreground text-xs rounded-xl border bg-card">
                    {regSearch.trim() ? "खोजेको विवरणसँग मिल्ने कुनै बिक्री फेला परेन।" : `${regMonthLabel} मा कुनै बिक्री बिल फेला परेन।`}
                  </div>
                )}

                {/* Mobile Total Bar */}
                {filteredRegSales.length > 0 && (
                  <div className="rounded-xl border border-primary/20 bg-muted/60 p-3 flex items-center justify-between text-xs font-bold mt-2">
                    <span className="uppercase text-muted-foreground">कुल जम्मा:</span>
                    <span className="font-mono text-sm text-primary">
                      {fmt(filteredRegSales.reduce((s: number, r: any) => s + Number(r.total || 0), 0))}
                    </span>
                  </div>
                )}
              </div>

              {/* Sales Table Pagination */}
              {totalSalePages > 1 && (
                <div className="p-3 border-t bg-muted/20 flex items-center justify-between text-xs text-muted-foreground flex-wrap gap-2">
                  <span>
                    देखाउँदै: {(regPageSales - 1) * REG_PAGE_SIZE + 1} - {Math.min(filteredRegSales.length, regPageSales * REG_PAGE_SIZE)} / कुल {filteredRegSales.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2.5"
                      disabled={regPageSales <= 1}
                      onClick={() => setRegPageSales(p => Math.max(1, p - 1))}
                    >
                      &larr; अघिल्लो
                    </Button>
                    <span className="font-semibold px-2 text-foreground">
                      {regPageSales} / {totalSalePages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2.5"
                      disabled={regPageSales >= totalSalePages}
                      onClick={() => setRegPageSales(p => Math.min(totalSalePages, p + 1))}
                    >
                      पछिल्लो &rarr;
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </TabsContent>

        {isVatShop && (
          <TabsContent value="vat" className="space-y-6">
            {/* Header, Month Navigation & Print Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-card p-4 rounded-xl shadow-card border border-border/40">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold text-foreground">मासिक भ्याट विवरण (Monthly VAT Return)</h2>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30 flex items-center gap-1 transition-all cursor-pointer shadow-xs active:scale-95"
                        title="आर्थिक वर्ष परिवर्तन गर्नुहोस्"
                      >
                        <Landmark className="h-3 w-3" />
                        <span>{vatFiscalYear.labelNp} ({vatFiscalYear.labelEn})</span>
                        <ChevronDown className="h-3 w-3 opacity-70" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56">
                      <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">
                        आर्थिक वर्ष छान्नुहोस् (Select Fiscal Year)
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {fyOptions.map((fy) => {
                        const isSelected = fy.bsStartYear === vatFiscalYear.bsStartYear;
                        return (
                          <DropdownMenuItem
                            key={fy.bsStartYear}
                            onClick={() => handleSelectVatFiscalYear(fy)}
                            className={`cursor-pointer text-xs font-medium flex items-center justify-between ${
                              isSelected ? "bg-primary/10 text-primary font-bold" : ""
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <Landmark className="h-3.5 w-3.5 text-primary" />
                              <span>{fy.labelNp} ({fy.labelEn})</span>
                            </div>
                            {isSelected && <span className="text-[10px] font-bold text-primary">✓</span>}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground flex-wrap">
                  <span>
                    पसलको नाम: <strong className="text-foreground">{shopInfo?.name}</strong> · VAT/PAN: <strong className="text-foreground">{shopInfo?.pan || "N/A"}</strong>
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-primary/15 text-primary border border-primary/30">
                    Nepal IRD Standards
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Month Picker Navigation */}
                <div className="flex items-center bg-muted/60 border border-border/60 rounded-lg p-0.5 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={goToPrevVatMonth}
                    title="Previous Month"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="font-semibold text-xs px-2.5 py-1 min-w-[110px] text-center select-none text-foreground hover:bg-background/80 rounded transition-colors flex items-center justify-center gap-1 cursor-pointer"
                        title="महिना छान्नुहोस् (Select Month)"
                      >
                        <span>{vatMonthLabel}</span>
                        <ChevronDown className="h-3 w-3 opacity-60" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="center" className="w-48 max-h-72 overflow-y-auto">
                      <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
                        <span>महिना छान्नुहोस्</span>
                        <span className="font-bold text-foreground">{vatMonth.year}</span>
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {MONTHS_EN.map((mName, mIdx) => {
                        const isFuture = vatMonth.year === new Date().getFullYear() && mIdx > new Date().getMonth();
                        const isSelected = mIdx === vatMonth.month;
                        return (
                          <DropdownMenuItem
                            key={mIdx}
                            disabled={isFuture}
                            onClick={() => setVatMonth({ year: vatMonth.year, month: mIdx })}
                            className={`cursor-pointer text-xs flex items-center justify-between py-1.5 ${
                              isSelected ? "bg-primary/10 text-primary font-bold" : ""
                            } ${isFuture ? "opacity-35 cursor-not-allowed" : ""}`}
                          >
                            <span>{mName}</span>
                            {isSelected && <span className="text-[10px] font-bold text-primary">✓</span>}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={goToNextVatMonth}
                    disabled={vatMonth.year === new Date().getFullYear() && vatMonth.month === new Date().getMonth()}
                    title="Next Month"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>

                <Button onClick={handlePrintVatReport} variant="outline" size="sm" className="h-8 gap-1.5 shrink-0">
                  <Printer className="h-3.5 w-3.5 text-primary" />
                  प्रिन्ट / PDF
                </Button>
              </div>
            </div>

            {/* Section 1: VAT Summary (अनुसूची १०) */}
            <div>
              <div className="text-xs font-bold text-primary uppercase tracking-wider mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Scale className="h-4 w-4" />
                  <span>१. भ्याट समरी (VAT Return Summary - अनुसूची १०)</span>
                </div>
                <span className="text-[11px] font-medium text-muted-foreground lowercase">अवधि: {vatMonthLabel}</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Output VAT Card */}
                <Card className="p-4 shadow-card border-0 bg-secondary/30 relative overflow-hidden">
                  <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold uppercase">
                    <span>बिक्री भ्याट (Output VAT)</span>
                    <ArrowUpRight className="h-4 w-4 text-emerald-500" />
                  </div>
                  <div className="font-display text-2xl font-bold text-foreground mt-2">
                    {fmt(vatMonthlyTotals.outputVat)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 flex justify-between border-t border-border/40 pt-1.5">
                    <span>करयोग्य बिक्री:</span>
                    <span className="font-semibold text-foreground">{fmt(vatMonthlyTotals.taxableSales)}</span>
                  </div>
                </Card>

                {/* Input VAT Card */}
                <Card className="p-4 shadow-card border-0 bg-secondary/30 relative overflow-hidden">
                  <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold uppercase">
                    <span>खरिद भ्याट कट्टी (Input VAT)</span>
                    <ArrowDownRight className="h-4 w-4 text-blue-500" />
                  </div>
                  <div className="font-display text-2xl font-bold text-foreground mt-2">
                    {fmt(vatMonthlyTotals.inputVat)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 flex justify-between border-t border-border/40 pt-1.5">
                    <span>करयोग्य खरिद:</span>
                    <span className="font-semibold text-foreground">{fmt(vatMonthlyTotals.taxablePurchases)}</span>
                  </div>
                </Card>

                {/* Net VAT Payable / Credit Card */}
                <Card
                  className={`p-4 shadow-elegant border-0 text-white ${vatMonthlyTotals.netPayable > 0
                      ? "bg-gradient-to-br from-emerald-600 to-teal-700"
                      : vatMonthlyTotals.closingCredit > 0
                        ? "bg-gradient-to-br from-blue-600 to-indigo-700"
                        : "bg-gradient-to-br from-slate-600 to-gray-700"
                    }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider opacity-90">
                    <span>
                      {vatMonthlyTotals.netPayable > 0
                        ? "सरकारलाई तिर्नुपर्ने खुद भ्याट"
                        : vatMonthlyTotals.closingCredit > 0
                          ? "अर्को महिना सर्ने भ्याट क्रेडिट"
                          : "भ्याट हिसाब बराबर (Nil)"}
                    </span>
                    <Receipt className="h-4 w-4 opacity-80" />
                  </div>
                  <div className="font-display text-2xl font-bold mt-2">
                    {fmt(vatMonthlyTotals.netPayable > 0 ? vatMonthlyTotals.netPayable : vatMonthlyTotals.closingCredit)}
                  </div>
                  <div className="text-[11px] opacity-90 mt-1 border-t border-white/20 pt-1.5">
                    {vatMonthlyTotals.netPayable > 0
                      ? `Net Payable to IRD (बिक्री भ्याट - खरिद भ्याट${vatMonthlyTotals.openingCredit > 0 ? " - अघिल्लो क्रेडिट" : ""})`
                      : vatMonthlyTotals.closingCredit > 0
                        ? "VAT Credit Carried Forward to Next Month"
                        : "No tax payable or excess credit for this period"}
                  </div>
                </Card>
              </div>
            </div>

            {/* Section 2: Purchase Register (अनुसूची ८) */}
            <Card className="shadow-card border-0 overflow-hidden">
              <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-primary" />
                  <h3 className="font-bold text-sm text-foreground">२. खरिद खाता (Purchase Register - अनुसूची ८)</h3>
                </div>
                <span className="text-xs text-muted-foreground font-medium">
                  {vatMonthLabel} का बिलहरू: {vatMonthlyTotals.purchasesList.length}
                </span>
              </div>
              {/* Desktop View: Full 7-Column Table (Hidden on Mobile) */}
              <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-secondary/60 text-muted-foreground font-semibold border-b border-border/60">
                      <th className="p-3">मिति (Date)</th>
                      <th className="p-3">सप्लायरको नाम</th>
                      <th className="p-3">सप्लायर PAN</th>
                      <th className="p-3">बिल नं. (Bill No)</th>
                      <th className="p-3 text-right">करयोग्य खरिद</th>
                      <th className="p-3 text-right">१३% भ्याट</th>
                      <th className="p-3 text-right">कुल रकम</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {vatMonthlyTotals.purchasesList.map((p: any) => (
                      <tr key={p.id} className="hover:bg-secondary/20 transition-colors">
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-semibold text-foreground">
                            {resolveDualDates(p.created_at || p.date, p.date_bs).primaryBsDisplay}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            ({p.created_at ? format(new Date(p.created_at), "dd/MM/yyyy") : p.date || "—"})
                          </div>
                        </td>
                        <td className="p-3 font-semibold text-foreground truncate max-w-[160px]">{p.supplierName}</td>
                        <td className="p-3 text-muted-foreground font-mono">{p.supplierPan}</td>
                        <td className="p-3 font-medium text-foreground">{p.billNo}</td>
                        <td className="p-3 text-right font-medium">{fmt(p.taxable)}</td>
                        <td className="p-3 text-right font-semibold text-blue-600 dark:text-blue-400">{fmt(p.vat)}</td>
                        <td className="p-3 text-right font-bold text-foreground">{fmt(p.total)}</td>
                      </tr>
                    ))}
                    {vatMonthlyTotals.purchasesList.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-6 text-center text-muted-foreground">
                          {vatMonthLabel} मा कुनै खरिद बिल फेला परेन।
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {vatMonthlyTotals.purchasesList.length > 0 && (
                    <tfoot>
                      <tr className="bg-muted/40 font-bold border-t border-border">
                        <td colSpan={4} className="p-3 uppercase text-muted-foreground">कुल जम्मा (Total Purchases):</td>
                        <td className="p-3 text-right text-foreground">{fmt(vatMonthlyTotals.taxablePurchases)}</td>
                        <td className="p-3 text-right text-blue-600 dark:text-blue-400">{fmt(vatMonthlyTotals.inputVat)}</td>
                        <td className="p-3 text-right text-primary">{fmt(vatMonthlyTotals.totalPurchasesWithVat + vatMonthlyTotals.nonTaxablePurchases)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {/* Mobile View: VAT Purchase Cards List (Visible on Mobile Only) */}
              <div className="block sm:hidden p-3 space-y-2.5">
                {vatMonthlyTotals.purchasesList.map((p: any) => (
                  <div key={p.id} className="rounded-xl border bg-card p-3 shadow-xs space-y-2">
                    {/* Top: Date & Bill No */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-muted-foreground">
                        {resolveDualDates(p.created_at || p.date, p.date_bs).primaryBsDisplay} ({p.created_at ? format(new Date(p.created_at), "dd/MM/yyyy") : p.date || "—"})
                      </span>
                      <span className="font-mono font-bold text-foreground">
                        बिल नं: {p.billNo || "—"}
                      </span>
                    </div>

                    {/* Middle: Supplier & PAN */}
                    <div className="bg-muted/40 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="font-semibold text-foreground truncate">{p.supplierName}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">PAN: {p.supplierPan || "—"}</div>
                    </div>

                    {/* Bottom Breakdown: Taxable & VAT & Total */}
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-border/40 text-[11px]">
                      <div>
                        <div className="text-[10px] text-muted-foreground uppercase">करयोग्य रकम</div>
                        <div className="font-mono font-semibold text-foreground mt-0.5">{fmt(p.taxable)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-blue-600 dark:text-blue-400 uppercase font-medium">१३% भ्याट</div>
                        <div className="font-mono font-bold text-blue-600 dark:text-blue-400 mt-0.5">{fmt(p.vat)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-muted-foreground uppercase">कुल रकम</div>
                        <div className="font-mono font-bold text-foreground mt-0.5">{fmt(p.total)}</div>
                      </div>
                    </div>
                  </div>
                ))}

                {vatMonthlyTotals.purchasesList.length === 0 && (
                  <div className="p-6 text-center text-muted-foreground text-xs rounded-xl border bg-card">
                    {vatMonthLabel} मा कुनै खरिद बिल फेला परेन।
                  </div>
                )}

                {/* Mobile Totals Card */}
                {vatMonthlyTotals.purchasesList.length > 0 && (
                  <div className="rounded-xl border border-primary/20 bg-muted/60 p-3 space-y-1.5 text-xs mt-2">
                    <div className="flex justify-between items-center text-muted-foreground">
                      <span>करयोग्य खरिद:</span>
                      <span className="font-mono font-semibold text-foreground">{fmt(vatMonthlyTotals.taxablePurchases)}</span>
                    </div>
                    <div className="flex justify-between items-center text-blue-600 dark:text-blue-400 font-semibold">
                      <span>खरिद भ्याट कट्टी (Input VAT):</span>
                      <span className="font-mono font-bold">{fmt(vatMonthlyTotals.inputVat)}</span>
                    </div>
                    <div className="flex justify-between items-center font-bold pt-1 border-t border-border/40">
                      <span>कुल खरिद (Total):</span>
                      <span className="font-mono text-primary text-sm">{fmt(vatMonthlyTotals.totalPurchasesWithVat + vatMonthlyTotals.nonTaxablePurchases)}</span>
                    </div>
                  </div>
                )}
              </div>
            </Card>

            {/* Section 3: Sales Register (अनुसूची ९) */}
            <Card className="shadow-card border-0 overflow-hidden">
              <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-primary" />
                  <h3 className="font-bold text-sm text-foreground">३. बिक्री खाता (Sales Register - अनुसूची ९)</h3>
                </div>
                <span className="text-xs text-muted-foreground font-medium">
                  {vatMonthLabel} का बिलहरू: {vatMonthlyTotals.salesList.length}
                </span>
              </div>
              {/* Desktop View: Full 7-Column Table (Hidden on Mobile) */}
              <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-secondary/60 text-muted-foreground font-semibold border-b border-border/60">
                      <th className="p-3">मिति (Date)</th>
                      <th className="p-3">बिजक नं. (Invoice)</th>
                      <th className="p-3">खरिदकर्ताको नाम</th>
                      <th className="p-3">ग्राहक PAN</th>
                      <th className="p-3 text-right">करयोग्य बिक्री</th>
                      <th className="p-3 text-right">१३% भ्याट</th>
                      <th className="p-3 text-right">कुल रकम</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {vatMonthlyTotals.salesList.map((s: any) => (
                      <tr key={s.id} className="hover:bg-secondary/20 transition-colors">
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-semibold text-foreground">
                            {resolveDualDates(s.created_at || s.date, s.date_bs).primaryBsDisplay}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            ({s.created_at ? format(new Date(s.created_at), "dd/MM/yyyy") : s.date || "—"})
                          </div>
                        </td>
                        <td className="p-3 font-mono font-semibold text-primary">{s.bill_no || s.id.slice(-6).toUpperCase()}</td>
                        <td className="p-3 font-semibold text-foreground truncate max-w-[160px]">{s.customerName}</td>
                        <td className="p-3 text-muted-foreground font-mono">{s.customerPan}</td>
                        <td className="p-3 text-right font-medium">{fmt(s.taxable)}</td>
                        <td className="p-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">{fmt(s.vat)}</td>
                        <td className="p-3 text-right font-bold text-foreground">{fmt(s.total)}</td>
                      </tr>
                    ))}
                    {vatMonthlyTotals.salesList.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-6 text-center text-muted-foreground">
                          {vatMonthLabel} मा कुनै बिक्री बिल फेला परेन।
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {vatMonthlyTotals.salesList.length > 0 && (
                    <tfoot>
                      <tr className="bg-muted/40 font-bold border-t border-border">
                        <td colSpan={4} className="p-3 uppercase text-muted-foreground">कुल जम्मा (Total Sales):</td>
                        <td className="p-3 text-right text-foreground">{fmt(vatMonthlyTotals.taxableSales)}</td>
                        <td className="p-3 text-right text-emerald-600 dark:text-emerald-400">{fmt(vatMonthlyTotals.outputVat)}</td>
                        <td className="p-3 text-right text-primary">{fmt(vatMonthlyTotals.totalSalesWithVat + vatMonthlyTotals.nonTaxableSales)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {/* Mobile View: VAT Sales Cards List (Visible on Mobile Only) */}
              <div className="block sm:hidden p-3 space-y-2.5 pb-20">
                {vatMonthlyTotals.salesList.map((s: any) => (
                  <div key={s.id} className="rounded-xl border bg-card p-3 shadow-xs space-y-2">
                    {/* Top: Date & Invoice No */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-muted-foreground">
                        {resolveDualDates(s.created_at || s.date, s.date_bs).primaryBsDisplay} ({s.created_at ? format(new Date(s.created_at), "dd/MM/yyyy") : s.date || "—"})
                      </span>
                      <span className="font-mono font-bold text-primary">
                        {s.bill_no || s.id.slice(-6).toUpperCase()}
                      </span>
                    </div>

                    {/* Middle: Customer & PAN */}
                    <div className="bg-muted/40 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="font-semibold text-foreground truncate">{s.customerName || "सामान्य ग्राहक (General Customer)"}</div>
                      {s.customerPan && <div className="text-[11px] text-muted-foreground font-mono">PAN: {s.customerPan}</div>}
                    </div>

                    {/* Bottom Breakdown: Taxable & VAT & Total */}
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-border/40 text-[11px]">
                      <div>
                        <div className="text-[10px] text-muted-foreground uppercase">करयोग्य बिक्री</div>
                        <div className="font-mono font-semibold text-foreground mt-0.5">{fmt(s.taxable)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-medium">१३% भ्याट</div>
                        <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{fmt(s.vat)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-muted-foreground uppercase">कुल रकम</div>
                        <div className="font-mono font-bold text-foreground mt-0.5">{fmt(s.total)}</div>
                      </div>
                    </div>
                  </div>
                ))}

                {vatMonthlyTotals.salesList.length === 0 && (
                  <div className="p-6 text-center text-muted-foreground text-xs rounded-xl border bg-card">
                    {vatMonthLabel} मा कुनै बिक्री बिल फेला परेन।
                  </div>
                )}

                {/* Mobile Totals Card */}
                {vatMonthlyTotals.salesList.length > 0 && (
                  <div className="rounded-xl border border-primary/20 bg-muted/60 p-3 space-y-1.5 text-xs mt-2">
                    <div className="flex justify-between items-center text-muted-foreground">
                      <span>करयोग्य बिक्री:</span>
                      <span className="font-mono font-semibold text-foreground">{fmt(vatMonthlyTotals.taxableSales)}</span>
                    </div>
                    <div className="flex justify-between items-center text-emerald-600 dark:text-emerald-400 font-semibold">
                      <span>बिक्री भ्याट (Output VAT):</span>
                      <span className="font-mono font-bold">{fmt(vatMonthlyTotals.outputVat)}</span>
                    </div>
                    <div className="flex justify-between items-center font-bold pt-1 border-t border-border/40">
                      <span>कुल बिक्री (Total):</span>
                      <span className="font-mono text-primary text-sm">{fmt(vatMonthlyTotals.totalSalesWithVat + vatMonthlyTotals.nonTaxableSales)}</span>
                    </div>
                  </div>
                )}
              </div>
            </Card>

            {/* Section 4: IRD Annex-13 (अनुसूची १३ - वार्षिक पार्टीगत विवरण) */}
            <Card className="p-4 sm:p-5 shadow-card border border-border/40 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-sm text-foreground">४. अनुसूची–१३ (IRD Annex-13 · {vatFiscalYear.labelNp})</h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                      ≥ रु. १,००,००० ({annex13Data.overThresholdCount} पार्टी)
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    आर्थिक वर्ष {vatFiscalYear.labelNp} भित्र रु. १ लाख वा सोभन्दा बढीको पार्टीगत खरिद/बिक्री कारोबार विवरण
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    type="button"
                    size="sm"
                    variant={annex13ShowAll ? "default" : "outline"}
                    onClick={() => setAnnex13ShowAll(v => !v)}
                    className="h-8 text-xs"
                  >
                    {annex13ShowAll
                      ? `सबै पार्टी (${annex13Data.totalAllCount})`
                      : `≥ रु. १ लाख मात्र (${annex13Data.overThresholdCount})`}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={exportAnnex13Excel}
                    disabled={annex13Data.rows.length === 0}
                    className="h-8 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Excel Export
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto border rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-muted/70 border-b">
                    <tr className="text-left text-[11px] text-muted-foreground">
                      <th className="py-2.5 px-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">प्रकार (Type)</th>
                      <th className="py-2.5 px-3 font-semibold">पार्टीको नाम</th>
                      <th className="py-2.5 px-3 font-semibold">PAN / VAT</th>
                      <th className="py-2.5 px-3 font-semibold text-right">बिल</th>
                      <th className="py-2.5 px-3 font-semibold text-right">कर छुट</th>
                      <th className="py-2.5 px-3 font-semibold text-right">करयोग्य</th>
                      <th className="py-2.5 px-3 font-semibold text-right">१३% भ्याट</th>
                      <th className="py-2.5 px-3 font-semibold text-right">कुल कारोबार</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {annex13Data.rows.map((r, idx) => (
                      <tr key={r.key} className="hover:bg-muted/40">
                        <td className="py-2 px-3 text-muted-foreground">{idx + 1}</td>
                        <td className="py-2 px-3">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            r.type === "sales"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                              : "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                          }`}>
                            {r.type === "sales" ? "बिक्री (Sales)" : "खरिद (Purchase)"}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-medium text-foreground">{r.partyName}</td>
                        <td className="py-2 px-3 font-mono">
                          {(!r.pan || r.pan === "—") ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-400 text-[10px] font-bold">
                              Missing PAN
                            </span>
                          ) : (
                            <span className="text-muted-foreground">{r.pan}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">{r.billCount}</td>
                        <td className="py-2 px-3 text-right font-mono">{fmt(r.nonTaxable)}</td>
                        <td className="py-2 px-3 text-right font-mono">{fmt(r.taxable)}</td>
                        <td className="py-2 px-3 text-right font-mono">{fmt(r.vat)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-foreground">{fmt(r.total)}</td>
                      </tr>
                    ))}
                    {annex13Data.rows.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-muted-foreground">
                          यस आर्थिक वर्षमा रु. १,००,००० भन्दा माथिको पार्टीगत कारोबार भेटिएन।
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </TabsContent>
        )}

        <TabsContent value="taxguide" className="space-y-4">
          <NepalTaxGuideView lang={lang} onBackToRegisters={() => setActiveTab("registers")} />
        </TabsContent>

        <TabsContent value="compliance" className="space-y-4">
          <Tabs defaultValue="audit" className="space-y-4">
            <TabsList className="inline-flex flex-wrap h-auto gap-1 bg-muted/70 p-1 rounded-xl border border-border/50">
              <TabsTrigger value="audit" className="text-xs px-3 py-1.5 rounded-lg">
                {lang === "NEP" ? "वार्षिक र अडिट (Audit)" : "Year-End & Audit"}
              </TabsTrigger>
              <TabsTrigger value="tax" className="text-xs px-3 py-1.5 rounded-lg">
                {lang === "NEP" ? "बैंक र कर (Bank & Tax)" : "Bank & Tax"}
              </TabsTrigger>
              <TabsTrigger value="tools" className="text-xs px-3 py-1.5 rounded-lg">
                {lang === "NEP" ? "स्टक, बिल र ऋण (Tools)" : "Inventory, Bills & EMI"}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="audit" className="space-y-5">
              <YearEndExcelPackCard />
              <AccountingHealthCheckCard />
              <AuditTrailCard />
              <PeriodLockCard />
              <StockSnapshotCard />
            </TabsContent>

            <TabsContent value="tax" className="space-y-5">
              <BankReconciliationView />
              <TdsSummaryView />
              <AdvanceTaxCard />
              <SalaryTaxCalcCard />
              <FixedAssetsCard />
            </TabsContent>

            <TabsContent value="tools" className="space-y-5">
              <ExpiryReportCard />
              <SerialWarrantyCard />
              <LoanEmiCard />
              <InvoiceDesignerCard />
            </TabsContent>
          </Tabs>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default Reports;
