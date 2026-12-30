import { createContext, useContext, useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { SimgeAdi } from '../../tasarim/simgeler.ts';
import type { GrafikDurumu } from './GrafikCercevesi.tsx';
import './kucuk.css';

// Grafik kartının dar yerdeki hâli (widget paneli, kart 5371): aynı kaynak, aynı veri, küçük çizim. Kipi çizen yer verir; kaynak bilmez.
// serit: yalnız bir sayı. Çerçeve, başlık ve tablo widget'ın kendisindedir.
export type GrafikKipi = 'tam' | 'widget' | 'serit';
export const GrafikKipiBaglami = createContext<GrafikKipi>('tam');

// Masaüstü penceresinde (herkesin göreceği yerde) çizilen küçük grafik elle yazılmış metni göstermez.
export const MasaustuBaglami = createContext(false);
// Masaüstü penceresinde basılan sayfa ana pencerede açılır; o da öne gelir. Hangi pencerenin geleceğini pencereyi taşıyan sayfa bilir.
export const OneGetirBaglami = createContext<() => void>(() => { window.focus(); });

export type SayiTonu = 'dikkat' | 'uyari' | 'iyi';

export function SeritSayisi({ deger, birim, ton }: { deger: string; birim: string; ton?: SayiTonu }) {
  return <span className="tc-kg-serit" data-ton={ton}><b className="mono">{deger}</b>{birim !== '' && <small>{birim}</small>}</span>;
}

export function KucukDurum({ durum, kip }: { durum: GrafikDurumu; kip: GrafikKipi }) {
  if (kip === 'serit') return <SeritSayisi deger={durum === undefined ? '…' : '—'} birim="" />;
  return <p className="tc-kg-durum">{durum === undefined ? 'Yükleniyor…' : durum === null ? 'Alınamadı' : 'Veri yok'}</p>;
}

// Oran 0-1; null ise yalnız zemin çizilir.
export function Halka({ oran, children }: { oran: number | null; children: ReactNode }) {
  return (
    <span className="tc-kg-halka">
      <svg viewBox="0 0 44 44" aria-hidden="true" focusable="false">
        <circle cx="22" cy="22" r="19" />
        {oran !== null && oran > 0 && <circle cx="22" cy="22" r="19" pathLength={100} strokeDasharray={`${String(Math.min(1, oran) * 100)} 100`} />}
      </svg>
      <b className="mono">{children}</b>
    </span>
  );
}

const EGILIM_EN = 200;
const EGILIM_BOY = 34;
// Eskiden yeniye; boş gün (null) atlanır, uydurulmaz.
export function Egilim({ seri }: { seri: readonly (number | null)[] }) {
  const kimlik = useId();
  const dolu = seri.flatMap((v, i) => (v === null ? [] : [{ v, i }]));
  if (dolu.length < 2) return null;
  const enAz = Math.min(...dolu.map((d) => d.v));
  const aralik = Math.max(...dolu.map((d) => d.v)) - enAz || 1;
  const x = (i: number) => (i / (seri.length - 1)) * EGILIM_EN;
  const nokta = dolu.map((d) => `${x(d.i).toFixed(1)},${(EGILIM_BOY - 4 - ((d.v - enAz) / aralik) * (EGILIM_BOY - 10)).toFixed(1)}`);
  const [ilk, son] = [dolu[0]?.i ?? 0, dolu.at(-1)?.i ?? 0];
  return (
    <svg className="tc-kg-egilim" viewBox={`0 0 ${String(EGILIM_EN)} ${String(EGILIM_BOY)}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs><linearGradient id={kimlik} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".32" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <polygon points={`${x(ilk).toFixed(1)},${String(EGILIM_BOY)} ${nokta.join(' ')} ${x(son).toFixed(1)},${String(EGILIM_BOY)}`} fill={`url(#${kimlik})`} />
      <polyline points={nokta.join(' ')} />
    </svg>
  );
}

export interface KucukSatir { etiket: string; kisa?: string; deger: number; yol?: string; dikkat?: true }
const dikkatli = (s: KucukSatir): true | undefined => (s.dikkat === true && s.deger > 0 ? true : undefined);

// Doğal sırası olan aralık ya da aşamalar: yan yana adımlar.
export function KucukAdimlar({ satirlar }: { satirlar: readonly KucukSatir[] }) {
  return (
    <ol className="tc-kg-adimlar">
      {satirlar.map((s) => {
        const ic = <><b className="mono">{s.deger.toLocaleString('tr-TR')}</b><small>{s.kisa ?? s.etiket}</small></>;
        return (
          <li key={s.etiket} data-dikkat={dikkatli(s)}>
            {s.yol === undefined ? <span aria-label={`${s.etiket}: ${String(s.deger)}`} role="img">{ic}</span> : <Link to={s.yol} aria-label={`${s.etiket}: ${String(s.deger)}`}>{ic}</Link>}
          </li>
        );
      })}
    </ol>
  );
}

const EN_COK_CUBUK = 5;
export function KucukCubuklar({ satirlar, bicim, tavan }: { satirlar: readonly KucukSatir[]; bicim: (n: number) => string; tavan?: number }) {
  const enBuyuk = tavan ?? Math.max(0, ...satirlar.map((s) => s.deger));
  return (
    <ul className="tc-kg-cubuklar">
      {satirlar.slice(0, EN_COK_CUBUK).map((s) => (
        <li key={s.etiket}>
          <span>{s.etiket}</span>
          <svg aria-hidden="true" focusable="false">
            <rect x="0" y="0" width="100%" height="100%" rx="4" />
            {enBuyuk > 0 && s.deger > 0 && <rect className="tc-seri-1" x="0" y="0" width={`${String(Math.min(100, (s.deger / enBuyuk) * 100))}%`} height="100%" rx="4" />}
          </svg>
          <b className="mono">{bicim(s.deger)}</b>
        </li>
      ))}
    </ul>
  );
}

// En çok dikkat isteyen adım, yoksa ilki: tek sayıya sığan özet odur.
export function AdimSayisi({ satirlar }: { satirlar: readonly KucukSatir[] }) {
  const s = satirlar.find((x) => x.dikkat === true) ?? satirlar[0];
  if (s === undefined) return null;
  return <SeritSayisi deger={s.deger.toLocaleString('tr-TR')} birim={(s.kisa ?? s.etiket).toLocaleLowerCase('tr-TR')} ton={dikkatli(s) && 'dikkat'} />;
}

export function KucukCizgi({ degerler, bicim, kip, etiket }: { degerler: readonly (number | null)[]; bicim: (n: number) => string; kip: GrafikKipi; etiket: (i: number) => string }) {
  const son = degerler.findLastIndex((v) => v !== null);
  const deger = degerler[son] ?? null;
  if (deger === null) return null;
  if (kip === 'serit') return <SeritSayisi deger={bicim(deger)} birim="" />;
  return (
    <div className="tc-kg-sayi">
      <span className="tc-kg-deger"><b className="mono">{bicim(deger)}</b><small>{etiket(son)}</small></span>
      <Egilim seri={degerler} />
    </div>
  );
}

export interface KucukMakine<T extends string> { anahtar: string; kod: string; ton: T; aciklama: string | null; ad: string; yol?: string }
export function KucukMakineler<T extends string>({ makineler, sayilar, adlar, kip }: {
  makineler: readonly KucukMakine<T>[];
  // Dikkat isteyenden başlayarak, yalnız var olan tonlar.
  sayilar: readonly { t: T; n: number }[];
  adlar: Readonly<Record<T, { ad: string; simge: SimgeAdi; durur: boolean }>>;
  kip: GrafikKipi;
}) {
  const masaustu = useContext(MasaustuBaglami);
  if (kip === 'serit') {
    const duran = sayilar.filter((s) => adlar[s.t].durur).reduce((t, s) => t + s.n, 0);
    return <SeritSayisi deger={String(duran)} birim="duran" ton={duran > 0 ? 'dikkat' : 'iyi'} />;
  }
  return (
    <div className="tc-kg-makineler">
      <svg className="tc-kg-oran" aria-hidden="true" focusable="false">
        {sayilar.map((s, i) => {
          const once = sayilar.slice(0, i).reduce((t, x) => t + x.n, 0);
          return <rect key={s.t} data-ton={s.t} x={`${String((once / makineler.length) * 100)}%`} y="0" width={`${String((s.n / makineler.length) * 100)}%`} height="100%" />;
        })}
      </svg>
      <p>{sayilar.map((s) => <span key={s.t} data-ton={s.t}><b className="mono">{s.n}</b> {adlar[s.t].ad.toLocaleLowerCase('tr-TR')}</span>)}</p>
      <ul>
        {makineler.map((m) => {
          const metin = `${m.kod}, ${adlar[m.ton].ad}${m.aciklama === null || masaustu ? '' : `, ${m.aciklama}`}`;
          return (
            <li key={m.anahtar} data-ton={m.ton}>
              {m.yol === undefined ? <span title={metin}>{m.kod}</span> : <Link to={m.yol} title={metin} aria-label={metin}>{m.kod}</Link>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
