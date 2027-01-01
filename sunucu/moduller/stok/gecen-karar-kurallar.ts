// 5401: bir adımın kararı, sonraki adımlara geçmiş parça da içinde olmak üzere, hangi hâlde (malzeme ve adım statüsü) kaç adede işlenir (saf).
// Parçanın hangi kararı beklediğini sayım hesabı (uretim-emirleri), yerini ve kalitesini stok bilir. Buraya uzlaştırılmış gelirler; aralarında
// kalan fark (elle değişen kalite, sevk, eski giriş) burada karara bağlanır.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { KalanKarar, SayilanParca, StoktaDuran } from '../uretim-emirleri/disari.ts';
import { binde, type GelenOrani } from './kurallar.ts';
import { ILK_PARCA_RETI, KALITE_KARARI, KARARINI_BEKLER, SARTLI_KABUL_EDILDI } from './red-paylari-kurallar.ts';

// Tek kalitede yazılan eski ürün girişinden ayırt edilsin diye, önceki adımın kararını bekleyen ayrı girişin açıklamasının sonu.
export const ONCEKI_KARARI_BEKLER = ' · önceki adımın kararını bekler';
// Yan malzemesi bekler olduğu için bekler giren ürün: adımların kararı onu serbest bırakmaz.
export const MALZEMENIN_KARARINI_BEKLER = ' · malzemenin kararını bekler';
// Alt iş saymadan alınmış alt parça, alt iş onu kararını bekler diye sayınca (5843).
export const ALT_IS_SONRA_SAYDI = ` · alt iş sonra saydı${MALZEMENIN_KARARINI_BEKLER}`;
// Lotsuz eksiden, reddedilmiş alt parçanın yerine alınmış parça (5830): eksinin satırı serbesttir, reddi yalnız bu söyler.
export const MALZEMESI_REDDEDILMIS = ' · malzemesi reddedilmiş';
// Lotsuz eksiden alınan parçanın kalitesini açıklaması söyler; sarfın bölünüp yeniden yazılan kalanı onu taşır. Eksi kapanışı kendi işaretini sona yazar.
export const alinaninEki = (aciklama: string | null): string => [ALT_IS_SONRA_SAYDI, MALZEMENIN_KARARINI_BEKLER, MALZEMESI_REDDEDILMIS].find((ek) => aciklama?.includes(ek) === true) ?? '';
// Karar bekler giren ürünün önceki operasyonda şartlı kabul edilmiş kadarı: onay onu serbest değil şartlı bırakır (5538).
export const SARTLI_GELDI = ' · şartlı kabul edilmiş';
// Rette, hiçbir kararı beklemediği hâlde bekler duran parçanın serbest bırakılması. "Kalite kararı: ret" ile başlamaz: işlenmiş ret sayılmasın.
export const BEKLEMEYEN_PARCA = 'Kalite kararı: beklemeyen parça serbest';
// Reddedilenin o mu, başka yerde duran mı olduğu sayımlardan bilinmeyen parçanın kırmızıya alınması. Fazladan kırmızıdır, işlenmiş ret sayılmaz.
export const KUSKULU_PARCA = `${ILK_PARCA_RETI} · hangi parça olduğu bilinmiyor`;
// Sayımı azaltılınca dönen parça, kararını sonraki adımdayken almışsa bugünkü kararına çevrilir. Bu ret daha önce işlenmiştir, ikinci kez sayılmaz.
export const DONEN_PARCA_RETI = `${ILK_PARCA_RETI} · geri dönen parça`;
export const DONEN_PARCA_ONAYI = `${KALITE_KARARI}: onay · geri dönen parça`;
export const DONEN_PARCA_BEKLER = 'Geri dönen parça kararını bekler';

// Hesabın bir hâlde gördüğü. birlikte: sağlamdır ama birlikte sayıldığı parça karar bekler.
export interface HesaptakiParca { kart: number | null; hal: 'serbest' | 'bekleyen' | 'red'; adet: number; birlikte: boolean }
// İşin o hâlde stokta bulunan payı, adetle. yolda: serbestinden yola çıkmış. uygunsuzlukta: serbestken uygunsuzluğa alınmış; bekleyenken alınmış
// olan bekleyendedir. giriste: fasondan bu hâlde dönmüş, giriş kontrolünü bekleyen. acik: teslim alınmadan sayıldığı için eksiye yazılmış.
// tekKalitede: önceki adımın kararı beklenirken sağlamı da bekler yazılmış sayımlar (eski ürün girişi). net: işin hareketlerine göre burada,
// atlananNet: buradan sonraki sayılmayan adımlarda (fason, kontrol) kalan; sıfırın altına inebilir. yersizRed: kırmızının, elle alınıp kendi partisi
// onaylanmış kadarı; hesap onu sağlam bilir, başka partinin reddi yerine geçmez (5635). Eksi: reddedilmişken kabul
// edilmiş serbest; hesap onu yazılmış ret bilir (5684).
export interface StoktakiPay {
  bekleyen: number; serbest: number; yolda: number; uygunsuzlukta: number; giriste: number; red: number; acik: number; tekKalitede: number;
  net: number; atlananNet: number; yersizRed?: number;
}
// malzemesiBekleyen: karardan sonraki adımlarda, kararını bekleyen malzemeyle (yan malzeme, üst emrin parçası) yapılmış olabilecek adet.
// ilerideBekleyen: buradan ileri geçmiş, karardan sonra da buradaki kararını bekleyen (yan yana sayan partilerde birinin kullandığı öteki parça).
export interface HalHesabi { once: readonly HesaptakiParca[]; sonra: readonly HesaptakiParca[]; stok: StoktakiPay; malzemesiBekleyen: number; ilerideBekleyen: number }
export interface HalKarari {
  // Karara bağlanacak bekleyen, kart kart; hangi kartın olduğu bilinmeyen null.
  kararlar: { kart: number | null; adet: number }[];
  // Hiçbir kararı beklemediği hâlde stokta bekler duran: birlikte sayılmış sağlam ve eksiye yazılmış olanın yerinde görünen karşılığı.
  serbeste: number;
  // Rette, serbest duran: kırmızıya alınacak, yolda olduğundan alınamayan, uygunsuzlukta duran.
  serbestten: number; yolda: number; uygunsuzlukta: number;
  // Bekler duran, reddedilmiş olabilecek: kararı ne olursa olsun kırmızıya alınacak.
  kuskulu: number;
  // Onaylandığı hâlde malzemesinin kararı da beklendiği için bekler kalan.
  malzemesiniBekler: number;
}

const arti = (n: number): number => Math.max(0, n);
export const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = (l: readonly HesaptakiParca[], uyar: (p: HesaptakiParca) => boolean): number => l.reduce((t, p) => t + (uyar(p) ? p.adet : 0), 0);
const bekleyeni = (l: readonly HesaptakiParca[]): number => topla(l, (p) => p.hal === 'bekleyen');
const birliktesi = (l: readonly HesaptakiParca[]): number => topla(l, (p) => p.hal === 'serbest' && p.birlikte);
const serbesti = (s: StoktakiPay): number => s.serbest + s.yolda + s.uygunsuzlukta + s.giriste - s.acik + (s.yersizRed ?? 0);
const reddi = (s: StoktakiPay): number => s.red - (s.yersizRed ?? 0);

// Hesabın uzlaştırılacağı adetler.
export const stoktaDuran = (s: StoktakiPay): Omit<StoktaDuran, 'adimlar'> =>
  ({ serbest: serbesti(s), bekleyen: s.bekleyen, red: reddi(s), eksi: arti(-serbesti(s)), tekKalitede: s.tekKalitede, net: s.net, atlananNet: s.atlananNet });

function kartlarina({ once, sonra }: HalHesabi, adet: number): HalKarari['kararlar'] {
  const kartlar = new Map<number | null, number>();
  for (const [l, yon] of [[once, 1], [sonra, -1]] as const) for (const p of l) if (p.hal === 'bekleyen') kartlar.set(p.kart, (kartlar.get(p.kart) ?? 0) + yon * p.adet);
  let kalan = adet;
  const sonuc = [...kartlar].flatMap(([kart, n]) => {
    const pay = Math.min(arti(n), kalan);
    kalan -= pay;
    return pay > 0 ? [{ kart, adet: pay }] : [];
  });
  return kalan > 0 ? [...sonuc, { kart: null, adet: kalan }] : sonuc;
}

// Haller rota sırasıyla gelir. birebir: bütün adımlarda bir adede bir parça girer; yoksa bir hâlin adedi ötekinin adedi değildir. kalanKarar: işin
// beklenen başka kararı; kararını bekleyen malzemeyle yapılan ya da kolla gelen parça da bekliyor olabilirse bilinmiyor. bulunamayan: kararı verilen ama
// stokta hiçbir hâlde bulunmayan.
export function kararDagilimi(haller: readonly HalHesabi[], { ret, birebir, kalanKarar }: { ret: boolean; birebir: boolean; kalanKarar: KalanKarar }): { haller: HalKarari[]; bulunamayan: number } {
  const planlar = haller.map((h) => {
    const { once, sonra, stok, malzemesiBekleyen } = h, kalan = bekleyeni(sonra), artan = bekleyeni(once) - kalan, fazla = arti(stok.bekleyen - bekleyeni(once));
    const karsilik = Math.min(stoktaDuran(stok).eksi, fazla), birlikte = Math.min(birliktesi(once), stok.tekKalitede, fazla - karsilik), cozulen = arti(birlikte - birliktesi(sonra));
    // Eksinin karşılığı, ilerlemiş parçanın kararı verilince serbest kalır: önce bırakılsa öteki parti onu sağlam diye sayar.
    const bekler = Math.min(karsilik, h.ilerideBekleyen);
    // Öteki kararları bekleyenden artan.
    const bos = arti(stok.bekleyen - kalan - bekler - (birlikte - cozulen)), bulunan = Math.min(artan, bos), beklemeyen = Math.min(cozulen + karsilik - bekler, bos - bulunan);
    // Malzemesinin kararını bekleyenlerden de artan: yalnız bu kadarı serbest kalabilir.
    const birakilir = arti(bos - (ret ? bulunan : 0) - malzemesiBekleyen), karara = ret ? bulunan : Math.min(bulunan, birakilir), serbeste = Math.min(beklemeyen, birakilir - (ret ? 0 : karara));
    // artik: hesaba göre burada kararı verilecek de bekleyecek de olmayan. olabilir: onun reddedilmiş olanı (ara adımın sayımı sonradan azaltılmışsa);
    // hesabın görmediği bir kararı bekliyor olabilirse bekler kalır, yoksa kırmızıya alınır.
    const redde = topla(once, (p) => p.hal === 'red'), artik = arti(bos - bulunan - beklemeyen), olabilir = Math.min(artik, arti(redde - reddi(stok)));
    return {
      h, karara, serbeste, kuskulu: kalanKarar === 'bilinmiyor' ? 0 : olabilir, malzemesiniBekler: bulunan - karara, redde, eksik: artan - bulunan,
      sahipsiz: Math.min(artik - olabilir, ret ? Infinity : birakilir - karara - serbeste),
      fazlaRed: arti(reddi(stok) - redde), fazlaSerbest: arti(serbesti(stok) - topla(once, (p) => p.hal === 'serbest') + birlikte),
    };
  });
  const sahipsizdenAl = (p: (typeof planlar)[number], enCok: number): number => {
    const n = Math.min(p.sahipsiz, enCok);
    p.karara += n;
    p.sahipsiz -= n;
    return n;
  };
  for (const p of planlar) p.eksik -= sahipsizdenAl(p, p.eksik);
  let aranan = planlar.reduce((t, p) => t + p.eksik, 0);
  if (birebir) for (const p of planlar) aranan -= sahipsizdenAl(p, aranan);
  // Bekleyenin hesaptaki karşılığı ara adım sonradan sayılınca, sayım ya da hurda azaltılınca, parça seçilerek taşınınca kayabilir; son kararda onu
  // çözecek başka karar kalmaz. Reddedilen başka yerde bulunduysa aslında bu olabilir: o kadarı serbest bırakılmaz. Eski girişin sağlamı reddedilmiş sayılmaz.
  if (kalanKarar === 'yok') for (const p of planlar) {
    const olabilir = Math.min(arti(p.sahipsiz - arti(p.h.stok.tekKalitede - p.karara - p.serbeste)), planlar.reduce((t, q) => t + (q === p ? 0 : q.redde + (ret ? q.karara : 0)), 0));
    p.serbeste += p.sahipsiz - olabilir;
    p.kuskulu += olabilir;
  }
  const sonuc = planlar.map((p): HalKarari => {
    const { stok } = p.h, kararlar = kartlarina(p.h, p.karara);
    let eksik = Math.min(p.eksik, aranan);
    // Bir karar daha önce kırmızıya almışsa bulunmuştur; onayda serbest duran da öyle.
    const bulunan = Math.min(eksik, p.fazlaRed + (ret ? 0 : p.fazlaSerbest));
    eksik = ret ? Math.min(eksik - bulunan, p.fazlaSerbest) : 0;
    const serbestten = Math.min(eksik, arti(stok.serbest - stok.acik)), yolda = Math.min(eksik - serbestten, stok.yolda), uygunsuzlukta = Math.min(eksik - serbestten - yolda, stok.uygunsuzlukta);
    aranan -= bulunan + serbestten + yolda + uygunsuzlukta;
    return { kararlar, serbeste: p.serbeste, serbestten, yolda, uygunsuzlukta, kuskulu: p.kuskulu, malzemesiniBekler: p.malzemesiniBekler };
  });
  return { haller: sonuc, bulunamayan: aranan };
}

// Karar verene gösterilen satırlar. Dallı rotada küsurlu çıkan adet bütün parçaya yuvarlanır.
const kisiyeAdet = (n: number): string => `${String(Math.max(1, Math.round(n)))} adet`;
const varsa = (n: number, ileti: (adet: string) => string): string[] => (n > 0 ? [ileti(kisiyeAdet(n))] : []);
export const ilerideRedIletisi = (adet: number): string[] => varsa(adet, (n) => `${n} sonraki adıma geçmişti; orada kırmızıya alındı.`);
export const serbesttenRedIletileri = (g: Pick<HalKarari, 'serbestten' | 'yolda' | 'uygunsuzlukta'> & { urun: boolean; teslimler: readonly string[] }): string[] => [
  ...varsa(g.serbestten, (n) => `${n} serbest ${g.urun ? 'üründen' : 'parçadan'} kırmızıya alındı.`),
  ...varsa(g.yolda, (n) => `${n} yolda (${g.teslimler.join(', ')}); reddedildi, teslimi durdurun.`),
  ...varsa(g.uygunsuzlukta, (n) => `${n} uygunsuzlukta duruyor; reddedildi, uygunsuzluğu kapatırken serbest bırakmayın.`),
];
export const kuskuluIletisi = (adet: number, urun: boolean): string[] =>
  varsa(adet, (n) => `${n} ${urun ? 'ürün' : 'parça'} daha kırmızıya alındı: reddedilen o olabilir, sayımlardan bilinmiyor. Sağlamsa sayımını azaltıp yeniden girin.`);
export const malzemesiniBeklerIletisi = (adet: number, urun: boolean): string[] =>
  varsa(adet, (n) => `${n} ${urun ? 'ürün' : 'parça'} serbest kalmadı: malzemesi karar beklerken sayılmış. Malzeme kabul edilince sayımını azaltıp yeniden girin; kabul yazılamıyorsa ürünün lotuna uygunsuzluk açın.`);
export const reddiBulunamayanIletisi = (adet: number): string[] =>
  varsa(adet, (n) => `${n} stokta bulunamadı: sevk edilmiş, başka işte kullanılmış ya da stoktan düşülmüş olabilir. Lotu kontrol edin.`);
export const baskaKarariBeklerIletisi = (adet: number, opNolari: readonly number[]): string[] =>
  varsa(adet, (n) => `${n} başka adımın kararını da bekliyor (${[...opNolari].sort((a, b) => a - b).map((x) => `OP ${String(x)}`).join(', ')}); o karar verilince serbest olur.`);

// Sayılanın önceki adımda karar bekleyen ve reddedilmiş parçadan çıkan kadarı, binde.
// sartli: şartlı kabul edilmiş kadarı; o da ürüne ayrı girer, sayımın sağlamını şartlı yapmaz (5533).
export interface GirdiKusuru { bekleyen: bigint; red: bigint; sartli?: bigint }
// Sayana; adet: sayılan (binde). kirmizidan: reddedilmediği hâlde reddedilmiş bir parçanın ham maddesinden sayılan.
export function oncekiKararIletileri(adet: bigint, kusur: GirdiKusuru, kirmizidan = 0n): string[] {
  const red = enAzi(adet, kusur.red), hamdan = enAzi(adet - red, kirmizidan), bekleyen = enAzi(adet - red - hamdan, kusur.bekleyen);
  return [
    ...varsa(Number(bekleyen) / 1000, (n) => `${n} önceki adımın kararını bekliyor.`),
    ...varsa(Number(red) / 1000, (n) => `${n} önceki adımda reddedildi, kırmızı girdi.`),
    ...varsa(Number(hamdan) / 1000, (n) => `${n} reddedilmiş parçanın ham maddesinden sayıldı, kırmızı girdi.`),
  ];
}

// ---- Ürünün girişi ---------------------------------------------------------------------------------------------------------------
// Taşınan kalemin kusurlu (bekler ya da kırmızı) miktarının düştüğü ürün adedi, binde. miktar: kalemin giriş kadar ürün için istediği. Yuvarlamadan artan
// kırıntı adet sayılmaz. Bir ürüne birden çok parça giriyorsa (oran) her kusurlu parça ayrı ürüne düşer: hangisine girdiği bilinmez, az sayılıp
// serbest girmez.
export function kusurluAdet(kusurlu: bigint, kalem: { giris: bigint; miktar: bigint; oran?: GelenOrani | undefined }): bigint {
  if (kusurlu <= 0n || kalem.miktar <= 0n || kalem.giris <= 0n) return 0n;
  const { pay, payda } = kalem.oran !== undefined && kalem.oran.pay > kalem.oran.payda ? kalem.oran : { pay: 1, payda: 1 };
  const bolunen = kalem.miktar * 1000n * BigInt(payda), bolen = kalem.giris * BigInt(pay);
  const sayilan = kusurlu - enAzi(5n, bolunen / bolen / 2n);
  return sayilan <= 0n ? 0n : enAzi(kalem.giris, (sayilan * bolen + bolunen - 1n) / bolunen * 1000n);
}
// Ürün (ya da adımın çıktı kartı) girişinin hâllere bölünmesi. taban: sayımın kendi kalitesi, yan malzeme ve şartlı parçanın en kötüsü; ürünün kalanına
// geçer. bekleyen, red, sartli: taşınan parçanın o hâldeki bölümünden çıkan; bekleyenSartli: bekleyenin şartlı kabul edilmiş kadarı. ek: girişin
// açıklamasının sonu.
export interface UrunGirisi { kalite: KaliteDurumu; miktar: bigint; ek: string }
export function urunGirisleri(giris: bigint, g: { sayim: KaliteDurumu; taban: KaliteDurumu; bekleyen: bigint; red: bigint; sartli?: bigint; bekleyenSartli?: bigint }): UrunGirisi[] {
  const kendi = g.sayim === 'karar_bekliyor', bekler = g.taban === 'karar_bekliyor';
  const red = g.taban === 'red' ? giris : enAzi(giris, g.red), bekleyen = enAzi(giris - red, g.bekleyen);
  const kalan = giris - red - (bekler ? 0n : bekleyen), sartli = g.taban === 'serbest' || kendi ? enAzi(kalan, (g.sartli ?? 0n) + (kendi ? g.bekleyenSartli ?? 0n : 0n)) : 0n;
  const onceki = bekler ? 0n : bekleyen, oncekiSartli = enAzi(onceki, g.bekleyenSartli ?? 0n);
  const girisler: UrunGirisi[] = [
    { kalite: g.taban, miktar: kalan - sartli, ek: bekler && !kendi ? MALZEMENIN_KARARINI_BEKLER : '' },
    { kalite: kendi ? 'karar_bekliyor' : 'sartli', miktar: sartli, ek: kendi ? SARTLI_GELDI : '' },
    { kalite: 'karar_bekliyor', miktar: onceki - oncekiSartli, ek: ONCEKI_KARARI_BEKLER },
    { kalite: 'karar_bekliyor', miktar: oncekiSartli, ek: `${SARTLI_GELDI}${ONCEKI_KARARI_BEKLER}` },
    { kalite: 'red', miktar: red, ek: kendi ? KARARINI_BEKLER : g.sayim === 'sartli' ? SARTLI_KABUL_EDILDI : '' },
  ];
  return girisler.filter((x) => x.miktar > 0n);
}
// Sayımı azaltılan üründen dönen parçanın şartlı kadarı, kalemin miktarıyla (5533). cekilen: kalemin duran çıkışı, sartli şartlı, bekleyen karar bekler
// yazılmış olanı; urun: azaltmadan sonra kalan ürün girişi, sartliUrun onun şartlısı. Kalan üründe görünen şartlı parça kadarı çıkmış kalır, artanı döner.
// bekleyenSartli: kararını beklerken çıkmışın şartlısı, kalemin miktarıyla; hareketler söyler. Ürün söyleyemez: şartı yan malzemesinden de gelir, kararından
// sonra yeniden yazılınca neden bekler geldiği de yazmaz (5622).
// Dönen: bekleyenden, şartlının bekler çıkmış olanı; bekler dönen önce odur.
export interface SartliDonus { miktar: bigint; bekleyenden: bigint }
type SartliKalem = { giris: bigint; miktar: bigint; oran?: GelenOrani | undefined };
export function sartliDonen(
  donen: bigint, g: { cekilen: bigint; sartli: bigint; bekleyen: bigint; urun: bigint; sartliUrun: bigint; bekleyenSartli: bigint }, kalem: SartliKalem,
): SartliDonus {
  const yok = { miktar: 0n, bekleyenden: 0n };
  if (donen <= 0n || kalem.giris <= 0n) return yok;
  const { pay, payda } = kalem.oran !== undefined && kalem.oran.pay > kalem.oran.payda ? kalem.oran : { pay: 1, payda: 1 };
  const parcasi = (urun: bigint): bigint => urun * kalem.miktar * BigInt(payda) / (kalem.giris * BigInt(pay));
  const bekleyenden = enAzi(g.bekleyen, g.bekleyenSartli), cikan = g.sartli + bekleyenden;
  if (cikan <= 0n) return yok;
  const kalir = g.sartliUrun >= g.urun && g.urun > 0n ? cikan : parcasi(g.sartliUrun);
  const enAz = donen - (g.cekilen - cikan), istenen = cikan - kalir;
  // Yuvarlamadan artan kırıntı ayrı satır olmaz.
  return { miktar: enAzi(enAzi(donen, cikan), istenen > enAz ? (istenen + 5n >= cikan ? cikan : istenen) : enAz > 0n ? enAz : 0n), bekleyenden };
}
// 5536: parçası stokta görünmeyen işte ürüne şartlı girecek adet, binde. Hangi parçanın sayıldığı bilinmez: sağlam önce sayılır, şartlı gelen kalan
// sayılmamış parçanın artık karşılayamadığı kadar ürüne geçer. urun: sayımdan önce ürüne giren, sartliUrun onun şartlısı.
export function sartliGiren(fark: bigint, gelen: { sartli: number; giren: number | null }, urun: bigint, sartliUrun: bigint): bigint {
  const sayilmamis = gelen.giren === null ? 0n : BigInt(gelen.giren) * 1000n - urun - fark;
  const eksik = BigInt(gelen.sartli) * 1000n - (sayilmamis > 0n ? sayilmamis : 0n) - sartliUrun;
  return eksik > 0n ? enAzi(fark, eksik) : 0n;
}
// 5538: karar bekleyen parçanın önceki operasyonda şartlı kabul edilmiş kadarı, hâl hâl. Hareketler eskiden yeniye. Bekleyenden bir bölümü çıkarken sağlamı
// önce çıkmış, dönerken şartlısı önce dönmüş sayılır: hangi parça olduğu bilinmeyince şart yitmez.
type BekleyenUcu = { statuId: number | null; kalite: KaliteDurumu } | null;
// sartliGeldi: ürünün şartlı gelmiş girişi ya da onun geri alınması. giris: yeni üretilen ürün, bekleyenden çıkıp dönen değil.
export interface BekleyenHareketi { nereden: BekleyenUcu; nereye: BekleyenUcu; miktar: bigint; sartliGeldi: boolean; giris: boolean }
// bekleyen: hâlde duran, dusulen: hâlden kullanılıp dönmemiş olan.
export interface BekleyeninSartlisi { bekleyen: bigint; dusulen: bigint }
export function bekleyendekiSartli(hareketler: readonly BekleyenHareketi[]): (statuId: number | null) => BekleyeninSartlisi {
  const kaplar = new Map<string, { toplam: bigint; sartli: bigint }>(), kap = (ad: string) => kaplar.get(ad) ?? kaplar.set(ad, { toplam: 0n, sartli: 0n }).get(ad)!;
  const cikar = (ad: string, miktar: bigint, sartliOnce: boolean): bigint => {
    const k = kap(ad), saglam = k.toplam - k.sartli, sartli = enAzi(k.sartli, sartliOnce ? miktar : miktar > saglam ? miktar - saglam : 0n);
    k.toplam -= enAzi(k.toplam, miktar);
    k.sartli -= sartli;
    return sartli;
  };
  const koy = (ad: string, miktar: bigint, sartli: bigint): void => { const k = kap(ad); k.toplam += miktar; k.sartli += sartli; };
  const bekler = (u: BekleyenUcu): boolean => u?.kalite === 'karar_bekliyor';
  // Bekleyenin çıkıp geri dönebildiği yer: kırmızı ya da düşülmüş.
  const disi = (u: BekleyenUcu, statuId: number | null): string => `${u === null ? 'düşülen' : u.kalite} ${String(statuId)}`;
  for (const { nereden, nereye, miktar, sartliGeldi, giris } of hareketler) {
    if (bekler(nereden) && bekler(nereye)) {
      if (nereden!.statuId !== nereye!.statuId) koy(String(nereye!.statuId), miktar, cikar(String(nereden!.statuId), miktar, false));
    } else if (bekler(nereden)) {
      const ad = String(nereden!.statuId);
      if (nereye?.kalite === 'serbest') {
        // Serbest olan şartlı değildi: şartlı döndü sayılmışsa şart, dönmeyip kullanılmış kalanındır (5622).
        const k = kap(ad), kullanilan = kap(disi(null, nereden!.statuId));
        k.toplam -= enAzi(k.toplam, miktar);
        const artan = k.sartli - enAzi(k.sartli, k.toplam);
        k.sartli -= artan;
        kullanilan.sartli += enAzi(artan, kullanilan.toplam - kullanilan.sartli);
      }
      else koy(disi(nereye, nereden!.statuId), miktar, cikar(ad, miktar, sartliGeldi || nereye?.kalite === 'sartli'));
    } else if (bekler(nereye)) {
      const gelen = nereden?.kalite === 'sartli' || sartliGeldi ? miktar : giris || nereden?.kalite === 'serbest' ? 0n : cikar(disi(nereden, nereye!.statuId), miktar, true);
      koy(String(nereye!.statuId), miktar, gelen);
    }
  }
  return (statuId) => ({ bekleyen: kap(String(statuId)).sartli, dusulen: kap(disi(null, statuId)).sartli });
}
export const serbestGiren = (girisler: readonly UrunGirisi[]): bigint => girisler.reduce((t, x) => (x.kalite === 'serbest' || x.kalite === 'sartli' ? t + x.miktar : t), 0n);

// Girdisiz rotada ara adımın parçası stokta görünmez; son adımın saydığından stoğa yansıyanda kaç bekleyen ve kırmızı olduğunu sayım hesabı söyler.
// "Stoğa girişi sınırlar"da hepsi yansımaz: önce önceki adımdan gelenler (kötüsü önce), sonra fazlası yansımış sayılır.
export function yansiyanKusurlu(sayilan: readonly SayilanParca[], yansiyan: number): { bekleyen: number; red: number } {
  const sonuc = { serbest: 0, bekleyen: 0, red: 0 };
  let kalan = yansiyan;
  for (const fazla of [false, true]) for (const hal of ['red', 'bekleyen', 'serbest'] as const) {
    const adet = Math.min(kalan, sayilan.reduce((t, s) => (s.fazla === fazla && s.hal === hal ? t + s.adet : t), 0));
    sonuc[hal] += adet;
    kalan -= adet;
  }
  const tam = (n: number): number => Math.max(0, Math.ceil(n - 1e-9));
  return { bekleyen: tam(sonuc.bekleyen), red: tam(sonuc.red) };
}

// ---- Teslim alınmadan sayılan parça -------------------------------------------------------------------------------------------------
export interface TeslimsizEksi { kalite: 'serbest' | 'karar_bekliyor' | 'red'; miktar: bigint }
// serbest: işin önceki adımdaki serbesti, sayılıp eksiye yazılmış olanı düşülmüş (eksiye inebilir). duran: kararını bekleyen, sonra reddedilmiş
// satırları. Hiçbirinde yoksa (yolda) hâlini hesap söyler: beklenen, bu sayımda bekler ve kırmızı sayılıp henüz düşülmemiş olandır. Önceki adımda
// sayılmamış fazla serbesttir.
export function teslimsizPay<T extends { kaliteDurumu: 'karar_bekliyor' | 'red'; miktar: bigint }>(
  eksik: bigint, g: { serbest: bigint; duran: readonly T[]; beklenen: { bekleyen: bigint; red: bigint } },
): { duran: T[]; eksi: TeslimsizEksi[] } {
  const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b), sifirdan = (a: bigint): bigint => (a < 0n ? 0n : a);
  const serbestten = enAz(eksik, sifirdan(g.serbest));
  let kalan = eksik - serbestten;
  // Serbestin karşılamadığı eksi, duranlardan önce sayılmıştır.
  let hak = sifirdan(g.duran.reduce((t, x) => t + x.miktar, 0n) + enAz(g.serbest, 0n));
  const beklenen = { ...g.beklenen };
  const duran = g.duran.flatMap((x) => {
    const miktar = enAz(x.miktar, enAz(kalan, hak));
    kalan -= miktar;
    hak -= miktar;
    beklenen[x.kaliteDurumu === 'red' ? 'red' : 'bekleyen'] -= miktar;
    return miktar <= 0n ? [] : [{ ...x, miktar }];
  });
  const red = enAz(kalan, sifirdan(beklenen.red)), bekleyen = enAz(kalan - red, sifirdan(beklenen.bekleyen));
  const eksi = ([['serbest', serbestten + kalan - red - bekleyen], ['karar_bekliyor', bekleyen], ['red', red]] as const).map(([kalite, miktar]) => ({ kalite, miktar }));
  return { duran, eksi: eksi.filter((x) => x.miktar > 0n) };
}

// ---- Sayımın azaltılması -----------------------------------------------------------------------------------------------------------
// Parça sonraki adıma önceki adımın kararını beklerken geçmiş, karar o oradayken verilmiş olabilir: azaltmada yazıldığı hâle değil bugünkü kararına döner.
type ParcaHali = HesaptakiParca['hal'];
const kalitesininHali = (k: KaliteDurumu): ParcaHali => (k === 'karar_bekliyor' ? 'bekleyen' : k === 'red' ? 'red' : 'serbest');
// Dönen parça önce kendi hâlinde çıkmış olandan, yetmezse sırayla ötekilerden alınır.
const HAL_SIRASI: Readonly<Record<ParcaHali, readonly ParcaHali[]>> = { serbest: ['serbest', 'bekleyen', 'red'], bekleyen: ['bekleyen', 'serbest', 'red'], red: ['red', 'bekleyen', 'serbest'] };
// Azalan ürün önce kendi kalitesiyle yazılmış satırdan alınır. Yetmezse kararını beklerken yazılmış, sonra karara bağlanmış satırdan: şartlısı şartlı gelmiş
// (sartliGeldi), sağlamı öyle gelmemiş olandan. Serbest ile şartlı girişin yeri ancak en sonda değişir; yoksa kalan girişlerin şartlısı stoktakini tutmaz.
const GIRIS_SIRASI: Readonly<Record<KaliteDurumu, readonly KaliteDurumu[]>> = {
  serbest: ['serbest', 'karar_bekliyor', 'sartli', 'red'], sartli: ['sartli', 'karar_bekliyor', 'serbest', 'red'],
  karar_bekliyor: ['karar_bekliyor', 'serbest', 'sartli', 'red'], red: ['red', 'karar_bekliyor', 'serbest', 'sartli'],
};
export const girisUzakligi = (aranan: KaliteDurumu, yazilan: KaliteDurumu, sartliGeldi: boolean): number =>
  GIRIS_SIRASI[aranan].indexOf(yazilan) * 2 + Number(yazilan === 'karar_bekliyor' && (aranan === 'serbest' || aranan === 'sartli') && sartliGeldi !== (aranan === 'sartli'));

// Önceki adıma dönen parçaların oradaki bugünkü hâli, adetle. miktar: hepsinin miktarı. gec: beklerken ilerlemiş parça, o ilerideyken verilmiş kararla
// bugün serbest, kırmızı olabilir mi. Malzemesinin kararını da bekliyor olabilecek parça serbest sayılmaz.
// kararBitti: işte parçanın bekleyebileceği karar kalmadı.
// bilinmez (5558): sayım hesabı dönen parçayı tanımıyor (hatalıyken şartlı kabul edilmiştir); alındığı adımın kendi kararını bekler, önceki adımınkini değil.
// ham (5487): dönen, parçanın ham maddesidir; hangi kaliteyle çıkmış olursa olsun reddedilmişinki kırmızı döner.
export type DonenHaller = Readonly<Record<ParcaHali, number>> & { readonly miktar?: bigint; readonly ham?: true; readonly kararBitti?: true; readonly bilinmez?: true; readonly gec: { readonly serbest: boolean; readonly red: boolean } };
interface KaliteMiktari { kalite: KaliteDurumu; miktar: bigint }
export interface DonenCikis<T> { cikis: T; miktar: bigint; paylar: KaliteMiktari[] }
const donenAdet = (h: DonenHaller): number => h.serbest + h.bekleyen + h.red;
// Miktar parçaya bölünürken yuvarlamadan kalan, yarım parçayı aşmaz.
const donenKirintisi = (istenen: bigint, h: DonenHaller): bigint => enAzi(5n, istenen * 500n / BigInt(Math.round(donenAdet(h) * 1000)));
// Dönenin hesapta karşılığı olmayanı: önceki adımda sayılmadan geçmiştir, kararı bilinmez. Hâllere paylaştırılırsa parça bölünür.
const hesapDisi = (istenen: bigint, h: DonenHaller): bigint => (h.miktar === undefined || h.miktar + donenKirintisi(istenen, h) >= istenen ? 0n : istenen - h.miktar);
// Hesap dışı parça yazıldığı gibi döner. Bekler yazılmış olan, işte bekleyecek karar kalmadıysa beklemez: reddedilenlerin hepsi hesaptadır, o serbesttir.
const beklemez = (h: DonenHaller): boolean => h.kararBitti === true && h.gec.serbest;
// Dönen miktarın hâllere bölünüşü. Hepsi dönmüyorsa (bir bölümü elle verilenden karşılanmıştır) hangisinin döndüğü bilinmez: önce reddedilmiş, sonra bekleyen.
export function donenMiktari(istenen: bigint, haller: DonenHaller): Record<ParcaHali, bigint> {
  const butun = haller.miktar === undefined || (hesapDisi(istenen, haller) === 0n && haller.miktar <= istenen + donenKirintisi(istenen, haller)) ? istenen : haller.miktar;
  const payi = (n: number): bigint => butun * BigInt(Math.round(n * 1000)) / BigInt(Math.round(donenAdet(haller) * 1000));
  const red = enAzi(istenen, payi(haller.red)), bekleyen = enAzi(istenen - red, payi(haller.bekleyen));
  return { serbest: istenen - bekleyen - red, bekleyen, red };
}
// Adımın hâlinde bekleyen parça önceki adımın hâline dönerken orada da bekleyen kadarı. yazilan: adıma çevrilirken yazılmış kaliteleri. Karar sonradan
// verilmişse hesabın dediği geçerlidir (bekler dönen parçaya soracak karar kalmaz); verilmemişse yazılan da bekler, malzemesinin kararını bekliyor olabilir.
// onaylanan: bekler yazılmış, kararını ilerideyken almış.
export type DonenKalite = KaliteMiktari & { onaylanan?: true };
export function beklerDonenler(miktar: bigint, haller: DonenHaller): (yazilan: readonly KaliteMiktari[]) => DonenKalite[] {
  const kirinti = donenKirintisi(miktar, haller);
  let kalan = donenMiktari(miktar, haller).bekleyen, disarida = beklemez(haller) ? 0n : hesapDisi(miktar, haller);
  return (yazilan) => {
    const bekler = (x: KaliteMiktari): boolean => x.kalite === 'karar_bekliyor', once = yazilan.reduce((t, x) => (bekler(x) ? t + x.miktar : t), 0n);
    const hesapta = enAzi(yazilan.reduce((t, x) => t + x.miktar, 0n), kalan);
    kalan -= hesapta;
    // Artı: serbest yazılandan bekleyene; eksi: bekler yazılandan serbeste.
    let fark = hesapta - once;
    const yazildigiGibi = enAzi(disarida, fark < 0n ? -fark : 0n);
    disarida -= yazildigiGibi;
    fark += yazildigiGibi;
    if ((fark > 0n && haller.bilinmez === true) || (fark < 0n && !haller.gec.serbest) || (fark <= kirinti && fark >= -kirinti)) return [...yazilan];
    return yazilan.flatMap((x) => {
      const degisen = bekler(x) ? enAzi(x.miktar, fark < 0n ? -fark : 0n) : enAzi(x.miktar, fark > 0n ? fark : 0n);
      fark += bekler(x) ? degisen : -degisen;
      return [{ ...x, miktar: x.miktar - degisen }, bekler(x) ? { kalite: 'serbest' as const, miktar: degisen, onaylanan: true as const } : { kalite: 'karar_bekliyor' as const, miktar: degisen }].filter((y) => y.miktar > 0n);
    });
  };
}
// Ham maddesi dönen kırmızı parçanın (5487) kaliteleri: reddi önündeki stoksuz adımda sayımdan önce verildiyse sağlam ham maddeden doğrudan kırmızı
// çevrilmiştir; hesabın reddedilmiş dediği kadarı kırmızı döner.
export function kirmiziDonenler(miktar: bigint, haller: DonenHaller): (yazilan: readonly KaliteMiktari[]) => KaliteMiktari[] {
  const kirinti = donenKirintisi(miktar, haller);
  let kalan = haller.ham === true ? donenMiktari(miktar, haller).red : 0n;
  return (yazilan) => yazilan.flatMap((x) => {
    if (x.kalite === 'red' || kalan <= 0n) return [x];
    const red = kalan + kirinti >= x.miktar ? x.miktar : kalan;
    kalan -= enAzi(kalan, red);
    return [{ kalite: 'red' as const, miktar: red }, { ...x, miktar: x.miktar - red }].filter((y) => y.miktar > 0n);
  });
}
// Serbest döneceği bilinen miktar düşülünce kalan; önce serbest yazılmış olandan düşer.
export function serbestiAyir(yazilan: readonly KaliteMiktari[], serbest: bigint): KaliteMiktari[] {
  let kalan = serbest;
  return [...yazilan].sort((a, b) => Number(b.kalite === 'serbest') - Number(a.kalite === 'serbest')).flatMap((x) => {
    const dusen = enAzi(kalan, x.miktar);
    kalan -= dusen;
    return x.miktar > dusen ? [{ ...x, miktar: x.miktar - dusen }] : [];
  });
}
// Dönen miktarın çıkışlara ve hâllere dağılımı. Karar beklerken çıkmış olan dönenin hâlini alır (sonradan öyle bir karar verilmemişse malzemesinin
// kararını bekliyordur, öyle döner); serbest, şartlı ya da kırmızı çıkmış olan çıktığı gibi döner. eksiden: serbest dönenin, teslim alınmadan sayıldığı
// için eksiden dönen (yerinden hiç çıkmamış) bölümü. sartli: dönenin şartlı kadarı; önce şartlı
// çıkmıştan alınır. Verilmezse çıkış sırası geçerlidir.
export function donenPaylari<T extends { kaliteDurumu: KaliteDurumu; miktar: string }>(cikislar: readonly T[], istenen: bigint, haller: DonenHaller, eksiden = 0n, sartli: SartliDonus | null = null): DonenCikis<T>[] {
  if (donenAdet(haller) <= 0 || istenen <= 0n) return [];
  const hedef = donenMiktari(istenen, haller);
  // Eksiden dönen, önceki adımda sayılmamış parçadır.
  const disarida = hesapDisi(istenen, haller), yazildigiGibi = disarida > eksiden ? disarida - eksiden : 0n;
  hedef.serbest -= eksiden + yazildigiGibi;
  const sonuc = cikislar.map((cikis): DonenCikis<T> & { kalan: bigint } => ({ cikis, miktar: 0n, paylar: [], kalan: binde(cikis.miktar) }));
  const siraliSonuc = sartli === null ? sonuc : [...sonuc].sort((a, b) => Number(b.cikis.kaliteDurumu === 'sartli') - Number(a.cikis.kaliteDurumu === 'sartli'));
  // Bekler dönen önce şartlı sayılır; serbest dönenin şartlısı ondan kalandır.
  let sartliKalan = sartli === null ? 0n : sartli.miktar - enAzi(sartli.miktar, enAzi(sartli.bekleyenden, hedef.bekleyen));
  const kalanlar = { ...hedef, yazildigiGibi };
  for (const n of ['serbest', 'bekleyen', 'red', 'yazildigiGibi'] as const) {
    const h = n === 'yazildigiGibi' ? 'serbest' : n;
    for (const yazilan of HAL_SIRASI[h]) for (const x of h === 'serbest' ? siraliSonuc : sonuc) {
      const sinirli = sartli !== null && x.cikis.kaliteDurumu === 'sartli';
      const m = kalitesininHali(x.cikis.kaliteDurumu) === yazilan ? enAzi(kalanlar[n], sinirli ? enAzi(sartliKalan, x.kalan) : x.kalan) : 0n;
      if (m <= 0n) continue;
      const kararli = n === 'yazildigiGibi' ? yazilan === 'bekleyen' && beklemez(haller) : (haller.ham === true && h === 'red') || (yazilan === 'bekleyen' && h !== 'bekleyen' && haller.gec[h]);
      // Kararını beklerken çıkan şartlı parça onaydan sonra şartlı döner.
      const sartliya = kararli && h === 'serbest' ? enAzi(m, sartliKalan) : 0n;
      sartliKalan -= sartliya;
      for (const p of [{ kalite: 'sartli' as const, miktar: sartliya }, { kalite: kararli && h !== 'bekleyen' ? h : x.cikis.kaliteDurumu, miktar: m - sartliya }]) {
        const ayni = x.paylar.find((y) => y.kalite === p.kalite);
        if (ayni !== undefined) ayni.miktar += p.miktar; else if (p.miktar > 0n) x.paylar.push(p);
      }
      x.miktar += m;
      x.kalan -= m;
      kalanlar[n] -= m;
      if (sinirli) sartliKalan -= m;
    }
  }
  // Parçanın miktarı yuvarlanmışsa iki hâlin sınırı bir çıkışın içinde kalabilir: kırıntı o çıkışın büyük payınındır.
  const kirinti = donenKirintisi(istenen, haller);
  return sonuc.filter((x) => x.miktar > 0n).map(({ cikis, miktar, paylar }) => {
    const enCok = paylar.reduce((a, p) => (p.miktar > a.miktar ? p : a)), otekiler = paylar.filter((p) => p !== enCok && p.miktar > kirinti);
    return { cikis, miktar, paylar: [{ kalite: enCok.kalite, miktar: otekiler.reduce((t, p) => t - p.miktar, miktar) }, ...otekiler] };
  });
}
// Bütün olarak geri alınan girişin fazlası yeniden girerken neyi beklediğini korur.
export const girisinEki = (aciklama: string | null): string =>
  [`${SARTLI_GELDI}${ONCEKI_KARARI_BEKLER}`, ONCEKI_KARARI_BEKLER, MALZEMENIN_KARARINI_BEKLER, MALZEMESI_REDDEDILMIS, KARARINI_BEKLER, SARTLI_GELDI, SARTLI_KABUL_EDILDI].find((ek) => aciklama?.endsWith(ek) === true) ?? '';

// "Stoğa girişi sınırlar"da sayılıp stoğa girmemiş parça: kaybolmuş değildir, stokta aranmaz (5487). adimlar: parçanın stokta başladığından sonrakine,
// her adım işteki ve kollarındaki karşılıklarıyla. yansiyan: ilkinin stoğa girmiş adedi; olmayanda sayılanın hepsi girmiştir.
export function stogaGirmeyenAdet(adimlar: readonly (readonly { id: number; sayilan: number }[])[], yansiyan: ReadonlyMap<number, number>): number {
  if (yansiyan.size === 0) return 0;
  const topla = (l: readonly number[]): number => l.reduce((t, n) => t + n, 0), giren = topla(adimlar[0]!.map((x) => yansiyan.get(x.id) ?? x.sayilan));
  return Math.max(0, ...adimlar.map((a) => topla(a.map((x) => x.sayilan)) - giren));
}
// 5612: ara hâlden eksiye serbest yazılmış geçişin serbest olmadığı kesin olanı. Hâlin eksiği tamamlanmadıysa sağlam gelebilir. Bekleyen de kırmızı da geçmiş
// olabilirse geçen bekler: kararı ikisini de doğru çözer.
export function gecenKusurlu(h: { net: bigint; serbest: bigint; bekleyen: bigint; red: bigint }): GirdiKusuru {
  if (h.net < 0n || h.serbest >= 0n) return { bekleyen: 0n, red: 0n };
  const kesin = -h.serbest - h.bekleyen, red = kesin <= 0n ? 0n : enAzi(h.red, kesin);
  return { red, bekleyen: enAzi(h.bekleyen, -h.serbest - red) };
}
