// Stok testlerinin ortak kurulumları (elle-payi, karar-eksisi, kapali-emir) canlıdaki gibi "Üretim lotu akışı" açıkken de koşabilsin (5523): malzeme
// depodan işe teslimle verilir, lot verişte doğar. Paket testi kapalı akışta koşar; TMIV2_TEST_LOT_AKISI yalnız gece ve ölçüm koşusunda verilir.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { afterEach } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

type Sahip = TestVeritabani['sahip'];
type Istek = (kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object) => Promise<{ durum: number; govde: unknown }>;

export const LOT_KOSUSU = process.env['TMIV2_TEST_LOT_AKISI'] === '1';

export const lotAkisiAc = (sahip: Sahip, kisiId: number): Promise<unknown> => sahip.sorgu(
  "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kisiId]);

export async function depoGozu(sahip: Sahip): Promise<number> {
  return (await sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'ORN-LOT-DEPO'"))?.id
    ?? (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'ORN-LOT-DEPO', 'ORN depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
}

const olur = async <T>(c: ReturnType<Istek>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde as T; };

export async function depoyaGir(sahip: Sahip, istek: Istek, malzemeId: number, miktar: string): Promise<number> {
  await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, konumId: await depoGozu(sahip) }] }));
  return (await sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
}

// Döner: işin lotu. Depo partisi bir işe verilince o işin lotu olur; başka iş aynı partiden alamaz, kendi partisini alır.
export async function lotluVer(sahip: Sahip, istek: Istek, g: { malzemeId: number; miktar: string; emir: number; istasyonId: number; parti: number; alan: string }): Promise<number> {
  const { teslim } = await olur<{ teslim: { id: number; surum: number } }>(istek('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: g.malzemeId, miktar: g.miktar, statuId: null, partiId: g.parti, kaynak: { konumId: await depoGozu(sahip) }, hedef: { istasyonId: g.istasyonId },
    uretimEmriId: g.emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
  await olur(istek(g.alan, 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: g.miktar }));
  return (await sahip.tek<{ id: number }>('SELECT parti_id::int AS id FROM stok_teslim WHERE id = $1', [teslim.id]))!.id;
}

// İşlenmiş parçanın teslimi, parçanın durduğu lotu söyler: ekran da satırı lotuyla seçtirir. Testin söylediği lot orada duruyorsa ona dokunulmaz;
// durmuyorsa (iş ortak partiden değil kendi lotundan üretmiştir) yalnız işin kendi lotu yazılır. Hangi lot olduğu belli değilse gövde olduğu gibi kalır.
export async function lotuSoyle(sahip: Sahip, yol: string, govde: unknown): Promise<unknown> {
  const g = govde as { malzemeId?: number; statuId?: number | null; partiId?: number | null; uretimEmriId?: number | null; kaynak?: { konumId?: number; istasyonId?: number } } | undefined;
  if (yol !== '/stok/teslimler/gonder' || g?.statuId == null) return govde;
  const l = await sahip.sorgu<{ id: number; kendi: boolean }>(
    `SELECT b.parti_id::int AS id, bool_or(p.uretim_emri_id = $5 OR r.uretim_emri_id = $5) IS TRUE AS kendi
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.miktar > 0 AND (k.id = $3 OR k.istasyon_id = $4) GROUP BY 1`,
    [g.malzemeId, g.statuId, g.kaynak?.konumId ?? null, g.kaynak?.istasyonId ?? null, g.uretimEmriId ?? null]);
  if (l.some((x) => x.id === g.partiId)) return govde;
  const kendi = l.filter((x) => x.kendi), secilen = kendi.length === 1 || g.partiId != null ? kendi : l;
  return secilen.length === 1 ? { ...g, partiId: secilen[0]!.id } : govde;
}

// Testin gerçekten lot akışında yürüyüp yürümediği ayardan değil kayıttan okunur: testin lota giren işi ve lotsuz yazılan işlenmiş parça satırı.
export function lotSayimiKur(sahip: () => Sahip | undefined): void {
  const cikti = process.env['TMIV2_TEST_LOT_SAYIMI'];
  if (!LOT_KOSUSU || cikti === undefined) return;
  let once = { is: 0, hareket: 0 };
  afterEach(async (t) => {
    const s = sahip();
    if (!s) return;
    const x = (await s.tek<{ is: number; hareket: number; lotsuz: number }>(
      `SELECT (SELECT count(*)::int FROM stok_uretim_lotu_emri) AS is, (SELECT COALESCE(max(id), 0)::int FROM stok_hareketi) AS hareket,
              (SELECT count(*)::int FROM stok_hareketi WHERE id > $1 AND hedef_statu_id IS NOT NULL AND COALESCE(hedef_parti_id, parti_id) IS NULL) AS lotsuz`, [once.hareket]))!;
    const ad = 'fullName' in t ? t.fullName : '';
    appendFileSync(cikti, `${JSON.stringify({ dosya: process.argv[1], ad, is: x.is - once.is, lotsuz: x.lotsuz })}\n`);
    once = x;
  });
}
