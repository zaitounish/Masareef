import { randomUUID } from "node:crypto";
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

test.describe("Phase 3 wallets, debts, category caps, reminders, and offline queue", () => {
  test("Settings: wallets CRUD, category monthlyLimit, and Reminders card hides Web Push when VAPID unset", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/settings");

    // Reminders card: controls present, Web Push hidden when VAPID env vars are unset
    const reminders = page.locator("#reminders");
    await expect(reminders).toBeVisible();
    await expect(reminders.getByText("In-app reminders")).toBeVisible();
    await expect(reminders.getByText("Daily budget alerts")).toBeVisible();
    await expect(reminders.getByText("Email digest")).toBeVisible();
    const reminderSwitches = reminders.getByRole("switch");
    await expect(reminderSwitches).toHaveCount(3);
    await expect(reminderSwitches.nth(0)).toHaveAttribute("aria-checked", "true");
    await expect(reminderSwitches.nth(1)).toHaveAttribute("aria-checked", "true");
    await expect(reminderSwitches.nth(2)).toHaveAttribute("aria-checked", "false");
    await expect(reminders.getByLabel("Remind before due date")).toBeVisible();
    await expect(reminders.getByText(/Web Push notifications/i)).toHaveCount(0);

    // Toggle Email digest
    await reminderSwitches.nth(2).click();
    await expect(reminderSwitches.nth(2)).toHaveAttribute("aria-checked", "true");

    // Wallets CRUD
    const walletsSection = page.locator("#wallets");
    await walletsSection.getByRole("button", { name: "Add wallet" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("Wallet name").fill("Pocket Cash");
    await dialog.getByLabel("Type").selectOption("cash");
    await dialog.getByLabel("Current balance").fill("1000");
    await dialog.getByLabel("Use as default wallet").check();
    await dialog.locator('button[type="submit"]').click();
    await expect(walletsSection.getByText("Pocket Cash")).toBeVisible();

    await walletsSection.getByRole("button", { name: "Add wallet" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Wallet name").fill("Temp Wallet");
    await dialog.getByLabel("Type").selectOption("instapay");
    await dialog.getByLabel("Current balance").fill("250");
    await dialog.locator('button[type="submit"]').click();
    await expect(walletsSection.getByText("Temp Wallet")).toBeVisible();

    // Edit Temp Wallet
    const tempRow = walletsSection.locator("li", { hasText: "Temp Wallet" });
    await tempRow.getByRole("button", { name: "Edit" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Wallet name").fill("Temp Edited");
    await dialog.locator('button[type="submit"]').click();
    await expect(walletsSection.getByText("Temp Edited")).toBeVisible();

    // Delete / archive Temp Edited
    const editedRow = walletsSection.locator("li", { hasText: "Temp Edited" });
    const rowRemoveBtn = editedRow.getByRole("button", { name: /Archive|Delete|Remove/i });
    await expect(rowRemoveBtn).toBeVisible({ timeout: 5000 });
    await rowRemoveBtn.first().click();
    await expect(walletsSection.getByText("Temp Edited")).toHaveCount(0);

    // Category monthlyLimit on Food
    const categoriesSection = page.locator("section", {
      has: page.getByRole("heading", { name: "Categories" }),
    });
    const foodRow = categoriesSection.locator("li", { hasText: "Food" }).first();
    await foodRow.getByRole("button", { name: "Edit" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Monthly spending cap (optional)").fill("500");
    await dialog.locator('button[type="submit"]').click();
    await expect(foodRow).toContainText(/Cap:/);
    await expect(foodRow).toContainText("500");
  });

  test("Plan: wallet transfer excluded from Today cashOut, and debts create + settle with linked transaction", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/settings");

    // Set up active cycle via API or /commitments, and 2 wallets in Settings
    const walletsSection = page.locator("#wallets");
    await walletsSection.getByRole("button", { name: "Add wallet" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("Wallet name").fill("CIB Bank");
    await dialog.getByLabel("Type").selectOption("bank");
    await dialog.getByLabel("Current balance").fill("4000");
    await dialog.locator('button[type="submit"]').click();
    await expect(walletsSection.getByText("CIB Bank")).toBeVisible();

    await walletsSection.getByRole("button", { name: "Add wallet" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Wallet name").fill("Cash Drawer");
    await dialog.getByLabel("Type").selectOption("cash");
    await dialog.getByLabel("Current balance").fill("500");
    await dialog.locator('button[type="submit"]').click();
    await expect(walletsSection.getByText("Cash Drawer")).toBeVisible();

    // Go to Plan (/commitments)
    await page.goto("/commitments");
    await page.getByRole("button", { name: "Set up budget" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel(/Income/i).fill("10000");
    await dialog.getByLabel(/Spending budget/i).fill("5000");
    await dialog.getByRole("button", { name: /Save/i }).click();

    // Transfer 1200 from CIB Bank -> Cash Drawer
    const planWallets = page.locator("#wallets");
    await planWallets.getByRole("button", { name: "Transfer between wallets" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("From wallet").selectOption({ label: "CIB Bank" });
    await dialog.getByLabel("To wallet").selectOption({ label: "Cash Drawer" });
    await dialog.getByLabel("Transfer amount").fill("1200");
    await dialog.getByRole("button", { name: "Record transfer" }).click();

    await expect(planWallets.locator("article", { hasText: "CIB Bank" })).toContainText("2,800");
    await expect(planWallets.locator("article", { hasText: "Cash Drawer" })).toContainText("1,700");

    // Debts: create lent debt & settle partially with linked transaction into Cash Drawer
    const debtsSection = page.locator("#debts");
    await debtsSection.getByRole("button", { name: "Add debt" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Person name").fill("Omar");
    await dialog.getByLabel("Direction").selectOption("lent");
    await dialog.getByLabel("Amount", { exact: true }).fill("600");
    await dialog.getByRole("button", { name: "Save debt" }).click();
    await expect(debtsSection.getByText("Omar")).toBeVisible();

    const omarCard = debtsSection.locator("article", { hasText: "Omar" });
    await omarCard.getByRole("button", { name: "Settle" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Settlement amount").fill("250");
    await dialog.getByLabel("Record this settlement in the ledger").check();
    await dialog.getByLabel("Entry type").selectOption("receipt");
    await dialog.getByLabel("Wallet (optional)").selectOption({ label: "Cash Drawer" });
    await dialog.getByRole("button", { name: "Confirm settlement" }).click();

    await expect(omarCard).toContainText("250");
    await expect(omarCard).toContainText("350");
    await expect(planWallets.locator("article", { hasText: "Cash Drawer" })).toContainText("1,950");

    // Today Spent must remain 0 EGP (wallet_transfer & debt receipt excluded from Spent)
    await page.goto("/");
    const spentStat = page.locator(".stats div", { hasText: "Spent" });
    await expect(spentStat).toContainText("0");
  });

  test("Today: category cap 80%/100%+ badges, in-app reminder notice, and offline snapshot banner", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/settings");

    // Set Food monthlyLimit to 500
    const categoriesSection = page.locator("section", {
      has: page.getByRole("heading", { name: "Categories" }),
    });
    const foodRow = categoriesSection.locator("li", { hasText: "Food" }).first();
    await foodRow.getByRole("button", { name: "Edit" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("Monthly spending cap (optional)").fill("500");
    await dialog.locator('button[type="submit"]').click();
    await expect(foodRow).toContainText("500");

    // Create active cycle
    await page.goto("/commitments");
    await page.getByRole("button", { name: "Set up budget" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel(/Income/i).fill("8000");
    await dialog.getByLabel(/Spending budget/i).fill("4000");
    await dialog.getByRole("button", { name: /Save/i }).click();
    await expect(page.locator(".statement-lines")).toBeVisible();

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
    }).format(new Date());

    // 425 / 500 = 85% warning
    const res1 = await page.request.post("/api/transactions", {
      data: {
        date: today,
        amount: 425,
        description: "Weekly groceries",
        category: "Food",
        kind: "expense",
      },
    });
    expect(res1.ok()).toBe(true);

    await page.goto("/");
    await expect(page.locator(".badge.cap-warn")).toContainText("85% of cap");
    await expect(page.getByRole("status").filter({ hasText: "Reminders" })).toContainText(
      /category budget.*80%\+/i,
    );

    // Trigger offline snapshot fallback on Today while snapshot is cached in IndexedDB
    const abortActions = (route: import("@playwright/test").Route) => {
      if (route.request().headers()["next-action"]) {
        return route.abort();
      }
      return route.continue();
    };
    await page.route("**/*", abortActions);
    await page.reload();
    await expect(page.locator(".offline-banner")).toContainText(
      "Offline mode — showing your last saved snapshot.",
    );
    await page.unroute("**/*", abortActions);

    // +125 -> 550 / 500 = 110% over cap
    const res2 = await page.request.post("/api/transactions", {
      data: {
        date: today,
        amount: 125,
        description: "Extra snack",
        category: "Food",
        kind: "expense",
      },
    });
    expect(res2.ok()).toBe(true);

    await page.reload();
    await expect(page.locator(".badge.cap-over")).toContainText("Over cap (110%)");
  });

  test("Add offline queue + reconnect auto-sync", async ({ page, baseURL }) => {
    await login(page, baseURL!, account(), "/add");
    await page.getByRole("button", { name: "Type", exact: true }).click();
    await expect(page.getByLabel("Category", { exact: true })).toBeVisible();

    // Go offline on /add
    await page.context().setOffline(true);
    await expect(page.getByRole("button", { name: "Queue offline" })).toBeVisible();

    await page.getByLabel(/Amount/i).first().fill("95");
    await page.getByLabel("Description", { exact: true }).fill("Offline Metro");
    await page.getByLabel("Category", { exact: true }).selectOption("Transportation");
    await page.getByRole("button", { name: "Queue offline" }).click();

    await expect(
      page.getByRole("status").filter({ hasText: /Queued offline on this device/i }),
    ).toBeVisible();

    // Reconnect and verify auto-sync pushes entry to the ledger
    const syncResponse = page.waitForResponse(
      (res) => res.request().method() === "POST" && Boolean(res.request().headers()["next-action"]) && res.status() === 200,
      { timeout: 15000 },
    );
    await page.context().setOffline(false);
    await syncResponse;

    await expect(async () => {
      await page.goto("/history");
      await expect(page.getByText("Offline Metro")).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 15000 });
  });
});
