// 5563: tutma kaydı (gölge) ile gerçek stokun karşılaştırması. Kayıt işlenir, sonra yer yer iki yönde ve kayıt kayıt bakılır.
import assert from 'node:assert/strict';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { dilimleriIsle, type IslemeOzeti } from './servis/tutan.ts';

type Vt = Pick<TestVeritabani, 'vt'>;
export interface TutanFarki { malzemeId: number; yer: string; bakiye: number; dilim: number }
export interface TutanOlcumu {
  // Kırmızı ya da karar bekleyen bakiyesi olup dilimi olmayan; dilimi olup bakiyesi olmayan; "bilinmiyor" dilim; serbestte açık tutanlı dilim.
  dilimsiz: TutanFarki[]; bakiyesiz: TutanFarki[]; bilinmiyor: TutanFarki[]; serbestte: TutanFarki[];
  // Adedi, ona yazılı dilim toplamını tutmayan açık hatalı kayıtları.
  hataliFarki: { kayit: string; adet: number; dilim: number }[];
  ozet: Omit<IslemeOzeti, 'atlandi' | 'dustu'>;
}

const TUTULAN_MALZEMELER = `SELECT malzeme_id AS id FROM stok_bakiye WHERE kalite_durumu IN ('red', 'karar_bekliyor') AND miktar > 0
  UNION SELECT h.malzeme_id FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id
  UNION SELECT h.malzeme_id FROM stok_tutan_donusum d JOIN stok_hareketi h ON h.id = d.giris_hareket_id ORDER BY 1`;
// Kırmızı ve bekleyen yerde tutanı kapanmış dilim de sayılır (kaydı vardır, kimse tutmuyordur); öteki kalitede yalnız tutması sürenler.
const ACIK = `EXISTS (SELECT 1 FROM jsonb_array_elements(d.tutanlar) t WHERE t->>'hukum' IS NULL OR t->>'hukum' = 'birakmayan' OR (t->>'hukum' = 'yeniden_isle' AND NOT (t->>'kaldirildi')::boolean))`;

export async function dilimleriGuncelle({ vt }: Vt, malzemeler?: readonly number[]): Promise<TutanOlcumu['ozet']> {
  const toplam = { hareket: 0, belirsiz: 0n, tutmayaniBirakti: 0n, gecKalanTasima: 0, bakiyeyiAsan: 0 };
  for (const id of malzemeler ?? (await vt.sorgu<{ id: number }>(TUTULAN_MALZEMELER)).map((x) => x.id)) {
    const o = await vt.tx((db) => dilimleriIsle(db, id));
    assert.deepEqual([o.atlandi, o.dustu], [false, undefined], `malzeme ${String(id)} işlenemedi`);
    toplam.hareket += o.hareket; toplam.belirsiz += o.belirsiz; toplam.tutmayaniBirakti += o.tutmayaniBirakti; toplam.gecKalanTasima += o.gecKalanTasima; toplam.bakiyeyiAsan += o.bakiyeyiAsan;
  }
  return toplam;
}

export async function tutanOlcumu(o: Vt): Promise<TutanOlcumu> {
  const ozet = await dilimleriGuncelle(o);
  const satirlar = await o.vt.sorgu<{ malzemeId: number; yer: string; kalite: string; bakiye: number; dilim: number; belirsiz: number }>(
    `SELECT malzeme_id AS "malzemeId", format('%s/%s/%s/%s', konum_id, parti_id, statu_id, kalite) AS yer, kalite, GREATEST(sum(b), 0)::float8 AS bakiye, sum(d)::float8 AS dilim, sum(x)::float8 AS belirsiz FROM (
       SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu AS kalite, miktar AS b, 0 AS d, 0 AS x FROM stok_bakiye
       UNION ALL SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, 0, CASE WHEN NOT bilinmiyor AND (kalite_durumu IN ('red', 'karar_bekliyor') OR ${ACIK}) THEN miktar ELSE 0 END, CASE WHEN bilinmiyor THEN miktar ELSE 0 END FROM stok_tutan_dilim d) z
     GROUP BY malzeme_id, konum_id, parti_id, statu_id, kalite ORDER BY 1, 2`);
  const sec = (uyar: (s: (typeof satirlar)[number]) => boolean): TutanFarki[] => satirlar.filter(uyar).map(({ malzemeId, yer, bakiye, dilim }) => ({ malzemeId, yer, bakiye, dilim }));
  const tutulan = (s: { kalite: string }): boolean => s.kalite === 'red' || s.kalite === 'karar_bekliyor';
  const hataliFarki = await o.vt.sorgu<{ kayit: string; adet: number; dilim: number }>(
    `SELECT k.id::text AS kayit, k.adet, COALESCE(sum(d.miktar), 0)::float8 AS dilim FROM uretim_emirleri_hatali_kaydi k
       JOIN stok_refakat_partisi r ON r.hatali_kaydi_id = k.id
       LEFT JOIN stok_tutan_dilim d ON NOT d.bilinmiyor AND d.tutanlar @> jsonb_build_array(jsonb_build_object('tur', 'hatali', 'kayit', k.id::text, 'hukum', NULL))
      WHERE k.karar IS NULL AND k.iptal_zamani IS NULL AND k.id::text IN (SELECT kayit FROM stok_tutan_olayi WHERE tur = 'hatali' AND olay = 'tut')
      GROUP BY k.id, k.adet HAVING COALESCE(sum(d.miktar), 0) <> k.adet ORDER BY k.id`);
  return {
    dilimsiz: sec((s) => tutulan(s) && s.bakiye > s.dilim + s.belirsiz), bakiyesiz: sec((s) => tutulan(s) && s.dilim > s.bakiye), bilinmiyor: sec((s) => s.belirsiz > 0),
    serbestte: sec((s) => s.kalite === 'serbest' && s.dilim > 0), hataliFarki, ozet,
  };
}

// Kayıt stoku tutuyor: her kırmızı ve bekleyen parçanın tutanı yazılı, fazlası yok, bilinmeyen yok.
export async function tutanlarTamam(o: Vt, ne = ''): Promise<void> {
  const s = await tutanOlcumu(o);
  assert.deepEqual({ dilimsiz: s.dilimsiz, bakiyesiz: s.bakiyesiz, bilinmiyor: s.bilinmiyor, serbestte: s.serbestte, hataliFarki: s.hataliFarki, asan: s.ozet.bakiyeyiAsan, tutmayan: s.ozet.tutmayaniBirakti },
    { dilimsiz: [], bakiyesiz: [], bilinmiyor: [], serbestte: [], hataliFarki: [], asan: 0, tutmayan: 0n }, ne);
}

// Malzemenin dilimleri, okunur biçimde: "20:red 3 [ilk_parca 10:acik,uygunsuzluk ORN-1:acik]". İlk parçada adımın numarası yazılır, hatalı kaydının kimliği
// yazılmaz. emir verilirse yalnız o emrin lotlarındakiler.
export async function dilimOzeti({ vt }: Vt, malzemeId: number, g: { statu?: ReadonlyMap<number, number>; emir?: number } = {}): Promise<string[]> {
  await dilimleriGuncelle({ vt });
  const l = await vt.sorgu<{ kalite: string; statuId: number | null; miktar: number; tutan: string | null; bilinmiyor: boolean }>(
    `SELECT kalite_durumu AS kalite, statu_id AS "statuId", sum(miktar)::float8 AS miktar, tutan, bilinmiyor FROM (
       SELECT d.*, (SELECT string_agg((t->>'tur') || CASE t->>'tur' WHEN 'uygunsuzluk' THEN ' ' || (t->>'kayit') WHEN 'ilk_parca' THEN ' ' || i.op_no ELSE '' END || ':' || COALESCE(t->>'hukum', 'acik')
                || CASE WHEN (t->>'kaldirildi')::boolean THEN '-kalkti' ELSE '' END, ',' ORDER BY t->>'tur', i.op_no, t->>'kayit')
              FROM jsonb_array_elements(d.tutanlar) t LEFT JOIN uretim_emirleri_is_emri i ON t->>'tur' = 'ilk_parca' AND i.id::text = t->>'kayit') AS tutan
         FROM stok_tutan_dilim d WHERE d.malzeme_id = $1 AND ($2::int IS NULL OR d.parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $2))) x
      GROUP BY 1, 2, 4, 5`, [malzemeId, g.emir ?? null]);
  const op = (id: number | null): string => { const b = [...g.statu ?? []].find(([, s]) => s === id); return b === undefined ? '' : `${String(b[0])}:`; };
  return l.map((d) => `${op(d.statuId)}${d.kalite} ${String(d.miktar)}${d.bilinmiyor ? ' ?' : ''} [${d.tutan ?? ''}]`).sort();
}
