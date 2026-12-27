import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmt } from "@/lib/format";
import { formatNepaliDate, getFiscalYearInfo } from "@/lib/fiscalYear";
import { FileSpreadsheet, Plus, Trash2, Loader2, Receipt } from "lucide-react";
import { toast } from "sonner";

type TdsEntry = {
  id: string;
  user_id: string;
  date: string;
  date_bs: string;
  fiscal_year: string;
  party_name: string;
  party_pan: string;
  category: string;
  gross_amount: number;
  tds_rate: number;
  tds_amount: number;
  note?: string;
  created_at: string;
};

const TDS_CATEGORIES = [
  { key: "rent", label: "House Rent (घरभाडा - 10%)", defaultRate: 10 },
  { key: "salary", label: "Salary / Payroll (तलब SST/TDS)", defaultRate: 1 },
  { key: "service_vat", label: "Service / Consultancy - VAT Bill (1.5%)", defaultRate: 1.5 },
  { key: "service_non_vat", label: "Service / Consultancy - PAN Bill (15%)", defaultRate: 15 },
  { key: "freight", label: "Freight / Transport (ढुवानी - 2.5%)", defaultRate: 2.5 },
  { key: "dividend", label: "Dividend / Bonus (लाभांश - 5%)", defaultRate: 5 },
  { key: "other", label: "Other TDS (अन्य)", defaultRate: 1.5 }
];

export const TdsSummaryView = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [entries, setEntries] = useState<TdsEntry[]>([]);

  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [partyName, setPartyName] = useState("");
  const [partyPan, setPartyPan] = useState("");
  const [category, setCategory] = useState("rent");
  const [grossAmount, setGrossAmount] = useState("");
  const [tdsRate, setTdsRate] = useState("10");
  const [note, setNote] = useState("");

  const loadEntries = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, "tds_entries"), where("user_id", "==", user.uid)));
      const list = snap.docs
        .map(d => ({ id: d.id, ...d.data() as any } as TdsEntry))
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setEntries(list);
    } catch (e: any) {
      toast.error(e?.message || "Failed to load TDS entries");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEntries();
  }, [user]);

  const handleCategoryChange = (val: string) => {
    setCategory(val);
    const found = TDS_CATEGORIES.find(c => c.key === val);
    if (found) setTdsRate(String(found.defaultRate));
  };

  const computedTds = useMemo(() => {
    const g = Number(grossAmount || 0);
    const r = Number(tdsRate || 0);
    if (isNaN(g) || isNaN(r) || g <= 0 || r < 0) return 0;
    return +((g * r) / 100).toFixed(2);
  }, [grossAmount, tdsRate]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!partyName.trim() || Number(grossAmount) <= 0) {
      return toast.error(lang === "NEP" ? "पार्टीको नाम र रकम भर्नुहोस्" : "Enter party name and gross amount");
    }
    setSaving(true);
    try {
      const ref = doc(collection(db, "tds_entries"));
      const dObj = new Date(`${date}T12:00:00`);
      const fy = getFiscalYearInfo(dObj);
      await setDoc(ref, {
        id: ref.id,
        user_id: user.uid,
        date,
        date_bs: formatNepaliDate(dObj),
        fiscal_year: fy.shortCode,
        party_name: partyName.trim(),
        party_pan: partyPan.trim(),
        category,
        gross_amount: Number(grossAmount),
        tds_rate: Number(tdsRate || 0),
        tds_amount: computedTds,
        note: note.trim(),
        created_at: new Date().toISOString()
      });
      toast.success(lang === "NEP" ? "TDS रेकर्ड थपियो!" : "TDS entry added!");
      setPartyName("");
      setPartyPan("");
      setGrossAmount("");
      setNote("");
      loadEntries();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save TDS entry");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, "tds_entries", id));
      setEntries(prev => prev.filter(x => x.id !== id));
      toast.success(lang === "NEP" ? "TDS रेकर्ड हटाइयो" : "TDS entry deleted");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete TDS entry");
    }
  };

  const totals = useMemo(() => ({
    gross: entries.reduce((s, e) => s + Number(e.gross_amount || 0), 0),
    tds: entries.reduce((s, e) => s + Number(e.tds_amount || 0), 0),
    net: entries.reduce((s, e) => s + (Number(e.gross_amount || 0) - Number(e.tds_amount || 0)), 0)
  }), [entries]);

  const exportExcel = async () => {
    try {
      const XLSX = await import("xlsx");
      const rows = entries.map((e, i) => ({
        "S.N.": i + 1,
        "Date (BS)": e.date_bs,
        "Date (AD)": e.date,
        "Fiscal Year": e.fiscal_year,
        "Party Name": e.party_name,
        "PAN No.": e.party_pan || "",
        "TDS Heading": TDS_CATEGORIES.find(c => c.key === e.category)?.label || e.category,
        "Gross Amount (Rs.)": e.gross_amount,
        "TDS Rate (%)": e.tds_rate,
        "TDS Amount (Rs.)": e.tds_amount,
        "Net Paid (Rs.)": +(e.gross_amount - e.tds_amount).toFixed(2),
        "Note": e.note || ""
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "eTDS");
      XLSX.writeFile(wb, `IRD_eTDS_Summary_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success("eTDS Excel exported!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to export eTDS Excel");
    }
  };

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <Receipt className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "स्रोतमा कर कट्टी विवरण (eTDS Summary)" : "eTDS Summary (TDS Deducted)"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "घरभाडा, तलब, सेवा, वा ढुवानीमा काटिएको TDS रेकर्ड राखी IRD eTDS Excel निकाल्नुहोस्।"
              : "Track TDS deducted on rent, salary, services, and freight and export to Excel."}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={exportExcel}
          disabled={entries.length === 0}
          className="h-8 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Export eTDS Excel
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-muted/50 border">
          <div className="text-[10px] text-muted-foreground uppercase">{lang === "NEP" ? "कुल भुक्तानी रकम (Gross)" : "Total Gross"}</div>
          <div className="font-mono font-bold text-sm mt-1">{fmt(totals.gross)}</div>
        </div>
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
          <div className="text-[10px] text-amber-700 dark:text-amber-400 uppercase">{lang === "NEP" ? "जम्मा TDS कट्टी" : "Total TDS Deducted"}</div>
          <div className="font-mono font-bold text-sm mt-1 text-amber-700 dark:text-amber-400">{fmt(totals.tds)}</div>
        </div>
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
          <div className="text-[10px] text-emerald-700 dark:text-emerald-400 uppercase">{lang === "NEP" ? "खुद भुक्तानी (Net Paid)" : "Net Paid"}</div>
          <div className="font-mono font-bold text-sm mt-1 text-emerald-700 dark:text-emerald-400">{fmt(totals.net)}</div>
        </div>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3 rounded-xl bg-muted/30 border">
        <div className="space-y-1">
          <Label className="text-[11px]">Date</Label>
          <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "पार्टीको नाम *" : "Party Name *"}</Label>
          <Input value={partyName} onChange={e => setPartyName(e.target.value)} placeholder="House Owner / Vendor" className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">PAN No.</Label>
          <Input value={partyPan} onChange={e => setPartyPan(e.target.value)} placeholder="9-digit PAN" className="h-8 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "TDS प्रकार" : "TDS Category"}</Label>
          <Select value={category} onValueChange={handleCategoryChange}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {TDS_CATEGORIES.map(c => (
                <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "कुल रकम (Gross Rs.) *" : "Gross Amount (Rs.) *"}</Label>
          <Input type="number" step="0.01" value={grossAmount} onChange={e => setGrossAmount(e.target.value)} placeholder="0.00" className="h-8 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "TDS दर (%)" : "TDS Rate (%)"}</Label>
          <Input type="number" step="0.1" value={tdsRate} onChange={e => setTdsRate(e.target.value)} className="h-8 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "काटिएको TDS रकम" : "Calculated TDS"}</Label>
          <div className="h-8 px-2.5 flex items-center rounded-md border bg-muted/60 font-mono text-xs font-bold">
            {fmt(computedTds)}
          </div>
        </div>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={saving} className="w-full h-8 text-xs gap-1">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            {lang === "NEP" ? "TDS थप्नुहोस्" : "Add TDS"}
          </Button>
        </div>
      </form>

      <div className="overflow-x-auto border rounded-xl">
        <table className="w-full text-xs">
          <thead className="bg-muted/70 border-b">
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-2 px-3">Date (BS)</th>
              <th className="py-2 px-3">Party</th>
              <th className="py-2 px-3">PAN</th>
              <th className="py-2 px-3">Category</th>
              <th className="py-2 px-3 text-right">Gross</th>
              <th className="py-2 px-3 text-right">Rate</th>
              <th className="py-2 px-3 text-right">TDS</th>
              <th className="py-2 px-3 w-10"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-6 text-center text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin inline mr-1.5" /> Loading...
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-center text-muted-foreground">
                  {lang === "NEP" ? "कुनै TDS रेकर्ड छैन।" : "No TDS entries recorded yet."}
                </td>
              </tr>
            ) : entries.map(e => (
              <tr key={e.id} className="hover:bg-muted/40">
                <td className="py-2 px-3 font-mono whitespace-nowrap">{e.date_bs || e.date}</td>
                <td className="py-2 px-3 font-medium">{e.party_name}</td>
                <td className="py-2 px-3 font-mono text-muted-foreground">{e.party_pan || "—"}</td>
                <td className="py-2 px-3 text-muted-foreground">{TDS_CATEGORIES.find(c => c.key === e.category)?.label || e.category}</td>
                <td className="py-2 px-3 text-right font-mono">{fmt(e.gross_amount)}</td>
                <td className="py-2 px-3 text-right font-mono">{e.tds_rate}%</td>
                <td className="py-2 px-3 text-right font-mono font-bold text-amber-700 dark:text-amber-400">{fmt(e.tds_amount)}</td>
                <td className="py-2 px-3 text-center">
                  <button
                    type="button"
                    onClick={() => handleDelete(e.id)}
                    className="text-rose-500 hover:text-rose-700 p-1"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
