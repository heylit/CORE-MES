import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { arkonAc, sunucuKur, YONETICI, type Deneme } from '../test-ortak.tsx';
import { depoModulu } from '../veri/depo.ts';
import { isListesiOku, islerinGonderilecekleri } from './toplu.ts';
import type { Pkg, Result } from './tipler.ts';

// 4711: Hazırlık listesindeki "Terminale gönder" `/arkon/hazirlik?gonder=<iş emri kimliği>` ile gelir. Adlar uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (id: string, isEmriId: number, ek: Partial<Pkg> = {}): Pkg => ({
  id, no: `ORN-UE-${id}`, opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'A', op: 'Op 10', machine: 'ORN-IST', target: 10, cycle: 30, due: '', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: false }], status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'ORN',
  tmi: { emirId: isEmriId, isEmriId, opNo: 10 }, ...ek,
} as Pkg);
function kur(adres: string, paketler: Pkg[], kisi: Deneme = YONETICI, kv: { kimlik: string; surum: number; govde: unknown }[] = [], onceki?: string, results: { kimlik: string; surum: number; govde: unknown }[] = []) {
  const istekler = sunucuKur(kisi, {
    belgeler: { pkgs: paketler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })), results, kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...kv] },
    uclar: { 'GET /adimli-emirler/hazirlik-ozeti': { emirler: [] } },
  });
  arkonAc(adres, onceki === undefined ? {} : { onceki });
  return istekler;
}
const adres = () => `${screen.getByTestId('adres').textContent ?? ''}${screen.getByTestId('adres-sorgu').textContent ?? ''}`;
const HAZIRLIKCI: Deneme = { rol: 'prep', kullanici: { id: 7, ad: 'Deneme Hazırlıkçı', islemler: ['sayfa.arkon', 'arkon.hazirlik', YENI_EKRAN_ISLEMI] } };
const GONDERMESIZ = { kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep', 'pkg.edit'] } } };

const LISTE = '/uretim-emirleri/hazirlik-listesi';
const URETIM_TABLOSU = '/arkon/uretim?bolum=tablo&sutunlar=hazirlik';

describe('4711 işle açılan gönderme penceresi', () => {
  it('liste yalnız yinelenmeyen pozitif tam sayılar, en çok 200; işlerin gönderilebilir paketleri, bölünmüş işte hepsi, bitmiş ve başka iş dışında', () => {
    expect(['11', '12,15', '0', '-1', '1.5', 'x', '', '12,', '12,,15', '12,12', ' 12', null].map(isListesiOku)).toEqual([[11], [12, 15], null, null, null, null, null, null, null, null, null, null]);
    const n = (k: number) => Array.from({ length: k }, (_, i) => i + 1).join(',');
    expect([isListesiOku(n(200))?.length, isListesiOku(n(201))]).toEqual([200, null]);
    const l = [paket('a', 11), paket('b', 11), paket('c', 12), paket('d', 11, { status: 'published', dirty: false }), paket('e', 11), paket('f', 13)];
    expect(islerinGonderilecekleri(l, { e: { state: 'done' } as unknown as Result }, [11, 13]).map((p) => p.id)).toEqual(['a', 'b', 'f']);
  });

  it('pencere yalnız o işle açılır, kendiliğinden gönderilmez', async () => {
    const istekler = kur('/arkon/hazirlik?gonder=61', [paket('G1', 61), paket('G2', 62)]);
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 1 iş seçildi' }, { timeout: 15000 });
    expect(within(p).getAllByText(/ORN-UE-G1/).length).toBeGreaterThan(0);
    expect(within(p).queryByText(/ORN-UE-G2/)).toBeNull();
    expect(istekler.filter((i) => /\/yayinla|\/pkgs\/G1\/yaz/.test(i.yol) && JSON.stringify(i.govde).includes('"published"'))).toEqual([]);
  });

  it('gönderme yetkisi olmayana pencere açılmaz, söylenir', async () => {
    kur('/arkon/hazirlik?gonder=61', [paket('G5', 61)], HAZIRLIKCI, [GONDERMESIZ]);
    expect(await screen.findByText('Terminale gönderme yetkiniz yok', {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /^Terminale gönder/ })).toBeNull();
  });

  it('gönderilecek paketi olmayan iş söylenir; geçersiz değer yok sayılır; ikisinde de pencere açılmaz, Üretim tablosuna dönülür', async () => {
    kur('/arkon/hazirlik?gonder=61', [paket('G3', 61, { status: 'published', dirty: false, version: 1, publishedAt: 2 })]);
    expect(await screen.findByText(/Bu işin gönderilecek paketi yok/, {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /^Terminale gönder/ })).toBeNull();
    cleanup();
    kur('/arkon/hazirlik?gonder=hepsi', [paket('G4', 61)]);
    await waitFor(() => { expect(adres()).toBe(URETIM_TABLOSU); }, { timeout: 15000 });
    expect(screen.queryByRole('dialog', { name: /^Terminale gönder/ })).toBeNull();
    expect(screen.getByText(/iş listesi okunamadı/)).toBeTruthy();
  });

  const pencere = () => screen.findByRole('dialog', { name: 'Terminale gönder · 1 iş seçildi' }, { timeout: 15000 });
  const gonderVeOnayla = async (p: HTMLElement) => {
    for (const k of within(p).queryAllByRole('checkbox')) if (!(k as HTMLInputElement).checked) fireEvent.click(k);
    fireEvent.click(await within(p).findByRole('button', { name: /gönder/i }));
  };

  it('5374: Hazırlık\'tan çıkınca işin gönderilip gönderilmediğini gösteren ekranların okuması eskir; dönen kişi eski "Gönder"i görmez', async () => {
    const eskiyen = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    kur('/arkon/hazirlik?gonder=61', [paket('G9', 61)], YONETICI, [], LISTE);
    const p = await pencere();
    eskiyen.mockClear();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(adres()).toBe(LISTE); });
    const anahtarlari = eskiyen.mock.calls.map(([s]) => JSON.stringify(s?.queryKey));
    eskiyen.mockRestore();
    for (const k of [['arkon', 'uretim-panosu'], ['arkon', 'is-takibi'], ['uretim-emirleri']]) expect(anahtarlari).toContain(JSON.stringify(k));
  });

  it('vazgeçince düğmenin olduğu sayfaya dönülür; doğrudan açılan adreste Üretim tablosuna gidilir', async () => {
    kur('/arkon/hazirlik?gonder=61', [paket('G6', 61)], YONETICI, [], LISTE);
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(adres()).toBe(LISTE); });
    cleanup();
    kur('/arkon/hazirlik?gonder=61', [paket('G7', 61)]);
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(adres()).toBe(URETIM_TABLOSU); });
    expect(screen.queryByRole('dialog', { name: /^Terminale gönder/ })).toBeNull();
  });

  it('iş gidince düğmenin olduğu sayfaya dönülür ve sonuç orada yazar', async () => {
    kur('/arkon/hazirlik?gonder=61', [paket('G8', 61)], YONETICI, [], LISTE);
    await gonderVeOnayla(await pencere());
    await waitFor(() => { expect(adres()).toBe(LISTE); }, { timeout: 15000 });
    expect(await screen.findByText(/1 iş terminale gönderildi/)).toBeTruthy();
  });

  const gitmez = (id: string, isEmriId: number) => paket(id, isEmriId, { from: 'tmi', malzemeNo: 7, kmResim: { id: 9, surum: 1 }, malzemeCizimleri: [{ belgeId: 41, ad: 'ORN resim', tip: 'pdf' }] });

  it('açılış okuması sürerken gelen ileti ikinci okuma başlatırsa pencere o okumayı bekler', async () => {
    const { Bus, DB } = (await depoModulu()) as unknown as { Bus: { yerel(m: { type: string }): void }; DB: { all(d: string): Promise<unknown[]> } };
    const asil = DB.all.bind(DB);
    let birak = () => undefined as void, okuma = 0, ilkBitti = false;
    const ikinci = new Promise<void>((r) => { birak = r; });
    const casus = vi.spyOn(DB, 'all').mockImplementation(async (d) => {
      const sira = d === 'pkgs' ? ++okuma : 0;
      const l = await asil(d);
      if (sira === 1) Bus.yerel({ type: 'progress' });
      if (sira >= 2) await ikinci;
      if (d === 'requests') ilkBitti = true;
      return l;
    });
    try {
      kur('/arkon/hazirlik?gonder=61', [paket('Y1', 61)], YONETICI, [], LISTE);
      await waitFor(() => { expect(ilkBitti).toBe(true); }, { timeout: 15000 });
      await new Promise((r) => { setTimeout(r, 50); });
      expect(okuma).toBe(2);
      expect(screen.queryByText(/gönderilecek paketi yok|Gönderilecek iş yok/)).toBeNull();
      expect(adres()).toBe('/arkon/hazirlik?gonder=61');
      birak();
      await pencere();
    } finally { birak(); casus.mockRestore(); }
  }, 40000);

  it('K9: gidemeyen tek işin paketi düzeltilsin diye açılır; "Üretim tablosu" tabloya götürür', async () => {
    kur('/arkon/hazirlik?gonder=61', [gitmez('G9', 61)], YONETICI, [], LISTE);
    await gonderVeOnayla(await pencere());
    expect(await screen.findByText(/1 iş atlandı: çizim alınamadı/, {}, { timeout: 15000 })).toBeTruthy();
    await waitFor(() => { expect(adres()).toBe('/arkon/hazirlik/G9'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Üretim tablosu' }, { timeout: 15000 }));
    await waitFor(() => { expect(adres()).toBe(URETIM_TABLOSU); });
  });

  it('K9: gidemeyen iş birden çoksa kalanlar bağlantılarıyla listelenir, giden iş listede yoktur', async () => {
    kur('/arkon/hazirlik?gonder=61,62,63', [gitmez('K1', 61), gitmez('K2', 62), paket('K3', 63)], YONETICI, [], LISTE);
    await gonderVeOnayla(await screen.findByRole('dialog', { name: 'Terminale gönder · 3 iş seçildi' }, { timeout: 15000 }));
    const l = await screen.findByRole('region', { name: 'Kalan işler' }, { timeout: 15000 });
    expect(within(l).getByText('2 paket kaldı; açıp eksiğini giderin')).toBeTruthy();
    expect(within(l).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/arkon/hazirlik/K1', '/arkon/hazirlik/K2']);
    expect(within(l).getAllByRole('listitem').map((x) => x.querySelector('small')?.textContent)).toEqual(['Çizim alınamadı', 'Çizim alınamadı']);
    fireEvent.click(within(l).getAllByRole('link')[1]!);
    await waitFor(() => { expect(adres()).toBe('/arkon/hazirlik/K2'); });
    expect(await screen.findByRole('heading', { level: 1, name: /ORN-UE-K2/ }, { timeout: 15000 })).toBeTruthy();
  });

  it('K9: pencerenin baştan göndermediği işler de kalır: engelli ve onaylanmayan iş nedeniyle listelenir', async () => {
    kur('/arkon/hazirlik?gonder=61,62,63', [paket('E1', 61, { machine: '' }), paket('E2', 62), paket('E3', 63)], YONETICI, [], LISTE);
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 3 iş seçildi' }, { timeout: 15000 });
    fireEvent.click(within(p).getAllByRole('checkbox')[0]!);
    fireEvent.click(within(p).getByRole('checkbox', { name: /ORN-UE-E2/ }));
    fireEvent.click(within(p).getByRole('button', { name: '1 işi gönder' }));
    const l = await screen.findByRole('region', { name: 'Kalan işler' }, { timeout: 15000 });
    expect(within(l).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN-UE-E1 · Op 10Planlamada kaynak bekliyor', 'ORN-UE-E2 · Op 10Onaylanmadı: Kontrol planı yok']);
  });

  it('K9: benzer paketi olmayan taslaklar doldurmadan sonra nedeniyle listelenir', async () => {
    const kaynak = paket('D0', 60, { status: 'published', dirty: false, version: 1, publishedAt: 2 });
    const baska = (id: string, is: number) => paket(id, is, { partNo: `ORN-${id}`, opType: 'mark', steps: [], op: 'Op 90', machine: '' });
    kur('/arkon/hazirlik?toplu=benzer&isler=61,62,63', [kaynak, paket('D1', 61, { steps: [] }), baska('D2', 62), baska('D3', 63)], YONETICI, [], LISTE);
    fireEvent.click(await screen.findByRole('button', { name: '1 taslağı doldur' }, { timeout: 15000 }));
    const l = await screen.findByRole('region', { name: 'Kalan işler' }, { timeout: 15000 });
    expect(within(l).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN-UE-D2 · Op 90Benzer paket bulunamadı', 'ORN-UE-D3 · Op 90Benzer paket bulunamadı']);
  });

  /* ---- 4714: Üretim tablosundan toplu gelen işler ---- */
  const TABLO = '/uretim-emirleri/hazirlik-listesi';
  const uc = () => [
    paket('T1', 61), paket('T2', 62), paket('T2b', 62), paket('T3', 63, { status: 'published', dirty: false, version: 1, publishedAt: 2 }), paket('T4', 64, { status: 'published', dirty: false, version: 1, publishedAt: 2 }), paket('T5', 65, { status: 'done', dirty: false }),
  ];
  const sonucYaz = (id: string, state: string) => ({ kimlik: id, surum: 1, govde: { id, state } });

  it('4714: çok iş tek pencerede; bölünmüş iş bir iş sayılır; hâli değişen işler nedeniyle sayılır, göremediği işin adı yazılmaz', async () => {
    kur('/arkon/hazirlik?gonder=61,62,63,64,65,99', uc(), YONETICI, [], TABLO, [sonucYaz('T4', 'running')]);
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 2 iş, 3 paket seçildi' }, { timeout: 15000 });
    expect(within(p).queryByText(/ORN-UE-T[345]/)).toBeNull();
    expect(await screen.findByText('4 iş atlandı: 1 zaten gönderilmiş, 1 başlamış, 1 bitmiş, 1 paketi yok')).toBeTruthy();
    // Bölünmüş iş varken pencere paketle sayar.
    expect(within(p).getByRole('region', { name: 'Onayınız gerekiyor' }).querySelector('h3')!.textContent).toMatch(/3 paket$/);
    expect(p.textContent).toContain('0 paket terminale');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(adres()).toBe(TABLO); });
  });

  it('4714: seçilenlerin hepsi düştüyse pencere açılmaz, nedeni söylenir ve tabloya dönülür', async () => {
    kur('/arkon/hazirlik?gonder=63,65', uc(), YONETICI, [], TABLO);
    expect(await screen.findByText('Gönderilecek iş yok · 2 iş atlandı: 1 zaten gönderilmiş, 1 bitmiş', {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => { expect(adres()).toBe(TABLO); });
  });

  it.each([['benzer', '2 taslağı benzer paketten doldur'], ['km', /^\d paketi Kalite Merkezi’nden doldur$/], ['km-yenile', null]] as const)('4714: toplu=%s kendi penceresini açar, yazma yapmaz', async (islem, ad) => {
    const l = [paket('B1', 61, { from: 'tmi', malzemeNo: 7 } as Partial<Pkg>), paket('B2', 62, { from: 'tmi', malzemeNo: 7 } as Partial<Pkg>), paket('B3', 63, { status: 'published' })];
    const istekler = kur(`/arkon/hazirlik?toplu=${islem}&isler=61,62,63`, l, YONETICI, [], TABLO);
    if (ad === null) expect(await screen.findByText(/^Doldurulacak iş yok · 3 iş atlandı: /, {}, { timeout: 15000 })).toBeTruthy();
    else {
      const p = await screen.findByRole('dialog', { name: ad }, { timeout: 15000 });
      expect(await screen.findByText(/^1 iş atlandı: 1 zaten gönderilmiş$/)).toBeTruthy();
      fireEvent.click(within(p).getAllByRole('button', { name: /Vazgeç|Kapat/ })[0]!);
    }
    await waitFor(() => { expect(adres()).toBe(TABLO); });
    expect(istekler.filter((i) => i.yontem === 'POST' && /\/belgeler\/pkgs\//.test(i.yol))).toEqual([]);
  });

  it.each(['toplu=baska&isler=61', 'toplu=benzer', 'toplu=benzer&isler=61,61', 'gonder=', 'gonder=61,61'])('4714: bozuk bağlantı (%s) pencere açmaz, ileti verir', async (sorgu) => {
    kur(`/arkon/hazirlik?${sorgu}`, [paket('X1', 61)]);
    expect(await screen.findByText(/iş listesi okunamadı/, {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => { expect(adres()).toBe(URETIM_TABLOSU); });
  });

  it('4714: düzenleme yetkisi olmayana doldurma penceresi açılmaz', async () => {
    kur('/arkon/hazirlik?toplu=benzer&isler=61', [paket('Y1', 61)], HAZIRLIKCI, [{ kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep', 'pkg.publish'] } } }]);
    expect(await screen.findByText('Paketleri düzenleme yetkiniz yok', {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
