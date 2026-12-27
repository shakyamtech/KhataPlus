import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatNepaliDate } from "@/lib/fiscalYear";
import { fmt } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { History, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

type AuditRow = {
  id: string;
  source: "SALE" | "PURCHASE" | "VOUCHER";
  ref: string;
  actor: string;
  amount: number;
  createdAt: string;
  summary: string;
};

export const AuditTrailCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadAudit = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [sSnap, pSnap, vSnap] = await Promise.all([
        getDocs(query(collection(db, "sales"), where("user_id", "==", user.uid), orderBy("created_at", "desc"), limit(25))),
        getDocs(query(collection(db, "purchases"), where("user_id", "==", user.uid), orderBy("created_at", "desc"), limit(25))),
        getDocs(query(collection(db, "vouchers"), where("user_id", "==", user.uid), orderBy("created_at", "desc"), limit(25)))
      ]);

      const merged: AuditRow[] = [];
      sSnap.docs.forEach(d => {
        const s = d.data() as any;
        merged.push({
          id: `s_${d.id}`,
          source: "SALE",
          ref: s.bill_no || d.id.slice(-6).toUpperCase(),
          actor: s.billed_by_name || s.prepared_by || "Admin",
          amount: Number(s.total || 0),
          createdAt: s.created_at || "",
          summary: `${s.customer_name || "Walk-in"} (${s.payment_mode || "cash"})`
        });
      });
      pSnap.docs.forEach(d => {
        const p = d.data() as any;
        merged.push({
          id: `p_${d.id}`,
          source: "PURCHASE",
          ref: p.voucher_no || d.id.slice(-6).toUpperCase(),
          actor: p.entered_by_name || p.prepared_by || "Admin",
          amount: Number(p.total || 0),
          createdAt: p.created_at || "",
          summary: `${p.supplier_name || "Supplier"} (${p.payment_mode || "cash"})`
        });
      });
      vSnap.docs.forEach(d => {
        const v = d.data() as any;
        merged.push({
          id: `v_${d.id}`,
          source: "VOUCHER",
          ref: v.voucher_no || d.id.slice(-6).toUpperCase(),
          actor: v.entered_by_name || "Accountant",
          amount: Number(v.amount || 0),
          createdAt: v.created_at || v.date || "",
          summary: v.narration || v.voucher_type || "Voucher"
        });
      });

      merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setRows(merged.slice(0, 40));
    } catch (e: any) {
      toast.error(e?.message || "Failed to load audit trail");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit();
  }, [user]);

  return (
    <Card className="p-4 sm:p-5 space-y-3 shadow-card border border-border/40">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <History className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "गतिविधि तथा अडिट लग (Audit Trail)" : "Recent Activity / Audit Trail"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "कसले, कहिले, कुन बिक्री बिल, खरिद वा भाउचर बनायो भन्ने पछिल्लो ४० वटा कारोबारको एकीकृत सूची।"
              : "Unified chronological log of the latest 40 sales, purchases, and vouchers showing who recorded each entry."}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={loadAudit} disabled={loading} className="h-8 text-xs gap-1.5 shrink-0">
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </Button>
      </div>

      <div className="overflow-x-auto max-h-80 overflow-y-auto border rounded-xl">
        <table className="w-full text-xs">
          <thead className="bg-muted/90 sticky top-0 border-b">
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-2 px-3">Date (BS)</th>
              <th className="py-2 px-3">Type</th>
              <th className="py-2 px-3">Ref</th>
              <th className="py-2 px-3">By</th>
              <th className="py-2 px-3">Details</th>
              <th className="py-2 px-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr><td colSpan={6} className="py-5 text-center text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin inline mr-1.5" /> Loading...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} className="py-5 text-center text-muted-foreground">No recent activity found.</td></tr>
            ) : rows.map(r => (
              <tr key={r.id} className="hover:bg-muted/40">
                <td className="py-1.5 px-3 font-mono whitespace-nowrap">{formatNepaliDate(r.createdAt) || r.createdAt.slice(0, 10)}</td>
                <td className="py-1.5 px-3">
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    r.source === "SALE"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : r.source === "PURCHASE"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                        : "bg-sky-500/15 text-sky-700 dark:text-sky-400"
                  }`}>
                    {r.source}
                  </span>
                </td>
                <td className="py-1.5 px-3 font-mono">{r.ref}</td>
                <td className="py-1.5 px-3 font-medium whitespace-nowrap">{r.actor}</td>
                <td className="py-1.5 px-3 text-muted-foreground truncate max-w-[260px]">{r.summary}</td>
                <td className="py-1.5 px-3 text-right font-mono font-semibold">{fmt(r.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
