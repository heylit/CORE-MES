import type { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type { DEGISIKLIK_YONETIMI_ISLEMLERI } from '#paylasilan/islemler/degisiklik-yonetimi.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/Rozet.tsx';
import type { Durum as KalibrasyonDurumu } from '#paylasilan/sozlesme/kalibrasyon.ts';
import type {
  PpapAletKalibrasyonu, PpapGeregi, PpapKaynagi, PpapMusteriKarari, PpapNedeni, PpapOgeDurumu, PpapOgesi, PpapPaketOzeti, PpapPswDurumu,
} from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';

// PPAP klasörünün etiketleri ve gruplaması (3975 1 b): solda ayraçlar gereğe göre gruplanır, sağda seçilen öğenin kanıtı.
export const DURUM_ADI: Readonly<Record<PpapOgeDurumu, { metin: string; ton: RozetTonu }>> = {
  tamam: { metin: 'Tamam', ton: 'tamam' }, eksik: { metin: 'Eksik', ton: 'hata' }, bekliyor: { metin: 'Bekliyor', ton: 'uyari' }, gerekmez: { metin: 'Gerekmez', ton: 'pasif' },
};
export const GEREK_ADI: Readonly<Record<PpapGeregi, string>> = { gonder: 'Gönder', sakla: 'Sakla', musteri: 'Müşteri belirler' };
export const KAYNAK_ADI: Readonly<Record<PpapKaynagi, string>> = {
  resim: 'Resim ve balonlar', proses: 'Proses dosyası', pfmea: 'PFMEA yayını', msa: 'MSA çalışmaları', psw: 'PSW durumu', elle: 'Elle (kanıt)',
};
export const NEDEN_ADI: Readonly<Record<PpapNedeni, string>> = {
  'yeni-parca': 'Yeni parça', 'muhendislik-degisikligi': 'Mühendislik değişikliği', 'proses-degisikligi': 'Proses değişikliği',
  'malzeme-tedarikci': 'Malzeme ya da tedarikçi değişikliği', 'tezgah-tasima': 'Tezgâh ya da yer değişikliği', diger: 'Diğer',
};
export const PSW_ADI: Readonly<Record<PpapPswDurumu, { metin: string; ton: RozetTonu }>> = {
  hazirlaniyor: { metin: 'Hazırlanıyor', ton: 'bilgi' }, gonderildi: { metin: 'Gönderildi', ton: 'uyari' }, onaylandi: { metin: 'Onaylandı', ton: 'tamam' },
  sartli: { metin: 'Şartlı onay', ton: 'uyari' }, ret: { metin: 'Reddedildi', ton: 'hata' },
};
// Sözleşme değerleri istemciye tip olarak gelir (zod paketi istemciye girmez); listeler buradaki adlardan türer.
export const NEDENLER = Object.keys(NEDEN_ADI) as PpapNedeni[];
export const PSW_DURUMLARI = Object.keys(PSW_ADI) as PpapPswDurumu[];
// 3975: kullanıcı kararı, varsayılan seviye 3 (sunucuda PPAP_SEVIYE_VARSAYILAN ile aynı).
export const SEVIYE_VARSAYILAN = 3;
export const SEVIYE_ACIKLAMASI: Readonly<Record<number, string>> = {
  1: 'Yalnız PSW (ve görünüş raporu) gönderilir.',
  2: 'PSW, örnek parça ve sınırlı veri gönderilir.',
  3: 'PSW, örnek parça ve bütün destek verisi gönderilir.',
  4: 'PSW ve müşterinin öğe öğe belirlediği kayıtlar.',
  5: 'PSW ve örnek parça; bütün veri atölyede incelenir.',
};

export interface AyracGrubu { anahtar: PpapGeregi; baslik: string; ogeler: PpapOgesi[] }
export function ayracGruplari(ogeler: readonly PpapOgesi[], seviye: number): AyracGrubu[] {
  const grup = (g: PpapGeregi, baslik: string): AyracGrubu => ({ anahtar: g, baslik, ogeler: ogeler.filter((o) => o.gerek === g) });
  return [grup('gonder', `Gönderilecek (seviye ${String(seviye)})`), grup('musteri', 'Müşterinin belirleyeceği'), grup('sakla', 'Atölyede saklanacak')]
    .filter((g) => g.ogeler.length > 0);
}

export const dosyaBasligi = (d: { id: number; parcaKodu: string | null; parcaAdi: string | null; revizyon: string | null }): string =>
  `PPAP-${String(d.id)} · ${[d.parcaKodu, d.parcaAdi].filter(Boolean).join(' ') || 'Parça'}${d.revizyon === null ? '' : `, Rev ${d.revizyon}`}`;

// PSW "gönderildi" iken içerik gönderilen hâliyle kalır (sunucu PPAP-13); onaylanan ya da reddedilen dosya kapalıdır.
export const icerikYazilir = (d: { kapali: boolean; pswDurumu: PpapPswDurumu }): boolean => !d.kapali && d.pswDurumu !== 'gonderildi';

// 4206 D1a: öğe içeriğinin etiketleri. Tolerans yazılı metin; yoksa alt-üst sınırdan; ikisi de yoksa boş (uydurulmaz).
export function sinirMetni(b: { tolerans: string | null; alt: string | null; ust: string | null }): string {
  if (b.tolerans) return b.tolerans;
  const sayi = (s: string | null) => (s === null ? null : Number(s).toLocaleString('tr-TR', { maximumFractionDigits: 6 }));
  const alt = sayi(b.alt), ust = sayi(b.ust);
  if (alt !== null && ust !== null) return `${alt} – ${ust}`;
  if (alt !== null) return `≥ ${alt}`;
  if (ust !== null) return `≤ ${ust}`;
  return '—';
}
export const NUMUNE_KARARI: Readonly<Record<'onay' | 'ret' | 'sapma', { metin: string; ton: RozetTonu }>> = {
  onay: { metin: 'Onaylandı', ton: 'tamam' }, ret: { metin: 'Reddedildi', ton: 'hata' }, sapma: { metin: 'Sapma onayı', ton: 'uyari' },
};
export const MSA_DURUMU: Readonly<Record<'yeterli' | 'sartli' | 'yetersiz', { metin: string; ton: RozetTonu }>> = {
  yeterli: { metin: 'Yeterli', ton: 'tamam' }, sartli: { metin: 'Şartlı', ton: 'uyari' }, yetersiz: { metin: 'Yetersiz', ton: 'hata' },
};

// %GRR tolerans tabanlıdır; çalışmada tolerans yoksa toplam değişkenlik tabanlı değer gösterilir ve hangisi olduğu yazılır.
export function grrDegeri(c: { yuzdeGrr: number | null; yuzdeGrrTolerans: number | null }): { deger: number; taban: 'tolerans' | 'toplam' } | null {
  if (c.yuzdeGrrTolerans !== null) return { deger: c.yuzdeGrrTolerans, taban: 'tolerans' };
  return c.yuzdeGrr === null ? null : { deger: c.yuzdeGrr, taban: 'toplam' };
}

// 4206 D1b: boyutsal sonuçta ölçülen: sayı Türkçe ondalıkla, nitel sonuç adıyla.
export function olcumSonucMetni(o: { deger: string | null; nitel: 'gecer' | 'gecmez' | null }): string {
  if (o.deger !== null) return Number(o.deger).toLocaleString('tr-TR', { maximumFractionDigits: 6 });
  return o.nitel === 'gecer' ? 'Geçer' : o.nitel === 'gecmez' ? 'Geçmez' : '—';
}

// Durumu elle işaretlenen ama verisi ayrıntıda gösterilen öğe (7, 9, 11 kaynaksız): "kaynağı yok" demek yanıltır; veri sistemdendir,
// yalnız durum elle verilir.
export function ogeKaynakMetni(kaynak: PpapKaynagi, veriGosterilir: boolean, ekOgesi = false): { kaynak: string; not: string } {
  if (kaynak !== 'elle') return { kaynak: KAYNAK_ADI[kaynak], not: 'Durum kaynağından okunur; elle yalnız "gerekmez" işaretlenir.' };
  // 4206 D2c: kanıt ek dosyasıdır; "gerekmez" gerekçe ister (sunucu da reddeder).
  if (ekOgesi) return { kaynak: 'Ek dosya (durum elle)', not: 'Kanıt dosyasını ekleyin ya da "gerekmez" işaretleyip gerekçesini yazın.' };
  if (veriGosterilir) return { kaynak: 'Sistem verisi (durum elle)', not: 'Veri sistemden gösterilir; durumu inceleyip elle işaretleyin.' };
  return { kaynak: KAYNAK_ADI.elle, not: 'Bu öğenin sistemde kaynağı yok: kanıtı açıklamaya yazıp işaretleyin.' };
}

// 4206 D2c: ek dosya boyutu (KB altı 1 KB, MB bir ondalık).
export function boyutMetni(bayt: number): string {
  if (bayt < 1024 * 1024) return `${String(Math.max(1, Math.round(bayt / 1024)))} KB`;
  return `${(bayt / (1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
}

// 4206 D2b: öğe 16'da balon aletinin Kalibrasyondaki karşılığı. Tek alette durum ve vade; tür ya da ortak adda kaç aletin geçerli olduğu.
export const KALIBRASYON_DURUMU: Readonly<Record<KalibrasyonDurumu, { metin: string; ton: RozetTonu }>> = {
  gecerli: { metin: 'Geçerli', ton: 'tamam' }, yaklasan: { metin: 'Vadesi yaklaşıyor', ton: 'uyari' }, gecmis: { metin: 'Kalibrasyonu geçmiş', ton: 'hata' },
  'kayit-yok': { metin: 'Kalibrasyon kaydı yok', ton: 'bilgi' }, 'kullanim-disi': { metin: 'Kullanım dışı', ton: 'pasif' },
};
// no ve vade ayrı döner: dar ekranda vade tek satırda kalsın, no ile bölünmesin.
export function kalibrasyonOzeti(k: PpapAletKalibrasyonu): { metin: string; ton: RozetTonu; no: string | null; vade: string | null } {
  if (k.eslesme === 'yok') return { metin: 'Kayıtlı alet değil', ton: 'pasif', no: null, vade: null };
  if (k.eslesme === 'tur') {
    const ton: RozetTonu = k.gecerli === k.toplam ? 'tamam' : k.gecerli === 0 ? 'hata' : 'uyari';
    return { metin: `${String(k.gecerli)}/${String(k.toplam)} alet geçerli`, ton, no: null, vade: null };
  }
  const d = KALIBRASYON_DURUMU[k.durum];
  const vade = k.durum === 'kullanim-disi' || k.vade === null ? null : k.vade.split('-').reverse().join('.');
  return { metin: d.metin, ton: d.ton, no: k.no, vade };
}

// 4206 D3c: PPAP PDF'i öğe 10 belge adlarını ve öğe 2 değişiklik kayıtlarını süzmeden taşır; üretme ve indirme sunucudaki gibi stok belge
// okuması (stok sayfası ya da bir stok işlemi) VE bir değişiklik yönetimi işlemi ister. Listeler sözleşmeden değer olarak ithal edilmez;
// eksik işlem tip denetiminde yakalanır.
const STOK_OKUMA = ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.geri-al', 'stok.toplama', 'stok.statu-degistir', 'stok.eksi-onayla', 'stok.skt-onayla'] as const;
const DY_OKUMA = [
  'degisiklik-yonetimi.talep-ac', 'degisiklik-yonetimi.siniflandir', 'degisiklik-yonetimi.ccb-karar', 'degisiklik-yonetimi.musteri-onayi',
  'degisiklik-yonetimi.emir-ac', 'degisiklik-yonetimi.revizyon-hazirla', 'degisiklik-yonetimi.yayinla', 'degisiklik-yonetimi.karar-ver',
  'degisiklik-yonetimi.mrb-karar', 'degisiklik-yonetimi.fai-onayla', 'degisiklik-yonetimi.kapat',
  'degisiklik-yonetimi.ecn-teyit-uretim', 'degisiklik-yonetimi.ecn-teyit-kalite', 'degisiklik-yonetimi.ecn-teyit-takimhane',
  'degisiklik-yonetimi.ecn-teyit-satin-alma', 'degisiklik-yonetimi.ecn-teyit-depo', 'degisiklik-yonetimi.konfigurasyon-kilitle',
  'degisiklik-yonetimi.ccb-kalite', 'degisiklik-yonetimi.ccb-planlama', 'degisiklik-yonetimi.ccb-uretim', 'degisiklik-yonetimi.ccb-tasarim',
  'degisiklik-yonetimi.oku',
] as const;
const stokTam: [Exclude<(typeof STOK_ISLEMLERI)[number], (typeof STOK_OKUMA)[number]>] extends [never] ? true : never = true;
const dyTam: [Exclude<(typeof DEGISIKLIK_YONETIMI_ISLEMLERI)[number], (typeof DY_OKUMA)[number]>] extends [never] ? true : never = true;
export const ppapPdfIzni = (islemler: readonly string[]): boolean =>
  stokTam && dyTam && islemler.some((i) => (STOK_OKUMA as readonly string[]).includes(i)) && islemler.some((i) => (DY_OKUMA as readonly string[]).includes(i));

// 4206 D4: parça ağırlığı (kg). Girişte virgül de ondalık sayılır; sunucunun kuralı: en çok 8 tam, 4 ondalık basamak, sıfırdan büyük.
// Boş giriş alanı temizler (null); kurala uymayan giriş 'hata'.
export function agirlikGirdisi(m: string): string | null | 'hata' {
  const t = m.trim().replace(',', '.');
  if (t === '') return null;
  return /^\d{1,8}(\.\d{1,4})?$/.test(t) && Number(t) > 0 ? t : 'hata';
}
// Sunucunun numeric metni ("1.2500") ekranda ve PDF'te "1,25 kg".
export const agirlikMetni = (kg: string | null | undefined): string | null =>
  (kg === null || kg === undefined || kg === '' ? null : `${Number(kg).toLocaleString('tr-TR', { maximumFractionDigits: 4 })} kg`);
// Onay ve hazırlama satırındaki kişi: "Ad (görev)"; görevsiz kişide yalnız ad.
export const kisiUnvanMetni = (ad: string | null | undefined, unvan: string | null | undefined): string | null =>
  (ad ? (unvan ? `${ad} (${unvan})` : ad) : null);

// 4206 D5: gönderim kapısı (sunucu da denetler). Son paket yoksa, gönderildiyse, onaysız ya da PDF'sizse düğme yerine yapılacak iş
// yazılır (sıra sunucununki). Eksik öğe ve "paketten sonra dosya değişti" paketin donmuş içeriğinden, düğmeye basınca okunur.
export function gonderimEngeli(son: Pick<PpapPaketOzeti, 'no' | 'onaylandi' | 'pdfOzeti' | 'gonderme'> | undefined): string | null {
  if (son === undefined) return 'Göndermek için önce paket hazırlanır';
  const p = `P${String(son.no)}`;
  if (son.gonderme !== null) return `${p} gönderildi; yeniden göndermek için yeni paket hazırlanır`;
  if (son.onaylandi === null) return `Göndermek için önce ${p} onaylanır`;
  if (son.pdfOzeti === null) return `Göndermek için önce ${p} PDF'i üretilir`;
  return null;
}
export const MUSTERI_KARARLARI = ['onaylandi', 'sartli', 'ret'] as const satisfies readonly PpapMusteriKarari[];
// Şartlı onay ve retde müşterinin notu zorunludur (sunucuda kararNotuGerekir).
export const kararNotuGerekir = (k: PpapMusteriKarari): boolean => k !== 'onaylandi';
export const KARAR_NOTU_SINIRI = 500;

// İmzalı PSW sunucuda türüyle saklanır; indirilen dosyanın uzantısı ilk baytlardan (PDF, PNG, JPEG; başkası .bin).
export function ekTuru(veri: Uint8Array): { uzanti: string; mime: string } {
  const bas = (b: readonly number[]) => b.every((x, i) => veri[i] === x);
  if (bas([0x25, 0x50, 0x44, 0x46])) return { uzanti: 'pdf', mime: 'application/pdf' };
  if (bas([0x89, 0x50, 0x4e, 0x47])) return { uzanti: 'png', mime: 'image/png' };
  if (bas([0xff, 0xd8, 0xff])) return { uzanti: 'jpg', mime: 'image/jpeg' };
  return { uzanti: 'bin', mime: 'application/octet-stream' };
}
