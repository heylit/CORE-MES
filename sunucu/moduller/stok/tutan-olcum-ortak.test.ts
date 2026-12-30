// 5563: tutma kaydı (gölge) ile gerçek stokun karşılaştırması, gece işinin sorgularıyla. Kayıt işlenir, sonra yer yer iki yönde ve kayıt kayıt bakılır.
import assert from 'node:assert/strict';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { hataliKayitlariOku } from '../uretim-emirleri/disari.ts';
import { dilimleriAyrintiliIsle, type IslemeOzeti } from './servis/tutan.ts';
import { geceMalzemeleri, geceSatirlari, hataliTutmalari } from './sorgular/tutan/sorgular.ts';

type Vt = Pick<TestVeritabani, 'vt'>;
export interface TutanFarki { malzemeId: number; yer: string; bakiye: number; dilim: number }
export interface TutanOlcumu {
  // Kırmızı ya da karar bekleyen bakiyesi olup dilimi olmayan; dilimi olup bakiyesi olmayan; "bilinmiyor" dilim; serbestte açık tutanlı dilim.
  dilimsiz: TutanFarki[]; bakiyesiz: TutanFarki[]; bilinmiyor: TutanFarki[]; serbestte: TutanFarki[];
  // Adedi, ona yazılı dilim toplamını tutmayan açık hatalı kayıtları.
  hataliFarki: { kayit: string; adet: number; dilim: number }[];
  ozet: Omit<IslemeOzeti, 'atlandi' | 'dustu'>;
}

export async function dilimleriGuncelle({ vt }: Vt, malzemeler?: readonly number[]): Promise<TutanOlcumu['ozet']> {
  const toplam = { hareket: 0, belirsiz: 0n, tutmayaniBirakti: 0n, bilinmeyeniBirakti: 0n, gecKalanTasima: 0, bakiyeyiAsan: 0, tutanHareket: 0, oncedenBilinmeyen: 0n };
  for (const id of malzemeler ?? (await vt.tx(geceMalzemeleri)).toSorted((a, b) => a - b)) {
    const { ozet, malzemeler: islenen } = await vt.tx((db) => dilimleriAyrintiliIsle(db, id));
    assert.deepEqual([ozet.atlandi, ozet.dustu], [false, undefined], `malzeme ${String(id)} işlenemedi`);
    for (const { ozet: o } of islenen) {
      for (const ad of ['hareket', 'gecKalanTasima', 'bakiyeyiAsan', 'tutanHareket'] as const) toplam[ad] += o[ad];
      for (const ad of ['belirsiz', 'tutmayaniBirakti', 'bilinmeyeniBirakti', 'oncedenBilinmeyen'] as const) toplam[ad] += o[ad];
    }
  }
  return toplam;
}

export async function tutanOlcumu(o: Vt): Promise<TutanOlcumu> {
  const ozet = await dilimleriGuncelle(o);
  const satirlar = (await o.vt.tx(geceSatirlari)).map((s) => ({
    malzemeId: s.malzemeId, yer: [s.konumId, s.partiId ?? '', s.statuId ?? '', s.kalite].join('/'), kalite: s.kalite, bakiye: Math.max(Number(s.bakiye), 0), dilim: Number(s.dilim), belirsiz: Number(s.bilinmiyor),
  }));
  const sec = (uyar: (s: (typeof satirlar)[number]) => boolean): TutanFarki[] => satirlar.filter(uyar).map(({ malzemeId, yer, bakiye, dilim }) => ({ malzemeId, yer, bakiye, dilim }));
  const tutulan = (s: { kalite: string }): boolean => s.kalite === 'red' || s.kalite === 'karar_bekliyor';
  const hataliFarki = await o.vt.tx(async (db) => {
    const l = await hataliTutmalari(db), acik = new Map((await hataliKayitlariOku(db, l.map((x) => Number(x.kayit)))).filter((k) => k.karar === null).map((k) => [String(k.id), k.adet]));
    return l.flatMap((x) => { const adet = acik.get(x.kayit); return adet === undefined || adet === Number(x.dilim) ? [] : [{ kayit: x.kayit, adet, dilim: Number(x.dilim) }]; });
  });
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
// yazılmaz. emir verilirse yalnız o emrin lotlarındakiler; ret verilirse reddedilmiş ilk parça tutması 'acik' değil 'ret' yazılır.
export async function dilimOzeti({ vt }: Vt, malzemeId: number, g: { statu?: ReadonlyMap<number, number>; emir?: number; ret?: true } = {}): Promise<string[]> {
  await dilimleriGuncelle({ vt });
  const l = await vt.sorgu<{ kalite: string; statuId: number | null; miktar: number; tutan: string | null; bilinmiyor: boolean }>(
    `SELECT kalite_durumu AS kalite, statu_id AS "statuId", sum(miktar)::float8 AS miktar, tutan, bilinmiyor FROM (
       SELECT d.*, (SELECT string_agg((t->>'tur') || CASE t->>'tur' WHEN 'uygunsuzluk' THEN ' ' || (t->>'kayit') WHEN 'ilk_parca' THEN ' ' || i.op_no ELSE '' END || ':' || COALESCE(t->>'hukum', CASE WHEN $3 AND (t->>'ret')::boolean THEN 'ret' ELSE 'acik' END)
                || CASE WHEN (t->>'kaldirildi')::boolean THEN '-kalkti' ELSE '' END, ',' ORDER BY t->>'tur', i.op_no, t->>'kayit')
              FROM jsonb_array_elements(d.tutanlar) t LEFT JOIN uretim_emirleri_is_emri i ON t->>'tur' = 'ilk_parca' AND i.id::text = t->>'kayit') AS tutan
         FROM stok_tutan_dilim d WHERE d.malzeme_id = $1 AND ($2::int IS NULL OR d.parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $2))) x
      GROUP BY 1, 2, 4, 5`, [malzemeId, g.emir ?? null, g.ret === true]);
  const op = (id: number | null): string => { const b = [...g.statu ?? []].find(([, s]) => s === id); return b === undefined ? '' : `${String(b[0])}:`; };
  return l.map((d) => `${op(d.statuId)}${d.kalite} ${String(d.miktar)}${d.bilinmiyor ? ' ?' : ''} [${d.tutan ?? ''}]`).sort();
}
