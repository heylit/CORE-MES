import { expect, tasmaOlc, test } from './ortak.ts';

// 4947 madde 23 a: satın alma ve muhasebe kendi gitmeyen belgelerini görür; liste sahte cevapla, izin gerçek sunucudan.
const BASLIK = "Logo'ya gitmeyen belgeler";
const MADDE = "Logo'ya gitmeyen";
const belge = (no: number, durum: string, neden: string | null, eksikKartlar: { kod: string; yol: string | null }[] = []) => ({
  belge: 'siparis', belgeAdi: 'Satın alma siparişi', no, islem: 'ekle', durum, neden, eksikKartlar,
  kayit: { no: `ORN-SP-${String(no)}`, tarih: '2026-12-03', firma: 'ORN Metal Sanayi ve Ticaret Anonim Şirketi', yol: '/satin-alma/siparisler' },
});
const CEVAP = { kesildi: false, belgeler: [belge(41, 'kart-bekliyor', null, [{ kod: 'HM-ORN-00001', yol: '/malzemeler' }]), belge(42, 'durdu', 'belirsiz'), belge(43, 'durdu', 'cari')] };

test.describe('satın alma', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('liste taşmaz, duran belge önce gelir, gönder düğmesi yoktur', async ({ page, ag, ac }) => {
    await page.route('**/api/logo/gitmeyen-belgeler', (r) => r.fulfill({ json: CEVAP }));
    await ac('/satin-alma/logoya-gitmeyen');
    const satirlar = page.getByRole('table', { name: BASLIK }).getByRole('row');
    await expect(satirlar.filter({ hasText: 'ORN-SP-' })).toHaveCount(3);
    await expect(satirlar.filter({ hasText: 'ORN-SP-42' })).toContainText("Logo'ya elle girmeyin");
    await expect(page.getByRole('button', { name: /gönder/i })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('müdür: menüde madde yok, sayfa yetki iletisi verir, liste istenmez, Logo uyumunda şerit yok', async ({ page, ac }) => {
    const istekler: string[] = [];
    page.on('request', (i) => { if (i.url().includes('/logo/gitmeyen-belgeler')) istekler.push(i.url()); });
    await ac('/satin-alma/logoya-gitmeyen');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('link', { name: MADDE })).toHaveCount(0);
    await ac('/finans/logo-uyum');
    await expect(page.getByRole('heading', { name: /Logo/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Listeyi aç' })).toHaveCount(0);
    expect(istekler).toEqual([]);
  });
});
