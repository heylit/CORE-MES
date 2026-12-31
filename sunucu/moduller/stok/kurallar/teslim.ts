// Teslim, malzeme iste, hazırlık, ürün sevki, kişi kodu, malzeme fişi, seri liste, irsaliye.
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import { cm1Coz, kimlikKodu } from '#paylasilan/etiket-kodu.ts';
import { adetBirimiMi } from '#paylasilan/fazla-miktari.ts';
import { kodTuru, okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import type {
  DevreyeFisiTuru,
  FisGonderimSekli,
  KaliteDurumu,
  KonumTuru,
  LogoFisDurumu,
  MalzemeFisiTuru,
  MalzemeIstegiDurumu,
  SevkiyatAlani,
  SonAdimYeri,
  TeslimDurumu,
} from '#paylasilan/sozlesme/stok.ts';
import { sadeMiktar } from '../kabul-asimi-kurallar.ts';
import { tamAdetSayisi } from './adim-plani.ts';
import { ISTEK_GECIS_KAYNAKLARI } from './deger.ts';
import { planaSayilirMi } from './depo.ts';
import { binde, bindenMetin } from './ortak.ts';

// ---- Malzeme · Teslim (kart #1208) ------------------------------------------------------------------------------------------
// STK-T1: istek açılışta depo konumlarındaki stok (serbest ve statülü) istenenden azsa "stok yok" durumunda açılır; depo ve satın
// alma görür, istek yine karşılanabilir.
// 3094 a: depo bütün istasyonlara taşır; Stok transferi izni olan kişi istek ve toplama listelerinde iş merkezi kapsamıyla süzülmez.
// Yalnız toplama izniyle gören süzülür. Öteki ekranlar kapsamı aynen uygular.
export const istekKapsamindanMuafMi = (islemler: readonly string[]): boolean => islemler.includes('stok.transfer');
export const istekAcilisDurumu = (depodaki: string, istenen: string): 'acik' | 'stok_yok' => (binde(depodaki) >= binde(istenen) ? 'acik' : 'stok_yok');
// STK-T2: teslim yalnız yoldayken kapanır (teslim alınır, reddedilir ya da iptal edilir); kapanan değişmez.
export function teslimKapanisEngeli(durum: TeslimDurumu): string | null {
  if (durum === 'yolda') return null;
  if (durum === 'teslim') return 'Teslim alındı; değiştirilemez.';
  if (durum === 'red') return 'Teslim reddedildi; değiştirilemez.';
  return 'Teslim iptal edildi; değiştirilemez.';
}
// STK-T3: teslimi yalnız gönderen iptal eder. STK-T4: istasyona geleni o istasyonun kapsamındaki kişi, istasyon olmayan konuma
// (depo) geleni depo işlemi olan alır ya da reddeder; gönderen kendi gönderdiğini teslim almaz.
export type TeslimAlani = { tur: 'istasyon'; kapsamda: boolean } | { tur: 'depo'; depoIslemi: boolean } | { tur: 'kisi'; benimMi: boolean };
// STK-T8 (299 b): kişiye yazılan teslimi yalnız o kişi alır ya da reddeder.
// Soru 133: kişiye teslim istasyona teslimdir; istasyonun kapsamındaki herkes alır (299 b'deki "yalnız o kişi" kalktı).
// Kişisiz hedef (depo) kişiye bağlanmaz; baskasinaGeliyor yalnız istasyon dışı hedefte reddeder.
// 4748 D2 (kart a): istasyona giden teslimi gönderen de alır; iki tezgâha tek operatör bakar. Depoda ve kişide alan ayrı kişidir.
export function teslimAlmaEngeli(gonderenBenMi: boolean, alan: TeslimAlani, baskasinaGeliyor = false): string | null {
  if (gonderenBenMi && alan.tur !== 'istasyon') return 'Kendi gönderdiğiniz teslimi alamazsınız; karşı taraf alır.';
  if (alan.tur === 'kisi') return alan.benimMi ? null : 'Bu teslim başka bir kişiye geliyor.';
  if (baskasinaGeliyor && alan.tur !== 'istasyon') return 'Bu teslim başka bir kişiye geliyor.';
  if (alan.tur === 'istasyon' ? !alan.kapsamda : !alan.depoIslemi) return 'Bu teslim size gelmiyor.';
  return null;
}
// 5350: istasyona giden teslim yalnız alacak kişinin "Teslim al" işidir: hedef istasyon onunsa (atama ya da açık iş) ya da teslim adına
// yazılmışsa. Alabilecek atanmış kimse yoksa kapsamdaki herkesindir, sahipsiz kalmaz. Yetki değildir: teslimAlmaEngeli'ni daraltmaz.
export function baskasininTeslimi(
  t: { hedefIstasyonId: number | null; adima: boolean }, kendiIstasyonlari: ReadonlySet<number>, alicisiOlanlar: ReadonlySet<number>,
): boolean {
  return t.hedefIstasyonId !== null && !t.adima && !kendiIstasyonlari.has(t.hedefIstasyonId) && alicisiOlanlar.has(t.hedefIstasyonId);
}

// STK-T5: isteğe bağlı teslimi depo gönderir; istek kapanmamış, malzemesi aynı ve hedefi isteğin istasyonudur.
// İstasyonsuz istek kişiye teslim edilir; stok konumu olmadığı için teslimle değil istekteki "teslim edildi" ile kapanır.
// STK-H3: isteğin tamamı yoldaki ve alınan teslimlerle karşılanıyorsa yeni teslim açılmaz, eksik gönderildiyse kalanı gönderilir (4746);
// açık bir hazırlık listesindeyse liste karşılar.
export function istekliTeslimEngeli(
  istek: { durum: MalzemeIstegiDurumu; malzemeId: number; istasyonId: number | null; toplamaNo?: string | null; toplamaDurumu?: string | null },
  teslim: { malzemeId: number; hedefIstasyonId: number | null; depoIslemi: boolean; kalan?: bigint },
): string | null {
  if (!teslim.depoIslemi) return 'İsteği yalnız depo karşılar.';
  if (!ISTEK_GECIS_KAYNAKLARI.teslim.includes(istek.durum)) return 'İstek kapandı; teslim bağlanamaz.';
  // 4620 D2: hazırlanan isteği yalnız kendi üretim lotu karşılar (lotsuz ikinci teslim çift sayar).
  if (istek.durum === 'hazirlandi') return 'İsteğin üretim lotu hazırlandı; teslim lotla yapılır.';
  if (teslim.kalan !== undefined && teslim.kalan <= 0n) return ISTEK_TAMAMI_GITTI;
  const liste = istekListeEngeli(istek);
  if (liste) return liste;
  if (istek.malzemeId !== teslim.malzemeId) return 'Teslim edilen malzeme istenenle aynı değil.';
  if (istek.istasyonId === null) return 'İstasyonsuz istek kişiye teslim edilir; istekte "Teslim et" ile kapatın.';
  if (istek.istasyonId !== teslim.hedefIstasyonId) return 'Teslim isteğin istasyonuna gider.';
  return null;
}
// STK-T7: "nereden" kendiliğinden dolar: kişinin açık işinin istasyonu kapsamındaysa o; açık işi yoksa kapsamında tek istasyon
// varsa o; ikisi de değilse kişi seçer.
// 4653: açık işten sonra kişinin bugün geçerli ataması (istasyon ya da makinesinin istasyonu) tek istasyonu gösteriyorsa o gelir; kapsam
// dışındaki atama sayılmaz (yetki değişmez). Atamalar istasyonlar modülünden okunur; ekip üyeliği sayılmaz.
export function buradakiIstasyon(acikIstasyonId: number | null, kapsamdakiler: readonly number[], atananlar: readonly number[] = []): number | null {
  if (acikIstasyonId !== null && kapsamdakiler.includes(acikIstasyonId)) return acikIstasyonId;
  const kendi = kapsamdakiAtananlar(kapsamdakiler, atananlar);
  if (kendi.length === 1) return kendi[0]!;
  return kapsamdakiler.length === 1 ? kapsamdakiler[0]! : null;
}
// Kişinin kapsamındaki atandığı istasyonlar, tekrarsız ve atama sırasıyla; seçim listesinde bunlar önce gelir.
export const kapsamdakiAtananlar = (kapsamdakiler: readonly number[], atananlar: readonly number[]): number[] =>
  [...new Set(atananlar)].filter((id) => kapsamdakiler.includes(id));
// İstenenden fazla teslim edilebilir (kullanıcı kararı "Uyarıyla izin", kart #1413); kayda yazılacak not, fazla değilse null.
export function istenenFazlaNotu(istenen: string, verilen: string): string | null {
  return binde(verilen) > binde(istenen) ? `istenenden fazla (istenen ${bindenMetin(binde(istenen))})` : null;
}
// STK-T6: teslim alan gönderilenden fazlasını alamaz; kaynakta alınan kadar yoksa teslim alınamaz. Eksiye düşmeyi alan
// onaylayamaz: kaynağın sahibi gönderen olduğundan teslimi o iptal edip düzeltir.
// 4404 k1 (Sayıyı düzelt): alan saydığından fazlasını yalnız Teslim al'da ve onaylayarak alır. Fazla pay gönderenin yerindeki aynı malzeme,
// parti, statü ve kalitenin serbest bakiyesinden (bakiye eksi yoldaki teslimler, bu teslim dahil) karşılanır; başka lot ya da yolda ayrılan
// karşılamaz. Yetmezse alınmaz: kaynakta olmayan parça iki yerde sayılırdı (Durdur).
export function teslimAlimMiktariEngeli(gonderilen: string, alinan: string, kaynakta: string, fazla?: { yolda: string; onay: boolean }): string | null {
  const a = binde(alinan), g = binde(gonderilen);
  if (a > g) {
    if (!fazla) return `Gönderilenden (${bindenMetin(g)}) fazla alınamaz.`;
    if (!fazla.onay) return `Gönderilenden ${bindenMetin(a - g)} fazla; fazlayla almak için onaylayın.`;
    const serbest = binde(kaynakta) - binde(fazla.yolda);
    if (a - g > serbest) return `Gönderilenden ${bindenMetin(a - g)} fazla alınamaz: gönderenin yerinde bu partiden serbest ${bindenMetin(serbest > 0n ? serbest : 0n)} var; fazlayı gönderen ayrı teslimle göndermeli.`;
    return null;
  }
  if (a > binde(kaynakta)) return `Kaynakta yeterli stok yok (mevcut ${bindenMetin(binde(kaynakta))}); gönderen teslimi iptal edip düzeltmeli.`;
  return null;
}
// Fazla alınan teslimin izi (hareket açıklaması ve gönderene bildirim); fazla yoksa null.
export function teslimFazlasi(gonderilen: string, alinan: string): string | null {
  const f = binde(alinan) - binde(gonderilen);
  return f > 0n ? bindenMetin(f) : null;
}
// Kısmi karşılanan isteğin kalanı (kart #1410, kullanıcı kararı "Kalanla açık"): istek karşılananla kapanır, kalan yeni istekle açık kalır.
// İsteğin önceki kalanlarının zaten istediği (5769, 5774): duran kalan kendi miktarını ister. İptal olan istemez, ama ondan giden, yolda olan ve
// onun kalanlarının istediği (`giden`) yine sayılır; yoksa aynı parça ikinci kez istenirdi.
export const kalanlarinIstedigi = (oncekiler: readonly { durum: MalzemeIstegiDurumu; miktar: string; giden: bigint }[]): bigint =>
  oncekiler.reduce((t, x) => t + (x.durum === 'iptal' ? x.giden : binde(x.miktar)), 0n);
export function acilacakKalan(istenen: string, karsilanan: string, kalanlarda: bigint): string | null {
  const k = binde(istenen) - binde(karsilanan) - kalanlarda;
  return k > 0n ? bindenMetin(k) : null;
}
// 4746: isteğe daha gönderilebilecek miktar; yoldaki de alınan da isteği karşılar.
export const istegeKalan = (istenen: string, t: { yolda: string; alinan: string }): bigint => binde(istenen) - binde(t.yolda) - binde(t.alinan);
// Bir kısmı yolda olan isteğin kalanı; tamamı yoldaysa null (depo için iş bitmiştir).
export function yoldaKismi(istenen: string, t: { yolda: string; alinan: string }): { yolda: string; kalan: string } | null {
  const kalan = istegeKalan(istenen, t);
  return kalan > 0n ? { yolda: bindenMetin(binde(t.yolda)), kalan: bindenMetin(kalan) } : null;
}
// 4868 depocunun arabası: istek satırı kilitliyken denetlenir. Başkasının arabasındaki pay ikinci kez alınmaz; başkası almadıysa istenenden
// fazlası bugünkü gibi geçer ve teslimin notunda görünür (boydan verilen çubuk).
export const ISTEK_TAMAMI_GITTI = 'İsteğin tamamı yolda ya da alındı; istasyon eksik alır ya da reddederse kalanı gönderilir.';
export function arabayaAlmaEngeli(kalan: bigint, digerleri: readonly { kisiAd: string | null; miktar: string }[], kendiToplami: bigint): string | null {
  if (kalan <= 0n) return ISTEK_TAMAMI_GITTI;
  const digeri = digerleri.reduce((t, x) => t + binde(x.miktar), 0n);
  if (digeri === 0n || kendiToplami + digeri <= kalan) return null;
  const kisiler = new Map<string, bigint>();
  for (const x of digerleri) kisiler.set(x.kisiAd ?? 'Başka depocu', (kisiler.get(x.kisiAd ?? 'Başka depocu') ?? 0n) + binde(x.miktar));
  const alinabilir = kalan - digeri;
  return `Sepette: ${[...kisiler].map(([ad, m]) => `${ad} ${bindenMetin(m)}`).join(', ')}. ${alinabilir > 0n ? `En çok ${bindenMetin(alinabilir)} alabilirsiniz.` : 'Götürülecek kalmadı.'}`;
}
// Bırakma: istek arabadayken başkası aynı isteğe gönderdiyse kalandan fazlası gitmez, aynı bırakmada önce giden satırlar da sayılır; kendi
// fazlası yukarıdaki kuralla geçer.
export function arabadanBirakmaEngeli(kalan: bigint, miktar: bigint, baskasiSonradan: bigint, birlikteGiden: bigint): string | null {
  if (kalan <= 0n) return ISTEK_TAMAMI_GITTI;
  const birakilabilir = kalan - birlikteGiden;
  if (baskasiSonradan <= 0n || miktar <= birakilabilir) return null;
  return birakilabilir <= 0n ? ISTEK_TAMAMI_GITTI : `Başkası bu isteğe ${bindenMetin(baskasiSonradan)} gönderdi; en çok ${bindenMetin(birakilabilir)} bırakılır.`;
}
// Devralma: isteğe bir şey gittiyse satır, gidenden ve öteki arabalardan kalana iner; hiç gitmediyse alanın bilerek aldığı fazla korunur.
export function devralinacakMiktar(istenen: bigint, kalan: bigint, satir: bigint, digerArabalar: bigint): bigint {
  if (kalan >= istenen) return satir;
  const pay = kalan - digerArabalar;
  return pay <= 0n ? 0n : satir < pay ? satir : pay;
}
export const ISTEK_KAPANDI_ARABADA = 'İstek kapandı; malzemeyi depoya bırakıp satırı sepetten çıkarın.';
export const SATIR_BASKASINDA = 'Satır başkasına geçti; liste yenilendi.';
// Yoldaki teslim kaynağında ayrılmıştır (kart #1410): gönderilen ya da kullanılan miktar bakiyeden yoldakiler düşülünce kalanı aşamaz;
// yoksa aynı parça iki kez gönderilir ve hata ancak alan teslim alırken çıkar.
export const YOLDAKI_NE_YAPMALI = '; önce teslim alınsın ya da teslimi iptal edin';
export function serbestMiktarEngeli(bakiye: string, yolda: string, miktar: string, eylem: string): string | null {
  const serbest = binde(bakiye) - binde(yolda);
  if (binde(miktar) <= serbest) return null;
  const s = bindenMetin(serbest > 0n ? serbest : 0n);
  return binde(yolda) > 0n ? `Burada ${s} serbest var (${bindenMetin(binde(yolda))} yolda); fazlası ${eylem}.` : `Burada ${s} var; fazlası ${eylem}.`;
}

// 5440: bırakılan parça teslim alan beklemeden yerine geçer; kararı bekleyen ya da red parça bu yolla sevke ve rafa karışmaz, kaliteye teslim edilir.
export const KARARSIZ_BIRAKILMAZ = 'Kalite kararı bekleyen ya da red parça sevkiyat alanına ya da depoya bırakılmaz; kaliteye teslim edin.';
export function birakilanKaliteEngeli(g: { kalite: KaliteDurumu; hedefTuru: string | null; birak: boolean }): string | null {
  if (planaSayilirMi(g.kalite)) return null;
  return g.hedefTuru === 'sevkiyat' || (g.birak && ['kabul', 'raf_gozu', 'depo_zemini'].includes(g.hedefTuru ?? '')) ? KARARSIZ_BIRAKILMAZ : null;
}
// Bırakan kişi, yanlış yere bıraktığını itiraz süresi içinde kendisi geri alır; istasyona bırakılanda itiraz hedef istasyonundur.
export function birakmaGeriAlEngeli(t: { okutarak: boolean; durum: string; itirazNedeni: string | null; itirazSonu: string | null }, y: { kaynakIstasyonId: number | null; hedefIstasyonId: number | null }, simdi: number): string | null {
  if (t.durum !== 'teslim' || !t.okutarak || y.kaynakIstasyonId === null || y.hedefIstasyonId !== null) return 'Yalnız istasyondan sevkiyat alanına ya da depoya bırakılan geri alınır.';
  if (t.itirazNedeni !== null) return 'Bu bırakma geri alınmış ya da itiraz edilmiş.';
  if (t.itirazSonu === null || Date.parse(t.itirazSonu) <= simdi) return 'Geri alma süresi bitti; depoya söyleyin, parçayı depo taşır.';
  return null;
}

// Bitmiş parça depoya kabul alanından geçer; bırakana ve depocuya o alanın adı değil parçanın ne beklediği yazılır.
export const DEPODA_RAF_BEKLER = 'Depo (rafa konacak)';
export const rafaBirakilanMi = (g: { okutarak: boolean; urun: boolean; kaynakIstasyonId: number | null; hedefTuru: string | null }): boolean =>
  g.okutarak && g.urun && g.kaynakIstasyonId !== null && g.hedefTuru === 'kabul';

// ---- Malzeme iste: istasyondan istek ve okutarak alma (kart #95, soru 96) ---------------------------------------------------------
// Soru 98 a: mamul ve yarı mamul elle sevkte stoktan düşülmez; okutulan ürünün sevkiyat işi ilerler ve stok iş durumuyla bir kez düşer.
// Elle sevk çıkışı yalnız emirsiz malzemede (hammadde, ticari mal vb.) kalır; öteki çıkış nedenleri değişmez.
export function sevkCikisEngeli(tur: KatalogTuru | string, cikisNedeni: string): string | null {
  if (cikisNedeni !== 'sevk' || (tur !== 'mamul' && tur !== 'yarimamul')) return null;
  return 'Mamul ve yarı mamul elle sevk çıkışıyla düşülmez; ürünü okutup Teslim et > Sevk ile sevkiyat işini ilerletin.';
}
// İstasyondan istek: teslim yeri istasyon olmalı ve kaynaktan farklı olmalı (o istasyonun yetkilisi teslimi oraya gönderir).
export function istasyondanIstekEngeli(kaynakIstasyonId: number, hedefIstasyonId: number | null): string | null {
  if (hedefIstasyonId === null) return 'İstasyondan istenen malzeme bir istasyona teslim edilir; teslim yerini seçin.';
  if (hedefIstasyonId === kaynakIstasyonId) return 'Malzeme zaten bu istasyonda; başka bir istasyon seçin.';
  return null;
}
// Telafi 1: okutarak yalnız kalitesi serbest stok alınır (karar bekleyen ve red alınmaz; yoldaki ayrılmış serbestMiktarEngeli ile düşülür).
// K2: başka emrin partisi alınmaz; emirli parti yalnız aynı emir için alınır, emirsiz parti serbesttir.
export function okutarakAlmaEngeli(s: { kalite: KaliteDurumu; partiEmriId: number | null; uretimEmriId: number | null; kaynakIstasyonId: number; hedefIstasyonId: number }): string | null {
  if (s.kaynakIstasyonId === s.hedefIstasyonId) return 'Malzeme zaten bu istasyonda.';
  if (s.kalite !== 'serbest') return 'Kalite kararı bekleyen ya da red parça okutarak alınmaz.';
  if (s.partiEmriId !== null && s.partiEmriId !== s.uretimEmriId) return 'Bu parti başka bir emrin; yalnız o emir için alınır.';
  return null;
}
// Telafi 3: itiraz süresi alındığı günün vardiya bitişine kadardır; vardiya bitişi yoksa ya da geçtiyse tesis gününün sonuna kadar.
export function itirazSonu(an: number, vardiyaBitisi: string | null, gunSonu: number): string {
  const v = vardiyaBitisi === null ? Number.NaN : Date.parse(vardiyaBitisi);
  return new Date(Number.isFinite(v) && v > an ? v : gunSonu).toISOString();
}

// ---- Hazırlık (toplama ve istek birleşik) ----------------------------------------------------------------------------------
// STK-H1: açık hazırlık listesindeki istek tek başına teslim edilmez ve başka listeye girmez.
// 4927: kapanan emrin isteği düşer. Üstüne ya da başka partiye katılan emrin parçası orada sürer, isteği açık kalır (4673); elle üst
// emrine dönen partininki düşer. Elle dönen parti yarım adımla kapanır, kendiliğinden katılan kolun adımları bitmiştir.
export function kapananEmrinIstegiDuserMi(e: { durum: string; ustEmirId: number | null; siradakiIsEmriId: number | null }, katildigiEmirId: number | null): boolean {
  if (e.durum !== 'bitti' && e.durum !== 'iptal') return false;
  return katildigiEmirId === null || (katildigiEmirId === e.ustEmirId && e.siradakiIsEmriId !== null);
}
export function istekListeEngeli(istek: { toplamaNo?: string | null; toplamaDurumu?: string | null }): string | null {
  return istek.toplamaDurumu === 'topluyor' ? `İstek ${istek.toplamaNo ?? 'bir'} hazırlık listesinde; liste karşılar.` : null;
}
// STK-H2: adımda planlanandan az toplanabilir (kısmi), fazlası toplanmaz; sıfır toplanmaz.
export function adimMiktarEngeli(planlanan: string, toplanan: string): string | null {
  const t = binde(toplanan);
  if (t <= 0n) return 'Toplanan miktar sıfırdan büyük olmalı.';
  if (t > binde(planlanan)) return `Bu gözden en çok ${bindenMetin(binde(planlanan))} toplanır; fazlası için yeni liste açın.`;
  return null;
}
// STK-H4: liste bitince toplanan miktar, aynı malzemenin istekleri arasında açılış sırasıyla dağıtılır; bir isteğe istediğinden
// fazlası yazılmaz. Hiç karşılanamayan istek açık kalır (listeden çıkar, yeniden listelenebilir).
export function istekKarsilamalari(istekler: readonly { id: number; malzemeId: number; miktar: string }[], toplanan: ReadonlyMap<number, string>): Map<number, string> {
  const kalan = new Map([...toplanan].map(([m, t]) => [m, binde(t)]));
  const sonuc = new Map<number, string>();
  for (const i of istekler) {
    const eldeki = kalan.get(i.malzemeId) ?? 0n;
    const verilen = eldeki < binde(i.miktar) ? eldeki : binde(i.miktar);
    if (verilen <= 0n) continue;
    sonuc.set(i.id, bindenMetin(verilen));
    kalan.set(i.malzemeId, eldeki - verilen);
  }
  return sonuc;
}
// 5279: başka iş için istasyona getirilmiş hammaddenin gönderimi. Binde bir, birim çevriminin artığıdır; sorulmaz.
export const YUVARLAMA_ARTIGI = 1n;
export interface BaskaIsEksigi { malzemeId: number; uretimEmriId: number; miktar: bigint }
// Malzemesi yazılmamış onay yalnız tek malzeme sorulmuşsa geçer. Aynı işten hem depodaki hem istasyondaki malzeme gidiyorsa onayları toplanır.
export function onaydanCokMu(eksilen: readonly BaskaIsEksigi[], onay: readonly { uretimEmriId: number; miktar: string; malzemeId?: number | undefined }[]): boolean {
  const tek = new Set(eksilen.map((x) => x.malzemeId)).size === 1;
  return eksilen.some((x) => {
    const giden = eksilen.reduce((t, y) => (y.malzemeId === x.malzemeId && y.uretimEmriId === x.uretimEmriId ? t + y.miktar : t), 0n);
    const verilen = onay.reduce((t, o) => (Number(o.uretimEmriId) === x.uretimEmriId && (o.malzemeId === undefined ? tek : Number(o.malzemeId) === x.malzemeId) ? t + binde(o.miktar) : t), 0n);
    return verilen < giden;
  });
}
// Sayının okunuşuna göre iyelik eki: 4'ü, 6'sı, 9'u, 1,5'i (ondalıkta son okunan, ondalık kısımdır).
export function sayiyaIyelik(sayi: string): string {
  const okunan = sayi.split(/[.,]/).at(-1)!.replace(/^0+(?=\d)/, '');
  const birler: Readonly<Record<string, string>> = { 1: 'i', 2: 'si', 3: 'ü', 4: 'ü', 5: 'i', 6: 'sı', 7: 'si', 8: 'i', 9: 'u' };
  const onlar: Readonly<Record<string, string>> = { 1: 'u', 2: 'si', 3: 'u', 4: 'ı', 5: 'si', 6: 'ı', 7: 'i', 8: 'i', 9: 'ı' };
  const sifir = /0*$/.exec(okunan)![0].length;
  const son = okunan.at(-1 - sifir) ?? '';
  const ek = son === '' ? 'ı' : sifir === 0 ? birler[son]! : sifir === 1 ? onlar[son]! : sifir === 2 ? 'ü' : sifir < 6 ? 'i' : 'u';
  return `${sayi}'${ek}`;
}
// depoda: malzeme istasyona getirilmemiş, işin depodaki lotudur (5594). Birden çok malzemede her birinin adı yazılır.
export function baskaIsMetni(isler: readonly { emirNo: string; miktar: string; birim: string | null; malzemeId?: number | undefined; malzemeAd?: string | null | undefined; depoda?: boolean }[], eylem: 'gonder' | 'al' | 'ver'): string {
  const kadar = (x: { miktar: string; birim: string | null }): string => (x.birim === null || adetBirimiMi(x.birim) ? sayiyaIyelik(sadeMiktar(x.miktar)) : `${sadeMiktar(x.miktar)} ${x.birim} kadarı`);
  const tek = new Set(isler.map((x) => x.malzemeId)).size === 1;
  const gruplar = new Map<string, (typeof isler)[number][]>();
  for (const x of isler) { const g = `${String(x.malzemeId)}:${String(x.depoda === true)}`; gruplar.set(g, [...gruplar.get(g) ?? [], x]); }
  const cumleler = [...gruplar.values()].map((l) => `${tek ? 'Bu malzemenin' : `${l[0]!.malzemeAd ?? `#${String(l[0]!.malzemeId)}`}:`} ${l.map((x) => `${kadar(x)} ${x.emirNo}`).join(', ')} için ${l[0]!.depoda === true ? 'depoda duruyor' : 'getirildi'}.`);
  return `${cumleler.join(' ')} ${{ al: 'Alırsanız', gonder: 'Gönderirseniz', ver: 'Verirseniz' }[eylem]} ${new Set(isler.map((x) => x.emirNo)).size === 1 ? 'o iş' : 'bu işler'} eksik kalır.`;
}
export const baskaIsNotu = (emirNolar: readonly string[], depoda = false): string => `${emirNolar.join(', ')} için ${depoda ? 'depoda duruyordu' : 'getirilmişti'}`;
// Kayıt notu 200 karakterdir; başa yazılan kesilmez.
export const notuBasa = (bas: string | null, aciklama: string | null): string | null => (bas === null ? aciklama : [bas, aciklama].filter((x) => x !== null).join(' · ').slice(0, 200));

// ---- Ürün sevki (235 a) -------------------------------------------------------------------------------------------------------------
// Sevkiyat işinin durum değişimi stokta adımlara açılır: yola çıkan iş ürünü müşterinin Yolda konumuna taşır, teslim Yolda'dan çıkış
// yazar; geri dönüşler bunların geri almasıdır. Havuzda ile planlandı stokta aynıdır. Atlanan ara durum (havuzdan teslime) iki adımdır.
export type UrunSevkAdimi = 'yola_cik' | 'teslim' | 'teslim_geri' | 'yola_geri';
const SEVK_SEVIYESI = { havuzda: 0, planlandi: 0, yolda: 1, tamamlandi: 2 } as const;
export function urunSevkAdimlari(onceki: keyof typeof SEVK_SEVIYESI, yeni: keyof typeof SEVK_SEVIYESI): UrunSevkAdimi[] {
  const a = SEVK_SEVIYESI[onceki], b = SEVK_SEVIYESI[yeni];
  const adimlar: UrunSevkAdimi[] = [];
  for (let s = a; s < b; s += 1) adimlar.push(s === 0 ? 'yola_cik' : 'teslim');
  for (let s = a; s > b; s -= 1) adimlar.push(s === 2 ? 'teslim_geri' : 'yola_geri');
  return adimlar;
}

// Sevkiyatın adedi dört haneli ondalıktır (numeric); stok binde tutar. Sondaki sıfırlar atılır, binde sığmayan kesir null'dur.
export function sevkAdediBinde(adet: string): bigint | null {
  const p = /^(\d+)(?:\.(\d+))?$/.exec(adet.trim());
  if (!p) return null;
  const kesir = (p[2] ?? '').replace(/0+$/, '');
  return kesir.length > 3 ? null : binde(kesir === '' ? p[1]! : `${p[1]!}.${kesir}`);
}

// Fasona giden parçanın istasyondan sonra arandığı yerler. Sevkiyat alanı ayrı bir liste ister: rafa yerleştirme, öneri ve ayırma orayı yer saymaz.
export interface FasonKaynakYerleri { turler: readonly KonumTuru[]; istasyonlar: readonly number[]; konumlar: readonly number[] }
// Alana taşıma kaydının notu; adım rotadan silinse de taşınanın bitmemiş parça olduğu buradan okunur.
export const FASON_ICIN_TASINDI = 'Fasona gidecek parça';
// Sevkiyat alanında fason için duran miktar, iş ve hâl başına; kapali: taşımanın adımı artık açık fason değil. Alanın notlu miktarı geçişlerin sırasıyla
// izlenir: alandan çıkan önce notludur ve elle öteki alana geçerken notunu taşır; notsuz girmiş parça yeniden fason için taşınınca notlanır.
export interface AlanGecisi { uretimEmriId: number; statuId: number | null; nereden: number | null; nereye: number | null; miktar: string; notlu: boolean; kapali: boolean }
export interface AlandakiNotlu { uretimEmriId: number; statuId: number | null; acik: bigint; kapali: bigint }
export function alandakiNotlular(gecisler: readonly AlanGecisi[]): AlandakiNotlu[] {
  const alanlar = new Map<string, AlandakiNotlu>();
  const alan = (g: AlanGecisi, konumId: number) => {
    const anahtar = `${String(g.uretimEmriId)}:${String(g.statuId ?? 0)}:${String(konumId)}`;
    const a = alanlar.get(anahtar) ?? { uretimEmriId: g.uretimEmriId, statuId: g.statuId, acik: 0n, kapali: 0n };
    alanlar.set(anahtar, a);
    return a;
  };
  const kucuk = (a: bigint, b: bigint): bigint => (a < b ? a : b);
  for (const g of gecisler) {
    const miktar = binde(g.miktar);
    let tasinan = { acik: 0n, kapali: 0n };
    if (g.nereden !== null) {
      const a = alan(g, g.nereden);
      const acik = kucuk(a.acik, miktar);
      tasinan = { acik, kapali: kucuk(a.kapali, miktar - acik) };
      a.acik -= tasinan.acik;
      a.kapali -= tasinan.kapali;
    }
    if (g.nereye === null) continue;
    if (g.notlu) tasinan = g.kapali ? { acik: 0n, kapali: miktar } : { acik: miktar, kapali: 0n };
    const h = alan(g, g.nereye);
    h.acik += tasinan.acik;
    h.kapali += tasinan.kapali;
  }
  const sonuc: AlandakiNotlu[] = [];
  for (const a of alanlar.values()) {
    if (a.acik === 0n && a.kapali === 0n) continue;
    const ayni = sonuc.find((x) => x.uretimEmriId === a.uretimEmriId && x.statuId === a.statuId);
    if (ayni === undefined) sonuc.push(a); else { ayni.acik += a.acik; ayni.kapali += a.kapali; }
  }
  return sonuc.sort((x, y) => x.uretimEmriId - y.uretimEmriId || (x.statuId ?? 0) - (y.statuId ?? 0));
}
// Alandaki parçanın fasonu kalkmış kısmı. Bölünmemiş işte (aile null) taşımanın adımı söyler. Bölünen işte taşıma eski işin adınadır: parça
// ancak taşımanın ya da ailenin bir işinin adımı kalktıysa, açık adımların alandaki payından (gidecek) fazlası kadar kapalıdır.
export function fasonuKalkan(n: Pick<AlandakiNotlu, 'acik' | 'kapali'>, aile: { gidecek: bigint; adimiKalkan: boolean } | null): bigint {
  if (aile === null) return n.kapali;
  const fazla = n.acik + n.kapali - aile.gidecek;
  return (aile.adimiKalkan || n.kapali > 0n) && fazla > 0n ? fazla : 0n;
}
// Ortak lotta bölünen işin adımları kendi payını, sonra ailenin öteki adımlarından artanı alır; hiçbiri gidecek miktarını, toplam da satırın
// serbestini aşmaz. adim: gidecekler dizisindeki sıra.
export interface OrtakPay { adim: number; konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; serbest: bigint; pay: bigint }
export function ortakPayiBol(paylar: readonly OrtakPay[], gidecekler: readonly bigint[]): { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }[][] {
  const lot = (p: OrtakPay): string => [p.konumId, p.partiId, p.kaliteDurumu].join(':');
  const havuz = new Map<string, bigint>();
  for (const p of paylar) { const t = (havuz.get(lot(p)) ?? 0n) + p.pay; havuz.set(lot(p), t < p.serbest ? t : p.serbest); }
  const sonuc = gidecekler.map(() => new Map<string, ReturnType<typeof ortakPayiBol>[number][number]>());
  const kalan = [...gidecekler];
  for (const kendi of [true, false]) for (const p of paylar) {
    const miktar = [kalan[p.adim]!, havuz.get(lot(p))!, ...(kendi ? [p.pay] : [])].reduce((a, b) => (a < b ? a : b));
    if (miktar <= 0n) continue;
    const s = sonuc[p.adim]!.get(lot(p));
    if (s === undefined) sonuc[p.adim]!.set(lot(p), { konumId: p.konumId, partiId: p.partiId, kaliteDurumu: p.kaliteDurumu, miktar }); else s.miktar += miktar;
    havuz.set(lot(p), havuz.get(lot(p))! - miktar);
    kalan[p.adim]! -= miktar;
  }
  return sonuc.map((m) => [...m.values()]);
}
// 5415: haritada çizili olmayan (eski depodan kalan) alan taşımanın hedefi olmaz.
export const CIZILI_ALAN_DEGIL = 'Bu sevkiyat alanı Fabrika Haritası’nda çizili değil; pencereyi yenileyip çizili bir alan seçin.';
export const FASON_ALANI: FasonKaynakYerleri = { turler: ['sevkiyat'], istasyonlar: [], konumlar: [] };
// 5415: gidişin parçayı aldığı sıra, adet olarak; istasyondakini depo gönderirken teslim alır. Depo adına alamayan kişide istasyon en sona kalır.
// Miktarlar sıradaki kaliteler başınadır (serbest, şartlı). Sırada gidecek adetten fazlası sayılmaz.
export interface GidisKaynagi { alanda: bigint; istasyonda: bigint; depoda: bigint }
export function gidisSirasi(kaliteler: readonly GidisKaynagi[], d: { alir: boolean; birim: string; gidecek: number }): { istasyonda: boolean; adet: number }[] {
  const adimlar = d.alir ? kaliteler.flatMap((k) => [[false, k.alanda], [true, k.istasyonda], [false, k.depoda]] as const)
    : [...kaliteler.map((k) => [false, k.alanda + k.depoda] as const), ...kaliteler.map((k) => [true, k.istasyonda] as const)];
  const sira: { istasyonda: boolean; adet: number }[] = [];
  let [toplam, onceki] = [0n, 0];
  for (const [istasyonda, miktar] of adimlar) {
    toplam += miktar;
    const adet = Math.min(d.gidecek, Number(tamAdetSayisi(toplam, d.birim, 1)));
    if (adet > onceki) sira.push({ istasyonda, adet: adet - onceki });
    onceki = Math.max(onceki, adet);
  }
  return sira;
}

// 5031: açık fason adımının gideceği parça müşteriye çıkmaz. gidecek: önceki adımın sağlamından firmaya gitmeyen (stok miktarı, binde). Satırlar
// adımın partilerinin duran parçasıdır; işin kendi parçası üst işinkinden önce, sonra sıra: önceki adımın yeri, sevkiyat alanı, depo.
// Parça son hâldeki ürünle aynı görünüyorsa (biten verilir) duranın bitmiş kısmı ayrılmaz; bitmiş olan önce, fasona gidecek parçanın duramayacağı
// yerde sayılır. Yalnız gidebilecek kalite (serbest, şartlı) ayrılır, karantinadaki parça gitmez.
export interface FasonaAyrilacakSatir { kendi: boolean; sira: 0 | 1 | 2 | null; kaliteDurumu: KaliteDurumu; konumTuru: KonumTuru; serbest: bigint }
export function fasonaAyir<T extends FasonaAyrilacakSatir>(satirlar: readonly T[], gidecek: bigint, biten: bigint | null): { satir: T; miktar: bigint }[] {
  const gidebilir = satirlar.filter((s) => s.serbest > 0n && s.konumTuru !== 'karantina' && (s.kaliteDurumu === 'serbest' || s.kaliteDurumu === 'sartli'));
  const adaylar = gidebilir.filter((s) => s.sira !== null);
  const topla = (l: readonly T[]): bigint => l.reduce((t, s) => t + s.serbest, 0n);
  // Gidemeyen parça (red, karar bekleyen, karantina) bitmişlerden sayılır: hangisinden olduğu bilinmez, fasona gidecek müşteriye çıkmasın.
  const bitenBurada = biten === null ? 0n : biten - topla(satirlar.filter((s) => s.serbest > 0n && !gidebilir.includes(s))) - topla(gidebilir.filter((s) => s.sira === null));
  const duran = topla(adaylar) - (bitenBurada > 0n ? bitenBurada : 0n);
  let kalan = duran < gidecek ? duran : gidecek;
  const sonuc: { satir: T; miktar: bigint }[] = [];
  for (const satir of [...adaylar].sort((a, b) => Number(b.kendi) - Number(a.kendi) || a.sira! - b.sira!)) {
    if (kalan <= 0n) break;
    const miktar = satir.serbest < kalan ? satir.serbest : kalan;
    sonuc.push({ satir, miktar });
    kalan -= miktar;
  }
  return sonuc;
}

// 147 b: karar bekleyen ve karantinadaki parça sevk edilmez; red parça uyarıyla çıkar. 1222 a: açık uygunsuzluğu (NCR) olan parti
// sevk edilmez; red parça serbest ve şartlı bitmeden alınmaz. Bunun dışında bakiyeler verilen sırayla (öncelik çağıranda) tüketilir;
// yolda teslime ayrılan dokunulmaz. Yetmezse eksik; kalite, açık NCR ve fasona gidecek olduğu için alınamayan miktar döner.
export interface SevkBakiyesi { konumId: number; konumTuru: KonumTuru; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string; fasonaAyrilan?: bigint }
export function sevkKaynaklariSec<T extends SevkBakiyesi>(
  bakiyeler: readonly T[], istenen: bigint, acikNcrPartileri: ReadonlySet<number> = new Set(),
): { secim: (T & { alinan: bigint })[]; eksik: bigint; engelli: bigint; ncrEngelli: bigint; fasonaAyrilan: bigint } {
  const secim: (T & { alinan: bigint })[] = [];
  let kalan = istenen, engelli = 0n, ncrEngelli = 0n, fasonaAyrilan = 0n;
  const sirali = [...bakiyeler.filter((b) => b.kaliteDurumu !== 'red'), ...bakiyeler.filter((b) => b.kaliteDurumu === 'red')];
  for (const b of sirali) {
    const serbest = binde(b.miktar) - binde(b.ayrilan);
    if (serbest <= 0n) continue;
    if (b.partiId !== null && acikNcrPartileri.has(b.partiId)) { ncrEngelli += serbest; continue; }
    if (b.kaliteDurumu === 'karar_bekliyor' || b.konumTuru === 'karantina') { engelli += serbest; continue; }
    const ayrilan = b.fasonaAyrilan ?? 0n;
    fasonaAyrilan += ayrilan;
    const bos = serbest - ayrilan;
    if (kalan === 0n || bos <= 0n) continue;
    const alinan = bos < kalan ? bos : kalan;
    secim.push({ ...b, alinan });
    kalan -= alinan;
  }
  return { secim, eksik: kalan, engelli, ncrEngelli, fasonaAyrilan };
}

// Emrin henüz çıkmamış bir sevkinin kolisine girebilecek lotlar. bekleyen: emrin çıkmamış bütün sevklerinin toplam adedi; aynı stoğu birlikte
// beklerler, hangisinin önce çıkacağı bilinmez. Aynı öncelikteki (sevkiyat alanı, son hâl) lotların hepsi sayılır, toplam karşılanınca sonraki
// önceliğe geçilmez; toplam bilinmiyorsa (null) hiçbirinde durulmaz. Çıkabilecek parça toplama yetmiyorsa eksik, emrin şimdi çıkamayan
// lotundan da tamamlanabilir (red, kararı bekleyen, karantina, açık NCR, fasona ayrılan): öteki lot tek başına yazılamasın diye onlar da
// sayılır, ama yalnız onlar kaldıysa lotları önceden yazılmaz.
export function sevkeUygunLotlar(bakiyeler: readonly (SevkBakiyesi & { lotNo: string })[], bekleyen: bigint | null, acikNcr: ReadonlySet<number>): string[] {
  const oncelik = (b: SevkBakiyesi): number => (b.konumTuru === 'sevkiyat' ? 0 : 2) + (b.statuId === null ? 0 : 1);
  const lotlar = new Set<string>();
  let kalan = bekleyen;
  const yetti = () => kalan !== null && kalan <= 0n;
  for (const o of [0, 1, 2, 3]) {
    if (yetti()) break;
    for (const b of bakiyeler.filter((x) => x.kaliteDurumu !== 'red' && oncelik(x) === o)) {
      for (const s of sevkKaynaklariSec([b], binde(b.miktar), acikNcr).secim) { lotlar.add(b.lotNo); if (kalan !== null) kalan -= s.alinan; }
    }
  }
  if (!yetti() && lotlar.size > 0) for (const b of bakiyeler) if (binde(b.miktar) > 0n) lotlar.add(b.lotNo);
  return [...lotlar];
}

// ---- Kişi kodu (299 b): teslim alacak kişinin gösterdiği, sunucu anahtarıyla imzalı ve kısa süre geçerli kod ------------------
// Biçim KSI-<kişi>-<son>-<imza>; son, geçerliliğin bittiği an (saniye, 36 tabanında). İmzayı servis hesaplar, burada biçim ve süre.
// Süre, gönderenin miktarı yazıp göndermesine yetecek kadardır; ekran kodu süre dolmadan yeniler.
export const KISI_KODU_SURESI_SN = 120;
export const kisiKoduGovdesi = (kisiId: number, sonSn: number): string => `KSI-${kisiId}-${sonSn.toString(36).toUpperCase()}`;
export function kisiKoduAyristir(ham: string): { govde: string; kisiId: number; sonSn: number; imza: string } | null {
  const p = /^KSI-(\d{1,9})-([0-9A-Z]{1,10})-([0-9a-f]{32})$/i.exec(ham.trim());
  if (!p) return null;
  const kisiId = Number(p[1]), sonSn = parseInt(p[2]!, 36);
  return { govde: kisiKoduGovdesi(kisiId, sonSn), kisiId, sonSn, imza: p[3]!.toLowerCase() };
}
export function kisiKoduEngeli(sonSn: number, simdiSn: number, imzaDogru: boolean): string | null {
  if (!imzaDogru || sonSn > simdiSn + KISI_KODU_SURESI_SN) return 'Kişi kodu geçersiz; karşıdakinden ekrandaki kodu yeniden göstermesini isteyin.';
  if (sonSn < simdiSn) return 'Kişi kodunun süresi geçti; karşıdakinden ekrandaki yeni kodu göstermesini isteyin.';
  return null;
}

// DEP-64 (372 a, 373 a): Malzemeler ve Hizmetler'in kendi etiketi QR'a "MK:<stok kodu>" yazar; ortak sözlük bu öneki tanımaz. Stok kodu
// bu önekten çıkarılır, kart no'ya Malzemeler çevirir; önek yoksa ya da gövde boşsa null.
export function katalogEtiketiStokKodu(ham: string): string | null {
  const p = /^\s*MK\s*:\s*(\S+)\s*$/i.exec(ham);
  return p ? p[1]!.toUpperCase() : null;
}
// DEP-55: önekin çözemediği kodun geri düşmesi. Konum kodu öneksiz (A-01-01) ya da eski `LOC-` biçimindedir; kart no düz sayıdır,
// `MLZ-` öneki isteğe bağlı. Kart no değilse null; katalog etiketi ayrıca denenir.
export function geriDusmeKodlari(ham: string): { konumKodu: string; kartNo: number | null } {
  const kod = ham.trim().toUpperCase();
  const no = /^(?:MLZ[:\s-]*)?(\d{1,9})$/.exec(kod)?.[1];
  return { konumKodu: kod.replace(/^LOC[:\s-]*/, ''), kartNo: no === undefined ? null : Number(no) };
}


// ---- Malzeme fişi (293 a, 294 c; kart #492) -------------------------------------------------------------------------------------------
// Hareketin fişi: emirli sarf, fire ve üretim girişi emrin fişine; sayım farkı komutun sayım fişine; depolar arası taşıma (iki deponun Logo
// ambarı tanımlı ve farklıysa, sorguda bakılır) komutun ambar fişine; geri alma geri aldığı hareketin fişine. Diğer hareketin fişi yok.
export type HareketFisBagi =
  | { tur: 'sarf' | 'uretim_girisi' | 'fire'; uretimEmriId: number }
  | { tur: DevreyeFisiTuru; devreyeAlmaId: number }
  | { tur: 'sayim_fazlasi' | 'sayim_eksigi' }
  | { tur: 'ambar_adayi' }
  | { tur: 'geri_alma' }
  | null;
// Hareket fişinin türü (1385 a): sayım fazlası ve eksiği tek sayım fişindedir; geri alma kendi fişindedir.
export type HareketFisiTuru = 'giris' | 'cikis' | 'transfer' | 'sayim' | 'geri_alma';
export function hareketFisiTuru(tur: string): HareketFisiTuru {
  if (tur === 'giris' || tur === 'cikis' || tur === 'transfer' || tur === 'geri_alma') return tur;
  if (tur === 'sayim_fazla' || tur === 'sayim_eksik') return 'sayim';
  throw new Error(`Bilinmeyen hareket türü: ${tur}`);
}
export function hareketinFisBagi(h: { tur: string; cikisNedeni: string | null; girisKaynagi: string | null; uretimEmriId: number | null; malzemeFissiz?: boolean; devreye?: { almaId: number; tur: DevreyeFisiTuru } }): HareketFisBagi {
  if (h.malzemeFissiz === true) return null;
  if (h.devreye !== undefined) return { tur: h.devreye.tur, devreyeAlmaId: h.devreye.almaId };
  if (h.tur === 'geri_alma') return { tur: 'geri_alma' };
  if (h.tur === 'sayim_fazla') return { tur: 'sayim_fazlasi' };
  if (h.tur === 'sayim_eksik') return { tur: 'sayim_eksigi' };
  if (h.tur === 'transfer') return { tur: 'ambar_adayi' };
  if (h.uretimEmriId === null) return null;
  if (h.tur === 'giris' && h.girisKaynagi === 'uretim') return { tur: 'uretim_girisi', uretimEmriId: h.uretimEmriId };
  if (h.tur === 'cikis' && h.cikisNedeni === 'uretime_sarf') return { tur: 'sarf', uretimEmriId: h.uretimEmriId };
  if (h.tur === 'cikis' && h.cikisNedeni === 'fire') return { tur: 'fire', uretimEmriId: h.uretimEmriId };
  return null;
}

// Fiş numarası tür öneki ve fiş kimliğidir; Logo fiş numarası (FICHENO) olarak da gider ve en çok 16 karakterdir (öneki 2, kimlik en çok
// 10 hane). Emir numarası Logo'nun sınırına sığmadığı için numara olamaz; emir fişinin emri ayrı alanda (emirNo) ve Logo satır açıklamasında taşınır.
const FIS_ONEKLERI = { sarf: 'SR', uretim_girisi: 'UG', fire: 'FR', sayim_fazlasi: 'SF', sayim_eksigi: 'SE', ambar: 'AF', devreye_sarf: 'DS', devreye_giris: 'DG', devreye_ara: 'DA' } as const satisfies Record<MalzemeFisiTuru | DevreyeFisiTuru, string>;
export function malzemeFisiNo(f: { id: number; tur: MalzemeFisiTuru | DevreyeFisiTuru }): string {
  return `${FIS_ONEKLERI[f.tur]}-${String(f.id).padStart(6, '0')}`;
}
// Fiş numarası aramada kimliğe çözülür; biçime uymayan metin null. MK- mal kabul belgesidir (listede görünür, 515 a).
const ONEK_TURU = { SR: 'sarf', UG: 'uretim_girisi', FR: 'fire', SF: 'sayim_fazlasi', SE: 'sayim_eksigi', AF: 'ambar', MK: 'mal_kabul' } as const;
export function fisNoKimligi(metin: string): { tur: MalzemeFisiTuru | 'mal_kabul'; id: number } | null {
  const m = /^(SR|UG|FR|SF|SE|AF|MK)-0*(\d{1,9})$/i.exec(metin.trim());
  if (!m) return null;
  const tur = ONEK_TURU[m[1]!.toUpperCase() as keyof typeof ONEK_TURU];
  const id = Number(m[2]);
  return id >= 1 && id <= 2147483647 ? { tur, id } : null;
}

// Gönder düğmesi (295 a): elle türde gönderim bekleyen ya da hatalı fiş; satırı yoksa yalnız Logo'da duran fiş (silinmesi için).
// Logo modülü bağlı değilse ya da tür kapalıysa gönderilemez.
export function malzemeFisiGonderilebilir(logo: { durum: LogoFisDurumu; gonderimSekli: FisGonderimSekli | null; kayitNo: string | null }, satirVar: boolean): boolean {
  if (logo.gonderimSekli === null || logo.gonderimSekli === 'kapali' || logo.durum === 'bilinmiyor') return false;
  if (!satirVar && logo.kayitNo === null) return false;
  if (logo.durum === 'hata') return true;
  return logo.gonderimSekli === 'elle' && logo.durum === 'bekliyor';
}

// ---- Seri liste (1915) ------------------------------------------------------------------------------------------
// Okutma sırası korunur; aynı sayılan etiket (lot, malzeme) üst üste gelirse yeni satır açılmaz, adet artar. Göz, raf, kart ve
// tanınmayan kod sayılmaz (adet boş). Komut barkodu listeye girmez: ekrandaki düğmedir.
export interface SeriEklemesi { sonAdet: string | null; yeni: { kod: string; adet: string | null }[]; atlanan: number }
const sayilanMi = (kod: string): boolean => { const t = kodTuru(kod).tur; return t === 'lot' || t === 'malzeme'; };
// Özet kod (CM1) aynı lotta farklı yazılabilir (yeniden basımın basım tarihi, düşen alanlar): satır birleşmesi ilk alan olan kimliğe bakar (3542 dilim 2, Risk B1).
const kodKimligi = (kod: string): string => { const o = cm1Coz(kod); return o === null ? kod : kimlikKodu(o); };
export function seriEklemeleri(son: { kod: string; adet: string | null } | null, kodlar: readonly string[]): SeriEklemesi {
  const eski = son ? { ...son } : null;
  let sonAdet: string | null = null;
  const yeni: { kod: string; adet: string | null }[] = [];
  let atlanan = 0;
  for (const ham of kodlar) {
    const kod = okutmaDuzelt(ham.trim());
    if (kod === '' || kodTuru(kod).tur === 'komut') { atlanan += 1; continue; }
    const onceki = yeni.at(-1) ?? eski;
    const sayilir = sayilanMi(kod);
    if (sayilir && onceki && kodKimligi(onceki.kod) === kodKimligi(kod) && onceki.adet !== null) {
      onceki.adet = bindenMetin(binde(onceki.adet) + 1000n);
      if (onceki === eski) sonAdet = onceki.adet;
      continue;
    }
    yeni.push({ kod, adet: sayilir ? '1' : null });
  }
  return { sonAdet, yeni, atlanan };
}

// Mal kabul (2877): sipariş satırının parça revizyonu yürürlüktekiyle karşılaştırılır; boşluk ve büyük-küçük harf gözetilmez.
// Biri yoksa karşılaştırılamaz: null (uyarı verilmez, uyuşuyor da denmez).
export function revizyonUyusmuyor(siparis: string | null | undefined, yururlukte: string | null | undefined): boolean | null {
  const a = siparis?.trim().toLocaleUpperCase('tr-TR');
  const b = yururlukte?.trim().toLocaleUpperCase('tr-TR');
  return a && b ? a !== b : null;
}

// ---- İrsaliye belgesi (3063) ---------------------------------------------------------------------------------------------
// Merkezdeki adı: irsaliye no ve mal kabul no ile aranır. İkinci ve sonraki belge sırasını taşır; ad merkezin 120 sınırına sığar.
export function irsaliyeBelgeAdi(malKabulNo: string, irsaliyeNo: string | null, sira: number): string {
  const no = irsaliyeNo?.trim() ? ` ${irsaliyeNo.trim()}` : '';
  const ek = sira > 1 ? ` · ${sira}` : '';
  return `İrsaliye${no} (${malKabulNo})${ek}`.slice(0, 120);
}

// ---- 4935: satış satırının ayırma isteği kısmi çıkışta bölünür, çıkışın geri alınmasıyla birleşir ----
const miktarOnBinde = (x: number): number => Math.round(x * 10000);
// İsteğin tuttuğu stoktan parcaya düşen: miktarla aynı oranda bölünür, böylece iki parçanın tuttuğu toplam değişmez.
export function ayirmaPayi<T extends { stokMiktari: number | null; karsilanan: number }>(kaynaklar: readonly T[], toplam: number, parca: number): T[] {
  const pay = (x: number): number => miktarOnBinde((x * parca) / toplam) / 10000;
  return kaynaklar.map((k) => ({ ...k, stokMiktari: k.stokMiktari === null ? null : pay(k.stokMiktari), karsilanan: pay(k.karsilanan) }));
}
export interface TeslimAyirmasi { id: number; miktar: number }
export interface AyirmaGeriAcilisi {
  // Teslimden düşen parçalar, yeniden eskiye; kalan 0 ise istek kapanır.
  dusen: { id: number; kalan: number }[];
  // Yeniden ayrılacak miktar; sipariş artık onaylı değilse ya da kalem stoktan çıktıysa 0.
  acilan: number;
}
// Teslim edilmiş görünen ama artık çıkmış olmayan miktar teslimden düşer. İhtiyaç (satırın miktarı eksi çıkmış) kadar yeniden ayrılır:
// açık istek satırın çıkmamış miktarını aşmaz.
export function ayirmaGeriAcilisi(g: { teslimler: readonly TeslimAyirmasi[]; cikmis: number; acik: number; satirMiktari: number | null }): AyirmaGeriAcilisi {
  let kalan = Math.max(0, g.teslimler.reduce((t, r) => t + miktarOnBinde(r.miktar), 0) - miktarOnBinde(g.cikmis));
  const geri = kalan;
  const dusen: AyirmaGeriAcilisi['dusen'] = [];
  for (const r of g.teslimler) {
    if (kalan === 0) break;
    const al = Math.min(kalan, miktarOnBinde(r.miktar));
    dusen.push({ id: r.id, kalan: (miktarOnBinde(r.miktar) - al) / 10000 });
    kalan -= al;
  }
  const yer = g.satirMiktari === null ? 0 : Math.max(0, miktarOnBinde(g.satirMiktari) - miktarOnBinde(g.cikmis) - miktarOnBinde(g.acik));
  return { dusen, acilan: Math.min(geri, yer) / 10000 };
}

// ---- 5440: rotası biten parçanın bırakılacağı yerler ----
type YerAdi = { id: number; kod: string; ad: string | null };
// Mal kabul alanı seçenek değildir: parça "raf" ile depoya geçer ve gözünü depocu seçer. Depo girişi yoksa o seçenek de yoktur.
export function sonAdimYerleri(g: { sevkiyat: readonly SevkiyatAlani[]; depoGirisi: YerAdi | null; zemin: readonly YerAdi[]; araAlanlar: readonly YerAdi[] }): SonAdimYeri[] {
  const yer = (tur: SonAdimYeri['tur']) => (k: YerAdi): SonAdimYeri => ({ konumId: k.id, tur, kod: k.kod, ad: k.ad, yer: null });
  return [
    ...g.sevkiyat.map((a): SonAdimYeri => ({ konumId: a.konumId, tur: 'sevkiyat', kod: a.kod, ad: a.ad, yer: a.yer })),
    ...(g.depoGirisi === null ? [] : [yer('raf')(g.depoGirisi)]), ...g.zemin.map(yer('zemin')), ...g.araAlanlar.map(yer('ara')),
  ];
}
