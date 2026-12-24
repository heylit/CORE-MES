import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877 D3a: kalibrasyonu uygunsuz çıkan aletin ölçümleri Kalite işleri listesindedir ve gerekçeyle kapanır; ölçüm panelinde alet seçilir.
// Cevaplar sahte ve sentetiktir; gerçek uçlar sunucu testindedir (kalite-merkezi/alet-etkisi).
const ETKI = {
  kayitId: 9, aletId: 3, aletNo: 'ORN-KMP-03', aletTuru: 'Kumpas', tarih: '2026-12-20', oncekiUygun: '2026-06-10', sonrakiUygun: null, olcum: 3, aletsiz: 1, izsiz: 4, sonOlcumId: 77, oncekiKarar: null,
};
const olcum = (id: number, aletli: boolean, deger: string, uygun = true) => ({
  id, aletli, emirNo: 'ORN-UE-0207', parcaNo: 'ORN-KVN-52', balonNo: id - 70, nominal: 'Ø52 H7', deger, nitel: null, uygun, kaynak: 'operator', kisi: 'Deneme Operatör', zaman: '2026-12-04T06:40:00.000Z',
});
const IS = {
  numuneId: 41, uretimEmriId: 7, emirNo: 'ORN-UE-0208', opNo: 20, malzemeNo: 5, parcaNo: 'ORN-FLN-80', parcaAd: 'Deneme flanş', ilkParca: false, neden: 'Her 20 parça',
  parcaSayisi: 40, kritik: false, isteyen: 'Deneme Operatör', istendi: '2026-12-24T05:00:00.000Z', emirBitti: false, beklenen: 2, girilen: 0, sinirDisi: 0,
};
const olcu = (no: number) => ({ balonId: 100 + no, no, nominal: `Ø${String(no * 10)}`, alt: '9.95', ust: '10.05', kritik: no === 1, son: null, yanlislar: [] });

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`Kalite işleri: uygunsuz aletin ölçümleri ve alet seçimi${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    let etkiler = [ETKI];
    const kapatilan: unknown[] = [];
    const yazilan: unknown[] = [];
    await page.route('**/api/kalite-merkezi/ilk-parca/bekleyenler', (r) => r.fulfill({ json: { emirler: [] } }));
    await page.route('**/api/kalite-merkezi/hatali/bekleyenler', (r) => r.fulfill({ json: { kayitlar: [] } }));
    await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: { kayitlar: [], fason: [], kaynakta: [] } }));
    await page.route('**/api/kalite-merkezi/olcum-isleri', (r) => r.fulfill({ json: { isler: [IS] } }));
    await page.route('**/api/kalite-merkezi/olcum-isleri/41', (r) => r.fulfill({ json: { is: IS, olculer: [olcu(1), olcu(2)], sonOlcumId: null } }));
    await page.route('**/api/olcu-aletleri', (r) => r.fulfill({ json: { aletler: [{ id: 4, no: 'ORN-KMP-04', tur: 'Kumpas', periyotGun: 3650, sonKalibrasyon: '2026-12-01', kullanimDisi: false }] } }));
    await page.route('**/api/kalite-merkezi/studyo/olcumler/yaz', (r) => { yazilan.push(r.request().postDataJSON()); return r.fulfill({ json: { olcumler: [] } }); });
    await page.route('**/api/kalite-merkezi/alet-etkileri', (r) => r.fulfill({ json: { etkiler } }));
    await page.route('**/api/kalite-merkezi/alet-etkileri/9', (r) => r.fulfill({ json: { etki: ETKI, olcumler: [olcum(75, true, '52.01'), olcum(76, true, '52.02'), olcum(77, true, '52.06', false), olcum(74, false, '52.01')], kirpildi: false } }));
    await page.route('**/api/kalite-merkezi/alet-etkileri/9/kapat', (r) => { kapatilan.push(r.request().postDataJSON()); etkiler = []; return r.fulfill({ json: { tamam: true } }); });

    await ac('/kalite-merkezi');
    const liste = page.getByRole('region', { name: 'Kalite işleri' });
    const satir = liste.getByRole('row').filter({ hasText: 'Kumpas ORN-KMP-03' });
    await expect(satir.getByText('3 ölçüm etkilendi')).toBeVisible();
    await satir.getByRole('button', { name: 'Aç' }).click();
    const panel = page.getByRole('dialog', { name: 'Uygunsuz alet · Kumpas ORN-KMP-03' });
    await expect(panel.getByRole('region', { name: 'Bu aletle ölçülenler' }).getByRole('listitem')).toHaveCount(3);
    await expect(panel.getByRole('button', { name: 'Değerlendirildi' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Değerlendirildi' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('textbox', { name: /Gerekçe/ }).fill('Parçalar başka aletle yeniden ölçüldü');
    await panel.getByRole('button', { name: 'Değerlendirildi' }).click();

    // Sıradaki iş ölçümdür; önceki işin sonucu içinde yazar.
    const olc = page.getByRole('dialog', { name: 'Ölçüm · ORN-UE-0208 · Op 20' });
    await expect(olc.getByText('Kumpas ORN-KMP-03: ölçümler değerlendirildi')).toBeVisible();
    expect(kapatilan).toEqual([{ sonOlcumId: 77, oncekiUygun: '2026-06-10', gerekce: 'Parçalar başka aletle yeniden ölçüldü' }]);
    await olc.getByRole('combobox', { name: /Ölçü aleti/ }).selectOption({ label: 'ORN-KMP-04 · Kumpas' });
    await olc.getByRole('button', { name: 'Ölç', exact: true }).click();
    await olc.getByLabel('Ölçülen değer').fill('10,01');
    await expect(olc.getByRole('button', { name: 'Kaydet' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await olc.getByRole('button', { name: 'Kaydet' }).click();
    await expect.poll(() => yazilan).toEqual([{ uretimEmriId: 7, numuneId: 41, olcumler: [{ balonId: 101, deger: '10.01', aletId: 4 }] }]);
  });
}
