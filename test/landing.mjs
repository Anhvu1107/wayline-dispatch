import { chromium } from "playwright-core";
import { createApi } from "../src/server.ts";
import { resolve } from "node:path";
import serve from "@fastify/static";
import assert from "node:assert/strict";
const browser = await chromium.launch(
  process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {},
);
try {
  for (const folder of ["dist", "site-dist"]) {
    const app = createApi();
    await app.register(serve, { root: resolve(folder) });
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(7500);
      const errors = [],
        calls = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (r.url().includes("/api/")) calls.push(r.url());
      });
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.status() + " " + r.url());
      });
      for (const [width, lang] of [
        [1360, "en"],
        [390, "vi"],
        [320, "en"],
        [768, "vi"],
      ]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(origin + "/?lang=" + lang);
        await page.getByRole("heading", { level: 1 }).waitFor();
        await page.evaluate(() => document.fonts.ready);
        const checkLayout = async () =>
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
            folder + " " + width + " overflow",
          );
        await checkLayout();
        assert.equal(await page.locator("html").getAttribute("lang"), lang);
        assert.equal(await page.locator("input[type=password]").count(), 0);
        assert.ok(await page.locator("#features").isVisible());
        const preview = page.locator("[data-result]").first();
        const before = await preview.textContent();
        await page.locator("[data-try]").first().click();
        assert.notEqual(
          await preview.textContent(),
          before,
          "sample did not change",
        );
        await checkLayout();
        assert.deepEqual(calls, []);
        assert.deepEqual(errors, []);
        const dest = await page
          .locator("[data-open]")
          .first()
          .getAttribute("href");
        if (folder === "dist") assert.equal(dest, "./app.html");
        else {
          assert.equal(
            dest,
            "https://github.com/Anhvu1107/wayline-dispatch#run-locally",
          );
          assert.equal(
            await page.locator(".sign").getAttribute("href"),
            "https://github.com/Anhvu1107/wayline-dispatch",
          );
          assert.equal(await page.locator("a[href*='app.html']").count(), 0);
        }
        if (
          process.env.CAPTURE_LANDING === "1" &&
          width === 1360 &&
          folder === "dist"
        ) {
          await page.reload();
          await page.locator("h1").waitFor();
          await page.evaluate(async () => {
            await document.fonts.ready;
            window.scrollTo({ top: 0, behavior: "instant" });
          });
          await page.screenshot({ path: "docs/landing.png", fullPage: true });
        }
      }
      await page.locator(".lang").click();
      await page.locator('html[lang="en"]').waitFor();
      await page.locator('nav a[href="#features"]').click();
      await page.waitForURL(/#features$/);
      if (folder === "dist") {
        await page.locator("[data-open]").first().click();
        await page.getByLabel("Email address", { exact: true }).waitFor();
        await page.locator(".ac-home").click();
        await page.locator("h1").waitFor();
        assert.equal(await page.locator("input[type=password]").count(), 0);
      }
      await page.close();
      console.log(folder, "public overview and navigation OK");
    } finally {
      await app.close();
    }
  }
} finally {
  await browser.close();
}
