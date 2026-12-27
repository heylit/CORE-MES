import { useMemo, useState } from 'react';
import { DurumKutusu, kayitIziSutunu, kisaParca, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { EkipFormu } from './EkipFormu.tsx';
import { kisaListe } from './kisaListe.tsx';
import { ekipSatirlari, type EkipSatiri } from './kisiSatirlari.ts';
import { ModulTablosu, useAdresSuzgeci, type TabloCipi } from './ModulTablosu.tsx';
import type { TesisVerisi } from './tesisVerisi.ts';

const durumu = (r: EkipSatiri) => (r.e.aktif ? 'Aktif' : 'Pasif');
const SUTUNLAR: Sutun<EkipSatiri>[] = [
  { anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true, sabit: 'sol', hucre: (r) => r.e.kod },
  { anahtar: 'ad', baslik: 'Ekip', hucre: (r) => r.e.ad },
  { anahtar: 'istasyon', baslik: 'İstasyon', hucre: (r) => r.istasyon },
  { anahtar: 'uye', baslik: 'Üye', hizala: 'sag', mono: true, hucre: (r) => r.e.uyeSayisi },
  { anahtar: 'uyeler', baslik: 'Üyeler', csv: (r) => (r.uyeler === null ? 'Alınamadı' : r.uyeler.join(', ')), hucre: (r) => (r.uyeler === null ? 'Alınamadı' : kisaListe(r.uyeler, 3)) },
  kayitIziSutunu<EkipSatiri>((r) => r.e.iz),
  { anahtar: 'durum', baslik: 'Durum', csv: durumu, hucre: (r) => <Rozet ton={r.e.aktif ? 'tamam' : 'pasif'}>{durumu(r)}</Rozet> },
];

export function Ekipler({ v, yazabilir }: { v: TesisVerisi; yazabilir: boolean }) {
  const [acik, acikYaz] = useState<number | 'yeni' | null>(null);
  const [suzgec, suzgecYaz] = useAdresSuzgeci();
  const satirlar = useMemo(() => ekipSatirlari(v), [v]);
  if (v.ekipler === null) return <DurumKutusu durum="hata" mesaj="Ekipler alınamadı." yenile={v.yenile} />;
  const cip = (deger: string, baslik: string, uyar: (r: EkipSatiri) => boolean): TabloCipi<EkipSatiri> => ({ deger, baslik, uyar, sayi: satirlar.filter(uyar).length });
  const kayit = acik === 'yeni' ? null : satirlar.find((r) => r.e.id === acik)?.e;
  return (
    <>
      <ModulTablosu<EkipSatiri>
        ad="Ekipler" anahtar="istasyonlar-ekip" satirlar={satirlar} sutunlar={SUTUNLAR} satirAnahtari={(r) => `ekip:${String(r.e.id)}`} yerTutucu="Ekip, istasyon, üye"
        cip={suzgec} cipDegistir={suzgecYaz} bosMesaj="Ekip yok."
        cipler={[cip('', 'Aktif', (r) => r.e.aktif), cip('istasyonsuz', 'İstasyonu yok', (r) => r.e.aktif && r.e.istasyonId === null), cip('pasif', 'Pasif', (r) => !r.e.aktif)]}
        satirSec={yazabilir ? (r) => { acikYaz(r.e.id); } : undefined} yeni={yazabilir ? { metin: 'Ekip', ac: () => { acikYaz('yeni'); } } : undefined}
        kisa={(r, s) => ({ baslik: kisaParca(r.e.ad, 'ad'), rozet: s('durum'), alt: [s('kod'), s('istasyon')], satirlar: [[kisaParca(`${String(r.e.uyeSayisi)} üye`, 'uye')], [s('uyeler')]] })}
      />
      {kayit !== undefined && <EkipFormu key={acik} kayit={kayit} kapat={() => { acikYaz(null); }} />}
    </>
  );
}
