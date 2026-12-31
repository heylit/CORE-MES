import { Link } from 'react-router-dom';
import type { GidecekSatiri, IhtiyacOzeti } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../../ortak/arayuz/telefon.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { useGidecekOkumasi } from './okumalar.ts';
import { birimli } from './sayilar.ts';

const gunMetni = (x: GidecekSatiri): string => (x.gun !== null ? tarihMetni(x.gun) : x.verilecek === null ? '—' : 'Planda değil');
const miktarMetni = (m: string | null, birim: string | null): string => (m === null ? '—' : birimli(m, birim));

// Telefonda gün işin altına, ayrılan verilecek miktarın altına iner: iki sütun kalır.
const sutunlar = (birim: string | null, ihtiyacli: boolean, emirAcar: boolean, telefon: boolean): readonly Sutun<GidecekSatiri>[] => [
  { anahtar: 'emir', baslik: 'İş', hucre: (x) => (
    <span className="tc-ms-iki">
      {emirAcar ? <Link className="tc-ms-bag tc-ms-mono" to={`/uretim-emirleri/${String(x.emirId)}`}>{x.emirNo ?? `#${String(x.emirId)}`}</Link> : <span className="tc-ms-mono">{x.emirNo ?? `#${String(x.emirId)}`}</span>}
      {x.urunler.length > 0 && <small><span className="tc-ms-mono">{x.urunler.join(', ')}</span> için</small>}
      {telefon && ihtiyacli && <small>{gunMetni(x)}</small>}
    </span>
  ) },
  ...(ihtiyacli && telefon ? [
    { anahtar: 'verilecek', baslik: 'Verilecek', hizala: 'sag' as const, hucre: (x: GidecekSatiri) => <span className="tc-ms-iki">{miktarMetni(x.verilecek, birim)}<small>{`ayrılan ${miktarMetni(x.ayrilan, birim)}`}</small></span> },
  ] : ihtiyacli ? [
    { anahtar: 'gun', baslik: 'Gereken gün', kirilmaz: true, hucre: gunMetni },
    { anahtar: 'verilecek', baslik: 'Verilecek', hizala: 'sag' as const, hucre: (x: GidecekSatiri) => miktarMetni(x.verilecek, birim) },
  ] : []),
  ...(ihtiyacli && telefon ? [] : [{ anahtar: 'ayrilan', baslik: 'Ayrılan', hizala: 'sag' as const, hucre: (x: GidecekSatiri) => miktarMetni(x.ayrilan, birim) }]),
];

function ozetMetni(i: IhtiyacOzeti, birim: string | null): string {
  const m = (x: string) => birimli(x, birim);
  const arz = [
    i.serbest === null ? 'Serbest stok bilinmiyor' : `Serbest ${m(i.serbest)}`,
    ...(i.siparis === null ? [] : [`siparişte ${m(i.siparis)}`]),
    ...(Number(i.fasonda ?? 0) > 0 ? [`fasonda ${m(i.fasonda!)}`] : []),
  ].join(', ');
  const eksik = i.eksik === null ? ' Eksik hesaplanamadı.'
    : `${Number(i.kritikPayi ?? 0) > 0 ? ` Eksiğin ${m(i.kritikPayi!)} kadarı kritik seviye için.` : ''}${Number(i.eksik) > 0 && i.eksikTarihi !== null ? ` Malzeme ${tarihMetni(i.eksikTarihi)} gününde yetmiyor.` : ''}`;
  return `Bütün açık işlere ${m(i.verilecek)} verilecek. ${arz}.${eksik}`;
}

// Malzemenin gideceği işler ve toplam eksik. Hesap bütün açık işleri açar: yalnız sekme açılınca okunur, sekmenin gerisi beklemez, hatası
// öteki bölümleri düşürmez.
export function Gidecek({ malzemeId, birim }: { malzemeId: number; birim: string | null }) {
  const yetki = useYetki();
  const telefon = useTelefon();
  const g = useGidecekOkumasi(malzemeId);
  if (g.isPending) return <Kart baslik="Gidecek" simge="route"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (g.isError) return <Kart baslik="Gidecek" simge="route"><DurumKutusu durum="hata" mesaj={hataIletisi(g.error, 'Gideceği işler okunamadı')} yenile={() => { void g.refetch(); }} /></Kart>;
  const { ihtiyacDurumu, ihtiyac: i, hesapsizIs, satirlar } = g.data;
  const okundu = ihtiyacDurumu === 'okundu';
  const eksik = i?.eksik ?? null;
  return (
    <Kart
      baslik="Gidecek" simge="route"
      sag={eksik === null ? undefined : Number(eksik) > 0 ? <Rozet ton="hata">{`Eksik ${birimli(eksik, birim)}`}</Rozet> : <Rozet ton="tamam">Eksik yok</Rozet>}
    >
      <p className="tc-ms-not tc-ms-tablo-ustu">
        {ihtiyacDurumu === 'yetki-yok' && 'Yalnız ayrılan miktar görünür. İhtiyaç ve eksik, Planlama yetkisiyle görünür.'}
        {ihtiyacDurumu === 'okunamadi' && 'İhtiyaç okunamadı; yalnız ayrılan miktar görünür.'}
        {okundu && (i === null ? 'Bütün açık işlerde bu malzemeye ihtiyaç yok.' : ozetMetni(i, birim))}
        {okundu && (hesapsizIs ?? 0) > 0 && ` Malzemesi tanımsız ${String(hesapsizIs)} açık iş hesapta yok.`}
      </p>
      <Tablo
        etiket="Malzemenin gideceği işler" sutunlar={sutunlar(birim, okundu, yetki.var('sayfa.uretim-emirleri'), telefon)} satirlar={satirlar} satirAnahtari={(x) => x.emirId}
        bosMesaj={okundu ? 'Bu malzemeyi bekleyen açık iş yok.' : 'Bu malzeme hiçbir açık işe ayrılmamış.'}
      />
    </Kart>
  );
}
