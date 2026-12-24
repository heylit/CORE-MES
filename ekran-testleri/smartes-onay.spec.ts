import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4277: Doğrudan kipte Onay bekliyor yalnız eski kayıtları, fire eşlemesi ve sayaç düşüşü bekleyenleri gösterir; yazılamayan sayımlar ayrı
// kartta nedeniyle durur, "Yeniden dene" beklemeden dener. SmartES verisi sahte cevapla gelir; kodlar ve adlar uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const AN = '2026-12-08T08:00:00.000Z';
const satir = (ek: Record<string, unknown>) => ({
  id: 1, smartesId: 11, tur: 'saglam', adet: 40, duzeltme: false, durum: 'bekliyor', dogrudan: true, bekleme: null, hata: null, olusma: AN,
  isEmriNo: 'ORN-IE-1', emirId: 7, emirNo: 'ORN-UE-1', opNo: 20, terminalIsi: null, smartesSaglam: 40, makineSaglam: 40,
  istasyonKodu: 'ORN-IST-1', makineKodu: 'ORN-M01', baslangic: AN, kararVeren: null, kararZamani: null, redNedeni: null, fireAdi: null, smartesKullanici: 'ORN Usta', ...ek,
});
const liste = (satirlar: unknown[]) => ({ satirlar, toplam: satirlar.length, sayfa: 1, kip: 'dogrudan', sayimIslenisi: 'Sayım kaynağı SmartES olan istasyonun adedi okunduğu turda, onay beklemeden üretim emrine ve stoğa yazılır.' });
const BEKLEYEN = liste([
  satir({ id: 4, tur: 'hurda', adet: 2, bekleme: 'fire-eslenmedi', fireAdi: 'ORN Kırık uç', emirNo: 'ORN-UE-4' }),
  satir({ id: 5, adet: -11, duzeltme: true, bekleme: 'eksi-fark', emirNo: 'ORN-UE-5' }),
  satir({ id: 9, adet: 5, bekleme: 'terminal-isi', emirNo: 'ORN-UE-9', terminalIsi: { emirNo: 'ORN-UE-90', opNo: 10 } }),
  satir({ id: 3, adet: 6, dogrudan: false, emirNo: 'ORN-UE-3' }),
]);
const YAZILAMAYAN = liste([
  satir({ id: 6, adet: 5, durum: 'hata', hata: 'Bu adım çalışmıyor; önce başlatın.', emirNo: 'ORN-UE-6' }),
  satir({ id: 7, adet: 3, bekleme: 'kisi-eslenmedi', emirNo: 'ORN-UE-7', istasyonKodu: 'ORN-IST-2', makineKodu: 'ORN-M02' }),
  satir({ id: 8, tur: 'hatali', adet: 1, durum: 'hata', hata: 'Emrin kapanışı tamamlandı; kayıtları değişmez. Müdür gerekçeyle geri açabilir.', emirNo: 'ORN-UE-8' }),
]);

const CAKISAN = liste([satir({ id: 21, adet: 10, durum: 'yazildi', emirNo: 'ORN-UE-21', kararZamani: AN, smartesKullanici: 'ORN Usta Geç' })]);

const resim = (page: Page, ad: string) => page.screenshot({ path: test.info().outputPath(`${ad}-${test.info().project.name}.png`), fullPage: true });

test('Doğrudan kip: açıklama kipe göre, bekleme nedenleri, yazılamayan sayımlar kartı ve Yeniden dene; yana taşmaz', async ({ page, ag, ac }) => {
  let yeniden = 0;
  await page.route(/\/api\/smartes\/adet-onaylari\?gorunum=bekliyor/, (r) => { void r.fulfill({ json: BEKLEYEN }); });
  await page.route(/\/api\/smartes\/adet-onaylari\?gorunum=yazilamayan/, (r) => { void r.fulfill({ json: YAZILAMAYAN }); });
  await page.route(/\/api\/smartes\/adet-onaylari\?gorunum=karar/, (r) => { void r.fulfill({ json: liste([]) }); });
  await page.route(/\/api\/smartes\/adet-onaylari\?gorunum=cakisan/, (r) => { void r.fulfill({ json: CAKISAN }); });
  await page.route(/\/api\/smartes\/adet-onaylari\/yeniden-dene/, (r) => { yeniden += 1; void r.fulfill({ json: { yazilan: 1, bekleyen: 1, hatali: 1 } }); });
  await ac('/smartes/onay-bekleyenler');
  await expect(page.getByText(/okunduğu turda, onay beklemeden üretim emrine ve stoğa yazılır/)).toBeVisible();
  await expect(page.getByText(/Fire adı eşlenmedi; Eşlemeler > Fire’de eşlenince kendiliğinden yazılır/)).toBeVisible();
  await expect(page.getByText(/SmartES sayacı düştü; onaylanırsa sağlamdan düşer/)).toBeVisible();
  await expect(page.getByText(/terminalden başlatılan ORN-UE-90 · Op 10 çalışıyordu/)).toBeVisible();
  await expect(page.getByRole('button', { name: /yazma, terminalde sayıldı/ })).toBeVisible();
  const tablo = page.getByRole('table', { name: 'Yazılamayan SmartES sayımları' });
  await expect(tablo.getByText('Bu adım çalışmıyor; önce başlatın.')).toBeVisible();
  await expect(tablo.getByText(/SmartES kullanıcısı CORE kişisine eşlenmedi/)).toBeVisible();
  await expect(tablo.getByText('ORN Usta').first()).toBeVisible();
  await expect(page.getByRole('table', { name: 'Elle girişle çakışabilecek SmartES sayımları' }).getByText('ORN Usta Geç')).toBeVisible();
  await resim(page, 'onay-dogrudan');
  const tasma = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(tasma, 'sayfa yana taşmaz').toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Yeniden dene' }).click();
  await expect(page.getByText(/1 kayıt yazıldı; 1 kayıt eşleme bekliyor, 1 kayıt yine yazılamadı/)).toBeVisible();
  expect(yeniden).toBe(1);
  expect(ag.hatalar).toEqual([]);
});
