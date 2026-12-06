import type { KmKarakteristiklerGovdesi, KmKarakteristikSinifi, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { RotaOperasyonu } from './gruplar.ts';

// 3848-1 karakteristik matrisi: satır balon (karakteristik), sütun rotanın operasyonu. Hücre: oluşturur (yeni alan), kontrol eder (bugünkü
// grup ataması, 3693). Özel karakteristik = CC ya da SC sınıflı ya da kritik işaretli balon.
// Hiçbir operasyona grup bağlı değilse (eski parça) kontrol bilinmez: "kontrol yok" uyarısı çıkmaz (grup panelindeki kuralla aynı).
export type MatrisHucresi = 'olusturur' | 'kontrol' | 'ikisi' | null;
export interface MatrisSatiri {
  no: number; nominal: string; tolerans: string | null; sinif: KmKarakteristikSinifi | null; kritik: boolean; ozel: boolean;
  olusturanOperasyonId: number | null; hucreler: Map<number, MatrisHucresi>; kontrolsuz: boolean;
  // Oluşturan operasyon rotanın yürürlükteki revizyonunda yoksa (rota değişti) hücrede görünmez; satır uyarı taşır.
  olusturanRotadaYok: boolean;
}
export interface Matris { satirlar: MatrisSatiri[]; atamaVar: boolean; ozelSayisi: number; kontrolsuzSayisi: number; eksikSayisi: number }

export function matrisKur(resim: KmResim, rota: readonly RotaOperasyonu[]): Matris {
  const kontrol = new Map<number, Set<number>>();
  let atamaVar = false;
  for (const g of resim.gruplar ?? []) {
    for (const o of g.operasyonlar) {
      atamaVar = true;
      for (const no of g.balonlar) { const s = kontrol.get(no) ?? new Set<number>(); s.add(o.operasyonId); kontrol.set(no, s); }
    }
  }
  const satirlar = [...resim.balonlar].sort((a, b) => a.no - b.no).map((b): MatrisSatiri => {
    const sinif = b.sinif ?? null;
    const olusturan = b.olusturanOperasyonId ?? null;
    const kontrolEden = kontrol.get(b.no) ?? new Set<number>();
    const hucreler = new Map<number, MatrisHucresi>(rota.map((o) => {
      const k = kontrolEden.has(o.operasyonId), u = olusturan === o.operasyonId;
      return [o.operasyonId, k && u ? 'ikisi' : k ? 'kontrol' : u ? 'olusturur' : null];
    }));
    const ozel = sinif !== null || b.kritik;
    return {
      no: b.no, nominal: b.nominal, tolerans: b.tolerans, sinif, kritik: b.kritik, ozel, olusturanOperasyonId: olusturan, hucreler,
      kontrolsuz: ozel && atamaVar && kontrolEden.size === 0,
      olusturanRotadaYok: olusturan !== null && !rota.some((o) => o.operasyonId === olusturan),
    };
  });
  return {
    satirlar, atamaVar, ozelSayisi: satirlar.filter((s) => s.ozel).length, kontrolsuzSayisi: satirlar.filter((s) => s.kontrolsuz).length,
    eksikSayisi: satirlar.filter((s) => s.kontrolsuz || s.olusturanRotadaYok).length,
  };
}

export type MatrisSuzgeci = 'eksik' | 'ozel' | 'hepsi';
// Eksik: kontrolsüz özel karakteristik ya da oluşturan operasyonu rotada olmayan satır.
export const sorunlu = (x: MatrisSatiri): boolean => x.kontrolsuz || x.olusturanRotadaYok;
export function matrisSuz(m: Matris, s: MatrisSuzgeci): MatrisSatiri[] {
  return s === 'hepsi' ? m.satirlar : m.satirlar.filter((x) => (s === 'ozel' ? x.ozel : sorunlu(x)));
}

// Düzenleme taslağı balon numarasıyla tutulur; kayıtlı hâlden farkı yoksa kaydetme kapalıdır.
// 4207 madde 2: CC emniyet, KK müşteri kritik, SC önemli, IC iç önemli; boş standart.
export const SINIF_LISTESI: readonly KmKarakteristikSinifi[] = ['CC', 'KK', 'SC', 'IC'];
export const SINIF_BASLIKLARI: Readonly<Record<KmKarakteristikSinifi, string>> = { CC: 'emniyet', KK: 'müşteri kritik', SC: 'önemli', IC: 'iç önemli' };
export const sinifBasligi = (s: string): string | null => (ozelSinifMi(s) ? SINIF_BASLIKLARI[s as KmKarakteristikSinifi] : null);
export const ozelSinifMi = (s: string | null): boolean => s !== null && (SINIF_LISTESI as readonly string[]).includes(s);

// Sınıf hücreye yazıldığı gibi tutulur (listede olmayan değer hücre hatasıdır); geçersiz op NaN olur ve hata verir.
// olusturanYazi: rotada bulunamayan elle yazım (kimlik NaN); hücre onu gösterir, gövdeye girmez.
export interface KarakteristikTaslagi { no: number; sinif: string | null; olusturanOperasyonId: number | null; olusturanYazi?: string }
export const taslakKur = (resim: KmResim): KarakteristikTaslagi[] =>
  [...resim.balonlar].sort((a, b) => a.no - b.no).map((b) => ({ no: b.no, sinif: b.sinif ?? null, olusturanOperasyonId: b.olusturanOperasyonId ?? null }));
export const taslakDegisti = (resim: KmResim, t: readonly KarakteristikTaslagi[]): boolean => JSON.stringify(taslakKur(resim)) !== JSON.stringify(t);

// Gövde yalnız dolu satırları taşır: listede olmayanın tanımı sunucuda kalkar.
export const karakteristikGovdesi = (surum: number, planSurum: number, t: readonly KarakteristikTaslagi[]): KmKarakteristiklerGovdesi => ({
  surum, planSurum, karakteristikler: t.filter((x) => x.sinif !== null || x.olusturanOperasyonId !== null)
    .map((x) => ({ no: x.no, sinif: x.sinif as KmKarakteristikSinifi | null, olusturanOperasyonId: x.olusturanOperasyonId })),
});

// 4207 dilim 6a: hücre içi düzenlemede listede olmayan değer yazılabilir (ortak hücre düzeni); kayıttan önce hücre hatası olur.
export interface KarakteristikHatasi { sinif?: string; olusturan?: string }
export function karakteristikHatalari(t: KarakteristikTaslagi, rotaIdleri: ReadonlySet<number>, kayitliOp: number | null): KarakteristikHatasi {
  const h: KarakteristikHatasi = {};
  if (t.sinif !== null && !ozelSinifMi(t.sinif)) h.sinif = 'Listeden seçin (CC, KK, SC, IC) ya da boş bırakın.';
  // Rotadan kalkmış ama kayıtlı oluşturan op değişmeden kalabilir (matris "Rotada yok" der); yeni yazılan rotada olmalı.
  if (t.olusturanOperasyonId !== null && t.olusturanOperasyonId !== kayitliOp && !rotaIdleri.has(t.olusturanOperasyonId)) h.olusturan = 'Rotadaki bir operasyonu seçin.';
  return h;
}
