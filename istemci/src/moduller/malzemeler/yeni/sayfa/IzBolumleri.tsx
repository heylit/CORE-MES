import { Link } from 'react-router-dom';
import type { Malzeme360Cevabi, PartiSatiri, StokGrubu } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { Kart, Rozet, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { birimli } from './sayilar.ts';

// Stok'un değer grupları (228 a); ad ve ton ekranda tek yerde.
const GRUP: Readonly<Record<StokGrubu, { ad: string; ton: RozetTonu }>> = {
  kullanilabilir: { ad: 'Depoda', ton: 'tamam' },
  kalite: { ad: 'Kalite bekleyen / red', ton: 'uyari' },
  fason: { ad: 'Fasonda', ton: 'bilgi' },
  yolda: { ad: 'Yolda', ton: 'bilgi' },
  hurda: { ad: 'Hurda', ton: 'hata' },
  diger: { ad: 'Üretimde ve diğer', ton: 'pasif' },
};

const zaman = (z: string): string => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

// Toplamın nerede ve ne hâlde durduğu; serbest sayılmayanlar da buradadır.
export function ToplaminHali({ stok, birim }: { stok: NonNullable<Malzeme360Cevabi['stok']>; birim: string | null }) {
  if (stok.gruplar.length === 0) return null;
  return (
    <div className="tc-ms-hal">
      <span className="tc-ms-not">{stok.gruplar.some((g) => g.grup === 'hurda') ? 'Toplamın hâli (hurda dahil)' : 'Toplamın hâli'}</span>
      <ul aria-label="Toplamın hâli">
        {stok.gruplar.map((g) => <li key={g.grup}><Rozet ton={GRUP[g.grup].ton}>{`${GRUP[g.grup].ad} ${birimli(g.miktar, birim)}`}</Rozet></li>)}
      </ul>
    </div>
  );
}

// Lotun izi Stok'tadır; stok sayfasını açamayana lot düz yazıdır.
const partiSutunlari = (no: number, stokAcar: boolean): readonly Sutun<PartiSatiri>[] => [
  { anahtar: 'lot', baslik: 'Lot', mono: true, kirilmaz: true, hucre: (p) => (stokAcar ? <Link className="tc-ms-bag" to={`/stok/malzemeler/${String(no)}?bolum=partiler&iz=${String(p.partiId)}`}>{p.lotNo}</Link> : p.lotNo) },
  { anahtar: 'tedarikci', baslik: 'Tedarikçi parti', mono: true, hucre: (p) => p.tedarikciPartiNo ?? '—' },
  { anahtar: 'zaman', baslik: 'Kayıt', kirilmaz: true, hucre: (p) => zaman(p.kayitZamani) },
  { anahtar: 'kalite', baslik: 'Kalite', hucre: (p) => (p.acikNcr ? <Rozet ton="hata">Açık NCR</Rozet> : <Rozet ton="pasif">Açık NCR yok</Rozet>) },
];

export function SonPartiler({ no, partiler, stokAcar }: { no: number; partiler: readonly PartiSatiri[]; stokAcar: boolean }) {
  return (
    <Kart baslik="Kalite ve son partiler" simge="lab">
      <Tablo etiket="Son partiler" sutunlar={partiSutunlari(no, stokAcar)} satirlar={partiler} satirAnahtari={(p) => p.partiId} bosMesaj="Parti kaydı yok." />
    </Kart>
  );
}

const PARA = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
// Fiyat yoksa "—": sıfır uydurulmaz.
const para = (m: string | null, birim: string): string => (m === null ? '—' : `${PARA.format(Number(m))} ${birim}`);

// Alış fiyatları; sunucu yalnız finans yetkisine verir. kgSatiri: kg fiyatı künyede yazmıyorsa buradadır, iki kez yazılmaz.
export function AlisFiyatlari({ para: p, birim, kgSatiri }: { para: NonNullable<Malzeme360Cevabi['para']>; birim: string | null; kgSatiri: boolean }) {
  const { ortalamaAlis: o, sonAlis: s, kg } = p;
  const tl = birim ? `TL/${birim}` : 'TL';
  return (
    <dl className="tc-ms-alis" aria-label="Alış fiyatları">
      <div className="tc-foy-satir"><dt>Ortalama alış</dt><dd>{para(o?.tryBirimFiyat ?? null, tl)}{o && o.teslimSayisi > 0 && <small>{`${String(o.teslimSayisi)} teslimden`}</small>}</dd></div>
      <div className="tc-foy-satir"><dt>Son alış</dt><dd>{s ? para(s.birimFiyat, s.paraBirimi) : '—'}{s && <small>{`${zaman(s.zaman)}${s.paraBirimi !== 'TRY' ? `, ${para(s.tryBirimFiyat, tl)}` : ''}`}</small>}</dd></div>
      {kgSatiri && kg && <div className="tc-foy-satir"><dt>kg fiyatı (referans)</dt><dd>{para(kg.kgFiyati, `${kg.paraBirimi}/kg`)}<small>{`${tarihMetni(kg.gecerlilik.slice(0, 10))}, birim başına ${para(kg.tryBirimFiyati, tl)}`}</small></dd></div>}
    </dl>
  );
}
