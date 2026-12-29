import type { EmirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5442: talepte emir seçilince kalan ihtiyaç önerilir. Malzeme talebi gönderilince form aynı emirle Hizmet'e geçer. ORN- sentetik veri, yazma gitmez.
const ONERI = {
  emirId: 31, emirNo: 'ORN-UE-0031', sabitCizim: { belgeId: 3, revizyonId: 30, revKodu: 'A' },
  malzeme: {
    durum: 'hesaplandi', gerekenTarih: '2026-11-03', uyarilar: [], listeDisi: [], kartsiz: 0,
    satirlar: [
      { malzeme: { no: 9001, kod: 'ORN-HM-010', ad: 'ORN çubuk Ø80 uzun ölçü tanımı' }, miktar: 30.5, birim: 'kg', hesap: { gereken: 120.5, verilen: 20, stoktan: 40 }, acik: [{ tur: 'talep', no: 'ORN-TLP-14', miktar: 30 }], baskaEmir: 0, anaIs: 0, bagsiz: 0, baskaBirim: [] },
      { malzeme: { no: 9002, kod: 'ORN-SR-004', ad: 'ORN conta' }, miktar: 20, birim: 'adet', acik: [], baskaEmir: 0, anaIs: 0, bagsiz: 50, baskaBirim: [] },
      { malzeme: { no: 9003, kod: 'ORN-SR-005', ad: 'ORN segman' }, miktar: 4, birim: 'adet', acik: [], baskaEmir: 0, anaIs: 0, bagsiz: 0, baskaBirim: [] },
    ],
  },
  hizmet: [{ kaynak: 'fason', isEmriId: 71, uretimEmriId: 31, emirNo: 'ORN-UE-0031', opNo: 40, adim: 'ORN kaplama', parca: { no: 9, kod: 'ORN-P-9', ad: 'ORN burç' }, urun: null, miktar: 12, birim: 'adet', gerekenTarih: null, terminGun: null, firmaAdi: null }],
} satisfies EmirOnerileriCevabi;
test.use({ hesap: 'ornek.satinalma' });

test('5442: emrin ihtiyacı eklenir, hizmet sırada bekler, malzeme gönderilince form Hizmet olur', async ({ page, ac }) => {
  const gonderilen: { tur: string; uretimEmriId: number | null; kalemler: { malzemeNo: number | null; isEmriId: number | null; miktar: string; ihtiyacTarihi?: string | null }[] }[] = [];
  await page.route('**/api/satin-alma-acik-emirler', (r) => r.fulfill({ json: { emirler: [{ id: 31, emirNo: 'ORN-UE-0031', parcaNo: 'ORN-P-9', parcaAd: 'ORN burç', durum: 'planli', proje: null }] } }));
  await page.route('**/api/satin-alma-talepleri/emir-onerileri?*', (r) => r.fulfill({ json: ONERI }));
  await page.route('**/api/satin-alma-cizim-secici/cizimler?*', (r) => r.fulfill({ json: { oneriler: [{ belgeId: 3, revizyonId: 31, ad: 'ORN burç resmi', revKodu: 'B', pdf: true, malzemeNo: 9, kullanim: null, emirNo: 'ORN-UE-0031' }], projeCizimleri: [], bulunan: [] } }));
  await page.route('**/api/satin-alma-talepleri/hizli-ac', (r) => {
    gonderilen.push(r.request().postDataJSON() as typeof gonderilen[number]);
    return r.fulfill({ json: { id: `t${String(gonderilen.length)}`, no: `ORN-TLP-${String(20 + gonderilen.length)}`, durum: 'acik', kalemler: [] } });
  });
  await ac('/satin-alma/talepler?bolum=yeni');
  const form = page.getByRole('dialog', { name: 'Yeni talep' });
  await form.getByRole('button', { name: 'Üretim emri', exact: true }).click();
  await page.getByRole('listbox', { name: 'Üretim emri' }).getByRole('option', { name: /ORN-UE-0031/ }).click();
  const bolum = form.getByRole('region', { name: 'Bu emrin ihtiyaçları' });
  await bolum.getByRole('button', { name: 'Hepsini ekle' }).click();
  await expect(bolum.getByText(/2 malzeme eklendi\. 1 malzeme atlandı/)).toBeVisible();
  await bolum.getByRole('button', { name: 'ORN-SR-004: 20 adet ekle' }).click();
  // Basılan düğme kalkınca odak satırda kalır; klavye kişiyi formun dışına atmaz.
  expect(await page.evaluate(() => document.activeElement?.textContent)).toContain('ORN-SR-004');
  await bolum.getByRole('button', { name: 'Op 40 · ORN kaplama: hizmet talebi aç' }).click();
  // Çizim önerisi eklendiği bölümdedir, ihtiyaçların arasında değil.
  await expect(bolum.getByText('ORN burç resmi')).toHaveCount(0);
  await form.getByRole('button', { name: 'Çizime git' }).click();
  await expect(form.getByRole('region', { name: 'Çizim' }).getByText(/Emir Rev A ile açıldı/)).toBeInViewport();
  await bolum.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  // Kapatılmak istenince bekleyen hizmet söylenir.
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Sırada bekleyen 1 hizmet kalemi de gönderilmedi/)).toBeVisible();
  await page.getByRole('button', { name: 'Vazgeç' }).last().click();
  await form.getByRole('button', { name: 'Talebi gönder' }).click();
  await expect(form.getByText('ORN-TLP-21 açıldı; satın almaya düştü.', { exact: true })).toBeInViewport();
  await expect(form.getByRole('button', { name: 'DOP · Hizmet', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // Çift basışın ikincisi hizmet talebini göndermez: düğme geçişten sonra kısa süre kapalıdır.
  await expect(form.getByRole('button', { name: 'Talebi gönder' })).toBeDisabled();
  expect(gonderilen).toHaveLength(1);
  await form.getByRole('button', { name: 'Talebi gönder' }).click();
  await expect(form).toBeHidden();
  expect(gonderilen.map((g) => [g.tur, g.uretimEmriId, g.kalemler.map((k) => [k.malzemeNo, k.isEmriId, k.miktar])])).toEqual([
    ['malzeme', 31, [[9001, null, '30.5'], [9003, null, '4'], [9002, null, '20']]], ['hizmet', 31, [[null, 71, '12']]],
  ]);
  expect(gonderilen[0]!.kalemler.map((k) => k.ihtiyacTarihi)).toEqual(['2026-11-03', '2026-11-03', '2026-11-03']);
});
