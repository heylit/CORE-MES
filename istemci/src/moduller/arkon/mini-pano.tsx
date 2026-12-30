import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ARKON_ROL_ISLEMLERI } from '#paylasilan/islemler.ts';
import type { IslerimCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { KucukDurum, SeritSayisi } from '../../ortak/arayuz/grafik/kucuk.tsx';
import type { MiniPano } from '../../ortak/rota/mini-pano.ts';
import { api } from '../../ortak/veri/api.ts';
import { sureYazisi } from './OperatorPanosu.tsx';
import { anahtarlar } from './anahtarlar.ts';
import './mini-pano.css';

type Satir = IslerimCevabi['isler'][number];
export interface CalisanIs extends Satir { makineler: string[] }

const isAnahtari = (s: Satir): string => `${String(s.emirId)}:${String(s.isEmriId)}:${s.istasyon}`;
const yeri = (i: CalisanIs): string => (i.makineler.length > 0 ? i.makineler.join(', ') : i.istasyon);

// Sunucu makine başına satır verir; sayaç operasyonundur. İki makinede çalışan iş tek satır olur, adedi iki kez okunmaz.
export function isleriBirlestir(isler: readonly Satir[]): CalisanIs[] {
  const sonuc = new Map<string, CalisanIs>();
  for (const s of isler) {
    const anahtar = isAnahtari(s);
    const onceki = sonuc.get(anahtar);
    if (onceki === undefined) sonuc.set(anahtar, { ...s, makineler: s.mc === null ? [] : [s.mc] });
    else if (s.mc !== null) onceki.makineler.push(s.mc);
  }
  return [...sonuc.values()];
}

const adet = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : n.toLocaleString('tr-TR'));
const sayac = (i: CalisanIs): string => `${adet(i.yapilan)} / ${adet(i.hedef)}`;

function useCalisanlar(): CalisanIs[] | null | undefined {
  const s = useQuery({ queryKey: [...anahtarlar.ben, 'islerim'], queryFn: () => api.get<IslerimCevabi>('/arkon/islerim') });
  return s.data === undefined ? (s.isError ? null : undefined) : isleriBirlestir(s.data.isler);
}

// Süre veri değişmese de ilerler.
const DAKIKA_MS = 60_000;
function useSimdi(): number {
  const [simdi, simdiYaz] = useState(Date.now);
  useEffect(() => {
    const zaman = window.setInterval(() => { simdiYaz(Date.now()); }, DAKIKA_MS);
    return () => { window.clearInterval(zaman); };
  }, []);
  return simdi;
}

function TerminalMiniPanosu() {
  const isler = useCalisanlar();
  const simdi = useSimdi();
  if (isler === undefined || isler === null) return <KucukDurum durum={isler} kip="widget" />;
  if (isler.length === 0) return <p className="tc-tmp-bos">Çalışan işiniz yok.</p>;
  return (
    <ul className="tc-tmp">
      {isler.map((i) => {
        const oran = i.hedef != null && i.hedef > 0 && i.yapilan != null ? Math.min(100, (i.yapilan / i.hedef) * 100) : null;
        return (
          <li key={isAnahtari(i)}>
            <Link to="/uretim-terminali">
              <b>{yeri(i)}</b>
              <b className="tc-tmp-sayac mono">{sayac(i)}</b>
              <small>{i.emirNo}{i.opNo === null ? '' : ` · OP ${String(i.opNo)}`}{i.bolunmus === true ? ' · işin toplamı' : ''}</small>
              <small className="tc-tmp-sure">{sureYazisi(Math.max(0, (simdi - Date.parse(i.giris)) / 1000))}</small>
              {oran !== null && (
                <svg className="tc-tmp-oran" aria-hidden="true" focusable="false"><rect width="100%" height="100%" /><rect width={`${String(oran)}%`} height="100%" /></svg>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// Tek işte sayacı, birden çoksa kaç iş olduğu. Yer varsa iki işin sayacı yan yana durur.
function TerminalSeridi() {
  const isler = useCalisanlar();
  if (isler === undefined || isler === null) return <KucukDurum durum={isler} kip="serit" />;
  const [tek] = isler;
  if (tek !== undefined && isler.length === 1) return <SeritSayisi deger={sayac(tek)} birim={tek.bolunmus === true ? 'toplam' : ''} />;
  const toplam = <SeritSayisi deger={String(isler.length)} birim="iş" />;
  // Sayının işin toplamı olduğunu yazacak yer iki sayaçta yoktur.
  if (isler.length !== 2 || isler.some((i) => i.bolunmus === true)) return toplam;
  return (
    <>
      <span className="tc-tmp-dar">{toplam}</span>
      <span className="tc-tmp-ikili">{isler.map((i) => <SeritSayisi key={isAnahtari(i)} deger={sayac(i)} birim={yeri(i)} />)}</span>
    </>
  );
}

// Masaüstünde yalnız makine, emir ve operasyon numarası ile sayılar durur; parça ve kişi adı yazılmaz.
export const miniPanolar: readonly MiniPano[] = [{
  anahtar: 'uretim-terminali', sira: 400, baslik: 'Üretim Terminali', simge: 'play',
  islem: 'sayfa.uretim-terminali', gerekBiri: ARKON_ROL_ISLEMLERI,
  masaustu: 'evet', ekran: TerminalMiniPanosu, serit: TerminalSeridi,
}];
