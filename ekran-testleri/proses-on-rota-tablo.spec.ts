import { randomUUID } from 'node:crypto';
import type { Route } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Ön rota üst tablo (4208): parça satırı hücrede yazılır. Okuyucuda operasyon sırası salt okunur. Yazanın operasyon ve madde
// tablosu proses-on-rota-tek-tablo.spec.ts'te (4313 B).

test.describe('ön rota yazan, üst tablo', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('parça satırında ham malzeme hücrede yazılır, satır açılmaz; Kaydet yalnız değişen parçayı yazar; Excel\'e ver iki sayfalı dosya indirir', async ({ page, ag, ac }, bilgi) => {
    const telefon = (page.viewportSize()?.width ?? 0) < 768;
    const ad = `ORN-Parca uzun adli ornek on rota parcasi govde ${bilgi.project.name} ${randomUUID().slice(0, 6)}`;
    const c = await page.request.post(`${ADRES}/api/proses/on-rotalar/ekle`, {
      headers: { 'istek-kimligi': randomUUID() },
      data: { tanim: ad, malzemeNo: null, hamMalzeme: 'ORN-C45', hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null, teminTipi: 'uretim',
        sertifikalar: [], notlar: null, operasyonlar: [] },
    });
    expect(c.ok(), await c.text()).toBe(true);
    const { id } = (await c.json()) as { id: number };
    await ac('/proses/on-rota');
    const tablo = page.getByRole('table', { name: 'Ön rota matrisi' });
    await page.getByRole('searchbox', { name: 'Ön rota ara' }).fill(ad);
    if (telefon) {
      // Kart kipinde ham malzeme sütunu gizlidir; düzenleme ayrıntıdan (operasyon tablosu) ve formdan.
      await expect(tablo.getByRole('button', { name: `${ad} Ham malzeme: ORN-C45` })).toHaveCount(0);
      await expect(page.getByText('Telefonda parça alanları ayrıntıdaki Düzenle ile değiştirilir.')).toBeVisible();
      await expect(page.getByRole('button', { name: /^Kaydet/ })).toHaveCount(0);
    } else {
      // Parça adı solda sabit: hücreye girince tablo kaysa da satırın adı görünür (Arayüz bakışı D3).
      await expect(tablo.locator('th.tc-tablo-sabit-sol').first()).toHaveText(/^Parça/);
      await tablo.getByRole('button', { name: `${ad} Ham malzeme: ORN-C45` }).click();
      // Uzun ad sabit sütunda kırılır; düzenlenen giriş sabit sütunun altında kalmaz (Arayüz D5).
      const giris = page.getByRole('textbox', { name: `${ad} Ham malzeme` });
      const sabit = await tablo.locator('td.tc-tablo-sabit-sol', { hasText: ad }).boundingBox();
      const kutu = await giris.boundingBox();
      expect((kutu?.x ?? 0) + 1, 'giriş sabit sütunun altında').toBeGreaterThanOrEqual((sabit?.x ?? 0) + (sabit?.width ?? 0));
      await giris.fill('ORN-42CrMo4');
      await page.keyboard.press('Enter');
      // Enter satırı açmaz (adrese parça gelmez); arama adreste kalır.
      await expect(page).toHaveURL(/\/proses\/on-rota\?ara=[^&]+$/);
      const istek = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/proses\/on-rotalar\/\d+\/kaydet$/.test(r.url()));
      await page.getByRole('button', { name: 'Kaydet (1 parça)' }).click();
      const r = await istek;
      expect(r.url()).toContain(`/on-rotalar/${String(id)}/kaydet`);
      expect(r.postDataJSON()).toMatchObject({ hamMalzeme: 'ORN-42CrMo4', tanim: ad });
      await expect(tablo.getByRole('button', { name: `${ad} Ham malzeme: ORN-42CrMo4` })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Kaydet', exact: true })).toBeDisabled();
    }
    const indirme = page.waitForEvent('download');
    await page.getByRole('button', { name: "Excel'e ver" }).click();
    expect((await indirme).suggestedFilename()).toBe('on-rota.xlsx');
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('on-rota-matris.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
  });
});

// proses.oku var, proses.on-rota-yaz yok (ornek.kalite): operasyon sırası salt okunur tablo; hücre düğmesi, yapıştırma ve Kaydet yok.
// Kayıt uydurma cevapla verilir (okuyucu ön rota açamaz).
test.describe('ön rota okuyan', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('operasyon sırası düzenlenmez', async ({ page, ag, ac }) => {
    const ozet = { operasyon: 1, torna: 1, freze: 0, besEksen: 0, dis: { sayi: 0, islemler: [] }, isilIslem: [], yuzeyKaplama: [], yeniAparat: 0, yeniTakim: 0,
      yeniNc: null, olcumAleti: 0, bilinmiyor: 0, ayarDk: '30', birimDk: '8', sureEksik: 0, makineler: [], standartlar: [] };
    const kayit = { id: 9901, tanim: 'ORN okunan', malzeme: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, seviye: 0, balonNo: null, miktar: null,
      teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'taslak', surum: 1, guncelleme: '2026-11-30T05:00:00.000Z', guncelleyen: 'ORN', onay: null, onaylayan: null, ozet };
    const json = (r: Route, govde: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(govde) });
    await page.route(/\/api\/proses\/on-rotalar$/, (r) => json(r, { onRotalar: [kayit] }));
    await page.route(/\/api\/proses\/on-rotalar\/9901$/, (r) => json(r, { onRota: { ...kayit, operasyonlar: [
      { opNo: 10, sinif: 'torna', operasyonTipi: null, tanim: 'ORN kaba işleme', disIslem: null, disTur: null, standart: null, istasyon: null, makineler: [],
        aparat: null, takim: null, takimNotu: null, olcumAleti: null, ayarDk: '30', birimDk: '8', ncGerekir: false, onayliNc: null }] } }));
    await page.route(/\/api\/proses\/on-rotalar\/9901\/maddeler$/, (r) => json(r, { id: 9901, surum: 1, durum: 'taslak', maddeler: [] }));
    await ac('/proses/on-rota?id=9901');
    const ayrinti = page.getByRole('region', { name: 'ORN okunan ön rotası' });
    const tablo = ayrinti.getByRole('table', { name: 'Operasyon sırası' });
    await expect(tablo.getByText('ORN kaba işleme')).toBeVisible();
    await expect(tablo.getByRole('button')).toHaveCount(0);
    await expect(ayrinti.getByRole('button', { name: /operasyon:|^Kaydet|Excel'den yapıştır/ })).toHaveCount(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
