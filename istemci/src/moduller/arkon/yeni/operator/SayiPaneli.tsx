import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sayacGosterimi } from '../../../../../../arkon/web/src/data/sayac-halkasi.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { useSimdi } from '../veri/baglam.ts';
import type { CevrimOlcer } from './Parcalar.tsx';
import { hedefiSifirMi } from './kurallar.ts';
import type { Is } from './tipler.ts';
import './sayi-paneli.css';

// 4052 a: üretim terminalinin sayacı halka değil sayı panelidir. Büyük sayı, hedef, ilerleme çubuğu ve tek satır alt bilgi; halkanın
// içine sığmayan yazı sorunu (dar ekranda kesilen hedef, genişte tüp adları) kalkar. Sayılar ve hesap kadranla aynıdır (sayacGosterimi).
// Altındaki dört kutu (Elde, Gelecek, Üretilen, Teslim edilecek) eşit sütundadır, tam adıyla; Operator'da SayiKutulari ile çizilir.

// Çevrim şeridi: halkadaki dönen ışığın yerine çubuğun altında soldan dolan ince çizgi; bir dolum = planlı çevrim süresi, yalnız iş
// çalışırken ilerler, süre aşılınca uyarı rengine döner.
function CevrimSeridi({ is, cevrim }: { is: Is; cevrim: CevrimOlcer }) {
  useSimdi(500);
  if (!(is.cycle > 0)) return null;
  const e = cevrim.gecen();
  const gec = is.state === 'running' && e > is.cycle * 1000 * 1.08;
  return <CevrimDolgusu key={`${is.no}:${cevrim.sayac()}`} is={is} gecen={e} gec={gec} />;
}
function CevrimDolgusu({ is, gecen, gec }: { is: Is; gecen: number; gec: boolean }) {
  const [baslangic] = useState(() => -(gecen / 1000));
  const ayarla = (el: HTMLElement | null) => {
    el?.style.setProperty('--tc-ay1-cevrim-sure', `${is.cycle}s`);
    el?.style.setProperty('--tc-ay1-cevrim-baslangic', `${baslangic}s`);
    el?.style.setProperty('--tc-ay1-cevrim-adim', String(Math.max(1, Math.round(is.cycle * 2))));
  };
  return <span className="tc-sp-cevrim" aria-hidden="true"><i ref={ayarla} data-gec={gec || undefined} /></span>;
}

// bildirimYeri: yüzen bildirimin yeri (4749); panelin alt kenarı, büyük sayının altı. Çubuk ve yüzde örtülür, düğme örtülmez.
// ust: kartın sağ üst köşesinde etiketle aynı satırda kısa bilgi (4637 vardiya hedefi); kartı uzatmaz.
export function SayiPaneli({ is, etiket, birim, duzelt, cevrim, hatali, ust = null, bildirimYeri }: {
  is: Is; etiket: string; birim: string; duzelt: (() => void) | null; cevrim: CevrimOlcer; hatali?: number | null; ust?: ReactNode; bildirimYeri?: (el: HTMLElement | null) => void;
}) {
  const yan = hatali === undefined ? { etiket: 'Hurda', adet: is.scrap as number | null } : { etiket: 'Hatalı', adet: hatali };
  const { iyi, hurda, hedef, kalan } = sayacGosterimi({ ...is, scrap: yan.adet ?? 0 });
  const [sira, siraYaz] = useState(0);
  const onceki = useRef(is.good);
  useEffect(() => { if (onceki.current !== is.good) { onceki.current = is.good; siraYaz((x) => x + 1); } }, [is.good]);
  const yuzde = Math.floor(iyi * 100);
  const govde: ReactNode = (
    <>
      <span className="tc-sp-etiket">{etiket}</span>
      <span className="tc-sp-satir">
        <span key={sira} className={sira ? 'tc-sp-sayi tc-ay1-zipla' : 'tc-sp-sayi'}>{sayi(is.good)}</span>
        <span className="tc-sp-hedef">/ {hedef === null ? '—' : sayi(hedef)} {birim}</span>
      </span>
    </>
  );
  return (
    <div className="tc-sp" data-calisiyor={is.state === 'running' || undefined}>
      {ust}
      {duzelt
        ? <button type="button" className="tc-sp-govde" onClick={duzelt} title="Dokun: sayıyı düzelt" aria-label={`${etiket} ${sayi(is.good)}, sayıyı düzelt`}>{govde}</button>
        : <div className="tc-sp-govde">{govde}</div>}
      {/* Hedefsiz işte ilerleme yoktur: değeri olmayan ölçer (meter) yerine süs çubuğu çizilir. */}
      <span className="tc-sp-cubuk" {...(hedef === null ? { 'aria-hidden': true } : { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': yuzde, 'aria-label': `${etiket} ilerlemesi` })}>
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
          <rect className="tc-sp-iyi" x="0" y="0" width={iyi * 100} height="10" />
          {yan.adet ? <rect className="tc-sp-hurda" x={iyi * 100} y="0" width={Math.max(1, hurda * 100)} height="10" /> : null}
        </svg>
      </span>
      <CevrimSeridi is={is} cevrim={cevrim} />
      <span className="tc-sp-alt">
        <span className="tc-sp-yuzde" data-bos={hedefiSifirMi(is) ? '' : undefined}>{hedefiSifirMi(is) ? 'Önceki adımdan sağlam parça gelmedi' : kalan === null ? '—' : `%${String(yuzde)} · ${sayi(kalan)} kaldı`}</span>
        {/* Sayı okunmadıysa "—" (sıfır uydurulmaz); telefonda nötr renkte, nedeni ipucunda (4294 Arayüz b1). */}
        <span className="tc-sp-yan" data-bos={yan.adet === null ? '' : undefined} title={yan.adet === null ? `${yan.etiket} sayısı okunamadı` : undefined}>{yan.etiket}<b>{yan.adet === null ? '—' : sayi(yan.adet)}</b></span>
      </span>
      {bildirimYeri ? <div className="tc-ay1-yuzen-yuva" ref={bildirimYeri} /> : null}
    </div>
  );
}
