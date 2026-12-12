import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { expect, test, type Locator, type Page } from '@playwright/test';

const SCREENSHOTS = join(process.cwd(), 'docs', 'screenshots');

const nodeNamed = (page: Page, title: string) =>
  page.locator('[data-testid=node]').filter({ has: page.locator('.node-title', { hasText: title }) });

async function connect(from: Locator, to: Locator) {
  const out = from.locator('[data-testid=output-port]');
  const inp = to.locator('[data-testid=input-port]').first();
  await out.dragTo(inp);
}

async function newProject(page: Page) {
  await page.getByTestId('new-project').click();
  await expect(page.getByTestId('project-name')).toHaveValue('Untitled 1');
  await expect(page.locator('[data-testid=node]')).toHaveCount(2);
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await expect(page.getByTestId('node').first()).toBeVisible();
});

test('runs with no network: every request stays on the local origin', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (req) => requests.push(req.url()));
  await page.reload();
  await expect(page.getByTestId('node').first()).toBeVisible();
  const noiseBefore = await page.locator('[data-kind=noise]').count();
  await page.getByTestId('add-noise').click();
  await expect(page.locator('[data-kind=noise]')).toHaveCount(noiseBefore + 1);
  const external = requests.filter((u) => !u.startsWith('http://127.0.0.1:5201') && !u.startsWith('data:') && !u.startsWith('blob:'));
  expect(external).toEqual([]);
});

test('starts with the three original samples and a live preview', async ({ page }) => {
  await expect(page.getByTestId('project-item')).toHaveCount(3);
  await expect(page.getByTestId('project-item').filter({ hasText: 'Sunset Poster' })).toBeVisible();
  await expect(page.getByTestId('node')).toHaveCount(5);
  await expect(page.getByTestId('preview').locator('canvas')).toBeVisible();
  await expect(page.getByTestId('preview').locator('.preview-msg')).toHaveCount(0);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.screenshot({ path: join(SCREENSHOTS, '01-sunset-poster.png') });
});

test('connect, reject a loop with a message, undo and redo', async ({ page }) => {
  await newProject(page);
  await expect(page.getByTestId('edge')).toHaveCount(1);

  await page.getByTestId('add-blur').click();
  await page.getByTestId('add-blur').click();
  const blurs = page.locator('[data-testid=node][data-kind=blur]');
  await expect(blurs).toHaveCount(2);
  const first = blurs.nth(0);
  const second = blurs.nth(1);

  await connect(page.locator('[data-kind=solid]'), first);
  await expect(page.getByTestId('edge')).toHaveCount(2);

  await connect(first, second);
  await expect(page.getByTestId('edge')).toHaveCount(3);

  // second -> first would close a loop: the link must be refused and the notice must say so
  await connect(second, first);
  await expect(page.getByTestId('notice')).toContainText('would create a loop');
  await expect(page.getByTestId('edge')).toHaveCount(3);

  // Undo removes the last accepted link; Ctrl+Z works outside text fields
  await page.locator('.canvas-wrap').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('edge')).toHaveCount(2);
  await page.getByTestId('redo').click();
  await expect(page.getByTestId('edge')).toHaveCount(3);
  await page.screenshot({ path: join(SCREENSHOTS, '02-connected-blur-chain.png') });
});

test('a parameter edit persists across a full page reload', async ({ page }) => {
  await nodeNamed(page, 'Grain over sky').click();
  const opacity = page.getByLabel('Opacity value');
  await opacity.fill('0.4');
  await opacity.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(page.getByTestId('node').first()).toBeVisible();
  await nodeNamed(page, 'Grain over sky').click();
  await expect(page.getByLabel('Opacity value')).toHaveValue('0.4');
  await expect(page.getByTestId('project-name')).toHaveValue('Sunset Poster');
});

test('a new project survives reload and can be deleted', async ({ page }) => {
  await newProject(page);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue('Untitled 1');
  await page.getByRole('button', { name: 'Delete Untitled 1' }).click();
  await expect(page.getByTestId('project-item').filter({ hasText: 'Untitled 1' })).toHaveCount(0);
  await expect(page.getByTestId('project-item')).toHaveCount(3);
});

test('a rejected import explains the problem and saves nothing', async ({ page }) => {
  const cyclic = {
    format: 'prism-graph',
    version: 1,
    name: 'Looped',
    size: { width: 16, height: 16 },
    nodes: [
      { id: 'a', kind: 'blur', label: 'A', x: 0, y: 0, params: { radius: 1 } },
      { id: 'b', kind: 'blur', label: 'B', x: 0, y: 0, params: { radius: 1 } },
    ],
    edges: [
      { id: 'l1', from: 'a', to: 'b', input: 'in' },
      { id: 'l2', from: 'b', to: 'a', input: 'in' },
    ],
  };
  await page.getByTestId('import-file').setInputFiles({ name: 'looped.prism.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(cyclic)) });
  await expect(page.getByTestId('notice')).toContainText('Import failed');
  await expect(page.getByTestId('notice')).toContainText('loop');
  await expect(page.getByTestId('project-item')).toHaveCount(3);

  await page.getByTestId('import-file').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{not json') });
  await expect(page.getByTestId('notice')).toContainText('is not valid JSON');
});

test('imported graph exports a PNG whose decoded pixels match the known fixture', async ({ page }) => {
  const fixture = {
    format: 'prism-graph',
    version: 1,
    name: 'Solid Red Fixture',
    size: { width: 16, height: 16 },
    nodes: [
      { id: 's', kind: 'solid', label: 'Red', x: 40, y: 40, params: { color: '#ff0000', alpha: 1 } },
      { id: 'o', kind: 'output', label: 'Out', x: 300, y: 40, params: {} },
    ],
    edges: [{ id: 'e', from: 's', to: 'o', input: 'in' }],
  };
  await page.getByTestId('import-file').setInputFiles({ name: 'fixture.prism.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) });
  await expect(page.getByTestId('project-name')).toHaveValue('Solid Red Fixture');
  await expect(page.getByTestId('notice')).toContainText('Imported');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-png').click()]);
  expect(download.suggestedFilename()).toBe('solid-red-fixture.png');
  const dir = mkdtempSync(join(tmpdir(), 'prism-export-'));
  const path = join(dir, download.suggestedFilename());
  await download.saveAs(path);
  const decoded = PNG.sync.read(readFileSync(path));
  expect(decoded.width).toBe(16);
  expect(decoded.height).toBe(16);
  for (let i = 0; i < decoded.data.length; i += 4) {
    expect([...decoded.data.subarray(i, i + 4)]).toEqual([255, 0, 0, 255]);
  }
});

test('the sunset sample exports a non-blank, opaque poster at canvas size', async ({ page }) => {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-png').click()]);
  const path = join(mkdtempSync(join(tmpdir(), 'prism-poster-')), download.suggestedFilename());
  await download.saveAs(path);
  const decoded = PNG.sync.read(readFileSync(path));
  expect(decoded.width).toBe(512);
  let opaque = 0;
  for (let i = 3; i < decoded.data.length; i += 4) if (decoded.data[i] === 255) opaque++;
  expect(opaque).toBe(512 * 512);
  await page.screenshot({ path: join(SCREENSHOTS, '03-export-ready.png') });
});

async function dragFromTo(page: Page, from: Locator, to: { x: number; y: number }) {
  const b = (await from.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
}

test('the canvas pans by background drag and zooms by buttons and wheel', async ({ page }) => {
  const world = page.locator('.world');
  const transform = () => world.evaluate((el) => (el as HTMLElement).style.transform);
  const zoom = page.getByTestId('zoom');
  const pct = async () => Number.parseInt((await zoom.textContent()) ?? '', 10);

  const box = (await page.locator('.canvas-wrap').boundingBox())!;
  const t0 = await transform();
  // Start in the empty top-left corner, away from the sample nodes.
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 70, { steps: 8 });
  await page.mouse.up();
  await expect.poll(transform).not.toBe(t0);

  const z0 = await pct();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(pct).toBeGreaterThan(z0);
  const z1 = await pct();
  await page.locator('.canvas-wrap').hover({ position: { x: 400, y: 300 } });
  await page.mouse.wheel(0, -200);
  await expect.poll(pct).toBeGreaterThan(z1);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect.poll(pct).toBeLessThanOrEqual(120);
});

test('an existing link can be dragged off to unplug it, and a new link dropped back', async ({ page }) => {
  const poster = nodeNamed(page, 'Poster');
  await expect(page.getByTestId('edge')).toHaveCount(4);
  await dragFromTo(page, poster.locator('[data-testid=input-port]').first(), { x: 400, y: 200 });
  await expect(page.getByTestId('edge')).toHaveCount(3);
  await connect(nodeNamed(page, 'Grain over sky'), poster);
  await expect(page.getByTestId('edge')).toHaveCount(4);
});

test('opening another saved project switches the graph and the choice survives reload', async ({ page }) => {
  await page.getByTestId('project-item').filter({ hasText: 'Tinted Noise Texture' }).click();
  await expect(page.getByTestId('project-name')).toHaveValue('Tinted Noise Texture');
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue('Tinted Noise Texture');
});

test('a picked PNG in a local image node is embedded and its pixels reach the export', async ({ page }) => {
  await newProject(page);
  const img = new PNG({ width: 2, height: 2 });
  img.data.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
  await page.getByTestId('add-image').click();
  const imageNode = page.locator('[data-testid=node][data-kind=image]');
  await imageNode.click();
  await page.getByLabel('Choose image').setInputFiles({ name: 'pixels.png', mimeType: 'image/png', buffer: PNG.sync.write(img) });
  await expect(page.getByText('Image embedded in project')).toBeVisible();
  await expect(page.getByTestId('image-error')).toHaveCount(0);
  await connect(imageNode, page.locator('[data-kind=output]'));
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-png').click()]);
  const path = join(mkdtempSync(join(tmpdir(), 'prism-image-')), download.suggestedFilename());
  await download.saveAs(path);
  const decoded = PNG.sync.read(readFileSync(path));
  expect(decoded.width).toBe(512);
  // The 2x2 image is fitted to 512 px, so each quadrant is dominated by one source pixel.
  const at = (x: number, y: number) => [0, 1, 2].map((c) => decoded.data[(y * decoded.width + x) * 4 + c]);
  const [r1, g1, b1] = at(64, 64);
  expect(r1).toBeGreaterThan(g1);
  expect(r1).toBeGreaterThan(b1);
  const [r2, g2, b2] = at(448, 64);
  expect(g2).toBeGreaterThan(r2);
  expect(g2).toBeGreaterThan(b2);
  const [r3, g3, b3] = at(64, 448);
  expect(b3).toBeGreaterThan(r3);
  expect(b3).toBeGreaterThan(g3);
  expect(at(448, 448).every((v) => v > 128)).toBe(true);
});

test('reset to samples restores exactly the three bundled projects', async ({ page }) => {
  await newProject(page);
  await expect(page.getByTestId('project-item')).toHaveCount(4);
  await page.getByTestId('reset-samples').click();
  await expect(page.getByTestId('project-item')).toHaveCount(3);
  await expect(page.getByTestId('project-item').filter({ hasText: 'Untitled' })).toHaveCount(0);
});
