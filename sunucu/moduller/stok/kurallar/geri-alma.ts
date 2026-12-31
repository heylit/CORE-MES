// Hareketi geri alma ve mal kabul düzeltmesi.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { girisKontroluDuzeltmeEngeli } from './fason.ts';
import { type MalzemeTuru, partiGereksinimi, stoklanirMi } from './ortak.ts';

// ---- Geri alma (DEP-17, DEP-18, DEP-19, DEP-53) -------------------------------------------------------------------------
// elleAkis: Stok Merkezi'nden elle geri almada hareketi yazan akış (1388 a); akışın kendi geri alması ve elle hareket null verir.
export interface GeriAlinacak { tur: string; geriAlindi: boolean; malKabulSatiriMi: boolean; disCagriMi: boolean; elleAkis?: string | null }
const AKIS_ADI: Readonly<Record<string, string>> = {
  terminal: 'üretim terminali', fason: 'fason', sevk: 'sevkiyat', kalite: 'Kalite Merkezi', cnc: 'CNC kurulum', emir: 'üretim emri',
};
// 4748: emrin eksisini kapatan hareketin notu. Fason dönüşünü lotuna kavuşturan hareket dönüşün önekini taşır ama yeni bir dönüş değildir.
export const EKSI_KAPANDI = 'eksiyi kapattı';
const HAREKET_NOTU_SINIRI = 200;
const eksiKapanisiIsareti = (teslimNo: string | null): string => `${teslimNo === null ? 'İlerleyen parça' : `Teslim ${teslimNo}`} ${EKSI_KAPANDI}`;
export const eksiKapanisiNotu = (teslimNo: string | null, aciklama: string | null): string =>
  [eksiKapanisiIsareti(teslimNo), aciklama].filter((x) => x !== null).join(' · ').slice(0, HAREKET_NOTU_SINIRI);
// Çıkışın kendi açıklaması başta kalır: hurda düzeltmesi geri alacağı çıkışı onun başından tanır. Sığmazsa açıklama kısalır, işaret kesilmez:
// hareket eksi kapanışı olduğu işaretinden tanınır (5007).
export function eksiKapanisiCikisNotu(teslimNo: string | null, aciklama: string | null): string {
  const isaret = eksiKapanisiIsareti(teslimNo);
  return aciklama === null ? isaret : `${aciklama.slice(0, HAREKET_NOTU_SINIRI - isaret.length - 3)} · ${isaret}`;
}
// İşaret notun başında ya da sonundadır; kişinin kendi açıklamasında geçen söz sayılmaz.
const KAPANIS_NOTU = new RegExp(`^(İlerleyen parça|Teslim \\S+) ${EKSI_KAPANDI}( · |$)|(^| · )(İlerleyen parça|Teslim \\S+) ${EKSI_KAPANDI}$`, 'u');
export const eksiKapanisiMi = (aciklama: string | null): boolean => aciklama !== null && KAPANIS_NOTU.test(aciklama);
// Kapanışın yeniden yazdığı hareketin kendi açıklaması, işaretsiz.
export const kapananinAciklamasi = (aciklama: string): string => aciklama.replace(KAPANIS_NOTU, '');
// Kapanışı yazan teslimin numarası; ilerleyen parçanın kapanışında teslim yoktur.
export function kapatanTeslimNo(aciklama: string | null): string | null {
  const m = aciklama === null ? null : KAPANIS_NOTU.exec(aciklama);
  return /^Teslim (\S+)$/u.exec(m?.[1] ?? m?.[4] ?? '')?.[1] ?? null;
}

// 5007: sayılmış parçanın teslimi, sayım düşmeden geri alınmaz. eksik: teslim miktarından, o yerde aynı lot ve hâlde duran ve işin olan kısım düşülür.
// oteki: lotsuz satırda öteki işlerin eksisi, duran parçayı gizler. emirsiz: hiçbir işe bağlı olmayan duran parça; iş onu harcadıysa kendi
// parçası yerindedir, eksiği o örter. Öteki işin parçası örtmez. net null: teslim işsizdir, yalnız duran parçaya bakılır.
export function teslimdenEksilen(a: { miktar: bigint; bakiye: bigint; oteki: bigint; net: bigint | null; emirsiz: bigint }): bigint {
  const duran = a.bakiye + a.oteki;
  const payi = a.net === null ? duran : a.net + (a.emirsiz > 0n ? a.emirsiz : 0n);
  const isin = duran < payi ? duran : payi;
  const eksik = a.miktar - (isin > 0n ? isin : 0n);
  return eksik > 0n ? eksik : 0n;
}
// Sayımın düşürüleceği yol (uretim-emirleri `sayimDusmeYolu`) ve onu yapabilen roller.
export interface SayimDusmesi { emirNo: string; opNo: number; dusurulecekOplar: readonly number[]; yer: 'terminal' | 'akis' | 'kalite' | 'smartes' | 'gecmis'; kapanisKilitli: boolean; roller: readonly string[] }
const ustenAsagi = (oplar: readonly number[]): string => (oplar.length === 1 ? `OP ${String(oplar[0])}` : `önce ${oplar.map((n) => `OP ${String(n)}`).join(', sonra ')}`);
function dusurmeYolu(y: SayimDusmesi): string {
  const kimler = y.roller.length === 0 ? '' : ` (yapabilenler: ${y.roller.join(', ')})`;
  const kapanis = y.kapanisKilitli ? 'Önce işin kapanışı açılmalı. ' : '';
  if (y.yer === 'kalite') return `${kapanis}Sayım hatalı parça kararıyla yazıldı; önce Kalite Merkezi'nde düzeltilir`;
  if (y.yer === 'smartes') return `${kapanis}Önce ${ustenAsagi(y.dusurulecekOplar).replace(/^önce /, '')} sayımı SmartES'te düşürülür`;
  if (y.yer === 'gecmis') return `${kapanis}Sayım geçmiş girişle yazıldı; önce o giriş geri alınır`;
  if (y.yer === 'terminal') return `${kapanis}Önce sayımı düşürün: terminalden ya da Kayıtlar sayfasında "Düzelt" ile${kimler}`;
  return `${kapanis}Kayıtlar sayfasında "Düzelt" ile ${ustenAsagi(y.dusurulecekOplar)} sayımını düşürün${kimler}`;
}
// 5280: alınmadan sayılan parça, teslim alınırken sayıldığı yere lotuyla döner; gittiği yerde hiç durmadığı için teslim, sayım düşse de bütün
// miktarıyla geri alınmaz.
export interface SayildigiYereDonen { yer: string; miktar: string }
const birimli = (miktar: string, parca: boolean, birim: string | null): string => (parca ? `${miktar} parçası` : [miktar, birim].filter((x) => x !== null).join(' '));
const donenMetni = (g: { donenler: readonly SayildigiYereDonen[]; parca: boolean; birim: string | null }): string =>
  `${g.donenler.map((d) => `${birimli(d.miktar, g.parca, g.birim)} (${d.yer})`).join(', ')} alınmadan sayıldığı için sayıldığı yere döndü`;
export const donenTeslimEngeli = (g: { donenler: readonly SayildigiYereDonen[]; parca: boolean; birim: string | null; kalanVar: boolean }): string =>
  `Bu teslim${g.parca ? 'in' : 'den'} ${donenMetni(g)}. ${g.kalanVar ? 'Teslim geri alınmaz; kalanı yeni teslimle gönderin.' : 'Geri alınacak bir şey kalmadı.'}`;
export function sayilmisTeslimEngeli(g: { miktar: string; parca: boolean; birim: string | null; yol: SayimDusmesi | null; donenler?: readonly SayildigiYereDonen[] }): string {
  const ne = `Bu teslim${g.parca ? 'in' : 'den'} ${birimli(g.miktar, g.parca, g.birim)}`;
  if (g.yol === null) return `${ne} bu yerde aynı lotla durmuyor; önce sonraki hareketi geri alın.`;
  const bas = `${ne} ${g.yol.emirNo} OP ${String(g.yol.opNo)} sayımında. ${dusurmeYolu(g.yol)}`;
  return g.donenler === undefined || g.donenler.length === 0 ? `${bas}, sonra teslimi geri alın.` : `${bas}. ${donenMetni({ ...g, donenler: g.donenler })}: sayım düşünce kalanı yeni teslimle gönderin.`;
}
export const ELLE_CIKIS_DURUYOR = 'Bu taşıma, elle yazılan çıkışın lotunu yerine getirdi; önce o çıkışı geri alın.';
const KAPANIS_GERI_ALINMAZ = 'Bu hareketi eksi kapatma yazdı, geri alınmaz ve düzeltilmez.';
export const donenKapanisEngeli = (teslimNo: string, g: { donenler: readonly SayildigiYereDonen[]; parca: boolean; birim: string | null }): string =>
  `${KAPANIS_GERI_ALINMAZ} Teslim ${teslimNo}: ${donenMetni(g)}. Sayım yanlışsa sayımı düzeltin; teslim yanlışsa kalanı yeni teslimle gönderin.`;
// teslimli: kapanış teslim alınınca yazılmıştır; ilerleyen parçanın kapanışında geri alınacak teslim yoktur.
export function eksiKapanisiEngeli(aciklama: string | null, yol: SayimDusmesi | null): string {
  if (yol === null) return `${KAPANIS_GERI_ALINMAZ} Sayım yanlışsa sayımı düzeltin.`;
  const teslimli = aciklama !== null && !aciklama.includes(eksiKapanisiIsareti(null));
  return `${KAPANIS_GERI_ALINMAZ} ${yol.emirNo} OP ${String(yol.opNo)} sayımı yanlışsa: ${dusurmeYolu(yol)}${teslimli ? ', sonra teslimi geri alın' : ''}.`;
}
export function geriAlmaEngeli(h: GeriAlinacak): string | null {
  if (h.tur === 'geri_alma') return 'Geri alma hareketi geri alınmaz.';
  if (h.geriAlindi) return 'Bu hareket zaten geri alındı.';
  if (h.malKabulSatiriMi) return 'Mal kabul hareketi tek başına geri alınmaz; belgeyi düzeltin.';
  if (h.disCagriMi) return 'Otomatik hareket yalnız onu yazan çağrıyla geri alınır.';
  if (h.elleAkis != null) return `Bu hareketi ${AKIS_ADI[h.elleAkis] ?? h.elleAkis} akışı yazdı; Stok Merkezi'nden geri alınmaz, yalnız o akış geri alır.`;
  return null;
}
// Kalite durumunu yalnız Kalite Merkezi yazar (229 a): kaliteyi değiştiren hareket onun kararıdır, stok geri almasıyla çevrilmez (denetim #16).
export function kaliteKarariHareketiMi(h: { kaynakKaliteDurumu: KaliteDurumu | null; hedefKaliteDurumu: KaliteDurumu | null }): boolean {
  return h.kaynakKaliteDurumu !== null && h.hedefKaliteDurumu !== null && h.kaynakKaliteDurumu !== h.hedefKaliteDurumu;
}
// Ürün sevkinin hareket açıklaması (235 a); iş kimliği açıklamadan okunur.
export const URUN_SEVKI = 'Ürün sevki · iş ';
export const sevkAciklamasi = (isId: number, emirNo: string, adim: 'yola' | 'teslim'): string =>
  `${URUN_SEVKI}${String(isId)} · emir ${emirNo} · ${adim === 'yola' ? 'yola çıktı' : 'teslim edildi'}`;
const SEVK_TESLIMI = /^Ürün sevki · iş (\d+) · emir .+ · teslim edildi(?: · red parça)?$/;
// Hareket bir ürün sevkinin teslim çıkışıysa işin kimliği; değilse null.
export function sevkTeslimIsi(h: { tur: string; cikisNedeni: string | null; aciklama: string | null }): number | null {
  if (h.tur !== 'cikis' || h.cikisNedeni !== 'sevk' || h.aciklama === null) return null;
  const m = SEVK_TESLIMI.exec(h.aciklama);
  return m ? Number(m[1]) : null;
}
// Soru 186 a: faturalı sevkin stok çıkışı geri alınmaz; önce fatura iptal edilir ya da tamamı iade edilir (numaralar finanstan gelir).
export const faturaliSevkEngeli = (faturaNolari: readonly string[]): string | null =>
  (faturaNolari.length === 0 ? null : `Sevk faturalandı (${faturaNolari.join(', ')}); stok çıkışı geri alınmaz. Önce faturayı iptal edin ya da iade kesin.`);
// Geri almanın yönü: kaynak ve hedef yer değiştirir.
export function tersYon(kaynak: number | null, hedef: number | null): { kaynak: number | null; hedef: number | null } {
  return { kaynak: hedef, hedef: kaynak };
}

// ---- Mal kabul düzeltmesi (DEP-53) ----------------------------------------------------------------------------------------
// Belge değişmez: düzeltme yeni belgedir ve eski belgenin bütün satırlarını aynı işlemde ters çevirir. Bir belge bir kez
// düzeltilir; düzeltme belgesi de ayrıca düzeltilebilir (zincir). Eski satırların Logo durumu değişmez.
export function duzeltmeEngeli(b: { duzeltildi: boolean }): string | null {
  return b.duzeltildi ? 'Bu belge zaten düzeltildi; son düzeltme belgesini düzeltin.' : null;
}

// Belgenin düzeltilemediği durumlar, düzeltmenin denetlediği sırayla. Başlangıç stoğu (3129) satır satır düzeltilmez, bütün geri alınır. Fason
// işinden dönen satırın stoğu emir adımıyla yazılmıştır (statü çevirme, sarf, çıktı); tek hareketle geri alınamaz.
export function duzeltmeEngelleri(b: { duzeltildi: boolean; tur: string; emirAdimi: boolean; gkk: readonly { miktar: string; bekleyen: string }[] }): string | null {
  const engel = duzeltmeEngeli(b);
  if (engel) return engel;
  if (b.tur === 'baslangic') return 'Başlangıç stoğu belgesi düzeltilmez; belge ayrıntısından bütün olarak geri alın.';
  if (b.emirAdimi) return 'Bu belgede fason işinden dönen parça var; düzeltme onu geri alamaz. Farkı Stok Merkezi\'nde hareketle düzeltin.';
  return girisKontroluDuzeltmeEngeli(b.gkk);
}

// 4477 (kullanıcı 14.12 a): kartın GKK ayarı satın almada ve siparişsiz "diğer" girişte geçerlidir; açılış ve fason dönüşü kendi yolundadır.
// 4892 (kullanıcı 23.12 a): müşteriden dönen parçanın durumu bilinmez; iade kartın ayarına bakmadan giriş kontrolünden geçer.
export const GKK_ISTEYEN_GIRIS_TURLERI: readonly string[] = ['satin_alma', 'diger'];
export const girisKontrolundenGecer = (tur: string, kartGkk: boolean): boolean => tur === 'iade' || (kartGkk && GKK_ISTEYEN_GIRIS_TURLERI.includes(tur));
// İade her zaman yeni lot açar: var olan lota eklenseydi kalite kararı o lotun depodaki parçasına da uygulanırdı. Demirbaş lot almaz.
export function iadeSatiriEngeli(tur: string, s: { malzemeTuru: string; partiSecili: boolean }): { ileti: string; alan: 'malzemeId' | 'partiId' } | null {
  if (tur !== 'iade') return null;
  if (partiGereksinimi(s.malzemeTuru as MalzemeTuru, 'mal_kabul') === 'yok') return { ileti: 'Demirbaş müşteri iadesiyle alınmaz; "Diğer" türünü seçin.', alan: 'malzemeId' };
  if (s.partiSecili) return { ileti: 'Müşteri iadesi kendi lotuyla girer; var olan lot seçilmez.', alan: 'partiId' };
  return null;
}

// Sipariş bağı (SH1 a): yalnız satın alma kabulünün satırı siparişe bağlanır; teslim bilgisini satın alma bu bağla tutar.
// Kalanı aşan miktar reddedilmez: önce onay sorulur (4820, kabul-asimi-kurallar), sonra depo saydığını yazar, fazlası siparişte "fazla teslim" görünür.
// Soru 104 a: satın alma kabulü her satırda sipariş satırıyla yazılır, yoksa mal stoğa girer ama siparişte teslim görünmez.
// 4560 D3 (tur 2 a): fason işinden dönüş sipariş satırı olmadan da yazılır; satır "Sipariş bağı bekliyor" kalır, bağ Mal kabul'de sonradan kurulur.
// emirsizDonus (4731): firmada bekleyen emirsiz gönderimin dönüşü; siparişe bağlanmamış gönderimin dönüşü de siparişsiz yazılır.
export function siparisBagiEngeli(tur: string, siparisSatirId: number | null, fasonIsi = false, emirsizDonus = false): string | null {
  if (siparisSatirId !== null && tur !== 'satin_alma') return 'Sipariş satırı yalnız satın alma kabulünde seçilir.';
  if (fasonIsi && tur !== 'satin_alma') return 'Fason işinden dönüş yalnız satın alma kabulünde yazılır.';
  if (siparisSatirId === null && tur === 'satin_alma' && !fasonIsi && !emirsizDonus) return 'Satın alma kabulü sipariş satırıyla yapılır; siparişi olmayan malı "diğer" türüyle ve açıklamayla alın.';
  return null;
}
// Mal kabul satırının türü (K-080 c, DEP-58): sipariş satırı hizmet kartınınsa satır fasondan dönüştür (kartı dönen malzeme,
// giden fason konumundan düşer) ya da satırın kartı da hizmetse saf hizmettir (stok yazmaz, yalnız teslim). Fason bilgisi
// yalnız hizmet siparişinde anlamlıdır; saf hizmette konum ve parti yoktur.
export type MalKabulSatirTuru = 'stok' | 'fason' | 'hizmet';
export interface MalKabulSatirBilgisi {
  malzemeTuru: string; siparisMalzemeTuru: string | null; siparisVar: boolean; fasonVar: boolean; konumVar: boolean; partiVar: boolean;
  // Satır bir fason işinden dönüş (fasonIsi); siparişsiz olabilir (4560 D3).
  fasonIsiVar?: boolean;
  // Satır emirsiz fason gönderiminin dönüşü; o da siparişsiz olabilir (4731).
  emirsizDonusVar?: boolean;
}
export function malKabulSatirTuru(b: MalKabulSatirBilgisi): { tur: MalKabulSatirTuru } | { hata: string; alan: 'malzemeId' | 'siparisSatirId' | 'fason' } {
  if (!stoklanirMi(b.malzemeTuru)) {
    if (!b.siparisVar) return { hata: 'Hizmet stoklanmaz; hizmet satırı yalnız hizmet sipariş satırıyla teslim alınır.', alan: 'siparisSatirId' };
    if (b.fasonVar) return { hata: 'Fason dönüşünde satırın kartı dönen malzemedir, hizmet kartı değil.', alan: 'malzemeId' };
    if (b.konumVar || b.partiVar) return { hata: 'Malzemesiz hizmet stoğa girmez; konum ve parti girilmez.', alan: 'malzemeId' };
    return { tur: 'hizmet' };
  }
  if (b.siparisMalzemeTuru !== null && !stoklanirMi(b.siparisMalzemeTuru)) {
    return b.fasonVar ? { tur: 'fason' } : { hata: 'Hizmet siparişinde malzeme döndüyse giden malzemeyi ve fason konumunu seçin; dönmediyse satırın kartı hizmet kartıdır.', alan: 'fason' };
  }
  if ((b.fasonIsiVar === true || b.emirsizDonusVar === true) && !b.siparisVar) return { tur: 'fason' };
  if (b.fasonVar) return { hata: 'Fason dönüşü yalnız hizmet sipariş satırıyla yazılır.', alan: 'fason' };
  return { tur: 'stok' };
}

// 3712: fasondan dönen kart siparişin işlediği parçadan farklıysa depocunun onayı gerekir. Parça bağı yoksa ya da kart eşleşiyorsa
// denetim yoktur. Düzeltmede eski belgenin aynı sipariş satırında zaten kabul edilmiş kart yeniden onay istemez: onay (ya da
// 3712 öncesi kabul) bir kez verildi ve ekran düzeltmede onayı geri getirmez.
export function farkliKartOnayiGerekir(b: { siparisinParcasi: number | null; donenKart: number; onay: boolean; oncedenKabulEdildi: boolean }): boolean {
  return b.siparisinParcasi !== null && b.siparisinParcasi !== b.donenKart && !b.onay && !b.oncedenKabulEdildi;
}

// Teslim, satın almada sipariş satırının kartına düşer: başka kartın satırına bağlanan kabul, stokta bir kartı artırıp
// satın almada başka kartın siparişini kapatırdı. Kartsız (katalogsuz) kalemin karşılaştıracak kartı yoktur.
export function siparisMalzemeEngeli(malzemeId: number, siparisMalzemeNo: number | null): string | null {
  return siparisMalzemeNo !== null && siparisMalzemeNo !== malzemeId ? 'Sipariş satırı başka bir malzeme kartına ait; bu kartın sipariş satırını seçin.' : null;
}
