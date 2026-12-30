import { KONTROL_DISI_TIPI_ILETISI, fasonKontrolDuzelt, kontrolTipiMi } from '#paylasilan/fason-kontrol.ts';
import { MUAYENE_TIPI_DEGIL, MUAYENE_YERI_UYUMSUZ, muayeneTanimiBos } from '#paylasilan/kaynakta-muayene.ts';
import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { UygulamaHatasi, bulunamadi, cakisma, dogrulama, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { YururlukUyarisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { AdimEkipmaniGovdesi, FarkCevabi, KaydetGovdesiCikti, KomutCevabi, RevizyonAyrintisi, KopyaIstegiCevabi } from '#paylasilan/sozlesme/rota.ts';
import { AZAMI_REVIZYON_NOTU } from '#paylasilan/sozlesme/rota.ts';
import { operasyonluAktifKartlar } from '../../malzemeler/disari.ts';
import { aletTurleri } from '../../kalibrasyon/disari.ts';
import { TASLAK_AC, adimYeriDenetle, type AdimYeri, ciktiDenetle, type CiktiHatasi, type CiktiKarti, kaynakAnahtari, ilkAdimiDuzenle, dalDenetle, hazirlikBol, girdiOlabilirMi, onayaHazirlikHatalari, topluHataIletisi, hazirlikCeliskisi, revizyonFarki, revizyonHarfi, rotasizMamuller, sayiyaCevir, taslakDenetle, disKontrolOnculIhlali, dortGozEngeli, taslakSureleri, gelmeyenSartnameNotu, OP_ARALIGI } from '../kurallar.ts';
import type { FarkAdimi } from '../kurallar.ts';
import { yururlukFarki, type YururlukFarki } from '../yururluk-kurallari.ts';
import * as s from '../sorgular.ts';
import { bekleyenEmirlereUygula } from './bekleyen-emir.ts';
import { onayBekliyorBildir, onaySonucuBildir } from './onay-bildirimi.ts';
import type { AdimKaynagi, RevizyonSatiri } from '../sorgular.ts';
import {
  ROTA_VAR, TASLAK_ACIK, type TaslakKaynagi, adimlariKur, adimlariYaz, baskaUruneAdimlar, cevap, donguDenetle, gorunumBaglami, icerigiYenile, icerikYazimlari, revizyonKimlikleri,
  kaynakBaglami, kaynakOzetiAl, komutIcinAl, secilmisMi, olcumleriBosalt, operasyonTipleri, revizyonuAl, rotaKurulabilirUrun, rotaliTurMu, sartnameOnayDenetimi,
  kopyaSartnameleri, sartnameBaglami, sartnameleriAktar, taslagiAc, turu, urunOzetleri, yururlukteSurum,
} from './ortak.ts';

function farkAdimlari(ayrinti: RevizyonAyrintisi['adimlar'], kimlikler: ReadonlyMap<number, number>): FarkAdimi[] {
  return ayrinti.map((a) => ({
    opNo: a.opNo, ...(kimlikler.has(a.opNo) ? { kimlik: kimlikler.get(a.opNo) } : {}), sira: a.sira, ad: a.ad, operasyonTipi: a.operasyonTipi.ad, kaynak: a.kaynak === null ? null : a.kaynak.id === null ? 'Fason, firma seçilmedi' : (a.kaynak.kod ?? a.kaynak.ad),
    ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk, islemSuresiDk: a.islemSuresiDk, degisimSuresiDk: a.degisimSuresiDk,
    terminGun: a.terminGun, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, firePayiYuzde: a.firePayiYuzde, cevrimdeParca: a.cevrimdeParca, beklemeDk: a.beklemeDk,
    bilesenler: a.bilesenler.map((b) => ({ ad: b.malzeme.stokKodu ?? b.malzeme.ad, miktar: b.miktar })),
  }));
}

// Revizyon, kendi rotasının yürürlükteki revizyonuyla karşılaştırılır; rotada henüz yürürlükte revizyon yoksa ürünün Standart
// rotasınınkiyle. Yürürlükteki revizyonun kendisi için fark yoktur.
export async function fark(db: Db, id: number): Promise<FarkCevabi> {
  const r = revizyonuAl(await s.revizyonOku(db, id));
  const yururlukte = await s.rotadaYururluktekiRevizyonId(db, r.rotaId) ?? await s.yururluktekiRevizyonId(db, r.malzemeId);
  if (yururlukte === null || yururlukte === id) return { karsilastirilan: null, farklar: [] };
  const eskiR = revizyonuAl(await s.revizyonOku(db, yururlukte));
  const adimlar = async (rid: number) => adimlariKur(await gorunumBaglami(db, r.malzemeId, await s.icerikOku(db, rid)));
  return {
    karsilastirilan: { id: eskiR.id, harf: eskiR.harf },
    farklar: revizyonFarki(
      farkAdimlari(await adimlar(yururlukte), await revizyonKimlikleri(db, yururlukte)), farkAdimlari(await adimlar(id), await revizyonKimlikleri(db, id)),
    ),
  };
}

/* ---------------- onaya hazırlık ---------------- */

async function onayDenetimi(db: Db, r: RevizyonSatiri): Promise<void> {
  const icerik = await s.icerikOku(db, r.id);
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, t]));
  const kb = await kaynakBaglami(db);
  // Firmasız fason adım (2682 a) onaya gider: firma emre kopyada aranır, burada atanmamış kaynak gibi sayılır.
  const aktifMi = async (k: AdimKaynagi) => (secilmisMi(k) ? (await kaynakOzetiAl(db, kb, k)).aktif : null);
  const hazirlik = [];
  for (const a of icerik.adimlar) {
    const adaylarAktif: boolean[] = [];
    const adaylar = icerik.adaylar.filter((y) => y.adimId === a.id);
    for (const x of adaylar) adaylarAktif.push((await kaynakOzetiAl(db, kb, x.kaynak)).aktif);
    hazirlik.push({
      a,
      kaynakAktif: a.kaynak === null ? null : await aktifMi(a.kaynak),
      adaylarAktif,
      adaySureleri: adaylar.map((x) => ({ ayarSuresiDk: sayiyaCevir(x.ayarSuresiDk), birimSureDk: sayiyaCevir(x.birimSureDk) })),
    });
  }
  const hatalar = onayaHazirlikHatalari(hazirlik.map(({ a, kaynakAktif, adaylarAktif, adaySureleri }) => ({
    opNo: a.opNo,
    operasyonTipiAktif: tipler.get(a.operasyonTipiId)?.aktif === true,
    kaynakAktif,
    adaylarAktif,
    adaySureleri,
    fason: a.kaynak?.tur === 'fason',
    kontrolDisi: a.kontrolDisi,
    ...(tipler.get(a.operasyonTipiId)?.kaynaktaMuayene === true ? { muayene: a.muayene, istasyonsuz: a.kaynak === null } : {}),
    makineKullanimi: a.makineKullanimi,
    ayarSuresiDk: sayiyaCevir(a.ayarSuresiDk),
    birimSureDk: sayiyaCevir(a.birimSureDk),
    terminGun: a.terminGun,
    bagimlilik: a.bagimlilik,
    girenSayisi: icerik.bilesenler.filter((b) => b.adimId === a.id).length,
    dal: a.dal,
    birlesen: a.birlesen,
    ayar: a.ayar,
    ayarDk: sayiyaCevir(a.ayarDk),
  })));
  // Şartname ve döngü denetimi kendi iletisiyle durur; onların sorunu da öteki sorunlarla birlikte bildirilir (ROT-4).
  const topla = async (denetim: () => Promise<void>) => {
    try { await denetim(); } catch (e) {
      if (e instanceof UygulamaHatasi && e.kod === 'GECERSIZ') hatalar.push(e.message);
      else throw e;
    }
  };
  await topla(() => sartnameOnayDenetimi(db, r.id, icerik));
  const kartlar = await urunOzetleri(db, [...icerik.bilesenler.map((b) => b.malzemeId), ...icerik.yanUrunler.map((y) => y.malzemeId)]);
  for (const [, k] of kartlar) {
    if (k.onayDurumu !== 'aktif') hatalar.push(`${k.stokKodu ?? k.ad} kartı kullanımda değil.`);
  }
  for (const b of new Set(icerik.bilesenler.map((x) => x.malzemeId))) {
    const k = kartlar.get(b);
    if (k && !girdiOlabilirMi(k.tur)) hatalar.push(`${k.stokKodu ?? k.ad}: ticari mal ve hizmet reçetede girdi olmaz.`);
  }
  const bilesenler = [...new Set(icerik.bilesenler.map((b) => b.malzemeId))];
  const mamuller = bilesenler.filter((b) => rotaliTurMu(kartlar.get(b)?.tur ?? ''));
  const rotali = new Set((await s.yururluktekiBilesenler(db, mamuller)).map((x) => x.urunId));
  const eksik = rotasizMamuller(mamuller, rotali);
  if (eksik.length > 0) {
    hatalar.push(`Bileşen mamul ya da yarımamulün yürürlükte rotası yok: ${eksik.map((e) => kartlar.get(e)?.stokKodu ?? kartlar.get(e)?.ad ?? String(e)).join(', ')}`);
  }
  await topla(() => donguDenetle(db, r.malzemeId, bilesenler));
  // 3320 a: çıktı kuralları onayda yeniden denetlenir (kart bu arada pasife alınmış ya da rotası açılmış olabilir).
  const ciktiHatasi = await ciktilariDenetle(db, r.malzemeId, icerik.adimlar.map((a) => ({
    ciktiMalzemeId: a.ciktiMalzemeId, bilesenler: icerik.bilesenler.filter((b) => b.adimId === a.id),
  })), () => true);
  if (ciktiHatasi) hatalar.push(ciktiHatasi.ileti);
  // 3320 a (K6): başka rotada ara adım çıktısı olan kartın kendi rotası onaylanmaz; parçanın iki üretim kaynağı olmaz.
  const kullananlar = await s.ciktiOlarakKullananlar(db, r.malzemeId);
  if (kullananlar.length > 0) {
    const urunler = await urunOzetleri(db, [...new Set(kullananlar.map((x) => x.urunId))]);
    const yer = kullananlar.map((x) => `${urunler.get(x.urunId)?.stokKodu ?? String(x.urunId)} Rev ${x.harf} OP ${String(x.opNo)}`).join(', ');
    hatalar.push(`Bu kart başka rotada ara adımın çıktısı (${yer}). Önce orada çıktıyı kaldırın, kartı giren olarak ekleyin.`);
  }
  const ileti = topluHataIletisi(hatalar);
  if (ileti !== null) throw gecersiz(ileti);
}

export function taslakAc(db: Db, kullanici: Kullanici, urunId: number, kaynak: TaslakKaynagi, rotaId: number | null = null): Promise<KomutCevabi> {
  return taslagiAc(db, kullanici.id, urunId, kaynak, rotaId);
}

// Kart onaylanınca ilk rota kendiliğinden taslak açılır (#688): Malzemeler Rota'yı çağıramaz (Rota onu ithal eder, döngü yasak),
// bu yüzden Rota'nın işi kartları tarar. Rotası (herhangi bir revizyonu) olan kart atlanır: taslak bir kez açılır, silinse de
// yeniden açılmaz. Taslağı açan, kartı onaya gönderen (yoksa açan) kişidir (soru 520 2 b). Bir kartın reddi ötekileri durdurmaz; ret günlüğe yazılır.
// Reçete ve Rota açılırken de koşar (POST /rota/karttan-taslaklar): kart yeni onaylandıysa tarama beklenmeden rota taslağı görünür.
// Kopya isteği olan kart (#500) karttan önce, isteğin kaynağından açılır; açanı isteği bırakandır. İstek açılınca da açılamayınca da
// silinir: açılamayan istek her taramada yeniden denenmez, kartın operasyonları varsa ilk taslak onlardan açılır.
export async function karttanTaslaklar(db: Db, gunluk: Gunluk): Promise<{ acilan: number }> {
  const rotali = new Set(await s.rotasiOlanMalzemeler(db));
  let acilan = 0;
  const istekler = await s.kopyaIstekleri(db);
  const hedefler = await urunOzetleri(db, istekler.map((i) => i.hedefId));
  for (const i of istekler) {
    if (!rotali.has(i.hedefId) && hedefler.get(i.hedefId)?.onayDurumu !== 'aktif') continue;
    if (!rotali.has(i.hedefId)) {
      const sonuc = await kayitNoktasi(db, () => taslagiAc(db, i.isteyenKisiId, i.hedefId, { tur: 'urun', urunId: i.kaynakId }));
      if (sonuc.tamam) {
        acilan += 1;
        rotali.add(i.hedefId);
      } else gunluk.uyar(`Rota: kart ${i.hedefId} için ${i.kaynakId} ürününden kopya açılamadı: ${sonuc.hata.message}`);
    }
    await s.kopyaIstegiSil(db, i.hedefId);
  }
  for (const k of await operasyonluAktifKartlar(db)) {
    if (rotali.has(k.no)) continue;
    // 3320 a (K6): ara adım çıktısı olan karta kendiliğinden rota açılmaz.
    if ((await s.ciktiOlarakKullananlar(db, k.no)).length > 0) continue;
    const sonuc = await kayitNoktasi(db, () => taslagiAc(db, k.kisiId, k.no, { tur: 'kart' }));
    if (sonuc.tamam) acilan += 1;
    else gunluk.uyar(`Rota: kart ${k.no} için taslak açılamadı: ${sonuc.hata.message}`);
  }
  return { acilan };
}

// Ara adım çıktısı (3320 a): kartlar ve kendi rotası olanlar okunur, kural kurallar.ts ciktiDenetle'dedir.
async function ciktilariDenetle(
  db: Db, urunId: number, adimlar: readonly { ciktiMalzemeId: number | null; bilesenler: readonly { malzemeId: number }[] }[], yeniSecim: (i: number) => boolean,
): Promise<CiktiHatasi | null> {
  const idler = [...new Set(adimlar.flatMap((a) => (a.ciktiMalzemeId === null ? [] : [a.ciktiMalzemeId])))];
  if (idler.length === 0) return null;
  const ozetler = await urunOzetleri(db, idler);
  const rotali = await s.iptalsizRotasiOlanlar(db, idler);
  const kartlar = new Map<number, CiktiKarti>([...ozetler].map(([k, o]) => [k, { tur: o.tur, aktif: o.onayDurumu === 'aktif', ad: o.stokKodu ?? o.ad, rotali: rotali.has(k) }]));
  return ciktiDenetle(adimlar, { urunId, kartlar, yeniSecim });
}

export async function kaydet(db: Db, kullanici: Kullanici, id: number, govde: KaydetGovdesiCikti): Promise<KomutCevabi> {
  const { r } = await komutIcinAl(db, kullanici, id, 'kaydet', govde.surum);
  const mevcut = await s.icerikOku(db, id);
  // Hazırlık bölümü (1310 a): toplam sunucuda hesaplanır; bölümü göndermeyen ekran kayıtlı bölümü bozmaz.
  const eskiBolum = new Map(mevcut.adimlar.map((m) => [m.opNo, {
    hazirlikDk: sayiyaCevir(m.hazirlikDk), ayar: m.ayar, ayarDk: sayiyaCevir(m.ayarDk), toplam: sayiyaCevir(m.ayarSuresiDk),
  }]));
  for (const [i, a] of govde.adimlar.entries()) {
    const celiski = hazirlikCeliskisi(a);
    if (celiski) throw dogrulama(`${a.opNo === null ? 'Yeni adım' : `OP ${a.opNo}`}: ${celiski}`, `adimlar.${i}.ayarSuresiDk`);
  }
  // 4298: kontrol dış adımı seçimini göndermeyen (alanı bilmeyen) ekran adımın kayıtlı seçimini korur; yeni adımda kapalı.
  const eskiKontrolDisi = new Map(mevcut.adimlar.map((m) => [m.opNo, m.kontrolDisi]));
  // 4360: fason türünü göndermeyen ekran da kayıtlı seçimi korur.
  const eskiFasonTuru = new Map(mevcut.adimlar.map((m) => [m.opNo, m.fasonTuru]));
  // 4477: dönüş kontrolünü ve beklemesini göndermeyen ekran kayıtlı seçimi korur; "yalnız adet ve hasar"da bekleme yoktur.
  const eskiDonus = new Map(mevcut.adimlar.map((m) => [m.opNo, { donusKontrolu: m.donusKontrolu, kontrolBeklemeGun: m.kontrolBeklemeGun }]));
  const bolumlu = govde.adimlar.map((a) => {
    const { toplam, ...bolum } = hazirlikBol(a, (a.opNo === null ? undefined : eskiBolum.get(a.opNo)) ?? null);
    const kontrolDisi = a.kontrolDisi ?? (a.opNo === null ? undefined : eskiKontrolDisi.get(a.opNo)) ?? false;
    const fasonTuru = a.fasonTuru === undefined ? (a.opNo === null ? null : eskiFasonTuru.get(a.opNo) ?? null) : a.fasonTuru;
    const eski = a.opNo === null ? undefined : eskiDonus.get(a.opNo);
    // 5526: muayene tanımını göndermeyen ekran kayıtlı tanımı korur; adım dışa ya da içe çevrildiyse eski yeri düşer, yeniden seçilir.
    const kayitliMuayene = (a.opNo === null ? null : mevcut.adimlar.find((m) => m.opNo === a.opNo)?.muayene) ?? null;
    const yerUyar = kayitliMuayene?.yer === 'firmada' ? kontrolDisi : !kontrolDisi && a.kaynak?.tur !== 'fason';
    const muayene = a.muayene !== undefined ? a.muayene : kayitliMuayene === null || yerUyar ? kayitliMuayene : { ...kayitliMuayene, yer: null };
    const donusKontrolu = a.donusKontrolu === undefined ? eski?.donusKontrolu ?? null : a.donusKontrolu;
    const bekleme = a.kontrolBeklemeGun === undefined ? eski?.kontrolBeklemeGun ?? null : a.kontrolBeklemeGun;
    return { ...a, ...bolum, ayarSuresiDk: toplam, kontrolDisi, muayene: muayeneTanimiBos(muayene) ? null : muayene, fasonTuru, donusKontrolu, kontrolBeklemeGun: donusKontrolu === 'adet_hasar' ? null : bekleme };
  });
  const ayrilmis = taslakSureleri(bolumlu.map((a) => ({
    ...a, terminGun: a.terminGun ?? null, islemSuresiDk: a.islemSuresiDk ?? null, degisimSuresiDk: a.degisimSuresiDk ?? null,
    adaylar: a.adaylar.map((x) => ({ ...x, islemSuresiDk: x.islemSuresiDk ?? null, degisimSuresiDk: x.degisimSuresiDk ?? null })),
  })));
  if ('hata' in ayrilmis) throw dogrulama(ayrilmis.hata.ileti, ayrilmis.hata.alan);
  const adimlar = ilkAdimiDuzenle(ayrilmis.adimlar);
  const hata = taslakDenetle(adimlar, { urunId: r.malzemeId, taslaktakiOpNolari: mevcut.adimlar.map((a) => a.opNo) })
    ?? disKontrolOnculIhlali(adimlar.map((a) => {
      const eski = a.opNo === null ? undefined : mevcut.adimlar.find((m) => m.opNo === a.opNo);
      return { ...a, dal: a.dal === undefined ? eski?.dal ?? null : a.dal, birlesen: a.birlesen ?? eski?.birlesen ?? [] };
    }));
  if (hata) throw dogrulama(hata.ileti, hata.alan);
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, t]));
  const eskiKartlar = new Set([...mevcut.bilesenler.map((b) => b.malzemeId), ...mevcut.yanUrunler.map((y) => y.malzemeId), ...(mevcut.ekipman ?? []).flatMap((x) => (x.malzemeId === null ? [] : [x.malzemeId]))]);
  const yeniKartlar = adimlar.flatMap((a) => [
    ...[...a.bilesenler, ...a.yanUrunler].map((b) => b.malzemeId), ...(a.ekipman ?? []).flatMap((x) => (x.tur !== 'olcu_aleti' ? [x.malzemeId] : [])),
  ]).filter((m) => !eskiKartlar.has(m));
  const kartlar = await urunOzetleri(db, yeniKartlar);
  for (const [i, a] of adimlar.entries()) {
    const tip = tipler.get(a.operasyonTipiId);
    if (!tip) throw dogrulama('Operasyon tipi bulunamadı.', `adimlar.${i}.operasyonTipiId`);
    const eski = mevcut.adimlar.find((m) => m.opNo === a.opNo);
    // Pasif tip yeni adımda seçilemez; var olan adımda kalır.
    if (!tip.aktif && (!eski || eski.operasyonTipiId !== a.operasyonTipiId)) {
      throw dogrulama('Bu operasyon tipi kullanıma kapalı.', `adimlar.${i}.operasyonTipiId`);
    }
    const muayeneTipi = tip.kaynaktaMuayene === true;
    if (a.kontrolDisi && !kontrolTipiMi(tip) && !(muayeneTipi && a.muayene?.yer === 'firmada')) throw dogrulama(KONTROL_DISI_TIPI_ILETISI, `adimlar.${i}.kontrolDisi`);
    if (a.muayene == null) continue;
    if (!muayeneTipi) {
      // Tipi değişen adımda kayıtlı tanım düşer; ekranın açıkça gönderdiği reddedilir.
      if (!muayeneTanimiBos(govde.adimlar[i]?.muayene)) throw dogrulama(MUAYENE_TIPI_DEGIL, `adimlar.${i}.muayene`);
      a.muayene = null;
    } else if (a.muayene.yer !== null && (a.muayene.yer === 'firmada' ? !a.kontrolDisi : a.kontrolDisi || a.kaynak?.tur === 'fason')) {
      throw dogrulama(MUAYENE_YERI_UYUMSUZ, `adimlar.${i}.muayene`);
    }
  }
  // Yeni seçilen makine, kişi ya da fason firma var ve kullanımda olmalı; var olan adımdaki kaynak pasifleşse de taslakta kalır
  // (onayda denetlenir).
  const kb = await kaynakBaglami(db);
  const eskiKaynaklar = new Set([...mevcut.adimlar.flatMap((a) => (a.kaynak ? [kaynakAnahtari(a.kaynak)] : [])), ...mevcut.adaylar.map((x) => kaynakAnahtari(x.kaynak))]);
  for (const [i, a] of adimlar.entries()) {
    for (const k of [...(a.kaynak ? [a.kaynak] : []), ...a.adaylar.map((x) => x.kaynak)]) {
      if (eskiKaynaklar.has(kaynakAnahtari(k)) || !secilmisMi(k)) continue;
      const o = await kaynakOzetiAl(db, kb, k);
      if (!o.aktif) {
        throw dogrulama(
          o.tur === 'fason' ? `${o.ad}: fason firma bulunamadı, kullanımda değil ya da fason işaretli değil.` : `${o.ad}: makine ya da kişi bulunamadı ya da kullanımda değil.`,
          `adimlar.${i}.kaynak`,
        );
      }
    }
  }
  for (const m of yeniKartlar) {
    const k = kartlar.get(m);
    if (!k) throw dogrulama('Malzeme kartı bulunamadı.', 'adimlar');
    if (k.onayDurumu !== 'aktif') throw dogrulama(`${k.stokKodu ?? k.ad} kartı kullanımda değil.`, 'adimlar');
  }
  // Ölçü aleti (2893-4 a) yeni seçimde kullanımdaki alet türü olmalı; var olan satırdaki tür kapansa da taslakta kalır.
  const eskiTurler = new Set((mevcut.ekipman ?? []).flatMap((x) => (x.aletTuruId === null ? [] : [x.aletTuruId])));
  const yeniTurler = adimlar.flatMap((a) => (a.ekipman ?? []).flatMap((x) => (x.tur === 'olcu_aleti' && !eskiTurler.has(x.aletTuruId) ? [x.aletTuruId] : [])));
  if (yeniTurler.length > 0) {
    const acik = new Set((await aletTurleri(db)).map((t) => t.id));
    const i = adimlar.findIndex((a) => (a.ekipman ?? []).some((x) => x.tur === 'olcu_aleti' && yeniTurler.includes(x.aletTuruId) && !acik.has(x.aletTuruId)));
    if (i >= 0) throw dogrulama('Ölçü aleti türü bulunamadı ya da kullanımda değil.', `adimlar.${i}.ekipman`);
  }
  for (const [i, a] of adimlar.entries()) {
    for (const b of a.bilesenler) {
      const k = kartlar.get(b.malzemeId);
      if (k && !girdiOlabilirMi(k.tur)) throw dogrulama(`${k.stokKodu ?? k.ad}: ticari mal ve hizmet reçetede girdi olmaz.`, `adimlar.${i}.bilesenler`);
    }
  }
  // Seçimi göndermeyen (alanı bilmeyen) ekran adımın kayıtlı seçimini silmesin; yeni adım "her kurulumda" başlar.
  const eskiSecim = new Map(mevcut.adimlar.map((m) => [m.opNo, m.ilkParca]));
  const eskiKontrol = new Map(mevcut.adimlar.map((m) => [m.opNo, m]));
  const secimli = adimlar.map((a, n) => {
    // 3708: kontrol seçimini göndermeyen ekran kayıtlı seçimi korur; fason olmayan adımda ve sonraki adım fason değilken kontrolsüzde GKK'ya döner.
    const eski = a.opNo === null ? undefined : eskiKontrol.get(a.opNo);
    const istenen = a.kontrolTuru ?? eski?.kontrolTuru ?? 'gkk';
    const fasonMu = (x: { kaynak: { tur: string } | null } | undefined): boolean => x?.kaynak?.tur === 'fason';
    const duzeltilmis = fasonMu(a) ? fasonKontrolDuzelt(istenen, fasonMu(adimlar[n + 1])).kontrol : 'gkk';
    const saat = duzeltilmis === 'kaynakta' ? (a.muayeneSuresiSaat === undefined ? (eski?.muayeneSuresiSaat ?? null) : a.muayeneSuresiSaat) : null;
    return { ...a, ilkParca: a.ilkParca ?? (a.opNo === null ? undefined : eskiSecim.get(a.opNo)) ?? ('yok' as const), kontrolTuru: duzeltilmis, muayeneSuresiSaat: saat };
  });
  // Dalı göndermeyen (alanı bilmeyen) ekran da kayıtlı dal ve birleştirmeyi silmesin (1248 a).
  const eskiDal = new Map(mevcut.adimlar.map((m) => [m.opNo, m]));
  const dalli = secimli.map((a) => {
    const eski = a.opNo === null ? undefined : eskiDal.get(a.opNo);
    const dal = a.dal === undefined ? eski?.dal ?? null : a.dal;
    // Çarpan yalnız dal adımında anlamlıdır; 1 boş yazılır (1257 a).
    // Alanı göndermeyen kayıt çarpanı korur; dalı kaldırılan adımda korunan çarpan düşer (ana hat bir mamul içindir).
    const carpan = a.adetCarpani === undefined ? (dal === null ? null : eski?.adetCarpani ?? null) : a.adetCarpani;
    // Ekipmanı göndermeyen (alanı bilmeyen) ekran da adımın kayıtlı listesini silmesin (2893-4 a).
    const ekipman = a.ekipman?.map((x) => (x.tur !== 'olcu_aleti'
      ? { tur: x.tur, malzemeId: x.malzemeId, aletTuruId: null, aciklama: x.aciklama, adet: x.adet, asama: x.asama }
      : { tur: x.tur, malzemeId: null, aletTuruId: x.aletTuruId, aciklama: x.aciklama, adet: 1, asama: 'ayar_isleme' as const }))
      ?? (eski === undefined ? [] : (mevcut.ekipman ?? []).filter((x) => x.adimId === eski.id).map(({ tur, malzemeId, aletTuruId, aciklama, adet, asama }) => ({ tur, malzemeId, aletTuruId, aciklama, adet, asama })));
    // Çıktıyı göndermeyen (alanı bilmeyen) ekran adımın kayıtlı çıktı kartını silmesin (3320 a).
    const ciktiMalzemeId = a.ciktiMalzemeId === undefined ? eski?.ciktiMalzemeId ?? null : a.ciktiMalzemeId;
    // Çevrimde parçayı göndermeyen (alanı bilmeyen) ekran kayıtlı değeri korur; yeni adım 1 başlar (3814 a).
    const cevrimdeParca = a.cevrimdeParca ?? eski?.cevrimdeParca ?? 1;
    // Yeri göndermeyen (alanı bilmeyen) ekran kayıtlı yeri korur (4248 R).
    const girisKonumId = a.girisKonumId === undefined ? eski?.girisKonumId ?? null : a.girisKonumId;
    const cikisKonumId = a.cikisKonumId === undefined ? eski?.cikisKonumId ?? null : a.cikisKonumId;
    // Beklemeyi göndermeyen (alanı bilmeyen) ekran kayıtlı beklemeyi korur; açık null siler (4366 a).
    const beklemeDk = a.beklemeDk === undefined ? eski?.beklemeDk ?? null : a.beklemeDk;
    return { ...a, dal, birlesen: a.birlesen ?? eski?.birlesen ?? [], adetCarpani: carpan === 1 ? null : carpan, ekipman, ciktiMalzemeId, cevrimdeParca, girisKonumId, cikisKonumId, beklemeDk };
  });
  const carpanHatasi = dalli.findIndex((a) => a.dal === null && a.adetCarpani !== null);
  if (carpanHatasi >= 0) throw dogrulama('Adet çarpanı yalnız dal adımında girilir; ana hat bir mamul içindir.', `adimlar.${carpanHatasi}.adetCarpani`);
  const dalHatasi = dalDenetle(dalli);
  if (dalHatasi) throw dogrulama(dalHatasi.ileti, dalHatasi.alan);
  const eskiCikti = new Map(mevcut.adimlar.map((m) => [m.opNo, m.ciktiMalzemeId]));
  const ciktiHatasi = await ciktilariDenetle(db, r.malzemeId, dalli, (i) => {
    const a = dalli[i];
    return a === undefined || a.opNo === null || eskiCikti.get(a.opNo) !== a.ciktiMalzemeId;
  });
  if (ciktiHatasi) throw dogrulama(ciktiHatasi.ileti, ciktiHatasi.alan);
  const eskiYer = new Map(mevcut.adimlar.map((m) => [m.opNo, m]));
  const yeniYer = (i: number, alan: 'girisKonumId' | 'cikisKonumId'): boolean => {
    const a = dalli[i];
    return a === undefined || a.opNo === null || eskiYer.get(a.opNo)?.[alan] !== a[alan];
  };
  const yerIdleri = [...new Set(dalli.flatMap((a, i) => [
    ...(a.girisKonumId !== null && yeniYer(i, 'girisKonumId') ? [a.girisKonumId] : []),
    ...(a.cikisKonumId !== null && yeniYer(i, 'cikisKonumId') ? [a.cikisKonumId] : []),
  ]))];
  if (yerIdleri.length > 0) {
    // Stok rotanın üst katıdır; okuyucuyu kablolama.ts verir. Kayıtsızsa yeni yer seçilemez.
    if (konumOkuyucusu === null) throw dogrulama('Yer denetlenemedi.', 'adimlar');
    const yerHatasi = adimYeriDenetle(dalli, { yerler: await konumOkuyucusu(db, yerIdleri), yeniSecim: yeniYer });
    if (yerHatasi) throw dogrulama(yerHatasi.ileti, yerHatasi.alan);
  }
  await icerigiYenile(db, id, r.malzemeId, dalli);
  const kopya = await sartnameleriAktar(db, id, govde.adimlar.flatMap((a, i) => (a.opNo === null && a.sartnameKaynagi && a.sartnameKaynagi.revizyonId !== id ? [{ ...a.sartnameKaynagi, hedefOpNo: (i + 1) * OP_ARALIGI }] : [])));
  const not = gelmeyenSartnameNotu(govde.aciklama === '' ? null : govde.aciklama, kopya?.gelmeyen ?? [], AZAMI_REVIZYON_NOTU);
  return { ...cevap(id, 'taslak', await s.kaydetYaz(db, id, not, kullanici.id)), ...(kopya === null ? {} : { sartnameKopyasi: kopya }) };
}

// Adımın ekipman listesi (2893-4 a): şartname listesi gibi OP numarasıyla, yalnız taslakta, bütün olarak yazılır. Yeni seçilen aparat kartı
// kullanımda, ölçü aleti türü açık olmalı; listede kalan eski satır kapansa da taslakta kalır (onayda sorulmaz, yalnız uyarır).
export async function adimEkipmaniKaydet(db: Db, kullanici: Kullanici, id: number, g: AdimEkipmaniGovdesi): Promise<KomutCevabi> {
  await komutIcinAl(db, kullanici, id, 'kaydet', g.surum);
  const icerik = await s.icerikOku(db, id);
  const adim = icerik.adimlar.find((a) => a.opNo === g.opNo);
  if (!adim) throw dogrulama('Adım bu revizyonda yok.', 'opNo');
  const eski = (icerik.ekipman ?? []).filter((x) => x.adimId === adim.id);
  const eskiKart = new Set(eski.flatMap((x) => (x.malzemeId === null ? [] : [x.malzemeId])));
  const eskiTur = new Set(eski.flatMap((x) => (x.aletTuruId === null ? [] : [x.aletTuruId])));
  const kartlar = await urunOzetleri(db, g.ekipman.flatMap((x) => (x.tur !== 'olcu_aleti' && !eskiKart.has(x.malzemeId) ? [x.malzemeId] : [])));
  const turler = g.ekipman.some((x) => x.tur === 'olcu_aleti' && !eskiTur.has(x.aletTuruId)) ? new Set((await aletTurleri(db)).map((t) => t.id)) : new Set<number>();
  const gorulen = new Set<string>();
  for (const [i, x] of g.ekipman.entries()) {
    const anahtar = x.tur === 'olcu_aleti' ? `o:${x.aletTuruId}` : `${x.tur === 'takim' ? 't' : 'a'}:${x.malzemeId}`;
    if (gorulen.has(anahtar)) throw dogrulama('Aynı aparat, takım ya da ölçü aleti türü adıma iki kez eklenmez.', `ekipman.${i}`);
    gorulen.add(anahtar);
    if (x.tur !== 'olcu_aleti' && !eskiKart.has(x.malzemeId)) {
      const k = kartlar.get(x.malzemeId);
      if (!k) throw dogrulama(x.tur === 'takim' ? 'Takım kartı bulunamadı.' : 'Aparat kartı bulunamadı.', `ekipman.${i}.malzemeId`);
      if (k.onayDurumu !== 'aktif') throw dogrulama(`${k.stokKodu ?? k.ad} kartı kullanımda değil.`, `ekipman.${i}.malzemeId`);
    }
    if (x.tur === 'olcu_aleti' && !eskiTur.has(x.aletTuruId) && !turler.has(x.aletTuruId)) {
      throw dogrulama('Ölçü aleti türü bulunamadı ya da kullanımda değil.', `ekipman.${i}.aletTuruId`);
    }
  }
  await s.adimEkipmaniniYaz(db, adim.id, g.ekipman.map((x) => (x.tur !== 'olcu_aleti'
    ? { tur: x.tur, malzemeId: x.malzemeId, aletTuruId: null, aciklama: x.aciklama, adet: x.adet, asama: x.asama }
    : { tur: x.tur, malzemeId: null, aletTuruId: x.aletTuruId, aciklama: x.aciklama, adet: 1, asama: 'ayar_isleme' as const })));
  return cevap(id, 'taslak', await s.duzenlemeYaz(db, id, kullanici.id));
}

export async function onayaGonder(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<KomutCevabi> {
  const { r } = await komutIcinAl(db, kullanici, id, 'onaya-gonder', surum);
  await onayDenetimi(db, r);
  const yeniSurum = await s.gonderYaz(db, id, kullanici.id);
  await onayBekliyorBildir(db, r, kullanici.id);
  return cevap(id, 'onay_bekliyor', yeniSurum);
}

export async function geriGonder(db: Db, kullanici: Kullanici, id: number, surum: number, neden: string): Promise<KomutCevabi> {
  const { r } = await komutIcinAl(db, kullanici, id, 'geri-gonder', surum);
  const yeniSurum = await s.geriGonderYaz(db, id, neden);
  await onaySonucuBildir(db, r, 'geri-gonderildi', kullanici.id);
  return cevap(id, 'taslak', yeniSurum);
}

export async function onayla(
  db: Db, kullanici: Kullanici, id: number, surum: number, yururlugeAl: boolean, emirsizOnay = false,
): Promise<KomutCevabi & { yururlukEngeli?: YururlukUyarisi }> {
  const { r, dortGozAcik } = await komutIcinAl(db, kullanici, id, 'onayla', surum);
  // Gönderildikten sonra bileşen kartı ya da alt ürün rotası değişmiş olabilir: onayda yeniden denetlenir.
  await onayDenetimi(db, r);
  // Dört gözsüz yalnız, ayar açık olsaydı engellenecek onaydır; başkasının onayı ayar kapalıyken de dört gözlüdür.
  const dortGozsuz = !dortGozAcik && dortGozEngeli({ kisiId: kullanici.id, gonderenKisiId: r.gonderenKisiId, duzenleyenKisiIdleri: r.duzenleyenKisiIdleri, dortGozAcik: true });
  const yeniSurum = await s.onaylaYaz(db, id, kullanici.id, dortGozsuz);
  await onaySonucuBildir(db, r, 'onaylandi', kullanici.id);
  if (!yururlugeAl) return cevap(id, 'onayli', yeniSurum);
  // Onay ile yürürlük ayrı işlerdir (4952): değişiklik emri isteyen revizyonun onayı yazılır, yürürlük durur ve cevap nedenini söyler.
  const engel = await emirKapisi(db, kullanici, r, { emirsizOnay, dursa: 'don' });
  if (engel !== null) return { ...cevap(id, 'onayli', yeniSurum), yururlukEngeli: engel };
  return yururlugeGir(db, kullanici, r);
}

export async function yururlugeAl(db: Db, kullanici: Kullanici, id: number, surum: number, emirsizOnay = false): Promise<KomutCevabi> {
  const { r } = await komutIcinAl(db, kullanici, id, 'yururluge-al', surum);
  await onayDenetimi(db, r);
  await emirKapisi(db, kullanici, r, { emirsizOnay, dursa: 'hata' });
  return yururlugeGir(db, kullanici, r);
}

// 4248 R: adımın giriş ve çıkış yeri stok konumudur; stok rotanın üst katı olduğundan okuyucuyu kablolama.ts verir.
export type RotaKonumOkuyucusu = (db: Db, konumIdler: number[]) => Promise<ReadonlyMap<number, AdimYeri>>;
let konumOkuyucusu: RotaKonumOkuyucusu | null = null;
export function konumOkuyucusuKaydet(k: RotaKonumOkuyucusu): () => void {
  const onceki = konumOkuyucusu;
  konumOkuyucusu = k;
  return () => { konumOkuyucusu = onceki; };
}

// 3908: Değişiklik Yönetimi'nin ECO kapısı; o modül rotayı ithal ettiği için bağı kablolama.ts kurar. Kayıtsızsa kapı yoktur (testler).
// Kapı ayara göre geçirir, sorar ya da durdurur (4952). Değişenler yalnız gerekince hesaplanır; engel cevapta istemciye olduğu gibi gider.
export interface RotaEcoKapisiGirdisi {
  tur: 'rota'; malzemeler: readonly { malzemeId: number; ilk: boolean }[]; revizyonId: number; yerineGecilenId: number | null;
  eskiEtiket: string | null; etiket: string; geriDonus: boolean; kisiId: number; emirsizOnay: boolean; dursa: 'hata' | 'don'; degisenler: () => Promise<YururlukFarki>;
}
export type RotaEcoKapisi = (db: Db, g: RotaEcoKapisiGirdisi) => Promise<YururlukUyarisi | null>;
let ecoKapisi: RotaEcoKapisi | null = null;
export function ecoKapisiKaydet(k: RotaEcoKapisi): () => void {
  const onceki = ecoKapisi;
  ecoKapisi = k;
  return () => { ecoKapisi = onceki; };
}

// ECO öğesi yalnız Standart rotayı bağlar; öbür rotalar kapıdan geçmez. Karşılaştırılan, taslağın açıldığı değil o an yürürlükteki revizyondur.
async function emirKapisi(db: Db, kullanici: Kullanici, r: RevizyonSatiri, g: { emirsizOnay: boolean; dursa: 'hata' | 'don' }): Promise<YururlukUyarisi | null> {
  if (ecoKapisi === null || r.rotaId !== (await s.standartRotaId(db, r.malzemeId))) return null;
  const oncekiId = await s.rotadaYururluktekiRevizyonId(db, r.rotaId);
  const onceki = oncekiId === null ? null : revizyonuAl(await s.revizyonOku(db, oncekiId));
  return ecoKapisi(db, {
    ...g, tur: 'rota', malzemeler: [{ malzemeId: r.malzemeId, ilk: onceki === null }], revizyonId: r.id, yerineGecilenId: oncekiId,
    eskiEtiket: onceki?.harf ?? null, etiket: r.harf, geriDonus: r.yururlugeAlma !== null, kisiId: kullanici.id,
    degisenler: () => yururlukFarkiOku(db, r.malzemeId, oncekiId, r.id),
  });
}

async function yururlukFarkiOku(db: Db, malzemeId: number, eskiId: number | null, yeniId: number): Promise<YururlukFarki> {
  const icerikler = await s.iceriklerOku(db, eskiId === null ? [yeniId] : [eskiId, yeniId]);
  const baglar = await s.adimSartnameleri(db, eskiId === null ? [yeniId] : [eskiId, yeniId]);
  const icerigi = (id: number | null) => ({
    icerik: (id === null ? undefined : icerikler.get(id)) ?? { adimlar: [], adaylar: [], bilesenler: [], yanUrunler: [] }, sartnameler: baglar.filter((x) => x.revizyonId === id),
  });
  const [eski, yeni] = [icerigi(eskiId), icerigi(yeniId)];
  const gorunum = [await gorunumBaglami(db, malzemeId, eski.icerik), await gorunumBaglami(db, malzemeId, yeni.icerik)];
  const ilkDolu = <T>(oku: (b: (typeof gorunum)[number]) => T | null | undefined): T | null => gorunum.map(oku).find((x) => x !== null && x !== undefined) ?? null;
  const konumlar = [...new Set([...eski.icerik.adimlar, ...yeni.icerik.adimlar].flatMap((a) => [a.girisKonumId, a.cikisKonumId]).filter((x) => x !== null))];
  const yerler = konumOkuyucusu === null || konumlar.length === 0 ? null : await konumOkuyucusu(db, konumlar);
  const sartnameler = await sartnameBaglami(db, baglar.map((x) => x.sartnameId));
  return yururlukFarki(eski, yeni, {
    kaynak: (k) => ilkDolu((b) => { const o = b.kaynaklar.get(`${k.tur}:${k.id}`); return o === undefined ? null : o.kod ?? o.ad; }),
    tip: (id) => ilkDolu((b) => b.tipler.get(id)?.ad),
    malzeme: (id) => ilkDolu((b) => { const u = b.urunler.get(id); return u === undefined ? null : u.stokKodu ?? u.ad; }),
    konum: (id) => yerler?.get(id)?.kod ?? null,
    aletTuru: (id) => ilkDolu((b) => b.aletTurleri.get(id)),
    sartname: (id) => { const x = sartnameler.ozet.get(id); return x === undefined ? null : `${x.kod} ${x.ad}`; },
    sartnameAlanlari: (id) => yururlukteSurum(sartnameler, id)?.parametreler ?? [],
  });
}

// Yürürlük rota başınadır: aynı ürünün öteki rotalarının yürürlükteki revizyonu değişmez (3247 a).
async function yururlugeGir(db: Db, kullanici: Kullanici, r: RevizyonSatiri): Promise<KomutCevabi> {
  const onceki = await s.rotadaYururluktekiRevizyonId(db, r.rotaId);
  await s.yururluktekiniOnayliYap(db, r.rotaId);
  const surum = await s.yururlugeAlYaz(db, r.id, kullanici.id);
  await olcumleriBosalt(db, kullanici.id, r.malzemeId, onceki, r.id);
  await bekleyenEmirlereUygula(db, kullanici, r.malzemeId);
  return cevap(r.id, 'yururlukte', surum);
}

export async function iptal(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<KomutCevabi> {
  await komutIcinAl(db, kullanici, id, 'iptal', surum);
  return cevap(id, 'iptal', await s.iptalYaz(db, id, kullanici.id));
}

// Revizyon başka (ya da aynı) mamule taslak olarak kopyalanır. Aynı üründe adımlar operasyonlarını korur, başka üründe yeni operasyondur;
// numaralar iki durumda da sıradan verilir (3252 b).
export async function kopyala(db: Db, kullanici: Kullanici, id: number, hedefUrunId: number): Promise<KomutCevabi> {
  // Uç düzenleme eylemini ister; kopya yeni taslak açtığı için taslak açma eylemi de gerekir (3165 a).
  if (!islemVarMi(kullanici, TASLAK_AC)) throw yetkiYok();
  const { r } = await komutIcinAl(db, kullanici, id, 'kopyala', null);
  const hedef = await rotaKurulabilirUrun(db, hedefUrunId);
  // Aynı üründe kopya kaynağın rotasında, başka üründe hedefin Standart rotasında açılır.
  const hedefRota = hedefUrunId === r.malzemeId ? r.rotaId : await s.standartRotaId(db, hedefUrunId);
  if (await s.rotadaAcikRevizyonVarMi(db, hedefRota)) throw cakisma(TASLAK_ACIK);
  const harf = revizyonHarfi(await s.rotaHarfleri(db, hedefRota));
  if (harf === null) throw gecersiz('Bu ürünün revizyon harfleri tükendi.');
  const adimlar = hedefUrunId === r.malzemeId ? icerikYazimlari(await s.icerikOku(db, id)) : await baskaUruneAdimlar(db, id, hedefUrunId);
  const yeni = await s.revizyonEkle(db, { malzemeId: hedefUrunId, malzemeTuru: turu(hedef), harf, acanKisiId: kullanici.id, kaynakRevizyonId: id, rotaId: hedefRota });
  await adimlariYaz(db, yeni, hedefUrunId, adimlar, hedefUrunId === r.malzemeId ? await revizyonKimlikleri(db, id) : new Map());
  if (hedefUrunId !== r.malzemeId) return { ...cevap(yeni, 'taslak', 1), ...await kopyaSartnameleri(db, id, yeni) };
  await s.adimSartnameleriniKopyala(db, id, yeni);
  return cevap(yeni, 'taslak', 1);
}

// Yeni kartta "reçete ve rotayı şu üründen al" (#500). Kart yazan da rota yazan da ister; kopya her zaman taslaktır, ilerletmek
// rota.revizyon-yaz ve rota.onaya-gonder, yürürlüğe almak rota.onayla ister. Kart kullanımdaysa taslak hemen açılır; değilse istek bekler, kart kullanıma girince
// karttanTaslaklar açar. Aynı karta yeni istek öncekinin yerine geçer.
export async function kopyaIste(db: Db, kullanici: Kullanici, hedefUrunId: number, kaynakUrunId: number): Promise<KopyaIstegiCevabi> {
  if (hedefUrunId === kaynakUrunId) throw dogrulama('Kaynak ürün kartın kendisi olamaz.', 'kaynakUrunId');
  const ozetler = await urunOzetleri(db, [hedefUrunId, kaynakUrunId]);
  const hedef = ozetler.get(hedefUrunId);
  if (!hedef) throw bulunamadi('Malzeme kartı bulunamadı.');
  if (!rotaliTurMu(hedef.tur)) throw gecersiz('Rota yalnız mamul ya da yarımamul kartına kurulur.');
  if (hedef.onayDurumu === 'pasif') throw gecersiz('Kart kullanımda değil.');
  const kaynak = ozetler.get(kaynakUrunId);
  if (!kaynak) throw dogrulama('Kaynak ürün bulunamadı.', 'kaynakUrunId');
  if (kaynak.onayDurumu !== 'aktif' || (await s.yururluktekiRevizyonId(db, kaynakUrunId)) === null) {
    throw dogrulama('Kaynak ürün kullanımda ve yürürlükte rotalı olmalı.', 'kaynakUrunId');
  }
  if ((await s.harfler(db, hedefUrunId)).length > 0) throw cakisma(ROTA_VAR);
  if (hedef.onayDurumu !== 'aktif') {
    await s.kopyaIstegiYaz(db, hedefUrunId, kaynakUrunId, kullanici.id);
    return { durum: 'bekliyor', revizyon: null };
  }
  const revizyon = await taslagiAc(db, kullanici.id, hedefUrunId, { tur: 'urun', urunId: kaynakUrunId });
  await s.kopyaIstegiSil(db, hedefUrunId);
  return { durum: 'acildi', revizyon };
}
