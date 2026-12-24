import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { StokOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { rolAta } from '../kisiler/disari.ts';
import { canliPlanIhtiyaclari } from '../plan/disari.ts';
import { ihtiyacaVerilen } from './disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5023: verileni ihtiyaçtan düşen öteki okumalar: stok özeti, canlı planın satın almaya giden ihtiyacı, rezerve sütunu, yetkisiz kişi ve
// sorgu sayısı. K numaraları kabul maddeleridir. Veriler uydurmadır.
describe('5023 emre verilen: okuyanlar (gerçek PostgreSQL)', () => {
  const t = verilenOrtami(ellePayiOrtami('verilen_okuyan'));
  const { kur, say, basla, sayimYaz, dagit, kolAyir, verildi, o, tx, oku, satirlar, yonetici } = t;
  const eksikEmir = async (): Promise<number> => (await oku<StokOzetiCevabi>('/stok/ozet')).eksikEmir!;

  test('K15: birinci işin çektiği ikinciye serbest görünmez, ikinci kendi eksiğini görür', async () => {
    const k = await kur({ stok: '60' });
    const ikinci = await kur({ stok: '0' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $1 WHERE malzeme_no = $2', [k.ham, ikinci.ham]);
    await say(k.id, 9);
    assert.deepEqual(await satirlar(k.ham, [k.id, ikinci.id]), { [k.id]: [45, 45, 0, 0], [ikinci.id]: [45, 0, 15, 30] });
  });

  test('K21, K23: rezerve yalnız ham hâlde ayrılandır; stok okumayan verileni aynı görür, rezerveyi görmez', async () => {
    const k = await kur();
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 25)', [k.ham, k.id]);
    const satir = async (kisi?: string) => {
      const c = await oku<MalzemeIhtiyaciCevabi>(`/recete-rota/malzeme-ihtiyaci?emir=${String(k.id)}`, kisi);
      const h = c.emirler[0]!.hammadde.find((x) => x.malzemeNo === k.ham)!;
      return [c.stokGorunur, Number(h.verilen), h.rezerve === null ? null : Number(h.rezerve)];
    };
    assert.deepEqual(await satir(), [true, 0, 25]);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [k.ham]);
    await basla(k.id); await sayimYaz(k.id, 3);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 25)', [k.ham, k.id]);
    assert.deepEqual(await satir(), [true, 20, 25]);
    const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_emir_okur', 'test_emir_okur') RETURNING id"))!.id;
    for (const islem of ['sayfa.recete-rota', 'sayfa.uretim-emirleri']) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    const operator = t.kim('operator').id;
    await tx((db) => rolAta(db, yonetici(), operator, rol));
    await o().sahip.sorgu('DELETE FROM kisi_rolu WHERE kisi_id = $1 AND rol_id <> $2', [operator, rol]);
    assert.deepEqual(await satir('operator'), [false, 20, null]);
  });

  test('K24: malzemesi bütünüyle çekilen iş eksik emir sayılmaz, gerçek eksiği olan sayılır', async () => {
    const depoya = (k: Dizi) => o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1) WHERE malzeme_id = $1 AND statu_id IS NULL", [k.ham]);
    const once = await eksikEmir();
    const k = await kur();
    await say(k.id, 9);
    assert.equal(await eksikEmir(), once);
    await kolAyir(k.id, 2, 3);
    assert.equal(await eksikEmir(), once, 'kol ayrılınca');
    const e = await kur({ stok: '35' });
    await basla(e.id); await sayimYaz(e.id, 3);
    await depoya(e);
    assert.equal(await eksikEmir(), once + 1);
  });

  test('K27: canlı planın satın almaya giden ihtiyacı', async () => {
    const planda = async (k: Dizi): Promise<number> => {
      await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id)
        SELECT i.id, i.makine_id, now(), now() + interval '1 hour', $2 FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
         WHERE (e.id = $1 OR e.ust_emir_id = $1) AND i.makine_id IS NOT NULL ON CONFLICT DO NOTHING`, [k.id, yonetici()]);
      return (await tx((db) => canliPlanIhtiyaclari(db))).find((x) => x.malzemeNo === k.ham)?.miktar ?? 0;
    };
    const k = await kur();
    await say(k.id, 9);
    assert.equal(await planda(k), 0, 'OP10 bitti');
    await kolAyir(k.id, 2, 3);
    assert.equal(await planda(k), 0, 'kol ayrıldı');
    const p = await kur();
    await say(p.id, 9); await basla(p.id); await sayimYaz(p.id, 2);
    await dagit(p.id, [4, 2]);
    assert.equal(await planda(p), 0, 'sürerken dağıtıldı');
    const e = await kur({ stok: '35' });
    await basla(e.id); await sayimYaz(e.id, 3);
    assert.equal(await planda(e), 10, 'gerçek eksik');
  });

  test('K25: sorgu sayısı emir ve parti sayısıyla artmaz; toplu okuma tek tek okumayla aynıdır', async () => {
    const idler: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      idler.push(k.id, ...(i === 0 ? [] : await dagit(k.id, [5, 4])));
    }
    const olc = async (l: readonly number[]) => {
      let s = 0;
      const sonuc = await tx((db) => ihtiyacaVerilen(new Proxy(db, { get: (h, ad, alici): unknown => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...p: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...q: unknown[]) => unknown).apply(h, p); };
      } }) as Db, l));
      return { s, sonuc: sonuc.sort((a, b) => a.emirId - b.emirId) };
    };
    const [bir, hepsi] = [await olc(idler.slice(0, 1)), await olc(idler)];
    assert.equal(hepsi.s, bir.s);
    const tek: typeof hepsi.sonuc = [];
    for (const id of idler) tek.push(...(await olc([id])).sonuc);
    assert.deepEqual(hepsi.sonuc, tek);
  });
});
