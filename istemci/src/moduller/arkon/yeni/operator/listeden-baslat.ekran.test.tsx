import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arkonAc, OPERATOR, sunucuKur } from '../test-ortak.tsx';

beforeEach(() => { Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true }); Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true }); });
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const uzun = { timeout: 10000 } as const;
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paketler = (nolar: readonly number[], bekletme: string | null = null) => nolar.map((n, i) => ({
  id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: `Deneme parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], samp: [], steps: [], seq: i + 1,
  tmi: { emirId: n, isEmriId: n, opNo: 10, oncullu: false, ...(bekletme !== null && n === 63 ? { bekletme } : {}), kuyruk: { sira: i + 1, kisi: 'Deneme Hazırlık', zaman: '2026-03-04T07:00:00Z' } },
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme',
}));
const MADDE = { id: 1, sira: 1, ad: 'ORN aparatı bağla', aciklama: null, asama: 'on_hazirlik', zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null };
const KIPLER: Record<string, string> = { 'uretim-emirleri.terminal-talimat-eksigi': 'durdur', 'uretim-emirleri.terminal-kartsiz-baslatma': 'gec' };
const cevap = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });

// Depo testler arasında yaşar; sonraki denemenin kaydı daha yeni sayılsın.
let denemeNo = 0;
// calisan: çalışan işler; 63 ve 64 kuyrukta. talimat: 63'ün maddeleri, `bekle` çözülünce gelir; null ise okuma düşer.
async function ac({ calisan = [61], talimat = [], bekle = Promise.resolve(), kipler = {}, bekletme = null, ek = [], malzeme, ortak = null }: { calisan?: readonly number[]; talimat?: readonly unknown[] | null; bekle?: Promise<void>; kipler?: Record<string, string>; bekletme?: string | null; ek?: readonly number[]; malzeme?: unknown; ortak?: { sure: number; iz: string[] } | null } = {}) {
  let sira: readonly number[] = [...calisan, 63, 64, ...ek], surum = (denemeNo += 10), kopuk = false;
  const okunan: string[] = [];
  let iletiler: unknown[] = [];
  const istekler = sunucuKur({ ...OPERATOR, istasyon: 'IST-1', kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'stok.istek'] } }, { belgeler: {
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
    results: [...calisan, ...(bekletme === null ? [] : [63])].map((n) => ({ kimlik: `tmi-ie-${String(n)}`, surum: 1, govde: { id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, state: calisan.includes(n) ? 'running' : 'setup', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } })),
  } });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres), oku = (istek?.method ?? 'GET') === 'GET';
    if (kopuk) throw new TypeError('Failed to fetch');
    if (oku) okunan.push(a);
    if (oku && a.includes('/arkon/iletiler')) { const l = iletiler; iletiler = []; return cevap({ son: 5, iletiler: l }); }
    if (oku && /\/arkon\/belgeler\/pkgs(\?|$)/.test(a)) return cevap({ belgeler: paketler(sira, bekletme).map((p) => ({ kimlik: p.id, surum, govde: p })) });
    if (a.endsWith('/uretim-emirleri/terminal-kurallari')) return cevap({ ayarlar: Object.entries({ ...KIPLER, ...kipler }).map(([anahtar, deger]) => ({ ayar: { anahtar, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null })), maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 });
    if (oku && /\/uretim-emirleri\/63(\?isEmriId=\d+)?$/.test(a)) { await bekle; return talimat === null ? cevap({ hata: { kod: 'IC_HATA', mesaj: 'x' } }, 500) : cevap({ adimlar: talimat }); }
    if (oku && /\/uretim-emirleri\/\d+(\?isEmriId=\d+)?$/.test(a)) return cevap({ adimlar: [] });
    if (ortak !== null && a.endsWith('/oturum/cihaz')) return cevap({ ortak: true, id: 1, ad: 'Deneme tableti', profil: 'istasyon' });
    if (ortak !== null && a.endsWith('/alisma-kisi-karti')) { ortak.iz.push(/emirleri\/(\d+)/.exec(a)?.[1] ?? a); await new Promise((r) => { setTimeout(r, ortak.sure); }); return cevap({ kayitId: 1 }); }
    if (malzeme !== undefined && a.endsWith('/stok/teslim-kutusu')) return cevap({ gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 5, kod: 'IST-1', ad: 'Deneme tezgah' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] });
    if (malzeme !== undefined && a.includes('/stok/teslim-kutusu/is-malzemeleri')) return cevap(malzeme);
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  await ekrandaki(calisan[0] ?? 63);
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: /^Sıradaki/ }));
  await screen.findByRole('complementary', { name: 'Sıradaki' }, uzun);
  const satirlar = () => istekler.filter((i) => i.yol === '/arkon/kayitlar/events/ekle')
    .flatMap((i) => (i.govde as { satirlar: ({ pkgId?: string; state?: string } & Record<string, unknown>)[] }).satirlar);
  const olaylar = () => satirlar().map((x) => `${x.pkgId?.slice(7) ?? ''} ${x.state ?? ''}`);
  return { olaylar, satirlar, okunan, baglanti: (var_: boolean) => { kopuk = !var_; if (var_) window.dispatchEvent(new Event('online')); }, yenile: (y: readonly number[]) => { sira = y; surum += 1; iletiler = [{ type: '$db', store: 'pkgs', id: '', plan: true }]; } };
}
const ekrandaki = (n: number) => screen.findByRole('button', { name: new RegExp(`^Aktif iş: Deneme parça ${String(n)}`) }, uzun);
const kart = (n: number, ad: 'başlat' | 'aç' = 'başlat') => screen.getByRole('button', { name: `UE-DENEME-${String(n)} · ${ad}` });
const soruda = async (dugme: string) => {
  const p = await screen.findByRole('dialog', { name: 'Çalışan iş ne olsun?' }, uzun);
  await waitFor(() => { expect(p.querySelector('[data-kilitli]')).toBeNull(); }, uzun);
  fireEvent.click(within(p).getByRole('button', { name: dugme }));
};
const dur = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
// Listedeki sıra; ekrandaki iş (63) ayrı bölümdedir.
const sirada = () => [...new Set([...document.querySelectorAll('.tc-sk')].map((x) => /UE-DENEME-(\d+)/.exec(x.textContent ?? '')?.[1]))].filter((n) => n !== '63');
const ertele = () => { let coz = () => undefined as void; const s = new Promise<void>((r) => { coz = r; }); return { s, coz: () => { coz(); } }; };

describe('5148 D2: listeden Başlat', () => {
  it('T1: talimat okunana kadar kayıt yazılmaz, okununca eksik madde sorulur; çalışan iş hep çalışır', async () => {
    const b = ertele();
    const { olaylar } = await ac({ talimat: [MADDE], bekle: b.s });
    fireEvent.click(kart(63));
    await soruda('Durdur ve başlat');
    expect((await screen.findAllByRole('button', { name: /Bakılıyor/ }, uzun)).length).toBeGreaterThan(0);
    await dur(1500);
    expect(olaylar()).toEqual([]);
    b.coz();
    await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' }, uzun);
    expect(olaylar()).toEqual([]);
  }, 40000);

  it('T4: engelde Vazgeç: duruş kaydı yok, çalışan iş ekrana döner ve söylenir', async () => {
    const { olaylar } = await ac({ talimat: [MADDE] });
    fireEvent.click(kart(63));
    await soruda('Durdur ve başlat');
    const p = await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' }, uzun);
    fireEvent.keyDown(p, { key: 'Escape' });
    await ekrandaki(61);
    expect(screen.getAllByText(/UE-DENEME-63 başlamadı · UE-DENEME-61 çalışıyor/).length).toBeGreaterThan(0);
    await dur(500);
    expect(olaylar()).toEqual([]);
  }, 40000);

  it('Talimatlara dön: seçilen iş ekranda kalır, geri dönülmez', async () => {
    const { olaylar } = await ac({ talimat: [MADDE] });
    fireEvent.click(kart(63));
    await soruda('Durdur ve başlat');
    fireEvent.click(within(await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' }, uzun)).getByRole('button', { name: 'Talimatlara dön' }));
    await dur(1200);
    await ekrandaki(63);
    expect(olaylar()).toEqual([]);
  }, 40000);

  it('Talimatlara dönüp büyük tuşla başlatınca baştaki durdurma seçimi geçerlidir', async () => {
    const { olaylar } = await ac({ talimat: [MADDE], kipler: { 'uretim-emirleri.terminal-talimat-eksigi': 'uyar' } });
    fireEvent.click(kart(63));
    await soruda('Durdur ve başlat');
    const eksik = async (dugme: string) => { fireEvent.click(within(await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' }, uzun)).getByRole('button', { name: dugme })); };
    await eksik('Talimatlara dön');
    await dur(1000);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    const buyuk = () => [...document.querySelectorAll<HTMLButtonElement>('.tc-ie-buyuk')].find((b) => /Başlat/.test(b.textContent ?? '') && b.dataset.kilitli === undefined);
    await waitFor(() => { expect(buyuk()).toBeTruthy(); }, uzun);
    fireEvent.click(buyuk()!);
    await eksik('Yine de başlat');
    await waitFor(() => { expect(olaylar()).toEqual(['61 stopped', '63 running']); }, uzun);
  }, 40000);

  // Kural "Uyarır": kart penceresi açılmaz, geçiş izi yazılırken ekranda soru yoktur; bu bekleme vazgeçme değildir.
  it.each([
    [50, 'Çalışsın, başlat', ['63 running']],
    [1500, 'Çalışsın, başlat', ['63 running']],
    [1500, 'Durdur ve başlat', ['61 stopped', '63 running']],
  ] as const)('ortak cihazda kişi kartı izi %i ms sürer, %s: seçilen iş başlar, öteki işe iz yazılmaz', async (sure, secim, beklenen) => {
    const ortak = { sure, iz: [] as string[] };
    const { olaylar } = await ac({ ortak, kipler: { 'uretim-emirleri.terminal-kisi-karti': 'gec' } });
    const asil = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => asil() + 21 * 60_000);
    fireEvent.pointerDown(document.body);
    fireEvent.click(kart(63));
    await soruda(secim);
    await waitFor(() => { expect(olaylar()).toEqual(beklenen); }, uzun);
    await ekrandaki(63);
    await dur(600);
    expect(olaylar()).toEqual(beklenen);
    expect([...new Set(ortak.iz)]).toEqual(['63']);
  }, 40000);

  it('kişi kartı izi yazılırken iş listeden kalkarsa işlem ekrana gelen iş için sürmez', async () => {
    const ortak = { sure: 2500, iz: [] as string[] };
    const { olaylar, yenile } = await ac({ calisan: [], ortak, kipler: { 'uretim-emirleri.terminal-kisi-karti': 'gec' } });
    const asil = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => asil() + 21 * 60_000);
    fireEvent.pointerDown(document.body);
    fireEvent.click(kart(63));
    await waitFor(() => { expect(ortak.iz).toEqual(['63']); }, uzun);
    yenile([64]);
    await ekrandaki(64);
    await dur(3500);
    expect(olaylar()).toEqual([]);
    expect(ortak.iz).toEqual(['63']);
  }, 40000);

  it('durdur: çalışan iki işin duruşu ile başlatma art arda, tek kez yazılır; Geri al duranı çalıştırmaz', async () => {
    const { olaylar } = await ac({ calisan: [61, 62] });
    fireEvent.click(kart(63));
    await soruda('Durdur ve başlat');
    await waitFor(() => { expect(olaylar()).toEqual(['61 stopped', '62 stopped', '63 running']); }, uzun);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Geri al/ }, uzun))[0]!);
    await waitFor(() => { expect(olaylar()).toHaveLength(4); }, uzun);
    expect(olaylar()[3]).toBe('63 queued');
    expect(olaylar().filter((x) => x === '61 running')).toEqual([]);
  }, 40000);

  it('çalışsın: yalnız başlatma yazılır', async () => {
    const { olaylar } = await ac();
    fireEvent.click(kart(63));
    await soruda('Çalışsın, başlat');
    await waitFor(() => { expect(olaylar()).toEqual(['63 running']); }, uzun);
    await ekrandaki(63);
  }, 40000);

  it('T2: okunurken liste yeni sırayla gelir, yine seçilen iş başlar', async () => {
    const b = ertele();
    const { olaylar, yenile } = await ac({ bekle: b.s });
    fireEvent.click(kart(63));
    await soruda('Çalışsın, başlat');
    yenile([64, 63, 61]);
    await waitFor(() => { expect(sirada()).toEqual(['64', '61']); }, uzun);
    b.coz();
    await waitFor(() => { expect(olaylar()).toEqual(['63 running']); }, uzun);
  }, 40000);

  it('okunurken iş listeden kalkarsa hiçbiri başlamaz ve söylenir', async () => {
    const b = ertele();
    const { olaylar, yenile } = await ac({ calisan: [], bekle: b.s });
    fireEvent.click(kart(63));
    await screen.findAllByRole('button', { name: /Bakılıyor/ }, uzun);
    yenile([64]);
    expect((await screen.findAllByText(/UE-DENEME-63 ekrandan kalktı; başlatılmadı/, undefined, uzun)).length).toBeGreaterThan(0);
    b.coz();
    await dur(700);
    expect(olaylar()).toEqual([]);
  }, 40000);

  it('bir başlatma sürerken ikinci kart söylenerek reddedilir; çift dokunma tek başlatmadır', async () => {
    const b = ertele();
    const { olaylar } = await ac({ calisan: [], bekle: b.s });
    fireEvent.click(kart(63)); fireEvent.click(kart(63));
    fireEvent.click(kart(64));
    expect((await screen.findAllByText(/UE-DENEME-63 başlatılıyor; önce o bitsin/, undefined, uzun)).length).toBeGreaterThan(0);
    b.coz();
    await waitFor(() => { expect(olaylar()).toEqual(['63 running']); }, uzun);
    await dur(500);
    expect(olaylar()).toEqual(['63 running']);
  }, 40000);

  it('talimat okunamazsa söylenir ve büyük tuş gibi sürer', async () => {
    const { olaylar } = await ac({ calisan: [], talimat: null });
    fireEvent.click(kart(63));
    expect((await screen.findAllByText(/Talimat okunamadı/, undefined, uzun)).length).toBeGreaterThan(0);
    await waitFor(() => { expect(olaylar()).toEqual(['63 running']); }, uzun);
  }, 40000);

  it('sunucu başlatmayı reddederse ikisi birlikte söylenir, duran iş ekrana gelir', async () => {
    const { olaylar } = await ac();
    fireEvent.click(kart(63));
    await soruda('Durdur ve başlat');
    await waitFor(() => { expect(olaylar()).toEqual(['61 stopped', '63 running']); }, uzun);
    act(() => { window.dispatchEvent(new CustomEvent('arkon-rejected', { detail: { kind: 'events', msg: 'ORN ret', row: { state: 'running', orderNo: 'UE-DENEME-63', pkgId: 'tmi-ie-63' } } })); });
    expect((await screen.findAllByText(/UE-DENEME-61 durduruldu, UE-DENEME-63 başlamadı · ORN ret/, undefined, uzun)).length).toBeGreaterThan(0);
    await ekrandaki(61);
    expect(screen.getAllByRole('button', { name: /Devam et/ }).length).toBeGreaterThan(0);
  }, 40000);

  it('T4: bağlantı yokken durdurma ve başlatma kuyruğa aynı sırayla girer, gelince o sırayla gider', async () => {
    const b = ertele();
    const { olaylar, baglanti } = await ac({ bekle: b.s });
    fireEvent.click(kart(63));
    await soruda('Durdur ve başlat');
    await screen.findAllByRole('button', { name: /Bakılıyor/ }, uzun);
    baglanti(false);
    b.coz();
    await screen.findAllByRole('button', { name: /^Durdur/ }, uzun);
    await dur(500);
    expect(olaylar()).toEqual([]);
    baglanti(true);
    await waitFor(() => { expect(olaylar()).toEqual(['61 stopped', '63 running']); }, uzun);
  }, 40000);

  // T3: engeli geçen kayıt, büyük tuşla başlatınca yazılanla aynıdır.
  it.each([
    ['zorunlu talimat', { talimat: [MADDE], kipler: { 'uretim-emirleri.terminal-talimat-eksigi': 'uyar' } }, '1 zorunlu madde eksik', 'Yine de başlat'],
    ['malzeme kartı', { kipler: { 'uretim-emirleri.terminal-kartsiz-baslatma': 'durdur' } }, 'Malzeme kartını okut', null],
    ['engel yok', {}, null, null],
  ] as const)('T3: %s, listeden ve büyük tuştan aynı soru ve aynı kayıt', async (_ad, secenek, soru, gec) => {
    const yazilan: Record<string, unknown>[][] = [];
    for (const listeden of [true, false]) {
      const { satirlar } = await ac({ calisan: [], ...secenek });
      if (listeden) fireEvent.click(kart(63));
      else {
        const buyuk = () => [...document.querySelectorAll<HTMLButtonElement>('.tc-ie-buyuk')].find((b) => /Başlat/.test(b.textContent ?? '') && b.dataset.kilitli === undefined);
        await waitFor(() => { expect(buyuk()).toBeTruthy(); }, uzun);
        await dur(400);
        fireEvent.click(buyuk()!);
      }
      if (soru !== null) {
        const p = await screen.findByRole('dialog', { name: soru }, uzun);
        expect(satirlar()).toEqual([]);
        if (gec !== null) fireEvent.click(within(p).getByRole('button', { name: gec }));
        else {
          fireEvent.change(within(p).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
          fireEvent.click(within(p).getByRole('button', { name: /Kartla başlat/ }));
        }
      }
      await waitFor(() => { expect(satirlar().length).toBeGreaterThan(0); }, uzun);
      await dur(300);
      yazilan.push(satirlar().map(({ cid: _c, at: _a, ts: _t, id: _i, ...x }) => x));
      cleanup(); window.localStorage.clear(); window.sessionStorage.clear();
    }
    expect(yazilan[0]).toHaveLength(1);
    expect(yazilan[0]).toMatchObject([{ pkgId: 'tmi-ie-63', state: 'running' }]);
    expect(yazilan[1]).toEqual(yazilan[0]);
  }, 60000);

  // Başlamamış bekleyen iş listeye hiç gelmez; ayarı başlamış olan gelir.
  it('bekletilen iş: ayar kapatıyorsa düğme kapalı ve nedeni yazılı, geçiriyorsa açık', async () => {
    await ac({ bekletme: 'ORN karar', kipler: { 'uretim-emirleri.terminal-emir-beklemede': 'durdur' } });
    await waitFor(() => { expect(kart(63).matches(':disabled')).toBe(true); }, uzun);
    expect(kart(63).closest('.tc-sk-satir')?.textContent).toContain('Emir beklemede · ORN karar');
    cleanup();
    await ac({ bekletme: 'ORN karar', kipler: { 'uretim-emirleri.terminal-emir-beklemede': 'gec' } });
    await waitFor(() => { expect(kart(63).matches(':disabled')).toBe(false); }, uzun);
  }, 40000);

  it('kartta malzeme durumu yazar; 30 işlik listede istek sayısı 3 işliktekiyle aynıdır', async () => {
    const girdi = (n: number, eksik: boolean) => ({ uretimEmriId: n, siradaki: true, calisiyor: false, kalanAdet: 5, malzemeler: [{ malzemeId: 1, kod: 'ORN-1', ad: 'ORN çubuk', eksik, tasinan: false, yerler: [], istek: null, birAdet: '1.000', gereken: '5.000', istasyonda: eksik ? '0.000' : '5.000', birim: 'adet' }] });
    const say = async (ek: readonly number[]) => {
      const { okunan } = await ac({ ek, malzeme: { isler: [girdi(63, false), girdi(64, true)] } });
      await screen.findByText('Malzeme hazır', undefined, uzun);
      expect(screen.getByText('1 girdi eksik')).toBeTruthy();
      await dur(800);
      // İleti yoklaması saatle çalışır; sayısı listenin uzunluğundan değil geçen süreden gelir.
      const n = okunan.filter((a) => !a.includes('/arkon/iletiler')).length;
      cleanup();
      return n;
    };
    const az = await say([]);
    expect(await say(Array.from({ length: 27 }, (_, i) => 100 + i))).toBe(az);
  }, 60000);
});
