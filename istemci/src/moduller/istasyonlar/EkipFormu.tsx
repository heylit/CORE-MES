import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EkipGovdesi, IstasyonlarCevabi, SurumluEkip } from '#paylasilan/sozlesme/istasyonlar.ts';
import { Girdi, IsaretKutusu, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KayitPenceresi } from './KayitPenceresi.tsx';
import { KisiPaneli } from './KisiPaneli.tsx';
import { useKayitIslemleri } from './kayitIslemleri.ts';

// Ekip silinmez, pasife alınır; pasif ekip kapasite saymaz (IK7). Üyelik kişinin toplam yüzdesine girer (IK6).
export function EkipFormu({ kayit, kapat }: { kayit: SurumluEkip | null; kapat: () => void }) {
  const [kod, kodYaz] = useState(kayit?.kod ?? '');
  const [ad, adYaz] = useState(kayit?.ad ?? '');
  const [istasyonId, istasyonIdYaz] = useState(kayit?.istasyonId == null ? '' : String(kayit.istasyonId));
  const [aktif, aktifYaz] = useState(kayit?.aktif ?? true);
  const { kaydet, hata, mesgul } = useKayitIslemleri('/ekipler', kapat);
  const istasyonlar = useQuery({ queryKey: anahtarlar.istasyonlar, queryFn: () => api.get<IstasyonlarCevabi>('/istasyonlar?pasifler=true') });
  const secenekler = (istasyonlar.data?.istasyonlar ?? [])
    .filter((i) => i.aktif || i.id === kayit?.istasyonId)
    .map((i) => ({ deger: String(i.id), baslik: `${i.kod} - ${i.ad}${i.aktif ? '' : ' (pasif)'}` }));
  const govde: EkipGovdesi = { kod, ad, aktif, istasyonId: istasyonId === '' ? null : Number(istasyonId) };

  return (
    <KayitPenceresi
      baslik={kayit ? 'Ekip düzenle' : 'Yeni ekip'}
      kapat={kapat}
      kaydet={() => kaydet.mutate({ kayit, govde })}
      mesgul={mesgul}
      hata={hata}
      ek={kayit ? <KisiPaneli tur="ekip" hedefId={kayit.id} /> : undefined}
    >
      <Girdi etiket="Kod" value={kod} onChange={(o) => kodYaz(o.target.value)} required maxLength={24} ipucu="Büyük harfe çevrilir." />
      <Girdi etiket="Ad" value={ad} onChange={(o) => adYaz(o.target.value)} required />
      <Secim
        etiket="İstasyon"
        bosSecenek="Bağlı değil"
        secenekler={secenekler}
        value={istasyonId}
        onChange={(o) => istasyonIdYaz(o.target.value)}
        ipucu="Bağlı ekibin üyeleri o istasyonun kapasitesine sayılır."
      />
      <IsaretKutusu etiket="Aktif" checked={aktif} onChange={(o) => aktifYaz(o.target.checked)} />
    </KayitPenceresi>
  );
}
