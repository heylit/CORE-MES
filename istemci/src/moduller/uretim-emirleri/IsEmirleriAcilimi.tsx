import { useQuery } from '@tanstack/react-query';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { IS_EMRI_DURUMU, isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { DurumKutusu, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './is-emirleri-acilimi.css';

type IsEmri = AdimliEmirCevabi['emir']['isEmirleri'][number];

// 4549: liste satırı açılınca emrin iş emirleri; numara SmartES'e gidenle aynıdır. Veri satır açılınca okunur (liste hızlı kalır).
export function IsEmirleriAcilimi({ emirId, emirNo }: { emirId: number; emirNo: string }) {
  const d = useQuery({ queryKey: anahtarlar.adimli(emirId), queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${String(emirId)}`) });
  if (d.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (d.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(d.error, 'İş emirleri alınamadı.')} />;
  const sutunlar: Sutun<IsEmri>[] = [
    { anahtar: 'no', baslik: 'İş emri no', mono: true, kirilmaz: true, hucre: (i) => isEmriNumarasi(emirNo, i.opNo) },
    { anahtar: 'op', baslik: 'Op', mono: true, hizala: 'sag', kartta: true, hucre: (i) => i.opNo },
    { anahtar: 'operasyon', baslik: 'Operasyon', kartta: true, hucre: (i) => `${i.tip.kod} ${i.ad}` },
    { anahtar: 'kaynak', baslik: 'Makine / kişi', kartta: true, hucre: (i) => i.kaynak?.ad ?? null },
    { anahtar: 'istasyon', baslik: 'İstasyon', kartta: true, hucre: (i) => i.istasyon?.ad ?? null },
    { anahtar: 'durum', baslik: 'Durum', hucre: (i) => <Rozet ton={IS_EMRI_DURUMU[i.durum].ton}>{IS_EMRI_DURUMU[i.durum].etiket}</Rozet> },
  ];
  return (
    <div className="tc-ie-acilim">
      <Tablo etiket={`${emirNo} iş emirleri`} kip="kayit" sutunlar={sutunlar} satirlar={d.data.emir.isEmirleri} satirAnahtari={(i) => i.id}
        bosMesaj="Bu emrin iş emri yok." />
    </div>
  );
}
