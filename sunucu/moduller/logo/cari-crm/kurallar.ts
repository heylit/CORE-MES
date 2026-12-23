// Müşteri aramasında gösterilen CRM durumunun kuralları (4764). Durum üç değerlidir: satırı olmayan kod "bilinmiyor"dur, "yok" sayılmaz.
import { ESKI_YARDIMCI_ILETISI, ESKI_YARDIMCI_OKUMA_ILETISI, YARDIMCIDA_YOK_ILETISI } from '../kurallar.ts';

const KOD_EN_COK = 64;

// Logo ve firma kartı aynı kodu farklı harf büyüklüğüyle taşıyabilir; karşılaştırma tek biçimde yapılır.
export function cariAnahtari(kod: string): string | null {
  const a = kod.trim().toUpperCase();
  return a === '' || a.length > KOD_EN_COK ? null : a;
}

// Yardımcının cevabı { codes: [...], count: n }. Sayı tutmuyorsa ya da kod okunamıyorsa liste eksik olabilir: eksik liste CRM'li cariyi
// "yok" gösterirdi, bu yüzden bütünü okunmamış sayılır.
export function crmKodListesiniAyikla(govde: unknown): string[] | null {
  if (typeof govde !== 'object' || govde === null) return null;
  const { codes, count } = govde as { codes?: unknown; count?: unknown };
  if (!Array.isArray(codes) || count !== codes.length) return null;
  const kodlar = new Set<string>();
  for (const k of codes) {
    const a = typeof k === 'string' ? cariAnahtari(k) : null;
    if (a === null) return null;
    kodlar.add(a);
  }
  return [...kodlar];
}

export interface CariCrmSatiri { kod: string; crm: boolean }

// "Yok" yalnız Logo cari listesinde görülen ve CRM listesinde olmayan koddur; cari listesine henüz girmemiş yeni cari satırsız kalır.
export function topluCrmDurumlari(cariKodlari: readonly string[], crmKodlari: readonly string[]): CariCrmSatiri[] {
  const crm = new Set(crmKodlari);
  const hepsi = new Set(crm);
  for (const k of cariKodlari) {
    const a = cariAnahtari(k);
    if (a !== null) hepsi.add(a);
  }
  return [...hepsi].map((kod) => ({ kod, crm: crm.has(kod) }));
}

// Durumlar neden gösterilemiyor (null: gösterilebilir). Kapalı okumada saklanan durum eskir; eski durum doğruymuş gibi gösterilmez.
export function crmListesiNedeni(o: { baglantiAcik: boolean; listeAcik: boolean; okundu: boolean }): string | null {
  if (!o.baglantiAcik) return 'Sistem Ayarları\'nda "Logo bağlantısı" kapalı; CRM durumu okunmuyor.';
  if (!o.listeAcik) return 'Sistem Ayarları\'nda "Logo: cari ve ambar listesi okuması" kapalı; CRM durumu okunmuyor.';
  return o.okundu ? null : 'CRM listesi Logo\'dan henüz okunmadı. Logo yardımcısı eski sürümse güncellenince okunur.';
}

// Bu ucu tanımayan yardımcı: hata değil, beklenen durumdur.
export const ucYardimcidaYok = (r: { tur: string; ileti?: string }): boolean =>
  r.tur === 'reddedildi' && [ESKI_YARDIMCI_ILETISI, ESKI_YARDIMCI_OKUMA_ILETISI, YARDIMCIDA_YOK_ILETISI].includes(r.ileti ?? '');
