import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: finans "Kaydı düzenle" ve "Bütçe aktar" pencereleri ortak özetli formda. Belge gerçektir ve örnek veritabanına yazılır; bütçe sahte cevapladır.
test.use({ hesap: 'ornek.muhasebe' });

const cagir = async <T,>(page: Page, yontem: 'get' | 'post', yol: string, data?: object): Promise<T> => {
  const c = yontem === 'get' ? await page.request.get(`${ADRES}/api${yol}`) : await page.request.post(`${ADRES}/api${yol}`, { data, headers: { origin: ADRES, 'istek-kimligi': crypto.randomUUID() } });
  expect(c.status(), `${yol} ${await c.text()}`).toBe(200);
  return await c.json() as T;
};
interface Belge { id: number; surum: number; toplam: string; tutar: string; aciklama: string | null }

test('Kaydı düzenle: tevkifatlı belgede özet kayıtlı toplamı yazar, belirsiz tutar durur, iki basış bir kez kaydeder', async ({ page, ac }) => {
  const en = page.viewportSize()!.width;
  if (en === 360) await yazi130(page);
  const { satirlar } = await cagir<{ satirlar: { id: number; tur: string; aktif: boolean }[] }>(page, 'get', '/musteri-tedarikci/firmalar?sayfa=1&sayfaBoyu=200');
  const firma = satirlar.find((f) => f.aktif && f.tur !== 'musteri')!;
  const not = `ORN düzelt ${String(en)} ${String(Date.now())}`, bugun = new Date().toISOString().slice(0, 10); // saat-serbest: sunucunun gününde açılan belge; tarih sonucu değiştirmez
  // Aynı firma, gün ve tutar yinelenen belge uyarısı verir: tutar her koşuda başkadır.
  const tutar = (100_000 + Math.floor(Math.random() * 90_000)) / 100;
  const { belge } = await cagir<{ belge: Belge }>(page, 'post', '/finans/belgeler/ekle', {
    yon: 'gider', tur: 'fatura', kategori: 'mal_alimi', firmaId: firma.id, belgeNo: null, aciklama: not, belgeTarihi: bugun, vade: bugun, paraBirimi: 'TRY', kur: 1, tutar, kdvOrani: 20, tevkifatPay: 5, tevkifatPayda: 10,
  });
  const giden: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/duzelt')) giden.push(r.postData() ?? ''); });
  await ac('/finans/kayitlar');
  await page.getByLabel('Kayıtlarda ara').fill(not);
  await page.getByRole('table', { name: 'Kayıtlar' }).getByRole('row').filter({ hasText: not }).first().click();
  const p = page.getByRole('dialog', { name: 'Kaydı düzenle' });
  const kaydet = p.getByRole('button', { name: /^Kaydet/ });
  const metin = (t: string) => `₺${Number(t).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}`;
  await expect(p.getByRole('status')).toContainText(`Toplam ${metin(belge.toplam)}`);
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  // Özetin satırları dar pencerede yoktur; KDV ve tevkifat orada tutarın altında yazar.
  await expect(p.getByText(/^KDV ₺[\d.,]+, tevkifat −\u2060?₺[\d.,]+$/)).toBeVisible({ visible: en < 1280 });
  await expect(p.getByLabel(/^Tutar/)).toHaveValue(String(tutar).replace('.', ','));
  await p.getByLabel(/^Tutar/).fill('1.250');
  await kaydet.click();
  await expect(p.getByText('Nokta belirsiz: 1250 ya da 1,25 gibi yazın.')).toBeInViewport({ ratio: 1 });
  await expect(p.getByLabel(/^Tutar/)).toBeFocused();
  expect(giden).toEqual([]);
  await p.getByLabel(/^Tutar/).fill('1.250,50');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  expect(giden).toHaveLength(1);
  expect(JSON.parse(giden[0]!)).toMatchObject({ tutar: 1250.5, tevkifatPay: 5, tevkifatPayda: 10, aciklama: not, surum: belge.surum });
});

test('Bütçe aktar: eksikler birlikte yazar, aşan tutar durur, kalan kuruşla yazılır, cevapsız aktarma aynı kimlikle yinelenir', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  const surum = { surumNo: 2, durum: 'taslak', tur: 'aktarim', baslangicAyi: 7 };
  const butce = { id: 2, yil: 2027, ...surum, surum: 4, hazirlayan: { id: 1, ad: 'ORN Kişi' }, olusturma: '2026-12-01T07:00:00.000Z', olaylar: [], onceki: { surumNo: 1, hucreler: [] }, hucreler: [7, 8, 9].map((ay) => ({ birimNo: null, kalem: 'egitim', ay, tutar: '0.10' })) };
  await page.route('**/api/finans/yil-butcesi?*', (r) => r.fulfill({ json: { yil: 2027, eskidenDolacak: 0, kullanilan: [], degisebilenIlkAy: 7, gecerliSurumNo: 1, surumler: [surum, { ...surum, surumNo: 1, durum: 'onayli', tur: 'ilk', baslangicAyi: null }], birimler: [{ no: 1, ad: 'ORN Üretim', kapali: false }], butce } }));
  const giden: { kimlik: string | undefined; govde: string | null }[] = [];
  let acik = false;
  await page.route('**/api/finans/yil-butcesi/2/aktar', (r) => { giden.push({ kimlik: r.request().headers()['istek-kimligi'], govde: r.request().postData() }); return acik ? r.fulfill({ json: { id: 2, surum: 5 } }) : r.abort(); });
  await ac('/finans/butce?gorunum=yil');
  await page.getByRole('button', { name: 'Aktar', exact: true }).click();
  const p = page.getByRole('dialog', { name: 'Bütçe aktar' });
  const aktar = p.getByRole('button', { name: /^Aktar/ });
  await expect(aktar).toHaveText('Aktar (3 eksik)');
  await aktar.click();
  for (const x of ['Kaynak kalemi seçin.', 'Hedef kalemi seçin.', 'Tutarı yazın.']) await expect(p.getByText(x)).toBeVisible();
  await p.getByLabel(/^Nereden, kalem/).selectOption('egitim');
  await p.getByLabel(/^Nereye, birim/).selectOption('1');
  await p.getByLabel(/^Nereye, kalem/).selectOption('egitim');
  await p.getByLabel(/^Toplam tutar/).fill('0,31');
  await expect(p.getByText('Bu aylarda ₺0,30 bütçe var.')).toBeInViewport({ ratio: 1 });
  await p.getByLabel(/^Toplam tutar/).fill('0,30');
  await expect(p.getByRole('status')).toContainText('₺0,30, kaynakta ₺0 kalır');
  await expect(aktar).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await aktar.click();
  await expect(p.getByText(/Aktarma yazılmış olabilir/)).toBeVisible({ timeout: 20_000 });
  acik = true;
  await aktar.dblclick();
  await expect(p).toHaveCount(0);
  expect(new Set(giden.map((g) => g.kimlik)).size).toBe(1);
  expect(new Set(giden.map((g) => g.govde)).size).toBe(1);
});
