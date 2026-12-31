import type { Page } from '@playwright/test';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: işe alım, eğitim ve performans pencereleri ortak özetli formda. Yazma cevapları sahtedir: örnek veritabanında aday kalmasın.
test.use({ hesap: 'ornek.yonetici' });

interface Istek { yol: string; govde: Record<string, unknown> }
// Yazılanı tutan sunucu; ilk yazmanın cevabı kaybolur.
async function sunucu(page: Page): Promise<Istek[]> {
  const giden: Istek[] = [], duran = new Map<string, object>();
  await page.route(/\/api\/ik\/veri/, async (r) => {
    const c = await r.fetch(), g = await c.json() as { kayitlar: { kimlik: string }[] };
    g.kayitlar = [...g.kayitlar.filter((k) => !duran.has(k.kimlik)), ...duran.values() as Iterable<{ kimlik: string }>];
    await r.fulfill({ response: c, json: g });
  });
  await page.route(/\/api\/ik\/[a-z]+\/[^/]+\/kaydet$/, async (r) => {
    const { govde } = r.request().postDataJSON() as { govde: Record<string, unknown> }, kimlik = String(govde['id']);
    giden.push({ yol: new URL(r.request().url()).pathname, govde });
    if (duran.has(kimlik)) { await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN eski sürüm', ayrinti: { neden: 'eski-surum' } } }); return; }
    const kayit = { kimlik, tur: govde['kind'], surum: 1, govde };
    duran.set(kimlik, kayit);
    if (giden.length === 1) await r.abort(); else await r.fulfill({ json: { kayit, gecmis: [] } });
  });
  return giden;
}
const gorunur = async (page: Page) => {
  expect(await kutusundanTasanlar(page, '[role="dialog"] .tc-ozf-alanlar > *, [role="dialog"] button'), 'kutusundan taşan').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Kaydet/ })).toBeInViewport({ ratio: 1 });
};

test('Eğitim ekle: eksikler alanında, Enter ilerler, Ctrl+Enter kaydeder, cevapsız kayıt ikinci basışta bir kez yazılır', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  const giden = await sunucu(page);
  await ac('/ik/egitim');
  await page.getByRole('button', { name: 'Eğitim ekle' }).first().click();
  const p = page.getByRole('dialog', { name: 'Eğitim ekle' }), kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await kaydet.click();
  await expect(p.getByText('Eğitim adı gerekli.')).toBeVisible();
  await expect(p.getByLabel('Eğitim adı *')).toBeFocused();
  await gorunur(page);
  await p.getByLabel('Tarih *').fill('2027-02-01');
  await p.getByLabel('Eğitim adı *').fill('ORN eğitim');
  await p.getByLabel('Eğitim adı *').press('Enter');
  await expect(p.getByLabel('Tür')).toBeFocused();
  expect(giden).toEqual([]);
  await page.keyboard.press('Control+Enter');
  await expect(p.getByText(/kayıt yazılmış olabilir/)).toBeVisible();
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  await expect(page.getByText('ORN eğitim').first()).toBeVisible();
  expect(new Set(giden.map((g) => g.govde['id'])).size).toBe(1);
  expect(giden).toHaveLength(2);
});

test('Pozisyon aç, Aday ekle, Görüşme planla: kapalı bölmeler, eksikler ve kapanış sorusu', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  await ac('/ik/ise-alim');
  for (const [ad, eksik, yazilan] of [['Pozisyon aç', 'Pozisyon adı gerekli.', 'Departman'], ['Aday ekle', 'Soyad gerekli.', 'Telefon'], ['Görüşme planla', 'Aday gerekli.', 'Yer veya görüşme bağlantısı']] as const) {
    await page.getByRole('button', { name: ad }).first().click();
    const p = page.getByRole('dialog', { name: ad });
    await p.getByRole('button', { name: /^Kaydet/ }).click();
    await expect(p.getByText(eksik)).toBeVisible();
    await gorunur(page);
    const kutu = p.getByLabel(yazilan, { exact: true });
    if (ad === 'Pozisyon aç') await kutu.selectOption({ index: 1 }); else await kutu.fill('ORN');
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    await page.getByRole('button', { name: 'Kaydetmeden çık' }).click();
    await expect(p).toHaveCount(0);
  }
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.muhasebe' });
  test('İşe alım: İK yetkisi olmayan düğmeleri görmez, sunucu da kaydetmez', async ({ page, ac }) => {
    await ac('/ik/ise-alim');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aday ekle' })).toHaveCount(0);
    const c = await page.request.post(`${ADRES}/api/ik/egitimler/train_orn_yetkisiz/kaydet`, { data: { govde: { id: 'train_orn_yetkisiz', kind: 'train', ad: 'ORN' }, surum: null }, headers: { origin: ADRES } });
    expect(c.status()).toBe(403);
  });
});
