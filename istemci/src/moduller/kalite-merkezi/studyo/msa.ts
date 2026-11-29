import type { KmMsaCalismasi, KmMsaDurumu, KmMsaGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';

// 3848-4 GRR çalışması ekranının saf kuralları. Hesap sunucudadır (kalite-merkezi/msa/kurallar.ts); ekran yalnız tabloyu tutar.
export type Olcumler = (number | null)[][][];
export const DURUM_ADI: Record<KmMsaDurumu, { metin: string; ton: 'tamam' | 'uyari' | 'hata' }> = {
  yeterli: { metin: 'Yeterli', ton: 'tamam' }, sartli: { metin: 'Şartlı', ton: 'uyari' }, yetersiz: { metin: 'Yetersiz', ton: 'hata' },
};
export const OPERATOR_HARFLERI = ['A', 'B', 'C'] as const;

// Boyut değişince var olan değerler yerinde kalır, yeni hücre boş açılır.
export function tabloKur(eski: Olcumler, operator: number, parca: number, tekrar: number): Olcumler {
  return Array.from({ length: operator }, (_, o) => Array.from({ length: parca }, (_, p) => Array.from({ length: tekrar }, (_, t) => eski[o]?.[p]?.[t] ?? null)));
}

// Hücre metni: virgül de ondalık ayırıcıdır; boş metin boş hücredir; sayı olmayan metin null döner ve hücre hatalı işaretlenir.
export function hucreOku(metin: string): { deger: number | null; hatali: boolean } {
  const m = metin.trim().replace(',', '.');
  if (m === '') return { deger: null, hatali: false };
  const d = Number(m);
  return Number.isFinite(d) && /^-?\d*\.?\d+$/.test(m) ? { deger: d, hatali: false } : { deger: null, hatali: true };
}
export const hucreMetni = (d: number | null): string => (d === null ? '' : String(d).replace('.', ','));

export const doluHucre = (o: Olcumler): number => o.flat(2).filter((v) => v !== null).length;
export const hucreSayisi = (o: Olcumler): number => o.flat(2).length;

export interface MsaTaslagi { id: number | null; surum: number | null; balonNo: number; alet: string; operatorler: string[]; parca: number; tekrar: number; olcumler: Olcumler }

export const yeniTaslak = (resim: KmResim): MsaTaslagi => ({
  id: null, surum: null, balonNo: [...resim.balonlar].sort((a, b) => a.no - b.no)[0]?.no ?? 1, alet: '', operatorler: ['A', 'B', 'C'], parca: 10, tekrar: 2,
  olcumler: tabloKur([], 3, 10, 2),
});
export const taslaktan = (c: KmMsaCalismasi): MsaTaslagi => ({
  id: c.id, surum: c.surum, balonNo: c.balonNo, alet: c.alet ?? '', operatorler: [...c.operatorler], parca: c.parcaSayisi, tekrar: c.tekrarSayisi,
  olcumler: tabloKur(c.olcumler, c.operatorler.length, c.parcaSayisi, c.tekrarSayisi),
});
export const msaGovdesi = (resimId: number, t: MsaTaslagi): KmMsaGovdesi => ({
  resimId, balonNo: t.balonNo, alet: t.alet.trim() === '' ? null : t.alet.trim(), parcaSayisi: t.parca, tekrarSayisi: t.tekrar,
  operatorler: t.operatorler.map((o) => o.trim()), olcumler: tabloKur(t.olcumler, t.operatorler.length, t.parca, t.tekrar), surum: t.surum,
});

export const sayiYaz = (d: number | null | undefined, basamak = 4): string =>
  d === null || d === undefined ? '—' : d.toLocaleString('tr-TR', { maximumFractionDigits: basamak, minimumFractionDigits: 0 });
