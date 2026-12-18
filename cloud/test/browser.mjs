import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { flows } from "./flows.mjs";
import { preview, visitor } from "./preview.mjs";
const projects = JSON.parse(readFileSync("projects.json", "utf8"));
const { origin, mf } = await preview();
let browser;
try {
  browser = await chromium.launch(
    process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {},
  );
  for (const width of [1360, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 920 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("401"))
        errors.push(m.text().slice(0, 160));
    });
    page.setDefaultTimeout(6000);
    const click = async (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    const see = async (title) =>
      page.getByText(title, { exact: false }).first().waitFor();
    const layout = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        page.url(),
      );
    await page.goto(origin + "/");
    await page.getByRole("link", { name: "Sign in with ChatGPT" }).waitFor();
    await see("Sign in to Wayline");
    await layout();
    // Only the local Miniflare instance receives these synthetic identities.
    await page.route(origin + "/**", (route) =>
      route.continue({
        headers: { ...route.request().headers(), ...visitor("qa" + width) },
      }),
    );
    for (const [i, { slug }] of projects.entries()) {
      const path = origin + "/";
      await page.goto(path);
      await see("Connected · D1");
      await layout();
      await flows[i](page, click, see);
      await page
        .locator("footer span")
        .filter({ hasText: /v[1-9]/ })
        .waitFor();
      await page.reload();
      await page
        .locator("footer span")
        .filter({ hasText: /v[1-9]/ })
        .waitFor();
      await click("Team");
      await click("Activity");
      await page.locator(".ac-event").first().waitFor();
      await click("Close panel");
      page.once("dialog", (d) => d.accept());
      const done = page.waitForResponse((r) => r.url().endsWith("/reset"));
      await click("Reset sample");
      assert.equal((await done).status(), 200);
      await layout();
      assert.deepEqual(errors, []);
      console.log(width, slug, "ok");
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await mf.dispose();
}
