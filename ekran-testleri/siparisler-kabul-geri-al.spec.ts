import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { siparisAyrintiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4576 a: satışta yazan kişi müşteri kabulünü gerekçeyle geri alır; teklif verilmiş duruma döner. Sipariş onayını geri almak müdürdedir:
// satış kullanıcısı onaylı siparişte "Onayı geri al" düğmesini pasif görür, basınca nedeni bildirilir, pencere açılmaz.
// 360, 768 ve 1280 genişlikte yatay taşma yoktur. Teklif API'den açılır; sipariş onayı sipariş kaydını değiştirmemek için yalnız okuma
// cevabında "onaylı" gösterilir (onay ve geri alma akışı sunucu testlerindedir).
test.use({ hesap: 'ornek.satis' });

interface Teklif { id: number; surum: number; siparisId: number | null; satirlar: { id: number }[] }
const baslik = () => ({ 'istek-kimligi': randomUUID() });

async function post<T>(page: Page, yol: string, data: object): Promise<T> {
  const c = await page.request.post(`${ADRES}/api${yol}`, { headers: baslik(), data });
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as T;
}

async function kabulEdilmisTeklif(page: Page): Promise<{ teklif: Teklif; malzemeNo: number }> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  let t = await post<Teklif>(page, '/siparisler/teklifler/ekle', {
    firmaId: firma?.id, baslik: 'Ekran testi kabul geri alma', satirlar: [{ malzemeNo: kart?.no, tanim: `Ekran testi ${randomUUID().slice(0, 8)}`, miktar: '40' }],
  });
  t = await post<Teklif>(page, `/siparisler/teklifler/${String(t.id)}/surum-ver`, {
    surum: t.surum, fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '10' })), kdvOrani: '20',
  });
  t = await post<Teklif>(page, `/siparisler/teklifler/${String(t.id)}/kabul`, { surum: t.surum, surumNo: 1 });
  return { teklif: t, malzemeNo: kart!.no };
}

const onayliSiparis = (id: number, malzemeNo: number) => {
  const gun = new Date().toISOString().slice(0, 10); // saat-serbest: yalnız okuma cevabının tarih alanı, ölçülmez
  return siparisAyrintiSemasi.parse({
    id, no: 'ORN-SIP-2099-002', durum: 'onayli', firmaId: 1, firmaAd: 'ORN-Müşteri A', firmaKodu: 'ORN-MUS-01', musteriSiparisNo: null,
    siparisTarihi: gun, termin: gun, paraBirimi: 'TRY', kdvOrani: '20', odemeKosulu: null, aciklama: null,
    araToplam: '400.00', kdvTutari: '80.00', genelToplam: '480.00', cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, iptalNedeni: null,
    olusturma: `${gun}T08:00:00+03:00`, guncelleme: null, onayZamani: `${gun}T09:00:00+03:00`, surum: 2, arsiv: null,
    satirlar: [{
      id: 1, sira: 1, malzemeNo, malzemeKodu: 'ORN-MIL-100', malzemeAdi: 'Örnek mil', aciklamalar: [], birim: 'adet', miktar: '40',
      birimFiyat: '10.00', tutar: '400.00', termin: null, aciklama: null, partiler: [], karsilama: 'uret', emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null,
    }],
  });
};

test('Müşteri kabulü gerekçeyle geri alınır; teklif yeniden kabul beklenir duruma döner', async ({ page, ag, ac }) => {
  const { teklif: t } = await kabulEdilmisTeklif(page);
  await ac(`/siparisler/teklifler/${String(t.id)}`);
  await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Kabulü geri al' }).click();
  const pencere = page.getByRole('dialog', { name: 'Müşteri kabulünü geri al' });
  await expect(pencere.getByText(/Kabul edilen sürüm 1 kabulsüz olur/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'pencere açıkken yatay taşma').toBeLessThanOrEqual(0);
  await pencere.getByLabel(/^Geri alma gerekçesi/).fill('Ekran testi: kabul yanlış kaydedildi');
  await pencere.getByRole('button', { name: 'Kabulü geri al' }).click();
  await expect(pencere).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Müşteri kabulünü kaydet' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Satış kullanıcısı onaylı siparişte Onayı geri al düğmesini pasif görür, bağlı sipariş açıkken teklifte kabulü geri alamaz', async ({ page, ag, ac }) => {
  const { teklif, malzemeNo } = await kabulEdilmisTeklif(page);
  const gun = new Date().toISOString().slice(0, 10); // saat-serbest: sipariş tarihi ve termin bugün, ölçülen değil
  const d = await post<{ siparisId: number }>(page, `/siparisler/teklifler/${String(teklif.id)}/siparise-donustur`, {
    surum: teklif.surum, siparisTarihi: gun, termin: gun, kdvOrani: '20', musteriSiparisNo: null,
  });
  await page.route(new RegExp(`/api/siparisler/${String(d.siparisId)}$`), (r) => r.fulfill({ json: onayliSiparis(d.siparisId, malzemeNo) }));
  await ac(`/siparisler/${String(d.siparisId)}`);
  const dugme = page.getByRole('button', { name: 'Onayı geri al' });
  await expect(dugme).toBeVisible();
  await expect(dugme).toHaveAttribute('aria-disabled', 'true');
  // aria-disabled düğme odaklanır ve tıklanır (nedeni söyler); Playwright onu etkin saymadığı için tıklama zorlanır.
  // Zorlanan tıklama düğmenin durulmasını beklemez: sayfa dolarken düğme kayarsa boşa gider, kişi gibi yeniden basılır.
  await expect(async () => {
    await dugme.click({ force: true });
    await expect(page.getByText('Onayı geri almak için sipariş onay yetkisi gerekir (müdür, genel müdür).').first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  // Siparişe dönmüş teklifte bağlı sipariş açıkken kabul geri alınmaz: düğme kapalı, neden ve siparişe bağlantı pencerede.
  await ac(`/siparisler/teklifler/${String(teklif.id)}`);
  await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Kabulü geri al' }).click();
  const pencere = page.getByRole('dialog', { name: 'Müşteri kabulünü geri al' });
  await expect(pencere.getByText(/açık \(onaylı\)/)).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Kabulü geri al' })).toBeDisabled();
  await expect(pencere.getByRole('link', { name: 'Siparişe git' })).toHaveAttribute('href', `/siparisler/${String(d.siparisId)}`);
  expect((await tasmaOlc(page)).belge, 'pencere açıkken yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
