import type { Locator, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: izin, devam, izin talebi ve ücret pencereleri ortak özetli formda. Kayıt gerçektir ve örnek veritabanına yazılır; izin talebi
// ile ücret sahte cevap alır (izin çakışması ve ücret geçmişi öteki koşuları etkilerdi).
test.use({ hesap: 'ornek.yonetici' });

const hazir = async (page: Page): Promise<number> => { const en = page.viewportSize()!.width; if (en === 360) await yazi130(page); return en; };
const sec = async (kutu: Locator, ad: string) => { await kutu.selectOption({ label: ad }); };
const tasmaz = async (page: Page) => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
const giden = (page: Page, son: RegExp) => { const l: { yol: string; govde: Record<string, unknown> }[] = []; page.on('request', (r) => { if (r.method() === 'POST' && son.test(r.url())) l.push({ yol: r.url(), govde: (r.postDataJSON() as { govde: Record<string, unknown> }).govde }); }); return l; };

test('Devam kaydı: eksik birlikte yazar, harf durur, 2,5 saat iki basışta bir kez kaydedilir', async ({ page, ac }) => {
  await hazir(page);
  const istek = giden(page, /\/ik\/devam\/[^/]+\/kaydet$/), not = `ORN devam ${String(Date.now())}`; // saat-serbest: yalnız koşuya özgü ad
  await ac('/ik/devam');
  await page.getByRole('button', { name: 'Kayıt ekle' }).first().click();
  const p = page.getByRole('dialog', { name: 'Yeni devam / mesai kaydı' }), kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await p.getByLabel(/^Süre/).fill('iki');
  await kaydet.click();
  await expect(p.getByText('Örnek: 2,5')).toBeVisible();
  await expect(p.getByLabel(/^Çalışan/)).toBeFocused();
  expect(istek).toEqual([]);
  await sec(p.getByLabel(/^Çalışan/), 'Örnek Operatör Üç');
  await sec(p.getByLabel(/^Kayıt türü/), 'Geç kalma');
  await p.getByLabel(/^Süre/).fill('2,5');
  await p.getByLabel(/^Açıklama/).fill(not);
  await expect(p.getByRole('status')).toContainText('2,5 saat');
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  await tasmaz(page);
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  expect(istek).toHaveLength(1);
  expect(istek[0]!.govde).toMatchObject({ saat: 2.5, aciklama: not });
  // Örnek veritabanında iz kalmasın.
  const veri = await (await page.request.get(`${ADRES}/api/ik/veri`)).json() as { kayitlar: { kimlik: string; surum: number }[] };
  const k = veri.kayitlar.find((x) => x.kimlik === istek[0]!.govde['id'])!;
  expect((await page.request.post(`${ADRES}/api/ik/devam/${k.kimlik}/iptal`, { data: { surum: k.surum }, headers: { origin: ADRES } })).status()).toBe(200);
});

test('Yeni izin: elle yazılan gün korunur, özet onu yazar; pencere yazmadan kapanır', async ({ page, ag, ac }) => {
  const en = await hazir(page);
  await ac('/ik/izinler');
  await page.getByRole('button', { name: 'İzin talebi' }).first().click();
  const p = page.getByRole('dialog', { name: 'Yeni izin' }), sonuc = p.getByRole('status');
  await sec(p.getByLabel(/^Çalışan/), 'Örnek Operatör Üç');
  await p.getByLabel(/^Başlangıç/).fill('2027-02-08');
  await p.getByLabel(/^Bitiş/).fill('2027-02-12');
  await expect(sonuc).toContainText('5 gün');
  await p.getByLabel(/^Gün sayısı/).fill('2,5');
  await expect(sonuc).toContainText('2,5 gün');
  // Özet satırları dar pencerede yoktur; kalan izin çalışanın altında da yazar.
  await expect(p.getByText(/^Kalan yıllık izin: .* gün, sonra /)).toBeVisible();
  await expect(p.getByText('Sonra kalan')).toBeVisible({ visible: en === 1280 });
  await expect(p.getByRole('button', { name: /^Kaydet/ })).toBeInViewport({ ratio: 1 });
  await tasmaz(page);
  await p.getByRole('button', { name: 'Vazgeç' }).click();
  await page.getByRole('button', { name: 'Kaydetmeden çık' }).click();
  await expect(p).toHaveCount(0);
  expect(ag.yazmalar).toEqual([]);
});

test('İzin talebi: ters tarih alanında durur, süre ve dönüş formda yazar, cevapsız talep aynı kimlikle yinelenir', async ({ page, ac }) => {
  await hazir(page);
  const istek = giden(page, /\/ik\/izinler\/[^/]+\/(talep|kaydet)$/);
  // İzin yazabilen kişinin talebi de `kaydet` ucuna gider.
  await page.route(/\/api\/ik\/izinler\/[^/]+\/(talep|kaydet)$/, (r) => (istek.length < 2 ? r.abort() : r.fulfill({ status: 400, json: { kod: 'GECERSIZ', mesaj: 'ORN ret nedeni.' } })));
  await ac('/ik-islemlerim/izinlerim');
  await page.getByRole('button', { name: 'İzin talep et' }).click();
  const p = page.getByRole('dialog', { name: 'İzin talebi' }), gonder = p.getByRole('button', { name: /^Talebi gönder/ });
  await p.getByLabel(/^Başlangıç/).fill('2027-02-12');
  await p.getByLabel(/^Bitiş/).fill('2027-02-08');
  await expect(p.getByText('Bitiş tarihi başlangıçtan önce olamaz.')).toBeVisible();
  await p.getByLabel(/^Başlangıç/).fill('2027-02-08');
  await p.getByLabel(/^Bitiş/).fill('2027-02-12');
  await expect(p.getByRole('complementary', { name: 'Özet' }).getByRole('status')).toContainText('5 iş günü');
  await expect(p.getByText('15.02.2027')).toBeVisible();
  await expect(gonder).toBeInViewport({ ratio: 1 });
  await tasmaz(page);
  await gonder.click();
  await expect(p.getByText(/^Cevap gelmedi; kayıt yazılmış olabilir/)).toBeVisible({ timeout: 20_000 });
  await gonder.click();
  await expect(p.getByText('ORN ret nedeni.')).toBeVisible({ timeout: 20_000 });
  expect(new Set(istek.map((x) => x.yol)).size).toBe(1);
});

test('Ücret değişikliği: belirsiz tutar durur, fark yazar, sunucunun ret nedeni pencerede kalır', async ({ page, ac }) => {
  await hazir(page);
  const istek = giden(page, /\/ik\/personel\/[^/]+\/kaydet$/);
  await page.route('**/api/ik/personel/*/kaydet', (r) => r.fulfill({ status: 400, json: { kod: 'GECERSIZ', mesaj: 'ORN ücret reddi.' } }));
  await ac('/ik/personel');
  await page.getByText('Örnek Operatör Üç').first().click();
  await page.getByRole('tab', { name: 'Bilgiler' }).click();
  await page.getByRole('button', { name: 'Ücret değişikliği' }).click();
  const p = page.getByRole('dialog', { name: /ücret değişikliği$/ }), kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await p.getByLabel(/^Değer/).fill('50.000');
  await kaydet.click();
  await expect(p.getByText(/^Nokta belirsiz/)).toBeInViewport({ ratio: 1 });
  expect(istek).toEqual([]);
  await p.getByLabel(/^Değer/).fill('52.345,50');
  await expect(p.getByRole('status')).toContainText('₺52.345,50');
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  await tasmaz(page);
  await kaydet.click();
  await expect(p.getByText('ORN ücret reddi.')).toBeInViewport({ ratio: 1 });
  expect((istek[0]!.govde['ucretGecmisi'] as { brut: number }[]).at(-1)!.brut).toBe(52345.5);
});
