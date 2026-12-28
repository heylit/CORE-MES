import type { MalzemeMiktari } from '#paylasilan/sozlesme/stok.ts';
import { STOK_GRUBU } from '../stok-gruplari.ts';
import { birimliMiktar, STOK_METNI, StokMiktari, type StokMiktarlari } from '../stok-miktari.tsx';
import './elde.css';

export const ELDE_BASLIGI = 'Elde';
export const BOSTA_BASLIGI = 'Boşta';
export const DEPODA_BASLIGI = 'Depoda';
export const ELDE_TANIMI = 'Elde: Stok ekranındaki toplam, nerede olursa olsun. Boşta: Stok ekranındaki serbest eksi açık işlere ayrılan (fasondakine yapılan ayırma dahil); istasyondaki uygun miktarı da sayar, fasondakini, yoldakini, kalite bekleyeni ve hurdayı saymaz. Yalnız depodakini görmek için Depoda sütununu açın.';

type Elde = NonNullable<MalzemeMiktari['elde']>;
// Miktarlar numeric metindir; çıkarma son basamakta kaymasın.
const bostaki = (e: Elde): number => Math.round((Number(e.serbest) - Number(e.ayrilan)) * 1e6) / 1e6;

// Toplam sıfırken bir yer eksi, öteki artı olabilir; o hâl "stok yok" değildir, eksi bakiye gizlenmez.
const stoksuz = (e: Elde): boolean => Number(e.toplam) === 0 && e.gruplar.length === 0;

export interface DokumSatiri { ad: string; miktar: string }
// Yerler toplanınca eldeki miktarı verir; ayrılan ve boşta onların içinden hesaplanır, aynı listeye girerse toplam tutmaz.
export interface EldeDokumu { yerler: DokumSatiri[]; hesap: DokumSatiri[] }
// Hepsi depoda ve boştaysa söylenecek bir şey yoktur, null döner.
export function eldeDokumu(s: MalzemeMiktari | undefined): EldeDokumu | null {
  const e = s?.elde;
  if (!s || !e || stoksuz(e)) return null;
  if (Number(e.ayrilan) === 0 && e.gruplar.every((g) => g.grup === 'kullanilabilir')) return null;
  const n = bostaki(e);
  return {
    yerler: e.gruplar.map((g) => ({ ad: STOK_GRUBU[g.grup].ad, miktar: birimliMiktar(g.miktar, s.birim) })),
    hesap: [
      ...(Number(e.ayrilan) > 0 ? [{ ad: 'Açık işlere ayrılan', miktar: birimliMiktar(e.ayrilan, s.birim) }] : []),
      n < 0 && Number(e.ayrilan) > 0
        ? { ad: 'Ayrılan serbestten fazla', miktar: birimliMiktar(String(-n), s.birim) }
        : { ad: BOSTA_BASLIGI, miktar: n > 0 ? birimliMiktar(String(n), s.birim) : 'yok' },
    ],
  };
}
function dokumMetni(s: MalzemeMiktari): string | undefined {
  const d = eldeDokumu(s);
  return d ? [d.yerler, d.hesap].map((l) => l.map((x) => `${x.ad}: ${x.miktar}`).join('\n')).join('\n\n') : undefined;
}

function BostaMetni({ e, birim }: { e: Elde; birim: string | null }) {
  const n = bostaki(e);
  return n > 0 ? <>{birimliMiktar(String(n), birim)}</> : <span className="tc-elde-yok">yok</span>;
}

// Yan özette ve telefonda ikinci sütun yoktur, boştaki miktar aynı satırda adıyla yazılır. Telefon kartında sütun başlığı da olmadığı için
// eldeki miktar adıyla yazılır; hepsi boştaysa ikinci kez yazılmaz.
export function EldeMiktari({ stok, no, yer = 'tablo' }: { stok: StokMiktarlari; no: number; yer?: 'tablo' | 'ozet' | 'telefon' }) {
  const s = stok.miktar(no);
  const e = s?.elde;
  if (stok.durum !== 'hazir' || !s || !e) return <StokMiktari stok={stok} no={no} />;
  const toplam = Number(e.toplam);
  if (stoksuz(e)) return <span className="tc-stokm-yok">{STOK_METNI.yok}</span>;
  return (
    <span className="tc-elde" title={dokumMetni(s)}>
      {yer === 'telefon' && <span>{ELDE_BASLIGI}</span>}
      <b data-eksi={toplam < 0 ? '' : undefined}>{birimliMiktar(e.toplam, s.birim)}</b>
      {(yer === 'ozet' || (yer === 'telefon' && bostaki(e) !== toplam)) && <span>boşta <BostaMetni e={e} birim={s.birim} /></span>}
    </span>
  );
}

export function BostaMiktari({ stok, no }: { stok: StokMiktarlari; no: number }) {
  const s = stok.miktar(no);
  const e = s?.elde;
  if (stok.durum !== 'hazir' || !s || !e || stoksuz(e)) return <span className="tc-stokm-soluk">–</span>;
  return <span className="tc-elde" title={dokumMetni(s)}><BostaMetni e={e} birim={s.birim} /></span>;
}
