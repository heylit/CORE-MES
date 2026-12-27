import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { GidecekCevabi, GidecekSatiri, IhtiyacOzeti } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni, tarihMetni } from './gorunum.ts';

const sutunlar = (birim: string | null, ihtiyacli: boolean, emirAcar: boolean): readonly Sutun<GidecekSatiri>[] => [
  { anahtar: 'emir', baslik: 'İş', hucre: (x) => (
    <span className="tc-miz-iki">
      {emirAcar ? <Link className="tc-miz-bag tc-miz-mono" to={`/uretim-emirleri/${String(x.emirId)}`}>{x.emirNo ?? `#${String(x.emirId)}`}</Link> : <span className="tc-miz-mono">{x.emirNo ?? `#${String(x.emirId)}`}</span>}
      {x.urunler.length > 0 && <small><span className="tc-miz-mono">{x.urunler.join(', ')}</span> için</small>}
    </span>
  ) },
  ...(ihtiyacli ? [
    { anahtar: 'gun', baslik: 'Gereken gün', kirilmaz: true, hucre: (x: GidecekSatiri) => (x.gun !== null ? tarihMetni(x.gun) : x.verilecek === null ? '—' : 'Planda değil') },
    { anahtar: 'verilecek', baslik: 'Verilecek', hizala: 'sag' as const, hucre: (x: GidecekSatiri) => (x.verilecek === null ? '—' : miktarMetni(x.verilecek, birim)) },
  ] : []),
  { anahtar: 'ayrilan', baslik: 'Ayrılan', hizala: 'sag', hucre: (x) => (x.ayrilan === null ? '—' : miktarMetni(x.ayrilan, birim)) },
];

function ozetMetni(i: IhtiyacOzeti, birim: string | null): string {
  const m = (x: string) => miktarMetni(x, birim);
  const arz = [
    i.serbest === null ? 'Serbest stok bilinmiyor' : `Serbest ${m(i.serbest)}`,
    ...(i.siparis === null ? [] : [`siparişte ${m(i.siparis)}`]),
    ...(Number(i.fasonda ?? 0) > 0 ? [`fasonda ${m(i.fasonda!)}`] : []),
  ].join(', ');
  const eksik = i.eksik === null ? ' Eksik hesaplanamadı.'
    : `${Number(i.kritikPayi ?? 0) > 0 ? ` Eksiğin ${m(i.kritikPayi!)} kadarı kritik seviye için.` : ''}${Number(i.eksik) > 0 && i.eksikTarihi !== null ? ` Malzeme ${tarihMetni(i.eksikTarihi)} gününde yetmiyor.` : ''}`;
  return `Bütün açık işlere ${m(i.verilecek)} verilecek. ${arz}.${eksik}`;
}

// Hesap bütün açık işleri açar; bölüm sayfadan sonra gelir, hatası sayfanın geri kalanını düşürmez.
export function Gidecek({ malzemeId, birim }: { malzemeId: number; birim: string | null }) {
  const yetki = useYetki();
  const g = useQuery({ queryKey: anahtarlar.gidecek(malzemeId), queryFn: () => api.get<GidecekCevabi>(`/malzeme-izi/malzemeler/${String(malzemeId)}/gidecek`) });
  if (g.isPending) return <Kart baslik="Gidecek" simge="route"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (g.isError) return <Kart baslik="Gidecek" simge="route"><DurumKutusu durum="hata" yenile={() => { void g.refetch(); }} /></Kart>;
  const { ihtiyacDurumu, ihtiyac: i, hesapsizIs, satirlar } = g.data;
  const okundu = ihtiyacDurumu === 'okundu';
  const eksik = i?.eksik ?? null;
  return (
    <Kart
      baslik="Gidecek" simge="route"
      sag={eksik === null ? undefined : Number(eksik) > 0 ? <Rozet ton="hata">{`Eksik ${miktarMetni(eksik, birim)}`}</Rozet> : <Rozet ton="tamam">Eksik yok</Rozet>}
    >
      <p className="tc-miz-not tc-miz-gidecek-not">
        {ihtiyacDurumu === 'yetki-yok' && 'Yalnız ayrılan miktar görünür. İhtiyaç ve eksik, Planlama yetkisiyle görünür.'}
        {ihtiyacDurumu === 'okunamadi' && 'İhtiyaç okunamadı; yalnız ayrılan miktar görünür.'}
        {okundu && (i === null ? 'Bütün açık işlerde bu malzemeye ihtiyaç yok.' : ozetMetni(i, birim))}
        {okundu && (hesapsizIs ?? 0) > 0 && ` Malzemesi tanımsız ${String(hesapsizIs)} açık iş hesapta yok.`}
      </p>
      <Tablo
        etiket="Malzemenin gideceği işler" sutunlar={sutunlar(birim, okundu, yetki.var('sayfa.uretim-emirleri'))} satirlar={satirlar} satirAnahtari={(x) => x.emirId}
        bosMesaj={okundu ? 'Bu malzemeyi bekleyen açık iş yok.' : 'Bu malzeme hiçbir açık işe ayrılmamış.'}
      />
    </Kart>
  );
}
