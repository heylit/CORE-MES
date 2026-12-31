import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { yeniRotaCevabi, type YeniRotaCevabi } from '#paylasilan/sozlesme/rota.ts';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5693: çok katmanlı emrin sayfasında rota şeridi, onay penceresi ve sonucu. Emir örnek veridendir; rota cevabı sentetiktir (ORN-), uygulama sunucuya gitmez.
test.use({ hesap: 'ornek.yonetici' });

const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
const parca = (malzemeId: number, kod: string, ad: string, ek: Partial<YeniRotaCevabi['parcalar'][number]> = {}) =>
  ({ malzemeId, kod, ad, eskiHarf: 'A', yeniHarf: 'B', degisim: 'degisti' as const, yer: null, serbestStok: null, ...ek });
const UYGUN = yeniRotaCevabi.parse({
  cokKatmanli: true, hal: 'uygulanabilir', neden: null, surum: 4, ozet: 'ornek-ozet', ezilen: ['ORN-KOL-012 OP 1010: hazırlık 40 dk → 45 dk, süre 12 dk → 9 dk', 'ORN-MNT-100 OP 20: yer ORN-MAK-01 → ORN-MAK-02'],
  parcalar: [
    parca(990101, 'ORN-MNT-100', 'Örnek kutu montajı uzun adlı kalem'), parca(990102, 'ORN-KOL-012', 'Örnek bağlantı kolu uzun adlı alt parça'),
    parca(990103, 'ORN-PIM-013', 'Örnek pim', { eskiHarf: null, degisim: 'yeni', serbestStok: 1250 }), parca(990104, 'ORN-KPK-014', 'Örnek kapak', { yeniHarf: null, degisim: 'cikacak' }),
    parca(990105, 'ORN-YAT-015', 'Örnek yatak', { yeniHarf: 'A', degisim: 'yeri', yer: 'tasinir' }),
  ],
});
const NEDEN = 'Alt parça ORN-KOL-012 OP 1010 başladığı için rota uygulanmaz.';
const UYARI = 'Malzeme ihtiyacı değişti; ayrılan, istenen ve teslim edilen malzemeyi kontrol edin.';
const DEGISENLER = [
  'ORN-KPK-014 OP 1050 çıkarıldı', 'ORN-KOL-012 OP 1010 güncellendi (hazırlık 30 dk → 45 dk; birim süre 12 dk → 9 dk)', 'ORN-PIM-013 OP 1060 eklendi', 'ORN-MNT-100 OP 20 güncellendi (birim süre 4 dk → 5 dk)',
  'ORN-KOL-012 OP 1020: emirdeki süre korundu (rotada 6 dk)', 'ORN-CUBUK-20 ihtiyacı 12 → 14,5',
];

async function emirAc(page: Page, ac: (yol: string) => Promise<void>, yeni: YeniRotaCevabi): Promise<number> {
  const { emirler } = await (await page.request.get(`${ADRES}/api/uretim-emirleri`)).json() as { emirler: { id: number; durum: string; malzemeNo?: number | null; rotaBekliyor?: boolean }[] };
  const id = emirler.find((e) => e.durum === 'planli' && e.malzemeNo != null && e.rotaBekliyor !== true)!.id;
  await page.route(`**/api/rota/emirler/${String(id)}/yeni-rota`, (r) => r.fulfill({ json: yeni }));
  await ac(`/uretim-emirleri/${String(id)}`);
  return id;
}

for (const buyuk of [false, true]) {
  const ek = buyuk ? ' (%130 yazı)' : '';
  const kur = async (page: Page) => {
    if (buyuk) await yazi130(page);
    return async (ad: string) => {
      const tasma = await tasmaOlc(page);
      expect(tasma.belge, `${ad}: yatay taşma`).toBeLessThanOrEqual(0);
      if (!klasor) return;
      const { width, height } = page.viewportSize()!;
      const yol = `${klasor}/${width === 1280 ? `1280x${String(height)}` : String(width)}${buyuk ? '-130' : ''}-${ad}`;
      await page.screenshot({ path: `${yol}.png` });
      if (width === 360) writeFileSync(`${yol}.tasma.json`, JSON.stringify(tasma));
    };
  };

  test(`5693: şerit parçaları sayar, pencere sonucu gösterir, onayla görülen sürüm gider${ek}`, async ({ page, ac }) => {
    const bak = await kur(page);
    const id = await emirAc(page, ac, UYGUN);
    let govde: unknown;
    await page.route(`**/api/rota/emirler/${String(id)}/yururlukteki-rotayi-uygula`, (r) => {
      govde = r.request().postDataJSON();
      return r.fulfill({ json: { degisenler: DEGISENLER, uyari: UYARI, kaynakRevizyon: { id: 1, harf: 'B' } } });
    });
    const serit = page.getByRole('status').filter({ hasText: '4 parçanın rotası yürürlüktekinden farklı' });
    await serit.scrollIntoViewIfNeeded();
    await expect(serit).toBeVisible();
    await bak('1-serit');
    await serit.getByRole('button', { name: 'Rotayı güncelle' }).click();
    const pencere = page.getByRole('dialog', { name: /rotası güncellensin mi\?$/ });
    await expect(pencere.getByText('Stokta 1.250 serbest var, yine de üretilir')).toBeVisible();
    await expect(pencere.getByRole('button', { name: 'Vazgeç' })).toBeFocused();
    expect(await kutusundanTasanlar(page, '.tc-pencere-govde :is(p, span, li, td, small, b)')).toEqual([]);
    await bak('2-pencere');
    const uygula = pencere.getByRole('button', { name: 'Rotayı güncelle' });
    await expect(uygula).toBeInViewport({ ratio: 1 });
    await uygula.click();
    const sonuc = page.getByRole('dialog', { name: /rotası güncellendi$/ });
    await expect(sonuc.getByRole('list', { name: 'Değişenler' }).getByRole('listitem')).toHaveCount(DEGISENLER.length);
    expect(govde).toEqual({ surum: 4, ozet: 'ornek-ozet' });
    await bak('3-sonuc');
  });

  test(`5693: sunucu reddederse neden pencerede bir kez yazar, düğme kapanır${ek}`, async ({ page, ac }) => {
    const bak = await kur(page);
    const id = await emirAc(page, ac, UYGUN);
    await page.route(`**/api/rota/emirler/${String(id)}/yururlukteki-rotayi-uygula`, async (r) => {
      await page.route(`**/api/rota/emirler/${String(id)}/yeni-rota`, (y) => y.fulfill({ json: { ...UYGUN, hal: 'engelli', neden: NEDEN, ozet: null } }));
      await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: NEDEN } });
    });
    await page.getByRole('button', { name: 'Rotayı güncelle' }).click();
    const pencere = page.getByRole('dialog', { name: /rotası güncellensin mi\?$/ });
    await pencere.getByRole('button', { name: 'Rotayı güncelle' }).click();
    await expect(pencere.getByRole('alert')).toContainText(`Emir değişmedi: ${NEDEN}`);
    await expect(pencere.getByRole('button', { name: 'Rotayı güncelle' })).toBeDisabled();
    await expect(pencere.getByText(NEDEN)).toHaveCount(1);
    await pencere.getByRole('alert').scrollIntoViewIfNeeded();
    await bak('5-ret');
  });

  test(`5693: uygulanamayan emirde neden şerittedir, düğme kapalıdır${ek}`, async ({ page, ac }) => {
    const bak = await kur(page);
    await emirAc(page, ac, { ...UYGUN, hal: 'engelli', neden: NEDEN, ozet: null });
    const serit = page.getByRole('status').filter({ hasText: NEDEN });
    await serit.scrollIntoViewIfNeeded();
    await expect(serit.getByRole('button', { name: 'Rotayı güncelle' })).toBeDisabled();
    await bak('4-engelli');
  });
}
