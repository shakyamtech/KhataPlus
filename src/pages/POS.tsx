import { useEffect, useMemo, useState, useRef } from "react";
import { format } from "date-fns";
import { db } from "@/lib/firebase";
import { collection, doc, query, where, getDocs, setDoc, writeBatch, increment, runTransaction } from "firebase/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmt, fmtQty, numberToWords } from "@/lib/format";
import { Plus, Minus, Trash2, ShoppingCart, Loader2, Check, ChevronsUpDown, Calendar as CalendarIcon, ArrowDown, ArrowUp, Camera, ChevronDown, ArrowLeftRight } from "lucide-react";
import { toast } from "sonner";
import { printHTML, escapeHtml } from "@/lib/print";
import { getShopInfo, ShopInfo } from "@/lib/shop";
import { isDateLocked, getLockedPeriodMessage } from "@/lib/periodLock";
import { printSaleInvoice } from "@/lib/invoicePrinter";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { formatNepaliDate, NEPALI_MONTHS, getDaysInBSMonth, bsToAdDateString, adToBsDateParts, getFiscalYearInfo } from "@/lib/fiscalYear";
import { CameraBarcodeScannerModal } from "@/components/CameraBarcodeScannerModal";
import { AnimatedCartIcon } from "@/components/AnimatedCartIcon";
import { PaymentMethodIcon } from "@/components/PaymentMethodIcon";
import { OperatorSwitchModal } from "@/components/OperatorSwitchModal";
import { useLanguage } from "@/contexts/LanguageContext";

type ActiveBatch = {
  id: string;
  batch_name: string;
  expiry_date: string | null;
  remaining_qty: number;
  cost_price: number;
};

type Product = { 
  id: string; 
  name: string; 
  unit: string; 
  cost_price: number; 
  sell_price: number; 
  stock_qty: number; 
  low_stock_threshold: number; 
  is_manufactured: boolean; 
  barcode: string | null; 
  hs_code?: string | null;
  valid_stock?: number; 
  has_expired_stock?: boolean;
  earliest_expiry?: string;
  earliest_batch_name?: string;
  is_expiring_soon?: boolean;
  active_batches?: ActiveBatch[];
};
type Customer = { id: string; name: string; phone?: string; pan?: string; address?: string };
type CartItem = { 
  product_id: string; 
  product_name: string; 
  unit: string; 
  sell_price: number | string; 
  cost_price: number; 
  qty: number | string;
  hs_code?: string | null;
  selected_batch_id?: string;
  available_batches?: ActiveBatch[];
  earliest_expiry?: string;
  earliest_batch_name?: string;
  is_expiring_soon?: boolean;
};

const POS = () => {
  const { user, currentStaff, isStaff, hasShopStaff } = useAuth();
  const { lang } = useLanguage();
  const [operatorSwitchOpen, setOperatorSwitchOpen] = useState(false);
  const [shopInfo, setShopInfo] = useState<ShopInfo | null>(null);
  const [invoiceType, setInvoiceType] = useState<"abbreviated" | "tax_invoice">("abbreviated");
  const [buyerPan, setBuyerPan] = useState("");
  const [buyerAddress, setBuyerAddress] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [displayLimit, setDisplayLimit] = useState(24);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const cartRef = useRef<CartItem[]>(cart);
  const productsRef = useRef<Product[]>(products);

  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  const [search, setSearch] = useState("");
  const [customerId, setCustomerId] = useState<string>("walk-in");
  const [paymentMode, setPaymentMode] = useState<string>("cash");
  const [partialMode, setPartialMode] = useState<string>("cash");
  const [amountPaid, setAmountPaid] = useState<string>("");
  const [tendered, setTendered] = useState<string>("");
  const [discount, setDiscount] = useState<string>("");
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");
  const [billDate, setBillDate] = useState<string>("");
  const [dateMode, setDateMode] = useState<"bs" | "ad">("bs");
  const [bsYear, setBsYear] = useState<number>(() => adToBsDateParts(new Date())?.year || 2083);
  const [bsMonth, setBsMonth] = useState<number>(() => adToBsDateParts(new Date())?.monthIndex ?? 4);
  const [bsDay, setBsDay] = useState<number>(() => adToBsDateParts(new Date())?.day || 1);

  // Sync BS parts whenever billDate changes (e.g. reset or AD input)
  useEffect(() => {
    if (billDate) {
      const parts = adToBsDateParts(billDate);
      if (parts) {
        setBsYear(parts.year);
        setBsMonth(parts.monthIndex);
        setBsDay(parts.day);
      }
    } else {
      const todayParts = adToBsDateParts(new Date());
      if (todayParts) {
        setBsYear(todayParts.year);
        setBsMonth(todayParts.monthIndex);
        setBsDay(todayParts.day);
      }
    }
  }, [billDate]);

  const handleBsChange = (newYear: number, newMonth: number, newDay: number) => {
    const maxDays = getDaysInBSMonth(newYear, newMonth);
    const clampedDay = Math.min(newDay, maxDays);
    setBsYear(newYear);
    setBsMonth(newMonth);
    setBsDay(clampedDay);
    const adStr = bsToAdDateString(newYear, newMonth, clampedDay);
    setBillDate(adStr);
  };
  const [busy, setBusy] = useState(false);

  // Save Draft / Hold Bill (localStorage, zero impact on invoice sequences)
  type PosDraft = {
    id: string;
    label: string;
    createdAt: string;
    customerId: string;
    discount: string;
    discountType: "flat" | "percent";
    cart: CartItem[];
    total: number;
  };
  const draftStorageKey = `khataplus_pos_drafts_${user?.uid || "guest"}`;
  const [drafts, setDrafts] = useState<PosDraft[]>(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [draftsDialogOpen, setDraftsDialogOpen] = useState(false);

  const persistDrafts = (next: PosDraft[]) => {
    setDrafts(next);
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  };

  const holdCurrentCartAsDraft = () => {
    if (cart.length === 0) return;
    const custName = customerId !== "walk-in"
      ? (customers.find((c: any) => c.id === customerId)?.name || "Customer")
      : "Walk-in";
    const draftTotal = cart.reduce((s, i) => s + Number(i.qty) * Number(i.sell_price), 0);
    const newDraft: PosDraft = {
      id: `draft_${Date.now()}`,
      label: `${custName} (${cart.length} items)`,
      createdAt: new Date().toISOString(),
      customerId,
      discount,
      discountType,
      cart,
      total: draftTotal
    };
    persistDrafts([newDraft, ...drafts]);
    setCart([]);
    setCustomerId("walk-in");
    setDiscount("");
    toast.success(lang === "NEP" ? "बिल Draft मा सुरक्षित राखियो!" : "Bill saved as draft!");
  };

  const resumeDraft = (draft: PosDraft) => {
    setCart(draft.cart);
    setCustomerId(draft.customerId || "walk-in");
    setDiscount(draft.discount || "");
    setDiscountType(draft.discountType || "flat");
    persistDrafts(drafts.filter(d => d.id !== draft.id));
    setDraftsDialogOpen(false);
    toast.success(lang === "NEP" ? "Draft बिल फेरि खुल्यो!" : "Draft resumed!");
  };

  const deleteDraft = (id: string) => {
    persistDrafts(drafts.filter(d => d.id !== id));
    toast.success(lang === "NEP" ? "Draft हटाइयो" : "Draft deleted");
  };
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerSuggestionsOpen, setCustomerSuggestionsOpen] = useState(false);
  const customerContainerRef = useRef<HTMLDivElement>(null);
  const [customerDialogOpen, setCustomerDialogOpen] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerPan, setNewCustomerPan] = useState("");
  const [newCustomerAddress, setNewCustomerAddress] = useState("");
  const [busyCustomer, setBusyCustomer] = useState(false);
  const [tempAmount, setTempAmount] = useState<{ id: string; val: string } | null>(null);
  const [cameraScannerOpen, setCameraScannerOpen] = useState(false);
  const cartSectionRef = useRef<HTMLDivElement>(null);
  const cartListContainerRef = useRef<HTMLDivElement>(null);
  const productsSectionRef = useRef<HTMLDivElement>(null);

  const scrollToLatestCartItem = () => {
    setTimeout(() => {
      if (cartListContainerRef.current) {
        cartListContainerRef.current.scrollTo({
          top: cartListContainerRef.current.scrollHeight,
          behavior: "smooth"
        });
      }
    }, 50);
  };

  const handleCameraScan = (code: string) => {
    const clean = code.trim();
    if (!clean) return false;

    const currentProducts = productsRef.current;
    const found = currentProducts.find(
      (p) =>
        (p.barcode && p.barcode.trim() === clean) ||
        p.id === clean ||
        p.name.toLowerCase() === clean.toLowerCase()
    );

    if (found) {
      const added = addToCart(found);
      if (added) {
        toast.success(`✓ Added to cart: ${found.name}`, { duration: 2000 });
        scrollToCartMobile();
        scrollToLatestCartItem();
        return true;
      }
    }
    return false;
  };

  const scrollToCartMobile = () => {
    // Only scroll on mobile/tablet screens (< 1024px) where Cart is below the product grid
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setTimeout(() => {
        cartSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };

  const scrollToProductsMobile = () => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setTimeout(() => {
        productsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 40);
    }
  };

  const formatDateSafe = (dateStr?: string | null, fmtStr: string = "dd MMM yyyy") => {
    if (!dateStr) return "";
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return "";
      return format(d, fmtStr);
    } catch {
      return "";
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (customerContainerRef.current && !customerContainerRef.current.contains(e.target as Node)) {
        setCustomerSuggestionsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (customerId === "walk-in") {
      setBuyerPan("");
      setBuyerAddress("");
    } else {
      const c = customers.find(x => x.id === customerId);
      if (c) {
        setBuyerPan(c.pan || "");
        setBuyerAddress(c.address || "");
      }
    }
  }, [customerId, customers]);

  const load = async () => {
    if (!user) return;
    try {
      const pQ = query(collection(db, "products"), where("user_id", "==", user.uid));
      const cQ = query(collection(db, "customers"), where("user_id", "==", user.uid));
      const bQ = query(collection(db, "product_batches"), where("user_id", "==", user.uid));

      const [pSnap, cSnap, bSnap] = await Promise.all([getDocs(pQ), getDocs(cQ), getDocs(bQ)]);

      const batches = bSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const now = new Date();
      now.setHours(0,0,0,0);
      const thirtyDaysLater = new Date(now);
      thirtyDaysLater.setDate(thirtyDaysLater.getDate() + 30);

      const stockMap: Record<string, number> = {};
      const expiredMap: Record<string, boolean> = {};
      const earliestBatchMap: Record<string, { batch_name: string; expiry_date: string; is_expiring_soon: boolean }> = {};
      const activeBatchesMap: Record<string, ActiveBatch[]> = {};

      const productBatchesMap: Record<string, any[]> = {};
      batches.forEach((b: any) => {
        if (b.product_id) {
          if (!productBatchesMap[b.product_id]) productBatchesMap[b.product_id] = [];
          productBatchesMap[b.product_id].push(b);
        }
      });

      Object.entries(productBatchesMap).forEach(([productId, pBatches]) => {
        let validStock = 0;
        let hasExpired = false;

        const validBatches: any[] = [];
        const invalidBatches: any[] = [];

        pBatches.forEach((b: any) => {
          const rem = Number(b.remaining_qty) || 0;
          const isExp = b.expiry_date && new Date(b.expiry_date) < now;
          if (rem > 0 && !isExp) {
            validBatches.push(b);
            validStock += rem;
          } else {
            if (isExp && rem > 0) hasExpired = true;
            invalidBatches.push(b);
          }
        });

        validBatches.sort((a: any, b: any) => {
          if (a.expiry_date && b.expiry_date) {
            return new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime();
          }
          if (a.expiry_date) return -1;
          if (b.expiry_date) return 1;
          return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
        });

        invalidBatches.sort((a: any, b: any) => {
          return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        });

        // Group lots that share the exact same batch_name and expiry_date
        const getBatchKey = (b: any) => `${(b.batch_name || "N/A").trim().toLowerCase()}___${b.expiry_date || "none"}`;

        const groupedValidMap = new Map<string, any>();
        validBatches.forEach((b: any) => {
          const key = getBatchKey(b);
          if (!groupedValidMap.has(key)) {
            groupedValidMap.set(key, { ...b, remaining_qty: Number(b.remaining_qty) || 0 });
          } else {
            const existing = groupedValidMap.get(key);
            existing.remaining_qty += Number(b.remaining_qty) || 0;
          }
        });
        const groupedValidBatches = Array.from(groupedValidMap.values());

        const groupedInvalidMap = new Map<string, any>();
        invalidBatches.forEach((b: any) => {
          const key = getBatchKey(b);
          if (!groupedValidMap.has(key)) {
            if (!groupedInvalidMap.has(key)) {
              groupedInvalidMap.set(key, { ...b, remaining_qty: Number(b.remaining_qty) || 0 });
            } else {
              const existing = groupedInvalidMap.get(key);
              existing.remaining_qty += Number(b.remaining_qty) || 0;
            }
          }
        });
        const groupedInvalidBatches = Array.from(groupedInvalidMap.values());

        // Keep all active batches, and limit 0-stock/expired historical batches to the 5 most recent in POS
        const combinedBatches = [...groupedValidBatches, ...groupedInvalidBatches.slice(0, 5)];

        activeBatchesMap[productId] = combinedBatches.map((b: any) => ({
          id: b.id,
          batch_name: b.batch_name || "N/A",
          expiry_date: b.expiry_date || null,
          remaining_qty: Number(b.remaining_qty) || 0,
          cost_price: Number(b.cost_price) || 0
        }));

        const batchesWithExpiry = groupedValidBatches.filter((b: any) => !!b.expiry_date);
        if (batchesWithExpiry.length > 0) {
          const earliest = batchesWithExpiry[0];
          const expDate = new Date(earliest.expiry_date);
          earliestBatchMap[productId] = {
            batch_name: earliest.batch_name || "",
            expiry_date: earliest.expiry_date,
            is_expiring_soon: expDate <= thirtyDaysLater
          };
        }

        stockMap[productId] = validStock;
        expiredMap[productId] = hasExpired;
      });

      const p = pSnap.docs.map(d => {
        const data = d.data();
        let valid_stock = data.stock_qty;
        if (stockMap[d.id] !== undefined || expiredMap[d.id]) {
            valid_stock = stockMap[d.id] || 0;
        }
        const earliest = earliestBatchMap[d.id];
        return { 
          id: d.id, 
          ...data, 
          valid_stock, 
          has_expired_stock: !!expiredMap[d.id],
          earliest_expiry: earliest?.expiry_date,
          earliest_batch_name: earliest?.batch_name,
          is_expiring_soon: earliest?.is_expiring_soon,
          active_batches: activeBatchesMap[d.id] || []
        };
      });

      const c = cSnap.docs.map(d => ({ id: d.id, ...d.data() }));

      setProducts(p.sort((a: any, b: any) => a.name.localeCompare(b.name)) as any); 
      setCustomers(c.sort((a: any, b: any) => a.name.localeCompare(b.name)) as any);

      const shop = await getShopInfo();
      setShopInfo(shop);
      if (shop?.is_vat_registered) {
        setInvoiceType("tax_invoice");
      }
    } catch (e: any) {
      toast.error(e.message);
    }
  };
  useEffect(() => { if (user) load(); }, [user]);

  useEffect(() => {
    setDisplayLimit(24);
  }, [search]);

  const filtered = useMemo(() => products.filter((p) => 
    p.name.toLowerCase().includes(search.toLowerCase()) || 
    (p.barcode && p.barcode.toLowerCase().includes(search.toLowerCase()))
  ), [products, search]);

  const visibleProducts = useMemo(() => {
    return filtered.slice(0, displayLimit);
  }, [filtered, displayLimit]);

  const matchingCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return [];
    const isDigitsOnly = /^\d+$/.test(q);
    if (isDigitsOnly) {
      if (q.length < 5) return [];
      return customers.filter(c => (c.phone || "").replace(/\D/g, "").includes(q));
    } else {
      if (q.length < 2) return [];
      return customers.filter(c => 
        c.name.toLowerCase().includes(q) || 
        (c.phone && c.phone.includes(q))
      );
    }
  }, [customers, customerQuery]);

  useBarcodeScanner({
    onScan: (barcode) => {
      const currentProducts = productsRef.current;
      const p = currentProducts.find((prod) => prod.barcode === barcode);
      if (p) {
        const added = addToCart(p);
        if (added) toast.success(`Scanned: ${p.name}`);
      } else {
        toast.error(`Barcode not found: ${barcode}`);
      }
    }
  });

  const getTotalAvailable = (productId: string, selectedBatchId?: string): number => {
    const currentProducts = productsRef.current;
    const p = currentProducts.find(prod => prod.id === productId);
    if (!p) return 0;
    if (selectedBatchId && selectedBatchId !== "auto" && p.active_batches) {
      const b = p.active_batches.find(x => x.id === selectedBatchId);
      return b ? Number(b.remaining_qty) || 0 : 0;
    }
    const val = p.valid_stock !== undefined ? p.valid_stock : p.stock_qty;
    return Number(val) || 0;
  };

  const addToCart = (p: Product): boolean => {
    const currentCart = cartRef.current;
    const totalAvailable = getTotalAvailable(p.id);
    const ex = currentCart.find((i) => i.product_id === p.id);
    
    if (ex) {
      const maxAvailable = getTotalAvailable(p.id, ex.selected_batch_id);
      const newQty = +(Number(ex.qty) + 1).toFixed(3);
      if (newQty > maxAvailable) {
        toast.error(`Only ${maxAvailable} available in ${ex.selected_batch_id && ex.selected_batch_id !== 'auto' ? 'selected batch' : 'stock'}`);
        return false;
      }
    } else {
      if (totalAvailable <= 0) {
        toast.error(p.has_expired_stock ? 'Cannot sell: All stock is expired' : 'Out of stock');
        return false;
      }
    }

    let addedSuccessfully = false;

    setCart((c) => {
      const exInC = c.find((i) => i.product_id === p.id);
      if (exInC) {
        const maxAvailable = getTotalAvailable(p.id, exInC.selected_batch_id);
        const newQty = +(Number(exInC.qty) + 1).toFixed(3);
        if (newQty > maxAvailable) {
          return c; // Strict boundary: do not allow exceeding available stock
        }
        addedSuccessfully = true;
        const updated = c.map((i) => i.product_id === p.id ? { ...i, qty: newQty } : i);
        cartRef.current = updated;
        return updated;
      }

      if (totalAvailable <= 0) {
        return c;
      }

      addedSuccessfully = true;
      const initialQty = totalAvailable < 1 && totalAvailable > 0 ? +Number(totalAvailable).toFixed(3) : 1;
      const updated = [...c, { 
        product_id: p.id, 
        product_name: p.name, 
        unit: p.unit, 
        sell_price: Number(p.sell_price), 
        cost_price: Number(p.cost_price), 
        qty: initialQty,
        is_taxable: (p as any).is_taxable !== false,
        hs_code: p.hs_code || null,
        selected_batch_id: "auto",
        available_batches: p.active_batches || [],
        earliest_expiry: p.earliest_expiry,
        earliest_batch_name: p.earliest_batch_name,
        is_expiring_soon: p.is_expiring_soon
      }];
      cartRef.current = updated;
      return updated;
    });
    
    if (addedSuccessfully) {
      scrollToCartMobile();
      scrollToLatestCartItem();
    }
    return addedSuccessfully;
  };

  const changeCartBatch = (productId: string, batchId: string) => {
    setCart((c) => c.map((i) => {
      if (i.product_id !== productId) return i;
      
      if (batchId === "auto") {
        const firstAvailable = i.available_batches?.find(b => (Number(b.remaining_qty) || 0) > 0);
        return {
          ...i,
          selected_batch_id: "auto",
          earliest_batch_name: firstAvailable?.batch_name || i.earliest_batch_name,
          earliest_expiry: firstAvailable?.expiry_date || i.earliest_expiry,
        };
      }

      const selectedBatch = i.available_batches?.find(b => b.id === batchId);
      const remaining = Number(selectedBatch?.remaining_qty) || 0;
      if (!selectedBatch || remaining <= 0) {
        toast.error("Selected batch is out of stock");
        return i;
      }
      
      const maxAvailable = remaining;
      const currentQty = Number(i.qty) || 1;
      const newQty = Math.min(currentQty, maxAvailable);
      
      return {
        ...i,
        selected_batch_id: batchId,
        earliest_batch_name: selectedBatch?.batch_name || i.earliest_batch_name,
        earliest_expiry: selectedBatch?.expiry_date || i.earliest_expiry,
        qty: newQty <= 0 ? (maxAvailable > 0 ? +Number(Math.min(1, maxAvailable)).toFixed(3) : 0) : newQty
      };
    }));
  };

  const setQty = (id: string, qty: number | string) => {
    const item = cart.find(c => c.product_id === id);
    const totalAvailable = getTotalAvailable(id, item?.selected_batch_id);
    let newQty = qty;
    if (typeof qty === "number" || (typeof qty === "string" && qty !== "")) {
      const numQty = Number(qty);
      if (numQty > totalAvailable) {
        toast.error(`Only ${totalAvailable} available in ${item?.selected_batch_id && item.selected_batch_id !== "auto" ? "selected batch" : "stock"}`);
        newQty = totalAvailable;
      } else if (numQty < 0) {
        newQty = 0;
      }
    }
    setCart((c) => c.map((i) => i.product_id === id ? { ...i, qty: newQty } : i));
  };

  const setPrice = (id: string, sell_price: number | string) => setCart((c) => c.map((i) => i.product_id === id ? { ...i, sell_price } : i));
  const setItemAmount = (id: string, amount: string) => {
    const totalAvailable = getTotalAvailable(id);
    setCart((c) => c.map((i) => {
      if (i.product_id !== id) return i;
      const price = Number(i.sell_price) || 0;
      let newQty = price > 0 ? +(Number(amount) / price).toFixed(6) : 0;
      if (newQty > totalAvailable) {
        const pObj = products.find(prod => prod.id === id);
        toast.error(`Only ${totalAvailable} ${pObj?.has_expired_stock ? 'non-expired ' : ''}available in stock`);
        newQty = totalAvailable;
      } else if (newQty < 0) {
        newQty = 0;
      }
      return { ...i, qty: newQty === 0 ? "" : newQty };
    }));
  };
  const removeItem = (id: string) => setCart((c) => c.filter((i) => i.product_id !== id));

  const subtotal = cart.reduce((s, i) => s + +((Number(i.qty) || 0) * (Number(i.sell_price) || 0)).toFixed(2), 0);
  const typedDiscount = Number(discount || 0);
  const discountNum = Math.max(
    0,
    Math.min(
      discountType === "percent"
        ? +((subtotal * typedDiscount) / 100).toFixed(2)
        : typedDiscount,
      subtotal
    )
  );
  
  const isVatInvoice = Boolean(shopInfo?.is_vat_registered && invoiceType === "tax_invoice");

  // Split non-taxable (exempt) vs taxable items
  const exemptRaw = cart
    .filter(i => (i as any).is_taxable === false)
    .reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.sell_price) || 0), 0);
  const taxableRaw = Math.max(0, +(subtotal - exemptRaw).toFixed(2));

  // Distribute discount proportionally between exempt and taxable
  const discountRatio = subtotal > 0 ? (discountNum / subtotal) : 0;
  const exemptDiscount = +(exemptRaw * discountRatio).toFixed(2);
  const taxableDiscount = +(discountNum - exemptDiscount).toFixed(2);

  const calcNonTaxable = Math.max(0, +(exemptRaw - exemptDiscount).toFixed(2));
  const calcTaxableNet = Math.max(0, +(taxableRaw - taxableDiscount).toFixed(2));

  const vatAmountCalc = isVatInvoice ? +(calcTaxableNet * 0.13).toFixed(2) : 0;
  const total = isVatInvoice 
    ? +(calcNonTaxable + calcTaxableNet + vatAmountCalc).toFixed(2) 
    : Math.round(subtotal - discountNum);

  useEffect(() => {
    if (paymentMode !== "credit") {
      setAmountPaid(total.toString());
    }
  }, [paymentMode, total]);

  useEffect(() => {
    if (paymentMode === "credit") {
      setAmountPaid("0");
    }
  }, [paymentMode]);

  const saveNewCustomer = async () => {
    const nameTrim = newCustomerName.trim();
    const phoneTrim = newCustomerPhone.trim();

    if (!nameTrim) return toast.error("Name required");

    if (nameTrim.toLowerCase() === "walk-in" || nameTrim.toLowerCase() === "walkin") {
      return toast.error("'Walk-in' is a reserved system name");
    }

    const existing = customers.find((c) => {
      const cName = (c.name || "").trim().toLowerCase();
      const cPhone = (c.phone || "").trim();
      if (phoneTrim && cPhone && cPhone === phoneTrim) return true;
      if (cName === nameTrim.toLowerCase()) return true;
      return false;
    });

    if (existing) {
      if (phoneTrim && (existing.phone || "").trim() === phoneTrim) {
        return toast.error(`Customer with phone '${phoneTrim}' already exists (${existing.name})`);
      }
      return toast.error(`Customer '${existing.name}' already exists`);
    }

    const panTrim = newCustomerPan.trim();
    const addressTrim = newCustomerAddress.trim();

    if (panTrim && !/^\d{9}$/.test(panTrim)) {
      return toast.error("PAN नम्बर ९ अङ्कको हुनुपर्छ (PAN must be 9 digits)");
    }

    setBusyCustomer(true);
    try {
      const ref = doc(collection(db, "customers"));
      await setDoc(ref, {
        id: ref.id,
        user_id: user!.uid,
        name: nameTrim,
        phone: phoneTrim || null,
        pan: panTrim || null,
        address: addressTrim || null,
        balance: 0,
        created_at: new Date().toISOString()
      });
      toast.success("Customer added");
      setNewCustomerName(""); setNewCustomerPhone("");
      setNewCustomerPan(""); setNewCustomerAddress("");
      setCustomerDialogOpen(false);
      await load();
      setCustomerId(ref.id);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusyCustomer(false);
    }
  };

  const checkout = async () => {
    if (cart.length === 0) return toast.error("Cart is empty");
    
    try {
      const paid = Number(amountPaid || 0);
      if (paymentMode === "credit" && customerId === "walk-in") return toast.error("Pick a customer for credit sale");
      if (amountPaid !== "" && paid < total && customerId === "walk-in") return toast.error("Pick a customer to record remaining due / credit");

      if (shopInfo?.is_vat_registered && invoiceType === "tax_invoice") {
        const panClean = buyerPan.trim();
        if (panClean && !/^\d{9}$/.test(panClean)) {
          return toast.error("कृपया सही ९-अङ्कको PAN नम्बर मात्र प्रविष्ट गर्नुहोस् (PAN must be 9 digits)!");
        }
      }
      
      setBusy(true);
      const itemsToSend = cart.map((i) => {
        const qty = Number(i.qty) || 0;
        const price = Number(i.sell_price) || 0;
        if (qty <= 0) throw new Error(`Invalid quantity for ${i.product_name}`);
        
        const totalAvailable = getTotalAvailable(i.product_id);
        if (qty > totalAvailable) {
          throw new Error(`Cannot sell ${qty} of ${i.product_name}. Only ${totalAvailable} in stock.`);
        }
        
        return { 
          ...i, 
          qty,
          sell_price: price 
        };
      });

      let allBatches: any[] = [];
      const productIds = Array.from(new Set(itemsToSend.map(i => i.product_id)));
      if (productIds.length > 0) {
        const bQ = query(
          collection(db, "product_batches"), 
          where("user_id", "==", user!.uid)
        );
        const bSnap = await getDocs(bQ);
        allBatches = bSnap.docs
          .map(d => ({ id: d.id, ...d.data() } as any))
          .filter(b => productIds.includes(b.product_id));

        allBatches.sort((a, b) => {
          if (a.expiry_date && b.expiry_date) {
            return new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime();
          }
          if (a.expiry_date) return -1;
          if (b.expiry_date) return 1;
          return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
        });
      }

      const now = new Date();
      now.setHours(0,0,0,0);

      for (const item of itemsToSend) {
        const pBatches = allBatches.filter(b => b.product_id === item.product_id);
        let validStock = 0;
        let hasExpired = false;
        for (const b of pBatches) {
          if (b.expiry_date && new Date(b.expiry_date) < now) {
            hasExpired = true;
          } else {
            validStock += (Number(b.remaining_qty) || 0);
          }
        }
        if (item.qty > validStock) {
          throw new Error(`Cannot sell ${item.qty} of ${item.product_name}. ${hasExpired ? 'Some stock is expired. ' : ''}Only ${validStock} valid items available.`);
        }
      }

      allBatches = allBatches.filter(b => !b.expiry_date || new Date(b.expiry_date) >= now);

      let costTotal = 0;
      const finalSaleItems: any[] = [];
      const batchUpdates = new Map<string, number>();

      for (const item of itemsToSend) {
        let qtyToDeduct = item.qty;
        let itemCostTotal = 0;

        let pBatches = allBatches.filter(b => b.product_id === item.product_id && b.remaining_qty > 0);
        if (item.selected_batch_id && item.selected_batch_id !== "auto") {
          const specific = pBatches.find(b => b.id === item.selected_batch_id);
          if (specific) {
            const specificKey = `${(specific.batch_name || "").trim().toLowerCase()}___${specific.expiry_date || ""}`;
            const matchingBatches = pBatches.filter(b => `${(b.batch_name || "").trim().toLowerCase()}___${b.expiry_date || ""}` === specificKey);
            const otherBatches = pBatches.filter(b => `${(b.batch_name || "").trim().toLowerCase()}___${b.expiry_date || ""}` !== specificKey);
            pBatches = [...matchingBatches, ...otherBatches];
          }
        }
        
        for (const batchDoc of pBatches) {
          if (qtyToDeduct <= 0) break;
          
          let availableInBatch = batchDoc.remaining_qty;
          const deducted = Math.min(qtyToDeduct, availableInBatch);
          
          batchDoc.remaining_qty -= deducted;
          qtyToDeduct -= deducted;
          itemCostTotal += deducted * batchDoc.cost_price;
          
          batchUpdates.set(batchDoc.id, batchDoc.remaining_qty);
          
          finalSaleItems.push({
            product_id: item.product_id,
            product_name: item.product_name,
            unit: item.unit,
            qty: deducted,
            sell_price: item.sell_price,
            cost_price: batchDoc.cost_price,
            batch_id: batchDoc.id,
            batch_name: batchDoc.batch_name || "N/A"
          });
        }

        if (qtyToDeduct > 0) {
          const defaultCost = item.cost_price || 0;
          itemCostTotal += qtyToDeduct * defaultCost;
          finalSaleItems.push({
            product_id: item.product_id,
            product_name: item.product_name,
            unit: item.unit,
            qty: qtyToDeduct,
            sell_price: item.sell_price,
            cost_price: defaultCost,
            batch_id: null,
            batch_name: null
          });
        }
        costTotal += itemCostTotal;
      }

      const shop = await getShopInfo();
      const checkDate = billDate ? new Date(`${billDate}T12:00:00`) : new Date();
      if (isDateLocked(checkDate, shop.books_locked_until)) {
        setBusy(false);
        return toast.error(getLockedPeriodMessage(shop.books_locked_until!, lang));
      }
      const isVatInvoice = Boolean(shop.is_vat_registered && invoiceType === "tax_invoice");
      const isAbbreviated = Boolean(shop.is_vat_registered && invoiceType === "abbreviated");
      const nonTaxableAmount = isVatInvoice ? calcNonTaxable : null;
      const taxableAmount = isVatInvoice ? calcTaxableNet : null;
      const vatAmount = isVatInvoice ? vatAmountCalc : null;

      let prefix = "BILL-";
      let suffix = "";
      let counterField: "tax_invoice_next_no" | "abbreviated_next_no" | "bill_next_no" = "bill_next_no";

      if (isVatInvoice) {
        prefix = shop.tax_invoice_prefix ?? "TAX-";
        suffix = shop.tax_invoice_suffix ?? "";
        counterField = "tax_invoice_next_no";
      } else if (isAbbreviated) {
        prefix = shop.abbreviated_prefix ?? "ABB-";
        suffix = shop.abbreviated_suffix ?? "";
        counterField = "abbreviated_next_no";
      } else {
        prefix = shop.bill_prefix ?? "BILL-";
        suffix = shop.bill_suffix ?? "";
        counterField = "bill_next_no";
      }

      const saleRef = doc(collection(db, "sales"));
      const effectivePaidMode = paymentMode === "credit" ? (paid > 0 ? partialMode : "credit") : paymentMode;
      const effectiveDate = billDate
        ? new Date(`${billDate}T12:00:00`).toISOString()
        : new Date().toISOString();
      const saleDateObj = new Date(effectiveDate);
      const fyInfo = getFiscalYearInfo(saleDateObj);
      const fyKey = fyInfo.shortCode; // e.g. "83/84"
      const fyLabel = `${fyInfo.bsStartYear}/${String(fyInfo.bsEndYear % 100).padStart(2, "0")}`;
      const billDateBs = formatNepaliDate(saleDateObj);

      const selectedCustomer = customerId !== "walk-in" ? customers.find((c: any) => c.id === customerId) : null;
      const customerName = selectedCustomer?.name || (customerId === "walk-in" ? null : null);

      const generatedBillNo = await runTransaction(db, async (tx) => {
        const profileRef = doc(db, "profiles", user!.uid);
        const profileSnap = await tx.get(profileRef);
        const profileData = profileSnap.exists() ? profileSnap.data() : {};

        const fySequences = (profileData.invoice_sequences as Record<string, Record<string, number>> | undefined) || {};
        const fySeq = fySequences[fyKey] || {};
        const activeFy = profileData.active_invoice_fy as string | undefined;

        let currentNo: number;
        if (fySeq[counterField] !== undefined) {
          currentNo = Number(fySeq[counterField]);
        } else if (!activeFy || activeFy === fyKey) {
          // First migration into FY-scoped sequences: preserve current counter for active FY
          currentNo = Number(profileData[counterField] ?? shop[counterField] ?? 1);
        } else {
          // New Fiscal Year started (Shrawan 1): auto-reset sequence to 1
          currentNo = 1;
        }

        if (isNaN(currentNo) || currentNo < 1) currentNo = 1;
        const formattedNum = String(currentNo).padStart(4, "0");
        const nextBillNo = `${prefix}${formattedNum}${suffix}`;

        tx.set(saleRef, {
          id: saleRef.id,
          bill_no: nextBillNo,
          bill_sequence: currentNo,
          fiscal_year: fyLabel,
          fiscal_year_code: fyKey,
          bill_date_bs: billDateBs,
          print_count: 1,
          user_id: user!.uid,
          customer_id: customerId === "walk-in" ? null : customerId,
          customer_name: customerName,
          payment_mode: paymentMode,
          paid_via: paymentMode === "credit" && paid > 0 ? partialMode : null,
          amount_paid: paid,
          subtotal: subtotal,
          discount: discountNum,
          discount_percent: discountType === "percent" ? typedDiscount : null,
          discount_type: discountType,
          total: total,
          cost_total: costTotal,
          note: discountNum > 0
            ? (discountType === "percent" ? `Discount given: ${typedDiscount}% (Rs. ${discountNum})` : `Discount given: Rs. ${discountNum}`)
            : null,
          invoice_type: invoiceType,
          buyer_pan: isVatInvoice ? (buyerPan.trim() || null) : null,
          buyer_address: isVatInvoice ? (buyerAddress.trim() || null) : null,
          non_taxable_amount: nonTaxableAmount,
          taxable_amount: taxableAmount,
          vat_amount: vatAmount,
          prepared_by: currentStaff ? currentStaff.name : (shop.owner_name || user?.displayName || null),
          billed_by_name: currentStaff?.name || user?.displayName || "Admin",
          billed_by_id: currentStaff?.id || user?.uid,
          billed_by_role: currentStaff?.role || "owner",
          created_at: effectiveDate
        });

        // Atomically advance FY-scoped and legacy profile sequence counters
        tx.set(profileRef, {
          active_invoice_fy: fyKey,
          [counterField]: currentNo + 1,
          invoice_sequences: {
            ...fySequences,
            [fyKey]: {
              ...fySeq,
              [counterField]: currentNo + 1
            }
          }
        }, { merge: true });

        for (const si of finalSaleItems) {
          const itemRef = doc(collection(db, "sale_items"));
          tx.set(itemRef, {
            id: itemRef.id,
            sale_id: saleRef.id,
            ...si
          });
        }

        for (const item of itemsToSend) {
          const pRef = doc(db, "products", item.product_id);
          tx.update(pRef, {
            stock_qty: increment(-item.qty)
          });
        }

        for (const [batchId, remQty] of batchUpdates.entries()) {
          const bRef = doc(db, "product_batches", batchId);
          tx.update(bRef, { remaining_qty: remQty });
        }

        if (paid > 0) {
          const cashRef = doc(collection(db, "cash_transactions"));
          tx.set(cashRef, {
            id: cashRef.id,
            user_id: user!.uid,
            direction: "in",
            amount: paid,
            category: "sales",
            payment_mode: effectivePaidMode,
            note: paymentMode === "credit"
              ? `Partial payment (${partialMode.toUpperCase()}) for Sale #${nextBillNo}`
              : `Sale #${nextBillNo}`,
            reference_id: saleRef.id,
            created_at: effectiveDate
          });
        }

        if (customerId !== "walk-in") {
          const ledgerRef1 = doc(collection(db, "ledger_entries"));
          tx.set(ledgerRef1, {
            id: ledgerRef1.id,
            user_id: user!.uid,
            party_id: customerId,
            party_type: "customer",
            entry_type: "sale",
            amount: total,
            note: `Sale #${nextBillNo}`,
            reference_id: saleRef.id,
            created_at: effectiveDate
          });

          if (paid > 0) {
            const ledgerRef2 = doc(collection(db, "ledger_entries"));
            tx.set(ledgerRef2, {
              id: ledgerRef2.id,
              user_id: user!.uid,
              party_id: customerId,
              party_type: "customer",
              entry_type: "payment_in",
              payment_mode: effectivePaidMode,
              amount: paid,
              note: paymentMode === "credit"
                ? `Partial payment via ${partialMode.toUpperCase()} for sale #${nextBillNo}`
                : `Payment for sale #${nextBillNo}`,
              reference_id: saleRef.id,
              created_at: effectiveDate
            });
          }
        }

        return nextBillNo;
      });

      toast.success(`Sale complete — ${fmt(total)} (${generatedBillNo})`);
      
      try {
        const customerName = customerId === "walk-in" ? "Walk-in" : (customers.find((c) => c.id === customerId)?.name ?? "Walk-in");
        const customerPhone = customerId !== "walk-in" ? customers.find((c) => c.id === customerId)?.phone : "";
        const billNo = generatedBillNo;

        const dueAmount = total - paid;
        const changeAmount = Number(tendered || 0) - paid;

        printSaleInvoice({
          shop,
          customer: {
            name: customerName,
            phone: customerPhone,
            pan: buyerPan.trim() || null,
            address: buyerAddress.trim() || null
          },
          billNo,
          date: new Date(effectiveDate),
          paymentMode,
          paidVia: paymentMode === "credit" && paid > 0 ? partialMode : null,
          items: cart.map(i => ({
            product_name: i.product_name,
            qty: Number(i.qty),
            unit: i.unit,
            price: Number(i.sell_price),
            total: Number(i.qty) * Number(i.sell_price),
            hs_code: i.hs_code
          })),
          subtotal,
          discount: discountNum,
          discountPercent: discountType === "percent" ? typedDiscount : null,
          nonTaxableAmount: calcNonTaxable,
          taxableAmount: calcTaxableNet,
          vatAmount: vatAmountCalc,
          total,
          paidAmount: paid,
          dueAmount,
          tenderedAmount: Number(tendered || 0),
          changeAmount,
          isVatInvoice,
          invoiceType,
          preparedBy: currentStaff ? currentStaff.name : (shop.owner_name || user?.displayName || null)
        });
      } catch (err: any) {
        console.error("Print receipt error:", err);
      }

      setCart([]); setDiscount(""); setDiscountType("flat"); setTendered(""); setAmountPaid(""); setCustomerId("walk-in");
      setCustomerQuery(""); setCustomerSuggestionsOpen(false);
      setBuyerPan(""); setBuyerAddress("");
      setPartialMode("cash");
      setBillDate("");
      setInvoiceType(shopInfo?.is_vat_registered ? "tax_invoice" : "abbreviated");
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 pb-28 md:p-8 max-w-7xl mx-auto">
      <PageHeader 
        title="Point of Sale (POS)" 
        subtitle="Fast billing, instant credit ledger sync & stock management" 
      />

      {/* Operator PIN Switch Modal */}
      <OperatorSwitchModal open={operatorSwitchOpen} onOpenChange={setOperatorSwitchOpen} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div ref={productsSectionRef} className="lg:col-span-2 flex flex-col space-y-3 scroll-mt-20">
          <div className="flex gap-2 mb-1 shrink-0">
            <Input 
              placeholder="Search item or barcode... (Press Enter to add)" 
              value={search} 
              onChange={(e) => setSearch(e.target.value)} 
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim() !== '') {
                  e.preventDefault();
                  const exactBarcodeMatch = products.find(p => p.barcode === search.trim());
                  if (exactBarcodeMatch) {
                    const added = addToCart(exactBarcodeMatch);
                    setSearch("");
                    if (added) toast.success(`Added: ${exactBarcodeMatch.name}`);
                    return;
                  }
                  
                  if (filtered.length === 1) {
                    const added = addToCart(filtered[0]);
                    setSearch("");
                    if (added) toast.success(`Added: ${filtered[0].name}`);
                  } else if (filtered.length > 1) {
                    toast.error("Multiple items match. Please click the one you want.");
                  } else {
                    toast.error("No product found.");
                  }
                }
              }}
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setCameraScannerOpen(true)}
              className="shrink-0 bg-primary/10 hover:bg-primary/20 border-primary/30 text-primary font-semibold flex items-center gap-1.5 shadow-2xs text-xs px-3"
              title="क्यामेराबाट बारकोड स्क्यान गर्नुहोस् (Scan barcode via camera)"
            >
              <Camera className="h-4 w-4" />
              <span className="hidden sm:inline">Camera Scan</span>
            </Button>
          </div>

          {/* Internal Scrollable Product Grid Container */}
          <div className="lg:max-h-[calc(100vh-210px)] lg:overflow-y-auto lg:pr-1.5 scrollbar-thin scrollbar-thumb-border hover:scrollbar-thumb-primary/30">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pb-4">
              {visibleProducts.map((p) => {
                const totalAvailable = getTotalAvailable(p.id);
                const isLow = totalAvailable > 0 && totalAvailable <= (p.low_stock_threshold || 5);
                const isOut = totalAvailable <= 0;
                const cartItem = cart.find((i) => i.product_id === p.id);
                const inCartQty = cartItem ? Number(cartItem.qty) || 0 : 0;

                return (
                  <button
                    key={p.id}
                    onClick={() => addToCart(p)}
                    disabled={isOut}
                    className={`text-left p-3 rounded-xl shadow-card transition-all duration-200 border outline-none flex flex-col justify-between relative overflow-hidden ${isOut
                        ? "bg-red-50 border-red-200 dark:bg-red-950/30 dark:border-red-900/30 opacity-80 cursor-not-allowed"
                        : inCartQty > 0
                          ? "bg-primary/5 border-primary/50 dark:border-primary/60 active:scale-95 shadow-sm ring-1 ring-primary/30"
                          : isLow
                            ? "bg-orange-50 border-orange-200 dark:bg-orange-950/30 dark:border-orange-900/30 active:scale-95 hover:border-orange-300 dark:hover:border-orange-500/50"
                            : "bg-card border-transparent dark:border-white/5 active:scale-95 hover:border-primary/40 dark:hover:border-primary/40"
                      }`}>
                    {/* In Cart Indicator Badge */}
                    {inCartQty > 0 && (
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1 bg-primary text-primary-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full shadow-xs animate-in zoom-in-75 duration-200">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                        <span>{inCartQty}</span>
                      </div>
                    )}

                    <div>
                      <div className={`font-display text-base truncate pr-6 ${isOut ? "text-red-900 dark:text-red-300" : inCartQty > 0 ? "text-primary font-bold" : isLow ? "text-orange-900 dark:text-orange-300" : ""
                        }`}>{p.name}</div>
                      <div className={`text-xs ${isOut ? "text-red-600 dark:text-red-400 font-bold" : isLow ? "text-orange-600 dark:text-orange-400 font-medium" : "text-muted-foreground"
                        }`}>
                        {isOut ? (p.has_expired_stock ? "ALL STOCK EXPIRED" : "OUT OF STOCK") : `${fmtQty(totalAvailable)} ${p.unit} in stock`}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <span className={`font-semibold ${isOut ? "text-red-700 dark:text-red-400" : isLow ? "text-orange-700 dark:text-orange-400" : "text-primary dark:text-primary-glow"
                        }`}>{fmt(p.sell_price)}</span>
                      {inCartQty > 0 && (
                        <span className="text-[10.5px] font-semibold text-primary/90 bg-primary/10 px-1.5 py-0.5 rounded">
                          In Cart
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="col-span-full text-center text-muted-foreground py-8">
                  {search.trim() ? (lang === "NEP" ? "कुनै सामान फेला परेन (No product found)" : "No matching products found.") : (lang === "NEP" ? "कुनै सामान छैन। पहिले सामान थप्नुहोस्।" : "No products. Add some first.")}
                </div>
              )}
              {filtered.length > displayLimit && (
                <div className="col-span-full pt-3 pb-2 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDisplayLimit(prev => prev + 24)}
                    className="w-full sm:w-auto px-6 py-2.5 border-primary/30 text-primary hover:bg-primary/10 font-semibold shadow-xs transition-all flex items-center justify-center gap-2 mx-auto"
                  >
                    <ChevronDown className="h-4 w-4" />
                    <span>
                      {lang === "NEP"
                        ? `थप २४ वटा सामान देखाउनुहोस् (${visibleProducts.length} / ${filtered.length} वटा देखाइएको)`
                        : `Show More Items (Showing ${visibleProducts.length} of ${filtered.length})`}
                    </span>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        <Card ref={cartSectionRef} className="p-3.5 sm:p-4 shadow-elegant border-0 lg:sticky lg:top-4 h-fit scroll-mt-20">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-border/40">
            <div className="flex items-center gap-2">
              <AnimatedCartIcon itemCount={cart.length} size={22} className="shrink-0" />
              <div className="font-display text-lg sm:text-xl leading-none">Cart</div>
              <span className={cn(
                "text-[11px] font-medium px-2 py-0.5 rounded-full transition-all duration-300",
                cart.length > 0 
                  ? "bg-primary/15 text-primary font-semibold" 
                  : "bg-secondary/80 text-muted-foreground"
              )}>
                {cart.length} {cart.length === 1 ? "item" : "items"}
              </span>
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              {/* Mobile Scroll Back to Products Button */}
              <button
                type="button"
                onClick={scrollToProductsMobile}
                className="lg:hidden flex items-center gap-1 text-[11px] font-semibold text-primary bg-primary/10 hover:bg-primary/20 px-2 py-1 rounded-md active:scale-95 transition-all"
                title="माथि सामान छान्ने ठाउँमा फर्कनुहोस्"
              >
                <ArrowUp className="h-3 w-3" />
                <span>+ सामान थप्नुहोस्</span>
              </button>

              {/* Hold / Resume Draft Bills */}
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={holdCurrentCartAsDraft}
                  className="text-[11px] font-semibold px-2 py-1 rounded-md border border-amber-400/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-all"
                  title="Hold current bill as draft"
                >
                  {lang === "NEP" ? "Hold" : "Hold"}
                </button>
              )}
              {drafts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftsDialogOpen(true)}
                  className="text-[11px] font-semibold px-2 py-1 rounded-md border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 transition-all"
                  title="Open saved draft bills"
                >
                  {lang === "NEP" ? `Drafts (${drafts.length})` : `Drafts (${drafts.length})`}
                </button>
              )}

              {/* Compact Date Picker Popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      "flex items-center gap-1 text-xs px-2 py-1 rounded-md border font-medium transition-all shadow-2xs",
                      billDate
                        ? "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 font-semibold"
                        : "bg-background hover:bg-muted text-muted-foreground hover:text-foreground border-border"
                    )}
                    title="बिक्री बिल मिति परिवर्तन गर्नुहोस्"
                  >
                    <CalendarIcon className={cn("h-3.5 w-3.5 shrink-0", billDate ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")} />
                    <span className="truncate max-w-[90px] sm:max-w-none">{billDate ? billDate : "आज"}</span>
                    <span className="text-[10px] text-muted-foreground">▾</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-72 p-3 space-y-2.5" align="end">
                  <div className="flex items-center justify-between pb-1.5 border-b">
                    <span className="text-xs font-bold text-foreground">बिक्री बिल मिति (Bill Date)</span>
                    {billDate && (
                      <button
                        type="button"
                        onClick={() => setBillDate("")}
                        className="text-[11px] text-primary hover:underline font-semibold"
                      >
                        ✕ Reset (आज)
                      </button>
                    )}
                  </div>

                  {/* Tabs: वि.सं. (नेपाली) vs ई.सं. (AD) */}
                  <div className="grid grid-cols-2 p-0.5 bg-muted/70 rounded-md text-[11px] font-semibold border">
                    <button
                      type="button"
                      onClick={() => setDateMode("bs")}
                      className={cn(
                        "py-1 rounded text-center transition-all",
                        dateMode === "bs"
                          ? "bg-background text-foreground shadow-2xs font-bold"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      वि.सं. (नेपाली मिति)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDateMode("ad")}
                      className={cn(
                        "py-1 rounded text-center transition-all",
                        dateMode === "ad"
                          ? "bg-background text-foreground shadow-2xs font-bold"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      ई.सं. (English AD)
                    </button>
                  </div>

                  {dateMode === "bs" ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-[11px] font-semibold text-foreground">नेपाली मिति छान्नुहोस्:</Label>
                        <button
                          type="button"
                          onClick={() => {
                            const todayParts = adToBsDateParts(new Date());
                            if (todayParts) {
                              handleBsChange(todayParts.year, todayParts.monthIndex, todayParts.day);
                            }
                          }}
                          className="text-[10px] text-primary hover:underline font-medium"
                        >
                          आज (Today)
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <div>
                          <span className="text-[10px] text-muted-foreground block mb-0.5 font-medium">वर्ष (Year)</span>
                          <select
                            value={bsYear}
                            onChange={(e) => handleBsChange(Number(e.target.value), bsMonth, bsDay)}
                            className="w-full h-8 px-1.5 text-xs rounded-md border border-input bg-background font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            {Array.from({ length: 8 }, (_, i) => (adToBsDateParts(new Date())?.year || 2083) + 1 - i).map((y) => (
                              <option key={y} value={y}>{y}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground block mb-0.5 font-medium">महिना (Month)</span>
                          <select
                            value={bsMonth}
                            onChange={(e) => handleBsChange(bsYear, Number(e.target.value), bsDay)}
                            className="w-full h-8 px-1 text-xs rounded-md border border-input bg-background font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            {NEPALI_MONTHS.map((m) => (
                              <option key={m.index} value={m.index}>{m.nepali} ({m.number})</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground block mb-0.5 font-medium">गते (Day)</span>
                          <select
                            value={bsDay}
                            onChange={(e) => handleBsChange(bsYear, bsMonth, Number(e.target.value))}
                            className="w-full h-8 px-1.5 text-xs rounded-md border border-input bg-background font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            {Array.from({ length: getDaysInBSMonth(bsYear, bsMonth) }, (_, i) => i + 1).map((d) => (
                              <option key={d} value={d}>{String(d).padStart(2, "0")}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">ई.सं. (AD) क्यालेन्डर छान्नुहोस्:</Label>
                      <Input
                        type="date"
                        value={billDate}
                        onChange={(e) => setBillDate(e.target.value)}
                        className="h-8 text-xs bg-background font-medium"
                      />
                    </div>
                  )}

                  <p className="text-[10.5px] text-muted-foreground leading-tight">
                    {billDate
                      ? `यो बिक्री बिल ${formatNepaliDate(billDate)} (ई.सं. ${billDate}) मा दर्ता हुनेछ।`
                      : "खाली छोड्दा यो बिल स्वतः आजको समयमा दर्ता हुनेछ।"}
                  </p>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          <div ref={cartListContainerRef} className="space-y-2 max-h-[40vh] overflow-y-auto scroll-smooth">
            {cart.map((i) => (
              <div key={i.product_id} className="bg-secondary rounded-lg p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{i.product_name}</div>
                    {i.available_batches && i.available_batches.length > 1 ? (
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="text-[10px] text-muted-foreground font-semibold uppercase shrink-0">Batch:</span>
                        <Select 
                          value={i.selected_batch_id || "auto"} 
                          onValueChange={(val) => changeCartBatch(i.product_id, val)}
                        >
                          <SelectTrigger className="h-6 text-[10px] px-2 py-0 bg-background/90 border-border/80 text-foreground w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="auto" className="text-xs font-medium">
                              ⚡ Auto (FEFO: Earliest Expiry)
                            </SelectItem>
                            {i.available_batches.map((b) => {
                              const rem = Number(b.remaining_qty) || 0;
                              const isOut = rem <= 0;
                              const isExp = !!(b.expiry_date && new Date(b.expiry_date) < new Date());
                              const isDisabled = isOut || isExp;
                              return (
                                <SelectItem 
                                  key={b.id} 
                                  value={b.id} 
                                  disabled={isDisabled}
                                  className={`text-xs ${isDisabled ? "opacity-50 line-through text-muted-foreground cursor-not-allowed" : ""}`}
                                >
                                  {b.batch_name} {b.expiry_date && formatDateSafe(b.expiry_date) ? `(Exp: ${formatDateSafe(b.expiry_date)})` : ''} · {fmtQty(rem)} in stock {isOut ? '(Out of stock)' : isExp ? '(Expired)' : ''}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      i.earliest_expiry && formatDateSafe(i.earliest_expiry) && (
                        <div className={`text-[10px] truncate mt-0.5 ${i.is_expiring_soon ? "text-amber-600 dark:text-amber-400 font-medium" : "text-muted-foreground"}`}>
                          {i.earliest_batch_name ? `Batch: ${i.earliest_batch_name} · ` : ""}Exp: {formatDateSafe(i.earliest_expiry)}
                        </div>
                      )
                    )}
                  </div>
                  <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive self-start" onClick={() => removeItem(i.product_id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
                <div className="grid grid-cols-[auto_1fr_1fr] gap-x-2 gap-y-1 mt-1 items-end">
                  <div className="space-y-0.5">
                    <Label className="text-[10px] text-muted-foreground uppercase px-1">Qty</Label>
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => setQty(i.product_id, +(Number(i.qty) - 0.5).toFixed(3))}><Minus className="h-3 w-3" /></Button>
                      <Input className="h-7 w-16 text-center text-xs" type="number" step="0.001" value={i.qty ?? ""} onChange={(e) => setQty(i.product_id, e.target.value)} onWheel={(e) => e.currentTarget.blur()} />
                      <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => setQty(i.product_id, +(Number(i.qty) + 0.5).toFixed(3))}><Plus className="h-3 w-3" /></Button>
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <Label className="text-[10px] text-muted-foreground uppercase px-1">Price</Label>
                    <Input className="h-7 text-xs" type="number" step="0.01" value={i.sell_price ?? ""} onChange={(e) => setPrice(i.product_id, e.target.value)} onWheel={(e) => e.currentTarget.blur()} />
                  </div>
                  <div className="space-y-0.5">
                    <Label className="text-[10px] text-primary uppercase font-bold px-1">Total Rs.</Label>
                    <Input 
                      className="h-7 text-xs font-bold border-primary/30 bg-primary/5 focus-visible:ring-primary" 
                      type="number" 
                      step="1" 
                      value={tempAmount?.id === i.product_id ? tempAmount.val : String(Math.round(((Number(i.qty) || 0) * (Number(i.sell_price) || 0)) * 100) / 100)} 
                      onChange={(e) => {
                        setTempAmount({ id: i.product_id, val: e.target.value });
                        setItemAmount(i.product_id, e.target.value);
                      }} 
                      onFocus={(e) => setTempAmount({ id: i.product_id, val: e.target.value })}
                      onBlur={() => setTempAmount(null)}
                      onWheel={(e) => e.currentTarget.blur()} 
                    />
                  </div>
                </div>
              </div>
            ))}
            {cart.length === 0 && <div className="text-center text-muted-foreground text-sm py-6">Tap a product to add</div>}
          </div>

          <div className="my-3 border-t pt-3 space-y-2">
            <div ref={customerContainerRef} className="relative">
              <div className="flex items-center justify-between mb-1">
                <Label className="text-xs font-semibold">Customer (ग्राहक)</Label>
                {customerId !== "walk-in" && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerId("walk-in");
                      setCustomerQuery("");
                      setCustomerSuggestionsOpen(false);
                    }}
                    className="text-[10px] text-primary hover:underline font-medium"
                  >
                    Reset to Walk-in
                  </button>
                )}
              </div>
              <div className="flex gap-2 relative">
                <div className="relative flex-1">
                  <Input
                    placeholder={customerId === "walk-in" ? "Walk-in (Type name or 5-digit phone...)" : "Customer"}
                    value={
                      customerId !== "walk-in"
                        ? `${customers.find((c: any) => c.id === customerId)?.name || "Customer"}${customers.find((c: any) => c.id === customerId)?.phone ? ` (${customers.find((c: any) => c.id === customerId)?.phone})` : ""}`
                        : customerQuery
                    }
                    onChange={(e) => {
                      if (customerId !== "walk-in") {
                        setCustomerId("walk-in");
                      }
                      setCustomerQuery(e.target.value);
                      setCustomerSuggestionsOpen(true);
                    }}
                    onFocus={() => {
                      if (customerQuery.trim().length > 0) {
                        setCustomerSuggestionsOpen(true);
                      }
                    }}
                    className={cn(
                      "pr-7 text-xs font-medium h-9",
                      customerId !== "walk-in" && "border-primary/60 bg-primary/5 text-primary font-semibold"
                    )}
                  />
                  {(customerQuery || customerId !== "walk-in") && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerId("walk-in");
                        setCustomerQuery("");
                        setCustomerSuggestionsOpen(false);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs p-1"
                      title="Clear / Reset to Walk-in"
                    >
                      ✕
                    </button>
                  )}

                  {customerSuggestionsOpen && customerId === "walk-in" && customerQuery.trim().length > 0 && (
                    <div 
                      className="absolute left-0 right-0 top-full mt-1 z-50 bg-popover text-popover-foreground border rounded-lg shadow-xl overflow-hidden max-h-60 overflow-y-auto"
                    >
                      {matchingCustomers.length > 0 ? (
                        <div className="p-1">
                          <div className="px-2 py-1 text-[10px] font-bold text-muted-foreground uppercase tracking-wider border-b">
                            Matching Customers ({matchingCustomers.length})
                          </div>
                          {matchingCustomers.map((c: any) => (
                            <div
                              key={c.id}
                              onClick={() => {
                                setCustomerId(c.id);
                                setCustomerQuery("");
                                setCustomerSuggestionsOpen(false);
                              }}
                              className="px-3 py-2 text-xs rounded-md hover:bg-accent hover:text-accent-foreground cursor-pointer flex items-center justify-between transition-colors"
                            >
                              <div>
                                <div className="font-semibold text-foreground">{c.name}</div>
                                <div className="text-[11px] text-muted-foreground">
                                  {c.phone ? `📱 ${c.phone}` : "No phone"} {c.address ? `• 📍 ${c.address}` : ""}
                                </div>
                              </div>
                              {c.pan && (
                                <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-mono font-medium">
                                  PAN: {c.pan}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-3 text-center text-xs text-muted-foreground">
                          {/^\d+$/.test(customerQuery.trim()) && customerQuery.trim().length < 5 ? (
                            <span>फोन नम्बरबाट खोज्न कम्तीमा ५ अङ्क टाइप गर्नुहोस् ({customerQuery.trim().length}/5)...</span>
                          ) : (
                            <span>कुनै ग्राहक फेला परेन (No customer found)</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <Button 
                  size="icon" 
                  variant="outline" 
                  onClick={() => {
                    const q = customerQuery.trim();
                    const isDigits = /^\d+$/.test(q);
                    setNewCustomerName(isDigits ? "" : q);
                    setNewCustomerPhone(isDigits ? q : "");
                    setNewCustomerPan(buyerPan.trim());
                    setNewCustomerAddress(buyerAddress.trim());
                    setCustomerDialogOpen(true);
                  }} 
                  title="Add New Customer" 
                  className="shrink-0 h-9 w-9"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>



            {shopInfo?.is_vat_registered && (
              <div className="bg-primary/5 border border-primary/20 rounded-xl p-2.5 space-y-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-primary flex items-center gap-1.5">
                      <span>Invoice Format</span>
                      <span className="text-[10px] text-muted-foreground font-normal">(बिल ढाँचा)</span>
                    </Label>
                  </div>
                  <div className="grid grid-cols-2 gap-1 bg-background/90 p-1 rounded-lg border text-xs w-full">
                    <button
                      type="button"
                      onClick={() => setInvoiceType("abbreviated")}
                      className={cn(
                        "px-2 py-1.5 rounded-md text-[11px] font-semibold transition-all text-center truncate flex items-center justify-center",
                        invoiceType === "abbreviated"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                      )}
                    >
                      संक्षिप्त (Abbreviated)
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvoiceType("tax_invoice")}
                      className={cn(
                        "px-2 py-1.5 rounded-md text-[11px] font-semibold transition-all text-center truncate flex items-center justify-center",
                        invoiceType === "tax_invoice"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                      )}
                    >
                      कर बिजक (VAT 13%)
                    </button>
                  </div>
                </div>

                {invoiceType === "tax_invoice" && (
                  <>
                    {/* Saved PAN Preview on Mobile when customer is selected */}
                    {buyerPan && (
                      <div className="sm:hidden flex items-center justify-between text-[11px] bg-background/90 px-2 py-1 rounded border text-muted-foreground">
                        <span>ग्राहक PAN: <strong className="text-foreground">{buyerPan}</strong></span>
                        {buyerAddress && <span className="truncate max-w-[120px]">{buyerAddress}</span>}
                      </div>
                    )}

                    {/* Detailed input fields shown on Tablet / Laptop / Desktop (hidden on small mobile screens to keep Cart short & clean) */}
                    <div className="hidden sm:grid sm:grid-cols-2 gap-2 pt-1.5 border-t border-primary/10">
                      <div className="space-y-1">
                        <Label className="text-[10px] text-primary uppercase font-bold flex items-center justify-between">
                          <span>Buyer PAN (B2B)</span>
                          <span className="text-[9px] font-normal text-muted-foreground lowercase">optional</span>
                        </Label>
                        <Input
                          placeholder="९-अङ्कको PAN (ऐच्छिक)"
                          maxLength={9}
                          className="h-7 text-xs bg-background font-medium"
                          value={buyerPan}
                          onChange={(e) => setBuyerPan(e.target.value.replace(/\D/g, '').slice(0, 9))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-primary uppercase font-bold flex items-center justify-between">
                          <span>Buyer Address</span>
                          <span className="text-[9px] font-normal text-muted-foreground lowercase">optional</span>
                        </Label>
                        <Input
                          placeholder="ठेगाना (ऐच्छिक)"
                          className="h-7 text-xs bg-background font-medium"
                          value={buyerAddress}
                          onChange={(e) => setBuyerAddress(e.target.value)}
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Payment</Label>
                <Select value={paymentMode} onValueChange={(v: any) => setPaymentMode(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="cash" size={16} />
                        <span>Cash</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="credit">
                      <div className="flex items-center gap-2">
                        <span className="text-sm">📝</span>
                        <span>Credit (Udhaar)</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="esewa">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="esewa" size={16} />
                        <span>eSewa</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="khalti">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="khalti" size={16} />
                        <span>Khalti</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="bank">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="bank" size={16} />
                        <span>Bank / QR</span>
                      </div>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Amount Paid</Label>
                <Input type="number" step="0.01" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} onWheel={(e) => e.currentTarget.blur()} />
              </div>
            </div>
            {paymentMode === "credit" && Number(amountPaid || 0) > 0 && (
              <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/90 dark:border-emerald-800/50 rounded-lg p-2.5 space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
                <Label className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                  <span>Paid Via (अंश भुक्तानी माध्यम)</span>
                  <span className="text-[10px] uppercase font-semibold text-emerald-600 dark:text-emerald-400">{partialMode}</span>
                </Label>
                <Select value={partialMode} onValueChange={(v) => setPartialMode(v)}>
                  <SelectTrigger className="h-8 text-xs font-medium bg-background border-emerald-300 dark:border-emerald-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="cash" size={16} />
                        <span>Cash (नगद)</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="esewa">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="esewa" size={16} />
                        <span>eSewa</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="khalti">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="khalti" size={16} />
                        <span>Khalti</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="bank">
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon mode="bank" size={16} />
                        <span>Bank / QR</span>
                      </div>
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10.5px] text-emerald-700/90 dark:text-emerald-400/90 font-medium">
                  बाँकी रकम (रु. {Math.max(0, total - Number(amountPaid || 0)).toFixed(2)}) ग्राहकको उधारो (Due) खातामा चढ्नेछ।
                </p>
              </div>
            )}
            {(paymentMode === "cash" || (paymentMode === "credit" && Number(amountPaid || 0) > 0 && partialMode === "cash")) && (
              <div>
                <Label className="text-xs">Tendered Cash (Optional — For Change)</Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="e.g. 2000 (if larger note given)"
                  value={tendered}
                  onChange={(e) => setTendered(e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()}
                />
              </div>
            )}
            <div>
              <div className="flex items-center justify-between mb-1">
                <Label className="text-xs font-semibold">Discount (छुट)</Label>
                <div className="flex items-center rounded-lg border border-border bg-muted/60 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountType("flat");
                    }}
                    className={cn(
                      "px-2 py-0.5 rounded-md transition-all cursor-pointer",
                      discountType === "flat"
                        ? "bg-background text-foreground font-bold shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    रु Flat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountType("percent");
                    }}
                    className={cn(
                      "px-2 py-0.5 rounded-md transition-all cursor-pointer",
                      discountType === "percent"
                        ? "bg-background text-foreground font-bold shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    % Percent
                  </button>
                </div>
              </div>
              <div className="relative">
                <Input
                  type="number"
                  step={discountType === "percent" ? "0.1" : "0.01"}
                  min="0"
                  max={discountType === "percent" ? 100 : undefined}
                  placeholder={discountType === "percent" ? "0 %" : "0"}
                  value={discount}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (discountType === "percent" && Number(val) > 100) return;
                    setDiscount(val);
                  }}
                  onWheel={(e) => e.currentTarget.blur()}
                  className={cn(
                    "text-xs transition-all",
                    discountType === "percent" && typedDiscount > 0 && "pr-24"
                  )}
                />
                {discountType === "percent" && typedDiscount > 0 && (
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/60 dark:border-emerald-800/40 px-1.5 py-0.5 rounded pointer-events-none">
                    = {fmt(discountNum)}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1 mb-2 text-sm">
            {discountNum > 0 && (
              <>
                <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>{fmt(subtotal)}</span></div>
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-medium">
                  <span>Discount {discountType === "percent" && typedDiscount > 0 ? `(${typedDiscount}%)` : ""}</span>
                  <span>− {fmt(discountNum)}</span>
                </div>
              </>
            )}
            {shopInfo?.is_vat_registered && invoiceType === "tax_invoice" && (
              <div className="pt-1 border-t text-xs space-y-1 text-muted-foreground">
                {calcNonTaxable > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-medium">
                    <span>Non-Taxable (कर छुट)</span>
                    <span>{fmt(calcNonTaxable)}</span>
                  </div>
                )}
                <div className="flex justify-between"><span>Taxable Amount (करयोग्य)</span><span>{fmt(calcTaxableNet)}</span></div>
                <div className="flex justify-between"><span>+13% VAT</span><span className="text-primary font-semibold">+ {fmt(vatAmountCalc)}</span></div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between bg-gradient-primary text-primary-foreground rounded-xl p-3 mb-3">
            <span className="font-medium">{shopInfo?.is_vat_registered && invoiceType === "tax_invoice" ? "Total (VAT Incl.)" : "Total"}</span>
            <span className="font-display text-2xl">{fmt(total)}</span>
          </div>

          {customerId !== "walk-in" && (amountPaid !== "" ? Number(amountPaid) : total) < total && (
            <div className="flex items-center justify-between bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 mb-3 text-amber-600 dark:text-amber-400">
              <div className="space-y-0.5">
                <div className="text-xs font-bold uppercase tracking-wider">Remaining Due</div>
                <div className="text-[11px] opacity-80">Added to {customers.find((c: any) => c.id === customerId)?.name || "customer"}'s ledger</div>
              </div>
              <span className="font-display text-xl font-bold">
                {fmt(total - Number(amountPaid || 0))}
              </span>
            </div>
          )}

          {paymentMode === "cash" && Number(tendered || 0) > 0 && (() => {
            const effectiveCashPaid = amountPaid !== "" ? Number(amountPaid) : total;
            const tenderedNum = Number(tendered);
            const isChange = tenderedNum >= effectiveCashPaid;
            const diff = Math.abs(tenderedNum - effectiveCashPaid);
            return (
              <div className="flex items-center justify-between bg-accent/20 border border-accent rounded-xl p-3 mb-3">
                <span className="font-medium text-sm">
                  {isChange ? "Change to Return" : "Short by"}
                </span>
                <span className="font-display text-xl text-foreground">
                  {fmt(diff)}
                </span>
              </div>
            );
          })()}

          <Button disabled={busy || cart.length === 0} onClick={checkout}
            className="w-full bg-accent text-accent-foreground hover:opacity-90 shadow-soft h-12 text-base font-semibold">
            {busy ? "Processing..." : "Complete Sale"}
          </Button>
        </Card>
      </div>
      {/* Dialogs */}
      <Dialog open={customerDialogOpen} onOpenChange={setCustomerDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Customer</DialogTitle>
            <DialogDescription>Add a new customer accounts.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div><Label>Name *</Label><Input value={newCustomerName} onChange={(e) => setNewCustomerName(e.target.value)} placeholder="Full Name" /></div>
            <div><Label>Phone (Optional)</Label><Input value={newCustomerPhone} onChange={(e) => setNewCustomerPhone(e.target.value)} placeholder="Mobile Number" /></div>
            <div className="grid grid-cols-2 gap-2">
              {shopInfo?.is_vat_registered && (
                <div>
                  <Label>PAN No. (Optional · B2B)</Label>
                  <Input 
                    placeholder="९-अङ्कको PAN" 
                    maxLength={9} 
                    value={newCustomerPan} 
                    onChange={(e) => setNewCustomerPan(e.target.value.replace(/\D/g, '').slice(0, 9))} 
                  />
                </div>
              )}
              <div className={shopInfo?.is_vat_registered ? "" : "col-span-2"}>
                <Label>Address (Optional)</Label>
                <Input 
                  placeholder="Location / Address" 
                  value={newCustomerAddress} 
                  onChange={(e) => setNewCustomerAddress(e.target.value)} 
                />
              </div>
            </div>
            <Button onClick={saveNewCustomer} disabled={busyCustomer} className="w-full bg-gradient-primary text-primary-foreground">
              {busyCustomer ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Saving...
                </>
              ) : (
                "Save"
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Camera Barcode Scanner Modal */}
      {/* Draft Bills Dialog */}
      <Dialog open={draftsDialogOpen} onOpenChange={setDraftsDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{lang === "NEP" ? "सुरक्षित गरिएका Draft बिलहरू" : "Saved Draft Bills"}</DialogTitle>
            <DialogDescription>
              {lang === "NEP"
                ? "अधूरो बिल फेरि खोलेर पूरा गर्नुहोस् (स्टक वा बिल नम्बरमा असर पर्दैन)।"
                : "Resume a held bill to complete checkout. Drafts do not consume invoice numbers."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {drafts.map(d => (
              <div key={d.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-muted/30 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{d.label}</div>
                  <div className="text-[10px] text-muted-foreground font-mono">
                    {format(new Date(d.createdAt), "dd MMM hh:mm a")} · {fmt(d.total)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button size="sm" className="h-7 text-[11px] px-2.5" onClick={() => resumeDraft(d)}>
                    {lang === "NEP" ? "खोल्नुहोस्" : "Resume"}
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-500" onClick={() => deleteDraft(d.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            {drafts.length === 0 && (
              <div className="text-center text-xs text-muted-foreground py-4">No drafts saved.</div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <CameraBarcodeScannerModal
        open={cameraScannerOpen}
        onClose={() => setCameraScannerOpen(false)}
        onScan={handleCameraScan}
        cartItemCount={cart.length}
        cartTotalQty={cart.reduce((sum, item) => sum + (Number(item.qty) || 0), 0)}
      />
    </div>
  );
};

export default POS;
