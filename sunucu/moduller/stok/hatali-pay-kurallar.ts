import { HATALI_YERLERI, type HataliYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';

export interface GirdiPayi { malzemeId: number; statuId: number | null; miktar: bigint }
export interface PayKalemi { malzemeId: number; partiId: number; konumId: number; statuId: number | null; kalite: KaliteDurumu; miktar: bigint }
export interface LotSatiri { malzemeId: number; partiId: number; konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }

// Planda aynı malzeme ve statü hem girdi hem taşınan olarak geçebilir; sayım ikisini mahsupla tek düşer: pay en büyüğüdür.
export function payBirlesik(pay: readonly GirdiPayi[]): GirdiPayi[] {
  const kalemler = new Map<string, GirdiPayi>();
  for (const k of pay) {
    const a = `${String(k.malzemeId)}|${String(k.statuId)}`;
    if ((kalemler.get(a)?.miktar ?? 0n) < k.miktar) kalemler.set(a, k);
  }
  return [...kalemler.values()].filter((k) => k.miktar > 0n);
}

export const ayniSatir = (k: PayKalemi, b: LotSatiri): boolean => k.malzemeId === b.malzemeId && k.statuId === b.statuId && k.partiId === b.partiId && k.konumId === b.konumId && k.kalite === b.kaliteDurumu;

// Ayrılan parçayla birlikte tutulan malzemenin hareketi böyle biter: ana parça da işin öteki lotundan gelebilir, lotu ikisini ayırt etmez.
export const BIRLIKTE_TUTULDU = ' · parçayla birlikte tutuldu';
// Ayrılan `adet` parçanın `red` kadarı kırmızı, kalanı değildir.
export interface KarmaPay { red: bigint; adet: bigint }
// 5753: kilogramdan adede geçerken ve lot bölünürken oluşan en çok fark (binde).
export const YUVARLAMA = 3n;
// Adımın payından parçanın kendisi ve ona takılan. Takılan lotun malzemesi değildir; aynı malzemedense (iki dal bir malzemeden, ya da malzeme adımda
// yeniden giriyor) o hâli lotta hiç yoktur. Lotta işlenmiş parça durmuyorsa bulunmayan hâl takılan değil, eksiktir.
export function payAyrimi(pay: readonly GirdiPayi[], satirlar: readonly LotSatiri[], lotMalzemeleri: ReadonlySet<number>): { kendi: GirdiPayi[]; takilan: GirdiPayi[] } {
  const birlesik = payBirlesik(pay), lotta = (k: GirdiPayi): boolean => satirlar.some((b) => b.malzemeId === k.malzemeId && b.statuId === k.statuId && b.miktar > 0n);
  const islenmisVar = birlesik.some((k) => k.statuId !== null && lotta(k));
  const takilanMi = (k: GirdiPayi): boolean => !lotMalzemeleri.has(k.malzemeId) || (islenmisVar && !lotta(k));
  return { kendi: birlesik.filter((k) => !takilanMi(k)), takilan: birlesik.filter(takilanMi) };
}

// Payın her kalemi lotun yeten tek satırından alınır. Lotta hiç olmayan malzeme (lot dışı girdi) paya girmez; lotta olup
// yetmeyen varsa hiçbiri alınmaz: yarım pay, kararın düşümünü ikiye bölerdi.
// donen: parçanın az önce geri geldiği satırlar; pay onlardan alınır, tek satıra sığmıyorsa hepsinden. Bilinmiyorsa reddedilen ve kararını bekleyen en sona kalır: yanında duran
// reddedilenler hatalı diye çıksaydı onların yerine serbest kalan ilerlerdi.
// kirmizi: bölünmüş işte ayrılan parçanın kırmızı olup olmadığı biliniyorsa önce öyle olandan alınır; ikisine yayılan pay (5686)
// iki satırdan, her birinin kendi adedi kadar. yedek: bölünmüş işin öteki lotlarındaki parçası; aranan kalite lotta yetmiyorsa oradan alınır.
const ONCELIK: readonly KaliteDurumu[] = ['serbest', 'sartli', 'karar_bekliyor', 'red'];
export function payKalemleri(pay: readonly GirdiPayi[], satirlar: readonly LotSatiri[], lotMalzemeleri: ReadonlySet<number>, donen: readonly PayKalemi[] = [], kirmizi: boolean | KarmaPay | null = null, yedek: readonly LotSatiri[] = []): { kalemler: PayKalemi[] } | { eksik: number } {
  const kalemler: PayKalemi[] = [];
  const doneni = (b: LotSatiri): bigint => donen.reduce((t, d) => (ayniSatir(d, b) ? t + d.miktar : t), 0n);
  const dahaUygun = (a: LotSatiri, b: LotSatiri): boolean => {
    const once = doneni(a) - doneni(b);
    if (once !== 0n) return once > 0n;
    const sira = ONCELIK.indexOf(a.kaliteDurumu) - ONCELIK.indexOf(b.kaliteDurumu);
    return sira === 0 ? a.miktar > b.miktar : sira < 0;
  };
  for (const k of payBirlesik(pay)) {
    if (!lotMalzemeleri.has(k.malzemeId)) continue;
    const icinden = (xs: readonly LotSatiri[], miktar: bigint, red: boolean | null): LotSatiri | null => xs
      .filter((b) => b.malzemeId === k.malzemeId && b.statuId === k.statuId && b.miktar >= miktar && (red === null || (b.kaliteDurumu === 'red') === red))
      .reduce<LotSatiri | null>((en, b) => (en === null || dahaUygun(b, en) ? b : en), null);
    const yeten = (miktar: bigint, red: boolean): LotSatiri | null => icinden(satirlar, miktar, red) ?? icinden(yedek, miktar, red);
    // Parçanın döndüğü satır biliniyorsa kalitesi aranmaz: pay parçanın kendisidir.
    const donenVar = satirlar.some((b) => b.malzemeId === k.malzemeId && b.statuId === k.statuId && doneni(b) > 0n);
    const ekle = (satir: LotSatiri, miktar: bigint): unknown => kalemler.push({ malzemeId: k.malzemeId, partiId: satir.partiId, konumId: satir.konumId, statuId: k.statuId, kalite: satir.kaliteDurumu, miktar });
    if (kirmizi !== null && typeof kirmizi !== 'boolean' && !donenVar) {
      const enAz = (n: bigint): bigint => (n > YUVARLAMA ? n - YUVARLAMA : 1n), payi = (k.miktar * kirmizi.red) / kirmizi.adet;
      const [kirmizisi, oteki] = [yeten(enAz(payi), true), yeten(enAz(k.miktar - payi), false)];
      // Lot bölünürken aşağı yuvarlanmış satır payından birkaç binde az olabilir: eksiği öteki satırdan tamamlanır.
      const red = oteki !== null && k.miktar - payi > oteki.miktar ? k.miktar - oteki.miktar : kirmizisi !== null && payi > kirmizisi.miktar ? kirmizisi.miktar : payi;
      if (payi > 0n && payi < k.miktar && kirmizisi !== null && oteki !== null && red <= kirmizisi.miktar && k.miktar - red <= oteki.miktar) {
        ekle(kirmizisi, red);
        ekle(oteki, k.miktar - red);
        continue;
      }
    }
    const oylesi = typeof kirmizi === 'boolean' && !donenVar ? yeten(k.miktar, kirmizi) : null;
    const satir = oylesi ?? icinden(satirlar, k.miktar, null) ?? (donenVar ? null : icinden(yedek, k.miktar, null));
    // Aranan kalitede payından birkaç binde az kaldıysa parça odur (5770): öteki kaliteden alınsaydı kırmızı yerine sağlam ayrılırdı.
    const yakin = typeof kirmizi === 'boolean' && !donenVar && oylesi === null && satir !== null && k.miktar > 2n * YUVARLAMA ? yeten(k.miktar - YUVARLAMA, kirmizi) : null;
    if (yakin !== null) {
      ekle(yakin, yakin.miktar);
      continue;
    }
    if (satir === null) {
      // Pay tek satıra sığmıyorsa önce döndüğü satırlardan, kalanı aynı yerdeki öteki satırlardan dolar: bir kısmı kırmızı lotun hepsi ayrılınca pay eksik
      // değildir (5722). Kararını bekleyen satır başka parçanındır, ondan alınmaz.
      let kalan = k.miktar;
      const sirali = satirlar.filter((b) => b.malzemeId === k.malzemeId && b.statuId === k.statuId).sort((a, b) => (dahaUygun(a, b) ? -1 : 1));
      const alinan = sirali.map(() => 0n);
      for (const pay of [doneni, (b: LotSatiri): bigint => (b.kaliteDurumu === 'karar_bekliyor' || b.konumId !== sirali[0]!.konumId ? 0n : b.miktar)]) for (const [i, b] of sirali.entries()) {
        const bosta = b.miktar - alinan[i]!, enCok = pay(b) < bosta ? pay(b) : bosta, al = enCok < kalan ? enCok : kalan;
        kalan -= al;
        alinan[i]! += al;
      }
      if (kalan > 0n) return { eksik: k.malzemeId };
      for (const [i, b] of sirali.entries()) if (alinan[i]! > 0n) ekle(b, alinan[i]!);
      continue;
    }
    ekle(satir, k.miktar);
  }
  return { kalemler };
}

// Bir kısmına karar: ayrılanın payı adet oranındadır, bölünmeyen artık kalanda durur; ikisinin toplamı bütündür. Aynı parça iki yerdeyse
// ayrılan, satırların verildiği sırayla dolar: yer başına bölünseydi iki yerde yarım parça kalırdı.
export function payBolustur(kalemler: readonly PayKalemi[], ayrilan: number, kalan: number): { ayrilan: PayKalemi[]; kalan: PayKalemi[] } {
  const anahtar = (k: PayKalemi): string => `${String(k.malzemeId)}|${String(k.statuId)}`;
  const aranan = new Map<string, bigint>();
  for (const k of kalemler) aranan.set(anahtar(k), (aranan.get(anahtar(k)) ?? 0n) + k.miktar);
  for (const [a, toplam] of aranan) aranan.set(a, (toplam * BigInt(ayrilan)) / BigInt(ayrilan + kalan));
  const pay = kalemler.map((k) => {
    const eksik = aranan.get(anahtar(k))!;
    const miktar = eksik < k.miktar ? eksik : k.miktar;
    aranan.set(anahtar(k), eksik - miktar);
    return { ...k, miktar };
  });
  return { ayrilan: pay.filter((k) => k.miktar > 0n), kalan: kalemler.map((k, i) => ({ ...k, miktar: k.miktar - pay[i]!.miktar })).filter((k) => k.miktar > 0n) };
}

// Kaliteye giden teslimin kaynak kimliği: kayıt, kaçıncı gönderiş, parçanın kaçıncı girdisi. Kişinin gönderdiği teslim "kisi:" ile başlar, karışmaz.
export const hataliTeslimKimligi = (kayitId: number, sira: number, kalem: number): string => `hatali:${String(kayitId)}:${String(sira)}:${String(kalem)}`;
export function hataliTeslimininKaydi(kaynakKimligi: string): number | null {
  const b = /^hatali:(\d+):\d+:\d+$/.exec(kaynakKimligi);
  return b === null ? null : Number(b[1]);
}
// konum null: pay henüz hatalı lotuna geçmedi. yolda: parça bu yerden gönderildi, alınmadı.
export interface HataliPaySatiri { konum: { karantina: boolean; kalite: boolean; ad: string | null } | null; yolda: { id: number; surum: number; no: string; hedef: string | null; zaman: string } | null; alinma: string | null }
export function hataliYeriSec(satirlar: readonly HataliPaySatiri[]): HataliYeri {
  const yerler = satirlar.map(({ konum, yolda, alinma }): HataliYeri => {
    if (konum === null) return { durum: 'ayrilmadi', ad: null, hedef: null, teslimNo: null, zaman: null, teslim: null };
    if (yolda !== null) return { durum: 'yolda', ad: konum.ad, hedef: yolda.hedef, teslimNo: yolda.no, zaman: yolda.zaman, teslim: { id: yolda.id, surum: yolda.surum } };
    const kalitede = konum.karantina || konum.kalite;
    return { durum: konum.karantina ? 'karantinada' : konum.kalite ? 'kalitede' : 'istasyonda', ad: konum.ad, hedef: null, teslimNo: null, zaman: kalitede ? alinma : null, teslim: null };
  });
  const sira = (y: HataliYeri): number => HATALI_YERLERI.indexOf(y.durum);
  return yerler.reduce((uzak, y) => (sira(y) < sira(uzak) ? y : uzak));
}

// Karardan sonra parçayı götüren teslim; kaliteye gidenden ayrıdır, hedefi rotadaki istasyondur.
export const kararTeslimKimligi = (kayitId: number, sira: number, kalem: number): string => `karar:${String(kayitId)}:${String(sira)}:${String(kalem)}`;
// Kararın sayımı parçanın istasyonunda yazılır; parça başka yerdeyse (kalite, karantina) sayımdan sonra oraya döner. yerler: parçanın durduğu
// yerlerde kaçar adet olduğu. Bölünmeyen artık istasyonda kalır.
export function yerAdetleri(duran: readonly PayKalemi[], adet: number, istasyonKonumId: number): { konumId: number; adet: number }[] {
  const ilk = duran[0];
  if (ilk === undefined) return [];
  const satirlar = duran.filter((k) => k.malzemeId === ilk.malzemeId && k.statuId === ilk.statuId);
  const toplam = satirlar.reduce((t, k) => t + k.miktar, 0n);
  const yerler = new Map<number, bigint>();
  for (const k of satirlar) yerler.set(k.konumId, (yerler.get(k.konumId) ?? 0n) + k.miktar);
  return [...yerler].flatMap(([konumId, miktar]) => {
    const pay = Number((miktar * BigInt(adet)) / toplam);
    return konumId === istasyonKonumId || pay === 0 ? [] : [{ konumId, adet: pay }];
  });
}
export const kalemAnahtari = (k: { malzemeId: number; statuId: number | null }): string => `${String(k.malzemeId)}|${String(k.statuId)}`;
// Kararın sayımından çıkan parça: geri konan pay ile sayımın lotta yaptığı değişimin toplamı. Adım hâl veriyorsa pay düşer, yeni hâl girer;
// vermiyorsa pay olduğu gibi kalır.
export function sayimdanCikan(donen: readonly GirdiPayi[], once: ReadonlyMap<string, bigint>, sonra: readonly LotSatiri[]): GirdiPayi[] {
  const cikan = new Map<string, GirdiPayi>();
  const ekle = (k: { malzemeId: number; statuId: number | null }, miktar: bigint): void => {
    cikan.set(kalemAnahtari(k), { malzemeId: k.malzemeId, statuId: k.statuId, miktar: (cikan.get(kalemAnahtari(k))?.miktar ?? 0n) + miktar });
  };
  for (const k of donen) ekle(k, k.miktar);
  for (const k of sonra) ekle(k, k.miktar);
  return [...cikan].flatMap(([a, k]) => { const miktar = k.miktar - (once.get(a) ?? 0n); return miktar > 0n ? [{ ...k, miktar }] : []; });
}
