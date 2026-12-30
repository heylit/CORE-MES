// Emirsiz fason ve fason dönüşünün kalite kontrolü.
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type { HaritaAlani, HaritaDeposu, HaritaKonumu } from './harita.ts';
import { type TeslimRotaAdimi, binde, bindenMetin, firmaKonumuMu } from './ortak.ts';
import { parcaninCiktigiAdim, parcaninSiradakiAdimi, refakatLotEngeli } from './rota-yeri.ts';
import { kaliteTavanlariyla, kolEksisiUstten } from './sayim-ve-istasyon.ts';
import { enAzi, rotaSirasi } from './yardimci.ts';

// ---- Emirsiz fason (4731) --------------------------------------------------------------------------------------------------------
// Fasona gidiş kaydı olmayan parçanın dönüşü hiçbir listede beklemez; bu yüzden elle seçilen hedef fason konumu olamaz.
export const FASONA_ELLE_KAPALI = "Fasona gidecek parçayı Depo işleri'nden gönderin; elle taşınırsa dönüşü listede beklemez.";
export const elleHedefEngeli = (tur: KonumTuru): string | null => (tur === 'fason' ? FASONA_ELLE_KAPALI : null);
export const EMIRSIZ_FASON_KAYNAK = 'Parça zaten firmanın konumunda; çıkacağı depo yerini seçin.';
export const EMIRSIZ_FASON_KARANTINA = 'Karantinadaki parça fasona çıkamaz; kalite kararını bekleyin.';
export const EMIRSIZ_FASON_AKISTA = 'Bu parçanın üretim emri sürüyor; üretim emirlerinin Kayıtlar sayfasından gönderin.';
export const EMIRSIZ_FASON_NCR = 'Bu partinin açık uygunsuzluk (NCR) kaydı var; fasona çıkamaz.';
export const EMIRSIZ_FASON_BAKIYE_YOK = 'fasona çıkamaz';
// Gönderme penceresinin yerleri: çıkışta reddedilecek yer hiç önerilmez. ayrilmamis: malzemenin başka işe ayrılmamış toplamı.
export interface FasonaCikacakYer { konumId: number; konumKod: string; konumTur: string; partiId: number | null; lotNo: string | null; miktar: string; yolda: string }
export function fasonaCikacakYerler(l: readonly FasonaCikacakYer[], ayrilmamis: bigint, kapaliPartiler: ReadonlySet<number>): { konumId: number; konumKod: string; partiId: number | null; lotNo: string | null; miktar: string }[] {
  return l.flatMap((y) => {
    if (firmaKonumuMu(y.konumTur as KonumTuru) || y.konumTur === 'karantina' || (y.partiId !== null && kapaliPartiler.has(y.partiId))) return [];
    const serbest = binde(y.miktar) - binde(y.yolda), miktar = serbest < ayrilmamis ? serbest : ayrilmamis;
    return miktar <= 0n ? [] : [{ konumId: y.konumId, konumKod: y.konumKod, partiId: y.partiId, lotNo: y.lotNo, miktar: bindenMetin(miktar) }];
  });
}
export const EMIRSIZ_DONUS_MIKTARI = 'Aynı parça dönünce giden ve dönen miktar aynıdır; firmada kalan parça beklemeye devam eder, hurda olan Depo işleri\'nden yazılır.';
export const EMIRSIZ_DONUS_BAGI_KOPMAZ = 'Bu parça fasondan dönmüş yazılmış; düzeltmede gönderimine bağlı kalır. Dönmediyse miktarını 0 yazın.';
export const FASONDA_KAYITLI = 'Bu parça fasonda kayıtlı; çıkışı geri alın ya da dönüşü kabul edin';
// Firmadayken kalite kararı düşen parçada karar en sıkıdan başlayarak dağıtılır: karışık satırdan bir bölümü dönünce hangisinin döndüğü
// bilinmez, serbest sayılmaz. Toplam yetmezse null.
const KALITE_SIKILIGI: Readonly<Record<KaliteDurumu, number>> = { red: 0, karar_bekliyor: 1, sartli: 2, serbest: 3 };
export function kaliteyeDagit(satirlar: readonly { kaliteDurumu: KaliteDurumu; miktar: string }[], miktar: bigint): { kaliteDurumu: KaliteDurumu; miktar: bigint }[] | null {
  const paylar: { kaliteDurumu: KaliteDurumu; miktar: bigint }[] = [];
  let kalan = miktar;
  for (const s of [...satirlar].sort((a, b) => KALITE_SIKILIGI[a.kaliteDurumu] - KALITE_SIKILIGI[b.kaliteDurumu])) {
    const eldeki = binde(s.miktar);
    const pay = eldeki < kalan ? eldeki : kalan;
    if (pay <= 0n) continue;
    paylar.push({ kaliteDurumu: s.kaliteDurumu, miktar: pay });
    kalan -= pay;
  }
  return kalan > 0n ? null : paylar;
}
export const KALITE_DURUMU_ADI: Readonly<Record<KaliteDurumu, string>> = { serbest: 'serbest', karar_bekliyor: 'karar bekliyor', sartli: 'şartlı', red: 'red' };
export const kaliteDokumu = (paylar: readonly { kaliteDurumu: KaliteDurumu; miktar: bigint }[]): string => paylar.map((p) => `${bindenMetin(p.miktar)} ${KALITE_DURUMU_ADI[p.kaliteDurumu]}`).join(', ');
export const EMIRSIZ_FASON_DUZELTILMEZ = 'Bu hareket fason gönderiminin; Depo işleri\'nden geri alınır.';
// Hareketin gönderimi açıklamasından bulunur (depo çıkışının öbür kalemlerindeki gibi).
export const emirsizFasonAciklamasi = (kalemId: number): string => `Depo çıkışı · kalem ${String(kalemId)} · emirsiz fason`;
export const emirsizHurdaAciklamasi = (kalemId: number, neden: string): string => `Firmada hurda / kayıp · kalem ${String(kalemId)} · ${neden}`.slice(0, 200);
export const emirsizFasonHareketiMi = (h: { akis: string | null; aciklama: string | null }): boolean =>
  h.akis === 'fason' && h.aciklama !== null && (/ · emirsiz fason$/.test(h.aciklama) || /^Firmada hurda( \/ kayıp| geri alındı) · kalem \d+/.test(h.aciklama));
// Firmada kayıtlı gönderimin parçası, kaydı kapanmadan fason konumundan eksilemez; aynı yerdeki kayıtsız fazlası düşebilir.
export const kayitliFasonEngeli = (firmada: bigint, dusen: bigint, kayitli: bigint): string | null => (kayitli > 0n && firmada - dusen < kayitli ? FASONDA_KAYITLI : null);
// 5382: firması seçilmeden fasona gönderilen parçanın yeri ve firma seçilince yazılan geçiş.
export const FIRMASIZ_FASON_YERI = 'Fasonda, firma seçilmedi';
export const FIRMA_SECILDI = 'Fason firması seçildi';
export const firmaSecimiGecisiMi = (aciklama: string | null): boolean => aciklama !== null && aciklama.startsWith(`${FIRMA_SECILDI} · `);
export const FIRMA_GECISI_KALIR = 'Bu taşıma fason firması seçilince yazıldı; geri alınmaz ve düzeltilmez. Parça firmada görünür, dönüşü oradan yazılır.';
export const FIRMASIZ_FASON_ELLE = 'Bu parça firması seçilmeden fasona gitti; dönüşünü üretim girişi tablosundan yazın ya da operasyonun firmasını seçin.';
export const FIRMASIZ_FASON_SABIT = 'Firması seçilmemiş fason parçalarının yeridir; adı, türü ve durumu değiştirilmez.';
export const FIRMASIZ_DONUS_TABLODAN = 'Bu operasyonun fason firması seçilmedi; dönüşü üretim girişi tablosundan yazın ya da önce firmayı seçin.';
// 1205, 1206: fason işinden dönen parça GKK kararına kadar karantinada karar bekliyor durur; konum seçilirse karantina türündedir.
// 4000: gönderim istasyonda parça yokken de yazılır (borç #440, 16.10); firmada parça yoksa depocuya hangisi olduğu söylenir.
// 4298 (D4 f, madde 9): doğrudan sevk (giriş + sonraki firmaya çıkış tek işlem) iletileri.
export const DOGRUDAN_SEVK_GKK = 'Arkasında GKK olan fason dönüşü önce kalite kararı bekler; sonraki firmaya gönderim karardan sonra ayrıca yazılır.';
export const DOGRUDAN_SEVK_HEDEF_YOK = 'Doğrudan sevk için sonraki adım firması seçili bir fason olmalı (yeni kontrol modelli emirde).';
export const DOGRUDAN_SEVK_GERI_ALMA = 'Bu hareket firmadan firmaya doğrudan sevkin parçası; parça sonraki firmaya çıktığı için geri alınırsa konum eksiye düşer. Farkı Stok Merkezi\'nde hareketle düzeltin.';
export const DOGRUDAN_SEVK_EKSIK = 'Girişin hepsi sonraki firmaya çıkarılamadı; doğrudan sevk yazılmadı.';
// elleOlur: işin parçası hammaddenin işlenmiş hâliyse eksik malzemeyi işe vermek dönüşü açar; ilk adımı fason olan ve dallı işte açmaz.
export const fasonDonusParcaGitmedi = (elleOlur: boolean): string =>
  `Bu işin gönderimi stoktan parça taşımadan yazılmış (gönderirken istasyonda parça yoktu); firmada bu işin parçası yok.${elleOlur ? ' İşin hammaddesi eksik verildiyse Stok Merkezi\'nde "Üretime sarf" nedeniyle bu işe verin, dönüşü yeniden yazın.' : ''} Parça başka bir konumdaysa firmanın Yolda konumuna taşıyıp dönüşü yeniden yazın.`;
// Dallı işte dönen parça bir dalındır, son operasyon ürünü yine açar: elle girilen ürün dönüşten sonra işe verilmezse stok iki kez sayılır (5480).
export const dalliMalzemesizDonus = (d: { eksik: bigint; hedef: string }): string =>
  `Dallı ya da öncülü yazılı bu işte bu operasyona kadar malzeme yazılı değil, bu yüzden parçası firmada görünmüyor. Stok Merkezi'nde "Üretim girişi" ile ${bindenMetin(d.eksik)} adet ürünü bu iş için ${d.hedef} konumuna girin ve dönüşü yeniden yazın. `
  + 'Dönen ürünü hemen "Üretime sarf" nedeniyle bu işe verin; verilmezse son operasyon aynı ürünü ikinci kez açar.';
// Malzemesi yazılmamış işin ürünü stoğa girilmiş ama firmada değil: dönüş onu ikinci kez açmaz (5480).
// fazla: yerdeki parçadan en az bu kadarı firmaya dönerse dönüş emrin adedini aşmadan yazılır.
export const urunuZatenGirilmis = (d: { giren: bigint; eksik: bigint; fazla: bigint; yerler: readonly { yer: string; miktar: string }[]; hedef: string }): string => {
  const duran = d.yerler.reduce((t, y) => t + binde(y.miktar), 0n);
  return duran <= 0n
    ? `Bu işin ${bindenMetin(d.giren)} adet ürünü stoğa zaten girilmiş ve fabrikada duran kalmamış; bu dönüş ${bindenMetin(d.eksik)} adet daha açardı. Stok Merkezi'nde işin üretim girişlerini kontrol edin.`
    : `Bu işin ürünü stoğa girilmiş ama firmada görünmüyor: ${d.yerler.map((y) => `${y.yer} (${y.miktar} adet)`).join(', ')}. ${bindenMetin(duran < d.fazla ? duran : d.fazla)} adedini Stok Merkezi'nden ${d.hedef} konumuna taşıyın, sonra dönüşü yeniden yazın.`;
};
// 4825: red dönen parça yeni kalite kararı beklemez; kişi onu sağlam parçayla karıştırmasın diye adedi söylenir.
// 5526: firmadaki muayenenin reti ve yalnız hasarlı dönüş.
export const RET_FIRMADA_YOK = 'Muayenede ret edilen parça firmadaki stokta kırmızı değil (uygunsuzluğu kapanmış olabilir); ret adedini düzeltin.';
export const firmadaRetYetmez = (istenen: number, olan: number): string =>
  `Firmadaki stokta ${String(olan)} parça görünüyor; ${String(istenen)} parça ret edilemez. Önce fasona gönderimin stok kaydını düzeltin.`;
export const yalnizHasarYazildi = (hasar: number): string => `${String(hasar)} hasarlı parça firmadaki stoktan düşüldü; stoğa giren parça yok.`;
export const fasonRedDondu = (adet: number, dogrudanSevk: boolean): string =>
  `Dönen parçanın ${String(adet)} adedi red: karantinaya red girdi${dogrudanSevk ? ', sonraki firmaya gitmedi' : ''}. Kararı Kalite Merkezi'ndeki uygunsuzluk kaydındadır.`;
// 5057: birleştirme fasonu.
export const birlestirmeEksikDal = (adet: number, eksikler: readonly { opNo: number; giden: number }[]): string => {
  const enCok = Math.min(...eksikler.map((e) => e.giden));
  return `Bu fason adımı dalları birleştiriyor, ${String(adet)} adet için her dalın parçası gerekir. ${eksikler.map((e) => `OP ${String(e.opNo)}: stokta ${String(e.giden)} adetlik parça var`).join('; ')}. Gidiş yazılmadı; `
    + (enCok > 0 ? `${String(enCok)} adet gönderin ya da eksik parçanın sayımını ve yerini düzeltin.` : 'eksik parçanın sayımını ve yerini düzeltin.');
};
// 5432: kırmızı ve kararını bekleyen parça fasona gitmez; sağlam yetmiyorsa gidiş yazılmaz. hazir: sağlam parçayla gönderilebilen adet.
export function kotuParcaGitmez(d: { adet: number; hazir: number; red: number; bekleyen: number }): string | null {
  const eksik = d.adet - d.hazir;
  if (eksik <= 0 || d.red + d.bekleyen <= 0) return null;
  const yok = eksik - d.red - d.bekleyen;
  const nedenler = [[d.red, 'kırmızı'], [d.bekleyen, 'kararını bekliyor'], [yok, 'stokta bulunamadı']] as const;
  return `Gönderilemedi: ${d.hazir > 0 ? `${String(d.hazir)} adet gönderilebilir` : 'gönderilebilecek sağlam parça yok'}. `
    + `${nedenler.filter(([n]) => n > 0).map(([n, neden]) => `${String(n)} parça ${neden}`).join(', ')}.`;
}
export const BIRLESTIRME_AKTARILMAZ = 'Dalların birleştiği fason adımında parça firmadan firmaya aktarılmaz; öteki dalın parçası geride kalırdı. Parçayı mal kabulden alın, sonraki firmaya fason gidişiyle gönderin.';
export const BIRLESTIRME_DOGRUDAN_SEVK = 'Dalların birleştiği fason adımında doğrudan sevk yazılmaz; öteki dalın parçası geride kalırdı. Dönüşü doğrudan sevk seçmeden yazıp adımı tamamlayın; sonra bütün dalların parçasını sonraki firmaya fason gidişiyle gönderin.';
export const fasondaRedVar = (adet: number): string => `Firmada ${String(adet)} adet red parça daha var; gelenlerin içindeyse ayırın.`;
export const FASON_DONUS_HEPSI_DONDU = 'Bu işin firmaya giden parçalarının hepsi döndü; firmada dönecek parça kalmadı.';
// 4827: fason dönüşünde girilen sağlam adedin üçe ayrılışı. acik: gönderilenin hesabı kapanmamış adedi (hasarlı da ondan düşer); stok: firma
// konumlarında görünen adet. Açığa sığmayan fazladır (firma çok göndermiş ya da yanlış sayılmış). Açığa sığıp stokta görünmeyen fazla
// değildir: parça gitmiş ama stoktan taşınmamıştır, işin açığında kalır.
export interface FasonDonusPayi { islenen: number; fazla: number; tasinmamis: number }
export function fasonDonusPayi(d: { girilen: number; hasar: number; acik: number; stok: number }): FasonDonusPayi {
  const sigan = Math.min(d.girilen, Math.max(0, d.acik - d.hasar));
  const islenen = Math.min(sigan, Math.max(0, d.stok - d.hasar));
  return { islenen, fazla: d.girilen - sigan, tasinmamis: sigan - islenen };
}
// Girilen adet için yazılan sipariş miktarının işlenen adede düşeni; hepsi işlendiyse yazılan aynen kalır.
export function islenenPayi(yazilan: string | undefined, islenen: bigint, girilen: bigint): string | undefined {
  return yazilan === undefined || girilen <= 0n || islenen >= girilen ? yazilan : bindenMetin(binde(yazilan) * islenen / girilen);
}
export const fasonFazlasiMetni = (k: { emirNo: string; opNo: number; firmada: number; girilen: number; islenecek: number; fazla: number; tasinmamis: number }): string => [
  `${k.emirNo} OP ${String(k.opNo)}: ${k.fazla > 0 ? `firmada ${String(k.firmada)} adet görünüyor` : `işin kaydında firmada ${String(k.firmada)} adet`}, ${String(k.girilen)} girdiniz.`,
  ...(k.fazla > 0 ? [`${String(k.fazla)} adet fazla.`] : []),
  ...(k.tasinmamis > 0 ? [`${String(k.tasinmamis)} adet stokta firmada görünmüyor; işlenmez, işin firmadaki açığında kalır.`] : []),
  `İşlenecek: ${String(k.islenecek)}.`,
].join(' ');
// 4394 yetki kartı a: `stok.fason-donus` (stok girişi olmayan planlama ve üretim müdürü) yalnız fason işine bağlı dönüş yazar; başka mal kabul
// türü, fasonsuz satır ve taslak silme bu yetkiyle girmez. 4560 D3 (tur 2 a): sipariş satırı yoksa da yazar (bağ bekler); bağı kurmak stok.giris ister.
export const FASON_DONUS_YETKI_DISI = 'Fason dönüşü yetkisiyle yalnız fason işine bağlı dönüş yazılır.';
export const yalnizFasonDonusuMu = (g: { tur: string; taslakSil?: boolean; satirlar: readonly { fasonIsi?: unknown }[] }): boolean =>
  g.tur === 'satin_alma' && g.taslakSil !== true && g.satirlar.length > 0 && g.satirlar.every((x) => x.fasonIsi !== undefined);
// 5416: çıkışı geri alınan parça depodadır; firmadan dönmüş gibi kabul edilirse aynı parça hem gidecek hem gelmiş görünür.
export const gidisiGeriAlinmis = (depoda: number, firmada: number): string =>
  `${String(depoda)} parça depoda duruyor, çıkışı geri alındı; önce gönderilir. ${firmada === 0 ? 'Firmada kabul edilecek parça yok.' : `Firmadan en çok ${String(firmada)} parça kabul edilir.`}`;
export const GETIREN_TURU = 'Malı kimin getirdiği yalnız satın alma, fason dönüşü ve diğer girişte yazılır.';
export const GETIREN_ARACI_BIZDEN = 'Araç ve şoför yalnız malı biz aldığımızda seçilir.';
// 4560 D3: sonradan bağlamada bağlanacak satır yok, düzeltilmiş ya da zaten bağlı.
export const SIPARIS_BAGI_BEKLEMIYOR = 'Bu mal kabul satırı sipariş bağı beklemiyor (zaten bağlı ya da belgesi düzeltilmiş).';
export const SIPARIS_BAGI_HIZMET_DEGIL = 'Fason dönüşü yalnız hizmet sipariş satırına bağlanır.';
export const SIPARIS_BAGI_FIRMA_FARKLI = 'Sipariş satırı fason işinin firmasına ait değil.';
export const FASON_DONUS_KARANTINA = 'Fason dönüşü karantina konumuna girer; GKK kararından sonra çıkar.';
export const FASON_ISI_SIPARISTEN_FARKLI = 'Bu hizmet sipariş satırı başka bir fason işine bağlı; dönüş kendi işiyle yazılır.';
export const KARANTINA_KONUMU_YOK = 'Karantina alanı tanımlanmamış; fason dönüşü için Fabrika Haritası\'nda karantina alanı çizin.';
export const fasonDonusKonumuEngeli = (tur: KonumTuru): string | null => (tur === 'karantina' ? null : FASON_DONUS_KARANTINA);
// 1246 (1247 d, 1251): kartı GKK isteyen satın alma lotu karantinaya karar bekliyor girer; konum seçilirse karantina türündedir.
export const GKK_GIRIS_KARANTINA = 'Giriş kalite kontrolü isteyen kart karantina konumuna girer; kalite kararından sonra çıkar.';
export const GKK_KARANTINA_KONUMU_YOK = 'Karantina alanı tanımlanmamış; giriş kalite kontrolü için Fabrika Haritası\'nda karantina alanı çizin.';
export const gkkGirisKonumuEngeli = (tur: KonumTuru): string | null => (tur === 'karantina' ? null : GKK_GIRIS_KARANTINA);
// 2884: aktif karantina konumu yoksa neden haritadan söylenir; ilk ileti ne yapılacağını söyler. Haritada karantina alanı yoksa bugünkü
// ileti kalır. Alanı olan pasif konum eşlemede yeniden açılır (haritaPlani), bu yüzden "eşlenmemiş" sayılır. Karantina fabrika geneli
// türdür: bölüm deposu yoksa ANA depoya bağlanır; ikisi de yoksa konum olamaz. Stoklu konumun türü eşlemede değişmez.
export type KarantinaEksigi = 'haritada_yok' | 'eslenmemis' | 'deposuz' | 'stoklu_tur';
export function karantinaEksigi(g: { alanlar: readonly HaritaAlani[]; depolar: readonly HaritaDeposu[]; konumlar: readonly HaritaKonumu[] }): KarantinaEksigi {
  const alanlar = g.alanlar.filter((a) => a.tur === 'karantina');
  if (alanlar.length === 0) return 'haritada_yok';
  const depolu = new Set(g.depolar.flatMap((d) => (d.salonId !== null && d.aktif ? [d.salonId] : [])));
  const anaVar = g.depolar.some((d) => d.kod === 'ANA' && d.aktif);
  const baglanan = alanlar.filter((a) => anaVar || depolu.has(a.salonId));
  if (baglanan.length === 0) return 'deposuz';
  const alanKonumu = new Map(g.konumlar.flatMap((k) => (k.alanId === null ? [] : [[k.alanId, k] as const])));
  const turuTakili = (a: HaritaAlani): boolean => { const k = alanKonumu.get(a.id); return k !== undefined && k.tur !== 'karantina' && k.satirSayisi > 0; };
  return baglanan.every(turuTakili) ? 'stoklu_tur' : 'eslenmemis';
}
export function karantinaYokIletisi(neden: KarantinaEksigi, amac: 'fason' | 'gkk'): string {
  const icin = amac === 'fason' ? 'fason dönüşü' : 'giriş kalite kontrolü';
  switch (neden) {
    case 'haritada_yok': return amac === 'fason' ? KARANTINA_KONUMU_YOK : GKK_KARANTINA_KONUMU_YOK;
    // 4604 D4: eşleme harita kaydında ve geçiş işinde kendiliğinden koşar; kişiye söylenecek tek adım haritayı kaydetmektir.
    case 'eslenmemis':
    case 'deposuz': return `Karantina alanı haritada var ama stok konumu henüz açılmadı; ${icin} için Fabrika Haritası'nı bir kez kaydedin.`;
    case 'stoklu_tur': return `Karantina alanının stok konumunda başka türde stok var; tür stok taşınmadan değişmez. ${icin} için stoğu taşıyın, sonra Fabrika Haritası'nı kaydedin.`;
  }
}
// 1246 (VARSAYIM): kalite kararı verilmiş GKK satırının stoğu karantinadan çıkmış ya da red olmuştur; ters hareket onu geri alamaz.
export function girisKontroluDuzeltmeEngeli(satirlar: readonly { miktar: string; bekleyen: string }[]): string | null {
  return satirlar.some((s) => binde(s.bekleyen) < binde(s.miktar))
    ? 'Bu belgede giriş kontrolü kararı verilmiş satır var; düzeltme onu geri alamaz. Farkı Kalite Merkezi ve Stok Merkezi\'nde düzeltin.'
    : null;
}
export function kaliteDegisimiEngeli(kaynak: KaliteDurumu, hedef: KaliteDurumu, mevcut: string, miktar: string): string | null {
  if (kaynak === hedef) return 'Kaynak ve hedef kalite durumu aynı.';
  if (binde(mevcut) < binde(miktar)) return `Bu kalite durumunda yeterli stok yok. Mevcut: ${bindenMetin(binde(mevcut))}.`;
  return null;
}

// 4823: kalite istasyonunun lot reddi ve kalkışı. Aranan her yer (adımın bir girdisi ya da sayılmış çıktısı) kendi miktarını satırlardan sırayla
// alır; bir satır iki yere sayılmaz. statuler null: her statü.
export interface LotReddiYeri { malzemeId: number; statuler: readonly (number | null)[] | null; adet: bigint; miktar: bigint }
export function lotReddiDagit<S extends { malzemeId: number; statuId: number | null; miktar: string }>(
  yerler: readonly LotReddiYeri[], satirlar: readonly S[],
): { yer: LotReddiYeri; alinan: (S & { alinan: bigint })[] }[] {
  const kalanlar = satirlar.map((s) => binde(s.miktar));
  return yerler.map((yer) => {
    let gereken = yer.miktar;
    const alinan: (S & { alinan: bigint })[] = [];
    satirlar.forEach((s, i) => {
      if (gereken <= 0n || s.malzemeId !== yer.malzemeId || (yer.statuler !== null && !yer.statuler.includes(s.statuId))) return;
      const m = kalanlar[i]! < gereken ? kalanlar[i]! : gereken;
      if (m <= 0n) return;
      alinan.push({ ...s, alinan: m });
      kalanlar[i]! -= m;
      gereken -= m;
    });
    return { yer, alinan };
  });
}
// Lot reddinin dokunmadığı miktar satırlardan düşülür: en eski satırdan, kol da parçasını önce oradan alır.
export function lotReddindenDus<S extends { malzemeId: number; statuId: number | null; miktar: string }>(satirlar: readonly S[], dokunulmaz: readonly LotReddiYeri[]): S[] {
  const dusulen = new Map<S, bigint>();
  const anahtarli = satirlar.map((s) => ({ ...s, satir: s }));
  for (const x of lotReddiDagit(dokunulmaz, anahtarli).flatMap((p) => p.alinan)) dusulen.set(x.satir, (dusulen.get(x.satir) ?? 0n) + x.alinan);
  return satirlar.flatMap((s) => {
    const kalan = binde(s.miktar) - (dusulen.get(s) ?? 0n);
    return kalan > 0n ? [{ ...s, miktar: bindenMetin(kalan) }] : [];
  });
}
// Redde geçen parça adedi: sayılmış çıktı (ilk `cikti` yer) ile girdinin toplamı. Birleştirmede birden çok girdi aynı parçanındır: en çoğu sayılır.
export function lotReddiAdedi(plan: readonly { yer: LotReddiYeri; alinan: readonly { alinan: bigint }[] }[], cikti: number): bigint {
  const adetler = plan.map(({ yer, alinan }) => {
    const m = alinan.reduce((t, x) => t + x.alinan, 0n);
    return m >= yer.miktar ? (yer.miktar > 0n ? yer.adet : 0n) : m * yer.adet / yer.miktar;
  });
  return adetler.slice(0, cikti).reduce((t, x) => t + x, 0n) + adetler.slice(cikti).reduce((en, x) => (x > en ? x : en), 0n);
}

// ---- Fason dönüşünün GKK'sı (3809) ------------------------------------------------------------------------------------------------
// Bekleyen: dönüşle karantinaya karar bekliyor giren eksi Kalite Merkezi'nin kararladığı; karantinadaki bakiye (elle taşınmış ya da imha
// edilmiş olabilir) bundan azsa bakiye kadar. Eksi çıkmaz.
export function fasonGkkBekleyeni(giren: string, kararlanan: string, bakiye: string): bigint {
  const fark = binde(giren) - binde(kararlanan);
  const b = binde(bakiye);
  const bekleyen = fark < b ? fark : b;
  return bekleyen > 0n ? bekleyen : 0n;
}
// Karar adetle verilir (fason dönüşü adetle girer); sıfır ya da bekleyeni aşan karar verilmez.
export function fasonGkkKarariEngeli(bekleyenAdet: number, adet: number): string | null {
  if (!Number.isInteger(adet) || adet <= 0) return 'Karar adedi sıfırdan büyük tam sayıdır.';
  if (bekleyenAdet <= 0) return 'Bu fason dönüşünde karar bekleyen parça yok.';
  if (adet > bekleyenAdet) return `Karar adedi bekleyeni aşıyor. Bekleyen: ${String(bekleyenAdet)} adet.`;
  return null;
}
export const FASON_GKK_GOREVI = 'stok.fason-gkk-bekliyor';
export const fasonGkkKaynagi = (uretimEmriId: number, opNo: number): string => `fason-gkk:${String(uretimEmriId)}:${String(opNo)}`;
// Stok miktarının adedi: adet başına miktar (dönen kartın biriminde) bilinmiyorsa null.
// Bir parçanın miktarı yuvarlanmadan bilinsin diye 10.000 parçanınkiyle verilir (5027). Ayrı kararların toplamı birkaç binde kayar: onda bir
// parçayı (en az 2 binde, en çok yarım parça) aşmayan eksik yuvarlamadır. Yuvarlaması olmayan birimde pay yoktur.
export const FASON_OLCEK = 10_000_000n;
const fasonPayi = (olcekli: bigint): bigint => {
  if (olcekli % 10_000n === 0n) return 0n;
  const pay = olcekli / 10n > 20_000n ? olcekli / 10n : 20_000n;
  return pay < olcekli / 2n ? pay : olcekli / 2n;
};
export const fasonAdedi = (miktar: bigint, olcekli: bigint | null): number | null =>
  olcekli === null || olcekli <= 0n ? null : miktar <= 0n ? 0 : Number((miktar * 10_000n + fasonPayi(olcekli)) / olcekli);
export const fasonKusurati = (miktar: bigint, olcekli: bigint | null): boolean => olcekli !== null && miktar > 0n && miktar * 10_000n <= fasonPayi(olcekli);
// 5027: GKK kararının miktarı. Kabul, kabul toplamının miktarına tamamlar (kabul edilen adet sonraki adımda eksik gelmez), bekleyenin sonu
// kabulse kalanın hepsini alır. Red, red toplamının aşağı yuvarlanmış miktarına tamamlar (ayrı ayrı yuvarlanan küçük kararlar adet düşürmez);
// kalan küsuratı ancak adımda dönecek parça kalmadıysa alır.
export function gkkKararMiktari(g: {
  red: boolean; adet: number; bekleyenAdet: number; bekleyen: bigint; kabul: bigint; oncekiRed: bigint; olcekli: bigint; gelecekVar: boolean;
}): bigint {
  const enCok = (x: bigint): bigint => (x < g.bekleyen ? x : g.bekleyen);
  const sonu = g.adet === g.bekleyenAdet;
  if (g.red) {
    const asagi = (adet: number): bigint => (BigInt(adet) * g.olcekli) / 10_000n;
    const tamamlayan = asagi((fasonAdedi(g.oncekiRed, g.olcekli) ?? 0) + g.adet) - g.oncekiRed;
    const m = tamamlayan > asagi(g.adet) ? tamamlayan : asagi(g.adet);
    return sonu && !(g.gelecekVar && fasonKusurati(g.bekleyen - m, g.olcekli)) ? g.bekleyen : enCok(m);
  }
  if (sonu) return g.bekleyen;
  const miktari = (n: number): bigint => (BigInt(n) * g.olcekli + 9_999n) / 10_000n;
  const kabulAdet = fasonAdedi(g.kabul, g.olcekli) ?? 0;
  const fazla = g.kabul - miktari(kabulAdet);
  const kusurat = fazla * 10_000n <= fasonPayi(g.olcekli) && fazla * -10_000n <= fasonPayi(g.olcekli) ? fazla : 0n;
  return enCok(miktari(kabulAdet + g.adet) - miktari(kabulAdet) - kusurat);
}

// 4825: karantinadaki red satırdan serbest bırakılan miktarın fason adımlarına düşen bölümleri, adımların sırasıyla. Adımın `miktar`ı dönüşünden
// karantinada duranın hepsidir; karar bekleyen bölümü red satırda aranmaz, artan red başka işindir ve hiçbir adımın sağlamına girmez. Lot
// ortaksa önce kendi dönüşü red olan adım, sonra ötekiler alır.
export function fasonRedBolumleri(birakilan: bigint, bekleyen: bigint, adimlar: readonly { miktar: bigint; redDuran: bigint }[]): bigint[] {
  const enAz = (x: bigint, y: bigint): bigint => (x < y ? x : y);
  let kalan = enAz(birakilan, adimlar.reduce((t, a) => t + a.miktar, 0n) - bekleyen);
  const bolumler = adimlar.map(() => 0n);
  for (const tavanlar of [adimlar.map((a) => enAz(a.redDuran, a.miktar)), adimlar.map((a) => a.miktar)]) {
    tavanlar.forEach((tavan, i) => {
      const ek = enAz(tavan - bolumler[i]!, kalan);
      if (ek > 0n) { bolumler[i] = bolumler[i]! + ek; kalan -= ek; }
    });
  }
  return bolumler;
}

// 4282 (Risk p6): emrin ayrılanı partilere adet oranında paylaştırılır. Pay bütün parçayla sayılan malzemede tam sayı
// (tamBolunur), diğerinde binde birdir; yuvarlamadan artan son paya eklenir, toplam ayrılanı aşmaz ve eksik bırakmaz. Ağırlığı 0 olan pay 0'dır.
export function rezervePaylari(miktar: bigint, agirliklar: readonly number[], tamSayi: boolean): bigint[] {
  const toplam = agirliklar.reduce((t, a) => t + BigInt(a), 0n);
  if (toplam <= 0n || miktar <= 0n) return agirliklar.map(() => 0n);
  const adim = tamSayi ? 1000n : 1n;
  const paylar = agirliklar.map((a) => ((miktar * BigInt(a)) / toplam / adim) * adim);
  let son = -1;
  agirliklar.forEach((a, i) => { if (a > 0) son = i; });
  paylar[son] = paylar[son]! + miktar - paylar.reduce((t, p) => t + p, 0n);
  return paylar;
}
// 5720: partilerin kendi adetleri için gereken, ayrılandan azsa fazlası reddedilmiş ya da kararını bekleyen parçadır ve hiçbirine ayrılmaz; oranla
// bölünseydi parti hiç saymayacağı sağlam parçayı tutar, öteki kırmızıdan sayardı. null: gereken bilinmiyor ya da ayrılan yetmiyor.
export function gerekenPaylari(miktar: bigint, gerekenler: readonly bigint[]): bigint[] | null {
  return gerekenler.every((x) => x > 0n) && gerekenler.reduce((t, x) => t + x, 0n) < miktar ? [...gerekenler] : null;
}

// 4359: malzemenin stok ayrıntısını açan ucun yetkisi (uclar.ts GET /stok/malzemeler/:id; testle eşit tutulur).
export const STOK_OKUMA_ISLEMLERI = ['sayfa.stok', ...STOK_ISLEMLERI] as const;

// 4404: malzeme etiketindeki adımlar. 4666: sonraki teslim kaydındaki adımdır (hedefIsEmriId; teslim anında teslimAdimiBul ya da kişinin
// seçimi), etiket tahmin etmez. Adım çıktısı parçada yapıldığı parçanın çıktığı adım; kayıtta adım yoksa sonraki rotadaki sıradaki adımdır
// (bağlı değil: rotadan, bırakılan yerden değil). Statüsüz parçada yapıldığı kaynak istasyonda sonrakinden önceki son adım; sonraki yoksa
// kaynak istasyonun son adımı. Karşılığı yoksa null (uydurulmaz).
export function teslimEtiketAdimlari<A extends TeslimRotaAdimi>(
  adimlar: readonly A[], kaynakIstasyonId: number | null, hedefIsEmriId: number | null, parcaStatuId: number | null,
): { kaynak: A | null; hedef: A | null; bagli: boolean } {
  const sirali = rotaSirasi(adimlar);
  const kayitli = hedefIsEmriId === null ? null : sirali.find((a) => a.id === hedefIsEmriId) ?? null;
  const cikti = parcaninCiktigiAdim(sirali, parcaStatuId);
  if (cikti !== null) return { kaynak: cikti, hedef: kayitli ?? parcaninSiradakiAdimi(sirali, parcaStatuId), bagli: kayitli !== null };
  const kaynaktakiler = kaynakIstasyonId === null ? [] : sirali.filter((a) => a.istasyonId === kaynakIstasyonId && (kayitli === null || a.sira < kayitli.sira));
  return { kaynak: kaynaktakiler.at(-1) ?? null, hedef: kayitli, bagli: kayitli !== null };
}

// 4492: sayım düzeltmesi önce emrin eksiden çevirdiği partisiz payı geri çevirir; istasyondaki açık eksi kapanır, partili parça adım
// statüsünde kalır. Pay partisiz satırların gerçek bakiyesini aşmaz (Risk U1: adım statüsünde kimliksiz eksi doğmaz); kalan bugünkü sırayla.
// paylar (4989): önce kendi sırasıyla, her sınırda satırdan en çok o kadar alınır; kalan bugünkü sırayla.
export function eksiOnceGeriCevir<T extends { partiId: number | null; serbest: string; kaliteDurumu?: KaliteDurumu }>(
  kaynaklar: readonly T[], istenen: bigint, eksiPayi: bigint, paylar: { sira: readonly T[]; sinirlar: readonly ((kaynak: T) => bigint)[] } = { sira: [], sinirlar: [] },
  tavan: (kalite: KaliteDurumu, istenen: bigint) => bigint = kaliteTavanlariyla([]),
): (T & { miktar: bigint })[] {
  const alinan = new Map<T, bigint>();
  let kalan = istenen;
  const al = (k: T, sinir: bigint): bigint => {
    const m = tavan(k.kaliteDurumu ?? 'serbest', enAzi(enAzi(binde(k.serbest) - (alinan.get(k) ?? 0n), sinir), kalan));
    if (m <= 0n) return 0n;
    alinan.set(k, (alinan.get(k) ?? 0n) + m);
    kalan -= m;
    return m;
  };
  let pay = enAzi(eksiPayi, istenen);
  for (const k of kaynaklar) if (k.partiId === null && pay > 0n) pay -= al(k, pay);
  for (const sinir of paylar.sinirlar) for (const k of paylar.sira) al(k, sinir(k) - (alinan.get(k) ?? 0n));
  for (const k of kaynaklar) if (kalan > 0n) al(k, kalan);
  return [...alinan].map(([k, miktar]) => ({ ...k, miktar }));
}

// 4989: aynı lotta birden çok emrin parçası, ayrı kalite satırlarında durabilir. Geri çevrilen parça önce emrin satırdaki kendi payı, sonra geldiği
// emirlerinki, sonra kimsenin olmayanıdır; öteki emirlerin kesin payına (kapanmış emrinki dahil) ancak bunlar yetmeyince geçilir.
export function geriCevirmeSinirlari<T>(emir: number, ustler: readonly number[], satir: (kaynak: T) => { serbest: bigint; kesin: ReadonlyMap<number, bigint> }): ((kaynak: T) => bigint)[] {
  const payi = (kaynak: T, emirler: readonly number[]): bigint => emirler.reduce((t, e) => t + (satir(kaynak).kesin.get(e) ?? 0n), 0n);
  return [(k) => payi(k, [emir]), (k) => payi(k, [emir, ...ustler]), (k) => satir(k).serbest - payi(k, [...satir(k).kesin.keys()].filter((e) => e !== emir && !ustler.includes(e)))];
}

// 4883: sağlam sayı istasyondan ayrılmış parçanın altına inemez. Miktarlar binde, malzeme biriminde; adetler binde.
// emirler: emir ve katılmış kolları. paylar: konumda bu hâlde her emrin payı. duran: konumda emrin görebildiği bakiye; aynı lottaki başka
// emrin payı ondan düşülür. Emirsiz taşıma payları bozabildiğinden emrin kendi payı ile "başkasından kalan"ın büyüğü alınır.
// Sayımı stoğa hiç yansımamış kısım engel olmaz. Döner null: geçer. ayrilan: istasyondan ayrılmış adet (yukarı yuvarlanır); buradan:
// işlemenin bir kısmı başka istasyonda, bu istasyondan en çok bu kadar geri alınır.
// konumdakiPay: emrin orada duran parçası; geri çevirme de bunu aşmaz (yansımamış sayım, aynı lottaki öteki emrin parçasını geri çevirmez).
interface KonumPaylari { emirler: readonly number[]; paylar: readonly { uretimEmriId: number; miktar: bigint }[]; duran: bigint }
const miktarlar = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
export function konumdakiPay(g: KonumPaylari): bigint {
  const benim = (id: number): boolean => g.emirler.includes(id);
  const pay = miktarlar(g.paylar.filter((p) => benim(p.uretimEmriId)));
  const baskasi = miktarlar(g.paylar.filter((p) => !benim(p.uretimEmriId) && p.miktar > 0n));
  const enCok = pay > g.duran - baskasi ? pay : g.duran - baskasi;
  return enCok <= 0n ? 0n : enAzi(enCok, g.duran);
}
export type AyrilanSiniri = { ayrilan: bigint } | { buradan: bigint } | { yolda: bigint };
export function ayrilanSiniri(g: KonumPaylari & {
  cevrilen: readonly { burada: boolean; miktar: bigint }[]; istenen: bigint; azalis: { adet: bigint; kalan: bigint };
}): AyrilanSiniri | null {
  if (g.istenen <= 0n || g.azalis.adet <= 0n) return null;
  const eldeki = konumdakiPay(g);
  const sayilan = g.istenen * (g.azalis.kalan + g.azalis.adet) / g.azalis.adet;
  const yansiyan = enAzi(sayilan, miktarlar(g.cevrilen));
  const gereken = g.istenen - (sayilan - yansiyan);
  if (gereken <= eldeki) return null;
  const adede = (m: bigint, yukari: boolean): bigint => (m * g.azalis.adet + (yukari ? g.istenen * 1000n - 1n : 0n)) / (g.istenen * 1000n);
  const baskaYerde = miktarlar(g.cevrilen.filter((x) => !x.burada && x.miktar > 0n));
  if (baskaYerde > 0n && gereken > yansiyan - baskaYerde) return { buradan: adede(eldeki, false) };
  return { ayrilan: adede(yansiyan - baskaYerde - eldeki, true) };
}
const opOnEki = (opNo: number | null): string => (opNo === null ? '' : `OP ${String(opNo)}: `);
export const ayrilanEngeli = (opNo: number | null, s: AyrilanSiniri): string => opOnEki(opNo) + ('yolda' in s
  ? `kalite kararı bekleyen ${String(s.yolda)} adet yolda; sayıyı azaltmak için önce teslimi geri çekin.`
  : 'buradan' in s
  ? `bu istasyondan en çok ${String(s.buradan)} adet geri alınabilir; kalanını sayıldığı istasyondan geri alın.`
  : `${String(s.ayrilan)} adet bu istasyondan ayrıldı (gönderildi, sonraki adımda sayıldı ya da hurdaya ayrıldı); sayı bunun altına düşürülemez.`);
export const ayrilanUyarisi = (opNo: number | null, s: AyrilanSiniri): string => ('yolda' in s
  ? `${opOnEki(opNo)}kalite kararı bekleyen ${String(s.yolda)} adet yolda olduğu için stokta işlenmiş kaldı.`
  : 'buradan' in s
  ? `${opOnEki(opNo)}işlenen parçanın bir kısmı başka istasyonda; stokta işlenmiş kaldı.`
  : `${opOnEki(opNo)}${String(s.ayrilan)} adet istasyondan ayrıldığı için stokta işlenmiş kaldı.`);

// 4492: hurda ve sarf geri almada emrin onaylı eksi partisiz çıkışı, yerinde (konum, statü) partisiz bakiye hâlâ eksiyken önce geri alınır;
// öne alınan miktar yer başına açık eksiyi aşmaz (Risk U2: kimliksiz artı stok doğmaz). Adımlar sırayla geri alınır; son adım kalan
// çıkışlar ve kalan miktardır (bugünkü sıra, en yeniden). enCok: istenenin eksiden dönebilecek bölümü.
export const eksiYeri = (konumId: number, statuId: number | null): string => `${String(konumId)}:${String(statuId)}`;
export function eksiOnceGeriAlimi<T extends { miktar: string; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; onayliEksi: boolean }>(
  cikislar: readonly T[], acikEksi: ReadonlyMap<string, bigint>, istenen: bigint, enCok = istenen,
): { cikislar: T[]; miktar: bigint }[] {
  const adimlar: { cikislar: T[]; miktar: bigint }[] = [];
  const kullanilan = new Set<T>();
  let eksiden = 0n;
  const eksiler = cikislar.filter((h) => h.onayliEksi && h.partiId === null && h.kaliteDurumu === 'serbest');
  for (const yer of new Set(eksiler.map((h) => eksiYeri(h.konumId, h.statuId)))) {
    const satirlar = eksiler.filter((h) => eksiYeri(h.konumId, h.statuId) === yer);
    const miktar = enAzi(enAzi(enCok - eksiden, acikEksi.get(yer) ?? 0n), satirlar.reduce((t, h) => t + binde(h.miktar), 0n));
    if (miktar <= 0n) continue;
    const secilen: T[] = [];
    let t = 0n;
    for (const h of satirlar) { if (t >= miktar) break; secilen.push(h); kullanilan.add(h); t += binde(h.miktar); }
    adimlar.push({ cikislar: secilen, miktar });
    eksiden += miktar;
  }
  adimlar.push({ cikislar: cikislar.filter((h) => !kullanilan.has(h)), miktar: istenen - eksiden });
  return adimlar;
}

// 5055: azalan sayımdan sonra adımda kalan adedin bu kalemden gerektirdiği miktar (yukarı yuvarlı); miktar azalan adedin payıdır.
export const kalanSarfi = (miktar: bigint, sayim: { onceki: bigint; adet: bigint }): bigint =>
  sayim.adet <= 0n || sayim.onceki <= 0n ? 0n : (miktar * sayim.onceki + sayim.adet - 1n) / sayim.adet;
// Çıkışların hâl hâl, kalan sayımın gerektirdiğini aşan payı; toplamı en çok istenen kadar.
export function fazlaCikislar(
  cikislar: readonly { statuId: number | null; miktar: string }[], kalemler: readonly { statuId: number | null; gereken: bigint }[], istenen: bigint,
): { statuId: number | null; miktar: bigint }[] {
  const fazlalar: { statuId: number | null; miktar: bigint }[] = [];
  let kalan = istenen;
  for (const statuId of new Set(cikislar.map((h) => h.statuId))) {
    const duran = cikislar.filter((h) => h.statuId === statuId).reduce((t, h) => t + binde(h.miktar), 0n);
    const gereken = kalemler.filter((k) => k.statuId === statuId).reduce((t, k) => t + k.gereken, 0n);
    const miktar = enAzi(kalan, duran - gereken);
    if (miktar <= 0n) continue;
    fazlalar.push({ statuId, miktar });
    kalan -= miktar;
  }
  return fazlalar;
}

// 4748: açık eksinin bu teslimden kapanacak payı. Eksi teslim gönderilmeden önce yazıldıysa sayılan parça teslimin içinde değildir, defterde
// kaynakta durur: önce kaynakta kalandan kapanır. Alınandan kapansaydı eldeki parça sonraki sayımda eksik çıkardı. Yolda iken sayılan parça ise
// teslimin kendisidir.
export function eksiKapanisPayi(eksi: { miktar: bigint; teslimdenOnce: boolean }, kalan: { alinan: bigint; kaynakta: bigint }): { kaynaktan: bigint; alinandan: bigint } {
  const kaynaktan = eksi.teslimdenOnce ? enAzi(eksi.miktar, kalan.kaynakta) : 0n;
  return { kaynaktan, alinandan: enAzi(eksi.miktar - kaynaktan, kalan.alinan) };
}

// 4940: ortak lotsuz satırda ailenin (emir ve bölünen kolları) açık eksisi: satırın kendi eksisi ya da öteki emirlerin neti (oteki) düşülünce
// kalan eksi, hangisi büyükse; en çok ailenin kendi eksi neti. Öteki emrin parçası satırı yükseltir ama bu eksiyi kapatmaz; emirsiz giriş
// (sayım fazlası) kapatır. Ötekilerin eksisi de düşülür, yoksa sayımla kapanmış eksi yeniden açık görünür.
export const lotsuzSatirAcigi = (s: { bakiye: bigint; kendi: bigint; oteki: bigint }): bigint => {
  const satirda = s.oteki > 0n ? s.oteki - s.bakiye : -s.bakiye;
  const acik = enAzi(satirda, -s.kendi);
  return acik > 0n ? acik : 0n;
};

// 4919: işin ortak lotsuz satırda duran kendi parçası (yola çıkan düşülmüş), satırda gerçekten duran kadar: bakiye ile başka işlerin orada açık
// eksisi. gorunen: işe bakiyeden zaten verilen.
export const ortuluPay = (s: { kendi: bigint; kendiYolda: bigint; bakiye: bigint; yolda: bigint; otekiEksi: bigint }, gorunen: bigint): bigint => {
  const pay = enAzi(s.kendi - s.kendiYolda, s.bakiye - s.yolda + s.otekiEksi) - gorunen;
  return pay > 0n ? pay : 0n;
};

// 4975: ortak lotsuz satırda her emrin açık eksisi. Satırın bakiyesi yalnız toplamı söyler: bir emrin duran parçası ötekinin eksisini gizler.
// Toplam açık, ailelerin duran parçası eksi bakiyedir (emirsiz giriş, ör. sayım fazlası, kapatır); eski emirden başlayarak düşülür. Emrinki ne
// kendi eksi netini ne ailesinin açığını aşar: kolun ya da üstün orada duran parçası ailenin eksisini karşılar. netler: katılmış kolunki
// katıldığı emirde toplanmış. ayrilmis: satırda sahibi yazılmadan duran ama başka işe ayrılmış parça; o eksiyi kapatmaz (5048).
export function lotsuzSatirEksileri(bakiye: bigint, netler: ReadonlyMap<number, bigint>, ustleri: (emir: number) => readonly number[], ayrilmis = 0n): Map<number, bigint> {
  const kendi = kolEksisiUstten(netler, ustleri);
  const kok = (emir: number): number => ustleri(emir).at(-1) ?? emir;
  const aileler = new Map<number, bigint>();
  for (const [emir, net] of kendi) aileler.set(kok(emir), (aileler.get(kok(emir)) ?? 0n) + net);
  let kalan = [...aileler.values()].reduce((t, x) => (x > 0n ? t + x : t), 0n) + ayrilmis - bakiye;
  const eksiler = new Map<number, bigint>();
  for (const [emir, net] of [...kendi].sort(([a], [b]) => a - b)) {
    const acik = enAzi(enAzi(-net, -aileler.get(kok(emir))!), kalan);
    if (acik <= 0n) continue;
    eksiler.set(emir, acik);
    aileler.set(kok(emir), aileler.get(kok(emir))! + acik);
    kalan -= acik;
  }
  return eksiler;
}
// 5048: işin eksisi satırdan harcadığını aşmaz. İş yazılmadan gelmiş parçayı taşıyan ya da onayla başka işe veren işin neti eksi görünür; eksi değildir.
export const eksiNeti = (net: bigint, tuketilen: bigint): bigint => (net >= 0n ? net : -enAzi(-net, tuketilen));
// 4975: kapanan emrin istasyondaki eksisini aynı yerdeki öteki satırlar (lotlu ya da başka kalite) karşılar: parça geldi, eksi satır durur. Ailenin
// kendi parçası yalnız onun eksisini karşılar, başka emrinki karşılamaz; kimsenin olmayan (emirsiz gelmiş lot) eski emirden başlayarak dağıtılır.
export function karsilanmayanEksiler(
  eksiler: ReadonlyMap<number, bigint>, satirlar: readonly { bakiye: bigint; netler: ReadonlyMap<number, bigint> }[], kok: (emir: number) => number,
): Map<number, bigint> {
  const kalan = new Map([...eksiler].sort(([a], [b]) => a - b));
  let sahipsiz = 0n;
  for (const s of satirlar) {
    const aileler = new Map<number, bigint>();
    for (const [emir, net] of s.netler) aileler.set(kok(emir), (aileler.get(kok(emir)) ?? 0n) + net);
    let artan = s.bakiye;
    for (const net of aileler.values()) if (net > 0n) artan -= net;
    if (artan > 0n) sahipsiz += artan;
    for (const [emir, eksi] of kalan) {
      const al = enAzi(enAzi(eksi, aileler.get(kok(emir)) ?? 0n), s.bakiye);
      if (al <= 0n) continue;
      kalan.set(emir, eksi - al);
      aileler.set(kok(emir), aileler.get(kok(emir))! - al);
    }
  }
  for (const [emir, eksi] of kalan) {
    const al = enAzi(eksi, sahipsiz);
    if (al <= 0n) continue;
    kalan.set(emir, eksi - al);
    sahipsiz -= al;
  }
  return new Map([...kalan].filter(([, eksi]) => eksi > 0n));
}

// 5000: kapanmış işin parçası yalnız sonraki istasyondaki eksisini kapatmak için gönderilir ya da alınır.
export const kapaliIsIletisi = (durum: 'bitti' | 'iptal', pay: bigint): string => {
  const is = durum === 'bitti' ? 'Bu iş bitti' : 'Bu iş iptal edildi';
  return pay === 0n ? `${is}; buradaki parça onun eksiğini kapatmaz.` : `${is}; eksiğini kapatmak için buradan en çok ${bindenMetin(pay)} gönderilir.`;
};
// 5060: hammadde hangi raftan çıkarsa çıksın eksiği kapatır; sınır gittiği istasyondaki eksiktir.
export const kapaliIsFazlaIletisi = (durum: 'bitti' | 'iptal', enCok: bigint): string =>
  `${durum === 'bitti' ? 'Bu iş bitti' : 'Bu iş iptal edildi'}; eksiğinden fazlası alınmaz, en çok ${bindenMetin(enCok)} alınabilir.`;
export const kapaliIsHamIletisi = (durum: 'bitti' | 'iptal', eksik: bigint): string => {
  const is = durum === 'bitti' ? 'Bu iş bitti' : 'Bu iş iptal edildi';
  return eksik === 0n ? `${is}; seçilen istasyonda bu hammaddeden eksiği yok.` : `${is}; eksiğini kapatmak için seçilen istasyona en çok ${bindenMetin(eksik)} gönderilir.`;
};
// 4475: depo emrin seçilen adımına teslim eder. Adım o emrin olmalı ve teslim yeri adımın istasyonu olmalı; ikisi tutmazsa etiket
// yanlış adımı yazardı (kayıt bozulur). Bitmiş adıma teslim engel değildir (ekran uyarır); iptal edilmiş adımda iş yapılmaz.
// İstasyonsuz adımda yer denetlenmez.
export function hedefAdimEngeli(adim: { opNo: number; istasyonId: number | null; iptal?: boolean } | undefined, hedefIstasyonId: number | null): string | null {
  if (adim === undefined) return 'Seçilen adım bu emrin adımı değil.';
  if (adim.iptal === true) return `Seçilen adım (OP ${String(adim.opNo)}) iptal edilmiş.`;
  if (adim.istasyonId !== null && adim.istasyonId !== hedefIstasyonId) return `Teslim yeri seçilen adımın (OP ${String(adim.opNo)}) istasyonu değil.`;
  return null;
}

// 4494 D2: lotsuz teslimle açılacak kartın lotu emrin mal kabul lotlarından çıkarılır; yalnız tek lot varsa ve o lot kart açılabilir
// bir lotsa. Birden çok lot ya da hiç lot yoksa lot uydurulmaz (kart lotsuz, "Lot bekliyor").
export function kartLotuSec(lotlar: readonly { id: number; uretimEmriId: number | null }[]): number | null {
  const ayri = [...new Map(lotlar.map((l) => [l.id, l])).values()];
  return ayri.length === 1 && refakatLotEngeli(ayri[0]!) === null ? ayri[0]!.id : null;
}
