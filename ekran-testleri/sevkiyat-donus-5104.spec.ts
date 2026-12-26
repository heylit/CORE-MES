import type { Page } from '@playwright/test';
import type { GunPlaniCevabi, SevkiyatIsi, SevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5104 D5: sefer kâğıdı ve dönen aracın sonuçları. Plan ve işler ağ katmanında uydurmadır (ORN- veri), veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const UZUN = 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması', GUN = '2026-12-01', ONAY = '2026-12-01T08:10:00.000+03:00';
const YERLER = [[1, 'ORN Fabrika', 39.95, 32.75], [2, UZUN, 39.97, 32.86], [3, 'ORN Fason Kaplama', 39.9, 32.7], [4, 'ORN Tedarikçi', 39.86, 32.81]] as const;
const ADRES = 'ORN Organize Sanayi Bölgesi 12. Cadde No: 34 Kat 2';
const ARAC = { id: 1, ad: 'ORN Uzun Adlı Kamyonet', plaka: '00 ORN 001', sira: 1, onayli: true, sofor: 'ORN Şoför Uzun Soyadlı', yolaCikis: ONAY, seferNo: 1 };
const satir = (n: number, ek: Partial<SevkiyatIsi> = {}): SevkiyatIsi => ({
  anahtar: `kalem:${String(n)}`, kaynak: 'urun', yon: 'gidis', asama: 'tamamlandi', durum: 'yolda', kalemId: n, hazirTarihi: null, istenenTarih: null, uretimEmriId: 60 + n, emirNo: `ORN-UE-2026-00012${String(n)}`,
  isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: `ORN-SIP-${String(n)}`, malzemeNo: 5, malzemeAd: 'ORN Mil', adet: '10', birim: 'adet', firmaId: 9, firmaAd: YERLER[n]![1], noktaId: n + 1, tasima: 'biz',
  elleTuru: null, aciklama: null, is: { id: n, tarih: GUN, durum: 'yolda', tetiklendi: null }, depo: null, erken: null, sonYazan: null, bagliAnahtar: null, aractaKaldi: false, olcu: 'Ø40 x 210', belgeNo: null,
  yer: { noktaId: n + 1, ad: YERLER[n]![1], adres: ADRES }, kilogram: '248.00', palet: 1, paletOrtak: false, saat: null, arac: ARAC, yapilamadi: null, ...ek,
});
const SATIRLAR = [satir(1), satir(2, { kaynak: 'fason', opNo: 40, adim: 'Isıl işlem ve taşlama' }),
  satir(3, { kaynak: 'elle', elleTuru: 'malzeme', yon: 'gelis', asama: 'yolda', uretimEmriId: null, emirNo: null, siparisNo: null, malzemeNo: null, malzemeAd: null, adet: null, birim: null, olcu: null, aciklama: 'ORN çelik lama · 40x10 · 2 boy' })];

async function kur(page: Page) {
  const yazilan: { id: number; govde: Record<string, unknown> }[] = [];
  const is = (id: number): GunPlaniCevabi['isler'][number] => {
    const s = yazilan.find((y) => y.id === id)?.govde.durum;
    return {
      id, tarih: GUN, tur: id === 3 ? 'alim' : 'teslimat', alisNoktasiId: id === 3 ? 4 : null, birakisNoktasiId: id === 3 ? null : id + 1, agirlikKilogram: '248.00', paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null,
      birakisEnErken: id === 1 ? '10:00' : null, birakisEnGec: id === 1 ? '12:00' : null, belgeNo: id === 1 ? 'ORN-IRS-1' : null, aciklama: null, sabitAracId: null, istenenTarih: GUN,
      durum: s === undefined ? 'yolda' : s === 'tamamlandi' ? 'tamamlandi' : 'havuzda', yapilamadiSayisi: 0, sonNot: null, surum: 1,
    };
  };
  const plan = (tarih: string): GunPlaniCevabi => ({
    tarih, gunTipi: 'hafta-ici', amac: 'sure', surum: 2, onaylandi: null, fabrika: null, haritaVar: true, isler: [1, 2, 3].map(is),
    noktalar: YERLER.map(([id, ad, enlem, boylam]) => ({ id, ad, tur: id === 1 ? 'fabrika' : 'musteri', enlem, boylam, adres: ADRES, durakSuresiDakika: 15, aktif: true, firmaId: null, surum: 1 })),
    araclar: [{ id: 1, ad: ARAC.ad, plaka: ARAC.plaka, tur: 'kamyonet', kapasiteKilogram: '1500', kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null, varsayilanMaliyet: { kilometre: 10, saat: 330, gunluk: 1000 }, aktif: true, surum: 1 }],
    rotalar: [{ aracId: 1, kilitli: false, ogeler: [1, 2, 3].map((isId) => ({ isId, alis: isId === 3 })), hesap: null, onaylandi: ONAY, onayEngelleri: [], onaySaatleri: null, sofor: { id: 7, ad: ARAC.sofor, uyari: null }, cikisSaati: '08:30', yolaCikis: ONAY, yolaCikaran: 'ORN Sevkiyatçı', depoBekleyen: 0, seferNo: 1, dondu: yazilan.length === 3 }],
    bekleyen: [], atanamayan: [], yerlesemeyen: [], toplam: null, karsilastirma: [], onayEngelleri: [], oncekiSeferler: [],
    sonuclar: yazilan.map((y) => ({ aracId: 1, isId: y.id, sonuc: y.govde.durum as 'tamamlandi' | 'yapilamadi', not: y.govde.not as string | null })),
  });
  await page.route('**/api/sevkiyat/planlar/*', (r) => r.fulfill({ json: plan(new URL(r.request().url()).pathname.split('/').at(-1)!) }));
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: { satirlar: SATIRLAR } satisfies SevkiyatIsleriCevabi }));
  await page.route('**/api/sevkiyat/isler/*/durum', (r) => {
    const id = Number(new URL(r.request().url()).pathname.split('/').at(-2));
    yazilan.push({ id, govde: r.request().postDataJSON() as Record<string, unknown> });
    return r.fulfill({ json: { is: is(id), uyarilar: [] } });
  });
  return yazilan;
}
const temiz = async (page: Page, ne: string) => {
  expect((await tasmaOlc(page)).belge, `${ne}: yatay taşma`).toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '[role="dialog"] li > *, [role="dialog"] dl > *, [role="dialog"] button, [role="dialog"] td > *'), `${ne}: taşan`).toEqual([]);
};
async function aracAc(page: Page, ac: (yol: string) => Promise<unknown>) {
  await ac('/sevkiyat/tum-isler');
  await page.getByRole('region', { name: 'Harita ve araçlar' }).getByRole('button', { name: /ORN Uzun Adlı Kamyonet/ }).first().click();
}

for (const yazi of [100, 130]) {
  test(`dönüş sonuçları tek pencerede girilir, sefer kapanır; taşma yok (yazı %${String(yazi)})`, async ({ page, ag, ac }) => {
    if (yazi === 130) await yazi130(page);
    const yazilan = await kur(page);
    await ac('/sevkiyat/tum-isler');
    await page.getByRole('table', { name: 'Sevkiyat işleri' }).getByRole('button', { name: 'Sonucu gir' }).first().click();
    const p = page.getByRole('dialog', { name: /dönüş sonuçları$/ });
    await p.getByRole('combobox', { name: /Fason Kaplama/ }).selectOption('baska');
    await p.getByLabel(/^Neden/).fill('ORN firma yarın gelin dedi');
    await temiz(page, 'sonuçlar');
    await p.getByRole('button', { name: 'Seferi kapat' }).click();
    await expect(p.getByText(/siparişsiz giriş yapın/)).toBeVisible();
    await temiz(page, 'özet');
    expect(yazilan.map((y) => [y.id, y.govde.durum, y.govde.not])).toEqual([[1, 'tamamlandi', null], [2, 'yapilamadi', 'ORN firma yarın gelin dedi'], [3, 'tamamlandi', null]]);
    expect(ag.hatalar).toEqual([]);
  });

  test(`sefer kâğıdı ekranda taşmaz (yazı %${String(yazi)})`, async ({ page, ag, ac }) => {
    if (yazi === 130) await yazi130(page);
    await kur(page);
    await aracAc(page, ac);
    await page.getByRole('button', { name: 'ORN Uzun Adlı Kamyonet sefer kâğıdı' }).click();
    const p = page.getByRole('dialog', { name: 'Sefer kâğıdı' });
    await expect(p.getByText('ORN çelik lama · 40x10 · 2 boy')).toBeAttached();
    await expect(p.getByText('İstenen 10:00-12:00')).toBeAttached();
    await expect(p.getByText('Dönüş', { exact: true })).toHaveCount(0);
    await temiz(page, 'kâğıt');
    expect(ag.hatalar).toEqual([]);
  });
}

test('baskıda yalnız kâğıt vardır, A4 enine sığar ve tek sayfadır', async ({ page, ac }) => {
  await kur(page);
  await aracAc(page, ac);
  await page.getByRole('button', { name: 'ORN Uzun Adlı Kamyonet sefer kâğıdı' }).click();
  await expect(page.getByRole('dialog', { name: 'Sefer kâğıdı' }).getByText('ORN çelik lama · 40x10 · 2 boy')).toBeAttached();
  // A4, 10 mm kenar boşluğuyla.
  await page.setViewportSize({ width: 718, height: 1047 });
  await page.emulateMedia({ media: 'print' });
  const kagit = page.locator('.tc-sevkiyat-kagit');
  await expect(kagit).toBeVisible();
  await expect(kagit.getByText(/^ORN Uzun Adlı Kamyonet · 00 ORN 001 · \d\d\.\d\d\.\d{4}$/)).toBeVisible();
  for (const ad of ['Yazdır', 'Kapat', 'Yeni iş']) await expect(page.getByRole('button', { name: ad, exact: true })).toBeHidden();
  await expect(page.getByRole('table', { name: 'Sevkiyat işleri' })).toBeHidden();
  const kutu = (await kagit.boundingBox())!;
  expect(kutu.x >= 0 && kutu.x + kutu.width <= 718, JSON.stringify(kutu)).toBe(true);
  expect(await kagit.locator('td').evaluateAll((l) => l.filter((e) => e.getBoundingClientRect().right > 718 || e.scrollWidth > e.clientWidth + 1).length), 'kesilen hücre').toBe(0);
  const pdf = (await page.pdf({ format: 'A4', margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/g), 'sayfa sayısı').toHaveLength(1);
});
