// Resets Prism's browser database to the three bundled samples.
// Usage: start the app first (npm run start), then run: npm run reset:samples
// Optional: PRISM_URL=http://127.0.0.1:5201 npm run reset:samples
import { chromium } from '@playwright/test';

const url = process.env.PRISM_URL ?? 'http://127.0.0.1:5201';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(url);
  // Deleting the database closes open connections (the app's own connection is closed by the page reload).
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase('prism');
        req.onsuccess = () => resolve(undefined);
        req.onerror = () => reject(req.error);
        req.onblocked = () => resolve(undefined);
      }),
  );
  await page.reload();
  await page.getByTestId('project-item').first().waitFor();
  const count = await page.getByTestId('project-item').count();
  console.log(`Reset complete: ${count} sample projects restored at ${url}`);
} finally {
  await browser.close();
}
