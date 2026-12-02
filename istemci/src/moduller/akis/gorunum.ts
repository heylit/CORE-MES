import type { BolumTuru } from '#paylasilan/sozlesme/akis.ts';

export const BOLUM_ADLARI: Record<BolumTuru, string> = {
  bekleme: 'Bekleme', hazirlik: 'Hazırlık', isleme: 'İşleme', duraklama: 'Duraklama', durus: 'Duruş', fason: 'Fasonda', sevk: 'Sevk bekleme',
};
export const BOLUM_SIRASI = Object.keys(BOLUM_ADLARI) as BolumTuru[];

// Dakikayı okunur süreye çevirir: 90 -> "1 sa 30 dk", 2900 -> "2 g 0 sa". Veri yoksa tire; sıfır uydurulmaz.
export function sureMetni(dk: number | null): string {
  if (dk === null) return '–';
  if (dk < 60) return `${dk.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} dk`;
  const toplamDk = Math.round(dk);
  const gun = Math.floor(toplamDk / 1440);
  const saat = Math.floor((toplamDk % 1440) / 60);
  const dakika = toplamDk % 60;
  return gun > 0 ? `${String(gun)} g ${String(saat)} sa` : `${String(saat)} sa ${String(dakika)} dk`;
}


// Şeridin zaman ekseni: bütün bölümlerin en erken başı ve en geç sonu; yüzdeye çevirir.
export function eksen(araliklar: readonly { baslangic: string; bitis: string }[]): { bas: number; bit: number; x: (z: string) => number } | null {
  if (araliklar.length === 0) return null;
  const bas = Math.min(...araliklar.map((a) => Date.parse(a.baslangic)));
  const bit = Math.max(...araliklar.map((a) => Date.parse(a.bitis)));
  const genislik = Math.max(1, bit - bas);
  return { bas, bit, x: (z: string) => ((Date.parse(z) - bas) / genislik) * 100 };
}


// 4079: süre bileşiminin parçaları, yolculuk sırasıyla. Hammadde ve sevk beklemesi emrin, öteki türler adımların toplamıdır.
export type DagilimTuru = 'hammadde' | BolumTuru;
export const DAGILIM_ADLARI: Record<DagilimTuru, string> = { hammadde: 'Hammadde bekleme', ...BOLUM_ADLARI };
export const DAGILIM_SIRASI: readonly DagilimTuru[] = ['hammadde', 'bekleme', 'hazirlik', 'isleme', 'duraklama', 'durus', 'fason', 'sevk'];
export type Dagilim = Record<DagilimTuru, number | null>;
export interface Parca { tur: DagilimTuru; dk: number; pay: number }

// Ölçülen ve sıfırdan büyük parçalar, toplam içindeki paylarıyla; hiç parça yoksa boş (çubuk çizilmez, "veri yok" yazılır).
export function parcalar(d: Dagilim): Parca[] {
  const dolu = DAGILIM_SIRASI.flatMap((tur) => { const dk = d[tur]; return dk !== null && dk > 0 ? [{ tur, dk }] : []; });
  const toplam = dolu.reduce((t, p) => t + p.dk, 0);
  return toplam === 0 ? [] : dolu.map((p) => ({ ...p, pay: p.dk / toplam }));
}

export const yuzdeMetni = (pay: number): string => `%${(pay * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;

// Emir yolculuğundan dağılım: liste satırındaki özetle aynı tanım (sunucu listeOzeti).
type AdimSureAlani = 'beklemeDk' | 'hazirlikDk' | 'islemeDk' | 'duraklamaDk' | 'durusDk' | 'fasonDk';
export function yolculukDagilimi(o: { hammaddeBekleme: { dk: number | null }; sevkBekleme: { dk: number | null } }, adimlar: readonly Record<AdimSureAlani, number | null>[]): Dagilim {
  const topla = (alan: AdimSureAlani): number | null => {
    const d = adimlar.map((a) => a[alan]).filter((x): x is number => x !== null);
    return d.length === 0 ? null : d.reduce((t, x) => t + x, 0);
  };
  return {
    hammadde: o.hammaddeBekleme.dk, bekleme: topla('beklemeDk'), hazirlik: topla('hazirlikDk'), isleme: topla('islemeDk'),
    duraklama: topla('duraklamaDk'), durus: topla('durusDk'), fason: topla('fasonDk'), sevk: o.sevkBekleme.dk,
  };
}

// Adımın çubuğu: adımın kendi türleri (hammadde ve sevk yok); toplam, adımlar arası ölçek için.
export function adimParcalari(a: Record<AdimSureAlani, number | null>): { parcalar: Parca[]; toplam: number } {
  const p = parcalar({ hammadde: null, bekleme: a.beklemeDk, hazirlik: a.hazirlikDk, isleme: a.islemeDk, duraklama: a.duraklamaDk, durus: a.durusDk, fason: a.fasonDk, sevk: null });
  return { parcalar: p, toplam: p.reduce((t, x) => t + x.dk, 0) };
}
