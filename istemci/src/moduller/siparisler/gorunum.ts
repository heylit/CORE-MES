import type { KarsilamaYolu, PlanTaslagiGorunumu, SiparisDurumu, Teklif, TeklifArsivNedeni, TeklifDurumu } from '#paylasilan/sozlesme/siparisler.ts';
import type { SiparisAsamasi } from '#paylasilan/sozlesme/akis.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { RozetTonu, Sekme } from '../../ortak/arayuz/index.ts';

export const SIPARIS_DURUMU: Record<SiparisDurumu, { etiket: string; ton: RozetTonu }> = {
  taslak: { etiket: 'Taslak', ton: 'uyari' },
  onayli: { etiket: 'Onaylı', ton: 'bilgi' },
  kapandi: { etiket: 'Tamamlandı', ton: 'tamam' },
  iptal: { etiket: 'İptal', ton: 'hata' },
};

// 3429-3 F: kalemin karşılama yolu; sözleşmedeki KARSILAMA_YOLLARI ile aynı sıra (tip denetler).
export const KARSILAMA_YOLU_ADLARI: Readonly<Record<KarsilamaYolu, string>> = { uret: 'Üret', stok: 'Stoktan', 'satin-al': 'Satın al' };
// Kilitli kalemin rozeti (SIP-19): üretilen emre, stoktan karşılanan sevk işine bağlıdır; satın alınan talebe ya da sevk işine (sunucu nedeni
// dönmez, rozet genel kalır).
export const BAGLI_METNI: Readonly<Record<KarsilamaYolu, string>> = {
  uret: 'Üretim emri açıldı; yalnız termin değişir.', stok: 'Sevk işine girdi; yalnız termin değişir.', 'satin-al': 'Satın alma talebi ya da sevk işi açıldı; yalnız termin değişir.',
};
export const BAGLI_ROZETI: Readonly<Record<KarsilamaYolu, string>> = { uret: 'Emre bağlı', stok: 'Sevke bağlı', 'satin-al': 'Bağlı' };

// 3429-1 (SPA-3): onaylı siparişin hesaplanan aşaması. Taslak, kapandı ve iptal durum rozetiyle zaten görünür; ayrı rozet çizilmez.
export const SIPARIS_ASAMASI: Readonly<Partial<Record<SiparisAsamasi, { etiket: string; ton: RozetTonu }>>> = {
  'emir-bekliyor': { etiket: 'Emir bekliyor', ton: 'uyari' },
  'emir-acildi': { etiket: 'Emir açıldı', ton: 'bilgi' },
  planlandi: { etiket: 'Planlandı', ton: 'bilgi' },
  uretimde: { etiket: 'Üretimde', ton: 'bilgi' },
  uretildi: { etiket: 'Üretildi', ton: 'bilgi' },
  'kismi-sevk': { etiket: 'Kısmi sevk', ton: 'uyari' },
  'sevk-tamam': { etiket: 'Sevk tamam', ton: 'tamam' },
  faturalandi: { etiket: 'Faturalandı', ton: 'tamam' },
};

// 291 a: sözleşmedeki ISKONTO_ONAY_ESIGI (istemci sözleşmeden değer ithal etmez); sınırı sunucu uygular, ekran yalnız yazar.
export const ISKONTO_ONAY_ESIGI = 10;

// SIP-4 a: sözleşmedeki para birimi listesi (satın almayla aynı); denetimi sunucu yapar. Liste öncesi kayıtta duran kod, kullanıcı
// görüp değiştirsin diye seçenekte kalır.
// SIP-4 a: 0 fiyat engellenmez (bedelsiz kalem olabilir), yalnız uyarılır.
export const sifirFiyat = (metin: string): boolean => /^0+([.,]0*)?$/.test(metin.trim());

export const PARA_BIRIMLERI = ['TRY', 'USD', 'EUR', 'GBP'] as const;
export function paraBirimiSecenekleri(deger: string): { deger: string; baslik: string }[] {
  const liste: string[] = [...PARA_BIRIMLERI];
  if (deger !== '' && !liste.includes(deger)) liste.push(deger);
  return liste.map((k) => ({ deger: k, baslik: k }));
}

export const TEKLIF_DURUMU: Record<TeklifDurumu, { etiket: string; ton: RozetTonu }> = {
  yeni: { etiket: 'Fiyat bekliyor', ton: 'uyari' },
  'onay-bekliyor': { etiket: 'Onay bekliyor', ton: 'uyari' },
  verildi: { etiket: 'Müşteride', ton: 'bilgi' },
  revizyon: { etiket: 'Revizyon istendi', ton: 'uyari' },
  kabul: { etiket: 'Kabul edildi', ton: 'tamam' },
  red: { etiket: 'Reddedildi', ton: 'hata' },
  siparis: { etiket: 'Siparişe döndü', ton: 'tamam' },
};

// Sonucu belli olan teklif: Logo'daki değişiklik uyarı değil bilgidir.
export const teklifKapaliMi = (t: Pick<Teklif, 'durum' | 'arsiv'>): boolean => t.arsiv !== null || t.durum === 'red' || t.durum === 'siparis';

// 49: plan taslağının görünümü sunucuda, okuma anında çıkar.
export const PLAN_TASLAGI_GORUNUMU: Record<PlanTaslagiGorunumu, { etiket: string; ton: RozetTonu }> = {
  deneme: { etiket: 'Deneme taslağı', ton: 'pasif' },
  satis: { etiket: 'Satış taslağı: yer tutuyor', ton: 'bilgi' },
  'onay-bekliyor': { etiket: 'Plancı onayı bekliyor', ton: 'uyari' },
  'satis-deneme': { etiket: 'Deneme satış taslağı: süresi doldu', ton: 'pasif' },
  kalkti: { etiket: 'Plandan kalktı', ton: 'pasif' },
};

// 3425 a: arşiv bir durum değildir; arşive kalkan iptal siparişler yalnız kendi sekmesinde görünür.
export type SiparisSekmesi = SiparisDurumu | 'tumu' | 'fazla' | 'arsiv';
// 3419 a: arşiv bir durum değildir; arşivdeki teklifler yalnız kendi sekmesinde görünür.
export type TeklifSekmesi = TeklifDurumu | 'tumu' | 'arsiv';

export const SIPARIS_SEKMELERI: readonly Sekme<SiparisSekmesi>[] = [
  { anahtar: 'tumu', baslik: 'Tümü' },
  { anahtar: 'taslak', baslik: SIPARIS_DURUMU.taslak.etiket },
  { anahtar: 'onayli', baslik: SIPARIS_DURUMU.onayli.etiket },
  { anahtar: 'kapandi', baslik: SIPARIS_DURUMU.kapandi.etiket },
  { anahtar: 'iptal', baslik: SIPARIS_DURUMU.iptal.etiket },
  { anahtar: 'fazla', baslik: 'Fazla olanlar' },
  { anahtar: 'arsiv', baslik: 'Arşiv' },
];

export const TEKLIF_SEKMELERI: readonly Sekme<TeklifSekmesi>[] = [
  { anahtar: 'tumu', baslik: 'Tümü' },
  { anahtar: 'yeni', baslik: TEKLIF_DURUMU.yeni.etiket },
  { anahtar: 'onay-bekliyor', baslik: TEKLIF_DURUMU['onay-bekliyor'].etiket },
  { anahtar: 'verildi', baslik: TEKLIF_DURUMU.verildi.etiket },
  { anahtar: 'revizyon', baslik: TEKLIF_DURUMU.revizyon.etiket },
  { anahtar: 'kabul', baslik: TEKLIF_DURUMU.kabul.etiket },
  { anahtar: 'red', baslik: TEKLIF_DURUMU.red.etiket },
  { anahtar: 'siparis', baslik: TEKLIF_DURUMU.siparis.etiket },
  { anahtar: 'arsiv', baslik: 'Arşiv' },
];

export const TEKLIF_ARSIV_NEDENI: Record<TeklifArsivNedeni, string> = {
  tekrar: 'Tekrar açılmış', 'yanlis-firma': 'Yanlış firma', deneme: 'Deneme kaydı', diger: 'Diğer',
};

const binlik = (s: string): string => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// Miktar ve tutar metin (numeric) taşınır; ekranda Türkçe ondalıkla yazılır, sayıya çevrilmez. Veri yoksa tire.
// 3461: KDV seçiminin değeri iki ondalıklıdır ('20.00'): finansın oranları ile sürümdeki oran aynı seçeneğe düşer.
export const kdvDegeri = (v: string | null | undefined): string => (v === null || v === undefined || v === '' ? '' : Number(v).toFixed(2));
// Sürümde kalmış ama bugün geçerli olmayan oran da listede durur; yoksa seçim sessizce boşalırdı.
export const kdvSecimleri = (oranlar: readonly string[], secili: string): { deger: string; baslik: string }[] =>
  [...new Set([...oranlar.map(kdvDegeri), ...(secili === '' ? [] : [kdvDegeri(secili)])])].sort((a, b) => Number(b) - Number(a))
    .map((o) => ({ deger: o, baslik: `%${miktarMetni(o)}` }));
// Seçim yokken (finansta geçerli oran yok) kutuya yazılan biçim: "20", "20,5".
export const kdvKutuMetni = (v: string | null | undefined): string => (v === null || v === undefined || v === '' ? '' : miktarMetni(kdvDegeri(v)));

export function miktarMetni(m: string | null | undefined): string {
  if (m === null || m === undefined) return '—';
  const [tam = '0', ondalik = ''] = m.split('.');
  const kalan = ondalik.replace(/0+$/, '');
  return `${binlik(tam)}${kalan ? `,${kalan}` : ''}`;
}

// Para birimi sütun başlığında yazıyorsa hücrede yinelenmez.
export function tutarMetni(t: string | null | undefined): string {
  if (t === null || t === undefined) return '—';
  const [tam = '0', ondalik = ''] = t.split('.');
  return `${binlik(tam)},${ondalik.padEnd(2, '0').slice(0, 2)}`;
}

export const paraMetni = (t: string | null | undefined, paraBirimi: string): string =>
  (t === null || t === undefined ? '—' : `${tutarMetni(t)} ${paraBirimi}`);

// Birim fiyat dört ondalığa kadar gider: kuruş altı kesilmez.
export function fiyatMetni(t: string | null | undefined, paraBirimi: string): string {
  if (t === null || t === undefined) return '—';
  const [tam = '0', ondalik = ''] = t.split('.');
  return `${binlik(tam)},${ondalik.replace(/0+$/, '').padEnd(2, '0')} ${paraBirimi}`;
}

export function tarihMetni(t: string | null | undefined): string {
  if (t === null || t === undefined) return '—';
  const [y, a, g] = t.slice(0, 10).split('-');
  return `${g}.${a}.${y}`;
}

const ZAMAN = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
export const zamanMetni = (iso: string | null): string => (iso === null ? '—' : ZAMAN.format(new Date(iso)));

export const bugun = (): string => tesisGunu(Date.now());

const gunNo = (t: string): number => {
  const [y = 0, a = 1, g = 1] = t.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, a - 1, g) / 86_400_000;
};

// Kalan gün yalnız açık kayıt için anlamlıdır; kapanmış ya da iptal kayda yazılmaz.
// 4763: Logo'dan terminsiz alınan siparişin termini boştur; tarih yerine bu yazar.
export const TERMIN_YOK = 'Termin yok';
export const terminMetni = (termin: string | null): string => (termin === null ? TERMIN_YOK : tarihMetni(termin));
export function kalanGun(tarih: string): { metin: string; gecikti: boolean } {
  const fark = gunNo(tarih) - gunNo(bugun());
  if (fark === 0) return { metin: 'bugün', gecikti: false };
  return fark > 0 ? { metin: `${fark} gün kaldı`, gecikti: false } : { metin: `${-fark} gün gecikti`, gecikti: true };
}

// "12,5" ve "12.5" sunucuya "12.5" gider; virgül varsa noktalar binliktir ("1.250,5"). Virgülsüz "1.250" binlik de
// üç ondalık da okunabilir: sessizce yorumlanmaz, kullanıcıya sorulur.
const BELIRSIZ = /^\d{1,3}(\.\d{3})+$/;
export const BELIRSIZ_SAYI = 'Noktanın binlik mi ondalık mı olduğu belli değil. Bin iki yüz elli için 1250, bir virgül yirmi beş için 1,25 yazın.';
export function sayiGirdisi(v: string): string {
  const t = v.trim();
  return t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
}
export const belirsizSayi = (v: string): boolean => !v.includes(',') && BELIRSIZ.test(v.trim());
// Boş geçerlidir; harf ya da para işareti taşıyan (Excel'den gelen) metin sunucuya gitmeden işaretlenir.
export function sayiHatasi(v: string): string | undefined {
  if (/[^\d.,\s+-]/.test(v)) return 'Sayı okunamadı; yalnız rakam yazın.';
  // "1,250.5" İngilizce biçimdir; Türkçe okunursa 1,2505 olur.
  if (/,.*\./.test(v)) return 'Virgülden sonra nokta olmaz; bin iki yüz elli buçuk için 1250,5 yazın.';
  return belirsizSayi(v) ? BELIRSIZ_SAYI : undefined;
}
// Sunucunun "1.000" gibi ondalık metni forma virgüllü döner; yoksa belirsiz sayı sayılıp kayıt düzenlenemez.
export const girdiMetni = (m: string): string => miktarMetni(m).replace(/\./g, '');

export const bosYap = (m: string): string | null => (m.trim() === '' ? null : m.trim());

// 3244 b: termin gün ya da tarih olarak girilir; gün sipariş tarihinden takvim günüdür (iş günü değil). Gün metni geçersizse null.
export function gunEkle(tarih: string, gun: number): string {
  const d = new Date(`${tarih}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + gun);
  return d.toISOString().slice(0, 10);
}
export function gunSayisi(baslangic: string, bitis: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baslangic) || !/^\d{4}-\d{2}-\d{2}$/.test(bitis)) return null;
  return Math.round((Date.parse(`${bitis}T00:00:00Z`) - Date.parse(`${baslangic}T00:00:00Z`)) / 86_400_000);
}
