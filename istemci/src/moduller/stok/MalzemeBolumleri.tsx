import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { BakiyeSatiri, HareketlerCevabi, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Sekmeler, Tablo, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birimliMiktar, miktarMetni, zamanMetni } from './gorunum.ts';
import { HareketTablosu } from './Hareketler.tsx';
import { SonPartiler } from './MalzemeAyrinti.tsx';
import { MalzemeMalKabulleri } from './MalzemeMalKabulleri.tsx';
import { hataMetni } from './ortak.tsx';

// 4470: malzeme içi bölümler. Özet bugünkü ayrıntı kartlarıdır; ötekiler kendi tam tablosudur. Malzeme fişleri, sayım ve
// malzeme akışı sekmeleri, uçları malzemeye göre süzünce (D4) eklenir; bugün süzgeçsiz uç başka malzemenin satırını da verir.
export const MALZEME_BOLUMLERI = ['ozet', 'konumlar', 'hareketler', 'transferler', 'belgeler', 'partiler'] as const;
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

export function malzemeSekmeleri(m: MalzemeAyrintiCevabi): Sekme<MalzemeBolumu>[] {
  return [
    { anahtar: 'ozet', baslik: 'Özet', simge: 'dash' },
    { anahtar: 'konumlar', baslik: 'Konumlar', simge: 'target', sayi: new Set(m.bakiyeler.map((b) => b.konumId)).size },
    { anahtar: 'hareketler', baslik: 'Hareketler', simge: 'sort' },
    { anahtar: 'transferler', baslik: 'Transferler', simge: 'pallet' },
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
  return <Kart baslik={baslik} sag={<Link to={`/stok/hareketler?malzemeId=${id}${tur ? `&tur=${tur}` : ''}`}>CSV ve süzgeç</Link>}>{h.isPending ? <DurumKutusu durum="yukleniyor" /> : <HareketTablosu satirlar={h.data.satirlar} saatle />}</Kart>;
}

export function MalzemeBolumIcerigi({ bolum, id, m }: { bolum: Exclude<MalzemeBolumu, 'ozet'>; id: number; m: MalzemeAyrintiCevabi }) {
  if (bolum === 'konumlar') return <Konumlar m={m} />;
  if (bolum === 'hareketler') return <Hareketler id={id} />;
  if (bolum === 'transferler') return <Hareketler id={id} tur="transfer" />;
  if (bolum === 'belgeler') return <MalzemeMalKabulleri malzemeId={id} />;
  return <SonPartiler malzemeId={id} />;
}
