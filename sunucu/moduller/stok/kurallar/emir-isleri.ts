// Emir satırı, üretim emri işleri ve emrin fişleri.
import { tarihMetni } from '#paylasilan/etiket-kodu.ts';
import {
  type DevreyeFisiTuru,
  EMIR_FIS_KARTLARI,
  type EmirFisKarti,
  type EmirFisKartiCevabi,
  HAREKET_YAZANLARI,
  type HareketYazani,
  type IsSatiri,
  type LogoFisDurumu,
  type MalzemeIstegiDurumu,
} from '#paylasilan/sozlesme/stok.ts';
import { ihtiyacToplami, onBinde } from './deger.ts';
import { isEylemiYetkisiVarMi, isEylemleriniSuz } from './depo-isleri.ts';
import { binde, bindenMetin } from './ortak.ts';
import { kismiMetni } from './yardimci.ts';

// ---- Emrin fişleri (3175 a) ---------------------------------------------------------------------------------------------------
// Hareketin emir sayfasındaki fişi asıl hareketten okunur (geri almada geri alınan): üretimden giriş, sarf, fire; transfer teslim kaydına
// bağlıysa teslim, değilse ambar transferi. Başka hareket (sayım, mal kabul) emrin fişlerinde yoktur.
export function emirHareketiTuru(h: { asilTur: string; cikisNedeni: string | null; girisKaynagi: string | null; teslimNo: string | null; devreyeFisi?: DevreyeFisiTuru | null }): EmirFisKarti | null {
  if (h.devreyeFisi != null) return 'devreye';
  if (h.asilTur === 'giris' && h.girisKaynagi === 'uretim') return 'uretim_girisi';
  if (h.asilTur === 'cikis' && h.cikisNedeni === 'uretime_sarf') return 'sarf';
  if (h.asilTur === 'cikis' && h.cikisNedeni === 'fire') return 'fire';
  if (h.asilTur === 'transfer') return h.teslimNo === null ? 'ambar' : 'teslim';
  return null;
}
// Hareketi yazan akış (hareket fişinin akışı); akış yoksa hareket Stok Merkezi'nden elle yazılmıştır.
export function hareketYazani(akis: string | null): HareketYazani {
  if (akis === null) return 'elle';
  return (HAREKET_YAZANLARI as readonly string[]).includes(akis) ? (akis as HareketYazani) : 'elle';
}
// 3179 a: ayırma kaydını kendiliğinden yazan olaylar (emir açılışı, mal kabul, emrin bitişi, iptali, parti birleşmesi) bu nedenleri yazar;
// başka nedenli ya da nedensiz kayıt Stok Merkezi'nden elle yapılmıştır. Kayıtta akış tutulmaz, kaynak nedenden okunur.
export const EMIR_BITTI_NEDENI = 'Emir bitti';
// 5098: bitişi geri alınan emrin ayırması bütünüyle geri yazılır, boşta kalmayan kısmı ikinci nedenle düşer: her bitiş bir kez karşılanır.
export const BITIS_GERI_ALINDI_NEDENI = 'Bitiş geri alındı';
export const BOSTA_KALMADI_NEDENI = 'Bitiş geri alındı, boşta kalmadı';
const REZERVE_SISTEM_NEDENLERI: readonly string[] = ['Emir açılışı', 'Mal kabul', EMIR_BITTI_NEDENI, BITIS_GERI_ALINDI_NEDENI, BOSTA_KALMADI_NEDENI, 'Emir iptal edildi'];
export function rezerveYazani(neden: string | null): HareketYazani {
  return neden !== null && (REZERVE_SISTEM_NEDENLERI.includes(neden) || neden.startsWith('Parti birleşti:')) ? 'emir' : 'elle';
}
const LOGO_KOTULUK: Record<LogoFisDurumu, number> = { hata: 4, bekliyor: 3, bilinmiyor: 2, gonderildi: 1, gonderilmez: 0 };
// Kart başına özet: emrin fişleri (sarf, üretimden giriş, fire emirle birlikte açılır, 294 c) hareketi olmasa da kartta numarasıyla durur.
// Toplam yalnız tek birimde; birim karışık ya da satır yoksa null. Birden çok Logo fişinde en kötü durum gösterilir; teslim Logo'ya gitmez.
export function emirFisKartlari(
  hareketler: readonly { tur: EmirFisKarti; belgeNo: string | null; miktar: string; birim: string | null; zaman: string }[],
  fisler: readonly { tur: string; no: string; logo: LogoFisDurumu }[],
): EmirFisKartiCevabi[] {
  // Devreye alma kartı yalnız devreye alınmış emirde gelir; toplamı yoktur (düşülen hammadde ile giren parça toplanmaz). Logo durumu da yoktur:
  // her fiş ayrı gönderilir, tek rozet ötekiler için yanlış olurdu; fiş başına durum kendi listesindedir.
  return EMIR_FIS_KARTLARI.filter((tur) => tur !== 'devreye' || hareketler.some((h) => h.tur === tur)).map((tur) => {
    const satir = hareketler.filter((h) => h.tur === tur);
    const kendiFisleri = fisler.filter((f) => f.tur === tur);
    const belgeler = [...new Set([...kendiFisleri.map((f) => f.no), ...satir.flatMap((h) => (h.belgeNo === null ? [] : [h.belgeNo]))])];
    const birimler = [...new Set(satir.map((h) => h.birim))];
    const toplam = tur !== 'devreye' && satir.length > 0 && birimler.length === 1 && birimler[0] !== null ? bindenMetin(satir.reduce((t, h) => t + binde(h.miktar), 0n)) : null;
    const logo = tur === 'teslim' || tur === 'rezerve' || tur === 'devreye' || kendiFisleri.length === 0 ? null
      : kendiFisleri.map((f) => f.logo).reduce((a, b) => (LOGO_KOTULUK[b] > LOGO_KOTULUK[a] ? b : a));
    return {
      tur, no: belgeler.length === 1 ? belgeler[0]! : null, belgeSayisi: belgeler.length, satirSayisi: satir.length,
      toplam, birim: toplam === null ? null : birimler[0]!, sonHareket: satir.reduce<string | null>((s, h) => (s === null || h.zaman > s ? h.zaman : s), null), logo,
    };
  });
}

// 3332: mal kabulde sipariş kaleminin birimi ile kartın stok birimi arasındaki dönüşüm. Sipariş katsayısı 1 sipariş biriminin kaç stok
// birimi olduğudur: aynı birimde 1; kalem kg ise stok biriminin kg'ı (satın almanın 2891-1 kuralı) ile; kalem kartın alış birimindeyse
// (323 b) alış katsayısıyla; bilinmiyorsa null (uydurulmaz). kgBasina stok biriminin bir birimi kaç kg; parcaKg kg stoklu kartta bir
// parçanın (boy, levha) ağırlığıdır (3100). Ekran bu üçüyle girilen miktarın öbür birim karşılığını hesaplar.
export interface MalKabulDonusumu { siparisKatsayisi: string | null; kgBasina: string | null; parcaKg: string | null }
const birimAdi = (b: string | null | undefined): string => (b ?? '').trim().toLocaleLowerCase('tr-TR');
const katsayiMetni = (n: number): string | null => (Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(6))) : null);
export function malKabulDonusumu(
  siparisBirimi: string,
  kart: { stokBirimi: string | null; kgBasina: number | null; birimKg: number | null; alisBirimi: string | null; alisKatsayisi: string | null } | undefined,
): MalKabulDonusumu | null {
  if (kart === undefined) return null;
  const stok = birimAdi(kart.stokBirimi);
  if (stok === '') return null;
  const siparis = birimAdi(siparisBirimi);
  const kgBasina = kart.kgBasina !== null && kart.kgBasina > 0 ? kart.kgBasina : null;
  const siparisKatsayisi = siparis === stok ? '1'
    : siparis === 'kg' && kgBasina !== null ? katsayiMetni(1 / kgBasina)
      : kart.alisBirimi !== null && kart.alisKatsayisi !== null && birimAdi(kart.alisBirimi) === siparis ? katsayiMetni(Number(kart.alisKatsayisi))
        : null;
  const parcaKg = stok === 'kg' && kart.birimKg !== null && kart.birimKg > 0 ? katsayiMetni(kart.birimKg) : null;
  return { siparisKatsayisi, kgBasina: kgBasina === null ? null : katsayiMetni(kgBasina), parcaKg };
}

// 3332-2 a: siparişe teslim sipariş satırının biriminde yazılır. Stok birimindeki mal kabul miktarı aynı birimde kendisi, kg siparişte
// stok biriminin kg'ıyla çarpılır, kartın alış biriminde katsayıya bölünür; dönüşüm bilinmiyorsa null (uydurulmaz, satır reddedilir).
export interface KartDonusumBilgisi { stokBirimi: string | null; kgBasina: number | null; birimKg: number | null; alisBirimi: string | null; alisKatsayisi: string | null }
const dortHane = (n: number): string | null => (Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(4))) : null);
export function siparisBirimineCevir(stokMiktari: string, siparisBirimi: string, kart: KartDonusumBilgisi | undefined): string | null {
  const stok = birimAdi(kart?.stokBirimi);
  const siparis = birimAdi(siparisBirimi);
  if (kart === undefined || stok === '' || siparis === stok) return stokMiktari;
  const m = Number(stokMiktari);
  if (siparis === 'kg' && kart.kgBasina !== null && kart.kgBasina > 0) return dortHane(m * kart.kgBasina);
  if (kart.alisBirimi !== null && kart.alisKatsayisi !== null && birimAdi(kart.alisBirimi) === siparis && Number(kart.alisKatsayisi) > 0) return dortHane(m / Number(kart.alisKatsayisi));
  return null;
}
// 4828: fason dönüşünün siparişe yazılan teslimi. Fason siparişi parça sayar: adet siparişte dönen adet yazılır; başka birimde dönen kartın
// stok miktarı çevrilir. Dönüşüm bilinmiyorsa null: kg siparişe adet yazmak da, adet siparişe kg yazmak gibi, siparişi yanlış kapatır.
export function fasonTeslimMiktari(g: { adet: string; stokMiktari: string; siparisBirimi: string; kart: KartDonusumBilgisi | undefined }): string | null {
  if (birimAdi(g.siparisBirimi) === 'adet') return g.adet;
  return birimAdi(g.kart?.stokBirimi) === '' ? null : siparisBirimineCevir(g.stokMiktari, g.siparisBirimi, g.kart);
}
export const SIPARIS_BAGI_ADET_YOK = 'Bu dönüşün adet kaydı bulunamadı.';
export const siparisBagiBirimYok = (siparisBirimi: string, stokBirimi: string | null): string =>
  `Sipariş ${siparisBirimi}, dönen parça ${stokBirimi ?? 'birimsiz'}; kartta dönüşüm yok.`;
export const siparisMiktariYazin = (siparisBirimi: string): string => `Siparişe teslim edilen miktarı (${siparisBirimi}) yazın.`;
export const donusBaglanmadi = (kart: string, neden: string): string => `${kart}: siparişe bağlanmadı. ${neden} Mal kabul > Sipariş bağı bekliyor'dan bağlayın.`;

// 3337-3 a: kart adedi açılışta bir kez yazılır. Öneri, lot miktarının karşıladığı parça (miktar ÷ parça başı girdi), emrin bu
// malzemede karta yazılmamış kalanıyla sınırlı; miktar ya da girdi bilinmezse kalan. Pozitif değilse null: kart adetsiz açılır.
export function kartAdediOnerisi(g: { emirAdet: number; ayrilmis: number; brut: number | null; miktar: string | null }): number | null {
  const kalan = g.emirAdet - g.ayrilmis;
  const lotunKarsiladigi = g.miktar === null || g.brut === null || g.brut <= 0 || g.emirAdet <= 0 ? null
    : Math.floor((Number(g.miktar) * g.emirAdet) / g.brut + 1e-9);
  const adet = lotunKarsiladigi === null ? kalan : Math.min(kalan, lotunKarsiladigi);
  return adet > 0 ? adet : null;
}
// 4736: bölünen lottan ayrılan parça, üst lotun parçasıdır: emrin karta yazılmamış kalanına bakılmaz. adetBasina bir parçanın bu malzemedeki
// miktarıdır; bilinmiyorsa ya da ayrılan bir parçadan azsa null (adet uydurulmaz).
export function bolunenLotAdedi(g: { ustKalan: number | null; miktar: string; adetBasina: number | null }): number | null {
  if (g.adetBasina === null || g.adetBasina <= 0) return null;
  const adet = Math.floor(Number(g.miktar) / g.adetBasina + 1e-9);
  const sinirli = g.ustKalan === null ? adet : Math.min(adet, g.ustKalan);
  return sinirli > 0 ? sinirli : null;
}
// 4348 A1: emre verilen lotun malzemesi emrin girdilerinde ya da onaylı ikamesinde (3437, ana ya da alternatif kart) yoksa reçete dışıdır.
// Reçetesiz emirde (girdi okunamadı ya da yok) denetim yoktur: uyarı uydurulmaz.
export function receteDisiLot(girdiler: readonly number[] | null, ikameler: readonly { anaMalzemeNo: number; alternatifMalzemeNo: number }[], malzemeId: number): boolean {
  if (girdiler === null || girdiler.length === 0) return false;
  if (girdiler.includes(malzemeId)) return false;
  return !ikameler.some((k) => k.anaMalzemeNo === malzemeId || k.alternatifMalzemeNo === malzemeId);
}
export const receteDisiMetni = (malzeme: string, emirNo: string): string => `${malzeme} emir ${emirNo} reçetesinde yok. Yanlış lot olabilir.`;
export const KART_ADEDI_FAZLA = 'Kart adedi emrin adedini geçemez.';
export const kartAdediEngeli = (adet: number, emirAdet: number): string | null => (adet > emirAdet ? KART_ADEDI_FAZLA : null);

// ---- 4638 D3: emir satırı (emrin ilk hammadde adımının malzeme işi) --------------------------------------------------------------
// İlk hammadde adımı: hammadde bileşeni olan en küçük OP; o OP'nin hammaddeleri ve brüt ihtiyacı (tamamlamadaki yuvarlamayla).
export interface MalzemeAdimi { opNo: number; ihtiyac: Map<number, bigint> }
export const ilkHmAdimi = (satirlar: readonly { malzemeNo: number; opNo: number | null; brut: string }[], hammaddeMi: (malzemeId: number) => boolean): MalzemeAdimi | null =>
  malzemeAdimlari(satirlar, hammaddeMi)[0] ?? null;
// 4746: malzeme isteyen bütün adımlar, OP sırasıyla.
export function malzemeAdimlari(satirlar: readonly { malzemeNo: number; opNo: number | null; brut: string }[], verilirMi: (malzemeId: number) => boolean): MalzemeAdimi[] {
  const l = satirlar.filter((x) => x.opNo !== null && verilirMi(x.malzemeNo));
  return [...new Set(l.map((x) => x.opNo!))].sort((a, b) => a - b)
    .map((opNo) => ({ opNo, ihtiyac: ihtiyacToplami(l.filter((x) => x.opNo === opNo).map((x) => ({ malzemeId: x.malzemeNo, brut: x.brut }))) }));
}
// Depodan istasyona verilen kart türleri; hizmet, demirbaş ve sarf adıma verilmez (ilk adım kuralı yalnız hammaddeye bakar). Başka ürünün
// içine takılan mamul de verilir; emrin kendi ürününü ve içinde ürettiği parçayı kullanan ayrıca eler.
export const ADIMA_VERILEN_TURLER: ReadonlySet<string> = new Set(['hammadde', 'yarimamul', 'mamul', 'ticari_mal']);
// Emre verilen toplam, malzemeyi isteyen adımlara OP sırasıyla sayılır: önceki adımların ihtiyacından artan bu adımındır,
// ihtiyacını aşanı da aynı malzemeyi isteyen sonraki adıma kalır.
export function adimaVerilen(verilen: bigint, adimlar: readonly MalzemeAdimi[], opNo: number, malzemeId: number): bigint {
  const artan = verilen - adimlar.filter((a) => a.opNo < opNo).reduce((t, a) => t + (a.ihtiyac.get(malzemeId) ?? 0n), 0n);
  const kendi = adimlar.find((a) => a.opNo === opNo)?.ihtiyac.get(malzemeId) ?? 0n;
  if (artan > kendi && adimlar.some((a) => a.opNo > opNo && a.ihtiyac.has(malzemeId))) return kendi;
  return artan > 0n ? artan : 0n;
}
// Aynı malzemeyi birden çok adım istiyorsa istek, istasyonu tutan adımındır; tutan yoksa ilkinindir.
export function istegiAdiminMi(istek: { malzemeId: number; istasyonId: number | null }, adimlar: readonly { opNo: number; istasyonId: number | null; ihtiyac: ReadonlyMap<number, bigint> }[], opNo: number): boolean {
  const adaylar = adimlar.filter((a) => a.ihtiyac.has(istek.malzemeId));
  return (adaylar.find((a) => a.istasyonId !== null && a.istasyonId === istek.istasyonId) ?? adaylar[0])?.opNo === opNo;
}
// Depoda verilecek serbest malzeme yokken istek açmak ancak satın almaya haber vermek içindir; malzeme zaten karantinada ya da siparişteyse
// hazırlanacak bir şey yoktur, neden yazılır. Depo ve satın alma bilgisi okunmadıysa engel yazılmaz.
export function malzemeEngeli(g: { serbest: bigint; karantinada: bigint; birim: string | null; siparis: { no: string | null; termin: string | null } | null }): string | null {
  if (g.serbest > 0n) return null;
  const miktar = `${bindenMetin(g.karantinada).replace('.', ',')}${g.birim === null ? '' : ` ${g.birim}`}`;
  const siparis = g.siparis === null ? null : `Sipariş ${g.siparis.no ?? 'numarasız'} bekleniyor${g.siparis.termin === null ? '' : `, termin ${tarihMetni(g.siparis.termin)}`}.`;
  const parcalar = [g.karantinada > 0n ? `Karantinada ${miktar}, kalite kararı bekliyor.` : null, siparis].filter((x) => x !== null);
  return parcalar.length === 0 ? null : (g.karantinada > 0n ? parcalar : ['Depoda yok.', ...parcalar]).join(' ');
}
// V2 (Risk 1): adıma verilen, emre teslim alınan ile net sarfın büyüğüdür; toplam değil (teslim edilip sarf edilen iki kez sayılmaz).
export const emreVerilen = (teslimAlinan: bigint, netSarf: bigint): bigint => (teslimAlinan > netSarf ? teslimAlinan : netSarf);
// 4746: bölünen emre verilen malzeme partilerindir, depo yeniden vermez. Üstün kendi ihtiyacından artanı (dağıtılmış üst kaydın kendi
// ihtiyacı yoktur) doğrudan partilerine kimlik sırasıyla, her birine eksiği kadar geçer; toplam verilen artmaz. İptal parti pay almaz.
// Emrin ayrıntısında bir malzemenin satırı: listedeki emir satırıyla aynı kural (emirIsi), tek malzeme için.
export function adimMalzemesiIsi(g: Omit<EmirIsiGirdisi, 'malzemeler'>, m: EmirMalzemesi, islemler: readonly string[]): { durum: string; ton: EmirYoluTonu; eylem: 'malzeme-hazirla' | 'teslim-et' | null; neden: string | null } | null {
  const is = emirIsi({ ...g, malzemeler: [m] });
  if (is === null) return null;
  const e = is.eylemler[0]?.anahtar;
  const yetkili = isEylemleriniSuz(is, islemler).eylemler.length > 0;
  const eylem = yetkili && (e === 'malzeme-hazirla' || e === 'teslim-et') ? e : null;
  const neden = e !== undefined ? null : is.durum === 'Depoda yok' ? m.engel ?? null : is.durum === 'Ana emirde istendi' ? 'Bölünmeden önce ana emre açılan istekle verilecek.' : null;
  return { durum: is.durum, ton: is.ton === 'uyari' ? 'uyari' : neden !== null ? 'pasif' : 'bilgi', eylem, neden };
}
// 4746: emrin adımında elle yapılabilecek depo işlerinden o an yapılamayanlar ve nedeni. Yapılabilen iş (Depo işleri satırı) burada yoktur.
export interface AdimEngeliGirdisi {
  fason: boolean; tamam: boolean; firmaVar: boolean; onceki: { opNo: number; hazir: number | null } | null; fasonda: number; eylemler: ReadonlySet<string>;
  // Adımın işi var ama kişiye düğmesi gelmedi (yetki): iş yok denmez.
  dugmesizIs: boolean; islemler: readonly string[];
}
export function adimEngelleri(a: AdimEngeliGirdisi): { eylem: 'parca-hazirla' | 'fasona-gonder' | 'kabul-et'; neden: string }[] {
  if (a.tamam || a.dugmesizIs) return [];
  const parcaYok = a.onceki !== null && !((a.onceki.hazir ?? 0) > 0) ? `OP ${String(a.onceki.opNo)} henüz parça bitirmedi.` : null;
  const yetkili = (e: 'parca-hazirla' | 'fasona-gonder' | 'kabul-et') => isEylemiYetkisiVarMi(a.fason ? 'fason' : 'transfer', e, a.islemler);
  if (!a.fason) return a.onceki === null || a.eylemler.has('parca-hazirla') || !yetkili('parca-hazirla') ? [] : [{ eylem: 'parca-hazirla', neden: parcaYok ?? 'Depoda bu operasyonu bekleyen parça yok.' }];
  return [
    ...(a.eylemler.has('fasona-gonder') || a.eylemler.has('sevk-et') || !yetkili('fasona-gonder') ? []
      : [{ eylem: 'fasona-gonder' as const, neden: parcaYok ?? (a.firmaVar ? 'Gidecek parça yok.' : 'Fason firması seçilmedi.') }]),
    ...(a.eylemler.has('kabul-et') || a.fasonda > 0 || !yetkili('kabul-et') ? [] : [{ eylem: 'kabul-et' as const, neden: 'Firmada parça yok.' }]),
  ];
}
// Ürün sevkinin nedeni: emir sürerken üretilen parçayı erken bırakmak gerekçe ister, planlamanın işidir.
export function sevkEngeli(g: { isVar: boolean; tamamlandi: boolean; uretilen: number | null; emirBitti: boolean; islemler: readonly string[] }): { eylem: 'sevk-et'; neden: string }[] {
  if (g.isVar || g.tamamlandi || !isEylemiYetkisiVarMi('sevk', 'sevk-et', g.islemler)) return [];
  return [{ eylem: 'sevk-et', neden: !((g.uretilen ?? 0) > 0) ? 'Biten ürün yok.' : g.emirBitti ? 'Depodan çıkacak ürün yok.' : 'Emir bitince sevk edilir; erken çıkışı planlama bırakır.' }];
}
// Emre bağlı siparişin durumu; gelen bilinmiyorsa kalan da bilinmez. Satışta gelen, müşteriye gidendir.
export function emirSiparisiDurumu(s: { tur: 'satis' | 'malzeme' | 'fason'; miktar: bigint | null; gelen: bigint | null; kapali: boolean; termin: string | null }, bugun: string): { kalan: bigint | null; durum: string; ton: EmirYoluTonu } {
  const kalan = s.miktar === null || s.gelen === null ? null : s.miktar > s.gelen ? s.miktar - s.gelen : 0n;
  if (kalan === 0n) return { kalan, durum: s.tur === 'satis' ? 'Sevk edildi' : 'Tamamlandı', ton: 'tamam' };
  if (s.kapali) return { kalan, durum: 'Kapatıldı', ton: 'pasif' };
  const gecikti = s.termin !== null && s.termin < bugun;
  const kismi = s.gelen !== null && s.gelen > 0n;
  const durum = kismi ? (s.tur === 'satis' ? 'Kısmi gitti' : 'Kısmi geldi') : s.tur === 'satis' ? 'Sevk bekliyor' : 'Bekleniyor';
  return { kalan, durum: gecikti ? `${durum}, gecikti` : durum, ton: gecikti ? 'hata' : kismi ? 'uyari' : 'bilgi' };
}
// cekilen: emrin ağaçta çektiği (verilen-kurallar.ts); üstün dağıtılmadan önce kullandığı partisine geçmez.
export interface BolunenEmir { id: number; ustId: number | null; ustKayit: boolean; iptal: boolean; ihtiyac: bigint; verilen: bigint; cekilen?: bigint }
export function bolunenVerilenler(l: readonly BolunenEmir[]): Map<number, bigint> {
  const kimlikler = new Set(l.map((e) => e.id));
  const sonuc = new Map(l.map((e) => [e.id, e.verilen]));
  const sirali = [...l].sort((a, b) => a.id - b.id);
  const paylastir = (ust: BolunenEmir): void => {
    let artan = sonuc.get(ust.id)! - (ust.ustKayit || ust.iptal ? ust.cekilen ?? 0n : ust.ihtiyac);
    for (const p of sirali.filter((e) => e.ustId === ust.id)) {
      const eksik = p.iptal ? 0n : p.ihtiyac - p.verilen;
      const pay = artan <= 0n || eksik <= 0n ? 0n : artan < eksik ? artan : eksik;
      artan -= pay;
      sonuc.set(p.id, p.verilen + pay);
      sonuc.set(ust.id, sonuc.get(ust.id)! - pay);
      paylastir(p);
    }
  };
  for (const kok of sirali.filter((e) => e.ustId === null || !kimlikler.has(e.ustId))) paylastir(kok);
  return sonuc;
}
// 4695 D5: ilk adıma giren parça sayısı: her hammaddenin net teslimi / parça başı miktarı (aşağı yuvarlanır), en az geleni sınırdır. Miktarların
// ikisi de kartın stok birimindedir. Bir hammaddenin kaydı yoksa ya da eksikse giren bilinmez (null).
export function ilkAdimaGiren(
  hammaddeler: readonly { malzemeId: number; miktar: string }[], teslimler: readonly { malzemeId: number; net: string; yolda: boolean }[], acikIstekli: ReadonlySet<number>,
): number | null {
  if (hammaddeler.length === 0) return null;
  let enAz: bigint | null = null;
  for (const h of hammaddeler) {
    const t = teslimler.find((x) => x.malzemeId === h.malzemeId);
    const miktar = onBinde(h.miktar);
    if (t === undefined || t.yolda || t.net.startsWith('-') || acikIstekli.has(h.malzemeId) || miktar <= 0n) return null;
    const parca = onBinde(t.net) / miktar;
    if (enAz === null || parca < enAz) enAz = parca;
  }
  return enAz === null || enAz === 0n ? null : Number(enAz);
}
// engel: depoda verilecek serbest malzeme yok ve nedeni belli (malzemeEngeli). ustteIstenen: bölünmeden önce ana emre açılmış isteklerden bu partiye düşen, daha verilmemiş miktar.
export interface EmirMalzemesi { malzemeId: number; ad: string | null; birim: string | null; ihtiyac: bigint; verilen: bigint; rezerve: bigint; ustteIstenen?: bigint; engel?: string | null;
  // verilenin gerçekte verilmemiş, çeken adım bittiği için artık istenmeyen kısmı (kısa biten adım); ekranda verilen diye yazılmaz.
  kapanan?: bigint;
}
export interface EmirIsiGirdisi {
  emirId: number; emirNo: string; acilma: string; opNo: number; istasyonAd: string | null; malzemeler: readonly EmirMalzemesi[];
  // Emrin ilk adım malzemelerinden açık (teslim edilmemiş, iptal edilmemiş) ilk istek.
  // yolda ve kalan: isteğe gönderilmiş, teslim alınmamış miktar ve gönderilecek kalan.
  istek: { id: number; durum: MalzemeIstegiDurumu; yolda?: bigint; kalan?: bigint } | null;
  rezerveFisNo: string | null;
  // 4638 D4: ilk adım malzemelerinin satın alması (talep ya da açık sipariş); yoksa boş.
  tedarik?: readonly EmirTedarigi[];
}
export interface EmirTedarigi { asama: 'talep' | 'siparis'; talepNo: string; talepDurumu: string; siparisNo: string | null; termin: string | null }
const TALEP_ASAMASI: Readonly<Record<string, string>> = {
  taslak: 'talep taslakta', talep_onayda: 'talep onayda', onayi_kaldirildi: 'onayı kaldırıldı', teklif_isteniyor: 'teklif isteniyor', degerlendirme: 'teklifler değerlendiriliyor', onayda: 'sipariş onayda',
  siparis_verildi: 'sipariş verildi',
};
// Talep aşamasında talep no ve durumu, sipariş aşamasında sipariş no ve termini; aynı belge bir kez.
export function tedarikMetni(l: readonly EmirTedarigi[]): string {
  const parcalar = l.map((t) => (t.asama === 'siparis' ? `Sipariş ${t.siparisNo ?? t.talepNo}${t.termin === null ? '' : `, termin ${t.termin}`}` : `Talep ${t.talepNo}: ${TALEP_ASAMASI[t.talepDurumu] ?? t.talepDurumu}`));
  return [...new Set(parcalar)].join(' · ');
}
const ISTEKLI_DURUM: Partial<Record<MalzemeIstegiDurumu, string>> = { acik: 'İstek açık', stok_yok: 'Stok yok', hazirlaniyor: 'Hazırlanıyor', hazirlandi: 'Hazırlandı' };
// Satır, ilk adımın bir malzemesi bile verilmemişken durur; hepsi verilince düşer. İstek varsa sıradaki iş teslimdir, yoksa hazırlamak.
export function emirIsi(g: EmirIsiGirdisi): IsSatiri | null {
  const eksikler = g.malzemeler.filter((m) => m.ihtiyac > m.verilen);
  if (eksikler.length === 0) return null;
  const tek = g.malzemeler.length === 1 ? g.malzemeler[0]! : null;
  const rezerve = g.malzemeler.reduce((a, m) => a + m.rezerve, 0n);
  const yolda = g.istek?.yolda ?? 0n;
  const kalan = g.istek?.kalan ?? 0n;
  const yoldaMetni = yolda === 0n ? '' : kalan > 0n ? ` · ${kismiMetni({ yolda: bindenMetin(yolda), kalan: bindenMetin(kalan) })}` : ` · ${bindenMetin(yolda)} yolda`;
  // Bölünmeden önce ana emre açılan istek eksiği karşılıyorsa parti ayrıca istemez; o istek kendi satırında teslim edilir.
  const ustte = g.istek === null && eksikler.every((m) => (m.ustteIstenen ?? 0n) >= m.ihtiyac - m.verilen);
  const engelli = g.istek === null && !ustte && eksikler.every((m) => (m.engel ?? null) !== null);
  const durum = yolda > 0n ? (kalan > 0n ? 'Kısmen yolda' : 'Yolda') : g.istek !== null ? ISTEKLI_DURUM[g.istek.durum] ?? 'İstek açık' : ustte ? 'Ana emirde istendi' : engelli ? 'Depoda yok' : rezerve > 0n ? 'Rezerve var' : 'Malzeme bekliyor';
  const verilenMetni = tek === null ? eksikler.length < g.malzemeler.length ? `Eksik: ${eksikler.map((m) => m.ad ?? '—').join(', ')}` : `${eksikler.length} malzeme bekliyor` : `Verilen ${bindenMetin(tek.verilen - (tek.kapanan ?? 0n))}`;
  const rezerveMetni = rezerve === 0n ? '' : tek === null ? ' · Rezerve var' : ` · Rezerve ${bindenMetin(tek.rezerve)}${tek.birim ? ` ${tek.birim}` : ''}`;
  return {
    anahtar: `emir:${g.emirId}`, tur: 'uretim', no: g.emirNo, ozet: `İlk HM adımı OP ${g.opNo}`,
    malzeme: tek !== null ? tek.ad : eksikler.length < g.malzemeler.length ? eksikler.map((m) => m.ad ?? '—').join(', ') : `${g.malzemeler.length} malzeme`, miktar: tek === null ? null : bindenMetin(tek.ihtiyac), birim: tek?.birim ?? null,
    nereden: 'Depo', nereye: g.istasyonAd,
    aciklama: `${verilenMetni}${yoldaMetni}${rezerveMetni}${g.rezerveFisNo === null ? '' : ` (${g.rezerveFisNo})`}${(g.tedarik ?? []).length === 0 ? '' : ` · ${tedarikMetni(g.tedarik!)}`}.`,
    durum, ton: g.istek?.durum === 'stok_yok' ? 'uyari' : 'bilgi', zaman: g.acilma,
    eylemler: ustte || engelli ? [] : g.istek === null ? [{ anahtar: 'malzeme-hazirla', kayitId: g.emirId }] : yolda > 0n && kalan <= 0n ? [] : [{ anahtar: 'teslim-et', kayitId: g.istek.id }],
    etiket: null,
  };
}
// ---- 4655: Üretim emri işleri ------------------------------------------------------------------------------------------------------
export type EmirYoluTonu = 'bilgi' | 'tamam' | 'uyari' | 'hata' | 'pasif';
export interface EmirYoluAdimGirdisi {
  durum: 'bekliyor' | 'calisiyor' | 'tamam'; fason: boolean; gonderilen: number; donenSaglam: number; donenHurda: number;
  // Fason adımı sırada ve gönderilecek parçası var (uretim-emirleri fasonGonderimleri; kural orada, burada kopyalanmaz).
  gidecek: boolean;
}
// Operasyon satırının durumu. Fasonda dönmeyen parça varken "Fasonda"; hepsi döndü ama kalanı yine gidecekse (kısmi gidiş) "Gidecek".
export function emirYoluAdimDurumu(a: EmirYoluAdimGirdisi): { durum: string; ton: EmirYoluTonu } {
  if (!a.fason) {
    if (a.durum === 'tamam') return { durum: 'Bitti', ton: 'tamam' };
    return a.durum === 'calisiyor' ? { durum: 'Çalışıyor', ton: 'bilgi' } : { durum: 'Bekliyor', ton: 'pasif' };
  }
  if (a.durum === 'tamam') return { durum: 'Döndü', ton: 'tamam' };
  if (a.gonderilen > a.donenSaglam + a.donenHurda) return { durum: 'Fasonda', ton: 'uyari' };
  if (a.gidecek) return { durum: 'Gidecek', ton: 'bilgi' };
  return a.gonderilen > 0 ? { durum: 'Döndü', ton: 'tamam' } : { durum: 'Bekliyor', ton: 'pasif' };
}
// 4699: fason adımında adetler: firmadaki ve gidecek (depodan çıkmamış gidiş de gidecektir). Adet yoksa durumun kendisi.
export function fasonAdimMetni(durum: string, g: { fasonda: number; gidecek: number; cikacak: number } | undefined): string {
  if (g === undefined) return durum;
  const gidecek = g.gidecek + g.cikacak;
  return [g.fasonda > 0 ? `Fasonda ${String(g.fasonda)}` : null, gidecek > 0 ? `Gidecek ${String(gidecek)}` : null].filter(Boolean).join(' · ') || durum;
}
// Ürün sevkinin durumu (sevkiyat bekleme listesi ve işi); listeye düşmemiş emirde null.
export interface EmirSevkGirdisi { kaldirildi: string | null; isDurumu: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi' | null; isIptalEdildi: boolean }
const SEVK_DURUMU: Record<NonNullable<EmirSevkGirdisi['isDurumu']>, { durum: string; ton: EmirYoluTonu }> = {
  havuzda: { durum: 'Havuzda', ton: 'bilgi' }, planlandi: { durum: 'Planlandı', ton: 'bilgi' }, yolda: { durum: 'Yolda', ton: 'uyari' }, tamamlandi: { durum: 'Tamamlandı', ton: 'tamam' },
};
export function emirSevkDurumu(d: EmirSevkGirdisi | undefined): { durum: string; ton: EmirYoluTonu } | null {
  if (d === undefined || d.kaldirildi !== null) return null;
  if (d.isDurumu === null || d.isIptalEdildi) return { durum: 'Sevk bekliyor', ton: 'bilgi' };
  return SEVK_DURUMU[d.isDurumu];
}
// Emir satırının aşaması: malzeme verilmeden malzeme, sonra fason (gidecek ya da fasonda adım), sonra açık sevk; yoksa üretimde.
export function emirYoluAsamasi(g: {
  malzeme: { bekliyor: boolean; durum: string; ton: EmirYoluTonu } | null;
  adimlar: readonly { fason: boolean; durum: string; durumMetni?: string; ton: EmirYoluTonu }[];
  sevk: { durum: string; ton: EmirYoluTonu } | null;
  // Emrin depodan çıkacak ürün sevki işi var (Depo işleri satırı); sevk durumu okunamasa da aşama sevktir (Sevk et düğmesiyle tutarlı).
  sevkIsi?: boolean;
}): { tur: 'malzeme' | 'fason' | 'sevk' | 'uretim'; metin: string; ton: EmirYoluTonu } {
  if (g.malzeme?.bekliyor) return { tur: 'malzeme', metin: g.malzeme.durum === 'Malzeme bekliyor' ? g.malzeme.durum : `Malzeme: ${g.malzeme.durum}`, ton: g.malzeme.ton };
  const f = g.adimlar.find((a) => a.fason && (a.durum === 'Fasonda' || a.durum === 'Gidecek'));
  if (f !== undefined) return { tur: 'fason', metin: `Fason: ${f.durumMetni ?? f.durum}`, ton: f.ton };
  if (g.sevk !== null && g.sevk.durum !== 'Tamamlandı') return { tur: 'sevk', metin: `Sevk: ${g.sevk.durum}`, ton: g.sevk.ton };
  if (g.sevkIsi === true) return { tur: 'sevk', metin: 'Sevk: Depodan çıkacak', ton: 'bilgi' };
  return { tur: 'uretim', metin: 'Üretimde', ton: 'bilgi' };
}
