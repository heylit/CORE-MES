// Saf iş kuralları; veritabanı ve saat yok. Kural numaraları KURAL-TEST.md'de testlerine bağlıdır.
import {
  DEGER_EN_COK, GOREV_EN_UZUN_GUN, GOREV_ILERI_GUN, TUTAR_EN_COK, YEMEK_ILERI_GUN,
  type Arac, type AracDurumu, type DemirbasDurumu, type ElleDurum, type IadeDurumu, type AracUyarisi, type BugunIsi, type GorevDurumu, type KontrolGrubu, type KontrolTuru, type KontrolBekleyeni, type KontrolSonucu, type SiklikBirimi, type Talep, type TalepDurumu, type YapildiVerisi, type YemekBildirVerisi,
} from '#paylasilan/sozlesme/idari-isler.ts';

export const TALEP_YOK = 'Talep bulunamadı.';
export const KISI_YOK = 'Kişi bulunamadı ya da pasif.';
export const ATANAMAZ = 'Talep yalnız tesis taleplerini yönetebilen etkin kişiye atanır.';
export const YALNIZ_ACAN = 'Talebi yalnız açan kişi geri çekebilir.';

// IDR-02: durum geçişleri. Kapanan, reddedilen ve geri çekilen talep son durumdadır.
export type TalepKomutu = 'ustlen' | 'birak' | 'kapat' | 'reddet' | 'geri-cek';
const GECISLER: Readonly<Record<TalepKomutu, { kaynak: readonly TalepDurumu[]; hedef: TalepDurumu }>> = {
  ustlen: { kaynak: ['yeni'], hedef: 'yapiliyor' },
  birak: { kaynak: ['yapiliyor'], hedef: 'yeni' },
  kapat: { kaynak: ['yeni', 'yapiliyor'], hedef: 'kapandi' },
  reddet: { kaynak: ['yeni', 'yapiliyor'], hedef: 'reddedildi' },
  'geri-cek': { kaynak: ['yeni'], hedef: 'geri_cekildi' },
};
const DURUM_ADI: Readonly<Record<TalepDurumu, string>> = {
  yeni: 'yeni', yapiliyor: 'yapılan', kapandi: 'kapanmış', reddedildi: 'reddedilmiş', geri_cekildi: 'geri çekilmiş',
};
const KOMUT_ADI: Readonly<Record<TalepKomutu, string>> = {
  ustlen: 'üstlenilemez', birak: 'bırakılamaz', kapat: 'kapatılamaz', reddet: 'reddedilemez', 'geri-cek': 'geri çekilemez',
};

export function gecisHedefi(komut: TalepKomutu): TalepDurumu {
  return GECISLER[komut].hedef;
}

export function gecisReddi(durum: TalepDurumu, komut: TalepKomutu): string | null {
  if (GECISLER[komut].kaynak.includes(durum)) return null;
  return `${DURUM_ADI[durum]} talep ${KOMUT_ADI[komut]}.`.replace(/^./, (h) => h.toLocaleUpperCase('tr'));
}

// IDR-03: geri çekmeyi yalnız açan yapar.
export function geriCekmeReddi(acanKisiId: number, kisiId: number): string | null {
  return acanKisiId === kisiId ? null : YALNIZ_ACAN;
}

export const sonDurumMu = (durum: TalepDurumu): boolean => durum === 'kapandi' || durum === 'reddedildi' || durum === 'geri_cekildi';

// IDR-09: Bugün sırası: acil talep, süresi geçen ya da uygun çıkmayan kontrol ve araç uyarısı, yeni talep, yapılan talep, yaklaşan kontrol ve araç uyarısı;
// her grupta eski (ya da erken) önce.
export function bugunSirasi(a: BugunIsi, b: BugunIsi): number {
  const derece = (i: BugunIsi): number => {
    if (i.tur === 'kontrol') return i.kontrol.kalanGun < 0 || i.kontrol.bekleyen?.neden === 'uygun-degil' ? 1 : 4;
    if (i.tur === 'arac') return i.arac.uyarilar.some((u) => u.gecti) ? 1 : 4;
    return i.talep.aciliyet === 'acil' ? 0 : i.talep.durum === 'yeni' ? 2 : 3;
  };
  // Araçta zaman, uyarı veren en erken muayene ya da sigorta tarihidir; yalnız km uyarısı varsa tarihlilerden sonra gelir.
  const aracZamani = (a: Arac): string => a.uyarilar
    .map((u) => (u.tur === 'muayene' ? a.muayeneTarihi : u.tur === 'sigorta' ? a.sigortaTarihi : null))
    .filter((t): t is string => t !== null)
    .sort()[0] ?? '~';
  const zaman = (i: BugunIsi): string => (i.tur === 'kontrol' ? i.kontrol.sonrakiTarih : i.tur === 'arac' ? aracZamani(i.arac) : i.talep.acilma);
  const kimlik = (i: BugunIsi): number => (i.tur === 'kontrol' ? i.kontrol.id : i.tur === 'arac' ? i.arac.id : i.talep.id);
  return derece(a) - derece(b) || (zaman(a) < zaman(b) ? -1 : zaman(a) > zaman(b) ? 1 : kimlik(a) - kimlik(b));
}

// IDR-10: kişinin Bugün işleri: bütün yeni talepler ve kişinin üstlendiği yapılanlar.
export function senden(talep: Talep, kisiId: number): boolean {
  return talep.durum === 'yeni' || (talep.durum === 'yapiliyor' && talep.ustlenenKisiId === kisiId);
}

export const KONTROL_YOK = 'Kontrol kalemi bulunamadı.';
export const KONTROL_BITTI = 'Biten kalem değiştirilemez.';
export const FIRMA_YOK = 'Firma bulunamadı ya da pasif.';
export const YAPILMA_GELECEK = 'Yapılma tarihi bugünden sonra olamaz.';
// Yanlış yazılan yıl (1900, 1990) kalemi "13.000 gün geçti" gösterir; bu tarihten önceki kayıt elle girilmez.
export const TARIH_EN_ERKEN = '2000-01-01';
export const TARIH_ESKI = 'Tarih 01.01.2000\'den önce olamaz; yılı kontrol edin.';
export const SONUC_GEREK = 'Yasal kontrolün sonucunu seçin: uygun ya da uygun değil.';
export const BELGE_NO_GEREK = 'Yasal kontrolde rapor ya da belge no zorunlu.';
export const YALNIZ_YASAL_SONUC = 'Sonuç ve rapor yalnız yasal kontrolde girilir.';
export const UYGUNSUZDA_TARIH = 'Uygun çıkmayan kontrolde sonraki tarih girilmez.';
export const KAYIT_YOK = 'Kontrol kaydı bulunamadı.';
export const RAPOR_YOK = 'Rapor bulunamadı.';
export const ATIK_MIKTARI = 'Atık tesliminde miktar ve birim zorunlu.';
export const YALNIZ_ATIK_MIKTARI = 'Miktar yalnız atık tesliminde yazılır.';
export const MIKTAR_ARTI = 'Miktar sıfırdan büyük olmalı.';
export const SONRAKI_GEREK = 'Sıklığı olmayan kalemde sonraki tarih girilir.';
export const SONRAKI_ONCE = 'Sonraki tarih yapılma tarihinden sonra olmalı.';

// Tarihler GGGG-AA-GG metnidir; saat dilimi kayması olmasın diye UTC gün olarak hesaplanır.
const gun = (t: string): number => Date.parse(`${t}T00:00:00Z`) / 86_400_000;
const metin = (d: Date): string => d.toISOString().slice(0, 10);

export function gunFarki(sonra: string, once: string): number {
  return Math.round(gun(sonra) - gun(once));
}

// IDR-11: sonraki tarih yapılmadan sıklık kadar sonradır; ay ve yılda ay sonu taşmaz (31 Ocak + 1 ay = 28/29 Şubat).
export function tarihEkle(tarih: string, deger: number, birim: SiklikBirimi): string {
  const d = new Date(`${tarih}T00:00:00Z`);
  if (birim === 'gun' || birim === 'hafta') {
    d.setUTCDate(d.getUTCDate() + deger * (birim === 'hafta' ? 7 : 1));
    return metin(d);
  }
  const ay = d.getUTCMonth() + deger * (birim === 'yil' ? 12 : 1);
  const hedef = new Date(Date.UTC(d.getUTCFullYear(), ay, 1));
  const sonGun = new Date(Date.UTC(hedef.getUTCFullYear(), hedef.getUTCMonth() + 1, 0)).getUTCDate();
  hedef.setUTCDate(Math.min(d.getUTCDate(), sonGun));
  return metin(hedef);
}

// IDR-12: süresi geçen, 30 gün içinde, daha sonra.
export const YAKIN_GUN = 30;
export function kontrolGrubu(kalanGun: number): KontrolGrubu {
  return kalanGun < 0 ? 'gecti' : kalanGun <= YAKIN_GUN ? 'yakin' : 'sonra';
}

// IDR-14: Bugün'e süresi geçen ve 7 gün içindeki kalem düşer.
export const BUGUN_GUN = 7;
export const bugundeMi = (kalanGun: number): boolean => kalanGun <= BUGUN_GUN;

interface KontrolOzu { tur: KontrolTuru; siklikDeger: number | null; siklikBirim: SiklikBirimi | null }

// IDR-13: "yapıldı" kaydının denetimi ve sonraki tarihi. Ret alanıyla döner.
export function yapildiSonucu(
  k: KontrolOzu, g: Pick<YapildiVerisi, 'yapilma' | 'sonrakiTarih' | 'miktar' | 'birim' | 'belgeNo' | 'sonuc' | 'rapor'>, bugun: string,
): { sonraki: string | null } | { ileti: string; alan: string } {
  if (g.yapilma > bugun) return { ileti: YAPILMA_GELECEK, alan: 'yapilma' };
  if (g.yapilma < TARIH_EN_ERKEN) return { ileti: TARIH_ESKI, alan: 'yapilma' };
  if (k.tur === 'atik' && (g.miktar === null || g.birim === null)) return { ileti: ATIK_MIKTARI, alan: g.miktar === null ? 'miktar' : 'birim' };
  if (k.tur !== 'atik' && (g.miktar !== null || g.birim !== null)) return { ileti: YALNIZ_ATIK_MIKTARI, alan: 'miktar' };
  if (g.miktar !== null && !(Number(g.miktar) > 0)) return { ileti: MIKTAR_ARTI, alan: 'miktar' };
  if (k.tur !== 'yasal' && (g.sonuc !== null || g.rapor !== null)) return { ileti: YALNIZ_YASAL_SONUC, alan: g.sonuc !== null ? 'sonuc' : 'rapor' };
  if (k.tur === 'yasal' && g.sonuc === null) return { ileti: SONUC_GEREK, alan: 'sonuc' };
  if (k.tur === 'yasal' && g.belgeNo === null) return { ileti: BELGE_NO_GEREK, alan: 'belgeNo' };
  if (g.sonuc === 'uygun-degil') return g.sonrakiTarih === null ? { sonraki: null } : { ileti: UYGUNSUZDA_TARIH, alan: 'sonrakiTarih' };
  const sonraki = g.sonrakiTarih
    ?? (k.siklikDeger !== null && k.siklikBirim !== null ? tarihEkle(g.yapilma, k.siklikDeger, k.siklikBirim) : null);
  if (sonraki === null) return { ileti: SONRAKI_GEREK, alan: 'sonrakiTarih' };
  if (sonraki <= g.yapilma) return { ileti: SONRAKI_ONCE, alan: 'sonrakiTarih' };
  return { sonraki };
}

// IDR-36: yasal kontrolün kaydı, uygun çıkıp raporu eklenince tamamlanır; kalemin sonraki tarihi o zaman ilerler.
export function bekleyenNeden(sonuc: KontrolSonucu | null, raporVar: boolean): KontrolBekleyeni | null {
  if (sonuc === null) return null;
  return sonuc === 'uygun-degil' ? 'uygun-degil' : raporVar ? null : 'rapor';
}

// IDR-36: yasal kalemin durumunu ve tarihini en yeni kontrol belirler; sonradan girilen eski kontrol yalnız geçmişe yazılır (aynı gün yenisi sayılır).
export const gecmisKontrolMu = (tur: KontrolTuru, yapilma: string, sonYapilma: string | null): boolean =>
  tur === 'yasal' && sonYapilma !== null && yapilma < sonYapilma;

export const YEMEK_GECMIS = 'Geçmiş güne yemek sayısı bildirilmez.';
export const YEMEK_ILERI = `En çok ${YEMEK_ILERI_GUN} gün sonrası bildirilir.`;
export const NEDEN_GEREK = 'Düzeltmenin gerekçesi zorunlu.';
export const HESAP_DEGISTI = 'Kadro, izinli ya da fazla mesai sayısı değişti; sayılar yenilendi, yeniden bakıp bildirin.';
export const SAYI_EKSI = 'Bildirilecek sayı sıfırdan küçük olamaz.';

// `vardiyasiz` kadronun içindedir: vardiyası seçilmemiş kişi iş merkezinin açık vardiyalarıyla sayılır, ekranda ayrı satırda durur. Ofis
// çalışanının vardiyası beklenmez, bu sayıya girmez.
export interface YemekHesabi { kadro: number; vardiyasiz: number; izinli: number; fazlaMesai: number; aksamYemegi: number }

// 4956: hesabı bağlanmamış İK kartı, adı aynı olan tek etkin kişinin kartı sayılır; sicilleri ikisinde de yazılı ve farklıysa sayılmaz. Bağ
// unutulmuş kişi hem istasyonundan hem İK kartından iki yemek yazmasın. Aynı adda birden çok kişi ya da kart varsa eşleme yapılmaz.
export function kartinKisisi(
  kart: { ad: string; sicilNo: string | null }, kartlar: readonly { ad: string }[], kisiler: readonly { id: number; ad: string; sicilNo: string | null }[],
): number | null {
  const ad = (k: { ad: string }) => k.ad.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
  const adaslar = kisiler.filter((k) => ad(k) === ad(kart));
  const [kisi] = adaslar;
  if (kisi === undefined || adaslar.length > 1 || kartlar.filter((k) => ad(k) === ad(kart)).length > 1) return null;
  const [a, b] = [kisi.sicilNo?.trim(), kart.sicilNo?.trim()];
  return a && b && a !== b ? null : kisi.id;
}

// IDR-18: günün kadrosu o gün çalışan kişilerdir (vardiyalı ve ofis); izinli, bu kişilerden o gün onaylı izinde olanlardır.
// Fazla mesai, o gün İK'da fazla mesai ya da tatil çalışması kaydı olup kadroda olmayan kişilerdir: kişi günde bir kez sayılır. İzinde
// görünen sayılmaz (ikisi birden olamaz, izin daha yeni karardır).
// Akşam yemeği ayrı sayıdır: kendi iş gününde çalışıp fazla mesaiye de kalan kişiler. O gün yalnız mesai için gelen (`yalnizMesaiyeGelenler`)
// öğle sayısındadır, ikinci yemek yazmaz.
export function yemekKadrosu(
  calisanlar: readonly string[], izinliler: readonly string[], fazlaMesaililer: readonly string[] = [],
  yalnizMesaiyeGelenler: readonly string[] = [],
  vardiyasizlar: readonly string[] = [],
): YemekHesabi {
  const kadro = new Set(calisanlar);
  const izinde = new Set(izinliler);
  const mesaide = [...new Set(fazlaMesaililer)].filter((k) => !izinde.has(k));
  return {
    kadro: kadro.size,
    vardiyasiz: new Set(vardiyasizlar.filter((k) => kadro.has(k))).size,
    izinli: new Set(izinliler.filter((k) => kadro.has(k))).size,
    fazlaMesai: mesaide.filter((k) => !kadro.has(k)).length,
    aksamYemegi: mesaide.filter((k) => kadro.has(k) && !yalnizMesaiyeGelenler.includes(k)).length,
  };
}

// IDR-16: bildirilecek sayı = kadro - izinli + fazla mesai + ziyaretçi + düzeltme.
export function yemekSayisi(g: Pick<YemekBildirVerisi, 'kadro' | 'izinli' | 'fazlaMesai' | 'ziyaretci' | 'duzeltme'>): number {
  return g.kadro - g.izinli + g.fazlaMesai + g.ziyaretci + g.duzeltme;
}

// IDR-17: bildirim denetimi. Gün bugün ile 7 gün sonrası arasındadır; düzeltme gerekçelidir; ekranın gördüğü kadro ve izinli sunucunun
// hesabıyla aynıdır (araya giren izin ya da fazla mesai kaydı sayıyı sessizce değiştirmesin); sayı eksi olmaz.
export function yemekBildirimReddi(
  g: YemekBildirVerisi, hesap: Omit<YemekHesabi, 'vardiyasiz'>, bugun: string,
): { ileti: string; alan: string } | null {
  if (g.tarih < bugun) return { ileti: YEMEK_GECMIS, alan: 'tarih' };
  if (gunFarki(g.tarih, bugun) > YEMEK_ILERI_GUN) return { ileti: YEMEK_ILERI, alan: 'tarih' };
  if (g.duzeltme !== 0 && g.duzeltmeNedeni === null) return { ileti: NEDEN_GEREK, alan: 'duzeltmeNedeni' };
  // Akşam satırını bilmeyen açık ekran sayıyı göndermez; bildirimi akşam sayısı olmadan yazılır.
  const aksamDegisti = g.aksamYemegi !== null && g.aksamYemegi !== hesap.aksamYemegi;
  if (g.kadro !== hesap.kadro || g.izinli !== hesap.izinli || g.fazlaMesai !== hesap.fazlaMesai || aksamDegisti) return { ileti: HESAP_DEGISTI, alan: 'kadro' };
  if (yemekSayisi(g) < 0) return { ileti: SAYI_EKSI, alan: 'duzeltme' };
  return null;
}

export const ARAC_YOK = 'Araç bulunamadı.';
export { PLAKA_GECERSIZ, plakaBicimle } from '#paylasilan/plaka.ts';
export const PLAKA_VAR = 'Bu plaka kayıtlı.';
export const KM_GERI = 'Km geriye yazılamaz.';

// IDR-21: km azalmaz (sayaç değişimi açıklamayla yeni kartla izlenir).
export function kmReddi(eski: number | null, yeni: number | null): string | null {
  return eski !== null && yeni !== null && yeni < eski ? KM_GERI : null;
}

export const GOREVDE_ELLE = 'Görevde durumu yalnız araç göreve çıkınca yazılır; yoldaki aracın durumu dönüş yazılınca değişir.';
// IDR-33: "görevde" yalnız görevin çıkışıyla başlar ve dönüşüyle biter: elle seçilmez, yolda görevi olan aracın durumu elle değişmez.
// Görevsiz kalmış eski "görevde" kaydı elle başka duruma alınabilir.
export function elleAracDurumReddi(mevcut: AracDurumu | null, yeni: AracDurumu, yolda: boolean): string | null {
  if (yolda) return yeni === 'gorevde' ? null : GOREVDE_ELLE;
  return yeni === 'gorevde' && mevcut !== 'gorevde' ? GOREVDE_ELLE : null;
}
// IDR-19: muayene ve sigorta 30 gün içinde ya da geçmişse, bakıma 1000 km ya da daha az kaldıysa uyarı; pasif araçta uyarı yok.
export const ARAC_UYARI_GUN = 30;
export const BAKIM_UYARI_KM = 1000;
interface AracOzu {
  durum: AracDurumu; km: number | null; sonrakiBakimKm: number | null; muayeneTarihi: string | null; sigortaTarihi: string | null;
}
export function aracUyarilari(a: AracOzu, bugun: string): AracUyarisi[] {
  if (a.durum === 'pasif') return [];
  const sonuc: AracUyarisi[] = [];
  for (const [tur, tarih] of [['muayene', a.muayeneTarihi], ['sigorta', a.sigortaTarihi]] as const) {
    if (tarih === null) continue;
    const kalan = gunFarki(tarih, bugun);
    if (kalan <= ARAC_UYARI_GUN) sonuc.push({ tur, gecti: kalan < 0, kalanGun: kalan, kalanKm: null });
  }
  if (a.km !== null && a.sonrakiBakimKm !== null) {
    const kalan = a.sonrakiBakimKm - a.km;
    if (kalan <= BAKIM_UYARI_KM) sonuc.push({ tur: 'bakim', gecti: kalan < 0, kalanGun: null, kalanKm: kalan });
  }
  return sonuc;
}

// IDR-22: Bugün'e muayenesi ya da sigortası geçen ya da 7 gün içinde olan ve bakım km'si geçen araç düşer.
export const aracBugundeMi = (uyarilar: readonly AracUyarisi[]): boolean =>
  uyarilar.some((u) => u.gecti || (u.kalanGun !== null && u.kalanGun <= BUGUN_GUN));

export const GOREV_YOK = 'Araç görevi bulunamadı.';
export const GOREV_TARIH_GECMIS = 'Geçmiş güne araç talebi açılmaz.';
export const GOREV_TARIH_ILERI = `En çok ${GOREV_ILERI_GUN} gün sonrasına talep açılır.`;
export const DONUS_ONCE = 'Dönüş tarihi gidiş tarihinden önce olamaz.';
export const DONUS_SAATI_ONCE = 'Aynı gün dönen görevde dönüş saati çıkış saatinden sonra olmalı.';
export const GOREV_UZUN = `Görev en çok ${GOREV_EN_UZUN_GUN} gün sürer.`;
export const ARAC_VERILEMEZ = 'Pasif ya da serviste olan araç göreve verilmez.';
export const ARAC_DOLU = 'Araç bu tarihlerde başka bir görevde.';
export const CIKIS_KM_GERI = 'Çıkış km\'si aracın kayıtlı km\'sinden küçük olamaz.';
export const DONUS_KM_GERI = 'Dönüş km\'si çıkış km\'sinden küçük olamaz.';
// Km geriye yazılmadığı için yanlış yazılan büyük değer düzeltilemez; tek adımda en çok bu kadar ilerlenir. Daha uzun yol önce Filo'da
// aracın km'si güncellenerek yazılır.
export const YOL_KM_EN_COK = 10_000;
export const CIKIS_KM_ASIRI = `Çıkış km'si aracın kayıtlı km'sinden en çok ${YOL_KM_EN_COK.toLocaleString('tr-TR')} fazla olabilir; araç km'si farklıysa önce Filo'da güncelleyin.`;
export const DONUS_KM_ASIRI = `Dönüş km'si çıkış km'sinden en çok ${YOL_KM_EN_COK.toLocaleString('tr-TR')} fazla olabilir.`;

// IDR-23: görev durum geçişleri. Onaylı görev de reddedilebilir ve geri çekilebilir (araç çıkmadan); yoldaki görev yalnız dönüşle kapanır.
export type GorevKomutu = 'onayla' | 'reddet' | 'geri-cek' | 'cikis' | 'donus';
const GOREV_GECISLERI: Readonly<Record<GorevKomutu, { kaynak: readonly GorevDurumu[]; hedef: GorevDurumu }>> = {
  onayla: { kaynak: ['bekliyor'], hedef: 'onaylandi' },
  reddet: { kaynak: ['bekliyor', 'onaylandi'], hedef: 'reddedildi' },
  'geri-cek': { kaynak: ['bekliyor', 'onaylandi'], hedef: 'geri_cekildi' },
  cikis: { kaynak: ['onaylandi'], hedef: 'yolda' },
  donus: { kaynak: ['yolda'], hedef: 'tamamlandi' },
};
const GOREV_DURUM_ADI: Readonly<Record<GorevDurumu, string>> = {
  bekliyor: 'bekleyen', onaylandi: 'onaylı', yolda: 'yoldaki', tamamlandi: 'tamamlanmış', reddedildi: 'reddedilmiş', geri_cekildi: 'geri çekilmiş',
};
const GOREV_KOMUT_ADI: Readonly<Record<GorevKomutu, string>> = {
  onayla: 'onaylanamaz', reddet: 'reddedilemez', 'geri-cek': 'geri çekilemez', cikis: 'çıkışı yazılamaz', donus: 'dönüşü yazılamaz',
};

export function gorevHedefi(komut: GorevKomutu): GorevDurumu {
  return GOREV_GECISLERI[komut].hedef;
}

export function gorevGecisReddi(durum: GorevDurumu, komut: GorevKomutu): string | null {
  if (GOREV_GECISLERI[komut].kaynak.includes(durum)) return null;
  return `${GOREV_DURUM_ADI[durum]} görev ${GOREV_KOMUT_ADI[komut]}.`.replace(/^./, (h) => h.toLocaleUpperCase('tr'));
}

// IDR-24: talep bugün ile 60 gün sonrası arasında açılır; dönüş gidişten önce olmaz; görev en çok 30 gün sürer.
export function gorevTarihReddi(
  g: { tarih: string; donusTarihi: string; cikisSaati?: string | null; donusSaati?: string | null }, bugun: string,
): { ileti: string; alan: string } | null {
  if (g.tarih < bugun) return { ileti: GOREV_TARIH_GECMIS, alan: 'tarih' };
  if (gunFarki(g.tarih, bugun) > GOREV_ILERI_GUN) return { ileti: GOREV_TARIH_ILERI, alan: 'tarih' };
  if (g.donusTarihi < g.tarih) return { ileti: DONUS_ONCE, alan: 'donusTarihi' };
  // IDR-24: saat isteğe bağlıdır; ikisi de yazılan aynı günlük görevde dönüş çıkıştan sonradır (SS:DD metni sırayla karşılaştırılır).
  if (g.tarih === g.donusTarihi && g.cikisSaati != null && g.donusSaati != null && g.donusSaati <= g.cikisSaati) {
    return { ileti: DONUS_SAATI_ONCE, alan: 'donusSaati' };
  }
  if (gunFarki(g.donusTarihi, g.tarih) > GOREV_EN_UZUN_GUN) return { ileti: GOREV_UZUN, alan: 'donusTarihi' };
  return null;
}

// IDR-25: pasif ya da serviste olan araç göreve verilmez; aynı araç kesişen tarihlerde iki onaylı ya da yoldaki görevde olmaz (çakışma sorguda).
export function aracVerilemezMi(durum: AracDurumu): boolean {
  return durum === 'pasif' || durum === 'serviste';
}
// 5104: aracın o gün sevkiyata verilmesini durduran hâl. Servisin bitiş günü tutulmadığından servisteki araç ileri günlere de verilmez;
// geçmiş gün değişmeyeceği için engel taşımaz. Saatli görev de bütün günü tutar.
export type AracEngeli = 'pasif' | 'serviste' | 'gorevde';
export function aracEngeli(durum: AracDurumu, gorevVar: boolean, gun: string, bugun: string): AracEngeli | null {
  if (gun < bugun) return null;
  if (durum === 'pasif' || durum === 'serviste') return durum;
  return gorevVar || (durum === 'gorevde' && gun === bugun) ? 'gorevde' : null;
}

export const MUAYENE_GECIYOR = 'Aracın muayenesi görev bitmeden sona eriyor; muayene tarihi Filo\'da güncellenmeden göreve verilmez.';
export const SIGORTA_GECIYOR = 'Aracın sigortası görev bitmeden sona eriyor; sigorta tarihi Filo\'da güncellenmeden göreve verilmez.';
// IDR-25: muayenesi ya da sigortası görevin son gününden önce biten araç göreve verilmez ve çıkamaz. Tarihi girilmemiş belge bilinmez,
// engel sayılmaz (Filo uyarısı yalnız girilen tarihten çıkar).
export function aracBelgeReddi(a: { muayeneTarihi: string | null; sigortaTarihi: string | null }, sonGun: string): string | null {
  if (a.muayeneTarihi !== null && a.muayeneTarihi < sonGun) return MUAYENE_GECIYOR;
  if (a.sigortaTarihi !== null && a.sigortaTarihi < sonGun) return SIGORTA_GECIYOR;
  return null;
}

// IDR-26: çıkış km'si aracın kayıtlı km'sinden, dönüş km'si çıkıştan küçük olmaz; ikisi de bir öncekinden en çok YOL_KM_EN_COK ilerler.
export const CIKIS_ERKEN = 'Görev günü gelmeden çıkış yazılmaz; görev tarihi değiştiyse talebi yeniden açın.';
// IDR-26: çıkış görevin gidiş gününden önce yazılmaz (erken yazılan çıkış aracı başka görevde gösterir). Geç çıkış serbesttir.
export function cikisGunuReddi(gorevTarihi: string, bugun: string): string | null {
  return bugun < gorevTarihi ? CIKIS_ERKEN : null;
}

export function cikisKmReddi(aracKm: number | null, km: number): string | null {
  if (aracKm === null) return null;
  return km < aracKm ? CIKIS_KM_GERI : km - aracKm > YOL_KM_EN_COK ? CIKIS_KM_ASIRI : null;
}
export function donusKmReddi(cikisKm: number, km: number): string | null {
  return km < cikisKm ? DONUS_KM_GERI : km - cikisKm > YOL_KM_EN_COK ? DONUS_KM_ASIRI : null;
}

export const MASRAF_YOK = 'Masraf kaydı bulunamadı.';
export const MASRAF_IPTALLI = 'Masraf kaydı zaten iptal edilmiş.';
export const MASRAF_GELECEK = 'Masraf tarihi bugünden ileri olamaz.';
export const TUTAR_GECERSIZ = 'Tutar sıfırdan büyük, en çok iki kuruş basamaklı olmalı.';
export const KDV_GECERSIZ = 'KDV sıfır ya da daha büyük, en çok iki kuruş basamaklı ve KDV dahil tutardan küçük olmalı.';

// IDR-27: tutar sıfırdan büyük, en çok iki kuruş basamaklı ve sınır içinde; masraf tarihi bugünden ileri değil.
// IDR-35 (2712 a): tutar KDV dahildir; KDV boş olabilir, yazılırsa sıfır ya da büyük, iki kuruş basamaklı ve tutardan küçüktür.
export function masrafReddi(g: { tutar: string; kdv?: string | null; tarih: string }, bugun: string): { ileti: string; alan: string } | null {
  if (g.tarih > bugun) return { ileti: MASRAF_GELECEK, alan: 'tarih' };
  if (g.tarih < TARIH_EN_ERKEN) return { ileti: TARIH_ESKI, alan: 'tarih' };
  if (!tutarGecerliMi(g.tutar, TUTAR_EN_COK)) return { ileti: TUTAR_GECERSIZ, alan: 'tutar' };
  return g.kdv === undefined || g.kdv === null || kdvGecerliMi(g.kdv, g.tutar) ? null : { ileti: KDV_GECERSIZ, alan: 'kdv' };
}

function kdvGecerliMi(kdv: string, tutar: string): boolean {
  const kurus = kdv.split('.')[1] ?? '';
  return !kdv.startsWith('-') && kurus.length <= 2 && Number(kdv) >= 0 && Number(kdv) < Number(tutar);
}

function tutarGecerliMi(tutar: string, enCok: string): boolean {
  const kurus = tutar.split('.')[1] ?? '';
  return !tutar.startsWith('-') && kurus.length <= 2 && Number(tutar) > 0 && Number(tutar) <= Number(enCok);
}

export const DEMIRBAS_YOK = 'Demirbaş bulunamadı.';
export const ZIMMET_YOK = 'Zimmet kaydı bulunamadı.';
export const DEGER_GECERSIZ = 'Değer sıfırdan büyük, en çok iki kuruş basamaklı olmalı.';
export const ZIMMETLENEMEZ = 'Yalnız boşta olan demirbaş zimmetlenir.';
export const ZIMMETLI_ELLE = 'Zimmetli demirbaşın durumu iadeyle değişir.';
export const HURDA_SON = 'Hurdaya ayrılmış demirbaşın durumu değişmez.';
export const VERILIS_GELECEK = 'Veriliş tarihi bugünden ileri olamaz.';
export const IADE_GELECEK = 'İade tarihi bugünden ileri olamaz.';
export const IADE_ONCE = 'İade tarihi veriliş tarihinden önce olamaz.';
export const ZIMMET_IADE_EDILMIS = 'Zimmet zaten iade alınmış.';
export const ZIMMET_BAGLI = 'Zimmet zaten bir kişiye bağlı.';

// Ekranda ve zimmet formunda görünen demirbaş numarası.
export const demirbasNo = (id: number): string => `DB-${String(id).padStart(5, '0')}`;

// IDR-29: değer yoksa null; varsa sıfırdan büyük, en çok iki kuruş basamaklı ve sınır içinde.
export function degerReddi(deger: string | null): string | null {
  return deger === null || tutarGecerliMi(deger, DEGER_EN_COK) ? null : DEGER_GECERSIZ;
}

// IDR-30: zimmetli durumu yalnız zimmet yazar ve iade bitirir; hurda son durumdur.
export function elleDurumReddi(mevcut: DemirbasDurumu, yeni: ElleDurum): string | null {
  if (mevcut === yeni) return null;
  if (mevcut === 'zimmetli') return ZIMMETLI_ELLE;
  if (mevcut === 'hurda') return HURDA_SON;
  return null;
}

export function zimmetlemeReddi(durum: DemirbasDurumu, verilis: string, bugun: string): { ileti: string; alan: string } | null {
  if (durum !== 'bosta') return { ileti: ZIMMETLENEMEZ, alan: 'kisiId' };
  if (verilis > bugun) return { ileti: VERILIS_GELECEK, alan: 'verilis' };
  if (verilis < TARIH_EN_ERKEN) return { ileti: TARIH_ESKI, alan: 'verilis' };
  return null;
}

// IDR-31: iade bugünden ileri ve verilişten önce olmaz; iade durumu demirbaşın yeni durumunu belirler.
export function iadeReddi(verilis: string | null, iade: string, bugun: string): string | null {
  if (iade > bugun) return IADE_GELECEK;
  if (verilis !== null && iade < verilis) return IADE_ONCE;
  return null;
}

export function iadeSonrasiDurum(iadeDurumu: IadeDurumu): DemirbasDurumu {
  return iadeDurumu === 'saglam' ? 'bosta' : iadeDurumu === 'hasarli' ? 'bakimda' : 'kayip';
}
