import type { Page } from '@playwright/test';
import type { KiminMalzemesiCevabi, MusteriMallariCevabi } from '#paylasilan/sozlesme/stok.ts';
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
  test('yalnız "Müşteri malzemesi" seçilince kimin olduğu sorulur ve etkisi yazılır; birlikte seçilince sahibin mal kabulde sorulduğu yazılır', async ({ page, ac, ag }, bilgi) => {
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
    const cevap: MusteriMallariCevabi = { mallar: [{ malzemeId: mal!.malzemeId, musteri: UZUN_AD }], partiler: [] };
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

test.describe('birlikte seçilen kart', () => {
  test.use({ hesap: 'ornek.depo' });
  const stoktaki = async (page: Page) => {
    const { satirlar } = await (await page.request.get(`${ADRES}/api/stok/malzemeler`)).json() as { satirlar: { malzemeId: number; toplam: string }[] };
    return satirlar.find((s) => Number(s.toplam) > 0)!.malzemeId;
  };
  test('mal kabulde malzemenin kimin olduğu sorulur, seçilen gönderilir', async ({ page, ac }, bilgi) => {
    const malzemeId = await stoktaki(page);
    const kimin: KiminMalzemesiCevabi = { sorulanlar: [{ malzemeId, musteri: { id: 9071, ad: UZUN_AD } }] };
    await page.route((u) => u.pathname === '/api/stok/kimin-malzemesi', (r) => r.fulfill({ json: kimin }));
    await page.route((u) => u.pathname.startsWith('/api/stok/mal-kabul-taslagi'), (r) => r.fulfill({ json: r.request().method() === 'GET' ? { taslak: null } : { surum: 1, guncellendi: '2026-12-29T09:45:00+03:00' } }));
    const govdeler: { sahipFirmaId?: number | null }[] = [];
    await page.route((u) => u.pathname === '/api/stok/mal-kabul', async (r) => {
      govdeler.push(r.request().postDataJSON() as (typeof govdeler)[number]);
      await r.fulfill({ status: 422, json: { hata: { kod: 'gecersiz', mesaj: 'ORN ret' } } });
    });
    await ac('/stok/mal-kabul');
    const form = page.getByRole('dialog', { name: 'Mal kabul', exact: true });
    await form.getByLabel('Tür', { exact: true }).selectOption('diger');
    await form.getByLabel('Malzeme', { exact: true }).fill(String(malzemeId));
    await form.getByLabel(/^Sayılan miktar/).fill('5');
    const soru = page.getByRole('group', { name: 'Kimin malzemesi?' });
    await expect(soru.getByRole('radio', { name: UZUN_AD })).toBeChecked();
    await soru.scrollIntoViewIfNeeded();
    await sigar(page);
    // Uzun müşteri adı kutusunda kalır, seçenek parmakla seçilecek boydadır.
    expect(await soru.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    for (const k of await soru.locator('label').all()) {
      const kutu = (await k.boundingBox())!;
      expect(kutu.height).toBeGreaterThanOrEqual(40);
      expect(kutu.height).toBeLessThanOrEqual(120);
      expect(await k.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    }
    await page.screenshot({ path: bilgi.outputPath('kimin.png') });
    await soru.getByText('Bizim', { exact: true }).click();
    await page.getByRole('button', { name: 'Kabul et', exact: true }).filter({ visible: true }).last().click();
    await expect.poll(() => govdeler.map((g) => g.sahipFirmaId)).toEqual([null]);
  });
  test('malzemede bizim ve müşterinin miktarı ayrı yazar, sahibi satırda görünür', async ({ page, ac, ag }, bilgi) => {
    const malzemeId = await stoktaki(page), LOT = 'LT-000007 · ORN-L-UZUN-PARTI-9';
    await page.route((u) => u.pathname === `/api/stok/malzemeler/${String(malzemeId)}`, async (r) => {
      const c = await (await r.fetch()).json() as { bakiyeler: { id: number; miktar: string }[]; tanimliStatuler: unknown[] };
      const ilk = c.bakiyeler[0]!;
      await r.fulfill({ json: { ...c, tanimliStatuler: [{ statuId: 990001 }], bakiyeler: [{ ...ilk, miktar: '40.000', partiId: null, partiEtiketi: null }, { ...ilk, id: 990001, miktar: '60.000', partiId: 990001, partiEtiketi: LOT }] } });
    });
    const cevap: MusteriMallariCevabi = { mallar: [], partiler: [{ partiId: 990001, malzemeId, musteri: UZUN_AD }] };
    await page.route((u) => u.pathname === '/api/stok/musteri-mallari', (r) => r.fulfill({ json: cevap }));
    await ac(`/stok/malzemeler/${String(malzemeId)}`);
    await expect(page.getByText(new RegExp(`Bizim 40.*${UZUN_AD} 60`)).first()).toBeVisible();
    await sigar(page);
    await page.screenshot({ path: bilgi.outputPath('ayrinti.png'), fullPage: true });
    const satir = page.getByRole('table', { name: 'Bakiye satırları' }).getByRole('row').filter({ hasText: LOT });
    await satir.scrollIntoViewIfNeeded();
    // Statü sütunu ve uzun lot adı varken sahibi yana kaydırmadan okunur; sağdaki sabit düğmelerin altında kalmaz.
    expect(await satir.getByText(UZUN_AD).evaluate((e) => {
      const k = e.getBoundingClientRect(), ustteki = document.elementFromPoint(k.left + 40, k.top + k.height / 2);
      return ustteki !== null && e.contains(ustteki);
    }), 'sahibi görünmüyor').toBe(true);
    await page.screenshot({ path: bilgi.outputPath('satirlar.png') });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
