import { useQuery } from '@tanstack/react-query';
import type { PiktogramAdi } from '#paylasilan/etiket-piktogramlari.ts';
import { TUM_SAYFALAR } from '#paylasilan/sayfalar.ts';
import type { EtiketDurumu, EtiketlerCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { DurumKutusu, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { Simge } from './Onizleme.tsx';
import './etiket-merkezi.css';

type Etiket = EtiketlerCevabi['etiketler'][number];

const ETIKET_DURUMU_ADLARI: Record<EtiketDurumu, string> = { hazir: 'Basılıyor', 'ilk-tur': 'Yapılacak', 'ikinci-tur': 'Yapılacak' };
const DURUM_TONU: Record<EtiketDurumu, RozetTonu> = { hazir: 'tamam', 'ilk-tur': 'pasif', 'ikinci-tur': 'pasif' };
// Sahip modül anahtarla gelir; kullanıcı modülü ana menüdeki adıyla tanır.
const modulAdi = (modul: string): string => TUM_SAYFALAR.find((s) => s.yol === `/${modul}`)?.baslik ?? modul;

// Basılı etiketin sağ üst karosundaki piktogramın aynısı; listede tür ilk bakışta tanınır. Yeni tür eklenene kadar yazıcı simgesi görünür.
const TUR_SIMGESI: Readonly<Record<string, PiktogramAdi>> = {
  konum: 'konum', raf: 'raf', malzeme: 'malzeme', lot: 'lot', refakat: 'refakat', istasyon: 'tezgah', 'kalite-durum': 'kalite',
  'hatali-parca': 'hatali', 'sevk-koli': 'koli', kalibrasyon: 'kumpas', 'seri-no': 'seri', 'fason-gidis': 'fason', deneme: 'yazici',
  'mal-kabul': 'lot', 'refakat-partisi': 'refakat',
};

function TurAdi({ kod, ad }: { kod: string; ad: string }) {
  return (
    <span className="tc-etk-tur">
      <svg className="tc-etk-tur-simge" viewBox="0 0 48 48" aria-hidden="true"><Simge ad={TUR_SIMGESI[kod] ?? 'yazici'} karo="siyah" /></svg>
      {ad}
    </span>
  );
}

const TUR_SUTUNLARI: readonly Sutun<Etiket>[] = [
  { anahtar: 'ad', baslik: 'Etiket', csv: (e) => e.ad, hucre: (e) => <TurAdi kod={e.kod} ad={e.ad} /> },
  { anahtar: 'sahip', baslik: 'Sahip modül', hucre: (e) => modulAdi(e.sahipModul) },
  { anahtar: 'tetik', baslik: 'Ne zaman basılır', hucre: (e) => e.tetik },
  { anahtar: 'alanlar', baslik: 'İçerik', hucre: (e) => e.alanlar },
  { anahtar: 'sablonlar', baslik: 'Ölçüler', hucre: (e) => (e.sablonlar.length === 0 ? '-' : e.sablonlar.map((s) => s.ad).join(', ')) },
  {
    anahtar: 'durum', baslik: 'Durum',
    hucre: (e) => <Rozet ton={DURUM_TONU[e.durum]}>{ETIKET_DURUMU_ADLARI[e.durum]}</Rozet>,
    csv: (e) => ETIKET_DURUMU_ADLARI[e.durum],
  },
];

// 2922 a: konum ve istasyon etiketi tek "Yer etiketi"dir; istasyon onun teslim yeri boyudur. Katalog satırları (tablo) değişmez,
// liste ikisini tek satırda gösterir.
export function yerGrubu(etiketler: readonly Etiket[]): Etiket[] {
  const konum = etiketler.find((e) => e.kod === 'konum');
  const istasyon = etiketler.find((e) => e.kod === 'istasyon');
  if (!konum || !istasyon) return [...etiketler];
  const yer: Etiket = {
    ...konum, ad: 'Yer etiketi', tetik: `${konum.tetik}; teslim yeri boyu: ${istasyon.tetik}`,
    kayitTurleri: [...konum.kayitTurleri, ...istasyon.kayitTurleri.filter((t) => !konum.kayitTurleri.includes(t))],
    sablonlar: [...konum.sablonlar, ...istasyon.sablonlar],
  };
  return etiketler.flatMap((e) => (e === konum ? [yer] : e === istasyon ? [] : [e]));
}

export function TurListesi() {
  const liste = useQuery({ queryKey: anahtarlar.etiketler, queryFn: () => api.get<EtiketlerCevabi>('/etiket-merkezi/etiketler') });
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />;
  return (
    <>
      <p className="tc-etk-not">Sistemdeki etiket türleri, ne zaman basıldıkları ve hangi ölçülerde basılabildikleri.</p>
      <Tablo etiket="Etiket türleri" sutunlar={TUR_SUTUNLARI} satirlar={yerGrubu(liste.data.etiketler)} satirAnahtari={(e) => e.kod} bosMesaj="Etiket türü yok." />
    </>
  );
}
