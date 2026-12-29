import assert from 'node:assert/strict';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { Dizi, ellePayiOrtami } from './elle-payi-ortak.test.ts';

// Rotanın gerçek uçlarla değiştirilip açık emre uygulanması (5540). Kurulumu yapılmış bir ortamın üstüne eklenir.
export interface RotaAdimi { ad: string; ham?: number; ikinci?: number; sure?: number; dal?: string; oncul?: number[]; birlesen?: string[]; fason?: number }
type Ortam = Pick<ReturnType<typeof ellePayiOrtami>, 'adim' | 'istek' | 'kim' | 'makineVer' | 'o' | 'say' | 'tx'>;
export const AYNI: RotaAdimi[] = [{ ad: 'Adım 10', ham: 5 }, { ad: 'Adım 20' }, { ad: 'Adım 30' }];
export const SURE: RotaAdimi[] = [AYNI[0]!, { ad: 'Adım 20', sure: 2 }, AYNI[2]!];
export const ARAYA: RotaAdimi[] = [AYNI[0]!, { ad: 'Yeni' }, AYNI[1]!, AYNI[2]!];
export const SONA: RotaAdimi[] = [...AYNI, { ad: 'Yeni' }];

export function rotaUygulaOrtami<T extends Ortam>(t: T) {
  const { o, istek } = t;
  const tamam = async <C>(kisi: string, yol: string, govde: unknown): Promise<C> => {
    const c = await istek<C>(kisi, 'POST', yol, govde);
    assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  };
  // Emrin ürününe yeni revizyon yazılır ve yürürlüğe alınır; adım adıyla bulunur, bulunmayan ad yeni adımdır.
  const yeniRota = async (k: Dizi, adimlar: readonly RotaAdimi[]): Promise<number> => {
    const e = (await o().sahip.tek<{ m: number; r: number; mk: number }>(
      `SELECT u.malzeme_no AS m, (SELECT max(r.id) FROM rota_revizyonu r WHERE r.malzeme_id = u.malzeme_no) AS r,
              (SELECT min(makine_id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = u.id) AS mk FROM uretim_emri u WHERE u.id = $1`, [k.id]))!;
    // Kurulum ilk revizyonu taslak açar; onay akışı bu testin konusu değildir.
    await o().sahip.sorgu('ALTER TABLE rota_revizyonu DISABLE TRIGGER USER');
    await o().sahip.sorgu(`UPDATE rota_revizyonu SET durum = 'yururlukte', gonderen_kisi_id = acan_kisi_id, gonderme = now(), onaylayan_kisi_id = acan_kisi_id, onaylama = now(),
      dort_gozsuz_onay = true, yururluge_alan_kisi_id = acan_kisi_id, yururluge_alma = now() WHERE id = $1 AND durum = 'taslak'`, [e.r]);
    await o().sahip.sorgu('ALTER TABLE rota_revizyonu ENABLE TRIGGER USER');
    const tip = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'EP-T'"))!.id;
    const ac = await tamam<{ id: number; surum: number }>('planlama', `/rota/urunler/${e.m}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: e.r } });
    const opNo = new Map((await o().sahip.sorgu<{ ad: string; op: number }>('SELECT ad, op_no AS op FROM rota_adimi WHERE revizyon_id = $1', [ac.id])).map((x) => [x.ad, x.op]));
    const bilesen = (malzemeId: number, miktar: number | undefined) => (miktar === undefined ? [] : [{ malzemeId, miktar, fireYuzde: 0 }]);
    const kayit = await tamam<{ surum: number }>('planlama', `/rota/revizyonlar/${ac.id}/kaydet`, {
      surum: ac.surum, aciklama: null, adimlar: adimlar.map((a) => ({
        opNo: opNo.get(a.ad) ?? null, operasyonTipiId: tip, ad: a.ad, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
        ...(a.fason === undefined ? { kaynak: { tur: 'makine', id: e.mk }, ayarSuresiDk: 10, birimSureDk: a.sure ?? 1.5 } : { kaynak: { tur: 'fason', id: a.fason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }),
        ...(a.oncul === undefined ? {} : { dal: a.dal ?? null, birlesen: a.birlesen ?? [] }),
        adaylar: [], bilesenler: [...bilesen(k.ham, a.ham), ...bilesen(k.ikinci, a.ikinci)], yanUrunler: [],
      })),
    });
    const gonder = await tamam<{ surum: number }>('planlama', `/rota/revizyonlar/${ac.id}/onaya-gonder`, { surum: kayit.surum });
    await tamam('yonetici', `/rota/revizyonlar/${ac.id}/onayla`, { surum: gonder.surum, yururlugeAl: true });
    return ac.id;
  };
  const uygula = (emirId: number) => istek<{ degisenler: string[]; mesaj?: string }>('planlama', 'POST', `/rota/emirler/${emirId}/yururlukteki-rotayi-uygula`, {});
  const guncelle = async (k: Dizi, adimlar: readonly RotaAdimi[] = SURE): Promise<string[]> => {
    await yeniRota(k, adimlar);
    const c = await uygula(k.id);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(k.id, true);
    return c.govde.degisenler;
  };
  // Emrin kalan adımları sırayla sayılıp bitirilir.
  const sonunaKadar = async (emirId: number, adet = 9): Promise<void> => {
    const bekleyen = async () => (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [emirId]))!.n;
    while (await bekleyen() > 0) await t.say(emirId, adet);
  };
  // Aynı ürüne, emrin açıldığı revizyonla ikinci emir; aynı istasyonda.
  const ikinciEmir = async (k: Dizi, adet = 9): Promise<Dizi> => {
    const e = (await o().sahip.tek<{ m: number; r: number; p: number }>('SELECT malzeme_no AS m, kaynak_rota_revizyonu_id AS r, proje_id AS p FROM uretim_emri WHERE id = $1', [k.id]))!;
    const makineler = await o().sahip.sorgu<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.id]);
    const id = (await t.tx((db) => uretimEmriAc(db, t.kim('planlama'), {
      malzemeNo: e.m, adet, teslim: null, kaynakRotaRevizyonId: e.r, projeId: e.p, isEmirleri: makineler.map((x, i) => t.adim(i + 1, x.m)),
    }))).uretimEmriId;
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar)
      SELECT id, $2, 5 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10`, [id, k.ham]);
    await t.makineVer(id, true);
    return { ...k, id };
  };
  // Hammaddenin stoğu: parçanın hâli adımın adıyla ve revizyon harfiyle ("Adım 10/A"), ham madde "ham".
  const haller = async (malzemeId: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ h: string; m: number }>(
    `SELECT CASE WHEN b.statu_id IS NULL THEN 'ham' ELSE coalesce((SELECT a.ad FROM rota_adimi a WHERE a.revizyon_id = s.rota_revizyonu_id AND a.operasyon_id = s.operasyon_id), s.kaynak_adim) || '/' || coalesce(r.harf, '-') END AS h,
            sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id LEFT JOIN rota_revizyonu r ON r.id = s.rota_revizyonu_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, b.statu_id, sign(b.miktar) ORDER BY 1`, [malzemeId])).map((x) => [x.h, x.m]));
  // Adımın numarası -> parçasının sayıldığı revizyonun harfi (boş: emrin revizyonu).
  const adimRevizyonlari = async (emirId: number): Promise<Record<string, string | null>> => Object.fromEntries((await o().sahip.sorgu<{ op: string; h: string | null }>(
    'SELECT i.op_no::text AS op, r.harf AS h FROM uretim_emirleri_is_emri i LEFT JOIN rota_revizyonu r ON r.id = i.statu_revizyonu_id WHERE i.uretim_emri_id = $1 ORDER BY i.sira', [emirId])).map((x) => [x.op, x.h]));
  const emirDurumu = async (emirId: number): Promise<string> => (await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [emirId]))!.d;
  const urunStogu = async (emirId: number): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT coalesce(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [emirId]))!.m;
  const lotAkisiAc = (kisi: number) => o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true', $1)", [kisi]);
  return { ...t, yeniRota, uygula, guncelle, sonunaKadar, ikinciEmir, haller, adimRevizyonlari, emirDurumu, urunStogu, lotAkisiAc };
}
