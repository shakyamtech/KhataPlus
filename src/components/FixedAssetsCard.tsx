import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { adToBsDateParts, formatNepaliDate } from "@/lib/fiscalYear";
import { fmt } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building, Plus, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";

type AssetPool = "A" | "B" | "C" | "D";

const SCHEDULE_2_POOLS: Record<AssetPool, { label: string; rate: number }> = {
  A: { label: "Pool A: Building / Structure (5%)", rate: 5 },
  B: { label: "Pool B: Computer / Furniture / Office (25%)", rate: 25 },
  C: { label: "Pool C: Vehicles / Automobiles (20%)", rate: 20 },
  D: { label: "Pool D: Machinery / Equipment (15%)", rate: 15 }
};

type FixedAsset = {
  id: string;
  user_id: string;
  name: string;
  pool: AssetPool;
  purchase_date: string;
  cost: number;
  created_at: string;
};

/**
 * Nepal Income Tax Act Schedule 2 rule:
 * Shrawan–Poush (BS month 3–8): 100% (3/3)
 * Magh–Chaitra (BS month 9–11): 66.67% (2/3)
 * Baisakh–Ashad (BS month 0–2): 33.33% (1/3)
 */
function getAdditionFraction(dateStr: string): { label: string; factor: number } {
  const bs = adToBsDateParts(dateStr);
  if (!bs) return { label: "3/3", factor: 1 };
  if (bs.monthIndex >= 3 && bs.monthIndex <= 8) return { label: "3/3 (100%)", factor: 1 };
  if (bs.monthIndex >= 9 && bs.monthIndex <= 11) return { label: "2/3 (66.7%)", factor: 2 / 3 };
  return { label: "1/3 (33.3%)", factor: 1 / 3 };
}

export const FixedAssetsCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [assets, setAssets] = useState<FixedAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [pool, setPool] = useState<AssetPool>("B");
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cost, setCost] = useState("");

  const loadAssets = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, "fixed_assets"), where("user_id", "==", user.uid)));
      setAssets(snap.docs.map(d => ({ id: d.id, ...d.data() as any } as FixedAsset)));
    } catch (e: any) {
      toast.error(e?.message || "Failed to load fixed assets");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssets();
  }, [user]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!name.trim() || Number(cost) <= 0) {
      return toast.error(lang === "NEP" ? "सम्पत्तिको नाम र मूल्य भर्नुहोस्" : "Enter asset name and cost");
    }
    setSaving(true);
    try {
      const ref = doc(collection(db, "fixed_assets"));
      await setDoc(ref, {
        id: ref.id,
        user_id: user.uid,
        name: name.trim(),
        pool,
        purchase_date: purchaseDate,
        cost: Number(cost),
        created_at: new Date().toISOString()
      });
      setName("");
      setCost("");
      toast.success(lang === "NEP" ? "स्थिर सम्पत्ति थपियो!" : "Fixed asset added!");
      loadAssets();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save fixed asset");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, "fixed_assets", id));
      setAssets(prev => prev.filter(a => a.id !== id));
      toast.success(lang === "NEP" ? "हटाइयो" : "Deleted");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete asset");
    }
  };

  const enriched = useMemo(() => {
    return assets.map(a => {
      const rate = SCHEDULE_2_POOLS[a.pool]?.rate ?? 25;
      const frac = getAdditionFraction(a.purchase_date);
      const dep = +((Number(a.cost || 0) * frac.factor * rate) / 100).toFixed(2);
      const wdv = +(Number(a.cost || 0) - dep).toFixed(2);
      return { ...a, rate, fracLabel: frac.label, dep, wdv };
    });
  }, [assets]);

  const totalCost = enriched.reduce((s, a) => s + Number(a.cost || 0), 0);
  const totalDep = enriched.reduce((s, a) => s + a.dep, 0);

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div>
        <h3 className="font-bold text-base text-foreground flex items-center gap-2">
          <Building className="h-4 w-4 text-primary" />
          {lang === "NEP" ? "स्थिर सम्पत्ति रजिस्टर र ह्रासकट्टी (Schedule 2 Pools)" : "Fixed Assets & Schedule 2 Depreciation"}
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {lang === "NEP"
            ? "नेपाल आयकर ऐन अनुसूची–२ (Pool A–D) र 3/3, 2/3, 1/3 नियम अनुसार वार्षिक ह्रासकट्टी गणना।"
            : "Tracks fixed assets under Nepal Income Tax Act Schedule 2 pools (A–D) with 3/3, 2/3, 1/3 rule."}
        </p>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 p-3 rounded-xl bg-muted/30 border">
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "सम्पत्तिको नाम *" : "Asset Name *"}</Label>
          <Input value={name} onChange={e => setName(e.target.value)} placeholder="Laptop / Counter / Van" className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">Pool (Rate)</Label>
          <Select value={pool} onValueChange={v => setPool(v as AssetPool)}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(SCHEDULE_2_POOLS) as AssetPool[]).map(k => (
                <SelectItem key={k} value={k}>{SCHEDULE_2_POOLS[k].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "खरिद मिति" : "Purchase Date"}</Label>
          <Input type="date" value={purchaseDate} onChange={e => setPurchaseDate(e.target.value)} className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "लागत मूल्य (Rs.) *" : "Cost (Rs.) *"}</Label>
          <Input type="number" value={cost} onChange={e => setCost(e.target.value)} placeholder="0.00" className="h-8 text-xs font-mono" />
        </div>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={saving} className="w-full h-8 text-xs gap-1">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            {lang === "NEP" ? "थप्नुहोस्" : "Add Asset"}
          </Button>
        </div>
      </form>

      <div className="overflow-x-auto border rounded-xl">
        <table className="w-full text-xs">
          <thead className="bg-muted/70 border-b">
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-2 px-3">Asset</th>
              <th className="py-2 px-3">Pool</th>
              <th className="py-2 px-3">Date (BS)</th>
              <th className="py-2 px-3">Rule</th>
              <th className="py-2 px-3 text-right">Cost</th>
              <th className="py-2 px-3 text-right">Depreciation</th>
              <th className="py-2 px-3 text-right">Closing WDV</th>
              <th className="py-2 px-3 w-8"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr><td colSpan={8} className="py-5 text-center text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin inline mr-1.5" /> Loading...</td></tr>
            ) : enriched.length === 0 ? (
              <tr><td colSpan={8} className="py-5 text-center text-muted-foreground">{lang === "NEP" ? "कुनै स्थिर सम्पत्ति दर्ता छैन।" : "No fixed assets added yet."}</td></tr>
            ) : enriched.map(a => (
              <tr key={a.id} className="hover:bg-muted/40">
                <td className="py-2 px-3 font-medium">{a.name}</td>
                <td className="py-2 px-3 font-mono">{a.pool} ({a.rate}%)</td>
                <td className="py-2 px-3 font-mono whitespace-nowrap">{formatNepaliDate(a.purchase_date) || a.purchase_date}</td>
                <td className="py-2 px-3 text-muted-foreground">{a.fracLabel}</td>
                <td className="py-2 px-3 text-right font-mono">{fmt(a.cost)}</td>
                <td className="py-2 px-3 text-right font-mono text-amber-700 dark:text-amber-400 font-semibold">{fmt(a.dep)}</td>
                <td className="py-2 px-3 text-right font-mono font-bold">{fmt(a.wdv)}</td>
                <td className="py-2 px-3 text-center">
                  <button type="button" onClick={() => handleDelete(a.id)} className="text-rose-500 hover:text-rose-700 p-1">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          {enriched.length > 0 && (
            <tfoot className="bg-muted/50 border-t font-bold">
              <tr>
                <td colSpan={4} className="py-2 px-3 text-right">Total:</td>
                <td className="py-2 px-3 text-right font-mono">{fmt(totalCost)}</td>
                <td className="py-2 px-3 text-right font-mono text-amber-700 dark:text-amber-400">{fmt(totalDep)}</td>
                <td className="py-2 px-3 text-right font-mono">{fmt(totalCost - totalDep)}</td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
};
