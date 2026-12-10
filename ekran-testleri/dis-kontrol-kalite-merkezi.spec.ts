import { expect, tasmaOlc, test } from './ortak.ts';

// 4354 D2: öncülü fason olmayan dış kontrol Kalite Merkezi > Giriş kontrolü > "Dış kontrol" sekmesinde listelenir; satır seçilince sonuç
// penceresi sağlam + red = adıma gelen olunca kaydeder, öncülü süren satırda alanlar ve düğme kapalıdır. Liste sahtedir (ORN-); yazma
// isteği yakalanır, sunucuya gitmez. 360, 768 ve 1280 genişlikte yatay taşma yok.
const satir = (isEmriId: number, opNo: number, ad: string, gelen: number, onculBitti: boolean) => ({
  isEmriId, uretimEmriId: 900 + isEmriId, emirNo: `ORN-UE-00${String(isEmriId)}`, parcaNo: `ORN-P-0${String(isEmriId % 10)}`, parcaAd: 'ORNEK gövde',
  opNo, ad, terminGun: 2, gelen, onculBitti,
});
const BEKLEYENLER = {
  kayitlar: [], fason: [], kaynakta: [],
  disKontrol: [satir(41, 30, 'Koordinat ölçüm (CMM)', 10, true), satir(43, 20, 'Sertlik ölçümü', 0, false)],
};

test.describe('4354 Kalite Merkezi dış kontrol sonucu', () => {
  test('Dış kontrol sekmesinde satır; sonuç kaydı gelen adetle açılır; öncül bekleyende kapalı', async ({ page, ag, ac }) => {
    const gonderilen: unknown[] = [];
    await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: BEKLEYENLER }));
    await page.route('**/api/kalite-merkezi/dis-kontrol/41/sonuc', (r) => {
      gonderilen.push(r.request().postDataJSON() as unknown);
      return r.fulfill({ json: { uretimEmriId: 941 } });
    });
    await ac('/kalite-merkezi/giris-kontrolu');
    await page.getByRole('tab', { name: /Dış kontrol/ }).click();
    const tablo = page.getByRole('table', { name: 'Dış kontrol' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await expect(tablo.getByText('Öncül bekleniyor').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    await tablo.getByText('ORN-UE-0041 · OP 30').first().click();
    const kaydet = page.getByRole('button', { name: 'Sonucu kaydet' });
    await page.getByLabel('Sağlam').fill('8');
    await page.getByLabel('Red').fill('1');
    await expect(kaydet).toBeDisabled();
    await page.getByLabel('Red').fill('2');
    await expect(kaydet).toBeEnabled();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await kaydet.click();
    await expect.poll(() => gonderilen.length).toBe(1);
    expect(gonderilen[0]).toEqual({ saglam: 8, red: 2 });

    await tablo.getByText('ORN-UE-0043 · OP 20').first().click();
    await expect(page.getByLabel('Sağlam')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sonucu kaydet' })).toBeDisabled();
    expect(ag.hatalar).toEqual([]);
  });
});
