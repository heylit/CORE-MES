import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { ApqpCevabi, KapiKarari, KapiKaydi, KapiSarti, PpapOgeDurumu, PswDurumu, SartDurumu, Teslimat, TeslimatDurumu } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';

// 3845 a: beş faz; faz 2 "Resim ve gereksinim" (resme göre imalat, kurgu Arayüz tur 1 madde 7).
export const FAZ_ADLARI = ['Planlama', 'Resim ve gereksinim', 'Proses tasarımı', 'Ürün ve proses doğrulama', 'Üretim ve geri bildirim'] as const;
export const APQP_YAZ = 'projeler.apqp-yaz';
export const APQP_KAPI = 'projeler.apqp-kapi';

export const KARAR_METNI: Readonly<Record<KapiKarari, string>> = { gec: 'Geç', sartli: 'Şartlı geç', dur: 'Dur' };
export const KARAR_TONU: Readonly<Record<KapiKarari, RozetTonu>> = { gec: 'tamam', sartli: 'uyari', dur: 'hata' };
export const TESLIMAT_METNI: Readonly<Record<TeslimatDurumu, string>> = { tamam: 'Tamam', eksik: 'Eksik', bekliyor: 'Bekliyor', gerekmez: 'Gerekmez' };
export const TESLIMAT_TONU: Readonly<Record<TeslimatDurumu, RozetTonu>> = { tamam: 'tamam', eksik: 'uyari', bekliyor: 'pasif', gerekmez: 'pasif' };
export const PSW_METNI: Readonly<Record<PswDurumu, string>> = {
  hazirlaniyor: 'Hazırlanıyor', gonderildi: 'Gönderildi', onaylandi: 'Onaylandı', sartli: 'Şartlı onay', ret: 'Ret',
};
export const PSW_TONU: Readonly<Record<PswDurumu, RozetTonu>> = {
  hazirlaniyor: 'bilgi', gonderildi: 'uyari', onaylandi: 'tamam', sartli: 'uyari', ret: 'hata',
};
export const OGE_METNI: Readonly<Record<PpapOgeDurumu, string>> = { bekliyor: 'Bekliyor', tamam: 'Tamam', gerekmez: 'Gerekmez' };
export const KAYNAK_METNI: Readonly<Record<Teslimat['kaynak'], string>> = { proses: 'Proses dosyası', proje: 'Proje', psw: 'PSW', elle: 'Elle (kanıt)' };

export const acikMi = (t: Teslimat): boolean => t.durum !== 'tamam' && t.durum !== 'gerekmez';
export const gecerliKapi = (a: ApqpCevabi, faz: number): KapiKaydi | null =>
  a.kapilar.find((k) => k.faz === faz && k.yenidenAcmaAn === null) ?? null;

// Şerit: geçilen fazlar biter, sıradaki fazda "Sırada"; "Dur" kararı verilen faz durdu çizilir.
export function seritDurumu(a: ApqpCevabi): { sira: number; durdu: number | null } {
  const sira = a.apqp?.gecilenFaz ?? 0;
  const dur = a.kapilar.find((k) => k.karar === 'dur' && k.yenidenAcmaAn === null);
  return { sira, durdu: dur === undefined ? null : dur.faz - 1 };
}

// Kapı kararından sonra ne olur: pencere sonucu yazar (kurgu Arayüz tur 2 madde 2). Geçişte Kilometre taşlarındaki aynı kapının taşı kapanır.
export function kararSonucu(faz: number, karar: KapiKarari, acikSayisi: number, tasVar: boolean): string {
  if (karar === 'dur') return `Kaydedince APQP durur; Faz ${String(faz + 1)} başlamaz. Üretim emri engellenmez.`;
  const tas = tasVar ? `Kilometre taşlarındaki Kapı ${String(faz)} taşı kapanır` : '';
  if (faz >= FAZ_ADLARI.length) return tas === '' ? 'Kaydedince APQP son kapıyı geçer.' : `Kaydedince ${tas}; APQP son kapıyı geçer.`;
  const basla = `${tas === '' ? '' : `${tas} ve `}Faz ${String(faz + 1)} başlar`;
  if (karar === 'sartli') return `Kaydedince ${basla}; ${String(acikSayisi)} açık madde sorumlusu ve son günüyle sonraki faza taşınır.`;
  return `Kaydedince ${basla}.`;
}

// 4025: şartın ekrandaki durumu. "Gecikti" saklanmaz: açık ve son günü bugünden önce (son gün bugünse henüz gecikmemiştir).
export type SartGorunumu = 'acik' | 'tamam' | 'gecikti';
export const sartGorunumu = (s: { durum: SartDurumu; sonGun: string }, bugun: string): SartGorunumu =>
  s.durum === 'tamam' ? 'tamam' : s.sonGun < bugun ? 'gecikti' : 'acik';
export const SART_METNI: Readonly<Record<SartGorunumu, string>> = { acik: 'Açık', tamam: 'Tamam', gecikti: 'Gecikti' };
export const SART_TONU: Readonly<Record<SartGorunumu, RozetTonu>> = { acik: 'bilgi', tamam: 'tamam', gecikti: 'hata' };

// 4025 A6: önceki fazların geçerli kapılarındaki açık şartlar; sunucu da aynı listeyle onay ister.
export function oncekiAcikSartlar(a: ApqpCevabi, faz: number): (KapiSarti & { faz: number })[] {
  return a.kapilar
    .filter((k) => k.yenidenAcmaAn === null && k.faz < faz)
    .flatMap((k) => k.sartlar.filter((s) => s.durum === 'acik').map((s) => ({ ...s, faz: k.faz })));
}

// 4205 D2: satırın ışığı hesaplanır, saklanmaz (KURGU 4205 bölüm 3). Sıra: N/A, tamam, kırmızı, sarı, yeşil, başlamadı.
// Kırmızı: kaynak eksik ya da hedef geçti ve iş bitmedi. Sarı: risk notu var ya da hedefe 3 gün ya da daha az kaldı ve %50 altı.
// Görevi bitmiş ama kaynağı tamam olmayan satır sarıdır. Yeşil: tamam ya da görev plana uygun. Başlamadı: görevi yok.
export type Isik = 'yesil' | 'sari' | 'kirmizi' | 'na' | 'baslamadi';
export const ISIK_ESIK_GUN = 3;
export const ISIK_ESIK_YUZDE = 50;
export function isik(t: Teslimat, bugun: string): Isik {
  if (t.durum === 'gerekmez') return 'na';
  if (t.durum === 'tamam') return 'yesil';
  if (t.durum === 'eksik') return 'kirmizi';
  const g = t.gorev;
  if (g === null) return 'baslamadi';
  // Görev bitti ama satır tamam değil: kaynak modül (proses, PSW) bekliyor; satır yeşil olmaz (4205 a).
  if (g.durum === 'bitti') return 'sari';
  if (g.planBitis < bugun) return 'kirmizi';
  if (g.riskNotu !== null) return 'sari';
  const kalan = Math.round((Date.parse(`${g.planBitis}T00:00:00Z`) - Date.parse(`${bugun}T00:00:00Z`)) / 864e5);
  return kalan <= ISIK_ESIK_GUN && g.ilerleme < ISIK_ESIK_YUZDE ? 'sari' : 'yesil';
}
export const ISIK_METNI: Readonly<Record<Isik, string>> = { yesil: 'Yeşil', sari: 'Sarı', kirmizi: 'Kırmızı', na: 'Uygulanmaz', baslamadi: 'Başlamadı' };
export const ISIK_TONU: Readonly<Record<Isik, RozetTonu>> = { yesil: 'tamam', sari: 'uyari', kirmizi: 'hata', na: 'pasif', baslamadi: 'pasif' };

type SonPaket = NonNullable<NonNullable<ApqpCevabi['parcalar'][number]['ppap']>['dosya']>['sonPaket'];
// 4206 D6: son paketin hazırlık adımı; müşteri kararı PSW rozetinde durur. PDF Kalite Merkezi'nde indirilir (stok ve DY okuması ister).
export function paketMetni(p: SonPaket): string {
  if (p === null) return 'Paket yok';
  const ad = `P${String(p.no)}`;
  if (p.gonderme !== null) return `${ad} gönderildi · ${tarihSaatMetni(p.gonderme)}`;
  if (!p.onayli) return `${ad} onay bekliyor`;
  return p.pdfVar ? `${ad} onaylı, PDF hazır` : `${ad} onaylı, PDF yok`;
}
