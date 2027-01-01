// Eksi onayı ve kalite: serbest olmayan parça eksiye düşmez, kalite kararı alan parça geri almayla sağlam olarak dönmez.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin } from './ortak.ts';

const KALITE_ADI: Readonly<Record<KaliteDurumu, string>> = { serbest: 'serbest', karar_bekliyor: 'kalite kararı bekleyen', sartli: 'şartlı kabul', red: 'red' };
export const birimli = (miktar: bigint, birim: string | null): string => `${bindenMetin(miktar).replace('.', ',')} ${birim ?? 'adet'}`;
const KARARI_ASMAZ = 'Eksi onayı kalite kararını aşmaz; serbest bırakma Kalite Merkezi kararıyla olur.';

// Red, karar bekleyen ve şartlı satırda sayı kararın sayısıdır; kararda olmayan parça oradan düşmez.
export function serbestOlmayanEksiEngeli(g: { kalite: KaliteDurumu; mevcut: string; miktar: string; birim: string | null; eylem: 'çıkarılamaz' | 'geri alınamaz' }): string | null {
  const olan = binde(g.mevcut), istenen = binde(g.miktar);
  if (g.kalite === 'serbest' || olan >= istenen) return null;
  return `Bu gözde bu lottan ${birimli(olan > 0n ? olan : 0n, g.birim)} ${KALITE_ADI[g.kalite]} stok var, ${birimli(istenen, g.birim)} ${g.eylem}. Eksi onayı yalnız serbest stokta geçer.`;
}

// Kaliteyi değiştiren hareketin uçları; konumu olmayan uç null'dur.
export interface KaliteHareketi { id: number; geriAlinanId: number | null; miktar: string; kaynak: KaliteDurumu | null; hedef: KaliteDurumu | null }
// Bu hareketten sonra serbestlikten çıkıp geri dönmemiş miktar. Eskiden de serbest olmayan varsa sonradan bırakılan önce ondan sayılır: aksi,
// eski parçanın bırakılmasını yeni reddin yerine koyar. Stoktan çıkan red parça serbestliğe dönmüş sayılmaz.
export function sonradanKararAlan(hareketler: readonly KaliteHareketi[], sonra: number): bigint {
  let eski = 0n, yeni = 0n;
  const disinda = (q: KaliteDurumu | null): boolean => q !== null && q !== 'serbest';
  for (const h of [...hareketler].sort((a, b) => a.id - b.id)) {
    const m = binde(h.miktar);
    if (disinda(h.hedef) && !disinda(h.kaynak)) {
      if (h.geriAlinanId !== null && h.kaynak === null) {
        // Stoktan çıkmış parçanın dönüşü yeni karar değildir; sonradan çıkan zaten sayılıdır.
        if (h.geriAlinanId <= sonra) eski += m;
      } else if (h.id > sonra) yeni += m; else eski += m;
    } else if (disinda(h.kaynak) && !disinda(h.hedef)) {
      if (h.id > sonra && h.hedef === null && h.geriAlinanId === null) continue;
      const eskiden = eski < m ? eski : m;
      eski -= eskiden;
      yeni = yeni > m - eskiden ? yeni - (m - eskiden) : 0n;
    }
  }
  return yeni;
}
// Bu hareketten sonra yazılmış, geri alınmamış kalite hareketleri; ucu olmayan, parçanın stoktan çıktığını ya da döndüğünü gösterir.
export function kararHareketleri(hareketler: readonly KaliteHareketi[], sonra: number): KaliteHareketi[] {
  const geriAlinan = new Set(hareketler.map((h) => h.geriAlinanId));
  return hareketler.filter((h) => h.id > sonra && h.geriAlinanId === null && !geriAlinan.has(h.id));
}
export const kararAlanEngeli = (miktar: bigint, birim: string | null): string | null => (miktar <= 0n ? null
  : `Bu hareketten sonra bu lottan ${birimli(miktar, birim)} reddedildi, karar bekliyor ya da şartlı kabul edildi; geri alma onu sağlam olarak geri koyardı. ${KARARI_ASMAZ}`);

// 5771: kırmızı parça doğmadan sayılıp hâlâ açık duran eksi. Geri alınan sayım en son sayılandır. Sağlam parça önce eskiyi kapatır; kırmızı parça
// eskisini beklettiği için önce yeniyi kapatmıştır.
export type EksiOlayi = 'eksi' | 'geri' | 'kapanis' | 'kirmizi';
export function kirmizidanOncekiEksi(olaylar: readonly { tur: EksiOlayi; miktar: bigint; sonra: boolean }[]): bigint {
  const acik = { eski: 0n, yeni: 0n };
  const dus = (sira: readonly ('eski' | 'yeni')[], miktar: bigint): void => {
    let kalan = miktar;
    for (const y of sira) {
      const m = kalan < acik[y] ? kalan : acik[y];
      acik[y] -= m;
      kalan -= m;
    }
  };
  for (const o of olaylar) {
    if (o.tur === 'eksi') acik[o.sonra ? 'yeni' : 'eski'] += o.miktar;
    else dus(o.tur === 'kapanis' ? ['eski', 'yeni'] : ['yeni', 'eski'], o.miktar);
  }
  return acik.eski;
}
