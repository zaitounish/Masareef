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

test.describe("Phase 2 daily habit polish", () => {
  test("3-way kind toggle, calculator input, 1-tap category pill, and notes", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/add");
    await page.getByRole("button", { name: "Type", exact: true }).click();

    const kindGroup = page.getByRole("group", { name: "Entry type" });
    await kindGroup.getByRole("button", { name: "Refund", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Save refund", exact: true }),
    ).toBeVisible();

    await kindGroup.getByRole("button", { name: "Income", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Save income", exact: true }),
    ).toBeVisible();

    await kindGroup.getByRole("button", { name: "Expense", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Save expense", exact: true }),
    ).toBeVisible();

    const amountInput = page.getByLabel(/Amount/i).first();
    await amountInput.fill("50+25");
    await expect(page.locator(".math-preview")).toContainText("= 75 EGP");
    await amountInput.blur();
    await expect(amountInput).toHaveValue("75");

    await page
      .getByRole("group", { name: "Quick categories" })
      .getByRole("button", { name: "Transportation", exact: true })
      .click();
    await expect(page.getByLabel("Category", { exact: true })).toHaveValue(
      "Transportation",
    );

    await page.getByLabel("Description", { exact: true }).fill("Calc ride");
    await page.getByLabel(/Notes/i).fill("Morning surge");
    await page.getByRole("button", { name: "Save expense", exact: true }).click();
    await expect(
      page.getByText("Saved to your ledger.", { exact: false }),
    ).toBeVisible();

    await kindGroup.getByRole("button", { name: "Refund", exact: true }).click();
    await page.getByLabel(/Amount/i).first().fill("20");
    await page.getByLabel("Description", { exact: true }).fill("Ride refund");
    await page.getByLabel("Category", { exact: true }).selectOption("Food");
    await page.getByRole("button", { name: "Save refund", exact: true }).click();
    await expect(
      page.getByText("Saved to your ledger.", { exact: false }),
    ).toBeVisible();

    const csv = await (await page.request.get("/api/transactions/export")).text();
    expect(csv).toContain("Calc ride");
    expect(csv).toContain("-75.00");
    expect(csv).toContain("Ride refund");
    expect(csv).toContain("refund");
    expect(csv).toContain("+20.00");
  });

  test("edit modal delete triggers 5s Toast Undo restore", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/history");
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
    }).format(new Date());
    const res = await page.request.post("/api/transactions", {
      data: {
        date: today,
        amount: 40,
        description: "Toast undo snack",
        category: "Food",
      },
    });
    expect(res.ok()).toBe(true);

    await page.reload();
    await expect(page.getByText("Toast undo snack")).toBeVisible();
    await page.getByRole("button", { name: "Edit Toast undo snack" }).click();
    const modal = page.getByRole("dialog");
    await modal.getByRole("button", { name: "Delete", exact: true }).click();
    await modal
      .getByRole("button", { name: "Confirm delete", exact: true })
      .click();
    await expect(modal).toHaveCount(0);

    const toast = page.locator(".toast");
    await expect(toast).toBeVisible();
    await expect(page.getByText("Toast undo snack")).toHaveCount(0);

    await toast.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText("Toast undo snack")).toBeVisible();
    const csv = await (await page.request.get("/api/transactions/export")).text();
    expect(csv).toContain("Toast undo snack");
  });

  test("discreet mode eye toggle masks amounts with •••• and supports click-to-peek", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/history");
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
    }).format(new Date());
    const res = await page.request.post("/api/transactions", {
      data: {
        date: today,
        amount: 123.45,
        description: "Visible lunch",
        category: "Food",
      },
    });
    expect(res.ok()).toBe(true);

    await page.reload();
    await expect(page.getByText("Visible lunch")).toBeVisible();

    await page.getByRole("button", { name: "Hide amounts" }).click();
    const firstMasked = page.locator(".discreet-peek").first();
    await expect(firstMasked).toHaveText("••••");

    await firstMasked.click();
    await expect(firstMasked).not.toHaveText("••••");

    await page.getByRole("button", { name: "Show amounts" }).click();
    await expect(page.locator(".discreet-peek")).toHaveCount(0);
  });

  test("settings supports category rename, merge, and shows JSON backup and reset controls", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/settings");
    await expect(
      page.getByRole("button", { name: "JSON backup", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reset ledger", exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Add category", exact: true }).click();
    let modal = page.getByRole("dialog");
    await modal.getByLabel("Category name").fill("Snacks");
    await modal.getByRole("button", { name: "Add category" }).click();
    await expect(modal).toHaveCount(0);

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
    }).format(new Date());
    const res = await page.request.post("/api/transactions", {
      data: {
        date: today,
        amount: 30,
        description: "Trail mix",
        category: "Snacks",
      },
    });
    expect(res.ok()).toBe(true);

    await page.reload();
    const snacksRow = page
      .locator(".cat-manage-row")
      .filter({ hasText: "Snacks" });
    await expect(snacksRow).toHaveCount(1);
    await snacksRow.getByRole("button", { name: "Edit", exact: true }).click();
    modal = page.getByRole("dialog");
    await modal.getByLabel("Category name").fill("Treats");
    await modal.getByRole("button", { name: "Save category" }).click();
    await expect(modal).toHaveCount(0);

    const treatsRow = page
      .locator(".cat-manage-row")
      .filter({ hasText: "Treats" });
    await expect(treatsRow).toHaveCount(1);
    await treatsRow.getByRole("button", { name: "Edit", exact: true }).click();
    modal = page.getByRole("dialog");
    await modal.getByLabel("Merge into another category").selectOption("Food");
    await modal.getByRole("button", { name: "Merge category" }).click();
    await expect(modal).toHaveCount(0);
    await expect(treatsRow).toHaveCount(0);

    await page.goto("/history?category=Food");
    await expect(page.getByText("Trail mix")).toBeVisible();
  });

  test("pending supports Egyptian presets, batch paste, bulk approve, and Reviewed tab restore", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/pending/formats");
    await expect(
      page.getByRole("heading", { name: "Egyptian bank presets" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "CIB · Card purchase", exact: true })
      .click();
    await expect(page.getByLabel("Message template")).toHaveValue(
      /Your card ending \{ignore\}/,
    );
    await page.getByRole("button", { name: "Save format" }).click();
    await expect(
      page.locator(".format-list").getByText("CIB Card Purchase", { exact: true }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Back to Pending" }).click();
    await page.getByRole("button", { name: "Paste bank SMS" }).click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Batch mode (multiple messages)").check();
    await modal
      .getByLabel("Message text")
      .fill(
        "Card purchase of EGP 60.00 at Metro Market on 19 Nov 2026.\n---\nCard purchase of EGP 95.00 at TBS Bakery on 19 Nov 2026.",
      );
    await modal.getByRole("button", { name: "Add all to Pending" }).click();
    await expect(modal).toHaveCount(0);

    await expect(page.locator(".bank-row-wrap")).toHaveCount(2);
    await page
      .getByRole("button", { name: "Deny Metro Market", exact: true })
      .click();
    await expect(page.locator(".bank-row-wrap")).toHaveCount(1);

    await page.getByRole("tab", { name: "Reviewed", exact: true }).click();
    await expect(page.getByText("Metro Market")).toBeVisible();
    await expect(page.getByText("Denied", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByText("Message restored to Pending.")).toBeVisible();

    await page.getByRole("tab", { name: "Pending", exact: true }).click();
    await expect(page.locator(".bank-row-wrap")).toHaveCount(2);
    await page.getByLabel("Select all on page").check();
    await page.getByLabel("Category for bulk approve").selectOption("Food");
    await page.getByRole("button", { name: "Bulk approve", exact: true }).click();
    await expect(page.getByText("Approved 2 message(s).")).toBeVisible();

    const csv = await (await page.request.get("/api/transactions/export")).text();
    expect(csv).toContain("Metro Market");
    expect(csv).toContain("TBS Bakery");
  });

  test("commitments supports edit, pay off early, overdue banner, and dashboard repeat last month", async ({
    page,
    baseURL,
  }) => {
    await login(page, baseURL!, account(), "/commitments");

    // Create a prior month cycle (2026-11) so current month has no active cycle yet
    await page
      .getByRole("button", { name: "Set up budget", exact: true })
      .click();
    let modal = page.getByRole("dialog");
    await modal.getByLabel("Month", { exact: true }).fill("2026-11");
    await modal.getByLabel("Income received").fill("2000");
    await modal.getByLabel("Monthly spending budget").fill("1000");
    await modal.getByRole("button", { name: "Save budget" }).click();
    await expect(modal).toHaveCount(0);

    // On Today, repeat last month creates the current month's cycle
    await page.goto("/");
    await page
      .getByRole("button", { name: "Repeat last month", exact: true })
      .click();
    await expect(page.getByText("Available to spend")).toBeVisible();
    await expect(page.locator(".balance-figure")).toContainText("1,000");

    // Back to Commitments: create an overdue recurring bill & an installment to edit and pay off early
    await page.goto("/commitments");
    const pastDate = new Date(Date.now() - 35 * 86400 * 1000);
    const pastDay = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
    }).format(pastDate);

    await page.getByRole("button", { name: "Add a commitment" }).click();
    modal = page.getByRole("dialog");
    await modal.getByLabel("Name", { exact: true }).fill("Overdue water");
    await modal.getByLabel("First payment date").fill(pastDay);
    await modal.getByLabel("Payment amount").fill("120");
    await modal.getByRole("button", { name: "Save schedule" }).click();
    await expect(modal).toHaveCount(0);

    await expect(
      page.getByRole("region", { name: "Overdue commitments" }),
    ).toContainText("Overdue water");

    await page.getByRole("button", { name: "Add a commitment" }).click();
    modal = page.getByRole("dialog");
    await expect(modal).toBeVisible();
    await modal.getByLabel(/Type/i).first().selectOption("installment");
    await modal.getByLabel("Name", { exact: true }).fill("Phone plan");
    await modal.getByLabel("Total to repay").fill("600");
    await modal.getByLabel("Number of months").fill("3");
    await modal.getByLabel("Already paid months").fill("1");
    await modal.getByLabel("Provider (optional)").fill("ValU");
    await modal.getByRole("button", { name: "Save schedule" }).click();
    await expect(modal).toHaveCount(0);

    await page.getByText("Manage commitments").click();
    const phoneRow = page
      .locator(".plan-details li")
      .filter({ hasText: "Phone plan" });
    await expect(phoneRow).toContainText("ValU");
    await expect(phoneRow).toContainText("1 / 3 months");

    await phoneRow.getByRole("button", { name: "Edit", exact: true }).click();
    modal = page.getByRole("dialog");
    await modal.getByLabel("Name", { exact: true }).fill("Phone plan pro");
    await modal.getByRole("button", { name: "Save changes" }).click();
    await expect(modal).toHaveCount(0);

    const editedRow = page
      .locator(".plan-details li")
      .filter({ hasText: "Phone plan pro" });
    await editedRow
      .getByRole("button", { name: "Pay off early", exact: true })
      .click();
    modal = page.getByRole("dialog");
    await modal.getByRole("button", { name: "Confirm early payoff" }).click();
    await expect(modal).toHaveCount(0);
    await expect(editedRow).toContainText("Completed");
  });
});
