import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { ONERI, R1 } from './satin-alma-siparis-degistir.veri.ts';

// 3574-2a: "Siparişi değiştir" penceresi, değişiklik geçmişi (R1, bekleyen R2?) ve onaylayanın önce/sonra görünümü 360, 768 ve 1280'de.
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

async function talepleAc(page: Page, ac: (yol: string) => Promise<void>, talep: Record<string, unknown>): Promise<void> {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis([talep]) }));
  // Sentetik talep veritabanında yok: takip okuması boş cevaplanır (404 bildirimi telefonda pencere alanlarının üstüne düşer).
  await page.route(`**/api/satin-alma-talepleri/${ID}/siparis-takibi`, (r) => r.fulfill({ json: { siparisler: [] } }));
  // 4417: bölümsüz adres talebin sayfasını açar; merkezin sipariş adımı bölümle.
  await ac(`/satin-alma/talepler?talep=${ID}&bolum=order`);
  // 4438: tek sayfada Sipariş bölümü açık gelir.
  await expect(page.locator('#main [data-tek-bolum="siparis"][data-acik]')).toBeVisible({ timeout: 20_000 });
}

// Alanın ortasında başka öğe yoksa kullanıcı onu görür ve tıklar (Test bakışı: satırlar alanların arkasında kalıyordu).
const ustteMi = (page: Page, sec: string) => page.locator(sec).evaluate((e) => {
  e.scrollIntoView({ block: 'center' });
  const b = e.getBoundingClientRect();
  return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === e && b.height > 20;
});

test.describe('3574-2a Siparişi değiştir', () => {
  test('pencerede bütün satırlar görünür ve düzenlenir; artış onaya gider diye yazılır; kayıt öneri olarak döner', async ({ page, ac, ag }) => {
    await talepleAc(page, ac, R1);
    const genislik = page.viewportSize()!.width;
    // 4435: Siparişi değiştir "Diğer işlemler" listesindedir.
    await page.getByText('Diğer işlemler', { exact: true }).click();
    await page.getByRole('button', { name: 'Siparişi değiştir' }).click();
    const pencere = page.getByRole('dialog', { name: /Siparişi değiştir/ });
    await expect(pencere).toBeVisible();
    // Masaüstü ve tablette başlıklı tablo; telefonda satır kartı, başlık her hücrede (merkezin duyarlı tablo kuralı).
    const baslik = pencere.locator('[data-sa-siparis-degistir] thead th', { hasText: 'Miktar' });
    if (genislik >= 768) await expect(baslik).toBeVisible();
    else await expect(baslik).toBeHidden();
    // Satır tablosunun kabı tabloyu kesmez (pencere gövdesinde büzülünce birkaç piksele iniyordu).
    expect(await pencere.locator('[data-sa-siparis-degistir] > .tw').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    for (const i of [0, 1]) {
      for (const alan of ['m', 'p', 't', 'n']) expect(await ustteMi(page, `#sd-${alan}-${i}`), `#sd-${alan}-${i}`).toBe(true);
    }
    await expect(pencere.getByLabel('ORN-PUL-8 miktar')).toHaveValue('4');
    await expect(pencere.getByText('şu an R1')).toBeVisible();
    await pencere.getByLabel('ORN-MIL-20 miktar').fill('12');
    await expect(pencere.locator('[data-sd-sinif]')).toHaveAttribute('data-sd-sinif', 'onay');
    await expect(pencere.getByText('Tahmini: onaya gider.')).toBeVisible();
    // Gerekçesiz kayıt gitmez; hata okunur ve odak gerekçededir.
    let gonderilen: unknown = null;
    await page.route(`**/api/satin-alma-talepleri/${ID}/siparis-degistir`, async (r) => { gonderilen = r.request().postDataJSON(); await r.fulfill({ json: ONERI }); });
    await pencere.getByRole('button', { name: 'Kaydet' }).click();
    await expect(pencere.getByRole('alert')).toContainText('Gerekçe zorunlu');
    await expect(pencere.getByLabel(/Gerekçe/)).toBeFocused();
    expect(gonderilen).toBeNull();
    await pencere.getByLabel(/Gerekçe/).fill('ORN gerekçe');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Kaydet' }).click();
    await expect(pencere).toBeHidden();
    const g = gonderilen as unknown as { satirlar: { miktar: string }[]; gerekce: string };
    expect([g.satirlar.map((x) => x.miktar), g.gerekce]).toEqual([['12', '4'], 'ORN gerekçe']);
    // Sentetik talebin çizim okumaları 404 döner (çizim paneli sessiz); başka hata yok.
    expect(ag.hatalar.filter((h) => !/cizim|Failed to load resource/.test(h))).toEqual([]);
  });

  test('geçmiş R1 ve bekleyen R2? gösterir; onaylayan önce/sonra görür; ret notsuz gitmez, notla gider', async ({ page, ac }) => {
    await talepleAc(page, ac, ONERI);
    const gecmis = page.locator('[data-sa-sd-gecmis]');
    // 4435: geçmiş katlıdır; açılınca okunur.
    await expect(gecmis).toBeHidden();
    await page.locator('details[data-sa-sd-gecmis-kati] > summary').click();
    await expect(gecmis.getByRole('heading', { name: /Değişiklik geçmişi/ })).toBeVisible();
    await expect(gecmis.locator('li')).toHaveCount(3);
    await expect(gecmis.locator('[data-sd-gecmis="bekliyor"]')).toContainText('R2?');
    await expect(gecmis.locator('[data-sd-gecmis="onaysiz"]')).toContainText('R1');
    await expect(gecmis.locator('[data-sd-gecmis="r0"]')).toContainText('Sipariş verildi');
    // Bekleyen varken yeni değişiklik açılmaz; neden "Diğer işlemler" listesinde okunur.
    await page.getByText('Diğer işlemler', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Siparişi değiştir' })).toHaveAttribute('aria-disabled', 'true');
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
