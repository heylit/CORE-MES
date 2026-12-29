// Saf iş kuralları; veritabanı ve saat yok. Kural numaraları KURAL-TEST.md'de testlerine bağlıdır.

import { createHash } from 'node:crypto';

export const PROJE_YOK = 'Proje bulunamadı.';
export const PROJE_ARSIVDE_DEGIL = 'Proje arşivde değil.';
export const KOD_KULLANILIYOR = 'Bu proje kodu kullanılıyor.';
export const FIRMA_YOK = 'Firma bulunamadı.';
export const FIRMA_PASIF = 'Pasif firma projeye seçilemez.';
export const SIPARIS_ONAYSIZ = 'Proje yalnız onaylı siparişten açılır.';
export const KOD_KALIBI_GECERSIZ = 'Ayarlardaki proje kodu kalıbı geçerli bir kod vermiyor (en çok 24 karakter; harf, rakam, nokta, alt çizgi, tire). Kalıbı Numara kuralları\'ndan düzeltin.';

// PRJ-51 (4612 a): kod öneki müşteri projesinde (PRJ) müşterinin kısaltması, öteki kategorilerde kategori kodudur. Müşteri
// projesinde kısaltma yoksa (firma yok) önek yoktur: null.
export function projeOneki(kategori: string, kisaltma: string | null): string | null {
  return kategori === 'PRJ' ? kisaltma : kategori;
}
// PRJ-52 (4612 a): yıllık genel proje yılda birdir; ikincisi açılmaz, var olan kullanılır.
export const genelVarIletisi = (kod: string): string => `Bu yılın genel projesi zaten açık: ${kod}. Onu kullanın.`;
// Yılın genel projesi talep için kendiliğinden açılır ve yeniden açılır; yıl sürerken kapatılırsa yeni sarf talebinin gideceği proje kalmazdı.
export const genelKapanmazIletisi = (kod: string): string => `${kod} bu yılın genel projesi; satın alma talepleri buna yazılıyor. Yıl bitince kapatabilirsiniz.`;
export const GENEL_KENDILIGINDEN_ACILDI = 'Satın alma talebi için kendiliğinden açıldı';
export const GENEL_YENIDEN_ACILMA_NOTU = 'Satın alma talebi için kendiliğinden yeniden açıldı.';
export const FIRMA_SIPARISTEN = 'Siparişe bağlı projenin firması siparişin firmasıdır; değiştirilemez.';

// PRJ-05: pasif firma yeni seçilemez; projenin zaten bağlı olduğu firma pasifleşse de proje onda kalabilir.
export function firmaReddi(
  firma: { var: boolean; aktif: boolean }, firmaId: number, mevcutFirmaId: number | null,
): string | null {
  if (!firma.var) return FIRMA_YOK;
  if (!firma.aktif && firmaId !== mevcutFirmaId) return FIRMA_PASIF;
  return null;
}

// 4612 (Risk D1 not 3): müşteri projesinin firması müşteri ya da hem müşteri hem tedarikçi türündedir.
export const MUSTERI_TURU_DEGIL = 'Müşteri projesinde firma müşteri türünde olmalı.';
export function musteriTuruReddi(tur: string | null): string | null {
  return tur === 'musteri' || tur === 'ikisi' ? null : MUSTERI_TURU_DEGIL;
}

// PRJ-54 (4612 a, tur 2): proje kendiliğinden iptal olmaz; sonucu bağlı en son tekliften türer. Arşivdeki teklif iptal sayılır.
const TEKLIF_SONUCLARI: Readonly<Record<string, string>> = {
  yeni: 'Teklif hazırlanıyor', verildi: 'Teklif verildi', revizyon: 'Revizyon istendi', kabul: 'Teklif kabul edildi', red: 'Teklif reddedildi', siparis: 'Siparişe döndü',
};
// 4612 a (D3c): siparişe dönmüş teklifin projesinde bütün siparişler iptalse sonuç "Sipariş iptal", numara siparişin.
export function teklifSonucu(
  t: { teklifNo: string; durum: string; arsivde: boolean; iptalSiparisNo?: string | null } | undefined,
): { metin: string; teklifNo: string } | null {
  if (t === undefined) return null;
  if (t.durum === 'siparis' && t.iptalSiparisNo != null) return { metin: 'Sipariş iptal', teklifNo: t.iptalSiparisNo };
  return { metin: t.arsivde && t.durum !== 'siparis' ? 'Teklif iptal' : (TEKLIF_SONUCLARI[t.durum] ?? t.durum), teklifNo: t.teklifNo };
}

// Aramada kod büyük harfle tutulur; ad büyük-küçük harf duyarsız aranır (SQL tarafı ILIKE).
export function aramaKalibi(ara: string | undefined): string | null {
  const m = ara?.trim();
  if (!m) return null;
  return `%${m.replace(/[\\%_]/g, (k) => `\\${k}`)}%`;
}

// PRJ-07 (4612 a ile daraldı): proje siparişsiz açılır; sipariş seçilirse yalnız onaylı sipariş bağlanır.
export function siparisReddi(durum: string): string | null {
  return durum === 'onayli' ? null : SIPARIS_ONAYSIZ;
}

// PRJ-08: siparişe bağlı projenin firması siparişten gelir ve düzenlemede değişmez.
export function siparisFirmasiReddi(siparisId: number | null, mevcutFirmaId: number | null, yeniFirmaId: number | null): string | null {
  if (siparisId === null) return null;
  return yeniFirmaId === mevcutFirmaId ? null : FIRMA_SIPARISTEN;
}

// PRJ-09: bütçeyi yalnız maliyet gören yazar; görmeyenin gövdesindeki bütçe yok sayılır ve var olan değer kalır. Tutar varsa
// para birimi verilmediğinde TRY'dir, tutar yoksa para birimi de yoktur.
export interface Butce { butceTutari: string | null; butceParaBirimi: string | null }
// PRJ-16: düzenlemede gönderilmeyen tutar (`undefined`) var olanı korur; `null` siler.
export function butce(gorur: boolean, tutar: string | null | undefined, paraBirimi: string | null | undefined, mevcut: Butce | null): Butce {
  if (!gorur || tutar === undefined) return mevcut ?? { butceTutari: null, butceParaBirimi: null };
  if (tutar === null) return { butceTutari: null, butceParaBirimi: null };
  return { butceTutari: tutar, butceParaBirimi: paraBirimi ?? 'TRY' };
}

// --- Proje yönetimi (890 c) ---

export const STATU_YOK = 'Statü bulunamadı.';
export const STATU_ETKIN_DEGIL = 'Bu statü artık seçilemiyor.';
export const SERBEST_STATU_KAPALI = 'Statü yalnız listeden seçilebilir.';
export const PROJE_KAPALI = 'Tamamlanmış ya da iptal edilmiş projede görev ve kilometre taşı yazılmaz.';
export const KILOMETRE_TASI_YOK = 'Kilometre taşı bulunamadı.';
// 3905: başkasının görevi de bu iletiyi alır; görevin varlığı sızmaz.
export const GOREV_YOK = 'Görev bulunamadı ya da sana görünmüyor.';
export const TABAN_AYNI = 'Yeni taban tarih eskisiyle aynı.';
export const BITTI_GERCEK_BITIS = 'Biten görevin gerçekleşen bitiş tarihi zorunlu.';
export const GERCEK_BASLANGIC_GEREKLI = 'Gerçekleşen bitiş için gerçekleşen başlangıç da gerekli.';
export const GERCEK_SIRASI = 'Gerçekleşen bitiş başlangıçtan önce olamaz.';
export const ONCEKI_DONGU = 'Önce bitmesi gereken görev zinciri kendine dönüyor.';

// PRJ-11: listeden seçilen statü var ve etkin olmalı; elle yazılan statü yalnız ayar açıkken kabul edilir.
export function statuReddi(
  g: { statuId: number | null; metin: string | null }, statu: { etkin: boolean } | null, serbestIzin: boolean,
): { ileti: string; alan: string } | null {
  if (g.statuId !== null) {
    if (statu === null) return { ileti: STATU_YOK, alan: 'statuId' };
    if (!statu.etkin) return { ileti: STATU_ETKIN_DEGIL, alan: 'statuId' };
    return null;
  }
  return serbestIzin ? null : { ileti: SERBEST_STATU_KAPALI, alan: 'metin' };
}

// PRJ-17: kapanmış (tamamlandı ya da iptal) proje gerekçesiz yeniden aktife alınmaz; açılış statü geçmişine bu adla yazılır.
export const YENIDEN_ACILDI = 'Yeniden açıldı';
export const YENIDEN_ACMA_GEREKCESI = 'Kapanmış projeyi yeniden açmak için gerekçe yazın.';
export function yenidenAcmaMi(eski: string, yeni: string): boolean {
  return eski !== 'aktif' && yeni === 'aktif';
}
export function yenidenAcmaReddi(eski: string, yeni: string, gerekce: string | null): string | null {
  return yenidenAcmaMi(eski, yeni) && gerekce === null ? YENIDEN_ACMA_GEREKCESI : null;
}

// PRJ-59 (4872 madde 16 a): kapanan projenin açık görevi kimsenin listesinde görünmez. Kişi bunları gerekçeyle iptal edip kapatır ya da
// projeyi açık bırakır; sessiz kapanış yoktur. İptal edilen proje bunun dışındadır (3302 c: görevler olduğu gibi kalır).
// Kişi yalnız gördüğü görevleri iptal eder: açık görevler formdakinden farklıysa kapanış durur.
export const KAPANISTA_GOREV_DEGISTI = 'Açık görevler bu sırada değişti; listeye yeniden bakıp kaydedin.';
export const acikGorevDamgasi = (idler: readonly number[]): string =>
  createHash('sha256').update([...idler].sort((a, b) => a - b).join(',')).digest('hex');
export const tamamlaniyorMu = (eski: string, yeni: string): boolean => eski !== 'tamamlandi' && yeni === 'tamamlandi';
export function acikGorevReddi(acik: number, gerekce: string | null, enAz: number): string | null {
  if (acik === 0 || (gerekce !== null && gerekce.length >= enAz)) return null;
  return gerekce === null
    ? `Projede ${String(acik)} açık görev var. İptal edip kapatmak için gerekçe yazın ya da projeyi açık bırakın.`
    : `Gerekçe en az ${String(enAz)} karakter olmalı.`;
}

// PRJ-15: görev ve kilometre taşı yalnız aktif projede yazılır; statü her durumda yazılır (kapanış notu için).
export function projeAcikReddi(durum: string): string | null {
  return durum === 'aktif' ? null : PROJE_KAPALI;
}

// PRJ-12: görevin gerçekleşen tarihleri ve durumu tutarlı olmalı. "Bitti" gerçekleşen bitiş ister ve ilerlemeyi 100'e çeker;
// geri açılan görevde ilerleme kişinin yazdığıdır.
export function gorevDurumuDuzelt(g: {
  durum: string; ilerleme: number; gercekBaslangic: string | null; gercekBitis: string | null;
}): { ilerleme: number } | { ileti: string; alan: string } {
  if (g.gercekBitis !== null && g.gercekBaslangic === null) return { ileti: GERCEK_BASLANGIC_GEREKLI, alan: 'gercekBaslangic' };
  if (g.gercekBitis !== null && g.gercekBaslangic !== null && g.gercekBitis < g.gercekBaslangic) return { ileti: GERCEK_SIRASI, alan: 'gercekBitis' };
  if (g.durum === 'bitti') return g.gercekBitis === null ? { ileti: BITTI_GERCEK_BITIS, alan: 'gercekBitis' } : { ilerleme: 100 };
  return { ilerleme: g.ilerleme };
}

// PRJ-12: "önce bitmesi gereken" zinciri döngü kuramaz. `oncekiler` projedeki görev -> önceki görev eşlemesidir (yazılacak bağ hariç).
export function oncekiDonguVarMi(gorevId: number, oncekiId: number | null, oncekiler: ReadonlyMap<number, number | null>): boolean {
  const gorulen = new Set<number>();
  for (let s: number | null = oncekiId; s !== null; s = oncekiler.get(s) ?? null) {
    if (s === gorevId) return true;
    if (gorulen.has(s)) return false;
    gorulen.add(s);
  }
  return false;
}

// PRJ-13: taban tarih yalnız gerekçeyle ve gerçekten değişince yenilenir.
export function tabanReddi(eski: string, yeni: string): string | null {
  return eski === yeni ? TABAN_AYNI : null;
}

// PRJ-14: proje ilerlemesi, iptal dışındaki görevlerin plan süresi (gün, uçlar dahil) ağırlıklı ortalaması; görev yoksa null.
export function projeIlerlemesi(gorevler: readonly { durum: string; ilerleme: number; planBaslangic: string; planBitis: string }[]): number | null {
  let agirlik = 0;
  let toplam = 0;
  for (const g of gorevler) {
    if (g.durum === 'iptal') continue;
    const gun = Math.round((Date.parse(`${g.planBitis}T00:00:00Z`) - Date.parse(`${g.planBaslangic}T00:00:00Z`)) / 864e5) + 1;
    agirlik += gun;
    toplam += gun * g.ilerleme;
  }
  return agirlik === 0 ? null : Math.round(toplam / agirlik);
}

// PRJ-18 (3244 b): siparişten açılan projede bitiş girilmezse ya da siparişin terminine eşitse bitiş termindir ve ona bağlı kalır;
// başka tarih girilirse bağsızdır. Başlangıç terminden sonraysa bitiş boş ve bağsız kalır (PRJ-04 bozulmaz).
export function acilisBitisi(girilen: string | null, baslangic: string | null, termin: string | null): { bitis: string | null; bagli: boolean } {
  if (girilen !== null && girilen !== termin) return { bitis: girilen, bagli: false };
  // 4763: terminsiz siparişte bitiş boş ve bağlıdır; siparişin termini girilince dolar.
  if (termin !== null && baslangic !== null && baslangic > termin) return { bitis: girilen, bagli: false };
  return { bitis: termin, bagli: true };
}

// --- 4020 c: projeye birden çok sipariş ---
export const SIPARIS_EKLENMEZ_ONAYSIZ = 'Projeye yalnız onaylı sipariş eklenir.';
export const SIPARIS_ZATEN_BAGLI = 'Sipariş bu projeye zaten bağlı.';
export const SIPARIS_FIRMASI_FARKLI = 'Sipariş projenin firmasına ait değil.';
export const KAPALI_PROJE_SIPARISI = 'Kapanmış projenin siparişleri değişmez.';
export const ANA_SIPARIS_CIKMAZ = 'Projenin ana siparişi çıkarılamaz.';
export const EMIRLI_SIPARIS_CIKMAZ = 'Bu siparişin kalemlerine bağlı üretim emri var; sipariş çıkarılamaz.';
export const SIPARIS_BAGLI_DEGIL = 'Sipariş bu projeye bağlı değil.';

// Eklenen sipariş onaylıdır ve projeyle aynı firmanındır. 4612 a: kalemleri ayrı projelerde olabildiği için sipariş birden çok aktif projeye bağlanır.
export function siparisEkleReddi(
  p: { durum: string; firmaId: number | null; siparisIdleri: readonly number[] }, s: { id: number; durum: string; firmaId: number | null },
): string | null {
  if (p.durum !== 'aktif') return KAPALI_PROJE_SIPARISI;
  if (p.siparisIdleri.includes(s.id)) return SIPARIS_ZATEN_BAGLI;
  if (s.durum !== 'onayli') return SIPARIS_EKLENMEZ_ONAYSIZ;
  return p.firmaId === null || p.firmaId !== s.firmaId ? SIPARIS_FIRMASI_FARKLI : null;
}

// Ana sipariş (açılış siparişi) çıkmaz; sonradan eklenen sipariş, kalemlerine bağlı emir yoksa çıkar.
export function siparisCikarReddi(
  p: { durum: string; siparisId: number | null; siparisIdleri: readonly number[] }, siparisId: number, emirli: boolean,
): string | null {
  if (p.durum !== 'aktif') return KAPALI_PROJE_SIPARISI;
  if (!p.siparisIdleri.includes(siparisId)) return SIPARIS_BAGLI_DEGIL;
  if (p.siparisId === siparisId) return ANA_SIPARIS_CIKMAZ;
  return emirli ? EMIRLI_SIPARIS_CIKMAZ : null;
}

// Bitiş termine bağlıysa projenin bütün siparişlerinin en geç terminidir; sipariş yoksa null.
export function enGecTermin(terminler: readonly (string | null)[]): string | null {
  return terminler.reduce<string | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null);
}

export const SIPARISSIZ_BAGLANMAZ = 'Bu proje siparişten açılmadı; bitiş bir termine bağlanamaz.';
export const TERMINSIZ_BAGLANMAZ = 'Siparişin termini boş; bitiş bağlanamaz.';
export const KAPALI_BAGLANMAZ = 'Kapanmış projenin bitişi termine bağlanmaz.';
export const BASLANGIC_TERMINDEN_SONRA = 'Başlangıç sipariş termininden sonra; bitiş termine bağlanamaz.';
// PRJ-18: bitiş yalnız siparişten açılan aktif projede ve başlangıç terminden sonra değilse yeniden bağlanır.
export function bitisBaglaReddi(p: { siparisId: number | null; durum: string; baslangic: string | null }, termin: string | null): string | null {
  if (p.siparisId === null) return SIPARISSIZ_BAGLANMAZ;
  if (p.durum !== 'aktif') return KAPALI_BAGLANMAZ;
  if (termin === null) return TERMINSIZ_BAGLANMAZ;
  return p.baslangic !== null && p.baslangic > termin ? BASLANGIC_TERMINDEN_SONRA : null;
}

// --- 3269: görev atama, akış ve şablon ---

export const GOREV_KAPALI = 'Bitmiş ya da iptal edilmiş görev işlenmez.';
export const USTLENILEMEZ = 'Bu görev rolüne açık değil.';
export const BASKASI_USTLENDI = 'Bu görevi başka biri üstlendi.';
export const SANA_ATANMADI = 'Bu görev sana atanmadı.';
export const BASLANAMAZ = 'Görev yalnız "Yapılacak" ya da "Bekliyor" iken başlar.';
export const BITIRILEMEZ = 'Görev kontrolde, bitmiş ya da iptal; yeniden bitirilemez.';
export const KONTROLDE_DEGIL = 'Görev kontrolde değil.';
export const CEVRILEMEZ = 'Kontrolde, bitmiş ya da iptal edilmiş görev geri çevrilmez.';
export const KONTROLUN_DEGIL = 'Bu görevin kontrolü sana atanmadı.';
export const KENDI_ISIN = 'Kendi yaptığın görevi kontrol edemezsin.';
export const KONTROLLU_DURUM = 'Kontrol edeni olan görev düzenlemeyle bitmez ya da kontrole geçmez; yapan "Bitti" der, kontrol eden onaylar.';
export const KONTROLSUZ_KONTROLDE = 'Kontrol edeni olmayan görev kontrole geçmez.';
export const SABLON_YOK = 'Şablon bulunamadı.';
export const SABLON_KAPALI = 'Bu şablon kapatılmış; seçilemez.';
export const ONCEKI_KALEM_SIRASI = 'Önceki görev listede bu görevden önce olmalı.';

// Kontrol bu kadar gün kontrolde kalırsa (ya da asıl kontrol eden işi yapan kişiyse) yedek kontrol eden de onaylar (3269 V9).
export const YEDEK_GUN = 2;

export interface GorevAtamasi {
  durum: string;
  sorumluKisiId: number | null;
  yapanRolId: number | null;
  kontrolKisiId: number | null;
  kontrolRolId: number | null;
  yedekKontrolKisiId: number | null;
  yedekKontrolRolId: number | null;
}
export interface Isleyen { kisiId: number; rolIdleri: readonly number[] }

// 4141 a: şablonda (ve dağıtımda) rol ile o rolden kişi birlikte seçilebilir. Kişi varsa görev kişiye gider ve rol üstlenilen rol olarak
// kalır: kişi geri çevirince görev rolün havuzuna düşer. Kontrol eden kişi seçiliyse kontrolü yalnız o yapar; rol yalnız seçimi süzer.
export interface SablonAtamasi { yapanKisiId: number | null; yapanRolId: number | null; kontrolKisiId: number | null; kontrolRolId: number | null }
export function gorevAtamasiCoz(a: SablonAtamasi): {
  sorumluKisiId: number | null; yapanRolId: number | null; ustlenilenRolId: number | null; kontrolKisiId: number | null; kontrolRolId: number | null;
} {
  const kisili = a.yapanKisiId !== null;
  return {
    sorumluKisiId: a.yapanKisiId, yapanRolId: kisili ? null : a.yapanRolId, ustlenilenRolId: kisili ? a.yapanRolId : null,
    kontrolKisiId: a.kontrolKisiId, kontrolRolId: a.kontrolKisiId !== null ? null : a.kontrolRolId,
  };
}
// 4141: kabul süresi yalnız rol ve rolden kişi birlikte seçiliyken işler; son gün açılış günü + gün (takvim günü). Kişi bu gün bitene
// kadar başlatmazsa görev rolün havuzuna düşer.
export function kabulSonu(a: Pick<SablonAtamasi, 'yapanKisiId' | 'yapanRolId'>, kabulGun: number | null | undefined, bugun: string): string | null {
  if (kabulGun === null || kabulGun === undefined || a.yapanKisiId === null || a.yapanRolId === null) return null;
  return tarihEkle(bugun, kabulGun);
}
export const ROLDE_DEGIL = 'Seçilen kişi seçilen rolde değil; rolden bir kişi seçin ya da kişiyi boş bırakın.';
// Rol ve kişi birlikte seçiliyse kişi o rolde olmalı (kayıt anında; sonradan rolden çıkarsa görev yine kişidedir).
export function rolKisiReddi(kisiId: number | null, rolId: number | null, roldekiler: ReadonlySet<number>): string | null {
  return kisiId === null || rolId === null || roldekiler.has(kisiId) ? null : ROLDE_DEGIL;
}

export const kontrolluMu = (g: Pick<GorevAtamasi, 'kontrolKisiId' | 'kontrolRolId'>): boolean => g.kontrolKisiId !== null || g.kontrolRolId !== null;
export const kapaliMi = (durum: string): boolean => durum === 'bitti' || durum === 'iptal';
// 3303-1 c: görev silinmez, iptal edilir; iptal görev listede kalır, proje ilerlemesine sayılmaz (PRJ-14). Kontrolde bekleyen de
// iptal edilebilir: iptal onay değildir, görevi bitmiş saymaz.
export const IPTAL_EDILEMEZ = 'Bitmiş ya da zaten iptal edilmiş görev iptal edilemez.';
export const iptalReddi = (durum: string): string | null => (kapaliMi(durum) ? IPTAL_EDILEMEZ : null);
// 3642: "Bu emirde gerekmez" işareti. Başlamamış (yapılacak), sürmekte olan ve bekleyen görev işaretle iptal olur; kontrolde ya da bitmiş görevi olan
// (emir, madde) işaretlenmez. İptal olan görevin geçmişine gerekçe bu önekle yazılır (önek + gerekçe 500 karakteri aşmaz: gerekçe en çok 450).
export const GEREKMEZ_ONEKI = 'Bu emirde gerekmez: ';
export const GEREKMEZ_KONTROLDE = 'Bu maddenin kontrolde ya da bitmiş görevi var; "Bu emirde gerekmez" işareti konamaz.';
export const GEREKMEZ_ZATEN = 'Bu madde bu emirde zaten "gerekmez" diye işaretli.';
export const GEREKMEZ_YOK = 'Bu madde bu emirde "gerekmez" diye işaretli değil.';
const GEREKMEZ_IPTAL_EDILEBILIR: ReadonlySet<string> = new Set(['yapilacak', 'suruyor', 'bekliyor']);
export const gerekmezReddi = (durumlar: readonly string[]): string | null => (durumlar.every((d) => GEREKMEZ_IPTAL_EDILEBILIR.has(d)) ? null : GEREKMEZ_KONTROLDE);
const rolde = (rolId: number | null, k: Isleyen): boolean => rolId !== null && k.rolIdleri.includes(rolId);

// Üstlenme: kişiye atanmamış, kişinin rolüne açık, kapanmamış ve kontrolde olmayan görev. Zaten kendisindeyse red yoktur (servis yazmaz).
export function ustlenReddi(g: GorevAtamasi, k: Isleyen): string | null {
  if (kapaliMi(g.durum) || g.durum === 'kontrolde') return GOREV_KAPALI;
  if (g.sorumluKisiId !== null) return g.sorumluKisiId === k.kisiId ? null : BASKASI_USTLENDI;
  return rolde(g.yapanRolId, k) ? null : USTLENILEMEZ;
}

// Başlatma ve bitirme yalnız göreve atanmış kişinin işidir; rol görevi önce üstlenilir.
export function baslaReddi(g: GorevAtamasi, k: Isleyen): string | null {
  if (g.sorumluKisiId !== k.kisiId) return SANA_ATANMADI;
  return g.durum === 'yapilacak' || g.durum === 'bekliyor' ? null : BASLANAMAZ;
}

// Bitirme: kontrollü görev kontrole geçer, kontrolsüz görev biter.
export function bitirSonucu(g: GorevAtamasi, k: Isleyen): { durum: 'kontrolde' | 'bitti' } | { ileti: string } {
  if (g.sorumluKisiId !== k.kisiId) return { ileti: SANA_ATANMADI };
  if (g.durum === 'kontrolde' || kapaliMi(g.durum)) return { ileti: BITIRILEMEZ };
  return { durum: kontrolluMu(g) ? 'kontrolde' : 'bitti' };
}

// 3458-4 a: görevi yalnız ona atanmış kişi geri çevirir; kontrolde ve kapanmış görev çevrilmez (iş teslim edilmiştir).
export function cevirReddi(g: GorevAtamasi, k: Isleyen): string | null {
  if (g.sorumluKisiId !== k.kisiId) return SANA_ATANMADI;
  return g.durum === 'kontrolde' || kapaliMi(g.durum) ? CEVRILEMEZ : null;
}

// 4974 PRO-6: yapan ile kontrol eden aynı kişiyse ve onaylayacak başka yedek yoksa görev "Kontrolde" kalır, kimse kapatamaz.
export const KENDI_KONTROLU = 'Yapan kişi kendi işini onaylayamaz; başka bir kontrol eden ya da yedek kontrol eden seçin.';
export function kendiKontroluMu(g: Pick<GorevAtamasi, 'sorumluKisiId' | 'kontrolKisiId' | 'yedekKontrolKisiId' | 'yedekKontrolRolId'>): boolean {
  if (g.sorumluKisiId === null || g.kontrolKisiId !== g.sorumluKisiId) return false;
  return g.yedekKontrolRolId === null && (g.yedekKontrolKisiId === null || g.yedekKontrolKisiId === g.sorumluKisiId);
}

// Onay ve geri gönderme: kontrol eden kişi ya da rolündeki kişi. İşi bitiren kişi (son "bitti" olayı) ve göreve atanmış yapan
// kontrol edemez. Yedek kontrol eden yalnız asıl kontrol eden işi bitiren kişiyse ya da görev YEDEK_GUN gündür kontroldeyse onaylar.
export function kontrolReddi(g: GorevAtamasi, k: Isleyen, bitirenId: number | null, kontroldeGun: number): string | null {
  if (g.durum !== 'kontrolde') return KONTROLDE_DEGIL;
  if (k.kisiId === bitirenId || k.kisiId === g.sorumluKisiId) return KENDI_ISIN;
  const asil = g.kontrolKisiId === k.kisiId || rolde(g.kontrolRolId, k);
  if (asil) return null;
  const yedek = g.yedekKontrolKisiId === k.kisiId || rolde(g.yedekKontrolRolId, k);
  const asilYapan = g.kontrolKisiId !== null && g.kontrolKisiId === bitirenId;
  return yedek && (asilYapan || kontroldeGun >= YEDEK_GUN) ? null : KONTROLUN_DEGIL;
}

// Düzenleme ucu (görev yazan) kontrollü görevi bitiremez ve kontrole sokamaz: dört göz atlanmasın (Risk 3269 K2). Durumu
// değişmeyen görev olduğu gibi kalır; kontrolsüz görev kontrole geçmez.
export function duzenlemeDurumReddi(eski: string, yeni: string, kontrollu: boolean): string | null {
  if (yeni === eski) return null;
  if (yeni === 'kontrolde') return kontrollu ? KONTROLLU_DURUM : KONTROLSUZ_KONTROLDE;
  if (yeni === 'bitti' && kontrollu) return KONTROLLU_DURUM;
  return null;
}

// 4973: toplantı aksiyonu "bitti" denince görevi de biter; kontrol edeni olan görev bu yoldan bitmez (dört göz atlanmasın).
export const TOPLANTI_GOREVI_KONTROLLU = 'Bu aksiyonun görevi kontrol ister; görev onaylanınca aksiyon kendiliğinden biter.';
export const toplantidanBitirmeReddi = (g: Pick<GorevAtamasi, 'kontrolKisiId' | 'kontrolRolId'> & { durum: string }): string | null =>
  (kontrolluMu(g) || g.durum === 'kontrolde' ? TOPLANTI_GOREVI_KONTROLLU : null);
// Projesiz görevin proje yönetiminde yeri yoktur: yanlış basılan "Bitti" yalnız toplantıdan geri alınır. Kontrolden geçmiş iş toplantıdan açılmaz.
export const toplantidanAcilirMi = (g: Pick<GorevAtamasi, 'kontrolKisiId' | 'kontrolRolId'> & { projeId: number | null }): boolean =>
  g.projeId === null && !kontrolluMu(g);

export const KONTROLDE_ATAMA = 'Kontrol bekleyen görevin kontrol edeni ve yedeği değişmez; önce onaylanmalı ya da geri gönderilmeli.';
type KontrolAtamasi = { kontrolKisiId: number | null; kontrolRolId: number | null; yedekKontrolKisiId: number | null; yedekKontrolRolId: number | null };
// K2: kontrolü kimin yapacağı iş bittikten sonra seçilmez; kontrolde bekleyen görevde kontrol eden ve yedeği sabittir.
export function kontroldeAtamaReddi(durum: string, eski: KontrolAtamasi, yeni: KontrolAtamasi): string | null {
  if (durum !== 'kontrolde') return null;
  const degisti = eski.kontrolKisiId !== yeni.kontrolKisiId || eski.kontrolRolId !== yeni.kontrolRolId
    || eski.yedekKontrolKisiId !== yeni.yedekKontrolKisiId || eski.yedekKontrolRolId !== yeni.yedekKontrolRolId;
  return degisti ? KONTROLDE_ATAMA : null;
}

// Kişinin bu görevde açılan düğmeleri (ekran); yazma aynı kurallarla ayrıca denetlenir.
export function gorevIzinleri(
  g: GorevAtamasi, k: Isleyen, islem: { isle: boolean; kontrol: boolean }, bitirenId: number | null, kontroldeGun: number,
): { ustlenebilir: boolean; baslayabilir: boolean; bitirebilir: boolean; onaylayabilir: boolean; geriCevirebilir: boolean } {
  return {
    ustlenebilir: islem.isle && g.sorumluKisiId === null && ustlenReddi(g, k) === null,
    baslayabilir: islem.isle && baslaReddi(g, k) === null,
    bitirebilir: islem.isle && !('ileti' in bitirSonucu(g, k)),
    onaylayabilir: islem.kontrol && kontrolReddi(g, k, bitirenId, kontroldeGun) === null,
    geriCevirebilir: islem.isle && cevirReddi(g, k) === null,
  };
}

// Proje görevlerim: kişinin göreve göre yeri. Kontrolündeki görev önce gelir; kişinin bitirdiği ve kontrolde bekleyen görev bilgi içindir.
export function gorevlerimTuru(
  g: GorevAtamasi, k: Isleyen, bitirenId: number | null, kontroldeGun: number,
): 'bana' | 'rolume' | 'kontrolumde' | 'yaptim' | null {
  if (kapaliMi(g.durum)) return null;
  if (g.durum === 'kontrolde') {
    if (kontrolReddi(g, k, bitirenId, kontroldeGun) === null) return 'kontrolumde';
    return g.sorumluKisiId === k.kisiId || bitirenId === k.kisiId ? 'yaptim' : null;
  }
  if (g.sorumluKisiId === k.kisiId) return 'bana';
  return g.sorumluKisiId === null && rolde(g.yapanRolId, k) ? 'rolume' : null;
}

// 3905-2 a, 3905-3 a: kişinin kendi görevi; başkasının görevini yalnız `projeler.gorev-tumu` görür. Durumdan bağımsızdır (biten ve iptal
// edilen de kendisinindir). Role atanan görev, biri üstlense de o roldeki herkesindir.
export function kendiGoreviMi(g: GorevAtamasi & { olusturanId: number }, k: Isleyen, isledi: boolean): boolean {
  if (isledi || g.olusturanId === k.kisiId) return true;
  if (g.sorumluKisiId === k.kisiId || g.kontrolKisiId === k.kisiId || g.yedekKontrolKisiId === k.kisiId) return true;
  return rolde(g.yapanRolId, k) || rolde(g.kontrolRolId, k) || rolde(g.yedekKontrolRolId, k);
}

const GUN_MS = 864e5;
const tarihEkle = (tarih: string, gun: number): string => new Date(Date.parse(`${tarih}T00:00:00Z`) + gun * GUN_MS).toISOString().slice(0, 10);

// Şablon kalemi tarihleri: dayanak proje başlangıcı ya da bitişi (termin); proje tarihi yoksa bugün. Başlangıç + gün, süre uçlar dahil.
// 4205 D4: 'sop' APQP SOP tarihinden, 'ppap' PPAP sunumundan (yoksa SOP'tan) sayar; ikisi de yoksa termin gibi davranır.
export function sablonTarihleri(
  k: { dayanak: 'baslangic' | 'termin' | 'sop' | 'ppap'; gun: number; sureGun: number },
  proje: { baslangic: string | null; bitis: string | null; sop?: string | null; ppap?: string | null }, bugun: string,
): { planBaslangic: string; planBitis: string } {
  const termin = proje.bitis ?? proje.baslangic ?? bugun;
  const temel = k.dayanak === 'baslangic' ? proje.baslangic ?? bugun
    : k.dayanak === 'sop' ? proje.sop ?? termin
      : k.dayanak === 'ppap' ? proje.ppap ?? proje.sop ?? termin
        : termin;
  const planBaslangic = tarihEkle(temel, k.gun);
  return { planBaslangic, planBitis: tarihEkle(planBaslangic, k.sureGun - 1) };
}

// --- 3458: görevin içi (yapılacak adımlar, kanıt, not) ---

export const ADIM_EN_COK = 50;
export const ADIM_YOK = 'Adım bulunamadı.';
export const ADIM_SINIRI = `Bir görevde en çok ${ADIM_EN_COK} adım olur.`;
export const HAZIRLIK_ADIMI_SILINMEZ = 'İş emri adımı silinmez: görev emrin iş emirlerinden oluşur.';
export const ADIM_ISARETLI_SILINMEZ = 'İşaretlenmiş adım silinmez; önce işareti kaldır.';
export const ICERIK_KAPALI = 'Kontrolde, bitmiş ya da iptal edilmiş görevin adımı ve kanıtı değişmez.';
export const KANIT_YOK = 'Kanıt bu göreve bağlı değil.';
export const KANIT_GEREKLI = 'Bu görev kanıt ister: bitirmeden önce fotoğraf ya da PDF ekle.';
// Kanıt fotoğraf ya da PDF'tir; boyut sınırı Kalite Merkezi ekleriyle aynı (20 MB).
export const KANIT_TURLERI = ['jpeg', 'png', 'webp', 'pdf'] as const;
export const KANIT_AZAMI_BAYT = 20 * 1024 * 1024;
export const kanitKaydi = (gorevId: number): string => `gorev:${gorevId}`;

// Adımı işaretleyen ve kanıtı ekleyen ya da kaldıran, göreve atanmış yapandır; rol görevi önce üstlenilir. Kontrole giden, biten
// ve iptal edilen görevin içeriği değişmez: kontrol edenin gördüğü kanıt onaydan sonra kalkmaz (Risk 3458 K3).
export function icerikReddi(g: Pick<GorevAtamasi, 'durum' | 'sorumluKisiId'>, k: Isleyen): string | null {
  if (g.durum === 'kontrolde' || kapaliMi(g.durum)) return ICERIK_KAPALI;
  return g.sorumluKisiId === k.kisiId ? null : SANA_ATANMADI;
}

// Adım listesini görev yazan ya da göreve atanmış yapan değiştirir; görev açıkken.
export function adimListesiReddi(g: Pick<GorevAtamasi, 'durum' | 'sorumluKisiId'>, k: Isleyen, gorevYazar: boolean): string | null {
  if (g.durum === 'kontrolde' || kapaliMi(g.durum)) return ICERIK_KAPALI;
  return gorevYazar || g.sorumluKisiId === k.kisiId ? null : SANA_ATANMADI;
}

// Adımı olan görevde ilerleme işaretli adımların payıdır; adımsız görevde kişinin yazdığı kalır.
export function adimIlerlemesi(toplam: number, yapilan: number, elle: number): number {
  return toplam === 0 ? elle : Math.round((100 * yapilan) / toplam);
}

// Bitirme kanıt ister mi: zorunlu görevde en az bir kanıt bağlı olmalı (görev kilitliyken sayılır).
export const kanitReddi = (zorunlu: boolean, kanitSayisi: number): string | null => (zorunlu && kanitSayisi === 0 ? KANIT_GEREKLI : null);
// 4205 D3 (KURGU 7.2, Risk D2-1): APQP satırına bağlı görev belge numarası yazılmadan bitmez; satır belgesiz kapanmaz.
export const APQP_BELGE_GEREKLI = 'APQP belgesinin numarası yazılmadan görev bitmez.';
export const apqpBelgeReddi = (g: { apqp_teslimat: string | null; kanit_no: string | null }): string | null =>
  (g.apqp_teslimat !== null && g.kanit_no === null ? APQP_BELGE_GEREKLI : null);

// 3611: hazırlık kaleminin bir emirde nereye görev açacağı. İş emri düzeyindeki madde, kalemin kendi adımı yoksa ve iş emri sayısı adım
// sınırını aşmıyorsa emir başına TEK görev olur ve iş emirleri onun adımıdır; aksi hâlde (adımlı kalem, çok iş emri) eski biçim sürer:
// iş emri başına görev. Hedef iş emirleri tek bu yerde hesaplanır; sonraki süzgeçler (şablon koşulu, kalemde operasyon süzgeci) buradan geçer.
export interface HedefYeri { isEmriId: number | null; ek: string; adimlar: readonly { isEmriId: number; ad: string }[] }
// 3611-1: kalemin süzgeci. Boş ya da verilmemiş liste "hepsi" demektir (var olan kalemler böyledir).
export interface KalemSuzgeci { emirTurleri?: readonly string[] | undefined; operasyonTipleri?: readonly number[] | undefined }
export const emirTuruUyar = (s: KalemSuzgeci | undefined, emirTuru: string | undefined): boolean =>
  s?.emirTurleri === undefined || s.emirTurleri.length === 0 || emirTuru === undefined || s.emirTurleri.includes(emirTuru);
export const operasyonTipiUyar = (s: KalemSuzgeci | undefined, tip: number | undefined): boolean =>
  s?.operasyonTipleri === undefined || s.operasyonTipleri.length === 0 || (tip !== undefined && s.operasyonTipleri.includes(tip));
export interface HedefIsEmri { id: number; opNo: number; operasyonTipiId?: number | undefined }
export function hedefYerleri(
  h: { emirNo: string; emirTuru?: string | undefined; isEmirleri: readonly HedefIsEmri[] }, isEmriDuzeyi: boolean, kalemAdimli: boolean, suzgec?: KalemSuzgeci,
): HedefYeri[] {
  if (!emirTuruUyar(suzgec, h.emirTuru)) return [];
  if (!isEmriDuzeyi || h.isEmirleri.length === 0) return [{ isEmriId: null, ek: h.emirNo, adimlar: [] }];
  const kalan = h.isEmirleri.filter((ie) => operasyonTipiUyar(suzgec, ie.operasyonTipiId));
  if (kalan.length === 0) return [];
  const adlandir = (ie: { id: number; opNo: number }) => ({ isEmriId: ie.id, ad: `${h.emirNo} / ${String(ie.opNo)}` });
  if (!kalemAdimli && kalan.length <= ADIM_EN_COK) return [{ isEmriId: null, ek: h.emirNo, adimlar: kalan.map(adlandir) }];
  return kalan.map((ie) => ({ isEmriId: ie.id, ek: adlandir(ie).ad, adimlar: [] }));
}

// --- 3845 dilim 3: APQP kaydı ve faz kapısı (PRJ-30 ... PRJ-34) ---
export const APQP_YOK = 'Bu projede APQP açılmamış.';
export const APQP_VAR = 'Bu projede APQP zaten açık.';
export const APQP_DURDU = 'APQP durdu: önce "Dur" kararını yeniden açın.';
export const KAPI_VERILMIS = 'Bu fazın kapı kararı verilmiş; değiştirmek için kapıyı yeniden açın.';
export const ONCEKI_KAPI_GECILMEDI = 'Önceki fazın kapısı geçilmeden bu kapıya karar verilmez.';
export const SARTLI_ACIKLAMA = 'Şartlı geçişte açıklama zorunlu.';
export const SARTLI_SART = 'Şartlı geçişte en az bir şart maddesi (sorumlu ve son gün) yazılır.';
export const DUR_ACIKLAMA = 'Dur kararında açıklama zorunlu.';
export const GECISTE_SART_YOK = 'Geç kararında şart maddesi olmaz; açık madde varsa şartlı geçin.';
export const KAPI_KARARI_YOK = 'Bu fazın geçerli kapı kararı yok.';
export const SONRAKI_KAPI_GECERLI = 'Sonraki fazın kararı geçerliyken bu kapı yeniden açılmaz.';

export interface GecerliKapi { faz: number; karar: 'gec' | 'sartli' | 'dur' }

// PRJ-31: geçerli kararı "geç" ya da "şartlı" olan ardışık son faz; hiç geçilmemişse 0.
export function gecilenFaz(kapilar: readonly GecerliKapi[]): number {
  let faz = 0;
  while (kapilar.some((k) => k.faz === faz + 1 && k.karar !== 'dur')) faz += 1;
  return faz;
}

// PRJ-31, PRJ-32: kapılar sırayla geçilir; durmuş APQP'de karar verilmez; fazda tek geçerli karar; şartlı geçiş açıklama ve en
// az bir şart maddesi, dur açıklama ister; geç kararında şart maddesi olmaz.
export function kapiKarariReddi(
  durdu: boolean, kapilar: readonly GecerliKapi[], faz: number,
  g: { karar: 'gec' | 'sartli' | 'dur'; aciklama: string | null; sartSayisi: number },
): string | null {
  if (durdu) return APQP_DURDU;
  if (kapilar.some((k) => k.faz === faz)) return KAPI_VERILMIS;
  if (gecilenFaz(kapilar) !== faz - 1) return ONCEKI_KAPI_GECILMEDI;
  if (g.karar === 'sartli') {
    if (g.aciklama === null) return SARTLI_ACIKLAMA;
    if (g.sartSayisi === 0) return SARTLI_SART;
  }
  if (g.karar === 'dur' && g.aciklama === null) return DUR_ACIKLAMA;
  if (g.karar === 'gec' && g.sartSayisi > 0) return GECISTE_SART_YOK;
  return null;
}

// PRJ-33: yanlış karar silinmez; yeniden açılır (gerekçeli). Sonraki fazın geçerli kararı varken önceki kapı açılmaz.
export function kapiYenidenAcmaReddi(kapilar: readonly GecerliKapi[], faz: number): string | null {
  if (!kapilar.some((k) => k.faz === faz)) return KAPI_KARARI_YOK;
  if (kapilar.some((k) => k.faz > faz)) return SONRAKI_KAPI_GECERLI;
  return null;
}

// --- 4025: kapı şartlarının takibi ---
export const SART_YOK = 'Bu kapının geçerli kararında bu sırada şart yok.';
export const SART_KAPALI = 'Şart zaten kapalı.';
export const SART_ACIK = 'Şart zaten açık.';
export const ACIK_SART_ONAY = 'Önceki kapılarda açık şart var. Açık şartlarla geçmek için onaylayın; karar "açık şartla geçildi" diye işaretlenir.';

// A2 (VARSAYIM, kullanıcı kartı): şartı sorumlusu ya da kapı yetkilisi kapatır ve geri açar; sorumlu kapatınca ayrıca onay istenmez.
export const sartYetkilisiMi = (kisiId: number, sorumluId: number, kapiYetkisi: boolean): boolean => kapiYetkisi || kisiId === sorumluId;

export function sartDurumReddi(durum: 'acik' | 'tamam', eylem: 'kapat' | 'geri-ac'): string | null {
  if (eylem === 'kapat' && durum === 'tamam') return SART_KAPALI;
  if (eylem === 'geri-ac' && durum === 'acik') return SART_ACIK;
  return null;
}

// A6 (VARSAYIM, kullanıcı kartı): önceki fazların geçerli kapılarındaki açık şartlar; "dur" kararında sorulmaz. Uyarıdır, engel değildir.
export function oncekiAcikSartlar<S extends { durum: 'acik' | 'tamam' }>(
  kapilar: readonly { faz: number; gecerli: boolean; sartlar: readonly S[] }[], faz: number, karar: 'gec' | 'sartli' | 'dur',
): S[] {
  if (karar === 'dur') return [];
  return kapilar.filter((k) => k.gecerli && k.faz < faz).flatMap((k) => k.sartlar.filter((s) => s.durum === 'acik'));
}

// --- 3845 dilim 2: faz teslimatları (PRJ-35, PRJ-36) ---
export const GEC_ACIK_TESLIMAT = 'Fazın açık teslimatı var: "Geç" yalnız hepsi tamamken verilir; açık maddelerle şartlı geçin.';
export const SORUMLU_ETKIN_DEGIL = 'Şart maddesinin sorumlusu etkin bir kişi olmalı.';

// 4205 D1: künye ekibi. Aynı kişi aynı alanda bir kez; lider en çok bir. Yeni eklenen kişi etkin olmalı (ekipte kalan eski üye
// sonradan pasifleşmiş olabilir; künye yeniden kaydedilebilsin diye o düşürülmez).
export const EKIP_TEKRAR = 'Aynı kişi aynı alanda iki kez yazılamaz.';
export const EKIP_TEK_LIDER = 'Ekipte en çok bir lider olur.';
export const EKIP_KISI_ETKIN_DEGIL = 'Ekibe eklenen kişi etkin olmalı.';
export function ekipReddi(
  ekip: readonly { alan: string; kisiId: number; lider: boolean }[], eskiKisiler: ReadonlySet<number>, etkin: ReadonlySet<number>,
): string | null {
  const gorulen = new Set<string>();
  for (const u of ekip) {
    const anahtar = `${u.alan}:${String(u.kisiId)}`;
    if (gorulen.has(anahtar)) return EKIP_TEKRAR;
    gorulen.add(anahtar);
  }
  if (ekip.filter((u) => u.lider).length > 1) return EKIP_TEK_LIDER;
  if (ekip.some((u) => !eskiKisiler.has(u.kisiId) && !etkin.has(u.kisiId))) return EKIP_KISI_ETKIN_DEGIL;
  return null;
}

export type HalkaAnahtari = 'cizim' | 'rota' | 'nc' | 'takim' | 'baglama' | 'kurulum' | 'kontrol' | 'ilk-parca';
export type HalkaDurumu = 'tamam' | 'eksik' | 'yok' | 'gerekmez' | 'kaynak-yok';
export type TeslimatDurumu = 'tamam' | 'eksik' | 'bekliyor' | 'gerekmez';
export interface ParcaHalkasi { anahtar: HalkaAnahtari; durum: HalkaDurumu; ozet: string | null; yol: string | null }

interface TeslimatTanimi {
  anahtar: string; faz: number; ad: string; ppapOge: number | null;
  kaynak: { tur: 'proses'; halka: HalkaAnahtari; yolAdi: string } | { tur: 'proje' } | { tur: 'psw' } | { tur: 'elle' };
}
const proses = (halka: HalkaAnahtari, yolAdi: string) => ({ tur: 'proses', halka, yolAdi }) as const;
const ELLE = { tur: 'elle' } as const;

// Faz -> teslimat eşlemesi (VARSAYIM, KURGU-3845 bölüm 2 ve 4): PPAP öğelerinin çoğu sahibinden okunur, gerisi elle kapanır.
// Faz 5'in teslimatı yoktur: seri üretim ve geri bildirim kapı sonrası sürer.
export const TESLIMAT_TANIMLARI: readonly TeslimatTanimi[] = [
  { anahtar: 'siparis', faz: 1, ad: 'Müşteri siparişi', ppapOge: null, kaynak: { tur: 'proje' } },
  { anahtar: 'ppap-1', faz: 2, ad: 'Tasarım kayıtları (teknik resim)', ppapOge: 1, kaynak: proses('cizim', 'Çizimi aç') },
  { anahtar: 'ppap-2', faz: 2, ad: 'Mühendislik değişiklik belgeleri', ppapOge: 2, kaynak: ELLE },
  { anahtar: 'ppap-3', faz: 2, ad: 'Müşteri mühendislik onayı', ppapOge: 3, kaynak: ELLE },
  { anahtar: 'ppap-4', faz: 2, ad: 'DFMEA', ppapOge: 4, kaynak: ELLE },
  { anahtar: 'ppap-17', faz: 2, ad: 'Müşteriye özel istekler', ppapOge: 17, kaynak: ELLE },
  { anahtar: 'ppap-5', faz: 3, ad: 'Proses akış şeması (rota)', ppapOge: 5, kaynak: proses('rota', 'Rotayı aç') },
  { anahtar: 'ppap-6', faz: 3, ad: 'PFMEA', ppapOge: 6, kaynak: ELLE },
  { anahtar: 'ppap-7', faz: 3, ad: 'Kontrol planı', ppapOge: 7, kaynak: proses('kontrol', 'Kontrol planını aç') },
  { anahtar: 'ppap-8', faz: 3, ad: 'Ölçüm sistemi analizi (MSA)', ppapOge: 8, kaynak: ELLE },
  { anahtar: 'ppap-16', faz: 3, ad: 'Kontrol aparatları (bağlama)', ppapOge: 16, kaynak: proses('baglama', 'Bağlamayı aç') },
  { anahtar: 'nc', faz: 3, ad: 'NC programları', ppapOge: null, kaynak: proses('nc', 'NC programlarını aç') },
  { anahtar: 'takim', faz: 3, ad: 'Takım listesi', ppapOge: null, kaynak: proses('takim', 'Takımları aç') },
  { anahtar: 'ppap-9', faz: 4, ad: 'Boyutsal sonuçlar (ilk parça)', ppapOge: 9, kaynak: proses('ilk-parca', 'İlk parçayı aç') },
  { anahtar: 'ppap-10', faz: 4, ad: 'Malzeme ve performans test kayıtları', ppapOge: 10, kaynak: ELLE },
  { anahtar: 'ppap-11', faz: 4, ad: 'İlk proses çalışmaları (Cpk)', ppapOge: 11, kaynak: ELLE },
  { anahtar: 'ppap-12', faz: 4, ad: 'Yetkin laboratuvar belgesi', ppapOge: 12, kaynak: ELLE },
  { anahtar: 'ppap-13', faz: 4, ad: 'Görünüş onay raporu', ppapOge: 13, kaynak: ELLE },
  { anahtar: 'ppap-14', faz: 4, ad: 'Örnek parçalar', ppapOge: 14, kaynak: ELLE },
  { anahtar: 'ppap-15', faz: 4, ad: 'Usta numune', ppapOge: 15, kaynak: ELLE },
  { anahtar: 'ppap-18', faz: 4, ad: 'Parça sunum garantisi (PSW)', ppapOge: 18, kaynak: { tur: 'psw' } },
];

// 4205 D2: APQP satırı = teslimat anahtarı; görev ve şablon kalemi yalnız bilinen satıra bağlanır, satırın tek açık görevi olur.
export const APQP_SATIRI_YOK = 'Bilinmeyen APQP satırı.';
export const APQP_SATIRI_GOREVLI = 'Bu APQP satırının açık bir görevi var.';
export const APQP_BAGSIZ = 'Görev bir APQP satırına bağlı değil.';
export const apqpTeslimatBilinir = (anahtar: string): boolean => TESLIMAT_TANIMLARI.some((t) => t.anahtar === anahtar);

// Satıra bağlı görevin durumu: bitti ve (kontrolsüz ya da onaylı) ise iş bitmiştir; yoksa sürüyor.
// 4205 D3 (Risk D2-1): satırı görev kapatır yalnız iş bitip (kontrol varsa onaylanıp) belge no yazılmışsa; belgesiz biten görev satırı açık bırakır.
export interface SatirGorevi { durum: string; onaylandi: boolean; kontrolVar: boolean; belgeVar: boolean }
export const satirGoreviBitti = (g: SatirGorevi): boolean => g.durum === 'bitti' && (g.onaylandi || !g.kontrolVar) && g.belgeVar;

export interface TeslimatGirdisi {
  siparisli: boolean;
  psw: string | null;
  // 4205 D2: satıra bağlı açık görev (anahtar -> görev); elle kapanan satır görevden dolar.
  gorevler?: ReadonlyMap<string, SatirGorevi>;
  // Parça başına halkalar; parça yoksa boş, okuma kapalıysa null (bilinmez).
  parcaHalkalari: readonly (readonly ParcaHalkasi[])[] | null;
  elle: ReadonlyMap<number, 'bekliyor' | 'tamam' | 'gerekmez'>;
}
export interface TeslimatSonucu {
  anahtar: string; faz: number; ad: string; ppapOge: number | null; kaynak: 'proses' | 'proje' | 'psw' | 'elle';
  durum: TeslimatDurumu | null; ozet: string | null; yol: string | null; yolAdi: string | null;
}

// PRJ-35: halka parçalar üstünden toplanır: hepsi tamam (ya da gerekmez) ise tamam, biri eksikse eksik, biri yoksa bekliyor.
// Parça yoksa ya da okuma kapalıysa bilinmez (null). Parçada kaynağı olmayan halka elle işaretlemeye düşer.
function halkaTopla(parcalar: readonly (readonly ParcaHalkasi[])[] | null, halka: HalkaAnahtari): { durum: TeslimatDurumu | null; ozet: string | null; yol: string | null; kaynakYok: boolean } {
  if (parcalar === null || parcalar.length === 0) return { durum: null, ozet: null, yol: null, kaynakYok: false };
  const h = parcalar.map((p) => p.find((x) => x.anahtar === halka) ?? null);
  if (h.some((x) => x === null || x.durum === 'kaynak-yok')) return { durum: null, ozet: null, yol: null, kaynakYok: true };
  const durumlar = h.map((x) => x?.durum);
  const durum: TeslimatDurumu = durumlar.includes('yok') ? 'bekliyor' : durumlar.includes('eksik') ? 'eksik'
    : durumlar.every((d) => d === 'gerekmez') ? 'gerekmez' : 'tamam';
  const ozetler = [...new Set(h.flatMap((x) => (x?.ozet ? [x.ozet] : [])))];
  return { durum, ozet: ozetler.length === 0 ? null : ozetler.join(' · '), yol: h[0]?.yol ?? null, kaynakYok: false };
}

const PSW_TESLIMAT: Readonly<Record<string, TeslimatDurumu>> = { onaylandi: 'tamam', sartli: 'eksik', ret: 'eksik', gonderildi: 'bekliyor', hazirlaniyor: 'bekliyor' };

// PRJ-35: kaynaklı teslimat sahibinden okunur; elle "tamam" yazılsa da kaynak tamam değilse tamam gösterilmez. Elle "gerekmez"
// her teslimatta geçerlidir (PPAP seviyesi istemiyor). Kaynağı olmayan öğe elle işaretlenir; işaretsizse null.
export function teslimatlar(g: TeslimatGirdisi): TeslimatSonucu[] {
  return TESLIMAT_TANIMLARI.map((t) => {
    const elle = t.ppapOge === null ? undefined : g.elle.get(t.ppapOge);
    const temel = { anahtar: t.anahtar, faz: t.faz, ad: t.ad, ppapOge: t.ppapOge, kaynak: t.kaynak.tur, ozet: null, yol: null, yolAdi: null };
    if (elle === 'gerekmez') return { ...temel, durum: 'gerekmez' };
    if (t.kaynak.tur === 'proje') return { ...temel, durum: g.siparisli ? 'tamam' : 'bekliyor', ozet: g.siparisli ? 'Proje siparişe bağlı' : 'Proje siparişe bağlı değil' };
    if (t.kaynak.tur === 'psw') return { ...temel, durum: g.psw === null ? null : PSW_TESLIMAT[g.psw] ?? null };
    if (t.kaynak.tur === 'proses') {
      const h = halkaTopla(g.parcaHalkalari, t.kaynak.halka);
      if (!h.kaynakYok) return { ...temel, durum: h.durum, ozet: h.ozet, yol: h.yol, yolAdi: h.yol === null ? null : t.kaynak.yolAdi };
      return { ...temel, kaynak: 'elle', durum: elle ?? gorevdenDurum(g.gorevler?.get(t.anahtar)) };
    }
    return { ...temel, durum: elle ?? gorevdenDurum(g.gorevler?.get(t.anahtar)) };
  });
}

// 4205 D2: elle kapanan satırda elle işaret yoksa durum görevden gelir: bitmiş (onaylı, belgeli) görev tamam, gerisi bekliyor.
// Kaynaklı satır (proses, proje, PSW) görevden dolmaz: görev bitse de kaynak tamam değilse satır tamam olmaz (PRJ-35).
const gorevdenDurum = (g: SatirGorevi | undefined): TeslimatDurumu | null => (g === undefined ? null : satirGoreviBitti(g) ? 'tamam' : 'bekliyor');

// PRJ-36: "Geç" yalnız fazın bütün teslimatları tamam ya da gerekmezken verilir; bilinmeyen (null) teslimat açık sayılır.
export function acikTeslimatlar(liste: readonly TeslimatSonucu[], faz: number): TeslimatSonucu[] {
  return liste.filter((t) => t.faz === faz && t.durum !== 'tamam' && t.durum !== 'gerekmez');
}
