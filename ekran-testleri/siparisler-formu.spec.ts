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
  await ozet.getByRole('button', { name: 'PDF indir' }).click();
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

test('Yeni sipariş: boş formda eksikler özette listelenir', async ({ page, ag, ac }) => {
  await ac('/siparisler/yeni');
  const ozet = page.getByRole('region', { name: 'Özet' });
  await expect(ozet.getByText('Müşteri: Firma seçin.')).toBeVisible();
  await expect(ozet.getByText('Kalem 1: Malzeme kartı seçin.')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
