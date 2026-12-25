import { useNavigate, useSearchParams } from 'react-router-dom';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { DisBaglantilarSekmesi } from './DisBaglantilarSekmesi.tsx';
import { GunlukSekmesi } from './GunlukSekmesi.tsx';
import { KapanmalarSekmesi } from './KapanmalarSekmesi.tsx';
import { OlculerSekmesi } from './OlculerSekmesi.tsx';
import { SorunlarSekmesi } from './SorunlarSekmesi.tsx';
import { SuAnSekmesi } from './SuAnSekmesi.tsx';
import { VeritabaniSekmesi } from './VeritabaniSekmesi.tsx';
import { YukSekmesi } from './YukSekmesi.tsx';
import { izlemeYolu, sekmeAdresi, type IzlemeAdresi, type SekmeAnahtari } from './kapanma-yorumu.ts';
import './sistem-durumu.css';

function Bolum({ adres, degistir }: { adres: IzlemeAdresi; degistir: (a: IzlemeAdresi) => void }) {
  switch (adres.sekme) {
    case 'suan': return <SuAnSekmesi />;
    case 'yuk': return <YukSekmesi donem={adres.donem ?? '24s'} donemYaz={(donem) => { degistir({ ...adres, donem }); }} />;
    case 'dis': return <DisBaglantilarSekmesi />;
    case 'sorunlar': return <SorunlarSekmesi adres={adres} degistir={degistir} />;
    case 'veritabani': return <VeritabaniSekmesi />;
    case 'olculer': return <OlculerSekmesi />;
    case 'kapanmalar': return <KapanmalarSekmesi kayit={adres.kayit} sec={(kayit) => { degistir({ ...adres, kayit }); }} git={degistir} />;
    case 'gunluk': return <GunlukSekmesi suzgec={adres.suzgec} uygula={(suzgec) => { degistir({ ...adres, suzgec }); }} />;
    case 'ozet': return null;
  }
}

// Seçili kayıt, dönem ve günlük süzgeci adrestedir. Aynı bölümde adres yerinde değişir; başka bölüme geçiş geri tuşuyla dönülür.
export function IzlemeBolumu({ bolum }: { bolum: Exclude<SekmeAnahtari, 'ozet'> }) {
  const [p] = useSearchParams();
  const git = useNavigate();
  const yetki = useYetki();
  if (!yetki.hazir) return <DurumKutusu durum="yukleniyor" />;
  if (!yetki.var('saglik.ayrinti-oku')) return <DurumKutusu durum="bos" mesaj="Bu bölümü görme yetkiniz yok." />;
  return (
    <div className="tc-izleme">
      <Bolum adres={sekmeAdresi(bolum, p)} degistir={(a) => { void git(izlemeYolu(a), { replace: a.sekme === bolum }); }} />
    </div>
  );
}
