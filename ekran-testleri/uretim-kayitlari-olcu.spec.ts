import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';
import { formuKaydet, uretimFormu, uretimFormuAc, uretimFormuDoldur } from './uretim-ekle-formu.ts';

// 5425: Kayıtlar tablosunda uzun adlarla süre ve Düzelt kaydırmadan görünür; "Üretim ekle" sona kaydırılmışken gelen ret ve onay isteği
// görünür alana gelir. Uçlar sahte cevapla denenir.
test.use({ hesap: 'ornek.yonetici' });

const BOS = { istasyon: null, baslangic: null, bitis: null, sahip: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null };
const SATIR = {
  ...BOS, id: 's1', zaman: '2026-12-05T12:00:00Z', asama: 'uretim', islem: 'Sağlam sayım', kaynak: 'elle', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-2026-7' },
  parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş bağlantı parçası uzun ad' }, adim: { id: 31, opNo: 30, ad: 'ORN Taşlama ve yüzey işleme' },
  makine: { id: 4, ad: 'ORN-CNC-TORNA-04' }, ureten: { id: 2, ad: 'ORN Operatör Uzunsoyadlı' }, saglam: 1240, hurda: 12, sureDk: 1475,
};
const ASAMALAR = Object.fromEntries(['emir', 'hazirlik', 'gonderim', 'malzeme', 'uretim', 'kalite', 'fason', 'stok', 'kapanis']
  .map((a) => [a, { toplam: a === 'uretim' ? 1 : 0, sorunlu: 0 }]));
const ADIM = {
  id: 31, opNo: 30, ad: 'ORN Taşlama', makineId: 4, makineler: [{ id: 4, kod: 'ORN-TZG-4', ad: 'ORN-TZG-4' }], operatorIdleri: [2], giren: 40, girilen: 8, tur: 'uretim', fason: null,
};
const SECENEKLER = {
  emirler: [{ id: 7, no: 'ORN-UE-2026-7', parca: 'ORN Flanş', adet: 50, siparis: null, adimlar: [ADIM, { ...ADIM, id: 32, opNo: 40 }] }],
  operatorler: [{ id: 2, ad: 'ORN Operatör' }], hurdaNedenleri: [],
};
const ENGEL = { elleEngelleri: [{ kod: 'makine-dolu', metin: 'ORN-TZG-4 girilen aralıkta başka bir işte çalışıyor.' }] };

async function kur(page: Page, ac: (yol: string) => Promise<unknown>, cevaplar: readonly Record<string, unknown>[] = []): Promise<void> {
  let n = 0;
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: { satirlar: [SATIR], sayfa: 1, sayfaBoyu: 50, toplam: 1, asamalar: ASAMALAR } }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  await page.route('**/api/adimli-emirler/*/elle-hareket', (r) => r.fulfill({ status: 409, json: cevaplar[Math.min(n++, cevaplar.length - 1)] }));
  await ac('/uretim-emirleri/kayitlar');
}
const kutu = async (l: Locator) => (await l.boundingBox())!;
const ikinciOlcu = (page: Page) => ({ 360: { width: 277, height: 569 }, 768: { width: 985, height: 740 } })[page.viewportSize()!.width];

test('Kayıtlar: uzun parça ve operasyon adında Süre sabit İşlem sütununun altında kalmaz; tablette Düzelt kaydırmadan görünür', async ({ page, ac }) => {
  await kur(page, ac);
  const duzelt = page.getByRole('button', { name: /^Düzelt: / });
  await expect(duzelt).toBeVisible();
  const en = page.viewportSize()!.width;
  test.skip(en < 768, 'telefonda kayıt karttır');
  const hucre = (ad: string) => page.getByRole('columnheader', { name: ad, exact: true });
  if (en >= 1024) {
    const sure = await kutu(hucre('Süre'));
    expect(sure.x + sure.width, 'Süre sütunu İşlem\'den önce biter').toBeLessThanOrEqual((await kutu(hucre('İşlem'))).x);
  }
  // 1024'te menü açıkken tabloya kalan yer 768'deki kadardır: Düzelt orada da Zaman'ın yanındadır.
  for (const olcu of en >= 1024 ? [{ width: 1024, height: 768 }] : [page.viewportSize()!, ikinciOlcu(page)!]) {
    await page.setViewportSize(olcu);
    const kap = await kutu(page.locator('.tc-tablo-kap'));
    // Yana kaydırınca da Zaman ve Düzelt yerinde kalır, birbirini örtmez.
    for (const kayma of [0, 300]) {
      await page.locator('.tc-tablo-kap').evaluate((e, x) => { e.scrollLeft = x; }, kayma);
      await expect.poll(async () => {
        const [z, d] = [await kutu(hucre('Zaman')), await kutu(duzelt)];
        return z.x - kap.x < 2 && d.x >= z.x + z.width && d.x + d.width <= kap.x + kap.width;
      }, `${String(olcu.width)}, ${String(kayma)} px kaymış: Düzelt görünür`).toBe(true);
      await duzelt.click({ trial: true });
    }
  }
});

// Dokunmatikte başlık düğmeleri sütunu tablo çizildikten sonra genişletir; İşlem'in yeri eski ende kalırsa Emir'in başını örter.
test.describe('dokunmatik tablet', () => {
  test.use({ hasTouch: true });
  test('Kayıtlar: ilk açılışta İşlem sütunu Zaman\'ın hemen yanındadır, Emir\'i örtmez', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 768, 'soldaki iki yapışık sütun yalnız tablet enindedir');
    // Örnek verinin kayıtlarıyla: tek uydurma satırda sütun sonradan genişlemez.
    await ac('/uretim-emirleri/kayitlar');
    const hucre = (ad: string) => page.getByRole('columnheader', { name: ad, exact: true });
    await expect(hucre('İşlem')).toBeVisible();
    const enler = async () => Promise.all(['Zaman', 'İşlem', 'Emir'].map(async (ad) => kutu(hucre(ad))));
    // Yerleşim durulana kadar beklenir; ara andaki doğru ölçü sayılmaz.
    let onceki = '';
    await expect.poll(async () => { const simdi = JSON.stringify(await enler()); const durdu = simdi === onceki; onceki = simdi; return durdu; }, { intervals: [500] }).toBe(true);
    const [z, i, e] = await enler();
    expect(Math.abs(i!.x - (z!.x + z!.width)), 'İşlem Zaman\'ın bittiği yerde başlar').toBeLessThanOrEqual(1);
    expect(i!.x + i!.width - e!.x, 'İşlem Emir\'in üstüne binmez').toBeLessThanOrEqual(1);
  });
});

test('Üretim ekle: sona kaydırılmış formda ret ve onay isteği görünür alana gelir; onay beklerken Kaydet kapalıdır', async ({ page, ac }) => {
  await kur(page, ac, [{ kod: 'CAKISMA', mesaj: 'ORN bu adım terminalde açık' }, { kod: 'CAKISMA', mesaj: 'ORN onay ister', ayrinti: ENGEL }]);
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { emir: 'ORN-UE-2026-7 · ORN Flanş · 50 adet', operasyon: 'OP 30 ORN Taşlama', saglam: '4', ureten: 'ORN Operatör' });
  const dar = ikinciOlcu(page);
  if (dar !== undefined) await page.setViewportSize(dar);
  const govde = form.locator('.tc-pencere-govde');
  const sonaKaydir = () => govde.evaluate((e) => { e.scrollTop = e.scrollHeight; });

  await sonaKaydir();
  await formuKaydet(page);
  const ret = form.getByRole('alert').filter({ hasText: 'ORN bu adım terminalde açık' });
  await expect(ret).toBeInViewport({ ratio: 1 });

  await sonaKaydir();
  await formuKaydet(page);
  const onayla = form.getByRole('button', { name: 'Onaylayıp yaz' });
  await expect(onayla).toBeInViewport({ ratio: 1 });
  for (const ad of ['Kaydet', 'Kaydet ve yeni']) await expect(form.getByRole('button', { name: ad, exact: true })).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(onayla).toBeFocused();

  // Giriş değişince onay sorusu düşer ve Kaydet açılır.
  await uretimFormu(page).getByLabel('Sağlam', { exact: true }).fill('5');
  await expect(onayla).toHaveCount(0);
  await expect(form.getByRole('button', { name: 'Kaydet', exact: true })).toBeEnabled();
});
