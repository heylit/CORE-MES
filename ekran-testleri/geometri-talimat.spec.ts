import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 3D Atölyesi > Talimat (4210 A): solda parçalar, sağda rota adımları; adımın 3B stüdyosu aynı sayfada tam pencere açılır. Örnek veride
// 3B modeli ve talimatı olan parça yoktur: model listesi, rota ve talimat uçları uydurma (ORN-) cevaplarla karşılanır, yazma yoktur.

const kisi = { id: 1, ad: 'ORN Yazar' };
const model = (malzemeNo: number, kod: string, revizyonId: number) => ({
  malzemeNo, malzemeKodu: kod, malzemeAdi: 'ORN tutucu montajı', belgeId: 1, belgeAdi: `${kod}.step`, revizyonId, harf: 'A', revKodu: 'B',
  dosyaTuru: 'step', durum: 'hazir', hataMetni: null, yayinda: true,
});
const MODELLER = { satirlar: [model(7, 'ORN-MNT-104', 41), model(8, 'ORN-PRC-221', 42)], toplam: 2, sayfa: 1, sayfaBoyu: 50 };
const URUN = {
  urun: { id: 7, stokKodu: 'ORN-MNT-104', ad: 'ORN tutucu montajı', tur: 'mamul' },
  rotalar: [{ id: 4, ad: 'Standart', standart: true }], revizyonlar: [{ id: 31, rotaId: 4, harf: 'C', durum: 'yururlukte' }],
};
const REVIZYON = {
  urun: URUN.urun, revizyon: { id: 31, harf: 'C', durum: 'yururlukte' },
  adimlar: [{ id: 1, opNo: 10, ad: 'Talaşlı işleme' }, { id: 2, opNo: 20, ad: 'Montaj' }, { id: 3, opNo: 30, ad: 'Son kontrol' }],
};
const adim = (sira: number, baslik: string) => ({ sira, baslik, metin: null, kontrol: { tur: 'onay' }, zorunlu: true, medya: [], asama: 'uretim', hedefSureDk: null });
const TALIMAT = { surumler: [{ surum: 4, metin: '', yazan: kisi, yazma: '2026-11-29T08:00:00.000Z', adimli: true, adimlar: [adim(1, 'ORN gövdeyi yerleştir'), adim(2, 'ORN kapağı oturt')], koken: null }], taslak: null };
const BOS = { surumler: [], taslak: null };

async function uydurmaUclar(page: Page): Promise<void> {
  const json = (r: Route, govde: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(govde) });
  await page.route(/\/api\/geometri\/modeller\?/, (r) => json(r, MODELLER));
  await page.route(/\/api\/geometri\/modeller\/\d+\/dosya$/, (r) => r.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.alloc(0) }));
  await page.route(/\/api\/rota\/urunler\/7$/, (r) => json(r, URUN));
  await page.route(/\/api\/rota\/revizyonlar\/31$/, (r) => json(r, REVIZYON));
  await page.route(/\/api\/rota\/urunler\/7\/talimatlar\/(\d+)(\?.*)?$/, (r) => json(r, /talimatlar\/20/.test(r.request().url()) ? TALIMAT : BOS));
  await page.route(/\/api\/rota\/urunler\/7\/talimatlar\/\d+\/sahneler(\?.*)?$/, (r) => json(r, { sahneler: [] }));
}

test.describe('talimat yazan', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('menüde Talimat; parça seçilince rota adımları, adımın stüdyosu aynı sayfada açılır ve kapanır; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
    await uydurmaUclar(page);
    await ac('/geometri/talimat');
    await expect(page.getByText('Talimatını görmek için parça seçin.')).toBeVisible();
    await page.getByRole('list', { name: 'Parçalar' }).getByRole('button', { name: /ORN-MNT-104/ }).click();
    await expect(page).toHaveURL(/\/geometri\/talimat\?urun=7$/);
    const tablo = page.getByRole('table', { name: 'Rota adımları' });
    await expect(tablo.locator('tbody').getByRole('row')).toHaveCount(3);
    await expect(tablo.getByRole('row', { name: /Montaj/ }).getByText('Sürüm 4')).toBeVisible();
    // Telefonda satır kart olur, sütun başlığı görünmez: 3B değeri kendi etiketini taşır.
    await expect(tablo.getByRole('row', { name: /Montaj/ }).getByText('3B sahne yok')).toBeVisible();
    await expect(tablo.getByRole('button', { name: '3B stüdyo' })).toHaveCount(3);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('geometri-talimat.png'), fullPage: true });
    await tablo.getByRole('row', { name: /Montaj/ }).getByRole('button', { name: '3B stüdyo' }).click();
    await expect(page).toHaveURL(/urun=7&op=20$/);
    const pencere = page.getByRole('dialog');
    await expect(pencere.getByRole('heading', { name: /OP 20 · Talimat stüdyosu · talimat sürüm 4/ })).toBeVisible();
    await pencere.getByRole('button', { name: 'Kapat' }).first().click();
    await expect(page).toHaveURL(/urun=7$/);
    expect(ag.yazmalar, 'sayfa yazmaz').toEqual([]);
  });
});

// ornek.kalite rota okur ama talimat yazamaz: yalnız yayında talimatı olan adımın sahnesini izler, "3B stüdyo" yok.
test.describe('talimat yazamayan', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('yalnız "3B sahneyi izle", talimatsız adımda düğme yok', async ({ page, ag, ac }) => {
    await uydurmaUclar(page);
    await ac('/geometri/talimat?urun=7');
    const tablo = page.getByRole('table', { name: 'Rota adımları' });
    await expect(tablo.getByRole('row', { name: /Montaj/ }).getByRole('button', { name: '3B sahneyi izle' })).toBeVisible();
    await expect(tablo.getByRole('button', { name: '3B stüdyo' })).toHaveCount(0);
    await expect(tablo.getByRole('row', { name: /Talaşlı/ }).getByRole('button')).toHaveCount(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
