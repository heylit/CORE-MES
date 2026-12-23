import { expect, tasmaOlc, test } from './ortak.ts';

// 4560 D3 (karar tur 2 a): Üretim akışından hizmet siparişi olmadan yazılan fason dönüşü Mal kabul'ün "Sipariş bağı bekliyor (N)"
// sekmesinde durur; satırdaki "Siparişe bağla" işin firmasının açık hizmet satırını seçtirir, farklı kartta onay ister. Bekleyen yoksa sekme yoktur.
test.use({ hesap: 'ornek.depo' });

const aday = (id: number, farkliKart = false, birim = 'adet') => ({
  siparisSatirId: id, siparisNo: `ORN-SA-${String(id)}`, kalemAdi: 'ORN Kaplama hizmeti', kalanMiktar: '10', birim, isineBagli: false, farkliKart,
});
const bekleyen = (adaylar: ReturnType<typeof aday>[]) => ({
  satirlar: [{
    satirId: 71, malKabulId: 31, malKabulNo: 'MK-ORN-031', zaman: '2026-12-17T08:10:00Z', isEmriId: 44, emirNo: 'ORN-UE-7', opNo: 40, firmaId: 5, firmaAdi: 'ORN Kaplamacı',
    malzeme: { malzemeId: 9, kod: 'ORN-YM-9', ad: 'ORN Flanş', birim: 'adet' }, miktar: '4', adaylar,
  }],
});

test.describe('4560 D3 sipariş bağı bekleyen fason dönüşleri', () => {
  test('liste, aday seçimi, farklı kart onayı ve bağlama gövdesi', async ({ page, ac }) => {
    let cevap = bekleyen([aday(501), aday(502, true)]);
    await page.route('**/api/stok/fason-siparis-bekleyenler', (r) => r.fulfill({ json: cevap }));
    const govdeler: { yol: string; govde: unknown }[] = [];
    await page.route('**/api/stok/mal-kabul-satirlari/*/siparis-bagla', (r) => {
      govdeler.push({ yol: new URL(r.request().url()).pathname, govde: r.request().postDataJSON() });
      cevap = { satirlar: [] };
      return r.fulfill({ json: { satirId: 71, siparisSatirId: 502 } });
    });
    await ac('/stok/mal-kabul');
    await page.getByRole('tab', { name: 'Sipariş bağı bekliyor (1)' }).click();
    const tablo = page.getByRole('table', { name: 'Sipariş bağı bekleyen fason dönüşleri' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await expect(tablo.getByText('ORN-UE-7 · OP 40')).toBeVisible();
    await tablo.getByRole('button', { name: 'Siparişe bağla' }).click();
    const pencere = page.getByRole('dialog', { name: 'Hizmet siparişine bağla' });
    const bagla = pencere.getByRole('button', { name: 'Bağla' });
    await expect(bagla).toBeDisabled();
    await pencere.getByRole('combobox', { name: /Hizmet sipariş satırı/ }).selectOption({ label: 'ORN-SA-502 · ORN Kaplama hizmeti · kalan 10 adet' });
    await expect(bagla).toBeDisabled();
    await pencere.getByLabel(/farklı kartla bağla/).check();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await bagla.click();
    await expect.poll(() => govdeler.length).toBe(1);
    expect(govdeler[0]).toEqual({ yol: '/api/stok/mal-kabul-satirlari/71/siparis-bagla', govde: { siparisSatirId: 502, farkliKartOnayi: true } });
    await expect(page.getByText('Sipariş bağı bekleyen fason dönüşü yok.')).toBeVisible();
    // Bekleyen yokken sekme görünmez.
    await ac('/stok/mal-kabul');
    await expect(page.getByRole('tab', { name: 'Mal kabulü yapılanlar' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('tab', { name: /Sipariş bağı bekliyor/ })).toHaveCount(0);
  });

  test('4828: siparişin birimindeki karşılığı bilinmeyen dönüşte miktar istenir', async ({ page, ac }) => {
    await page.route('**/api/stok/fason-siparis-bekleyenler', (r) => r.fulfill({ json: bekleyen([aday(501, false, 'm2')]) }));
    const govdeler: unknown[] = [];
    await page.route('**/api/stok/mal-kabul-satirlari/*/siparis-bagla', (r) => {
      const govde = r.request().postDataJSON() as { siparisMiktari?: string };
      govdeler.push(govde);
      return govde.siparisMiktari === undefined
        ? r.fulfill({ status: 400, json: { kod: 'DOGRULAMA', alan: 'siparisMiktari', mesaj: 'Sipariş m2, dönen parça adet; kartta dönüşüm yok. Siparişe teslim edilen miktarı (m2) yazın.' } })
        : r.fulfill({ json: { satirId: 71, siparisSatirId: 501 } });
    });
    await ac('/stok/mal-kabul?sekme=bekleyen');
    await page.getByRole('button', { name: 'Siparişe bağla' }).click();
    const pencere = page.getByRole('dialog', { name: 'Hizmet siparişine bağla' });
    await pencere.getByRole('button', { name: 'Bağla' }).click();
    await pencere.getByLabel(/Siparişe teslim \(m2\)/).fill('1,2');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Bağla' }).click();
    await expect(pencere).toBeHidden();
    expect(govdeler.at(-1)).toEqual({ siparisSatirId: 501, farkliKartOnayi: false, siparisMiktari: '1.2' });
  });

  test('açık hizmet satırı yoksa pencere nedenini söyler, Bağla kapalı', async ({ page, ac }) => {
    await page.route('**/api/stok/fason-siparis-bekleyenler', (r) => r.fulfill({ json: bekleyen([]) }));
    await ac('/stok/mal-kabul?sekme=bekleyen');
    await page.getByRole('button', { name: 'Siparişe bağla' }).click();
    const pencere = page.getByRole('dialog', { name: 'Hizmet siparişine bağla' });
    await expect(pencere.getByText('Bu firmanın açık hizmet sipariş satırı yok.', { exact: false })).toBeVisible();
    await expect(pencere.getByRole('button', { name: 'Bağla' })).toBeDisabled();
  });
});
