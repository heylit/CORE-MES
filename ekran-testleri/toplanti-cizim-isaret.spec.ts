import { expect, tasmaOlc, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4129-3: toplantıda teknik resim üzerine işaret. Yönetici olmayan hesapla (planlama); toplantı ve çizim yanıtları yönlendirilir
// (yazma isteği sunucuya gitmez); veriler uydurmadır (ORN-). İşaret araçları ve değiştirme yalnız sunucunun izniyle görünür.
test.use({ hesap: 'ornek.planlama' });

const CIZIM_ISLEMLERI = ['sayfa.cizimler', 'belge-merkezi.oku'];
const SAAT = 3_600_000;

function bosPdf(): Buffer {
  const nesneler = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] >>'];
  let govde = '%PDF-1.4\n';
  const konumlar: number[] = [];
  nesneler.forEach((n, i) => { konumlar.push(govde.length); govde += `${String(i + 1)} 0 obj\n${n}\nendobj\n`; });
  const xref = govde.length;
  govde += `xref\n0 4\n0000000000 65535 f \n${konumlar.map((k) => `${String(k).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return Buffer.from(govde, 'latin1');
}

const toplanti = {
  gundemMaddeleri: [{ sira: 1, metin: 'ORN-Flanş toleransı', rfqMadde: null, rfq: null, yazabilir: false }],
  id: 77, baslik: 'ORN-Teknik gözden geçirme', tur: 'uretim', sablon: null,
  baslangic: new Date(Date.now() - SAAT / 4).toISOString(), bitis: new Date(Date.now() + SAAT).toISOString(),
  yer: null, durum: 'planlandi', iptalNedeni: null, duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' }, konuTuru: 'serbest', konu: null, ilgililer: [],
  katilimcilar: [], gundem: ['ORN-Flanş toleransı'], kararlar: [], notlar: [], aksiyonlar: [], izinler: { yaz: true, gorevAc: false }, surum: 1,
};
const cizim = {
  id: 5, gundemSira: 1, belgeId: 10, revizyonId: 100, ad: 'ORN-PRC-1042', revKodu: 'C', dosyaTuru: 'pdf', ekleyen: { id: 1, ad: 'ORN-Düzenleyen' },
  eklendi: '2026-12-02T06:30:00Z', yeniRevKodu: null, kopya: null,
};
const isaret = (degistirebilir: boolean) => ({
  id: 9, cizimId: 5, sayfa: 1, isaret: { tur: 'raptiye', x: 300, y: 200, renk: 'stop' }, not: 'ORN-Delik konumu kontrol edilecek',
  yazan: { id: 1, ad: 'ORN-Düzenleyen' }, yazildi: '2026-12-02T06:40:00Z', surum: 1, degistirebilir,
});

async function yonlendir(page: Page, yaz: boolean) {
  const yazmalar: string[] = [];
  const isaretler = { durum: 'tamam', isaretler: [isaret(yaz)], raptiyeler3B: [], izinler: { yaz } };
  await page.route('**/api/toplantilar/77**', (r) => {
    const yol = new URL(r.request().url()).pathname.replace('/api', '');
    if (r.request().method() === 'POST') { yazmalar.push(yol); return r.fulfill({ json: isaretler }); }
    if (yol === '/toplantilar/77') return r.fulfill({ json: toplanti });
    if (yol === '/toplantilar/77/cizimler') return r.fulfill({ json: { durum: 'tamam', cizimler: [cizim], izinler: { ekle: false, kopyaYaz: false }, kopyaKendiliginden: false } });
    if (yol === '/toplantilar/77/cizimler/5/isaretler') return r.fulfill({ json: isaretler });
    return r.fulfill({ status: 404, json: { kod: 'BULUNAMADI', mesaj: 'ORN yok' } });
  });
  await page.route('**/api/cizimler/10/revizyonlar/100/dosya', (r) => r.fulfill({ body: bosPdf(), contentType: 'application/pdf' }));
  return yazmalar;
}

test.beforeEach(async ({ page }) => {
  const ben = await (await page.request.get('/api/oturum')).json() as { kullanici: { islemler: string[] } };
  expect(ben.kullanici.islemler.some((i) => CIZIM_ISLEMLERI.includes(i)), 'ön koşul: planlama Çizim Merkezi okur').toBe(true);
});

test('yazma izni yoksa işaret ve not görünür; araç çubuğu, değiştir ve sil yoktur', async ({ page }) => {
  const yazmalar = await yonlendir(page, false);
  await page.goto('/toplantilar/77');
  await expect(page.getByRole('img', { name: 'İşaretler: 1' })).toBeVisible();
  await expect(page.getByText('ORN-Delik konumu kontrol edilecek').first()).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'İşaret araçları' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /notunu değiştir|işaretini sil/ })).toHaveCount(0);
  expect(yazmalar).toEqual([]);
});

test('yazma izniyle raptiye konur, not sorulur; 360 genişlikte taşma yok', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const yazmalar = await yonlendir(page, true);
  await page.goto('/toplantilar/77');
  await page.getByRole('button', { name: 'Raptiye', exact: true }).click();
  const katman = page.getByRole('img', { name: 'İşaretler: 1' });
  const kutu = await katman.boundingBox();
  expect(kutu).not.toBeNull();
  await katman.click({ position: { x: (kutu?.width ?? 100) * 0.3, y: (kutu?.height ?? 100) * 0.6 } });
  const pencere = page.getByRole('dialog', { name: 'Raptiye notu' });
  await pencere.getByRole('textbox', { name: 'Not' }).fill('ORN-Pah ölçüsü');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect.poll(() => yazmalar).toEqual(['/toplantilar/77/cizimler/5/isaretler']);
});
