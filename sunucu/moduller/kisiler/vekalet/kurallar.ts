import type { Kullanici } from '#cekirdek/yetki.ts';
import { VEKALET_ADAY_ISLEMLERI, VEKALET_ISLEMLERI, type VekaletAdayIslemi, type VekaletDurumu } from '#paylasilan/sozlesme/kisiler.ts';

export const VEKALET_ISLEMI = 'satin-alma.onayla';
// Satın alma yöneticisi yalnız satın alma onayı satırlarında herkes adına tanımlar ve iptal eder; rol yöneticisi bütün satırlarda (4456 a).
export const VEKALET_YONETICISI = 'satin-alma.ayar';
export const ROL_YONETICISI = 'kisiler.rol-yonet';
// 4456 madde 9: vekil, devralacağı her onay için o modülün okuma işlemini kendisi taşır; vekalet okuma vermez. Satın almada karar
// onayı talep kaydet ucundan gider (uç yetkisi satin-alma.talep-ac). Öteki onaylar M dilimlerinde VEKALET_ISLEMLERI'ne girerken eklenir.
export const VEKIL_OKUMA_ISLEMI: Readonly<Partial<Record<VekaletAdayIslemi, string>>> = {
  'satin-alma.onayla': 'satin-alma.talep-ac',
  // 1. onay talebin sayfasında verilir; orayı talep açabilen görür.
  'satin-alma.planlama-onayi': 'satin-alma.talep-ac',
  // 4879: izin onayının vekili de izin onaylayabilen kişidir; vekalet ona yeni yetki değil, verenin onay sırasını açar.
  'ik.izin-onay': 'ik.izin-onay',
  'belge-merkezi.yonetim-yayimla': 'belge-merkezi.yonetim-oku',
};
export const VEKIL_ISLEMI = VEKIL_OKUMA_ISLEMI['satin-alma.onayla'] as string;
// KIS-V1 (Risk k3): etkin vekalet vekile yalnız kendi onayının satırındakileri ekler, burada adı olmayan onayın vekaleti işlem eklemez.
// Satın almada sayfa işlemi, sayfası olmayan vekilin Onaylar'ı açabilmesi içindir.
export const VEKALET_EKI: Readonly<Partial<Record<VekaletAdayIslemi, readonly string[]>>> = {
  'satin-alma.onayla': [VEKALET_ISLEMI, 'sayfa.satin-alma'],
  'satin-alma.planlama-onayi': ['satin-alma.planlama-onayi', 'sayfa.satin-alma'],
  'belge-merkezi.yonetim-yayimla': ['belge-merkezi.yonetim-yayimla'],
};

export const ILETILER = {
  baskasiAdina: 'Onaycı yalnız kendi adına vekalet verir.',
  kendiYetkisiYok: 'Vekalet yalnız onay yetkisini kendisi taşıyan kişi verir (vekaletle gelen yetki devredilmez).',
  gecmisBaslangic: 'Başlangıç bugünden önce olamaz.',
  aralik: 'Bitiş başlangıçtan önce olamaz.',
  kendine: 'Kişi kendine vekalet veremez.',
  verenUygunDegil: 'Vekalet veren onay yetkisini kendisi taşıyan etkin bir kullanıcı olmalı.',
  vekilUygunDegil: 'Vekil, devralacağı onayın ekranını kendisi açabilen etkin bir kullanıcı olmalı.',
  islemGecersiz: 'Seçilen onay devredilemez ya da iki kez seçildi.',
  cakisan: 'Bu iki kişi arasında bu onay için bu tarihlerle çakışan bir vekalet var.',
  iptalYetkisi: 'Vekaleti yalnız veren ya da yetki yöneticisi iptal eder.',
  iptalEdilemez: 'Bitmiş ya da iptal edilmiş vekalet iptal edilemez.',
  vekaletYok: 'Vekalet bulunamadı.',
} as const;

// KIS-V5: tarih tesis günüdür, iki uç dahil. İptal edilmiş vekalet tarihinden bağımsız iptaldir.
export function vekaletDurumu(v: { baslangic: string; bitis: string; iptal: boolean }, bugun: string): VekaletDurumu {
  if (v.iptal) return 'iptal';
  if (bugun < v.baslangic) return 'planli';
  return bugun > v.bitis ? 'bitti' : 'etkin';
}

// KIS-V2: kişinin kendi işlemleri (rol, kişiye verilen ek işlem ya da tam yetkili rol); vekaletle gelen sayılmaz, zincir olmaz.
export function kendiIslemleri(k: Pick<Kullanici, 'islemler' | 'vekaletIslemleri'>): readonly string[] {
  const vekalet = k.vekaletIslemleri ?? [];
  return vekalet.length === 0 ? k.islemler : k.islemler.filter((i) => !vekalet.includes(i));
}

// KIS-V7 (4456): kişinin kendi taşıdığı devredilebilir onaylar; liste verilmezse bugün devredilebilir olanlar.
export function devredebildikleri(islemler: readonly string[], devredilebilir: readonly string[] = VEKALET_ISLEMLERI): VekaletAdayIslemi[] {
  return VEKALET_ADAY_ISLEMLERI.filter((i) => devredilebilir.includes(i) && islemler.includes(i));
}

// KIS-V7: seçilen onaylar boş değil, tekrarsız ve devredilebilir; değilse 400 (alan islemler).
export function islemReddi(islemler: readonly string[], devredilebilir: readonly string[] = VEKALET_ISLEMLERI): string | null {
  if (islemler.length === 0 || new Set(islemler).size !== islemler.length) return ILETILER.islemGecersiz;
  return islemler.every((i) => devredilebilir.includes(i)) ? null : ILETILER.islemGecersiz;
}

const herkesAdinaIslem = (k: Pick<Kullanici, 'islemler'>, islem: string): boolean =>
  k.islemler.includes(ROL_YONETICISI) || (islem === VEKALET_ISLEMI && k.islemler.includes(VEKALET_YONETICISI));

// KIS-V4 (4456 madde 10): onaycı yalnız kendi adına ve yalnız kendi (vekaletle gelmeyen) onaylarını; rol yöneticisi herkes adına;
// satın alma yöneticisi herkes adına yalnız satın alma onayında. Seçilen onaylardan biri reddedilirse hiçbiri yazılmaz.
export function tanimYetkisiReddi(k: Pick<Kullanici, 'id' | 'islemler' | 'vekaletIslemleri'>, verenKisiId: number, islemler: readonly string[] = [VEKALET_ISLEMI]): string | null {
  if (islemler.every((i) => herkesAdinaIslem(k, i))) return null;
  if (verenKisiId !== k.id) return ILETILER.baskasiAdina;
  const kendi = kendiIslemleri(k);
  return islemler.every((i) => kendi.includes(i) || herkesAdinaIslem(k, i)) ? null : ILETILER.kendiYetkisiYok;
}

// KIS-V6: veren, rol yöneticisi ya da satın alma satırında satın alma yöneticisi iptal eder; vekil etmez.
export function iptalYetkisiVar(k: Pick<Kullanici, 'id' | 'islemler'>, v: { verenId: number; islem: string }): boolean {
  return v.verenId === k.id || herkesAdinaIslem(k, v.islem);
}

// Liste: rol yöneticisi hepsini, satın alma yöneticisi satın alma satırlarını görür; öteki kişi verdiği ve aldığını.
export function gorurMu(k: Pick<Kullanici, 'id' | 'islemler'>, v: { verenId: number; vekilId: number; islem: string }): boolean {
  return v.verenId === k.id || v.vekilId === k.id || herkesAdinaIslem(k, v.islem);
}

// KIS-V5: başlangıç bugünden önce olamaz, bitiş başlangıçtan önce olamaz, kişi kendine veremez.
export function tarihReddi(g: { verenKisiId: number; vekilKisiId: number; baslangic: string; bitis: string }, bugun: string):
  { ileti: string; alan: 'baslangic' | 'bitis' | 'vekilKisiId' } | null {
  if (g.verenKisiId === g.vekilKisiId) return { ileti: ILETILER.kendine, alan: 'vekilKisiId' };
  if (g.baslangic < bugun) return { ileti: ILETILER.gecmisBaslangic, alan: 'baslangic' };
  if (g.bitis < g.baslangic) return { ileti: ILETILER.aralik, alan: 'bitis' };
  return null;
}
