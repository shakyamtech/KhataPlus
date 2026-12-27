import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getShopInfo, ShopInfo } from "@/lib/shop";
import { printSaleInvoice } from "@/lib/invoicePrinter";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Palette, Printer, RotateCcw, Save, Loader2, FileText, Receipt } from "lucide-react";
import { toast } from "sonner";

export type InvoiceLayoutKey = "classic" | "modern" | "minimal" | "boxed" | "stripe" | "corner";
export type InvoiceLogoSize = "small" | "medium" | "large";
export type InvoiceFontStyle = "sans" | "serif" | "mono";

const LAYOUTS: Array<{ key: InvoiceLayoutKey; label: string; desc: string }> = [
  { key: "classic", label: "Classic", desc: "Centered header" },
  { key: "modern", label: "Modern Band", desc: "Solid color banner" },
  { key: "minimal", label: "Minimal", desc: "Left accent bar" },
  { key: "boxed", label: "Clean Boxed", desc: "Double-bordered" },
  { key: "stripe", label: "Top Stripe", desc: "Bold top ribbon" },
  { key: "corner", label: "Executive", desc: "Split header badge" }
];

const COLOR_SWATCHES = [
  { name: "Royal Navy", value: "#0f2b66" },
  { name: "Classic Black", value: "#111827" },
  { name: "Emerald", value: "#047857" },
  { name: "Crimson", value: "#b91c1c" },
  { name: "Cobalt Blue", value: "#1d4ed8" },
  { name: "Amber", value: "#b45309" },
  { name: "Slate", value: "#334155" },
  { name: "Teal", value: "#0e7490" }
];

const LOGO_SIZE_PX: Record<InvoiceLogoSize, number> = {
  small: 36,
  medium: 52,
  large: 68
};

const FONT_CSS: Record<InvoiceFontStyle, string> = {
  sans: "system-ui, -apple-system, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'Courier New', monospace"
};

interface InvoiceDesignerStudioModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const DEFAULT_FOOTER_NOTE = "Goods once sold will not be taken back. Thank you for your business!";

export function InvoiceDesignerStudioModal({ open, onOpenChange }: InvoiceDesignerStudioModalProps) {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [previewMode, setPreviewMode] = useState<"a4" | "receipt">("a4");

  const [layout, setLayout] = useState<InvoiceLayoutKey>("classic");
  const [accentColor, setAccentColor] = useState("#0f2b66");
  const [showLogo, setShowLogo] = useState(true);
  const [logoSize, setLogoSize] = useState<InvoiceLogoSize>("medium");
  const [fontStyle, setFontStyle] = useState<InvoiceFontStyle>("sans");
  const [footerNote, setFooterNote] = useState(DEFAULT_FOOTER_NOTE);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const load = async () => {
      const info = await getShopInfo();
      setShop(info);
      setLayout((info.invoice_layout as InvoiceLayoutKey) || "classic");
      setAccentColor(info.invoice_accent_color || "#0f2b66");
      setShowLogo(info.invoice_show_logo !== false);
      setLogoSize((info.invoice_logo_size as InvoiceLogoSize) || "medium");
      setFontStyle((info.invoice_font_style as InvoiceFontStyle) || "sans");
      setFooterNote(info.invoice_footer_note || DEFAULT_FOOTER_NOTE);
    };
    load();
  }, [open, user]);

  const handleReset = () => {
    setLayout("classic");
    setAccentColor("#0f2b66");
    setShowLogo(true);
    setLogoSize("medium");
    setFontStyle("sans");
    setFooterNote(DEFAULT_FOOTER_NOTE);
    toast.info(lang === "NEP" ? "Default डिजाइन राखियो (Save गर्न नबिर्सनुहोस्)" : "Reset to defaults (click Save to apply)");
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, "profiles", user.uid),
        {
          invoice_layout: layout,
          invoice_accent_color: accentColor,
          invoice_show_logo: showLogo,
          invoice_logo_size: logoSize,
          invoice_font_style: fontStyle,
          invoice_footer_note: footerNote.trim() || null
        },
        { merge: true }
      );
      toast.success(lang === "NEP" ? "Invoice डिजाइन सफलतापूर्वक सेभ भयो!" : "Invoice design saved!");
    } catch (e: any) {
      toast.error(e?.message || "Failed to save invoice design");
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrint = () => {
    const previewShop = {
      name: shop?.name || "KhataPlus Demo Store",
      address: shop?.address || "Kathmandu, Nepal",
      phone: shop?.phone || "9800000000",
      pan: shop?.pan || "123456789",
      owner_name: shop?.owner_name || "Admin",
      is_vat_registered: previewMode === "a4" ? true : Boolean(shop?.is_vat_registered),
      logo: shop?.logo || null,
      invoice_layout: layout,
      invoice_accent_color: accentColor,
      invoice_show_logo: showLogo,
      invoice_logo_size: logoSize,
      invoice_font_style: fontStyle,
      invoice_footer_note: footerNote.trim() || null
    };

    printSaleInvoice({
      shop: previewShop,
      customer: { name: "Sample Customer", phone: "9841000000", pan: "987654321", address: "Lalitpur" },
      billNo: "TAX-0001",
      date: new Date(),
      paymentMode: "cash",
      items: [
        { product_name: "Sample Item A", qty: 2, unit: "pcs", price: 1000, total: 2000 },
        { product_name: "Sample Item B", qty: 1, unit: "pcs", price: 500, total: 500 }
      ],
      subtotal: 2500,
      discount: 0,
      taxableAmount: 2500,
      vatAmount: previewMode === "a4" ? 325 : 0,
      total: previewMode === "a4" ? 2825 : 2500,
      paidAmount: previewMode === "a4" ? 2825 : 2500,
      isVatInvoice: previewMode === "a4",
      invoiceType: previewMode === "a4" ? "tax_invoice" : "abbreviated"
    });
  };

  const shopName = shop?.name || "My Shop";
  const shopAddress = shop?.address || "Kathmandu, Nepal";
  const shopPhone = shop?.phone || "9800000000";
  const shopPan = shop?.pan || "123456789";
  const logoPx = LOGO_SIZE_PX[logoSize];
  const logoUrl = showLogo && shop?.logo ? shop.logo : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl w-[96vw] max-h-[92vh] flex flex-col p-0 overflow-hidden bg-background rounded-2xl shadow-2xl">
        {/* Header */}
        <DialogHeader className="px-5 py-3.5 border-b flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
              <Palette className="h-4.5 w-4.5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold leading-tight">
                {lang === "NEP" ? "Invoice Designer Studio" : "Invoice Designer Studio"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {lang === "NEP"
                  ? "Layout, रङ, Logo साइज, Font र Footer Live Preview सहित मिलाउनुहोस्।"
                  : "Customize invoice layout, brand color, logo size, typography, and footer with live preview."}
              </DialogDescription>
            </div>
          </div>
          <div className="flex items-center gap-1 bg-muted p-1 rounded-lg border mr-6">
            <button
              type="button"
              onClick={() => setPreviewMode("a4")}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                previewMode === "a4" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
              }`}
            >
              <FileText className="h-3.5 w-3.5" /> A4
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode("receipt")}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                previewMode === "receipt" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
              }`}
            >
              <Receipt className="h-3.5 w-3.5" /> 80mm
            </button>
          </div>
        </DialogHeader>

        {/* Body: 2-column Studio */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left Controls Panel */}
          <div className="lg:col-span-5 p-5 space-y-5 border-b lg:border-b-0 lg:border-r bg-muted/20 overflow-y-auto">
            {/* Layouts */}
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                1. Layout Template (6 Styles)
              </Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2">
                {LAYOUTS.map(l => (
                  <button
                    key={l.key}
                    type="button"
                    onClick={() => setLayout(l.key)}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      layout === l.key
                        ? "border-primary bg-primary/10 ring-1 ring-primary"
                        : "border-border bg-background hover:bg-muted/50"
                    }`}
                  >
                    <div className="text-xs font-bold">{l.label}</div>
                    <div className="text-[10px] text-muted-foreground">{l.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Color Picker */}
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                2. Brand Accent Color
              </Label>
              <div className="flex items-center gap-2 flex-wrap">
                {COLOR_SWATCHES.map(sw => (
                  <button
                    key={sw.value}
                    type="button"
                    title={sw.name}
                    onClick={() => setAccentColor(sw.value)}
                    className={`h-7 w-7 rounded-full border-2 transition-transform ${
                      accentColor === sw.value
                        ? "scale-110 ring-2 ring-primary ring-offset-2 border-white"
                        : "border-transparent hover:scale-105"
                    }`}
                    style={{ backgroundColor: sw.value }}
                  />
                ))}
                <Input
                  type="color"
                  value={accentColor}
                  onChange={e => setAccentColor(e.target.value)}
                  className="h-8 w-12 p-0.5 cursor-pointer"
                  title="Custom Hex Color"
                />
                <span className="text-[11px] font-mono text-muted-foreground uppercase">{accentColor}</span>
              </div>
            </div>

            {/* Logo */}
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                3. Shop Logo
              </Label>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={showLogo}
                  onChange={e => setShowLogo(e.target.checked)}
                  className="accent-primary h-4 w-4"
                />
                <span>{lang === "NEP" ? "बिलमा Logo देखाउनुहोस्" : "Show uploaded Shop Logo on bills"}</span>
              </label>
              {showLogo && (
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  {(["small", "medium", "large"] as InvoiceLogoSize[]).map(sz => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setLogoSize(sz)}
                      className={`h-8 rounded-lg border text-xs font-semibold capitalize ${
                        logoSize === sz ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted"
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              )}
              {!shop?.logo && (
                <p className="text-[10.5px] text-amber-600 dark:text-amber-400">
                  {lang === "NEP"
                    ? "पसलको Logo अपलोड गरिएको छैन — Shop Settings बाट Logo अपलोड गर्न सक्नुहुन्छ।"
                    : "No logo uploaded yet — upload one in Shop Settings."}
                </p>
              )}
            </div>

            {/* Font */}
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                4. Font Style
              </Label>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { key: "sans", label: "Sans-serif" },
                  { key: "serif", label: "Serif" },
                  { key: "mono", label: "Typewriter" }
                ] as const).map(f => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFontStyle(f.key)}
                    className={`h-8 rounded-lg border text-xs font-semibold ${
                      fontStyle === f.key ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted"
                    }`}
                    style={{ fontFamily: FONT_CSS[f.key] }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Footer Note */}
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                5. Custom Footer Message
              </Label>
              <Input
                value={footerNote}
                onChange={e => setFooterNote(e.target.value)}
                placeholder="e.g. Goods once sold cannot be returned."
                className="h-9 text-xs"
              />
            </div>
          </div>

          {/* Right Live Preview Panel */}
          <div className="lg:col-span-7 p-5 bg-slate-100 dark:bg-slate-900/60 flex items-start justify-center overflow-y-auto">
            {previewMode === "a4" ? (
              <div
                className="w-full max-w-[540px] bg-white text-slate-900 rounded-xl shadow-lg p-6 text-[11px] space-y-4 border"
                style={{ fontFamily: FONT_CSS[fontStyle] }}
              >
                {/* Header variants */}
                {layout === "modern" ? (
                  <div className="rounded-lg p-4 text-white flex items-center justify-between" style={{ backgroundColor: accentColor }}>
                    <div className="flex items-center gap-3">
                      {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: logoPx, width: logoPx }} className="object-contain rounded bg-white p-1" />}
                      <div>
                        <div className="font-bold text-base leading-tight">{shopName}</div>
                        <div className="text-[10px] opacity-90">{shopAddress}</div>
                        <div className="text-[10px] opacity-90">Phone: {shopPhone}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-bold uppercase tracking-wider">Tax Invoice</div>
                      <div className="text-[9.5px] opacity-80">Customer Copy</div>
                    </div>
                  </div>
                ) : layout === "minimal" ? (
                  <div className="border-l-4 pl-3 flex items-center justify-between" style={{ borderColor: accentColor }}>
                    <div>
                      <div className="font-bold text-base" style={{ color: accentColor }}>{shopName}</div>
                      <div className="text-[10px] text-slate-500">{shopAddress} · {shopPhone}</div>
                    </div>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: logoPx }} className="object-contain rounded" />}
                  </div>
                ) : layout === "boxed" ? (
                  <div className="border-2 rounded-lg p-3 flex items-center justify-between" style={{ borderColor: accentColor }}>
                    <div className="flex items-center gap-3">
                      {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: logoPx }} className="object-contain" />}
                      <div>
                        <div className="font-bold text-base" style={{ color: accentColor }}>{shopName}</div>
                        <div className="text-[10px] text-slate-600">{shopAddress} · Ph: {shopPhone}</div>
                      </div>
                    </div>
                    <div className="px-2.5 py-1 rounded text-[10px] font-bold text-white" style={{ backgroundColor: accentColor }}>TAX INVOICE</div>
                  </div>
                ) : layout === "stripe" ? (
                  <div className="border-t-8 pt-3 flex items-center justify-between" style={{ borderColor: accentColor }}>
                    <div>
                      <div className="font-bold text-base" style={{ color: accentColor }}>{shopName}</div>
                      <div className="text-[10px] text-slate-600">{shopAddress} · Phone: {shopPhone}</div>
                    </div>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: logoPx }} className="object-contain" />}
                  </div>
                ) : layout === "corner" ? (
                  <div className="flex items-start justify-between pb-3 border-b" style={{ borderColor: accentColor }}>
                    <div className="flex items-center gap-3">
                      {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: logoPx }} className="object-contain" />}
                      <div>
                        <div className="font-bold text-base" style={{ color: accentColor }}>{shopName}</div>
                        <div className="text-[10px] text-slate-600">{shopAddress}</div>
                      </div>
                    </div>
                    <div className="rounded-bl-xl px-3 py-1.5 text-white text-right" style={{ backgroundColor: accentColor }}>
                      <div className="text-[10px] font-bold uppercase">Tax Invoice</div>
                      <div className="text-[9px] opacity-85">VAT: {shopPan}</div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center border-b-2 pb-3" style={{ borderColor: accentColor }}>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: logoPx }} className="object-contain mx-auto mb-1.5" />}
                    <div className="font-bold text-base" style={{ color: accentColor }}>{shopName}</div>
                    <div className="text-[10px] text-slate-600">{shopAddress}</div>
                    <div className="text-[10px] text-slate-600">Phone: <strong>{shopPhone}</strong></div>
                  </div>
                )}

                <div className="flex items-center justify-between text-[10px] font-semibold">
                  <span>VAT No: <strong>{shopPan}</strong></span>
                  <span className="uppercase font-bold" style={{ color: accentColor }}>TAX INVOICE</span>
                  <span className="text-slate-500">Customer Copy</span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-[10px]">
                  <div className="border rounded p-2">
                    <div className="font-bold text-slate-500 uppercase text-[9px]">Customer</div>
                    <div className="font-semibold">Sample Customer</div>
                    <div>PAN: 987654321</div>
                  </div>
                  <div className="border rounded p-2 text-right">
                    <div>Bill No: <strong>TAX-0001</strong></div>
                    <div>Date (BS): <strong>2083/09/12</strong></div>
                    <div>Mode: <strong>Cash</strong></div>
                  </div>
                </div>

                <table className="w-full text-[10px] border rounded overflow-hidden">
                  <thead>
                    <tr className="text-white" style={{ backgroundColor: accentColor }}>
                      <th className="py-1.5 px-2 text-left">Item</th>
                      <th className="py-1.5 px-2 text-right">Qty</th>
                      <th className="py-1.5 px-2 text-right">Rate</th>
                      <th className="py-1.5 px-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    <tr>
                      <td className="py-1.5 px-2">Sample Item A</td>
                      <td className="py-1.5 px-2 text-right">2</td>
                      <td className="py-1.5 px-2 text-right">1,000.00</td>
                      <td className="py-1.5 px-2 text-right font-semibold">2,000.00</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-2">Sample Item B</td>
                      <td className="py-1.5 px-2 text-right">1</td>
                      <td className="py-1.5 px-2 text-right">500.00</td>
                      <td className="py-1.5 px-2 text-right font-semibold">500.00</td>
                    </tr>
                  </tbody>
                </table>

                <div className="flex justify-end">
                  <div className="w-52 space-y-1 text-[10px]">
                    <div className="flex justify-between"><span>Taxable Amount:</span><span>2,500.00</span></div>
                    <div className="flex justify-between"><span>VAT @13%:</span><span>325.00</span></div>
                    <div className="flex justify-between font-bold text-xs border-t pt-1" style={{ color: accentColor }}>
                      <span>Net Total:</span><span>Rs. 2,825.00</span>
                    </div>
                  </div>
                </div>

                {footerNote.trim() && (
                  <div className="text-center text-[10px] italic text-slate-600 border-t border-dashed pt-2">
                    {footerNote}
                  </div>
                )}
              </div>
            ) : (
              /* 80mm Thermal Receipt Live Preview */
              <div
                className="w-[300px] bg-white text-slate-900 rounded-xl shadow-lg p-4 text-[10.5px] space-y-2.5 border"
                style={{ fontFamily: FONT_CSS[fontStyle] }}
              >
                {layout === "modern" ? (
                  <div className="rounded-lg p-3 text-center text-white" style={{ backgroundColor: accentColor }}>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: Math.min(44, logoPx) }} className="object-contain mx-auto mb-1 bg-white rounded p-0.5" />}
                    <div className="font-bold text-sm">{shopName}</div>
                    <div className="text-[9.5px] opacity-90">{shopAddress}</div>
                    <div className="text-[9.5px] opacity-90">VAT No: <strong>{shopPan}</strong></div>
                    <div className="font-semibold text-[10px] mt-1">संक्षिप्त कर बिजक</div>
                  </div>
                ) : layout === "minimal" ? (
                  <div className="border-l-4 pl-2.5 text-left pb-1" style={{ borderColor: accentColor }}>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: Math.min(40, logoPx) }} className="object-contain mb-1" />}
                    <div className="font-bold text-sm" style={{ color: accentColor }}>{shopName}</div>
                    <div className="text-[9.5px] text-slate-600">{shopAddress}</div>
                    <div className="text-[9.5px] text-slate-600">VAT No: <strong>{shopPan}</strong></div>
                    <div className="font-semibold text-[10px] mt-1">संक्षिप्त कर बिजक</div>
                  </div>
                ) : layout === "boxed" ? (
                  <div className="text-center border-2 rounded-lg p-2.5" style={{ borderColor: accentColor }}>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: Math.min(44, logoPx) }} className="object-contain mx-auto mb-1" />}
                    <div className="font-bold text-sm" style={{ color: accentColor }}>{shopName}</div>
                    <div className="text-[9.5px] text-slate-600">{shopAddress}</div>
                    <div className="text-[9.5px] text-slate-600">VAT No: <strong>{shopPan}</strong></div>
                    <div className="font-semibold text-[10px] mt-1">संक्षिप्त कर बिजक</div>
                  </div>
                ) : layout === "stripe" ? (
                  <div className="text-center border-t-8 pt-2 pb-1 border-b border-dashed" style={{ borderTopColor: accentColor }}>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: Math.min(44, logoPx) }} className="object-contain mx-auto mb-1" />}
                    <div className="font-bold text-sm" style={{ color: accentColor }}>{shopName}</div>
                    <div className="text-[9.5px] text-slate-600">{shopAddress}</div>
                    <div className="text-[9.5px] text-slate-600">VAT No: <strong>{shopPan}</strong></div>
                    <div className="font-semibold text-[10px] mt-1">संक्षिप्त कर बिजक</div>
                  </div>
                ) : layout === "corner" ? (
                  <div className="text-center border-b-2 pb-2" style={{ borderColor: accentColor }}>
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: Math.min(44, logoPx) }} className="object-contain mx-auto mb-1" />}
                    <div className="font-bold text-sm" style={{ color: accentColor }}>{shopName}</div>
                    <div className="text-[9.5px] text-slate-600">{shopAddress}</div>
                    <div className="text-[9.5px] text-slate-600">VAT No: <strong>{shopPan}</strong></div>
                    <div className="inline-block px-2 py-0.5 rounded text-[9.5px] font-bold text-white mt-1.5" style={{ backgroundColor: accentColor }}>
                      संक्षिप्त कर बिजक
                    </div>
                  </div>
                ) : (
                  <div className="text-center border-b border-dashed pb-2">
                    {logoUrl && <img src={logoUrl} alt="Logo" style={{ height: Math.min(44, logoPx) }} className="object-contain mx-auto mb-1" />}
                    <div className="font-bold text-sm" style={{ color: accentColor }}>{shopName}</div>
                    <div className="text-[9.5px] text-slate-600">{shopAddress}</div>
                    <div className="text-[9.5px] text-slate-600">VAT No: <strong>{shopPan}</strong></div>
                    <div className="font-semibold text-[10px] mt-1">संक्षिप्त कर बिजक</div>
                  </div>
                )}
                <div className="flex justify-between text-[9.5px]">
                  <span>Bill: <strong>#ABB-0001</strong></span>
                  <span>2083/09/12 BS</span>
                </div>
                <div className="border-y border-dashed py-1.5 space-y-1 text-[10px]">
                  <div className="flex justify-between"><span>Sample Item A ×2</span><span>2,000</span></div>
                  <div className="flex justify-between"><span>Sample Item B ×1</span><span>500</span></div>
                </div>
                <div className="flex justify-between font-bold text-xs" style={{ color: accentColor }}>
                  <span>Grand Total</span><span>Rs. 2,500</span>
                </div>
                <div className="text-center text-[9px] text-slate-500 pt-1">
                  <div>Inclusive of 13% VAT (मूल्य अभिवृद्धि कर सहित)</div>
                  {footerNote.trim() && <div className="italic mt-1">{footerNote}</div>}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t bg-background flex flex-wrap items-center justify-between gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={handleReset} className="gap-1.5 text-xs">
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Default
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={handleTestPrint} className="gap-1.5 text-xs">
              <Printer className="h-3.5 w-3.5" />
              Test Print
            </Button>
            <Button type="button" size="sm" onClick={handleSave} disabled={saving} className="gap-1.5 text-xs px-4">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {lang === "NEP" ? "डिजाइन सेभ गर्नुहोस्" : "Save Design"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
