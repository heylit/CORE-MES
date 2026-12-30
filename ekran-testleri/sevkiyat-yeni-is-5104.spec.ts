import type { Page } from '@playwright/test';
import type { SevkiyatIsi, SevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5104 D4: siparişsiz iş formu ve adresin haritada işaretlenmesi. İşler ağ katmanında uydurmadır (ORN- veri), veritabanına yazılmaz; harita paketi gerçektir.
test.use({ hesap: 'ornek.yonetici' });

const ADRES = 'ORN Uzun Organize Sanayi Bölgesi 12. Cadde No: 34 Kat 2';
const kalem = (isaretli: boolean): SevkiyatIsi => ({
  anahtar: 'kalem:60', kaynak: 'elle', yon: 'gelis', asama: 'havuzda', durum: 'arac-bekliyor', kalemId: 60, hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: null, isEmriId: null,
  opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: null, malzemeAd: null, adet: null, birim: null, firmaId: null, firmaAd: ADRES, noktaId: isaretli ? 5 : null, tasima: 'biz', elleTuru: 'malzeme',
  aciklama: 'ORN çelik lama · 40x10 · 2 boy', is: null, depo: null, erken: null, sonYazan: null, bagliAnahtar: null, aractaKaldi: false, olcu: null, belgeNo: null,
  yer: isaretli ? { noktaId: 5, ad: ADRES, adres: null } : null, kilogram: null, palet: null, paletOrtak: false, saat: null, arac: null, yapilamadi: null,
});
async function kur(page: Page) {
  let kayitli = false, isaretli = false;
  const istekler: { yol: string; govde: unknown }[] = [];
  const yaz = (yol: string, govde: unknown) => istekler.push({ yol, govde });
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: { satirlar: kayitli ? [kalem(isaretli)] : [] } satisfies SevkiyatIsleriCevabi }));
  await page.route('**/api/sevkiyat/tum-isler/elle', (r) => { yaz('elle', r.request().postDataJSON()); kayitli = true; return r.fulfill({ json: { kalemIdleri: [60] } }); });
  await page.route('**/api/sevkiyat/kalemler/60/yer', (r) => { yaz('yer', r.request().postDataJSON()); isaretli = true; return r.fulfill({ json: { satir: kalem(true) } }); });
  return istekler;
}
const tasan = (page: Page) => kutusundanTasanlar(page, '[role="dialog"] form > *, [role="dialog"] .tc-fhucre, [role="dialog"] button, .tc-si-isaretle > *');

for (const yazi of [100, 130]) {
  test(`adres yazılır, haritada işaretlenir ve araç seçimi açılır; hiçbir adım taşmaz (yazı %${String(yazi)})`, async ({ page, ag, ac }) => {
    if (yazi === 130) await yazi130(page);
    const istekler = await kur(page);
    await ac('/sevkiyat/tum-isler');
    await page.getByRole('button', { name: 'Yeni iş', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Yeni iş' });
    await form.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }).click();
    await form.getByLabel(/yer ya da adres/).fill(ADRES);
    await form.getByLabel(/^Ne \*/).fill('ORN çelik lama');
    await form.getByLabel(/^Ölçü/).fill('40x10');
    await form.getByLabel(/^Miktar/).fill('2 boy');
    expect(await tasan(page), 'formda taşan').toEqual([]);
    expect((await tasmaOlc(page)).belge, 'form açıkken yatay taşma').toBeLessThanOrEqual(0);
    await form.getByRole('button', { name: 'Kaydet ve yerini işaretle' }).click();

    const yer = page.getByRole('dialog', { name: 'Yerini işaretle' });
    await expect(yer.getByText(ADRES, { exact: true })).toBeVisible();
    await expect(yer.getByRole('button', { name: 'Yerini kaydet' })).toBeDisabled();
    const harita = yer.locator('canvas').first();
    await harita.scrollIntoViewIfNeeded();
    const kutu = (await harita.boundingBox())!;
    await page.mouse.click(kutu.x + kutu.width / 2, kutu.y + kutu.height / 2);
    await expect(yer.getByText(/^Yer seçildi/)).toBeVisible();
    expect(await tasan(page), 'işaretleme penceresinde taşan').toEqual([]);
    expect((await tasmaOlc(page)).belge, 'harita açıkken yatay taşma').toBeLessThanOrEqual(0);
    await yer.getByRole('button', { name: 'Yerini kaydet' }).click();
    await expect(page.getByRole('dialog', { name: /işini araca ver$/ })).toBeVisible();
    expect(istekler.map((i) => i.yol)).toEqual(['elle', 'yer']);
    expect(istekler[0]!.govde).toMatchObject({ tur: 'malzeme', firmaId: null, yerMetni: ADRES, aciklama: 'ORN çelik lama · 40x10 · 2 boy' });
    const g = istekler[1]!.govde as { enlem: number; boylam: number };
    expect(g.enlem > 38 && g.enlem < 41 && g.boylam > 31 && g.boylam < 34, JSON.stringify(g)).toBe(true);
    expect(ag.hatalar).toEqual([]);
  });
}

test('yeri belli olmayan iş satırında "Yerini işaretle" durur; araç verme düğmesi yoktur', async ({ page, ac }) => {
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: { satirlar: [kalem(false)] } satisfies SevkiyatIsleriCevabi }));
  await ac('/sevkiyat/tum-isler');
  const tablo = page.getByRole('table', { name: 'Sevkiyat işleri' });
  const dugme = tablo.getByRole('button', { name: 'Yerini işaretle' });
  // Tablonun üstündeki bölümler kendi cevabıyla dolar ve satırı aşağı iter: kaydırma da ölçümle birlikte yinelenir.
  await expect(async () => {
    await dugme.scrollIntoViewIfNeeded();
    await expect(dugme).toBeInViewport({ ratio: 1, timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(tablo.getByRole('button', { name: 'Araca ver', exact: true })).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
});

test.describe('nokta tanımlayamayan kişi', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('yeri belli olmayan işte düğme değil "Yeri işaretlenecek" yazısı durur', async ({ page, ac }) => {
    await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: { satirlar: [kalem(false)] } satisfies SevkiyatIsleriCevabi }));
    await ac('/sevkiyat/tum-isler');
    const tablo = page.getByRole('table', { name: 'Sevkiyat işleri' }), yazi = tablo.getByText('Yeri işaretlenecek', { exact: true }).last();
    // Tablonun üstündeki bölümler kendi cevabıyla dolar ve satırı aşağı iter: kaydırma da ölçümle birlikte yinelenir.
    await expect(async () => {
      await yazi.scrollIntoViewIfNeeded();
      await expect(yazi).toBeInViewport({ ratio: 1, timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(tablo.getByRole('button', { name: /İşe çevir|Yerini işaretle|Araca ver/ })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });
});
