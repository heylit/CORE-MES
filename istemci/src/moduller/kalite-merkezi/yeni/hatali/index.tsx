import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DurumKutusu, Dugme, Rozet, SayfaBasligi, Tablo, useIzgaraListesi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { YOK, zamanKisa } from '../bicim.ts';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import type { KmHataliBekleyenCevabi, KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { hataliKaydinEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { EtiketSimgesi } from '../karar-etiketi.tsx';
import { HataliFormu } from './HataliFormu.tsx';
import { HATALI_ANAHTARI, HATALI_KARARLI_ANAHTARI, HATALI_KOKU, KARAR_ADI, KARAR_TONU, kararBekler, makineMetni, onerildiMi } from './ortak.ts';
import { yerCumlesi, yerMetni } from './yer.ts';
import { ReworkGonderYuvasi } from '../../../../ortak/arayuz/rework-gonder-yuvasi.tsx';
import '../giris/giris.css';

const YOKLAMA_MS = 15_000;
// Sayı buradan gelmez: bekleyenler ayrı uçtadır ve yalnız karar verebilen kişide okunur.
export const HataliParcalarSayaci: KmSayaci = null;
const iki = (ust: string, alt: string | null, mono = false) => (
  <span className="tc-km-gkk-hucre"><b className={mono ? 'tc-km-gkk-mono' : undefined}>{ust}</b>{alt ? <small className={mono ? 'tc-km-gkk-mono' : undefined}>{alt}</small> : null}</span>
);
const kuruldaMi = (k: KmHataliSatiri): boolean => k.kurul != null;
const yerHucresi = (k: KmHataliSatiri) => {
  const y = yerMetni(k);
  return y === null ? YOK : <span className="tc-km-gkk-hucre"><Rozet ton={y.ton}>{y.ad}</Rozet>{y.alt === null ? null : <small>{y.alt}</small>}</span>;
};
const SUTUNLAR: Sutun<KmHataliSatiri>[] = [
  { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, sirala: true, hucre: (k) => <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{k.uretimEmri.emirNo}</b><small>OP {k.isEmri.opNo} {k.isEmri.ad}</small></span>, csv: (k) => k.uretimEmri.emirNo },
  { anahtar: 'durum', baslik: 'Durum', sirala: true, kartRozet: true,
    hucre: (k) => (k.karar !== null ? <Rozet ton={KARAR_TONU[k.karar]}>{KARAR_ADI[k.karar]}</Rozet> : kuruldaMi(k) ? <Rozet ton="bilgi">Kurul imzasında</Rozet> : onerildiMi(k) ? <Rozet ton="bilgi">Planlama onayında</Rozet> : k.oneri?.durum === 'geri_verildi' ? <Rozet ton="uyari">Planlama geri verdi</Rozet> : k.inceleniyor ? <Rozet ton="bilgi">İnceleniyor</Rozet> : <Rozet ton="uyari">Karar bekliyor</Rozet>),
    csv: (k) => (k.karar !== null ? KARAR_ADI[k.karar] : kuruldaMi(k) ? 'Kurul imzasında' : onerildiMi(k) ? 'Planlama onayında' : k.oneri?.durum === 'geri_verildi' ? 'Planlama geri verdi' : 'Karar bekliyor') },
  { anahtar: 'lot', baslik: 'Hatalı lot', kirilmaz: true, sirala: true, kartta: true, hucre: (k) => iki(k.lot?.karantina ?? YOK, k.lot?.kaynak ? `${k.lot.kaynak} lotundan` : null, true), csv: (k) => k.lot?.karantina ?? null },
  { anahtar: 'yer', baslik: 'Parçanın yeri', sirala: true, kartta: true, hucre: yerHucresi, csv: yerCumlesi },
  { anahtar: 'parca', baslik: 'Parça', sirala: true, kartta: true, kes: true, hucre: (k) => iki(k.uretimEmri.parcaNo, k.uretimEmri.parcaAd), csv: (k) => k.uretimEmri.parcaNo },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', sirala: true, kartta: true, hucre: (k) => (k.sayilmayan == null ? String(k.adet) : iki(String(k.adet), `${String(k.sayilmayan.adet)} sayılmamış`)), csv: (k) => k.adet },
  { anahtar: 'neden', baslik: 'Neden', sirala: true, kartta: true, kes: true, hucre: (k) => iki(k.hurdaNedeni.ad, k.aciklama), csv: (k) => k.hurdaNedeni.ad },
  { anahtar: 'makine', baslik: 'Çıktığı makine / operatör', sirala: true, kes: true, hucre: (k) => iki(makineMetni(k), k.kisi.ad), csv: (k) => makineMetni(k) },
  { anahtar: 'zaman', baslik: 'Ayrıldığı zaman', kirilmaz: true, sirala: true, hucre: (k) => zamanKisa(k.zaman), csv: (k) => k.zaman },
];

type HataliSekmesi = 'bekleyen' | 'kurulda' | 'onerilen' | 'verilen';

// Terminalde ayrılan hatalı parçaların listesi; satır inceleme formunu açar.
export function HataliParcalar({ veri, yetki, git, gecis, gecisTamam }: EkranOzellikleri) {
  const [sekme, sekmeYaz] = useState<HataliSekmesi>('bekleyen');
  const [acik, acikYaz] = useState<number | null>(null);
  useEffect(() => { if (!gecis) return; gecisTamam(); const id = Number(gecis.ac); if (id > 0) acikYaz(id); }, [gecis]);
  const bekleyenler = useQuery({ queryKey: HATALI_ANAHTARI, queryFn: () => api.get<KmHataliBekleyenCevabi>('/kalite-merkezi/hatali/bekleyenler'), refetchInterval: YOKLAMA_MS });
  const kararlilar = useQuery({
    queryKey: HATALI_KARARLI_ANAHTARI, queryFn: () => api.get<KmHataliBekleyenCevabi>('/kalite-merkezi/hatali/kararlilar'), enabled: sekme === 'verilen',
  });
  const istemci = useQueryClient();
  const gonderebilir = (useOturum().data?.islemler ?? []).includes('stok.istek');
  const liste = sekme === 'verilen' ? kararlilar : bekleyenler;
  const kurulda = (bekleyenler.data?.kayitlar ?? []).filter(kuruldaMi);
  const onerilen = (bekleyenler.data?.kayitlar ?? []).filter(onerildiMi);
  const bekleyen = (bekleyenler.data?.kayitlar ?? []).filter(kararBekler);
  const satirlar = sekme === 'verilen' ? kararlilar.data?.kayitlar ?? [] : sekme === 'kurulda' ? kurulda : sekme === 'onerilen' ? onerilen : bekleyen;
  const sutunlar = useMemo(() => [...SUTUNLAR, { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const,
    hucre: (k: KmHataliSatiri) => {
      const bekliyor = kararBekler(k);
      const etiketi = hataliKaydinEtiketi(k);
      const ana = gonderebilir && k.sonraki?.durum === 'gonderilebilir'
        ? <ReworkGonderYuvasi parca={{ id: k.id, ad: k.lot?.karantina ?? k.uretimEmri.emirNo, emirNo: k.uretimEmri.emirNo, adet: k.adet, sonraki: k.sonraki }} gonderildi={() => { void istemci.invalidateQueries({ queryKey: HATALI_KOKU }); }} />
        : <Dugme tur={bekliyor ? 'birincil' : 'ikincil'} onClick={(e) => { e.stopPropagation(); acikYaz(k.id); }}>{bekliyor ? 'İncele' : 'Aç'}</Dugme>;
      return <span className="tc-km-gkk-islem">{ana}{etiketi && <EtiketSimgesi {...etiketi} ikon />}</span>;
    } }], [istemci, gonderebilir]);
  const [ara, araYaz] = useAdresAramasi();
  const izgara = useIzgaraListesi<KmHataliSatiri>({ anahtar: `km-hatali-${sekme}`, sutunlar, satirlar, degerListesi: true, arama: { deger: ara, degistir: araYaz, yerTutucu: 'Emir, lot, parça, neden, makine, operatör' } });
  if (acik !== null) {
    const yer = bekleyen.findIndex((x) => x.id === acik);
    const sonraki = bekleyen[yer + 1];
    return (
      <div className="tc-km-gkk">
        <SayfaBasligi baslik="Hatalı parçalar" simge="alert" />
        <HataliFormu
          key={acik} id={acik} veri={veri} yetki={yetki} git={git} kapat={() => { acikYaz(null); }}
          sira={yer < 0 ? null : { no: yer + 1, toplam: bekleyen.length, sonraki: sonraki ? () => { acikYaz(sonraki.id); } : null }}
        />
      </div>
    );
  }
  return (
    <div className="tc-km-gkk">
      <SayfaBasligi baslik="Hatalı parçalar" simge="alert" alt={bekleyenler.isSuccess ? `${String(bekleyen.length)} kayıt karar bekliyor${kurulda.length ? `, ${String(kurulda.length)} kayıt kurul imzasında` : ''}${onerilen.length ? `, ${String(onerilen.length)} kayıt planlama onayında` : ''}` : undefined} />
      <p className="tc-km-gkk-soluk">Terminalde Hatalı ile ayrılan parçalar. İnceleme burada yapılır, karar burada verilir; karar NCR açar.</p>
      {liste.isError
        ? <DurumKutusu durum="hata" hata={liste.error} yenile={() => { void liste.refetch(); }} />
        : (
          <Tablo
            etiket="Hatalı parçalar" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(x) => x.id} izgara={izgara.izgara}
            siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} satirSec={(x) => { acikYaz(x.id); }} yukleniyor={liste.isPending} bosMesaj={izgara.suzuluyor ? 'Aramaya uyan kayıt yok' : sekme === 'bekleyen' ? 'Karar bekleyen hatalı parça yok' : sekme === 'kurulda' ? 'Kurul imzasında hatalı parça yok' : sekme === 'onerilen' ? 'Planlama onayında rework önerisi yok' : 'Karar verilmiş hatalı parça yok'}
            arac={{ ...(izgara.arama ? { arama: izgara.arama } : {}), csv: { ad: 'hatali-parcalar' }, gorunum: izgara.gorunum,
              suzgec: { etiket: 'Karar durumu', secili: sekme, sec: (d: string) => { sekmeYaz(d as HataliSekmesi); }, secenekler: [
                { deger: 'bekleyen', baslik: `Karar bekleyen ${String(bekleyen.length)}`, simge: 'clock' as const }, { deger: 'kurulda', baslik: `Kurul imzasında ${String(kurulda.length)}`, simge: 'users' as const }, { deger: 'onerilen', baslik: `Planlama onayında ${String(onerilen.length)}`, simge: 'wrench' as const }, { deger: 'verilen', baslik: 'Karar verilen', simge: 'check' as const }] } }}
          />
        )}
    </div>
  );
}
