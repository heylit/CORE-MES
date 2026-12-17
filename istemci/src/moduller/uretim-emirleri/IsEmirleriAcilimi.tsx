import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { IS_EMRI_DURUMU, isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { DurumKutusu, Dugme, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { IsEmriKaynaklari } from './IsEmriKaynaklari.tsx';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './is-emirleri-acilimi.css';

type IsEmri = AdimliEmirCevabi['emir']['isEmirleri'][number];

// 4549: liste satırı açılınca emrin iş emirleri; numara SmartES'e gidenle aynıdır. Veri satır açılınca okunur (liste hızlı kalır).
export function IsEmirleriAcilimi({ emirId, emirNo }: { emirId: number; emirNo: string }) {
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const duzenler = islemler.includes('uretim-emirleri.duzenle');
  const [acik, setAcik] = useState<number | null>(null);
  const d = useQuery({ queryKey: anahtarlar.adimli(emirId), queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${String(emirId)}`) });
  if (d.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (d.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(d.error, 'İş emirleri alınamadı.')} />;
  const sutunlar: Sutun<IsEmri>[] = [
    { anahtar: 'no', baslik: 'İş emri no', mono: true, kirilmaz: true, hucre: (i) => isEmriNumarasi(emirNo, i.opNo) },
    { anahtar: 'op', baslik: 'Op', mono: true, hizala: 'sag', kartta: true, hucre: (i) => i.opNo },
    { anahtar: 'operasyon', baslik: 'Operasyon', kartta: true, hucre: (i) => `${i.tip.kod} ${i.ad}` },
    { anahtar: 'kaynak', baslik: 'Makine / kişi', kartta: true, hucre: (i) => (i.kaynak === null ? null : (
      <span className="tc-ie-kaynaklar">
        <span>{i.kaynak.ad}</span>
        {i.adaylar.length > 0 && <Rozet ton="bilgi">+{i.adaylar.length}</Rozet>}
        {duzenler && (i.durum === 'bekliyor' || i.durum === 'calisiyor') && i.fason === null && (
          <Dugme simge="edit" className="tc-ie-kaynak-dugme" onClick={() => { setAcik(i.id); }}
            aria-label={`${isEmriNumarasi(emirNo, i.opNo)} makineleri`} title="Makineleri değiştir" />
        )}
      </span>
    )) },
    { anahtar: 'istasyon', baslik: 'İstasyon', kartta: true, hucre: (i) => i.istasyon?.ad ?? null },
    { anahtar: 'durum', baslik: 'Durum', hucre: (i) => <Rozet ton={IS_EMRI_DURUMU[i.durum].ton}>{IS_EMRI_DURUMU[i.durum].etiket}</Rozet> },
  ];
  const secili = d.data.emir.isEmirleri.find((i) => i.id === acik);
  return (
    <div className="tc-ie-acilim">
      <Tablo etiket={`${emirNo} iş emirleri`} kip="kayit" sutunlar={sutunlar} satirlar={d.data.emir.isEmirleri} satirAnahtari={(i) => i.id}
        bosMesaj="Bu emrin iş emri yok." />
      {secili !== undefined && <IsEmriKaynaklari emir={d.data.emir} isEmri={secili} emirNo={emirNo} kapat={() => { setAcik(null); }} />}
    </div>
  );
}
