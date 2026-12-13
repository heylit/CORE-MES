import { acilisCevabi, type Talep, type TalepOnayi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4436 a: Onaylar tek tablo; bekleyen satırda Onayla ve Reddet ilk ekranda (360, 768, 1280), ikisi küçük pencere açar.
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
    await expect(onayla).toBeInViewport();
    await expect(reddet).toBeInViewport();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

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

  // 4440: kalemler aynı tablonun satırlarıdır; sütunları üst satırla hizalı, yana kayınca birlikte kayar.
  test('ok kalemleri aynı sütunlarda açar; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
    await ac('/satin-alma/onaylar');
    const ok = page.getByRole('button', { name: /^Aç: ORN-ST-2026-4436/ });
    await expect(ok).toBeVisible({ timeout: 20_000 });
    await ok.click();
    const kalem = page.locator('tr[data-alt-satir]').filter({ hasText: 'ORN-Rulman 6206' });
    await expect(kalem).toBeVisible();
    await expect(kalem.getByText('20 adet')).toBeVisible();
    const ust = page.locator('tr[data-satir]').filter({ has: page.getByRole('button', { name: /^Kapat: ORN-ST-2026-4436/ }) });
    const genislikli = await page.locator('.tc-tablo-kap[data-kaydir]').count();
    if (genislikli) {
      const x = async (tr: typeof ust, sutun: string) => (await tr.locator(`td[data-sutun="${sutun}"]`).boundingBox())?.x;
      await page.locator('.tc-tablo-kap').evaluate((k) => { k.scrollLeft = 300; });
      for (const sutun of ['no', 'ozet']) expect(await x(kalem, sutun)).toBe(await x(ust, sutun));
    } else {
      // 360 kart: kalem kartı üst kartın altında; yalnız dolu alanlar (ad, miktar) görünür, boş onay alanlarının etiketi yok.
      for (const sutun of ['durum', 'islem', 'tur', 'tutar', 'karar-veren']) await expect(kalem.locator(`td[data-sutun="${sutun}"]`)).toBeHidden();
      for (const sutun of ['no', 'ozet']) await expect(kalem.locator(`td[data-sutun="${sutun}"]`)).toBeVisible();
      const [u, k] = [await ust.boundingBox(), await kalem.boundingBox()];
      expect((k?.y ?? 0) + 1).toBeGreaterThanOrEqual((u?.y ?? 0) + (u?.height ?? 0));
      expect(k?.x ?? 0).toBeGreaterThan(u?.x ?? 0);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
