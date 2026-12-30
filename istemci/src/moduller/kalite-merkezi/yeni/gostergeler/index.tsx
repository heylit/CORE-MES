import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AcilirBolum, CubukListesiKarti, Dugme, FiltreCipleri, GrafikKarti, IkiSeriKarti, Kart, OzetSeridi, SayiKarti } from '../../../../ortak/arayuz/index.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { useKurullar } from '../kurul/KurulPaneli.tsx';
import { bugun, karantina } from '../kurallar.ts';
import { gorunumYolu, type EkranOzellikleri, type KmSayaci } from '../sekmeler.ts';
import { TedarikciKarnesi } from '../tedarikciler/Karne.tsx';
import { olaylariKur } from '../uygunsuzluk/asama.ts';
import { OtekiGrafikler } from './OtekiGrafikler.tsx';
import { DONEMLER, donemOku, ozetHesapla, ozetSatirlari } from './ozet.ts';
import './k4.css';

export function Gostergeler(ozellikler: EkranOzellikleri) {
  const { veri, git } = ozellikler;
  const [adres, adresYaz] = useSearchParams();
  const donem = donemOku(adres.get('donem'));
  const donemYaz = (d: string) => { adresYaz((p) => { const y = new URLSearchParams(p); if (d === '90') y.delete('donem'); else y.set('donem', d); return y; }); };
  // Kurulu olan kayıt "karar bekliyor" sayılır: Uygunsuzluk listesi de aynı bilgiyi okur.
  const kurullar = useKurullar();
  const olaylar = useMemo(() => olaylariKur(veri, kurullar.data?.kurullar ?? []), [veri, kurullar.data]);
  const o = useMemo(() => ozetHesapla(veri, olaylar, donem, bugun()), [veri, olaylar, donem]);
  const liste = gorunumYolu('uygunsuzluklar'), aylik = `Son ${String(donem.ay)} ay`;
  return (
    <div className="tc-km4 tc-km-u">
      <Kart baslik="Kalite göstergeleri" sag={<Dugme simge="download" onClick={() => { csvIndir(`kalite-gostergeleri-${bugun()}`, ['Gösterge', 'Dönem ya da ad', 'Değer'], ozetSatirlari(o, donem)); }}>CSV</Dugme>}>
        <div className="tc-km4-ozet">
          <FiltreCipleri etiket="Dönem" secili={donem.anahtar} sec={donemYaz} secenekler={DONEMLER.map((d) => ({ deger: d.anahtar, baslik: d.baslik }))} />
          <OzetSeridi etiket="Kalite özeti">
            <SayiKarti baslik="Açık uygunsuzluk" simge="alert" sayi={o.acik} altMetin={o.kritik > 0 ? `Şu an, ${String(o.kritik)} kritik` : 'Şu an'} ton="uyari" yol={liste} />
            <SayiKarti baslik="Karar bekleyen" simge="clipboard-check" sayi={o.karar} altMetin="Şu an" ton="uyari" yol={`${liste}?suzgec=karar`} />
            <SayiKarti baslik="Geciken DÖF" simge="clock" sayi={o.geciken} altMetin="Şu an" ton="hata" yol={`${liste}?suzgec=geciken`} />
            <SayiKarti baslik="Muayene kabul oranı" simge="check" {...(o.kabul === null ? { sayi: null } : { metin: `%${String(o.kabul)}` })} altMetin={`${donem.baslik}, ${String(o.muayene)} muayene`} yol={`${gorunumYolu('kayitlar')}?suzgec=muayene`} />
          </OzetSeridi>
          <div className="tc-km4-izgara2">
            <IkiSeriKarti baslik="Açılan ve kapanan" simge="chart" altMetin={aylik} noktalar={o.acilanKapanan} seriAdlari={['Açılan', 'Kapanan']} />
            <CubukListesiKarti baslik="Hata tipine göre" simge="list" altMetin={donem.baslik} satirlar={o.hataTipleri} bosMetin="Bu dönemde uygunsuzluk yok" />
            <CubukListesiKarti baslik="Parçaya göre" simge="cube" altMetin={donem.baslik} satirlar={o.parcalar} bosMetin="Bu dönemde uygunsuzluk yok" />
            <GrafikKarti baslik="Aylık muayene" simge="chart" tur="cubuk" altMetin={aylik} noktalar={o.aylikMuayene} />
          </div>
          <AcilirBolum baslik="Öteki grafikler" simge="chart"><OtekiGrafikler veri={veri} git={git} /></AcilirBolum>
        </div>
      </Kart>
      <TedarikciKarnesi {...ozellikler} />
    </div>
  );
}

// Uygulamanın alt sekme sayacı: kalite kararı bekleyen ürün.
export const GostergelerSayaci: KmSayaci = (v) => {
  const q = karantina(v);
  return { n: q.length, kotu: q.some((x) => x.ton === 'kotu') };
};

