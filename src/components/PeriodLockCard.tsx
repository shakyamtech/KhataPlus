import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getShopInfo } from "@/lib/shop";
import { formatNepaliDate } from "@/lib/fiscalYear";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Lock, Unlock, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

export const PeriodLockCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [lockedUntil, setLockedUntil] = useState<string>("");
  const [savedLock, setSavedLock] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const load = async () => {
      const shop = await getShopInfo();
      if (shop.books_locked_until) {
        setSavedLock(shop.books_locked_until);
        setLockedUntil(shop.books_locked_until.slice(0, 10));
      }
    };
    load();
  }, [user]);

  const handleLock = async () => {
    if (!user) return;
    if (!lockedUntil) {
      return toast.error(lang === "NEP" ? "लक गर्ने अन्तिम मिति छान्नुहोस्" : "Please choose a lock date");
    }
    setSaving(true);
    try {
      await setDoc(doc(db, "profiles", user.uid), { books_locked_until: lockedUntil }, { merge: true });
      setSavedLock(lockedUntil);
      toast.success(lang === "NEP" ? `${lockedUntil} सम्मको हिसाब लक भयो!` : `Books locked up to ${lockedUntil}!`);
    } catch (e: any) {
      toast.error(e?.message || "Failed to update period lock");
    } finally {
      setSaving(false);
    }
  };

  const handleUnlock = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await setDoc(doc(db, "profiles", user.uid), { books_locked_until: null }, { merge: true });
      setSavedLock(null);
      setLockedUntil("");
      toast.success(lang === "NEP" ? "Period Lock खोलियो" : "Period lock removed");
    } catch (e: any) {
      toast.error(e?.message || "Failed to unlock period");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            {savedLock ? <Lock className="h-4 w-4 text-amber-600 dark:text-amber-400" /> : <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
            {lang === "NEP" ? "आर्थिक वर्ष / अवधि लक (Year-End Period Lock)" : "Year-End Period Lock"}
          </h3>
          <p className="text-xs text-muted-foreground max-w-xl">
            {lang === "NEP"
              ? "अडिट सकिएपछि तोकिएको मिति सम्मको POS बिक्री, खरिद र Cashbook मा नयाँ/पुरानो मितिको परिवर्तन रोक्न यहाँबाट ताल्चा लगाउनुहोस्।"
              : "Lock completed fiscal periods to prevent accidental backdated POS sales, purchases, or cashbook edits after audit."}
          </p>
          {savedLock && (
            <div className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
              <Lock className="h-3 w-3" />
              {lang === "NEP"
                ? `हाल लक छ: ${formatNepaliDate(new Date(`${savedLock}T12:00:00`)) || savedLock} (${savedLock} सम्म)`
                : `Currently locked through ${savedLock} (${formatNepaliDate(new Date(`${savedLock}T12:00:00`))} BS)`}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-[11px]">{lang === "NEP" ? "लक गर्ने मिति सम्म" : "Lock Books Through"}</Label>
            <Input
              type="date"
              value={lockedUntil}
              onChange={e => setLockedUntil(e.target.value)}
              className="h-9 w-40 text-xs"
            />
          </div>
          <Button size="sm" onClick={handleLock} disabled={saving || !lockedUntil} className="h-9 gap-1.5">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
            {lang === "NEP" ? "लक गर्नुहोस्" : "Lock"}
          </Button>
          {savedLock && (
            <Button size="sm" variant="outline" onClick={handleUnlock} disabled={saving} className="h-9 gap-1.5">
              <Unlock className="h-3.5 w-3.5" />
              {lang === "NEP" ? "खोल्नुहोस्" : "Unlock"}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};
