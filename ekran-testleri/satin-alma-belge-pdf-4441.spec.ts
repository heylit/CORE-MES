import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-teklifler-4418.veri.ts';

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
    await page.getByRole('button', { name: 'RFQ-2026-0201 teklif talep formu PDF' }).click();
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    await expect(pencere.getByLabel('Teklif Talep Formu ön izlemesi')).toBeVisible({ timeout: 15_000 });
    const indirme = page.waitForEvent('download');
    await pencere.getByRole('button', { name: /Yazdır \/ PDF/ }).click();
    const d = await indirme;
    expect(d.suggestedFilename()).toBe('Teklif Talep Formu RFQ-2026-0201.pdf');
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
    await page.getByRole('button', { name: 'RFQ-2026-0201 teklif talep formu PDF' }).click();
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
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
    await page.getByRole('button', { name: 'RFQ-2026-0201 teklif talep formu PDF' }).click();
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    const secim = pencere.getByLabel('Tedarikçi');
    await expect(secim).toBeVisible({ timeout: 15_000 });
    const s = (await secim.boundingBox())!;
    const k = (await pencere.locator('.tc-pencere-alt').getByRole('button', { name: 'Kapat', exact: true }).boundingBox())!;
    const ustuste = s.x < k.x + k.width && k.x < s.x + s.width && s.y < k.y + k.height && k.y < s.y + s.height;
    expect(ustuste).toBe(false);
    expect(s.width).toBeGreaterThan(150);
  });
});
