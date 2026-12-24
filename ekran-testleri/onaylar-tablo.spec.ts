import type { Page } from '@playwright/test';
import { acilisCevabi, type Talebim, type TaleplerimCevabi, type Talep, type TalepOnayi, type TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { ciftCizgiler } from './tablo-cizgi-olcu.ts';

// 4436 a: Onaylar tek tablo; talep onayı satırında tek "İncele ve onayla" talebin sayfasını açar (4665). 4547, 4539: düğmeler son (İşlem) sütunda;
// 1280'de ilk ekranda, 768-1023'te sütun satırla akar (ortak kural, Talepler gibi), telefonda kartın altında: kaydırınca görünür.
// Talep ağ katmanında uydurmadır (page.route, ORN- veri); karar gönderilmez (notsuz ret), veritabanına yazılmaz.
test.use({ hesap: 'ornek.mudur' });
const ID = '00000000-0000-4000-8000-000000443601';
const kayit = (id: number, tur: TalepOnayi['tur']): TalepOnayi => ({
  id, tur, zaman: '2026-12-12T08:00:00.000Z', kisiId: 4, kisiAdi: 'ORN-Deneme Talep Eden', notlar: '', vekaletenAdi: null,
});
const TALEP: Talep = {
  id: ID, no: 'ORN-ST-2026-4436', baslik: 'ORN-Deneme satır onayı', birim: null, talepEdenKisiId: 4, talepEdenAdi: 'ORN-Deneme Talep Eden', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 4, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'talep_onayda', iptalNedeni: '', agirliklar: null,
  kalemler: [
    { id: '00000000-0000-4000-8000-000000444001', katalogId: null, ad: 'ORN-Rulman 6205', ozellik: '', miktar: '40', birim: 'adet', kategori: '' },
    { id: '00000000-0000-4000-8000-000000444002', katalogId: null, ad: 'ORN-Rulman 6206', ozellik: '', miktar: '20', birim: 'adet', kategori: '' },
  ], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1,
  olusturma: '2026-12-12T08:00:00.000Z', guncelleme: '2026-12-12T08:00:00.000Z', statu: 'onay_bekliyor', talepOnaylari: [kayit(1, 'gonder')],
};
const ACILIS = acilisCevabi.parse({
  kullanici: { id: 3, ad: 'ORN-Deneme Onaycı' }, talepler: [TALEP], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});

// 4665: talebin sayfası (Talepler) talebi ve sürecini kendi uçlarından okur; ikisi de uydurmadır.
const talepSayfasiniUydur = async (page: Page): Promise<void> => {
  const talebim: Talebim = {
    id: ID, no: 'ORN-ST-2026-4436', baslik: 'ORN-Deneme satır onayı', durum: 'talep_onayda', statu: 'onay_bekliyor', talepOnayiReddi: null, benim: false,
    ihtiyacTarihi: null, olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', surum: 1, talepEdenAdi: 'ORN-Deneme Talep Eden',
    kalemler: [{ ad: 'ORN-Rulman 6205', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }],
  };
  const surec: TalepSureci = { talepId: ID, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] };
  const liste: TaleplerimCevabi = { talepler: [talebim], toplam: 1 };
  await page.route('**/api/satin-alma-taleplerim**', (r) => r.fulfill({ json: r.request().url().includes('/surec') ? surec : liste }));
};

test.describe('4436 Onaylar tek tablo', () => {
  // 4665: talep onayı satırdan verilmez; tek "İncele ve onayla" talebin sayfasını açar, karar oradaki bantta (dönüş Onaylar).
  test('bekleyen talep satırında tek İncele ve onayla; talebin sayfasında bant, notsuz ret gitmez; taşma yok', async ({ page, ag, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
    await talepSayfasiniUydur(page);
    await ac('/satin-alma/onaylar');
    const incele = page.getByRole('button', { name: 'İncele ve onayla: ORN-ST-2026-4436', exact: true });
    await expect(incele).toBeVisible({ timeout: 20_000 });
    if ((page.viewportSize()?.width ?? 0) >= 1024) await expect(incele).toBeInViewport();
    await expect(page.getByRole('button', { name: /^(Onayla|Reddet): ORN-ST-2026-4436$/ })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await ciftCizgiler(page.locator('.sa-onay-bolum .tc-tablo-kap').filter({ has: incele }))).toEqual([]);
    // 4585: 1280'de Durum rozeti sağa yapışık İşlem sütununun altında kalmaz (tablo kaydırılmadan tam görünür).
    if ((page.viewportSize()?.width ?? 0) >= 1280) {
      await page.locator('.sa-onay-bolum .tc-tablo-kap').evaluate((k) => { k.scrollLeft = 0; });
      const satir = page.locator('tr[data-satir]').filter({ hasText: 'ORN-ST-2026-4436' }).first();
      const [d, i] = await Promise.all([satir.locator('td[data-sutun="durum"] .tc-rozet').first().boundingBox(), satir.locator('td[data-sutun="islem"]').boundingBox()]);
      expect((d?.x ?? 0) + (d?.width ?? 0)).toBeLessThanOrEqual(i?.x ?? 0);
    }

    await incele.scrollIntoViewIfNeeded();
    await incele.click();
    const bant = page.getByRole('region', { name: 'Talep onayı' });
    await expect(bant.getByRole('button', { name: 'Onayla', exact: true })).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Onaylara dön' })).toBeVisible();
    await bant.getByRole('button', { name: 'Reddet', exact: true }).click();
    await expect(bant.getByRole('alert')).toContainText('Ret nedenini Not alanına yazın');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  // 4454: her kalem bir satır; onayın alanları her satırda, Onayla ve Reddet yalnız ilk satırda; açılır alt satır yok.
  // Telefonda her kalem bir kart: başlıkta talep no ve kalem adı.
  test('her kalem ayrı satır; düğmeler yalnız ilk satırda; telefonda kart başlığında kalem adı; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
    await ac('/satin-alma/onaylar');
    await expect(page.getByRole('button', { name: 'İncele ve onayla: ORN-ST-2026-4436', exact: true })).toBeVisible({ timeout: 20_000 });
    const satirlar = page.locator('tr[data-satir]').filter({ hasText: 'ORN-ST-2026-4436' });
    await expect(satirlar).toHaveCount(2);
    await expect(page.getByRole('button', { name: /^İncele ve onayla: / })).toHaveCount(1);
    await expect(satirlar.nth(1).getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Aç: / })).toHaveCount(0);
    const kart = (await page.locator('.tc-tablo-kap[data-kip="kart"]').count()) > 0;
    for (const [i, ad] of ['ORN-Rulman 6205', 'ORN-Rulman 6206'].entries()) {
      const s = satirlar.nth(i);
      if (kart) {
        await expect(s.locator('td[data-sutun="no"] .sa-onay-kart-kalem')).toHaveText(ad);
        await expect(s.locator('td[data-sutun="kalem"]')).toBeHidden();
      } else {
        await expect(s.locator('td[data-sutun="kalem"]')).toContainText(ad);
        await expect(s.locator('td[data-sutun="no"] .sa-onay-kart-kalem')).toBeHidden();
      }
      await expect(s.locator('td[data-sutun="talep-eden"]')).toHaveText('ORN-Deneme Talep Eden');
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
