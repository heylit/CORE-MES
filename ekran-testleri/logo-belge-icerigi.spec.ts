import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, YAZI_130 } from './ortak.ts';

// 4180: "Logo'da ara" penceresinde belge içeriği telefonda uzar; "Sonuçlara dön" kaydırınca da görünür kalır ve toplamlar hizalı
// (4515: listelerde "Logo'da ara" kalktı; pencere satış siparişi ayrıntısındaki "Logo'da ara ve bağla"dan açılır)
// sarılır. Cevaplar yönlendirilir (Logo'ya istek yok); veriler uydurmadır (ORN-).
test.use({ hesap: 'ornek.yonetici' });

const satir = (i: number) => ({
  logoKayitNo: 50 + i, kod: `ORN-MLZ-00${String(40 + i)}`, ad: `ORNEK Parca ${String(i)}`, miktar: String(10 * i), birim: 'ADET', karsilanan: '0',
  fiyat: '250', tutar: String(2500 * i), kdvOrani: '20', siparisNo: null,
});
const ICERIK = {
  durum: 'tamam', ileti: null, fiyatGorunur: true,
  belge: {
    tur: 'satis-siparisi', logoKayitNo: 41, no: 'ORN-SS-141', belgeNo: 'ORN-MS-778', tarih: '2026-11-12', iptal: false, cariKodu: 'ORN-C-1001',
    cariAdi: 'ORN Deneme Makina', odemePlani: 'ORN-30G', projeKodu: 'ORN-PRJ-7', dovizTuru: 0, kur: '1',
    brut: '1250000', iskonto: '12345.67', kdv: '247530.87', net: '1485185.2', satirlar: [1, 2, 3, 4, 5, 6, 7, 8].map(satir),
  },
};
// saat-serbest: sipariş tarihi ve termin sunucunun bugününe göre denetlenir; tarayıcı saati sunucuyla aynı kalmalı.
const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
// Logo'ya bağlı olmayan gerçek satış siparişi (örnek müşteri ve satılan kart); ayrıntısında "Logo'da ara ve bağla" çıkar.
async function siparisAc(page: Page): Promise<{ id: number; no: string }> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  const c = await page.request.post(`${ADRES}/api/siparisler/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: {
      firmaId: firma?.id, musteriSiparisNo: null, siparisTarihi: gun(0), termin: gun(30), kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: kart?.no, miktar: '40', birimFiyat: '10', termin: null, aciklama: null }],
    },
  });
  expect(c.status(), await c.text()).toBe(200);
  const id = (await c.json() as { id: number }).id;
  return { id, no: (await (await page.request.get(`${ADRES}/api/siparisler/${String(id)}`)).json() as { no: string }).no };
}
const arama = (no: string) => ({
  durum: 'tamam', ileti: null, fiyatGorunur: true,
  baglanacak: { no, tarih: gun(0), engel: null, tutar: { kdvHaric: '400.00', kdvDahil: '480.00', paraBirimi: 'TRY' } },
  belgeler: [{
    logoKayitNo: 41, no: 'ORN-SS-141', belgeNo: null, tarih: '2026-11-12', cariKodu: 'ORN-C-1001', cariAdi: 'ORN Deneme Makina', projeKodu: null,
    projeAdi: null, aciklama: null, tutar: '1485185.2', dovizTuru: null, iptal: false, satirSayisi: 8,
    satirlar: [{ kod: 'ORN-MLZ-0041', ad: 'ORNEK Parca 1', miktar: '10', birim: 'ADET', aciklama: null }], core: null,
    bagla: { uygun: true, neden: null },
  }],
});

for (const [ad, ek] of [['', ''], [' %130 yazı', YAZI_130]] as const) {
  test(`uzun belge${ad}: telefonda "Sonuçlara dön" kaydırınca görünür; toplamlar her genişlikte hizalı`, async ({ page, ag, ac }) => {
    const telefon = (page.viewportSize()?.width ?? 1280) < 768;
    const siparis = await siparisAc(page);
    // Sipariş Logo'ya gitmemiş (sırada) görünür: ayrıntıda "Logo'da ara ve bağla" çıkar.
    await page.route('**/api/logo/belge-durumlari?*', (r) => {
      const idler = (new URL(r.request().url()).searchParams.get('id') ?? '').split(',').filter(Boolean).map(Number);
      return r.fulfill({ json: { durumlar: idler.map((id) => ({ id, durum: 'sirada', kayitNo: null, neden: null, elle: false })) } });
    });
    await page.route('**/api/logo/belge-arama-durumu', (r) => r.fulfill({ json: { acik: true, neden: null } }));
    await page.route('**/api/logo/belge-icerigi-durumu', (r) => r.fulfill({ json: { acik: true } }));
    await page.route('**/api/logo/belge-ara?*', (r) => r.fulfill({ json: arama(siparis.no) }));
    await page.route('**/api/logo/belge-icerigi/satis-siparisi/41', (r) => r.fulfill({ json: ICERIK }));
    await ac(`/siparisler/${String(siparis.id)}`);
    if (ek !== '') await page.addStyleTag({ content: ek });
    await page.getByRole('button', { name: "Logo'da ara ve bağla" }).click({ timeout: 25_000 });
    const pencere = page.getByRole('dialog', { name: "Logo'da satış siparişi ara" });
    await pencere.getByLabel('Aranan').fill('ORN-MLZ-0041');
    await pencere.getByRole('button', { name: 'Ara', exact: true }).click();
    await pencere.getByRole('button', { name: 'İçeriği gör' }).first().click();
    await expect(pencere.getByText('ORN-30G')).toBeVisible();
    await pencere.locator('.tc-pencere-govde').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    const geri = pencere.getByRole('button', { name: 'Sonuçlara dön' });
    if (telefon) {
      await expect(geri).toBeInViewport({ ratio: 1 });
      // Düğmenin ortası kaydırılan satır kartlarının altında kalmaz.
      const kutu = await geri.boundingBox();
      if (kutu === null) throw new Error('düğme kutusu yok');
      const ustteki = await page.evaluate((n) => document.elementFromPoint(n.x, n.y)?.closest('button')?.textContent ?? null, { x: kutu.x + kutu.width / 2, y: kutu.y + kutu.height / 2 });
      expect(ustteki).toContain('Sonuçlara dön');
    }
    // Toplam kutuları sarılınca da bloktur: her satır aynı sol kenarda başlar ve aynı sağ kenarda biter.
    const toplam = page.locator('.tc-logo-icerik-toplam > div');
    await expect(toplam).toHaveCount(4);
    const kutular = await toplam.evaluateAll((ks) => ks.map((k) => {
      const r = k.getBoundingClientRect();
      return { ust: Math.round(r.top), sol: Math.round(r.left), sag: Math.round(r.right) };
    }));
    const satirlar = new Map<number, { sol: number; sag: number }[]>();
    for (const k of kutular) satirlar.set(k.ust, [...(satirlar.get(k.ust) ?? []), k]);
    const kenar = [...satirlar.values()].map((s) => ({ bas: Math.min(...s.map((k) => k.sol)), son: Math.max(...s.map((k) => k.sag)) }));
    expect(new Set(kenar.map((k) => k.son)).size, `toplam satırları aynı sağ kenarda biter: ${JSON.stringify(kenar)}`).toBe(1);
    expect(new Set(kenar.map((k) => k.bas)).size, `toplam satırları aynı sol kenarda başlar: ${JSON.stringify(kenar)}`).toBe(1);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`icerik-alt${ad === '' ? '' : '-130'}.png`) });
    await geri.click();
    await expect(pencere.getByText('ORN-SS-141')).toBeVisible();
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}
