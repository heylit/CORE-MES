import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { formulKoru } from '../../ortak/veri/csv.ts';
import type { Alet, Durum, Kayit, Sonuc } from '#paylasilan/sozlesme/kalibrasyon.ts';

// GGGG-AA-GG -> GG.AA.GGGG; tarih yoksa null kalır, boş metin üretilmez.
export function tarihMetni(tarih: string | null): string | null {
  if (tarih === null) return null;
  const [y, a, g] = tarih.split('-');
  return `${g}.${a}.${y}`;
}

// Kullanım dışı alet ölçümde kullanılmaz; gelecekteki vadesi "geçerli" diye okunmasın diye gösterilmez.
export function vadeMetni(alet: Pick<Alet, 'durum' | 'vade'>): string | null {
  return alet.durum === 'kullanim-disi' ? null : tarihMetni(alet.vade);
}

export function durumMetni(alet: Pick<Alet, 'durum' | 'kalanGun'>): string {
  switch (alet.durum) {
    case 'kullanim-disi': return 'Kullanım dışı';
    case 'kayit-yok': return 'Kalibrasyon kaydı yok';
    case 'gecmis': return alet.kalanGun === null ? 'Kalibrasyonu geçmiş' : `${-alet.kalanGun} gün geçti`;
    // Kalan gün bilinmiyorsa sayı yazılmaz; durumun kendisi yine gösterilir.
    case 'yaklasan': return alet.kalanGun === null ? 'Vadesi yaklaşıyor' : `${alet.kalanGun} gün kaldı`;
    case 'gecerli': return 'Geçerli';
  }
}

export const DURUM_TONU: Record<Durum, RozetTonu> = {
  'kullanim-disi': 'pasif',
  'kayit-yok': 'bilgi',
  gecmis: 'hata',
  yaklasan: 'uyari',
  gecerli: 'tamam',
};

export const SONUC_METNI: Record<Sonuc, string> = { uygun: 'Uygun', uygunsuz: 'Uygunsuz' };

export interface KalibrasyonDegeri { sonuc: Sonuc | ''; tarih: string; sertifikaNo: string; aciklama: string }
export const SONUC_SECIN = 'Kalibrasyon sonucunu seçin.';

// Kaydı durdurmayan uyarılar (4977). Boş tarih bugündür; iptal edilmiş kayıt aynı gün sayılmaz.
export function kalibrasyonUyarilari(d: KalibrasyonDegeri, kayitlar: readonly Pick<Kayit, 'tarih' | 'iptal'>[], bugun: string): string[] {
  const tarih = d.tarih === '' ? bugun : d.tarih;
  return [
    ...(d.sertifikaNo.trim() === '' ? ['Sertifika numarası boş; varsa yazın.'] : []),
    ...(kayitlar.some((k) => k.iptal === null && k.tarih === tarih) ? [`${tarihMetni(tarih) ?? ''} tarihli bir kayıt zaten var; ikinci kayıt eklenecek.`] : []),
  ];
}

// Excel Türkçe ayarı noktalı virgül ayırıcı bekler; BOM'suz UTF-8'de Türkçe harfler bozulur.
export function aletlerCsv(aletler: readonly Alet[]): string {
  // Formül gibi başlayan metin ' ile başlar (Excel onu komut olarak çalıştırmasın).
  const alan = (v: string | number | null) => `"${(typeof v === 'string' ? formulKoru(v, { sayiSerbest: true }) : String(v ?? '')).replace(/"/g, '""')}"`;
  const baslik = ['Alet no', 'Tür', 'Ad', 'Ölçme aralığı', 'Yer', 'Periyot (gün)', 'Son kalibrasyon', 'Vade', 'Durum', 'Kullanım dışı nedeni'];
  const satirlar = aletler.map((a) => [
    a.no, a.tur, a.ad, a.olcmeAraligi, a.yer, a.periyotGun, tarihMetni(a.sonKalibrasyon), vadeMetni(a), durumMetni(a), a.kullanimDisiNedeni,
  ]);
  return '﻿' + [baslik, ...satirlar].map((s) => s.map(alan).join(';')).join('\r\n');
}

// GGGG-AA-GG tarihinden `gun` gün öncesi.
export function gunOncesi(tarih: string, gun: number): string {
  return new Date(Date.parse(`${tarih}T00:00:00Z`) - gun * 86_400_000).toISOString().slice(0, 10);
}
