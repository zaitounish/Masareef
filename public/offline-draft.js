(() => {
  const element = (id) => document.getElementById(id);
  const strings = {
    ar: {
      title: "أنت أوفلاين",
      explain: "لما الإنترنت يرجع، سجّل الدخول لنفس الحساب عشان تفتح مسوداتك.",
      return: "الرجوع لإضافة مصروف",
      language: "English",
      heading: "مسودة مصروف",
      "amount-label": "المبلغ",
      "note-label": "الوصف",
      "date-label": "التاريخ",
      save: "حفظ المسودة على الجهاز",
      saved: "اتحفظت المسودة. راجعها وسجّل المصروف لما الإنترنت يرجع.",
      existing: "عندك مسودة صوت محفوظة. افتحها بعد ما تتصل.",
      pending: "في محاولة حفظ محتاجة تأكيد. لما ترجع أونلاين، راجع الدفتر أو جرّب تحفظ نفس المصروف تاني.",
      changed: "المسودة اتغيرت في علامة تبويب تانية. افتحها تاني علشان تراجع آخر نسخة.",
      unavailable: "تعذّر حفظ المسودة على الجهاز.",
    },
    en: {
      title: "You are offline",
      explain: "Reconnect and sign in to the same account to open your drafts.",
      return: "Return to Add",
      language: "العربية",
      heading: "Expense draft",
      "amount-label": "Amount",
      "note-label": "Description",
      "date-label": "Date",
      save: "Save draft on this device",
      saved: "Draft saved. Review it and record the expense when you reconnect.",
      existing: "A voice draft is already saved. Open it when you reconnect.",
      pending: "An earlier save needs confirmation. Reconnect to check your ledger or retry the original entry.",
      changed: "This draft changed in another tab. Reopen it to review the latest copy.",
      unavailable: "This device could not save the draft.",
    },
  };
  let language = document.cookie.split("; ").includes("masareef-language=en") ? "en" : "ar";
  let message = "";
  let owner = "";
  let existing = {};
  let storageKey = "";
  let original = null;
  function tabDraftKey() {
    const primary = "masareef:draft:" + owner;
    const selected = sessionStorage.getItem("masareef:tab-draft:" + owner);
    const prefix = primary + ":";
    if (!selected?.startsWith(prefix)) return primary;
    const suffix = selected.slice(prefix.length);
    return /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(suffix) ? selected : primary;
  }
  function protectedMessage(draft) {
    if (draft.attempted === true) return "pending";
    if (draft.mode === "voice" || draft.items?.length) return "existing";
    return "";
  }
  function render() {
    const words = strings[language];
    document.documentElement.lang = language === "ar" ? "ar-EG" : "en";
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    for (const id of ["title", "explain", "return", "language", "heading", "amount-label", "note-label", "date-label", "save"]) element(id).textContent = words[id];
    element("status").textContent = message ? words[message] : "";
  }
  try {
    owner =
      sessionStorage.getItem("masareef:tab-owner") ||
      localStorage.getItem("masareef:last-owner") ||
      "";
    if (owner) {
      storageKey = tabDraftKey();
      original = localStorage.getItem(storageKey);
      existing = JSON.parse(original ?? "{}");
      if (!existing || typeof existing !== "object") throw new Error("Unknown draft");
      message = protectedMessage(existing);
      if (!message) {
        const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", year:"numeric",month:"2-digit",day:"2-digit" }).formatToParts(new Date());
        const pick = (name) => parts.find((part) => part.type === name).value;
        element("amount").value = existing.amount || "";
        element("description").value = existing.description || "";
        element("date").value = existing.date || [pick("year"), pick("month"), pick("day")].join("-");
        element("draft").hidden = false;
      }
    }
  } catch { message = "unavailable"; }
  element("language").addEventListener("click", () => { language = language === "ar" ? "en" : "ar"; render(); });
  element("draft").addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      const currentOwner =
        sessionStorage.getItem("masareef:tab-owner") ||
        localStorage.getItem("masareef:last-owner");
      if (!owner || currentOwner !== owner) throw new Error("Account changed");
      const latest = localStorage.getItem(storageKey);
      message = protectedMessage(JSON.parse(latest ?? "{}"));
      if (message) element("draft").hidden = true;
      else if (latest !== original || tabDraftKey() !== storageKey) message = "changed";
      else {
        const next = {
          ...existing,
          mode: "manual",
          amount: element("amount").value,
          date: element("date").value,
          description: element("description").value,
          category: existing.category || "",
          operationKey: existing.operationKey || crypto.randomUUID(),
        };
        const raw = JSON.stringify(next);
        localStorage.setItem(storageKey, raw);
        existing = next;
        original = raw;
        message = "saved";
      }
    } catch { message = "unavailable"; }
    render();
  });
  render();
})();
