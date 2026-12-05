import type { PpapIcerik } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { DurumKutusu, Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { SinifRozeti } from '../../studyo/SinifRozeti.tsx';
import { YOK, iki, trd } from '../bicim.ts';
import { grrDegeri, MSA_DURUMU, NUMUNE_KARARI, sinirMetni } from './ppap-kurallari.ts';
import { usePpapOgeIcerigi } from './veri.ts';

// 4206 D1a: PPAP öğesinin ayrıntısında o adımın gerçek verisi (1 balon listesi, 8 MSA, 14 numuneler). Öteki öğeler sonraki dilimlerde.
export const ICERIKLI_OGELER: ReadonlySet<number> = new Set([1, 8, 14]);

type Balon = Extract<PpapIcerik, { tur: 'resim' }>['balonlar'][number];
type Msa = Extract<PpapIcerik, { tur: 'msa' }>['calismalar'][number];
type Numune = Extract<PpapIcerik, { tur: 'numune' }>['numuneler'][number];

const BALON_SUTUNLARI: Sutun<Balon>[] = [
  { anahtar: 'no', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (b) => String(b.no) },
  { anahtar: 'nominal', baslik: 'Ölçü', hucre: (b) => b.nominal, kartta: true },
  { anahtar: 'sinir', baslik: 'Tolerans', kirilmaz: true, hucre: (b) => sinirMetni(b), kartta: true },
  { anahtar: 'tur', baslik: 'Tür', hucre: (b) => b.tur ?? YOK },
  {
    anahtar: 'sinif', baslik: 'Sınıf', kirilmaz: true, csv: (b) => b.sinif ?? (b.kritik ? 'Kritik' : ''),
    hucre: (b) => (b.sinif !== null ? <SinifRozeti sinif={b.sinif} /> : b.kritik ? <SinifRozeti sinif="Kritik" /> : YOK),
  },
];
const MSA_SUTUNLARI: Sutun<Msa>[] = [
  { anahtar: 'balon', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (c) => String(c.balonNo) },
  { anahtar: 'olcu', baslik: 'Ölçü', hucre: (c) => c.olcu ?? 'Balon kaldırıldı', kartta: true },
  { anahtar: 'alet', baslik: 'Alet', hucre: (c) => c.alet ?? YOK },
  {
    anahtar: 'grr', baslik: '%GRR', hizala: 'sag', kirilmaz: true, kartta: true,
    csv: (c) => { const g = grrDegeri(c); return g === null ? '' : `${iki(g.deger)} (${g.taban})`; },
    hucre: (c) => { const g = grrDegeri(c); return g === null ? YOK : <>{iki(g.deger)} <small className="km-ppap-grr-taban">{g.taban}</small></>; },
  },
  { anahtar: 'ndc', baslik: 'ndc', hizala: 'sag', kirilmaz: true, hucre: (c) => (c.ndc === null ? YOK : String(c.ndc)) },
  {
    anahtar: 'durum', baslik: 'Karar', kirilmaz: true, csv: (c) => (c.durum === null ? '' : MSA_DURUMU[c.durum].metin),
    hucre: (c) => (c.durum === null ? <Rozet ton="pasif" gorunum="cizgi">Değerlendirilmedi</Rozet> : <Rozet ton={MSA_DURUMU[c.durum].ton}>{MSA_DURUMU[c.durum].metin}</Rozet>),
  },
  { anahtar: 'tarih', baslik: 'Güncelleme', kirilmaz: true, hucre: (c) => trd(c.guncellendi) },
];
const NUMUNE_SUTUNLARI: Sutun<Numune>[] = [
  { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, mono: true, hucre: (n) => n.emirNo ?? YOK },
  { anahtar: 'op', baslik: 'Op', kirilmaz: true, hucre: (n) => String(n.opNo) },
  { anahtar: 'neden', baslik: 'Neden', hucre: (n) => n.neden, kartta: true },
  { anahtar: 'balon', baslik: 'Ölçüm sayısı', hizala: 'sag', kirilmaz: true, hucre: (n) => String(n.balonSayisi) },
  { anahtar: 'parca', baslik: 'Parça', hizala: 'sag', kirilmaz: true, hucre: (n) => (n.parcaSayisi === null ? YOK : String(n.parcaSayisi)) },
  {
    anahtar: 'karar', baslik: 'Karar', kirilmaz: true, csv: (n) => (n.karar === null ? 'Kararsız' : NUMUNE_KARARI[n.karar].metin),
    hucre: (n) => (n.karar === null ? <Rozet ton="pasif" gorunum="cizgi">Kararsız</Rozet> : <Rozet ton={NUMUNE_KARARI[n.karar].ton}>{NUMUNE_KARARI[n.karar].metin}</Rozet>),
    kartta: true,
  },
  { anahtar: 'tarih', baslik: 'İstendi', kirilmaz: true, hucre: (n) => trd(n.istendi) },
];

export function OgeIcerigi({ dosyaId, oge }: { dosyaId: number; oge: number }) {
  const sorgu = usePpapOgeIcerigi(dosyaId, oge, ICERIKLI_OGELER.has(oge));
  if (!ICERIKLI_OGELER.has(oge)) return null;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => void sorgu.refetch()} />;
  const i = sorgu.data.icerik;
  return (
    <section className="km-ppap-icerik" aria-label="Öğenin verisi">
      {i.tur === 'resim' && (
        <Tablo<Balon> etiket="Balon listesi" sutunlar={BALON_SUTUNLARI} satirlar={i.balonlar} satirAnahtari={(b) => b.no}
          bosMesaj="Bu resimde balon yok." />
      )}
      {i.tur === 'msa' && (
        <Tablo<Msa> etiket="MSA çalışmaları" sutunlar={MSA_SUTUNLARI} satirlar={i.calismalar} satirAnahtari={(c) => c.id}
          bosMesaj="Bu resimde MSA çalışması yok." />
      )}
      {i.tur === 'numune' && (
        <Tablo<Numune> etiket="Numuneler" sutunlar={NUMUNE_SUTUNLARI} satirlar={i.numuneler} satirAnahtari={(n) => n.id}
          bosMesaj="Bu resmin balonları için istenmiş numune yok." />
      )}
    </section>
  );
}
