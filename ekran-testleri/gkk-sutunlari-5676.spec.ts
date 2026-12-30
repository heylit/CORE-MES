import { mkdirSync, writeFileSync } from 'node:fs';
import { kmGirisBekleyenCevabi, kmGirisKayitlariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5676: GKK listelerinin sütunları istenen sırada durur, sayfa taşmaz, telefonda hepsi "Ayrıntı"dadır. Veriler uydurmadır (ORN-); hiçbir şey
// kaydedilmez. TMIV2_EKRAN_GORUNTU verilirse çekimler oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
const kayit = {
  malKabulSatirId: 1, gkkNo: null, gkkTuru: 'hammadde', malKabulNo: 'MK-0001', zaman: '2026-12-28T08:00:00.000Z', malzemeId: 901, malzemeKod: 'ORN-HM-0001', malzemeAd: 'ORN Yuvarlak çubuk', kartTuru: 'Hammadde', birim: 'kg',
  partiId: 4, partiEtiketi: 'LT-000123', sertifikaVar: true, istenenSertifikalar: ['EN 10204 3.1'], tedarikciAdi: 'ORN Uzun Adlı Çelik Sanayi ve Ticaret Firması', siparisNo: 'SA-0001', talepNo: 'ST-0001', talepEden: 'ORN Planlamacı',
  miktar: '120.500', durum: 'gkk_bekliyor', kabulMiktar: null, hataliMiktar: null, gkkKisiAd: null, gkkZaman: null, karar: null, ncrNo: null, kararKisiAd: null, kararZaman: null, not: null,
  parcaNo: 'ORN-MM-0009', olcu: 'Ø40×3000 mm', emirNo: 'UE-0526', musteriAdi: 'ORN Müşteri', projeKodu: 'ORN.P1', irsaliyeNo: 'ORN2026000123',
};
const bossuz = { ...kayit, malKabulSatirId: 2, malKabulNo: 'MK-0002', sertifikaVar: false, istenenSertifikalar: [], tedarikciAdi: null, siparisNo: null, talepNo: null, talepEden: null, parcaNo: null, emirNo: null, musteriAdi: null, projeKodu: null, irsaliyeNo: null };
const yapilan = { ...kayit, malKabulSatirId: 3, malKabulNo: 'MK-0003', gkkNo: 'GKK-2026-0001', durum: 'kapandi', kabulMiktar: '100.500', hataliMiktar: '20.000', gkkKisiAd: 'ORN Kaliteci', gkkZaman: '2026-12-29T09:30:00.000Z', karar: 'red', ncrNo: 'NCR-2026-0001', kararKisiAd: 'ORN Kaliteci', kararZaman: '2026-12-29T10:00:00.000Z' };
const fason = {
  fasonIsEmriId: 71, uretimEmriId: 7, emirNo: 'UE-0007', opNo: 30, parcaNo: 'ORN-MM-0007', parcaAd: 'ORN Flanş', firmaAdi: 'ORN Kaplama', malzemeKod: 'ORN-MM-0007', malzemeAd: 'ORN Flanş', birim: 'adet', gelen: '10.000', bekleyen: '4.000',
  gelenAdet: 10, bekleyenAdet: 4, redDonenAdet: 2, sonZaman: '2026-12-29T08:00:00.000Z', malKabulNo: 'MK-0101', gkkAdimi: true, irsaliyeNo: 'ORN2026000456', olcu: null, projeKodu: 'ORN.P2', musteriAdi: 'ORN Müşteri 2',
};
const fasonKarari = { uretimEmriId: 7, emirNo: 'UE-0007', opNo: 30, sonuc: 'serbest', miktar: '6.000', kisiAd: 'ORN Kaliteci', zaman: '2026-12-29T09:00:00.000Z', parcaNo: 'ORN-MM-0007', projeKodu: 'ORN.P2', musteriAdi: 'ORN Müşteri 2', firmaAdi: 'ORN Kaplama' };
const BEKLEYEN = kmGirisBekleyenCevabi.parse({ kayitlar: [kayit, bossuz], fason: [fason], kaynakta: [], muayeneler: [] });
const YAPILAN = kmGirisKayitlariCevabi.parse({ kayitlar: [yapilan, { ...yapilan, malKabulSatirId: 4, malKabulNo: 'MK-0004', gkkNo: 'GKK-2026-0002', kabulMiktar: '120.500', hataliMiktar: '0.000', karar: null, ncrNo: null }], fason: [fasonKarari], sinirda: false });
const SUTUNLAR = ['GKK yapan', 'Gelen adet', 'Uygun adet', 'Uygunsuz adet', 'Parça numarası', 'Stok ölçüleri', 'İş emri', 'Müşteri', 'Proje', 'Tedarikçi firma', 'İrsaliye numarası', 'Sertifika durumu'];

test.describe('5676 GKK sütunları', () => {
  test.use({ hesap: 'ornek.yonetici' });
  for (const yazi of [100, 130]) test(`bekleyen ve yapılan listede sütunlar sırasında, sayfa taşmaz (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    const cek = async (ad: string) => {
      if (!GORUNTU) return;
      mkdirSync(GORUNTU, { recursive: true });
      const olcu = bilgi.project.name.replace('g', '');
      const yol = (o: string) => `${GORUNTU}/${o}${yazi === 100 ? '' : '-130'}-${ad}`;
      if (olcu !== '1280') {
        await page.screenshot({ path: `${yol(olcu)}.png`, fullPage: true });
        if (olcu === '360') writeFileSync(`${yol(olcu)}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
        return;
      }
      for (const [width, height] of [[1280, 1000], [1920, 1000], [1280, 800]] as const) {
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: `${yol(`${String(width)}x${String(height)}`)}.png` });
      }
    };
    await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: BEKLEYEN }));
    await page.route('**/api/kalite-merkezi/giris/kayitlar?*', (r) => r.fulfill({ json: YAPILAN }));
    await ac('/kalite-merkezi/giris-kontrolu');
    for (const [sekme, ad, tarih, no] of [[null, 'Bekleyen GKK', 'Geliş tarihi', 'MK-0001'], [/^Yapılan/, 'Yapılan GKK', 'Tarih', 'MK-0003']] as const) {
      if (sekme !== null) await page.getByRole('button', { name: sekme }).click();
      const tablo = page.getByRole('table', { name: ad });
      await expect(tablo.getByText(no, { exact: true })).toBeVisible({ timeout: 20_000 });
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await cek(sekme === null ? 'bekleyen' : 'yapilan');
      if ((page.viewportSize()?.width ?? 0) < 768) {
        await ayrintilariAc(tablo);
        await expect(tablo.getByText('ORN2026000123').first()).toBeVisible();
        expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
        await cek(`${sekme === null ? 'bekleyen' : 'yapilan'}-ayrinti`);
      } else {
        const basliklar = (await tablo.getByRole('columnheader').allTextContents()).map((b) => b.trim());
        expect(basliklar.slice(0, 13)).toEqual([tarih, ...SUTUNLAR]);
        await tablo.evaluate((el) => { const k = el.closest('.tc-tablo-kap')!; k.scrollLeft = k.scrollWidth; });
        await cek(`${sekme === null ? 'bekleyen' : 'yapilan'}-sag`);
      }
    }
  });
});
