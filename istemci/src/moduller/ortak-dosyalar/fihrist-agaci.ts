import type { FihristBicimi, FihristCevabi, FihristDosyasi, Klasor } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { FIHRIST_KLASOR_DOSYA_SINIRI, FIHRIST_KLASOR_SINIRI, fihristKelimeleri } from '#paylasilan/sozlesme/ortak-dosyalar-sabitleri.ts';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';

export const FIHRIST_BICIM_SECENEKLERI: readonly { deger: FihristBicimi | ''; baslik: string }[] = [
  { deger: '', baslik: 'Tümü' }, { deger: 'pdf', baslik: 'PDF' }, { deger: 'cizim', baslik: 'Çizim ve 3B' }, { deger: 'resim', baslik: 'Resim' },
  { deger: 'ofis', baslik: 'Word, Excel, sunum' }, { deger: 'diger', baslik: 'Diğer' },
];

// Bir dal ilk açılışta bu kadar satır gösterir; birkaç satır fazlası için "daha göster" çıkmaz.
export const DAL_BOYU = 20;
const DAL_PAYI = 5;
// Aramada bu kadar ya da daha az dosya uyuyorsa dallar kendiliğinden açılır.
export const ACIK_ARAMA_SINIRI = 60;
// İlk açılışta en çok bu kadar alt klasörü olan ana klasör açık gelir.
const ACIK_BOLUM_SINIRI = 6;

export interface Dugum { id: number; ad: string; ustId: number | null; altlar: Dugum[]; kendi: number; dosya: number; klasor: number; son: string | null }
const siraFarki = (a: { ad: string }, b: { ad: string }): number => a.ad.localeCompare(b.ad, 'tr', { numeric: true });

// Klasörün kökten kendisine kadar yolu.
export function yolu(klasorler: readonly Klasor[], id: number | null): Klasor[] {
  const y: Klasor[] = [];
  let k = klasorler.find((x) => x.id === id);
  while (k !== undefined && !y.includes(k)) {
    y.unshift(k);
    const ust = k.ustId;
    k = ust === null ? undefined : klasorler.find((x) => x.id === ust);
  }
  return y;
}

// Ad ve üst klasör `/klasorler` cevabından, sayılar fihrist cevabındandır; süzgece uymayan klasör fihrist cevabında yoktur.
export function agacKur(klasorler: readonly Klasor[], sayilar: FihristCevabi['klasorler']): Dugum[] {
  const sayi = new Map(sayilar.map((s) => [s.id, s]));
  const altlar = new Map<number | null, Klasor[]>();
  for (const k of klasorler) {
    if (!sayi.has(k.id)) continue;
    const kardesler = altlar.get(k.ustId);
    if (kardesler) kardesler.push(k); else altlar.set(k.ustId, [k]);
  }
  const kur = (ust: number | null): Dugum[] => (altlar.get(ust) ?? []).flatMap((k) => {
    const s = sayi.get(k.id);
    return s === undefined ? [] : [{ id: k.id, ad: k.ad, ustId: k.ustId, altlar: kur(k.id), kendi: s.kendi, dosya: s.dosya, klasor: s.klasor, son: s.son }];
  }).sort(siraFarki);
  return kur(null);
}

export const dolu = (d: Dugum): boolean => d.altlar.length > 0 || d.kendi > 0;
const duzle = (agac: readonly Dugum[]): Dugum[] => agac.flatMap((d) => [d, ...duzle(d.altlar)]);

// Kişinin dokunmadığı dal: aramada az sonuç varsa eşleşenlere kadar, çoksa yalnız ana dallar açıktır. Süzgeçsiz açılışta küçük ana klasörler
// açıktır; tek klasör gören kişide o dal, içinde tek alt klasör varsa o da açıktır.
export function kendiligindenAcik(agac: readonly Dugum[], suzulu: boolean, toplam: number): (d: Dugum, derinlik: number) => boolean {
  if (suzulu) return (d, derinlik) => d.dosya > 0 && (toplam <= ACIK_ARAMA_SINIRI || derinlik === 0);
  const tek = agac.length === 1 ? agac[0] : undefined;
  const tekAlt = tek?.altlar.length === 1 ? tek.altlar[0] : undefined;
  return (d, derinlik) => d === tek || d === tekAlt || (derinlik === 0 && d.altlar.length <= ACIK_BOLUM_SINIRI);
}

// "Hepsini aç": sınırın üstünde yalnız alt klasörü olanlar açılır, yani klasörlerin tamamı görünür; dosyalar dala basınca gelir.
export function hepsiniAc(agac: readonly Dugum[]): { dallar: Map<number, boolean>; dosyasiz: boolean } {
  const hepsi = duzle(agac);
  const dosyasiz = hepsi.length > FIHRIST_KLASOR_SINIRI;
  return { dallar: new Map(hepsi.map((d) => [d.id, !dosyasiz || d.altlar.length > 0])), dosyasiz };
}
export const hepsiniKapat = (agac: readonly Dugum[]): Map<number, boolean> => new Map(duzle(agac).map((d) => [d.id, false]));

export interface DalDurumu { acik: (d: Dugum, derinlik: number) => boolean; tamami: ReadonlySet<string> }
const klasorKumesi = (ustId: number | null): string => `k${String(ustId ?? 0)}`;
export const dosyaKumesi = (klasorId: number): string => `d${String(klasorId)}`;
const kesim = (durum: DalDurumu, kume: string, n: number): number => (durum.tamami.has(kume) || n <= DAL_BOYU + DAL_PAYI ? n : DAL_BOYU);
const cizilenler = (kardesler: readonly Dugum[], durum: DalDurumu): readonly Dugum[] =>
  kardesler.slice(0, kesim(durum, klasorKumesi(kardesler[0]?.ustId ?? null), kardesler.length));

// Dosyası istenecek klasörler: ekranda çizilen, açık ve kendi dosyası olanlar.
export function istenenKlasorler(agac: readonly Dugum[], durum: DalDurumu, derinlik = 0): number[] {
  return cizilenler(agac, durum).filter((d) => durum.acik(d, derinlik))
    .flatMap((d) => [...(d.kendi > 0 ? [d.id] : []), ...istenenKlasorler(d.altlar, durum, derinlik + 1)]);
}

export type Dal = { tur: 'bekliyor' } | { tur: 'hata' } | { tur: 'var'; dosyalar: readonly FihristDosyasi[] };
export type Satir =
  | { tur: 'klasor'; id: string; d: Dugum; derinlik: number; acik: boolean }
  | { tur: 'dosya'; id: string; d: FihristDosyasi; derinlik: number }
  | { tur: 'daha'; id: string; kume: string; klasorId: number | null; kalan: number; ne: 'klasör' | 'dosya'; klasorde: boolean; derinlik: number }
  | { tur: 'bekliyor' | 'hata'; id: string; klasorId: number; derinlik: number };

// Ortak tablo içeriği değişen satırı canlı veri diye vurgular. Dal açmak ve süzmek veri değişikliği değildir: ayrıntı satır imzasına girmez.
function sessiz<T extends Satir>(s: T): T {
  for (const alan of Object.keys(s)) if (alan !== 'id' && alan !== 'tur') Object.defineProperty(s, alan, { enumerable: false });
  return s;
}

export function satirlar(agac: readonly Dugum[], durum: DalDurumu, dal: (klasorId: number) => Dal, derinlik = 0): Satir[] {
  const cikti: Satir[] = [];
  const gorunen = cizilenler(agac, durum);
  for (const d of gorunen) {
    const acik = durum.acik(d, derinlik) && dolu(d);
    cikti.push(sessiz({ tur: 'klasor', id: `k${String(d.id)}`, d, derinlik, acik }));
    if (!acik) continue;
    for (const s of satirlar(d.altlar, durum, dal, derinlik + 1)) cikti.push(s);
    if (d.kendi > 0) for (const s of dosyaSatirlari(d, durum, dal(d.id), derinlik + 1)) cikti.push(s);
  }
  const kalan = agac.length - gorunen.length;
  const kume = klasorKumesi(agac[0]?.ustId ?? null);
  if (kalan > 0) cikti.push(sessiz({ tur: 'daha', id: `daha-${kume}`, kume, klasorId: agac[0]?.ustId ?? null, kalan, ne: 'klasör', klasorde: false, derinlik }));
  return cikti;
}

function dosyaSatirlari(d: Dugum, durum: DalDurumu, dal: Dal, derinlik: number): Satir[] {
  if (dal.tur !== 'var') return [sessiz({ tur: dal.tur, id: `${dal.tur}-${String(d.id)}`, klasorId: d.id, derinlik })];
  const kume = dosyaKumesi(d.id);
  const gorunen = dal.dosyalar.slice(0, kesim(durum, kume, d.kendi));
  const cikti: Satir[] = gorunen.map((x) => sessiz({ tur: 'dosya', id: `d${String(x.id)}`, d: x, derinlik }));
  const kalan = d.kendi - gorunen.length;
  // Sunucu bir klasörden en çok bu kadar dosya verir; kalanı klasör sayfasındadır.
  const klasorde = gorunen.length >= FIHRIST_KLASOR_DOSYA_SINIRI;
  if (kalan > 0) cikti.push(sessiz({ tur: 'daha', id: `daha-${kume}`, kume, klasorId: d.id, kalan, ne: 'dosya', klasorde, derinlik }));
  return cikti;
}

export interface VurguParcasi { metin: string; uyan: boolean }

// Aranan kelimelerin hepsi, geçtikleri her yerde işaretlenir; üst üste binenler tek parça olur.
// Sadeleştirme harf sayısını değiştirmez: bulunan yer asıl metinde de aynıdır.
export function vurguParcalari(metin: string, ara: string): VurguParcasi[] {
  const sade = aramaSade(metin);
  const uyan = new Array<boolean>(metin.length).fill(false);
  for (const k of fihristKelimeleri(ara)) {
    for (let i = sade.indexOf(k); i >= 0; i = sade.indexOf(k, i + 1)) uyan.fill(true, i, i + k.length);
  }
  const cikti: VurguParcasi[] = [];
  for (let i = 0, bas = 0; i < metin.length; i += 1) {
    if (i + 1 < metin.length && uyan[i + 1] === uyan[bas]) continue;
    cikti.push({ metin: metin.slice(bas, i + 1), uyan: uyan[bas] === true });
    bas = i + 1;
  }
  return cikti;
}
