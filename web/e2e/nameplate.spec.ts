import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("opens Pedro Kantor's nameplate from a link", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");

  await expect(page.getByLabel("Name")).toHaveValue("Pedro Kantor");
  await expect(page.getByLabel("Base", { exact: true })).toHaveValue("32");
  // The CLI reports 26.7 mm and 100.4° for the same plate.
  await expect(page.getByRole("status")).toContainText("100.4°");
  await expect(page.getByRole("status")).toContainText("26.7 mm");
});

test("opens the 75 × 42 mm oval base from a link, measured along its axes", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=75x42");

  await expect(page.getByLabel("Base", { exact: true })).toHaveValue("75x42");
  // The CLI reports 26.7 mm for the same plate, which is 52.6° of the oval's centreline.
  await expect(page.getByRole("status")).toContainText("52.6°");
  await expect(page.getByRole("status")).toContainText("26.7 mm");
  // Measurements are only offered for a custom base.
  await expect(page.getByRole("group", { name: "Measured base" })).toBeHidden();
  await page.getByLabel("Base", { exact: true }).selectOption("custom-oval");
  // An oval is measured by length and width, not by diameter.
  await expect(page.getByLabel("Bottom length (mm)")).toHaveAttribute("placeholder", "75");
  await expect(page.getByLabel("Bottom width (mm)")).toHaveAttribute("placeholder", "42");

  await page.getByLabel("Bottom width (mm)").fill("41.6");
  await expect(page).toHaveURL(/base=75x42.*bottom-width=41\.6/);
  await expect(page.getByRole("button", { name: "Download STL" })).toBeEnabled();
});

test("centres the plate on either axis of an oval base, and keeps the choice in the link", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");
  // A round base has no axes to choose between.
  await expect(page.getByLabel("Centre the plate on")).toBeHidden();

  await page.getByLabel("Base", { exact: true }).selectOption("75x42");
  const axis = page.getByLabel("Centre the plate on");
  await expect(axis).toHaveValue("short-axis");
  await expect(page).not.toHaveURL(/centre-on/);

  await axis.selectOption("long-axis");
  await expect(page).toHaveURL(/centre-on=long-axis/);
  // The plate is as long on an end as on a long side, and takes the same share of the centreline.
  await expect(page.getByRole("status")).toContainText("52.6°");
  await expect(page.getByRole("button", { name: "Download STL" })).toBeEnabled();

  await page.reload();
  await expect(page.getByLabel("Centre the plate on")).toHaveValue("long-axis");
});

test("keeps the link in step with the settings", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");
  await expect(page.getByRole("status")).toContainText("100.4°");

  await page.getByLabel("Cap height").fill("1.6");

  await expect(page).toHaveURL(/cap-height=1\.6/);
  // Smaller capitals make a shorter plate.
  await expect(page.getByRole("status")).not.toContainText("100.4°");
  const arc = Number((await page.getByRole("status").textContent())?.match(/([\d.]+)°/)?.[1]);
  expect(arc).toBeLessThan(100.4);
});

test("downloads the plate as a printable STL", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");
  await expect(page.getByRole("status")).toContainText("100.4°");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download STL" }).click(),
  ]);

  expect(download.suggestedFilename()).toBe("pedro-kantor.stl");
  const stl = readFileSync(await download.path());
  const triangles = stl.readUInt32LE(80);
  expect(triangles).toBeGreaterThan(100);
  expect(stl.length).toBe(84 + 50 * triangles);
  let maxRadius = 0, minZ = Infinity, maxZ = -Infinity;
  for (let t = 0; t < triangles; t++) {
    for (let v = 0; v < 3; v++) {
      const at = 84 + t * 50 + 12 + v * 12;
      const [x, y, z] = [stl.readFloatLE(at), stl.readFloatLE(at + 4), stl.readFloatLE(at + 8)];
      maxRadius = Math.max(maxRadius, Math.hypot(x, y));
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  // Same bounds as the CLI smoke test: 32 mm preset, plate at most 1.2 mm proud of the rim.
  expect(maxRadius).toBeGreaterThan(15);
  expect(maxRadius).toBeLessThan(17.2);
  expect(minZ).toBeGreaterThanOrEqual(0);
  expect(maxZ).toBeLessThanOrEqual(4.5);
});

test("explains why a name is refused and blocks the download", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");
  await expect(page.getByRole("status")).toContainText("100.4°");

  await page.getByLabel("Name").fill("Pedro Kantor, Chapter Master of the Crimson Fists");

  await expect(page.getByRole("alert")).toContainText("180°");
  await expect(page.getByRole("alert")).toContainText(/cap height of [\d.]+ mm/);
  await expect(page.getByRole("button", { name: "Download STL" })).toBeDisabled();
});

test("only downloads a plate built from the current settings", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");
  await expect(page.getByRole("status")).toContainText("100.4°");
  const downloadButton = page.getByRole("button", { name: "Download STL" });

  await page.getByLabel("Name").fill("Kantor");

  // Until the new plate is built, the shown plate is still Pedro Kantor's.
  await expect(downloadButton).toBeDisabled();
  await expect(page.getByRole("status")).not.toContainText("100.4°");
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
  expect(download.suggestedFilename()).toBe("kantor.stl");
});

test("only keeps font=custom in the link while an uploaded font is in use", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32&font=custom");

  // The opened link was made with a custom font, but the plate shown is in Cinzel.
  await expect(page.getByRole("note")).toContainText("custom font");
  await expect(page).not.toHaveURL(/font=custom/);

  await page.getByLabel("Your own font (TTF/OTF)").setInputFiles("fonts/cinzel/Cinzel.ttf");
  await expect(page).toHaveURL(/font=custom/);
  await expect(page.getByRole("note")).toBeHidden();

  await page.getByRole("button", { name: "Use Cinzel" }).click();
  await expect(page).not.toHaveURL(/font=custom/);
  await expect(page.getByRole("note")).toBeHidden();
});

test("says so when the geometry engine fails to load", async ({ page }) => {
  await page.route("**/*.wasm", (route) => route.abort());
  await page.goto("?name=Pedro+Kantor&base=32");

  await expect(page.getByRole("alert")).toContainText("Couldn't build the nameplate");
  await expect(page.getByRole("button", { name: "Download STL" })).toBeDisabled();
});

test("says so when the worker fails to start", async ({ page }) => {
  await page.route("**/nameplate.worker-*.js", (route) => route.abort());
  await page.goto("?name=Pedro+Kantor&base=32");

  await expect(page.getByRole("alert")).toContainText("Couldn't build the nameplate");
  await expect(page.getByRole("button", { name: "Download STL" })).toBeDisabled();
});

test("drops nonsensical numbers from a link in favour of their defaults", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32&strip-height=-1");

  await expect(page.getByRole("status")).toContainText("100.4°");
  await expect(page.getByLabel("Strip height (mm)")).toHaveValue("");
  await expect(page).not.toHaveURL(/strip-height/);
});

test("drops a measurement that doesn't fit the preset but keeps the rest of the link", async ({ page }) => {
  // A 40 mm long axis is fine on its own, but not under the 75 × 42 mm preset's 42 mm short axis.
  await page.goto("?name=Pedro+Kantor&base=75x42&bottom-diameter=40&cap-height=2");

  await expect(page.getByRole("status")).toContainText("52.6°");
  await expect(page.getByLabel("Base", { exact: true })).toHaveValue("75x42");
  await expect(page.getByRole("group", { name: "Measured base" })).toBeHidden();
  await expect(page.getByLabel("Cap height (mm)")).toHaveValue("2");
});

test("shows a field's default while it has a value, and gets back to it", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");
  await expect(page.getByRole("status")).toContainText("100.4°");
  const reset = page.getByRole("button", { name: "use default 2" });
  await expect(reset).toBeHidden();

  await page.getByLabel("Cap height").fill("1.6");
  await expect(page.getByRole("status")).not.toContainText("100.4°");
  await expect(reset).toHaveAccessibleDescription("Cap height (mm)");
  await reset.click();

  await expect(page.getByLabel("Cap height")).toHaveValue("");
  await expect(page).not.toHaveURL(/cap-height/);
  await expect(page.getByRole("status")).toContainText("100.4°");
  await expect(reset).toBeHidden();
});

test("shows the measured base only for a custom base, and drops its measurements with it", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32");
  const base = page.getByLabel("Base", { exact: true });
  const measured = page.getByRole("group", { name: "Measured base" });
  await expect(measured).toBeHidden();

  await base.selectOption("custom-round");
  await expect(measured).toBeVisible();
  await page.reload();
  await expect(base).toHaveValue("custom-round");

  await page.getByLabel("Bottom diameter (mm)").fill("32.4");
  await page.reload();
  await expect(base).toHaveValue("custom-round");
  await expect(page.getByLabel("Bottom diameter (mm)")).toHaveValue("32.4");

  // Changing shape starts afresh, from a size of that shape.
  await base.selectOption("custom-oval");
  await expect(page.getByLabel("Bottom length (mm)")).toHaveValue("");
  await expect(page.getByLabel("Bottom length (mm)")).toHaveAttribute("placeholder", "75");
  await expect(page.getByLabel("Bottom width (mm)")).toHaveAttribute("placeholder", "42");
  await expect(page).not.toHaveURL(/bottom-diameter/);
  await base.selectOption("custom-round");
  await expect(page.getByLabel("Bottom diameter (mm)")).toHaveValue("");

  await base.selectOption("40");
  await expect(measured).toBeHidden();
  await expect(page).not.toHaveURL(/bottom-diameter|custom/);
});

test("clears the fields when a link's custom oval is switched to custom round", async ({ page }) => {
  // Only a link can give a round preset a width, so switching shape keeps the same preset.
  await page.goto("?name=Pedro+Kantor&base=32&bottom-diameter=31&bottom-width=20");
  await page.getByLabel("Base", { exact: true }).selectOption("custom-round");

  await expect(page.getByLabel("Bottom diameter (mm)")).toHaveValue("");
  await expect(page).not.toHaveURL(/bottom-/);
});

test("refuses a custom base larger than 200 mm", async ({ page }) => {
  await page.goto("?name=Pedro+Kantor&base=32&custom=1");

  await page.getByLabel("Bottom diameter (mm)").fill("250");

  await expect(page.getByRole("alert")).toContainText("doesn't make sense");
  await expect(page.getByRole("button", { name: "Download STL" })).toBeDisabled();
});
