import { expect, test } from './ortak.ts';
import type { Page, TestInfo } from '@playwright/test';

// 4718: kalite istasyonunda lot kararının yanında kabul edilen adet sorulur; kararı veremeyen rolde sorulmaz. Paket ORN- sentetik.
const paket = {
  id: 'ekran-4718', no: 'UE-ORN-4718', opType: 'cnc', st: {}, partNo: 'ORN-PRC-3', part: 'ORN burç', rev: 'A', op: 'Op 30 · Son kontrol',
  machine: 'ORN-KONTROL', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [],
  primary: null, plan: [], steps: [], seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};

async function baslat(page: Page, bilgi: TestInfo, ac: (yol: string) => Promise<unknown>, ek: { tmi?: object; sonuc?: object } = {}): Promise<void> {
  test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-KONTROL')); });
  const p = { ...paket, id: `${paket.id}-${bilgi.testId}-${String(bilgi.retry)}-${String(bilgi.repeatEachIndex)}-${String(process.pid)}`, ...(ek.tmi ? { tmi: ek.tmi } : {}) };
  if (ek.sonuc) {
    await page.route(/\/api\/arkon\/belgeler\/results(\/.*)?(\?.*)?$/, (r) => {
      const govde = { id: p.id, no: p.no, state: 'queued', good: 0, scrap: 0, meas: {}, pins: [], at: 1, ...ek.sonuc };
      if (r.request().method() !== 'GET') return r.fulfill({ json: { surum: 2 } });
      return r.fulfill({ json: /results\//.test(r.request().url()) ? { belge: { kimlik: p.id, surum: 1, govde } } : { belgeler: [{ kimlik: p.id, surum: 1, govde }] } });
    });
  }
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1, govde: p }] } }));
  await ac('/uretim-terminali');
  await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
  await expect(page.getByRole('button', { name: /Durdur/ }).first()).toBeVisible();
}

test.describe('kaliteci', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('kabul edilen adet kalanla önerilir; kusurlu düşer, kalandan fazlası Kabul\'ü kapatır', async ({ page, ac }, bilgi) => {
    await baslat(page, bilgi, ac);
    const lot = page.getByRole('region', { name: 'Lot kararı' });
    await lot.getByLabel('Bulunan Majör kusurlu').fill('1');
    await expect(lot.getByText('Kabul edilince 29 parça adıma sağlam yazılır.')).toBeVisible();
    await expect(lot.getByRole('button', { name: 'Kabul' })).toBeEnabled();
    await lot.getByLabel('Kabul edilen adet').fill('31');
    await expect(lot.getByText('En çok 30 parça kabul edilir.')).toBeVisible();
    await expect(lot.getByRole('button', { name: 'Kabul' })).toBeDisabled();
  });
});

test.describe('karar yetkisi olmayan operatör', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const [en, boy] of [[1280, 1000], [768, 1024], [360, 780]] as const) {
    test(`${String(en)}: lot kararı ve kabul adedi yok; sayım yetkisiyle sağlam yazar`, async ({ page, ac }, bilgi) => {
      await page.setViewportSize({ width: en, height: boy });
      // Sentetik iş sunucuda yoktur: gerçek uç sayımı reddeder, ekran da az sonra sayıyı geri alır.
      await page.route('**/api/arkon/kayitlar/counts/ekle', (r) => r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } }));
      await baslat(page, bilgi, ac);
      const lot = page.getByRole('region', { name: 'Lot kararı' });
      await expect(lot.getByText('Bu rol lot kararı veremez')).toBeVisible();
      await expect(lot.getByLabel('Kabul edilen adet')).toHaveCount(0);
      await expect(lot.getByRole('button')).toHaveCount(0);
      const sayim = page.getByRole('region', { name: 'Sayım' });
      // 5621: her kartın başlığında simge adın yanındadır, sayı yazısı sağdadır; bitişmez. Stil kuralı silinirse düşer.
      for (const kart of ['Gelen numuneler', 'Lot kararı', 'Sayım']) {
        const [simge, ad, sayi] = await Promise.all(['.tc-simge', '.tc-ay1-ust-yazi', 'small'].map(async (x) => (await page.getByRole('region', { name: kart }).locator(`.tc-ay1-toplu-ust > ${x}`).boundingBox())!));
        const orta = (k: { y: number; height: number }) => k.y + k.height / 2;
        expect(Math.abs(orta(simge!) - orta(ad!)), kart).toBeLessThanOrEqual(3);
        expect(Math.abs(orta(sayi!) - orta(ad!)), kart).toBeLessThanOrEqual(3);
        expect(sayi!.x - (ad!.x + ad!.width), kart).toBeGreaterThanOrEqual(8);
      }
      await sayim.getByLabel('Sağlam adet').fill('4');
      await sayim.getByRole('button', { name: 'Sağlam yaz' }).click();
      await expect(sayim.getByText('26 parça yazılmadı')).toBeVisible();
    });
  }
});

// 5572: kabul edilmiş ama parçası stokta kırmızı kalmış lotun düğmesi ve nedeni kartın kutusunda kalır; uygunsuzluk tutuyorsa düğme kapalıdır.
test.describe('kabul edilen lotun yeniden kararı', () => {
  test.use({ hesap: 'ornek.kalite' });
  const ESKI = 'Lotta açık uygunsuzluk (NCR) var; kabul edilen parça stokta red kaldı. Uygunsuzluk kapanınca kararı yeniden verin.';
  const ENGEL = 'Lotta açık uygunsuzluk (NCR) var; kapanınca karar yeniden verilebilir.', KALAN = 'Kabul edilen lotun 5 parçası stokta red duruyor; yeniden kabul edilince serbest kalır.';
  const karar = (n: number, ne: 'ret' | 'kabul') => ({ karar: ne, bulunan: { Kritik: 0, Majör: ne === 'ret' ? 2 : 0, Minör: 0 }, at: n, by: 'ORN Kaliteci', N: 26, ...(n === 1 ? {} : { yeniden: 'LOT-ORN-1' }),
    kayit: { no: `LOT-ORN-${String(n)}`, karar: ne === 'ret' ? 'Ret' : 'Kabul', serbest: '0', ...(ne === 'ret' ? { redde: '30', adet: 30 } : { uyari: ESKI }) } });
  for (const [en, boy] of [[1280, 1000], [768, 1024], [360, 780]] as const) for (const engel of [null, ENGEL]) {
    test(`${String(en)}: ${engel === null ? 'kalan adedi yazar, düğme alanları açar' : 'uygunsuzluk açıkken düğme kapalı'}`, async ({ page, ac }, bilgi) => {
      await page.setViewportSize({ width: en, height: boy });
      await baslat(page, bilgi, ac, {
        tmi: { aql: { n: 13, ac: 0, re: 1 }, yenidenSunum: { onceki: 'LOT-ORN-2', N: 26, aql: { n: 8, ac: 0, re: 1 }, kabulden: { kalkacak: engel === null ? 5 : 0, engel } } },
        sonuc: { lotKarari: karar(2, 'kabul'), oncekiLotKararlari: [karar(1, 'ret')] },
      });
      const lot = page.getByRole('region', { name: 'Lot kararı' }), dugme = lot.getByRole('button', { name: 'Yeniden karar ver', exact: true });
      await expect(lot.getByText(engel ?? KALAN)).toBeVisible();
      await expect(lot.getByText(ESKI)).toHaveCount(0);
      const tasma = () => lot.evaluate((k) => {
        const kutu = k.getBoundingClientRect();
        return [...k.querySelectorAll('*')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < kutu.left - 1 || r.right > kutu.right + 1); }).map((x) => x.className || x.tagName);
      });
      expect((await dugme.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await tasma()).toEqual([]);
      if (engel !== null) { await expect(dugme).toBeDisabled(); return; }
      await dugme.click();
      await expect(lot.getByText('Yeniden sunulan lot 26 parça')).toBeVisible();
      expect(await tasma()).toEqual([]);
      await lot.getByLabel('Bulunan Majör kusurlu').fill('0');
      await expect(lot.getByRole('button', { name: 'Kabul' })).toBeEnabled();
    });
  }
});

// 4816: reddedilen lotun önceki kararları, uzun gerekçe ve yeniden karar alanları kartın kutusunda kalır; dokunma hedefleri 44 px'ten küçük değildir.
test.describe('reddedilen lotun yeniden kararı', () => {
  test.use({ hesap: 'ornek.kalite' });
  const uzun = 'ORN gerekçe: çap ölçüsü üst sınırın üstünde, yüzeyde çapak ve derin çizik var; ayıklama sonrası yeniden bakılacak.';
  const ret = (n: number, adet: number) => ({ karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: 2 }, not: uzun, at: n, by: 'ORN Kaliteci', kayit: { no: `LOT-ORN-${String(n)}`, karar: 'Ret', redde: String(adet), adet } });
  for (const [en, boy] of [[1280, 1000], [768, 1024], [360, 780]] as const) {
    test(`${String(en)}: düğme alanları açar, hiçbir şey taşmaz`, async ({ page, ac }, bilgi) => {
      await page.setViewportSize({ width: en, height: boy });
      await baslat(page, bilgi, ac, {
        tmi: { aql: { n: 13, ac: 0, re: 1 }, yenidenSunum: { onceki: 'LOT-ORN-4', N: 26, aql: { n: 8, ac: 0, re: 1 } } },
        sonuc: { lotKarari: ret(4, 27), oncekiLotKararlari: [ret(1, 30), ret(2, 29), ret(3, 28)] },
      });
      const lot = page.getByRole('region', { name: 'Lot kararı' });
      await expect(lot.getByText(/^Lot reddedildi/)).toHaveCount(4);
      const tasma = () => lot.evaluate((k) => {
        const kutu = k.getBoundingClientRect();
        return [...k.querySelectorAll('*')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < kutu.left - 1 || r.right > kutu.right + 1); }).map((x) => x.className || x.tagName);
      });
      const dugme = lot.getByRole('button', { name: 'Ayıklandı, yeniden karar ver' });
      expect((await dugme.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await tasma()).toEqual([]);
      await dugme.click();
      await expect(lot.getByText('Yeniden sunulan lot 26 parça')).toBeVisible();
      await expect(lot.getByText(/numune 8 parça/)).toBeVisible();
      expect(await tasma()).toEqual([]);
      await lot.getByLabel('Bulunan Majör kusurlu').fill('0');
      await expect(lot.getByRole('button', { name: 'Kabul' })).toBeEnabled();
    });
  }
});

// 4725: dar düzende üç durum düğmesinin simgesi, adı ve "Basılı tut" yazısı kendi kutusunda kalır, komşunun üstüne binmez.
test.describe('dar ekranda durum düğmeleri', () => {
  test.use({ hesap: 'ornek.kalite' });
  for (const [en, boy] of [[360, 780], [600, 960], [768, 1024]] as const) for (const yazi of ['100%', '130%']) {
    test(`${String(en)}, yazı ${yazi}: simge dairede, yazılar düğmenin kutusunda kalır`, async ({ page, ac }, bilgi) => {
      await page.setViewportSize({ width: en, height: boy });
      await baslat(page, bilgi, ac);
      await page.addStyleTag({ content: `html { font-size: ${yazi}; }` });
      const tasan = await page.getByRole('group', { name: 'İş durumu' }).evaluate((grup) => [...grup.querySelectorAll('button')].flatMap((b) => {
        const k = b.getBoundingClientRect();
        const daire = b.querySelector('.tc-orb-yuz')!.getBoundingClientRect(), simge = b.querySelector('.tc-simge')!.getBoundingClientRect();
        const yazilar = [...b.querySelectorAll('.tc-orb-etiket, .tc-orb-ipucu')].filter((x) => {
          const a = document.createRange();
          a.selectNodeContents(x);
          const y = a.getBoundingClientRect();
          return y.width > 0 && (y.left < k.left || y.right > k.right || y.top < k.top || y.bottom > k.bottom);
        }).map((x) => x.textContent);
        return simge.bottom > daire.bottom || simge.right > daire.right || simge.top < daire.top || simge.left < daire.left ? [...yazilar, 'simge'] : yazilar;
      }));
      expect(tasan).toEqual([]);
    });
  }
});
