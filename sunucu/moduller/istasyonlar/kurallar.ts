import type { Islem } from '#paylasilan/islemler.ts';
import type { Istasyon, KapasiteKaynagi, SablonIstasyonu, SablonMerkezi, SecimGrubu } from '#paylasilan/sozlesme/istasyonlar.ts';

// Makine durumunu bakımcı, vardiya sorumlusu ve müdür de değiştirir; tanımlar yöneticide kalır (karar 263 a). Uç ve dışa açık komut aynı kümeyi arar.
// Makineyi düzenleyen durumunu da değiştirir (bölmeden önce tanım yazımı durumu da açıyordu).
export const MAKINE_DURUMU_ISLEMLERI = ['istasyonlar.makine-yaz', 'istasyonlar.makine-durumu'] as const satisfies readonly Islem[];

// Excel ve şablon birden çok kayıt türünü birlikte yazar; her tür kendi eylemini ister (3165 a). Eksik ilk eylem döner, yoksa null.
const KAYIT_ISLEMI = {
  'is-merkezi': 'istasyonlar.is-merkezi-yaz', istasyon: 'istasyonlar.istasyon-yaz', makine: 'istasyonlar.makine-yaz',
} as const satisfies Record<string, Islem>;
export type TesisKayitTuru = keyof typeof KAYIT_ISLEMI;
export function eksikKayitIslemi(islemler: readonly string[], turler: readonly TesisKayitTuru[]): Islem | null {
  for (const tur of new Set(turler)) if (!islemler.includes(KAYIT_ISLEMI[tur])) return KAYIT_ISLEMI[tur];
  return null;
}

// Arıza bildirimi yalnız arızaya geçişte gider; arıza sürerken yazılan açıklama ya da yeniden "arıza" yinelemez.
export const arizayaGectiMi = (onceki: string | null, yeni: string): boolean => yeni === 'ariza' && onceki !== 'ariza';

export const KULLANIMDA_ILETISI = 'Kullanımdaki kayıt silinemez; pasife alın.';

// Silmeyi engelleyen yabancı anahtarın tablosu kullanıcının tanıdığı adla söylenir; ham tablo adı cevaba girmez.
// Veritabanı yalnız ilk engelleyen tabloyu bildirir, bu yüzden ileti "başka yerde de olabilir" der.
// Listede olmayan tablo (yeni göç) eski genel iletiye düşer.
const KULLANIM_YERI_ADLARI: Readonly<Record<string, string>> = {
  istasyon: 'İstasyonlar', makine: 'Makineler', istasyon_kisi: 'İstasyon kişi atamaları', makine_kisi: 'Makine kişi atamaları',
  kisi_is_merkezi: 'Kişi iş merkezi kısıtları', ekip: 'Ekipler', istasyonlar_operasyon_tipi: 'Operasyon tipleri (varsayılan istasyon)',
  uretim_emri: 'Üretim emirleri', uretim_kaydi: 'Üretim kayıtları', uretim_sayimi: 'Üretim sayımları', uretim_olayi: 'Üretim olayları',
  uretim_emirleri_is_emri: 'İş emirleri', uretim_emirleri_is_emri_adayi: 'İş emri adayları', uretim_emirleri_arsiv: 'Arşivlenmiş üretim emirleri',
  uretim_emirleri_katilim: 'Üretime katılım kayıtları', uretim_emirleri_makine_kullanimi: 'Makine kullanım kayıtları',
  uretim_emirleri_sira_disi_baslatma: 'Sıra dışı başlatmalar', uretim_emirleri_uretim_yeri_degisimi: 'Üretim yeri değişiklikleri',
  uretim_emirleri_hatali_kaydi: 'Hatalı üretim kayıtları', uretim_emirleri_elle_hareket: 'Elle üretim hareketleri',
  rota_adimi: 'Rota adımları', rota_aday_kaynagi: 'Rota aday kaynakları', rota_gerceklesen_sure: 'Gerçekleşen rota süreleri',
  proses_on_rota_operasyonu: 'Ön rota operasyonları', proses_on_rota_makinesi: 'Ön rota makineleri', proses_nc_programi: 'NC programları',
  plan_yerlesimi: 'Plan yerleşimi', plan_yerlesim_parcasi: 'Plan yerleşimi', plan_senaryo_yerlesimi: 'Plan senaryoları',
  plan_senaryo_yerlesim_parcasi: 'Plan senaryoları', plan_senaryo_ek_mesai: 'Plan senaryosu ek mesaileri',
  stok_konum: 'Stok konumları', stok_malzeme_istegi: 'Malzeme istekleri',
  vardiya_planli_durus: 'Planlı duruşlar', vardiya_fazla_mesai: 'Fazla mesailer', vardiya_matrisi: 'Vardiya matrisi',
  atolye_istasyon_yeri: 'Fabrika haritası', atolye_makine_yeri: 'Fabrika haritası', atolye_is_merkezi_yeri: 'Fabrika haritası',
  atolye_istasyon_alani: 'Fabrika haritası alanları',
  finans_istasyon_maliyet: 'İstasyon maliyetleri', finans_sabit_kiymet: 'Sabit kıymetler',
  arkon_kuyruk_sirasi: 'Terminal iş sırası', arkon_cihaz_bagi: 'Terminal cihaz bağları',
  cnc_kurulum_tezgah: 'CNC kurulum kayıtları', cnc_kurulum_model: 'CNC kurulum kayıtları', malzemeler_demirbas_teknik: 'Demirbaş teknik bilgileri',
  tezgah_makine_esleme: 'Tezgah eşlemeleri', tezgah_sayim_imleci: 'Tezgah sayım kayıtları', tezgah_sayim_yazimi: 'Tezgah sayım kayıtları',
  tezgah_oee_gecisi: 'Tezgah OEE kayıtları', ik_personel: 'Personel kartları', ik_pozisyon: 'Pozisyonlar',
};

export function kullanimdaIletisi(engelleyenTablo: string | null): string {
  const yer = engelleyenTablo === null ? undefined : KULLANIM_YERI_ADLARI[engelleyenTablo];
  return yer === undefined ? KULLANIMDA_ILETISI : `${KULLANIMDA_ILETISI} Kullanıldığı yer: ${yer} (başka yerlerde de olabilir).`;
}

// Aktif kayıt yalnız aktif üste bağlanır (istasyon iş merkezine, makine istasyona); toplu uçlar ve tek kayıt uçları aynı kuralı uygular.
// Üst yalnız kayıt yeni açılırken, başka üste geçerken ya da aktife dönerken denetlenir: pasif üstün altında önceden kalmış kayıt
// düzenlenebilir ve pasife alınabilir.
export interface UsteBagliKayit { ustId: number | null; aktif: boolean }
export function ustDenetlenirMi(onceki: UsteBagliKayit | null, yeni: UsteBagliKayit): boolean {
  if (!yeni.aktif || yeni.ustId === null) return false;
  return onceki === null || onceki.ustId !== yeni.ustId || !onceki.aktif;
}
export const PASIF_IS_MERKEZI = 'İş merkezi var olan, aktif bir kayıt olmalı; pasif iş merkezine istasyon bağlanmaz.';
export const PASIF_ISTASYON = 'İstasyon var olan, aktif bir kayıt olmalı; pasif istasyona makine bağlanmaz.';

// Aktif istasyonu kalan iş merkezi pasife alınmaz; yoksa aktif istasyon seçim listesinden ve makine ağacından düşer. İstasyon,
// makinesi varken pasife alınabilir (KAY-07); makinesi seçimde istasyonuyla birlikte görünmez.
export const pasifeAliniyorMu = (oncekiAktif: boolean, yeniAktif: boolean): boolean => oncekiAktif && !yeniAktif;
export const AKTIF_ISTASYONU_VAR = 'Bu iş merkezinde aktif istasyon var; önce istasyonları başka iş merkezine taşıyın ya da pasife alın.';

// Kısıt listesi boşsa kişi her iş merkezinde çalışır (null: kısıt yok).
export function isMerkeziIzinliMi(izinli: readonly number[] | null, isMerkeziId: number): boolean {
  return izinli === null || izinli.length === 0 || izinli.includes(isMerkeziId);
}

// Kişinin kısıtını yalnız kendisi, tesisi yöneten ve sınırı değiştirebilen amir okur.
export function kisitiOkuyabilirMi(okuyan: { id: number; islemler: readonly string[] }, kisiId: number): boolean {
  return okuyan.id === kisiId || okuyan.islemler.includes('istasyonlar.kisi-ata') || okuyan.islemler.includes('arkon.amir');
}

// Sınır güvenlik içindir: kişi kendi sınırını kaldıramaz; yalnız bütün işlemleri taşıyan (yönetici) kendisininkini değiştirir (karar 245 a).
export const kendiKisitiniYazabilirMi = (yazanId: number, kisiId: number, yazanBayrakli: boolean): boolean => yazanId !== kisiId || yazanBayrakli;

export interface SecimSatiri extends Istasyon {
  isMerkeziKod: string;
  isMerkeziAd: string;
}

// Seçim listesi iş merkezine göre gruplanır; grup sırası iş merkezi kodu, içi istasyon kodudur.
// Pasif istasyon listede görünmez; kişi kısıtlıysa yalnız izinli iş merkezlerinin grupları kalır.
export function secimGruplari(satirlar: readonly SecimSatiri[], izinli: readonly number[] | null): SecimGrubu[] {
  const gruplar = new Map<number, SecimGrubu>();
  const gorunur = satirlar
    .filter((s) => s.aktif && isMerkeziIzinliMi(izinli, s.isMerkeziId))
    .sort((a, b) => a.isMerkeziKod.localeCompare(b.isMerkeziKod) || a.kod.localeCompare(b.kod));
  for (const { isMerkeziKod, isMerkeziAd, ...istasyon } of gorunur) {
    const grup = gruplar.get(istasyon.isMerkeziId)
      ?? { isMerkeziId: istasyon.isMerkeziId, isMerkeziKod, isMerkeziAd, istasyonlar: [] };
    grup.istasyonlar.push(istasyon);
    gruplar.set(istasyon.isMerkeziId, grup);
  }
  return [...gruplar.values()];
}

// Kısıta yalnız aktif iş merkezi eklenir (pasif iş merkezi kısıt listesinde görünmez); listede zaten
// olan pasif satır korunur, kişinin kaydı kendiliğinden değişmez.
export function kisiteEklenemeyenler(
  istenen: readonly number[],
  mevcut: readonly number[],
  aktifler: readonly number[],
): number[] {
  return istenen.filter((id) => !mevcut.includes(id) && !aktifler.includes(id));
}

export const tekrarsiz = (idler: readonly number[]): number[] => [...new Set(idler)];

// Bilgi alanına ya da atamaya yalnız var olan, aktif kişi yazılır.
export function atamaReddi(kisi: { aktif: boolean } | undefined): string | null {
  if (kisi === undefined) return 'Kişi bulunamadı.';
  return kisi.aktif ? null : 'Pasif kişi atanamaz.';
}

export type AtamaTuru = 'istasyon' | 'makine' | 'ekip';

// sent: yüzdenin yüzde biri (1250 = %12,50), ondalık hatasız toplamak için; null: o tarihten itibaren çıkarıldı.
export interface AtamaSatiri {
  tur: AtamaTuru;
  hedefId: number;
  baslangic: string;
  sent: number | null;
}

export const YUZDE_TAVANI_SENT = 10000;

// Metin sözleşmede doğrulanmıştır (en çok üç tam, iki ondalık basamak).
export function yuzdeSente(metin: string): number {
  const [tam = '0', kesir = ''] = metin.split('.');
  return Number(tam) * 100 + Number(kesir.padEnd(2, '0'));
}

// 1250 -> "12.5", 6000 -> "60": iletide gösterilecek biçim.
export function sentBicimi(sent: number): string {
  const kesir = sent % 100;
  const tam = (sent - kesir) / 100;
  return kesir === 0 ? String(tam) : `${tam}.${String(kesir).padStart(2, '0').replace(/0$/, '')}`;
}

// Kapasite kaynağı girilmemiş istasyon makineli sayılır (VARSAYIM, kart #1146): kaynak girilmeden önce yazılan istasyonlar talaşlı
// tezgahlardır; insanlı istasyonda kaynak açıkça "insan" seçilir. Kaynak sonradan girilince okuma kendiliğinden düzelir.
export function kapasiteKaynagiCoz(kaynak: KapasiteKaynagi | null): { kaynak: KapasiteKaynagi; varsayilan: boolean } {
  return kaynak === null ? { kaynak: 'makine', varsayilan: true } : { kaynak, varsayilan: false };
}

// 15000 -> "150.00": sözleşmedeki yüzde metni biçimi (iki ondalık).
export const sentYuzdeMetni = (sent: number): string => `${Math.floor(sent / 100)}.${String(sent % 100).padStart(2, '0')}`;

const ayniHedef = (s: AtamaSatiri, tur: AtamaTuru, hedefId: number): boolean => s.tur === tur && s.hedefId === hedefId;

// Bir tarihte geçerli atamalar: her hedef için o tarihe kadarki en son satır; yüzdesi boş olan çıkarılmış demektir.
export function gecerliAtamalar(satirlar: readonly AtamaSatiri[], tarih: string): AtamaSatiri[] {
  const son = new Map<string, AtamaSatiri>();
  for (const s of satirlar) {
    if (s.baslangic > tarih) continue;
    const anahtar = `${s.tur}:${s.hedefId}`;
    const onceki = son.get(anahtar);
    if (onceki === undefined || onceki.baslangic < s.baslangic) son.set(anahtar, s);
  }
  return [...son.values()].filter((s) => s.sent !== null);
}

// Yeni değişikliğin geçerli olacağı pencerede toplamı değişebilecek günler: başlangıç ve penceredeki başka hedeflerin
// değişiklik günleri. Pencere, aynı hedefin sonraki kendi değişikliğinde biter: o günden sonrasını o satır belirler.
export function kontrolTarihleri(satirlar: readonly AtamaSatiri[], tur: AtamaTuru, hedefId: number, baslangic: string): string[] {
  const sonraki = satirlar
    .filter((s) => ayniHedef(s, tur, hedefId) && s.baslangic > baslangic)
    .map((s) => s.baslangic)
    .sort()[0];
  const gunler = satirlar
    .filter((s) => !ayniHedef(s, tur, hedefId) && s.baslangic > baslangic && (sonraki === undefined || s.baslangic < sonraki))
    .map((s) => s.baslangic);
  return [...new Set([baslangic, ...gunler])].sort();
}

// Kişinin bu hedefe verilebilecek en çok yüzdesi: tavandan, penceredeki en yüklü günde diğer hedeflerin toplamı düşülür.
// Atama açık uçludur (bitiş tarihi yok): ileride başlayan yük de pencereye girer; tarih, sınırı koyan en yüklü gündür
// (eşitlikte en erken). İleti, sınır başlangıçtan sonraki bir günden geliyorsa o günü söyler.
export function kalanYuk(
  satirlar: readonly AtamaSatiri[], tur: AtamaTuru, hedefId: number, baslangic: string,
): { kalan: number; tarih: string } {
  const digerleri = satirlar.filter((s) => !ayniHedef(s, tur, hedefId));
  let enYuklu = { yuk: -1, tarih: baslangic };
  for (const tarih of kontrolTarihleri(satirlar, tur, hedefId, baslangic)) {
    const yuk = gecerliAtamalar(digerleri, tarih).reduce((toplam, s) => toplam + (s.sent ?? 0), 0);
    if (yuk > enYuklu.yuk) enYuklu = { yuk, tarih };
  }
  return { kalan: YUZDE_TAVANI_SENT - enYuklu.yuk, tarih: enYuklu.tarih };
}

// Kişi aynı anda tek ekibin üyesidir (IK6): pencerede başka bir ekipte geçerli üyelik varsa engelleyen satır döner
// (iletide ekip ve başlangıç tarihi). Pasif ekip de sayılır: ekibi pasife almak üyeliği bitirmez.
export function ekipCakismasi(satirlar: readonly AtamaSatiri[], ekipId: number, baslangic: string): AtamaSatiri | null {
  const ekipler = satirlar.filter((s) => s.tur === 'ekip');
  for (const tarih of kontrolTarihleri(ekipler, 'ekip', ekipId, baslangic)) {
    const baska = gecerliAtamalar(ekipler, tarih).find((s) => s.hedefId !== ekipId);
    if (baska !== undefined) return baska;
  }
  return null;
}

// "2026-10-18" -> "18.10.2026": iletide gösterilecek biçim.
export const gunBicimi = (tarih: string): string => tarih.split('-').reverse().join('.');

// Atama ileriye işler: geçmiş tarihli değişiklik kabul edilmez (bugün ve sonrası).
export const gecmisTarihliMi = (baslangic: string, bugun: string): boolean => baslangic < bugun;

// IS29 (karar 146 a): yetkinlik geçerlilik bitişine kadar (o gün dahil) geçerlidir; bitişsiz yetkinlik süresizdir. Süresi dolan
// yetkinlik listede kalır, iş başlatmaz, plan kapasitesine ve iş merkezi kapsamına girmez.
export const yetkinlikGecerliMi = (gecerlilikBitis: string | null, gun: string): boolean => gecerlilikBitis === null || gecerlilikBitis >= gun;

// 3616: istasyon ve makine ataması atamanın başlangıç gününde geçerli yetkinlik ister (ekip ataması hariç). Makine kuralı plan ve terminalle aynıdır
// (563 c, 2046 a): makinenin istasyonunda geçerli yetkinlik şarttır; makinede geçerli yetkinlik kaydı olan kişi varsa yalnız kaydı olan kişi atanır,
// kayıtsız makine istasyon yetkinliğiyle açıktır.
export const ATAMA_ISTASYON_YETKINLIGI_YOK = 'Kişinin bu istasyonda atama tarihinde geçerli yetkinliği yok. Önce İstasyonlar > Personel sekmesinden yetkinlik verin.';
export const ATAMA_MAKINE_YETKINLIGI_YOK = 'Kişinin bu makinede atama tarihinde geçerli yetkinliği yok. Önce İstasyonlar > Personel sekmesinden makine yetkinliği verin.';
export function atamaYetkinlikReddi(tur: AtamaTuru, d: { istasyonYetkin: boolean; makineKayitli: boolean; makineYetkin: boolean }): string | null {
  if (tur === 'ekip') return null;
  if (!d.istasyonYetkin) return tur === 'istasyon' ? ATAMA_ISTASYON_YETKINLIGI_YOK : ATAMA_MAKINE_YETKINLIGI_YOK;
  if (tur === 'makine' && d.makineKayitli && !d.makineYetkin) return ATAMA_MAKINE_YETKINLIGI_YOK;
  return null;
}

// IS29: liste yazımı yalnız farkı uygular; kalan yetkinliğin veren, verilme, bitiş ve dayanağı korunur.
export function yetkinlikFarki(mevcut: readonly number[], istenen: readonly number[]): { eklenen: number[]; kaldirilan: number[] } {
  return { eklenen: istenen.filter((i) => !mevcut.includes(i)), kaldirilan: mevcut.filter((i) => !istenen.includes(i)) };
}

// 565 a: toplu değişiklik kişi başına toplanır; aynı kişi ve istasyonda son değişiklik geçerlidir.
export function yetkinlikDegisiklikleri(l: readonly { kisiId: number; istasyonId: number; yetkin: boolean }[]): Map<number, Map<number, boolean>> {
  return kisiBasinaDegisiklik(l.map((d) => ({ kisiId: d.kisiId, hedefId: d.istasyonId, yetkin: d.yetkin })));
}
export function kisiBasinaDegisiklik(l: readonly { kisiId: number; hedefId: number; yetkin: boolean }[]): Map<number, Map<number, boolean>> {
  const m = new Map<number, Map<number, boolean>>();
  for (const d of l) m.set(d.kisiId, (m.get(d.kisiId) ?? new Map<number, boolean>()).set(d.hedefId, d.yetkin));
  return m;
}
export function yetkinlikUygula(mevcut: readonly number[], degisiklik: ReadonlyMap<number, boolean>): number[] {
  const s = new Set(mevcut);
  for (const [istasyonId, yetkin] of degisiklik) { if (yetkin) s.add(istasyonId); else s.delete(istasyonId); }
  return [...s];
}

// 563 c: makine yetkinliği yalnız kişinin yetkin olduğu istasyonun var olan, aktif makinesine verilir. Süresi dolmuş istasyon yetkinliği de
// kayıttır (verilebilir); plan yalnız bugün geçerli olanı okur.
export function makineYetkinligiReddi(makine: { istasyonId: number | null; aktif: boolean } | undefined, yetkinIstasyonlar: readonly number[]): string | null {
  if (makine === undefined || !makine.aktif) return 'Makine yetkinliği yalnız var olan, aktif makineye verilir.';
  if (makine.istasyonId === null || !yetkinIstasyonlar.includes(makine.istasyonId)) return 'Makine yetkinliği için önce makinenin istasyonunda yetkinlik verilmeli.';
  return null;
}

// İstasyon yetkinliği kalkınca o istasyondaki makine kayıtları da kalkar.
export const istasyonuKalkanMakineler = (kayitlar: readonly { makineId: number; istasyonId: number | null }[], kaldirilan: readonly number[]): number[] =>
  kayitlar.filter((k) => k.istasyonId !== null && kaldirilan.includes(k.istasyonId)).map((k) => k.makineId);

// IS31 (1303 a): ayar yetkinliği yalnız var olan, aktif makineye verilir. Çalışma yetkinliği şart değildir: ayarcı makinede
// üretim yapmayabilir. Listede duran (sonradan pasife dönen) makine kalabilir; plan onu geçerli saymaz.
export function ayarYetkinligiReddi(makine: { aktif: boolean } | undefined): string | null {
  return makine === undefined || !makine.aktif ? 'Ayar yetkinliği yalnız var olan, aktif makineye verilir.' : null;
}

// IS32 (1303 a): istasyon seçilirse istasyonun bütün aktif makineleri listeye girer; tekrar edenler bir kez.
export const ayarListesi = (makineIdleri: readonly number[], istasyonMakineleri: readonly number[]): number[] =>
  [...new Set([...makineIdleri, ...istasyonMakineleri])];

// Tesis şablonunun planı (2166-1 a): kod büyük harfle karşılaştırılır (kod şeması da büyütür). Var olan iş merkezi ya da istasyon
// atlanır, hiçbir alanı değişmez. Pasif merkezin altına istasyon açılmaz (IST-1): o merkezin eksik istasyonları da atlanır.
export interface SablonPlani {
  merkezler: readonly { sablon: SablonMerkezi; mevcutId: number | null; istasyonlar: readonly SablonIstasyonu[] }[];
  atlananlar: readonly { kod: string; neden: 'var' | 'merkez-pasif' }[];
}
export function sablonPlani(
  sablon: readonly SablonMerkezi[],
  merkezler: readonly { id: number; kod: string; aktif: boolean }[],
  istasyonKodlari: readonly string[],
): SablonPlani {
  const merkezBul = new Map(merkezler.map((m) => [m.kod.toUpperCase(), m]));
  const istasyonVar = new Set(istasyonKodlari.map((k) => k.toUpperCase()));
  const atlananlar: { kod: string; neden: 'var' | 'merkez-pasif' }[] = [];
  const plan = sablon.map((s) => {
    const mevcut = merkezBul.get(s.kod) ?? null;
    if (mevcut !== null) atlananlar.push({ kod: s.kod, neden: 'var' });
    const istasyonlar = s.istasyonlar.filter((i) => {
      if (istasyonVar.has(i.kod)) { atlananlar.push({ kod: i.kod, neden: 'var' }); return false; }
      if (mevcut !== null && !mevcut.aktif) { atlananlar.push({ kod: i.kod, neden: 'merkez-pasif' }); return false; }
      return true;
    });
    return { sablon: s, mevcutId: mevcut?.id ?? null, istasyonlar };
  });
  return { merkezler: plan, atlananlar };
}

// Toplu kaydet (2627): üst kayıt önce yazılır (iş merkezi, istasyon, makine) ki aynı istekte açılan koda bağlanılabilsin;
// aynı türde dosyadaki sıra korunur. `sira` satırın istekteki yeridir, hata alanı ona göre yazılır.
const TOPLU_SIRASI = { 'is-merkezi': 0, istasyon: 1, makine: 2 } as const;
export const topluSirasi = <T extends { kayit: keyof typeof TOPLU_SIRASI }>(satirlar: readonly T[]): { satir: T; sira: number }[] =>
  satirlar.map((satir, sira) => ({ satir, sira })).sort((a, b) => TOPLU_SIRASI[a.satir.kayit] - TOPLU_SIRASI[b.satir.kayit] || a.sira - b.sira);

// Güncelleme satırı yalnız gelen alanları değiştirir: gönderilmeyen (undefined) alan mevcut kayıttan kalır.
export const gelenAlanlar = <T extends object>(g: T): Partial<T> =>
  Object.fromEntries(Object.entries(g).filter(([, v]) => v !== undefined)) as Partial<T>;

// 3760: üretim kaynağı makinede çözülür; makine seçmemişse (istasyona uyar) istasyonun kaynağı geçerlidir. Geçerlilik iki seçimden geç
// olanıdır: makine istasyona uymaya döndüğü anda, istasyon o makine için o andan itibaren geçerli olur.
// 4248 K: 'ikisi' = Terminal + SmartES (geçiş dönemi), 'yok' = ne terminal ne SmartES (yalnız elle). Elle ayrı işarettir; makinede boş
// elle istasyonun elle seçimine uyar, kaynağı boş makine bütünüyle istasyona uyar.
export type UretimKaynagi = 'terminal' | 'smartes' | 'ikisi' | 'yok';
export interface KaynakSecimi { kaynak: UretimKaynagi | null; elle: boolean | null; gecerlilik: Date | null }
export interface IstasyonKaynagi { kaynak: UretimKaynagi; elle: boolean; gecerlilik: Date | null }
export interface EtkinKaynak { kaynak: UretimKaynagi; elle: boolean; gecerlilik: Date | null }
export function etkinUretimKaynagi(istasyon: IstasyonKaynagi, makine: KaynakSecimi | null): EtkinKaynak {
  if (makine?.kaynak != null) return { kaynak: makine.kaynak, elle: makine.elle ?? istasyon.elle, gecerlilik: makine.gecerlilik };
  const gecler = [istasyon.gecerlilik, makine?.gecerlilik ?? null].filter((g): g is Date => g !== null);
  return { kaynak: istasyon.kaynak, elle: istasyon.elle, gecerlilik: gecler.length === 0 ? null : new Date(Math.max(...gecler.map((g) => g.getTime()))) };
}

// Seçim en az bir kaynak bırakmalı: 'yok' (ne terminal ne SmartES) ancak elle açıkken (şemadaki kısıtın sözlü karşılığı, 400 için).
export const KAYNAK_BOS = 'Üretim kaynağı boş kalamaz: Terminal, SmartES ya da Elle\'den en az biri seçilir.';
export function kaynakSecimiIhlali(kaynak: UretimKaynagi | null, elle: boolean | null): string | null {
  return kaynak === 'yok' && elle !== true ? KAYNAK_BOS : null;
}
// İstasyonun elle'si kapanırken elle'si istasyona uyan 'yok' makinesi kaynaksız kalır (Risk K madde 3).
export function istasyonElleKapanisIhlali(yeniElle: boolean, makineler: readonly { kaynak: UretimKaynagi | null; elle: boolean | null }[]): string | null {
  return !yeniElle && makineler.some((m) => m.kaynak === 'yok' && m.elle === null) ? KAYNAK_BOS : null;
}

// Koşul o (Risk, 4248 K): Terminal + SmartES'te sayımın sahibi çalışmayı başlatan kaynaktır; sahibi yazılmadan başlamış çalışma
// 'ikisi'ye geçerse sahip belirsiz kalır. Bu yüzden 'ikisi'ye giren ya da 'ikisi'den çıkan değişiklik, üzerinde süren iş olan makinede
// reddedilir.
export const KAYNAK_SUREN_IS = 'Makinede süren iş var; iş bitince kaynağı değiştirin.';
export const ikisiGecisiMi = (once: UretimKaynagi, sonra: UretimKaynagi): boolean => once !== sonra && (once === 'ikisi' || sonra === 'ikisi');

// 4248 K2-3: "SmartES: sayım aktarımı" kapalıyken de yalnız elle ('yok') terminali, Elle kapalı elle girişi reddeder. İstasyonda (ya da
// makinelerinden birinde) gelen kanalı kapatan seçim yoksa komutun makineleri okunmaz: varsayılan seçimlerde ek sorgu olmaz.
export function kanalKisitiVarMi(
  istasyon: IstasyonKaynagi,
  makineler: ReadonlyMap<number, KaynakSecimi & { istasyonId: number | null }>,
  istasyonId: number, gelen: 'terminal' | 'smartes' | 'elle',
): boolean {
  const kisitli = (e: EtkinKaynak): boolean => (gelen === 'elle' ? !e.elle : gelen === 'terminal' && e.kaynak === 'yok');
  return kisitli(etkinUretimKaynagi(istasyon, null))
    || [...makineler.values()].some((m) => m.istasyonId === istasyonId && kisitli(etkinUretimKaynagi(istasyon, m)));
}

// Komutun makinesi belliyse o makinelerden biri SmartES'tense iş SmartES'tendir. Makine bağlamı yoksa (hazırlık, makinesiz adım)
// istasyonun bütün makineleri SmartES'teyse; makinesiz istasyonda istasyonun kaynağı. 'ikisi' burada SmartES sayılmaz: terminal açık
// kalır, sayımın sahibi çalışma başına çözülür (4248 K2).
export function smartesUretirMi(
  istasyon: IstasyonKaynagi,
  makineler: ReadonlyMap<number, KaynakSecimi & { istasyonId: number | null }>,
  istasyonId: number, makineIdleri: readonly number[],
): boolean {
  const etkin = (id: number) => etkinUretimKaynagi(istasyon, makineler.get(id) ?? null).kaynak === 'smartes';
  if (makineIdleri.length > 0) return makineIdleri.some(etkin);
  const istasyonunkiler = [...makineler].filter(([, m]) => m.istasyonId === istasyonId).map(([id]) => id);
  return istasyonunkiler.length === 0 ? istasyon.kaynak === 'smartes' : istasyonunkiler.every(etkin);
}
