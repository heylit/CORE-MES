import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { MalzemeSiralamaAlani, MalzemelerCevabi, MalzemeStokSatiri, PanelCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, Menu, Pencere, Secim, Sekmeler, tabloCsvSatirlari, useBildirim } from '../../ortak/arayuz/index.ts';
import { StokKontrol } from './StokKontrol.tsx';
import { api } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { STOK_DURUMLARI } from './gorunum.ts';
import { EtiketMerkeziDugmesi, etiketMerkeziAdresi, useEtiketMerkezi } from './Etiketler.tsx';
import { CSV_AZAMI_SATIR, tumSatirlar } from './Hareketler.tsx';
import { MalzemeSekmeleri, malzemeTuruOku } from './MalzemeSekmeleri.tsx';
import { TurListesi } from './TurListesi.tsx';
import { SahipsizStatulu } from './SahipsizStatulu.tsx';
import { DefterFarklari } from './DefterFarklari.tsx';
import { BaslangicStogu } from './BaslangicStogu.tsx';
import { GIZLENEBILIR, SutunSecici, malzemeSutunlari, useSutunSecimi, type GizlenebilirSutun } from './MalzemeTablosu.tsx';
import { StokIzgarasi, type StokGorunumleri } from './StokIzgarasi.tsx';
import { HizliIslem, SatirEylemleri, type HizliIslemTuru } from './HizliIslem.tsx';
import { SayfaBasi, hataMetni, useIslem } from './ortak.tsx';
import './stok.css';

const SAYFA_BOYLARI = [50, 100, 200] as const;
// Sözleşmedeki MALZEME_SIRALAMA_ALANLARI'ndan ekranda sıralananlar (istemci paylaşılanı yalnız tip olarak ithal eder). `malzeme` yoktur:
// sunucu onu kart numarasıyla dizer, sütun ise adı gösterir.
const SIRALAMA_ALANLARI = ['toplam', 'serbest', 'kritik', 'son'] as const satisfies readonly MalzemeSiralamaAlani[];
const CSV_ADI = 'stok-malzemeler';
// 4470: eski Sahipsiz statülü ve Defter farkları sayfaları Malzemeler'in görünümüdür; kendi uçlarıyla kendi tablosunu açar.
const OZEL_GORUNUMLER = ['sahipsiz', 'defter'] as const;
type OzelGorunum = (typeof OZEL_GORUNUMLER)[number];
const OZEL_ACIKLAMA: Record<OzelGorunum, string> = {
  sahipsiz: "Statüde duran ama açık hiçbir emre ayrılmamış malzeme. Bitmiş işten artan parçayı başka iş yalnız Planlama ya da müdür onayıyla kullanır; ötekini bir emre ayırmak için malzeme ayrıntısında Rezerve et. Red stok burada görünmez. Altta aynı stoğun emirlerle karşılaştırması var.",
  defter: 'Her gece bakiye, hareket defterinin toplamıyla karşılaştırılır. Fark burada görünür; düzeltme sayım ya da geri almayla yapılır.',
};
// Görünüm değişince süzgeç, kapsam ve sayfa sıfırlanır; arama metni ve sıralama kalır.
export function gorunumAdresi(onceki: URLSearchParams, d: string): URLSearchParams {
  const q = new URLSearchParams(onceki);
  for (const k of ['gorunum', 'durum', 'kapsam', 'sayfa']) q.delete(k);
  if ((OZEL_GORUNUMLER as readonly string[]).includes(d)) q.set('gorunum', d);
  else if (d === 'kartlar') q.set('kapsam', 'kartlar');
  else if (d) q.set('durum', d);
  return q;
}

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
  const tur = malzemeTuruOku(adres.get('tur'));
  if (tur) return <TurListesi liste={tur} />;
  return <MalzemeListesi bolumSec={() => setAdres({ bolum: 'olcu' }, { replace: true })} />;
}

function MalzemeListesi({ bolumSec }: { bolumSec: () => void }) {
  const yonlendir = useNavigate();
  const { bildir } = useBildirim();
  const malKabul = useIslem('stok.giris');
  const defterGorur = useIslem('stok.eksi-onayla');
  const [adres, adresYaz] = useSearchParams();
  const istenen = adres.get('gorunum');
  const ozel: OzelGorunum | null = istenen === 'sahipsiz' || (istenen === 'defter' && defterGorur) ? istenen : null;
  // 4470 D8: başlangıç stoğu Diğer işlemler'den yan pencerede açılır (eski /stok/baslangic-stogu buraya yönlenir).
  const baslangic = adres.get('pencere') === 'baslangic';
  const baslangicAc = (ac: boolean) => { const y = new URLSearchParams(adres); if (ac) y.set('pencere', 'baslangic'); else y.delete('pencere'); adresYaz(y, { replace: true }); };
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
  const l = useQuery({ enabled: ozel === null, queryKey: anahtarlar.liste('malzemeler', liste.sorgu), queryFn: () => api.get<MalzemelerCevabi>(`/stok/malzemeler${sorguMetni(liste.sorgu)}`) });
  const p = useQuery({ queryKey: [...anahtarlar.hepsi, 'panel'], queryFn: () => api.get<PanelCevabi>('/stok/panel') });
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  // Durum süzgeci görünüm sekmesidir (3911 b): seçim adreste kalır, sayısı paneldendir.
  const suzgecler = [
    { deger: '', ad: 'Tümü', sayi: p.data?.malzemeCesidi },
    { deger: 'kritik', ad: 'Kritik', sayi: p.data?.kritik },
    { deger: 'eksi', ad: 'Eksi bakiye', sayi: p.data?.eksi },
    { deger: 'kabulde', ad: 'Rafa yerleşmemiş', sayi: p.data?.kabulde },
    { deger: 'statulu', ad: 'Statülü' },
    { deger: 'sahipsiz', ad: 'Sahipsiz statülü' },
    ...(defterGorur ? [{ deger: 'defter', ad: 'Defter farkı' }] : []),
    { deger: 'kartlar', ad: 'Bütün kartlar' },
  ];
  const kartlar = liste.suzgecler.kapsam === 'kartlar';
  const simdiki = ozel ?? (kartlar ? 'kartlar' : liste.suzgecler.durum);
  const durumSec = (d: unknown) => {
    if (typeof d === 'string' && suzgecler.some((g) => g.deger === d)) adresYaz(gorunumAdresi(adres, d), { replace: true });
  };
  const gorunumler: StokGorunumleri = {
    hazir: suzgecler.map((g) => ({ ad: g.ad, deger: g.deger, sayi: g.sayi ?? null, etkin: simdiki === g.deger })),
    simdiki: () => simdiki,
    uygula: durumSec,
  };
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
      <SayfaBasi baslik="Malzemeler" aciklama={ozel ? OZEL_ACIKLAMA[ozel] : l.data?.toplam !== null && l.data ? (kartlar ? `${l.data.toplam} stoklanır malzeme kartı; stoğu olmayanlar 0 görünür.` : `${l.data.toplam} malzemenin stoğu ya da stok ayarı var. Stoğu olmayan kart için Bütün kartlar.`) : 'Malzeme başına stok.'}
        sag={<>
          {malKabul && <Link to="/stok/mal-kabul"><Dugme tur="birincil" simge="truck">Mal kabul</Dugme></Link>}
          <EtiketMerkeziDugmesi tur="malzeme" simge="scan" idler={(l.data?.satirlar ?? []).map((m) => m.malzemeId)}>Etiketler</EtiketMerkeziDugmesi>
          <Dugme simge="download" disabled={!l.data?.satirlar.length} yukleniyor={indiriliyor} onClick={() => void indir()}>CSV</Dugme>
          <Link to="/malzemeler/yeni"><Dugme simge="layers">Malzeme kartı aç</Dugme></Link>
          {malKabul && <Menu etiket="Malzemeler: diğer işlemler" ipucu="Diğer işlemler" ogeler={[{ anahtar: 'baslangic', baslik: 'Başlangıç stoğu yükle (Excel)', simge: 'upload', sec: () => baslangicAc(true) }]} />}
        </>} />
      <Sekmeler etiket="Malzemeler bölümleri" sekmeler={[{ anahtar: 'liste', baslik: 'Stok listesi', simge: 'layers' }, { anahtar: 'olcu', baslik: 'Ölçüyle ara', simge: 'ruler' }]} secili="liste" sec={(b) => { if (b === 'olcu') bolumSec(); }} />
      <MalzemeSekmeleri secili="" metin={arama} />
      {ozel === 'sahipsiz' ? <SahipsizStatulu gorunumler={gorunumler} /> : ozel === 'defter' ? <DefterFarklari gorunumler={gorunumler} /> : <Kart>
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} /> : (
          <StokIzgarasi anahtar="stok:malzemeler" sayfali csvYok etiket="Malzeme stokları" sutunlar={sutunlar} satirlar={l.data?.satirlar ?? []} satirAnahtari={(m) => m.malzemeId} mesgul={l.isPending}
            satirSec={(m) => { void yonlendir(`/stok/malzemeler/${m.malzemeId}`); }} bosMesaj={kartlar ? 'Malzeme kartı yok; kartı Malzemeler sayfasında açın.' : 'Bu süzgece uyan malzeme yok. Stoğu olmayan kartlar Bütün kartlar süzgecinde.'}
            {...(kartlar ? {} : { siralama: liste.siralama, siralamaDegistir: liste.siralamaDegistir })} toplu={{ eylemler: topluEylemler }}
            gizle={(a) => { if (GIZLENEBILIR.some((g) => g.anahtar === a) && !secim.gizli.has(a)) secim.degistir(a as GizlenebilirSutun); }}
            gorunumler={gorunumler}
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
      </Kart>}
      {hizli && <HizliIslem tur={hizli.tur} m={hizli.m} kapat={() => setHizli(null)} />}
      {baslangic && <Pencere acik kapat={() => baslangicAc(false)} baslik="Başlangıç stoğu" tur="yan" genis><BaslangicStogu /></Pencere>}
    </section>
  );
}
