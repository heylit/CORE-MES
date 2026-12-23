// 4827: ekranda ve depo işinde yazılan tek fazla sayısı. Stoğa girmeden bildirilen parça adettir; siparişin birimi de adetse aynı sayıya
// eklenir, değilse (kg, metre) toplanamaz ve `ayrica` ile kendi biriminde yazılır. Fazla yoksa null.
export interface FazlaMiktari { miktar: string; birim: string; ayrica: number }
const ADET_BIRIMLERI: readonly string[] = ['adet', 'ad'];
export const adetBirimiMi = (birim: string): boolean => ADET_BIRIMLERI.includes(birim.trim().toLocaleLowerCase('tr-TR'));

export function fazlaMiktari(o: { fazla: string | null; bildirilen: number; birim: string }): FazlaMiktari | null {
  if (o.fazla === null) return o.bildirilen > 0 ? { miktar: String(o.bildirilen), birim: 'adet', ayrica: 0 } : null;
  if (!adetBirimiMi(o.birim)) return { miktar: o.fazla, birim: o.birim, ayrica: o.bildirilen };
  return { miktar: String(Number((Number(o.fazla) + o.bildirilen).toFixed(4))), birim: o.birim, ayrica: 0 };
}

const sayi = (m: string | number): string => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 4 });
export function fazlaMetni(o: { fazla: string | null; bildirilen: number; birim: string; durum: 'acik' | 'kabul' | 'karsilastirilamadi' }): string {
  const m = fazlaMiktari(o);
  if (m === null) return 'Fazla karşılaştırılamadı';
  const ek = m.ayrica > 0 ? `, +${sayi(m.ayrica)} adet bildirildi` : '';
  return `Fazla +${sayi(m.miktar)} ${m.birim}${ek}${o.durum === 'kabul' ? ', kabul edildi' : ''}`;
}

// Fasona gönderilebilenden fazla giden: satın alma siparişi ve üretim emrinin adımı aynı yazıyı basar.
export const gidisFazlasiMetni = (g: { fazla: number; onay: object | null }): string => `Gidişte fazla +${sayi(g.fazla)} adet${g.onay === null ? '' : ', kabul edildi'}`;
export const gidisFazlasiAciklamasi = (g: { gonderilebilir: number; giden: number; onay: { kisiAd: string | null } | null }, onayZamani: string | null): string =>
  `Gönderilebilen ${sayi(g.gonderilebilir)}, giden ${sayi(g.giden)}. ${g.onay === null ? '' : `Onaylayan: ${[g.onay.kisiAd, onayZamani].filter(Boolean).join(', ')}. `}Önceki adımın sayımı girilince kalkar.`;
