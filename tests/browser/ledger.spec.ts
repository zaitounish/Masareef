import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { testMailbox } from "./mailbox";

const mail = testMailbox();
test.beforeAll(() => mail.start());
test.afterAll(() => mail.stop());
const account = () => randomUUID() + "@example.test";

async function login(page: Page, base: string, email: string, path = "/add") {
  await page
    .context()
    .addCookies([{ name: "masareef-language", value: "en", url: base }]);
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await expect.poll(() => Boolean(mail.link(email))).toBe(true);
  await page.goto(mail.link(email)!);
  await expect(page).toHaveURL(base + path);
}

test("email link restores the destination, first expense and bill reservations reconcile", async ({
  page,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, baseURL!, account(), "/add?category=Sadqa");
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page
    .getByLabel(/Amount/i)
    .first()
    .fill("0.49");
  await page
    .getByLabel(/Description/i)
    .first()
    .fill("First metro fare");
  await page
    .getByLabel(/Category/i)
    .first()
    .selectOption("Transportation");
  await page.getByRole("button", { name: "Save expense", exact: true }).click();
  await expect(
    page.getByText("Saved to your ledger.", { exact: false }),
  ).toBeVisible();
  await page.goto("/history");
  await expect(page.getByText("First metro fare").first()).toBeVisible();
  await page.goto("/commitments");
  await page
    .getByRole("button", { name: "Set up budget", exact: true })
    .click();
  let modal = page.getByRole("dialog");
  await modal.getByLabel("Income received").fill("2000");
  await modal.getByLabel("Monthly spending budget").fill("1000");
  await modal.getByRole("button", { name: "Save budget" }).click();
  await expect(modal).toHaveCount(0);
  await page.getByRole("button", { name: "Add a commitment" }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Name", { exact: true }).fill("Internet bill");
  await modal.getByLabel("Payment amount").fill("300");
  await modal.getByRole("button", { name: "Save schedule" }).click();
  await expect(modal).toHaveCount(0);
  const balance = page.locator(".statement-total");
  await expect(balance).toContainText("699.51");
  await page.getByRole("button", { name: "Pay", exact: true }).first().click();
  await page
    .getByRole("button", { name: "Confirm payment", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(balance).toContainText("699.51");
  const csv = await page.request.get("/api/transactions/export");
  expect(csv.ok()).toBe(true);
  const text = await csv.text();
  expect(text).toContain("First metro fare");
  expect(text).toContain("Internet bill");
  expect(text).toContain("0.49");
  expect(errors).toEqual([]);
});

test("a disconnected draft reopens under its owner and is never saved on reconnect", async ({
  page,
  context,
  baseURL,
}) => {
  await login(page, baseURL!, account());
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page
    .getByLabel(/Description/i)
    .first()
    .fill("Private unsaved note");
  await page
    .getByLabel(/Amount/i)
    .first()
    .fill("43.25");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await expect(
    page.getByRole("button", { name: "Save expense" }),
  ).toBeDisabled();
  await page.goto("/offline");
  await expect(page.locator("body")).toContainText(/offline|اتصال/i);
  await context.setOffline(false);
  await page.goto("/add");
  await expect(page.getByLabel(/Description/i).first()).toHaveValue(
    "Private unsaved note",
  );
  const before = await page.request.get("/api/transactions/export");
  expect(await before.text()).not.toContain("Private unsaved note");
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth\/signin/);
  await login(page, baseURL!, account());
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await expect(page.getByLabel(/Description/i).first()).toHaveValue("");
});

test("legacy recovery preserves equal-looking purchases, zero settings and opening goal balances", async ({
  page,
  baseURL,
}) => {
  await login(page, baseURL!, account(), "/settings");
  await page.evaluate(() => {
    const today = new Date().toISOString();
    localStorage.setItem(
      "masareef-store-v1",
      JSON.stringify({
        currency: "EGP",
        transactions: ["ride-a", "ride-b"].map((id) => ({
          id: crypto.randomUUID() + id,
          date: today,
          amount: 4,
          description: "Matching metro ride",
          category: "Transportation",
        })),
        goals: [
          {
            id: crypto.randomUUID(),
            title: "Earlier savings",
            targetAmount: 500,
            currentAmount: 125,
          },
        ],
        monthlySettings: { "2024-01": { income: 0, budget: 0, sadqaGoal: 0 } },
      }),
    );
  });
  await page.reload();
  await page.getByRole("button", { name: "Review my device copy" }).click();
  await page
    .getByRole("button", { name: "These are my records, import them" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "The records and amounts match",
  );
  const original = await page.evaluate(() =>
    localStorage.getItem("masareef-store-v1"),
  );
  expect(original).toContain("125");
  const exported = await (
    await page.request.get("/api/transactions/export")
  ).text();
  expect(exported.match(/Matching metro ride/g)).toHaveLength(2);
  await page.goto("/commitments");
  await expect(
    page.locator(".saving-goal").filter({ hasText: "Earlier savings" }),
  ).toContainText("125");
});

test("a partially imported device copy can link an existing expense and retain a second identical fare", async ({
  page,
  baseURL,
}) => {
  await login(page, baseURL!, account(), "/settings");
  const fare = {
    date: "2025-04-10",
    amount: 5,
    description: "Old fare",
    category: "Transportation",
  };
  expect(
    (await page.request.post("/api/transactions", { data: fare })).ok(),
  ).toBe(true);
  await page.evaluate((data) => {
    localStorage.setItem(
      "masareef-store-v1",
      JSON.stringify({
        transactions: [
          { ...data, id: crypto.randomUUID() },
          { ...data, id: crypto.randomUUID() },
        ],
      }),
    );
    localStorage.setItem(
      "masareef-migrated-sigs",
      JSON.stringify([
        [data.date, data.amount, data.description, data.category].join("|"),
      ]),
    );
  }, fare);
  await page.reload();
  await page.getByRole("button", { name: "Review my device copy" }).click();
  const modal = page.getByRole("dialog");
  await modal
    .getByRole("checkbox", { name: /I confirm that the amounts/ })
    .check();
  await modal
    .getByRole("button", { name: "These are my records, import them" })
    .click();
  await modal.getByRole("button", { name: /Use existing entry/ }).click();
  await expect(modal).toContainText("The records and amounts match");
  const csv = await (await page.request.get("/api/transactions/export")).text();
  expect(csv.match(/Old fare/g)).toHaveLength(2);
});

test("a lost save response can be retried after reload without duplicating the expense", async ({
  page,
  baseURL,
}) => {
  await login(page, baseURL!, account());
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page.getByLabel(/Amount/).fill("18.75");
  await page.getByLabel("Description").fill("Lost response metro");
  await page.getByLabel("Category").selectOption("Transportation");
  const submit = page.getByRole("button", {
    name: "Save expense",
    exact: true,
  });
  await expect(submit).toBeEnabled();
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    let dropped = false;
    window.fetch = async (input, init) => {
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      const response = await original(input, init);
      if (!dropped && headers.has("Next-Action")) {
        dropped = true;
        await response.arrayBuffer();
        throw new TypeError("Simulated lost response");
      }
      return response;
    };
  });
  await submit.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Save could not be confirmed" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(
    page.getByText("Saved to your ledger.", { exact: false }),
  ).toBeVisible();
  const csv = await (await page.request.get("/api/transactions/export")).text();
  expect(csv.match(/Lost response metro/g)).toHaveLength(1);
});

test.describe("voice review", () => {
  test.use({ serviceWorkers: "block", permissions: ["microphone"] });
  test("a short recording releases its microphone and posts corrected items in one reviewed batch", async ({
    page,
    baseURL,
  }) => {
    await page.addInitScript(() => {
      const streams: MediaStream[] = [];
      const get = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      navigator.mediaDevices.getUserMedia = async (options) => {
        const stream = await get(options);
        streams.push(stream);
        return stream;
      };
      Object.defineProperty(window, "testMediaReleased", {
        value: () =>
          streams.length > 0 &&
          streams.every((s) =>
            s.getTracks().every((t) => t.readyState === "ended"),
          ),
      });
    });
    await page.route("**/api/transcribe", (route) =>
      route.fulfill({ json: { text: "Cash fares and a sandwich" } }),
    );
    await page.route("**/api/extract", (route) =>
      route.fulfill({
        json: {
          Items: [
            {
              Amount: null,
              Description: "Cash fares",
              Category: "Transportation",
              DateNeedsReview: true,
            },
            {
              Amount: 13.25,
              Description: "Sandwich",
              Category: "Food",
              Date: "2025-02-02",
            },
          ],
        },
      }),
    );
    await login(page, baseURL!, account());
    await page.getByRole("button", { name: "Voice", exact: true }).click();
    await page.getByRole("button", { name: "Start recording" }).click();
    await expect(page.getByRole("timer")).toContainText("0:01");
    await page.getByRole("button", { name: "Stop recording" }).click();
    await expect(
      page.getByRole("heading", { name: "Review expenses" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => Reflect.get(window, "testMediaReleased")()),
      )
      .toBe(true);
    await expect(page.getByLabel(/Amount/).first()).toHaveValue("");
    await expect(page.getByLabel("Date", { exact: true }).first()).toHaveValue(
      "",
    );
    await page
      .getByLabel(/Amount/)
      .first()
      .fill("5.25");
    await page.getByLabel("Date", { exact: true }).first().fill("2025-02-02");
    await page.getByRole("button", { name: "Save all expenses" }).click();
    await expect(
      page.getByText("Saved to your ledger.", { exact: false }),
    ).toBeVisible();
    const csv = await (
      await page.request.get("/api/transactions/export")
    ).text();
    expect(csv.match(/Cash fares/g)).toHaveLength(1);
    expect(csv.match(/Sandwich/g)).toHaveLength(1);
    expect(csv).toContain("5.25");
  });
});

test("English bank messages wait for approval and a denied alert never enters the ledger", async ({
  page,
  baseURL,
}) => {
  await login(page, baseURL!, account(), "/pending");
  await page.getByRole("button", { name: "Paste bank SMS" }).click();
  let modal = page.getByRole("dialog");
  await modal
    .getByLabel("Message text")
    .fill("OTP 123456 for a purchase of EGP 500");
  await modal.getByRole("button", { name: "Add to Pending" }).click();
  await expect(modal).toContainText("verification code");
  await modal.getByLabel("Bank sender (optional)").fill("ExampleBank");
  await modal
    .getByLabel("Message text")
    .fill(
      "Card ending 4321 was used for EGP 145.50 at River Books on 19/11/2026. Available balance EGP 9,250.00.",
    );
  await modal.getByRole("button", { name: "Add to Pending" }).click();
  await expect(modal.getByLabel("Amount", { exact: true })).toHaveValue(
    "145.5",
  );
  expect(
    await (await page.request.get("/api/transactions/export")).text(),
  ).not.toContain("River Books");
  await modal
    .getByLabel("Merchant or description")
    .fill("River Books purchase");
  await modal.getByLabel("Category", { exact: true }).selectOption("Lifestyle");
  await modal.getByRole("button", { name: "Approve and record" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Paste bank SMS" }).click();
  modal = page.getByRole("dialog");
  await modal
    .getByLabel("Message text")
    .fill("Card purchase of EGP 22.00 at Late Taxi on 19/11/2026.");
  await modal.getByRole("button", { name: "Add to Pending" }).click();
  await modal.getByRole("button", { name: "Deny", exact: true }).click();
  await modal.getByRole("button", { name: "Confirm denial" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const csv = await (await page.request.get("/api/transactions/export")).text();
  expect(csv.match(/River Books purchase/g)).toHaveLength(1);
  expect(csv).not.toContain("Late Taxi");
});

test("a paired phone can submit a bank alert for review and stops working after disconnection", async ({
  page,
  baseURL,
  playwright,
}) => {
  await login(page, baseURL!, account(), "/pending");
  await page
    .getByRole("button", { name: "Connect a phone", exact: true })
    .click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Phone name").fill("Fixture phone");
  await modal.getByLabel("Allowed bank senders").fill("ExampleBank");
  await modal.getByRole("button", { name: "Create device token" }).click();
  const token = await modal
    .getByRole("textbox", { name: "Device token", exact: true })
    .inputValue();
  const intake = await modal
    .getByRole("textbox", { name: "Intake URL", exact: true })
    .inputValue();
  expect(intake).toBe(baseURL + "/api/bank-alerts");
  await modal.getByRole("button", { name: "Done" }).click();
  await page
    .getByRole("button", { name: "Edit bank senders for Fixture phone" })
    .click();
  await modal
    .getByLabel("Allowed bank senders")
    .fill("ExampleBank\nPayrollBank");
  await modal.getByRole("button", { name: "Save senders" }).click();
  await expect(modal).toHaveCount(0);
  const phone = await playwright.request.newContext();
  try {
    const options = {
      headers: { Authorization: "Bearer " + token },
      data: {
        eventId: "fixture-cash-in-1",
        sender: "PayrollBank",
        text: "Your account was credited with EGP 600.25 from Example Payroll on 19 Nov 2026.",
      },
    };
    expect((await phone.post(intake, options)).status()).toBe(202);
    expect((await phone.post(intake, options)).status()).toBe(202);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    const alert = page
      .locator(".bank-row")
      .filter({ hasText: "Example Payroll" });
    await expect(alert).toHaveCount(1);
    await alert.click();
    await modal.getByRole("button", { name: "Approve and record" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const csv = await (
      await page.request.get("/api/transactions/export")
    ).text();
    expect(csv.match(/Example Payroll/g)).toHaveLength(1);
    await page
      .getByRole("button", { name: "Disconnect Fixture phone" })
      .click();
    await modal
      .getByRole("button", { name: "Disconnect phone", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect([401, 403]).toContain((await phone.post(intake, options)).status());
  } finally {
    await phone.dispose();
  }
  await page.goto("/pending/setup#iphone");
  await expect(
    page.getByRole("heading", { name: "iPhone with Shortcuts" }),
  ).toBeVisible();
  await page.goto("/pending/setup#android");
  await expect(
    page.getByRole("heading", { name: "Android with Tasker" }),
  ).toBeVisible();
});

test("one account can review distinct formats across banks and replay a phone alert after removing its format", async ({
  page,
  baseURL,
  playwright,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, baseURL!, account(), "/pending");
  await page.getByRole("link", { name: "Bank formats", exact: true }).click();
  const slip = "Slip issued | {currency} {amount} | {merchant} | {date}";
  const pay = "Payroll note | {currency} {amount} | {merchant} | {date}";
  const sms = "Slip issued | EGP 84.20 | Nile Paper | 04/11/2026";
  async function saveFormat(
    sender: string,
    name: string,
    pattern: string,
    direction: string,
    order: string,
  ) {
    await page.getByRole("button", { name: "Add format" }).click();
    await page.getByLabel("Bank sender", { exact: true }).fill(sender);
    await page.getByLabel("Format name").fill(name);
    await page.getByLabel("Money direction").selectOption(direction);
    await page.getByLabel("Date order").selectOption(order);
    await page.getByLabel("Message template").fill(pattern);
    await page
      .getByLabel("Sample message for preview")
      .fill(
        pattern === slip
          ? sms
          : "Payroll note | EGP 600.50 | Atlas Studio | 04/11/2026",
      );
    await page.getByRole("button", { name: "Preview match" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Matched" }),
    ).toContainText(order === "dmy" ? "4 Nov 2026" : "11 Apr 2026");
    await page.getByRole("button", { name: "Save format" }).click();
    await expect(
      page.locator(".format-list").getByText(name, { exact: true }),
    ).toBeVisible();
  }
  await saveFormat("RiverBank", "Card slips", slip, "expense", "dmy");
  await saveFormat("RiverBank", "Salary slips", pay, "income", "dmy");
  await saveFormat("DeltaBank", "Payment slips", slip, "income", "mdy");
  const riverFormats = page.locator("section").filter({
    has: page.getByRole("heading", { name: "RIVERBANK", exact: true }),
  });
  await expect(riverFormats.locator("li")).toHaveCount(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "Back to Pending" }).click();
  const modal = page.getByRole("dialog");
  await page.getByRole("button", { name: "Paste bank SMS" }).click();
  await expect(modal.locator("datalist option")).toHaveCount(2);
  await modal.getByLabel("Bank sender (optional)").fill("RiverBank");
  await modal.getByLabel("Message text").fill(sms);
  await modal.getByRole("button", { name: "Add to Pending" }).click();
  await expect(modal.getByLabel("Transaction type")).toHaveValue("expense");
  await expect(modal.getByLabel("Transaction date")).toHaveValue("2026-11-04");
  await expect(modal.getByLabel("Merchant or description")).toHaveValue(
    "Nile Paper",
  );
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("button", { name: "Connect a phone", exact: true })
    .click();
  await modal.getByLabel("Phone name").fill("Two-bank phone");
  await modal.getByLabel("Allowed bank senders").fill("RiverBank\nDeltaBank");
  await modal.getByRole("button", { name: "Create device token" }).click();
  const token = await modal
    .getByRole("textbox", { name: "Device token", exact: true })
    .inputValue();
  await modal.getByRole("button", { name: "Done" }).click();

  const phone = await playwright.request.newContext({
    extraHTTPHeaders: { Authorization: "Bearer " + token },
  });
  const endpoint = baseURL + "/api/bank-alerts";
  const data = { sender: "DeltaBank", text: sms, eventId: "delta-slip-1" };
  try {
    expect((await phone.post(endpoint, { data })).status()).toBe(202);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    const incoming = page.locator(".bank-row").filter({ hasText: "DELTABANK" });
    await expect(incoming).toHaveCount(1);
    await incoming.click();
    await expect(modal.getByLabel("Transaction type")).toHaveValue("income");
    await expect(modal.getByLabel("Transaction date")).toHaveValue(
      "2026-04-11",
    );
    await modal.getByRole("button", { name: "Close", exact: true }).click();
    expect(
      await (await page.request.get("/api/transactions/export")).text(),
    ).not.toContain("Nile Paper");

    await page.getByRole("link", { name: "Bank formats", exact: true }).click();
    const row = page
      .locator(".format-list li")
      .filter({ hasText: "Payment slips" });
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Format name").fill("Delta receipts");
    await page.getByRole("button", { name: "Save format" }).click();
    await page
      .locator(".format-list li")
      .filter({ hasText: "Delta receipts" })
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await modal
      .getByRole("button", { name: "Remove format", exact: true })
      .click();
    await expect(modal).toHaveCount(0);
    expect((await phone.post(endpoint, { data })).status()).toBe(202);
    expect(
      (
        await phone.post(endpoint, {
          data: { ...data, text: sms.replace("84.20", "31.20") },
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await phone.post(endpoint, {
          data: { ...data, eventId: "delta-slip-2" },
        })
      ).status(),
    ).toBe(422);
    await page.getByRole("link", { name: "Back to Pending" }).click();
    await expect(page.locator(".bank-row")).toHaveCount(2);
    await page.locator(".bank-row").filter({ hasText: "DELTABANK" }).click();
    await modal.getByRole("button", { name: "Approve and record" }).click();
    await expect(modal).toHaveCount(0);
    expect((await phone.post(endpoint, { data })).status()).toBe(202);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.locator(".bank-row")).toHaveCount(1);
    expect(
      (await (await page.request.get("/api/transactions/export")).text()).match(
        /Nile Paper/g,
      ),
    ).toHaveLength(1);
  } finally {
    await phone.dispose();
  }
});

test.describe("Phase 1 upgrades", () => {
  test("dashboard supports editing recent entries, 1-tap commitment payment, days left, spent today, receipts, and pace status", async ({
    page,
    baseURL,
  }) => {
    const todayDmy = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Cairo",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date());

    await login(page, baseURL!, account(), "/commitments");
    await page
      .getByRole("button", { name: "Set up budget", exact: true })
      .click();
    let modal = page.getByRole("dialog");
    await modal.getByLabel("Income received").fill("3000");
    await modal.getByLabel("Monthly spending budget").fill("1500");
    await modal.getByRole("button", { name: "Save budget" }).click();
    await expect(modal).toHaveCount(0);

    await page.getByRole("button", { name: "Add a commitment" }).click();
    modal = page.getByRole("dialog");
    await modal.getByLabel("Name", { exact: true }).fill("Water bill");
    await modal.getByLabel("Payment amount").fill("200");
    await modal.getByRole("button", { name: "Save schedule" }).click();
    await expect(modal).toHaveCount(0);

    await page.goto("/add");
    await page.getByRole("button", { name: "Type", exact: true }).click();
    await page.getByLabel(/Amount/i).first().fill("50");
    await page.getByLabel(/Description/i).first().fill("Morning coffee");
    await page.getByLabel(/Category/i).first().selectOption("Food");
    await page.getByRole("button", { name: "Save expense", exact: true }).click();
    await expect(
      page.getByText("Saved to your ledger.", { exact: false }),
    ).toBeVisible();

    await page.goto("/pending");
    await page.getByRole("button", { name: "Paste bank SMS" }).click();
    modal = page.getByRole("dialog");
    await modal
      .getByLabel("Message text")
      .fill(`Your account was credited with EGP 250.00 from Bonus on ${todayDmy}.`);
    await modal.getByRole("button", { name: "Add to Pending" }).click();
    await modal.getByRole("button", { name: "Approve and record" }).click();
    await expect(modal).toHaveCount(0);

    await page.goto("/");
    await expect(page.locator(".days-pill")).toHaveText(/\d+ days? left/i);
    await expect(page.locator(".receipts-badge")).toContainText("250");
    await expect(page.locator(".balance-foot")).toContainText("Spent today");
    await expect(page.locator(".balance-foot")).toContainText("50");
    await expect(page.locator(".pace-status")).toHaveText(
      /Ahead of budget by|Behind pace by|Right on track/,
    );

    await page.getByRole("button", { name: "Edit Morning coffee" }).click();
    modal = page.getByRole("dialog");
    await modal.getByLabel(/Description/i).fill("Morning espresso");
    await modal.getByLabel(/^Amount\b/i).fill("75");
    await modal.getByRole("button", { name: "Save changes" }).click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByText("Morning espresso")).toBeVisible();
    await expect(page.locator(".balance-foot")).toContainText("75");

    const dueRow = page.locator(".due-row").filter({ hasText: "Water bill" });
    await expect(dueRow).toHaveCount(1);
    await dueRow.getByRole("button", { name: "Pay", exact: true }).click();
    modal = page.getByRole("dialog");
    await modal
      .getByRole("button", { name: "Confirm payment", exact: true })
      .click();
    await expect(modal).toHaveCount(0);
    await expect(
      page.getByText("No unpaid commitments for this period."),
    ).toBeVisible();
  });

  test("history supports live search, clear, sort, custom date filter, daily subtotals, and filtered CSV export", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/history");
    for (const item of [
      {
        date: "2026-11-10",
        amount: 100,
        description: "Alpha lunch",
        category: "Food",
      },
      {
        date: "2026-11-15",
        amount: 25,
        description: "Beta taxi",
        category: "Transportation",
      },
      {
        date: "2026-11-20",
        amount: 200,
        description: "Gamma snack",
        category: "Food",
      },
    ]) {
      const res = await page.request.post("/api/transactions", { data: item });
      expect(res.ok()).toBe(true);
    }

    await page.reload();
    await expect(page.getByText("Alpha lunch")).toBeVisible();
    await expect(page.locator(".day-subtotal")).toHaveCount(3);

    await page.locator("#ledger-search").fill("Beta");
    await expect(page.getByText("Beta taxi")).toBeVisible();
    await expect(page.getByText("Alpha lunch")).toHaveCount(0);

    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await expect(page.getByText("Alpha lunch")).toBeVisible();
    await expect(page.getByText("Gamma snack")).toBeVisible();

    await page.getByLabel("Sort by").selectOption("highest");
    await expect(page.locator(".entries .entry-row strong").first()).toHaveText(
      "Gamma snack",
    );
    await page.getByLabel("Sort by").selectOption("lowest");
    await expect(page.locator(".entries .entry-row strong").first()).toHaveText(
      "Beta taxi",
    );

    await page.getByLabel("From date").fill("2026-11-12");
    await expect(page).toHaveURL(/from=2026-11-12/);
    await page.getByLabel("To date").fill("2026-11-18");
    await expect(page).toHaveURL(/to=2026-11-18/);
    await expect(page).toHaveURL(/from=2026-11-12/);
    await expect(page.getByText("Beta taxi")).toBeVisible();
    await expect(page.getByText("Alpha lunch")).toHaveCount(0);
    await expect(page.getByText("Gamma snack")).toHaveCount(0);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const csvPath = await download.path();
    const csv = await readFile(csvPath!, "utf8");
    expect(csv).toContain("Signed Amount");
    expect(csv).toContain("Beta taxi");
    expect(csv).toContain("-25.00");
    expect(csv).not.toContain("Alpha lunch");
    expect(csv).not.toContain("Gamma snack");

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByText("Alpha lunch")).toBeVisible();
    await expect(page.getByText("Beta taxi")).toBeVisible();
    await expect(page.getByText("Gamma snack")).toBeVisible();
  });

  test("reports display avg monthly spend, MoM delta, SVG monthly bar chart, and year filter", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/master-sheet");
    for (const item of [
      {
        date: "2025-10-10",
        amount: 100,
        description: "Old bus",
        category: "Transportation",
      },
      {
        date: "2026-10-10",
        amount: 100,
        description: "Oct food",
        category: "Food",
      },
      {
        date: "2026-11-10",
        amount: 150,
        description: "Nov food",
        category: "Food",
      },
    ]) {
      const res = await page.request.post("/api/transactions", { data: item });
      expect(res.ok()).toBe(true);
    }

    await page.reload();
    await expect(page.getByText("Avg monthly spend")).toBeVisible();
    await expect(page.locator("svg.bar-chart-svg")).toBeVisible();

    const novRow = page
      .locator("table.period-table tbody tr")
      .filter({ hasText: "November 2026" });
    await expect(novRow).toContainText("+50%");

    await page.getByLabel("Filter by year").selectOption("2025");
    await expect(page.locator("table.period-table tbody tr")).toHaveCount(1);
    await expect(page.locator("table.period-table tbody tr")).toContainText(
      "October 2025",
    );

    await page.getByLabel("Filter by year").selectOption("");
    const tbody = page.locator("table.period-table tbody");
    await expect(tbody).toContainText("November 2026");
    await expect(tbody).toContainText("October 2026");
    await expect(tbody).toContainText("October 2025");
  });
});
