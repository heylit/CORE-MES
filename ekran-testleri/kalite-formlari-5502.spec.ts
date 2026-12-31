import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { AletAyrintiCevabi } from '#paylasilan/sozlesme/kalibrasyon.ts';
import type { KmTedarikciOnaylariCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: "Alet ekle", "Kalibrasyon kaydet" ve tedarikçi "Onay ekle" ortak özetli formda. Yazan uçlar sahte değildir, kayıt örnek veritabanına yazılır.
test.use({ hesap: 'ornek.kalite' });

const oku = async <T,>(page: Page, yol: string): Promise<T> => {
  const c = await page.request.get(`${ADRES}/api${yol}`);
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as T;
};
const gidenler = (page: Page, son: RegExp): string[] => {
  const istekler: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && son.test(r.url())) istekler.push(r.postData() ?? ''); });
  return istekler;
};
const buyukYazi = async (page: Page) => { if (page.viewportSize()!.width === 360) await yazi130(page); };

test('alet ekle ve kalibrasyon kaydet: uyarı ilk basışta geçilmez, her kayıt bir kez yazılır', async ({ page, ac }) => {
  await buyukYazi(page);
  const giden = gidenler(page, /\/olcu-aletleri(\/\d+\/kalibrasyon-kaydet)?$/);
  const no = `ORN-${randomUUID().slice(0, 8)}`;
  await ac('/kalibrasyon?yeni=1');
  const p = page.getByRole('dialog', { name: 'Alet ekle' });
  const kaydet = p.getByRole('button', { name: /^(Kaydet|Yine de kaydet)/ });
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  await kaydet.click();
  await expect(p.getByLabel(/^Alet no/)).toBeFocused();
  await p.getByLabel(/^Alet no/).fill(no);
  await p.getByLabel(/^Tür/).selectOption({ index: 1 });
  await p.getByLabel('İlk kalibrasyon kaydını da ekle').check();
  await p.getByLabel(/^Sonuç/).selectOption('uygun');
  await p.getByLabel(/^Sertifika no/).press('Control+Enter');
  await expect(p.getByText('Sertifika numarası boş; varsa yazın.')).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(giden).toEqual([]);
  await p.getByLabel(/^Sertifika no/).fill('ORN-S-1');
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  expect(giden).toHaveLength(1);

  const { aletler } = await oku<{ aletler: { id: number; no: string }[] }>(page, '/olcu-aletleri');
  const id = aletler.find((a) => a.no.toLocaleLowerCase('tr-TR') === no.toLocaleLowerCase('tr-TR'))!.id;
  await ac(`/kalibrasyon?alet=${String(id)}&form=kalibrasyon`);
  const k = page.getByRole('dialog', { name: /^Kalibrasyon kaydet/ });
  const yaz = k.getByRole('button', { name: /^(Kaydet|Yine de kaydet)/ });
  await k.getByLabel(/^Sonuç/).selectOption('uygunsuz');
  await expect(k.getByText('Uygunsuz sonuç aleti kullanım dışı bırakır.')).toBeVisible();
  await k.getByLabel(/^Sertifika no/).fill('ORN-S-2');
  await yaz.click();
  // Bugün ilk kayıt yazıldı: ikinci kayıt uyarıyla geçer.
  await expect(k.getByText(/tarihli bir kayıt zaten var; ikinci kayıt eklenecek\.$/)).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(giden).toHaveLength(1);
  // Çift dokunuş uyarıyı geçmesin diye ikinci basış 600 ms sonra sayılır; sayılana kadar yeniden basılır.
  await expect(async () => {
    if (await yaz.count() > 0) await yaz.click({ timeout: 1000 });
    await expect(k).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  expect(giden).toHaveLength(2);
  const { sonKayitlar } = await oku<AletAyrintiCevabi>(page, `/olcu-aletleri/${String(id)}`);
  expect(sonKayitlar.map((s) => s.sertifikaNo).sort()).toEqual(['ORN-S-1', 'ORN-S-2']);
});

// Örnek veride firmaya bağlı kalite kaydı yoktur; yalnız bu kayıt sahtedir.
async function onayEkleAc(page: Page, ac: (yol: string) => Promise<void>, firmaId: number) {
  await page.route(/\/api\/kalite-merkezi\/degisiklikler/, async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { surum: number; degisiklikler: unknown[] };
    g.degisiklikler.push({ surum: g.surum, koleksiyon: 'sup', kimlik: 'orn-5502', govde: { kod: 'ORN-5502', ad: 'ORN 5502', firmaId: firmaId } });
    await r.fulfill({ response: c, json: g });
  });
  await ac('/kalite-merkezi/tedarikciler');
  await page.getByRole('table', { name: 'Tedarikçi karnesi' }).getByRole('row').filter({ hasText: 'ORN-5502' }).click();
  await page.getByRole('dialog', { name: /ORN 5502/ }).getByRole('button', { name: 'Düzenle' }).click();
  const kip = page.getByRole('button', { name: 'Tüm alanları göster' }), adim = page.getByRole('button', { name: /Onaylar/ });
  await expect(kip.or(adim).first()).toBeVisible();
  if (await kip.count() > 0) await kip.click();
  await adim.click();
  await page.getByRole('button', { name: 'Onay ekle' }).click();
}

test('tedarikçiye müşteri onayı: eksikler alanında yazar, onay listeye bir kez girer', async ({ page, ac }) => {
  await buyukYazi(page);
  const giden = gidenler(page, /\/tedarikci-onaylari\/kaydet$/);
  const { firmalar } = await oku<{ firmalar: { id: number; ad: string }[] }>(page, '/kalite-merkezi/tedarikci-firmalari');
  const firma = firmalar[{ 360: 0, 768: 1, 1280: 2 }[page.viewportSize()!.width] ?? 0] ?? firmalar[0]!;
  const not = `ORN ${randomUUID().slice(0, 8)}`;
  await onayEkleAc(page, ac, firma.id);
  const p = page.getByRole('dialog', { name: 'Onay ekle' });
  const kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await p.getByLabel(/^Onay türü/).selectOption('musteri');
  await p.getByLabel(/^Durum/).selectOption('sartli');
  await expect(kaydet).toHaveText('Kaydet (3 eksik)');
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  await kaydet.click();
  await expect(p.getByLabel(/^Müşteri/)).toBeFocused();
  await expect(p.getByText('Şartlı onayda şart yazılmalıdır.')).toBeAttached();
  expect(giden).toEqual([]);
  await p.getByLabel(/^Müşteri/).selectOption({ index: 1 });
  await p.getByLabel('Bütün kategoriler').check();
  await p.getByLabel(/^Şart/).fill(not);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  expect(giden).toHaveLength(1);
  const { onaylar } = await oku<KmTedarikciOnaylariCevabi>(page, `/kalite-merkezi/tedarikci-onaylari?firmaId=${String(firma.id)}`);
  expect(onaylar.filter((o) => o.aciklama === not).map((o) => [o.tur, o.durum, o.kapsamTumu])).toEqual([['musteri', 'sartli', true]]);
});

test('şirket onayı yarıda kalırsa yazılan ve kalan kategoriler okunur, yazı büyükken de taşmaz', async ({ page, ac }) => {
  await buyukYazi(page);
  const agac = ['Isıl işlem', 'Yüzey işlem ve kaplama', 'Taşlama', 'Lazer markalama'].map((ad, i) => ({ tur: 'hizmet', kod: `orn${String(i)}`, ad: `ORN ${ad}`, ustAd: 'Hizmet', aktif: true }));
  await page.route(/\/api\/kalite-merkezi\/kategori-onaylari\?/, (r) => r.fulfill({ json: { firmaAskida: null, onaylar: [], agac } }));
  const giden: string[] = [];
  await page.route(/\/api\/kalite-merkezi\/kategori-onaylari\/karar$/, (r) => {
    const { kategoriKodu } = r.request().postDataJSON() as { kategoriKodu: string };
    giden.push(kategoriKodu);
    return giden.length === 2 ? r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Bu kategorinin kararı başkası tarafından yazılmış.' } }) : r.fulfill({ json: { surum: 1 } });
  });
  const { firmalar } = await oku<{ firmalar: { id: number }[] }>(page, '/kalite-merkezi/tedarikci-firmalari');
  await onayEkleAc(page, ac, firmalar[0]!.id);
  const p = page.getByRole('dialog', { name: 'Onay ekle' });
  for (const d of agac) await p.getByLabel(`Hizmet › ${d.ad}`).check();
  const kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await kaydet.click();
  await expect(p.getByText('Yazıldı: ORN Isıl işlem. Yazılmadı: ORN Yüzey işlem ve kaplama, ORN Taşlama, ORN Lazer markalama. ORN Yüzey işlem ve kaplama: Bu kategorinin kararı başkası tarafından yazılmış.')).toBeInViewport({ ratio: 1 });
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kaydet.click();
  await expect(p).toHaveCount(0);
  expect(giden).toEqual(['orn0', 'orn1', 'orn1', 'orn2', 'orn3']);
});
