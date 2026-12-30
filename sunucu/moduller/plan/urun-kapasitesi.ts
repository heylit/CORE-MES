import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { AZAMI_OEE_GUNU } from '#paylasilan/sozlesme/oee.ts';
import {
  URUN_KAPASITESI_AY, URUN_KAPASITESI_EN_GERI_AY, URUN_KAPASITESI_EN_ILERI_AY, URUN_PLANI_AY,
  type GizliKaynak, type KapasiteIstasyonu, type PlanAdediCevabi, type PlanAdediGirdisi, type UrunKapasitesiCevabi, type UrunKapasitesiSorgusu,
} from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { AZAMI_TAKVIM_GUNU } from '#paylasilan/sozlesme/vardiya.ts';
import { aySirasi } from '#paylasilan/urun-kapasitesi.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import { istasyonKisileri, istasyonlar, kapasiteKaynaklari, makineler, planAyarlari } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeKullanilabilirMi, malzemeOzeti } from '../malzemeler/disari.ts';
import { istasyonOeeleri } from '../oee/disari.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { calismaTakvimleri, takvimAnahtari, type TakvimKaynagi } from '../vardiya/disari.ts';
import { kayitDegeri, PLANLAMA_ANAHTARI } from './planlama-servis.ts';
import { okumaBellegiyle } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { ayPencereleri, gunEkle, hizOrani, istasyonAylari, kullanilabilirlikOku, takvimParcalari, type AyPenceresi } from './urun-kapasitesi-kurallar.ts';
import { urunTalebi, type HizOranlari, type IstasyonYerleri, type Yetkiler } from './urun-kapasitesi-talep.ts';

const OLCUM_AY = 3;
const biri = (k: Kullanici, l: readonly Islem[]): boolean => l.some((i) => islemVarMi(k, i));

const yetkileri = (k: Kullanici): Yetkiler => ({
  siparis: islemVarMi(k, 'siparisler.oku'), emir: biri(k, KAYNAK_OKUMA.emir), istasyon: biri(k, KAYNAK_OKUMA.istasyon), kisi: biri(k, KAYNAK_OKUMA.kisi),
  rota: biri(k, KAYNAK_OKUMA.rota), malzeme: biri(k, KAYNAK_OKUMA.malzeme), stok: biri(k, KAYNAK_OKUMA.stok), oee: islemVarMi(k, 'oee.oku'),
});

// Ürün kapasite planı (5548): istekte hesaplanır, yazmaz. Talep açık emirlerden ve emri açılmamış sipariş kalemlerinden, kapasite çalışma
// takviminden gelir. Hesap her zaman bu aydan başlar; ilkAy yalnız gösterilen on iki ayın sonunu belirler. Sayfa yetkisini uç denetler, kaynak
// yetkilerini burası: görülemeyen kaynak sıfır sayılmaz, adıyla döner.
export function urunKapasitesi(db: Db, kullanici: Kullanici, sorgu: UrunKapasitesiSorgusu, simdi = Date.now()): Promise<UrunKapasitesiCevabi> {
  return okumaBellegiyle(db, () => hesapla(db, kullanici, sorgu, simdi));
}

async function hesapla(db: Db, kullanici: Kullanici, sorgu: UrunKapasitesiSorgusu, simdi: number): Promise<UrunKapasitesiCevabi> {
  const buAy = tesisGunu(simdi).slice(0, 7);
  const ilkAy = sorgu.ilkAy ?? buAy;
  const kayma = aySirasi(ilkAy) - aySirasi(buAy);
  if (kayma > URUN_KAPASITESI_EN_ILERI_AY) throw dogrulama(`En çok ${String(URUN_KAPASITESI_EN_ILERI_AY)} ay ileri bakılır.`, 'ilkAy');
  if (kayma < -URUN_KAPASITESI_EN_GERI_AY) throw dogrulama(`En çok ${String(URUN_KAPASITESI_EN_GERI_AY)} ay geri bakılır.`, 'ilkAy');
  const aylar = ayPencereleri(buAy, URUN_KAPASITESI_AY + Math.max(0, kayma));
  const yetki = yetkileri(kullanici);
  const etkinlik = sorgu.etkinlik === 'gerceklesen' && yetki.oee ? 'gerceklesen' : 'hedef';
  const kullanilabilirlik = kullanilabilirlikOku(kayitDegeri(await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI)));

  const yerler = await istasyonYerleri(db);
  const oranlar = await hizOranlari(db, kullanici, yerler, etkinlik === 'gerceklesen', simdi);
  // Elle yazılan plan sipariş adedini ele verir: sipariş ve emirleri göremeyene uygulanmaz.
  const planlar = await sorgular.urunPlanlari(db);
  const planGorur = yetki.siparis && yetki.emir;
  const yazanlar = planGorur ? await kisiAdlari(db, planlar.map((p) => p.yazan)) : new Map<number, string>();
  const elle = planGorur ? planlar.map((p) => ({ ...p, yazanAd: yazanlar.get(p.yazan) ?? null })) : [];
  const talep = await urunTalebi(db, { yetki, yerler, oranlar, aySayisi: aylar.length, buAy, elle });
  const kapasiteler = await kapasiteOku(db, yetki, yerler, oranlar, talep.istasyonlar, kullanilabilirlik.oran, aylar, simdi);
  const gizli: GizliKaynak[] = (['siparis', 'emir', 'istasyon', 'rota'] as const).filter((k) => !yetki[k]);
  if (kapasiteler.some((k) => k.neden === 'yetki') && yetki.istasyon) gizli.push('kisi');
  return {
    hesaplanan: new Date(simdi).toISOString(), buAy, ilkAy, aylar: aylar.map((a) => a.ay), etkinlik, gerceklesenAcik: yetki.oee,
    kullanilabilirlik: kullanilabilirlik.oran, varsayilanOran: kullanilabilirlik.varsayilan, gizli, stokGorunur: yetki.stok,
    yazabilir: planYazabilirMi(kullanici, yetki), planGizli: !planGorur && planlar.some((p) => p.aylar.length > 0),
    istasyonlar: kapasiteler, urunler: talep.urunler,
  };
}

// ---------- elle yazılan plan (D2) ----------
const planYazabilirMi = (k: Kullanici, y: Yetkiler): boolean => islemVarMi(k, 'plan.yaz') && y.siparis && y.emir;
// Ürünün bütün planı tek sürümle yazılır. Sipariş ve emirleri göremeyen yazamaz: yazdığının dayandığı sayı yanlış olurdu.
export async function planAdediYaz(db: Db, kullanici: Kullanici, g: PlanAdediGirdisi, simdi = Date.now()): Promise<PlanAdediCevabi> {
  if (!planYazabilirMi(kullanici, yetkileri(kullanici))) throw yetkiYok('Plan adedi yazmak için siparişleri ve üretim emirlerini görme yetkisi de gerekir.');
  const bu = aySirasi(tesisGunu(simdi).slice(0, 7));
  for (const { ay } of g.aylar) {
    const n = aySirasi(ay) - bu;
    if (n < 0) throw dogrulama('Geçmiş aya plan adedi yazılmaz.', 'aylar');
    if (n >= URUN_PLANI_AY) throw dogrulama(`En çok ${String(URUN_PLANI_AY)} ay ileriye plan adedi yazılır.`, 'aylar');
  }
  // Kullanımdan kalkmış kartın planı da siparişten gelene döndürülebilir.
  if (g.aylar.length > 0 && !(await malzemeKullanilabilirMi(db, g.malzemeNo))) throw (await malzemeOzeti(db, g.malzemeNo)) === null ? bulunamadi('Ürün bulunamadı.') : gecersiz('Kart kullanılabilir değil; plan adedi yazılamaz.');
  if (g.aylar.length === 0 && g.surum === null) throw bulunamadi('Bu ürüne plan adedi yazılmamış.');
  const surum = await sorgular.urunPlaniSurumle(db, g.malzemeNo, g.surum, kullanici.id);
  if (surum === null) throw eskiSurum();
  await sorgular.urunPlaniAylariniYaz(db, g.malzemeNo, g.aylar.filter((a) => a.adet > 0 || a.gelen > 0));
  return { surum };
}

// ---------- istasyonlar ----------
const grupla = (l: readonly (readonly [number, number])[]): Map<number, number[]> => {
  const m = new Map<number, number[]>();
  for (const [istasyon, id] of l) m.set(istasyon, [...(m.get(istasyon) ?? []), id]);
  return m;
};
async function istasyonYerleri(db: Db): Promise<IstasyonYerleri> {
  const liste = await istasyonlar(db, { pasiflerDahil: true });
  const tezgahlar = await makineler(db, { pasiflerDahil: true });
  const kisiler = await istasyonKisileri(db);
  const kaynaklar = await kapasiteKaynaklari(db, liste.map((i) => i.id));
  return {
    adlar: new Map(liste.map((i) => [i.id, i.ad])),
    makineler: grupla(tezgahlar.flatMap((m) => (m.istasyonId === null || !m.aktif ? [] : [[m.istasyonId, m.id] as const]))),
    kisiler: grupla(kisiler.map((k) => [k.istasyonId, k.kisiId] as const)),
    makineninki: new Map(tezgahlar.flatMap((m) => (m.istasyonId === null ? [] : [[m.id, m.istasyonId] as const]))),
    kisininki: new Map(kisiler.map((k) => [k.kisiId, k.istasyonId])),
    insanli: new Set([...kaynaklar].flatMap(([id, k]) => (k === 'insan' ? [id] : []))),
    planVerimi: new Map((await planAyarlari(db)).map((a) => [a.istasyonId, Number(a.verimYuzde) / 100])),
  };
}

async function hizOranlari(db: Db, kullanici: Kullanici, yerler: IstasyonYerleri, gerceklesen: boolean, simdi: number): Promise<HizOranlari> {
  const bugun = tesisGunu(simdi);
  // OEE yalnız istenince okunur (yetkisi çağrıdan önce soruldu); son üç ay, tek okumanın gün sınırı içinde.
  const olculer = gerceklesen
    ? new Map((await istasyonOeeleri(db, kullanici, { baslangic: gunEkle(bugun, -Math.min(OLCUM_AY * 30, AZAMI_OEE_GUNU - 1)), bitis: bugun }, simdi)).map((o) => [o.id, o]))
    : new Map<number, never>();
  return (id) => {
    const plan = id === null ? undefined : yerler.planVerimi.get(id);
    return hizOrani(plan !== undefined && plan > 0 ? plan : 1, id === null ? undefined : olculer.get(id), gerceklesen);
  };
}

async function kapasiteOku(
  db: Db, yetki: Yetkiler, yerler: IstasyonYerleri, oranlar: HizOranlari, idler: ReadonlySet<number>, kullanilabilirlik: number, aylar: readonly AyPenceresi[], simdi: number,
): Promise<KapasiteIstasyonu[]> {
  const kaynaklar = new Map<number, TakvimKaynagi[]>();
  for (const id of idler) {
    const insan = yerler.insanli.has(id);
    if (!yetki.istasyon || (insan && !yetki.kisi)) continue;
    kaynaklar.set(id, ((insan ? yerler.kisiler : yerler.makineler).get(id) ?? []).map((k) => ({ tur: insan ? 'kisi' : 'makine', id: k })));
  }
  const hepsi = [...kaynaklar.values()].flat();
  const parcalar: { bas: number; bit: number; takvimler: Awaited<ReturnType<typeof calismaTakvimleri>> }[] = [];
  if (hepsi.length > 0) {
    for (const p of takvimParcalari(tesisGunu(simdi), tesisGunu(aylar.at(-1)!.bit - 1), AZAMI_TAKVIM_GUNU)) {
      parcalar.push({ bas: tesisGunBasi(p.baslangic), bit: tesisGunBasi(gunEkle(p.bitis, 1)), takvimler: await calismaTakvimleri(db, hepsi, p, false, true) });
    }
  }
  const bos = aylar.map(() => null);
  return [...idler].sort((a, b) => a - b).map((id): KapasiteIstasyonu => {
    const insan = yerler.insanli.has(id);
    const o = oranlar(id);
    const l = kaynaklar.get(id);
    const ortak = { id, ad: yerler.adlar.get(id) ?? `İstasyon ${String(id)}`, kaynak: insan ? 'insan' as const : 'makine' as const, hizOrani: o.oran, olcum: o.olcum, olcumSaat: o.olcumSaat };
    if (l === undefined) return { ...ortak, kaynakSayisi: null, takvimsiz: 0, neden: 'yetki', gun: bos, takvimDk: bos, tezgahGun: bos, bosCumartesi: bos, kapasiteDk: bos };
    const okunan = l.map((k) => parcalar.map((p) => ({ takvim: p.takvimler.get(takvimAnahtari(k)) ?? null, parca: p })));
    const paylar = okunan.map((x) => (insan ? x.find((p) => p.takvim !== null)?.takvim?.yuzde ?? 1 : 1));
    const a = istasyonAylari(okunan, paylar, aylar, simdi);
    return {
      ...ortak, kaynakSayisi: l.length, takvimsiz: a.takvimsiz, neden: l.length === 0 ? 'kaynak-yok' : a.takvimsiz === l.length ? 'vardiya-yok' : null,
      gun: a.gun, takvimDk: a.takvimDk, tezgahGun: a.tezgahGun, bosCumartesi: a.bosCumartesi, kapasiteDk: a.takvimDk.map((d) => (d === null ? null : d * kullanilabilirlik)),
    };
  });
}
