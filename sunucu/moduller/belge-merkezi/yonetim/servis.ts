import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { KayitAramaIstegi } from '#paylasilan/kayit-aramasi.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';
import type {
  YonetimAlCevabi, YonetimAlVerisi, YonetimBelgeleriCevabi, YonetimBelgesiAyrintisi, YonetimBelgesiSatiri, YonetimBilgisi, YonetimKitlesi, YonetimSecenekleri, YonetimYukleCevabi, YonetimYukleVerisi,
} from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_AZAMI_BAYT, YONETIM_BELGESI_TUR_ADLARI, YONETIM_DOSYA_TURLERI, dogrudanYururluk } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimSatiri, dosyaTutamagi } from '../../dosya/disari.ts';
import { formBolumleri, formNumarasiVarMi, numaraKilidiAl } from '../../formlar/disari.ts';
import { islemleriTasiyanRoller, kisiAdlari, kisininRolleri, rolIslemiVar, rollerVeBayraklari } from '../../kisiler/disari.ts';
import { gorulenKaynaklar, kaynakTakibi } from '../dis-kaynak/servis.ts';
import { YAYIMLA, adinaYayimlanan, gorevKapat, kagittanBildir, onayBekliyorBildir, sonucBildir, yayimlayanlar } from './bildirim.ts';
import {
  ILETILER, almaKarari, ayniKitle, belgeGorur, dosyalariYerlestir, gonderimReddi, gozdenGecirmeGecti, hazirlamaReddi, hazirlikGorur, kitleSadesi, okuyanGenisler, onaysizYol, revSirasiReddi,
  sistemKoduMu, surumGorur, turGecisiReddi, uzantiUyar, yuklemeKarari,
} from './kurallar.ts';
import type { BelgeOkuru, Gorunurluk, SurumDosyalari, SurumDosyasi, YuklemeKarari } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { BelgeSatiri, SurumSatiri } from './sorgular.ts';

const HAZIRLA = 'belge-merkezi.yonetim-yaz';
const dosyalar = dosyaTutamagi('belge-merkezi');
// Çizim belgelerinin kayıt anahtarı düz sayıdır; ayrı başlangıç iki belgenin dosyasını birbirine karıştırmaz.
const kayitAnahtari = (belgeId: number): string => `yonetim/${String(belgeId)}`;

type Okuyan = Pick<Kullanici, 'id' | 'cihazProfili'> & { islemler: readonly Islem[] };
type DenetimEki = (satirlar: readonly DenetimSecimi[]) => void;

const KISITLAR = {
  belge_merkezi_yonetim_belgesi_numara_tek: { ileti: ILETILER.numaraDolu, alan: 'bilgi.numara' },
  belge_merkezi_yonetim_belgesi_bolum: { ileti: ILETILER.bolumYok, alan: 'bilgi.bolumId' },
  belge_merkezi_yonetim_surumu_rev_tek: { ileti: ILETILER.revDolu, alan: 'revNo' },
  belge_merkezi_yonetim_surumu_dosya_tek: { ileti: ILETILER.ayniDosya, alan: 'ozet' },
  belge_merkezi_yonetim_surumu_asil_tek: { ileti: ILETILER.ayniDosya, alan: 'ozet' },
  belge_merkezi_yonetim_belgesi_sistem_formu_tek: { ileti: ILETILER.sistemDolu, alan: 'bilgi.sistemFormu' },
  belge_merkezi_yonetim_surumu_tek_taslak: ILETILER.acikTaslak,
} as const;

async function okur(db: Db, k: Okuyan): Promise<BelgeOkuru> {
  return { roller: (await kisininRolleri(db, k.id)).map((r) => r.id), hazirlar: k.islemler.includes(HAZIRLA), yayimlar: k.islemler.includes(YAYIMLA) };
}

// Kararı uçtaki işlem değil rolün kendi satırı verir: yönetici bütün işlemleri taşısa da yayımlayamaz. Vekil, veren adına yayımlar.
async function yayimlamaHakki(db: Db, k: Kullanici): Promise<{ adinaId: number | null } | null> {
  if (!islemVarMi(k, YAYIMLA)) return null;
  if (await rolIslemiVar(db, k.id, YAYIMLA)) return { adinaId: null };
  const adinaId = await adinaYayimlanan(db, k.id);
  return adinaId === null ? null : { adinaId };
}
async function yayimlamaKapisi(db: Db, k: Kullanici): Promise<{ adinaId: number | null }> {
  const hak = await yayimlamaHakki(db, k);
  if (hak === null) throw yetkiYok(ILETILER.yayimlayamaz);
  return hak;
}

const acikSurumu = (b: BelgeSatiri) => (b.acikId === null || b.acikDurum === null ? null : {
  surumId: b.acikId, durum: b.acikDurum, revNo: b.acikRevNo, revTarihi: b.acikRevTarihi, ilk: b.yayinId === null, geriCevrildi: b.acikGeriNeden !== null,
  eksik: gonderimReddi({ revNo: b.acikRevNo, revTarihi: b.acikRevTarihi, neDegisti: b.acikNeDegisti, ozet: b.acikOzet }, b.revNo, tesisGunu(new Date()))?.ileti ?? null,
});

const listeDosyasi = (b: BelgeSatiri, hazirlik: boolean): YonetimBelgesiSatiri['dosya'] => {
  if (b.yayinId !== null && b.yayinTur !== null) return { surumId: b.yayinId, tur: b.yayinTur, es: b.yayinAsilTur };
  return hazirlik && b.acikId !== null && b.acikOzet !== null && b.acikTur !== null ? { surumId: b.acikId, tur: b.acikTur, es: b.acikAsilTur } : null;
};

// Okuyan yayımlanan numarayı ve adı görür; bekleyen ad değişikliği hazırlayanındır.
function satir(o: BelgeOkuru, b: BelgeSatiri, bolum: string): YonetimBelgesiSatiri {
  const hazirlik = hazirlikGorur(o);
  return {
    id: b.id, numara: hazirlik ? b.numara : b.yayinNumara ?? b.numara, ad: hazirlik ? b.ad : b.yayinAd ?? b.ad, tur: b.tur, bolumId: b.bolumId, bolum, durum: b.durum,
    kisitli: b.kisitli, revNo: b.revNo, revTarihi: b.revTarihi, yayimlandi: b.yayimlandi, gozdenGecirme: b.gozdenGecirme,
    gozdenGecirmeGecti: gozdenGecirmeGecti(b.gozdenGecirme, b.durum, tesisGunu(new Date())), acik: hazirlik ? acikSurumu(b) : null, surum: b.surum,
    dosya: listeDosyasi(b, hazirlik), kagittan: b.kagittan ?? false, sistemFormu: b.sistemFormu,
  };
}
const bolumAdlari = async (db: Db): Promise<Map<number, string>> => new Map((await formBolumleri(db)).map((b) => [b.id, b.ad]));
const yayimlayanVarMi = async (db: Db, o: BelgeOkuru): Promise<boolean> => !hazirlikGorur(o) || (await yayimlayanlar(db)).length > 0;

export async function belgeListesi(db: Db, k: Kullanici): Promise<YonetimBelgeleriCevabi> {
  const o = await okur(db, k);
  const bolumler = await bolumAdlari(db);
  return {
    belgeler: (await sorgular.belgeler(db)).filter((b) => belgeGorur(o, b)).map((b) => satir(o, b, bolumler.get(b.bolumId) ?? '')),
    yetki: { hazirlar: o.hazirlar, yayimlar: (await yayimlamaHakki(db, k)) !== null },
    yayimlayanVar: await yayimlayanVarMi(db, o),
  };
}

// Formlar ve Belgeler maddesinin yanındaki sayı: gözden geçirme günü geçen belgeler ve kontrol günü geçen mevzuat. Yalnız hazırlayanda ve yalnız sıfırdan büyükse çıkar.
// Mevzuat Telefon profilinde açılmaz, sayıya da girmez.
export async function menuSayaclari(db: Db, k: Okuyan): Promise<Record<string, number>> {
  if (!k.islemler.includes(HAZIRLA)) return {};
  const bugun = tesisGunu(new Date());
  const kaynaklar = k.cihazProfili === 'telefon' ? [] : await kaynakTakibi(db);
  const n = (await sorgular.belgeler(db)).filter((b) => gozdenGecirmeGecti(b.gozdenGecirme, b.durum, bugun)).length + kaynaklar.filter((x) => x.gecti).length;
  return n === 0 ? {} : { sablonlar: n };
}

// Okunamayan belge yokmuş gibi cevaplanır; varlığı da görünmesin.
async function gorulenBelge(db: Db, o: BelgeOkuru, id: number): Promise<BelgeSatiri> {
  const b = await sorgular.belge(db, id);
  if (b === null || !belgeGorur(o, b)) throw bulunamadi(ILETILER.belgeYok);
  return b;
}

export async function belgeAyrintisi(db: Db, k: Kullanici, id: number): Promise<YonetimBelgesiAyrintisi> {
  const o = await okur(db, k);
  const b = await gorulenBelge(db, o, id);
  const surumler = (await sorgular.surumler(db, id)).filter((s) => surumGorur(o, s.durum));
  const bagli = new Map((await dosyalar.bagliDosyalar(db, kayitAnahtari(id))).map((d) => [d.ozet, d]));
  const kisiler = [b.kaldiranId, ...surumler.flatMap((s) => [s.hazirlayanId, s.gonderenId, s.geriCevirenId, s.yayimlayanId, s.adinaId])];
  const adlar = await kisiAdlari(db, kisiler.filter((n) => n !== null));
  const ad = (n: number | null): string | null => (n === null ? null : adlar.get(n) ?? null);
  const yayimlar = (await yayimlamaHakki(db, k)) !== null;
  const dosyaBilgisi = (ozet: string | null) => {
    if (ozet === null) return null;
    const d = bagli.get(ozet);
    const tur = YONETIM_DOSYA_TURLERI.find((t) => t === d?.tur);
    if (d === undefined || tur === undefined) throw new Error(`Yönetim belgesi sürümünün dosyası bağlı değil: ${String(id)}`);
    return { ozet, ad: d.ad, boyut: d.boyut, tur };
  };
  return {
    belge: satir(o, b, (await bolumAdlari(db)).get(b.bolumId) ?? ''),
    gizlilik: b.gizlilik,
    gorenRoller: hazirlikGorur(o) ? b.gorenRoller : [],
    kaldirma: b.kaldirildi === null ? null : { neden: b.kaldirmaNedeni ?? '', kaldiran: ad(b.kaldiranId), zaman: b.kaldirildi },
    surumler: surumler.map((s) => ({
      id: s.id, durum: s.durum, revNo: s.revNo, revTarihi: s.revTarihi, neDegisti: s.neDegisti, dosya: dosyaBilgisi(s.ozet), es: dosyaBilgisi(s.asilOzet), kagittan: s.kagittan,
      hazirlayan: ad(s.hazirlayanId), hazirlandi: s.hazirlandi, gonderen: ad(s.gonderenId), gonderildi: s.gonderildi, geriCeviren: ad(s.geriCevirenId), geriNeden: s.geriNeden,
      yayimlayan: ad(s.yayimlayanId), adina: ad(s.adinaId), yayimlandi: s.yayimlandi,
    })),
    yetki: { hazirlar: o.hazirlar, yayimlar },
    yururlugeAlir: o.hazirlar && b.durum !== 'kaldirildi' && b.acikDurum === 'taslak' ? onaysizYolu(b) : null,
    kaldirir: b.durum !== 'yayinda' || b.acikId !== null ? null : o.hazirlar && dogrudanYururluk(b.tur) ? 'form' : yayimlar ? 'yayimlayan' : null,
    yayimlayanVar: await yayimlayanVarMi(db, o),
  };
}

// Geri çevrilen taslak kâğıttan beyanıyla onayı atlayamaz.
const onaysizYolu = (b: BelgeSatiri): 'form' | 'kagittan' | null => {
  const yol = onaysizYol(b.tur, b.yayinId !== null);
  return yol === 'kagittan' && b.acikGeriNeden !== null ? null : yol;
};

// `es`: aynı sürümün düzenlenebilir dosyası. İndirilen dosyanın adı yürürlükte olmayanı söyler; kâğıda basılan kopya belgenin sayfasından ayrı dolaşır.
export async function surumDosyasi(db: Db, k: Kullanici, id: number, surumId: number, es: boolean): Promise<IkiliCevap> {
  const o = await okur(db, k);
  const b = await gorulenBelge(db, o, id);
  const s = await sorgular.surum(db, id, surumId);
  const ozet = s === null || !surumGorur(o, s.durum) ? null : es ? s.asilOzet : s.ozet;
  const akis = ozet === null ? null : await dosyalar.dosyaAkisi(db, kayitAnahtari(id), ozet);
  if (s === null || akis === null) throw bulunamadi(ILETILER.surumYok);
  const onEk = s.durum === 'eski' || b.durum === 'kaldirildi' ? 'GEÇERSİZ ' : s.durum === 'yayinda' ? '' : 'TASLAK ';
  return { ...akis, ad: `${onEk}${akis.ad}` };
}

export async function secenekler(db: Db): Promise<YonetimSecenekleri> {
  const hepGoren = new Set([...await islemleriTasiyanRoller(db, [HAZIRLA]), ...await islemleriTasiyanRoller(db, [YAYIMLA])]);
  return { bolumler: await formBolumleri(db), roller: (await secilebilirRoller(db)).map((r) => ({ id: r.id, ad: r.ad, hepGorur: hepGoren.has(r.ad) })) };
}
const secilebilirRoller = async (db: Db) => (await rollerVeBayraklari(db)).filter((r) => !r.yonetici);

// Rol listesi dizi sütunudur, yabancı anahtarı yoktur: silinmiş ya da olmayan rol yazılırsa belgeyi kimse göremezdi.
// Belgede zaten yazılı rol (`kayitli`) yeniden sorulmaz: rol sonradan kapansa da belgenin öteki bilgisi kaydedilir.
async function rolleriDenetle(db: Db, gorenRoller: readonly number[], alan: string, kayitli: readonly number[] = []): Promise<void> {
  const yeni = gorenRoller.filter((r) => !kayitli.includes(r));
  if (yeni.length === 0) return;
  const roller = new Set((await secilebilirRoller(db)).map((r) => r.id));
  if (yeni.some((r) => !roller.has(r))) throw dogrulama(ILETILER.rolYok, alan);
}
async function kitleDenetle(db: Db, g: YonetimKitlesi): Promise<YonetimKitlesi> {
  const kitle = kitleSadesi(g);
  await rolleriDenetle(db, kitle.gorenRoller, 'gorenRoller');
  return kitle;
}

// Denetim'in okuduğu günler (4886): gözden geçirmesi yazılı yayındaki belgeler ve kontrol aralığı olan mevzuat. Kısıtlı belge ve müşteri şartnamesi yalnız görebilene gelir.
export interface TakipGunu { tur: 'belge' | 'mevzuat'; id: number; numara: string | null; ad: string; gun: string; gecti: boolean; yol: string }
export async function takipGunleri(db: Db, k: Okuyan): Promise<TakipGunu[]> {
  if (!k.islemler.includes('belge-merkezi.yonetim-oku')) return [];
  const o = await okur(db, k);
  const belgeler = (await sorgular.belgeler(db)).filter((b) => b.durum === 'yayinda' && belgeGorur(o, b)).map((b) => satir(o, b, ''));
  return [
    ...belgeler.flatMap((b) => (b.gozdenGecirme === null ? [] : [{ tur: 'belge' as const, id: b.id, numara: b.numara, ad: b.ad, gun: b.gozdenGecirme, gecti: b.gozdenGecirmeGecti, yol: `/formlar/belge/${String(b.id)}` }])),
    ...(await gorulenKaynaklar(db, k)).flatMap((x) => (x.sonrakiKontrol === null ? [] : [{ tur: 'mevzuat' as const, id: x.id, numara: x.numara, ad: x.ad, gun: x.sonrakiKontrol, gecti: x.gecti, yol: `/formlar/mevzuat/${String(x.id)}` }])),
  ].toSorted((a, b) => a.gun.localeCompare(b.gun));
}

export async function belgeAra(db: Db, istek: KayitAramaIstegi, k: Okuyan): Promise<KayitAramaSonucu[]> {
  const o = await okur(db, k);
  const satirlar = await sorgular.ara(db, { sade: istek.sade, icinde: istek.icindeDeseni, bas: istek.basDeseni });
  return satirlar.filter((b) => belgeGorur(o, b)).slice(0, istek.sinir).map((b) => ({
    anahtar: `yonetim-${String(b.id)}`, baslik: `${b.yayinNumara ?? ''} ${b.yayinAd ?? ''}`, aciklama: `${YONETIM_BELGESI_TUR_ADLARI[b.tur]} · Rev ${b.revNo ?? ''}`,
    yol: `/formlar/belge/${String(b.id)}` as const,
  }));
}

/* ---------------- Hazırlama ---------------- */

async function kilitliBelge(db: Db, id: number, surum: number): Promise<BelgeSatiri> {
  const b = await sorgular.belgeKilitle(db, id);
  if (b === null) throw bulunamadi(ILETILER.belgeYok);
  if (b.surum !== surum) throw eskiSurum();
  return b;
}
const ilerlet = async (db: Db, k: Kullanici, b: BelgeSatiri): Promise<void> => { await sorgular.surumArtir(db, b.id, b.surum, k.id); };

function hazirlanabilir(b: BelgeSatiri): void {
  const ret = hazirlamaReddi(b.durum, b.acikDurum);
  if (ret !== null) throw cakisma(ret);
}

interface GelenDosya { ozet: string; dosyaAdi: string }
// Türü yükleyenin yazdığı ad değil dosyanın içeriği söyler; adındaki uzantı ona uymuyorsa dosya alınmaz.
async function dosyalariBagla(db: Db, k: Kullanici, belgeId: number, gelen: readonly GelenDosya[]): Promise<{ dosyalar: SurumDosyasi[]; denetim: DenetimSecimi[] }> {
  if (new Set(gelen.map((d) => d.ozet)).size !== gelen.length) throw dogrulama(ILETILER.ikiAyni, 'ozet');
  // Bağdan önce bakılır: bağ satırı aynı özette eski sürümün dosya adını ezerdi.
  const duran = (await sorgular.surumler(db, belgeId)).flatMap((s) => [s.ozet, s.asilOzet]);
  if (gelen.some((d) => duran.includes(d.ozet))) throw dogrulama(ILETILER.ayniDosya, 'ozet');
  const sonuc: { dosyalar: SurumDosyasi[]; denetim: DenetimSecimi[] } = { dosyalar: [], denetim: [] };
  for (const d of gelen) {
    const bag = await dosyalar.dosyaBagla(db, k, { ozet: d.ozet, kayit: kayitAnahtari(belgeId), ad: d.dosyaAdi, belgeTuru: null }, { turler: YONETIM_DOSYA_TURLERI, azamiBayt: YONETIM_BELGESI_AZAMI_BAYT });
    const tur = YONETIM_DOSYA_TURLERI.find((t) => t === bag.tur);
    if (tur === undefined || !uzantiUyar(d.dosyaAdi, tur)) throw dogrulama(ILETILER.uzanti, 'ozet');
    sonuc.dosyalar.push({ ozet: d.ozet, tur });
    sonuc.denetim.push(denetimSatiri('bagla', bag));
  }
  return sonuc;
}
function yerlestir(duran: SurumDosyalari, gelen: readonly SurumDosyasi[]): SurumDosyalari {
  const yeni = dosyalariYerlestir(duran, gelen);
  if (yeni === null) throw dogrulama(ILETILER.ikiAyni, 'ozet');
  return yeni;
}
const surumDosyalari = (s: SurumSatiri): SurumDosyalari => ({
  dosya: s.ozet === null ? null : { ozet: s.ozet, tur: s.dosyaTuru }, asil: s.asilOzet === null || s.asilTuru === null ? null : { ozet: s.asilOzet, tur: s.asilTuru },
});
const gelenler = (g: GelenDosya & { es?: GelenDosya | null | undefined }): GelenDosya[] => [{ ozet: g.ozet, dosyaAdi: g.dosyaAdi }, ...(g.es ? [g.es] : [])];

interface TaslakYazisi { revNo: string | null; revTarihi: string | null; neDegisti: string | null }
type TaslakVerisi = TaslakYazisi & GelenDosya & { es?: GelenDosya | null | undefined };
async function taslakEkle(db: Db, k: Kullanici, belgeId: number, yayindakiRevNo: string | null, t: TaslakYazisi, gelen: readonly GelenDosya[], denetimEki: DenetimEki): Promise<number> {
  revSirasi(t.revNo, yayindakiRevNo);
  const bagli = await dosyalariBagla(db, k, belgeId, gelen);
  const surumId = await kisitKorumali(KISITLAR, () => sorgular.surumEkle(db, belgeId, { ...t, dosyalar: yerlestir({ dosya: null, asil: null }, bagli.dosyalar) }, k.id));
  if (bagli.denetim.length > 0) denetimEki(bagli.denetim);
  return surumId;
}
function revSirasi(revNo: string | null, yayindakiRevNo: string | null): void {
  const ret = revNo === null ? null : revSirasiReddi(revNo, yayindakiRevNo);
  if (ret !== null) throw dogrulama(ret, 'revNo');
}

async function numaraBosOlmali(db: Db, numara: string): Promise<void> {
  if (await formNumarasiVarMi(db, numara)) throw dogrulama(ILETILER.numaraFormda, 'bilgi.numara');
  if (sistemKoduMu(numara)) throw dogrulama(ILETILER.numaraSistemde, 'bilgi.numara');
}

export async function belgeEkle(db: Db, k: Kullanici, g: TaslakVerisi & { bilgi: YonetimBilgisi }, denetimEki: DenetimEki): Promise<YonetimBelgesiAyrintisi> {
  await numaraKilidiAl(db);
  await numaraBosOlmali(db, g.bilgi.numara);
  await rolleriDenetle(db, g.bilgi.gorenRoller, 'bilgi.gorenRoller');
  const id = await kisitKorumali(KISITLAR, () => sorgular.belgeEkle(db, g.bilgi, k.id));
  await taslakEkle(db, k, id, null, g, gelenler(g), denetimEki);
  return belgeAyrintisi(db, k, id);
}

export async function bilgiKaydet(db: Db, k: Kullanici, id: number, g: { bilgi: YonetimBilgisi; surum: number }): Promise<YonetimBelgesiAyrintisi> {
  await numaraKilidiAl(db);
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  if (g.bilgi.numara !== b.numara) {
    if (b.durum !== 'taslak') throw dogrulama(ILETILER.numaraDegismez, 'bilgi.numara');
    await numaraBosOlmali(db, g.bilgi.numara);
  }
  const turRet = turGecisiReddi(b.durum, b.tur, g.bilgi.tur);
  if (turRet !== null) throw dogrulama(turRet, 'bilgi.tur');
  await rolleriDenetle(db, g.bilgi.gorenRoller, 'bilgi.gorenRoller', b.gorenRoller);
  genisletmeKapisi(k, b, g.bilgi);
  await kisitKorumali(KISITLAR, () => sorgular.bilgiYaz(db, id, g.bilgi, g.surum, k.id));
  return belgeAyrintisi(db, k, id);
}

// Bir kez yayımlanmış belgenin seçimi eski sürümleri de açar; genişletmek formlardaki gibi yalnız yöneticidedir.
function genisletmeKapisi(k: Kullanici, b: BelgeSatiri, yeni: Gorunurluk): void {
  if (b.durum !== 'taslak' && okuyanGenisler(b, yeni) && !islemVarMi(k, 'formlar.ayar-yaz')) throw yetkiYok(ILETILER.genisletme);
}

// Kütüphanedeki toplu "Kim görür": her belge ayrı istektir. Seçim zaten aynıysa sürüm ilerlemez.
export async function kimGorurYaz(db: Db, k: Kullanici, id: number, g: YonetimKitlesi & { surum: number }): Promise<YonetimBelgesiAyrintisi> {
  const kitle = await kitleDenetle(db, g);
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  genisletmeKapisi(k, b, kitle);
  if (!ayniKitle(b, kitle)) {
    await ilerlet(db, k, b);
    await sorgular.kitleYaz(db, id, kitle);
  }
  return belgeAyrintisi(db, k, id);
}

export async function surumEkle(db: Db, k: Kullanici, id: number, g: TaslakVerisi & { surum: number }, denetimEki: DenetimEki): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  if (b.acikId !== null) throw cakisma(ILETILER.acikTaslak);
  await ilerlet(db, k, b);
  await taslakEkle(db, k, id, b.revNo, g, gelenler(g), denetimEki);
  return belgeAyrintisi(db, k, id);
}

// Komutun taşıdığı sürüm ekranda görülen taslaktır; belge bu arada başka taslağa geçtiyse yazılmaz.
async function acikTaslak(db: Db, b: BelgeSatiri, surumId: number): Promise<SurumSatiri> {
  const s = b.acikId === surumId ? await sorgular.surum(db, b.id, surumId) : null;
  if (s === null) throw cakisma(ILETILER.taslakYok);
  return s;
}

export async function taslakKaydet(
  db: Db, k: Kullanici, id: number,
  g: TaslakYazisi & { surumId: number; dosya: GelenDosya | null; es?: GelenDosya | null | undefined; surum: number }, denetimEki: DenetimEki,
): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  const s = await acikTaslak(db, b, g.surumId);
  revSirasi(g.revNo, b.revNo);
  const yeni = [g.dosya, g.es ?? null].filter((d) => d !== null).filter((d) => d.ozet !== s.ozet && d.ozet !== s.asilOzet);
  await ilerlet(db, k, b);
  await taslagiYaz(db, k, id, s, g, yeni, denetimEki);
  return belgeAyrintisi(db, k, id);
}

// Yeni gelen PDF yalnız PDF'in, Word ya da Excel yalnız onun yerine geçer; yerini bırakan dosyanın bağı kalkar.
async function taslagiYaz(db: Db, k: Kullanici, id: number, s: SurumSatiri, t: TaslakYazisi, yeni: readonly GelenDosya[], denetimEki: DenetimEki): Promise<void> {
  const bagli = await dosyalariBagla(db, k, id, yeni);
  const son = yerlestir(surumDosyalari(s), bagli.dosyalar);
  await kisitKorumali(KISITLAR, () => sorgular.taslakYaz(db, s.id, { revNo: t.revNo, revTarihi: t.revTarihi, neDegisti: t.neDegisti, dosyalar: son }));
  const kalan = [son.dosya?.ozet, son.asil?.ozet];
  const denetim = [...bagli.denetim];
  for (const ozet of [s.ozet, s.asilOzet]) if (ozet !== null && !kalan.includes(ozet)) denetim.push(...await dosyaBaginiKaldir(db, id, ozet));
  // Çekirdek işlem başına tek denetim eki alır.
  if (denetim.length > 0) denetimEki(denetim);
}

async function dosyaBaginiKaldir(db: Db, id: number, ozet: string): Promise<DenetimSecimi[]> {
  return (await dosyalar.bagKaldir(db, kayitAnahtari(id), ozet)).map((d) => denetimSatiri('kaldir', d));
}

export async function taslakSil(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number }, denetimEki: DenetimEki): Promise<{ belgeSilindi: boolean }> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  const s = await acikTaslak(db, b, g.surumId);
  await sorgular.surumSil(db, s.id);
  const denetim: DenetimSecimi[] = [];
  for (const ozet of [s.ozet, s.asilOzet]) if (ozet !== null) denetim.push(...await dosyaBaginiKaldir(db, id, ozet));
  if (denetim.length > 0) denetimEki(denetim);
  const belgeSilindi = b.durum === 'taslak';
  if (belgeSilindi) await sorgular.belgeSil(db, id);
  else await ilerlet(db, k, b);
  return { belgeSilindi };
}

// Toplu alma: belge taslak açılır, var olan belgenin adı, bölümü ve kim gördüğü değişmez. Uyuşmazlık hata değil sonuçtur; istemci nedeniyle listeler.
export async function belgeAl(db: Db, k: Kullanici, g: YonetimAlVerisi, denetimEki: DenetimEki): Promise<YonetimAlCevabi> {
  const kitle = await kitleDenetle(db, g);
  await numaraKilidiAl(db);
  const no = await sorgular.numaradanBelge(db, g.numara);
  const duran = no === null ? null : await sorgular.belgeKilitle(db, no.id);
  const karar = almaKarari(await formNumarasiVarMi(db, g.numara), duran === null ? null : {
    durum: duran.durum, acikVar: duran.acikId !== null, dosyaVar: (await sorgular.surumler(db, duran.id)).some((s) => s.ozet === g.ozet || s.asilOzet === g.ozet),
  });
  const id = duran?.id ?? null;
  if (karar.yap === 'alma') return { durum: 'alinmadi', id, not: karar.neden };
  if (karar.yap === 'vardi') return { durum: 'vardi', id, not: 'Aynı dosya bu belgede var.' };
  if (duran === null) {
    const bilgi = { numara: g.numara, ad: g.ad, tur: g.tur, bolumId: g.bolumId, gizlilik: null, ...kitle, gozdenGecirme: null };
    const yeniId = await kisitKorumali(KISITLAR, () => sorgular.belgeEkle(db, bilgi, k.id));
    await taslakEkle(db, k, yeniId, null, { revNo: g.revNo, revTarihi: g.revTarihi, neDegisti: null }, gelenler(g), denetimEki);
    return { durum: 'alindi', id: yeniId, not: null };
  }
  // Dosya adındaki numara yayındakinden büyük değilse boş bırakılır; hazırlayan doğrusunu yazar.
  const revNo = g.revNo !== null && revSirasiReddi(g.revNo, duran.revNo) === null ? g.revNo : null;
  await ilerlet(db, k, duran);
  await taslakEkle(db, k, duran.id, duran.revNo, { revNo, revTarihi: g.revTarihi, neDegisti: null }, gelenler(g), denetimEki);
  return { durum: 'yeni-surum', id: duran.id, not: `Dosya değişmiş; Rev ${duran.revNo ?? ''} belgesine taslak sürüm eklendi.` };
}

// Yükleme tablosunun bir satırı. Numara ve belge kilidi altında, kaydetme anındaki duruma göre karar verilir: tablo açıkken başkası aynı kodu
// kaydettiyse satır onun üstüne yazmaz. Var olan belgenin adı, türü, bölümü ve kim gördüğü değişmez.
export async function belgeYukle(db: Db, k: Kullanici, g: YonetimYukleVerisi, denetimEki: DenetimEki): Promise<YonetimYukleCevabi> {
  const kitle = await kitleDenetle(db, g);
  await numaraKilidiAl(db);
  const no = await sorgular.numaradanBelge(db, g.numara);
  const duran = no === null ? null : await sorgular.belgeKilitle(db, no.id);
  if (duran === null) {
    const dolu = await formNumarasiVarMi(db, g.numara) ? ILETILER.numaraFormda : sistemKoduMu(g.numara) ? ILETILER.numaraSistemde : null;
    if (dolu !== null) return { durum: 'yazilmadi', id: null, not: dolu };
  }
  const surumler = duran === null ? [] : await sorgular.surumler(db, duran.id);
  const acik = surumler.find((s) => s.id === duran?.acikId) ?? null;
  // Listesi önce girilen taslakta yazılı olan, tabloda boş bırakılanla silinmez.
  const yazi: TaslakYazisi = acik !== null && acik.durum === 'taslak' && acik.ozet === null
    ? { revNo: g.revNo ?? acik.revNo, revTarihi: g.revTarihi ?? acik.revTarihi, neDegisti: g.neDegisti ?? acik.neDegisti } : { revNo: g.revNo, revTarihi: g.revTarihi, neDegisti: g.neDegisti };
  const ozetler = (l: readonly SurumSatiri[]) => l.flatMap((s) => [s.ozet, s.asilOzet]).filter((o) => o !== null);
  const pdf = g.dosyalar.map((d) => uzantiUyar(d.dosyaAdi, 'pdf'));
  const karar = yuklemeKarari(
    { ...yazi, tur: g.tur, ozetler: g.dosyalar.map((d) => d.ozet), pdfVar: pdf.includes(true), ofisVar: pdf.includes(false) },
    duran === null ? null : {
      tur: duran.tur, durum: duran.durum,
      yayinda: duran.revNo === null || duran.yayinTur === null ? null : { revNo: duran.revNo, revTarihi: duran.revTarihi, turler: [duran.yayinTur, duran.yayinAsilTur].filter((t) => t !== null) },
      acik: acik === null || duran.acikDurum === null ? null : { durum: duran.acikDurum, dosyaVar: acik.ozet !== null },
      yayimlanmisOzetler: ozetler(surumler.filter((s) => s.id !== acik?.id)), acikOzetler: acik === null ? [] : ozetler([acik]),
    },
    tesisGunu(new Date()),
  );
  if (karar.yap === 'yazma') return { durum: 'yazilmadi', id: duran?.id ?? null, not: karar.neden };
  if (karar.yap === 'vardi') return { durum: 'vardi', id: duran?.id ?? null, not: 'Aynı dosya bu belgede var.' };
  const id = duran?.id ?? await kisitKorumali(KISITLAR, () => sorgular.belgeEkle(
    db, { numara: g.numara, ad: g.ad, tur: g.tur, bolumId: g.bolumId, gizlilik: null, ...kitle, gozdenGecirme: null, sistemFormu: g.sistemFormu }, k.id,
  ));
  if (duran !== null) await ilerlet(db, k, duran);
  if (karar.yap === 'tamamla' && acik !== null) await taslagiYaz(db, k, id, acik, yazi, g.dosyalar, denetimEki);
  else await taslakEkle(db, k, id, duran?.revNo ?? null, yazi, g.dosyalar, denetimEki);
  return { durum: await yukleneniIlerlet(db, k, id, karar.sonuc), id, not: karar.not };
}

async function yukleneniIlerlet(db: Db, k: Kullanici, id: number, sonuc: Extract<YuklemeKarari, { sonuc: unknown }>['sonuc']): Promise<YonetimYukleCevabi['durum']> {
  const b = await sorgular.belge(db, id);
  if (b?.acikId == null) throw new Error(`Yüklenen belgenin taslağı yok: ${String(id)}`);
  if (sonuc === 'taslak') return 'taslak';
  if (sonuc === 'onay') {
    await sorgular.onayaGonder(db, b.acikId, k.id);
    await onayBekliyorBildir(db, b, b.acikId);
    return 'onayda';
  }
  await onaysizYururluk(db, k, b, b.acikId, sonuc === 'kagittan');
  return 'yururlukte';
}

/* ---------------- Onay ve yayım ---------------- */

// Hazırlayanın kendisi yürürlüğe alır: onay görevi açılmaz, yürürlüğe alan olarak o yazılır. Kâğıttan alınan, günde tek bilgiyle Genel Müdür Yardımcısı'na söylenir.
async function onaysizYururluk(db: Db, k: Kullanici, b: BelgeSatiri, surumId: number, kagittan: boolean): Promise<void> {
  await sorgular.onayaGonder(db, surumId, k.id);
  // Gözden geçirme günü önceki sürüme verilmişti; yenisine taşınmaz.
  if (b.yayinId !== null) await sorgular.gozdenGecirmeYaz(db, b.id, null);
  await sorgular.yayimla(db, b.id, surumId, { numara: b.numara, ad: b.ad, kisiId: k.id, adinaId: null, kagittan });
  if (!kagittan) return;
  const gun = tesisGunu(new Date());
  await kagittanBildir(db, k.id, gun, await sorgular.kagittanSayisi(db, k.id, new Date(tesisGunBasi(gun))));
}

export async function yururlugeAl(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number; kagittan: boolean }): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  const s = await acikTaslak(db, b, g.surumId);
  const yol = onaysizYol(b.tur, b.yayinId !== null);
  if (yol === null || (yol === 'kagittan' && !g.kagittan)) throw yetkiYok(ILETILER.yayimlayamaz);
  if (onaysizYolu(b) === null) throw yetkiYok(ILETILER.geriCevrilmis);
  const ret = gonderimReddi(s, b.revNo, tesisGunu(new Date()));
  if (ret !== null) throw dogrulama(ret.ileti, ret.alan);
  await ilerlet(db, k, b);
  await onaysizYururluk(db, k, b, s.id, yol === 'kagittan');
  return belgeAyrintisi(db, k, id);
}

export async function onayaGonder(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number }): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  if (dogrudanYururluk(b.tur)) throw cakisma(ILETILER.formOnaysiz);
  const s = await acikTaslak(db, b, g.surumId);
  const ret = gonderimReddi(s, b.revNo, tesisGunu(new Date()));
  if (ret !== null) throw dogrulama(ret.ileti, ret.alan);
  await ilerlet(db, k, b);
  await sorgular.onayaGonder(db, s.id, k.id);
  await onayBekliyorBildir(db, b, s.id);
  return belgeAyrintisi(db, k, id);
}

async function onaydakiTaslak(db: Db, b: BelgeSatiri, surumId: number): Promise<SurumSatiri> {
  const s = await acikTaslak(db, b, surumId);
  if (s.durum !== 'onay-bekliyor') throw cakisma(ILETILER.onaydaDegil);
  return s;
}

export async function geriCek(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number }): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  const s = await onaydakiTaslak(db, b, g.surumId);
  await ilerlet(db, k, b);
  await sorgular.taslagaDondur(db, s.id, null);
  await gorevKapat(db, s.id, { sonuc: 'geri-cekildi', kisiId: k.id });
  return belgeAyrintisi(db, k, id);
}

export async function geriCevir(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number; neden: string }): Promise<YonetimBelgesiAyrintisi> {
  const hak = await yayimlamaKapisi(db, k);
  const b = await kilitliBelge(db, id, g.surum);
  const s = await onaydakiTaslak(db, b, g.surumId);
  await ilerlet(db, k, b);
  await sorgular.taslagaDondur(db, s.id, { kisiId: k.id, neden: g.neden });
  await gorevKapat(db, s.id, { sonuc: 'reddedildi', kisiId: k.id, vekaletenId: hak.adinaId });
  await sonucBildir(db, b, { surumId: s.id, surum: b.surum, kisiler: [s.hazirlayanId, s.gonderenId ?? s.hazirlayanId] }, 'geri-cevrildi', k.id);
  return belgeAyrintisi(db, k, id);
}

// Gözden geçirme tarihi yayımda yeniden verilir: eski sürümün tarihi yenisine taşınmaz.
export async function yayimla(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number; gozdenGecirme: string | null }): Promise<YonetimBelgesiAyrintisi> {
  const hak = await yayimlamaKapisi(db, k);
  const b = await kilitliBelge(db, id, g.surum);
  const s = await onaydakiTaslak(db, b, g.surumId);
  await ilerlet(db, k, b);
  await sorgular.gozdenGecirmeYaz(db, id, g.gozdenGecirme);
  await sorgular.yayimla(db, id, s.id, { numara: b.numara, ad: b.ad, kisiId: k.id, adinaId: hak.adinaId });
  await gorevKapat(db, s.id, { sonuc: 'onaylandi', kisiId: k.id, vekaletenId: hak.adinaId });
  await sonucBildir(db, b, { surumId: s.id, surum: b.surum, kisiler: [s.hazirlayanId, s.gonderenId ?? s.hazirlayanId] }, 'yayimlandi', k.id);
  return belgeAyrintisi(db, k, id);
}

export async function yururluktenKaldir(db: Db, k: Kullanici, id: number, g: { neden: string; surum: number }): Promise<YonetimBelgesiAyrintisi> {
  await yayimlamaKapisi(db, k);
  return kaldir(db, k, await kilitliBelge(db, id, g.surum), g.neden);
}
// Formu yürürlüğe alan kaldırır da; öteki belgelerde kaldırmak Genel Müdür Yardımcısı'nda kalır.
export async function formKaldir(db: Db, k: Kullanici, id: number, g: { neden: string; surum: number }): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  if (!dogrudanYururluk(b.tur)) throw yetkiYok(ILETILER.formDegil);
  return kaldir(db, k, b, g.neden);
}
async function kaldir(db: Db, k: Kullanici, b: BelgeSatiri, neden: string): Promise<YonetimBelgesiAyrintisi> {
  if (b.durum === 'kaldirildi') throw cakisma(ILETILER.kaldirildi);
  if (b.durum === 'taslak') throw cakisma(ILETILER.yayimlanmamis);
  if (b.acikId !== null) throw cakisma(ILETILER.acikTaslak);
  await ilerlet(db, k, b);
  await sorgular.belgeKaldir(db, b.id, neden, k.id);
  return belgeAyrintisi(db, k, b.id);
}
