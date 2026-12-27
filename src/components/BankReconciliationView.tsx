import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmt } from "@/lib/format";
import { formatNepaliDate } from "@/lib/fiscalYear";
import { getVoucherAccountImpacts } from "@/lib/accounting";
import { Building2, CheckCircle2, Loader2, Save, AlertTriangle } from "lucide-react";
import { toast } from "sonner";

type ReconRow = {
  id: string;
  date: string;
  dateBs: string;
  description: string;
  direction: "in" | "out";
  amount: number;
  source: "voucher" | "cashbook";
};

export const BankReconciliationView = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>("");
  const [allVouchers, setAllVouchers] = useState<any[]>([]);
  const [allCash, setAllCash] = useState<any[]>([]);
  const [clearedIds, setClearedIds] = useState<Set<string>>(new Set());
  const [statementBalance, setStatementBalance] = useState<string>("");
  const [asOfDate, setAsOfDate] = useState<string>(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    if (!user) return;
    const loadData = async () => {
      setLoading(true);
      try {
        const [accSnap, vSnap, cSnap] = await Promise.all([
          getDocs(query(collection(db, "accounts"), where("user_id", "==", user.uid))),
          getDocs(query(collection(db, "vouchers"), where("user_id", "==", user.uid))),
          getDocs(query(collection(db, "cash_transactions"), where("user_id", "==", user.uid)))
        ]);
        const accounts = accSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
        const banks = accounts.filter(a => a.group === "bank_accounts");
        setBankAccounts(banks);
        if (banks.length > 0 && !selectedBankId) {
          setSelectedBankId(banks[0].id);
        }
        setAllVouchers(vSnap.docs.map(d => ({ id: d.id, ...d.data() as any })));
        setAllCash(cSnap.docs.map(d => ({ id: d.id, ...d.data() as any })));
      } catch (e: any) {
        toast.error(e?.message || "Failed to load bank reconciliation data");
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [user]);

  useEffect(() => {
    if (!user || !selectedBankId) return;
    const loadSavedRecon = async () => {
      try {
        const ref = doc(db, "bank_reconciliations", `${user.uid}_${selectedBankId}`);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const d = snap.data();
          setClearedIds(new Set(Array.isArray(d.cleared_ids) ? d.cleared_ids : []));
          setStatementBalance(d.statement_balance !== undefined && d.statement_balance !== null ? String(d.statement_balance) : "");
          if (d.as_of_date) setAsOfDate(d.as_of_date);
        } else {
          setClearedIds(new Set());
          setStatementBalance("");
        }
      } catch {
        // Non-fatal
      }
    };
    loadSavedRecon();
  }, [user, selectedBankId]);

  const selectedBank = useMemo(
    () => bankAccounts.find(b => b.id === selectedBankId) || null,
    [bankAccounts, selectedBankId]
  );

  const reconData = useMemo(() => {
    if (!selectedBank) {
      return { rows: [] as ReconRow[], opening: 0, bookBalance: 0, unclearedIn: 0, unclearedOut: 0, expectedStatement: 0 };
    }
    const bankNameLower = (selectedBank.name || "").trim().toLowerCase();
    const voucherIds = new Set(allVouchers.map(v => v.id));
    const cutoffMs = asOfDate ? new Date(`${asOfDate}T23:59:59.999`).getTime() : Infinity;

    const rows: ReconRow[] = [];

    allVouchers.forEach(v => {
      const dStr = v.date || (v.created_at ? v.created_at.slice(0, 10) : "");
      const t = dStr ? new Date(`${dStr}T12:00:00`).getTime() : 0;
      if (t > cutoffMs) return;
      const impacts = getVoucherAccountImpacts(v);
      impacts.forEach((imp, idx) => {
        const matches =
          imp.account_id === selectedBank.id ||
          (bankNameLower && (imp.account_name || "").trim().toLowerCase() === bankNameLower);
        if (!matches) return;
        const net = imp.debit - imp.credit;
        if (net === 0) return;
        rows.push({
          id: `v_${v.id}_${idx}`,
          date: dStr,
          dateBs: v.date_bs || formatNepaliDate(dStr),
          description: `${v.voucher_no || "Voucher"} · ${v.narration || ""}`.trim(),
          direction: net > 0 ? "in" : "out",
          amount: Math.abs(net),
          source: "voucher"
        });
      });
    });

    allCash.forEach(c => {
      if (c.voucher_id || (c.reference_id && voucherIds.has(c.reference_id))) return;
      const matches =
        c.bank_account_id === selectedBank.id ||
        (bankNameLower && (c.bank_account_name || "").trim().toLowerCase() === bankNameLower);
      if (!matches) return;
      const dStr = c.created_at ? c.created_at.slice(0, 10) : "";
      const t = dStr ? new Date(`${dStr}T12:00:00`).getTime() : 0;
      if (t > cutoffMs) return;
      rows.push({
        id: `c_${c.id}`,
        date: dStr,
        dateBs: formatNepaliDate(dStr),
        description: c.note || c.category || "Bank Entry",
        direction: c.direction === "in" ? "in" : "out",
        amount: Number(c.amount || 0),
        source: "cashbook"
      });
    });

    rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const opening = Number(selectedBank.opening_balance || 0);
    const totalIn = rows.filter(r => r.direction === "in").reduce((s, r) => s + r.amount, 0);
    const totalOut = rows.filter(r => r.direction === "out").reduce((s, r) => s + r.amount, 0);
    const bookBalance = opening + totalIn - totalOut;

    const unclearedIn = rows
      .filter(r => r.direction === "in" && !clearedIds.has(r.id))
      .reduce((s, r) => s + r.amount, 0);
    const unclearedOut = rows
      .filter(r => r.direction === "out" && !clearedIds.has(r.id))
      .reduce((s, r) => s + r.amount, 0);

    // Expected Bank Statement = Book Balance - Deposits not yet cleared + Cheques issued not yet presented
    const expectedStatement = bookBalance - unclearedIn + unclearedOut;

    return { rows, opening, bookBalance, unclearedIn, unclearedOut, expectedStatement };
  }, [selectedBank, allVouchers, allCash, clearedIds, asOfDate]);

  const toggleCleared = (id: string) => {
    setClearedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    if (!user || !selectedBankId) return;
    setSaving(true);
    try {
      const ref = doc(db, "bank_reconciliations", `${user.uid}_${selectedBankId}`);
      await setDoc(ref, {
        user_id: user.uid,
        bank_account_id: selectedBankId,
        as_of_date: asOfDate,
        statement_balance: statementBalance === "" ? null : Number(statementBalance),
        cleared_ids: Array.from(clearedIds),
        updated_at: new Date().toISOString()
      });
      toast.success(lang === "NEP" ? "बैंक मिलान सेभ भयो!" : "Bank reconciliation saved!");
    } catch (e: any) {
      toast.error(e?.message || "Failed to save reconciliation");
    } finally {
      setSaving(false);
    }
  };

  const actualStmtNum = statementBalance === "" ? null : Number(statementBalance);
  const diff = actualStmtNum === null || isNaN(actualStmtNum)
    ? null
    : +(reconData.expectedStatement - actualStmtNum).toFixed(2);

  if (loading) {
    return (
      <Card className="p-8 flex items-center justify-center gap-2 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>{lang === "NEP" ? "बैंक डाटा लोड हुँदैछ..." : "Loading bank data..."}</span>
      </Card>
    );
  }

  if (bankAccounts.length === 0) {
    return (
      <Card className="p-8 text-center text-muted-foreground text-sm">
        <Building2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
        <p>{lang === "NEP" ? "कुनै बैंक खाता भेटिएन। पहिले Accounting → Accounts मा बैंक खाता थप्नुहोस्।" : "No bank accounts found. Please add a bank account under Accounting → Accounts first."}</p>
      </Card>
    );
  }

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "बैंक स्टेटमेन्ट मिलान (Bank Reconciliation)" : "Bank Reconciliation"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "बैंक स्टेटमेन्टमा साटिइसकेका कारोबारहरूमा tick लगाउनुहोस्।"
              : "Tick entries that have cleared on your bank statement."}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-[11px]">{lang === "NEP" ? "बैंक खाता" : "Bank Account"}</Label>
            <Select value={selectedBankId} onValueChange={setSelectedBankId}>
              <SelectTrigger className="h-9 w-48 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {bankAccounts.map(b => (
                  <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px]">{lang === "NEP" ? "मिति सम्म (As of)" : "As of Date"}</Label>
            <Input type="date" value={asOfDate} onChange={e => setAsOfDate(e.target.value)} className="h-9 w-40 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px]">{lang === "NEP" ? "Statement Balance" : "Statement Balance"}</Label>
            <Input
              type="number"
              placeholder="0.00"
              value={statementBalance}
              onChange={e => setStatementBalance(e.target.value)}
              className="h-9 w-36 text-xs font-mono"
            />
          </div>
          <Button size="sm" onClick={handleSave} disabled={saving} className="h-9 gap-1.5">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {lang === "NEP" ? "सेभ" : "Save"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-muted/50 border">
          <div className="text-[10px] text-muted-foreground uppercase">{lang === "NEP" ? "बुक ब्यालेन्स (Book)" : "Book Balance"}</div>
          <div className="font-mono font-bold text-sm mt-1">{fmt(reconData.bookBalance)}</div>
        </div>
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
          <div className="text-[10px] text-amber-700 dark:text-amber-400 uppercase">{lang === "NEP" ? "नसाटिएका जम्मा (-)" : "Uncleared Deposits (-)"}</div>
          <div className="font-mono font-bold text-sm mt-1 text-amber-700 dark:text-amber-400">{fmt(reconData.unclearedIn)}</div>
        </div>
        <div className="p-3 rounded-lg bg-sky-500/10 border border-sky-500/20">
          <div className="text-[10px] text-sky-700 dark:text-sky-400 uppercase">{lang === "NEP" ? "नसाटिएका चेक (+)" : "Unpresented Cheques (+)"}</div>
          <div className="font-mono font-bold text-sm mt-1 text-sky-700 dark:text-sky-400">{fmt(reconData.unclearedOut)}</div>
        </div>
        <div className={`p-3 rounded-lg border ${
          diff === null
            ? "bg-muted/50"
            : Math.abs(diff) < 0.01
              ? "bg-emerald-500/10 border-emerald-500/30"
              : "bg-rose-500/10 border-rose-500/30"
        }`}>
          <div className="text-[10px] text-muted-foreground uppercase">
            {lang === "NEP" ? "अपेक्षित Statement / फरक" : "Expected Statement / Diff"}
          </div>
          <div className="font-mono font-bold text-sm mt-1 flex items-center gap-1.5">
            <span>{fmt(reconData.expectedStatement)}</span>
            {diff !== null && (
              Math.abs(diff) < 0.01 ? (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> OK
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="h-3.5 w-3.5" /> {fmt(diff)}
                </span>
              )
            )}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto border rounded-xl">
        <table className="w-full text-xs">
          <thead className="bg-muted/70 border-b">
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-2 px-3 w-10 text-center">✓</th>
              <th className="py-2 px-3">Date (BS / AD)</th>
              <th className="py-2 px-3">Description</th>
              <th className="py-2 px-3 text-right">Deposit (Dr)</th>
              <th className="py-2 px-3 text-right">Withdrawal (Cr)</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {reconData.rows.map(r => {
              const checked = clearedIds.has(r.id);
              return (
                <tr
                  key={r.id}
                  onClick={() => toggleCleared(r.id)}
                  className={`cursor-pointer hover:bg-muted/40 ${checked ? "bg-emerald-500/5" : ""}`}
                >
                  <td className="py-2 px-3 text-center">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {}}
                      className="h-4 w-4 accent-primary cursor-pointer"
                    />
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap font-mono">
                    <div>{r.dateBs || "—"}</div>
                    <div className="text-[10px] text-muted-foreground">{r.date}</div>
                  </td>
                  <td className="py-2 px-3">{r.description}</td>
                  <td className="py-2 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                    {r.direction === "in" ? fmt(r.amount) : "—"}
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-rose-600 dark:text-rose-400 font-semibold">
                    {r.direction === "out" ? fmt(r.amount) : "—"}
                  </td>
                </tr>
              );
            })}
            {reconData.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-muted-foreground">
                  {lang === "NEP" ? "यो बैंक खातामा कुनै कारोबार भेटिएन।" : "No transactions found for this bank account."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
