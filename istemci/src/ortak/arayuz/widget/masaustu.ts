import { useCallback, useEffect, useRef, useState } from 'react';
import { cikistaCalistir } from '../../veri/oturum.ts';
import type { PencereBoyu } from './masaustu-boyu.ts';
import { EN_COK_DENEME, niyetGecerliMi, niyetOku, niyetSil, niyetYaz } from './masaustu-niyeti.ts';

// Chromium'un belge resim-içinde-resim penceresi (Chrome ve Edge 116+): sekme küçültülse de öteki programların üstünde durur, sekme
// kapanınca ya da yenilenince kapanır, yalnız basışla açılır, tarayıcıda bir tanedir. Türleri TypeScript'in DOM kitaplığında henüz yok.
// Tarayıcı son kapanan pencerenin yerini ve boyunu hatırlar, istenen ölçüyü yok sayar; preferInitialWindowPlacement bunu bir kez atlar.
interface ResimIcindeResim {
  requestWindow(secenek?: { width?: number; height?: number; preferInitialWindowPlacement?: boolean }): Promise<Window>;
  window: Window | null;
}
const rir = (): ResimIcindeResim | undefined =>
  (globalThis as unknown as { documentPictureInPicture?: ResimIcindeResim }).documentPictureInPicture;
export const masaustuDestekli = (): boolean => rir() !== undefined;

// Kişi pencereyi kapattığında ana sayfa bu sürenin sonunda hâlâ yaşar; sayfa yenileniyorsa bu iş hiç koşmaz ve niyet kalır.
// Paneli kalkmış kapanışın niyeti zaten silinmiştir: geç kalan iş, ondan sonra açılan panelin niyetine dokunmaz.
const KAPANIS_BEKLEME_MS = 300;

const KANAL = 'tmi-widget-masaustu';
type Ileti = 'sor' | 'var' | 'cikis';
const kanalAc = (): BroadcastChannel | null => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(KANAL));

function oznitelikleriKopyala(pencere: Window): void {
  for (const a of Array.from(document.documentElement.attributes)) pencere.document.documentElement.setAttribute(a.name, a.value);
}

// Pencere boş belgeyle açılır: tema öznitelikleri ve stil sayfaları kopyalanır ki tasarım değişkenleri aynı çalışsın.
function belgeyiHazirla(pencere: Window): void {
  const hedef = pencere.document;
  oznitelikleriKopyala(pencere);
  hedef.title = 'CORE MES widget’ları';
  for (const sayfa of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) hedef.head.appendChild(sayfa.cloneNode(true));
  hedef.body.className = 'tc-wg-masa-govde';
}

export interface MasaustuPenceresi {
  pencere: Window | null;
  // Yalnız basışın hemen ardından çağrılır. false: tarayıcı açmadı.
  ac: () => Promise<boolean>;
  kapat: () => void;
}

export interface AcilisBoyu extends PencereBoyu {
  // Tarayıcının hatırladığı boy kullanılmasın: ilk açılış ya da küçükken kapanmış pencere.
  bastan: boolean;
}

// geriAcilirMi: basış anında sorulur; tek işe ayrılmış ekranda pencere kendiliğinden açılmaz. boy: açılış anında sorulur; null: dizilim henüz okunmadı, pencere istenmez.
export function useMasaustuPenceresi(kisiId: number, geriAcilirMi: () => boolean, boy: () => AcilisBoyu | null): MasaustuPenceresi {
  const [pencere, pencereYaz] = useState<Window | null>(null);
  const istek = useRef<Promise<boolean> | null>(null);
  const yasiyor = useRef(true);
  const boyRef = useRef(boy);
  boyRef.current = boy;

  const iste = useCallback(async (): Promise<boolean> => {
    const api = rir();
    if (api === undefined) return false;
    if (api.window !== null) { api.window.focus(); return true; }
    const acilis = boyRef.current();
    if (acilis === null) return false;
    try {
      const { en, boy: yukseklik, bastan } = acilis;
      const yeni = await api.requestWindow({ width: en, height: yukseklik, preferInitialWindowPlacement: bastan });
      // Pencere gelene kadar oturum kapandıysa sahipsiz kalmasın.
      if (!yasiyor.current) { yeni.close(); return false; }
      belgeyiHazirla(yeni);
      niyetYaz(kisiId, Date.now());
      yeni.addEventListener('pagehide', () => {
        pencereYaz((p) => (p === yeni ? null : p));
        window.setTimeout(() => { if (yasiyor.current && rir()?.window === null) niyetSil(); }, KAPANIS_BEKLEME_MS);
      }, { once: true });
      pencereYaz(yeni);
      return true;
    } catch {
      return false;
    }
  }, [kisiId]);
  const ac = useCallback((): Promise<boolean> => {
    istek.current ??= iste().finally(() => { istek.current = null; });
    return istek.current;
  }, [iste]);
  const kapat = useCallback(() => { niyetSil(); rir()?.window?.close(); pencereYaz(null); }, []);

  // Açan kalkınca (çıkış, süresi dolan oturum, başka kişi) pencere de kapanır: oturumsuz sayı masaüstünde kalmaz.
  useEffect(() => {
    yasiyor.current = true;
    return () => { yasiyor.current = false; kapat(); };
  }, [kapat]);

  // Tema ya da hareket ayarı değişince pencere ana belgeyle aynı kalır.
  useEffect(() => {
    if (pencere === null) return undefined;
    const g = new MutationObserver(() => { oznitelikleriKopyala(pencere); });
    g.observe(document.documentElement, { attributes: true });
    return () => { g.disconnect(); };
  }, [pencere]);

  // Öteki sekmeler: kopyalanan sekme pencereyi elimizden almasın diye sorar; herhangi birinden çıkılınca pencere burada da kapanır.
  useEffect(() => {
    if (pencere === null) return undefined;
    const kanal = kanalAc();
    if (kanal === null) return undefined;
    kanal.onmessage = (o: MessageEvent<Ileti>) => {
      if (o.data === 'sor') kanal.postMessage('var' satisfies Ileti);
      else if (o.data === 'cikis') kapat();
    };
    return () => { kanal.close(); };
  }, [pencere, kapat]);
  useEffect(() => cikistaCalistir(() => {
    const kanal = kanalAc();
    kanal?.postMessage('cikis' satisfies Ileti);
    kanal?.close();
  }), []);

  // Yenilemeden sonraki ilk basış. Basışın kendi işi önce biter (setTimeout): tarayıcının verdiği tek izni, dosya seçtiren ya da sekme
  // açan düğmenin elinden almayız; o izni kullandıysa pencere reddedilir ve sonraki basışta yeniden istenir.
  const geriAcilirRef = useRef(geriAcilirMi);
  geriAcilirRef.current = geriAcilirMi;
  useEffect(() => {
    if (!masaustuDestekli() || !niyetGecerliMi(niyetOku(), kisiId, Date.now())) { niyetSil(); return undefined; }
    let deneme = 0;
    let suruyor = false;
    let bitti = false;
    const kanal = kanalAc();
    const birak = () => {
      bitti = true;
      window.removeEventListener('click', bas, true);
      window.removeEventListener('keydown', bas, true);
      kanal?.close();
    };
    const dene = async () => {
      // Enter hem tuş hem basış olayı verir: tek basış iki deneme sayılmaz.
      if (bitti || suruyor || !geriAcilirRef.current()) return;
      if (!niyetGecerliMi(niyetOku(), kisiId, Date.now())) { birak(); return; }
      suruyor = true;
      const oldu = await ac();
      suruyor = false;
      if (oldu) { birak(); return; }
      deneme += 1;
      if (deneme >= EN_COK_DENEME && !bitti) { birak(); niyetSil(); }
    };
    function bas(o: Event) {
      if (o.type === 'keydown' && !['Enter', ' '].includes((o as KeyboardEvent).key)) return;
      window.setTimeout(() => { void dene(); }, 0);
    }
    window.addEventListener('click', bas, true);
    window.addEventListener('keydown', bas, true);
    if (kanal !== null) {
      kanal.onmessage = (o: MessageEvent<Ileti>) => { if (o.data === 'var') { birak(); niyetSil(); } };
      kanal.postMessage('sor' satisfies Ileti);
    }
    return birak;
  }, [kisiId, ac]);

  return { pencere, ac, kapat };
}
