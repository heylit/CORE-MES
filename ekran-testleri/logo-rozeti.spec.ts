import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 3344: Logo'ya gidiş rozeti listede ve belge başlığında. Durum cevabı yönlendirilir (örnek veride Logo kaydı yoktur); sırayla her
// durum bir satıra düşer. 360, 768 ve 1280 genişlikte sayfa yatay taşmaz. Veriler uydurmadır (ORN-).
test.use({ hesap: 'ornek.yonetici' });

// Durum belge kimliğinden seçilir (liste ve başlık aynı belgeye aynı durumu gösterir). Malzeme ve proje başka belgeyi beklemez;
// "Kart bekliyor" ve "Proje bekliyor" yalnız satış siparişinde.
type Durum = { durum: string; kayitNo: string | null; neden: string | null };
const TEMEL: Durum[] = [
  // Uzun neden: dar hücrede kesildiği görüntüde görünsün.
  { durum: 'durdu', kayitNo: null, neden: 'Birim Logo\'da yok: kartın stok birimi Logo birim setinde tanımlı değil; birimi Logo\'da birim setine ekleyip yeniden gönderin' },
  { durum: 'logoda', kayitNo: '4211', neden: null },
  { durum: 'sirada', kayitNo: null, neden: null },
  { durum: 'yeniden-denenecek', kayitNo: null, neden: 'Logo yardımcısına ulaşılamadı; 5 dakika sonra yeniden denenecek' },
];
const SIPARIS: Durum[] = [
  ...TEMEL,
  { durum: 'proje-bekliyor', kayitNo: null, neden: 'Proje kartı Logo\'ya gidince gönderilir' },
  { durum: 'kart-bekliyor', kayitNo: null, neden: 'Malzeme kartı Logo\'ya gidince gönderilir' },
];
const durumOf = (tur: string, id: number): Durum => { const k = tur === 'satis-siparisi' ? SIPARIS : TEMEL; return k[id % k.length]!; };
const BASLIK: Record<string, string> = {
  durdu: 'Logo: Durdu', logoda: 'Logo\'da', sirada: 'Logo: Sırada', 'yeniden-denenecek': 'Logo: Yeniden denenecek',
  'proje-bekliyor': 'Logo: Proje bekliyor', 'kart-bekliyor': 'Logo: Kart bekliyor',
};

// Örnek verideki kimlikler ortama göre değişir: listede belirli bir durum değil, rozetin kendisi ve istenen tür ölçülür.
async function rozetleriYonlendir(page: Page): Promise<Set<string>> {
  const turler = new Set<string>();
  await page.route('**/api/logo/belge-durumlari?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const tur = q.get('tur') ?? '';
    turler.add(tur);
    const idler = (q.get('id') ?? '').split(',').filter(Boolean).map(Number);
    return r.fulfill({ json: { durumlar: idler.map((id) => ({ id, ...durumOf(tur, id) })) } });
  });
  return turler;
}

const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function siparisAc(page: Page): Promise<number> {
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
  return (await c.json() as { id: number }).id;
}

test('malzeme kataloğunda Logo sütunu durum ve nedeni yazar', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', 'telefonda liste karttır, Logo durumu malzeme sayfasındadır (4715)');
  const turler = await rozetleriYonlendir(page);
  // 4520 a: Logo sütunu varsayılan gizli; kayıtlı sütun tercihiyle açılır.
  await page.addInitScript(() => { localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', JSON.stringify(['guncelleme', 'degisiklik'])); });
  await ac('/malzemeler');
  const tablo = page.getByRole('table', { name: 'Malzeme kataloğu' });
  await expect(tablo.locator('.tc-logo-rozet').first()).toBeVisible();
  expect([...turler]).toEqual(['malzeme']);
  // Geniş ekranda tablo yatay kayar; Logo sütunu görüntüde görünsün.
  await tablo.locator('.tc-logo-rozet').first().scrollIntoViewIfNeeded();
  await page.locator('.tc-tablo-kap').first().evaluate((k) => { k.scrollLeft = k.scrollWidth; });
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('katalog.png') });
  expect(ag.hatalar).toEqual([]);
});

// Örnek veride proje yoktur; liste boş kalmasın diye onaylı siparişe bağlı bir proje açılır (öteki testlerin sırasına dayanmaz).
async function projeAc(page: Page): Promise<void> {
  const id = await siparisAc(page);
  const s = await (await page.request.get(`${ADRES}/api/siparisler/${String(id)}`)).json() as { surum: number };
  const o = await page.request.post(`${ADRES}/api/siparisler/${String(id)}/onayla`, { headers: { 'istek-kimligi': randomUUID() }, data: { surum: s.surum } });
  expect(o.status(), await o.text()).toBe(200);
  const p = await page.request.post(`${ADRES}/api/projeler`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { kod: `ORN_LR.${randomUUID().slice(0, 8).toUpperCase()}`, ad: 'ORN Logo rozeti projesi', siparisId: id, baslangic: gun(-10), bitis: gun(30), sablonId: null },
  });
  expect(p.status(), await p.text()).toBe(200);
}

test('proje listesinde Logo sütunu', async ({ page, ag, ac }) => {
  await projeAc(page);
  const turler = await rozetleriYonlendir(page);
  await ac('/projeler');
  await expect(page.locator('.tc-logo-rozet').first()).toBeVisible();
  expect([...turler]).toEqual(['proje']);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('projeler.png') });
  expect(ag.hatalar).toEqual([]);
});

test('sipariş başlığında listedekiyle aynı Logo durumu ve listede Logo sütunu', async ({ page, ag, ac }) => {
  const id = await siparisAc(page);
  await rozetleriYonlendir(page);
  await ac(`/siparisler/${String(id)}`);
  await expect(page.getByText(BASLIK[durumOf('satis-siparisi', id).durum]!, { exact: true }).first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('siparis-baslik.png') });
  await ac('/siparisler');
  // 4867: telefonda sipariş karttır; Logo durumu kartta değil, siparişin başlığındadır.
  if (page.viewportSize()!.width >= 768) await expect(page.locator('.tc-logo-rozet').first()).toBeVisible();
  else await expect(page.locator('.tc-tablo-kap[data-kip="kart"] tbody tr[data-satir]').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('siparisler.png') });
  expect(ag.hatalar).toEqual([]);
});

// 3359 ek: carinin Logo hazırlığı başlıkta Logo rozetinin yanında; uzun başlıkta da sayfa taşmaz. Cevaplar yönlendirilir (Logo'ya istek yok).
test('sipariş başlığında cari Logo\'ya bağlı değilse "Logo cari yok" uyarısı', async ({ page, ag, ac }) => {
  const id = await siparisAc(page);
  await page.route('**/api/logo/belge-durumlari?*', (r) =>
    r.fulfill({ json: { durumlar: [{ id, durum: 'sirada', kayitNo: null, neden: null }] } }));
  const sorulan: string[] = [];
  await page.route('**/api/logo/cari-hazirligi?*', (r) => {
    sorulan.push(new URL(r.request().url()).searchParams.get('firma') ?? '');
    return r.fulfill({ json: { durum: 'cari-yok', neden: null } });
  });
  await ac(`/siparisler/${String(id)}`);
  await expect(page.getByText('Logo cari yok', { exact: true })).toBeVisible();
  expect(sorulan.length).toBeGreaterThan(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('siparis-cari-hazirligi.png') });
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

async function teklifAc(page: Page): Promise<number> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  const c = await page.request.post(`${ADRES}/api/siparisler/teklifler/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { firmaId: firma?.id, baslik: 'Ekran testi teklifi', satirlar: [{ malzemeNo: kart?.no, tanim: `Ekran testi ${randomUUID().slice(0, 8)}`, miktar: '40' }] },
  });
  expect(c.status(), await c.text()).toBe(200);
  return (await c.json() as { id: number }).id;
}

// 3359 ek: kullanıcının istediği asıl yer teklif başlığıdır; teklif Logo'da CRM satış müşterisi ister, bu yüzden burada "CRM yok" da yazılır.
for (const [durum, metin] of [['yok', 'CRM yok'], ['var', 'CRM']] as const) {
  test(`teklif başlığında carinin CRM durumu: ${metin}`, async ({ page, ag, ac }) => {
    const id = await teklifAc(page);
    await page.route('**/api/logo/belge-durumlari?*', (r) =>
      r.fulfill({ json: { durumlar: [{ id, durum: 'sirada', kayitNo: null, neden: null }] } }));
    await page.route('**/api/logo/cari-hazirligi?*', (r) => r.fulfill({ json: { durum, neden: null } }));
    await ac(`/siparisler/teklifler/${String(id)}`);
    await expect(page.getByText(metin, { exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`teklif-crm-${durum}.png`) });
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}

// 3359 ek, Test T1-T2: siparişte "CRM yok" yazılmaz (Logo siparişi CRM istemez); belge Logo'daysa iki başlıkta da hazırlık sorulmaz.
test('sipariş başlığında CRM yok yazılmaz; Logo\'daki sipariş ve teklifte cari hazırlığı sorulmaz', async ({ page, ag, ac }) => {
  const sid = await siparisAc(page);
  const tid = await teklifAc(page);
  let logoda = false;
  await page.route('**/api/logo/belge-durumlari?*', (r) => {
    const id = Number(new URL(r.request().url()).searchParams.get('id'));
    return r.fulfill({ json: { durumlar: [{ id, durum: logoda ? 'logoda' : 'sirada', kayitNo: logoda ? '4211' : null, neden: null }] } });
  });
  const sorulan: string[] = [];
  await page.route('**/api/logo/cari-hazirligi?*', (r) => {
    sorulan.push(r.request().url());
    return r.fulfill({ json: { durum: 'yok', neden: null } });
  });
  await ac(`/siparisler/${String(sid)}`);
  await expect(page.getByText('Logo: Sırada', { exact: true })).toBeVisible();
  await expect.poll(() => sorulan.length).toBeGreaterThan(0);
  await expect(page.getByText('CRM yok', { exact: true })).toHaveCount(0);
  logoda = true;
  sorulan.length = 0;
  for (const yol of [`/siparisler/${String(sid)}`, `/siparisler/teklifler/${String(tid)}`]) {
    await ac(yol);
    await expect(page.getByText('Logo\'da', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('CRM yok', { exact: true })).toHaveCount(0);
  }
  expect(sorulan, 'Logo\'daki belgede cari hazırlığı sorulmaz').toEqual([]);
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// 4153: satış teklifi gönderimi kapalıyken işaretlenen teklif listede ve başlıkta "Logo'ya gönderilmeyecek" der; başlıkta "Logo: " öneki
// yoktur ve carinin Logo hazırlığı (CRM) sorulmaz. Durum cevabı yönlendirilir.
test('işaretli teklif listede ve başlıkta "Logo\'ya gönderilmeyecek"; cari hazırlığı sorulmaz', async ({ page, ag, ac }) => {
  const id = await teklifAc(page);
  await page.route('**/api/logo/belge-durumlari?*', (r) => {
    const idler = (new URL(r.request().url()).searchParams.get('id') ?? '').split(',').filter(Boolean).map(Number);
    return r.fulfill({ json: { durumlar: idler.map((x) => ({
      id: x, durum: 'gonderilmeyecek', kayitNo: null, neden: 'Satış teklifi gönderimi kapalıyken işaretlendi; Logo\'ya gitmez.', elle: false,
    })) } });
  });
  const sorulan: string[] = [];
  await page.route('**/api/logo/cari-hazirligi?*', (r) => { sorulan.push(r.request().url()); return r.fulfill({ json: { durum: 'yok', neden: null } }); });
  await ac(`/siparisler/teklifler/${String(id)}`);
  await expect(page.getByText('Logo\'ya gönderilmeyecek', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Logo: Logo\'ya gönderilmeyecek', { exact: true })).toHaveCount(0);
  await expect(page.getByText('CRM yok', { exact: true })).toHaveCount(0);
  expect(sorulan, 'gönderilmeyecek teklifte cari hazırlığı sorulmaz').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('teklif-gonderilmeyecek-baslik.png') });
  await ac('/siparisler/teklifler');
  await expect(page.locator('.tc-logo-rozet', { hasText: 'Logo\'ya gönderilmeyecek' }).first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('teklifler-gonderilmeyecek.png') });
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// 5456: rozet tek parçadır: işaret, yazı ve ok aynı satırda, işaret ile yazı zeminin içinde durur ve hiçbiri ötekinin üstüne binmez.
// Katalog, malzeme sayfalarının bütün stillerini yükler; siparişlere sayfa yenilenmeden geçilir ki o stillerin öteki listelere sızması da görünsün.
async function rozetKusurlari(page: Page): Promise<string[]> {
  await expect(page.locator('.tc-logo-rozet .tc-ar-dugme').first()).toBeVisible();
  return page.locator('.tc-logo-rozet .tc-ar-dugme').evaluateAll((dugmeler) => dugmeler.flatMap((d) => {
    const rozet = d.querySelector('.tc-rozet')!;
    const yazi = document.createRange();
    yazi.selectNodeContents([...rozet.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!);
    const kutu = (o: { getBoundingClientRect: () => DOMRect }) => o.getBoundingClientRect();
    const [zemin, metin, ok, isaret] = [kutu(rozet), kutu(yazi), kutu(d.querySelector(':scope > svg')!), rozet.querySelector('svg')];
    const parcalar = [...(isaret ? [kutu(isaret)] : []), metin];
    const kusur = [
      ...(parcalar.some((k) => k.left < zemin.left - 1 || k.right > zemin.right + 1 || k.top < zemin.top - 1 || k.bottom > zemin.bottom + 1) ? ['zeminden taşıyor'] : []),
      ...(isaret && kutu(isaret).right > metin.left + 1 ? ['işaret yazının üstünde'] : []),
      ...(d.parentElement!.getBoundingClientRect().width > kutu(d).width + 1 ? ['kabı rozetten geniş'] : []),
      ...(ok.left < zemin.right - 1 || ok.top > zemin.bottom || ok.bottom < zemin.top ? ['ok rozetin yanında değil'] : []),
    ];
    return kusur.length === 0 ? [] : [`${rozet.textContent}: ${kusur.join(', ')}`];
  }));
}

test('malzeme kataloğunda Logo rozeti tek parçadır; katalogdan geçilen siparişlerde de öyle', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'telefonda katalog ve sipariş kartında Logo rozeti yok');
  // Listede tek sipariş varken de ölçülecek rozet olsun: iki durum da işaretli ve okludur. "Sırada"nın nedeni ve oku yoktur.
  await page.route('**/api/logo/belge-durumlari?*', (r) => {
    const idler = (new URL(r.request().url()).searchParams.get('id') ?? '').split(',').filter(Boolean).map(Number);
    return r.fulfill({ json: { durumlar: idler.map((id) => ({ id, ...TEMEL[id % 2]! })) } });
  });
  await siparisAc(page);
  // Sütun kişinin daralttığı genişlikte: rozet ancak kabı onu sıkıştırınca bozulur, geniş sütunda görünmez.
  await page.addInitScript(() => {
    localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', '[]');
    localStorage.setItem('tmi:tablo:duzen:malzeme-katalogu', JSON.stringify({ sira: [], genislik: { logo: 220 }, sabit: {} }));
  });
  await ac('/malzemeler');
  expect(await rozetKusurlari(page)).toEqual([]);
  await page.evaluate(() => { history.pushState(null, '', '/siparisler'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page).toHaveURL(/\/siparisler/);
  expect(await rozetKusurlari(page)).toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
