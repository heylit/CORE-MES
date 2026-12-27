import type { GunPlaniCevabi, SevkiyatIsi, SevkiyatIsleriCevabi, SoforlerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { Page } from '@playwright/test';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5104 D2: işler tablosunun üstünde günün haritası ve araçları. Plan ve işler ağ katmanında uydurmadır (ORN- veri); harita paketi gerçektir.
test.use({ hesap: 'ornek.yonetici' });

const UZUN = 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması';
const YERLER = [[1, 'ORN Fabrika', 39.95, 32.75], [2, UZUN, 39.97, 32.86], [3, 'ORN Fason Kaplama', 39.9, 32.7], [4, 'ORN Tedarikçi', 39.86, 32.81]] as const;
const ARAC = { id: 1, ad: 'ORN Kamyonet', plaka: '06 ORN 001', sira: 1, onayli: false, sofor: null, yolaCikis: null, seferNo: 1 };
const satir = (n: number, noktaId: number, ek: Partial<SevkiyatIsi> = {}): SevkiyatIsi => ({
  anahtar: `kalem:${String(n)}`, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', kalemId: n, hazirTarihi: null, istenenTarih: null, uretimEmriId: 60 + n,
  emirNo: `ORN-UE-${String(n)}`, isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: `ORN-SIP-${String(n)}`, malzemeNo: 5, malzemeAd: 'ORN Mil', adet: '10', birim: 'adet',
  firmaId: 9, firmaAd: YERLER[noktaId - 1]![1], noktaId, tasima: 'biz', elleTuru: null, aciklama: null, is: { id: n, tarih: '2026-12-01', durum: 'havuzda', tetiklendi: null }, depo: null, erken: null,
  sonYazan: null, bagliAnahtar: null, aractaKaldi: false, olcu: null, belgeNo: null, yer: { noktaId, ad: YERLER[noktaId - 1]![1], adres: null }, kilogram: '248.00', palet: 1, paletOrtak: false, saat: null,
  arac: null, yapilamadi: null, ...ek,
});

function gunPlani(tarih: string): GunPlaniCevabi {
  const arac = (id: number, ad: string, plaka: string, kg: string): GunPlaniCevabi['araclar'][number] => ({
    id, ad, plaka, tur: 'kamyonet', kapasiteKilogram: kg, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
    varsayilanMaliyet: { kilometre: 10, saat: 330, gunluk: 1000 }, aktif: true, surum: 1,
  });
  const is = (id: number, birakisNoktasiId: number, durum: 'planlandi' | 'havuzda'): GunPlaniCevabi['isler'][number] => ({
    id, tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId, agirlikKilogram: '248.00', paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null,
    belgeNo: null, aciklama: null, sabitAracId: null, istenenTarih: tarih, durum, yapilamadiSayisi: 0, sonNot: null, surum: 1,
  });
  return {
    tarih, gunTipi: 'hafta-ici', amac: 'sure', surum: 2, onaylandi: null, fabrika: null, haritaVar: true, isler: [is(1, 2, 'planlandi'), is(2, 3, 'havuzda'), is(3, 3, 'havuzda')],
    noktalar: YERLER.map(([id, ad, enlem, boylam]) => ({ id, ad, tur: id === 1 ? 'fabrika' : 'musteri', enlem, boylam, adres: null, durakSuresiDakika: 15, aktif: true, firmaId: null, surum: 1 })),
    araclar: [arac(1, 'ORN Kamyonet', '06 ORN 001', '1500'), arac(2, 'ORN Uzun Adlı Büyük Kamyon', '06 ORN 002', '5000')],
    rotalar: [{ aracId: 1, kilitli: false, ogeler: [{ isId: 1, alis: false }], hesap: null, onaylandi: null, onayEngelleri: [], onaySaatleri: null, sofor: null, cikisSaati: null, yolaCikis: null, yolaCikaran: null, depoBekleyen: 0, seferNo: 1, dondu: false }, { aracId: 2, kilitli: false, ogeler: [], hesap: null, onaylandi: null, onayEngelleri: [], onaySaatleri: null, sofor: null, cikisSaati: null, yolaCikis: null, yolaCikaran: null, depoBekleyen: 0, seferNo: 1, dondu: false }],
    bekleyen: [2, 3], atanamayan: [], yerlesemeyen: [], toplam: null, karsilastirma: [], onayEngelleri: [], sonuclar: [], oncekiSeferler: [],
  };
}

async function kur(page: Page, aractaki = true) {
  const istekler: { yol: string; govde: unknown }[] = [];
  await page.route('**/api/sevkiyat/planlar/*', (r) => {
    const tarih = new URL(r.request().url()).pathname.split('/').at(-1)!;
    return r.fulfill({ json: gunPlani(tarih) });
  });
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => {
    const cevap: SevkiyatIsleriCevabi = { satirlar: [...(aractaki ? [satir(1, 2, { asama: 'planlandi', durum: 'aracta', arac: ARAC, is: { id: 1, tarih: '2026-12-01', durum: 'planlandi', tetiklendi: null } })] : []), satir(2, 3), satir(3, 3)] };
    return r.fulfill({ json: cevap });
  });
  await page.route('**/api/sevkiyat/planlar/*/araca-ver', (r) => {
    istekler.push({ yol: new URL(r.request().url()).pathname, govde: r.request().postDataJSON() });
    return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN plan değişti' } });
  });
  return istekler;
}

for (const yazi of [100, 130]) {
  test(`harita, araçlar ve seçim satırı taşmaz (yazı %${String(yazi)})`, async ({ page, ag, ac }) => {
    if (yazi === 130) await yazi130(page);
    await kur(page);
    await ac('/sevkiyat/tum-isler');
    const bolum = page.getByRole('region', { name: 'Harita ve araçlar' });
    await expect(bolum.getByText('2 iş araç bekliyor')).toBeVisible();
    const goster = page.getByRole('button', { name: 'Haritayı göster' });
    // Telefonda harita kapalı başlar; iş listesi ilk ekranda kalır.
    expect(await goster.isVisible()).toBe(page.viewportSize()!.width < 481);
    if (await goster.isVisible()) await goster.click();
    await expect(bolum.locator('.tc-harita')).toBeVisible();
    const tasma = async (ne: string) => {
      expect((await tasmaOlc(page)).belge, `${ne}: yatay taşma`).toBeLessThanOrEqual(0);
      expect(await kutusundanTasanlar(page, '.tc-si-ust, .tc-si-araclar, .tc-si-araclar > *, .tc-si-arac > *, .tc-si-yalniz, .tc-si-yalniz > *, .tc-si-suzgec > *, .tc-si-yer, .tc-si-yer > *'), `${ne}: kutusundan taşan`).toEqual([]);
    };
    await tasma('ilk açılış');
    await bolum.getByRole('button', { name: /ORN Kamyonet/ }).click();
    await expect(page.locator('.tc-si-yalniz')).toContainText('ORN Kamyonet');
    await tasma('araç açık');
    await page.getByRole('button', { name: 'Bütün işler' }).click();
    await expect(page.locator('.tc-si-yalniz')).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
}

test('uzun firma adında yük sütunu sabit işlem sütununun altında kalmaz', async ({ page, ac }) => {
  test.skip(page.viewportSize()!.width !== 1280, 'yalnız masaüstü ölçüsü');
  await kur(page);
  await ac('/sevkiyat/tum-isler');
  const satirYeri = page.getByRole('table', { name: 'Sevkiyat işleri' }).locator('tbody tr').filter({ hasText: UZUN });
  const yuk = await satirYeri.locator('td[data-baslik="Yük"] .tc-si-iki').boundingBox(), islem = await satirYeri.locator('td[data-baslik="İşlem"]').boundingBox();
  expect(yuk!.x + yuk!.width).toBeLessThanOrEqual(islem!.x);
});

test('haritada yere basınca işleri açılır; ikisi birden araca verilir', async ({ page, ac }) => {
  const istekler = await kur(page, false);
  await ac('/sevkiyat/tum-isler');
  await expect(page.getByText('2 iş araç bekliyor')).toBeVisible();
  const goster = page.getByRole('button', { name: 'Haritayı göster' });
  if (await goster.isVisible()) await goster.click();
  // Haritadaki tek işaret sığdırmayla tam ortadadır; tuvalde öğe olmadığından ortaya basılır.
  const tuval = page.locator('.tc-harita canvas').first();
  await expect(async () => {
    await tuval.click();
    await expect(page.locator('.tc-si-yer')).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await expect(page.locator('.tc-si-yer')).toContainText('ORN Fason Kaplama');
  await page.getByRole('button', { name: '2 işi araca ver' }).click();
  const pencere = page.getByRole('dialog', { name: '2 işi araca ver' });
  await pencere.getByRole('button', { name: /ORN Uzun Adlı Büyük Kamyon/ }).click();
  await expect.poll(() => istekler.map((i) => i.govde)).toEqual([{ anahtarlar: [], isIdleri: [2, 3], aracId: 2, amac: 'sure', surum: 2 }]);
});

test.describe('yalnız okuyan kişi', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('araçları ve bekleyen sayısını görür; dağıtma, onay ve araca verme düğmesi yoktur', async ({ page, ac }) => {
    await kur(page);
    await ac('/sevkiyat/tum-isler');
    const bolum = page.getByRole('region', { name: 'Harita ve araçlar' });
    await expect(bolum.getByText('2 iş araç bekliyor')).toBeVisible();
    await expect(bolum.getByRole('button', { name: /ORN Kamyonet/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Araçlara dağıt|Hepsini onayla|Araca ver|Araçtan al)$/ })).toHaveCount(0);
  });
});

const HESAP: NonNullable<GunPlaniCevabi['rotalar'][number]['hesap']> = {
  cikis: 480, donus: 649, kilometre: 141.3, yaklasik: false, surusDakika: 120, beklemeDakika: 0, maliyet: null, enCokKilogram: 248, enCokPalet: 1, bilinmeyenKilogram: 0, bilinmeyenPalet: 0,
  duraklar: [], seferler: [], uyarilar: [], kesin: true, kurallaraUygun: true, cizgi: [],
};
for (const soforlu of [false, true]) test(`dört yüklü araç ${soforlu ? 'şoförlüyken' : 'şoförsüzken'} 1280x800 ilk ekranda en az iki iş satırı görünür`, async ({ page, ac }) => {
  test.skip(page.viewportSize()!.width !== 1280, 'yalnız masaüstü ölçüsü');
  await page.setViewportSize({ width: 1280, height: 800 });
  await kur(page);
  await page.route('**/api/sevkiyat/planlar/*', async (r) => {
    const tarih = new URL(r.request().url()).pathname.split('/').at(-1)!, ilk = gunPlani(tarih);
    const araclar = [1, 2, 3, 4].map((id) => ({ ...ilk.araclar[0]!, id, ad: `ORN Kamyonet ${String(id)}`, plaka: `06 ORN 00${String(id)}` }));
    const isler = araclar.map((a) => ({ ...ilk.isler[0]!, id: a.id }));
    return r.fulfill({ json: { ...ilk, fabrika: ilk.noktalar[0]!, araclar, isler, bekleyen: [], onayEngelleri: soforlu ? [] : ['4 araçta şoför seçilmedi.'], rotalar: araclar.map((a) => ({ aracId: a.id, kilitli: false, ogeler: [{ isId: a.id, alis: false }], hesap: a.id === 1 ? { ...HESAP, kilometre: 612.4, yaklasik: true } : HESAP, onaylandi: null, onayEngelleri: [], onaySaatleri: null, sofor: soforlu ? { id: a.id, ad: `ORN Şoför ${String(a.id)}`, uyari: null } : null, cikisSaati: null, yolaCikis: null, yolaCikaran: null, depoBekleyen: 0, seferNo: 1, dondu: false })) } satisfies GunPlaniCevabi });
  });
  await ac('/sevkiyat/tum-isler');
  await expect(page.locator('.tc-si-arac')).toHaveCount(4);
  await expect(page.locator('.tc-si-arac').filter({ hasText: soforlu ? /ORN Şoför \d/ : 'Şoför yok' })).toHaveCount(4);
  if (!soforlu) await expect(page.getByRole('list', { name: 'Onay engelleri' })).toContainText('4 araçta şoför seçilmedi.');
  const satirlar = page.getByRole('table', { name: 'Sevkiyat işleri' }).locator('tbody tr');
  await expect(satirlar.first()).toBeVisible();
  const gorunen = await satirlar.evaluateAll((l) => l.filter((x) => x.getBoundingClientRect().bottom <= window.innerHeight).length);
  expect(gorunen, 'ilk ekranda bütünüyle görünen iş satırı').toBeGreaterThanOrEqual(2);
});

// 5104 D3: açık araçta şoför, çıkış saati ve yola çıkış. En uzun hâl (iki satır uyarı, uzun ad) taşmaz.
const SOFOR = { id: 7, ad: 'ORN Uzun Adlı Şoför Soyadı', uyari: 'yok' as const };
async function seferKur(page: Page, onayli: boolean, rota: Partial<GunPlaniCevabi['rotalar'][number]>) {
  const istekler = await kur(page);
  const cevap = (tarih: string, ek: Partial<GunPlaniCevabi['rotalar'][number]> = {}): GunPlaniCevabi => {
    const ilk = gunPlani(tarih);
    return { ...ilk, rotalar: ilk.rotalar.map((r) => (r.aracId === 1 ? { ...r, onaylandi: onayli ? '2026-12-01T07:00:00.000Z' : null, ...rota, ...ek } : r)) };
  };
  await page.route('**/api/sevkiyat/soforler?*', (r) => r.fulfill({ json: { soforler: [{ id: 7, ad: SOFOR.ad, yok: true }, { id: 8, ad: 'ORN Şoför B', yok: false }], sonSoforler: [{ aracId: 1, kisiId: 8 }] } satisfies SoforlerCevabi }));
  await page.route('**/api/sevkiyat/planlar/*', (r) => r.fulfill({ json: cevap(new URL(r.request().url()).pathname.split('/').at(-1)!) }));
  await page.route('**/api/sevkiyat/planlar/*/araclar/1/*', (r) => {
    const parca = new URL(r.request().url()).pathname.split('/');
    istekler.push({ yol: parca.at(-1)!, govde: r.request().postDataJSON() });
    return r.fulfill({ json: cevap(parca[4]!, parca.at(-1) === 'onayla' ? { onaylandi: '2026-12-01T07:00:00.000Z' } : { onaylandi: '2026-12-01T07:00:00.000Z', yolaCikis: '2026-12-01T05:10:00.000Z', yolaCikaran: 'ORN Ofis' }) });
  });
  return istekler;
}
for (const yazi of [100, 130]) {
  test(`açık araçta şoför, çıkış, onay ve yola çıkış taşmaz, düğmelere basılır (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    const istekler = await seferKur(page, false, { sofor: SOFOR, cikisSaati: '10:30' });
    await ac('/sevkiyat/tum-isler');
    await page.getByRole('region', { name: 'Harita ve araçlar' }).getByRole('button', { name: /ORN Kamyonet/ }).click();
    const sefer = page.locator('.tc-sevkiyat-arac-seferi');
    const sofor = sefer.getByRole('button', { name: 'ORN Kamyonet şoförü' });
    await expect(sofor).toContainText(SOFOR.ad);
    await expect(sefer.getByText(`${SOFOR.ad} o gün yok.`)).toBeVisible();
    const tasma = async (ne: string) => {
      expect((await tasmaOlc(page)).belge, `${ne}: yatay taşma`).toBeLessThanOrEqual(0);
      expect(await kutusundanTasanlar(page, '.tc-si-arac, .tc-sevkiyat-arac-seferi, .tc-sevkiyat-arac-seferi > *'), `${ne}: kutusundan taşan`).toEqual([]);
    };
    await tasma('taslak');
    // Şoför yazarak aranır; aracın son şoförü üstte önerilir, açıp kapatmak yazmaz (5276).
    await sofor.click();
    const secenekler = page.getByRole('listbox', { name: 'ORN Kamyonet şoförü' }).getByRole('option');
    await expect(secenekler).toHaveText(['Şoför seçin', 'ORN Şoför Bson şoför', `${SOFOR.ad}o gün yok`]);
    await page.getByPlaceholder('Ad yazın').fill('uzun');
    await expect(secenekler).toHaveCount(1);
    expect(await kutusundanTasanlar(page, '.tc-ksecici-acilir, .tc-ksecici-acilir > *, .tc-ksecici-secenek > *'), 'açık şoför listesi').toEqual([]);
    expect((await tasmaOlc(page)).belge, 'şoför listesi açıkken yatay taşma').toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await sefer.getByRole('button', { name: 'ORN Kamyonet aracını onayla' }).click();
    await expect(sefer.getByRole('button', { name: 'ORN Kamyonet onayını kaldır' })).toBeVisible();
    await tasma('onaylı');
    await sefer.getByRole('button', { name: 'Yola çıktı' }).click();
    await expect(sefer.getByRole('status')).toContainText('ORN Ofis');
    expect(istekler).toEqual([{ yol: 'onayla', govde: { surum: 2 } }, { yol: 'yola-cikti', govde: { surum: 2 } }]);
    await tasma('yolda');
  });
}
test.describe('yalnız okuyan kişide sefer', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('şoförü okur; seçim, saat ve yola çıkış düğmesi yoktur, yalnız sefer kâğıdı açılır', async ({ page, ag, ac }) => {
    await seferKur(page, true, { sofor: { ...SOFOR, uyari: null }, cikisSaati: '10:30' });
    await ac('/sevkiyat/tum-isler');
    await page.getByRole('region', { name: 'Harita ve araçlar' }).getByRole('button', { name: /ORN Kamyonet/ }).click();
    const sefer = page.locator('.tc-sevkiyat-arac-seferi');
    await expect(sefer).toContainText(`${SOFOR.ad} · çıkış 10:30`);
    await expect(sefer.getByRole('combobox')).toHaveCount(0);
    await expect(sefer.locator('input')).toHaveCount(0);
    await expect(sefer.getByRole('button')).toHaveText(['Sefer kâğıdı']);
    expect(ag.hatalar).toEqual([]);
  });
});

// 5104 D3c: dönen araç aynı gün yeniden çıkar; önceki sefer satırı ve "2. sefer" en uzun adla da taşmaz.
for (const yazi of [100, 130]) {
  test(`dönen araçta yeni sefer açılır, önceki sefer yazar, taşmaz (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    const istekler = await seferKur(page, true, { sofor: { ...SOFOR, uyari: null }, yolaCikis: '2026-12-01T05:10:00.000Z', yolaCikaran: 'ORN Ofis', dondu: true });
    await page.route('**/api/sevkiyat/planlar/*/araclar/1/yeni-sefer', (r) => {
      const ilk = gunPlani(new URL(r.request().url()).pathname.split('/')[4]!);
      istekler.push({ yol: 'yeni-sefer', govde: r.request().postDataJSON() });
      return r.fulfill({ json: { ...ilk, rotalar: ilk.rotalar.map((x) => (x.aracId === 1 ? { ...x, ogeler: [], sofor: { ...SOFOR, uyari: null }, seferNo: 2 } : x)),
        oncekiSeferler: [{ aracId: 1, seferNo: 1, sofor: SOFOR.ad, yolaCikis: '2026-12-01T05:10:00.000Z', isler: [{ isId: 1, sonuc: 'tamamlandi' }, { isId: 2, sonuc: 'yapilamadi' }] }] } satisfies GunPlaniCevabi });
    });
    await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => {
      const tarih = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(), yapilan = satir(1, 2, { asama: 'tamamlandi', durum: 'tamamlandi', arac: { ...ARAC, onayli: true, yolaCikis: '2026-12-01T05:10:00.000Z' }, is: { id: 1, tarih, durum: 'tamamlandi', tetiklendi: '2026-12-01T05:00:00.000Z' }, depo: { kisiAd: 'ORN Depo', zaman: '2026-12-01T05:05:00.000Z', kabulAdet: null } });
      return r.fulfill({ json: { satirlar: [yapilan, satir(2, 3), satir(3, 3)] } satisfies SevkiyatIsleriCevabi });
    });
    await ac('/sevkiyat/tum-isler');
    const kart = page.getByRole('region', { name: 'Harita ve araçlar' }).getByRole('button', { name: /ORN Kamyonet/ });
    await expect(kart).toContainText('Döndü');
    await kart.click();
    const sefer = page.locator('.tc-sevkiyat-arac-seferi');
    const tasma = async (ne: string) => {
      expect((await tasmaOlc(page)).belge, `${ne}: yatay taşma`).toBeLessThanOrEqual(0);
      expect(await kutusundanTasanlar(page, '.tc-si-arac, .tc-sevkiyat-arac-seferi, .tc-sevkiyat-arac-seferi > *'), `${ne}: kutusundan taşan`).toEqual([]);
    };
    await expect(page.getByRole('button', { name: 'Araçtan al' })).toHaveCount(0);
    await tasma('döndü');
    await sefer.getByRole('button', { name: 'Yeni sefer' }).click();
    await expect(sefer.getByText('2. sefer', { exact: true })).toBeVisible();
    await expect(sefer.getByText(/^1\. sefer .*1 iş yapıldı · 1 yapılamadı$/)).toBeVisible();
    await expect(sefer.getByRole('button', { name: 'Yeni seferi kaldır' })).toBeVisible();
    // Boş sefer listeyi süzmez: verilecek iş ve düğmesi görünür.
    await expect(page.getByText('Aşağıdaki işlerde “Araca ver”e basın.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Araca ver/ }).first()).toBeVisible();
    await tasma('yeni sefer');
    expect(istekler).toEqual([{ yol: 'yeni-sefer', govde: { surum: 2 } }]);
  });
}
