import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { ONERI, R1 } from './satin-alma-siparis-degistir.veri.ts';

// 3574-2a: değişiklik geçmişi (R1, bekleyen R2?) ve onaylayanın önce/sonra görünümü 360, 768 ve 1280'de (4467 D4b: siparişin sayfasında).
// Talep sentetiktir (ORN-) ve açılış cevabına eklenir; yazma uçları yakalanır, sunucuya gitmez.
test.use({ hesap: 'ornek.yonetici' });
const ID = R1['id'] as string;

// Satın alma açılış okumasının (GET /satin-alma-acilis) sabit cevabı: gerçek sunucuya gidilmez (route.fetch yavaş sunucuda zaman aşımına düşüyordu, 3836).
// Gövde boş veride sunucunun verdiği şekildir (tedarikçi, firma kartı ve katalog boş, ayar varsayılan); yalnız sentetik talep (ORN-) listededir. Sözleşmeye karşı doğrulanır.
const acilis = (talepler: Record<string, unknown>[]) => acilisCevabi.parse({
  kullanici: { id: 3, ad: 'Deneme Yönetici' }, talepler, tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});

const QID = '958633c6-caea-459e-ae79-c7f9c45aafe9';
async function talepleAc(page: Page, ac: (yol: string) => Promise<void>, talep: Record<string, unknown>): Promise<void> {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis([talep]) }));
  // Sentetik talep veritabanında yok: takip okuması boş cevaplanır (404 bildirimi telefonda pencere alanlarının üstüne düşer).
  await page.route(`**/api/satin-alma-talepleri/${ID}/siparis-takibi`, (r) => r.fulfill({ json: { siparisler: [] } }));
  // 4467 D4b: verilmiş sipariş siparişin kendi sayfasında açılır (eski adım adım talep sayfası kalktı).
  await ac(`/satin-alma/siparisler?talep=${ID}&siparis=${QID}`);
  await expect(page.locator('[data-sp-sayfa]')).toBeVisible({ timeout: 20_000 });
}

test.describe('3574-2a Siparişi değiştir', () => {
  // 4467 D4b: satın almacının eski "Siparişi değiştir" penceresi (eski talep sayfasının Diğer işlemler'i) kalktı; değişiklik siparişin
  // sayfasındaki "Siparişi düzenle" penceresiyle yapılır (satin-alma-siparisler-4435.spec.ts, siparis-ver-penceresi.test.tsx).
  test('geçmiş R1 ve bekleyen R2? gösterir; onaylayan önce/sonra görür; ret notsuz gitmez, notla gider', async ({ page, ac }) => {
    await talepleAc(page, ac, ONERI);
    const gecmis = page.locator('[data-sa-sd-gecmis]');
    // 4435: geçmiş katlıdır; açılınca okunur. 4467 D4b: siparişin sayfasında "Hareketler ve geçmiş" sekmesinde.
    await page.getByRole('tab', { name: /^Hareketler ve geçmiş/ }).click();
    await expect(gecmis).toBeHidden();
    await page.locator('details[data-sa-sd-gecmis-kati] > summary').click();
    await expect(gecmis.getByRole('heading', { name: /Değişiklik geçmişi/ })).toBeVisible();
    await expect(gecmis.locator('li')).toHaveCount(3);
    await expect(gecmis.locator('[data-sd-gecmis="bekliyor"]')).toContainText('R2?');
    await expect(gecmis.locator('[data-sd-gecmis="onaysiz"]')).toContainText('R1');
    await expect(gecmis.locator('[data-sd-gecmis="r0"]')).toContainText('Sipariş verildi');
    // Bekleyen varken yeni değişiklik açılmaz; neden başlıkta okunur.
    await expect(page.getByRole('button', { name: 'Siparişi düzenle' })).toBeDisabled();
    await expect(page.getByText('Önce bekleyen değişiklik sonuçlansın.')).toBeVisible();

    const kutu = page.locator('[data-sa-siparis-degisikligi-onerisi]');
    const tablo = kutu.getByRole('table', { name: 'Bekleyen değişiklikler' });
    await expect(tablo).toBeVisible();
    await expect(tablo).toContainText('ORN-MIL-20');
    await expect(tablo).toContainText('onaya düşürür');
    await expect(kutu.getByRole('button', { name: /^Onayla, \+/ })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    let karar: unknown = null;
    await page.route(`**/api/satin-alma-talepleri/${ID}/siparis-onerisi-karari`, async (r) => { karar = r.request().postDataJSON(); await r.fulfill({ json: R1 }); });
    await kutu.getByRole('button', { name: 'Reddet' }).click();
    await expect(kutu.getByLabel(/Not/)).toHaveAttribute('aria-invalid', 'true');
    expect(karar).toBeNull();
    await kutu.getByLabel(/Not/).fill('ORN fiyat yüksek');
    await kutu.getByRole('button', { name: 'Reddet' }).click();
    await expect.poll(() => karar).toMatchObject({ sonuc: 'ret', notlar: 'ORN fiyat yüksek' });
  });

  test('Onaylar listesinde sipariş değişikliği rozetiyle görünür', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis([ONERI]) }));
    await ac('/satin-alma/onaylar');
    // 4436: Onaylar tek tablodur; talebin geçmiş onayları da satırdır, bekleyen değişiklik satırdan onaylanır.
    // 4454: satır kalemdir, talep adı yazılmaz; talep no ile bulunur, Onayla onayın ilk kalem satırındadır.
    const satir = page.getByRole('row', { name: /ST-2026-901/ }).filter({ has: page.getByRole('button', { name: /^Onayla: / }) });
    await expect(satir).toBeVisible({ timeout: 15_000 });
    await expect(satir.getByText('Sipariş değişikliği')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
