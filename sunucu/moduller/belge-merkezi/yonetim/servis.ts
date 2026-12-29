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
  YonetimAlCevabi, YonetimAlVerisi, YonetimBelgeleriCevabi, YonetimBelgesiAyrintisi, YonetimBelgesiSatiri, YonetimBilgisi, YonetimKitlesi, YonetimSecenekleri,
} from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_AZAMI_BAYT, YONETIM_BELGESI_TUR_ADLARI } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimSatiri, dosyaTutamagi } from '../../dosya/disari.ts';
import { formBolumleri, formNumarasiVarMi, numaraKilidiAl } from '../../formlar/disari.ts';
import { islemleriTasiyanRoller, kisiAdlari, kisininRolleri, rolIslemiVar, rollerVeBayraklari } from '../../kisiler/disari.ts';
import { gorulenKaynaklar, kaynakTakibi } from '../dis-kaynak/servis.ts';
import { YAYIMLA, adinaYayimlanan, gorevKapat, onayBekliyorBildir, sonucBildir, yayimlayanlar } from './bildirim.ts';
import { ILETILER, almaKarari, ayniKitle, belgeGorur, gonderimReddi, gozdenGecirmeGecti, hazirlamaReddi, hazirlikGorur, kitleSadesi, okuyanGenisler, revSirasiReddi, surumGorur } from './kurallar.ts';
import type { BelgeOkuru, Gorunurluk } from './kurallar.ts';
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
  eksik: gonderimReddi({ revNo: b.acikRevNo, revTarihi: b.acikRevTarihi, neDegisti: b.acikNeDegisti }, b.revNo, tesisGunu(new Date()))?.ileti ?? null,
});

// Okuyan yayımlanan numarayı ve adı görür; bekleyen ad değişikliği hazırlayanındır.
function satir(o: BelgeOkuru, b: BelgeSatiri, bolum: string): YonetimBelgesiSatiri {
  const hazirlik = hazirlikGorur(o);
  return {
    id: b.id, numara: hazirlik ? b.numara : b.yayinNumara ?? b.numara, ad: hazirlik ? b.ad : b.yayinAd ?? b.ad, tur: b.tur, bolumId: b.bolumId, bolum, durum: b.durum,
    kisitli: b.kisitli, revNo: b.revNo, revTarihi: b.revTarihi, yayimlandi: b.yayimlandi, gozdenGecirme: b.gozdenGecirme,
    gozdenGecirmeGecti: gozdenGecirmeGecti(b.gozdenGecirme, b.durum, tesisGunu(new Date())), acik: hazirlik ? acikSurumu(b) : null, surum: b.surum,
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
  return {
    belge: satir(o, b, (await bolumAdlari(db)).get(b.bolumId) ?? ''),
    gizlilik: b.gizlilik,
    gorenRoller: hazirlikGorur(o) ? b.gorenRoller : [],
    kaldirma: b.kaldirildi === null ? null : { neden: b.kaldirmaNedeni ?? '', kaldiran: ad(b.kaldiranId), zaman: b.kaldirildi },
    surumler: surumler.map((s) => {
      const d = bagli.get(s.ozet);
      if (d === undefined) throw new Error(`Yönetim belgesi sürümünün dosyası bağlı değil: ${String(id)} ${String(s.id)}`);
      return {
        id: s.id, durum: s.durum, revNo: s.revNo, revTarihi: s.revTarihi, neDegisti: s.neDegisti, ozet: s.ozet, dosyaAdi: d.ad, boyut: d.boyut,
        hazirlayan: ad(s.hazirlayanId), hazirlandi: s.hazirlandi, gonderen: ad(s.gonderenId), gonderildi: s.gonderildi, geriCeviren: ad(s.geriCevirenId), geriNeden: s.geriNeden,
        yayimlayan: ad(s.yayimlayanId), adina: ad(s.adinaId), yayimlandi: s.yayimlandi,
      };
    }),
    yetki: { hazirlar: o.hazirlar, yayimlar: (await yayimlamaHakki(db, k)) !== null },
    yayimlayanVar: await yayimlayanVarMi(db, o),
  };
}

export async function surumDosyasi(db: Db, k: Kullanici, id: number, surumId: number): Promise<IkiliCevap> {
  const o = await okur(db, k);
  await gorulenBelge(db, o, id);
  const s = await sorgular.surum(db, id, surumId);
  const akis = s === null || !surumGorur(o, s.durum) ? null : await dosyalar.dosyaAkisi(db, kayitAnahtari(id), s.ozet);
  if (akis === null) throw bulunamadi(ILETILER.surumYok);
  return akis;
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

async function dosyayiBagla(db: Db, k: Kullanici, belgeId: number, d: { ozet: string; dosyaAdi: string }): Promise<DenetimSecimi> {
  const bag = await dosyalar.dosyaBagla(db, k, { ozet: d.ozet, kayit: kayitAnahtari(belgeId), ad: d.dosyaAdi, belgeTuru: null }, { turler: ['pdf'], azamiBayt: YONETIM_BELGESI_AZAMI_BAYT });
  return denetimSatiri('bagla', bag);
}

interface TaslakVerisi { revNo: string | null; revTarihi: string | null; neDegisti: string | null; ozet: string; dosyaAdi: string }
async function taslakEkle(db: Db, k: Kullanici, belgeId: number, yayindakiRevNo: string | null, t: TaslakVerisi, denetimEki: DenetimEki): Promise<void> {
  revSirasi(t.revNo, yayindakiRevNo);
  // Bağdan önce bakılır: bağ satırı aynı özette eski sürümün dosya adını ezerdi.
  if ((await sorgular.surumler(db, belgeId)).some((s) => s.ozet === t.ozet)) throw dogrulama(ILETILER.ayniDosya, 'ozet');
  await kisitKorumali(KISITLAR, () => sorgular.surumEkle(db, belgeId, t, k.id));
  denetimEki([await dosyayiBagla(db, k, belgeId, t)]);
}
function revSirasi(revNo: string | null, yayindakiRevNo: string | null): void {
  const ret = revNo === null ? null : revSirasiReddi(revNo, yayindakiRevNo);
  if (ret !== null) throw dogrulama(ret, 'revNo');
}

async function numaraBosOlmali(db: Db, numara: string): Promise<void> {
  if (await formNumarasiVarMi(db, numara)) throw dogrulama(ILETILER.numaraFormda, 'bilgi.numara');
}

export async function belgeEkle(db: Db, k: Kullanici, g: TaslakVerisi & { bilgi: YonetimBilgisi }, denetimEki: DenetimEki): Promise<YonetimBelgesiAyrintisi> {
  await numaraKilidiAl(db);
  await numaraBosOlmali(db, g.bilgi.numara);
  await rolleriDenetle(db, g.bilgi.gorenRoller, 'bilgi.gorenRoller');
  const id = await kisitKorumali(KISITLAR, () => sorgular.belgeEkle(db, g.bilgi, k.id));
  await taslakEkle(db, k, id, null, g, denetimEki);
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
  await taslakEkle(db, k, id, b.revNo, g, denetimEki);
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
  g: { surumId: number; revNo: string | null; revTarihi: string | null; neDegisti: string | null; dosya: { ozet: string; dosyaAdi: string } | null; surum: number }, denetimEki: DenetimEki,
): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  const s = await acikTaslak(db, b, g.surumId);
  revSirasi(g.revNo, b.revNo);
  const yeni = g.dosya !== null && g.dosya.ozet !== s.ozet ? g.dosya : null;
  if (yeni !== null && (await sorgular.surumler(db, id)).some((x) => x.ozet === yeni.ozet)) throw dogrulama(ILETILER.ayniDosya, 'ozet');
  await ilerlet(db, k, b);
  await kisitKorumali(KISITLAR, () => sorgular.taslakYaz(db, s.id, { revNo: g.revNo, revTarihi: g.revTarihi, neDegisti: g.neDegisti, ozet: yeni?.ozet ?? s.ozet }));
  if (yeni !== null) {
    // Çekirdek işlem başına tek denetim eki alır.
    denetimEki([...await dosyaBaginiKaldir(db, id, s.ozet), await dosyayiBagla(db, k, id, yeni)]);
  }
  return belgeAyrintisi(db, k, id);
}

async function dosyaBaginiKaldir(db: Db, id: number, ozet: string): Promise<DenetimSecimi[]> {
  return (await dosyalar.bagKaldir(db, kayitAnahtari(id), ozet)).map((d) => denetimSatiri('kaldir', d));
}

export async function taslakSil(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number }, denetimEki: DenetimEki): Promise<{ belgeSilindi: boolean }> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
  const s = await acikTaslak(db, b, g.surumId);
  await sorgular.surumSil(db, s.id);
  denetimEki(await dosyaBaginiKaldir(db, id, s.ozet));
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
    durum: duran.durum, acikVar: duran.acikId !== null, dosyaVar: (await sorgular.surumler(db, duran.id)).some((s) => s.ozet === g.ozet),
  });
  const id = duran?.id ?? null;
  if (karar.yap === 'alma') return { durum: 'alinmadi', id, not: karar.neden };
  if (karar.yap === 'vardi') return { durum: 'vardi', id, not: 'Aynı dosya bu belgede var.' };
  if (duran === null) {
    const bilgi = { numara: g.numara, ad: g.ad, tur: g.tur, bolumId: g.bolumId, gizlilik: null, ...kitle, gozdenGecirme: null };
    const yeniId = await kisitKorumali(KISITLAR, () => sorgular.belgeEkle(db, bilgi, k.id));
    await taslakEkle(db, k, yeniId, null, { ...g, neDegisti: null }, denetimEki);
    return { durum: 'alindi', id: yeniId, not: null };
  }
  // Dosya adındaki numara yayındakinden büyük değilse boş bırakılır; hazırlayan doğrusunu yazar.
  const revNo = g.revNo !== null && revSirasiReddi(g.revNo, duran.revNo) === null ? g.revNo : null;
  await ilerlet(db, k, duran);
  await taslakEkle(db, k, duran.id, duran.revNo, { ...g, revNo, neDegisti: null }, denetimEki);
  return { durum: 'yeni-surum', id: duran.id, not: `Dosya değişmiş; Rev ${duran.revNo ?? ''} belgesine taslak sürüm eklendi.` };
}

/* ---------------- Onay ve yayım ---------------- */

export async function onayaGonder(db: Db, k: Kullanici, id: number, g: { surumId: number; surum: number }): Promise<YonetimBelgesiAyrintisi> {
  const b = await kilitliBelge(db, id, g.surum);
  hazirlanabilir(b);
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
  const b = await kilitliBelge(db, id, g.surum);
  if (b.durum === 'kaldirildi') throw cakisma(ILETILER.kaldirildi);
  if (b.durum === 'taslak') throw cakisma(ILETILER.yayimlanmamis);
  if (b.acikId !== null) throw cakisma(ILETILER.acikTaslak);
  await ilerlet(db, k, b);
  await sorgular.belgeKaldir(db, id, g.neden, k.id);
  return belgeAyrintisi(db, k, id);
}
