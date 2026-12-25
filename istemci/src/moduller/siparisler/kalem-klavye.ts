import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

const YAZILIR = 'input:not([type="checkbox"], [type="radio"], :disabled, [readonly]), select:not(:disabled)';
const kalemler = (kap: HTMLElement | null): HTMLElement[] => [...(kap?.querySelectorAll<HTMLElement>('.tc-kt-kalem') ?? [])];
const ilkAlan = (kalem: HTMLElement | undefined): HTMLElement | null => kalem?.querySelector<HTMLElement>(YAZILIR) ?? null;

export interface KalemKlavyesi {
  kap: RefObject<HTMLDivElement>;
  tusa: (o: KeyboardEvent<HTMLDivElement>) => void;
  ekle: () => void;
  miktaraGec: (i: number) => void;
  // Kart seçilince, çizimden sonra miktara geçer.
  secildi: (i: number) => void;
  // Yapıştırılan kalemler çizilince ilkinin miktarına geçer (yapıştırılan kutu artık yoktur).
  miktaraOdakla: (i: number) => void;
}

interface Girdiler {
  adet: number;
  // null: bu formda kalem eklenmez (onaylı siparişin yeni sürümü).
  kalemEkle: (() => void) | null;
  // Son kalem boşsa Enter bir boş kalem daha açmaz.
  bosMu: (i: number) => boolean;
}

// Kalemler fareye dokunmadan yazılır: Enter formu göndermez, sonraki kaleme geçer; dolu son kalemde yeni kalem açar.
export function useKalemKlavyesi({ adet, kalemEkle, bosMu }: Girdiler): KalemKlavyesi {
  const kap = useRef<HTMLDivElement>(null);
  const odakla = useRef<'son' | number | { kalem: number } | null>(null);
  // Odak o kalemin kod ya da ad kutusunda değilse kişi başka alana geçmiştir; yerinde kalır.
  const miktar = (kalem: HTMLElement | undefined) => kalem?.querySelector<HTMLElement>('[data-sutun="miktar"] input:not(:disabled)')?.focus();
  const miktaraGec = (i: number) => {
    const kalem = kalemler(kap.current)[i];
    const etkin = document.activeElement;
    if (kalem === undefined || !kalem.contains(etkin) || etkin?.closest('.tc-sp-arama') == null) return;
    miktar(kalem);
  };
  useLayoutEffect(() => {
    const hedef = odakla.current;
    if (hedef === null) return;
    odakla.current = null;
    if (hedef === 'son') ilkAlan(kalemler(kap.current).at(-1))?.focus(); else if (typeof hedef === 'number') miktaraGec(hedef); else miktar(kalemler(kap.current)[hedef.kalem]);
  });
  const ekle = () => { if (kalemEkle === null) return; odakla.current = 'son'; kalemEkle(); };
  return {
    kap,
    ekle,
    miktaraGec,
    secildi: (i) => { odakla.current = i; },
    miktaraOdakla: (i) => { odakla.current = { kalem: i }; },
    tusa: (o) => {
      const hedef = o.target;
      // Kalemin açtığı pencere body'dedir; olayı buraya da kabarır, orada Enter pencerenindir.
      if (o.key !== 'Enter' || o.defaultPrevented || !(hedef instanceof HTMLInputElement) || !o.currentTarget.contains(hedef)) return;
      const i = kalemler(kap.current).findIndex((k) => k.contains(hedef));
      if (i === -1) return;
      o.preventDefault();
      if (i < adet - 1) ilkAlan(kalemler(kap.current)[i + 1])?.focus(); else if (!bosMu(i)) ekle();
    },
  };
}

// Kod arkada çözülürken başka kalem de yazılabilir: yama, çizimdeki eski listeye değil son listeye ve sıraya değil kalemin
// anahtarına işlenir; yoksa geç gelen kart öteki kalemde yazılanı siler.
export function useSatirYamasi<S extends { anahtar: number }>(satirlar: S[], yaz: (satirlar: S[]) => void): (i: number, yama: Partial<S>) => void {
  const son = useRef(satirlar);
  son.current = satirlar;
  return (i, yama) => {
    const anahtar = satirlar[i]?.anahtar;
    son.current = son.current.map((s) => (s.anahtar === anahtar ? { ...s, ...yama } : s));
    yaz(son.current);
  };
}
