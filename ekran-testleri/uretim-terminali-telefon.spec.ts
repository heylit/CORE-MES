import { expect, test, ustCubukCakisanlar, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4294 (sürüm 3 a), 4696 a: telefonda Üretim Terminali uygulama düzeni; dik tablet aynı düzenin iki sütunudur (dosyanın sonu). Paketler tarayıcıda uydurulur (ORN- sentetik).
test.use({ hesap: 'ornek.operator1' });

const paket = (n: number) => ({
  id: `ekran-tel-${String(n)}`, no: `ORN-UE-0029${String(n)}`, opType: 'cnc', st: {}, partNo: `ORN-MM-0000${String(n)}`, part: 'ORN FLANŞ', proje: 'ORN-P', rev: 'B',
  op: `Op ${String(n * 10 + 50)} · Tornalama ve delik delme`, machine: 'ORN-TORNA-1', mc: 'ORN-CNC-T1', target: 40, cycle: 30, due: '2026-12-31', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: n, status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Ekran',
});

type Ek = Partial<Pick<ReturnType<typeof paket>, 'note' | 'mc' | 'part' | 'partNo' | 'proje'>> & { sonuc?: { state: string; good: number }; ikinciParca?: string };
async function ac(page: Page, git: (yol: string) => Promise<void>, buyuk = false, { sonuc, ikinciParca, ...ek }: Ek = {}): Promise<void> {
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1, govde: { ...paket(n), ...ek, ...(n === 2 && ikinciParca !== undefined ? { part: ikinciParca } : {}), id: `${t}-${String(n)}` } })) } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  // İlk işin kaydı (durum ve iyi adet) tarayıcıda uydurulur: sunucu emir bağı olmayan pakete sayım yazmaz.
  if (sonuc) {
    await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: `${t}-1`, surum: 1,
      govde: { id: `${t}-1`, no: 'ORN-UE-00291', state: sonuc.state, good: sonuc.good, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }));
    // Vardiya hedefinin başı cihazdan değil başlatma kaydından okunur; kaydı olmayan işte hedef satırı yoktur.
    await page.route(/\/api\/arkon\/kayitlar\/events(\?.*)?$/, (r) => (r.request().method() === 'GET'
      ? r.fulfill({ json: { satirlar: [{ cid: `${t}-baslama`, at: Date.now() - 60_000, machine: 'ORN-TORNA-1', orderNo: 'ORN-UE-00291', pkgId: `${t}-1`, state: sonuc.state }] } }) : r.continue()));
  }
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  if (buyuk) await yazi130(page);
  await git('/uretim-terminali');
  await expect(page.getByRole('navigation', { name: 'Terminal görünümleri' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Op 60 · Tornalama ve delik delme').first()).toBeVisible({ timeout: 15_000 });
}
const gezinme = (page: Page) => page.getByRole('navigation', { name: 'Terminal görünümleri' });

// Emir bağlı iş: rota adımları ve tüpler (malzeme, gelen, çıkan) sahte stok uçlarıyla. İstasyon kimliği örnek veride yoksa eklenir.
const ADIMLAR = { emirId: 9904, adimlar: [
  { isEmriId: 99300, opNo: 50, ad: 'Testere kesim', statu: 'bitti', elle: false, yuzde: 100, nedenler: [], tedarik: [] },
  { isEmriId: 99301, opNo: 60, ad: 'Tornalama ve delik delme', statu: 'uretimde', elle: false, yuzde: 35, nedenler: [], tedarik: [] },
  { isEmriId: 99302, opNo: 70, ad: 'Frezeleme', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] },
] };
const MALZEME = { isler: [{ uretimEmriId: 9904, emirNo: 'ORN-UE-000121', opNo: 60, adimAd: 'Tornalama ve delik delme', calisiyor: true, kalanAdet: 40,
  malzemeler: [{ malzemeId: 7701, kod: 'ORN-HM-0001', ad: 'ORN çubuk 40', birim: 'adet', birAdet: '1', gereken: '40', istasyonda: '26', eksik: false, yerler: [], istek: null, tasinan: false }] }] };
const SEPET = {
  istasyon: { id: 9901, kod: 'ORN-TORNA-1', ad: 'ORN Torna 1' },
  gelen: { bekleyen: [{ kaynak: { id: 9900, kod: 'ORN-TESTERE-1', ad: 'ORN Testere 1' }, malzemeId: 7702, kod: 'ORN-MM-00001', ad: 'ORN FLANŞ GÖVDE 1', miktar: '12', partiId: null, statuId: null }], yolda: [] },
  cikan: [{ malzemeId: 7702, kod: 'ORN-MM-00001', ad: 'ORN FLANŞ GÖVDE 1', miktar: '8', partiId: null, statuId: null }],
  edilen: [{ malzemeId: 7702, kod: 'ORN-MM-00001', miktar: '4' }],
};
async function emirliAc(page: Page, git: (yol: string) => Promise<void>, buyuk = false): Promise<void> {
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1,
    govde: { ...paket(n), id: `${t}-${String(n)}`, tmi: { emirId: 9904, isEmriId: 99300 + n, opNo: 50 + n * 10 } } })) } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/adimli-emirler/9904/adim-durumu/terminal', (r) => r.fulfill({ json: ADIMLAR }));
  await page.route('**/api/adimli-emirler/9904/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9904', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route(/\/api\/stok\/teslim-kutusu(\?.*)?$/, async (r) => {
    const c = await r.fetch(); const j = await c.json().catch(() => ({})) as { istasyonlar?: { kod: string }[]; gelenler?: unknown[] };
    return r.fulfill({ response: c, json: { ...j, istasyonlar: [...(j.istasyonlar ?? []).filter((i) => i.kod !== 'ORN-TORNA-1'), SEPET.istasyon], gelenler: j.gelenler ?? [] } });
  });
  await page.route(/\/api\/stok\/teslim-kutusu\/is-malzemeleri(\?.*)?$/, (r) => r.fulfill({ json: MALZEME }));
  await page.route(/\/api\/stok\/teslim-kutusu\/istasyon-sepetleri(\?.*)?$/, (r) => r.fulfill({ json: SEPET }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  if (buyuk) await yazi130(page);
  await git('/uretim-terminali');
  await expect(page.locator('.tc-ik')).toContainText('adım 2/3', { timeout: 20_000 });
}
// Görünür ve görünüm içinde (kaydırmadan): üst ve alt kenar ekranda, alt bölgenin üstünde.
async function ilkEkranda(page: Page, oge: ReturnType<Page['locator']>): Promise<void> {
  const k = await oge.boundingBox();
  const alt = await page.locator('.tc-ay1-alt').boundingBox();
  expect(k, 'öğe yok').not.toBeNull();
  expect(k!.y).toBeGreaterThanOrEqual(0);
  expect(k!.y + k!.height).toBeLessThanOrEqual((alt?.y ?? page.viewportSize()!.height) + 1);
}

test.describe('telefon', () => {
  test.beforeEach(({}, bilgi) => { test.skip(bilgi.project.name !== 'g360', 'telefon düzeni'); });

  test('terminal şeridi kabuğun üst çubuğunda; tek çubuk, çakışma yok', async ({ page, ac: git }) => {
    await ac(page, git);
    await expect(page.locator('.tc-kabuk-yuva .tc-ay1-mobil-ust')).toBeVisible();
    await expect(page.locator('.tc-ay1-gorunum .tc-ay1-mobil-ust, .tc-ay1-dar:not(.tc-ay1-kabukta) > .tc-ay1-mobil-ust')).toHaveCount(0);
    expect(await ustCubukCakisanlar(page)).toEqual([]);
    // Tek satır: şerit üst çubuğu büyütmez (düğme yüksekliği + kenar payı).
    expect((await page.locator('.tc-kabuk-ust').boundingBox())!.height).toBeLessThanOrEqual(72);
  });

  // 4870: telefonda zil yoktur; işin bildirimleri alttaki Bildirim sekmesinde, sistem bildirimleri onun içindedir.
  test('üst çubukta zil yok; Bildirim sekmesi sistem bildirimlerini de açar; kabuğun alt menüsü çizilmez, Tüm sayfalar Hesap\'ta', async ({ page, ac: git }) => {
    await ac(page, git);
    const zilSayisi = await page.locator('.tc-bildirim-zil, .tc-ay1-kisi-serit-zil').evaluateAll((d) => d.filter((b) => (b as HTMLElement).offsetParent !== null).length);
    expect(zilSayisi).toBe(0);
    await expect(page.getByRole('navigation', { name: 'Ana menü' })).toHaveCount(0);
    await expect(gezinme(page).getByRole('button')).toHaveText(['İşim', 'Resim ve ölçü', /^\d*Sıradaki$/, /^\d*Bildirim$/]);
    await gezinme(page).getByRole('button', { name: 'Bildirim' }).click();
    await expect(page.getByRole('button', { name: 'Sistem bildirimleri' })).toBeVisible();
    await page.getByRole('button', { name: 'Hesap' }).click();
    await expect(page.getByRole('menuitem', { name: 'Tüm sayfalar' })).toBeVisible();
  });

  test('başka sayfaya geçince terminal şeridi üst çubuktan kalkar', async ({ page, ac: git }) => {
    await ac(page, git);
    await page.evaluate(() => { history.pushState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate')); });
    await expect(page.locator('.tc-kabuk-yuva .tc-ay1-mobil-ust')).toHaveCount(0, { timeout: 10_000 });
  });

  test('Sıradaki sekmesinde şimdiki iş çubuğu; Hesap > Analiz; çubuğa dokununca aynı iş tam ekranda', async ({ page, ac: git }) => {
    await ac(page, git);
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    await expect(gezinme(page).getByRole('button', { name: 'Sıradaki' })).toHaveAttribute('aria-current', 'page');
    const mini = page.getByRole('group', { name: 'Şimdiki iş' });
    await expect(mini).toContainText('Op 60');
    await page.getByRole('button', { name: 'Hesap' }).click();
    await page.getByRole('menuitem', { name: 'Analiz' }).click();
    await expect(page.locator('.tc-ay1-gorunum').getByText('Analiz', { exact: true }).first()).toBeVisible();
    await mini.getByRole('button', { name: 'Şimdiki işi aç' }).click();
    await expect(page.locator('.tc-ik')).toContainText('Op 60');
    await expect(mini).toHaveCount(0);
  });

  // Arayüz tur 2 (b2): %130 yazıda İşler kartında istasyon ve makine kodu tireden bölünmez (tek satır, gerekirse makine adı alta iner).
  test('%130 yazıda İşler kartında kodlar tireden bölünmez', async ({ page, ac: git }) => {
    await ac(page, git, true);
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    const yer = page.locator('.tc-ay1-is-yer').first();
    await expect(yer).toBeVisible();
    const bolunen = await yer.locator(':scope > span').evaluateAll((l) => l.flatMap((sp) => [...sp.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => {
      const r = document.createRange(); r.selectNodeContents(n);
      return { kod: n.textContent, satir: new Set([...r.getClientRects()].filter((k) => k.width > 1).map((k) => Math.round(k.y / 4))).size };
    })).filter((x) => x.satir > 1));
    expect(bolunen).toEqual([]);
    const tasan = await yer.evaluate((y) => y.scrollWidth > y.clientWidth + 1);
    expect(tasan).toBe(false);
  });

  for (const buyuk of [false, true]) test(`içerik alt bölgenin üstünde biter (en alta kaydırınca son öğe görünür)${buyuk ? ', %130 yazı' : ''}`, async ({ page, ac: git }) => {
    await ac(page, git, buyuk);
    for (const gorunum of ['İşim', 'Sıradaki']) {
      if (gorunum === 'Sıradaki') {
        await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
        await expect(page.getByRole('group', { name: 'Şimdiki iş' })).toBeVisible();
      }
      await expect(async () => {
      const sonuc = await page.evaluate(() => {
        const g = document.querySelector('.tc-ay1-gorunum');
        const alt = document.querySelector('.tc-ay1-alt');
        if (!g || !alt) return null;
        g.scrollTop = g.scrollHeight;
        const son = [...g.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().height > 0).at(-1);
        return son ? { son: son.getBoundingClientRect().bottom, alt: alt.getBoundingClientRect().top } : null;
      });
        expect(sonuc, gorunum).not.toBeNull();
        expect(sonuc!.son, gorunum).toBeLessThanOrEqual(sonuc!.alt + 1);
      }).toPass({ timeout: 5_000 });
    }
  });

  test('%130 yazıda sekme adları ve şimdiki iş çubuğu kesilmez, taşma yok', async ({ page, ac: git }) => {
    await ac(page, git, true);
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    const kesik = await page.evaluate(() => [...document.querySelectorAll('.tc-ay1-alt-gezinme button, .tc-ay1-mini-dugme')]
      .filter((e) => e instanceof HTMLElement && e.scrollWidth > e.clientWidth + 1).map((e) => e.getAttribute('aria-label')));
    expect(kesik).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  // P6, 4610, 4696: %130 yazıda makine kodu ve istasyon üst çubuktaki kutuda; ikisi de kesilmez.
  test('%130 yazıda üst çubuktaki kutuda makine kodu ve istasyon kesilmez', async ({ page, ac: git }) => {
    await ac(page, git, true);
    const kutu = page.locator('.tc-kabuk-yuva .tc-ay1-istasyon');
    await expect(kutu.locator('b')).toHaveText('ORN-CNC-T1');
    await expect(kutu.locator('small')).toHaveText('ORN-TORNA-1');
    const kesik = await kutu.evaluate((x) => [...x.querySelectorAll('b, small')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > x.getBoundingClientRect().right + 1).map((e) => e.textContent));
    expect(kesik).toEqual([]);
    expect(await ustCubukCakisanlar(page)).toEqual([]);
  });

  // 4696: bağlıyken yalnız istasyon yazar; kopunca aynı yerde "Bağlantı yok", kutu büyümez ve satır kaymaz.
  test('bağlantı kopunca üst çubuktaki kutu yazar, üst çubuk büyümez', async ({ page, ac: git }) => {
    await ac(page, git);
    const kutu = page.locator('.tc-kabuk-yuva .tc-ay1-istasyon');
    await expect(kutu.locator('small')).toHaveText('ORN-TORNA-1');
    const once = (await page.locator('.tc-kabuk-ust').boundingBox())!.height;
    await page.route('**/api/**', (r) => r.abort());
    await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
    await expect(kutu.locator('small')).toHaveText(/Bağlantı yok|kayıt bekliyor/, { timeout: 25_000 });
    expect((await page.locator('.tc-kabuk-ust').boundingBox())!.height).toBe(once);
  });

  // T3 (U5): Rota sekmesinde adım adı tam satır (kelime ortasından kırılmaz); statü düz etikettir, düğme değil.
  for (const buyuk of [false, true]) test(`Rota sekmesinde adım adları kelime ortasından kırılmaz, statü düğme değil${buyuk ? ', %130 yazı' : ''}`, async ({ page, ac: git }) => {
    const t = String(Date.now());
    const ADIMLAR = { emirId: 9904, adimlar: [
      { isEmriId: 99300, opNo: 50, ad: 'Testere kesim', statu: 'bitti', elle: false, yuzde: 100, nedenler: [], tedarik: [] },
      { isEmriId: 99301, opNo: 60, ad: 'Tornalama ve delik delme', statu: 'uretimde', elle: false, yuzde: 35, nedenler: [], tedarik: [] },
      { isEmriId: 99302, opNo: 70, ad: 'Frezeleme', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] },
      // Uzun statü yanında uzun tek kelime: eski düzende ad sütunu daralıp harf harf kırılıyordu.
      { isEmriId: 99303, opNo: 80, ad: 'Sertleştirme', statu: 'siparis', elle: false, yuzde: 0, nedenler: [], tedarik: [] },
    ] };
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: t, surum: 1, govde: { ...paket(1), id: t, tmi: { emirId: 9904, isEmriId: 99301, opNo: 60 } } }] } }));
    await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
    await page.route('**/api/adimli-emirler/9904/adim-durumu/terminal', (r) => r.fulfill({ json: ADIMLAR }));
    await page.route('**/api/adimli-emirler/9904/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    if (buyuk) await yazi130(page);
    await git('/uretim-terminali');
    await page.getByRole('button', { name: /^Operasyon .* · rotayı aç$/ }).click({ timeout: 20_000 });
    const bolge = page.getByRole('region', { name: 'Emrin adımları' });
    await expect(bolge.getByRole('listitem')).toHaveCount(4, { timeout: 15_000 });
    await expect(bolge.getByRole('button')).toHaveCount(0);
    // Ad kutusu en uzun kelimesinden dar değil; kutu taşmıyor (kelime ortasından kırılma ya da kesilme yok).
    const dar = await bolge.evaluate((b) => [...b.querySelectorAll<HTMLElement>('.tc-ay1-adim-ad')].filter((e) => {
      const olc = document.createElement('span'); olc.style.font = getComputedStyle(e).font; olc.style.whiteSpace = 'nowrap'; document.body.append(olc);
      const enUzun = Math.max(...(e.textContent ?? '').split(/\s+/).map((k) => { olc.textContent = k; return olc.getBoundingClientRect().width; }));
      olc.remove();
      return e.clientWidth + 1 < enUzun || e.scrollWidth > e.clientWidth + 1;
    }).map((e) => e.textContent));
    expect(dar).toEqual([]);
  });

  // T4 (U8): şimdiki iş çubuğunda +1 ile ana düğme (4649 a: Durdur; Duraklat yok) arasında yanlış dokunuşu önleyen boşluk.
  test('iş sürerken çubukta +1 ile Durdur arası en az 20 px; Duraklat yok', async ({ page, ac: git }) => {
    await ac(page, git);
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    const mini = page.getByRole('group', { name: 'Şimdiki iş' });
    await mini.getByRole('button', { name: /Başlat/ }).click();
    const arti = mini.getByRole('button', { name: 'İyi +1' });
    await expect(arti).toBeVisible({ timeout: 15_000 });
    await expect(mini.getByRole('button', { name: /Duraklat/ })).toHaveCount(0);
    const ana = mini.getByRole('button', { name: 'Durdur' });
    const [a, d] = [(await arti.boundingBox())!, (await ana.boundingBox())!];
    expect(d.x - (a.x + a.width)).toBeGreaterThanOrEqual(20);
  });
});

test.describe('tam ekran iş (sürüm 3)', () => {
  test.beforeEach(({}, bilgi) => { test.skip(bilgi.project.name !== 'g360', 'telefon düzeni'); });

  // 4696 a: telefonda ne üretildiği en başta ve en büyük yazıdır; işler Sıradaki sekmesindedir, rota operasyon satırından açılır.
  test('iş kartında parça adı en büyük yazı, sayaç aynı kartta; işler ve rota kartta tekrarlanmaz', async ({ page, ac: git }) => {
    await emirliAc(page, git);
    const kart = page.locator('.tc-ik');
    await expect(page.getByRole('region', { name: 'Sıradaki işler' })).toHaveCount(0);
    await expect(kart.getByRole('button', { name: /^(Sıradaki işler|Rota)/ })).toHaveCount(0);
    await expect(kart.locator('.tc-sp-sayi').first()).toBeVisible();
    const o = await kart.evaluate((k) => {
      const px = (s: string) => parseFloat(getComputedStyle(k.querySelector(s)!).fontSize);
      return { ad: px('.tc-ik-ad'), emir: px('.tc-ik-alan h2'), op: px('.tc-ik-alan b'), kod: px('.tc-ik-ikincil') };
    });
    expect(o.ad, JSON.stringify(o)).toBeGreaterThan(Math.max(o.emir, o.op, o.kod));
    await ilkEkranda(page, page.locator('.tc-sp-sayi').first());
    await kart.getByRole('button', { name: /^Operasyon .* · rotayı aç$/ }).click();
    await expect(page.getByRole('region', { name: 'Emrin adımları' })).toBeVisible();
    await expect(gezinme(page).getByRole('button', { name: 'İşim' })).toHaveAttribute('aria-current', 'page');
  });

  // V1, 4870: durum kelimesi (%130 yazıda en uzunuyla da) kesilmez; Sorun bildir alttaki çubuktadır, üst çubukta ikinci bir Çağır yoktur.
  for (const buyuk of [false, true]) test(`Sorun bildir çubukta ve dokunma ölçüsünde, durum kelimesi kesilmez${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    await ac(page, git, buyuk);
    const hap = page.locator('.tc-ik-durum .tc-ik-hap');
    await expect(hap.locator('b')).toHaveText('Başlamadı');
    const sorun = page.locator('.tc-ay1-alt').getByRole('button', { name: 'Sorun bildir' });
    expect((await sorun.boundingBox())!.height, 'dokunma ölçüsü').toBeGreaterThanOrEqual(43);
    await expect(page.locator('.tc-kabuk-ust').getByRole('button', { name: 'Çağır' })).toHaveCount(0);
    const kesik = await hap.locator('b').evaluate((b) => ['Başlamadı', 'Çalışıyor', 'Duraklatıldı', 'Tamamlandı', 'Beklemede'].filter((k) => { b.textContent = k; return b.scrollWidth > b.clientWidth + 1; }));
    expect(kesik).toEqual([]);
  });

  // Arayüz D2 tur 2 küçük işleri: İş ayrıntısı başlığında istasyon kodu tireden bölünmez; Bildirimler'de çip varken "uyarı ya da not yok" yazmaz.
  test('İş ayrıntısı: başlıkta kod bölünmez (%130); çip varken boş yazısı yok', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await emirliAc(page, git, true);
    await page.getByRole('button', { name: /^Aktif iş: .* · bilgileri aç$/ }).click();
    const pencere = page.getByRole('dialog', { name: 'İş ayrıntısı · ORN-TORNA-1' });
    await expect(pencere).toBeVisible();
    const kod = pencere.locator('.tc-pencere-baslik .tc-ay1-kod-butun');
    await expect(kod).toHaveText('ORN-TORNA-1');
    const satir = await kod.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((k) => k.width > 1).map((k) => Math.round(k.y / 4))).size; });
    expect(satir, 'istasyon kodu tek satır').toBe(1);
    await pencere.getByRole('tab', { name: /Bildirimler/ }).click();
    await expect(pencere.getByRole('button', { name: 'Malzeme 1 eksik' })).toBeVisible({ timeout: 15_000 });
    await expect(pencere.getByText('Bu iş için uyarı ya da not yok')).toBeHidden();
  });

  // 4696: uyarı yüzen karttadır; kart çekilince Bildirim sekmesinin sayısı kalır.
  test('uyarısı olan işte yüzen kart görünür; kapatılınca Bildirim sekmesinin sayısı kalır', async ({ page, ac: git }) => {
    await ac(page, git, false, { note: 'ORN bağlama notu' });
    const kart = page.locator('.tc-ay1-yuzen-kart', { hasText: 'ORN bağlama notu' });
    await expect(kart).toBeVisible();
    await kart.getByRole('button', { name: 'Bildirimi kapat' }).click();
    await expect(kart).toHaveCount(0);
    await expect(gezinme(page).getByRole('button', { name: 'Bildirim' }).locator('em')).toHaveText(/^\d+$/);
  });

  // Gözden geçirme (önizleme 09.12): uzun not sayacı ilk ekrandan itiyordu.
  const UZUN_NOT = 'ORN not: bağlamadan önce aynayı temizle, ikinci bağlamada 0,02 salgı kontrolü yap; çapak alma elle, kenar kırma 0,5x45° her iki yüzde.';
  for (const buyuk of [false, true]) test(`uzun notta sayaç ilk ekranda, notun tamamı Bildirim sekmesinde${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    await ac(page, git, buyuk, { note: UZUN_NOT });
    await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
    await expect(page.getByRole('button', { name: /Bitir/ }).first()).toBeVisible({ timeout: 10_000 });
    // 4696: işlemin iletisi Düzelt satırının yerindedir; uzun notun kartı sayacı itmez.
    await expect(page.locator('.tc-ay1-duzelt-yuva .tc-ay1-geri-al')).toBeVisible();
    await expect(page.locator('.tc-ik-hap b')).toHaveText('Çalışıyor');
    await ilkEkranda(page, page.locator('.tc-sp-sayi').first());
    if (!buyuk) await ilkEkranda(page, page.getByRole('button', { name: /Toplu giriş/ }).first());
    // Notun tamamı Bildirim sekmesinde okunur.
    await gezinme(page).getByRole('button', { name: 'Bildirim' }).click();
    await expect(page.locator('.tc-ay1-gorunum').getByText(UZUN_NOT)).toBeVisible();
  });

  test('%130 yazıda uzun makine kodu üst çubukta öteki düğmelere binmez ve taşmaz; tamamı ipucunda (4610, 4696)', async ({ page, ac: git }) => {
    const KOD = 'ORN-CNC-TORNA-T12-YATAY';
    await ac(page, git, true, { mc: KOD });
    const kutu = page.locator('.tc-kabuk-yuva .tc-ay1-istasyon');
    await expect(kutu.locator('b')).toHaveText(KOD);
    expect(await kutu.getAttribute('title')).toContain(KOD);
    const olc = await kutu.evaluate((e) => ({ ici: Math.max(...[...e.querySelectorAll('b, small')].map((x) => x.getBoundingClientRect().right)) - e.getBoundingClientRect().right, sayfa: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    expect(olc.ici, JSON.stringify(olc)).toBeLessThanOrEqual(0);
    expect(olc.sayfa, JSON.stringify(olc)).toBeLessThanOrEqual(0);
    expect(await ustCubukCakisanlar(page)).toEqual([]);
  });

  // Gözden geçirme 09.12: uzun adlı iş kartı kısa kalır (parça adı en çok iki satır, ayrıntılar tek satır); Aktif iş başlığının alt satırı düz yazı, en çok iki satır.
  const UZUN_IS: Ek = { part: 'ORN FLANŞ GÖVDESİ ÇİFT TARAFLI YATAK KAPAĞI SAĞ UZUN', partNo: 'ORN-MM-000012345-ALT-B', proje: 'ORN-PROJE-UZUN-ADLI-MUSTERI-SIPARISI-7', sonuc: { state: 'running', good: 12 } };
  const satirSayisi = (e: Element) => { const c = getComputedStyle(e); return e.getBoundingClientRect().height / (parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.2); };
  test('%130 yazıda uzun adlı iş kartında parça adı en çok iki satır, ayrıntılar tek satır', async ({ page, ac: git }) => {
    await ac(page, git, true, UZUN_IS);
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    const kart = page.locator('.tc-ay1-is').first();
    await expect(kart).toBeVisible();
    expect(await kart.locator('.tc-ay1-is-parca').evaluate(satirSayisi)).toBeLessThanOrEqual(2.2);
    const ayrinti = await kart.locator('.tc-ay1-is-ayrinti > span').evaluateAll((l) => l.map((e) => ({ y: (e.textContent ?? '').slice(0, 12), h: e.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(e).fontSize) })));
    for (const a of ayrinti) expect(a.h, JSON.stringify(a)).toBeLessThan(a.fs * 2);
    await expect(kart.locator('.tc-ay1-is-ayrinti > span', { hasText: 'ORN-PROJE' })).toHaveCSS('text-overflow', 'ellipsis');
  });

  test('İş ayrıntısı Aktif iş: başlık altındaki parça ve kod satırı düz yazı, en çok iki satır; Kimlik tam yazar', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await ac(page, git, true, UZUN_IS);
    await page.getByRole('button', { name: /^Aktif iş: .* · bilgileri aç$/ }).click();
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı/ });
    await pencere.getByRole('tab', { name: /Aktif iş/ }).click();
    const alt = pencere.locator('.tc-ay1-ai-alt');
    await expect(alt).toBeVisible();
    const r = await alt.evaluate((e) => { const o = document.createElement('span'); o.style.fontFamily = 'var(--font-ana)'; e.append(o); const ana = getComputedStyle(o).fontFamily; o.remove(); return { ff: getComputedStyle(e).fontFamily, ana }; });
    expect(r.ff, JSON.stringify(r)).toBe(r.ana);
    expect(await alt.evaluate(satirSayisi)).toBeLessThanOrEqual(2.2);
    await expect(pencere.getByText('ORN FLANŞ GÖVDESİ ÇİFT TARAFLI YATAK KAPAĞI SAĞ UZUN', { exact: true })).toBeVisible();
  });

  // Arayüz K3 biçim 1-4: İşler kartında makine kodu simgesiyle tek satır (üç nokta); kısaltılmış şeritte ok; Aktif iş satırında ayıraç satır sonunda kalmaz;
  // kısa ekranda şerit gizliyken ünlem durum hapında kalır.
  test('%130 yazıda İşler kartında uzun makine kodu simgesiyle aynı satırda, üç noktayla biter', async ({ page, ac: git }) => {
    await ac(page, git, true, { ...UZUN_IS, mc: 'ORN-CNC-TORNA-T12-YATAY' });
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    const kod = page.locator('.tc-ay1-is').first().locator('.tc-ay1-is-yer-kod');
    await expect(kod).toHaveText('ORN-CNC-TORNA-T12-YATAY');
    const o = await kod.evaluate((e) => {
      const k = e.getBoundingClientRect(), simge = e.parentElement!.querySelector('svg')!.getBoundingClientRect(), kart = e.closest('.tc-ay1-is')!.getBoundingClientRect();
      return { uc: getComputedStyle(e).textOverflow, satir: k.height / parseFloat(getComputedStyle(e).fontSize), ayniSatir: Math.abs((k.top + k.bottom) / 2 - (simge.top + simge.bottom) / 2), pay: kart.right - k.right };
    });
    expect(o.uc).toBe('ellipsis');
    expect(o.satir, JSON.stringify(o)).toBeLessThan(2);
    expect(o.ayniSatir, JSON.stringify(o)).toBeLessThan(6);
    expect(o.pay, JSON.stringify(o)).toBeGreaterThanOrEqual(8);
  });

  test('uzun notun kartı en çok dört satır; tamamı ipucunda, kapat düğmesi kartın içinde', async ({ page, ac: git }) => {
    await ac(page, git, false, { note: UZUN_NOT });
    const kart = page.locator('.tc-ay1-yuzen-kart', { hasText: UZUN_NOT });
    await expect(kart).toBeVisible();
    expect(await kart.locator('.tc-ay1-yuzen-metin').getAttribute('title')).toBe(UZUN_NOT);
    const yazi = await kart.locator('.tc-ay1-yuzen-metin > span').evaluate((e) => ({ h: e.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(e).fontSize) }));
    expect(yazi.h, JSON.stringify(yazi)).toBeLessThanOrEqual(yazi.fs * 5.4);
    const k = (await kart.boundingBox())!, x = (await kart.getByRole('button', { name: 'Bildirimi kapat' }).boundingBox())!;
    expect(x.x + x.width).toBeLessThanOrEqual(k.x + k.width);
  });

  test('İş ayrıntısı Aktif iş: alt satırda ayıraç satır sonunda kalmaz', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await ac(page, git, true, UZUN_IS);
    await page.getByRole('button', { name: /^Aktif iş: .* · bilgileri aç$/ }).click();
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı/ });
    await pencere.getByRole('tab', { name: /Aktif iş/ }).click();
    const kopuk = await pencere.locator('.tc-ay1-ai-alt').evaluate((e) => {
      const n = e.firstChild!, t = n.textContent ?? '', sonuc: number[] = [];
      const ust = (i: number) => { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return Math.round(r.getBoundingClientRect().top); };
      for (let i = t.indexOf('·'); i >= 0; i = t.indexOf('·', i + 1)) if (i + 2 < t.length && ust(i) !== ust(i + 2)) sonuc.push(i);
      return sonuc;
    });
    expect(kopuk).toEqual([]);
  });

  for (const buyuk of [false, true]) test(`uzun üretim emri numarası tireden bölünmez, kartın içinde kalır${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    await ac(page, git, buyuk);
    const o = await page.locator('.tc-ik .tc-ik-alan h2').first().evaluate((h) => {
      h.textContent = 'ORN-UE-2026-000121-KL-10';
      const a = document.createRange(); a.selectNodeContents(h);
      const r = a.getBoundingClientRect(); const k = (h.closest('.tc-ik') as HTMLElement).getBoundingClientRect();
      return { satir: new Set([...a.getClientRects()].map((x) => Math.round(x.top))).size, tasan: Math.max(0, Math.round(r.right - k.right)) };
    });
    expect(o).toEqual({ satir: 1, tasan: 0 });
  });
  test('%130 yazıda vardiya hedefi "İyi parça" etiketinin ve sayının üstüne binmez, kesilmez', async ({ page, ac: git }) => {
    await ac(page, git, true, { sonuc: { state: 'running', good: 12 } });
    const hedef = page.locator('.tc-ik .tc-ay1-vardiya-hedefi');
    await expect(hedef).toBeVisible({ timeout: 15_000 });
    // Ölçü en uzun yazıyla alınır; hedefin değeri günün saatine bağlıdır.
    for (const metin of ['Vardiya hedefi 12 / 40 · 12 geride', 'Hedef yok · başlama kaydı bulunamadı']) {
      const o = await hedef.evaluate((e, m) => {
        const yazi = e.querySelector('span') as HTMLElement;
        yazi.textContent = m;
        const kutu = (s: string) => { const a = document.createRange(); a.selectNodeContents(document.querySelector(s) as Element); return a.getBoundingClientRect(); };
        const h = e.getBoundingClientRect();
        const biner = (r: DOMRect) => r.right > h.left + 1 && r.left < h.right - 1 && r.bottom > h.top + 1 && r.top < h.bottom - 1;
        return { etiket: biner(kutu('.tc-ik .tc-sp-etiket')), sayi: biner(kutu('.tc-ik .tc-sp-sayi')), kesik: yazi.scrollWidth > yazi.clientWidth + 1 };
      }, metin);
      expect(o, metin).toEqual({ etiket: false, sayi: false, kesik: false });
    }
  });
  test('%130 yazıda uzun adlı işte parça adı en çok iki satır, kod satırı kartın içinde, sayaç ilk ekranda', async ({ page, ac: git }) => {
    await ac(page, git, true, UZUN_IS);
    const kart = page.locator('.tc-ik');
    await expect(kart.locator('.tc-ik-ad')).toBeVisible();
    expect(await kart.locator('.tc-ik-ad').evaluate(satirSayisi)).toBeLessThanOrEqual(2.2);
    const sag = await kart.evaluate((k) => Math.max(...[...k.querySelectorAll('.tc-ik-ikincil > span')].map((e) => e.getBoundingClientRect().right)) - k.getBoundingClientRect().right);
    expect(sag).toBeLessThanOrEqual(0);
    await ilkEkranda(page, page.locator('.tc-sp-sayi').first());
  });

  test('kısa ekranda da uyarı yüzen kartta ve Bildirim sekmesinin sayısında; sayaç ilk ekranda', async ({ page, ac: git }) => {
    await page.setViewportSize({ width: 360, height: 628 });
    await ac(page, git, false, { note: UZUN_NOT });
    await expect(page.locator('.tc-ay1-yuzen-kart', { hasText: UZUN_NOT })).toBeVisible();
    await expect(gezinme(page).getByRole('button', { name: 'Bildirim' }).locator('em')).toHaveText(/^\d+$/);
    await ilkEkranda(page, page.locator('.tc-sp-sayi').first());
  });

  test('bekleyen işte Şimdi kartında "İşi başlat" tekrarı yok; boş Şimdi yer tutmaz, uyarısız işte kart yok', async ({ page, ac: git }) => {
    await ac(page, git);
    await expect(page.getByRole('button', { name: /İşi Başlat/ }).first()).toBeVisible();
    await expect(page.locator('.tc-ay1-uretim .tc-ay1-simdi')).toHaveCount(0);
    await expect(page.locator('.tc-ay1-yuzen')).toHaveCount(0);
  });

  // G, 4564 a: emir bağı olmayan işte sepet ve girdi okunmaz; tüp çizilmez, yer tutmaz.
  test('emir bağı olmayan işte tüp yok', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await ac(page, git);
    await expect(page.locator('.tc-sp').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.tc-ay1-sayac .tc-sp-tupler')).toHaveCount(0);
  });

  // V4: sayaç sayısı ölçülü (başlık yazısı x1,4); hedef ve alt yazı sayıdan küçük.
  test('telefonda sayaç sayısı başlık yazısının 1,4 katı', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await ac(page, git);
    const o = await page.locator('.tc-ay1-uretim .tc-sp').first().evaluate((sp) => {
      const px = (e: Element | null) => (e ? parseFloat(getComputedStyle(e).fontSize) : NaN);
      const olcu = document.createElement('span'); olcu.style.fontSize = 'calc(var(--yazi-baslik) * 1.4)'; sp.append(olcu);
      const beklenen = px(olcu); olcu.remove();
      return { sayi: px(sp.querySelector('.tc-sp-sayi')), beklenen, hedef: px(sp.querySelector('.tc-sp-hedef')), alt: px(sp.querySelector('.tc-sp-alt')) };
    });
    expect(Math.abs(o.sayi - o.beklenen), `sayı ${String(o.sayi)} px, beklenen ${String(o.beklenen)} px`).toBeLessThan(1);
    expect(o.hedef).toBeLessThan(o.sayi);
    expect(o.alt).toBeLessThan(o.sayi);
  });

  for (const buyuk of [false, true]) test(`iş sürerken İyi parça sayısı${buyuk ? '' : ', Toplu giriş'} ve Durdur kaydırmadan görünür${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    await ac(page, git, buyuk);
    await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
    await expect(page.getByRole('button', { name: /Bitir/ }).first()).toBeVisible({ timeout: 10_000 });
    await ilkEkranda(page, page.locator('.tc-sp-sayi').first());
    const durdur = (await page.locator('.tc-ay1-alt').getByRole('button', { name: 'Durdur' }).boundingBox())!;
    expect(durdur.y + durdur.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    // Hedef dolmadan bitirme seyrektir: çubukta değil, İşim'in sonundaki Diğer satırındadır (4870).
    const bitir = page.getByRole('group', { name: 'Diğer' }).getByRole('button', { name: /^Bitir/ });
    // Deneme tıklaması: kaydırınca alttaki çubuğun arkasında kalmaz.
    await bitir.click({ trial: true });
    if (!buyuk) await ilkEkranda(page, page.getByRole('button', { name: /Toplu giriş/ }).first());
  });

  test('iki tüp sayacın altında yan yana (normal ve %130 yazı)', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    for (const buyuk of [false, true]) {
      if (buyuk) await page.unrouteAll({ behavior: 'ignoreErrors' });
      await emirliAc(page, git, buyuk);
      const tupler = page.locator('.tc-ay1-sayac .tc-sp-tup');
      await expect(tupler).toHaveCount(2, { timeout: 15_000 });
      const [g, c] = [(await tupler.nth(0).boundingBox())!, (await tupler.nth(1).boundingBox())!];
      expect(Math.abs(g.y - c.y), buyuk ? '%130' : 'normal').toBeLessThan(2);
      if (!buyuk) await ilkEkranda(page, tupler.last());
    }
  });

  // V5, 4564 a: tüp adı ve lejant yazıları kesilmez (normal ve %130); ilk tüp sayaçla aynı sol kenarda.
  test('tüp adları kesilmez; ilk tüp sayaçla aynı sol kenarda', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    for (const buyuk of [false, true]) {
      if (buyuk) await page.unrouteAll({ behavior: 'ignoreErrors' });
      await emirliAc(page, git, buyuk);
      const tupler = page.locator('.tc-ay1-sayac .tc-sp-tup');
      await expect(tupler).toHaveCount(2, { timeout: 15_000 });
      const kesik = await tupler.evaluateAll((l) => l.flatMap((t) => [...t.querySelectorAll<HTMLElement>('.tc-sp-tup-ad, .tc-sp-tup-lejant > span')])
        .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      expect(kesik, buyuk ? '%130' : 'normal').toEqual([]);
      const ilk = (await tupler.first().boundingBox())!;
      const sayac = (await page.locator('.tc-ay1-uretim .tc-ay1-sayac').boundingBox())!;
      expect(Math.abs(ilk.x - sayac.x), 'sol kenar').toBeLessThan(sayac.width / 4);
    }
  });

  // V7: tam ekranda hiçbir metin kutusundan taşmaz (360 ve %130).
  for (const buyuk of [false, true]) test(`tam ekranda metin taşmaz${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    await emirliAc(page, git, buyuk);
    await page.waitForTimeout(800);
    const tasan = await page.locator('.tc-ay1-uretim').evaluate((u) => [...u.querySelectorAll<HTMLElement>('*')]
      // Kesilmesi bilinçli kutular (üç nokta) kendi testlerinde, sayı rozeti simgenin köşesine bilerek biner; burada kutusundan dışarı taşan (görünür taşma) aranır.
      .filter((e) => { const st = getComputedStyle(e); return (e.textContent ?? '').trim() !== '' && !e.matches('.tc-ay1-is-adimi-simge') && st.overflowX === 'visible' && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1; })
      .map((e) => `${e.className}: ${e.textContent ?? ''}`));
    expect(tasan).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  // V7 düzeltme yetkili rolde: −1 satırı (İyi −1, Hurda −1, Toplu giriş) iş sürerken de taşmaz; %130'da yazı iki satıra iner.
  test.describe('düzeltme yetkili', () => {
    test.use({ hesap: 'ornek.yonetici' });
    for (const buyuk of [false, true]) test(`−1 satırı kutusundan taşmaz${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
      await ac(page, git, buyuk);
      await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
      const satir = page.locator('.tc-ay1-uretim .tc-ay1-tuslar');
      await expect(satir.getByRole('button', { name: 'İyi parça eksi bir' })).toBeVisible({ timeout: 10_000 });
      const tasan = await satir.getByRole('button').evaluateAll((l) => l.filter((b) => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1).map((b) => b.textContent));
      expect(tasan).toEqual([]);
      const s = (await satir.boundingBox())!;
      for (const b of await satir.getByRole('button').all()) { const k = (await b.boundingBox())!; expect(k.x + k.width).toBeLessThanOrEqual(s.x + s.width + 1); }
      // Arayüz tur 2 (b1): eksi yazıda var, simgesi gizli (çift eksi yok); normal yazıda her düğme tek satır, yükseklikleri eşit.
      await expect(satir.locator('.tc-ay1-tus[data-duzeltme] .tc-simge:visible')).toHaveCount(0);
      if (!buyuk) {
        const satirlar = await satir.getByRole('button').evaluateAll((l) => l.map((b) => {
          // Yalnız yazı düğümleri: simgenin kutusu satır sayılmaz.
          const ust = new Set([...b.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).flatMap((n) => {
            const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()];
          }).filter((k) => k.width > 1).map((k) => Math.round(k.y / 4)));
          return { yazi: b.textContent, satir: ust.size, h: Math.round(b.getBoundingClientRect().height) };
        }));
        for (const x of satirlar) expect(x.satir, JSON.stringify(satirlar)).toBe(1);
        expect(new Set(satirlar.map((x) => x.h)).size, JSON.stringify(satirlar)).toBe(1);
      }
    });
  });

  // M15: 360x780'de sayaç, tüpler ve Toplu giriş kaydırmadan görünür. Emir bağlı sahte iş başlatılamaz (refakat kartı ister); iş sürerken
  // sayaç, Toplu giriş ve Bitir ölçümü yukarıdaki emirsiz işte. Bekleyen ve süren işte tam ekranın yüksekliği aynıdır (Şimdi bandı ince).
  test('emir bağlı işte sayaç, tüpler ve Toplu giriş ilk ekranda', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await emirliAc(page, git);
    const tupler = page.locator('.tc-ay1-sayac .tc-sp-tup');
    await expect(tupler).toHaveCount(2, { timeout: 15_000 });
    await ilkEkranda(page, page.locator('.tc-sp-sayi').first());
    await ilkEkranda(page, tupler.last());
    await ilkEkranda(page, page.getByRole('button', { name: /Toplu giriş/ }).first());
  });

  // 4698 (kullanıcı 22.12): telefonda Teslim al vardı, Teslim et yoktu. İkisi de yazıyla, kısa ekranda tezgâh şeridi
  // varken bile kaydırmadan görünür; Teslim et, çıkanı başta açar ve gönderme düğmesi ilk ekrandadır.
  for (const [en, boy, serit] of [[360, 780, false], [412, 720, true]] as const) test(`Teslim al ve Teslim et yazar, ilk ekranda; Teslim et Gönder'i açar (${String(en)}x${String(boy)}${serit ? ', tezgâh şeridiyle' : ''})`, async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await page.setViewportSize({ width: en, height: boy });
    if (serit) await page.route('**/api/tezgah-baglantisi/makine-seridi/*', (r) => r.fulfill({ json: { esli: true, cihazAdi: 'ORN-T01', durum: 'baglanti_yok', program: null, alarm: null,
      tezgah: null, terminal: 8, fark: null, durumSn: null, okunduSn: null, eski: true, okumaUyarisi: true, sonCevrimSn: null, isEmriId: 99301, yazilabilir: false, dusulebilir: false, durus: null } }));
    await emirliAc(page, git);
    await page.route(/\/api\/stok\/teslim-kutusu\/istasyon-sepetleri(\?.*)?$/, (r) => r.fulfill({ json: { ...SEPET, cikan: [{ ...SEPET.cikan[0], partiEtiketi: null, yolda: '0', uretimEmriId: 9904,
      getiren: null, gelis: null, koken: 'uretim', sonraki: { istasyonId: 9902, kod: 'ORN-FREZE-1', ad: 'ORN Freze 1', opNo: 70 }, sonrakiYok: null }] } }));
    await page.route(/\/api\/stok\/teslim-kutusu\/sepet\/gelecek(\?.*)?$/, (r) => r.fulfill({ json: { satirlar: [] } }));
    await page.route(/\/api\/stok\/teslim-kutusu\/sepet(\?.*)?$/, (r) => r.fulfill({ json: { istasyon: SEPET.istasyon, emirler: [], satirlar: [{ ...SEPET.cikan[0], partiEtiketi: null, yolda: '0', uretimEmriId: 9904,
      getiren: null, gelis: null, koken: 'uretim', sonraki: { istasyonId: 9902, kod: 'ORN-FREZE-1', ad: 'ORN Freze 1', opNo: 70 }, sonrakiYok: null }] } }));
    await page.reload();
    if (serit) await expect(page.locator('section[aria-label="Tezgâh"]')).toBeVisible({ timeout: 15_000 });
    for (const [tup, yazi] of [[/^Teslim al: giren/, 'Teslim al'], [/^Teslim et: çıkan/, 'Teslim et']] as const) {
      const eylem = page.getByRole('button', { name: tup }).getByText(yazi, { exact: true });
      await expect(eylem).toHaveAttribute('data-hazir', 'true', { timeout: 15_000 });
      // Alçak telefonda malzeme görevi ve tezgâh şeridi tüpleri aşağı iter; aynı iki görünümü iş adımları ilk ekranda açar.
      if (!serit) await ilkEkranda(page, eylem);
    }
    for (const ad of [/^Malzeme/, /^Gönder/]) await ilkEkranda(page, page.getByRole('navigation', { name: 'İş adımları' }).getByRole('button', { name: ad }));
    const et = page.getByRole('button', { name: /^Teslim et: çıkan/ });
    await et.click();
    await expect(page.getByRole('heading', { name: 'Gönder', exact: true })).toBeVisible();
    await expect(page.locator('.tc-ay1-malzeme').getByRole('button', { name: /^Gönder: / }).first()).toBeInViewport({ ratio: 1 });
  });

  // W2 (V3): iş sürerken Şimdi bandı (sıradaki işe hazırlan) ince: en çok 52 px, düğmesi bandın sağ yarısında.
  test('iş sürerken Şimdi bandı ince, düğmesi sağda', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await ac(page, git);
    await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
    const bant = page.locator('.tc-ay1-uretim .tc-ay1-simdi:not([data-bos])');
    await expect(bant).toBeVisible({ timeout: 10_000 });
    const k = (await bant.boundingBox())!;
    expect(k.height).toBeLessThanOrEqual(52);
    const d = await bant.getByRole('button').first().boundingBox();
    expect(d, 'bantta düğme').not.toBeNull();
    expect(d!.x + d!.width / 2).toBeGreaterThan(k.x + k.width / 2);
  });

  test('İşler\'de başka işe dokununca tam ekranda önizleme (Dön / Bu işe geç); Dön ekrandaki işe getirir', async ({ page, ac: git }) => {
    // İki işin parça adı ayrıdır: kart ekrandaki işin değil, seçilen işin adını yazar.
    await ac(page, git, false, { ikinciParca: 'ORN KAPAK' });
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    await page.getByText('ORN-UE-00292').first().click();
    const kart = page.getByRole('region', { name: 'Önizleme: ORN KAPAK', exact: true });
    await expect(kart).toBeVisible({ timeout: 10_000 });
    for (const yazi of ['ORN KAPAK', 'ORN-UE-00292', 'Op 70 · Tornalama ve delik delme']) await expect(kart.getByText(yazi, { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(kart.getByRole('button', { name: 'Bu işe geç' })).toBeVisible();
    // Altındaki kart hâlâ ekrandaki iştir.
    const ekrandaki = page.locator('.tc-ik:not(.tc-ik-onizleme)');
    await expect(ekrandaki).toContainText('ORN FLANŞ');
    await expect(ekrandaki).toContainText('Op 60');
    await kart.getByRole('button', { name: 'Ekrandakine dön' }).click();
    await expect(kart).toHaveCount(0);
    await expect(page.locator('.tc-ik')).toContainText('Op 60');
  });

  // 4773: önizleme açıkken düğmelerin yazdığı iş düğmelerin üstünde yazar. Uzun ad iki satırda kesilir, emir no kesilmez; sayfanın sonu satırın altında kalmaz.
  for (const buyuk of [false, true]) test(`önizlemede düğmelerin yazdığı iş düğmelerin üstünde, taşma yok${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    const uzun = 'ORN KROM KAPLAMALI PASLANMAZ ÇELİK BAĞLANTI FLANŞI GÖVDESİ SOL TARAF İÇİN UZATILMIŞ TİP';
    await ac(page, git, buyuk, { part: uzun, ikinciParca: 'ORN KAPAK', sonuc: { state: 'running', good: 12 } });
    const alt = page.locator('.tc-ay1-alt');
    const eylemler = page.getByRole('group', { name: 'İş eylemleri' });
    await expect(eylemler.getByRole('button', { name: 'İyi +1' })).toBeVisible({ timeout: 15_000 });
    const pay = () => page.locator('.tc-ay1-dar[data-uygulama]:not(.tc-ay1-kabukta)').evaluate((d) => Number.parseFloat(getComputedStyle(d).paddingBlockEnd));
    const boy = async () => (await alt.boundingBox())!.height;
    const [onceki, oncekiBoy] = [await pay(), await boy()];
    await gezinme(page).getByRole('button', { name: 'Sıradaki' }).click();
    await page.getByText('ORN-UE-00292').first().click();
    const satir = alt.getByRole('note');
    await expect(satir).toBeInViewport({ ratio: 1 });
    await expect(satir.getByText('ORN-UE-00291', { exact: true })).toBeInViewport({ ratio: 1 });
    const olcu = await satir.locator('.tc-ik-yazilan-ad').evaluate((d) => ({ satir: Math.round(d.clientHeight / Number.parseFloat(getComputedStyle(d).lineHeight)), kesik: d.scrollHeight > d.clientHeight + 1 }));
    expect(olcu).toEqual({ satir: 2, kesik: true });
    const [s, e] = [(await satir.boundingBox())!, (await eylemler.boundingBox())!];
    expect(s.y + s.height).toBeLessThanOrEqual(e.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Alt pay bölgenin yeni boyunu izler: sona inince son öğe satırın üstünde kalır.
    await expect.poll(async () => Math.abs(await pay() - onceki - (await boy() - oncekiBoy))).toBeLessThanOrEqual(1);
    expect(await boy()).toBeGreaterThan(oncekiBoy);
    const son = page.locator('.tc-ay1-uretim > *').last();
    await page.evaluate(() => { for (const d of document.querySelectorAll('*')) if (d.scrollHeight > d.clientHeight) d.scrollTop = d.scrollHeight; });
    await expect.poll(async () => { const k = (await son.boundingBox())!; return k.y + k.height - (await alt.boundingBox())!.y; }).toBeLessThanOrEqual(1);
    await page.getByRole('region', { name: 'Önizleme: ORN KAPAK' }).getByRole('button', { name: 'Ekrandakine dön' }).click();
    await expect(satir).toHaveCount(0);
    await expect.poll(async () => Math.abs(await pay() - onceki)).toBeLessThanOrEqual(1);
  });
});

// 4294 (M14) tek tuş: üst sırada geniş tuş (4649 a: yuvarlak Duraklat yok), altında ikincil küçük düğmeler; çalışmayan düğme yok.
test.describe('tek tuş (M14)', () => {
  test.beforeEach(({}, bilgi) => { test.skip(bilgi.project.name !== 'g360', 'telefon düzeni'); });
  const grup = (page: Page) => page.locator('.tc-ay1-alt').getByRole('group', { name: 'İş eylemleri' });
  const adlar = (page: Page, sira: string) => grup(page).locator(`${sira} button`).evaluateAll((l) => l.map((b) => b.getAttribute('aria-label') ?? (b.textContent ?? '').trim()));

  test('bekleyen işte geniş İşi Başlat, altında Hazırlık ve Sorun bildir; geniş tuş üstte büyük, ikincil düğme dokunma ölçüsünde', async ({ page, ac: git }) => {
    await ac(page, git);
    expect(await adlar(page, '.tc-ay1-tektus-genis')).toEqual(['İşi Başlat']);
    expect(await adlar(page, '.tc-ay1-tektus-alt')).toEqual(['Hazırlık', 'Sorun bildir']);
    await expect(grup(page).getByRole('button', { name: /Bitir|İyi \+1|Hurda/ })).toHaveCount(0);
    const genis = (await grup(page).getByRole('button', { name: 'İşi Başlat' }).boundingBox())!;
    const ikincil = (await grup(page).getByRole('button', { name: 'Hazırlık' }).boundingBox())!;
    expect(genis.height).toBeGreaterThanOrEqual(56);
    expect(genis.height).toBeGreaterThan(ikincil.height);
    expect(ikincil.height).toBeGreaterThanOrEqual(44);
    expect(genis.y + genis.height).toBeLessThanOrEqual(ikincil.y);
  });

  for (const buyuk of [false, true]) test(`iş sürerken geniş İyi +1 (Duraklat yok, 4649 a), altta Hurda +1, Durdur, Sorun bildir; taşma yok${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    await ac(page, git, buyuk);
    await grup(page).getByRole('button', { name: 'İşi Başlat' }).click();
    const iyi = grup(page).locator('.tc-ay1-tektus-genis').getByRole('button', { name: 'İyi +1' });
    await expect(iyi).toBeVisible({ timeout: 10_000 });
    expect(await adlar(page, '.tc-ay1-tektus-yuvarlak')).toEqual([]);
    await expect(grup(page).getByRole('button', { name: /Duraklat/ })).toHaveCount(0);
    expect(await adlar(page, '.tc-ay1-tektus-alt')).toEqual(['Hurda +1', 'Durdur', 'Sorun bildir']);
    // Geniş İyi +1 üst satırı tek başına doldurur.
    const i = (await iyi.boundingBox())!, ust = (await grup(page).locator('.tc-ay1-tektus-ust').boundingBox())!;
    expect(ust.x + ust.width - (i.x + i.width), 'İyi +1 sağ uçta').toBeLessThanOrEqual(2);
    // Etiketler düğmeden taşmaz (%130'da iki satıra iner), düğmeler ekranın içinde.
    const tasan = await grup(page).locator('button').evaluateAll((l) => l.filter((b) => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1).map((b) => b.textContent));
    expect(tasan).toEqual([]);
    for (const b of await grup(page).locator('button').all()) {
      const k = (await b.boundingBox())!;
      expect(k.x).toBeGreaterThanOrEqual(0);
      expect(k.x + k.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    // Geniş tuş sayımı gönderir. Örnek paketin emir bağı yok: sunucu sayımı reddeder ve sayı geri alınır; ölçülen sayım isteğidir.
    const sayim = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/kayitlar/counts/ekle'));
    await iyi.click();
    await sayim;
  });

  // Gözden geçirme 09.12: hedef dolunca geniş tuştaki Bitir öteki ana tuşlar gibi dolu renktir (çerçeveli değil).
  test('hedef dolunca geniş Bitir dolu renkte, yazısı zeminden ayrılır', async ({ page, ac: git }) => {
    await ac(page, git, false, { sonuc: { state: 'running', good: 40 } });
    const bitir = grup(page).locator('.tc-ay1-tektus-genis').getByRole('button', { name: /^Hedef doldu, işi bitir/ });
    await expect(bitir).toBeVisible({ timeout: 15_000 });
    const r = await bitir.evaluate((b) => { const c = getComputedStyle(b); return { zemin: c.backgroundColor, kenar: c.borderTopColor, yazi: c.color }; });
    expect(r.zemin, JSON.stringify(r)).toBe(r.kenar);
    expect(r.yazi, JSON.stringify(r)).not.toBe(r.zemin);
  });

  // Gözden geçirme 09.12: %130 yazıda alt sıradaki düğme adları tek satır (simge üstte); iki kelimelik Sorun bildir iki satıra iner.
  test('%130 yazıda alt sıradaki düğme adları kelime ortasından bölünmez', async ({ page, ac: git }) => {
    await ac(page, git, true, { sonuc: { state: 'running', good: 12 } });
    await expect(grup(page).getByRole('button', { name: 'Hurda +1' })).toBeVisible({ timeout: 15_000 });
    const satirlar = await grup(page).locator('.tc-ay1-tektus-alt > .tc-ay1-tektus-dugme').evaluateAll((l) => l.map((b) => {
      const yazi = [...b.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim());
      const r = document.createRange(); r.setStartBefore(yazi[0]!); r.setEndAfter(yazi[yazi.length - 1]!);
      return `${(b.textContent ?? '').trim()}:${String(new Set([...r.getClientRects()].filter((k) => k.width > 1).map((k) => Math.round(k.top))).size)}`;
    }));
    expect(satirlar).toEqual(['Hurda +1:1', 'Durdur:1', 'Sorun bildir:2']);
  });

  // 4649 1a: Duraklat tuşu yok; eskiden duraklatılmış açık işte bir kez geniş Devam Et görünür.
  test('eskiden duraklatılmış işte geniş Devam Et; Bitir Diğer satırında', async ({ page, ac: git }) => {
    await ac(page, git, false, { sonuc: { state: 'paused', good: 3 } });
    await expect(grup(page).locator('.tc-ay1-tektus-genis').getByRole('button', { name: 'Devam Et' })).toBeVisible({ timeout: 10_000 });
    expect(await adlar(page, '.tc-ay1-tektus-yuvarlak')).toEqual([]);
    const alt = await adlar(page, '.tc-ay1-tektus-alt');
    await expect(page.getByRole('group', { name: 'Diğer' }).getByRole('button', { name: /^Bitir/ })).toBeVisible();
    expect(alt).not.toContain('Durdur');
    await expect(grup(page).getByRole('button', { name: /^(İyi \+1|Duraklat)$/ })).toHaveCount(0);
    // Şimdi bandı "Devam et"i ikinci kez söylemez (geniş tuşta var).
    await expect(page.locator('.tc-ay1-uretim .tc-ay1-simdi:visible')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Devam [Ee]t$/ })).toHaveCount(1);
  });

  // Arayüz b1: emir bağlı işte hatalı sayısı okunmadıysa "—" nötr renkte (kırmızı değil), nedeni ipucunda.
  test('hatalı sayısı okunmadığında "—" nötr renkte ve ipucu taşır', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await emirliAc(page, git);
    const yan = page.locator('.tc-ay1-uretim .tc-sp-yan[data-bos]');
    await expect(yan).toHaveAttribute('title', 'Hatalı sayısı okunamadı');
    const renk = await yan.locator('b').evaluate((b) => {
      const ol = (r: string) => { const e = document.createElement('span'); e.style.color = r; b.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
      return { b: getComputedStyle(b).color, soluk: ol('var(--muted)'), kirmizi: ol('var(--stop)') };
    });
    expect(renk.b).toBe(renk.soluk);
    expect(renk.b).not.toBe(renk.kirmizi);
  });

  // Arayüz b2: 360'ta tüp yazıları tüpün iç kenarına değmez (iç pay).
  test('tüp yazısı tüpün iç kenarına değmez', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon');
    await emirliAc(page, git);
    const tupler = page.locator('.tc-ay1-sayac .tc-sp-tup');
    await expect(tupler).toHaveCount(2, { timeout: 15_000 });
    const pay = await tupler.evaluateAll((l) => l.flatMap((t) => [...t.querySelectorAll('.tc-sp-tup-ad, .tc-sp-tup-lejant > span')].map((ad) => {
      const r = document.createRange(); r.selectNodeContents(ad);
      const yazi = r.getBoundingClientRect(), kutu = t.getBoundingClientRect(), kenar = parseFloat(getComputedStyle(t).borderRightWidth);
      return Math.round((kutu.right - kenar - yazi.right) * 10) / 10;
    })));
    for (const p of pay) expect(p, JSON.stringify(pay)).toBeGreaterThanOrEqual(4);
  });
});

// 4870: dik tablet telefonla aynı dört sekmededir, İşim iki sütundur. Parça, emir, sayaç ve ana tuş ilk ekrandadır.
test.describe('dik tablet (4870)', () => {
  test.beforeEach(({}, bilgi) => { test.skip(bilgi.project.name !== 'g768', 'yalnız dik tablet'); });
  async function tabletAc(page: Page, git: (yol: string) => Promise<void>, buyuk = false): Promise<void> {
    const t = String(Date.now());
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1, govde: { ...paket(n), id: `${t}-${String(n)}` } })) } }));
    await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
    await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: `${t}-1`, surum: 1,
      govde: { id: `${t}-1`, no: 'ORN-UE-00291', state: 'running', good: 12, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }));
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    if (buyuk) await yazi130(page);
    await git('/uretim-terminali');
    await expect(page.locator('.tc-ik')).toContainText('Op 60', { timeout: 20_000 });
  }

  for (const buyuk of [false, true]) test(`dört sekme; parça, emir, sayaç ve İyi +1 kaydırmadan görünür, yazı taşmaz${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
    await tabletAc(page, git, buyuk);
    await expect(gezinme(page).getByRole('button')).toHaveText(['İşim', 'Resim ve ölçü', /^\d*Sıradaki$/, /^\d*Bildirim$/]);
    const kart = page.locator('.tc-ik');
    for (const y of ['ORN FLANŞ', 'ORN-UE-00291']) await expect(kart.getByText(y, { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.tc-ay1-alt').getByRole('button', { name: /İyi \+1/ })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.tc-sp-sayi').first()).toBeInViewport({ ratio: 1 });
    // Kesilmesi bilinçli kutular (üç nokta) ve simgenin köşesine binen sayı rozeti dışında hiçbir yazı kutusundan taşmaz.
    const tasan = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tc-ay1-uretim *, .tc-ay1-alt *')]
      .filter((e) => getComputedStyle(e).overflowX === 'visible' && !e.matches('.tc-ay1-is-adimi-simge, .tc-ay1-alt-simge') && (e.textContent ?? '').trim() !== '' && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className}: ${e.textContent ?? ''}`));
    expect(tasan).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('Özetim ve Uzak mod Hesap menüsünden açılır', async ({ page, ac: git }) => {
    await tabletAc(page, git);
    await page.getByRole('button', { name: 'Hesap' }).click();
    await expect(page.getByRole('menuitem', { name: 'Uzak mod' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Özetim' }).click();
    await expect(page.getByText('Kendi özetin').first()).toBeVisible();
  });
});

test('geniş ekranda uygulama düzeni yok (bugünkü terminal)', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'yalnız geniş');
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: t, surum: 1, govde: { ...paket(1), id: t } }] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  await expect(page.getByText('Op 60 · Tornalama ve delik delme').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.tc-ay1-dar[data-uygulama]')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Şimdiki iş' })).toHaveCount(0);
  // Tek zil yalnız telefonda: genişte kabuğun sistem zili yerinde.
  await expect(page.locator('.tc-kabuk .tc-bildirim-zil')).toBeVisible();
});

// 21.12 kullanıcı: genişte üst çubuktaki saat kutusu beyaz ve hizasızdı. Kutu öteki üst kutularla aynı zeminde, aynı boyda ve aynı hizada.
test('geniş ekranda saat kutusu üst çubuğun öteki kutularıyla aynı zemin, boy ve hizada', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'yalnız geniş');
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: t, surum: 1, govde: { ...paket(1), id: t } }] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  const saat = page.locator('.tc-kabuk-ust .tc-ay1-saat-buyuk');
  const yer = page.locator('.tc-kabuk-ust .tc-ay1-yer').first();
  await expect(saat).toBeVisible({ timeout: 20_000 });
  const [s, y] = [(await saat.boundingBox())!, (await yer.boundingBox())!];
  expect(Math.abs(s.height - y.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(s.y - y.y)).toBeLessThanOrEqual(1);
  const zemin = (l: typeof saat) => l.evaluate((d) => getComputedStyle(d).backgroundColor);
  expect(await zemin(saat)).toBe(await zemin(yer));
});

// Gözden geçirme 09.12: genişte "Sıradaki işe hazırlan" şeridinde (numune şeridi yokken) "Hazırla" düğmesi daralıp yazısı kapat düğmesine biniyordu.
test('geniş ekranda Şimdi şeridinin düğmeleri üst üste binmez, yazıları taşmaz', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'yalnız geniş');
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1, govde: { ...paket(n), id: `${t}-${String(n)}` } })) } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  // İlk iş sürüyor ve bitmesine az kaldı: Şimdi şeridi sıradaki işe hazırlanmayı önerir (Hazırla + Sonra hatırlat).
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: `${t}-1`, surum: 1,
    govde: { id: `${t}-1`, no: 'ORN-UE-00291', state: 'running', good: 12, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  const gorev = page.locator('.tc-ay1-simdi > .tc-ay1-gorev').filter({ hasText: 'Sıradaki işe hazırlan' });
  await expect(gorev.getByRole('button', { name: /Hazırla/ })).toBeVisible({ timeout: 20_000 });
  const kutular = await gorev.locator(':scope > button, :scope > .tc-dugme').evaluateAll((l) => l.map((b) => ({ ad: b.getAttribute('aria-label') ?? (b.textContent ?? '').trim(), sol: b.getBoundingClientRect().left, sag: b.getBoundingClientRect().right, tasar: b.scrollWidth > b.clientWidth + 1 })));
  expect(kutular.length, JSON.stringify(kutular)).toBeGreaterThanOrEqual(2);
  for (const k of kutular) expect(k.tasar, JSON.stringify(k)).toBe(false);
  for (let i = 1; i < kutular.length; i++) expect(kutular[i]!.sol, JSON.stringify(kutular)).toBeGreaterThanOrEqual(kutular[i - 1]!.sag);
});

// Gözden geçirme 09.12: 1280'de (kabuk menüsü açık) terminal şeridi kabuğun üst çubuğundaki zil ve hesap düğmelerine taşıyordu; saat zilin üstüne biniyordu.
for (const mc of [null, 'ORN-CNC-TORNA-T12-YATAY']) test(`geniş ekranda üst şerit kabuğun düğmelerine taşmaz, saat zile binmez${mc ? ' (uzun makine kodu)' : ''}`, async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'yalnız geniş');
  if (mc) {
    const t = String(Date.now());
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1, govde: { ...paket(n), mc, id: `${t}-${String(n)}` } })) } }));
    await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  }
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  const saat = page.locator('.tc-ay1-kabukta .tc-ay1-saat');
  await expect(saat).toBeVisible({ timeout: 20_000 });
  if (mc) await expect(page.locator('.tc-ay1-kabukta').getByText(mc)).toBeVisible({ timeout: 15_000 });
  const o = await saat.evaluate((e) => {
    const serit = e.closest('header')!, zil = document.querySelector('.tc-bildirim-zil');
    return { tasma: serit.scrollWidth - serit.clientWidth, saatSag: e.getBoundingClientRect().right, zilSol: zil ? zil.getBoundingClientRect().left : Infinity };
  });
  expect(o.tasma, JSON.stringify(o)).toBeLessThanOrEqual(0);
  expect(o.saatSag, JSON.stringify(o)).toBeLessThanOrEqual(o.zilSol);
});

// 4870: ipucu dokunmatikte açılmaz; kimin adıyla çalışıldığı her ölçüde Hesap'a dokununca görünür.
for (const buyuk of [false, true]) test(`Hesap menüsünün başında kişinin tam adı ve vardiyası yazar, kesilmez${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }) => {
  if (buyuk) await yazi130(page);
  await git('/uretim-terminali');
  await page.getByRole('button', { name: 'Hesap' }).click({ timeout: 20_000 });
  const bas = page.getByRole('menu', { name: 'Hesap' }).locator('.tc-menu-bilgi');
  await expect(bas).toBeInViewport({ ratio: 1 });
  await expect(bas.locator('b')).toHaveText(/^Örnek Operatör/);
  await expect(bas.locator('small')).toHaveText(/^Vardiya /);
  expect(await bas.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

// 4870: olağan kodlar kısalmaz (3392) ve yazılan kişi adı yarım kalmaz; ad sığmayan boyda hiç yazılmaz, baş harfleri hesap düğmesindedir.
for (const en of [1024, 1180, 1280, 1366, 1440, 1600]) test(`${String(en)} genişlikte üst çubukta istasyon, makine ve kişi adı kesilmez`, async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
  await page.setViewportSize({ width: en, height: 800 });
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: t, surum: 1, govde: { ...paket(1), id: t } }] } }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  const kodlar = page.locator('.tc-ay1-kabukta .tc-ay1-yer-kod');
  await expect(kodlar).toHaveCount(2, { timeout: 20_000 });
  const kesik = await page.locator('.tc-ay1-kabukta :is(.tc-ay1-yer-kod, .tc-ay1-kisi-kalem b)').evaluateAll((l) => l.filter((e) => {
    // Tarayıcı bir pikselin kesri eksik kalınca da üç nokta koyar; scrollWidth tam sayıdır, bunu görmez.
    const r = document.createRange();
    r.selectNodeContents(e);
    return e.clientWidth > 0 && r.getBoundingClientRect().width > e.getBoundingClientRect().width + 0.01;
  }).map((e) => e.textContent));
  expect(kesik).toEqual([]);
});

// 5030: vardiya yazısı yer kalmayınca kısalır; bağlantı durumu altında kendi satırındadır, yazıya binmez ve kutudan taşıp kesilmez.
for (const [en, buyuk] of [[1440, false], [1600, false], [1920, false], [1920, true]] as const) test(`${String(en)} genişlikte${buyuk ? ' %130 yazıda' : ''} bağlantı durumu vardiya yazısına binmez, kesilmez (5030)`, async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
  await page.setViewportSize({ width: en, height: 900 });
  if (buyuk) await yazi130(page);
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  const saat = page.locator('.tc-ay1-kabukta .tc-ay1-saat-buyuk');
  await expect(saat.locator('.tc-rozet')).toBeVisible({ timeout: 20_000 });
  const [kutu, yazi, durum] = [(await saat.boundingBox())!, (await saat.locator('small').boundingBox())!, (await saat.locator('.tc-rozet').boundingBox())!];
  const olcu = JSON.stringify({ kutu, yazi, durum });
  expect(durum.y, olcu).toBeGreaterThanOrEqual(yazi.y + yazi.height - 1);
  expect(durum.x, olcu).toBeGreaterThanOrEqual(kutu.x);
  for (const ic of [yazi, durum]) {
    expect(ic.x + ic.width, olcu).toBeLessThanOrEqual(kutu.x + kutu.width);
    expect(ic.y, olcu).toBeGreaterThanOrEqual(kutu.y - 1);
    expect(ic.y + ic.height, olcu).toBeLessThanOrEqual(kutu.y + kutu.height + 1);
  }
});

// 4870: açık çağrının çipi "Çağır"dan uzundur; uzun makine koduyla birlikte de kutular üst üste binmez, çubuk sayfadan taşmaz.
for (const [en, boy] of [[1024, 768], [1280, 800], [1440, 900]] as const) test(`${String(en)}x${String(boy)}: açık çağrı ve uzun makine koduyla üst çubukta kutular üst üste binmez`, async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
  await page.setViewportSize({ width: en, height: boy });
  const t = String(Date.now()), mc = 'ORN-CNC-TORNA-T12-YATAY';
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: t, surum: 1, govde: { ...paket(1), mc, id: t } }] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/arkon/kayitlar/calls/ekle', (r) => r.fulfill({ json: { eklenen: 1 } }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  await page.locator('.tc-ay1-kabukta').getByRole('button', { name: 'Çağır' }).click({ timeout: 20_000 });
  await page.getByRole('dialog').getByRole('button', { name: /Bakım/ }).click();
  await expect(page.locator('.tc-ay1-kabukta .tc-ay1-cagri-cip')).toBeVisible();
  if (en >= 1280) expect(await page.locator('.tc-ay1-kabukta .tc-ay1-yer-kod').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), 'kod kısalmaz').toEqual([]);
  const o = await page.locator('.tc-kabuk-ust').evaluate((e) => {
    const k = [...e.querySelectorAll('.tc-ay1-ust > *, .tc-kabuk-tema, .tc-kabuk-kisi-avatar')].map((x) => ({ ad: x.className, r: x.getBoundingClientRect() })).filter((x) => x.r.width > 0).sort((a, b) => a.r.left - b.r.left);
    return { binen: k.flatMap((x, i) => (i > 0 && k[i - 1]!.r.right > x.r.left + 1 ? [`${k[i - 1]!.ad} / ${x.ad}`] : [])), tasma: document.documentElement.scrollWidth - window.innerWidth };
  });
  expect(o).toEqual({ binen: [], tasma: 0 });
  await expect(page.locator('.tc-ay1-kabukta .tc-ay1-yer b', { hasText: mc })).toHaveAttribute('title', new RegExp(mc));
});
