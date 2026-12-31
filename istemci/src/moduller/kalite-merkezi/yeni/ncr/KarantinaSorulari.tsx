import { useRef, useState, type ReactNode } from 'react';
import type { KmKarantinaKonumlariCevabi, KmKarantinaSorusu, KmOnaylaGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Girdi, Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { Pencere } from '../../../../ortak/arayuz/Pencere.tsx';
import { api, ApiHatasi } from '../../../../ortak/veri/api.ts';
import { YENIDEN_ISLE } from '../sabitler.ts';
import { EtkilenenPenceresi, etkilenenSorusu, type EtkilenenCevabi, type EtkilenenSorusu } from './EtkilenenParcalar.tsx';
import { serbestMiktarHatasi } from './ncr-kurallari.ts';

type KarantinaPartisi = KmKarantinaSorusu['karantinaPartileri'][number];
type SerbestMiktarlar = NonNullable<KmOnaylaGovdesi['serbestMiktarlar']>;
// Sunucunun sorduklarına kişinin verdiği cevaplar; ilk istek boş gider.
export interface KapanisCevabi { serbestMiktarlar?: SerbestMiktarlar; karantinaHedefKonumId?: number; etkilenenParcalar?: EtkilenenCevabi }
type Konum = KmKarantinaKonumlariCevabi['konumlar'][number];

const KONUM_ILETISI = 'önceki konumu bilinmiyor';

// KM-K90: kapanış partiyi serbest bırakırken partinin önceki konumu bilinmiyorsa sunucu 422 ile konum ister.
export const konumGerekli = (e: unknown): e is ApiHatasi => e instanceof ApiHatasi && e.durum === 422 && (e.sunucuIletisi ?? '').includes(KONUM_ILETISI);

// 5380: bırakılacak lotun adedi bildirilmediyse sunucu kapanışı yazmaz, 409 ile lotları sorar. Kaydı başkasının değiştirmesi de 409'dur;
// onu hata kodu ayırır.
export function adetSorusu(e: unknown): KarantinaPartisi[] | null {
  if (!(e instanceof ApiHatasi) || e.govde.kod !== 'ONAY_GEREKLI') return null;
  const partiler = (e.govde.ayrinti as Partial<KmKarantinaSorusu> | null | undefined)?.karantinaPartileri;
  return Array.isArray(partiler) ? partiler : null;
}

// onceki: kişinin bu kapanışta yazdığı; pencere açıkken adet değiştiyse sunucu ileti ile yeniden sorar.
interface MiktarSorusu { baslik: string; partiler: KarantinaPartisi[]; onceki: SerbestMiktarlar; ileti: string | null; bitir: (s: SerbestMiktarlar | null) => void }
type Soru =
  | { tur: 'miktar' } & MiktarSorusu
  | { tur: 'etkilenen' } & EtkilenenSorusu
  | { tur: 'konum'; ileti: string; konumlar: Konum[]; bitir: (id: number | null) => void };

// 5414: "Yeniden işle" kararında yazılan adet, kontrolü geçen parçadır; geçmeyen kırmızı kalır.
const adetBasligi = (karar: string | undefined): string => (karar === YENIDEN_ISLE ? 'Yeniden işlenip kontrolü geçen adet' : 'Serbest bırakılan adet');

const ipucu = (p: KarantinaPartisi): string => [...(p.notlar ?? []), ...(p.sayimdaBulunan === null ? [] : [`${p.sayimdaBulunan} parçası sonradan sayımda bulundu.`])].join(' ');

function MiktarPenceresi({ baslik, partiler, onceki, ileti, bitir }: MiktarSorusu) {
  const { bildir } = useBildirim();
  const [degerler, degerlerYaz] = useState(() => partiler.map((p) => {
    const yazilan = onceki.find((o) => o.partiId === p.partiId)?.miktar;
    return yazilan !== undefined && Number(yazilan) <= Number(p.redMiktar) ? yazilan : p.onerilen ?? p.redMiktar;
  }));
  const tamam = () => {
    const secilen: SerbestMiktarlar = [];
    for (const [i, p] of partiler.entries()) {
      const v = (degerler[i] ?? '').trim().replace(',', '.');
      const hata = serbestMiktarHatasi(v, p.redMiktar);
      if (hata) { bildir('hata', hata); return; }
      secilen.push({ partiId: p.partiId, miktar: v });
    }
    bitir(secilen);
  };
  return (
    <Pencere acik baslik={baslik} kapat={() => bitir(null)}
      alt={<><Dugme onClick={() => bitir(null)}>Vazgeç</Dugme><Dugme tur="birincil" onClick={tamam}>Uygunsuzluğu kapat</Dugme></>}>
      {ileti !== null && <p className="tc-km-gkk-hata" role="alert">{ileti}</p>}
      <p>{partiler.length === 0 ? 'Serbest bırakılacak kırmızı parça kalmadı.' : 'Kalan miktar kırmızı kalır; hiç bırakmayacaksanız 0 yazın.'}</p>
      {partiler.map((p, i) => (
        <Girdi key={p.partiId} ipucu={ipucu(p)} etiket={`Lot ${p.lotNo ?? p.partiId} (en çok ${p.redMiktar})`} inputMode="decimal" value={degerler[i] ?? ''}
          onChange={(o) => degerlerYaz((d) => d.map((x, j) => (j === i ? o.target.value : x)))} />
      ))}
    </Pencere>
  );
}

function KonumPenceresi({ ileti, konumlar, bitir }: { ileti: string; konumlar: Konum[]; bitir: (id: number | null) => void }) {
  const { bildir } = useBildirim();
  const [secili, seciliYaz] = useState('');
  const tamam = () => {
    const id = Number(secili);
    if (!(id > 0)) { bildir('hata', 'Konum seçin.'); return; }
    bitir(id);
  };
  return (
    <Pencere acik baslik="Serbest bırakılacak konum" kapat={() => bitir(null)}
      alt={<><Dugme onClick={() => bitir(null)}>Vazgeç</Dugme><Dugme tur="birincil" onClick={tamam}>Serbest bırak</Dugme></>}>
      <p>{ileti}</p>
      <Secim etiket="Konum" required value={secili} onChange={(o) => seciliYaz(o.target.value)} bosSecenek="Seçin"
        secenekler={konumlar.map((k) => ({ deger: String(k.id), baslik: `${k.kod}${k.ad ? ` ${k.ad}` : ''}` }))} />
    </Pencere>
  );
}

// Uygunsuzluk kaydının soruları: açık kayıtta etkilenen parçalar (5385), kapanışta serbest miktar (320 a) ve konum (KM-K90). sor: kaydı yollar, sunucunun sorduğunu pencereyle alıp aynı kaydı
// yeniden yollar. Vazgeçilirse null döner ve hiçbir şey yazılmamıştır; başka hata olduğu gibi yükselir.
export function useKarantinaSorulari(): { sor: <T>(karar: string | undefined, gonder: (cevap: KapanisCevabi) => Promise<T>) => Promise<T | null>; pencere: ReactNode } {
  const [soru, soruYaz] = useState<Soru | null>(null);
  const kapat = useRef(() => soruYaz(null));
  const miktarSor = (s: Omit<MiktarSorusu, 'bitir'>) => new Promise<SerbestMiktarlar | null>((ok) => {
    soruYaz({ tur: 'miktar', ...s, bitir: (secilen) => { kapat.current(); ok(secilen); } });
  });
  const etkilenenSor = (s: Omit<EtkilenenSorusu, 'bitir'>) => new Promise<EtkilenenCevabi | null>((ok) => {
    soruYaz({ tur: 'etkilenen', ...s, bitir: (secilen) => { kapat.current(); ok(secilen); } });
  });
  // Liste okunamazsa boş seçim gösterilmez; hata kayıttaki gibi yükselir.
  const konumSor = async (ileti: string) => {
    const { konumlar } = await api.get<KmKarantinaKonumlariCevabi>('/kalite-merkezi/karantina-konumlari');
    return new Promise<number | null>((ok) => {
      soruYaz({ tur: 'konum', ileti, konumlar, bitir: (id) => { kapat.current(); ok(id); } });
    });
  };
  const sor = async <T,>(karar: string | undefined, gonder: (cevap: KapanisCevabi) => Promise<T>): Promise<T | null> => {
    let cevap: KapanisCevabi = {};
    for (;;) {
      try {
        return await gonder(cevap);
      } catch (e) {
        const partiler = adetSorusu(e), etkilenen = etkilenenSorusu(e);
        if (etkilenen !== null) {
          const onceki = cevap.etkilenenParcalar;
          const etkilenenParcalar = await etkilenenSor({ soru: etkilenen, onceki: onceki ?? [], ileti: onceki === undefined ? null : (e as ApiHatasi).sunucuIletisi });
          if (etkilenenParcalar === null) return null;
          cevap = { ...cevap, etkilenenParcalar };
        } else if (partiler !== null) {
          const onceki = cevap.serbestMiktarlar;
          const serbestMiktarlar = await miktarSor({ baslik: adetBasligi(karar), partiler, onceki: onceki ?? [], ileti: onceki === undefined ? null : (e as ApiHatasi).sunucuIletisi });
          if (serbestMiktarlar === null) return null;
          cevap = { ...cevap, serbestMiktarlar };
        } else if (konumGerekli(e)) {
          const karantinaHedefKonumId = await konumSor(e.sunucuIletisi ?? '');
          if (karantinaHedefKonumId === null) return null;
          cevap = { ...cevap, karantinaHedefKonumId };
        } else throw e;
      }
    }
  };
  const pencere = soru === null ? null : soru.tur === 'miktar'
    ? <MiktarPenceresi {...soru} />
    : soru.tur === 'etkilenen' ? <EtkilenenPenceresi {...soru} />
    : <KonumPenceresi ileti={soru.ileti} konumlar={soru.konumlar} bitir={soru.bitir} />;
  return { sor, pencere };
}
