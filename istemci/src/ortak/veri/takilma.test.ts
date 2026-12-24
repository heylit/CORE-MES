import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gecisMi, HAREKET_OLCUSU_MS, ISINMA_MS, ilkKezSoyle, kareHizi, takiliyorMu, takilmaIzle } from './takilma.ts';

// Saati ve kareleri test yürütür: her geçiş 300 ms sürer, ardından cihaz durgun kalır.
function sahte() {
  let geri: ((an: number) => void) | null = null;
  let basla: (() => void) | null = null;
  let an = 0;
  let hareketli = false;
  let uzun: { bas: number; son: number }[] = [];
  const durum = { gizli: false, istenen: 0 };
  const o = {
    kare: (g: (an: number) => void) => { geri = g; durum.istenen += 1; return 1; },
    iptal: vi.fn(() => { geri = null; }),
    simdi: () => an,
    gizli: () => durum.gizli,
    hareketVar: () => hareketli,
    hareketBaslayinca: (g: () => void) => { basla = g; return () => { basla = null; }; },
    uzunIsler: () => ({ al: () => { const b = uzun; uzun = []; return b; }, birak: vi.fn() }),
  };
  const kare = (aralik: number, is = false) => {
    if (is) uzun.push({ bas: an + 1, son: an + aralik - 1 });
    an += aralik;
    const g = geri; geri = null; g?.(an);
  };
  const gecis = (s: { hareket: number; durgun: number; is?: boolean; uyku?: number }) => {
    hareketli = true; basla?.();
    for (let t = 0; t < 300; t += s.hareket) kare(s.hareket, s.is);
    if (s.uyku) kare(s.uyku);
    hareketli = false;
    for (let i = 0; i < 100 && geri; i += 1) kare(s.durgun);
  };
  const gecisler = (n: number, s: Parameters<typeof gecis>[0]) => { for (let i = 0; i < n; i += 1) gecis(s); };
  return { o, durum, gecisler, kare, bekle: (ms: number) => { an += ms; } };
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
    expect(takiliyorMu(h(29), h(60))).toBe(true);
    expect(takiliyorMu(h(31), h(120))).toBe(false);
    expect(takiliyorMu(h(29), h(30))).toBe(false);
    expect(takiliyorMu(h(14), h(30))).toBe(true);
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
});

describe('sadeleşme notu', () => {
  beforeEach(() => { sessionStorage.clear(); });
  it('aynı sekmede bir kez söylenir', () => {
    expect(ilkKezSoyle()).toBe(true);
    expect(ilkKezSoyle()).toBe(false);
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
