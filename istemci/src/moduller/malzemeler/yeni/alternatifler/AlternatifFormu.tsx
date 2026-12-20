import { useMemo, useState } from 'react';
import type { AlternatifSeti, KullanimYeri, MuadilTuru, SetNiteligiYazimi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import {
  AcilirBolum, AramaliSecim, Bant, Dugme, DurumKutusu, Girdi, IsaretKutusu, Rozet, Secim, useBildirim,
} from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import type { KatalogKarti } from '../tipler.ts';
import { useKartlar } from '../veri.ts';
import { KabulOzeti, NITELIK_ADI } from './AlternatifListesi.tsx';
import { BOS_KOSUL, KosullarBolumu, kosulDurumu, kosulEksigi, kosulOzeti, kosulYazimi, type KosulDurumu } from '../sihirbaz/kosullar.tsx';
import { TUR_ADI, YER_ADI, YERLER, anaListeMetni, anaOzetKarti } from './tablo.ts';
import { useAlternatifTanimlari, useKartAlternatifleri, useOrtakKartKaydet, useSetKaydet, useSetOnizleme } from './veri.ts';

// 4629: tek ekranda alternatif. Kalite ve durum çiple işaretlenir, her ölçü Aynı, Aralık ya da Fark etmez olur; uyan kartlar yazarken
// sayılır. Kayıt malzemenin alternatif kartıdır (setler/kaydet). Diğer şartlar ve koşullar açılır bölümdedir; formun göstermediği şart aynen korunur.
export type OlcuKipi = 'ayni' | 'aralik' | 'pay' | 'serbest';
export interface OlcuSecimi { kip: OlcuKipi; alt: string; ust: string }
export interface FormDegeri {
  kalite: string[];
  durum: string[];
  olcu: Record<string, OlcuSecimi>;
  // Ana kartta değeri olan standart, tolerans, yüzey ve işlem: true ise Aynı (ana kartı izler), yoksa fark etmez.
  diger: Record<string, boolean>;
  // Ana kartta olmayan ya da formun göstermediği nitelikler; kayıtta aynen geri gider.
  korunan: SetNiteligiYazimi[];
}

const OLCU_KIP_ADI: Record<OlcuKipi, string> = { ayni: 'Aynı', aralik: 'Aralık', pay: 'Pay', serbest: 'Fark etmez' };
const sayi = (v: number) => v.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
const kodu = (k: KatalogKarti) => k.kayit.com.kod || `#${String(k.no)}`;
const durumu = (k: KatalogKarti): string | null => (typeof k.kayit.opts['durum'] === 'string' ? k.kayit.opts['durum'] : null);
const olcuSayisi = (v: string): number | null => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const bos = { kip: null, degerler: null, alt: null, ust: null, payAlt: null, payUst: null } as const;
const metin = (v: number | null) => (v === null ? '' : String(v));
export const DIGER = ['standart', 'tolerans', 'yuzey', 'islem'] as const;
type Diger = (typeof DIGER)[number];
// Ana kartta değeri olan diğer şartlar ve değerleri; değeri olmayan alan formda görünmez.
export function anaDigerleri(ana: KatalogKarti): [Diger, string][] {
  const o = anaOzetKarti(ana);
  return DIGER.map((a): [Diger, string] => [a, anaListeMetni(o, a)]).filter(([, v]) => v !== 'yok');
}

export function anaOlculeri(ana: KatalogKarti): [string, number][] {
  return Object.entries(ana.kayit.dims).filter((x): x is [string, number] => typeof x[1] === 'number');
}

// Yeni alternatifte kalite ve durum ana kart ile muadil tablosundakilerle, çap gibi ölçüler Aynı, boy Fark etmez gelir.
export function yeniFormDegeri(ana: KatalogKarti, kMuadil: readonly string[], dMuadil: readonly string[]): FormDegeri {
  const k = ana.kayit.grade, d = durumu(ana);
  return {
    kalite: k ? [k, ...kMuadil.filter((x) => x !== k)] : [],
    durum: d ? [d, ...dMuadil.filter((x) => x !== d)] : [],
    olcu: Object.fromEntries(anaOlculeri(ana).map(([a]) => [a, { kip: a === 'l' ? 'serbest' : 'ayni', alt: '', ust: '' }])),
    diger: {},
    korunan: [],
  };
}

// Var olan alternatif kartı forma: birebir kalite ana kartın değeridir; pay kipi yalnız onu kullanan sette görünür.
export function setFormDegeri(ana: KatalogKarti, set: Pick<AlternatifSeti, 'nitelikler'>): FormDegeri {
  const olculer = anaOlculeri(ana);
  const digerler = new Set<string>(anaDigerleri(ana).map(([a]) => a));
  const deger: FormDegeri = { kalite: [], durum: [], olcu: Object.fromEntries(olculer.map(([a]) => [a, { kip: 'serbest', alt: '', ust: '' }])), diger: {}, korunan: [] };
  for (const n of set.nitelikler) {
    const liste = n.nitelik === 'kalite' || n.nitelik === 'durum' ? n.nitelik : null;
    if (liste !== null) {
      const anaDeger = liste === 'kalite' ? ana.kayit.grade : durumu(ana);
      if (n.kip === 'birebir' && anaDeger) { deger[liste] = [anaDeger]; continue; }
      if (n.degerler !== null) { deger[liste] = [...n.degerler]; continue; }
    }
    if (n.kip === 'birebir' && digerler.has(n.nitelik)) { deger.diger[n.nitelik] = true; continue; }
    if (n.nitelik in deger.olcu) {
      deger.olcu[n.nitelik] = n.kip === 'birebir' ? { kip: 'ayni', alt: '', ust: '' }
        : n.kip === 'pay' ? { kip: 'pay', alt: metin(n.payAlt), ust: metin(n.payUst) }
          : { kip: 'aralik', alt: metin(n.alt), ust: metin(n.ust) };
      continue;
    }
    deger.korunan.push({ ...n });
  }
  return deger;
}

// Kayda giden nitelikler. Yalnız ana kartın kalitesi (ya da durumu) seçiliyse "aynı" yazılır: ana değişirse alternatif de izler.
export function formNitelikleri(ana: KatalogKarti, f: FormDegeri): SetNiteligiYazimi[] {
  const liste = (ad: 'kalite' | 'durum', secili: readonly string[], anaDeger: string | null): SetNiteligiYazimi[] => {
    if (secili.length === 0) return [];
    if (anaDeger && secili.length === 1 && secili[0] === anaDeger) return [{ nitelik: ad, ...bos, kip: 'birebir' }];
    return [{ nitelik: ad, ...bos, degerler: [...secili] }];
  };
  return [
    ...liste('kalite', f.kalite, ana.kayit.grade),
    ...liste('durum', f.durum, durumu(ana)),
    ...anaOlculeri(ana).flatMap(([a]): SetNiteligiYazimi[] => {
      const o = f.olcu[a];
      const nitelik = a as SetNiteligiYazimi['nitelik'];
      if (!o || o.kip === 'serbest') return [];
      if (o.kip === 'ayni') return [{ nitelik, ...bos, kip: 'birebir' }];
      if (o.kip === 'pay') return [{ nitelik, ...bos, kip: 'pay', payAlt: olcuSayisi(o.alt) ?? 0, payUst: olcuSayisi(o.ust) ?? 0 }];
      return [{ nitelik, ...bos, kip: 'aralik', alt: olcuSayisi(o.alt), ust: olcuSayisi(o.ust) }];
    }),
    ...anaDigerleri(ana).flatMap(([a]): SetNiteligiYazimi[] => (f.diger[a] ? [{ nitelik: a, ...bos, kip: 'birebir' }] : [])),
    // Aynı seçilen alanın eski değer listesi yerini Aynı'ya bırakır (aynı alan iki kez yazılmaz).
    ...f.korunan.filter((n) => !f.diger[n.nitelik]),
  ];
}

// Kayıt engeli; tamamsa null. Ölçü hatası hangi ölçüde olduğunu da söyler.
export function formEksigi(ana: KatalogKarti, f: FormDegeri, yerler: readonly KullanimYeri[], kosul: KosulDurumu = BOS_KOSUL): { ileti: string; olcu?: string } | null {
  for (const [a] of anaOlculeri(ana)) {
    const o = f.olcu[a];
    if (!o || (o.kip !== 'aralik' && o.kip !== 'pay')) continue;
    const alt = olcuSayisi(o.alt), ust = olcuSayisi(o.ust);
    const ad = NITELIK_ADI[a] ?? a;
    if ([alt, ust].some((v) => v !== null && !Number.isFinite(v))) return { ileti: `${ad}: sayı yazın.`, olcu: a };
    if ((alt !== null && alt < 0) || (ust !== null && ust < 0)) return { ileti: `${ad}: eksi değer olamaz.`, olcu: a };
    if (o.kip === 'aralik' && alt === null && ust === null) return { ileti: `${ad}: en az ya da en çok değerini yazın.`, olcu: a };
    if (o.kip === 'aralik' && alt !== null && ust !== null && alt > ust) return { ileti: `${ad}: en az, en çoktan büyük olamaz.`, olcu: a };
  }
  if (formNitelikleri(ana, f).length === 0) return { ileti: 'Her şey Fark etmez seçili; en az bir kalite, durum ya da ölçü sınırı seçin.' };
  if (yerler.length === 0) return { ileti: 'Nerede kullanılacağını seçin.' };
  const k = kosulEksigi(kosul);
  return k === null ? null : { ileti: k };
}

// Sunucunun "d 40" gibi kısa nedenini okunur yazar ("Çap 40").
export const nedenMetni = (n: string): string => n.split(' · ').map((p) => p.replace(/^([dsabtDhl]) /, (_m, a: string) => `${NITELIK_ADI[a] ?? a} `)).join(' · ');

function Cipler({ etiket, degerler, secili, muadil, ana, degistir }: {
  etiket: string; degerler: readonly string[]; secili: readonly string[]; muadil: ReadonlySet<string>; ana: string | null; degistir: (l: string[]) => void;
}) {
  return (
    <div className="tc-tablo-cipler tc-altf-cipler" role="group" aria-label={etiket}>
      {degerler.map((x) => {
        const acik = secili.includes(x);
        return (
          <Dugme key={x} aria-pressed={acik} simge={acik ? 'check' : undefined}
            onClick={() => degistir(acik ? secili.filter((y) => y !== x) : [...secili, x])}>
            <span className="mono">{x}</span>
            {x === ana ? <span className="tc-alt-soluk">ana</span> : muadil.has(x) ? <span className="tc-alt-soluk">muadil</span> : null}
          </Dugme>
        );
      })}
    </div>
  );
}

// Yeni: malzeme seçilir. Düzenleme: malzeme ve alternatif kartı sabittir; kart okunan sürümle yazılır.
export function AlternatifFormu({ anaNo: ilkAna, setId, kapat }: { anaNo: number | null; setId?: number; kapat: () => void }) {
  const kartlar = useKartlar();
  const tanimlar = useAlternatifTanimlari();
  const [anaNo, anaYaz] = useState<number | null>(ilkAna);
  const hammaddeler = useMemo(() => (kartlar.data ?? []).filter((k) => k.kayit.tur === 'hammadde'), [kartlar.data]);
  const ana = hammaddeler.find((k) => k.no === anaNo) ?? null;
  const yukleniyor = kartlar.isPending || tanimlar.isPending;
  return (
    <div className="tc-altf">
      <section className="tc-altf-bolum" aria-label="Malzeme">
        <h4 className="tc-altf-baslik"><span className="tc-altf-no">1</span>Hangi malzemenin yerine?</h4>
        {setId === undefined && (
          <AramaliSecim etiket="Malzeme" yerTutucu="Stok kodu ya da ad yazın"
            secenekler={hammaddeler.map((k) => ({ deger: String(k.no), baslik: kodu(k), alt: k.kayit.com.ad }))}
            deger={anaNo === null ? '' : String(anaNo)} sec={(v) => anaYaz(v === '' ? null : Number(v))} />
        )}
        {ana && <p className="tc-altf-ana"><b className="mono">{kodu(ana)}</b> <span>{ana.kayit.com.ad}</span></p>}
      </section>
      {yukleniyor ? <DurumKutusu durum="yukleniyor" />
        : kartlar.isError ? <DurumKutusu durum="hata" yenile={() => { void kartlar.refetch(); }} />
          : ana === null ? <p className="tc-alt-bos">{setId === undefined ? 'Önce malzemeyi seçin; kalite, durum ve ölçü ondan dolar.' : 'Malzeme kartı bulunamadı.'}</p>
            : <Yukleyici key={ana.no} ana={ana} hammaddeler={hammaddeler} setId={setId} muadiller={tanimlar.data} kapat={kapat} kartlar={kartlar.data} />}
    </div>
  );
}

type Muadiller = { kaliteMuadilleri: readonly { kalite: string; muadil: string }[]; durumMuadilleri: readonly { durum: string; muadil: string }[] } | undefined;

// Düzenlemede set bir kez okunur ve form ondan dolar; kayıttan sonraki tazeleme yazılanı silmez. "Kaydı yenile" yeniden okur.
function Yukleyici({ ana, hammaddeler, setId, muadiller, kapat, kartlar }: {
  ana: KatalogKarti; hammaddeler: readonly KatalogKarti[]; setId: number | undefined; muadiller: Muadiller; kapat: () => void; kartlar: readonly KatalogKarti[];
}) {
  const kart = useKartAlternatifleri(ana.no);
  const [okunan, okunanYaz] = useState<{ set: AlternatifSeti | null; tur: number } | null>(null);
  const bul = (l: readonly AlternatifSeti[] | undefined) => (setId === undefined ? null : l?.find((s) => s.id === setId) ?? null);
  // İlk okunan sabitlenir: kayıt hatasından sonraki tazeleme formun sürümünü sessizce yenilemez.
  if (okunan === null && kart.data !== undefined) okunanYaz({ set: bul(kart.data.setler), tur: 0 });
  if (kart.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (kart.isError) return <DurumKutusu durum="hata" yenile={() => { void kart.refetch(); }} />;
  const set = okunan !== null ? okunan.set : bul(kart.data.setler);
  if (setId !== undefined && set === null) return <Bant ton="uyari" baslik="Alternatif bulunamadı" rol="note">Bu alternatif kaldırılmış olabilir. Listeyi yenileyin.</Bant>;
  if (set?.ortakKart) {
    return <Bant ton="bilgi" baslik={`Ortak kart: ${set.ortakKart.ad}`} rol="note">Bu alternatif ortak karttan gelir; Genel kurallar altındaki Ortak kartlar'dan değişir.</Bant>;
  }
  const yenile = async () => {
    const r = await kart.refetch();
    okunanYaz((o) => ({ set: bul(r.data?.setler), tur: (o?.tur ?? 0) + 1 }));
  };
  return (
    <Tanim key={okunan?.tur ?? 0} ana={ana} hammaddeler={hammaddeler} muadiller={muadiller} set={set} onaylar={bul(kart.data.setler) ?? set}
      genisEsik={kart.data.genisEsik} kapat={kapat} kartlar={kartlar} yenile={setId === undefined ? undefined : () => { void yenile(); }} />
  );
}

// Müşteri onayları setin sürümünü değiştirmeden ayrı yazılır; liste sabitlenen kayıttan değil, canlı okumadan gelir.
function Tanim({ ana, hammaddeler, muadiller, set, onaylar, genisEsik, kapat, yenile, kartlar }: {
  ana: KatalogKarti; hammaddeler: readonly KatalogKarti[]; muadiller: Muadiller; set: AlternatifSeti | null; onaylar: AlternatifSeti | null; genisEsik: number;
  kapat: () => void; yenile: (() => void) | undefined; kartlar: readonly KatalogKarti[];
}) {
  const kaydet = useSetKaydet();
  const { bildir } = useBildirim();
  const anaKalite = ana.kayit.grade;
  const anaDurum = durumu(ana);
  const kMuadil = (muadiller?.kaliteMuadilleri ?? []).filter((m) => m.kalite === anaKalite).map((m) => m.muadil);
  const dMuadil = (muadiller?.durumMuadilleri ?? []).filter((m) => m.durum === anaDurum).map((m) => m.muadil);
  const [deger, degerYaz] = useState<FormDegeri>(() => (set === null ? yeniFormDegeri(ana, kMuadil, dMuadil) : setFormDegeri(ana, set)));
  const [tur, turYaz] = useState<MuadilTuru>(set?.tur ?? 'tam');
  const [yerler, yerlerYaz] = useState<KullanimYeri[]>(set ? [...set.kullanimYerleri] : [...YERLER]);
  const [ad, adYaz] = useState(set?.ad ?? '');
  const [genis, genisYaz] = useState(set?.genisOnay ?? false);
  // 4629 D4: yeni alternatif aynı tanımla başka malzemelere de; o zaman tek işlemde ortak kart olarak yazılır.
  const ortakKaydet = useOrtakKartKaydet();
  const [ekler, eklerYaz] = useState<number[]>([]);
  const [ekAra, ekAraYaz] = useState('');
  const [genisSor, genisSorYaz] = useState(false);
  const ortak = set === null && ekler.length > 0;
  const [cakisma, cakismaYaz] = useState(false);
  const [kosul, kosulYaz] = useState<KosulDurumu>(() => (set ? kosulDurumu(set.kosul) : BOS_KOSUL));
  const ayniSinif = hammaddeler.filter((k) => k.kayit.fam === ana.kayit.fam && k.kayit.cls === ana.kayit.cls);
  const tekil = (l: readonly (string | null)[]) => [...new Set(l.filter((x): x is string => x !== null && x !== ''))];
  const kaliteler = tekil([anaKalite, ...kMuadil, ...ayniSinif.map((k) => k.kayit.grade), ...deger.kalite]);
  const durumlar = tekil([anaDurum, ...dMuadil, ...ayniSinif.map(durumu), ...deger.durum]);
  const olculer = anaOlculeri(ana);
  const digerler = anaDigerleri(ana);
  // Sayı yalnız sınır koyan şartı (Aynı ya da korunan değer) sayar; hepsi Fark etmez ise sayı gösterilmez.
  const digerSayisi = digerler.filter(([a]) => deger.diger[a]).length + deger.korunan.length;
  const nitelikler = formNitelikleri(ana, deger);
  const eksik = formEksigi(ana, deger, yerler, kosul);
  const olcuHatali = eksik?.olcu !== undefined;
  const onizleme = useSetOnizleme(ana.no, nitelikler, !olcuHatali);
  // Ölçü hatalıyken eski sonuç gösterilmez; düzelince yeniden hesaplanır.
  const o = olcuHatali ? undefined : onizleme.data;
  const genisMi = o !== undefined && o.uyanSayisi > genisEsik;
  const adOnerisi = [deger.kalite.join('/'), deger.durum.join('/'), ...olculer.flatMap(([a]) => {
    const x = deger.olcu[a];
    return x?.kip === 'aralik' ? [`${NITELIK_ADI[a] ?? a} ${x.alt || '…'}–${x.ust || '…'}`] : [];
  })].filter((x) => x !== '').join(' · ') || `${kodu(ana)} alternatifi`;
  const engel = eksik?.ileti ?? (genisMi && !genis ? `${String(o.uyanSayisi)} kart uyuyor; geniş olduğunu onaylayın.` : null)
    ?? (ortak && kosul.onayGerekir ? 'Birden çok malzemeli alternatifte müşteri onayı şartı yok; Koşullar\'dan kaldırın.' : null);
  const hataGoster = (e: unknown) => {
    if (e instanceof ApiHatasi && e.durum === 409) { cakismaYaz(true); return; }
    if (e instanceof ApiHatasi && e.govde.alan === 'genisOnay') { genisYaz(false); genisSorYaz(true); }
    bildir('hata', hataIletisi(e, 'Alternatif kaydedilemedi'));
  };
  const yaz = () => {
    cakismaYaz(false);
    if (ortak) {
      const hedefler = [ana, ...hammaddeler.filter((k) => ekler.includes(k.no))].map((k) => ({ no: k.no, surum: k.surum }));
      ortakKaydet.mutate({
        ad: (ad.trim() || adOnerisi).slice(0, 80), tur, kullanimYerleri: yerler, notu: null, nitelikler, genisOnay: genis, kosul: kosulYazimi(kosul), hedefler,
      }, {
        onSuccess: (c) => { bildir('tamam', `Alternatif ${String(c.bagli.length)} malzemeye kaydedildi`); kapat(); },
        onError: hataGoster,
      });
      return;
    }
    kaydet.mutate({
      ...(set ? { id: set.id, surum: set.surum } : {}),
      anaNo: ana.no, ad: (ad.trim() || adOnerisi).slice(0, 80), tur, kullanimYerleri: yerler, notu: set?.notu ?? null, nitelikler, genisOnay: genis,
      kosul: kosulYazimi(kosul),
    }, {
      onSuccess: (c) => { bildir('tamam', `Alternatif kaydedildi · ${c.uyanSayisi > 0 ? `${String(c.uyanSayisi)} kart uyuyor` : 'şimdilik uyan kart yok'}`); kapat(); },
      onError: hataGoster,
    });
  };
  // Aynı aile ve formdaki öteki hammaddeler (ortak kartın bağlanabildiği kartlar); seçilenler her zaman listede kalır.
  const adaylar = hammaddeler.filter((k) => k.no !== ana.no && k.kayit.fam === ana.kayit.fam && k.kayit.form === ana.kayit.form);
  const ekSuz = ekAra.trim().toLocaleLowerCase('tr');
  const gorunenAdaylar = adaylar.filter((k) => ekler.includes(k.no) || ekSuz === '' || `${kodu(k)} ${k.kayit.com.ad}`.toLocaleLowerCase('tr').includes(ekSuz)).slice(0, 40);
  // Uyan kart sayısı yalnız ana kartın tanımıyla hesaplanır; başka malzeme seçiliyken bunu söyler.
  const sayacTemel = o === undefined ? null : o.uyanSayisi > 0 ? `${String(o.uyanSayisi)} kart uyuyor` : 'Uyan kart yok';
  const sayac = sayacTemel !== null && ekler.length > 0 ? `${sayacTemel} (ana kart için)` : sayacTemel;
  return (
    <>
      <div className="tc-altf-govde">
        <section className="tc-altf-bolum" aria-label="Kabul edilenler">
          <h4 className="tc-altf-baslik"><span className="tc-altf-no">2</span>Yerine ne kabul edilir?</h4>
          <div className="tc-altf-satir">
            <span className="tc-altf-ad">Kalite <span className="tc-alt-soluk">Ana kart: {anaKalite ?? 'yok'}</span></span>
            {kaliteler.length === 0 ? <span className="tc-alt-soluk">Kartta kalite yok</span>
              : <Cipler etiket="Kalite" degerler={kaliteler} secili={deger.kalite} muadil={new Set(kMuadil)} ana={anaKalite} degistir={(l) => degerYaz({ ...deger, kalite: l })} />}
          </div>
          <div className="tc-altf-satir">
            <span className="tc-altf-ad">Durum <span className="tc-alt-soluk">Ana kart: {anaDurum ?? 'yok'}</span></span>
            {durumlar.length === 0 ? <span className="tc-alt-soluk">Kartta durum yok</span>
              : <Cipler etiket="Durum" degerler={durumlar} secili={deger.durum} muadil={new Set(dMuadil)} ana={anaDurum} degistir={(l) => degerYaz({ ...deger, durum: l })} />}
          </div>
          {olculer.map(([a, v]) => {
            const x = deger.olcu[a] ?? { kip: 'serbest' as const, alt: '', ust: '' };
            const degis = (y: Partial<OlcuSecimi>) => degerYaz({ ...deger, olcu: { ...deger.olcu, [a]: { ...x, ...y } } });
            const ad_ = NITELIK_ADI[a] ?? a;
            const kipler: OlcuKipi[] = x.kip === 'pay' ? ['ayni', 'pay', 'aralik', 'serbest'] : ['ayni', 'aralik', 'serbest'];
            const hata = eksik?.olcu === a ? eksik.ileti : undefined;
            return (
              <div key={a} className="tc-altf-satir">
                <span className="tc-altf-ad">{ad_} <span className="tc-alt-soluk">Ana kart: {sayi(v)} mm</span></span>
                <div className="tc-altf-olcu">
                  <div className="tc-tablo-cipler tc-altf-cipler" role="group" aria-label={`${ad_} kabulü`}>
                    {kipler.map((k) => (
                      <Dugme key={k} aria-pressed={x.kip === k}
                        onClick={() => degis({ kip: k, ...(k === 'aralik' && x.kip !== 'aralik' ? { alt: String(v), ust: String(v) } : {}) })}>
                        {OLCU_KIP_ADI[k]}
                      </Dugme>
                    ))}
                  </div>
                  {(x.kip === 'aralik' || x.kip === 'pay') && (
                    <span className="tc-altf-aralik">
                      <Girdi etiket={x.kip === 'pay' ? 'Altına (mm)' : 'En az (mm)'} inputMode="decimal" value={x.alt} onChange={(e) => degis({ alt: e.target.value })} hata={hata} />
                      <Girdi etiket={x.kip === 'pay' ? 'Üstüne (mm)' : 'En çok (mm)'} inputMode="decimal" value={x.ust} onChange={(e) => degis({ ust: e.target.value })} />
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          {nitelikler.length > 0 && nitelikler.every((n) => n.kip === 'birebir') && (
            <Bant ton="uyari" baslik="Bütün şartlar Aynı" rol="note">
              Yalnız ana kartla aynı değerdeki kartlar uyar. Gevşetmek istediğiniz yerde başka kalite ya da durum işaretleyin, ölçüyü Aralık yapın.
            </Bant>
          )}
          {set === null && adaylar.length > 0 && (
            <AcilirBolum baslik="Başka malzemelere de" sayi={ekler.length || undefined} simge="layers">
              <p className="tc-alt-not">Aynı tanım seçilen malzemelerin her birine yazılır; Aynı seçilen alan her malzemenin kendi değerini izler, Aralık hepsinde aynıdır. Sonra Genel kurallar &gt; Ortak kartlar'dan birlikte değişir.</p>
              <Girdi etiket="Malzeme ara" type="search" placeholder="Kod ya da ad" value={ekAra} onChange={(e) => ekAraYaz(e.target.value)} />
              <div role="group" aria-label="Başka malzemeler" className="tc-altf-ekler">
                {gorunenAdaylar.map((k) => (
                  <IsaretKutusu key={k.no} etiket={`${kodu(k)} · ${k.kayit.com.ad}`} checked={ekler.includes(k.no)}
                    onChange={(e) => eklerYaz(e.target.checked ? [...ekler, k.no] : ekler.filter((x) => x !== k.no))} />
                ))}
              </div>
            </AcilirBolum>
          )}
          <AcilirBolum baslik="Tür, ad ve nerede kullanılır" simge="gear">
            <div className="tc-altf-ek">
              <Secim etiket="Tür" value={tur} onChange={(e) => turYaz(e.target.value as MuadilTuru)}
                secenekler={(['tam', 'ust', 'sartli'] as const).map((t) => ({ deger: t, baslik: TUR_ADI[t] }))} />
              <Girdi etiket="Ad" placeholder={adOnerisi} value={ad} onChange={(e) => adYaz(e.target.value)} maxLength={80} />
              <div role="group" aria-label="Nerede kullanılır" className="tc-altf-yerler">
                {YERLER.map((y) => (
                  <IsaretKutusu key={y} etiket={YER_ADI[y]} checked={yerler.includes(y)}
                    onChange={(e) => yerlerYaz(e.target.checked ? [...yerler, y] : yerler.filter((z) => z !== y))} />
                ))}
              </div>
            </div>
          </AcilirBolum>
          {(digerler.length > 0 || deger.korunan.length > 0) && (
            <AcilirBolum baslik="Diğer şartlar" sayi={digerSayisi > 0 ? digerSayisi : undefined} simge="list">
              {digerler.map(([a, v]) => (
                <div key={a} className="tc-altf-satir">
                  <span className="tc-altf-ad">{NITELIK_ADI[a] ?? a} <span className="tc-alt-soluk">Ana kart: {v}</span></span>
                  <div className="tc-tablo-cipler tc-altf-cipler" role="group" aria-label={`${NITELIK_ADI[a] ?? a} kabulü`}>
                    {([true, false] as const).map((x) => (
                      <Dugme key={String(x)} aria-pressed={(deger.diger[a] ?? false) === x} onClick={() => degerYaz({ ...deger, diger: { ...deger.diger, [a]: x } })}>
                        {x ? 'Aynı' : 'Fark etmez'}
                      </Dugme>
                    ))}
                  </div>
                </div>
              ))}
              {deger.korunan.length > 0 && (
                <>
                  <p className="tc-alt-not">Bu şartlar kayıtta aynen kalır.</p>
                  <KabulOzeti n={deger.korunan.map((n) => ({ ...bos, ...n }))} />
                </>
              )}
            </AcilirBolum>
          )}
          <AcilirBolum baslik="Koşullar" sayi={kosulOzeti(kosul).length || undefined} simge="lock">
            <KosullarBolumu kartlar={kartlar} deger={kosul} degistir={kosulYaz} set={onaylar} bildir={(m, ton) => bildir(ton ?? 'bilgi', m)} basliksiz />
          </AcilirBolum>
        </section>
        <section className="tc-altf-bolum" aria-label="Uyan kartlar" aria-live="polite">
          <h4 className="tc-altf-baslik"><span className="tc-altf-no">3</span>Bu tanıma uyan kartlar
            {o && <Rozet ton={o.uyanSayisi > 0 ? 'tamam' : 'pasif'}>{String(o.uyanSayisi)}</Rozet>}
          </h4>
          {olcuHatali ? <p className="tc-alt-bos">Ölçü düzelince uyan kartlar yeniden hesaplanır.</p>
            : nitelikler.length === 0 ? <p className="tc-alt-bos">Bir sınır seçince uyan kartlar burada görünür.</p>
            : onizleme.isPending ? <DurumKutusu durum="yukleniyor" /> : o === undefined ? null : (
              <>
                {o.uyanlar.length === 0 ? <p className="tc-alt-bos">Katalogda şimdilik bu tanıma uyan kart yok. Kaydedebilirsiniz; uyan kart açılınca kendiliğinden girer.</p> : (
                  <ul className="tc-altf-liste">
                    {o.uyanlar.map((k) => <li key={k.no}><b className="mono">{k.kod ?? `#${String(k.no)}`}</b> <span className="tc-alt-soluk">{k.ad}</span></li>)}
                  </ul>
                )}
                {o.yakinlar.length > 0 && (
                  <AcilirBolum baslik="Az farkla uymayanlar" sayi={Math.min(o.yakinlar.length, 6)} simge="help">
                    <ul className="tc-altf-liste">
                      {o.yakinlar.slice(0, 6).map((k) => <li key={k.no}><b className="mono">{k.kod ?? `#${String(k.no)}`}</b> <span className="tc-alt-soluk">uymayan: {nedenMetni(k.neden)}</span></li>)}
                    </ul>
                  </AcilirBolum>
                )}
                {(genisMi || genisSor) && <IsaretKutusu etiket="Bu kadar geniş olduğunu biliyorum" checked={genis} onChange={(e) => genisYaz(e.target.checked)} />}
              </>
            )}
        </section>
      </div>
      {cakisma && (
        <Bant ton="uyari" baslik="Bu alternatifi başkası değiştirdi" rol="alert"
          eylem={yenile && <Dugme simge="rotate" onClick={yenile}>Kaydı yenile</Dugme>}>
          Kaydedilmedi. Kaydı yenileyip son hâlini görün, sonra yeniden değiştirin.
        </Bant>
      )}
      <div className="tc-altf-eylem">
        {engel !== null ? <span className="tc-alt-soluk tc-altf-engel" role="status">{engel}</span>
          : sayac !== null && <span className="tc-altf-sayac" role="status">{sayac}</span>}
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={engel !== null || kaydet.isPending || ortakKaydet.isPending} onClick={yaz}>
          {ortak ? `${String(ekler.length + 1)} malzemeye kaydet` : 'Kaydet'}
        </Dugme>
      </div>
    </>
  );
}
