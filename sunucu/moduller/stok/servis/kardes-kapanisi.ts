import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { bolunmeAileleri, emirAdimlari, emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { ilerleyinceEksiyiKapat } from './eksi-kapat.ts';
import { siraliKilitle } from './ortak.ts';
import { isPayiniDevret } from './pay.ts';
import { adimGirdiPayi, degismeyenParca } from './uretim.ts';
import { lotaDevret, lotKilitle, lotPartisiSagla } from './uretim-lotu.ts';

type Girdi = { malzemeId: number; statuId: number | null };
interface Uye { id: number; birim: number[]; isEmriId: number | null; bekler: (g: Girdi) => boolean }
interface Fazla extends Girdi { uyeId: number; lotId: number; partiId: number; konumId: number; miktar: bigint }

const ayni = (a: Girdi, b: Girdi): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
async function adiminGirdileri(db: Db, uretimEmriId: number, isEmriId: number): Promise<Girdi[]> {
  const gecen = await degismeyenParca(db, { uretimEmriId, isEmriId }, 1000n);
  return [...await adimGirdiPayi(db, uretimEmriId, isEmriId, 1) ?? [], ...(gecen === null ? [] : [gecen])].map(({ malzemeId, statuId }) => ({ malzemeId, statuId }));
}

// Partilerin kutusu karışmış, biri fazla biri eksik saymıştır: operasyonu sonuncusu da bitirince fazla sayanın eksisini kardeşin duran parçası
// kapatır. Daha erken kapanmaz: kardeş parçasını henüz sayacak olabilir. Bölünen işin kendisi de sayılır, geri dönen parti parçasını ona bırakır.
export async function kardesEksisiniKapat(db: Db, g: { uretimEmriId: number; isEmriId: number; kisiId: number }): Promise<void> {
  if (!await sorgular.emirLotAkisinda(db, g.uretimEmriId)) return;
  const aile = await bolunmeAileleri(db, [g.uretimEmriId], true);
  const ben = aile.find((x) => x.id === g.uretimEmriId);
  if (ben === undefined || aile.length < 2) return;
  const opNo = (await emirAdimlari(db, [g.uretimEmriId])).find((a) => a.isEmriId === g.isEmriId)?.opNo;
  if (opNo === undefined) return;
  for (const kokId of [ben.id, ...(ben.ustId === null || ben.ayrildigiEmirId !== null ? [] : [ben.ustId])]) {
    const partiler = aile.filter((x) => x.ustId === kokId && x.ayrildigiEmirId === null).map((x) => x.id);
    if (partiler.length === 0) continue;
    // İki parti aynı anda bitirirse ikincisi birincinin bitişini görür; okuma kilitten sonradır.
    await islemKilidiAl(db, 'stok_kardes_kapanisi', kokId);
    const uyeler = await sonuncuysaUyeler(db, aile.filter((x) => x.id === kokId || partiler.includes(x.id)), opNo);
    if (uyeler !== null) await eksileriKapat(db, g.kisiId, uyeler);
  }
}
// Operasyonu bitirmemiş üye varsa null. Partilere dağıtılan iş artık üretmez, operasyonları beklenmez.
async function sonuncuysaUyeler(db: Db, isler: readonly { id: number; ustKayit: boolean; iptal: boolean }[], opNo: number): Promise<Uye[] | null> {
  const uyeler: Uye[] = [];
  for (const { id, ustKayit, iptal } of isler) {
    const acik = ustKayit || iptal ? [] : (await emirAdimlari(db, [id])).filter((a) => a.durum !== 'iptal');
    const adim = acik.find((a) => a.opNo === opNo);
    if (adim !== undefined && adim.durum !== 'tamam') return null;
    const beklenen: Girdi[] = [];
    for (const a of acik) if (a.durum !== 'tamam') beklenen.push(...await adiminGirdileri(db, id, a.isEmriId));
    uyeler.push({ id, birim: [id, ...await emrinBirlesmisKollari(db, id)], isEmriId: adim?.isEmriId ?? null, bekler: (g) => beklenen.some((b) => ayni(b, g)) });
  }
  return uyeler;
}

async function fazlalar(db: Db, uyeler: readonly Uye[], g: Girdi, konumlar: ReadonlySet<number>): Promise<Fazla[]> {
  const sonuc: Fazla[] = [];
  for (const u of uyeler) {
    if (u.bekler(g)) continue;
    for (const lotId of await sorgular.islerinAcikLotlari(db, u.birim)) for (const p of await sorgular.lotPartileri(db, lotId)) {
      if (p.malzemeId !== g.malzemeId) continue;
      for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) {
        if (b.statuId !== g.statuId || b.kaliteDurumu !== 'serbest' || !konumlar.has(b.konumId)) continue;
        const miktar = binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, g.malzemeId, b.konumId, p.partiId, g.statuId, 'serbest'));
        if (miktar > 0n) sonuc.push({ ...g, uyeId: u.id, lotId, partiId: p.partiId, konumId: b.konumId, miktar });
      }
    }
  }
  return sonuc;
}

async function eksileriKapat(db: Db, kisiId: number, uyeler: readonly Uye[]): Promise<void> {
  const girdiler: Girdi[] = [];
  for (const u of uyeler) if (u.isEmriId !== null) for (const g of await adiminGirdileri(db, u.id, u.isEmriId)) if (!girdiler.some((x) => ayni(x, g))) girdiler.push(g);
  for (const g of girdiler) {
    const eksiler = (await sorgular.emirlerinAcikEksileri(db, { emirler: uyeler.flatMap((u) => u.birim), ...g, teslimId: null })).map((e) => ({ ...e, kalan: binde(e.miktar) }));
    if (eksiler.length === 0) continue;
    const konumlar = new Set(eksiler.map((e) => e.konumId));
    const oku = (): Promise<Fazla[]> => fazlalar(db, uyeler, g, konumlar);
    const lotlar = [...(await oku()).map((f) => f.lotId), ...await sorgular.islerinAcikLotlari(db, eksiler.map((e) => e.uretimEmriId))];
    for (const id of [...new Set(lotlar)].sort((a, b) => a - b)) await lotKilitle(db, id);
    await siraliKilitle(db, ...(await oku()).map((f) => ({ malzemeId: f.malzemeId, konumId: f.konumId, partiId: f.partiId, statuId: f.statuId, kaliteDurumu: 'serbest' as const })));
    const kaynaklar = await oku();
    for (const e of eksiler) {
      const sahibi = uyeler.find((u) => u.birim.includes(e.uretimEmriId))!;
      const kendi = await sorgular.islerinAcikLotlari(db, [e.uretimEmriId]);
      if (kendi.length === 0) continue;
      const ustleri = new Map((await sorgular.lotUstleri(db, [...kendi, ...kaynaklar.map((k) => k.lotId)])).map((x) => [x.alt, x.ust]));
      const hedefi = (lotId: number): number => kendi.find((id) => ustleri.get(id) === lotId || (ustleri.has(id) && ustleri.get(id) === ustleri.get(lotId))) ?? kendi[0]!;
      // İki tedarik lotunda önce aynı lottan bölünmüş kardeş: başka lotun parçası kaynak gösterilmez.
      const yakin = (k: Fazla): number => Number(!kendi.some((id) => ustleri.get(id) === k.lotId || (ustleri.has(id) && ustleri.get(id) === ustleri.get(k.lotId))));
      for (const k of kaynaklar.filter((x) => x.konumId === e.konumId && x.uyeId !== sahibi.id).sort((a, b) => yakin(a) - yakin(b) || a.lotId - b.lotId)) {
        const miktar = k.miktar < e.kalan ? k.miktar : e.kalan;
        if (miktar <= 0n) continue;
        const h = (await sorgular.refakatPartisiBul(db, hedefi(k.lotId)))!;
        const lot = { id: h.id, lotNo: h.uretimLotNo!, uretimEmriId: h.uretimEmriId, malzemeId: h.malzemeId };
        const hareketId = await lotaDevret(db, kisiId, {
          malzemeId: g.malzemeId, konumId: k.konumId, kaynakParti: k.partiId, hedefParti: await lotPartisiSagla(db, kisiId, lot, g.malzemeId), miktar: bindenMetin(miktar), uretimEmriId: lot.uretimEmriId,
          lotNo: lot.lotNo, statuId: g.statuId, kalite: 'serbest',
        });
        await sorgular.tuketimSoyuYaz(db, { ustId: k.lotId, altId: lot.id, miktar: bindenMetin(miktar), kisiId, hareketId });
        await isPayiniDevret(db, { ...g, kaynakId: k.uyeId, hedefId: lot.uretimEmriId, miktar, neden: 'kardes', kisiId });
        k.miktar -= miktar;
        e.kalan -= miktar;
      }
      await ilerleyinceEksiyiKapat(db, kisiId, e.uretimEmriId, g.malzemeId);
    }
  }
}
