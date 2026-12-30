import type { Page } from '@playwright/test';
import { kmGirisAyrintisi, kmGirisBekleyenCevabi, kmGirisCevabi, kmGirisKaydi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4829: Red kararında iade edilenin yenisi siparişte beklensin mi sorulur (masaüstü formu ve kalite terminali); yenisi beklenen sipariş
// listede ve kendi sayfasında yazar. Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır.
const kayit = (ek: object = {}) => kmGirisKaydi.parse({
  malKabulSatirId: 41, gkkNo: 'GKK-ORN-0041', gkkTuru: 'hammadde', malKabulNo: 'MK-ORN-0041', zaman: '2026-12-23T08:00:00.000000+03:00', malzemeId: 1, malzemeKod: 'ORN-CUB-20', malzemeAd: 'ORN yuvarlak çubuk',
  birim: 'adet', partiId: 5, partiEtiketi: 'LT-ORN-0005', sertifikaVar: true, tedarikciAdi: 'ORN Çelik Ticaret', siparisNo: 'SP-ORN-0105', miktar: '12', durum: 'karar_bekliyor', kabulMiktar: '9', hataliMiktar: '3',
  gkkKisiAd: 'ORN Kaliteci', gkkZaman: '2026-12-23T09:00:00.000000+03:00', karar: null, ncrNo: null, kararKisiAd: null, kararZaman: null, not: null,
  iadeLotu: { siparisMiktari: '12', siparisNeti: '12', lotNeti: '12', lotStogu: '12', birim: 'adet', engel: null }, yenisiBeklenir: null, ...ek,
});
const ayrinti = kmGirisAyrintisi.parse({
  kartTuru: 'Hammadde', kartTuruKodu: 'hammadde', gkkNoBicimi: 'GKK-2026-0001', cinsi: null, kalite: 'ORN kalite', form: 'Yuvarlak çubuk', durum: null, yuzey: null, standartlar: [], tolerans: null,
  istenenSertifikalar: [], mensei: null, olculer: [], resimNo: null, revizyon: null, islemler: [], dokumNo: null, tedarikciPartiNo: null, sertifikaNo: null, kontrol: null,
});
async function girisSahtesi(page: Page): Promise<unknown[]> {
  const kararlar: unknown[] = [];
  let k = kayit();
  await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: kmGirisBekleyenCevabi.parse({ kayitlar: k.karar === null ? [k] : [], fason: [], kaynakta: [] }) }));
  await page.route('**/api/kalite-merkezi/giris/41', (r) => r.fulfill({ json: kmGirisCevabi.parse({ kayit: k, ayrinti }) }));
  await page.route('**/api/kalite-merkezi/giris/41/karar', (r) => {
    const g = r.request().postDataJSON() as { yenisiBeklenir?: boolean };
    kararlar.push(g);
    k = kayit({ durum: 'kapandi', karar: 'red', ncrNo: 'NCR-ORN-0041', kararKisiAd: 'ORN Kaliteci', kararZaman: '2026-12-23T10:00:00.000000+03:00', not: 'ORN çizik', iadeLotu: null, yenisiBeklenir: g.yenisiBeklenir ?? null });
    return r.fulfill({ json: kmGirisCevabi.parse({ kayit: k, ayrinti }) });
  });
  return kararlar;
}

test.describe('kaliteci', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('4829: Red kararında soru Evet seçili ve adediyle görünür, tuşlar 44 pikselden küçük değil, taşma yok; Hayır gönderilir ve kapanan kararda yazar', async ({ page, ac }) => {
    const kararlar = await girisSahtesi(page);
    await ac('/kalite-merkezi/giris-kontrolu');
    await page.getByRole('button', { name: /^Karar bekleyen/ }).first().click();
    await page.getByText('GKK-ORN-0041').locator('visible=true').first().click();
    await page.getByRole('dialog').getByRole('combobox', { name: /^Karar/ }).selectOption('red');
    const soru = page.getByRole('group', { name: 'Yenisi beklenir mi?' }).first();
    const evet = soru.getByRole('button', { name: /^Evet, yenisi beklenir/ }), hayir = soru.getByRole('button', { name: /^Hayır/ });
    await expect(evet).toHaveAttribute('aria-pressed', 'true');
    await expect(evet).toContainText('Siparişte 3 adet yeniden beklenir');
    await hayir.scrollIntoViewIfNeeded();
    for (const t of [evet, hayir]) expect((await t.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await kutusundanTasanlar(page, '.tc-gsecim, .tc-gsecim-dugme')).toEqual([]);
    await hayir.click();
    await page.getByLabel('Gerekçe').fill('ORN çizik');
    await page.getByRole('button', { name: 'Kararı yaz' }).click();
    await expect(page.getByText('Beklenmez', { exact: true })).toBeVisible();
    expect(kararlar).toEqual([expect.objectContaining({ karar: 'red', not: 'ORN çizik', yenisiBeklenir: false })]);
  });

  for (const [en, boy] of [[360, 780], [768, 1024], [1280, 900]] as const) {
    test(`4829: kalite terminali ${String(en)}: gerekçe adımında soru Evet seçili, taşma yok, seçim kararla gider`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      const kararlar = await girisSahtesi(page);
      const p = {
        id: `ekran-4829-${bilgi.testId}-${String(bilgi.retry)}-${String(process.pid)}`, no: 'UE-ORN-4829', opType: 'cnc', st: {}, partNo: 'ORN-PRC-3', part: 'ORN burç', rev: 'A', op: 'Op 30 · Son kontrol', machine: 'ORN-KONTROL',
        target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
      };
      await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-KONTROL')); });
      await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1, govde: p }] } }));
      await ac('/uretim-terminali');
      await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
      await page.getByRole('tab', { name: /Karar kuyruğu/ }).click();
      await page.getByText('MK-ORN-0041').locator('visible=true').first().click();
      await page.getByRole('radio', { name: /^Red/ }).click();
      await page.getByRole('button', { name: /Gerekçeye geç/ }).click();
      const soru = page.getByRole('radiogroup', { name: 'Yenisi beklenir mi?' });
      await soru.scrollIntoViewIfNeeded();
      await expect(soru.getByRole('radio', { name: 'Evet' })).toBeChecked();
      await expect(page.getByText('Siparişte 3 adet yeniden beklenir. Sonradan değişmez.')).toBeVisible();
      for (const ad of ['Evet', 'Hayır']) expect((await soru.getByRole('radio', { name: ad }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(await kutusundanTasanlar(page, '.tc-kt-gerekce, .tc-kt-segment, .tc-kt-segment-tus')).toEqual([]);
      await page.getByRole('button', { name: 'Kılavuzun Parça İçerisinde Kırılması' }).click();
      const red = page.getByRole('button', { name: /^Red .*basılı tutun/ });
      await red.scrollIntoViewIfNeeded();
      await expect(red).toBeEnabled();
      const k = (await red.boundingBox())!;
      await page.mouse.move(k.x + k.width / 2, k.y + k.height / 3);
      await page.mouse.down();
      await expect.poll(() => kararlar.length).toBe(1);
      await page.mouse.up();
      expect(kararlar).toEqual([expect.objectContaining({ karar: 'red', yenisiBeklenir: true })]);
    });
  }
});

test.describe('satın alma', () => {
  test.use({ hesap: 'ornek.yonetici' });
  for (const buyukYazi of [false, true]) test(`4829: yenisi beklenen iade siparişler listesinde ve siparişin sayfasında yazar; gecikme sayılmaz; taşma yok${buyukYazi ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
    if (buyukYazi) await yazi130(page);
    interface Karar { siparisler: { satirlar: Record<string, unknown>[] }[] }
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({
      kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR, siparisFasonlari: [],
      talepler: TALEPLER.map((t) => (t['id'] !== '00000000-0000-4000-8000-000000441805' ? t : {
        ...t, karar: { ...(t['karar'] as Karar), siparisler: (t['karar'] as Karar).siparisler.map((s) => ({
          ...s, beklenenTeslim: '2026-01-05', satirlar: s.satirlar.map((x, i) => (i === 0 ? { ...x, teslimAlinan: '9', iadeEdilen: '3', iadeBekleme: '2099-01-05' } : { ...x, teslimAlinan: x['miktar'] })),
        })) },
      })),
    }) }));
    await ac('/satin-alma/siparisler');
    const satir = page.locator('tbody tr[data-satir]', { hasText: 'SP-ORN-0105' }).first();
    await expect(satir.getByText('İade edildi, 3 adet bekleniyor')).toBeVisible({ timeout: 15_000 });
    await expect(satir.getByText(/gecikti/)).toHaveCount(0);
    await satir.getByText('İade edildi, 3 adet bekleniyor').scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    // Dar kartta rozet kartın dışına taşıp listeyi yana kaydırmaz.
    const rozet = satir.getByText('İade edildi, 3 adet bekleniyor');
    const [r, k] = [(await rozet.boundingBox())!, (await satir.boundingBox())!];
    expect(r.x + r.width).toBeLessThanOrEqual(k.x + k.width);
    await satir.getByText('SP-ORN-0105').first().click();
    await expect(page.getByRole('heading', { name: 'SP-ORN-0105' }).first()).toBeVisible();
    await expect(page.getByText('İade edildi, 3 adet bekleniyor').locator('visible=true').first()).toBeVisible();
    await expect(page.getByText('İade edilenin yenisi bekleniyor').locator('visible=true').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
