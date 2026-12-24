// Takılma koruması (kart 2092, karar 2081-29; ölçü kart 4995). Sade kip yalnız geçişleri ve cam bulanıklığını hafifletir;
// bu yüzden yalnız geçiş oynarken ölçülür ve aynı cihazın geçiş bittikten hemen sonraki hızıyla karşılaştırılır. Kare
// hızının tek başına düşük olması takılma değildir: uzak masaüstü ve pil tasarrufu hızı 30'da tutar. Veri işlerken geçen
// uzun iş de sayılmaz, hareketi azaltmak onu kısaltmaz. Geçiş yokken kare istenmez.
export const DUSUK_KARE_HIZI = 30;
export const HAREKET_OLCUSU_MS = 3000;
export const DURGUN_OLCUSU_MS = 1000;
export const DURGUN_KUYRUK_MS = 400;
export const ISINMA_MS = 5000;
// Bundan uzun kare arası cihazın hızı değildir: sekme arka plandaydı ya da bilgisayar uyudu.
export const KOPUKLUK_MS = 1000;

export interface Olcu { kare: number; ms: number }
interface Aralik { bas: number; son: number }

export const kareHizi = (o: Olcu): number => (o.ms <= 0 ? 0 : (o.kare * 1000) / o.ms);

// Geçişte hız hem 30'un altında hem durgun hızın yarısından azsa takılmadır.
export const takiliyorMu = (hareket: Olcu, durgun: Olcu): boolean =>
  kareHizi(hareket) < Math.min(DUSUK_KARE_HIZI, kareHizi(durgun) / 2);

interface Ortam {
  kare: (geri: (an: number) => void) => number;
  iptal: (no: number) => void;
  simdi: () => number;
  gizli: () => boolean;
  hareketVar: () => boolean;
  hareketBaslayinca: (geri: () => void) => () => void;
  uzunIsler: () => { al: () => Aralik[]; birak: () => void };
}

// Süresiz süs (yükleniyor dönmesi, canlı nokta) geçiş değildir: sade kipte de sürer ve hiç bitmediği için durgun an bırakmaz.
export const gecisMi = (a: Pick<Animation, 'playState' | 'effect'>): boolean => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity;

const TARAYICI: Ortam = {
  kare: (g) => requestAnimationFrame(g),
  iptal: (n) => { cancelAnimationFrame(n); },
  simdi: () => performance.now(),
  gizli: () => document.visibilityState === 'hidden',
  hareketVar: () => document.getAnimations().some(gecisMi),
  hareketBaslayinca: (geri) => {
    document.addEventListener('transitionrun', geri, true);
    document.addEventListener('animationstart', geri, true);
    return () => {
      document.removeEventListener('transitionrun', geri, true);
      document.removeEventListener('animationstart', geri, true);
    };
  },
  uzunIsler: () => {
    let isler: Aralik[] = [];
    const ekle = (l: readonly PerformanceEntry[]) => { for (const e of l) isler.push({ bas: e.startTime, son: e.startTime + e.duration }); };
    const izleyen = new PerformanceObserver((l) => { ekle(l.getEntries()); });
    izleyen.observe({ type: 'longtask' });
    return {
      al: () => { ekle(izleyen.takeRecords()); const biten = isler; isler = []; return biten; },
      birak: () => { izleyen.disconnect(); },
    };
  },
};

// Uzun işi bildirmeyen tarayıcıda yavaşlığın nedeni ayrılamaz; yanlış uyarmaktansa hiç ölçülmez.
function olculebilirMi(): boolean {
  return typeof requestAnimationFrame === 'function' && typeof document.getAnimations === 'function'
    && typeof PerformanceObserver === 'function' && (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask');
}

export function takilmaIzle(tetik: () => void, o: Ortam = TARAYICI): () => void {
  if (o === TARAYICI && !olculebilirMi()) return () => undefined;
  const olcuBasi = o.simdi() + ISINMA_MS;
  const isler = o.uzunIsler();
  let hareket: Olcu = { kare: 0, ms: 0 };
  let durgun: Olcu = { kare: 0, ms: 0 };
  let araliklar: (Aralik & { hareketli: boolean })[] = [];
  let son: number | null = null;
  let sonHareket = 0;
  let no: number | null = null;
  let bitti = false;

  const bitir = () => {
    bitti = true;
    if (no !== null) o.iptal(no);
    no = null;
    dinlemeyiBirak();
    isler.birak();
  };
  const topla = () => {
    const uzun = isler.al();
    for (const a of araliklar) {
      if (uzun.some((u) => u.bas < a.son && u.son > a.bas)) continue;
      const hedef = a.hareketli ? hareket : durgun;
      hedef.kare += 1;
      hedef.ms += a.son - a.bas;
    }
    araliklar = [];
    if (hareket.ms < HAREKET_OLCUSU_MS || durgun.ms < DURGUN_OLCUSU_MS) return;
    const takildi = takiliyorMu(hareket, durgun);
    hareket = { kare: 0, ms: 0 };
    durgun = { kare: 0, ms: 0 };
    if (takildi) { bitir(); tetik(); }
  };
  const adim = (an: number) => {
    no = null;
    if (bitti) return;
    const hareketli = o.hareketVar();
    if (hareketli) sonHareket = an;
    if (son !== null && !o.gizli() && an > son && an - son <= KOPUKLUK_MS) araliklar.push({ bas: son, son: an, hareketli });
    son = an;
    if (an - sonHareket >= DURGUN_KUYRUK_MS) { son = null; topla(); return; }
    no = o.kare(adim);
  };
  const dinlemeyiBirak = o.hareketBaslayinca(() => {
    if (bitti || no !== null || o.gizli() || o.simdi() < olcuBasi) return;
    sonHareket = o.simdi();
    no = o.kare(adim);
  });
  return bitir;
}

const SOYLENDI_ANAHTARI = 'tmi-sade-soylendi';

// Sayfa yenilenince koruma yeniden devreye girebilir; not aynı sekmede ikinci kez çıkmaz.
export function ilkKezSoyle(): boolean {
  try {
    if (sessionStorage.getItem(SOYLENDI_ANAHTARI) !== null) return false;
    sessionStorage.setItem(SOYLENDI_ANAHTARI, '1');
  } catch { /* depolama kapalı: söylenir */ }
  return true;
}
