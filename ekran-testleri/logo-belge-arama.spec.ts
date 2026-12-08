import { expect, tasmaOlc, test } from './ortak.ts';

// 3360 a: beş listede "Logo'da ara". Durum ve arama cevabı yönlendirilir (Logo'ya istek yok); 360, 768 ve 1280 genişlikte pencere
// ve sayfa yatay taşmaz. Veriler uydurmadır (ORN-).
test.use({ hesap: 'ornek.yonetici' });

const ONEK: Record<string, string> = { 'satis-siparisi': 'ORN-SS', teklif: 'ORN-TK', proje: 'ORN.PRJ', talep: 'ORN-TLP', 'satin-alma-siparisi': 'ORN-SAS' };
const belge = (tur: string, ref: number, no: string, core: number | null, ek: Record<string, unknown> = {}) => ({
  logoKayitNo: ref, no: no.replace('ORN-SS', ONEK[tur] ?? 'ORN'), belgeNo: null, tarih: '2026-11-12', cariKodu: 'ORN-C-1001', cariAdi: 'ORN Deneme Makina Sanayi ve Ticaret',
  projeKodu: 'ORN.PRJ.7', projeAdi: 'ORN Deneme projesi', aciklama: null, tutar: '48000', dovizTuru: null, iptal: false, satirSayisi: 1,
  satirlar: [{ kod: 'ORN-MLZ-0042', ad: 'ORNEK Mil Ø40 uzun açıklamalı kart adı', miktar: '120', birim: 'ADET', aciklama: null }],
  core: core === null ? null : { id: core }, ...ek,
});
const LISTELER = [
  // 4291: alma ucu olan listelerde alabilen (yönetici) pencerede alma aramasını görür; yalnız okuyan görünümü istemci testlerinde.
  { yol: '/siparisler', tur: 'satis-siparisi', baslik: "Logo'da satış siparişi ara", alma: 'satis-siparisi-alma' },
  { yol: '/siparisler/teklifler', tur: 'teklif', baslik: "Logo'da teklif ara", alma: null },
  { yol: '/projeler', tur: 'proje', baslik: "Logo'da proje ara", alma: 'proje-alma' },
  { yol: '/satin-alma/talepler', tur: 'talep', baslik: "Logo'da satın alma talebi ara", alma: 'talep-alma' },
  { yol: '/satin-alma/siparisler', tur: 'satin-alma-siparisi', baslik: "Logo'da satın alma siparişi ara", alma: null },
] as const;

for (const l of LISTELER) {
  test(`${l.yol}: "Logo'da ara" türünde arar ve sonucu gösterir`, async ({ page, ag, ac }) => {
    await page.route('**/api/logo/belge-arama-durumu', (r) => r.fulfill({ json: { acik: true, neden: null } }));
    const sorulan: string[] = [];
    await page.route('**/api/logo/belge-ara?*', (r) => {
      sorulan.push(new URL(r.request().url()).searchParams.get('tur') ?? '');
      return r.fulfill({ json: { durum: 'tamam', ileti: null, fiyatGorunur: true, belgeler: [
        belge(l.tur, 41, 'ORN-SS-141', 88), belge(l.tur, 42, 'ORN-SS-142', null),
        belge(l.tur, 43, 'ORN-SS-139', null, { satirlar: [], satirSayisi: 0, aciklama: 'ORN-MLZ-0042 numune', iptal: true }),
      ] } });
    });
    const almaSorulan: string[] = [];
    if (l.alma !== null) {
      await page.route(`**/api/logo/${l.alma}?*`, (r) => {
        almaSorulan.push(l.alma ?? '');
        return r.fulfill({ json: { durum: 'tamam', ileti: null, onayliAcilir: true, kayitlar: [] } });
      });
    }
    await ac(l.yol);
    const dugme = page.getByRole('button', { name: "Logo'da ara" });
    // Satın alma listeleri düğmeyi merkezin ilk yüklemesi (açılış + onaylı liste) bitince çizer; CI yükünde bu `ac`
    // döndükten sonra 10 sn'yi aşabildi (4040). Yükleme hatası zaman aşımı gibi değil, adıyla düşsün.
    const baglanamadi = page.getByRole('heading', { name: 'Sunucuya bağlanılamadı' });
    await expect(dugme.or(baglanamadi)).toBeVisible({ timeout: 25_000 });
    await expect(baglanamadi, 'satın alma merkezi yüklenemedi').toHaveCount(0);
    await expect(dugme).toHaveCount(1);
    await expect(dugme).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`liste-${l.tur}.png`) });
    await dugme.click();
    const pencere = page.getByRole('dialog', { name: l.baslik });
    await expect(pencere).toBeVisible();
    await pencere.getByLabel('Aranan').fill('ORN-MLZ-0042');
    await pencere.getByRole('button', { name: 'Ara', exact: true }).click();
    if (l.alma === null) {
      await expect(pencere.getByText(`${ONEK[l.tur] ?? ''}-141`)).toBeVisible();
      expect(sorulan).toEqual([l.tur]);
    } else {
      await expect(pencere.getByRole('tab', { name: /Alınabilir/ })).toBeVisible();
      expect(almaSorulan, 'alma araması').toEqual([l.alma]);
      expect(sorulan, 'belge araması yapılmaz').toEqual([]);
    }
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`logo-ara-${l.tur}.png`) });
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}
