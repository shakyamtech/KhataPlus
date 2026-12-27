import { useMemo, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { fmt } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calculator, ChevronDown, ChevronUp } from "lucide-react";

type EmiRow = {
  month: number;
  emi: number;
  principal: number;
  interest: number;
  balance: number;
};

export const LoanEmiCard = () => {
  const { lang } = useLanguage();
  const [principal, setPrincipal] = useState("1000000");
  const [annualRate, setAnnualRate] = useState("12");
  const [months, setMonths] = useState("36");
  const [showSchedule, setShowSchedule] = useState(false);

  const result = useMemo(() => {
    const P = Math.max(0, Number(principal || 0));
    const r = Math.max(0, Number(annualRate || 0)) / 12 / 100;
    const n = Math.max(1, Math.min(360, Math.round(Number(months || 1))));

    if (P <= 0) return { emi: 0, totalInterest: 0, totalPayment: 0, schedule: [] as EmiRow[] };

    const emi = r === 0 ? P / n : (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
    const schedule: EmiRow[] = [];
    let bal = P;
    let totalInterest = 0;

    for (let i = 1; i <= n; i++) {
      const interest = bal * r;
      const prin = Math.min(bal, emi - interest);
      bal = Math.max(0, bal - prin);
      totalInterest += interest;
      schedule.push({
        month: i,
        emi: +emi.toFixed(2),
        principal: +prin.toFixed(2),
        interest: +interest.toFixed(2),
        balance: +bal.toFixed(2)
      });
    }

    return {
      emi: +emi.toFixed(2),
      totalInterest: +totalInterest.toFixed(2),
      totalPayment: +(P + totalInterest).toFixed(2),
      schedule
    };
  }, [principal, annualRate, months]);

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <Calculator className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "ऋण EMI क्याल्कुलेटर र तालिका (Loan EMI Schedule)" : "Loan EMI Calculator & Schedule"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "Reducing balance आधारमा मासिक किस्ता (EMI), साँवा र ब्याज विभाजन हेर्नुहोस्।"
              : "Reducing-balance EMI calculator with month-by-month principal and interest breakdown."}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowSchedule(v => !v)}
          className="h-8 text-xs gap-1 shrink-0"
        >
          {showSchedule ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {showSchedule
            ? (lang === "NEP" ? "तालिका लुकाउनुहोस्" : "Hide Schedule")
            : (lang === "NEP" ? "तालिका हेर्नुहोस्" : "Show Schedule")}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "ऋण रकम (Principal Rs.)" : "Loan Amount (Rs.)"}</Label>
          <Input type="number" value={principal} onChange={e => setPrincipal(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "वार्षिक ब्याजदर (%)" : "Annual Interest Rate (%)"}</Label>
          <Input type="number" step="0.1" value={annualRate} onChange={e => setAnnualRate(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "अवधि (महिना)" : "Tenure (Months)"}</Label>
          <Input type="number" value={months} onChange={e => setMonths(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-primary/10 border border-primary/20">
          <div className="text-[10px] text-primary uppercase font-semibold">{lang === "NEP" ? "मासिक EMI" : "Monthly EMI"}</div>
          <div className="font-mono font-bold text-sm mt-1 text-primary">{fmt(result.emi)}</div>
        </div>
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
          <div className="text-[10px] text-amber-700 dark:text-amber-400 uppercase font-semibold">{lang === "NEP" ? "जम्मा ब्याज" : "Total Interest"}</div>
          <div className="font-mono font-bold text-sm mt-1 text-amber-700 dark:text-amber-400">{fmt(result.totalInterest)}</div>
        </div>
        <div className="p-3 rounded-lg bg-muted/50 border">
          <div className="text-[10px] text-muted-foreground uppercase font-semibold">{lang === "NEP" ? "जम्मा तिर्नुपर्ने" : "Total Payment"}</div>
          <div className="font-mono font-bold text-sm mt-1">{fmt(result.totalPayment)}</div>
        </div>
      </div>

      {showSchedule && result.schedule.length > 0 && (
        <div className="overflow-x-auto max-h-72 overflow-y-auto border rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-muted/90 sticky top-0 border-b">
              <tr className="text-left text-[11px] text-muted-foreground">
                <th className="py-2 px-3">Month</th>
                <th className="py-2 px-3 text-right">EMI</th>
                <th className="py-2 px-3 text-right">Principal</th>
                <th className="py-2 px-3 text-right">Interest</th>
                <th className="py-2 px-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {result.schedule.map(r => (
                <tr key={r.month} className="hover:bg-muted/40">
                  <td className="py-1.5 px-3 font-mono">{r.month}</td>
                  <td className="py-1.5 px-3 text-right font-mono">{fmt(r.emi)}</td>
                  <td className="py-1.5 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400">{fmt(r.principal)}</td>
                  <td className="py-1.5 px-3 text-right font-mono text-amber-700 dark:text-amber-400">{fmt(r.interest)}</td>
                  <td className="py-1.5 px-3 text-right font-mono font-semibold">{fmt(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
