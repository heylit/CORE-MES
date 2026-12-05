import { randomUUID } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Ön rota operasyon sırası hücre içinde (4208 A): Excel'den yapıştırılan satırlar önce kontrol penceresinden geçer (2 a), hücreye
// basınca yazılır, Tab sağdaki hücreye geçer; Kaydet parçanın kaydını yazar, yenilemeden sonra durur. Okuyucuda tablo salt okunur.

interface Tip { id: number; kod: string; ad: string; grup: string }

async function talasliTip(page: Page): Promise<Tip> {
  const c = await page.request.get(`${ADRES}/api/proses/on-rota-secenekleri`);
  expect(c.ok(), await c.text()).toBe(true);
  const tip = ((await c.json()) as { operasyonTipleri: Tip[] }).operasyonTipleri.find((t) => t.grup === 'TAL');
  if (tip === undefined) throw new Error('Örnek veride talaşlı operasyon tipi yok.');
  return tip;
}

test.describe('ön rota yazan', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('yapıştır, hücrede yaz, kaydet: hatalı satır eklenmez, Tab sağa geçer, kayıt yenilemeden sonra durur; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
    const telefon = (page.viewportSize()?.width ?? 0) < 768;
    const tip = await talasliTip(page);
    const c = await page.request.post(`${ADRES}/api/proses/on-rotalar/ekle`, {
      headers: { 'istek-kimligi': randomUUID() },
      data: { tanim: `ORN-Op ${bilgi.project.name} ${randomUUID().slice(0, 6)}`, malzemeNo: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null,
        balonNo: null, miktar: null, teminTipi: 'uretim', sertifikalar: [], notlar: null, operasyonlar: [] },
    });
    expect(c.ok(), await c.text()).toBe(true);
    const { id } = (await c.json()) as { id: number };
    await ac(`/proses/on-rota?id=${String(id)}`);
    const bolum = page.getByRole('region', { name: /operasyon sırası$/ });
    await bolum.getByRole('button', { name: "Excel'den yapıştır" }).click();
    const d = page.getByRole('dialog', { name: "Excel'den yapıştır" });
    await d.getByLabel("Excel'den kopyaladığınız satırlar").fill(`OP\tOperasyon tipi\tTanım\tAyar\tBirim\n10\t${tip.kod}\tORN kaba işleme\t30\t8\n20\tORN-YOK\tORN bilinmeyen\t\t`);
    await expect(d.getByRole('status')).toContainText('2 satır, 5 sütun tanındı (başlıktan) · 1 satır hatalı, eklenmez');
    // Neden ayrı sütunda tam okunur (telefonda dahil): kesilmez, pencerenin içinde kalır (Arayüz bakışı D1).
    const neden = d.locator('.tc-dt-neden');
    await expect(neden).toHaveText('Operasyon tipi listede yok: ORN-YOK');
    expect(await neden.evaluate((e) => e.scrollWidth <= e.clientWidth), 'neden kesik').toBe(true);
    const kutu = await neden.boundingBox();
    expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'neden ekran dışında').toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    await d.getByRole('button', { name: '1 satırı ekle' }).click();
    await expect(d).toHaveCount(0);
    await expect(bolum.getByRole('button', { name: /^OP 20 / })).toHaveCount(0);
    await expect(bolum.getByRole('button', { name: /^OP 10 Operasyon tipi: / })).toContainText(tip.ad);

    await bolum.getByRole('button', { name: /^OP 10 Ayar \(dk\):/ }).click();
    await page.getByRole('textbox', { name: 'OP 10 Ayar (dk)' }).fill('35');
    await page.keyboard.press('Tab');
    const birim = page.getByRole('textbox', { name: 'OP 10 Birim (dk/adet)' });
    await expect(birim).toBeFocused();
    await birim.fill('7,5');
    await page.keyboard.press('Escape');
    await expect(bolum.getByRole('button', { name: /^OP 10 Birim \(dk\/adet\): 8/ })).toBeVisible();

    const istek = page.waitForRequest((r) => r.method() === 'POST' && new RegExp(`/api/proses/on-rotalar/${String(id)}/kaydet$`).test(r.url()));
    await bolum.getByRole('button', { name: 'Kaydet (1 değişiklik)' }).click();
    const govde = (await istek).postDataJSON() as { operasyonlar: { opNo: number; operasyonTipiId: number; ayarDk: number | null; birimDk: number | null }[] };
    expect(govde.operasyonlar).toEqual([expect.objectContaining({ opNo: 10, operasyonTipiId: tip.id, ayarDk: 35, birimDk: 8 })]);
    await expect(bolum.getByText(/kaydedilmemiş değişiklik var/)).toHaveCount(0);

    await page.reload();
    const yeni = page.getByRole('region', { name: /operasyon sırası$/ });
    await expect(yeni.getByRole('button', { name: /^OP 10 Ayar \(dk\): 35$/ })).toBeVisible();
    await expect(yeni.getByRole('button', { name: 'Kaydet', exact: true })).toBeDisabled();
    await yeni.getByRole('button', { name: /Yeni operasyon:/ }).click();
    await expect(page.getByRole('combobox', { name: 'OP 20 Operasyon tipi' })).toBeFocused();
    await page.keyboard.press('Escape');
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await yeni.screenshot({ path: bilgi.outputPath(`on-rota-operasyonlar${telefon ? '-telefon' : ''}.png`) });
    expect(ag.hatalar).toEqual([]);
  });
});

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
      await expect(page).toHaveURL(/\/proses\/on-rota$/);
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
