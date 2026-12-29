import type { Page } from '@playwright/test';
import type { MusteriMallariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 5459: bütün miktarı müşterinin olan malzeme. Cevaplar sentetiktir, kayda basılmaz; kuralın kendisi sunucu testlerinde ölçülür.
const sigar = async (page: Page) => {
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  // Kayan kutu kabuğun içidir; içerik onu genişletince belge taşması 0 kalır.
  expect(await page.locator('.tc-kabuk-icerik').evaluate((e) => e.scrollWidth - e.clientWidth), 'içerik taşması').toBeLessThanOrEqual(0);
};
const UZUN_AD = 'ORN Deneme Makina Kalıp Otomotiv Sanayi ve Dış Ticaret Limited Şirketi A';

test.describe('kart', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('yalnız "Müşteri malzemesi" seçilince kimin olduğu sorulur ve etkisi yazılır; birlikte seçilince bizim sayılacağı yazılır', async ({ page, ac, ag }, bilgi) => {
    await page.route((u) => u.pathname === '/api/malzeme-musterileri', (r) => r.fulfill({ json: { musteriler: [{ id: 1, ad: 'ORN Müşteri', kod: 'ORN-M1' }] } }));
    await ac('/malzemeler/yeni?tur=mamul');
    await page.getByRole('textbox', { name: 'Ürün adı *' }).fill('ORN pompa');
    const bolum = page.getByRole('group', { name: 'Kart bölümleri' }).getByRole('button', { name: /Ticari/ });
    if ((await bolum.getAttribute('aria-expanded')) !== 'true') await bolum.click();
    const tipler = page.getByRole('group', { name: 'Tedarik tipi' });
    await expect(page.getByRole('button', { name: 'Müşteri *', exact: true })).toHaveCount(0);
    await tipler.getByRole('button', { name: 'Müşteri malzemesi', exact: true }).click();
    const eksik = page.getByText(/Kimin malzemesi: müşteriyi seçin\./).filter({ visible: true });
    await expect(eksik.first()).toBeVisible();
    await page.getByRole('button', { name: 'Müşteri *', exact: true }).scrollIntoViewIfNeeded();
    await sigar(page);
    await page.screenshot({ path: bilgi.outputPath('kart-eksik.png') });
    const musteri = page.getByRole('button', { name: 'Müşteri *', exact: true });
    await musteri.click();
    await page.getByRole('combobox', { name: 'Müşteri * ara' }).fill('orn-m1');
    await page.getByRole('listbox', { name: 'Müşteri *' }).getByRole('option', { name: 'ORN Müşteri (ORN-M1)' }).click();
    await expect(eksik).toHaveCount(0);
    await expect(page.getByText(/^Bütün miktar bu müşterinindir/)).toBeVisible();
    await musteri.scrollIntoViewIfNeeded();
    await sigar(page);
    await page.screenshot({ path: bilgi.outputPath('kart.png') });
    await tipler.getByRole('button', { name: 'Satın alma', exact: true }).click();
    await expect(page.getByText(/^Kartta kendi malımız da var/)).toBeVisible();
    await expect(page.getByText(/^Bütün miktar bu müşterinindir/)).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('talepler', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('eksik, satın almaya değil "Müşteriden beklenen" tablosuna düşer', async ({ page, ac, ag }, bilgi) => {
    await page.route((u) => u.pathname === '/api/satin-alma-on-talepleri', (r) => r.fulfill({ json: { onTalepler: [], yoksayilanlar: [], musteridenBeklenenler: [
      { malzeme: { no: 9001, kod: 'ORN-HM-010', ad: 'ORN çubuk Ø80 uzun ölçü tanımı' }, musteriAdi: 'ORN Müşteri', miktar: 12.5, birim: 'kg', gerekenTarih: '2026-11-03', isler: ['ORN-UE-0031'] },
    ] } }));
    await ac('/satin-alma/talepler');
    await page.getByRole('button', { name: /^Müşteriden beklenen/ }).filter({ visible: true }).click();
    const liste = page.getByRole('table', { name: 'Müşteriden beklenen malzemeler' });
    await expect(liste).toContainText('ORN-HM-010');
    await sigar(page);
    await page.screenshot({ path: bilgi.outputPath('beklenen.png') });
    await page.getByPlaceholder(/^Talep, proje, kalem/).filter({ visible: true }).fill('bulunmaz');
    await expect(page.getByText('Bu aramaya uyan malzeme yok.')).toBeVisible();
    await page.getByPlaceholder(/^Talep, proje, kalem/).filter({ visible: true }).fill('');
    await page.getByRole('button', { name: /^Ön talep/ }).filter({ visible: true }).click();
    const tablo = page.locator('details').filter({ hasText: 'Müşteriden beklenen (1)' });
    await expect(tablo).toContainText('ORN-HM-010');
    await expect(tablo).toContainText('ORN Müşteri');
    await expect(tablo).toContainText('ORN-UE-0031');
    await sigar(page);
    await page.screenshot({ path: bilgi.outputPath('talepler.png') });
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('stok', () => {
  test.use({ hesap: 'ornek.depo' });
  test('malzemede müşterinin malı olduğu yazar ve çıkışta "Müşteriye iade" seçilir; öteki malzemede ikisi de yoktur', async ({ page, ac, ag }, bilgi) => {
    const { satirlar } = await (await page.request.get(`${ADRES}/api/stok/malzemeler`)).json() as { satirlar: { malzemeId: number; toplam: string }[] };
    const [mal, oteki] = satirlar.filter((s) => Number(s.toplam) > 0);
    const cevap: MusteriMallariCevabi = { mallar: [{ malzemeId: mal!.malzemeId, musteri: UZUN_AD }] };
    await page.route((u) => u.pathname === '/api/stok/musteri-mallari', (r) => r.fulfill({ json: cevap }));
    const nedenler = async (id: number) => {
      await ac(`/stok/malzemeler/${String(id)}`);
      await page.getByRole('button', { name: /^Çıkış/ }).filter({ visible: true }).first().click();
      const pencere = page.getByRole('dialog');
      await expect(pencere.getByLabel('Neden')).toBeVisible();
      return pencere;
    };
    const p = await nedenler(mal!.malzemeId);
    await p.getByLabel('Neden').selectOption({ label: 'Müşteriye iade' });
    await sigar(page);
    await page.screenshot({ path: bilgi.outputPath('iade.png') });
    await ac(`/stok/malzemeler/${String(mal!.malzemeId)}`);
    await expect(page.getByText(`Müşterinin malı: ${UZUN_AD}`).first()).toBeVisible();
    await sigar(page);
    await page.screenshot({ path: bilgi.outputPath('stok.png') });
    const q = await nedenler(oteki!.malzemeId);
    await expect(q.getByLabel('Neden').getByRole('option', { name: 'Müşteriye iade' })).toHaveCount(0);
    await expect(page.getByText(/^Müşterinin malı/)).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
