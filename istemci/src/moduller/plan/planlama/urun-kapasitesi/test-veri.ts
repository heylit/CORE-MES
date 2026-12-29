import type { KapasiteIstasyonu, KapasiteOperasyonu, KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { aydanSonra } from '#paylasilan/urun-kapasitesi.ts';

// Uydurma örnek veri (ORN-); sayılar elde denetlenebilsin diye yuvarlaktır: ayda 100 saat kapasite, parça başına 1 saat.
export const BU_AY = '2027-01';
export const AYLAR = Array.from({ length: 12 }, (_, i) => aydanSonra(BU_AY, i));
const hepsi = <T,>(x: T): T[] => AYLAR.map(() => x);
export const ayli = (d: Readonly<Record<number, number>>): number[] => AYLAR.map((_, i) => d[i] ?? 0);

export const istasyon = (p: Partial<KapasiteIstasyonu> & { id: number }): KapasiteIstasyonu => ({
  ad: `ORN İstasyon ${String(p.id)}`, kaynak: 'makine', kaynakSayisi: 2, takvimsiz: 0, neden: null, gun: hepsi(20), takvimDk: hepsi(7500), kapasiteDk: hepsi(6000), hizOrani: 1, olcum: null,
  tezgahGun: hepsi(40), bosCumartesi: hepsi(8), olcumSaat: null, ...p,
});
export const op = (opNo: number, istasyonId: number | null, adet: number[], p: Partial<KapasiteOperasyonu> = {}): KapasiteOperasyonu => ({
  anahtar: `r${String(opNo)}|${String(istasyonId)}`, opNo, ad: `İş ${String(opNo)}`, tur: 'rota', istasyonId, fason: false, terminGun: null, dkAdet: 60, ayarDk: null, cevrimdeParca: 1, birimDk: 60,
  adet, yukDk: adet.map((x) => x * 60), suresizAdet: 0, ...p,
});
export const urun = (id: number, acilmamis: number[], oplar: KapasiteOperasyonu[], p: Partial<KapasiteUrunu> = {}): KapasiteUrunu => ({
  id, kod: `ORN-${String(id)}`, ad: `Deneme parça ${String(id)}`, emirli: hepsi(0), acilmamis, gecikmis: 0, terminsiz: 0, sonraki: 0, taslak: 0, elleTaslak: 0, rotasizEmir: 0, rotaYok: false, altParcali: 0,
  serbestStok: 0, oplar, plan: null, aylik: AYLAR.map((ay, i) => { const adet = (p.emirli?.[i] ?? 0) + (acilmamis[i] ?? 0); return { ay, adet, gelen: adet }; }).filter((a) => a.adet > 0), ...p,
});
// Elle yazılmış plan: ay sırası -> yazılan adet; sipariş ürünün kendi adedidir.
export const planli = (u: KapasiteUrunu, yazilan: Readonly<Record<number, number>>, p: Partial<NonNullable<KapasiteUrunu['plan']>> = {}): KapasiteUrunu => {
  const gelen = new Map(u.aylik.map((a) => [a.ay, a.gelen]));
  const aylik = AYLAR.map((ay, i) => ({ ay, adet: yazilan[i] ?? 0, gelen: gelen.get(ay) ?? 0 })).filter((a) => a.adet > 0 || a.gelen > 0);
  return { ...u, aylik, plan: { surum: 3, yazan: 'ORN Planlamacı', yazildi: '2027-01-04T09:30:00+03:00', aylar: aylik, gec: hepsi(0), gecToplam: 0, tahmin: 0, plansiz: 0, eklenen: [], ...p } };
};
export const cevap = (urunler: KapasiteUrunu[], istasyonlar: KapasiteIstasyonu[], p: Partial<UrunKapasitesiCevabi> = {}): UrunKapasitesiCevabi => ({
  hesaplanan: '2027-01-05T08:00:00+03:00', buAy: BU_AY, ilkAy: BU_AY, aylar: AYLAR, etkinlik: 'hedef', gerceklesenAcik: true, kullanilabilirlik: 0.8, varsayilanOran: false, gizli: [], stokGorunur: true, yazabilir: true, planGizli: false,
  istasyonlar, urunler, ...p,
});
