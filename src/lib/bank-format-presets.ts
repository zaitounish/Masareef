import type { BankFormatPreset } from "./bank-format-types";

export const EGYPTIAN_BANK_PRESETS: readonly BankFormatPreset[] = [
  {
    id: "cib-card-purchase",
    bankEn: "CIB",
    bankAr: "CIB التجاري الدولي",
    labelEn: "CIB · Card purchase",
    labelAr: "CIB · مشتريات بطاقة",
    sampleMessage:
      "Your card ending 4321 was debited EGP 350.00 at Carrefour on 19/11/2026. Available balance EGP 4200.00.",
    format: {
      name: "CIB Card Purchase",
      sender: "CIB",
      pattern:
        "Your card ending {ignore} was debited {currency} {amount} at {merchant} on {date}. {ignore}",
      direction: "expense",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
  {
    id: "nbe-card-purchase",
    bankEn: "NBE",
    bankAr: "الأهلي المصري",
    labelEn: "NBE · Card purchase (AR)",
    labelAr: "الأهلي · مشتريات بطاقة",
    sampleMessage:
      "تم خصم مبلغ 245.50 EGP من بطاقتك رقم 1234 لدى سوبر ماركت خير زمان بتاريخ 19/11/2026",
    format: {
      name: "NBE Card Purchase",
      sender: "NBE",
      pattern:
        "تم خصم مبلغ {amount} {currency} من بطاقتك رقم {ignore} لدى {merchant} بتاريخ {date}",
      direction: "expense",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
  {
    id: "banque-misr-purchase",
    bankEn: "Banque Misr",
    bankAr: "بنك مصر",
    labelEn: "Banque Misr · Card purchase (AR)",
    labelAr: "بنك مصر · عملية شراء",
    sampleMessage:
      "تم تنفيذ عملية شراء بمبلغ 180.00 جم من بطاقة 5678 لدى صيدلية العزبي يوم 19/11/2026",
    format: {
      name: "Banque Misr Purchase",
      sender: "BANQUE MISR",
      pattern:
        "تم تنفيذ عملية شراء بمبلغ {amount} جم من بطاقة {ignore} لدى {merchant} يوم {date}",
      direction: "expense",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
  {
    id: "qnb-card-purchase",
    bankEn: "QNB",
    bankAr: "QNB الأهلي",
    labelEn: "QNB · Card purchase",
    labelAr: "QNB · مشتريات بطاقة",
    sampleMessage:
      "Purchase transaction of EGP 520.00 on card ending 9012 at Seoudi Market on 19/11/2026.",
    format: {
      name: "QNB Card Purchase",
      sender: "QNB",
      pattern:
        "Purchase transaction of {currency} {amount} on card ending {ignore} at {merchant} on {date}.",
      direction: "expense",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
  {
    id: "instapay-transfer-out",
    bankEn: "InstaPay",
    bankAr: "إنستاباي",
    labelEn: "InstaPay · Outgoing transfer",
    labelAr: "إنستاباي · تحويل صادر",
    sampleMessage:
      "Sent EGP 750.00 to Ahmed Hassan via InstaPay. Ref IPN482910.",
    format: {
      name: "InstaPay Outgoing",
      sender: "INSTAPAY",
      pattern: "Sent {currency} {amount} to {merchant} via InstaPay. Ref {reference}.",
      direction: "expense",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
  {
    id: "instapay-transfer-in",
    bankEn: "InstaPay",
    bankAr: "إنستاباي",
    labelEn: "InstaPay · Incoming transfer",
    labelAr: "إنستاباي · تحويل وارد",
    sampleMessage:
      "Received EGP 1200.00 from Sara Ali via InstaPay. Ref IPN931204.",
    format: {
      name: "InstaPay Incoming",
      sender: "INSTAPAY",
      pattern:
        "Received {currency} {amount} from {merchant} via InstaPay. Ref {reference}.",
      direction: "income",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
  {
    id: "vodafone-cash-transfer",
    bankEn: "Vodafone Cash",
    bankAr: "فودافون كاش",
    labelEn: "Vodafone Cash · Payment / Transfer (AR)",
    labelAr: "فودافون كاش · تحويل أو دفع",
    sampleMessage:
      "تم تحويل مبلغ 150.00 جنيه إلى مطعم أبو شقرة بنجاح من محفظة فودافون كاش. رصيدك الحالي 850.00 جنيه.",
    format: {
      name: "Vodafone Cash Transfer",
      sender: "VF-CASH",
      pattern:
        "تم تحويل مبلغ {amount} جنيه إلى {merchant} بنجاح من محفظة فودافون كاش. {ignore}",
      direction: "expense",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
  {
    id: "telda-card-spend",
    bankEn: "Telda",
    bankAr: "تيلدا",
    labelEn: "Telda · Card spend",
    labelAr: "تيلدا · صرف بالبطاقة",
    sampleMessage: "Spent EGP 95.00 at TBS Bakery on 19/11/2026.",
    format: {
      name: "Telda Card Spend",
      sender: "TELDA",
      pattern: "Spent {currency} {amount} at {merchant} on {date}.",
      direction: "expense",
      currency: "EGP",
      defaultCategory: null,
      dateOrder: "dmy",
    },
  },
];
