import { isValidElement, useMemo, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import type { Siralama } from '../veri/liste-durumu.ts';
import { Dugme } from './Dugme.tsx';
import { bosMu, paraBirimi, sutunaGoreSirala, type SiraDegeri } from './sira-degeri.ts';
import type { Sutun } from './Tablo.tsx';

// Hücrenin ekrandaki yazısı (rozet, bağlantı, iki satırlı ad). Metnini kendi içinde üreten bileşenin yazısı okunamaz; o sütun
// `csv` ya da `siraDegeri` verir. Girdi ve eylem düğmesi değer değildir.
function hucreYazisi(d: ReactNode): string {
  if (typeof d === 'string' || typeof d === 'number') return String(d);
  if (Array.isArray(d)) {
    // Yan yana iki öge ayrı bilgidir (tutar ve altında kalem sayısı); ayraç, baştakine göre dizilmesini sağlar.
    let yazi = '';
    let oncekiOge = false;
    for (const x of d as ReactNode[]) {
      const y = hucreYazisi(x).trim();
      if (y === '') continue;
      const oge = isValidElement(x);
      yazi += (yazi === '' ? '' : oge && oncekiOge ? ' · ' : ' ') + y;
      oncekiOge = oge;
    }
    return yazi;
  }
  if (!isValidElement<{ children?: ReactNode; className?: string; 'aria-hidden'?: unknown }>(d) || d.type === Dugme) return '';
  if (d.props['aria-hidden'] === true || d.props['aria-hidden'] === 'true' || d.props.className === 'tc-gizli-etiket') return '';
  return hucreYazisi(d.props.children);
}

export function siraHucresi<S>(s: Sutun<S>, satir: S): SiraDegeri {
  if (s.siraDegeri) return s.siraDegeri(satir);
  if (typeof s.csv === 'function') {
    const deger = s.csv(satir);
    const para = typeof deger === 'number' && !Number.isNaN(deger) ? paraBirimi(hucreYazisi(s.hucre(satir))) : null;
    return para === null ? deger : `${String(Number((deger as number).toPrecision(12))).replace('.', ',')} ${para}`;
  }
  const icerik = s.hucre(satir);
  return typeof icerik === 'number' ? icerik : hucreYazisi(icerik);
}

// Uzun ve büsbütün boş sütunda her çizimde bütün satırlar gezilmesin.
const BAKILAN_SATIR = 200;

// Sıralama düğmesi çıkan sütun: başlığı olan, eylem olmayan ve en az bir satırda değeri olan. Değeri okunamayan sütunda düğme çıkıp
// hiçbir şey yapmasa kullanıcı tabloyu bozuk sanırdı.
export function sutunSiralanir<S>(s: Sutun<S>, satirlar: readonly S[]): boolean {
  if (s.sirala === false || s.baslik === '' || s.eylem || (s.csv === false && !s.siraDegeri && s.sirala !== true)) return false;
  if (s.sirala === true) return true;
  return satirlar.slice(0, BAKILAN_SATIR).some((satir) => !bosMu(siraHucresi(s, satir)));
}

interface YerelSiralamaGirdisi<S> {
  acik: boolean;
  satirlar: readonly S[];
  butunSatirlar: readonly S[] | undefined;
  sutunlar: readonly Sutun<S>[];
  anahtar: (satir: S) => string;
  grupYolu: ((satir: S) => readonly string[]) | undefined;
  sayfalama: { sayfa: number; sayfaBoyu: number; degistir: (sayfa: number) => void } | undefined;
}

export interface YerelSiralama<S> {
  satirlar: readonly S[];
  siralama: Siralama | null;
  degistir: (s: Siralama | null) => void;
  odak: { onFocus: (o: FocusEvent) => void; onBlur: () => void };
}

const YAZILAN = 'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]';

// Ekranı sıralama vermeyen tablonun kendi sıralaması: bütün satırları tarayıcıda olan listede çalışır (tarayıcıda sayfalanan listede
// sayfa kesilmeden önce). Gruplar yerinde kalır, satırlar
// grubun içinde dizilir. Hücresine yazılırken sıra donar: yazılan satır imlecin altından kaçmasın.
export function useYerelSiralama<S>({ acik, satirlar: sayfaSatirlari, butunSatirlar, sutunlar, anahtar, grupYolu, sayfalama }: YerelSiralamaGirdisi<S>): YerelSiralama<S> {
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const [yaziliyor, yaziliyorYaz] = useState(false);
  const son = useRef<ReadonlyMap<string, number>>(new Map());
  const sutun = acik && siralama ? sutunlar.find((s) => s.anahtar === siralama.alan) : undefined;
  const sutunVar = sutun !== undefined;
  const satirlar = butunSatirlar ?? sayfaSatirlari;
  const sayfa = butunSatirlar && sayfalama ? sayfalama.sayfa : 1;
  const sayfaBoyu = butunSatirlar && sayfalama ? sayfalama.sayfaBoyu : null;
  const dizili = useMemo(() => {
    if (!sutun || !siralama) return null;
    let dizi: S[];
    if (yaziliyor && son.current.size > 0) {
      const yer = (s: S) => son.current.get(anahtar(s)) ?? Number.MAX_SAFE_INTEGER;
      dizi = [...satirlar].sort((a, b) => yer(a) - yer(b));
    } else {
      dizi = sutunaGoreSirala(satirlar, (s) => siraHucresi(sutun, s), siralama.yon);
      if (grupYolu) {
        const ad = (s: S) => grupYolu(s).join('\u001f');
        const ilk = new Map<string, number>();
        satirlar.forEach((s, i) => { if (!ilk.has(ad(s))) ilk.set(ad(s), i); });
        dizi.sort((a, b) => (ilk.get(ad(a)) ?? 0) - (ilk.get(ad(b)) ?? 0));
      }
    }
    son.current = new Map(dizi.map((s, i) => [anahtar(s), i]));
    return dizi;
  }, [satirlar, siralama, yaziliyor, sutunVar]);
  const sonuc = useMemo(
    () => (dizili === null ? sayfaSatirlari : sayfaBoyu === null ? dizili : dizili.slice((sayfa - 1) * sayfaBoyu, sayfa * sayfaBoyu)),
    [dizili, sayfaSatirlari, sayfa, sayfaBoyu],
  );
  return {
    satirlar: sonuc,
    siralama: sutunVar ? siralama : null,
    // Yeni sıranın başı görünsün diye ilk sayfaya dönülür.
    degistir: (s) => { siralamaYaz(s); if (sayfalama && sayfalama.sayfa > 1) sayfalama.degistir(1); },
    odak: {
      onFocus: (o) => { if (siralama && (o.target as Element).matches(YAZILAN)) yaziliyorYaz(true); },
      onBlur: () => { yaziliyorYaz(false); },
    },
  };
}
