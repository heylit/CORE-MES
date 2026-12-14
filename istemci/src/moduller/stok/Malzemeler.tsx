import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { MalzemeSiralamaAlani, MalzemelerCevabi, MalzemeStokSatiri, PanelCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, Menu, Secim, Sekmeler, tabloCsvSatirlari, useBildirim } from '../../ortak/arayuz/index.ts';
import { StokKontrol } from './StokKontrol.tsx';
import { api } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { STOK_DURUMLARI } from './gorunum.ts';
import { EtiketMerkeziDugmesi, etiketMerkeziAdresi, useEtiketMerkezi } from './Etiketler.tsx';
import { CSV_AZAMI_SATIR, tumSatirlar } from './Hareketler.tsx';
import { MalzemeSekmeleri } from './MalzemeSekmeleri.tsx';
import { GIZLENEBILIR, SutunSecici, malzemeSutunlari, useSutunSecimi, type GizlenebilirSutun } from './MalzemeTablosu.tsx';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import { HizliIslem, SatirEylemleri, type HizliIslemTuru } from './HizliIslem.tsx';
import { SayfaBasi, hataMetni, useIslem } from './ortak.tsx';
import './stok.css';

const SAYFA_BOYLARI = [50, 100, 200] as const;
// Sözleşmedeki MALZEME_SIRALAMA_ALANLARI ile aynı (istemci paylaşılanı yalnız tip olarak ithal eder).
const SIRALAMA_ALANLARI = ['malzeme', 'toplam', 'serbest', 'kritik', 'son'] as const satisfies readonly MalzemeSiralamaAlani[];
const CSV_ADI = 'stok-malzemeler';

// 4470: stok okuyamayan satin alma ve plan kullanicisi yalniz olcuyle aramayi gorur.
export function Malzemeler() {
  const [adres, setAdres] = useSearchParams();
  const stokOkur = useIslem('sayfa.stok');
  const bolum = !stokOkur || adres.get('bolum') === 'olcu' ? 'olcu' : 'liste';
  if (bolum === 'olcu') return (
    <section className="tc-stok">
      <SayfaBasi baslik="Malzemeler" alt="Ölçüyle arama: aynı form ve kalitede, payı içindeki çubuk, levha ve artık parçalar en az fireden." />
      {stokOkur && <Sekmeler etiket="Malzemeler bölümleri" sekmeler={[{ anahtar: 'liste', baslik: 'Stok listesi', simge: 'layers' }, { anahtar: 'olcu', baslik: 'Ölçüyle ara', simge: 'ruler' }]} secili="olcu" sec={(b) => setAdres(b === 'liste' ? {} : { bolum: b }, { replace: true })} />}
      <StokKontrol gomulu />
    </section>
  );
  return <MalzemeListesi bolumSec={() => setAdres({ bolum: 'olcu' }, { replace: true })} />;
}

function MalzemeListesi({ bolumSec }: { bolumSec: () => void }) {
  const yonlendir = useNavigate();
  const { bildir } = useBildirim();
  const malKabul = useIslem('stok.giris');
  const etiketMerkezi = useEtiketMerkezi();
  const liste = useListeDurumu({
    suzgecler: { durum: '' as '' | (typeof STOK_DURUMLARI)[number], metin: '', kapsam: '' as '' | 'kartlar' },
    suzgecDegerleri: { durum: STOK_DURUMLARI, kapsam: ['kartlar'] as const }, siralamaAlanlari: SIRALAMA_ALANLARI,
    sayfaBoyu: SAYFA_BOYLARI[0], sayfaBoyuSecenekleri: SAYFA_BOYLARI, adres: true,
  });
  const [arama, setArama] = useState(liste.suzgecler.metin);
  const [hizli, setHizli] = useState<{ m: MalzemeStokSatiri; tur: HizliIslemTuru } | null>(null);
  const [rahat, rahatYaz] = useState(false);
  const secim = useSutunSecimi();
  useEffect(() => { const t = setTimeout(() => { if (arama !== liste.suzgecler.metin) liste.suzgecDegistir({ metin: arama }); }, 300); return () => clearTimeout(t); }, [arama]);
  const l = useQuery({ queryKey: anahtarlar.liste('malzemeler', liste.sorgu), queryFn: () => api.get<MalzemelerCevabi>(`/stok/malzemeler${sorguMetni(liste.sorgu)}`) });
  const p = useQuery({ queryKey: [...anahtarlar.hepsi, 'panel'], queryFn: () => api.get<PanelCevabi>('/stok/panel') });
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  // Durum süzgeci görünüm sekmesidir (3911 b): seçim adreste kalır, sayısı paneldendir.
  const suzgecler = [
    { deger: '', ad: 'Tümü', sayi: p.data?.malzemeCesidi },
    { deger: 'kritik', ad: 'Kritik', sayi: p.data?.kritik },
    { deger: 'eksi', ad: 'Eksi bakiye', sayi: p.data?.eksi },
    { deger: 'kabulde', ad: 'Rafa yerleşmemiş', sayi: p.data?.kabulde },
    { deger: 'statulu', ad: 'Statülü' },
    { deger: 'kartlar', ad: 'Bütün kartlar' },
  ];
  const durumSec = (d: unknown) => {
    if (d === 'kartlar') liste.suzgecDegistir({ durum: '', kapsam: 'kartlar' });
    else if (d === '' || STOK_DURUMLARI.includes(d as (typeof STOK_DURUMLARI)[number])) liste.suzgecDegistir({ durum: d as '' | (typeof STOK_DURUMLARI)[number], kapsam: '' });
  };
  const kartlar = liste.suzgecler.kapsam === 'kartlar';
  const sutunlar = malzemeSutunlari<MalzemeStokSatiri>({ gizli: secim.gizli, eylem: (m) => <SatirEylemleri m={m} sec={(tur) => setHizli({ m, tur })} /> });
  const [indiriliyor, setIndiriliyor] = useState(false);
  // CSV süzgece uyan bütün malzemelerdir ve görünen sütunlarla iner (Excel Türkçe: noktalı virgül, BOM, ondalık virgül).
  const indir = async () => {
    setIndiriliyor(true);
    try {
      const { sayfa: _sayfa, sayfaBoyu: _boy, ...suzgec } = liste.sorgu;
      const t = await tumSatirlar<MalzemeStokSatiri>('/stok/malzemeler', suzgec);
      const c = tabloCsvSatirlari(sutunlar, t.satirlar);
      csvIndir(CSV_ADI, c.basliklar, c.satirlar);
      if (t.kesik) bildir('bilgi', `CSV ilk ${CSV_AZAMI_SATIR.toLocaleString('tr-TR')} malzemeyle sınırlandı; süzgeci daraltın.`);
    } catch (e) {
      bildir('hata', hataMetni(e));
    } finally {
      setIndiriliyor(false);
    }
  };
  const topluEylemler = [
    ...(etiketMerkezi ? [{ anahtar: 'qr', baslik: 'QR etiketi bas', simge: 'scan' as const, yap: (s: readonly MalzemeStokSatiri[]) => { void yonlendir(etiketMerkeziAdresi('malzeme', s.map((m) => m.malzemeId))); } }] : []),
    { anahtar: 'csv', baslik: 'Seçilenleri CSV', simge: 'download' as const, yap: (s: readonly MalzemeStokSatiri[]) => { const c = tabloCsvSatirlari(sutunlar, s); csvIndir(CSV_ADI, c.basliklar, c.satirlar); } },
  ];
  return (
    <section className="tc-stok" data-rahat={rahat ? '' : undefined}>
      <SayfaBasi baslik="Malzemeler" aciklama={l.data?.toplam !== null && l.data ? (kartlar ? `${l.data.toplam} stoklanır malzeme kartı; stoğu olmayanlar 0 görünür.` : `${l.data.toplam} malzemenin stoğu ya da stok ayarı var. Stoğu olmayan kart için Bütün kartlar.`) : 'Malzeme başına stok.'}
        sag={<>
          {malKabul && <Link to="/stok/mal-kabul"><Dugme tur="birincil" simge="truck">Mal kabul</Dugme></Link>}
          <EtiketMerkeziDugmesi tur="malzeme" simge="scan" idler={(l.data?.satirlar ?? []).map((m) => m.malzemeId)}>Etiketler</EtiketMerkeziDugmesi>
          <Dugme simge="download" disabled={!l.data?.satirlar.length} yukleniyor={indiriliyor} onClick={() => void indir()}>CSV</Dugme>
          <Link to="/malzemeler/yeni"><Dugme simge="layers">Malzeme kartı aç</Dugme></Link>
          {malKabul && <Menu etiket="Malzemeler: diğer işlemler" ipucu="Diğer işlemler" ogeler={[{ anahtar: 'baslangic', baslik: 'Başlangıç stoğu yükle (Excel)', simge: 'upload', sec: () => { void yonlendir('/stok/baslangic-stogu'); } }]} />}
        </>} />
      <Sekmeler etiket="Malzemeler bölümleri" sekmeler={[{ anahtar: 'liste', baslik: 'Stok listesi', simge: 'layers' }, { anahtar: 'olcu', baslik: 'Ölçüyle ara', simge: 'ruler' }]} secili="liste" sec={(b) => { if (b === 'olcu') bolumSec(); }} />
      <MalzemeSekmeleri secili="malzemeler" metin={arama} />
      <Kart>
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} /> : (
          <StokIzgarasi anahtar="stok:malzemeler" sayfali csvYok etiket="Malzeme stokları" sutunlar={sutunlar} satirlar={l.data?.satirlar ?? []} satirAnahtari={(m) => m.malzemeId} mesgul={l.isPending}
            satirSec={(m) => { void yonlendir(`/stok/malzemeler/${m.malzemeId}`); }} bosMesaj={kartlar ? 'Malzeme kartı yok; kartı Malzemeler sayfasında açın.' : 'Bu süzgece uyan malzeme yok. Stoğu olmayan kartlar Bütün kartlar süzgecinde.'}
            siralama={liste.siralama} siralamaDegistir={liste.siralamaDegistir} toplu={{ eylemler: topluEylemler }}
            gizle={(a) => { if (GIZLENEBILIR.some((g) => g.anahtar === a) && !secim.gizli.has(a)) secim.degistir(a as GizlenebilirSutun); }}
            gorunumler={{
              hazir: suzgecler.map((g) => ({ ad: g.ad, deger: g.deger, sayi: g.sayi ?? null, etkin: (kartlar ? 'kartlar' : liste.suzgecler.durum) === g.deger })),
              simdiki: () => (kartlar ? 'kartlar' : liste.suzgecler.durum),
              uygula: durumSec,
            }}
            arac={{
              arama: { deger: arama, degistir: setArama, etiket: 'Ara', yerTutucu: 'Ad, stok kodu, statü, konum kodu, parti no ya da kart numarası' },
              sag: <>
                <SutunSecici {...secim} />
                <Dugme simge="expand" aria-pressed={rahat} onClick={() => rahatYaz(!rahat)}>Rahat</Dugme>
                <Secim etiket="Sayfa boyu" value={String(liste.sayfaBoyu ?? SAYFA_BOYLARI[0])} onChange={(e) => liste.sayfaBoyuDegistir(Number(e.target.value))}
                  secenekler={SAYFA_BOYLARI.map((b) => ({ deger: String(b), baslik: String(b) }))} />
              </>,
            }}
            {...(l.data ? { sayfalama: { sayfa: l.data.sayfa, sayfaBoyu: l.data.sayfaBoyu, toplam: l.data.toplam, degistir: liste.sayfaDegistir } } : {})} />
        )}
      </Kart>
      {hizli && <HizliIslem tur={hizli.tur} m={hizli.m} kapat={() => setHizli(null)} />}
    </section>
  );
}
