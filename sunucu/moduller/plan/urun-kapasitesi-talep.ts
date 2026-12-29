import type { Db } from '#cekirdek/db.ts';
import type { KapasiteOperasyonu, KapasiteUrunu } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { operasyonTipleri } from '../istasyonlar/disari.ts';
import { numuneAdetleri } from '../kalite-merkezi/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { durumRevizyonlari, yururluktekiRevizyonIdleri, type DurumRotaAdimi } from '../rota/disari.ts';
import { siparisDepoCikislari } from '../sevkiyat/disari.ts';
import { uretilecekKalemler, type UretilecekKalem } from '../siparisler/disari.ts';
import { malzemeStokDurumlari } from '../stok/disari.ts';
import {
  acikAdimKalanlari, emirlerinDugumleri, emirlerinProjeleri, emirSonlari, projelerinBagsizBitmisEmirleri, rotasizIsEmirleri, siparisSatirlarininEmirTakvimleri, siparisSatirlarininGelirEmirleri,
  siparisSatirlarininGelirTelafileri, type PlanIsEmri,
} from '../uretim-emirleri/disari.ts';
import { planNumunesi, type PlanNumunesi } from './kurallar.ts';
import { aqlNumuneleri, planlanacakIsler } from './servis.ts';
import {
  acilmamisTeslimler, ayYeri, emrinKarsiladigi, fireliAdet, hazirlikKaldi, islenecekAdet, teslimleriDus, urunKarsiligi, yukDakikasi, type AcilmamisTeslim, type hizOrani,
} from './urun-kapasitesi-kurallar.ts';

export interface Yetkiler { siparis: boolean; emir: boolean; istasyon: boolean; kisi: boolean; rota: boolean; malzeme: boolean; stok: boolean; oee: boolean }
export interface IstasyonYerleri {
  adlar: ReadonlyMap<number, string>;
  makineler: ReadonlyMap<number, number[]>;
  kisiler: ReadonlyMap<number, number[]>;
  makineninki: ReadonlyMap<number, number>;
  kisininki: ReadonlyMap<number, number>;
  insanli: ReadonlySet<number>;
  planVerimi: ReadonlyMap<number, number>;
}
export type HizOranlari = (istasyonId: number | null) => ReturnType<typeof hizOrani>;
const sayi = (x: string | null | undefined): number | null => (x == null ? null : Number(x));

interface Op extends Omit<KapasiteOperasyonu, 'birimDk'> { islemeAdedi: number; islemeDk: number; sira: number }
interface Urun extends Omit<KapasiteUrunu, 'kod' | 'ad' | 'serbestStok' | 'oplar'> { oplar: Map<string, Op>; rotali: Map<number, Op> }
interface YeniYuk { op: Op; adet: number; dk: number | null; isleme: number }

export interface TalepGirdisi { yetki: Yetkiler; yerler: IstasyonYerleri; oranlar: HizOranlari; aySayisi: number; buAy: string }
// Açık emirlerin ve emri açılmamış sipariş kalemlerinin ürün, operasyon ve ay başına adedi ile istasyon dakikası.
export async function urunTalebi(db: Db, { yetki, yerler, oranlar, aySayisi, buAy }: TalepGirdisi): Promise<{ istasyonlar: ReadonlySet<number>; urunler: KapasiteUrunu[] }> {
  const istasyonIdleri = new Set<number>();
  const urunHaritasi = new Map<number, Urun>();

  async function oku(): Promise<void> {
    const isler = await planlanacakIsler(db, { taslakDahil: true });
    // Açık adım kümesi Kokpit'inkidir; taslak yalnız adıyla söylenir.
    const acik = isler.filter((i) => i.durum !== 'taslak');
    const projeEmirleri = acik.filter((i) => i.siparisSatiriId == null);
    const kalanIs = await kalanIsiOku(acik);
    if (yetki.siparis) await kalemleriOku(await emirlerinProjeleri(db, projeEmirleri.map((i) => i.uretimEmriId)), projeEmirleri, kalanIs);
    await rotalariOku([...new Set([...acilmamis.keys(), ...(yetki.emir ? acik.map((i) => i.malzemeNo) : [])])]);
    if (yetki.emir) await emirleriOku(acik, kalanIs, isler.filter((i) => i.durum === 'taslak' && i.siparisSatiriId == null));
    if (yetki.siparis) await acilmamisiYaz();
  }

  const acilmamis = new Map<number, { satirId: number; teslimler: AcilmamisTeslim[]; taslak: number }[]>();

  // Açık emirlerin adım adım ve bütün olarak kalan işi (ürün adedi).
  async function kalanIsiOku(acik: readonly PlanIsEmri[]) {
    const sonlar = await emirSonlari(db);
    const emirler = new Map<number, PlanIsEmri[]>();
    for (const i of acik) emirler.set(i.uretimEmriId, [...(emirler.get(i.uretimEmriId) ?? []), i]);
    const idler = [...new Set([...emirler.keys(), ...sonlar.map((s) => s.uretimEmriId)])];
    const kalanlar = await acikAdimKalanlari(db, idler);
    const dugumler = await emirlerinDugumleri(db, idler);
    const adim = (i: PlanIsEmri) => {
      const adimAdedi = i.adimAdedi ?? i.adet;
      const kalan = Math.max(0, kalanlar.get(i.id)?.kalan ?? adimAdedi);
      const dugum = dugumler.get(i.uretimEmriId)?.get(i.opNo);
      return { adimAdedi, kalan, dugum, karsilik: urunKarsiligi({ kalan, adimAdedi, adet: i.adet, carpan: Number(dugum?.birimCarpani ?? 1) || 1 }) };
    };
    const emir = (id: number) => {
      const adimlar = emirler.get(id) ?? [];
      const sonu = sonlar.filter((s) => s.uretimEmriId === id);
      const adet = Math.max(0, ...sonu.map((s) => Math.min(s.adet, kalanlar.get(s.isEmriId)?.kalan ?? s.adet)), ...adimlar.map((i) => adim(i).karsilik));
      return { adimlar, bas: adimlar[0] ?? sonu[0]!, adet };
    };
    return { idler, adim, emir };
  }
  type KalanIs = Awaited<ReturnType<typeof kalanIsiOku>>;

  async function kalemleriOku(projeler: ReadonlyMap<number, number>, projeEmirleri: readonly PlanIsEmri[], kalanIs: KalanIs): Promise<void> {
    const acikKalemler = await uretilecekKalemler(db);
    const bitmisler = await projelerinBagsizBitmisEmirleri(db, [...new Set(acikKalemler.flatMap((k) => (k.projeId === null ? [] : [k.projeId])))]);
    // Biten bağsız emir önce projenin kapanmış siparişini karşılamış sayılır; yoksa eski üretim yeni siparişin talebini gizlerdi.
    const kapanan = bitmisler.length === 0 ? [] : await uretilecekKalemler(db, [...new Set(bitmisler.map((e) => e.projeId))]);
    const kalemler = [...kapanan, ...acikKalemler];
    const idler = kalemler.map((k) => k.siparisSatiriId);
    const emirler = await siparisSatirlarininGelirEmirleri(db, idler);
    const telafiler = await siparisSatirlarininGelirTelafileri(db, idler);
    const takvimler = new Map((await siparisSatirlarininEmirTakvimleri(db, idler)).map((t) => [t.emirId, t.takvimId]));
    const sevkler = new Map<number, { takvimId: number | null; adet: number }[]>();
    for (const c of await siparisDepoCikislari(db, idler, [])) {
      if (c.satisSiparisSatiriId !== null) sevkler.set(c.satisSiparisSatiriId, [...(sevkler.get(c.satisSiparisSatiriId) ?? []), { takvimId: c.satisTakvimId, adet: Number(c.adet) }]);
    }
    const acik = new Map(kalemler.map((k) => [k.siparisSatiriId, acilmamisTeslimler({
      miktar: k.miktar, termin: k.termin, takvim: k.takvim, telafiler: telafiler.get(k.siparisSatiriId) ?? [], sevkler: sevkler.get(k.siparisSatiriId) ?? [],
      emirler: (emirler.get(k.siparisSatiriId) ?? []).map((e) => ({ ...e, takvimId: takvimler.get(e.emirId) ?? null })),
    })]));
    // Projeye bağlı, kalemi boş emir projenin aynı üründeki kalemini karşılar; yoksa aynı parça iki kez sayılırdı.
    const projeAdedi = new Map<string, number>(), uretilenAdet = new Map<string, number>(), bitmisAdedi = new Map<string, number>();
    for (const e of bitmisler) {
      const a = `${String(e.projeId)}|${String(e.malzemeNo)}`;
      bitmisAdedi.set(a, (bitmisAdedi.get(a) ?? 0) + emrinKarsiladigi({ ...e, takvimId: null }, e.telafiler));
    }
    for (const e of new Map(projeEmirleri.map((i) => [i.uretimEmriId, i])).values()) {
      const proje = projeler.get(e.uretimEmriId);
      if (proje === undefined || e.emirTuru === 'telafi' || e.emirTuru === 'rework') continue;
      const a = `${String(proje)}|${String(e.malzemeNo)}`;
      projeAdedi.set(a, (projeAdedi.get(a) ?? 0) + e.adet);
      uretilenAdet.set(a, (uretilenAdet.get(a) ?? 0) + Math.max(0, e.adet - kalanIs.emir(e.uretimEmriId).adet));
    }
    const kalemAnahtari = (k: UretilecekKalem): string => `${String(k.projeId)}|${String(k.malzemeNo)}`;
    const teslimleri = (l: readonly UretilecekKalem[], a: string): AcilmamisTeslim[] => l.filter((k) => kalemAnahtari(k) === a)
      .flatMap((k) => acik.get(k.siparisSatiriId)!.teslimler).sort((x, y) => (x.termin ?? '9999').localeCompare(y.termin ?? '9999'));
    // Kalemden depodan çıkan adet kalemden zaten düştü; projenin ürettiğinden çıkmış sayılır ve bir de emirden düşülmez. Üretilmemiş adet sevk edilmiş olamaz.
    const cikan = new Map<string, number>();
    for (const k of kalemler) {
      const adet = Math.min(k.miktar, (sevkler.get(k.siparisSatiriId) ?? []).reduce((t, x) => t + x.adet, 0));
      if (adet > 0) cikan.set(kalemAnahtari(k), (cikan.get(kalemAnahtari(k)) ?? 0) + adet);
    }
    const cikandanAl = (a: string, enCok: number): number => {
      const n = Math.min(cikan.get(a) ?? 0, enCok);
      cikan.set(a, (cikan.get(a) ?? 0) - n);
      return n;
    };
    for (const [a, adet] of bitmisAdedi) teslimleriDus([...teslimleri(kapanan, a), ...teslimleri(acikKalemler, a)], adet - cikandanAl(a, adet));
    for (const [a, adet] of projeAdedi) teslimleriDus(teslimleri(acikKalemler, a), adet - cikandanAl(a, uretilenAdet.get(a) ?? 0));
    for (const k of acikKalemler) {
      const a = acik.get(k.siparisSatiriId)!;
      const teslimler = a.teslimler.filter((t) => t.adet > 0);
      if (teslimler.length === 0) continue;
      const taslak = Math.min(a.taslak, teslimler.reduce((t, x) => t + x.adet, 0));
      acilmamis.set(k.malzemeNo, [...(acilmamis.get(k.malzemeNo) ?? []), { satirId: k.siparisSatiriId, teslimler, taslak }]);
    }
  }

  const sifir = (): number[] => Array.from({ length: aySayisi }, () => 0);

  function urunAc(id: number): Urun {
    const var_ = urunHaritasi.get(id);
    if (var_ !== undefined) return var_;
    const u: Urun = {
      id, emirli: sifir(), acilmamis: sifir(), gecikmis: 0, terminsiz: 0, sonraki: 0, taslak: 0, elleTaslak: 0, rotasizEmir: 0, rotaYok: false, altParcali: 0,
      oplar: new Map(), rotali: new Map(),
    };
    urunHaritasi.set(id, u);
    return u;
  }

  const rotalar = new Map<number, DurumRotaAdimi[]>();
  const altParcalilar = new Set<number>();
  async function rotalariOku(urunler: readonly number[]): Promise<void> {
    if (!yetki.rota || urunler.length === 0) return;
    // Sipariş açılışı seri emri ürünün Standart rotasının yürürlükteki revizyonundan açar; emri açılmamış adet de ondan sayılır.
    for (const r of await durumRevizyonlari(db, urunler)) if (r.durum === 'yururlukte') rotalar.set(r.malzemeId, r.adimlar);
    const bilesenler = [...new Set([...rotalar.values()].flatMap((l) => l.flatMap((a) => a.bilesenler.map((b) => b.malzemeId))))];
    const uretilen = bilesenler.length === 0 ? new Map<number, number>() : await yururluktekiRevizyonIdleri(db, bilesenler);
    for (const [urun, adimlar] of rotalar) {
      if (adimlar.some((a) => a.bilesenler.some((b) => uretilen.has(b.malzemeId)))) altParcalilar.add(urun);
      const u = urunAc(urun);
      adimlar.forEach((a, sira) => {
        const fason = a.kaynak?.tur === 'fason' || a.kontrolDisi;
        const istasyonId = fason ? null : istasyonu(a.kaynak?.tur === 'istasyon' ? a.kaynak.id : null, a.kaynak);
        const op = opAc(u, {
          anahtar: `r${String(a.operasyonId ?? `s${String(a.opNo)}`)}|${String(istasyonId)}`, opNo: a.opNo, ad: a.ad, tur: 'rota', istasyonId, fason, terminGun: fason ? a.terminGun : null,
          dkAdet: fason ? null : sayi(a.birimSureDk), ayarDk: fason ? null : sayi(a.ayarSuresiDk), cevrimdeParca: a.cevrimdeParca, sira,
        });
        u.rotali.set(sira, op);
      });
    }
  }

  function opAc(u: Urun, o: Omit<Op, 'adet' | 'yukDk' | 'suresizAdet' | 'islemeAdedi' | 'islemeDk'>): Op {
    const var_ = u.oplar.get(o.anahtar);
    if (var_ !== undefined) return var_;
    const op: Op = { ...o, adet: sifir(), yukDk: sifir(), suresizAdet: 0, islemeAdedi: 0, islemeDk: 0 };
    u.oplar.set(o.anahtar, op);
    if (op.istasyonId !== null) istasyonIdleri.add(op.istasyonId);
    return op;
  }

  // İş emrinin istasyonu emir açılırken yazılır; yazılmamışsa atanmış makinenin ya da kişinin istasyonudur.
  function istasyonu(istasyonId: number | null, kaynak: { tur: string; id: number | null } | null): number | null {
    if (istasyonId !== null) return istasyonId;
    if (kaynak === null || kaynak.id === null) return null;
    return (kaynak.tur === 'makine' ? yerler.makineninki.get(kaynak.id) : kaynak.tur === 'kisi' ? yerler.kisininki.get(kaynak.id) : undefined) ?? null;
  }

  // Talebi ayına yazar; ayı olmayan adet ayrı sayılır, yükü hiçbir aya girmez.
  function yaz(u: Urun, tur: 'emirli' | 'acilmamis', termin: string | null, adet: number, yukler: readonly YeniYuk[]): void {
    const yer = ayYeri(termin, buAy, aySayisi);
    if (yer.tur !== 'ay') { u[yer.tur] += adet; return; }
    u[tur][yer.sira]! += adet;
    if (yer.gecikmis) u.gecikmis += adet;
    for (const y of yukler) {
      if (y.adet <= 0 && (y.dk ?? 0) <= 0) continue;
      if (y.op.fason) { y.op.adet[yer.sira]! += y.adet; continue; }
      if (y.dk === null) { y.op.suresizAdet += y.adet; continue; }
      y.op.adet[yer.sira]! += y.adet;
      y.op.yukDk[yer.sira]! += y.dk;
      y.op.islemeAdedi += y.adet;
      y.op.islemeDk += y.isleme;
    }
  }

  async function emirleriOku(acik: readonly PlanIsEmri[], kalanIs: KalanIs, elleTaslaklar: readonly PlanIsEmri[]): Promise<void> {
    const numuneler = new Map([...await aqlNumuneleri(db, acik)].map(([id, x]) => [id, planNumunesi(x.n, x.N, x.basamaklar)] as const));
    for (const id of kalanIs.idler) {
      const { adimlar, bas, adet } = kalanIs.emir(id);
      const u = urunAc(bas.malzemeNo);
      const yukler = adimlar.map((i): YeniYuk => {
        const { adimAdedi, kalan, dugum, karsilik } = kalanIs.adim(i);
        const istasyonId = istasyonu(i.istasyonId ?? null, i.kaynak);
        const op = emirOpu(u, i, istasyonId, dugum !== undefined && dugum.malzemeNo !== i.malzemeNo);
        const sure = { ayarDk: sayi(i.ayarSuresiDk), dkAdet: sayi(i.birimSureDk), cevrimdeParca: i.cevrimdeParca ?? 1, hizOrani: oranlar(istasyonId).oran };
        const islenecek = islenecekAdet(kalan, adimAdedi, numuneler.get(i.id));
        const hazirlik = kalan > 0 && hazirlikKaldi({ ...i, calisiyor: i.adimDurumu === 'calisiyor', islenen: adimAdedi - kalan });
        return { op, adet: karsilik, dk: yukDakikasi(sure, islenecek, hazirlik), isleme: yukDakikasi(sure, islenecek, false) ?? 0 };
      });
      yaz(u, 'emirli', bas.teslim, adet, yukler);
    }
    for (const e of new Map(elleTaslaklar.map((i) => [i.uretimEmriId, i])).values()) urunAc(e.malzemeNo).elleTaslak += e.adet;
    for (const e of new Map((await rotasizIsEmirleri(db)).map((i) => [i.uretimEmriId, i])).values()) urunAc(e.malzemeNo).rotasizEmir += e.adet;
  }

  // Emrin adımı bugünkü rotanın aynı operasyonu ve istasyonuysa o satıra yazılır; değilse kendi satırını açar.
  function emirOpu(u: Urun, i: PlanIsEmri, istasyonId: number | null, altParca: boolean): Op {
    const ek = i.tur !== undefined && i.tur !== 'rota';
    const kimlik = ek || altParca ? null : i.operasyonId ?? null;
    const rotadaki = kimlik === null ? undefined : [...u.oplar.values()].find((o) => o.tur === 'rota' && o.anahtar.startsWith(`r${String(kimlik)}|`));
    const tur = ek ? 'ek' : altParca ? 'alt' : rotadaki === undefined ? 'eski' : 'rota';
    const anahtar = kimlik !== null ? `r${String(kimlik)}|${String(istasyonId)}` : `${tur}|${String(i.opNo)}|${i.ad}|${String(istasyonId)}`;
    return opAc(u, {
      anahtar, opNo: i.opNo, ad: i.ad, tur, istasyonId, fason: false, terminGun: null, dkAdet: sayi(i.birimSureDk), ayarDk: sayi(i.ayarSuresiDk), cevrimdeParca: i.cevrimdeParca ?? 1,
      sira: rotadaki === undefined ? 1000 + i.sira : rotadaki.sira,
    });
  }

  async function acilmamisiYaz(): Promise<void> {
    const numuneler = await acilmamisNumuneleri();
    for (const [malzemeNo, kalemler] of acilmamis) {
      const u = urunAc(malzemeNo);
      const adimlar = rotalar.get(malzemeNo);
      const toplam = kalemler.reduce((t, k) => t + k.teslimler.reduce((x, y) => x + y.adet, 0), 0);
      u.rotaYok = yetki.rota && (adimlar === undefined || adimlar.length === 0);
      if (altParcalilar.has(malzemeNo)) u.altParcali = toplam;
      for (const k of kalemler) {
        u.taslak += k.taslak;
        k.teslimler.forEach((t, x) => {
          yaz(u, 'acilmamis', t.termin, t.adet, (adimlar ?? []).map((a, sira): YeniYuk => {
            const op = u.rotali.get(sira)!;
            const sure = { ayarDk: op.ayarDk, dkAdet: op.dkAdet, cevrimdeParca: op.cevrimdeParca, hizOrani: oranlar(op.istasyonId).oran };
            const parca = t.adet * Number(a.adetCarpani ?? 1);
            // Gerçekleşende hurda kalite oranının içindedir, fire payı ikinci kez eklenmez.
            const fireli = oranlar(op.istasyonId).olcum === 'olculdu' ? parca : fireliAdet(parca, Number(a.firePayiYuzde));
            const numune = numuneler.get(`${String(k.satirId)}|${String(x)}|${String(a.opNo)}`);
            const islenecek = numune === undefined ? fireli : islenecekAdet(parca, parca, numune);
            return { op, adet: t.adet, dk: yukDakikasi(sure, islenecek, true), isleme: yukDakikasi(sure, islenecek, false) ?? 0 };
          }));
        });
      }
    }
  }

  // Emri açılmamış kalite adımında numune kuralı (4367) emirdeki gibi uygulanır; lot teslimin adedidir.
  async function acilmamisNumuneleri(): Promise<Map<string, PlanNumunesi>> {
    if (acilmamis.size === 0) return new Map();
    const kaliteTipleri = new Set((await operasyonTipleri(db, { pasiflerDahil: true })).filter((x) => x.grup === 'KAL').map((x) => x.id));
    const adaylar = [...acilmamis].flatMap(([malzemeNo, kalemler]) => kalemler.flatMap((k) => k.teslimler.flatMap((t, x) => (rotalar.get(malzemeNo) ?? [])
      .filter((a) => kaliteTipleri.has(a.operasyonTipiId)).map((a) => ({
        anahtar: `${String(k.satirId)}|${String(x)}|${String(a.opNo)}`, malzemeNo, opNo: a.opNo, N: t.adet * Number(a.adetCarpani ?? 1), siparisSatiriId: k.satirId,
      })))));
    if (adaylar.length === 0) return new Map();
    const ozetler = await malzemeOzetleri(db, adaylar.map((a) => a.malzemeNo));
    const n = await numuneAdetleri(db, adaylar.map((a) => ({ ...a, parcaNo: ozetler.get(a.malzemeNo)?.kod ?? '' })));
    return new Map([...n].flatMap(([k, x]) => { const p = planNumunesi(x.n, x.N, x.basamaklar); return p === undefined ? [] : [[k, p] as const]; }));
  }

  async function urunListesi(): Promise<KapasiteUrunu[]> {
    const dolu = [...urunHaritasi.values()].filter((u) => u.terminsiz + u.sonraki + u.elleTaslak + u.rotasizEmir > 0 || [...u.emirli, ...u.acilmamis].some((x) => x > 0));
    const idler = dolu.map((u) => u.id);
    const adlar = yetki.malzeme ? await malzemeOzetleri(db, idler) : new Map<number, { kod: string; ad: string }>();
    const stok = yetki.stok ? await malzemeStokDurumlari(db, idler) : null;
    return dolu.map(({ oplar, rotali: _, ...u }) => ({
      ...u, kod: adlar.get(u.id)?.kod ?? null, ad: adlar.get(u.id)?.ad ?? null, serbestStok: stok === null ? null : Number(stok.get(u.id)?.serbest ?? 0),
      oplar: [...oplar.values()].sort((a, b) => a.sira - b.sira || a.opNo - b.opNo || a.anahtar.localeCompare(b.anahtar)).map(({ islemeAdedi, islemeDk, sira: _s, ...o }) => {
        const birimDk = islemeAdedi > 0 ? islemeDk / islemeAdedi : o.dkAdet === null ? null : o.dkAdet / oranlar(o.istasyonId).oran;
        return { ...o, birimDk, dkAdet: o.tur === 'rota' || birimDk === null ? o.dkAdet : birimDk * oranlar(o.istasyonId).oran };
      }),
    }));
  }

  await oku();
  return { istasyonlar: istasyonIdleri, urunler: await urunListesi() };
}
