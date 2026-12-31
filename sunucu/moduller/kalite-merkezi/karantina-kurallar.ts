import type { KmKarantinaPartileriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { BirakmaPayi, KapanisEnCok, LotunRedi, RedPayi } from '../stok/disari.ts';
import type { KapanisPayi, SayanMiktar } from './sayilan-kirmizi-kurallar.ts';
import { bindeMetni } from './kurallar.ts';

// Uygunsuzluk kapanınca lottan ne kadar kırmızı parça bırakılabilir, istenen adet hangi parçadan düşer, kişiye ne söylenir (KM-K90, KM-K91; 5383).
// Kırmızı lotta hangi parçanın hangisi olduğu bilinmez, hesap adetledir. Miktarlar stok biriminde, binde tam sayıdır.
export interface KapanisLotu extends Omit<LotunRedi, 'yapilmisCikan' | 'gidenler'> {
  partiId: number; lotNo: string | null; birim: string;
  // Kapanışın bırakabileceği paylar, dönecekleri hâlle.
  birakilan: BirakmaPayi[];
  // Başka kararla kırmızı olanlar.
  kalan: KapanisPayi[];
  // Bırakılabileceklerin "Yeniden işle" ile kapanmış kayıtlarda sayılanı.
  yenidenIslenen?: readonly SayanMiktar[];
  // Lotun giriş kontrolünde hatalı parça çıkmış.
  kontrolHatali: boolean;
  // 5398, 5414: uygunsuz malzemeden yapılmış ya da "Yeniden işle" ile ayrılmış parça; adedi kişi yazar, hazır gelmez.
  adetYazilir?: boolean;
  // Pencerede adedin altında önce gelen cümleler.
  kaynakNotlari?: readonly string[];
  // Kırmızı kalan payın nedeni; null ise genel cümle.
  kalanCumlesi?: (p: RedPayi, son: 'kalır' | 'kaldı') => string | null;
  // Bırakılmayan adedin sonradan nasıl bırakılacağı.
  kalaninYolu?: string;
}
export interface BirakilanMiktar { pay: BirakmaPayi; miktar: bigint }
// Uygunsuzluğun numarası ve kararı; silinmişse null.
export type UygunsuzlukAdi = (kimlik: string) => { no: string; mrb: string } | null;

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const satirinda = (lot: KapanisLotu) => lot.satirlar.map((s) => ({
  satir: s, birakilir: topla(lot.birakilan.filter((p) => p.hal !== 'reddedilmis' && p.konumId === s.konumId && p.statuId === s.statuId)),
}));

// Yoldaki teslime ayrılan kırmızı bırakılamaz.
export const enCokBirakilir = (lot: KapanisLotu): bigint => satirinda(lot).reduce((t, { satir, birakilir }) => t + enAz(birakilir, satir.kullanilabilir), 0n);
// Tutma kaydının gece karşılaştırması için (5563): bırakmadan önce her satırda neyin bırakılabileceği. Hesap yukarıdakidir, burada yalnız dökülür.
export const enCokDokumu = (lotlar: readonly KapanisLotu[]): KapanisEnCok['lotlar'] => lotlar.map((lot) => ({
  parti: lot.partiId, belirsiz: bindeMetni(lot.belirsiz),
  satirlar: satirinda(lot).map(({ satir, birakilir }) => {
    const burada = (p: RedPayi): boolean => p.konumId === satir.konumId && p.statuId === satir.statuId, acilan = lot.birakilan.filter((p) => burada(p) && p.hal !== 'reddedilmis'), enCok = enAz(birakilir, satir.kullanilabilir);
    const m = (l: readonly { miktar: bigint }[]): string => bindeMetni(topla(l));
    return {
      konum: satir.konumId, statu: satir.statuId, enCok: bindeMetni(enCok), yolda: bindeMetni(birakilir - enCok), sayim: m(acilan.filter((p) => p.tur === 'sayim')),
      bekleyen: m(acilan.filter((p) => p.hal === 'karar_bekliyor' || p.hal === 'giris_kontrolu')), sayilan: m(lot.kalan.filter((p) => burada(p) && p.sayan !== undefined)),
      kontrolsuz: m(acilan.filter((p) => p.onceki === 'karar_bekliyor' && p.hal !== 'karar_bekliyor' && p.hal !== 'giris_kontrolu')),
    };
  }),
}));
export const yoldaKalan = (lot: KapanisLotu): bigint => satirinda(lot).reduce((t, { satir, birakilir }) => t + sifirdan(birakilir - satir.kullanilabilir), 0n);
export const sayimdaBulunan = (l: readonly BirakmaPayi[]): bigint => topla(l.filter((p) => p.tur === 'sayim'));

// Pencerede hazır yazan adet, şüpheli olanı düşer: çıkışı ayırt edilemeyen kırmızı ve hatalı çıkmış lotun kontrol görmemiş parçası.
export const hazirAdet = (lot: KapanisLotu): bigint =>
  sifirdan(enCokBirakilir(lot) - lot.belirsiz - (lot.kontrolHatali ? topla(lot.birakilan.filter((p) => p.hal === 'kontrolsuz')) : 0n));

// İstenen adet önce serbest, sonra şartlı, sonra kararını bekleyecek parçadan düşer; sayımda bulunan en son çıkar. Aynı hâlde önce kapanan
// uygunsuzluğun kendi parçası, sonra karantina konumundaki ve fasondan dönmüş olan.
const HAL_SIRASI: readonly BirakmaPayi['hal'][] = ['serbest', 'sartli', 'karar_bekliyor', 'giris_kontrolu', 'kontrolsuz'];
export function birakmaDagilimi(lot: KapanisLotu, istenen: bigint, kapanan: string): BirakilanMiktar[] {
  const sirasi = (p: BirakmaPayi): number[] => [Number(p.tur === 'sayim'), HAL_SIRASI.indexOf(p.hal), Number(p.sahip !== kapanan), Number(!p.karantinada), Number(!p.fason), Number(p.onceki !== p.hal)];
  const once = (a: BirakmaPayi, b: BirakmaPayi): number => {
    const [x, y] = [sirasi(a), sirasi(b)];
    return x.map((n, i) => n - y[i]!).find((f) => f !== 0) ?? 0;
  };
  const eldeki = new Map(lot.satirlar.map((s) => [`${String(s.konumId)}:${String(s.statuId)}`, s.kullanilabilir]));
  const sonuc: BirakilanMiktar[] = [];
  let kalan = istenen;
  for (const pay of lot.birakilan.filter((p) => p.hal !== 'reddedilmis').sort(once)) {
    const yer = `${String(pay.konumId)}:${String(pay.statuId)}`;
    const miktar = enAz(kalan, enAz(pay.miktar, eldeki.get(yer) ?? 0n));
    if (miktar <= 0n) continue;
    eldeki.set(yer, eldeki.get(yer)! - miktar);
    kalan -= miktar;
    sonuc.push({ pay, miktar });
  }
  return sonuc;
}

const NEDENLER: Readonly<Record<NonNullable<RedPayi['neden']>, string>> = {
  ilk_parca: 'ilk parçada reddedildi', olcum: 'ölçümle ayrılıp reddedildi', lot_reddi: 'lot reddiyle ayrıldı', numune: 'numunede reddedildi',
  giris_kontrolu: 'giriş kontrolünde hatalı çıktı', diger: 'başka bir kararla ayrılmış',
};
// Kırmızının nereden geldiği, etkilenen parça sorusunun satırında.
export function kirmiziNedeni(p: Pick<RedPayi, 'tur' | 'sahip' | 'neden'>, uygunsuzlukNo: (kimlik: string) => string | null): string {
  if (p.tur === 'sayim') return 'sayımda bulundu';
  if (p.tur === 'baska' || p.sahip === null) return NEDENLER[p.neden ?? 'diger'];
  const no = uygunsuzlukNo(p.sahip);
  return no === null ? 'silinmiş bir uygunsuzluktan' : `${no} ile ayrıldı`;
}
const KARARLAR: Readonly<Record<NonNullable<BirakmaPayi['karar']>, string>> = { ilk_parca: 'ilk parça kararını', olcum: 'ölçüm kararını', kalite: 'kalite kararını' };

// Aynı cümleye düşen paylar tek satırda toplanır.
function cumleler<P extends { miktar: bigint }>(birim: string, l: readonly P[], cumle: (p: P) => string | null): string[] {
  const toplam = new Map<string, bigint>();
  for (const p of l) { const c = cumle(p); if (c !== null) toplam.set(c, (toplam.get(c) ?? 0n) + p.miktar); }
  return [...toplam].map(([c, m]) => `${bindeMetni(m)} ${birim} ${c}`);
}
const sayanAdi = (kimlik: string, adi: UygunsuzlukAdi): string => { const u = adi(kimlik); return u === null ? kimlik : `${u.no} (${u.mrb})`; };
const kirmiziKalan = (lot: KapanisLotu, adi: UygunsuzlukAdi, son: 'kalır' | 'kaldı'): string[] => [
  ...cumleler(lot.birim, lot.kalan.filter((p) => p.tur !== 'sayim' || p.turetilen !== undefined || p.sayan !== undefined), (p) => {
    if (p.sayan !== undefined) return `${sayanAdi(p.sayan, adi)} kaydında da sayılı, kırmızı ${son}.`;
    const kendi = lot.kalanCumlesi?.(p, son) ?? null;
    if (kendi !== null) return kendi;
    const u = p.sahip === null ? null : adi(p.sahip);
    const neden = p.tur === 'baska' ? NEDENLER[p.neden ?? 'diger'] : u === null ? 'silinmiş bir uygunsuzluktan' : `${u.no} (${u.mrb}) ile ayrılmış`;
    return `${neden}, kırmızı ${son}.`;
  }),
  ...cumleler(lot.birim, lot.birakilan.filter((p) => p.hal === 'reddedilmis'), (p) => (p.kaynaktan === true ? `malzemesinin kararı verilmemiş ya da ret, kırmızı ${son}.` : `reddedilmişti, kırmızı ${son}.`)),
];

// Pencerede adedin altındaki ipucu.
export const lotNotlari = (lot: KapanisLotu, adi: UygunsuzlukAdi): string[] => [
  ...lot.kaynakNotlari ?? [],
  ...kirmiziKalan(lot, adi, 'kalır'),
  ...cumleler(lot.birim, lot.yenidenIslenen ?? [], (x) => `${sayanAdi(x.sayan, adi)} ${x.urun === true ? 'kaydının saydığı lottan yapıldı' : 'kaydında da sayılı'}; kontrolü geçtiyse yazın.`),
  ...cumleler(lot.birim, lot.birakilan, (p) => (p.hal === 'karar_bekliyor' ? `${KARARLAR[p.karar ?? 'kalite']} bekliyordu, yeniden bekler.` : null)),
  ...cumleler(lot.birim, lot.birakilan, (p) => (p.hal === 'giris_kontrolu' ? 'giriş kontrolünü bekler.' : null)),
  ...cumleler(lot.birim, lot.birakilan, (p) => (p.hal !== 'kontrolsuz' ? null : lot.kontrolHatali ? 'giriş kontrolü görmedi; lotun kontrolünde hatalı parça çıkmıştı.' : 'giriş kontrolü görmedi.')),
  ...cumleler(lot.birim, lot.birakilan, (p) => (p.kararVerilemez ? 'kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest kalır.' : null)),
  ...(lot.belirsiz > 0n ? [`Lottan çıkan ${bindeMetni(lot.belirsiz)} ${lot.birim} kırmızının hangi karardan olduğu bilinmiyor; ${lot.adetYazilir === true ? 'yazarken bunu hesaba katın' : 'hazır yazan adet onu düşer'}.`] : []),
];

// Kapanış ancak bırakılabilecek her lotun adedi bildirildiyse yazılır (5380). Pencere açıkken adet azaldıysa ya da lotlar değiştiyse yeni adetler sorulur.
export function adetSorusu(lotlar: readonly KapanisLotu[], istenen: ReadonlyMap<number, bigint>): 'serbestMiktarGerekli' | 'serbestMiktarDegisti' | null {
  const enCok = new Map(lotlar.map((l): [number, bigint] => [l.partiId, enCokBirakilir(l)]).filter(([, m]) => m > 0n));
  const tamam = [...enCok.keys()].every((p) => istenen.has(p)) && [...istenen].every(([p, m]) => m <= (enCok.get(p) ?? 0n));
  return tamam ? null : istenen.size === 0 ? 'serbestMiktarGerekli' : 'serbestMiktarDegisti';
}
export const sorulacakLotlar = (lotlar: readonly KapanisLotu[], adi: UygunsuzlukAdi): KmKarantinaPartileriCevabi['partiler'] =>
  lotlar.filter((l) => enCokBirakilir(l) > 0n).map((lot) => {
    const enCok = enCokBirakilir(lot), hazir = hazirAdet(lot), sayimda = sayimdaBulunan(lot.birakilan), notlar = lotNotlari(lot, adi);
    return {
      partiId: lot.partiId, lotNo: lot.lotNo, redMiktar: bindeMetni(enCok), sayimdaBulunan: sayimda > 0n ? bindeMetni(sayimda) : null,
      ...(lot.adetYazilir === true ? { onerilen: '' } : hazir === enCok ? {} : { onerilen: bindeMetni(hazir) }), ...(notlar.length === 0 ? {} : { notlar }),
    };
  });

// Kapanışın uyarısı: lotta ne kaldı, ne bekliyor.
export function kapanisUyarilari(lot: KapanisLotu, adi: UygunsuzlukAdi, birakilan: readonly BirakilanMiktar[]): string[] {
  const l = birakilan.map(({ pay, miktar }) => ({ ...pay, miktar }));
  const yolda = yoldaKalan(lot);
  const birakilmadi = sifirdan(enCokBirakilir(lot) - topla(l));
  return [
    ...(birakilmadi > 0n ? [`${bindeMetni(birakilmadi)} ${lot.birim} bırakılmadı, kırmızı kaldı.${lot.kalaninYolu === undefined ? '' : ` ${lot.kalaninYolu}`}`] : []),
    ...kirmiziKalan(lot, adi, 'kaldı'),
    ...cumleler(lot.birim, l, (p) => (p.hal === 'karar_bekliyor' ? `${KARARLAR[p.karar ?? 'kalite']} yeniden bekliyor.` : null)),
    ...cumleler(lot.birim, l, (p) => (p.hal === 'giris_kontrolu' ? 'giriş kontrolünü bekliyor.' : null)),
    ...cumleler(lot.birim, l, (p) => (p.hal === 'kontrolsuz' ? 'giriş kontrolü görmeden serbest bırakıldı.' : null)),
    ...cumleler(lot.birim, l, (p) => (p.kararVerilemez ? 'kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest bırakıldı.' : null)),
    ...(yolda > 0n ? [`yoldaki teslime ayrılmış ${bindeMetni(yolda)} red parça bırakılamadı, red kaldı.`] : []),
  ].map((c) => `Lot ${lotAdi(lot)}: ${c}`);
}
// Bırakmayan kararla kapanışta lotta duran, sonradan bırakılabilecek paylar.
export const lotCumleleri = (lot: { partiId: number; lotNo: string | null; birim: string }, paylar: readonly RedPayi[], cumle: (p: RedPayi) => string | null): string[] =>
  cumleler(lot.birim, paylar, cumle).map((c) => `Lot ${lotAdi(lot)}: ${c}`);
export const payCumleleri = <P extends { miktar: bigint }>(birim: string, l: readonly P[], cumle: (p: P) => string | null): string[] => cumleler(birim, l, cumle);
export const lotAdi = (lot: { partiId: number; lotNo: string | null }): string => lot.lotNo ?? String(lot.partiId);

// Stok hareketinin açıklaması: kararın kendisi ve parçanın sonradan sorulacak hâli.
export function birakmaAciklamasi(karar: string, lot: KapanisLotu, birakilan: readonly BirakilanMiktar[], { pay, miktar }: BirakilanMiktar): string {
  if (pay.tur === 'sayim') return `${karar} (${bindeMetni(miktar)} parça sayımda bulundu)`;
  if (pay.hal === 'kontrolsuz') return `${karar} · giriş kontrolsüz ${bindeMetni(miktar)}`;
  const birakilanMiktar = topla(birakilan);
  const belirsiz = enAz(enAz(lot.belirsiz, birakilanMiktar), birakilanMiktar - (enCokBirakilir(lot) - lot.belirsiz));
  return belirsiz > 0n ? `${karar} · çıkışı ayırt edilemeyen ${bindeMetni(belirsiz)} ${lot.birim} dahil` : karar;
}

// Serbest bırakmayan bir kararla (Hurda, Yeniden işle, İade) kapanışta: lotta, bırakan kararla kapanmış başka uygunsuzluğun bırakılmamış parçası.
export const baskasindanBirakilabilen = (
  lot: { partiId: number; lotNo: string | null; birim: string; paylar: readonly RedPayi[] }, adi: UygunsuzlukAdi, birakan: (kimlik: string) => boolean,
): string[] =>
  cumleler(lot.birim, lot.paylar.filter((p) => p.sahip !== null && birakan(p.sahip)), (p) => {
    const u = adi(p.sahip!);
    return u === null ? null : `${u.no} (${u.mrb}) ile serbest bırakılabilir, kırmızı kaldı.`;
  }).map((c) => `Lot ${lotAdi(lot)}: ${c}`);
