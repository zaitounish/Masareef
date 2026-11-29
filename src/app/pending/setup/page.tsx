"use client";

import Link from "next/link";
import { PageHeading, SectionHeading } from "@/components/ui/Daftar";
import { useWords } from "@/components/LedgerForm";
import "../../account-plan.css";
import "./setup.css";

const skipCodes = String.raw`(?i)\b(otp|one[ -]?time|passcode|verification|password|activation code|security code|pin|cvv|cvc)\b|\b(your code(?: is)?|use|enter)\s*[:#-]?\s*\d{4,8}\b|\b\d{4,8}\s+(is your|to confirm|to verify)\b|رمز التحقق|كود التفعيل|الرقم السري`;
const taskerBody = `var bank_payload = JSON.stringify({
  sender: bank_sender,
  text: bank_text,
  eventId: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2)
});`;
export default function BankSetupGuide() {
  const w = useWords();
  return (
    <main className="page bank-setup">
      <Link className="text-link" href="/pending">
        {w("Back to Pending", "ارجع للمراجعة")}
      </Link>
      <PageHeading
        title={w("Connect bank SMS", "ربط رسائل البنك")}
        detail={w(
          "Choose which new transaction alerts reach your ledger for review.",
          "اختار رسائل العمليات الجديدة اللي توصل لك عشان تراجعها.",
        )}
      />
      <nav
        className="local-links"
        aria-label={w("Phone instructions", "تعليمات الموبايل")}
      >
        <a href="#android">Android</a>
        <a href="#iphone">iPhone</a>
      </nav>
      <section className="section">
        <SectionHeading title={w("Pair your phone", "اربط موبايلك")} />
        <p>
          {w(
            "In Pending, add a device and enter the bank sender exactly as it appears in Messages. Copy the HTTPS address and the device key. Use the address of your deployed Masareef app on your phone.",
            "من المراجعة ضيف جهاز واكتب اسم مرسل البنك زي ما بيظهر في الرسائل. انسخ عنوان HTTPS ومفتاح الجهاز. على الموبايل استخدم رابط تطبيق مصاريف المنشور.",
          )}{" "}
          <Link href="/pending#devices" className="text-link">
            {w("Device connections", "الأجهزة المتصلة")}
          </Link>
        </p>
        <p>
          {w(
            "Set up one rule per bank and transaction phrase. Use a phrase from an actual debit or credit alert, such as “was debited” or “was credited”. You can also paste a transaction SMS directly into Pending on either phone.",
            "اعمل قاعدة لكل بنك ولكل عبارة بتدل على عملية، زي “was debited” للخصم أو “was credited” للإضافة. تقدر كمان تلصق رسالة العملية في المراجعة على أي موبايل.",
          )}
        </p>
        <p>
          {w(
            "If an alert uses unfamiliar wording, save a format for its sender. You can keep separate formats for card purchases, transfers or deposits from the same bank.",
            "لو صيغة الرسالة مختلفة، احفظ صيغة للمرسل. تقدر تحتفظ بصيغ منفصلة لمشتريات البطاقة والتحويلات والإيداعات من نفس البنك.",
          )}{" "}
          <Link className="text-link" href="/pending/formats">
            {w("Manage bank formats", "إدارة صيغ رسائل البنوك")}
          </Link>
        </p>
      </section>
      <section className="section" id="android">
        <SectionHeading
          title={w("Android with Tasker", "أندرويد باستخدام Tasker")}
        />
        <ol className="setup-steps">
          <li>
            {w(
              "In Tasker, add a profile with the Received Text event. Select SMS, your exact bank sender, and a Content pattern such as *was debited*. Grant Tasker the SMS permission requested for this rule. If your phone cannot grant it, use Paste message in Masareef.",
              "في Tasker اعمل Profile بحدث Received Text. اختار SMS وحدّد مرسل البنك، وفي Content اكتب نمط زي *was debited*. اسمح بإذن الرسائل للقاعدة دي. لو الموبايل مش بيسمح بالإذن، استخدم لصق رسالة في مصاريف.",
            )}
          </li>
          <li>
            {w(
              "In the linked task, use Variable Set twice. Copy the event’s Sender into %bank_sender and its Content into %bank_text. In the Received Text event these are %evtprm(2) and %evtprm(3). Add a Stop action when %bank_text matches the verification-code filter below.",
              "في الـ Task المرتبط استخدم Variable Set مرتين. حط Sender بتاع الحدث في %bank_sender وContent في %bank_text. في Received Text دول %evtprm(2) و%evtprm(3). ضيف Stop لو %bank_text مطابق لفلتر أكواد التحقق اللي تحت.",
            )}
          </li>
          <li>
            {w(
              "Add a JavaScriptlet to assemble the JSON. This preserves quotes and line breaks in merchant names. Reuse %bank_payload if you retry the same request.",
              "ضيف JavaScriptlet عشان يجهّز JSON ويحافظ على علامات الاقتباس والسطور في اسم التاجر. لو بتكرر نفس الطلب استخدم نفس %bank_payload.",
            )}
            <pre dir="ltr">
              <code>{taskerBody}</code>
            </pre>
          </li>
          <li>
            {w(
              "Add HTTP Request. Choose POST, paste the copied HTTPS address in URL and put %bank_payload in Body. Add these two headers on separate lines, replacing DEVICE_KEY with your copied key.",
              "ضيف HTTP Request واختار POST. حط رابط HTTPS اللي نسخته في URL و%bank_payload في Body. اكتب الترويسات دي كل واحدة في سطر واستبدل DEVICE_KEY بمفتاح جهازك.",
            )}
            <pre dir="ltr">
              <code>
                {
                  "Content-Type:application/json\nAuthorization:Bearer DEVICE_KEY"
                }
              </code>
            </pre>
          </li>
        </ol>
        <a
          href="https://tasker.joaoapps.com/userguide/en/help/ah_http_request.html"
          target="_blank"
          rel="noopener noreferrer"
          className="text-link"
        >
          {w("Tasker HTTP Request guide", "دليل إعداد طلبات Tasker")}
        </a>
      </section>
      <section className="section" id="iphone">
        <SectionHeading
          title={w("iPhone with Shortcuts", "آيفون باستخدام الاختصارات")}
        />
        <ol className="setup-steps">
          <li>
            {w(
              "Open Shortcuts, choose Automation, then Message. Select your bank in Sender and enter a transaction phrase in Message Contains. Choose Run Immediately if your iOS version offers it. If you cannot select your bank’s sender, paste its alerts into Pending.",
              "افتح Shortcuts واختار Automation وبعدها Message. حدّد البنك في Sender واكتب عبارة خاصة بالعمليات في Message Contains. اختار Run Immediately لو موجودة. لو مش قادر تحدّد مرسل البنك، الصق رسائله في المراجعة.",
            )}
          </li>
          <li>
            {w(
              "Use the triggering message’s Content as the input for Match Text with the filter below. If it finds a match, use Stop This Shortcut before the network action.",
              "استخدم Content من الرسالة اللي شغّلت الأتمتة في Match Text مع الفلتر اللي تحت. لو فيه نتيجة شغّل Stop This Shortcut قبل خطوة إرسال الطلب.",
            )}
          </li>
          <li>
            {w(
              "Add Get Contents of URL with the copied HTTPS address. Set Method to POST. Under Headers, add Authorization with the value Bearer DEVICE_KEY, replacing DEVICE_KEY with the key for this iPhone.",
              "ضيف Get Contents of URL وحط رابط HTTPS. اختار POST. في Headers ضيف Authorization بقيمة Bearer DEVICE_KEY واستبدل DEVICE_KEY بمفتاح الآيفون ده.",
            )}
          </li>
          <li>
            {w(
              "Choose JSON for Request Body. For sender, insert the triggering message’s Sender or enter the exact bank identifier for this single-sender automation. For text, insert the message’s Content. If Shortcuts exposes the original message date, include it as receivedAt in ISO 8601 format with a time zone. An original timestamp and a bank reference help Masareef recognize a retry.",
              "اختار JSON في Request Body. في حقل sender حط مرسل الرسالة أو اكتب اسم البنك بالظبط لو القاعدة دي لمرسل واحد. في text اختار Content من الرسالة. لو Shortcuts بيعرض تاريخ وصول الرسالة الأصلي، ضيفه باسم receivedAt بصيغة ISO 8601 بتوقيت محدد. وقت الرسالة الأصلي ورقم مرجع البنك بيساعدوا مصاريف يتعرف على الإرسال المكرر.",
            )}
          </li>
        </ol>
        <a
          href="https://support.apple.com/guide/shortcuts/communication-triggers-apdd711f9dff/ios"
          target="_blank"
          rel="noopener noreferrer"
          className="text-link"
        >
          {w("Apple message automation guide", "دليل Apple لأتمتة الرسائل")}
        </a>
      </section>
      <section className="section">
        <SectionHeading
          title={w("Verification-code filter", "فلتر أكواد التحقق")}
        />
        <p>
          {w(
            "Use this regular expression in the phone’s stop condition. In Tasker choose Matches Regex. In Shortcuts use Match Text. Masareef also checks incoming messages for verification codes.",
            "استخدم التعبير ده في شرط الإيقاف على الموبايل. في Tasker اختار Matches Regex وفي Shortcuts استخدم Match Text. مصاريف بيراجع الرسائل الواردة كمان عشان يستبعد أكواد التحقق.",
          )}
        </p>
        <pre dir="ltr">
          <code>{skipCodes}</code>
        </pre>
      </section>
      <section className="section">
        <SectionHeading title={w("Review the first alert", "راجع أول رسالة")} />
        <p>
          {w(
            "The next matching SMS should appear in Pending. Check the amount, currency, merchant and date. Approve adds one entry to your ledger. Deny dismisses the alert. Both actions are confined to Masareef. You can revoke the device key from Pending at any time.",
            "أول رسالة مطابقة هتظهر في المراجعة. راجع المبلغ والعملة والتاجر والتاريخ. الموافقة بتضيف سجل واحد للدفتر، والرفض بيستبعد الرسالة. الاختيارين جوه مصاريف بس. تقدر تلغي مفتاح الجهاز في أي وقت.",
          )}{" "}
          <Link href="/pending" className="text-link">
            {w("Open Pending", "افتح المراجعة")}
          </Link>
        </p>
      </section>
    </main>
  );
}
