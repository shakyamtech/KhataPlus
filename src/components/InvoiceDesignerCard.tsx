import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getShopInfo } from "@/lib/shop";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Palette, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";

const COLOR_SWATCHES = [
  { name: "Classic Black", value: "#111827" },
  { name: "Royal Navy", value: "#0f2b66" },
  { name: "Emerald", value: "#047857" },
  { name: "Crimson", value: "#b91c1c" },
  { name: "Slate Blue", value: "#1d4ed8" },
  { name: "Amber", value: "#b45309" }
];

const DEFAULT_FOOTER_NOTE = "Goods once sold will not be taken back. Thank you for your business!";

export const InvoiceDesignerCard = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [shopName, setShopName] = useState("My Shop");
  const [shopAddress, setShopAddress] = useState("Kathmandu, Nepal");
  const [shopPan, setShopPan] = useState("123456789");
  const [shopLogo, setShopLogo] = useState<string | null>(null);
  const [accentColor, setAccentColor] = useState("#0f2b66");
  const [layout, setLayout] = useState<"classic" | "modern" | "minimal">("classic");
  const [showLogo, setShowLogo] = useState(true);
  const [footerNote, setFooterNote] = useState(DEFAULT_FOOTER_NOTE);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const load = async () => {
      const shop = await getShopInfo();
      if (shop.name) setShopName(shop.name);
      if (shop.address) setShopAddress(shop.address);
      if (shop.pan) setShopPan(shop.pan);
      if (shop.logo) setShopLogo(shop.logo);
      if (shop.invoice_accent_color) setAccentColor(shop.invoice_accent_color);
      if (shop.invoice_layout) setLayout(shop.invoice_layout);
      setShowLogo(shop.invoice_show_logo !== false);
      setFooterNote(shop.invoice_footer_note || DEFAULT_FOOTER_NOTE);
    };
    load();
  }, [user]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, "profiles", user.uid),
        {
          invoice_accent_color: accentColor,
          invoice_layout: layout,
          invoice_show_logo: showLogo,
          invoice_footer_note: footerNote.trim() || null
        },
        { merge: true }
      );
      toast.success(lang === "NEP" ? "बिल डिजाइन सेभ भयो!" : "Invoice design saved!");
    } catch (e: any) {
      toast.error(e?.message || "Failed to save invoice design");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5 space-y-4 shadow-card border border-border/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base text-foreground flex items-center gap-2">
            <Palette className="h-4 w-4 text-primary" />
            {lang === "NEP" ? "बिल डिजाइनर (Invoice Designer)" : "Invoice Designer"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {lang === "NEP"
              ? "A4 Tax Invoice र Receipt को मुख्य रङ र तलको सन्देश (Footer Note) लाई Live Preview सहित छान्नुहोस्।"
              : "Customize your invoice accent color and footer note with a live preview."}
          </p>
        </div>
        <Button size="sm" onClick={handleSave} disabled={saving} className="h-9 gap-1.5 shrink-0">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {lang === "NEP" ? "डिजाइन सेभ" : "Save Design"}
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">{lang === "NEP" ? "बिल ढाँचा (Layout Style)" : "Layout Style"}</Label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { key: "classic", label: "Classic" },
                { key: "modern", label: "Modern Band" },
                { key: "minimal", label: "Minimal" }
              ] as const).map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setLayout(opt.key)}
                  className={`h-8 rounded-md border text-[11px] font-semibold transition-all ${
                    layout === opt.key ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={showLogo}
              onChange={e => setShowLogo(e.target.checked)}
              className="accent-primary h-4 w-4"
            />
            <span>{lang === "NEP" ? "बिलमा पसलको Logo देखाउनुहोस्" : "Show uploaded Shop Logo on bills"}</span>
          </label>

          <div className="space-y-1.5">
            <Label className="text-xs">{lang === "NEP" ? "मुख्य रङ (Accent Color)" : "Accent Color"}</Label>
            <div className="flex items-center gap-2 flex-wrap">
              {COLOR_SWATCHES.map(sw => (
                <button
                  key={sw.value}
                  type="button"
                  title={sw.name}
                  onClick={() => setAccentColor(sw.value)}
                  className={`h-7 w-7 rounded-full border-2 transition-transform ${
                    accentColor === sw.value ? "scale-110 ring-2 ring-primary ring-offset-2 border-white" : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: sw.value }}
                />
              ))}
              <Input
                type="color"
                value={accentColor}
                onChange={e => setAccentColor(e.target.value)}
                className="h-8 w-12 p-0.5 cursor-pointer"
                title="Custom Color"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{lang === "NEP" ? "बिलको तलको सन्देश (Custom Footer Note)" : "Custom Footer Note"}</Label>
            <Input
              value={footerNote}
              onChange={e => setFooterNote(e.target.value)}
              placeholder="e.g. Goods once sold cannot be returned. Thank you!"
              className="h-9 text-xs"
            />
          </div>
        </div>

        {/* Live Preview */}
        <div className="rounded-xl border bg-white text-slate-900 p-4 shadow-sm text-[11px] space-y-2.5">
          {layout === "modern" ? (
            <div className="flex items-center justify-between rounded-lg p-3 text-white" style={{ backgroundColor: accentColor }}>
              <div className="flex items-center gap-2.5">
                {showLogo && shopLogo && (
                  <img src={shopLogo} alt="Logo" className="h-9 w-9 object-contain rounded bg-white p-0.5" />
                )}
                <div>
                  <div className="font-bold text-sm leading-tight">{shopName}</div>
                  <div className="text-[10px] opacity-90">{shopAddress}</div>
                  <div className="text-[10px] opacity-90">VAT No: <strong>{shopPan}</strong></div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-wide">Tax Invoice</div>
                <div className="text-[9px] opacity-75">LIVE PREVIEW</div>
              </div>
            </div>
          ) : layout === "minimal" ? (
            <div className="flex items-start justify-between border-l-4 pl-2.5 pb-1" style={{ borderColor: accentColor }}>
              <div>
                <div className="font-bold text-sm" style={{ color: accentColor }}>{shopName}</div>
                <div className="text-[10px] text-slate-500">{shopAddress}</div>
                <div className="text-[10px] text-slate-600">VAT No: <strong>{shopPan}</strong></div>
              </div>
              <div className="flex flex-col items-end gap-1">
                {showLogo && shopLogo && <img src={shopLogo} alt="Logo" className="h-8 w-8 object-contain rounded" />}
                <div className="text-[9px] font-bold uppercase" style={{ color: accentColor }}>Tax Invoice</div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center border-b-2 pb-2" style={{ borderColor: accentColor }}>
              {showLogo && shopLogo && <img src={shopLogo} alt="Logo" className="h-9 w-9 object-contain rounded mb-1" />}
              <div className="font-bold text-sm" style={{ color: accentColor }}>{shopName}</div>
              <div className="text-[10px] text-slate-500">{shopAddress}</div>
              <div className="text-[10px] text-slate-600">VAT No: <strong>{shopPan}</strong> · <span className="font-bold uppercase" style={{ color: accentColor }}>Tax Invoice</span></div>
            </div>
          )}

          <div className="border rounded overflow-hidden">
            <div className="grid grid-cols-4 px-2 py-1 text-[9.5px] font-bold text-white" style={{ backgroundColor: accentColor }}>
              <div className="col-span-2">Item</div>
              <div className="text-right">Qty</div>
              <div className="text-right">Total</div>
            </div>
            <div className="grid grid-cols-4 px-2 py-1.5 border-b text-[10px]">
              <div className="col-span-2">Sample Product A</div>
              <div className="text-right">2</div>
              <div className="text-right font-mono">Rs. 2,000</div>
            </div>
            <div className="grid grid-cols-4 px-2 py-1 text-[10px] font-bold bg-slate-50">
              <div className="col-span-3 text-right">Net Total (Incl. VAT):</div>
              <div className="text-right font-mono" style={{ color: accentColor }}>Rs. 2,260</div>
            </div>
          </div>

          {footerNote.trim() && (
            <div className="text-center text-[10px] italic text-slate-600 border-t border-dashed pt-1.5">
              {footerNote}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};
