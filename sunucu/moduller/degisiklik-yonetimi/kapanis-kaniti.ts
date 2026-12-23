import type { Db } from '#cekirdek/db.ts';
import type { Gecerlilik } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { malzemelerinParcaCizimleri, malzemeninTeknikResimleri } from '../belge-merkezi/disari.ts';
import { malzemeAra } from '../malzemeler/disari.ts';
import { revizyonRotalari } from '../rota/disari.ts';
import { bilesenIzleri, malzemelerinUretimIzleri } from '../uretim-emirleri/disari.ts';
import {
  SABITLENEN_OGELER, birlesikHal, emirSerisiUyumu, kalemHali, kalemUretimKaniti, operasyonUretimKosulu, seriEsigi, seriGrubuUyumu, seriUretimKosulu,
  uyumsuzSeriKosulu, yeniBeklenir,
} from './kapanis-kurallari.ts';
import type { EmirKarari, KanitKalemi, KanitOgesi, RevizyonHali, SeriOzeti, UretimIzi } from './kapanis-kurallari.ts';
import type { KosulSonucu } from './kurallar.ts';
import type { KalemSatiri, KararSatiriHam, OgeSatiri } from './sorgular.ts';

// Markalama üst katta olduğundan seri özeti çözücüyle gelir; bağı kablolama kurar. Kayıt yoksa null (bağlı değil).
export type SeriOzetiCozucusu = (db: Db, emirler: readonly { uretimEmriId: number; esik: string }[]) => Promise<readonly SeriOzeti[]>;
let seriOzetiCozucusu: SeriOzetiCozucusu | null = null;
export function seriOzetiCozucusuKaydet(c: SeriOzetiCozucusu | null): SeriOzetiCozucusu | null {
  const onceki = seriOzetiCozucusu;
  seriOzetiCozucusu = c;
  return onceki;
}

export interface KapanisKaniti {
  uyumsuzSeri: KosulSonucu;
  yeniRevizyonlaUretim: KosulSonucu;
  // Kalem başına yeni revizyonla biten iş var mı; ilk parça satırındaki kanıt da budur.
  kalemKaniti: ReadonlyMap<number, boolean | null>;
}
const YAYINLANMADI: KosulSonucu = { durum: 'bilinmiyor', ayrinti: 'Yayından sonra hesaplanır.' };
const SERI_BAGLI_DEGIL: KosulSonucu = { durum: 'bilinmiyor', ayrinti: 'Seri kaydı bağlı değil.' };

async function kanitKalemleri(
  db: Db, kalemler: readonly KalemSatiri[], ogeler: readonly OgeSatiri[], izler: readonly UretimIzi[], yeniKartlar: ReadonlyMap<string, number | null>,
): Promise<KanitKalemi[]> {
  const degisen = ogeler.filter((o) => o.yeniRevizyonId !== null);
  const rotaRevizyonlari = [...degisen.filter((o) => o.tur === 'rota').map((o) => o.yeniRevizyonId!), ...izler.flatMap((e) => e.rotaRevizyonId ?? [])];
  const rotaIdleri = degisen.some((o) => o.tur === 'rota') ? await revizyonRotalari(db, [...new Set(rotaRevizyonlari)]) : new Map<number, number>();
  const cizimler = degisen.some((o) => o.tur === 'cizim') ? await malzemelerinParcaCizimleri(db, kalemler.map((k) => k.malzemeId)) : new Map();
  const sonuc: KanitKalemi[] = [];
  for (const k of kalemler) {
    const kendi: KanitOgesi[] = [];
    for (const o of degisen.filter((x) => x.kalemId === k.id)) {
      const yeniId = o.yeniRevizyonId!;
      if (!SABITLENEN_OGELER.includes(o.tur)) kendi.push({ tip: 'zaman' });
      else if (o.tur === 'rota') kendi.push({ tip: 'rota', yeniId, rotaIdleri });
      else {
        const siralar = new Map<number, number>((cizimler.get(k.malzemeId)?.revizyonlar ?? []).map((r: { revizyonId: number; sira: number }) => [r.revizyonId, r.sira]));
        // Emre sabitlenen çizim kartın tek parça çizimidir; başka bir teknik resim değiştiyse ölçü yayınlanmış olması ve zamandır.
        if (siralar.has(yeniId)) kendi.push({ tip: 'cizim', yeniId, siralar });
        else {
          const taslak = (await malzemeninTeknikResimleri(db, k.malzemeId)).some((r) => r.revizyonId === yeniId && r.durum === 'taslak');
          kendi.push({ tip: taslak ? 'yayinlanmadi' : 'zaman' });
        }
      }
    }
    sonuc.push({ kalemId: k.id, malzemeId: k.malzemeId, yeniParca: k.yeniParcaNo === null ? null : { malzemeId: yeniKartlar.get(k.yeniParcaNo) ?? null }, ogeler: kendi });
  }
  return sonuc;
}

async function kodunKarti(db: Db, kod: string): Promise<number | null> {
  const aranan = kod.trim().toLocaleUpperCase('tr');
  return (await malzemeAra(db, { metin: kod.trim(), sayfa: 1, sayfaBoyu: 200 })).satirlar.find((m) => m.kod.toLocaleUpperCase('tr') === aranan)?.id ?? null;
}

// Son ürünün serisinde bütün kalemler: son ürünün kendi kalemi emrinden, bileşen kalemi son ürüne bağlı bileşen emrinden okunur. Bileşeni
// stoktan gelen emirde bileşenin revizyonu bilinmez.
function sonUrunHali(kalemler: readonly KanitKalemi[], e: UretimIzi, bilesenler: readonly UretimIzi[], yayindanSonra: boolean): RevizyonHali {
  return birlesikHal(kalemler.map((k): RevizyonHali => {
    const yeniId = k.yeniParca?.malzemeId ?? null;
    if (k.yeniParca !== null && e.malzemeNo === yeniId) return 'yeni';
    if (k.malzemeId === e.malzemeNo) return k.yeniParca === null ? kalemHali(k.ogeler, e, yayindanSonra) : 'eski';
    const eskiler = bilesenler.filter((b) => b.malzemeNo === k.malzemeId);
    const yeniler = yeniId === null ? [] : bilesenler.filter((b) => b.malzemeNo === yeniId);
    if (eskiler.length + yeniler.length === 0) return 'bilinmiyor';
    return birlesikHal([...yeniler.map(() => 'yeni' as const), ...eskiler.map((b) => (k.yeniParca === null ? kalemHali(k.ogeler, b, yayindanSonra) : 'eski' as const))]);
  }));
}

export async function kapanisKaniti(
  db: Db, g: { yayin: string | null; gecerlilik: Gecerlilik | null; kalemler: readonly KalemSatiri[]; ogeler: readonly OgeSatiri[]; kararlar: readonly KararSatiriHam[] },
): Promise<KapanisKaniti> {
  const { yayin, gecerlilik } = g;
  if (yayin === null || gecerlilik === null) return { uyumsuzSeri: YAYINLANMADI, yeniRevizyonlaUretim: YAYINLANMADI, kalemKaniti: new Map() };
  const kalemKartlari = g.kalemler.map((k) => k.malzemeId);
  const yeniKartlar = new Map<string, number | null>();
  for (const k of g.kalemler) if (k.yeniParcaNo !== null) yeniKartlar.set(k.yeniParcaNo, await kodunKarti(db, k.yeniParcaNo));
  const sonUrunId = gecerlilik.tur === 'seri' ? gecerlilik.sonUrunMalzemeId : null;
  const kartlar = [...new Set([...kalemKartlari, ...[...yeniKartlar.values()].filter((x) => x !== null), ...(sonUrunId === null ? [] : [sonUrunId])])];
  const izler = await malzemelerinUretimIzleri(db, kartlar);
  const sonUrunEmirleri = izler.filter((e) => e.malzemeNo === sonUrunId);
  const bilesenGerekir = g.kalemler.some((k) => k.malzemeId !== sonUrunId);
  const bilesenler = bilesenGerekir && sonUrunEmirleri.length > 0
    ? await bilesenIzleri(db, sonUrunEmirleri.map((e) => e.id), kartlar.filter((id) => id !== sonUrunId)) : [];
  const kalemler = await kanitKalemleri(db, g.kalemler, g.ogeler, [...izler, ...bilesenler.map((b) => b.iz)], yeniKartlar);
  const kalemKaniti = new Map(kalemler.map((k) => [k.kalemId, kalemUretimKaniti(k, izler, yayin)]));

  const kararlar = new Map<number, EmirKarari>();
  const bekleyen = new Set<number>();
  for (const k of g.kararlar) {
    if (k.hedef !== 'emir') continue;
    if (k.verilenKod === null || k.verilme === null) bekleyen.add(k.hedefId);
    else kararlar.set(k.hedefId, { kod: k.verilenKod, verilme: k.verilme });
  }

  if (gecerlilik.tur === 'seri') {
    if (seriOzetiCozucusu === null) return { uyumsuzSeri: SERI_BAGLI_DEGIL, yeniRevizyonlaUretim: SERI_BAGLI_DEGIL, kalemKaniti };
    const ozetler = await seriOzetiCozucusu(db, sonUrunEmirleri.map((e) => ({ uretimEmriId: e.id, esik: yayin })));
    const gruplar = ozetler.flatMap((ozet) => {
      const e = sonUrunEmirleri.find((x) => x.id === ozet.uretimEmriId);
      if (e === undefined) return [];
      return [{ ozet, e, bitti: e.bitti, hal: sonUrunHali(kalemler, e, bilesenler.filter((b) => b.emirId === e.id).map((b) => b.iz), ozet.sonra) }];
    });
    return {
      uyumsuzSeri: uyumsuzSeriKosulu(gruplar.map((x) => ({
        emirNo: x.e.emirNo, sonuc: seriGrubuUyumu(x.ozet, x.hal, gecerlilik.ilkSeri, kararlar.get(x.e.id)?.kod === 'eskiyle_tamamla_sapma'),
      }))),
      yeniRevizyonlaUretim: seriUretimKosulu(gruplar, gecerlilik.ilkSeri),
      kalemKaniti,
    };
  }

  // Yeni parça numarası alan parçanın eski numarayla üretilen serisi eski parçadır; uyumsuzluk sayılmaz.
  const izlenen = kalemler.filter((k) => k.yeniParca === null);
  const emirler = izler.flatMap((e) => {
    const kalem = izlenen.find((k) => k.malzemeId === e.malzemeNo);
    return kalem === undefined || !yeniBeklenir(gecerlilik, e, kararlar.get(e.id), bekleyen.has(e.id), yayin) ? [] : [{ e, kalem }];
  });
  const yeniRevizyonlaUretim = operasyonUretimKosulu([...kalemKaniti.values()]);
  if (seriOzetiCozucusu === null) return { uyumsuzSeri: SERI_BAGLI_DEGIL, yeniRevizyonlaUretim, kalemKaniti };
  const ozetler = await seriOzetiCozucusu(db, emirler.map(({ e }) => ({ uretimEmriId: e.id, esik: seriEsigi(kararlar.get(e.id), yayin) })));
  return {
    uyumsuzSeri: uyumsuzSeriKosulu(ozetler.flatMap((ozet) => {
      const x = emirler.find(({ e }) => e.id === ozet.uretimEmriId);
      return x === undefined ? [] : [{ emirNo: x.e.emirNo, sonuc: emirSerisiUyumu(ozet, kalemHali(x.kalem.ogeler, x.e, ozet.sonra), true) }];
    })),
    yeniRevizyonlaUretim,
    kalemKaniti,
  };
}
