import { useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { PpapDosyaOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { Dugme, kayitIziSutunu, kisaParca, Rozet, Tablo, useIzgaraListesi, type KisaTarif, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { sadelestir } from '../../../../ortak/veri/arama-metni.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { useKmMenusu } from '../KmMenusu.tsx';
import { rozetTonu, trd } from '../bicim.ts';
import { sonucTonu, type ParcaOzeti } from '../kurallar.ts';
import { PSW_ADI } from '../ppap/ppap-kurallari.ts';
import { Iki } from '../uygunsuzluk/ortak.tsx';
import { PARCA_SUZGECLERI, parcaSuzgeciOku, parcaUyar, PARCA_SUZGEC_ADI, sinifKritikMi, type ParcaSuzgeci } from './parca.ts';

// Boş (null) sayı, kaynağı okunamamış demektir; sıfır değildir.
export interface ParcaSatiri extends ParcaOzeti {
  olcu: number | null; resim: number | null; model: number | null; alinmadi: boolean; numune: boolean | null; ppap: PpapDosyaOzeti | null; acikOlay: number;
}

const parcaMetni = (p: ParcaSatiri): string => `${p.no} ${p.ad}`.trim();
const sinif = (p: ParcaSatiri): string => p.meta?.sinif ?? '';
const resimMetni = (p: ParcaSatiri): string => [p.resim ? 'Resim' : '', p.model ? '3D' : ''].filter(Boolean).join(', ') || (p.alinmadi ? 'Çizim Merkezi’nde' : '');
const PpapRozeti = ({ d }: { d: PpapDosyaOzeti }) => <Rozet ton={PSW_ADI[d.pswDurumu].ton}>{PSW_ADI[d.pswDurumu].metin}</Rozet>;

const SUTUNLAR: readonly Sutun<ParcaSatiri>[] = [
  { anahtar: 'parca', baslik: 'Parça', sabit: 'sol', csv: parcaMetni, hucre: (p) => <span className="tc-km-u-parca" title={p.ad || undefined}><Iki ust={<strong className="mono">{p.no}</strong>} alt={p.ad} /></span> },
  // Yeni ekrandan yüklenen resmin revizyonu liste ucunda yoktur; parça sayfasında yazar.
  { anahtar: 'rev', baslik: 'Rev', ilkGizli: true, kirilmaz: true, csv: (p) => p.rev, hucre: (p) => p.rev || null },
  { anahtar: 'olcu', baslik: 'Ölçü', hizala: 'sag', siraDegeri: (p) => p.olcu, suzgecMetni: (p) => (p.olcu === 0 ? 'Ölçü yok' : p.olcu === null ? '' : String(p.olcu)), csv: (p) => p.olcu, hucre: (p) => (p.olcu === 0 ? <Rozet ton="uyari">Ölçü yok</Rozet> : p.olcu) },
  { anahtar: 'resim', baslik: 'Resim, model', kirilmaz: true, csv: resimMetni, hucre: (p) => resimMetni(p) || null },
  { anahtar: 'ppap', baslik: 'PPAP', kirilmaz: true, csv: (p) => (p.ppap ? PSW_ADI[p.ppap.pswDurumu].metin : null), hucre: (p) => (p.ppap ? <PpapRozeti d={p.ppap} /> : null) },
  { anahtar: 'acik-olay', baslik: 'Açık uygunsuzluk', hizala: 'sag', siraDegeri: (p) => p.acikOlay, csv: (p) => p.acikOlay, hucre: (p) => p.acikOlay || null },
  {
    anahtar: 'son-muayene', baslik: 'Son muayene', kirilmaz: true, siraDegeri: (p) => p.sonMuayene?.t ?? null, suzgecMetni: (p) => p.sonMuayene?.s ?? '', csv: (p) => (p.sonMuayene ? [p.sonMuayene.t, p.sonMuayene.no, p.sonMuayene.s].filter(Boolean).join(' ') : null),
    hucre: (p) => (p.sonMuayene ? <Iki ust={trd(p.sonMuayene.t)} alt={p.sonMuayene.s ? <span className={rozetTonu(sonucTonu(p.sonMuayene.s)) === 'hata' ? 'tc-km-u-gec' : undefined}>{p.sonMuayene.s}</span> : p.sonMuayene.no} /> : null),
  },
  { anahtar: 'sinif', baslik: 'Sınıf', csv: sinif, hucre: (p) => (sinifKritikMi(sinif(p)) ? <Rozet ton="uyari">{sinif(p)}</Rozet> : sinif(p) || null) },
  { ...kayitIziSutunu<ParcaSatiri>((p) => p.meta?._iz), kirilmaz: true },
  { anahtar: 'numune', baslik: 'Numune planı', ilkGizli: true, csv: (p) => (p.numune === null ? null : p.numune ? 'Var' : 'Yok'), hucre: (p) => (p.numune === null ? null : p.numune ? 'Var' : 'Yok') },
];

const kisa: KisaTarif<ParcaSatiri> = (p, sutun) => ({
  baslik: kisaParca(p.no, 'parca'), rozet: p.olcu === 0 ? sutun('olcu') : p.ppap ? sutun('ppap') : null, alt: [p.ad ? kisaParca(p.ad, 'parca') : null, p.rev ? kisaParca(`Rev ${p.rev}`, 'rev') : null],
  satirlar: [
    [p.olcu ? kisaParca(`${String(p.olcu)} ölçü`, 'olcu') : null, resimMetni(p) ? kisaParca(resimMetni(p), 'resim') : null, sinif(p) ? kisaParca(sinif(p), 'sinif') : null],
    [p.acikOlay ? kisaParca(<b className="tc-km-u-gec">{p.acikOlay} açık uygunsuzluk</b>, 'acik-olay') : null, p.sonMuayene ? kisaParca(`Son muayene ${trd(p.sonMuayene.t)}${p.sonMuayene.s ? `, ${p.sonMuayene.s}` : ''}`, 'son-muayene') : null],
  ],
});

interface Ozellikler { satirlar: readonly ParcaSatiri[]; bilinmeyen: ReadonlySet<ParcaSuzgeci>; bosEk?: ReactNode; ac: (p: ParcaSatiri) => void }
export function ParcaListesi({ satirlar: hepsi, bilinmeyen, bosEk, ac }: Ozellikler) {
  const menu = useKmMenusu();
  const [adres, adresYaz] = useSearchParams();
  const suzgec = parcaSuzgeciOku(adres.get('suzgec'));
  const suzgecYaz = (s: ParcaSuzgeci) => { adresYaz((p) => { const y = new URLSearchParams(p); if (s === 'tumu') y.delete('suzgec'); else y.set('suzgec', s); return y; }); };
  const [ara, araYaz] = useAdresAramasi();
  const aranan = sadelestir(ara).trim();
  const uygun = useMemo(() => {
    const s = aranan.split(/\s+/).filter(Boolean);
    return s.length === 0 ? hepsi : hepsi.filter((p) => { const m = sadelestir([p.no, p.ad, p.rev, sinif(p)].join(' ')); return s.every((x) => m.includes(x)); });
  }, [hepsi, aranan]);
  const satirlar = useMemo(() => uygun.filter((p) => parcaUyar(p, suzgec)), [uygun, suzgec]);
  const l = useIzgaraListesi({ anahtar: 'kalite-parcalar', sutunlar: SUTUNLAR, satirlar, degerListesi: true });
  const sayi = (s: ParcaSuzgeci): number => uygun.filter((p) => parcaUyar(p, s)).length;
  return (
    <Tablo<ParcaSatiri>
      etiket="Parçalar" kip="kayit" kisa={kisa} sutunlar={SUTUNLAR} satirlar={l.satirlar} satirAnahtari={(p) => p.k} satirSec={ac} siralama={l.siralama} siralamaDegistir={l.siralamaDegistir} izgara={l.izgara}
      arac={{
        arama: { deger: ara, degistir: araYaz, etiket: 'Parça ara', yerTutucu: 'Parça no ya da ad' },
        suzgec: {
          etiket: 'Durum', secili: suzgec, sec: (d) => { suzgecYaz(parcaSuzgeciOku(d)); },
          secenekler: PARCA_SUZGECLERI.filter((s) => s === 'tumu' || s === suzgec || sayi(s) > 0).map((s) => ({ deger: s, baslik: bilinmeyen.has(s) ? PARCA_SUZGEC_ADI[s] : `${PARCA_SUZGEC_ADI[s]} ${String(sayi(s))}` })),
        },
        gorunum: l.gorunum, csv: { ad: 'kalite-parcalari' }, secenekler: menu,
      }}
      bosMesaj={hepsi.length === 0 ? 'Henüz parça yok. Aktif mamul ve yarı mamul kartları ile kalite kaydı olan parçalar burada kendiliğinden görünür.' : aranan ? `“${ara.trim()}” için ${suzgec === 'tumu' ? '' : `${PARCA_SUZGEC_ADI[suzgec]} süzgecinde `}parça yok.` : 'Bu süzgeçte parça yok.'}
      bosEylem={(
        <span className="tc-km-u-sira">
          {hepsi.length === 0 && bosEk}
          {suzgec !== 'tumu' && sayi('tumu') > 0 && <Dugme onClick={() => { suzgecYaz('tumu'); }}>Tümünde {sayi('tumu')} parça</Dugme>}
          {l.suzuluyor && <Dugme simge="x" onClick={l.suzgeciTemizle}>Süzgeci temizle</Dugme>}
        </span>
      )}
    />
  );
}
