import { chromium } from "playwright-core";
import serve from "@fastify/static";
import { createApi } from "../src/server.ts";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const browser = await chromium.launch(
  process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {},
);
try {
  for (const width of [1360, 390]) {
    const app = createApi();
    await app.register(serve, { root: resolve("dist") });
    const local = await app.listen({ host: "127.0.0.1", port: 0 });
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      page.setDefaultTimeout(5500);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url() + " " + r.status());
      });
      await page.goto(process.env.DEMO_URL || local, { timeout: 30000 });
      await page.locator("h1").waitFor();
      await page.evaluate(() => document.fonts.ready);
      const layout = async () =>
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          "Horizontal overflow at " + width,
        );
      await layout();
      if (process.env.CAPTURE) {
        mkdirSync("docs", { recursive: true });
        await page.screenshot({
          path:
            width > 400
              ? "docs/preview.png"
              : "../" + process.env.CAPTURE + "-mobile.png",
          fullPage: true,
        });
      }
      const click = async (name) =>
        page.getByRole("button", { name, exact: true }).first().click();
      const see = async (text) =>
        page.getByText(text, { exact: false }).first().waitFor();
      await click("Optimize route");
      await see("km saved");
      await click("Save run");
      await see("Run #1");
      await click("Load run");
      await layout();
      assert.deepEqual(errors, []);
      console.log("Passed at " + width + "px");
    } finally {
      await page.close();
      await app.close();
    }
  }
} finally {
  await browser.close();
}
