import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-teklifler-4418.veri.ts';
import * as SIPARISLER from './satin-alma-siparisler-4418.veri.ts';

// 4441 D9: teklif formu önce "Teklif detayları" ön formuyla açılır; testler "Formu göster" ile kâğıda geçer.
// 4441 madde 2: belge penceresindeki "Yazdır / PDF" e-postaya eklenen sunucu PDF'ini indirir (tarayıcının yazdırma penceresi değil).
// Açılış cevabı sentetiktir (ORN-) ve sözleşmeye karşı doğrulanır; PDF ucu bu testte sahte bir PDF döner, yazma ucu çağrılmaz.
const FORM = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: 'ORN giriş', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
};
const acilis = () => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
  teklifIstekFormu: FORM,
});
const SAHTE_PDF = Buffer.from('%PDF-1.4\n%ORN\n');
// 4451: form düğmesi Teklifler listesinde talebin ayrıntısında, firmanın satırındadır.
async function formuAc(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Aç: RFQ-2026-0201/ }).first().click();
  await page.getByRole('button', { name: 'ORN Çelik Ticaret teklif talep formu PDF' }).click();
}

test.describe('4441 Yazdır / PDF sunucu belgesi', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('Teklif Talep Formu penceresinde Yazdır / PDF sunucunun PDF\'ini firma ve talep ile indirir', async ({ page, ac }) => {
    const istenen: string[] = [];
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await page.route('**/api/satin-alma-talepleri/*/belgeler/*/pdf**', async (r) => {
      istenen.push(r.request().url());
      await r.fulfill({ status: 200, body: SAHTE_PDF, headers: { 'content-type': 'application/pdf' } });
    });
    await ac('/satin-alma/teklifler');
    await formuAc(page);
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    await pencere.getByRole('button', { name: 'Formu göster' }).click();
    await expect(pencere.getByLabel('Teklif Talep Formu ön izlemesi')).toBeVisible({ timeout: 15_000 });
    const indirme = page.waitForEvent('download');
    await pencere.getByRole('button', { name: /Yazdır \/ PDF/ }).click();
    const d = await indirme;
    expect(d.suggestedFilename()).toBe('Teklif-Talep-Formu-RFQ-2026-0201.pdf');
    expect(istenen).toHaveLength(1);
    expect(new URL(istenen[0]!).pathname).toBe('/api/satin-alma-talepleri/00000000-0000-4000-8000-000000441801/belgeler/teklif-talebi/pdf');
    expect(new URL(istenen[0]!).searchParams.get('firmaId')).toBe('11');
    await expect(pencere.getByRole('alert')).toHaveCount(0);
  });

  test('PDF alınamazsa hata kutusu sunucu iletisiyle görünür, kâğıt kutunun üstüne binmez, dosya inmez', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await page.route('**/api/satin-alma-talepleri/*/belgeler/*/pdf**', (r) =>
      r.fulfill({ status: 404, json: { kod: 'BULUNAMADI', mesaj: 'Bu tedarikçiden teklif istenmemiş.' } }));
    let indi = false;
    page.on('download', () => { indi = true; });
    await ac('/satin-alma/teklifler');
    await formuAc(page);
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    await pencere.getByRole('button', { name: 'Formu göster' }).click();
    const kagit = pencere.getByLabel('Teklif Talep Formu ön izlemesi');
    await expect(kagit).toBeVisible({ timeout: 15_000 });
    await pencere.getByRole('button', { name: /Yazdır \/ PDF/ }).click();
    const kutu = pencere.getByRole('alert');
    await expect(kutu).toContainText('Bu tedarikçiden teklif istenmemiş.');
    const k = await kutu.boundingBox();
    const g = await kagit.boundingBox();
    expect(k && g && k.y + k.height <= g.y).toBe(true);
    expect(indi).toBe(false);
  });

  test('alt çubukta tedarikçi seçimi düğmelerle çakışmaz, seçili firma adı okunur (dar ekranda kendi satırında)', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await ac('/satin-alma/teklifler');
    await formuAc(page);
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    await pencere.getByRole('button', { name: 'Formu göster' }).click();
    const secim = pencere.getByLabel('Tedarikçi');
    await expect(secim).toBeVisible({ timeout: 15_000 });
    const s = (await secim.boundingBox())!;
    const k = (await pencere.locator('.tc-pencere-alt').getByRole('button', { name: 'Kapat', exact: true }).boundingBox())!;
    const ustuste = s.x < k.x + k.width && k.x < s.x + s.width && s.y < k.y + k.height && k.y < s.y + s.height;
    expect(ustuste).toBe(false);
    expect(s.width).toBeGreaterThan(150);
  });

  test('e-posta penceresinde ek adı ve Önizle okunur: düğme harf harf kırılmaz, ek adının üstüne binmez', async ({ page, ac }) => {
    const T5 = '00000000-0000-4000-8000-000000441805';
    const hazir = {
      acik: true, engel: null, hesapVar: true, firma: 'ORN Çelik Ticaret', kime: 'teklif@11.orn.example', alanAdlari: ['orn.example'],
      konu: 'Satınalma Sipariş Emri - SP-ORN-0105', metin: 'ORN metin', cc: ['satinalma@orn.example'], surum: 6, sablonEkleri: [], talepDosyalari: [],
      belge: { ad: 'Satınalma Sipariş Emri SP-ORN-0105.pdf', no: 'SP-ORN-0105', boyut: 668000 },
    };
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({
      kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: SIPARISLER.TALEPLER, tedarikciler: SIPARISLER.TEDARIKCILER, firmaKartlari: [], katalog: [],
      ayarlar: SIPARISLER.AYARLAR,
    }) }));
    await page.route(`**/api/satin-alma-talepleri/${T5}/belge-epostasi/siparis-emri/gecmis*`, (r) => r.fulfill({ json: { gonderimler: [] } }));
    await page.route(`**/api/satin-alma-talepleri/${T5}/belge-epostasi/siparis-emri?*`, (r) => r.fulfill({ json: hazir }));
    await ac('/satin-alma/siparisler');
    await page.getByRole('button', { name: 'SP-ORN-0105 sipariş emrini e-postayla gönder' }).first().click();
    const pencere = page.getByRole('dialog', { name: 'Sipariş emri e-postası: ORN Çelik Ticaret' });
    const onizle = pencere.getByRole('button', { name: 'Sipariş emri PDF\'ini önizle' });
    await expect(onizle).toBeVisible({ timeout: 15_000 });
    const d = (await onizle.boundingBox())!;
    expect(d.width).toBeGreaterThan(d.height);
    const form = pencere.getByRole('form', { name: 'E-postayı düzenle' });
    const ek = (await form.getByText('Satınalma Sipariş Emri SP-ORN-0105.pdf', { exact: false }).boundingBox())!;
    const ustuste = ek.x < d.x + d.width && d.x < ek.x + ek.width && ek.y < d.y + d.height && d.y < ek.y + ek.height;
    expect(ustuste).toBe(false);
    // 4441 D9 (karar 4462 b): ön izleme düzenlemenin yanında (1024 ve üstü), dar ekranda altında; ikisi üst üste binmez.
    const f = (await form.boundingBox())!;
    const o = (await pencere.getByRole('article', { name: 'E-postanın ön izlemesi' }).boundingBox())!;
    if ((page.viewportSize()?.width ?? 0) >= 1024) expect(o.x).toBeGreaterThanOrEqual(f.x + f.width - 1);
    else expect(o.y).toBeGreaterThanOrEqual(f.y + f.height - 1);
  });
});

// 4441 referans 2b: Sistem Ayarları > Formlar > Sipariş emri formu altında şartname PDF'i gerçek sunucuya yüklenir, bağlanır ve kaldırılır
// (sahte cevap yok: bağlama ucunun tekrar koruması ve PDF okuması uçtan uca geçer). Test kendi yüklediğini kaldırır.
test.describe('4441 Sipariş Emri şartname eki', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('şartname PDF\'i yüklenir, sayfa sayısıyla görünür ve kaldırılır', async ({ page, ac }) => {
    const belge = await PDFDocument.create();
    for (let i = 0; i < 3; i++) belge.addPage();
    await ac('/ayarlar?sekme=formlar');
    const sekme = page.getByRole('tab', { name: 'Sipariş emri formu' });
    await sekme.evaluate((d) => { d.scrollIntoView({ inline: 'center', block: 'nearest' }); });
    await sekme.click();
    const kaldir = page.getByRole('button', { name: 'Kaldır' });
    if (await kaldir.count()) { await kaldir.click(); }
    await expect(page.getByText('Şartname yüklü değil; Sipariş Emri tek başına basılır.')).toBeVisible();
    await page.getByLabel("Şartname PDF'i seç").setInputFiles({ name: 'ORN Genel Şartname.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await belge.save()) });
    await expect(page.getByRole('link', { name: 'ORN Genel Şartname.pdf' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/^3 sayfa, /)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await kaldir.click();
    await expect(page.getByText('Şartname yüklü değil; Sipariş Emri tek başına basılır.')).toBeVisible();
  });
});

// 4441 D8: pencerenin kâğıdı PDF'in modelinden aynı çiziciyle (SVG) çizilir; yazı tipi PDF'teki Carlito'dur. Kâğıt cevabı sentetiktir (ORN-).
test.describe('4441 kâğıt PDF çizimiyle', () => {
  test.use({ hesap: 'ornek.satinalma' });
  const KAGIT = {
    belgeAdi: 'ORN belge', baslik: 'ORN E2E BAŞLIK', bant: { dokNo: 'ORN.FR.1', revTarihi: '', revNo: '', gizlilik: '', uyari: '' },
    kunye: [['Teklif talep no', 'RFQ-2026-0201']], giris: [],
    sutunlar: [{ baslik: 'No', genislik: 4, hiza: 'orta' }, { baslik: 'Malzeme', genislik: 40 }],
    satirlar: Array.from({ length: 40 }, (_, i) => ({ hucreler: [String(i + 1), { ad: `ORN Malzeme ${String(i + 1)}`, ek: ['Malzeme özellikleri: ORN-C45'] }] })),
    toplamEtiketSutunu: 1, toplamlar: [], alt: [{ tur: 'not', metin: 'ORN alt not' }], devamAlt: 'ORN devam',
  };

  test('kâğıt ucu cevabı sayfalara SVG olarak çizilir; sayfa sayısı ve "Sayfa n / N" PDF düzeninde, yazı tipi yüklenir; ekrandaki HTML kâğıt çizilmez', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await page.route('**/api/satin-alma-talepleri/*/belgeler/teklif-talebi/kagit**', (r) => r.fulfill({ json: { kagit: KAGIT, logo: null } }));
    await ac('/satin-alma/teklifler');
    await formuAc(page);
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    await pencere.getByRole('button', { name: 'Formu göster' }).click();
    const sayfalar = pencere.locator('svg.sa-kagit-sayfa');
    await expect(sayfalar.first()).toBeVisible({ timeout: 20_000 });
    const n = await sayfalar.count();
    expect(n).toBeGreaterThan(1);
    await expect(pencere.getByRole('group', { name: `Sayfa ${String(n)} / ${String(n)}` })).toBeAttached();
    await expect(pencere.locator('svg text', { hasText: `1 / ${String(n)}` })).toHaveCount(1);
    await expect(pencere.locator('svg text', { hasText: 'ORN Malzeme 40' })).toHaveCount(1);
    await expect(pencere.locator('.doc-ekf')).toHaveCount(0);
    await expect(pencere.getByRole('note').filter({ hasText: 'gösterilemedi' })).toHaveCount(0);
    expect(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('12px CoreMesBelge'); })).toBe(true);
    // Sayfa A4 oranında ve A4 genişliğini aşmaz.
    const k = (await sayfalar.first().boundingBox())!;
    expect(Math.abs(k.height / k.width - 297 / 210)).toBeLessThan(0.01);
    expect(k.width).toBeLessThanOrEqual(794 + 1);
  });
});
