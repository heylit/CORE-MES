import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirDurumlari, uretimEmriOzeti, ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { elleSayimdaKullanildi, payToplami } from '../elle-payi-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { birimi, birimPaylariOku, bolunendenCek, elleGeriAlmaKilidi, ellePayiniGeriCek, havuzDurumu, kullanilan, zinciriKur } from './elle-payi.ts';
import { elleKullanimlari } from './elle-sayimi.ts';

const enCok = (l: readonly bigint[]): bigint => l.reduce((t, x) => (x > t ? x : t), 0n);

interface Sarf { uretimEmriId: number; malzemeId: number }
interface Kullanan extends Sarf { once: bigint; birakilacak: { ham: boolean; kullanilan: bigint }[] }
// Elle verileni azaltan işi (geri alma, miktar düzeltme) sarar: kilitler bakiyeden önce alınır, iş bitince bölünenlerin payı ve emrin kendi
// sayımlarında kullanılan denetlenir.
export async function elleGeriAlmayla<T>(
  db: Db, kisiId: number, hareketler: readonly { tur: string; cikisNedeni: string | null; uretimEmriId: number | null; malzemeId: number }[], is: () => Promise<T>,
): Promise<T> {
  const sarflar = new Map(hareketler.flatMap((h) => (h.tur === 'cikis' && h.cikisNedeni === 'uretime_sarf' && h.uretimEmriId !== null
    ? [[`${String(h.uretimEmriId)}:${String(h.malzemeId)}`, { uretimEmriId: h.uretimEmriId, malzemeId: h.malzemeId }] as const] : [])));
  if (sarflar.size === 0) return is();
  const emirler = [...new Set([...sarflar.values()].map((x) => x.uretimEmriId))].sort((a, b) => a - b);
  const katildigi = await ustleriyleStoktanOnceKilitle(db, emirler);
  // Katılmış kola verileni katıldığı emir kullanır.
  const kullanan = (id: number): number => { const k = katildigi.get(id) ?? null; return k === null ? id : kullanan(k); };
  await elleGeriAlmaKilidi(db, [...new Set([...emirler, ...emirler.map(kullanan)])]);
  // Kullanılan işlemden önce okunur: hepsi geri alınınca emirde elle verilen kalmaz, zincir hesabı kurulmaz.
  const kullananlar = new Map<string, Kullanan>();
  for (const x of sarflar.values()) {
    const k = { uretimEmriId: kullanan(x.uretimEmriId), malzemeId: x.malzemeId };
    kullananlar.set(`${String(k.uretimEmriId)}:${String(k.malzemeId)}`, { ...k, once: await elleVerilen(db, k), birakilacak: await birakilacak(db, k) });
  }
  const sonuc = await is();
  for (const x of sarflar.values()) await ellePayiniGeriCek(db, { ...x, kisiId });
  for (const x of kullananlar.values()) await kullanilaniDenetle(db, { ...x, kisiId });
  return sonuc;
}
const elleVerilen = async (db: Db, x: Sarf): Promise<bigint> => binde((await sorgular.emrinStatusuzSarfi(db, await birimi(db, x.uretimEmriId), x.malzemeId)).elle);

// Sayımda kullanılmış malzeme depoya dönerse stok o kadar fazla görünür (5024). Yalnız bu işlemin büyüttüğü açık reddedilir: açığı önceden olan eski iş kilitlenmez.
async function kullanilaniDenetle(db: Db, g: Kullanan & { kisiId: number }): Promise<void> {
  const azalan = g.once - await elleVerilen(db, g);
  if (azalan <= 0n) return;
  const birim = await birimi(db, g.uretimEmriId);
  const acik = async (elle: bigint): Promise<bigint> => {
    const { gelen, giden } = await birimPaylariOku(db, birim, g.malzemeId);
    return enCok(g.birakilacak.map((h) => h.kullanilan - (elle + payToplami(gelen) - (h.ham ? giden.get(null) ?? 0n : payToplami(giden)))));
  };
  const onceki = await acik(g.once);
  const buyuyen = await acik(g.once - azalan) - onceki;
  if (buyuyen <= 0n) return;
  const eksik = buyuyen - await bolunendenCek(db, { ...g, birim, acik: buyuyen });
  if (eksik <= 0n) return;
  const birimAdi = (await malzemeOzetleri(db, [g.malzemeId])).get(g.malzemeId)?.birim ?? null;
  const iptal = (await emirDurumlari(db, [g.uretimEmriId])).get(g.uretimEmriId) === 'iptal';
  throw cakisma(elleSayimdaKullanildi({ kullanilan: enCok(g.birakilacak.map((h) => h.kullanilan)), enCok: azalan - eksik, birim: birimAdi, iptal }));
}
// Emrin sayımlarında elle verilenden kullanılan, parçanın çekildiği hâl başına. Aynı malzeme sonraki hâllerde yeniden sayılır, toplanmaz. ham:
// hammadde hâli; sonraki hâlde bölünene geçmiş parça bu hâlde zaten sayılmıştır, ayrıca düşülmez. Bütünüyle dağıtılmış emir üretmez; onda
// sınır bölünenlerin payıdır (ellePayiniGeriCek).
async function birakilacak(db: Db, g: Sarf): Promise<Kullanan['birakilacak']> {
  const e = await uretimEmriOzeti(db, g.uretimEmriId);
  if (e?.malzemeNo == null || e.ustKayit) return [];
  const z = await zinciriKur(db, g.uretimEmriId, e.malzemeNo, { malzemeId: g.malzemeId, kilitle: false, yalnizOku: true });
  if (z === null) return (await elleKullanimlari(db, g.uretimEmriId, e.malzemeNo, g.malzemeId)).map((k) => ({ ham: true, kullanilan: k }));
  const ham = kullanilan((await havuzDurumu(db, z, null))!);
  const sonraki: bigint[] = [];
  for (const havuz of new Set(z.adimlar.filter((a) => a.zincirde && a.kaynak !== null).map((a) => a.kaynak))) {
    const d = await havuzDurumu(db, z, havuz);
    if (d !== null) sonraki.push(kullanilan(d));
  }
  // Parçası üstten işlenmiş gelen işte hammadde hâlinden yalnız aynı malzemeli ayrı girdi çekilir; ikisi ayrı malzemedir.
  const ayri = z.miras !== null && z.miras.havuz !== null;
  return [{ ham: true, kullanilan: ham }, ...sonraki.map((k) => ({ ham: false, kullanilan: ayri ? ham + k : k }))];
}
