import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page, TestInfo } from '@playwright/test';
import { kmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { muayeneAyrintisiCevabi } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5526: kaynağında muayenenin randevusu ve kararı Kalite Merkezi'nde, tanımı rotadadır. Veriler uydurmadır (ORN-); hiçbir şey kaydedilmez.
// TMIV2_EKRAN_GORUNTU verilirse her ekranın çekimi oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
const cek = async (page: Page, bilgi: TestInfo, ad: string, yazi = 100): Promise<void> => {
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  const olcu = bilgi.project.name === 'g1280' ? `1280x${String(page.viewportSize()?.height ?? 800)}` : bilgi.project.name.replace('g', '');
  const yol = `${GORUNTU}/${olcu}${yazi === 100 ? '' : `-${String(yazi)}`}-${ad}`;
  await page.screenshot({ path: `${yol}.png` });
  if (olcu === '360') writeFileSync(`${yol}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
};
const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: ekran da aynı gerçek günü okur
const RAPOR = 'Muayene raporu';
const satir = {
  isEmriId: 91, uretimEmriId: 9, emirNo: 'ORN-UE-0526', opNo: 20, parcaNo: 'ORN-MM-0009', parcaAd: 'ORN Flanş', yer: 'bizde', yerAdi: 'ORN Kalite istasyonu', yapan: 'musteri', istenen: [RAPOR],
  toplam: 13, bekleyen: 8, kabul: 5, red: 0, kararSayisi: 1, bitti: false, bekletildi: false, planlanan: gun(5), haberTarihi: gun(-2), randevu: null,
};
const randevu = { sira: 1, hal: 'acik', cagri: gun(-3), an: `${gun(0)}T09:00:00.000Z`, gelecek: 'ORN Kontrol Kuruluşu', aciklama: null, yazan: 'ORN Kalite', zaman: '2026-12-01T08:00:00.000Z' };
const bekleyenler = kmGirisBekleyenCevabi.parse({ kayitlar: [], fason: [], kaynakta: [], muayeneler: [satir, { ...satir, isEmriId: 92, emirNo: 'ORN-UE-0527', randevu, bekleyen: 13, kabul: 0, kararSayisi: 0 }] });
const karar = { kararNo: 1, kabul: 5, red: 0, muayeneEden: 'ORN Kişi', kurulus: 'ORN Kontrol Kuruluşu', muayeneTarihi: gun(-1), aciklama: null, yazan: 'ORN Kalite', zaman: '2026-12-01T08:00:00.000Z', geriAlma: null, belgeler: [] };
const ayrinti = (id: number) => {
  const s = bekleyenler.muayeneler!.find((x) => x.isEmriId === id)!;
  return muayeneAyrintisiCevabi.parse({ satir: s, kararNo: s.kararSayisi + 1, belgeler: [], kararlar: s.kararSayisi === 0 ? [] : [karar], randevular: s.randevu === null ? [] : [s.randevu], nedenler: [{ kod: 'ORN-H', ad: 'ORN ölçü dışı' }] });
};

test.describe('5526 kaynağında muayene', () => {
  test.use({ hesap: 'ornek.yonetici' });
  for (const yazi of [100, 130]) test(`liste, randevu ve karar penceresi taşmaz; belge yokken kabul kapalı, ret açık (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: bekleyenler }));
    for (const id of [91, 92]) await page.route(`**/api/kaynakta-muayeneler/${String(id)}`, (r) => r.fulfill({ json: ayrinti(id) }));
    await ac('/kalite-merkezi/giris-kontrolu');
    await page.getByRole('button', { name: /^Kaynağında muayene/ }).click();
    const tablo = page.getByRole('table', { name: 'Kaynağında muayene' });
    await expect(tablo.getByText('ORN-UE-0526 · OP 20')).toBeVisible({ timeout: 20_000 });
    await ayrintilariAc(tablo);
    await expect(tablo.getByText('8 adet', { exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'liste', yazi);

    const pencere = page.getByRole('dialog');
    await tablo.getByRole('button', { name: 'Randevu yaz' }).click();
    await expect(pencere.getByLabel('Randevu günü')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'randevu', yazi);
    await page.keyboard.press('Escape');
    await expect(pencere).toHaveCount(0);

    await tablo.getByRole('button', { name: 'Karar ver' }).click();
    await pencere.getByRole('button', { name: 'Tamamı kabul (13)' }).click();
    const kaydet = pencere.getByRole('button', { name: 'Kararı yaz' });
    await expect(kaydet).toBeDisabled();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'karar', yazi);
    await pencere.getByLabel('Kabul', { exact: true }).fill('0');
    await pencere.getByLabel('Ret', { exact: true }).fill('2');
    await expect(pencere.getByLabel('Ret nedeni')).toBeVisible();
    await cek(page, bilgi, 'karar-ret', yazi);
  });

  test('rotada: muayene operasyonunda yer, yapan ve belgeler seçilir; firmada yalnız fasonun ardındadır', async ({ page, ag, ac }, bilgi) => {
    await page.clock.install();
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    const kutu = sema.locator('[data-hk]').nth(1);
    await expect(kutu).toBeVisible({ timeout: 15_000 });
    await kutu.click();
    const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
    await expect(panel).toBeVisible();
    // Sayfa saati durur: otomatik kayıt çalışmaz, rota değişmez.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5_000));
    await panel.getByRole('button', { name: 'Operasyon', exact: true }).click();
    await page.getByRole('combobox', { name: 'Operasyon ara' }).fill('KYM');
    await page.getByRole('option', { name: /KYM/ }).first().click();
    await expect(page.getByRole('combobox', { name: 'Operasyon ara' })).toHaveCount(0);
    const nerede = panel.locator('[data-parca="muayene-yeri"]');
    await nerede.getByRole('button', { name: 'Bizde' }).click();
    await panel.getByLabel('Muayeneyi kim yapar').selectOption('musteri');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await nerede.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
    await cek(page, bilgi, 'rota');
    expect(ag.hatalar).toEqual([]);
  });

  test('operasyon tipinde işaret görünür', async ({ page, ac }, bilgi) => {
    await ac('/istasyonlar/operasyon-tipleri');
    const tablo = page.getByRole('table', { name: 'Operasyon tipleri' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await tablo.getByText('KYM', { exact: true }).first().click();
    const pencere = page.getByRole('dialog');
    await expect(pencere.getByLabel('Kaynağında muayene')).toBeChecked();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'operasyon-tipi');
  });
});
