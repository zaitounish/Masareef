"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  createBankDevice,
  listBankDevices,
  revokeBankDevice,
  updateBankDeviceSenders,
} from "@/lib/bank-devices";
import {
  MAX_BANK_SENDER_TEXT_LENGTH,
  parseBankSenderList,
} from "@/lib/bank-sender";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import { useWords } from "@/components/LedgerForm";
import {
  Dialog,
  displayDate,
  Icon,
  SectionHeading,
} from "@/components/ui/Daftar";

type Device = Awaited<ReturnType<typeof listBankDevices>>[number];
type Paired = Awaited<ReturnType<typeof createBankDevice>>;
type Platform = "android" | "iphone";

function readSenders(
  value: string,
  w: ReturnType<typeof useWords>,
): { allowedSenders: string[] } | { error: string } {
  const result =
    value.length > MAX_BANK_SENDER_TEXT_LENGTH
      ? { reason: "too_long" as const }
      : parseBankSenderList(value.split(/\r?\n/));
  if ("allowedSenders" in result) return result;
  if (result.reason === "invalid")
    return {
      error: w(
        "Check line " +
          result.line +
          ". Enter an exact sender name or number of up to 64 characters.",
        "راجع السطر " +
          result.line.toLocaleString("ar-EG") +
          ". اكتب اسم مرسل البنك أو رقمه بالضبط في حدود ٦٤ حرف.",
      ),
    };
  if (result.reason === "too_long")
    return {
      error: w(
        "The list can contain up to " +
          MAX_BANK_SENDER_TEXT_LENGTH.toLocaleString("en-GB") +
          " characters.",
        "الحد الأقصى للقائمة هو " +
          MAX_BANK_SENDER_TEXT_LENGTH.toLocaleString("ar-EG") +
          " حرف.",
      ),
    };
  return {
    error: w(
      "Enter at least one bank sender.",
      "اكتب مرسل بنك واحد على الأقل.",
    ),
  };
}

function SenderField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error: string;
}) {
  const w = useWords();
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>
        {w("Allowed bank senders", "مرسلي البنوك المسموح لهم")}
      </label>
      <textarea
        id={id}
        name="senders"
        rows={4}
        required
        dir="auto"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={id + "-hint" + (error ? " " + id + "-error" : "")}
      />
      <small id={id + "-hint"}>
        {w(
          "Copy each sender name or number exactly as it appears in Messages. Enter one sender per line.",
          "انسخ اسم كل مرسل أو رقمه زي ما بيظهر في الرسائل. اكتب كل مرسل في سطر.",
        )}
      </small>
      {error && (
        <p className="error-message" id={id + "-error"} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const w = useWords();
  const text = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      text.current?.focus();
      text.current?.select();
      setState("manual");
    }
  }
  return (
    <div className="bank-copy">
      <label className="field">
        {label}
        <input
          ref={text}
          type="text"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <button
        type="button"
        className="btn btn-subtle"
        aria-label={w("Copy ", "نسخ ") + label}
        onClick={copy}
      >
        <Icon name={state === "copied" ? "check" : "copy"} size={16} />
        {w("Copy", "نسخ")}
      </button>
      {state !== "idle" && (
        <small role="status">
          {state === "copied"
            ? w("Copied.", "اتنسخ.")
            : w(
                "The value is selected. Use your device’s Copy command.",
                "القيمة متحددة. استخدم أمر النسخ على جهازك.",
              )}
        </small>
      )}
    </div>
  );
}

function PairPhone({
  onClose,
  onCreated,
  refresh,
}: {
  onClose: () => void;
  onCreated: (device: Device) => void;
  refresh: () => void;
}) {
  const w = useWords();
  const { mutate, overview } = useStore();
  const [platform, setPlatform] = useState<Platform>("android");
  const [paired, setPaired] = useState<Paired | null>(null);
  const [senders, setSenders] = useState("");
  const [senderError, setSenderError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const help = "/pending/setup#" + platform;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!overview || lock.current) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "").trim();
    const parsed = readSenders(senders, w);
    if ("error" in parsed) {
      setSenderError(parsed.error);
      return;
    }
    if (!name) {
      setError(w("Enter a name for this phone.", "اكتب اسم للموبايل ده."));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await mutate((ledger) =>
        createBankDevice(
          { name, allowedSenders: parsed.allowedSenders },
          ledger,
        ),
      );
      setPaired(result);
      onCreated(result.device);
    } catch {
      setError(
        w(
          "Pairing could not be confirmed. Check your connected phones before creating another token.",
          "مقدرناش نأكد الربط. راجع الموبايلات المربوطة قبل ما تعمل مفتاح جديد.",
        ),
      );
      refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={
        paired
          ? w("Finish phone setup", "كمّل إعداد الموبايل")
          : w("Connect a phone", "اربط موبايل")
      }
      onClose={() => {
        if (!lock.current) onClose();
      }}
    >
      {paired ? (
        <div className="stack">
          <p>
            {w(
              "Copy this token into your phone’s automation before closing. It is shown once.",
              "انسخ المفتاح في التشغيل التلقائي على موبايلك قبل ما تقفل. المفتاح بيظهر مرة واحدة.",
            )}
          </p>
          <CopyValue
            label={w("Intake URL", "رابط استقبال الرسائل")}
            value={new URL("/api/bank-alerts", window.location.origin).href}
          />
          <CopyValue
            label={w("Device token", "مفتاح الموبايل")}
            value={paired.token}
          />
          <p className="muted bank-note">
            {w(
              "Add the token to the Authorization header as Bearer followed by a space and the token.",
              "في ترويسة Authorization اكتب Bearer، بعدها مسافة وبعدها المفتاح.",
            )}
          </p>
          <Link
            className="text-link"
            href={help}
            rel="noreferrer"
            target="_blank"
          >
            {platform === "android"
              ? w("Open Android setup", "افتح إعدادات أندرويد")
              : w("Open iPhone setup", "افتح إعدادات آيفون")}{" "}
            <Icon name="arrow" size={15} className="directional" />
          </Link>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={onClose}>
              {w("Done", "تمام")}
            </button>
          </div>
        </div>
      ) : (
        <form className="stack" onSubmit={submit} aria-busy={busy}>
          <fieldset className="stack" disabled={busy}>
            <label className="field">
              {w("Phone platform", "نظام الموبايل")}
              <select
                value={platform}
                aria-label={w("Phone platform", "نظام الموبايل")}
                onChange={(e) => setPlatform(e.target.value as Platform)}
              >
                <option value="android">Android</option>
                <option value="iphone">iPhone</option>
              </select>
            </label>
            <label className="field">
              {w("Phone name", "اسم الموبايل")}
              <input
                name="name"
                maxLength={60}
                required
                autoComplete="off"
                dir="auto"
              />
            </label>
            <SenderField
              value={senders}
              onChange={(value) => {
                setSenders(value);
                setSenderError("");
              }}
              error={senderError}
            />
          </fieldset>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !overview}
            >
              {busy
                ? w("Connecting…", "بنربط…")
                : w("Create device token", "إنشاء مفتاح للموبايل")}
            </button>
          </div>
          <Link
            href={help}
            className="text-link"
            target="_blank"
            rel="noreferrer"
          >
            {platform === "android"
              ? w("Read Android setup", "اقرأ دليل أندرويد")
              : w("Read iPhone setup", "اقرأ دليل آيفون")}
          </Link>
        </form>
      )}
    </Dialog>
  );
}

function EditSenders({
  device,
  onSaved,
  onUnavailable,
  onClose,
}: {
  device: Device;
  onSaved: (device: Device) => void;
  onUnavailable: () => void;
  onClose: () => void;
}) {
  const w = useWords();
  const { mutate } = useStore();
  const [previousSenders, setPreviousSenders] = useState(device.allowedSenders);
  const [senders, setSenders] = useState(device.allowedSenders.join("\n"));
  const [senderError, setSenderError] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const parsed = readSenders(senders, w);
    if ("error" in parsed) {
      setSenderError(parsed.error);
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await mutate((ledger) =>
        updateBankDeviceSenders(
          {
            id: device.id,
            previousSenders,
            allowedSenders: parsed.allowedSenders,
          },
          ledger,
        ),
      );
      if (result.status === "updated") onSaved(result.device);
      else if (result.status === "unavailable") onUnavailable();
      else {
        setPreviousSenders(result.device.allowedSenders);
        setConflict(true);
      }
    } catch {
      setError(
        w(
          "Couldn’t confirm the change. Check your connection and try again.",
          "مقدرناش نأكد التغيير. راجع اتصالك وجرّب تاني.",
        ),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={w("Edit bank senders", "تعديل مرسلي البنوك")}
      onClose={() => {
        if (!lock.current) onClose();
      }}
    >
      <form className="stack" onSubmit={submit} aria-busy={busy}>
        <p>
          <bdi>{device.name}</bdi> ·{" "}
          {w(
            "When you add a bank, include its sender in your phone’s forwarding rule too. Your device token stays the same.",
            "لما تضيف بنك، ضيف المرسل كمان لقاعدة تحويل الرسائل على موبايلك. مفتاح الموبايل هيفضل زي ما هو.",
          )}
        </p>
        <fieldset className="stack" disabled={busy}>
          <SenderField
            value={senders}
            onChange={(value) => {
              setSenders(value);
              setSenderError("");
            }}
            error={senderError}
          />
        </fieldset>
        {conflict && (
          <div className="notice">
            <p role="alert">
              {w(
                "Another edit was saved for this phone. It currently accepts messages from",
                "اتحفظ تعديل تاني للموبايل ده. الموبايل بيقبل دلوقتي رسايل من",
              )}{" "}
              <bdi>{previousSenders.join(w(", ", "، "))}</bdi>.{" "}
              {w("Review your list before saving.", "راجع قائمتك قبل الحفظ.")}
            </p>
            <button
              className="text-link"
              type="button"
              disabled={busy}
              onClick={() => {
                setSenders(previousSenders.join("\n"));
                setSenderError("");
                setConflict(false);
              }}
            >
              {w("Load saved senders", "استخدم القائمة المحفوظة")}
            </button>
          </div>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? w("Saving…", "بنحفظ…") : w("Save senders", "حفظ المرسلين")}
          </button>
          <button
            className="btn btn-subtle"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            {w("Cancel", "إلغاء")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function BankDevices() {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { userId, overview, mutate, revision } = useStore();
  const currency = overview?.currency || "";
  const [attempt, setAttempt] = useState(0);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [editing, setEditing] = useState<Device | null>(null);
  const [revoking, setRevoking] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const listGeneration = useRef(0);
  function refreshDevices() {
    listGeneration.current++;
    setAttempt((n) => n + 1);
  }
  useEffect(() => {
    if (!userId || !currency) return;
    const request = listGeneration.current;
    let live = true;
    listBankDevices({ ownerId: userId, currency })
      .then((rows) => {
        if (live && request === listGeneration.current) {
          setDevices(rows);
          setFailed(false);
        }
      })
      .catch(() => {
        if (live && request === listGeneration.current) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [userId, currency, revision, attempt]);
  const active = devices?.filter((d) => !d.revokedAt) ?? [];
  async function revoke() {
    if (!revoking || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await mutate((ledger) => revokeBankDevice(revoking.id, ledger));
      setDevices((rows) => rows?.filter((d) => d.id !== revoking.id) ?? []);
      setNotice(w("Phone disconnected.", "اتلغى ربط الموبايل."));
      setRevoking(null);
      refreshDevices();
    } catch {
      setError(
        w(
          "Disconnecting could not be confirmed. Check your connection and retry.",
          "مقدرناش نأكد إلغاء الربط. راجع اتصالك وجرّب تاني.",
        ),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="section bank-devices" id="devices">
      <SectionHeading title={w("Connected phones", "الموبايلات المربوطة")} />
      <p className="bank-note">
        {w(
          "Forward selected bank texts from an Android phone or iPhone to Pending.",
          "حوّل رسائل البنك اللي تختارها من أندرويد أو آيفون لقائمة المراجعة.",
        )}
      </p>
      {failed && (
        <p className="notice" role="status">
          {w("Couldn’t load your phones.", "مقدرناش نحمّل الموبايلات.")}{" "}
          <button className="text-link" type="button" onClick={refreshDevices}>
            {w("Retry", "حاول تاني")}
          </button>
        </p>
      )}
      {devices === null && !failed && (
        <p className="muted">{w("Loading phones…", "بنحمّل الموبايلات…")}</p>
      )}
      {devices && !active.length && (
        <p className="bank-empty-phones">
          {w("No phones connected yet.", "لسه مفيش موبايلات مربوطة.")}
        </p>
      )}
      {active.length > 0 && (
        <ul className="bank-device-list">
          {active.map((d) => (
            <li key={d.id}>
              <div className="bank-device-main">
                <Icon name="phone" size={19} />
                <div>
                  <strong dir="auto">{d.name}</strong>
                  <small>
                    <bdi>
                      {d.allowedSenders.slice(0, 3).join(ar ? "، " : ", ")}
                    </bdi>
                    {d.allowedSenders.length > 3 &&
                      w(
                        " and " +
                          (d.allowedSenders.length - 3).toLocaleString(
                            "en-GB",
                          ) +
                          " more",
                        " و" +
                          (d.allowedSenders.length - 3).toLocaleString(
                            "ar-EG",
                          ) +
                          " كمان",
                      )}{" "}
                    · <bdi>{d.currency}</bdi>
                  </small>
                  <small>
                    {d.lastUsedAt
                      ? w("Last received ", "آخر استقبال ") +
                        displayDate(d.lastUsedAt, ar, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })
                      : w("Awaiting first message", "في انتظار أول رسالة")}
                  </small>
                  {currency && d.currency !== currency && (
                    <small className="badge badge-warn">
                      {w(
                        "Currency changed — reconnect this phone",
                        "العملة اتغيّرت — أعد ربط الموبايل ده",
                      )}
                    </small>
                  )}
                </div>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="text-link"
                  aria-label={
                    w("Edit bank senders for ", "تعديل مرسلي البنوك على ") +
                    d.name
                  }
                  onClick={() => {
                    setNotice("");
                    setEditing(d);
                  }}
                >
                  {w("Edit senders", "تعديل المرسلين")}
                </button>
                <button
                  type="button"
                  className="text-link over"
                  aria-label={w("Disconnect ", "إلغاء ربط ") + d.name}
                  onClick={() => {
                    setError("");
                    setNotice("");
                    setRevoking(d);
                  }}
                >
                  {w("Disconnect", "إلغاء الربط")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {notice && (
        <p className="muted" role="status">
          {notice}
        </p>
      )}
      <div className="bank-device-actions">
        <button
          type="button"
          className="btn btn-subtle"
          disabled={!currency || active.length >= 12}
          onClick={() => {
            setNotice("");
            setPairing(true);
          }}
        >
          <Icon name="plus" size={16} />
          {w("Connect a phone", "اربط موبايل")}
        </button>
        <Link href="/pending/setup" className="text-link">
          {w("Phone setup guide", "دليل ربط الموبايل")}
        </Link>
      </div>
      {active.length >= 12 && (
        <p className="bank-note">
          {w(
            "Disconnect a phone to add another.",
            "الغي ربط موبايل عشان تضيف غيره.",
          )}
        </p>
      )}
      {pairing && (
        <PairPhone
          onClose={() => setPairing(false)}
          onCreated={(device) => {
            setDevices((rows) => [
              device,
              ...(rows || []).filter((d) => d.id !== device.id),
            ]);
            refreshDevices();
          }}
          refresh={refreshDevices}
        />
      )}
      {editing && (
        <EditSenders
          device={editing}
          onSaved={(device) => {
            setDevices(
              (rows) =>
                rows?.map((d) => (d.id === device.id ? device : d)) ?? [device],
            );
            setEditing(null);
            setNotice(w("Bank senders updated.", "اتحدثت قائمة مرسلي البنوك."));
            refreshDevices();
          }}
          onUnavailable={() => {
            setDevices(
              (rows) => rows?.filter((d) => d.id !== editing.id) ?? [],
            );
            setEditing(null);
            setNotice(
              w("This phone has been disconnected.", "اتلغى ربط الموبايل ده."),
            );
            refreshDevices();
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {revoking && (
        <Dialog
          title={w("Disconnect phone?", "تلغي ربط الموبايل؟")}
          onClose={() => {
            if (!lock.current) setRevoking(null);
          }}
        >
          <div className="stack">
            <p>
              <bdi>{revoking.name}</bdi> ·{" "}
              {w(
                "This revokes its token and stops future messages from this connection.",
                "مفتاح الموبايل هيتلغى والرسائل الجديدة من الربط ده هتقف.",
              )}
            </p>
            {error && (
              <p role="alert" className="error-message">
                {error}
              </p>
            )}
            <div className="row">
              <button
                type="button"
                disabled={busy}
                className="btn btn-danger"
                onClick={revoke}
              >
                {busy
                  ? w("Disconnecting…", "بنلغي الربط…")
                  : w("Disconnect phone", "إلغاء ربط الموبايل")}
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={busy}
                onClick={() => setRevoking(null)}
              >
                {w("Cancel", "إلغاء")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
