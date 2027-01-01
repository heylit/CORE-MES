import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { ElleDuzeltmeBilgisi, ElleDuzeltmeGirdisi, ElleHareketGirdisi, ElleHareketSecenekleri, ElleYenidenYazGirdisi } from '#paylasilan/sozlesme/elle-hareket.ts';
import { hurdaNedeniGetir, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { isMerkeziIzinliMi, istasyonGetir, istasyondakiMakineler, kisininIzinliIsMerkezleri } from '../istasyonlar/disari.ts';
import { kisiSecenekleri, kisilerinRolIslemleri } from '../kisiler/disari.ts';
import {
  DUZELT_DEGISIKLIK_YOK, DUZELT_EKSI, DUZELT_KAYNAKSIZ, DUZELT_MUAYENE, DUZELT_NOTR_ZATEN, DUZELT_SAYIM_YOK, YENIDEN_YAZ_SURE_ESKIDE, YENIDEN_YAZ_TUR, ELLE_BASKASI_ACIK, ELLE_BITMEDI, ELLE_HURDA_NEDENI, ELLE_OPERATOR, elleAdetIhlali,
  elleAdimIhlali, elleAsimIletisi, elleEngelOnayiMetni, elleGecilenlerMetni, elleDuzeltmeIhlali, elleDuzeltmeYetkiIhlali, elleZamanlari, sonrakiAsimIhlali, type ElleZamanlari,
} from './elle-hareket-kurallar.ts';
import { grupla, adimTuketimi, adimUretenleri, bizdeMuayeneMi, EMIR_YOK, fasonMu, hurdaNedeniIhlali, IS_EMRI_YOK, KAPANIS_KILITLI, UST_KAYIT_ISLEM, uretenAdaylariSec } from './kurallar.ts';
import { hurdaTabaniniKoru } from './hurda-tabani.ts';
import { adimaGiren, adimliListe, emirdenGiren, fasonaGidenleKoru, fasonSayaclari, kararBeklerkenDenetle, oncekiAdim, topluGirenOkumasi } from './is-emri-servis.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { firmaOzetleri } from '../musteri-tedarikci/disari.ts';
import { fasonSiparisleri } from './fason-siparis.ts';
import { hammaddeOnceSorusu } from './hammadde-once.ts';
import { elleEngelIzleri, elleEngelleriyle, elleEngelNoktasi, elleEylemi } from './kural-gecisi.ts';
import { kontrolLotuKapisi } from './kontrol-lotu.ts';
import { lotSiniriniDenetle } from './lot-siniri.ts';
import { hurdaSayimiBildir, saglamSayimiBildir, sayimiTutanAyirma } from './sayim-olayi.ts';
import { ELLE_ENGEL_ADI, type ElleEngeli } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import * as servis from './servis.ts';
import * as s from './sorgular.ts';
import { smartesEmriEngeli } from './smartes-kaynagi.ts';
import { duzeltilecekSayim, hareketEkle, sayimSonDuzeltmesi, sayiminGirisi, type DuzeltilecekSayim } from './sorgular/elle-hareket/sorgular.ts';
import { vazgecisiHurdayaCek } from './telafi.ts';
import type { IsEmriSatiri } from './sorgular.ts';

// 4248 E1 (madde 4 a), 4275: web'den üretim girişi. Başlat ve bitir yoktur: başlamamış adımı giriş başlatır (başlama anında, operatörle),
// sayım sayım anında 'elle' kanalıyla yazılır, adımın toplamı adıma giren adede ulaşınca adım olağan bitirme yoluyla (kapıları dahil) biter.
// Bitiş kapısı tutmazsa ya da adımda açık çalışma varsa sayım kalır, adım açık kalır, cevapta uyarı (Risk 4275-1). Süre ve makine kullanımı
// yalnız iki saatli girişte o aralıkla; saatsiz girişte katılım sıfır sürelidir. Stok, sayımın yazıldığı işlemin anına düşer (sayım olayı
// zaman taşımaz): geçmiş günün sayımı stokta bugündür. Komutun her reddi (kapsam, yetkinlik, SmartES makinesi, ilk parça) aynen döner.
// İlk parça isteği terminaldeki gibi adım başınadır (744 a); kural Arkon'dadır, kablolama.ts kaydeder.
export type ElleIlkParcaCozucusu = (db: Db, isEmriId: number, istasyonId: number | null) => Promise<'gerekli' | 'gerekmez'>;
let ilkParcaCozucusu: ElleIlkParcaCozucusu | null = null;
export function elleIlkParcaCozucusuKaydet(c: ElleIlkParcaCozucusu | null): void { ilkParcaCozucusu = c; }
// Adımın ilk parçası onaylanmamışsa sağlam sayım karar bekler (327 a); sayım komutuyla aynı soru.
export async function ilkParcaBekliyor(db: Db, emirId: number, adim: { id: number; istasyonId: number | null }): Promise<boolean> {
  const istek = ilkParcaCozucusu === null ? undefined : await ilkParcaCozucusu(db, adim.id, adim.istasyonId);
  return istek !== 'gerekmez' && s.ilkParcaOnaysiz(db, emirId, istek === 'gerekli' ? adim.id : null);
}

const iso = (ms: number): string => new Date(ms).toISOString();
const saatli = (z: string | null): string | null => (z !== null && z.includes('T') ? z : null);
const gunlu = (z: string | null): string | null => (z !== null && !z.includes('T') ? z : null);

// dusulen (4401 D2 Kaydı düzelt): aynı işlemde nötrlenecek eski sayımın adımı ve adedi; o adımın aşım ve bitiş hesabı eski sayım düşülmüş
// toplamla yapılır (Risk k1). Yeni sayım eskisinin nötründen önce yazılır (stokta önce +n, Risk k3).
export async function elleHareketGir(
  db: Db, kullanici: Kullanici, id: number, g: ElleHareketGirdisi, dusulen?: { isEmriId: number; adet: number },
): Promise<{ hareketId: number; uyari: string | null }> {
  const { hareketId, uyari } = await elleHareketYaz(db, kullanici, id, g, { dusulen });
  return { hareketId, uyari };
}

// Girişin emirden bağımsız denetimi: günü, adedi, hurda nedeni ve üreteni.
export async function elleGirdiDenetle(
  db: Db, g: Pick<ElleHareketGirdisi, 'baslangic' | 'bitis' | 'saglam' | 'hurda' | 'hurdaNedeniId' | 'operatorId'>,
): Promise<{ zaman: ElleZamanlari; ureten: { id: number; ad: string } }> {
  const zaman = elleZamanlari(Date.parse(await s.anAl(db)), g.baslangic, g.bitis);
  if ('ileti' in zaman) throw dogrulama(zaman.ileti, zaman.alan);
  const adet = elleAdetIhlali(g);
  if (adet !== null) throw dogrulama(adet.ileti, adet.alan);
  if (g.hurdaNedeniId !== null) {
    const n = hurdaNedeniIhlali(await hurdaNedeniGetir(db, g.hurdaNedeniId));
    if (n !== null) throw dogrulama(n, 'hurdaNedeniId');
  }
  // Seçenek listesindeki gibi yalnız etkin kişi üretir (pasif kişi API'den de giremez; Risk bakışı).
  const ureten = (await kisiSecenekleri(db)).find((k) => k.id === g.operatorId);
  if (ureten === undefined) throw dogrulama(ELLE_OPERATOR, 'operatorId');
  return { zaman, ureten };
}

// 4770 D2: girişin yazması. bitir true: adım giren adede ulaşmasa da biter (bitişi geri alınmış adım yeniden bitirilir); false: ulaşsa da
// bitmez (5381: katılacak hatalı parça bekleniyor); verilmezse giren adede ulaşınca biter. engeller: geçilenler;
// acikKaldi: bitmesi gereken adım bitmediyse nedeni.
export async function elleHareketYaz(
  db: Db, kullanici: Kullanici, id: number, g: ElleHareketGirdisi, secenek: { dusulen?: { isEmriId: number; adet: number } | undefined; bitir?: boolean } = {},
): Promise<{ hareketId: number; uyari: string | null; engeller: { kod: ElleEngeli; metin: string }[]; acikKaldi: string | null }> {
  const { dusulen } = secenek;
  const e = await s.ustEmirBul(db, id, true);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  // 4282 Risk p2: partilere dağıtılmış ana emre elle üretim girilmez; partiye girilir.
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  await smartesEmriEngeli(db, id, e.smartesYonetiyor, g.isEmriId);
  if ((await s.kapanisBul(db, id))?.durum === 'tamam') throw cakisma(KAPANIS_KILITLI);
  const hepsi = await s.isEmirleriGetir(db, [id]);
  const adim = hepsi.find((a) => a.id === g.isEmriId);
  if (adim === undefined) throw bulunamadi(IS_EMRI_YOK);
  const adimIhlali = elleAdimIhlali({ durum: adim.durum, fason: fasonMu(adim), istasyonId: adim.istasyonId, muayene: bizdeMuayeneMi(adim) });
  if (adimIhlali !== null) throw cakisma(adimIhlali);
  if (adim.istasyonId !== null) await servis.kapsaminda(db, kullanici.id, adim.istasyonId);
  const { zaman, ureten } = await elleGirdiDenetle(db, g);
  const giren = (await adimaGiren(db, id, hepsi, adim)) ?? await emirdenGiren(db, e, hepsi, adim);
  const once = adimTuketimi((await s.adimSayaclariGetir(db, [adim.id]))[0]) - (dusulen?.isEmriId === adim.id ? dusulen.adet : 0);
  // Aşım, başlatmanın kendi reddinden (kaynak, kapsam, yetkinlik) sonra söylenir: asıl engel önce görünsün.
  const onceki = oncekiAdim(hepsi, adim)?.opNo;
  const asim = once + g.saglam + g.hurda > giren ? elleAsimIletisi(giren, once, onceki ?? null) : null;

  const sayimAni = iso(zaman.sayim);
  const baslamaAni = iso(zaman.baslama);
  const makineId = g.makineId ?? adim.makineId ?? null;
  const makineler = g.makineId === null ? undefined : [g.makineId];
  const ilkParca = ilkParcaCozucusu === null ? undefined : await ilkParcaCozucusu(db, adim.id, adim.istasyonId);
  const aralik = zaman.aralik === null ? null : { bas: iso(zaman.aralik.bas), bit: iso(zaman.aralik.bit) };
  const kapsam = { adim: adim.id, makineId, ...(aralik === null ? { kullanimsiz: true } : {}) };
  const hammaddeyiSor = await hammaddeOnceSorusu(db, { id, urunId: e.malzemeNo }, g);
  const uyarilar: (string | null)[] = [];
  let oneCekilen: string | null = null;
  let acikKaldi: string | null = null;
  // 4275 (kart madde 6): engel noktaları elle kipini okur; Uyarıyla geç'li engeller toplanır, giriş sonunda onaylanmamışsa tek 409.
  const { engeller } = await servis.komutOnbellegiyle(db, () => servis.sayimKanaliyla(db, 'elle', () => elleEngelleriyle(db, async () => {
    if (adim.durum === 'bekliyor') {
      const baslat = aralik === null ? kapsam : { ...kapsam, kapanis: aralik.bit };
      uyarilar.push((await servis.kayitAniyla(db, baslamaAni, () => servis.emirBaslat(db, g.operatorId, id, makineler, adim.id), baslat)).uyari);
      // Girişin açtığı katılım girişin aralığıyla, saatsizde sıfır süreyle kapanır: gün boyu emek sayılmaz, kişi adımda çalışıyor görünmez.
      await s.elleKatiliminiKapat(db, adim.id, g.operatorId, baslamaAni, aralik?.bit ?? baslamaAni);
    } else {
      elleEylemi(db, 'sayim');
      if (aralik !== null && adim.istasyonId !== null) {
        await servis.elleKullanimYaz(db, id, adim.id, adim.istasyonId, makineId === null ? [] : [makineId], g.operatorId, aralik.bas, aralik.bit);
      }
      oneCekilen = await s.baslamayiOneCek(db, id, adim.id, baslamaAni);
    }
    if (asim !== null) throw cakisma(asim, onceki === undefined ? undefined : { artmasiGerekenOp: onceki });
    elleEylemi(db, 'sayim');
    if (g.hurda > 0) {
      const hurda = { tur: 'hurda' as const, adet: g.hurda, hurdaNedeniId: g.hurdaNedeniId ?? undefined };
      uyarilar.push((await servis.kayitAniyla(db, sayimAni, () => servis.emirSayim(db, g.operatorId, id, hurda, { isEmriId: adim.id }), kapsam)).uyari);
    }
    if (g.saglam > 0) {
      const saglam = { tur: 'saglam' as const, adet: g.saglam };
      uyarilar.push((await servis.kayitAniyla(db, sayimAni, () => servis.emirSayim(db, g.operatorId, id, saglam, { isEmriId: adim.id, ilkParca }), kapsam)).uyari);
    }
    await hammaddeyiSor();
    if (secenek.bitir ?? once + g.saglam + g.hurda === giren) {
      const b = await kendiligindenBitir(db, g.operatorId, id, adim.id, sayimAni, kapsam);
      acikKaldi = b.acikKaldi;
      uyarilar.push(b.uyari ?? (b.acikKaldi === null || b.acikKaldi === ELLE_BASKASI_ACIK ? b.acikKaldi : `${ELLE_BITMEDI} ${b.acikKaldi}`));
    }
  })));
  if (engeller.length > 0) {
    if (!g.engelOnayi) throw cakisma(elleEngelOnayiMetni(engeller.length), { elleEngelleri: engeller.map(({ kod, metin }) => ({ kod, metin })) });
    await elleEngelIzleri(db, engeller, { uretimEmriId: id, isEmriId: adim.id, girenId: kullanici.id, ureten: ureten.ad });
    uyarilar.push(elleGecilenlerMetni([...new Set(engeller.map((e) => ELLE_ENGEL_ADI[e.kod]))]));
  }
  const hareketId = await hareketEkle(db, {
    uretimEmriId: id, isEmriId: g.isEmriId, tur: 'uretim', baslangic: saatli(g.baslangic), bitis: saatli(g.bitis), saglamAdet: g.saglam, hurdaAdet: g.hurda,
    hurdaNedeniId: g.hurdaNedeniId, operatorId: g.operatorId, makineId: g.makineId, neden: g.not === null || g.not === '' ? null : g.not, duzeltilenId: null,
    girenId: kullanici.id, baslangicGun: gunlu(g.baslangic), bitisGun: gunlu(g.bitis), kayitAni: sayimAni, oneCekilen,
  });
  const dolu = uyarilar.filter((u): u is string => u !== null);
  return { hareketId, uyari: dolu.length === 0 ? null : dolu.join(' '), engeller: engeller.map(({ kod, metin }) => ({ kod, metin })), acikKaldi };
}

// Bitiş anı sayım anından ve adımın son kaydından erken olamaz: bitir kaydı kendi başlatmasından ya da sonraki olaydan önce düşmesin.
// Kapı reddi (ilk parça kararı, muayene belgesi, önceki adım, birleşme) girişi düşürmez: kayıt noktasına dönülür, adım açık kalır.
async function kendiligindenBitir(db: Db, operatorId: number, emirId: number, isEmriId: number, sayimAni: string, kapsam: servis.ElleKayitKapsami): Promise<{ uyari: string | null; acikKaldi: string | null }> {
  if (await s.adimdaAcikCalismaVarMi(db, isEmriId)) return { uyari: null, acikKaldi: ELLE_BASKASI_ACIK };
  const son = await s.adiminSonAni(db, emirId, isEmriId);
  const an = son !== null && Date.parse(son) > Date.parse(sayimAni) ? son : sayimAni;
  elleEylemi(db, 'bitir');
  const geriAl = elleEngelNoktasi(db);
  const r = await kayitNoktasi(db, () => servis.kayitAniyla(db, an, () => servis.emirBitir(db, operatorId, emirId, undefined, null, undefined, isEmriId), kapsam));
  if (r.tamam) return { uyari: r.deger.uyari, acikKaldi: null };
  // Bitiş geri alındı: içinde geçilen engel (ilk parça) girişin listesinde kalmaz.
  geriAl();
  return { uyari: null, acikKaldi: r.hata.message };
}

// 4270: Üreten listesi (uretenAdaylariSec) yalnız seçimi daraltır; kaydı sunucu etkin kişi kuralıyla denetler (ELLE_OPERATOR).
async function uretenAdaylari(db: Db): Promise<{ id: number; ad: string }[]> {
  return uretenAdaylariSec((await kisiSecenekleri(db)).map((k) => ({ id: k.id, ad: k.ad })), await kisilerinRolIslemleri(db));
}

// Açık (planlı ya da başlamış) emirler açık liste kuralıyla (kişiye göre süzülmez; kapsam girişte denetlenir); girilebilir adımı olmayan emir listede yoktur.
// 4394 madde 1-2: emir adedi ve sipariş satırı (no, sıra, miktar; fiyat yok) emirle, giren/girilen adımla gelir. Sipariş yalnız siparişi
// okuyabilene (Kokpit sipariş bağı gibi; Risk k1); giren elle girişin aşım sınırıyla aynı hesaptır (adimaGiren, dal başında emirdenGiren; Risk k3).
export const elleSiparisOkurMu = (kullanici: Kullanici): boolean => islemVarMi(kullanici, 'siparisler.oku');

export async function elleHareketSecenekleri(db: Db, siparisOkur = false): Promise<ElleHareketSecenekleri> {
  const acikHam = (await adimliListe(db, false, null, false)).emirler.filter((e) => e.durum === 'planli' || e.durum === 'basladi');
  // 4282: üst kayda elle üretim girilmez; seçeneklerde yalnız partileri görünür.
  const ustKayitlar = new Set((await s.ustEmirlerBul(db, acikHam.map((e) => e.id))).filter((e) => e.ustKayit).map((e) => e.id));
  const acik = acikHam.filter((e) => !ustKayitlar.has(e.id));
  const adimlar = await s.isEmirleriGetir(db, acik.map((e) => e.id));
  // 4394 D3: fason ve dış kontrol adımı da listelenir (bitmemişse); satırda sayılmaz, işi gösterilir. Elle giriş komutu onlarda 409 kalır.
  const turu = (a: (typeof adimlar)[number]): 'uretim' | 'fason' | 'dis-kontrol' | null =>
    (elleAdimIhlali({ durum: a.durum, fason: fasonMu(a), istasyonId: a.istasyonId, muayene: bizdeMuayeneMi(a) }) === null ? 'uretim'
      : a.durum === 'tamam' ? null : fasonMu(a) ? 'fason' : a.kontrolDisi || bizdeMuayeneMi(a) ? 'dis-kontrol' : null);
  const gizli = await s.gizliAdimlar(db, acik.map((e) => e.id));
  const uygun = adimlar.filter((a) => turu(a) !== null && !gizli.has(a.id));
  const fasonlar = await fasonSayaclari(db, uygun.filter((a) => turu(a) === 'fason').map((a) => ({
    isEmriId: a.id, uretimEmriId: a.uretimEmriId, adet: acik.find((e) => e.id === a.uretimEmriId)!.adet,
  })));
  const fasonAdimlari = uygun.filter((a) => turu(a) === 'fason');
  const firmalar = await firmaOzetleri(db, fasonAdimlari.flatMap((a) => (a.fasonFirmaId === null ? [] : [a.fasonFirmaId])));
  // 4668 D1 (kart 4): sipariş no ve tedarikçi adı satırda gösterilir (fiyat yok); Üretim akışını kullanan satın almayı okumasa da görür.
  const siparisler = await fasonSiparisleri(db, fasonAdimlari.map((a) => a.id));
  const fasonFirmasi = (a: (typeof adimlar)[number]) => {
    if (turu(a) !== 'fason') return null;
    const sp = siparisler.get(a.id);
    return {
      id: a.fasonFirmaId, ad: a.fasonFirmaId === null ? null : (firmalar.get(a.fasonFirmaId)?.ad ?? null),
      siparis: sp === undefined ? null : { no: sp.siparisNo, firmaId: sp.firmaId, tedarikciAdi: sp.tedarikciAdi },
    };
  };
  const operatorler = await uretenAdaylari(db);
  const izinler = new Map<number, number[]>();
  for (const k of operatorler) izinler.set(k.id, await kisininIzinliIsMerkezleri(db, k.id));
  const istasyonMakineleri = new Map<number, { id: number; kod: string; ad: string }[]>();
  const istasyonOperatorleri = new Map<number, number[]>();
  for (const id of new Set(uygun.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])))) {
    istasyonMakineleri.set(id, (await istasyondakiMakineler(db, id)).map((m) => ({ id: m.id, kod: m.kod, ad: m.ad })));
    const isMerkeziId = (await istasyonGetir(db, id))?.isMerkeziId ?? null;
    istasyonOperatorleri.set(id, adimUretenleri(operatorler, isMerkeziId, (k, m) => isMerkeziIzinliMi(izinler.get(k) ?? null, m)));
  }
  const sayaclar = new Map((await s.adimSayaclariGetir(db, uygun.map((a) => a.id))).map((x) => [x.isEmriId, x]));
  const adetler = new Map<number, { giren: number; girilen: number }>();
  const emirAdedi = new Map(acik.map((e) => [e.id, e.adet]));
  const emrinAdimlari = grupla(adimlar, (a) => a.uretimEmriId);
  const girenOkumasi = topluGirenOkumasi(db, adimlar);
  for (const a of uygun) {
    const emrin = emrinAdimlari.get(a.uretimEmriId)!;
    const giren = (await adimaGiren(db, a.uretimEmriId, emrin, a, undefined, girenOkumasi))
      ?? await emirdenGiren(db, { id: a.uretimEmriId, adet: emirAdedi.get(a.uretimEmriId)! }, emrin, a, girenOkumasi);
    adetler.set(a.id, { giren, girilen: adimTuketimi(sayaclar.get(a.id)) });
  }
  const siparisli = siparisOkur
    ? await siparisSatiriOzetleri(db, acik.flatMap((e) => (e.siparisSatiriId == null ? [] : [e.siparisSatiriId])))
    : null;
  const emirler = acik.flatMap((e) => {
    const girilebilir = uygun.filter((a) => a.uretimEmriId === e.id).sort((a, b) => a.sira - b.sira).map((a) => ({
      id: a.id, opNo: a.opNo, ad: a.ad, makineId: a.makineId, makineler: a.istasyonId === null ? [] : (istasyonMakineleri.get(a.istasyonId) ?? []),
      operatorIdleri: (a.istasyonId === null ? undefined : istasyonOperatorleri.get(a.istasyonId)) ?? adimUretenleri(operatorler, null, () => true),
      ...adetler.get(a.id)!, tur: turu(a)!, ...(bizdeMuayeneMi(a) ? { muayene: true as const } : {}), fason: fasonlar.get(a.id) ?? null, fasonFirma: fasonFirmasi(a),
    }));
    const satir = siparisli === null || e.siparisSatiriId == null ? undefined : siparisli.get(e.siparisSatiriId);
    const siparis = satir === undefined ? null : { no: satir.siparisNo, satirNo: satir.sira, adet: satir.miktar };
    return girilebilir.length === 0 ? [] : [{ id: e.id, no: e.emirNo, parca: e.urun.ad, adet: e.adet, siparis, adimlar: girilebilir }];
  });
  const hurdaNedenleri = (await hurdaNedenleriniListele(db, { yalnizAktif: true })).map((n) => ({ id: n.id, ad: n.ad }));
  return { emirler, operatorler, hurdaNedenleri };
}

// E1b: satırdaki Düzelt. Düzeltilen sayım satırıdır; fark, satırın kişisi, istasyonu, makinesi ve refakat partisiyle düzeltme sayımı
// olarak yazılır (sayım silinmez). Bitmiş adımda kapanış adedi kalite kararı sonrası yolla (bitmisSaglamaEkle) güncellenir; stok olayı
// fark kadardır. Hurda nedeni değişirse eski nedenle eksi, yeni nedenle artı iki satır yazılır. Sonraki adım yeni girenden fazlasını
// işlemişse ya da adım toplamı eksiye inerse düzeltme geri alınır (yazıp denetler; işlem bütün olarak düşer).
async function duzeltmeBaglami(db: Db, kullanici: Kullanici, sayimId: number, kilit: boolean, telafi = false) {
  const sayim = await duzeltilecekSayim(db, sayimId);
  if (sayim === null) throw bulunamadi(DUZELT_SAYIM_YOK);
  if (kilit) await s.emirleriUstleriyleKilitle(db, [sayim.emirId]);
  const e = await s.ustEmirBul(db, sayim.emirId, kilit);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const kapanis = await s.kapanisBul(db, sayim.emirId);
  const kapanisKilitli = kapanis?.durum === 'tamam';
  // 5526: muayenede sayılan adet karardır; düzeltmesi kararı geri almaktır.
  const adim = sayim.isEmriId === null ? null : await s.isEmriBul(db, sayim.isEmriId);
  const engel = elleDuzeltmeIhlali(sayim, e, telafi) ?? (adim !== null && bizdeMuayeneMi(adim) ? DUZELT_MUAYENE : null) ?? (kapanisKilitli ? KAPANIS_KILITLI : null);
  const yetki = elleDuzeltmeYetkiIhlali(sayim.kaynak, islemVarMi(kullanici, 'uretim-emirleri.sayim-duzelt'));
  const son = await sayimSonDuzeltmesi(db, sayim.id);
  const etkin = son ?? { adet: sayim.adet, hurdaNedeniId: sayim.hurdaNedeniId };
  return { sayim, engel, yetki, etkin, kapanisKilitli: kapanisKilitli && engel === KAPANIS_KILITLI };
}

export async function elleDuzeltmeBilgisi(db: Db, kullanici: Kullanici, sayimId: number): Promise<ElleDuzeltmeBilgisi> {
  const { sayim, engel, yetki, etkin, kapanisKilitli } = await duzeltmeBaglami(db, kullanici, sayimId, false);
  const hurdaNedenleri = (await hurdaNedenleriniListele(db, { yalnizAktif: true })).map((n) => ({ id: n.id, ad: n.ad }));
  const giris = await sayiminGirisi(db, sayim.id);
  return {
    sayimId: sayim.id, emirId: sayim.emirId, tur: sayim.tur === 'hurda' ? 'hurda' : 'saglam', adet: etkin.adet, hurdaNedeniId: etkin.hurdaNedeniId,
    engel: engel ?? yetki, kapanisKilitli, hurdaNedenleri,
    kayit: {
      isEmriId: sayim.isEmriId, operatorId: sayim.kisiId, makineId: sayim.makineId,
      baslangic: giris?.baslangic ?? null, bitis: giris?.bitis ?? sayim.zaman,
    },
  };
}

// Adım başına sonraki adımların girenini aşan işlenmiş adet (aşmıyorsa 0); girensiz (ilk, bağımsız) adım yok sayılır.
export async function girenAsimlari(db: Db, emirId: number, hepsi: readonly IsEmriSatiri[]): Promise<Map<number, number>> {
  const sayac = new Map((await s.adimSayaclariGetir(db, hepsi.map((a) => a.id))).map((x) => [x.isEmriId, x]));
  const asim = new Map<number, number>();
  for (const a of hepsi) {
    const giren = await adimaGiren(db, emirId, hepsi, a);
    if (giren !== null) asim.set(a.id, Math.max(0, adimTuketimi(sayac.get(a.id)) - giren));
  }
  return asim;
}

export async function duzeltmeYaz(
  db: Db, sayim: Pick<DuzeltilecekSayim, 'emirId' | 'isEmriId' | 'istasyonId' | 'kisiId' | 'makineId' | 'refakatPartisiId'>, tur: 'saglam' | 'hurda', adet: number, hurdaNedeniId: number | null, an: string,
  { yalnizKendiLotu = false, kararBekliyor = false, telafi = false }: { yalnizKendiLotu?: boolean; kararBekliyor?: boolean; telafi?: boolean } = {},
): Promise<string | null> {
  const isEmriId = sayim.isEmriId;
  // Lotun sayımı terminaldeki kartının defterindedir: buradan düzeltilen adet hangi lottan olduğu bilinmeden adımdan düşerdi.
  if (isEmriId !== null) await kontrolLotuKapisi(db, isEmriId, null);
  const ayirmaId = tur === 'hurda' || kararBekliyor || adet < 0 ? null : await sayimiTutanAyirma(db, { isEmriId, makineId: sayim.makineId, an });
  const bekler = kararBekliyor || ayirmaId !== null;
  await s.sayimEkle(db, {
    // Terminaldeki gibi yalnız eksi fark düzeltme satırıdır (hurdada şema kuralı: düzeltme = eksi); artı fark olağan sayım gibi durur.
    emirId: sayim.emirId, kisiId: sayim.kisiId, istasyonId: sayim.istasyonId, tur: bekler ? 'karar_bekliyor' : tur, adet, hurdaNedeniId, duzeltme: adet < 0, an, ayirmaId,
    refakatPartisiId: sayim.refakatPartisiId, isEmriId, makineId: sayim.makineId, kaynak: telafi ? 'telafi' : 'elle',
  });
  const olay = { uretimEmriId: sayim.emirId, isEmriId, istasyonId: sayim.istasyonId, kisiId: sayim.kisiId, refakatPartisiId: sayim.refakatPartisiId };
  if (tur === 'hurda') return hurdaNedeniId === null ? null : hurdaSayimiBildir(db, { ...olay, hurdaNedeniId, fark: adet });
  if (!bekler) {
    // Bitmiş operasyonun kapanış adedi burada değişir: eksiye inerse veritabanı, adım toplamı denetiminden önce nedensiz reddederdi.
    const r = await kayitNoktasi(db, () => s.bitmisSaglamaEkle(db, sayim.emirId, isEmriId, adet));
    if (!r.tamam) throw r.kisit?.pgKodu === '23514' ? cakisma(DUZELT_EKSI) : r.hata;
  }
  // Düzeltilebilen sağlam satır kalite kararsız olağan sayımdır (karar ve hatalı parça satırı kapsam dışı): stokta serbest yazılmıştı.
  return saglamSayimiBildir(db, { ...olay, fark: adet, kaliteDurumu: bekler ? 'karar_bekliyor' : 'serbest', ...(yalnizKendiLotu ? { yalnizKendiLotu } : {}), ...(ayirmaId === null ? {} : { ayirmaId }) });
}

export async function elleDuzelt(db: Db, kullanici: Kullanici, id: number, g: ElleDuzeltmeGirdisi): Promise<{ hareketId: number; uyari: string | null }> {
  const b = await duzeltmeHazirla(db, kullanici, id, g.sayimId);
  if (g.notr === true && b.etkin.adet === 0) throw cakisma(DUZELT_NOTR_ZATEN);
  const once = await girenAsimlari(db, id, await s.isEmirleriGetir(db, [id]));
  // 4657: öncülün sağlamı fasona gidenin altına inmez (emir kilidi duzeltmeHazirla'da alındı).
  const r = await hurdaTabaniniKoru(db, id, () => fasonaGidenleKoru(db, id, () => duzeltmeUygula(db, kullanici, id, b, g)));
  await netDenetle(db, id, [b.isEmriId], once);
  return r;
}

type DuzeltmeHazirligi = Awaited<ReturnType<typeof duzeltmeBaglami>> & { isEmriId: number };

export async function duzeltmeHazirla(db: Db, kullanici: Kullanici, id: number, sayimId: number, telafi = false): Promise<DuzeltmeHazirligi> {
  const b = await duzeltmeBaglami(db, kullanici, sayimId, true, telafi);
  if (b.sayim.emirId !== id) throw bulunamadi(DUZELT_SAYIM_YOK);
  if (b.yetki !== null) throw yetkiYok(b.yetki);
  if (b.engel !== null) throw cakisma(b.engel);
  const isEmriId = b.sayim.isEmriId;
  if (isEmriId === null) throw cakisma(DUZELT_KAYNAKSIZ);
  await servis.kapsaminda(db, kullanici.id, b.sayim.istasyonId);
  return { ...b, isEmriId };
}

// Düzeltmenin sayım, stok olayı ve defter yazması; adım toplamı ve sonraki adım denetimi çağıranda (netDenetle), Kaydı düzelt'te iki yazmanın
// net sonucuyla.
export async function duzeltmeUygula(
  db: Db, kullanici: Kullanici, id: number, b: DuzeltmeHazirligi, g: Pick<ElleDuzeltmeGirdisi, 'adet' | 'hurdaNedeniId' | 'neden'>, secenek: { yalnizKendiLotu?: boolean; telafi?: boolean } = {},
): Promise<{ hareketId: number; uyari: string | null }> {
  const { sayim, etkin, isEmriId } = b;
  const tur = sayim.tur === 'hurda' ? 'hurda' : 'saglam';
  if (g.adet > etkin.adet) await kararBeklerkenDenetle(db, id, isEmriId, 'say', g.adet - etkin.adet);
  const yeniNeden = tur === 'hurda' && g.adet > 0 ? (g.hurdaNedeniId ?? etkin.hurdaNedeniId) : null;
  if (tur === 'hurda' && g.adet > 0 && yeniNeden === null) throw dogrulama(ELLE_HURDA_NEDENI, 'hurdaNedeniId');
  if (yeniNeden !== null && yeniNeden !== etkin.hurdaNedeniId) {
    const n = hurdaNedeniIhlali(await hurdaNedeniGetir(db, yeniNeden));
    if (n !== null) throw dogrulama(n, 'hurdaNedeniId');
  }
  const nedenDegisti = tur === 'hurda' && g.adet > 0 && etkin.adet > 0 && yeniNeden !== etkin.hurdaNedeniId;
  if (g.adet === etkin.adet && !nedenDegisti) throw dogrulama(DUZELT_DEGISIKLIK_YOK, 'adet');
  const an = await s.anAl(db);
  const uyarilar: (string | null)[] = [];
  await lotSiniriniDenetle(db, { uretimEmriId: id, isEmriId, lotId: sayim.refakatPartisiId, tur, fark: g.adet - etkin.adet });
  if (nedenDegisti) {
    // Ters yazılan, satırın etkin nedenidir (son düzeltmeninki); yenisi verilen nedenle.
    uyarilar.push(await duzeltmeYaz(db, sayim, 'hurda', -etkin.adet, etkin.hurdaNedeniId, an, secenek));
    uyarilar.push(await duzeltmeYaz(db, sayim, 'hurda', g.adet, yeniNeden, an, secenek));
  } else {
    uyarilar.push(await duzeltmeYaz(db, sayim, tur, g.adet - etkin.adet, tur === 'hurda' ? (yeniNeden ?? etkin.hurdaNedeniId) : null, an, secenek));
  }
  // Nedeni değişen hurda önce ters yazılır; ara hâline değil sonucuna bakılır.
  if (tur === 'hurda' && g.adet < etkin.adet) await vazgecisiHurdayaCek(db, kullanici.id, id);
  const hareketId = await hareketEkle(db, {
    uretimEmriId: id, isEmriId, tur: 'duzeltme', baslangic: null, bitis: null,
    saglamAdet: tur === 'saglam' ? g.adet : 0, hurdaAdet: tur === 'hurda' ? g.adet : 0, hurdaNedeniId: yeniNeden,
    operatorId: sayim.kisiId, makineId: sayim.makineId, neden: g.neden, duzeltilenId: null, duzeltilenSayimId: sayim.id, girenId: kullanici.id,
  });
  const dolu = uyarilar.filter((u): u is string => u !== null);
  return { hareketId, uyari: dolu.length === 0 ? null : dolu.join(' ') };
}

// Adımın toplamı eksiye inmez; sonraki adım yeni girenden fazlasını işlemişse düzeltme geri alınır (yazıp denetler; işlem bütün olarak düşer).
export async function netDenetle(db: Db, id: number, isEmriIdleri: readonly number[], once: ReadonlyMap<number, number>): Promise<void> {
  if ((await s.adimSayaclariGetir(db, isEmriIdleri)).some((t) => t.saglam < 0 || t.hurda < 0)) throw cakisma(DUZELT_EKSI);
  const asim = sonrakiAsimIhlali(once, await girenAsimlari(db, id, await s.isEmirleriGetir(db, [id])));
  if (asim !== null) throw cakisma(asim);
}

// 4401 D2: Kaydı düzelt. Önce doğru giriş (bugünkü elle giriş kuralları; aynı adımda eski sayım düşülmüş toplamla), sonra eski sayımın
// nötrü (madde 1 yolu); adım toplamı ve sonraki adım iki yazmanın net sonucuyla denetlenir (Risk k1). Biri reddedilirse işlem bütün olarak
// düşer. Eski giriş bütünüyle nötrlenirse makine kullanımı sıfır süreye çekilir: süre ikinci kez sayılmaz, yer doğru aralığa açılır (k2).
export async function elleYenidenYaz(db: Db, kullanici: Kullanici, id: number, g: ElleYenidenYazGirdisi): Promise<{ hareketId: number; uyari: string | null }> {
  const b = await duzeltmeHazirla(db, kullanici, id, g.sayimId);
  if (b.etkin.adet === 0) throw cakisma(DUZELT_NOTR_ZATEN);
  const tur = b.sayim.tur === 'hurda' ? 'hurda' : 'saglam';
  if ((tur === 'saglam' ? g.yeni.hurda : g.yeni.saglam) > 0) throw dogrulama(YENIDEN_YAZ_TUR, tur === 'saglam' ? 'hurda' : 'saglam');
  const once = await girenAsimlari(db, id, await s.isEmirleriGetir(db, [id]));
  // Eski girişin kullanımı: giriş bütünüyle nötrlenecekse sıfır süreye çekilir (yer doğru aralığa açılır); öteki sayımı etkin kalıyorsa
  // kullanım kalır, yeni girişin aralık denetimi onu yok sayar ve yeni kullanım yazmaz (süre iki kez sayılmaz).
  const giris = await sayiminGirisi(db, b.sayim.id);
  let haric: number[] = [];
  if (giris !== null && giris.baslangic !== null && giris.bitis !== null) {
    const k = (await s.girisKullanimlari(db, b.sayim.emirId, b.isEmriId, b.sayim.kisiId, giris.baslangic, giris.bitis)).map((x) => x.id);
    let canli = false;
    for (const x of giris.sayimlar) {
      if (x === b.sayim.id) continue;
      if (((await sayimSonDuzeltmesi(db, x))?.adet ?? (await duzeltilecekSayim(db, x))?.adet ?? 0) !== 0) canli = true;
    }
    if (canli) haric = k; else await s.kullanimlariSifirla(db, k, kullanici.id);
  }
  const { uretimEmriId, ...yeni } = g.yeni;
  const { r, notr } = await hurdaTabaniniKoru(db, id, () => fasonaGidenleKoru(db, id, async () => {
    const r = await servis.elleHaricKullanimlarla(db, haric, () => elleHareketGir(db, kullanici, uretimEmriId, yeni, { isEmriId: b.isEmriId, adet: b.etkin.adet }));
    return { r, notr: await duzeltmeUygula(db, kullanici, id, b, { adet: 0, hurdaNedeniId: null, neden: g.neden }) };
  }));
  await netDenetle(db, id, [b.isEmriId], once);
  const uyarilar = [r.uyari, notr.uyari, haric.length === 0 ? null : YENIDEN_YAZ_SURE_ESKIDE].filter((u): u is string => u !== null);
  return { hareketId: r.hareketId, uyari: uyarilar.length === 0 ? null : uyarilar.join(' ') };
}
