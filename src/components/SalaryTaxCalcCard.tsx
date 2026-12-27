import { useMemo, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { fmt } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calculator } from "lucide-react";

type SlabBreakdown = { label: string; taxable: number; rate: number; tax: number };

export const SalaryTaxCalcCard = () => {
  const { lang } = useLanguage();
  const [monthlySalary, setMonthlySalary] = useState("60000");
  const [bonusAnnual, setBonusAnnual] = useState("0");
  const [status, setStatus] = useState<"single" | "married">("single");
  const [isFemale, setIsFemale] = useState(false);
  const [isSsf, setIsSsf] = useState(false);

  const calc = useMemo(() => {
    const annualBase = Math.max(0, Number(monthlySalary || 0)) * 12;
    const annualBonus = Math.max(0, Number(bonusAnnual || 0));
    const annualIncome = annualBase + annualBonus;

    // FY 2083/84 Nepal resident individual slabs (1%, 10%, 20%, 27%, 29%)
    const firstLimit = status === "married" ? 600000 : 500000;
    const slabs: Array<{ label: string; cap: number; rate: number }> = [
      { label: `First ${status === "married" ? "6,00,000" : "5,00,000"} (SST)`, cap: firstLimit, rate: isSsf ? 0 : 1 },
      { label: "Next 2,00,000", cap: 200000, rate: 10 },
      { label: "Next 3,00,000", cap: 300000, rate: 20 },
      { label: "Next 10,00,000", cap: 1000000, rate: 27 },
      { label: "Above (Balance)", cap: Infinity, rate: 29 }
    ];

    let remaining = annualIncome;
    let grossTax = 0;
    const breakdown: SlabBreakdown[] = [];

    for (const s of slabs) {
      if (remaining <= 0) break;
      const amt = Math.min(remaining, s.cap);
      const tax = (amt * s.rate) / 100;
      grossTax += tax;
      breakdown.push({ label: s.label, taxable: amt, rate: s.rate, tax: +tax.toFixed(2) });
      remaining -= amt;
    }

    const rebate = isFemale ? +(grossTax * 0.1).toFixed(2) : 0;
    const netAnnualTax = +Math.max(0, grossTax - rebate).toFixed(2);
    const monthlyTds = +(netAnnualTax / 12).toFixed(2);

    return { annualIncome, grossTax: +grossTax.toFixed(2), rebate, netAnnualTax, monthlyTds, breakdown };
  }, [monthlySalary, bonusAnnual, status, isFemale, isSsf]);

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div>
        <h3 className="font-bold text-base text-foreground flex items-center gap-2">
          <Calculator className="h-4 w-4 text-primary" />
          {lang === "NEP" ? "तलब कर क्याल्कुलेटर (Salary TDS · FY 2083/84 Slabs)" : "Salary TDS Calculator (FY 2083/84 Slabs)"}
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {lang === "NEP"
            ? "नेपालको १%, १०%, २०%, २७%, २९% स्ल्याब, महिला १०% कर छुट र SSF १% SST छुट सहित मासिक TDS गणना।"
            : "Nepal 1/10/20/27/29% income tax slabs with optional 10% female rebate and SSF 1% SST waiver."}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "मासिक तलब (Rs.)" : "Monthly Salary (Rs.)"}</Label>
          <Input type="number" value={monthlySalary} onChange={e => setMonthlySalary(e.target.value)} className="h-8 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "वार्षिक बोनस / भत्ता (Rs.)" : "Annual Bonus / Allowance"}</Label>
          <Input type="number" value={bonusAnnual} onChange={e => setBonusAnnual(e.target.value)} className="h-8 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "वैवाहिक अवस्था" : "Filing Status"}</Label>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setStatus("single")}
              className={`flex-1 h-8 rounded-md border text-[11px] font-semibold ${status === "single" ? "bg-primary text-primary-foreground border-primary" : "bg-background"}`}
            >
              Single
            </button>
            <button
              type="button"
              onClick={() => setStatus("married")}
              className={`flex-1 h-8 rounded-md border text-[11px] font-semibold ${status === "married" ? "bg-primary text-primary-foreground border-primary" : "bg-background"}`}
            >
              Married
            </button>
          </div>
        </div>
        <div className="flex flex-col justify-end gap-1.5 pb-0.5">
          <label className="flex items-center gap-2 text-[11px] cursor-pointer">
            <input type="checkbox" checked={isFemale} onChange={e => setIsFemale(e.target.checked)} className="accent-primary h-3.5 w-3.5" />
            <span>{lang === "NEP" ? "महिला कर्मचारी (10% छुट)" : "Female Rebate (10%)"}</span>
          </label>
          <label className="flex items-center gap-2 text-[11px] cursor-pointer">
            <input type="checkbox" checked={isSsf} onChange={e => setIsSsf(e.target.checked)} className="accent-primary h-3.5 w-3.5" />
            <span>{lang === "NEP" ? "SSF सदस्य (1% SST मिनाहा)" : "SSF Member (Waive 1% SST)"}</span>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-muted/50 border">
          <div className="text-[10px] text-muted-foreground uppercase">Annual Income</div>
          <div className="font-mono font-bold text-sm mt-1">{fmt(calc.annualIncome)}</div>
        </div>
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
          <div className="text-[10px] text-amber-700 dark:text-amber-400 uppercase">Female Rebate</div>
          <div className="font-mono font-bold text-sm mt-1 text-amber-700 dark:text-amber-400">-{fmt(calc.rebate)}</div>
        </div>
        <div className="p-3 rounded-lg bg-muted/50 border">
          <div className="text-[10px] text-muted-foreground uppercase">Annual Tax</div>
          <div className="font-mono font-bold text-sm mt-1">{fmt(calc.netAnnualTax)}</div>
        </div>
        <div className="p-3 rounded-lg bg-primary/10 border border-primary/20">
          <div className="text-[10px] text-primary uppercase font-semibold">Monthly TDS</div>
          <div className="font-mono font-bold text-sm mt-1 text-primary">{fmt(calc.monthlyTds)}</div>
        </div>
      </div>

      <div className="overflow-x-auto border rounded-xl">
        <table className="w-full text-xs">
          <thead className="bg-muted/70 border-b">
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-1.5 px-3">Slab</th>
              <th className="py-1.5 px-3 text-right">Taxable Amount</th>
              <th className="py-1.5 px-3 text-right">Rate</th>
              <th className="py-1.5 px-3 text-right">Tax</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {calc.breakdown.map((b, i) => (
              <tr key={i}>
                <td className="py-1.5 px-3">{b.label}</td>
                <td className="py-1.5 px-3 text-right font-mono">{fmt(b.taxable)}</td>
                <td className="py-1.5 px-3 text-right font-mono">{b.rate}%</td>
                <td className="py-1.5 px-3 text-right font-mono font-semibold">{fmt(b.tax)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
