import type { KmEmirKalitesi, KmEmirPartisi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KontrolLotu, KontrolLotuEngeli, KontrolLotuKarari } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import type { Ncr } from '../tipler.ts';

export const LOT_ENGELI: Readonly<Record<KontrolLotuEngeli, string>> = {
  kapandi: 'Emrin kapanışı onaylandı; lot kararı verilemez.',
  iptal: 'İş iptal edildi; lot kararı verilemez.',
  partilerde: 'Emir partilere dağıtıldı; karar partinin kendi emrinde verilir.',
  gonderilmedi: 'İş terminale gönderilmedi; lot kararı gönderildikten sonra verilir.',
  baslamadi: 'Bu operasyon başlamadı; karar, iş Üretim Terminali\'nde başlayınca verilir.',
  'tek-parca': 'Tek parçalık lotta numune kararı olmaz; parça terminalde sağlam ya da hatalı sayılır.',
  bitti: 'Operasyon bitti; reddedilen lot yeniden karara sunulmaz.',
};

// Reddedilip ayıklanan lotta ölçüm ve karar yeni turdadır; ekran o turun numunesini gösterir.
export const etkinParti = (p: KmEmirPartisi): KmEmirPartisi => (p.yeniden === null ? p : { ...p, ...p.yeniden, karar: null });

// Boş alan öneridir; tam sayı olmayan ve sınırı aşan null döner.
export function adetOku(yazi: string, oneri: number, enCok: number): number | null {
  if (yazi.trim() === '') return oneri;
  return /^\d{1,6}$/.test(yazi.trim()) && Number(yazi) <= enCok ? Number(yazi) : null;
}
export const asanSiniflar = <T extends { ac: number; bulunan: number | null }>(siniflar: readonly T[]): T[] => siniflar.filter((s) => (s.bulunan ?? 0) > s.ac);
// Bulunup daha ayrılmamış kusurlu öneriden düşer. Bir parça iki sınıfta sayılmış olabilir; öneri değiştirilir.
export const kabulOnerisi = (sayilacak: number, kusurlu: number, ayrilan: number): number => Math.max(0, sayilacak - Math.max(0, kusurlu - ayrilan));

// Lot kararından açılan uygunsuzluğun ön değerleri.
export function retNcrDegerleri(emir: Pick<KmEmirKalitesi, 'emirNo' | 'parcaNo' | 'parcaAdi'>, k: KontrolLotuKarari, miktar: number | null): Partial<Ncr> {
  const b = k.bulunan;
  return {
    kaynak: 'Final muayene', ciddiyet: (b.Kritik ?? 0) > 0 ? 'Kritik' : 'Majör', emir: emir.emirNo, parcaNo: emir.parcaNo ?? undefined, parcaAdi: emir.parcaAdi ?? undefined, miktar,
    tanim: `${k.no} kontrol lotu ${k.karar === 'Ret' ? 'reddedildi' : 'kabul edildi'}. Bulunan kritik / majör / minör: ${[b.Kritik, b.Majör, b.Minör].map((x) => String(x ?? 0)).join(' / ')}.${k.not ? ` ${k.not}` : ''}`,
  };
}
// Ret anındaki adet bilinmiyorsa (eski kayıt) ayrılmadığı söylenmez.
export const retSonrasiAyrilmadi = (s: NonNullable<KontrolLotu['sunum']>): boolean => s.retAdedi !== null && s.adet >= s.retAdedi;
