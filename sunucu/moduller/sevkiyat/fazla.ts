// 4827: siparişten fazla sevke alınan satış kaleminin özeti, sevkleri ve sonradan "Fazla doğru" kaydı. Fazla saklanmaz; sayım ve onay
// kuralı kayıttan önce sorulan pencerenin kendisidir (fazla-sevk.ts, 4819) ki iki ekran aynı kalemde ayrı sayı söylemesin.
import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { FazlaAyrintisiCevabi, FazlaHareketi, FazlaOzeti, SatisFazlaDogruKomutu } from '#paylasilan/sozlesme/fazla.ts';
import { acikSevkFaturaNolari } from '../finans/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { ayniBildirimler, FAZLA_DEGISTI, FAZLA_YOK } from '../satin-alma/disari.ts';
import { iadeEkli, satirIadeleri, siparisSatiriOzetleri, type SiparisSatiriOzeti } from '../siparisler/disari.ts';
import { emirNolari, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { satirlarinSayilanSevkleri, satisSatirlariniKilitle } from './fazla-sevk.ts';
import { artanFazlalar, fazlaOnayliMi, sevkDuzeltmeEngeli, type ArtanFazla, type SayilanSevk } from './kurallar.ts';
import * as sorgu from './sorgular.ts';

const topla = (l: readonly number[]): number => Math.round(l.reduce((t, x) => t + x, 0) * 10_000) / 10_000;

export interface SatisFazlasi { satir: SiparisSatiriOzeti; ozet: FazlaOzeti; sayilan: SayilanSevk[]; fazlalar: ArtanFazla[]; acik: ArtanFazla[] }
// Fazlası olmayan satır haritada yoktur. Satır sayısından bağımsız, sabit sayıda sorgu.
export async function satisFazlalari(db: Db, satirIdleri: readonly number[]): Promise<Map<number, SatisFazlasi>> {
  const idler = [...new Set(satirIdleri)];
  if (idler.length === 0) return new Map();
  const sayilanlar = await satirlarinSayilanSevkleri(db, idler);
  if (sayilanlar.size === 0) return new Map();
  const satirlar = await siparisSatiriOzetleri(db, [...sayilanlar.keys()]);
  const iadeler = await satirIadeleri(db, [...sayilanlar.keys()]);
  const fazlalilar = [...satirlar.values()].flatMap((satir) => {
    const sayilan = sayilanlar.get(satir.id)!;
    const siparisin = { miktar: satir.miktar, takvim: satir.teslimTakvimi };
    const hedef = iadeEkli(siparisin, iadeler.get(satir.id));
    const fazlalar = artanFazlalar(hedef, sayilan, new Set(sayilan.map((k) => k.id)), siparisin);
    return fazlalar.length === 0 ? [] : [{ satir, sayilan, fazlalar, istenen: hedef.miktar }];
  });
  if (fazlalilar.length === 0) return new Map();
  const onaylar = await sorgu.fazlaOnaylari(db, fazlalilar.map((x) => x.satir.id));
  const birimler = await malzemeOzetleri(db, fazlalilar.map((x) => x.satir.malzemeNo));
  const kisiler = await kisiAdlari(db, [...new Set(onaylar.map((o) => o.kisiId))]);
  return new Map(fazlalilar.map(({ satir, sayilan, fazlalar, istenen }) => {
    const onaylari = onaylar.filter((o) => o.satirId === satir.id);
    const acik = fazlalar.filter((f) => !fazlaOnayliMi(f, onaylari));
    const son = onaylari.at(-1);
    return [satir.id, {
      satir, sayilan, fazlalar, acik,
      ozet: {
        istenen: String(Number(istenen)), gerceklesen: String(topla(sayilan.map((k) => k.adet))), birim: birimler.get(satir.malzemeNo)?.birim ?? 'adet',
        fazla: String(topla(fazlalar.map((f) => f.fazla))), bildirilen: 0, durum: acik.length > 0 ? 'acik' : 'kabul',
        kabul: acik.length > 0 || son === undefined ? null : { kisiAd: kisiler.get(son.kisiId) ?? null, zaman: son.zaman, aciklama: son.aciklama },
      },
    }];
  }));
}
export const satisFazlaOzetleri = async (db: Db, satirIdleri: readonly number[]): Promise<Map<number, FazlaOzeti>> =>
  new Map([...await satisFazlalari(db, satirIdleri)].map(([id, f]) => [id, f.ozet]));

// "Fazla olanlar" süzgeci: sevki tamamlanmış ve kapanmış sipariş de gelir, hata çoğunlukla ondadır.
export async function fazlaliSiparisler(db: Db): Promise<number[]> {
  const { satirIdleri, emirIdleri } = await sorgu.sayilanSevkKaynaklari(db);
  const emirler = emirIdleri.length === 0 ? [] : [...(await uretimEmriOzetleri(db, emirIdleri)).values()];
  const fazlalar = await satisFazlalari(db, [...satirIdleri, ...emirler.flatMap((e) => (e.siparisSatiriId === null ? [] : [e.siparisSatiriId]))]);
  return [...new Set([...fazlalar.values()].map((f) => f.satir.siparisId))];
}

async function sevkHareketleri(db: Db, f: SatisFazlasi): Promise<FazlaHareketi[]> {
  const kalemler = await sorgu.kalemlerGetir(db, f.sayilan.map((k) => k.id));
  const faturalar = new Map<number, string[]>();
  for (const isId of new Set(kalemler.flatMap((k) => (k.isId === null ? [] : [k.isId])))) faturalar.set(isId, await acikSevkFaturaNolari(db, { isId, kalemId: null }));
  const emirler = await emirNolari(db, kalemler.flatMap((k) => (k.uretimEmriId === null ? [] : [k.uretimEmriId])));
  const kisi = (k: sorgu.KalemSatiri): number | null => k.depoKisiId ?? k.sonYazanKisiId;
  const kisiler = await kisiAdlari(db, [...new Set(kalemler.flatMap((k) => kisi(k) ?? []))]);
  const teslimler = new Map(f.sayilan.map((k) => [k.id, f.satir.teslimTakvimi.find((t) => t.id === k.takvimId)?.sira ?? null]));
  return kalemler.map((k): FazlaHareketi => {
    const teslim = teslimler.get(k.id) ?? null;
    const yazan = kisi(k);
    return {
      anahtar: `sevk:${String(k.id)}`, tur: 'sevk', belgeNo: null, malKabulId: null, miktar: String(Number(k.adet)), birim: f.ozet.birim,
      zaman: k.depoZamani ?? k.sonYazanZamani ?? k.hazirZamani, kisiAd: yazan === null ? null : kisiler.get(yazan) ?? null,
      engel: sevkDuzeltmeEngeli(k, k.isId === null ? [] : faturalar.get(k.isId)!),
      sevk: {
        is: k.isId === null || k.isTarih === null || k.isDurumu === null ? null : { id: k.isId, tarih: k.isTarih, durum: k.isDurumu }, cikti: k.depoZamani !== null,
        emirNo: k.uretimEmriId === null ? null : emirler.get(k.uretimEmriId) ?? null,
        teslim: teslim === null ? null : `${String(teslim)}/${String(f.satir.teslimTakvimi.length)}`, ...(k.isId === null && k.tasima === 'biz' ? { bizimArac: true } : {}),
      },
    };
  }).sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman));
}

const BOS: FazlaAyrintisiCevabi = { belgeNo: null, kalemAdi: null, firmaAd: null, ozet: null, hareketler: [], bildirimIdler: [] };
export async function satisFazlaAyrintisi(db: Db, satirId: number): Promise<FazlaAyrintisiCevabi> {
  const f = (await satisFazlalari(db, [satirId])).get(satirId);
  if (f === undefined) return BOS;
  const { satir } = f;
  const kart = (await malzemeOzetleri(db, [satir.malzemeNo])).get(satir.malzemeNo);
  const teslimler = f.fazlalar.flatMap((x) => (x.takvimId === null ? [] : [{
    teslim: `${String(x.sira)}/${String(satir.teslimTakvimi.length)}`, istenen: String(x.hedef), gerceklesen: String(x.simdiki), fazla: String(x.fazla),
  }]));
  return {
    belgeNo: satir.siparisNo, kalemAdi: kart?.ad ?? null, firmaAd: (await firmaAdlari(db, [satir.firmaId])).get(satir.firmaId) ?? null, ozet: f.ozet,
    hareketler: await sevkHareketleri(db, f), ...(teslimler.length === 0 ? {} : { teslimler }), bildirimIdler: f.sayilan.map((k) => k.id),
  };
}

// "Fazla doğru": kişi gördüğü sayıyı kabul eder. Kabul, fazlayı oluşturan son sevk kalemine yazılır: o iş iptal olunca yükü yeni kaleme geçer
// ve kabul düşer, aynı fazla yeniden sevk edilirken yine sorulur. Satır kilidi okumadan önce; arada yazılan sevk görülmeden kabul edilmez.
export async function satisFazlaDogru(db: Db, kisiId: number, g: SatisFazlaDogruKomutu): Promise<FazlaAyrintisiCevabi> {
  await satisSatirlariniKilitle(db, [g.satisSatirId]);
  const f = (await satisFazlalari(db, [g.satisSatirId])).get(g.satisSatirId);
  if (f === undefined || f.acik.length === 0) throw cakisma(FAZLA_YOK);
  if (Number(g.fazla) !== Number(f.ozet.fazla) || !ayniBildirimler(f.sayilan.map((k) => k.id), g.bildirimIdler)) throw cakisma(FAZLA_DEGISTI);
  for (const x of f.acik) {
    const bekleyenId = Math.max(...x.sayilanlar);
    const simdiki = f.sayilan.find((k) => k.id === bekleyenId)!.adet;
    await sorgu.fazlaOnayiEkle(db, {
      bekleyenId, satirId: g.satisSatirId, takvimId: x.takvimId, siparis: x.siparis, onceki: topla([x.simdiki, -simdiki]), simdiki, fazla: x.fazla, kapsanan: x.sayilanlar, kisiId,
      aciklama: g.aciklama === undefined || g.aciklama === '' ? null : g.aciklama,
    });
  }
  return satisFazlaAyrintisi(db, g.satisSatirId);
}
