import { expect, tasmaOlc, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4142-3 (md2 a): toplantı listesi ortak ızgaradır; ilgili kayıt sütunu (tür simgesi, no, ad, kayda bağlantı; okuyamayana "Kayıt gizli")
// ve üstte tür çipleri. Yönetici olmayan hesapla katılımcı listesinde (/profil/toplantilarim); liste yanıtı yönlendirilir, veriler ORN-.
test.use({ hesap: 'ornek.planlama' });

const ozet = (id: number, baslik: string, ilgililer: unknown[]) => ({
  id, baslik, tur: 'musteri', sablon: null, baslangic: '2026-12-03T06:30:00Z', bitis: '2026-12-03T07:15:00Z', yer: null, durum: 'planlandi',
  duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' }, konuTuru: 'serbest', ilgililer, katilimciSayisi: 2, acikAksiyon: 1,
});
const LISTE = {
  toplantilar: [
    ozet(1, 'ORN-Sipariş gözden geçirme ve termin değerlendirmesi haftalık uzun başlık', [
      { tur: 'siparis', id: 5, no: 'ORN-SP-0005', ad: 'ORN-Müşteri Uzun Adlı Sanayi ve Ticaret', durum: 'Onaylı', tarih: null, ana: true },
      { tur: 'malzeme', id: 9, no: 'ORN-MLZ-0009', ad: 'ORN-Mil', durum: null, tarih: null, ana: false },
    ]),
    ozet(2, 'ORN-Teklif toplantısı', [{ tur: 'rfq', id: null, no: null, ad: null, durum: null, tarih: null, ana: true }]),
    ozet(3, 'ORN-Serbest sohbet', []),
  ],
  izinler: { yaz: false, eposta: false },
};

async function yonlendir(page: Page) {
  await page.route('**/api/toplantilar?kapsam=*', (r) => r.fulfill({ json: LISTE }));
}

for (const genislik of [1280, 768, 360]) {
  test(`${String(genislik)}: ilgili kayıt sütunu bağlantı ve "Kayıt gizli" gösterir; tür çipi süzer; taşma yok`, async ({ page }) => {
    await page.setViewportSize({ width: genislik, height: 900 });
    await yonlendir(page);
    await page.goto('/profil/toplantilarim');
    const cipler = page.getByRole('group', { name: 'İlgili kayıt türü' });
    await expect(cipler.getByRole('button')).toHaveText(['Tümü (3)', 'RFQ (1)', 'Sipariş (1)', 'Malzeme (1)', 'Serbest (1)']);
    await expect(page.getByRole('link', { name: 'ORN-SP-0005' })).toHaveAttribute('href', '/siparisler/5');
    await expect(page.getByText('Kayıt gizli')).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    // Izgarada (768 ve üstü) ilgili kayıt sütunu kaydırmadan görünür; 1280'de durum da (Arayüz 2 bakışı 4142-3).
    const gorunmeli = genislik >= 1280 ? ['İlgili kayıt', 'Durum'] : genislik >= 768 ? ['İlgili kayıt'] : [];
    for (const ad of gorunmeli) {
      const kutu = await page.getByRole('columnheader', { name: ad, exact: true }).boundingBox();
      expect(kutu, `${ad} başlığı`).not.toBeNull();
      expect(kutu!.x + kutu!.width, `${ad} kaydırmadan görünür`).toBeLessThanOrEqual(genislik);
    }
    // Uzun ad sütun içinde sarar, komşu sütunun üstüne binmez.
    if (genislik >= 768) {
      const sutun = (await page.getByRole('columnheader', { name: 'İlgili kayıt', exact: true }).boundingBox())!;
      const adKutusu = (await page.getByText('ORN-Müşteri Uzun Adlı Sanayi ve Ticaret').boundingBox())!;
      expect(adKutusu.x + adKutusu.width, 'ilgili kayıt adı sütunda kalır').toBeLessThanOrEqual(sutun.x + sutun.width + 1);
    }

    await cipler.getByRole('button', { name: 'Malzeme (1)' }).click();
    await expect(page.getByText(/^ORN-Sipariş gözden geçirme/).first()).toBeVisible();
    await expect(page.getByText('ORN-Teklif toplantısı')).toHaveCount(0);
    await expect(page.getByText('ORN-Serbest sohbet')).toHaveCount(0);
  });
}
