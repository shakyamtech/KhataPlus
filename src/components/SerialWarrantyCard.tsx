import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Shield, Plus, Trash2, Search, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";

type SerialUnit = {
  id: string;
  user_id: string;
  serial_no: string;
  product_name: string;
  supplier_name?: string;
  customer_name?: string;
  sale_date: string;
  warranty_months: number;
  created_at: string;
};

function addMonths(dateStr: string, months: number): string {
  try {
    const d = new Date(`${dateStr}T12:00:00`);
    if (isNaN(d.getTime())) return dateStr;
    d.setMonth(d.getMonth() + Math.max(0, months));
    return d.toISOString().slice(0, 10);
  } catch {
    return dateStr;
  }
}

export const SerialWarrantyCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [units, setUnits] = useState<SerialUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  const [serialNo, setSerialNo] = useState("");
  const [productName, setProductName] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [saleDate, setSaleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [warrantyMonths, setWarrantyMonths] = useState("12");

  const loadUnits = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, "serial_units"), where("user_id", "==", user.uid)));
      const list = snap.docs
        .map(d => ({ id: d.id, ...d.data() as any } as SerialUnit))
        .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
      setUnits(list);
    } catch (e: any) {
      toast.error(e?.message || "Failed to load serial register");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUnits();
  }, [user]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanSerial = serialNo.trim();
    if (!cleanSerial || !productName.trim()) {
      return toast.error(lang === "NEP" ? "Serial/IMEI नम्बर र सामानको नाम भर्नुहोस्" : "Enter Serial/IMEI number and product name");
    }
    if (units.some(u => u.serial_no.toLowerCase() === cleanSerial.toLowerCase())) {
      return toast.error(lang === "NEP" ? "यो Serial/IMEI नम्बर पहिले नै दर्ता छ!" : "This Serial/IMEI number is already registered!");
    }
    setSaving(true);
    try {
      const ref = doc(collection(db, "serial_units"));
      await setDoc(ref, {
        id: ref.id,
        user_id: user.uid,
        serial_no: cleanSerial,
        product_name: productName.trim(),
        supplier_name: supplierName.trim(),
        customer_name: customerName.trim(),
        sale_date: saleDate,
        warranty_months: Math.max(0, Number(warrantyMonths || 0)),
        created_at: new Date().toISOString()
      });
      setSerialNo("");
      setProductName("");
      setCustomerName("");
      setSupplierName("");
      toast.success(lang === "NEP" ? "Serial/IMEI दर्ता भयो!" : "Serial/IMEI registered!");
      loadUnits();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save serial unit");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, "serial_units", id));
      setUnits(prev => prev.filter(u => u.id !== id));
      toast.success(lang === "NEP" ? "हटाइयो" : "Deleted");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete");
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return units;
    return units.filter(
      u =>
        u.serial_no.toLowerCase().includes(q) ||
        u.product_name.toLowerCase().includes(q) ||
        (u.customer_name || "").toLowerCase().includes(q) ||
        (u.supplier_name || "").toLowerCase().includes(q)
    );
  }, [units, search]);

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "सिरियल नम्बर / IMEI र वारेन्टी रजिस्टर" : "Serial / IMEI & Warranty Register"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "मोबाइल, इलेक्ट्रोनिक्स वा उपकरणको Serial/IMEI स्क्यान/दर्ता गरी ग्राहक र वारेन्टी स्थिति तुरुन्तै जाँच गर्नुहोस्।"
              : "Track serial/IMEI numbers, customers, suppliers, and warranty expiry status (duplicate numbers blocked)."}
          </p>
        </div>
        <div className="relative w-full sm:w-56">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search IMEI / Serial..."
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 p-3 rounded-xl bg-muted/30 border">
        <div className="space-y-1">
          <Label className="text-[11px]">Serial / IMEI *</Label>
          <Input value={serialNo} onChange={e => setSerialNo(e.target.value)} placeholder="Scan / Type" className="h-8 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "सामान *" : "Product *"}</Label>
          <Input value={productName} onChange={e => setProductName(e.target.value)} placeholder="Phone / TV" className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "ग्राहक" : "Customer"}</Label>
          <Input value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Optional" className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "सप्लायर" : "Supplier"}</Label>
          <Input value={supplierName} onChange={e => setSupplierName(e.target.value)} placeholder="Optional" className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{lang === "NEP" ? "बिक्री मिति / महिना" : "Sale Date / Mo"}</Label>
          <div className="flex gap-1">
            <Input type="date" value={saleDate} onChange={e => setSaleDate(e.target.value)} className="h-8 text-[11px] flex-1 min-w-0" />
            <Input type="number" value={warrantyMonths} onChange={e => setWarrantyMonths(e.target.value)} className="h-8 text-xs w-14 font-mono" title="Warranty months" />
          </div>
        </div>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={saving} className="w-full h-8 text-xs gap-1">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            {lang === "NEP" ? "दर्ता" : "Add"}
          </Button>
        </div>
      </form>

      <div className="overflow-x-auto border rounded-xl">
        <table className="w-full text-xs">
          <thead className="bg-muted/70 border-b">
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-2 px-3">Serial / IMEI</th>
              <th className="py-2 px-3">Product</th>
              <th className="py-2 px-3">Customer</th>
              <th className="py-2 px-3">Supplier</th>
              <th className="py-2 px-3">Warranty End</th>
              <th className="py-2 px-3 text-right">Status</th>
              <th className="py-2 px-3 w-8"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr><td colSpan={7} className="py-5 text-center text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin inline mr-1.5" /> Loading...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="py-5 text-center text-muted-foreground">{lang === "NEP" ? "कुनै Serial/IMEI रेकर्ड छैन।" : "No serial/IMEI units found."}</td></tr>
            ) : filtered.map(u => {
              const end = addMonths(u.sale_date, u.warranty_months);
              const isActive = end >= todayStr;
              return (
                <tr key={u.id} className="hover:bg-muted/40">
                  <td className="py-2 px-3 font-mono font-semibold">{u.serial_no}</td>
                  <td className="py-2 px-3">{u.product_name}</td>
                  <td className="py-2 px-3 text-muted-foreground">{u.customer_name || "—"}</td>
                  <td className="py-2 px-3 text-muted-foreground">{u.supplier_name || "—"}</td>
                  <td className="py-2 px-3 font-mono whitespace-nowrap">{end} ({u.warranty_months}m)</td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    {isActive ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold">
                        <CheckCircle2 className="h-3 w-3" /> Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-400 text-[10px] font-bold">
                        <AlertTriangle className="h-3 w-3" /> Expired
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-center">
                    <button type="button" onClick={() => handleDelete(u.id)} className="text-rose-500 hover:text-rose-700 p-1">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
