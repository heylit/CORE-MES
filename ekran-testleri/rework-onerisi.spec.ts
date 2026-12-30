import type { Locator, Page } from '@playwright/test';
import { bekleyenIslerCevabi, type BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import { siradakiSahte } from './kalite-siradaki-is-sahte.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5453: kalitenin rework önerisi planlamanın Bekleyen işler listesinden onaylanır ya da geri verilir. Cevaplar sahte, sentetik ve sözleşmeye
// karşı doğrulanmıştır; gerçek akış tıklama denemesindedir (Ö2). Sınanan: düğmeler, hatanın yeri ve taşma.
test.use({ hesap: 'ornek.yonetici' });

const ONERI = {
  id: 40, hataliKaydiId: 5, surum: 3, durum: 'bekliyor' as const, ciddiyet: 'Minör', not: 'ORN çapak dış yüzeyde kalmış', sartnameId: null, operasyonTipiId: null, aciklama: null,
  oneren: { id: 3, ad: 'Deneme Kalite' }, onerildi: '2026-12-24T07:00:00.000Z', onayaDustu: '2026-12-24T07:00:00.000Z', kapanis: null,
};
const emir = (id: number, ad: string) => ({ id, emirNo: `MM-ORN-UZUN-00${String(id)}`, parcaNo: `MM-ORN-PARCA-00${String(id)}`, parcaAd: ad, adet: 20, bitti: false });
const is = (id: number, ek: object = {}): object => ({
  tur: 'oneri', emir: emir(id, 'ORN uzun adlı bağlantı parçası'), adet: 2, telafi: null, kisi: 'Deneme Kalite', bekliyor: '2026-12-24T07:00:00.000Z', gecikti: false, musteriTermini: null,
  rework: { hataliKaydiId: id, opNo: 20, opAd: 'ORN frezeleme', neden: 'ORN ölçü dışı', aciklama: null, oneri: { ...ONERI, id, hataliKaydiId: id }, oncekiGeriVerme: null, hedefEmir: { id: 900 + id, emirNo: `MM-ORN-UZUN-00${String(id)}/1`, surum: 1 }, reworkIsEmriId: 91 },
  ...ek,
});
const doldur = (id: number): object => is(id, { tur: 'doldur', rework: { ...(is(id) as BekleyenIs).rework, oneri: null } });
const telafi = (id: number): object => is(id, { tur: 'telafi', rework: null, kisi: null, telafi: { hurda: 2, red: 1, onceki: 0, vazgecilen: 0 }, adet: 3 });
// Satır emrin kendisidir (5655); işin emri listedeki biçimiyle gelir.
const emirSatiri = (e: ReturnType<typeof emir>): object => ({
  id: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, adet: e.adet, istasyon: { id: 1, ad: 'ORN Tezgah 1' }, durum: 'basladi', acan: { id: 1, ad: 'Deneme Planlamaci' },
  acilma: '2026-12-20T08:00:00.000Z', baslama: '2026-12-21T08:00:00.000Z', bitis: null, iptal: null, saglamAdet: null, canli: null, malzemeNo: null, surum: 1, acikAdimlar: [], baslatilabilirAdimlar: [],
  kapanisSonucu: null, bekletme: null, rotaBekliyor: false, parcaRevizyonu: null, parcaRevizyonuSecimGerekli: false, birlestigiEmir: null,
});
const liste = (page: Page, isler: object[]) => page.route('**/api/adimli-emirler/bekleyen-isler', (r) => r.fulfill({ json: bekleyenIslerCevabi.parse({
  isler, emirler: isler.map((i) => emirSatiri((i as { emir: ReturnType<typeof emir> }).emir)),
}) }));
const satir = (page: Page, no: string) => page.getByRole('row').filter({ hasText: no });
const gorunur = (l: Locator) => expect(l).toBeInViewport({ ratio: 0.99 });
const resim = (page: Page, ad: string) => page.screenshot({ path: `/tmp/tmiv2-ekran/5453-${ad}-${test.info().project.name}.png` });

for (const buyuk of [false, true]) {
  const ek = buyuk ? ' (yazı %130)' : '';
  const kip = buyuk ? '-130' : '';
  test(`Bekleyen işler: her satırın düğmesi kaydırmadan görünür; onayda eksik alan yerinde yazar, tek istek gider${ek}`, async ({ page, ac, ag }) => {
    if (buyuk) await yazi130(page);
    await liste(page, [is(11, { gecikti: true, musteriTermini: '2027-01-05' }), telafi(12), doldur(13)]);
    const yazilan: unknown[] = [];
    await page.route('**/api/rework-onerileri/11/onayla', (r) => {
      yazilan.push(r.request().postDataJSON());
      return r.fulfill({ json: { oneri: { ...ONERI, durum: 'acildi', kapanis: { kisi: { id: 1, ad: 'Deneme' }, zaman: ONERI.onerildi, neden: null } }, hedefEmir: { id: 911, emirNo: 'MM-ORN-UZUN-0011/1' }, isYazildi: true, uyari: null } });
    });
    await ac('/uretim-emirleri?gorunum=bekleyen');
    const ilk = satir(page, 'MM-ORN-UZUN-0011').getByRole('button', { name: 'İncele ve onayla' });
    await expect(ilk).toBeVisible();
    await resim(page, `0-ilk${kip}`);
    if ((page.viewportSize()?.width ?? 0) >= 768) await expect(page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('columnheader').nth(3)).toHaveAccessibleName(/^Bekleyen iş/);
    // Yalnız dikeyde kaydırılır: yana kaymadan ulaşılamayan düğme kusurdur.
    const yanda = (d: Locator) => d.evaluate((e) => { const k = e.getBoundingClientRect(); const kap = e.closest('.tc-tablo-kap')!.getBoundingClientRect(); return k.left >= kap.left - 1 && k.right <= kap.right + 1; });
    expect(await yanda(ilk)).toBe(true);
    await ilk.scrollIntoViewIfNeeded();
    await gorunur(ilk);
    expect((await tasmaOlc(page)).belge).toBe(0);
    for (const [no, ad] of [['MM-ORN-UZUN-0012', 'Telafi aç'], ['MM-ORN-UZUN-0012', 'Gerekmiyor'], ['MM-ORN-UZUN-0013', 'Adımı doldur']] as const) {
      const d = satir(page, no).getByRole('button', { name: ad });
      expect(await yanda(d)).toBe(true);
      await d.scrollIntoViewIfNeeded();
      await gorunur(d);
    }
    await resim(page, `1-liste${kip}`);
    await ilk.click();
    const p = page.getByRole('dialog', { name: 'MM-ORN-UZUN-0011 rework önerisi' });
    await expect(p.getByText('ORN çapak dış yüzeyde kalmış').first()).toBeVisible();
    const onayla = p.getByRole('button', { name: 'Onayla ve aç' });
    await gorunur(onayla);
    await onayla.click();
    await gorunur(p.getByText('Operasyonu seçin.'));
    await expect(p.getByLabel(/^Operasyon/)).toBeFocused();
    await resim(page, `2-onay-eksik${kip}`);
    await p.getByLabel(/^Operasyon/).selectOption({ index: 1 });
    await onayla.click();
    await expect(p).toHaveCount(0);
    expect(yazilan).toHaveLength(1);
    expect(yazilan[0]).toMatchObject({ surum: 3, sartnameler: [], adim: { aciklama: 'ORN çapak dış yüzeyde kalmış', kaynak: null } });
    expect(ag.hatalar).toEqual([]);
  });

  test(`Kaliteye geri ver: boş neden kutunun altında yazar, yazılan forma dönünce durur${ek}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await liste(page, [is(11)]);
    const yazilan: unknown[] = [];
    await page.route('**/api/rework-onerileri/11/geri-ver', (r) => { yazilan.push(r.request().postDataJSON()); return r.fulfill({ json: { oneri: ONERI } }); });
    await ac('/uretim-emirleri?gorunum=bekleyen');
    await satir(page, 'MM-ORN-UZUN-0011').getByRole('button', { name: 'İncele ve onayla' }).click();
    const p = page.getByRole('dialog', { name: 'MM-ORN-UZUN-0011 rework önerisi' });
    await p.getByLabel('Adımın adı').fill('ORN çapak alma');
    await p.getByRole('button', { name: 'Kaliteye geri ver' }).click();
    const neden = p.getByLabel(/^Geri verme nedeni/);
    await expect(neden).toBeFocused();
    await gorunur(neden);
    await p.getByRole('button', { name: 'Geri ver', exact: true }).click();
    await gorunur(p.getByText('Nedenini yazın.'));
    await resim(page, `3-geri-ver${kip}`);
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(p.getByLabel('Adımın adı')).toHaveValue('ORN çapak alma');
    await p.getByRole('button', { name: 'Kaliteye geri ver' }).click();
    await neden.fill('ORN makine arızalı');
    await p.getByRole('button', { name: 'Geri ver', exact: true }).click();
    await expect(p).toHaveCount(0);
    expect(yazilan).toEqual([{ surum: 3, neden: 'ORN makine arızalı' }]);
  });

  test(`Kalite karar penceresi: öneri düğmesi tek satır durur, alt yazı onu daraltmaz${ek}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await siradakiSahte(page);
    await ac('/kalite-merkezi');
    await page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'ORN-UE-0201' }).getByRole('button', { name: 'Karar ver' }).click();
    const p = page.getByRole('dialog', { name: 'Hatalı parça · ORN-UE-0201 · Op 20' });
    await p.getByRole('button', { name: /^Rework/ }).click();
    await p.getByRole('button', { name: 'Majör' }).click();
    const oner = p.getByRole('button', { name: 'Planlamaya öner: 5 adet' });
    await gorunur(oner);
    await gorunur(p.getByText(/Önce kurul imzası, sonra planlama onayı gerekir\.$/));
    await resim(page, `4-kalite${kip}`);
    const { yukseklik, satirBoyu } = await oner.evaluate((e) => ({ yukseklik: e.getBoundingClientRect().height, satirBoyu: Number.parseFloat(getComputedStyle(e).fontSize) }));
    expect(yukseklik).toBeLessThan(Math.max(64, satirBoyu * 4));
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}

test('Bekleyen işler: boş, okunamayan ve elli satırlık liste', async ({ page, ac }) => {
  await liste(page, []);
  await ac('/uretim-emirleri?gorunum=bekleyen');
  await expect(page.getByText('Bekleyen iş yok')).toBeVisible();
  await resim(page, '5-bos');
  await page.route('**/api/adimli-emirler/bekleyen-isler', (r) => r.fulfill({ status: 500, json: { kod: 'SUNUCU', mesaj: 'ORN okunamadı' } }));
  await ac('/uretim-emirleri?gorunum=bekleyen');
  await expect(page.getByRole('button', { name: /Yeniden dene|Yenile/ }).first()).toBeVisible();
  await resim(page, '6-okunamadi');
  await liste(page, Array.from({ length: 50 }, (_, i) => is(11 + i)));
  await ac('/uretim-emirleri?gorunum=bekleyen');
  await expect(page.getByRole('button', { name: 'İncele ve onayla' })).toHaveCount(50);
  await resim(page, '7-elli');
  expect((await tasmaOlc(page)).belge).toBe(0);
});

test.describe('planlama yetkisi olmayan', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('Bekleyen işler seçeneği yoktur, listesi istenmez', async ({ page, ac }) => {
    let istek = 0;
    await page.route('**/api/adimli-emirler/bekleyen-isler', (r) => { istek += 1; return r.fulfill({ json: { isler: [is(11)] } }); });
    await ac('/uretim-emirleri?gorunum=bekleyen');
    await page.getByRole('button', { name: /^Filtre/ }).click();
    const panel = page.getByRole('group', { name: 'Filtre', exact: true });
    await expect(panel.getByRole('button', { name: /^Açık/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('button', { name: /^Bekleyen/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'İncele ve onayla' })).toHaveCount(0);
    expect(istek).toBe(0);
  });
});
