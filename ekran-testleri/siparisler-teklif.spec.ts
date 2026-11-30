import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Teklif ver tek sayfa, fiyat ve termin bölümü (44, 3301, 3829): 360, 768 ve 1280 genişlikte yatay taşma yok; termin yerleşimi, kâr ve alt çubuk görünür.
// İki yol da deneme cevabı yönlendirilerek çizilir: Planlama sayfası açılınca boş çalışmayı kurduğundan (657 a) motorun bağlı olup olmadığı
// aynı veritabanında koşan öteki testlere bağlıdır. "cozucu-yok" cevabını sunucu birim testleri sınar (siparisler/teklif-deneme.test.ts).
test.use({ hesap: 'ornek.yonetici' });

const DENEME = {
  durum: 'hazir', planSurumu: '1', gecerlilik: null, istenenTermin: null, yerlesim: 'arkaya', baslangic: null, planTermini: '2099-07-14', termin: '2099-07-14', terminGun: null,
  yetisir: null, onayGerekli: false, satinalmaGerekli: true, maliyetToplami: '400.00', genelGiderSaatBasi: '10.00',
  kayanlar: [{ siparis: 'ORN-SS-1', once: '2099-07-01T10:00:00+03:00', sonra: '2099-07-04T10:00:00+03:00', termin: '2099-07-02', gecikir: true }],
  plan: {
    baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-07-20T00:00:00+03:00', kapaliGunler: ['2099-07-05', '2099-07-12'],
    hatlar: [{ makineId: 'ORN-T1', ad: 'Örnek torna', fason: false }, { makineId: 'ORN-T2', ad: 'Örnek freze', fason: false }],
    bloklar: [
      { makineId: 'ORN-T1', tur: 'siparis', etiket: 'ORN-SS-1', kalem: null, adim: '10', baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-07-04T10:00:00+03:00', gecikir: true },
      { makineId: 'ORN-T2', tur: 'satis-taslagi', etiket: 'TK-2099-001', kalem: 1, adim: '20', baslangic: '2099-07-03T08:00:00+03:00', bitis: '2099-07-06T08:00:00+03:00', gecikir: false },
      { makineId: 'ORN-T1', tur: 'teklif', etiket: 'Bu teklif', kalem: 1, adim: '10', baslangic: '2099-07-08T08:00:00+03:00', bitis: '2099-07-10T16:00:00+03:00', gecikir: false },
    ],
  },
};
const ADET = {
  durum: 'hazir',
  satirlar: [['0.5', '20.000', '2099-07-12', '13.0000', '260.00'], ['1', '40.000', '2099-07-14', '10.0000', '400.00'], ['2', '80.000', '2099-07-18', '8.0000', '640.00'], ['4', '160.000', '2099-07-25', '7.0000', '1120.00']]
    .map(([carpan, adet, termin, birim, toplam]) => ({ carpan, termin, maliyetToplami: toplam, kalemler: [{ satirId: 0, adet, birimMaliyet: birim }] })),
};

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

test('Teklif termin ve fiyat: plan denemesiyle termin, maliyet, kâr ve fiyat taşmadan çizilir', async ({ page, ag, ac }) => {
  const t = await teklifAc(page);
  await page.route(`**/api/siparisler/teklifler/${String(t.id)}/termin-denemesi**`, (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      ...DENEME,
      istenenTermin: new URL(r.request().url()).searchParams.get('istenenTermin'),
      yerlesim: new URL(r.request().url()).searchParams.get('yerlesim') ?? 'arkaya',
      baslangic: new URL(r.request().url()).searchParams.get('baslangic'),
      kalemler: [{
        satirId: t.satirId, sira: 1, tanim: t.tanim, malzemeNo: 1, adet: '40', plansiz: false, yerlesti: true, bitis: '2099-07-10T16:00:00+03:00', planTermini: '2099-07-14',
        malzemeGelisi: '2099-07-03T08:00:00+03:00', satinalma: [{ kod: 'ORN-HM', miktar: '12.5', birim: 'kg', gelis: '2099-07-03T08:00:00+03:00' }],
        birimMaliyet: '10.0000', toplamMaliyet: '400.00', eksikVeri: [],
        dokum: [{ tur: 'malzeme', ad: 'Malzeme', tezgah: null, saat: null, tutar: '100.00' }, { tur: 'isleme', ad: '10', tezgah: 'ORN-T1', saat: '2.00', tutar: '300.00' }],
      }],
    }),
  }));
  await page.route(`**/api/siparisler/teklifler/${String(t.id)}/adet-denemesi**`, (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...ADET, satirlar: ADET.satirlar.map((s) => ({ ...s, kalemler: s.kalemler.map((k) => ({ ...k, satirId: t.satirId })) })) }),
  }));
  await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
  const form = page.getByRole('form', { name: 'Fiyat ve koşullar' });
  // 3427-2 b: plan denemesi istenince açılır.
  await form.getByRole('button', { name: 'Planda dene' }).click();
  await expect(form.getByText('14.07.2099').first()).toBeVisible();
  await expect(form.getByRole('region', { name: 'Plan denemesi' })).toBeVisible();
  await expect(form.getByRole('table', { name: 'Adet değişirse' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Teklif bölümleri' }).getByRole('button', { name: 'Koşullar' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(form.getByRole('group', { name: 'Kâr oranı' })).toBeVisible();
  await expect(form.getByRole('table', { name: 'Maliyet dökümü' })).toBeVisible();
  await expect(form.getByLabel(new RegExp(`^${t.tanim} birim fiyat`))).toHaveValue('12,50');
  // 3326: seçilen günde başlatmada plandan tıklanan gün başlangıç günü olur.
  await form.getByLabel('Seçilen günde başlat').check();
  const gun = form.getByRole('group', { name: 'Başlangıç' }).getByRole('button', { name: /^08\.07\.2099/ });
  await gun.click();
  await expect(gun).toHaveAttribute('aria-pressed', 'true');
  await expect(form.getByRole('definition').filter({ hasText: '08.07.2099' }).first()).toBeVisible();
  // Seçilen günde başlatmada kimse kaymaz: kayan listesi ve onay kutusu çizilmez (yönlendirilen cevapta kayan olsa da).
  await expect(form.getByText(/terminini kaçırır/)).toHaveCount(0);
  await expect(form.locator('.tc-sp-blok-yazi', { hasText: 'Bu teklif' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await form.getByLabel('Terminden geriye').check();
  await form.getByLabel(/^İstenen termin/).fill('2099-07-05');
  await expect(form.getByRole('table', { name: 'Bitişi değişen siparişler' })).toBeVisible();
  await expect(form.getByLabel('Tutar', { exact: true })).toBeVisible();
  // 3829: 480 altında çubukta yalnız KDV dahil tutar ve düğme; tutar ve iskontolu tutar koşullar bölümünde.
  const dar = (page.viewportSize()?.width ?? 0) < 480;
  await expect(form.getByLabel('Tutar özeti')).toBeVisible({ visible: dar });
  await expect(form.getByLabel('Tutar', { exact: true }).getByText('Teklif tutarı')).toBeVisible({ visible: !dar });
  await expect(form.getByRole('button', { name: 'Teklifi ver' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  // Sayfa sonundaki bölüm çizgiye çıkamasa da tıklanınca ve kaydırma bitince işaretli kalır.
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    const atlama = page.getByRole('navigation', { name: 'Teklif bölümleri' });
    for (const ad of ['Kalemler', 'Koşullar', 'Fiyat ve termin']) {
      await atlama.getByRole('button', { name: ad }).click();
      await page.waitForTimeout(150);
      await expect(atlama.getByRole('button', { name: ad })).toHaveAttribute('aria-current', 'location');
    }
  }
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Teklif termin ve fiyat: motor bağlı değilken elle fiyat ve termin taşmadan çizilir', async ({ page, ag, ac }) => {
  const t = await teklifAc(page);
  await page.route(`**/api/siparisler/teklifler/${String(t.id)}/termin-denemesi**`, (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      durum: 'cozucu-yok', planSurumu: null, gecerlilik: null, istenenTermin: null, yerlesim: 'arkaya', baslangic: null, planTermini: null, termin: null, terminGun: null, yetisir: null,
      onayGerekli: false, satinalmaGerekli: false, maliyetToplami: null, genelGiderSaatBasi: null, kayanlar: [], plan: null,
      kalemler: [{
        satirId: t.satirId, sira: 1, tanim: t.tanim, malzemeNo: 1, adet: '40', plansiz: false, yerlesti: false, bitis: null, planTermini: null,
        malzemeGelisi: null, satinalma: [], birimMaliyet: null, toplamMaliyet: null, dokum: null, eksikVeri: [],
      }],
    }),
  }));
  await page.route(`**/api/siparisler/teklifler/${String(t.id)}/adet-denemesi**`, (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ durum: 'cozucu-yok', satirlar: [] }),
  }));
  await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
  const form = page.getByRole('form', { name: 'Fiyat ve koşullar' });
  // 3427-2 b: plan denemesi istenince açılır.
  await form.getByRole('button', { name: 'Planda dene' }).click();
  await expect(form.getByText('Termin denemesi kullanılamıyor')).toBeVisible();
  await form.getByLabel(new RegExp(`^${t.tanim} birim fiyat`)).fill('11');
  // 3829: koşullar aynı formda, altta; elle termin ve tek gönder düğmesi.
  await expect(form.getByLabel('Termin tarihi')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Teklifi ver' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Teklif termin ve fiyat (3347): kalem yerleşmezse sebebi kalem kalem yazılır, plan şeridi yine çizilir, taşma yok', async ({ page, ag, ac }) => {
  const t = await teklifAc(page);
  const neden = ['OP 10 Örnek freze: işi yapabilecek tezgâh ya da fasoncu yok (İstasyonlar > Makineler)', 'OP 20 Örnek taşlama: önceki adım (OP 10 Örnek freze) yerleşmedi'];
  await page.route(`**/api/siparisler/teklifler/${String(t.id)}/termin-denemesi**`, (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      ...DENEME, planTermini: null, termin: null, maliyetToplami: null, genelGiderSaatBasi: null, kayanlar: [],
      plan: { ...DENEME.plan, bloklar: DENEME.plan.bloklar.filter((b) => b.tur !== 'teklif') },
      kalemler: [{
        satirId: t.satirId, sira: 1, tanim: t.tanim, malzemeNo: 1, adet: '40', plansiz: false, yerlesti: false, bitis: null, planTermini: null,
        malzemeGelisi: null, satinalma: [], birimMaliyet: null, toplamMaliyet: null, dokum: null, eksikVeri: neden,
      }],
    }),
  }));
  await page.route(`**/api/siparisler/teklifler/${String(t.id)}/adet-denemesi**`, (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ durum: 'cozucu-yok', satirlar: [] }),
  }));
  await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
  const form = page.getByRole('form', { name: 'Fiyat ve koşullar' });
  // 3427-2 b: plan denemesi istenince açılır.
  await form.getByRole('button', { name: 'Planda dene' }).click();
  const liste = form.getByRole('list', { name: 'Yerleşmeyen kalemler' });
  await expect(liste.getByText(`1. ${t.tanim}`)).toBeVisible();
  for (const n of neden) await expect(liste.getByRole('list', { name: `${t.tanim} sebepleri` }).getByText(n)).toBeVisible();
  await expect(form.getByText(/Genel gider oranı tanımlı değil/)).toHaveCount(0);
  await expect(form.getByRole('region', { name: 'Plan denemesi' })).toBeVisible();
  await expect(form.getByText('Bu teklifin yerleşen adımı yok; şeritte yalnız plandaki işler görünür.')).toBeVisible();
  await expect(form.getByLabel(new RegExp(`^${t.tanim} birim fiyat`))).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) {
    const w = page.viewportSize()?.width ?? 0;
    await page.setViewportSize({ width: w, height: 2600 });
    await form.getByRole('region', { name: 'Termin' }).screenshot({ path: `${klasor}/3347-g${String(w)}.png` });
  }
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Yeni teklif (3301, 3829): tek sayfa, bölüm atlama ve alt çubuk taşmadan çizilir; kayıtsız talepte fiyat ve termin nedenini yazar', async ({ page, ag, ac }) => {
  await ac('/siparisler/teklifler/yeni');
  const atlama = page.getByRole('navigation', { name: 'Teklif bölümleri' });
  await expect(atlama).toBeVisible();
  await expect(atlama.getByRole('button')).toHaveText(['Müşteri ve konu', 'Kalemler', 'Fiyat ve termin']);
  await expect(page.getByRole('tab')).toHaveCount(0);
  const talep = page.getByRole('form', { name: 'Talep' });
  await expect(talep.getByLabel(/^Konu/)).toBeVisible();
  await expect(talep.getByRole('button', { name: 'Kaydet, fiyata geç' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await atlama.getByRole('button', { name: 'Kalemler' }).click();
  await expect(page.getByLabel(/^Kalem 1 tanım/)).toBeVisible();
  // 768 ve üstünde atlama satırı yapışkan, bulunulan bölüm işaretli (tıklanan bölüm, kaydırma sonrası da).
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  if (genis) {
    await expect(atlama).toHaveCSS('position', 'sticky');
    await expect(atlama.getByRole('button', { name: 'Kalemler' })).toHaveAttribute('aria-current', 'location');
    await page.waitForTimeout(150);
    await expect(atlama.getByRole('button', { name: 'Kalemler' })).toHaveAttribute('aria-current', 'location');
    await expect(atlama.locator('[aria-current]')).toHaveCount(1);
  }
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  // 3301-5, 3400-1: malzemesiz kalemde ileti görünür; tanıma yazınca kartlar kutunun altında ekrandan taşmadan açılır;
  // listeden seçilince tanım isteğe bağlıdır ve kartın adı yazılır.
  await expect(page.getByText(/Kartsız kalem: siparişe dönüşmeden malzeme seçilir/)).toBeVisible();
  const tanimKutusu = page.getByRole('combobox', { name: /^Kalem 1 tanım/ });
  await tanimKutusu.fill('ab');
  const liste = page.getByRole('listbox', { name: /^Kalem 1 tanım/ });
  await expect(liste).toBeVisible();
  const kutu = await liste.boundingBox();
  const genislik = page.viewportSize()?.width ?? 0;
  expect(kutu !== null && kutu.x >= 0 && kutu.x + kutu.width <= genislik, 'arama listesi ekran içinde').toBe(true);
  expect((await tasmaOlc(page)).belge, 'arama listesi açıkken yatay taşma').toBeLessThanOrEqual(0);
  await tanimKutusu.press('Escape');
  await expect(liste).toBeHidden();
  await expect(tanimKutusu).toHaveValue('ab');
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
  await ilk.click();
  await expect(liste).toBeHidden();
  await expect(page.getByLabel(/^Kalem 1 tanım \(isteğe bağlı\)/)).not.toHaveValue('');
  await expect(page.getByRole('button', { name: 'Kalem 1 kartını kaldır' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'malzemeli kalemde yatay taşma').toBeLessThanOrEqual(0);
  // Kartlı kalemde talep kaydedilip plan denemesi açılabilir; kayıtsız talepte fiyat bölümü yalnız nedeni yazar.
  await expect(talep.getByRole('button', { name: 'Kaydet ve planda dene' })).toBeVisible();
  await atlama.getByRole('button', { name: 'Fiyat ve termin' }).click();
  await expect(page.getByText(/Önce talebi kaydedin/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// Teklif formu basımda boş çıkmasın: başka modülün basım kuralı (body * gizli) basım kopyasını görünmez yapıyordu.
test('Teklif formu basımda görünür: Yazdır / PDF kopyası kâğıda çıkar', async ({ page, ac }) => {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  test.skip(firma === undefined, 'örnek veride müşteri firması yok');
  const tanim = `Ekran testi ${randomUUID().slice(0, 8)}`;
  const c = await page.request.post(`${ADRES}/api/siparisler/teklifler/ekle`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { firmaId: firma?.id, baslik: 'Ekran testi teklifi', satirlar: [{ malzemeNo: null, tanim, miktar: '40' }] },
  });
  expect(c.status(), await c.text()).toBe(200);
  const t = await c.json() as { id: number };
  await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
  await page.getByLabel(new RegExp(`^${tanim} birim fiyat`)).fill('11');
  await page.getByLabel('Teslim süresi (gün)').fill('14');
  await page.getByRole('button', { name: 'Teklifi ver' }).click();
  await expect(page.getByRole('button', { name: 'Yazdır / PDF' })).toBeEnabled();
  await page.emulateMedia({ media: 'print' });
  const baski = page.locator('.tc-tf-baski .tc-tf-kagit');
  await expect(baski).toBeVisible();
  await expect(baski.getByText(tanim)).toBeVisible();
});

// 4026: basım teklif formunun PDF'ini teklifin klasörüne (RFQ'suz teklifte müşteri klasörüne) kişinin kendi Ortak Dosyalar hakkıyla ekler.
// Klasörün açık olup olmadığı ve kişinin hakkı örnek veriye bağlıdır; beklenen sonuç aynı kişinin API'sinden okunur, ekran onu söylemelidir.
for (const kullanim of [{ hesap: 'ornek.yonetici' }, { hesap: 'ornek.satis' }] as const) {
  test.describe(`4026 teklif formu PDF'i Ortak Dosyalar'a · ${kullanim.hesap}`, () => {
    test.use(kullanim);
    test('basınca PDF müşteri klasörüne eklenir ya da nedeni yazılır', async ({ page, ac, ag }, bilgi) => {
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
      await page.evaluate(() => { window.print = () => undefined; });
      await expect(page.getByRole('button', { name: 'Yazdır / PDF' })).toBeEnabled();
      await page.getByRole('button', { name: 'Yazdır / PDF' }).click();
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
