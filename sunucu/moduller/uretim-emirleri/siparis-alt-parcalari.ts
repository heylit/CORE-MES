import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kalemAltParcaKarari, type AltParcaDugumu, type AltParcaSecimi, type KalemKarari } from '#paylasilan/alt-parca-karari.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emirlerinMalzemeIhtiyaci } from './is-emri-servis.ts';
import { altParcaEklenemedi, altParcalarEklenemedi, stokYetmiyor } from './siparis-acilisi-kurallar.ts';
import { adimSaglamlari } from './servis.ts';
import type { SiparisAcilisiCozuculeri, SiparisAcilisiRotasi } from './siparis-acilisi.ts';
import * as s from './sorgular.ts';

// 5666: siparişten açılacak emirlerin alt parçaları. Karar paylasilan/alt-parca-karari.ts'tedir; ağaç Rota'dan, serbest stok Stok'tan gelir.
export interface AltParcaIstegi {
  kalemSira: number; malzemeNo: number; emirTuru: EmirTuru; adet: number; rotaId: number | null; secimler?: ReadonlyMap<number, AltParcaSecimi> | undefined;
}
// rota: emrin türüne düşen rota; null ya da revizyonsuzsa emir rota bekler, alt parçası rota yürürlüğe girince belli olur.
export interface AltParcaSonucu { rota: SiparisAcilisiRotasi | null; dugumler: AltParcaDugumu[]; ileti: string | null; karar: KalemKarari | null; uyarilar: string[] }
export interface AltParcaStogu { kod: string; ad: string | null; serbest: number; bekleyen: number }
export interface EskiEmir { emirId: number; kalemSira: number }

export async function altParcaKararlari(db: Db, c: SiparisAcilisiCozuculeri, istekler: readonly AltParcaIstegi[], g: {
  // Yazan çağıran true verir: aynı anda açılan ikinci sipariş birincinin emirlerini görene dek bekler.
  kilitle: boolean;
  haricEmirler?: readonly number[];
  // Yeniden bağlanan ya da yerinde büyüyen emirler: adımları değişmez, stoktan beklediği parça yetmiyorsa uyarı döner. Beklenen parça emrin kendi
  // adımlarındandır; ürünün rotası sonradan değişmiş ya da yürürlükten kalkmış olabilir (5688).
  eskiler?: readonly EskiEmir[];
  ekKalemler?: readonly { satirId: number; malzemeNo: number; miktar: number }[];
}): Promise<{ sonuclar: AltParcaSonucu[]; eskiUyarilari: ReadonlyMap<number, string[]>; stok: ReadonlyMap<number, AltParcaStogu> }> {
  const agaclar = new Map<string, { ileti: string | null; dugumler: AltParcaDugumu[] }>();
  const agacAl = async (revizyonId: number, tur: EmirTuru) => {
    const anahtar = `${String(revizyonId)}:${tur}`;
    const a = agaclar.get(anahtar) ?? await c.altParca?.agac(db, revizyonId, tur) ?? { ileti: null, dugumler: [] };
    agaclar.set(anahtar, a);
    return a;
  };
  const okunan = [];
  for (const i of istekler) {
    const rota = await c.turunRotasi(db, i.malzemeNo, i.emirTuru, i.rotaId);
    okunan.push({ i, rota, agac: rota?.revizyonId == null ? null : await agacAl(rota.revizyonId, i.emirTuru) });
  }
  const eskiIdler = (g.eskiler ?? []).map((e) => e.emirId);
  const girdiler = eskiIdler.length === 0 ? [] : [...new Set([...(await emirlerinMalzemeIhtiyaci(db, eskiIdler)).values()].flatMap((l) => (l ?? []).map((x) => x.malzemeNo)))];
  const beklenen = girdiler.length === 0 ? [] : await c.altParca?.rotalilar(db, girdiler) ?? [];
  const nolar = [...new Set([...okunan.flatMap((o) => o.agac?.dugumler.map((d) => d.malzemeNo) ?? []), ...beklenen])].sort((a, b) => a - b);
  if (nolar.length === 0 || c.altParca === undefined) {
    return { sonuclar: okunan.map(({ i, rota, agac }) => ({ rota, dugumler: [], ileti: agac?.ileti ?? null, karar: null, uyarilar: agac?.ileti == null ? [] : [altParcalarEklenemedi(i.kalemSira, agac.ileti)] })), eskiUyarilari: new Map(), stok: new Map() };
  }
  // Ayırma kilidi değil, yalnız açılışları sıraya sokan ayrı kilit: ayırma kilidi emir numarasından sonra da alınır, burada önce alınsaydı
  // "Stoktan rezerve et" ile açılan emirle karşılıklı beklerdi. Araya giren ayırma sonucu değiştirmez: ayıran emrin ihtiyacı zaten düşülür.
  if (g.kilitle) for (const m of nolar) await islemKilidiAl(db, 'uretim-emirleri.yeni-is-stogu', m);
  const okunanStok = await c.altParca.serbest(db, nolar, { haricEmirler: [...(g.haricEmirler ?? []), ...eskiIdler], ekKalemler: g.ekKalemler ?? [] });
  const adlar = await malzemeOzetleri(db, nolar);
  const kod = (m: number): string => adlar.get(m)?.kod ?? `#${String(m)}`;
  const kalan = new Map(nolar.map((m) => [m, okunanStok.get(m)?.serbest ?? 0]));
  const eskiUyarilari = new Map<number, string[]>();
  const acikta = beklenen.length === 0 ? [] : await c.altParca.bekledigi(db, beklenen, eskiIdler);
  const besleyen = beklenen.length === 0 ? new Map<string, number>() : await besleyenlerinGetirecegi(db, eskiIdler);
  for (const e of g.eskiler ?? []) {
    for (const { malzemeNo: m, miktar } of acikta.filter((x) => x.emirId === e.emirId)) {
      const n = Math.max(0, miktar - (besleyen.get(`${String(e.emirId)}:${String(m)}`) ?? 0));
      const eksik = Math.round((n - Math.max(0, kalan.get(m) ?? 0)) * 1000) / 1000;
      if (eksik > 0) eskiUyarilari.set(e.emirId, [...eskiUyarilari.get(e.emirId) ?? [], stokYetmiyor(e.kalemSira, kod(m), eksik)]);
      kalan.set(m, (kalan.get(m) ?? 0) - n);
    }
  }
  const sonuclar = okunan.map(({ i, rota, agac }): AltParcaSonucu => {
    if (agac === null) return { rota, dugumler: [], ileti: null, karar: null, uyarilar: [] };
    if (agac.ileti !== null) return { rota, dugumler: [], ileti: agac.ileti, karar: null, uyarilar: [altParcalarEklenemedi(i.kalemSira, agac.ileti)] };
    if (agac.dugumler.length === 0) return { rota, dugumler: [], ileti: null, karar: null, uyarilar: [] };
    const karar = kalemAltParcaKarari(agac.dugumler, i.adet, kalan, i.secimler ?? new Map());
    return {
      rota, dugumler: agac.dugumler, ileti: null, karar,
      uyarilar: [
        ...karar.engeller.map((x) => altParcaEklenemedi(i.kalemSira, kod(x.malzemeNo), x.engel)),
        ...karar.parcalar.filter((x) => x.eksik > 0).map((x) => stokYetmiyor(i.kalemSira, kod(x.malzemeNo), x.eksik)),
      ],
    };
  });
  const stok = new Map(nolar.map((m) => [m, { kod: kod(m), ad: adlar.get(m)?.ad ?? null, serbest: okunanStok.get(m)?.serbest ?? 0, bekleyen: okunanStok.get(m)?.bekleyen ?? 0 }]));
  return { sonuclar, eskiUyarilari, stok };
}

// Emri ayrı bir alt parça emri besliyorsa onun getireceği parça stoktan beklenmez. Bitirdiği adet stoktadır, yalnız kalanı düşülür. Bölünen
// besleyenin adedi partilerine geçer, bağ kendisinde kalır: aile birlikte sayılır. Üste dönecek kolun sağlamı stokta değil, üst emrin yolundadır.
async function besleyenlerinGetirecegi(db: Db, emirIdleri: readonly number[]): Promise<Map<string, number>> {
  const dogrudan = (await s.besleyenAcikEmirler(db, emirIdleri)).filter((e) => e.malzemeNo !== null);
  const besleyenler = new Map(dogrudan.map((e) => [e.id, `${String(e.besledigiEmirId)}:${String(e.malzemeNo)}`]));
  if (besleyenler.size === 0) return new Map();
  const partiler = await s.altPartilerGetir(db, [...besleyenler.keys()]);
  const ustu = new Map(partiler.map((p) => [p.id, p.ustEmirId]));
  const anahtari = (id: number): string => {
    let x = id;
    while (!besleyenler.has(x)) x = ustu.get(x)!;
    return besleyenler.get(x)!;
  };
  const acik = [...dogrudan.map((e) => ({ ...e, birlesmeOpNo: null })), ...partiler.filter((p) => !p.parcaKolu && !besleyenler.has(p.id))].filter((e) => e.durum !== 'bitti' && e.durum !== 'iptal');
  const sonAdim = new Map<number, number>();
  for (const i of [...await s.isEmirleriGetir(db, acik.map((e) => e.id))].sort((a, b) => a.sira - b.sira)) sonAdim.set(i.uretimEmriId, i.id);
  const saglam = await adimSaglamlari(db, [...sonAdim.values()]);
  const sonuc = new Map<string, number>();
  for (const e of acik) {
    const biten = e.birlesmeOpNo === null ? saglam.get(sonAdim.get(e.id) ?? 0) ?? 0 : 0;
    sonuc.set(anahtari(e.id), (sonuc.get(anahtari(e.id)) ?? 0) + e.adet - biten);
  }
  return new Map([...sonuc].map(([k, n]) => [k, Math.max(0, n)]));
}
