import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { fmt } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CalendarClock, Loader2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

type ExpiryRow = {
  id: string;
  productName: string;
  batchName: string;
  expiryDate: string;
  daysLeft: number;
  remainingQty: number;
  costValue: number;
};

export const ExpiryReportCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [daysWindow, setDaysWindow] = useState<30 | 60 | 90>(60);
  const [rows, setRows] = useState<ExpiryRow[]>([]);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      setLoading(true);
      try {
        const [bSnap, pSnap] = await Promise.all([
          getDocs(query(collection(db, "product_batches"), where("user_id", "==", user.uid))),
          getDocs(query(collection(db, "products"), where("user_id", "==", user.uid)))
        ]);
        const prodMap = new Map(pSnap.docs.map(d => [d.id, d.data() as any]));
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const list: ExpiryRow[] = [];
        bSnap.docs.forEach(d => {
          const b = d.data() as any;
          const rem = Number(b.remaining_qty || 0);
          if (rem <= 0 || !b.expiry_date) return;
          const exp = new Date(`${String(b.expiry_date).slice(0, 10)}T00:00:00`);
          if (isNaN(exp.getTime())) return;
          const daysLeft = Math.floor((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          const prod = prodMap.get(b.product_id);
          const cost = Number(b.cost_price ?? prod?.cost_price ?? 0);
          list.push({
            id: d.id,
            productName: prod?.name || b.product_name || "Unknown Item",
            batchName: b.batch_name || "N/A",
            expiryDate: String(b.expiry_date).slice(0, 10),
            daysLeft,
            remainingQty: rem,
            costValue: +(rem * cost).toFixed(2)
          });
        });
        list.sort((a, b) => a.daysLeft - b.daysLeft);
        setRows(list);
      } catch (e: any) {
        toast.error(e?.message || "Failed to load expiry report");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user]);

  const filtered = useMemo(
    () => rows.filter(r => r.daysLeft <= daysWindow),
    [rows, daysWindow]
  );

  const expiredCount = filtered.filter(r => r.daysLeft < 0).length;
  const expiredValue = filtered.filter(r => r.daysLeft < 0).reduce((s, r) => s + r.costValue, 0);
  const soonValue = filtered.filter(r => r.daysLeft >= 0).reduce((s, r) => s + r.costValue, 0);

  return (
    <Card className="p-4 sm:p-5 space-y-3 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            {lang === "NEP" ? "म्याद सकिने / सकिएको स्टक रिपोर्ट (Expiry Report)" : "Expiry & Near-Expiry Report"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "म्याद सकिएका वा आउने दिनहरूमा सकिने ब्याचहरूको मूल्य सहितको सूची।"
              : "Track expired and soon-to-expire product batches with cost value at risk."}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {([30, 60, 90] as const).map(w => (
            <Button
              key={w}
              size="sm"
              variant={daysWindow === w ? "default" : "outline"}
              onClick={() => setDaysWindow(w)}
              className="h-8 text-xs px-2.5"
            >
              {w}d
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20">
          <div className="text-[10px] text-rose-700 dark:text-rose-400 uppercase">{lang === "NEP" ? "म्याद सकिएका (Expired)" : "Expired Batches"}</div>
          <div className="font-mono font-bold text-sm mt-1 text-rose-700 dark:text-rose-400">{expiredCount} ({fmt(expiredValue)})</div>
        </div>
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
          <div className="text-[10px] text-amber-700 dark:text-amber-400 uppercase">{lang === "NEP" ? `${daysWindow} दिनभित्र सकिने` : `Expiring in ${daysWindow}d`}</div>
          <div className="font-mono font-bold text-sm mt-1 text-amber-700 dark:text-amber-400">{filtered.length - expiredCount} ({fmt(soonValue)})</div>
        </div>
        <div className="p-3 rounded-lg bg-muted/50 border col-span-2 sm:col-span-1">
          <div className="text-[10px] text-muted-foreground uppercase">{lang === "NEP" ? "कुल जोखिम रकम" : "Total Value at Risk"}</div>
          <div className="font-mono font-bold text-sm mt-1">{fmt(expiredValue + soonValue)}</div>
        </div>
      </div>

      {loading ? (
        <div className="text-xs text-muted-foreground py-3">
          <Loader2 className="h-3.5 w-3.5 animate-spin inline mr-1.5" /> Loading...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            {lang === "NEP"
              ? `आउने ${daysWindow} दिनभित्र म्याद सकिने कुनै ब्याच भेटिएन।`
              : `No expired or expiring batches within the next ${daysWindow} days.`}
          </span>
        </div>
      ) : (
        <div className="overflow-x-auto border rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-muted/70 border-b">
              <tr className="text-left text-[11px] text-muted-foreground">
                <th className="py-2 px-3">Product</th>
                <th className="py-2 px-3">Batch</th>
                <th className="py-2 px-3">Expiry</th>
                <th className="py-2 px-3 text-right">Status</th>
                <th className="py-2 px-3 text-right">Qty</th>
                <th className="py-2 px-3 text-right">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map(r => (
                <tr key={r.id} className="hover:bg-muted/40">
                  <td className="py-2 px-3 font-medium">{r.productName}</td>
                  <td className="py-2 px-3 font-mono text-muted-foreground">{r.batchName}</td>
                  <td className="py-2 px-3 font-mono whitespace-nowrap">{r.expiryDate}</td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    {r.daysLeft < 0 ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-400 text-[10px] font-bold">
                        <AlertTriangle className="h-3 w-3" /> Expired ({Math.abs(r.daysLeft)}d ago)
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold">
                        {r.daysLeft}d left
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right font-mono">{r.remainingQty}</td>
                  <td className="py-2 px-3 text-right font-mono font-bold">{fmt(r.costValue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
