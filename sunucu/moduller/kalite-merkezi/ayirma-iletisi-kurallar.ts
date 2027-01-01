import { ayirmaAlaniDegisti, bindeMetni, ncrKarantinaMiktari, UYGUNSUZLUK_KAPALI } from './kurallar.ts';

// 5399: açık uygunsuzluk kaydedilince stokta ne ayrıldığı; ayrılmadıysa ya da kayıttaki miktarla tutmuyorsa nedeni (saf metin). Miktarlar stok
// biriminde, binde tam sayıdır.

// parca: adımdan geçmiş parçanın adı; işlenmemişte null.
export interface AyrilanParca { parca: string | null; miktar: bigint }
export interface AyirmaLotu {
  lotNo: string; birim: string;
  // Kararı müşteri iadesinde bekleyen lottan parça ayrılmaz.
  iade: boolean;
  // Ayrılmış hatalı parçanın lotu: kararı hatalı parça kaydındadır, uygunsuzlukla ayrılmaz.
  hatali: boolean;
  // Lotta yalnız emrin payına bakıldı (üretimdeki parça); lotun gerisi kaydın değildir.
  uretimde: boolean;
  // Bu kaydın lottan bugüne kadar ayırdığı; simdi: bu kayıtta ayrılanlar.
  ayrilan: bigint; simdi: readonly AyrilanParca[];
  // Lotta kırmızı olmayan parça ve bunun yoldaki teslime ayrılmış bölümü. sayilan: zaten kırmızıyken bu kayda sayılan; baskaKirmizi: sayılmayanı (5385).
  kalan: readonly AyrilanParca[]; yolda: bigint; sayilan: bigint; baskaKirmizi: bigint;
}
// Lot ya da iş emri yazılı ama stokta uyan lot yok. lot_uymuyor: lot var; emrin lotu değil ya da başka malzemenin (malzeme: o malzeme).
export type EslesmemeNedeni =
  | { tur: 'lot_yok'; benzer: string | null }
  | { tur: 'lot_uymuyor'; emrinDegil: true; malzeme: string | null }
  | { tur: 'lot_uymuyor'; emrinDegil: false; malzeme: string }
  | { tur: 'emir_yok' }
  | { tur: 'miktar_bos' }
  | { tur: 'emrin_lotu_yok' }
  | { tur: 'emrin_malzemesi_baska'; malzeme: string };
export interface AyirmaDurumu {
  ilk: boolean;
  lotNo: string | null; emirNo: string | null; parcaNo: string | null; miktar: unknown;
  neden: EslesmemeNedeni | null;
  // Miktarı boş kaydın ayırmadığı, üretimdeki parça.
  uretimde: { miktar: bigint; birim: string } | null;
  // Lot bulundu ama kayıttaki iş emri ya da parça no tanınmadı.
  emirTaninmadi: boolean; parcaTaninmadi: boolean;
  lotlar: readonly AyirmaLotu[];
  // Kaydın artık uymayan lotlardan önceden ayırdığı, bugün kırmızı duran parça.
  eskiler: readonly { lotNo: string; birim: string; ayrilan: bigint }[];
  // 5629: bu kayıtta ayrılanlardan üst işin yanında duranlar, söylenecek cümleyle.
  ustIstekiler?: readonly string[];
  // 5838: lotlardan yapılmış, uygunsuzluğu açılmamış ürün, iş iş.
  yapilanlar?: readonly YapilanUrunSozu[];
  // 5838: lottan taşınmadan sayılıp üst işin ara operasyonunda duran; bu kayıtla ayrılmaz.
  aradakiler?: readonly AradakiSozu[];
}
export interface AradakiSozu { emirNo: string; miktar: bigint; birim: string; enCok: boolean }
// stokta: kullanılabilir duran; cikmis: sevk edilmiş ya da başka yerde kullanılmış. enCok: ürün başka lottan da yapılmış.
export interface YapilanUrunSozu { emirNo: string; adet: number; enCok: boolean; stokta: number; cikmis: number; lotlar: readonly string[]; baskaIste: boolean }
// Sorun yoksa bilgi, varsa uyari; ikisi birlikte dolmaz.
export type AyirmaIletisi = { bilgi: string } | { uyari: string };

type Govde = Readonly<Record<string, unknown>>;
const metin = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sayi = (m: bigint): string => bindeMetni(m).replace('.', ',');

// Açık uygunsuzluğun ilk kaydında ve stoğu ilgilendiren alanı değişince söylenir.
export function ayirmaSoylenir(onceki: Govde | null, govde: Govde): 'ilk' | 'degisti' | null {
  if (metin(govde.durum) === UYGUNSUZLUK_KAPALI) return null;
  if (onceki === null || metin(onceki.durum) === UYGUNSUZLUK_KAPALI) return 'ilk';
  return ayirmaAlaniDegisti(onceki, govde) ? 'degisti' : null;
}

function nedenMetni(d: AyirmaDurumu, neden: EslesmemeNedeni): string {
  const [lot, emir, parca] = [d.lotNo ?? '', d.emirNo ?? '', d.parcaNo ?? ''];
  switch (neden.tur) {
    case 'lot_yok': return `${lot} numaralı lot stokta yok.${neden.benzer === null ? '' : ` Stokta ${neden.benzer} var, lot no'yu öyle yazın.`}`;
    case 'lot_uymuyor':
      if (neden.malzeme === null) return `${lot} lotu ${emir} iş emrinin değil. Hammadde lotunda iş emri boş bırakılır.`;
      return neden.emrinDegil ? `${lot} lotu ${emir} iş emrinin değil, ${neden.malzeme} malzemesinin. İş emrini boşaltın, parça no'ya ${neden.malzeme} yazın.`
        : `${lot} lotu ${neden.malzeme} malzemesinin, kayıtta ${parca} yazıyor. Parça no'ya ${neden.malzeme} yazın.`;
    case 'miktar_bos': return `üretimde ${sayi(d.uretimde?.miktar ?? 0n)} ${d.uretimde?.birim ?? ''} var ama miktar boş. Etkilenen miktarı yazın, hangileri olduğu sorulur.`;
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

// 5504: yazılı lottan doğmuş lotlar varken kaydın parçası da kalanı da olmayan lot söylenmez. Hiçbirinde yoksa yazılı lot kalır.
export function bosDoganlarsiz(lotlar: readonly AyirmaLotu[], dogmus: readonly boolean[]): AyirmaLotu[] {
  if (!dogmus.includes(true)) return [...lotlar];
  const dolu = lotlar.filter((l) => l.iade || l.hatali || l.kalan.length > 0 || l.ayrilan + l.yolda + l.sayilan + l.baskaKirmizi > 0n), yazili = lotlar.filter((_, i) => dogmus[i] !== true);
  return dolu.length > 0 ? dolu : yazili.length > 0 ? yazili : [...lotlar];
}

// Taşınmadan sayılmış parça lotta duruyor görünür ama üst iştedir. Önce kırmızı olmayandan düşülür: kırmızıya alınan, gerçekten duran olabilir.
export function yerindeOlanlar(l: AyirmaLotu, yok: bigint): AyirmaLotu {
  let acik = yok;
  const dus = (m: bigint): bigint => { const d = enAz(m, acik); acik -= d; return m - d; };
  const kalan = l.kalan.map((k) => (k.parca === null ? { ...k, miktar: dus(k.miktar) } : k)).filter((k) => k.miktar > 0n);
  const baskaKirmizi = dus(l.baskaKirmizi), sayilan = dus(l.sayilan);
  return { ...l, kalan, baskaKirmizi, sayilan, ayrilan: dus(l.ayrilan) };
}

const EN_COK_IS = 3;
function urunSozu(u: YapilanUrunSozu): string {
  const ek = [u.lotlar.slice(0, EN_COK_LOT).join(', '), ...(u.cikmis === 0 ? [] : u.stokta === 0 ? ['hepsi stoktan çıkmış'] : [`stokta ${u.stokta}, çıkmış ${u.cikmis}`]), ...(u.baskaIste ? ['bu ürün de başka işte kullanılmış'] : [])].filter((x) => x !== '');
  return `${u.emirNo} işinde ${u.enCok ? 'en çok ' : ''}${u.adet} ürün${ek.length === 0 ? '' : ` (${ek.join('; ')})`}`;
}
// Ürün kendiliğinden kırmızı olmaz: hangi ürünün kusurlu olduğu bilinmeyebilir, karar kişinindir.
export function yapilanUrunCumlesi(urunler: readonly YapilanUrunSozu[], tekLot: boolean): string | null {
  if (urunler.length === 0) return null;
  const ilk = [...urunler].sort((a, b) => b.adet - a.adet).slice(0, EN_COK_IS).map(urunSozu).join(', ');
  const toplam = urunler.length <= EN_COK_IS ? ilk : `${urunler.length} işte toplam ${urunler.some((u) => u.enCok) ? 'en çok ' : ''}${urunler.reduce((t, u) => t + u.adet, 0)} ürün: ${ilk} ve ötekiler`;
  return `${tekLot ? 'Bu lottan' : 'Bu lotlardan'} yapılmış ürün var: ${toplam}. Uygunsuzluğu ürünün lotuna da açın.`;
}

export function ayirmaIletisi(d: AyirmaDurumu): AyirmaIletisi | null {
  const cumleler: string[] = [];
  let sorun = false;
  const bilgi = (cumle: string): void => { cumleler.push(cumle); };
  const uyar = (cumle: string): void => { cumleler.push(cumle); sorun = true; };

  const olagan = d.lotlar.filter((l) => !l.iade && !l.hatali), ayiran = olagan.filter((l) => l.ayrilan > 0n);
  const ayrilan = ayiran.reduce((t, l) => t + l.ayrilan, 0n), sayilan = olagan.reduce((t, l) => t + l.sayilan, 0n);
  const birim = new Set(olagan.map((l) => l.birim)).size === 1 ? olagan[0]!.birim : null;
  const adet = (m: bigint): string => (birim === null ? sayi(m) : `${sayi(m)} ${birim}`);
  const kalan = topla(olagan.flatMap((l) => l.kalan)), yolda = olagan.reduce((t, l) => t + l.yolda, 0n), kirmizi = olagan.reduce((t, l) => t + l.baskaKirmizi, 0n);
  const tekLot = olagan.length === 1;
  const nerede = (tek: string, cok: string): string => (tekLot ? `${olagan[0]!.lotNo} ${tek}` : `${olagan.length} ${cok}`);

  const istenen = ncrKarantinaMiktari(d.miktar), yoldaKaldi = `${adet(yolda)} yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.`;
  const aradakiler = d.aradakiler ?? [];
  const ayrilmadi = `Stoktan ${d.eskiler.length === 0 ? 'hiçbir' : 'yeni'} parça ayrılmadı`;
  if (d.lotNo === null && d.emirNo === null) { if (d.ilk) bilgi('Lot ve iş emri boş, stoktan parça ayrılmadı.'); }
  else if (d.neden !== null) uyar(`${ayrilmadi}: ${nedenMetni(d, d.neden)}`);
  else if (olagan.length > 0 && ayrilan + sayilan === 0n) {
    if (istenen === 0n) uyar(`Miktar 0, parça ayrılmadı; kayıt açıkken ${tekLot ? 'lot' : 'lotlar'} sevk edilmez.`);
    else if (kalan + kirmizi > 0n) {
      uyar(`${ayrilmadi}: ${tekLot ? 'lottan' : 'lotlardan'} parça seçilmedi.`);
      if (yolda > 0n) uyar(yoldaKaldi);
    } else if (yolda > 0n) uyar(`${ayrilmadi}: ${adet(yolda)} yolda. Teslim alınınca ayrı uygunsuzluk açın.`);
    else if (aradakiler.length > 0) uyar(`${ayrilmadi}.`);
    else bilgi(`${nerede('lotunda', 'lotta')} stokta parça kalmamış (sevk edilmiş ya da kullanılmış).`);
  } else if (olagan.length > 0) {
    if (ayrilan > 0n) bilgi(`Stokta bu kayıtla ayrılan: ${ayrilanlar(ayiran, birim)}.`);
    if (sayilan > 0n) bilgi(`${ayrilan > 0n ? '' : `${nerede('lotundaki', 'lottaki')} `}${adet(sayilan)} zaten kırmızıydı, bu kayda sayıldı${ayrilan > 0n ? '' : '; stok değişmedi'}.`);
    const eksik = istenen === null || birim === null ? 0n : istenen - ayrilan - sayilan;
    const lotta = tekLot ? 'lotta' : 'lotlarda', hepsi = `${yolda > 0n || aradakiler.length > 0 ? `${lotta} duranın` : tekLot ? 'lotun' : 'lotların'} hepsi ayrıldı`;
    if (istenen === null) {
      if (kalan > 0n) uyar(`Miktar boş ama ${lotta} kalan ${adet(kalan)} ayrılmadı; onlar için ayrı uygunsuzluk açın.`);
      else if (ayrilan > 0n) bilgi(`Miktar boş, ${hepsi}.`);
    } else if (eksik < 0n) {
      // Kapanış sayılanı sormaz: "Hurda" ile kapanınca hepsi kırmızı kalır. Hangisinin etkilenmediği bilinmediğinden sayılan kendiliğinden azalmaz.
      uyar(sayilan === 0n ? `Kayıtta ${adet(istenen)} yazıyor; fazlası kapanışta bırakılır.`
        : `Kayıtta ${adet(istenen)} yazıyor, ayrılan ve sayılan ${adet(ayrilan + sayilan)}. Sayılanı değiştirmek için kapatmadan önce ${[d.lotNo === null ? '' : 'lot no', d.emirNo === null ? '' : 'iş emri'].filter((x) => x !== '').join(' ile ')} alanını boşaltıp kaydedin, sonra yeniden yazın.`);
    } else if (eksik > 0n) {
      uyar(`Kayıtta ${adet(istenen)} yazıyor.`);
      const lottaki = tekLot ? 'Lotta' : 'Lotlarda';
      if (kalan + kirmizi > 0n) uyar(`${adet(enAz(eksik, kalan + kirmizi))} ayrılmadı; ${lotta} başka hatalı parça varsa ayrı uygunsuzluk açın.`);
      else if (yolda === 0n) bilgi(olagan.every((l) => l.uretimde) ? 'Üretimde başka parçası yok.' : `${lottaki} başka parça yok.`);
    }
    if (yolda > 0n && (istenen === null || eksik > 0n)) uyar(yoldaKaldi);
  }
  for (const l of d.lotlar.filter((x) => x.iade)) bilgi(`${l.lotNo} lotu müşteri iadesi, kararı Giriş kontrolde verilir.`);
  for (const l of d.lotlar.filter((x) => x.hatali)) bilgi(`${l.lotNo} lotu ayrılmış hatalı parça, bu kayıtla ayrılmadı; kararı Hatalı parçalar'da verilir.`);
  if (d.uretimde !== null && d.neden === null) uyar(`Üretimdeki ${sayi(d.uretimde.miktar)} ${d.uretimde.birim} ayrılmadı; ayrılması için etkilenen miktarı yazın.`);
  if (d.emirTaninmadi) uyar(`${d.emirNo ?? ''} iş emri bulunamadı.`);
  if (d.parcaTaninmadi) uyar(`${d.parcaNo ?? ''} parça no'su Malzemeler'de yok, lotun hepsine bakıldı.`);
  for (const e of d.eskiler) uyar(`${e.lotNo} lotundan önce ayrılan ${sayi(e.ayrilan)} ${e.birim} kırmızı kaldı, kapanışta sorulur.`);
  for (const cumle of d.ustIstekiler ?? []) uyar(cumle);
  for (const a of aradakiler) uyar(`${a.emirNo} işinde ara operasyonda duran ${a.enCok ? 'en çok ' : ''}${sayi(a.miktar)} ${a.birim} ayrılmadı; sayıma devam etmeden o parçalara bakın.`);
  const yapilan = yapilanUrunCumlesi(d.yapilanlar ?? [], d.lotlar.length <= 1);
  if (yapilan !== null) uyar(yapilan);

  if (cumleler.length === 0) return null;
  return sorun ? { uyari: cumleler.join(' ') } : { bilgi: cumleler.join(' ') };
}
