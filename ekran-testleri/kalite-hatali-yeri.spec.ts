import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5349: Kalite Merkezi'nde hatalı parçanın yeri listede ve formda yazar; kararı verilmiş parça listeden yollanır.
// Cevaplar sahte ve sentetiktir; gerçek uçlar sunucu testindedir (sunucu/moduller/stok/kaliteye-teslim, karar-sonrasi).
const yer = (durum: string, ad: string, zaman: string | null = null) => ({ durum, ad, hedef: null, teslimNo: null, zaman, teslim: null });
const kayit = (id: number, ek: object) => ({
  id, uretimEmri: { id: 700 + id, emirNo: `ORN-UE-020${String(id)}`, parcaNo: 'ORN-FLN-80', parcaAd: 'Deneme flanş' }, isEmri: { id: 70 + id, opNo: 20, ad: 'Delik frezeleme' }, hedefEmir: null,
  kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'OD', ad: 'Ölçü dışı' }, adet: 2, aciklama: null, kisi: { id: 9, ad: 'Deneme Operatör' }, makine: { id: 4, kod: 'ORN-FRZ-1', ad: 'Freze 1' },
  zaman: '2026-12-24T07:00:00.000Z', karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false, inceleniyor: false,
  lot: { karantina: `ORN-UL-020${String(id)}-H`, dogan: null, kaynak: null }, yer: null, sonraki: null, ...ek,
});
const BEKLEYEN = [
  kayit(1, { yer: yer('istasyonda', 'Freze 1') }), kayit(2, { yer: yer('yolda', 'Freze 1', '2026-12-24T11:20:00+03:00') }), kayit(3, { yer: yer('karantinada', 'Karantina 1', '2026-12-24T12:05:00+03:00') }),
];
const KARAR = { kararKisi: { id: 8, ad: 'Deneme Kalite' }, kararZamani: '2026-12-24T12:00:00.000Z' };
const sonraki = (durum: string, hedef: string | null = null) => ({ durum, yer: 'Karantina 1', hedef, teslimNo: null });
const formu = (k: object) => ({
  kayit: k, saglam: null, hazirOlculer: [], benzer: { parcaOperasyon: { kayit: 0, adet: 0, sonZaman: null }, makineNeden: { kayit: 0, adet: 0, sonZaman: null } }, incelemeler: [], ncrNo: null,
  kurulKipleri: { rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar', hurda: 'uyar', red: 'uyar' },
});

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`hatalı parçanın yeri listede, formda ve karardan sonra yazar; rework listeden gönderilir${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    let gitti = false;
    const yazilan: string[] = [];
    await page.route('**/api/kalite-merkezi/hatali/bekleyenler', (r) => r.fulfill({ json: { kayitlar: BEKLEYEN } }));
    await page.route('**/api/kalite-merkezi/hatali/kararlilar', (r) => r.fulfill({ json: { kayitlar: [
      kayit(4, { ...KARAR, karar: 'rework', sonraki: sonraki('istasyon-bekliyor') }), kayit(5, { ...KARAR, karar: 'rework', sonraki: gitti ? sonraki('yolda', 'Freze 2') : sonraki('gonderilebilir', 'Freze 2') }),
      kayit(6, { ...KARAR, karar: 'red', sonraki: sonraki('red') }), kayit(7, { ...KARAR, karar: 'kabul', sonraki: sonraki('yolda', 'Taşlama') }),
    ] } }));
    await page.route(/\/api\/kalite-merkezi\/hatali\/\d+$/, (r) => r.fulfill({ json: formu(BEKLEYEN.find((x) => x.id === Number(r.request().url().split('/').at(-1)))!) }));
    await page.route('**/api/stok/hatali-parcalar/5/reworke-gonder', (r) => { yazilan.push(r.request().method()); gitti = true; return r.fulfill({ json: { teslimler: [], sonraki: null } }); });

    await ac('/kalite-merkezi/hatali-parcalar');
    const satir = (id: number) => page.getByRole('row').filter({ hasText: `ORN-UE-020${String(id)}` });
    await expect(satir(1)).toContainText('Freze 1, teslim edilmedi');
    // Başka yılın tarihine yılı da yazılır.
    await expect(satir(2)).toContainText(/Freze 1, 24\.12(\.2026)? 11:20/);
    await expect(satir(3)).toContainText(/teslim alındı 24\.12(\.2026)? 12:05/);
    expect((await tasmaOlc(page)).belge).toBe(0);

    await satir(1).getByRole('button', { name: 'İncele' }).click();
    const bilgi = page.locator('dl > div').filter({ hasText: 'Parçanın yeri' });
    await expect(bilgi).toContainText('İstasyonda: Freze 1, kaliteye teslim edilmedi');
    await bilgi.scrollIntoViewIfNeeded();
    await expect(bilgi).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);

    await ac('/kalite-merkezi/hatali-parcalar');
    await page.getByRole('button', { name: /^Karar verilen/ }).filter({ visible: true }).first().click();
    await expect(satir(4)).toContainText('planlama istasyon seçecek');
    await expect(satir(6)).toContainText('red, burada bekliyor');
    await expect(satir(7)).toContainText("Taşlama'ya");
    expect((await tasmaOlc(page)).belge).toBe(0);
    const gonder = satir(5).getByRole('button', { name: "ORN-UL-0205-H: Freze 2'ye gönder" });
    await gonder.scrollIntoViewIfNeeded();
    await expect(gonder).toBeInViewport({ ratio: 1 });
    await gonder.click();
    const kutu = page.getByRole('dialog', { name: 'Gönderiyor musunuz?' });
    await expect(kutu).toContainText('Karantina 1');
    expect(yazilan).toEqual([]);
    await kutu.getByRole('button', { name: 'Gönder', exact: true }).click();
    await expect(satir(5)).toContainText("Freze 2'ye");
    await expect(page.getByRole('heading', { name: 'Hatalı parçalar' })).toBeVisible();
    expect(yazilan).toEqual(['POST']);
  });
}
