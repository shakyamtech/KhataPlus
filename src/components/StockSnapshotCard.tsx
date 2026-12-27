import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, doc, getDocs, query, setDoc, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getFiscalYearInfo } from "@/lib/fiscalYear";
import { fmt } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PackageCheck, Loader2, Save } from "lucide-react";
import { toast } from "sonner";

type StockSnapshot = {
  id: string;
  fiscal_year: string;
  label: string;
  total_value: number;
  total_qty: number;
  item_count: number;
  saved_at: string;
};

export const StockSnapshotCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [snapshots, setSnapshots] = useState<StockSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const currentFy = getFiscalYearInfo(new Date());

  const loadSnapshots = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, "stock_snapshots"), where("user_id", "==", user.uid)));
      const list = snap.docs
        .map(d => ({ id: d.id, ...d.data() as any } as StockSnapshot))
        .sort((a, b) => (b.saved_at || "").localeCompare(a.saved_at || ""));
      setSnapshots(list);
    } catch (e: any) {
      toast.error(e?.message || "Failed to load stock snapshots");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSnapshots();
  }, [user]);

  const saveCurrentSnapshot = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const prodSnap = await getDocs(query(collection(db, "products"), where("user_id", "==", user.uid)));
      const prods = prodSnap.docs.map(d => d.data());
      const totalValue = prods.reduce((s, p: any) => s + Math.max(0, Number(p.stock_qty || 0)) * Number(p.cost_price || 0), 0);
      const totalQty = prods.reduce((s, p: any) => s + Math.max(0, Number(p.stock_qty || 0)), 0);

      const safeKey = currentFy.shortCode.replace("/", "-");
      const docRef = doc(db, "stock_snapshots", `${user.uid}_${safeKey}`);
      const payload = {
        id: docRef.id,
        user_id: user.uid,
        fiscal_year: currentFy.shortCode,
        label: lang === "NEP" ? currentFy.labelNp : currentFy.labelEn,
        total_value: +totalValue.toFixed(2),
        total_qty: +totalQty.toFixed(2),
        item_count: prods.length,
        saved_at: new Date().toISOString()
      };
      await setDoc(docRef, payload);
      toast.success(
        lang === "NEP"
          ? `${currentFy.labelNp} को Closing Stock Snapshot सेभ भयो (${fmt(totalValue)})!`
          : `Saved Closing Stock Snapshot for ${currentFy.labelEn} (${fmt(totalValue)})!`
      );
      loadSnapshots();
    } catch (e: any) {
      toast.error(e?.message || "Failed to save stock snapshot");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5 space-y-3 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "वार्षिक मौज्दात स्न्यापसट (FY Closing Stock Snapshot)" : "FY Closing Stock Snapshot"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "असार मसान्त / आर्थिक वर्षको अन्त्यमा हालको स्टक मूल्य सुरक्षित रेकर्डको रूपमा सेभ गर्नुहोस्।"
              : "Capture and archive your current closing stock valuation for the fiscal year."}
          </p>
        </div>
        <Button size="sm" onClick={saveCurrentSnapshot} disabled={saving} className="h-9 gap-1.5 shrink-0">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {lang === "NEP" ? `${currentFy.labelNp} सेभ` : `Save ${currentFy.labelEn}`}
        </Button>
      </div>

      {loading ? (
        <div className="text-xs text-muted-foreground py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin inline mr-1.5" /> Loading...
        </div>
      ) : snapshots.length === 0 ? (
        <div className="text-xs text-muted-foreground py-2">
          {lang === "NEP" ? "अहिलेसम्म कुनै Closing Stock Snapshot सेभ गरिएको छैन।" : "No closing stock snapshots saved yet."}
        </div>
      ) : (
        <div className="overflow-x-auto border rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-muted/70 border-b">
              <tr className="text-left text-[11px] text-muted-foreground">
                <th className="py-2 px-3">Fiscal Year</th>
                <th className="py-2 px-3 text-right">Products</th>
                <th className="py-2 px-3 text-right">Total Qty</th>
                <th className="py-2 px-3 text-right">Stock Value</th>
                <th className="py-2 px-3 text-right">Saved Date</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {snapshots.map(s => (
                <tr key={s.id} className="hover:bg-muted/40">
                  <td className="py-2 px-3 font-semibold">{s.label || s.fiscal_year}</td>
                  <td className="py-2 px-3 text-right font-mono">{s.item_count}</td>
                  <td className="py-2 px-3 text-right font-mono">{s.total_qty}</td>
                  <td className="py-2 px-3 text-right font-mono font-bold text-foreground">{fmt(s.total_value)}</td>
                  <td className="py-2 px-3 text-right font-mono text-muted-foreground">{(s.saved_at || "").slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
