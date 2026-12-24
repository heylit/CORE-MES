import type { Page } from '@playwright/test';
import { acilisCevabi, type OnayButcesiCevabi, type Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4947 (Soru 2 a): bütçeyi aşan alımı yalnız Genel Müdür onaylar. Müdür bütçeyi, kalanı ve bu alımı görür, Onayla kapalıdır ve nedeni yazar;
// ret açık kalır. Talep ve bütçe ağ katmanında uydurmadır (page.route, ORN- veri); karar gönderilmez.
test.use({ hesap: 'ornek.mudur' });
const ID = '00000000-0000-4000-8000-000000494710', ONERILI = '00000000-0000-4000-8000-000000494720', SIPARISSIZ = '00000000-0000-4000-8000-000000494750';
const K1 = '00000000-0000-4000-8000-000000494711', QA = '00000000-0000-4000-8000-000000494721';
const talep = (id: string, no: string, ek: object = {}): Talep => ({
  id, no, baslik: 'ORN-Deneme bütçe', birim: null, talepEdenKisiId: 4, talepEdenAdi: 'ORN-Deneme Talep Eden', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 4, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'onayda', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'ORN-Rulman 6205', ozellik: '', miktar: '40', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [['0', 'ORN Tedarik A', '85'], ['1', 'ORN Tedarik B', '92']].map(([i, ad, fiyat]) => ({
    id: QA.slice(0, -1) + i!, firmaId: i === '0' ? 90 : null, tedarikciAdi: ad, teklifTarihi: '2026-12-10', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0',
    digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '',
    ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K1, birimFiyat: fiyat }],
  })),
  karar: { mod: 'tek', teklifId: `${QA.slice(0, -1)}0`, bolunme: [], gerekce: 'ORN en uygun fiyat', kararVerenKisiId: null, kararVerenAdi: '', kararTarihi: '2026-12-12', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
  onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-12-12T08:00:00.000Z', guncelleme: '2026-12-12T08:00:00.000Z', ...ek,
} as unknown as Talep);
const oneri = {
  tur: 'siparis-ver', onayliTutar: '3400', yeniTutar: '3600', yeniFirmalar: [], gerekce: 'ORN zam geldi', onerenKisiId: 4, onerenAdi: 'ORN-Deneme Alıcı', zaman: '2026-12-13T08:00:00.000Z', govde: null, degisiklik: null,
  butceAsimi: 'Bütçe aşımı: ORN Bakım, Üretim maliyeti (2027). Bu alımı yalnız bütçe onay yetkisi olan (Genel Müdür) onaylar.',
};
const ONAY = { id: '00000000-0000-4000-8000-000000494730', zaman: '2026-12-12T09:00:00.000Z', kisiId: 3, kisiAdi: 'ORN', sonuc: 'onay', notlar: '', dortGozsuz: false };
const TEDARIKCI = {
  firmaId: 90, ad: 'ORN Tedarik A', vergiNo: null, yetkili: null, telefon: null, eposta: null, sehir: null, firmaAktif: true, firmaSurum: null, durum: 'onayli', kaliteDurumu: null, puan: 4, notlar: '',
  kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-12-01T08:00:00.000Z',
};
const ACILIS = acilisCevabi.parse({
  kullanici: { id: 3, ad: 'ORN-Deneme Onaycı' }, tedarikciler: [TEDARIKCI], firmaKartlari: [], katalog: [],
  talepler: [talep(ID, 'ORN-ST-2026-4947'), talep(ONERILI, 'ORN-ST-2026-4948', { siparisOnerisi: oneri, onaylar: [ONAY] }), talep(SIPARISSIZ, 'ORN-ST-2026-4950', { onaylar: [{ ...ONAY, id: '00000000-0000-4000-8000-000000494731' }] })],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});
const butce = (asimiOnaylar: boolean): OnayButcesiCevabi => ({ asimiOnaylar, talepler: [{ talepId: ID, satirlar: [
  { yil: 2027, birim: 'ORN Bakım ve Kalite Güvence', birimYazili: true, kalem: 'Üretim maliyeti', durum: 'asiyor', butce: '12345678.90', kalan: '1200.50', buAlim: '3400.00', kursuz: 1 },
] }] });
async function kur(page: Page, asimiOnaylar: boolean): Promise<void> {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
  await page.route('**/api/satin-alma-onay-butcesi', (r) => r.fulfill({ json: butce(asimiOnaylar) }));
  await page.route('**/api/kalite-merkezi/tedarikci-degerlendirmeleri', (r) => r.fulfill({ json: { firmalar: [{ id: 90, durum: 'onayli' }] } }));
}
const karar = (page: Page) => ((page.viewportSize()?.width ?? 0) <= 560 ? page.locator('.sa-oy-alt') : page.locator('.sa-oi-karar'));

test('onay içi: bütçe satırı ve neden yazılı, müdürde Onayla kapalı, Reddet açık; aşımı onaylayanda Onayla açık', async ({ page, ag, ac }) => {
  await kur(page, false);
  await ac(`/satin-alma/onaylar?talep=${ID}`);
  const on = page.locator('.sa-oi-on-panel');
  await expect(on.locator('[data-butce-satiri]')).toContainText('Bütçe aşımı', { timeout: 20_000 });
  await expect(on.locator('[data-butce-satiri]')).toContainText('1.200,50');
  await expect(page.getByText('Bütçe aşımı: Genel Müdür onaylar.')).toBeVisible();
  await expect(karar(page).getByRole('button', { name: /Onayla/ })).toBeDisabled();
  await expect(karar(page).getByRole('button', { name: 'Reddet' })).toBeEnabled();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  await page.unrouteAll();
  await kur(page, true);
  await page.reload();
  await expect(on.locator('[data-butce-satiri]')).toContainText('Bütçe aşımı', { timeout: 20_000 });
  await expect(karar(page).getByRole('button', { name: /Onayla/ })).toBeEnabled();
  await expect(page.locator('#ap-butce-engeli')).toHaveCount(0);
  await expect(page.locator('.sa-oy-uyari').getByText('Bütçe aşımı', { exact: true }), 'aşım, onaylayabilene de ilk ekranda görünür').toBeInViewport();
  expect(ag.yazmalar).toEqual([]);
});

test('Onaylar tablosu ve penceresi: aşan karar ve öneri rozetli; pencerede Onayla kapalı, nedeni ve bütçe yazılı', async ({ page, ag, ac }) => {
  await kur(page, false);
  await ac('/satin-alma/onaylar');
  await expect(page.getByText('Bütçe aşımı', { exact: true })).toHaveCount(2, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Onayla: ORN-ST-2026-4947' }).click();
  const pencere = page.getByRole('dialog');
  await expect(pencere.getByRole('note')).toHaveText('Bütçe aşımı: Genel Müdür onaylar.');
  await expect(pencere).toContainText('kalan');
  await expect(pencere.getByRole('button', { name: 'Onayla', exact: true })).toBeDisabled();
  await expect(pencere.getByRole('button', { name: 'Reddet', exact: true })).toBeEnabled();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Vazgeç' }).click();
  await ac(`/satin-alma/onaylar?talep=${ONERILI}`);
  await expect(page.locator('#sp-butce-asimi')).toContainText('ORN Bakım', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Onayla ve siparişi ver' })).toBeDisabled();
  expect(ag.yazmalar).toEqual([]);
});

test.describe('satın almacı', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('sipariş penceresi: sunucu bütçe aşımı bulunca pencere kapanmaz, gerekçe alanı açılır ve neden yazar', async ({ page, ac }) => {
    await kur(page, false);
    const giden: string[] = [];
    await page.route(`**/api/satin-alma-talepleri/${SIPARISSIZ}/siparis-ver`, (r) => {
      giden.push((r.request().postDataJSON() as { gerekce: string }).gerekce);
      return r.fulfill({ status: 400, json: { kod: 'GECERSIZ', mesaj: 'Gerekçe yazın.', alan: 'gerekce' } });
    });
    await ac(`/satin-alma/siparisler?talep=${SIPARISSIZ}&bolum=order`);
    const p = page.getByRole('dialog', { name: /ORN-ST-2026-4950/ });
    await p.getByRole('button', { name: 'Siparişi ver', exact: true }).click({ timeout: 20_000 });
    await expect(p.getByText('Onaylı bütçeyi aşıyor; Genel Müdür onaylar.')).toBeVisible();
    await expect(p.getByLabel(/^Gerekçe/)).toBeFocused();
    await p.getByRole('button', { name: 'Onaya gönder', exact: true }).click();
    await expect(p.getByText('Sipariş bütçeyi aşıyor; gerekçe yazın.')).toBeVisible();
    expect(giden).toEqual(['']);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
