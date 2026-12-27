import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DevreyeListeCevabi, DevreyeListeSatiri } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { AramaKutusu, DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { YOK, sayiMetni } from './gosterim.ts';
import './smartes.css';

const ARAMA_ARALIGI_MS = 300;
const ONAY_BEKLIYOR = 'Onay bekliyor';

const SUTUNLAR: readonly Sutun<DevreyeListeSatiri>[] = [
  {
    anahtar: 'emir', baslik: 'Emir', sirala: true, sabit: 'sol', kirilmaz: true, csv: (s) => s.emirNo,
    hucre: (s) => <Link className="tc-sg-baglanti mono" to={`/smartes/devreye-alma/${String(s.uretimEmriId)}`}>{s.emirNo}</Link>,
  },
  { anahtar: 'smartes', baslik: 'SmartES no', sirala: true, kirilmaz: true, mono: true, hucre: (s) => s.smartesNo ?? YOK },
  { anahtar: 'urun', baslik: 'Ürün', hucre: (s) => [s.urunKod, s.urunAd].filter((x) => x !== null).join(' ') || YOK },
  { anahtar: 'fark', baslik: 'Sayım farkı', sirala: true, hizala: 'sag', mono: true, hucre: (s) => sayiMetni(s.fark) },
  { anahtar: 'gecmis', baslik: 'Stoğu eşitlenmemiş üretim', sirala: true, hizala: 'sag', mono: true, kartTamSatir: true, hucre: (s) => sayiMetni(s.gecmis) },
  {
    anahtar: 'durum', baslik: 'Durum', sirala: true, kartTamSatir: true, csv: (s) => (s.onayBekliyor ? ONAY_BEKLIYOR : null) ?? s.engel ?? (s.kalan ? 'Kalanı var' : 'Hazır'),
    hucre: (s) => (s.onayBekliyor ? <Rozet ton="uyari">{ONAY_BEKLIYOR}</Rozet> : s.engel === null ? <Rozet ton={s.kalan ? 'uyari' : 'bilgi'}>{s.kalan ? 'Kalanı var' : 'Hazır'}</Rozet>
      : <span className="tc-gd-islem"><Rozet ton="pasif">Bekliyor</Rozet><span className="tc-sm-not tc-sg-onarim-not">{s.engel}</span></span>),
  },
];

// 4760: SmartES'te ilerleyip CORE'a eksik yansımış emirler. Yalnız yönetici açar (sunucu karar verir).
export function DevreyeAlma() {
  const [sayfa, sayfaYaz] = useState(1);
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const [ara, araYaz] = useAdresAramasi();
  const [aranan, arananYaz] = useState('');
  useEffect(() => {
    const t = setTimeout(() => { arananYaz(ara.trim()); }, ARAMA_ARALIGI_MS);
    return () => { clearTimeout(t); };
  }, [ara]);
  const liste = useQuery({
    queryKey: anahtarlar.devreyeListesi(sayfa, aranan, siralama), placeholderData: keepPreviousData,
    queryFn: () => api.get<DevreyeListeCevabi>(`/smartes/devreye-alma?sayfa=${String(sayfa)}${aranan === '' ? '' : `&ara=${encodeURIComponent(aranan)}`}${siralama === null ? '' : `&sirala=${siralama.alan}&yon=${siralama.yon}`}`),
  });
  return (
    <Kart baslik="Devreye alma">
      <div className="tc-smartes">
        <p className="tc-smartes-aciklama">
          SmartES’te ilerlemiş, CORE’da adedi ya da stoğu eksik kalan açık emirler. Emri açınca eksik adet, hammadde ve ara parça önerisi görünür; onaylanan satırlar yazılır.
        </p>
        <AramaKutusu etiket="Emir ya da SmartES no ara" deger={ara} degistir={(d) => { sayfaYaz(1); araYaz(d); }} />
        {liste.isPending && <DurumKutusu durum="yukleniyor" />}
        {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Emirler okunamadı')} yenile={() => { void liste.refetch(); }} />}
        {liste.data && (
          <Tablo
            etiket="Devreye alınacak emirler" sutunlar={SUTUNLAR} satirlar={liste.data.satirlar} satirAnahtari={(s) => s.uretimEmriId} mesgul={liste.isFetching}
            bosMesaj={aranan === '' ? 'Devreye alınacak emir yok.' : 'Aramaya uyan emir yok.'}
            siralama={siralama} siralamaDegistir={(s) => { siralamaYaz(s); sayfaYaz(1); }}
            sayfalama={{ sayfa: liste.data.sayfa, sayfaBoyu: liste.data.sayfaBoyu, toplam: liste.data.toplam, degistir: sayfaYaz }}
          />
        )}
      </div>
    </Kart>
  );
}
