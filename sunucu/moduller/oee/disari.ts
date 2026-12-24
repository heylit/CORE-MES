import type { Db } from '#cekirdek/db.ts';
import { dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ARKON_SEKME_KAPILARI } from '#paylasilan/arkon-sekmeleri.ts';
import { oeeSorgusu } from '#paylasilan/sozlesme/oee.ts';
import type { OeeCevabi, OeeSorgusu } from '#paylasilan/sozlesme/oee.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { oee } from './servis.ts';

// sayilan: istasyonun bütün makinelerinin adedi. İstasyonun kendi adedi orana aittir; verisi eksik ya da vardiyası girilmemiş makineyi içermez.
export type IstasyonOeesi = OeeCevabi['istasyonlar'][number] & { sayilan: { saglam: number; hurda: number } };

// Uç dışından çağrılır (saat): `GET /oee` ucunun verdiği oee.oku denetimi ve sorgu sınırları burada yapılır; iş merkezi kapsamı
// ve maliyet gizleme oee() içindedir.
export async function istasyonOeeleri(db: Db, kullanici: Kullanici, sorgu: OeeSorgusu, simdi = Date.now()): Promise<IstasyonOeesi[]> {
  const c = await denetimliOee(db, kullanici, sorgu, simdi);
  return c.istasyonlar.map((i) => {
    const makineler = c.makineler.filter((m) => m.istasyonId === i.id);
    return { ...i, sayilan: { saglam: makineler.reduce((t, m) => t + m.saglam, 0), hurda: makineler.reduce((t, m) => t + m.hurda + m.red, 0) } };
  });
}

export type MakineOeesi = OeeCevabi['makineler'][number];

// Makine düzeyi (SmartES'in kendi OEE'siyle yan yana gösterim, kart 3174); denetim, sınır ve kapsam istasyonOeeleri ile aynıdır.
export async function makineOeeleri(db: Db, kullanici: Kullanici, sorgu: OeeSorgusu, simdi = Date.now()): Promise<MakineOeesi[]> {
  return (await denetimliOee(db, kullanici, sorgu, simdi)).makineler;
}

// Üretim panosu (4714): Pano'yu gören, OEE sayfasını görmese de bugünün oranlarını görür (Pano bunu bugün de gösterir). Kapı Pano'nunkidir;
// yalnız dört oran döner: süre, adet, maliyet, kişi payı ve duruş nedeni dönmez. Pano işlemi olmayana null.
export interface PanoOranlari { oee: number | null; kullanilabilirlik: number | null; performans: number | null; kalite: number | null }
export async function panoOeesi(db: Db, kullanici: Kullanici, simdi = Date.now()): Promise<{ tesis: PanoOranlari; vardiyasiz: number; makineler: (PanoOranlari & { makineId: number; kararBekleyen: number })[] } | null> {
  if (![ARKON_SEKME_KAPILARI.pano.islem, ...ARKON_SEKME_KAPILARI.pano.veya].some((i) => kullanici.islemler.includes(i))) return null;
  const bugun = tesisGunu(simdi);
  const c = await oee(db, kullanici, { baslangic: bugun, bitis: bugun }, simdi);
  const oranlar = (o: PanoOranlari): PanoOranlari => ({ oee: o.oee, kullanilabilirlik: o.kullanilabilirlik, performans: o.performans, kalite: o.kalite });
  return { tesis: oranlar(c.tesis), vardiyasiz: c.makineler.filter((m) => !m.vardiyaTanimli).length, makineler: c.makineler.map((m) => ({ makineId: m.id, kararBekleyen: m.kararBekleyen, ...oranlar(m) })) };
}

async function denetimliOee(db: Db, kullanici: Kullanici, sorgu: OeeSorgusu, simdi: number): Promise<OeeCevabi> {
  if (!kullanici.islemler.includes('oee.oku')) throw yetkiYok();
  const s = oeeSorgusu.safeParse(sorgu);
  if (!s.success) throw dogrulama(s.error.issues[0]?.message ?? 'Aralık geçersiz.', 'bitis');
  return oee(db, kullanici, s.data, simdi);
}

// Kablolama kancası (4400): geçişli makinelerin tezgâh dilimleri tezgah-baglantisi'nden (üst kat, ADR 0006).
export { tezgahCalismaCozucusuKaydet, type TezgahCalismaCozucusu, type TezgahCalismaAraliklari } from './servis.ts';
