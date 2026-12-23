import { useQuery } from '@tanstack/react-query';
import type { DevreyeKaydi, DevreyeKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { Bant, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { kayitSatirlari } from './devreye-alma.ts';
import { YOK, zamanMetni } from './gosterim.ts';
import './smartes.css';

const SUTUNLAR: readonly Sutun<DevreyeKaydi>[] = [
  { anahtar: 'zaman', baslik: 'Devreye alındı', sabit: 'sol', kirilmaz: true, hucre: (k) => zamanMetni(k.zaman) },
  { anahtar: 'kisi', baslik: 'Kim', hucre: (k) => k.kisiAd ?? YOK },
  { anahtar: 'gerekce', baslik: 'Gerekçe', kartTamSatir: true, hucre: (k) => k.gerekce },
  {
    anahtar: 'yazilan', baslik: 'Ne yazıldı', kartTamSatir: true, csv: (k) => kayitSatirlari(k).join(' '),
    hucre: (k) => <span className="tc-gd-islem">{kayitSatirlari(k).map((m) => <span key={m} className="tc-sm-not tc-sg-onarim-not">{m}</span>)}</span>,
  },
];

// 4760: emrin geçmişindeki devreye almalar. Hiç yapılmamışsa bölüm çıkmaz.
export function DevreyeKayitlari({ emirId }: { emirId: number }) {
  const kayitlar = useQuery({ queryKey: anahtarlar.devreyeKayitlari(emirId), queryFn: () => api.get<DevreyeKayitlariCevabi>(`/smartes/devreye-alma/${String(emirId)}/kayitlar`) });
  if (kayitlar.isError) return <Bant ton="uyari">{hataIletisi(kayitlar.error, 'Devreye alma kayıtları okunamadı')}</Bant>;
  if (kayitlar.data === undefined || kayitlar.data.kayitlar.length === 0) return null;
  return <Tablo etiket="Devreye almalar" sutunlar={SUTUNLAR} satirlar={kayitlar.data.kayitlar} satirAnahtari={(k) => k.id} />;
}
