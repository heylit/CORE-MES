import { readFileSync } from 'node:fs';
import { expect, tasmaOlc, test } from './ortak.ts';

// Sorunlar (5110 D1): ekranda gerçekten düşen hata listeye tek satır olarak girer ve durumu her genişlikte değiştirilir.
test.use({ hesap: 'ornek.yonetici' });

test('sorunlar: ekranda düşen hata listeye girer, açılır, "Düzeltildi" ile kurulum bekler', async ({ page, ac }) => {
  // Kayıt en geç on saniyede yazılır. İleti rastgele harflerdir: aynı anda koşan genişliklerin satırları birleşmesin.
  test.setTimeout(120_000);
  const iz = Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
  await ac('/siparisler');
  // Kayıt isteği bitmeden sayfa değişirse istek kesilir ve satır hiç yazılmaz.
  const kayit = page.waitForResponse((c) => c.url().endsWith('/api/saglik/ekran-hatalari') && c.request().method() === 'POST');
  await page.evaluate((ad) => { setTimeout(() => { throw new Error(`ORN ${ad} düştü`); }, 0); }, iz);
  expect((await kayit).ok()).toBe(true);

  // Aynı başlıkta aynı anda koşan başka genişliğin satırı da olabilir: kendi satırı özgün hata metniyle bulunana dek liste yenilenir.
  const satirlar = page.getByText('Satış siparişleri ekranında hata: beklenmeyen hata').locator('visible=true');
  const pencere = page.getByRole('dialog', { name: /Satış siparişleri ekranında hata/ });
  await expect(async () => {
    await ac('/sistem/sorunlar');
    await page.getByPlaceholder('Ekran, uç ya da hata ara').fill('Satış siparişleri ekranında');
    await expect(satirlar.first()).toBeVisible({ timeout: 2_000 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    for (let i = 0; i < await satirlar.count(); i += 1) {
      await satirlar.nth(i).click({ timeout: 2_000 });
      await expect(pencere.getByText('Ne oldu')).toBeVisible({ timeout: 5_000 });
      if (await pencere.getByText(`ORN ${iz} düştü`).count() > 0) return;
      await page.keyboard.press('Escape');
      await expect(pencere).toBeHidden({ timeout: 2_000 });
    }
    throw new Error('kendi satırı henüz yazılmadı');
  }).toPass({ timeout: 60_000 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  await pencere.getByRole('button', { name: 'Geliştirme paketi' }).click();
  const paket = page.getByRole('dialog', { name: /^Geliştirme paketi S-/ });
  await expect(paket.getByText(/# Sorun S-/)).toBeVisible();
  await expect(paket.getByText(/## Önceki adımlar/)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const inen = page.waitForEvent('download');
  await paket.getByRole('button', { name: 'İndir' }).click();
  const dosya = readFileSync(await (await inen).path(), 'utf8');
  expect(dosya).toContain('Hata türü: Error');
  expect(dosya, 'hata metni işaretlenmedikçe dosyaya girmez').not.toContain(iz);
  await paket.getByRole('button', { name: 'Soruna dön' }).click();

  await pencere.getByRole('button', { name: 'Düzeltildi' }).click();
  await expect(pencere.getByLabel('Düzeltme numarası (varsa)')).toBeFocused();
  await expect(pencere.getByLabel('Düzeltme numarası (varsa)')).toBeInViewport();
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere.getByText('Kurulum bekliyor')).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Yeniden aç' })).toBeVisible();
});

test('açılmayan sayfalar (5203): sekme açılır, kaydın süresi yazar, sayfa yana taşmaz', async ({ page, ac }) => {
  await ac('/sistem/performans/acilmayan');
  await expect(page.getByRole('tab', { name: 'Açılmayan' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/Kayıt .*henüz kesin değil|Henüz açılış kaydı yok|Son 90 günde menüdeki/).first()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.mudur' });

  test('sorunlar: sağlık yetkisi olmayan kişi listeyi bağlantıyla da açamaz', async ({ page, ac }) => {
    await ac('/sistem/sorunlar?kayit=1');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('dialog', { name: /hata|takıldı|kapandı/ })).toHaveCount(0);
    for (const yol of ['/api/saglik/sorunlar', '/api/saglik/sorunlar/1']) expect((await page.request.get(yol)).status(), yol).toBe(403);
  });
});

test('testler: stok denetimi istenince koşar, sonucu yazılır, sayfa taşmaz', async ({ page, ac }) => {
  await ac('/sistem/testler');
  await expect(page.getByText(/Canlıda tıklayarak deneme yapılmaz/)).toBeVisible();
  await page.getByRole('button', { name: 'Şimdi denetle' }).click();
  // Öteki genişlikler aynı anda basar: yenisi koşar, beş dakika içindekinin sonucu gösterilir ya da sürdüğü söylenir.
  await expect(page.getByText(/Stok sayıları denetlendi\.|Beş dakika içinde denetlenmişti|Stok denetimi zaten sürüyor/).first()).toBeVisible();
  await expect(page.getByText(/Son denetim: /)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

test('performans: yavaşlayan uç listede farkıyla durur, satır ayrıntıyı açar, sayfa taşmaz', async ({ page, ac }) => {
  // Ölçü sunucuda dakikada bir yazılır; test o turu beklemez.
  const olcu = (sureMs: number, sayi = 90) => ({ sayi, sureMs, ortalamaMs: 60, sorguIstekBasina: 4, hata: 0, terk: null });
  const surum = (commit: string) => ({ commit, yayin: null, ilkOlcum: '2099-10-14T07:00:00.000Z', sonOlcum: '2099-10-14T08:00:00.000Z' });
  const yol = '/api/ornek-modul/uzun-adli-bir-kaynak/:id/alt-kaynaklar/ayrintili-ozet';
  await page.route('**/api/saglik/performans?*', (r) => r.fulfill({ json: {
    calisan: surum('abcdef1234'), onceki: surum('1234567890'), satirlar: [{ yontem: 'GET', yol, fark: 'yavas', bu: olcu(1900), onceki: olcu(900) }],
  } }));
  await page.route('**/api/saglik/performans/ayrinti?*', (r) => r.fulfill({ json: {
    gunler: Array.from({ length: 14 }, (_, i) => ({ gun: `2099-10-${String(i + 1).padStart(2, '0')}`, olcu: olcu(900 + i * 700) })), surumler: [{ ...surum('abcdef1234'), olcu: olcu(1900) }],
  } }));
  await ac('/sistem/performans/uclar');
  await page.getByText('2,1 kat yavaş').locator('visible=true').first().click();
  const pencere = page.getByRole('dialog');
  await expect(pencere.getByText('Son sürümler')).toBeVisible();
  await expect(pencere.locator('.tc-hiz-grafik svg')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
