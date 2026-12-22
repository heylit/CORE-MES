import { SAYFALAR, sayfaGorunurMu } from '#paylasilan/sayfalar.ts';
import type { Ret } from '../kurallar.ts';
import { ILETILER as KISI_ILETILERI } from '../kurallar.ts';

export const ILETILER = {
  adBos: 'Rol adında en az bir harf ya da rakam olmalı.',
  adVar: 'Bu adla bir rol zaten var.',
  yoneticiKopyasi: 'Tüm yetkileri veren rol başlangıç rolü olamaz; kopyası bütün işlemleri taşırdı.',
  baslangicYok: 'Başlangıç rolü bulunamadı.',
  yerlesik: 'Yerleşik rolün adı değişmez ve rol silinmez.',
  bayrakli: 'Tüm yetkileri veren rol bu ekrandan değişmez ve silinmez.',
  sayfaGorunmez: 'Rol bu sayfayı görmüyor; önce sayfanın yetkisini verin ya da başka sayfa seçin.',
  kullanimda: 'Rol kullanımda, silinmez.',
} as const;

// Kod ön eki: ileride göçle gelen yerleşik rolün kodu ekrandan açılmış rolün koduna çarpıp güncellemeyi durdurmasın.
const KOD_ON_EKI = 'ozel_';
const KOD_KOKU_EN_FAZLA = 30;
const TURKCE: Readonly<Record<string, string>> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

export function rolAdiniDuzelt(ham: string): string {
  return ham.trim().replace(/\s+/g, ' ');
}

export const rolAdiGecerli = (ad: string): boolean => /[\p{L}\p{N}]/u.test(ad);

// Kodun addan gelen bölümü; sonuna rolün numarası eklenir (`rolYaz`). Numara yeniden verilmediği için silinen rolün kodu da
// geri gelmez: koda bakan ayarda (mesai dışı muaf roller) kalmış eski kod yeni role geçemez.
export function rolKoduKoku(ad: string): string {
  const kok = ad
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşü]/g, (h) => TURKCE[h] ?? h)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, KOD_KOKU_EN_FAZLA)
    .replace(/^_+|_+$/g, '');
  return `${KOD_ON_EKI}${kok === '' ? 'rol' : kok}`;
}

// Rol açmak ve kopyalamak yetki dağıtmaktır: matrisi değiştirmekle aynı kişi yapar (islemDegistirmeReddi ile aynı kural).
export function rolYonetmeReddi(aktorBayrakli: boolean): Ret | null {
  return aktorBayrakli ? null : { tur: 'yetki', ileti: KISI_ILETILERI.matrisYetkisiz };
}

export function kopyalamaReddi(kaynak: { yonetici: boolean }): Ret | null {
  return kaynak.yonetici ? { tur: 'gecersiz', ileti: ILETILER.yoneticiKopyasi } : null;
}

// Bayraklı ama yerleşik olmayan rol yalnız SQL ile açılmış olabilir; o da yönetici rolüdür, ekrandan dokunulmaz.
export function ozelRolReddi(rol: { yerlesik: boolean; yonetici: boolean }): Ret | null {
  if (rol.yerlesik) return { tur: 'gecersiz', ileti: ILETILER.yerlesik };
  if (rol.yonetici) return { tur: 'gecersiz', ileti: ILETILER.bayrakli };
  return null;
}

// Görmediği sayfayla açılan kişi ana sayfaya düşerdi; seçim işe yaramadan kaydedilmesin.
export function acilisSayfasiGecerli(sayfa: string | null, islemler: readonly string[]): boolean {
  return sayfa === null || SAYFALAR.some((s) => s.yol === sayfa && sayfaGorunurMu(s, islemler));
}
