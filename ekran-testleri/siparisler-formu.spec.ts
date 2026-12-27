import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 3903 (E Tek akış): sipariş formu tek yüzeyde akar; bölüm düğmesi ve aç/kapa yok, kalem satır içinde, en altta özet (tutar,
// eksikler, PDF indir, kayıt). 360, 768 ve 1280 genişlikte yatay taşma yok, özet son bölümdür. Taslak API'den açılır; ekran kayıt göndermez. Veri örnek veriden ya da ORN-.
test.use({ hesap: 'ornek.yonetici' });

const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function taslakAc(page: Page): Promise<number> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kartlar = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar;
  test.skip(firma === undefined || kartlar.length === 0, 'örnek veride müşteri firması ya da satılan kart yok');
  const c = await page.request.post(`${ADRES}/api/siparisler/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: {
      firmaId: firma?.id, musteriSiparisNo: `ORN-PO-${randomUUID().slice(0, 8)}`, siparisTarihi: gun(0), termin: gun(45), kdvOrani: '20', odemeKosulu: '30 gün vadeli', aciklama: null,
      satirlar: [
        { malzemeNo: kartlar[0]?.no, miktar: '120', birimFiyat: '18.40', termin: null, aciklama: null },
        { malzemeNo: kartlar[1]?.no ?? kartlar[0]?.no, miktar: '40', birimFiyat: null, termin: null, aciklama: null },
      ],
    },
  });
  expect(c.status(), await c.text()).toBe(200);
  return (await c.json() as { id: number }).id;
}

test('Sipariş formu: tek akış ve en altta özet taşmadan çizilir; fiyatsız kalem özette sayılır (3903 E)', async ({ page, ag, ac }) => {
  const id = await taslakAc(page);
  ag.sifirla();
  await ac(`/siparisler/${String(id)}/duzenle`);
  const ozet = page.getByRole('region', { name: 'Özet' });
  await expect(ozet.getByText('Genel toplam')).toBeVisible();
  await expect(ozet.getByText('1 kalem fiyatsız; toplama girmedi. Fiyatsız sipariş onaylanmaz.')).toBeVisible();
  // 3903-3: PDF ortak belge parçasıyla tarayıcıda basılır ve iner (basım penceresi yok); Türkçe harfler için yazı tipi uygulamayla gelir.
  const inen = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF indir' }).click();
  const dosya = await inen;
  // POSIX yerelli Linux'ta Chromium Türkçe harfli adı "download" yapar (C.UTF-8'de ad korunur); ad siparis-pdf.test.ts'de ölçülür.
  expect(dosya.suggestedFilename()).toMatch(/^(Satış siparişi .+\.pdf|download)$/);
  const icerik = await readFile(await dosya.path());
  expect(icerik.subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByRole('navigation', { name: 'Sipariş bölümleri' })).toHaveCount(0);
  const bolumler = await page.locator('.tc-spf-bolum > h2').evaluateAll((l) => l.map((o) => o.firstChild?.textContent?.trim()));
  expect(bolumler).toEqual(['Müşteri ve sipariş', 'Kalemler', 'Sözleşme ve ödeme', 'Özet']);
  await expect(page.getByLabel('Kalem 1 tutar')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// 4423 D3: kalem ortak kalem tablosunda tek satır; Sözleşme ve ödemenin kısa alanları geniş ekranda tek satır (eşit ızgara).
test('Sipariş formu (4423 D3): geniş ekranda kalem ve sözleşme alanları tek satırda, hiçbir genişlikte taşma yok', async ({ page, ag, ac }) => {
  const id = await taslakAc(page);
  ag.sifirla();
  await ac(`/siparisler/${String(id)}/duzenle`);
  const miktar = page.getByLabel(/^Kalem 1 miktar/);
  await expect(miktar).toBeVisible();
  const ust = async (alan: ReturnType<Page['getByLabel']>): Promise<number> => Math.round((await alan.boundingBox())?.y ?? -1);
  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    const kalem = await ust(miktar);
    for (const ad of [/^Kalem 1 termin/, /^Kalem 1 karşılama/]) expect(Math.abs(await ust(page.getByLabel(ad)) - kalem), String(ad)).toBeLessThanOrEqual(2);
    const sozlesme = await ust(page.getByLabel(/^Ödeme çeşidi/));
    const adlar = (await page.getByLabel(/^Gecikme cezası/).count()) > 0 ? [/^Gecikme cezası/, /^Ceza tavanı/, /^Ödeme vadesi/, /^Ödeme yöntemi/] : [/^Ödeme yöntemi/];
    for (const ad of adlar) expect(Math.abs(await ust(page.getByLabel(ad)) - sozlesme), String(ad)).toBeLessThanOrEqual(2);
  }
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('Yeni sipariş (4423): listenin sayfasında açılır; boş formda eksikler özette listelenir', async ({ page, ag, ac }) => {
  await ac('/siparisler');
  // Liste boşken aynı düğme boş durum metninin altında da vardır; araç çubuğundaki ilk sıradadır.
  await page.getByRole('button', { name: 'Yeni sipariş' }).first().click();
  await expect(page).toHaveURL(/\/siparisler\?yeni=1$/);
  await expect(page.getByRole('region', { name: 'Yeni satış siparişi' })).toBeVisible();
  const ozet = page.getByRole('region', { name: 'Özet' });
  await expect(ozet.getByText('Müşteri: Firma seçin.')).toBeVisible();
  await expect(ozet.getByText('Kalem 1: Malzeme kartı seçin.')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 4026: kayıttan sonra formun PDF'i siparişin klasörüne kişinin kendi Ortak Dosyalar hakkıyla eklenir; fiyatı görmeyende yükleme yapılmaz.
// Klasörün açık olup olmadığı ve kişinin hakkı örnek veriye bağlıdır; beklenen sonuç aynı kişinin API'sinden okunur, ekran onu söylemelidir.
for (const kullanim of [{ hesap: 'ornek.yonetici' }, { hesap: 'ornek.satis' }] as const) {
  test.describe(`4026 sipariş formu PDF'i Ortak Dosyalar'a · ${kullanim.hesap}`, () => {
    test.use(kullanim);
    test('kaydedince PDF sipariş klasörüne eklenir ya da nedeni yazılır', async ({ page, ac, ag }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'yükleme genişliğe bağlı değil');
      const firmalar = await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`);
      test.skip(firmalar.status() !== 200, 'hesap firmaları okuyamıyor');
      const id = await taslakAc(page);
      const oturum = await (await page.request.get(`${ADRES}/api/oturum`)).json() as { kullanici: { islemler: string[] } };
      const fiyatGorur = oturum.kullanici.islemler.includes('siparisler.fiyat-oku');
      const no = (await (await page.request.get(`${ADRES}/api/siparisler/${String(id)}`)).json() as { no: string }).no;
      ag.sifirla();
      await ac(`/siparisler/${String(id)}/duzenle`);
      await page.getByLabel('Açıklama', { exact: true }).fill('ORN 4026 ekran testi');
      await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/siparisler/${String(id)}$`));
      const bildirim = page.getByText(/PDF('i)? .*(eklendi|eklenmedi)\.$/);
      if (!fiyatGorur) {
        await page.waitForTimeout(1500);
        await expect(bildirim).toHaveCount(0);
        return;
      }
      await expect(bildirim).toBeVisible({ timeout: 15000 });
      const klasor = await page.request.get(`${ADRES}/api/ortak-dosyalar/kayit/siparis/${String(id)}`);
      const klasorId = klasor.status() === 200 ? (await klasor.json() as { klasorId: number | null }).klasorId : null;
      const metin = await bildirim.textContent();
      if (klasor.status() === 403) expect(metin).toBe("Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.");
      else if (klasorId === null) expect(metin).toBe("Sipariş klasörü bulunamadığı için PDF Ortak Dosyalar'a eklenmedi.");
      else {
        // 4026 a: PDF kayıt klasörünün "Fiyatlı formlar" alt klasöründedir; kişi ekleyemiyorsa alt klasör null döner.
        const alt = await page.request.post(`${ADRES}/api/ortak-dosyalar/kayit/siparis/${String(id)}/fiyatli-formlar-ac`);
        const altId = alt.status() === 200 ? (await alt.json() as { klasorId: number | null }).klasorId : null;
        const dosyalar = altId === null ? {} : await (await page.request.get(`${ADRES}/api/ortak-dosyalar/klasorler/${String(altId)}/dosyalar`)).json() as { dosyalar?: { ad: string }[] };
        const eklendi = (dosyalar.dosyalar ?? []).some((d) => d.ad === `Satış siparişi ${no}.pdf`);
        expect(metin).toBe(eklendi ? "Sipariş formunun PDF'i sipariş klasöründe Fiyatlı formlar'a eklendi." : "Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.");
      }
      expect(ag.hatalar.filter((h) => !/status of 403/.test(h))).toEqual([]);
    });
  });
}
