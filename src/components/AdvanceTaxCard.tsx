import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getFiscalYearInfo } from "@/lib/fiscalYear";
import { fmt } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Landmark, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";

export const AdvanceTaxCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const currentFy = useMemo(() => getFiscalYearInfo(new Date()), []);
  const docId = user ? `${user.uid}_${currentFy.shortCode.replace("/", "-")}` : "";

  const [estimatedProfit, setEstimatedProfit] = useState<string>("");
  const [taxRate, setTaxRate] = useState<string>("25");
  const [poushPaid, setPoushPaid] = useState<string>("");
  const [chaitraPaid, setChaitraPaid] = useState<string>("");
  const [ashadhPaid, setAshadhPaid] = useState<string>("");
  const [tdsWithheld, setTdsWithheld] = useState<string>("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user || !docId) return;
    const load = async () => {
      try {
        const snap = await getDoc(doc(db, "advance_tax_records", docId));
        if (snap.exists()) {
          const d = snap.data();
          if (d.estimated_profit !== undefined) setEstimatedProfit(String(d.estimated_profit));
          if (d.tax_rate !== undefined) setTaxRate(String(d.tax_rate));
          if (d.poush_paid !== undefined) setPoushPaid(String(d.poush_paid));
          if (d.chaitra_paid !== undefined) setChaitraPaid(String(d.chaitra_paid));
          if (d.ashadh_paid !== undefined) setAshadhPaid(String(d.ashadh_paid));
          if (d.tds_withheld !== undefined) setTdsWithheld(String(d.tds_withheld));
        }
      } catch {
        // non-fatal
      }
    };
    load();
  }, [user, docId]);

  const calc = useMemo(() => {
    const profit = Math.max(0, Number(estimatedProfit || 0));
    const rate = Math.max(0, Number(taxRate || 0));
    const annualTax = +((profit * rate) / 100).toFixed(2);
    const tds = Math.max(0, Number(tdsWithheld || 0));
    const pPaid = Math.max(0, Number(poushPaid || 0));
    const cPaid = Math.max(0, Number(chaitraPaid || 0));
    const aPaid = Math.max(0, Number(ashadhPaid || 0));

    const poushTarget = +(annualTax * 0.4).toFixed(2);
    const chaitraTarget = +(annualTax * 0.7).toFixed(2);
    const ashadhTarget = annualTax;
    const totalPaid = tds + pPaid + cPaid + aPaid;

    return {
      annualTax,
      poushTarget,
      chaitraTarget,
      ashadhTarget,
      poushDue: Math.max(0, +(poushTarget - tds - pPaid).toFixed(2)),
      chaitraDue: Math.max(0, +(chaitraTarget - tds - pPaid - cPaid).toFixed(2)),
      ashadhDue: Math.max(0, +(ashadhTarget - totalPaid).toFixed(2)),
      totalPaid
    };
  }, [estimatedProfit, taxRate, poushPaid, chaitraPaid, ashadhPaid, tdsWithheld]);

  const handleSave = async () => {
    if (!user || !docId) return;
    setSaving(true);
    try {
      await setDoc(doc(db, "advance_tax_records", docId), {
        user_id: user.uid,
        fiscal_year: currentFy.shortCode,
        estimated_profit: Number(estimatedProfit || 0),
        tax_rate: Number(taxRate || 0),
        poush_paid: Number(poushPaid || 0),
        chaitra_paid: Number(chaitraPaid || 0),
        ashadh_paid: Number(ashadhPaid || 0),
        tds_withheld: Number(tdsWithheld || 0),
        updated_at: new Date().toISOString()
      });
      toast.success(lang === "NEP" ? "अग्रिम आयकर विवरण सेभ भयो!" : "Advance income tax record saved!");
    } catch (e: any) {
      toast.error(e?.message || "Failed to save advance tax record");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <Landmark className="h-4 w-4 text-primary" />
            {lang === "NEP" ? `अग्रिम आयकर किस्ता (${currentFy.labelNp})` : `Advance Income Tax (${currentFy.labelEn})`}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "अनुमानित नाफाबाट पुस (४०%), चैत (७०%), र असार (१००%) किस्ता गणना गर्नुहोस्।"
              : "Estimate Nepal's 3 statutory advance tax instalments (Poush 40%, Chaitra 70%, Ashadh 100%)."}
          </p>
        </div>
        <Button size="sm" onClick={handleSave} disabled={saving} className="h-9 gap-1.5 shrink-0">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {lang === "NEP" ? "सेभ गर्नुहोस्" : "Save"}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "अनुमानित वार्षिक नाफा (Rs.)" : "Estimated Annual Profit (Rs.)"}</Label>
          <Input type="number" value={estimatedProfit} onChange={e => setEstimatedProfit(e.target.value)} placeholder="0.00" className="h-9 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "कर दर (%)" : "Tax Rate (%)"}</Label>
          <Input type="number" step="0.5" value={taxRate} onChange={e => setTaxRate(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "ग्राहकले काटेको TDS (Advance)" : "TDS Withheld by Customers"}</Label>
          <Input type="number" value={tdsWithheld} onChange={e => setTdsWithheld(e.target.value)} placeholder="0.00" className="h-9 text-xs font-mono" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-xl border bg-muted/40 space-y-2">
          <div className="flex justify-between font-semibold">
            <span>{lang === "NEP" ? "१. पुस मसान्त (40%)" : "1. Poush End (40%)"}</span>
            <span className="font-mono text-primary">{fmt(calc.poushTarget)}</span>
          </div>
          <Input type="number" placeholder="Paid Rs." value={poushPaid} onChange={e => setPoushPaid(e.target.value)} className="h-8 text-xs font-mono" />
          <div className="text-[11px] text-muted-foreground">Remaining: <strong className="text-foreground">{fmt(calc.poushDue)}</strong></div>
        </div>
        <div className="p-3 rounded-xl border bg-muted/40 space-y-2">
          <div className="flex justify-between font-semibold">
            <span>{lang === "NEP" ? "२. चैत मसान्त (70%)" : "2. Chaitra End (70%)"}</span>
            <span className="font-mono text-primary">{fmt(calc.chaitraTarget)}</span>
          </div>
          <Input type="number" placeholder="Paid Rs." value={chaitraPaid} onChange={e => setChaitraPaid(e.target.value)} className="h-8 text-xs font-mono" />
          <div className="text-[11px] text-muted-foreground">Remaining: <strong className="text-foreground">{fmt(calc.chaitraDue)}</strong></div>
        </div>
        <div className="p-3 rounded-xl border bg-muted/40 space-y-2">
          <div className="flex justify-between font-semibold">
            <span>{lang === "NEP" ? "३. असार मसान्त (100%)" : "3. Ashadh End (100%)"}</span>
            <span className="font-mono text-primary">{fmt(calc.ashadhTarget)}</span>
          </div>
          <Input type="number" placeholder="Paid Rs." value={ashadhPaid} onChange={e => setAshadhPaid(e.target.value)} className="h-8 text-xs font-mono" />
          <div className="text-[11px] text-muted-foreground">Remaining: <strong className="text-foreground">{fmt(calc.ashadhDue)}</strong></div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-primary/10 border border-primary/20 text-xs">
        <span>Estimated Annual Tax: <strong className="font-mono">{fmt(calc.annualTax)}</strong></span>
        <span>Total Paid + TDS: <strong className="font-mono text-emerald-700 dark:text-emerald-400">{fmt(calc.totalPaid)}</strong></span>
        <span>Balance Due: <strong className="font-mono text-rose-600 dark:text-rose-400">{fmt(calc.ashadhDue)}</strong></span>
      </div>
    </Card>
  );
};
