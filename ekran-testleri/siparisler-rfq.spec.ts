import { randomUUID } from 'node:crypto';
import { request } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 3829 dilim 2a: Satış RFQ listesi, yeni RFQ formu ve kaydı 360, 768 ve 1280 genişlikte taşmadan çizilir.
// Dilim 3: değerlendirme ve karar pencereleri taşmaz; değerlendirici (kalite) karar veremez, RFQ yetkisi olmayan (operatör) RFQ'yu göremez.
// Dilim 4a: GO'dan "Teklif hazırla" penceresi taşmaz, teklif sayfasına geçer ve teklif dayandığı RFQ'yu gösterir.
// Dilim 4b: RFQ ayrıntısında Belgeler kartı (liste ya da izin açıklaması) çizilir ve taşmaz.
test.use({ hesap: 'ornek.yonetici' });

const BASLIKLAR = ['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim'] as const;

async function yaz<T>(istek: APIRequestContext, yol: string, govde: unknown): Promise<T> {
  const c = await istek.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data: govde });
  expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
  return await c.json() as T;
}

interface Rfq { id: number; no: string; surum: number; kalemler: { id: number }[] }

// Yöneticinin oturumuyla RFQ açar ve değerlendirmeye gönderir; istenirse değerlendirmeyi yazıp karara gönderir ya da GO verir.
async function rfqHazirla(asama: 'degerlendirmede' | 'karar-bekliyor' | 'go'): Promise<Rfq | null> {
  const istek = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
  try {
    const firma = (await (await istek.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
      .firmalar.find((f) => f.tur !== 'tedarikci');
    if (firma === undefined) return null;
    let r = await yaz<Rfq>(istek, '/siparisler/rfq/ekle', {
      firmaId: firma.id, musteriRfqNo: 'ORN-EKRAN-1', konu: `Ekran testi değerlendirme ${randomUUID().slice(0, 8)}`,
      kalemler: [{ tanim: 'Ekran testi kalemi A', miktar: '10' }, { tanim: 'Ekran testi kalemi B', miktar: '5' }],
    });
    r = await yaz<Rfq>(istek, `/siparisler/rfq/${String(r.id)}/degerlendirmeye-gonder`, { surum: r.surum });
    if (asama !== 'degerlendirmede') {
      const go = asama === 'go';
      r = await yaz<Rfq>(istek, `/siparisler/rfq/${String(r.id)}/degerlendirme-yaz`, {
        basliklar: Object.fromEntries(BASLIKLAR.map((b) => [b, b === 'fason' && !go ? { durum: 'engel', not: 'Ekran testi engel' } : { durum: 'uygun' }])),
        kalemler: r.kalemler.map((k) => ({ id: k.id, yapilabilirlik: 'yapilabilir' })), oneri: go ? 'go' : 'no-go',
        acikSorular: go ? 'Ekran testi: yüzey işareti hangi yüze?' : null, surum: r.surum,
      });
      r = await yaz<Rfq>(istek, `/siparisler/rfq/${String(r.id)}/degerlendirmeyi-bitir`, { surum: r.surum });
      if (go) r = await yaz<Rfq>(istek, `/siparisler/rfq/${String(r.id)}/karar`, { karar: 'go', surum: r.surum });
    }
    return r;
  } finally {
    await istek.dispose();
  }
}

test('Satış RFQ: liste, yeni form ve kayıt (aşama şeridi, kalemler) taşmadan çizilir', async ({ page, ag, ac }) => {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  test.skip(firma === undefined, 'örnek veride müşteri firması yok');
  const konu = `Ekran testi RFQ ${randomUUID().slice(0, 8)}`;
  const c = await page.request.post(`${ADRES}/api/siparisler/rfq/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { firmaId: firma?.id, musteriRfqNo: 'ORN-EKRAN-2', konu, sonTarih: '2099-01-10', kalemler: [{ malzemeNo: null, tanim: 'Ekran testi kalemi', miktar: '40' }] },
  });
  expect(c.status(), await c.text()).toBe(200);
  const r = await c.json() as { id: number; no: string };

  await ac('/siparisler/rfq');
  await expect(page.getByRole('table', { name: 'Satış RFQ' }).or(page.getByRole('list', { name: 'Satış RFQ' }))).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'RFQ durumu' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'liste yatay taşma').toBeLessThanOrEqual(0);

  await ac('/siparisler/rfq/yeni');
  const form = page.getByRole('form', { name: 'RFQ' });
  await expect(form.getByLabel(/^Konu/)).toBeVisible();
  await expect(form.getByLabel(/^Müşteri RFQ no/)).toBeVisible();
  await expect(form.getByLabel(/^Kalem 1 tanım/)).toBeVisible();
  await expect(form.getByRole('button', { name: "RFQ'yu aç" })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'form yatay taşma').toBeLessThanOrEqual(0);
  // Arayüz 2a ORTA 1: boş gönderimde yapışkan çubuk yalnız sayı ve düğme taşır; hata listesi akışta, çubuk ekranın üçte birini geçmez.
  for (let i = 0; i < 7; i += 1) await form.getByRole('button', { name: 'Kalem ekle' }).click();
  await form.getByRole('button', { name: "RFQ'yu aç" }).click();
  await expect(form.getByText(/^\d+ alanda eksik$/)).toBeVisible();
  const cubuk = await form.locator('.tc-sp-kademe-cubuk').evaluate((o) => o.getBoundingClientRect().height);
  expect(cubuk, 'gönder çubuğu yüksekliği').toBeLessThanOrEqual((page.viewportSize()?.height ?? 0) / 3);
  await expect(form.getByRole('button', { name: "RFQ'yu aç" })).toBeInViewport();

  await ac(`/siparisler/rfq/${String(r.id)}`);
  await expect(page.getByRole('heading', { name: new RegExp(r.no) })).toBeVisible();
  const serit = page.getByRole('list', { name: 'RFQ aşamaları' });
  // Etikette "/" sonrası sıfır genişlikli boşluk ve bölünmez tire var (3902-2 Arayüz bulgu 1).
  const goNoGo = serit.getByText(/^GO\/\u200bNO\u2011GO$/);
  await expect(goNoGo).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    // Arayüz tur 2 c: geniş şeritte "GO/NO-GO" tek satır, kırılmaz.
    const yukseklik = await goNoGo.evaluate((o) => o.getBoundingClientRect().height);
    const satir = await serit.getByText('RFQ', { exact: true }).evaluate((o) => o.getBoundingClientRect().height);
    expect(yukseklik).toBeLessThanOrEqual(satir + 1);
    // Geniş ekranda yükseklik kırılmayı yakalamaz: kırılmama kuralının kendisi ölçülür.
    expect(await goNoGo.evaluate((o) => getComputedStyle(o).whiteSpace)).toBe('nowrap');
  } else {
    // 3902-2 Arayüz bulgu 1: dar şeritte etiket "GO/" ve "NO-GO" diye iki satıra iner, kesilmez.
    expect(await goNoGo.evaluate((o) => o.scrollWidth - o.clientWidth), 'GO/NO-GO etiketi kesilmez').toBeLessThanOrEqual(0);
  }
  await expect(page.getByText('Ekran testi kalemi')).toBeVisible();
  // 3902: aşamalar üst sekmelerde; taslak RFQ sekmesinde açılır, müşteri RFQ numarası bilgilerde.
  const sekmeler = page.getByRole('tablist', { name: 'RFQ aşamaları sekmeleri' });
  await expect(sekmeler.getByRole('tab', { name: 'RFQ' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('ORN-EKRAN-2').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'kayıt yatay taşma').toBeLessThanOrEqual(0);
  for (const ad of ['Ön teknik', 'GO/NO-GO', 'Teklif']) {
    await sekmeler.getByRole('tab', { name: ad }).click();
    expect((await tasmaOlc(page)).belge, `${ad} sekmesi yatay taşma`).toBeLessThanOrEqual(0);
  }
  expect(ag.hatalar).toEqual([]);
});

test('Dilim 3 ve 4001-1: değerlendirme ve GO / NO-GO kartta yerinde açılır, taşmadan çizilir; NO-GO onayla verilir', async ({ page, ag, ac }) => {
  const d = await rfqHazirla('degerlendirmede');
  test.skip(d === null, 'örnek veride müşteri firması yok');
  await ac(`/siparisler/rfq/${String(d?.id)}`);
  // 4054: eksikler bitir düğmesinin yanında uyarı kutusunda; kutu 360, 768 ve 1280'de taşmadan okunur.
  const eksik = page.getByRole('status').filter({ hasText: 'Değerlendirmeyi bitirmek için eksik' });
  await expect(eksik).toBeVisible();
  expect(await eksik.evaluate((o) => o.scrollWidth - o.clientWidth), 'eksik kutusu yatay taşma').toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: 'Değerlendirmeyi bitir' })).toBeDisabled();
  await page.getByRole('tab', { name: 'GO/NO-GO' }).click();
  await expect(page.getByText('Değerlendirme bitmedi; eksik:')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'GO/NO-GO eksik listesi yatay taşma').toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Ön teknik sekmesine git' }).click();
  await expect(page.getByRole('tab', { name: 'Ön teknik' })).toHaveAttribute('aria-selected', 'true');
  // Arayüz dilim 3 ORTA 1: kart başlığı ve iki işlem 360'ta sarar, sayfa yatay taşmaz.
  expect((await tasmaOlc(page)).belge, 'değerlendirmedeki kayıt yatay taşma').toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Değerlendir', exact: true }).click();
  const pencere = page.getByRole('form', { name: 'Ön teknik değerlendirme' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(pencere.getByLabel(/^Geometri ve tolerans sonucu/)).toBeVisible();
  await expect(pencere.getByLabel(/^Kalem 2: Ekran testi kalemi B/)).toBeAttached();
  expect((await tasmaOlc(page)).belge, 'yerinde değerlendirme yatay taşma').toBeLessThanOrEqual(0);
  const pencereTasma = await pencere.evaluate((o) => o.scrollWidth - o.clientWidth);
  expect(pencereTasma, 'form içi yatay taşma').toBeLessThanOrEqual(0);
  // 4056: düzenleme açıkken başka sekmeye geçince yalnız seçili panel görünür; form gizli durur, geri dönünce açık.
  await page.getByRole('tab', { name: 'GO/NO-GO' }).click();
  await expect(page.getByText(/^Kaydedilmemiş düzenleme: Ön teknik/)).toBeVisible();
  await expect(pencere).toBeHidden();
  const gorunenPanel = await page.locator('[role="tabpanel"]').evaluateAll((p) => p.filter((o) => (o as HTMLElement).offsetHeight > 0).length);
  expect(gorunenPanel, 'görünen sekme paneli').toBe(1);
  await page.getByRole('button', { name: 'Düzenlemeye dön' }).click();
  await expect(pencere).toBeVisible();
  await pencere.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(pencere).toHaveCount(0);

  const k = await rfqHazirla('karar-bekliyor');
  await ac(`/siparisler/rfq/${String(k?.id)}`);
  await page.getByRole('button', { name: 'Karar ver' }).click();
  const karar = page.getByRole('form', { name: 'GO / NO-GO' });
  await expect(karar.getByText(/engel olan başlık var/)).toBeVisible();
  await karar.getByRole('button', { name: /NO-GO/ }).first().click();
  await karar.getByRole('button', { name: /Kapasite yok/ }).click();
  expect((await tasmaOlc(page)).belge, 'yerinde karar yatay taşma').toBeLessThanOrEqual(0);
  const cip = await karar.getByRole('button', { name: /Kapasite yok/ }).evaluate((o) => o.getBoundingClientRect().height);
  expect(cip, 'NO-GO nedeni dokunma hedefi').toBeGreaterThanOrEqual(44);
  await karar.getByRole('button', { name: 'NO-GO ver' }).click();
  // Karar geri dönüşsüz geçiş: onay penceresi kalır (4001-1 a).
  await page.getByRole('dialog').getByRole('button', { name: 'NO-GO ver' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(karar).toHaveCount(0);
  await expect(page.getByText('Kapasite yok')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yeniden değerlendir' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'NO-GO kaydı yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Dilim 4a: GO\'dan "Teklif hazırla" penceresi taşmaz; teklif sayfasına geçer, teklif dayandığı RFQ\'yu gösterir', async ({ page, ag, ac }) => {
  const g = await rfqHazirla('go');
  test.skip(g === null, 'örnek veride müşteri firması yok');
  await ac(`/siparisler/rfq/${String(g?.id)}`);
  await page.getByRole('button', { name: 'Teklif hazırla' }).click();
  const pencere = page.getByRole('dialog');
  await expect(pencere.getByText(/2 kalem gelir/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'teklif hazırla penceresi yatay taşma').toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Teklifi aç' }).click();
  await expect(page).toHaveURL(/\/siparisler\/teklifler\/\d+\/teklif-ver$/);
  await expect(page.getByRole('link', { name: g?.no ?? '' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'RFQ\'dan açılan teklif yatay taşma').toBeLessThanOrEqual(0);
  await ac(`/siparisler/rfq/${String(g?.id)}`);
  await expect(page.getByText('Teklife döndü').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Teklif hazırla' })).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});

test('Dilim 4b: RFQ ayrıntısında Belgeler kartı çizilir ve taşmaz', async ({ page, ag, ac }) => {
  const r = await rfqHazirla('degerlendirmede');
  test.skip(r === null, 'örnek veride müşteri firması yok');
  await ac(`/siparisler/rfq/${String(r?.id)}?sekme=rfq`);
  const kart = page.locator('.tc-kart').filter({ has: page.getByRole('heading', { name: 'Belgeler', exact: true }) });
  await expect(kart).toBeVisible();
  await expect(kart.getByText(/Henüz belge yok|RFQ klasörünü görenlere listelenir/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'RFQ belgeler kartı yatay taşma').toBeLessThanOrEqual(0);
  // 4001-6 a: dosya kartın içinden eklenir; tür ve revizyon alanları dar ekranda taşmaz.
  const ekle = kart.getByRole('button', { name: 'Dosya ekle' });
  if (await ekle.count() > 0) {
    await ekle.click();
    const alan = page.getByRole('form', { name: 'Dosya ekle' });
    await expect(alan.getByRole('combobox', { name: /^Tür/ })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'dosya ekle yatay taşma').toBeLessThanOrEqual(0);
    await alan.getByRole('button', { name: 'Vazgeç' }).click();
  }
  // 4001-7: RFQ'dan toplantı açılır; RFQ'nun toplantıları listelenir.
  await expect(page.locator('.tc-kart').filter({ has: page.getByRole('heading', { name: 'Toplantılar', exact: true }) })).toBeVisible();
  await page.getByRole('link', { name: 'Toplantı aç' }).click();
  await expect(page).toHaveURL(new RegExp(`/toplantilar/yeni\\?rfq=${String(r?.id)}$`));
  expect((await tasmaOlc(page)).belge, 'RFQ\'dan açılan toplantı formu yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test.describe('değerlendirici (kalite)', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('değerlendirir ve bekletir; RFQ açamaz, düzenleyemez, karar veremez', async ({ page, ag, ac }) => {
    const k = await rfqHazirla('karar-bekliyor');
    test.skip(k === null, 'örnek veride müşteri firması yok');
    await ac(`/siparisler/rfq/${String(k?.id)}`);
    await expect(page.getByText('Değerlendirme bitti; karar yetkilisinde.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Beklet' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Karar ver' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'İptal et' })).toHaveCount(0);
    const c = await page.request.post(`${ADRES}/api/siparisler/rfq/${String(k?.id)}/karar`, { headers: { 'istek-kimligi': randomUUID() }, data: { karar: 'go', aciklama: 'x', surum: k?.surum } });
    expect(c.status()).toBe(403);
    await ac('/siparisler/rfq');
    await expect(page.getByRole('button', { name: 'Yeni RFQ' })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });

  // 3902-3 ve 4001-2 a: değerlendirici ön tekniği tek kartta doldurur; kayıt yokken PDF düğmesi çıkmaz (PDF yalnız kaydedilmiş formdan).
  test('ön teknik: değerlendir düğmesi görünür, kayıt yokken PDF indir yok', async ({ page, ag, ac }) => {
    const k = await rfqHazirla('degerlendirmede');
    test.skip(k === null, 'örnek veride müşteri firması yok');
    await ac(`/siparisler/rfq/${String(k?.id)}`);
    await page.getByRole('tablist', { name: 'RFQ aşamaları sekmeleri' }).getByRole('tab', { name: 'Ön teknik' }).click();
    await expect(page.getByRole('button', { name: 'Değerlendir', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'PDF indir' })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('RFQ yetkisi olmayan (operatör)', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('RFQ listesini ve kaydını okuyamaz', async ({ page }) => {
    expect((await page.request.get(`${ADRES}/api/siparisler/rfq`)).status()).toBe(403);
    const c = await page.request.post(`${ADRES}/api/siparisler/rfq/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: { firmaId: 1, konu: 'x', kalemler: [{ tanim: 'x', miktar: '1' }] } });
    expect(c.status()).toBe(403);
  });
});

test('Dilim 3: %130 yazıda değerlendirmedeki ve karar bekleyen kayıt yatay taşmaz, işlemler ekranda', async ({ page, ag, ac }) => {
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style');
    st.textContent = ':root { --yazi-xs: 15.6px; --yazi-s: 18.2px; --yazi-m: 20.8px; --yazi-l: 23.4px; --yazi-xl: 31.2px; }';
    document.head.appendChild(st);
  }));
  const d = await rfqHazirla('degerlendirmede');
  test.skip(d === null, 'örnek veride müşteri firması yok');
  await ac(`/siparisler/rfq/${String(d?.id)}`);
  await expect(page.getByRole('button', { name: 'Değerlendirmeyi bitir' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, '%130 değerlendirme yatay taşma').toBeLessThanOrEqual(0);
  for (const ad of ['Değerlendir', 'Değerlendirmeyi bitir']) {
    const k = await page.getByRole('button', { name: ad, exact: true }).boundingBox();
    expect((k?.x ?? -1) >= 0 && (k?.x ?? 0) + (k?.width ?? 0) <= (page.viewportSize()?.width ?? 0), `${ad} ekranda`).toBe(true);
  }
  await page.getByRole('button', { name: 'Değerlendir', exact: true }).click();
  const yerinde = page.getByRole('form', { name: 'Ön teknik değerlendirme' });
  await expect(yerinde.getByRole('button', { name: 'Ön tekniği kaydet' })).toBeVisible();
  // Arayüz 4001-a A: uzun formda Kaydet kaydırmadan ekranda (alt çubuk yapışık).
  const kaydet = await yerinde.getByRole('button', { name: 'Ön tekniği kaydet' }).boundingBox();
  expect((kaydet?.y ?? -1) >= 0 && (kaydet?.y ?? 0) + (kaydet?.height ?? 0) <= (page.viewportSize()?.height ?? 0), 'Ön tekniği kaydet ekranda').toBe(true);
  // Arayüz 4001-a-2 bulgu 2: düğmenin ortası alt menü çubuğunun altında kalmaz, tıklama düğmeye gider.
  const ortada = await yerinde.getByRole('button', { name: 'Ön tekniği kaydet' }).evaluate((d) => {
    const k = d.getBoundingClientRect();
    return d.contains(document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2));
  });
  expect(ortada, 'Ön tekniği kaydet tıklanır').toBe(true);
  expect((await tasmaOlc(page)).belge, '%130 yerinde değerlendirme yatay taşma').toBeLessThanOrEqual(0);
  const k = await rfqHazirla('karar-bekliyor');
  await ac(`/siparisler/rfq/${String(k?.id)}`);
  await expect(page.getByRole('heading', { name: 'GO / NO-GO' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, '%130 karar bekleyen yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
