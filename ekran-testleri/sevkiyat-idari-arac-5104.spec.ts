import type { AraclarCevabi, GunPlaniCevabi, SevkiyatIsi, SevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { Page } from '@playwright/test';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5104 D6: serviste ya da görevde olan araç seçilemez, nedeni yazar. Plan, işler ve araçlar ağ katmanında uydurmadır (ORN- veri).
test.use({ hesap: 'ornek.yonetici' });

const SERVISTE = "İdari İşler'de serviste", GOREVDE = "İdari İşler'de o gün görevde";
type Arac = GunPlaniCevabi['araclar'][number];
const arac = (id: number, ad: string, idariAracId: number | null): Arac => ({
  id, ad, plaka: `00 ORN 00${String(id)}`, tur: 'kamyonet', kapasiteKilogram: '1500', kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
  varsayilanMaliyet: { kilometre: 10, saat: 330, gunluk: 1000 }, aktif: true, surum: 1, idariAracId,
});
const ARACLAR = [arac(1, 'ORN Kamyonet', 41), arac(2, 'ORN Uzun Adlı Büyük Kamyon', 42), arac(3, 'ORN Binek', null)];
const satir = (n: number): SevkiyatIsi => ({
  anahtar: `kalem:${String(n)}`, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', kalemId: n, hazirTarihi: null, istenenTarih: null, uretimEmriId: 60 + n,
  emirNo: `ORN-UE-${String(n)}`, isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: 5, malzemeAd: 'ORN Mil', adet: '10', birim: 'adet',
  firmaId: 9, firmaAd: 'ORN Fason Kaplama', noktaId: 3, tasima: 'biz', elleTuru: null, aciklama: null, is: { id: n, tarih: '2026-12-01', durum: 'havuzda', tetiklendi: null }, depo: null, erken: null,
  sonYazan: null, bagliAnahtar: null, aractaKaldi: false, olcu: null, belgeNo: null, yer: { noktaId: 3, ad: 'ORN Fason Kaplama', adres: null }, kilogram: '248.00', palet: 1, paletOrtak: false, saat: null, arac: null, yapilamadi: null,
});
const plan = (tarih: string): GunPlaniCevabi => ({
  tarih, gunTipi: 'hafta-ici', amac: 'sure', surum: 2, onaylandi: null, fabrika: null, haritaVar: false, araclar: ARACLAR,
  isler: [1, 2].map((id) => ({
    id, tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: 3, agirlikKilogram: '248.00', paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null,
    belgeNo: null, aciklama: null, sabitAracId: null, istenenTarih: tarih, durum: id === 1 ? 'planlandi' : 'havuzda', yapilamadiSayisi: 0, sonNot: null, surum: 1,
  })),
  noktalar: [{ id: 3, ad: 'ORN Fason Kaplama', tur: 'fason', enlem: 39.9, boylam: 32.7, adres: null, durakSuresiDakika: 15, aktif: true, firmaId: null, surum: 1 }],
  rotalar: ARACLAR.map((a) => ({
    aracId: a.id, kilitli: false, ogeler: a.id === 1 ? [{ isId: 1, alis: false }] : [], hesap: null, onaylandi: null, onayEngelleri: a.id === 1 ? [`${a.ad}: ${SERVISTE}.`] : [], onaySaatleri: null, sofor: null, cikisSaati: null,
    yolaCikis: null, yolaCikaran: null, depoBekleyen: 0, seferNo: 1, dondu: false,
    idari: a.id === 1 ? { engel: SERVISTE, uyarilar: ['Muayenesi 5 gün sonra bitiyor', 'Bakım kilometresi geçmiş'] } : a.id === 2 ? { engel: GOREVDE, uyarilar: [] } : null,
  })),
  bekleyen: [2], atanamayan: [], yerlesemeyen: [], toplam: null, karsilastirma: [], onayEngelleri: [`ORN Kamyonet: ${SERVISTE}.`], sonuclar: [], oncekiSeferler: [],
});

async function kur(page: Page) {
  await page.route('**/api/sevkiyat/planlar/*', (r) => r.fulfill({ json: plan(new URL(r.request().url()).pathname.split('/').at(-1)!) }));
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => { const cevap: SevkiyatIsleriCevabi = { satirlar: [satir(2)] }; return r.fulfill({ json: cevap }); });
  await page.route('**/api/sevkiyat/araclar', (r) => {
    const cevap: AraclarCevabi = {
      araclar: ARACLAR, ornekMaliyetler: null,
      idariAraclar: [[41, '00 ORN 001', 'ORN Uzun Marka ve Model Adı 2024'], [42, '00 ORN 002', null], [43, '00 ORN 003', null]].map(([id, plaka, markaModel]) => ({ id: id as number, plaka: plaka as string, markaModel: markaModel as string | null, pasif: false })),
    };
    return r.fulfill({ json: cevap });
  });
}
async function temiz(page: Page, ne: string, kutular: string) {
  expect((await tasmaOlc(page)).belge, `${ne}: yatay taşma`).toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, kutular), `${ne}: kutusundan taşan`).toEqual([]);
}

for (const yazi of [100, 130]) {
  test(`kapalı araç kartta ve pencerede nedeniyle görünür, seçilemez (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    await kur(page);
    await ac('/sevkiyat/tum-isler');
    const bolum = page.getByRole('region', { name: 'Harita ve araçlar' });
    await expect(bolum.getByRole('button', { name: /ORN Uzun Adlı Büyük Kamyon · o gün görevde/ })).toBeVisible();
    await expect(bolum.getByRole('button', { name: /^ORN Kamyonet/ })).toContainText('Serviste');
    await temiz(page, 'araç kartları', '.tc-si-araclar, .tc-si-araclar > *, .tc-si-arac > *, .tc-si-bos > *');
    await bolum.getByRole('button', { name: /^ORN Kamyonet/ }).click();
    await expect(bolum.getByText(`${SERVISTE} · Muayenesi 5 gün sonra bitiyor · Bakım kilometresi geçmiş. Yeni iş verilmez, araç onaylanmaz.`)).toBeVisible();
    await temiz(page, 'açık araç', '.tc-si-araclar > *, .tc-sevkiyat-arac-seferi > *');
    await page.getByRole('button', { name: 'Bütün işler' }).click();
    await page.getByRole('button', { name: /Araca ver/ }).first().click();
    const pencere = page.getByRole('dialog', { name: /araca ver/ });
    await expect(pencere.getByText(`Seçilemez: ${SERVISTE}`)).toBeVisible();
    await expect(pencere.getByRole('button', { name: /ORN Kamyonet/ })).toBeDisabled();
    await expect(pencere.getByRole('button', { name: /ORN Uzun Adlı/ })).toBeDisabled();
    await expect(pencere.getByRole('button', { name: /ORN Binek/ })).toBeEnabled();
    await temiz(page, 'pencere', '.tc-si-ver, .tc-si-ver > *, .tc-si-secenek > *');
  });

  test(`araç, plakası aynı idari araca bağlanır (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    await kur(page);
    await ac('/sevkiyat/araclar');
    await expect(page.getByText(/^1 araç İdari İşler’deki kaydına bağlı değil/)).toBeVisible();
    await page.getByRole('button', { name: 'ORN Binek aracını düzenle' }).click();
    const pencere = page.getByRole('dialog', { name: 'Aracı düzenle' });
    await pencere.getByRole('button', { name: 'Plakası aynı: 00 ORN 003 ile bağla' }).click();
    await expect(pencere.getByLabel(/^İdari İşler/)).toHaveValue('43');
    await temiz(page, 'form', '.tc-sevkiyat-form, .tc-sevkiyat-form > *');
  });
}
