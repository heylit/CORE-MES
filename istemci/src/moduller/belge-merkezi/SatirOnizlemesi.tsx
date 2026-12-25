import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BelgeSatiri, KucukResim } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { useAcilirKonum } from '../../ortak/arayuz/acilir-konum.ts';
import { kucukResimAdresi } from './KucukResim.tsx';
import { revKoduMetni } from './revizyon-kodu.ts';
import { TUR_ADI, TUR_SIMGESI } from './gosterim.ts';

// 4854: Çizim Merkezi listesinde satırın resmi ve önizlemesi. Fareyle üzerinde durunca açılır, çekilince kapanır; dokunmatikte ve
// klavyede resim düğmesi açar ve kapatır (dokunmatikte üzerine gelme yoktur). Satıra basmak belgeyi açmayı sürdürür.

// Fare listenin üstünden geçerken önizlemeler yanıp sönmesin, resimleri boşuna inmesin.
export const BEKLEME_MS = 250;

export const belgeKaresi = (b: Pick<BelgeSatiri, 'id' | 'onizleme'>): string | null =>
  (b.onizleme ? `/api/cizimler/${String(b.id)}/revizyonlar/${String(b.onizleme.revizyonId)}/onizleme/0` : null);

// Satırın küçük resmi: bağlı parçanın resmi (Malzemeler'dekiyle aynı), yoksa belgenin kendi önizlemesi.
export const satirResmi = (b: BelgeSatiri, parca: KucukResim | undefined): string | null => (parca ? kucukResimAdresi(parca) : belgeKaresi(b));

function OnizlemeIcerigi({ b, parca }: { b: BelgeSatiri; parca: KucukResim | undefined }) {
  const [bozuk, bozukYaz] = useState(false);
  const kendi = belgeKaresi(b);
  const adres = kendi ?? (parca ? kucukResimAdresi(parca) : null);
  const taslak = b.yayindakiHarf === null;
  return (
    <>
      <span className="tc-cz-on-resim">
        {adres !== null && !bozuk
          ? <img src={adres} alt={kendi === null ? `${b.ad}: parça resmi` : `${b.ad}: önizleme`} decoding="async" onError={() => { bozukYaz(true); }} />
          : <span className="tc-cz-on-yok"><Simge ad={TUR_SIMGESI[b.tur]} boyut="b" />{bozuk ? 'Önizleme okunamadı' : 'Bu belgenin önizlemesi yok'}</span>}
      </span>
      <strong className="tc-cz-on-ad">{b.ad}</strong>
      <span className="tc-cz-on-alt">
        {TUR_ADI[b.tur]} · {b.dosyaTuru.toUpperCase()} · Rev {revKoduMetni(taslak ? b.sonRevKodu : b.yayindakiRevKodu)}
        {taslak && <Rozet ton="uyari">Taslak</Rozet>}
      </span>
      {kendi === null && parca && <span className="tc-cz-on-alt">Belgenin önizlemesi yok; bağlı parçanın resmi gösteriliyor.</span>}
    </>
  );
}

// `dugme` verilirse alan düğmedir (resim hücresi); verilmezse yalnız fareyle açılır (belge adı).
export function OnizlemeAlani({ b, parca, dugme, children }: { b: BelgeSatiri; parca: KucukResim | undefined; dugme?: string; children: ReactNode }) {
  const [durum, durumYaz] = useState<'kapali' | 'uzerinde' | 'sabit'>('kapali');
  const bekleyen = useRef<ReturnType<typeof setTimeout>>(undefined);
  const acik = durum !== 'kapali';
  const { capa, katman } = useAcilirKonum<HTMLElement, HTMLDivElement>(acik);

  useEffect(() => () => { clearTimeout(bekleyen.current); }, []);
  useEffect(() => {
    if (!acik) return undefined;
    const dis = (o: Event) => { if (![capa, katman].some((r) => r.current?.contains(o.target as Node))) durumYaz('kapali'); };
    const tus = (o: KeyboardEvent) => { if (o.key === 'Escape') durumYaz('kapali'); };
    document.addEventListener('pointerdown', dis);
    document.addEventListener('keydown', tus);
    return () => { document.removeEventListener('pointerdown', dis); document.removeEventListener('keydown', tus); };
  }, [acik, capa, katman]);

  const fare = {
    onPointerEnter: (o: PointerEvent) => {
      if (o.pointerType !== 'mouse') return;
      clearTimeout(bekleyen.current);
      bekleyen.current = setTimeout(() => { durumYaz((d) => (d === 'kapali' ? 'uzerinde' : d)); }, BEKLEME_MS);
    },
    onPointerLeave: () => { clearTimeout(bekleyen.current); durumYaz((d) => (d === 'uzerinde' ? 'kapali' : d)); },
  };
  return (
    <>
      {dugme === undefined
        ? <span ref={capa} className="tc-cz-on-alan" {...fare}>{children}</span>
        : (
          <button
            ref={capa as React.RefObject<HTMLButtonElement>} type="button" className="tc-cz-on-dugme" aria-label={dugme} aria-expanded={acik} {...fare}
            onClick={(o) => { o.stopPropagation(); clearTimeout(bekleyen.current); durumYaz((d) => (d === 'sabit' ? 'kapali' : 'sabit')); }}
          >
            {children}
          </button>
        )}
      {acik && createPortal(
        // Portalın olayı React'te satıra tırmanır: sabit önizlemeye dokunmak yalnız onu kapatır, altındaki satırı ya da menüyü açmaz.
        <div
          ref={katman} className="tc-acilir-katman tc-cz-on" role="tooltip" data-sabit={durum === 'sabit' ? '' : undefined}
          onClick={(o) => { o.stopPropagation(); durumYaz('kapali'); }}
        >
          <OnizlemeIcerigi b={b} parca={parca} />
        </div>,
        document.body,
      )}
    </>
  );
}

export function ResimHucresi({ b, parca }: { b: BelgeSatiri; parca: KucukResim | undefined }) {
  const adres = satirResmi(b, parca);
  const [bozuk, bozukYaz] = useState<string | null>(null);
  return (
    <OnizlemeAlani b={b} parca={parca} dugme={`${b.ad} önizlemesi`}>
      <span className="tc-cz-kr tc-cz-kr-orta">
        {adres !== null && bozuk !== adres
          ? <img src={adres} alt="" loading="lazy" decoding="async" onError={() => { bozukYaz(adres); }} />
          : <Simge ad={TUR_SIMGESI[b.tur]} />}
        {parca?.revUyumu === false && <span className="tc-cz-kr-uyari" role="img" aria-label="Revizyon uyuşmuyor" title="Resim malzeme kartının revizyonuyla uyuşmuyor"><Simge ad="alert" /></span>}
      </span>
    </OnizlemeAlani>
  );
}
