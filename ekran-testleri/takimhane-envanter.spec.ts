import type { APIRequestContext, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4090 Envanter (karar a: tek tablo + sağda nerede/ne zamandır): takım ve aparat aynı listede; satırdan teslim et ve teslim al.
// Örnek sarf kartı SF-ORN-00005 kütüphanedeki Parmak Freze Ø8'e bağlanır. Ø10 kartını kütüphane testi yazar; ekran testleri paralel koştuğundan
// bu dosya kendi kartında açılış ve çıkış yazar (temiz veritabanında iki dosya aynı gözü aynı anda doldurmasın).
test.use({ hesap: 'ornek.yonetici' });
const AD = 'Parmak Freze Ø8';
const KOD = 'SF-ORN-00005';

async function bagla(istek: APIRequestContext): Promise<void> {
  const c = await istek.get(`${ADRES}/api/cnc-kurulum/takimlar/stok-kartlari?metin=${KOD}`);
  expect(c.status(), await c.text()).toBe(200);
  const kart = (await c.json() as { kartlar: { malzemeId: number; kod: string }[] }).kartlar.find((k) => k.kod === KOD);
  if (kart === undefined) throw new Error(`örnek veride ${KOD} yok`);
  const y = await istek.post(`${ADRES}/api/cnc-kurulum/takimlar/stok-karti`, { data: { kimlik: 'em8', malzemeId: kart.malzemeId } });
  expect(y.status(), await y.text()).toBe(200);
}
const satir = (page: Page, ad: string) => page.getByRole('row').filter({ hasText: ad }).or(page.locator('li').filter({ hasText: ad })).filter({ visible: true }).first();

test('envanterde satırdan teslim et; ayrıntıda nerede ve ne zamandır', async ({ page, ac, ag }, bilgi) => {
  test.setTimeout(90_000);
  const genislik = page.viewportSize()?.width ?? 0;
  const genis = genislik >= 1024;
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  const resim = async (ad: string): Promise<void> => { if (klasor) await page.screenshot({ path: `${klasor}/${ad}-${String(genislik)}.png` }); };
  await bagla(page.request);
  await ac('/takimhane');
  await expect(page.getByRole('heading', { name: 'Envanter' })).toBeVisible();
  await expect(satir(page, AD)).toBeVisible();
  await page.getByRole('heading', { name: 'Envanter' }).scrollIntoViewIfNeeded();
  // Satırın eylemi sağa sabittir: satır kaydırmadan görünür olunca düğme de tam görünür (tablo yana kaysa da).
  const eylemGorunur = async (): Promise<void> => {
    // Satır dikeyde ortaya alınır (düğme ilk ekranın alt kenarında yarım kalmasın); yatayda kaydırılmaz, yoksa sabitlik ölçülmez.
    await satir(page, AD).getByText(AD).first().evaluate((el) => { el.scrollIntoView({ block: 'center', inline: 'nearest' }); });
    await expect(satir(page, AD).getByRole('button', { name: /Teslim et|Açılış gir/ }).first()).toBeInViewport({ ratio: 1 });
  };
  // Tablet (768) tabloda ikincil sütunlar gizlenir; eylem orada da kaydırmadan görünür.
  if (genislik >= 768) await eylemGorunur();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim('12-envanter');

  // Stok yazan adımlar tek genişlikte: üç genişlik aynı veritabanını paylaşır.
  if (bilgi.project.name !== 'g1280') {
    await satir(page, AD).getByText(AD).first().click();
    const yer = page.getByRole('dialog');
    await expect(yer.getByRole('heading', { name: 'Nerede' })).toBeVisible();
    // Geçmiş (4090-4): kartın hareketleri ayrıntının sonunda; paralel genişlikte henüz hareket olmayabilir.
    await expect(yer.getByRole('heading', { name: 'Geçmiş' })).toBeVisible();
    await expect(yer.getByRole('list', { name: 'Geçmiş' }).or(yer.getByText('Bu kartın hareketi yok.'))).toBeVisible();
    await resim('13-envanter-ayrinti');
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
    return;
  }
  // Rafta adet yoksa (temiz veritabanı) önce açılış yazılır.
  const acilis = satir(page, AD).getByRole('button', { name: 'Açılış gir' });
  if (await acilis.count() > 0) {
    await acilis.click();
    const p = page.getByRole('dialog');
    await p.getByRole('list', { name: 'Raf gözleri' }).getByRole('button', { name: /OA-02-02/ }).click();
    await p.getByLabel('Adet').fill('4');
    await p.getByRole('button', { name: 'Açılış olarak yaz' }).click();
    await expect(page.getByText(/Açılış yazıldı/)).toBeVisible();
  }
  await satir(page, AD).getByRole('button', { name: 'Teslim et' }).click();
  const form = page.getByRole('dialog', { name: 'Teslim et' });
  await form.getByLabel('Alan (kişi ya da istasyon)').selectOption({ index: 1 });
  await resim('14-teslim-et');
  await form.getByRole('button', { name: 'Teslim et' }).click();
  await expect(page.getByText(/Çıkış kaydedildi/)).toBeVisible();

  await satir(page, AD).getByText(AD).first().click();
  const yan = genis ? page.getByRole('complementary', { name: 'Takım ayrıntısı' }) : page.getByRole('dialog');
  // Çıkış alan kabul edene kadar ara alandadır (Stok teslim akışı); kabul edilen teslim "Kişide/Tezgâhta · ne zamandır" satırı olur
  // ve oradan Teslim al açılır (birim testi envanter.test.tsx). Örnek veride kabul edilmiş teslim yoktur.
  const nerede = yan.getByRole('list', { name: 'Nerede, ne zamandır' });
  await expect(nerede.getByText(/OA-02-02/)).toBeVisible();
  await expect(yan.getByRole('heading', { name: 'Nerede' })).toBeVisible();
  // Geçmiş: teslim kabul edilene kadar stok yazılmaz; rafa açılış girişi (bu ya da önceki koşudan) listededir.
  await expect(yan.getByRole('list', { name: 'Geçmiş' }).getByText(/OA-02-02/).first()).toBeVisible();
  // Ayrıntı açıkken tablo daralır; satırın eylemi sağa sabit olduğundan kaydırmadan görünür kalır.
  if (genis) await eylemGorunur();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim('13-envanter-ayrinti');
  expect(ag.hatalar).toEqual([]);
});
