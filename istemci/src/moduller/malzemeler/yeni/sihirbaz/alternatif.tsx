import { useMemo } from 'react';
import type { AlternatifSeti, KullanimYeri, MuadilTuru, SetNiteligiYazimi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { Bant, IsaretKutusu, Rozet } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import * as S from '../sabitler/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KatalogKarti } from '../tipler.ts';
import { CipAlani, KipSecici } from '../alternatifler/set-parcalari.tsx';
import { TUR_ADI, YERLER, YER_ADI } from '../alternatifler/tablo.ts';
import { useKartAlternatifleri, useSetKaydet, useSetOnizleme } from '../alternatifler/veri.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useSihirbaz } from './baglam.ts';
import { kopyaTaslagi, type Acilis } from './acilis.ts';
import type { Taslak } from './durum.ts';
import { aileler, formlar } from './turler.ts';
import { Kutu, MetinAlani, Yardim } from './parcalar.tsx';
import { BOS_KOSUL, KosullarBolumu, kosulDurumu, kosulEksigi, kosulOzeti, kosulYazimi, type KosulDurumu } from './kosullar.tsx';
import '../alternatifler/alternatifler.css';

// 4280: alternatif, yeni kart açar gibi aynı sihirbazla açılır. Ana kartın değerleri dolu gelir; her alanda kip seçilir: Aynı (ana kartı
// izler), Bunlardan biri (işaretli değerler), Aralık ya da Pay (ölçü), Serbest (sınır yok). Kayıt yeni kart değil, ana kartın alternatif
// kartıdır (malzeme_alternatif_seti + nitelikleri).
export type AlanKipi = 'ayni' | 'biri' | 'aralik' | 'pay' | 'serbest';
export interface AlanDurumu { kip: AlanKipi; degerler: string[]; alt: string; ust: string }
export interface AlternatifBag {
  anaKimlik: string; anaKod: string; anaNo: number; ad: string; tur: MuadilTuru; yerler: KullanimYeri[];
  kipler: Record<string, AlanDurumu>;
  // K5: eşikten geniş set kayıtta "bu kadar geniş olduğunu biliyorum" işareti ister.
  genisOnay?: boolean;
  // Düzenlenen set: kimlik ve okunan sürüm (Risk b3: yalnız kayıtta, sürüm denetimiyle yazılır). Sihirbazda alanı olmayan nitelik (eski
  // birleşik 'standart') korunur ve aynen geri yazılır; not da aynen kalır.
  setId?: number; setSurum?: number; korunan?: SetNiteligiYazimi[]; notu?: string | null;
  // 4280 (M1 a): koşullar. Eski yarım taslakta yoksa koşulsuz sayılır.
  kosul?: KosulDurumu;
  // 4280 D6b: ortak alternatif kartı (4089 a). Ana kart yoktur (anaNo 0): Aynı her bağlı malzemenin kendi değeridir.
  ortak?: OrtakBag;
}
export interface OrtakBag { id?: number; surum?: number; bagli: { setId: number; kod: string | null; uyanSayisi: number }[]; genisSor?: boolean }
export const ALTERNATIF = '_alternatif';
export function alternatifBag(d: Taslak): AlternatifBag | null {
  const a = d[ALTERNATIF];
  return a !== null && typeof a === 'object' && typeof (a as Partial<AlternatifBag>).anaKimlik === 'string' ? a as AlternatifBag : null;
}

export const ALT_YARDIM = [
  'Alternatif ana kartla aynı türde ve ailede kalır.',
  'Kalite ve kimyasal standart: ana kartla aynı mı, şunlardan biri mi, serbest mi?',
  'Form, ölçü ve tolerans: ölçüde aralık (en az, en çok) ya da ana ölçüye pay verilebilir.',
  'Kondisyon, ısıl işlem, mekanik standart, iç yapı ve yüzey.',
  'Hangi sertifikayla gelmesi gerektiği.',
  'Alternatifin türü, nerede önerileceği ve hangi koşulda geçerli olduğu.',
  'Ana kart ile alternatif yan yana; uyan kartlar şimdi sayılır.',
];
export const ALT_ADIM_ADLARI = ['Tür ve aile', 'Kalite ve standart', 'Form, ölçü, tolerans', 'Kondisyon, üretim, yüzey', 'Belge', 'Koşullar ve kullanım', 'Özet ve kayıt'];

const LISTE_KIPLERI: readonly { kip: AlanKipi; ad: string }[] = [{ kip: 'ayni', ad: 'Aynı' }, { kip: 'biri', ad: 'Bunlardan biri' }, { kip: 'serbest', ad: 'Serbest' }];
const OLCU_KIPLERI: readonly { kip: AlanKipi; ad: string }[] = [{ kip: 'ayni', ad: 'Aynı' }, { kip: 'pay', ad: 'Pay' }, { kip: 'aralik', ad: 'Aralık' }, { kip: 'serbest', ad: 'Serbest' }];
const BOS: AlanDurumu = { kip: 'ayni', degerler: [], alt: '', ust: '' };
export const SERBEST: AlanDurumu = { kip: 'serbest', degerler: [], alt: '', ust: '' };
// Ortak kartta yazılmamış alan Serbest'tir; alternatifte Aynı.
export const bosAlan = (bag: AlternatifBag): AlanDurumu => (bag.ortak ? SERBEST : BOS);
// Sihirbaz alanı -> set niteliği. Ölçüler 'olcu.<anahtar>'; Serbest ve değersiz "Bunlardan biri" satır yazmaz (alan serbesttir).
const NITELIK_ADI: Readonly<Record<string, SetNiteligiYazimi['nitelik']>> = {
  kalite: 'kalite', form: 'form', durum: 'durum', tol: 'tolerans', yuzey: 'yuzey', isil: 'islem',
  kimstd: 'kimstd', mekstd: 'mekstd', olcustd: 'olcustd', kaplamastd: 'kaplamastd', ut: 'ut', sertifika: 'sertifika',
};
export const OLCU_ADLARI = new Set<string>(['d', 's', 'a', 'b', 't', 'D', 'h', 'l']);

// Alternatifte sorulan alanlar (adim sirasiyla). Teknik degerler kaliteden gelir; alternatifte ayrica sorulmaz.
const ISIL = new Set(S.M_ISLEM.slice(0, S.M_ISLEM.indexOf('Hidrojen gevrekliği giderme') + 1));
export const ADIM_ALANLARI: Record<number, readonly { alan: string; ad: string }[]> = {
  1: [{ alan: 'kalite', ad: 'Kalite' }, { alan: 'kimstd', ad: 'Kimyasal bileşim standardı' }],
  2: [{ alan: 'form', ad: 'Form' }, { alan: 'olcustd', ad: 'Ölçü standardı' }, { alan: 'tol', ad: 'Ölçü toleransı' }],
  3: [{ alan: 'durum', ad: 'Kondisyon' }, { alan: 'isil', ad: 'Isıl işlem' }, { alan: 'mekstd', ad: 'Mekanik özellik standardı' }, { alan: 'ut', ad: 'Ultrasonik muayene' }, { alan: 'yuzey', ad: 'Yüzey' }, { alan: 'kaplamastd', ad: 'Kaplama standardı' }],
  4: [{ alan: 'sertifika', ad: 'Sertifika' }],
};

const metin = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' || typeof v === 'number' ? String(v) : '');

// Alanin ana karttaki degeri (Ayni kipinde izlenen).
function anaDegeri(alan: string, d: Taslak, b: KuralBaglami): string {
  switch (alan) {
    case 'kalite': return K.grade(d, b)?.ad ?? metin(d.grade);
    case 'form': return d.form ? formlar()[d.form]?.ad ?? d.form : '';
    case 'tol': return d.tol ?? '';
    case 'sertifika': return metin(d.com.sertifika);
    case 'isil': return (Array.isArray(d.opts['islem']) ? (d.opts['islem'] as string[]) : []).filter((x) => ISIL.has(x)).join(', ');
    default: return metin(d.opts[alan]);
  }
}

// Bunlardan biri icin secenekler: sihirbazin kendi listeleri (aile, sinif, form) ve katalogdaki kartlarin degerleri.
function secenekler(alan: string, d: Taslak, b: KuralBaglami, kartlar: readonly KatalogKarti[]): { degerler: string[]; ad: (x: string) => string } {
  const f = d.fam ? aileler(b)[d.fam] : undefined;
  const c = f && d.cls ? f.classes[d.cls] : undefined;
  const ayniAile = kartlar.filter((k) => k.kayit.tur === 'hammadde' && k.kayit.fam === d.fam);
  const katalog = (oku: (k: KatalogKarti) => unknown) => ayniAile.flatMap((k) => { const v = oku(k); return Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []; });
  const tek = (l: readonly string[]) => [...new Set(l)].filter((x) => x.trim() !== '');
  const aile = (k: string): string[] => {
    const o = f?.opts.find((x) => x.k === k);
    if (!o) return [];
    if (!o.from) return [...(o.opts ?? [])];
    if (k === 'mekstd') return [...K.mekanikStandartlari(c, d.form)];
    const l = c?.[o.from];
    return Array.isArray(l) ? l.map(String) : [];
  };
  switch (alan) {
    case 'kalite': {
      const gr = (c?.grades ?? []).filter((g) => !g.gizli);
      const ad = (x: string) => gr.find((g) => g.kod === x)?.ad ?? x;
      return { degerler: tek([...gr.map((g) => g.kod), ...katalog((k) => k.kayit.grade)]), ad };
    }
    case 'form': return { degerler: tek([...(f?.forms ?? [])]), ad: (x) => formlar()[x]?.ad ?? x };
    case 'tol': return { degerler: tek([...(d.form && d.fam ? S.TOLP[d.form]?.[d.fam] ?? [] : []), ...katalog((k) => k.kayit.tol)]), ad: (x) => x };
    case 'sertifika': return { degerler: tek([...S.SERTIFIKA]), ad: (x) => x };
    case 'isil': return { degerler: tek(aile('islem').filter((x) => ISIL.has(x))), ad: (x) => x };
    case 'kimstd': return { degerler: tek([...(K.grade(d, b)?.stds ?? []), ...aile('kimstd'), ...katalog((k) => (k.kayit.opts as Record<string, unknown> | undefined)?.['kimstd'])]), ad: (x) => x };
    default: return { degerler: tek([...aile(alan), ...katalog((k) => (k.kayit.opts as Record<string, unknown> | undefined)?.[alan])]), ad: (x) => x };
  }
}

export function alternatifTaslagi(ana: KatalogKarti, b: KuralBaglami): Acilis {
  const a = kopyaTaslagi(ana, b);
  const d = a.taslak;
  // Her alan Aynı başlar (ana kartın değeri izlenir); kullanıcı yalnız gevşeteceğini değiştirir.
  const fm = d.form ? formlar()[d.form] : undefined;
  const kipler: Record<string, AlanDurumu> = Object.fromEntries([
    ...[1, 2, 3, 4].flatMap((i) => ADIM_ALANLARI[i] ?? []).map((x) => [x.alan, { ...BOS }]),
    ...(fm?.dims ?? []).map(([k]) => [`olcu.${k}`, { ...BOS }]),
  ]);
  d[ALTERNATIF] = {
    anaKimlik: ana.kimlik, anaKod: ana.kayit.com.kod, anaNo: ana.no, ad: '', tur: 'tam', yerler: [...YERLER], kipler, kosul: BOS_KOSUL,
  } satisfies AlternatifBag;
  return { taslak: d, adim: 1, ileti: null };
}

const ALAN_ADI: Readonly<Record<string, string>> = { tolerans: 'tol', islem: 'isil' };
const sayiMetni = (v: number | null): string => (v === null ? '' : String(v));

// Kayıtlı nitelikleri sihirbaz alanlarına çevirir: satırı olmayan alan Serbest, birebir Aynı, değer listesi Bunlardan biri; ölçüde Pay ya da
// Aralık. Sihirbazda alanı olmayan nitelik korunur.
export function nitelikKipleri(nitelikler: AlternatifSeti['nitelikler'], olculer: readonly string[]): { kipler: Record<string, AlanDurumu>; korunan: SetNiteligiYazimi[] } {
  const kipler: Record<string, AlanDurumu> = {};
  for (const x of [1, 2, 3, 4].flatMap((i) => ADIM_ALANLARI[i] ?? [])) kipler[x.alan] = { ...SERBEST };
  for (const k of olculer) kipler[`olcu.${k}`] = { ...SERBEST };
  const korunan: SetNiteligiYazimi[] = [];
  for (const n of nitelikler) {
    if (OLCU_ADLARI.has(n.nitelik)) {
      kipler[`olcu.${n.nitelik}`] = n.kip === 'birebir' ? { ...BOS }
        : n.kip === 'pay' ? { kip: 'pay', degerler: [], alt: sayiMetni(n.payAlt), ust: sayiMetni(n.payUst) }
          : { kip: 'aralik', degerler: [], alt: sayiMetni(n.alt), ust: sayiMetni(n.ust) };
      continue;
    }
    const alan = ALAN_ADI[n.nitelik] ?? n.nitelik;
    if (!(alan in NITELIK_ADI) || !(alan in kipler)) { korunan.push({ ...n }); continue; }
    kipler[alan] = n.kip === 'birebir' ? { ...BOS } : { ...BOS, kip: 'biri', degerler: [...(n.degerler ?? [])] };
  }
  return { kipler, korunan };
}

// Var olan seti sihirbaz alanlarına çevirir: satırı olmayan alan Serbest, birebir Aynı, değer listesi Bunlardan biri; ölçüde Pay ya da Aralık.
export function setTaslagi(ana: KatalogKarti, set: AlternatifSeti, b: KuralBaglami): Acilis {
  const a = alternatifTaslagi(ana, b);
  const fm = a.taslak.form ? formlar()[a.taslak.form] : undefined;
  const { kipler, korunan } = nitelikKipleri(set.nitelikler, (fm?.dims ?? []).map(([k]) => k));
  const bag = alternatifBag(a.taslak)!;
  a.taslak[ALTERNATIF] = {
    ...bag, ad: set.ad, tur: set.tur, yerler: [...set.kullanimYerleri], kipler, genisOnay: set.genisOnay, setId: set.id, setSurum: set.surum, korunan, notu: set.notu,
    kosul: kosulDurumu(set.kosul),
  } satisfies AlternatifBag;
  return { taslak: a.taslak, adim: ALT_ADIM_ADLARI.length - 1, ileti: null };
}

export function useAlternatif() {
  const s = useSihirbaz();
  const bag = alternatifBag(s.taslak);
  if (!bag) throw new Error('Alternatif bağı yok');
  const yaz = (ek: Partial<AlternatifBag>) => { s.degistir((t) => { t[ALTERNATIF] = { ...(alternatifBag(t) ?? bag), ...ek }; }); };
  const kipYaz = (alan: string, ek: Partial<AlanDurumu>) => { yaz({ kipler: { ...bag.kipler, [alan]: { ...(bag.kipler[alan] ?? BOS), ...ek } } }); };
  return { ...s, bag, yaz, kipYaz };
}

export function AlanSatiri({ alan, ad }: { alan: string; ad: string }) {
  const { taslak: d, b, kartlar, bag, kipYaz } = useAlternatif();
  const ortak = bag.ortak !== undefined;
  const x = bag.kipler[alan] ?? bosAlan(bag);
  const ana = anaDegeri(alan, d, b);
  const s = useMemo(() => secenekler(alan, d, b, kartlar), [alan, d, b, kartlar]);
  const anaListe = ortak ? [] : alan === 'kalite' ? [metin(d.grade)] : alan === 'form' ? [metin(d.form)] : ana.split(', ').filter(Boolean);
  const kip = (k: AlanKipi) => { kipYaz(alan, { kip: k, degerler: k === 'biri' && x.degerler.length === 0 ? anaListe : x.degerler }); };
  const cip = (v: string) => { kipYaz(alan, { degerler: x.degerler.includes(v) ? x.degerler.filter((y) => y !== v) : [...x.degerler, v] }); };
  return (
    <div className="tc-kalt-nit" data-alan={alan}>
      <div className="tc-kalt-nit-bas"><b>{ad}</b>{!ortak && <span className="tc-alt-soluk">{`ana kart: ${ana || 'yok'}`}</span>}</div>
      <KipSecici ad={ad} kipler={LISTE_KIPLERI} deger={x.kip} degistir={kip} />
      {x.kip === 'ayni' && (
        <span className="tc-alt-soluk">{ortak ? 'Her bağlı malzemenin kendi değeri' : ana ? `${ana} · ana kart değişirse izler` : 'Ana kartta boş: alternatifte de boş olmalı'}</span>
      )}
      {x.kip === 'biri' && <CipAlani baslik={`${ad} değerleri`} degerler={[...new Set([...s.degerler, ...x.degerler])]} secili={x.degerler} ad={s.ad} degistir={cip} />}
      {x.kip === 'serbest' && <span className="tc-alt-soluk">Bu alanda sınır yok.</span>}
    </div>
  );
}

export function OlcuSatiri({ alan, ad, birim }: { alan: string; ad: string; birim: string }) {
  const { taslak: d, bag, kipYaz } = useAlternatif();
  const ortak = bag.ortak !== undefined;
  const x = bag.kipler[`olcu.${alan}`] ?? bosAlan(bag);
  const ana = metin(d.dims[alan]);
  const yaz = (ek: Partial<AlanDurumu>) => { kipYaz(`olcu.${alan}`, ek); };
  const sayi = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
  const hata = x.kip === 'aralik' && sayi(x.alt) !== null && sayi(x.ust) !== null && (sayi(x.alt) ?? 0) > (sayi(x.ust) ?? 0) ? 'En az en çoktan büyük olamaz.' : '';
  return (
    <div className="tc-kalt-nit" data-alan={alan}>
      <div className="tc-kalt-nit-bas"><b>{ad}</b>{!ortak && <span className="tc-alt-soluk">{`ana kart: ${ana ? `${ana} ${birim}` : 'yok'}`}</span>}</div>
      <KipSecici ad={ad} kipler={OLCU_KIPLERI} deger={x.kip} degistir={(k) => { yaz({ kip: k }); }} />
      {x.kip === 'ayni' && <span className="tc-alt-soluk">{ortak ? 'Her bağlı malzemenin kendi ölçüsü' : `${ana} ${birim} · ana kart değişirse izler`}</span>}
      {(x.kip === 'aralik' || x.kip === 'pay') && (
        <div className="tc-kalt-bagla tc-kalt-aralik">
          <MetinAlani etiket={x.kip === 'pay' ? `${ad} alt pay (−)` : `${ad} en az`} sayi birim={birim} deger={x.alt} yaz={(v) => { yaz({ alt: v === '' || v === null || v === undefined ? '' : String(v) }); }} />
          <MetinAlani etiket={x.kip === 'pay' ? `${ad} üst pay (+)` : `${ad} en çok`} sayi birim={birim} deger={x.ust} yaz={(v) => { yaz({ ust: v === '' || v === null || v === undefined ? '' : String(v) }); }} />
        </div>
      )}
      {x.kip === 'pay' && ortak && <span className="tc-alt-soluk">Pay her bağlı malzemenin kendi ölçüsüne uygulanır.</span>}
      {x.kip === 'aralik' && ortak && <span className="tc-alt-soluk">Aralık her bağlı malzemenin kendi ölçüsünü içermeli.</span>}
      {x.kip === 'pay' && !ortak && ana && <span className="tc-alt-soluk">{`Kabul: ${String(Number(ana) - (sayi(x.alt) ?? 0))} – ${String(Number(ana) + (sayi(x.ust) ?? 0))} ${birim}`}</span>}
      {hata && <span className="tc-kalt-hata" role="alert">{hata}</span>}
      {x.kip === 'serbest' && <span className="tc-alt-soluk">Bu ölçüde sınır yok.</span>}
    </div>
  );
}

function AileOzeti() {
  const { taslak: d, b, bag } = useAlternatif();
  const f = d.fam ? aileler(b)[d.fam] : undefined;
  const c = f && d.cls ? f.classes[d.cls] : undefined;
  return (
    <Kutu baslik="Tür ve aile">
      <p>{`Hammadde · ${f?.ad ?? '—'}${c ? ` / ${c.ad}` : ''}`}</p>
      <Yardim>{`Alternatif ${bag.anaKod} ile aynı türde ve ailede kalır. Başka aileden bir malzeme için yeni kart açıp "Kart ekle" ile bağlayın.`}</Yardim>
    </Kutu>
  );
}

function KosulAdimi() {
  const { bag, yaz, kartlar, bildir } = useAlternatif();
  const set = useKartAlternatifleri(bag.anaNo).data?.setler.find((x) => x.id === bag.setId) ?? null;
  const yer = (y: KullanimYeri) => { yaz({ yerler: bag.yerler.includes(y) ? bag.yerler.filter((x) => x !== y) : [...bag.yerler, y] }); };
  return (
    <>
      <div className="tc-kalt-nit">
        <div className="tc-kalt-nit-bas"><b>Tür</b><span className="tc-alt-soluk">Tam: her yerde doğrudan · Üst: daha iyi, genelde pahalı · Şartlı: koşula bağlı</span></div>
        <KipSecici ad="Tür" kipler={(['tam', 'ust', 'sartli'] as const).map((t) => ({ kip: t, ad: TUR_ADI[t] }))} deger={bag.tur} degistir={(t) => { yaz({ tur: t }); }} />
      </div>
      <CipAlani baslik="Nerede önerilsin" degerler={[...YERLER]} secili={bag.yerler} ad={(x) => YER_ADI[x as KullanimYeri]} degistir={(x) => { yer(x as KullanimYeri); }} />
      <KosullarBolumu kartlar={kartlar} deger={bag.kosul ?? BOS_KOSUL} degistir={(k) => { yaz({ kosul: k }); }} set={set} bildir={bildir} />
    </>
  );
}

// Ozette her alan bir satir: ana kart ve alternatifte kabul edilen.
export function alternatifSatirlari(d: Taslak, b: KuralBaglami, bag: AlternatifBag, kartlar: readonly KatalogKarti[]): { ad: string; ana: string; alt: string }[] {
  const fm = d.form ? formlar()[d.form] : undefined;
  const olcu = (fm?.dims ?? []).map(([k, ad, u]) => ({ alan: `olcu.${k}`, ad, birim: u || 'mm', ana: metin(d.dims[k]) }));
  const l = [1, 2, 3, 4].flatMap((i) => (ADIM_ALANLARI[i] ?? []).map((x) => ({ ...x, olcu: false as const })));
  const satir = (alan: string, ad: string, ana: string, alt: string) => ({ ad, ana: ana || 'yok', alt });
  const liste = l.map(({ alan, ad }) => {
    const x = bag.kipler[alan] ?? BOS;
    const ana = anaDegeri(alan, d, b);
    const s = secenekler(alan, d, b, kartlar);
    const alt = x.kip === 'ayni' ? 'Aynı' : x.kip === 'serbest' ? 'Serbest' : x.degerler.length ? x.degerler.map(s.ad).join(' / ') : 'Serbest';
    return satir(alan, ad, ana, alt);
  });
  const olculer = olcu.map(({ alan, ad, birim, ana }) => {
    const x = bag.kipler[alan] ?? BOS;
    const alt = x.kip === 'ayni' ? 'Aynı' : x.kip === 'serbest' ? 'Serbest'
      : x.kip === 'aralik' ? `${x.alt || '…'} – ${x.ust || '…'} ${birim}` : `−${x.alt || '0'} / +${x.ust || '0'} ${birim}`;
    return satir(alan, ad, ana ? `${ana} ${birim}` : '', alt);
  });
  const korunan = (bag.korunan ?? []).map((n) => satir(n.nitelik, n.nitelik === 'standart' ? 'Standart (birleşik liste)' : n.nitelik, '',
    n.kip === 'birebir' ? 'Aynı' : (n.degerler ?? []).join(' / ')));
  return [...liste.slice(0, 3), ...olculer, ...liste.slice(3), ...korunan];
}

export function alternatifNitelikleri(bag: AlternatifBag): SetNiteligiYazimi[] {
  const bos = { degerler: null, alt: null, ust: null, payAlt: null, payUst: null };
  return [...Object.entries(bag.kipler).flatMap(([alan, x]): SetNiteligiYazimi[] => {
    const o = alan.startsWith('olcu.') ? alan.slice(5) : null;
    const n = o !== null ? (OLCU_ADLARI.has(o) ? o as SetNiteligiYazimi['nitelik'] : undefined) : NITELIK_ADI[alan];
    if (!n || x.kip === 'serbest') return [];
    if (x.kip === 'ayni') return [{ nitelik: n, kip: 'birebir', ...bos }];
    if (x.kip === 'biri') return o === null && x.degerler.length ? [{ nitelik: n, kip: null, ...bos, degerler: x.degerler }] : [];
    if (o === null) return [];
    const s = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
    if (x.kip === 'pay') return [{ nitelik: n, kip: 'pay', ...bos, payAlt: s(x.alt) ?? 0, payUst: s(x.ust) ?? 0 }];
    const alt = s(x.alt), ust = s(x.ust);
    return alt === null && ust === null ? [] : [{ nitelik: n, kip: 'aralik', ...bos, alt, ust }];
  }), ...(bag.korunan ?? [])];
}

function OzetAdimi() {
  const { taslak: d, b, kartlar, bag, yaz } = useAlternatif();
  const satirlar = alternatifSatirlari(d, b, bag, kartlar);
  const onizleme = useSetOnizleme(bag.anaNo, alternatifNitelikleri(bag), true);
  const esik = useKartAlternatifleri(bag.anaNo).data?.genisEsik ?? null;
  const yazilan = alternatifNitelikleri(bag);
  const hepsiAyni = yazilan.length > 0 && yazilan.every((n) => n.kip === 'birebir');
  const uyanlar = onizleme.data?.uyanlar ?? [];
  const yakinlar = onizleme.data?.yakinlar ?? [];
  return (
    <>
      <MetinAlani etiket="Alternatifin adı" deger={bag.ad} ipucu={`ör. ${bag.anaKod} yerine ASTM 1045, Ø50-55`} yaz={(v) => { yaz({ ad: String(v) }); }} genis />
      {hepsiAyni && <Bant ton="uyari" baslik="Bütün alanlar Aynı" rol="note">Yalnız ana kartla aynı değerdeki kartlar uyar. Gevşetmek istediğiniz alanı Bunlardan biri, Pay ya da Aralık yapın.</Bant>}
      <Kutu baslik={`${bag.anaKod} yerine kabul edilen`}>
        <div className="tc-my-tablo">
          <table>
            <thead><tr><th scope="col">Alan</th><th scope="col">Ana kart</th><th scope="col">Alternatifte</th></tr></thead>
            <tbody>{satirlar.map((s) => <tr key={s.ad}><td>{s.ad}</td><td>{s.ana}</td><td>{s.alt === 'Aynı' ? <span className="tc-alt-soluk">Aynı</span> : <b>{s.alt}</b>}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="tc-alt-soluk">{`${TUR_ADI[bag.tur]} · ${bag.yerler.map((y) => YER_ADI[y]).join(', ') || 'hiçbir yerde'}`}</p>
        <p className="tc-alt-soluk" data-alan="kosul-ozeti">{`Koşul: ${kosulOzeti(bag.kosul ?? BOS_KOSUL).join(' · ') || 'her yerde geçerli'}`}</p>
      </Kutu>
      <section className="tc-alt-bolum" aria-label="Uyan kartlar" aria-live="polite">
        <h4 className="tc-alt-alt-baslik">{`Uyan kartlar (${String(onizleme.data?.uyanSayisi ?? 0)})`}<span className="tc-alt-soluk"> · şimdi hesaplandı</span></h4>
        <ul className="tc-kalt-liste">
          {uyanlar.map((u) => (
            <li key={u.no} className="tc-kalt-satir"><span className="mono">{u.kod ?? `#${String(u.no)}`}</span><span className="tc-kalt-ad-metin">{`${u.ad ?? ''} · ${u.neden}`}</span><Rozet ton="tamam">Uyar</Rozet></li>
          ))}
          {yakinlar.map((u) => (
            <li key={u.no} className="tc-kalt-satir"><span className="mono tc-kalt-cizili">{u.kod ?? `#${String(u.no)}`}</span><span className="tc-kalt-ad-metin">{`${u.ad ?? ''} · ${u.neden}`}</span><Rozet ton="pasif">Uymaz</Rozet></li>
          ))}
        </ul>
        <p className="tc-alt-soluk">Sonradan açılan uyan kartlar da kendiliğinden girer.</p>
        {esik !== null && (onizleme.data?.uyanSayisi ?? 0) > esik && (
          <IsaretKutusu etiket="Bu kadar geniş olduğunu biliyorum" checked={bag.genisOnay ?? false} onChange={(e) => { yaz({ genisOnay: e.target.checked }); }} />
        )}
      </section>
    </>
  );
}

// İleri ve kayıt için eksik: ters aralık, eksi değer ya da değersiz "Bunlardan biri"; tamamsa null.
export function alternatifEksigi(bag: AlternatifBag): string | null {
  const k = kosulEksigi(bag.kosul ?? BOS_KOSUL);
  if (k !== null) return k;
  const sayi = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
  for (const [alan, x] of Object.entries(bag.kipler)) {
    if (!alan.startsWith('olcu.')) {
      if (x.kip === 'biri' && x.degerler.length === 0) return 'Bunlardan biri seçilen alanda en az bir değer işaretleyin.';
      continue;
    }
    if (x.kip !== 'aralik' && x.kip !== 'pay') continue;
    const a = sayi(x.alt), u = sayi(x.ust);
    if ((a !== null && a < 0) || (u !== null && u < 0)) return 'Ölçüde eksi değer olamaz.';
    if (x.kip === 'aralik' && a !== null && u !== null && a > u) return 'Ölçü aralığında en az en çoktan büyük.';
  }
  return null;
}

// Kayıtta ayrıca: hiç sınır yoksa (hepsi Serbest) set bütün kartları kabul ederdi; kaydedilmez.
export function alternatifKayitEksigi(bag: AlternatifBag): string | null {
  const e = alternatifEksigi(bag) ?? (alternatifNitelikleri(bag).length === 0 ? 'En az bir alanı Aynı ya da sınırlı yapın.' : null);
  if (e !== null || !bag.ortak) return e;
  if (bag.ad.trim() === '') return 'Ortak kartın adını yazın.';
  return bag.yerler.length === 0 ? 'En az bir yer seçin.' : null;
}

// Kayıt set ucuna gider; düzenlenen sette kimlik ve okunan sürümle (başkası değiştirdiyse sunucu 409 döner). Hiç satır yoksa sunucu reddeder.
export function useAlternatifKaydet(bildir: (m: string, ton?: 'tamam' | 'bilgi' | 'hata') => void, don: (kimlik: string) => void) {
  const kaydet = useSetKaydet();
  return {
    suruyor: kaydet.isPending,
    calistir: (bag: AlternatifBag) => {
      kaydet.mutate({
        ...(bag.setId !== undefined && bag.setSurum !== undefined ? { id: bag.setId, surum: bag.setSurum } : {}),
        anaNo: bag.anaNo, ad: bag.ad.trim() || `${bag.anaKod} alternatifi`, tur: bag.tur, kullanimYerleri: bag.yerler,
        notu: bag.notu ?? null, nitelikler: alternatifNitelikleri(bag), genisOnay: bag.genisOnay ?? false, kosul: kosulYazimi(bag.kosul ?? BOS_KOSUL),
      }, {
        onSuccess: (c) => { bildir(`Alternatif kaydedildi · ${c.uyanSayisi > 0 ? `${String(c.uyanSayisi)} kart uyuyor` : 'uyan kart yok'}`, 'tamam'); don(bag.anaKimlik); },
        onError: (e) => { bildir(hataIletisi(e, 'Alternatif kaydedilemedi'), 'hata'); },
      });
    },
  };
}

export function AlternatifBandi() {
  const { bag } = useAlternatif();
  if (bag.ortak) {
    return (
      <Bant ton="bilgi" baslik={bag.ortak.id === undefined ? 'Yeni ortak alternatif kartı' : `Ortak kart: ${bag.ad}`} rol="note">
        Bağlı her malzemenin yerine geçer. Aynı ve Pay her malzemenin kendi değerini izler; Aralık her malzemede aynıdır.
      </Bant>
    );
  }
  return (
    <Bant ton="bilgi" baslik={`${bag.anaKod} için alternatif`} rol="note">
      Ana kartın değerleri dolu. Her alanda: Aynı, Bunlardan biri, Aralık, Serbest.
    </Bant>
  );
}

export function alternatifDegerleri(d: Taslak, b: KuralBaglami, bag: AlternatifBag, kartlar: readonly KatalogKarti[]): string[] {
  const s = alternatifSatirlari(d, b, bag, kartlar);
  const degisen = (adlar: readonly string[]) => s.filter((x) => adlar.includes(x.ad) && x.alt !== 'Aynı').map((x) => `${x.ad}: ${x.alt}`).join(' · ') || 'hepsi aynı';
  const ad = (i: number) => (ADIM_ALANLARI[i] ?? []).map((x) => x.ad);
  const fm = d.form ? formlar()[d.form] : undefined;
  const f = bag.ortak && d.fam ? aileler(b)[d.fam]?.ad : undefined;
  return [
    bag.ortak ? `Hammadde${f ? ` · ${f}` : ''}` : 'ana kartla aynı', degisen(ad(1)), degisen([...ad(2), ...(fm?.dims ?? []).map(([, a]) => a)]), degisen(ad(3)), degisen(ad(4)),
    [`${TUR_ADI[bag.tur]} · ${bag.yerler.map((y) => YER_ADI[y]).join(', ') || 'hiçbir yerde'}`, ...kosulOzeti(bag.kosul ?? BOS_KOSUL)].join(' · '), bag.ad,
  ];
}

export function AlternatifAdimi() {
  const { taslak: d, adim } = useSihirbaz();
  const fm = d.form ? formlar()[d.form] : undefined;
  const alanlar = (ADIM_ALANLARI[adim] ?? []).map((x) => <AlanSatiri key={x.alan} {...x} />);
  switch (adim) {
    case 0: return <AileOzeti />;
    case 1: return <>{alanlar}<Yardim>Muadil kaliteler listede önce gelir; birden çok standart seçmek "bunlardan biri yeter" demektir.</Yardim></>;
    case 2: return (
      <>
        {alanlar.slice(0, 1)}
        {(fm?.dims ?? []).map(([k, ad, u]) => <OlcuSatiri key={k} alan={k} ad={ad} birim={u || 'mm'} />)}
        {alanlar.slice(1)}
      </>
    );
    case 3: return <>{alanlar}</>;
    case 4: return <>{alanlar}<Yardim>Mekanik ve fiziksel değerler kaliteden gelir; alternatifte ayrıca sorulmaz.</Yardim></>;
    case 5: return <KosulAdimi />;
    default: return <OzetAdimi />;
  }
}
