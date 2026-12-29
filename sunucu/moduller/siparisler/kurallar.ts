// Saf iş kuralları; veritabanı ve saat yok. Kural numaraları KURAL-TEST.md'de testlerine bağlıdır.
import type { LogoBekleyenHali, LogoEksigi, SiparisKumesi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import type { FirmaTuru } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { TERMIN_ARALIKLARI, teklifFormuIcerikSemasi, teklifFormuKurumSemasi, teklifFormuMetniSemasi, terminYerlesimi, type TerminAraligi, type TerminYerlesimi } from '#paylasilan/sozlesme/siparisler.ts';
import type { FormTuru, KarsilamaYolu, TeklifFormuDili, TeklifFormuIcerigi, TeklifFormuKurumu, TeklifFormuMetni } from '#paylasilan/sozlesme/siparisler.ts';
import { REWORK_TURU_KAPALI } from '#paylasilan/sozlesme/emir-turleri.ts';
import { BITEN_EMIR_DURUMLARI, type EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DEGERLENDIRME_BASLIKLARI } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { BaslikDurumu, DegerlendirmeBasligi, NoGoNedeni, RfqBelgeDurumu, RfqDurumu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { RFQ_FORM_BOLUMLERI, RFQ_FORM_TIPLERI, RFQ_MADDE_ANAHTARI_KALIBI, SORU_DURUMLARI } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { olcekle, olcekliMetin } from '#paylasilan/ondalik.ts';
import type { OtifTeslimi } from '#paylasilan/otif.ts';
import type { FormCevabi, FormSablonIcerigi, FormSorusu, RfqFormTuru } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type {
  AdetCarpani, AdetDenemesiSatiri, MaliyetKalemi, PlanBloguTuru, PlanSeridi, Siparis, SiparisAyrintisi, SiparisDurumu, SiparisListeSatiri, TeklifAyrintiCevabi, TeklifAyrintisi, TeklifDurumu, TeklifSatiri, TerminDenemesiCevabi,
  TerminDenemesiKalemi,
} from '#paylasilan/sozlesme/siparisler.ts';

export const SIPARIS_YOK = 'Sipariş bulunamadı.';

// 4001-8 a: her aşama sonradan da düzenlenir; aşama değişmez, değişiklik defterine düşer, ekran uyarır. Teklife dönmüş ve iptal edilmiş
// RFQ düzenlenmez (teklif açıldıktan sonra değişiklik teklifte yapılır). İstemcideki eşi rfq-gorunum.ts'tedir.
export type RfqDuzenlemeAlani = 'rfq' | 'on-teknik' | 'go-no-go';
export const RFQ_DUZENLEME_DURUMLARI: Readonly<Record<RfqDuzenlemeAlani, readonly RfqDurumu[]>> = {
  rfq: ['taslak', 'degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
  'on-teknik': ['degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
  'go-no-go': ['karar-bekliyor', 'go', 'no-go'],
};

// Termine kalan gün (termin - bugün): eksi gecikmiştir; 0 bugün teslim edilecek olandır.
export function terminAraligi(kalanGun: number): TerminAraligi {
  if (kalanGun < 0) return 'gecikmis';
  if (kalanGun <= 3) return '0-3';
  if (kalanGun <= 7) return '4-7';
  if (kalanGun <= 14) return '8-14';
  return '15+';
}

export function terminDagilimi(kalanlar: readonly { kalan: number; sayi: number }[]): { aralik: TerminAraligi; sayi: number }[] {
  const toplam = new Map<TerminAraligi, number>(TERMIN_ARALIKLARI.map((a) => [a, 0]));
  for (const k of kalanlar) { const a = terminAraligi(k.kalan); toplam.set(a, (toplam.get(a) ?? 0) + k.sayi); }
  return TERMIN_ARALIKLARI.map((aralik) => ({ aralik, sayi: toplam.get(aralik) ?? 0 }));
}
export const FIRMA_YOK = 'Firma bulunamadı.';
export const FIRMA_PASIF = 'Pasif firmaya sipariş açılamaz.';
export const FIRMA_MUSTERI_DEGIL = 'Firma müşteri değil; satış siparişi yalnız müşteri firmaya açılır.';
export const MALZEME_YOK = 'Malzeme kartı bulunamadı.';
export const MALZEME_AKTIF_DEGIL = 'Onaylanmamış ya da iptal edilmiş malzeme kartı siparişe girmez.';
export const MALZEME_SATILMAZ = 'Bu türdeki kart satılmaz; yalnız mamul, yarı mamul ve ticari mal siparişe girer.';
export const MUSTERI_NO_KULLANILIYOR = 'Bu müşteri sipariş numarası bu firmada başka bir siparişte kullanılıyor.';
export const YALNIZ_TASLAK = 'Yalnız taslak sipariş değiştirilir.';
// Numara Logo fiş numarası olur; kalıp Sistem Ayarları'nda daha uzun numara üretirse kayıt açılmaz.
export const NUMARA_UZUN = 'Numara kalıbı 16 karakteri aşan numara üretiyor; Sistem Ayarları > Belge ve numaralar > Belge numaraları konusunda kalıbı kısaltın.';

// SIP-02: satılan kart türleri. Hizmet ve sarf satış siparişine girmez (VARSAYIM; NOTLAR.md).
export const SATILAN_TURLER = ['mamul', 'yarimamul', 'ticari_mal'] as const;

// SIP-01: müşteri ya da iki yönlü firma; pasif firma yeni seçilemez, taslağın zaten bağlı olduğu firma pasifleşse de kalabilir.
export function firmaReddi(
  firma: { tur: FirmaTuru; aktif: boolean } | null, firmaId: number, mevcutFirmaId: number | null,
): string | null {
  if (firma === null) return FIRMA_YOK;
  if (firma.tur === 'tedarikci') return FIRMA_MUSTERI_DEGIL;
  if (!firma.aktif && firmaId !== mevcutFirmaId) return FIRMA_PASIF;
  return null;
}

// SIP-02: kart var, aktif ve satılan türde olmalı. 4515 (2 a): Logo'dan alınmış, onay bekleyen kart ("bekliyor") teklif ve taslak siparişe
// girer, kalem "Kart onay bekliyor" uyarısını taşır, sipariş onayı geçer; onayda reddedilen kart girmez, onayı da durdurur.
export type LogoTaslakDurumu = 'bekliyor' | 'reddedildi';
export const KART_ONAY_BEKLIYOR = 'Kart onay bekliyor (Logo\'dan alındı).';
export const kartReddedildi = (kod: string): string => `${kod} kartı onayda reddedildi; kalemi başka kartla değiştirin.`;
export function malzemeReddi(kart: { kod: string; tur: string; onayDurumu: string } | null, logoTaslak: LogoTaslakDurumu | null = null): string | null {
  if (kart === null) return MALZEME_YOK;
  if (!(SATILAN_TURLER as readonly string[]).includes(kart.tur)) return MALZEME_SATILMAZ;
  if (logoTaslak === 'reddedildi') return kartReddedildi(kart.kod);
  if (kart.onayDurumu !== 'aktif' && logoTaslak !== 'bekliyor') return MALZEME_AKTIF_DEGIL;
  return null;
}

// 4515 R5: sipariş onayında Logo taslağı kalem kartları yeniden bakılır: onayda reddedilen kart onayı durdurur (geçersiz kartla onay yok),
// onay bekleyen kart uyarıyla geçer (kalemde uyarı, onay denetim kaydında). Başka kart durumları bugünkü gibi onayı etkilemez.
export function onayKartReddi(kalemler: readonly { kod: string; logoTaslak: LogoTaslakDurumu | null }[]): string | null {
  const r = kalemler.find((k) => k.logoTaslak === 'reddedildi');
  return r === undefined ? null : kartReddedildi(r.kod);
}

// 3438 a: yeni kalem kart ailesinin yürürlükteki revizyonuyla açılır; başka revizyon (müşteri eskisini isterse) gerekçeyle seçilir.
// Daha önce kayıtlı kalemin kartı değişmediyse sonradan yürürlüğe giren revizyon kalemi durdurmaz.
export interface KalemRevizyonDurumu { kod: string | null; etiket: string | null; yururlukte: boolean; yururluktekiKodu: string; yururluktekiEtiketi: string | null }
export function eskiRevizyonReddi(r: KalemRevizyonDurumu | null, gerekce: string | null, kayitliKart: boolean): string | null {
  if (r === null || r.yururlukte || kayitliKart || (gerekce ?? '').trim() !== '') return null;
  const ek = (e: string | null) => (e === null ? '' : ` (${e})`);
  return `${r.kod ?? 'Bu kart'}${ek(r.etiket)} yürürlükteki revizyon değil; yürürlükteki ${r.yururluktekiKodu}${ek(r.yururluktekiEtiketi)}. Eski revizyonla açmak için gerekçe yazın.`;
}

// SIP-4 a (02.11.2026): adet birimli kart parçayla satılır; kesirli adet siparişe girmez. Yalnız "adet" (karar metni); öteki sayılabilir
// birimler (takım, kutu) ayrı karar ister.
export const MIKTAR_TAM_SAYI = 'Bu kartın birimi adet; miktar tam sayı olmalı.';
export function miktarReddi(birim: string | null, miktar: string): string | null {
  return birim?.trim().toLocaleLowerCase('tr') === 'adet' && !/^\d+(\.0*)?$/.test(miktar.trim()) ? MIKTAR_TAM_SAYI : null;
}

// 3400-2: kartsız kalemin birimi aktif birim listesinden seçilir; karta bağlı kalemde kartın birimi geçerlidir (birim yazılmaz).
export const BIRIM_LISTEDE_YOK = 'Birim listede yok ya da kapalı; listeden bir birim seçin.';
// 3400-3: kartta yerlilik oranı varsa kalem kartınkini taşır; yoksa kalemde girilen (boş olabilir). Talep ilk sürümden sonra değişmez (TKL-03).
export function talepKalemi<T extends { malzemeNo: number | null; birim: string | null; yerlilikOrani: string | null }>(
  s: T, kartOrani: string | null,
): T {
  return { ...s, birim: s.malzemeNo === null ? s.birim : null, yerlilikOrani: s.malzemeNo !== null && kartOrani !== null ? kartOrani : s.yerlilikOrani };
}

// SIP-18 (3244 b): kalem partilere ayrıldıysa parti adetleri toplamı kalem miktarıdır; boş liste tek seri partidir. Adet birimli kartta
// parti de tam sayıdır (SIP-4 a ile aynı gerekçe). Karşılaştırma binde bir hassasiyetle tam sayıda yapılır: kayan nokta 0.1 + 0.2'de şaşar.
export const PARTI_TOPLAMI_TUTMUYOR = 'Parti adetlerinin toplamı kalem miktarına eşit olmalı.';
const binde = (m: string): bigint => {
  const [tam = '0', kesir = ''] = m.trim().split('.');
  return BigInt(tam) * 1000n + BigInt((kesir + '000').slice(0, 3));
};
// SIP-42 (3429-3 F): parti üretim emrinin bölümüdür; stoktan ya da satın alınarak karşılanan kalemde parti olmaz.
export const PARTI_YALNIZ_URETILENDE = 'Partiler yalnız "Üret" kalemde olur.';
export const karsilamaPartiReddi = (karsilama: string, partiler: readonly unknown[]): string | null =>
  karsilama !== 'uret' && partiler.length > 0 ? PARTI_YALNIZ_URETILENDE : null;

// SIP-43 (3429-3 F2, Risk R4): üretilmeyen kart (ticari mal) üretim emriyle karşılanmaz; "Üret" gelirse ya da yol verilmezse "Stoktan" kaydedilir.
export const URETILEN_TURLER: readonly string[] = ['mamul', 'yarimamul'];
export const kalemKarsilamasi = (tur: string | null, karsilama: KarsilamaYolu | undefined): KarsilamaYolu =>
  (karsilama ?? 'uret') === 'uret' && tur !== null && !URETILEN_TURLER.includes(tur) ? 'stok' : karsilama ?? 'uret';

export function partiReddi(birim: string | null, miktar: string, partiler: readonly { adet: string }[]): string | null {
  if (partiler.length === 0) return null;
  for (const p of partiler) {
    const ret = miktarReddi(birim, p.adet);
    if (ret !== null) return ret;
  }
  return partiler.reduce((t, p) => t + binde(p.adet), 0n) === binde(miktar) ? null : PARTI_TOPLAMI_TUTMUYOR;
}

// "Rework" üretim çeşidi yeni kalemde seçilmez (emri hammaddeyi ikinci kez düşerdi); kayıtlı kalemde durur.
export const reworkCesidiReddi = (partiler: readonly { emirTuru: string }[], kayitli: boolean): string | null =>
  !kayitli && partiler.some((p) => p.emirTuru === 'rework') ? REWORK_TURU_KAPALI : null;

// SIP-19 (3254 a): onayı geri alınmış siparişte emre bağlı kalem kilitlidir: silinmez, sırası değişmez; malzeme, miktar, fiyat, açıklama
// partiler ve karşılama yolu (3429-3) aynı kalır, yalnız termin değişir. Satın alma talebine bağlı "Satın al" kalemi de kilitlidir (3429-3 F3). Kalem kimliğiyle eşlenir (gövdedeki `id`); kimliği bu siparişte olmayan kalem reddedilir.
export const KALEM_BASKA_SIPARISIN = 'Kalem bu siparişin değil.';
export const KILITLI_KALEM_SILINMEZ = 'Emre, satın alma talebine ya da sevk işine bağlı kalem silinemez';
export const KILITLI_KALEM_SIRASI = 'Emre, satın alma talebine ya da sevk işine bağlı kalemin sırası değişmez';
export const KILITLI_KALEM_DEGISMEZ = 'Emre, satın alma talebine ya da sevk işine bağlı kalemde yalnız termin değişir';
// 4895: adet onaylı siparişte, etkisi görülüp onaylanarak değişir; taslağı onay yetkisi olmayan da düzenler.
export const kilitliKalemAdedi = (sira: number): string => `Kalem ${sira} emre, satın alma talebine ya da sevk işine bağlı. Adedi değiştirmek için siparişi onaylayın, sonra Düzenle (yeni sürüm).`;
const sayiAyni = (a: string | null, b: string | null): boolean => {
  const n = (m: string) => { const [t = '0', k = ''] = m.trim().split('.'); return `${BigInt(t)}.${k.replace(/0+$/, '')}`; };
  return a === null || b === null ? a === b : n(a) === n(b);
};
export interface KayitliKalem {
  id: number; sira: number; malzemeNo: number; miktar: string; birimFiyat: string | null; aciklama: string | null;
  partiler: readonly { emirTuru: string; adet: string; rotaId?: number | null | undefined }[];
  karsilama: string;
}
export interface YeniKalem {
  id?: number | undefined; malzemeNo: number; miktar: string; birimFiyat: string | null; aciklama: string | null;
  partiler?: readonly { emirTuru: string; adet: string; rotaId?: number | null | undefined }[] | undefined;
  karsilama?: string | undefined;
}
export function kilitliKalemReddi(
  kayitli: readonly KayitliKalem[], kilitli: ReadonlySet<number>, yeni: readonly YeniKalem[],
): { mesaj: string; alan: string } | null {
  const idler = new Set(kayitli.map((k) => k.id));
  const yabanci = yeni.findIndex((k) => k.id !== undefined && !idler.has(k.id));
  if (yabanci >= 0) return { mesaj: KALEM_BASKA_SIPARISIN, alan: `satirlar.${yabanci}` };
  for (const k of kayitli) {
    if (!kilitli.has(k.id)) continue;
    const i = yeni.findIndex((y) => y.id === k.id);
    const y = yeni[i];
    if (y === undefined) return { mesaj: `${KILITLI_KALEM_SILINMEZ} (kalem ${k.sira}).`, alan: 'satirlar' };
    if (i + 1 !== k.sira) return { mesaj: `${KILITLI_KALEM_SIRASI} (kalem ${k.sira}).`, alan: `satirlar.${i}` };
    const partiler = y.partiler ?? [];
    const ayni = y.malzemeNo === k.malzemeNo && sayiAyni(y.miktar, k.miktar) && sayiAyni(y.birimFiyat, k.birimFiyat) && y.aciklama === k.aciklama
      && (y.karsilama ?? 'uret') === k.karsilama
      && partiler.length === k.partiler.length
      && partiler.every((p, j) => p.emirTuru === k.partiler[j]?.emirTuru && sayiAyni(p.adet, k.partiler[j]?.adet ?? null)
        && (p.rotaId ?? null) === (k.partiler[j]?.rotaId ?? null));
    if (y.malzemeNo === k.malzemeNo && !sayiAyni(y.miktar, k.miktar)) return { mesaj: kilitliKalemAdedi(k.sira), alan: `satirlar.${i}.miktar` };
    if (!ayni) return { mesaj: `${KILITLI_KALEM_DEGISMEZ} (kalem ${k.sira}).`, alan: `satirlar.${i}` };
  }
  return null;
}

// 4323 a (Risk v1): açık emre bağlı teslim satırı silinmez ve adedi değişmez (parti emri o satırın adedidir); termini değişir, bağlı ve
// başlamamış parti emri yeni termine kayar (3253 b). Takvimi gönderilmeyen kalemin takvimi yazılmaz, denetlenmez. İptal emre bağlı satır
// silinebilir; emrin bağı boşalır (Risk n1, anahtar ON DELETE SET NULL).
export const TAKVIM_BAGLI_SATIR = 'Bu teslim satırının emri açıldı; önce emirde değiştirin.';
// 4323 Risk n1: kilitsiz kalem kayıtta silinip yeniden yazılır, takvimi de onunla silinir. Anahtar bağı sessizce boşalttığı için iptal dışı
// emre bağlı satırı olan kilitsiz kalem (emri kaleme değil yalnız takvim satırına bağlı) aynı iletiyle durur.
export function silinenBagliTakvimReddi(
  silinecek: readonly { id: number; satir_id: number; sira: number }[], bagli: ReadonlySet<number>, yeni: readonly { id?: number | undefined }[],
): { mesaj: string; alan: string } | null {
  const r = silinecek.find((t) => bagli.has(t.id));
  if (r === undefined) return null;
  const i = yeni.findIndex((k) => k.id === r.satir_id);
  return { mesaj: TAKVIM_BAGLI_SATIR, alan: i < 0 ? 'satirlar' : `satirlar.${String(i)}.teslimTakvimi.${String(r.sira - 1)}` };
}

export function bagliTakvimReddi(
  kayitli: readonly { id: number; satir_id: number; sira: number; adet: string }[], bagli: ReadonlySet<number>,
  yeni: readonly { id?: number | undefined; teslimTakvimi?: readonly { id?: number | undefined; adet: string }[] | undefined }[],
): { mesaj: string; alan: string } | null {
  for (const r of kayitli) {
    if (!bagli.has(r.id)) continue;
    const i = yeni.findIndex((k) => k.id === r.satir_id);
    const takvim = yeni[i]?.teslimTakvimi;
    if (takvim === undefined) continue;
    const y = takvim.find((t) => t.id === r.id);
    if (y === undefined || !sayiAyni(y.adet, r.adet)) return { mesaj: TAKVIM_BAGLI_SATIR, alan: `satirlar.${String(i)}.teslimTakvimi.${String(r.sira - 1)}` };
  }
  return null;
}

// SIP-4 a: yanlış yıl girişini yakalayan makul aralık (bugün sunucudan, tesis günü). Geç girilen eski sipariş için iki yıl geri,
// önceden alınan sipariş için bir yıl ileri; termin sipariş tarihinden en çok beş yıl sonra (VARSAYIM: çerçeve sözleşmesi bu kadar uzun).
export const SIPARIS_TARIHI_ARALIK_DISI = 'Sipariş tarihi bugünden en çok iki yıl önce, en çok bir yıl sonra olabilir.';
export const TERMIN_COK_UZAK = 'Termin sipariş tarihinden en çok beş yıl sonra olabilir.';
const yilEkle = (tarih: string, yil: number): string => `${String(Number(tarih.slice(0, 4)) + yil).padStart(4, '0')}${tarih.slice(4)}`;
export function tarihAraligiReddi(
  bugun: string, g: { siparisTarihi: string; termin: string | null; satirlar: readonly { termin: string | null }[] },
): { mesaj: string; alan: string } | null {
  if (g.siparisTarihi < yilEkle(bugun, -2) || g.siparisTarihi > yilEkle(bugun, 1)) return { mesaj: SIPARIS_TARIHI_ARALIK_DISI, alan: 'siparisTarihi' };
  const sinir = yilEkle(g.siparisTarihi, 5);
  if (g.termin !== null && g.termin > sinir) return { mesaj: TERMIN_COK_UZAK, alan: 'termin' };
  const i = g.satirlar.findIndex((r) => r.termin !== null && r.termin > sinir);
  return i < 0 ? null : { mesaj: TERMIN_COK_UZAK, alan: `satirlar.${i}.termin` };
}

// SIP-4 a: toplamlar numeric(20,2) hesaplanır (sorgular.ts); KDV dahil genel toplam sığmazsa veritabanı alan adsız hata verirdi.
// Toplamı aşıran ilk satır gösterilir.
export const TUTAR_COK_BUYUK = 'Sipariş toplamı çok büyük; miktar ve birim fiyatı kontrol edin.';
const TUTAR_UST = 1e18;
export function tutarTasmaReddi(
  kdvOrani: string, satirlar: readonly { miktar: string; birimFiyat: string | null }[],
): { mesaj: string; alan: string } | null {
  const carpan = 1 + Number(kdvOrani) / 100;
  let toplam = 0;
  const i = satirlar.findIndex((r) => {
    toplam += r.birimFiyat === null ? 0 : Number(r.miktar) * Number(r.birimFiyat);
    return toplam * carpan >= TUTAR_UST;
  });
  return i < 0 ? null : { mesaj: TUTAR_COK_BUYUK, alan: `satirlar.${i}.birimFiyat` };
}

// SIP-04: durum geçişleri. Taslak onaylanır; onaylı kapanır; taslak ve onaylı iptal edilir. Kapanmış ve iptal son durumdur.
// SIP-19 (3254 a): onaylı siparişin onayı gerekçeyle geri alınır, sipariş taslağa döner; emre bağlı kalemler kilitli kalır.
export type DurumKomutu = 'onayla' | 'kapat' | 'iptal' | 'geri-al';
const GECISLER: Readonly<Record<DurumKomutu, { kaynak: readonly SiparisDurumu[]; hedef: SiparisDurumu }>> = {
  onayla: { kaynak: ['taslak'], hedef: 'onayli' },
  kapat: { kaynak: ['onayli'], hedef: 'kapandi' },
  iptal: { kaynak: ['taslak', 'onayli'], hedef: 'iptal' },
  'geri-al': { kaynak: ['onayli'], hedef: 'taslak' },
};
const DURUM_ADI: Readonly<Record<SiparisDurumu, string>> = { taslak: 'taslak', onayli: 'onaylı', kapandi: 'kapanmış', iptal: 'iptal edilmiş' };
const KOMUT_ADI: Readonly<Record<DurumKomutu, string>> = {
  onayla: 'onaylanamaz', kapat: 'kapatılamaz', iptal: 'iptal edilemez', 'geri-al': 'onayı geri alınamaz',
};

export function gecisHedefi(komut: DurumKomutu): SiparisDurumu {
  return GECISLER[komut].hedef;
}

export function gecisReddi(durum: SiparisDurumu, komut: DurumKomutu): string | null {
  return GECISLER[komut].kaynak.includes(durum) ? null : `${DURUM_ADI[durum]} sipariş ${KOMUT_ADI[komut]}.`.replace(/^./, (h) => h.toLocaleUpperCase('tr'));
}

// SIP-04 (2103 a): bağlı açık üretim emri olan sipariş iptal edilmez; önce emir kapatılır ya da iptal edilir. İptal olayı yoktur:
// emir ve plan iptalden habersiz çalışmaya devam ederdi. Açık, bitmemiş ve iptal edilmemiş emirdir (taslak, planlı, başlamış).
// 3425 a: yalnız iptal edilmiş sipariş arşive kalkar; kayıt silinmez, geri alınır. Arşiv yalnız listenin görünürlüğüdür.
export const SIPARIS_ARSIVLENEMEZ = 'Yalnız iptal edilmiş sipariş arşive kaldırılır.';
export const SIPARIS_ARSIVDE = 'Sipariş zaten arşivde.';
export const SIPARIS_ARSIVDE_DEGIL = 'Sipariş arşivde değil.';
export function siparisArsivReddi(durum: SiparisDurumu, arsivde: boolean, arsivle: boolean): string | null {
  if (!arsivle) return arsivde ? null : SIPARIS_ARSIVDE_DEGIL;
  if (arsivde) return SIPARIS_ARSIVDE;
  return durum === 'iptal' ? null : SIPARIS_ARSIVLENEMEZ;
}

export const BAGLI_ACIK_EMIR = 'Siparişe bağlı açık üretim emri var; önce emirleri kapatın ya da iptal edin';
const GOSTERILEN_EMIR = 5;

export function bagliEmirReddi(komut: DurumKomutu, emirler: readonly { emirNo: string; durum: EmirDurumu }[]): string | null {
  if (komut !== 'iptal') return null;
  const acik = emirler.filter((e) => !(BITEN_EMIR_DURUMLARI as readonly EmirDurumu[]).includes(e.durum)).map((e) => e.emirNo);
  if (acik.length === 0) return null;
  const fazla = acik.length > GOSTERILEN_EMIR ? ` ve ${acik.length - GOSTERILEN_EMIR} emir daha` : '';
  return `${BAGLI_ACIK_EMIR}: ${acik.slice(0, GOSTERILEN_EMIR).join(', ')}${fazla}.`;
}

// SIP-44 (3429-3 F3): "Satın al" kalemi açık (iptal edilmemiş, teslim alınmamış) satın alma talebine bağlıyken sipariş iptal edilemez;
// talep kendiliğinden iptal edilmez (teklif ve sipariş satın almanındır).
export const BAGLI_ACIK_TALEP = 'Siparişe bağlı açık satın alma talebi var; önce talebi iptal edin';
export function bagliTalepReddi(komut: DurumKomutu, talepNolari: readonly string[]): string | null {
  if (komut !== 'iptal' || talepNolari.length === 0) return null;
  const fazla = talepNolari.length > GOSTERILEN_EMIR ? ` ve ${talepNolari.length - GOSTERILEN_EMIR} talep daha` : '';
  return `${BAGLI_ACIK_TALEP}: ${talepNolari.slice(0, GOSTERILEN_EMIR).join(', ')}${fazla}.`;
}

// SIP-78 (4929): ürünü depodan çıkmış sipariş iptal edilmez; iptal giden parçanın faturasını ve teslim kaydını siparişten koparır. Kalan,
// siparişi gerekçeyle kapatarak bırakılır. Ürünü açık sevk işindeyken de iptal beklenir: araç iptal edilmiş siparişin malını götürmesin.
export type SevkEngeli = 'sevk' | 'sevk-isi';
export const SEVK_EDILMIS_IPTAL = 'Siparişin ürünü sevk edildi; iptal edilemez. Kalanı bırakmak için siparişi gerekçe yazarak tamamlandı olarak kapatın';
export const SEVK_ISINDE_IPTAL = 'Siparişin ürünü sevk işinde; önce Sevkiyat ekranında işi iptal edin';
export function sevkEngeli(sevkler: readonly { durum: string; iptal: boolean }[]): SevkEngeli | null {
  const acik = sevkler.filter((s) => !s.iptal);
  if (acik.some((s) => s.durum === 'yolda' || s.durum === 'tamamlandi')) return 'sevk';
  return acik.length > 0 ? 'sevk-isi' : null;
}
// Siparişin ürününü taşıyan açık işler; aynı iş birden çok kalem taşıyabilir.
export function acikSevkIsleri<S extends { isId: number | null; iptal: boolean }>(sevkler: readonly S[]): (S & { isId: number })[] {
  const isler = new Map<number, S & { isId: number }>();
  for (const s of sevkler) if (!s.iptal && s.isId !== null && !isler.has(s.isId)) isler.set(s.isId, { ...s, isId: s.isId });
  return [...isler.values()];
}
export function bagliSevkReddi(komut: DurumKomutu, durum: SiparisDurumu, sevkler: readonly { isId: number | null; durum: string; iptal: boolean }[]): string | null {
  const engel = komut === 'iptal' ? sevkEngeli(sevkler) : null;
  if (engel === null) return null;
  if (engel === 'sevk') return durum === 'taslak' ? `${SEVK_EDILMIS_IPTAL} (önce yeniden onaylayın).` : `${SEVK_EDILMIS_IPTAL}.`;
  const isler = acikSevkIsleri(sevkler);
  const fazla = isler.length > GOSTERILEN_EMIR ? ` ve ${isler.length - GOSTERILEN_EMIR} iş daha` : '';
  return `${SEVK_ISINDE_IPTAL}: ${isler.slice(0, GOSTERILEN_EMIR).map((i) => `#${String(i.isId)}`).join(', ')}${fazla}.`;
}

// SIP-41 (3429-1 a): sevk ya da fatura eksikken onaylı sipariş yalnız gerekçeyle kapanır; eksikler iletide listelenir. Gerekçe uç
// denetim kaydında gövdeyle durur (onay geri alma gibi, SIP-19). Eksik yoksa gerekçe istenmez.
export const KAPANIS_GEREKCESI = 'Eksikle kapatmak için gerekçe yazın';
const GOSTERILEN_EKSIK = 5;
export function kapanisReddi(komut: DurumKomutu, eksikler: readonly string[], neden: string | undefined): string | null {
  if (komut !== 'kapat' || eksikler.length === 0 || (neden ?? '').trim() !== '') return null;
  const fazla = eksikler.length > GOSTERILEN_EKSIK ? ` ve ${eksikler.length - GOSTERILEN_EKSIK} eksik daha` : '';
  return `${KAPANIS_GEREKCESI}: ${eksikler.slice(0, GOSTERILEN_EKSIK).join(' ')}${fazla}`;
}

// SIP-03: içerik yalnız taslakta değişir; onaylı kayıt onaysız değişmez.
export function duzenlemeReddi(durum: SiparisDurumu): string | null {
  return durum === 'taslak' ? null : YALNIZ_TASLAK;
}

// SIP-40 (3427-4 a): onaylı sipariş "Düzenle" ile yeni sürüm alır; her sürüm gerekçe, kişi ve değişiklik listesiyle yalnız eklenir.
// Müşteri, para birimi, sipariş tarihi, kalem sayısı ve kalem malzemesi değişmez: emir ve plan bunlarla açılmıştır; bunlar için yol onayı
// geri almaktır. Fiyat, termin, açıklama, ticari şartlar ve etkisi onaylanan adet (4895) değişir.
export const REVIZYON_YALNIZ_ONAYLI = 'Yalnız onaylı sipariş yeni sürümle düzenlenir.';
export const REVIZYON_KAPANMIS = 'Kapatılmış sipariş düzenlenmez. Ek adet için yeni sipariş açın.';
export const REVIZYON_DEGISIKLIK_YOK = 'Değişiklik yok; yeni sürüm açılmadı.';
export const REVIZYON_SABIT_ALAN = 'Onaylı siparişte bu alan değişmez; değiştirmek için önce onayı geri alın.';
export const REVIZYON_KALEM_SABIT = 'Onaylı siparişte kalem eklenmez, silinmez; malzeme değişmez. Değiştirmek için önce onayı geri alın.';

// 4763 S2 (saf): bekleyen Logo belgesinin hangi sekmede ve çipte görüneceği. Belge henüz sipariş değildir, taslak ya da onaylı sayılmaz.
export const bekleyenSekmede = (b: { hal: LogoBekleyenHali }, durum: SiparisDurumu | null, arsivde: boolean): boolean =>
  !arsivde && (durum === null || (durum === 'iptal' && b.hal === 'iptal'));
// Teklifin "iptal" sekmesi yoktur: Logo'da iptal edilen belge yalnız "Tümü"nde durur.
export const bekleyenTeklifSekmede = (durum: TeklifDurumu | null, arsivde: boolean): boolean => !arsivde && durum === null;
export function bekleyenKumede(b: { hal: LogoBekleyenHali; eksik: LogoEksigi }, kume: SiparisKumesi): boolean {
  if (kume === 'oneri' || kume === 'cift-sayim') return b.hal === kume;
  return b.hal === 'eksik' || (b.hal === 'oneri' && eksikVarMi(b.eksik));
}
export const eksikVarMi = (e: LogoEksigi): boolean => e.malzeme + e.satir + e.eklenecek + e.fiyat > 0 || e.firma || e.termin || e.diger || e.logodaDegisti;
// Gerçek siparişin eksiği: Logo'da kalan satırları, fiyatı girilmemiş kalemleri ve boş termini; hiçbiri yoksa null.
export function siparisEksigi(logo: LogoEksigi | null, fiyatsiz: number, terminsiz: boolean): LogoEksigi | null {
  if (logo === null && fiyatsiz === 0 && !terminsiz) return null;
  return { malzeme: 0, satir: 0, eklenecek: 0, firma: false, diger: false, logodaDegisti: false, ...logo, termin: terminsiz, fiyat: fiyatsiz };
}

// 4763: Logo'dan alınan siparişe sonradan tamamlanan Logo satırı eklenir; kapanmış, iptal ya da arşivdeki siparişe eklenmez.
export const KAPANMISA_KALEM_EKLENMEZ = 'Kapanmış ya da iptal edilmiş siparişe satır eklenmez.';
export const kalemEklemeReddi = (durum: SiparisDurumu, arsivde: boolean): string | null =>
  ((durum === 'taslak' || durum === 'onayli') && !arsivde ? null : KAPANMISA_KALEM_EKLENMEZ);

export function revizyonReddi(durum: SiparisDurumu, arsivde: boolean): string | null {
  if (durum === 'onayli' && !arsivde) return null;
  return durum === 'kapandi' ? REVIZYON_KAPANMIS : REVIZYON_YALNIZ_ONAYLI;
}

export interface RevizyonBasligi {
  firmaId: number; siparisTarihi: string; paraBirimi: string; musteriSiparisNo: string | null; termin: string | null; kdvOrani: string;
  odemeKosulu: string | null; aciklama: string | null; cezaOraniGun: string | null; cezaTavaniOrani: string | null; odemeVadesiGun: number | null;
}
export interface RevizyonKalemi {
  id: number; sira: number; malzemeNo: number; miktar: string; birimFiyat: string | null; termin: string | null; aciklama: string | null;
  partiler?: string | null | undefined;
  takvim?: string | null | undefined;
}
// partiler ve takvim: adetleriyle yazılmış metin; tek partili (tek teslimli) ya da partisiz (takvimsiz) kalemde null (miktar satırı yeter).
export interface RevizyonHali { baslik: RevizyonBasligi; kalemler: readonly RevizyonKalemi[] }
export interface RevizyonGirdisi {
  baslik: RevizyonBasligi;
  kalemler: readonly { id?: number | undefined; malzemeNo: number; miktar: string; birimFiyat: string | null; termin: string | null; aciklama: string | null; partiler?: string | null | undefined; takvim?: string | null | undefined }[];
}
export interface RevizyonDegisikligi { alan: string; kalemSira: number | null; eski: string | null; yeni: string | null; fiyat: boolean }

const SABIT_BASLIK = ['firmaId', 'siparisTarihi', 'paraBirimi'] as const;
const SAYI_ALANI = new Set(['kdvOrani', 'cezaOraniGun', 'cezaTavaniOrani', 'odemeVadesiGun', 'birimFiyat', 'miktar']);
const DEGISEN_BASLIK = ['musteriSiparisNo', 'termin', 'kdvOrani', 'odemeKosulu', 'aciklama', 'cezaOraniGun', 'cezaTavaniOrani', 'odemeVadesiGun'] as const;
const KALEM_ALANI = ['miktar', 'birimFiyat', 'termin', 'aciklama'] as const;
// 3401-2 a: ceza ve vade fiyat görme yetkisinin parçasıdır; geçmişte de değeri yalnız fiyat gören okur.
const FIYAT_BASLIK_ALANI = new Set<string>(['cezaOraniGun', 'cezaTavaniOrani', 'odemeVadesiGun']);
const revMetni = (v: string | number | null): string | null => (v === null ? null : String(v));
const alanAyni = (alan: string, a: string | null, b: string | null): boolean => (SAYI_ALANI.has(alan) ? sayiAyni(a, b) : a === b);

// Kalemler kimlikle ve sırayla eşlenir; reddedilen girdi { mesaj, alan } döner (alan form alanıdır).
export function revizyonGirdiReddi(onceki: RevizyonHali, yeni: RevizyonGirdisi): { mesaj: string; alan: string } | null {
  for (const a of SABIT_BASLIK) {
    if (revMetni(onceki.baslik[a]) !== revMetni(yeni.baslik[a])) return { mesaj: REVIZYON_SABIT_ALAN, alan: a };
  }
  if (yeni.kalemler.length !== onceki.kalemler.length) return { mesaj: REVIZYON_KALEM_SABIT, alan: 'satirlar' };
  for (const [i, k] of onceki.kalemler.entries()) {
    const y = yeni.kalemler[i];
    if (y === undefined || y.id !== k.id || y.malzemeNo !== k.malzemeNo) {
      return { mesaj: `${REVIZYON_KALEM_SABIT} (kalem ${k.sira}).`, alan: `satirlar.${i}` };
    }
  }
  return null;
}

export function revizyonDegisiklikleri(onceki: RevizyonHali, yeni: RevizyonGirdisi): RevizyonDegisikligi[] {
  const sonuc: RevizyonDegisikligi[] = [];
  for (const a of DEGISEN_BASLIK) {
    const eski = revMetni(onceki.baslik[a]);
    const y = revMetni(yeni.baslik[a]);
    if (!alanAyni(a, eski, y)) sonuc.push({ alan: a, kalemSira: null, eski, yeni: y, fiyat: FIYAT_BASLIK_ALANI.has(a) });
  }
  for (const [i, k] of onceki.kalemler.entries()) {
    const y = yeni.kalemler[i];
    if (y === undefined) continue;
    for (const a of KALEM_ALANI) {
      if (!alanAyni(a, k[a], y[a])) sonuc.push({ alan: a, kalemSira: k.sira, eski: k[a], yeni: y[a], fiyat: a === 'birimFiyat' });
    }
    for (const a of ['partiler', 'takvim'] as const) {
      if ((k[a] ?? null) !== (y[a] ?? null)) sonuc.push({ alan: a, kalemSira: k.sira, eski: k[a] ?? null, yeni: y[a] ?? null, fiyat: false });
    }
  }
  return sonuc;
}

// Fiyat görmeyene fiyat değişikliğinin yalnız varlığı görünür (180). Eski kayıtlarda ceza ve vade fiyat: false taşır; alan adına da bakılır.
export function degisiklikFiyatsiz(d: RevizyonDegisikligi): RevizyonDegisikligi {
  return d.fiyat || (d.kalemSira === null && FIYAT_BASLIK_ALANI.has(d.alan)) ? { ...d, eski: null, yeni: null, fiyat: true } : d;
}

// Aramada no ve müşteri sipariş no büyük-küçük harf duyarsız aranır (SQL tarafı ILIKE).
// 3902-4 (3904-1): toplantı konusu seçicisinin RFQ araması 1-50 kayıt döner; geçersiz sayı varsayılan 20 olur.
export const RFQ_ARAMA_SINIRI = 50;
export function rfqAramaSiniri(istenen: number): number {
  if (!Number.isFinite(istenen)) return 20;
  return Math.max(1, Math.min(RFQ_ARAMA_SINIRI, Math.trunc(istenen)));
}

export function aramaKalibi(ara: string | undefined): string | null {
  const m = ara?.trim();
  if (!m) return null;
  return `%${m.replace(/[\\%_]/g, (k) => `\\${k}`)}%`;
}

// ---- Satış teklifi ----

export const TEKLIF_YOK = 'Teklif bulunamadı.';
export const YALNIZ_YENI_TEKLIF = 'Talep yalnız ilk sürüm verilmeden düzenlenir.';
export const FIYAT_EKSIK = 'Teklifin her satırına bir fiyat verilmeli.';
export const SURUM_YOK = 'Bu teklifte böyle bir sürüm yok.';
export const KARTSIZ_SATIR = 'Kartı bağlanmamış satır var; siparişe dönüştürmeden önce her satıra malzeme kartı bağlanmalı.';
export const KART_BAGLANAMAZ = 'Reddedilmiş ya da siparişe dönüşmüş teklifin satırı değişmez.';

// TKL-05: teklif durum geçişleri. 4687 D2: "duzenle" kalemleri de değiştiren sürümdür; ilk sürümden önce talep düzenlenir, kabulden sonra
// kalem değişmez. Sürüm yeni, verilmiş ve revizyondaki teklife verilir; kabul ve revizyon verilmiş teklife;
// red kabulden önce; siparişe yalnız kabul edilmiş teklif döner. Red ve sipariş son durumdur.
// 3637: kabul edilmiş ve siparişe dönmüş teklife de sürüm verilir ve yeni sürüm kabul edilir; teklif durumu o zaman değişmez
// (kabulSonrasiMi, surumDurumu). İskonto onayı da bu iki durumda beklenebilir.
// 4576 a: müşteri kabulü gerekçeyle geri alınır, teklif verilmiş duruma döner (kabulü kaydeden yetkiyle).
export type TeklifKomutu = 'surum' | 'duzenle' | 'iskonto-onay' | 'termin-onay' | 'revizyon' | 'kabul' | 'kabul-geri-al' | 'red' | 'siparis';
const TEKLIF_GECISLERI: Readonly<Record<TeklifKomutu, { kaynak: readonly TeklifDurumu[]; hedef: TeklifDurumu }>> = {
  surum: { kaynak: ['yeni', 'onay-bekliyor', 'verildi', 'revizyon', 'kabul', 'siparis'], hedef: 'verildi' },
  duzenle: { kaynak: ['onay-bekliyor', 'verildi', 'revizyon'], hedef: 'verildi' },
  'iskonto-onay': { kaynak: ['onay-bekliyor', 'kabul', 'siparis'], hedef: 'verildi' },
  'termin-onay': { kaynak: ['onay-bekliyor'], hedef: 'verildi' },
  revizyon: { kaynak: ['verildi'], hedef: 'revizyon' },
  kabul: { kaynak: ['verildi', 'kabul', 'siparis'], hedef: 'kabul' },
  'kabul-geri-al': { kaynak: ['kabul', 'siparis'], hedef: 'verildi' },
  red: { kaynak: ['yeni', 'onay-bekliyor', 'verildi', 'revizyon'], hedef: 'red' },
  siparis: { kaynak: ['kabul'], hedef: 'siparis' },
};
const TEKLIF_DURUM_ADI: Readonly<Record<TeklifDurumu, string>> = {
  yeni: 'yeni', 'onay-bekliyor': 'onay bekliyor', verildi: 'verildi', revizyon: 'revizyon bekliyor', kabul: 'kabul edildi', red: 'reddedildi', siparis: 'siparişe dönüştü',
};
const TEKLIF_KOMUT_ADI: Readonly<Record<TeklifKomutu, string>> = {
  surum: 'yeni sürüm verilemez', duzenle: 'düzenlenemez', 'iskonto-onay': 'onaylanacak sürüm yok', 'termin-onay': 'onaylanacak termin yok', revizyon: 'revizyon istenemez', kabul: 'kabul edilemez', 'kabul-geri-al': 'geri alınacak kabul yok', red: 'reddedilemez', siparis: 'siparişe dönüştürülemez',
};

export function teklifHedefi(komut: TeklifKomutu): TeklifDurumu {
  return TEKLIF_GECISLERI[komut].hedef;
}

// TKL-15 (63 b): iskonto ve termin onayı ayrı verilir; teklif ikisi de bitmeden müşteriye gitmez.
export function onayHedefi(bekleyen: { surum: boolean; termin: boolean }): TeklifDurumu {
  return bekleyen.surum || bekleyen.termin ? 'onay-bekliyor' : 'verildi';
}
export const ONAYLANACAK_SURUM_YOK = 'Onay bekleyen teklif sürümü yok.';
export const ONAYLANACAK_TERMIN_YOK = 'Plancı onayı bekleyen satış taslağı yok.';

// 293 ve 273: ayar açıkken sürümü veren kişi kendi sürümünü ya da terminini onaylayamaz; kapalıyken onay yetkisi yeter.
export function dortGozReddi(acik: boolean, surumuVeren: number, onaylayan: number, konu: 'surum' | 'termin' = 'surum'): string | null {
  return acik && surumuVeren === onaylayan ? `Dört göz kuralı açık: kendi verdiğiniz ${konu === 'surum' ? 'sürümü' : 'sürümün terminini'} başka bir yetkili onaylamalı.` : null;
}

// 4636 A: Logo'ya gitmiş teklif sürümünün Logo'da olması gereken onay durumu (1 onay bekliyor, 2 onaylanmadı, 4 onaylandı; kodlar
// yardımcının varsayımıdır, Logo'da ölçülmedi, 4635 D0). Siparişe dönmüş teklif geri çekilmez (null). Kabul edilen sürüm 4, ondan eski
// sürüm 2; reddedilen teklifin bütün sürümleri 2; üstüne sürüm verilmiş eski sürüm 2; öteki 1.
export type TeklifLogoDurumu = 1 | 2 | 4;
export const LOGO_TEKLIF_ILK_DURUMU: TeklifLogoDurumu = 1;
export function teklifLogoDurumu(t: { durum: TeklifDurumu; kabulSurumu: number | null; sonSurum: number }, surumNo: number): TeklifLogoDurumu | null {
  if (t.durum === 'siparis') return null;
  if (t.durum === 'red') return 2;
  if (t.durum === 'kabul' && t.kabulSurumu !== null) return surumNo === t.kabulSurumu ? 4 : surumNo < t.kabulSurumu ? 2 : 1;
  return surumNo < t.sonSurum ? 2 : 1;
}

// 4636 A (3a, Risk 2): eşikten (gönderimin ilk açıldığı an) önce reddedilen ya da eskiyen sürümün 2'si yazılmaz; kabulün 4'ü bir kez gider.
// Nedenin zamanı: reddedilen ya da kabul edilen teklifte son güncelleme, eskiyen sürümde üstündeki sürümün verilme anı.
export function teklifLogoDurumuGecmisMi(istenen: TeklifLogoDurumu, nedenZamani: Date | null, esik: Date): boolean {
  return istenen === 2 && nedenZamani !== null && nedenZamani < esik;
}

// 4636 A: gönderilecek mi. Gönderimde (sonucu bilinmeyen) değer varken yinelenmez; Logo'daki değer (gönderilen, yoksa 1) zaten istenense gitmez.
export function teklifLogoDurumuGider(
  x: { istenen: TeklifLogoDurumu | null; gonderilen: TeklifLogoDurumu | null; gonderiliyor: TeklifLogoDurumu | null; nedenZamani: Date | null }, esik: Date,
): x is typeof x & { istenen: TeklifLogoDurumu } {
  if (x.istenen === null || x.gonderiliyor !== null) return false;
  if (x.istenen === (x.gonderilen ?? LOGO_TEKLIF_ILK_DURUMU)) return false;
  return !teklifLogoDurumuGecmisMi(x.istenen, x.nedenZamani, esik);
}

// 3637: kabul ya da sipariş durumundaki teklife verilen sürüm, onay ve yeni kabul teklif durumunu değiştirmez: kabul edilen sürüm ve
// sipariş yerinde kalır, yeni sürüm yalnız kayıttır; siparişe ancak "Siparişe uygula" ile geçer.
export function kabulSonrasiMi(durum: TeklifDurumu): boolean {
  return durum === 'kabul' || durum === 'siparis';
}
export function surumDurumu(mevcut: TeklifDurumu, hedef: TeklifDurumu): TeklifDurumu {
  return kabulSonrasiMi(mevcut) ? mevcut : hedef;
}
// Kabul edilmiş teklifin plandaki yeri müşterinin kabul ettiği sürümündür; sonradan verilen sürüm onu ne kaldırır ne taşır.
export const KABUL_SONRASI_PLAN = 'Kabulden sonra verilen sürümde plan taslağı kullanılmaz; termin elle girilir, plandaki yer değişmez.';
export function kabulSonrasiPlanReddi(durum: TeklifDurumu, planTaslagiVar: boolean): string | null {
  return kabulSonrasiMi(durum) && planTaslagiVar ? KABUL_SONRASI_PLAN : null;
}
export const KABUL_ZATEN = 'Bu sürüm zaten kabul edilmiş; kabul edilen sürümden yenisi kaydedilir.';
export const KABUL_ONAYSIZ_SON_SURUM = 'Bu sürüm onay bekliyor; önce müdür onaylamalı.';
// İlk kabulde onaysız eski sürümün onayı artık verilemez (sonraki sürüm teklifi "verildi"ye geçirdi); onaylı sürüm kabul edilir.
export const KABUL_ONAYSIZ_ESKI_SURUM = 'Bu sürüm onaylanmadı; onaylı ya da onay gerektirmeyen bir sürümü kabul edin.';
// Kabul edilen sürüm onay istiyorsa onaylı olmalı, ilk kabulde de (3946: onay bekleyen eski sürüm, sonraki sürüm verilince
// teklif "verildi"ye geçse de kabul edilemez). Kabul edilmiş teklifte yeni kabul yalnız kabul edilenden sonra verilen sürüme olur.
export function yenidenKabulReddi(
  durum: TeklifDurumu, kabulSurumu: number | null, yeniNo: number, onaysiz: boolean,
): string | null {
  if (kabulSonrasiMi(durum) && kabulSurumu !== null && yeniNo <= kabulSurumu) return KABUL_ZATEN;
  if (!onaysiz) return null;
  return kabulSonrasiMi(durum) ? KABUL_ONAYSIZ_SON_SURUM : KABUL_ONAYSIZ_ESKI_SURUM;
}

// 4687 D2: siparişe dönmüş teklifte kalemleri farklı sürüm kabul edilmez. "Siparişe uygula" siparişin kalemini sıra ve kartla eşler, miktarı
// karşılaştırmaz; kabul edilseydi yeni fiyat eski miktara sessizce yazılırdı.
export const KABUL_KALEMLERI_FARKLI = 'Kalemleri farklı sürüm siparişe uygulanmaz; siparişi elle düzenleyin.';
export function kabulKalemReddi(durum: TeklifDurumu, kabulKumesi: number | null, yeniKume: number): string | null {
  return durum === 'siparis' && kabulKumesi !== null && kabulKumesi !== yeniKume ? KABUL_KALEMLERI_FARKLI : null;
}

// 4687 D2: verilmiş teklifin kalemleri değişti mi. Değiştiyse yeni sürüm yeni kalem kümesiyle verilir, eski sürümler kendi kalemleriyle kalır;
// yalnız fiyat, koşul ya da kalem projesi değiştiyse aynı küme kullanılır. Sayılar değerleriyle karşılaştırılır (40 = 40.000).
export interface KarsilastirilanKalem {
  malzemeNo: number | null; tanim: string; miktar: string; birim: string | null; yerlilikOrani: string | null;
  birimGirdisi: { siparisBirimiId: number; miktar: string; katsayi: string } | null;
  aciklama: string | null; musteriKodu: string | null;
}
export function kalemKumesiDegisir(eski: readonly KarsilastirilanKalem[], yeni: readonly KarsilastirilanKalem[]): boolean {
  const sayi = (a: string | null, b: string | null, basamak: number) => (a === null || b === null ? a === b : olcekle(a, basamak) === olcekle(b, basamak));
  const birimAyni = (a: KarsilastirilanKalem['birimGirdisi'], b: KarsilastirilanKalem['birimGirdisi']) => (a === null || b === null ? a === b
    : a.siparisBirimiId === b.siparisBirimiId && sayi(a.miktar, b.miktar, 3) && sayi(a.katsayi, b.katsayi, 6));
  return eski.length !== yeni.length || eski.some((e, i) => {
    const y = yeni[i];
    return y === undefined || e.malzemeNo !== y.malzemeNo || e.tanim !== y.tanim || e.birim !== y.birim || e.aciklama !== y.aciklama || e.musteriKodu !== y.musteriKodu || !sayi(e.miktar, y.miktar, 3)
      || !sayi(e.yerlilikOrani, y.yerlilikOrani, 2) || !birimAyni(e.birimGirdisi, y.birimGirdisi);
  });
}

// 5044: gövdede hiç gelmeyen kalem metni kayıtlı olanla tamamlanır: alanı bilmeyen açık ekran başkasının yazdığını silmesin. Kalem,
// aynı sırada ve aynı kart ya da tanımla duruyorsa aynı kalemdir.
export interface KalemMetinleri { aciklama: string | null; musteriKodu: string | null }
export function kalemMetinleri(
  k: { malzemeNo: number | null; tanim: string; aciklama?: string | null | undefined; musteriKodu?: string | null | undefined },
  kayitli: ({ malzemeNo: number | null; tanim: string } & KalemMetinleri) | undefined,
): KalemMetinleri {
  const ayni = kayitli !== undefined && (kayitli.malzemeNo === null ? k.tanim === kayitli.tanim : k.malzemeNo === kayitli.malzemeNo);
  return {
    aciklama: k.aciklama === undefined ? (ayni ? kayitli.aciklama : null) : k.aciklama,
    musteriKodu: k.musteriKodu === undefined ? (ayni ? kayitli.musteriKodu : null) : k.musteriKodu,
  };
}

// 5044: sipariş kaleminde müşteri kodunun yeri yoktur; dönüşümde kaybolmasın diye açıklamaya yazılır. Kod başta durur:
// Logo yardımcısı satır açıklamasını 250 karakterde keser.
export function sipariseGecenAciklama(k: { aciklama?: string | null | undefined; musteriKodu?: string | null | undefined }): string | null {
  const kod = k.musteriKodu ? `Müşteri kodu: ${k.musteriKodu}` : null;
  return [kod, k.aciklama].filter(Boolean).join(' · ') || null;
}

// 4576 a: kabul geri alınınca teklif verilmiş duruma döner; son sürümün iskontosu onay bekliyorsa onay bekler (TKL-15).
// Siparişe dönmüş teklifte kabul ancak bağlı sipariş iptal edilmişse geri alınır: açık sipariş kabul edilen fiyatla yaşar.
export const KABUL_GERI_SIPARIS_ACIK = 'Teklif siparişe dönüşmüş; önce bağlı siparişi iptal edin, sonra kabulü geri alın.';
export function kabulGeriAlmaReddi(durum: TeklifDurumu, bagliSiparis: SiparisDurumu | null): string | null {
  const gecis = teklifGecisReddi(durum, 'kabul-geri-al');
  if (gecis !== null) return gecis;
  return durum === 'siparis' && bagliSiparis !== 'iptal' ? KABUL_GERI_SIPARIS_ACIK : null;
}
export function kabulGeriAlmaHedefi(sonSurumBekler: boolean): TeklifDurumu {
  return onayHedefi({ surum: sonSurumBekler, termin: false });
}

// 3637: "Siparişe uygula": teklif siparişe dönmüş olmalı, uygulanacak sürüm müşterinin kabul ettiği sürüm olmalı ve siparişte olmamalı.
export const UYGULA_SIPARIS_YOK = 'Teklif siparişe dönüşmemiş; önce siparişe dönüştürün.';
export const UYGULA_KABULSUZ = 'Yalnız müşterinin kabul ettiği sürüm siparişe uygulanır; önce kabulü kaydedin.';
export const UYGULA_ZATEN = 'Bu sürümün fiyatları zaten siparişte.';
export const UYGULA_TERMINSIZ = 'Siparişin termini boş; önce siparişi düzenleyip termin girin.';
export const UYGULA_KALEM_UYUMSUZ = 'Siparişin kalemleri teklif satırlarıyla eşleşmiyor; sipariş elle düzenlenmeli.';
export function siparisUygulaReddi(t: { durum: TeklifDurumu; siparisId: number | null; kabulSurumu: number | null }, surumNo: number, siparisteki: number | null): string | null {
  if (t.durum !== 'siparis' || t.siparisId === null) return UYGULA_SIPARIS_YOK;
  if (t.kabulSurumu !== surumNo) return UYGULA_KABULSUZ;
  return siparisteki === surumNo ? UYGULA_ZATEN : null;
}

export function teklifGecisReddi(durum: TeklifDurumu, komut: TeklifKomutu): string | null {
  return TEKLIF_GECISLERI[komut].kaynak.includes(durum) ? null : `Teklif durumu "${TEKLIF_DURUM_ADI[durum]}"; ${TEKLIF_KOMUT_ADI[komut]}.`;
}

// TKL-03: talep satırları yalnız ilk sürümden önce değişir (verilmiş fiyat satıra bağlıdır).
export function talepDuzenlemeReddi(durum: TeklifDurumu): string | null {
  return durum === 'yeni' ? null : YALNIZ_YENI_TEKLIF;
}

// TKL-04: sürümde her talep satırının tam bir fiyatı olur; fazla, eksik ya da yinelenen satır reddedilir.
export function fiyatReddi(satirIdleri: readonly number[], fiyatSatirlari: readonly number[]): string | null {
  const verilen = new Set(fiyatSatirlari);
  if (verilen.size !== fiyatSatirlari.length || verilen.size !== satirIdleri.length) return FIYAT_EKSIK;
  return satirIdleri.every((id) => verilen.has(id)) ? null : FIYAT_EKSIK;
}

// TKL-06: siparişe dönüşmeden her satırın kartı bağlı olmalı.
export function kartsizSatirReddi(malzemeNolari: readonly (number | null)[]): string | null {
  return malzemeNolari.every((m) => m !== null) ? null : KARTSIZ_SATIR;
}

export function kartBaglamaReddi(durum: TeklifDurumu): string | null {
  return durum === 'red' || durum === 'siparis' ? KART_BAGLANAMAZ : null;
}

// 3419 a: yalnız fiyatı verilmemiş (müşteriye ve Logo'ya gitmemiş) teklif kalıcı silinir; açan ya da sipariş onay yetkilisi siler.
export const SILINMEZ_TEKLIF = 'Fiyatı verilmiş teklif silinmez; arşivleyin.';
export const SILME_YETKISI_YOK = 'Teklifi yalnız açan kişi ya da sipariş onay yetkilisi silebilir.';
export function silmeReddi(t: { durum: TeklifDurumu; surumSayisi: number }): string | null {
  return t.durum === 'yeni' && t.surumSayisi === 0 ? null : SILINMEZ_TEKLIF;
}
export function silmeYetkisiReddi(olusturanId: number, kisiId: number, onaylayabilir: boolean): string | null {
  return olusturanId === kisiId || onaylayabilir ? null : SILME_YETKISI_YOK;
}

// 3419 a: fiyatı verilmiş, siparişe dönmemiş teklif arşivlenir; arşivdeki teklife komut işlemez, arşivden çıkınca sürer.
export const ARSIVLENEMEZ = 'Yalnız fiyatı verilmiş, siparişe dönmemiş teklif arşivlenir; fiyatı verilmemiş teklif silinir.';
export const ARSIVDE = 'Teklif arşivde; önce arşivden çıkarın.';
export const ARSIVDE_DEGIL = 'Teklif arşivde değil.';
const ARSIVLENIR: readonly TeklifDurumu[] = ['onay-bekliyor', 'verildi', 'revizyon', 'red'];
export function arsivReddi(durum: TeklifDurumu, arsivde: boolean): string | null {
  if (arsivde) return ARSIVDE;
  return ARSIVLENIR.includes(durum) ? null : ARSIVLENEMEZ;
}
export function arsivdeReddi(arsivde: boolean): string | null {
  return arsivde ? ARSIVDE : null;
}

// SIP-10 (180): fiyat, iskonto, tutar ve toplamlar yalnız fiyat görene gider; görmeyene null (sıfır uydurulmaz).
// 3401-2 a: gecikme cezası ve ödeme vadesi de ticari şarttır, fiyat görmeyene (planlama, kalite, depo, sevkiyat) gitmez.
export function siparisFiyatsiz(s: Siparis): Siparis {
  return { ...s, araToplam: null, kdvTutari: null, genelToplam: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null };
}
interface FiyatliKalem { birimFiyat: string | null; tutar: string | null; siparisBirimi: { birimFiyat: string | null } | null }
const kalemFiyatsiz = <T extends FiyatliKalem>(m: T): T => ({ ...m, birimFiyat: null, tutar: null, siparisBirimi: m.siparisBirimi === null ? null : { ...m.siparisBirimi, birimFiyat: null } });
export function siparisAyrintisiFiyatsiz(s: SiparisAyrintisi): SiparisAyrintisi {
  return { ...siparisFiyatsiz(s), satirlar: s.satirlar.map(kalemFiyatsiz) };
}
// 4457 (Risk): liste satırındaki kalemler de fiyat taşır; başlık gibi kalem fiyatı da görmeyene null.
export function siparisListeSatiriFiyatsiz(s: SiparisListeSatiri): SiparisListeSatiri {
  return { ...siparisFiyatsiz(s), ...(s.kalemler === undefined ? {} : { kalemler: s.kalemler.map(kalemFiyatsiz) }) };
}
export function teklifFiyatsiz(t: TeklifAyrintisi): TeklifAyrintiCevabi {
  return {
    ...t,
    surumler: t.surumler.map((v) => ({
      ...v, iskontoOrani: null, toplam: null, kdvTutari: null, genelToplam: null,
      fiyatlar: v.fiyatlar.map((f) => ({ satirId: f.satirId, birimFiyat: null, iskontoluFiyat: null, tutar: null, birimFiyati: null })),
      onay: { gerekir: v.onay.gerekir, indirim: null, tutar: null },
    })),
  };
}

// SIP-11 (201 a): fiyatı yalnız fiyat görme yetkisi olan girer; öteki yazar kalemi fiyatsız açar ve düzenlerken önceki fiyatı silemez.
// Fiyatsız kalemli sipariş onaylanmaz.
export const FIYAT_YETKISI_YOK = 'Fiyatı yalnız fiyat görme yetkisi olan girer; kalemleri fiyatsız gönderin.';
export const SIPARIS_FIYAT_EKSIK = 'Fiyatı girilmemiş kalem var; sipariş fiyatlar girilmeden onaylanamaz.';

// 3401-2 a: ceza ve vade fiyat görme yetkisinin parçasıdır; göremeyen göndermez, düzenlemede kayıttaki kalır.
export const TICARI_SART_YETKISI_YOK = 'Gecikme cezası ve ödeme vadesini yalnız fiyat görme yetkisi olan girer.';
export function ticariSartReddi(fiyatYazar: boolean, g: { cezaOraniGun: string | null; cezaTavaniOrani: string | null; odemeVadesiGun: number | null }): string | null {
  return !fiyatYazar && (g.cezaOraniGun !== null || g.cezaTavaniOrani !== null || g.odemeVadesiGun !== null) ? TICARI_SART_YETKISI_YOK : null;
}

export function fiyatYazmaReddi(fiyatYazar: boolean, satirlar: readonly { birimFiyat: string | null }[]): string | null {
  return !fiyatYazar && satirlar.some((s) => s.birimFiyat !== null) ? FIYAT_YETKISI_YOK : null;
}

// Fiyatı görmeyen düzenlemede gövde satır kimliği taşımaz; önceki fiyat satırın içeriğinden eşlenir, sıradan değil (sıra silme ve
// eklemede kayar). Önce kart, miktar, termin ve açıklaması aynı satır; sonra kartta tek aday kalırsa o (miktar ya da termin değişmiştir).
// Aynı kartta birden çok aday kalırsa fiyat boş kalır: yanlış satırın fiyatını taşımaktansa yeniden girilsin (onay fiyatsız geçmez).
type KorunanSatir = { malzemeNo: number; miktar: string; birimFiyat: string | null; termin: string | null; aciklama: string | null };
const ayniSatir = (a: Omit<KorunanSatir, 'birimFiyat'>, b: Omit<KorunanSatir, 'birimFiyat'>): boolean =>
  a.malzemeNo === b.malzemeNo && Number(a.miktar) === Number(b.miktar) && a.termin === b.termin && a.aciklama === b.aciklama;

export function fiyatlariKoru<T extends KorunanSatir>(onceki: readonly KorunanSatir[], yeni: readonly T[]): T[] {
  const kullanildi = new Set<number>();
  const eslesen = new Map<number, number>();
  yeni.forEach((s, i) => {
    const j = onceki.findIndex((o, k) => !kullanildi.has(k) && ayniSatir(o, s));
    if (j >= 0) { kullanildi.add(j); eslesen.set(i, j); }
  });
  const kalanYeni = (kart: number) => yeni.filter((s, i) => !eslesen.has(i) && s.malzemeNo === kart).length;
  yeni.forEach((s, i) => {
    if (eslesen.has(i) || kalanYeni(s.malzemeNo) !== 1) return;
    const adaylar = onceki.flatMap((o, k) => (!kullanildi.has(k) && o.malzemeNo === s.malzemeNo ? [k] : []));
    const tek = adaylar[0];
    if (adaylar.length === 1 && tek !== undefined) { kullanildi.add(tek); eslesen.set(i, tek); }
  });
  return yeni.map((s, i) => {
    const j = eslesen.get(i);
    return { ...s, birimFiyat: j === undefined ? null : onceki[j]?.birimFiyat ?? null };
  });
}

export function fiyatEksikReddi(satirlar: readonly { birimFiyat: string | null }[]): string | null {
  return satirlar.some((s) => s.birimFiyat === null) ? SIPARIS_FIYAT_EKSIK : null;
}

// ---- Teklif termin ve fiyat denemesi (44) ----

export const TERMIN_DENEMESI_YOK = 'Termin denemesi kullanılamıyor (planlama motoru bağlı değil); fiyat ve termin elle girilir.';
export const DENENECEK_KALEM_YOK = 'Teklifte kartı bağlı kalem yok; fiyat ve termin elle girilir.';
export const GENEL_GIDER_YOK = 'Genel gider oranı tanımlı değil (Finans).';
export const TERMIN_CIKMADI = 'Motor teklifin bütün kalemlerini yerleştiremedi; termin çıkmadı. Eksik veriyi tamamlayın ya da fiyat ve termini elle verin.';

// Motorun bir kalem için verdiği yerleşim. TL'ler motorun ücretlerinden gelir; ücret ya da fiyat eksikse null.
export interface DenemeIslemi {
  opId: string;
  tezgah: string;
  fason: boolean;
  baslangic: string;
  bitis: string;
  ayarSaat: number;
  islemeSaat: number;
  // Motor işlemin ayar ve işleme bedelini tek tutar verir; fasonda fason bedelidir.
  tl: number | null;
}
export interface DenemeKalemi {
  satirId: number;
  yerlesti: boolean;
  bitis: string | null;
  planTermini: string | null;
  malzemeTl: number | null;
  malzemeGelisi: string | null;
  satinalma: { kod: string; miktar: number; birim: string | null; gelis: string }[];
  islemler: DenemeIslemi[];
  eksikVeri: string[];
  // 3355 a: firması belirlenmemiş fason adımın notu; varsa termin tahminidir. Eski motor vermezse yok.
  fasonNotu?: string[];
  // 3384-c a: reçetedeki hammaddeler (stok kodu ve birimi, tekrarsız); motor vermezse yok.
  hammaddeler?: { kod: string; birim: string | null }[];
}
export interface DenemeSonucu {
  planSurumu: string | null;
  kalemler: DenemeKalemi[];
  kayanlar: { siparis: string; once: string; sonra: string; termin: string | null; gecikir: boolean }[];
  plan: PlanSeridi | null;
}

const tl = (n: number | null): string | null => (n === null || !Number.isFinite(n) ? null : n.toFixed(2));
const toplamVeyaNull = (sayilar: readonly (number | null)[]): number | null =>
  sayilar.some((n) => n === null || !Number.isFinite(n)) ? null : sayilar.reduce<number>((a, n) => a + (n ?? 0), 0);

// TKL-14: maliyet aynı yerleşimden çıkar: malzeme, her işlemin (ayar dahil) tutarı, fason bedeli ve tezgâh saatine genel gider.
// Biri bilinmiyorsa toplam null (sıfır uydurulmaz); yerleşmeyen kalemin maliyeti yoktur.
export function kalemMaliyeti(k: DenemeKalemi, adet: number, genelGiderSaatBasi: number | null): {
  dokum: MaliyetKalemi[]; toplam: number | null; birim: number | null;
} {
  const dokum: MaliyetKalemi[] = [{ tur: 'malzeme', ad: 'Malzeme', tezgah: null, saat: null, tutar: tl(k.malzemeTl) }];
  const tutarlar: (number | null)[] = [k.malzemeTl];
  let makineSaati = 0;
  for (const i of k.islemler) {
    if (i.fason) {
      dokum.push({ tur: 'fason', ad: i.opId, tezgah: i.tezgah, saat: null, tutar: tl(i.tl) });
      tutarlar.push(i.tl);
      continue;
    }
    makineSaati += i.ayarSaat + i.islemeSaat;
    dokum.push({ tur: 'isleme', ad: i.opId, tezgah: i.tezgah, saat: (i.ayarSaat + i.islemeSaat).toFixed(2), tutar: tl(i.tl) });
    tutarlar.push(i.tl);
  }
  const genel = genelGiderSaatBasi === null ? null : makineSaati * genelGiderSaatBasi;
  dokum.push({ tur: 'genel-gider', ad: 'Genel gider', tezgah: null, saat: makineSaati.toFixed(2), tutar: tl(genel) });
  tutarlar.push(genel);
  const toplam = k.yerlesti && adet > 0 ? toplamVeyaNull(tutarlar) : null;
  return { dokum, toplam, birim: toplam === null ? null : toplam / adet };
}

// 59 a: termin, geçerlilik tarihinden itibaren gün olarak da yazılır. Tarihler gündür; saat dilimi karışmaz.
export function gunFarki(bas: string, son: string): number {
  return Math.round((Date.parse(`${son}T00:00:00Z`) - Date.parse(`${bas}T00:00:00Z`)) / 86_400_000);
}

const enGec = (tarihler: readonly string[]): string | null => (tarihler.length === 0 ? null : [...tarihler].sort().at(-1) ?? null);

// TKL-13 (64 a, 62 a, 48 b, 63 b): bütün kartlı kalemler tek denemede yerleşir; teklifin plan termini en geç kalemin terminidir,
// yerleşmeyen kalem varsa plan termini yoktur. Kartsız kalem plansızdır. İstenen termin bir siparişi geciktiriyorsa plancı onayı gerekir.
export function denemeCevabi(
  satirlar: readonly Pick<TeklifSatiri, 'id' | 'sira' | 'malzemeNo' | 'tanim' | 'miktar'>[], sonuc: DenemeSonucu | null,
  g: {
    gecerlilik: string | null; istenenTermin: string | null; yerlesim?: TerminYerlesimi; baslangic?: string | null; genelGiderSaatBasi: number | null;
    genelGiderGizli?: boolean;
  },
): TerminDenemesiCevabi {
  // 2661 a, 2669 b: gizli oranlı ayda oran, genel gider payı ve onu içeren her maliyet null; genel gider hariç maliyet de verilmez.
  const gizli = g.genelGiderGizli === true;
  const motor = new Map((sonuc?.kalemler ?? []).map((k) => [k.satirId, k]));
  const kalemler: TerminDenemesiKalemi[] = satirlar.map((s) => {
    const k = s.malzemeNo === null ? undefined : motor.get(s.id);
    const ortak = { satirId: s.id, sira: s.sira, tanim: s.tanim, malzemeNo: s.malzemeNo, adet: s.miktar, plansiz: s.malzemeNo === null };
    if (k === undefined) {
      return {
        ...ortak, yerlesti: false, bitis: null, planTermini: null, malzemeGelisi: null, satinalma: [], birimMaliyet: null, toplamMaliyet: null, dokum: null,
        eksikVeri: [], fasonNotu: [],
      };
    }
    const m = kalemMaliyeti(k, Number(s.miktar), g.genelGiderSaatBasi);
    // 3347: genel gider yalnız maliyeti eksik bırakır; yerleşmeyen kalemin maliyeti zaten yoktur, not yalnız yerleşende yazılır.
    const eksik = g.genelGiderSaatBasi === null && k.yerlesti ? [...k.eksikVeri, GENEL_GIDER_YOK] : k.eksikVeri;
    return {
      ...ortak, yerlesti: k.yerlesti, bitis: k.bitis, planTermini: k.planTermini, malzemeGelisi: k.malzemeGelisi,
      satinalma: k.satinalma.map((a) => ({ kod: a.kod, miktar: String(a.miktar), birim: a.birim, gelis: a.gelis })),
      birimMaliyet: m.birim === null || gizli ? null : m.birim.toFixed(4), toplamMaliyet: gizli ? null : tl(m.toplam),
      // 2669 b: genel gidersiz satırların toplamı da genel gider hariç maliyet olurdu; gizli ayda dökümün bütün tutarları null.
      dokum: gizli ? m.dokum.map((d) => ({ ...d, tutar: null })) : m.dokum, eksikVeri: eksik, fasonNotu: k.fasonNotu ?? [],
      hammaddeler: k.hammaddeler ?? [],
    };
  });
  const planli = kalemler.filter((k) => !k.plansiz);
  const planTermini = sonuc === null || planli.length === 0 || planli.some((k) => k.planTermini === null)
    ? null : enGec(planli.map((k) => k.planTermini ?? ''));
  const kayanlar = sonuc?.kayanlar ?? [];
  const yerlesim = g.yerlesim ?? terminYerlesimi(g.istenenTermin, null);
  // Arkaya eklemede plan değişmez: istenen termine yetişmeyen teklifte müşteriye planın verdiği tarih gider (Risk 3301 K-ek). Terminden
  // geriye yerleşimde istenen termin kalır; başka sipariş gecikirse plancı onayı ister.
  const yetismez = g.istenenTermin !== null && planTermini !== null && planTermini > g.istenenTermin;
  // 3326: seçilen günde başlatmada müşteriye planın verdiği tarih gider; istenen termin yalnız yetişme ölçüsüdür.
  const termin = yerlesim === 'baslat' || (yerlesim === 'arkaya' && yetismez) ? planTermini : g.istenenTermin ?? planTermini;
  return {
    durum: sonuc === null && planli.length > 0 ? 'cozucu-yok' : 'hazir',
    planSurumu: sonuc?.planSurumu ?? null,
    gecerlilik: g.gecerlilik,
    istenenTermin: g.istenenTermin,
    yerlesim,
    baslangic: yerlesim === 'baslat' ? g.baslangic ?? null : null,
    planTermini,
    termin,
    terminGun: termin !== null && g.gecerlilik !== null ? gunFarki(g.gecerlilik, termin) : null,
    yetisir: g.istenenTermin === null ? null : planTermini !== null && planTermini <= g.istenenTermin,
    // 3301: arkaya eklemede plan dondurulur, kimse kaymaz; onay yalnız terminden geriye yerleşimde doğar.
    onayGerekli: yerlesim === 'geriye' && g.istenenTermin !== null && kayanlar.some((k) => k.gecikir),
    satinalmaGerekli: kalemler.some((k) => k.satinalma.length > 0),
    kalemler,
    maliyetToplami: planli.length === 0 ? null : tl(toplamVeyaNull(planli.map((k) => (k.toplamMaliyet === null ? null : Number(k.toplamMaliyet))))),
    genelGiderSaatBasi: gizli ? null : tl(g.genelGiderSaatBasi),
    genelGiderGizli: gizli,
    kayanlar,
    plan: sonuc?.plan ?? null,
  };
}

// Adet değişirse: çarpan 1 kalemi olduğu gibi bırakır; ötekiler tam adede yuvarlanır, en az 1 (örnek sayfa: yarım, iki ve dört kat).
export function carpilmisAdet(miktar: string, carpan: AdetCarpani): string {
  if (carpan === '1') return miktar;
  return Math.max(1, Math.round(Number(miktar) * Number(carpan))).toFixed(3);
}

// Aynı adetleri veren çarpan tabloyu tekrarlamaz (ör. tek adetlik teklifte yarım kat); teklifin kendi adedi (çarpan 1) hep kalır.
export function adetSatirlari(satirlar: readonly AdetDenemesiSatiri[]): AdetDenemesiSatiri[] {
  const anahtar = (s: AdetDenemesiSatiri): string => s.kalemler.map((k) => Number(k.adet)).join('|');
  const gorulen = new Set(satirlar.filter((s) => s.carpan === '1').map(anahtar));
  return satirlar.filter((s) => {
    if (s.carpan === '1') return true;
    const a = anahtar(s);
    if (gorulen.has(a)) return false;
    gorulen.add(a);
    return true;
  });
}

// TKL-16 (180, 65 a): maliyet toplamı fiyat ya da maliyet görene, döküm ve genel gider oranı yalnız maliyet okuyana gider; görmeyene null.
export function denemeSuzgeci(c: TerminDenemesiCevabi, gorur: { toplam: boolean; dokum: boolean }): TerminDenemesiCevabi {
  return {
    ...c,
    maliyetToplami: gorur.toplam ? c.maliyetToplami : null,
    genelGiderSaatBasi: gorur.dokum ? c.genelGiderSaatBasi : null,
    kalemler: c.kalemler.map((k) => ({
      ...k,
      birimMaliyet: gorur.toplam ? k.birimMaliyet : null,
      toplamMaliyet: gorur.toplam ? k.toplamMaliyet : null,
      dokum: gorur.dokum ? k.dokum : null,
    })),
  };
}

// Satış taslağının planda tuttuğu yer: kalemlerin bütün işlemleri, tezgâh ve zamanıyla.
export function kilitler(sonuc: DenemeSonucu): { satirId: number; opId: string; tezgah: string; baslangic: string; bitis: string }[] {
  return sonuc.kalemler.flatMap((k) => k.islemler.map((i) => ({ satirId: k.satirId, opId: i.opId, tezgah: i.tezgah, baslangic: i.baslangic, bitis: i.bitis })));
}

// Planlama motorunun (Reçete ve Rota teklifDene) girdi ve sonuç biçimi; yalnız siparişlerin kullandığı alanlar. Kalemler sırayla eşleşir.
// Anlar tesis anı (ISO), günler 'GGGG-AA-GG'. Motor çalışması yoksa sonuç null'dır.
export interface MotorYerlesimi { makineId: string; baslangic: string }
export interface MotorGirdisi {
  kalemler: { malzemeNo: number; adet: number }[];
  gecerlilik: string;
  istenenTermin: string | null;
  yerlesim: TerminYerlesimi;
  // 3326: yalnız 'baslat'ta; kalem bu günden önce başlamaz.
  baslangic: string | null;
  taslakId: string | null;
  taslaklar: { id: string; gecerlilik: string; kalemler: { malzemeNo: number; adet: number; termin: string; yerlesim: Record<string, MotorYerlesimi> }[] }[];
}
export interface MotorSonucu {
  kalemler: {
    tamam: boolean;
    bitis: string | null;
    planTermini: string | null;
    malzeme: { kod?: string; birim?: string; gelis: string | null }[];
    satinalma: { kod: string; birim: string; miktar: number; gelis: string }[];
    islemler: { adim: string; makineId: string; fason: boolean; baslangic: string; bitis: string; ayarSaat: number; islemeSaat: number; tl: number | null }[];
    malzemeTl: number | null;
    eksik: string[];
    // 3355 a: firması belirlenmemiş fason adımın notu (plan verir); eski motor vermezse yok.
    fasonNotu?: string[];
  }[];
  kayan: { siparis: string; emirNo: string | null; once: string; sonra: string; termin: string | null }[];
  // Plan denemesi şeridi; Reçete ve Rota vermiyorsa yoktur.
  plan?: MotorPlani | null;
}
export interface MotorPlani {
  baslangic: string;
  bitis: string;
  kapaliGunler: string[];
  hatlar: { makineId: string; ad: string; fason: boolean }[];
  bloklar: {
    makineId: string; tur: PlanBloguTuru; is: string; emirNo: string | null; kalem: number | null; adim: string; baslangic: string; bitis: string; gecikir: boolean;
  }[];
}

// Şerit etiketi: sipariş emir noyla, satış taslağı teklif noyla bilinir (taslak kimliği yalnız siparişlerin iç anahtarıdır).
export function planSeridi(p: MotorPlani | null | undefined, teklifNolari: ReadonlyMap<string, string>): PlanSeridi | null {
  if (p === undefined || p === null) return null;
  return {
    baslangic: p.baslangic, bitis: p.bitis, kapaliGunler: p.kapaliGunler, hatlar: p.hatlar,
    bloklar: p.bloklar.map((b) => ({
      makineId: b.makineId, tur: b.tur, kalem: b.kalem, adim: b.adim, baslangic: b.baslangic, bitis: b.bitis, gecikir: b.gecikir,
      etiket: b.tur === 'siparis' ? (b.emirNo ?? b.is) : b.tur === 'satis-taslagi' ? (teklifNolari.get(b.is) ?? b.is) : TEKLIF_ETIKETI,
    })),
  };
}
export const TEKLIF_ETIKETI = 'Bu teklif';

const enGecAn = (anlar: readonly (string | null)[]): string | null =>
  anlar.reduce<string | null>((a, x) => (x === null || (a !== null && Date.parse(a) >= Date.parse(x)) ? a : x), null);

const hammaddeler = (l: readonly { kod?: string; birim?: string }[]): { kod: string; birim: string | null }[] => {
  const g = new Map<string, string | null>();
  for (const m of l) if (typeof m.kod === 'string' && m.kod !== '' && !g.has(m.kod)) g.set(m.kod, m.birim ?? null);
  return [...g].map(([kod, birim]) => ({ kod, birim }));
};

// Motor sonucunu teklifin satırlarına çevirir: kalem sırası denemeye verilen sırayla aynıdır. Kayan siparişin termini motorda
// tesis anıdır; gün olarak ilk on karakteri alınır, gecikme anla karşılaştırılır.
export function motorSonucu(satirIdleri: readonly number[], r: MotorSonucu, teklifNolari: ReadonlyMap<string, string> = new Map()): DenemeSonucu {
  return {
    planSurumu: null,
    plan: planSeridi(r.plan, teklifNolari),
    kalemler: r.kalemler.flatMap((k, i) => {
      const satirId = satirIdleri[i];
      if (satirId === undefined) return [];
      return [{
        satirId, yerlesti: k.tamam, bitis: k.bitis, planTermini: k.planTermini, malzemeTl: k.malzemeTl,
        malzemeGelisi: enGecAn(k.malzeme.map((m) => m.gelis)),
        satinalma: k.satinalma.map((a) => ({ kod: a.kod, miktar: a.miktar, birim: a.birim, gelis: a.gelis })),
        islemler: k.islemler.map((o) => ({
          opId: o.adim, tezgah: o.makineId, fason: o.fason, baslangic: o.baslangic, bitis: o.bitis, ayarSaat: o.ayarSaat, islemeSaat: o.islemeSaat, tl: o.tl,
        })),
        eksikVeri: k.eksik, fasonNotu: k.fasonNotu ?? [],
        hammaddeler: hammaddeler(k.malzeme),
      }];
    }),
    kayanlar: r.kayan.map((x) => ({
      siparis: x.emirNo ?? x.siparis, once: x.once, sonra: x.sonra, termin: x.termin === null ? null : x.termin.slice(0, 10),
      gecikir: x.termin !== null && Date.parse(x.sonra) > Date.parse(x.termin),
    })),
  };
}

// 49: yer tutan satış taslakları motora kilitli iş olarak gider: kalem başına termin ve adım başına makine ile başlangıç.
// Satış taslağı yalnız termin çıkınca yazılır (TERMIN_CIKMADI); termini yoksa motora verilecek kalem termini de yoktur, gönderilmez.
export function motorTaslaklari(t: readonly {
  taslakId: number; gecerlilik: string; termin: string | null;
  kalemler: readonly { satirId: number; malzemeNo: number | null; adet: string }[];
  kilitler: readonly { satirId: number; opId: string; tezgah: string; baslangic: string }[];
}[]): MotorGirdisi['taslaklar'] {
  return t.flatMap((x) => {
    const termin = x.termin;
    if (termin === null) return [];
    return [{
      id: String(x.taslakId), gecerlilik: x.gecerlilik,
      kalemler: x.kalemler.flatMap((k) => (k.malzemeNo === null ? [] : [{
        malzemeNo: k.malzemeNo, adet: Number(k.adet), termin,
        yerlesim: Object.fromEntries(x.kilitler.filter((y) => y.satirId === k.satirId).map((y) => [y.opId, { makineId: y.tezgah, baslangic: y.baslangic }])),
      }])),
    }];
  });
}

// TKL-17 (49): yer tutan satış taslağı yalnız istenen termin, yerleşim (3301) ya da başlangıç günü (3326) değişince yeniden yerleşir; geçerliliği geçmişse yeri
// kalkmıştır. Yerleşimi yazılmamış eski taslak istenen terminden çıkar (boş: arkaya, dolu: geriye); böylece yeniden dizilmez.
export function yenidenYerlesirMi(
  mevcut: { istenenTermin: string | null; yerlesim: TerminYerlesimi | null; baslangic?: string | null; gecerli: boolean } | null, istenenTermin: string | null,
  yerlesim: TerminYerlesimi, baslangic: string | null = null,
): boolean {
  return mevcut === null || !mevcut.gecerli || mevcut.istenenTermin !== istenenTermin || terminYerlesimi(mevcut.istenenTermin, mevcut.yerlesim) !== yerlesim
    || (mevcut.baslangic ?? null) !== baslangic;
}

// Takvimde siparişin durum adı ve kapanmışlığı (891); iptal takvime gelmez.
export const TAKVIM_SIPARIS_DURUMU: Readonly<Record<Exclude<SiparisDurumu, 'iptal'>, { ad: string; bitti: boolean }>> = {
  taslak: { ad: 'Taslak', bitti: false },
  onayli: { ad: 'Onaylı', bitti: false },
  kapandi: { ad: 'Kapandı', bitti: true },
};

// ---- Teklif formu (3245 d) ----
export const SABLON_YOK = 'Teklif formu şablonu bulunamadı.';
export const SABLON_ADI_KULLANILIYOR = 'Bu adla başka bir şablon var; başka ad verin.';
export const KURUM_SATIRI_YOK = 'Teklif formu firma bilgisi kurulumda açılmamış; güncellemeyi tamamlayın.';
const BOS_KURUM: TeklifFormuKurumu = { unvan: '', adres: '', telefon: '', eposta: '', vergi: '' };

// Saklanan içerik sözleşmeye uymuyorsa (elle bozulmuş satır) form boş alanlarla çizilir; düzenleyip kaydetmek onarır.
export function kurumIcerigi(ham: unknown): TeklifFormuKurumu {
  const s = teklifFormuKurumSemasi.safeParse(ham);
  return s.success ? s.data : BOS_KURUM;
}
const BOS_ICERIK: TeklifFormuIcerigi = { baslik: 'TEKLİF FORMU', giris: '', sartlar: [], imza1: '', imza2: '', alt: '' };
// Kabul edilen, reddedilen ya da siparişe dönen teklifin basılı metni müşterinin gördüğüdür; sonradan değişmez (değişiklik yeni teklifle).
export const FORM_METNI_KAPALI = 'Kabul edilmiş, reddedilmiş ya da siparişe dönmüş teklifin form metni değişmez.';
export function formMetniReddi(durum: TeklifDurumu): string | null {
  return durum === 'kabul' || durum === 'red' || durum === 'siparis' ? FORM_METNI_KAPALI : null;
}
// Saklanan teklif form metni şemaya uymazsa yok sayılır, şablon basılır.
export function formMetni(ham: unknown): TeklifFormuMetni | null {
  const s = teklifFormuMetniSemasi.safeParse(ham);
  return s.success ? s.data : null;
}
export function sablonIcerigi(ham: unknown): TeklifFormuIcerigi {
  const s = teklifFormuIcerikSemasi.safeParse(ham);
  return s.success ? s.data : BOS_ICERIK;
}
// Kopyanın içeriği kaynağınkidir; kopya varsayılan olmaz.
// Kopya kaynağın türünde kalır: sipariş şablonunun kopyası sipariş formunda seçilir.
export function sablonKopyasi(
  kaynak: { dil: TeklifFormuDili; tur: FormTuru; icerik: unknown }, ad: string,
): { ad: string; dil: TeklifFormuDili; tur: FormTuru; icerik: TeklifFormuIcerigi } {
  return { ad, dil: kaynak.dil, tur: kaynak.tur, icerik: sablonIcerigi(kaynak.icerik) };
}

// 4516 a (M2): iptal edilen siparişin formu salt okunur basılır; kapanan sipariş için müşteriye yeniden form verilebilir.
export const SIPARIS_FORM_METNI_KAPALI = 'İptal edilmiş siparişin form metni değişmez.';
export function siparisFormMetniReddi(durum: SiparisDurumu): string | null {
  return durum === 'iptal' ? SIPARIS_FORM_METNI_KAPALI : null;
}

// Firma kartının adresi forma tek metin olarak basılır: sokak, sonra posta kodu ve ilçe / il. Boş parça atlanır; hiçbiri yoksa null.
export function firmaAdresi(f: { adres: string | null; postaKodu: string | null; ilce: string | null; il: string | null }): string | null {
  const dolu = (x: string | null): x is string => x !== null && x.trim() !== '';
  const yer = [f.ilce, f.il].filter(dolu).join(' / ');
  const satir2 = [f.postaKodu, yer].filter(dolu).join(' ');
  const metin = [f.adres, satir2].filter(dolu).join('\n');
  return metin === '' ? null : metin;
}

// İskonto tutarı ve genel toplam sunucudaki iki ondalıklı tutarlardan kuruş üzerinden çıkar; kayan nokta kullanılmaz.
const kurus = (t: string): bigint => {
  const [tam = '0', ondalik = ''] = t.split('.');
  return BigInt(tam) * 100n + BigInt((ondalik + '00').slice(0, 2));
};
const metin = (k: bigint): string => {
  const isaret = k < 0n ? '-' : '';
  const m = k < 0n ? -k : k;
  return `${isaret}${String(m / 100n)}.${String(m % 100n).padStart(2, '0')}`;
};
export function formToplamlari(araToplam: string, kdvHaric: string, kdvTutari: string, kdvOrani: string) {
  return {
    araToplam, kdvHaric, kdvTutari, kdvOrani,
    iskontoTutari: metin(kurus(araToplam) - kurus(kdvHaric)),
    genelToplam: metin(kurus(kdvHaric) + kurus(kdvTutari)),
  };
}

// ---- Satış RFQ (3829) ----
export const RFQ_YOK = 'RFQ bulunamadı.';
export const RFQ_KALEMI_YOK = "Kalem bu RFQ'da yok; sayfayı yenileyin.";
export const RFQ_DUZENLENMEZ: Readonly<Record<RfqDuzenlemeAlani, string>> = {
  rfq: 'Teklife dönmüş ya da iptal edilmiş RFQ düzenlenmez.',
  'on-teknik': 'Ön teknik değerlendirme RFQ değerlendirmeye gönderildikten sonra yazılır; teklife dönmüş ya da iptal edilmiş RFQ\'da yazılmaz.',
  'go-no-go': 'GO / NO-GO kriterleri değerlendirme bittikten sonra yazılır; teklife dönmüş ya da iptal edilmiş RFQ\'da yazılmaz.',
};
export const RFQ_MUSTERI_DEGISMEZ = 'RFQ açıldıktan sonra müşterisi değişmez; yanlışsa iptal edip yeniden açın.';
export const RFQ_IPTAL_EDILEMEZ = 'Bu RFQ iptal edilemez: teklife dönmüş, iptal edilmiş ya da NO-GO verilmiş.';

// 4001-8 a: aşama geçse de düzenlenir (RFQ_DUZENLEME_DURUMLARI). Teklife dönmüş, NO-GO verilmiş ya da iptal edilmiş RFQ iptal edilmez
// (müşteri vazgeçti, öbür aşamalarda olabilir).
export function rfqDuzenlemeReddi(durum: RfqDurumu, alan: RfqDuzenlemeAlani = 'rfq'): string | null {
  return RFQ_DUZENLEME_DURUMLARI[alan].includes(durum) ? null : RFQ_DUZENLENMEZ[alan];
}
// 3829 dilim 2b: belge klasörü müşterinin altında açılır ve taşınmaz (Ortak Dosyalar UYUM-BORCU 10); müşteri ilk kayıtta sabitlenir.
export function rfqMusteriReddi(mevcutFirmaId: number, yeniFirmaId: number): string | null {
  return mevcutFirmaId === yeniFirmaId ? null : RFQ_MUSTERI_DEGISMEZ;
}
export function rfqIptalReddi(durum: RfqDurumu): string | null {
  return durum === 'teklife-dondu' || durum === 'no-go' || durum === 'iptal' ? RFQ_IPTAL_EDILEMEZ : null;
}

// ---- Satış RFQ dilim 3: durum geçişleri, değerlendirme bütünlüğü, GO / NO-GO (3829 KURGU 2, 4, 5) ----
export type RfqGecisi = 'gonder' | 'bitir' | 'beklet' | 'devam' | 'karar' | 'yeniden' | 'teklif';

// Her geçişin başladığı durumlar; sorgu da aynı koşulu yazar (arada değişen RFQ satır döndürmez).
export const RFQ_GECIS_KAYNAKLARI: Readonly<Record<RfqGecisi, readonly RfqDurumu[]>> = {
  gonder: ['taslak'],
  bitir: ['degerlendirmede'],
  beklet: ['degerlendirmede', 'karar-bekliyor'],
  devam: ['beklemede'],
  karar: ['karar-bekliyor'],
  yeniden: ['no-go'],
  teklif: ['go'],
};

const RFQ_GECIS_ILETILERI: Readonly<Record<RfqGecisi, string>> = {
  gonder: 'Yalnız taslak RFQ değerlendirmeye gönderilir.',
  bitir: 'Değerlendirme yalnız RFQ değerlendirmedeyken bitirilir.',
  beklet: 'RFQ yalnız değerlendirmede ya da kararda bekletilir.',
  devam: 'Yalnız bekleyen RFQ devam ettirilir.',
  karar: 'GO / NO-GO yalnız karar bekleyen RFQ\'ya verilir.',
  yeniden: 'Yalnız NO-GO verilmiş RFQ yeniden değerlendirilir.',
  teklif: 'Teklif yalnız GO verilmiş RFQ\'dan hazırlanır.',
};

export function rfqGecisReddi(gecis: RfqGecisi, durum: RfqDurumu): string | null {
  return RFQ_GECIS_KAYNAKLARI[gecis].includes(durum) ? null : RFQ_GECIS_ILETILERI[gecis];
}

export const RFQ_BASLIK_ADLARI: Readonly<Record<DegerlendirmeBasligi, string>> = {
  geometri: 'Geometri ve tolerans', tezgah: 'Tezgah ve kapasite', malzeme: 'Malzeme ve temin', fason: 'Fason ve özel işlem',
  kalite: 'Kalite isterleri', takim: 'Takım ve aparat',
};

export interface RfqDegerlendirmeDurumu {
  basliklar: Readonly<Record<DegerlendirmeBasligi, { durum: BaslikDurumu | null; not: string | null }>> | null;
  oneri: string | null;
  kalemler: readonly { sira: number; yapilabilirlik: string | null; not: string | null }[];
}

// Bitirmek için: altı başlığın hepsi işaretli, Risk ve Engel notlu; her kalemin yapılabilirliği seçili, şartlı ve yapılamaz notlu;
// öneri seçili. Süreler ve açık sorular isteğe bağlıdır (tahmin her RFQ'da çıkmaz). Eksikler alan alan döner, boşsa bitirilir.
export function rfqDegerlendirmeEksikleri(d: RfqDegerlendirmeDurumu): { alan: string; ileti: string }[] {
  const eksik: { alan: string; ileti: string }[] = [];
  for (const b of DEGERLENDIRME_BASLIKLARI) {
    const x = d.basliklar?.[b];
    if (x?.durum == null) eksik.push({ alan: `basliklar.${b}.durum`, ileti: `${RFQ_BASLIK_ADLARI[b]}: Uygun, Risk ya da Engel seçin.` });
    else if (x.durum !== 'uygun' && x.not === null) eksik.push({ alan: `basliklar.${b}.not`, ileti: `${RFQ_BASLIK_ADLARI[b]}: risk ve engel not ister.` });
  }
  d.kalemler.forEach((k, i) => {
    if (k.yapilabilirlik === null) eksik.push({ alan: `kalemler.${i}.yapilabilirlik`, ileti: `Kalem ${k.sira}: yapılabilirlik seçin.` });
    else if (k.yapilabilirlik !== 'yapilabilir' && k.not === null) eksik.push({ alan: `kalemler.${i}.not`, ileti: `Kalem ${k.sira}: şartlı ve yapılamaz not ister.` });
  });
  if (d.oneri === null) eksik.push({ alan: 'oneri', ileti: 'Öneri seçin (GO, şartlı ya da NO-GO).' });
  return eksik;
}

export const rfqEngelVarMi = (basliklar: RfqDegerlendirmeDurumu['basliklar']): boolean =>
  basliklar !== null && DEGERLENDIRME_BASLIKLARI.some((b) => basliklar[b].durum === 'engel');

// KURGU 5: NO-GO'da neden zorunlu, "diğer" açıklama ister; neden yalnız NO-GO'dadır. Engel varken GO verilebilir, gerekçe zorunlu.
export function rfqKararReddi(k: { karar: 'go' | 'no-go'; neden: NoGoNedeni | null; aciklama: string | null }, engelVar: boolean): { alan: string; ileti: string } | null {
  if (k.karar === 'no-go' && k.neden === null) return { alan: 'neden', ileti: 'NO-GO nedeni seçin.' };
  if (k.karar === 'go' && k.neden !== null) return { alan: 'neden', ileti: 'Neden yalnız NO-GO kararında seçilir.' };
  if (k.neden === 'diger' && k.aciklama === null) return { alan: 'aciklama', ileti: '"Diğer" nedeninde açıklama zorunlu.' };
  if (k.karar === 'go' && engelVar && k.aciklama === null) return { alan: 'aciklama', ileti: 'Değerlendirmede engel var: GO için gerekçe yazın.' };
  return null;
}

// 3829 dilim 4a (KURGU 6): RFQ açıklaması ve değerlendirmenin açık soruları teklifin açıklamasına taslak olarak geçer; satış teklifte
// düzeltir. Teklif açıklaması en çok TEKLIF_ACIKLAMA_EN_COK karakterdir: sığmayan kısım kesilir, kesildiği "…" ile belli olur.
export const TEKLIF_ACIKLAMA_EN_COK = 1000;
export const ACIK_SORULAR_BASLIGI = 'Müşteriye açık sorular:';
export function rfqTeklifAciklamasi(aciklama: string | null, acikSorular: string | null): string | null {
  const sorular = acikSorular?.trim() ? `${ACIK_SORULAR_BASLIGI}\n${acikSorular.trim()}` : null;
  const metin = [aciklama?.trim() || null, sorular].filter((m): m is string => m !== null).join('\n\n');
  if (metin === '') return null;
  if (metin.length <= TEKLIF_ACIKLAMA_EN_COK) return metin;
  return `${metin.slice(0, TEKLIF_ACIKLAMA_EN_COK - 1).trimEnd()}…`;
}

// ---- Dilim 4b: belgeler (KURGU 8) ----
export const RFQ_BELGESI_YOK = "Dosya bu RFQ'nun klasöründe yok ya da görmüyorsunuz.";

export const rfqBelgeEtiketReddi = (durum: RfqDurumu): string | null =>
  (durum === 'iptal' ? "İptal edilmiş RFQ'nun belgesi etiketlenmez." : null);

// Son teklif sürümünün kaydına göre belgenin durumu. Sürüm verilmemişse karşılaştırılacak bir şey yoktur (null).
export function rfqBelgeDurumu(teklifteki: number | null, guncel: number, surumVar: boolean): RfqBelgeDurumu | null {
  if (!surumVar) return null;
  if (teklifteki === null) return 'yeni';
  return guncel > teklifteki ? 'degisti' : 'ayni';
}

// Aynı kalem iki kez gelirse sonuncusu yazılırdı; istek reddedilir.
export function rfqKalemTekrari(ids: readonly number[]): number | null {
  const gorulen = new Set<number>();
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i] as number;
    if (gorulen.has(id)) return i;
    gorulen.add(id);
  }
  return null;
}

// ---- 3902: RFQ form şablonları ve doldurulan formlar ----
export const RFQ_FORM_ADLARI: Readonly<Record<RfqFormTuru, string>> = { rfq: 'RFQ gereksinimleri', 'on-teknik': 'Ön teknik kontrol listesi', 'go-no-go': 'GO/NO-GO kriterleri' };
export const RFQ_FORM_SABLONU_YOK = 'Form şablonu bulunamadı.';
type Ret = { alan: string; ileti: string } | null;

// Bölümler türün sabit listesidir (madde 4 a); soru tipi türe uyar; seçim 2-12 seçenek, puan ağırlık ister; anahtar formda tekildir.
export function rfqFormSablonReddi(tur: RfqFormTuru, icerik: FormSablonIcerigi): Ret {
  const beklenen = RFQ_FORM_BOLUMLERI[tur];
  if (icerik.bolumler.length !== beklenen.length || icerik.bolumler.some((b, i) => b.anahtar !== beklenen[i])) {
    return { alan: 'icerik.bolumler', ileti: 'Bölümler değiştirilemez; yalnız sorular düzenlenir.' };
  }
  const gorulen = new Set<string>();
  for (const [i, b] of icerik.bolumler.entries()) {
    for (const [j, q] of b.sorular.entries()) {
      const alan = `icerik.bolumler.${i}.sorular.${j}`;
      if (gorulen.has(q.anahtar)) return { alan: `${alan}.anahtar`, ileti: `"${q.anahtar}" anahtarı formda iki kez var.` };
      gorulen.add(q.anahtar);
      if (!RFQ_FORM_TIPLERI[tur].includes(q.tip)) return { alan: `${alan}.tip`, ileti: 'Bu formda bu soru tipi kullanılmaz.' };
      if (q.tip === 'secim' && q.secenekler.length < 2) return { alan: `${alan}.secenekler`, ileti: 'Seçimli soru en az iki seçenek ister.' };
      if (q.tip !== 'secim' && q.secenekler.length > 0) return { alan: `${alan}.secenekler`, ileti: 'Seçenek yalnız seçimli soruda olur.' };
      if (q.tip === 'puan' && q.agirlik === null) return { alan: `${alan}.agirlik`, ileti: 'Kriter ağırlık ister (1-10).' };
      if (q.tip !== 'puan' && q.agirlik !== null) return { alan: `${alan}.agirlik`, ileti: 'Ağırlık yalnız GO/NO-GO kriterinde olur.' };
    }
  }
  if (tur === 'go-no-go' && icerik.esik === null) return { alan: 'icerik.esik', ileti: 'GO/NO-GO eşiği zorunlu.' };
  if (tur !== 'go-no-go' && icerik.esik !== null) return { alan: 'icerik.esik', ileti: 'Eşik yalnız GO/NO-GO formunda olur.' };
  return null;
}

const sorular = (icerik: FormSablonIcerigi): FormSorusu[] => icerik.bolumler.flatMap((b) => b.sorular);

function degerReddi(q: FormSorusu, deger: string): string | null {
  if (q.tip === 'evet-hayir') return deger === 'evet' || deger === 'hayir' ? null : 'Evet ya da Hayır seçin.';
  if (q.tip === 'secim') return q.secenekler.includes(deger) ? null : 'Listedeki seçeneklerden birini seçin.';
  if (q.tip === 'durum') return (SORU_DURUMLARI as readonly string[]).includes(deger) ? null : 'Uygun, Risk, Engel ya da Uygulanmaz seçin.';
  if (q.tip === 'puan') return /^[1-5]$/.test(deger) ? null : 'Puan 1 ile 5 arasında.';
  return null;
}

// Cevap şablondaki sorulara verilir; boş cevap kaydedilir (form parça parça doldurulur), dolu cevap tipine uyar.
export function rfqFormCevapReddi(icerik: FormSablonIcerigi, cevaplar: Readonly<Record<string, FormCevabi>>): Ret {
  const sorulari = new Map(sorular(icerik).map((q) => [q.anahtar, q]));
  for (const [anahtar, c] of Object.entries(cevaplar)) {
    const q = sorulari.get(anahtar);
    if (q === undefined) return { alan: `cevaplar.${anahtar}`, ileti: 'Bu soru formda yok; sayfayı yenileyin.' };
    const ret = c.deger === null ? null : degerReddi(q, c.deger);
    if (ret !== null) return { alan: `cevaplar.${anahtar}.deger`, ileti: `${q.metin}: ${ret}` };
  }
  return null;
}

// Ağırlıklı ortalama (Σ ağırlık × puan / Σ ağırlık) yalnız puanlanan kriterlerden; hiç puan yoksa null. Öneri eşiğe göredir ve
// bağlamaz (madde 5 a). Puan iki ondalığa yuvarlanır.
export function rfqAgirlikliPuan(icerik: FormSablonIcerigi, cevaplar: Readonly<Record<string, { deger: string | null }>>): { puan: string | null; oneri: 'go' | 'no-go' | null } {
  let toplam = 0;
  let agirlik = 0;
  for (const q of sorular(icerik)) {
    const p = cevaplar[q.anahtar]?.deger;
    if (q.tip !== 'puan' || q.agirlik === null || p == null || !/^[1-5]$/.test(p)) continue;
    toplam += q.agirlik * Number(p);
    agirlik += q.agirlik;
  }
  if (agirlik === 0) return { puan: null, oneri: null };
  const puan = Math.round((toplam / agirlik) * 100) / 100;
  return { puan: puan.toFixed(2), oneri: icerik.esik === null ? null : puan >= Number(icerik.esik) ? 'go' : 'no-go' };
}


// ---- 4064 (4057 a): RFQ maddeleri ----
// Anahtar formun sorusunu, ön teknik başlığını ya da kalemin yapılabilirliğini gösterir. Yazma yetkisi uçtakiyle aynıdır: RFQ formu
// rfq-yaz, ön teknik (form, başlık, kalem) rfq-degerlendir, GO / NO-GO rfq-karar.
export type RfqMaddeYeri =
  | { tur: 'form'; form: RfqFormTuru; soru: string }
  | { tur: 'baslik'; baslik: DegerlendirmeBasligi }
  | { tur: 'kalem'; kalemId: number };
export const RFQ_MADDE_TANINMADI = 'RFQ maddesi tanınmadı; gündemi yenileyin.';
export const RFQ_MADDESI_YOK = "Bu madde RFQ'da ya da formun güncel şablonunda yok; gündemi yenileyin.";

export function rfqMaddeYeri(anahtar: string): RfqMaddeYeri | null {
  if (!RFQ_MADDE_ANAHTARI_KALIBI.test(anahtar)) return null;
  const ayrac = anahtar.indexOf(':');
  const on = anahtar.slice(0, ayrac);
  const son = anahtar.slice(ayrac + 1);
  if (on === 'baslik') return { tur: 'baslik', baslik: son as DegerlendirmeBasligi };
  if (on === 'kalem') {
    const kalemId = Number(son);
    return Number.isSafeInteger(kalemId) && kalemId <= 2147483647 ? { tur: 'kalem', kalemId } : null;
  }
  return { tur: 'form', form: on as RfqFormTuru, soru: son };
}

export const rfqMaddeAlani = (y: RfqMaddeYeri): RfqDuzenlemeAlani => (y.tur === 'form' ? y.form : 'on-teknik');
const RFQ_MADDE_ISLEMLERI: Readonly<Record<RfqDuzenlemeAlani, Islem>> = {
  rfq: 'siparisler.rfq-yaz', 'on-teknik': 'siparisler.rfq-degerlendir', 'go-no-go': 'siparisler.rfq-karar',
};
export const rfqMaddeIslemi = (y: RfqMaddeYeri): Islem => RFQ_MADDE_ISLEMLERI[rfqMaddeAlani(y)];

// Seçenek adları ekrandakiyle aynıdır (rfq-gorunum.ts SORU_DURUMU, PUAN_OLCEGI ve kalem yapılabilirliği).
export const RFQ_DURUM_SECENEKLERI = [
  { deger: 'uygun', ad: 'Uygun' }, { deger: 'risk', ad: 'Risk' }, { deger: 'engel', ad: 'Engel' }, { deger: 'yok', ad: 'Uygulanmaz' },
] as const;
export const RFQ_BASLIK_SECENEKLERI = RFQ_DURUM_SECENEKLERI.filter((s) => s.deger !== 'yok');
export const RFQ_KALEM_SECENEKLERI = [
  { deger: 'yapilabilir', ad: 'Yapılabilir' }, { deger: 'sartli', ad: 'Şartlı' }, { deger: 'yapilamaz', ad: 'Yapılamaz' },
] as const;
export const RFQ_EVET_HAYIR_SECENEKLERI = [{ deger: 'evet', ad: 'Evet' }, { deger: 'hayir', ad: 'Hayır' }] as const;
export const RFQ_PUAN_SECENEKLERI = [
  { deger: '1', ad: 'Çok zayıf' }, { deger: '2', ad: 'Zayıf' }, { deger: '3', ad: 'Orta' }, { deger: '4', ad: 'İyi' }, { deger: '5', ad: 'Çok iyi' },
] as const;

export function rfqSoruSecenekleri(q: FormSorusu): { deger: string; ad: string }[] {
  if (q.tip === 'evet-hayir') return [...RFQ_EVET_HAYIR_SECENEKLERI];
  if (q.tip === 'durum') return [...RFQ_DURUM_SECENEKLERI];
  if (q.tip === 'puan') return [...RFQ_PUAN_SECENEKLERI];
  if (q.tip === 'secim') return q.secenekler.map((s) => ({ deger: s, ad: s }));
  return [];
}

export function rfqSoruBul(icerik: FormSablonIcerigi, anahtar: string): { soru: FormSorusu; bolum: string } | null {
  for (const b of icerik.bolumler) {
    const soru = b.sorular.find((q) => q.anahtar === anahtar);
    if (soru !== undefined) return { soru, bolum: b.anahtar };
  }
  return null;
}

// Başlık ve kalem değeri boş bırakılabilir (değerlendirme parça parça dolar); dolu değer listedekilerden biridir.
export function rfqMaddeDegerReddi(y: RfqMaddeYeri, deger: string | null): string | null {
  if (deger === null || y.tur === 'form') return null;
  const liste: readonly { deger: string }[] = y.tur === 'baslik' ? RFQ_BASLIK_SECENEKLERI : RFQ_KALEM_SECENEKLERI;
  if (liste.some((s) => s.deger === deger)) return null;
  return y.tur === 'baslik' ? 'Uygun, Risk ya da Engel seçin.' : 'Yapılabilir, Şartlı ya da Yapılamaz seçin.';
}


// ---- 3996 a: sipariş birimi ----
// Kalem tanımlı sipariş biriminde girilirse (örnek 5 "Set (10)") miktar ve fiyat kartın birimine çevrilir: 5 x 10 = 50 adet,
// 1250 / 10 = 125 birim fiyat. Stok, emir, sevk ve Logo kartın birimini okur; girilen hal ve katsayı kalemde ayrıca kalır.
// Hesap tam sayıda (miktar binde, fiyat on binde, katsayı milyonda bir) yapılır; kayan nokta yuvarlaması saklanmaz.
export const SIPARIS_BIRIMI_YOK = 'Sipariş birimi bulunamadı ya da pasif; listeden bir birim seçin.';
export const siparisBirimiKartUyusmaz = (ad: string, temel: string, kart: string | null): string =>
  `"${ad}" ${temel} birimli kartlar içindir; bu kartın birimi ${kart ?? 'tanımsız'}.`;
export const BIRIM_MIKTARI_ONDALIK = 'Sipariş birimindeki miktar kartın biriminde en çok üç ondalığa çevrilebilmeli.';
export const BIRIM_MIKTARI_BUYUK = 'Kartın birimindeki miktar çok büyük.';
export const KATSAYI_DEGISMEZ = 'Kalemde kullanılmış birimin katsayısı ve temel birimi değişmez; birimi pasife alıp yenisini açın.';
export const SIPARIS_BIRIMI_ADI_VAR = 'Bu adda bir sipariş birimi var.';
export const TEMEL_BIRIM_YOK = 'Temel birim malzeme birim listesinde yok ya da kapalı.';

const olcekli = (m: string, hane: number): bigint => {
  const [tam = '0', kesir = ''] = m.trim().split('.');
  return BigInt(tam) * 10n ** BigInt(hane) + BigInt((kesir + '0'.repeat(hane)).slice(0, hane));
};
const olcekMetni = (b: bigint, hane: number): string => {
  const bolen = 10n ** BigInt(hane);
  const kesir = (b % bolen).toString().padStart(hane, '0').replace(/0+$/, '');
  return kesir === '' ? `${b / bolen}` : `${b / bolen}.${kesir}`;
};
// numeric(14,3) üst sınırı.
const MIKTAR_UST = 10n ** 14n;

export interface SiparisBirimiTanimi { id: number; ad: string; katsayi: string; temelBirim: string; aktif: boolean }

// Kalemin seçtiği birim: tanım yoksa ya da pasifse (kalemde zaten kayıtlı değilse) red; temel birim kartın biriminden farklıysa red.
export function siparisBirimiReddi(birim: SiparisBirimiTanimi | undefined, kartBirimi: string | null, kayitli: boolean): string | null {
  if (birim === undefined || (!birim.aktif && !kayitli)) return SIPARIS_BIRIMI_YOK;
  const kucuk = (b: string | null) => b?.trim().toLocaleLowerCase('tr') ?? null;
  return kucuk(birim.temelBirim) === kucuk(kartBirimi) ? null : siparisBirimiKartUyusmaz(birim.ad, birim.temelBirim, kartBirimi);
}

// Girilen miktar ve fiyattan kartın birimindeki miktar ve fiyat. Fiyat dört ondalığa yarım yukarı yuvarlanır (örnek 1250 / 12 = 104.1667).
export function siparisBirimiCevir(
  miktar: string, birimFiyat: string | null, katsayi: string,
): { miktar: string; birimFiyat: string | null } | { ret: string; alan: 'miktar' | 'birimFiyat' } {
  const k = olcekli(katsayi, 6);
  const carpim = olcekli(miktar, 3) * k;
  if (carpim % 1_000_000n !== 0n) return { ret: BIRIM_MIKTARI_ONDALIK, alan: 'miktar' };
  const temel = carpim / 1_000_000n;
  if (temel >= MIKTAR_UST) return { ret: BIRIM_MIKTARI_BUYUK, alan: 'miktar' };
  const fiyat = birimFiyat === null ? null : olcekMetni((olcekli(birimFiyat, 4) * 1_000_000n * 2n + k) / (2n * k), 4);
  if (birimFiyat !== null && fiyat !== null) {
    const sapma = birimTutarSapmasi(olcekMetni(temel, 3), fiyat, miktar, birimFiyat);
    if (sapma !== null) return { ret: birimFiyatiBolunmez(katsayi, sapma.girilen, sapma.yazilan), alan: 'birimFiyat' };
  }
  return { miktar: olcekMetni(temel, 3), birimFiyat: fiyat };
}

// Kalem tutarı, ara toplam, Logo ve fatura kartın birimindeki miktar x fiyattan hesaplanır (iki ondalık). Dört ondalığa yuvarlanan
// temel fiyat büyük miktarda kuruş saptırır (1000 Set (12) x 1250: 12000 x 104.1667 = 1250000.40); tutar girilenle aynı değilse
// sapma döner. Ondalık yuvarlama yarım yukarı (PostgreSQL round ile aynı, pozitif değerler).
const tutar2 = (miktar: string, fiyat: string): bigint => (olcekli(miktar, 3) * olcekli(fiyat, 4) * 2n + 100_000n) / 200_000n;
export function birimTutarSapmasi(
  temelMiktar: string, temelFiyat: string, birimMiktari: string, birimFiyati: string,
): { girilen: string; yazilan: string } | null {
  const girilen = tutar2(birimMiktari, birimFiyati);
  const yazilan = tutar2(temelMiktar, temelFiyat);
  return girilen === yazilan ? null : { girilen: kurusMetni(girilen), yazilan: kurusMetni(yazilan) };
}
const kurusMetni = (b: bigint): string => `${b / 100n}.${(b % 100n).toString().padStart(2, '0')}`;
export const birimFiyatiBolunmez = (katsayi: string, girilen: string, yazilan: string): string =>
  `Birim fiyat katsayıya (${olcekMetni(olcekli(katsayi, 6), 6)}) tam bölünmüyor: kalem tutarı ${girilen} yerine ${yazilan} olur `
  + '(stok, Logo ve fatura kartın birimiyle hesaplar). Fiyatı değiştirin ya da kalemi kartın birimiyle girin.';
export const BIRIM_TUTARI_SAPAR = 'Bu miktarda kayıtlı birim fiyat kartın birimine tam bölünmediği için kalem tutarı sapar; '
  + 'fiyatı görebilen biri kalemi düzenlemeli.';

// Girilen fiyatı bilinmeyen kalemde (fiyatı görmeyen düzenledi, kayıtlı fiyat korundu) kartın birimindeki fiyattan geri hesap:
// 125 x 10 = 1250; yuvarlanmış temel fiyatta 104.1667 x 12 = 1250.0004 -> 1250 (iki ondalık).
export function siparisBirimiFiyati(birimFiyat: string, katsayi: string): string {
  const carpim = olcekli(birimFiyat, 4) * olcekli(katsayi, 6);
  return olcekMetni((carpim * 2n + 10n ** 8n) / (2n * 10n ** 8n), 2);
}

// 4341 D5: teklif sürümündeki fiyatın satış birimindeki hali (siparişe girilen fiyat). İskontosuzsa teklifte girilen fiyat aynen;
// iskontoluysa kalemin birimindeki iskontolu fiyat katsayıyla çarpılır. Kalem tutarı kalemin birimindekinden saparsa null: sipariş
// fiyatı kalemin biriminde taşır, satış birimindeki fiyat gösterilmez.
export function teklifSatisFiyati(
  f: { birimFiyat: string; iskontoluFiyat: string; birimFiyati: string | null }, temelMiktar: string, birim: { katsayi: string; miktar: string },
): string | null {
  const iskontosuz = f.birimFiyati !== null && olcekli(f.birimFiyat, 4) === olcekli(f.iskontoluFiyat, 4);
  const girilen = iskontosuz && f.birimFiyati !== null ? f.birimFiyati : siparisBirimiFiyati(f.iskontoluFiyat, birim.katsayi);
  return birimTutarSapmasi(temelMiktar, f.iskontoluFiyat, birim.miktar, girilen) === null ? girilen : null;
}

// Tanım değişikliği: kullanılmış birimde katsayı ve temel birim aynı kalır (sayı olarak karşılaştırılır: "10" = "10.000").
export function siparisBirimiDegisiklikReddi(
  mevcut: { katsayi: string; temelBirim: string }, yeni: { katsayi: string; temelBirim: string }, kalemSayisi: number,
): string | null {
  if (kalemSayisi === 0) return null;
  return olcekli(mevcut.katsayi, 6) === olcekli(yeni.katsayi, 6) && mevcut.temelBirim === yeni.temelBirim ? null : KATSAYI_DEGISMEZ;
}
export const REVIZYONDA_BIRIM_DEGISMEZ = 'Onaylı siparişte kalemin sipariş birimi değişmez.';
export const REVIZYONDA_YENI_KALEM_BIRIMSIZ = 'Onaylı siparişin yeni sürümünde eklenen kalem kartın birimiyle girilir.';

// 4324 D1 (Risk o1): teslim performansının ölçü birimi teslim takvimi satırıdır; takvimsiz kalemde kalemdir. Satıra bağlı depo çıkışı
// (emrin takvim satırı ya da sevk kaleminin satırı) o satıra yazılır; bağsız çıkış (stoktan, satırsız eski kalem, satırı silinmiş) günü
// sırasıyla termini en erken açık satırdan başlayarak dağıtılır (FIFO); bütün satırlar dolduysa artan en son satıra yazılır (fazla teslim).
export interface TeslimBirimi { takvimId: number | null; takvimSira: number | null; miktar: string; termin: string | null; teslimler: OtifTeslimi[] }
const OLCEK = 4;
export function teslimBirimleri(
  kalem: { miktar: string; termin: string | null; takvim: readonly { id: number; sira: number; adet: string; termin: string }[] },
  sevkler: readonly { takvimId: number | null; adet: string; gun: string }[],
): TeslimBirimi[] {
  if (kalem.takvim.length === 0) {
    return [{ takvimId: null, takvimSira: null, miktar: kalem.miktar, termin: kalem.termin, teslimler: sevkler.map((x) => ({ gun: x.gun, adet: x.adet })) }];
  }
  const birimler = [...kalem.takvim].sort((a, b) => a.termin.localeCompare(b.termin) || a.sira - b.sira)
    .map((t) => ({ t, kalan: olcekle(t.adet, OLCEK), teslimler: [] as OtifTeslimi[] }));
  const metin = (n: bigint): string => olcekliMetin(n, OLCEK).replace(/\.?0+$/, '');
  const bagsiz: { adet: bigint; gun: string }[] = [];
  for (const x of sevkler) {
    const b = x.takvimId === null ? undefined : birimler.find((y) => y.t.id === x.takvimId);
    if (b === undefined) { bagsiz.push({ adet: olcekle(x.adet, OLCEK), gun: x.gun }); continue; }
    b.teslimler.push({ gun: x.gun, adet: x.adet });
    b.kalan -= olcekle(x.adet, OLCEK);
  }
  for (const x of [...bagsiz].sort((a, b) => a.gun.localeCompare(b.gun))) {
    let kalan = x.adet;
    for (const b of birimler) {
      if (kalan <= 0n) break;
      if (b.kalan <= 0n) continue;
      const pay = kalan < b.kalan ? kalan : b.kalan;
      b.teslimler.push({ gun: x.gun, adet: metin(pay) });
      b.kalan -= pay;
      kalan -= pay;
    }
    if (kalan > 0n) birimler.at(-1)!.teslimler.push({ gun: x.gun, adet: metin(kalan) });
  }
  return birimler.map((b) => ({ takvimId: b.t.id, takvimSira: b.t.sira, miktar: b.t.adet, termin: b.t.termin, teslimler: b.teslimler }));
}


// 4324 D4: teslim performansı satırının anahtarı ('kalem:<satır>' ya da 'takvim:<takvim satırı>'); başka biçim null.
export function performansAnahtariCoz(anahtar: string): { tur: 'kalem' | 'takvim'; id: number } | null {
  const m = /^(kalem|takvim):([1-9]\d{0,9})$/.exec(anahtar);
  if (m === null) return null;
  const id = Number(m[2]);
  return id > 2_147_483_647 ? null : { tur: m[1] as 'kalem' | 'takvim', id };
}

// 4359: sipariş ve teklif ayrıntısını açan uçların yetkisi (uclar.ts GET /siparisler/:id, /siparisler/teklifler/:id; testle eşit tutulur).
export const SIPARIS_OKUMA_ISLEMLERI = ['siparisler.oku'] as const satisfies readonly Islem[];

// 4516: teklif e-postasının hazır CC'si: gönderenin şirket adresi (alan adı izinliyse) ve şablonun CC'si, büyük-küçük harf farkıyla tekrarsız.
export function teklifEpostasiCc(kendi: string | null | undefined, sablonCc: readonly string[], alanAdlari: readonly string[]): string[] {
  const a = (kendi ?? '').trim().toLowerCase();
  const izinli = /^[^\s@]+@[^\s@]+$/.test(a) && alanAdlari.includes(a.slice(a.indexOf('@') + 1));
  const gorulen = new Set<string>();
  return [...(izinli ? [a] : []), ...sablonCc].filter((x) => {
    const k = x.trim().toLowerCase();
    if (gorulen.has(k)) return false;
    gorulen.add(k);
    return true;
  });
}

// 4516: geçerlilik tarihi verilmemiş teklifte şablonun "{geçerlilik}" geçen cümlesi düşer; boş tarihli cümle müşteriye gitmez.
export function gecerliliksizMetin(metin: string): string {
  return metin.replace(/[^.!?\n]*\{geçerlilik\}[^.!?\n]*[.!?]?[ \t]*/g, '').replace(/[ \t]+\n/g, '\n');
}

// 4612 a (Risk 4): teklif ve sipariş kalemi yalnız aynı müşterinin açık, arşivde olmayan müşteri projesine bağlanır.
export const SATIS_PROJESI_YOK = 'Proje bulunamadı.';
export const SATIS_PROJESI_MUSTERI_DEGIL = 'Yalnız müşteri projesi seçilir.';
export const SATIS_PROJESI_BASKA_MUSTERI = 'Proje bu müşterinin değil.';
export const SATIS_PROJESI_KAPALI = 'Kapanmış ya da arşivdeki proje seçilemez.';
// 4612 a: emre bağlı sipariş kaleminin projesi değişmez (Durdur: emir ve maliyet o projede kalır, kalem başka projeye geçerse ayrışır).
export const BAGLI_KALEM_PROJESI = 'Üretim emrine bağlı kalemin projesi değişmez.';
export const EMIRLI_MUSTERI_DEGISMEZ = 'Üretim emrine bağlı kalemi olan siparişin müşterisi değişmez.';
export const SIPARISTEKI_TEKLIF_PROJESI = 'Siparişe dönmüş teklifin projesi siparişin kaleminden değişir.';
export function satisProjesiReddi(
  p: { firmaId: number | null; kategori: string; durum: string; arsiv: boolean } | null, firmaId: number,
): string | null {
  if (p === null) return SATIS_PROJESI_YOK;
  if (p.kategori !== 'PRJ') return SATIS_PROJESI_MUSTERI_DEGIL;
  if (p.firmaId !== firmaId) return SATIS_PROJESI_BASKA_MUSTERI;
  if (p.durum !== 'aktif' || p.arsiv) return SATIS_PROJESI_KAPALI;
  return null;
}
