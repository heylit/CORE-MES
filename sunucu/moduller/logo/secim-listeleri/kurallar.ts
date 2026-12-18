import { tesisGunu } from '#paylasilan/zaman.ts';
import { ilkMetin, ilkSayi, kayitMi, kayitNumarasi, listeOkunmaliMi, LISTE_TAZELEME_MS } from '../kurallar.ts';

// 4172-2: Logo seçim listeleri (ödeme planı, masraf merkezi, döviz, kur, proje). Yardımcının cevabı burada ayıklanır; geçersiz satır
// atlanır, uydurulmaz. Logo'da ACTIVE 0 "kullanımda" anlamındadır (yardımcı Sorgular.Dogrulanmadi; ITEMS ile aynı kalıp, VARSAYIM).

export const SECIM_LISTELERI = ['odeme-plani', 'masraf-merkezi', 'doviz', 'kur', 'proje'] as const;
export type SecimListesi = (typeof SECIM_LISTELERI)[number];

// LOGO-SL1: kur günde bir okunur (EK 1 varsayımı); öteki listeler saatte bir. "Şimdi oku" ikisini de beklemez.
export const KUR_TAZELEME_MS = 24 * 60 * 60_000;
export const tazelemeAraligi = (l: SecimListesi): number => (l === 'kur' ? KUR_TAZELEME_MS : LISTE_TAZELEME_MS);

// Hata sonrası bekleme ve "Şimdi oku" var olan liste kuralıyla (listeOkunmaliMi); tazelik listenin kendi aralığıyla.
export function secimListesiOkunmaliMi(l: SecimListesi, sonOkuma: Date | null, sonDeneme: Date | null, simdi: Date, zorlaAni: Date | null): boolean {
  if (!listeOkunmaliMi(sonOkuma, sonDeneme, simdi, zorlaAni)) return false;
  if (sonOkuma === null) return true;
  if (zorlaAni !== null && sonOkuma.getTime() < zorlaAni.getTime()) return true;
  return simdi.getTime() - sonOkuma.getTime() >= tazelemeAraligi(l);
}

const MIKTAR = /^\d{1,12}(\.\d{1,10})?$/;
const TARIH = /^(\d{4})-(\d{2})-(\d{2})/;

const dizi = (g: unknown, ad: string): unknown[] | null => (Array.isArray(g) ? g : kayitMi(g) && Array.isArray(g[ad]) ? (g[ad] as unknown[]) : null);
const tamsayi = (k: Record<string, unknown>, ad: string): number | null => {
  const n = ilkSayi(k, [ad]);
  return n !== null && Number.isSafeInteger(n) ? n : null;
};
// LOGO-SL2: ACTIVE 0 kullanımda; başka değer ya da eksik alan kullanım dışı sayılır (seçim listesinde gösterilmez).
const kullanimda = (k: Record<string, unknown>): boolean => tamsayi(k, 'active') === 0;

export function tarihMetni(d: unknown): string | null {
  if (typeof d !== 'string') return null;
  const m = TARIH.exec(d.trim());
  if (m === null) return null;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return t.getUTCFullYear() === Number(m[1]) && t.getUTCMonth() === Number(m[2]) - 1 && t.getUTCDate() === Number(m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// Kur metin olarak taşınır (ondalık kayıp olmasın); sıfır ya da boş kur "yok" demektir, null yazılır.
export function kurMetni(d: unknown): string | null {
  const m = typeof d === 'number' && Number.isFinite(d) ? String(d) : typeof d === 'string' ? d.trim() : '';
  if (!MIKTAR.test(m)) return null;
  return Number(m) === 0 ? null : m;
}

export interface OdemePlaniSatiri {
  sira: number; gunSonra: number | null; gun: number | null; ay: number | null; yil: number | null; odemeTuru: number | null; tarihTuru: number | null; kesinTarih: string | null;
}
export interface OdemePlani { ref: number; kod: string; ad: string | null; aktif: boolean; isGunu: number | null; satirlar: OdemePlaniSatiri[] }
export interface MasrafMerkezi { ref: number; kod: string; ad: string | null; ozelKod: string | null; aktif: boolean }
export interface Doviz { tur: number; kod: string; ad: string | null; simge: string | null; kullanimda: boolean }
export interface Kur { dovizTuru: number; tarih: string; kurlar: [string | null, string | null, string | null, string | null] }
export interface Proje { ref: number; kod: string; ad: string | null; aktif: boolean; logoDegisme: string | null }

function tekil<T>(liste: T[], anahtar: (x: T) => string | number): T[] {
  const m = new Map<string | number, T>();
  for (const x of liste) m.set(anahtar(x), x);
  return [...m.values()];
}

export function odemePlanlariniAyikla(g: unknown): OdemePlani[] | null {
  const d = dizi(g, 'payplans');
  if (d === null) return null;
  const sonuc: OdemePlani[] = [];
  for (const o of d) {
    if (!kayitMi(o)) continue;
    const ref = kayitNumarasi(o, ['ref']);
    const kod = ilkMetin(o, ['code'], 64);
    if (ref === null || kod === null) continue;
    const satirlar = tekil((Array.isArray(o.lines) ? o.lines : []).filter(kayitMi).flatMap((s): OdemePlaniSatiri[] => {
      const sira = tamsayi(s, 'lineNo');
      if (sira === null || sira < 0) return [];
      return [{
        sira, gunSonra: tamsayi(s, 'afterDays'), gun: tamsayi(s, 'day'), ay: tamsayi(s, 'month'), yil: tamsayi(s, 'year'),
        odemeTuru: tamsayi(s, 'paymentType'), tarihTuru: tamsayi(s, 'dateType'), kesinTarih: tarihMetni(s.absDate),
      }];
    }), (s) => s.sira);
    sonuc.push({ ref, kod, ad: ilkMetin(o, ['name'], 200), aktif: kullanimda(o), isGunu: tamsayi(o, 'workDays'), satirlar });
  }
  return tekil(sonuc, (x) => x.ref);
}

export function masrafMerkezleriniAyikla(g: unknown): MasrafMerkezi[] | null {
  const d = dizi(g, 'costCenters');
  if (d === null) return null;
  return tekil(d.filter(kayitMi).flatMap((o): MasrafMerkezi[] => {
    const ref = kayitNumarasi(o, ['ref']);
    const kod = ilkMetin(o, ['code'], 64);
    return ref === null || kod === null ? [] : [{ ref, kod, ad: ilkMetin(o, ['name'], 200), ozelKod: ilkMetin(o, ['specode'], 64), aktif: kullanimda(o) }];
  }), (x) => x.ref);
}

// LOGO-SL3: CURINUSE 1 kullanımda (VARSAYIM, ölçülmedi); aynı tür hem firma 0'da hem çalışılan firmada varsa yardımcı firmanınkini verir.
export function dovizleriAyikla(g: unknown): Doviz[] | null {
  const d = dizi(g, 'currencies');
  if (d === null) return null;
  return tekil(d.filter(kayitMi).flatMap((o): Doviz[] => {
    const tur = tamsayi(o, 'type');
    const kod = ilkMetin(o, ['code'], 16);
    return tur === null || tur < 0 || kod === null ? [] : [{ tur, kod, ad: ilkMetin(o, ['name'], 100), simge: ilkMetin(o, ['symbol'], 16), kullanimda: tamsayi(o, 'inUse') === 1 }];
  }), (x) => x.tur);
}

// LOGO-SL4: dört kur sütunu Logo'daki sırayla (RATES1..RATES4) saklanır; hangisinin alış, satış ya da efektif olduğu ölçülmeden
// anlam verilmez (DOĞRULANMADI; --olc kur).
export function kurlariAyikla(g: unknown): Kur[] | null {
  const d = dizi(g, 'rates');
  if (d === null) return null;
  return tekil(d.filter(kayitMi).flatMap((o): Kur[] => {
    const dovizTuru = tamsayi(o, 'type');
    const tarih = tarihMetni(o.date);
    const r = Array.isArray(o.rates) ? o.rates : [];
    if (dovizTuru === null || dovizTuru < 0 || tarih === null) return [];
    const kurlar: Kur['kurlar'] = [kurMetni(r[0]), kurMetni(r[1]), kurMetni(r[2]), kurMetni(r[3])];
    return kurlar.every((k) => k === null) ? [] : [{ dovizTuru, tarih, kurlar }];
  }), (x) => `${x.dovizTuru}|${x.tarih}`);
}

export interface ProjeSayfasi { kayitlar: Proje[]; sonraki: string | null }
export function projeleriAyikla(g: unknown): ProjeSayfasi | null {
  const d = dizi(g, 'projects');
  if (d === null) return null;
  const sonraki = kayitMi(g) && typeof g.next === 'string' && g.next.trim() !== '' ? g.next.trim().slice(0, 64) : null;
  const kayitlar = tekil(d.filter(kayitMi).flatMap((o): Proje[] => {
    const ref = kayitNumarasi(o, ['ref']);
    const kod = ilkMetin(o, ['code'], 64);
    const degisme = typeof o.modified === 'string' && !Number.isNaN(Date.parse(o.modified)) ? new Date(o.modified).toISOString() : null;
    return ref === null || kod === null ? [] : [{ ref, kod, ad: ilkMetin(o, ['name'], 200), aktif: kullanimda(o), logoDegisme: degisme }];
  }), (x) => x.ref);
  return { kayitlar, sonraki };
}

// Kur tarihi tesis günüdür; yardımcı her döviz için o güne kadarki son kaydı verir.
export const kurGunu = (simdi: Date): string => tesisGunu(simdi);

// 4611: Logo projesinin CORE karşılığına göre kümesi. Bağ önce gelir (Logo'da kullanımda olmasa da bağlı proje "core"); bağsızda aynı kodlu
// CORE projesi "bagla", kullanımdaki "eksik" (Al), kullanımda olmayan "pasif" (alınmaz).
export type ProjeAynaKumesi = 'eksik' | 'bagla' | 'core' | 'pasif';
export function projeAynaKumesi(p: { aktif: boolean; bagli: boolean; ayniKodlu: boolean }): ProjeAynaKumesi {
  if (p.bagli) return 'core';
  if (p.ayniKodlu) return 'bagla';
  return p.aktif ? 'eksik' : 'pasif';
}
// Arama: büyük-küçük, i/ı/I/İ ve boşluk farkı yok (otomatik-alma aynaAramaKalibi ile aynı katlama).
export const aramaKatla = (m: string): string => m.replace(/\s+/g, ' ').trim().replace(/[İIı]/g, 'i').toLocaleLowerCase('tr');
