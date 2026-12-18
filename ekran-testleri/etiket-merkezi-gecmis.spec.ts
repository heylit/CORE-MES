import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Kart 3598 (4603: geçmiş Etiketler tablosunda): Baskı geçmişinde "Yeniden bas" ve "Çıkmadı". Satırları test kendisi üretir (Çıkmadı bir baskıda yalnız bir kez işaretlenir; genişlik
// projeleri paylaşılan veritabanında art arda koşar). Tarayıcıdan yazdırma ucu yazıcı istemez: sunucu yalnız defteri yazar.

interface Uretilen { baskiId: number }

async function konumIdleri(page: Page, n = 2): Promise<number[]> {
  const cevap = await page.request.get(`${ADRES}/api/stok/konumlar?sayfa=1&sayfaBoyu=${String(n)}`);
  const { satirlar } = await cevap.json() as { satirlar: { id: number }[] };
  return satirlar.map((s) => s.id);
}

async function yazdir(page: Page, sablon: string, govde: object): Promise<Uretilen> {
  const c = await page.request.post(`${ADRES}/api/etiket-merkezi/sablonlar/${sablon}/yazdir`, { headers: { 'istek-kimligi': randomUUID() }, data: govde });
  expect(c.ok(), await c.text()).toBe(true);
  return { baskiId: ((await c.json()) as { baskiId: number }).baskiId };
}

// Çip "Hata / çıkmadı N": sayı süzgeç çipinin sonundadır.
const sorunluSayisi = async (page: Page): Promise<number> => {
  const ad = (await page.getByRole('button', { name: /^Hata \/ çıkmadı \d+$/ }).textContent()) ?? '';
  return Number(/(\d+)$/.exec(ad.trim())?.[1]);
};

// 4603: geçmiş Etiketler tablosundadır (Basıldı / Hata çipleri); satır kimliği tablonun data-satir değeridir (g-<baskı>).
test('Etiketler geçmişi: Yeniden bas önceki adetle yan pencerede açılır; Çıkmadı satırı Hata çipine taşır; deneme etiketinde neden yazılır; yatay taşma yok', async ({ page, ag, ac }) => {
  const idler = await konumIdleri(page);
  test.skip(idler.length === 0, 'örnek veride konum yok');
  const kayitli = await yazdir(page, 'konum-50x25', { adet: 2, kayit: { tur: 'konum', idler } });
  const deneme = await yazdir(page, 'deneme-50x25', { adet: 1 });

  await ac('/etiket-merkezi/etiketler?durum=basildi');
  const satir = page.locator(`[data-satir="g-${String(kayitli.baskiId)}"]:visible`);
  await expect(satir).toBeVisible();
  const onceki = await sorunluSayisi(page);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (önce)').toBeLessThanOrEqual(0);

  // Deneme etiketi: yeniden basma düğmesi yok, nedeni görünür metin.
  const denemeSatiri = page.locator(`[data-satir="g-${String(deneme.baskiId)}"]:visible`);
  await expect(denemeSatiri.getByText('Deneme etiketi: yeniden basılamaz')).toBeVisible();
  await expect(denemeSatiri.getByRole('button', { name: /yeniden bas$/ })).toHaveCount(0);

  // Çıkmadı: ileti görünür, satır Basıldı'dan düşer, Hata / çıkmadı çipi en az bir artar.
  await satir.getByRole('button', { name: /Çıkmadı: \d+ kayıt/ }).click();
  await expect(page.getByText(/olarak işaretlendi; \d+ kayıt Basılacak'a döndü/).first()).toBeVisible();
  await expect(satir).toHaveCount(0);
  // Genişlikler aynı veritabanında paralel koşar; sayı en az bir artmalı, tam değer beklenmez.
  await expect.poll(() => sorunluSayisi(page)).toBeGreaterThanOrEqual(onceki + 1);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (sonra)').toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: /^Hata \/ çıkmadı \d+$/ }).click();
  await expect(satir).toBeVisible();
  await expect(satir.getByText('Çıkmadı', { exact: true })).toBeVisible();
  await expect(satir.getByRole('button', { name: /Çıkmadı: / })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('gecmis-cikmadi.png') });

  // Yeniden bas: yan pencere aynı kayıtlarla ve önceki adetle (2) açılır.
  await satir.getByRole('button', { name: /yeniden bas$/ }).click();
  const pencere = page.getByRole('dialog', { name: `Bas · ${String(idler.length)} kayıt` });
  await expect(pencere).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/etiket-merkezi/etiketler\\?durum=sorunlu&tur=konum&id=${idler.join('%2C')}&adet=2$`));
  await expect(pencere.getByRole('textbox', { name: 'Kayıt başına adet' })).toHaveValue('2');
  expect((await tasmaOlc(page)).belge, 'yatay taşma (pencere)').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([`POST /api/etiket-merkezi/baskilar/${String(kayitli.baskiId)}/cikmadi`]);
});

// 4603 hedef ölçüsü (KURGU Testler): toplu yeniden basım 5 tıklama (3 satır seç + Seçilenleri bas + Bas). Önce eski sayfalarda
// geçmişten toplu basım yoktu: her kayıt için ayrı Yeniden bas, Etiket bas sayfasında yazıcı ve Bas (kayıt başına 3, 3 kayıt 9 tıklama).
// Tarayıcı yazdırma penceresi testte açılmaz (window.print boş); defter satırı gerçek uca yazılır.
test('Etiketler: 3 geçmiş satırı 5 tıklamada tek baskıda yeniden basılır; istek üç kaydı taşır', async ({ page, ag, ac }) => {
  const idler = await konumIdleri(page, 3);
  test.skip(idler.length < 3, 'örnek veride 3 konum yok');
  const baskilar = [];
  for (const id of idler) baskilar.push(await yazdir(page, 'konum-50x25', { adet: 1, kayit: { tur: 'konum', idler: [id] } }));
  await page.addInitScript(() => { window.print = () => { window.dispatchEvent(new Event('afterprint')); }; });
  await ac('/etiket-merkezi/etiketler?durum=basildi');
  let tiklama = 0;
  const tikla = async (l: ReturnType<Page['locator']>) => { await l.click(); tiklama += 1; };
  for (const b of baskilar) {
    const satir = page.locator(`[data-satir="g-${String(b.baskiId)}"]:visible`);
    await expect(satir).toBeVisible();
    await tikla(satir.getByRole('checkbox'));
  }
  await tikla(page.getByRole('button', { name: /Seçilenleri bas/ }));
  const pencere = page.getByRole('dialog', { name: 'Bas · 3 kayıt' });
  await expect(pencere).toBeVisible();
  const yaz = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/etiket-merkezi\/sablonlar\/[^/]+\/yazdir$/.test(r.url()));
  await tikla(pencere.getByRole('button', { name: /^Bas · \d+ etiket$/ }));
  const govde = (await yaz).postDataJSON() as { kayit: { tur: string; idler: number[] } };
  expect(govde.kayit.tur).toBe('konum');
  expect([...govde.kayit.idler].sort((a, b) => a - b)).toEqual([...idler].sort((a, b) => a - b));
  expect(tiklama, 'toplu yeniden basım tıklama sayısı').toBe(5);
  await expect(pencere.getByText(/Yazdırma penceresi açıldı ve deftere yazıldı/)).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar.filter((y) => y.endsWith('/yazdir'))).toHaveLength(1);
});
