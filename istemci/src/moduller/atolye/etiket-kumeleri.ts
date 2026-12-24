import type { MakineDurumu } from '../../ortak/arayuz/index.ts';

// Haritada üst üste binen istasyon etiketleri tek etikette birleşir, hiçbirinin adı kaybolmaz (kart 5005): iki istasyonda iki ad,
// daha çoğunda ilk iki ad ve kalanın sayısı. Üç boyutlu sahne, iki boyutlu plan ve dijital ikiz aynı kuralı kullanır.

export interface Dikdortgen { x0: number; x1: number; y0: number; y1: number }
export const kesisir = (a: Dikdortgen, b: Dikdortgen): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

// Kutuları binişen öğeleri kümeler. Kümenin kutusu üyelerinden yeniden hesaplanır (birleşik yazı daha geniştir) ve başka bir etikete
// binerse o da katılır. Küme, önce verilen üyenin yerinde kalır; üyeler verildikleri sıradadır.
export function kumele<T>(ogeler: readonly T[], kutu: (uyeler: readonly T[]) => Dikdortgen): T[][] {
  const kumeler = ogeler.map((o) => ({ uyeler: [o], kutu: kutu([o]) }));
  for (let i = 0; i < kumeler.length; i++) {
    const k = kumeler[i];
    if (!k) break;
    const j = kumeler.findIndex((d, n) => n !== i && kesisir(k.kutu, d.kutu));
    const d = kumeler[j];
    if (!d) continue;
    const [ilk, sonraki] = i < j ? [k, d] : [d, k];
    ilk.uyeler = [...ilk.uyeler, ...sonraki.uyeler];
    ilk.kutu = kutu(ilk.uyeler);
    kumeler.splice(Math.max(i, j), 1);
    // Büyüyen küme öncekilere de binebilir: baştan bakılır.
    i = -1;
  }
  return kumeler.map((k) => k.uyeler);
}

export const KUME_AD_SAYISI = 2;

// Kümenin yaklaşık yazı ölçüsü: en geniş iki kısa ad yan yana. Hangi iki adın öne geldiği seçime göre değişir; ölçü ona bağlı olsaydı
// seçmek grupları değiştirirdi. Tek üye kendi etiketinin ölçüsündedir.
export interface EtiketBoyutu { g: number; y: number }
export function kumeBoyutu(uyeler: readonly { tek: EtiketBoyutu; kisa: EtiketBoyutu }[]): EtiketBoyutu {
  const [ilk] = uyeler;
  if (ilk && uyeler.length === 1) return ilk.tek;
  const genislikler = uyeler.map((u) => u.kisa.g).sort((a, b) => b - a);
  return { g: genislikler.slice(0, KUME_AD_SAYISI).reduce((t, g) => t + g, 0), y: Math.max(0, ...uyeler.map((u) => u.kisa.y)) };
}

// Küme etiketi geniştir: telefonda sahnenin kenarında yarısı kesilmesin diye içeri çekilir.
export const iceriCek = (x: number, g: number, en: number): number => Math.min(Math.max(x, g / 2), Math.max(en - g / 2, g / 2));

// Etiketin ekrandaki yeri (alt orta noktası) ve ölçüleri. uzakta: kısa biçimin yazıldığı uzaklıkta; uzun: durumuyla yazılan biçim.
export interface KumeAdayi { anahtar: string; x: number; y: number; uzakta: boolean; uzun: EtiketBoyutu | null; kisa: EtiketBoyutu | null }
const BOS: EtiketBoyutu = { g: 0, y: 0 };
// Ekranda binişen istasyonların grupları. Seçili istasyon öne alınır ve uzun yazılır; aday bunu taşımaz ve geliş sırası önemsizdir,
// yani seçmek grupları değiştirmez.
export function istasyonKumeleri<T extends KumeAdayi>(adaylar: readonly T[], en: number): T[][] {
  const sirali = [...adaylar].sort((a, b) => b.y - a.y || a.anahtar.localeCompare(b.anahtar));
  return kumele(sirali, (uyeler) => {
    const ilk = uyeler[0];
    if (!ilk) return { x0: 0, x1: 0, y0: 0, y1: 0 };
    const { g, y: h } = kumeBoyutu(uyeler.map((u) => ({ tek: (u.uzakta ? u.kisa : u.uzun ?? u.kisa) ?? BOS, kisa: u.kisa ?? BOS })));
    const x = uyeler.length > 1 ? iceriCek(ilk.x, g, en) : ilk.x;
    return { x0: x - g / 2, x1: x + g / 2, y0: ilk.y - h, y1: ilk.y };
  });
}

// Yerleşme önceliği: seçili öğe, bölüm adı, istasyon, geçiş, sonra raf.
export const etiketOnceligi = (tur: string, secili: boolean): number => (secili ? 0 : tur === 'bolum' ? 1 : tur === 'istasyon' || tur === 'makine' ? 2 : tur === 'gecis' ? 3 : 4);
// Seçili öğenin ve istasyonun adı hiçbir durumda gizlenmez.
export const etiketKalir = (oncelik: number): boolean => oncelik === 0 || oncelik === 2;
// Etiketin alt kenarı. Seçili öğe, bölüm ve istasyon adı çakıştığı etiketin üstüne en çok dört kez kaydırılır; öbürleri üst üste
// yığılmaz. gizle: son yerinde de çakışıyor ve kalması gerekmiyor (yaklaşınca açılır).
export function etiketYeri(e: { x: number; y: number; g: number; h: number }, dolu: readonly Dikdortgen[], oncelik: number, sabit = false): { alt: number; gizle: boolean } {
  const carpan = (a: number) => dolu.find((k) => kesisir({ x0: e.x - e.g / 2, x1: e.x + e.g / 2, y0: a - e.h, y1: a }, k));
  let alt = e.y;
  let carp = carpan(alt);
  for (let tur = 0; carp && !sabit && oncelik <= 2 && tur < 4; tur++) {
    alt = carp.y0 - 2;
    carp = carpan(alt);
  }
  return { alt, gizle: carp !== undefined && !etiketKalir(oncelik) };
}

export const kumeMetni = (kodlar: readonly string[]): string => {
  const kalan = kodlar.length - KUME_AD_SAYISI;
  return kodlar.slice(0, KUME_AD_SAYISI).join(' · ') + (kalan > 0 ? ` +${kalan}` : '');
};

// Dar yerde yalnız iki ad görünür: seçili olan ve duran tezgâh "+N" arkasında kalmaz.
const DURUM_SIRASI: Partial<Record<MakineDurumu, number>> = { durdu: 1, durakli: 2 };
export function kumeSirala<T extends { anahtar: string; kod: string; durum: MakineDurumu }>(uyeler: readonly T[], secili: string | null): T[] {
  const sira = (u: T) => (u.anahtar === secili ? 0 : DURUM_SIRASI[u.durum] ?? 3);
  return [...uyeler].sort((a, b) => sira(a) - sira(b) || a.kod.localeCompare(b.kod, 'tr', { numeric: true }));
}

export interface KumeUyesi { anahtar: string; kod: string; durum: MakineDurumu; metin: string }
export interface KumeEtiketi { el: HTMLElement; acik: () => boolean; kapat: () => void; yaz: (uyeler: readonly KumeUyesi[], secili: string | null) => void }

const adYaz = (kap: HTMLElement, u: KumeUyesi, secili: boolean, durumYaz: boolean): void => {
  kap.className = `tc-atolye-kume-ad${secili ? ' tc-atolye-kume-ad-secili' : ''}`;
  kap.dataset.durum = u.durum;
  const nokta = document.createElement('i');
  nokta.setAttribute('aria-hidden', 'true');
  const kod = document.createElement('b');
  kod.textContent = u.kod;
  kap.replaceChildren(nokta, kod);
  if (durumYaz) {
    const durum = document.createElement('span');
    durum.textContent = u.metin;
    kap.append(durum);
  }
};

// Üç boyutlu sahnenin küme etiketi. İki istasyonda her ad kendi istasyonunu seçer; daha çoğunda etiket tek düğmedir, dokununca bütün
// adlar durumlarıyla alt alta açılır.
export function kumeEtiketi(olaylar: { sec: (anahtar: string) => void; degisti: () => void }): KumeEtiketi {
  const el = document.createElement('div');
  el.className = 'tc-sahne-etiket tc-sahne-etiket-ustte tc-atolye-etiket tc-atolye-etiket-kume';
  el.setAttribute('role', 'group');
  let acik = false;
  let imza = '';
  let son: { uyeler: readonly KumeUyesi[]; secili: string | null } = { uyeler: [], secili: null };
  const ciz = () => {
    const { uyeler, secili } = son;
    // Sayaç her saniye değişir: yalnız metin değişince düğmeler yeniden kurulmaz, yoksa basılan düğme elden kaçar.
    const yeni = JSON.stringify([acik, secili, uyeler.map((u) => [u.anahtar, u.kod, u.durum])]);
    if (yeni === imza) {
      if (acik) uyeler.forEach((u, n) => { const s = el.children[n]?.querySelector('span'); if (s) s.textContent = u.metin; });
      return;
    }
    imza = yeni;
    el.setAttribute('aria-label', `Üst üste ${uyeler.length} istasyon: ${uyeler.map((u) => u.kod).join(', ')}`);
    el.classList.toggle('tc-atolye-etiket-kume-acik', acik);
    if (uyeler.length <= KUME_AD_SAYISI || acik) {
      el.replaceChildren(...uyeler.map((u) => {
        const d = document.createElement('button');
        d.type = 'button';
        adYaz(d, u, u.anahtar === secili, acik);
        d.addEventListener('click', () => { kapat(); olaylar.sec(u.anahtar); });
        return d;
      }));
      return;
    }
    const ac = document.createElement('button');
    ac.type = 'button';
    ac.className = 'tc-atolye-kume-ac';
    ac.setAttribute('aria-expanded', 'false');
    ac.setAttribute('aria-label', `${uyeler.length} istasyonun hepsini göster`);
    ac.append(...uyeler.slice(0, KUME_AD_SAYISI).map((u) => { const s = document.createElement('span'); adYaz(s, u, u.anahtar === secili, false); return s; }));
    const kalan = document.createElement('b');
    kalan.textContent = `+${uyeler.length - KUME_AD_SAYISI}`;
    ac.append(kalan);
    ac.addEventListener('click', () => { acik = true; ciz(); olaylar.degisti(); el.querySelector('button')?.focus(); });
    el.replaceChildren(ac);
  };
  function kapat(): void {
    if (!acik) return;
    acik = false;
    ciz();
    olaylar.degisti();
  }
  el.addEventListener('keydown', (o) => { if (o.key === 'Escape' && acik) { o.stopPropagation(); kapat(); el.querySelector('button')?.focus(); } });
  return {
    el,
    acik: () => acik,
    kapat,
    yaz: (uyeler, secili) => { son = { uyeler, secili }; if (uyeler.length <= KUME_AD_SAYISI) acik = false; ciz(); },
  };
}
