import { expect, isAdimi, kontrolKutusu, kontroluOnayla, malzemeAc, malzemeKapat, test, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4564 a, 5114: Malzeme görünümünün başında iki tüp, Giren (Elde, Gelecek) ve Çıkan (Edildi, Bekliyor); teslim alma ve teslim etme iş
// akışındadır. Adlar her düzende tam görünür, kesilmez; yazı tüpten taşmaz, sayfa yatay taşmaz; sayı paneli ve tuşlar ekranda kalır.
// Paket, adım durumu ve sepet sayıları tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = (isEmriId: number, op: string) => ({
  id: `ekran-tup-${String(isEmriId)}`, no: 'UE-ORN-TUP', opType: 'cnc', st: {}, partNo: 'ORN-PRC-1', part: 'ORN gövde', rev: 'A', op,
  machine: 'ORN-TORNA-1', mc: 'ORN-CNC-02', target: 15, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [],
  primary: null, plan: [], steps: [], tmi: { emirId: 9903, isEmriId, opNo: 10 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
});

const sepetSatiri = (malzemeId: number, kod: string, miktar: string) => ({
  malzemeId, kod, ad: null, partiId: null, partiEtiketi: null, statuId: null, miktar, yolda: '0', uretimEmriId: 9903, getiren: null, gelis: null,
  koken: 'uretim', sonraki: null, sonrakiYok: 'son-adim',
});
async function kur(page: Page, malzemeli: boolean): Promise<void> {
  // Sahte iş belgesi önizleme veritabanına yazılmaz: sonuç ve kayıt yazıları yakalanır (test kendi yakalayıcısını sonra kurar).
  await page.route('**/api/arkon/belgeler/results/*/yaz', (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: Date.now() } }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 0, reddedilen: [], uyarilar: [] } }));
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [
    { kimlik: 'ekran-tup-99200', surum: 1, govde: paket(99200, 'Op 10 · Tornalama') },
  ] } }));
  await page.route('**/api/adimli-emirler/9903/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9903, adimlar: [
    { isEmriId: 99200, opNo: 10, ad: 'Tornalama', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] },
  ] } }));
  await page.route('**/api/adimli-emirler/9903/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9903*', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/uretim-emirleri/9903/is-emirleri/*/sartnameler', (r) => r.fulfill({ json: { isEmriId: 0, sartnameler: [] } }));
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', (r) => r.fulfill({ json: { isler: malzemeli ? [{
    uretimEmriId: 9903, emirNo: 'UE-ORN-TUP', opNo: 10, adimAd: 'Tornalama', calisiyor: true, kalanAdet: 15,
    malzemeler: [{ malzemeId: 7, kod: 'ORN-CUBUK-40', ad: null, birim: 'm', birAdet: '0.400', gereken: '6.000', istasyonda: '4.000', eksik: false, yerler: [], istek: null, tasinan: false }],
  }] : [] } }));
  // Parça (ürün kodu ORN-PRC-1) adet sayılır; metre birimli çubuk satırı tüpe katılmaz (3742-2).
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: {
    // 4637 D4: satırlar sözleşmedeki tam biçimde; uzun genişte bekleyen malzeme satırları da çizilir.
    gelen: { bekleyen: [
      { ...sepetSatiri(8, 'ORN-PRC-1', '6'), kaynak: { id: 2, kod: 'ORN-TESTERE-1', ad: 'ORN Testere' } },
      { ...sepetSatiri(7, 'ORN-CUBUK-40', '2.5'), kaynak: { id: 2, kod: 'ORN-TESTERE-1', ad: 'ORN Testere' } },
    ], yolda: [] },
    cikan: [sepetSatiri(8, 'ORN-PRC-1', '4'), sepetSatiri(7, 'ORN-CUBUK-40', '1.2')],
    edilen: [{ malzemeId: 8, kod: 'ORN-PRC-1', miktar: '3' }, { malzemeId: 7, kod: 'ORN-CUBUK-40', miktar: '0.5' }],
  } }));
}

// Terminal işin son durumunu gecikmeli yazar ve bekleyeni sayfa kapanırken (pagehide) gönderir; kapanışta yakalayıcılar kalkmış olur
// ve yazı önizleme veritabanına gider. Sayım değiştiren test bitmeden bekleyen yazıyı yakalayıcılar yerindeyken gönderir.
async function bekleyeniGonder(page: Page): Promise<void> {
  // Bekleyen yazı yoksa istek de olmaz; o zaman sızacak bir şey yoktur.
  const yazi = page.waitForRequest('**/api/arkon/belgeler/results/*/yaz', { timeout: 3_000 }).catch(() => null);
  await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); });
  await yazi;
}

// Terminalde iş çalışıyor (adım üretimde, sonuç belgesi running); sayım düzeltme ve duruş testleri bunun üstüne kurulur.
async function isCalisiyor(page: Page, iyi: number, durum: 'running' | 'stopped' = 'running'): Promise<void> {
  await page.route('**/api/adimli-emirler/9903/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9903, adimlar: [
    { isEmriId: 99200, opNo: 10, ad: 'Tornalama', statu: 'uretimde', elle: false, yuzde: 10, nedenler: [], tedarik: [] },
  ] } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: 'ekran-tup-99200', surum: 1,
    govde: { id: 'ekran-tup-99200', no: 'UE-ORN-TUP', state: durum, good: iyi, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }));
}

type Kutu = { x: number; y: number; width: number; height: number };
const kesisir = (a: Kutu, b: Kutu) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

// Panelin ve tüplerin içindeki her yazı öğesi kutusunun sınırında kalır ve kendi içinde kesilmez (4052 a).
async function yaziTasmasi(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const hatalar: string[] = [];
    for (const kutu of document.querySelectorAll<HTMLElement>('.tc-ie-sayac, .tc-sp-giden')) {
      const k = kutu.getBoundingClientRect();
      for (const y of kutu.querySelectorAll<HTMLElement>('p, p > span, b, small')) {
        const r = y.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.left < k.left - 1 || r.right > k.right + 1 || r.top < k.top - 1 || r.bottom > k.bottom + 1 || y.scrollWidth > y.clientWidth + 1) hatalar.push(y.textContent ?? '');
      }
    }
    return hatalar;
  });
}

// Panel, tüpler ve iş akışı: hiçbir köşesi başka öğenin (tuşlar, üstteki iş satırı, alttaki çubuk) altında kalmaz (4052 a).
// kaydirma false: sayfa kaydırılmadan bakılır (alçak pencerede sol sütun sığar); tuşlar da sayılır. Malzeme pencerede açılınca panel
// perdenin ardındadır; o zaman yalnız tüplere bakılır.
async function ortulme(page: Page, kaydirma = true, yalniz?: string): Promise<string[]> {
  const hatalar: string[] = [];
  const secici = kaydirma ? '.tc-ie-sayac, .tc-sp-giden' : '.tc-ie-sayac, .tc-akis button, .tc-ie-eylemler button';
  for (const kutu of await page.locator(yalniz ?? secici).all()) {
    if (kaydirma) await kutu.evaluate((el) => { el.scrollIntoView({ block: 'center', inline: 'nearest' }); });
    hatalar.push(...await kutu.evaluate((el) => {
      const r = el.getBoundingClientRect();
      // Köşe yuvarlağının dışında kalmamak için noktalar kenardan içeride alınır.
      const p = 12;
      const noktalar: [number, number][] = [[r.left + p, r.top + p], [r.right - p, r.top + p], [r.left + p, r.bottom - p], [r.right - p, r.bottom - p], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]];
      return noktalar.filter(([x, y]) => { const ust = document.elementFromPoint(x, y); return !ust || !el.contains(ust); })
        .map(([x, y]) => `${el.className} (${String(Math.round(x))},${String(Math.round(y))}) üstünde: ${document.elementFromPoint(x, y)?.className ?? 'yok'}`);
    }));
  }
  return hatalar;
}

async function olc(page: Page, malzemeli = true): Promise<void> {
  // Teslim al: istasyondaki çubuk 4 m, işe 6 m gerekir; eksiği kendi satırındadır. Teslim et: adet birimli satırlardan 3 gitti, 4 burada.
  const malzeme = page.locator('.tc-ay1-malzeme').filter({ visible: true });
  const tasma = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await isAdimi(page, 'al').click({ timeout: 15_000 });
  if (malzemeli) await expect(malzeme.getByRole('list', { name: 'İşin malzemesi' })).toContainText(/burada 4 \/ 6 m.*2.*Eksik/s, { timeout: 15_000 });
  else await expect(malzeme.getByText('Bu işin bu istasyonda malzeme girdisi yok.')).toBeVisible({ timeout: 15_000 });
  await expect(malzeme.locator('.tc-sp-giden')).toHaveCount(0);
  expect(await tasma()).toBeLessThanOrEqual(0);
  await malzemeKapat(page);
  await malzemeAc(page);
  const giden = malzeme.locator('.tc-sp-giden');
  await expect(giden.locator('p')).toHaveText(/Gitti\s*3\s*Burada\s*4/, { timeout: 15_000 });
  await expect(malzeme.getByRole('list', { name: 'İşin malzemesi' })).toHaveCount(0);
  expect(await yaziTasmasi(page), 'yazı özetinden taşıyor').toEqual([]);
  expect(await ortulme(page, true, '.tc-sp-giden'), 'özet başka öğenin altında').toEqual([]);
  expect(await tasma()).toBeLessThanOrEqual(0);
  await malzemeKapat(page);
  for (const id of ['al', 'et'] as const) expect((await isAdimi(page, id).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await yaziTasmasi(page), 'yazı panelden taşıyor').toEqual([]);
  expect(await ortulme(page), 'panel başka öğenin altında').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test.describe('malzeme tüpleri ve sayı paneli', () => {
  test.use({ hesap: 'ornek.operator1' });

  for (const malzemeli of [true, false]) {
    test(`Teslim al ve Teslim et sayıları okunur, sayı paneli ve iş akışı örtülmez (${malzemeli ? 'malzemeli' : 'malzemesiz'})`, async ({ page, ag, ac }, bilgi) => {
      await kur(page, malzemeli);
      await ac('/uretim-terminali');
      await olc(page, malzemeli);
      expect(ag.hatalar).toEqual([]);
    });
  }

  // Düzeltme tuşlu sayaçta (yönetici) 1600x1000: tüp yazıları görünür, birbirine binmez.
  test.describe('düzeltme tuşlarıyla', () => {
    test.use({ hesap: 'ornek.yonetici' });
    test('1600x1000: giden özeti ve etiket satırı birbirine binmez', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
      await kur(page, true);
      await ac('/uretim-terminali');
      await olc(page);
      const yazilar = await (await malzemeAc(page)).locator('.tc-sp-giden > *:visible').evaluateAll(
        (l) => l.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, t: e.textContent }; }),
      );
      for (const [i, a] of yazilar.entries()) for (const b of yazilar.slice(i + 1)) expect(kesisir(a, b), `${a.t ?? ''} / ${b.t ?? ''} biniyor`).toBe(false);
    });
  });

  // 4052 a: dizüstü boyunda ve %130 yazıda sol sütun kaydırmadan sığar; panel, sayım tuşları ve iş akışı birbirine binmez.
  for (const [en, boy, buyuk, hesap] of [[1280, 800, false, 'ornek.operator1'], [1366, 768, false, 'ornek.operator1'], [1280, 720, false, 'ornek.operator1'], [1280, 800, true, 'ornek.operator1'], [1280, 900, true, 'ornek.operator1'], [1366, 768, true, 'ornek.operator1'], [1280, 720, true, 'ornek.operator1'], [1366, 657, false, 'ornek.operator1'], [1366, 657, false, 'ornek.yonetici'], [1366, 768, false, 'ornek.yonetici']] as const) {
    test.describe(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''} ${hesap}`, () => {
      test.use({ hesap });
      test('sayaç sütunu sığar, kutu düğmeye binmez', async ({ page, ac }, bilgi) => {
        test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
        await page.setViewportSize({ width: en, height: boy });
        if (hesap === 'ornek.yonetici') await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
        // %130 yazı kullanıcı ayarı gibi ilk çizimden önce gelir; sonradan eklenen stil düzeni ilk boyuta göre bırakabilir.
        if (buyuk) {
          await yazi130(page);
        }
        await kur(page, true);
        await ac('/uretim-terminali');
        await olc(page);
        await page.evaluate(() => { for (const e of document.querySelectorAll('*')) if (e.scrollTop) e.scrollTop = 0; window.scrollTo(0, 0); });
        expect(await yaziTasmasi(page), 'yazı kutusundan taşıyor').toEqual([]);
        expect(await ortulme(page, false), 'kaydırmadan görünmüyor ya da başka öğenin altında').toEqual([]);
        // İçerik sayacın kutusundan taşmaz (ortalanmış taşma üstteki Şimdi satırına ve alttaki düğmelere biner).
        const tasan = await page.evaluate(() => {
          const s = document.querySelector('.tc-ie-sayac')!.getBoundingClientRect();
          return [...document.querySelectorAll('.tc-ie-sayac-ic, .tc-ie-sayac-ic > *')].map((e) => ({ ad: String(e.className), r: e.getBoundingClientRect() }))
            .filter(({ r }) => r.height > 0 && (r.top < s.top - 1 || r.bottom > s.bottom + 1)).map(({ ad, r }) => `${ad} ${String(Math.round(r.top))}-${String(Math.round(r.bottom))} / ${String(Math.round(s.top))}-${String(Math.round(s.bottom))}`);
        });
        expect(tasan, 'sayaç kutusundan taşıyor').toEqual([]);
      });
    });
  }

  // 4052 a: %130 yazıda da panel ve kutu yazıları kutusunda kalır; her düzende (1280, 768, 360).
  test('%130 yazıda kutu adları, sayılar ve düğmeler okunur, taşmaz', async ({ page, ac }) => {
    await yazi130(page);
    await kur(page, true);
    await ac('/uretim-terminali');
    await olc(page);
  });

  // 4294 D3 (M14): bekleyen işte İyi +1 ve Hatalı yoktur (tek tuş); ileti alt bölgedeki eylem düğmelerinin hiçbirini örtmez.
  test('telefonda ileti alt bölgedeki eylem düğmelerini örtmez', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
    await kur(page, true);
    await ac('/uretim-terminali');
    const eylemler = page.getByRole('group', { name: 'İş eylemleri' });
    await expect(eylemler.getByRole('button', { name: /İşi Başlat/ })).toBeVisible({ timeout: 15_000 });
    // Bildirim kutusunun yerini ortak bildirim stili verir; içerik uzun bir iletiyle doldurulur.
    await page.evaluate(() => {
      let k = document.querySelector('.tc-bildirimler');
      if (k === null) { k = document.createElement('div'); k.className = 'tc-bildirimler'; document.body.appendChild(k); }
      k.innerHTML = '<div class="tc-bildirim tc-bildirim-tamam" role="status"><span class="tc-bildirim-mesaj">Sayım kartı P1 → P2 · UE-ORN-TUP zaten başlamıştı; ileti uzun olursa üç satırda kesilir ve alttaki düğmeleri örtmez</span></div>';
    });
    const ileti = await page.locator('.tc-bildirim').first().boundingBox();
    expect(ileti).not.toBeNull();
    const dugmeler = await eylemler.getByRole('button').all();
    expect(dugmeler.length).toBeGreaterThan(0);
    for (const dg of dugmeler) {
      const d = await dg.boundingBox();
      expect(ileti !== null && d !== null && kesisir(ileti, d), `ileti ${await dg.getAttribute('aria-label') ?? await dg.textContent() ?? ''} düğmesini örtüyor`).toBe(false);
    }
  });
});

// 4399 (kullanıcı 11.12 "tüpler kapanmasın", tur 3 a): tezgâh şeridi gelince sayım tuşları ve iş akışı yerinde kalır: kapanmaz,
// küçülmez, ekran dışına itilmez; şerit her düzende tek satırdır (en çok 64 px). Şerit cevabı tarayıcıda uydurulur (ORN- sentetik).
const SERIT = {
  esli: true, cihazAdi: 'ORN-T01', durum: 'calisiyor', program: 'ORN-P-1-OP10.H', alarm: null, tezgah: 15, terminal: 12, fark: 3, durumSn: 754, okunduSn: 2,
  eski: false, sonCevrimSn: 92, isEmriId: 99200, yazilabilir: true, dusulebilir: false, durus: null,
};
// 4399 N düş: terminal tezgâhtan 3 fazla saymış (tezgâh 12, terminal 15).
const FAZLA = { ...SERIT, tezgah: 12, terminal: 15, fark: -3, yazilabilir: false, dusulebilir: true };
// 4398: tezgâh 5 dk'dan uzun duruyor, alarm iletisiyle; terminal nedeni sorar.
const DURAN = { ...SERIT, durum: 'bekliyor', durumSn: 312, fark: 0, yazilabilir: false, durus: { sn: 312, alarmli: true, basladi: '2026-04-10T09:00:00.000Z' } };
type Cesit = 'olagan' | 'alarm' | 'fazla' | 'durus' | 'surdur';
// 4398 D2: terminal durmuş, tezgâh 95 sn'dir çalışıyor.
const CALISIYOR = { ...SERIT, fark: 0, yazilabilir: false, durumSn: 95 };
type Yer = { ad: string; x: number; y: number; width: number; height: number };
async function yerler(page: Page): Promise<Yer[]> {
  return page.getByRole('region', { name: 'Üretim Terminali' }).locator('.tc-akis button, .tc-ie-eylemler button').evaluateAll(
    (l) => l.map((e) => { const r = e.getBoundingClientRect(); return { ad: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30), x: r.x, y: r.y, width: r.width, height: r.height }; }),
  );
}
function seritDuzeniTesti(cesit: Cesit, buyuk: boolean, amir = false): void {
  const kim = amir ? 'amir' : 'operatör';
  const ad = cesit === 'alarm' ? ' (alarm metniyle)' : cesit === 'fazla' ? ` (terminal fazla, ${kim})` : cesit === 'durus' ? ` (duruş sorusu, ${kim})` : cesit === 'surdur' ? ` (Sürdür önerisi, ${kim})` : '';
  test(`şerit tek satır; iş akışı ve tuşlar kapanmaz, küçülmez, ekranda kalır${ad}${buyuk ? ' %130 yazı' : ''}`, async ({ page, ac }, bilgi) => {
    // %130 yazıda telefon en dar hâldir (Arayüz g1); öteki genişlikler %130'u tüp testlerinde taşır.
    test.skip(buyuk && bilgi.project.name !== 'g360', 'telefon %130');
    // N düş resimleri Arayüz'ün istediği ölçülerde: 1280x800 ve 360 (%130 dahil).
    test.skip((cesit === 'fazla' || cesit === 'durus' || cesit === 'surdur') && bilgi.project.name === 'g768', 'N düş ve duruş sorusu 1280 ve 360');
    const alarmli = cesit === 'alarm';
    if (buyuk) await yazi130(page);
    // Amir hesabı istasyona bağlı tablette çalışır (yoksa istasyon seçimi açılır).
    if (amir) await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    // 4491 a: operatör varsayılan matriste düzeltme yetkilidir; "operatör" hâli düzeltme yetkisi kapatılmış rolü ("Amir düzeltir") gösterir.
    if (!amir) {
      await page.route(/\/api\/arkon\/belgeler\/kv\/perms(\?.*)?$/, async (r) => {
        const y = await r.fetch();
        const j = await y.json() as { belge: { govde: { v: Record<string, string[]> } } | null };
        if (j.belge) j.belge.govde.v['operator'] = (j.belge.govde.v['operator'] ?? []).filter((k) => k !== 'prod.fix');
        await r.fulfill({ response: y, json: j });
      });
    }
    await kur(page, true);
    // Duruş sorusu çalışan işte sorulur: adım üretimde, terminalde iş çalışıyor.
    if (cesit === 'durus') await isCalisiyor(page, 15);
    if (cesit === 'surdur') await isCalisiyor(page, 15, 'stopped');
    let cevap: object = { ...SERIT, esli: false, cihazAdi: null };
    await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: cevap }));
    await ac('/uretim-terminali');
    await olc(page);
    const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
    await expect(terminal.locator('section[aria-label="Tezgâh"]')).toHaveCount(0);
    const once = await yerler(page);
    expect(once.length).toBeGreaterThanOrEqual(3);
    cevap = alarmli ? { ...SERIT, fark: 0, alarm: 'ORN-ILETI 1 İş mili soğutma basıncı düşük, kontrol edin' } : cesit === 'fazla' ? FAZLA : cesit === 'durus' ? DURAN : cesit === 'surdur' ? CALISIYOR : SERIT;
    await page.reload();
    const serit = terminal.locator('section[aria-label="Tezgâh"]');
    await expect(serit).toBeVisible({ timeout: 15_000 });
    if (cesit === 'olagan') await expect(serit.getByRole('button', { name: '3 iyi yaz' })).toBeVisible();
    if (cesit === 'surdur') {
      await expect(serit).toContainText('Tezgâh çalışıyor');
      await expect(serit.getByRole('button', { name: 'Sürdür' })).toBeVisible();
    }
    if (cesit === 'durus') {
      await expect(serit).toContainText('Duruş 5 dk · Neden');
      await expect(serit.getByRole('button', { name: 'Onayla' })).toBeVisible();
      await expect(serit.getByRole('button', { name: 'Neden değiştir' })).toBeVisible();
    }
    if (cesit === 'fazla') {
      await expect(serit).toContainText('3 fazla');
      if (amir) await expect(serit.getByRole('button', { name: '3 düş' })).toBeVisible();
      else {
        await expect(serit).toContainText('Amir düzeltir');
        await expect(serit.getByRole('button')).toHaveCount(0);
      }
    }
    await olc(page);
    const kutu = await serit.boundingBox();
    // 4696: telefonda şerit sayfanın sonundadır, uzun alarm alt satıra iner ve hiçbir şeyi itmez.
    if (bilgi.project.name !== 'g360') expect(kutu?.height ?? 99, 'şerit tek satır değil').toBeLessThanOrEqual(64);
    const sonra = await yerler(page);
    const boy = page.viewportSize()!.height;
    expect(sonra.map((y) => y.ad)).toEqual(once.map((y) => y.ad));
    for (const [i, y] of sonra.entries()) {
      const o = once[i]!;
      expect(Math.abs(y.width - o.width), `${y.ad} daraldı`).toBeLessThanOrEqual(1);
      expect(Math.abs(y.height - o.height), `${y.ad} küçüldü`).toBeLessThanOrEqual(1);
      // İlk ekranda görünen kutu ve tuş şerit gelince ekran dışına itilmez.
      if (o.y + o.height <= boy) expect(y.y + y.height, `${y.ad} ekran dışına itildi`).toBeLessThanOrEqual(boy + 1);
    }
    // Şerit yazısı kendi satırında kalır, taşmaz.
    const tasan = await serit.evaluate((s) => {
      const k = s.getBoundingClientRect();
      return [...s.querySelectorAll<HTMLElement>('b, small, button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > k.right + 1 || r.bottom > k.bottom + 1); }).map((e) => e.textContent);
    });
    expect(tasan, 'şerit yazısı taşıyor').toEqual([]);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    const ek = cesit === 'olagan' ? '' : cesit === 'alarm' ? '-alarm' : `-${cesit}-${amir ? 'amir' : 'operator'}`;
    if (klasor) await page.screenshot({ path: `${klasor}/tezgah-seridi${ek}${buyuk ? '-130' : ''}-${bilgi.project.name}.png` });
  });
}
// 4491 D2: 1280x720 %130 yazıda çalışan iş ve tezgâh şeridiyle sayaç en alçaktır: sayı paneli ve tuşlar sayacın kutusunda
// kalır, şeride binmez; sayı yüzde satırının altına girmez. Sütun kayar (Durdur alt kenarda).
for (const [hesap, duzeltmesiz] of [['ornek.operator1', false], ['ornek.operator1', true], ['ornek.yonetici', false]] as const) {
  test.describe(`1280x720 %130 tezgâh şeridiyle sayaç (4491 D2) ${hesap}${duzeltmesiz ? ' düzeltmesiz' : ''}`, () => {
    test.use({ hesap });
    test('sayaç içeriği kutusunda, şeride binmez', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: 1280, height: 720 });
      await yazi130(page);
      if (hesap === 'ornek.yonetici') await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
      if (duzeltmesiz) {
        await page.route(/\/api\/arkon\/belgeler\/kv\/perms(\?.*)?$/, async (r) => {
          const y = await r.fetch();
          const j = await y.json() as { belge: { govde: { v: Record<string, string[]> } } | null };
          if (j.belge) j.belge.govde.v['operator'] = (j.belge.govde.v['operator'] ?? []).filter((k) => k !== 'prod.fix');
          await r.fulfill({ response: y, json: j });
        });
      }
      await kur(page, true);
      await isCalisiyor(page, 15);
      await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: { ...SERIT, tezgah: 12, terminal: 15, fark: -3, yazilabilir: false, dusulebilir: true } }));
      await ac('/uretim-terminali');
      const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
      await expect(terminal.locator('section[aria-label="Tezgâh"]')).toBeVisible({ timeout: 15_000 });
      await expect(terminal.locator('.tc-ie-sayi > b').first()).toHaveText('15');
      await page.evaluate(() => { for (const e of document.querySelectorAll('*')) if (e.scrollTop) e.scrollTop = 0; });
      const olcum = await page.evaluate(() => {
        const kutu = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        const sayac = kutu('.tc-ie-sayac'), serit = kutu('section[aria-label="Tezgâh"]');
        const tasan = [...document.querySelectorAll('.tc-ie-sayac-ic, .tc-ie-sayac-ic > *')].map((e) => ({ ad: String(e.className), r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.height > 0 && (r.top < sayac.top - 1 || r.bottom > sayac.bottom + 1 || (r.top < serit.bottom - 1 && r.bottom > serit.top + 1))).map(({ ad }) => ad);
        const sayi = kutu('.tc-ie-sayi > b'), yuzde = kutu('.tc-ie-olculer');
        return { tasan, sayiAltta: sayi.right > yuzde.left + 1 && sayi.bottom > yuzde.top + 1 && sayi.top < yuzde.bottom - 1 };
      });
      expect(olcum.tasan, 'sayaç kutusundan taşıyor ya da şeride biniyor').toEqual([]);
      expect(olcum.sayiAltta, 'sayı yüzde satırının altına giriyor').toBe(false);
      // Büyük tuş, Hatalı ve Durdur düzeltme yetkisi olsun olmasın ilk ekranda, iş akışının üstündedir.
      const akis = (await terminal.locator('.tc-akis').first().boundingBox())!;
      for (const ad of [/^Hedef doldu, işi bitir/, /^Hatalı/, /^Durdur$/]) {
        const r = (await terminal.getByRole('button', { name: ad }).first().boundingBox())!;
        expect(r.y + r.height <= akis.y + 1, `${String(ad)} ilk ekranda değil`).toBe(true);
      }
      // 4695: hedef dolunca İyi +1'in yerine gelen tuşun yazıları alçak pencerede tuşun dışına çıkmaz.
      const cikan = await terminal.getByRole('button', { name: /^Hedef doldu, işi bitir/ }).first().evaluate((tus) => {
        const k = tus.getBoundingClientRect();
        return [...tus.querySelectorAll('.tc-orb-yuz, .tc-orb-etiket, .tc-orb-ipucu')].map((e) => ({ ad: String(e.getAttribute('class')), r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.height > 0 && (r.top < k.top - 1 || r.bottom > k.bottom + 1 || r.left < k.left - 1 || r.right > k.right + 1)).map(({ ad }) => ad);
      });
      expect(cikan, 'tuşun yazısı tuştan taşıyor').toEqual([]);
      const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
      if (klasor) await page.screenshot({ path: `${klasor}/d2-1280x720-130-${hesap}${duzeltmesiz ? '-duzeltmesiz' : ''}.png` });
    });
  });
}
test.describe('tezgâh şeridi (4399)', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const cesit of ['olagan', 'alarm', 'fazla', 'durus', 'surdur'] as const) for (const buyuk of [false, true]) seritDuzeniTesti(cesit, buyuk);
  test.describe('amir (prod.fix)', () => {
    test.use({ hesap: 'ornek.yonetici' });
    for (const cesit of ['fazla', 'durus'] as const) for (const buyuk of [false, true]) seritDuzeniTesti(cesit, buyuk, true);
  });

  // Test 7: "N iyi yaz" Üretim Terminali'nin toplu girişidir: emre N sağlam, hurda yok; büyük sayaç N artar. Yazı sunucuya gitmez (yakalanır).
  test('"3 iyi yaz" toplu girişle 3 sağlam yazar, hurda yazmaz; düğme kalkar', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'düzenden bağımsız');
    // Sayım yalnız istasyon tabletinde yazılır (istasyon seçili).
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    await kur(page, true);
    await page.route('**/api/adimli-emirler/9903/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9903, adimlar: [
      { isEmriId: 99200, opNo: 10, ad: 'Tornalama', statu: 'uretimde', elle: false, yuzde: 10, nedenler: [], tedarik: [] },
    ] } }));
    await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: 'ekran-tup-99200', surum: 1,
      govde: { id: 'ekran-tup-99200', no: 'UE-ORN-TUP', state: 'running', good: 12, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }));
    const yazilar: unknown[] = [];
    await page.route('**/api/arkon/kayitlar/counts/ekle', async (r) => {
      yazilar.push(...(r.request().postDataJSON() as { satirlar: unknown[] }).satirlar);
      return r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } });
    });
    await page.route('**/api/arkon/belgeler/results/*/yaz', (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: Date.now() } }));
    await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: { ...SERIT, terminal: 12 + yazilar.length * 3, fark: yazilar.length === 0 ? 3 : 0 } }));
    await ac('/uretim-terminali');
    const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
    const sayi = terminal.locator('.tc-ie-sayi > b').first();
    await expect(sayi).toHaveText('12', { timeout: 15_000 });
    await terminal.getByRole('button', { name: '3 iyi yaz' }).click();
    await expect(sayi).toHaveText('15');
    await expect.poll(() => yazilar.length, { timeout: 10_000 }).toBe(1);
    expect(yazilar[0]).toMatchObject({ kind: 'good', delta: 3, toplu: true, pkgId: 'ekran-tup-99200' });
    await expect(terminal.getByRole('button', { name: /iyi yaz$/ })).toHaveCount(0);
    expect(yazilar.some((y) => (y as { kind?: string }).kind === 'scrap')).toBe(false);
    await bekleyeniGonder(page);
  });

  // N düş (kart a, 11.12 15:22Z): terminal fazla saymışsa amir "3 düş" ile terminalin İyi −N düzeltmesini yazar; Geri al terminalindir.
  test.describe('amir N düş', () => {
    test.use({ hesap: 'ornek.yonetici' });
    async function dusKur(page: Page, ac: (yol: string) => Promise<void>, iyi: number) {
      await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
      await kur(page, true);
      await isCalisiyor(page, iyi);
      const yazilar: { kind?: string; delta?: number; toplu?: boolean }[] = [];
      await page.route('**/api/arkon/kayitlar/counts/ekle', async (r) => {
        yazilar.push(...(r.request().postDataJSON() as { satirlar: typeof yazilar }).satirlar);
        return r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } });
      });
      await page.route('**/api/arkon/belgeler/results/*/yaz', (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: Date.now() } }));
      // Sunucuda terminal 15, tezgâh 12; sunucu sayısı ulaşan düzeltmelerle değişir (yerel sayı bundan geride olabilir).
      await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => {
        const terminal = 15 + yazilar.reduce((t, y) => t + (y.kind === 'good' ? y.delta ?? 0 : 0), 0);
        return r.fulfill({ json: { ...FAZLA, tezgah: 12, terminal, fark: 12 - terminal, dusulebilir: 12 - terminal < 0 } });
      });
      await ac('/uretim-terminali');
      const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
      const sayi = terminal.locator('.tc-ie-sayi > b').first();
      await expect(sayi).toHaveText(String(iyi), { timeout: 15_000 });
      return { yazilar, terminal, sayi };
    }
    test('"3 düş" iyi sayıyı 3 düşürür (düzeltme kaydı −3, toplu değil); Geri al sayıyı ve düğmeyi geri getirir', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'düzenden bağımsız');
      const { yazilar, terminal, sayi } = await dusKur(page, ac, 15);
      await terminal.getByRole('button', { name: '3 düş' }).click();
      await expect(sayi).toHaveText('12');
      await expect.poll(() => yazilar.length, { timeout: 10_000 }).toBe(1);
      expect(yazilar[0]).toMatchObject({ kind: 'good', delta: -3, pkgId: 'ekran-tup-99200' });
      expect(yazilar[0]?.toplu).toBeUndefined();
      await expect(terminal.getByRole('button', { name: /düş$/ })).toHaveCount(0);
      // 4637 D5: Geri al genişte tuş sütununda, darda yüzen karttadır; ikisi aynı eylemdir.
      await page.getByRole('button', { name: 'Geri al' }).first().click();
      await expect(sayi).toHaveText('15');
      await expect.poll(() => yazilar.length, { timeout: 10_000 }).toBe(2);
      expect(yazilar[1]).toMatchObject({ kind: 'good', delta: 3 });
      await expect(terminal.getByRole('button', { name: '3 düş' })).toBeVisible({ timeout: 15_000 });
      await bekleyeniGonder(page);
    });
    // Test tur D3 1: terminalin iyi sayısı N'den azsa (yerel sayı sunucudan geride) sayı eksiye inmez, kayıt gitmez, neden söylenir.
    test('terminalde N\'den az iyi parça varken "3 düş" sayıyı değiştirmez, kayıt yazmaz', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'düzenden bağımsız');
      const { yazilar, terminal, sayi } = await dusKur(page, ac, 2);
      await terminal.getByRole('button', { name: '3 düş' }).click();
      await expect(page.getByText('Terminalde 2 iyi parça var · 3 düşülemez')).toBeVisible();
      await expect(sayi).toHaveText('2');
      await expect(terminal.getByRole('button', { name: '3 düş', exact: true })).toBeVisible();
      expect(yazilar).toEqual([]);
    });
  });

  // 4398: tezgâh durunca şeritte "Neden: <önerilen>? Onayla": terminal bugünkü duruş yoluyla durur (events, nedenli, kişiyle sunucuda);
  // soru terminalin hâliyle kalkar, Geri al ile döner.
  test('"Onayla" önerilen nedenle terminali durdurur (duruş kaydı D-02); Geri al soruyu geri getirir', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'düzenden bağımsız');
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    await kur(page, true);
    await isCalisiyor(page, 12);
    const olaylar: { state?: string; reason?: string | null }[] = [];
    await page.route('**/api/arkon/kayitlar/events/ekle', async (r) => {
      olaylar.push(...(r.request().postDataJSON() as { satirlar: typeof olaylar }).satirlar);
      return r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } });
    });
    await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: DURAN }));
    await ac('/uretim-terminali');
    const serit = page.getByRole('region', { name: 'Üretim Terminali' }).locator('section[aria-label="Tezgâh"]');
    await expect(serit).toContainText('Duruş 5 dk · Neden', { timeout: 15_000 });
    await expect(serit.locator('.tc-tz-metin > b')).toHaveText(/\?$/);
    await serit.getByRole('button', { name: 'Onayla' }).click();
    await expect(serit.getByRole('button', { name: 'Onayla' })).toHaveCount(0);
    await expect.poll(() => olaylar.find((x) => x.state === 'stopped'), { timeout: 10_000 }).toMatchObject({ state: 'stopped', reason: 'D-02' });
    // 4637 D5: Geri al genişte tuş sütununda, darda yüzen karttadır; ikisi aynı eylemdir.
    await page.getByRole('button', { name: 'Geri al' }).first().click();
    await expect(serit.getByRole('button', { name: 'Onayla' })).toBeVisible();
    await bekleyeniGonder(page);
  });

  // 4398 D2: duruş sorusu 15 dk cevapsız kalınca istasyon tabletinden bir kez vardiya amiri çağrılır; sayfa yenilense de aynı duruş
  // için ikinci çağrı açılmaz.
  test('15 dk cevapsız duruşta bir kez amir çağrısı; yenilemede tekrar yok', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'düzenden bağımsız');
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    await kur(page, true);
    await isCalisiyor(page, 12);
    const cagrilar: { team?: string; phase?: string; note?: string | null }[] = [];
    await page.route('**/api/arkon/kayitlar/calls/ekle', async (r) => {
      cagrilar.push(...(r.request().postDataJSON() as { satirlar: typeof cagrilar }).satirlar);
      return r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } });
    });
    await page.route(/\/api\/arkon\/iletiler(\?.*)?$/, (r) => (r.request().method() === 'POST' ? r.fulfill({ json: { tamam: true } }) : r.fallback()));
    const UZUN = { ...DURAN, durumSn: 905, durus: { ...DURAN.durus, sn: 905 } };
    await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: UZUN }));
    await ac('/uretim-terminali');
    const serit = page.getByRole('region', { name: 'Üretim Terminali' }).locator('section[aria-label="Tezgâh"]');
    await expect(serit.getByRole('button', { name: 'Onayla' })).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => cagrilar.filter((c) => c.phase === 'open'), { timeout: 10_000 })
      .toEqual([expect.objectContaining({ team: 'amir', phase: 'open', note: 'Otomatik · Tezgâh 15 dk duruyor, neden girilmedi' })]);
    await page.reload();
    await expect(serit.getByRole('button', { name: 'Onayla' })).toBeVisible({ timeout: 15_000 });
    // Şerit en az iki kez daha okunur (5 sn aralık); aynı duruş için çağrı açılmaz.
    await page.waitForResponse('**/api/tezgah-baglantisi/makine-seridi/*');
    await page.waitForResponse('**/api/tezgah-baglantisi/makine-seridi/*');
    expect(cagrilar.filter((c) => c.phase === 'open')).toHaveLength(1);
  });

  // 4398 D2: terminal durmuşken tezgâh yeniden çalışıyorsa şeritte "Sürdür": terminalin Yeniden Başlat yolu (kendiliğinden değil).
  test('terminal durmuş, tezgâh çalışıyor: "Sürdür" terminali çalışır hâle getirir', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'düzenden bağımsız');
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    await kur(page, true);
    await isCalisiyor(page, 12, 'stopped');
    const olaylar: { state?: string; reason?: string | null }[] = [];
    await page.route('**/api/arkon/kayitlar/events/ekle', async (r) => {
      olaylar.push(...(r.request().postDataJSON() as { satirlar: typeof olaylar }).satirlar);
      return r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } });
    });
    await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: { ...SERIT, fark: 0, yazilabilir: false, durumSn: 95 } }));
    await ac('/uretim-terminali');
    const serit = page.getByRole('region', { name: 'Üretim Terminali' }).locator('section[aria-label="Tezgâh"]');
    await expect(serit).toContainText('Tezgâh çalışıyor', { timeout: 15_000 });
    await expect(serit).toContainText('Terminal durmuş · tezgâh 1 dk');
    await serit.getByRole('button', { name: 'Sürdür' }).click();
    await expect.poll(() => olaylar.map((x) => x.state), { timeout: 10_000 }).toContain('running');
    await expect(serit.getByRole('button', { name: 'Sürdür' })).toHaveCount(0);
    await bekleyeniGonder(page);
  });

  // 4398: makine verisiyle nedensiz durmuş terminal (Arkon "Makine durdu · nedeni seç"): şeritteki Onayla yeni duruş açmaz, nedeni ekler (noteStop).
  test('makine verisiyle nedensiz durmuş işte "Onayla" yalnız nedeni ekler; soru kalkar', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'düzenden bağımsız');
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    await kur(page, true);
    await isCalisiyor(page, 12);
    const olaylar: { state?: string; reason?: string | null }[] = [];
    await page.route('**/api/arkon/kayitlar/events/ekle', async (r) => {
      olaylar.push(...(r.request().postDataJSON() as { satirlar: typeof olaylar }).satirlar);
      return r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } });
    });
    let durdur = false;
    await page.route(/\/api\/arkon\/iletiler(\?.*)?$/, (r) => {
      if (r.request().method() !== 'GET') return r.fallback();
      const ileti = durdur ? [{ type: 'mc', st: 'ORN-TORNA-1', kind: 'state', state: 'stopped' }] : [];
      durdur = false;
      return r.fulfill({ json: { son: 1, iletiler: ileti } });
    });
    await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: DURAN }));
    await ac('/uretim-terminali');
    const serit = page.getByRole('region', { name: 'Üretim Terminali' }).locator('section[aria-label="Tezgâh"]');
    await expect(serit.getByRole('button', { name: 'Onayla' })).toBeVisible({ timeout: 15_000 });
    durdur = true;
    // Makine verisinin duruşu sunucuda zaten kayıtlıdır (src auto): terminal olay yazmaz, neden penceresini açar.
    await expect(page.getByRole('dialog', { name: 'Neden durdu?' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('dialog', { name: 'Neden durdu?' }).getByRole('button', { name: 'Kapat' }).click();
    await serit.getByRole('button', { name: 'Onayla' }).click();
    await expect.poll(() => olaylar.filter((x) => x.state === 'stopped').map((x) => x.reason ?? null), { timeout: 10_000 }).toEqual(['D-02']);
    await expect(page.getByText('Duruş nedeni kaydedildi', { exact: false })).toBeVisible();
    await expect(serit.getByRole('button', { name: 'Onayla' })).toHaveCount(0);
    await bekleyeniGonder(page);
  });
});

// 4698 D3: hammaddesi kg olan işte ara adım parçası stokta kg durur (bir parça 0,5 kg). 18 parçanın 15'i yolda, 3'ü burada: tüpler ve
// etiket satırı parça sayar; yoldaki hammaddenin kaç parçalık olduğu bilinmiyorsa Gelecek 0 değil "—" yazar.
test.describe('4698 kg hammaddeli işin sayıları', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('Çıkan, Gelecek, Etiket ve Teslim et parça adedi gösterir', async ({ page, ag, ac }) => {
    await kur(page, true);
    const parca = (miktar: string) => ({ ...sepetSatiri(7, 'ORN-CUBUK-40', miktar), statuId: 61, birAdet: 0.5, koken: 'uretim', sonraki: { istasyonId: 3, kod: 'ORN-FRZ-1', ad: 'ORN Freze', opNo: 20 }, sonrakiYok: null });
    await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: {
      gelen: { bekleyen: [{ ...sepetSatiri(7, 'ORN-CUBUK-40', '40'), kaynak: { id: 2, kod: 'ORN-TESTERE-1', ad: 'ORN Testere' } }], yolda: [] },
      cikan: [parca('1.500')], edilen: [{ malzemeId: 7, kod: 'ORN-CUBUK-40', statuId: 61, miktar: '7.500' }],
      parcaBirimleri: [{ malzemeId: 7, statuId: 61, birAdet: 0.5 }, { malzemeId: 8, statuId: null, birAdet: 1 }],
    } }));
    await page.route('**/api/stok/teslim-kutusu/sepet?*', (r) => r.fulfill({ json: { istasyon: { id: 1, kod: 'ORN-TORNA-1', ad: 'ORN Torna' }, emirler: [], satirlar: [parca('1.500')] } }));
    await ac('/uretim-terminali');
    await expect(isAdimi(page, 'et')).toContainText('3 hazır', { timeout: 15_000 });
    const malzeme = await malzemeAc(page);
    await expect(malzeme.locator('.tc-sp-giden p')).toHaveText(/Gitti\s*15\s*Burada\s*3/);
    await expect(malzeme.getByRole('button', { name: 'Etiketler: 0 / 3 etiketli, 3 basılacak' })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    // D4: Teslim et de parça sayar; 2 parça yazınca sunucuya 1 kg gider.
    const giden: unknown[] = [];
    await page.route('**/api/stok/teslimler/gonder', (r) => { giden.push(r.request().postDataJSON()); return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN deneme' } }); });
    await malzeme.getByRole('button', { name: 'Teslim et: ORN-CUBUK-40, 3 adet' }).click();
    const kutu = kontrolKutusu(page).getByRole('textbox', { name: 'Giden adet' });
    await expect(kutu).toHaveValue('3');
    await kutu.fill('2');
    await kontroluOnayla(page);
    await expect.poll(() => giden.map((g) => (g as { miktar: string }).miktar)).toEqual(['1.000']);
  });
});

// 4569 a (B): Çıkan tüpünün altında etiket satırı (etiketli / toplam, basılacak); dokununca Etiketler penceresi: basılacak sepet kartları ve
// basılan etiketler. Satır tüplere binmez, kesilmez; pencere yatay taşmaz. Sayı burada duran 4 adettir, giden 3 sayılmaz;
// alınmış teslimin etiketi kapalı "Önceki etiketler" bölümündedir (5429).
test.describe('4569 etiket satırı ve Etiketler penceresi', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('satır giden özetiyle birlikte, pencere basılacak ve basılanı gösterir; taşma yok', async ({ page, ag, ac }) => {
    await kur(page, true);
    await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: {
      gelen: { bekleyen: [], yolda: [] },
      cikan: [{ malzemeId: 8, kod: 'ORN-PRC-1', ad: 'ORN gövde', partiId: null, partiEtiketi: null, statuId: null, miktar: '4.000', yolda: '0.000', uretimEmriId: 9903,
        getiren: null, gelis: null, koken: 'uretim', sonraki: null, sonrakiYok: 'ayni-istasyon', sonrakiAdim: { opNo: 20, ad: 'ORN Taşlama' }, etiketlenen: '1.000', sonEtiketId: 11 }],
      edilen: [{ malzemeId: 8, kod: 'ORN-PRC-1', miktar: '3.000' }],
    } }));
    await page.route('**/api/stok/teslim-kutusu/istasyon-etiketleri*', (r) => r.fulfill({ json: { etiketler: [
      { tur: 'uretim-etiketi', id: 11, no: 'ET-000011', miktar: '1.000', zaman: '2026-12-17T09:40:00+03:00', kisiAd: 'ORN Operatör', hedef: 'OP 20 · ORN Taşlama', durum: 'sepette' },
      { tur: 'teslim', id: 21, no: 'TS-000021', miktar: '3.000', zaman: '2026-12-17T08:10:00+03:00', kisiAd: 'ORN Operatör', hedef: 'ORN-TAS-1', durum: 'teslim' },
    ] } }));
    await ac('/uretim-terminali');
    const malzeme = await malzemeAc(page);
    const satir = malzeme.getByRole('button', { name: 'Etiketler: 1 / 4 etiketli, 3 basılacak' });
    await expect(satir).toBeVisible({ timeout: 15_000 });
    const [s, ozet] = [(await satir.boundingBox())!, (await malzeme.locator('.tc-sp-giden p').boundingBox())!];
    expect(kesisir(s, ozet), 'etiket satırı özete biniyor').toBe(false);
    expect(await satir.evaluate((e) => [...e.children].filter((c) => c.scrollWidth > c.clientWidth + 1).length), 'satır yazısı kesiliyor').toBe(0);
    await satir.click();
    const pencere = page.getByRole('dialog', { name: 'Etiketler' });
    await expect(pencere.getByRole('region', { name: 'Basılacak' }).getByRole('button', { name: 'Etiket bas' })).toBeVisible();
    await expect(pencere.getByRole('region', { name: 'Basılan' }).getByRole('listitem')).toHaveCount(1);
    const eski = pencere.getByText('TS-000021');
    await expect(eski).toBeHidden();
    const baslik = pencere.locator('summary').filter({ hasText: 'Önceki etiketler' });
    expect((await baslik.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await baslik.click();
    await expect(eski).toBeVisible();
    await expect(pencere.getByRole('button', { name: 'Yeniden bas' })).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await pencere.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    expect(ag.hatalar).toEqual([]);
  });
});

// 5346 D5: etiketi bekleyen hatalı satırda ayrı söylenir ve pencerenin başında, terminalden çıkmadan basılır. Cihazda yazıcı seçili değildir:
// yazdırma penceresi açılır. Satır ve pencere 130 yazıda da taşmaz.
test.describe('5346 terminalde hatalı parça etiketi', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const buyuk of [false, true]) test(`satır "hatalı etiketi basılacak" der; "Hatalı parçalar" bölümünden tarayıcıyla basılır; taşma yok${buyuk ? ' (yazı 130)' : ''}`, async ({ page, ag, ac }) => {
    if (buyuk) await yazi130(page);
    await kur(page, true);
    await page.addInitScript(() => { Object.assign(window, { yazdirildi: 0, print: () => { (window as unknown as { yazdirildi: number }).yazdirildi += 1; } }); });
    await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: {
      gelen: { bekleyen: [], yolda: [] },
      cikan: [{ malzemeId: 8, kod: 'ORN-PRC-1', ad: 'ORN gövde', partiId: null, partiEtiketi: null, statuId: null, miktar: '4.000', yolda: '0.000', uretimEmriId: 9903,
        getiren: null, gelis: null, koken: 'uretim', sonraki: null, sonrakiYok: 'ayni-istasyon', sonrakiAdim: { opNo: 20, ad: 'ORN Taşlama' }, etiketlenen: '1.000', sonEtiketId: 11 }],
      edilen: [{ malzemeId: 8, kod: 'ORN-PRC-1', miktar: '3.000' }],
    } }));
    let basildi = false;
    await page.route('**/api/stok/teslim-kutusu/istasyon-etiketleri*', (r) => r.fulfill({ json: {
      etiketler: [{ tur: 'uretim-etiketi', id: 11, no: 'ET-000011', miktar: '1.000', zaman: '2026-12-17T09:40:00+03:00', kisiAd: 'ORN Operatör', hedef: 'OP 20 · ORN Taşlama', durum: 'sepette' }],
      hataliParcalar: [
        { id: 31, lotNo: 'UL-2600091-H02', opNo: 10, adet: 1, neden: 'Ölçü dışı · ORN çap', karar: null, zaman: '2026-12-17T10:10:00+03:00', etiket: basildi ? 'basildi' : 'bekliyor', uretimEmri: { id: 9903, emirNo: 'UE-ORN-TUP' }, yer: null, sonraki: null },
        { id: 30, lotNo: 'UL-2600091-H', opNo: 10, adet: 2, neden: 'Yüzey çiziği', karar: 'hurda', zaman: '2026-12-17T09:10:00+03:00', etiket: 'basildi', uretimEmri: { id: 9903, emirNo: 'UE-ORN-TUP' }, yer: null, sonraki: null },
      ],
    } }));
    const basilan: unknown[] = [];
    await page.route('**/api/etiket-merkezi/sablonlar/hatali-parca-100x100/yazdir', (r) => {
      basilan.push(r.request().postDataJSON());
      basildi = true;
      return r.fulfill({ json: { baskiId: 5, sablon: { anahtar: 'hatali-parca-100x100', ad: 'ORN', genislik: 100, yukseklik: 100 }, adet: 1, sayfalar: [[]] } });
    });
    await ac('/uretim-terminali');
    const malzeme = await malzemeAc(page);
    const satir = malzeme.getByRole('button', { name: 'Etiketler: 1 / 4 etiketli, 3 basılacak, 1 hatalı etiketi basılacak' });
    await expect(satir).toBeVisible({ timeout: 15_000 });
    const kesilen = () => satir.evaluate((e) => [e, ...e.querySelectorAll('*')].filter((c) => !(c instanceof SVGElement) && c.scrollWidth > c.clientWidth + 1 && getComputedStyle(c).display !== 'inline').length);
    expect(await kesilen(), 'satır yazısı kesiliyor').toBe(0);
    await satir.click();
    const pencere = page.getByRole('dialog', { name: 'Etiketler' });
    const bolum = pencere.getByRole('region', { name: 'Hatalı parçalar' });
    await expect(bolum.getByRole('listitem')).toHaveCount(1);
    await pencere.locator('summary').filter({ hasText: 'Önceki etiketler' }).click();
    await expect(pencere.getByRole('region', { name: 'Önceki hatalı parçalar' }).getByRole('listitem')).toHaveCount(1);
    const dugme = bolum.getByRole('button', { name: 'UL-2600091-H02: hatalı etiketini yazdır' });
    expect((await dugme.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await pencere.evaluate((e) => [e, ...e.querySelectorAll('.tc-et, .tc-et-hatali, .tc-et-hatali li, .tc-et-hatali li *')].filter((c) => !(c instanceof SVGElement) && getComputedStyle(c).display !== 'inline' && c.scrollWidth > c.clientWidth + 1).length), 'pencere taşıyor').toBe(0);
    await dugme.click();
    await expect(pencere.getByText('UL-2600091-H02: yazdırma penceresi açıldı; yazıcıyı orada seç.')).toBeVisible();
    await expect(bolum.getByRole('button', { name: 'UL-2600091-H02: hatalı etiketini yeniden bas' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { yazdirildi: number }).yazdirildi)).toBe(1);
    expect(basilan).toEqual([{ adet: 1, kayit: { tur: 'hatali-parca', idler: [31] }, azOnceSor: true }]);
    expect(ag.hatalar).toEqual([]);
  });
});

// 5349: kaliteye teslim edilmemiş hatalı parça iş kartında durur, işi durdurmaz; Etiketler penceresinden yollanır, yolda ve kalitede olan ayrı
// yazar. Kart uzasa da 1280x800'de alttaki çubuk, 360'ta bitirme tuşu ulaşılır kalır. Yazma sahtedir.
test.describe('5349 hatalı parçanın kaliteye teslimi', () => {
  test.use({ hesap: 'ornek.operator1' });
  const yer = (durum: string, ad: string, ek: object = {}) => ({ durum, ad, hedef: null, teslimNo: null, zaman: null, teslim: null, ...ek });
  const hatali = (id: number, lotNo: string, adet: number, ek: object) => ({ id, lotNo, opNo: 10, adet, neden: 'Yüzey çiziği', karar: null, zaman: '2026-12-17T09:10:00+03:00', etiket: 'basildi', uretimEmri: { id: 9903, emirNo: 'UE-ORN-TUP' }, yer: null, sonraki: null, ...ek });
  const yolda = yer('yolda', 'ORN Freze 1', { hedef: 'ORN Kalite', teslimNo: 'TS-000077', zaman: '2026-12-17T10:20:00+03:00', teslim: { id: 77, surum: 1 } });
  async function hatalilar(page: Page): Promise<unknown[]> {
    const yazilan: unknown[] = [];
    let gitti = false;
    const eskisi = hatali(25, 'UL-2600077-H', 1, { uretimEmri: { id: 9902, emirNo: 'UE-ORN-ESKI' }, yer: yer('istasyonda', 'ORN Freze 1') });
    const ilki = () => hatali(31, 'UL-2600091-H03', 2, { yer: gitti ? yolda : yer('istasyonda', 'ORN Freze 1') });
    await page.route('**/api/stok/hatali-parcalar/teslim-bekleyenler*', (r) => r.fulfill({ json: { hataliParcalar: [...(gitti ? [] : [ilki()]), eskisi] } }));
    await page.route('**/api/stok/teslim-kutusu/istasyon-etiketleri*', (r) => r.fulfill({ json: { etiketler: [], hataliParcalar: [
      ilki(), hatali(32, 'UL-2600091-H04', 1, { etiket: 'bekliyor', yer: yer('istasyonda', 'ORN Freze 1') }), hatali(30, 'UL-2600091-H02', 2, { yer: yolda }), hatali(29, 'UL-2600091-H', 1, { yer: yer('karantinada', 'ORN Karantina 1') }),
      hatali(28, 'UL-2600090-H', 1, { karar: 'rework', sonraki: { durum: 'gonderilebilir', yer: 'ORN Karantina 1', hedef: 'ORN Freze 2', teslimNo: null } }),
    ] } }));
    await page.route('**/api/stok/hatali-parcalar/31/kaliteye-teslim', (r) => {
      yazilan.push(r.request().postDataJSON());
      gitti = true;
      return r.fulfill({ json: { teslimler: [], yer: yolda, uyari: null } });
    });
    return yazilan;
  }
  const uyari = (page: Page) => page.getByRole('button', { name: /hatalı, kaliteye teslim edilmedi$/ }).filter({ visible: true });
  const yatayTasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  for (const buyuk of [false, true]) test(`iş kartındaki satır pencereyi açar, parça sorularak yola çıkar; taşma yok${buyuk ? ' (yazı 130)' : ''}`, async ({ page, ag, ac }) => {
    if (buyuk) await yazi130(page);
    await kur(page, true);
    await isCalisiyor(page, 9);
    await page.route('**/api/adimli-emirler/9903/is-emirleri/*/giren-siniri', (r) => r.fulfill({ json: { giren: null, sayilan: 0, kesin: false } }));
    const yazilan = await hatalilar(page);
    await ac('/uretim-terminali');
    await expect(uyari(page)).toHaveCount(1, { timeout: 15_000 });
    await expect(uyari(page)).toHaveText('3 hatalı, kaliteye teslim edilmedi');
    expect((await uyari(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await yatayTasma(page)).toBeLessThanOrEqual(0);
    expect(await yaziTasmasi(page), 'yazı panelden taşıyor').toEqual([]);
    expect(await ortulme(page), 'panel başka öğenin altında').toEqual([]);
    const bitir = page.locator('.tc-ie-eylemler button').last();
    await bitir.scrollIntoViewIfNeeded();
    await expect(bitir).toBeInViewport({ ratio: 1 });

    await uyari(page).click();
    const pencere = page.getByRole('dialog', { name: 'Etiketler' });
    const bolum = pencere.getByRole('region', { name: 'Hatalı parçalar' });
    await expect(bolum.getByRole('listitem')).toHaveCount(6);
    await expect(bolum.getByRole('listitem').filter({ hasText: 'UL-2600077-H' })).toContainText('UE-ORN-ESKI');
    await expect(bolum.getByText('Kaliteye yolda')).toHaveCount(1);
    await expect(bolum.getByRole('button', { name: "UL-2600090-H: ORN Freze 2'ye gönder" })).toBeVisible();
    // Lot numarası hiçbir genişlikte bölünmez.
    expect(await bolum.locator('.tc-et-kod').evaluateAll((l) => l.filter((e) => e.getClientRects().length > 1).map((e) => e.textContent))).toEqual([]);
    for (const d of await bolum.getByRole('button').all()) expect((await d.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await pencere.evaluate((e) => [e, ...e.querySelectorAll('.tc-et, .tc-et-hatali li, .tc-et-hatali li *')].filter((c) => !(c instanceof SVGElement) && getComputedStyle(c).display !== 'inline' && c.scrollWidth > c.clientWidth + 1).length), 'pencere taşıyor').toBe(0);

    await bolum.getByRole('button', { name: 'UL-2600091-H03: kaliteye teslim et' }).click();
    const kutu = page.getByRole('dialog', { name: 'Kaliteye teslim ediyor musunuz?' });
    await expect(kutu).toContainText('2 adet');
    expect(yazilan).toEqual([]);
    await kutu.getByRole('button', { name: 'Teslim et' }).click();
    await expect(bolum.getByText('Kaliteye yolda')).toHaveCount(2);
    expect(yazilan).toEqual([{}]);
    await page.keyboard.press('Escape');
    await expect(uyari(page)).toHaveText('Önceki işten 1 hatalı, kaliteye teslim edilmedi');
    await bekleyeniGonder(page);
    expect(ag.hatalar).toEqual([]);
  });

  test('açık iş yokken satır yine durur', async ({ page, ac }) => {
    await kur(page, true);
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [] } }));
    await hatalilar(page);
    await ac('/uretim-terminali');
    await expect(uyari(page)).toHaveText('3 hatalı, kaliteye teslim edilmedi', { timeout: 15_000 });
    expect(await yatayTasma(page)).toBeLessThanOrEqual(0);
    await uyari(page).click();
    await expect(page.getByRole('dialog', { name: 'Etiketler' }).getByRole('listitem').filter({ hasText: 'UE-ORN-TUP' })).toHaveCount(1);
  });
});
