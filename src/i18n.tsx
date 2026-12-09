import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "en" | "hi" | "bn" | "zh" | "ko" | "ja";

const KEY = "path.admin.lang";

const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
  { id: "bn", label: "বাংলা" },
  { id: "zh", label: "中文" },
  { id: "ko", label: "한국어" },
  { id: "ja", label: "日本語" },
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
    Security: "सुरक्षा",
    Users: "उपयोगकर्ता",
    "Console users": "कंसोल उपयोगकर्ता",
    "Create user": "उपयोगकर्ता बनाएँ",
    "Recent API calls": "हाल की एपीआई कॉल",
    "Export CSV": "सीएसवी निर्यात करें",
    Refresh: "रिफ्रेश",
    "Clear filters": "फ़िल्टर हटाएँ",
    "New key": "नई कुंजी",
    "Add model": "मॉडल जोड़ें",
    "Create token": "टोकन बनाएँ",
    "Sign in": "साइन इन",
    "Search the console": "कंसोल खोजें",
    "Read-only": "केवल पढ़ने योग्य",
    "No matches": "कोई मेल नहीं",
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
    Security: "নিরাপত্তা",
    Users: "ব্যবহারকারী",
    "Console users": "কনসোল ব্যবহারকারী",
    "Create user": "ব্যবহারকারী তৈরি করুন",
    "Recent API calls": "সাম্প্রতিক এপিআই কল",
    "Export CSV": "সিএসভি রপ্তানি",
    Refresh: "রিফ্রেশ",
    "Clear filters": "ফিল্টার মুছুন",
    "New key": "নতুন কী",
    "Add model": "মডেল যোগ করুন",
    "Create token": "টোকেন তৈরি করুন",
    "Sign in": "সাইন ইন",
    "Search the console": "কনসোল খুঁজুন",
    "Read-only": "শুধু পঠনযোগ্য",
    "No matches": "কোনো মিল নেই",
  },
  zh: {
    Operate: "运维",
    Configure: "配置",
    Dashboard: "仪表盘",
    Usage: "用量",
    "End users": "最终用户",
    Audit: "审计",
    Routes: "路由",
    "Client keys": "客户端密钥",
    Providers: "提供商",
    "IP access": "IP 访问",
    Configuration: "配置",
    Access: "访问",
    Settings: "设置",
    "Sign out": "退出登录",
    Gateway: "网关",
    Auth: "认证",
    Build: "构建",
    Language: "语言",
    "Skip to content": "跳到内容",
    "Checking how this console is authenticated…": "正在检查此控制台的认证方式…",
    "Observed addresses": "已观察到的地址",
    Rules: "规则",
    "Add rule": "添加规则",
    "Block IP": "屏蔽 IP",
    "Attributed end users": "已归属的最终用户",
    Requests: "请求",
    "Admin audit": "管理员审计",
    Security: "安全",
    Users: "用户",
    "Console users": "控制台用户",
    "Create user": "创建用户",
    "Recent API calls": "最近的 API 调用",
    "Export CSV": "导出 CSV",
    Refresh: "刷新",
    "Clear filters": "清除筛选",
    "New key": "新建密钥",
    "Add model": "添加模型",
    "Create token": "创建令牌",
    "Sign in": "登录",
    "Search the console": "搜索控制台",
    "Read-only": "只读",
    "No matches": "没有匹配项",
  },
  ko: {
    Operate: "운영",
    Configure: "구성",
    Dashboard: "대시보드",
    Usage: "사용량",
    "End users": "최종 사용자",
    Audit: "감사",
    Routes: "라우트",
    "Client keys": "클라이언트 키",
    Providers: "공급자",
    "IP access": "IP 액세스",
    Configuration: "구성",
    Access: "액세스",
    Settings: "설정",
    "Sign out": "로그아웃",
    Gateway: "게이트웨이",
    Auth: "인증",
    Build: "빌드",
    Language: "언어",
    "Skip to content": "콘텐츠로 건너뛰기",
    "Checking how this console is authenticated…": "이 콘솔의 인증 방식을 확인하는 중…",
    "Observed addresses": "관찰된 주소",
    Rules: "규칙",
    "Add rule": "규칙 추가",
    "Block IP": "IP 차단",
    "Attributed end users": "귀속된 최종 사용자",
    Requests: "요청",
    "Admin audit": "관리자 감사",
    Security: "보안",
    Users: "사용자",
    "Console users": "콘솔 사용자",
    "Create user": "사용자 만들기",
    "Recent API calls": "최근 API 호출",
    "Export CSV": "CSV 내보내기",
    Refresh: "새로 고침",
    "Clear filters": "필터 지우기",
    "New key": "새 키",
    "Add model": "모델 추가",
    "Create token": "토큰 만들기",
    "Sign in": "로그인",
    "Search the console": "콘솔 검색",
    "Read-only": "읽기 전용",
    "No matches": "일치 항목 없음",
  },
  ja: {
    Operate: "運用",
    Configure: "設定",
    Dashboard: "ダッシュボード",
    Usage: "使用量",
    "End users": "エンドユーザー",
    Audit: "監査",
    Routes: "ルート",
    "Client keys": "クライアントキー",
    Providers: "プロバイダー",
    "IP access": "IP アクセス",
    Configuration: "設定",
    Access: "アクセス",
    Settings: "設定",
    "Sign out": "サインアウト",
    Gateway: "ゲートウェイ",
    Auth: "認証",
    Build: "ビルド",
    Language: "言語",
    "Skip to content": "コンテンツへスキップ",
    "Checking how this console is authenticated…": "このコンソールの認証方法を確認中…",
    "Observed addresses": "観測されたアドレス",
    Rules: "ルール",
    "Add rule": "ルールを追加",
    "Block IP": "IP をブロック",
    "Attributed end users": "属性付けされたエンドユーザー",
    Requests: "リクエスト",
    "Admin audit": "管理者監査",
    Security: "セキュリティ",
    Users: "ユーザー",
    "Console users": "コンソールユーザー",
    "Create user": "ユーザーを作成",
    "Recent API calls": "最近の API 呼び出し",
    "Export CSV": "CSV を書き出す",
    Refresh: "更新",
    "Clear filters": "フィルターを解除",
    "New key": "新しいキー",
    "Add model": "モデルを追加",
    "Create token": "トークンを作成",
    "Sign in": "サインイン",
    "Search the console": "コンソールを検索",
    "Read-only": "読み取り専用",
    "No matches": "一致なし",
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
  if (
    stored === "en" ||
    stored === "hi" ||
    stored === "bn" ||
    stored === "zh" ||
    stored === "ko" ||
    stored === "ja"
  ) {
    return stored;
  }
  const browser = navigator.language.toLowerCase();
  if (browser.startsWith("hi")) return "hi";
  if (browser.startsWith("bn")) return "bn";
  if (browser.startsWith("zh")) return "zh";
  if (browser.startsWith("ko")) return "ko";
  if (browser.startsWith("ja")) return "ja";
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
