import { randomUUID } from 'node:crypto';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { OnayliListeCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { TurListesiCevabi, TurListesiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { ADRES, expect, tasmaOlc, telefonProfili, test } from './ortak.ts';

// 5240: 1280'de kaydedilen görünüm kişinin başka cihazında (boş tarayıcı deposu, projenin genişliği) hesaptan gelir; süzgeci çip
// olarak görünür ve kaldırılır. Listelerin satırları sentetiktir (ORN-), kayıtlı görünüm uçları gerçektir.
test.use({ hesap: 'ornek.yonetici' });

const malzeme = (malzemeId: number, ad: string): TurListesiSatiri => ({
  malzemeId, ad, stokKodu: `ORN-T${String(malzemeId)}`, tur: 'sarf', birim: 'ad', toplam: '3', serbest: '3', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz',
  konumSayisi: 0, konumlar: [], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null, alanlar: {}, sktTakipli: false, enYakinSkt: null, sktGecmisMiktar: '0',
});
const TAKIMLAR: TurListesiCevabi = { bugun: '2026-11-04', satirlar: [malzeme(1, 'ORN-Matkap'), malzeme(2, 'ORN-Freze')] };
const firma = (firmaId: number, ad: string): OnayliListeCevabi['firmalar'][number] => ({
  firmaId, ad, satinAlmaTedarikcisi: true, sonYil: { siparis: 0, teslim: 0, zamanindaYuzde: null, yetersizVeri: true }, kalite: null,
});
const FIRMALAR: OnayliListeCevabi = { kaliteBagli: true, firmalar: [firma(1, 'ORN-Anka'), firma(2, 'ORN-Kuzey')], kategoriler: [], malzemeKategorileri: [], projeMusterileri: [] };

interface Liste { ad: string; yol: string; uc: string; cevap: unknown; tablo: string; serit: string; sutun: string; kalan: string; giden: string; telefonda: 'kart' | 'kaydir'; menudenAcilir?: true }
const LISTELER: Liste[] = [
  {
    ad: 'Stok, telefonda kart', yol: '/stok/malzemeler?tur=takim', uc: '**/api/stok/tur-listeleri/takim', cevap: TAKIMLAR, tablo: 'Kesici takımlar', serit: 'Kesici takımlar görünümleri',
    sutun: 'Malzeme', kalan: 'ORN-Matkap', giden: 'ORN-Freze', telefonda: 'kart',
  },
  {
    ad: 'Satın Alma, telefonda kayan tablo', yol: '/satin-alma/tedarikciler?sekme=onayli', uc: '**/api/satin-alma-onayli-liste', cevap: FIRMALAR, tablo: 'Onaylı liste', serit: 'Kayıtlı görünümler',
    sutun: 'Firma', kalan: 'ORN-Anka', giden: 'ORN-Kuzey', telefonda: 'kaydir',
    menudenAcilir: true,
  },
];

for (const l of LISTELER) {
  test(`${l.ad}: 1280'de kaydedilen görünüm başka cihazda açılır, süzgeç çipi kaldırılır, silinen geri gelmez`, async ({ page, ag, ac }) => {
    const genislik = page.viewportSize()!;
    const ad = `ORN ${randomUUID().slice(0, 8)}`;
    await page.route(l.uc, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(l.cevap) }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await ac(l.yol);
    const serit = page.getByRole('group', { name: l.serit });
    const sekme = serit.getByRole('button', { name: ad, exact: true });
    const satirlar = page.locator('.tc-tablo-kap').filter({ has: page.getByRole('table', { name: l.tablo }) }).locator('tbody tr[data-satir]');
    await page.getByRole('button', { name: `${l.sutun} sütunu` }).click();
    await page.getByRole('searchbox', { name: `${l.sutun} süzgeci` }).fill(l.kalan);
    await page.keyboard.press('Enter');
    await expect(satirlar).toHaveCount(1);
    // Şerit bu listede kayıtlı görünüm varken çizilir; ilk görünüm Tablo seçenekleri menüsünden kaydedilir (5288).
    if (l.menudenAcilir) {
      const menu = page.getByTitle('Tablo seçenekleri');
      await expect(serit.or(menu)).toBeVisible();
      if (await serit.count() === 0) {
        await menu.click();
        await page.getByRole('group', { name: 'Tablo seçenekleri' }).getByRole('button', { name: 'Görünümü kaydet' }).click();
      }
    }
    await serit.getByRole('button', { name: 'Görünümü kaydet' }).click();
    await page.getByRole('textbox', { name: 'Görünüm adı' }).fill(ad);
    await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(sekme).toHaveAttribute('aria-pressed', 'true');

    // Başka cihaz: tarayıcıda görünüm yok, genişlik projenin.
    await page.evaluate(() => { for (const a of Object.keys(localStorage)) if (a.includes(':tablo:')) localStorage.removeItem(a); });
    await page.setViewportSize(genislik);
    await ac(l.yol);
    await expect(satirlar).toHaveCount(2);
    if (genislik.width < 768) await expect(page.locator('.tc-tablo-kap').filter({ has: page.getByRole('table', { name: l.tablo }) })).toHaveAttribute(l.telefonda === 'kart' ? 'data-kip' : 'data-kaydir', l.telefonda === 'kart' ? 'kart' : '');
    await sekme.click();
    await expect(satirlar).toHaveCount(1);
    await expect(satirlar.first()).toContainText(l.kalan);
    const cip = page.getByRole('button', { name: `${l.sutun} süzgecini kaldır: "${l.kalan}"` });
    await expect(cip).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await cip.click();
    await expect(satirlar).toHaveCount(2);
    await expect(satirlar.filter({ hasText: l.giden })).toHaveCount(1);

    await serit.getByRole('button', { name: `Görünümü sil: ${ad}` }).click();
    await expect(sekme).toHaveCount(0);
    await ac(l.yol);
    await expect(satirlar).toHaveCount(2);
    await expect(sekme).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
}

test('Telefon profilindeki cihaz hesaptaki görünümü açar, silemez; orada kaydedilen o cihazda kalır, hesaba yazılmaz', async ({ page, ag, ac }) => {
  const l = LISTELER[0]!;
  const tablo = 'stok:tur:takim';
  const ad = `ORN ${randomUUID().slice(0, 8)}`;
  await page.route(l.uc, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(l.cevap) }));
  const { kullanici } = await (await page.request.get(`${ADRES}/api/oturum`)).json() as OturumCevabi;
  const yaz = async (uc: string, govde: object) => {
    const c = await page.request.post(`${ADRES}/api/profil/${uc}`, { headers: { 'istek-kimligi': randomUUID() }, data: { tablo, kisiId: kullanici?.id, ad, ...govde } });
    expect(c.status(), await c.text()).toBe(200);
  };
  await yaz('liste-gorunumu-kaydet', { deger: { sutunSuzgeci: { malzeme: l.kalan } } });
  const yazmalar: string[] = [];
  page.on('request', (i) => { if (i.method() === 'POST' && i.url().includes('/liste-gorunumu')) yazmalar.push(i.url()); });
  await telefonProfili(page);
  await ac(l.yol);
  const serit = page.getByRole('group', { name: l.serit });
  const hesaptaki = serit.getByRole('button', { name: ad, exact: true });
  const buradaki = serit.getByRole('button', { name: /ORN cepten.*yalnız bu tarayıcıda/ });
  const satirlar = page.locator('.tc-tablo-kap').filter({ has: page.getByRole('table', { name: l.tablo }) }).locator('tbody tr[data-satir]');
  await expect(satirlar).toHaveCount(2);
  await hesaptaki.click();
  await expect(hesaptaki).toHaveAttribute('aria-pressed', 'true');
  await expect(satirlar).toHaveCount(1);
  await expect(satirlar.first()).toContainText(l.kalan);
  await expect(serit.getByRole('button', { name: `Görünümü sil: ${ad}` })).toHaveCount(0);

  await serit.getByRole('button', { name: 'Görünümü kaydet' }).click();
  await page.getByRole('textbox', { name: 'Görünüm adı' }).fill('ORN cepten');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(buradaki).toHaveAttribute('aria-pressed', 'true');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await ac(l.yol);
  await expect(buradaki).toBeVisible();
  await expect(hesaptaki).toBeVisible();
  await serit.getByRole('button', { name: 'Görünümü sil: ORN cepten' }).click();
  await expect(buradaki).toHaveCount(0);
  expect(yazmalar).toEqual([]);
  await yaz('liste-gorunumu-sil', {});
  expect(ag.hatalar).toEqual([]);
});

test('Şerit dar ekranda sığmayınca ucu solar; kaydetme formu ve iletisi araç çubuğuna yapışmaz', async ({ page, ac }) => {
  const l = LISTELER[0]!;
  await page.route(l.uc, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(l.cevap) }));
  await ac(l.yol);
  const serit = page.getByRole('group', { name: l.serit });
  const solma = await serit.locator('.tc-gorunumler-liste').evaluate((e) => getComputedStyle(e).maskImage);
  if (page.viewportSize()!.width < 1024) expect(solma).toContain('gradient'); else expect(solma).toBe('none');
  await serit.getByRole('button', { name: 'Görünümü kaydet' }).click();
  await page.getByRole('textbox', { name: 'Görünüm adı' }).fill('Tümü');
  const ileti = serit.getByRole('status');
  await expect(ileti).toHaveText('Bu ad hazır görünümde var.');
  const altta = async () => (await page.getByPlaceholder('Ad, stok kodu ya da alan değeri').boundingBox())!.y;
  const son = await serit.locator('form').evaluate((e) => e.getBoundingClientRect().bottom);
  expect(await altta() - son).toBeGreaterThanOrEqual(8);
});
