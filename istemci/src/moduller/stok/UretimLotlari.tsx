import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { UretimLotlariCevabi, UretimLotuSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Dugme, Kart, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../ortak/arayuz/Tablo.tsx';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { SayfaBasi, useIslem } from './ortak.tsx';
import { UretimLotuBirlestirPenceresi, UretimLotuSoyu } from './UretimLotuBirlestir.tsx';
import { UretimLotuBolPenceresi } from './UretimLotuBol.tsx';
import './stok.css';
import './uretim-lotu.css';

// 4620 D1: Stok Merkezi > Üretim lotları. İskelet: lotun doğarken donan künyesi; operasyon, kalite, yer ve atlanan adımlar (D7),
// sonraki dilimde. Bölme (D5b) satırdaki Böl ile, birleştirme (D6) seçilen satırların toplu eylemiyle, ikisi de yalnız depo işlemiyle;
// satır açılınca lotun soyu. Lot hazırlıkta doğar (madde 11); ayar kapalıyken var olan lotlar yine listelenir.
const YOK = '—';
const SUTUNLAR: readonly Sutun<UretimLotuSatiri>[] = [
  { anahtar: 'lot', baslik: 'Üretim lotu', mono: true, sabit: 'sol', kirilmaz: true, hucre: (l) => l.lotNo },
  // Durum lot no'nun hemen yanında: geniş ekranda tablo yana kayar ve sağdaki İşlem sütunu sabittir, sonda kalan rozet onun altında kalıyordu.
  { anahtar: 'durum', baslik: 'Durum', kartta: true, kartRozet: true, kirilmaz: true, hucre: (l) => (l.durum === 'iptal' ? <Rozet ton="pasif">İptal</Rozet>
    : l.durum === 'birlesti' ? <Rozet ton="pasif">Birleşti</Rozet>
    : l.kaliteLotu !== null ? <Rozet ton={KALITE_ROZETI[l.kaliteLotu].ton}>{KALITE_ROZETI[l.kaliteLotu].metin}</Rozet> : <Rozet ton="tamam">Açık</Rozet>) },
  { anahtar: 'malzeme', baslik: 'Malzeme', kirilmaz: true, kartta: true, hucre: (l) => l.malzemeAd ?? YOK },
  { anahtar: 'emir', baslik: 'Üretim emri', mono: true, kartta: true, hucre: (l) => l.emirNo ?? YOK },
  { anahtar: 'rev', baslik: 'MM rev', mono: true, hucre: (l) => l.mamulRevizyonu ?? YOK },
  { anahtar: 'kaynak', baslik: 'Malzeme lotu', mono: true, hucre: (l) => l.kaynakLotNo ?? YOK },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', mono: true, kartta: true, hucre: (l) => (l.adet === null ? YOK : l.adet) },
];
// 4620 D5d: kalite eki lotları. -K kararsızken Kalitede, kararla Kapandı; -H Hurda; -W Rework (öteki lotlar gibi bölünür).
const KALITE_ROZETI: Record<NonNullable<UretimLotuSatiri['kaliteLotu']>, { ton: RozetTonu; metin: string }> = {
  kalitede: { ton: 'uyari', metin: 'Kalitede' }, kapandi: { ton: 'pasif', metin: 'Kapandı' }, hurda: { ton: 'hata', metin: 'Hurda' }, rework: { ton: 'bilgi', metin: 'Rework' },
};
const bolunurMu = (l: UretimLotuSatiri): boolean => l.durum === 'acik' && (l.kaliteLotu === null || l.kaliteLotu === 'rework');

export function UretimLotlari() {
  const q = useQuery({ queryKey: anahtarlar.liste('uretim-lotlari', {}), queryFn: () => api.get<UretimLotlariCevabi>('/stok/uretim-lotlari') });
  const v = q.data;
  const depocu = useIslem('stok.transfer');
  const [bolunen, setBolunen] = useState<number | null>(null);
  const [birlesen, setBirlesen] = useState<readonly number[] | null>(null);
  const topluEylemler: readonly TopluEylem<UretimLotuSatiri>[] = [
    { anahtar: 'birlestir', baslik: 'Seçilenleri birleştir', simge: 'layers', ton: 'birincil', yap: (s) => setBirlesen(s.map((l) => l.id)) },
  ];
  const sutunlar: readonly Sutun<UretimLotuSatiri>[] = depocu ? [...SUTUNLAR, {
    anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false,
    hucre: (l) => (bolunurMu(l) ? <Dugme simge="layers" aria-label={`${l.lotNo} lotunu böl`} onClick={() => setBolunen(l.id)}>Böl</Dugme> : null),
  }] : SUTUNLAR;
  return (
    <section className="tc-stok tc-ulot">
      <SayfaBasi baslik="Üretim lotları" alt="Hazırlıkta doğan lotlar: refakat kartı lot sürdükçe aynı kalır; bölünen ve birleşen lot yeni kart alır." />
      {v !== undefined && !v.akisAcik && (
        <p className="tc-stok-bilgi" role="status">Üretim lotu akışı kapalı: depo hazırlığı bugünkü gibi çalışır. Açmak için Sistem Ayarları &gt; Modül ayarları &gt; Stok.</p>
      )}
      <Kart baslik="Üretim lotları" simge="layers">
        {v === undefined
          ? <DurumKutusu durum={q.isError ? 'hata' : 'yukleniyor'} hata={q.error} yenile={() => void q.refetch()} />
          : (
            <>
              <Tablo etiket="Üretim lotları" kip="kayit" sutunlar={sutunlar} satirlar={v.lotlar} satirAnahtari={(l) => l.id} bosMesaj="Henüz üretim lotu yok"
                ayrinti={(l) => <UretimLotuSoyu lotId={l.id} />}
                {...(depocu ? { toplu: { eylemler: topluEylemler } } : {})} />
              {v.sinirda && <p className="tc-stok-not">En yeni lotlar gösteriliyor.</p>}
            </>
          )}
      </Kart>
      {bolunen !== null && <UretimLotuBolPenceresi lotId={bolunen} kapat={() => setBolunen(null)} />}
      {birlesen !== null && <UretimLotuBirlestirPenceresi lotIdler={birlesen} kapat={() => setBirlesen(null)} />}
    </section>
  );
}
