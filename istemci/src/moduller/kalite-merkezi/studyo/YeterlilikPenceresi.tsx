import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { SinifRozeti } from './SinifRozeti.tsx';
import { DurumKutusu, Rozet, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { IsCercevesi } from './IsCercevesi.tsx';
import { sayiYaz } from './msa.ts';
import { useYeterlilik } from './veri.ts';
import { DURUMLAR, endeksMetni, yeterlilikKur, type YeterlilikSatiri } from './yeterlilik.ts';

// 3848-5 proses yeterliliği (Cp/Cpk) tablosu: salt okuma. Ölçümler emirlerde girilenlerdir; tabloda yazma yok.
const sinifRozeti = (s: YeterlilikSatiri) => (s.sinif === null ? '—' : <SinifRozeti sinif={s.sinif} />);
const durumRozeti = (s: YeterlilikSatiri) => <Rozet ton={DURUMLAR[s.durum].ton}>{DURUMLAR[s.durum].ad}</Rozet>;
const olcumSayisi = (s: YeterlilikSatiri) => `${String(s.n)}${s.kirpildi ? ' (son)' : ''} · ${String(s.emirSayisi)} emir`;

export function YeterlilikPenceresi({ acik, kapat, gomulu = false, resim }: { acik: boolean; kapat: () => void; gomulu?: boolean; resim: KmResim }) {
  const veri = useYeterlilik(resim.id);
  const e = veri.data?.esikler;
  const satirlar = veri.data ? yeterlilikKur(resim, veri.data.balonlar, veri.data.esikler) : [];

  const sutunlar: Sutun<YeterlilikSatiri>[] = [
    { anahtar: 'no', baslik: 'Karakteristik', sabit: 'sol', kartTamSatir: true, hucre: (s) => `${String(s.no)} · ${s.olcu}` },
    { anahtar: 'durum', baslik: 'Durum', hucre: durumRozeti, csv: (s) => DURUMLAR[s.durum].ad },
    { anahtar: 'ppk', baslik: 'Ppk', hizala: 'sag', kartta: true, hucre: (s) => endeksMetni(s.ppk) },
    { anahtar: 'cpk', baslik: 'Cpk', hizala: 'sag', kartta: true, hucre: (s) => endeksMetni(s.cpk) },
    { anahtar: 'pp', baslik: 'Pp', hizala: 'sag', kartta: true, hucre: (s) => endeksMetni(s.pp) },
    { anahtar: 'cp', baslik: 'Cp', hizala: 'sag', kartta: true, hucre: (s) => endeksMetni(s.cp) },
    { anahtar: 'ort', baslik: 'Ortalama', hizala: 'sag', kartta: true, hucre: (s) => sayiYaz(s.ort) },
    { anahtar: 'n', baslik: 'Ölçüm', kartta: true, hucre: olcumSayisi },
    { anahtar: 'sinif', baslik: 'Sınıf', kartta: true, hucre: sinifRozeti, csv: (s) => s.sinif ?? '' },
    { anahtar: 'tolerans', baslik: 'Tolerans', kartta: true, hucre: (s) => s.tolerans || '—' },
  ];

  return (
    <IsCercevesi gomulu={gomulu} acik={acik} kapat={kapat} baslik="Proses yeterliliği">
      <div className="km-st-cmm km-st-yt">
        <p className="km-st-soluk">
          {resim.ad}{resim.revizyon ? ` · Rev ${resim.revizyon}` : ''} · Emirlerde girilen sayısal ölçümler, balon başına son 250.
          {' '}Cp/Cpk kısa dönem (hareketli açıklık), Pp/Ppk uzun dönem (standart sapma).
          {e ? ` ${e.ppkEnAz === null ? 'Ppk eşiği tanımlı değil: değerlendirilmez.' : `Eşik: Ppk en az ${endeksMetni(e.ppkEnAz)}.`}${e.enAzOlcum === null ? '' : ` En az ${String(e.enAzOlcum)} ölçüm.`}` : ''}
        </p>
        {veri.isError ? <DurumKutusu durum="hata" hata={veri.error} yenile={() => { void veri.refetch(); }} />
          : veri.isPending ? <DurumKutusu durum="yukleniyor" />
            : <Tablo etiket="Proses yeterliliği" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.no} bosMesaj="Resimde balon yok."
              arac={{ csv: { ad: `yeterlilik-${String(resim.id)}`, satirlar } }} />}
      </div>
    </IsCercevesi>
  );
}
