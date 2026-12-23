import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, YONETICI, type Deneme, type Istek } from '../test-ortak.tsx';

// 4294 (sürüm 3 a), 4637 F2: telefon ve dik tablette uygulama düzeni. Açılışta iş tam ekranda; alt rıhtım (Resim), Talimat, İşler, Rota,
// Daha; Bildirimler üst şeritteki zilde; öteki
// sekmelerde şimdiki iş çubuğu (dokununca tam ekran; Başlat/Devam/Durdur ve iş sürerken +1); Daha penceresi kalan görünümleri ve
// "Malzeme kartı okut"u taşır. Paketler ve adlar uydurmadır.

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const paket = (n: number) => ({
  id: `tel-${String(n)}`, no: `UE-TEL-${String(n)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: `Op ${String(n * 10)} · Torna`, machine: 'IST-1',
  target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [],
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme', seq: n,
});
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string }[] }).satirlar ?? []);

type Belge = { kimlik: string; surum: number; govde: unknown };
function kur(paketler: object[], ek: Belge[] = [], diger: { results?: Belge[]; kisi?: Deneme; tesis?: typeof TESIS; kayitEkle?: (tur: string, satirlar: Record<string, unknown>[]) => unknown; uclar?: (adres: string) => Response | null } = {}): Istek[] {
  const istekler = sunucuKur(diger.kisi ?? ISTASYONLU, { belgeler: {
    pkgs: paketler.map((p) => ({ kimlik: (p as { id: string }).id, surum: 1, govde: p })),
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: diger.tesis ?? TESIS } }, ...ek],
    ...(diger.results ? { results: diger.results } : {}),
  }, ...(diger.kayitEkle ? { kayitEkle: diger.kayitEkle } : {}) });
  // Arkon dışı uçlar (sahte sunucu kurulduktan sonra sarılır; önce sarılırsa sunucuKur ezer).
  const uclar = diger.uclar;
  if (uclar) {
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => uclar(String(adres)) ?? asil(adres, istek));
  }
  arkonAc('/uretim-terminali');
  return istekler;
}
const gezinme = () => within(screen.getByRole('navigation', { name: 'Terminal görünümleri' }));
const sekme = async (ad: string) => { fireEvent.click(await waitFor(() => gezinme().getByRole('button', { name: ad }), { timeout: 10000 })); };
const mini = () => screen.queryByRole('group', { name: 'Şimdiki iş' });
// İşin sunucudaki son durumu (sayım yapılmadan durum kurmak için).
const sonuc = (p: { id: string; no: string }, state: string, good = 0): Belge => ({ kimlik: p.id, surum: 1, govde: { id: p.id, no: p.no, state, good, scrap: 0, meas: {}, pins: [], at: Date.now() } });
const sayimlar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar?: { pkgId?: string }[] }).satirlar ?? []);

describe('4294 telefon uygulama düzeni', () => {
  it('açılışta iş tam ekranda; rıhtımda beş adlı sekme, hiçbiri seçili değil; şimdiki iş çubuğu yok', async () => {
    kur([paket(1)]);
    expect(await screen.findByRole('button', { name: /^Aktif iş: Deneme parça/ }, { timeout: 10000 })).toBeTruthy();
    expect((await screen.findAllByText(/UE-TEL-1/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    const adlar = gezinme().getAllByRole('button').map((b) => b.textContent);
    expect(adlar).toEqual(['Resim', 'Talimat', 'İşler', 'Rota', 'Daha']);
    expect(gezinme().getAllByRole('button').some((b) => b.getAttribute('aria-current') === 'page')).toBe(false);
    expect(mini()).toBeNull();
  }, 40000);

  // 4696: telefonda işler ve rota rıhtımdadır; kartta ikinci kez durmaz. Rozet biten işi saymaz.
  it('kartta Sıradaki işler ve Rota işareti yok; açık iş sayısı rıhtımdaki İşler rozetinde', async () => {
    kur([paket(1), paket(2), paket(3)], [], { results: [sonuc(paket(3), 'done', 10)] });
    const kart = await screen.findByRole('region', { name: 'Aktif iş emri' }, { timeout: 10000 });
    await waitFor(() => { expect(gezinme().getByRole('button', { name: 'İşler' }).querySelector('em')?.textContent).toBe('2'); }, { timeout: 10000 });
    expect(within(kart).queryByRole('button', { name: /^(Sıradaki işler|Rota)/ })).toBeNull();
  }, 40000);

  it('İşler sekmesinde şimdiki iş çubuğu çıkar; çubuğa dokununca aynı iş tam ekranda, çubuk kalkar', async () => {
    kur([paket(1)]);
    await screen.findByRole('button', { name: /^Aktif iş: / }, { timeout: 10000 });
    await sekme('İşler');
    expect(gezinme().getByRole('button', { name: 'İşler' }).getAttribute('aria-current')).toBe('page');
    expect(within(mini()!).getByText('Op 10 · Torna')).toBeTruthy();
    fireEvent.click(within(mini()!).getByRole('button', { name: 'Şimdiki işi aç' }));
    expect(await screen.findByRole('button', { name: /^Aktif iş: / })).toBeTruthy();
    expect(mini()).toBeNull();
  }, 40000);

  it('çubukta bekleyen işte Başlat, iş sürerken Durdur (4649 a, Duraklat yok) ve +1; +1 sayar; Bitir çubukta yok', async () => {
    const istekler = kur([paket(1)]);
    await sekme('Rota');
    const baslat = await waitFor(() => within(mini()!).getByRole('button', { name: /Başlat/ }), { timeout: 10000 });
    expect(within(mini()!).queryByRole('button', { name: 'İyi +1' })).toBeNull();
    fireEvent.click(baslat);
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    const arti = await waitFor(() => within(mini()!).getByRole('button', { name: 'İyi +1' }), { timeout: 10000 });
    expect(within(mini()!).getByRole('button', { name: 'Durdur' })).toBeTruthy();
    expect(within(mini()!).queryByRole('button', { name: /Duraklat/ })).toBeNull();
    expect(within(mini()!).queryByRole('button', { name: /Bitir/ })).toBeNull();
    fireEvent.click(arti);
    await waitFor(() => { expect(within(mini()!).getByText(/^1 \/ 10/)).toBeTruthy(); }, { timeout: 10000 });
  }, 40000);

  it('üretim kaydı yapamayan rolde çubukta ana düğme ve +1 yok, işin adı var', async () => {
    kur([paket(1)], [{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op'] } } }]);
    await sekme('İşler');
    await waitFor(() => { expect(within(mini()!).getByText('Op 10 · Torna')).toBeTruthy(); }, { timeout: 10000 });
    expect(within(mini()!).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Şimdiki işi aç']);
  }, 40000);

  // T6: üretim yetkisi yokken tam ekranda tek tuş (İş eylemleri grubu) çizilmez.
  it('üretim kaydı yapamayan rolde tam ekranda İş eylemleri grubu yok', async () => {
    kur([paket(1)], [{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op'] } } }]);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-uretim .tc-ay1-sayac')).not.toBeNull(); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole('group', { name: 'İş eylemleri' })).toBeNull();
    expect(screen.queryByRole('button', { name: /İşi Başlat/ })).toBeNull();
  }, 40000);

  it('Daha penceresi kalan görünümleri ve Malzeme kartı okut\'u taşır; Analiz seçilince Daha düğmesi "Analiz" yazar, seçili', async () => {
    kur([paket(1)]);
    await sekme('Daha');
    const p = within(await screen.findByRole('dialog', { name: 'Diğer görünümler' }));
    for (const ad of ['Analiz', 'Malzeme kartı okut']) expect(p.getByRole('button', { name: ad })).toBeTruthy();
    for (const ad of ['İşler', 'Talimat']) expect(p.queryByRole('button', { name: ad })).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Analiz' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Diğer görünümler' })).toBeNull(); });
    const daha = gezinme().getByRole('button', { name: 'Daha' });
    expect(daha.textContent).toBe('Analiz');
    expect(daha.getAttribute('aria-current')).toBe('page');
    expect(mini()).not.toBeNull();
  }, 40000);

  // 4637 F2: Bildirimler rıhtımda değil, zilde; telefonda tek zil (21.12 a): zil üst şeritte, kabuk zilinin yerinde.
  it('Bildirimler: zil üst şeritte; bildirim yokken rozet yok, görünümde boş kutu', async () => {
    kur([paket(1)]);
    const zil = await screen.findByRole('button', { name: 'Bildirimler' }, { timeout: 10000 });
    expect(zil.closest('.tc-ay1-mobil-ust')).not.toBeNull();
    expect(gezinme().queryByRole('button', { name: 'Bildirimler' })).toBeNull();
    fireEvent.click(zil);
    expect(await screen.findByText('Bu iş için uyarı ya da not yok', undefined, { timeout: 10000 })).toBeTruthy();
    expect(zil.querySelector('em')).toBeNull();
    expect(zil.getAttribute('aria-current')).toBe('page');
  }, 40000);

  it('Bildirimler: zilde ve adında sayı; Geri al iletisi genişteki gibi sayılmaz', async () => {
    kur([{ ...paket(1), plan: [{ id: 1, nom: 'ORN-Ø10', freq: 'İlk parça' }], samp: [{ id: 's1', when: 'every', n: 50, who: ['op'], items: 'all' }] }]);
    const cubuk = await screen.findByRole('group', { name: 'İş eylemleri' }, { timeout: 10000 });
    const zil = await screen.findByRole('button', { name: 'Bildirimler · 1' }, { timeout: 10000 });
    expect(zil.closest('.tc-ay1-mobil-ust')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    fireEvent.click(within(cubuk).getByRole('button', { name: /İşi Başlat/ }));
    expect(await screen.findByRole('button', { name: /Geri al/ }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bildirimler · 1' }).querySelector('em')?.textContent).toBe('1');
  }, 40000);
  it('Bildirimler: zildeki sayı 99\'u aşınca "99+" yazar', async () => {
    const samp = Array.from({ length: 120 }, (_, i) => ({ id: `s${String(i)}`, when: 'every', n: 50 + i, who: ['op'], items: 'all' }));
    kur([{ ...paket(1), plan: [{ id: 1, nom: 'ORN-Ø10', freq: 'İlk parça' }], samp }]);
    await waitFor(() => { expect(screen.getByRole('button', { name: /^Bildirimler · / }).querySelector('em')?.textContent).toBe('99+'); }, { timeout: 10000 });
  }, 40000);

  it('istasyonda iş yokken İşler "Bu istasyonda iş yok" der, şimdiki iş çubuğu yok', async () => {
    kur([]);
    await sekme('İşler');
    expect(await screen.findByText('Bu istasyonda iş yok', undefined, { timeout: 10000 })).toBeTruthy();
    expect(mini()).toBeNull();
  }, 40000);

  // 4637 F2 madde 3 a: gevşek kural terminalde çip ya da şerit olarak görünmez.
  it('gevşek kural varken tam ekranda kural çipi ve şerit yok', async () => {
    const ayar = { anahtar: 'uretim-emirleri.terminal-kisi-karti', tur: 'secim', deger: 'gec', baslik: 'B', aciklama: 'A', secenekler: [] };
    kur([paket(1)], [], { uclar: (a) => (a.endsWith('/uretim-emirleri/terminal-kurallari')
      ? new Response(JSON.stringify({ ayarlar: [{ ayar, guncelleyen: null, zaman: null }], maddeler: [], yazabilir: false, gevsek: 1, sonYediGunGecis: 0 }), { status: 200 })
      : null) });
    expect(await screen.findByRole('group', { name: 'Düzelt' }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /kural gevşek/ })).toBeNull();
    expect(document.querySelector('.tc-ay1-alisma-serit')).toBeNull();
  }, 40000);

  it('İşler rozeti sekme değişince aynı kalır: bitmemiş iş sayısı', async () => {
    kur([paket(1), paket(2)]);
    // Önce ekrandaki iş açılır (tam ekran); sekmeye ondan sonra geçilir, yoksa yük altında iş sekmeden sonra açılabilir (CI sıra koşusu).
    await screen.findByRole('button', { name: /^Aktif iş: / }, { timeout: 20000 });
    await sekme('İşler');
    const rozet = () => gezinme().getByRole('button', { name: 'İşler' }).querySelector('em')?.textContent ?? null;
    await waitFor(() => { expect(mini()).not.toBeNull(); }, { timeout: 20000 });
    expect(rozet()).toBe('2');
  }, 40000);

  it('şerit kabuğun üst çubuğuna taşınır (kabuk kopyası), terminalin içinde ikinci üst çubuk yok', async () => {
    kur([paket(1)]);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-kabukta.tc-ay1-dar[data-uygulama] .tc-ay1-mobil-ust')).not.toBeNull(); }, { timeout: 10000 });
    expect(document.querySelectorAll('.tc-ay1-mobil-ust')).toHaveLength(1);
  }, 40000);

  // M11: ana düğme durumla değişir (Başlat ve Duraklat yukarıda); duraklamış işte Devam, +1 yok; Devam işi sürdürür.
  it('duraklamış işte çubukta Devam, +1 yok; Devam işi sürdürür', async () => {
    const p = paket(3);
    const istekler = kur([p], [], { results: [sonuc(p, 'paused', 2)] });
    await sekme('Rota');
    const devam = await waitFor(() => within(mini()!).getByRole('button', { name: /Devam/ }), { timeout: 10000 });
    expect(within(mini()!).queryByRole('button', { name: 'İyi +1' })).toBeNull();
    fireEvent.click(devam);
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    await waitFor(() => { expect(within(mini()!).getByRole('button', { name: 'İyi +1' })).toBeTruthy(); }, { timeout: 10000 });
  }, 40000);

  it.each([
    ['üretimi SmartES’ten', 'uretim', { sayimKaynagi: 'smartes', uretimKaynagi: 'smartes' }],
    ['sayımı SmartES’ten', 'sayim', { sayimKaynagi: 'smartes' }],
  ] as const)('%s gelen işte iş sürerken çubukta +1 yok', async (_ad, kip, kaynak) => {
    const p = { ...paket(4), id: `tel-smartes-${kip}`, tmi: { emirId: 76, isEmriId: 760, ...kaynak } };
    kur([p], [], { results: [sonuc(p, 'running', 1)] });
    await sekme('Rota');
    await waitFor(() => { expect(within(mini()!).getByText(/^1 \/ 10/)).toBeTruthy(); }, { timeout: 10000 });
    expect(within(mini()!).queryByRole('button', { name: 'İyi +1' })).toBeNull();
  }, 40000);

  // S4: çubuk ekrandaki (aktif) işi gösterir; başka işe bakılırken +1 aktif işe yazılır; "Bu işe geç" sonrası çubuk ikinci işi gösterir.
  it('başka işe bakılırken çubuk ve +1 aktif işindir; Bu işe geç sonrası çubuk ikinci iş', async () => {
    const [p1, p2] = [paket(1), paket(2)];
    const istekler = kur([p1, p2], [], { results: [sonuc(p1, 'running', 0)] });
    const gorunen: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { if (this.classList.contains('tc-ik-onizleme')) gorunen.push(this); };
    await sekme('İşler');
    await waitFor(() => { expect(within(mini()!).getByText('Op 10 · Torna')).toBeTruthy(); }, { timeout: 10000 });
    fireEvent.click(await waitFor(() => { const b = screen.getAllByRole('button').find((x) => x.closest('.tc-ay1-gorunum') && /UE-TEL-2/.test(x.textContent ?? '')); expect(b).toBeTruthy(); return b!; }, { timeout: 10000 }));
    const kart = await screen.findByRole('region', { name: `Önizleme: ${p2.part}` }, { timeout: 10000 });
    expect(gorunen, 'uzun listeden seçilince kart görünür yerde açılır').toEqual([kart]);
    const onizleme = within(kart);
    for (const yazi of [p2.part, 'UE-TEL-2', 'Op 20 · Torna', '10 adet']) expect(onizleme.getByText(yazi)).toBeTruthy();
    expect(onizleme.getByRole('button', { name: 'Ekrandakine dön' })).toBeTruthy();
    expect(onizleme.getByRole('button', { name: /Bu işe geç/ })).toBeTruthy();
    await sekme('Rota');
    expect(within(mini()!).getByText('Op 10 · Torna')).toBeTruthy();
    fireEvent.click(within(mini()!).getByRole('button', { name: 'İyi +1' }));
    await waitFor(() => { expect(sayimlar(istekler).map((x) => x.pkgId)).toEqual([p1.id]); }, { timeout: 10000 });
    fireEvent.click(within(mini()!).getByRole('button', { name: 'Şimdiki işi aç' }));
    fireEvent.click(await screen.findByRole('button', { name: /Bu işe geç/ }, { timeout: 10000 }));
    // Çalışan işten geçerken ne olacağı sorulur (bugünkü kural); 4649 2a: durdurup geçilir, neden "İş değişimi" (CORE kodu).
    fireEvent.click(await screen.findByRole('button', { name: 'Durdur ve geç' }, { timeout: 10000 }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'stopped' && (e as { reason?: string }).reason === 'IS-DEGISIMI')).toBe(true); }, { timeout: 10000 });
    expect(olaylar(istekler).some((e) => e.state === 'paused')).toBe(false);
    // Test 4649 D2: planlı mı nedenin kategorisinden (İş değişimi plansız: false, boş değil); eski işin kaydı durdu.
    expect(olaylar(istekler).find((e) => (e as { reason?: string }).reason === 'IS-DEGISIMI')).toMatchObject({ pkgId: p1.id, planned: false });
    const eskiKayit = istekler.filter((i) => i.yol === `/arkon/belgeler/results/${p1.id}/yaz`).map((i) => (i.govde as { govde: { state?: string } }).govde.state);
    expect(eskiKayit.at(-1)).toBe('stopped');
    await sekme('Rota');
    await waitFor(() => { expect(within(mini()!).getByText('Op 20 · Torna')).toBeTruthy(); }, { timeout: 10000 });
  }, 40000);

  // Test 4649 D2 (3a): makine başka cihaza devredilince CORE işi durdurur; terminal "iş durduruldu" der (eski sunucuda duraklatıldı).
  it.each([['stopped', 'durduruldu'], ['paused', 'duraklatıldı']] as const)('makine devredilince (%s) uyarı "iş %s"', async (durum, metin) => {
    const p = paket(1);
    kur([p], [], { results: [sonuc(p, 'running', 1)] });
    await sekme('Rota');
    await waitFor(() => { expect(within(mini()!).getByText(/^1 \/ 10/)).toBeTruthy(); }, { timeout: 10000 });
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      kanal.postMessage({ type: '$durum', machine: 'IST-1', orderNo: p.no, state: durum, mid: `devir-${durum}` });
      expect(await screen.findByText(`Makine başka cihaza devredildi · iş ${metin}`, undefined, { timeout: 10000 })).toBeTruthy();
    } finally {
      kanal.close();
    }
  }, 40000);

  // U7: Daha bir penceredir; açıkken arkadaki sekme değişmez, kapatınca o sekmede kalınır.
  it('İşler açıkken Daha: arkada İşler ve şimdiki iş çubuğu kalır, Daha seçili; kapatınca İşler seçili', async () => {
    kur([paket(1)]);
    await sekme('İşler');
    await waitFor(() => { expect(mini()).not.toBeNull(); }, { timeout: 10000 });
    await sekme('Daha');
    const pencere = await screen.findByRole('dialog', { name: 'Diğer görünümler' });
    expect(gezinme().getByRole('button', { name: 'Daha' }).getAttribute('aria-current')).toBe('page');
    expect(gezinme().getByRole('button', { name: 'İşler' }).getAttribute('aria-current')).toBe('page');
    expect(mini()).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Küçült, işlere dön' })).toBeNull();
    fireEvent.keyDown(pencere, { key: 'Escape' });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Diğer görünümler' })).toBeNull(); });
    expect(gezinme().getByRole('button', { name: 'Daha' }).getAttribute('aria-current')).toBeNull();
    expect(gezinme().getByRole('button', { name: 'İşler' }).getAttribute('aria-current')).toBe('page');
  }, 40000);

  // P2: istasyon seçilmemiş cihazda üst çubuk bunu yazar; dokununca yer seçimi açılır.
  it('istasyon seçilmemişse üst çubuk "İstasyon seçilmedi" yazar; istasyon bağlayan kişi dokununca istasyon seçimi açılır', async () => {
    // İstasyonu yalnız istasyon yönetimi olan bağlar (3392 a V2); seçilecek iki istasyon var.
    kur([paket(1)], [], { kisi: YONETICI, tesis: { ...TESIS, sts: [...TESIS.sts, { id: 'IST-2', name: 'Deneme tezgah 2', wc: 'TAL', t: 'cnc' }] } });
    const kutu = await waitFor(() => { const k = document.querySelector<HTMLElement>('.tc-ay1-kabukta .tc-ay1-istasyon'); expect(k?.textContent).toMatch(/İstasyon seçilmedi/); return k!; }, { timeout: 10000 });
    // Açılışta yer seçimi kendiliğinden gelir; kapatılınca üst çubuktaki kutudan yeniden açılır.
    const yer = () => screen.queryByRole('dialog', { name: /Bu cihazı yere bağla/ });
    const ilk = await waitFor(() => { expect(yer()).not.toBeNull(); return yer()!; }, { timeout: 10000 });
    fireEvent.keyDown(ilk, { key: 'Escape' });
    await waitFor(() => { expect(yer()).toBeNull(); });
    fireEvent.click(kutu);
    await waitFor(() => { expect(yer()).not.toBeNull(); }, { timeout: 10000 });
  }, 40000);

  // S5: Rota sekmesi işin emrinin adımlarıdır (OP, statü, yüzde; bu adım işaretli); emir bağı yoksa bunu yazar.
  it('Rota sekmesi: emir bağı olmayan işte "Bu işin rota adımı yok"', async () => {
    kur([paket(1)]);
    await sekme('Rota');
    expect(await screen.findByText('Bu işin rota adımı yok.', undefined, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('Rota sekmesi: emirli işte adımlar OP, statü ve yüzdeyle, bu adım işaretli', async () => {
    const ADIMLAR = { emirId: 81, adimlar: [
      { isEmriId: 810, opNo: 10, ad: 'Testere kesim', statu: 'bitti', elle: false, yuzde: 100, nedenler: [], tedarik: [] },
      { isEmriId: 811, opNo: 20, ad: 'CNC torna', statu: 'uretimde', elle: false, yuzde: 40, nedenler: [], tedarik: [] },
    ] };
    const p = { ...paket(5), id: 'tel-rota-811', tmi: { emirId: 81, isEmriId: 811 } };
    kur([p]);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => (String(adres).includes('/adimli-emirler/81/adim-durumu/terminal') ? new Response(JSON.stringify(ADIMLAR), { status: 200 }) : asil(adres, istek)));
    await sekme('Rota');
    const bolge = await screen.findByRole('region', { name: 'Emrin adımları' }, { timeout: 10000 });
    await waitFor(() => { expect(within(bolge).getAllByRole('listitem')).toHaveLength(2); }, { timeout: 10000 });
    const l = within(bolge).getAllByRole('listitem');
    // 4646: istasyonu bilinmeyen adımın Giren ve Çıkan tüpü "—" yazar (sıfır uydurulmaz).
    expect(l.map((x) => x.textContent)).toEqual(['OP 10Testere kesimBittiGiren —Çıkan —', 'OP 20CNC torna · bu adımÜretimde%40Giren —Çıkan —']);
    expect(l[1]!.getAttribute('aria-current')).toBe('step');
  }, 40000);

  // 4696: üst çubukta tek yer ve makine kutusu vardır; gönderilemeyen kayıt orada istasyon adının yerini alır.
  it('reddedilen sayım üst çubuktaki makine kutusunda "1 kayıt reddedildi" yazar; kayıt sorunu yokken yazmaz', async () => {
    kur([paket(6)], [], { kayitEkle: (tur, satirlar) => (tur === 'counts' ? { eklenen: 0, reddedilen: satirlar.map((x) => ({ cid: x.cid, ileti: 'ORN hedef aşılıyor.' })) } : { eklenen: satirlar.length }) });
    const alt = () => document.querySelector<HTMLElement>('.tc-ay1-kabukta .tc-ay1-mobil-ust .tc-ay1-istasyon small');
    await waitFor(() => { expect(document.querySelector('.tc-ay1-mobil-ust .tc-ay1-istasyon b')?.textContent).toBe('IST-1'); }, { timeout: 10000 });
    expect(alt()).toBeNull();
    await sekme('Rota');
    fireEvent.click(await waitFor(() => within(mini()!).getByRole('button', { name: /Başlat/ }), { timeout: 10000 }));
    const arti = await waitFor(() => within(mini()!).getByRole('button', { name: 'İyi +1' }), { timeout: 10000 });
    await waitFor(() => { expect((arti as HTMLButtonElement).disabled).toBe(false); }, { timeout: 10000 });
    fireEvent.click(arti);
    await waitFor(() => { expect(alt()?.textContent).toBe('1 kayıt reddedildi'); }, { timeout: 15000 });
    // Yüzen tek kart sayımın kendi iletisidir; kuyruğun durumu makine kutusunda ve zilin listesinde yazar, ayrıca yüzmez.
    fireEvent.click(within(mini()!).getByRole('button', { name: 'Şimdiki işi aç' }));
    const kart = await waitFor(() => { const e = document.querySelector<HTMLElement>('.tc-ay1-yuzen-kart'); expect(e?.textContent).toContain('Sayım işlenmedi'); return e!; }, { timeout: 5000 });
    fireEvent.click(within(kart).getByRole('button', { name: 'Bildirimi kapat' }));
    expect(document.querySelector('.tc-ay1-yuzen')?.textContent ?? '').toBe('');
  }, 40000);

  it('karttaki Çağır düğmesi çağrı penceresini açar', async () => {
    kur([paket(1)]);
    const kart = await screen.findByRole('region', { name: 'Aktif iş emri' }, { timeout: 10000 });
    fireEvent.click(within(kart).getByRole('button', { name: 'Çağır' }));
    expect(await screen.findByRole('dialog', { name: 'Kimi çağıralım?' }, { timeout: 5000 })).toBeTruthy();
  }, 40000);

  // Düzelt satırı yalnız tam ekran iştedir; öteki sekmelerde Geri al'ın yeri yüzen karttır.
  it('işlemden sonra başka sekmeye geçince Geri al yüzen kartta durur ve işi geri alır', async () => {
    const istekler = kur([paket(1)]);
    const cubuk = await screen.findByRole('group', { name: 'İş eylemleri' }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    fireEvent.click(within(cubuk).getByRole('button', { name: /İşi Başlat/ }));
    await waitFor(() => { expect(document.querySelector('.tc-ay1-duzelt-yuva .tc-ay1-geri-al')).not.toBeNull(); }, { timeout: 10000 });
    expect(document.querySelector('.tc-ay1-yuzen-kart[data-ileti]')).toBeNull();
    await sekme('Rota');
    const kart = await waitFor(() => { const e = document.querySelector<HTMLElement>('.tc-ay1-yuzen-kart[data-ileti]'); expect(e).not.toBeNull(); return e!; }, { timeout: 5000 });
    fireEvent.click(within(kart).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'queued')).toBe(true); }, { timeout: 10000 });
  }, 40000);

  // V6 / W3: düzeltme (−1) ve Toplu giriş sayacın altında, tam ekranda; −1 yalnız düzeltme yetkisinde (prod.fix), hiçbiri üretim yetkisi yokken.
  it.each([
    ['düzeltme yetkili kişi', { ...YONETICI, istasyon: 'IST-1' }, [], ['İyi parça eksi bir', 'Hurda eksi bir', 'Toplu giriş']],
    // 4491 a: operatör varsayılan matriste düzeltme yetkilidir; yetkisi kapatılan rolde −1 yoktur.
    ['operatör (varsayılan yetkiler)', ISTASYONLU, [], ['İyi parça eksi bir', 'Hurda eksi bir', 'Toplu giriş']],
    ['düzeltme yetkisi kapalı rol', ISTASYONLU, [{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op', 'prod.run', 'logi.req'] } } }], ['Toplu giriş']],
    ['üretim kaydı yapamayan rol', ISTASYONLU, [{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op'] } } }], []],
  ] as const)('tam ekranda %s: sayacın altındaki düğmeler', async (_ad, kisi, ek, beklenen) => {
    kur([paket(1)], [...ek], { kisi });
    await waitFor(() => { expect(document.querySelector('.tc-ay1-uretim .tc-ay1-sayac')).not.toBeNull(); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    const uretim = document.querySelector<HTMLElement>('.tc-ay1-uretim')!;
    const adlar = within(uretim).queryAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
      .filter((a) => /eksi bir|Toplu giriş/.test(a));
    expect(adlar).toEqual(beklenen);
    // Alt çubukta (tek tuş öncesi beş düğme) −1 ve Toplu giriş yok: tek yer sayacın altı.
    const alt = document.querySelector<HTMLElement>('.tc-ay1-alt')!;
    expect(within(alt).queryAllByRole('button').filter((b) => /eksi bir|Toplu giriş/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))).toEqual([]);
  }, 40000);
});

// 4773: önizleme açıkken alttaki düğmeler seçilen işe değil ekrandaki işe yazar; hangi iş olduğu düğmelerin üstünde yazar.
describe('4773 önizlemede düğmelerin yazdığı iş', () => {
  const A = { ...paket(1), part: 'Deneme flanş' };
  const B = { ...paket(2), part: 'Deneme kapak' };
  const satir = () => document.querySelector<HTMLElement>('.tc-ik-yazilan');
  const eylemler = () => within(screen.getByRole('group', { name: 'İş eylemleri' }));
  const alt = () => document.querySelector<HTMLElement>('.tc-ay1-alt')!;
  const onizle = async (p: { no: string; part: string }) => {
    await sekme('İşler');
    fireEvent.click(await waitFor(() => { const b = screen.getAllByRole('button').find((x) => x.closest('.tc-ay1-gorunum') && (x.textContent ?? '').includes(p.no)); expect(b).toBeTruthy(); return b!; }, { timeout: 10000 }));
    return screen.findByRole('region', { name: `Önizleme: ${p.part}` }, { timeout: 10000 });
  };
  const perms = (...izinler: string[]): Belge => ({ kimlik: 'perms', surum: 1, govde: { v: { operator: izinler } } });
  const istasyon = (t: string) => ({ wcs: TESIS.wcs, sts: [{ ...TESIS.sts[0]!, t }], mcs: [] });

  it('satır ekrandaki işin adını, no\'sunu ve operasyonunu yazar, seçileninkini yazmaz; düğmelerden önce durur; önizleme yokken yok', async () => {
    kur([A, B], [], { results: [sonuc(A, 'running', 0)] });
    await waitFor(() => { expect(eylemler().getByRole('button', { name: 'İyi +1' })).toBeTruthy(); }, { timeout: 10000 });
    expect(satir()).toBeNull();
    await onizle(B);
    for (const yazi of ['Deneme flanş', 'UE-TEL-1', 'Op 10 · Torna']) expect(within(satir()!).getByText(yazi)).toBeTruthy();
    expect(satir()!.textContent).not.toMatch(/kapak|UE-TEL-2|Op 20/);
    expect([...alt().children].indexOf(satir()!)).toBe(0);
    expect(alt().children[1]).toBe(screen.getByRole('group', { name: 'İş eylemleri' }));
  }, 40000);

  it('iki işin adı ve operasyonu aynıyken satır emir no ile ayırır', async () => {
    const [x, y] = [{ ...paket(1), op: 'Op 10 · Torna' }, { ...paket(2), op: 'Op 10 · Torna' }];
    kur([x, y], [], { results: [sonuc(x, 'running', 0)] });
    await onizle(y);
    expect(within(satir()!).getByText('UE-TEL-1')).toBeTruthy();
    expect(within(satir()!).queryByText('UE-TEL-2')).toBeNull();
  }, 40000);

  it('önizleme açıkken İyi +1, Hurda +1 ve Durdur satırdaki işe yazar', async () => {
    const istekler = kur([A, B], [{ kimlik: 'reasons', surum: 1, govde: { v: [{ code: 'D-01', l: 'Malzeme bekleniyor', i: 'truck', cat: 'u' }] } },
      { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }], { results: [sonuc(A, 'running', 0)] });
    await onizle(B);
    fireEvent.click(eylemler().getByRole('button', { name: 'İyi +1' }));
    await waitFor(() => { expect(sayimlar(istekler).map((x) => x.pkgId)).toEqual([A.id]); }, { timeout: 10000 });
    fireEvent.click(eylemler().getByRole('button', { name: 'Hurda +1' }));
    const hurda = await screen.findByRole('dialog', { name: 'Hurda nedeni?' }, { timeout: 10000 });
    fireEvent.click(within(hurda).getByRole('button', { name: /Takım kırılması/ }));
    await waitFor(() => { expect(sayimlar(istekler).map((x) => x.pkgId)).toEqual([A.id, A.id]); }, { timeout: 10000 });
    fireEvent.click(eylemler().getByRole('button', { name: 'Durdur' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Neden durdu?' })).getByRole('button', { name: /Malzeme bekleniyor/ }));
    await waitFor(() => { expect(olaylar(istekler).filter((e) => e.state === 'stopped')).toMatchObject([{ pkgId: A.id }]); }, { timeout: 10000 });
    expect(olaylar(istekler).some((e) => (e as { pkgId?: string }).pkgId === B.id)).toBe(false);
  }, 40000);

  it('önizleme açıkken Bitir satırdaki işi bitirir', async () => {
    const istekler = kur([A, B], [], { results: [sonuc(A, 'running', 10)] });
    await onizle(B);
    const bitir = eylemler().getByRole('button', { name: /işi bitir/ });
    fireEvent.click(bitir);
    fireEvent.click(bitir);
    await waitFor(() => { expect(olaylar(istekler).filter((e) => e.state === 'done')).toMatchObject([{ pkgId: A.id }]); }, { timeout: 10000 });
  }, 40000);

  it.each([['queued', /İşi Başlat/], ['paused', /Devam Et/], ['stopped', /Yeniden Başlat/]] as const)('ekrandaki iş %s: satır var, düğme satırdaki işi başlatır', async (durum, dugme) => {
    const istekler = kur([A, B], [], { results: [sonuc(A, durum, 1)] });
    await onizle(B);
    expect(within(satir()!).getByText('UE-TEL-1')).toBeTruthy();
    fireEvent.click(eylemler().getByRole('button', { name: dugme }));
    await waitFor(() => { expect(olaylar(istekler).filter((e) => e.state === 'running')).toMatchObject([{ pkgId: A.id }]); }, { timeout: 10000 });
  }, 40000);

  it('Dön ve Bu işe geç sonrası satır kalkar', async () => {
    kur([A, B]);
    fireEvent.click(within(await onizle(B)).getByRole('button', { name: 'Ekrandakine dön' }));
    expect(satir()).toBeNull();
    fireEvent.click(within(await onizle(B)).getByRole('button', { name: 'Bu işe geç' }));
    await waitFor(() => { expect(screen.getByRole('button', { name: /^Aktif iş: Deneme kapak/ })).toBeTruthy(); }, { timeout: 10000 });
    expect(satir()).toBeNull();
  }, 40000);

  it('seçilen iş istasyondan kalkınca önizlemeyle birlikte satır da kalkar', async () => {
    let kalkti = false;
    kur([A, B], [], { uclar: (adres) => (kalkti && /\/arkon\/belgeler\/pkgs(\?|$)/.test(adres)
      ? new Response(JSON.stringify({ belgeler: [{ kimlik: A.id, surum: 1, govde: A }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }) : null) });
    await onizle(B);
    expect(satir()).not.toBeNull();
    kalkti = true;
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      kanal.postMessage({ type: 'pkg', machine: 'IST-1', id: A.id, no: A.no, rev: 'A', version: 2, mid: 'kalkti-4773' });
      await waitFor(() => { expect(screen.queryByRole('region', { name: 'Önizleme: Deneme kapak' })).toBeNull(); }, { timeout: 10000 });
    } finally {
      kanal.close();
    }
    expect(satir()).toBeNull();
    expect(screen.getByRole('button', { name: /^Aktif iş: Deneme flanş/ })).toBeTruthy();
  }, 40000);

  it('Rota ve İşler\'de satır şimdiki iş çubuğunun üstünde; çubuktaki +1 satırdaki işe yazar', async () => {
    const istekler = kur([A, B], [], { results: [sonuc(A, 'running', 0)] });
    await onizle(B);
    for (const ad of ['Rota', 'İşler']) {
      await sekme(ad);
      expect(within(satir()!).getByText('UE-TEL-1')).toBeTruthy();
      expect(satir()!.nextElementSibling).toBe(mini());
    }
    fireEvent.click(within(mini()!).getByRole('button', { name: 'İyi +1' }));
    await waitFor(() => { expect(sayimlar(istekler).map((x) => x.pkgId)).toEqual([A.id]); }, { timeout: 10000 });
  }, 40000);

  const smartes = (kaynak: object) => ({ ...A, id: 'tel-4773-smartes', tmi: { emirId: 76, isEmriId: 760, ...kaynak } });
  it.each([
    ['üretim kaydı yapamayan rol', A, [perms('page.op')], TESIS, false],
    ['üretimi SmartES\'ten gelen iş', smartes({ sayimKaynagi: 'smartes', uretimKaynagi: 'smartes' }), [], TESIS, false],
    ['yalnız sayımı SmartES\'ten gelen iş', smartes({ sayimKaynagi: 'smartes' }), [], TESIS, true],
    ['kalite istasyonu (alttaki düğme çubuğu yok)', A, [], istasyon('kalite'), false],
  ] as const)('%s', async (_ad, is, ek, tesis, var_) => {
    kur([is, B], [...ek], { tesis, results: [sonuc(is, 'running', 1)] });
    await onizle(B);
    expect(satir() !== null).toBe(var_);
  }, 40000);

  it('üretim kaydı yapamayan rolde şimdiki iş çubuğunun üstünde de satır yok', async () => {
    kur([A, B], [perms('page.op')], { results: [sonuc(A, 'running', 1)] });
    await onizle(B);
    await sekme('Rota');
    expect(within(mini()!).getAllByRole('button')).toHaveLength(1);
    expect(satir()).toBeNull();
  }, 40000);

  // "Operatör gözüyle" yalnız kendi paketini gösterir: başka iş seçilemez, düğme yoktur, satır da olmaz.
  it('Operatör gözüyle önizlemede seçilecek başka iş ve satır yok', async () => {
    sunucuKur(YONETICI, { belgeler: { pkgs: [A, B].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc(`/arkon/onizle/${A.id}`);
    await sekme('İşler');
    await waitFor(() => { expect(document.querySelector('.tc-ay1-gorunum')?.textContent).toContain('UE-TEL-1'); }, { timeout: 10000 });
    expect(document.querySelector('.tc-ay1-gorunum')?.textContent).not.toContain('UE-TEL-2');
    expect(satir()).toBeNull();
  }, 40000);

  it('depo istasyonunda depo işine geçince satır da işin düğmeleri de yok', async () => {
    kur([A, B], [], { tesis: istasyon('depo'), kisi: { ...ISTASYONLU, kullanici: { ...ISTASYONLU.kullanici, islemler: [...ISTASYONLU.kullanici.islemler, 'stok.giris'] } } });
    fireEvent.click(await screen.findByRole('tab', { name: /Toplama/ }, { timeout: 10000 }));
    await onizle(B);
    expect(satir()).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Mal kabul/ }));
    await waitFor(() => { expect(document.querySelector('.tc-ay1-tektus')).toBeNull(); }, { timeout: 10000 });
    expect(satir()).toBeNull();
  }, 40000);

  // Bitmiş işte geniş düğme "Sıradaki İş"tir: işi değiştirir, yazmaz. Eksik bitmiş CORE işinde Devam et yazar.
  it.each([['tam bitmiş', 10, false], ['eksik bitmiş', 4, true]] as const)('%s iş ekrandayken', async (_ad, iyi, var_) => {
    const [x, y] = [A, B].map((p, i) => ({ ...p, id: `tel-4773-biten-${String(iyi)}-${String(i)}`, tmi: { emirId: 77, isEmriId: 770 + i } }));
    kur([x!, y!], [], { results: [sonuc(x!, 'done', iyi), sonuc(y!, 'done', 10)] });
    await onizle(y!);
    expect(eylemler().queryByRole('button', { name: 'Devam et' }) !== null).toBe(var_);
    expect(satir() !== null).toBe(var_);
    await sekme('Rota');
    expect(satir(), 'çubukta yazan düğme yok').toBeNull();
  }, 40000);

  it('geniş ekranda satır yok', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    kur([A, B], [], { results: [sonuc(A, 'running', 0)] });
    expect((await screen.findAllByText(/UE-TEL-2/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    expect(document.querySelector('.tc-ay1-genis')).not.toBeNull();
    expect(document.querySelector('.tc-ik-yazilan')).toBeNull();
  }, 40000);
});
