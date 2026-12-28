import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type * as KartDegistir from '../../../../ortak/veri/kart-degistir.ts';
import type { HataliCevabi, HataliGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 5452: kalite panelinde bulunan kusurlu parça nedeniyle kaliteye ayrılır; panelin kaydı yalnız ayırma yazılınca değişir. Adlar uydurmadır.

// Kişi kartı kabukta okunur; testte okutma dinleyicilere doğrudan bildirilir.
const kartDinleyicileri: ((k: { id: number }) => void)[] = [];
vi.mock('../../../../ortak/veri/kart-degistir.ts', async (asil) => ({
  ...(await asil<typeof KartDegistir>()),
  kartOkununca: (f: (k: { id: number }) => void) => { kartDinleyicileri.push(f); return () => { kartDinleyicileri.splice(kartDinleyicileri.indexOf(f), 1); }; },
}));
const kartOkut = () => { act(() => { for (const f of [...kartDinleyicileri]) f({ id: OPERATOR.kullanici.id }); }); };

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ID = 'tmi-ie-81';
const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'KAL-1' };
const TESIS = { wcs: [{ id: 'KON', name: 'Deneme kontrol' }], sts: [{ id: 'KAL-1', name: 'Deneme kontrol', wc: 'KON', t: 'kalite' }], mcs: [] };
const HATALI = '/uretim-emirleri/81/hatali';
type Hal = 'kabul' | 'ret' | 'kopuk' | 'lot' | 'sayilmayan';
interface Muayene { i: number; ok: boolean; def: string[] }
type Sonuc = Record<string, unknown> & { good?: number; scrap?: number; sr?: { insp?: Muayene[]; gm?: Record<string, number>; cur?: { def?: string[] } } };

function kur({ opTipi = 'BM', saglam = 0, izinler = ['page.op', 'prod.run', 'prod.fix', 'q.decide', 'q.meas', 'logi.req'], tmi = true, state = 'running', plan = [], ortak = false, payNo }: { opTipi?: string; saglam?: number; izinler?: string[]; tmi?: boolean; state?: string; plan?: object[]; ortak?: boolean; payNo?: number } = {}) {
  const h = { surum: 1, saglam, hatali: 0 as number | null, hal: 'kabul' as Hal, kapi: null as Promise<void> | null, okumaKapisi: null as Promise<void> | null, okunan: 0, iletiler: [] as unknown[], kalkti: false, sonuc: { id: ID, no: 'UE-DENEME-81', good: saglam, scrap: 0, state, meas: {}, pins: [], sr: {}, at: Date.now() } as Sonuc };
  const paket = () => ({
    id: ID, no: 'UE-DENEME-81', opType: 'kalite', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 30 · Son kontrol', machine: 'KAL-1', target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
    plan, steps: [], status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme',
    ...(tmi ? { tmi: { emirId: 81, isEmriId: 81, opNo: 30, opTipi, ...(payNo === undefined ? {} : { parca: { no: payNo } }), saglam: h.saglam, ...(h.hatali === null ? {} : { hatali: h.hatali }), aql: { n: 5, ac: 0, re: 1 } } } : {}),
  });
  const istekler = sunucuKur(ISTASYONLU, {
    belgeler: {
      get pkgs() { return [h.kalkti ? { kimlik: 'tmi-ie-82', surum: h.surum, govde: { ...paket(), id: 'tmi-ie-82', no: 'UE-DENEME-82', tmi: { emirId: 82, isEmriId: 82, opNo: 30, opTipi, saglam: 0, hatali: 0 } } } : { kimlik: ID, surum: h.surum, govde: paket() }]; },
      get results() { return [{ kimlik: ID, surum: h.surum, govde: h.sonuc }]; },
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'perms', surum: 1, govde: { v: { operator: izinler } } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
    },
  });
  const govdeler: HataliGovdesi[] = [];
  const asil = globalThis.fetch;
  const cevap = (g: unknown, status = 200) => new Response(JSON.stringify(g), { status, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
    if (yol === '/arkon/iletiler' && (istek?.method ?? 'GET') === 'GET') return cevap({ son: h.surum, iletiler: h.iletiler.splice(0) });
    if (yol === `/arkon/belgeler/results/${ID}` && h.okumaKapisi !== null) {
      const eski = await asil(adres, istek);
      // İlk okuma cihazın aynasını yeniler; ekrana inen okuma ondan sonrakidir.
      if (h.okunan++ > 0) await h.okumaKapisi;
      return eski;
    }
    if (yol === '/oturum/cihaz') return cevap(ortak ? { ortak: true, id: 1, ad: 'Deneme tableti', profil: 'istasyon' } : { ortak: false });
    if (yol === '/adimli-emirler/81/is-emirleri/81/giren-siniri') return cevap({ giren: null, sayilan: 0, kesin: true });
    if (yol === `${HATALI}-kayitlari/iptal-adayi`) return cevap({ kayit: null, engel: null, bitis: null });
    if (yol === HATALI) {
      const g = JSON.parse(String(istek?.body)) as HataliGovdesi;
      govdeler.push(g);
      if (h.kapi !== null) await h.kapi;
      if (h.hal === 'kopuk') throw new TypeError('Failed to fetch');
      if (h.hal === 'ret') return cevap({ kod: 'DOGRULAMA', mesaj: 'Deneme reddi' }, 422);
      if (h.hal === 'lot' && g.refakatPartisiId === undefined) return cevap({ kod: 'CAKISMA', mesaj: 'Lot seçin', ayrinti: { neden: 'lot-secilmeli', lotlar: [{ id: 5, lotNo: 'ORN-LOT-1', kalan: 4 }, { id: 6, lotNo: 'ORN-LOT-2', kalan: 6 }] } }, 409);
      if (h.hal === 'sayilmayan' && g.sayilmayanNedeni === undefined) return cevap({ kod: 'CAKISMA', mesaj: 'Sayılmadı', ayrinti: { neden: 'onceki-operasyonda-sayilmadi', adet: 1, opNo: 20 } }, 409);
      h.hatali = (h.hatali ?? 0) + g.adet;
      if (g.saglamdan === true) { h.saglam -= g.adet; h.sonuc = { ...h.sonuc, good: h.saglam }; }
      h.surum++;
      return cevap({ kayitId: 31, hedefEmir: { id: 82, emirNo: 'UE-DENEME-81/1' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null } satisfies HataliCevabi);
    }
    if (yol === `/arkon/belgeler/results/${ID}/yaz`) { h.sonuc = (JSON.parse(String(istek?.body)) as { govde: Sonuc }).govde; h.surum++; }
    return asil(adres, istek);
  });
  return { h, istekler, govdeler };
}

const ARA = { timeout: 10000 };
const bekle = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
const sayimlar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar: { kind: string; delta: number; reason?: string | null }[] }).satirlar);
const muayeneler = (s: Sonuc) => (s.sr?.insp ?? []).map((m) => ({ i: m.i, ok: m.ok, def: m.def }));
const kirmizilar = () => document.querySelectorAll('.tc-ay2-muayeneler > [data-durum="red"]').length;
const kusur = (ad: string) => screen.getByRole('button', { name: ad });
const pencere = () => screen.findByRole('dialog', { name: 'Hatalı parça' }, ARA);

async function ac(k: ReturnType<typeof kur>): Promise<void> {
  arkonAc('/uretim-terminali');
  expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, ARA)).toBeTruthy();
  await bekle(300);
  expect(k.govdeler).toEqual([]);
  if (document.querySelector('.tc-ay2-kalite, .tc-ay2-gorsel') === null) fireEvent.click(screen.getByRole('button', { name: /Muayene/ }));
  await waitFor(() => { expect(document.querySelector('.tc-ay2-kalite, .tc-ay2-gorsel')).not.toBeNull(); }, ARA);
}
async function red(...kusurlar: string[]): Promise<void> {
  for (const k of kusurlar) fireEvent.click(kusur(k));
  fireEvent.click(await screen.findByRole('button', { name: 'Parça red · kaydet' }));
}
async function ayir(not?: string): Promise<void> {
  const p = within(await pencere());
  if (not !== undefined) fireEvent.change(p.getByLabelText('Not'), { target: { value: not } });
  fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
  fireEvent.click(p.getByRole('button', { name: 'Kaliteye ayır' }));
}

describe('5452 muayenede red', () => {
  it('neden sorulur; muayene kaydı sunucu ayırmayı yazdıktan sonra bir kez değişir, hurda sayımı gitmez', async () => {
    const k = kur();
    await ac(k);
    let birak: () => void = () => undefined;
    k.h.kapi = new Promise((r) => { birak = r; });
    await red('Çizik', 'Çapak');
    const p = within(await pencere());
    expect((p.getByLabelText('Not') as HTMLInputElement).value).toBe('Muayene 1: Çizik, Çapak');
    expect((p.getByLabelText('Hatalı adet') as HTMLInputElement).readOnly).toBe(true);
    expect((p.getByRole('button', { name: 'Hatalı adedi artır' }) as HTMLButtonElement).disabled).toBe(true);
    await ayir();
    await waitFor(() => { expect(k.govdeler).toHaveLength(1); }, ARA);
    await bekle(500);
    expect([kirmizilar(), muayeneler(k.h.sonuc)]).toEqual([0, []]);
    await act(async () => { birak(); await Promise.resolve(); });
    await waitFor(() => { expect([kirmizilar(), muayeneler(k.h.sonuc)]).toEqual([1, [{ i: 1, ok: false, def: ['Çizik', 'Çapak'] }]]); }, ARA);
    expect(k.govdeler[0]).toMatchObject({ isEmriId: 81, hurdaNedeniKodu: 'TK', adet: 1, aciklama: 'Muayene 1: Çizik, Çapak' });
    expect(kusur('Çizik').getAttribute('aria-pressed')).toBe('false');
    // Ayrılan parça geri alınmadan muayenesi tek başına silinmesin.
    expect(screen.queryByRole('button', { name: /Geri al/ })).toBeNull();
    await bekle(2500);
    expect([kirmizilar(), sayimlar(k.istekler), k.h.sonuc.scrap]).toEqual([1, [], 0]);
  }, 40000);

  it('kişinin yazdığı not gider; muayene kaydında kusur kalır; arka arkaya iki red iki kayıttır', async () => {
    const k = kur();
    await ac(k);
    await red('Çizik');
    await ayir('Kenarda iz');
    await waitFor(() => { expect(kirmizilar()).toBe(1); }, ARA);
    await red('Ezik');
    expect((within(await pencere()).getByLabelText('Not') as HTMLInputElement).value).toBe('Muayene 2: Ezik');
    await ayir();
    await waitFor(() => { expect(muayeneler(k.h.sonuc)).toEqual([{ i: 1, ok: false, def: ['Çizik'] }, { i: 2, ok: false, def: ['Ezik'] }]); }, ARA);
    expect(k.govdeler.map((g) => g.aciklama)).toEqual(['Kenarda iz', 'Muayene 2: Ezik']);
  }, 40000);

  it('uzun not sunucunun sınırında kesilir, parça yine ayrılır', async () => {
    const k = kur({ plan: [{ id: 1, nom: 'Uzun ölçü adı '.repeat(30), tol: '', tool: 'Kumpas', min: 1, max: 2 }] });
    k.h.sonuc = { ...k.h.sonuc, sr: { cur: { vals: { 1: 3 }, def: [] } } } as Sonuc;
    await ac(k);
    await red();
    await ayir();
    await waitFor(() => { expect(kirmizilar()).toBe(1); }, ARA);
    expect(k.govdeler.map((g) => g.aciklama?.length)).toEqual([300]);
  }, 40000);

  it('vazgeçilirse hiçbir şey yazılmaz, kusur seçili kalır; sonra ana ekrandan ayrılan parça muayeneye yazılmaz', async () => {
    const k = kur({ izinler: ['page.op', 'prod.run', 'prod.fix', 'q.meas', 'logi.req'] });
    await ac(k);
    await red('Çizik');
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Hatalı parça' })).toBeNull(); });
    expect([k.govdeler.length, kirmizilar(), kusur('Çizik').getAttribute('aria-pressed')]).toEqual([0, 0, 'true']);
    fireEvent.click(within(screen.getByRole('region', { name: 'Sayım', hidden: true })).getByRole('button', { name: 'Hatalı ayır', hidden: true }));
    const p = within(await pencere());
    expect([(p.getByLabelText('Not') as HTMLInputElement).value, (p.getByLabelText('Hatalı adet') as HTMLInputElement).readOnly]).toEqual(['', false]);
    await ayir();
    await waitFor(() => { expect(k.h.hatali).toBe(1); }, ARA);
    await bekle(2000);
    expect([kirmizilar(), muayeneler(k.h.sonuc), kusur('Çizik').getAttribute('aria-pressed')]).toEqual([0, [], 'true']);
  }, 40000);

  it.each<Hal>(['ret', 'kopuk'])('sunucu yazmazsa (%s) muayene değişmez; yeniden denenince bir kez yazılır', async (hal) => {
    const k = kur();
    await ac(k);
    k.h.hal = hal;
    await red('Çizik');
    await ayir();
    expect(await screen.findByText(/CORE kabul etmedi/, undefined, { timeout: 30000 })).toBeTruthy();
    expect([kirmizilar(), muayeneler(k.h.sonuc), kusur('Çizik').getAttribute('aria-pressed')]).toEqual([0, [], 'true']);
    k.h.hal = 'kabul';
    await ayir();
    await waitFor(() => { expect(muayeneler(k.h.sonuc)).toHaveLength(1); }, ARA);
    expect([k.h.hatali, kirmizilar()]).toEqual([1, 1]);
  }, 60000);

  it('kişi kartı istenirken vazgeçilirse hiçbir şey yazılmaz; kart okutulunca pencere aynı parçayla açılır', async () => {
    const k = kur({ ortak: true });
    await ac(k);
    const asil = performance.timeOrigin;
    vi.spyOn(Date, 'now').mockImplementation(() => asil + performance.now() + 21 * 60_000);
    fireEvent.pointerDown(document.body);
    await red('Çizik');
    const kart = await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, ARA);
    fireEvent.click(within(kart).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Kartınızı okutun' })).toBeNull(); });
    expect([k.govdeler.length, kirmizilar(), kusur('Çizik').getAttribute('aria-pressed')]).toEqual([0, 0, 'true']);
    await red();
    await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, ARA);
    kartOkut();
    expect((within(await pencere()).getByLabelText('Not') as HTMLInputElement).value).toBe('Muayene 1: Çizik');
    await ayir();
    await waitFor(() => { expect(muayeneler(k.h.sonuc)).toHaveLength(1); }, ARA);
    expect(k.govdeler).toHaveLength(1);
  }, 40000);

  it('bölünmüş işte parça ekrandaki paydan ayrılır', async () => {
    const k = kur({ payNo: 2 });
    await ac(k);
    await red('Çizik');
    await ayir();
    await waitFor(() => { expect(kirmizilar()).toBe(1); }, ARA);
    expect(k.govdeler).toMatchObject([{ isEmriId: 81, payNo: 2, adet: 1 }]);
  }, 40000);

  it('lot sorulursa cevaptan sonra bir ayırma ve bir muayene yazılır', async () => {
    const k = kur();
    await ac(k);
    k.h.hal = 'lot';
    await red('Çizik');
    await ayir();
    fireEvent.click(await screen.findByRole('radio', { name: /ORN-LOT-2/ }, ARA));
    expect(kirmizilar()).toBe(0);
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Kaliteye ayır' }));
    await waitFor(() => { expect(kirmizilar()).toBe(1); }, ARA);
    expect([k.h.hatali, k.govdeler.at(-1)?.refakatPartisiId, k.govdeler.at(-1)?.aciklama]).toEqual([1, 6, 'Muayene 1: Çizik']);
  }, 40000);

  // İyi sayılmış parça: sonuç belgesi eski sayıyla yazılırsa sunucunun düşürdüğü sayı geri gelir.
  it.each([['BM', 1], ['GM', 2]] as const)('iyi sayılmış parçada (%s) sayı düşer ve düşük kalır, panel kaydı da yazılır', async (opTipi, adet) => {
    const k = kur({ opTipi, saglam: 10 });
    await ac(k);
    if (opTipi === 'BM') await red('Çizik'); else fireEvent.click(kusur('Çizik 0'));
    const p = within(await pencere());
    expect(p.getByRole('radio', { name: /İyi sayılmıştı/ }).getAttribute('aria-checked')).toBe('true');
    if (adet > 1) fireEvent.click(p.getByRole('button', { name: 'Hatalı adedi artır' }));
    await ayir();
    const iyi = 10 - adet;
    await waitFor(() => { expect(opTipi === 'BM' ? muayeneler(k.h.sonuc).length : k.h.sonuc.sr?.gm?.['Çizik']).toBe(adet); }, ARA);
    await bekle(3000);
    expect([k.govdeler[0]?.saglamdan, k.h.saglam, k.h.sonuc.good, k.h.sonuc.scrap, sayimlar(k.istekler)]).toEqual([true, iyi, iyi, 0, []]);
  }, 40000);

  it('ayırmadan önce başlamış okuma eski sayıyı geri getirmez', async () => {
    const k = kur({ saglam: 10 });
    await ac(k);
    await red('Çizik');
    await pencere();
    let birak: () => void = () => undefined;
    k.h.okumaKapisi = new Promise((r) => { birak = r; });
    k.h.iletiler.push({ type: '$db', store: 'results', id: ID });
    await waitFor(() => { expect(k.h.okunan).toBeGreaterThan(1); }, ARA);
    await ayir();
    await waitFor(() => { expect(k.h.saglam).toBe(9); }, ARA);
    await bekle(300);
    k.h.okumaKapisi = null;
    await act(async () => { birak(); await Promise.resolve(); });
    await waitFor(() => { expect(muayeneler(k.h.sonuc)).toHaveLength(1); }, ARA);
    await bekle(2500);
    expect([k.h.sonuc.good, kirmizilar()]).toEqual([9, 1]);
  }, 40000);

  it('önceki operasyonda sayılmamış parça sorusu: vazgeçince hiçbir şey, cevaplanınca bir ayırma ve bir muayene yazılır', async () => {
    const k = kur();
    await ac(k);
    k.h.hal = 'sayilmayan';
    const soru = () => screen.findByRole('dialog', { name: 'Önceki operasyonda sayılmadı' }, ARA);
    await red('Çizik');
    await ayir();
    fireEvent.click(within(await soru()).getByRole('button', { name: 'Vazgeç' }));
    await bekle(300);
    expect([k.h.hatali, kirmizilar(), kusur('Çizik').getAttribute('aria-pressed')]).toEqual([0, 0, 'true']);
    fireEvent.click(await screen.findByRole('button', { name: 'Parça red · kaydet' }));
    await ayir();
    const p = within(await soru());
    fireEvent.change(p.getByRole('textbox'), { target: { value: 'Deneme gerekçesi' } });
    fireEvent.click(p.getByRole('button', { name: /[Aa]yır$/ }));
    await waitFor(() => { expect(muayeneler(k.h.sonuc)).toHaveLength(1); }, ARA);
    expect([k.h.hatali, kirmizilar()]).toEqual([1, 1]);
  }, 40000);

  const isDegissin = async (k: ReturnType<typeof kur>) => {
    k.h.kalkti = true;
    k.h.surum++;
    k.h.iletiler.push({ type: '$db', store: 'pkgs', id: ID }, { type: '$db', store: 'pkgs', id: 'tmi-ie-82' });
    expect((await screen.findAllByRole('heading', { name: /UE-DENEME-82/, hidden: true }, ARA)).length).toBeGreaterThan(0);
  };

  it('pencere açıkken ekrandaki iş değişirse parça yeni işe yazılmaz', async () => {
    const k = kur({ state: 'paused' });
    await ac(k);
    await red('Çizik');
    await pencere();
    await isDegissin(k);
    if (screen.queryByRole('dialog', { name: 'Hatalı parça' }) !== null) { await ayir(); expect(await screen.findByText(/Ekrandaki iş değişti/, undefined, ARA)).toBeTruthy(); }
    await bekle(300);
    expect(k.govdeler).toEqual([]);
  }, 40000);

  it('cevap gelmeden iş ekrandan kalkarsa muayene yine kendi işine yazılır', async () => {
    const k = kur({ state: 'paused' });
    await ac(k);
    let birak: () => void = () => undefined;
    k.h.kapi = new Promise((r) => { birak = r; });
    await red('Çizik');
    await ayir();
    await waitFor(() => { expect(k.govdeler).toHaveLength(1); }, ARA);
    await isDegissin(k);
    await act(async () => { birak(); await Promise.resolve(); });
    await waitFor(() => { expect([k.h.sonuc['id'], muayeneler(k.h.sonuc)]).toEqual([ID, [{ i: 1, ok: false, def: ['Çizik'] }]]); }, ARA);
  }, 40000);

  it('görselde ayrılan adet bilinmiyorsa kontrol edilen ve kalan yazılmaz', async () => {
    const k = kur({ opTipi: 'GM', saglam: 4 });
    k.h.hatali = null;
    await ac(k);
    const panel = document.querySelector('.tc-ay2-gorsel')!;
    expect(panel.textContent).toContain('— / —');
    expect(panel.textContent).toContain('Sağlam 4 · kusurlu — · kalan —');
  }, 40000);

  it('görselde ayrılan adet kadar döküm ve kusurlu artar', async () => {
    const k = kur({ opTipi: 'GM' });
    await ac(k);
    fireEvent.click(kusur('Çizik 0'));
    const p = within(await pencere());
    expect((p.getByLabelText('Not') as HTMLInputElement).value).toBe('Görsel kontrol: Çizik');
    fireEvent.click(p.getByRole('button', { name: 'Hatalı adedi artır' }));
    await ayir();
    expect(await screen.findByText('Sağlam 0 · kusurlu 2 · kalan 8', undefined, ARA)).toBeTruthy();
    await waitFor(() => { expect(k.h.sonuc.sr?.gm).toEqual({ Çizik: 2 }); }, ARA);
    expect([screen.getByText('2 / 10') !== null, sayimlar(k.istekler)]).toEqual([true, []]);
  }, 40000);

  it.each([['yetki yoksa', { izinler: ['page.op', 'q.decide', 'q.meas'] }, /Yetkin yok/], ['iş başlamadıysa', { state: 'queued' }, /başla/i]] as const)('%s pencere açılmaz, hiçbir şey yazılmaz', async (_ad, ayar, ileti) => {
    const k = kur({ ...ayar, izinler: [...('izinler' in ayar ? ayar.izinler : ['page.op', 'prod.run', 'q.decide', 'q.meas'])] });
    await ac(k);
    await red('Çizik');
    await bekle(300);
    expect(screen.queryByRole('dialog', { name: 'Hatalı parça' })).toBeNull();
    expect(screen.getAllByText(ileti).length).toBeGreaterThan(0);
    expect([k.govdeler.length, kirmizilar(), sayimlar(k.istekler)]).toEqual([0, 0, []]);
  }, 40000);

  it('CORE emri olmayan işte hurda nedeni sorulur; hurda nedeniyle, muayeneyle birlikte yazılır', async () => {
    const k = kur({ tmi: false });
    await ac(k);
    await red('Çizik');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Hurda nedeni?' }, ARA)).getByRole('button', { name: /Takım kırılması/ }));
    await waitFor(() => { expect(sayimlar(k.istekler)).toEqual([expect.objectContaining({ kind: 'scrap', delta: 1, reason: 'TK' })]); }, ARA);
    expect([kirmizilar(), k.govdeler.length]).toEqual([1, 0]);
  }, 40000);
});
