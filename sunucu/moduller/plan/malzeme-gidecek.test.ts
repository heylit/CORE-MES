import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { GidecekCevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { malzemeIhtiyaciCozucusu } from '../malzeme-izi/disari.ts';
import { malzemeninIhtiyaci } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 5314 H: Malzeme 360'ın "Gidecek" bölümü. Karşılaştırılan sayı /plan/mrp-ihtiyaci'nınkidir. Bölünmüş, birleşen ve dağıtılmış iş
// stok/verilen*.test.ts'te aynı uçla ölçülür. Veriler uydurmadır.
describe('Malzeme 360: Gidecek (gerçek PostgreSQL)', () => {
  const { c, istek, tamam, kartAc, yeniAdim, yururlugeAlinmisRota, durum, kisiEkle, girisCerezi } = planTestOrtami();
  const yol = (id: number) => `/malzeme-izi/malzemeler/${String(id)}/gidecek`;
  const vt = () => durum().ortam!.sahip;
  const gidecek = (id: number, cerez = c.planlama) => tamam<GidecekCevabi>(cerez, 'GET', yol(id));
  const mrp = async (id: number) => (await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', '/plan/mrp-ihtiyaci')).satirlar.find((x) => x.malzeme.id === id);
  const bilesen = (malzemeId: number, miktar: number) => ({ malzemeId, miktar, fireYuzde: 0 });
  async function isAc(malzemeler: [number, number][], adet: number): Promise<{ id: number; no: string }> {
    const rota = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: malzemeler.map(([m, k]) => bilesen(m, k)) })]);
    const { isEmriIdleri } = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet, teslim: null });
    return (await vt().tek<{ id: number; no: string }>('SELECT u.id, u.emir_no AS no FROM uretim_emri u JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id WHERE i.id = $1', [isEmriIdleri[0]]))!;
  }
  const basla = (id: number, gun: string) => vt().sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = $2 WHERE id = $1", [id, `${gun}T09:00:00+03:00`]);
  const bakiye = (malzeme: number, miktar: string) => vt().sorgu(
    "INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, $2, now() FROM stok_konum WHERE kod = 'KABUL'", [malzeme, miktar]);
  const ayir = (malzeme: number, emir: number, miktar: string, statu: number | null = null) => vt().sorgu(
    'INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [malzeme, statu, emir, miktar]);
  const kritik = (malzeme: number, miktar: number) => vt().sorgu('INSERT INTO stok_malzeme_ayari (malzeme_id, kritik_seviye) VALUES ($1, $2)', [malzeme, miktar]);
  // Sayı alanları MRP satırının kendisidir; işlerin toplamı bölümdeki toplamdır.
  async function ayniMi(id: number): Promise<GidecekCevabi> {
    const [g, m] = [await gidecek(id), await mrp(id)];
    const n = (x: string | null | undefined) => (x == null ? null : Number(x));
    assert.deepEqual([g.ihtiyacDurumu, n(g.ihtiyac?.verilecek), n(g.ihtiyac?.serbest), n(g.ihtiyac?.siparis), n(g.ihtiyac?.fasonda), n(g.ihtiyac?.eksik), n(g.ihtiyac?.kritikPayi), g.ihtiyac?.eksikTarihi ?? null],
      ['okundu', m?.brut ?? null, m?.serbest ?? null, m?.acikSiparis ?? null, m?.disarida ?? null, m?.net ?? null, m?.net == null ? null : m.emniyetPayi ?? 0, m?.eksikTarihi ?? null]);
    assert.equal(g.satirlar.reduce((t, s) => t + Number(s.verilecek ?? 0), 0), m?.brut ?? 0, 'işlerin toplamı');
    return g;
  }

  test('MIZ-G1 aynı stoğu paylaşan işler gün sırasıyla; planda olmayanın günü boş; eksik ve kritik seviye payı MRP ile aynı', async () => {
    const ham = await kartAc('hammadde');
    const [gec, erken, plansiz] = [await isAc([[ham, 4]], 10), await isAc([[ham, 3]], 10), await isAc([[ham, 1]], 5)];
    await basla(gec.id, '2026-11-20');
    await basla(erken.id, '2026-11-10');
    await bakiye(ham, '35');
    let g = await ayniMi(ham);
    assert.deepEqual(g.satirlar, [
      { emirId: erken.id, emirNo: erken.no, gun: '2026-11-10', verilecek: '30', ayrilan: null, urunler: [] },
      { emirId: gec.id, emirNo: gec.no, gun: '2026-11-20', verilecek: '40', ayrilan: null, urunler: [] },
      { emirId: plansiz.id, emirNo: plansiz.no, gun: null, verilecek: '5', ayrilan: null, urunler: [] },
    ]);
    assert.deepEqual([g.ihtiyac!.verilecek, g.ihtiyac!.eksik, g.ihtiyac!.eksikTarihi, g.ihtiyac!.kritikPayi], ['75', '40', '2026-11-20', '0']);
    await kritik(ham, 12);
    g = await ayniMi(ham);
    assert.deepEqual([g.ihtiyac!.eksik, g.ihtiyac!.kritikPayi], ['52', '12']);
  });

  test('MIZ-G2 verilen düşer, ayrılan iki kez sayılmaz; tamamı verilen, iptal olan iş listeden çıkar', async () => {
    const ham = await kartAc('hammadde');
    const [a, b] = [await isAc([[ham, 1]], 10), await isAc([[ham, 1]], 8)];
    await bakiye(ham, '10');
    const statu = (await vt().tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, 'OP 10 sonrası', $2, '#112233', 'HM') RETURNING id", [String(ham), `${String(ham)}-o10-g2`]))!.id;
    await ayir(ham, a.id, '4');
    await ayir(ham, b.id, '3', statu);
    const satir = async (id: number) => { const s = (await ayniMi(ham)).satirlar.find((x) => x.emirId === id); return s && [s.verilecek, s.ayrilan]; };
    assert.deepEqual([await satir(a.id), await satir(b.id)], [['10', '4'], ['5', null]], 'işlenmiş ayırma verilmiştir, ayrılan değildir');
    await vt().sorgu('UPDATE stok_rezerve SET miktar = 8 WHERE uretim_emri_id = $1', [b.id]);
    assert.equal(await satir(b.id), undefined, 'tamamı verildi');
    await vt().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [a.id]);
    assert.deepEqual([(await ayniMi(ham)).satirlar, (await gidecek(ham)).ihtiyac], [[], null], 'iptal işin ayrılanı da görünmez');
  });

  test('MIZ-G3 alt ürünün açılımından gelen ihtiyaç işin numarası ve ürünün koduyla; aynı işin doğrudan ihtiyacıyla tek satır', async () => {
    const ham = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [bilesen(ham, 3)] })]);
    const is = await isAc([[yari, 2], [ham, 1]], 5);
    const g = await ayniMi(ham);
    const kod = (await mrp(yari))!.malzeme.kod!;
    assert.deepEqual(g.satirlar, [{ emirId: is.id, emirNo: is.no, gun: null, verilecek: '35', ayrilan: null, urunler: [kod] }]);
    // Stok kaydı olmayan malzemede eksik bilinmez; sıfır yazılmaz.
    assert.deepEqual([g.ihtiyac!.serbest, g.ihtiyac!.eksik, g.ihtiyac!.kritikPayi], [null, null, null]);
  });

  test('MIZ-G4 emirde alternatife geçen malzemenin ihtiyacı alternatif kartta; istenen kart ve ihtiyacı olmayan kart boş', async () => {
    const [istenen, alternatif] = [await kartAc('hammadde'), await kartAc('hammadde')];
    const is = await isAc([[istenen, 2]], 5);
    await vt().sorgu('UPDATE uretim_emirleri_is_emri_bileseni b SET malzeme_no = $2 FROM uretim_emirleri_is_emri i WHERE i.id = b.is_emri_id AND i.uretim_emri_id = $1', [is.id, alternatif]);
    assert.deepEqual((await ayniMi(alternatif)).satirlar.map((s) => [s.emirId, s.verilecek]), [[is.id, '10']]);
    const bos = await ayniMi(istenen);
    assert.deepEqual([bos.ihtiyac, bos.satirlar], [null, []]);
    // Malzemesi tanımsız açık iş hesapta yoktur ve sayılır.
    const once = bos.hesapsizIs!;
    const tanimsiz = await isAc([[istenen, 1]], 1);
    await vt().sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni b USING uretim_emirleri_is_emri i WHERE i.id = b.is_emri_id AND i.uretim_emri_id = $1', [tanimsiz.id]);
    const sonra = await gidecek(istenen);
    assert.deepEqual([sonra.hesapsizIs, sonra.ihtiyac], [once + 1, null]);
  });

  test('MIZ-G5 ihtiyaç yalnız plan.planlama-oku ile: öteki kişide hesap hiç koşmaz, yalnız ayrılan; sayfası olmayan 403; hizmet ve olmayan kart 404', async () => {
    const ham = await kartAc('hammadde');
    const [a] = [await isAc([[ham, 2]], 5), await isAc([[ham, 1]], 3)];
    await bakiye(ham, '10');
    await ayir(ham, a.id, '4');
    const kalite = (await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'kalite'"))!.id;
    await kisiEkle('gidecekkalite', kalite);
    const kaliteci = await girisCerezi('gidecekkalite');
    let kosan = 0;
    malzemeIhtiyaciCozucusu((...x) => { kosan += 1; return malzemeninIhtiyaci(...x); });
    try {
      const yalnizAyrilan = [{ emirId: a.id, emirNo: a.no, gun: null, verilecek: null, ayrilan: '4', urunler: [] }];
      assert.deepEqual(await gidecek(ham, kaliteci), { ihtiyacDurumu: 'yetki-yok', ihtiyac: null, hesapsizIs: null, satirlar: yalnizAyrilan });
      assert.equal(kosan, 0);
      assert.equal((await gidecek(ham, c.mudur)).satirlar.length, 2);
      assert.equal(kosan, 1);
      // Bağ kurulmamışsa sıfır ihtiyaç değil, okunamadı.
      malzemeIhtiyaciCozucusu(null);
      assert.deepEqual(await gidecek(ham), { ihtiyacDurumu: 'okunamadi', ihtiyac: null, hesapsizIs: null, satirlar: yalnizAyrilan });
    } finally { malzemeIhtiyaciCozucusu(malzemeninIhtiyaci); }
    assert.equal((await istek(c.operator, 'GET', yol(ham))).statusCode, 403);
    assert.equal((await istek(c.planlama, 'GET', yol(999999))).statusCode, 404);
  });
});
