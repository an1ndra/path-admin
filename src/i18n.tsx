import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "en" | "hi" | "bn";

const KEY = "path.admin.lang";

const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
  { id: "bn", label: "বাংলা" },
];

/** Shell, navigation and the shared pages. Unknown keys fall back to the English key. */
const STRINGS: Record<Exclude<Lang, "en">, Record<string, string>> = {
  hi: {
    Operate: "संचालन",
    Configure: "कॉन्फ़िगर",
    Dashboard: "डैशबोर्ड",
    Usage: "उपयोग",
    "End users": "अंतिम उपयोगकर्ता",
    Audit: "ऑडिट",
    Routes: "रूट",
    "Client keys": "क्लाइंट कुंजियाँ",
    Providers: "प्रदाता",
    "IP access": "आईपी पहुँच",
    Configuration: "कॉन्फ़िगरेशन",
    Access: "पहुँच",
    Settings: "सेटिंग्स",
    "Sign out": "साइन आउट",
    Gateway: "गेटवे",
    Auth: "प्रमाणीकरण",
    Build: "बिल्ड",
    Language: "भाषा",
    "Skip to content": "सामग्री पर जाएँ",
    "Checking how this console is authenticated…": "प्रमाणीकरण की जाँच हो रही है…",
    "Observed addresses": "देखे गए पते",
    Rules: "नियम",
    "Add rule": "नियम जोड़ें",
    "Block IP": "आईपी ब्लॉक करें",
    "Attributed end users": "नामित अंतिम उपयोगकर्ता",
    Requests: "अनुरोध",
    "Admin audit": "एडमिन ऑडिट",
  },
  bn: {
    Operate: "পরিচালনা",
    Configure: "কনফিগার",
    Dashboard: "ড্যাশবোর্ড",
    Usage: "ব্যবহার",
    "End users": "শেষ ব্যবহারকারী",
    Audit: "অডিট",
    Routes: "রুট",
    "Client keys": "ক্লায়েন্ট কী",
    Providers: "প্রদানকারী",
    "IP access": "আইপি অ্যাক্সেস",
    Configuration: "কনফিগারেশন",
    Access: "অ্যাক্সেস",
    Settings: "সেটিংস",
    "Sign out": "সাইন আউট",
    Gateway: "গেটওয়ে",
    Auth: "প্রমাণীকরণ",
    Build: "বিল্ড",
    Language: "ভাষা",
    "Skip to content": "বিষয়বস্তুতে যান",
    "Checking how this console is authenticated…": "কীভাবে প্রমাণিত হচ্ছে তা দেখা হচ্ছে…",
    "Observed addresses": "দেখা ঠিকানা",
    Rules: "নিয়ম",
    "Add rule": "নিয়ম যোগ করুন",
    "Block IP": "আইপি ব্লক করুন",
    "Attributed end users": "অ্যাট্রিবিউট করা শেষ ব্যবহারকারী",
    Requests: "অনুরোধ",
    "Admin audit": "অ্যাডমিন অডিট",
  },
};

interface I18nState {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string) => string;
  languages: typeof LANGS;
}

const I18nContext = createContext<I18nState>(null as unknown as I18nState);

function initialLang(): Lang {
  const stored = localStorage.getItem(KEY) as Lang | null;
  if (stored === "en" || stored === "hi" || stored === "bn") return stored;
  const browser = navigator.language.toLowerCase();
  if (browser.startsWith("hi")) return "hi";
  if (browser.startsWith("bn")) return "bn";
  return "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => initialLang());

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (next: Lang) => {
    localStorage.setItem(KEY, next);
    setLangState(next);
  };

  const t = (key: string) => (lang === "en" ? key : STRINGS[lang][key] ?? key);

  return (
    <I18nContext.Provider value={{ lang, setLang, t, languages: LANGS }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nState {
  return useContext(I18nContext);
}
