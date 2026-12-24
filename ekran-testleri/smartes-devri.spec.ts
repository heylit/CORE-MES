import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4850: SmartES'ten gelen emri CORE'a devralma ve SmartES sayımını değiştirme pencereleri; rozet ve geçmiş. SmartES verisi sahte cevapla gelir
// (örnek veride SmartES izi yok), kodlar ve adlar uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const AN = '2026-12-08T08:00:00.000Z';
const adim = (isEmriId: number, opNo: number, ad: string, ek: Record<string, unknown> = {}) => ({ isEmriId, opNo, ad, smartes: 60, core: 40, fark: 20, bekleyen: 0, fire: 0, eklenecek: 20, engel: null, telafi: 0, ...ek });
const ONIZLEME = {
  emirNo: 'ORN-UE-1', devralindi: false, sayim: null, son: null, bekleyenIstek: true, yazilamayan: 21, hareket: { durdur: 3, al: 1 },
  adimlar: [
    adim(1, 10, 'Kaba tornalama', { bekleyen: 20, fire: 2 }), adim(2, 20, 'Frezeleme ve çapak alma', { smartes: 55, core: 55, fark: 0, eklenecek: 0 }),
    adim(3, 30, 'Taşlama', { smartes: null, core: 10, fark: null, eklenecek: 0, engel: 'SmartES adedi yok.' }),
  ],
  duracaklar: [{ opNo: 10, makineler: ['ORN-M01'] }, { opNo: 20, makineler: ['ORN-M02'] }], terminalsiz: ['ORN-M03'], ozetler: { kalsin: 'a'.repeat(64), getir: 'b'.repeat(64) },
};

async function sahte(page: Page, devralinmis: boolean) {
  const durum = { devralindi: devralinmis, sayim: devralinmis ? 'al' : null as string | null };
  const yazmalar: unknown[] = [];
  await page.route(/\/api\/smartes\/emir-durumlari\?/, (r) => {
    const idler = (new URL(r.request().url()).searchParams.get('emir') ?? '').split(',').map(Number);
    const rozet = !durum.devralindi ? 'smartesten' : durum.sayim === 'al' ? 'core-yonetir-al' : 'core-yonetir';
    void r.fulfill({ json: { emirler: idler.map((emirId) => ({
      emirId, devreye: null, toplam: { durum: rozet, gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null },
      adimlar: [10, 20].map((opNo) => ({ isEmriId: opNo, opNo, ad: 'ORN', durum: 'smartesten', gonderilmez: null, smartesNo: `ORN-SM-${String(opNo)}`, neden: null, yazilamayan: null })),
    })) } });
  });
  await page.route(/\/api\/smartes\/devreye-alma\/\d+\/kayitlar/, (r) => { void r.fulfill({ json: { kayitlar: [] } }); });
  await page.route(/\/api\/smartes\/devralma\/\d+/, (r) => {
    const yol = new URL(r.request().url()).pathname;
    const uretimEmriId = Number(/devralma\/(\d+)/.exec(yol)![1]);
    if (r.request().method() === 'POST') {
      const g = r.request().postDataJSON() as { sayim: string };
      yazmalar.push(g);
      Object.assign(durum, { devralindi: true, sayim: g.sayim });
      return void r.fulfill({ json: { uretimEmriId } });
    }
    if (yol.endsWith('/kayitlar')) {
      return void r.fulfill({ json: { kayitlar: !durum.devralindi ? [] : [{
        zaman: AN, kisiAd: 'ORN Yönetici', tur: 'devral', sayim: durum.sayim, adet: 'getir', gerekce: 'ORN adetler SmartES’te doğru', kapananSayim: 21, kapananHareket: 3,
        adimlar: [{ opNo: 10, smartesAdet: 60, coreAdet: 40, eklenen: 20, kapanan: 20, kapananFire: 2, durduruldu: true, kalmaNedeni: null }, { opNo: 30, smartesAdet: null, coreAdet: 10, eklenen: 0, kapanan: 0, kapananFire: 0, durduruldu: false, kalmaNedeni: 'SmartES adedi yok.' }],
      }] } });
    }
    return void r.fulfill({ json: { ...ONIZLEME, uretimEmriId, ...durum, son: durum.devralindi ? { zaman: AN, kisiAd: 'ORN Yönetici' } : null } });
  });
  return yazmalar;
}
async function emriAc(page: Page, ac: (yol: string) => Promise<void>) {
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
  await expect(page).toHaveURL(/\/uretim-emirleri\/\d+$/);
}
const islem = async (page: Page, ad: string) => {
  await page.getByRole('button', { name: /^MM-ORN-.* işlemleri$/ }).first().click();
  await page.getByRole('menuitem', { name: ad }).click();
};
const resim = async (page: Page, ad: string) => {
  await expect(page.getByText('Yükleniyor')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath(`${ad}-${test.info().project.name}.png`) });
};
const adimRozeti = (page: Page) => page.getByText("SmartES'ten", { exact: false }).filter({ visible: true }).first();

test('devralma: menüden açılır, sonuçları yazar, onaylanınca rozet değişir; yana taşmaz', async ({ page, ag, ac }) => {
  const yazmalar = await sahte(page, false);
  await emriAc(page, ac);
  await expect(page.getByText('SmartES yönetiyor').first()).toBeVisible();
  await resim(page, 'once-baslik');
  await page.getByRole('button', { name: /^MM-ORN-.* işlemleri$/ }).first().click();
  await expect(page.getByRole('menuitem', { name: "CORE'a devral" })).toBeVisible();
  await resim(page, 'menu');
  await page.keyboard.press('Escape');
  await islem(page, "CORE'a devral");
  const p = page.getByRole('dialog');
  await expect(p.getByText(/tezgâh boşalır/)).toBeVisible();
  await resim(page, 'devral');
  await p.getByRole('radio', { name: /SmartES adedine getir/ }).check();
  await expect(p.getByText('60 olur (+20)')).toBeVisible();
  await expect(p.getByText(/Durdur seçiliyken burada üretim hiçbir yerden girilemez/)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await p.getByRole('textbox', { name: /Gerekçe/ }).fill('ORN gerekçe');
  await resim(page, 'devral-getir');
  await p.getByText('SmartES adedi yok.').scrollIntoViewIfNeeded();
  await resim(page, 'devral-engelli-adim');
  await p.getByRole('button', { name: 'Devral' }).click();
  await expect(p).toBeHidden();
  await expect(page.getByText('CORE yönetiyor').first()).toBeVisible();
  expect(yazmalar).toEqual([{ sayim: 'durdur', adet: 'getir', gerekce: 'ORN gerekçe', ozet: 'b'.repeat(64) }]);
  await resim(page, 'devralindi');
  expect(ag.hatalar).toEqual([]);
});

test('devralınan emir: SmartES sayımı durdurulur, geçmişte devralma görünür; yana taşmaz', async ({ page, ag, ac }) => {
  const yazmalar = await sahte(page, true);
  await emriAc(page, ac);
  await expect(page.getByText('CORE yönetiyor, SmartES sayıyor').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim(page, 'al-baslik');
  // Telefonda adımın SmartES rozeti kart açılınca görünür.
  if (test.info().project.name === 'g360') await page.getByRole('button', { name: 'Aç: OP 10' }).click();
  await adimRozeti(page).scrollIntoViewIfNeeded();
  await resim(page, 'al-adim-rozeti');
  await islem(page, 'SmartES sayımını değiştir');
  const p = page.getByRole('dialog');
  await expect(p.getByRole('button', { name: 'Değiştir' })).toBeDisabled();
  await p.getByRole('radio', { name: /^Durdur/ }).check();
  await expect(p.getByText(/Durdurunca burada üretim hiçbir yerden girilemez/)).toBeVisible();
  await p.getByRole('textbox', { name: /Gerekçe/ }).fill('ORN gerekçe');
  await resim(page, 'sayim');
  await p.getByRole('button', { name: 'Değiştir' }).click();
  await expect(p).toBeHidden();
  expect(yazmalar).toEqual([{ sayim: 'durdur', gerekce: 'ORN gerekçe', ozet: 'a'.repeat(64) }]);
  await page.goto(`${page.url().split('?')[0]!}?sekme=kayitlar`);
  await expect(page.getByRole('table', { name: 'SmartES yönetimi' })).toBeVisible();
  await page.getByRole('table', { name: 'SmartES yönetimi' }).scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim(page, 'gecmis');
  expect(ag.hatalar).toEqual([]);
});

test('emir listesinde yönetim rozeti okunur; büyük yazıda pencere yana taşmaz', async ({ page, ag, ac }) => {
  await sahte(page, true);
  await yazi130(page);
  await ac('/uretim-emirleri');
  const rozet = page.getByRole('table', { name: 'Üretim emirleri' }).getByText('CORE yönetiyor, SmartES sayıyor').first();
  await rozet.scrollIntoViewIfNeeded();
  await expect(rozet).toBeInViewport();
  await resim(page, 'liste-rozet');
  await emriAc(page, ac);
  await islem(page, 'SmartES sayımını değiştir');
  await page.getByRole('dialog').getByRole('radio', { name: /^Durdur/ }).check();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim(page, 'sayim-yazi130');
  expect(ag.hatalar).toEqual([]);
});
