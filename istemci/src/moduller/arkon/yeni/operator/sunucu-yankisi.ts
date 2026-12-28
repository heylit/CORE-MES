import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ArkonDeposu } from '../veri/depo.ts';
import { flushSync } from 'react-dom';
import {
  baslatmaGeriAlma, baslatmaGeriUygula, durumEsitle, durumEsitleme, durumGeriAlma, geriAlinacakIs, gorunenHal, kayitHali, SAYIM_YENIDEN_YAZILDI_OLAYI, sayimGeriAlma,
  sayimGeriUygula, type SayimGeriAlma,
} from '../../../../../../arkon/web/src/data/biten-is.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { bip } from '../cekirdek/ses.ts';
import { useEsCihaz, useKayittanSonra, uzakHal } from './es-cihaz.ts';
import type { useTerminalKurallari } from '../../../uretim-emirleri/disari.ts';
import { useTerminalStokunuYenile } from '../../baglanti.ts';
import type { Is } from './tipler.ts';
import type { CanliEkran, Pencereler, SonBaslatma, Yaz } from './operator-ortak.ts';

interface SunucuYankisiGirdisi {
  depo: ArkonDeposu;
  pv: boolean;
  MACHINE: string;
  islerHam: Is[];
  islerYaz: (f: (l: Is[]) => Is[]) => void;
  islerRef: MutableRefObject<Is[]>;
  halOncesi: MutableRefObject<Map<string, string>>;
  ovYaz: Yaz<Pencereler | null>;
  bitenEmirYaz: Yaz<number | null>;
  retSoyleRef: MutableRefObject<(ileti: string, msg: string | undefined, iyimserKalksin: boolean, bekledi: boolean) => void>;
  kurallariYenile: ReturnType<typeof useTerminalKurallari>['refetch'];
  live: MutableRefObject<CanliEkran>;
  kuyruktanAcilan: MutableRefObject<Set<string>>;
  sonBaslatma: MutableRefObject<SonBaslatma | null>;
  durdurulanaDon: (anahtar: string) => void;
  bekleyenKayit: MutableRefObject<Map<string, { t: ReturnType<typeof setTimeout>; yap: () => void }>>;
  yazilanSonuc: MutableRefObject<Set<string>>;
  kayitIzi: MutableRefObject<Map<string, string>>;
  izOf: (x: Is) => string;
  sonucYazRef: MutableRefObject<(x: Is | undefined, ping?: string) => void>;
  autoRef: MutableRefObject<{ state: boolean; cnt: boolean }>;
}

// Sunucunun reddi ve öteki cihazın yazdığı değişiklik ekrana uygulanır; ikisi de yeni kayıt doğurmaz.
export function useSunucuYankisi({
  depo, pv, MACHINE, islerHam, islerYaz, islerRef, halOncesi, ovYaz, bitenEmirYaz, retSoyleRef, kurallariYenile, live, kuyruktanAcilan, sonBaslatma, durdurulanaDon,
  bekleyenKayit, yazilanSonuc, kayitIzi, izOf, sonucYazRef, autoRef,
}: SunucuYankisiGirdisi) {
  /* sunucu sayımı ya da başlatmayı reddetti: sayı ya da durum geri döner, ret metni gösterilir; geri alma yeni kayıt yazmaz */
  useEffect(() => {
    const f = (e: Event) => {
      const detay = (e as CustomEvent<{ msg?: string; bekledi?: boolean }>).detail;
      const bekledi = detay?.bekledi === true;
      const olay = durumGeriAlma(detay);
      const hedef = olay ? islerRef.current.find((x) => geriAlinacakIs(x, { ...olay, alan: 'good', fark: 0 })) : undefined;
      // Reddedilen bitirmede iş bitmedi: "tamamlandı" ekranı kapanır. Operatör sıradaki işe geçmişse sonuç belgesi de eski hâline yazılır;
      // yoksa öteki terminaller işi bitmiş görür.
      const bitmedi = (state: string): string | null => {
        if (olay?.state !== 'done' || state === 'done') return null;
        const a = live.current.o;
        if (hedef && (!a || siraAnahtari(a) !== siraAnahtari(hedef))) { sonucYazRef.current({ ...hedef, state: state as Is['state'] }, 'result'); return `İş bitmedi · ${hedef.no} · `; }
        ovYaz((v) => (v === 'done' ? null : v));
        bitenEmirYaz(null);
        return 'İş bitmedi · ';
      };
      // Listeden başlatma bu iş için başkasını durdurduysa ret ikisini birlikte söyler ve duran iş ekrana gelir.
      const baslamadi = (geriAlinan: Parameters<typeof geriAlinacakIs>[1]): string | null => {
        const s = sonBaslatma.current;
        const is = s === null ? undefined : islerRef.current.find((x) => siraAnahtari(x) === s.is);
        if (!s || !is || s.durdurulan.length === 0 || !geriAlinacakIs(is, geriAlinan)) return null;
        sonBaslatma.current = null;
        if (live.current.o && siraAnahtari(live.current.o) === s.is) durdurulanaDon(s.durdurulan[0]!.anahtar);
        return `${s.durdurulan.map((x) => x.no).join(', ')} durduruldu, ${s.no} başlamadı · `;
      };
      // TMI işin hâlini bildirdiyse ekran ona eşitlenir (tek kaynak TMI). Yoksa başlatma geri alınır.
      const es = durumEsitleme(detay);
      if (es) {
        const a = live.current.o;
        if (a && gorunenHal(a) !== es.state && geriAlinacakIs(a, { ...es, pkgId: es.pkgId ?? null, alan: 'good', fark: 0 })) autoRef.current.state = true;
        const ikisi = es.state === 'queued' || es.state === 'setup' ? baslamadi({ ...es, pkgId: es.pkgId ?? null, alan: 'good', fark: 0 }) : null;
        islerYaz((l) => durumEsitle(l, es));
        void kurallariYenile();
        bip('nok'); retSoyleRef.current(`${ikisi ?? bitmedi(es.state) ?? 'CORE kabul etmedi · '}${detay?.msg || ''}`, detay?.msg, true, bekledi);
        return;
      }
      const b = baslatmaGeriAlma(detay);
      if (b) {
        // Başlatma yazılmadı: iş geri döner; geri dönüş yeni durum kaydı yazmaz (TMI'de değişen bir şey yok).
        const a = live.current.o;
        if (a && a.state === 'running' && geriAlinacakIs(a, { ...b, alan: 'good', fark: 0 })) autoRef.current.state = true;
        const ikisi = baslamadi({ ...b, alan: 'good', fark: 0 });
        islerYaz((l) => baslatmaGeriUygula(l, b));
        // 4697 D2: ayar terminal açıkken Durdur'a çekildiyse sonraki Başlat pencereyi açsın.
        void kurallariYenile();
        bip('nok'); retSoyleRef.current(`${ikisi ?? 'İş başlamadı · '}${detay?.msg || 'CORE kabul etmedi'}`, detay?.msg, true, bekledi);
        return;
      }
      if (olay) {
        const once = (hedef && halOncesi.current.get(siraAnahtari(hedef))) ?? 'paused';
        if (hedef && kayitHali(hedef) === olay.state && once !== olay.state) {
          if (live.current.o && siraAnahtari(live.current.o) === siraAnahtari(hedef)) autoRef.current.state = true;
          islerYaz((l) => durumEsitle(l, { orderNo: olay.orderNo, pkgId: olay.pkgId, state: once }));
        }
        bip('nok'); retSoyleRef.current(`${bitmedi(once) ?? 'CORE kabul etmedi · '}${detay?.msg || ''}`, detay?.msg, true, bekledi);
        return;
      }
      const g = sayimGeriAlma(detay);
      if (!g) return;
      sayimiEkranaUygula(g);
      bip('nok'); retSoyleRef.current(`Sayım işlenmedi, sayı geri alındı · ${detay?.msg || ''}`, detay?.msg, false, bekledi);
    };
    window.addEventListener('arkon-rejected', f);
    return () => window.removeEventListener('arkon-rejected', f);
  }, []);
  // Ekrandaki adede sunucunun kararını uygular; açık işin sayacı bu yüzden değişirse yeni sayım kaydı yazılmaz.
  function sayimiEkranaUygula(g: SayimGeriAlma): void {
    const a = live.current.o;
    if (a && geriAlinacakIs(a, g) && Math.max(0, a[g.alan] + g.fark) !== a[g.alan]) autoRef.current.cnt = true;
    islerYaz((l) => sayimGeriUygula(l, g));
  }
  // Öteki cihazın saydığı adet ve değiştirdiği durum: sunucuda zaten kayıtlıdır, bu ekrandan yeni kayıt ve sonuç yazımı doğurmaz.
  const [, esCihazCizimi] = useState(0);
  const hamIslerRef = useRef(islerHam);
  hamIslerRef.current = islerHam;
  // Sayılmış parçası ayrılan işler: sonuç belgesi, sunucunun düşürdüğü sayı okunduktan sonra yazılır; bekleyen değişiklikler de o okumaya eklenir.
  const okumaBekleyen = useRef(new Map<string, ((x: Is) => Partial<Is>)[]>());
  // Ayırmadan önce başlamış okuma eski sayıyı taşır; tur değişince o okuma uygulanmaz.
  const okumaTuru = useRef(new Map<string, number>());
  const turluIz = (x: Is, id: string): string => `${String(okumaTuru.current.get(id) ?? 0)}|${izOf(x)}`;
  const okununcaYaz = useCallback((id: string, f: ((x: Is) => Partial<Is>) | null) => {
    okumaTuru.current.set(id, (okumaTuru.current.get(id) ?? 0) + 1);
    okumaBekleyen.current.set(id, [...(okumaBekleyen.current.get(id) ?? []), ...(f === null ? [] : [f])]);
  }, []);
  const isiOkut = useEsCihaz({
    depo, istasyon: MACHINE, kapali: pv,
    etkin: () => live.current.o?.pkg?.id ?? null,
    paketler: () => hamIslerRef.current.flatMap((x) => (x.pkg ? [x.pkg.id] : [])),
    kuyruktanAcilanlar: () => { const l = [...kuyruktanAcilan.current]; kuyruktanAcilan.current.clear(); return l; },
    iz: (id) => {
      const x = hamIslerRef.current.find((y) => y.pkg?.id === id);
      return !x || bekleyenKayit.current.has(id) || yazilanSonuc.current.has(id) ? null : turluIz(x, id);
    },
    uygula: (id, r, p, iz) => {
      // Önce bekleyen çizim ve onun kayıt effect'leri biter: aşağıdaki bayraklar yalnız bu değişikliğin effect'ine rastlasın.
      flushSync(() => { esCihazCizimi((n) => n + 1); });
      const x = hamIslerRef.current.find((y) => y.pkg?.id === id);
      if (!x) return true;
      if (bekleyenKayit.current.has(id) || yazilanSonuc.current.has(id) || turluIz(x, id) !== iz) return false;
      const ekler = okumaBekleyen.current.get(id);
      const okunan = (z: Is): Is => (ekler ?? []).reduce<Is>((a, f) => ({ ...a, ...f(a) }), uzakHal(z, r, p));
      const y = okunan(x);
      kayitIzi.current.set(id, izOf(y));
      autoRef.current = { state: gorunenHal(y) !== gorunenHal(x), cnt: true };
      flushSync(() => { islerYaz((l) => l.map((z) => (z.pkg?.id === id ? okunan(z) : z))); });
      autoRef.current = { state: false, cnt: false };
      if (okumaBekleyen.current.delete(id)) sonucYazRef.current(hamIslerRef.current.find((z) => z.pkg?.id === id), 'result');
      return true;
    },
  });
  const stokuYenile = useTerminalStokunuYenile();
  useKayittanSonra(depo, MACHINE, pv, stokuYenile);
  // Yeniden denenen sayım kesinleşti (3167 b): ret anında geri alınan adet ekrana döner.
  useEffect(() => {
    const f = (e: Event) => {
      const g = sayimGeriAlma((e as CustomEvent).detail);
      if (g) sayimiEkranaUygula({ ...g, fark: -g.fark });
    };
    window.addEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, f);
    return () => window.removeEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, f);
  }, []);
  return {
    sayimiEkranaUygula, okununcaYaz, isiOkut, stokuYenile,
  };
}
