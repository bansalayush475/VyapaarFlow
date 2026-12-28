import AsyncStorage from '@react-native-async-storage/async-storage';

export type AppLanguage = 'en' | 'hi' | 'pa';

const LANG_KEY = 'vyapaarflow.language';

export const LANGUAGE_OPTIONS: { id: AppLanguage; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'pa', label: 'ਪੰਜਾਬੀ' },
];

type Dict = {
  tabHome: string;
  tabStock: string;
  tabBill: string;
  tabCustomers: string;
  tabBills: string;
  tabReports: string;
  tabSettings: string;
  quickActions: string;
  recentBills: string;
  businessOverview: string;
  stockAlerts: string;
  newBill: string;
  inventory: string;
  customers: string;
  reports: string;
  closeDay: string;
  settingsTitle: string;
  settingsSub: string;
  saveBusiness: string;
  languageLabel: string;
  appLockLabel: string;
  logoLabel: string;
  billsTitle: string;
  searchBills: string;
  markPaid: string;
  partialPay: string;
  returnBill: string;
  cancelBill: string;
  returnedBadge: string;
  cancelledBadge: string;
  unlockPrompt: string;
  wrongPin: string;
};

export const STRINGS: Record<AppLanguage, Dict> = {
  en: {
    tabHome: 'Home',
    tabStock: 'Stock',
    tabBill: 'Bill',
    tabCustomers: 'Customers',
    tabBills: 'Bills',
    tabReports: 'Reports',
    tabSettings: 'Settings',
    quickActions: 'Quick actions',
    recentBills: 'Recent bills',
    businessOverview: 'Business overview',
    stockAlerts: 'Stock alerts',
    newBill: 'New Bill',
    inventory: 'Inventory',
    customers: 'Customers',
    reports: 'Reports',
    closeDay: 'Close Day',
    settingsTitle: 'Business settings',
    settingsSub: 'Accurate business details & owner PAN are stored for invoices and records.',
    saveBusiness: 'Save business record',
    languageLabel: 'App Language',
    appLockLabel: 'App Lock (4-Digit PIN)',
    logoLabel: 'Business Logo (for Invoice PDF)',
    billsTitle: 'Bills & Invoices',
    searchBills: 'Search invoice # or customer',
    markPaid: 'Mark Paid',
    partialPay: 'Add Payment',
    returnBill: 'Return',
    cancelBill: 'Cancel Bill',
    returnedBadge: 'RETURNED',
    cancelledBadge: 'CANCELLED',
    unlockPrompt: 'Enter 4-digit PIN to unlock VyapaarFlow',
    wrongPin: 'Incorrect PIN. Please try again.',
  },
  hi: {
    tabHome: 'होम',
    tabStock: 'स्टॉक',
    tabBill: 'बिल',
    tabCustomers: 'ग्राहक',
    tabBills: 'बिल सूची',
    tabReports: 'रिपोर्ट',
    tabSettings: 'सेटिंग्स',
    quickActions: 'त्वरित कार्य',
    recentBills: 'हाल के बिल',
    businessOverview: 'व्यापार सारांश',
    stockAlerts: 'कम स्टॉक अलर्ट',
    newBill: 'नया बिल',
    inventory: 'स्टॉक',
    customers: 'ग्राहक',
    reports: 'रिपोर्ट',
    closeDay: 'दिन बंद करें',
    settingsTitle: 'व्यापार सेटिंग्स',
    settingsSub: 'बिल और रिकॉर्ड के लिए सही व्यापार विवरण और PAN नंबर सुरक्षित रखे जाते हैं।',
    saveBusiness: 'व्यापार रिकॉर्ड सेव करें',
    languageLabel: 'ऐप की भाषा',
    appLockLabel: 'ऐप लॉक (4-अंकों का पिन)',
    logoLabel: 'व्यापार लोगो (बिल PDF के लिए)',
    billsTitle: 'बिल और इनवॉइस',
    searchBills: 'बिल नंबर या ग्राहक खोजें',
    markPaid: 'भुगतान हुआ',
    partialPay: 'आंशिक भुगतान',
    returnBill: 'वापसी',
    cancelBill: 'बिल रद्द करें',
    returnedBadge: 'वापस',
    cancelledBadge: 'रद्द',
    unlockPrompt: 'VyapaarFlow खोलने के लिए 4-अंकों का पिन दर्ज करें',
    wrongPin: 'गलत पिन। कृपया पुनः प्रयास करें।',
  },
  pa: {
    tabHome: 'ਹੋਮ',
    tabStock: 'ਸਟਾਕ',
    tabBill: 'ਬਿੱਲ',
    tabCustomers: 'ਗਾਹਕ',
    tabBills: 'ਬਿੱਲ ਸੂਚੀ',
    tabReports: 'ਰਿਪੋਰਟ',
    tabSettings: 'ਸੈਟਿੰਗਜ਼',
    quickActions: 'ਤੇਜ਼ ਕੰਮ',
    recentBills: 'ਤਾਜ਼ਾ ਬਿੱਲ',
    businessOverview: 'ਕਾਰੋਬਾਰ ਦਾ ਵੇਰਵਾ',
    stockAlerts: 'ਘੱਟ ਸਟਾਕ ਅਲਰਟ',
    newBill: 'ਨਵਾਂ ਬਿੱਲ',
    inventory: 'ਸਟਾਕ',
    customers: 'ਗਾਹਕ',
    reports: 'ਰਿਪੋਰਟ',
    closeDay: 'ਦਿਨ ਬੰਦ ਕਰੋ',
    settingsTitle: 'ਕਾਰੋਬਾਰ ਸੈਟਿੰਗਜ਼',
    settingsSub: 'ਬਿੱਲ ਅਤੇ ਰਿਕਾਰਡ ਲਈ ਸਹੀ ਕਾਰੋਬਾਰ ਵੇਰਵਾ ਅਤੇ PAN ਨੰਬਰ ਸੁਰੱਖਿਅਤ ਰੱਖਿਆ ਜਾਂਦਾ ਹੈ।',
    saveBusiness: 'ਕਾਰੋਬਾਰ ਰਿਕਾਰਡ ਸੇਵ ਕਰੋ',
    languageLabel: 'ਐਪ ਦੀ ਭਾਸ਼ਾ',
    appLockLabel: 'ਐਪ ਲਾਕ (4-ਅੰਕਾਂ ਦਾ ਪਿੰਨ)',
    logoLabel: 'ਕਾਰੋਬਾਰ ਲੋਗੋ (ਬਿੱਲ PDF ਲਈ)',
    billsTitle: 'ਬਿੱਲ ਅਤੇ ਇਨਵੌਇਸ',
    searchBills: 'ਬਿੱਲ ਨੰਬਰ ਜਾਂ ਗਾਹਕ ਲੱਭੋ',
    markPaid: 'ਭੁਗਤਾਨ ਹੋਇਆ',
    partialPay: 'ਅੱਧਾ ਭੁਗਤਾਨ',
    returnBill: 'ਵਾਪਸੀ',
    cancelBill: 'ਬਿੱਲ ਰੱਦ ਕਰੋ',
    returnedBadge: 'ਵਾਪਸ',
    cancelledBadge: 'ਰੱਦ',
    unlockPrompt: 'VyapaarFlow ਖੋਲ੍ਹਣ ਲਈ 4-ਅੰਕਾਂ ਦਾ ਪਿੰਨ ਦਰਜ ਕਰੋ',
    wrongPin: 'ਗਲਤ ਪਿੰਨ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
  },
};

export async function getAppLanguage(): Promise<AppLanguage> {
  try {
    const val = await AsyncStorage.getItem(LANG_KEY);
    if (val === 'hi' || val === 'pa' || val === 'en') return val;
  } catch { /* fallback to English */ }
  return 'en';
}

export async function setAppLanguage(lang: AppLanguage): Promise<void> {
  await AsyncStorage.setItem(LANG_KEY, lang);
}
