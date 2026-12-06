import type { ElleHareketGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';

// 4248 E1 (madde 1, 4 a): Üretim akışı tablosunda "Üretim ekle" taslak satırının saf kuralları. Ekran UretimAkisi.tsx'te; asıl denetim
// sunucudadır (terminal komutları), burada yalnız eksik ve okunamayan hücre işaretlenir.

export type GirisAlani = 'emir' | 'adim' | 'makine' | 'ureten' | 'baslangic' | 'bitis' | 'saglam' | 'hurda' | 'neden';
export type GirisTaslagi = Record<GirisAlani, string>;
export const BOS_TASLAK: GirisTaslagi = { emir: '', adim: '', makine: '', ureten: '', baslangic: '', bitis: '', saglam: '', hurda: '', neden: '' };

export const adimBasligi = (a: { opNo: number; ad: string }): string => `OP ${String(a.opNo)} ${a.ad}`;

// "08:30" bugün; "05.12 08:30" bu yıl; "05.12.2026 08:30" tam. Saat tarayıcının saat dilimindedir. Okunamazsa null.
export function zamanCoz(metin: string, simdi: Date): string | null {
  const m = /^\s*(?:(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?\s+)?(\d{1,2})[:.](\d{2})\s*$/.exec(metin);
  if (m === null) return null;
  const [, g, a, y, s, d] = m;
  const saat = Number(s), dakika = Number(d);
  if (saat > 23 || dakika > 59) return null;
  const gun = g === undefined ? simdi.getDate() : Number(g);
  const ay = a === undefined ? simdi.getMonth() : Number(a) - 1;
  const yil = y === undefined ? simdi.getFullYear() : Number(y);
  const t = new Date(yil, ay, gun, saat, dakika, 0, 0);
  if (t.getDate() !== gun || t.getMonth() !== ay) return null;
  return t.toISOString();
}

const adet = (m: string): number | null => (/^\s*\d{1,9}\s*$/.test(m) ? Number(m) : null);

export const SAAT_ORNEGI = 'Saat yazın (ör. 08:30 ya da 05.12 08:30)';

// Hücre başına ilk eksik; hepsi doluysa boş nesne.
export function taslakHatalari(d: GirisTaslagi, simdi: Date): Partial<Record<GirisAlani, string>> {
  const h: Partial<Record<GirisAlani, string>> = {};
  if (d.emir === '') h.emir = 'Emir seçin';
  if (d.adim === '') h.adim = 'Adım seçin';
  if (d.ureten === '') h.ureten = 'Üreteni seçin';
  const b = zamanCoz(d.baslangic, simdi);
  const s = zamanCoz(d.bitis, simdi);
  if (b === null) h.baslangic = SAAT_ORNEGI;
  if (s === null) h.bitis = SAAT_ORNEGI;
  else if (b !== null && Date.parse(s) <= Date.parse(b)) h.bitis = 'Bitiş başlangıçtan sonra olmalı';
  else if (Date.parse(s) > simdi.getTime()) h.bitis = 'Bitiş şu andan ileri olamaz';
  const saglam = d.saglam === '' ? 0 : adet(d.saglam);
  const hurda = d.hurda === '' ? 0 : adet(d.hurda);
  if (saglam === null) h.saglam = 'Tam sayı yazın';
  if (hurda === null) h.hurda = 'Tam sayı yazın';
  if (saglam === 0 && hurda === 0) h.saglam = 'Sağlam ya da hurda girin';
  if (hurda !== null && hurda > 0 && d.neden === '') h.neden = 'Hurda nedeni seçin';
  return h;
}

// Hatasız taslağın gövdesi; emir ve adım kimliği seçim değeridir.
export function taslakGovdesi(d: GirisTaslagi, simdi: Date): { emirId: number; govde: ElleHareketGovdesi } | null {
  if (Object.keys(taslakHatalari(d, simdi)).length > 0) return null;
  const hurda = Number(d.hurda === '' ? '0' : d.hurda);
  return {
    emirId: Number(d.emir),
    govde: {
      isEmriId: Number(d.adim), baslangic: zamanCoz(d.baslangic, simdi)!, bitis: zamanCoz(d.bitis, simdi)!,
      saglam: Number(d.saglam === '' ? '0' : d.saglam), hurda, hurdaNedeniId: hurda > 0 ? Number(d.neden) : null,
      operatorId: Number(d.ureten), makineId: d.makine === '' ? null : Number(d.makine), not: null,
    },
  };
}
