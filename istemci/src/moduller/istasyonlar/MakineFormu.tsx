import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  BaglantiTuru, IstasyonlarCevabi, SurumluMakine, MakineGovdesi,
} from '#paylasilan/sozlesme/istasyonlar.ts';
import { Girdi, IsaretKutusu, OnayPenceresi, Secim } from '../../ortak/arayuz/index.ts';
import { KayitBolumleri } from '../../ortak/rota/kayit-bolumleri.tsx';
import { api } from '../../ortak/veri/api.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BAGLANTI_SECENEKLERI } from './etiketler.ts';
import { KayitPenceresi } from './KayitPenceresi.tsx';
import { KisiPaneli } from './KisiPaneli.tsx';
import { MakineDurumuPaneli } from './MakineDurumuPaneli.tsx';
import { UretimKaynagiAlani } from './UretimKaynagiAlani.tsx';
import { useKayitIslemleri } from './kayitIslemleri.ts';

export function MakineFormu({ kayit, kapat }: { kayit: SurumluMakine | null; kapat: () => void }) {
  const [kod, kodYaz] = useState(kayit?.kod ?? '');
  const [ad, adYaz] = useState(kayit?.ad ?? '');
  const [tur, turYaz] = useState(kayit?.tur ?? '');
  const [markaModel, markaModelYaz] = useState(kayit?.markaModel ?? '');
  const [seriNo, seriNoYaz] = useState(kayit?.seriNo ?? '');
  const [istasyonId, istasyonIdYaz] = useState(kayit?.istasyonId === null || kayit === null ? '' : String(kayit.istasyonId));
  const [baglantiTuru, baglantiTuruYaz] = useState<BaglantiTuru | ''>(kayit?.baglantiTuru ?? '');
  const [baglantiAdresi, baglantiAdresiYaz] = useState(kayit?.baglantiAdresi ?? '');
  const [aktif, aktifYaz] = useState(kayit?.aktif ?? true);
  const [silOnayi, silOnayiYaz] = useState(false);
  const { kaydet, sil, hata, mesgul } = useKayitIslemleri('/makineler', kapat);
  const istasyonlar = useQuery({
    queryKey: anahtarlar.istasyonlar,
    queryFn: () => api.get<IstasyonlarCevabi>('/istasyonlar?pasifler=true'),
  });
  const istasyonu = (istasyonlar.data?.istasyonlar ?? []).find((i) => i.id === kayit?.istasyonId);
  const istasyonKaynagi = istasyonu === undefined ? null : { kaynak: istasyonu.sayimKaynagi ?? 'terminal', elle: istasyonu.elleGiris ?? true };
  const secenekler = (istasyonlar.data?.istasyonlar ?? []).map((i) => ({
    deger: String(i.id),
    baslik: `${i.kod} - ${i.ad}${i.aktif ? '' : ' (pasif)'}`,
  }));
  const govde: MakineGovdesi = {
    kod, ad, tur, markaModel, seriNo, aktif, baglantiAdresi,
    istasyonId: istasyonId === '' ? null : Number(istasyonId),
    baglantiTuru: baglantiTuru === '' ? null : baglantiTuru,
  };

  return (
    <>
      <KayitPenceresi
        baslik={kayit ? 'Makine düzenle' : 'Yeni makine'}
        kapat={kapat}
        kaydet={() => kaydet.mutate({ kayit, govde })}
        sil={kayit ? () => silOnayiYaz(true) : undefined}
        mesgul={mesgul}
        hata={hata}
        ek={kayit ? (
          <>
            <MakineDurumuPaneli makineId={kayit.id} /><KisiPaneli tur="makine" hedefId={kayit.id} />
            {/* Form istasyona bağlanır: "Tezgâh" alanı istasyondan seçilir ve dolu gelir. */}
            {istasyonu !== undefined && <KayitBolumleri sayfadaKal baglam={{ tur: 'istasyon', id: istasyonu.id, ad: `${istasyonu.kod} ${istasyonu.ad}`.slice(0, 200) }} />}
          </>
        ) : undefined}
      >
        <Girdi etiket="Kod" value={kod} onChange={(o) => kodYaz(o.target.value)} required maxLength={24} ipucu="Büyük harfe çevrilir." />
        <Girdi etiket="Ad" value={ad} onChange={(o) => adYaz(o.target.value)} required />
        <Girdi etiket="Tür" value={tur} onChange={(o) => turYaz(o.target.value)} />
        <Girdi etiket="Marka / model" value={markaModel} onChange={(o) => markaModelYaz(o.target.value)} />
        <Girdi etiket="Seri no" value={seriNo} onChange={(o) => seriNoYaz(o.target.value)} />
        {kayit && kayit.istasyonId !== null && (
          <UretimKaynagiAlani istasyonId={kayit.istasyonId} makineId={kayit.id} kod={kayit.kod}
            kaynak={kayit.uretimKaynagi ?? null} elle={kayit.uretimElle ?? null} istasyonKaynagi={istasyonKaynagi} />
        )}
        <Secim
          etiket="İstasyon"
          bosSecenek="İstasyonsuz"
          secenekler={secenekler}
          value={istasyonId}
          onChange={(o) => istasyonIdYaz(o.target.value)}
        />
        <Secim
          etiket="Bağlantı türü"
          bosSecenek="Yok"
          secenekler={BAGLANTI_SECENEKLERI}
          value={baglantiTuru}
          onChange={(o) => {
            const yeni = o.target.value as BaglantiTuru | '';
            baglantiTuruYaz(yeni);
            if (yeni === '') baglantiAdresiYaz('');
          }}
        />
        <Girdi
          etiket="Bağlantı adresi"
          value={baglantiAdresi}
          onChange={(o) => baglantiAdresiYaz(o.target.value)}
          disabled={baglantiTuru === ''}
          ipucu="Yalnız bağlantı türü seçiliyken girilir."
        />
        <IsaretKutusu etiket="Aktif" checked={aktif} onChange={(o) => aktifYaz(o.target.checked)} />
        {kayit && <div className="tc-form-tam"><GecmisDugmesi kayitlar={[{ tablo: 'makine', anahtar: { id: kayit.id } }]} /></div>}
      </KayitPenceresi>
      <OnayPenceresi
        acik={silOnayi}
        baslik="Makine silinsin mi?"
        onayMetni="Sil"
        tehlikeli
        yukleniyor={sil.isPending}
        vazgec={() => silOnayiYaz(false)}
        onayla={() => { silOnayiYaz(false); if (kayit) sil.mutate(kayit.id); }}
      >
        <p>Makine kaydı kalıcı olarak silinir. Kullanılan makineyi silmek yerine pasife alın.</p>
      </OnayPenceresi>
    </>
  );
}

