import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 3915: sayı kartındaki tutar ("₺65.200") ortadan iki satıra bölünmez ve kartından taşmaz.
async function sayiKartlariBolunmez(page: Page): Promise<void> {
  const olcu = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tc-sayi-deger[data-sayisal]')].filter((d) => d.offsetParent !== null).map((d) => ({
    metin: d.textContent,
    satir: Math.round(d.getBoundingClientRect().height / parseFloat(getComputedStyle(d).fontSize)),
    tasma: Math.max(d.scrollWidth - d.clientWidth, Math.round(d.getBoundingClientRect().right - (d.closest('.tc-sayi-karti')?.getBoundingClientRect().right ?? Infinity))),
  })));
  for (const o of olcu) {
    expect(o.satir, `${o.metin ?? ''} tek satır`).toBeLessThanOrEqual(1);
    expect(o.tasma, `${o.metin ?? ''} kartın içinde`).toBeLessThanOrEqual(0);
  }
}

// Finans ekranı (1392 a): menünün kökünde ve her ikinci menü maddesinin adresinde açılır; yeni ekran kapısı yoktur.
test.describe('F0 iskelet', () => {
  test('yönetici açar: başlık, sekmeler ve Kayıt gir; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/finans');
    const ekran = page.locator('.tc-fy');
    await expect(ekran.getByRole('heading', { name: 'Pano', level: 2 })).toBeVisible();
    const sekmeler = page.getByRole('tablist', { name: 'Finans bölümleri' });
    await expect(sekmeler).toBeVisible();
    await expect(ekran.getByRole('button', { name: 'Kayıt gir' })).toBeEnabled({ timeout: 15_000 });
    // Kaydıran kutuda şerit büzülmez: sekmeler dokunma yüksekliğinde kalır.
    expect((await sekmeler.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('Kayıt gir olay seçiciyi açar; olay seçilince form gelir, yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans');
    await page.locator('.tc-fy').getByRole('button', { name: 'Kayıt gir' }).click();
    const secici = page.getByRole('dialog', { name: 'Ne oldu?' });
    await expect(secici.getByRole('group', { name: 'Ne oldu?' })).toBeVisible();
    await secici.getByRole('button', { name: /Satış yaptım/ }).click();
    const form = page.getByRole('dialog', { name: 'Satış yaptım' });
    await expect(form.getByRole('form', { name: 'Satış yaptım' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await form.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(form).toBeHidden();
    // Günlük skoru sunucu yazar (1456 b); form vazgeçilince yazma gitmez.
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('kapı yok', () => {
    test.use({ hesap: 'ornek.muhasebe' });
    test('yönetici olmayan da açar; deneme adresi aynı bölüme yönlenir; çerçeve yoktur', async ({ page, ag, ac }) => {
      await ac('/finans/yeni/kayitlar');
      await expect(page).toHaveURL(/\/finans\/kayitlar$/);
      await expect(page.locator('.tc-fy').getByRole('heading', { name: 'Kayıtlar', level: 2 })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('Bu ekran hazırlanıyor')).toHaveCount(0);
      await expect(page.locator('iframe')).toHaveCount(0);
      expect(ag.hatalar).toEqual([]);
    });
  });
});

test.describe('F4 ana sayfa ve ayarlar', () => {
  // Günlük skoru sunucu yazar (1456 b); ekranın kendi işlemleri yazma göndermez.
  const yazmalar = (y: readonly string[]) => y;

  test('ana sayfa: dört sayı, yapılacaklar, nakit ve finansal durum; yatay taşma yok, yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans');
    const ana = page.locator('.tc-fa');
    for (const b of ['Kasada ve bankada', 'Alacağım', 'Borcum', 'Aylık ortalama kâr']) await expect(ana.getByText(b, { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(ana.getByText('Yapılacaklar', { exact: true })).toBeVisible();
    await expect(ana.getByText('Nakit görünümü', { exact: true })).toBeVisible();
    await expect(ana.getByText('Finansal durum', { exact: true })).toBeVisible();
    await expect(ana.getByRole('group', { name: 'Hızlı kayıt' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await sayiKartlariBolunmez(page);
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('hızlı "Tahsilat" kayıt formunu açar; vazgeçince yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans');
    await page.locator('.tc-fa').getByRole('group', { name: 'Hızlı kayıt' }).getByRole('button', { name: 'Tahsilat' }).click();
    const form = page.getByRole('dialog', { name: 'Müşteriden para geldi' });
    await expect(form).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await form.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(form).toBeHidden();
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('ayarlar: on sekmenin (3972 a: Onay eşikleri dahil) her biri açılır, yatay taşma yok, yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans/ayarlar');
    const serit = page.getByRole('tablist', { name: 'Ayar bölümleri' });
    await expect(serit).toBeVisible({ timeout: 15_000 });
    const sekmeler = serit.getByRole('tab');
    await expect(sekmeler).toHaveCount(10);
    for (let i = 0; i < 10; i++) {
      await sekmeler.nth(i).click();
      await expect(sekmeler.nth(i)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('.tc-fa-ayar-govde > *').first()).toBeVisible();
      expect((await tasmaOlc(page)).belge, await sekmeler.nth(i).innerText()).toBeLessThanOrEqual(0);
    }
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('yeni hesap formu açılır ve kapanır; yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans/ayarlar?sekme=hesaplar');
    await page.getByRole('button', { name: 'Yeni hesap' }).click();
    const form = page.getByRole('dialog', { name: 'Yeni hesap' });
    await expect(form).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await form.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(form).toBeHidden();
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('F3 raporlar', () => {
  test('beş rapor açılır: başlık, içerik, yatay taşma yok, hata ve yazma yok', async ({ page, ag, ac }) => {
    const ekran = page.locator('.tc-fy');
    for (const [yol, baslik, icerik] of [
      ['durum', 'Durum ve öneriler', page.getByRole('region', { name: 'Öneriler', exact: true })],
      ['gelir-tablosu', 'Gelir tablosu', page.getByRole('table', { name: 'Gelir tablosu' })],
      ['karar-araclari', 'Karar araçları', page.getByLabel('Aylık sabit gider')],
      ['ay-sonu', 'Ay sonu kapanışı', page.getByRole('checkbox').first()],
      ['tahminler', 'Tahminler ve doğruluk', page.getByRole('heading', { name: 'Teknik ayrıntılar' })],
    ] as const) {
      await ac(`/finans/${yol}`);
      await expect(ekran.getByRole('heading', { name: baslik, level: 2 })).toBeVisible();
      await expect(icerik).toBeVisible({ timeout: 15_000 });
      expect((await tasmaOlc(page)).belge, yol).toBeLessThanOrEqual(0);
    }
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('ay kilidi, yönetici olmayan', () => {
    test.use({ hesap: 'ornek.muhasebe' });
    // Kilit listesi sahte cevaptır: gerçek kilit, aynı veritabanındaki öteki testlerin geçen aya yazmasını durdurur.
    test('muhasebe kilitli ayı görür ama açamaz; açık ayda gerekçesiz kilitleyemez', async ({ page, ag, ac }) => {
      await page.clock.setFixedTime('2026-10-23T09:00:00+03:00');
      await page.route('**/api/finans/donem-kilitleri', (r) => r.fulfill({ json: {
        bugun: '2026-10-23', kilitliDonemler: ['2026-08'], gecmis: [{ id: 1, donem: '2026-08', islem: 'kilitle', neden: 'ORN gerekçe', kisiId: 1, kisiAdi: 'ORN Kişi', zaman: '2026-09-05T06:20:00.000Z' }],
      } }));
      await ac('/finans/ay-sonu');
      const aylar = page.getByRole('group', { name: 'Kapanış ayı' }).getByRole('button');
      await aylar.nth(2).click();
      await expect(page.getByText('Ağustos 2026 kilitli')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('Düzeltme gerekirse ayı yönetici açar.')).toBeVisible();
      await expect(page.getByText(/Gerekçe: ORN gerekçe/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ayı aç' })).toHaveCount(0);
      await expect(page.getByRole('checkbox').first()).toBeDisabled();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

      await aylar.nth(1).click();
      await page.getByRole('button', { name: 'Ayı kilitle' }).click();
      const pencere = page.getByRole('dialog');
      await expect(pencere.getByText(/madde tamamlanmadı/)).toBeVisible();
      await pencere.getByRole('button', { name: 'Ayı kilitle' }).click();
      await expect(pencere.getByText('Gerekçe en az 3 karakter.')).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await pencere.getByRole('button', { name: 'Vazgeç' }).click();
      await expect(pencere).toBeHidden();
      expect(ag.yazmalar).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  });

  test('ana akış: süzgeç, dönem, hesap makinesi ve "Nasıl hesaplandı?" yazmadan çalışır', async ({ page, ag, ac }) => {
    await ac('/finans/gelir-tablosu');
    const tablo = page.getByRole('table', { name: 'Gelir tablosu' });
    await expect(tablo.getByRole('columnheader')).toHaveCount(8, { timeout: 15_000 });
    await page.getByRole('button', { name: '12 ay' }).click();
    await expect(tablo.getByRole('columnheader')).toHaveCount(14);

    await ac('/finans/karar-araclari');
    // Alanlar boş açılır; sonuç yalnız bütün alanlar yazılınca çıkar.
    await expect(page.getByText('Aylık sabit gideri yazın.')).toBeVisible();
    await expect(page.getByText('Başabaş adedi')).toHaveCount(0);
    for (const [alan, deger] of [['Birim satış fiyatı', '1200'], ['Birim değişken maliyet', '780'], ['Aylık satış adedi', '2500'], ['Aylık sabit gider', '840000']] as const) {
      await page.getByLabel(alan).fill(deger);
      await page.getByLabel(alan).press('Enter');
    }
    await expect(page.getByText('2.000 adet')).toBeVisible();

    await ac('/finans/durum');
    const oneriler = page.getByRole('region', { name: 'Öneriler', exact: true });
    await expect(oneriler).toBeVisible({ timeout: 15_000 });
    await oneriler.getByRole('button', { name: /^Tümü/ }).click();
    const nasil = oneriler.getByRole('button', { name: 'Nasıl hesaplandı?' }).first();
    if (await nasil.count()) {
      await nasil.click();
      await expect(page.getByRole('heading', { name: 'Teknik ayrıntılar' })).toBeVisible({ timeout: 15_000 });
      await expect(page).toHaveURL(/\/finans\/tahminler#m-/);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

// F1: Kayıtlar ve Firmalar. Veriden bağımsız: ekran açılır, süzgeç ve liste gelir, yatay taşma yok, yazma gitmez.
// Genişlikler (360, 768, 1280) yapılandırmadaki projelerdendir.
test.describe('F1 kayıtlar ve firmalar', () => {
  test("Kayıtlar: süzgeç, arama ve Excel'e aktar; taşma yok", async ({ page, ag, ac }) => {
    await ac('/finans/kayitlar');
    const ekran = page.locator('.tc-fy');
    const suzgec = ekran.getByRole('group', { name: 'Kayıt süzgeci' });
    await expect(suzgec).toBeVisible({ timeout: 15_000 });
    await expect(ekran.getByLabel('Kayıtlarda ara')).toBeVisible();
    await expect(ekran.getByRole('button', { name: "Excel'e aktar" })).toBeVisible();
    // 5584: tutar ve durum tablette yana kaydırmadan okunur; veri yoksa tablo da yoktur.
    const tablo = ekran.getByRole('table', { name: 'Kayıtlar' });
    if ((page.viewportSize()?.width ?? 0) >= 768 && await tablo.isVisible()) {
      const [durum, kap] = await tablo.evaluate((t) => [t.querySelectorAll('th')[3]!.getBoundingClientRect().right, t.parentElement!.getBoundingClientRect().right]);
      expect(durum).toBeLessThanOrEqual(kap!);
    }
    await suzgec.getByRole('button', { name: /^Geciken/ }).click();
    await expect(suzgec.getByRole('button', { name: /^Geciken/ })).toHaveAttribute('aria-pressed', 'true');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('Firmalar: liste, süzgeç ve firma kartı; taşma yok', async ({ page, ag, ac }) => {
    await ac('/finans/firmalar');
    const ekran = page.locator('.tc-fy');
    const tur = ekran.getByRole('group', { name: 'Firma türü' });
    await expect(tur).toBeVisible({ timeout: 15_000 });
    await tur.getByRole('button', { name: 'Tümü' }).click();
    await expect(ekran.getByRole('button', { name: "Müşteriler ve Tedarikçiler'de ekle" })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    const satir = ekran.getByRole('table', { name: 'Firmalar' }).getByRole('row').nth(1);
    if (await satir.isVisible()) {
      await satir.click();
      await expect(ekran.getByRole('heading', { name: 'Kimlik' })).toBeVisible();
      await expect(ekran.getByRole('button', { name: 'Düzenle', exact: true })).toHaveCount(0);
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await sayiKartlariBolunmez(page);
      await ekran.getByRole('button', { name: 'Firmalar', exact: true }).click();
      await expect(tur).toBeVisible();
    }
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  // Firma kartının ana yeri Müşteriler ve Tedarikçiler'dir (3002 a); Finans'ta form açılmaz, düğme oraya götürür.
  test('Firmalar: ekle düğmesi Müşteriler ve Tedarikçiler\'de yeni firma formunu açar, yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans/firmalar');
    await page.locator('.tc-fy').getByRole('button', { name: "Müşteriler ve Tedarikçiler'de ekle" }).click();
    await expect(page).toHaveURL(/\/musteri-tedarikci(\?|$)/);
    const form = page.getByRole('dialog', { name: 'Yeni firma' });
    await expect(form.getByLabel('Vergi no')).toBeVisible({ timeout: 15_000 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await form.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(form).toBeHidden();
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('F2 çek ve senet, nakit planı, bütçe, vergi', () => {
  const BOLUMLER = [
    { yol: 'cekler', baslik: 'Çek ve senet', ozet: 'Çek özeti', kart: 'Takipteki çek ve senetler' },
    { yol: 'nakit', baslik: 'Nakit planı', ozet: 'Nakit riski', kart: 'Siparişten beklenen ödemeler' },
    { yol: 'butce', baslik: 'Bütçe', ozet: 'Bütçe özeti', kart: 'Görsel karşılaştırma' },
    { yol: 'vergi', baslik: 'Vergi takvimi', ozet: 'KDV özeti', kart: 'KDV dönem tablosu' },
  ] as const;
  // Günlük skoru sunucu yazar (1456 b); bölümler yazma göndermez.
  const bolumYazmalari = (yazmalar: readonly string[]) => yazmalar;
  for (const b of BOLUMLER) {
    test(`${b.baslik}: özet, kartlar ve grafik açılır; yatay taşma ve yazma yok`, async ({ page, ag, ac }) => {
      await ac(`/finans/${b.yol}`);
      const ekran = page.locator('.tc-fy');
      await expect(ekran.getByRole('heading', { name: b.baslik, level: 2, exact: true })).toBeVisible();
      await expect(ekran.getByLabel(b.ozet)).toBeVisible({ timeout: 15_000 });
      await expect(ekran.getByRole('heading', { name: b.kart })).toBeVisible();
      if (b.yol !== 'nakit') await expect(ekran.locator('.tc-fc-grafik canvas').first()).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(bolumYazmalari(ag.yazmalar)).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  }

  test('Nakit planı: hafta hafta plana geçer, varsayım değişince yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans/nakit');
    const ekran = page.locator('.tc-fy');
    await ekran.getByRole('button', { name: 'Hafta hafta plan' }).click();
    await expect(ekran.getByRole('heading', { name: 'Varsayımlar' }).or(ekran.getByText('Tahmin için kayıt gerekiyor.'))).toBeVisible();
    if (await ekran.getByRole('heading', { name: 'Varsayımlar' }).isVisible()) {
      await ekran.getByRole('slider', { name: /Tahsilat gecikmesi/ }).fill('30');
      await expect(ekran.getByText(/Tahsilat gecikmesi: 30 gün/)).toBeVisible();
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(bolumYazmalari(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('Çek ve senet: Durum güncelle olay çekmecesini açar, Vazgeç ile kapanır; yazma gitmez', async ({ page, ag, ac }) => {
    await ac('/finans/cekler');
    const ekran = page.locator('.tc-fy');
    await ekran.getByRole('button', { name: 'Durum güncelle' }).click();
    const pencere = page.getByRole('dialog', { name: 'Çekin durumu değişti' });
    await expect(pencere).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(pencere).toBeHidden();
    const duzenle = ekran.getByRole('button', { name: /çekini düzenle/ }).first();
    if (await duzenle.isVisible()) {
      await duzenle.click();
      const form = page.getByRole('dialog', { name: 'Çek / senedi düzenle' });
      await expect(form.getByLabel('Vade')).toBeVisible();
      await form.getByRole('button', { name: 'Vazgeç' }).click();
      await expect(form).toBeHidden();
    }
    expect(bolumYazmalari(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

// 3971: ikinci kişi onayı sekmesi. Karar düğmesi yalnız finans.onay'da (müdür, genel müdür); muhasebe talebi açar ve uygular.
test.describe('3971 onaylar', () => {
  test('yönetici açar: başlık ve onay talepleri kartı; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/finans/onaylar');
    const ekran = page.locator('.tc-fy');
    await expect(ekran.getByRole('heading', { name: 'Onaylar', level: 2 })).toBeVisible({ timeout: 15_000 });
    await expect(ekran.getByRole('heading', { name: 'Onay talepleri' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('onay yetkisi yok', () => {
    test.use({ hesap: 'ornek.muhasebe' });
    test('muhasebe sekmeyi görür; Onayla ve Reddet düğmesi yoktur', async ({ page, ag, ac }) => {
      await ac('/finans/onaylar');
      const ekran = page.locator('.tc-fy');
      await expect(ekran.getByRole('heading', { name: 'Onay talepleri' })).toBeVisible({ timeout: 15_000 });
      await expect(ekran.getByRole('button', { name: /talebini (onayla|reddet)$/ })).toHaveCount(0);
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
    });
  });
});

// 3972 a: onay eşikleri Ayarlar'da; yazma yalnız finans.onay-ayar (yönetici), muhasebe salt okur.
test.describe('3972 onay eşikleri', () => {
  test('yönetici eşik formunu ve Kaydet düğmesini görür; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/finans/ayarlar?sekme=onay');
    const form = page.getByRole('form', { name: 'Onay eşikleri' });
    await expect(form).toBeVisible({ timeout: 15_000 });
    await expect(form.getByRole('button', { name: 'Kaydet' })).toBeVisible();
    await expect(form.getByLabel('Ödeme eşiği (TL)')).toBeEditable();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar.filter((y) => y.includes('onay-ayari'))).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('eşik yetkisi yok', () => {
    test.use({ hesap: 'ornek.muhasebe' });
    test('muhasebe eşikleri salt okur; Kaydet yoktur', async ({ page, ag, ac }) => {
      await ac('/finans/ayarlar?sekme=onay');
      const form = page.getByRole('form', { name: 'Onay eşikleri' });
      await expect(form).toBeVisible({ timeout: 15_000 });
      await expect(form.getByRole('button', { name: 'Kaydet' })).toHaveCount(0);
      await expect(form.getByLabel('Ödeme eşiği (TL)')).not.toBeEditable();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
    });
  });
});
