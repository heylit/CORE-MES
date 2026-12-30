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

test('tedarikçiye müşteri onayı: eksikler alanında yazar, onay listeye bir kez girer', async ({ page, ac }) => {
  await buyukYazi(page);
  const giden = gidenler(page, /\/tedarikci-onaylari\/kaydet$/);
  const { firmalar } = await oku<{ firmalar: { id: number; ad: string }[] }>(page, '/kalite-merkezi/tedarikci-firmalari');
  const firma = firmalar[{ 360: 0, 768: 1, 1280: 2 }[page.viewportSize()!.width] ?? 0] ?? firmalar[0]!;
  // Örnek veride firmaya bağlı kalite kaydı yoktur; yalnız bu kayıt sahtedir.
  await page.route(/\/api\/kalite-merkezi\/degisiklikler/, async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { surum: number; degisiklikler: unknown[] };
    g.degisiklikler.push({ surum: g.surum, koleksiyon: 'sup', kimlik: 'orn-5502', govde: { kod: 'ORN-5502', ad: 'ORN 5502', firmaId: firma.id } });
    await r.fulfill({ response: c, json: g });
  });
  const not = `ORN ${randomUUID().slice(0, 8)}`;
  await ac('/kalite-merkezi/tedarikciler');
  await page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: 'ORN-5502' }).getByRole('button', { name: 'Düzenle' }).first().click();
  const kip = page.getByRole('button', { name: 'Tüm alanları göster' }), adim = page.getByRole('button', { name: /Onaylar/ });
  await expect(kip.or(adim).first()).toBeVisible();
  if (await kip.count() > 0) await kip.click();
  await adim.click();
  await page.getByRole('button', { name: 'Onay ekle' }).click();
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
