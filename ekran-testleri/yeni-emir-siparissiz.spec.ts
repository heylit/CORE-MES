import { randomUUID } from 'node:crypto';
import type { Page, Response } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { alan, liste, sayi, siparisGovdesi } from './benzetim/senaryolar/uretim.ts';
import { istemciAc } from './benzetim/tiklama/istemci.ts';
import { firmaAc, kartAc, tesisGunu, tesisKur } from './benzetim/tiklama/hazirlik.ts';
import type { Istasyon, Kurulum } from './benzetim/tiklama/hazirlik.ts';
import { rastgeleUret } from './benzetim/tohum.ts';

// 5463: projede ürünün onaylı siparişi yokken form satır istiyor, seçecek alan göstermiyordu; emir açılamıyordu. Gerçek sunucuda kendi
// rotası olan yarı mamulleriyle bir mamul açılır; proje, satır ve alt parçalar ekrandan değil kayıttan okunur.
test.use({ hesap: 'ornek.yonetici' });
test.describe.configure({ timeout: 120_000 });
const PLANLAMA = 'ornek.planlama';
const MUDUR = 'ornek.mudur';
const SIPARISSIZ = 'Bu projede bu ürünün onaylı siparişi yok. Emir projeye bağlanır, siparişe bağlanmaz.';
type Playwright = Parameters<typeof istemciAc>[0];

// Üreticinin kod uzayı dardır; aynı veritabanında yinelenen koşular aynı makine ya da kart kodunu çekmesin diye kod koşuya özeldir.
const kurulumAc = (playwright: Playwright, tohum: string): Kurulum => {
  const kosu = randomUUID().slice(0, 8).toUpperCase();
  let sira = 0;
  const kod = (tur: string): string => `BNZ-${tur.toUpperCase()}-${kosu}${String((sira += 1)).padStart(3, '0')}`;
  // saat-serbest: teslim ve sipariş tarihi yalnız ileride olsun diye bugünden sayılır; sonuç tarihe bağlı değil.
  return { i: istemciAc(playwright), r: { ...rastgeleUret(5463).kol(tohum), kod }, bugun: tesisGunu() };
};

async function rotaAc({ i }: Kurulum, malzemeNo: number, istasyon: Istasyon, girenler: readonly (readonly [number, number][])[]): Promise<void> {
  const tip = sayi(liste(await i.oku(PLANLAMA, '/rota/secenekler'), 'operasyonTipleri').find((x) => alan(x, 'kod') === 'TRN'), 'id');
  const c = await i.dene(PLANLAMA, `/rota/urunler/${String(malzemeNo)}/taslak-ac`, { kaynak: { tur: 'bos' } });
  // Onaylanan kartın taslağını sunucunun dakikalık taraması da açabilir; varsa onunla sürülür.
  const id = c.durum === 200 ? sayi(c.govde, 'id') : sayi(liste(await i.oku(PLANLAMA, `/rota/urunler/${String(malzemeNo)}`), 'revizyonlar').find((x) => alan(x, 'durum') === 'taslak'), 'id');
  const yol = `/rota/revizyonlar/${String(id)}`;
  const kayit = await i.yaz(PLANLAMA, `${yol}/kaydet`, {
    surum: sayi(await i.oku(PLANLAMA, yol), 'revizyon', 'surum'), aciklama: null,
    adimlar: girenler.map((g, n) => ({
      opNo: null, operasyonTipiId: tip, ad: `Adım ${String(n + 1)}`, kaynak: { tur: 'makine', id: istasyon.makineId }, ayarSuresiDk: 10, birimSureDk: 1,
      bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
      adaylar: [], bilesenler: g.map(([no, miktar]) => ({ malzemeId: no, miktar, fireYuzde: 0 })), yanUrunler: [],
    })),
  });
  const onayda = await i.yaz(PLANLAMA, `${yol}/onaya-gonder`, { surum: sayi(kayit, 'surum') });
  await i.yaz(MUDUR, `${yol}/onayla`, { surum: sayi(onayda, 'surum'), yururlugeAl: true });
}

// Mamul iki yarı mamul kullanır; birincisinin kendi yarı mamulü vardır. Dördünün de rotası yürürlüktedir (2 + 1 + 1 + 2 = 6 adım).
async function mamulKur(k: Kurulum) {
  const t = await tesisKur(k);
  const ham = await kartAc(k, 'hammadde');
  const dip = await kartAc(k, 'yarimamul');
  const bir = await kartAc(k, 'yarimamul');
  const iki = await kartAc(k, 'yarimamul');
  const mamul = await kartAc(k, 'mamul');
  await rotaAc(k, dip.no, t.torna, [[[ham.no, 1]]]);
  await rotaAc(k, bir.no, t.torna, [[[dip.no, 1]], []]);
  await rotaAc(k, iki.no, t.torna, [[[ham.no, 1]]]);
  await rotaAc(k, mamul.no, t.freze, [[[bir.no, 1]], [[iki.no, 2]]]);
  return { mamul, dip };
}

async function siparissizProje(k: Kurulum): Promise<{ id: number; kod: string }> {
  const firma = await firmaAc(k, 'musteri');
  const p = await k.i.yaz(PLANLAMA, '/projeler', { ad: k.r.kod('proje'), kategori: 'PRJ', firmaId: firma.id });
  return { id: sayi(p, 'id'), kod: String(alan(p, 'kod')) };
}

// Onaylı siparişi olan proje; siparişin tek satırı verilen malzemedir.
async function siparisliProje(k: Kurulum, malzemeNo: number): Promise<{ id: number; kod: string; siparisId: number; satirId: number }> {
  const firma = await firmaAc(k, 'musteri');
  const termin = '2031-03-14';
  const sip = await k.i.yaz(MUDUR, '/siparisler/ekle', siparisGovdesi(firma.id, k.r.kod('ms'), k.bugun, termin, malzemeNo, 12, '100'));
  const siparisId = sayi(sip, 'id');
  await k.i.yaz(MUDUR, `/siparisler/${String(siparisId)}/onayla`, { surum: sayi(sip, 'surum') });
  const p = await k.i.yaz(PLANLAMA, `/projeler/siparisten/${String(siparisId)}/ac`, { kod: k.r.kod('p').replace(/-/g, '.'), ad: k.r.kod('proje'), baslangic: k.bugun, bitis: termin, aciklama: null });
  return { id: sayi(p, 'id'), kod: String(alan(p, 'kod')), siparisId, satirId: sayi(await k.i.oku(PLANLAMA, `/siparisler/${String(siparisId)}`), 'satirlar', 0, 'id') };
}

async function sec(page: Page, alanAdi: string, metin: string): Promise<void> {
  await page.getByRole('dialog', { name: 'Yeni üretim emri' }).getByRole('button', { name: alanAdi, exact: true }).click();
  await page.getByRole('combobox', { name: `${alanAdi} ara` }).fill(metin);
  await page.getByRole('listbox', { name: alanAdi }).getByRole('option').filter({ hasText: metin }).click();
}

async function formDoldur(page: Page, ac: (yol: string) => Promise<void>, mamulKod: string, projeKod: string) {
  await ac('/uretim-emirleri?yeni=1');
  const form = page.getByRole('dialog', { name: 'Yeni üretim emri' });
  await sec(page, 'Ürün', mamulKod);
  await sec(page, 'Proje', projeKod);
  await form.getByRole('textbox', { name: 'Miktar', exact: true }).fill('7');
  const kutu = form.getByRole('checkbox', { name: /Çok katmanlı/ });
  await expect(kutu).toBeVisible({ timeout: 30_000 });
  await kutu.check();
  await expect(form.getByText(/^Çok katmanlı emir partilere bölünemez/)).toBeVisible();
  return form;
}

async function olustur(page: Page): Promise<Response> {
  const cevap = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/emre-kopyala'));
  await page.getByRole('dialog', { name: 'Yeni üretim emri' }).getByRole('button', { name: 'Emri oluştur' }).click();
  return cevap;
}

async function emir(k: Kurulum, id: number) {
  const e = alan(await k.i.oku(PLANLAMA, `/adimli-emirler/${String(id)}`), 'emir');
  return { adet: alan(e, 'adet'), projeId: alan(e, 'projeId'), satirId: alan(e, 'siparisSatiriId'), adim: liste(e, 'isEmirleri').length };
}

for (const buyuk of [false, true]) {
  test(`siparişi olmayan projeyle çok katmanlı emir açılır${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac, ag, playwright }) => {
    test.skip(buyuk && page.viewportSize()!.width !== 360, '%130 yazı yalnız 360 px');
    if (buyuk) await yazi130(page);
    const k = kurulumAc(playwright, 'bos');
    const { mamul } = await mamulKur(k);
    const proje = await siparissizProje(k);
    const form = await formDoldur(page, ac, mamul.kod, proje.kod);
    await expect(form.getByText(SIPARISSIZ)).toBeVisible();
    await expect(form.getByRole('button', { name: 'Sipariş satırı', exact: true })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await expect.poll(() => form.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth), { message: 'pencere gövdesi yatay taşıyor' }).toBeLessThanOrEqual(0);
    const c = await olustur(page);
    expect(c.status(), await c.text()).toBe(200);
    // Pencere emir listesi yenilenince kapanır; dolu veritabanında bu beş saniyeyi aşabilir.
    await expect(form).toHaveCount(0, { timeout: 30_000 });
    expect(await emir(k, sayi(await c.json(), 'uretimEmriId'))).toEqual({ adet: 7, projeId: proje.id, satirId: null, adim: 6 });
    expect(ag.hatalar).toEqual([]);
    await k.i.kapat();
  });
}

test('projede yalnız başka ürünün siparişi varken seviye 1 ve ayrı emir: ana ve alt emir aynı projeye, siparişe bağsız açılır', async ({ page, ac, ag, playwright }) => {
  const k = kurulumAc(playwright, 'baska');
  const { mamul, dip } = await mamulKur(k);
  const proje = await siparisliProje(k, (await kartAc(k, 'mamul')).no);
  const form = await formDoldur(page, ac, mamul.kod, proje.kod);
  await expect(form.getByText(SIPARISSIZ)).toBeVisible();
  await form.getByRole('group', { name: 'Patlatma seviyesi' }).getByRole('button', { name: 'Seviye 1' }).click();
  await form.getByRole('checkbox', { name: new RegExp(`^${dip.kod} .*ayrı emir aç$`) }).check();
  const c = await olustur(page);
  expect(c.status(), await c.text()).toBe(200);
  const govde: unknown = await c.json();
  expect(await emir(k, sayi(govde, 'uretimEmriId'))).toEqual({ adet: 7, projeId: proje.id, satirId: null, adim: 5 });
  const altlar = liste(govde, 'altEmirler');
  expect(altlar).toHaveLength(1);
  expect(await emir(k, sayi(altlar[0], 'uretimEmriId'))).toEqual({ adet: 7, projeId: proje.id, satirId: null, adim: 1 });
  expect(ag.hatalar).toEqual([]);
  await k.i.kapat();
});

test('tek satırlı projede emir o satıra bağlı açılır', async ({ page, ac, ag, playwright }) => {
  const k = kurulumAc(playwright, 'satirli');
  const { mamul } = await mamulKur(k);
  const proje = await siparisliProje(k, mamul.no);
  const form = await formDoldur(page, ac, mamul.kod, proje.kod);
  await expect(form.getByText(SIPARISSIZ)).toHaveCount(0);
  const c = await olustur(page);
  expect(c.status(), await c.text()).toBe(200);
  expect(await emir(k, sayi(await c.json(), 'uretimEmriId'))).toEqual({ adet: 7, projeId: proje.id, satirId: proje.satirId, adim: 6 });
  expect(ag.hatalar).toEqual([]);
  await k.i.kapat();
});

test('projenin siparişi taslağa dönmüşse sunucunun nedeni görünür, form dolu kalır', async ({ page, ac, playwright }) => {
  const k = kurulumAc(playwright, 'taslak');
  const { mamul } = await mamulKur(k);
  // Rotası olmayan kart: onayı geri almayı engelleyecek başlamış iş açılmaz.
  const proje = await siparisliProje(k, (await kartAc(k, 'mamul')).no);
  const yol = `/siparisler/${String(proje.siparisId)}`;
  await k.i.yaz(MUDUR, `${yol}/onay-geri-al`, { surum: sayi(await k.i.oku(MUDUR, yol), 'surum'), neden: 'ORN deneme' });
  const form = await formDoldur(page, ac, mamul.kod, proje.kod);
  const c = await olustur(page);
  expect(c.status(), await c.text()).toBe(409);
  await expect(page.getByRole('region', { name: 'Bildirimler' }).getByText(/onayı geri alındı; sipariş yeniden onaylanınca emir açılır/)).toBeInViewport();
  await expect(form.getByRole('textbox', { name: 'Miktar', exact: true })).toHaveValue('7');
  await expect(form.getByRole('button', { name: 'Proje', exact: true })).toContainText(proje.kod);
  await k.i.kapat();
});
