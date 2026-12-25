import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { cevrimMetni, DURUS_CAGRI_SN, sureMetni, TezgahSeridi, type DurusSorusu } from './TezgahSeridi.tsx';

const BOS = {
  durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false, sonCevrimSn: null, isEmriId: null,
  yazilabilir: false, dusulebilir: false, durus: null,
} as const;
const CALISAN: MakineSeridiCevabi = {
  esli: true, cihazAdi: 'ORN-T01', durum: 'calisiyor', program: 'ORN-P-1-OP10.H', alarm: null, tezgah: 12, terminal: 12, fark: 0, durumSn: 754, okunduSn: 2,
  eski: false, sonCevrimSn: 92, isEmriId: 7, yazilabilir: false, dusulebilir: false, durus: null,
};

type Ek = {
  makineKodu?: string | null; isEmriId?: number | null; iyiYaz?: (n: number) => boolean; iyiDus?: (n: number) => boolean; duzeltebilir?: boolean;
  bekleyenAdet?: number; yerelAdet?: number | null; durusSorusu?: DurusSorusu; emirsizBildir?: (e: unknown) => void; baskaBildir?: (e: unknown) => void;
};
function ac(cevap: MakineSeridiCevabi | (() => MakineSeridiCevabi), ek: Ek = {}) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    istekler.push(a);
    return new Response(JSON.stringify(typeof cevap === 'function' ? cevap() : cevap), { status: 200 });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ciz = (e: Ek) => (
    <QueryClientProvider client={istemci}>
      {/* Kardeş öğe terminalin geri kalanını temsil eder: şerit çizimde hata atarsa ağaçla birlikte o da düşer. */}
      <p>ORN kardeş</p>
      <TezgahSeridi makineKodu={e.makineKodu === undefined ? 'ORN-M-1' : e.makineKodu} isEmriId={e.isEmriId ?? null} iyiYaz={e.iyiYaz}
        iyiDus={e.iyiDus} duzeltebilir={e.duzeltebilir} durusSorusu={e.durusSorusu} bekleyenAdet={e.bekleyenAdet} yerelAdet={e.yerelAdet} emirsizBildir={e.emirsizBildir} baskaBildir={e.baskaBildir} />
    </QueryClientProvider>
  );
  const g = render(ciz(ek));
  // Cevap işlenip bileşen yeniden çizildikten sonra bakılır (yalnız istek gitti diye değil).
  const cizildi = async () => {
    await waitFor(() => expect(istemci.getQueryState(['tezgah-baglantisi', 'serit', 'ORN-M-1'])?.status).toBe('success'));
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
  };
  return { istekler, istemci, g, cizildi, yeniden: (e: Ek) => g.rerender(ciz(e)) };
}
const serit = () => document.querySelector('section[aria-label="Tezgâh"]');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Üretim Terminali tezgâh şeridi (kart 4399)', () => {
  it('4623 B4b: eşlenmemiş makinede de CORE\'da emri olmayan SmartES işi bildirilir; aynı iş yeniden okununca tekrar bildirilmez, şerit kalkınca null', async () => {
    const bildir = vi.fn();
    const emirsiz = { isEmriNo: 'ORN-IE-9', baslangic: '2026-12-19T07:42:00Z' };
    const { cizildi, istemci, g } = ac(() => ({ ...CALISAN, esli: false, cihazAdi: null, smartesEmirsiz: { ...emirsiz } }), { emirsizBildir: bildir });
    await cizildi();
    expect(serit()).toBeNull();
    await waitFor(() => expect(bildir).toHaveBeenLastCalledWith(emirsiz));
    const sayi = bildir.mock.calls.length;
    await act(async () => { await istemci.refetchQueries(); });
    expect(bildir.mock.calls.length).toBe(sayi);
    g.unmount();
    expect(bildir).toHaveBeenLastCalledWith(null);
  });
  it('4851: SmartES\'in gösterdiği başka iş bildirilir; aynı bilgi yinelenmez, uyarı kalkınca null', async () => {
    const bildir = vi.fn();
    let baska: { isEmriNo: string; emirNo: string | null; opNo: number | null } | null = { isEmriNo: 'ORN-IE-9', emirNo: 'ORN-7', opNo: 20 };
    const { cizildi, istemci } = ac(() => ({ ...CALISAN, esli: false, cihazAdi: null, smartesBaska: baska === null ? null : { ...baska } }), { baskaBildir: bildir });
    await cizildi();
    await waitFor(() => expect(bildir).toHaveBeenLastCalledWith(baska));
    const sayi = bildir.mock.calls.length;
    await act(async () => { await istemci.refetchQueries(); });
    expect(bildir.mock.calls.length).toBe(sayi);
    baska = null;
    await act(async () => { await istemci.refetchQueries(); });
    await waitFor(() => expect(bildir).toHaveBeenLastCalledWith(null));
  });
  it('eşlenmemiş makinede şerit yok; istek makine koduyla gider', async () => {
    const { istekler, cizildi } = ac({ ...CALISAN, esli: false, cihazAdi: null });
    await cizildi();
    expect(istekler.some((a) => a.endsWith('/tezgah-baglantisi/makine-seridi/ORN-M-1'))).toBe(true);
    expect(serit()).toBeNull();
  });
  it('eşli ama okuması yoksa şerit yok (terminal bugünkü gibi)', async () => {
    const hata = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { cizildi } = ac({ esli: true, cihazAdi: 'ORN-T01', ...BOS });
    await cizildi();
    expect(serit()).toBeNull();
    expect(screen.getByText('ORN kardeş')).toBeTruthy();
    expect(hata).not.toHaveBeenCalled();
  });
  it('makine kodu yoksa istek gitmez', async () => {
    const { istekler } = ac(CALISAN, { makineKodu: null });
    await new Promise((r) => { setTimeout(r, 20); });
    expect(istekler).toEqual([]);
  });
  it('çalışan tezgâh: durum ve süresi, program, tezgâh sayısı, fark, son çevrim', async () => {
    ac(CALISAN);
    await waitFor(() => expect(serit()?.getAttribute('data-durum')).toBe('calisiyor'));
    const m = serit()!.textContent!;
    for (const p of ['Çalışıyor', '12 dk', 'ORN-P-1-OP10.H', 'Tezgâh12', 'Fark0', 'Son çevrim1:32']) expect(m).toContain(p);
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('alarm metni şeritte (4397: çalışırken gelen ileti de); eksi fark yazılabilir olsa da düğme yok', async () => {
    ac({ ...CALISAN, alarm: 'ORN-ILETI 1', fark: -2, yazilabilir: true }, { isEmriId: 7, iyiYaz: () => true });
    await waitFor(() => expect(serit()?.textContent).toContain('ORN-ILETI 1'));
    expect(serit()?.getAttribute('data-ton')).toBe('run');
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    ac({ ...CALISAN, fark: -2, yazilabilir: true }, { isEmriId: 7, iyiYaz: () => true });
    await waitFor(() => expect(serit()?.textContent).toContain('Fark−2'));
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('5113: okuma kesikken uyarısı kapalıysa şerit çizilmez; okuma gelince döner', async () => {
    let cevap: MakineSeridiCevabi = { ...CALISAN, eski: true, okunduSn: 259020, okumaUyarisi: false };
    const { cizildi, istemci } = ac(() => cevap, { isEmriId: 7, iyiYaz: () => true });
    await cizildi();
    expect(serit()).toBeNull();
    cevap = { ...CALISAN, durum: 'baglanti-yok', okumaUyarisi: false };
    await act(async () => { await istemci.refetchQueries(); });
    expect(serit()).toBeNull();
    cevap = CALISAN;
    await act(async () => { await istemci.refetchQueries(); });
    await waitFor(() => expect(serit()?.textContent).toContain('Çalışıyor'));
  });
  it('okuma eskidiyse ya da bağlantı yoksa son okuma ve "sayım terminalden sürer"; düğme yok', async () => {
    ac({ ...CALISAN, eski: true, okumaUyarisi: true, okunduSn: 125, fark: 3, yazilabilir: true }, { isEmriId: 7, iyiYaz: () => true });
    await waitFor(() => expect(serit()?.textContent).toContain('Son okuma 2 dk önce'));
    expect(serit()?.textContent).toContain('Sayım terminalden sürer');
    expect(serit()?.getAttribute('data-ton')).toBe('idle');
    // 4479 D2: eski okumanın durumu ve süresi canlıymış gibi yazılmaz.
    expect(serit()?.textContent).toContain('Okuma yok');
    expect(serit()?.textContent).not.toContain('Çalışıyor');
    expect(serit()?.textContent).not.toContain(sureMetni(CALISAN.durumSn!));
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('"N iyi yaz" terminalin toplu girişini N ile çağırır; yazı ne sunucuda ne kuyrukta görünmeden düğme dönmez', async () => {
    let cevap: MakineSeridiCevabi = { ...CALISAN, tezgah: 15, fark: 3, yazilabilir: true };
    const iyiYaz = vi.fn(() => true);
    const { istemci, yeniden } = ac(() => cevap, { isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 12 });
    fireEvent.click(await screen.findByRole('button', { name: '3 iyi yaz' }));
    expect(iyiYaz).toHaveBeenCalledWith(3);
    yeniden({ isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 15 });
    expect(screen.queryByRole('button')).toBeNull();
    await istemci.refetchQueries();
    expect(screen.queryByRole('button')).toBeNull();
    // Sunucu yazıyı aldı, tezgâh bir parça daha saydı: yalnız yeni fark yazılır.
    cevap = { ...cevap, tezgah: 16, terminal: 15, fark: 1 };
    await istemci.refetchQueries();
    expect(await screen.findByRole('button', { name: '1 iyi yaz' })).toBeTruthy();
  });
  it('Risk k1: bağlantı kopukken kuyruktaki sayım farktan düşer; süre geçse de aynı fark yeniden yazılmaz', async () => {
    const cevap: MakineSeridiCevabi = { ...CALISAN, tezgah: 15, fark: 3, yazilabilir: true };
    const iyiYaz = vi.fn(() => true);
    const { istemci, yeniden } = ac(cevap, { isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 12 });
    fireEvent.click(await screen.findByRole('button', { name: '3 iyi yaz' }));
    // Kayıt kuyruğa girdi, sunucuya ulaşmıyor: sunucunun farkı 3 kalır, şeritteki fark 0.
    yeniden({ isEmriId: 7, iyiYaz, bekleyenAdet: 3, yerelAdet: 15 });
    await istemci.refetchQueries();
    await waitFor(() => expect(serit()?.textContent).toContain('Fark0'));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2099-03-04T10:00:00+03:00'));
    await istemci.refetchQueries();
    vi.useRealTimers();
    expect(screen.queryByRole('button')).toBeNull();
    expect(iyiYaz).toHaveBeenCalledOnce();
  });
  it('bağlantı kopukken tezgâh üretmeye devam ederse kuyruktaki yazının üstündeki fark yeniden yazılabilir', async () => {
    let cevap: MakineSeridiCevabi = { ...CALISAN, tezgah: 14, fark: 2, yazilabilir: true };
    const iyiYaz = vi.fn(() => true);
    const { istemci, yeniden } = ac(() => cevap, { isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 12 });
    fireEvent.click(await screen.findByRole('button', { name: '2 iyi yaz' }));
    // Yazı kuyrukta (sunucunun terminal sayısı değişmez), tezgâh 3 parça daha yaptı: 5 - 2 = 3.
    cevap = { ...cevap, tezgah: 17, fark: 5 };
    yeniden({ isEmriId: 7, iyiYaz, bekleyenAdet: 2, yerelAdet: 14 });
    await istemci.refetchQueries();
    expect(await screen.findByRole('button', { name: '3 iyi yaz' })).toBeTruthy();
  });
  it('kuyruk boşalınca eski okumayla düğme çıkmaz: kuyruktan sonra gelen okuma beklenir', async () => {
    let cevap: MakineSeridiCevabi = { ...CALISAN, tezgah: 15, fark: 3, yazilabilir: true };
    const iyiYaz = vi.fn(() => true);
    const { yeniden } = ac(() => cevap, { isEmriId: 7, iyiYaz, bekleyenAdet: 3, yerelAdet: 15 });
    await waitFor(() => expect(serit()?.textContent).toContain('Fark0'));
    // Kayıt sunucuya gitti; okuma henüz yolda (bekletilir): elde kalan eski fark (3) düğme açmaz.
    let birak: () => void = () => undefined;
    const yolda = new Promise<void>((r) => { birak = r; });
    vi.stubGlobal('fetch', vi.fn(async () => { await yolda; return new Response(JSON.stringify(cevap), { status: 200 }); }));
    cevap = { ...cevap, terminal: 15, fark: 0 };
    yeniden({ isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 15 });
    expect(screen.queryByRole('button')).toBeNull();
    await new Promise((r) => { setTimeout(r, 20); });
    expect(screen.queryByRole('button')).toBeNull();
    birak();
    await waitFor(() => expect(serit()?.textContent).toContain('Fark0'));
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('geri alınan yazıda (yerel sayı düşer) düğme yeniden açılır', async () => {
    const cevap: MakineSeridiCevabi = { ...CALISAN, tezgah: 15, fark: 3, yazilabilir: true };
    const iyiYaz = vi.fn(() => true);
    const { yeniden } = ac(cevap, { isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 12 });
    fireEvent.click(await screen.findByRole('button', { name: '3 iyi yaz' }));
    yeniden({ isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 15 });
    expect(screen.queryByRole('button')).toBeNull();
    yeniden({ isEmriId: 7, iyiYaz, bekleyenAdet: 0, yerelAdet: 12 });
    expect(await screen.findByRole('button', { name: '3 iyi yaz' })).toBeTruthy();
  });
  it('toplu giriş reddederse (izin, ilk parça) düğme kalır', async () => {
    const iyiYaz = vi.fn(() => false);
    ac({ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: 7, iyiYaz });
    fireEvent.click(await screen.findByRole('button', { name: '2 iyi yaz' }));
    expect(iyiYaz).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '2 iyi yaz' })).toBeTruthy();
  });
  it('terminalin ekranındaki iş makinede süren iş değilse, sunucu yazılamaz derse ya da yazma işlevi yoksa düğme yok', async () => {
    for (const [cevap, ek] of [
      [{ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: 8, iyiYaz: () => true }],
      [{ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: null, iyiYaz: () => true }],
      [{ ...CALISAN, fark: 2, yazilabilir: false }, { isEmriId: 7, iyiYaz: () => true }],
      [{ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: 7 }],
    ] as const) {
      ac(cevap, ek);
      await waitFor(() => expect(serit()?.textContent).toContain('Fark+2'));
      expect(screen.queryByRole('button')).toBeNull();
      cleanup();
    }
  });
  it('N düş: terminal fazla saymışsa yetkili terminalin düzeltmesini N ile çağırır; yansıyana kadar düğme dönmez, geri alınınca döner', async () => {
    let cevap: MakineSeridiCevabi = { ...CALISAN, tezgah: 12, terminal: 15, fark: -3, dusulebilir: true };
    const iyiDus = vi.fn(() => true);
    const { istemci, yeniden } = ac(() => cevap, { isEmriId: 7, iyiDus, duzeltebilir: true, yerelAdet: 15 });
    await waitFor(() => expect(serit()?.textContent).toContain('3 fazla'));
    expect(serit()?.textContent).toContain('Terminal');
    fireEvent.click(screen.getByRole('button', { name: '3 düş' }));
    expect(iyiDus).toHaveBeenCalledWith(3);
    expect(screen.queryByRole('button')).toBeNull();
    // Düzeltme yerelde oldu, sunucuya henüz ulaşmadı: süre geçse de aynı fark ikinci kez düşülmez.
    yeniden({ isEmriId: 7, iyiDus, duzeltebilir: true, yerelAdet: 12 });
    await istemci.refetchQueries();
    expect(screen.queryByRole('button')).toBeNull();
    // Geri alındı: yerel sayı eski yerine döner, düğme geri gelir.
    yeniden({ isEmriId: 7, iyiDus, duzeltebilir: true, yerelAdet: 15 });
    expect(await screen.findByRole('button', { name: '3 düş' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3 düş' }));
    yeniden({ isEmriId: 7, iyiDus, duzeltebilir: true, yerelAdet: 12 });
    // Sunucuya ulaştı: terminal 12, fark 0; düğme yok, şerit olağan alanlara döner.
    cevap = { ...cevap, terminal: 12, fark: 0, dusulebilir: false };
    await istemci.refetchQueries();
    await waitFor(() => expect(serit()?.textContent).toContain('Fark0'));
    expect(screen.queryByRole('button')).toBeNull();
    expect(iyiDus).toHaveBeenCalledTimes(2);
  });
  it('N düş: yetkisi olmayan "Amir düzeltir" görür, düğme yok; düzeltme reddedilirse düğme kalır', async () => {
    const iyiDus = vi.fn(() => false);
    ac({ ...CALISAN, fark: -2, dusulebilir: true }, { isEmriId: 7, iyiDus, duzeltebilir: false, yerelAdet: 14 });
    await waitFor(() => expect(serit()?.textContent).toContain('2 fazla'));
    expect(serit()?.textContent).toContain('Amir düzeltir');
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    ac({ ...CALISAN, fark: -2, dusulebilir: true }, { isEmriId: 7, iyiDus, duzeltebilir: true, yerelAdet: 14 });
    fireEvent.click(await screen.findByRole('button', { name: '2 düş' }));
    expect(iyiDus).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '2 düş' })).toBeTruthy();
  });
  it('N düş yok: sunucu düşülemez derse, iş başkaysa, kuyrukta sayım varken, okuma eskiyse ya da düzeltme işlevi yoksa', async () => {
    const dus = { iyiDus: () => true, duzeltebilir: true, yerelAdet: 14 };
    for (const [cevap, ek, gorunen] of [
      [{ ...CALISAN, fark: -2, dusulebilir: false }, { isEmriId: 7, ...dus }, 'Fark−2'],
      [{ ...CALISAN, fark: -2, dusulebilir: true }, { isEmriId: 8, ...dus }, 'Fark−2'],
      [{ ...CALISAN, fark: -2, dusulebilir: true }, { isEmriId: 7, ...dus, bekleyenAdet: 1 }, 'Fark−3'],
      [{ ...CALISAN, fark: -2, dusulebilir: true, eski: true, okumaUyarisi: true }, { isEmriId: 7, ...dus }, 'Sayım terminalden sürer'],
      [{ ...CALISAN, fark: -2, dusulebilir: true }, { isEmriId: 7, duzeltebilir: true }, 'Fark−2'],
    ] as const) {
      ac(cevap, ek);
      await waitFor(() => expect(serit()?.textContent).toContain(gorunen));
      expect(serit()?.textContent).not.toContain('fazla');
      expect(screen.queryByRole('button')).toBeNull();
      cleanup();
    }
  });
  const DURAN: MakineSeridiCevabi = { ...CALISAN, durum: 'bekliyor', durumSn: 312, durus: { sn: 312, alarmli: true, basladi: '2026-04-10T09:00:00.000Z' } };
  const soru = (ek: Partial<DurusSorusu> = {}): DurusSorusu => ({
    sorulur: true, oneri: vi.fn((alarmli: boolean) => (alarmli ? { kod: 'D-02', ad: 'Mekanik arıza' } : null)), onayla: vi.fn(() => true), degistir: vi.fn(), ...ek,
  });
  it('4398: tezgâh eşikten uzun durunca süre ve önerilen neden; Onayla nedeni kodla terminale verir, Değiştir neden penceresini açar', async () => {
    const d = soru();
    ac(DURAN, { isEmriId: 7, durusSorusu: d });
    await waitFor(() => expect(serit()?.textContent).toContain('Duruş 5 dk · Neden'));
    expect(serit()?.textContent).toContain('Mekanik arıza?');
    expect(d.oneri).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    expect(d.onayla).toHaveBeenCalledWith('D-02', 'Mekanik arıza');
    fireEvent.click(screen.getByRole('button', { name: 'Neden değiştir' }));
    expect(d.degistir).toHaveBeenCalledOnce();
  });
  it('4398: öneri yoksa "Neden seç" neden penceresini açar', async () => {
    const d = soru();
    ac({ ...DURAN, durus: { sn: 400, alarmli: false, basladi: '2026-04-10T09:00:00.000Z' } }, { isEmriId: 7, durusSorusu: d });
    await waitFor(() => expect(serit()?.textContent).toContain('Girilmedi'));
    fireEvent.click(screen.getByRole('button', { name: 'Neden seç' }));
    expect(d.degistir).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
  });
  it('4398: terminal sormuyorsa, ekrandaki iş makinedeki iş değilse (Risk k3), okuma eskiyse ya da sunucu duruş demiyorsa soru yok', async () => {
    for (const [cevap, ek] of [
      [DURAN, { isEmriId: 7, durusSorusu: soru({ sorulur: false }) }],
      [DURAN, { isEmriId: 8, durusSorusu: soru() }],
      [DURAN, { isEmriId: null, durusSorusu: soru() }],
      [{ ...DURAN, eski: true, okumaUyarisi: true }, { isEmriId: 7, durusSorusu: soru() }],
      [{ ...DURAN, durus: null }, { isEmriId: 7, durusSorusu: soru() }],
      [DURAN, { isEmriId: 7 }],
    ] as const) {
      ac(cevap, ek);
      await waitFor(() => expect(serit()).not.toBeNull());
      expect(serit()?.textContent).not.toContain('Neden');
      expect(screen.queryByRole('button')).toBeNull();
      cleanup();
    }
  });
  it('4398 D2: terminal durmuşken tezgâh 30 sn\'den uzun çalışıyorsa "Sürdür" terminalin sürdürme yolunu çağırır', async () => {
    const surdur = vi.fn();
    ac({ ...CALISAN, durumSn: 30 }, { isEmriId: 7, durusSorusu: soru({ sorulur: false, surdur }) });
    await waitFor(() => expect(serit()?.textContent).toContain('Tezgâh çalışıyor'));
    expect(serit()?.textContent).toContain('Terminal durmuş · tezgâh 30 sn');
    fireEvent.click(screen.getByRole('button', { name: 'Sürdür' }));
    expect(surdur).toHaveBeenCalledOnce();
  });
  it('4398 D2: Sürdür yok: terminal durmamış, tezgâh kısa süredir çalışıyor, iş başka, okuma eski ya da tezgâh duruyor', async () => {
    for (const [cevap, ek] of [
      [CALISAN, { isEmriId: 7, durusSorusu: soru({ sorulur: false }) }],
      [{ ...CALISAN, durumSn: 29 }, { isEmriId: 7, durusSorusu: soru({ sorulur: false, surdur: vi.fn() }) }],
      [CALISAN, { isEmriId: 8, durusSorusu: soru({ sorulur: false, surdur: vi.fn() }) }],
      [{ ...CALISAN, eski: true, okumaUyarisi: true }, { isEmriId: 7, durusSorusu: soru({ sorulur: false, surdur: vi.fn() }) }],
      [{ ...DURAN, durus: null }, { isEmriId: 7, durusSorusu: soru({ sorulur: false, surdur: vi.fn() }) }],
    ] as const) {
      const { cizildi } = ac(cevap, ek);
      await cizildi();
      expect(serit()).not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Sürdür' })).toBeNull();
      cleanup();
    }
  });
  it('4398 D2: soru 15 dk cevapsız kalınca duruş başına bir kez amir çağrısı istenir (tezgâh + duruş başı anahtarıyla)', async () => {
    const cagir = vi.fn();
    const uzun = { ...DURAN, durus: { sn: DURUS_CAGRI_SN, alarmli: true, basladi: '2026-04-10T09:00:00.000Z' } };
    const { cizildi, istemci } = ac(uzun, { isEmriId: 7, durusSorusu: soru({ cagir }) });
    await cizildi();
    expect(cagir).toHaveBeenCalledExactlyOnceWith('ORN-T01|2026-04-10T09:00:00.000Z', 15);
    // Aynı duruşun sonraki okuması (süre uzadı) yeni çağrı istemez.
    istemci.setQueryData(['tezgah-baglantisi', 'serit', 'ORN-M-1'], { ...uzun, durus: { ...uzun.durus, sn: DURUS_CAGRI_SN + 5 } });
    await cizildi();
    expect(cagir).toHaveBeenCalledOnce();
  });
  it('4398 D2: amir çağrısı istenmez: 15 dk dolmadı, soru sorulmuyor (cevaplandı), iş başka ya da okuma eski', async () => {
    const uzun = { ...DURAN, durus: { sn: DURUS_CAGRI_SN, alarmli: true, basladi: '2026-04-10T09:00:00.000Z' } };
    for (const [cevap, isEmriId, sorulur] of [
      [{ ...uzun, durus: { ...uzun.durus, sn: DURUS_CAGRI_SN - 1 } }, 7, true],
      [uzun, 7, false],
      [uzun, 8, true],
      [{ ...uzun, eski: true, okumaUyarisi: true }, 7, true],
    ] as const) {
      const cagir = vi.fn();
      const { cizildi } = ac(cevap, { isEmriId, durusSorusu: soru({ sorulur, cagir }) });
      await cizildi();
      expect(cagir).not.toHaveBeenCalled();
      cleanup();
    }
  });
  it('süre ve çevrim biçimi', () => {
    expect([sureMetni(45), sureMetni(754), sureMetni(3720)]).toEqual(['45 sn', '12 dk', '1 sa 2 dk']);
    expect([cevrimMetni(null), cevrimMetni(92), cevrimMetni(3720)]).toEqual(['—', '1:32', '1 sa 2 dk']);
  });
});
