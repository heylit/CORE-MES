import type { Page } from '@playwright/test';
import { acilisCevabi, type Talebim, type TaleplerimCevabi, type Talep, type TalepOnayi, type TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4416 a (4420 E3): talep onayı 360, 768 ve 1280'de. Onaycı Onaylar'dan talebin sayfasını açar, Onayla ve Reddet oradaki bantta (4665);
// dört göz açıkken talebi açanda düğmeler kapalı. Talep eden Talepler'de ret notunu ve Yeniden gönder'i görür. Ayar anahtarı Sistem Ayarları'ndadır.
// Talepler ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz.
const BEN = 3;
const ID = '00000000-0000-4000-8000-000000442001';

const kayit = (id: number, tur: TalepOnayi['tur'], kisiId: number, notlar = ''): TalepOnayi => ({
  id, tur, zaman: '2026-12-12T08:00:00.000Z', kisiId, kisiAdi: kisiId === BEN ? 'ORN-Deneme Onaycı' : 'ORN-Deneme Talep Eden', notlar, vekaletenAdi: null,
});
const talep = (ek: Partial<Talep>): Talep => ({
  id: ID, no: 'ORN-ST-2026-4420', baslik: 'ORN-Deneme onay talebi', birim: null, talepEdenKisiId: 4, talepEdenAdi: 'ORN-Deneme Talep Eden', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 4, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'talep_onayda', iptalNedeni: '', agirliklar: null,
  kalemler: [], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1,
  olusturma: '2026-12-12T08:00:00.000Z', guncelleme: '2026-12-12T08:00:00.000Z', statu: 'onay_bekliyor', talepOnaylari: [kayit(1, 'gonder', 4)], ...ek,
});
const acilis = (t: Talep) => acilisCevabi.parse({
  kullanici: { id: BEN, ad: 'ORN-Deneme Onaycı' }, talepler: [t], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});

// 4665: onaycı Onaylar'da "İncele ve onayla" ile talebin sayfasını açar; karar sayfanın üst bandında. Talebin sayfası talebi ve
// sürecini kendi uçlarından okur; ikisi de uydurmadır.
const sayfaTalebi = (ek: Partial<Talebim>): Talebim => ({
  id: ID, no: 'ORN-ST-2026-4420', baslik: 'ORN-Deneme onay talebi', durum: 'talep_onayda', statu: 'onay_bekliyor', talepOnayiReddi: null, benim: false,
  ihtiyacTarihi: null, olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', surum: 1, talepEdenAdi: 'ORN-Deneme Talep Eden',
  kalemler: [{ ad: 'ORN-Deneme kalem', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
async function talepSayfasiniUydur(page: Page, t: Talebim): Promise<void> {
  const surec: TalepSureci = { talepId: ID, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] };
  const liste: TaleplerimCevabi = { talepler: [t], toplam: 1 };
  await page.route('**/api/satin-alma-taleplerim**', (r) => r.fulfill({ json: r.request().url().includes('/surec') ? surec : liste }));
}

test.describe('4420 Talep onayı', () => {
  test.describe('onaycı', () => {
    test.use({ hesap: 'ornek.mudur' });

    test('Onaylar: İncele ve onayla talebin sayfasını açar; bantta Not, Onayla ve Reddet; taşma yok', async ({ page, ag, ac }) => {
      await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(talep({})) }));
      await talepSayfasiniUydur(page, sayfaTalebi({}));
      await ac('/satin-alma/onaylar');
      const incele = page.getByRole('button', { name: 'İncele ve onayla: ORN-ST-2026-4420', exact: true });
      await expect(incele).toBeVisible({ timeout: 20_000 });
      await incele.scrollIntoViewIfNeeded();
      await incele.click();
      const bant = page.getByRole('region', { name: 'Talep onayı' });
      await expect(bant.getByRole('button', { name: 'Onayla', exact: true })).toBeEnabled({ timeout: 20_000 });
      await expect(bant.getByRole('button', { name: 'Reddet', exact: true })).toBeEnabled();
      await expect(bant.getByLabel('Not (ret için zorunlu)')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Onaylara dön' })).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(ag.yazmalar).toEqual([]);
    });

    test('dört göz açıkken talebi açan onaycı kendi talebinde karar veremez, neden yazılı', async ({ page, ag, ac }) => {
      await talepSayfasiniUydur(page, sayfaTalebi({ benim: true, kendiOnaylayamaz: true }));
      await ac(`/satin-alma/talepler?talep=${ID}&donus=onaylar`);
      const bant = page.getByRole('region', { name: 'Talep onayı' });
      await expect(bant).toContainText('Dört göz açık: kendi talebinizi başka bir yetkili onaylar.', { timeout: 20_000 });
      await expect(bant.getByRole('button', { name: 'Onayla', exact: true })).toBeDisabled();
      await expect(bant.getByRole('button', { name: 'Reddet', exact: true })).toBeDisabled();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(ag.yazmalar).toEqual([]);
    });
  });

  test.describe('talep eden', () => {
    test.use({ hesap: 'ornek.planlama' });
    const talebim = (n: number, ek: Partial<Talebim>): Talebim => ({
      id: `00000000-0000-4000-8000-${String(4420 + n).padStart(12, '0')}`, no: `ORN-ST-2026-${4420 + n}`, baslik: `ORN-Deneme talep ${n}`, durum: 'talep_onayda',
      ihtiyacTarihi: '2026-12-20', olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', surum: 2,
      kalemler: [{ ad: `ORN-Deneme kalem ${n}`, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
    });
    const TALEPLER: Talebim[] = [
      talebim(1, { statu: 'onay_bekliyor', talepOnayiReddi: 'ORN miktarı birimle yazın' }),
      talebim(2, { statu: 'onay_bekliyor', talepOnayiReddi: null }),
      talebim(3, { durum: 'taslak', statu: 'satin_almada' }),
    ];

    test('Talepler: statü rozetleri; reddedilen talepte ret notu ve Yeniden gönder, bekleyende yalnız bilgi', async ({ page, ag, ac }) => {
      await page.route('**/api/satin-alma-taleplerim*', (r) => r.fulfill({ json: { talepler: TALEPLER, toplam: TALEPLER.length } satisfies TaleplerimCevabi }));
      await ac('/taleplerim');
      await expect(page.getByText('Reddedildi, sahibinde').first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText('Talep onayı bekliyor').first()).toBeVisible();
      await expect(page.getByText('Satın almada').first()).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await page.getByText('ORN-ST-2026-4421').first().click();
      await expect(page.getByText('Talep onayında reddedildi')).toBeVisible();
      await expect(page.getByText(/ORN miktarı birimle yazın/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Yeniden gönder' })).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Taleplere dön' }).click();
      await page.getByText('ORN-ST-2026-4422').first().click();
      await expect(page.getByText('Talep onaylanınca satın almaya düşer', { exact: false })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Yeniden gönder' })).toHaveCount(0);
      expect(ag.yazmalar).toEqual([]);
    });
  });

  test.describe('ayar', () => {
    test.use({ hesap: 'ornek.yonetici' });

    test('Sistem Ayarları: Talep onayı anahtarı görünür', async ({ page, ag, ac }) => {
      await ac('/ayarlar?ayar=satin-alma.talep-onayi');
      await expect(page.getByText('Talep onayı', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(ag.yazmalar).toEqual([]);
    });
  });
});
