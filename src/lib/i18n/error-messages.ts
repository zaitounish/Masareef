type ErrorRule = {
  pattern: RegExp;
  ar: string;
  en?: string;
};

const ERROR_RULES: ErrorRule[] = [
  // Auth & account
  {
    pattern: /^Unauthorized$/i,
    ar: "انتهت جلستك. سجّل دخولك تاني علشان تكمل.",
    en: "Your session expired. Please sign in again.",
  },
  {
    pattern: /session expired/i,
    ar: "انتهت جلستك. سجّل دخولك تاني علشان تكمل.",
  },
  {
    pattern: /signed-in account changed|account has changed|^Account changed$/i,
    ar: "الحساب المسجّل اتغيّر. حدّث الصفحة وراجع بياناتك.",
  },
  {
    pattern: /Account unavailable/i,
    ar: "الحساب مش متاح حالياً.",
  },

  // Currency & locking
  {
    pattern: /Confirm your ledger currency/i,
    ar: "أكّد عملة دفترك من صفحة حسابي قبل ما تحفظ أي تعديلات.",
  },
  {
    pattern: /currency of an existing ledger cannot be changed/i,
    ar: "ماينفعش تغيّر عملة دفتر فيه معاملات مسجّلة بالفعل.",
  },
  {
    pattern: /recorded currency has changed/i,
    ar: "العملة المسجّلة اتغيّرت. حدّث صفحة الحساب.",
  },
  {
    pattern: /account or currency changed/i,
    ar: "حساب الدفتر أو العملة اتغيّروا. راجع العملية قبل الحفظ.",
  },
  {
    pattern: /Enter the amount in your ledger currency/i,
    ar: "ادخل المبلغ بعملة دفترك الحالية.",
  },
  {
    pattern: /Confirm the bank's settled amount/i,
    ar: "أكّد المبلغ اللي اتخصم بعملة دفترك.",
  },
  {
    pattern: /Enter a valid currency code/i,
    ar: "اختار كود عملة صحيح.",
  },

  // Categories
  {
    pattern: /Choose an available category/i,
    ar: "اختار فئة متاحة.",
  },
  {
    pattern: /Choose an expense category/i,
    ar: "اختار فئة للمصروف.",
  },
  {
    pattern: /This category already exists/i,
    ar: "الفئة دي موجودة بالفعل.",
  },
  {
    pattern: /Keep at least one active category/i,
    ar: "لازم تسيب فئة واحدة فعّالة على الأقل.",
  },
  {
    pattern: /Keep the name of a built-in category/i,
    ar: "مينفعش تغيّر اسم فئة أساسية.",
  },
  {
    pattern: /Choose two different categories/i,
    ar: "اختار فئتين مختلفتين.",
  },
  {
    pattern: /Archive a category that already has entries/i,
    ar: "اعمل أرشفة للفئة دي عشان عليها معاملات مسجّلة.",
  },
  {
    pattern: /Default category status is fixed/i,
    ar: "حالة الفئة الأساسية ثابتة.",
  },

  // Budget cycles & savings
  {
    pattern: /This month already has a budget/i,
    ar: "الشهر ده ليه ميزانية بالفعل. عدّل الفترة الموجودة.",
  },
  {
    pattern: /This financial period overlaps/i,
    ar: "الفترة المالية دي متداخلة مع فترة دخل أو دورة مالية تانية.",
  },
  {
    pattern: /This cycle has insufficient available allowance/i,
    ar: "المتاح في الفترة دي مش مكفّي المبلغ ده.",
  },
  {
    pattern: /The savings balance cannot cover this reversal/i,
    ar: "رصيد الادخار مش مكفّي عشان نعكس التحويل ده.",
  },
  {
    pattern: /This cycle has not started/i,
    ar: "الفترة المالية دي لسه ما بدأتش.",
  },
  {
    pattern: /Create a new period to change its type or month/i,
    ar: "اعمل فترة جديدة لو عايز تغيّر نوع الفترة أو الشهر.",
  },
  {
    pattern: /start of a saved cycle is fixed/i,
    ar: "تاريخ بداية الدورة المحفوظة ثابت.",
  },
  {
    pattern: /Choose a funding cycle/i,
    ar: "اختار الفترة الممولة.",
  },
  {
    pattern: /Select a month/i,
    ar: "اختار الشهر.",
  },
  {
    pattern: /Select a start date/i,
    ar: "اختار تاريخ البداية.",
  },
  {
    pattern: /Choose a valid period of up to ten years/i,
    ar: "اختار فترة صالحة بحد أقصى عشر سنين.",
  },

  // Commitments & transactions
  {
    pattern: /This occurrence has already been paid/i,
    ar: "الالتزام ده اندفع بالفعل أو مش متاح.",
  },
  {
    pattern: /This scheduled payment has already been paid/i,
    ar: "الدفعة المجدولة دي اندفعت بالفعل.",
  },
  {
    pattern: /This scheduled payment is no longer open/i,
    ar: "الدفعة المجدولة دي ما بقتش مفتوحة.",
  },
  {
    pattern: /This payout was already received/i,
    ar: "القبض ده اتسجّل إنه استُلم بالفعل.",
  },
  {
    pattern: /Monthly payments must not exceed/i,
    ar: "القسط الشهري ما ينفعش يعدّي الإجمالي ولازم يسيب قسط أخير موجب.",
  },
  {
    pattern: /Payout turn must fit/i,
    ar: "دور القبض لازم يكون جوه مدة الجمعية.",
  },
  {
    pattern: /A linked entry must be reversed/i,
    ar: "العملية المرتبطة لازم تتعكس وتتسجّل من مصدرها.",
  },
  {
    pattern: /No changes supplied/i,
    ar: "مفيش تعديلات اتبعتت.",
  },
  {
    pattern: /Cycle not found/i,
    ar: "الفترة المالية مش موجودة.",
  },
  {
    pattern: /Goal not found/i,
    ar: "الهدف مش موجود.",
  },
  {
    pattern: /Category not found/i,
    ar: "الفئة مش موجودة.",
  },
  {
    pattern: /Entry not found/i,
    ar: "المعاملة مش موجودة.",
  },
  {
    pattern: /Commitment not found/i,
    ar: "الالتزام مش موجود.",
  },
  {
    pattern: /Gam'eya not found/i,
    ar: "الجمعية مش موجودة.",
  },
  {
    pattern: /Bank alert not found/i,
    ar: "إشعار البنك مش موجود.",
  },
  {
    pattern: /Message format not found/i,
    ar: "صيغة الرسالة مش موجودة.",
  },
  {
    pattern: /Wallet not found/i,
    ar: "المحفظة دي مش موجودة.",
  },
  {
    pattern: /Debt not found/i,
    ar: "الدين ده مش موجود.",
  },
  {
    pattern: /A wallet with this name already exists/i,
    ar: "فيه محفظة بالاسم ده موجودة بالفعل.",
  },
  {
    pattern: /Choose two different wallets/i,
    ar: "اختار محفظتين مختلفتين.",
  },
  {
    pattern: /Original amount cannot be less than settled amount/i,
    ar: "المبلغ الأصلي مينفعش يكون أقل من المبلغ المسدّد.",
  },
  {
    pattern: /Settlement amount exceeds remaining debt balance/i,
    ar: "مبلغ التسوية أكبر من الرصيد المتبقي للدين.",
  },
  {
    pattern: /Opening paid months must be less than total months/i,
    ar: "الأشهر المدفوعة مسبقاً لازم تكون أقل من إجمالي الأشهر.",
  },
  {
    pattern: /This installment is already completed/i,
    ar: "القسط ده مكتمل بالفعل.",
  },
  {
    pattern: /Commitment snapshot is incomplete/i,
    ar: "بيانات الالتزام مش مكتملة للاسترجاع.",
  },
  {
    pattern: /Scheduled payments can only be linked to expenses/i,
    ar: "الالتزامات المجدولة بتتربط بالمصاريف بس.",
  },

  // Bank alerts & formats
  {
    pattern: /Enter the bank sender name or phone number/i,
    ar: "اكتب اسم المرسل أو رقم البنك.",
  },
  {
    pattern: /Invalid bank alert source/i,
    ar: "مصدر إشعار البنك مش صحيح.",
  },
  {
    pattern: /Missing import identifier/i,
    ar: "معرّف الاستيراد ناقص.",
  },
  {
    pattern: /Device unavailable/i,
    ar: "الجهاز المربوط مش متاح.",
  },
  {
    pattern: /Sender unavailable/i,
    ar: "المرسل ده مش مسموح بيه.",
  },
  {
    pattern: /Device currency changed/i,
    ar: "عملة الجهاز المربوط اتغيّرت.",
  },
  {
    pattern: /Delivery identifier already used/i,
    ar: "معرّف الرسالة ده اتستخدم قبل كده لبيانات تانية.",
  },
  {
    pattern: /Invalid pending queue cursor/i,
    ar: "مؤشر قائمة المراجعة مش صالح.",
  },
  {
    pattern: /Invalid bank message pattern/i,
    ar: "صيغة رسالة البنك مش صحيحة.",
  },
  {
    pattern: /already has a format with this name/i,
    ar: "البنك ده ليه صيغة بنفس الاسم بالفعل.",
  },
  {
    pattern: /save up to 50 bank message formats/i,
    ar: "تقدر تحفظ لحد ٥٠ صيغة رسالة بنك بس.",
  },
  {
    pattern: /This format changed/i,
    ar: "الصيغة دي اتعدّلت. افتحها تاني قبل الحفظ أو الحذف.",
  },
  {
    pattern: /Complete missing details individually before bulk approving/i,
    ar: "كمّل البيانات الناقصة لكل إشعار لوحده قبل الاعتماد الجماعي.",
  },
  {
    pattern: /Foreign-currency alerts must be reviewed individually/i,
    ar: "إشعارات العملات الأجنبية لازم تتراجع واحدة واحدة.",
  },
  {
    pattern: /Only denied alerts can be reopened/i,
    ar: "ينفع ترجّع الإشعارات المرفوضة بس.",
  },

  // Idempotency, dates & validation
  {
    pattern: /operation has already been used/i,
    ar: "العملية دي اتنفذت قبل كده بتفاصيل مختلفة.",
  },
  {
    pattern: /Invalid cursor/i,
    ar: "مؤشر الصفحة مش صالح.",
  },
  {
    pattern: /End date precedes start date/i,
    ar: "تاريخ النهاية قبل تاريخ البداية.",
  },
  {
    pattern: /Use at most two decimal places/i,
    ar: "اكتب رقمين عشريين بحد أقصى.",
  },
  {
    pattern: /Enter a positive amount/i,
    ar: "ادخل مبلغ أكبر من صفر.",
  },
  {
    pattern: /Use a valid calendar date/i,
    ar: "اختار تاريخ صحيح.",
  },
  {
    pattern: /Date must be between/i,
    ar: "التاريخ لازم يكون بين ١٩٠٠ و٢١٩٩.",
  },
  {
    pattern: /Too small.*number|must be greater than 0/i,
    ar: "ادخل رقم أكبر من صفر.",
  },
  {
    pattern: /Too big.*number/i,
    ar: "المبلغ أكبر من الحد المسموح.",
  },
  {
    pattern: /Too small.*string|String must contain at least/i,
    ar: "النص المطلوب قصير جداً أو فاضي.",
  },
  {
    pattern: /Too big.*string|String must contain at most/i,
    ar: "النص أطول من الحد المسموح.",
  },
  {
    pattern: /^Invalid input/i,
    ar: "البيانات المدخلة مش صحيحة. راجعها وجرّب تاني.",
  },

  // Rate limits, uploads & integrations
  {
    pattern: /Too many/i,
    ar: "في طلبات كتير في وقت قصير. استنى لحظة وجرّب تاني.",
  },
  {
    pattern: /Choose an image up to 2 MB/i,
    ar: "اختار صورة حجمها مايزيدش عن ٢ ميجابايت.",
  },
  {
    pattern: /Choose a JPEG, PNG or WebP image/i,
    ar: "اختار صورة بصيغة JPEG أو PNG أو WebP.",
  },
  {
    pattern: /Unknown integration/i,
    ar: "الخدمة المختارة مش معروفة.",
  },
  {
    pattern: /Type RESET to confirm clearing your ledger/i,
    ar: "اكتب RESET لتأكيد مسح الدفتر.",
  },
  {
    pattern: /Enter your account email to confirm deletion/i,
    ar: "اكتب إيميل حسابك لتأكيد الحذف.",
  },
  {
    pattern: /Invalid offline queue entry/i,
    ar: "بيانات العملية غير مكتملة للحفظ أوفلاين.",
    en: "Invalid offline queue entry.",
  },

  // Network & timeouts
  {
    pattern:
      /Failed to fetch|NetworkError|Load failed|fetch failed|net::ERR|ECONNREFUSED|ENOTFOUND|network error|you are offline/i,
    ar: "مفيش اتصال بالإنترنت أو تعذّر الوصول للسيرفر. جرّب تاني.",
    en: "Network error. Check your connection and try again.",
  },
  {
    pattern: /AbortError|timed out|timeout/i,
    ar: "الطلب أخد وقت طويل. جرّب تاني.",
    en: "The request timed out. Please try again.",
  },
];

function extractRawMessage(error: unknown): string {
  if (typeof error === "string") return error.trim();
  if (error && typeof error === "object") {
    if (
      "issues" in error &&
      Array.isArray((error as { issues?: unknown[] }).issues)
    ) {
      const first = (error as { issues: Array<{ message?: unknown }> })
        .issues[0];
      if (first && typeof first.message === "string" && first.message.trim()) {
        return first.message.trim();
      }
    }
    if ("message" in error && typeof error.message === "string") {
      const trimmed = error.message.trim();
      if (trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed) as Array<{ message?: unknown }>;
          if (
            Array.isArray(parsed) &&
            typeof parsed[0]?.message === "string" &&
            parsed[0].message.trim()
          ) {
            return parsed[0].message.trim();
          }
        } catch {
          // Keep original message if not valid JSON.
        }
      }
      return trimmed;
    }
  }
  return "";
}

const CONNECTION_ERROR_PATTERN =
  /Failed to fetch|NetworkError|Load failed|fetch failed|net::ERR|ECONNREFUSED|ENOTFOUND|AbortError|timed out|timeout/i;

export function isConnectionError(error: unknown): boolean {
  const raw = extractRawMessage(error);
  return Boolean(raw && CONNECTION_ERROR_PATTERN.test(raw));
}

function isSafeUserMessage(message: string): boolean {
  if (!message || message.length > 180 || message.includes("\n")) return false;
  return !/prisma|postgres|sql|digest|server components|exception|syntaxerror|typeerror|referenceerror|econn|etimedout|\b(select|insert|update|delete|from|where|constraint|relation|violates|unique|foreign key|column|table|stack)\b/i.test(
    message,
  );
}

export function localizeError(
  error: unknown,
  ar: boolean,
  fallback?: string,
): string {
  const raw = extractRawMessage(error);
  if (raw) {
    for (const rule of ERROR_RULES) {
      if (rule.pattern.test(raw)) {
        return ar ? rule.ar : (rule.en ?? raw);
      }
    }
  }
  if (fallback !== undefined) return fallback;
  if (!ar && isSafeUserMessage(raw)) return raw;
  return ar
    ? "حصلت مشكلة غير متوقعة. جرّب تاني."
    : "Something went wrong. Please try again.";
}
