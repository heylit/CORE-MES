import type { Page } from '@playwright/test';
import type { KmKararOzetleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { expect, tasmaOlc, test, YAZI_130 } from './ortak.ts';

// 5365: sonuçlanan her kalite kaydı tek listededir; elle başlatılan kayıtlar "Yeni"dedir. Liste sahte cevaptan gelir, veri uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const ZAMAN = '2026-10-02T09:00:00+03:00';
const PARCA = { parcaNo: 'ORN-PARCA-000123', parcaAdi: 'ORN uzun adlı gövde kapağı montaj parçası' };
const kayit = (koleksiyon: string, kimlik: string, surum: number, govde: object) => ({ koleksiyon, kimlik, surum, govde });
const ORTAK = { ...PARCA, tarih: '2026-10-01', emir: 'ORN-EMIR-000042', guncelleme: ZAMAN };
const KAYITLAR = [
  kayit('insp', 'orn-mua', 1, { ...ORTAK, no: 'ORN-MUA-0001', tur: 'Proses', lot: 'ORN-LOT-001', sonuc: 'Kabul', muayeneci: 'ORN Ölçen Kişi', chars: [{ ad: 'Çap Ø12 H7', nominal: '12', olcum: '12.01', sonuc: 'OK', tip: 'Değişken' }] }),
  kayit('lot', 'orn-lot', 2, { ...ORTAK, no: 'ORN-KABUL-0001', lotNo: 'ORN-LOT-001', karar: 'Ret', N: 100, seviye: 'II', mj: '1.0', bMj: 4 }),
  kayit('frm', 'orn-form', 3, { kod: 'KF-99', ad: 'ORN ambalaj kontrol formu', tarih: '2026-10-03', durum: 'Onay bekliyor', dolduran: 'ORN Dolduran Kişi', alanlar: [] }),
];
const OZET: KmKararOzetleriCevabi = {
  girisler: [{ malKabulSatirId: 12, gkkNo: 'ORN-GKK-0012', malKabulNo: 'ORN-MK-1', iade: false, malzemeKod: 'ORN-HAM-0001', malzemeAd: 'ORN alüminyum çubuk Ø40 x 3000', birim: 'kg', partiEtiketi: 'ORN-LOT-HAM-1',
    tedarikciAdi: 'ORN Uzun Adlı Metal Sanayi ve Ticaret', musteriAdi: null, siparisNo: 'ORN-SIP-1', miktar: '10', kabulMiktar: '8', hataliMiktar: '2', gkkKisiAd: 'ORN Kaliteci', gkkZaman: ZAMAN, karar: 'red', ncrNo: null, kararKisiAd: 'ORN Karar Veren', kararZaman: ZAMAN, iadeKarari: null }],
  fason: [], kesilen: [],
  hatalilar: [{ id: 5, uretimEmriId: 42, emirNo: 'ORN-EMIR-000042', parcaNo: PARCA.parcaNo, parcaAd: PARCA.parcaAdi, opNo: 20, lotNo: 'ORN-HTL-1', neden: 'ORN ölçü dışı', adet: 2, karar: 'hurda', kararKisiAd: 'ORN Karar Veren', kararZamani: ZAMAN, ncrKimlik: null }],
};
const hazirla = async (p: Page) => {
  await p.route('**/api/kalite-merkezi/degisiklikler?*', (r) => r.fulfill({ json: { surum: 9, degisiklikler: r.request().url().endsWith('sonra=0') ? KAYITLAR : [] } }));
  await p.route('**/api/kalite-merkezi/karar-ozetleri', (r) => r.fulfill({ json: OZET }));
};
const tasmaz = async (page: Page, ad: string) => {
  expect((await tasmaOlc(page)).belge, ad).toBeLessThanOrEqual(0);
  const p = page.getByRole('dialog').last();
  if (await p.count() > 0) expect(await p.evaluate((e) => Math.max(e.scrollWidth - e.clientWidth, ...[...e.querySelectorAll('*')].filter((x) => getComputedStyle(x).overflowX === 'auto').map((x) => x.scrollWidth - x.clientWidth))), `${ad} penceresi`).toBeLessThanOrEqual(0);
};

for (const yazi of ['', YAZI_130]) {
  test(`liste, süzgeç, kayıt penceresi, "Yeni" ve form seçme yatay taşmaz${yazi ? ', yazı %130' : ''}`, async ({ page, ac, ag }) => {
    await hazirla(page);
    await ac('/kalite-merkezi/kayitlar');
    if (yazi) await page.addStyleTag({ content: yazi });
    const kayit = (no: string) => page.getByText(no, { exact: true }).filter({ visible: true }).first();
    await expect(kayit('ORN-MUA-0001')).toBeVisible();
    await expect(kayit('ORN-KABUL-0001')).toBeVisible();
    await expect(kayit('ORN-GKK-0012')).toBeVisible();
    await tasmaz(page, 'liste');
    const tur = page.getByRole('group', { name: 'Kayıt türü' });
    await tur.getByRole('button', { name: 'Lot kararı 1' }).click();
    await expect(kayit('ORN-MUA-0001')).toHaveCount(0);
    await kayit('ORN-KABUL-0001').click();
    const pencere = page.getByRole('dialog', { name: /Lot kararı · ORN-KABUL-0001/ });
    await expect(pencere.getByText('4 majör', { exact: false })).toBeVisible();
    await tasmaz(page, 'kayıt');
    await pencere.getByRole('region', { name: 'Aynı iş emrinin öteki kayıtları' }).getByRole('button', { name: /ORN-MUA-0001/ }).click();
    const olcum = page.getByRole('dialog', { name: /Muayene · ORN-MUA-0001/ });
    await expect(olcum.getByText('ORN Ölçen Kişi').first()).toBeVisible();
    await olcum.getByRole('button', { name: 'Kapat', exact: true }).last().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Yeni kayıt' }).click();
    await page.getByRole('menuitem', { name: 'Form doldur' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await tasmaz(page, 'form seçme');
    expect(ag.hatalar).toEqual([]);
  });
}
