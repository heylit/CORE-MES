import type { ElleDuzeltmeGovdesi, ElleHareketCevabi, ElleHareketGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { ELLE_ENGELLERI, type ElleEngeli } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';

// 4248 E1 (madde 1, 4 a): Üretim akışı tablosunda "Üretim ekle" taslak satırının saf kuralları. Ekran UretimAkisi.tsx'te; asıl denetim
// sunucudadır (terminal komutları), burada yalnız eksik ve okunamayan hücre işaretlenir.
// Sondaki gönderim yardımcıları (4269) saf değildir: tekrar korumalı uca istek kimliğiyle yazar.

// aciklama yalnız düzeltme taslağında (düzeltme nedeni).
// giden: 4560 fason satırında fasona giden adet.
export type GirisAlani = 'emir' | 'adim' | 'giden' | 'makine' | 'ureten' | 'baslangic' | 'bitis' | 'saglam' | 'hurda' | 'neden' | 'aciklama';
export type GirisTaslagi = Record<GirisAlani, string>;
export const BOS_TASLAK: GirisTaslagi = { emir: '', adim: '', giden: '', makine: '', ureten: '', baslangic: '', bitis: '', saglam: '', hurda: '', neden: '', aciklama: '' };

export const adimBasligi = (a: { opNo: number; ad: string }): string => `OP ${String(a.opNo)} ${a.ad}`;

// 4561: emir seçicide aynı emrin partileri (/1, /2) yalnız no ile ayrılmıyordu; parça ve adet başlıkta görünür. Sipariş ayrı sütundadır.
// Arama aynı metinde yapılır (tarayıcının öneri listesi), emir no başta kalır.
export const emirSecenekBasligi = (e: { no: string; parca: string | null; adet: number }): string =>
  [e.no, e.parca, `${String(e.adet)} adet`].filter((x) => x !== null && x !== '').join(' · ');

// 4809: Emir hücresine yazılan metin: listeden seçilen başlık ya da yalnız emir no. Büyük küçük harf ayrılmaz, noktalama ayrılır:
// numaradan "/" ve "-" atılırsa iki ayrı emir (…1/12 ile …11/2) aynı metne düşer.
export function yazilanEmir<T extends { no: string; parca: string | null; adet: number }>(metin: string, emirler: readonly T[]): T | undefined {
  const duz = (x: string) => x.trim().toLocaleLowerCase('tr');
  const m = duz(metin);
  return emirler.find((e) => duz(e.no) === m) ?? emirler.find((e) => duz(emirSecenekBasligi(e)) === m);
}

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

// 4275: yalnız tarih ("05.12", "05.12.2026") gün olarak gider (GGGG-AA-GG); sunucu günü tesis gününde başlangıçta günün başı, bitişte
// günün sonu sayar. Okunamazsa null.
export function tarihCoz(metin: string, simdi: Date): string | null {
  const m = /^\s*(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?\s*$/.exec(metin);
  if (m === null) return null;
  const gun = Number(m[1]), ay = Number(m[2]) - 1, yil = m[3] === undefined ? simdi.getFullYear() : Number(m[3]);
  const t = new Date(yil, ay, gun);
  if (t.getDate() !== gun || t.getMonth() !== ay) return null;
  return `${String(yil)}-${String(ay + 1).padStart(2, '0')}-${String(gun).padStart(2, '0')}`;
}

// 4275: başlangıç ve bitiş isteğe bağlı: boş (null), yalnız tarih ya da tarih ve saat. undefined = okunamadı. Tek başına "05.12" tarihtir
// (saat için "05:12" yazılır).
export function elleZamanCoz(metin: string, simdi: Date): string | null | undefined {
  if (metin.trim() === '') return null;
  return tarihCoz(metin, simdi) ?? zamanCoz(metin, simdi) ?? undefined;
}

const bugunMetni = (simdi: Date): string =>
  `${String(simdi.getFullYear())}-${String(simdi.getMonth() + 1).padStart(2, '0')}-${String(simdi.getDate()).padStart(2, '0')}`;
const saatliMi = (z: string | null | undefined): boolean => typeof z === 'string' && z.includes('T');

const adet = (m: string): number | null => (/^\s*\d{1,9}\s*$/.test(m) ? Number(m) : null);

// 4401 D2: kayıtlı anı girişin okuduğu biçimde yazar (GG.AA.YYYY SS:DD, yerel saat); boşsa boş.
export function elleZamanMetni(iso: string | null): string {
  if (iso === null) return '';
  const t = new Date(iso);
  const iki = (n: number) => String(n).padStart(2, '0');
  return `${iki(t.getDate())}.${iki(t.getMonth() + 1)}.${String(t.getFullYear())} ${iki(t.getHours())}:${iki(t.getMinutes())}`;
}

export const SAAT_ORNEGI = 'Saat ya da tarih yazın (ör. 08:30, 05.12 ya da 05.12 08:30) ya da boş bırakın (bugüne yazılır)';

// Hücre başına ilk eksik; hepsi doluysa boş nesne.
export function taslakHatalari(d: GirisTaslagi, simdi: Date): Partial<Record<GirisAlani, string>> {
  const h: Partial<Record<GirisAlani, string>> = {};
  if (d.emir === '') h.emir = 'Emir seçin';
  if (d.adim === '') h.adim = 'Operasyon seçin';
  if (d.ureten === '') h.ureten = 'Üreteni seçin';
  // 4275: ikisi de boş olabilir (giriş anına yazılır). Sıra yalnız iki saat de varsa denetlenir; tarihin sınırlarını sunucu söyler.
  const b = elleZamanCoz(d.baslangic, simdi);
  const s = elleZamanCoz(d.bitis, simdi);
  const ileri = (z: string): boolean => (saatliMi(z) ? Date.parse(z) > simdi.getTime() : z > bugunMetni(simdi));
  if (b === undefined) h.baslangic = SAAT_ORNEGI;
  else if (b !== null && ileri(b)) h.baslangic = 'Başlangıç şu andan ileri olamaz';
  if (s === undefined) h.bitis = SAAT_ORNEGI;
  else if (saatliMi(b) && saatliMi(s) && Date.parse(s!) <= Date.parse(b!)) h.bitis = 'Bitiş başlangıçtan sonra olmalı';
  else if (s !== null && ileri(s)) h.bitis = 'Bitiş şu andan ileri olamaz';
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
      isEmriId: Number(d.adim), baslangic: elleZamanCoz(d.baslangic, simdi) ?? null, bitis: elleZamanCoz(d.bitis, simdi) ?? null,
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

// 4275 (kart madde 6): Uyarıyla geç'li engeller onaysız girişte 409 ayrıntısında liste olarak gelir; taslak listeyi gösterir,
// "Onaylayıp yaz" aynı girişi engelOnayi ile yeni istek kimliğiyle gönderir (kesin ret: hatadanSonraKimlik yeniler, Risk e5).
export interface ElleEngelSatiri { kod: ElleEngeli; metin: string }
const elleEngeliMi = (x: unknown): x is ElleEngelSatiri => typeof x === 'object' && x !== null
  && (ELLE_ENGELLERI as readonly unknown[]).includes((x as { kod?: unknown }).kod) && typeof (x as { metin?: unknown }).metin === 'string';
export function elleEngelleri(hata: unknown): readonly ElleEngelSatiri[] | null {
  if (!(hata instanceof ApiHatasi) || hata.durum !== 409) return null;
  const liste = (hata.govde.ayrinti as { elleEngelleri?: unknown } | null | undefined)?.elleEngelleri;
  return Array.isArray(liste) && liste.length > 0 && liste.every(elleEngeliMi) ? liste : null;
}

// Hatadan sonra taslağın kimliği: sonucu bilinmiyorsa korunur, sunucu kesin reddettiyse yenilenir.
export function hatadanSonraKimlik(hata: unknown, kimlik: string): string {
  return yenidenDenenebilirMi(hata) ? kimlik : yeniIstekKimligi();
}
