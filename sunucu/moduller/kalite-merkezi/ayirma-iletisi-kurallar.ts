import { bindeMetni, ncrKarantinaMiktari, UYGUNSUZLUK_KAPALI } from './kurallar.ts';

// 5399: açık uygunsuzluk kaydedilince stokta ne ayrıldığı; ayrılmadıysa ya da kayıttaki miktarla tutmuyorsa nedeni (saf metin). Miktarlar stok
// biriminde, binde tam sayıdır.

// parca: adımdan geçmiş parçanın adı; işlenmemişte null.
export interface AyrilanParca { parca: string | null; miktar: bigint }
export interface AyirmaLotu {
  lotNo: string; birim: string;
  // Kararı müşteri iadesinde bekleyen lottan parça ayrılmaz.
  iade: boolean;
  // Bu kaydın lottan bugüne kadar ayırdığı; simdi: bu kayıtta ayrılanlar.
  ayrilan: bigint; simdi: readonly AyrilanParca[];
  // Lotta kırmızı olmayan parça ve bunun yoldaki teslime ayrılmış bölümü; başka nedenle kırmızı olan.
  kalan: readonly AyrilanParca[]; yolda: bigint; baskaKirmizi: bigint;
}
// Lot ya da iş emri yazılı ama stokta uyan lot yok. lot_uymuyor: lot var; emrin lotu değil ya da başka malzemenin (malzeme: o malzeme).
export type EslesmemeNedeni =
  | { tur: 'lot_yok'; benzer: string | null }
  | { tur: 'lot_uymuyor'; emrinDegil: true; malzeme: string | null }
  | { tur: 'lot_uymuyor'; emrinDegil: false; malzeme: string }
  | { tur: 'emir_yok' }
  | { tur: 'emrin_lotu_yok' }
  | { tur: 'emrin_malzemesi_baska'; malzeme: string };
export interface AyirmaDurumu {
  ilk: boolean;
  lotNo: string | null; emirNo: string | null; parcaNo: string | null; miktar: unknown;
  // Lot ve iş emri bu kayıtta stokta arandı; yalnız parça no ya da miktar düzeltilince aranmaz.
  arandi: boolean;
  neden: EslesmemeNedeni | null;
  // Lot bulundu ama kayıttaki iş emri ya da parça no tanınmadı.
  emirTaninmadi: boolean; parcaTaninmadi: boolean;
  lotlar: readonly AyirmaLotu[];
  // Kaydın artık uymayan lotlardan önceden ayırdığı, bugün kırmızı duran parça.
  eskiler: readonly { lotNo: string; birim: string; ayrilan: bigint }[];
}
// Sorun yoksa bilgi, varsa uyari; ikisi birlikte dolmaz.
export type AyirmaIletisi = { bilgi: string } | { uyari: string };

type Govde = Readonly<Record<string, unknown>>;
const metin = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sayi = (m: bigint): string => bindeMetni(m).replace('.', ',');

// "5", 5 ve "5,0" aynı miktardır; okunamayan yazıldığı gibi karşılaştırılır.
const miktarAnahtari = (v: unknown): string => ncrKarantinaMiktari(v)?.toString() ?? `"${metin(v)}"`;
// Açık uygunsuzluğun ilk kaydında ve stoğu ilgilendiren alanı değişince söylenir.
export function ayirmaSoylenir(onceki: Govde | null, govde: Govde): 'ilk' | 'degisti' | null {
  if (metin(govde.durum) === UYGUNSUZLUK_KAPALI) return null;
  if (onceki === null || metin(onceki.durum) === UYGUNSUZLUK_KAPALI) return 'ilk';
  const degisti = ['lot', 'emir', 'parcaNo'].some((k) => metin(onceki[k]) !== metin(govde[k])) || miktarAnahtari(onceki.miktar) !== miktarAnahtari(govde.miktar);
  return degisti ? 'degisti' : null;
}

function nedenMetni(d: AyirmaDurumu, neden: EslesmemeNedeni): string {
  const [lot, emir, parca] = [d.lotNo ?? '', d.emirNo ?? '', d.parcaNo ?? ''];
  switch (neden.tur) {
    case 'lot_yok': return `${lot} numaralı lot stokta yok.${neden.benzer === null ? '' : ` Stokta ${neden.benzer} var, lot no'yu öyle yazın.`}`;
    case 'lot_uymuyor':
      if (neden.malzeme === null) return `${lot} lotu ${emir} iş emrinin değil. Hammadde lotunda iş emri boş bırakılır.`;
      // İş emri de değişince lot o kayıtta aranır; yalnız parça no değişince aranmaz, silip yeniden yazmak gerekir. İş emri kalırsa ara kayıt
      // emrin lotlarından ayırır, lot yazılınca ikinci kez ayrılır.
      return neden.emrinDegil ? `${lot} lotu ${emir} iş emrinin değil, ${neden.malzeme} malzemesinin. İş emrini boşaltın, parça no'ya ${neden.malzeme} yazın.`
        : `${lot} lotu ${neden.malzeme} malzemesinin, kayıtta ${parca} yazıyor. Parça no'ya ${neden.malzeme} yazıp ${emir === '' ? 'lot no\'yu silerek kaydedin, sonra lot no\'yu' : 'lot no\'yu ve iş emrini silerek kaydedin, sonra ikisini'} yeniden yazın.`;
    case 'emir_yok': return `${emir} iş emri bulunamadı.`;
    case 'emrin_lotu_yok': return `${emir} iş emrinin stokta lotu yok. Üretimdeki parça hammaddesinin lotunda durur; lot no'yu yazın.`;
    case 'emrin_malzemesi_baska': return `${emir} iş emrinin lotu ${neden.malzeme} malzemesinin, kayıtta ${parca} yazıyor. Hatalı parçanın lot no'sunu yazın.`;
  }
}

const EN_COK_LOT = 3;
const adlar = (l: readonly AyrilanParca[]): Set<string | null> => new Set(l.map((p) => p.parca));
const ayriAyri = (l: readonly AyrilanParca[]): AyrilanParca[] => [...adlar(l)].map((parca) => ({ parca, miktar: topla(l.filter((p) => p.parca === parca)) }));
// Parçanın adı yalnız lotta adımdan geçmiş parça da varsa ve hepsi bu kayıtta ayrıldıysa yazılır; önceden ayrılan ilerlemiş olabilir.
function lottanAyrilan(l: AyirmaLotu): string {
  const parcalar = ayriAyri(l.simdi), miktar = `${l.lotNo} lotundan ${sayi(l.ayrilan)} ${l.birim}`;
  if (topla(l.simdi) !== l.ayrilan || [...l.simdi, ...l.kalan].every((p) => p.parca === null)) return miktar;
  const adi = (p: AyrilanParca): string => p.parca ?? 'işlenmemiş';
  return `${miktar} (${parcalar.length === 1 ? adi(parcalar[0]!) : parcalar.map((p) => `${sayi(p.miktar)} ${adi(p)}`).join(', ')})`;
}
function ayrilanlar(lotlar: readonly AyirmaLotu[], birim: string | null): string {
  if (lotlar.length <= EN_COK_LOT) return lotlar.map(lottanAyrilan).join(', ');
  if (birim !== null) return `${lotlar.length} lottan ${sayi(lotlar.reduce((t, l) => t + l.ayrilan, 0n))} ${birim}`;
  return `${lotlar.slice(0, EN_COK_LOT).map(lottanAyrilan).join(', ')} ve ${lotlar.length - EN_COK_LOT} lottan daha`;
}

export function ayirmaIletisi(d: AyirmaDurumu): AyirmaIletisi | null {
  const cumleler: string[] = [];
  let sorun = false;
  const bilgi = (cumle: string): void => { cumleler.push(cumle); };
  const uyar = (cumle: string): void => { cumleler.push(cumle); sorun = true; };

  const olagan = d.lotlar.filter((l) => !l.iade), ayiran = olagan.filter((l) => l.ayrilan > 0n);
  const birim = new Set(olagan.map((l) => l.birim)).size === 1 ? olagan[0]!.birim : null;
  const adet = (m: bigint): string => (birim === null ? sayi(m) : `${sayi(m)} ${birim}`);
  const kalan = topla(olagan.flatMap((l) => l.kalan)), yolda = olagan.reduce((t, l) => t + l.yolda, 0n), kirmizi = olagan.reduce((t, l) => t + l.baskaKirmizi, 0n);
  const tekLot = olagan.length === 1;
  const nerede = (tek: string, cok: string): string => (tekLot ? `${olagan[0]!.lotNo} ${tek}` : `${olagan.length} ${cok}`);

  const ayrilmadi = `Stoktan ${d.eskiler.length === 0 ? 'hiçbir' : 'yeni'} parça ayrılmadı`;
  if (d.lotNo === null && d.emirNo === null) { if (d.ilk) bilgi('Lot ve iş emri boş, stoktan parça ayrılmadı.'); }
  else if (d.neden !== null) uyar(`${ayrilmadi}: ${nedenMetni(d, d.neden)}`);
  else if (olagan.length > 0 && ayiran.length === 0) {
    if (kalan > 0n) uyar(`${ayrilmadi}: lot yeniden aranmadı. ${d.lotNo === null ? 'İş emrini' : d.emirNo === null ? 'Lot no\'yu' : 'Lot no\'yu ve iş emrini'} silip kaydedin, sonra yeniden yazın.`);
    else if (yolda > 0n) uyar(`${ayrilmadi}: ${adet(yolda)} yolda. Teslim alınınca ayrı uygunsuzluk açın.`);
    else if (kirmizi > 0n) bilgi(`${nerede('lotundaki', 'lottaki')} ${adet(kirmizi)} zaten kırmızı.`);
    else bilgi(`${nerede('lotunda', 'lotta')} stokta parça kalmamış (sevk edilmiş ya da kullanılmış).`);
  } else if (ayiran.length > 0) {
    bilgi(`Stokta bu kayıtla ayrılan: ${ayrilanlar(ayiran, birim)}.`);
    const yazan = metin(d.miktar).replace('.', ','), istenen = ncrKarantinaMiktari(d.miktar), ayrilan = ayiran.reduce((t, l) => t + l.ayrilan, 0n);
    const eksik = istenen === null || birim === null ? 0n : istenen - ayrilan;
    const lotta = tekLot ? 'lotta' : 'lotlarda', hepsi = `${yolda > 0n ? `${lotta} duranın` : tekLot ? 'lotun' : 'lotların'} hepsi ayrıldı`;
    if (yazan === '') {
      if (d.arandi) bilgi(`Miktar boş, ${hepsi}.`);
      else if (kalan > 0n) uyar(`Miktar boş ama ${lotta} kalan ${adet(kalan)} ayrılmadı; onlar için ayrı uygunsuzluk açın.`);
    } else if (istenen === null) uyar(d.arandi ? `Kayıtta ${yazan} yazıyor, ${hepsi}.` : `Kayıtta ${yazan} yazıyor; ayrılan parça yalnız kapanışta bırakılır.`);
    else if (eksik < 0n) uyar(`Kayıtta ${adet(istenen)} yazıyor; fazlası kapanışta bırakılır.`);
    else if (eksik > 0n) {
      uyar(`Kayıtta ${adet(istenen)} yazıyor.`);
      if (kalan > 0n) uyar(`Kalan ${adet(enAz(eksik, kalan))} için ayrı uygunsuzluk açın.`);
      const lottaki = tekLot ? 'Lotta' : 'Lotlarda', baskaYok = kalan === 0n && yolda === 0n;
      if (kirmizi > 0n) bilgi(`${lottaki} ${adet(kirmizi)} zaten kırmızıydı${baskaYok && kirmizi < eksik ? ', başka parça yok' : ''}.`);
      else if (baskaYok) bilgi(`${lottaki} başka parça yok.`);
    }
    if (yolda > 0n && (istenen === null || eksik > 0n)) uyar(`${adet(yolda)} yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.`);
    if (d.arandi && ayiran.some((l) => topla(l.kalan) > 0n && adlar([...l.simdi, ...l.kalan]).size > 1)) uyar('Lotta başka adımın parçası da var; ayrılanın hatalı olan olduğuna bakın.');
  }
  for (const l of d.lotlar.filter((x) => x.iade)) bilgi(`${l.lotNo} lotu müşteri iadesi, kararı Giriş kontrolde verilir.`);
  if (d.emirTaninmadi) uyar(`${d.emirNo ?? ''} iş emri bulunamadı.`);
  if (d.parcaTaninmadi) uyar(`${d.parcaNo ?? ''} parça no'su Malzemeler'de yok, lotun hepsine bakıldı.`);
  for (const e of d.eskiler) uyar(`${e.lotNo} lotundan önce ayrılan ${sayi(e.ayrilan)} ${e.birim} kırmızı kaldı, kapanışta sorulur.`);

  if (cumleler.length === 0) return null;
  return sorun ? { uyari: cumleler.join(' ') } : { bilgi: cumleler.join(' ') };
}
