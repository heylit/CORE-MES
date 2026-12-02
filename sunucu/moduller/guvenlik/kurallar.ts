import { adresAraliktaMi } from '#paylasilan/ag-araligi.ts';
import { TOPLU_INDIRME, TOPLU_SILME } from '#cekirdek/toplu-islem.ts';
import type { AgAraligi } from '#paylasilan/ag-araligi.ts';
import type { GuncellemeKanali, PaketTaramasi, YedekDurumu } from '#paylasilan/sozlesme/ayarlar.ts';
import type { AlarmDurumu, AyarDenetimiDurumu, EngelKipi, KorumaDurumu, Onem, RetNedeni, Sinyal } from '#paylasilan/sozlesme/guvenlik.ts';
import type { DiskDurumu, GeriYuklemeDenemesi } from '#paylasilan/sozlesme/saglik.ts';

// Eşikler ekrandan değişmez (çok oturum eşiği hariç, GUV-6 a): kodda sabittir ve testle bağlıdır (VARSAYIM; ön paket Soru 3 ve 4).
export const HATALI_SERI = { pencereSn: 15 * 60, esik: 10 } as const;
export const YAYILAN_DENEME = { pencereSn: 60 * 60, esik: 3 } as const;
export const HEDEFLI_HESAP = { pencereSn: 60 * 60, esik: 3 } as const;
// Çok oturum eşiği Sistem Ayarları'ndan değişir (GUV-6 a, 'guvenlik.cok-oturum-esigi'); buradaki değer ayarın varsayılanıdır.
export const COK_OTURUM = { esik: 4 } as const;
export const cokOturumKosulu = (esik: number): string => `Bir kişinin aynı anda ${String(esik)} ya da daha çok geçerli oturumu.`;
// Kilit bir olaydır: son bir günde kurulan kilitlere bakılır; tarama durup yeniden başlasa da kaçmaz.
export const HESAP_KILIDI = { pencereSn: 24 * 60 * 60 } as const;
// Reddedilen istek serileri (1369). Yalnız rol, kapsam ve dış izleyici reddi sayılır: cihaz profili ve dosya türü reddi telefonun
// olağan davranışıdır (1358), yanlış alarm üretirdi. Farklı uç sayılır: ekranın aynı ucu yoklaması seri sayılmaz (VARSAYIM).
export const YETKI_REDDI_SERISI = { pencereSn: 15 * 60, farkliUc: 5, kapsam: 10 } as const;
export const SAYILAN_RET_NEDENLERI: readonly RetNedeni[] = ['yetki', 'kapsam', 'dis-izleyici'];
// Kapalı iç sistemde bir cihazdan beş farklı var olmayan API adresi tarama aracıdır; oturumu biten ekranın 401'i sayılmaz.
export const ADRES_TARAMASI = { pencereSn: 15 * 60, farkliYol: 5 } as const;
// Okuma hacmi (4119 eki 5): kişinin 24 saatteki okuması rolünün ortalamasının 5 katını ve en az 2000'i geçerse yalnız alarm.
export const OKUMA_HACMI = { kat: 5, enAz: 2000 } as const;
// 4119 yetki sertleştirmesi: rol, rolün işlemleri, kişinin rolleri ve ek işlemleri ile güvenlik ayarlarındaki her değişiklik,
// yapan kişi başına alarm açar (değişiklik defterinden; göçün yaptığı kişisiz değişiklik sayılmaz). Açık alarm sayacını büyütür.
export const YETKI_DEGISIMI = { pencereSn: 24 * 60 * 60 } as const;
// Değişiklik defterinde izlenen tablolar ve gösterilecek sütunlar (denetim modülünün akış sözlüğü).
export const YETKI_TABLOLARI = { rol: ['ad', 'yonetici'], rol_islemi: [], kisi_rolu: [], kisi_islemi: [], ayar: ['deger'] } as const;
export const GUVENLIK_AYAR_ONEKI = 'guvenlik.';

// Göçteki tetikleyiciyle aynı süre (1363 a).
export const RED_SAKLAMA_GUN = 90;
// VPN adres aralığı doluyken bu kurallarda o aralıktan gelen deneme sayılmaz (cihaz adresi kişiyi ayırt etmez).
export const VPN_MUAF_SINYALLER: readonly Sinyal[] = ['yayilan-deneme', 'hedefli-hesap'];

// Göçteki tetikleyiciyle aynı süre; ikisi davranış testiyle bağlıdır.
export const SAKLAMA_GUN = 400;
export const TARAMA_ARALIGI_SN = 60;
// Beş tarama üst üste kaçarsa tarama durmuş sayılır.
export const DURMA_ESIGI_DK = 5;

export const SINYAL_TANIMLARI: Readonly<Record<Sinyal, { onem: Onem; baslik: string; kosul: string }>> = {
  'hatali-giris-serisi': {
    onem: 'orta',
    baslik: 'Hatalı giriş serisi',
    kosul: `Aynı kullanıcı adı ve cihazdan ${HATALI_SERI.pencereSn / 60} dakikada ${HATALI_SERI.esik} ya da daha çok hatalı deneme.`,
  },
  'yayilan-deneme': {
    onem: 'yuksek',
    baslik: 'Bir cihazdan çok ada deneme',
    kosul: `Aynı cihazdan ${YAYILAN_DENEME.pencereSn / 60} dakikada ${YAYILAN_DENEME.esik} ya da daha çok farklı kullanıcı adıyla hatalı deneme.`,
  },
  'hedefli-hesap': {
    onem: 'yuksek',
    baslik: 'Bir hesaba çok cihazdan deneme',
    kosul: `Aynı kullanıcı adına ${HEDEFLI_HESAP.pencereSn / 60} dakikada ${HEDEFLI_HESAP.esik} ya da daha çok farklı cihazdan hatalı deneme.`,
  },
  'cok-oturum': {
    onem: 'orta',
    baslik: 'Çok oturum',
    kosul: cokOturumKosulu(COK_OTURUM.esik),
  },
  'hesap-kilidi': {
    onem: 'orta',
    baslik: 'Hesap kilitlendi',
    kosul: 'Bir kullanıcı adı art arda hatalı denemeyle kilitlendi (oturum modülünün hesap kilidi).',
  },
  'yetki-reddi-serisi': {
    onem: 'yuksek',
    baslik: 'Yetkisiz işlem denemesi',
    kosul: `Bir kişi ${YETKI_REDDI_SERISI.pencereSn / 60} dakikada ${YETKI_REDDI_SERISI.farkliUc} ya da daha çok farklı işlemde yetki reddi `
      + `aldı ya da kapsamı dışındaki kayda ${YETKI_REDDI_SERISI.kapsam} kez erişmeye çalıştı. Telefon ve cihaz kısıtı sayılmaz.`,
  },
  'yetki-degisimi': {
    onem: 'yuksek',
    baslik: 'Yetki değişikliği',
    kosul: `Bir kişi ${YETKI_DEGISIMI.pencereSn / 3600} saat içinde rol, rolün yetkileri, kişiye ek yetki ya da güvenlik ayarı değiştirdi.`,
  },
  'toplu-islem': {
    onem: 'yuksek',
    baslik: 'Toplu silme ya da dosya indirme',
    kosul: `Bir kişi ${TOPLU_SILME.kisa.pencereMs / 60_000} dakikada ${TOPLU_SILME.kisa.esik}'den, 24 saatte ${TOPLU_SILME.uzun[0].esik}'den ya da 7 günde `
      + `${TOPLU_SILME.uzun[1].esik}'den çok kayıt sildi ya da ${TOPLU_INDIRME.pencereMs / 60_000} dakikada ${TOPLU_INDIRME.esik}'den çok dosya indirdi.`,
  },
  'okuma-hacmi': {
    onem: 'yuksek',
    baslik: 'Olağandışı okuma hacmi',
    kosul: `Bir kişinin 24 saatteki okuma sayısı rolünün ortalamasının ${OKUMA_HACMI.kat} katını ve en az ${OKUMA_HACMI.enAz} okumayı geçti.`,
  },
  'adres-taramasi': {
    onem: 'kritik',
    baslik: 'Adres taraması',
    kosul: `Aynı cihazdan ${ADRES_TARAMASI.pencereSn / 60} dakikada ${ADRES_TARAMASI.farkliYol} ya da daha çok farklı var olmayan adres istendi.`,
  },
};

export interface DenemeOzeti {
  kullaniciAdi: string;
  ip: string | null;
  hataliSayi: number;
  sonHatali: string | null;
}

export interface Bulgu {
  sinyal: Sinyal;
  onem: Onem;
  kullaniciAdi: string | null;
  ip: string | null;
  kisiId: number | null;
  sayi: number;
  // Koşulu oluşturan son olayın anı (ISO metni).
  sonOlay: string;
}

const an = (metin: string): number => Date.parse(metin);
const enYeni = (a: string, b: string): string => (an(b) > an(a) ? b : a);

const bulgu = (sinyal: Sinyal, kaynak: Pick<Bulgu, 'kullaniciAdi' | 'ip' | 'kisiId'>, sayi: number, sonOlay: string): Bulgu =>
  ({ sinyal, onem: SINYAL_TANIMLARI[sinyal].onem, ...kaynak, sayi, sonOlay });

// G-02: kisa, son 15 dakikanın ad + cihaz özetidir. Cihazı boş denemeler kendi aralarında tek kaynaktır (G-04).
export function hataliSeriBulgulari(kisa: readonly DenemeOzeti[]): Bulgu[] {
  return kisa
    .filter((s) => s.hataliSayi >= HATALI_SERI.esik && s.sonHatali !== null)
    .map((s) => bulgu('hatali-giris-serisi', { kullaniciAdi: s.kullaniciAdi, ip: s.ip, kisiId: null }, s.hataliSayi, s.sonHatali as string));
}

interface Grup { anahtarlar: Set<string>; sonOlay: string }

// Hatalı denemesi olan ve cihazı bilinen satırlar bir alana göre toplanır; öbür alanın farklı değerleri sayılır.
function grupla(satirlar: readonly DenemeOzeti[], anahtar: (s: DenemeOzeti & { ip: string }) => string, sayilan: (s: DenemeOzeti & { ip: string }) => string): Map<string, Grup> {
  const gruplar = new Map<string, Grup>();
  for (const s of satirlar) {
    // G-04: cihazı boş deneme kaynak ayırt etmez; G-03 ve G-20'de sayılmaz.
    if (s.ip === null || s.hataliSayi < 1 || s.sonHatali === null) continue;
    const d = { ...s, ip: s.ip };
    const g = gruplar.get(anahtar(d)) ?? { anahtarlar: new Set<string>(), sonOlay: s.sonHatali };
    g.anahtarlar.add(sayilan(d));
    g.sonOlay = enYeni(g.sonOlay, s.sonHatali);
    gruplar.set(anahtar(d), g);
  }
  return gruplar;
}

// G-03: uzun, son 60 dakikanın özetidir; aynı cihazdan farklı adlar.
export function yayilanDenemeBulgulari(uzun: readonly DenemeOzeti[]): Bulgu[] {
  return [...grupla(uzun, (s) => s.ip, (s) => s.kullaniciAdi)]
    .filter(([, g]) => g.anahtarlar.size >= YAYILAN_DENEME.esik)
    .map(([ip, g]) => bulgu('yayilan-deneme', { kullaniciAdi: null, ip, kisiId: null }, g.anahtarlar.size, g.sonOlay));
}

// G-20: aynı ada farklı cihazlardan.
export function hedefliHesapBulgulari(uzun: readonly DenemeOzeti[]): Bulgu[] {
  return [...grupla(uzun, (s) => s.kullaniciAdi, (s) => s.ip)]
    .filter(([, g]) => g.anahtarlar.size >= HEDEFLI_HESAP.esik)
    .map(([kullaniciAdi, g]) => bulgu('hedefli-hesap', { kullaniciAdi, ip: null, kisiId: null }, g.anahtarlar.size, g.sonOlay));
}

// G-05: simdi taramanın anıdır (oturum sayısının bir olay zamanı yoktur).
export function cokOturumBulgulari(sayilar: readonly { kisiId: number; acikOturum: number }[], simdi: string, esik: number = COK_OTURUM.esik): Bulgu[] {
  return sayilar
    .filter((s) => s.acikOturum >= esik)
    .map((s) => bulgu('cok-oturum', { kullaniciAdi: null, ip: null, kisiId: s.kisiId }, s.acikOturum, simdi));
}

export interface KilitOzeti {
  kullaniciAdi: string;
  kilitSayisi: number;
  sonKilit: string;
}

// Her yeni kilit yöneticiye alarm olarak düşer. Kapanmış alarmın son gördüğü kilitten sonra kilit yoksa olay işlenmiştir,
// yeniden açılmaz (kapanmışSonOlay: ada göre kapanmış hesap-kilidi alarmlarının en yeni son görülmesi).
export function hesapKilidiBulgulari(kilitler: readonly KilitOzeti[], kapanmisSonOlay: ReadonlyMap<string, string>): Bulgu[] {
  return kilitler
    .filter((k) => {
      const kapanan = kapanmisSonOlay.get(k.kullaniciAdi);
      return kapanan === undefined || an(k.sonKilit) > an(kapanan);
    })
    .map((k) => bulgu('hesap-kilidi', { kullaniciAdi: k.kullaniciAdi, ip: null, kisiId: null }, k.kilitSayisi, k.sonKilit));
}

// K27 a: kapatılan alarmın kaynağında kapanıştan sonra yeni olay yoksa alarm yeniden açılmaz. Olaylar kural penceresinde
// kaldıkça tarama aynı bulguyu üretir; yeni olay, kapanan alarmın son gördüğünden yeni bir olay anı ya da (oturum sayısı gibi
// olay anı olmayan sinyalde) daha büyük sayıdır. Kapanış bu süreden eskiyse koşul sürüyor demektir, alarm yeniden açılır.
export const KAPANAN_ALARM_PENCERESI_SN = 24 * 60 * 60;

export function yeniOlayliBulgular(
  bulgular: readonly Bulgu[],
  kapananlar: readonly (Pick<Bulgu, 'sinyal' | 'kullaniciAdi' | 'ip' | 'kisiId'> & { gozlenenSayi: number; sonGoruldu: string })[],
): Bulgu[] {
  const kapanan = new Map(kapananlar.map((k) => [kaynakAnahtari(k), k]));
  return bulgular.filter((b) => {
    const k = kapanan.get(kaynakAnahtari(b));
    if (k === undefined) return true;
    // Sürekli ölçülen sinyal (oturum sayısı, okuma hacmi) her taramada "şimdi" olur: kapanan alarm yalnız ölçü büyürse açılır.
    return b.sinyal === 'cok-oturum' || b.sinyal === 'okuma-hacmi' ? b.sayi > k.gozlenenSayi : an(b.sonOlay) > an(k.sonGoruldu);
  });
}

// VPN muafiyeti: aralıktaki cihazdan gelen satır cihaza bağlı kurallara (G-03, G-20) girmeden ayıklanır. G-02 ad + cihaz
// çiftine baktığı için etkilenmez.
export function vpnDisindakiler(satirlar: readonly DenemeOzeti[], araliklar: readonly AgAraligi[]): DenemeOzeti[] {
  if (araliklar.length === 0) return [...satirlar];
  return satirlar.filter((s) => s.ip === null || !adresAraliktaMi(s.ip, araliklar));
}

export const kaynakAnahtari = (k: Pick<Bulgu, 'sinyal' | 'kullaniciAdi' | 'ip' | 'kisiId'>): string =>
  JSON.stringify([k.sinyal, k.kullaniciAdi, k.ip, k.kisiId]);

// G-07: koşul sürüyor ve yeni bir şey görüldüyse açık alarmın sayaçları güncellenir; görülmediyse dokunulmaz (her tur yazmasın).
// Giriş sinyalinde yeni hatalı deneme ya da büyüyen sayı, oturum sinyalinde yalnız büyüyen sayı "yeni"dir.
export function alarmGuncellemesi(
  mevcut: { gozlenenSayi: number; sonGoruldu: string },
  b: Bulgu,
): { gozlenenSayi: number; sonGoruldu: string } | null {
  const sayiBuyudu = b.sayi > mevcut.gozlenenSayi;
  const yeniOlay = b.sinyal !== 'cok-oturum' && an(b.sonOlay) > an(mevcut.sonGoruldu);
  if (!sayiBuyudu && !yeniOlay) return null;
  return {
    gozlenenSayi: Math.max(mevcut.gozlenenSayi, b.sayi),
    sonGoruldu: b.sinyal === 'cok-oturum' ? b.sonOlay : enYeni(mevcut.sonGoruldu, b.sonOlay),
  };
}

// G-10: durum yalnız ileri gider. Onay yalnız açıktan, kapatma açık ya da onaylanmıştan.
export const onaylanabilirMi = (durum: AlarmDurumu): boolean => durum === 'acik';
export const kapatilabilirMi = (durum: AlarmDurumu): boolean => durum === 'acik' || durum === 'onaylandi';

// G-17
export function taramaDurduMu(sonTarama: string | null, simdi: string): boolean {
  if (sonTarama === null) return true;
  return an(simdi) - an(sonTarama) > DURMA_ESIGI_DK * 60_000;
}

// Koruma durumu maddeleri (G-23 - G-27): durum yalnız okunan kaynaktan; okunamayan "bilinmiyor"dur, açık ya da kapalı uydurulmaz.
export interface KorumaDegeri { durum: KorumaDurumu; deger: string | null; aciklama: string }

// Sertifikanın bitmesine bu kadar gün kala uyarı verilir (VARSAYIM; telefonlara yeni sertifika dağıtımı için pay).
export const SERTIFIKA_UYARI_GUN = 30;

// G-23: yedek kapalıysa kapalı; sağlık uyarısı (eşik orada) varsa uyarı.
export function yedekMaddesi(yedek: { durum: YedekDurumu; sonYedek: Date | null } | null, uyari: string | null): KorumaDegeri {
  if (yedek === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'Yedek durumu okunamadı.' };
  const deger = yedek.sonYedek === null ? null : yedek.sonYedek.toISOString();
  if (yedek.durum !== 'acik') return { durum: 'kapali', deger, aciklama: uyari ?? 'Yedek kapalı.' };
  if (uyari !== null) return { durum: 'uyari', deger, aciklama: uyari };
  return { durum: 'acik', deger, aciklama: 'Şifreli gece yedeği alınıyor; son yedek süresinde.' };
}

// G-24: kanal yalnız geçerli anahtarla açılır; anahtarsız kanal kapalıdır, imzasız paket yüklenmez.
export function imzaMaddesi(kanal: GuncellemeKanali | null): KorumaDegeri {
  switch (kanal) {
    case null: return { durum: 'bilinmiyor', deger: null, aciklama: 'Güncelleme kanalının durumu okunamadı.' };
    case 'acik': return { durum: 'acik', deger: 'anahtar kurulu', aciklama: 'Güncelleme paketi yalnız imzası kurulu anahtarla doğrulanınca yüklenir.' };
    case 'anahtar-gecersiz': return { durum: 'uyari', deger: null, aciklama: 'İmza anahtarı geçerli değil; güncelleme kanalı kapalı.' };
    case 'anahtar-yok': return { durum: 'kapali', deger: null, aciklama: 'İmza anahtarı tanımlı değil; güncelleme kanalı kapalı, paket yüklenemez.' };
    case 'dizin-yok': return { durum: 'kapali', deger: null, aciklama: 'Güncelleme klasörü tanımlı değil; güncelleme kanalı kapalı, paket yüklenemez.' };
  }
}

export interface HttpsBilgisi { acik: boolean; sertifikaBitis: Date | null }

// G-25
export function httpsMaddesi(h: HttpsBilgisi | null): KorumaDegeri {
  if (h === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'HTTPS ayarı okunamadı.' };
  return h.acik
    ? { durum: 'acik', deger: null, aciklama: 'Arayüz kapısı HTTPS ile sunuluyor.' }
    : { durum: 'kapali', deger: null, aciklama: 'Arayüz kapısı düz HTTP ile sunuluyor; sertifika tanımlı değil (kurulum/https.md).' };
}

// G-26: süresi dolan kapalı, son SERTIFIKA_UYARI_GUN gün uyarı.
export function sertifikaMaddesi(h: HttpsBilgisi | null, simdi: Date): KorumaDegeri {
  if (h === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'HTTPS ayarı okunamadı.' };
  if (!h.acik) return { durum: 'kapali', deger: null, aciklama: 'HTTPS kapalı; sunucuda sertifika yok.' };
  if (h.sertifikaBitis === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'Sertifika dosyası okunamadı; bitiş tarihi bilinmiyor.' };
  const deger = h.sertifikaBitis.toISOString();
  const kalanMs = h.sertifikaBitis.getTime() - simdi.getTime();
  if (kalanMs <= 0) return { durum: 'kapali', deger, aciklama: 'Sertifikanın süresi dolmuş; telefonlar bağlanamaz.' };
  const kalanGun = Math.floor(kalanMs / 86_400_000);
  if (kalanGun < SERTIFIKA_UYARI_GUN) return { durum: 'uyari', deger, aciklama: `Sertifika ${String(kalanGun)} gün içinde bitiyor; yenileyin.` };
  return { durum: 'acik', deger, aciklama: `Sertifika geçerli; bitişe ${String(kalanGun)} gün var.` };
}

// G-27: yazılamayan kayıt kapalı; değiştirme koruması etkin değilse uyarı.
export function denetimMaddesi(d: { yazilir: boolean; degismez: boolean; sonKayit: string | null } | null): KorumaDegeri {
  if (d === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'Denetim kaydının durumu okunamadı.' };
  if (!d.yazilir) return { durum: 'kapali', deger: d.sonKayit, aciklama: 'Uygulama denetim kaydına yazamıyor.' };
  if (!d.degismez) return { durum: 'uyari', deger: d.sonKayit, aciklama: 'Denetim kaydının değiştirme ve silme koruması etkin değil.' };
  return { durum: 'acik', deger: d.sonKayit, aciklama: 'Her yazma kaydedilir; kayıt değiştirilemez ve silinemez. Değer son kaydın zamanı.' };
}

// Sunucu durumu kartı (1061 a). Günlük ya da olay günlüğü bu süreçte kurulmadıysa (test ortamı) bilinmiyor.
export function gunlukMaddesi(d: { sonYazma: Date | null; sonHata: string | null } | null, saklamaGun: number): KorumaDegeri {
  if (d === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'Günlük bu süreçte dosyaya yazılmıyor.' };
  const deger = d.sonYazma === null ? null : d.sonYazma.toISOString();
  if (d.sonHata !== null) return { durum: 'kapali', deger, aciklama: `Günlük dosyasına yazılamıyor: ${d.sonHata}` };
  if (d.sonYazma === null) return { durum: 'uyari', deger: null, aciklama: 'Günlüğe henüz satır yazılmadı.' };
  return { durum: 'acik', deger, aciklama: `Günlük her gün yeni dosyaya yazılıyor ve ${String(saklamaGun)} gün saklanıyor. Değer son satırın zamanı.` };
}

export function olayGunluguMaddesi(d: { sonYazma: Date | null; sonHata: string | null } | null, windows: boolean): KorumaDegeri {
  if (!windows) return { durum: 'bilinmiyor', deger: null, aciklama: 'Olay günlüğüne yalnız Windows sunucuda yazılır.' };
  if (d === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'Olay günlüğü bu süreçte kurulmadı.' };
  const deger = d.sonYazma === null ? null : d.sonYazma.toISOString();
  if (d.sonHata !== null) {
    return { durum: 'uyari', deger, aciklama: `Olay günlüğüne yazılamadı: ${d.sonHata}. TMIV2 kaynağı yönetici hesabıyla bir kez açılır (kurulum/gunluk.md).` };
  }
  if (d.sonYazma === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'Henüz hata olmadı; olay günlüğü ilk hatada denenir.' };
  return { durum: 'acik', deger, aciklama: 'Sunucu hataları Uygulama olay günlüğüne de yazılıyor (kaynak TMIV2). Değer son olayın zamanı.' };
}

const gbMetni = (bayt: number): string => `${(bayt / 1e9).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} GB`;

// Eşik sağlık modülünündür (DiskDurumu.az). Okunamayan disk listede görünmez, durumu düşürmez; hiçbiri okunamazsa bilinmiyor.
export function diskMaddesi(olculer: readonly { ad: string; disk: DiskDurumu | null }[]): KorumaDegeri {
  const okunan = olculer.flatMap((o) => (o.disk === null ? [] : [{ ad: o.ad, disk: o.disk }]));
  if (okunan.length === 0) return { durum: 'bilinmiyor', deger: null, aciklama: 'Disk boş yeri okunamadı.' };
  const deger = okunan.map((o) => `${o.ad}: ${gbMetni(o.disk.bosBayt)} boş / ${gbMetni(o.disk.toplamBayt)}`).join(' · ');
  const az = okunan.filter((o) => o.disk.az).map((o) => o.ad);
  if (az.length > 0) return { durum: 'uyari', deger, aciklama: `Yer az: ${az.join(', ')}. Eski dosyaları temizleyin ya da diski büyütün.` };
  return { durum: 'acik', deger, aciklama: 'Disklerde yer yeterli.' };
}

// Kapı HTTPS'i kendisi sunuyorsa onun sertifikası; vekil bitiriyorsa bilgi işlemin verdiği izlenen sertifika.
export function sunucuSertifikaMaddesi(
  h: HttpsBilgisi | null, izlenen: { tanimli: boolean; bitis: Date | null } | null, simdi: Date,
): KorumaDegeri {
  if (h?.acik === true) return sertifikaMaddesi(h, simdi);
  if (izlenen?.tanimli === true) {
    if (izlenen.bitis === null) return { durum: 'bilinmiyor', deger: null, aciklama: 'İzlenen sertifika dosyası okunamadı (TMIV2_IZLENEN_SERTIFIKA).' };
    return sertifikaMaddesi({ acik: true, sertifikaBitis: izlenen.bitis }, simdi);
  }
  return {
    durum: 'bilinmiyor', deger: null,
    aciklama: 'Sertifika bu sunucuda değil. HTTPS\'i vekil bitiriyorsa süresini izlemek için TMIV2_IZLENEN_SERTIFIKA verilir (kurulum/gunluk.md).',
  };
}

export interface KisiRetOzeti { kisiId: number; farkliUc: number; kapsam: number; sonRet: string }

// Farklı uç ya da kapsam eşiğinden biri aşılınca bulgu; sayı aşılan ölçüdür (ikisi de aşıldıysa büyüğü).
export function yetkiReddiBulgulari(satirlar: readonly KisiRetOzeti[]): Bulgu[] {
  return satirlar
    .filter((r) => r.farkliUc >= YETKI_REDDI_SERISI.farkliUc || r.kapsam >= YETKI_REDDI_SERISI.kapsam)
    .map((r) => bulgu('yetki-reddi-serisi', { kullaniciAdi: null, ip: null, kisiId: r.kisiId }, Math.max(r.farkliUc, r.kapsam), r.sonRet));
}

export interface CihazTaramaOzeti { ip: string; farkliYol: number; sonRet: string }

export function adresTaramasiBulgulari(satirlar: readonly CihazTaramaOzeti[]): Bulgu[] {
  return satirlar
    .filter((r) => r.farkliYol >= ADRES_TARAMASI.farkliYol)
    .map((r) => bulgu('adres-taramasi', { kullaniciAdi: null, ip: r.ip, kisiId: null }, r.farkliYol, r.sonRet));
}

export interface YetkiDegisikligi { kisiId: number | null; tablo: string; anahtar: Readonly<Record<string, unknown>>; zaman: string }

// Ayar tablosunda yalnız güvenlik ayarları sayılır; öbür ayarlar yetki değildir.
export function yetkiDegisimiBulgulari(satirlar: readonly YetkiDegisikligi[]): Bulgu[] {
  const kisiler = new Map<number, { sayi: number; son: string }>();
  for (const d of satirlar) {
    if (d.kisiId === null) continue;
    if (d.tablo === 'ayar' && !String(d.anahtar.anahtar ?? '').startsWith(GUVENLIK_AYAR_ONEKI)) continue;
    const k = kisiler.get(d.kisiId);
    kisiler.set(d.kisiId, k === undefined ? { sayi: 1, son: d.zaman } : { sayi: k.sayi + 1, son: enYeni(k.son, d.zaman) });
  }
  return [...kisiler].map(([kisiId, k]) => bulgu('yetki-degisimi', { kullaniciAdi: null, ip: null, kisiId }, k.sayi, k.son));
}

// 1365 a: kritik alarm güvenliği okuyanlara bildirilir ve olay günlüğüne yazılır. 4119 kural 7: yüksek alarm da bildirilir, ayrı
// türle (alıcısı Bildirim yönetiminden ayrı kapatılabilsin); olay günlüğüne yazılmaz. Orta alarm yalnız listede. Otomatik engel ayrıdır.
export function alarmDuyurusu(b: Pick<Bulgu, 'onem'>): { tur: 'guvenlik.kritik-alarm' | 'guvenlik.yuksek-alarm'; olay: boolean } | null {
  if (b.onem === 'kritik') return { tur: 'guvenlik.kritik-alarm', olay: true };
  if (b.onem === 'yuksek') return { tur: 'guvenlik.yuksek-alarm', olay: false };
  return null;
}

export function alarmDuyuruMetni(b: Pick<Bulgu, 'sinyal' | 'kullaniciAdi' | 'ip' | 'sayi'>, kisiAdi: string | null): string {
  const kaynak = b.kullaniciAdi ?? b.ip ?? kisiAdi ?? '-';
  return `${SINYAL_TANIMLARI[b.sinyal].baslik}: ${kaynak} (${String(b.sayi)})`;
}

// --- Ayar denetimi (2164) ---------------------------------------------------------------------------------------------------------
// Her madde yalnız okunan kaynaktan karar verir; okunamayan kaynak "bilinmiyor"dur. Metin adres, kimlik ya da anahtar değeri taşımaz.
export interface AyarSonucu { durum: AyarDenetimiDurumu; aciklama: string }

const BILINMIYOR = (neden: string): AyarSonucu => ({ durum: 'bilinmiyor', aciklama: neden });
// Geri yükleme denemesi ayda bir önerilir (kurulum/geri-donus-tatbikati.md); birkaç gün pay bırakılır (VARSAYIM).
function saatGunMetni(once: Date, simdi: Date): string {
  const saat = Math.max(0, Math.floor((simdi.getTime() - once.getTime()) / 3_600_000));
  return saat < 48 ? `${String(saat)} saat önce` : `${String(Math.floor(saat / 24))} gün önce`;
}

// Eşik ve uyarı metni sağlık uyarısıyla aynı kaynaktan gelir (yedekUyarisi); burada yalnız sınıflanır.
export function geceYedegiDenetimi(yedek: { durum: YedekDurumu; sonYedek: Date | null } | null, uyari: string | null, simdi: Date): AyarSonucu {
  if (yedek === null) return BILINMIYOR('Yedek durumu okunamadı.');
  if (yedek.durum !== 'acik') return { durum: 'hata', aciklama: uyari ?? 'Yedek kapalı; gece yedeği alınmıyor.' };
  const son = yedek.sonYedek === null ? 'henüz yedek yok' : `son yedek ${saatGunMetni(yedek.sonYedek, simdi)}`;
  if (uyari !== null) return { durum: 'uyari', aciklama: `${uyari} (${son})` };
  return { durum: 'uygun', aciklama: `Şifreli gece yedeği alınıyor; ${son}.` };
}

export function yedekAnahtariDenetimi(durum: YedekDurumu | null): AyarSonucu {
  switch (durum) {
    case null: return BILINMIYOR('Yedek ayarı okunamadı.');
    case 'acik': return { durum: 'uygun', aciklama: 'Tanımlı ve biçimi doğru.' };
    case 'anahtar-yok': return { durum: 'hata', aciklama: 'Tanımlı değil ya da biçimi bozuk; yedek alınmıyor.' };
    case 'dizin-yok': return BILINMIYOR('Yedek klasörü seçilmediği için anahtar denetlenmedi.');
  }
}

// "Az yer" eşiği Sistem durumu kartındakiyle aynıdır (diskDurumu); iki ekran aynı disk için çelişmez (2164-2).
export function yedekDiskiDenetimi(disk: DiskDurumu | null): AyarSonucu {
  if (disk === null) return BILINMIYOR('Yedek klasörünün boş yeri okunamadı.');
  const metin = `${gbMetni(disk.bosBayt)} boş / ${gbMetni(disk.toplamBayt)}`;
  return disk.az ? { durum: 'uyari', aciklama: `Yer az: ${metin}.` } : { durum: 'uygun', aciklama: `Yer yeterli: ${metin}.` };
}

// undefined: deneme kaydı okunmadı (yedek okunamadı); null: hiç deneme yapılmadı.
// Eşik ve metin sağlığın deneme uyarısındandır (denemeUyarisi); burada yalnız sınıflanır.
export function geriYuklemeDenetimi(deneme: GeriYuklemeDenemesi | null | undefined, uyari: string | null, simdi: Date): AyarSonucu {
  if (deneme === undefined) return BILINMIYOR('Deneme kaydı okunamadı.');
  if (deneme !== null && deneme.sonuc === 'basarisiz') return { durum: 'hata', aciklama: uyari ?? 'Son geri yükleme denemesi başarısız oldu.' };
  if (uyari !== null) return { durum: 'uyari', aciklama: uyari };
  if (deneme === null) return { durum: 'uyari', aciklama: 'Yedek hiç geri yüklenerek denenmemiş.' };
  return { durum: 'uygun', aciklama: `Son deneme ${saatGunMetni(new Date(deneme.zaman), simdi)}, başarılı.` };
}

export interface DisBaglantilar { logo: boolean | null; smartes: boolean | null; etiketYazicisi: boolean | null }

// Açık bağlantı kural ihlali değildir (ADR 0013, 0014, 0017): bilgi olarak gösterilir.
export function disBaglantiDenetimi(b: DisBaglantilar): AyarSonucu {
  const metin = (ad: string, acik: boolean | null): string => `${ad} ${acik === null ? 'bilinmiyor' : acik ? 'açık' : 'kapalı'}`;
  return {
    durum: b.logo === null && b.smartes === null && b.etiketYazicisi === null ? 'bilinmiyor' : 'bilgi',
    aciklama: [metin('Logo', b.logo), metin('SmartES', b.smartes), metin('Etiket yazıcısı', b.etiketYazicisi)].join(' · '),
  };
}

// Test robotu anahtarı canlı ortamda bulunmaz (ADR 0019); bulunursa hatadır. Geliştirme kipi uyarıdır (4123): bu kipte kapı bütün
// ağa açılır ve oturum çerezi şifreli bağlantı istemez; gerçek veriyle bu kipte çalışan sunucu "bilgi" diye geçilmemeli.
export function ortamDenetimi(ortam: string | null, robotAnahtariVar: boolean): AyarSonucu {
  if (ortam === null) return BILINMIYOR('Çalışma ortamı okunamadı.');
  if (ortam === 'gelistirme') {
    return {
      durum: 'uyari',
      aciklama: 'Geliştirme kipi: uygulama kapısı bütün ağa açık, oturum çerezi şifreli bağlantı istemiyor. Gerçek veri varsa ortamı canlı yapın (TMIV2_ORTAM=canli).',
    };
  }
  if (ortam !== 'canli') return { durum: 'bilgi', aciklama: `Canlı olmayan ortam (${ortam}).` };
  if (robotAnahtariVar) return { durum: 'hata', aciklama: 'Canlı ortamda test robotu anahtarı tanımlı; kaldırılmalı.' };
  return { durum: 'uygun', aciklama: 'Canlı; test robotu anahtarı tanımlı değil.' };
}

// Rozet Güncelleme sekmesindekiyle aynı ağaca bakar (bütün paketler, 2160-1 b): kritik ya da yüksek açık uyarıdır.
export function calisanSurumDenetimi(
  bilgi: { surum: string | null; tarih: string | null; tarama: PaketTaramasi | null } | null, simdi: Date,
): AyarSonucu {
  if (bilgi === null) return BILINMIYOR('Çalışan sürüm okunamadı.');
  if (bilgi.surum === null) return { durum: 'bilgi', aciklama: 'Sürüm güncelleme paketiyle kurulmamış; paket taraması bilinmiyor.' };
  const bas = bilgi.tarih === null ? bilgi.surum : `${bilgi.surum} · ${saatGunMetni(new Date(bilgi.tarih), simdi)}`;
  if (bilgi.tarama === null) return { durum: 'bilgi', aciklama: `${bas} · paket taraması yok` };
  if (bilgi.tarama.durum === 'yapilamadi') return { durum: 'uyari', aciklama: `${bas} · paket taraması yapılamadı` };
  const { kritik, yuksek } = bilgi.tarama.tum;
  if (kritik > 0 || yuksek > 0) {
    return { durum: 'uyari', aciklama: `${bas} · paket taraması: ${String(kritik)} kritik, ${String(yuksek)} yüksek` };
  }
  return { durum: 'uygun', aciklama: `${bas} · paket taramasında kritik ya da yüksek açık yok` };
}

// 4123: düz HTTP'de parola, PIN ve oturum çerezi ağda açık gider. HTTPS'i önündeki vekil bitiriyorsa (izlenen sertifika tanımlı)
// kapı düz HTTP olsa da bağlantı şifrelidir; bu durum bilgi olarak geçer.
export function httpsDenetimi(h: HttpsBilgisi | null, vekilSertifikasi: boolean | null): AyarSonucu {
  if (h === null) return BILINMIYOR('HTTPS ayarı okunamadı.');
  if (h.acik) return { durum: 'uygun', aciklama: 'Arayüz kapısı HTTPS ile sunuluyor.' };
  if (vekilSertifikasi === true) return { durum: 'bilgi', aciklama: 'Kapı düz HTTP; HTTPS önündeki vekilde bitiyor (izlenen sertifika tanımlı).' };
  return { durum: 'uyari', aciklama: 'Düz HTTP: parola, PIN ve oturum çerezi ağda şifresiz gider. HTTPS kurun (kurulum/https.md).' };
}

export function guncellemeAnahtariDenetimi(kanal: GuncellemeKanali | null): AyarSonucu {
  switch (kanal) {
    case null: return BILINMIYOR('Güncelleme kanalı okunamadı.');
    case 'acik': return { durum: 'uygun', aciklama: 'Tanımlı; paketler imzayla doğrulanıyor.' };
    case 'anahtar-gecersiz': return { durum: 'hata', aciklama: 'Anahtar geçerli değil; güncelleme kanalı kapalı.' };
    case 'anahtar-yok': return { durum: 'uyari', aciklama: 'Anahtar tanımlı değil; güncelleme paketi yüklenemez.' };
    case 'dizin-yok': return { durum: 'uyari', aciklama: 'Güncelleme klasörü tanımlı değil; güncelleme paketi yüklenemez.' };
  }
}

// --- Otomatik engel (4119 a; 1362 a'nın yerine) -----------------------------------------------------------------------------------
// Engel, alarmı açan bulgunun kendisinden doğar: eşik alarm kuralıyla aynıdır, ayrı sayım yoktur. Kip Sistem Ayarları'ndandır.
export interface CihazEngelKurali { sinyal: Sinyal; kapsam: 'tum' | 'giris'; sureSn: number; ayar: 'guvenlik.engel-adres-taramasi' | 'guvenlik.engel-cok-ad' }

export const CIHAZ_ENGEL_KURALLARI = {
  'adres-taramasi': { sinyal: 'adres-taramasi', kapsam: 'tum', sureSn: 60 * 60, ayar: 'guvenlik.engel-adres-taramasi' },
  'cok-ad': { sinyal: 'yayilan-deneme', kapsam: 'giris', sureSn: 30 * 60, ayar: 'guvenlik.engel-cok-ad' },
} as const satisfies Record<string, CihazEngelKurali>;
export type CihazEngelKuralAdi = keyof typeof CIHAZ_ENGEL_KURALLARI;
export const CIHAZ_ENGEL_KURAL_ADLARI = Object.keys(CIHAZ_ENGEL_KURALLARI) as CihazEngelKuralAdi[];

// Ayarda tanınmayan değer engel koymaz (kapalı sayılır): yanlış engel üretimi durdurur, eksik engel yalnız alarmda kalır.
export const engelKipiCoz = (deger: unknown): EngelKipi => (deger === 'kaydet' || deger === 'engelle' ? deger : 'kapali');

export interface CihazEngelAdayi { kural: CihazEngelKuralAdi; kip: 'kaydet' | 'engelle'; kapsam: 'tum' | 'giris'; ip: string; sayi: number; sureSn: number }

export const engelKaynakAnahtari = (kural: string, ip: string): string => JSON.stringify([kural, ip]);

// Muafiyet (kurgu ortak kuralı): VPN aralığı kişiyi ayırt etmez; yöneticinin açık oturumu olan cihaz engellenirse engeli kaldıracak
// kişi de dışarıda kalır. Kayıtlı ortak cihaz kapıda (çerezle) muaftır, adresle değil: aynı adresteki kayıtsız istek engellenir.
export const SUREKLI_MUAF_ADRESLER: readonly string[] = ['127.0.0.1', '::1'];

export function cihazMuafMi(ip: string, vpn: readonly AgAraligi[], yoneticiAdresleri: ReadonlySet<string>): boolean {
  return yoneticiAdresleri.has(ip) || (vpn.length > 0 && adresAraliktaMi(ip, vpn));
}

// Aynı kaynağa etkin engel (ya da kaydet kipinde süresi sürmekte olan kayıt) varsa yenisi yazılmaz. Engel bittikten ya da
// kaldırıldıktan sonra yeni engel yalnız o andan sonra görülen olayla gelir: kaldırılan engel aynı eski olaylarla dakikasında
// geri gelmez (K27 a ile aynı ilke). sonEngel: kaynağın son engelinin başlangıç ya da kaldırılma anının yenisi.
export function cihazEngelAdaylari(
  bulgular: readonly Bulgu[],
  kipler: Readonly<Record<CihazEngelKuralAdi, EngelKipi>>,
  kaynak: { etkin: ReadonlySet<string>; sonEngel: ReadonlyMap<string, string> },
  muafMi: (ip: string) => boolean,
): CihazEngelAdayi[] {
  const adaylar: CihazEngelAdayi[] = [];
  for (const kural of CIHAZ_ENGEL_KURAL_ADLARI) {
    const tanim = CIHAZ_ENGEL_KURALLARI[kural];
    const kip = kipler[kural];
    if (kip === 'kapali') continue;
    for (const b of bulgular) {
      if (b.sinyal !== tanim.sinyal || b.ip === null) continue;
      const anahtar = engelKaynakAnahtari(kural, b.ip);
      if (kaynak.etkin.has(anahtar)) continue;
      const son = kaynak.sonEngel.get(anahtar);
      if (son !== undefined && an(b.sonOlay) <= an(son)) continue;
      if (muafMi(b.ip)) continue;
      adaylar.push({ kural, kip, kapsam: tanim.kapsam, ip: b.ip, sayi: b.sayi, sureSn: tanim.sureSn });
    }
  }
  return adaylar;
}

// Kural 3, yetki reddi serisi (4119 a): eşik alarmla aynıdır (YETKI_REDDI_SERISI); "engelle"de kişinin oturumları kapanır ve kişi
// 15 dakika giremez. Kişi kuralıdır: kayıtlı cihaz ve VPN muafiyeti uygulanmaz (4119 eki 2), yalnız son etkin yönetici muaftır.
export const YETKI_REDDI_ENGELI = { ayar: 'guvenlik.engel-yetki-reddi', sureSn: 15 * 60 } as const;

// Uzun pencere (4119 eki 4): yavaş yayılan seri kısa eşiğin altında kalır. Kişi başına 24 saat ve 7 gün birikimli eşik; kip her
// zaman "yalnız kaydet" ve alarmdır (kural kapalıysa yazılmaz). Eşikler kısa pencerenin 3 ve 6 katı (VARSAYIM; ölçümle değişir).
export const UZUN_PENCERELER = [
  { pencereSn: 24 * 3600, farkliUc: YETKI_REDDI_SERISI.farkliUc * 3, kapsam: YETKI_REDDI_SERISI.kapsam * 3 },
  { pencereSn: 7 * 24 * 3600, farkliUc: YETKI_REDDI_SERISI.farkliUc * 6, kapsam: YETKI_REDDI_SERISI.kapsam * 6 },
] as const;

export interface KisiEngelAdayi { kural: 'yetki-reddi'; kip: 'kaydet' | 'engelle'; kapsam: 'kisi'; kisiId: number; sayi: number; sureSn: number; sonOlay: string }

// Kaynak kişi ve penceredir (süre): kısa pencerenin engeli uzun pencerenin kaydını, uzunun kaydı kısanın engelini bekletmez.
export const kisiEngelKaynakAnahtari = (kisiId: number, sureSn: number): string => JSON.stringify(['yetki-reddi', kisiId, sureSn]);

const esikAsildi = (r: KisiRetOzeti, e: { farkliUc: number; kapsam: number }): boolean => r.farkliUc >= e.farkliUc || r.kapsam >= e.kapsam;

// Cihaz kuralıyla aynı ilke: etkin kayıt varken yenisi yazılmaz; biten ya da kaldırılan kaydın ardından yeni kayıt yalnız yeni
// olayla gelir.
export function kisiEngelAdaylari(
  ozetler: { kisa: readonly KisiRetOzeti[]; uzun: readonly (readonly KisiRetOzeti[])[] },
  kip: EngelKipi,
  kaynak: { etkin: ReadonlySet<string>; sonEngel: ReadonlyMap<string, string> },
  muafKisi: number | null,
): KisiEngelAdayi[] {
  if (kip === 'kapali') return [];
  const pencereler = [
    { esik: YETKI_REDDI_SERISI, kip, sureSn: YETKI_REDDI_ENGELI.sureSn, satirlar: ozetler.kisa },
    ...UZUN_PENCERELER.map((p, i) => ({ esik: p, kip: 'kaydet' as const, sureSn: p.pencereSn, satirlar: ozetler.uzun[i] ?? [] })),
  ];
  const adaylar: KisiEngelAdayi[] = [];
  for (const p of pencereler) {
    for (const r of p.satirlar) {
      if (!esikAsildi(r, p.esik)) continue;
      const anahtar = kisiEngelKaynakAnahtari(r.kisiId, p.sureSn);
      if (kaynak.etkin.has(anahtar)) continue;
      const son = kaynak.sonEngel.get(anahtar);
      if (son !== undefined && an(r.sonRet) <= an(son)) continue;
      // Son etkin yönetici engellenmez; kaydı yine yazılır (ölçüm ve iz kalır, kendini dışarıda bırakmaz).
      const adayKip = p.kip === 'engelle' && r.kisiId === muafKisi ? 'kaydet' : p.kip;
      adaylar.push({ kural: 'yetki-reddi', kip: adayKip, kapsam: 'kisi', kisiId: r.kisiId, sayi: Math.max(r.farkliUc, r.kapsam), sureSn: p.sureSn, sonOlay: r.sonRet });
    }
  }
  return adaylar;
}

// Uzun pencerenin alarmı: kısa pencerede bulgusu olmayan kişiye aynı sinyalle (kaynak kişi; açık alarm sayacı güncellenir).
export function uzunPencereBulgulari(kisa: readonly Bulgu[], uzun: readonly (readonly KisiRetOzeti[])[]): Bulgu[] {
  const gorulen = new Set(kisa.filter((b) => b.sinyal === 'yetki-reddi-serisi').map((b) => b.kisiId));
  const bulgular: Bulgu[] = [];
  UZUN_PENCERELER.forEach((p, i) => {
    for (const r of uzun[i] ?? []) {
      if (!esikAsildi(r, p) || gorulen.has(r.kisiId)) continue;
      gorulen.add(r.kisiId);
      bulgular.push(bulgu('yetki-reddi-serisi', { kullaniciAdi: null, ip: null, kisiId: r.kisiId }, Math.max(r.farkliUc, r.kapsam), r.sonRet));
    }
  });
  return bulgular;
}

export const YETKI_REDDI_ENGEL_BASLIGI = 'Yetki reddi serisindeki kişi durduruldu';

export function kisiEngelDuyuruMetni(a: Pick<KisiEngelAdayi, 'sayi' | 'sureSn'>, kisiAdi: string | null): string {
  return `${kisiAdi ?? 'Bilinmeyen kişi'} (${String(a.sayi)}); oturumları kapandı, ${String(a.sureSn / 60)} dakika giremez. Güvenlik Merkezi > Oturumlar ve kilitler > Otomatik engeller'den kaldırılabilir.`;
}

export const ENGEL_BASLIKLARI: Readonly<Record<CihazEngelKuralAdi, string>> = {
  'adres-taramasi': 'Adres taraması yapan cihaz engellendi',
  'cok-ad': 'Çok adla giriş deneyen cihazın girişi engellendi',
};

export function engelDuyuruMetni(a: Pick<CihazEngelAdayi, 'ip' | 'sayi' | 'sureSn'>): string {
  return `${a.ip} (${String(a.sayi)}); ${String(a.sureSn / 60)} dakika. Güvenlik Merkezi > Oturumlar ve kilitler > Otomatik engeller'den kaldırılabilir.`;
}

// Genel istek sınırı (kural 4): sayım çekirdekte (cekirdek/istek-siniri.ts); tarama kipi oraya verir, aşımları buraya yazar.
export const ISTEK_SINIRI_AYARI = 'guvenlik.engel-istek-siniri';

export function istekSiniriDuyuruMetni(a: { ip: string | null; sayi: number }, kisiAdi: string | null): string {
  return `${kisiAdi ?? a.ip ?? 'bilinmeyen kaynak'} (bir dakikada ${String(a.sayi)} istek); 1 dakika. Güvenlik Merkezi > Oturumlar ve kilitler > Otomatik engeller'den kaldırılabilir.`;
}
export const ISTEK_SINIRI_BASLIGI = 'İstek hızı sınırını aşan kaynak durduruldu';

// Mesai dışı giriş (dilim 4c, karar B): kayıt kişiye "giriş" kapsamıyla, adressiz yazılır (adresli giriş satırı cihazı engellerdi).
// Süre kayıt içindir: girişin reddi anlıktır, sonraki giriş yine denetlenir.
export const MESAI_DISI_AYARI = 'guvenlik.engel-mesai-disi';
export const MESAI_DISI_KAYIT_SN = 60;

// Muaf roller kodla saklanır; var olmayan kod (silinmiş rol) yok sayılır.
export function muafRolIdleri(kodlar: readonly string[], roller: readonly { id: number; kod: string }[]): number[] {
  const istenen = new Set(kodlar);
  return roller.filter((r) => istenen.has(r.kod)).map((r) => r.id);
}

// Tamponda aynı kişinin girişleri bir satırda sayılır; kip en sert olanıdır (engelle).
export function mesaiDisiSatirlari(girisler: readonly { kip: 'kaydet' | 'engelle'; kisiId: number }[]): { kisiId: number; kip: 'kaydet' | 'engelle'; sayi: number }[] {
  const kisiler = new Map<number, { kisiId: number; kip: 'kaydet' | 'engelle'; sayi: number }>();
  for (const g of girisler) {
    const k = kisiler.get(g.kisiId) ?? { kisiId: g.kisiId, kip: g.kip, sayi: 0 };
    k.sayi += 1;
    if (g.kip === 'engelle') k.kip = 'engelle';
    kisiler.set(g.kisiId, k);
  }
  return [...kisiler.values()];
}

// Toplu silme (kural 5a): sayım çekirdekte (cekirdek/toplu-islem.ts); tarama kipi ve son yöneticiyi oraya verir, aşımları
// buraya yazar. Kısa pencere "engelle"de kişinin silme komutları durur; uzun pencereler (eki 4) yalnız kaydedilir.
export const TOPLU_ISLEM_AYARI = 'guvenlik.engel-toplu-islem';
export const TOPLU_ISLEM_BASLIGI = 'Toplu silme yapan kişinin silme işlemleri durduruldu';

export function topluIslemDuyuruMetni(a: { sayi: number; pencereMs: number }, kisiAdi: string | null): string {
  return `${kisiAdi ?? 'Bilinmeyen kişi'} (${String(Math.round(a.pencereMs / 60_000))} dakikada ${String(a.sayi)} silme); silme işlemleri en çok 24 saat durur. Güvenlik Merkezi > Oturumlar ve kilitler > Otomatik engeller'den kaldırılabilir.`;
}

// Kural 5'in alarmı: çekirdeğin her aşımı (silme ya da indirme, her pencere) kişiye bir bulgudur.
export function topluIslemBulgulari(asimlar: readonly { kisiId: number; sayi: number }[], simdi: string): Bulgu[] {
  return asimlar.map((a) => bulgu('toplu-islem', { kullaniciAdi: null, ip: null, kisiId: a.kisiId }, a.sayi, simdi));
}

// Eki 5: rol ortalaması o rolde son 24 saatte okuyan öbür kişilerin ortalamasıdır (okumayan kişi ortalamayı düşürmez). Birden çok
// rolü olan kişi en yüksek ortalamalı rolüyle karşılaştırılır (yanlış alarm azdır); rolünde başka okuyan yoksa ya da rolsüzse
// öbür bütün okuyanlarla; kimse yoksa yalnız en az eşiği uygulanır.
export function okumaHacmiBulgulari(
  hacimler: readonly { kisiId: number; sayi: number }[], kisiRolleri: ReadonlyMap<number, readonly number[]>, simdi: string,
): Bulgu[] {
  // Kişi kendi ortalamasına girmez: yoksa az kişili rolde tek büyük okuma ortalamayı kendisi şişirir ve alarm hiç çıkmaz.
  const roller = new Map<number, { toplam: number; adet: number }>();
  for (const h of hacimler) {
    for (const r of kisiRolleri.get(h.kisiId) ?? []) {
      const g = roller.get(r) ?? { toplam: 0, adet: 0 };
      roller.set(r, { toplam: g.toplam + h.sayi, adet: g.adet + 1 });
    }
  }
  const genelToplam = hacimler.reduce((t, h) => t + h.sayi, 0);
  const obur = (g: { toplam: number; adet: number }, kendi: number): number | null => (g.adet > 1 ? (g.toplam - kendi) / (g.adet - 1) : null);
  return hacimler.flatMap((h) => {
    const rolOrtalamalari = (kisiRolleri.get(h.kisiId) ?? []).flatMap((r) => {
      const g = roller.get(r);
      const o = g === undefined ? null : obur(g, h.sayi);
      return o === null ? [] : [o];
    });
    const taban = rolOrtalamalari.length > 0 ? Math.max(...rolOrtalamalari) : (obur({ toplam: genelToplam, adet: hacimler.length }, h.sayi) ?? 0);
    const esik = Math.max(OKUMA_HACMI.enAz, OKUMA_HACMI.kat * taban);
    return h.sayi > esik ? [bulgu('okuma-hacmi', { kullaniciAdi: null, ip: null, kisiId: h.kisiId }, h.sayi, simdi)] : [];
  });
}

// Koruma maddesi: en az bir kural engelliyorsa açık; yalnız kaydediyorsa uyarı (engel yok, ölçüm var); hepsi kapalıysa kapalı.
export function otomatikEngelMaddesi(kipler: readonly EngelKipi[], etkinEngel: number): KorumaDegeri {
  const deger = `${String(etkinEngel)} etkin engel`;
  if (kipler.includes('engelle')) {
    return { durum: 'acik', deger, aciklama: 'Eşiği aşan kaynak süreyle engellenir; kayıtlı ortak cihaz, VPN aralığı ve son etkin yöneticinin cihazı cihaz engelinden muaftır.' };
  }
  if (kipler.includes('kaydet')) return { durum: 'uyari', deger, aciklama: 'Otomatik engel yalnız kaydediyor; engel uygulanmıyor.' };
  return { durum: 'kapali', deger, aciklama: 'Otomatik engel kapalı; alarm yalnız duyurur.' };
}
