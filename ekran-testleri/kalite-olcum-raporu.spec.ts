import type { Page } from '@playwright/test';

import { emirKaliteSahte, emirMenusu } from './kalite-uretim-emri-sahte.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877 D4a: ölçüm raporu emrin ölçümlerinden dolar ve iş emrinin sayfasından çıkarılır.
// Cevaplar sahte ve sentetiktir; gerçek uçlar sunucu testindedir (kalite-merkezi/belge-kaydi).
const EMIR = { kimlik: 'ue-7', no: 'ORN-UE-0207', tip: 'İş emri', acik: true, malzemeNo: null, parcaNo: 'ORN-KVN-52', parcaAdi: 'Deneme kovan', miktar: 40, termin: '2026-12-30', firmaId: null, firmaAd: null };
const son = (deger: string, uygun = true) => ({ deger, nitel: null, uygun, kisi: 'Deneme Operatör', zaman: '2026-12-04T06:40:00.000Z', alet: 'ORN-KMP-03' });
const satir = (no: number, ek: object = {}) => ({
  balonId: 100 + no, no, resim: 'Kovan teknik resmi', revizyon: 'B', nominal: `Ø${String(no * 10)} H7`, alt: '51.95', ust: '52.05', kritik: no === 1, kaldirildi: no === 12, adet: 1, enAz: '52.01', enCok: '52.01', oncekiDisi: 0, son: son('52.01'), ...ek,
});
const RAPOR = {
  emirNo: EMIR.no, emirAdedi: 40, parcaNo: EMIR.parcaNo, parcaAd: EMIR.parcaAdi, olculmemis: 1, sinirDisi: 1, oncekiDisi: 1, yanlisYazim: 1,
  satirlar: [satir(1, { adet: 12, enAz: '51.97', enCok: '52.09', oncekiDisi: 1 }), satir(2, { son: son('52.081', false) }), satir(3, { son: null, adet: 0, enAz: null, enCok: null }), ...Array.from({ length: 9 }, (_x, i) => satir(i + 4))],
};
const belge = (id: number, neden: string | null) => ({ id, no: `OR-2026-000${String(id)}`, kisi: 'Deneme Kaliteci', zaman: '2026-12-05T06:40:00.000Z', neden, bekleyen: [] });

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`İş emri: ölçüm raporu nedenle çıkar ve listeye girer${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    let belgeler = [belge(1, null)];
    const giden: unknown[] = [];
    let damga = 'd1';
    await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [EMIR] } }));
    await emirKaliteSahte(page, [EMIR]);
    await page.route('**/api/kalite-merkezi/belge-kaydi/olcum-raporu/7', (r) => {
      if (r.request().method() === 'POST') {
        giden.push(r.request().postDataJSON());
        if (damga === 'd1') {
          damga = 'd2';
          return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Rapor açıldıktan sonra ölçümler ya da bekleyenler değişti. Rapor yenilendi, bakıp yeniden çıkarın.' } });
        }
        belgeler = [belge(2, 'Müşteri sevkten önce istedi'), ...belgeler];
        return r.fulfill({ json: { belge: belgeler[0] } });
      }
      return r.fulfill({ json: { rapor: RAPOR, bekleyen: ['Op 20: 2 parça kalite kararı bekliyor', '1 numune karar bekliyor'], kip: 'sor', damga, ayriKollar: ['ORN-UE-0207-2'], ustEmir: null, belgeler } });
    });

    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).first().click();
    const ac1 = await emirMenusu(page, 'Ölçüm raporu');
    await expect(ac1).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await ac1.click();
    const panel = page.getByRole('dialog', { name: `Ölçüm raporu · ${EMIR.no}` });
    const cikar = panel.getByRole('button', { name: 'Raporu çıkar' });
    await expect(cikar).toBeDisabled();
    await expect(cikar).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('textbox', { name: /Çıkarma nedeni/ })).toBeInViewport({ ratio: 1 });
    await expect(panel.getByText('12 ölçüm: 51,97 – 52,09')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('textbox', { name: /Çıkarma nedeni/ }).fill('Müşteri sevkten önce istedi');
    await cikar.click();
    // Arada ölçüm geldi: rapor yenilenir, yazılan neden durur, ikinci basış yeni hâli çıkarır.
    await expect(panel.getByText(/bakıp yeniden çıkarın/)).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('textbox', { name: /Çıkarma nedeni/ })).toHaveValue('Müşteri sevkten önce istedi');
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cikar.click();
    await expect(panel.getByText('Rapor çıktı')).toBeInViewport({ ratio: 1 });
    await expect(cikar).toHaveCount(0);
    await expect(panel.getByRole('link', { name: 'OR-2026-0002' }).last()).toHaveAttribute('href', '/api/kalite-merkezi/belge-kaydi/2/pdf');
    expect(giden).toEqual(['d1', 'd2'].map((d) => ({ damga: d, neden: 'Müşteri sevkten önce istedi' })));
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('heading', { name: 'Çıkmış raporlar' }).scrollIntoViewIfNeeded();
    await panel.getByRole('table', { name: 'Çıkmış raporlar' }).getByText('Müşteri sevkten önce istedi').scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}

const FAI = {
  icerik: {
    rapor: { ...RAPOR, oncekiDisi: 0, yanlisYazim: 0, satirlar: RAPOR.satirlar.map((s) => ({ ...s, oncekiDisi: 0, adet: Math.min(s.adet, 1) })) },
    kurum: 'ORN Atölye', musteri: 'Deneme Müşteri', siparisNo: 'ORN-SP-0007', lotlar: ['ORN-UL-0012'], lotsuzMalzeme: 0, ncrler: ['NCR-2026-0003'],
    malzemeler: [{ kod: 'ORN-HM-7075', ad: 'Alüminyum çubuk Ø60', lotNo: 'ORN-LOT-0031', partiNo: 'P-55', dokumNo: 'D-991', sertifikaNo: 'ORN-SRT-31', belgeler: ['malzeme-sertifikasi.pdf'] }],
    ozelProsesler: [{ opNo: 40, ad: 'Eloksal kaplama', firma: 'Deneme Kaplama', siparisNo: 'ORN-FS-0004' }], belgeler: [{ tur: 'Test raporu', no: 'ORN-TR-1', gecerlilik: null, parcadan: true }],
    eksikler: ['Form 2: özel proses sertifikası yok', 'Form 3: 1 ölçü ilk parçada ölçülmemiş', 'Form 3: 1 ölçü uygun değil'],
  },
  bekleyen: ['1 numune karar bekliyor'], kip: 'sor', damga: 'f1',
};

for (const buyuk of [false, true]) {
  test(`İş emri: ilk parça raporu neden seçilince çıkar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    let belgeler: object[] = [];
    const giden: unknown[] = [];
    await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [EMIR] } }));
    await emirKaliteSahte(page, [EMIR]);
    await page.route('**/api/kalite-merkezi/belge-kaydi/fai/7**', (r) => {
      if (r.request().method() === 'POST') {
        giden.push(r.request().postDataJSON());
        belgeler = [{ ...belge(1, 'Müşteri istedi'), no: 'FAI-2026-0001' }];
        return r.fulfill({ json: { belge: belgeler[0] } });
      }
      return r.fulfill({ json: { ...FAI, belgeler } });
    });
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).first().click();
    const dugme = await emirMenusu(page, 'İlk parça raporu');
    await expect(dugme).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await dugme.click();
    const panel = page.getByRole('dialog', { name: `İlk parça raporu (FAI) · ${EMIR.no}` });
    const cikar = panel.getByRole('button', { name: 'Raporu çıkar' });
    await expect(cikar).toBeDisabled();
    await expect(cikar).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByLabel(/Muayene nedeni/).selectOption('yeni-parca');
    await panel.getByRole('textbox', { name: /Çıkarma nedeni/ }).fill('Müşteri istedi');
    await expect(cikar).toBeEnabled();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('table', { name: 'Form 2' }).scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cikar.click();
    await expect(panel.getByText('Rapor çıktı')).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('link', { name: 'FAI-2026-0001' }).last()).toHaveAttribute('href', '/api/kalite-merkezi/belge-kaydi/1/pdf');
    expect(giden).toEqual([{ damga: 'f1', faiNedeni: 'yeni-parca', kapsam: 'tam', neden: 'Müşteri istedi' }]);
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}

const SEVK = { tarih: '2026-12-10', musteri: 'Deneme Müşteri', siparisNo: 'ORN-SP-0007' };
const UYGUNLUK = {
  icerik: {
    emirNo: EMIR.no, parcaNo: EMIR.parcaNo, parcaAd: EMIR.parcaAdi, revizyon: 'B', kurum: 'ORN Atölye', lotlar: ['ORN-UL-0012'], raporlar: ['OR-2026-0002', 'FAI-2026-0001'], eksikler: [],
    sevkler: [{ ...SEVK, kalemId: 1, adet: '25', irsaliyeNo: 'ORN-IRS-0044' }, { ...SEVK, kalemId: 2, adet: '15', irsaliyeNo: null }], sapmalar: ['Op 20: 1 numune sapmayla kabul edildi', 'NCR-2026-0003: Olduğu gibi kullan'],
  },
  bekleyen: [], kip: 'sor', damga: 'u1',
};

for (const buyuk of [false, true]) {
  test(`İş emri: uygunluk belgesi sevk seçilip beyan onaylanınca çıkar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    let belgeler: object[] = [];
    let icerik: object = UYGUNLUK.icerik;
    const giden: unknown[] = [];
    await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [EMIR] } }));
    await emirKaliteSahte(page, [EMIR]);
    await page.route('**/api/kalite-merkezi/belge-kaydi/uygunluk/7', (r) => {
      if (r.request().method() === 'POST') {
        giden.push(r.request().postDataJSON());
        if (giden.length === 1) {
          icerik = { ...UYGUNLUK.icerik, sapmalar: [...UYGUNLUK.icerik.sapmalar, 'NCR-2026-0009: Tamir'] };
          return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Kayıtlar siz bakarken değişti; belge yenilendi, bakıp yeniden çıkarın.' } });
        }
        belgeler = [{ ...belge(1, null), no: 'UB-2026-0001', sevk: UYGUNLUK.icerik.sevkler[0] }];
        return r.fulfill({ json: { belge: belgeler[0] } });
      }
      return r.fulfill({ json: { ...UYGUNLUK, icerik, belgeler } });
    });
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).first().click();
    const dugme = await emirMenusu(page, 'Uygunluk belgesi');
    await expect(dugme).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await dugme.click();
    const panel = page.getByRole('dialog', { name: `Uygunluk belgesi · ${EMIR.no}` });
    const cikar = panel.getByRole('button', { name: 'Belgeyi çıkar' });
    await expect(cikar).toBeDisabled();
    await expect(cikar).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByLabel(/^Sevk/).selectOption('2');
    await expect(panel.getByText('Sevkin irsaliye numarası yok')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByLabel(/^Sevk/).selectOption('1');
    await expect(panel.getByText('Sevkin irsaliye numarası yok')).toHaveCount(0);
    await panel.getByRole('checkbox').check();
    await expect(cikar).toBeEnabled();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cikar.click();
    await expect(panel.getByText('Kayıtlar siz bakarken değişti; belge yenilendi, bakıp yeniden çıkarın.')).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('checkbox')).not.toBeChecked();
    await expect(cikar).toBeDisabled();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('checkbox').check();
    await cikar.click();
    await expect(panel.getByText('Belge çıktı')).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('link', { name: 'UB-2026-0001' }).last()).toHaveAttribute('href', '/api/kalite-merkezi/belge-kaydi/1/pdf');
    expect(giden).toEqual([1, 2].map(() => ({ damga: 'u1', kalemId: 1, beyan: true })));
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('table', { name: 'Çıkmış belgeler' }).scrollIntoViewIfNeeded();
    await expect(panel.getByRole('table', { name: 'Çıkmış belgeler' }).getByText('10.12.2026, 25 adet, ORN-IRS-0044')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}

for (const buyuk of [false, true]) {
  test(`İş emri: çıkmış uygunluk belgesinin sevki değişince ve iptal edilince satırında yazar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const cikan = (id: number, no: string, sevk: object) => ({ ...belge(id, null), no, sevk });
    const belgeler = [cikan(1, 'UB-2026-0001', { ...UYGUNLUK.icerik.sevkler[0], adet: '20' }), cikan(2, 'UB-2026-0002', { ...UYGUNLUK.icerik.sevkler[0], kalemId: 9 })];
    await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [EMIR] } }));
    await emirKaliteSahte(page, [EMIR]);
    await page.route('**/api/kalite-merkezi/belge-kaydi/uygunluk/7', (r) => r.fulfill({ json: { ...UYGUNLUK, belgeler } }));
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).first().click();
    await (await emirMenusu(page, 'Uygunluk belgesi')).click();
    const tablo = page.getByRole('table', { name: 'Çıkmış belgeler' });
    await tablo.scrollIntoViewIfNeeded();
    await expect(tablo.getByText('Sevk değişti, yeniden çıkarın')).toHaveCount(1);
    await expect(tablo.getByText('Sevk iptal edildi')).toHaveCount(1);
    await tablo.getByText('Sevk değişti, yeniden çıkarın').scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}

test('İş emri: sevk kaydı yokken uygunluk belgesi çıkmaz, nedeni yazar', async ({ page, ac }) => {
  await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [EMIR] } }));
  await emirKaliteSahte(page, [EMIR]);
  await page.route('**/api/kalite-merkezi/belge-kaydi/uygunluk/7', (r) => r.fulfill({ json: { ...UYGUNLUK, icerik: { ...UYGUNLUK.icerik, sevkler: [] }, belgeler: [] } }));
  await ac('/kalite-merkezi/is-emirleri');
  await page.getByText(EMIR.no).first().click();
  await (await emirMenusu(page, 'Uygunluk belgesi')).click();
  const panel = page.getByRole('dialog', { name: `Uygunluk belgesi · ${EMIR.no}` });
  await expect(panel.getByText('Bu emrin sevk kaydı yok; belge sevkiyat işi açılınca çıkar.')).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole('button', { name: 'Belgeyi çıkar' })).toBeDisabled();
  expect((await tasmaOlc(page)).belge).toBe(0);
});

// Örnek emrin numarası açıldığı yılı ve ayı taşır.
const ORNEK_EMIR = /MM-ORN-00002-\d{2}-\d{2}-002/;

for (const buyuk of [false, true]) {
  test(`İş emri: Resim ve ölçüler, parçanın resmini bu emirle açar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(ORNEK_EMIR).first().click();
    const dugme = await emirMenusu(page, 'Resim ve ölçüler');
    await expect(dugme).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Muayene başlat' })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBe(0);
    await dugme.click();
    await expect(page).toHaveURL(/\/kalite-merkezi\/resimler\?parca=\d+&emir=ue-\d+$/);
    await expect(page.getByRole('button', { name: 'Belge merkezinden al' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
  test(`Elle muayene: üretim emri seçilince ölçümün yeri yazar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await ac('/kalite-merkezi/is-emirleri');
    const [emirNo = ''] = ORNEK_EMIR.exec(await page.getByText(ORNEK_EMIR).first().innerText()) ?? [];
    await ac('/kalite-merkezi/kayitlar?yeni=1&tur=muayene');
    await page.getByRole('region', { name: 'Üretimden' }).getByLabel(/İş emri/).fill(emirNo);
    await expect(page.getByText(/Üretim emirleri sayfasında emri açıp girin/).first()).toBeVisible();
    await expect(page.getByText('İş emri seçildi')).toHaveCount(0);
    await expect(page.getByLabel(/^Parça no/)).toHaveValue('');
    expect((await tasmaOlc(page)).belge).toBe(0);
    await page.getByRole('button', { name: 'Tek tek sor' }).click();
    await page.getByRole('button', { name: 'Özet' }).click();
    await page.getByRole('button', { name: /^İş emri \/ sipariş/ }).click();
    await expect(page.getByText(/Üretim emirleri sayfasında emri açıp girin/).first()).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}

const CIZIM = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const balon = (no: number, nominal: string, alt: string, ust: string) => ({
  id: no, no, nominal, tolerans: null, alt, ust, alet: null, siklik: null, kritik: no === 1, yontem: null, olcuAletiGerekir: false, tur: null, sayfa: 1, x: 25 * no, y: 30,
  yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null,
});
const RESIMLI = {
  resimler: [{
    id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN kovan resmi', revizyon: 'B', aktif: true, surum: 1, eklendi: '2026-12-01T08:00:00.000Z',
    gruplarSurum: 1, karakteristikSurum: 1, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 1, balonlar: [balon(1, 'Ø52 H7', '52.000', '52.030'), balon(2, '38', '37.90', '38.10')], gruplar: [],
  }],
  alinmamis: 0, operasyonlar: [], numunePlanlari: [],
};
async function resimliParca(page: Page): Promise<void> {
  await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [{ ...EMIR, malzemeNo: 900001 }] } }));
  await emirKaliteSahte(page, [{ ...EMIR, malzemeNo: 900001 }]);
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: EMIR.parcaNo, ad: EMIR.parcaAdi, aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: RESIMLI }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: CIZIM, contentType: 'application/pdf' }));
}
for (const buyuk of [false, true]) {
  test(`İş emri: Resim ve ölçüler, resmi olan parçada balonları ve emri açar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await resimliParca(page);
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).first().click();
    await (await emirMenusu(page, 'Resim ve ölçüler')).click();
    await expect(page).toHaveURL(/\?parca=900001&emir=ue-7$/);
    await expect(page.getByRole('button', { name: /^Kontrol 1 / }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('complementary', { name: 'Parça ve resimler' })).toHaveCount(0);
    await expect(page.getByText(`Emir ${EMIR.no}`)).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
  test(`Adresteki emir bulunamazsa şerit seçtirir${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await resimliParca(page);
    await ac('/kalite-merkezi/resimler?parca=900001&emir=ue-999');
    await expect(page.getByRole('button', { name: /^Kontrol 1 / }).first()).toBeVisible({ timeout: 15_000 });
    const uyari = page.getByText('İstenen emir bulunamadı, seçin');
    await expect(uyari).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await uyari.click();
    const emir = page.getByLabel('Ölçümleri gösterilen emir');
    await emir.scrollIntoViewIfNeeded();
    await expect(emir).toHaveValue('');
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}
