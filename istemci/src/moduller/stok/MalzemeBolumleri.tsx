import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { BakiyeSatiri, HareketlerCevabi, MalzemeAyrintiCevabi, MalzemeFisleriCevabi, MalzemeFisiListeSatiri, RefakatKartlariCevabi, RefakatKartlariSatiri, SonDuzeltmelerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet, Sekmeler, Tablo, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birimliMiktar, miktarMetni, SAYIM_KAYNAGI, zamanMetni } from './gorunum.ts';
import { HareketTablosu } from './Hareketler.tsx';
import { SonPartiler } from './MalzemeAyrinti.tsx';
import { ayrintiYolu, FisTuruRozeti } from './MalzemeFisleri.tsx';
import { MalzemeMalKabulleri } from './MalzemeMalKabulleri.tsx';
import { hataMetni } from './ortak.tsx';
import { farkMetni, TekKisiRozeti } from './SayimOnaylari.tsx';

// 4470: malzeme içi bölümler. Özet bugünkü ayrıntı kartlarıdır; ötekiler kendi tam tablosudur. Sayım, malzeme akışı ve
// belgeler uçtan malzemeye süzülmüş gelir (malzemeId).
export const MALZEME_BOLUMLERI = ['ozet', 'konumlar', 'hareketler', 'transferler', 'sayim', 'akis', 'belgeler', 'partiler'] as const;
export type MalzemeBolumu = (typeof MALZEME_BOLUMLERI)[number];

export function MalzemeOzetSeridi({ m }: { m: MalzemeAyrintiCevabi }) {
  const s = m.satir;
  const rezerve = m.rezerveler.reduce((t, r) => t + Number(r.miktar), 0);
  const kutular: [string, ReactNode][] = [
    ['Toplam', birimliMiktar(s.toplam, s.birim)],
    ['Kullanılabilir', birimliMiktar(s.serbest, s.birim)],
    ['Rezerve', birimliMiktar(String(rezerve), s.birim)],
    ['Kritik seviye', s.kritikSeviye === null ? '—' : birimliMiktar(s.kritikSeviye, s.birim)],
    ['Konum', String(s.konumSayisi)],
    ['Son hareket', s.sonHareket === null ? '—' : zamanMetni(s.sonHareket)],
  ];
  return (
    <dl className="tc-stok-ozet-serit">
      {kutular.map(([a, d]) => <div key={a}><dt>{a}</dt><dd>{d}</dd></div>)}
    </dl>
  );
}

// Sayım sekmesi yalnız düzeltme ucunu okuyana (stok.sayim ya da stok.sayim-onayla) görünür; öteki sekmeler stok okumasıyla açılır.
export function malzemeSekmeleri(m: MalzemeAyrintiCevabi, sayimGorur = false): Sekme<MalzemeBolumu>[] {
  return [
    { anahtar: 'ozet', baslik: 'Özet', simge: 'dash' },
    { anahtar: 'konumlar', baslik: 'Konumlar', simge: 'target', sayi: new Set(m.bakiyeler.map((b) => b.konumId)).size },
    { anahtar: 'hareketler', baslik: 'Hareketler', simge: 'sort' },
    { anahtar: 'transferler', baslik: 'Transferler', simge: 'pallet' },
    ...(sayimGorur ? [{ anahtar: 'sayim' as const, baslik: 'Sayım', simge: 'check' as const }] : []),
    { anahtar: 'akis', baslik: 'Malzeme akışı', simge: 'route' },
    { anahtar: 'belgeler', baslik: 'Belgeler', simge: 'file' },
    { anahtar: 'partiler', baslik: 'Partiler', simge: 'tag' },
  ];
}

// Yatay şeritte simge yok: bölümler 1280'de tek satıra sığsın, etkin çizgi kendi sekmesinin altında kalsın.
export function MalzemeBolumSecici({ sekmeler, secili, sec, ad }: { sekmeler: Sekme<MalzemeBolumu>[]; secili: MalzemeBolumu; sec: (b: MalzemeBolumu) => void; ad: string }) {
  return <Sekmeler etiket={`${ad} bölümleri`} sekmeler={sekmeler.map(({ simge: _s, ...x }) => x)} secili={secili} sec={sec} />;
}

function Konumlar({ m }: { m: MalzemeAyrintiCevabi }) {
  const sutunlar: Sutun<BakiyeSatiri>[] = [
    { anahtar: 'konum', baslik: 'Konum', mono: true, sabit: 'sol', hucre: (b) => <Link to={`/stok/konumlar/${b.konumId}`}>{b.konumKod}</Link>, csv: (b) => b.konumKod },
    { anahtar: 'zemin', baslik: 'Yer', mono: true, hucre: (b) => b.zemin ?? '—' },
    { anahtar: 'parti', baslik: 'Parti', kes: true, hucre: (b) => b.partiEtiketi ?? 'Parti bilinmiyor' },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (b) => <strong>{miktarMetni(b.miktar)}</strong> },
    { anahtar: 'gelis', baslik: 'Konuma geliş', kirilmaz: true, hucre: (b) => (b.konumaGelis ? zamanMetni(b.konumaGelis) : '—') },
  ];
  return <Kart baslik="Bulunduğu konumlar"><Tablo etiket="Konumlar" kip="kayit" sutunlar={sutunlar} satirlar={m.bakiyeler} satirAnahtari={(b) => b.id} bosMesaj="Bu malzeme hiçbir konumda yok." /></Kart>;
}

function Hareketler({ id, tur }: { id: number; tur?: 'transfer' }) {
  const h = useQuery({ queryKey: [...anahtarlar.hepsi, 'malzeme-hareket', id, tur ?? ''], queryFn: () => api.get<HareketlerCevabi>(`/stok/hareketler?malzemeId=${id}${tur ? `&tur=${tur}` : ''}&sayfaBoyu=50`) });
  const baslik = tur ? 'Transferler' : 'Bütün hareketler';
  if (h.isError) return <Kart baslik={baslik}><DurumKutusu durum="hata" mesaj={hataMetni(h.error)} yenile={() => void h.refetch()} /></Kart>;
  return <Kart baslik={baslik} sag={<Link to={`/stok?bolum=yapilanlar&malzemeId=${id}${tur ? `&tur=${tur}` : ''}`}>CSV ve süzgeç</Link>}>{h.isPending ? <DurumKutusu durum="yukleniyor" /> : <HareketTablosu satirlar={h.data.satirlar} saatle />}</Kart>;
}

type DuzeltmeSatiri = SonDuzeltmelerCevabi['satirlar'][number];
function Sayimlar({ id }: { id: number }) {
  const l = useQuery({ queryKey: anahtarlar.liste('sayim-duzeltmeleri', { gun: 90, malzemeId: id }), queryFn: () => api.get<SonDuzeltmelerCevabi>(`/stok/sayim-duzeltmeleri?gun=90&malzemeId=${id}`) });
  const sutunlar: Sutun<DuzeltmeSatiri>[] = [
    { anahtar: 'fis', baslik: 'Fiş', mono: true, sabit: 'sol', hucre: (h) => h.fisNo ?? `#${h.hareketId}` },
    { anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, hucre: (h) => zamanMetni(h.zaman) },
    { anahtar: 'goz', baslik: 'Göz', mono: true, hucre: (h) => <Link to={`/stok/konumlar/${h.konumId}`}>{h.konumKod}</Link>, csv: (h) => h.konumKod },
    { anahtar: 'parti', baslik: 'Parti', kes: true, hucre: (h) => h.partiEtiketi ?? '—' },
    { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', hucre: (h) => <strong>{farkMetni(h.fark)}</strong> },
    { anahtar: 'kaynak', baslik: 'Kaynak', hucre: (h) => SAYIM_KAYNAGI[h.kaynak] },
    { anahtar: 'kim', baslik: 'Sayan / onaylayan', kes: true, hucre: (h) => [h.sayanAd ?? '—', h.onaylayanAd ?? 'eşik içi'].join(' / ') },
    { anahtar: 'durum', baslik: '', hucre: (h) => <span className="tc-stok-iki-satir">{h.dortGozsuz && <TekKisiRozeti />}{h.geriAlindi && <Rozet ton="pasif">Geri alındı</Rozet>}</span> },
  ];
  return (
    <Kart baslik="Sayım düzeltmeleri (son 90 gün)" sag={<Link to="/stok?pencere=sayim">Sayım ve düzeltme</Link>}>
      {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
        : l.isPending ? <DurumKutusu durum="yukleniyor" />
        : <Tablo etiket="Sayım düzeltmeleri" kip="kayit" sutunlar={sutunlar} satirlar={l.data.satirlar} satirAnahtari={(h) => h.hareketId} bosMesaj="Son 90 günde bu malzemede sayım düzeltmesi yok." />}
    </Kart>
  );
}

const KART_DURUMU = (k: RefakatKartlariSatiri) => (k.refakat.durum === 'iptal' ? 'İptal' : k.refakat.birlestigi ? 'Birleşti' : 'Açık');
function Akis({ id }: { id: number }) {
  const l = useQuery({ queryKey: anahtarlar.liste('refakat-kartlari', { durum: 'tumu', malzemeId: id }), queryFn: () => api.get<RefakatKartlariCevabi>(`/stok/refakat-kartlari?durum=tumu&malzemeId=${id}`) });
  const sutunlar: Sutun<RefakatKartlariSatiri>[] = [
    { anahtar: 'kart', baslik: 'Kart', mono: true, sabit: 'sol', hucre: (k) => <Link to={`/stok?bolum=yapilanlar&liste=akis&kart=${k.refakat.id}`}>{k.refakat.etiket}</Link>, csv: (k) => k.refakat.etiket },
    { anahtar: 'emir', baslik: 'Emir', mono: true, hucre: (k) => k.refakat.emirNo ?? '—' },
    { anahtar: 'urun', baslik: 'Ürün', kes: true, hucre: (k) => k.urun?.ad ?? '—' },
    { anahtar: 'lot', baslik: 'Lot', mono: true, hucre: (k) => k.refakat.lotNo ?? 'Lot bekliyor' },
    { anahtar: 'verilen', baslik: 'Verilen', hizala: 'sag', hucre: (k) => miktarMetni(k.refakat.verilen) },
    { anahtar: 'durum', baslik: 'Durum', hucre: (k) => <Rozet ton={k.refakat.durum === 'iptal' ? 'pasif' : 'bilgi'}>{KART_DURUMU(k)}</Rozet>, csv: KART_DURUMU },
    { anahtar: 'zaman', baslik: 'Açılış', kirilmaz: true, hucre: (k) => zamanMetni(k.refakat.kayitZamani) },
  ];
  return (
    <Kart baslik="Malzeme akışı (refakat kartları)" sag={<Link to="/stok?bolum=yapilanlar&liste=akis">Bütün kartlar</Link>}>
      {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
        : l.isPending ? <DurumKutusu durum="yukleniyor" />
        : <Tablo etiket="Malzeme akışı" kip="kayit" sutunlar={sutunlar} satirlar={l.data.kartlar} satirAnahtari={(k) => k.refakat.id} bosMesaj="Bu malzemeyle açılmış refakat kartı yok." />}
    </Kart>
  );
}

// Mal kabuller yukarıda kendi ayrıntısıyla durur; burada malzemenin öteki belgeleri (fiş, teslim fişi, toplama, hareket fişi değil).
function Fisler({ id }: { id: number }) {
  const l = useQuery({ queryKey: anahtarlar.liste('malzeme-fisleri', { malzemeId: id }), queryFn: () => api.get<MalzemeFisleriCevabi>(`/stok/malzeme-fisleri?malzemeId=${id}&sayfaBoyu=50`) });
  const satirlar = (l.data?.satirlar ?? []).filter((f) => f.tur !== 'mal_kabul');
  const sutunlar: Sutun<MalzemeFisiListeSatiri>[] = [
    { anahtar: 'no', baslik: 'Belge no', mono: true, sabit: 'sol', hucre: (f) => <Link to={ayrintiYolu(f)}>{f.no}</Link>, csv: (f) => f.no },
    { anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, hucre: (f) => zamanMetni(f.acilis) },
    { anahtar: 'tur', baslik: 'Tür', hucre: (f) => <FisTuruRozeti tur={f.tur} /> },
    { anahtar: 'satir', baslik: 'Satır', hizala: 'sag', hucre: (f) => f.satirSayisi },
  ];
  return (
    <Kart baslik="Fişler ve belgeler" sag={<Link to="/stok?bolum=yapilanlar&liste=belgeler">Bütün belgeler</Link>}>
      {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
        : l.isPending ? <DurumKutusu durum="yukleniyor" />
        : <Tablo etiket="Fişler ve belgeler" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(f) => `${f.tur}-${f.id}`} bosMesaj="Bu malzemenin fişi yok." />}
    </Kart>
  );
}

export function MalzemeBolumIcerigi({ bolum, id, m }: { bolum: Exclude<MalzemeBolumu, 'ozet'>; id: number; m: MalzemeAyrintiCevabi }) {
  if (bolum === 'konumlar') return <Konumlar m={m} />;
  if (bolum === 'hareketler') return <Hareketler id={id} />;
  if (bolum === 'transferler') return <Hareketler id={id} tur="transfer" />;
  if (bolum === 'sayim') return <Sayimlar id={id} />;
  if (bolum === 'akis') return <Akis id={id} />;
  if (bolum === 'belgeler') return <><MalzemeMalKabulleri malzemeId={id} /><Fisler id={id} /></>;
  return <SonPartiler malzemeId={id} />;
}
