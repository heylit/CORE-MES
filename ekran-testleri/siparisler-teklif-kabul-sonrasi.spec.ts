import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { siparisAyrintiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 3637: kabul edilmiş ve siparişe dönmüş teklife yeni sürüm: sürüm geçmişi, "kabul bekliyor" uyarısı ve "Siparişe uygula" penceresi
// 360, 768 ve 1280 genişlikte yatay taşmadan çizilir. Teklif, sürümler, kabul ve sipariş API'den açılır; sipariş onayı sipariş kaydını
// değiştirmemek için yalnız okuma cevabında "onaylı" gösterilir (onay akışı sunucu testlerindedir).
test.use({ hesap: 'ornek.yonetici' });

interface Teklif { id: number; surum: number; siparisId: number | null; satirlar: { id: number }[] }
interface Kurulum { teklif: Teklif; siparisTarihi: string; termin: string; malzemeNo: number }
const baslik = () => ({ 'istek-kimligi': randomUUID() });

async function post<T>(page: Page, yol: string, data: object): Promise<T> {
  const c = await page.request.post(`${ADRES}/api${yol}`, { headers: baslik(), data });
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as T;
}

async function siparisliTeklif(page: Page): Promise<Kurulum> {
  const bugun = new Date().toISOString().slice(0, 10);
  const sonra = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  let t = await post<Teklif>(page, '/siparisler/teklifler/ekle', {
    firmaId: firma?.id, baslik: 'Ekran testi kabul sonrası', satirlar: [{ malzemeNo: kart?.no, tanim: `Ekran testi ${randomUUID().slice(0, 8)}`, miktar: '40' }],
  });
  const fiyat = (b: string) => t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: b }));
  t = await post<Teklif>(page, `/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: fiyat('10'), kdvOrani: '20', odemeKosulu: '30 gün' });
  t = await post<Teklif>(page, `/siparisler/teklifler/${String(t.id)}/kabul`, { surum: t.surum, surumNo: 1 });
  const d = await post<{ teklif: Teklif }>(page, `/siparisler/teklifler/${String(t.id)}/siparise-donustur`, { surum: t.surum, siparisTarihi: bugun, termin: sonra, kdvOrani: '20', musteriSiparisNo: null });
  t = d.teklif;
  t = await post<Teklif>(page, `/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: fiyat('8'), kdvOrani: '20', odemeKosulu: '45 gün' });
  // %20 fiyat indirimi müdür onayı ister (4935); onaysız sürüm kabul edilmez.
  t = await post<Teklif>(page, `/siparisler/teklifler/${String(t.id)}/iskonto-onayla`, { surum: t.surum });
  t = await post<Teklif>(page, `/siparisler/teklifler/${String(t.id)}/kabul`, { surum: t.surum, surumNo: 2 });
  return { teklif: t, siparisTarihi: bugun, termin: sonra, malzemeNo: kart!.no };
}

// Siparişin ayrıntı okumasının (GET /siparisler/:id) sabit cevabı: gerçek sunucuya gidilmez (route.fetch yavaş sunucuda zaman aşımına düşüyordu, 3836).
// Sipariş taslaktır; pencere onaylı siparişi çizsin diye cevap onaylı sabit kayıttır: yukarıda dönüştürülen 40 adetlik, birim fiyatı 10, KDV yüzde 20
// sürüm 1 siparişidir. Sözleşmeye karşı doğrulanır.
const onayliSiparis = (id: number, k: Kurulum) => siparisAyrintiSemasi.parse({
  id, no: 'ORN-SIP-2099-001', durum: 'onayli', firmaId: 1, firmaAd: 'ORN-Müşteri A', firmaKodu: 'ORN-MUS-01', musteriSiparisNo: null,
  siparisTarihi: k.siparisTarihi, termin: k.termin, paraBirimi: 'TRY', kdvOrani: '20', odemeKosulu: '30 gün', aciklama: null,
  araToplam: '400.00', kdvTutari: '80.00', genelToplam: '480.00', cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, iptalNedeni: null,
  olusturma: `${k.siparisTarihi}T08:00:00+03:00`, guncelleme: null, onayZamani: `${k.siparisTarihi}T09:00:00+03:00`, surum: 2, arsiv: null,
  satirlar: [{
    id: 1, sira: 1, malzemeNo: k.malzemeNo, malzemeKodu: 'ORN-MIL-100', malzemeAdi: 'Örnek mil', aciklamalar: [], birim: 'adet', miktar: '40',
    birimFiyat: '10.00', tutar: '400.00', termin: null, aciklama: null, partiler: [], karsilama: 'uret', emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null,
  }],
});

test('Siparişe dönmüş teklife sürüm: geçmiş rozetleri, eski sürüm uyarısı ve Siparişe uygula penceresi taşmadan çizilir', async ({ page, ag, ac }) => {
  const kurulum = await siparisliTeklif(page);
  const t = kurulum.teklif;
  // Sipariş taslaktır; pencere onaylı siparişi çizsin diye okuma cevabı onaylı sabit kayıttır.
  await page.route(new RegExp(`/api/siparisler/${String(t.siparisId)}$`), (r) => r.fulfill({ json: onayliSiparis(t.siparisId!, kurulum) }));
  await ac(`/siparisler/teklifler/${String(t.id)}`);
  // Yeni sürüm ve Reddet başlığın "Diğer işlemler" menüsündedir (4457 D3); kabul edilmiş teklifte Reddet yoktur.
  await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Yeni sürüm ver' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Reddet' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.getByText('Sipariş eski sürümde')).toBeVisible();
  // Sürüm geçmişi rozetleri Sürümler sekmesindedir (4457 D3).
  await page.getByRole('tab', { name: /^Sürümler/ }).click();
  await expect(page.getByText('Siparişte', { exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Siparişe uygula' }).click();
  const pencere = page.getByRole('dialog', { name: 'Siparişe uygula · sürüm 2' });
  await expect(pencere).toBeVisible();
  await expect(pencere.getByText('Para değişir')).toBeVisible();
  await expect(pencere.getByLabel(/^Gerekçe/)).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Siparişe uygula' })).toBeDisabled();
  expect((await tasmaOlc(page)).belge, 'pencere açıkken yatay taşma').toBeLessThanOrEqual(0);
  await pencere.getByLabel(/^Gerekçe/).fill('Ekran testi gerekçesi');
  await expect(pencere.getByRole('button', { name: 'Siparişe uygula' })).toBeEnabled();
  expect(ag.hatalar).toEqual([]);
});
