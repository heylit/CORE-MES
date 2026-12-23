import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4435: Siparişler tek liste (Termin takibi ve Teslim performansı sekmeleri yok), her bilgi kendi sütununda; sipariş içinde tek ana düğme,
// öteki işlemler başlığın menüsünde (4467). Açılış cevabı sentetiktir (ORN-) ve sözleşmeye karşı doğrulanır; yazma uçları çağrılmaz.
test.use({ hesap: 'ornek.satinalma' });
const acilis = () => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
});

test.describe('4435 Siparişler tek liste', () => {
  test('sekme yok; sütunlar sırayla, her bilgi ayrı; eski Termin takibi ve Teslim performansı adresleri listeyi açar; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    for (const adres of ['/satin-alma/siparisler', '/satin-alma/tedarik-terminleri', '/satin-alma/siparisler?bolum=performans']) {
      await ac(adres);
      await expect(page.getByRole('group', { name: 'Durum' })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('SP-ORN-0105', { exact: true }).first()).toBeVisible();
      await expect(page.getByRole('tab', { name: /Termin takibi|Teslim performansı/ })).toHaveCount(0);
    }
    // Telefonda kayıt kartı başlık satırı çizmez; başlık sırası tablo kipinde ölçülür.
    if (page.viewportSize()!.width >= 768) {
      const basliklar = (await page.locator('thead th').allTextContents()).map((t) => t.trim()).filter(Boolean);
      const sira = ['Sipariş no', 'Sipariş tarihi', 'Durum', 'Tedarikçi', 'Sipariş sebebi', 'Konu', 'Talep', 'Beklenen teslim', 'Termin', 'Gelen / sipariş', 'Tutar', 'Logo', 'PDF', 'Kalan', 'RFQ no', 'İşlem'];
      expect(basliklar.filter((b) => sira.some((s) => b.startsWith(s)))).toEqual(sira.map((s) => expect.stringMatching(new RegExp(`^${s.replace('/', '\\/')}`))));
    }
    const satir = page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first();
    await expect(satir.locator('td[data-baslik="Durum"] .tc-rozet')).toHaveCount(1);
    await expect(satir.locator('td[data-baslik="Talep"]')).toHaveText('ST-ORN-0205');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('sipariş sayfası: başlıkta tek ana düğme ve iki belge düğmesi; düzenleme üstte pencere; öteki işlemler başlık menüsünde; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: { siparisler: [] } }));
    await ac('/satin-alma/siparisler');
    await page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first().click();
    // 4453: satır siparişin kendi sayfasını açar. 4467: "Siparişi düzenle" sipariş formu düzeninde üstte pencere açar (sayfa altında panel yok);
    // panelin öteki işlemleri başlığın menüsünde, belge düğmeleri başlıkta görünür.
    await expect(page.locator('[data-sp-sayfa]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('tab')).toHaveText([/^Kalemler/, /^Mal kabul ve irsaliye/, /^Kalite/, /^Fatura ve ödeme/, /^Hareketler ve geçmiş/]);
    await expect(page.getByRole('button', { name: 'Sipariş emri formu' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sipariş onay maili' })).toBeVisible();
    // 4545: dar ekranda başlık düğmeleri sarar; hiçbiri kesilmez, ana düğme ve menü görünür.
    for (const ad of ['Sipariş emri formu', 'Sipariş onay maili', 'Siparişi düzenle', /: diğer işlemler$/]) {
      const d = page.getByRole('button', { name: ad });
      await d.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
      await expect(d).toBeInViewport({ ratio: 1 });
    }
    await page.getByRole('button', { name: 'Siparişi düzenle' }).click();
    const pencere = page.getByRole('dialog', { name: /Siparişi düzenle/ });
    await expect(pencere).toBeVisible();
    await expect(page.locator('[data-sp-duzenle]')).toHaveCount(0);
    await expect(pencere.getByRole('button', { name: 'Kaydet' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(pencere).toBeHidden();
    await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
    const ogeler = page.getByRole('menuitem');
    await expect(ogeler).toHaveText([/^Talebi aç/, 'Çizimler', 'Kalanı kapat', "Logo'da beklet", 'Faturalar', 'Sertifikalar']);
    for (const d of await ogeler.all()) { await d.evaluate((e) => { e.scrollIntoView({ block: 'center' }); }); await expect(d).toBeInViewport({ ratio: 1 }); }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test("Logo'dan alınan sipariş: başlık menüsü ekrandan taşmaz, Kalanı kapat ve Logo'da beklet yok", async ({ page, ac }) => {
    // 4419: Logo'dan alınan siparişte kapatma ve bekletme Logo'dadır; neden metni uzun olduğu için liste dar ekranda satır kırar.
    const talepler = structuredClone(TALEPLER) as { karar: { siparisler: { no: string; logo: Record<string, unknown> }[] } }[];
    for (const t of talepler) for (const o of t.karar.siparisler) if (o.no === 'SP-ORN-0106') o.logo['logodanAlindi'] = true;
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({ ...acilis(), talepler }) }));
    await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: { siparisler: [] } }));
    await ac('/satin-alma/siparisler');
    await expect(page.locator('tbody tr', { hasText: 'SP-ORN-0106' }).first()).toContainText("Logo'dan alındı", { timeout: 15_000 });
    await page.locator('tbody tr', { hasText: 'SP-ORN-0106' }).first().click();
    await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
    const liste = page.getByRole('menu');
    await expect(liste.getByRole('menuitem')).toHaveText([/^Talebi aç/, 'Çizimler', 'Faturalar', 'Sertifikalar']);
    const k = (await liste.boundingBox())!;
    expect(k.x).toBeGreaterThanOrEqual(0);
    expect(k.x + k.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
