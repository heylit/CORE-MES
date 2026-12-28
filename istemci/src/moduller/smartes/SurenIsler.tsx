import { useQuery } from '@tanstack/react-query';
import type { SurenIslerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useGenis } from './genis.ts';
import { YOK, sayiMetni, zamanMetni } from './gosterim.ts';

type SurenIs = SurenIslerCevabi['satirlar'][number];

const emirMetni = (s: SurenIs): string => (s.emirNo === null ? s.isEmriNo : `${s.emirNo}${s.opNo === null ? '' : ` · Op ${s.opNo}`}`);
const SUTUNLAR: readonly Sutun<SurenIs>[] = [
  { anahtar: 'emir', baslik: 'Üretim emri', hucre: emirMetni, mono: true, kirilmaz: true, kartta: true },
  { anahtar: 'yer', baslik: 'İstasyon · makine', hucre: (s) => `${s.istasyonKodu ?? YOK} · ${s.makineKodu ?? YOK}`, mono: true, kartta: true },
  { anahtar: 'baslangic', baslik: 'SmartES’te başladı', hucre: (s) => zamanMetni(s.baslangic), kirilmaz: true, kartta: true },
  { anahtar: 'saglam', baslik: 'SmartES toplam sağlam', hucre: (s) => sayiMetni(s.smartesSaglam), hizala: 'sag', kartta: true },
  // Kişi aynı adedi ikinci kez girmesin: sınırdan sonra CORE'da yazılmış sağlam.
  { anahtar: 'girilen', baslik: 'CORE’da girilen', hucre: (s) => (s.emirId === null ? YOK : s.coredaGirilen === null ? 'Girilmedi' : sayiMetni(s.coredaGirilen)), hizala: 'sag', kartta: true },
  {
    anahtar: 'durum', baslik: 'Durum', kartta: true, csv: (s) => (s.bitis === null ? 'Sürüyor' : 'Bitti'),
    hucre: (s) => (s.bitis === null ? <Rozet ton="uyari">Sürüyor</Rozet> : <Rozet ton="pasif">{`Bitti · ${zamanMetni(s.bitis)}`}</Rozet>),
  },
];

// 4894: aktarım açılmadan önce başlamış işler. Kayıt yoksa kart çizilmez.
export function SurenIsler() {
  const kip = useGenis() ? 'kayit' : 'uyarlanir';
  const liste = useQuery({ queryKey: anahtarlar.surenIsler, queryFn: () => api.get<SurenIslerCevabi>('/smartes/suren-isler') });
  const veri = liste.data;
  if (!liste.isError && (veri === undefined || veri.toplam === 0)) return null;
  return (
    <Kart baslik="Aktarım açılırken süren işler">
      <div className="tc-smartes tc-ob">
        <p className="tc-smartes-aciklama">
          Bu işler sayım aktarımı açılmadan ya da istasyon SmartES’e geçmeden önce başladı; adetleri ve hurdaları CORE’a kendiliğinden girmez. Önce SmartES’te işi bitirip yeniden başlatın: yeni kaydın adedi kendiliğinden gelir. Sonra aradaki adedi Üretim emirlerinin Kayıtlar sayfasında elle girin; sorulursa “SmartES’e girilmeyecek” seçin. İstasyonda elle giriş kapalıysa önce istasyondan açın. Bitenler 30 gün görünür.
        </p>
        {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Liste alınamadı')} yenile={() => { void liste.refetch(); }} />}
        {veri && veri.toplam > veri.satirlar.length && <p className="tc-smartes-aciklama">{`${veri.toplam} işten en yeni ${veri.satirlar.length} tanesi gösteriliyor.`}</p>}
        {veri && <Tablo etiket="Aktarım açılırken süren SmartES işleri" kip={kip} sutunlar={SUTUNLAR} satirlar={veri.satirlar} satirAnahtari={(s) => s.smartesId} bosMesaj="Süren iş yok." />}
      </div>
    </Kart>
  );
}
