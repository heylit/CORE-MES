import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Planlama, Kapasite (kart 5121). Çalışma sentetiktir; kaydedilen ek mesai de karşılanır, veritabanına yazılmaz.
// Her test 360, 768 ve 1280 genişlikte koşar. Değerler uydurmadır. 2099-03-02 pazartesidir.
test.use({ hesap: 'ornek.yonetici' });

const CALISMA = {
  surum: 2, dataVer: 3, simdi: 7,
  D: {
    meta: { baslangic: '2099-03-02' },
    vardiyalar: [{ id: 'V1', ad: 'Gündüz', bas: '08:00', bit: '16:00', molalar: [] }], calismaGunleri: { pzt: ['V1'], sal: ['V1'], car: ['V1'], per: ['V1'], cum: ['V1'], cmt: [], paz: [] },
    siparisler: [{ id: '10', urun: 'U1', adet: 10, termin: '2099-03-20 17:00' }, { id: '20', urun: 'U1', adet: 4, termin: '2099-04-20 17:00' }],
    urunler: [{ id: 'U1', ad: 'ORNEK Mil', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: '1', ayar: 0, cevrim: 60 }] }] }],
    tezgahlar: [{ id: '1', ad: 'ORNEK Torna', kod: 'ORN-T1', grup: 'torna' }, { id: '2', ad: 'ORNEK Freze', kod: 'ORN-F1', grup: 'freze' }], fasoncular: [],
  },
  plan: { dataVer: 3, ozet: {}, warn: [], ops: { '10.a1': { job: '10', m: '1', S: 8, C: 36 } }, J: { 10: { C: 36, T: 0 } } },
};

async function kur(page: Page): Promise<unknown[]> {
  const yazilan: unknown[] = [];
  await page.route('**/api/plan/planlama-calismasi', (r) => r.fulfill({ json: { calisma: CALISMA, surum: 1 } }));
  await page.route('**/api/plan/planlama-kayitlari/yaz', (r) => {
    const g = r.request().postDataJSON() as { anahtar: string; bicim: string; deger: unknown; beklenenSurum: number | null };
    yazilan.push(g);
    return r.fulfill({ json: { kayit: { anahtar: g.anahtar, bicim: g.bicim, deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } } });
  });
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const c = await r.fetch(); const g = (await c.json()) as Record<string, unknown>;
    await r.fulfill({ response: c, json: { ...g, siparisBaglari: {}, emirler: { orders: ['10', '20'].map((id) => ({ id, no: `ORN-${id}`, status: 'serbest' })), opStatus: {} } } });
  });
  await page.clock.setSystemTime(new Date('2099-03-02T07:00:00+03:00'));
  return yazilan;
}
const tasmaz = async (page: Page) => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

test('14 gün, 8 hafta ve yıl; kaynak seçimi, hücre ayrıntısı ve pencereler çalışır; sayfa taşmaz, yazma gitmez', async ({ page, ac, ag }) => {
  await kur(page); await ac('/plan/kapasite');
  const izgara = page.getByRole('group', { name: '14 günlük doluluk' });
  await expect(izgara.getByRole('rowheader')).toHaveCount(2, { timeout: 15_000 });
  await tasmaz(page);
  const hucre = page.getByRole('button', { name: /^ORN-T1, 03\.03 Sal: yüzde 50 dolu/ });
  await hucre.click();
  await expect(page.getByText('Günün işleri (1)')).toBeVisible();
  // İşin günleri ayrıntının içinde okunur, kenardan taşmaz.
  const is = page.locator('.tc-ypk-isler li').first();
  await expect.poll(() => is.evaluate((li) => [...li.children].every((x) => x.getBoundingClientRect().right <= li.getBoundingClientRect().right + 1 && x.scrollWidth <= x.clientWidth + 1))).toBe(true);
  await tasmaz(page);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Günün işleri (1)')).toHaveCount(0);
  await expect(hucre).toBeFocused();
  await page.getByRole('group', { name: 'Neyin doluluğu' }).getByRole('button', { name: 'Grup' }).click();
  await expect(page).toHaveURL(/kaynak=grup/);
  await expect(izgara.getByRole('rowheader', { name: /torna/ })).toBeVisible();
  await page.getByRole('group', { name: 'Süre' }).getByRole('button', { name: '8 hafta' }).click();
  await expect(page.getByRole('button', { name: /^torna, 02\.03 haftası: yüzde 30 dolu/ })).toBeVisible();
  await expect(page.getByText('1 sipariş plana alınmadı; yükü burada sayılmıyor.')).toBeVisible();
  await tasmaz(page);
  for (const ad of ['Ek mesailer', 'Mesai kuralları ve kişi sayacı', 'Uzun dönem yük', 'Uzun dönem malzeme ihtiyacı']) {
    await page.locator('main').getByRole('button', { name: 'Diğer işlemler' }).click();
    await page.getByRole('menuitem', { name: ad }).click();
    await expect(page.getByRole('dialog', { name: ad })).toBeVisible();
    await tasmaz(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: ad })).toHaveCount(0);
  }
  await page.getByRole('group', { name: 'Süre' }).getByRole('button', { name: 'Yıl' }).click();
  await expect(page.locator('main').getByRole('heading', { name: 'Yıllık plan' }).first()).toBeVisible();
  await tasmaz(page);
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('kapalı günün hücresinden ek mesai açılır: kayda yazılır, hücrede görünür, plan eskir', async ({ page, ac }) => {
  const yazilan = await kur(page); await ac('/plan/kapasite');
  await page.getByRole('button', { name: /^ORN-F1, 07\.03 Cmt: çalışma yok/ }).click();
  await page.getByRole('button', { name: 'V1 vardiyasını ek mesaiyle aç' }).click();
  await expect.poll(() => JSON.stringify(yazilan)).toContain('"ekMesai":[{"m":"2","gun":5,"vardiya":"V1"}]');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^ORN-F1, 07\.03 Cmt: .*1 ek mesai$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Plan eskidi, 1 değişiklik' })).toBeVisible();
});
