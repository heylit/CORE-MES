import { useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dugme, kayitIziSutunu, kisaParca, Rozet, Tablo, useIzgaraListesi, type KisaTarif, type Sutun, type TabloAraci } from '../../../../ortak/arayuz/index.ts';
import { trd } from '../bicim.ts';
import { useKmMenusu } from '../KmMenusu.tsx';
import { bugun } from '../kurallar.ts';
import { Iki } from '../uygunsuzluk/ortak.tsx';
import { araKayitlarda, SUZGEC_ADI, SUZGECLER, suzgecOku, TUR_ADI, uyarMi, type KaliteKaydi, type Suzgec } from './satirlar.ts';

const parcaMetni = (k: KaliteKaydi): string => [k.parcaNo, k.parcaAdi].filter(Boolean).join(' ');
const Sonuc = ({ k }: { k: KaliteKaydi }) => (k.sonuc === '' ? null : <Rozet ton={k.ton}>{k.sonuc}</Rozet>);

export const KAYIT_SUTUNLARI: readonly Sutun<KaliteKaydi>[] = [
  { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, siraDegeri: (k) => k.gun || null, suzgecMetni: (k) => (k.gun ? trd(k.gun) : ''), csv: (k) => k.gun, hucre: (k) => (k.gun ? trd(k.gun) : null) },
  { anahtar: 'tur', baslik: 'Tür', kirilmaz: true, csv: (k) => TUR_ADI[k.tur], hucre: (k) => TUR_ADI[k.tur] },
  { anahtar: 'no', baslik: 'No', csv: (k) => [k.no, k.ad].filter(Boolean).join(' '), hucre: (k) => <span className="tc-km-kay-no" title={k.ad || undefined}><Iki ust={<strong className="mono">{k.no}</strong>} alt={k.ad} /></span> },
  // Dar ekranda tablo yana kayar; sonuç kaydırmadan görünen sütunlardadır.
  { anahtar: 'sonuc', baslik: 'Sonuç', suzgecMetni: (k) => k.sonuc, csv: (k) => [k.sonuc, k.sonucAlt].filter(Boolean).join(', '), hucre: (k) => (k.sonuc === '' ? null : <Iki ust={<Sonuc k={k} />} alt={k.sonucAlt} />) },
  { anahtar: 'parca', baslik: 'Parça', csv: parcaMetni, hucre: (k) => (k.parcaNo ? <span className="tc-km-u-parca" title={k.parcaAdi || undefined}><Iki ust={<span className="mono">{k.parcaNo}</span>} alt={k.parcaAdi} /></span> : null) },
  { anahtar: 'emir', baslik: 'İş emri / lot', kirilmaz: true, csv: (k) => [k.emir, k.lot].filter(Boolean).join(' '), hucre: (k) => (k.emir || k.lot ? <Iki ust={<span className="mono">{k.emir || k.lot}</span>} alt={k.emir ? k.lot : ''} /> : null) },
  { anahtar: 'firma', baslik: 'Firma', csv: (k) => k.firma, hucre: (k) => k.firma || null },
  { ...kayitIziSutunu<KaliteKaydi>((k) => k.iz), kirilmaz: true },
];

export const kayitKisa: KisaTarif<KaliteKaydi> = (k, sutun) => ({
  baslik: kisaParca(k.no, 'no'), rozet: sutun('sonuc'), alt: [kisaParca(TUR_ADI[k.tur], 'tur'), k.ad ? kisaParca(k.ad, 'no') : null],
  satirlar: [[parcaMetni(k) ? kisaParca(parcaMetni(k), 'parca') : null], [k.emir || k.lot ? kisaParca(k.emir || k.lot, 'emir') : null, k.gun ? kisaParca(trd(k.gun), 'tarih') : null]],
});

interface Ozellikler {
  kayitlar: readonly KaliteKaydi[]; kararGorur: boolean; ara: string; araYaz: (v: string) => void; ac: (k: KaliteKaydi) => void; sag?: ReactNode; secenekler: TabloAraci<KaliteKaydi>['secenekler'];
}
export function KayitListesi({ kayitlar, kararGorur, ara, araYaz, ac, sag, secenekler }: Ozellikler) {
  const menu = useKmMenusu();
  const [adres, adresYaz] = useSearchParams();
  const suzgec = suzgecOku(adres.get('suzgec'), kararGorur);
  const suzgecYaz = (s: Suzgec) => { adresYaz((p) => { const y = new URLSearchParams(p); if (s === 'tumu') y.delete('suzgec'); else y.set('suzgec', s); return y; }); };
  const uygun = useMemo(() => araKayitlarda(kayitlar, ara), [kayitlar, ara]);
  const sayilar = useMemo(() => new Map(SUZGECLER.map((s) => [s, uygun.filter((k) => uyarMi(k, s)).length])), [uygun]);
  const satirlar = useMemo(() => uygun.filter((k) => uyarMi(k, suzgec)), [uygun, suzgec]);
  const l = useIzgaraListesi({ anahtar: 'kalite-kayitlar', sutunlar: KAYIT_SUTUNLARI, satirlar, degerListesi: true });
  const sayi = (s: Suzgec): number => sayilar.get(s) ?? 0;
  const baska = (['tumu', 'arsiv'] as const).filter((s) => s !== suzgec && sayi(s) > 0);
  return (
    <Tablo<KaliteKaydi>
      etiket="Kalite kayıtları" kip="kayit" kisa={kayitKisa} sutunlar={KAYIT_SUTUNLARI} satirlar={l.satirlar} satirAnahtari={(k) => k.id} satirSec={ac} siralama={l.siralama} siralamaDegistir={l.siralamaDegistir} izgara={l.izgara}
      arac={{
        arama: { deger: ara, degistir: araYaz, etiket: 'Kayıtlarda ara', yerTutucu: 'No, parça, emir, lot, firma' },
        suzgec: { etiket: 'Kayıt türü', secili: suzgec, sec: (d) => { suzgecYaz(suzgecOku(d, kararGorur)); }, secenekler: SUZGECLER.filter((s) => s === 'tumu' || s === suzgec || sayi(s) > 0).map((s) => ({ deger: s, baslik: `${SUZGEC_ADI[s]} ${String(sayi(s))}` })) },
        gorunum: l.gorunum, csv: { ad: `kalite-kayitlari-${bugun()}` }, ...(sag ? { sag } : {}), secenekler: [...(secenekler ?? []), ...menu],
      }}
      bosMesaj={kayitlar.length === 0 ? 'Henüz kalite kaydı yok.' : ara.trim() ? `“${ara.trim()}” için ${SUZGEC_ADI[suzgec]} süzgecinde kayıt yok.` : 'Bu süzgeçte kayıt yok.'}
      bosEylem={(
        <span className="tc-km-u-sira">
          {baska.map((s) => <Dugme key={s} onClick={() => { suzgecYaz(s); }}>{s === 'tumu' ? 'Tümünde' : 'Arşivde'} {sayi(s)} kayıt</Dugme>)}
          {l.suzuluyor && <Dugme simge="x" onClick={l.suzgeciTemizle}>Süzgeci temizle</Dugme>}
        </span>
      )}
    />
  );
}
