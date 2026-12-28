// Hammadde satırı iki yoldan yazılır: "Malzeme / ad" hücresine tek yazı ya da cins, form, kalite, ölçü ve durum hücreleri. Hücreye yazılan, yazıdan okunanı geçer.
import { sade } from '../../../../ortak/arayuz/duzenlenir-tablo.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';

export type HammaddeAlani = 'metin' | 'kat' | 'cesit' | 'kalite' | 'olcu' | 'durum';
type Hucreler = Partial<Record<HammaddeAlani, string>>;
interface Sinif { fam: string; cls: string; ad: string; aile: string }
export interface HammaddeSorunu { hata: boolean; hucre: HammaddeAlani; kisa: string; neden: string }
export interface HammaddeCozumu { r: Record<string, unknown>; sorun: HammaddeSorunu | null; uyari: string }

// Yazı okuyucusunun tanıdığı form sözcükleri; formun ekrandaki adı ("Lama / kare") doğrudan okunmaz.
export const FORM_SOZU: Readonly<Record<string, string>> = {
  levha: 'levha', cubuk: 'çubuk', altigen: 'altıgen', lama: 'lama', boru: 'boru', kutu: 'kutu', kosebent: 'köşebent', tel: 'tel', kord: 'kord', rulo: 'rulo', blok: 'blok', disk: 'disk', oring: 'oring',
  granul: 'granül', kumas: 'kumaş',
};
const CAPLI = new Set(['cubuk', 'tel', 'kord', 'disk', 'boru']);

// Yazı okuyucusu binlik boşluğu, noktalı binliği ve "50 mm x 3000" ayracını bilmez; ölçü eksik ya da yanlış okunmasın.
export const olcuYazimi = (m: string): string => m
  .replace(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+),(\d+)/g, (_, b: string, k: string) => `${b.replace(/\./g, '')},${k}`)
  .replace(/(?<=[xX×*øØ⌀]\s*)(\d{1,3})((?: \d{3})+)(?![\d.,])/g, (_, a: string, k: string) => a + k.replace(/ /g, ''))
  .replace(/(\d)\s*mm\s*(?=[xX×*])/gi, '$1');
// "1.500" bin beş yüz de bir buçuk da olabilir. W.Nr. (1.4301) dört hanelidir, buraya düşmez.
export const belirsizOlcu = (m: string): string | null => /(?<![\d.,])[1-9]\d{0,2}\.\d{3}(?![\d.,])/.exec(m)?.[0] ?? null;

export const siniflar = (b: KuralBaglami): Sinif[] => Object.entries(b.t.FAMS).flatMap(([fam, f]) => (f.gizli ? []
  : Object.entries(f.classes).flatMap(([cls, c]) => (c.gizli ? [] : [{ fam, cls, ad: c.ad, aile: f.ad }]))));
// Yazılan cinsin karşıladığı sınıflar: tam adı, ailesi ya da adının bir parçası ("Alüminyum" hem dövme hem döküm sınıfıdır).
export function cinsBul(metin: string, b: KuralBaglami): Sinif[] {
  const m = sade(metin);
  if (m === '') return [];
  const l = siniflar(b);
  const tam = l.filter((s) => [s.ad, `${s.aile} ${s.ad}`].some((x) => sade(x) === m));
  if (tam.length > 0) return tam;
  const aile = l.filter((s) => sade(s.aile) === m);
  return aile.length > 0 ? aile : l.filter((s) => sade(s.ad).includes(m));
}

type Aday = Pick<Sinif, 'fam' | 'cls'> & { kod: string };
const adaySec = (l: readonly Aday[], izinli: readonly Sinif[] | null): Aday | null => {
  const uyan = izinli === null ? l : l.filter((x) => izinli.some((s) => s.fam === x.fam && s.cls === x.cls));
  return uyan.find((x) => x.fam === 'metal') ?? uyan[0] ?? null;
};
const formBul = (metin: string, b: KuralBaglami): { form: string; soz: string } | null => {
  const adli = Object.entries(b.t.FORMS).find(([k, f]) => sade(f.ad) === sade(metin) || sade(k) === sade(metin))?.[0];
  if (adli !== undefined) return { form: adli, soz: FORM_SOZU[adli] ?? adli };
  const okunan = K.metinAyristir(metin, b).form;
  return okunan === null ? null : { form: okunan, soz: metin };
};
// Tek harfli kod ("W") yazıda kalite sayılmaz; kendi hücresinde listeden seçilen koddur.
export const kaliteHucresi = (metin: string, b: KuralBaglami) => {
  const p = K.metinAyristir(metin, b);
  if (p.grade !== null) return p;
  const adaylar = siniflar(b).flatMap((s) => b.t.FAMS[s.fam]!.classes[s.cls]!.grades.filter((g) => !g.gizli && g.kod.trim().toLocaleLowerCase('tr') === metin.trim().toLocaleLowerCase('tr')).map((g) => ({ fam: s.fam, cls: s.cls, kod: g.kod })));
  return adaylar.length === 0 ? p : { ...p, grade: adaylar[0]!.kod, adaylar };
};
// "50x20x3000" dizisindeki ölçü sayısı; formun istediğinden çoksa hangisinin atılacağı bilinmez.
const olcuSayisi = (m: string): number => (/\d[\d.,]*(?:\s*[xX×*]\s*[øØ⌀]?\s*\d[\d.,]*)+/.exec(m)?.[0] ?? '').split(/[xX×*]/).length;

export function hammaddeCoz(h: Hucreler, b: KuralBaglami): HammaddeCozumu {
  const r: Record<string, unknown> = {};
  const uyarilar: string[] = [];
  const son = (sorun: HammaddeSorunu | null): HammaddeCozumu => ({ r, sorun, uyari: uyarilar.join('. ') });
  const eksik = (hucre: HammaddeAlani, kisa: string, ek = 'satır tamamlanınca kaydedilir') => son({ hata: false, hucre, kisa, neden: `${kisa}; ${ek}` });
  const hatali = (hucre: HammaddeAlani, kisa: string, neden: string) => son({ hata: true, hucre, kisa, neden });

  const metin = olcuYazimi((h.metin ?? '').trim());
  const olcu = olcuYazimi((h.olcu ?? '').trim());
  const p = K.metinAyristir(metin, b);

  const cins = h.kat ? cinsBul(h.kat, b) : null;
  if (cins?.length === 0) return hatali('kat', 'Cins bilinmiyor', `"${h.kat!}" malzeme cinsi listesinde yok; listeden seç ya da boş bırak`);
  const kalite = h.kalite ? kaliteHucresi(h.kalite, b) : null;
  if (kalite?.grade === null) return hatali('kalite', 'Kalite listede yok', `"${h.kalite!}" kalite listesinde yok; listeden seç. Yeni kalite Malzeme ayarlarından eklenir`);
  const kaynak = kalite ?? p;
  if (kaynak.grade === null) return h.metin && !h.kat ? eksik('metin', 'Kalite anlaşılmadı', 'kaliteyi de yaz, örneğin 6082 T6 Ø50x3000') : eksik('kalite', 'Kalite yazılmadı');
  const secilen = adaySec(kaynak.adaylar, cins);
  if (secilen === null) return hatali(h.kalite ? 'kalite' : 'kat', 'Cins ve kalite uymuyor', `${kaynak.grade} kalitesi "${h.kat!}" cinsinde yok; birini düzelt`);
  if (kalite !== null && p.grade !== null && p.grade !== secilen.kod) uyarilar.push(`Malzeme yazısında ${p.grade} var; Kalite hücresindeki ${secilen.kod} geçerli`);

  const yazilanForm = h.cesit ? formBul(h.cesit, b) : null;
  if (h.cesit && yazilanForm === null) return hatali('cesit', 'Form bilinmiyor', `"${h.cesit}" form listesinde yok; listeden seç`);
  const olculu = olcu === '' ? metin : olcu;
  const belirsiz = belirsizOlcu(olculu);
  if (belirsiz) return hatali(olcu === '' ? 'metin' : 'olcu', `${belirsiz} belirsiz`, `${belirsiz} belirsiz: ${belirsiz.replace('.', '')} mi, ${belirsiz.replace('.', ',')} mi?`);
  const oku = (soz: string) => K.metinAyristir(`${soz} ${olculu}`, b);
  // Ölçü kendi hücresindeyse formu yazıdan da gelebilir: "6082 lama" ile "50x20x3000".
  const yazidan = olcu !== '' && p.form !== null && K.metinAyristir(olcu, b).form !== p.form ? FORM_SOZU[p.form] ?? '' : '';
  const q = yazilanForm !== null ? oku(yazilanForm.soz) : olcu === '' ? p : oku(yazidan);
  const formu = yazilanForm?.form ?? q.form;
  const form = formu === null ? undefined : b.t.FORMS[formu];
  if (!form) return olcu === '' && h.metin && !h.kalite ? eksik('metin', 'Form anlaşılmadı', 'çubuk için Ø50x3000, ötekiler için lama, levha, boru gibi adını yaz') : eksik('cesit', 'Form seçilmedi');
  if (olcu !== '' && q.kalan.length > 0) return hatali('olcu', 'Ölçü okunamadı', `"${q.kalan.join(' ')}" ölçü değil; örnek: Ø50x3000 ya da 50x20x3000`);
  if (olcuSayisi(olculu) > form.dims.length) return hatali(olcu === '' ? 'metin' : 'olcu', 'Ölçü sayısı fazla', `${form.ad} için ${form.dims.map(([, ad]) => ad).join(' x ')} yazılır; "${olculu}" içinde ${String(olcuSayisi(olculu))} ölçü var`);
  // Üç sayıdan çıkarılan "levha" yazılmış form değildir; yalnız sözcükle yazılan form çelişir.
  const sozleForm = K.metinAyristir(metin.replace(/\S*\d\S*/g, ' '), b).form;
  if (yazilanForm !== null && sozleForm !== null && sozleForm !== formu) uyarilar.push(`Malzeme yazısından ${b.t.FORMS[sozleForm]!.ad} okunuyor; Form hücresindeki ${form.ad} geçerli`);
  if (olcu !== '' && Object.keys(p.dims).some((k) => !p.varsayilanOlcu.includes(k)) && !(p.form === formu && form.dims.every(([k]) => p.varsayilanOlcu.includes(k) || p.dims[k] === q.dims[k]))) uyarilar.push('Malzeme yazısındaki ölçü değil, Ölçü hücresi geçerli');
  const yok = form.dims.find(([k]) => q.varsayilanOlcu.includes(k) || q.dims[k] === undefined);
  if (yok) return eksik(olcu === '' && form.dims.some(([k]) => q.dims[k] !== undefined && !q.varsayilanOlcu.includes(k)) ? 'metin' : 'olcu', `${yok[1]} yazılmadı`);

  const aile = b.t.FAMS[secilen.fam]!;
  r['aileSinif'] = `${aile.ad} › ${aile.classes[secilen.cls]!.ad}`;
  r['grade'] = secilen.kod;
  r['form'] = form.ad;
  for (const [k] of form.dims) r[`dims.${k}`] = q.dims[k];
  // Durum gibi seçenekler kalitenin sınıfına bağlıdır: hücredeki kalite başkaysa yazıdan okunan seçenek taşınmaz.
  const yazi = p.grade === secilen.kod || p.grade === null ? K.metinAyristir(p.grade === null ? `${secilen.kod} ${metin}` : metin, b).opts : {};
  for (const [k, v] of Object.entries({ ...yazi, ...kalite?.opts })) if (typeof v === 'string' && v !== '') r[`opts.${k}`] = v;
  if (h.durum) {
    const l = durumlar(secilen, b);
    const okunan = K.metinAyristir(`${secilen.kod} ${h.durum}`, b).opts['durum'];
    r['opts.durum'] = l.find((x) => x === h.durum) ?? l.find((x) => sade(x) === sade(h.durum!)) ?? (typeof okunan === 'string' && okunan !== '' ? okunan : h.durum);
  }
  const okunmayan = metin === '' ? [] : (p.grade === null ? K.metinAyristir(`${secilen.kod} ${metin}`, b) : p).kalan;
  if (okunmayan.length > 0) uyarilar.push(`Okunamayan yazı: ${okunmayan.join(' ')}`);
  return son(null);
}

function durumlar(k: Pick<Sinif, 'fam' | 'cls'>, b: KuralBaglami): string[] {
  const f = b.t.FAMS[k.fam];
  const o = f?.opts.find((x) => x.k === 'durum');
  if (!f || !o) return [];
  return ((o.from ? (f.classes[k.cls] as unknown as Record<string, unknown> | undefined)?.[o.from] as string[] | undefined : o.opts) ?? []).map(String);
}

export interface Oneri { metin: string; ad: string; ek?: string }
export function hammaddeOnerileri(h: Hucreler, alan: HammaddeAlani, b: KuralBaglami): Oneri[] {
  const cins = h.kat ? cinsBul(h.kat, b) : [];
  const okunan = h.kalite ? kaliteHucresi(h.kalite, b) : K.metinAyristir(olcuYazimi(h.metin ?? ''), b);
  const kalite = adaySec(okunan.adaylar, cins.length > 0 ? cins : null);
  switch (alan) {
    case 'kat': return siniflar(b).map((s) => ({ metin: s.ad, ad: s.ad, ek: s.aile }));
    case 'kalite': return (cins.length > 0 ? cins : siniflar(b)).flatMap((s) => b.t.FAMS[s.fam]!.classes[s.cls]!.grades.filter((g) => !g.gizli)
      .map((g) => ({ metin: g.kod, ad: g.ad, ek: [s.ad, ...Object.values(g.eq ?? {})].join(' · ') })));
    case 'cesit': {
      const uygun = kalite === null ? null : b.t.FAMS[kalite.fam]!.forms;
      return Object.entries(b.t.FORMS).filter(([k]) => uygun === null || uygun.includes(k)).map(([, f]) => ({ metin: f.ad, ad: f.ad }));
    }
    case 'durum': return kalite === null ? [] : durumlar(kalite, b).map((x) => ({ metin: x, ad: x }));
    case 'metin': case 'olcu': return [];
  }
}

const yazi = (n: unknown): string => String(n).replace('.', ',');
// Yazıdan okunan hücreler: kişi yazmadan da ne anlaşıldığını görür. Kopyalanıp başka satıra yapıştırılınca aynı değeri verir.
export function hammaddeOkunan(kayit: KartKaydi, b: KuralBaglami): Partial<Record<HammaddeAlani, string>> {
  const f = b.t.FAMS[String(kayit.fam)];
  const form = b.t.FORMS[String(kayit.form)];
  const durum = kayit.opts['durum'];
  const olculer = (form?.dims ?? []).map(([k]) => yazi(kayit.dims[k])).join('x');
  return {
    ...(f ? { kat: f.classes[String(K.clsKeyFor(kayit, b))]?.ad ?? '' } : {}), ...(form ? { cesit: form.ad, olcu: `${CAPLI.has(String(kayit.form)) ? 'Ø' : ''}${olculer}` } : {}),
    ...(kayit.grade ? { kalite: kayit.grade } : {}), ...(typeof durum === 'string' && durum !== '' ? { durum } : {}),
  };
}

// "Malzeme / ad" boşsa sabit sütunda satırı ayırt eden kısa yazı: aynı kalitenin iki çapı karışmasın diye ölçü başa yakındır. Kart daha
// oluşmamış, hatalı satırda da görünür.
export function hammaddeOzeti(tur: string | null | undefined, h: Hucreler, okunan: Hucreler): string | null {
  if (tur !== 'hammadde') return null;
  const l = (['kalite', 'olcu', 'durum', 'cesit'] as const).flatMap((a) => { const x = (h[a] ?? okunan[a] ?? '').trim(); return x === '' ? [] : [x]; });
  return l.length === 0 ? null : l.join(' ');
}
