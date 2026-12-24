import { karisirMi, serbestYiginMi, yiginAnahtari, type SayimYigini } from '#paylasilan/sayim-yigini.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { bindenMetin } from './kurallar.ts';

// 4997: sayımın saf kuralları; miktarlar binde.
// Aynı lotta bir durum artı öteki eksi çıktıysa parça başka durumda sayılmış olabilir: farklar eşiğe bakılmadan onaya gider. Toplam da
// tutuyorsa sayım yazılamaz, kalite kararı ya da statü değişikliği gerekir. Lotsuz fark varsa malzemenin bütün lotları birlikte bakılır.
// eksiKapanisi (5013): işlem görmüş eksi satırı 0'a getiren miktar. O kadarı sayılmış parça değildir, başka durumdaki eksiği karşılamaz.
type SayilanFark = SayimYigini & { fark: bigint; eksiKapanisi?: bigint };
export function durumKaymasi(farklar: readonly SayilanFark[]): { ters: Set<string>; yalnizRet: Set<string> } {
  const dolu = farklar.filter((f) => f.fark !== 0n);
  const lotsuz = new Set(dolu.filter((f) => f.partiId === null).map((f) => f.malzemeId));
  const gruplar = new Map<string, SayilanFark[]>();
  for (const f of dolu) {
    const k = lotsuz.has(f.malzemeId) ? String(f.malzemeId) : `${String(f.malzemeId)}:${String(f.partiId)}`;
    gruplar.set(k, [...(gruplar.get(k) ?? []), f]);
  }
  const ters = new Set<string>(), yalnizRet = new Set<string>();
  for (const g of gruplar.values()) {
    if (!g.some((f) => f.fark > 0n) || !g.some((f) => f.fark < 0n) || g.every(serbestYiginMi)) continue;
    const parca = (f: SayilanFark): bigint => f.fark - (f.eksiKapanisi ?? 0n);
    const tutuyor = g.reduce((t, f) => t + parca(f), 0n) === 0n;
    for (const f of g) { ters.add(yiginAnahtari(f)); if (tutuyor && parca(f) !== 0n) yalnizRet.add(yiginAnahtari(f)); }
  }
  return { ters, yalnizRet };
}

// Onayda satırın kalacağı miktar: işlem görmüş ya da serbest olmayan satır yola çıkan payın altına ya da eksiye inmez. Serbest satır sayımdan
// sonraki hareketle eksiye inebilir (1279 a).
export const onaydaYetmezMi = (y: Pick<SayimYigini, 'statuId' | 'kaliteDurumu'>, g: { bakiye: bigint; yolda: bigint; fark: bigint }): boolean =>
  !serbestYiginMi(y) && g.fark < 0n && g.bakiye + g.fark < (g.yolda > 0n ? g.yolda : 0n);

const KALITE_ADI: Readonly<Record<KaliteDurumu, string>> = { serbest: 'Serbest', karar_bekliyor: 'Karar bekliyor', sartli: 'Şartlı', red: 'Red' };
export const yiginAdi = (y: Pick<SayimYigini, 'statuId' | 'kaliteDurumu'>, statuAdlari: ReadonlyMap<number, string>): string => {
  const statu = y.statuId === null ? null : statuAdlari.get(y.statuId) ?? 'İşlem görmüş';
  if (statu === null) return KALITE_ADI[y.kaliteDurumu];
  return y.kaliteDurumu === 'serbest' ? statu : `${statu} · ${KALITE_ADI[y.kaliteDurumu]}`;
};

export const bekleyenFarkEngeli = (ad: string, durum: string): string => `${ad}: bu gözde "${durum}" parçanın onay bekleyen sayım farkı var; önce o karara bağlanır.`;
export const birlikteSayimEngeli = (ad: string, durum: string): string => `${ad}: aynı gözde "${durum}" parçası da var; ikisini aynı kayıtta sayın.`;
// 5013: eksiye düşmüş işlem görmüş satırın sayılmama nedeni; miktar söylenmez (kör sayım).
export const EKSI_TESLIM_BEKLIYOR = 'teslim alınmamış parça var; önce parça teslim alınır.';
export const eksiAdimBekliyor = (emirNo: string, opNo: number): string => `${emirNo} açık; OP ${String(opNo)} sayımı bu satırı kapatır.`;
export const eksiParcaBekliyor = (emirNo: string, konumKod: string): string => `${emirNo} işinin parçası ${konumKod} yerinde duruyor; teslim alınınca bu satır kapanır.`;
export const eksiYiginEngeli = (ad: string, durum: string, neden: string): string => `${ad} (${durum}) sayılmaz: ${neden}`;
export const EKSI_DEGISTI_ENGELI = 'Sayımdan sonra eksiye düşmüş satırın miktarı değişti; farkı reddedip gözü yeniden saydırın.';
export const eksiOnayEngeli = (neden: string): string => `Sayımdan sonra durum değişti: ${neden} Farkı reddedin.`;
export const azOnceCiktiEngeli = (ad: string): string =>
  `${ad}: işlem görmüş ya da kararı bekleyen parçası bu gözden az önce çıktı; onu katmadan yeniden sayın. Fazla yine çıkarsa 10 dakika sonra kaydedin.`;
export const FASON_SAYIM_ENGELI = 'Fasondaki ve yoldaki işlem görmüş ya da kararı bekleyen parça sayılmaz; adedi gidiş ve dönüş fişleri belirler.';
export const fasonFazlasiEngeli = (ad: string): string => `${ad}: burada işlem görmüş ya da kararı bekleyen parçası da var; onu katmadan sayın, fazlası yazılmaz.`;
export const SAYIM_DEGISTI = 'Sayım sırasında bu gözün stoğu değişti; gözü yeniden açıp sayın.';
export const YALNIZ_RET_ENGELI = 'Toplam aynı, parça başka durumda: kalite kararı ya da statü değişikliği gerekir. Farkı reddedin.';
export const KARAR_DEGISTI_ENGELI = 'Sayımdan sonra bu parçanın kalite kararı değişti; farkı reddedip gözü yeniden saydırın.';
export const ONAYDA_YETMEZ_ENGELI = 'Sayımdan sonra parça bu gözden çıktı ya da yola verildi; eksik yazılırsa satır eksiye iner. Farkı reddedip gözü yeniden saydırın.';

export interface SayimOlayi extends SayimYigini { konumId: number; konumKod: string; fark: bigint; tarih: string | null }
export interface SayimNotuBaglami {
  // Lotun öteki bekleyen farkları ve yazılmış sayım hareketleri.
  olaylar: readonly SayimOlayi[];
  // Lotun red ya da kararı bekleyen bakiyeleri (bütün gözler).
  kararli: readonly (SayimYigini & { konumKod: string; miktar: bigint })[];
  yolda: bigint; ayrilan: bigint; kalan: bigint | null; eskiYontem: boolean; statuAdlari: ReadonlyMap<number, string>;
}
const m = (x: bigint): string => bindenMetin(x < 0n ? -x : x).replace('.', ',');
// Onaylayana gösterilen notlar; sayan kişi görmez.
export function sayimFarkiNotlari(f: SayimOlayi & { yalnizRet: boolean; eksiKapanisi?: boolean }, b: SayimNotuBaglami): string[] {
  const notlar: string[] = [];
  if (f.yalnizRet) notlar.push('Toplam aynı, parça başka durumda: kalite kararı ya da statü değişikliği gerekir. Bu fark onaylanmaz.');
  if (f.eksiKapanisi === true) notlar.push('Eksi satır kapatılıyor: satır sayılan miktara getirilir.');
  for (const o of b.olaylar) {
    if (!karisirMi(f, o) || (f.fark > 0n) === (o.fark > 0n)) continue;
    if ((f.partiId === null || o.partiId === null) && o.konumId !== f.konumId) continue;
    notlar.push(`Aynı parçada ters fark: ${o.konumKod}, ${yiginAdi(o, b.statuAdlari)}, ${m(o.fark)} ${o.fark > 0n ? 'fazla' : 'eksik'} (${o.tarih ?? 'onay bekliyor'}).`);
  }
  if (serbestYiginMi(f) && f.fark > 0n) {
    for (const k of b.kararli) notlar.push(`Bu lotun ${k.konumKod} gözünde ${m(k.miktar)} "${yiginAdi(k, b.statuAdlari)}" parçası var; sayılan parça o olabilir.`);
  }
  if (b.yolda > 0n) notlar.push(b.eskiYontem ? `Gözden ${m(b.yolda)} parça gönderildi, alınmadı; bu sayım onu düşmeden hesaplandı.` : `Gözden ${m(b.yolda)} parça gönderildi, alınmadı.`);
  if (f.fark < 0n && b.ayrilan > 0n) {
    if (b.kalan !== null && b.kalan < b.ayrilan) notlar.push('Onaydan sonra kalan, emirlere ayrılana yetmez.');
    notlar.push('Parça işin kaybıysa reddedip üretimde hurda yazın. Onaylarsanız stoktan düşer; hurda ayrıca yazılmaz, bulunursa yeniden sayılır.');
  }
  return notlar;
}
