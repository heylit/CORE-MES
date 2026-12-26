import { useEffect, useState, type ReactNode } from 'react';
import { SORUN_SUZGECLERI, type SorunSuzgeci } from '#paylasilan/sorun-degerleri.ts';
import { type SorunSatiri } from '#paylasilan/sozlesme/sorun.ts';
import { Bant, Dugme, DurumKutusu, Rozet, Simge, Tablo, useSayfaliCsv, type Sutun } from '../../ortak/arayuz/index.ts';
import { listeSayfasi } from '../../ortak/veri/butun-sayfalar.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { EkranHatalariSekmesi } from './EkranHatalariSekmesi.tsx';
import { gunluSaat } from './izleme-yorumu.ts';
import type { IzlemeAdresi } from './kapanma-yorumu.ts';
import { SorunCubuklari } from './SorunCubuklari.tsx';
import { SorunPenceresi } from './SorunPenceresi.tsx';
import { ILK_LISTE, useSorunlar, type SorunListesiSorgusu } from './sorun-sorgusu.ts';
import { BOS_MESAJ, DURUM_BILGISI, SURUM_BILINMIYOR, TUR_BILGISI, kezMetni, kisiMetni, yerMetni } from './sorun-yorumu.ts';
import './sorun.css';

const ARAMA_ARALIGI_MS = 300;

const Iki = ({ ust, alt }: { ust: ReactNode; alt: ReactNode }) => <span className="tc-sorun-iki"><b>{ust}</b>{alt !== null && <small>{alt}</small>}</span>;

function sutunlar(simdi: number): readonly Sutun<SorunSatiri>[] {
  return [
    {
      anahtar: 'baslik', baslik: 'Sorun', csv: (s) => s.baslik,
      hucre: (s) => {
        const yer = yerMetni(s);
        return <Iki ust={s.baslik} alt={<span className="tc-sorun-ikon"><Simge ad={TUR_BILGISI[s.tur].simge} boyut="k" />{TUR_BILGISI[s.tur].ad}{yer !== null && <span className="mono">{yer}</span>}</span>} />;
      },
    },
    {
      anahtar: 'durum', baslik: 'Durum', kirilmaz: true, csv: (s) => DURUM_BILGISI[s.durum].ad,
      hucre: (s) => <Iki ust={<Rozet ton={DURUM_BILGISI[s.durum].ton}>{DURUM_BILGISI[s.durum].ad}</Rozet>} alt={s.surumSorusu ? 'Cevabınız bekleniyor' : null} />,
    },
    { anahtar: 'etki', baslik: 'Etki', kartta: true, kirilmaz: true, hucre: (s) => <Iki ust={kezMetni(s.kez)} alt={kisiMetni(s)} />, csv: (s) => s.kez },
    { anahtar: 'son', baslik: 'Son', kartta: true, kirilmaz: true, hucre: (s) => gunluSaat(s.sonAn, simdi), csv: (s) => s.sonAn },
    { anahtar: 'gidisat', baslik: 'Son 14 gün', kirilmaz: true, hucre: (s) => <SorunCubuklari gunler={s.gunler} />, csv: false },
    { anahtar: 'ilk', baslik: 'Başladı', kirilmaz: true, hucre: (s) => <Iki ust={gunluSaat(s.ilkAn, simdi)} alt={s.ilkSurum ?? SURUM_BILINMIYOR} />, csv: (s) => s.ilkAn },
  ];
}

function useGecikmeli(deger: string): string {
  const [gecikmeli, gecikmeliYaz] = useState(deger);
  useEffect(() => {
    const sure = setTimeout(() => { gecikmeliYaz(deger); }, ARAMA_ARALIGI_MS);
    return () => { clearTimeout(sure); };
  }, [deger]);
  return gecikmeli;
}

function SorunListesi({ sec, simdi }: { sec: (id: number) => void; simdi: number }) {
  const [liste, listeYaz] = useState<Omit<SorunListesiSorgusu, 'ara'>>(ILK_LISTE);
  const [ara, araYaz] = useAdresAramasi();
  const csv = useSayfaliCsv();
  const aranan = useGecikmeli(ara.trim());
  const q = useSorunlar({ suzgec: liste.suzgec, ara: aranan, sayfa: liste.sayfa });
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />;
  const { sayilar, kaydedilemeyen, dolu } = q.data;
  const basliklar: Record<SorunSuzgeci, string> = {
    acik: `Açık ${String(sayilar.acik)}`, geri: `Geri gelen ${String(sayilar.geri)}`, bekleyen: `Düzelen, izlenen ${String(sayilar.bekleyen)}`, cozuldu: 'Çözülen', hepsi: 'Hepsi',
  };
  return (
    <>
      {dolu && <Bant ton="uyari" baslik="Sorun listesi dolu">Yeni sorun eklenemiyor. Biten sorunları “Yok say” ya da “Çözüldü” ile kapatın; en eskileri yer açar.</Bant>}
      {kaydedilemeyen > 0 && <Bant ton="uyari" baslik={`${kezMetni(kaydedilemeyen)} görülen hata listeye yazılamadı`}>Sunucu açıldığından beri. Sayılar eksik olabilir; sunucu hatalarının ayrıntısı Bakım &gt; Günlük bölümündedir.</Bant>}
      <Tablo
        etiket="Sorunlar" kip="kayit" sutunlar={sutunlar(simdi)} satirlar={q.data.satirlar} satirAnahtari={(s) => s.id} satirSec={(s) => { sec(s.id); }}
        serit={(s) => DURUM_BILGISI[s.durum].ton} mesgul={q.isPlaceholderData}
        bosMesaj={aranan === '' ? BOS_MESAJ[liste.suzgec] : 'Aramaya uyan sorun yok'}
        arac={{
          arama: { deger: ara, degistir: (d) => { araYaz(d); listeYaz((l) => ({ ...l, sayfa: 1 })); }, yerTutucu: 'Ekran, uç ya da hata ara' },
          suzgec: { etiket: 'Durum', secili: liste.suzgec, sec: (d) => { listeYaz({ suzgec: d as SorunSuzgeci, sayfa: 1 }); }, secenekler: SORUN_SUZGECLERI.map((s) => ({ deger: s, baslik: basliklar[s] })) },
          csv: csv({ ad: 'sorunlar', sutunlar: sutunlar(simdi), oku: listeSayfasi<SorunSatiri>('/saglik/sorunlar', { suzgec: liste.suzgec, ara: aranan }) }),
        }}
        sayfalama={{ sayfa: q.data.sayfa, sayfaBoyu: q.data.sayfaBoyu, toplam: q.data.toplam, degistir: (sayfa) => { listeYaz((l) => ({ ...l, sayfa })); } }}
      />
    </>
  );
}

export function SorunlarSekmesi({ adres, degistir, simdi = Date.now() }: { adres: IzlemeAdresi; degistir: (a: IzlemeAdresi) => void; simdi?: number }) {
  if (adres.eski === true) {
    return (
      <div className="tc-sorunlar">
        <Dugme tur="ikincil" simge="chev-left" onClick={() => { degistir({ sekme: 'sorunlar', kayit: null, suzgec: {} }); }}>Sorunlar'a dön</Dugme>
        <p className="tc-sistem-soluk">Bu sürümden önce gelen ekran hataları. Yenileri Sorunlar listesine girer; buradakiler 90 gün sonra silinir.</p>
        <EkranHatalariSekmesi donem={adres.ekranDonem ?? '90g'} donemYaz={(ekranDonem) => { degistir({ ...adres, ekranDonem, kayit: null }); }} secili={adres.kayit} sec={(kayit) => { degistir({ ...adres, kayit }); }} />
      </div>
    );
  }
  return (
    <div className="tc-sorunlar">
      <SorunListesi sec={(kayit) => { degistir({ ...adres, kayit }); }} simdi={simdi} />
      <p className="tc-sistem-soluk" title="Çözülen ve yok sayılan sorun 90 gün görülmezse silinir. Dakikada 20'den çok hata gönderen ekranın sayısı eksik olabilir.">Aynı hata tek satırdır; farklı tarayıcıda ayrı satır olabilir.</p>
      <Dugme tur="ikincil" simge="laptop" onClick={() => { degistir({ sekme: 'sorunlar', kayit: null, suzgec: {}, eski: true }); }}>Eski ekran hataları</Dugme>
      {adres.kayit !== null && <SorunPenceresi id={adres.kayit} kapat={() => { degistir({ ...adres, kayit: null }); }} git={degistir} simdi={simdi} />}
    </div>
  );
}
