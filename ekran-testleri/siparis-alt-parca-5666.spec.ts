import type { Page, Route } from '@playwright/test';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';
import { satisKaydiAc } from './satis-kayitlari.ts';
import { ALT_PARCALI_ACILIS, ALT_PARCALI_ACILMIS, altParcaEksigi, ONAY_UYARILARI, siparis } from './siparis-alt-parca-5666.veri.ts';

// 5666: onayda alt parçaların seçimi, uyarıların kalması ve "Proje ve emirler" sütunu; kayıt gerçektir (ORN-), ayrıntısı ve açılış cevabı sentetiktir; onay sunucuya gitmez.
test.use({ hesap: 'ornek.yonetici' });

async function kur(page: Page, durum: 'taslak' | 'onayli', acilis: unknown): Promise<number> {
  const { id } = await satisKaydiAc(page, 'siparis');
  await page.route(`**/api/siparisler/${String(id)}`, (r) => r.fulfill({ json: siparis(id, durum) }));
  await page.route(`**/api/uretim-emirleri/siparis-acilisi/${String(id)}`, (r) => r.fulfill({ json: acilis }));
  return id;
}
async function tasmasiz(page: Page): Promise<void> {
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-sp-altparca :is(p, span, select, td)')).toEqual([]);
}

for (const buyuk of [false, true]) {
  test(`5666: onayda alt parça seçilir, eksik yazar, uyarı kapatana kadar kalır${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const id = await kur(page, 'taslak', ALT_PARCALI_ACILIS);
    let govde: unknown;
    await page.route(`**/api/siparisler/${String(id)}/onayla`, (r) => { govde = r.request().postDataJSON(); return r.fulfill({ json: { ...siparis(id, 'onayli'), acilisUyarilari: ONAY_UYARILARI } }); });
    await ac(`/siparisler/${String(id)}`);
    await page.getByRole('button', { name: 'Onayla', exact: true }).click();
    const pencere = page.getByRole('dialog', { name: 'Siparişi onayla' });
    const kol = pencere.getByRole('combobox', { name: 'Kalem 1 ORN-KOL-012 karşılama' });
    await expect(kol).toHaveValue('uret');
    await expect(pencere.getByRole('combobox', { name: 'Kalem 1 ORN-GOV-011 karşılama' })).toHaveValue('stok');
    // İlk kalemden 5 gövde kalır, ikinci kalemin 12'sine yetmez.
    await expect(pencere.getByRole('combobox', { name: 'Kalem 2 ORN-GOV-011 karşılama' })).toHaveValue('uret');
    await tasmasiz(page);
    await kol.selectOption('stok');
    await expect(pencere.getByText('50 eksik')).toBeVisible();
    await expect(pencere.getByText('Üst parçası stoktan, gerekmiyor')).toBeVisible();
    await tasmasiz(page);
    const onayla = pencere.getByRole('button', { name: 'Onayla, proje ve 3 emri aç' });
    await expect(onayla).toBeEnabled();
    await onayla.click();
    await expect(page.getByRole('dialog', { name: 'Sipariş onaylandı' }).getByRole('listitem')).toHaveText(ONAY_UYARILARI);
    expect(govde).toMatchObject({ altParcaSecimleri: [{ kalemId: 901, partiId: null, malzemeNo: 912, secim: 'stok' }] });
    await tasmasiz(page);
  });
}

test('5666: "Proje ve emirler" emrin alt parça özetini yazar', async ({ page, ac }) => {
  const id = await kur(page, 'onayli', ALT_PARCALI_ACILMIS);
  await ac(`/siparisler/${String(id)}`);
  await page.getByRole('tab', { name: /^Proje ve emirler/ }).click();
  const tablo = page.getByRole('table', { name: 'Siparişin emirleri' });
  await tablo.scrollIntoViewIfNeeded();
  await expect(tablo.getByText('2 alt parça bu emirde, 1 alt parça stoktan')).toBeVisible();
  await expect(tablo.getByText('2 alt parça stoktan', { exact: true })).toBeVisible();
  await tasmasiz(page);
});

// Örnek verideki taslak emir siparişe bağlıymış gibi okunur; ekleme sunucuya gitmez.
async function emirAc(page: Page, ac: (yol: string) => Promise<void>, engel: string | null): Promise<number> {
  const { emirler } = await (await page.request.get(`${ADRES}/api/uretim-emirleri`)).json() as { emirler: { id: number; durum: string; malzemeNo?: number | null; rotaBekliyor?: boolean }[] };
  const id = emirler.find((e) => e.durum !== 'iptal' && e.malzemeNo != null && e.rotaBekliyor !== true)!.id;
  const degistir = (ek: Record<string, unknown>) => async (r: Route) => {
    const c = await r.fetch();
    const g = await c.json() as { emir: object };
    await r.fulfill({ response: c, json: { ...g, emir: { ...g.emir, ...ek } } });
  };
  await page.route(`**/api/uretim-emirleri/${String(id)}`, degistir({ durum: 'taslak' }));
  await page.route(`**/api/adimli-emirler/${String(id)}`, degistir({ siparisSatiriId: 1 }));
  await page.route(`**/api/rota/emirler/${String(id)}/alt-parcalar`, (r) => r.fulfill({ json: altParcaEksigi(engel) }));
  await ac(`/uretim-emirleri/${String(id)}`);
  return id;
}

for (const buyuk of [false, true]) {
  test(`5666: emir sayfasında eksik alt parça yazar, pencereden eklenir${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const id = await emirAc(page, ac, null);
    let govde: unknown;
    await page.route(`**/api/rota/emirler/${String(id)}/alt-parcalari-ekle`, (r) => { govde = r.request().postDataJSON(); return r.fulfill({ json: { uyarilar: [], kaynakRevizyon: { id: 1, harf: 'C' } } }); });
    const serit = page.getByRole('status', { name: 'Emrin alt parçaları eksik' });
    await expect(serit.getByText('2 alt parça bu emirde yok ve stok yetmiyor.')).toBeVisible();
    await tasmasiz(page);
    await serit.getByRole('button', { name: 'Alt parçaları ekle' }).click();
    const pencere = page.getByRole('dialog', { name: 'Alt parçaları ekle' });
    await expect(pencere.getByRole('combobox')).toHaveCount(3);
    await tasmasiz(page);
    await pencere.getByRole('button', { name: '2 alt parçayı ekle' }).click();
    await expect(pencere).toBeHidden();
    expect(govde).toEqual({ surum: 1, secimler: [] });
  });
}

test('5666: eklenemeyen emirde neden yazar, düğme yoktur', async ({ page, ac }) => {
  await emirAc(page, ac, 'Emirde kayıt var: Malzeme talepleri.');
  const serit = page.getByRole('status', { name: 'Emrin alt parçaları eksik' });
  await expect(serit.getByText(/^Emirde kayıt var: Malzeme talepleri\./)).toBeVisible();
  await expect(serit.getByRole('button')).toHaveCount(0);
  await tasmasiz(page);
});
