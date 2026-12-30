import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KAYIT_REDDI_OLAYI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ArkonBaglamiKaynagi, type ArkonBaglami } from '../veri/baglam.ts';
import { KaliteGorunumu } from './KaliteGorunumu.tsx';
import { numuneOlcumYazici } from './NumuneOlcumu.tsx';
import type { Is } from './tipler.ts';
import type { KaliteSayimi } from './KaliteSayimi.tsx';
import { NUMUNE_KART_TESLIMI_OLAYI } from './kurallar.ts';

// 600 a: kalite istasyonu terminalinin numune ve lot kararı. Değerler uydurmadır; karar sunucuda Kalite Merkezi'ne yazılır (sunucu testleri).

afterEach(cleanup);

const numune = (id: string, ek: Record<string, unknown> = {}) => ({
  id, pkgId: 'tmi-ie-1', no: 'IE-1', part: 'Deneme', rev: 'A', machine: 'TOR', by: 'op', at: 1, reason: 'İlk parça', items: [1], crit: false, cnt: 1,
  status: 'waiting', results: {}, kaliteIstasyonu: 'KAL', numuneTeslimAlindi: { at: 1, kisi: 'Kalite K', yol: 'dugme' }, ...ek,
});
const is = (ek: Partial<Is> = {}): Is => ({
  no: 'IE-2', part: 'Deneme', op: 'Op 20', due: '—', target: 40, cycle: 0, state: 'running', good: 0, scrap: 0, meas: {}, pins: [],
  pkg: { id: 'tmi-ie-2', tmi: { aql: { n: 13, ac: 1, re: 2 } } }, ...ek,
} as unknown as Is);

function kur(g: { istekler?: unknown[]; sonuc?: unknown; izinli?: boolean; olcebilir?: boolean; o?: Is; okut?: () => void; sayim?: KaliteSayimi; paket?: () => unknown } = {}) {
  const put = vi.fn(async () => {});
  const send = vi.fn();
  const depo = {
    DB: { all: vi.fn(async () => g.istekler ?? []), get: vi.fn(async (d: string) => (d === 'pkgs' ? (g.paket === undefined ? g.o?.pkg : g.paket()) : g.sonuc)), put },
    Bus: { on: () => () => {}, send },
  };
  const baglam = { depo, kisi: { name: 'Kalite K' } } as unknown as ArkonBaglami;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const sar = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={istemci}><MemoryRouter><ArkonBaglamiKaynagi.Provider value={baglam}>{children}</ArkonBaglamiKaynagi.Provider></MemoryRouter></QueryClientProvider>
  );
  const ciz = (o: Is) => <KaliteGorunumu istasyon="KAL" is={o} izinli={g.izinli ?? true} olcebilir={g.olcebilir ?? true} soyle={() => {}} okut={g.okut ?? null} sayim={g.sayim ?? null} />;
  const { rerender } = render(ciz(g.o ?? is()), { wrapper: sar });
  return { put, send, yenile: (o: Is) => { rerender(ciz(o)); } };
}

describe('600 a: kalite istasyonu görünümü', () => {
  it('yalnız bu istasyona gelen numuneyi listeler; Kabul isteği onaylar, Ölç ortak kalite formunu açar (798)', async () => {
    const { put, send } = kur({ istekler: [numune('n1', { kmNumune: 5 }), numune('n2', { kaliteIstasyonu: 'BASKA' })] });
    expect(await screen.findByText('1 numune bekliyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ölç/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Ölç · IE-1' });
    expect(await within(pencere).findByText('Bu numunenin parçası Kalite Merkezi\'ne bağlı değil.')).toBeTruthy();
    fireEvent.keyDown(pencere, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getAllByRole('button', { name: /^Kabul$/ })[0]!);
    await waitFor(() => expect(put).toHaveBeenCalledWith('requests', expect.objectContaining({ id: 'n1', status: 'approved', decidedBy: 'Kalite K' })));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'sample-result', reqId: 'n1', status: 'approved' }));
  });

  // 798, 2196-1 a: ilk parça numunesinde satırda karar düğmesi yok; onay işlemi olmayan kişiye kararın Kalite Merkezi'nde olduğu yazar
  // (onaylayana karar kuyruğu: kalite-terminali/ekran.test). Ölçü sayısı Kalite Merkezi kaydından (sunucu yazar).
  it('ilk parça numunesinde Kabul/Red yok, kararın Kalite Merkezi\'nde olduğu yazar; Ölç yerinde (reddedilen)', async () => {
    const { put } = kur({ istekler: [numune('n1', { ilkParca: true, kmOlculen: 2, kmNumune: 5 })] });
    expect(await screen.findByText(/2 ölçü/)).toBeTruthy();
    const gelen = screen.getByRole('region', { name: 'Gelen numuneler' });
    expect(within(gelen).getByRole('note').textContent).toContain('İlk parça kararı Kalite Merkezi\'nde');
    expect(within(gelen).queryByRole('button', { name: /^(Kabul|Red)$/ })).toBeNull();
    expect(within(gelen).getByRole('button', { name: /Ölç/ })).toBeTruthy();
    expect(put).not.toHaveBeenCalled();
  });

  it('periyodik numunenin Red ölçüsü Kalite Merkezi kaydındaki sayıdan okunur', async () => {
    const { put } = kur({ istekler: [numune('n1', { reason: 'Her 10 parça', kmOlculen: 1 })] });
    await screen.findByText('1 numune bekliyor');
    fireEvent.click(within(screen.getByRole('region', { name: 'Gelen numuneler' })).getByRole('button', { name: /^Red$/ }));
    fireEvent.change(screen.getByLabelText('Red gerekçesi'), { target: { value: 'çap büyük' } });
    fireEvent.click(screen.getByRole('button', { name: /Reddet/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('requests', expect.objectContaining({ status: 'rejected', note: 'çap büyük' })));
  });

  it('numune Red ölçü ve gerekçe ister', async () => {
    kur({ istekler: [numune('n1')] });
    await screen.findByText('1 numune bekliyor');
    fireEvent.click(screen.getAllByRole('button', { name: /^Red$/ })[0]!);
    expect((screen.getByRole('button', { name: /Reddet/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    const { put } = kur({ istekler: [numune('n1', { results: { 1: { ok: false, v: 2 } } })] });
    await screen.findByText('1 numune bekliyor');
    fireEvent.click(screen.getAllByRole('button', { name: /^Red$/ })[0]!);
    fireEvent.change(screen.getByLabelText('Red gerekçesi'), { target: { value: 'çap büyük' } });
    fireEvent.click(screen.getByRole('button', { name: /Reddet/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('requests', expect.objectContaining({ status: 'rejected', note: 'çap büyük' })));
  });

  it('lot kartı AQL planını gösterir; Red kusur ve gerekçe ister; karar sonuç belgesine yazılır', async () => {
    const { put } = kur({ istekler: [], sonuc: { id: 'tmi-ie-2', meas: {}, pins: [] } });
    expect(await screen.findByText(/numune 13 parça, kabul \(Ac\) 1, red \(Re\) 2/)).toBeTruthy();
    const lotDugmesi = (ad: string) => screen.getAllByRole('button', { name: new RegExp(`^${ad}$`) }).at(-1) as HTMLButtonElement;
    expect(lotDugmesi('Kabul').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Bulunan Majör kusurlu'), { target: { value: '2' } });
    expect(lotDugmesi('Red').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Lot kararı gerekçesi'), { target: { value: 'çapak' } });
    fireEvent.click(lotDugmesi('Red'));
    await waitFor(() => expect(put).toHaveBeenCalledWith('results', expect.objectContaining({
      id: 'tmi-ie-2', lotKarari: expect.objectContaining({ karar: 'ret', bulunan: { Kritik: null, Majör: 2, Minör: null }, not: 'çapak' }),
    })));
  });

  it('verilmiş lot kararı yalnız gösterilir; yetkisiz rol karar veremez', async () => {
    kur({ sonuc: { id: 'tmi-ie-2', lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at: 1, by: 'K', kayit: { no: 'LOT-2026-1', karar: 'Kabul' } } } });
    expect(await screen.findByText(/Lot kabul edildi · LOT-2026-1/)).toBeTruthy();
    expect(screen.queryByLabelText('Bulunan Majör kusurlu')).toBeNull();
    cleanup();
    kur({ izinli: false, istekler: [numune('n1')] });
    expect(await screen.findByText('Bu rol lot kararı veremez')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Kabul$/ })).toBeNull();
  });
});

// 4816: reddedilen lot ayıklanınca kalan parça aynı kartta yeniden karara girer. Adet ve plan paketten (sunucu) gelir.
describe('4816: reddedilen lotun yeniden kararı', () => {
  const kayit = (no: string, ek: object = {}) => ({ karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: null }, at: 1, by: 'K', not: 'çapak', kayit: { no, karar: 'Ret', redde: '40', adet: 40 }, ...ek });
  const ret = (ek: object = {}) => ({ id: 'tmi-ie-2', meas: {}, pins: [], lotKarari: kayit('LOT-1'), ...ek });
  const sunulan = (N: number, onceki = 'LOT-1', ek: Partial<Is> = {}): Is =>
    is({ pkg: { id: 'tmi-ie-2', tmi: { aql: { n: 13, ac: 1, re: 2 }, yenidenSunum: { onceki, N, aql: { n: 8, ac: 0, re: 1 } } } } as unknown as Is['pkg'], ...ek });
  const DUGME = /Ayıklandı, yeniden karar ver/;
  const dugme = async () => (await screen.findByRole('button', { name: DUGME })) as HTMLButtonElement;
  const lotDugmesi = (ad: string) => screen.getAllByRole('button', { name: new RegExp(`^${ad}$`) }).at(-1) as HTMLButtonElement;
  const sayim = (ek: Partial<KaliteSayimi> = {}): KaliteSayimi =>
    ({ iyi: 0, kalan: 38, hatali: 2, hataliAdi: 'Hatalı', ayrilan: 2, kapali: null, yaz: () => true, hataliAyir: null, duzelt: null, ...ek });

  // Ayrılan parça elde olmadığı için bulunan kusurlu 0 yazılabilir; lot reddedilmeliyken kabul edilmiş olur.
  it('ilk lot kararında ayrılan parça varsa bulunan sayısına yazılacağı söylenir; yoksa ve yeniden kararda söylenmez', async () => {
    const NOT = /2 parça hatalı ayrıldı; bulunan kusurlu sayısına onları da yazın/;
    kur({ o: sunulan(38), sayim: sayim() });
    expect(await screen.findByText(NOT)).toBeTruthy();
    cleanup();
    kur({ o: sunulan(38), sayim: sayim({ ayrilan: 0, hatali: 0 }) });
    expect(await screen.findByLabelText('Bulunan Majör kusurlu')).toBeTruthy();
    expect(screen.queryByText(/ayrıldı; bulunan/)).toBeNull();
    cleanup();
    kur({ sonuc: ret(), o: sunulan(38), sayim: sayim() });
    fireEvent.click(await screen.findByRole('button', { name: 'Ayıklandı, yeniden karar ver' }));
    expect(await screen.findByLabelText('Bulunan Majör kusurlu')).toBeTruthy();
    expect(screen.queryByText(NOT)).toBeNull();
  });

  it('düğme alanları açar; karar görülen ret kaydını ve adedi taşır, plan o adedindir; öneriden bulunan kusurlu düşer', async () => {
    const { put } = kur({ sonuc: ret(), o: sunulan(38), sayim: sayim() });
    fireEvent.click(await dugme());
    expect(screen.getByText('Yeniden sunulan lot 38 parça')).toBeTruthy();
    expect(screen.getByText(/numune 8 parça, kabul \(Ac\) 0/)).toBeTruthy();
    expect(screen.getByText(/Lot reddedildi · LOT-1/)).toBeTruthy();
    expect(screen.queryByText('Retten sonra kusurlu parça ayrılmadı.')).toBeNull();
    fireEvent.change(screen.getByLabelText('Bulunan Minör kusurlu'), { target: { value: '1' } });
    expect((screen.getByLabelText('Kabul edilen adet') as HTMLInputElement).placeholder).toBe('37');
    fireEvent.click(lotDugmesi('Kabul'));
    await waitFor(() => expect(put).toHaveBeenCalledWith('results', expect.objectContaining({
      lotKarari: expect.objectContaining({ karar: 'kabul', yeniden: 'LOT-1', N: 38, bulunan: { Kritik: null, Majör: null, Minör: 1 } }),
    })));
  });

  it('kusurlu ayrılmadıysa söyler, engellemez; alanlar açıkken adet değişirse kapanır ve yeniden bakılması istenir', async () => {
    const { yenile } = kur({ sonuc: ret(), o: sunulan(40) });
    fireEvent.click(await dugme());
    expect(screen.getByText('Retten sonra kusurlu parça ayrılmadı.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bulunan Majör kusurlu'), { target: { value: '0' } });
    expect(lotDugmesi('Kabul').disabled).toBe(false);
    yenile(sunulan(38));
    expect(screen.queryByLabelText('Bulunan Majör kusurlu')).toBeNull();
    expect(screen.getByText('Lotta şimdi 38 parça var; numuneye yeniden bakın.')).toBeTruthy();
    fireEvent.click(await dugme());
    expect((screen.getByLabelText('Bulunan Majör kusurlu') as HTMLInputElement).value).toBe('');
  });

  it('adet bilinmiyorsa, ayrılan yoldaysa ya da tek parça kaldıysa düğme kapalıdır, nedeni yazar', async () => {
    kur({ sonuc: ret() });
    expect((await dugme()).disabled).toBe(true);
    cleanup();
    kur({ sonuc: ret(), o: sunulan(38, 'LOT-0') });
    expect((await dugme()).disabled).toBe(true);
    expect(screen.getByText('Kalan adet okunuyor.')).toBeTruthy();
    cleanup();
    kur({ sonuc: ret(), o: sunulan(38), sayim: sayim({ ayrilanYolda: true }) });
    expect((await dugme()).disabled).toBe(true);
    cleanup();
    kur({ sonuc: ret(), o: sunulan(1) });
    expect((await dugme()).disabled).toBe(true);
    expect(screen.getByText(/Tek parça kaldı/)).toBeTruthy();
  });

  it('parça kalmadıysa, adım bittiyse, karar kabulse ya da yetki yoksa düğme yoktur', async () => {
    for (const g of [{ o: sunulan(0) }, { o: sunulan(38, 'LOT-1', { state: 'done' }) }, { o: sunulan(38), izinli: false }]) {
      kur({ sonuc: ret(), ...g });
      expect(await screen.findByText(/Lot reddedildi · LOT-1/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
      cleanup();
    }
    kur({ sonuc: ret({ lotKarari: { ...kayit('LOT-1'), karar: 'kabul', kayit: { no: 'LOT-1', karar: 'Kabul' } } }), o: sunulan(38) });
    expect(await screen.findByText(/Lot kabul edildi · LOT-1/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
  });

  // 5572: kabul edilmiş lotun parçası stokta kırmızı kaldıysa düğmeyi ve nedenini sunucunun hesabı belirler; uyarısız eski kabulde de.
  it('kabulden sonra kırmızı kalan parça varsa lot yeniden karara girer; uygunsuzluk tutuyorsa düğme kapalıdır, nedeni yazar', async () => {
    const ESKI = 'Kabul anındaki uyarı.';
    const kabulEdilen = () => ret({ oncekiLotKararlari: [kayit('LOT-1')], lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at: 3, by: 'K', N: 38, yeniden: 'LOT-1', kayit: { no: 'LOT-2', karar: 'Kabul', serbest: '0', uyari: ESKI } } });
    const kalan = (kabulden: object | undefined, onceki = 'LOT-2') => is({ pkg: { id: 'tmi-ie-2', tmi: { aql: null, yenidenSunum: { onceki, N: 38, aql: { n: 8, ac: 0, re: 1 }, kabulden } } } as unknown as Is['pkg'] });
    const YENIDEN = /^Yeniden karar ver$/;
    kur({ sonuc: kabulEdilen(), o: kalan({ kalkacak: 0, engel: 'Lotta açık uygunsuzluk (NCR) var; kapanınca karar yeniden verilebilir.' }) });
    expect((await screen.findByRole('button', { name: YENIDEN }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Lotta açık uygunsuzluk (NCR) var; kapanınca karar yeniden verilebilir.')).toBeTruthy();
    expect(screen.queryByText(ESKI)).toBeNull();
    cleanup();
    for (const g of [{ o: kalan(undefined, 'LOT-1') }, { izinli: false, o: kalan({ kalkacak: 0, engel: 'Açık uygunsuzluk var.' }) }]) {
      kur({ sonuc: kabulEdilen(), ...g });
      expect(await screen.findByText(ESKI)).toBeTruthy();
      cleanup();
    }
    const { put } = kur({ sonuc: kabulEdilen(), o: kalan({ kalkacak: 5, engel: null }) });
    const dugmesi = await screen.findByRole('button', { name: YENIDEN });
    expect(screen.getByText('Kabul edilen lotun 5 parçası stokta red duruyor; yeniden kabul edilince serbest kalır.')).toBeTruthy();
    expect(screen.queryByText(ESKI)).toBeNull();
    fireEvent.click(dugmesi);
    expect(screen.queryByText('Retten sonra kusurlu parça ayrılmadı.')).toBeNull();
    fireEvent.change(screen.getByLabelText('Bulunan Majör kusurlu'), { target: { value: '0' } });
    fireEvent.click(lotDugmesi('Kabul'));
    await waitFor(() => expect(put).toHaveBeenCalledWith('results', expect.objectContaining({ lotKarari: expect.objectContaining({ karar: 'kabul', yeniden: 'LOT-2', N: 38 }) })));
    cleanup();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // 5625: bölünen işin kolu ilk kararında kabul edilmiş olabilir; önceki kararı yoktur.
      for (const sonuc of [kabulEdilen(), { ...kabulEdilen(), oncekiLotKararlari: undefined }]) {
        let paket = kalan({ kalkacak: 0, engel: 'Açık uygunsuzluk var.' }).pkg;
        kur({ sonuc, o: kalan({ kalkacak: 0, engel: 'Açık uygunsuzluk var.' }), paket: () => paket });
        expect((await screen.findByRole('button', { name: YENIDEN }) as HTMLButtonElement).disabled).toBe(true);
        paket = kalan({ kalkacak: 38, engel: null }).pkg;
        await vi.advanceTimersByTimeAsync(60_000);
        await waitFor(() => expect((screen.getByRole('button', { name: YENIDEN }) as HTMLButtonElement).disabled).toBe(false));
        cleanup();
      }
    } finally { vi.useRealTimers(); }
    for (const o of [kalan(undefined), kalan({ kalkacak: 5, engel: null }, 'LOT-1'), is({})]) {
      cleanup();
      kur({ sonuc: kabulEdilen(), o });
      expect(await screen.findByText(/Lot kabul edildi · LOT-2/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: YENIDEN })).toBeNull();
    }
  });

  it('önceki kararlar sırayla görünür; kabulde kalan uyarı yazar; bekleyen kararda düğme yoktur', async () => {
    kur({ o: sunulan(38), sonuc: ret({
      oncekiLotKararlari: [kayit('LOT-1'), kayit('LOT-2', { at: 2, N: 39 })],
      lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at: 3, by: 'K', N: 38, yeniden: 'LOT-2', kayit: { no: 'LOT-3', karar: 'Kabul', serbest: '0', uyari: 'Açık uygunsuzluk var.' } },
    }) });
    expect(await screen.findByText(/Lot kabul edildi · LOT-3/)).toBeTruthy();
    expect(screen.getAllByText(/^Lot (reddedildi|kabul edildi) · LOT-\d$/).map((x) => x.textContent)).toEqual(['Lot reddedildi · LOT-1', 'Lot reddedildi · LOT-2', 'Lot kabul edildi · LOT-3']);
    expect(screen.getByText('Açık uygunsuzluk var.')).toBeTruthy();
    cleanup();
    kur({ o: sunulan(38), sonuc: ret({ lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at: 3, yeniden: 'LOT-1', N: 38 } }) });
    expect(await screen.findByText(/Kalite Merkezi kaydı bekleniyor/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
  });
});

describe('798: terminal ölçüsü', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('Kalite Merkezi numunesi olmayan (eski) istekte Ölç yok', async () => {
    kur({ istekler: [numune('n1')] });
    expect(await screen.findByText('1 numune bekliyor')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ölç/ })).toBeNull();
  });

  it('formun yazıcısı ölçüyü numuneyle Arkon ucuna gönderir; emir ve numune istemciden gitmez', async () => {
    const giden: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      giden.push({ adres, govde: JSON.parse(String(secenek?.body)) });
      return new Response(JSON.stringify({ tamam: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    await numuneOlcumYazici('rq 1')({ uretimEmriId: 6, numuneId: 9, parcaSayisi: 4, olcumler: [{ balonId: 7, deger: '10.02' }] });
    expect(giden).toHaveLength(1);
    expect(giden[0]!.adres).toMatch(/\/arkon\/numuneler\/rq%201\/olcum$/);
    expect(giden[0]!.govde).toEqual({ olcumler: [{ balonId: 7, deger: '10.02' }], parcaSayisi: 4, kaynak: 'kalite-formu' });
  });
});

// 3718 a: yoldaki numune ayrı bölümde; ölçüm ve karar teslimden sonra. Teslim alma isteği `teslimAl` ile yazılır, damgayı sunucu basar.
describe('3718 a: yoldaki numuneyi teslim alma', () => {
  const yolda = (id: string, ek: Record<string, unknown> = {}) => numune(id, { numuneTeslimAlindi: undefined, numuneTeslim: { id: 70, no: 'TS-70' }, ...ek });

  it('yoldaki numunede Ölç, Kabul, Red yok; "Teslim al" düğme yoluyla yazar; teslim alınan "Teslim alındı" bölümünde', async () => {
    const okut = vi.fn();
    const { put } = kur({ istekler: [yolda('n1'), numune('n2')], okut });
    const yol = await screen.findByRole('region', { name: 'Yoldaki numuneler' });
    expect(within(yol).queryByRole('button', { name: /^(Ölç|Kabul|Red)$/ })).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Gelen numuneler' })).getByText('Teslim alındı')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Gelen numuneler' })).getByText(/teslim alındı \d\d:\d\d · Kalite K/)).toBeTruthy();
    fireEvent.click(within(yol).getByRole('button', { name: /Kamerayla okut/ }));
    expect(okut).toHaveBeenCalledTimes(1);
    fireEvent.click(within(yol).getByRole('button', { name: /Teslim al/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('requests', expect.objectContaining({ id: 'n1', teslimAl: 'dugme', numuneTeslimAlindi: expect.objectContaining({ yol: 'dugme' }) })));
  });

  it('kalite istasyonunda okutulan kartın aldığı stok teslimi yoldaki numuneyi okutma yoluyla teslim alır; başka teslim almaz', async () => {
    const { put } = kur({ istekler: [yolda('n1'), yolda('n3', { numuneTeslim: { id: 71, no: 'TS-71' } })] });
    await screen.findByRole('region', { name: 'Yoldaki numuneler' });
    window.dispatchEvent(new CustomEvent(NUMUNE_KART_TESLIMI_OLAYI, { detail: { teslimIdler: [70, 99] } }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('requests', expect.objectContaining({ id: 'n1', teslimAl: 'okutma' })));
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('karar ve ölçüm yetkisi olmayan rol teslim alamaz: düğme yok, okutma yazmaz (reddedilen)', async () => {
    const { put } = kur({ istekler: [yolda('n1')], izinli: false, olcebilir: false });
    const yol = await screen.findByRole('region', { name: 'Yoldaki numuneler' });
    expect(within(yol).queryByRole('button', { name: /Teslim al/ })).toBeNull();
    window.dispatchEvent(new CustomEvent(NUMUNE_KART_TESLIMI_OLAYI, { detail: { teslimIdler: [70] } }));
    await new Promise((r) => setTimeout(r, 50));
    expect(put).not.toHaveBeenCalled();
  });
});

// 4907: "İşi Başlat"ın ilerleme yazımı karardan hemen sonra gider. O yazım sürerken okunan yerel kopyada karar yoktur; kaydı yine beklenir.
describe('4907: karar verilirken ilerleme yazımı sürüyor', () => {
  const ILERLEME = { id: 'tmi-ie-2', state: 'running', meas: {}, pins: [] };
  // Kuyruk ve form sekmeleri onaylayan ve yazan kişide görünür.
  function sekmeleriAc() {
    const cevaplar: Record<string, unknown> = {
      '/api/oturum': { kullanici: { id: 1, ad: 'Kalite K', islemler: ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'kalite-merkezi.onayla'] } },
      '/api/kalite-merkezi/kimlik': { kisi: { id: 1, ad: 'Kalite K' }, yonetici: false, kisiler: [], onaylayabilir: true },
      '/api/kalite-merkezi/olcu-aletleri': { cihazlar: [] }, '/api/kalite-merkezi/ilk-parca/bekleyenler': { emirler: [] },
      '/api/kalite-merkezi/hatali/bekleyenler': { kayitlar: [] }, '/api/kalite-merkezi/giris/bekleyenler': { kayitlar: [] },
    };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = String(adres).split('?')[0]!;
      const govde = yol.startsWith('/api/kalite-merkezi/degisiklikler') ? { surum: 0, degisiklikler: [] } : cevaplar[yol];
      return new Response(JSON.stringify(govde ?? { kod: 'YOK', mesaj: yol }), { status: govde ? 200 : 404 });
    }));
  }
  function lotKur(o: { yaz?: ((adet: number, kimlik?: string) => boolean) | null; yazimHatasi?: string; belge?: Record<string, unknown>; is?: Is } = {}) {
    let belge: Record<string, unknown> = o.belge ?? ILERLEME;
    const verilen: { at: number }[] = [];
    const soyle = vi.fn();
    const yaz = o.yaz === undefined ? vi.fn(() => true) : o.yaz;
    const depo = {
      DB: { all: vi.fn(async () => []), get: vi.fn(async () => belge), put: vi.fn(async (_d: string, b: { lotKarari: { at: number } }) => { verilen.push(b.lotKarari); if (o.yazimHatasi) throw new Error(o.yazimHatasi); }) },
      Bus: { on: () => () => {}, send: vi.fn() },
    };
    const sayim = { iyi: 0, kalan: 40, hatali: 0, hataliAdi: 'Hatalı' as const, ayrilan: 0, kapali: null, yaz, hataliAyir: null, duzelt: null };
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ekran = (kisi: { id: string; name: string }) => (
      <QueryClientProvider client={istemci}><MemoryRouter>
        <ArkonBaglamiKaynagi.Provider value={{ depo, kisi, ayarlar: { hurdaNedenleri: [] } } as unknown as ArkonBaglami}>
          <KaliteGorunumu istasyon="KAL" is={o.is ?? is()} izinli olcebilir soyle={soyle} sayim={sayim} />
        </ArkonBaglamiKaynagi.Provider>
      </MemoryRouter></QueryClientProvider>
    );
    const { rerender } = render(ekran({ id: 'k1', name: 'Kalite K' }));
    const kisiDegis = () => rerender(ekran({ id: 'k2', name: 'Kalite L' }));
    const kabul = async () => {
      fireEvent.change(await screen.findByLabelText('Bulunan Kritik kusurlu'), { target: { value: '0' } });
      fireEvent.change(screen.getByLabelText('Bulunan Majör kusurlu'), { target: { value: '0' } });
      fireEvent.click(screen.getByRole('button', { name: /^Kabul$/ }));
      await waitFor(() => expect(verilen).toHaveLength(1));
      if (!o.yazimHatasi) await screen.findByText(/Kalite Merkezi kaydı bekleniyor/);
    };
    const kaydet = (at = verilen[0]!.at) => {
      belge = { ...ILERLEME, lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at, by: 'Kalite K', kayit: { no: 'LOT-2026-7', karar: 'Kabul' } } };
    };
    return { soyle, yaz, kabul, kaydet, verilen, kisiDegis };
  }
  const yokla = () => act(async () => { await vi.advanceTimersByTimeAsync(5000); });
// Ret olayı düşen yazımın kararını taşır; ilerleme yazımının reddinde karar yoktur.
  const reddet = (kararAt?: number) => act(async () => { window.dispatchEvent(new CustomEvent(KAYIT_REDDI_OLAYI, { detail: { store: 'results', id: 'tmi-ie-2', msg: 'Deneme reddi', ...(kararAt === undefined ? {} : { kararAt }) } })); });
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('kayıt gelene dek beklenir, düğmeler yeniden açılmaz; gelince LOT görünür ve adet bir kez yazılır', async () => {
    const t = lotKur();
    await t.kabul();
    expect(screen.queryByRole('button', { name: /^(Kabul|Red)$/ })).toBeNull();
    await yokla();
    expect(t.yaz).not.toHaveBeenCalled();
    t.kaydet();
    await yokla();
    expect(await screen.findByText(/Lot kabul edildi · LOT-2026-7/)).toBeTruthy();
    await yokla();
    expect(t.yaz).toHaveBeenCalledTimes(1);
    expect(t.yaz).toHaveBeenCalledWith(40, 'lot:LOT-2026-7');
  });

  it('sunucu kararı reddederse bekleme biter, karar yeniden sorulur ve adet yazılmaz', async () => {
    const t = lotKur();
    await t.kabul();
    await reddet(t.verilen[0]!.at);
    expect(await screen.findByRole('button', { name: /^Kabul$/ })).toBeTruthy();
    expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('Deneme reddi'), 'stop');
    await yokla();
    expect(t.yaz).not.toHaveBeenCalled();
  });

  it('ilerleme yazımı art arda reddedilse de karar beklenir ve kaydı gelince adet yazılır', async () => {
    const t = lotKur();
    await t.kabul();
    await reddet();
    await reddet();
    expect(screen.getByText(/Kalite Merkezi kaydı bekleniyor/)).toBeTruthy();
    expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('Deneme reddi'), 'stop');
    t.kaydet();
    await yokla();
    expect(await screen.findByText(/LOT-2026-7/)).toBeTruthy();
    expect(t.yaz).toHaveBeenCalledTimes(1);
  });

  it.each([['Formlar', /^Formlar$/], ['Karar kuyruğu', /^Karar kuyruğu/]])('ret %s sekmesindeyken gelirse ileti görünür, dönünce karar yeniden sorulur', async (_ad, sekme) => {
    sekmeleriAc();
    const t = lotKur();
    await t.kabul();
    fireEvent.click(await screen.findByRole('tab', { name: sekme }));
    expect(screen.queryByText(/Kalite Merkezi kaydı bekleniyor/)).toBeNull();
    await reddet(t.verilen[0]!.at);
    expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('Deneme reddi'), 'stop');
    fireEvent.click(screen.getByRole('tab', { name: 'Numune ve lot' }));
    expect(await screen.findByRole('button', { name: /^Kabul$/ })).toBeTruthy();
    expect(t.yaz).not.toHaveBeenCalled();
  });

  it('başka sekmedeyken kaydedilen kararın adedi dönünce bir kez yazılır', async () => {
    sekmeleriAc();
    const t = lotKur();
    await t.kabul();
    fireEvent.click(await screen.findByRole('tab', { name: /^Formlar$/ }));
    t.kaydet();
    fireEvent.click(screen.getByRole('tab', { name: 'Numune ve lot' }));
    expect(await screen.findByText(/LOT-2026-7/)).toBeTruthy();
    await yokla();
    expect(t.yaz).toHaveBeenCalledTimes(1);
  });

  it('karar kuyruğa da alınamazsa beklenmez: ileti görünür, karar yeniden sorulur', async () => {
    const t = lotKur({ yazimHatasi: 'Sunucuya ulaşılamıyor' });
    await t.kabul();
    expect(await screen.findByRole('button', { name: /^Kabul$/ })).toBeTruthy();
    await waitFor(() => expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('Sunucuya ulaşılamıyor'), 'stop'));
    expect(screen.queryByText(/Kalite Merkezi kaydı bekleniyor/)).toBeNull();
  });

  it('kayıt gelmeden kişi değişirse adet yeni kişinin adına yazılmaz ve söylenir', async () => {
    const t = lotKur();
    await t.kabul();
    t.kisiDegis();
    t.kaydet();
    await yokla();
    expect(await screen.findByText(/LOT-2026-7/)).toBeTruthy();
    expect(t.yaz).not.toHaveBeenCalled();
    expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('40 parça sağlam yazılamadı'), 'stop');
  });

  it('lotun kararını önce başkası verdiyse adet yazılmaz ve söylenir', async () => {
    const t = lotKur();
    await t.kabul();
    t.kaydet(1);
    await yokla();
    expect(await screen.findByText(/LOT-2026-7/)).toBeTruthy();
    expect(t.yaz).not.toHaveBeenCalled();
    expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('başka bir karar'), 'stop');
  });

  it('karar kaydedilir ama adet yazılamazsa sessiz kalmaz', async () => {
    const t = lotKur({ yaz: () => false });
    await t.kabul();
    t.kaydet();
    await yokla();
    await screen.findByText(/LOT-2026-7/);
    expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('40 parça sağlam yazılamadı'), 'stop');
  });

  // 4816: yeniden kararda okunan yerel kopyada karar yerine önceki ret durur; o ret verilen kararın kaydı sayılmaz.
  describe('reddedilen lotun yeniden kararında', () => {
    const onceki = { karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: null }, at: 1, by: 'K', not: 'çapak', kayit: { no: 'LOT-2026-1', karar: 'Ret', redde: '40', adet: 40 } };
    const kurYeniden = async () => {
      const t = lotKur({ belge: { ...ILERLEME, lotKarari: onceki }, is: is({ pkg: { id: 'tmi-ie-2', tmi: { aql: null, yenidenSunum: { onceki: 'LOT-2026-1', N: 38, aql: null } } } as unknown as Is['pkg'] }) });
      fireEvent.click(await screen.findByRole('button', { name: /Ayıklandı, yeniden karar ver/ }));
      await t.kabul();
      return t;
    };
    it('önceki ret okunurken beklenir, düğme yeniden açılmaz; kayıt gelince adet bir kez yazılır', async () => {
      sekmeleriAc();
      const t = await kurYeniden();
      await yokla();
      expect(screen.getByText(/Kalite Merkezi kaydı bekleniyor/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^(Kabul|Red)$/ })).toBeNull();
      // Sekme değişince kart yeniden kurulur; beklenen karar varken ikinci yeniden karar açılmaz.
      fireEvent.click(await screen.findByRole('tab', { name: /^Formlar$/ }));
      fireEvent.click(screen.getByRole('tab', { name: 'Numune ve lot' }));
      expect(await screen.findByText(/Lot reddedildi · LOT-2026-1/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Ayıklandı, yeniden karar ver/ })).toBeNull();
      expect(t.soyle).not.toHaveBeenCalled();
      t.kaydet();
      await yokla();
      expect(await screen.findByText(/Lot kabul edildi · LOT-2026-7/)).toBeTruthy();
      await yokla();
      expect(t.yaz).toHaveBeenCalledTimes(1);
      expect(t.yaz).toHaveBeenCalledWith(40, 'lot:LOT-2026-7');
      expect(t.soyle).not.toHaveBeenCalled();
    });
    it('sunucu reddederse karar yeniden sorulur; önce başkası karar verdiyse söylenir ve adet yazılmaz', async () => {
      const t = await kurYeniden();
      await reddet(t.verilen[0]!.at);
      expect(await screen.findByRole('button', { name: /^Kabul$/ })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /^Kabul$/ }));
      await screen.findByText(/Kalite Merkezi kaydı bekleniyor/);
      t.kaydet(2);
      await yokla();
      expect(await screen.findByText(/LOT-2026-7/)).toBeTruthy();
      expect(t.yaz).not.toHaveBeenCalled();
      expect(t.soyle).toHaveBeenCalledWith(expect.stringContaining('başka bir karar'), 'stop');
    });
  });
});
