import { useEffect, useRef, useState } from 'react';
import { Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { iki, rozetTonu, sayiMetni, YOK } from '../bicim.ts';
import type { Seri } from '../spc.ts';
import type { KmVerisi } from '../veri.ts';
import { AnalizAyrintisi } from './AnalizAyrintisi.tsx';
import { eskiAnaliz } from './hesap.ts';
import './spc.css';

const tolerans = (x: Seri) => `${sayiMetni(x.nom)} −${sayiMetni(x.nom - x.lo)} / +${sayiMetni(x.hi - x.nom)}`;

const ESKI_SUTUNLARI: readonly Sutun<Seri>[] = [
  { anahtar: 'ad', baslik: 'Ölçü', hucre: (x) => <b>{x.ad}</b> },
  { anahtar: 'pn', baslik: 'Parça', hucre: (x) => <>{x.pn}<span className="tc-km2-iki">{x.pa}</span></> },
  { anahtar: 'tol', baslik: 'Tolerans', hucre: tolerans },
  { anahtar: 'n', baslik: 'n', hucre: (x) => x.n, hizala: 'sag' },
  { anahtar: 'ort', baslik: 'Ortalama', hucre: (x) => sayiMetni(x.ort), hizala: 'sag', mono: true },
  { anahtar: 'cpk', baslik: 'Cpk', hucre: (x) => <b>{iki(x.cpk)}</b>, hizala: 'sag', mono: true },
  { anahtar: 'kontrol', baslik: 'Kontrol', hucre: (x) => (x.n < 2 ? YOK : x.kontrolde ? <Rozet ton="tamam">Kontrol altında</Rozet> : <Rozet ton="hata">Kontrol dışı</Rozet>) },
  { anahtar: 'yetenek', baslik: 'Yetenek', hucre: (x) => <Rozet ton={rozetTonu(x.durum.ton)}>{x.durum.metin}</Rozet> },
];

// Muayene formundan ve elle girilmiş seriler salt okunur eski kayıttır, hesaba karışmaz.
export function EskiSeriler({ veri, seri }: { veri: KmVerisi; seri: readonly Seri[] }) {
  const [sec, secYaz] = useState<{ k: string } | null>(null);
  const ayrinti = useRef<HTMLDivElement>(null);
  useEffect(() => { if (sec !== null) ayrinti.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [sec]);
  if (seri.length === 0) return null;
  const s = seri.find((x) => x.k === sec?.k);
  return (
    <section aria-label="Eski kayıt">
      <h2 className="tc-km2-bolum">Eski kayıt</h2>
      <p className="tc-km2-kucuk">Muayene formundan ve elle girilmiş seriler; salt okunur, yukarıdaki hesaba girmez.</p>
      <Tablo etiket="Eski ölçüm serileri" satirlar={seri} sutunlar={ESKI_SUTUNLARI} satirAnahtari={(x) => x.k} satirTuru={(x) => (x.k === sec?.k ? 'secili' : undefined)} satirSec={(x) => { secYaz({ k: x.k }); }} />
      <div ref={ayrinti} className="tc-km2-hedef">{s && <AnalizAyrintisi veri={veri} a={eskiAnaliz(s, sayiMetni(s.nom))} kaynak="Eski kayıt" />}</div>
    </section>
  );
}
