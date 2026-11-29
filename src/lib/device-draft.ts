export type DraftSlot = { key: string; raw: string | null };
type StoredDraft = {
  key: string;
  description: string;
  date: string;
  voice: boolean;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function belongsTo(key: string, primary: string) {
  return (
    key === primary ||
    (key.startsWith(primary + ":") && uuid.test(key.slice(primary.length + 1)))
  );
}

export function listDeviceDrafts(
  owner: string,
  except?: string,
): StoredDraft[] {
  const primary = "masareef:draft:" + owner;
  const result: StoredDraft[] = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key || key === except || !belongsTo(key, primary)) continue;
      try {
        const value = JSON.parse(localStorage.getItem(key) || "null");
        if (!value || typeof value !== "object") continue;
        const voice = value.mode === "voice";
        const row = voice ? value.items?.[0] : value;
        result.push({
          key,
          voice,
          description:
            typeof row?.description === "string" ? row.description.trim() : "",
          date: typeof row?.date === "string" ? row.date : "",
        });
      } catch {
        // A damaged draft must not hide other drafts.
      }
    }
  } catch {
    // The editor can still work in memory when storage is unavailable.
  }
  return result;
}

function rememberSlot(owner: string, key: string) {
  try {
    sessionStorage.setItem("masareef:tab-draft:" + owner, key);
  } catch {
    // Local storage may still be available.
  }
}

export function openDeviceDraft(owner: string, selected?: string): DraftSlot {
  const primary = "masareef:draft:" + owner;
  try {
    let key = selected;
    if (!key) {
      try {
        key =
          sessionStorage.getItem("masareef:tab-draft:" + owner) ?? undefined;
      } catch {}
    }
    if (!key || !belongsTo(key, primary)) key = primary;
    let raw = localStorage.getItem(key);
    if (!selected && raw === null) {
      const first = listDeviceDrafts(owner)[0];
      if (first) {
        key = first.key;
        raw = localStorage.getItem(key);
      }
    }
    if (selected) rememberSlot(owner, key);
    return { key, raw };
  } catch {
    return { key: primary, raw: null };
  }
}

export function writeDeviceDraft(
  owner: string,
  slot: DraftSlot,
  raw: string | null,
): DraftSlot {
  let key = slot.key;
  const current = localStorage.getItem(key);
  if (current !== slot.raw && current !== raw) {
    // Another window changed this draft. Give this window its own copy.
    key = "masareef:draft:" + owner + ":" + crypto.randomUUID();
  }
  if (raw === null) localStorage.removeItem(key);
  else localStorage.setItem(key, raw);
  rememberSlot(owner, key);
  return { key, raw };
}
