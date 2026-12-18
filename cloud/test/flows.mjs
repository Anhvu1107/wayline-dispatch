export const flows = [
  async (page, click, see) => {
    await page.getByLabel("Departure time").fill("23:59");
    await see("(+1d)");
    await click("Optimize route");
    await see("km saved");
    await click("Save run");
    await see("Run #1");
    await click("Load run");
  },
];
