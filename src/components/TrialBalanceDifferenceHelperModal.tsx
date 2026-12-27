import { useState, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { fmt } from "@/lib/format";
import {
  Sparkles,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  BookOpen,
  CheckCircle2,
  AlertCircle
} from "lucide-react";
import { db } from "@/lib/firebase";
import { collection, doc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Account, Voucher, getVoucherAccountImpacts } from "@/lib/accounting";

interface TrialBalanceDifferenceHelperModalProps {
  isOpen: boolean;
  onClose: () => void;
  difference: number;
  totalDebits: number;
  totalCredits: number;
  cashDocs?: any[];
  salesDocs?: any[];
  purchasesDocs?: any[];
  supplierDocs?: any[];
  productDocs?: any[];
  ledgerDocs?: any[];
  accounts: Account[];
  vouchers?: Voucher[];
  onFixed?: () => void;
  lang?: "ENG" | "NEP";
}

interface DiagnosisItem {
  id: string;
  type: "purchase_discount" | "opening_stock" | "unbalanced_voucher" | "vat_adjustment" | "income_expense_opening" | "general_difference";
  titleNp: string;
  titleEn: string;
  confidence: "high" | "medium" | "low";
  amount: number;
  reasonNp: string;
  reasonEn: string;
  mathExplanationNp: string;
  mathExplanationEn: string;
  solutionStepsNp: string[];
  solutionStepsEn: string[];
  fixActionLabelNp: string;
  fixActionLabelEn: string;
  fixAction: () => Promise<void>;
}

export function TrialBalanceDifferenceHelperModal({
  isOpen,
  onClose,
  difference,
  totalDebits,
  totalCredits,
  cashDocs = [],
  salesDocs = [],
  purchasesDocs = [],
  supplierDocs = [],
  productDocs = [],
  ledgerDocs = [],
  accounts = [],
  vouchers = [],
  onFixed,
  lang = "NEP"
}: TrialBalanceDifferenceHelperModalProps) {
  const { user } = useAuth();
  const [applyingFixId, setApplyingFixId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"auto" | "manual">("auto");

  // Multi-Issue Forensic Audit Engine
  const diagnosisList: DiagnosisItem[] = useMemo(() => {
    if (!isOpen || difference <= 0) return [];
    const list: DiagnosisItem[] = [];
    let explainedDifference = 0;

    // ----------------------------------------------------
    // CHECK 1: Purchase Discount Detection (खरिद छुट)
    // ----------------------------------------------------
    const totalPurchaseDiscount = purchasesDocs.reduce((s, p: any) => s + Number(p.discount || 0), 0);
    const discountAccountBalance = accounts
      .filter(
        a =>
          a.group === "indirect_incomes" &&
          ((a.name || "").toLowerCase().includes("discount") || (a.name || "").includes("छुट"))
      )
      .reduce((s, a) => s + Number(a.opening_balance || 0), 0);

    const unrecordedDiscount = Math.max(0, totalPurchaseDiscount - discountAccountBalance);

    // Extract exact supplier name(s) with discount
    const discountedPurchases = (purchasesDocs || []).filter((p: any) => Number(p.discount || 0) > 0);
    const suppDiscMap: Record<string, number> = {};
    discountedPurchases.forEach((p: any) => {
      let name = p.supplier_name || p.supplierName || p.party_name;
      if (!name && p.supplier_id && supplierDocs.length > 0) {
        const found = supplierDocs.find((s: any) => s.id === p.supplier_id);
        if (found) name = found.name;
      }
      if (!name) {
        name = p.payment_mode === "cash" ? "Cash Purchase (नगद खरिद)" : "Supplier / COGS";
      }
      suppDiscMap[name] = (suppDiscMap[name] || 0) + Number(p.discount || 0);
    });
    const suppEntries = Object.entries(suppDiscMap);
    const supplierTextNp = suppEntries.length > 0
      ? suppEntries.map(([name, amt]) => `${name} (${fmt(amt)})`).join(" + ")
      : "Supplier / COGS";
    const supplierTextEn = suppEntries.length > 0
      ? suppEntries.map(([name, amt]) => `${name} (${fmt(amt)})`).join(" + ")
      : "Supplier / COGS";

    // Only flag missing Purchase Discount Credit when Debits actually exceed Credits
    // (and avoid suggesting a duplicate credit when TrialBalanceView already auto-includes purchase_discount_auto).
    const isDebitHigher = totalDebits > totalCredits;
    if (isDebitHigher && unrecordedDiscount > 0.5) {
      explainedDifference += unrecordedDiscount;
      list.push({
        id: "purchase_discount",
        type: "purchase_discount",
        titleNp: "खरिद बिलको छुट आम्दानी (Purchase Discount on Bills)",
        titleEn: "Purchase Discount on Bills",
        confidence: "high",
        amount: unrecordedDiscount,
        reasonNp: `खरिद बिलहरूमा जम्मा ${fmt(totalPurchaseDiscount)} छुट पाइएको छ, तर त्यसलाई 'Discount Received' आम्दानी खातामा क्रेडिट गरिएको छैन। सामान बेच्दा सिस्टमले लागत (COGS) पुरै मूल्यमा हिसाब गर्दा डेबिट बढी हुन पुग्यो।`,
        reasonEn: `Purchase discount of ${fmt(totalPurchaseDiscount)} was received on purchase bills, but not credited to 'Discount Received' income account.`,
        mathExplanationNp: `खरिद छुट: ${fmt(unrecordedDiscount)} | बिकेको सामानको लागत (COGS) मा छुट नघटेको | आवश्यक क्रेडिट (Cr): ${fmt(unrecordedDiscount)}`,
        mathExplanationEn: `Purchase Discount = ${fmt(unrecordedDiscount)} | Missing Income Credit = ${fmt(unrecordedDiscount)}.`,
        solutionStepsNp: [
          "📌 विधि १: Journal Voucher (जर्नल भौचर प्रविष्टि - Recommended):",
          "• Accounting ➔ Vouchers ➔ New Voucher मा जानुहोस्।",
          "• Voucher Type मा 'JOURNAL' छान्नुहोस्।",
          `• डेबिट (Dr): ${supplierTextNp}`,
          `• क्रेडिट (Cr): Discount Received A/c (खरिद छुट आम्दानी) ${fmt(unrecordedDiscount)}`,
          "• Narration मा 'खरिद बिलमा प्राप्त छुट आम्दानी समायोजन' लेखी भौचर Save गर्नुहोस्।",
          "📌 विधि २: Chart of Accounts (ओपनिङ मौज्दात - Quick Setup):",
          "• Accounting ➔ Chart of Accounts मा जानुहोस्।",
          "• '+ Create Account' गरी 'Discount Received' (Group: Indirect Incomes) खाता बनाउनुहोस्।",
          `• Opening Balance मा ${fmt(unrecordedDiscount)} राखेर Save गर्नुहोस्।`
        ],
        solutionStepsEn: [
          "📌 Method 1: Journal Voucher Entry (Recommended):",
          "• Go to Accounting ➔ Vouchers ➔ New Voucher.",
          "• Select Voucher Type: 'JOURNAL'.",
          `• Debit (Dr): ${supplierTextEn}`,
          `• Credit (Cr): Discount Received A/c (${fmt(unrecordedDiscount)})`,
          "• Enter Narration and Save Voucher.",
          "📌 Method 2: Chart of Accounts Opening Balance (Quick Setup):",
          "• Go to Accounting ➔ Chart of Accounts.",
          "• Click '+ Create Account' and create 'Discount Received' (Group: Indirect Incomes).",
          `• Set Opening Balance to ${fmt(unrecordedDiscount)} and Save.`
        ],
        fixActionLabelNp: `'Discount Received' खाता बनाई ${fmt(unrecordedDiscount)} क्रेडिट गर्नुहोस्`,
        fixActionLabelEn: `Create 'Discount Received' Account (${fmt(unrecordedDiscount)})`,
        fixAction: async () => {
          if (!user) return;
          const ref = doc(collection(db, "accounts"));
          await setDoc(ref, {
            id: ref.id,
            user_id: user.uid,
            name: "Discount Received (खरिद छुट आम्दानी)",
            type: "income",
            group: "indirect_incomes",
            opening_balance: unrecordedDiscount,
            created_at: new Date().toISOString(),
            is_system: false,
            notes: "Auto-created by Trial Balance Assistant for purchase discount adjustment"
          });
        }
      });
    }

    // ----------------------------------------------------
    // CHECK 2: Opening Stock without Capital Entry
    // ----------------------------------------------------
    const openingStockVal = productDocs.reduce(
      (s, p: any) => s + Number(p.opening_stock_qty || 0) * Number(p.cost_price || 0),
      0
    );
    const capitalAccounts = accounts.filter(a => a.group === "capital");

    if (openingStockVal > 0.5) {
      explainedDifference += openingStockVal;
      list.push({
        id: "opening_stock",
        type: "opening_stock",
        titleNp: "सुरुवाती सामान मौज्दात (Opening Stock on Products)",
        titleEn: "Opening Stock on Products",
        confidence: "high",
        amount: openingStockVal,
        reasonNp: `सामानहरू (Products) दर्ता गर्दा ${fmt(openingStockVal)} बराबरको सुरुवाती मौज्दात हालिएको थियो, तर त्यसको मूल्य साहुको पुँजी (Capital Account) मा जोडिएको थिएन।`,
        reasonEn: `Opening stock worth ${fmt(openingStockVal)} was entered on products, but was not credited to Capital Account.`,
        mathExplanationNp: `स्टक मौज्दात (Debit): + ${fmt(openingStockVal)} | साहुको पुँजी (Credit): छुटेको ${fmt(openingStockVal)}`,
        mathExplanationEn: `Stock Asset (Debit): + ${fmt(openingStockVal)} | Capital Account (Credit): Missing ${fmt(openingStockVal)}`,
        solutionStepsNp: [
          "📌 विधि १: Journal Voucher (जर्नल भौचर प्रविष्टि - Recommended):",
          "• Accounting ➔ Vouchers ➔ New Voucher मा जानुहोस्।",
          "• Voucher Type मा 'JOURNAL' छान्नुहोस्।",
          `• डेबिट (Dr): Opening Stock / Inventory A/c (${fmt(openingStockVal)})`,
          `• क्रेडिट (Cr): Owner's Capital (साहुको पुँजी) (${fmt(openingStockVal)})`,
          "• Narration मा 'सुरुवाती स्टक मौज्दात पुँजीमा समावेश' लेखी Save गर्नुहोस्।",
          "📌 विधि २: Chart of Accounts (ओपनिङ मौज्दात - Quick Setup):",
          "• Accounting ➔ Chart of Accounts मा जानुहोस्।",
          `• Capital Account (साहुको पुँजी) लाई Edit गरी Opening Balance मा ${fmt(openingStockVal)} थपिदिनुहोस्।`
        ],
        solutionStepsEn: [
          "📌 Method 1: Journal Voucher Entry (Recommended):",
          "• Go to Accounting ➔ Vouchers ➔ New Voucher.",
          "• Select Voucher Type: 'JOURNAL'.",
          `• Debit (Dr): Opening Stock / Inventory A/c (${fmt(openingStockVal)})`,
          `• Credit (Cr): Owner's Capital (${fmt(openingStockVal)})`,
          "• Enter Narration and Save Voucher.",
          "📌 Method 2: Chart of Accounts Opening Balance (Quick Setup):",
          "• Go to Accounting ➔ Chart of Accounts.",
          `• Edit Capital Account and add ${fmt(openingStockVal)} to Opening Balance.`
        ],
        fixActionLabelNp: `साहुको पुँजी खातामा ${fmt(openingStockVal)} थप्नुहोस्`,
        fixActionLabelEn: `Add ${fmt(openingStockVal)} to Capital Account`,
        fixAction: async () => {
          if (!user) return;
          const capAcc = capitalAccounts[0];
          if (capAcc) {
            const currentOp = Number(capAcc.opening_balance || 0);
            await updateDoc(doc(db, "accounts", capAcc.id), {
              opening_balance: currentOp + openingStockVal
            });
          } else {
            const ref = doc(collection(db, "accounts"));
            await setDoc(ref, {
              id: ref.id,
              user_id: user.uid,
              name: "Capital Account (साहुको पुँजी)",
              type: "equity",
              group: "capital",
              opening_balance: openingStockVal,
              created_at: new Date().toISOString()
            });
          }
        }
      });
    }

    // ----------------------------------------------------
    // CHECK 3: Income/Expense Opening Balance Detection (आम्दानी/खर्च खातामा सुरुवाती मौज्दात)
    // ----------------------------------------------------
    const badIncomeExpenseAccounts = accounts.filter(a => {
      const isIncExp = a.type === "income" || a.type === "expense" ||
        ["direct_incomes", "indirect_incomes", "direct_expenses", "indirect_expenses"].includes(a.group);
      return isIncExp && Number(a.opening_balance || 0) > 0;
    });

    const totalBadIncomeOpening = badIncomeExpenseAccounts
      .filter(a => a.type === "income" || ["direct_incomes", "indirect_incomes"].includes(a.group))
      .reduce((s, a) => s + Number(a.opening_balance || 0), 0);

    const totalBadExpenseOpening = badIncomeExpenseAccounts
      .filter(a => a.type === "expense" || ["direct_expenses", "indirect_expenses"].includes(a.group))
      .reduce((s, a) => s + Number(a.opening_balance || 0), 0);

    const totalBadOpening = totalBadIncomeOpening + totalBadExpenseOpening;

    if (totalBadOpening > 0.5) {
      explainedDifference += Math.abs(totalBadIncomeOpening - totalBadExpenseOpening);
      const accNames = badIncomeExpenseAccounts.map(a => `${a.name} (${fmt(a.opening_balance || 0)})`).join(", ");

      list.push({
        id: "income_expense_opening",
        type: "income_expense_opening",
        titleNp: "आम्दानी/खर्च खातामा सुरुवाती मौज्दात (Opening Balance on Incomes/Expenses)",
        titleEn: "Opening Balance on Income/Expense Accounts",
        confidence: "high",
        amount: totalBadOpening,
        reasonNp: `आम्दानी वा खर्च खाताहरू [ ${accNames} ] मा कुल ${fmt(totalBadOpening)} सुरुवाती मौज्दात हालिएको छ। लेखा नियम अनुसार आम्दानी/खर्चको ओपनिङ मौज्दात हुँदैन। यो रकम विगतको बचत वा नगद भएमा यसलाई 'Cash in Hand' र 'साहुको पुँजी' मा सुरक्षित स्थानान्तरण गर्नुपर्छ।`,
        reasonEn: `Opening balance totaling ${fmt(totalBadOpening)} was set on income/expense accounts [ ${accNames} ]. These accounts must have zero opening balance; past cash/savings belong in Cash in Hand and Owner's Capital.`,
        mathExplanationNp: `अमान्य आम्दानी/खर्च ओपनिङ: ${fmt(totalBadOpening)} | सुरक्षित स्थानान्तरण: +${fmt(totalBadOpening)} नगद (Dr) र +${fmt(totalBadOpening)} पुँजी (Cr)`,
        mathExplanationEn: `Invalid Nominal Opening = ${fmt(totalBadOpening)} | Safe Transfer = +${fmt(totalBadOpening)} to Cash in Hand & Owner's Capital.`,
        solutionStepsNp: [
          "📌 विधि १: १-क्लिक सुरक्षित स्थानान्तरण (Safe Move - Recommended):",
          "• तलको 'सुरक्षित सार्नुहोस् (Safe Move)' बटन थिच्नुहोस्।",
          `• यो रकम (${fmt(totalBadOpening)}) तपाईंको नगद (Cash in Hand) र साहुको पुँजी (Capital) मा सुरक्षित रूपमा सर्नेछ र आम्दानी खाताको ओपनिङ ० हुनेछ।`,
          "📌 विधि २: Chart of Accounts बाट म्यानुअल समायोजन:",
          "• Accounting ➔ Chart of Accounts मा जानुहोस्।",
          `• आम्दानी खाताहरूको ओपनिङ ब्यालेन्सलाई '० (Zero)' बनाउनुहोस् र यो रकमलाई 'Cash in Hand' र 'Capital Account' मा थपिदिनुहोस्।`
        ],
        solutionStepsEn: [
          "📌 Method 1: 1-Click Safe Move (Recommended):",
          "• Click the 'Safe Move & Fix' button below.",
          `• Transfers ${fmt(totalBadOpening)} to Cash in Hand and Owner's Capital, resetting income opening to 0.`,
          "📌 Method 2: Manual Adjustment via Chart of Accounts:",
          "• Go to Accounting ➔ Chart of Accounts.",
          `• Reset income opening balances to 0 and add ${fmt(totalBadOpening)} to Cash in Hand and Owner's Capital.`
        ],
        fixActionLabelNp: `यो रकमलाई Cash in Hand र साहुको पुँजीमा सार्नुहोस् (Safe Move)`,
        fixActionLabelEn: `Safe Move ${fmt(totalBadOpening)} to Cash & Capital`,
        fixAction: async () => {
          if (!user) return;
          const batch = writeBatch(db);

          // 1. Reset bad income/expense accounts opening balance to 0
          badIncomeExpenseAccounts.forEach(acc => {
            batch.update(doc(db, "accounts", acc.id), { opening_balance: 0 });
          });

          // 2. Add to Cash in Hand account
          const cashAcc = accounts.find(a => a.group === "cash") || accounts.find(a => a.name.toLowerCase().includes("cash") || a.name.includes("नगद"));
          if (cashAcc) {
            const curCashOp = Number(cashAcc.opening_balance || 0);
            batch.update(doc(db, "accounts", cashAcc.id), { opening_balance: curCashOp + totalBadIncomeOpening });
          } else {
            const newCashRef = doc(collection(db, "accounts"));
            batch.set(newCashRef, {
              id: newCashRef.id,
              user_id: user.uid,
              name: "Cash in Hand (नगद मौज्दात)",
              type: "asset",
              group: "cash",
              opening_balance: totalBadIncomeOpening,
              created_at: new Date().toISOString()
            });
          }

          // 3. Add to Capital account
          const capAcc = capitalAccounts[0] || accounts.find(a => a.group === "capital") || accounts.find(a => a.name.toLowerCase().includes("capital") || a.name.includes("पुँजी"));
          if (capAcc) {
            const curCapOp = Number(capAcc.opening_balance || 0);
            batch.update(doc(db, "accounts", capAcc.id), { opening_balance: curCapOp + totalBadIncomeOpening });
          } else {
            const newCapRef = doc(collection(db, "accounts"));
            batch.set(newCapRef, {
              id: newCapRef.id,
              user_id: user.uid,
              name: "Capital Account (साहुको पुँजी)",
              type: "equity",
              group: "capital",
              opening_balance: totalBadIncomeOpening,
              created_at: new Date().toISOString()
            });
          }

          await batch.commit();
          toast.success(lang === "NEP" 
            ? `🎉 सफलतापूर्वक रु. ${fmt(totalBadIncomeOpening)} नगद मौज्दात र साहुको पुँजीमा सारियो!` 
            : `Successfully moved ${fmt(totalBadIncomeOpening)} to Cash and Capital!`);
          onFixed?.();
        }
      });
    }

    // ----------------------------------------------------
    // CHECK 4: Unbalanced Custom Vouchers (असन्तुलित भौचर)
    // ----------------------------------------------------
    let unbalancedVoucherSum = 0;
    vouchers.forEach((v: any) => {
      const impacts = getVoucherAccountImpacts(v);
      const totalDr = impacts.reduce((s, i) => s + i.debit, 0);
      const totalCr = impacts.reduce((s, i) => s + i.credit, 0);
      const diff = Math.abs(totalDr - totalCr);
      if (diff > 0.01) {
        unbalancedVoucherSum += diff;
      }
    });

    if (unbalancedVoucherSum > 0.5) {
      explainedDifference += unbalancedVoucherSum;
      list.push({
        id: "unbalanced_voucher",
        type: "unbalanced_voucher",
        titleNp: "असन्तुलित जर्नल/भौचर प्रविष्टि (Unbalanced Vouchers)",
        titleEn: "Unbalanced Voucher Entries",
        confidence: "high",
        amount: unbalancedVoucherSum,
        reasonNp: `केही भौचरहरूमा डेबिट र क्रेडिट रकम बराबर नभई कुल ${fmt(unbalancedVoucherSum)} को असन्तुलन भेटिएको छ।`,
        reasonEn: `Some vouchers have mismatch between total Debits and Credits with a discrepancy of ${fmt(unbalancedVoucherSum)}.`,
        mathExplanationNp: `भौचर असन्तुलन: ${fmt(unbalancedVoucherSum)} | दोहोरो लेखा प्रणाली अनुसार डेबिट = क्रेडिट हुनुपर्छ`,
        mathExplanationEn: `Voucher Discrepancy = ${fmt(unbalancedVoucherSum)} | Debits must equal Credits.`,
        solutionStepsNp: [
          "• Accounting ➔ Vouchers मा जानुहोस्।",
          "• Daybook / Vouchers सूचीमा गएर असन्तुलित भौचरहरू एडिट गर्नुहोस्।",
          "• डेबिट र क्रेडिट दुवै तर्फ बराबर रकम भएको सुनिश्चित गरी Save गर्नुहोस्।"
        ],
        solutionStepsEn: [
          "• Go to Accounting ➔ Vouchers.",
          "• Open the Daybook and locate unbalanced vouchers.",
          "• Ensure total Debits equal total Credits and Save."
        ],
        fixActionLabelNp: `📋 Vouchers सूची खोली मिलाउनुहोस्`,
        fixActionLabelEn: `📋 Open Vouchers to Edit`,
        fixAction: async () => {
          onClose();
        }
      });
    }

    // ----------------------------------------------------
    // CHECK 4: Remaining General Difference / Capital Discrepancy
    // ----------------------------------------------------
    const unexplainedDiff = Math.abs(difference - explainedDifference);
    if (list.length === 0 || unexplainedDiff > 1) {
      const amt = list.length === 0 ? difference : unexplainedDiff;
      const isDebitHigher = totalDebits > totalCredits;
      list.push({
        id: "general_difference",
        type: "general_difference",
        titleNp: list.length === 0 ? "सन्तुलन समायोजन (Trial Balance Difference)" : "बाँकी फरक रकम समायोजन (Remaining Difference)",
        titleEn: list.length === 0 ? "Trial Balance Difference" : "Remaining Variance Adjustment",
        confidence: "medium",
        amount: amt,
        reasonNp: isDebitHigher
          ? `डेबिट तर्फको जोड (${fmt(totalDebits)}) क्रेडिट (${fmt(totalCredits)}) भन्दा ${fmt(amt)} धेरै छ। यसलाई साहुको पुँजी (Capital) मा क्रेडिट गरी मिलाउन सकिन्छ।`
          : `क्रेडिट तर्फको जोड (${fmt(totalCredits)}) डेबिट (${fmt(totalDebits)}) भन्दा ${fmt(amt)} धेरै छ। यसलाई सम्पत्ति वा खर्चमा समायोजन गरी मिलाउन सकिन्छ।`,
        reasonEn: isDebitHigher
          ? `Debits exceed Credits by ${fmt(amt)}. Can be resolved by crediting Capital Account.`
          : `Credits exceed Debits by ${fmt(amt)}. Can be resolved by adjusting Asset/Expense.`,
        mathExplanationNp: `बाँकी फरक: ${fmt(amt)} | आवश्यक समायोजन: ${isDebitHigher ? "Credit" : "Debit"} ${fmt(amt)}`,
        mathExplanationEn: `Remaining Variance = ${fmt(amt)} | Required Action = ${isDebitHigher ? "Credit" : "Debit"} ${fmt(amt)}`,
        solutionStepsNp: [
          "📌 विधि १: Chart of Accounts (ओपनिङ मौज्दात समायोजन - Quick Setup):",
          "• Accounting ➔ Chart of Accounts मा जानुहोस्।",
          `• Capital Account (साहुको पुँजी) लाई Edit गरी Opening Balance मा ${fmt(amt)} थपिदिनुहोस्।`,
          "📌 विधि २: Journal Voucher (जर्नल भौचर प्रविष्टि):",
          "• Accounting ➔ Vouchers ➔ New Voucher मा जानुहोस्।",
          "• Voucher Type 'JOURNAL' छानी समायोजन प्रविष्टि गर्नुहोस्।",
          `• ${isDebitHigher ? `डेबिट (Dr): Suspense / Cash / Bank (${fmt(amt)})` : `डेबिट (Dr): Owner's Capital (${fmt(amt)})`}`,
          `• ${isDebitHigher ? `क्रेडिट (Cr): Owner's Capital (साहुको पुँजी) (${fmt(amt)})` : `क्रेडिट (Cr): Suspense / Cash / Bank (${fmt(amt)})`}`
        ],
        solutionStepsEn: [
          "📌 Method 1: Chart of Accounts Opening Balance (Quick Setup):",
          "• Go to Accounting ➔ Chart of Accounts.",
          `• Edit Capital Account and add ${fmt(amt)} to Opening Balance.`,
          "📌 Method 2: Journal Voucher Entry:",
          "• Go to Accounting ➔ Vouchers ➔ New Voucher.",
          "• Select Voucher Type: 'JOURNAL'.",
          `• ${isDebitHigher ? `Debit (Dr): Suspense / Cash / Bank (${fmt(amt)})` : `Debit (Dr): Owner's Capital (${fmt(amt)})`}`,
          `• ${isDebitHigher ? `Credit (Cr): Owner's Capital (${fmt(amt)})` : `Credit (Cr): Suspense / Cash / Bank (${fmt(amt)})`}`
        ],
        fixActionLabelNp: `साहुको पुँजी खातामा ${fmt(amt)} समायोजन गर्नुहोस्`,
        fixActionLabelEn: `Adjust ${fmt(amt)} in Capital Account`,
        fixAction: async () => {
          if (!user) return;
          const capAcc = capitalAccounts[0];
          if (capAcc) {
            const currentOp = Number(capAcc.opening_balance || 0);
            await updateDoc(doc(db, "accounts", capAcc.id), {
              opening_balance: currentOp + (isDebitHigher ? amt : -amt)
            });
          } else {
            const ref = doc(collection(db, "accounts"));
            await setDoc(ref, {
              id: ref.id,
              user_id: user.uid,
              name: "Capital Account (साहुको पुँजी)",
              type: "equity",
              group: "capital",
              opening_balance: amt,
              created_at: new Date().toISOString()
            });
          }
        }
      });
    }

    return list;
  }, [isOpen, difference, totalDebits, totalCredits, purchasesDocs, salesDocs, productDocs, accounts, vouchers, user]);

  const handleApplyFix = async (item: DiagnosisItem) => {
    setApplyingFixId(item.id);
    try {
      await item.fixAction();
      toast.success(
        lang === "NEP"
          ? `✓ '${item.titleNp}' सफलतापूर्वक समायोजन भयो!`
          : `✓ '${item.titleEn}' successfully adjusted!`
      );
      if (onFixed) onFixed();
    } catch (err: any) {
      console.error("Helper fix error:", err);
      toast.error(err.message || "समाधान लागू गर्न सकिएन");
    } finally {
      setApplyingFixId(null);
    }
  };

  // One-click Fix All
  const handleFixAll = async () => {
    setApplyingFixId("all");
    try {
      for (const item of diagnosisList) {
        if (item.type !== "unbalanced_voucher") {
          await item.fixAction();
        }
      }
      toast.success(
        lang === "NEP"
          ? "✓ सबै समस्याहरू सफलतापूर्वक समाधान भए! ट्रायल ब्यालेन्स पूर्ण सन्तुलित भएको छ।"
          : "✓ All issues successfully resolved! Trial Balance is 100% balanced."
      );
      if (onFixed) onFixed();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "समाधान गर्न सकिएन");
    } finally {
      setApplyingFixId(null);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-2xl shadow-2xl border border-border/80">
        <DialogHeader className="space-y-1.5 pb-3 border-b border-border/60">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-amber-500/20 to-primary/20 border border-amber-500/40 flex items-center justify-center text-amber-500 shadow-xs">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
                  <span>
                    {lang === "NEP"
                      ? "ट्रायल ब्यालेन्स फरक अडिट तथा समाधान सहायक"
                      : "Trial Balance Difference Audit & Fix Assistant"}
                  </span>
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  {lang === "NEP"
                    ? `${diagnosisList.length} वटा सम्भावित कारणहरू फेला परे (Multi-Issue Forensic Audit)`
                    : `${diagnosisList.length} detected discrepancy factor(s)`}
                </DialogDescription>
              </div>
            </div>
            <Badge variant="destructive" className="font-mono text-xs px-2.5 py-1">
              Diff: {fmt(difference)}
            </Badge>
          </div>
        </DialogHeader>

        {/* Global Fix All Banner if multiple causes found */}
        {diagnosisList.length > 1 && (
          <div className="p-3 rounded-xl bg-gradient-to-r from-amber-500/10 via-primary/10 to-emerald-500/10 border border-amber-500/30 flex items-center justify-between gap-2 flex-wrap mt-1">
            <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-500 shrink-0" />
              <span>
                {lang === "NEP"
                  ? `कुल ${diagnosisList.length} वटा कारणहरूबाट फरक आएको छ।`
                  : `Variance is composed of ${diagnosisList.length} separate items.`}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleFixAll}
              disabled={!!applyingFixId}
              className="h-8 px-3 text-xs font-bold gap-1.5 text-white bg-gradient-to-r from-amber-600 to-primary hover:from-amber-700 hover:to-primary/90 rounded-lg shadow-sm cursor-pointer"
            >
              {applyingFixId === "all" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{lang === "NEP" ? "मिलाउँदैछ..." : "Fixing..."}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{lang === "NEP" ? "सबै एकैपटक मिलाउनुहोस् (Fix All)" : "Fix All Issues"}</span>
                </>
              )}
            </Button>
          </div>
        )}

        {/* Mode Toggle */}
        <div className="flex items-center gap-1.5 bg-muted/60 p-1 rounded-xl border border-border/60 mt-1">
          <button
            type="button"
            onClick={() => setActiveTab("auto")}
            className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "auto"
                ? "bg-background text-primary shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{lang === "NEP" ? "स्वचालित समाधान (Auto Fix)" : "Auto Diagnostic & Fix"}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("manual")}
            className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "manual"
                ? "bg-background text-primary shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>{lang === "NEP" ? "सिकाउने गाइड (Step-by-Step Guide)" : "Student Step-by-Step Guide"}</span>
          </button>
        </div>

        {/* Diagnoses Content */}
        <div className="space-y-4 pt-1">
          {diagnosisList.map((item, idx) => (
            <Card
              key={item.id + idx}
              className="p-4 rounded-xl border-2 border-amber-500/30 bg-gradient-to-br from-amber-500/5 via-card to-card space-y-3.5 shadow-sm"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                      #{idx + 1}
                    </span>
                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 font-semibold text-[10.5px]">
                      {item.confidence === "high"
                        ? (lang === "NEP" ? "🎯 निश्चित कारण" : "High Confidence")
                        : (lang === "NEP" ? "🔍 सम्भावित कारण" : "Probable Cause")}
                    </Badge>
                    <span className="text-xs font-bold text-foreground">
                      {lang === "NEP" ? item.titleNp : item.titleEn}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {lang === "NEP" ? item.reasonNp : item.reasonEn}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] text-muted-foreground font-medium">{lang === "NEP" ? "रकम" : "Amount"}</div>
                  <div className="text-sm font-bold font-mono text-destructive">{fmt(item.amount)}</div>
                </div>
              </div>

              {/* Math Breakdown Box */}
              <div className="p-2.5 rounded-lg bg-muted/60 border border-border/70 text-[11.5px] font-mono text-foreground flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-primary shrink-0" />
                <span>{lang === "NEP" ? item.mathExplanationNp : item.mathExplanationEn}</span>
              </div>

              {/* Tab: Auto Fix Mode */}
              {activeTab === "auto" && (
                <div className="pt-2 border-t border-border/60 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>{lang === "NEP" ? "सुरक्षित लेखा प्रविष्टि (Safe Audit Trail)" : "Safe Accounting Adjustment"}</span>
                  </div>
                  <Button
                    type="button"
                    onClick={() => handleApplyFix(item)}
                    disabled={!!applyingFixId}
                    className="h-9 px-4 text-xs font-bold gap-2 text-white bg-gradient-to-r from-amber-600 to-primary hover:from-amber-700 hover:to-primary/90 rounded-xl shadow-md cursor-pointer transition-all active:scale-95"
                  >
                    {applyingFixId === item.id ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>{lang === "NEP" ? "मिलाउँदैछ..." : "Applying..."}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>{lang === "NEP" ? item.fixActionLabelNp : item.fixActionLabelEn}</span>
                      </>
                    )}
                  </Button>
                </div>
              )}

              {/* Tab: Manual Steps for Students */}
              {activeTab === "manual" && (
                <div className="pt-3 border-t border-border/60 space-y-3">
                  <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <BookOpen className="h-4 w-4 text-primary shrink-0" />
                    <span>
                      {lang === "NEP"
                        ? "विद्यार्थी तथा प्रयोगकर्ताका लागि चरणबद्ध इन्ट्री गाइड (Step-by-Step Guide):"
                        : "Step-by-Step Manual Process Guide for Students:"}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {(lang === "NEP" ? item.solutionStepsNp : item.solutionStepsEn).map((step, sIdx) => {
                      const isHeader = step.startsWith("📌");
                      const isBullet = step.startsWith("•");
                      const isDr = step.includes("डेबिट (Dr):") || step.includes("Debit (Dr):");
                      const isCr = step.includes("क्रेडिट (Cr):") || step.includes("Credit (Cr):");

                      if (isHeader) {
                        return (
                          <div
                            key={sIdx}
                            className="font-bold text-[12px] text-primary pt-3 pb-1 flex items-center gap-1.5 border-b border-border/40"
                          >
                            <span>{step}</span>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={sIdx}
                          className={`flex items-start gap-2.5 px-3 py-1.5 leading-relaxed rounded-lg transition-colors ${
                            isDr
                              ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 font-semibold my-1 border border-emerald-500/25"
                              : isCr
                              ? "bg-blue-500/10 text-blue-800 dark:text-blue-300 font-semibold my-1 border border-blue-500/25"
                              : "text-muted-foreground bg-muted/30"
                          }`}
                        >
                          <span className="shrink-0 text-primary font-bold">
                            {isBullet ? "•" : `${sIdx + 1}.`}
                          </span>
                          <span className={isDr || isCr ? "font-semibold text-foreground" : "text-foreground/90 font-medium"}>
                            {step.replace(/^[•📌]\s*/, "")}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
