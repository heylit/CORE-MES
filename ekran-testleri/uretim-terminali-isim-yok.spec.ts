import { expect, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import { tasmaOlc } from './tasma.ts';

// 5148 D4: işini listede bulamayan operatör vardiya amirine haber verir. İşler tarayıcıda uydurulur (ORN- sentetik); çağrı sunucuya yazılmaz.
test.use({ hesap: 'ornek.operator1' });
const DOKUNMA = 44;

for (const buyuk of [false, true]) test(`İşim listede yok: tuş listenin altındadır, tek çağrı açılır${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
  if (buyuk) await yazi130(page);
  const cagrilar: unknown[] = [];
  await sahteTerminal(page, {}, { digerleri: ['IKI', 'UC'].map((n) => ({ ek: { no: `UE-ORN-${n}`, part: 'ORN mil' } })) });
  await page.route('**/api/arkon/kayitlar/calls/ekle', (r) => { cagrilar.push(...(r.request().postDataJSON() as { satirlar: unknown[] }).satirlar); return r.fulfill({ json: { eklenen: 1 } }); });
  await ac('/uretim-terminali');
  await page.locator('.tc-ie-bant').waitFor();
  await page.getByRole('button', { name: /^Sıradaki/ }).first().click();
  const tus = page.getByRole('button', { name: 'İşim listede yok' });
  await tus.scrollIntoViewIfNeeded();
  expect((await tus.boundingBox())!.height).toBeGreaterThanOrEqual(DOKUNMA);
  // Tuş hiçbir iş kartının üstüne binmez.
  const ust = (await tus.boundingBox())!.y;
  for (const alt of await page.locator('.tc-ay1-is').evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => { const k = e.closest('.tc-ay1-kuyruk-liste')!.getBoundingClientRect(); return Math.min(e.getBoundingClientRect().bottom, getComputedStyle(e.closest('.tc-ay1-kuyruk-liste')!).overflowY === 'auto' ? k.bottom : Infinity); }))) expect(alt).toBeLessThanOrEqual(ust);
  await tus.click();
  const p = page.getByRole('dialog', { name: 'İşim listede yok' });
  await p.getByRole('textbox').fill('ORN-YOK-1');
  const bildir = p.getByRole('button', { name: 'Vardiya amirine bildir' });
  await expect(bildir).toBeInViewport({ ratio: 1 });
  for (const l of [p.locator('.tc-pencere-alt .tc-dugme'), p.getByRole('textbox')]) for (const x of await l.evaluateAll((e) => e.map((y) => y.getBoundingClientRect().height))) expect(x).toBeGreaterThanOrEqual(DOKUNMA);
  expect(await tasmaOlc(page)).toMatchObject({ belgeFazla: 0, anaFazla: 0 });
  await bildir.click();
  await expect.poll(() => cagrilar.length).toBe(1);
  expect(cagrilar).toMatchObject([{ phase: 'open', team: 'amir', note: 'İşim listede yok · ORN-YOK-1' }]);
  await expect(p).toBeHidden();
});
