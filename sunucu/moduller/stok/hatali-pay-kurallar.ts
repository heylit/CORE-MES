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
export interface HataliPaySatiri { konum: { karantina: boolean; kalite: boolean; ad: string | null } | null; yolda: { no: string; hedef: string | null } | null }
export function hataliYeriSec(satirlar: readonly HataliPaySatiri[]): HataliYeri {
  const yerler = satirlar.map(({ konum, yolda }): HataliYeri => {
    if (konum === null) return { durum: 'ayrilmadi', ad: null, hedef: null, teslimNo: null };
    if (yolda !== null) return { durum: 'yolda', ad: konum.ad, hedef: yolda.hedef, teslimNo: yolda.no };
    return { durum: konum.karantina ? 'karantinada' : konum.kalite ? 'kalitede' : 'istasyonda', ad: konum.ad, hedef: null, teslimNo: null };
  });
  const sira = (y: HataliYeri): number => HATALI_YERLERI.indexOf(y.durum);
  return yerler.reduce((uzak, y) => (sira(y) < sira(uzak) ? y : uzak));
}
