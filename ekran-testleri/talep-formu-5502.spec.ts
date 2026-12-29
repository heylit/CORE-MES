import type { Page } from '@playwright/test';
import type { Talebim, TalepCizimleriCevabi, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: Yeni talep özetli formda. Gönder her boyda ve kaydırılınca da ekrandadır, form eskisinden uzun değildir. Yazma gitmez.
test.use({ hesap: 'ornek.satinalma' });

const pencere = (page: Page) => page.getByRole('dialog', { name: 'Yeni talep' });
const ozet = (page: Page) => pencere(page).getByRole('complementary', { name: 'Özet' });
const formAc = async (page: Page, ac: (yol: string) => Promise<unknown>) => {
  await ac('/satin-alma/talepler?bolum=yeni');
  await expect(pencere(page).getByRole('button', { name: 'URT · Üretim' })).toBeVisible({ timeout: 15_000 });
};
const kalemEkle = async (page: Page, n: number) => { for (let i = 0; i < n; i++) await pencere(page).getByRole('button', { name: 'Kalem ekle' }).click(); };

test('gönder açılışta ve formun sonunda ekrandadır; özet kalemleri ve eksikleri söyler', async ({ page, ag, ac }) => {
  await formAc(page, ac);
  const gonder = pencere(page).getByRole('button', { name: 'Talebi gönder (3 eksik)' });
  await expect(gonder).toBeInViewport({ ratio: 1 });
  await expect(ozet(page).getByText('Eksik: kategori, proje, kalemler', { exact: true })).toBeInViewport({ ratio: 1 });
  await pencere(page).getByRole('button', { name: 'URT · Üretim' }).click();
  await kalemEkle(page, 4);
  await expect(ozet(page).getByText('5 kalem', { exact: true })).toBeVisible();
  const cizim = pencere(page).getByRole('region', { name: 'Çizim' });
  await cizim.evaluate((e) => { e.scrollIntoView({ block: 'end' }); });
  await expect(pencere(page).getByRole('button', { name: /^Talebi gönder/ })).toBeInViewport({ ratio: 1 });
  // Alt çubuk formun son bölümünü örtmez.
  const [c, o] = [(await cizim.boundingBox())!, (await ozet(page).boundingBox())!];
  expect(c.y + c.height).toBeLessThanOrEqual(o.y + 1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
});

// Sınırlar özetli düzenden önceki formun aynı boyda ölçülen yüksekliğidir.
test('form eskisinden uzun değildir; üst bilgi ve kalemler yan yana sütunlarını korur', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'boylar testin içinde');
  for (const [w, h, bos, bes] of [[1280, 800, 699, 1166], [985, 740, 854, 1445]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await formAc(page, ac);
    const boy = () => pencere(page).locator('.tc-ozf-ana').evaluate((e) => [...e.children].reduce((t, x) => Math.max(t, x.getBoundingClientRect().bottom), 0) - e.firstElementChild!.getBoundingClientRect().top);
    await expect.poll(boy, { message: `${String(w)} boş` }).toBeLessThanOrEqual(bos);
    await kalemEkle(page, 4);
    expect(await boy(), `${String(w)} beş kalem`).toBeLessThanOrEqual(bes);
    await expect(pencere(page).locator('.tc-kt-baslik')).toBeVisible();
  }
});

// Onayı kalkmış talep düzenlenirken üç düğme vardır; uzun adlı olan telefonda sözcük sözcük kırılıp formu daraltmaz.
test('üç düğmeli düzenlemede alt çubuk ekranın dörtte birini geçmez, düğmeler tam görünür', async ({ page, ag, ac }) => {
  const talep: Talebim = {
    id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN örnek talep', durum: 'talep_onayda', surum: 1, duzenlenebilir: true, ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z',
    uretimEmriNo: null, kaynak: 'elle', talepEdenAdi: 'ORN Kişi', oncelik: 'normal', benim: true,
    kalemler: [{ id: '00000000-0000-4000-8000-000000000011', ad: 'ORN örnek kalem', miktar: '4', birim: 'adet', kartBekliyor: true, uygulanan: null, fasonAdim: null }],
    onayiKaldirildi: { kisiAdi: 'ORN Alıcı', zaman: '2026-12-02T09:00:00Z', gerekce: 'ORN ölçü', kaydedildi: false, surdur: false },
    duzenleme: { tur: 'malzeme', birim: null, talepEdenKisiId: 5, talepEdenDegisir: false, uretimEmriId: null, projeId: null, teklifVar: false, istekGitti: false },
  };
  if ((page.viewportSize()?.width ?? 1280) < 768) await yazi130(page);
  await page.route('**/api/satin-alma-taleplerim?*', (r) => r.fulfill({ json: { talepler: [talep], toplam: 1 } satisfies TaleplerimCevabi }));
  await page.route('**/api/satin-alma-taleplerim/*/surec', (r) => r.fulfill({ json: { talepId: talep.id, satinAlmaGorur: true, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] } satisfies TalepSureci }));
  await page.route('**/api/satin-alma-on-talepleri', (r) => r.fulfill({ json: { onTalepler: [], yoksayilanlar: [] } }));
  await page.route('**/api/satin-alma-talepleri/*/cizimler', (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } satisfies TalepCizimleriCevabi }));
  await ac('/satin-alma/talepler');
  await page.getByText('ORN-ST-001').first().click();
  await page.getByRole('button', { name: 'Düzenle', exact: true }).first().click();
  const p = page.getByRole('dialog', { name: 'ORN-ST-001 düzenle' });
  for (const ad of ['Kaydet', 'Vazgeç', 'Kaydet ve yeniden onaya gönder']) await expect(p.getByRole('button', { name: ad, exact: true })).toBeInViewport({ ratio: 1 });
  expect((await p.getByRole('complementary', { name: 'Özet' }).boundingBox())!.height).toBeLessThanOrEqual(page.viewportSize()!.height * 0.25);
  expect((await p.getByRole('button', { name: 'Kaydet ve yeniden onaya gönder' }).boundingBox())!.height).toBeLessThanOrEqual(80);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
});

// Hizmette yedi sütun yan yanadır: dar pencerede miktarın hanesi kesilirse başka sayı okunur.
test('hizmet kaleminde beş haneli miktar dar pencerede de tam okunur, üretim emri kutusu ezilmez', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'boylar testin içinde');
  await formAc(page, ac);
  await pencere(page).getByRole('button', { name: 'DOP · Hizmet' }).click();
  const miktar = pencere(page).getByRole('textbox', { name: /^Miktar/ });
  await miktar.fill('12500');
  for (const w of [985, 1024, 1100, 1280]) {
    await page.setViewportSize({ width: w, height: 800 });
    await expect(pencere(page).locator('.tc-kt-baslik')).toBeVisible();
    await expect.poll(() => miktar.evaluate((e) => e.scrollWidth - e.clientWidth), { message: String(w) }).toBeLessThanOrEqual(0);
    // Boş emir seçimi en çok iki satırdır; sözcük ortasından kırılmaz.
    expect((await pencere(page).getByRole('button', { name: 'Kalemin üretim emri' }).boundingBox())!.height, String(w)).toBeLessThanOrEqual(64);
  }
  expect(ag.yazmalar).toEqual([]);
});
