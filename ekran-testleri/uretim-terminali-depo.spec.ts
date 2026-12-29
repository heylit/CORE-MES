import type { Locator, Page } from '@playwright/test';
import { binenYazilar, expect, okuyucuYaz, tasmaOlc, test, yazi130 } from './ortak.ts';

// Depo istasyonunun terminali: Mal kabul ve Yükle ortak iş ekranının düzenindedir. Liste ve kayıt uçları tarayıcıda uydurulur (ORN- sentetik),
// sunucuya kayıt gitmez. Görüntü TMIV2_EKRAN_GORUNTU klasörüne yazılır.
test.use({ hesap: 'ornek.depo' });

const satir = (id: number, kalemAdi: string, malzemeTur: string, ek: object = {}) => ({
  id, siparisNo: `ORN-SA-0002${String(id)}`, talepNo: '', tedarikciAdi: 'ORN Isıl İşlem', malzemeId: id, malzemeTur, kalemAdi, miktar: '12.000', kalanMiktar: '12.000', birim: 'adet', beklenenTeslim: '2026-12-24', isEmriId: null, emirNo: null, uygulananMalzeme: null, ...ek,
});
const FASON = { isEmriId: 77, emirNo: 'ORN-UE-0202', opNo: 20, adim: 'Isıl işlem', gonderilen: 3, donen: 0, hurda: 0, donenKart: { malzemeId: 921, kod: 'ORN-MM-0040', ad: 'ORN Mil 40', birim: 'adet' }, statulu: true, donusYolu: 'gkk' };
const SATIRLAR = [
  satir(41, 'ORN Isıl işlem hizmeti', 'hizmet', { isEmriId: 77, emirNo: 'ORN-UE-0202' }),
  satir(31, 'ORN Çubuk Ø50', 'hammadde', { miktar: '1500.000', kalanMiktar: '1250.500', birim: 'kg', tedarikciAdi: 'ORN Metal' }),
];
// Uzun ad ve çok haneli adet: dar yerde sıkışan hâl.
const COK = { tedarikciAdi: 'ORN Isıl İşlem Metalurji Sanayi ve Ticaret Limited' };
const nokta = (id: number, ad: string) => ({ id, ad, tur: 'musteri', enlem: 39.9, boylam: 32.7, adres: null, durakSuresiDakika: 15, aktif: true, firmaId: null, surum: 1 });
const yukIsi = (id: number, tarih: string) => ({
  id, tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: id + 1, agirlikKilogram: '10.00', paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null,
  birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null, istenenTarih: tarih, durum: 'planlandi', yapilamadiSayisi: 0, sonNot: null, surum: 4,
});
const kalem = (kalemId: number, isId: number, ad: string, tarih: string, asama: string) => ({
  anahtar: `kalem:${String(kalemId)}`, kalemId, kaynak: 'urun', yon: 'gidis', asama, hazirTarihi: null, istenenTarih: null, uretimEmriId: 7, emirNo: `ORN-UE-${String(kalemId)}`,
  isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: null, malzemeAd: ad, adet: '5.0000', firmaId: null, firmaAd: null, noktaId: null,
  tasima: 'biz', elleTuru: null, aciklama: null, is: { id: isId, tarih, durum: 'planlandi', tetiklendi: null }, depo: null, erken: null, sonYazan: null, bagliAnahtar: null,
});
const paket = {
  id: 'orn-depo-paket', no: 'ORN-UE-0300', opType: 'depo', st: { mode: 'pick', items: [{ id: 'k1', code: 'ORN-HAM-01', name: 'ORN Çubuk Ø40', qty: 3, unit: 'adet', loc: 'R-1' }] }, partNo: 'ORN-MM-0300', part: 'ORN Flanş', rev: 'A', op: 'Op 10 · Toplama',
  machine: 'ORN-DEPO-1', target: 10, cycle: 0, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};

interface Kayit { yazilan: { yol: string; govde: unknown }[]; etiketBekler: boolean; cok: number | null }
async function sahteDepo(page: Page): Promise<Kayit> {
  const kayit: Kayit = { yazilan: [], etiketBekler: false, cok: null };
  const cikan = new Set<number>();
  let kabul = 0;
  const yaz = (yol: string, govde: unknown) => { kayit.yazilan.push({ yol, govde }); };
  await page.addInitScript(() => { if (localStorage.getItem('arkon:station') === null) localStorage.setItem('arkon:station', JSON.stringify('ORN-DEPO-1')); });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
  // Örnek veride depo istasyonu yoktur; tesis yapısına yalnız bu sayfada eklenir.
  await page.route('**/api/arkon/belgeler/kv/plant', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { belge: { govde: { v: { sts: object[] } } } };
    g.belge.govde.v.sts.push({ id: 'ORN-DEPO-1', name: 'ORN Depo', wc: '', t: 'depo', active: true, tmi: null });
    await r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: SATIRLAR.filter((s) => s.id !== 41 || kabul === 0).map((s) => (kayit.cok !== null ? { ...s, ...COK, ...(s.id === 31 ? { miktar: '125000.750', kalanMiktar: '112500.500' } : {}) } : s)) } }));
  await page.route('**/api/stok/konumlar?*', (r) => (r.request().url().includes('tur=fason') ? r.fulfill({ json: { satirlar: [{ id: 5, kod: 'ORN-FSN-1', tur: 'fason', ad: null }], toplam: 1 } }) : r.fallback()));
  await page.route('**/api/etiket-merkezi/bekleyenler', (r) => r.fulfill({ json: { gun: 30, bekleyenler: kayit.etiketBekler ? [{ tur: 'mal-kabul', id: 12, baslik: 'MK-ORN-012', ayrinti: '', zaman: '2026-12-22T10:00:00+03:00', etiketSayisi: 1 }] : [] } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: { isler: [kayit.cok !== null ? { ...FASON, gonderilen: kayit.cok } : FASON] } }));
  await page.route('**/api/stok/mal-kabul-satirlari?*', (r) => r.fulfill({ json: { satirlar: kayit.etiketBekler ? [{ malKabulId: 12, partiId: 70, lotNo: 'ORN-LT-70', yerler: [{ konumId: 1 }] }] : [], toplam: kayit.etiketBekler ? 1 : 0, sayfa: 1, sayfaBoyu: 100 } }));
  await page.route('**/api/stok/mal-kabul', (r) => {
    kabul += 1; yaz('mal-kabul', r.request().postDataJSON());
    return r.fulfill({ json: { belge: { id: 12, no: 'MK-ORN-012', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-22T10:00:00+03:00', kisiAd: 'ORN Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] } });
  });
  await page.route('**/api/sevkiyat/planlar/*', (r) => {
    const tarih = new URL(r.request().url()).pathname.split('/').at(-1)!;
    return r.fulfill({ json: { tarih, onaylandi: `${tarih}T07:00:00+03:00`, isler: [yukIsi(1, tarih), yukIsi(2, tarih)], noktalar: [nokta(2, 'ORN Müşteri A'), nokta(3, 'ORN Müşteri B')], araclar: [{ id: 1, ad: 'ORN Kamyonet' }],
      rotalar: [{ aracId: 1, kilitli: false, ogeler: [{ isId: 1, alis: false }, { isId: 2, alis: false }], hesap: null, onaylandi: `${tarih}T07:00:00+03:00`, onayEngelleri: [], onaySaatleri: null }], sonuclar: [] } });
  });
  await page.route('**/api/sevkiyat/tum-isler?*', (r) => {
    const tarih = new URL(r.request().url()).searchParams.get('baslangic')!;
    return r.fulfill({ json: { satirlar: [kalem(31, 1, 'ORN Mil', tarih, 'depoda'), kalem(32, 1, 'ORN Flanş', tarih, 'depoda'), kalem(33, 2, 'ORN Pim', tarih, 'depoda')].map((k) => (cikan.has(k.kalemId) ? { ...k, asama: 'yolda' } : k)) } });
  });
  await page.route('**/api/sevkiyat/kontrol-listesi?*', (r) => r.fulfill({ json: { maddeler: [], durumlar: [] } }));
  await page.route('**/api/stok/depo-sevk/*/cikis', (r) => { const id = Number(new URL(r.request().url()).pathname.split('/').at(-2)); cikan.add(id); yaz(`cikis:${String(id)}`, null); return r.fulfill({ json: { uyarilar: [] } }); });
  await page.route('**/api/sevkiyat/isler/belge-no', (r) => { yaz('belge-no', r.request().postDataJSON()); return r.fulfill({ json: { isler: [] } }); });
  return kayit;
}

const tus = (page: Page, ad: string | RegExp): Locator => page.getByRole('button', { name: ad, exact: typeof ad === 'string' });
const buyukTus = (page: Page) => page.locator('.tc-ie-ana button').first();
const buyukSayi = (page: Page) => page.locator('.tc-ie-sayi > b');
const sekme = (page: Page, ad: RegExp) => page.getByRole('tab', { name: ad });
const acik = async (l: Locator) => { await expect(l).toBeEnabled(); await expect(l).not.toHaveAttribute('data-kilitli'); };
const bas = async (l: Locator) => { await acik(l); await l.click(); };
async function basiliTut(page: Page, l: Locator): Promise<void> {
  await acik(l);
  const b = (await l.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1400);
  await page.mouse.up();
}
async function resim(page: Page, ad: string): Promise<void> {
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim(), b = page.viewportSize()!;
  if (!klasor) return;
  // Yeni çıkan büyük tuş yanlış dokunuşa karşı kısa süre kilitlidir ve soluk çizilir.
  await expect(page.locator('.tc-ie-eylemler').locator('[data-kilitli]:visible, .tc-orb:disabled:visible')).toHaveCount(0);
  await page.screenshot({ path: `${klasor}/${String(b.width)}x${String(b.height)}-${ad}.png` });
}
// Sayı ve büyük tuş kaydırmadan bütünüyle görünür, başka öğeyle örtülmez; sayfa yana taşmaz. Dönen: büyük tuşun yeri.
async function gorunur(page: Page, ad: string): Promise<{ x: number; alt: number }> {
  await expect(async () => {
    const o = await page.evaluate(() => {
      const kutu = (e: Element) => { const k = e.getBoundingClientRect(); return { x: k.x, y: k.y, w: k.width, h: k.height, e: k.bottom <= innerHeight + 1 && k.top >= -1 && k.right <= innerWidth + 1 && k.x >= -1 }; };
      const ustte = (e: Element) => { const k = e.getBoundingClientRect(); const u = document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2); return u !== null && (e === u || e.contains(u) || u.contains(e)); };
      return [...document.querySelectorAll('.tc-ie-sayi > b, .tc-ie-ana button')].map((e) => ({ ...kutu(e), ustte: ustte(e), kesik: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' }));
    });
    expect(o.map((k) => [k.e, k.ustte, k.kesik]), ad).toEqual([[true, true, false], [true, true, false]]);
  }).toPass({ timeout: 5_000 });
  expect((await tasmaOlc(page)).belge, ad).toBeLessThanOrEqual(0);
  const b = (await buyukTus(page).boundingBox())!;
  return { x: Math.round(b.x), alt: Math.round(b.y + b.height) };
}
const isSec = async (page: Page, ad: string) => {
  const dar = page.getByRole('navigation', { name: 'Terminal görünümleri' });
  if (await dar.count() > 0) await dar.getByRole('button', { name: 'Sıradaki' }).click();
  else { const l = page.getByRole('navigation', { name: 'İş ayrıntısı' }).getByRole('button', { name: /Sıradaki/ }); if (await page.locator('.tc-sk').count() === 0) await l.click(); }
  await page.locator('.tc-sk', { hasText: ad }).click();
};

// Boylar: projenin kendi genişliği, telefonda ayrıca %130 yazı, bilgisayarda ayrıca 1000 boy.
for (const ek of [false, true]) {
  test(`depo terminali${ek ? ' (%130 yazı ya da 1000 boy)' : ''}: mal kabul sayılır ve yazılır, araç yüklenir; büyük tuş yerinde kalır`, async ({ page, ac, ag }, bilgi) => {
    test.skip(ek && bilgi.project.name === 'g768');
    if (ek && bilgi.project.name === 'g360') await yazi130(page);
    if (ek && bilgi.project.name === 'g1280') await page.setViewportSize({ width: 1280, height: 1000 });
    const sahte = await sahteDepo(page);
    const cek = (ad: string) => resim(page, `${ek && bilgi.project.name === 'g360' ? '130-' : ''}${ad}`);
    await ac('/uretim-terminali');
    await sekme(page, /kabul/i).click({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'ORN-UE-0202' })).toBeVisible();
    await expect(page.locator('.tc-ie-adetler')).toContainText('3');
    const yer = await gorunur(page, 'başlamadı');
    await cek('01-fason-baslamadi');
    await bas(tus(page, 'Kabulü başlat'));
    await bas(tus(page, 'Kabul +1'));
    expect(await gorunur(page, 'kabulde')).toEqual(yer);
    await bas(tus(page, 'Kabul +1'));
    await cek('02-fason-sayarken');
    await bas(tus(page, 'Geri al: Kabul +1'));
    await expect(buyukSayi(page)).toHaveText('1');
    // Hedef dolarken hızlı dokunuşlar: fazlası ne sayılır ne bitirir.
    await buyukTus(page).click({ clickCount: 2 });
    await expect(tus(page, /^Hedef doldu, işi bitir/)).toBeVisible();
    await buyukTus(page).click({ force: true });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(buyukSayi(page)).toHaveText('3');
    expect(await gorunur(page, 'hedef doldu')).toEqual(yer);
    await cek('03-hedef-doldu');
    await bas(tus(page, 'Düzelt'));
    await cek('04-duzelt');
    await tus(page, 'Kapat').click();
    await basiliTut(page, tus(page, /^Hedef doldu, işi bitir/));
    await page.getByRole('dialog', { name: 'Fason dönüşünü bitir' }).getByRole('button', { name: /Kabulü yaz/ }).click();
    await expect.poll(() => sahte.yazilan.map((y) => y.yol)).toEqual(['mal-kabul']);
    expect(sahte.yazilan[0]!.govde).toEqual({ tur: 'satin_alma', satirlar: [{ malzemeId: 921, miktar: '3', parti: null, siparisSatirId: 41, fasonIsi: { isEmriId: 77 }, ambalaj: null }] });
    // Sıradaki işe geçilince yazılan kaydın iletisi yeni işin ekranında okunur.
    await expect(page.getByRole('heading', { name: 'ORN-SA-000231' })).toBeVisible();
    await expect(page.locator('.tc-ie-not')).toContainText('ORN-UE-0202 ·');
    await expect(page.locator('.tc-ie-not')).toBeInViewport();
    await bas(tus(page, 'Kabulü başlat'));
    await expect(buyukSayi(page)).toHaveText('1.250,5kg');
    await expect(buyukTus(page)).toHaveText('Kabul et');
    expect(await gorunur(page, 'satın alma')).toEqual(yer);
    await cek('05-satin-alma-kg');

    await sekme(page, /Yükle/).click();
    await bas(tus(page, 'Yüklemeyi başlat'));
    await gorunur(page, 'yükleme');
    await cek('06-yukleme');
    await bas(tus(page, 'Yüklendi +1'));
    await page.getByRole('dialog', { name: 'Çıkış onayı' }).getByRole('button', { name: 'Çıkışı yaz' }).click();
    await expect(buyukSayi(page)).toHaveText('1');
    await bas(tus(page, 'Eksik +1'));
    await expect(tus(page, /^İşi bitir/)).toHaveCount(1);
    await gorunur(page, 'eksikli');
    await cek('07-yukleme-eksikli');
    await basiliTut(page, tus(page, /^İşi bitir/));
    const bitis = page.getByRole('dialog', { name: 'Durağı bitir' });
    await expect(bitis).toContainText('1 kalem');
    await bitis.getByRole('textbox', { name: 'İrsaliye no' }).fill('ORN-1');
    await bitis.getByRole('button', { name: /İrsaliyeyi yaz/ }).click();
    await expect(page.locator('.tc-ie-kimlik')).toContainText('Durak 2 / 2');
    expect(sahte.yazilan.map((y) => y.yol)).toEqual(['mal-kabul', 'cikis:31', 'belge-no']);
    // Uydurma istasyonu sunucu bilmez: yalnız onun vardiya ve neden okumaları 404 döner.
    expect(ag.hatalar.filter((h) => !h.includes('istasyon=ORN-DEPO-1') && !h.startsWith('konsol: Failed to load resource'))).toEqual([]);
  });
}

test('etiket beklerken sayı ve Etiket bas görünür, yazıcı yokken nedeni yazar; %130 yazıda da', async ({ page, ac }, bilgi) => {
  if (bilgi.project.name === 'g360') await yazi130(page);
  const sahte = await sahteDepo(page);
  sahte.etiketBekler = true;
  await ac('/uretim-terminali');
  await expect(sekme(page, /kabul/i)).toBeVisible({ timeout: 20_000 });
  // Kişisel cihazın kayıtları her açılışta silinir: önceki kabulün kaydı açılıştan sonra, Mal kabul sekmesi açılmadan yazılır.
  await page.evaluate(() => { localStorage.setItem('arkon:depo:kabul-etiketleri', JSON.stringify([{ belgeId: 12, belgeNo: 'MK-ORN-012', zaman: Date.now() }])); });
  await sekme(page, /kabul/i).click({ timeout: 20_000 });
  await isSec(page, 'ORN Çubuk');
  await bas(tus(page, 'Kabulü başlat'));
  await expect(tus(page, /^Etiket bas · 1 bekliyor · ORN-LT-70/)).toBeDisabled();
  await expect(page.locator('.tc-ie-not')).toContainText("Basılacaklar'da bekler");
  await gorunur(page, 'etiket bekliyor');
  await resim(page, '08-etiket-bekliyor');
  // Cihaza yazıcı seçilince tek dokunuş bekleyen etiketi basar; yuva kalkar.
  let basilan: unknown = null;
  await page.route('**/api/etiket-merkezi/sablonlar/*/bas', (r) => { basilan = r.request().postDataJSON(); sahte.etiketBekler = false; return r.fulfill({ json: { baskiId: 1, sonuc: 'gonderildi', ileti: null } }); });
  await page.evaluate(() => {
    const y = { yaziciId: 1, yaziciAd: 'ORN Yazıcı', baglanti: 'ag' };
    localStorage.setItem('coremes.etiket-merkezi.olcu-yazicisi', JSON.stringify({ yazicilar: { '100x100': y, '100x50': y, '50x25': y } }));
  });
  await sekme(page, /Yükle/).click();
  await sekme(page, /kabul/i).click();
  await isSec(page, 'ORN Çubuk');
  const etiket = tus(page, /^Etiket bas · 1 bekliyor · ORN-LT-70/);
  await expect(etiket).toBeEnabled();
  await gorunur(page, 'etiket basılabilir');
  await resim(page, '08b-etiket-yazici-var');
  await bas(etiket);
  await expect(etiket).toHaveCount(0);
  await expect(page.locator('.tc-ie-not')).toContainText('Etiket yazıcıya gönderildi');
  expect(basilan).toMatchObject({ yaziciId: 1, kayit: { tur: 'mal-kabul', idler: [12] } });
});

for (const [cok, toplu] of [[300, 100], [1250, 1000]] as const) for (const buyuk of [false, true]) {
  test(`${String(cok)} adette ve uzun miktarda sayılar birbirine binmez, bölünmez${buyuk ? '; %130 yazıda da' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const sahte = await sahteDepo(page);
    sahte.cok = cok;
    const yazi = (n: number) => n.toLocaleString('tr-TR');
    const okunur = async (ad: string) => { await gorunur(page, ad); expect(await binenYazilar(page, '.tc-ie-sayac', '.tc-ie-sayi > b, dt, dd, .tc-ie-geri > *'), ad).toEqual([]); };
    await ac('/uretim-terminali');
    await sekme(page, /kabul/i).click({ timeout: 20_000 });
    await bas(tus(page, 'Kabulü başlat'));
    await okunur(`0 / ${yazi(cok)}`);
    await bas(tus(page, 'Toplu giriş'));
    // 5621: başlığın simgesi adın yanındadır.
    const [simge, ad] = await Promise.all(['.tc-simge', '.tc-ay1-ust-yazi'].map(async (x) => (await page.locator(`.tc-ay1-toplu-ust > ${x}`).boundingBox())!));
    expect(Math.abs(simge!.y + simge!.height / 2 - ad!.y - ad!.height / 2)).toBeLessThanOrEqual(3);
    await page.getByRole('textbox', { name: 'Toplu kabul' }).fill(String(toplu));
    await tus(page, 'Kaydet').click();
    await bas(tus(page, 'Kabul +1'));
    await expect(buyukSayi(page)).toHaveText(yazi(toplu + 1));
    await expect(page.locator('.tc-ie-adetler')).toHaveText(`Kalan${yazi(cok - toplu - 1)}Toplam${yazi(cok)}`);
    await okunur(`${yazi(toplu + 1)} / ${yazi(cok)}`);
    await expect(page.locator('.tc-ie-adetler')).toBeInViewport({ ratio: 1 });
    await resim(page, `13-${String(cok)}-adet${buyuk ? '-130' : ''}`);
    await isSec(page, 'ORN Çubuk');
    await bas(tus(page, 'Kabulü başlat'));
    await expect(buyukSayi(page)).toHaveText('112.500,5kg');
    await okunur('112.500,5 kg');
    // Bölünmeyen miktar tek satırdır.
    expect(await page.locator('.tc-ie-adetler dd').evaluateAll((l) => l.filter((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((k) => Math.round(k.top))).size > 1; }).map((e) => e.textContent))).toEqual([]);
    await resim(page, `14-uzun-miktar-${String(cok)}${buyuk ? '-130' : ''}`);
    // En dar ekranda birim kartın kenarında kesilmez, alta iner.
    if (page.viewportSize()!.width === 360) {
      await page.setViewportSize({ width: 277, height: 569 });
      expect(await page.locator('.tc-ie-sayac').evaluate((k) => { const sag = k.getBoundingClientRect().right; return [...k.querySelectorAll('dd, .tc-ie-sayi > b')].filter((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right > sag; }).map((e) => e.textContent); })).toEqual([]);
    }
  });
}

test('el okuyucusunun Enter\'ı odaktaki büyük tuşu çalıştırmaz; okunamayan liste Yenile ile açılır, boş liste nedenini yazar', async ({ page, ac }) => {
  const sahte = await sahteDepo(page);
  let hal: 'bozuk' | 'bos' | 'dolu' = 'bozuk';
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => (hal === 'dolu' ? r.fallback() : hal === 'bos' ? r.fulfill({ json: { satirlar: [] } }) : r.fulfill({ status: 503, json: { kod: 'HATA', mesaj: 'ORN deneme' } })));
  await ac('/uretim-terminali');
  await sekme(page, /kabul/i).click({ timeout: 20_000 });
  await expect(page.locator('.tc-ie-hal')).toContainText('Okunamadı', { timeout: 20_000 });
  await expect(tus(page, 'Yeniden dene')).toHaveCount(1);
  await resim(page, '09-okunamadi');
  hal = 'bos';
  await page.getByRole('button', { name: /Yenile|Yeniden dene/ }).filter({ visible: true }).first().click();
  await expect(page.getByText('Bekleyen kabul yok').first()).toBeVisible();
  await resim(page, '10-bos-liste');
  hal = 'dolu';
  await page.reload();
  await sekme(page, /Yükle/).click({ timeout: 20_000 });
  await bas(tus(page, 'Yüklemeyi başlat'));
  await acik(tus(page, 'Yüklendi +1'));
  await buyukTus(page).focus();
  await okuyucuYaz(page, 'ORN-BASKA');
  await page.waitForTimeout(400);
  expect(sahte.yazilan).toEqual([]);
  await expect(page.getByRole('dialog', { name: 'Çıkış onayı' })).toHaveCount(0);
});

test('istasyonsuz Yükleme sayfası aynı düzende açılır, sayı ve büyük tuş görünür', async ({ page, ac, ag }, bilgi) => {
  await sahteDepo(page);
  // Sevkiyat rolü: terminal sayfası ve stok çıkışı vardır, Arkon rolü ve mal kabul yetkisi yoktur.
  await page.route('**/api/oturum', async (r) => {
    const cevap = await r.fetch();
    const { kullanici } = await cevap.json() as { kullanici: { islemler: string[] } };
    await r.fulfill({ response: cevap, json: { kullanici: { ...kullanici, islemler: [...kullanici.islemler.filter((i) => !i.startsWith('arkon.') && i !== 'stok.giris'), 'sevkiyat.is-yaz'] } } });
  });
  const boylar = bilgi.project.name === 'g1280' ? [800, 1000] : [bilgi.project.use.viewport!.height];
  await ac('/uretim-terminali');
  await expect(page.getByRole('region', { name: 'Yükleme' }).first()).toBeVisible({ timeout: 20_000 });
  await gorunur(page, 'sıra');
  await resim(page, '11-yukleme-sayfasi-sirada');
  await bas(tus(page, 'Yüklemeyi başlat'));
  for (const height of boylar) {
    await page.setViewportSize({ width: page.viewportSize()!.width, height });
    await gorunur(page, `boy ${String(height)}`);
    await resim(page, '12-yukleme-sayfasi');
  }
  await bas(tus(page, 'Yüklendi +1'));
  await expect(page.getByRole('dialog', { name: 'Çıkış onayı' })).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});

test('üretim emirleri gezildikten sonra terminalin sayısı yerinde kalır', async ({ page, ac }) => {
  await sahteDepo(page);
  const yer = async () => { await sekme(page, /kabul/i).click({ timeout: 20_000 }); await expect(buyukSayi(page)).toBeVisible(); return (await buyukSayi(page).boundingBox())!.x; };
  await ac('/uretim-terminali');
  const ilk = await yer();
  await ac('/uretim-emirleri');
  await page.evaluate(() => { history.pushState({}, '', '/uretim-terminali'); dispatchEvent(new PopStateEvent('popstate')); });
  expect(await yer()).toBeCloseTo(ilk, 0);
});
