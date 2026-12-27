import { Kart, Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { kisaTarih, tl, YOK } from '../bicim.ts';
import { NEDEN_YOK, type IptalSatiri } from './kurallar.ts';

const SUTUNLAR: readonly Sutun<IptalSatiri>[] = [
  { anahtar: 'tarih', baslik: 'Belge tarihi', kirilmaz: true, hucre: (x) => kisaTarih(x.tarih), siraDegeri: (x) => x.tarih },
  { anahtar: 'cari', baslik: 'Cari', hucre: (x) => x.cari ?? YOK },
  { anahtar: 'no', baslik: 'Fatura no', mono: true, kirilmaz: true, hucre: (x) => x.no ?? YOK },
  { anahtar: 'tur', baslik: 'Tür', hucre: (x) => <Rozet ton="pasif">{x.tur}</Rozet>, siraDegeri: (x) => x.tur },
  { anahtar: 'neden', baslik: 'İptal nedeni', kartTamSatir: true, hucre: (x) => (x.neden === null ? <span className="tc-fk-not">{NEDEN_YOK}</span> : <span className="tc-fk-neden">{x.neden}</span>), siraDegeri: (x) => x.neden },
  { anahtar: 'tutar', baslik: 'Tutar (KDV dahil)', hizala: 'sag', mono: true, kirilmaz: true, hucre: (x) => `${x.yon === 'gider' ? '−' : '+'}${tl(x.tutar)}`, siraDegeri: (x) => (x.yon === 'gider' ? -x.tutar : x.tutar) },
];

// İptal edilen kayıtlar yalnız okunur: iptal geri alınmaz, satır düzeltme penceresi açmaz.
export function IptalEdilenler({ satirlar }: { satirlar: readonly IptalSatiri[] }) {
  return (
    <Kart>
      <Tablo etiket="İptal edilen kayıtlar" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(x) => x.id} bosMesaj="İptal edilen kayıt yok." />
    </Kart>
  );
}
