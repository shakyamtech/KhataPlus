import { useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getShopInfo } from "@/lib/shop";
import { formatNepaliDate, getFiscalYearInfo, getRecentFiscalYears, isDateInFiscalYear } from "@/lib/fiscalYear";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileSpreadsheet, Loader2, Download } from "lucide-react";
import { toast } from "sonner";

export const YearEndExcelPackCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const fyOptions = useMemo(() => getRecentFiscalYears(5), []);
  const currentFy = useMemo(() => getFiscalYearInfo(new Date()), []);
  const [selectedFyYear, setSelectedFyYear] = useState<string>(String(currentFy.bsStartYear));
  const [exporting, setExporting] = useState(false);

  const selectedFy = fyOptions.find(f => String(f.bsStartYear) === selectedFyYear) || currentFy;

  const handleExport = async () => {
    if (!user) return;
    setExporting(true);
    try {
      const [
        shop,
        salesSnap,
        purSnap,
        custSnap,
        suppSnap,
        cashSnap,
        tdsSnap,
        prodSnap,
        XLSX
      ] = await Promise.all([
        getShopInfo(),
        getDocs(query(collection(db, "sales"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "purchases"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "customers"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "suppliers"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "cash_transactions"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "tds_entries"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "products"), where("user_id", "==", user.uid))),
        import("xlsx")
      ]);

      const fyYearNum = Number(selectedFyYear);
      const custMap = new Map(custSnap.docs.map(d => [d.id, d.data() as any]));
      const suppMap = new Map(suppSnap.docs.map(d => [d.id, d.data() as any]));

      const fySales = salesSnap.docs
        .map(d => ({ id: d.id, ...d.data() as any }))
        .filter(s => isDateInFiscalYear(s.created_at, fyYearNum));

      const fyPurchases = purSnap.docs
        .map(d => ({ id: d.id, ...d.data() as any }))
        .filter(p => isDateInFiscalYear(p.created_at, fyYearNum));

      const fyCash = cashSnap.docs
        .map(d => ({ id: d.id, ...d.data() as any }))
        .filter(c => isDateInFiscalYear(c.created_at, fyYearNum));

      const fyTds = tdsSnap.docs
        .map(d => ({ id: d.id, ...d.data() as any }))
        .filter(t => isDateInFiscalYear(t.date || t.created_at, fyYearNum));

      const prods = prodSnap.docs.map(d => d.data() as any);

      // Summary metrics
      const totalSales = fySales.reduce((s, x) => s + Number(x.total || 0), 0);
      const outputVat = fySales.reduce((s, x) => s + Number(x.vat_amount || 0), 0);
      const totalCogs = fySales.reduce((s, x) => s + Number(x.cost_total || 0), 0);
      const totalPurchases = fyPurchases.reduce((s, x) => s + Number(x.total || 0), 0);
      const inputVat = fyPurchases.reduce(
        (s, x) => s + Number(x.vat_amount ?? (x.is_vat_bill ? +(Number(x.total || 0) - Number(x.total || 0) / 1.13).toFixed(2) : 0)),
        0
      );
      const totalTds = fyTds.reduce((s, x) => s + Number(x.tds_amount || 0), 0);
      const closingStockVal = prods.reduce((s, p) => s + Math.max(0, Number(p.stock_qty || 0)) * Number(p.cost_price || 0), 0);

      const summaryRows = [
        { Metric: "Shop Name", Value: shop.name || "" },
        { Metric: "PAN / VAT No.", Value: shop.pan || "" },
        { Metric: "Fiscal Year", Value: `${selectedFy.labelNp} (${selectedFy.labelEn})` },
        { Metric: "Export Date", Value: new Date().toISOString().slice(0, 10) },
        { Metric: "Total Sales Bills", Value: fySales.length },
        { Metric: "Total Sales (Rs.)", Value: +totalSales.toFixed(2) },
        { Metric: "Output VAT (Rs.)", Value: +outputVat.toFixed(2) },
        { Metric: "COGS (Rs.)", Value: +totalCogs.toFixed(2) },
        { Metric: "Gross Profit (Rs.)", Value: +(totalSales - outputVat - totalCogs).toFixed(2) },
        { Metric: "Total Purchase Bills", Value: fyPurchases.length },
        { Metric: "Total Purchases (Rs.)", Value: +totalPurchases.toFixed(2) },
        { Metric: "Input VAT (Rs.)", Value: +inputVat.toFixed(2) },
        { Metric: "Net VAT Payable / (Credit) (Rs.)", Value: +(outputVat - inputVat).toFixed(2) },
        { Metric: "Total TDS Deducted (Rs.)", Value: +totalTds.toFixed(2) },
        { Metric: "Current Stock Value at Cost (Rs.)", Value: +closingStockVal.toFixed(2) }
      ];

      // Sales Register
      const salesRows = fySales.map((s, i) => {
        const cust = s.customer_id ? custMap.get(s.customer_id) : null;
        return {
          "S.N.": i + 1,
          "Date (BS)": s.bill_date_bs || formatNepaliDate(s.created_at),
          "Date (AD)": (s.created_at || "").slice(0, 10),
          "Bill No.": s.bill_no || s.id,
          "Customer": s.customer_name || cust?.name || "Walk-in",
          "PAN": s.buyer_pan || cust?.pan || "",
          "Taxable": Number(s.taxable_amount || 0),
          "Non-Taxable": Number(s.non_taxable_amount || 0),
          "VAT (13%)": Number(s.vat_amount || 0),
          "Discount": Number(s.discount || 0),
          "Total": Number(s.total || 0)
        };
      });

      // Purchase Register
      const purchaseRows = fyPurchases.map((p, i) => {
        const supp = p.supplier_id ? suppMap.get(p.supplier_id) : null;
        const tot = Number(p.total || 0);
        const vat = Number(p.vat_amount ?? (p.is_vat_bill ? +(tot - tot / 1.13).toFixed(2) : 0));
        return {
          "S.N.": i + 1,
          "Date (BS)": formatNepaliDate(p.created_at),
          "Date (AD)": (p.created_at || "").slice(0, 10),
          "Voucher No.": p.voucher_no || p.id,
          "Supplier Bill No.": p.supplier_bill_no || "",
          "Supplier": p.supplier_name || supp?.name || "",
          "PAN": p.supplier_pan || supp?.pan || "",
          "Taxable": Number(p.taxable_amount ?? (vat > 0 ? +(tot - vat).toFixed(2) : 0)),
          "VAT (13%)": vat,
          "Discount": Number(p.discount || 0),
          "Total": tot
        };
      });

      // Annex-13 (>= Rs. 1,00,000)
      const annexMap = new Map<string, { Type: string; Party: string; PAN: string; Bills: number; Taxable: number; VAT: number; Total: number }>();
      fySales.forEach(s => {
        const cust = s.customer_id ? custMap.get(s.customer_id) : null;
        const party = (s.customer_name || cust?.name || "").trim();
        const pan = (s.buyer_pan || cust?.pan || "").trim();
        if (!party && !pan) return;
        const key = `S_${pan || party.toLowerCase()}`;
        const prev = annexMap.get(key) || { Type: "Sales", Party: party || pan, PAN: pan, Bills: 0, Taxable: 0, VAT: 0, Total: 0 };
        prev.Bills += 1;
        prev.Taxable += Number(s.taxable_amount || 0);
        prev.VAT += Number(s.vat_amount || 0);
        prev.Total += Number(s.total || 0);
        annexMap.set(key, prev);
      });
      fyPurchases.forEach(p => {
        const supp = p.supplier_id ? suppMap.get(p.supplier_id) : null;
        const party = (p.supplier_name || supp?.name || "").trim();
        const pan = (p.supplier_pan || supp?.pan || "").trim();
        if (!party && !pan) return;
        const key = `P_${pan || party.toLowerCase()}`;
        const tot = Number(p.total || 0);
        const vat = Number(p.vat_amount ?? (p.is_vat_bill ? +(tot - tot / 1.13).toFixed(2) : 0));
        const prev = annexMap.get(key) || { Type: "Purchase", Party: party || pan, PAN: pan, Bills: 0, Taxable: 0, VAT: 0, Total: 0 };
        prev.Bills += 1;
        prev.Taxable += Number(p.taxable_amount ?? (vat > 0 ? tot - vat : 0));
        prev.VAT += vat;
        prev.Total += tot;
        annexMap.set(key, prev);
      });
      const annexRows = Array.from(annexMap.values()).filter(r => r.Total >= 100000);

      // eTDS Sheet
      const tdsRows = fyTds.map((t, i) => ({
        "S.N.": i + 1,
        "Date (BS)": t.date_bs || formatNepaliDate(t.date),
        "Party": t.party_name || "",
        "PAN": t.party_pan || "",
        "Category": t.category || "",
        "Gross": Number(t.gross_amount || 0),
        "Rate (%)": Number(t.tds_rate || 0),
        "TDS Amount": Number(t.tds_amount || 0)
      }));

      // Cashbook
      const cashRows = fyCash.map((c, i) => ({
        "S.N.": i + 1,
        "Date (BS)": formatNepaliDate(c.created_at),
        "Date (AD)": (c.created_at || "").slice(0, 10),
        "Direction": c.direction,
        "Category": c.category || "",
        "Mode": c.payment_mode || "cash",
        "Party": c.party_name || "",
        "Amount": Number(c.amount || 0),
        "Note": c.note || ""
      }));

      // Closing Stock
      const stockRows = prods.map((p, i) => ({
        "S.N.": i + 1,
        "Product": p.name || "",
        "Unit": p.unit || "pcs",
        "Qty": Number(p.stock_qty || 0),
        "Cost Price": Number(p.cost_price || 0),
        "Stock Value": +(Math.max(0, Number(p.stock_qty || 0)) * Number(p.cost_price || 0)).toFixed(2)
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), "Summary");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(salesRows.length ? salesRows : [{ Note: "No sales" }]), "Sales Register");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(purchaseRows.length ? purchaseRows : [{ Note: "No purchases" }]), "Purchase Register");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(annexRows.length ? annexRows : [{ Note: "No parties >= 1,00,000" }]), "Annex-13");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tdsRows.length ? tdsRows : [{ Note: "No TDS entries" }]), "eTDS");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cashRows.length ? cashRows : [{ Note: "No cashbook entries" }]), "Cashbook");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stockRows.length ? stockRows : [{ Note: "No products" }]), "Closing Stock");

      const safeFy = selectedFy.shortCode.replace("/", "-");
      XLSX.writeFile(wb, `KhataPlus_YearEnd_Pack_FY_${safeFy}.xlsx`);
      toast.success(
        lang === "NEP"
          ? `Year-End Excel Pack (${selectedFy.labelNp}) डाउनलोड भयो!`
          : `Year-End Excel Pack (${selectedFy.labelEn}) downloaded!`
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate Year-End Excel Pack");
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            {lang === "NEP" ? "वार्षिक Excel प्याक (One-Click Year-End Pack)" : "One-Click Year-End Excel Pack"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5 max-w-xl">
            {lang === "NEP"
              ? "अडिटर / Accountant लाई पठाउन एउटै Excel फाइलमा Summary, बिक्री/खरिद खाता, Annex-13, eTDS, Cashbook र Closing Stock एकैचोटि डाउनलोड गर्नुहोस्।"
              : "Download one workbook containing Summary, Sales & Purchase Registers, Annex-13, eTDS, Cashbook, and Closing Stock for your auditor."}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 shrink-0">
          <div className="space-y-1">
            <Select value={selectedFyYear} onValueChange={setSelectedFyYear}>
              <SelectTrigger className="h-9 w-40 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {fyOptions.map(fy => (
                  <SelectItem key={fy.bsStartYear} value={String(fy.bsStartYear)}>
                    {lang === "NEP" ? fy.labelNp : fy.labelEn}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            size="sm"
            onClick={handleExport}
            disabled={exporting}
            className="h-9 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {lang === "NEP" ? "Excel Pack डाउनलोड" : "Download Pack (.xlsx)"}
          </Button>
        </div>
      </div>
    </Card>
  );
};
