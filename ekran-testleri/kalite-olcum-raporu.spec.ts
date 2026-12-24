import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877 D4a: ölçüm raporu emrin ölçümlerinden dolar ve iş emrinin sayfasından çıkarılır.
// Cevaplar sahte ve sentetiktir; gerçek uçlar sunucu testindedir (kalite-merkezi/belge-kaydi).
const EMIR = { kimlik: 'ue-7', no: 'ORN-UE-0207', tip: 'İş emri', acik: true, parcaNo: 'ORN-KVN-52', parcaAdi: 'Deneme kovan', miktar: 40, termin: '2026-12-30', firmaId: null, firmaAd: null };
const son = (deger: string, uygun = true) => ({ deger, nitel: null, uygun, kisi: 'Deneme Operatör', zaman: '2026-12-04T06:40:00.000Z', alet: 'ORN-KMP-03' });
const satir = (no: number, ek: object = {}) => ({
  balonId: 100 + no, no, resim: 'Kovan teknik resmi', revizyon: 'B', nominal: `Ø${String(no * 10)} H7`, alt: '51.95', ust: '52.05', kritik: no === 1, kaldirildi: no === 12, adet: 1, enAz: '52.01', enCok: '52.01', oncekiDisi: 0, son: son('52.01'), ...ek,
});
const RAPOR = {
  emirNo: EMIR.no, emirAdedi: 40, parcaNo: EMIR.parcaNo, parcaAd: EMIR.parcaAdi, olculmemis: 1, sinirDisi: 1, oncekiDisi: 1, yanlisYazim: 1,
  satirlar: [satir(1, { adet: 12, enAz: '51.97', enCok: '52.09', oncekiDisi: 1 }), satir(2, { son: son('52.081', false) }), satir(3, { son: null, adet: 0, enAz: null, enCok: null }), ...Array.from({ length: 9 }, (_x, i) => satir(i + 4))],
};
const belge = (id: number, neden: string | null) => ({ id, no: `OR-2026-000${String(id)}`, kisi: 'Deneme Kaliteci', zaman: '2026-12-05T06:40:00.000Z', neden, bekleyen: [] });

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`İş emri: ölçüm raporu nedenle çıkar ve listeye girer${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    let belgeler = [belge(1, null)];
    const giden: unknown[] = [];
    let damga = 'd1';
    await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [EMIR] } }));
    await page.route('**/api/kalite-merkezi/belge-kaydi/olcum-raporu/7', (r) => {
      if (r.request().method() === 'POST') {
        giden.push(r.request().postDataJSON());
        if (damga === 'd1') {
          damga = 'd2';
          return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Rapor açıldıktan sonra ölçümler ya da bekleyenler değişti. Rapor yenilendi, bakıp yeniden çıkarın.' } });
        }
        belgeler = [belge(2, 'Müşteri sevkten önce istedi'), ...belgeler];
        return r.fulfill({ json: { belge: belgeler[0] } });
      }
      return r.fulfill({ json: { rapor: RAPOR, bekleyen: ['Op 20: 2 parça kalite kararı bekliyor', '1 numune karar bekliyor'], kip: 'sor', damga, ayriKollar: ['ORN-UE-0207-2'], belgeler } });
    });

    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).first().click();
    const ac1 = page.getByRole('button', { name: 'Ölçüm raporu' });
    await expect(ac1).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await ac1.click();
    const panel = page.getByRole('dialog', { name: `Ölçüm raporu · ${EMIR.no}` });
    const cikar = panel.getByRole('button', { name: 'Raporu çıkar' });
    await expect(cikar).toBeDisabled();
    await expect(cikar).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('textbox', { name: /Çıkarma nedeni/ })).toBeInViewport({ ratio: 1 });
    await expect(panel.getByText('12 ölçüm: 51,97 – 52,09')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('textbox', { name: /Çıkarma nedeni/ }).fill('Müşteri sevkten önce istedi');
    await cikar.click();
    // Arada ölçüm geldi: rapor yenilenir, yazılan neden durur, ikinci basış yeni hâli çıkarır.
    await expect(panel.getByText(/bakıp yeniden çıkarın/)).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('textbox', { name: /Çıkarma nedeni/ })).toHaveValue('Müşteri sevkten önce istedi');
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cikar.click();
    await expect(panel.getByText('Rapor çıktı')).toBeInViewport({ ratio: 1 });
    await expect(cikar).toHaveCount(0);
    await expect(panel.getByRole('link', { name: 'OR-2026-0002' }).last()).toHaveAttribute('href', '/api/kalite-merkezi/belge-kaydi/2/pdf');
    expect(giden).toEqual(['d1', 'd2'].map((d) => ({ damga: d, neden: 'Müşteri sevkten önce istedi' })));
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('heading', { name: 'Çıkmış raporlar' }).scrollIntoViewIfNeeded();
    await panel.getByRole('table', { name: 'Çıkmış raporlar' }).getByText('Müşteri sevkten önce istedi').scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}
