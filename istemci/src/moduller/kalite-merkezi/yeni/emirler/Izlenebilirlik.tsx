import { Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { trd, YOK } from '../bicim.ts';
import type { EkranOzellikleri, KmGorunum } from '../sekmeler.ts';
import type { KmVerisi } from '../veri.ts';
import { emirBaglari, izlenebilirlik, type IzSatiri } from './hesap.ts';

export const durumTonu = (d?: string) => (d === 'Kapalı' ? 'tamam' : 'bilgi');
const sonucTonu = (s?: string) => (s === 'Kabul' || s === 'Kapalı' ? 'tamam' : s === 'Ret' || s === 'Açık' ? 'hata' : 'uyari');
const IZ_GORUNUMU: Record<IzSatiri['kol'], KmGorunum> = { lot: 'lot-kabul', insp: 'muayeneler', ncr: 'uygunsuzluklar' };
const SUTUNLAR: Sutun<IzSatiri>[] = [
  { anahtar: 'tarih', baslik: 'Tarih', hucre: (r) => trd(r.tarih), kirilmaz: true },
  { anahtar: 'no', baslik: 'Kayıt', hucre: (r) => r.no ?? '', mono: true },
  { anahtar: 'tur', baslik: 'Tür', hucre: (r) => r.tur },
  { anahtar: 'durum', baslik: 'Sonuç / durum', hucre: (r) => <Rozet ton={sonucTonu(r.durum)}>{r.durum || YOK}</Rozet> },
  { anahtar: 'ayrinti', baslik: 'Ayrıntı', hucre: (r) => r.ayrinti },
];

// Numaraya bağlı lot, muayene ve uygunsuzluk kayıtları.
export function Izlenebilirlik({ veri, no, git, bosMesaj }: { veri: KmVerisi; no: string | undefined; git: EkranOzellikleri['git']; bosMesaj: string }) {
  return (
    <>
      <h3 className="tc-km2-bolum">İzlenebilirlik</h3>
      <Tablo
        etiket="İzlenebilirlik" satirlar={izlenebilirlik(emirBaglari(veri, no))} sutunlar={SUTUNLAR} satirAnahtari={(r) => `${r.kol}:${r.kimlik}`}
        satirSec={(r) => { git(IZ_GORUNUMU[r.kol], { ac: r.kimlik }); }} bosMesaj={bosMesaj}
      />
    </>
  );
}
