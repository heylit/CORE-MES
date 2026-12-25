import { expect, test, ustCubukCakisanlar, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4870 T4b: malzeme almak, istemek ve biten parçayı göndermek işin ekranındadır; sayaç ve tuşlar yerinde kalır. Paket, stok cevapları ve
// adlar tarayıcıda uydurulur (ORN- sentetik); sunucuya yazma gitmez.
const EMIR = 9908;
const paket = {
  no: 'UE-ORN-MALZEME', opType: 'cnc', st: {}, partNo: 'ORN-PRC-4', part: 'ORN burç', rev: 'A', op: 'Op 10 · Tornalama', machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], samp: [], steps: [], tmi: { emirId: EMIR, isEmriId: 99800, opNo: 10 }, seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const YERI = { id: 11, kod: 'ORN-TORNA-1', ad: 'ORN Torna' };
const uc = (kod: string, istasyonId: number | null) => ({ konumId: 40, kod, ad: null, istasyonId });
const girdi = (malzemeId: number, ad: string, ek: object = {}) => ({ malzemeId, kod: null, ad, birim: 'adet', birAdet: '1.000', gereken: '26.000', istasyonda: '4.000', emreVerilen: '0', yolda: '0', eksik: false, tasinan: false, yerler: [], istek: null, ...ek });
const gelen = { id: 81, no: 'TS-000081', malzemeId: 901, malzemeAd: 'ORN çubuk Ø50', birim: 'adet', miktar: '22.000', surum: 1, durum: 'yolda', partiId: null, statuId: null, uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', istekId: null, aciklama: null,
  alinan: null, redNedeni: null, gonderenAd: 'Örnek Depocu', kapatanAd: null, aliciAd: null, gonderim: '2026-12-24T08:00:00Z', kapanis: null, kaynak: uc('ORN-DEPO', null), hedef: uc('ORN-TORNA-1', 11), kaliteDurumu: 'serbest' };
const parca = { malzemeId: 905, kod: 'ORN-PRC-4', ad: 'ORN burç', partiId: 5, partiEtiketi: 'ORN-L5', statuId: 2, miktar: '4.000', yolda: '0', uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', urunAd: 'ORN burç', getiren: null, gelis: null, koken: 'uretim',
  sonraki: { istasyonId: 12, kod: 'ORN-FREZE-1', ad: 'ORN Freze', opNo: 20 }, sonrakiYok: null, sonrakiAdim: null, kaliteDurumu: 'serbest' };

// Sahte stok: alınan, istenen ve gönderilen sonraki okumaya yansır.
async function terminal(page: Page, ek: object = {}): Promise<{ yazilan: string[]; okunan: string[] }> {
  const id = `ekran-malzeme-${test.info().testId}-${String(Date.now())}`;
  const kayit = { yazilan: [] as string[], okunan: [] as string[] };
  let gelenler = [gelen], cikan = [parca];
  const malzemeler = [girdi(901, 'ORN çubuk Ø50', { yolda: '22.000' }), girdi(902, 'ORN pim'), girdi(903, 'ORN conta')];
  const istek = { id: 7, no: 'MI-000007', durum: 'acik', yoldaTeslim: null };
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: id, surum: 1, govde: { ...paket, id, ...ek } }] } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { belgeler: [{ kimlik: id, surum: 1,
    govde: { id, no: paket.no, state: 'running', good: 4, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }) : r.fulfill({ json: { surum: 2 } })));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 1 } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/adim-durumu/terminal`, (r) => r.fulfill({ json: { emirId: EMIR, adimlar: [] } }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/hazirlik`, (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/is-emirleri/*/giren-siniri`, (r) => r.fulfill({ json: { giren: null, sayilan: 0, kesin: false } }));
  await page.route(`**/api/uretim-emirleri/${String(EMIR)}`, (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route(/\/api\/stok\/(teslim-kutusu|teslimler)/, (r) => {
    const yol = new URL(r.request().url()).pathname.replace('/api/stok/', '');
    if (r.request().method() === 'GET') {
      kayit.okunan.push(yol);
      switch (yol) {
        case 'teslim-kutusu': return r.fulfill({ json: { gelenler, gonderdiklerim: [], isteklerim: [], istasyonlar: [YERI], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] } });
        case 'teslim-kutusu/is-malzemeleri': return r.fulfill({ json: { isler: [{ uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', opNo: 10, adimAd: 'Tornalama', urunAd: 'ORN burç', urunKod: null, calisiyor: true, siradaki: true, kalanAdet: 26, malzemeler }] } });
        case 'teslim-kutusu/sepet': return r.fulfill({ json: { istasyon: YERI, emirler: [], satirlar: cikan } });
        case 'teslim-kutusu/sepet/gelecek': return r.fulfill({ json: { satirlar: [] } });
        case 'teslim-kutusu/istasyon-sepetleri': return r.fulfill({ json: { istasyon: YERI, gelen: { bekleyen: [], yolda: gelenler }, cikan, edilen: [] } });
        default: return r.fallback();
      }
    }
    kayit.yazilan.push(yol);
    if (yol === 'teslimler/81/teslim-al') { gelenler = []; malzemeler[0] = girdi(901, 'ORN çubuk Ø50', { istasyonda: '26.000' }); return r.fulfill({ json: { teslim: { ...gelen, durum: 'teslim', alinan: '22.000', surum: 2 } } }); }
    if (yol === 'teslim-kutusu/is-malzemeleri/iste') {
      const { malzemeId } = r.request().postDataJSON() as { malzemeId: number };
      const i = malzemeler.findIndex((m) => m.malzemeId === malzemeId);
      malzemeler[i] = { ...malzemeler[i]!, istek: istek as never };
      return r.fulfill({ json: { isler: [] } });
    }
    if (yol === 'teslimler/gonder') { cikan = []; return r.fulfill({ json: { teslim: { ...gelen, id: 82, no: 'TS-000082', malzemeId: 905, malzemeAd: 'ORN burç', miktar: '4.000', kaynak: gelen.hedef, hedef: uc('ORN-FREZE-1', 12) } } }); }
    return r.fallback();
  });
  return kayit;
}
const gorunmeyen = (page: Page, secici: string) => page.locator(secici).evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).flatMap((e) => {
  const r = e.getBoundingClientRect();
  const u = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight && u !== null && (e.contains(u) || u.contains(e)) ? [] : [(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)];
}));
const TUSLAR = '.tc-ay1-f-sag button, .tc-sp-sayi, .tc-ay1-simdi button, .tc-ay1-ritim button';
// Yazısı kutusundan taşan ya da 44 pikselden küçük düğmeler.
const bozukDugmeler = (page: Page, yer: string) => page.locator(`${yer} button`).evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null)
  .filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.right > window.innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1; }).map((e) => (e.textContent ?? '').trim()));

test.describe('işin malzemesi', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('bir gelen, iki istenen ve bir gönderilen en çok 7 dokunuşta biter; açılışta aynı okuma iki kez istenmez', async ({ page, ac, ag }) => {
    const kayit = await terminal(page);
    await ac('/uretim-terminali');
    let dokunus = 0;
    const bas = async (ad: string | RegExp, yer = page.locator('body')) => { await yer.getByRole('button', { name: ad }).filter({ visible: true }).first().click(); dokunus += 1; };
    const simdi = page.locator('.tc-ay1-simdi');
    await expect(simdi).toContainText('Malzeme geldi', { timeout: 20_000 });
    const ilk = kayit.okunan.filter((x) => x !== 'teslim-kutusu/kod-coz');
    expect(ilk.length, `açılışta okunan: ${ilk.join(', ')}`).toBe(new Set(ilk).size);
    test.info().annotations.push({ type: 'okuma', description: ilk.join(', ') });
    const kutu = page.getByRole('dialog');
    await bas('Teslim al', simdi);
    await bas('Teslim al', kutu);
    await expect(simdi).toContainText('Malzeme eksik');
    await bas('İste (2)', simdi);
    await expect(kutu.getByRole('list', { name: 'Kontrol et' }).getByRole('listitem')).toHaveCount(2);
    await bas('İste (2)', kutu);
    await expect(kutu).toHaveCount(0);
    await expect(page.getByText('2 malzeme istendi.').first()).toBeVisible();
    await bas(/^Teslim et: çıkan/);
    await bas(/^Gönder: ORN burç/);
    await bas('Gönder ve etiket bas', kutu);
    await expect.poll(() => kayit.yazilan).toEqual(['teslimler/81/teslim-al', 'teslim-kutusu/is-malzemeleri/iste', 'teslim-kutusu/is-malzemeleri/iste', 'teslimler/gonder']);
    expect(dokunus).toBeLessThanOrEqual(7);
    expect(ag.hatalar).toEqual([]);
  });

  for (const [en, boy] of [[1024, 768], [1180, 820], [1280, 800], [1440, 900]] as const) {
    test(`${String(en)}x${String(boy)}: Malzeme açıkken sayaç ve bütün tuşlar kaydırmadan görünür`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      await terminal(page, { part: 'ORN uzun adlı yataklı flanşlı bağlantı burcu' });
      await ac('/uretim-terminali');
      await expect(page.locator('.tc-ay1-simdi')).toContainText('Malzeme geldi', { timeout: 20_000 });
      expect(await gorunmeyen(page, TUSLAR)).toEqual([]);
      expect(await bozukDugmeler(page, '.tc-ay1-ritim')).toEqual([]);
      await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: 'Malzeme' }).click();
      const yer = (await page.locator('.tc-ay1-yan').count()) > 0 ? '.tc-ay1-yan' : '[role="dialog"]';
      await expect(page.locator(`${yer} .tc-ay1-malzeme`)).toBeVisible();
      if (yer === '.tc-ay1-yan') expect(await gorunmeyen(page, TUSLAR), 'panelde Malzeme varken').toEqual([]);
      expect(await bozukDugmeler(page, `${yer} .tc-ay1-malzeme`)).toEqual([]);
    });
  }

  // 5113: simge düğmenin kenarına dayanmaz, yanındakiyle aynı hizadadır ve "Basılı tut" yazıya binmez; panel açıkken de kapalıyken de.
  for (const [en, boy, buyuk] of [[1024, 768, false], [1180, 820, false], [1280, 800, false], [1366, 768, false], [1536, 730, false], [1706, 900, false], [1920, 1080, false], [1280, 800, true], [1706, 900, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: durum düğmelerinde simge ve yazı ortada, aynı hizada`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await terminal(page);
      await ac('/uretim-terminali');
      const dugmeler = page.locator('.tc-ay1-f-sag .tc-orblar .tc-orb');
      await expect(dugmeler).toHaveCount(3, { timeout: 20_000 });
      // Çalışma hâli ayrı okunur; gelene kadar "İşi Başlat" durur ve ölçü ona ait olur.
      await expect(dugmeler.first()).toContainText('Durdur');
      const olc = () => dugmeler.evaluateAll((l) => {
        const k = l.map((e) => {
          const [d, s, y, i] = [e, e.querySelector('.tc-orb-yuz .tc-simge')!, e.querySelector('.tc-orb-etiket')!, e.querySelector('.tc-orb-ipucu')!].map((x) => x.getBoundingClientRect());
          return { ad: (e.textContent ?? '').trim(), ust: s!.top - d!.top, alt: d!.bottom - y!.bottom, yan: Math.min(y!.left - d!.left, d!.right - y!.right), binen: y!.bottom - i!.top, ipucu: d!.bottom - i!.bottom, simge: s!.top, kayik: Math.max(...[s!, y!, i!].filter((x) => x.width > 0).map((x) => Math.abs((x.left + x.right - d!.left - d!.right) / 2))), solgun: getComputedStyle(e.querySelector('.tc-orb-yuz')!).color === 'rgb(255, 255, 255)' };
        });
        return k.flatMap((x) => (x.ust < 8 || Math.abs(x.ust - x.alt) > 6 || x.yan < 2 || x.binen > 1 || x.ipucu < 2 || x.kayik > 1.5 || x.solgun || Math.abs(x.simge - k[0]!.simge) > 1 ? [x] : []));
      });
      expect(await olc()).toEqual([]);
      const kapat = page.getByRole('button', { name: 'Paneli kapat' });
      if (await kapat.count()) { await kapat.click(); await expect(kapat).toHaveCount(0); expect(await olc(), 'panel kapalı').toEqual([]); }
    });
  }

  for (const [en, boy, buyuk] of [[360, 780, false], [360, 780, true], [740, 360, false], [768, 1024, false]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: Malzeme ve Gönder yana taşmaz, düğmeler tamdır`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g360', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await terminal(page);
      await ac('/uretim-terminali');
      const adimlar = page.getByRole('navigation', { name: 'İş adımları' });
      for (const ad of ['Malzeme', 'Gönder']) {
        await adimlar.getByRole('button', { name: new RegExp(`^${ad}`) }).click({ timeout: 20_000 });
        await expect(page.getByRole('heading', { name: ad, exact: true })).toBeVisible();
        await expect(page.locator('.tc-ay1-malzeme .tc-isim-satir').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        expect(await bozukDugmeler(page, '.tc-ay1-malzeme')).toEqual([]);
        await page.locator('.tc-ay1-geri-basligi button').click();
      }
    });
  }

  test('1024x768: uzun istasyon, makine ve emir numarasında üst çubuğun düğmeleri üst üste binmez, iş bilgileri ekranda kalır', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
    await page.setViewportSize({ width: 1024, height: 768 });
    await terminal(page, { mc: 'ORN-MAK-UZUN-KODLU-00040', part: 'ORN-PARCA-UZUN-KODLU-00091' });
    await ac('/uretim-terminali');
    await expect(page.locator('.tc-ay1-simdi')).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => {
      for (const e of document.querySelectorAll('.tc-ay1-yer:not(.tc-ay1-kisi-kalem) .tc-ay1-yer-kod')) e.textContent = 'ORN-TORNA-UZUN-KOD-00039';
      document.querySelector('.tc-ik-alan h2')!.textContent = 'ORN.P.UZUNKOD.00097-MM-ORN-00005-26-12-013';
    });
    await page.waitForTimeout(300);
    expect(await ustCubukCakisanlar(page)).toEqual([]);
    expect(await gorunmeyen(page, '.tc-ay1-kabukta .tc-ay1-ust > *:not(.tc-ay1-bosluk)')).toEqual([]);
    expect(await gorunmeyen(page, '.tc-ik-alan > *')).toEqual([]);
  });

  test('yazı %130: görünüm en üstten açılır; dik tablette görev hangi malzeme olduğunu yazar', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g1280', 'genişte görünüm panelde açılır');
    await yazi130(page);
    await terminal(page);
    await ac('/uretim-terminali');
    const simdi = page.locator('.tc-ay1-simdi');
    await expect(simdi).toContainText('Malzeme geldi', { timeout: 20_000 });
    await page.locator('.tc-ay1-gorunum').evaluate((e) => { e.scrollTop = 40; });
    if (bilgi.project.name === 'g768') await expect(simdi.getByText('ORN çubuk Ø50, 22 adet')).toBeVisible();
    await page.getByRole('navigation', { name: 'İş adımları' }).getByRole('button', { name: /^Malzeme/ }).click();
    await expect(page.locator('.tc-ay1-malzeme .tc-isim-satir').first()).toBeVisible();
    expect(await page.locator('.tc-ay1-gorunum').evaluate((e) => e.scrollTop)).toBe(0);
  });

  test('iş yokken Malzeme düğmesi bekleyen sayısını yazar', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g1280', 'genişte düğme alt sıradadır');
    await terminal(page);
    await page.route(/\/api\/arkon\/belgeler\/(pkgs|results)(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [] } }));
    await ac('/uretim-terminali');
    await page.getByRole('button', { name: 'Malzeme (2)' }).click({ timeout: 20_000 });
    await expect(page.locator('.tc-isim-satir')).toHaveCount(2);
  });

  test('1280x800, panel açık: hedef dolunca "işi bitir" yazısı tuşundan taşmaz', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
    await terminal(page, { target: 4 });
    await ac('/uretim-terminali');
    const tus = page.locator('.tc-ay1-tuslar[data-hedef-doldu] > .tc-orb').first();
    await expect(tus).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.tc-ay1-yan')).toBeVisible();
    expect(await tus.evaluate((e) => { const k = e.getBoundingClientRect(); return [...e.querySelectorAll<HTMLElement>('.tc-orb-yuz, .tc-orb-etiket, .tc-orb-ipucu')].filter((c) => c.offsetParent !== null)
      .filter((c) => { const r = c.getBoundingClientRect(); return r.top < k.top - 0.5 || r.bottom > k.bottom + 0.5; }).map((c) => c.className); })).toEqual([]);
  });
});
