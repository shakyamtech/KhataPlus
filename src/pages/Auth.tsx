import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { auth, db } from "@/lib/firebase";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from "firebase/auth";
import { doc, setDoc, getDoc, updateDoc, collection, query, where, getDocs } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { BookText, Eye, EyeOff, Leaf, ShoppingBag, BarChart3, Users, Boxes, Sparkles, CheckCircle2, Smartphone, Laptop, Tablet, QrCode, ShieldCheck, Receipt } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { InstallAppModal } from "@/components/InstallAppModal";
import { InstallAppQRCard } from "@/components/InstallAppQRCard";
import { SplashScreen } from "@/components/SplashScreen";

import { verifyStaffLogin, getStaffAuthPassword, ensureStaffAuthAccount, storeStaffSession, clearStoredStaffSession } from "@/lib/staff";

const emailOrPhoneSchema = z.string().trim().min(3, "Invalid email or phone").max(255);
const emailSchema = z.string().trim().email("Invalid email").max(255);
const pwSchema = z.string().min(4, "Min 4 characters/PIN").max(100);

const Auth = () => {
  const navigate = useNavigate();
  const { user, loginStaff } = useAuth();
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shopName, setShopName] = useState("");
  const [shopPhone, setShopPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [panNo, setPanNo] = useState("");
  const [taxType, setTaxType] = useState<"pan" | "vat">("pan");
  const [shopAddress, setShopAddress] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [showLoginSplash, setShowLoginSplash] = useState(false);
  const [loginSplashShop, setLoginSplashShop] = useState("");
  const { lang, setLang, t } = useLanguage();

  const changeLang = (l: "ENG" | "NEP") => {
    setLang(l);
  };

  const PasswordField = (
    <div>
      <Label className="text-foreground/90 font-medium mb-1.5 block">{t.password} / 4-Digit PIN</Label>
      <div className="relative">
        <Input
          type={showPw ? "text" : "password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={4}
          className="pr-10 bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
          autoComplete="current-password"
          placeholder={lang === "NEP" ? "पासवर्ड वा ४-अङ्कको PIN" : "Password or 4-digit Staff PIN"}
        />
        <button
          type="button"
          onClick={() => setShowPw((v) => !v)}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 transition-colors"
          aria-label={showPw ? "Hide password" : "Show password"}
        >
          {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );

  const featureCardsJSX = (
    <div className="grid grid-cols-2 gap-2.5 pt-0.5">
      <div className="p-2.5 rounded-xl bg-white/40 dark:bg-secondary/30 backdrop-blur-sm border border-border/40 flex items-start gap-2.5 shadow-soft">
        <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0">
          <ShoppingBag className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-bold text-xs text-foreground">{t.posTitle}</h2>
          <p className="text-[11px] text-muted-foreground leading-tight">{t.posDesc}</p>
        </div>
      </div>

      <div className="p-2.5 rounded-xl bg-white/40 dark:bg-secondary/30 backdrop-blur-sm border border-border/40 flex items-start gap-2.5 shadow-soft">
        <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0">
          <BarChart3 className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-bold text-xs text-foreground">{t.profitTitle}</h2>
          <p className="text-[11px] text-muted-foreground leading-tight">{t.profitDesc}</p>
        </div>
      </div>

      <div className="p-2.5 rounded-xl bg-white/40 dark:bg-secondary/30 backdrop-blur-sm border border-border/40 flex items-start gap-2.5 shadow-soft">
        <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0">
          <Users className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-bold text-xs text-foreground">{t.ledgerTitle}</h2>
          <p className="text-[11px] text-muted-foreground leading-tight">{t.ledgerDesc}</p>
        </div>
      </div>

      <div className="p-2.5 rounded-xl bg-white/40 dark:bg-secondary/30 backdrop-blur-sm border border-border/40 flex items-start gap-2.5 shadow-soft">
        <div className="p-1.5 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 mt-0.5 shrink-0">
          <Boxes className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-bold text-xs text-foreground">{t.inventoryTitle || t.recipeTitle}</h2>
          <p className="text-[11px] text-muted-foreground leading-tight">{t.inventoryDesc || t.recipeDesc}</p>
        </div>
      </div>
    </div>
  );

  useEffect(() => { 
    if (user && !showLoginSplash) {
      navigate("/", { replace: true }); 
    }
  }, [user, navigate, showLoginSplash]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      emailOrPhoneSchema.parse(email); pwSchema.parse(password);
    } catch (err: any) { toast.error(err.errors?.[0]?.message ?? "Invalid input"); return; }
    setLoading(true);

    try {
      let cleanEmail = email.trim().toLowerCase();
      const enteredPassword = password.trim();

      // If user typed a phone number, resolve their staff email from Firestore
      if (/^\+?\d{7,15}$/.test(cleanEmail)) {
        try {
          const [sByPhone, pByPhone] = await Promise.all([
            getDocs(query(collection(db, "staff_members"), where("phone", "==", cleanEmail))),
            getDocs(query(collection(db, "profiles"), where("phone", "==", cleanEmail)))
          ]);
          const foundEmail = sByPhone.docs[0]?.data()?.email || pByPhone.docs[0]?.data()?.email;
          if (foundEmail) {
            cleanEmail = foundEmail.toLowerCase().trim();
          }
        } catch (phErr) {
          console.warn("Phone lookup warning:", phErr);
        }
      }

      const passwordsToTry = [
        enteredPassword,
        getStaffAuthPassword(enteredPassword)
      ];

      let userCredential = null;
      let lastError: any = null;

      // 1. Try standard sign-in (or with padded PIN)
      for (const pw of passwordsToTry) {
        try {
          userCredential = await signInWithEmailAndPassword(auth, cleanEmail, pw);
          break;
        } catch (err: any) {
          lastError = err;
        }
      }

      // 2. If user wasn't found in Auth or wrong password (e.g. PIN changed recently), run self-healing sync
      if (!userCredential && (
        lastError?.code === "auth/user-not-found" || 
        lastError?.code === "auth/invalid-credential" ||
        lastError?.code === "auth/wrong-password"
      )) {
        const autoAuthResult = await ensureStaffAuthAccount(cleanEmail, enteredPassword);
        if (autoAuthResult.success) {
          for (const pw of passwordsToTry) {
            try {
              userCredential = await signInWithEmailAndPassword(auth, cleanEmail, pw);
              break;
            } catch (err2) {
              // keep going
            }
          }
        }
      }

      if (!userCredential) {
        throw lastError || new Error("Invalid email or password/PIN");
      }

      try {
        await updateDoc(doc(db, "profiles", userCredential.user.uid), {
          updated_at: new Date().toISOString()
        });
      } catch (presErr) {
        console.warn("Failed to update presence during sign in:", presErr);
      }

      let sName = "My Shop";
      try {
        const pSnap = await getDoc(doc(db, "profiles", userCredential.user.uid));
        if (pSnap.exists()) {
          const pData = pSnap.data();
          const isBanned = Boolean(pData.banned_until && new Date(pData.banned_until) > new Date());
          const isInactive = pData.status === "inactive";
          if (isBanned || isInactive) {
            await signOut(auth);
            clearStoredStaffSession();
            throw new Error(
              lang === "NEP"
                ? "तपाईंको खाता निष्क्रिय वा निलम्बित (Suspended) गरिएको छ। कृपया पसलको साहुजी वा एडमिनसँग सम्पर्क गर्नुहोस्।"
                : "Your account has been suspended. Please contact your shop owner or administrator."
            );
          }

          sName = pData.shop_name || "My Shop";
          localStorage.setItem("khataplus_shop_name", sName);

          if (pData.is_staff) {
            // Strict Active PIN Verification: ensure old/previous PINs are blocked
            const currentPin = pData.pin || "";
            if (currentPin && enteredPassword !== currentPin) {
              await signOut(auth);
              clearStoredStaffSession();
              throw new Error(
                lang === "NEP"
                  ? "तपाईंको PIN परिवर्तन भइसकेको छ। कृपया हालको नयाँ PIN प्रयोग गर्नुहोस्।"
                  : "Your PIN has been changed. Please use your current updated PIN."
              );
            }

            const staffObj = {
              id: pData.staff_id || userCredential.user.uid,
              owner_id: pData.owner_id || userCredential.user.uid,
              shop_name: sName,
              name: pData.full_name || cleanEmail.split("@")[0],
              email: pData.email || cleanEmail,
              role: pData.role || "cashier",
              status: pData.status || "active",
              pin: currentPin || enteredPassword,
              created_at: pData.created_at || new Date().toISOString()
            };
            storeStaffSession(staffObj as any);
            toast.success(
              lang === "NEP" 
                ? `🎉 स्वागत छ, ${staffObj.name}! (${staffObj.role.toUpperCase()})` 
                : `Welcome back, ${staffObj.name}!`
            );
          }
        }
      } catch (err: any) {
        if (
          err.message && (
            err.message.includes("suspended") ||
            err.message.includes("निलम्बित") ||
            err.message.includes("परिवर्तन") ||
            err.message.includes("PIN")
          )
        ) {
          throw err;
        }
      }

      setLoginSplashShop(sName);
      setShowLoginSplash(true);
    } catch (error: any) {
      if (error.code === "auth/too-many-requests") {
        toast.error(
          lang === "NEP" 
            ? "धेरै पटक गलत प्रयास गरिएकाले यो खाता अस्थायी रूपमा ब्लक भएको छ। कृपया ५-१० मिनेट पर्खनुहोस् वा साहुजीलाई PIN रिसेट गर्न भन्नुहोस्।" 
            : "Too many failed attempts. Access temporarily disabled. Please wait a few minutes or reset PIN."
        );
      } else if (error.code === "auth/invalid-credential" || error.code === "auth/user-not-found" || error.code === "auth/wrong-password") {
        toast.error(
          lang === "NEP" 
            ? "इमेल वा पासवर्ड/PIN मिलेन। कृपया सही PIN प्रविष्ट गर्नुहोस्।" 
            : "Invalid email or password/PIN"
        );
      } else {
        toast.error(error.message || "लगइन गर्न असफल भयो (Sign in failed)");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      emailSchema.parse(email); pwSchema.parse(password);
    } catch (err: any) { toast.error(err.errors?.[0]?.message ?? "Invalid input"); return; }
    setLoading(true);
    const chosenShop = shopName.trim() || "My Shop";
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      
      // Create profile in Firestore
      await setDoc(doc(db, "profiles", userCredential.user.uid), {
        id: userCredential.user.uid,
        email: email,
        full_name: fullName,
        shop_name: chosenShop,
        shop_phone: shopPhone.trim() || null,
        shop_address: shopAddress.trim() || null,
        pan_no: panNo,
        tax_type: taxType,
        is_vat_registered: taxType === "vat",
        migrated_to_batches: true,
        plan: "trial",
        subscription_status: "trial",
        trial_ends_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      
      localStorage.setItem("khataplus_shop_name", chosenShop);
      setLoginSplashShop(chosenShop);
      setShowLoginSplash(true);
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) return toast.error("Please enter your email address first.");
    try {
      await sendPasswordResetEmail(auth, email);
      toast.success("Password reset link sent! Please check your email.");
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-gradient-hero animate-bg-shift p-4 relative overflow-hidden font-sans">
      
      {/* Noise filter to prevent banding on Auth page only */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.02] dark:opacity-[0.035] z-0" style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E\")" }} />
      
      {/* Floating English / Nepali Language Switcher & Mobile App Button */}
      <div className="absolute top-4 right-4 z-50 flex items-center gap-2">
        <button
          onClick={() => setInstallModalOpen(true)}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/70 dark:bg-secondary/60 backdrop-blur-md border border-white/40 dark:border-white/10 text-xs font-semibold text-foreground shadow-soft hover:bg-primary hover:text-primary-foreground transition-all duration-300 active:scale-95"
        >
          <QrCode className="h-3.5 w-3.5" />
          <span>{lang === "NEP" ? "एप इन्स्टल (QR)" : "Get App (QR)"}</span>
        </button>

        <div className="flex bg-white/60 dark:bg-black/40 backdrop-blur-md p-1 rounded-full border border-white/30 dark:border-white/10 shadow-soft">
          <button
            onClick={() => changeLang("ENG")}
            className={`px-3 py-1 text-xs font-semibold rounded-full transition-all duration-200 ${
              lang === "ENG"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            ENG
          </button>
          <button
            onClick={() => changeLang("NEP")}
            className={`px-3 py-1 text-xs font-semibold rounded-full transition-all duration-200 ${
              lang === "NEP"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            नेपाली
          </button>
        </div>
      </div>

      {/* Decorative ambient blurred orbs */}
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-primary/20 rounded-full blur-[100px] pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-accent/20 rounded-full blur-[100px] pointer-events-none" />

      {/* Main 2-Column Responsive Layout */}
      <div className="w-full max-w-5xl z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center my-auto py-2">
        
        {/* Left Column: Branding Showcase, IRD Banner & Features */}
        <div className="lg:col-span-6 flex flex-col justify-center space-y-4 lg:space-y-6">
          <div className="space-y-2 lg:space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-primary/10 border border-primary/20 backdrop-blur-md">
                <div className="p-1 rounded-full bg-primary/20">
                  <BookText className="h-4 w-4 text-primary" />
                </div>
                <span className="text-sm font-bold tracking-tight text-foreground">KhataPlus</span>
                <span className="text-[10px] uppercase tracking-wider font-extrabold px-1.5 py-0.5 rounded bg-primary text-primary-foreground">
                  Shop POS
                </span>
              </div>
            </div>

            <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-extrabold text-foreground tracking-tight leading-[1.15] pt-1">
              {t.brandTitle}
            </h1>

            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-lg">
              {t.brandDesc}
            </p>
          </div>

          {/* IRD Standards Highlight Banner */}
          <div className="p-3 rounded-xl bg-gradient-to-r from-emerald-500/10 via-primary/5 to-blue-500/10 border border-emerald-500/30 backdrop-blur-sm flex items-center justify-between shadow-soft">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 shrink-0">
                <Receipt className="h-4 w-4" />
              </div>
              <div>
                <h3 className="font-bold text-xs text-foreground flex items-center gap-1.5">
                  {t.irdTitle}
                  <span className="text-[9px] font-extrabold px-1.5 py-0.5 bg-emerald-600 text-white rounded tracking-wide">
                    अनुसूची ८, ९ र १०
                  </span>
                </h3>
                <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
                  {t.irdDesc}
                </p>
              </div>
            </div>
          </div>

          {/* Desktop Feature Cards */}
          <div className="hidden lg:block">
            {featureCardsJSX}
          </div>

          {/* Scannable Mobile Install App Card */}
          <div className="hidden lg:block pt-1.5">
            <InstallAppQRCard onOpenGuide={() => setInstallModalOpen(true)} />
          </div>
        </div>

        {/* Right Column: Modern Glassmorphic Login/Register Card with Corner Sash Ribbon */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto relative space-y-4">
          <Card className="p-5 sm:p-6 shadow-2xl backdrop-blur-xl bg-white/80 dark:bg-card/75 border border-white/60 dark:border-white/10 rounded-2xl relative overflow-hidden transition-all duration-300">
            {/* Model 1: Authentic Bold Corner Sash Ribbon */}
            <div className="absolute top-0 right-0 w-36 h-36 overflow-hidden pointer-events-none z-30">
              <div className="absolute top-7 -right-11 w-44 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 text-white text-center py-1.5 shadow-xl transform rotate-45 border-y border-white/30 backdrop-blur-md">
                <div className="flex items-center justify-center gap-1 text-[10px] font-extrabold uppercase tracking-wider leading-tight text-white drop-shadow">
                  <ShieldCheck className="h-3 w-3 text-white" />
                  <span>100% SECURE</span>
                </div>
                <div className="text-[7.5px] font-bold text-emerald-100 uppercase tracking-widest leading-none opacity-95 mt-0.5">
                  CLOUD SYNCED
                </div>
              </div>
            </div>

            <div className="mb-4 pr-12">
              <h2 className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {t.welcome}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.access}
              </p>

              {/* Multi-Device Support Pill */}
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary/80 border border-border/50 text-[10px] font-semibold text-muted-foreground mt-2">
                <span className="flex items-center gap-0.5 text-foreground"><Laptop className="h-3 w-3 text-primary" /> Laptop</span>
                <span>·</span>
                <span className="flex items-center gap-0.5 text-foreground"><Smartphone className="h-3 w-3 text-primary" /> Mobile/Tab</span>
                <span>·</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">Android & iOS</span>
              </div>
            </div>

            <Tabs defaultValue="signin" className="w-full">
              <TabsList className="grid w-full grid-cols-2 mb-4 p-1 bg-black/5 dark:bg-secondary/60 rounded-xl">
                <TabsTrigger value="signin" className="rounded-lg text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm transition-all duration-200 py-1.5">
                  {t.signin}
                </TabsTrigger>
                <TabsTrigger value="signup" className="rounded-lg text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm transition-all duration-200 py-1.5">
                  {t.createAccount}
                </TabsTrigger>
              </TabsList>

              {/* Sign In Form */}
              <TabsContent value="signin">
                <form onSubmit={handleSignIn} className="space-y-3.5">
                  <div>
                    <Label className="text-foreground/90 font-medium mb-1.5 block">{t.email}</Label>
                    <Input 
                      type="email" 
                      value={email} 
                      onChange={(e) => setEmail(e.target.value)} 
                      required 
                      autoComplete="email"
                      placeholder={t.emailPlaceholder}
                      className="bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                    />
                  </div>

                  <div>
                    {PasswordField}
                    <div className="flex justify-end mt-1.5">
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        className="text-[11px] text-muted-foreground hover:text-primary transition-colors underline-offset-4 hover:underline"
                      >
                        {t.forgotPw}
                      </button>
                    </div>
                  </div>

                  <Button type="submit" disabled={loading} className="w-full bg-gradient-primary text-primary-foreground hover:opacity-90 shadow-soft h-11 font-medium rounded-xl text-sm transition-transform active:scale-95 duration-200 mt-2">
                    {loading ? t.processing : t.signInBtn}
                  </Button>
                </form>
              </TabsContent>

              {/* Sign Up Form */}
              <TabsContent value="signup">
                <form onSubmit={handleSignUp} className="flex flex-col">
                  <div className="space-y-3 max-h-[46vh] overflow-y-auto px-1.5 pb-2">
                    <div>
                      <Label className="text-foreground/90 font-medium mb-1.5 block">{t.yourName}</Label>
                      <Input 
                        value={fullName} 
                        onChange={(e) => setFullName(e.target.value)} 
                        required 
                        autoComplete="name"
                        placeholder={t.namePlaceholder} 
                        className="bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                      />
                    </div>
                    <div>
                      <Label className="text-foreground/90 font-medium mb-1.5 block">{t.shopName}</Label>
                      <Input 
                        value={shopName} 
                        onChange={(e) => setShopName(e.target.value)} 
                        required 
                        autoComplete="organization"
                        placeholder={t.shopPlaceholder} 
                        className="bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                      />
                    </div>
                    <div>
                      <Label className="text-foreground/90 font-medium mb-1.5 block">{t.shopPhone} <span className="text-[10px] text-muted-foreground font-normal">{t.shopPhoneOptional}</span></Label>
                      <Input 
                        value={shopPhone} 
                        onChange={(e) => setShopPhone(e.target.value)} 
                        placeholder={t.shopPhonePlaceholder} 
                        autoComplete="tel"
                        className="bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                      />
                    </div>
                    <div>
                      <Label className="text-foreground/90 font-medium mb-1.5 block">
                        {lang === "NEP" ? "पसलको ठेगाना" : "Shop Address"} <span className="text-[10px] text-muted-foreground font-normal">{t.shopPhoneOptional}</span>
                      </Label>
                      <Input 
                        value={shopAddress} 
                        onChange={(e) => setShopAddress(e.target.value)} 
                        placeholder={lang === "NEP" ? "जस्तै: नयाँ सडक, काठमाडौं" : "e.g. New Road, Kathmandu"} 
                        autoComplete="street-address"
                        className="bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-foreground/90 font-medium block text-xs">
                        {lang === "NEP" ? "व्यवसाय दर्ता प्रकार (Business Type)" : "Business Registration Type"}
                      </Label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setTaxType("pan")}
                          className={`p-2 rounded-xl text-left border transition-all ${
                            taxType === "pan" 
                              ? "bg-primary/10 border-primary text-primary font-bold shadow-sm" 
                              : "bg-white/50 dark:bg-secondary/40 border-border/50 text-muted-foreground hover:border-primary/40"
                          }`}
                        >
                          <div className="text-xs font-bold">PAN (Non-VAT)</div>
                          <div className="text-[10px] opacity-80 font-normal">
                            {lang === "NEP" ? "सामान्य प्यान पसल" : "Retail & POS bills"}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setTaxType("vat")}
                          className={`p-2 rounded-xl text-left border transition-all ${
                            taxType === "vat" 
                              ? "bg-primary/10 border-primary text-primary font-bold shadow-sm" 
                              : "bg-white/50 dark:bg-secondary/40 border-border/50 text-muted-foreground hover:border-primary/40"
                          }`}
                        >
                          <div className="text-xs font-bold">VAT (13%)</div>
                          <div className="text-[10px] opacity-80 font-normal">
                            {lang === "NEP" ? "कर बिजक (Tax Invoice)" : "Full 13% Tax Invoices"}
                          </div>
                        </button>
                      </div>
                    </div>

                    <div>
                      <Label className="text-foreground/90 font-medium mb-1.5 block">
                        {taxType === "vat" ? (lang === "NEP" ? "PAN / VAT नम्बर (९ अंक)" : "VAT / PAN No. (9 Digits)") : t.panNo}{" "}
                        <span className="text-[10px] text-muted-foreground font-normal">{t.panOptional}</span>
                      </Label>
                      <Input 
                        value={panNo} 
                        onChange={(e) => setPanNo(e.target.value)} 
                        placeholder={taxType === "vat" ? "e.g. 601234567" : t.panPlaceholder} 
                        autoComplete="off"
                        className="bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                      />
                    </div>
                    <div>
                      <Label className="text-foreground/90 font-medium mb-1.5 block">{t.email}</Label>
                      <Input 
                        type="email" 
                        value={email} 
                        onChange={(e) => setEmail(e.target.value)} 
                        required 
                        autoComplete="email"
                        placeholder={t.emailPlaceholder} 
                        className="bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                      />
                    </div>
                    <div>
                      <Label className="text-foreground/90 font-medium mb-1.5 block">{t.password}</Label>
                      <div className="relative">
                        <Input
                          type={showPw ? "text" : "password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                          minLength={6}
                          className="pr-10 bg-white/70 border-border/60 focus:bg-white transition-all duration-300 dark:bg-secondary/40 dark:border-border/30 dark:focus:bg-secondary/80 dark:text-foreground"
                          autoComplete="new-password"
                          placeholder={t.pwPlaceholder}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPw((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 transition-colors"
                          aria-label={showPw ? "Hide password" : "Show password"}
                        >
                          {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="px-1.5 shrink-0 pt-2 border-t border-border/30">
                    <Button type="submit" disabled={loading} className="w-full bg-gradient-primary text-primary-foreground hover:opacity-90 shadow-soft h-11 font-medium rounded-xl text-sm transition-transform active:scale-95 duration-200">
                      {loading ? t.creating : t.createBtn}
                    </Button>
                  </div>
                </form>
              </TabsContent>
            </Tabs>
          </Card>

          {/* Mobile Only: 4 Feature Cards Placed Below Login Card */}
          <div className="block lg:hidden pt-2">
            <div className="text-center mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                {lang === "NEP" ? "🌟 मुख्य विशेषताहरू (Features)" : "🌟 Key Capabilities"}
              </span>
            </div>
            {featureCardsJSX}
          </div>
        </div>
      </div>

      {/* Public Developer & Support Footer (SEO & Trust) */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto mt-6 pt-3 pb-2 px-4 border-t border-border/40 text-center text-[11px] text-muted-foreground space-y-1">
        <p>
          Developed &amp; Managed by{" "}
          <a
            href="https://shakyamahesh.com.np"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-foreground hover:text-primary underline underline-offset-2"
          >
            Mahesh Shakya
          </a>
          {" "}· Lagankhel, Lalitpur, Nepal
        </p>
        <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5">
          <a href="tel:+977015430967" className="hover:text-primary">Tel: 01-5430967</a>
          <span>·</span>
          <a href="https://wa.me/9779851180556" target="_blank" rel="noopener noreferrer" className="hover:text-primary">WhatsApp: +977-9851180556</a>
          <span>·</span>
          <span>Daily: 7:00 AM – 8:00 PM NPT</span>
        </p>
        <p className="text-[10px] opacity-70">© 2026 KhataPlus POS &amp; Accounting · Built in Nepal</p>
      </footer>

      {/* Reusable Install App Modal */}
      <InstallAppModal open={installModalOpen} onOpenChange={setInstallModalOpen} />

      {/* Dynamic Personalized Shop Preloader Splash */}
      {showLoginSplash && (
        <SplashScreen 
          customShopName={loginSplashShop} 
          onFinished={() => navigate("/")} 
          duration={2200}
        />
      )}
    </div>
  );
};

export default Auth;
