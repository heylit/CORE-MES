import { acilisCevabi, type Talep, type TalepOnayi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4436 a: Onaylar tek tablo; bekleyen satırda Onayla ve Reddet, ikisi küçük pencere açar. 4547, 4539: düğmeler son (İşlem) sütunda;
// 1280'de ilk ekranda, 768-1023'te sütun satırla akar (ortak kural, Talepler gibi), telefonda kartın altında: kaydırınca görünür.
// Talep ağ katmanında uydurmadır (page.route, ORN- veri); karar gönderilmez (Vazgeç, notsuz ret), veritabanına yazılmaz.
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

test.describe('4436 Onaylar tek tablo', () => {
  test('bekleyen satırda Onayla ve Reddet görünür; pencereler açılır, notsuz ret gitmez; taşma yok', async ({ page, ag, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
    await ac('/satin-alma/onaylar');
    const onayla = page.getByRole('button', { name: 'Onayla: ORN-ST-2026-4436', exact: true });
    const reddet = page.getByRole('button', { name: 'Reddet: ORN-ST-2026-4436', exact: true });
    await expect(onayla).toBeVisible({ timeout: 20_000 });
    if ((page.viewportSize()?.width ?? 0) >= 1024) await expect(onayla).toBeInViewport();
    await onayla.scrollIntoViewIfNeeded();
    await expect(onayla).toBeInViewport();
    await expect(reddet).toBeInViewport();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    // 4585: 1280'de Durum rozeti sağa yapışık İşlem sütununun altında kalmaz (tablo kaydırılmadan tam görünür).
    if ((page.viewportSize()?.width ?? 0) >= 1280) {
      await page.locator('.sa-onay-bolum .tc-tablo-kap').evaluate((k) => { k.scrollLeft = 0; });
      const satir = page.locator('tr[data-satir]').filter({ hasText: 'ORN-ST-2026-4436' }).first();
      const [d, i] = await Promise.all([satir.locator('td[data-sutun="durum"] .tc-rozet').first().boundingBox(), satir.locator('td[data-sutun="islem"]').boundingBox()]);
      expect((d?.x ?? 0) + (d?.width ?? 0)).toBeLessThanOrEqual(i?.x ?? 0);
    }

    await onayla.click();
    const onayPenceresi = page.getByRole('dialog', { name: 'Talep onayı: onayla' });
    await expect(onayPenceresi.getByText('ORN-ST-2026-4436')).toBeVisible();
    await expect(onayPenceresi.getByRole('button', { name: 'Onayla', exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await onayPenceresi.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(onayPenceresi).toHaveCount(0);

    await reddet.click();
    const retPenceresi = page.getByRole('dialog', { name: 'Talep onayı: reddet' });
    await retPenceresi.getByRole('button', { name: 'Reddet', exact: true }).click();
    await expect(retPenceresi.getByText('Ret nedeni zorunlu.')).toBeVisible();
    await retPenceresi.getByRole('button', { name: 'Vazgeç' }).click();
    expect(ag.yazmalar).toEqual([]);
  });

  // 4454: her kalem bir satır; onayın alanları her satırda, Onayla ve Reddet yalnız ilk satırda; açılır alt satır yok.
  // Telefonda her kalem bir kart: başlıkta talep no ve kalem adı.
  test('her kalem ayrı satır; düğmeler yalnız ilk satırda; telefonda kart başlığında kalem adı; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
    await ac('/satin-alma/onaylar');
    await expect(page.getByRole('button', { name: 'Onayla: ORN-ST-2026-4436', exact: true })).toBeVisible({ timeout: 20_000 });
    const satirlar = page.locator('tr[data-satir]').filter({ hasText: 'ORN-ST-2026-4436' });
    await expect(satirlar).toHaveCount(2);
    await expect(page.getByRole('button', { name: /^Onayla: / })).toHaveCount(1);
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
