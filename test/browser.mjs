import { randomBytes } from "node:crypto";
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
    await app.register(serve, {
      root: resolve(process.env.TEST_DEMO ? "demo-dist" : "dist"),
    });
    const local = await app.listen({ host: "127.0.0.1", port: 0 });
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      page.setDefaultTimeout(5500);
      const errors = [];
      const demo = Boolean(process.env.TEST_DEMO);
      const storageKey = "wayline-dispatch:v1";
      let dropped = false;
      let repeats = 0;
      if (!demo) {
        // Discard the first success after the server has committed. Require a safe replay.
        await page.route("**/api/routes", async (route) => {
          if (route.request().method() !== "POST" || dropped)
            return route.continue();
          const res = await route.fetch();
          assert.equal(res.status(), 200);
          dropped = true;
          return route.abort("failed");
        });
        page.on("response", (r) => {
          if (r.headers()["idempotency-replayed"] === "true") repeats++;
        });
      }
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url() + " " + r.status());
      });
      await page.goto(process.env.DEMO_URL || local + "/app.html", {
        timeout: 30000,
      });
      const button = (name) => page.getByRole("button", { name, exact: true });
      const label = (name) => page.getByLabel(name, { exact: true });
      const noOverflow = async () =>
        assert.ok(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth + 1 &&
              Array.from(document.querySelectorAll("dialog[open]")).every(
                (d) => d.scrollWidth <= d.clientWidth + 1,
              ),
          ),
          "Account layout overflow",
        );
      if (demo) {
        await label("Preview role").selectOption("viewer");
        await page.getByText(/Read only ·/).waitFor();
        await page.locator("h1").waitFor();
        assert.ok(await button("Reset demo").isDisabled());
        assert.equal(await page.locator("input[type=password]").count(), 0);
        await noOverflow();
        await label("Preview role").selectOption("editor");
      } else {
        const password = randomBytes(18).toString("hex");
        const setPassword = async (value) => {
          await label("New password").fill(value);
          await label("Confirm password").fill(value);
        };
        const activate = async (code) => {
          await label("Activation code").fill(code);
          await setPassword(password);
          await noOverflow();
          await button("Activate account").click();
          await page.locator("h1").waitFor();
        };
        // Only use credentials on the ephemeral server controlled by this test.
        assert.equal(new URL(page.url()).origin, local);
        await button("Create account").click();
        await label("Email address").fill("owner@example.test");
        await setPassword(password);
        await noOverflow();
        await button("Create account").click();
        await page.locator("h1").waitFor();
        await button("Team").click();
        await label("New username").fill("reader");
        await button("Invite").click();
        const invitation = await page.locator(".ac-code code").innerText();
        await label("Role for reader").waitFor();
        await noOverflow();
        await button("Activity").click();
        await page.getByText(/invited viewer/).waitFor();
        await button("Close panel").click();
        await button("Sign out").click();
        await button("I have an invitation").click();
        await label("Username").fill("reader");
        await activate(invitation);
        await page.getByText(/Read only ·/).waitFor();
        assert.equal(await button("Team").count(), 0);
        await noOverflow();
        await button("Password").click();
        await label("Current password").fill(password);
        await setPassword(password + "2");
        await button("Save and sign out").click();
        await page.getByText(/Password changed/).waitFor();
        await label("Email address").fill("owner@example.test");
        await label("Password").fill(password);
        await button("Sign in").click();
        await button("Team").click();
        page.once("dialog", (dialog) => dialog.accept());
        await label("Role for reader").selectOption("editor");
        await page.waitForFunction(
          () =>
            document.querySelector('[aria-label="Role for reader"]')?.value ===
              "editor" &&
            !document.querySelector('[aria-label="Role for reader"]').disabled,
        );
        await button("Close panel").click();
      }

      await page.locator("h1").waitFor();
      await page
        .getByText(demo ? "Local demo" : "Connected · SQLite", { exact: false })
        .waitFor();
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
      await click("Move Pine Market down");
      await page.getByLabel("Departure time").fill("23:59");
      await see("(+1d)");
      await click("Optimize route");
      await see("km saved");
      await click("Save run");
      await see("Run #1");
      await click("Load sample");
      await click("Load run");
      assert.equal(
        await page.getByLabel("Departure time").inputValue(),
        "23:59",
      );
      assert.ok(
        (await page.getByText("Export CSV").getAttribute("href")).includes(
          "North%20terminal",
        ),
      );
      await layout();
      await page.locator("[aria-busy=false]").waitFor();
      if (!demo) {
        assert.equal(dropped, true);
        assert.equal(repeats, 1);
      }
      const revision = await page.locator("footer span").innerText();
      assert.match(revision, /v[1-9]/);
      await page.reload();
      await page.getByText(revision, { exact: true }).waitFor();
      if (demo) {
        await page.evaluate((key) => {
          localStorage.setItem("other-sample", "kept");
          localStorage.setItem(key, JSON.stringify({ version: 1, state: {} }));
        }, storageKey);
        await page.reload();
        await see("Cannot read saved data");
        page.once("dialog", (d) => d.accept());
        await click("Reset demo");
        await page.locator("h1").waitFor();
        assert.equal(
          await page.evaluate(() => localStorage.getItem("other-sample")),
          "kept",
        );
        assert.equal(
          await page.evaluate((key) => localStorage.getItem(key), storageKey),
          null,
        );
      }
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
