import { auth, db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";

export interface ShopInfo {
  name: string;
  pan: string;
  phone: string;
  address?: string;
  owner_name?: string;
  tax_type?: "pan" | "vat";
  is_vat_registered?: boolean;
  tax_invoice_prefix?: string;
  tax_invoice_suffix?: string;
  tax_invoice_next_no?: number;
  abbreviated_prefix?: string;
  abbreviated_suffix?: string;
  abbreviated_next_no?: number;
  bill_prefix?: string;
  bill_suffix?: string;
  bill_next_no?: number;
  purchase_prefix?: string;
  purchase_suffix?: string;
  purchase_next_no?: number;
  batch_prefix_style?: "product_3_letters" | "custom";
  batch_custom_prefix?: string;
  batch_date_format?: "m_d_yy" | "yyyy_mm" | "fiscal_year" | "none";
  batch_digits?: 3 | 4;
  barcode_starting_no?: number;
  local_level_type?: "municipality" | "metropolitan" | "rural_municipality";
  business_nature?: 
    | "general_trading"      // १. सामान्य खुद्रा तथा थोक व्यापार (किराना, फेन्सी, कपडा, जुत्ता, कस्मेटिक्स)
    | "low_margin"          // २. न्यून मार्जिन हुने वस्तुहरू (ग्यास डिलर, चुरोट, सुर्ती, पेट्रोलियम, रिचार्ज)
    | "gold_silver"         // ३. सुन चाँदी तथा बहुमूल्य गहना पसल (Jewellery - अनिवार्य भ्याट)
    | "hardware_sanitary"   // ४. निर्माण सामग्री, हार्डवेयर, सेनिटरी, मार्बल तथा टायल
    | "hotel_restaurant"    // ५. होटल, रेस्टुरेन्ट, क्याफे, खाजाघर तथा क्याटरिङ (२%)
    | "services"            // ६. सेवा, परामर्श, आइटी, डिजिटल तथा प्राविधिक सेवा (२%)
    | "auto_workshop"       // ७. वर्कसप, ग्यारेज, मर्मत तथा अटो स्पेयर पार्ट्स
    | "pharmacy_health"     // ८. औषधि पसल, फार्मेसी तथा स्वास्थ्य क्लिनिक
    | "transport_logistics" // ९. ढुवानी, यातायात तथा कुरियर सेवा (२%)
    | "manufacturing";      // १०. उत्पादन, प्रशोधन तथा साना घरेलु उद्योग
  entity_type?: "proprietorship" | "pvt_ltd";
  marital_status?: "single" | "married";
  barcode_scan_sound?: "sweet_ding" | "sweet_bell" | "classic_beep" | "supermarket_chime" | "mute";
  default_profit_margin?: number;
  books_locked_until?: string | null;
  invoice_accent_color?: string | null;
  invoice_footer_note?: string | null;
  invoice_layout?: "classic" | "modern" | "minimal" | "boxed" | "stripe" | "corner";
  invoice_show_logo?: boolean;
  invoice_logo_size?: "small" | "medium" | "large";
  invoice_font_style?: "sans" | "serif" | "mono";
  logo?: string | null;
}

export const getShopInfo = async (): Promise<ShopInfo> => {
  const user = auth.currentUser;
  if (!user) {
    return {
      name: "My Shop",
      pan: "",
      phone: "",
      owner_name: "",
      tax_type: "pan",
      is_vat_registered: false,
      tax_invoice_prefix: "TAX-",
      tax_invoice_suffix: "",
      tax_invoice_next_no: 1,
      abbreviated_prefix: "ABB-",
      abbreviated_suffix: "",
      abbreviated_next_no: 1,
      bill_prefix: "BILL-",
      bill_suffix: "",
      bill_next_no: 1,
      purchase_prefix: "INW-",
      purchase_suffix: "",
      purchase_next_no: 1,
      barcode_starting_no: 1001,
      barcode_scan_sound: "sweet_ding"
    };
  }
  
  try {
    const docRef = doc(db, "profiles", user.uid);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      const isVat = data.tax_type === "vat" || data.is_vat_registered === true;
      const ownerName = data.full_name || data.name || data.owner_name || user.displayName || "";
      const soundVal = data.barcode_scan_sound ?? "sweet_ding";
      if (typeof window !== "undefined") {
        localStorage.setItem("khataplus_barcode_scan_sound", soundVal);
      }
      return {
        name: data.shop_name || "My Shop",
        pan: data.pan_no || "",
        phone: data.shop_phone || data.phone || "",
        address: data.shop_address || data.address || "",
        owner_name: ownerName,
        tax_type: isVat ? "vat" : "pan",
        is_vat_registered: isVat,
        tax_invoice_prefix: data.tax_invoice_prefix ?? "TAX-",
        tax_invoice_suffix: data.tax_invoice_suffix ?? "",
        tax_invoice_next_no: Number(data.tax_invoice_next_no ?? 1),
        abbreviated_prefix: data.abbreviated_prefix ?? "ABB-",
        abbreviated_suffix: data.abbreviated_suffix ?? "",
        abbreviated_next_no: Number(data.abbreviated_next_no ?? 1),
        bill_prefix: data.bill_prefix ?? "BILL-",
        bill_suffix: data.bill_suffix ?? "",
        bill_next_no: Number(data.bill_next_no ?? 1),
        purchase_prefix: data.purchase_prefix ?? "INW-",
        purchase_suffix: data.purchase_suffix ?? "",
        purchase_next_no: Number(data.purchase_next_no ?? 1),
        batch_prefix_style: data.batch_prefix_style ?? "product_3_letters",
        batch_custom_prefix: data.batch_custom_prefix ?? "BATCH-",
        batch_date_format: data.batch_date_format ?? "m_d_yy",
        batch_digits: (Number(data.batch_digits) === 4 ? 4 : 3) as 3 | 4,
        barcode_starting_no: Number(data.barcode_starting_no ?? 1001),
        local_level_type: data.local_level_type ?? "municipality",
        business_nature: data.business_nature ?? "general_trading",
        entity_type: data.entity_type ?? "proprietorship",
        marital_status: data.marital_status ?? "single",
        barcode_scan_sound: soundVal,
        default_profit_margin: data.default_profit_margin !== undefined ? Number(data.default_profit_margin) : undefined,
        books_locked_until: data.books_locked_until || null,
        invoice_accent_color: data.invoice_accent_color || null,
        invoice_footer_note: data.invoice_footer_note || null,
        invoice_layout: (["classic", "modern", "minimal", "boxed", "stripe", "corner"].includes(data.invoice_layout) ? data.invoice_layout : "classic") as "classic" | "modern" | "minimal" | "boxed" | "stripe" | "corner",
        invoice_show_logo: data.invoice_show_logo !== false,
        invoice_logo_size: (["small", "medium", "large"].includes(data.invoice_logo_size) ? data.invoice_logo_size : "medium") as "small" | "medium" | "large",
        invoice_font_style: (["sans", "serif", "mono"].includes(data.invoice_font_style) ? data.invoice_font_style : "sans") as "sans" | "serif" | "mono",
        logo: data.shop_logo || data.logo_url || null
      };
    }
  } catch (e) {
    console.error("Error fetching shop info", e);
  }
  
  return { 
    name: "My Shop", 
    pan: "", 
    phone: "", 
    tax_type: "pan", 
    is_vat_registered: false,
    tax_invoice_prefix: "TAX-",
    tax_invoice_suffix: "",
    tax_invoice_next_no: 1,
    abbreviated_prefix: "ABB-",
    abbreviated_suffix: "",
    abbreviated_next_no: 1,
    bill_prefix: "BILL-",
    bill_suffix: "",
    bill_next_no: 1,
    purchase_prefix: "INW-",
    purchase_suffix: "",
    purchase_next_no: 1,
    batch_prefix_style: "product_3_letters",
    batch_custom_prefix: "BATCH-",
    batch_date_format: "m_d_yy",
    batch_digits: 3,
    barcode_starting_no: 1001,
    local_level_type: "municipality",
    business_nature: "general_trading",
    entity_type: "proprietorship",
    marital_status: "single",
    barcode_scan_sound: "sweet_ding",
    default_profit_margin: 0
  };
};
