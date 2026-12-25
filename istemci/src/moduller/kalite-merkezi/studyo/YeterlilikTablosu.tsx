import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { DurumKutusu, Rozet, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { sayiYaz } from './msa.ts';
import { SinifRozeti } from './SinifRozeti.tsx';
import { useYeterlilik } from './veri.ts';
import { DURUMLAR, endeksMetni, yeterlilikKur, type YeterlilikSatiri } from './yeterlilik.ts';

// Ölçüm sayısı eşiğin altındayken endeks yazılmaz: az ölçümden çıkan sayı karar verdirir gibi okunur.
const endeks = (s: YeterlilikSatiri, v: number | null): string => endeksMetni(s.durum === 'veri-az' ? null : v);

const SUTUNLAR: readonly Sutun<YeterlilikSatiri>[] = [
  { anahtar: 'no', baslik: 'Karakteristik', sabit: 'sol', kartTamSatir: true, hucre: (s) => `${String(s.no)} · ${s.olcu}` },
  { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton={DURUMLAR[s.durum].ton}>{DURUMLAR[s.durum].ad}</Rozet>, csv: (s) => DURUMLAR[s.durum].ad },
  { anahtar: 'ppk', baslik: 'Ppk', hizala: 'sag', kartta: true, hucre: (s) => endeks(s, s.ppk) },
  { anahtar: 'cpk', baslik: 'Cpk', hizala: 'sag', kartta: true, hucre: (s) => endeks(s, s.cpk) },
  { anahtar: 'pp', baslik: 'Pp', hizala: 'sag', kartta: true, hucre: (s) => endeks(s, s.pp) },
  { anahtar: 'cp', baslik: 'Cp', hizala: 'sag', kartta: true, hucre: (s) => endeks(s, s.cp) },
  { anahtar: 'ort', baslik: 'Ortalama', hizala: 'sag', kartta: true, hucre: (s) => sayiYaz(s.ort) },
  { anahtar: 'n', baslik: 'Ölçüm', kartta: true, hucre: (s) => `${String(s.n)}${s.kirpildi ? ' (son)' : ''} · ${String(s.emirSayisi)} emir` },
  { anahtar: 'sinif', baslik: 'Sınıf', kartta: true, hucre: (s) => (s.sinif === null ? '—' : <SinifRozeti sinif={s.sinif} />), csv: (s) => s.sinif ?? '' },
  { anahtar: 'tolerans', baslik: 'Tolerans', kartta: true, hucre: (s) => s.tolerans || '—' },
];

// 3848-5 proses yeterliliği (Cp/Cpk) tablosu: salt okuma. Resim ve modeller penceresi ile Ölçüm analizi aynı tabloyu gösterir.
export function YeterlilikTablosu({ resim, satirSec, secili = null }: { resim: KmResim; satirSec?: (s: YeterlilikSatiri) => void; secili?: number | null }) {
  const veri = useYeterlilik(resim.id);
  const e = veri.data?.esikler;
  const satirlar = veri.data ? yeterlilikKur(resim, veri.data.balonlar, veri.data.esikler) : [];
  return (
    <>
      <p className="km-st-soluk">
        {resim.ad}{resim.revizyon ? ` · Rev ${resim.revizyon}` : ''} · Emirlerde girilen sayısal ölçümler, balon başına son 250.
        {' '}Cp/Cpk kısa dönem (hareketli açıklık), Pp/Ppk uzun dönem (standart sapma).
        {e ? ` ${e.ppkEnAz === null ? 'Ppk eşiği tanımlı değil: değerlendirilmez.' : `Eşik: Ppk en az ${endeksMetni(e.ppkEnAz)}.`}${e.enAzOlcum === null ? '' : ` En az ${String(e.enAzOlcum)} ölçüm.`}` : ''}
      </p>
      {veri.isError ? <DurumKutusu durum="hata" hata={veri.error} yenile={() => { void veri.refetch(); }} />
        : veri.isPending ? <DurumKutusu durum="yukleniyor" />
          : <Tablo etiket="Proses yeterliliği" kip="kayit" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.no} bosMesaj="Resimde balon yok."
            {...(satirSec ? { satirSec } : {})} satirTuru={(s) => (s.no === secili ? 'secili' : undefined)} arac={{ csv: { ad: `yeterlilik-${String(resim.id)}`, satirlar } }} />}
    </>
  );
}
