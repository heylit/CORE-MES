import type { Kullanici } from '#cekirdek/yetki.ts';
import type { VekaletDurumu } from '#paylasilan/sozlesme/kisiler.ts';

export const VEKALET_ISLEMI = 'satin-alma.onayla';
export const VEKALET_YONETICISI = 'satin-alma.ayar';
// Karar onayı talep kaydet ucundan gider (uç yetkisi satin-alma.talep-ac); vekil bu işlemi kendisi taşımalı, vekaletle verilmez.
export const VEKIL_ISLEMI = 'satin-alma.talep-ac';
// KIS-V1 (Risk k3): etkin vekalet vekile yalnız bunları ekler; sayfa işlemi sayfası olmayan vekilin Onaylar'ı açabilmesi içindir.
export const VEKALET_EKI = [VEKALET_ISLEMI, 'sayfa.satin-alma'] as const;

export const ILETILER = {
  baskasiAdina: 'Onaycı yalnız kendi adına vekalet verir.',
  kendiYetkisiYok: 'Vekalet yalnız onay yetkisini kendisi taşıyan kişi verir (vekaletle gelen yetki devredilmez).',
  gecmisBaslangic: 'Başlangıç bugünden önce olamaz.',
  aralik: 'Bitiş başlangıçtan önce olamaz.',
  kendine: 'Kişi kendine vekalet veremez.',
  verenUygunDegil: 'Vekalet veren onay yetkisini kendisi taşıyan etkin bir kullanıcı olmalı.',
  vekilUygunDegil: 'Vekil satın alma talebi açabilen etkin bir kullanıcı olmalı.',
  cakisan: 'Bu iki kişi arasında bu tarihlerle çakışan bir vekalet var.',
  iptalYetkisi: 'Vekaleti yalnız veren ya da satın alma yöneticisi iptal eder.',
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

// KIS-V4: onaycı yalnız kendi adına, yönetici herkes adına tanımlar. Yetki reddi (403) ve alan reddi (400) ayrı döner.
export function tanimYetkisiReddi(k: Pick<Kullanici, 'id' | 'islemler' | 'vekaletIslemleri'>, verenKisiId: number): string | null {
  if (k.islemler.includes(VEKALET_YONETICISI)) return null;
  if (verenKisiId !== k.id) return ILETILER.baskasiAdina;
  return kendiIslemleri(k).includes(VEKALET_ISLEMI) ? null : ILETILER.kendiYetkisiYok;
}

// KIS-V5: başlangıç bugünden önce olamaz, bitiş başlangıçtan önce olamaz, kişi kendine veremez.
export function tarihReddi(g: { verenKisiId: number; vekilKisiId: number; baslangic: string; bitis: string }, bugun: string):
  { ileti: string; alan: 'baslangic' | 'bitis' | 'vekilKisiId' } | null {
  if (g.verenKisiId === g.vekilKisiId) return { ileti: ILETILER.kendine, alan: 'vekilKisiId' };
  if (g.baslangic < bugun) return { ileti: ILETILER.gecmisBaslangic, alan: 'baslangic' };
  if (g.bitis < g.baslangic) return { ileti: ILETILER.aralik, alan: 'bitis' };
  return null;
}
