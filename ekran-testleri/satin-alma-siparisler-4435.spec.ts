import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4435: Siparişler tek liste (Termin takibi ve Teslim performansı sekmeleri yok), her bilgi kendi sütununda; sipariş içinde tek ana düğme,
// öteki işlemler "Diğer işlemler" altında. Açılış cevabı sentetiktir (ORN-) ve sözleşmeye karşı doğrulanır; yazma uçları çağrılmaz.
test.use({ hesap: 'ornek.satinalma' });
const acilis = () => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
});

test.describe('4435 Siparişler tek liste', () => {
  test('sekme yok; sütunlar sırayla, her bilgi ayrı; eski Termin takibi ve Teslim performansı adresleri listeyi açar; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    for (const adres of ['/satin-alma/siparisler', '/satin-alma/tedarik-terminleri', '/satin-alma/siparisler?bolum=performans']) {
      await ac(adres);
      await expect(page.getByRole('combobox', { name: 'Durum' })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('SP-ORN-0105', { exact: true }).first()).toBeVisible();
      await expect(page.getByRole('tab', { name: /Termin takibi|Teslim performansı/ })).toHaveCount(0);
    }
    // Telefonda kayıt kartı başlık satırı çizmez; başlık sırası tablo kipinde ölçülür.
    if (page.viewportSize()!.width >= 768) {
      const basliklar = (await page.locator('thead th').allTextContents()).map((t) => t.trim()).filter(Boolean);
      const sira = ['Sipariş no', 'Durum', 'Tedarikçi', 'Talep', 'Konu', 'Beklenen teslim', 'Termin', 'Gelen / sipariş', 'Tutar', 'Logo', 'PDF', 'Sipariş tarihi', 'Kalan', 'RFQ no'];
      expect(basliklar.filter((b) => sira.some((s) => b.startsWith(s)))).toEqual(sira.map((s) => expect.stringMatching(new RegExp(`^${s.replace('/', '\\/')}`))));
    }
    const satir = page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first();
    await expect(satir.locator('td[data-baslik="Durum"] .tc-rozet')).toHaveCount(1);
    await expect(satir.locator('td[data-baslik="Talep"]')).toHaveText('ST-ORN-0205');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('sipariş sayfası: başlıkta tek ana düğme; düzenle panelinde Diğer işlemler açılınca beş işlem görünür; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: { siparisler: [] } }));
    await ac('/satin-alma/siparisler');
    await page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first().click();
    // 4453: satır siparişin kendi sayfasını açar; tek ana düğme başlıkta "Siparişi düzenle", alanlar ve öteki işlemler onun panelinde.
    await expect(page.locator('[data-sp-sayfa]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('tab')).toHaveText([/^Kalemler/, /^Mal kabul ve irsaliye/, /^Kalite/, /^Fatura ve ödeme/, /^Hareketler ve geçmiş/]);
    await page.getByRole('button', { name: 'Siparişi düzenle' }).click();
    const eylem = page.locator('[data-sp-duzenle] .sa-sp-eylem');
    await expect(eylem).toBeVisible();
    await expect(eylem.locator('.primary:visible')).toHaveText(['Kaydet']);
    const liste = page.getByRole('group', { name: 'Diğer sipariş işlemleri' });
    await expect(liste).toBeHidden();
    await page.getByText('Diğer işlemler', { exact: true }).click();
    await expect(liste.getByRole('button')).toHaveText(['Siparişi değiştir', 'Kalanı kapat', "Logo'da beklet", 'Faturalar', 'Sertifikalar']);
    // Dar ekranda liste düğmenin altında akışa girer: her düğme kaydırılınca tam görünür.
    // scrollIntoViewIfNeeded yarım pikseli kesik düğmeyi görünür sayıp kaydırmıyor (768'de 0,44 px); düğme ortaya kaydırılır.
    for (const d of await liste.getByRole('button').all()) { await d.evaluate((e) => { e.scrollIntoView({ block: 'center' }); }); await expect(d).toBeInViewport({ ratio: 1 }); }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test("Logo'dan alınan sipariş: Diğer işlemler listesi ekrandan taşmaz, Kalanı kapat ve Logo'da beklet yok", async ({ page, ac }) => {
    // 4419: Logo'dan alınan siparişte kapatma ve bekletme Logo'dadır; neden metni uzun olduğu için liste dar ekranda satır kırar.
    const talepler = structuredClone(TALEPLER) as { karar: { siparisler: { no: string; logo: Record<string, unknown> }[] } }[];
    for (const t of talepler) for (const o of t.karar.siparisler) if (o.no === 'SP-ORN-0106') o.logo['logodanAlindi'] = true;
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({ ...acilis(), talepler }) }));
    await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: { siparisler: [] } }));
    await ac('/satin-alma/siparisler');
    await expect(page.locator('tbody tr', { hasText: 'SP-ORN-0106' }).first()).toContainText("Logo'dan alındı", { timeout: 15_000 });
    await page.locator('tbody tr', { hasText: 'SP-ORN-0106' }).first().click();
    await page.getByRole('button', { name: 'Siparişi düzenle' }).click();
    await page.getByText('Diğer işlemler', { exact: true }).click();
    const liste = page.getByRole('group', { name: 'Diğer sipariş işlemleri' });
    await expect(liste.getByRole('button')).toHaveText(['Siparişi değiştir', 'Faturalar', 'Sertifikalar']);
    await liste.scrollIntoViewIfNeeded();
    const k = (await liste.boundingBox())!;
    expect(k.x).toBeGreaterThanOrEqual(0);
    expect(k.x + k.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
