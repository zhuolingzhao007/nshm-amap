import { expect, open, test } from "nsh/test";

// Copied into example/ by scripts/test-web.sh; the placeholder key must fail visibly.
test("surfaces map loading and configuration errors on web", async () => {
  const app = await open("./App.tsx");
  await app.press("同意并显示地图");
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("ERR_")),
    { timeout: 15_000 },
  );
  expect(app.texts().some((text) => text.includes("ERR_"))).toBe(true);
}, 20_000);
