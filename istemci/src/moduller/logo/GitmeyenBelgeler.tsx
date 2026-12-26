import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { GitmeyenBelgelerCevabi } from '#paylasilan/sozlesme/logo.ts';
import { DurumKutusu, Kart, LOGO_DURUM_ADI, LOGO_DURUM_TONU, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { altMetni, gitmeyenSayisi, neYapmali, sirala, type GitmeyenBelge } from './gitmeyen.ts';
import './logo.css';

const YENILEME_MS = 60_000;
const sutunlar = (hepsi: readonly GitmeyenBelge[]): readonly Sutun<GitmeyenBelge>[] => [
  { anahtar: 'belge', baslik: 'Belge', hucre: (b) => (
    <span className="tc-logo-gitmeyen">
      {b.kayit === null ? <strong>{b.belgeAdi}</strong> : b.kayit.yol === null ? <strong>{b.kayit.no}</strong> : <Link to={b.kayit.yol}><strong>{b.kayit.no}</strong></Link>}
      <span className="tc-logo-tek-not">{altMetni(b, hepsi)}</span>
    </span>
  ) },
  { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, hucre: (b) => <Rozet ton={LOGO_DURUM_TONU[b.durum]}>{LOGO_DURUM_ADI[b.durum]}</Rozet> },
  { anahtar: 'ne', baslik: 'Ne yapmalı', kartTamSatir: true, hucre: (b) => (
    <span className="tc-logo-gitmeyen tc-logo-gitmeyen-adim">
      <span>{neYapmali(b)}</span>
      {b.eksikKartlar.length > 0 && (
        <span>Eksik kart: {b.eksikKartlar.map((k, i) => <span key={k.kod}>{i > 0 && ', '}{k.yol === null ? k.kod : <Link to={k.yol}>{k.kod}</Link>}</span>)}</span>
      )}
    </span>
  ) },
];

// 4947 madde 23 a: kişinin düzeltebildiği, Logo'ya gitmeyen belgeler. Yalnız okunur; yeniden gönderme yöneticinin izleme ekranındadır.
export function GitmeyenBelgeler() {
  const okur = useYetki().var('logo.giden-oku');
  const q = useQuery({ queryKey: ['logo', 'gitmeyen-belgeler'], queryFn: () => api.get<GitmeyenBelgelerCevabi>('/logo/gitmeyen-belgeler'), refetchInterval: YENILEME_MS, enabled: okur });
  if (!okur) return <DurumKutusu durum="hata" mesaj="Bu listeyi görme yetkiniz yok." />;
  if (q.isError && q.data === undefined) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Logo\'ya gitmeyen belgeler okunamadı.')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" />;
  const sayi = gitmeyenSayisi(q.data.belgeler);
  return (
    <Kart baslik="Logo'ya gitmeyen belgeler" {...(sayi === 0 ? {} : { baslikEki: <Rozet ton="uyari">{sayi}</Rozet> })}>
      <div className="tc-logo-bolum">
        {q.data.kesildi && <p className="tc-logo-tek-not">Liste uzun; en eski 500 belge gösteriliyor.</p>}
        <Tablo etiket="Logo'ya gitmeyen belgeler" sutunlar={sutunlar(q.data.belgeler)} satirlar={sirala(q.data.belgeler)} satirAnahtari={(b) => `${b.belge}:${String(b.no)}:${b.islem}`}
          bosMesaj="Gitmeyen belge yok" />
      </div>
    </Kart>
  );
}
