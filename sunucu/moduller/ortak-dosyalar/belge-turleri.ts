import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { aramaSade, basDeseni, icindeDeseni, type KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { KAYIT_ARAMA_EN_KISA, KAYIT_ARAMA_EN_UZUN, kayitYoluMu } from '#paylasilan/sayfa-tanimi.ts';
import type {
  BaglanabilirKayit, BelgeTurleriCevabi, BilgiAlaniGovdesi, BilgiDegeri, BilgiGirdisi, BelgeTuruGovdesi,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { BAGLANABILIR_KAYITLAR } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { ILETILER, adAnahtari, aramaAnahtariniAyir, bilgiReddi } from './kurallar.ts';
import type { AlanTanimi, DegerGirdisi } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4179 a: belge türleri ve ayrıntı alanları. Tanımlar yalnız yöneticinin Ayarlar uçlarından yazılır (4179 madde 2 a); dosyanın
// değerleri klasörde `ekler` düzeyi olanın yazımıdır (çağıran düzeyi denetler).

// Kayıt alanının kaynağı: genel aramanın modül kaynakları kablolama.ts'te bağlanır (modül başka modülü ithal etmez, döngü olur).
// Bağlanmamış tür seçilemez (kayitBulunamadi).
let kaynaklar: () => readonly KayitAramaKaynagi<Db>[] = () => [];
export function kayitBagiKaynaklariKaydet(liste: () => readonly KayitAramaKaynagi<Db>[]): void {
  kaynaklar = liste;
}

const SECIM_SINIRI = 20;
const baglanabilirMi = (t: string): t is BaglanabilirKayit => (BAGLANABILIR_KAYITLAR as readonly string[]).includes(t);

export async function belgeTurleriOku(db: Db): Promise<BelgeTurleriCevabi> {
  const turler = await s.belgeTurleri(db);
  const alanlar = await s.bilgiAlanlari(db);
  return {
    turler,
    alanlar: alanlar.map((a) => ({ ...a, kayitTuru: a.kayitTuru !== null && baglanabilirMi(a.kayitTuru) ? a.kayitTuru : null })),
  };
}

// Dosyaların tür adı ve değerleri tek okumayla kurulur.
export async function bilgileriKur(db: Db, dosyalar: readonly { id: number; belgeTuruId: number | null }[]): Promise<{
  tur: (id: number | null) => { id: number; ad: string } | null; bilgiler: (dosyaId: number) => BilgiDegeri[];
}> {
  const turAdlari = dosyalar.some((d) => d.belgeTuruId !== null) ? new Map((await s.belgeTurleri(db)).map((t) => [t.id, t.ad])) : new Map<number, string>();
  const satirlar = dosyalar.length === 0 ? [] : await s.dosyaBilgileri(db, dosyalar.map((d) => d.id));
  const gruplar = new Map<number, BilgiDegeri[]>();
  for (const b of satirlar) {
    const liste = gruplar.get(b.dosyaId) ?? [];
    const kayit = b.kayitTuru !== null && baglanabilirMi(b.kayitTuru) && b.kayitAnahtari !== null && b.kayitBasligi !== null && b.kayitYolu !== null
      ? { tur: b.kayitTuru, anahtar: b.kayitAnahtari, baslik: b.kayitBasligi, aciklama: b.kayitAciklamasi, yol: b.kayitYolu } : null;
    liste.push({ alanId: b.alanId, metin: b.metin, kayit });
    gruplar.set(b.dosyaId, liste);
  }
  return {
    tur: (id) => (id === null ? null : turAdlari.has(id) ? { id, ad: turAdlari.get(id)! } : null),
    bilgiler: (dosyaId) => gruplar.get(dosyaId) ?? [],
  };
}

// Kayıt kişinin kendi aramasıyla, kaynağın kendi yetki listesiyle yeniden bulunur: kişi göremediği kaydı bağlayamaz, istemcinin
// yazdığı başlık ya da adres saklanmaz.
async function kaydiBul(db: Db, kullanici: Kullanici, tur: string, anahtar: string, baslik: string): Promise<{ baslik: string; aciklama: string | null; yol: string; anahtar: string } | null> {
  const kaynak = kaynaklar().find((k) => k.tur === tur);
  if (kaynak === undefined || !kaynak.yetki.some((i) => kullanici.islemler.includes(i))) return null;
  const q = baslik.slice(0, KAYIT_ARAMA_EN_UZUN);
  const sonuclar = await kaynak.ara(db, {
    q, sade: aramaSade(q), icindeDeseni: icindeDeseni(q), basDeseni: basDeseni(q), sinir: SECIM_SINIRI, kullanici: { id: kullanici.id, islemler: kullanici.islemler },
  });
  const bulunan = sonuclar.find((r) => r.anahtar === anahtar);
  if (bulunan === undefined || !kayitYoluMu(bulunan.yol) || bulunan.yol.length > 300 || bulunan.baslik.trim() === '') return null;
  // Yalnız başlık saklanır (4179 madde 3 a): açıklama müşteri, tedarikçi ya da durum taşır ve dosyayı gören herkese gitmemeli.
  return { baslik: bulunan.baslik.trim().slice(0, 200), aciklama: null, yol: bulunan.yol, anahtar: bulunan.anahtar };
}

// Kayıt alanının seçicisi: kaynak sonuçları ortak seçici biçimine çevrilir. Anahtarı sayı olmayan kayıt seçilemez (seçici sayı
// kimlik taşır); kısa sorgu boş döner (genel aramayla aynı alt sınır).
export async function kayitSecimi(db: Db, kullanici: Kullanici, tur: BaglanabilirKayit, q: string): Promise<{
  sonuclar: { id: number; kod: string; ad: string; aktif: boolean; ust: null }[]; dahaVar: boolean;
}> {
  const kaynak = kaynaklar().find((k) => k.tur === tur);
  const metin = q.trim().slice(0, KAYIT_ARAMA_EN_UZUN);
  if (kaynak === undefined || !kaynak.yetki.some((i) => kullanici.islemler.includes(i)) || metin.length < KAYIT_ARAMA_EN_KISA) return { sonuclar: [], dahaVar: false };
  const sonuclar = await kaynak.ara(db, {
    q: metin, sade: aramaSade(metin), icindeDeseni: icindeDeseni(metin), basDeseni: basDeseni(metin), sinir: SECIM_SINIRI,
    kullanici: { id: kullanici.id, islemler: kullanici.islemler },
  });
  return {
    sonuclar: sonuclar.filter((r) => /^[1-9][0-9]{0,9}$/.test(r.anahtar) && kayitYoluMu(r.yol) && r.baslik.trim() !== '')
      .map((r) => ({ id: Number(r.anahtar), kod: r.baslik.trim(), ad: r.aciklama?.trim() ?? '', aktif: true, ust: null })),
    dahaVar: false,
  };
}
// Girdi denetlenir ve yazılacak satırlara çevrilir; dosya kilitli ve düzeyi denetlenmiş olmalıdır.
export async function bilgiHazirla(
  db: Db, kullanici: Kullanici, oncekiTurId: number | null, girdi: BilgiGirdisi,
): Promise<{ belgeTuruId: number | null; degerler: s.BilgiYazimi[] }> {
  const turler = await s.belgeTurleri(db);
  const alanSatirlari = await s.bilgiAlanlari(db);
  const tur = girdi.belgeTuruId === null ? null : turler.find((t) => t.id === girdi.belgeTuruId) ?? null;
  if (girdi.belgeTuruId !== null && tur === null) throw dogrulama(ILETILER.belgeTuruYok, 'belgeTuruId');
  const alanlar = new Map<number, AlanTanimi>(alanSatirlari.map((a) => [a.id, a]));
  const ayrik = girdi.degerler.map((d) => ({ d, a: d.kayit === undefined ? null : aramaAnahtariniAyir(d.kayit.anahtar) }));
  const denetim: DegerGirdisi[] = ayrik.map(({ d, a }) => ({ alanId: d.alanId, metin: d.metin, kayitTuru: d.kayit === undefined ? undefined : a?.tur ?? '' }));
  const ret = bilgiReddi(tur, oncekiTurId, girdi.belgeTuruId, alanlar, denetim);
  if (ret !== null) throw dogrulama(ILETILER[ret.neden], 'alanId' in ret ? `alan-${ret.alanId}` : 'belgeTuruId');
  const degerler: s.BilgiYazimi[] = [];
  for (const { d, a } of ayrik) {
    if (d.kayit === undefined) {
      degerler.push({ alanId: d.alanId, metin: d.metin ?? null, kayitTuru: null, kayitAnahtari: null, kayitBasligi: null, kayitAciklamasi: null, kayitYolu: null });
      continue;
    }
    const k = a === null ? null : await kaydiBul(db, kullanici, a.tur, a.kayit, d.kayit.baslik);
    if (k === null || a === null) throw dogrulama(ILETILER.kayitBulunamadi, `alan-${d.alanId}`);
    degerler.push({ alanId: d.alanId, metin: null, kayitTuru: a.tur, kayitAnahtari: k.anahtar, kayitBasligi: k.baslik, kayitAciklamasi: k.aciklama, kayitYolu: k.yol });
  }
  return { belgeTuruId: girdi.belgeTuruId, degerler };
}

const TUR_KISITLARI = { ortak_dosyalar_belge_turu_ad_tekil: { ileti: ILETILER.belgeTuruAdiVar, alan: 'ad' } };
const ALAN_KISITLARI = { ortak_dosyalar_bilgi_alani_ad_tekil: { ileti: ILETILER.bilgiAlaniAdiVar, alan: 'ad' } };

async function turAlanlariniDenetle(db: Db, govde: BelgeTuruGovdesi): Promise<void> {
  const alanlar = new Map((await s.bilgiAlanlari(db)).map((a) => [a.id, a]));
  for (const a of govde.alanlar) {
    const tanim = alanlar.get(a.alanId);
    if (tanim === undefined) throw dogrulama(ILETILER.bilgiAlaniYok, 'alanlar');
    if (!tanim.etkin) throw dogrulama(ILETILER.kapaliAlan, 'alanlar');
  }
}

export async function belgeTuruAc(db: Db, govde: BelgeTuruGovdesi): Promise<BelgeTurleriCevabi> {
  await turAlanlariniDenetle(db, govde);
  const ad = govde.ad.trim();
  const id = await kisitKorumali(TUR_KISITLARI, () => s.belgeTuruEkle(db, ad, adAnahtari(ad), govde.etkin));
  await s.turAlanlariniYaz(db, id, govde.alanlar);
  return belgeTurleriOku(db);
}

export async function belgeTuruDuzenle(db: Db, id: number, surum: number, govde: BelgeTuruGovdesi): Promise<BelgeTurleriCevabi> {
  if (!(await s.belgeTuruVarMi(db, id))) throw bulunamadi(ILETILER.belgeTuruYok);
  await turAlanlariniDenetle(db, govde);
  const ad = govde.ad.trim();
  await kisitKorumali(TUR_KISITLARI, () => surumluGuncelle({
    guncelle: () => s.belgeTuruYaz(db, id, surum, ad, adAnahtari(ad), govde.etkin),
    varMi: () => s.belgeTuruVarMi(db, id),
    bulunamadiIletisi: ILETILER.belgeTuruYok,
  }));
  await s.turAlanlariniYaz(db, id, govde.alanlar);
  return belgeTurleriOku(db);
}

const alanYazimi = (g: BilgiAlaniGovdesi) => {
  const ad = g.ad.trim();
  return { ad, adAnahtari: adAnahtari(ad), tur: g.tur, kayitTuru: g.tur === 'kayit' ? g.kayitTuru : null, secenekler: g.tur === 'liste' ? g.secenekler : [], etkin: g.etkin };
};

export async function bilgiAlaniAc(db: Db, govde: BilgiAlaniGovdesi): Promise<BelgeTurleriCevabi> {
  await kisitKorumali(ALAN_KISITLARI, () => s.bilgiAlaniEkle(db, alanYazimi(govde)));
  return belgeTurleriOku(db);
}

export async function bilgiAlaniDuzenle(db: Db, id: number, surum: number, govde: BilgiAlaniGovdesi): Promise<BelgeTurleriCevabi> {
  const onceki = (await s.bilgiAlanlari(db)).find((a) => a.id === id);
  if (onceki === undefined) throw bulunamadi(ILETILER.bilgiAlaniYok);
  const yeni = alanYazimi(govde);
  // Kullanılan alanın türü ve kayıt türü değişmez: eski değerler yeni türe uymaz. Ad, seçenek ve açık/kapalı değişir.
  if ((onceki.tur !== yeni.tur || onceki.kayitTuru !== yeni.kayitTuru) && await s.alanKullaniliyorMu(db, id)) throw dogrulama(ILETILER.alanTuruDegismez, 'tur');
  await kisitKorumali(ALAN_KISITLARI, () => surumluGuncelle({
    guncelle: () => s.bilgiAlaniYaz(db, id, surum, yeni),
    varMi: () => s.bilgiAlaniVarMi(db, id),
    bulunamadiIletisi: ILETILER.bilgiAlaniYok,
  }));
  return belgeTurleriOku(db);
}
