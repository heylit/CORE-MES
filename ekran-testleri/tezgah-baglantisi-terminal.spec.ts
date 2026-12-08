import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { ORNEK_DURUM } from '../istemci/src/moduller/tezgah-baglantisi/fikstur.ts';
import { ORNEK_DURUS, ORNEK_SAYIM } from '../istemci/src/moduller/tezgah-baglantisi/fikstur-deneme.ts';

// Örnek makine terminali (kart 4286): pano ve terminal her genişlikte taşmaz; kadranın altındaki göstergeler büyük yazıda da ayrık ve alttaki satıra binmez.
// Uçlar ORN fikstürüyle sahte; ekran hiçbir şey yazmaz (POST/PUT isteği yok).
test.use({ hesap: 'ornek.yonetici' });

async function kur(page: Page): Promise<string[]> {
  const yazmalar: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/tezgah-baglantisi') && r.method() !== 'GET') yazmalar.push(r.url()); });
  const sayim = ORNEK_SAYIM();
  sayim.makineler.push({ ...sayim.makineler[0]!, cihazAdi: 'ORN-T05', makine: { id: 5, kod: 'ORN-M-005', ad: 'ORN torna 2' }, isler: [], programKullanimi: [] });
  await page.route('**/api/tezgah-baglantisi/durum', (r) => r.fulfill({ json: ORNEK_DURUM() }));
  await page.route('**/api/tezgah-baglantisi/deneme/sayim**', (r) => r.fulfill({ json: sayim }));
  await page.route('**/api/tezgah-baglantisi/deneme/durus**', (r) => r.fulfill({ json: ORNEK_DURUS() }));
  return yazmalar;
}

for (const buyuk of [false, true]) {
  test(`makine terminali: pano -> terminal -> pano taşmaz${buyuk ? ' (%130)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    if (buyuk && bilgi.project.name !== 'g360') test.skip();
    if (buyuk) await yazi130(page);
    const yazmalar = await kur(page);
    await ac('/tezgah-baglantisi/terminal');
    await page.getByRole('button', { name: /ORN-T01/ }).click();
    const is = page.getByRole('region', { name: 'Aktif iş' });
    await expect(is.getByText('ORN-IE-1044 · OP 30')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    const [sol, sag] = await is.locator('.tc-tzb-mt-kadran-alt > *').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    const ayrik = sol!.right < sag!.left || sol!.bottom <= sag!.top;
    expect(ayrik, 'kadran altı göstergeler birbirine değmez').toBe(true);
    const alt = await is.getByText(/Deneme\/ayar artışı/).boundingBox();
    expect(Math.max(sol!.bottom, sag!.bottom), 'göstergeler alttaki satıra binmez').toBeLessThanOrEqual(alt!.y);
    await page.getByRole('button', { name: 'Panoya dön' }).click();
    await expect(page.getByRole('button', { name: /ORN-T05/ })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}
