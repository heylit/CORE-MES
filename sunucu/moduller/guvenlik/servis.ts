import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import { bellekteSirala, sayfaliListe } from '#cekirdek/liste.ts';
import type { SiralamaIstegi } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { agAraliklariniCoz } from '#paylasilan/ag-araligi.ts';
import type { AgAraligi } from '#paylasilan/ag-araligi.ts';
import type { IkinciMenuSayaclari } from '#paylasilan/sayfa-tanimi.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import type {
  Alarm, AlarmGorunumu, Engel, EngelGorunumu, AlarmKapatGovdesi, AlarmOnaylaGovdesi, AyarDenetimiCevabi, GirisListeCevabi, KilitAcCevabi, KilitListeCevabi, KorumaCevabi, KurallarCevabi,
  OturumlarCevabi, OzetCevabi, RetListeCevabi, RetNedeni, SunucuDurumuCevabi,
} from '#paylasilan/sozlesme/guvenlik.ts';
import { SINYALLER, basvuruKodu } from '#paylasilan/sozlesme/guvenlik.ts';
import { pgVeriDiziniOku } from '#cekirdek/ayar.ts';
import { GUNLUK_SAKLAMA_GUN, sonHatalariOku, surecGunlukDurumu, type GunlukDurumu, type HataSatiri } from '#cekirdek/gunluk-dosyasi.ts';
import { httpsDurumuOku, izlenenSertifikaOku } from '#cekirdek/https-durumu.ts';
import { surecGuvenlikAlarmiYaz, surecOlayDurumu, type OlayDurumu } from '#cekirdek/olay-gunlugu.ts';
import { retOlaylariniBosalt } from '#cekirdek/red-kaydi.ts';
import { cihazEngelleriniKur, cihazEngeliniKaldir, kisiEngelleriniKur, kisiEngeliniKaldir } from '#cekirdek/cihaz-engeli.ts';
import { istekSiniriAsimlariniBosalt, istekSiniriDurdurmasiniKaldir, istekSiniriniKur } from '#cekirdek/istek-siniri.ts';
import { mesaiDisiGirisleriniBosalt, mesaiDisiGirisleriniGeriKoy, mesaiDisiniKur, type MesaiDisiGirisi } from '#cekirdek/mesai-disi.ts';
import { okumaHacimleri, okumaHacminiKur } from '#cekirdek/okuma-hacmi.ts';
import { mesaiPenceresiniCoz, rolKodlariniCoz } from '#paylasilan/mesai-penceresi.ts';
import { TOPLU_SILME, type TopluIslemAsimi, topluIslemAsimlariniBosalt, topluIslemAsimlariniGeriKoy, topluIslemDurdurmasiniKaldir, topluIslemEngelleriniKur, topluIslemiKur } from '#cekirdek/toplu-islem.ts';
import type { GuncellemeKanali } from '#paylasilan/sozlesme/ayarlar.ts';
import { ayarOku } from '#cekirdek/ayar.ts';
import { calisanPaketiOku, guncellemeKanaliDurumu, modulAyariDegistir, sistemAyariOku, yedekOrtaminiKur, type CalisanPaketBilgisi } from '../ayarlar/disari.ts';
import { yaziciBaglantisiAcikMi } from '../etiket-merkezi/disari.ts';
import { logoBaglantisiAcikMi } from '../logo/disari.ts';
import { smartesBaglantisiAcikMi } from '../smartes/disari.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { degisiklikAkisi, denetimDurumu } from '../denetim/disari.ts';
import { kisiAdlari, kisiSecenekleri, kisilerinIslemleri, rolSecenekleri, rollerdekiKisiler } from '../kisiler/disari.ts';
import {
  acikOturumlar, acikOturumlariSay, etkinHesapKilidiSay, kayitliCihazDenetcisi, etkinHesapKilitleri, girisDenemeleriListesi, girisDenemeleriniOzetle, hesapKilidiniKaldir,
  oturumuKapat, saatlikGirisDenemeleri, sonHesapKilitleri,
} from '../oturum/disari.ts';
import {
  ADRES_TARAMASI, KAPANAN_ALARM_PENCERESI_SN, RED_SAKLAMA_GUN, SAYILAN_RET_NEDENLERI, YETKI_REDDI_SERISI, adresTaramasiBulgulari, alarmDuyuruMetni, alarmDuyurusu,
  yetkiReddiBulgulari, type Bulgu,
  DURMA_ESIGI_DK, HATALI_SERI, denetimMaddesi, diskMaddesi, gunlukMaddesi, httpsMaddesi, imzaMaddesi, olayGunluguMaddesi, sertifikaMaddesi,
  sunucuSertifikaMaddesi, yedekMaddesi, type HttpsBilgisi,
  calisanSurumDenetimi, disBaglantiDenetimi, httpsDenetimi, geceYedegiDenetimi, geriYuklemeDenetimi, guncellemeAnahtariDenetimi, ortamDenetimi, yedekAnahtariDenetimi,
  yedekDiskiDenetimi, HESAP_KILIDI, SAKLAMA_GUN, SINYAL_TANIMLARI, TARAMA_ARALIGI_SN, VPN_MUAF_SINYALLER, YAYILAN_DENEME,
  COK_OTURUM, alarmGuncellemesi, cokOturumBulgulari, cokOturumKosulu, hataliSeriBulgulari, hedefliHesapBulgulari, hesapKilidiBulgulari, kapatilabilirMi, kaynakAnahtari,
  onaylanabilirMi, taramaDurduMu, vpnDisindakiler, yayilanDenemeBulgulari, yeniOlayliBulgular,
  CIHAZ_ENGEL_KURALLARI, CIHAZ_ENGEL_KURAL_ADLARI, ENGEL_BASLIKLARI, cihazEngelAdaylari, cihazMuafMi, engelDuyuruMetni, engelKaynakAnahtari, engelKipiCoz,
  UZUN_PENCERELER, YETKI_REDDI_ENGELI, YETKI_REDDI_ENGEL_BASLIGI, kisiEngelAdaylari, kisiEngelDuyuruMetni, kisiEngelKaynakAnahtari, uzunPencereBulgulari, type KisiRetOzeti,
  otomatikEngelMaddesi, SUREKLI_MUAF_ADRESLER, YETKI_DEGISIMI, YETKI_TABLOLARI, yetkiDegisimiBulgulari, type YetkiDegisikligi, type CihazEngelKuralAdi, ISTEK_SINIRI_AYARI, ISTEK_SINIRI_BASLIGI, istekSiniriDuyuruMetni,
  TOPLU_ISLEM_AYARI, TOPLU_ISLEM_BASLIGI, MESAI_DISI_AYARI, MESAI_DISI_KAYIT_SN, mesaiDisiSatirlari, muafRolIdleri, topluIslemDuyuruMetni, topluIslemBulgulari, okumaHacmiBulgulari, OKUMA_HACMI,
} from './kurallar.ts';
import type { EngelKipi, MesaiDisiAyari, MesaiDisiCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import { acikSorunSayisi, bakimSayisi, denemeUyarisi, diskDurumu, diskOku, surecYedegi, testSayisi, yedekUyarisi, type DiskOlcusu, type YedekBilgisi } from '../saglik/disari.ts';
import * as s from './sorgular.ts';

// Olay günlüğü yazıcısı testte değiştirilir; süreçte kurulmamışsa (Windows dışı) yazılmaz.
let olayaYaz: (metin: string) => void = surecGuvenlikAlarmiYaz;
export function olayYazicisiniKur(yazici: (metin: string) => void): () => void {
  const onceki = olayaYaz;
  olayaYaz = yazici;
  return () => { olayaYaz = onceki; };
}

export interface TaramaSonucu { yeniAlarm: number; guncellenenAlarm: number; yeniEngel: number; silinen: number }

// Ayar yazılırken doğrulanır; okunan değer bu yüzden çözülür. Boş ayar muafiyet yok demektir.
async function vpnAraliklari(db: Db): Promise<{ metin: string[]; araliklar: AgAraligi[] }> {
  const deger = await sistemAyariOku(db, 'guvenlik.vpn-adres-araligi');
  return { metin: deger.split(/[\s,]+/).filter((o) => o !== ''), araliklar: agAraliklariniCoz(deger).araliklar };
}

// Ayar boş ya da okunamaz değilse ayardaki eşik; tanım varsayılanı 4'tür (GUV-6 a).
async function cokOturumEsigi(db: Db): Promise<number> {
  return (await sistemAyariOku(db, 'guvenlik.cok-oturum-esigi')) ?? COK_OTURUM.esik;
}

// Değişiklik defteri denetim modülünündür; akış dışa açılımıyla okunur. Sınır akışın en çoğudur: daha çok değişiklikte sayı
// eksik kalır ama alarm yine açılır (VARSAYIM: bir günde 500'den çok yetki değişikliği olağan değildir).
async function yetkiDegisiklikleri(db: Db, simdi: string): Promise<YetkiDegisikligi[]> {
  const baslangic = new Date(Date.parse(simdi) - YETKI_DEGISIMI.pencereSn * 1000).toISOString();
  return (await degisiklikAkisi(db, { tablolar: YETKI_TABLOLARI, baslangic, sinir: 500 }))
    .map((d) => ({ kisiId: d.kisiId, tablo: d.tablo, anahtar: d.anahtar, zaman: d.zaman }));
}

// Tek tarama turu (zamanlayıcı her dakika çağırır). Kilit alınamazsa hiçbir şey yazmadan null döner (G-15).
export async function taramaYap(db: Db): Promise<TaramaSonucu | null> {
  if (!(await s.taramaKilidiAl(db))) return null;
  const simdi = await s.veritabaniSaati(db);
  const kisa = await girisDenemeleriniOzetle(db, { sonSn: HATALI_SERI.pencereSn });
  const vpn = (await vpnAraliklari(db)).araliklar;
  const uzun = vpnDisindakiler(await girisDenemeleriniOzetle(db, { sonSn: YAYILAN_DENEME.pencereSn }), vpn);
  await reddedilenleriYaz(db);
  const kisaRet = await s.kisiRetOzetleri(db, YETKI_REDDI_SERISI.pencereSn, SAYILAN_RET_NEDENLERI);
  const yetkiReddiKipi = engelKipiCoz(await sistemAyariOku(db, YETKI_REDDI_ENGELI.ayar));
  const uzunRet = await uzunPencereOzetleri(db, yetkiReddiKipi);
  const yetkiReddi = yetkiReddiBulgulari(kisaRet);
  // Kural 5: kip ve son yönetici çekirdeğe bir kez verilir; tampondaki aşımlar hem alarma hem engel defterine gider.
  const topluKip = engelKipiCoz(await sistemAyariOku(db, TOPLU_ISLEM_AYARI));
  topluIslemiKur(topluKip, topluKip === 'engelle' ? await sonYonetici(db) : null);
  const topluAsimlar = topluIslemAsimlariniBosalt();
  await mesaiDisiniHazirla(db);
  const mesaiGirisleri = mesaiDisiGirisleriniBosalt();
  // Boşaltılan aşım bu turda hem alarma hem engel defterine gider; tur düşerse (transaction geri alınır) tampona geri döner,
  // yoksa engelle kipinde bellekte durdurulan kişinin engel satırı ve kodu kaybolurdu.
  try {
    const bulgular = [
      ...yetkiReddi,
      ...uzunPencereBulgulari(yetkiReddi, uzunRet),
      ...adresTaramasiBulgulari(await s.cihazTaramaOzetleri(db, ADRES_TARAMASI.pencereSn)),
      ...hataliSeriBulgulari(kisa),
      ...yayilanDenemeBulgulari(uzun),
      ...hedefliHesapBulgulari(uzun),
      ...cokOturumBulgulari(await acikOturumlariSay(db), simdi, await cokOturumEsigi(db)),
      ...hesapKilidiBulgulari(
        await sonHesapKilitleri(db, { sonSn: HESAP_KILIDI.pencereSn }),
        await s.kapanmisKilitAlarmlari(db, HESAP_KILIDI.pencereSn),
      ),
      ...yetkiDegisimiBulgulari(await yetkiDegisiklikleri(db, simdi)),
      ...topluIslemBulgulari(topluAsimlar, simdi),
      ...(await okumaHacmiOzeti(db, topluKip, simdi)),
    ];
    const acik = new Map((await s.kapanmamisAlarmlar(db)).map((a) => [kaynakAnahtari(a), a]));
    const acilabilir = new Set(yeniOlayliBulgular(bulgular, await s.kapanmisAlarmlar(db, KAPANAN_ALARM_PENCERESI_SN)));
    let yeniAlarm = 0;
    let guncellenenAlarm = 0;
    for (const b of bulgular) {
      const mevcut = acik.get(kaynakAnahtari(b));
      if (mevcut === undefined) {
        if (!acilabilir.has(b)) continue;
        const id = await s.alarmAc(db, b);
        if (id === null) continue;
        yeniAlarm += 1;
        await alarmiDuyur(db, id, b);
        continue;
      }
      const guncelleme = alarmGuncellemesi(mevcut, b);
      if (guncelleme !== null && (await s.alarmSayaclariniYaz(db, mevcut.id, guncelleme))) guncellenenAlarm += 1;
    }
    if (yeniAlarm > 0) await s.taramaDefterineYaz(db, yeniAlarm, guncellenenAlarm);
    const yeniEngel = (await cihazEngelleriniYaz(db, bulgular, vpn)) + (await istekSiniriAsimlariniYaz(db)) + (await topluIslemAsimlariniYaz(db, topluAsimlar)) + (await mesaiDisiGirisleriniYaz(db, mesaiGirisleri))
      + (await kisiEngelleriniYaz(db, yetkiReddiKipi, { kisa: kisaRet, uzun: uzunRet }));
    await cihazEngelListesiniYenile(db);
    await s.taramaDurumunuYaz(db);
    const silinen = (await s.eskileriSil(db, SAKLAMA_GUN)) + (await s.eskiRetleriSil(db, RED_SAKLAMA_GUN)) + (await s.eskiEngelleriSil(db, SAKLAMA_GUN));
    return { yeniAlarm, guncellenenAlarm, yeniEngel, silinen };
  } catch (hata) {
    topluIslemAsimlariniGeriKoy(topluAsimlar);
    mesaiDisiGirisleriniGeriKoy(mesaiGirisleri);
    throw hata;
  }
}

// Çekirdeğin tamponundaki reddedilen istekler tabloya geçer. Kişisi silinmiş olamaz (kişi silinmez, pasifleşir); tampon boşaltılınca
// olay ondan çıkar, transaction geri alınırsa o turun olayları kaybolur (VARSAYIM: tur seyrek düşer, kayıp en çok bir dakikalıktır).
async function reddedilenleriYaz(db: Db): Promise<void> {
  const { olaylar } = retOlaylariniBosalt();
  await s.retOlaylariniYaz(db, olaylar);
}

// 1365 a ve 4119 kural 7: yöneticilere bildirim; kritikte Windows olay günlüğü. Otomatik engel ayrı yazılır (cihazEngelleriniYaz).
async function alarmiDuyur(db: Db, id: number, b: Bulgu): Promise<void> {
  const duyuru = alarmDuyurusu(b);
  if (duyuru === null) return;
  const kisiAdi = b.kisiId === null ? null : (await kisiAdlari(db, [b.kisiId])).get(b.kisiId) ?? null;
  const metin = alarmDuyuruMetni(b, kisiAdi);
  await bildirimGonder(db, { tur: duyuru.tur, kayitNo: null, baslik: SINYAL_TANIMLARI[b.sinyal].baslik, metin, yol: '/sistem/guvenlik/alarmlar', kaynakKimlik: String(id) });
  if (duyuru.olay) olayaYaz(`CORE guvenlik alarmi: ${metin}`);
}

// --- Otomatik engel (4119 a) ---------------------------------------------------------------------------------------------------
async function engelKipleri(db: Db): Promise<Record<CihazEngelKuralAdi, EngelKipi>> {
  const kipler = {} as Record<CihazEngelKuralAdi, EngelKipi>;
  for (const kural of CIHAZ_ENGEL_KURAL_ADLARI) kipler[kural] = engelKipiCoz(await sistemAyariOku(db, CIHAZ_ENGEL_KURALLARI[kural].ayar));
  return kipler;
}

// Son etkin yönetici: Güvenlik Merkezi'ni yöneten tek etkin kişi (4119 eki 2). Kendini dışarıda bırakırsa engeli kaldıracak
// kimse kalmaz. Birden çok yönetici varken biri ötekinin engelini kaldırır; muafiyet yoktur.
async function sonYonetici(db: Db): Promise<number | null> {
  const islemler = await kisilerinIslemleri(db);
  const yoneticiler = (await kisiSecenekleri(db)).filter((k) => (islemler.get(k.id) ?? []).includes('guvenlik.yonet'));
  const [son] = yoneticiler;
  return son === undefined || yoneticiler.length > 1 ? null : son.id;
}

// Cihaz kuralında son etkin yöneticinin açık oturumlu adresi muaftır.
async function yoneticiAdresleri(db: Db): Promise<Set<string>> {
  const son = await sonYonetici(db);
  if (son === null) return new Set();
  const oturumlar = await acikOturumlar(db, { cerez: () => null });
  return new Set(oturumlar.flatMap((o) => (o.ip !== null && o.kisiId === son ? [o.ip] : [])));
}

// Uzun pencere özetleri (4119 eki 4) yalnız kural açıkken okunur: 7 günlük özet her dakika boşuna sorulmaz.
async function uzunPencereOzetleri(db: Db, kip: ReturnType<typeof engelKipiCoz>): Promise<KisiRetOzeti[][]> {
  if (kip === 'kapali') return [];
  const ozetler: KisiRetOzeti[][] = [];
  for (const p of UZUN_PENCERELER) ozetler.push(await s.kisiRetOzetleri(db, p.pencereSn, SAYILAN_RET_NEDENLERI));
  return ozetler;
}

// Kural 3: "engelle"de kişinin bütün oturumları kapanır, çekirdek kişiyi süre boyunca giriş ve uçta durdurur; yöneticilere
// bildirim ve olay günlüğü. "Kaydet" (ve uzun pencere) sessizce yazılır; alarm alarm tarafında açılır.
async function kisiEngelleriniYaz(
  db: Db, kip: ReturnType<typeof engelKipiCoz>, ozetler: { kisa: readonly KisiRetOzeti[]; uzun: readonly KisiRetOzeti[][] },
): Promise<number> {
  if (kip === 'kapali') return 0;
  const kaynak = await s.kisiEngelKaynaklari(db, 'yetki-reddi', kisiEngelKaynakAnahtari);
  if (kisiEngelAdaylari(ozetler, kip, kaynak, null).length === 0) return 0;
  const adaylar = kisiEngelAdaylari(ozetler, kip, kaynak, await sonYonetici(db));
  for (const a of adaylar) {
    const { id } = await s.engelEkle(db, { kural: a.kural, kip: a.kip, kapsam: a.kapsam, ip: null, kisiId: a.kisiId, sayi: a.sayi, sureSn: a.sureSn });
    if (a.kip !== 'engelle') continue;
    const istek = { cerez: () => null };
    for (const o of await acikOturumlar(db, istek)) if (o.kisiId === a.kisiId) await oturumuKapat(db, o.id, istek);
    const metin = kisiEngelDuyuruMetni(a, (await kisiAdlari(db, [a.kisiId])).get(a.kisiId) ?? null);
    await bildirimGonder(db, { tur: 'guvenlik.kritik-alarm', kayitNo: null, baslik: YETKI_REDDI_ENGEL_BASLIGI, metin, yol: '/sistem/guvenlik/oturumlar', kaynakKimlik: `engel-${String(id)}` });
    olayaYaz(`CORE guvenlik engeli: ${YETKI_REDDI_ENGEL_BASLIGI}: ${metin}`);
  }
  return adaylar.length;
}

// Bulgudan engel: kip "engelle" ise yöneticilere bildirim ve olay günlüğü; "kaydet" sessizce yazılır (ölçüm).
async function cihazEngelleriniYaz(db: Db, bulgular: readonly Bulgu[], vpn: readonly AgAraligi[]): Promise<number> {
  const kipler = await engelKipleri(db);
  if (CIHAZ_ENGEL_KURAL_ADLARI.every((k) => kipler[k] === 'kapali')) return 0;
  const kaynak = await s.cihazEngelKaynaklari(db, CIHAZ_ENGEL_KURAL_ADLARI, engelKaynakAnahtari);
  // Yönetici adresleri yalnız aday varken okunur: tarama her dakika koşar.
  if (cihazEngelAdaylari(bulgular, kipler, kaynak, () => false).length === 0) return 0;
  // Sunucunun kendisi ve önündeki vekil de muaftır: vekil adresi tanımsızken bütün cihazlar vekilin adresiyle gelir, o adresin
  // engeli herkesi dışarıda bırakırdı.
  const vekil = ayarOku().vekilAdresi;
  const yonetici = new Set([...(await yoneticiAdresleri(db)), ...SUREKLI_MUAF_ADRESLER, ...(vekil === undefined ? [] : [vekil])]);
  const adaylar = cihazEngelAdaylari(bulgular, kipler, kaynak, (ip) => cihazMuafMi(ip, vpn, yonetici));
  for (const a of adaylar) {
    const { id } = await s.engelEkle(db, { ...a, kisiId: null });
    if (a.kip !== 'engelle') continue;
    const metin = engelDuyuruMetni(a);
    await bildirimGonder(db, { tur: 'guvenlik.kritik-alarm', kayitNo: null, baslik: ENGEL_BASLIKLARI[a.kural], metin, yol: '/sistem/guvenlik/oturumlar', kaynakKimlik: `engel-${String(id)}` });
    olayaYaz(`CORE guvenlik engeli: ${ENGEL_BASLIKLARI[a.kural]}: ${metin}`);
  }
  return adaylar.length;
}

// Kural 4: kip çekirdeğe verilir, çekirdeğin tamponundaki aşımlar yazılır. Kişili aşım kişiye, kişisiz aşım adrese yazılır.
// Aşım kip değişmeden önce olduysa o anki kipiyle yazılır. "Yalnız kaydet" sessizdir (ölçüm).
async function istekSiniriAsimlariniYaz(db: Db): Promise<number> {
  const vekil = ayarOku().vekilAdresi;
  istekSiniriniKur(engelKipiCoz(await sistemAyariOku(db, ISTEK_SINIRI_AYARI)), [...SUREKLI_MUAF_ADRESLER, ...(vekil === undefined ? [] : [vekil])]);
  const asimlar = istekSiniriAsimlariniBosalt();
  for (const a of asimlar) {
    const ip = a.kisiId === null ? a.ip : null;
    const sureSn = Math.max(1, Math.ceil((a.bitisMs - Date.now()) / 1000));
    const { id } = await s.engelEkle(db, { kural: 'istek-siniri', kip: a.kip, kapsam: a.kisiId === null ? 'tum' : 'kisi', ip, kisiId: a.kisiId, sayi: a.sayi, sureSn });
    if (a.kip !== 'engelle') continue;
    const kisiAdi = a.kisiId === null ? null : (await kisiAdlari(db, [a.kisiId])).get(a.kisiId) ?? null;
    const metin = istekSiniriDuyuruMetni({ ip, sayi: a.sayi }, kisiAdi);
    await bildirimGonder(db, { tur: 'guvenlik.kritik-alarm', kayitNo: null, baslik: ISTEK_SINIRI_BASLIGI, metin, yol: '/sistem/guvenlik/oturumlar', kaynakKimlik: `engel-${String(id)}` });
    olayaYaz(`CORE guvenlik engeli: ${ISTEK_SINIRI_BASLIGI}: ${metin}`);
  }
  return asimlar.length;
}

// Eki 5: sayım kural 5 kapalı değilken açıktır. Rol üyelikleri yalnız eşiği (en az 2000) geçen kişi varken okunur: tarama her
// dakika koşar.
async function okumaHacmiOzeti(db: Db, kip: EngelKipi, simdi: string): Promise<Bulgu[]> {
  okumaHacminiKur(kip !== 'kapali');
  const hacimler = okumaHacimleri();
  if (!hacimler.some((h) => h.sayi > OKUMA_HACMI.enAz)) return [];
  const kisiRolleri = new Map<number, number[]>();
  for (const r of await rolSecenekleri(db)) for (const k of await rollerdekiKisiler(db, [r.id])) kisiRolleri.set(k, [...(kisiRolleri.get(k) ?? []), r.id]);
  return okumaHacmiBulgulari(hacimler, kisiRolleri, simdi);
}

// Dilim 4c: kip, pencere ve muaf rollerdeki kişiler çekirdeğe verilir (giriş komutu bunlarla karar verir). Ayar kaydedilince de
// çağrılır: değişiklik bir sonraki taramayı beklemez.
export async function mesaiDisiniHazirla(db: Db): Promise<void> {
  const kip = engelKipiCoz(await sistemAyariOku(db, MESAI_DISI_AYARI));
  if (kip === 'kapali') {
    mesaiDisiniKur({ kip, pencere: null, muafKisiler: [] });
    return;
  }
  const { pencere } = mesaiPenceresiniCoz(await sistemAyariOku(db, 'guvenlik.mesai-penceresi'));
  const rolIdleri = muafRolIdleri(rolKodlariniCoz(await sistemAyariOku(db, 'guvenlik.mesai-muaf-roller')), await rolSecenekleri(db));
  mesaiDisiniKur({ kip, pencere, muafKisiler: rolIdleri.length === 0 ? [] : await rollerdekiKisiler(db, rolIdleri) });
}

const MESAI_KAYNAGI = { modul: 'guvenlik', yol: '/guvenlik/mesai-disi/degistir', yetki: 'guvenlik.yonet' } as const;

export async function mesaiDisiAyari(db: Db): Promise<MesaiDisiCevabi> {
  return {
    kip: engelKipiCoz(await sistemAyariOku(db, MESAI_DISI_AYARI)),
    pencere: await sistemAyariOku(db, 'guvenlik.mesai-penceresi'),
    muafRoller: rolKodlariniCoz(await sistemAyariOku(db, 'guvenlik.mesai-muaf-roller')),
    roller: (await rolSecenekleri(db)).map((r) => ({ kod: r.kod, ad: r.ad })),
  };
}

// Üç ayar tek işlemde yazılır; biri reddedilirse (409, doğrulama) hiçbiri yazılmaz. Çekirdek hemen yeni ayarla kurulur; kurulum
// işleyicinin son adımıdır ki ondan önceki bir hata çekirdeği değiştirmesin. Kayıt sonrası denetim satırı ya da commit düşerse
// çekirdek en çok bir tarama turu (1 dk) yeni ayarla kalır, tur veritabanındakini yeniden kurar (4119-13 Risk N8).
export async function mesaiDisiAyariniDegistir(db: Db, kisiId: number, g: MesaiDisiAyari & { beklenen: MesaiDisiAyari }): Promise<MesaiDisiCevabi> {
  const kodlar = new Set((await rolSecenekleri(db)).map((r) => r.kod));
  const bilinmeyen = g.muafRoller.filter((k) => !kodlar.has(k));
  if (bilinmeyen.length > 0) throw dogrulama('Seçilen rollerden biri artık yok; sayfayı yenileyin.', 'muafRoller');
  const muaf = [...new Set(g.muafRoller)].join(',');
  await modulAyariDegistir(db, kisiId, MESAI_DISI_AYARI, g.kip, g.beklenen.kip, MESAI_KAYNAGI);
  await modulAyariDegistir(db, kisiId, 'guvenlik.mesai-penceresi', g.pencere, g.beklenen.pencere, MESAI_KAYNAGI);
  await modulAyariDegistir(db, kisiId, 'guvenlik.mesai-muaf-roller', muaf, g.beklenen.muafRoller.join(','), MESAI_KAYNAGI);
  const cevap = await mesaiDisiAyari(db);
  await mesaiDisiniHazirla(db);
  return cevap;
}

async function mesaiDisiGirisleriniYaz(db: Db, girisler: readonly MesaiDisiGirisi[]): Promise<number> {
  const satirlar = mesaiDisiSatirlari(girisler);
  for (const g of satirlar) {
    await s.engelEkle(db, { kural: 'mesai-disi', kip: g.kip, kapsam: 'giris', ip: null, kisiId: g.kisiId, sayi: g.sayi, sureSn: MESAI_DISI_KAYIT_SN });
  }
  return satirlar.length;
}

// Kural 5a: tampondaki aşımlar kişiye "işlem" kapsamıyla yazılır (indirme her zaman yalnız kayıttır). Kısa pencerenin
// engeli 24 saat sürer; uzun pencerenin kaydı pencere boyudur (Otomatik engeller listesinde süreden ayırt edilir).
async function topluIslemAsimlariniYaz(db: Db, asimlar: readonly TopluIslemAsimi[]): Promise<number> {
  for (const a of asimlar) {
    const sureSn = a.kip === 'engelle' ? TOPLU_SILME.engelMs / 1000 : a.pencereMs / 1000;
    const { id } = await s.engelEkle(db, { kural: 'toplu-islem', kip: a.kip, kapsam: 'islem', ip: null, kisiId: a.kisiId, sayi: a.sayi, sureSn });
    if (a.kip !== 'engelle') continue;
    const metin = topluIslemDuyuruMetni(a, (await kisiAdlari(db, [a.kisiId])).get(a.kisiId) ?? null);
    await bildirimGonder(db, { tur: 'guvenlik.kritik-alarm', kayitNo: null, baslik: TOPLU_ISLEM_BASLIGI, metin, yol: '/sistem/guvenlik/oturumlar', kaynakKimlik: `engel-${String(id)}` });
    olayaYaz(`CORE guvenlik engeli: ${TOPLU_ISLEM_BASLIGI}: ${metin}`);
  }
  return asimlar.length;
}

// Çekirdeğin kapısı veritabanına gitmez: uygulanan engeller ve kayıtlı cihaz muafiyeti her taramada belleğe kurulur.
export async function cihazEngelListesiniYenile(db: Db): Promise<void> {
  const engeller = (await s.uygulananCihazEngelleri(db)).map((e) => ({ ip: e.ip, kapsam: e.kapsam, bitisMs: Date.parse(e.bitis), kod: basvuruKodu(e.id) }));
  cihazEngelleriniKur(engeller, await kayitliCihazDenetcisi(db));
  kisiEngelleriniKur((await s.uygulananKisiEngelleri(db)).map((e) => ({ kisiId: e.kisiId, bitisMs: Date.parse(e.bitis), kod: basvuruKodu(e.id) })));
  topluIslemEngelleriniKur((await s.uygulananIslemEngelleri(db)).map((e) => ({ kisiId: e.kisiId, bitisMs: Date.parse(e.bitis), kod: basvuruKodu(e.id) })));
}

export function engelListesi(db: Db, sorgu: { sayfa: number; sayfaBoyu?: number | undefined; gorunum: EngelGorunumu } & SiralamaIstegi<'basladi' | 'bitis'>): Promise<SayfaliListe<Engel>> {
  return sayfaliListe(sorgu, {
    say: () => s.engelSay(db, sorgu.gorunum),
    satirlar: async (dilim) => {
      const satirlar = await s.engelSatirlari(db, sorgu.gorunum, sorgu, dilim);
      const adlar = await kisiAdlari(db, satirlar.flatMap((e) => [e.kisiId, e.kaldiranKisiId]).filter((id): id is number => id !== null));
      const ad = (id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);
      return satirlar.map(({ kaldiranKisiId, ...e }) => ({ ...e, basvuruKodu: basvuruKodu(e.id), kural: e.kural as Engel['kural'], kapsam: e.kapsam as Engel['kapsam'], kisiAdi: ad(e.kisiId), kaldiranAdi: ad(kaldiranKisiId) }));
    },
  });
}

// Kaldırılan cihaz engeli bir sonraki taramayı beklemeden kapıdan da kalkar.
export async function engelKaldir(db: Db, kisiId: number, id: number): Promise<{ id: number }> {
  const r = await s.engelKaldir(db, id, kisiId);
  if (r === null) throw bulunamadi('Kaldırılacak etkin engel bulunamadı.');
  if (r.kural === 'istek-siniri') istekSiniriDurdurmasiniKaldir(r);
  else if (r.kural === 'toplu-islem' && r.kisiId !== null) topluIslemDurdurmasiniKaldir(r.kisiId);
  else if (r.kisiId !== null && r.kapsam === 'kisi') kisiEngeliniKaldir(r.kisiId);
  else if (r.ip !== null && (r.kapsam === 'tum' || r.kapsam === 'giris')) cihazEngeliniKaldir(r.ip, r.kapsam);
  return { id };
}

async function adlarlaAlarmlar(db: Db, satirlar: s.AlarmSatiri[]): Promise<Alarm[]> {
  const idler = satirlar.flatMap((a) => [a.kisiId, a.onaylayanKisiId, a.kapatanKisiId]).filter((id): id is number => id !== null);
  const adlar = await kisiAdlari(db, idler);
  const ad = (id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);
  return satirlar.map(({ onaylayanKisiId, kapatanKisiId, ...a }) => ({
    ...a, kisiAdi: ad(a.kisiId), onaylayanAdi: ad(onaylayanKisiId), kapatanAdi: ad(kapatanKisiId),
  }));
}

export function alarmListesi(db: Db, sorgu: { sayfa: number; sayfaBoyu?: number | undefined; gorunum: AlarmGorunumu } & SiralamaIstegi<'son'>): Promise<SayfaliListe<Alarm>> {
  return sayfaliListe(sorgu, {
    say: () => s.alarmSay(db, sorgu.gorunum),
    satirlar: async (dilim) => adlarlaAlarmlar(db, await s.alarmSatirlari(db, sorgu.gorunum, sorgu, dilim)),
  });
}

const tekAlarm = async (db: Db, satir: s.AlarmSatiri): Promise<Alarm> => {
  const [alarm] = await adlarlaAlarmlar(db, [satir]);
  if (alarm === undefined) throw new Error('Alarm adlandırılamadı.');
  return alarm;
};

export async function alarmAyrintisi(db: Db, id: number): Promise<Alarm> {
  const satir = await s.alarmBul(db, id);
  if (satir === null) throw bulunamadi('Alarm bulunamadı.');
  return tekAlarm(db, satir);
}

// Kişi ve zaman sunucudan; gövde yalnız beklenen sürümü (ve kapanışta notu) taşır.
async function durumDegistir(
  db: Db, id: number, surum: number, uygunMu: (a: s.AlarmSatiri) => boolean, red: string, yaz: () => Promise<s.AlarmSatiri | null>,
): Promise<Alarm> {
  const mevcut = await s.alarmKilitle(db, id);
  if (mevcut === null) throw bulunamadi('Alarm bulunamadı.');
  // Eski sürümle gelen istek önce sürümü öğrenir: kayıt değiştiyse durum iletisi yanıltır.
  if (mevcut.surum !== surum) throw eskiSurum();
  if (!uygunMu(mevcut)) throw gecersiz(red);
  return tekAlarm(db, await surumluGuncelle({ guncelle: yaz, varMi: () => s.alarmVarMi(db, id), bulunamadiIletisi: 'Alarm bulunamadı.' }));
}

export function alarmOnayla(db: Db, kisiId: number, id: number, govde: AlarmOnaylaGovdesi): Promise<Alarm> {
  return durumDegistir(db, id, govde.surum, (a) => onaylanabilirMi(a.durum), 'Yalnız açık alarm onaylanır.',
    () => s.alarmOnayla(db, id, govde.surum, kisiId));
}

export function alarmKapat(db: Db, kisiId: number, id: number, govde: AlarmKapatGovdesi): Promise<Alarm> {
  return durumDegistir(db, id, govde.surum, (a) => kapatilabilirMi(a.durum), 'Kapanmış alarm değiştirilemez.',
    () => s.alarmKapat(db, id, govde.surum, kisiId, govde.not.trim()));
}

const SON_ALARM_SAYISI = 5;
const GUN_SN = 24 * 60 * 60;

export async function ozet(db: Db): Promise<OzetCevabi> {
  const sayilar = await s.durumSayilari(db);
  const sonTarama = await s.sonTaramaZamani(db);
  const simdi = await s.veritabaniSaati(db);
  const gunluk = await girisDenemeleriniOzetle(db, { sonSn: GUN_SN });
  const oturumlar = await acikOturumlariSay(db);
  return {
    acikAlarm: { kritik: sayilar.kritik, yuksek: sayilar.yuksek, orta: sayilar.orta },
    onaylanmisAlarm: sayilar.onaylandi,
    sonTarama,
    taramaDurdu: taramaDurduMu(sonTarama, simdi),
    girisler: {
      basarili: gunluk.reduce((t, g) => t + g.basariliSayi, 0),
      hatali: gunluk.reduce((t, g) => t + g.hataliSayi, 0),
      kullaniciAdi: new Set(gunluk.map((g) => g.kullaniciAdi)).size,
      cihaz: new Set(gunluk.flatMap((g) => (g.ip === null ? [] : [g.ip]))).size,
    },
    saatlik: await saatlikGirisDenemeleri(db, 24),
    acikOturum: { oturum: oturumlar.reduce((t, o) => t + o.acikOturum, 0), kisi: oturumlar.length },
    kilitliHesap: await etkinHesapKilidiSay(db),
    sonAlarmlar: await adlarlaAlarmlar(db, await s.sonAlarmlar(db, SON_ALARM_SAYISI)),
  };
}

// Kabuk ikinci menüde açık alarm, açık sorun, bakılacak bakım işi ve başarısız test sayısını gösterir; okuma yetkisi olmayana sayı verilmez.
export async function menuSayaclari(db: Db, islemler: readonly string[]): Promise<IkinciMenuSayaclari> {
  const sayaclar: IkinciMenuSayaclari = {};
  if (islemler.includes('guvenlik.oku')) {
    const sayilar = await s.durumSayilari(db);
    sayaclar['guvenlik'] = sayilar.kritik + sayilar.yuksek + sayilar.orta;
  }
  if (islemler.includes('saglik.ayrinti-oku')) {
    sayaclar['sorunlar'] = await acikSorunSayisi(db, islemler);
    const bakim = await bakimSayisi(db);
    if (bakim !== null) sayaclar['bakim'] = bakim;
    sayaclar['testler'] = await testSayisi(db, islemler);
  }
  return sayaclar;
}

export function girisler(
  db: Db, sorgu: { sayfa: number; sayfaBoyu?: number | undefined; sonuc?: 'basarili' | 'hatali' | undefined; ara?: string | undefined } & SiralamaIstegi<'zaman'>,
): Promise<GirisListeCevabi> {
  return girisDenemeleriListesi(db, sorgu);
}

// Açık oturumlar oturum modülünden tek parça gelir (sayısı kişi başına sınırlı); arama ve sayfa burada uygulanır.
export async function oturumlar(
  db: Db, istek: { cerez(ad: string): string | null },
  sorgu: { sayfa: number; sayfaBoyu?: number | undefined; ara?: string | undefined } & SiralamaIstegi<'kisi' | 'acildi' | 'son' | 'ip'>,
): Promise<OturumlarCevabi> {
  const liste = await acikOturumlar(db, istek);
  const adlar = await kisiAdlari(db, liste.map((o) => o.kisiId));
  const satirlar = liste.map((o) => ({ ...o, kisiAdi: adlar.get(o.kisiId) ?? `Kişi ${o.kisiId}` }));
  const aranan = sorgu.ara === undefined || sorgu.ara === '' ? null : sorgu.ara.toLocaleLowerCase('tr-TR');
  const suzulmus = aranan === null ? satirlar
    : satirlar.filter((o) => [o.kisiAdi, o.ip ?? '', o.tarayici ?? ''].some((m) => m.toLocaleLowerCase('tr-TR').includes(aranan)));
  const sirali = bellekteSirala(suzulmus, sorgu, {
    kisi: (o) => o.kisiAdi, acildi: (o) => o.acildi, son: (o) => o.sonGorulme, ip: (o) => o.ip,
  });
  return sayfaliListe(sorgu, {
    say: () => Promise.resolve(sirali.length),
    satirlar: (dilim) => Promise.resolve(sirali.slice(dilim.atla, dilim.atla + dilim.sinir)),
  });
}

export function kilitler(db: Db, sorgu: { sayfa: number; sayfaBoyu?: number | undefined }): Promise<KilitListeCevabi> {
  return etkinHesapKilitleri(db, sorgu);
}

export function kilitAc(db: Db, kisiId: number, id: number): Promise<KilitAcCevabi> {
  return hesapKilidiniKaldir(db, id, kisiId);
}

export async function oturumKapat(db: Db, id: number, istek: { cerez(ad: string): string | null }): Promise<{ id: number }> {
  const sonuc = await oturumuKapat(db, id, istek);
  if (sonuc === 'yok') throw bulunamadi('Açık oturum bulunamadı.');
  if (sonuc === 'kendi') throw gecersiz('Kendi oturumunuzu buradan kapatamazsınız; çıkış yapın.');
  return { id };
}

// Arama kişi adında da geçer (GUV-4): adlar kişiler modülündedir, eşleşen kişilerin kimliği süzgece verilir. Türkçe büyük-küçük harf
// (İ/i, I/ı) aynı sayılır.
async function adiUyanKisiler(db: Db, ara: string): Promise<number[]> {
  const aranan = ara.toLocaleLowerCase('tr-TR');
  return (await kisiSecenekleri(db)).filter((k) => k.ad.toLocaleLowerCase('tr-TR').includes(aranan)).map((k) => k.id);
}

export async function reddedilenIstekler(
  db: Db, sorgu: { sayfa: number; sayfaBoyu?: number | undefined; neden?: RetNedeni | undefined; ara?: string | undefined } & SiralamaIstegi<'zaman'>,
): Promise<RetListeCevabi> {
  const ara = sorgu.ara === undefined || sorgu.ara === '' ? null : sorgu.ara;
  const suzgec = { neden: sorgu.neden ?? null, ara, kisiIdleri: ara === null ? [] : await adiUyanKisiler(db, ara) };
  return sayfaliListe(sorgu, {
    say: () => s.retSay(db, suzgec),
    satirlar: async (dilim) => {
      const satirlar = await s.retSatirlari(db, suzgec, sorgu, dilim);
      const adlar = await kisiAdlari(db, satirlar.flatMap((r) => (r.kisiId === null ? [] : [r.kisiId])));
      return satirlar.map((r) => ({ ...r, kisiAdi: r.kisiId === null ? null : adlar.get(r.kisiId) ?? null }));
    },
  });
}

export interface KorumaKaynagi {
  yedek: (db: Db) => Promise<YedekBilgisi>;
  imza: () => Promise<GuncellemeKanali>;
  https: () => HttpsBilgisi;
}

const SUREC_KORUMA_KAYNAGI: KorumaKaynagi = { yedek: surecYedegi, imza: () => guncellemeKanaliDurumu(), https: () => httpsDurumuOku() };

// Okunamayan kaynak hatası koruma ekranını düşürmez: o madde "bilinmiyor" olur.
async function guvenliOku<T>(oku: () => T | Promise<T>): Promise<T | null> {
  try {
    return await oku();
  } catch {
    return null;
  }
}

// Yalnız okunabilen kaynaktan durum verilir; kaynağı olmayan madde "bilinmiyor"dur, açık ya da kapalı uydurulmaz.
export async function koruma(db: Db, kaynak: KorumaKaynagi = SUREC_KORUMA_KAYNAGI): Promise<KorumaCevabi> {
  const simdiMetni = await s.veritabaniSaati(db);
  const simdi = new Date(simdiMetni);
  const sonTarama = await s.sonTaramaZamani(db);
  const durdu = taramaDurduMu(sonTarama, simdiMetni);
  const etkinKilit = await etkinHesapKilidiSay(db);
  const yedek = await guvenliOku(() => kaynak.yedek(db));
  const https = await guvenliOku(kaynak.https);
  const madde = (anahtar: string, baslik: string, d: { durum: KorumaCevabi['maddeler'][number]['durum']; deger: string | null; aciklama: string }) =>
    ({ anahtar, baslik, ...d });
  return {
    maddeler: [
      {
        anahtar: 'tarama', baslik: 'Güvenlik taraması',
        aciklama: `Giriş ve oturum kayıtları her ${TARAMA_ARALIGI_SN} saniyede taranır; ${DURMA_ESIGI_DK} dakikadan uzun tarama gelmezse uyarı verilir.`,
        durum: durdu ? 'uyari' : 'acik', deger: sonTarama,
      },
      {
        anahtar: 'hesap-kilidi', baslik: 'Hesap kilidi',
        aciklama: 'Art arda hatalı denemede kullanıcı adı geçici kilitlenir; her yeni kilit alarm açar ve Oturumlar ve kilitler bölümünden açılır.',
        durum: 'acik', deger: `${String(etkinKilit)} etkin kilit`,
      },
      madde('yedek', 'Yedek', yedekMaddesi(yedek, yedek === null ? null : yedekUyarisi(yedek, simdi))),
      madde('guncelleme-imzasi', 'Güncelleme paketi imzası', imzaMaddesi(await guvenliOku(kaynak.imza))),
      madde('https', 'Şifreli bağlantı (HTTPS)', httpsMaddesi(https)),
      madde('sertifika', 'Sertifika süresi', sertifikaMaddesi(https, simdi)),
      madde('denetim', 'Denetim kaydı', denetimMaddesi(await guvenliOku(() => denetimDurumu(db)))),
      madde('otomatik-engel', 'Otomatik engel', otomatikEngelMaddesi(
        [
          ...Object.values(await engelKipleri(db)), engelKipiCoz(await sistemAyariOku(db, ISTEK_SINIRI_AYARI)),
          engelKipiCoz(await sistemAyariOku(db, YETKI_REDDI_ENGELI.ayar)),
          engelKipiCoz(await sistemAyariOku(db, TOPLU_ISLEM_AYARI)), engelKipiCoz(await sistemAyariOku(db, MESAI_DISI_AYARI)),
        ], await s.etkinEngelSay(db),
      )),
    ],
  };
}

export interface SunucuDurumuKaynagi {
  gunluk: () => GunlukDurumu | null;
  olay: () => OlayDurumu | null;
  windows: boolean;
  sonHatalar: (dizin: string) => HataSatiri[];
  yedek: (db: Db) => Promise<YedekBilgisi>;
  https: () => HttpsBilgisi;
  izlenenSertifika: () => { tanimli: boolean; bitis: Date | null };
  // Ölçülecek klasörler; tanımsız klasör (null) bilinmiyor sayılır.
  diskDizinleri: (db: Db, gunlukDizini: string | null) => Promise<readonly { ad: string; dizin: string | null }[]>;
  diskOku: (dizin: string) => Promise<DiskOlcusu | null>;
}

const SUREC_SUNUCU_KAYNAGI: SunucuDurumuKaynagi = {
  gunluk: surecGunlukDurumu,
  olay: surecOlayDurumu,
  windows: process.platform === 'win32',
  sonHatalar: (dizin) => sonHatalariOku(dizin, SON_HATA_SAYISI),
  yedek: surecYedegi,
  https: () => httpsDurumuOku(),
  izlenenSertifika: () => izlenenSertifikaOku(),
  diskDizinleri: async (db, gunlukDizini) => [
    { ad: 'Yedek', dizin: (await yedekOrtaminiKur(db)).dizin },
    { ad: 'Veritabanı', dizin: pgVeriDiziniOku() },
    { ad: 'Günlük', dizin: gunlukDizini },
  ],
  diskOku,
};

export const SON_HATA_SAYISI = 10;
// Ağ sürücüsündeki klasör kartı askıda tutmasın: süre dolarsa o disk bilinmiyor.
const DISK_SURESI_MS = 2000;

async function sureliOku<T>(oku: () => Promise<T>, sureMs: number): Promise<T | null> {
  let zamanlayici: NodeJS.Timeout | undefined;
  const sureDoldu = new Promise<null>((coz) => { zamanlayici = setTimeout(() => { coz(null); }, sureMs); });
  try {
    const is = guvenliOku(oku);
    return await Promise.race([is, sureDoldu]);
  } finally {
    clearTimeout(zamanlayici);
  }
}

// Okunamayan kaynak kartı düşürmez: o madde bilinmiyor olur (koruma ile aynı ilke).
export async function sunucuDurumu(db: Db, kaynak: SunucuDurumuKaynagi = SUREC_SUNUCU_KAYNAGI): Promise<SunucuDurumuCevabi> {
  const simdi = new Date(await s.veritabaniSaati(db));
  const gunluk = await guvenliOku(kaynak.gunluk);
  const yedek = await guvenliOku(() => kaynak.yedek(db));
  const dizinler = (await guvenliOku(() => kaynak.diskDizinleri(db, gunluk?.dizin ?? null))) ?? [];
  const diskler = await Promise.all(dizinler.map(async ({ ad, dizin }) => {
    const olcu = dizin === null ? null : await sureliOku(() => kaynak.diskOku(dizin), DISK_SURESI_MS);
    return { ad, disk: olcu === null ? null : diskDurumu(olcu.bos, olcu.toplam) };
  }));
  const hatalar = gunluk === null ? [] : (await guvenliOku(() => kaynak.sonHatalar(gunluk.dizin))) ?? [];
  const madde = (anahtar: string, baslik: string, d: { durum: KorumaCevabi['maddeler'][number]['durum']; deger: string | null; aciklama: string }) =>
    ({ anahtar, baslik, ...d });
  return {
    maddeler: [
      madde('gunluk', 'Sunucu günlüğü', gunlukMaddesi(gunluk, GUNLUK_SAKLAMA_GUN)),
      madde('olay-gunlugu', 'Windows olay günlüğü', olayGunluguMaddesi(await guvenliOku(kaynak.olay), kaynak.windows)),
      madde('yedek', 'Son yedek', yedekMaddesi(yedek, yedek === null ? null : yedekUyarisi(yedek, simdi))),
      madde('disk', 'Disk', diskMaddesi(diskler)),
      madde('sertifika', 'Sertifika süresi',
        sunucuSertifikaMaddesi(await guvenliOku(kaynak.https), await guvenliOku(kaynak.izlenenSertifika), simdi)),
    ],
    sonHatalar: hatalar.map((h) => ({ zaman: h.zaman.toISOString(), ileti: h.ileti, hata: h.hata, kod: h.istekKimligi })),
  };
}

export interface AyarDenetimiKaynagi {
  yedek: (db: Db) => Promise<YedekBilgisi>;
  yedekDizini: (db: Db) => Promise<string | null>;
  diskOku: (dizin: string) => Promise<DiskOlcusu | null>;
  kanal: () => Promise<GuncellemeKanali>;
  calisan: () => Promise<CalisanPaketBilgisi>;
  logo: () => boolean;
  smartes: () => boolean;
  etiketYazicisi: () => boolean;
  ortam: () => string;
  // Yalnız varlığı okunur; değeri hiçbir yere geçmez.
  robotAnahtariVar: () => boolean;
  https: () => HttpsBilgisi;
  izlenenSertifika: () => { tanimli: boolean; bitis: Date | null };
}

const SUREC_AYAR_KAYNAGI: AyarDenetimiKaynagi = {
  yedek: surecYedegi,
  yedekDizini: async (db) => (await yedekOrtaminiKur(db)).dizin,
  diskOku,
  kanal: () => guncellemeKanaliDurumu(),
  calisan: () => calisanPaketiOku(),
  logo: () => logoBaglantisiAcikMi(),
  smartes: () => smartesBaglantisiAcikMi(),
  etiketYazicisi: () => yaziciBaglantisiAcikMi(),
  ortam: () => ayarOku().ortam,
  robotAnahtariVar: () => (process.env['TMIV2_ROBOT_MODEL_ANAHTARI']?.trim() ?? '') !== '',
  https: () => httpsDurumuOku(),
  izlenenSertifika: () => izlenenSertifikaOku(),
};

// Ayar denetimi (2164) istekte hesaplanır, yalnız okur. Okunamayan kaynak kartı düşürmez: o madde bilinmiyor olur.
export async function ayarDenetimi(db: Db, kaynak: AyarDenetimiKaynagi = SUREC_AYAR_KAYNAGI): Promise<AyarDenetimiCevabi> {
  const zaman = await s.veritabaniSaati(db);
  const simdi = new Date(zaman);
  const yedek = await guvenliOku(() => kaynak.yedek(db));
  const dizin = await guvenliOku(() => kaynak.yedekDizini(db));
  const olcu = dizin === null ? null : await sureliOku(() => kaynak.diskOku(dizin), DISK_SURESI_MS);
  const deneme = yedek === null ? undefined : yedek.sonDeneme;
  const madde = (anahtar: string, baslik: string, d: { durum: AyarDenetimiCevabi['maddeler'][number]['durum']; aciklama: string }) =>
    ({ anahtar, baslik, ...d });
  return {
    zaman,
    maddeler: [
      madde('gece-yedegi', 'Gece yedeği', geceYedegiDenetimi(yedek, yedek === null ? null : yedekUyarisi(yedek, simdi), simdi)),
      madde('yedek-anahtari', 'Yedek anahtarı', yedekAnahtariDenetimi(yedek?.durum ?? null)),
      madde('yedek-diski', 'Yedek klasöründe boş yer', yedekDiskiDenetimi(olcu === null ? null : diskDurumu(olcu.bos, olcu.toplam))),
      madde('geri-yukleme', 'Geri yükleme denemesi', geriYuklemeDenetimi(deneme, deneme === undefined ? null : denemeUyarisi(deneme, simdi), simdi)),
      madde('dis-baglantilar', 'Dış bağlantılar', disBaglantiDenetimi({
        logo: await guvenliOku(kaynak.logo), smartes: await guvenliOku(kaynak.smartes), etiketYazicisi: await guvenliOku(kaynak.etiketYazicisi),
      })),
      madde('ortam', 'Çalışma ortamı', ortamDenetimi(await guvenliOku(kaynak.ortam), kaynak.robotAnahtariVar())),
      madde('https', 'Şifreli bağlantı (HTTPS)', httpsDenetimi(await guvenliOku(kaynak.https), (await guvenliOku(kaynak.izlenenSertifika))?.tanimli ?? null)),
      madde('calisan-surum', 'Çalışan sürüm', calisanSurumDenetimi(await guvenliOku(kaynak.calisan), simdi)),
      madde('guncelleme-anahtari', 'Güncelleme anahtarı', guncellemeAnahtariDenetimi(await guvenliOku(kaynak.kanal))),
    ],
  };
}

export async function kurallar(db: Db): Promise<KurallarCevabi> {
  const vpn = await vpnAraliklari(db);
  const esik = await cokOturumEsigi(db);
  return {
    kurallar: SINYALLER.map((sinyal) => ({
      sinyal, ...SINYAL_TANIMLARI[sinyal], ...(sinyal === 'cok-oturum' ? { kosul: cokOturumKosulu(esik) } : {}),
    })),
    saklamaGun: SAKLAMA_GUN,
    redSaklamaGun: RED_SAKLAMA_GUN,
    vpnAraliklari: vpn.metin,
    muafSinyaller: vpn.metin.length === 0 ? [] : [...VPN_MUAF_SINYALLER],
    taramaAraligiSn: TARAMA_ARALIGI_SN,
    durmaEsigiDk: DURMA_ESIGI_DK,
  };
}
