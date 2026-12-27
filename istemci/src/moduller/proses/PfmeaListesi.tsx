import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ProsesPanoCevabi, ProsesPanoSatiri } from '#paylasilan/sozlesme/proses.ts';
import { DurumKutusu, Rozet, Tablo, kayitIziSutunu, type Sutun, type TabloAraci, type TabloSuzgeci } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { PFMEA_SUZGECLERI, pfmeaListeSay, pfmeaListeSuz, type PfmeaListeSuzgeci } from './pano.ts';

// Parça seçilmeden açılan PFMEA girişi (4075): veri proses panosuyla aynı uçtan gelir; satır o parçanın matrisini açar.
const SUTUNLAR: Sutun<ProsesPanoSatiri>[] = [
  {
    anahtar: 'parca', baslik: 'Parça', sabit: 'sol', csv: (s) => s.malzeme.kod,
    hucre: (s) => <span className="tc-proses-pano-parca"><b className="tc-proses-mono">{s.malzeme.kod}</b>{s.malzeme.ad !== null && <small>{s.malzeme.ad}</small>}</span>,
  },
  {
    anahtar: 'durum', baslik: 'PFMEA', kirilmaz: true, kartRozet: true,
    csv: (s) => (s.pfmea === null ? 'Başlatılmadı' : String(s.pfmea.zincir)),
    hucre: (s) => (s.pfmea === null ? <Rozet ton="pasif" gorunum="cizgi">Başlatılmadı</Rozet>
      : s.pfmea.zincir === 0 ? <Rozet ton="uyari" gorunum="cizgi">Zincir yok</Rozet>
      : `${String(s.pfmea.zincir)} zincir`),
  },
  { anahtar: 'yuksek', baslik: 'Yüksek', hizala: 'sag', mono: true, kartta: true, csv: (s) => (s.pfmea === null ? '' : s.pfmea.yuksek), hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.yuksek) },
  { anahtar: 'orta', baslik: 'Orta', hizala: 'sag', mono: true, kartta: false, csv: (s) => (s.pfmea === null ? '' : s.pfmea.orta), hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.orta) },
  { anahtar: 'dusuk', baslik: 'Düşük', hizala: 'sag', mono: true, kartta: false, csv: (s) => (s.pfmea === null ? '' : s.pfmea.dusuk), hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.dusuk) },
  {
    anahtar: 'yuksekAcik', baslik: 'Yüksek açık', hizala: 'sag', mono: true, kartta: true, csv: (s) => (s.pfmea === null ? '' : s.pfmea.yuksekAcik),
    hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.yuksekAcik > 0 ? <Rozet ton="hata">{s.pfmea.yuksekAcik}</Rozet> : 0),
  },
  {
    anahtar: 'geciken', baslik: 'Geciken aksiyon', hizala: 'sag', mono: true, kartta: true, csv: (s) => (s.pfmea === null ? '' : s.pfmea.gecikenAksiyon),
    hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.gecikenAksiyon > 0 ? <Rozet ton="hata">{s.pfmea.gecikenAksiyon}</Rozet> : 0),
  },
  {
    anahtar: 'oncelikYok', baslik: 'Önceliksiz', hizala: 'sag', mono: true, kartta: false, csv: (s) => (s.pfmea === null ? '' : s.pfmea.oncelikYok),
    hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.oncelikYok > 0 ? <Rozet ton="uyari" gorunum="cizgi">{s.pfmea.oncelikYok}</Rozet> : 0),
  },
  { anahtar: 'aksiyon', baslik: 'Açık aksiyon', hizala: 'sag', mono: true, kartta: true, csv: (s) => (s.pfmea === null ? '' : s.pfmea.acikAksiyon), hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.acikAksiyon) },
  { anahtar: 'rota', baslik: 'Rota', kirilmaz: true, kartta: false, csv: (s) => s.rotaRevizyonu ?? '', hucre: (s) => (s.rotaRevizyonu === null ? <Rozet ton="uyari" gorunum="cizgi">Yürürlükte yok</Rozet> : `Rev ${s.rotaRevizyonu}`) },
  { anahtar: 'emir', baslik: 'Açık emir', hizala: 'sag', mono: true, kartta: false, csv: (s) => s.acikEmir, hucre: (s) => s.acikEmir },
  kayitIziSutunu((s) => s.pfmeaIzi),
];

function Liste({ veri, ac }: { veri: ProsesPanoCevabi; ac: (s: ProsesPanoSatiri) => void }) {
  const [arama, aramaYaz] = useAdresAramasi();
  const [suzgec, suzgecYaz] = useState<PfmeaListeSuzgeci>('hepsi');
  const satirlar = useMemo(() => pfmeaListeSuz(veri.satirlar, suzgec, arama), [veri.satirlar, suzgec, arama]);
  const secenekler: TabloSuzgeci[] = PFMEA_SUZGECLERI.map((x) => ({ deger: x.deger, baslik: `${x.baslik} (${String(pfmeaListeSay(veri.satirlar, x.deger))})` }));
  const arac: TabloAraci<ProsesPanoSatiri> = {
    arama: { deger: arama, degistir: aramaYaz, etiket: 'Parça ara', yerTutucu: 'Parça kodu ya da adı' },
    suzgec: { etiket: 'Göster', secenekler, secili: suzgec, sec: (d) => { suzgecYaz(d as PfmeaListeSuzgeci); } },
    csv: { ad: 'pfmea-listesi' },
    gorunum: { anahtar: 'pfmea-listesi' },
  };
  return (
    <>
      <Tablo etiket="PFMEA listesi" kip="kayit" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.malzeme.no} arac={arac} satirSec={ac}
        bosMesaj={veri.satirlar.length === 0 ? 'Henüz PFMEA, NC programı ya da açık emri olan parça yok.' : 'Bu süzgece uyan parça yok.'} />
      <p className="tc-proses-not">
        Listede PFMEA'sı, NC programı ya da açık üretim emri olan parçalar vardır. Başka bir parçanın PFMEA'sını üstteki
        parça seçimiyle açabilir ya da başlatabilirsiniz.
      </p>
    </>
  );
}

export function PfmeaListesi({ ac }: { ac: (s: ProsesPanoSatiri) => void }) {
  const sorgu = useQuery({ queryKey: anahtarlar.pano(), queryFn: () => api.get<ProsesPanoCevabi>('/proses/pano') });
  return sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
    : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
    : <Liste veri={sorgu.data} ac={ac} />;
}
