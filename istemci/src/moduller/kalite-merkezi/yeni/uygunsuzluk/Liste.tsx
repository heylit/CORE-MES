import { useMemo } from 'react';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { useSearchParams } from 'react-router-dom';
import { Dugme, kayitIziSutunu, kisaParca, Rozet, Tablo, useIzgaraListesi, type KisaTarif, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { sadelestir } from '../../../../ortak/veri/arama-metni.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { trd } from '../bicim.ts';
import { useKmMenusu } from '../KmMenusu.tsx';
import { EtiketSimgeleri } from '../karar-etiketi.tsx';
import { bugun } from '../kurallar.ts';
import type { KmKayit } from '../tipler.ts';
import {
  asama, ASAMA_ADI, asamaNotu, kimde, olayAdedi, olayAramaMetni, olayGecikti, olayGunu, olayIzi, olayNo, olayParcasi, olaySorunu, olaySuzgeciOku, olayTermini, olayUyar, OLAY_SUZGECLERI, SUZGEC_ADI, type Olay, type OlaySuzgeci,
} from './asama.ts';
import { Iki } from './ortak.tsx';
import { ASAMA_TONU } from './tonlar.ts';

type Csv = readonly (readonly [string, string])[];
const NCR_CSV: Csv = [
  ['no', 'NCR no'], ['tarih', 'Tarih'], ['kaynak', 'Tespit yeri'], ['ciddiyet', 'Ciddiyet'], ['parcaNo', 'Parça no'], ['parcaAdi', 'Parça adı'], ['rev', 'Rev'],
  ['lot', 'Lot'], ['proje', 'Proje'], ['miktar', 'Miktar'], ['hataTipi', 'Hata tipi'], ['tanim', 'Tanım'], ['mrb', 'MRB kararı'], ['sorumlu', 'Sorumlu'], ['durum', 'Durum'],
];
const DOF_CSV: Csv = [
  ['no', 'DÖF no'], ['baslik', 'Başlık'], ['sorumlu', 'Sorumlu'], ['acilis', 'Açılış'], ['termin', 'Termin'], ['adim', '8D adımı'], ['kokNeden', 'Kök neden'],
  ['aksiyon', 'Aksiyon'], ['etkinlik', 'Etkinlik'], ['durum', 'Durum'],
];
const VIR_CSV: Csv = [
  ['no', 'VIR no'], ['tarih', 'Tarih'], ['po', 'Müşteri PO'], ['parcaNo', 'Parça no'], ['rev', 'Rev'], ['lot', 'Lot'], ['etkilenen', 'Etkilenen'], ['talep', 'Talep'],
  ['durum', 'Durum'], ['gonderim', 'Gönderim'], ['musteriKarari', 'Müşteri kararı'], ['musteriOnayTarihi', 'Onay tarihi'],
];
const indir = (ad: string, sutunlar: Csv, kayitlar: readonly KmKayit[]) => {
  csvIndir(ad, sutunlar.map(([, b]) => b), kayitlar.map((r) => sutunlar.map(([k]) => { const v = r[k]; return typeof v === 'number' || typeof v === 'string' ? v : null; })));
};

const parcaMetni = (o: Olay): string => { const p = olayParcasi(o); return [p.no, p.ad].filter(Boolean).join(' '); };

export function olaySutunlari(simdi: string, kirmizi: ReadonlyMap<string, string>, etiketler: ReadonlyMap<string, readonly KararEtiketi[]> = new Map()): Sutun<Olay>[] {
  const not = (o: Olay): string => asamaNotu(o, simdi, kirmizi.get(o.id));
  const asamaMetni = (o: Olay): string => (olayGecikti(o, simdi) ? 'DÖF gecikti' : ASAMA_ADI[asama(o)]);
  return [
    { anahtar: 'no', baslik: 'No', sabit: 'sol', kirilmaz: true, csv: olayNo, hucre: (o) => <Iki ust={<strong className="mono">{olayNo(o)}</strong>} alt={trd(olayGunu(o))} /> },
    { anahtar: 'parca', baslik: 'Parça', kirilmaz: true, csv: parcaMetni, hucre: (o) => { const p = olayParcasi(o); return p.no ? <span className="tc-km-u-parca" title={p.ad}><Iki ust={<span className="mono">{p.no}</span>} alt={p.ad} /></span> : null; } },
    { anahtar: 'sorun', baslik: 'Sorun', csv: (o) => [olaySorunu(o), o.ncr?.tanim].filter(Boolean).join(': '), hucre: (o) => <span className="tc-km-u-sorun" title={o.ncr?.tanim}><Iki ust={olaySorunu(o)} alt={o.ncr?.tanim} /></span> },
    {
      anahtar: 'asama', baslik: 'Aşama', kirilmaz: true, suzgecMetni: asamaMetni, csv: (o) => [asamaMetni(o), not(o)].filter(Boolean).join(', '),
      hucre: (o) => <Iki ust={<Rozet ton={olayGecikti(o, simdi) ? 'hata' : ASAMA_TONU[asama(o)]}>{asamaMetni(o)}</Rozet>} alt={not(o)} />,
    },
    { anahtar: 'kimde', baslik: 'Kimde', csv: kimde, hucre: (o) => (kimde(o) ? <span className="tc-km-u-kisi">{kimde(o)}</span> : null) },
    { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, siraDegeri: olayTermini, suzgecMetni: (o) => { const t = olayTermini(o); return t === null ? '' : trd(t); }, csv: (o) => olayTermini(o) ?? '', hucre: (o) => (olayTermini(o) === null ? null : <Termin o={o} simdi={simdi} />) },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', mono: true, siraDegeri: olayAdedi, csv: olayAdedi, hucre: (o) => { const a = olayAdedi(o); return a === null ? null : String(a).replace('.', ','); } },
    { ...kayitIziSutunu<Olay>(olayIzi), kirilmaz: true },
    { anahtar: 'kaynak', baslik: 'Nerede bulundu', csv: (o) => o.ncr?.kaynak ?? '', hucre: (o) => o.ncr?.kaynak || null },
    ...(etiketler.size === 0 ? [] : [{ anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const, hucre: (o: Olay) => { const e = etiketler.get(o.id); return e === undefined ? null : <span className="tc-km-gkk-islem"><EtiketSimgeleri etiketler={e} /></span>; } }]),
  ];
}
function Termin({ o, simdi }: { o: Olay; simdi: string }) {
  const t = olayTermini(o);
  return t === null ? null : <span className={t < simdi ? 'tc-km-u-gec' : undefined}>{trd(t)}</span>;
}

export const olayKisa = (simdi: string): KisaTarif<Olay> => (o, sutun) => {
  const adet = olayAdedi(o);
  return {
    baslik: kisaParca(olaySorunu(o), 'sorun'), rozet: sutun('asama'), alt: [kisaParca(olayNo(o), 'no'), parcaMetni(o) === '' ? null : kisaParca(parcaMetni(o), 'parca')],
    satirlar: [[adet === null ? null : kisaParca(`${String(adet).replace('.', ',')} adet`, 'adet'), kimde(o) ? kisaParca(kimde(o), 'kimde') : null, olayTermini(o) === null ? null : kisaParca(<Termin o={o} simdi={simdi} />, 'termin')]],
    not: o.ncr?.tanim ? kisaParca(o.ncr.tanim, 'sorun') : null,
  };
};

export function UygunsuzlukListesi({ olaylar, kirmizi, etiketler, ac }: { olaylar: readonly Olay[]; kirmizi: ReadonlyMap<string, string>; etiketler: ReadonlyMap<string, readonly KararEtiketi[]>; ac: (o: Olay) => void }) {
  const menu = useKmMenusu();
  const [adres, adresYaz] = useSearchParams();
  const suzgec = olaySuzgeciOku(adres.get('suzgec'));
  const suzgecYaz = (s: OlaySuzgeci) => { adresYaz((p) => { const y = new URLSearchParams(p); if (s === 'acik') y.delete('suzgec'); else y.set('suzgec', s); return y; }); };
  const [ara, araYaz] = useAdresAramasi();
  const simdi = bugun();
  const aranan = sadelestir(ara);
  const metinler = useMemo(() => new Map(olaylar.map((o) => [o.id, olayAramaMetni(o)])), [olaylar]);
  const uygun = useMemo(() => { const p = aranan.split(' ').filter(Boolean); return olaylar.filter((o) => p.every((x) => metinler.get(o.id)!.includes(x))); }, [olaylar, metinler, aranan]);
  const sayilar = useMemo(() => new Map(OLAY_SUZGECLERI.map((s) => [s, uygun.filter((o) => olayUyar(o, s, simdi)).length])), [uygun, simdi]);
  const satirlar = useMemo(() => uygun.filter((o) => olayUyar(o, suzgec, simdi)).sort((a, b) => olayGunu(b).localeCompare(olayGunu(a)) || olayNo(b).localeCompare(olayNo(a))), [uygun, suzgec, simdi]);
  const sutunlar = useMemo(() => olaySutunlari(simdi, kirmizi, etiketler), [simdi, kirmizi, etiketler]);
  const kisa = useMemo(() => olayKisa(simdi), [simdi]);
  const l = useIzgaraListesi({ anahtar: 'kalite-uygunsuzluk', sutunlar, satirlar, degerListesi: true });
  const sayi = (s: OlaySuzgeci): number => sayilar.get(s) ?? 0;
  const baska = (['acik', 'kapali', 'arsiv'] as const).filter((s) => s !== suzgec && sayi(s) > 0);
  return (
    <Tablo<Olay>
      etiket="Uygunsuzluklar" kip="kayit" kisa={kisa} sutunlar={sutunlar} satirlar={l.satirlar} satirAnahtari={(o) => o.id} satirSec={ac} siralama={l.siralama} siralamaDegistir={l.siralamaDegistir} izgara={l.izgara}
      arac={{
        arama: { deger: ara, degistir: araYaz, etiket: 'Uygunsuzluklarda ara', yerTutucu: 'No, parça, lot, iş emri' },
        suzgec: { etiket: 'Aşama', secili: suzgec, sec: (d) => { suzgecYaz(olaySuzgeciOku(d)); }, secenekler: OLAY_SUZGECLERI.filter((s) => s === 'acik' || s === suzgec || sayi(s) > 0).map((s) => ({ deger: s, baslik: `${SUZGEC_ADI[s]} ${String(sayi(s))}` })) },
        gorunum: l.gorunum, csv: { ad: 'uygunsuzluklar' },
        secenekler: [
          { anahtar: 'ncr-csv', baslik: 'Uygunsuzluk kayıtları (CSV)', simge: 'download', sec: () => { indir('ncr', NCR_CSV, l.satirlar.flatMap((o) => (o.ncr ? [o.ncr] : []))); } },
          { anahtar: 'dof-csv', baslik: 'DÖF kayıtları (CSV)', simge: 'download', sec: () => { indir('capa', DOF_CSV, l.satirlar.flatMap((o) => o.dofler)); } },
          { anahtar: 'vir-csv', baslik: 'Müşteri onayı kayıtları (CSV)', simge: 'download', sec: () => { indir('vir', VIR_CSV, l.satirlar.flatMap((o) => o.virler)); } },
          ...menu,
        ],
      }}
      bosMesaj={olaylar.length === 0 ? 'Henüz uygunsuzluk kaydı yok.' : aranan ? `“${ara.trim()}” için ${SUZGEC_ADI[suzgec]} süzgecinde kayıt yok.` : 'Bu süzgeçte kayıt yok.'}
      bosEylem={(
        <span className="tc-km-u-sira">
          {baska.map((s) => <Dugme key={s} onClick={() => { suzgecYaz(s); }}>{SUZGEC_ADI[s]} içinde {sayi(s)} kayıt</Dugme>)}
          {l.suzuluyor && <Dugme simge="x" onClick={l.suzgeciTemizle}>Süzgeci temizle</Dugme>}
        </span>
      )}
    />
  );
}
