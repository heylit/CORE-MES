import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Teklif ver tek sayfa, fiyat ve termin bölümü (44, 3301, 3829): 360, 768 ve 1280 genişlikte yatay taşma yok; koşullar ve alt çubuk görünür.
// 4457: "Planda dene" kalktı; fiyat ve termin elle girilir.
test.use({ hesap: 'ornek.yonetici' });

// Örnek veriden müşteri firması ve satılan kart seçilir; teklif API'den açılır (ekran kaydı yazmaz, yalnız çizer).
async function teklifAc(page: Page): Promise<{ id: number; satirId: number; tanim: string }> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number; ad: string | null }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  const tanim = `Ekran testi ${randomUUID().slice(0, 8)}`;
  const c = await page.request.post(`${ADRES}/api/siparisler/teklifler/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { firmaId: firma?.id, baslik: 'Ekran testi teklifi', satirlar: [{ malzemeNo: kart?.no, tanim, miktar: '40' }] },
  });
  expect(c.status(), await c.text()).toBe(200);
  const t = await c.json() as { id: number; satirlar: { id: number }[] };
  return { id: t.id, satirId: t.satirlar[0]?.id ?? 0, tanim };
}

test('Teklif termin ve fiyat (4457): fiyat, termin ve koşullar elle; "Planda dene" yok; taşma yok', async ({ page, ag, ac }) => {
  const t = await teklifAc(page);
  await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
  const form = page.getByRole('form', { name: 'Fiyat ve koşullar' });
  await form.getByLabel(new RegExp(`^${t.tanim} birim fiyat`)).fill('11');
  await expect(form.getByRole('button', { name: 'Planda dene' })).toHaveCount(0);
  await expect(form.getByLabel('Termin tarihi')).toBeVisible();
  await expect(form.getByLabel('İskonto (%)')).toBeVisible();
  // 3829: 480 altında çubukta yalnız KDV dahil tutar ve düğme; tutar ve iskontolu tutar koşullar bölümünde.
  const dar = (page.viewportSize()?.width ?? 0) < 480;
  await expect(form.getByLabel('Tutar özeti')).toBeVisible({ visible: dar });
  await expect(form.getByLabel('Tutar', { exact: true }).getByText('Teklif tutarı')).toBeVisible({ visible: !dar });
  await expect(form.getByRole('button', { name: 'Teklifi ver' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// Kayıt gerçek uca gider: uç tanımadığı alanı reddettiği için formun gövdesi ancak burada denetlenir.
test('4687: verilmiş teklif "Düzenle"den kalem ve fiyatıyla yeni sürüm olur; sürüm farkı yazar; taşma yok', async ({ page, ag, ac }) => {
  const t = await teklifAc(page);
  const oku = async () => await (await page.request.get(`${ADRES}/api/siparisler/teklifler/${String(t.id)}`)).json() as { surum: number; satirlar: { miktar: string }[]; eskiSatirlar?: { miktar: string }[] };
  const c = await page.request.post(`${ADRES}/api/siparisler/teklifler/${String(t.id)}/surum-ver`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { surum: (await oku()).surum, fiyatlar: [{ satirId: t.satirId, birimFiyat: '11' }], iskontoOrani: '0', kdvOrani: '20', teslimGun: 14 },
  });
  expect(c.status(), await c.text()).toBe(200);
  await ac(`/siparisler/teklifler/${String(t.id)}`);
  await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Yeni sürüm ver' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Düzenle' }).click();
  const form = page.getByRole('form', { name: 'Teklif' });
  await expect(form.getByText('Sürüm 1 ile aynı.')).toBeVisible();
  await form.getByLabel(/^Kalem 1 miktar/).fill('60');
  await form.getByRole('button', { name: 'Kalem ekle' }).click();
  await form.getByLabel(/^Kalem 2 tanım/).fill('ORN Kama');
  await form.getByLabel(/^Kalem 2 miktar/).fill('5');
  const ver = form.getByRole('button', { name: 'Sürüm 2 olarak ver' });
  await expect(ver).toBeDisabled();
  await form.getByLabel(/^Kalem 2 birim fiyat/).fill('20');
  expect((await tasmaOlc(page)).belge, 'düzenleme formu yatay taşma').toBeLessThanOrEqual(0);
  await ver.click();
  await expect(page.getByRole('dialog', { name: /^Teklif formu/ })).toBeVisible();
  const son = await oku();
  expect([son.satirlar.map((x) => x.miktar), son.eskiSatirlar?.map((x) => x.miktar)]).toEqual([['60.000', '5.000'], ['40.000']]);
  await ac(`/siparisler/teklifler/${String(t.id)}`);
  await page.getByRole('tab', { name: /^Sürümler/ }).click();
  await page.getByRole('button', { name: 'Sürüm 1 ile farkı göster' }).click();
  const fark = page.getByRole('region', { name: 'Kalemler' });
  await expect(fark.getByText('40 adet → 60 adet')).toBeVisible();
  await expect(fark.getByText(/5 adet × 20,00/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'sürüm farkı yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('4687: kabul edilmiş teklifte "Yeni sürüm ver" açılır ve sürüm verilir; kabul edilen sürüm yerinde kalır; taşma yok', async ({ page, ag, ac }) => {
  const t = await teklifAc(page);
  const yol = `${ADRES}/api/siparisler/teklifler/${String(t.id)}`;
  const oku = async () => await (await page.request.get(yol)).json() as { surum: number; durum: string; kabulSurumu: number | null; sonSurumNo: number | null };
  const yaz = async (komut: string, data: Record<string, unknown>) => {
    const c = await page.request.post(`${yol}/${komut}`, { headers: { 'istek-kimligi': randomUUID() }, data: { surum: (await oku()).surum, ...data } });
    expect(c.status(), await c.text()).toBe(200);
  };
  await yaz('surum-ver', { fiyatlar: [{ satirId: t.satirId, birimFiyat: '11' }], iskontoOrani: '0', kdvOrani: '20', teslimGun: 14 });
  await yaz('kabul', { surumNo: 1 });
  await ac(`/siparisler/teklifler/${String(t.id)}`);
  await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
  await page.getByRole('menuitem', { name: 'Yeni sürüm ver' }).click();
  const form = page.getByRole('form', { name: 'Fiyat ve koşullar' });
  const fiyat = form.getByLabel(new RegExp(`^${t.tanim} birim fiyat`));
  await expect(fiyat).toHaveValue('11');
  await fiyat.fill('10');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await form.getByRole('button', { name: 'Sürüm 2 olarak ver' }).click();
  await expect(page.getByRole('dialog', { name: /^Teklif formu/ })).toBeVisible();
  expect(await oku()).toMatchObject({ durum: 'kabul', kabulSurumu: 1, sonSurumNo: 2 });
  expect(ag.hatalar).toEqual([]);
});

test('4687: kartı seçilmiş kalemde satırda malzeme arama yok; sürüm verilmiş teklifte kart menüden değişir', async ({ page, ag, ac }) => {
  const t = await teklifAc(page);
  await ac(`/siparisler/teklifler/${String(t.id)}`);
  const kalemler = page.getByRole('table', { name: 'Teklif kalemleri' });
  await expect(kalemler.getByText(t.tanim)).toBeVisible();
  await expect(page.getByRole('button', { name: /için malzeme (seç|değiştir)$/ })).toHaveCount(0);
  const surum = (await (await page.request.get(`${ADRES}/api/siparisler/teklifler/${String(t.id)}`)).json() as { surum: number }).surum;
  const c = await page.request.post(`${ADRES}/api/siparisler/teklifler/${String(t.id)}/surum-ver`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { surum, fiyatlar: [{ satirId: t.satirId, birimFiyat: '11' }], iskontoOrani: '0', kdvOrani: '20', teslimGun: 14 },
  });
  expect(c.status(), await c.text()).toBe(200);
  await page.reload();
  await expect(kalemler.getByText(t.tanim)).toBeVisible();
  await expect(page.getByRole('button', { name: /için malzeme (seç|değiştir)$/ })).toHaveCount(0);
  await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
  await page.getByRole('menuitem', { name: 'Malzeme kartını değiştir' }).click();
  const pencere = page.getByRole('dialog', { name: 'Malzeme kartını değiştir' });
  await expect(pencere.getByText(t.tanim)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: `${t.tanim} için malzeme değiştir` }).click();
  await expect(page.getByRole('dialog', { name: 'Malzeme kartı seç' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Yeni teklif (3301, 3829, 4423, 4457): Teklifler sayfasında tek form; fiyat ve koşullar aynı formda, alt çubuk taşmadan çizilir', async ({ page, ag, ac }) => {
  await ac('/siparisler/teklifler');
  await page.getByRole('button', { name: 'Yeni teklif' }).click();
  await expect(page).toHaveURL(/\/siparisler\/teklifler\?yeni=1$/);
  await expect(page.getByRole('region', { name: 'Yeni teklif' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Teklif bölümleri' })).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
  const talep = page.getByRole('form', { name: 'Teklif' });
  await expect(talep.getByLabel(/^Konu/)).toBeVisible();
  await expect(talep.getByRole('button', { name: 'Teklifi kaydet' })).toBeVisible();
  await expect(talep.getByRole('button', { name: 'Kaydet, fiyata geç' })).toHaveCount(0);
  await expect(talep.getByLabel('İskonto (%)')).toBeVisible();
  await expect(talep.getByLabel(/^Kalem 1 birim fiyat/)).toBeVisible();
  await expect(talep.getByLabel(/^Kalem 1 tanım/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  // 3301-5, 3400-1: tanıma yazınca kartlar kutunun altında ekrandan taşmadan açılır;
  // listeden seçilince tanım isteğe bağlıdır ve kartın adı yazılır.
  // 5044: açıklama yazılabilir kutudur; kartsızlık, kalem yazılınca altında okunur.
  await expect(talep.getByLabel(/^Kalem 1 açıklama/)).toBeEditable();
  const tanimKutusu = page.getByRole('combobox', { name: /^Kalem 1 tanım/ });
  // 5044: "seçmezseniz" açıklaması geniş açılır alanda, seçeneklerin altındadır; tanım yazılınca kalemin altında kural okunur.
  await tanimKutusu.fill('ab');
  await expect(page.getByText(/Kartsız kalem: siparişe dönüşmeden malzeme seçilir/)).toBeVisible();
  await expect(page.getByText(/Seçmezseniz yazdığınız tanımla kartsız kalem olur/)).toBeVisible();
  await expect(tanimKutusu).toHaveValue('ab');
  const liste = page.getByRole('listbox', { name: /^Kalem 1 tanım/ });
  // Ayrı seçim penceresi yoktur: kart tanım kutusuna yazılıp listeden seçilir.
  await expect(page.getByRole('button', { name: /^(Listeden seç|Malzemeyi değiştir)$/ })).toHaveCount(0);
  let ilk = liste.getByRole('option').first();
  let bulundu = false;
  for (const metin of ['ma', 'an', 'ar', 'er', 'ka', 'in']) {
    await tanimKutusu.fill(metin);
    ilk = liste.getByRole('option').first();
    if (await ilk.waitFor({ timeout: 3_000 }).then(() => true, () => false)) { bulundu = true; break; }
  }
  test.skip(!bulundu, 'örnek veride satılan kart yok');
  const kutu = await liste.boundingBox();
  const genislik = page.viewportSize()?.width ?? 0;
  expect(kutu !== null && kutu.x >= 0 && kutu.x + kutu.width <= genislik, 'arama listesi ekran içinde').toBe(true);
  expect((await tasmaOlc(page)).belge, 'arama listesi açıkken yatay taşma').toBeLessThanOrEqual(0);
  const yazilan = await tanimKutusu.inputValue();
  await tanimKutusu.press('Escape');
  await expect(liste).toBeHidden();
  await expect(tanimKutusu).toHaveValue(yazilan);
  await tanimKutusu.fill(yazilan.slice(0, 1));
  await tanimKutusu.fill(yazilan);
  await ilk.waitFor({ timeout: 3_000 });
  await ilk.click();
  await expect(liste).toBeHidden();
  await expect(page.getByLabel(/^Kalem 1 tanım \(isteğe bağlı\)/)).not.toHaveValue('');
  await expect(page.getByRole('combobox', { name: /^Kalem 1 malzeme kodu/ })).not.toHaveValue('');
  expect((await tasmaOlc(page)).belge, 'malzemeli kalemde yatay taşma').toBeLessThanOrEqual(0);
  // 4457: plan denemesi yok.
  await expect(talep.getByRole('button', { name: 'Kaydet ve planda dene' })).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// 4457: teklif verilince form penceresi açılır; ön izleme PDF'in sayfa resmidir, "PDF indir" aynı PDF'i indirir.
test('Teklif formu PDF olarak iner: ön izleme görünür, dosya teklif ve sürüm adıyla', async ({ page, ac }) => {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  test.skip(firma === undefined, 'örnek veride müşteri firması yok');
  const tanim = `Ekran testi ${randomUUID().slice(0, 8)}`;
  const c = await page.request.post(`${ADRES}/api/siparisler/teklifler/ekle`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { firmaId: firma?.id, baslik: 'Ekran testi teklifi', satirlar: [{ malzemeNo: null, tanim, miktar: '40' }] },
  });
  expect(c.status(), await c.text()).toBe(200);
  const t = await c.json() as { id: number; no: string };
  await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
  await page.getByLabel(new RegExp(`^${tanim} birim fiyat`)).fill('11');
  await page.getByLabel('Teslim süresi (gün)').fill('14');
  await page.getByRole('button', { name: 'Teklifi ver' }).click();
  await expect(page.getByRole('document', { name: `Teklif ${t.no} formunun ön izlemesi` }).getByRole('img').first()).toBeVisible({ timeout: 15_000 });
  const indirme = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF indir' }).click();
  const d = await indirme;
  expect(d.suggestedFilename()).toBe(`${t.no}-S1.pdf`);
  expect(readFileSync(await d.path()).subarray(0, 5).toString()).toBe('%PDF-');
});

// 4026: PDF indirmek teklif formunun PDF'ini teklifin klasörüne (RFQ'suz teklifte müşteri klasörüne) kişinin kendi Ortak Dosyalar hakkıyla ekler.
// Klasörün açık olup olmadığı ve kişinin hakkı örnek veriye bağlıdır; beklenen sonuç aynı kişinin API'sinden okunur, ekran onu söylemelidir.
for (const kullanim of [{ hesap: 'ornek.yonetici' }, { hesap: 'ornek.satis' }] as const) {
  test.describe(`4026 teklif formu PDF'i Ortak Dosyalar'a · ${kullanim.hesap}`, () => {
    test.use(kullanim);
    test('PDF indirince müşteri klasörüne eklenir ya da nedeni yazılır', async ({ page, ac, ag }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'yükleme genişliğe bağlı değil');
      const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar?: { id: number; tur: string }[] })
        .firmalar?.find((f) => f.tur !== 'tedarikci');
      test.skip(firma === undefined, 'örnek veride müşteri firması yok ya da hesap firmaları okuyamıyor');
      const tanim = `Ekran testi ${randomUUID().slice(0, 8)}`;
      const c = await page.request.post(`${ADRES}/api/siparisler/teklifler/ekle`, {
        headers: { 'istek-kimligi': randomUUID() }, data: { firmaId: firma?.id, baslik: 'Ekran testi teklifi', satirlar: [{ malzemeNo: null, tanim, miktar: '40' }] },
      });
      test.skip(c.status() === 403, 'hesap teklif açamıyor');
      expect(c.status(), await c.text()).toBe(200);
      const t = await c.json() as { id: number; no: string };
      await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
      await page.getByLabel(new RegExp(`^${tanim} birim fiyat`)).fill('11');
      await page.getByLabel('Teslim süresi (gün)').fill('14');
      await page.getByRole('button', { name: 'Teklifi ver' }).click();
      await expect(page.getByRole('button', { name: 'PDF indir' })).toBeEnabled({ timeout: 15_000 });
      await page.getByRole('button', { name: 'PDF indir' }).click();
      const bildirim = page.getByText(/PDF('i)? .*(eklendi|eklenmedi)\.$/);
      await expect(bildirim).toBeVisible({ timeout: 15000 });
      const klasor = await page.request.get(`${ADRES}/api/ortak-dosyalar/kayit/firma/${String(firma?.id)}`);
      const klasorId = klasor.status() === 200 ? (await klasor.json() as { klasorId: number | null }).klasorId : null;
      const metin = await bildirim.textContent();
      if (klasor.status() === 403) expect(metin).toBe("Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.");
      else if (klasorId === null) expect(metin).toBe("Müşteri klasörü bulunamadığı için PDF Ortak Dosyalar'a eklenmedi.");
      else {
        // 4026 a: PDF kayıt klasörünün "Fiyatlı formlar" alt klasöründedir; kişi ekleyemiyorsa alt klasör null döner.
        const alt = await page.request.post(`${ADRES}/api/ortak-dosyalar/kayit/firma/${String(firma?.id)}/fiyatli-formlar-ac`);
        const altId = alt.status() === 200 ? (await alt.json() as { klasorId: number | null }).klasorId : null;
        const dosyalar = altId === null ? {} : await (await page.request.get(`${ADRES}/api/ortak-dosyalar/klasorler/${String(altId)}/dosyalar`)).json() as { dosyalar?: { ad: string }[] };
        const eklendi = (dosyalar.dosyalar ?? []).some((d) => d.ad === `Teklif ${t.no} S1.pdf`);
        expect(metin).toBe(eklendi ? "Teklif formunun PDF'i müşteri klasöründe Fiyatlı formlar'a eklendi." : "Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.");
      }
      // Hakkı olmayan kişide klasör sorgusunun 403'ü tarayıcı konsoluna düşer; beklenen durumdur.
      expect(ag.hatalar.filter((h) => !/status of 403/.test(h))).toEqual([]);
    });
  });
}
