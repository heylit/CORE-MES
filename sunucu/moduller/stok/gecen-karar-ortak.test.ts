// 5401'in stok denemelerinin ortak kurulumu: OP 10 ilk parça ister, parça kararını beklerken sonraki adımda sayılır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import type { Db } from '#cekirdek/db.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { operatorUyariAyari } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirSayim, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { type Emir, isizCikar, type Yer } from './karar-eksisi-ortak.test.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// OP 10'un sağlam sayılmış parçasının `adet` kadarı ilk parça kararı bekler (istasyonu ilk parça istemeyen kurulumlarda).
export const op10Bekler = (sahip: TestVeritabani['sahip'], emirId: number, adet: number): Promise<unknown> => sahip.sorgu(
  `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, is_emri_id, tur, adet, duzeltme) SELECT s.emir_id, s.kisi_id, s.istasyon_id, s.is_emri_id, x.tur, x.adet, x.adet < 0
     FROM uretim_sayimi s JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id, (VALUES (1, 'saglam', -$2::int), (2, 'karar_bekliyor', $2::int)) x(sira, tur, adet)
    WHERE i.uretim_emri_id = $1 AND i.op_no = 10 ORDER BY x.sira`, [emirId, adet]);

// describe içinde bir kez çağrılır.
export function gecenKararOrtami(onek: string) {
  const t = uygunsuzlukKarariOrtami(onek);
  const { adimaBasla, adimaSay, alindi, ekle, emirAc, gonder, ilkParca, isEmriNo, kart, kisi, makineEkle, o, statu, tx, yeniFreze, yer } = t;
  const dagilim = (s: readonly { q: string; m: number }[]): number[] => ['serbest', 'karar_bekliyor', 'red'].map((q) => s.find((x) => x.q === q)?.m ?? 0);
  // Emrin ürünü, kendi lotlarında: [serbest, bekleyen, red].
  const urunu = async (e: Pick<Emir, 'id'>): Promise<number[]> => dagilim(await o().vt.sorgu<{ q: string; m: number }>(
    `SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE p.uretim_emri_id = $1 AND b.miktar <> 0 GROUP BY 1`, [e.id]));
  // Verilen konumlarda adımın hâlinde duran, lotlu ya da lotsuz parça: [serbest, bekleyen, red].
  const yerdeki = async (konumlar: readonly number[], op: number): Promise<number[]> => dagilim(await o().vt.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND konum_id = ANY($3::int[]) GROUP BY 1', [yer.hm, statu.get(op), [...konumlar]]));
  // Adımın kararı; ekrandaki uyarısı döner.
  const kararVer = async (e: Emir, op: number, ne: 'onay' | 'ret'): Promise<string> => (await ilkParca(e, ne, await isEmriNo(e.id, op))).uyari ?? '';
  // Adımlar birlikte sürer. girdisiz: hammaddesi tanımsız (izlenmeyen) rota, parça stokta yalnız son adımın ürünüdür.
  const ac = async (g: { adimlar?: 2 | 4; girdisiz?: true; birim?: string; op30?: Yer; oncekiIstasyondan?: true; opler?: readonly number[] } = {}): Promise<Emir> => {
    await yeniFreze();
    const { opler, ...secenek } = g, e = await emirAc(35, secenek);
    for (const op of opler ?? [10, 20]) await adimaBasla(e, op);
    return e;
  };
  // Hammaddesi aynı alış lotundan gelen iki iş; istasyonları ortak, makineleri ayrı.
  const ortakLot = async (): Promise<{ a: Emir; b: Emir }> => {
    await yeniFreze();
    const a = await emirAc(35), b = await emirAc(35, { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [b.id, await makineEkle(yer.freze.id)]);
    for (const e of [a, b]) for (const op of [10, 20]) await adimaBasla(e, op);
    return { a, b };
  };
  // Verilen satır tutulurken işler sırayla başlar ve onu bekler; bırakılınca birlikte sürer. Hiçbiri hata almamalıdır.
  const birlikte = async (tut: (db: Db) => Promise<unknown>, ...isler: (() => Promise<unknown>)[]): Promise<void> => {
    const baslayan: Promise<unknown>[] = [];
    await o().sahip.tx(async (db) => {
      await tut(db);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const is of isler) {
        baslayan.push(is());
        await kilitteBekleyenler(o().sahip, pid, baslayan.length);
      }
    });
    await Promise.all(baslayan);
  };
  const emriTut = (e: Pick<Emir, 'id'>) => (db: Db) => db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
  // OP 10'un istasyonunda duran parçası stoktan elle, işin adı yazılmadan düşülür.
  const elleDus = async (e: Emir, adet: number, kaliteDurumu: KaliteDurumu): Promise<void> =>
    isizCikar(o().vt, { malzemeId: yer.hm, partiId: e.parti, konumId: e.ist.konum, statuId: statu.get(10)! }, adet, (await kisi('yonetici')).id, kaliteDurumu);
  // OP 10'un parçası teslimle sonraki istasyona geçer.
  const gecir = async (e: Emir, adet: number, kaliteDurumu?: 'karar_bekliyor' | 'red'): Promise<void> => alindi(await gonder(e, adet, kaliteDurumu === undefined ? {} : { kaliteDurumu }), adet);
  // Sayım satırlarından adımın [sağlam, bekleyen, red] adedi.
  const sayimi = async (e: Emir, op: number): Promise<number[]> => (await t.sayim(e, op)).filter((_, i) => i === 0 || i === 1 || i === 3);
  // Adımın hurdası; eksi adet sayılmış hurdayı düzeltir.
  const hurdaSay = async (e: Emir, op: number, adet: number): Promise<void> => {
    const operator = await kisi('operator'), isEmriId = await isEmriNo(e.id, op), hurdaNedeniId = await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'");
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'hurda', adet, hurdaNedeniId }), { ilkParca: 'gerekmez', isEmriId })));
  };
  // deger null ise ayar kurulumdaki hâline döner.
  const ayarla = (anahtar: string, deger: string | boolean | null): Promise<unknown> => (deger === null ? o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [anahtar]) : o().sahip.sorgu(
    'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, $2::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger', [anahtar, JSON.stringify(deger)]));
  // "İstasyonda red ya da karar bekleyen parça" uyarısı (kurulumda kapalı) açıkken.
  const uyariyla = async <T>(is: () => Promise<T>): Promise<T> => {
    await ayarla(operatorUyariAyari('istasyonda-red'), true);
    try { return await is(); } finally { await ayarla(operatorUyariAyari('istasyonda-red'), null); }
  };
  // OP 10'da 3 sağlam 4 bekleyen; 3 sağlam ve 2 bekleyen OP 20'ye teslim edilmiş.
  const karisik = async (g: Parameters<typeof ac>[0] = { adimlar: 2 }): Promise<Emir> => {
    const e = await ac(g);
    await adimaSay(e, 10, 3);
    await adimaSay(e, 10, 4, true);
    await gecir(e, 3);
    await gecir(e, 2, 'karar_bekliyor');
    return e;
  };
  // Ürünün geri alınmamış girişleri, yazıldığı sırayla: [hâl, adet, açıklamasının sonu].
  const girisleri = async (e: Emir): Promise<unknown[][]> => (await o().vt.sorgu<{ q: string; m: number; a: string }>(
    `SELECT hedef_kalite_durumu AS q, miktar::float AS m, aciklama AS a FROM stok_hareketi h
      WHERE uretim_emri_id = $1 AND tur = 'giris' AND giris_kaynagi = 'uretim' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY id`, [e.id]))
    .map((g) => [g.q, g.m, g.a.split(' · ').slice(3).join(' · ')]);
  // Emrin ürün lotu. Bütün malzemelerde bakiye hareketlerin toplamına eşittir, lotlu satır eksi değildir.
  const urunLotu = (e: Emir): Promise<number> => ekle('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1', [e.id]);
  // Ürünü bekleyen üst emir (son adımı OP 40 olan işin ürünü statüsüzdür, ayrılabilen odur). Ona ayrılmış ürün adedini okuyan işlev döner.
  const ustEmir = async (e: Pick<Emir, 'id'>, adet: number): Promise<() => Promise<number>> => {
    const planlamaci = await kisi('planlama_proje'), emirden = (alan: 'malzeme_no' | 'proje_id'): Promise<number> => ekle(`SELECT ${alan}::int AS id FROM uretim_emri WHERE id = $1`, [e.id]);
    const urun = await emirden('malzeme_no'), projeId = await emirden('proje_id'), kaynakRotaRevizyonId = await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]);
    const operasyonTipiId = await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KE-TIP'"), makine = await makineEkle(yer.freze.id), malzemeNo = await kart('mamul');
    const ust = (await tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo, adet, teslim: null, kaynakRotaRevizyonId,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Montaj', operasyonTipiId, kaynak: { tur: 'makine', id: makine }, bilesenler: [{ malzemeNo: urun, miktar: '1' }], ayarSuresiDk: '1', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }))).uretimEmriId;
    await o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [e.id, ust]);
    return async () => (await o().vt.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [ust, urun]))!.m;
  };
  const defter = async (): Promise<void> => assert.deepEqual(await o().vt.tek(
    `SELECT (SELECT count(*)::int FROM (${DEFTER_FARKI_SECIMI}) f) AS fark, (SELECT count(*)::int FROM stok_bakiye WHERE parti_id IS NOT NULL AND miktar < 0) AS eksi`), { fark: 0, eksi: 0 });
  return { ...t, ac, adimaSay, ayarla, birlikte, defter, elleDus, emriTut, gecir, girisleri, hurdaSay, karisik, kararVer, ortakLot, sayimi, urunLotu, urunu, ustEmir, uyariyla, uygunsuzlukAc: t.ac, yerdeki };
}
