// 5401: parçanın geçtiği adımlar ve beklediği kararlar, sayım satırlarından çıkarılır (saf). Sonraki adıma geçmiş parça önceki adımın kararını
// taşır; hangi parçanın hangisi olduğu yazılı değildir, adetle ve hep aynı sırayla çalışılır. Stokta görünen adımda parçanın yerini stok söyler,
// hesap onunla uzlaştırılır (uzlastir).

// oran: adımın bir adedine öncülden giren. cikan: öncülden sonra adıma gelmeden kola ayrılan; giren: katılan kolların öncülün parçası yerine getirdiği
// (ikisi öncülün adediyle). kollar: aynısı, hesaba katılan kollarda. atlanan: aradaki sayılmayan adımlar (fason, kontrol).
export interface GecisOnculu { id: number; oran: number; cikan: number; giren: number; kollar?: readonly KolPayi[]; atlanan?: readonly number[] }
export interface GecisAdimi { id: number; onculler: readonly GecisOnculu[] }
// 5386: ana emre katılmış ya da katılacak kol onunla tek hesapta yürür. adimlar: kolun adımından ana emrin aynı adımına; karar, sayan adımın kendi
// numarasıyla aranır. katildigi: katıldığı emir ve o andan sonra yazılmış ilk satırın sırası.
export interface GecisKolu { emir: number; adimlar: ReadonlyMap<number, number>; katildigi: { emir: number; sira: number } | null }
// numaralar: sonradan numarası değişen lotun kartı ve bugünkü kartı; ikisi aynı lottur. Satırlar bugünküyle verilir.
export interface GecisAilesi { kok: number; kollar: readonly GecisKolu[]; numaralar?: ReadonlyMap<number, number> }
// emir'in elinden öncülle adım arasında çıkan ve eline giren. hedef: ayrıldığı kol; null: hesabın dışındaki kol.
export interface KolPayi { emir: number; hedef: number | null; cikan: number; giren: number }
const TEK_EMIR: GecisAilesi = { kok: 0, kollar: [] };
// Kayıt sırasıyla. karar: satırı kalite kararı yazdı. ayirmaId: sınır dışı ölçümle ayrılmış parçanın satırı.
export interface GecisSayimi { isEmriId: number; tur: 'saglam' | 'hurda' | 'karar_bekliyor' | 'red'; adet: number; kart: number | null; karar: boolean; ayirmaId: number | null }

export type GecisHali = 'serbest' | 'bekleyen' | 'red';
const HALLER = ['serbest', 'bekleyen', 'red'] as const satisfies readonly GecisHali[];

// Beklenen karar: adımın kaçıncı ilk parça kararı ("12#0") ya da o adımda ölçümle ayrılma ("12:7"). Kararın sırası da yazılır: sonradan girilen
// sayım, girildiği andan önce verilmiş kararla çözülmez.
type Isaret = string;
const isaretinAdimi = (i: Isaret): number => Number(/^\d+/.exec(i)![0]);
const ayrilanMi = (i: Isaret): boolean => i.includes(':');
const ayrilanIsareti = (isEmriId: number, ayirmaId: number): Isaret => `${String(isEmriId)}:${String(ayirmaId)}`;

// Parçanın bir adımdan geçişi. kaynak, öncül başına bu parçaya girenlerdir; boş kalan öncülde sayılmamış demektir. birlikte: tek kalitede yazılmış
// sayımda (eski ürün girişi) yanındakilerin beklediği karar. dugum null: parça işin dışından gelmiştir (hesaba katılmayan kol, başka işin artanı), bu
// işin kararını beklemez. adim: sayıldığı adım, kolda sayıldıysa kolunki. elinde: saydıktan sonra ayrıldığı kol.
interface Katman {
  readonly dugum: Dugum | null; readonly adim: number; readonly elinde: number | null; readonly kart: number | null; readonly bekler: readonly Isaret[]; readonly red: readonly Isaret[]; readonly birlikte: readonly Isaret[];
  readonly kaynak: readonly (readonly Bilesen[])[];
  // Bütün geçmişin bekledikleri ve retleri; aynı geçmişli parçalar aynı anahtardadır.
  readonly butunBekler: readonly Isaret[]; readonly butunRed: readonly Isaret[]; readonly anahtar: string;
}
interface Bilesen { readonly katman: Katman; readonly birim: number }
interface Oyek { katman: Katman; adet: number }
type Yigin = Oyek[];
// Adımın hesaptaki yeri. Birden çok ardılı olan adım her ardıl için ayrı düğümdür: aynı sayım satırları her kolda baştan yürür.
interface Dugum {
  readonly id: number; readonly ardil: Dugum | null; onculler: readonly { dugum: Dugum; oran: number; atlanan: boolean }[];
  // duran: sonraki adıma geçmemiş. hurda: gelenden çıkan; kendiHurda: adımın saydığından çıkan. kolda: kola ayrılan.
  readonly duran: Yigin; readonly hurda: Yigin; readonly kendiHurda: Yigin; readonly kolda: Yigin;
  // Kollara henüz ayrılmamış paylar; hesap dışından katılan kolun, emrin eline getirip henüz kullanılmamış parçası.
  readonly cikacak: { readonly emir: number; readonly hedef: number | null; kalan: number }[]; readonly disaridan: Map<number, number>;
  // Bu adımı sayan emirler.
  readonly sayanlar: ReadonlySet<number>;
  // Sayımları, kayıt sırasıyla: sonraki adım önce yazılmışsa vaktinden önce işlenir.
  readonly sayimlar: Olay[];
}
interface Olay {
  tur: 'say' | 'azalt' | 'hurda' | 'hurdaGeri' | 'karar' | 'kart' | 'ayir' | 'cikar';
  dugum: Dugum; adim: number; kart: number | null; adet: number; isaret: Isaret | null; red: boolean; hedefKart: number | null;
  // Satırın sırası.
  sira: number;
  // Sayımın adımda bıraktığı, azaltmanın adımdan aldığı parçalar.
  sonuc: Oyek[];
}

const birlesim = (listeler: readonly (readonly Isaret[])[]): Isaret[] => [...new Set(listeler.flat())].sort();
function katmanKur(k: Pick<Katman, 'dugum' | 'adim' | 'elinde' | 'kart' | 'bekler' | 'red' | 'birlikte' | 'kaynak'>): Katman {
  const alttakiler = k.kaynak.flat().map((b) => b.katman);
  const { dugum, adim, elinde, kart, bekler, red, birlikte, kaynak } = k;
  const sayan = `${dugum === null || adim === dugum.id ? '' : `.${String(adim)}`}${elinde === null ? '' : `@${String(elinde)}`}`;
  return {
    dugum, adim, elinde, kart, bekler, red, birlikte, kaynak,
    butunBekler: birlesim([bekler, ...alttakiler.map((a) => a.butunBekler)]), butunRed: birlesim([red, ...alttakiler.map((a) => a.butunRed)]),
    anahtar: `${String(dugum?.id)}${sayan}/${String(kart)}/${bekler.join(',')}/${red.join(',')}/${birlikte.join(',')}(${kaynak.map((o) => o.map((b) => `${String(b.birim)}*${b.katman.anahtar}`).join('+')).join('|')})`,
  };
}
const DISARIDAN = katmanKur({ dugum: null, adim: 0, elinde: null, kart: null, bekler: [], red: [], birlikte: [], kaynak: [] });
const hali = (k: Katman): GecisHali => (k.butunRed.length > 0 ? 'red' : k.butunBekler.length > 0 ? 'bekleyen' : 'serbest');
// Bir öncülünde sayılmadan geçmiş parça.
const atladi = (k: Katman): boolean => k.kaynak.some((o, i) => { const gelen = o[0]?.katman; return gelen === undefined || (gelen !== DISARIDAN && gelen.dugum !== k.dugum!.onculler[i]!.dugum); });

const toplam = (l: readonly { adet: number }[]): number => l.reduce((t, x) => t + x.adet, 0);
const koy = (y: Yigin, katman: Katman, adet: number): void => {
  if (adet <= 0) return;
  const ayni = y.find((o) => o.katman.anahtar === katman.anahtar);
  if (ayni === undefined) y.push({ katman, adet });
  else ayni.adet += adet;
};
type Sira = (k: Katman) => readonly number[] | null;
// Verilen sırayla en çok n adet alınır; sırası null olan alınmaz. Eşitlikte geçmişin yazılışı belirler, sonuç satırların gruplanmasına bağlı kalmaz.
function al(y: Yigin, n: number, sira: Sira): Oyek[] {
  if (n <= 0) return [];
  const adaylar = y.flatMap((o) => { const s = sira(o.katman); return s === null ? [] : [{ o, s }]; });
  adaylar.sort((a, b) => a.s.reduce((f, x, i) => (f !== 0 ? f : x - b.s[i]!), 0) || (a.o.katman.anahtar < b.o.katman.anahtar ? -1 : 1));
  const alinan: Oyek[] = [];
  let kalan = n;
  for (const { o } of adaylar) {
    if (kalan <= 0) break;
    const m = Math.min(o.adet, kalan);
    alinan.push({ katman: o.katman, adet: m });
    o.adet -= m;
    kalan -= m;
  }
  for (let i = y.length - 1; i >= 0; i -= 1) if (y[i]!.adet <= 0) y.splice(i, 1);
  return alinan;
}
// Karar parçanın adımındaki işaretini kaldırır; ret yerine geçer.
function kararla(k: Katman, uyar: (i: Isaret) => boolean, red: boolean): Katman {
  const bekler = k.bekler.filter((i) => !uyar(i)), birlikte = k.birlikte.filter((i) => !uyar(i));
  if (bekler.length === k.bekler.length && birlikte.length === k.birlikte.length) return k;
  return katmanKur({ ...k, bekler, birlikte, red: red ? birlesim([k.red, k.bekler.filter(uyar)]) : k.red });
}
// Parçanın geçmişinde verilen düğüm.
function katmanBul(k: Katman, d: Dugum): Katman | null {
  if (k.dugum === d) return k;
  for (const b of k.kaynak.flat()) { const x = katmanBul(b.katman, d); if (x !== null) return x; }
  return null;
}
// O düğümün geçişi yenisiyle değişir (bir adette birden çoksa biri). null: parça o adımda sayılmamış olur.
function katmanDegistir(k: Katman, d: Dugum, yeni: Katman | null): Katman {
  if (k.dugum === d) return yeni ?? k;
  let yapildi = false;
  const kaynak = k.kaynak.map((o) => o.flatMap((b): Bilesen[] => {
    if (yapildi || katmanBul(b.katman, d) === null) return [b];
    yapildi = true;
    const kalan = b.birim > 1 ? [{ ...b, birim: b.birim - 1 }] : [], birim = Math.min(1, b.birim);
    if (b.katman.dugum === d && yeni === null) return kalan;
    return [{ katman: katmanDegistir(b.katman, d, yeni), birim }, ...kalan];
  }));
  return yapildi ? katmanKur({ ...k, kaynak }) : k;
}
// Düğümden sonrakiler, yakından uzağa.
function sonrakiler(d: Dugum): Dugum[] {
  const l: Dugum[] = [];
  for (let x = d.ardil; x !== null; x = x.ardil) l.push(x);
  return l;
}
const oncekiler = (d: Dugum): Dugum[] => d.onculler.flatMap((o) => [o.dugum, ...oncekiler(o.dugum)]);
// Parça a'yı atlamışsa a'nın parçası araya girer: yeni geçmişi, atladığı yerdeki eski girdisi ve o geçişin kartı. Bire bir gitmeyen adımda doldurulmaz.
function araya(k: Katman, a: Dugum, yeni: Katman): { katman: Katman; cikan: readonly Bilesen[]; kart: number | null } | null {
  let alt = a, birebir = true;
  for (; alt.ardil !== null; alt = alt.ardil) {
    birebir &&= alt.ardil.onculler.find((o) => o.dugum === alt)!.oran === 1;
    if (alt.ardil === k.dugum) break;
  }
  if (alt.ardil === null || !birebir) return null;
  const i = alt.ardil.onculler.findIndex((o) => o.dugum === alt), gelen = k.kaynak[i]![0]?.katman;
  const koyulan = (katman: Katman): Katman => katmanKur({ ...k, kaynak: k.kaynak.map((o, j) => (j === i ? [{ katman, birim: 1 }] : o)) });
  if (gelen === undefined) return { katman: koyulan(yeni), cikan: [], kart: k.kart };
  if (gelen === DISARIDAN || gelen.dugum === a) return null;
  if (!sonrakiler(a).includes(gelen.dugum!)) return { katman: koyulan(yeni), cikan: k.kaynak[i]!, kart: k.kart };
  const ic = araya(gelen, a, yeni);
  return ic === null ? null : { ...ic, katman: koyulan(ic.katman) };
}

// Uzlaştırma: stokta aynı satırda duran adımlar ve o satırdaki adetler, HALLER sırasıyla.
interface Yer { readonly dugumler: readonly Dugum[]; readonly son: Dugum; readonly hedef: number[]; readonly eksi: number; readonly tekKalitede: number; readonly net: number; readonly atlananNet: number }
const halAdetleri = (y: Yer): number[] => HALLER.map((h) => toplam(y.dugumler.flatMap((d) => [...d.duran, ...d.kolda]).filter((o) => hali(o.katman) === h)));
// Hâllerdeki değişmenin stoğa ne kadar yaklaştırdığı ve kaç kez yapılınca bunun değiştiği.
function yaklasma(y: Yer, fark: readonly number[]): { kazanc: number; enCok: number } {
  const acik = halAdetleri(y).map((n, i) => y.hedef[i]! - n);
  return {
    kazanc: fark.reduce((t, f, i) => t + (Math.abs(acik[i]!) < 1e-9 ? -Math.abs(f) : Math.sign(acik[i]!) * f), 0),
    enCok: Math.min(...fark.map((f, i) => (f * acik[i]! > 1e-9 ? acik[i]! / f : Infinity))),
  };
}
// Geçişin kendi hâli, sonra her öncülünden gelenin hâli.
const yuvaHalleri = (k: Katman): number[] => [k.red.length > 0 ? 2 : k.bekler.length > 0 ? 1 : 0, ...k.kaynak.map((o) => Math.max(0, ...o.map((b) => HALLER.indexOf(hali(b.katman)))))];
const yuvaliKarisim = (yuvalar: readonly number[], a: Katman, b: Katman): Katman => katmanKur({ ...(yuvalar.includes(0) ? b : a), kaynak: a.kaynak.map((o, i) => (yuvalar.includes(i + 1) ? b.kaynak[i]! : o)) });
// 5646: ölçüm kararını beklerken başka bir kararı da bekleyen ya da reddedilmiş olan.
const olcumuDaBekler = (k: Katman): number => (k.butunBekler.length + k.butunRed.length > 1 && k.butunBekler.some(ayrilanMi) ? 1 : 0);
// Parçanın bir adedinde düğümün kaç adedi değişir (katmanDegistir).
function icPayi(k: Katman, d: Dugum): number {
  const b = k.dugum === d ? undefined : k.kaynak.flat().find((x) => katmanBul(x.katman, d) !== null);
  return b === undefined ? 1 : Math.min(1, b.birim) * icPayi(b.katman, d);
}

type Girdi = { bilesenler: readonly Bilesen[]; adet: number };
// Adıma parça gelen düğüm ve adımın bir adedine oradan giren.
type Yol = { dugum: Dugum; oran: number };
// Öncülün parçaları bu adımın adedine çevrilir. Bir adede birden çok parça giriyorsa kararı bekleyen ya da reddedilmiş her parça ayrı adede düşer:
// hangi adede girdiği bilinmez, az sayıp serbest bırakılmaz.
function adedeCevir(alinan: readonly Oyek[], n: number, oran: number): Girdi[] {
  if (oran === 1) return alinan.map((o) => ({ bilesenler: [{ katman: o.katman, birim: 1 }], adet: o.adet }));
  if (oran < 1) {
    // Bir parçadan birden çok adet çıkar.
    let kalan = n;
    return alinan.flatMap((o) => {
      const adet = Math.min(kalan, Math.ceil(o.adet / oran - 1e-9));
      kalan -= adet;
      return adet <= 0 ? [] : [{ bilesenler: [{ katman: o.katman, birim: oran }], adet }];
    });
  }
  const kusurlu = alinan.filter((o) => hali(o.katman) !== 'serbest'), temiz = alinan.filter((o) => hali(o.katman) === 'serbest');
  const adetler: Bilesen[][] = Array.from({ length: Math.min(n, Math.ceil(toplam(alinan) / oran - 1e-9)) }, () => []);
  const dagit = (l: readonly Oyek[]): void => {
    let i = 0;
    for (const o of l) for (let m = 0; m < o.adet; m += 1) {
      const bos = adetler.findIndex((a, x) => x >= i && a.length < oran);
      const yer = bos >= 0 ? bos : adetler.findIndex((a) => a.length < oran);
      if (yer < 0) return;
      adetler[yer]!.push({ katman: o.katman, birim: 1 });
      i = yer + 1 >= adetler.length ? 0 : yer + 1;
    }
  };
  dagit(kusurlu);
  dagit(temiz);
  return adetler.map((bilesenler) => ({ bilesenler, adet: 1 }));
}
// Birleşmede her adede bütün öncüllerden parça girer. Aynı kararı bekleyenler birlikte sayılır; ayrı kararların parçaları ayrı adetlere düşer.
function birlestir(girdiler: readonly (readonly Girdi[])[], n: number): { kaynak: (readonly Bilesen[])[]; adet: number }[] {
  if (girdiler.length === 1) return girdiler[0]!.map((g) => ({ kaynak: [g.bilesenler], adet: g.adet }));
  const durum = (g: Girdi): string => (g.bilesenler.every((b) => hali(b.katman) === 'serbest') ? '' : birlesim(g.bilesenler.map((b) => [...b.katman.butunBekler, ...b.katman.butunRed])).join(','));
  const kalan = girdiler.map((g) => g.map((x) => ({ ...x, durum: durum(x) })));
  const sonuc: { kaynak: (readonly Bilesen[])[]; adet: number }[] = [];
  let eksik = n;
  // Önce kusurlu olan her öncülden aynı durumdakiyle, yoksa sağlamla, o da yoksa kalanla eşlenir.
  while (eksik > 0) {
    const acik = kalan.map((g) => g.filter((x) => x.adet > 0));
    if (acik.some((g) => g.length === 0)) break;
    const bas = acik.flat().find((x) => x.durum !== '')?.durum ?? '';
    const secilen = acik.map((g) => g.find((x) => x.durum === bas) ?? g.find((x) => x.durum === '') ?? g[0]!);
    const adet = Math.min(eksik, ...secilen.map((s) => s.adet));
    sonuc.push({ kaynak: secilen.map((s) => s.bilesenler), adet });
    for (const s of secilen) s.adet -= adet;
    eksik -= adet;
  }
  return sonuc;
}

const sayilan = (o: Olay): Pick<Katman, 'adim' | 'elinde' | 'kart' | 'bekler' | 'red'> => ({ adim: o.adim, elinde: null, kart: o.kart, bekler: o.isaret === null ? [] : [o.isaret], red: o.red ? [`${String(o.adim)}#red`] : [] });
type Emri = (isEmriId: number) => number;
// Kararın iki satırı (-n bekleyen, +n sağlam ya da red) arka arkaya yazılır; lotlar arası nakil ve ölçümle ayırma da öyle. Aralarına ancak ailenin
// başka emrinin aynı anda yazılan satırı girebilir. Döner: eksi satırın eşinin sırası; eşi yoksa parça işten çıkmıştır.
function kararinEsi(satirlar: readonly GecisSayimi[], i: number, emri: Emri): number | null {
  const s = satirlar[i]!;
  if (!s.karar || s.adet >= 0) return null;
  const j = satirlar.findIndex((x, k) => k > i && emri(x.isEmriId) === emri(s.isEmriId)), es = satirlar[j];
  return es !== undefined && es.isEmriId === s.isEmriId && es.adet === -s.adet && es.ayirmaId === s.ayirmaId ? j : null;
}
// Ölçümle ayrılıp hatalı çıkanlar, adım başına: kararın satırı işten çıkarmıştır, açılan kol onları önceki adımdan ikinci kez ayırmaz.
export function hataliyaCikan(satirlar: readonly GecisSayimi[], emri: Emri): ReadonlyMap<number, number> {
  const sonuc = new Map<number, number>();
  satirlar.forEach((s, i) => {
    if (s.tur === 'karar_bekliyor' && s.karar && s.adet < 0 && s.ayirmaId !== null && kararinEsi(satirlar, i, emri) === null) sonuc.set(s.isEmriId, (sonuc.get(s.isEmriId) ?? 0) - s.adet);
  });
  return sonuc;
}
// Satırlar olaya çevrilir.
function olaylariKur(satirlar: readonly GecisSayimi[], dugumleri: (isEmriId: number) => readonly Dugum[], emri: Emri): Olay[] {
  const tur = new Map<number, { sira: number; verildi: boolean }>();
  const isaretle = (s: GecisSayimi, yeni: boolean): Isaret => {
    if (s.ayirmaId !== null) return ayrilanIsareti(s.isEmriId, s.ayirmaId);
    const t = tur.get(s.isEmriId) ?? { sira: 0, verildi: false };
    tur.set(s.isEmriId, t);
    if (yeni && t.verildi) { t.sira += 1; t.verildi = false; }
    return `${String(s.isEmriId)}#${String(t.sira)}`;
  };
  const sonuc: Olay[] = [], esler = new Set<number>();
  for (let i = 0; i < satirlar.length; i += 1) {
    const s = satirlar[i]!, j = kararinEsi(satirlar, i, emri), es = j === null ? null : satirlar[j]!.tur;
    if (s.adet === 0 || esler.has(i)) continue;
    const ekle = (o: Pick<Olay, 'tur'> & Partial<Olay>): void => {
      for (const dugum of dugumleri(s.isEmriId)) sonuc.push({ dugum, adim: s.isEmriId, sira: i, kart: s.kart, adet: Math.abs(s.adet), isaret: null, red: false, hedefKart: null, sonuc: [], ...o });
    };
    if (s.tur === 'karar_bekliyor' && (es === 'saglam' || es === 'red')) {
      ekle({ tur: 'karar', isaret: isaretle(s, false), red: es === 'red' });
      const t = tur.get(s.isEmriId);
      if (s.ayirmaId === null && t !== undefined) t.verildi = true;
      esler.add(j!);
    } else if (s.tur === 'karar_bekliyor' && es === 'karar_bekliyor') {
      ekle({ tur: 'kart', isaret: isaretle(s, false), hedefKart: satirlar[j!]!.kart });
      esler.add(j!);
    } else if (s.tur === 'saglam' && es === 'karar_bekliyor' && s.ayirmaId !== null) {
      ekle({ tur: 'ayir', isaret: isaretle(s, false) });
      esler.add(j!);
    } else if (s.tur === 'karar_bekliyor' && s.karar && s.adet < 0) ekle({ tur: 'cikar', isaret: isaretle(s, false) });
    else if (s.tur === 'hurda') ekle({ tur: s.adet > 0 ? 'hurda' : 'hurdaGeri' });
    else ekle({ tur: s.adet > 0 ? 'say' : 'azalt', isaret: s.tur === 'karar_bekliyor' ? isaretle(s, true) : null, red: s.tur === 'red' });
  }
  return sonuc;
}

export interface HalAdetleri { serbest: number; bekleyen: number; red: number }
export type KalanKarar = 'yok' | 'var' | 'bilinmiyor';
// adimlar: parçası stokta aynı satırda duranlar (rework adımı öncekinin statüsünü taşır). Adetler işin sayıp ileri götürmediğidir (kola ayrılan içinde,
// katılan kolunki dışında; başkasının parçasını kullanmışsa sıfırın altındadır). eksi: ilerlemiş ama yerinden düşülmemiş (teslim alınmadan sayılmış),
// işin serbestiyle karşılanmayan adet. tekKalitede: sağlamı da bekler yazılmış sayımların (eski ürün girişi) adedi. net: işin hareketlerine göre burada
// kalan (giren eksi çıkan); atlananNet: buradan sonraki sayılmayan adımların hâlinde kalan. Parça bir adımda hiç ya da eksik sayılıp ilerlemişse o
// adımınki sıfırın altındadır.
export type StoktaDuran = HalAdetleri & { adimlar: readonly number[]; eksi: number; tekKalitede: number; net: number; atlananNet: number };
// birlikte: sağlamdır ama aynı sayımda yazıldığı parçalar karar bekler. bekler: kararı beklenen adımlar.
export interface YerHali { adim: number; kart: number | null; hal: GecisHali; adet: number; birlikte: boolean; bekler: readonly number[] }

// fazla: önceki adımda sayılmamış.
export interface SayilanParca { hal: GecisHali; adet: number; fazla: boolean }
const sayilanParca = (o: Oyek): SayilanParca => ({ hal: hali(o.katman), adet: o.adet, fazla: atladi(o.katman) });

export type DonenParca = Omit<YerHali, 'birlikte' | 'bekler'>;
// Başka işin parçası adımdan geçmemiş görünür, döndüğü yer yine adımın kendisidir.
const donenParca = (adim: number) => (o: Oyek): DonenParca => ({ adim: o.katman.dugum?.id ?? adim, kart: o.katman.kart, hal: hali(o.katman), adet: o.adet });

export class AdimGecisi {
  private readonly dugumler: Dugum[] = [];
  private readonly sirasi: ReadonlyMap<number, number>;
  private readonly olaylar: readonly Olay[];
  private readonly katilan: boolean;
  // Adımın parçası ileri geçtikten sonra verilmiş kararı (onay, ret) var mı. Geçenin karar bekleyen olup olmadığını hesap değil stok bilir: sağlam geride
  // kalmış, bekleyen ilerlemiş olabilir.
  readonly gecKarar = { onay: false, ret: false };
  private readonly ilkParcaSayimi = new Map<number, number>();
  private readonly bekleyenAzaltma: Olay | null = null;
  private readonly stoktaki: boolean;
  private readonly tanim: readonly GecisAdimi[];
  private readonly satirlar: readonly GecisSayimi[];
  // Stokta iki yerde göründüğü için geçtiği adımda da durur sayılanlar (ikizle).
  private readonly ikizler = new Map<Dugum, Yigin>();
  private readonly aile: GecisAilesi;
  private readonly kolAdimlari: ReadonlyMap<number, { emir: number; adim: number }>;
  // Şimdiye kadar katılmış kollar ve katıldıkları emir.
  private readonly katilmis = new Map<number, number>();

  // adimlar rota sırasıyla verilir: öncül hep öndedir. azaltmaBekler: son satır bir azaltmaysa işlenmez, dönenleri azaltmadanDonen söyler.
  constructor(adimlar: readonly GecisAdimi[], satirlar: readonly GecisSayimi[], azaltmaBekler = false, aile: GecisAilesi = TEK_EMIR, stoktaki = false) {
    this.stoktaki = stoktaki;
    this.tanim = adimlar;
    this.satirlar = satirlar;
    this.aile = aile;
    this.kolAdimlari = new Map(aile.kollar.flatMap((k) => [...k.adimlar].map(([id, adim]) => [id, { emir: k.emir, adim }])));
    this.katilan = adimlar.some((a) => a.onculler.some((o) => o.giren > 0 || o.kollar?.some((k) => k.giren > 0) === true));
    for (const s of satirlar) if (s.tur === 'karar_bekliyor' && !s.karar && s.ayirmaId === null) this.ilkParcaSayimi.set(this.asilAdim(s.isEmriId), (this.ilkParcaSayimi.get(this.asilAdim(s.isEmriId)) ?? 0) + s.adet);
    this.sirasi = new Map(adimlar.map((a, i) => [a.id, i]));
    const tanim = new Map(adimlar.map((a) => [a.id, a])), onculu = new Set(adimlar.flatMap((a) => a.onculler.map((o) => o.id)));
    const kur = (a: GecisAdimi, ardil: Dugum | null, kol: Pick<GecisOnculu, 'cikan' | 'giren' | 'kollar'>): Dugum => {
      const paylar: KolPayi[] = [{ emir: aile.kok, hedef: null, cikan: kol.cikan, giren: kol.giren }, ...kol.kollar ?? []], disaridan = new Map<number, number>();
      for (const p of paylar) disaridan.set(p.emir, (disaridan.get(p.emir) ?? 0) + p.giren);
      const sayanlar = new Set(satirlar.flatMap((s) => (this.asilAdim(s.isEmriId) === a.id ? [this.emri(s.isEmriId)] : [])));
      const d: Dugum = { id: a.id, ardil, onculler: [], duran: [], hurda: [], kendiHurda: [], kolda: [], cikacak: paylar.map((p) => ({ emir: p.emir, hedef: p.hedef, kalan: p.cikan })), disaridan, sayanlar, sayimlar: [] };
      this.dugumler.push(d);
      d.onculler = a.onculler.map((o) => ({ dugum: kur(tanim.get(o.id)!, d, o), oran: o.oran, atlanan: (o.atlanan ?? []).length > 0 }));
      return d;
    };
    for (const a of adimlar) if (!onculu.has(a.id)) kur(a, null, { cikan: 0, giren: 0 });
    this.olaylar = olaylariKur(satirlar, (id) => this.adimin(id), (id) => this.emri(id));
    for (const o of this.olaylar) if (o.tur === 'say') o.dugum.sayimlar.push(o);
    const son = this.olaylar.at(-1);
    if (azaltmaBekler && (son?.tur === 'azalt' || son?.tur === 'hurdaGeri')) this.bekleyenAzaltma = son;
    for (const o of this.bekleyenAzaltma === null ? this.olaylar : this.olaylar.slice(0, -this.adimin(this.bekleyenAzaltma.dugum.id).length)) {
      this.katilanlariYaz(o.sira);
      if (o.tur === 'say') o.dugum.sayimlar.splice(0, o.dugum.sayimlar.indexOf(o) + 1);
      if (o.adet <= 0) continue;
      this.isle(o);
      this.kollariAyir(false);
    }
    this.katilanlariYaz(Infinity);
    this.kollariAyir(true);
  }
  private adimin(id: number): Dugum[] { return this.dugumler.filter((d) => d.id === this.asilAdim(id)); }

  // ---- aile (5386) ----
  // Hesaptaki emirler, ana emir önde.
  emirler(): number[] { return [this.kok, ...this.aile.kollar.map((k) => k.emir)]; }
  get kok(): number { return this.aile.kok; }
  // Emrin elindekiler: kendisi ve ona katılmış kollar; kendisi katılmışsa katıldığı emir ve kolları.
  birlikteSuren(emir: number): number[] { return this.emirler().filter((e) => this.sureni(e) === this.sureni(emir)); }
  // Kolun adımının ana emirdeki karşılığı.
  asilAdim(isEmriId: number): number { return this.kolAdimlari.get(isEmriId)?.adim ?? isEmriId; }
  // Ana emrin adımı ve kollardaki karşılıkları.
  esleri(isEmriId: number): number[] { return [isEmriId, ...[...this.kolAdimlari].flatMap(([id, k]) => (k.adim === isEmriId ? [id] : []))]; }
  private emri(isEmriId: number): number { return this.kolAdimlari.get(isEmriId)?.emir ?? this.kok; }
  private get kollu(): boolean { return this.aile.kollar.length > 0; }
  private katilanlariYaz(sira: number): void {
    for (const { emir, katildigi: k } of this.kollu ? this.aile.kollar : []) if (k !== null && k.sira <= sira) this.katilmis.set(emir, k.emir);
  }
  // Emrin parçasını bugün elinde tutan: katıldıysa katıldığı.
  private sureni(emir: number): number {
    const hedef = this.katilmis.get(emir);
    return hedef === undefined ? emir : this.sureni(hedef);
  }
  private sayani(o: Olay): number { return this.sureni(this.emri(o.adim)); }
  private tutan(k: Katman): number { return this.sureni(k.elinde ?? this.emri(k.adim)); }
  // Adımda duran ve hesap dışından gelen; sahibi verilirse yalnız onun elindeki.
  private burada(d: Dugum, sahibi: number | null): number {
    if (sahibi === null) return toplam(d.duran) + [...d.disaridan.values()].reduce((t, n) => t + n, 0);
    return toplam(d.duran.filter((o) => this.tutan(o.katman) === sahibi)) + [...d.disaridan].reduce((t, [emir, n]) => (this.sureni(emir) === sahibi ? t + n : t), 0);
  }

  private isle(o: Olay): void {
    const kendi = (k: Katman): boolean => o.isaret !== null && k.bekler.includes(o.isaret);
    if (o.tur === 'say') this.say(o, o.adet);
    else if (o.tur === 'hurda') this.hurda(o);
    else if (o.tur === 'azalt' || o.tur === 'hurdaGeri') {
      if (o.tur === 'azalt') this.azalt(o);
      else this.hurdaGeri(o);
      this.atlayanlariDoldur();
    } else if (o.tur === 'karar') {
      // İlk parça kararı adımın bütün bekleyenini kapatır; ayrılanın kararı lot lot verilebilir.
      const kapat = (k: Katman): Katman => kararla(k, (i) => i === o.isaret, o.red);
      this.gecKarar[o.red ? 'ret' : 'onay'] ||= this.dugumler.some((d) => (d === o.dugum ? d.kendiHurda : [...d.duran, ...d.hurda, ...d.kendiHurda]).some((x) => katmanBul(x.katman, o.dugum) !== null));
      if (o.isaret!.includes('#')) this.hepsinde(kapat);
      else this.ayrilaniKapat({ d: o.dugum, yerler: [o.dugum, ...sonrakiler(o.dugum)], isaret: o.isaret!, kart: o.kart, red: o.red }, o.adet);
    } else if (o.tur === 'kart') this.donustur(o.dugum, o.adet, (k) => (kendi(k) && k.kart === o.kart ? [] : null), (k) => katmanKur({ ...k, kart: o.hedefKart }));
    else if (o.tur === 'ayir') {
      const sira = this.almaSirasi(o.kart);
      this.donustur(o.dugum, o.adet, (k) => (k.adim === o.adim && k.bekler.length === 0 && k.red.length === 0 ? sira(k) : null), (k) => katmanKur({ ...k, bekler: [o.isaret!] }));
    } else {
      // Hatalı kaydına geçen parça adımdan çıkar; ileri geçmişse hatalı sayılır.
      const cikan = toplam(al(o.dugum.duran, o.adet, (k) => (kendi(k) ? [k.kart === o.kart ? 0 : 1] : null)));
      this.donustur(o.dugum, o.adet - cikan, (k) => (kendi(k) ? [] : null), (k) => kararla(k, (i) => i === o.isaret, true));
    }
  }
  // Alınma sırası: alanın elindeki; sayımın kartı; sonra sağlam, bekleyen (önceki adımın kararını bekleyen önce), reddedilmiş.
  private almaSirasi(kart: number | null, alan: number | null = null): (k: Katman) => number[] {
    return (k) => {
      const hal = hali(k), bekler = hal === 'bekleyen' ? k.butunBekler : [];
      return [
        alan === null || this.tutan(k) === alan ? 0 : 1, kart === null || k.kart === kart ? 0 : k.kart === null ? 1 : 2, HALLER.indexOf(hal),
        Math.min(this.sirasi.size, ...bekler.map((i) => this.sirasi.get(this.asilAdim(isaretinAdimi(i))) ?? 0)), -bekler.length,
      ];
    };
  }
  private elindekiSirasi(kart: number | null, alan: number): Sira {
    const sira = this.almaSirasi(kart);
    return (k) => (this.kollu && this.tutan(k) !== alan ? null : sira(k));
  }

  // ---- sayım ----
  private say(o: Olay, n: number): void {
    const uretilen = this.uret(o, n, (kaynak) => katmanKur({ dugum: o.dugum, ...sayilan(o), birlikte: [], kaynak }), true);
    // Son adımın sayımı tek kalitede yazılmışsa sağlamı da ötekilerin kararını bekler.
    const birlikte = o.dugum.ardil !== null ? [] : birlesim(uretilen.map((x) => (hali(x.katman) === 'bekleyen' ? x.katman.butunBekler : [])));
    for (const x of uretilen) {
      const katman = birlikte.length > 0 && hali(x.katman) === 'serbest' ? katmanKur({ ...x.katman, birlikte }) : x.katman;
      koy(o.dugum.duran, katman, x.adet);
      koy(o.sonuc, katman, x.adet);
    }
  }
  // n adet, adımın girdilerinden kurulur. ileriden: öncülün sayımı sonradan girilmişse parça onun parçasıdır, o sayım şimdi işlenir. Ailede önce
  // sayanın kendi parçası aranır, ötekilerinki ancak o yetmezse alınır.
  private uret(o: Olay, n: number, kur: (kaynak: readonly (readonly Bilesen[])[]) => Katman, ileriden: boolean): Oyek[] {
    const d = o.dugum, alan = this.sayani(o);
    if (d.onculler.length === 0) return [{ katman: kur([]), adet: n }];
    const sonuc: Oyek[] = [];
    let kalan = n;
    const ekle = (adet: number, yollar: readonly Yol[], sahibi: number | null): void => {
      if (adet <= 0) return;
      for (const b of birlestir(yollar.map((y) => this.girdi(y.dugum, adet, y.oran, { kart: o.kart, alan, sahibi })), adet)) koy(sonuc, kur(b.kaynak), b.adet);
      kalan -= adet;
    };
    for (const sahibi of this.kollu ? [alan, null] : [null]) {
      const yollar = sahibi === null ? d.onculler : d.onculler.map((y) => this.elindekininYolu(y, sahibi));
      ekle(Math.min(kalan, this.gelen(yollar, sahibi)), yollar, sahibi);
      if (ileriden && kalan > 0) {
        for (const y of yollar) this.sonradanGirileniIsle(y.dugum, kalan * y.oran - this.burada(y.dugum, sahibi), sahibi);
        ekle(Math.min(kalan, this.gelen(yollar, sahibi)), yollar, sahibi);
      }
    }
    ekle(kalan, d.onculler, null);
    return sonuc;
  }
  // Öncüllerde duranın ve katılan kolların getirdiğinin yettiği adet.
  private gelen(yollar: readonly Yol[], sahibi: number | null): number { return Math.min(...yollar.map((y) => Math.floor(this.burada(y.dugum, sahibi) / y.oran + 1e-9))); }
  // Emrin hiç saymadığı adımı parçası atlamıştır: elindeki ondan önceki adımdadır.
  private elindekininYolu({ dugum, oran }: Yol, emir: number): Yol {
    const once = dugum.onculler[0];
    if (dugum.onculler.length !== 1 || [...dugum.sayanlar].some((e) => this.sureni(e) === emir) || this.burada(dugum, emir) > 0) return { dugum, oran };
    return this.elindekininYolu({ dugum: once!.dugum, oran: oran * once!.oran }, emir);
  }
  private sonradanGirileniIsle(d: Dugum, n: number, sahibi: number | null): void {
    let kalan = Math.ceil(n - 1e-9);
    for (const o of d.sayimlar) {
      const m = sahibi !== null && this.sayani(o) !== sahibi ? 0 : Math.min(kalan, o.adet);
      if (m <= 0) continue;
      o.adet -= m;
      kalan -= m;
      this.say(o, m);
    }
    // Öncül hiç sayılmamışsa ondan öncekinin sonradan girilen sayımı aynı parçanındır.
    const once = d.onculler[0];
    if (sahibi === null && kalan > 0 && d.onculler.length === 1) this.sonradanGirileniIsle(once!.dugum, kalan * once!.oran - toplam(once!.dugum.duran), null);
  }
  // Bir öncülden gelen, bu adımın adediyle: önce işin kendi parçası, sonra katılan kolunki. Öncülde sayılmamış parça daha önceki adımdan, orada da
  // yoksa kaynaksız gelir.
  private girdi(oncul: Dugum, n: number, oran: number, g: { kart: number | null; alan: number; sahibi: number | null }): Girdi[] {
    const alinan = al(oncul.duran, n * oran, g.sahibi === null ? this.almaSirasi(g.kart, g.alan) : this.elindekiSirasi(g.kart, g.sahibi));
    for (const [emir, adet] of oncul.disaridan) {
      const m = g.sahibi !== null && this.sureni(emir) !== g.sahibi ? 0 : Math.min(n * oran - toplam(alinan), adet);
      if (m <= 0) continue;
      koy(alinan, DISARIDAN, m);
      oncul.disaridan.set(emir, adet - m);
    }
    const sonuc = adedeCevir(alinan, n, oran);
    const eksik = n - toplam(sonuc), once = oncul.onculler[0];
    if (eksik <= 0) return sonuc;
    return [...sonuc, ...(oncul.onculler.length === 1 ? this.girdi(once!.dugum, eksik, oran * once!.oran, g) : [{ bilesenler: [], adet: eksik }])];
  }
  // Adımdan çıkan parçanın girdileri geldikleri yere döner.
  private geriKoy(kaynak: readonly (readonly Bilesen[])[], d: Dugum, adet: number, emir: number): void {
    kaynak.forEach((o, i) => {
      for (const b of o) {
        const { disaridan } = d.onculler[i]!.dugum;
        if (b.katman === DISARIDAN) disaridan.set(emir, (disaridan.get(emir) ?? 0) + b.birim * adet);
        else koy(b.katman.dugum!.duran, b.katman, b.birim * adet);
      }
    });
  }
  // Adımda parça dururken onu atlamış ileri parça olamaz: duran, atlayanın geçmişine girer; atlayanın eski girdisi geldiği yere döner. İkisi de aynı
  // emrin elindeyse: yan yana süren kolun parçası atlayanın değildir.
  private atlayanlariDoldur(): void {
    const sahipler = new Set(this.emirler().map((e) => this.sureni(e)));
    for (let degisti = true; degisti;) {
      degisti = false;
      for (const a of this.dugumler) for (const sahibi of sahipler) {
        const onun = (k: Katman): boolean => !this.kollu || this.tutan(k) === sahibi, ileri = sonrakiler(a);
        for (const y of [...ileri.map((d) => d.duran), ...ileri.flatMap((d) => [d.hurda, d.kendiHurda])]) {
          for (const atlayan of al(y, toplam(a.duran.filter((x) => onun(x.katman))), (k) => (araya(k, a, k) === null || !onun(k) ? null : []))) {
            for (const x of al(a.duran, atlayan.adet, this.elindekiSirasi(araya(atlayan.katman, a, atlayan.katman)!.kart, sahibi))) {
              const { katman, cikan } = araya(atlayan.katman, a, x.katman)!;
              koy(y, katman, x.adet);
              this.geriKoy([cikan], a, x.adet, sahibi);
              degisti = true;
            }
          }
        }
      }
    }
  }
  // Önce öncülünde sayılmadan geçen fazla, sonra sağlam, en son reddedilmiş döner.
  private azalmaSirasi(o: Olay): (k: Katman) => number[] | null {
    const uyar = (k: Katman): boolean => k.adim === o.adim && (o.isaret !== null ? k.bekler.includes(o.isaret) : o.red ? k.red.length > 0 : k.bekler.length === 0 && k.red.length === 0);
    return (k) => (uyar(k) ? [o.kart === null || k.kart === o.kart ? 0 : 1, atladi(k) ? 0 : 1, HALLER.indexOf(hali(k)), k.butunBekler.length] : null);
  }
  // Sayılmış parça önce hurdaya yazılmış, sayısı sonra azaltılmışsa parça zaten çıkmıştır.
  private cikmisi(o: Olay): Oyek[] { return o.tur === 'azalt' && o.isaret === null && !o.red ? al(o.dugum.kendiHurda, o.adet, (k) => (k.adim === o.adim ? [HALLER.indexOf(hali(k))] : null)) : []; }
  private azalt(o: Olay): void {
    const cikmis = this.cikmisi(o), sira = this.azalmaSirasi(o);
    for (const x of cikmis) koy(o.dugum.hurda, x.katman, x.adet);
    o.sonuc = al(o.dugum.duran, o.adet - toplam(cikmis), sira);
    for (const x of o.sonuc) this.geriKoy(x.katman.kaynak, o.dugum, x.adet, this.sayani(o));
    let kalan = o.adet - toplam(cikmis) - toplam(o.sonuc);
    // İleri geçmiş parçanın bu adımdaki sayımı kalkar; adım sonradan yeniden sayılmışsa parça o sayımındır.
    kalan -= this.gecenlerde(o.dugum, kalan, sira, (ic, adet) => {
      const sonuc: Oyek[] = [];
      for (const x of o.dugum.sayimlar) {
        const m = x.adim === o.adim ? Math.min(x.adet, adet - toplam(sonuc)) : 0;
        if (m > 0) sonuc.push({ katman: katmanKur({ ...ic, ...sayilan(x) }), adet: m });
        x.adet -= m;
      }
      return sonuc;
    });
    this.donustur(o.dugum, kalan, sira, (k) => k.kaynak[0]?.[0]?.katman ?? null);
  }
  // İlk adımın hurdası ham maddeden çıkar, sayılmış parça yerinde kalır.
  private hurda(o: Olay): void {
    const d = o.dugum, alan = this.sayani(o), sahibi = this.kollu ? alan : null;
    if (d.onculler.length === 0) return;
    const gelen = Math.min(o.adet, this.gelen(sahibi === null ? d.onculler : d.onculler.map((y) => this.elindekininYolu(y, sahibi)), sahibi));
    const cikar = (n: number, ileriden: boolean): void => {
      if (n > 0) for (const x of this.uret(o, n, (kaynak) => katmanKur({ dugum: d, adim: o.adim, elinde: null, kart: o.kart, bekler: [], red: [], birlikte: [], kaynak }), ileriden)) koy(d.hurda, x.katman, x.adet);
    };
    cikar(gelen, false);
    // Gelenden fazlası adımın kendi saydığından çıkar.
    const kendinden = this.stoktaki && d.ardil === null ? [] : al(d.duran, o.adet - gelen, this.elindekiSirasi(o.kart, alan));
    for (const x of kendinden) koy(d.kendiHurda, x.katman, x.adet);
    cikar(o.adet - gelen - toplam(kendinden), true);
  }
  // Hurdası geri alınan parçalar: adımın kendi saydığı ve gelenden çıkan. Hangi parçanın hurda olduğu bilinmez: dönen, varsa reddedilmiş ya da
  // bekleyendir. Ailede önce aynı emrin saydığı.
  private hurdadanDonen(o: Olay): { kendi: Oyek[]; gelen: Oyek[] } {
    const kotusu = (k: Katman): number[] => [k.adim === o.adim ? 0 : 1, -HALLER.indexOf(hali(k))], kendi = al(o.dugum.kendiHurda, o.adet, kotusu);
    return { kendi, gelen: al(o.dugum.hurda, o.adet - toplam(kendi), kotusu) };
  }
  private hurdaGeri(o: Olay): void {
    const { kendi, gelen } = this.hurdadanDonen(o);
    for (const x of kendi) koy(o.dugum.duran, x.katman, x.adet);
    for (const x of gelen) this.geriKoy(x.katman.kaynak, o.dugum, x.adet, this.sayani(o));
  }
  // Kola yalnız sağlam ayrılır ve önce o ayrılır; sağlam yetmezse (sonunda) adımın bekleyeninden gitmiş demektir. Hesaptaki kola ayrılan yerinde
  // kalır, kolun eline geçer.
  private kollariAyir(sonunda: boolean): void {
    for (const d of this.dugumler) for (const c of d.cikacak) {
      const veren = this.sureni(c.emir);
      if (c.kalan <= 0) continue;
      const giden = al(d.duran, c.kalan, (k) => (this.kollu && this.tutan(k) !== veren ? null : hali(k) === 'serbest' ? [0] : sonunda && hali(k) === 'bekleyen' ? [k.butunBekler.length] : null));
      for (const x of giden) {
        if (c.hedef === null) koy(d.kolda, x.katman, x.adet);
        else koy(d.duran, katmanKur({ ...x.katman, elinde: c.hedef }), x.adet);
      }
      c.kalan -= toplam(giden);
    }
  }

  // ---- parçaların geçmişinde değişiklik ----
  private hepsinde(f: (k: Katman) => Katman): void {
    const ic = (k: Katman): Katman => {
      if (k === DISARIDAN) return k;
      const kaynak = k.kaynak.map((o) => o.map((b) => ({ ...b, katman: ic(b.katman) })));
      return f(kaynak.some((o, i) => o.some((b, j) => b.katman !== k.kaynak[i]![j]!.katman)) ? katmanKur({ ...k, kaynak }) : k);
    };
    for (const y of this.dugumler.flatMap((d) => [d.duran, d.hurda, d.kendiHurda, d.kolda])) for (const o of y.splice(0)) koy(y, ic(o.katman), o.adet);
  }
  // Adımın katmanı uyan n parçada değişir: önce adımda duran, sonra ileri geçmiş. yeni null: parçanın o adımdaki sayımı kalkar. Kalan adet döner.
  private donustur(d: Dugum, n: number, sira: Sira, yeni: (k: Katman) => Katman | null, yerler: readonly Dugum[] = [d, ...sonrakiler(d)]): number {
    let kalan = n;
    for (const { duran: y } of yerler) {
      for (const x of al(y, kalan, (k) => { const b = katmanBul(k, d); return b === null ? null : sira(b); })) {
        koy(y, katmanDegistir(x.katman, d, yeni(katmanBul(x.katman, d)!)), x.adet);
        kalan -= x.adet;
      }
    }
    return kalan;
  }
  // Ölçümle ayrılanın n adedinde karar verilir: önce kararın kartında sayılan.
  private ayrilaniKapat({ d, yerler, isaret, kart, red }: { d: Dugum; yerler: readonly Dugum[]; isaret: Isaret; kart: number | null; red: boolean }, n: number): void {
    const kapat = (k: Katman): Katman => kararla(k, (i) => i === isaret, red), uyar = (k: Katman): boolean => k.bekler.includes(isaret);
    this.donustur(d, this.donustur(d, n, (k) => (uyar(k) && k.kart === kart ? [] : null), kapat, yerler), (k) => (uyar(k) ? [] : null), kapat, yerler);
  }
  // Adımdan ileri geçmiş, o adımdaki katmanı uyan en çok n parçada katman yenisiyle değişir; yeni katmanları ver söyler. Değişen adet döner.
  private gecenlerde(d: Dugum, n: number, sira: Sira, ver: (ic: Katman, adet: number) => Oyek[]): number {
    let degisen = 0;
    for (const { duran: y } of sonrakiler(d)) {
      for (const gecen of al(y, n - degisen, (k) => { const b = katmanBul(k, d); return b === null ? null : sira(b); })) {
        const yeniler = ver(katmanBul(gecen.katman, d)!, gecen.adet);
        for (const x of yeniler) koy(y, katmanDegistir(gecen.katman, d, x.katman), x.adet);
        koy(y, gecen.katman, gecen.adet - toplam(yeniler));
        degisen += toplam(yeniler);
      }
    }
    return degisen;
  }

  // ---- okuma ----
  // Son satırın adımda bıraktığı (azaltmada adımdan aldığı) parçalar; satır o adımın sağlam ya da bekleyen sayımı değilse boştur.
  sonSayim(isEmriId: number): SayilanParca[] {
    const son = this.olaylar.at(-1);
    if (son?.adim !== isEmriId) return [];
    if (son.tur !== 'say' || son.adet === Math.abs(this.satirlar.at(-1)!.adet)) return son.sonuc.map(sayilanParca);
    // Sonraki adım önceden sayılmışsa satırın parçası ilerlemiş, orada kararını da almıştır: bugünkü hâli, satırsız hesaba eklediğidir.
    const satirsiz = this.sonSatirsiz(), once = satirsiz.sayilmisi(satirsiz.dugumler[this.dugumler.indexOf(son.dugum)]!), sonra = this.sayilmisi(son.dugum);
    return HALLER.flatMap((hal) => [false, true].map((fazla) => {
      const adedi = (l: readonly SayilanParca[]): number => toplam(l.filter((x) => x.hal === hal && x.fazla === fazla));
      return { hal, fazla, adet: adedi(sonra) - adedi(once) };
    })).filter((x) => x.adet > 1e-9);
  }
  // Adımda sayılmış parçalar, bu adımdaki bugünkü hâlleriyle: orada duran da ileri geçmiş olan da. Birden çok dala giden adımın parçası dal başına tutulur, biri okunur.
  sayilanlar(isEmriId: number): SayilanParca[] { return this.adimin(isEmriId).slice(0, 1).flatMap((d) => this.sayilmisi(d, isEmriId)); }
  // Adımda sayılmış parçaların reddini veren karar; birden çoksa en çok parçayı reddeden. ayirmaId null: adımın ilk parça kararı.
  reddeden(isEmriId: number): { isEmriId: number; ayirmaId: number | null } | null {
    const adetler = new Map<Isaret, number>();
    const topla = (k: Katman, adet: number, d: Dugum): void => {
      if (k.dugum === d) for (const i of k.butunRed) adetler.set(i, (adetler.get(i) ?? 0) + adet);
      else for (const b of k.kaynak.flat()) topla(b.katman, b.birim * adet, d);
    };
    for (const d of this.adimin(isEmriId).slice(0, 1)) for (const x of [d, ...sonrakiler(d)]) for (const o of [...x.duran, ...x.kolda]) topla(o.katman, o.adet, d);
    const [ilk] = [...adetler].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    return ilk === undefined ? null : { isEmriId: isaretinAdimi(ilk[0]), ayirmaId: ayrilanMi(ilk[0]) ? Number(ilk[0].split(':')[1]) : null };
  }
  // adim: hesabı birlikte yürüyen kolların sayımı ayrı okunur.
  private sayilmisi(d: Dugum, adim: number | null = null): SayilanParca[] {
    const icindeki = (k: Katman, adet: number): SayilanParca[] => (k.dugum === d ? (adim === null || k.adim === adim ? [sayilanParca({ katman: k, adet })] : []) : k.kaynak.flat().flatMap((b) => icindeki(b.katman, b.birim * adet)));
    return [d.duran, d.kolda, ...sonrakiler(d).flatMap((x) => [x.duran, x.kolda, x.hurda, x.kendiHurda])].flat().flatMap((o) => icindeki(o.katman, o.adet));
  }
  // Son satır yazılmadan önceki hesap.
  sonSatirsiz(): AdimGecisi { return new AdimGecisi(this.tanim, this.satirlar.slice(0, -1), false, this.aile, this.stoktaki); }
  // İşlenmeyi bekleyen azaltma adımınsa, ondan dönen parçalar: döndükleri adım (hurdada adımın kendisi de olur) ve oradaki bugünkü hâlleri. Bir kez okunur.
  // alinan: stoğun adımdan aldığı parçaların hâli; dönen, hesabın sıradaki parçası değil gerçekten alınandır. null: bilinmiyor.
  azaltmadanDonen(isEmriId: number, alinan: HalAdetleri | null): DonenParca[] {
    const o = this.bekleyenAzaltma, donen: Yigin = [];
    if (o?.adim !== isEmriId) return [];
    const kaynagi = (l: readonly Oyek[]): void => {
      for (const x of l) for (const { katman, birim } of x.katman.kaynak.flat()) if (katman !== DISARIDAN) {
        koy(donen, katman, birim * x.adet);
        // Adım atlamış parçanın döndüğü yerde ikizi duruyordur.
        const ayni: Sira = (k) => (hali(k) === hali(katman) ? [k.anahtar === katman.anahtar ? 0 : 1] : null);
        if (atladi(x.katman) || x.katman.dugum!.onculler.some((o) => o.atlanan)) al(katman.dugum!.duran, toplam(al(this.ikizler.get(katman.dugum!) ?? [], birim * x.adet, ayni)), ayni);
      }
    };
    if (o.tur === 'hurdaGeri') {
      const { kendi, gelen } = this.hurdadanDonen(o);
      for (const x of kendi) koy(donen, x.katman, x.adet);
      kaynagi(gelen);
    } else {
      const { duran } = o.dugum, sira = this.azalmaSirasi(o);
      // Hurdaya çıkmış olanı stok önce yerine koyar, adımdan alınan onunla birlikte aranır.
      for (const x of this.cikmisi(o)) koy(duran, x.katman, x.adet);
      const oran = alinan === null ? 0 : o.adet / Math.max(1e-9, alinan.serbest + alinan.bekleyen + alinan.red);
      const alinanlar = HALLER.flatMap((h) => al(duran, (alinan?.[h] ?? 0) * oran, (k) => (hali(k) === h ? sira(k) : null)));
      kaynagi([...alinanlar, ...al(duran, o.adet - toplam(alinanlar), sira)]);
    }
    return donen.map(donenParca(isEmriId));
  }
  // Azaltma, adımın saydığından hurdaya çıkmış parçayı önce yerine koyar: en çok adet tanesi, adımın kendi hâlinde.
  yerineKonan(isEmriId: number, adet: number): DonenParca[] {
    const o = this.bekleyenAzaltma;
    return o?.adim !== isEmriId || o.tur !== 'azalt' ? [] : al(o.dugum.kendiHurda.map((x) => ({ ...x })), adet, (k) => (k.adim === o.adim ? [HALLER.indexOf(hali(k))] : null)).map(donenParca(isEmriId));
  }
  // Adımlarda duran, sonraki adıma geçmemiş parçalar. Birden çok ardılı olan adımda en çok alan ardıl sayılır.
  yerler(): YerHali[] {
    return [...this.sirasi.keys()].flatMap((adim) => this.adimin(adim).map((d) => d.duran).reduce((a, b) => (toplam(b) < toplam(a) ? b : a))
      .map((o) => ({ adim, kart: o.katman.kart, hal: hali(o.katman), adet: o.adet, birlikte: o.katman.birlikte.length > 0, bekler: [...new Set(o.katman.butunBekler.map(isaretinAdimi))] })));
  }
  // Rota sırasıyla sayılan adımlar; öncesinde hiçbir karar beklenmemiş olanlar yoktur, oradaki parça hep sağlamdır.
  adimlar(): number[] {
    const kararli = this.olaylar.flatMap((o) => (o.isaret !== null || o.red ? [this.sirasi.get(o.dugum.id)!] : []));
    return [...this.sirasi.keys()].slice(Math.min(...kararli, this.sirasi.size));
  }
  // Rota sırasıyla sayılan adımların hepsi.
  butunAdimlar(): number[] { return [...this.sirasi.keys()]; }
  // Bu adımlarla sonraki sayılan adım arasındaki sayılmayan adımlar.
  atlananlar(adimlar: readonly number[]): number[] {
    return [...new Set(this.tanim.flatMap((a) => a.onculler.flatMap((o) => (adimlar.includes(o.id) ? o.atlanan ?? [] : []))))];
  }
  // İşin beklenen başka kararı. Katılmış kolun parçası kendi kolunun kararını bekliyor olabilir, burada görünmez.
  kalanKarar(): KalanKarar { return this.katilan ? 'bilinmiyor' : this.dugumler.some((d) => d.duran.some((o) => hali(o.katman) === 'bekleyen')) ? 'var' : 'yok'; }
  // Adımların kendi ilk parça kararı beklenirken sayılmış adet.
  kendiBekleyeni(adimlar: readonly number[]): number { return adimlar.reduce((t, id) => t + (this.ilkParcaSayimi.get(id) ?? 0), 0); }
  // Ailede, adımlardan ileri geçmiş ama oradaki kararı hâlâ beklenen adet. Tek emirde sıfır.
  ilerideBekleyen(adimlar: readonly number[]): number {
    const gecen = (d: Dugum): number => sonrakiler(d).flatMap((x) => [...x.duran, ...x.hurda, ...x.kendiHurda]).reduce((t, { katman, adet }) => {
      const ic = katmanBul(katman, d);
      return ic === null || hali(ic) !== 'bekleyen' ? t : t + adet * icPayi(katman, d);
    }, 0);
    return this.kollu ? Math.max(0, ...this.dugumler.filter((d) => adimlar.includes(d.id)).map(gecen)) : 0;
  }
  // Adımlarda sayılmış adet, hurdası ve hatalısı da içinde. hurdasiz: hurdanın parçası fire düşülür, işin aldığında görünmez.
  sayilani(isEmriIdleri: readonly number[], hurdasiz = false): number { return this.satirlar.reduce((t, s) => (isEmriIdleri.includes(s.isEmriId) && !(hurdasiz && s.tur === 'hurda') ? t + s.adet : t), 0); }
  // Adımlardan sonra, hesabın dışındaki koldan (ayrılıp kabul edilen) onların parçası yerine katılan. Birden çok ardıla giden adımda bir kez.
  disaridanKatilan(adimlar: readonly number[]): number {
    return adimlar.reduce((t, adim) => t + Math.max(0, ...this.tanim.flatMap((a) => a.onculler.filter((o) => o.id === adim)).map((o) => [o, ...o.kollar ?? []].reduce((n, p) => n + p.giren, 0))), 0);
  }
  // Aynı sayımların, ürünün stoktaki adedine göre hesabı; sonradan verilen karar ve uzlaştırma işlenmemiştir. Son adımın hurdası stokta ürünü eksiltmez,
  // öncülün parçasındandır (sonradan sayılacak olsa da).
  stoktakiUrune(): AdimGecisi { return new AdimGecisi(this.tanim, this.satirlar, false, this.aile, true); }
  // Bir adım, öncülünde sayılmış adetten çok sayılmış oldu mu; sonradan yetişilmiş olsa da. Kararın ve ölçümle ayırmanın satırları yeni sayım değildir.
  siraDisi(): boolean {
    const sayilan = new Map<number, number>();
    return this.satirlar.some((s) => {
      if (s.karar || s.ayirmaId !== null) return false;
      sayilan.set(s.isEmriId, (sayilan.get(s.isEmriId) ?? 0) + s.adet);
      return this.tanim.some((a) => a.onculler.some((o) => (sayilan.get(a.id) ?? 0) * o.oran + o.cikan - o.giren > (sayilan.get(o.id) ?? 0) + 1e-9 && (sayilan.get(a.id) ?? 0) > 0));
    });
  }
  // Kolu, birleşmesi ve katılan kolu olmayan, her adımda bir adede bir parça giren rota.
  duzRota(): boolean { return !this.katilan && this.birebir() && new Set(this.dugumler.map((d) => d.id)).size === this.dugumler.length && this.tanim.every((a) => a.onculler.every((o) => o.cikan === 0)) && this.tanim.filter((a) => a.onculler.length === 0).length === 1; }
  // Her adımda bir adede öncülün bir adedi girer.
  birebir(): boolean { return this.dugumler.every((d) => d.onculler.every((o) => o.oran === 1)); }
  // Adımdan ileri geçen parça yok, kararını bekleyenin başka kararı da yok: karar yalnız adımın kendi parçasınındır. Önceki adımda bekleyen ya da
  // kırmızı duruyorsa bilinmez: stokta o ilerlemiş, sağlam parça geride kalmış olabilir (uzlastir).
  yalnizAdimda(isEmriId: number): boolean {
    return this.adimin(isEmriId).every((d) => sonrakiler(d).every((x) => x.duran.length + x.hurda.length + x.kendiHurda.length === 0)
      && oncekiler(d).every((x) => x.duran.every((o) => hali(o.katman) === 'serbest'))
      && d.duran.every(({ katman: k }) => k.bekler.length === 0 || (k.butunBekler.length === k.bekler.length && k.butunRed.length === 0)));
  }
  // Adımın ilk parça kararı bekleyenlerinin hepsine uygulanır.
  kararVer(isEmriId: number, red: boolean): void {
    const uyar = (i: Isaret): boolean => i.startsWith(`${String(isEmriId)}#`);
    this.hepsinde((k) => (k.adim === isEmriId || k.birlikte.some(uyar) ? kararla(k, uyar, red) : k));
  }
  // Adımın ilk parça kararını beklerken saydığından hurdaya çıkmış adet: stoktan düşmüştür, kararda aranmaz.
  hurdadaBekleyen(isEmriId: number): number {
    return Math.max(0, ...this.adimin(isEmriId).map((d) => toplam(d.kendiHurda.filter(({ katman: k }) => k.adim === isEmriId && k.bekler.some((i) => i.startsWith(`${String(isEmriId)}#`))))));
  }
  // Ölçümle ayrılmış, adımda duran adet.
  ayrilanDuran(isEmriId: number, ayirmaId: number): number {
    return Math.max(0, ...this.adimin(isEmriId).map((d) => toplam(d.duran.filter((o) => o.katman.bekler.includes(ayrilanIsareti(isEmriId, ayirmaId))))));
  }
  // Ayrılandan adımda duranın ve sonraki adımlara geçenin verilen kartlardaki adedine sağlam denir.
  ayrilaniOnayla(isEmriId: number, ayirmaId: number, { duran, gecen }: Readonly<Record<'duran' | 'gecen', readonly { kart: number | null; adet: number }[]>>): void {
    const isaret = ayrilanIsareti(isEmriId, ayirmaId);
    for (const d of this.adimin(isEmriId)) {
      for (const [yerler, kartlar] of [[[d], duran], [sonrakiler(d), gecen]] as const) for (const { kart, adet } of kartlar) this.ayrilaniKapat({ d, yerler, isaret, kart: kart === null ? null : this.aile.numaralar?.get(kart) ?? kart, red: false }, adet);
    }
  }

  // İzlenen adımda parçanın yerini ve hâlini stok söyler. Hesap hangi parçanın önce alındığını varsayar; stok başka parçayı almışsa duran parça ile
  // aynı adımdan geçmiş başka bir parça geçmişini değişir, adımdaki hâller stoktakine en yakın olana kadar. Kayıtlar rota sırasıyla verilir.
  uzlastir(stok: readonly StoktaDuran[]): void {
    const yerler = stok.flatMap(({ adimlar, serbest, bekleyen, red, ...kalani }): Yer[] => {
      const grup = this.dugumler.filter((d) => adimlar.includes(d.id)), son = grup.filter((d) => d.ardil === null || !grup.includes(d.ardil));
      return son.length !== 1 ? [] : [{ dugumler: grup, son: son[0]!, hedef: [serbest, bekleyen, red], ...kalani }];
    });
    for (const yer of yerler) {
      const fazla = (h: 1 | 2): number => yer.hedef[h]! - halAdetleri(yer)[h]!;
      const serbesteSay = (h: 1 | 2, enCok: number): number => {
        const n = Math.max(0, Math.min(enCok, fazla(h)));
        yer.hedef[h]! -= n;
        yer.hedef[0]! += n;
        return n;
      };
      // Yerinden düşülmemiş parça ilerlemiştir: bekleyenin ya da reddedilmişin stokta çok görüneni odur.
      serbesteSay(2, yer.eksi - serbesteSay(1, yer.eksi));
      // Atlanan adımdan geçmiş parça stokta iki yerdedir: kararı durduğu yerde de sayıldığı yerde de işler.
      let ikiz = this.atlayan(yer, yerler);
      for (const h of [1, 2] as const) ikiz -= this.ikizle(yer.son, h, Math.min(ikiz, fazla(h)));
      const birlikte = yer.dugumler.flatMap((d) => d.duran).filter((o) => o.katman.birlikte.length > 0 && hali(o.katman) === 'serbest');
      serbesteSay(1, Math.min(toplam(birlikte), yer.tekKalitede));
      // Küsurlu adetlerde (dallı rotada oran) değişim gitgide küçülebilir; karar bunu beklemez.
      for (let i = 0; i < 10_000 && this.gecmisDegis(yer, yerler); i += 1);
    }
  }
  // Buradan düşülmeden ilerlemiş adet. Hiç ya da eksik sayılan adımın yerinden sonraki adımda sayılan kadar eksiye inilir; parça, ondan önceki adımda
  // hesaptakinden çok duran olarak kalmıştır.
  private atlayan(yer: Yer, yerler: readonly Yer[]): number {
    const fazlasi = (y: Yer): number => Math.max(0, y.net - halAdetleri(y).reduce((t, n) => t + n, 0));
    let adet = 0;
    const gec = (net: number, fazla: number): void => { adet = net < 0 ? adet - net : Math.max(0, adet - fazla); };
    for (const y of sonrakiler(yer.son).flatMap((d) => (d.ardil === null ? [] : yerler.filter((x) => x.son === d))).reverse()) {
      gec(y.atlananNet, Math.max(0, y.atlananNet));
      gec(y.net, fazlasi(y));
    }
    gec(yer.atlananNet, Math.max(0, yer.atlananNet));
    return Math.min(adet, fazlasi(yer));
  }
  // Adımdan verilen hâlde geçmiş parçaların en çok n adedi adımda da durur sayılır; bulunan adet döner.
  private ikizle(d: Dugum, h: 1 | 2, n: number): number {
    const ikizler = this.ikizler.get(d) ?? [];
    this.ikizler.set(d, ikizler);
    let kalan = n;
    for (const x of sonrakiler(d)) for (const y of [x.duran, x.kendiHurda, x.hurda]) for (const { katman, adet } of y) {
      const ic = katmanBul(katman, d), m = ic === null || hali(ic) !== HALLER[h] ? 0 : Math.min(kalan, adet * icPayi(katman, d));
      if (m <= 0) continue;
      koy(d.duran, ic!, m);
      koy(ikizler, ic!, m);
      kalan -= m;
    }
    return n - kalan;
  }
  // Adımdaki hâlleri stoktakine en çok yaklaştıran tek değişim; eşitlikte sonraki adımların hâlini de yaklaştıran, sonra hurdaya
  // çıkmamış olan, sonra alınma sırasına uyan.
  private gecmisDegis(yer: Yer, yerler: readonly Yer[]): boolean {
    const sira = this.almaSirasi(null), adaylar: { d: Dugum; kalan: Oyek | null; kalanlar: Yigin; yigin: Yigin; giden: Oyek; yuvalar: readonly number[]; m: number; olcu: number[] }[] = [];
    // d: ikisinin de geçtiği adım. kalan d'nin yığınlarındadır (yoksa null), giden d'den sonra bir yığındadır.
    const dene = (d: Dugum, kalanlar: Yigin, yigin: Yigin, dugum: Dugum | null): void => {
      const uzak = dugum === null ? undefined : yerler.find((y) => y.dugumler.includes(dugum)), kalanYeri = kalanlar === d.duran ? 1 : 0;
      for (const giden of yigin) {
        const ic = katmanBul(giden.katman, d), pay = icPayi(giden.katman, d);
        if (ic === null) continue;
        const disi = HALLER.indexOf(hali(katmanDegistir(giden.katman, d, DISARIDAN))), icHalleri = yuvaHalleri(ic), once = HALLER.indexOf(hali(giden.katman));
        const aday = (kalan: Oyek | null, yuvalar: readonly number[]): void => {
          const kendi = kalan === null ? [] : yuvaHalleri(kalan.katman);
          const sec = (a: readonly number[], b: readonly number[]): number => Math.max(...a.map((h, i) => (yuvalar.includes(i) ? b[i]! : h)));
          const fark = [0, 0, 0], uzakFark = [0, 0, 0];
          if (kalan === null) fark[Math.max(...icHalleri)]! += pay;
          else { fark[Math.max(...kendi)]! -= pay * kalanYeri; fark[sec(kendi, icHalleri)]! += pay * kalanYeri; }
          if (uzak !== undefined) {
            const f = uzak === yer ? fark : uzakFark;
            f[once]! -= 1;
            f[Math.max(disi, kalan === null ? 0 : sec(icHalleri, kendi))]! += 1;
          }
          const yakin = yaklasma(yer, fark), ileri = uzak === undefined ? { kazanc: 0, enCok: Infinity } : yaklasma(uzak, uzakFark);
          // Yerine başka işin parçası ilerlemiş sayılması, ilerideki yerin stoğuna da uymalıdır.
          if (yakin.kazanc <= 1e-9 || (kalan === null && ileri.kazanc < -1e-9)) return;
          // Stokta bekleyen az diye kararları ayrı iki parça bir sayılmaz: sayılırsa ilk karar ölçüm kararını bekleyene işlenir.
          if (kalan !== null && olcumuDaBekler(katmanDegistir(giden.katman, d, yuvaliKarisim(yuvalar, ic, kalan.katman))) + olcumuDaBekler(yuvaliKarisim(yuvalar, kalan.katman, ic)) > olcumuDaBekler(giden.katman) + olcumuDaBekler(kalan.katman)) return;
          adaylar.push({
            d, kalan, kalanlar, yigin, giden, yuvalar, m: Math.min(giden.adet, kalan === null ? Infinity : kalan.adet / pay, yakin.enCok, ileri.enCok),
            olcu: [-yakin.kazanc, -ileri.kazanc, uzak === undefined ? 1 : 0, yuvalar.length === icHalleri.length ? 0 : 1, ...(kalan === null ? [9, 0, 0, 0] : sira(kalan.katman)), ...sira(ic).map((x) => -x)],
          });
        };
        // Gelirken hurdaya çıkan adımda sayılmamıştır: yalnız girdisi değişir.
        const tek = [...icHalleri.keys()].map((i) => [i]), secenekler = yigin === d.hurda || kalanlar === d.hurda ? tek.slice(1) : tek.length > 1 ? [[...icHalleri.keys()], ...tek] : tek;
        // Adımın hurdasına başka işin parçası çıkmış sayılmışsa (kalan null, aşağıda) onun bu adımda geçişi yoktur, değişecek girdisi de olmaz.
        for (const kalan of kalanlar) if (kalan !== giden && kalan.katman !== DISARIDAN) for (const yuvalar of secenekler) aday(kalan, yuvalar);
        if (kalanYeri === 1 && yigin !== d.duran && yigin !== d.hurda) aday(null, []);
      }
    };
    for (const d of yer.dugumler) {
      for (const x of [d, ...sonrakiler(d)]) { dene(d, d.duran, x.duran, x); dene(d, d.duran, x.kendiHurda, null); dene(d, d.duran, x.hurda, null); }
      // Önceki adımda hurdaya çıkan ile buraya gelen de değişebilir.
      for (const x of oncekiler(d)) for (const y of [x.hurda, x.kendiHurda]) dene(x, y, d.duran, d);
    }
    const en = adaylar.sort((a, b) => a.olcu.reduce((f, x, i) => (f !== 0 ? f : x - b.olcu[i]!), 0) || (a.giden.katman.anahtar < b.giden.katman.anahtar ? -1 : 1))[0];
    if (en === undefined) return false;
    const { d, kalan, kalanlar, yigin, giden, yuvalar, m } = en, ic = katmanBul(giden.katman, d)!, pay = icPayi(giden.katman, d);
    const karisim = (a: Katman, b: Katman): Katman => yuvaliKarisim(yuvalar, a, b);
    const cikar = (y: Yigin, o: Oyek, n: number): void => { o.adet -= n; if (o.adet <= 1e-9) y.splice(y.indexOf(o), 1); };
    cikar(yigin, giden, m);
    if (kalan !== null) cikar(kalanlar, kalan, m * pay);
    koy(yigin, katmanDegistir(giden.katman, d, kalan === null ? DISARIDAN : karisim(ic, kalan.katman)), m);
    koy(kalanlar, kalan === null ? ic : karisim(kalan.katman, ic), m * pay);
    return true;
  }
}
