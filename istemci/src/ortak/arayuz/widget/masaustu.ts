import { useCallback, useEffect, useRef, useState } from 'react';
import { cikistaCalistir } from '../../veri/oturum.ts';
import { dokunmaPaylas } from '../../veri/bosta-cikis.ts';
import { yeniIstekKimligi } from '../../veri/istek-kimligi.ts';
import type { PencereBoyu } from './masaustu-boyu.ts';
import { acildiYaz, kapatildiMi, kapatildiYaz, kapatmaSil } from './masaustu-kapatma.ts';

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

// Kişi pencereyi kapattığında ana sayfa bu sürenin sonunda hâlâ yaşar; sayfa yenileniyorsa bu iş hiç koşmaz ve pencere ilk basışta
// geri gelir.
const KAPANIS_BEKLEME_MS = 300;

const EN_COK_DENEME = 3;
// Öteki sekmenin "bende açık" cevabı bu süreden sonra beklenmez.
const CEVAP_BEKLEME_MS = 80;

const KANAL = 'tmi-widget-masaustu';
type Ileti = 'sor' | 'var' | 'baslangicta' | 'cikis' | 'ayar' | 'gecti';
const kanalAc = (): BroadcastChannel | null => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(KANAL));

function duyur(ileti: Ileti): void {
  const kanal = kanalAc();
  kanal?.postMessage(ileti);
  kanal?.close();
}
// Ayar bir sekmede değişince ötekiler okuduğunu tazeler: birinde kapatılan widget ötekinin masaüstünde kalmaz.
export const ayarDegistiDuyur = (): void => { duyur('ayar'); };
export function ayarDegisince(yap: () => void): () => void {
  const kanal = kanalAc();
  if (kanal !== null) kanal.onmessage = (o: MessageEvent<Ileti>) => { if (o.data === 'ayar') yap(); };
  return () => { kanal?.close(); };
}

// baslangicta: pencereyi, CORE MES kapanınca da yaşayan başlangıç penceresi taşıyor.
type Yer = 'var' | 'baslangicta' | null;
export function baskaSekmedeNerede(): Promise<Yer> {
  const kanal = kanalAc();
  if (kanal === null) return Promise.resolve(null);
  return new Promise((coz) => {
    const bitir = (yer: Yer) => { window.clearTimeout(sure); kanal.close(); coz(yer); };
    const sure = window.setTimeout(() => { bitir(null); }, CEVAP_BEKLEME_MS);
    kanal.onmessage = (o: MessageEvent<Ileti>) => { if (o.data === 'var' || o.data === 'baslangicta') bitir(o.data); };
    kanal.postMessage('sor' satisfies Ileti);
  });
}

// Tarayıcı söylemiyorsa denenir; söylüyorsa basışı olmayan sekme boşuna istemez.
const basisIzniVar = (): boolean => (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive !== false;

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
  // Programın kapatması: çıkış, biten oturum, kapatılan ayar.
  kapat: () => void;
  // Kişinin kapatması: o oturumda kendiliğinden geri gelmez.
  kisiKapatti: () => void;
}

export interface AcilisBoyu extends PencereBoyu {
  // Tarayıcının hatırladığı boy kullanılmasın: ilk açılış ya da küçükken kapanmış pencere.
  bastan: boolean;
}

interface Secenekler {
  // Kişinin ayarı açık: pencere sayfadaki ilk olağan basışla kendiliğinden gelir. null: ayar henüz okunmadı.
  kendiliginden: boolean | null;
  // Basış anında sorulur: tek işe ayrılmış ekranda pencere kendiliğinden gelmez.
  gelebilirMi: () => boolean;
  // Bu sayfa başlangıç penceresidir.
  baslangic?: boolean;
  // Açılış anında sorulur; null: dizilim henüz okunmadı, pencere istenmez.
  boy: () => AcilisBoyu | null;
}

export function useMasaustuPenceresi(kisiId: number, { kendiliginden, gelebilirMi, boy, baslangic = false }: Secenekler): MasaustuPenceresi {
  const [pencere, pencereYaz] = useState<Window | null>(null);
  const istek = useRef<Promise<boolean> | null>(null);
  const yasiyor = useRef(true);
  const sahip = useState(yeniIstekKimligi)[0];
  const bizKapattik = useRef<Window | null>(null);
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
      acildiYaz(kisiId, sahip);
      // Tarayıcıların hepsi öteki sekmenin penceresini kendisi kapatmaz: masaüstünde iki widget kalmasın.
      duyur('gecti');
      yeni.addEventListener('pagehide', () => {
        pencereYaz((p) => (p === yeni ? null : p));
        window.setTimeout(() => { if (yasiyor.current && bizKapattik.current !== yeni && rir()?.window === null) kapatildiYaz(kisiId, sahip, Date.now()); }, KAPANIS_BEKLEME_MS);
      }, { once: true });
      pencereYaz(yeni);
      return true;
    } catch {
      return false;
    }
  }, [kisiId, sahip]);
  const ac = useCallback((): Promise<boolean> => {
    istek.current ??= iste().finally(() => { istek.current = null; });
    return istek.current;
  }, [iste]);
  const kapat = useCallback(() => {
    const acik = rir()?.window ?? null;
    bizKapattik.current = acik;
    acik?.close();
    pencereYaz(null);
  }, []);
  const kisiKapatti = useCallback(() => { kapatildiYaz(kisiId, sahip, Date.now()); kapat(); }, [kisiId, sahip, kapat]);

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
      if (o.data === 'sor') kanal.postMessage((baslangic ? 'baslangicta' : 'var') satisfies Ileti);
      else if (o.data === 'cikis' || o.data === 'gecti') kapat();
    };
    return () => { kanal.close(); };
  }, [pencere, kapat, baslangic]);
  useEffect(() => (pencere === null ? undefined : dokunmaPaylas(pencere)), [pencere]);
  useEffect(() => cikistaCalistir(() => { kapatmaSil(); duyur('cikis'); }), []);

  // İlk olağan basış. Basışın kendi işi önce biter (setTimeout): tarayıcının verdiği tek izni, dosya seçtiren ya da sekme açan
  // düğmenin elinden almayız; o izni kullandıysa pencere reddedilir ve sonraki basışta yeniden istenir.
  const gelebilirRef = useRef(gelebilirMi);
  gelebilirRef.current = gelebilirMi;
  const vazgecildi = useRef(false);
  const oncekiKendiliginden = useRef<boolean | null>(null);
  useEffect(() => {
    // Ayarı şimdi açan basış pencereyi de getirir; sayfa yüklenince okunan ayar için basış beklenir.
    const simdiAcildi = kendiliginden === true && oncekiKendiliginden.current === false;
    oncekiKendiliginden.current = kendiliginden;
    if (kendiliginden !== true || pencere !== null || !masaustuDestekli()) return undefined;
    if (simdiAcildi) vazgecildi.current = false;
    if (vazgecildi.current) return undefined;
    let deneme = 0;
    let suruyor = false;
    let bitti = false;
    const birak = () => {
      bitti = true;
      window.removeEventListener('click', bas, true);
      window.removeEventListener('keydown', bas, true);
    };
    const dene = async () => {
      // Enter hem tuş hem basış olayı verir: tek basış iki deneme sayılmaz.
      if (bitti || suruyor || !gelebilirRef.current() || kapatildiMi(kisiId, Date.now())) return;
      suruyor = true;
      // Tarayıcıda pencere bir tanedir: başka sekmede açıksa buradaki basış onu elinden almaz.
      const oldu = (await baskaSekmedeNerede()) === null && !bitti ? await ac() : null;
      suruyor = false;
      if (oldu !== false) return;
      deneme += 1;
      if (deneme >= EN_COK_DENEME && !bitti) { vazgecildi.current = true; birak(); }
    };
    function bas(o: Event) {
      if (o.type === 'keydown' && !['Enter', ' '].includes((o as KeyboardEvent).key)) return;
      window.setTimeout(() => { void dene(); }, 0);
    }
    window.addEventListener('click', bas, true);
    window.addEventListener('keydown', bas, true);
    if (simdiAcildi && basisIzniVar()) void dene();
    return birak;
  }, [kisiId, ac, kendiliginden, pencere]);

  return { pencere, ac, kapat, kisiKapatti };
}
