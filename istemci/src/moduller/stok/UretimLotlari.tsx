import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KaliteDurumu, UretimLotlariCevabi, UretimLotuSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Dugme, Kart, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../ortak/arayuz/Tablo.tsx';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KaliteRozeti, SayfaBasi, useIslem } from './ortak.tsx';
import { UretimLotuBirlestirPenceresi, UretimLotuSoyu } from './UretimLotuBirlestir.tsx';
import { UretimLotuBolPenceresi } from './UretimLotuBol.tsx';
import './stok.css';
import './uretim-lotu.css';

// 4620 D1: Stok Merkezi > Üretim lotları. Lotun doğarken donan künyesi ve bakiyesinden okunan şimdiki hâli (operasyon, kalite, yer).
// Bölme (D5b) satırdaki Böl ile, birleştirme (D6) seçilen satırların toplu eylemiyle, ikisi de yalnız depo işlemiyle; satır açılınca lotun
// soyu. Lot hazırlıkta doğar (madde 11); ayar kapalıyken var olan lotlar yine listelenir.
const YOK = '—';
type LotStogu = UretimLotuSatiri['stok'];
// Lot birden çok yerdeyse ilki ve kalan sayısı; tamamı ipucunda.
function ilkVeKalan(degerler: readonly string[]): ReactNode {
  const tek = [...new Set(degerler)];
  if (tek.length === 0) return YOK;
  return tek.length === 1 ? tek[0] : <span title={tek.join(', ')}>{`${tek[0]} +${String(tek.length - 1)}`}</span>;
}
// Lotun kalitesi en ağır satırınındır: bir parçası red ya da kararda olan lot serbest görünmez.
const KALITE_SIRASI: readonly KaliteDurumu[] = ['red', 'karar_bekliyor', 'sartli', 'serbest'];
export const lotKalitesi = (stok: LotStogu): KaliteDurumu | null => KALITE_SIRASI.find((k) => stok.some((b) => b.kaliteDurumu === k)) ?? null;
// Parçası kalmayan lot (tüketildi, sevk edildi, hepsi bölünüp ayrıldı) kayıtta açık durur; parça geri dönerse yine Açık okunur. Lotsuz
// malzemeyle doğan, henüz sayılmamış lotun stoğu hiç olmamıştır: bitmiş sayılmaz.
const lotBitti = (l: UretimLotuSatiri): boolean => l.durum === 'acik' && l.kaliteLotu === null && l.stok.length === 0 && l.yoldaki === null
  && (l.kaynakLotNo !== null || l.sonAdim !== null || l.sonAdimBelirsiz);
const yerHucresi = (l: UretimLotuSatiri): ReactNode =>
  (l.yoldaki !== null ? `Yolda › ${l.yoldaki.hedefKod ?? YOK}` : ilkVeKalan(l.stok.map((b) => b.konumKod)));
// Hiç sayılmamış stoklu lot "İşlem görmedi" (kalitenin "Serbest"inden ayrı; Arayüz D7e notu); üstleri farklı adımda birleşen lot
// "Adımlar farklı"; stoksuz lotun (birleşmiş, kapanmış) operasyonu yok.
const operasyonMetni = (l: UretimLotuSatiri): string =>
  (l.sonAdim !== null ? `OP${String(l.sonAdim.opNo)} ${l.sonAdim.ad}` : l.sonAdimBelirsiz ? 'Adımlar farklı' : l.stok.length > 0 ? 'İşlem görmedi' : YOK);
const revMetni = (l: UretimLotuSatiri): string =>
  (l.rotaRevizyonu === null && l.mamulRevizyonu === null ? YOK : `${l.rotaRevizyonu ?? YOK} / ${l.mamulRevizyonu ?? YOK}`);
// Sıra (KURGU 4620 bölüm 15, Arayüz D6 notu 1): lotun şimdiki hâli (durum, operasyon, kalite, yer, adet) 1280'de ilk ekranda,
// sağdaki sabit İşlem sütununun altında kalmaz; künye (rev, malzeme, emir, malzeme lotu) ve atlanan adımlar kaydırınca.
const SUTUNLAR: readonly Sutun<UretimLotuSatiri>[] = [
  { anahtar: 'lot', baslik: 'Üretim lotu', mono: true, sabit: 'sol', kirilmaz: true, hucre: (l) => l.lotNo },
  { anahtar: 'durum', baslik: 'Durum', kartta: true, kartRozet: true, kirilmaz: true, hucre: (l) => (l.durum === 'iptal' ? <Rozet ton="pasif">İptal</Rozet>
    : l.durum === 'birlesti' ? <Rozet ton="pasif">{l.devredildigi === null ? 'Birleşti' : `Devredildi (${l.devredildigi})`}</Rozet>
    : l.kaliteLotu !== null ? <Rozet ton={KALITE_ROZETI[l.kaliteLotu].ton}>{KALITE_ROZETI[l.kaliteLotu].metin}</Rozet> : lotBitti(l) ? <Rozet ton="pasif">Bitti</Rozet> : <Rozet ton="tamam">Açık</Rozet>) },
  { anahtar: 'operasyon', baslik: 'Operasyon', kartta: true, kes: true, hucre: operasyonMetni },
  { anahtar: 'kalite', baslik: 'Kalite', kartta: true, kirilmaz: true, hucre: (l) => {
    const k = lotKalitesi(l.stok);
    return k === null ? YOK : k === 'serbest' ? 'Serbest' : <KaliteRozeti durum={k} />;
  }, csv: (l) => lotKalitesi(l.stok) ?? '' },
  { anahtar: 'yer', baslik: 'Yer', mono: true, kartta: true, kirilmaz: true, hucre: yerHucresi,
    csv: (l) => (l.yoldaki !== null ? `Yolda › ${l.yoldaki.hedefKod ?? ''}` : [...new Set(l.stok.map((b) => b.konumKod))].join(', ')) },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', mono: true, kartta: true, hucre: (l) => (l.adet === null ? YOK : l.adet) },
  { anahtar: 'rev', baslik: 'Rev (rota / MM)', mono: true, kirilmaz: true, hucre: revMetni },
  { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, hucre: (l) => l.malzemeAd ?? YOK },
  { anahtar: 'emir', baslik: 'Üretim emri', mono: true, kirilmaz: true, hucre: (l) => l.emirNo ?? YOK },
  { anahtar: 'kaynak', baslik: 'Malzeme lotu', mono: true, kirilmaz: true, hucre: (l) => l.kaynakLotNo ?? YOK },
  { anahtar: 'atlanan', baslik: 'Atlanan', mono: true, bossaGizle: true, hucre: (l) => (l.atlananAdimlar.length === 0 ? null : l.atlananAdimlar.map((n) => `OP${String(n)}`).join(', ')) },
];
// 4620 D5d: kalite eki lotları. -H (eski -K) kararsızken Kalitede; hurda kararıyla Hurda, öteki kararla Kapandı; -W Rework (öteki lotlar gibi bölünür).
const KALITE_ROZETI: Record<NonNullable<UretimLotuSatiri['kaliteLotu']>, { ton: RozetTonu; metin: string }> = {
  kalitede: { ton: 'uyari', metin: 'Kalitede' }, kapandi: { ton: 'pasif', metin: 'Kapandı' }, hurda: { ton: 'hata', metin: 'Hurda' }, rework: { ton: 'bilgi', metin: 'Rework' },
};
const bolunurMu = (l: UretimLotuSatiri): boolean => l.durum === 'acik' && (l.kaliteLotu === null || l.kaliteLotu === 'rework') && !lotBitti(l);

export function UretimLotlari() {
  // Birleştirme başarısında tablo yeniden kurulur: birleşen satırlar seçili kalmaz (Arayüz D6 notu 2; seçim tablonun içindedir).
  const [tabloSurumu, setTabloSurumu] = useState(0);
  const q = useQuery({ queryKey: anahtarlar.liste('uretim-lotlari', {}), queryFn: () => api.get<UretimLotlariCevabi>('/stok/uretim-lotlari') });
  const v = q.data;
  const depocu = useIslem('stok.transfer');
  const [bolunen, setBolunen] = useState<number | null>(null);
  const [birlesen, setBirlesen] = useState<readonly number[] | null>(null);
  const topluEylemler: readonly TopluEylem<UretimLotuSatiri>[] = [
    { anahtar: 'birlestir', baslik: 'Seçilenleri birleştir', simge: 'layers', ton: 'birincil', yap: (s) => setBirlesen(s.map((l) => l.id)) },
  ];
  const tumSutunlar: readonly Sutun<UretimLotuSatiri>[] = depocu ? [...SUTUNLAR, {
    anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false,
    hucre: (l) => (bolunurMu(l) ? <Dugme simge="layers" aria-label={`${l.lotNo} lotunu böl`} onClick={() => setBolunen(l.id)}>Böl</Dugme> : null),
  }] : SUTUNLAR;
  return (
    <section className="tc-stok tc-ulot">
      <SayfaBasi baslik="Üretim lotları" alt="Emre verilen malzemenin lotları: malzeme kartı lot sürdükçe aynı kalır; bölünen ve birleşen lot yeni kart alır." />
      {v !== undefined && !v.akisAcik && (
        <p className="tc-stok-bilgi" role="status">Üretim lotu akışı kapalı: depo hazırlığı bugünkü gibi çalışır. Açmak için Sistem Ayarları &gt; Stok ve malzeme &gt; Üretim lotu akışı.</p>
      )}
      <Kart baslik="Üretim lotları" simge="layers">
        {v === undefined
          ? <DurumKutusu durum={q.isError ? 'hata' : 'yukleniyor'} hata={q.error} yenile={() => void q.refetch()} />
          : (
            <>
              <Tablo key={tabloSurumu} etiket="Üretim lotları" kip="kayit" sutunlar={tumSutunlar} satirlar={v.lotlar} satirAnahtari={(l) => l.id} bosMesaj="Henüz üretim lotu yok"
                ayrinti={(l) => <UretimLotuSoyu lotId={l.id} />}
                {...(depocu ? { toplu: { eylemler: topluEylemler } } : {})} />
              {v.sinirda && <p className="tc-stok-not">En yeni lotlar gösteriliyor.</p>}
            </>
          )}
      </Kart>
      {bolunen !== null && <UretimLotuBolPenceresi lotId={bolunen} kapat={() => setBolunen(null)} />}
      {birlesen !== null && <UretimLotuBirlestirPenceresi lotIdler={birlesen} kapat={() => setBirlesen(null)} birlesti={() => setTabloSurumu((n) => n + 1)} />}
    </section>
  );
}
