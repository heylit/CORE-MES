import type { ElleDuzeltmeGovdesi, ElleHareketCevabi, ElleHareketGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { api } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';

// 4248 E1 (madde 1, 4 a): Üretim akışı tablosunda "Üretim ekle" taslak satırının saf kuralları. Ekran UretimAkisi.tsx'te; asıl denetim
// sunucudadır (terminal komutları), burada yalnız eksik ve okunamayan hücre işaretlenir.
// Sondaki gönderim yardımcıları (4269) saf değildir: tekrar korumalı uca istek kimliğiyle yazar.

// aciklama yalnız düzeltme taslağında (düzeltme nedeni).
export type GirisAlani = 'emir' | 'adim' | 'makine' | 'ureten' | 'baslangic' | 'bitis' | 'saglam' | 'hurda' | 'neden' | 'aciklama';
export type GirisTaslagi = Record<GirisAlani, string>;
export const BOS_TASLAK: GirisTaslagi = { emir: '', adim: '', makine: '', ureten: '', baslangic: '', bitis: '', saglam: '', hurda: '', neden: '', aciklama: '' };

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

// 4248 E1b: satırdaki Düzelt. Düzeltilebilir aday: terminal ya da elle yazılmış, yazılmış sağlam ya da hurda sayımı (satır kimliği s<no>).
// Kesin karar sunucudadır (Düzelt basılınca okunan engel); burada yalnız düğmenin görünmesi.
export const SAYIM_ISLEMLERI = ['Sağlam sayım', 'Hurda'] as const;
export function duzeltmeAdayi(s: UretimAkisiSatiri, sayimDuzeltebilir: boolean): { sayimId: number; tur: 'saglam' | 'hurda' } | null {
  const m = /^s(\d+)$/.exec(s.id);
  if (m === null || s.asama !== 'uretim' || s.sonuc !== 'yazildi' || !(SAYIM_ISLEMLERI as readonly string[]).includes(s.islem)) return null;
  if (s.kaynak !== 'elle' && !(s.kaynak === 'terminal' && sayimDuzeltebilir)) return null;
  return { sayimId: Number(m[1]), tur: s.islem === 'Hurda' ? 'hurda' : 'saglam' };
}

export function duzeltmeHatalari(yeni: string, aciklama: string, etkin: number): { adet?: string; aciklama?: string } {
  const h: { adet?: string; aciklama?: string } = {};
  const n = adet(yeni);
  if (n === null) h.adet = 'Tam sayı yazın';
  else if (n === etkin) h.adet = 'Adet aynı; yeni adedi yazın';
  if (aciklama.trim() === '') h.aciklama = 'Düzeltme nedenini yazın';
  return h;
}

export function duzeltmeGovdesi(sayimId: number, yeni: string, aciklama: string, etkin: number): ElleDuzeltmeGovdesi | null {
  if (Object.keys(duzeltmeHatalari(yeni, aciklama, etkin)).length > 0) return null;
  return { sayimId, adet: Number(yeni), hurdaNedeniId: null, neden: aciklama.trim() };
}

// Elle giriş ve düzeltme uçları tekrar korumalıdır: kimliksiz istek reddedilir (kart 4269). Kimlik taslağa aittir;
// sonucu bilinmeyen hatada (ağ, 5xx, zaman aşımı) aynı taslak aynı kimlikle yeniden gider, sayım iki kez yazılmaz.
export type ElleKomut =
  | { tur: 'hareket'; emirId: number; govde: ElleHareketGovdesi }
  | { tur: 'duzeltme'; emirId: number; govde: ElleDuzeltmeGovdesi };

export function elleKomutYolu(k: ElleKomut): string {
  return `/adimli-emirler/${String(k.emirId)}/${k.tur === 'hareket' ? 'elle-hareket' : 'elle-duzeltme'}`;
}

export function elleKomutGonder(k: ElleKomut, istekKimligi: string): Promise<ElleHareketCevabi> {
  return tekrarKorumaliGonder((deneme) => api.post<ElleHareketCevabi>(elleKomutYolu(k), k.govde, deneme), { istekKimligi });
}

// Hatadan sonra taslağın kimliği: sonucu bilinmiyorsa korunur, sunucu kesin reddettiyse yenilenir.
export function hatadanSonraKimlik(hata: unknown, kimlik: string): string {
  return yenidenDenenebilirMi(hata) ? kimlik : yeniIstekKimligi();
}
