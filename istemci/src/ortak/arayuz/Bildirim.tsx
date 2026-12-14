import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Simge } from './Simge.tsx';
import { etkiAcik } from '../veri/etki.ts';
import './bildirim.css';

// uyari (4348 A5): iş yapıldı ama dikkat ister (reçete dışı lot gibi); bilgi gibi kendiliğinden kapanır, rengi turuncudur.
export type BildirimTonu = 'tamam' | 'bilgi' | 'uyari' | 'hata';

// Bildirimin tek düğmesi (Geri al gibi). Basılınca iş yapılır ve bildirim kapanır.
export interface BildirimEylemi {
  etiket: string;
  yap: () => void;
}

export interface BildirimSecenegi {
  eylem?: BildirimEylemi;
  // Bildirimin ekranda kalma süresi (ms). Verilmezse eylemli bildirim 8 sn, eylemsiz 4 sn kalır.
  sure?: number;
}

export interface BildirimKaydi {
  no: number;
  ton: BildirimTonu;
  mesaj: string;
  eylem?: BildirimEylemi;
}

interface Baglam {
  // Dönen numara, sonradan geçersiz kalan bildirimi (reddedilen iyimser kayıt gibi) kaldırmak içindir.
  bildir: (ton: BildirimTonu, mesaj: string, secenek?: BildirimSecenegi) => number;
  kaldir: (no: number) => void;
}

const BildirimBaglami = createContext<Baglam | null>(null);
// Yerinde gösterilen bildirimler (4485): sayfa iletileri kendi satırında gösterir; köşede yüzen yığın çizilmez.
interface Yerinde { kayitlar: readonly BildirimKaydi[]; kaldir: (no: number) => void }
const YerindeBaglami = createContext<Yerinde | null>(null);
const SayfaDegistiBaglami = createContext<(() => void) | null>(null);

const SIMGE: Record<BildirimTonu, SimgeAdi> = { tamam: 'check', bilgi: 'bell', uyari: 'alert', hata: 'alert' };
export const BILDIRIM_SURESI_MS = 4000;
// Eylemli bildirim daha uzun kalır: düğmeye yetişmek için iletiyi okumak gerekir.
export const EYLEMLI_BILDIRIM_SURESI_MS = 8000;
// Kayıt sonrası Geri al şeridi (kart 3676): kayıt hemen yapılır, kişi bu süre içinde vazgeçebilir.
export const GERI_AL_SURESI_MS = 6000;
// Yerinde gösterilen bildirim ekranı örtmez; pencere açıkken gelen ileti pencere kapanınca da okunabilsin.
export const YERINDE_BILDIRIM_SURESI_MS = 15000;

// Numara bütün sağlayıcılarda tektir: iç sağlayıcının kaldır'ı dıştaki bildirimi yanlışlıkla kapatmaz.
let sonNo = 0;

// İç sağlayıcı (4485): yerinde iken altındaki bildir çağrıları burada kalır, yüzen yığın çizilmez; sayfa kayıtları useYerindeBildirimler
// ile kendi satırında gösterir. Yerinde değilken çağrılar dıştaki sağlayıcıya geçer (köşede yüzer). Satır sayacın üstünü örtmediği için
// yerindeki eylemsiz bildirim daha uzun kalır (yerindeSure).
export function BildirimSaglayici({ children, yerinde = false, yerindeSure = YERINDE_BILDIRIM_SURESI_MS }: {
  children: ReactNode; yerinde?: boolean; yerindeSure?: number;
}) {
  const ust = useContext(BildirimBaglami);
  const [kayitlar, kayitYaz] = useState<BildirimKaydi[]>([]);
  const zamanlayicilar = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  // Satırsız kipe geçerken dıştakine taşınan kaydın yeni numarası: çağıran eski numarayla kaldırınca köşedeki kalkar.
  const tasinan = useRef(new Map<number, number>());

  const kaldir = useCallback((no: number) => {
    const z = zamanlayicilar.current.get(no);
    if (z) clearTimeout(z);
    zamanlayicilar.current.delete(no);
    kayitYaz((onceki) => onceki.filter((k) => k.no !== no));
    const yeni = tasinan.current.get(no);
    tasinan.current.delete(no);
    ust?.kaldir(yeni ?? no);
  }, [ust]);

  // Hata kullanıcı kapatana kadar kalır: okunmadan kaybolan hata tekrar işe yol açar.
  const bildir = useCallback((ton: BildirimTonu, mesaj: string, secenek?: BildirimSecenegi) => {
    if (ust && !yerinde) return ust.bildir(ton, mesaj, secenek);
    const no = ++sonNo;
    const eylem = secenek?.eylem;
    kayitYaz((onceki) => [...onceki, { no, ton, mesaj, eylem }]);
    const sure = secenek?.sure ?? (eylem ? EYLEMLI_BILDIRIM_SURESI_MS : yerinde ? yerindeSure : BILDIRIM_SURESI_MS);
    if (ton !== 'hata') zamanlayicilar.current.set(no, setTimeout(() => kaldir(no), sure));
    return no;
  }, [kaldir, ust, yerinde, yerindeSure]);

  // Hata, onu üreten sayfaya aittir: başka sayfada kalırsa o sayfanın hatası sanılır.
  const sayfaDegisti = useCallback(() => {
    kayitYaz((onceki) => (onceki.some((k) => k.ton === 'hata') ? onceki.filter((k) => k.ton !== 'hata') : onceki));
  }, []);

  useEffect(() => {
    const acik = zamanlayicilar.current;
    return () => { for (const z of acik.values()) clearTimeout(z); };
  }, []);

  // Sayfa satırını kaldırınca (yerinde değil) satırda duran kayıtlar dıştakinin köşesine taşınır; hata da görünür kalır.
  useEffect(() => {
    if (yerinde || !ust || kayitlar.length === 0) return;
    for (const k of kayitlar) {
      const z = zamanlayicilar.current.get(k.no);
      if (z) clearTimeout(z);
      zamanlayicilar.current.delete(k.no);
      tasinan.current.set(k.no, ust.bildir(k.ton, k.mesaj, k.eylem ? { eylem: k.eylem } : undefined));
    }
    kayitYaz([]);
  }, [yerinde, ust, kayitlar]);

  const deger = useMemo(() => ({ bildir, kaldir }), [bildir, kaldir]);
  const yerindeDeger = useMemo(() => ({ kayitlar, kaldir }), [kayitlar, kaldir]);

  // Ağaç iki kipte de aynıdır: kip değişince (sayfa satırını çizdi ya da kaldırdı) altındaki sayfa yeniden kurulmaz.
  return (
    <BildirimBaglami.Provider value={deger}>
      <SayfaDegistiBaglami.Provider value={sayfaDegisti}>
        <YerindeBaglami.Provider value={yerinde ? yerindeDeger : null}>{children}</YerindeBaglami.Provider>
      </SayfaDegistiBaglami.Provider>
      {yerinde || ust ? null : (
        <div className="tc-bildirimler" role="region" aria-label="Bildirimler">
          {kayitlar.map((k) => <BildirimKutusu key={k.no} kayit={k} kaldir={kaldir} />)}
        </div>
      )}
    </BildirimBaglami.Provider>
  );
}

// Yana itilen bildirim eşiği geçince kapanır, geçmezse yerine döner (kart 2090, karar 2081-15). Düğmeden başlayan itiş
// sayılmaz; dikey kaydırma tarayıcıda kalır.
const ITME_ESIGI_PX = 80;
interface Itis { x0: number; dx: number; kimlik: number }

function BildirimKutusu({ kayit: k, kaldir }: { kayit: BildirimKaydi; kaldir: (no: number) => void }) {
  const itis = useRef<Itis | null>(null);
  const basla = (o: PointerEvent<HTMLDivElement>) => {
    if (o.button !== 0 || !etkiAcik('bildirim-kayma')) return;
    if (o.target instanceof Element && o.target.closest('button')) return;
    itis.current = { x0: o.clientX, dx: 0, kimlik: o.pointerId };
    o.currentTarget.setPointerCapture?.(o.pointerId);
  };
  const sur = (o: PointerEvent<HTMLDivElement>) => {
    const i = itis.current;
    if (i?.kimlik !== o.pointerId) return;
    i.dx = o.clientX - i.x0;
    o.currentTarget.setAttribute('data-itiliyor', '');
    o.currentTarget.style.setProperty('--itme-x', `${String(i.dx)}px`);
    o.currentTarget.style.setProperty('--itme-saydam', String(Math.max(0.2, 1 - Math.abs(i.dx) / (ITME_ESIGI_PX * 2.5))));
  };
  const birak = (o: PointerEvent<HTMLDivElement>, iptal: boolean) => {
    const i = itis.current;
    if (i?.kimlik !== o.pointerId) return;
    itis.current = null;
    const el = o.currentTarget;
    el.removeAttribute('data-itiliyor');
    if (!iptal && Math.abs(i.dx) > ITME_ESIGI_PX) { kaldir(k.no); return; }
    el.style.removeProperty('--itme-x');
    el.style.removeProperty('--itme-saydam');
  };

  return (
    <div
      className={`tc-bildirim tc-bildirim-${k.ton}`}
      role={k.ton === 'hata' ? 'alert' : 'status'}
      onPointerDown={basla}
      onPointerMove={sur}
      onPointerUp={(o) => { birak(o, false); }}
      onPointerCancel={(o) => { birak(o, true); }}
    >
      <Simge ad={SIMGE[k.ton]} />
      <p className="tc-bildirim-mesaj">{k.mesaj}</p>
      {k.eylem && (
        <button type="button" className="tc-bildirim-eylem" onClick={() => { kaldir(k.no); k.eylem?.yap(); }}>
          {k.eylem.etiket}
        </button>
      )}
      <button type="button" className="tc-bildirim-kapat" onClick={() => kaldir(k.no)} aria-label="Bildirimi kapat">
        <Simge ad="x" boyut="k" />
      </button>
    </div>
  );
}

export function useBildirim(): Baglam {
  const baglam = useContext(BildirimBaglami);
  if (!baglam) throw new Error('useBildirim, BildirimSaglayici içinde kullanılmalı');
  return baglam;
}

// Yerinde sağlayıcının kayıtları, en yenisi önde. Yerinde sağlayıcı yoksa boş liste (bildirimler köşede yüzer).
export function useYerindeBildirimler(): Yerinde {
  const y = useContext(YerindeBaglami);
  return useMemo(() => ({ kayitlar: y ? [...y.kayitlar].reverse() : [], kaldir: y?.kaldir ?? (() => undefined) }), [y]);
}

// Adresin ilk parçası sayfadır: aynı sayfanın iç görünümleri (/kalite-merkezi/x) arasında geçiş hatayı kapatmaz.
function sayfaParcasi(yol: string): string {
  return yol.split('/')[1] ?? '';
}

// Yönlendirici BildirimSaglayici'nin içinde kurulduğu için sayfa değişimini yönlendiricinin içinden bu bileşen bildirir.
export function BildirimSayfaIzleyici() {
  const sayfaDegisti = useContext(SayfaDegistiBaglami);
  const sayfa = sayfaParcasi(useLocation().pathname);
  const onceki = useRef(sayfa);
  useEffect(() => {
    if (onceki.current === sayfa) return;
    onceki.current = sayfa;
    sayfaDegisti?.();
  }, [sayfa, sayfaDegisti]);
  return null;
}
