import { expect, test } from './ortak.ts';
import type { Route } from '@playwright/test';

// 4706: operatör ilk teslimin etiketini okutur; lotun yoldaki malzemesi alınır, iş açılır, Başlat kart sormaz ve sayım o lotla gider
// (istasyonda aynı malzemenin ikinci lotu dururken de).
// Hiçbir adımda refakat kartı istenmez. Paket, okutma ve kayıt cevapları tarayıcıda uydurulur (ORN-); 360, 768 ve 1280'de taşma yok.
// Sunucudaki karşılığı gerçek veriyle: sunucu/moduller/stok/malzeme-karti.test.ts "açılış".
test.use({ hesap: 'ornek.operator1' });

const EMIR = 9904;
const LOT = { id: 4, etiket: 'UL-2600004' };
const paket = { id: 'orn-4706', no: 'IE-ORN-4706', opType: 'cnc', st: {}, partNo: 'ORN-FL-01', part: 'Örnek flanş', rev: 'A', op: 'Op 10',
  machine: 'ORN-TORNA-1', target: 10, cycle: 90, due: '2026-12-30', priority: 'normal', material: '', note: '', files: [], primary: null,
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }], tmi: { emirId: EMIR, isEmriId: 99300, opNo: 10 }, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'ORN' };
const kart = { ...LOT, qr: 'RP:4', uretimEmriId: EMIR, lotNo: 'LT-000040', malzemeKod: 'HM-ORN-00901', malzemeAd: 'ORN Çubuk Ø50', birim: 'adet', verilen: '10', adet: 10, istasyondaSatirVar: true, sayilan: null, sinir: null };
const teslim = { id: 72, no: 'TS-000072', malzemeId: 901, malzemeAd: 'ORN Çubuk Ø50', birim: 'adet', miktar: '10', surum: 1, durum: 'yolda', partiId: null, statuId: null, uretimEmriId: EMIR, emirNo: 'ORN-UE-009904', istekId: null,
  aciklama: null, alinan: null, redNedeni: null, gonderenAd: 'Örnek Depocu', kapatanAd: null, aliciAd: null, gonderim: '2026-12-24T08:00:00Z', kapanis: null, kaynak: { konumId: 2, kod: 'ORN-A-01', ad: null, istasyonId: null }, hedef: { konumId: 11, kod: 'IST-1', ad: 'Örnek Torna 1', istasyonId: 1 } };
const kartCevabi = { tur: 'malzeme', malzeme: { id: 901, kod: 'HM-ORN-00901', ad: 'ORN Çubuk Ø50', birim: 'adet' }, parti: null, yerler: [], refakat: kart, gelenler: [teslim], kartSatirlari: [] };

interface Satir { state?: string; refakatPartisiId?: number }

test('4706: eski etiketle malzeme alınır, iş kart sormadan başlar ve sayım lotla gider', async ({ page, ag, ac }) => {
  const olaylar: Satir[] = [];
  const sayimlar: Satir[] = [];
  const alinan: unknown[] = [];
  const yanit = (json: unknown) => (r: Route) => r.fulfill({ json });
  await page.route('**/api/arkon/belgeler/pkgs**', yanit({ belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] }));
  await page.route('**/api/arkon/belgeler/results**', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { belgeler: [] } }) : r.fallback()));
  await page.route('**/api/arkon/belgeler/*/*/yaz', yanit({ sonuc: 'yazildi', surum: 2 }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => {
    const { satirlar } = r.request().postDataJSON() as { satirlar: Satir[] };
    if (r.request().url().includes('/events/')) olaylar.push(...satirlar);
    if (r.request().url().includes('/counts/')) sayimlar.push(...satirlar);
    return r.fulfill({ json: { eklenen: satirlar.length, reddedilen: [], uyarilar: [] } });
  });
  await page.route('**/api/arkon/refakat-kartlari**', yanit({ kartlar: [kart, { ...kart, id: 5, qr: 'RP:5', etiket: 'UL-2600005', lotNo: 'LT-000041' }] }));
  await page.route('**/api/stok/uretim-hazirligi', yanit({ hazir: true, eksikler: [] }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', yanit({ sahne: null }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', yanit({ adimlar: [] }));
  await page.route('**/api/tezgah-baglantisi/makine-paneli/**', yanit({ esli: false }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/adim-durumu/terminal`, yanit({ emirId: EMIR, adimlar: [
    { isEmriId: 99300, opNo: 10, ad: 'Tornalama', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] }] }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/hazirlik`, yanit({ maddeler: [], muafiyetler: [], isEmirleri: [] }));
  await page.route(`**/api/uretim-emirleri/${String(EMIR)}*`, yanit({ adimlar: [] }));
  await page.route(`**/api/uretim-emirleri/${String(EMIR)}/is-emirleri/*/sartnameler`, yanit({ isEmriId: 0, sartnameler: [] }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', yanit({ kayit: null, engel: null, bitis: null }));
  await page.route('**/api/adimli-emirler/9904/is-emirleri/*/giren-siniri', yanit({ giren: null, sayilan: 0, kesin: false }));
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', yanit({ isler: [] }));
  await page.route('**/api/stok/teslim-kutusu/kod-coz?**', yanit(kartCevabi));
  // Terminal her üretim kaydından sonra listeyi yeniden okur (başka testin aynı istasyondaki kaydı dahil). Sunucunun listesinde ORN teslim
  // yoktur; açık kutu onu "artık bu listede değil" sayar ve "Teslim al" düğmesi "Tamam" olur.
  let listeOkundu = 0;
  await page.route((u) => u.pathname === '/api/stok/teslim-kutusu', async (r) => {
    const c = await r.fetch();
    const govde = await c.json() as { gelenler: unknown[] };
    await r.fulfill({ response: c, json: { ...govde, gelenler: alinan.length === 0 ? [teslim] : [] } });
    listeOkundu += 1;
  });
  await page.route('**/api/stok/teslimler/72/teslim-al', (r) => { alinan.push(r.request().postDataJSON()); return r.fulfill({ json: { teslim: { ...teslim, durum: 'teslim', alinan: '10', surum: 2 } } }); });

  await ac('/uretim-terminali');
  const basla = page.getByRole('button', { name: /^(İşi )?Başlat/ }).first();
  await expect(basla).toBeVisible({ timeout: 20_000 });
  // El okuyucu tuşları 60 ms'den sık basar; tuş tuş gönderim yüklü makinede bunu aşar, bu yüzden okutma sayfanın içinden tek seferde gelir.
  await page.evaluate(() => { for (const key of [...'TS:70', 'Enter']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
  const kutu = page.getByRole('dialog', { name: 'Teslim alıyor musunuz?' });
  await expect(kutu).toBeVisible();
  expect(alinan, 'okutmak teslim almaz').toEqual([]);
  const once = listeOkundu;
  await page.evaluate(() => { window.dispatchEvent(new CustomEvent('arkon-kuyruk-bitti')); });
  await expect.poll(() => listeOkundu, 'kutu açıkken liste yeniden okunur').toBeGreaterThan(once);
  await kutu.getByRole('button', { name: 'Teslim al', exact: true }).click();
  await expect(page.getByText(/10 adet alındı · İş emri açıldı/).first()).toBeVisible();
  expect(alinan).toEqual([{ surum: 1, alinan: '10' }]);
  expect(olaylar.some((x) => x.state === 'running'), 'okutmak işi başlatmaz').toBe(false);

  await basla.click();
  await expect.poll(() => olaylar.filter((x) => x.state === 'running').map((x) => x.refakatPartisiId)).toEqual([LOT.id]);
  await expect(page.getByRole('dialog', { name: /Malzeme kartını okut|Hangi lotla/ })).toHaveCount(0);

  await page.getByRole('button', { name: /İyi \+1/ }).filter({ visible: true }).first().click();
  await expect.poll(() => sayimlar.map((x) => x.refakatPartisiId), { timeout: 15_000 }).toEqual([LOT.id]);
  await expect(page.getByText(/refakat/i)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  // Terminal listeyi son kayıttan sonra da okur; bitişte yoldaki okuma denemeyi düşürmesin.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
