import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Seslendirici } from './ses.ts';
import { bas, bildirimiKapat, dokun, dosyaKoy, enterBas, goster, gozdenCikti, hedefAdi, hedefiBul, hepsiTuttuMu, panoMetni, sec, sonucYeri, yapistir, yaz, type YaziAlani } from './surucu.ts';
import { KART_MS, TUS_MS, TUTMA_MS, adimSuresi, okumaSuresi, type Adim, type Beklenti, type GosterimTanimi, type Hedef } from './tanim.ts';

export const HIZLAR = [1, 1.5, 0.75] as const;
export type Hal = 'hazirlik' | 'kart' | 'adim' | 'bitti' | 'hata';
export interface Yer { bolum: number; adim: number }

const ACILIS_SINIRI_MS = 30_000;
const HEDEF_SINIRI_MS = 6_000;
const YOKLAMA_MS = 40;
const BASIS_MS = 140;
const ARA_DOKUNUS_MS = 420;
// Okuma payının bu kadarı dokunuştan önce, kalanı ekran değiştikten sonradır.
const ONCE_PAYI = 0.78;
const SONRA_MS = 500;

class Birakildi extends Error {}
const uyu = (ms: number) => new Promise<void>((bitti) => { setTimeout(bitti, ms); });

export interface Oynatma {
  yer: Yer; hal: Hal; oynuyor: boolean; hiz: number; oran: number;
  // Çerçevenin kuruluş sırası: değişince çerçeve sıfırdan açılır.
  tur: number;
  // İmlecin durumu: kaçıncı dokunuş, basılı mı.
  imlec: { dokunus: number; tutuyor: boolean };
  hedef: RefObject<HTMLElement | null>;
  // Bölüm hep başındaki hazır hâliyle açılır; ortasındaki adıma, aradaki adımlar hızlıca yapılarak gelinir.
  git: (bolum: number, adim: number) => void;
  oynatDurdur: () => void;
  duraklat: () => void;
  hizDegistir: () => void;
}

export function useOynatma(tanim: GosterimTanimi, ilkBolum: number, cerceve: RefObject<HTMLIFrameElement | null>, ses: Seslendirici): Oynatma {
  const [yer, yerYaz] = useState<Yer>({ bolum: ilkBolum, adim: 0 });
  const [hal, halYaz] = useState<Hal>('hazirlik');
  const [oynuyor, oynuyorYaz] = useState(true);
  const [hizSirasi, hizSirasiYaz] = useState(0);
  const hiz = HIZLAR[hizSirasi] ?? 1;
  const [oran, oranYaz] = useState(0);
  const [tur, turYaz] = useState(0);
  const [imlec, imlecYaz] = useState({ dokunus: 0, tutuyor: false });
  const hedef = useRef<HTMLElement | null>(null);
  const canli = useRef({ kosu: 0, oynuyor: true, hiz: 1 as number });
  canli.current.oynuyor = oynuyor;
  canli.current.hiz = hiz;

  const oynat = useCallback(async (hb: number, ha: number) => {
    canli.current.kosu += 1;
    const kosu = canli.current.kosu;
    const surdur = () => { if (canli.current.kosu !== kosu) throw new Birakildi(); };
    // Duraklatılınca süre durur; hız kalan süreye işler.
    const bekle = async (ms: number, ilerle?: (gecen: number) => void) => {
      let gecen = 0, son = performance.now();
      while (gecen < ms || !canli.current.oynuyor) {
        await uyu(YOKLAMA_MS);
        surdur();
        const simdi = performance.now();
        if (canli.current.oynuyor) gecen += (simdi - son) * canli.current.hiz;
        son = simdi;
        ilerle?.(gecen);
      }
    };
    const olsun = async (kosul: () => boolean, sinir: number, ne: string) => {
      const son = performance.now() + sinir;
      while (!kosul()) {
        if (performance.now() > son) throw new Error(ne);
        await uyu(YOKLAMA_MS);
        surdur();
      }
    };
    // Okunan cümle bitmeden ekrana dokunulmaz, adım geçmez.
    const sozBitsin = async () => { while (ses.okuyor()) { await uyu(YOKLAMA_MS); surdur(); } };
    const belgesi = (): Document | null => {
      const c = cerceve.current;
      return c?.dataset['tur'] === String(kosu) ? c.contentDocument : null;
    };
    const tuttu = (l: readonly Beklenti[]) => { const b = belgesi(); return b?.body != null && hepsiTuttuMu(b, l); };
    // Işık boş yerde kalmasın: Enter'dan sonra kutu gözden çıktıysa eklenen kaydı gösterir.
    const sonucaBak = (l: readonly Beklenti[]) => {
      const b = belgesi();
      if (b !== null && hedef.current !== null && gozdenCikti(hedef.current)) hedef.current = sonucYeri(b, l) ?? hedef.current;
    };
    // Beklenen hâl geç gelirse (yavaş cihaz) dokunuşun açtığı bildirim bu arada hedefin üstünde durmasın. Bildirimin kendisi bekleniyorsa kapatılmaz.
    const sonucuBekle = async ({ sonuc }: Extract<Adim, { sonuc: unknown }>, ne: string, ara?: () => void) => {
      const bildirimBeklenir = sonuc.some((x) => 'secici' in x && x.secici.includes('.tc-bildirim'));
      await olsun(() => {
        ara?.();
        if (tuttu(sonuc)) return true;
        if (!bildirimBeklenir && hedef.current !== null) bildirimiKapat(hedef.current);
        return false;
      }, HEDEF_SINIRI_MS, ne);
    };
    // Kısa süre kilitli duran tuş (aria-disabled) beklenir: dokunuş boşa gitmesin.
    const bul = async (h: Hedef, basilacak: boolean, yoksa?: Hedef): Promise<HTMLElement> => {
      let e: HTMLElement | undefined;
      let sayi = 0;
      await olsun(() => {
        const b = belgesi();
        const asil = b === null ? [] : hedefiBul(b, h);
        const l = b !== null && yoksa !== undefined && asil.length === 0 ? hedefiBul(b, yoksa) : asil;
        sayi = l.length;
        e = l[0];
        return sayi === 1 && !(basilacak && e?.getAttribute('aria-disabled') === 'true');
      }, HEDEF_SINIRI_MS, 'hedef').catch((x: unknown) => {
        if (x instanceof Birakildi) throw x;
        throw new Error(`"${hedefAdi(h)}" ${sayi > 1 ? `tek değil (${String(sayi)})` : 'bulunamadı ya da kilitli'}`);
      });
      if (e === undefined) throw new Error(`"${hedefAdi(h)}" yok`);
      goster(e);
      return e;
    };
    const yap = async (a: Adim, hizli: boolean) => {
      if (a.eylem === undefined) return;
      if (a.eylem === 'yaz') {
        const e = await bul(a.hedef, true) as YaziAlani;
        hedef.current = e;
        imlecYaz((x) => ({ ...x, dokunus: x.dokunus + 1 }));
        if (hizli) yaz(e, a.deger);
        else for (let n = 0; n <= a.deger.length; n += 1) { yaz(e, a.deger.slice(0, n)); await bekle(TUS_MS); }
        if (a.enter === true) {
          if (!hizli) await bekle(ARA_DOKUNUS_MS);
          enterBas(e);
        }
        await sonucuBekle(a, 'yazıdan sonra ekran beklenen hâle gelmedi', () => { if (a.enter === true) sonucaBak(a.sonuc); });
        return;
      }
      if (a.eylem === 'sec' || a.eylem === 'dosya' || a.eylem === 'yapistir') {
        const e = await bul(a.hedef, true);
        hedef.current = e;
        imlecYaz((x) => ({ ...x, dokunus: x.dokunus + 1 }));
        if (!hizli) await uyu(BASIS_MS);
        surdur();
        if (a.eylem === 'sec') sec(e as HTMLElement as HTMLSelectElement, a.deger);
        else if (a.eylem === 'dosya') dosyaKoy(e, a.deger);
        else yapistir(e, panoMetni(a.satirlar));
        await sonucuBekle(a, 'seçimden sonra ekran beklenen hâle gelmedi');
        return;
      }
      const pencere = a.hedef.pencere;
      const belge = belgesi();
      const once = belge !== null && hedefiBul(belge, a.hedef).length === 0 ? a.yoksa : undefined;
      const hedefler: Hedef[] = [
        ...(once === undefined ? [] : [once]),
        ...Array.from({ length: a.kez ?? 1 }, () => a.hedef),
        ...(a.sonraki ?? []).map((dugme): Hedef => ({ dugme, tam: true, ...(pencere === undefined ? {} : { pencere }) })),
      ];
      for (const [i, h] of hedefler.entries()) {
        const e = await bul(h, true);
        hedef.current = e;
        if (!hizli && i > 0) await bekle(ARA_DOKUNUS_MS);
        if (a.eylem === 'tut') {
          imlecYaz((x) => ({ ...x, tutuyor: true }));
          bas(e, true);
          await uyu(TUTMA_MS);
          bas(e, false);
          imlecYaz((x) => ({ ...x, tutuyor: false }));
        } else {
          imlecYaz((x) => ({ ...x, dokunus: x.dokunus + 1 }));
          if (!hizli) await uyu(BASIS_MS);
          surdur();
          dokun(e);
        }
        await uyu(YOKLAMA_MS);
        surdur();
      }
      // Açılan menü seçimden sonra açık kalıyorsa kapatılır: sonraki adımın yerini örtmesin.
      const menu = once === undefined ? undefined : hedefiBul(belge ?? document, once)[0];
      if (menu?.getAttribute('aria-expanded') === 'true') { dokun(menu); await uyu(YOKLAMA_MS); surdur(); }
      const { ardindan } = a;
      if (ardindan !== undefined) {
        const araya = () => { const b = belgesi(); return b !== null && hedefiBul(b, ardindan).length === 1; };
        await olsun(() => tuttu(a.sonuc) || araya(), HEDEF_SINIRI_MS, 'dokunuştan sonra ekran beklenen hâle gelmedi');
        if (!tuttu(a.sonuc)) {
          const e = await bul(ardindan, true);
          hedef.current = e;
          if (!hizli) await bekle(ARA_DOKUNUS_MS);
          imlecYaz((x) => ({ ...x, dokunus: x.dokunus + 1 }));
          dokun(e);
        }
      }
      await sonucuBekle(a, 'dokunuştan sonra ekran beklenen hâle gelmedi');
    };

    hedef.current = null;
    ses.cumle(null);
    halYaz('hazirlik');
    yerYaz({ bolum: hb, adim: ha });
    oranYaz(0);
    turYaz(kosu);
    try {
      await olsun(() => tuttu(tanim.hazir), ACILIS_SINIRI_MS, 'örnek ekran açılmadı');
      for (let b = hb; b < tanim.bolumler.length; b += 1) {
        const bolum = tanim.bolumler[b];
        if (bolum === undefined) break;
        for (const [a, adim] of bolum.adimlar.entries()) {
          if (b === hb && a < ha) { await yap(adim, true); continue; }
          yerYaz({ bolum: b, adim: a });
          oranYaz(0);
          if (a === 0) {
            hedef.current = null;
            halYaz('kart');
            await bekle(KART_MS);
          }
          const yeri = await bul(adim.hedef, false, 'yoksa' in adim ? adim.yoksa : undefined);
          hedef.current = yeri;
          halYaz('adim');
          ses.cumle(adim.metin);
          const okuma = okumaSuresi(adim), tam = adimSuresi(adim);
          await bekle(okuma * ONCE_PAYI, (g) => {
            oranYaz(Math.min(ONCE_PAYI, g / tam));
            // Önceki dokunuşla açılan yer yumuşak kayarak hedefi ekrandan çıkarabilir, geç gelen bildirim üstünü örtebilir.
            goster(yeri);
          });
          await sozBitsin();
          await yap(adim, false);
          await bekle(adim.eylem === undefined ? okuma * (1 - ONCE_PAYI) : SONRA_MS, () => {
            if (hedef.current === null) return;
            if (adim.eylem === 'yaz' && adim.enter === true) sonucaBak(adim.sonuc);
            bildirimiKapat(hedef.current);
          });
          await sozBitsin();
          oranYaz(1);
        }
        await olsun(() => tuttu(bolum.son), HEDEF_SINIRI_MS, 'bölüm sonunda ekran beklenen hâlde değil');
      }
      hedef.current = null;
      ses.cumle(null);
      halYaz('bitti');
    } catch (h) {
      if (h instanceof Birakildi) return;
      hedef.current = null;
      ses.cumle(null);
      console.error(`Gösterim durdu (${tanim.ad}): ${h instanceof Error ? h.message : String(h)}`);
      halYaz('hata');
    }
  }, [tanim, cerceve, ses]);

  useEffect(() => {
    void oynat(ilkBolum, 0);
    const c = canli.current;
    return () => { c.kosu += 1; };
  }, [ilkBolum, oynat]);

  useEffect(() => { ses.akis(oynuyor, hiz); }, [ses, oynuyor, hiz]);

  const git = useCallback((bolum: number, adim: number) => {
    oynuyorYaz(true);
    void oynat(bolum, adim);
  }, [oynat]);
  const oynatDurdur = useCallback(() => {
    if (hal === 'bitti' || hal === 'hata') git(0, 0);
    else oynuyorYaz((o) => !o);
  }, [git, hal]);
  return {
    yer, hal, oynuyor, hiz, oran, tur, imlec, hedef, git, oynatDurdur,
    duraklat: useCallback(() => { oynuyorYaz(false); }, []),
    hizDegistir: useCallback(() => { hizSirasiYaz((h) => (h + 1) % HIZLAR.length); }, []),
  };
}
