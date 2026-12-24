import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4348 A4: Okut'ta refakat kartı okutulunca başlık kâğıttaki gibi parçanın adıdır; altında kartın etiketi ve adedi, hammadde ve lot.
// Örnek veride kart yoktur; okutma cevabı ve emir sahte yanıttır (ORN-). Başlık 360, 768 ve 1280'de taşmadan görünür.
test.use({ hesap: 'ornek.depo' });

const KART = {
  id: 9101, qr: 'RP:9101', etiket: 'ORN-UE-000077-P2', uretimEmriId: 9077, emirNo: 'ORN-UE-000077', sira: 2, malzemeId: 4, malzemeKod: 'HM-ORN-00001',
  malzemeAd: 'ORNEK Yuvarlak çubuk Ø50', birim: 'kg', partiId: 1, lotNo: 'LT-000001', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null,
  lotaBaglanmaZamani: null, verilen: '0', adet: 18, durum: 'acik', surum: 1, kayitZamani: '2026-12-09T10:00:00+03:00', ust: null, birlestigi: null, birlesmeZamani: null,
};
const COZ = {
  tur: 'malzeme', malzeme: { id: 4, kod: 'HM-ORN-00001', ad: 'ORNEK Yuvarlak çubuk Ø50', birim: 'kg', tur: 'hammadde' },
  parti: { id: 1, etiket: 'ORN-UE-000077-P2', uretimEmriId: null }, yerler: [], digerIstasyonlar: [], refakat: KART, gelenler: [], kartSatirlari: [], anaEylem: null,
};
const EMIR = {
  emir: {
    id: 9077, emirNo: 'ORN-UE-000077', parcaNo: 'ORN-P-77', parcaAd: 'ORNEK Flanşlı burç', adet: 30, istasyon: { id: 1, ad: 'Örnek tezgâh' }, durum: 'uretimde',
    acan: { id: 1, ad: 'Örnek' }, acilma: '2026-12-09T09:00:00+03:00', baslama: null, bitis: null,
  },
  kayitlar: [], adimlar: [], ilerleme: null,
};

// 4404 D6: kartın teslim zinciri (Malzeme akışı); uzun yer adı ve fark satırı dar ekranda da taşmamalı.
const ucu = (konumId: number, kod: string, ad: string, istasyonId: number | null) => ({ konumId, kod, ad, istasyonId });
const teslim = (id: number, kaynak: ReturnType<typeof ucu>, hedef: ReturnType<typeof ucu>, x: Record<string, unknown>) => ({
  id, no: `TS-${String(id).padStart(6, '0')}`, malzemeId: 4, malzemeAd: 'ORNEK Yuvarlak çubuk Ø50', miktar: '18', partiId: 1, statuId: null, kaliteDurumu: 'serbest', kaynak, hedef,
  uretimEmriId: 9077, istekId: null, aciklama: null, durum: 'teslim', alinan: '18', redNedeni: null, gonderenAd: 'Örnek Depocu', kapatanAd: 'Örnek Operatör 1', aliciAd: 'Örnek Operatör 1',
  gonderim: '2026-12-09T10:00:00+03:00', kapanis: '2026-12-09T10:05:00+03:00', surum: 2, ...x,
});
const DEPO = ucu(21, 'ORN-ZEMIN-2', 'Depo zemini 2', null);
const TORNA = ucu(11, 'IST-1', 'Örnek Torna 1 uzun istasyon adı', 1);
const FREZE = ucu(13, 'IST-3', 'Örnek Freze 1', 3);
const AKIS = {
  teslimler: [
    teslim(117, DEPO, TORNA, {}),
    teslim(124, TORNA, FREZE, { alinan: '17', gonderenAd: 'Örnek Operatör 1', aliciAd: 'Örnek Operatör 2' }),
    teslim(131, FREZE, DEPO, { durum: 'yolda', alinan: null, aliciAd: null, kapatanAd: null, kapanis: null, gonderenAd: 'Örnek Operatör 2' }),
  ],
  ortakIdler: [], sinirda: false,
};

async function kartiOkut(page: Page, emir: () => { status: number; json: unknown }): Promise<void> {
  await page.route('**/api/stok/teslim-kutusu/kod-coz?**', (r) => r.fulfill({ json: COZ }));
  await page.route('**/api/stok/refakat-partileri/9101/akis', (r) => r.fulfill({ json: AKIS }));
  await page.route('**/api/uretim-emirleri/9077', (r) => r.fulfill(emir()));
  await page.getByRole('button', { name: 'Okut', exact: true }).first().click();
  // 4868: depocunun paneli Götürülecek ile açılır; kartın bilgisi "Diğer"deki okuyucudadır.
  await page.getByRole('dialog', { name: 'Götürülecek' }).getByRole('button', { name: /^Diğer/ }).click();
  await page.waitForTimeout(500);
  await page.keyboard.type('RP:9101', { delay: 5 });
  await page.keyboard.press('Enter');
}

test('4348 A4: okutulan kartın başlığı parça adı; altında kart etiketi ve adedi, hammadde ve lot; taşma yok', async ({ page, ag, ac }) => {
  await ac('/stok');
  await kartiOkut(page, () => ({ status: 200, json: EMIR }));
  const bas = page.locator('.tc-stok-okut-sonuc-bas').first();
  await expect(bas.locator('strong')).toHaveText('ORNEK Flanşlı burç');
  await expect(bas.getByText('ORN-UE-000077-P2 · kart 18 adet')).toBeVisible();
  await expect(bas.getByText('Hammadde: ORNEK Yuvarlak çubuk Ø50 · Lot LT-000001')).toBeVisible();
  // Başlık kapat düğmesinin altına girmez; sayfa yana taşmaz.
  const kapat = await bas.getByRole('button', { name: 'Okutma sonucunu kapat' }).boundingBox();
  const baslik = await bas.locator('strong').boundingBox();
  expect(kapat && baslik && (baslik.x + baslik.width <= kapat.x || baslik.y + baslik.height <= kapat.y || baslik.y >= kapat.y + kapat.height)).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('4348 A4: emri okuyamayan kişide başlık kartın etiketidir', async ({ page, ag, ac }) => {
  await ac('/stok');
  await kartiOkut(page, () => ({ status: 403, json: { kod: 'YETKI_YOK', mesaj: 'Yetkiniz yok.' } }));
  const bas = page.locator('.tc-stok-okut-sonuc-bas').first();
  await expect(bas.getByText('Hammadde: ORNEK Yuvarlak çubuk Ø50 · Lot LT-000001')).toBeVisible();
  await expect(bas.locator('strong')).toHaveText('ORN-UE-000077-P2');
  // Beklenen yalnız emrin 403'üdür; tarayıcı onu konsola da yazar.
  const beklenen = (h: string) => h === '403 GET /api/uretim-emirleri/9077' || h === 'konsol: Failed to load resource: the server responded with a status of 403 (Forbidden)';
  expect(ag.hatalar.filter((h) => !beklenen(h))).toEqual([]);
});

test('4404 D6: eski kart okutulunca Malzeme akışı teslim zincirini sırayla gösterir; fark ve yolda satırı; taşma yok', async ({ page, ag, ac }) => {
  await ac('/stok');
  await kartiOkut(page, () => ({ status: 200, json: EMIR }));
  const zincir = page.getByRole('list', { name: 'Teslim zinciri' });
  await expect(zincir.getByRole('listitem')).toHaveCount(3);
  await expect(zincir.getByRole('listitem').nth(0)).toContainText('TS-000117 · Depo zemini 2 → Örnek Torna 1 uzun istasyon adı');
  await expect(zincir.getByRole('listitem').nth(1)).toContainText('Alındı 17 · fark −1');
  await expect(zincir.getByRole('listitem').nth(2)).toContainText('Yolda · Örnek Operatör 2');
  // Satır kendi kutusundan taşmaz (adet sütunu sağda kalır), sayfa yana taşmaz.
  for (const li of await zincir.getByRole('listitem').all()) {
    expect(await li.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
