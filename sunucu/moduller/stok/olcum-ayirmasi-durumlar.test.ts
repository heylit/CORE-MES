// 4877 D3c: ayrılan parça beklerken öteki işler (ilk parça onayı, hatalı kaydı, eşzamanlı istek, hata, geç gelen sayım). Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { yoldaKararsizIletisi } from './kurallar.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';

describe('ayrılan parça beklerken (4877 D3c; gerçek PostgreSQL)', () => {
  const {
    ayrinti, basla, bitir, cevapla, denge, dogru, emirAc, gonder, hataliKarari, isEmriNo, istek, kalite, karar, kisi, kisiler, liste, o, olc, olur, onizle, ret, say, sayim, tx, yer, yeniFreze,
  } = olcumAyirmasiOrtami('olcum_ayirma_durum');
  const acilan = async (): Promise<Emir> => { await yeniFreze(); const e = await emirAc(35); await basla(e.id); return e; };
  const sayilan = async (adet: number): Promise<Emir> => { const e = await acilan(); await say(e.id, adet); return e; };
  // İlk parça onayı gelmeden sayılan.
  const ilkSay = async (e: Emir, adet: number, refakatPartisiId?: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), { kararBekliyor: true }));
  };
  const ilkKarar = async (e: Emir, ne: 'onay' | 'ret', gorulen: { sonOlcumId?: null } = {}) =>
    istek<{ adet: number }>('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar: ne, isEmriId: await isEmriNo(e.id, 10), gerekce: 'ORN gerekçe', ...gorulen });
  // Sayımın bekleyeni ile stokun bekleyeni ayrışmaz; defter tutar.
  const tutar = async (e: Emir): Promise<void> => {
    const [saglam, ilk, ayrilan, red] = await sayim(e);
    assert.deepEqual(await kalite(), [saglam, ilk! + ayrilan!, red]);
    await denge();
  };
  const saat = async (geri: number): Promise<string> => (await o().vt.tek<{ z: string }>("SELECT to_json(now() - make_interval(mins => $1)) #>> '{}' AS z", [geri]))!.z;
  // Son sayımın anı geriye alınır: SmartES kopması ya da saatli elle giriş.
  const sayimiGeriAl = async (e: Emir, z: string): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi DISABLE TRIGGER USER');
    try { await o().sahip.sorgu('UPDATE uretim_sayimi SET zaman = $2 WHERE id = (SELECT max(id) FROM uretim_sayimi WHERE emir_id = $1)', [e.id, z]); } finally { await o().sahip.sorgu('ALTER TABLE uretim_sayimi ENABLE TRIGGER USER'); }
  };

  test('K6, K35: ilk parça kararı ayrılana dokunmaz, yalnız kendi bekleyenini açar ya da reddeder', async () => {
    for (const [ne, beklenen] of [['onay', [5, 0, 8, 0, 0]], ['ret', [0, 0, 8, 5, 0]]] as const) {
      const e = await sayilan(8);
      await dogru(await olc(e, false));
      await olc(e, true);
      await ilkSay(e, 5);
      assert.deepEqual(await sayim(e), [0, 5, 8, 0, 0]);
      assert.deepEqual((await olur(ilkKarar(e, ne))).adet, 5);
      assert.deepEqual(await sayim(e), beklenen);
      await tutar(e);
    }
    const e = await sayilan(4);
    await dogru(await olc(e, false));
    const { emirler } = await olur(istek<{ emirler: { uretimEmriId: number }[] }>('yonetici', 'GET', '/kalite-merkezi/ilk-parca/bekleyenler'));
    assert.deepEqual(emirler.filter((x) => x.uretimEmriId === e.id), [], 'yalnız ayrılanı olan adım ilk parça listesinde durmaz');
    await ret(ilkKarar(e, 'onay', { sonOlcumId: null }), 409, /./);
    assert.deepEqual(await sayim(e), [0, 0, 4, 0, 0]);
  });

  test('5327 K10: ayrılan parça varken bekleyenin bir kısmı yolda: karar yoldakini ve bekleyeni çevirir, ayrılan bekler', async () => {
    for (const [ne, hal] of [['onay', 'serbest'], ['ret', 'red']] as const) {
      const e = await sayilan(3);
      await dogru(await olc(e, false));
      await olc(e, true);
      await ilkSay(e, 5);
      const t = await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
      await olur(ilkKarar(e, ne));
      assert.deepEqual(await sayim(e), ne === 'onay' ? [5, 0, 3, 0, 0] : [0, 0, 3, 5, 0]);
      assert.equal((await o().vt.tek<{ k: string }>('SELECT kalite_durumu AS k FROM stok_teslim WHERE id = $1', [t.id]))!.k, hal);
      await tutar(e);
      assert.deepEqual(await kalite(e.ist.konum), ne === 'onay' ? [5, 3, 0] : [0, 3, 5]);
    }
  });

  test('5327: sınır dışı ölçüm aralığındaki parça yoldayken onay onu serbest bırakır ve ayrılamadığını söyler', async () => {
    for (const yol of [3, 5]) {
      const e = await acilan();
      await ilkSay(e, 5);
      await dogru(await olc(e, false));
      const t = await gonder(e, yol, { kaliteDurumu: 'karar_bekliyor' });
      const c = await olur(ilkKarar(e, 'onay')) as { adet: number; uyari?: string };
      assert.match(c.uyari ?? '', new RegExp(`aralığındaki ${String(yol)} parça yolda olduğu için ayrılamadı`));
      assert.deepEqual([c.adet, await sayim(e)], [5, [yol, 0, 5 - yol, 0, 0]]);
      assert.equal((await o().vt.tek<{ k: string }>('SELECT kalite_durumu AS k FROM stok_teslim WHERE id = $1', [t.id]))!.k, 'serbest');
      await denge();
    }
  });
  test('5327: kartlı sayım kartsız düzeltilmişse karar kartların değil adımın toplamı kadar parçayı çevirir', async () => {
    const e = await sayilan(3);
    await dogru(await olc(e, false));
    await olc(e, true);
    const kart = (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, partiId: e.parti }))).refakat.id;
    await ilkSay(e, 5, kart);
    await ilkSay(e, -2);
    assert.deepEqual([(await olur(ilkKarar(e, 'ret'))).adet, await sayim(e)], [3, [0, 0, 3, 3, 0]]);
    await tutar(e);
  });
  test('5327 T-j: ayrılanla aynı teslimde yola çıkmış, karardan büyük teslim bölünmez; yerdeki çevrilir, kalan söylenir', async () => {
    const e = await sayilan(3);
    await dogru(await olc(e, false));
    await olc(e, true);
    await ilkSay(e, 5);
    const t = await gonder(e, 6, { kaliteDurumu: 'karar_bekliyor' });
    const c = await olur(ilkKarar(e, 'ret')) as { adet: number; uyari?: string };
    assert.deepEqual([c.adet, c.uyari], [5, yoldaKararsizIletisi('3')]);
    assert.equal((await o().vt.tek<{ k: string }>('SELECT kalite_durumu AS k FROM stok_teslim WHERE id = $1', [t.id]))!.k, 'karar_bekliyor');
    assert.deepEqual([await sayim(e), await kalite(e.ist.konum)], [[0, 0, 3, 5, 0], [0, 6, 2]]);
    await denge();
  });

  test('K43: ilk parça bekleyeni sınır dışı ölçümden sonra onaylanırsa sorgusuz açılmaz, ayrılana geçer', async () => {
    const e = await acilan();
    await ilkSay(e, 5);
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, a.neden, await sayim(e)], [0, 'parcaYok', [0, 5, 0, 0, 0]]);
    await ilkSay(e, -1);
    assert.deepEqual(await sayim(e), [0, 4, 0, 0, 0]);
    const isEmriId = await isEmriNo(e.id, 10);
    const panel = async () => (await olur(istek<{ onaydaAyrilacak: number }>('yonetici', 'GET', `/kalite-merkezi/ilk-parca/${String(e.id)}/olculer?isEmriId=${String(isEmriId)}`))).onaydaAyrilacak;
    const terminal = async () => (await olur(istek<{ adimlar: { ayrilan: number }[] }>('operator', 'GET', `/adimli-emirler/${String(e.id)}/adim-durumu/terminal`))).adimlar.map((x) => x.ayrilan);
    assert.deepEqual([await panel(), await terminal()], [4, [0, 0, 0]], 'onay penceresi kaç parçanın ayrılacağını söyler');
    await olur(ilkKarar(e, 'onay'));
    assert.deepEqual([await sayim(e), (await liste(e)).map((x) => [x.acik, x.neden])], [[0, 0, 4, 0, 0], [[4, null]]]);
    assert.deepEqual([await panel(), await terminal()], [0, [4, 0, 0]]);
    await tutar(e);
    await olc(e, true);
    await say(e.id, 3);
    assert.deepEqual(await sayim(e), [3, 0, 4, 0, 0]);
    await tutar(e);
  });

  test('K13, K19, K44: hatalı kaydı önce ya da sonra açılsın, iki bekleyen karışmaz; ayrılandan açılan kayıt hurdaya gidince bir kez düşer', async () => {
    const e = await sayilan(8);
    await olur(istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 2, saglamdan: true }));
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, await sayim(e)], [6, [0, 0, 6, 0, 0]]);
    const once = (await denge()).toplam;
    const h = await olur(karar(a.id, { karar: 'hatali', adet: 1, hurdaNedeniKodu: 'ORN-HN' }));
    const kayit = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [e.id]))!.id;
    assert.equal(h.acik, 5);
    await ret(istek('yonetici', 'POST', `/uretim-emirleri/${String(e.id)}/hatali-kayitlari/${String(kayit)}/iptal`), 409, /kaliteden düzeltilir/);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = (SELECT kalite_is_emri_id FROM uretim_emirleri_hatali_kaydi WHERE id = $1)', [kayit, yer.kalite.id]);
    await hataliKarari({ kayit, kol: h.hedefEmir!.id }, 'hurda');
    assert.deepEqual([Number(once) - Number((await denge()).toplam), await sayim(e)], [1, [0, 0, 5, 0, 0]]);
  });

  test('K8, K9: aynı anda iki "doğru", sayım, taşıma ve karar kilitlenmez; parça bir kez ayrılır, toplamlar tutar', async () => {
    for (const tersi of [false, true]) {
      const e = await sayilan(8);
      const [bir, iki] = [await olc(e, false, { balon: 1 }), await olc(e, false, { balon: 2 })];
      const [g1, g2] = [await onizle(bir), await onizle(iki)];
      const sirala = <T>(l: [() => Promise<T>, () => Promise<T>]): Promise<T[]> => Promise.all((tersi ? [...l].reverse() : l).map((f) => f()));
      assert.deepEqual((await sirala([() => cevapla(bir, g1), () => cevapla(iki, g2)])).map((x) => x.durum).sort(), [200, 409]);
      assert.deepEqual(await sayim(e), [0, 0, 8, 0, 0]);
      await tutar(e);
      const f = await sayilan(6);
      const olcum = await olc(f, false);
      const g = await onizle(olcum);
      const c = await sirala<number>([() => cevapla(olcum, g).then((x) => x.durum), () => say(f.id, 2).then(() => 0)]);
      if (c.includes(409)) await dogru(olcum);
      assert.deepEqual(await sayim(f), [0, 0, 8, 0, 0]);
      await tutar(f);
      const h = await sayilan(6);
      const o3 = await olc(h, false);
      const g3 = await onizle(o3);
      const l = await sirala<{ durum: number }>([
        () => cevapla(o3, g3), () => gonder(h, 1).then(() => ({ durum: 200 }), () => ({ durum: 409 })),
      ]);
      assert.ok(l.some((x) => x.durum === 200) && l.every((x) => x.durum === 200 || x.durum === 409), JSON.stringify(l.map((x) => x.durum)));
      await tutar(h);
    }
  });

  test('K22c: ayırma sürerken istasyondan 1 parça çıkarsa adet kilitten sonra hesaplanır', async () => {
    const e = await sayilan(8);
    const olcum = await olc(e, false);
    const g = await onizle(olcum);
    await gonder(e, 1);
    await ret(cevapla(olcum, g), 409, /Ayrılacak parça değişti/);
    const a = await dogru(olcum);
    assert.deepEqual([a.ayrilacak, a.kalan], [7, [{ yer: 'yolda', adet: 1 }]]);
    assert.deepEqual([await sayim(e), await kalite()], [[1, 0, 7, 0, 0], [1, 7, 0]]);
  });

  test('K10: ayırmada hata olursa cevap kalır, sayım ve stok değişmez, iş açık kalır; kilit çakışması iş açmaz', async () => {
    const sh = o().sahip;
    await sh.sorgu('CREATE SEQUENCE orn_sira');
    await sh.sorgu(`CREATE FUNCTION orn_boz() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$ BEGIN
      IF TG_ARGV[0] = 'hep' THEN RAISE EXCEPTION 'orn hata'; END IF;
      IF nextval('orn_sira') = 1 THEN RAISE EXCEPTION 'orn çakışma' USING ERRCODE = '40P01'; END IF; RETURN NEW; END $f$`);
    const e = await sayilan(8);
    await sh.sorgu("CREATE TRIGGER orn_boz BEFORE INSERT ON uretim_sayimi FOR EACH ROW WHEN (NEW.ayirma_id IS NOT NULL) EXECUTE FUNCTION orn_boz('hep')");
    const a = await dogru(await olc(e, false));
    await sh.sorgu('DROP TRIGGER orn_boz ON uretim_sayimi');
    assert.deepEqual([await sayim(e), await kalite(), (await liste(e)).map((x) => [x.acik, x.neden])], [[8, 0, 0, 0, 0], [8, 0, 0], [[0, 'hata']]]);
    const yol = `/kalite-merkezi/ayirmalar/${String(a.id)}`;
    const g = await olur(istek<{ ayrilacak: number; kalan: [] }>('yonetici', 'GET', `${yol}/onizleme`));
    await sh.sorgu("CREATE TRIGGER orn_boz BEFORE INSERT ON uretim_sayimi FOR EACH ROW WHEN (NEW.ayirma_id IS NOT NULL) EXECUTE FUNCTION orn_boz('bir')");
    await olur(istek('yonetici', 'POST', `${yol}/yeniden-ayir`, { gorulen: { ayrilacak: g.ayrilacak, kalan: g.kalan } }));
    await sh.sorgu('DROP TRIGGER orn_boz ON uretim_sayimi');
    assert.deepEqual([await sayim(e), (await liste(e)).map((x) => [x.acik, x.neden])], [[0, 0, 8, 0, 0], [[8, null]]]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_ayirma_denemesi WHERE ayirma_id = $1', [a.id]))!.n, 2, 'çakışan istek yinelenir, deneme yazmaz');
    await tutar(e);
  });

  test('K22b: geçmiş girişiyle sayılan ayrılmaz, kalanda görünür', async () => {
    const e = await sayilan(5);
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_sayimi SET kaynak = 'gecmis' WHERE emir_id = $1", [e.id]);
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi ENABLE TRIGGER USER');
    await say(e.id, 3);
    const g = await onizle(await olc(e, false));
    assert.deepEqual([g.ayrilacak, g.kalan], [3, [{ yer: 'gecmis', adet: 5 }]]);
  });

  test('K46: geç gelen sayım kendi anına göre ayrılır; uygun ölçümden önce gelen sınır dışı öncesi sayım sağlam kalır', async () => {
    const e = await sayilan(1);
    await sayimiGeriAl(e, await saat(180));
    await olc(e, true, { an: await saat(135) });
    await dogru(await olc(e, false, { an: await saat(120) }));
    await olc(e, true, { an: await saat(60) });
    const isEmriId = await isEmriNo(e.id, 10);
    const gecSay = async (dk: number): Promise<void> => {
      await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/elle-hareket`, {
        isEmriId, baslangic: await saat(dk + 5), bitis: await saat(dk), saglam: 2, hurda: 0, hurdaNedeniId: null, operatorId: kisiler.get('operator'), makineId: e.ist.makine, not: null, engelOnayi: true,
      }));
    };
    await gecSay(90);
    assert.deepEqual(await sayim(e), [1, 0, 2, 0, 0]);
    await gecSay(150);
    await gecSay(30);
    assert.deepEqual(await sayim(e), [5, 0, 2, 0, 0]);
    await tutar(e);
  });

  test('K41, K45: defterde "kaliteye ayrıldı" görünür, ölçüm yazıldığı günkü sonucuyla sayılır', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await olur(karar(a.id, { karar: 'saglam', adet: 3 }));
    const { kayitlar } = await olur(istek<{ kayitlar: { olay: string; adet: number | null }[] }>('yonetici', 'GET', `/uretim-emirleri/${String(e.id)}`));
    const satirlar = kayitlar.filter((k) => k.olay.startsWith('kalite')).map((k) => [k.olay, k.adet]);
    assert.ok(satirlar.some(([olay, adet]) => olay === 'kalite_ayirma' && adet === 8), JSON.stringify(satirlar));
    assert.ok(!satirlar.some(([olay, adet]) => olay !== 'kalite_ayirma' && (adet as number) < 0), JSON.stringify(satirlar));
    await bitir(e.id);
    const d = await ayrinti(a.id);
    assert.deepEqual([d.acik, d.yerinde, d.kararlar.length], [5, 5, 1]);
  });
});
