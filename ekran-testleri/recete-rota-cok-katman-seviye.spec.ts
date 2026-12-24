import type { Page } from '@playwright/test';
import type { PatlatmaOnizlemeCevabi } from '#paylasilan/sozlesme/rota.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4309 D2b: yeni emir penceresinde çok katmanlı + "Patlat: Seviye 1" seçilince seviyenin altındaki parçalar stok durumuyla listelenir ve
// "Ayrı emir aç" sorulur. Her genişlikte liste ve özet taşmaz, kutular ve "Emri oluştur" görünür; 360'ta tablo kart düzenindedir.
// Önizleme, stok ve statü cevapları ORN- uydurmadır; emir açılmaz (yazma yok).
test.use({ hesap: 'ornek.yonetici' });

type Cevap = PatlatmaOnizlemeCevabi;
type Dugum = Cevap['dugumler'][number];
const kart = (id: number, stokKodu: string, ad: string, tur: string) => ({ id, stokKodu, ad, tur, stokBirimi: 'adet', onayDurumu: 'onayli' });
const sayi = (x: string) => ({ kokBasina: x, siparis: x });
const adim = (emirOpNo: number, ad: string, adet: string): Dugum['adimlar'][number] => ({
  kaynakOpNo: 10, emirOpNo, ad, yer: 'ORN tezgah', hedef: sayi(adet), adet: sayi(adet), cikanAdet: sayi(adet), cikti: 'urun', araHal: null, girenler: [], yanUrunler: [], ayrinti: null,
});
const PARCA = { 990102: ['ORN-YM-0013', 'ORN mil'], 990103: ['ORN-YM-0014', 'ORN burç'], 990104: ['ORN-YM-0015', 'ORN pim'], 990105: ['ORN-YM-0016', 'ORN kapak'], 990106: ['ORN-YM-0017', 'ORN uzun adlı ara parça pulu'] } as const;
const dugum = (yol: string, dal: string, katman: number, id: keyof typeof PARCA, kokBasina: string, tuketen: [string, string | null, number], opNo: number): Dugum => ({
  dugum: yol, dal, katman, malzeme: kart(id, PARCA[id][0], PARCA[id][1], 'yari'), revizyon: { id: id + 1000, harf: 'A' }, kokBasina,
  tuketen: { dugum: tuketen[0], dal: tuketen[1], kaynakOpNo: 10, emirOpNo: tuketen[2] }, adimlar: [adim(opNo, `Adım ${dal}`, kokBasina)],
});
const cevap = (revizyonId: number): Cevap => ({
  kokRevizyon: { id: revizyonId, harf: 'A' }, miktar: '1', ileti: null, engel: null, derinlik: 3, seviye: null, hammaddeToplami: [],
  dugumler: [
    dugum('0.1.1.1', 'K1.1.1', 3, 990104, '12', ['0.1.1', 'K1.1', 1110], 1111),
    dugum('0.1.1', 'K1.1', 2, 990103, '6', ['0.1', 'K1', 1020], 1110),
    dugum('0.1', 'K1', 1, 990102, '2', ['0', null, 10], 1020),
    dugum('0.2.1', 'K2.1', 2, 990106, '4', ['0.2', 'K2', 2010], 2110),
    dugum('0.2', 'K2', 1, 990105, '1', ['0', null, 10], 2010),
    { dugum: '0', dal: null, katman: 0, malzeme: kart(990101, 'ORN-MM-0011', 'ORN gövde', 'mamul'), revizyon: { id: revizyonId, harf: 'A' }, kokBasina: '1', tuketen: null, adimlar: [adim(10, 'Montaj', '1')] },
  ],
});
const STOK: Record<number, number> = { 990102: 5000, 990103: 12, 990104: 90000, 990105: 5000 };

async function formAc(page: Page, ac: (yol: string) => Promise<void>) {
  await page.route('**/api/adimli-emirler/acilis-secenekleri**', (r) => r.fulfill({ json: { projeZorunlu: false, projeler: [], revizyon: null, rotasizAcik: true } }));
  await page.route('**/api/plan/motor-yerlesimi', (r) => r.fulfill({ json: {
    hesaplanma: '2030-01-01T08:00:00.000Z', ayar: { kural: 'oncelik', yon: 'ileri', tamponGun: 0 }, yerlesimler: [], yerlesmeyen: [], ekranYerlesimi: {}, uyarilar: [],
  } }));
  // Uydurma parçaların serbest stoğu durum cevabına eklenir (formun okuduğu yer); öteki alanlar tohum veridendir.
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const c = await r.fetch();
    const d = await c.json() as { items?: unknown[] };
    const ek = Object.entries(PARCA).map(([id, [kod, ad]]) => ({ id, kayitNo: Number(id), code: kod, name: ad, type: 'yari', unit: 'adet', cost: null,
      stock: STOK[Number(id)] ?? null, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }));
    await r.fulfill({ response: c, json: { ...d, items: [...(d.items ?? []), ...ek] } });
  });
  await page.route('**/api/rota/revizyonlar/*/patlatma-onizleme*', async (r) => {
    const id = Number(/revizyonlar\/(\d+)\//.exec(new URL(r.request().url()).pathname)?.[1] ?? 0);
    await r.fulfill({ json: cevap(id) });
  });
  await page.route('**/api/stok/sahipsiz-statulu', (r) => r.fulfill({ json: { satirlar: [
    ...[[1, '8'], [2, '3'], [3, '2'], [4, '1']].map(([st, m]) => ({ malzemeId: 990103, malzemeKod: null, malzemeAd: null, statuId: 9900 + Number(st), kaliteDurumu: 'serbest', miktar: m, ayrilan: '0', sahipsiz: m, konumlar: [] })),
  ] } }));
  await page.route('**/api/stok/statuler', (r) => r.fulfill({ json: { statuler: [1, 2, 3, 4].map((n) => ({ id: 9900 + n, malzemeNo: '990103', ad: `ORN OP ${String(n * 10)} sonrası`, kaynakAdim: `990103-o${String(n)}`, urunKodu: null })) } }));
  await ac('/uretim-emirleri?yeni=1');
  const form = page.getByRole('dialog', { name: 'Yeni üretim emri' });
  await form.getByRole('button', { name: 'Ürün', exact: true }).click();
  await page.getByRole('listbox', { name: 'Ürün' }).getByRole('option').first().click();
  await form.getByRole('textbox', { name: 'Miktar', exact: true }).fill('100');
  const kutu = form.getByRole('checkbox', { name: /Çok katmanlı/ });
  await expect(kutu).toBeVisible({ timeout: 30_000 });
  if (!await kutu.isChecked()) await kutu.click();
  await form.getByRole('group', { name: 'Patlatma seviyesi' }).getByRole('button', { name: 'Seviye 1' }).click();
  return form;
}

test('seviyenin altındaki parçalar listesi: kutular boş, ayrı emir seçimi ve özet taşmadan görünür', async ({ page, ac, ag }, bilgi) => {
  const genislik = page.viewportSize()!.width;
  const form = await formAc(page, ac);
  const liste = form.getByRole('region', { name: 'Seçilen seviyenin altındaki parçalar' });
  await liste.scrollIntoViewIfNeeded();
  const kutular = liste.getByRole('checkbox', { name: /için ayrı emir aç$/ });
  await expect(kutular).toHaveCount(3);
  for (const k of await kutular.all()) await expect(k).not.toBeChecked();
  await expect(liste.getByText('Stok yetmiyor')).toBeVisible();
  await expect(liste.getByText('+1 statü')).toBeVisible();
  if (genislik < 768) await expect(liste.locator('.tc-tablo-kap')).toHaveAttribute('data-kip', 'kart');
  const k14 = liste.getByRole('checkbox', { name: /^ORN-YM-0014 / });
  await k14.scrollIntoViewIfNeeded();
  await expect(k14).toBeInViewport();
  await k14.check();
  await liste.getByRole('checkbox', { name: /^ORN-YM-0017 / }).check();
  const ozet = liste.getByText('2 parça için ayrı emir açılacak: ORN-YM-0014, ORN-YM-0017.');
  await ozet.scrollIntoViewIfNeeded();
  await expect(ozet).toBeVisible();
  await expect(liste.getByText(/ORN-YM-0014 stokta 12, ara halde 14 var; yine de ayrı emir açılır\./)).toBeVisible();
  await expect(form.getByRole('button', { name: 'Emri oluştur' })).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await expect.poll(() => form.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth), { message: 'pencere gövdesi yatay taşıyor' }).toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('cok-katman-seviye.png') });
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
