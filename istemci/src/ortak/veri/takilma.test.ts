import { beforeEach, describe, expect, it, vi } from 'vitest';
import { durgunHiz, gecisMi, HAREKET_OLCUSU_MS, ISINMA_MS, ilkKezSoyle, kareHizi, takiliyorMu, takilmaIzle } from './takilma.ts';

// Saati ve kareleri test yürütür: her geçiş 300 ms sürer, ardından cihaz durgun kalır.
function sahte() {
  let geri: ((an: number) => void) | null = null;
  let basla: (() => void) | null = null;
  let an = 0;
  let hareketli = false;
  let uzun: { bas: number; son: number }[] = [];
  const durum = { gizli: false, istenen: 0 };
  const birak = vi.fn();
  const o = {
    kare: (g: (an: number) => void) => { geri = g; durum.istenen += 1; return 1; },
    iptal: vi.fn(() => { geri = null; }),
    simdi: () => an,
    gizli: () => durum.gizli,
    hareketVar: () => hareketli,
    hareketBaslayinca: (g: () => void) => { basla = g; return () => { basla = null; }; },
    uzunIsler: () => ({ al: () => { const b = uzun; uzun = []; return b; }, birak }),
  };
  // tasan: uzun iş karenin başından önce başlar ve kare bitmeden biter.
  const kare = (aralik: number, is: boolean | 'tasan' = false) => {
    if (is) uzun.push(is === 'tasan' ? { bas: an - 5, son: an + aralik - 10 } : { bas: an + 1, son: an + aralik - 1 });
    an += aralik;
    const g = geri; geri = null; g?.(an);
  };
  // Arada kuyruk dolmadan süren geçişler: her turda kısa durgunluk kalır.
  const artArda = (n: number, s: { hareket: number; durgun: number; durgunKare: number; is?: boolean | 'tasan' }) => {
    for (let i = 0; i < n; i += 1) {
      hareketli = true; basla?.();
      for (let t = 0; t < 300; t += s.hareket) kare(s.hareket, s.is);
      hareketli = false;
      for (let j = 0; j < s.durgunKare; j += 1) kare(s.durgun);
    }
  };
  const gecis = (s: { hareket: number | readonly number[]; durgun: number; is?: boolean | 'tasan'; uyku?: number; sonKare?: number }) => {
    hareketli = true; basla?.();
    if (typeof s.hareket === 'number') for (let t = 0; t < 300; t += s.hareket) kare(s.hareket, s.is);
    else for (const aralik of s.hareket) kare(aralik, s.is);
    if (s.uyku) kare(s.uyku);
    hareketli = false;
    if (s.sonKare) kare(s.sonKare);
    for (let i = 0; i < 100 && geri; i += 1) kare(s.durgun);
  };
  const gecisler = (n: number, s: Parameters<typeof gecis>[0]) => { for (let i = 0; i < n; i += 1) gecis(s); };
  return { o, durum, birak, bekliyor: () => geri !== null, gecisler, artArda, kare, bekle: (ms: number) => { an += ms; } };
}
const YETER = Math.ceil(HAREKET_OLCUSU_MS / 200) + 1;

function kur() {
  const tetik = vi.fn();
  const s = sahte();
  const dur = takilmaIzle(tetik, s.o);
  s.bekle(ISINMA_MS);
  return { ...s, tetik, dur };
}

describe('takılma koruması (kart 2092, karar 2081-29; ölçü kart 4995)', () => {
  it('kare hızı ve eşik: 30 altı ve durgun hızın yarısından az', () => {
    expect(kareHizi({ kare: 60, ms: 1000 })).toBe(60);
    expect(kareHizi({ kare: 0, ms: 0 })).toBe(0);
    const h = (n: number) => ({ kare: n, ms: 1000 });
    const d = (hiz: number) => [1000 / hiz];
    expect(takiliyorMu(h(29), d(60))).toBe(true);
    expect(takiliyorMu(h(31), d(120))).toBe(false);
    expect(takiliyorMu(h(29), d(30))).toBe(false);
    expect(takiliyorMu(h(14), d(30))).toBe(true);
    expect(takiliyorMu(h(14), [])).toBe(false);
    expect(durgunHiz([20, 20, 150, 20])).toBe(50);
  });

  it('süresiz süs ve durmuş hareket geçiş sayılmaz', () => {
    const a = (playState: AnimationPlayState, endTime: number) => gecisMi({ playState, effect: { getComputedTiming: () => ({ endTime }) } as unknown as AnimationEffect });
    expect(a('running', 300)).toBe(true);
    expect(a('running', Infinity)).toBe(false);
    expect(a('finished', 300)).toBe(false);
  });

  it('geçişler takılıyor, durgunken akıcıysa bir kez tetikler ve durur', () => {
    const { gecisler, tetik, durum } = kur();
    gecisler(3, { hareket: 60, durgun: 16 });
    expect(tetik).not.toHaveBeenCalled();
    gecisler(YETER, { hareket: 60, durgun: 16 });
    expect(tetik).toHaveBeenCalledTimes(1);
    const istenen = durum.istenen;
    gecisler(YETER * 2, { hareket: 60, durgun: 16 });
    expect(tetik).toHaveBeenCalledTimes(1);
    expect(durum.istenen).toBe(istenen);
  });

  it('geçişin takılan son karesi geçiş bittikten sonra gelse de durgun hızı düşürmez, uyarır', () => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 2, { hareket: [50, 83, 150], sonKare: 150, durgun: 17 });
    expect(tetik).toHaveBeenCalledTimes(1);
  });

  it('geçişler hiç durmadan art arda gelince de ölçer: takılıyorsa uyarır, uzun iş ya da sabit 30 karede uyarmaz', () => {
    const takilan = kur();
    takilan.artArda(YETER * 2, { hareket: 60, durgun: 16, durgunKare: 6 });
    expect(takilan.tetik).toHaveBeenCalledTimes(1);

    const isli = kur();
    isli.artArda(YETER * 6, { hareket: 120, durgun: 16, durgunKare: 6, is: 'tasan' });
    expect(isli.tetik).not.toHaveBeenCalled();

    const sabit = kur();
    sabit.artArda(YETER * 6, { hareket: 1000 / 30, durgun: 1000 / 30, durgunKare: 6 });
    expect(sabit.tetik).not.toHaveBeenCalled();
  });

  it('durgun hız birkaç kareden okunmaz: yeterince durgun kare birikene dek karar vermez', () => {
    const { artArda, tetik } = kur();
    artArda(12, { hareket: 60, durgun: 16, durgunKare: 2 });
    expect(tetik).not.toHaveBeenCalled();
    artArda(12, { hareket: 60, durgun: 16, durgunKare: 2 });
    expect(tetik).toHaveBeenCalledTimes(1);
  });

  it('30 karede tutulan ekranda geçişten sonraki tek uzun kare uyarı nedeni değildir', () => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 4, { hareket: 1000 / 30, sonKare: 150, durgun: 1000 / 30 });
    expect(tetik).not.toHaveBeenCalled();
  });

  it('kısa geçişte yalnız son kare takılıyorsa o kare geçişten sayılır', () => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 4, { hareket: [16], sonKare: 200, durgun: 17 });
    expect(tetik).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['60 karelik ekran', 1000 / 60],
    ['30 karede tutulan ekran (uzak masaüstü, pil tasarrufu)', 1000 / 30],
    ['29,97 karelik ekran', 1000 / 29.97],
    ['her zaman 15 karelik bağlantı', 1000 / 15],
  ])('%s: hız geçişte de durgunken de aynıysa uyarmaz', (_ad, aralik) => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 4, { hareket: aralik, durgun: aralik });
    expect(tetik).not.toHaveBeenCalled();
  });

  it('geçiş sırasında veri işleyen uzun iş sayılmaz', () => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 4, { hareket: 120, durgun: 16, is: true });
    expect(tetik).not.toHaveBeenCalled();
  });

  it('gizli sekme, uyku arası ve açılışın ilk saniyeleri sayılmaz', () => {
    const gizli = kur();
    gizli.durum.gizli = true;
    gizli.gecisler(YETER * 4, { hareket: 60, durgun: 16 });
    expect(gizli.tetik).not.toHaveBeenCalled();
    expect(gizli.durum.istenen).toBe(0);

    const uyku = kur();
    uyku.gecisler(YETER * 4, { hareket: 16, durgun: 16, uyku: 60_000 });
    expect(uyku.tetik).not.toHaveBeenCalled();

    const tetik = vi.fn();
    const s = sahte();
    takilmaIzle(tetik, s.o);
    s.gecisler(1, { hareket: 60, durgun: 16 });
    expect(s.durum.istenen).toBe(0);
  });

  it('geçiş yokken kare istemez; durdurulunca dinlemez', () => {
    const { gecisler, durum, dur } = kur();
    expect(durum.istenen).toBe(0);
    gecisler(1, { hareket: 16, durgun: 16 });
    const istenen = durum.istenen;
    expect(istenen).toBeGreaterThan(0);
    dur();
    gecisler(3, { hareket: 16, durgun: 16 });
    expect(durum.istenen).toBe(istenen);
  });

  it('geçiş bitip durgun kuyruk ölçülünce kare istemeyi bırakır', () => {
    const { gecisler, bekliyor } = kur();
    gecisler(1, { hareket: 16, durgun: 16 });
    expect(bekliyor()).toBe(false);
  });

  it('ölçü penceresi yenilenir: uzun akıcı kullanımdan sonra başlayan takılma da yakalanır', () => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 20, { hareket: 16, durgun: 16 });
    expect(tetik).not.toHaveBeenCalled();
    gecisler(YETER * 2, { hareket: 60, durgun: 16 });
    expect(tetik).toHaveBeenCalledTimes(1);
  });

  it('her pencere kendi durgun hızıyla karşılaştırılır: akıcı başlayıp sonra sabit yavaşlayan bağlantı uyarmaz', () => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 20, { hareket: 16, durgun: 16 });
    gecisler(YETER * 4, { hareket: 36, durgun: 36 });
    expect(tetik).not.toHaveBeenCalled();
  });

  it('kareye yalnız bir kısmı düşen uzun iş de o kareyi dışarıda bırakır', () => {
    const { gecisler, tetik } = kur();
    gecisler(YETER * 4, { hareket: 120, durgun: 16, is: 'tasan' });
    expect(tetik).not.toHaveBeenCalled();
  });

  it('tetikleyince ve durdurulunca uzun iş izleyicisi bırakılır', () => {
    const a = kur();
    a.gecisler(YETER * 2, { hareket: 60, durgun: 16 });
    expect(a.birak).toHaveBeenCalledTimes(1);
    const b = kur();
    b.dur();
    expect(b.birak).toHaveBeenCalledTimes(1);
  });

  it('uzun işi bildirmeyen tarayıcıda hiç dinlemez', () => {
    vi.stubGlobal('PerformanceObserver', class { static supportedEntryTypes = ['paint']; observe() { throw new Error('ölçülmemeli'); } });
    const dinle = vi.spyOn(document, 'addEventListener');
    takilmaIzle(vi.fn())();
    expect(dinle).not.toHaveBeenCalled();
    dinle.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('sadeleşme notu', () => {
  beforeEach(() => { sessionStorage.clear(); });
  it('aynı sekmede bir kez söylenir', () => {
    expect(ilkKezSoyle()).toBe(true);
    expect(ilkKezSoyle()).toBe(false);
  });
  it('sekme deposu kapalıysa patlamaz, söylenir', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('kapalı'); } });
    expect(ilkKezSoyle()).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe('oturumluk sade kip', () => {
  it('cihazın kayıtlı tercihini değiştirmeden bu oturumda açar', async () => {
    const { PERFORMANS_ANAHTARI, performansOku, performansOturumdaAc } = await import('./gorunum.ts');
    localStorage.setItem(PERFORMANS_ANAHTARI, 'kapali');
    expect(performansOku()).toBe(false);
    performansOturumdaAc();
    expect(performansOku()).toBe(true);
    expect(localStorage.getItem(PERFORMANS_ANAHTARI)).toBe('kapali');
    localStorage.removeItem(PERFORMANS_ANAHTARI);
  });
});
