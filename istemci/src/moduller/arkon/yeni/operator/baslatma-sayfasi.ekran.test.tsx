import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as KartDegistir from '../../../../ortak/veri/kart-degistir.ts';
import { arkonAc, OPERATOR, sunucuKur } from '../test-ortak.tsx';

// Kişi kartı kabukta okunur; testte okutma dinleyicilere doğrudan bildirilir.
const kartDinleyicileri: ((k: { id: number }) => void)[] = [];
vi.mock('../../../../ortak/veri/kart-degistir.ts', async (asil) => ({
  ...(await asil<typeof KartDegistir>()),
  kartOkununca: (f: (k: { id: number }) => void) => { kartDinleyicileri.push(f); return () => { kartDinleyicileri.splice(kartDinleyicileri.indexOf(f), 1); }; },
}));
const kisiKartiOkut = () => { act(() => { for (const f of [...kartDinleyicileri]) f({ id: OPERATOR.kullanici.id }); }); };
const bosKal = (dk: number) => { const asil = performance.timeOrigin; vi.spyOn(Date, 'now').mockImplementation(() => asil + performance.now() + dk * 60_000); fireEvent.pointerDown(document.body); };

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

// jsdom kaydırmaz.
Element.prototype.scrollIntoView = () => undefined;
const uzun = { timeout: 10000 } as const;
const TALIMAT = 'uretim-emirleri.terminal-talimat-eksigi', KARTSIZ = 'uretim-emirleri.terminal-kartsiz-baslatma';
const MADDE = { id: 1, sira: 1, ad: 'ORN aparatı bağla', aciklama: null, asama: 'on_hazirlik', zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null };
const cevap = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
const lot = (id: number, uretimEmriId = 63) => ({ id, uretimEmriId, etiket: `ORN-UL-${String(id)}`, lotNo: 'ORN-LT', malzemeKod: 'ORN-MLZ', malzemeAd: 'Deneme çubuk', adet: 10, birim: 'adet', verilen: '20', istasyondaSatirVar: true, sayilan: null, sinir: null });

interface Durum { makine?: boolean; talimat?: boolean; madde?: 'sor' | 'uyar' | 'durdur' | 'gec' | null; uyari?: boolean; kartlar?: ReturnType<typeof lot>[]; kartsiz?: string; gecis?: () => Response; kisiKarti?: 'sor' | 'gec'; tazeKart?: ReturnType<typeof lot>[]; izSure?: () => number }
let sayac = 0;
async function ac({ makine = false, talimat = false, madde = null, uyari = false, kartlar = [], kartsiz = 'gec', gecis = () => cevap({ kayitId: 1 }), kisiKarti, tazeKart, izSure = () => 0 }: Durum) {
  const surum = (sayac += 10);
  let tiklandi = false, eklenen = 0, kalkti = false, durum = 'setup', okundu = !talimat, iletiler: unknown[] = [];
  const kayitlar: string[] = [];
  const pkg = () => ({
    id: 'tmi-ie-63', no: 'UE-DENEME-63', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
    target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], samp: [], steps: [], seq: 1,
    ...(uyari ? { rules: { warns: [{ id: 'w1', t: 'ORN ayna basıncını düşür', lvl: 'crit', when: 'start', n: 1, ack: true }] } } : {}),
    tmi: { emirId: 63, isEmriId: 630, opNo: 10, oncullu: false },
    status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2 + eklenen, publishedAt: 2, by: 'Deneme',
  });
  const mcs = ['MK-1', 'MK-2'].map((id) => ({ id, name: `Deneme ${id}`, st: 'IST-1' }));
  const istekler = sunucuKur({ ...OPERATOR, istasyon: 'IST-1' }, { belgeler: { kv: [{ kimlik: 'plant', surum, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: makine ? mcs : [] } } }] } });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres), oku = (istek?.method ?? 'GET') === 'GET';
    if (oku && a.includes('/arkon/iletiler')) { const l = iletiler; iletiler = []; return cevap({ son: 5, iletiler: l }); }
    if (oku && /\/arkon\/belgeler\/pkgs(\?|$)/.test(a)) return cevap({ belgeler: kalkti ? [] : [{ kimlik: 'tmi-ie-63', surum: surum + eklenen, govde: pkg() }] });
    if (oku && /\/arkon\/belgeler\/results(\?|\/|$)/.test(a)) { const b = { kimlik: 'tmi-ie-63', surum: surum + eklenen, govde: { id: 'tmi-ie-63', no: 'UE-DENEME-63', state: durum, good: 0, scrap: 0, meas: {}, pins: [], at: Date.now() } }; return cevap(/results\//.test(a) ? { belge: b } : { belgeler: [b] }); }
    if (a.endsWith('/uretim-emirleri/terminal-kurallari')) return cevap({ ayarlar: Object.entries({ [TALIMAT]: madde ?? 'gec', [KARTSIZ]: kartsiz, ...(kisiKarti ? { 'uretim-emirleri.terminal-kisi-karti': kisiKarti } : {}) }).map(([anahtar, deger]) => ({ ayar: { anahtar, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null })), maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 });
    if (a.includes('/arkon/refakat-kartlari')) return cevap({ kartlar: tiklandi && tazeKart ? tazeKart : kartlar });
    if (a.includes('/adimli-emirler/63/hazirlik')) { const maddeler = [{ madde: 'talimat-okundu', durum: okundu ? 'tamam' : 'eksik', muafTutulur: false, isEmriDuzeyi: true }]; return cevap({ maddeler, muafiyetler: [], isEmirleri: [{ isEmriId: 630, opNo: 10, ad: 'Torna', bitti: false, maddeler }] }); }
    if (a.endsWith('/63/talimat-okundu')) { okundu = true; kayitlar.push('talimat okundu'); return cevap({ isEmriId: 630, surum: 1 }); }
    if (a.endsWith('/63/terminal-gecis')) { const c = gecis(); kayitlar.push(`geçiş ${String(c.status)} ${(JSON.parse(String(istek?.body)) as { gerekce: string }).gerekce}`); return c; }
    if (kisiKarti && a.endsWith('/oturum/cihaz')) return cevap({ ortak: true, id: 1, ad: 'Deneme tableti', profil: 'istasyon' });
    if (a.endsWith('/alisma-kisi-karti')) { kayitlar.push('kişi izi'); await dur(izSure()); return cevap({ kayitId: 1 }); }
    if (a.endsWith('/63/talimat-atlama')) { kayitlar.push('atlama'); return cevap({ kayitId: 1 }); }
    if (oku && /\/uretim-emirleri\/63$/.test(a)) return cevap({ adimlar: madde === null ? [] : [MADDE] });
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  await screen.findByRole('heading', { name: /UE-DENEME-63/ }, uzun);
  if (madde !== null) await waitFor(() => { expect(document.body.textContent).toMatch(/aparat|zorunlu/i); }, uzun);
  const buyuk = () => document.querySelector<HTMLButtonElement>('.tc-ie-buyuk:not([data-kilitli], :disabled)');
  await waitFor(() => { expect(buyuk()?.textContent).toMatch(/Başlat/); }, uzun);
  if (kisiKarti) bosKal(21);
  if (kartlar.length > 0 || talimat) await new Promise((r) => { setTimeout(r, 300); });
  tiklandi = true;
  fireEvent.click(buyuk()!);
  const olay = () => istekler.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar: Record<string, unknown>[] }).satirlar).filter((x) => x['state'] === 'running');
  const isKayitlari = () => istekler.filter((i) => i.yol === '/arkon/belgeler/results/tmi-ie-63/yaz').map((i) => (i.govde as { govde: { acks?: object } }).govde);
  return { kayitlar, olay, isKayitlari, kaldir: () => { kalkti = true; eklenen += 1; iletiler = [{ type: '$db', store: 'pkgs', id: '', plan: true }]; },
    baskaYerdeBasladi: () => { durum = 'running'; eklenen += 1; iletiler = [{ type: '$db', store: 'results', id: 'tmi-ie-63' }]; } };
}
const sayfa = () => screen.findByRole('dialog', { name: 'Başlamadan önce' }, uzun);
const bolum = (p: HTMLElement, ad: string) => within(p).getByRole('region', { name: ad });
const alttaki = () => { const l = document.querySelectorAll<HTMLButtonElement>('.tc-pencere-alt .tc-dugme'); return l[l.length - 1]!; };
const acilsin = async () => { await waitFor(() => { expect(alttaki().hasAttribute('data-eksik')).toBe(false); expect(alttaki().dataset['kilitli']).toBeUndefined(); expect(alttaki().disabled).toBe(false); }, uzun); };
// Eksik varken alttaki tuş ilk eksiği yazar ve oraya götürür; iş başlatmaz.
const kapali = (neden: string) => waitFor(() => { expect([alttaki().textContent, alttaki().hasAttribute('data-eksik')]).toEqual([neden, true]); }, uzun);
const dur = (ms: number) => new Promise((r) => { setTimeout(r, ms); });

describe('5148 D3: başlamadan önce tek sayfa', () => {
  it('beş sorunun hepsi: sırayla cevaplanır, kayıtlar Başlat\'ta bir kez yazılır', async () => {
    const { kayitlar, olay, isKayitlari } = await ac({ makine: true, talimat: true, madde: 'sor', uyari: true, kartlar: [lot(1), lot(2)] });
    let p = await sayfa();
    expect(within(p).getAllByRole('region').map((x) => x.getAttribute('aria-label')).filter((x) => x !== 'Makineler')).toEqual(['Makine', 'Talimat', 'Zorunlu maddeler', 'Uyarı', 'Malzeme']);
    await kapali('Makine seç');
    fireEvent.click(within(p).getByRole('radio', { name: /MK-2/ }));
    await kapali('Talimatı oku');
    fireEvent.click(within(bolum(p, 'Talimat')).getByRole('button', { name: 'Talimatı aç' }));
    fireEvent.click(await screen.findByRole('button', { name: /Okudum, anladım/ }, uzun));
    p = await sayfa();
    await kapali('Gerekçe yaz');
    fireEvent.change(within(p).getByLabelText(/Eksik maddeyle başlatma gerekçesi/), { target: { value: 'ORN aparat serviste' } });
    await kapali('Uyarıyı oku');
    fireEvent.click(within(p).getByRole('button', { name: 'Okudum, anladım' }));
    await kapali('Malzemeyi seç');
    fireEvent.click(within(p).getByRole('button', { name: /ORN-UL-2/ }));
    await acilsin();
    expect(kayitlar).toEqual(['talimat okundu']);
    expect(olay()).toEqual([]);
    fireEvent.click(alttaki());
    fireEvent.click(alttaki());
    await waitFor(() => { expect(olay()).toHaveLength(1); }, uzun);
    expect(olay()[0]).toMatchObject({ refakatPartisiId: 2 });
    expect(JSON.stringify(olay()[0])).toContain('MK-2');
    // Uyarının okunduğu da işin kaydına yazılır.
    await waitFor(() => { expect(isKayitlari().some((g) => 'w1' in (g.acks ?? {}))).toBe(true); }, uzun);
    expect(kayitlar).toEqual(['talimat okundu', 'geçiş 200 ORN aparat serviste', 'atlama']);
    expect(screen.queryByRole('dialog')).toBeNull();
  }, 60000);

  it('Vazgeç: gerekçe, uyarı ve kart cevaplandıysa bile hiçbir kayıt yazılmaz; makine seçimi geri alınır', async () => {
    const { kayitlar, olay } = await ac({ makine: true, madde: 'uyar', uyari: true, kartlar: [lot(1), lot(2)] });
    const p = await sayfa();
    fireEvent.click(within(p).getByRole('radio', { name: /MK-2/ }));
    fireEvent.click(within(p).getByRole('button', { name: 'Okudum, anladım' }));
    fireEvent.click(within(p).getByRole('button', { name: /ORN-UL-1/ }));
    await acilsin();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await dur(600);
    expect([kayitlar, olay()]).toEqual([[], []]);
    fireEvent.click(document.querySelector('.tc-ie-buyuk')!);
    await sayfa();
    await kapali('Makine seç');
  }, 60000);

  it.each([
    ['makine', { makine: true }, 'Hangi makinede başlayacak?'],
    ['madde', { madde: 'uyar' }, '1 zorunlu madde eksik'],
    ['kart', { kartlar: [lot(1), lot(2)] }, 'Hangi lotla?'],
    ['görünmeyen malzeme', { kartsiz: 'sor' }, 'Malzeme kartını okut'],
  ] as const)('tek soru (%s) kendi penceresinde sorulur', async (_ad, d, pencere) => {
    await ac(d as unknown as Durum);
    expect(await screen.findByRole('dialog', { name: pencere }, uzun)).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Başlamadan önce' })).toBeNull();
  }, 40000);

  it('Uyarır: gerekçe istenmez, eksik madde yine geçmişe yazılır', async () => {
    const { kayitlar, olay } = await ac({ madde: 'uyar', uyari: true });
    const p = await sayfa();
    expect(within(p).queryByLabelText(/gerekçesi/)).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Okudum, anladım' }));
    await acilsin();
    fireEvent.click(alttaki());
    await waitFor(() => { expect(olay()).toHaveLength(1); }, uzun);
    expect(kayitlar).toEqual(['atlama']);
  }, 40000);

  it('Durdurur: madde işaretlenmeden Başlat açılmaz; Talimatlara dön sayfayı kapatır', async () => {
    const { kayitlar, olay } = await ac({ madde: 'durdur', uyari: true });
    const p = await sayfa();
    await kapali('Zorunlu maddeleri işaretle');
    fireEvent.click(alttaki());
    await dur(300);
    expect(olay()).toEqual([]);
    expect(bolum(p, 'Zorunlu maddeler').hasAttribute('data-engel')).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Talimatlara dön' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Başlamadan önce' })).toBeNull(); }, uzun);
    expect([kayitlar, olay()]).toEqual([[], []]);
  }, 40000);

  it('biten bölüm tek satıra iner, Değiştir yeniden açar; Talimatlara dönüp gelince yazılanlar durur', async () => {
    await ac({ makine: true, madde: 'sor', uyari: true, kartlar: [lot(1), lot(2)] });
    let p = await sayfa();
    fireEvent.click(within(p).getByRole('radio', { name: /MK-2/ }));
    await waitFor(() => { expect(bolum(p, 'Makine').textContent).toMatch(/MK-2Değiştir$/); });
    fireEvent.click(within(bolum(p, 'Makine')).getByRole('button', { name: 'Değiştir' }));
    fireEvent.click(within(p).getByRole('radio', { name: /MK-1/ }));
    await waitFor(() => { expect(bolum(p, 'Makine').textContent).toMatch(/MK-1Değiştir$/); });
    fireEvent.change(within(p).getByLabelText(/Eksik maddeyle/), { target: { value: 'ORN aparat' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Talimatlara dön' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Başlamadan önce' })).toBeNull(); }, uzun);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk:not([data-kilitli], :disabled)')).not.toBeNull(); }, uzun);
    fireEvent.click(document.querySelector('.tc-ie-buyuk')!);
    p = await sayfa();
    expect(within(p).getByLabelText<HTMLTextAreaElement>(/Eksik maddeyle/).value).toBe('ORN aparat');
  }, 60000);

  it('gerekçe yazılamazsa iş başlamaz, girilenler durur; yeniden denenince bir kez yazılır', async () => {
    let bozuk = true;
    const { kayitlar, olay } = await ac({ madde: 'sor', uyari: true, gecis: () => (bozuk ? cevap({ hata: { kod: 'IC_HATA', mesaj: 'ORN sunucu hatası' } }, 500) : cevap({ kayitId: 1 })) });
    const p = await sayfa();
    const alan = () => within(p).getByLabelText<HTMLTextAreaElement>(/Eksik maddeyle başlatma gerekçesi/);
    fireEvent.change(alan(), { target: { value: 'ORN aparat serviste' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Okudum, anladım' }));
    await acilsin();
    fireEvent.click(alttaki());
    expect((await within(p).findByRole('alert', {}, uzun)).closest('.tc-pencere-alt')?.textContent).toContain('İş başlamadı; yazdıklarınız duruyor');
    expect(alan().value).toBe('ORN aparat serviste');
    expect(kayitlar.filter((x) => x === 'atlama')).toEqual([]);
    expect(olay()).toEqual([]);
    bozuk = false;
    await acilsin();
    fireEvent.click(alttaki());
    await waitFor(() => { expect(olay()).toHaveLength(1); }, uzun);
    expect(kayitlar.filter((x) => x.startsWith('geçiş 200') || x === 'atlama')).toEqual(['geçiş 200 ORN aparat serviste', 'atlama']);
  }, 60000);

  it('sayfa açıkken iş başka cihazda başlarsa Başlat kapanır; ikinci başlatma yazılmaz', async () => {
    const { kayitlar, olay, baskaYerdeBasladi } = await ac({ madde: 'uyar', uyari: true });
    fireEvent.click(within(await sayfa()).getByRole('button', { name: 'Okudum, anladım' }));
    await acilsin();
    baskaYerdeBasladi();
    await waitFor(() => { expect([alttaki().textContent, alttaki().disabled]).toEqual(['İşin durumu değişti', true]); }, { timeout: 20000 });
    fireEvent.click(alttaki());
    await dur(400);
    expect([kayitlar, olay()]).toEqual([[], []]);
  }, 60000);

  it('sayfa açıkken iş listeden kalkarsa sayfa kapanır, kayıt yazılmaz', async () => {
    const { kayitlar, olay, kaldir } = await ac({ madde: 'uyar', uyari: true });
    await sayfa();
    kaldir();
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Başlamadan önce' })).toBeNull(); }, { timeout: 20000 });
    expect([kayitlar, olay()]).toEqual([[], []]);
  }, 60000);

  it('ortak cihaz, kişi kartı istenir: sayfa boş kalırsa Başlat\'ta kart yeniden sorulur, yazılanlar durur', async () => {
    const { kayitlar, olay } = await ac({ madde: 'sor', uyari: true, kisiKarti: 'sor' });
    await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, uzun);
    kisiKartiOkut();
    const p = await sayfa();
    fireEvent.change(within(p).getByLabelText(/Eksik maddeyle/), { target: { value: 'ORN aparat serviste' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Okudum, anladım' }));
    await acilsin();
    bosKal(45);
    fireEvent.click(alttaki());
    await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, uzun);
    expect([kayitlar, olay()]).toEqual([[], []]);
    kisiKartiOkut();
    await waitFor(() => { expect(olay()).toHaveLength(1); }, uzun);
    expect(kayitlar).toEqual(['geçiş 200 ORN aparat serviste', 'atlama']);
  }, 60000);

  it.each([[0, 1], [45, 2]])('ortak cihaz, kural Uyarır: sayfa %i dakika açık kalınca geçiş izi %i kez yazılır', async (dk, kez) => {
    const { kayitlar, olay } = await ac({ madde: 'uyar', uyari: true, kisiKarti: 'gec' });
    fireEvent.click(within(await sayfa()).getByRole('button', { name: 'Okudum, anladım' }));
    await acilsin();
    if (dk > 0) bosKal(dk);
    fireEvent.click(alttaki());
    await waitFor(() => { expect(olay()).toHaveLength(1); }, uzun);
    await dur(400);
    expect(kayitlar.filter((x) => x === 'kişi izi')).toHaveLength(kez);
  }, 60000);

  const okudum = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Okudum, anladım' }, uzun)); };
  const lotSec = async () => { fireEvent.click(await screen.findByRole('button', { name: /ORN-UL-2/ }, uzun)); };
  const izDurumlari: [string, Durum, () => Promise<void>][] = [
    ['liste tazelenince tek soru kalır', { uyari: true, kartsiz: 'sor', tazeKart: [lot(1)] }, okudum],
    ['soru yok, tazelenince kart bulunur', { kartsiz: 'sor', tazeKart: [lot(1)] }, () => Promise.resolve()],
    ['tek soru uyarı', { uyari: true }, okudum],
    ['tek soru iki lot', { kartlar: [lot(1), lot(2)] }, lotSec],
    ['tazelenince iki soru', { uyari: true, kartsiz: 'sor', tazeKart: [lot(1), lot(2)] }, async () => { await sayfa(); await okudum(); await lotSec(); await acilsin(); fireEvent.click(alttaki()); }],
  ];
  it.each(izDurumlari)('ortak cihaz, kural Uyarır: %s; geçiş izi başlatma başına bir kez', async (_ad, d, cevapla) => {
    const { kayitlar, olay } = await ac({ ...d, kisiKarti: 'gec' });
    await cevapla();
    await waitFor(() => { expect(olay()).toHaveLength(1); }, uzun);
    await dur(400);
    expect(kayitlar.filter((x) => x === 'kişi izi')).toHaveLength(1);
  }, 60000);

  it('ortak cihaz, kural Uyarır: vazgeçip yeniden başlatınca yeni iz yazılır; iz yazılırken Vazgeç sayfayı kapalı tutar', async () => {
    let sure = 0;
    const { kayitlar, olay } = await ac({ madde: 'uyar', uyari: true, kisiKarti: 'gec', izSure: () => sure });
    let p = await sayfa();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await dur(1000);
    fireEvent.click(document.querySelector('.tc-ie-buyuk')!);
    p = await sayfa();
    expect(kayitlar).toEqual(['kişi izi', 'kişi izi']);
    await okudum();
    await acilsin();
    bosKal(45);
    sure = 1200;
    fireEvent.click(alttaki());
    await dur(200);
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await dur(1800);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(olay()).toEqual([]);
    expect(kayitlar.filter((x) => x !== 'kişi izi')).toEqual([]);
    // Kapalı kalan sayfa sonraki başlatmayı da etkilemez: yeni iz yazılır, sayfa açılır.
    sure = 0;
    const once = kayitlar.length;
    fireEvent.click(document.querySelector('.tc-ie-buyuk')!);
    await sayfa();
    expect(kayitlar).toHaveLength(once + 1);
  }, 60000);

  it('ortak cihaz, kişi kartı penceresinde Vazgeç: sayfa kapanır, kayıt yazılmaz, makine seçimi geri alınır', async () => {
    const { kayitlar, olay } = await ac({ makine: true, uyari: true, kisiKarti: 'sor' });
    await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, uzun);
    kisiKartiOkut();
    let p = await sayfa();
    fireEvent.click(within(p).getByRole('radio', { name: /MK-2/ }));
    await okudum();
    await acilsin();
    bosKal(45);
    fireEvent.click(alttaki());
    const kart = await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, uzun);
    fireEvent.click(within(kart).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); }, uzun);
    expect([kayitlar, olay()]).toEqual([[], []]);
    // Makine yeniden sorulur.
    fireEvent.click(document.querySelector('.tc-ie-buyuk')!);
    if (await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, { timeout: 1500 }).catch(() => null)) kisiKartiOkut();
    p = await sayfa();
    expect(within(p).getByRole('radio', { name: /MK-2/ })).toBeTruthy();
  }, 60000);

  it('başka işin kartı reddedilir; okutulan kart yalnız seçilir, işi başlatmaz', async () => {
    const { olay } = await ac({ uyari: true, kartlar: [lot(1), lot(2), lot(9, 64)] });
    const p = await sayfa();
    const yaz = (v: string) => { fireEvent.change(within(p).getByLabelText('Malzeme kartı'), { target: { value: v } }); fireEvent.click(within(p).getByRole('button', { name: 'Kartı seç' })); };
    yaz('RP:9');
    expect((await screen.findAllByText(/ORN-UL-9 başka işin kartı/, undefined, uzun)).length).toBeGreaterThan(0);
    yaz('RP:2');
    expect(await within(p).findByText('Seçilen kart: ORN-UL-2')).toBeTruthy();
    await dur(400);
    expect(olay()).toEqual([]);
    fireEvent.click(within(p).getByRole('button', { name: 'Değiştir' }));
    expect(within(p).getByRole('button', { name: /ORN-UL-1/ })).toBeTruthy();
  }, 40000);
});
