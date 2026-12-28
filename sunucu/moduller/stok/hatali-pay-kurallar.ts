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

// Payın her kalemi lotun tek satırından, yetenlerin en çoğundan alınır. Lotta hiç olmayan malzeme (lot dışı girdi) paya girmez; lotta olup
// yetmeyen varsa hiçbiri alınmaz: yarım pay, kararın düşümünü ikiye bölerdi.
export function payKalemleri(pay: readonly GirdiPayi[], satirlar: readonly LotSatiri[], lotMalzemeleri: ReadonlySet<number>): { kalemler: PayKalemi[] } | { eksik: number } {
  const kalemler: PayKalemi[] = [];
  for (const k of payBirlesik(pay)) {
    if (!lotMalzemeleri.has(k.malzemeId)) continue;
    const satir = satirlar.filter((b) => b.malzemeId === k.malzemeId && b.statuId === k.statuId && b.miktar >= k.miktar)
      .reduce<LotSatiri | null>((en, b) => (en === null || b.miktar > en.miktar ? b : en), null);
    if (satir === null) return { eksik: k.malzemeId };
    kalemler.push({ malzemeId: k.malzemeId, partiId: satir.partiId, konumId: satir.konumId, statuId: k.statuId, kalite: satir.kaliteDurumu, miktar: k.miktar });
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
