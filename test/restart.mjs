import { spawn } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { example } from "./fixtures.ts";

const resource = "/api/routes";
function launch(file) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/start.ts"], {
    env: {
      ...process.env,
      DB_PATH: file,
      PORT: "0",
      APP_ORIGIN: "",
      SHOW_SETUP_CODE: "0",
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.resume();
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Startup timed out")),
      25000,
    );
    child.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("Server stopped"));
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (address) {
        clearTimeout(timer);
        resolve(address);
      }
    });
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, "exit");
      child.kill();
      await done;
    }
  };
  return { ready, stop };
}

test(
  "a fresh browser can open the saved workspace after a full process restart",
  { timeout: 90000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "routes-persistence-"));
    const file = join(dir, "app.db");
    let server = launch(file),
      browser;
    const email = "roundtrip@example.test",
      password = randomBytes(24).toString("hex");
    try {
      const origin = await server.ready;
      browser = await chromium.launch(
        process.env.CHROME_CHANNEL
          ? { channel: process.env.CHROME_CHANNEL }
          : {},
      );
      const first = await browser.newContext({
        viewport: { width: 1360, height: 900 },
      });
      const page = await first.newPage();
      page.setDefaultTimeout(10000);
      const click = async (name) =>
        page.getByRole("button", { name, exact: true }).click();
      await page.goto(origin);
      await page.locator("[data-open]").first().click();
      await page.getByLabel("Email address", { exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      if (process.env.CAPTURE_LOGIN === "1")
        await page.screenshot({ path: "docs/login.png", fullPage: true });
      await click("Create account");
      await page.getByLabel("Email address", { exact: true }).fill(email);
      await page.getByLabel("New password", { exact: true }).fill(password);
      await page.getByLabel("Confirm password", { exact: true }).fill(password);
      await click("Create account");
      await page.getByText("Connected · SQLite · v0").waitFor();
      const auth = await (
        await first.request.get(origin + "/api/auth/session")
      ).json();
      assert.equal(auth.user.username, email);
      const saved = await first.request.post(origin + resource, {
        headers: {
          "x-workspace": "1",
          "x-csrf-token": auth.csrf,
          origin,
          "idempotency-key": randomBytes(16).toString("hex"),
        },
        data: { version: 0, action: example },
      });
      assert.equal(saved.status(), 200);
      const expected = await saved.json();
      assert.equal(expected.version, 1);
      await page.reload();
      await page.getByText("Connected · SQLite · v1").waitFor();
      await click("Sign out");
      await page.getByText("Signed out.").waitFor();
      assert.equal((await first.request.get(origin + resource)).status(), 401);
      await first.close();
      await server.stop();
      server = launch(file);
      const next = await server.ready;
      const second = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      const mobile = await second.newPage();
      mobile.setDefaultTimeout(10000);
      await mobile.goto(next);
      await mobile.locator("a.sign").click();
      await mobile.getByLabel("Email address", { exact: true }).fill(email);
      await mobile.getByLabel("Password", { exact: true }).fill(password);
      await mobile
        .getByRole("button", { name: "Sign in", exact: true })
        .click();
      await mobile.getByText("Connected · SQLite · v1").waitFor();
      const actual = await (await second.request.get(next + resource)).json();
      assert.deepEqual(actual, expected);
      await second.close();
    } finally {
      await browser?.close();
      await server.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
