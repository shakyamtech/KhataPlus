import { useState } from "react";
import { db } from "@/lib/firebase";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fmt } from "@/lib/format";
import { Activity, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";

type HealthIssue = {
  type: "unbalanced_voucher" | "duplicate_cash" | "orphan_ledger";
  message: string;
};

export const AccountingHealthCheckCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [running, setRunning] = useState(false);
  const [checked, setChecked] = useState(false);
  const [issues, setIssues] = useState<HealthIssue[]>([]);
  const [stats, setStats] = useState({ vouchers: 0, cash: 0, ledger: 0 });

  const runCheck = async () => {
    if (!user) return;
    setRunning(true);
    try {
      const [vSnap, cSnap, lSnap, custSnap, suppSnap] = await Promise.all([
        getDocs(query(collection(db, "vouchers"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "cash_transactions"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "ledger_entries"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "customers"), where("user_id", "==", user.uid))),
        getDocs(query(collection(db, "suppliers"), where("user_id", "==", user.uid)))
      ]);

      const vouchers = vSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
      const cash = cSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
      const ledger = lSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
      const partyIds = new Set([
        ...custSnap.docs.map(d => d.id),
        ...suppSnap.docs.map(d => d.id)
      ]);

      setStats({ vouchers: vouchers.length, cash: cash.length, ledger: ledger.length });

      const found: HealthIssue[] = [];

      // 1. Check compound vouchers for Debit === Credit
      vouchers.forEach(v => {
        if (Array.isArray(v.entries) && v.entries.length > 0) {
          const dr = v.entries
            .filter((e: any) => e.type === "debit")
            .reduce((s: number, e: any) => s + Number(e.amount || 0), 0);
          const cr = v.entries
            .filter((e: any) => e.type === "credit")
            .reduce((s: number, e: any) => s + Number(e.amount || 0), 0);
          if (Math.abs(dr - cr) > 0.05) {
            found.push({
              type: "unbalanced_voucher",
              message: `${v.voucher_no || v.id.slice(0, 6)}: Debit ${fmt(dr)} ≠ Credit ${fmt(cr)} (Diff: ${fmt(Math.abs(dr - cr))})`
            });
          }
        }
      });

      // 2. Check for duplicate auto-synced voucher_payment/receipt rows
      const linkedPartyVoucherIds = new Set(
        cash
          .filter(t => t.voucher_id && (t.category === "supplier_payment" || t.category === "customer_payment"))
          .map(t => t.voucher_id)
      );
      cash.forEach(t => {
        if (
          (t.category === "voucher_payment" || t.category === "voucher_receipt") &&
          t.reference_id &&
          linkedPartyVoucherIds.has(t.reference_id)
        ) {
          found.push({
            type: "duplicate_cash",
            message: `Duplicate Cashbook entry (${t.category}) ${fmt(Number(t.amount || 0))} · ${t.note || t.id}`
          });
        }
      });

      // 3. Check for orphaned party ledger entries
      let orphanCount = 0;
      ledger.forEach(e => {
        if (e.party_id && !partyIds.has(e.party_id)) {
          orphanCount++;
        }
      });
      if (orphanCount > 0) {
        found.push({
          type: "orphan_ledger",
          message: lang === "NEP"
            ? `${orphanCount} वटा ledger entry को ग्राहक/सप्लायर प्रोफाइल मेटिएको भेटियो।`
            : `${orphanCount} ledger entry(ies) reference a deleted customer/supplier.`
        });
      }

      setIssues(found);
      setChecked(true);
      if (found.length === 0) {
        toast.success(lang === "NEP" ? "सबै हिसाब सफा र सन्तुलित छ!" : "All books look clean and balanced!");
      } else {
        toast.warning(lang === "NEP" ? `${found.length} वटा जाँच्नुपर्ने कुरा भेटियो।` : `${found.length} issue(s) found.`);
      }
    } catch (e: any) {
      toast.error(e?.message || "Health check failed");
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5 space-y-3 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "हिसाब स्वास्थ्य जाँच (Accounting Health Check)" : "Accounting Health Check"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "एक क्लिकमा असन्तुलित भाउचर, दोहोरिएको नगद entry, र अनाथ पार्टी लेजर जाँच गर्नुहोस्।"
              : "Scan vouchers, cashbook entries, and party ledgers for imbalances or duplicates in one click."}
          </p>
        </div>
        <Button size="sm" onClick={runCheck} disabled={running} className="h-9 gap-1.5 shrink-0">
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
          {lang === "NEP" ? "अहिले जाँच गर्नुहोस्" : "Verify Books"}
        </Button>
      </div>

      {checked && (
        <div className="space-y-2 pt-1">
          <div className="text-[11px] text-muted-foreground">
            Scanned: <strong>{stats.vouchers}</strong> vouchers · <strong>{stats.cash}</strong> cashbook entries · <strong>{stats.ledger}</strong> ledger entries
          </div>
          {issues.length === 0 ? (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {lang === "NEP"
                  ? "कुनै गल्ती भेटिएन — सबै भाउचर, क्यासबुक र लेजर सफा र सन्तुलित छन्!"
                  : "No issues found — all vouchers, cashbook entries, and ledgers are clean and balanced!"}
              </span>
            </div>
          ) : (
            <div className="space-y-1.5">
              {issues.map((iss, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{iss.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
};
