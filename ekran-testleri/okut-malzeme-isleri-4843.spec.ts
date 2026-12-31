import type { Page } from '@playwright/test';
import type { MalzemeIstegi } from '#paylasilan/sozlesme/stok.ts';
import { izli, ornekParca, ornekTakip } from '../istemci/src/moduller/stok/takip-ornek.ts';
import { expect, kontrolKutusu, kontroluOnayla, test, yazi130, YAZI_130 } from './ortak.ts';

// 4843: Okut'un malzeme ekranları iş sayısı artınca da okunur kalır. Operatörde satır iş, depocuda gideceği ya da geldiği yerdir; büyük kart
// satır açılınca çizilir. Al, Gönder ve İste önce ne, kaç, nereden nereye gösterir; onaylanmadan yazılmaz. Veri tarayıcıda uydurulur (ORN-).
const ist = (id: number, kod: string, ad: string) => ({ id, kod, ad });
const FREZE = ist(948431, 'ORN-F2', 'ORN Dik İşleme 2'), TORNA = ist(948432, 'ORN-T1', 'ORN Torna 1'), TASLAMA = ist(948433, 'ORN-TS', 'ORN Taşlama');
const uc = (i: { id: number; kod: string; ad: string }) => ({ konumId: i.id + 100, kod: i.kod, ad: i.ad, istasyonId: i.id });
const DEPO = { konumId: 948400, kod: 'ORN-D1', ad: 'ORN Ana depo', istasyonId: null };
const emirOf = (n: number) => ({ uretimEmriId: 9_484_300 + n, emirNo: `UE-ORN-${String(1000 + n)}`, urunAd: `ORN Flanş gövdesi uzun adlı parça ${String(n)}` });
const teslim = (n: number, ek: Record<string, unknown> = {}) => ({
  id: 9_481_000 + n, no: `ORN-TS-${String(n)}`, malzemeId: 9_482_000 + n, malzemeAd: `ORN Alüminyum levha 25x35x50 mm ${String(n)}`, miktar: '12.000', partiId: null, statuId: null,
  kaynak: DEPO, hedef: uc(FREZE), istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'ORN Kişi', kapatanAd: null, aliciAd: null,
  gonderim: '2026-12-23T10:30:00+03:00', kapanis: null, surum: 1, ...emirOf(n), ...ek,
});
const girdi = (n: number, eksik: boolean) => ({
  malzemeId: 9_483_000 + n, kod: `ORN-HM-${String(n)}`, ad: `ORN Helicoil M6 paslanmaz ${String(n)}`, birim: 'adet', birAdet: '2.000', gereken: '40.000', istasyonda: eksik ? '12.000' : '40.000', eksik,
  yerler: [], istek: null, tasinan: false,
});
// İşlerin üçte birinde gelen teslim, üçte birinde eksik, kalanı tamam; ilk iş çalışır.
const kutu = (n: number) => ({
  gelenler: Array.from({ length: n }, (_, i) => i).filter((i) => i % 3 === 0).map((i) => teslim(i)), isteklerim: [],
  gonderdiklerim: Array.from({ length: Math.min(n, 50) }, (_, i) => teslim(500 + i, { kaynak: uc(FREZE), hedef: uc(i % 2 === 0 ? TORNA : TASLAMA) })), bendenIstenenler: [], okutarakAlinanlar: [],
  istasyonlar: [FREZE], hedefIstasyonlar: [FREZE, TORNA, TASLAMA], depoKonumlari: [{ id: 948400, kod: 'ORN-D1', ad: 'ORN Ana depo' }], araAlanlar: [], buradakiIstasyonId: FREZE.id, harita: null, zemin: null,
});
const takip = (n: number) => ({ sinirda: false, satirlar: Array.from({ length: n }, (_, i) => ({ istasyonuma: false, ...ornekTakip({
  anahtar: `t${String(i)}`, no: null, malzemeAd: `ORN Alüminyum levha 25x35x50 mm ${String(i)}`, istenen: null, bekleyen: '0', isteyen: null, acilis: null, nereden: FREZE.ad, nereye: i % 2 === 0 ? TORNA.ad : TASLAMA.ad,
  depodan: false, emirNo: emirOf(i).emirNo, urun: emirOf(i).urunAd, op: null, parcalar: [ornekParca({ id: 9_481_500 + i, no: `ORN-TS-${String(500 + i)}`, miktar: '12', nereden: FREZE.ad, goturen: { ad: 'ORN Kişi', ben: true } })],
}) })) });
const isler = (n: number) => ({ isler: Array.from({ length: n }, (_, i) => ({ ...emirOf(i), opNo: 20, adimAd: 'Frezeleme', calisiyor: i === 0, kalanAdet: 20, malzemeler: [girdi(i, i % 3 === 1), girdi(1000 + i, false)] })) });
const sepet = (n: number) => ({ istasyon: FREZE, emirler: [], satirlar: Array.from({ length: n }, (_, i) => ({
  malzemeId: 9_484_000 + i, kod: `ORN-YM-${String(i)}`, ad: `ORN Deneme mil ${String(i)}`, partiId: null, partiEtiketi: `ORN-LT-${String(i)}`, statuId: null, miktar: '12.000', yolda: '0', ...emirOf(i),
  getiren: 'ORN Kişi', gelis: '2026-12-23T11:30:00+03:00', koken: 'uretim', sonraki: { istasyonId: TASLAMA.id, kod: TASLAMA.kod, ad: TASLAMA.ad, opNo: 30 }, sonrakiYok: null,
})) });
const istekler = (n: number) => Array.from({ length: n }, (_, i) => izli<MalzemeIstegi>({
  id: 9_485_000 + i, no: `ORN-MI-${String(i)}`, malzemeId: 9_486_000 + i, malzemeAd: `ORN Çelik lama 40x10 ${String(i)}`, miktar: '8.000', istasyonId: i % 2 === 0 ? FREZE.id : TORNA.id, istasyonAd: i % 2 === 0 ? FREZE.ad : TORNA.ad,
  kisiAd: 'ORN Operatör', durum: 'acik', aciklama: null, toplamaId: null, toplamaNo: null, kaynakKimligi: `orn:${String(i)}`, karsilanan: null, kapatanKisiAd: null, acilis: '2026-12-23T09:00:00+03:00', guncelleme: '2026-12-23T09:00:00+03:00', surum: 1, ...emirOf(i),
}));

async function kur(page: Page, n: number) {
  const yanit = (yol: string, json: unknown) => page.route((u) => u.pathname === `/api/stok/${yol}`, (r) => (r.request().method() === 'GET' ? r.fulfill({ json }) : r.fallback()));
  await yanit('teslim-kutusu', kutu(n));
  await yanit('teslim-kutusu/is-malzemeleri', isler(n));
  await yanit('teslim-kutusu/sepet/gelecek', { satirlar: [] });
  await yanit('teslim-kutusu/sepet', sepet(n));
  await yanit('teslim-kutusu/takip', takip(n));
  await page.route((u) => u.pathname === '/api/stok/malzeme-istekleri', (r) => {
    const l = new URL(r.request().url()).searchParams.get('durum') === 'acik' ? istekler(n) : [];
    return r.fulfill({ json: { satirlar: l, toplam: l.length, sayfa: 1, sayfaBoyu: 100 } });
  });
}
async function okutAc(page: Page, gorunum: RegExp) {
  await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
  await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: gorunum }).click();
}
const govde = (page: Page) => page.locator('.tc-pencere-govde').filter({ has: page.locator('.tc-stok-teslim-panel') });
const tasma = (page: Page) => govde(page).evaluate((e) => {
  const sag = e.getBoundingClientRect().right;
  return [e.scrollWidth - e.clientWidth, [...e.querySelectorAll('.tc-mi *, .tc-mty-takip *')].filter((x) => x.getBoundingClientRect().right > sag + 1).map((x) => x.className)];
});
// Kaydırılan boyun ekran yüksekliğine oranı (sınırlar piksel olarak aynıdır): pencerenin üstünde ileti için bırakılan pay (4870) listeyi uzatmaz.
const ekranBoyu = (page: Page) => govde(page).evaluate((e) => e.scrollHeight / window.innerHeight);

test.describe('operatör', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('4843: Gelen iş iş; çalışan iş açık, eksik ve tamam işler sayısıyla kapalı; 100 işte de kısa', async ({ page, ag, ac }) => {
    await kur(page, 100);
    await ac('/uretim-terminali');
    await okutAc(page, /^Bana gelen/);
    const bolge = page.getByRole('region', { name: 'Bana gelenler' });
    await expect(bolge.getByRole('region', { name: 'Şimdiki iş' }).getByRole('button', { expanded: true })).toContainText(emirOf(0).urunAd);
    await expect(bolge.getByRole('button', { name: /Malzemesi eksik işler 33 iş/ })).toBeVisible();
    await expect(bolge.getByRole('button', { name: /Malzemesi tamam 33 iş/ })).toBeVisible();
    expect(await tasma(page)).toEqual([0, []]);
    expect(await ekranBoyu(page), 'ekran boyu').toBeLessThan(3.9);
    // Aranan iş tek satır kalır; kapalı bölümdeki de bulunur.
    await bolge.getByRole('searchbox').or(bolge.getByRole('textbox')).first().fill('ue-orn-1001');
    await expect(bolge.locator('.tc-mi-is')).toHaveCount(1);
    expect(ag.yazmalar).toEqual([]);
  });

  test('4843: Al ve İste basınca yazmaz; kontrol kutusunda ne, iş, kaç, nereden nereye; onaylanınca bir kez yazar', async ({ page, ac }) => {
    await kur(page, 5);
    const giden: { yol: string; govde: unknown; kimlik: string | undefined }[] = [];
    await page.route((u) => /teslim-al$|is-malzemeleri\/iste$/.test(u.pathname), (r) => {
      giden.push({ yol: new URL(r.request().url()).pathname, govde: r.request().postDataJSON(), kimlik: r.request().headers()['istek-kimligi'] });
      return r.fulfill({ json: r.request().url().includes('iste') ? isler(5) : { teslim: teslim(3, { durum: 'teslim', alinan: '12.000', surum: 2 }) } });
    });
    await ac('/uretim-terminali');
    await okutAc(page, /^Bana gelen/);
    const al = page.getByRole('button', { name: `${emirOf(3).urunAd}: Al` });
    // Çift dokunuş: ikincisi kutunun neresine düşerse düşsün yazmaz.
    await al.dblclick();
    const kutusu = kontrolKutusu(page);
    await expect(kutusu.getByText('ORN Alüminyum levha 25x35x50 mm 3')).toBeVisible();
    await expect(kutusu.getByText(`${emirOf(3).urunAd} · ${emirOf(3).emirNo}`)).toBeVisible();
    await expect(kutusu.locator('.tc-stok-kontrol-kac')).toHaveText('12');
    await expect(kutusu.locator('.tc-stok-kontrol-yer')).toHaveText(/ORN Ana depo.*ORN Dik İşleme 2/);
    await expect(kutusu.locator('.tc-pencere-alt').getByRole('button').last()).toBeInViewport({ ratio: 1 });
    expect(giden, 'onaydan önce yazılmaz').toEqual([]);
    await kutusu.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(kontrolKutusu(page)).toHaveCount(0);
    expect(giden).toEqual([]);
    await al.click();
    await kontroluOnayla(page);
    await expect.poll(() => giden.length).toBe(1);
    expect(giden[0]).toMatchObject({ yol: `/api/stok/teslimler/${String(teslim(3).id)}/teslim-al`, govde: { surum: 1, alinan: '12.000' }, kimlik: expect.stringMatching(/.{20,}/) as unknown });
    await page.getByRole('button', { name: /Malzemesi eksik işler/ }).click();
    await page.getByRole('button', { name: `${emirOf(1).urunAd}: İste` }).click();
    await expect(kontrolKutusu(page).getByText('28 adet', { exact: true })).toBeVisible();
    await kontroluOnayla(page);
    await expect.poll(() => giden.length).toBe(2);
    expect(giden[1]!.govde).toMatchObject({ uretimEmriId: emirOf(1).uretimEmriId, beklenenMiktar: '28.000', kaynakKonumId: null });
  });

  for (const buyuk of [false, true]) {
    test(`4843: Elimde, Takip ve kontrol kutusu taşmaz${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ag, ac }) => {
      test.skip(buyuk && page.viewportSize()?.width !== 360, 'yazı %130 yalnız telefonda');
      if (buyuk) await yazi130(page);
      await kur(page, 30);
      await ac('/uretim-terminali');
      await okutAc(page, /^Elimdekiler/);
      const gonder = page.getByRole('button', { name: `${emirOf(0).urunAd}: Gönder` });
      await expect(gonder).toBeVisible();
      expect(await tasma(page)).toEqual([0, []]);
      expect(await ekranBoyu(page), 'ekran boyu').toBeLessThan(4.7);
      await gonder.click();
      const kutusu = kontrolKutusu(page);
      await expect(kutusu.locator('.tc-pencere-alt').getByRole('button').last()).toBeInViewport({ ratio: 1 });
      expect(await kutusu.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      await kutusu.getByRole('button', { name: 'Vazgeç' }).click();
      await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Takip/ }).click();
      // Yoldaki gönderim başkasının sırasıdır; ilk yirmisi çizilir, kalanı istenince.
      await expect(page.getByRole('region', { name: 'Başkası bekleniyor' }).locator('.tc-mty')).toHaveCount(20);
      await expect(page.getByRole('button', { name: '10 tane daha' })).toBeVisible();
      expect(await tasma(page)).toEqual([0, []]);
      expect(ag.yazmalar).toEqual([]);
    });
  }
});

test.describe('depocu', () => {
  test.use({ hesap: 'ornek.depo' });
  for (const buyuk of [false, true]) {
    test(`4843: depodan istenenler gideceği istasyona göre; iş adı sayıdan ayrı, düğme kesilmez${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
      test.skip(buyuk && page.viewportSize()?.width !== 360, 'yazı %130 yalnız telefonda');
      await kur(page, 100);
      // Depocu konumu Depo iken ekranlar depo düzenindedir.
      await page.route((u) => u.pathname === '/api/stok/teslim-kutusu', (r) => r.fulfill({ json: { ...kutu(100), buradakiIstasyonId: null, istasyonlar: [FREZE, TORNA, TASLAMA] } }));
      await ac('/stok');
      if (buyuk) await page.addStyleTag({ content: YAZI_130 });
      await okutAc(page, /^Okut$/);
      const konum = page.locator('.tc-stok-konum-satiri');
      await konum.getByRole('button', { name: 'Değiştir' }).click();
      await page.locator('[data-deger="0"]').click();
      // 5768: depocunun alt çubuğunda dört düğme vardır; Benden istenenler "Okut"tadır.
      await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Okut/ }).click();
      await page.getByRole('button', { name: 'Benden istenenler' }).click();
      const bolge = page.getByRole('region', { name: 'Benden istenenler' });
      await expect(bolge.locator('.tc-mi-is')).toHaveCount(2);
      await expect(bolge.getByText('50 iş · 50 malzeme').first()).toBeVisible();
      expect(await tasma(page)).toEqual([0, []]);
      expect(await ekranBoyu(page), 'ekran boyu').toBeLessThan(1.55);
      await bolge.getByRole('button', { name: new RegExp(FREZE.ad) }).click();
      await expect(bolge.locator('.tc-mty').first()).toContainText('ORN Operatör sizden istedi');
      const ver = bolge.locator('.tc-mty-eylem .tc-dugme').first();
      expect(await ver.evaluate((e) => e.scrollWidth - e.clientWidth), 'düğme yazısı kesilmez').toBeLessThanOrEqual(0);
      expect(await tasma(page)).toEqual([0, []]);
      const alt = await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button').evaluateAll((l) => l.filter((e) => (e.lastElementChild?.scrollWidth ?? 0) > (e.lastElementChild?.clientWidth ?? 0) + 1).map((e) => e.textContent));
      expect(alt, 'alt çubukta kesilen yazı').toEqual([]);
    });
  }
});
