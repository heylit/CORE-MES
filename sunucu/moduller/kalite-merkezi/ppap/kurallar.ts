import type { Durum as AletDurumu } from '#paylasilan/sozlesme/kalibrasyon.ts';
import type {
  PpapAletKalibrasyonu, PpapElleDurumu, PpapMusteriKarari, PpapGeregi, PpapKaynagi, PpapMusteriGeregi, PpapOgeDurumu, PpapPswDurumu,
} from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { PPAP_EK_OGELERI } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';

// PPAP dosyası kuralları (3975). Saf: veritabanı ve saat yok.

export const PPAP_ILETILER = {
  dosyaYok: 'PPAP dosyası bulunamadı.',
  resimYok: 'Resim bulunamadı.',
  resimUygunDegil: 'PPAP dosyası yalnız etkin ve güncel revizyondaki teknik resme açılır.',
  acikDosyaVar: 'Bu resim revizyonunun açık bir PPAP dosyası zaten var.',
  kapali: 'Onaylanan ya da reddedilen PPAP dosyası değişmez; yeniden sunum için yeni dosya açın.',
  gonderildi: 'Gönderilen PPAP dosyası değişmez; düzeltmek için PSW durumunu "Hazırlanıyor"a alın.',
  musteriGeregiSeviye4: 'Müşterinin öğe gereği yalnız seviye 4 dosyada yazılır.',
  kaynakliTamam: 'Bu öğenin durumu kaynağından okunur; elle yalnız "gerekmez" işaretlenir.',
  surumDegisti: 'Dosya siz açtıktan sonra değişti. Yeniden açıp tekrar deneyin.',
  secimOgesiDegil: 'Seçim yalnız 7 (kontrol planı) ve 9 (boyutsal sonuçlar) öğesinde yapılır.',
  yayinTek: 'Kontrol planı öğesinde tam bir yayın seçilir.',
  yinelenenSecim: 'Aynı kayıt iki kez seçilemez.',
  yayinParcayaAitDegil: 'Seçilen kontrol planı yayını bu dosyanın parçasına ait değil.',
  numuneResmeAitDegil: 'Seçilen numunelerden en az biri bu dosyanın resmine ait değil.',
  ekOgesiDegil: 'Ek dosya yalnız 3, 4, 12, 13, 15 ve 17. öğelere eklenir; öteki öğeler kaynağından okunur.',
  gerekceZorunlu: '"Gerekmez" işaretinde gerekçe yazın (müşteri neden istemiyor, ya da neden uygulanmıyor).',
  ekYok: 'Bu öğede böyle bir ek yok.',
  paketYok: 'PPAP paketi bulunamadı.',
  pdfVar: 'Bu paketin PDF\'i zaten üretildi; PDF bir kez yazılır. Düzeltme için yeni paket hazırlayın.',
  pdfYok: 'Bu paketin PDF\'i henüz üretilmedi.',
  sonPaketDegil: 'PDF yalnız son paket için üretilir.',
  pdfOkumaIzni: 'PPAP PDF\'i stok belgelerini ve değişiklik kayıtlarını süzmeden taşır; stok ve değişiklik okuma izni gerekir.',
  onaysizPdf: 'PDF onaylı pakete üretilir: önce paketi onaylayın.',
  onayPdfSonrasi: 'Bu paketin PDF\'i onaysız üretildi; onay için yeni paket hazırlayın.',
  onayliPaket: 'Bu paket zaten onaylandı; onay bir kez verilir.',
  sonPaketOnay: 'Yalnız son paket onaylanır.',
  musteriYok: 'Müşteri bulunamadı.',
  musteriPasif: 'Pasif firma müşteri olarak seçilemez.',
  musteriDegil: 'Seçilen firma müşteri değil (yalnız tedarikçi).',
  gonderHazirlaniyor: 'Yalnız hazırlanan dosya gönderilir; şartlı onaylı dosyayı önce "Hazırlanıyor"a alın.',
  gonderPaketYok: 'Gönderilecek paket yok: önce paketi hazırlayın.',
  gonderOnaysiz: 'Son paket onaylanmadı: önce paketi onaylayın.',
  gonderPdfsiz: 'Son paketin PDF\'i yok: önce PDF\'i üretin.',
  gonderEksik: 'Son pakette eksik öğe var (PDF\'te EKSİK sayfası): öğeyi tamamlayıp yeni paket hazırlayın.',
  paketEski: 'Dosya son paketten sonra değişti: gönderilen paket güncel olsun diye yeni paket hazırlayın.',
  paketGonderildi: 'Bu paket zaten gönderildi.',
  kararGonderilmedi: 'Müşteri kararı yalnız gönderilmiş dosyaya yazılır.',
  kararNotu: 'Şartlı onay ve retde müşterinin notu yazılır.',
  kararPaketsizEk: 'Bu dosyanın gönderilmiş paketi yok (önceki sürümde gönderildi); imzalı PSW yalnız gönderilen pakete eklenir.',
  kararVar: 'Bu paketin müşteri kararı zaten yazıldı.',
  pswGecisi: 'PSW durumu yalnız geri alınır (Gönderildi ya da Şartlı onaydan Hazırlanıyor\'a); gönderim ve müşteri kararı kendi düğmeleriyle yazılır.',
  musteriPswYok: 'Bu paketin müşteri imzalı PSW\'si yok.',
} as const;

// numeric(12,4) metni "1.2500" döner; ekrana ve pakete sondaki sıfırlar atılmış yazılır ("1.25"), tam sayıda nokta kalmaz.
export const agirlikMetni = (x: string | null): string | null => (x === null ? null : x.includes('.') ? x.replace(/0+$/, '').replace(/\.$/, '') : x);

// Seviye gereği (AIAG PPAP 4. baskı sunum ve saklama tablosu; Accurate Products'ın yayımladığı kopyasıyla karşılaştırıldı, kitabın
// kendisi açılmadı). Harf sırası seviye 1-5: G gönder (S), A atölyede sakla (R), M müşteri belirler (*). Seviye 5'te bütün kayıtlar
// sahada incelenir, gönderilmez.
const GEREK_TABLOSU: Readonly<Record<number, string>> = {
  1: 'AGGMA', 2: 'AGGMA', 3: 'AAGMA', 4: 'AAGMA', 5: 'AAGMA', 6: 'AAGMA', 7: 'AAGMA', 8: 'AAGMA', 9: 'AGGMA',
  10: 'AGGMA', 11: 'AAGMA', 12: 'AGGMA', 13: 'GGGMA', 14: 'AGGMA', 15: 'AAAMA', 16: 'AAAMA', 17: 'AAGMA', 18: 'GGGGA',
};

export const PPAP_OGE_ADLARI: Readonly<Record<number, string>> = {
  1: 'Tasarım kaydı (balonlu resim)', 2: 'Mühendislik değişiklik belgeleri', 3: 'Müşteri mühendislik onayı', 4: 'DFMEA',
  5: 'Proses akış şeması', 6: 'PFMEA', 7: 'Kontrol planı', 8: 'Ölçüm sistemi analizi (MSA)', 9: 'Boyutsal sonuçlar',
  10: 'Malzeme ve performans test kayıtları', 11: 'İlk proses çalışmaları (Cpk)', 12: 'Yetkin laboratuvar belgesi',
  13: 'Görünüş onay raporu', 14: 'Örnek parçalar', 15: 'Usta numune', 16: 'Kontrol aparatları', 17: 'Müşteriye özel istekler',
  18: 'Parça sunum garantisi (PSW)',
};

export type ProsesHalkasi = 'rota' | 'kontrol' | 'ilk-parca' | 'baglama';
type KaynakTanimi = { tur: 'resim' } | { tur: 'msa' } | { tur: 'psw' } | { tur: 'pfmea' } | { tur: 'elle' } | { tur: 'proses'; halka: ProsesHalkasi };

// Öğe -> kaynak. Mühendislik değişikliği (2), Cpk (11) ve örnek parça (14) elle kalır: sunucuda parça revizyonuna bağlı Cpk ve PPAP
// örneği kaydı yok; değişiklik kaydı parça revizyonuna değil karta bağlı olduğundan hangi ECO'nun dosyaya girdiği okunamaz.
const KAYNAKLAR: Readonly<Record<number, KaynakTanimi>> = {
  1: { tur: 'resim' }, 5: { tur: 'proses', halka: 'rota' }, 6: { tur: 'pfmea' }, 7: { tur: 'proses', halka: 'kontrol' }, 8: { tur: 'msa' },
  9: { tur: 'proses', halka: 'ilk-parca' }, 16: { tur: 'proses', halka: 'baglama' }, 18: { tur: 'psw' },
};
export const ogeKaynagi = (oge: number): KaynakTanimi => KAYNAKLAR[oge] ?? { tur: 'elle' };

// PPAP-1: seviye öğenin gereğini belirler; seviye 4'te müşterinin yazdığı gerek geçerlidir, yazılmamışsa "musteri".
export function ogeGeregi(oge: number, seviye: number, musteriGeregi: PpapMusteriGeregi | null): PpapGeregi {
  const harf = GEREK_TABLOSU[oge]?.[seviye - 1];
  if (harf === 'G') return 'gonder';
  if (harf === 'M') return musteriGeregi ?? 'musteri';
  return 'sakla';
}

export interface KaynakSonucu { durum: PpapOgeDurumu | null; ozet: string | null; yol: string | null; kaynakYok?: true }

// Proses halkası (parça dosyasından): "kaynak-yok" öğeyi elle işarete düşürür; okuma kapalıysa (null) bilinmez.
export function halkadan(h: { durum: string; ozet: string | null; yol: string | null } | null): KaynakSonucu {
  if (h === null) return { durum: null, ozet: null, yol: null };
  if (h.durum === 'kaynak-yok') return { durum: null, ozet: null, yol: null, kaynakYok: true };
  const durum: PpapOgeDurumu | null = h.durum === 'tamam' ? 'tamam' : h.durum === 'eksik' ? 'eksik' : h.durum === 'yok' ? 'bekliyor'
    : h.durum === 'gerekmez' ? 'gerekmez' : null;
  return { durum, ozet: h.ozet, yol: h.yol };
}

export function resimden(revizyon: string | null, balonSayisi: number): KaynakSonucu {
  const rev = revizyon === null ? 'Revizyonsuz' : `Rev ${revizyon}`;
  return balonSayisi > 0
    ? { durum: 'tamam', ozet: `${rev}, ${String(balonSayisi)} balon`, yol: null }
    : { durum: 'eksik', ozet: `${rev}, balon yok`, yol: null };
}

// PPAP-3: MSA çalışması yoksa bekliyor; biri yetersizse eksik; ölçümü eksik (değerlendirilmemiş) varsa bekliyor; hepsi yeterli ya da
// şartlıysa tamam.
export function msadan(durumlar: readonly ('yeterli' | 'sartli' | 'yetersiz' | null)[]): KaynakSonucu {
  const n = durumlar.length;
  if (n === 0) return { durum: 'bekliyor', ozet: 'MSA çalışması yok', yol: null };
  const yetersiz = durumlar.filter((d) => d === 'yetersiz').length;
  const bekleyen = durumlar.filter((d) => d === null).length;
  const durum: PpapOgeDurumu = yetersiz > 0 ? 'eksik' : bekleyen > 0 ? 'bekliyor' : 'tamam';
  const parcalar = [`${String(n)} çalışma`];
  if (yetersiz > 0) parcalar.push(`${String(yetersiz)} yetersiz`);
  if (bekleyen > 0) parcalar.push(`${String(bekleyen)} ölçümü eksik`);
  return { durum, ozet: parcalar.join(', '), yol: null };
}

const PSW_DURUMU: Readonly<Record<PpapPswDurumu, PpapOgeDurumu>> = {
  onaylandi: 'tamam', sartli: 'eksik', ret: 'eksik', gonderildi: 'bekliyor', hazirlaniyor: 'bekliyor',
};
const PSW_ADI: Readonly<Record<PpapPswDurumu, string>> = {
  hazirlaniyor: 'Hazırlanıyor', gonderildi: 'Gönderildi', onaylandi: 'Onaylandı', sartli: 'Şartlı onay', ret: 'Reddedildi',
};
// PPAP-12: PFMEA öğesi parçanın yayınlanmış PFMEA'sından okunur; yayın yoksa bekliyor. Okuma bağlı değilse (null) bilinmez.
export function pfmeadan(yayinlar: readonly { revizyon: number }[] | null, malzemeNo: number): KaynakSonucu {
  if (yayinlar === null) return { durum: null, ozet: null, yol: null };
  const yol = `/proses/pfmea?malzemeNo=${String(malzemeNo)}`;
  const son = yayinlar.reduce<number | null>((m, y) => (m === null || y.revizyon > m ? y.revizyon : m), null);
  return son === null ? { durum: 'bekliyor', ozet: 'Yayınlanmış PFMEA yok', yol } : { durum: 'tamam', ozet: `Yayın ${String(son)}`, yol };
}

export const pswden = (psw: PpapPswDurumu): KaynakSonucu => ({ durum: PSW_DURUMU[psw], ozet: PSW_ADI[psw], yol: null });

// PPAP-2: kaynaklı öğe kaynağından okunur; elle "tamam" yazılsa da kaynak tamam değilse tamam gösterilmez. Elle "gerekmez" her öğede
// geçerlidir. Kaynağı olmayan (ya da kaynağı parçada bulunmayan) öğe elle işaretle okunur; işaretsizse null.
export function ogeDurumu(kaynak: PpapKaynagi, sonuc: KaynakSonucu | null, elle: PpapElleDurumu | null): { kaynak: PpapKaynagi; sonuc: KaynakSonucu } {
  if (elle === 'gerekmez') return { kaynak, sonuc: { durum: 'gerekmez', ozet: sonuc?.ozet ?? null, yol: sonuc?.yol ?? null } };
  if (kaynak === 'elle' || sonuc === null || sonuc.kaynakYok === true) return { kaynak: 'elle', sonuc: { durum: elle, ozet: null, yol: null } };
  return { kaynak, sonuc };
}

export const kapaliMi = (psw: PpapPswDurumu): boolean => psw === 'onaylandi' || psw === 'ret';

// PPAP-13: müşteriye gönderilen dosyanın içeriği (seviye, öğe işareti) gönderilen hâliyle kalır; PSW durumu değişebilir. Düzeltme için
// dosya "hazırlanıyor"a geri alınır, iz dosya sürümünde kalır.
export function yazmaReddi(psw: PpapPswDurumu): 'kapali' | 'gonderildi' | null {
  if (kapaliMi(psw)) return 'kapali';
  return psw === 'gonderildi' ? 'gonderildi' : null;
}

// PPAP-4: gönderilecek öğeler (gerek "gonder", durum "gerekmez" değil) ve bunlardan hazır (tamam) olanlar.
export function hazirlik(ogeler: readonly { gerek: PpapGeregi; durum: PpapOgeDurumu | null }[]): { gonderilecek: number; hazir: number } {
  const g = ogeler.filter((o) => o.gerek === 'gonder' && o.durum !== 'gerekmez');
  return { gonderilecek: g.length, hazir: g.filter((o) => o.durum === 'tamam').length };
}

// Elle işaret kuralı: kaynaklı öğeye elle "tamam" ya da "bekliyor" yazılmaz (yanıltır); yalnız "gerekmez" ya da işaret kaldırma.
// Müşteri gereği yalnız seviye 4'te.
export function ogeYazmaReddi(
  oge: number, seviye: number, g: { durum: PpapElleDurumu | null; musteriGeregi: PpapMusteriGeregi | null; aciklama?: string | null | undefined },
): keyof typeof PPAP_ILETILER | null {
  if (g.musteriGeregi !== null && seviye !== 4) return 'musteriGeregiSeviye4';
  // 4206 D2c: ek öğesi kanıtsız "gerekmez" olmaz; kanıt ek dosyası ya da yazılı gerekçedir.
  if (g.durum === 'gerekmez' && ekOgesiMi(oge) && (g.aciklama ?? '').trim() === '') return 'gerekceZorunlu';
  if (ogeKaynagi(oge).tur !== 'elle' && ogeKaynagi(oge).tur !== 'proses' && (g.durum === 'tamam' || g.durum === 'bekliyor')) return 'kaynakliTamam';
  return null;
}

export const ekOgesiMi = (oge: number): boolean => (PPAP_EK_OGELERI as readonly number[]).includes(oge);
// Ek dosyanın bağlandığı kayıt anahtarı. '/' Kalite Merkezi'nin genel dosya kimliği biçiminde (KM_KIMLIK_BICIMI) yoktur: genel
// /kalite-merkezi/dosyalar uçları bu anahtara ulaşamaz, PPAP eki yalnız kendi uçlarından (dosya kilidi ve sürümle) yazılır.
export const ppapEkKaydi = (dosyaId: number, oge: number): string => `ppap/${String(dosyaId)}/${String(oge)}`;
// 4206 D3a: paketin eki ayrı kayda bağlanır; öğeden kaldırılan ekin içeriği sahipsiz temizlikte silinmez, paket hep kendi ekini verir.
// '/' içerdiği için genel KM dosya uçları bu anahtara da ulaşamaz.
export const ppapPaketEkKaydi = (dosyaId: number, paketNo: number, oge: number): string => `ppap-paket/${String(dosyaId)}/${String(paketNo)}/${String(oge)}`;
// 4206 D3c: paketin PDF'i kendi kaydına bağlanır; bu bağı koparan yol yoktur (sahipsiz temizlik silmez).
export const ppapPaketPdfKaydi = (dosyaId: number, paketNo: number): string => `ppap-paket-pdf/${String(dosyaId)}/${String(paketNo)}`;

// 4206 D1b: pakete girecek kaynak seçimi. Öğe 7'de tam bir yayın, 9'da bir ya da birkaç numune; aynı kayıt iki kez yok.
export function secimReddi(oge: number, kayitlar: readonly number[]): 'secimOgesiDegil' | 'yayinTek' | 'yinelenenSecim' | null {
  if (oge !== 7 && oge !== 9) return 'secimOgesiDegil';
  if (oge === 7 && kayitlar.length !== 1) return 'yayinTek';
  return new Set(kayitlar).size === kayitlar.length ? null : 'yinelenenSecim';
}
// Seçilenlerin hepsi dosyanın parçasına (7) ya da resmine (9) ait olmalı; sorgunun döndürdüğü ait kayıtlarla karşılaştırılır.
export const aitOlmayanVar = (secilen: readonly number[], ait: readonly number[]): boolean => {
  const a = new Set(ait);
  return secilen.some((k) => !a.has(k));
};

// 4206 D2b: balon aleti Kalibrasyondaki aletle eşlenir. Önce alet no; değilse ad ya da tür adıyla eşleşen kullanımdaki aletler: tek aletse
// onun durumu, birden çoksa sayısı ve geçerli (geçerli + yaklaşan) olanlar. Büyük/küçük harf Türkçe kuralıyla yok sayılır.
export interface KalibrasyonAleti { no: string; tur: string; ad: string | null; durum: AletDurumu; vade: string | null }
const anahtar = (s: string): string => s.trim().toLocaleUpperCase('tr');
export function aletKalibrasyonu(alet: string, aletler: readonly KalibrasyonAleti[]): PpapAletKalibrasyonu {
  const a = anahtar(alet);
  const tek = (x: KalibrasyonAleti): PpapAletKalibrasyonu => ({ eslesme: 'alet', no: x.no, durum: x.durum, vade: x.vade });
  const noIle = aletler.find((x) => anahtar(x.no) === a);
  if (noIle !== undefined) return tek(noIle);
  const grup = aletler.filter((x) => x.durum !== 'kullanim-disi' && (anahtar(x.ad ?? '') === a || anahtar(x.tur) === a));
  if (grup.length === 0) return { eslesme: 'yok' };
  if (grup.length === 1) return tek(grup[0]!);
  return { eslesme: 'tur', toplam: grup.length, gecerli: grup.filter((x) => x.durum === 'gecerli' || x.durum === 'yaklasan').length };
}

// 4206 D2b-2a: öğe 10 satırları partili sarflardır; partisi olmayan net sarf (eski veri) listeye girmez, sayılır.
export function sarfAyir<T extends { partiId: number | null }>(sarflar: readonly T[]): { partili: (T & { partiId: number })[]; partisiz: number } {
  const partili = sarflar.filter((p): p is T & { partiId: number } => p.partiId !== null);
  return { partili, partisiz: sarflar.length - partili.length };
}

const PSW_OGESI = 18;
// 4206 D5 (KURGU 23, Risk 23.1 a): gönderim kapısı paketin DONMUŞ içeriğinden sayar (PDF'in EKSİK sayfası çizdiği öğeler): müşteri
// kopyasına giren (gerek "gonder") ve "gerekmez" olmayan öğe "tamam" değilse eksiktir; PSW (18) sayılmaz, gönderimle değişir. İçerik
// okunamazsa (eski ya da bozuk biçim) null: gönderim reddedilir.
export function paketEksikSayisi(icerik: unknown): number | null {
  const dosya = (icerik as { dosya?: { ogeler?: unknown } } | null)?.dosya;
  if (typeof dosya !== 'object' || dosya === null || !Array.isArray(dosya.ogeler)) return null;
  let eksik = 0;
  for (const o of dosya.ogeler as unknown[]) {
    if (typeof o !== 'object' || o === null) return null;
    const { oge, gerek, durum } = o as { oge?: unknown; gerek?: unknown; durum?: unknown };
    if (typeof oge !== 'number') return null;
    if (oge !== PSW_OGESI && gerek === 'gonder' && durum !== 'gerekmez' && durum !== 'tamam') eksik += 1;
  }
  return eksik;
}

// 4206 D5: PSW ucunda yalnız geri geçişler kalır (Risk 23.1 cevap 1); gönderim ve karar kendi komutlarıyla.
export const pswGeriGecisiMi = (eski: PpapPswDurumu, yeni: PpapPswDurumu): boolean =>
  yeni === 'hazirlaniyor' && (eski === 'gonderildi' || eski === 'sartli');
// Şartlı onay ve ret müşterinin notunu ister (sonraki sunumun dayanağı).
export const kararNotuGerekir = (karar: PpapMusteriKarari): boolean => karar !== 'onaylandi';
// Müşteri imzalı PSW gönderilen paketin kendi kaydına bağlanır; '/' içerdiği için genel KM dosya uçları ulaşamaz.
export const ppapMusteriPswKaydi = (dosyaId: number, paketNo: number): string => `ppap-musteri-psw/${String(dosyaId)}/${String(paketNo)}`;
