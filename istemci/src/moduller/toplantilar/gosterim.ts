import type { IlgiliKayitTuru } from '#paylasilan/sozlesme/toplantilar.ts';
import type { AksiyonDurumu, GirdiBloguVerisi, ToplantiDurumu } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';

export const DURUM_TONU: Readonly<Record<ToplantiDurumu, RozetTonu>> = { planlandi: 'bilgi', yapildi: 'tamam', iptal: 'pasif' };
export const AKSIYON_TONU: Readonly<Record<AksiyonDurumu, RozetTonu>> = { acik: 'uyari', bitti: 'tamam', iptal: 'pasif' };

const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

// Tesis saatiyle parçalar: tarih 'YYYY-MM-DD', saat 'HH:MM'.
export const tarihi = (an: string): string => tesisSaati(Date.parse(an)).slice(0, 10);
export const saati = (an: string): string => tesisSaati(Date.parse(an)).slice(11, 16);
export const gunMetni = (tarih: string): string => `${tarih.slice(8, 10)}.${tarih.slice(5, 7)}.${tarih.slice(0, 4)}`;

// "21.11.2026 Cuma 09:30-10:15" (tesis saati).
export function zamanMetni(baslangic: string, bitis: string): string {
  const gun = tarihi(baslangic);
  return `${gunMetni(gun)} ${GUNLER[new Date(`${gun}T12:00:00Z`).getUTCDay()] ?? ''} ${saati(baslangic)}-${saati(bitis)}`;
}

export const saatAraligi = (baslangic: string, bitis: string): string => `${saati(baslangic)}-${saati(bitis)}`;

// Formdaki tesis günü ve saati ISO zamana çevrilir (sunucu saat dilimli zaman ister).
export function anOlustur(tarih: string, saat: string): string {
  const [s, d] = saat.split(':').map(Number);
  return new Date(tesisGunBasi(tarih) + ((s ?? 0) * 60 + (d ?? 0)) * 60_000).toISOString();
}

// Bağlı kaydın kendi ekranı; görmeye yetkisi olmayan kişiyi o ekran durdurur.
// Malzeme kartının kendi adresi yoktur; Malzemeler ekranına gider.
export function konuYolu(tur: IlgiliKayitTuru, id: number): string {
  if (tur === 'proje') return `/projeler/${String(id)}`;
  if (tur === 'rfq') return `/siparisler/rfq/${String(id)}`;
  if (tur === 'siparis') return `/siparisler/${String(id)}`;
  if (tur === 'malzeme') return '/malzemeler';
  if (tur === 'uretim-emri') return `/uretim-emirleri/${String(id)}`;
  return `/musteri-tedarikci?firma=${String(id)}`;
}

// Şablonun süresi formdaki başlangıç saatine eklenir ('HH:MM'); gün aşarsa 23:59'da durur (toplantı tek günlüktür).
export function saatEkle(saat: string, dakika: number): string {
  const [s, d] = saat.split(':').map(Number);
  const toplam = Math.min((s ?? 0) * 60 + (d ?? 0) + dakika, 23 * 60 + 59);
  return `${String(Math.floor(toplam / 60)).padStart(2, '0')}:${String(toplam % 60).padStart(2, '0')}`;
}

// Başlangıç değişince süre korunur: bitiş aynı farkla kayar. Bitiş başlangıçtan önceyse ya da saat eksikse bitiş değişmez.
export function bitisiKaydir(eskiBaslangic: string, eskiBitis: string, yeniBaslangic: string): string {
  const dk = (x: string): number | null => (/^\d{2}:\d{2}$/.test(x) ? Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)) : null);
  const [b, e, y] = [dk(eskiBaslangic), dk(eskiBitis), dk(yeniBaslangic)];
  if (b === null || e === null || y === null || e <= b) return eskiBitis;
  return saatEkle(yeniBaslangic, e - b);
}

// Aynı gündeki iki saatin arası: "45 dakika", "1 saat 30 dakika". Saatlerin sırasını çağıran denetler.
export function sureMetni(baslangic: string, bitis: string): string {
  const dk = (x: string): number => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  const toplam = dk(bitis) - dk(baslangic), saat = Math.floor(toplam / 60), dakika = toplam % 60;
  return [saat > 0 ? `${String(saat)} saat` : '', dakika > 0 ? `${String(dakika)} dakika` : ''].filter((x) => x !== '').join(' ');
}

// Girdi bloğunun tonu rozete: iyi yeşil, uyarı sarı, kötü kırmızı; nötr bilgi.
export const GIRDI_TONU: Readonly<Record<GirdiBloguVerisi['ton'], RozetTonu>> = { iyi: 'tamam', uyari: 'uyari', kotu: 'hata', notr: 'bilgi' };

// Seçeneğin adı değişip eski kısaltması parantezde kaldıysa (4055: "3.1" -> "Muayene belgesi (3.1)") eski cevap yeni seçeneğe eşlenir;
// formda yeni değer seçili gelir ve kaydedilince RFQ'ya yeni değer yazılır. Eşleşmeyen eski değer ham gösterilir.
export function rfqSecenegi(r: { deger: string | null; secenekler: readonly { deger: string; ad: string }[] }): { deger: string; ad: string } | undefined {
  const d = r.deger;
  if (d === null) return undefined;
  return r.secenekler.find((x) => x.deger === d) ?? r.secenekler.find((x) => x.deger.endsWith(`(${d})`) || x.ad.endsWith(`(${d})`));
}
