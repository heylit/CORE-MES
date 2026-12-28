import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBitir, emirSayim, operatorTerminaliyle, SMARTES_URETIMI, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { isizCikar, type Emir } from './karar-eksisi-ortak.test.ts';

// 5401: hammaddesi tanımsız işte ara adımın parçası stokta görünmez; ürün son adımda girer, hâlini önceki adımların kararı belirler.
// Adetler [serbest, bekleyen, red].
describe('5401 son adımda ürünün girişi, izlenmeyen rota (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac: isAc, adimaBasla, adimaSay, alindi, ayarla, bitir, defter, dogru, ekle, girisleri, gonder, isEmriNo, istasyon, karar, kararVer, kisi, kisiler, kolAyir, o, olc, olur, statu, tx, urunLotu, urunu, ustEmir, uyariyla, yer } = gecenKararOrtami('stok_gecen_izlenmeyen');
  const ikiAdim = () => isAc({ adimlar: 2, girdisiz: true });
  const ucAdim = async () => isAc({ girdisiz: true, op30: await istasyon('talasli'), opler: [10, 20, 30] });
  // OP 10'da 4 parça karar bekler, son adım üçünü sayar.
  const ucuSayilmis = async (): Promise<Emir> => { const e = await ikiAdim(); await adimaSay(e, 10, 4, true); await adimaSay(e, 20, 3); return e; };

  const urunNo = async (e: Emir): Promise<number> => ekle('SELECT malzeme_id::int AS id FROM stok_parti WHERE id = $1', [await urunLotu(e)]);
  const BULUNAMADI = (adet: number): string => `${String(adet)} adet stokta bulunamadı: sevk edilmiş, başka işte kullanılmış ya da stoktan düşülmüş olabilir. Lotu kontrol edin.`;

  test('G6: OP 10 kararını bekleyen parçadan çıkan ürün bekler; ret kırmızıya, onay serbeste çevirir', async () => {
    for (const [ne, ileti, sonuc] of [['ret', '3 adet sonraki adıma geçmişti; orada kırmızıya alındı.', [0, 0, 3]], ['onay', '', [3, 0, 0]]] as const) {
      const e = await ucuSayilmis();
      assert.deepEqual([await urunu(e), await girisleri(e)], [[0, 3, 0], [['karar_bekliyor', 3, 'önceki adımın kararını bekler']]]);
      assert.equal(await kararVer(e, 10, ne), ileti);
      assert.deepEqual(await urunu(e), sonuc, ne);
    }
    await defter();
  });
  test('G5b: 3 sağlam 4 bekleyen parçadan 5 ürün: 3\'ü serbest, 2\'si bekler; G39: önceki adımda sayılmamış fazlası serbesttir', async () => {
    for (const [saglam, sayilan, once, sonra] of [[3, 5, [3, 2, 0], [3, 0, 2]], [0, 6, [2, 4, 0], [2, 0, 4]]] as const) {
      const e = await ikiAdim();
      if (saglam > 0) await adimaSay(e, 10, saglam);
      await adimaSay(e, 10, 4, true);
      await adimaSay(e, 20, sayilan);
      assert.deepEqual(await urunu(e), once);
      await kararVer(e, 10, 'ret');
      assert.deepEqual(await urunu(e), sonra);
    }
    await defter();
  });
  test('sayana kaç adedin önceki adımın kararını beklediği, kaçının orada reddedildiği söylenir', async () => {
    const bekleyen = await ikiAdim(), reddedilen = await ikiAdim(), kendiKarari = await ikiAdim(), kapali = await ikiAdim();
    for (const e of [bekleyen, reddedilen, kendiKarari, kapali]) { await adimaSay(e, 10, 2); await adimaSay(e, 10, 4, true); }
    await kararVer(reddedilen, 10, 'ret');
    assert.deepEqual(await uyariyla(async () => [await adimaSay(bekleyen, 20, 5), await adimaSay(reddedilen, 20, 5), await adimaSay(kendiKarari, 20, 4, true), await adimaSay(bekleyen, 20, -1)]),
      ['3 adet önceki adımın kararını bekliyor.', '3 adet önceki adımda reddedildi, kırmızı girdi.', null, null]);
    assert.equal(await adimaSay(kapali, 20, 5), null, 'uyarı kapalıyken söylenmez');
  });
  test('G7, G8, G8b, G9: reddedilmiş parçadan çıkan kırmızı girer; yeni sağlam önce sayılır, azaltmada önce serbest döner', async () => {
    const e = await ucAdim();
    await adimaSay(e, 10, 4, true);
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 20, 3);
    const say = async (adet: number): Promise<number[]> => { await adimaSay(e, 30, adet); return urunu(e); };
    assert.deepEqual([await say(3), await say(-2), await say(2)], [[0, 0, 3], [0, 0, 1], [0, 0, 3]]);
    assert.deepEqual((await girisleri(e)).map((x) => x[2]), ['', '']);
    await adimaSay(e, 10, 5);
    assert.deepEqual([await say(5), await say(1), await say(-2), await say(-3), await say(-4)], [[5, 0, 3], [5, 0, 4], [3, 0, 4], [0, 0, 4], [0, 0, 0]]);
    await defter();
  });
  test('kararı bekleyen ürünün sayımı azaltılır: karar verilmeden, onaydan ve retten sonra', async () => {
    for (const [ne, sonuclar] of [[null, [[0, 1, 0], [0, 0, 0], [0, 3, 0]]], ['onay', [[1, 0, 0], [0, 0, 0], [3, 0, 0]]], ['ret', [[0, 0, 1], [0, 0, 0], [0, 0, 3]]]] as const) {
      const e = await ucuSayilmis();
      if (ne !== null) await kararVer(e, 10, ne);
      for (const [i, adet] of [-2, -1, 3].entries()) { await adimaSay(e, 20, adet); assert.deepEqual(await urunu(e), sonuclar[i], `${String(ne)} ${String(adet)}`); }
    }
    await defter();
  });
  test('son adım da ilk parça isterse ürünün hepsi onun kararını bekler; reddedilmiş parçadan çıkan baştan kırmızıdır', async () => {
    const karisik = async () => { const e = await ikiAdim(); await adimaSay(e, 10, 3); await adimaSay(e, 10, 4, true); return e; };
    const e = await karisik();
    await adimaSay(e, 20, 5, true);
    assert.deepEqual(await girisleri(e), [['karar_bekliyor', 5, '']]);
    assert.equal(await kararVer(e, 20, 'onay'), '2 adet başka adımın kararını da bekliyor (OP 10); o karar verilince serbest olur.');
    assert.deepEqual(await urunu(e), [3, 2, 0]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await urunu(e), [3, 0, 2]);
    const s = await karisik();
    await kararVer(s, 10, 'ret');
    await adimaSay(s, 20, 5, true);
    assert.deepEqual(await girisleri(s), [['red', 2, 'kararını bekler'], ['karar_bekliyor', 3, '']]);
    await kararVer(s, 20, 'onay');
    assert.deepEqual(await urunu(s), [3, 0, 2]);
    await defter();
  });
  test('G10, G38: OP 10 sayımı sonradan girilir; serbest girmiş ürün retle kırmızıya alınır', async () => {
    const e = await ikiAdim();
    await adimaSay(e, 20, 3);
    await adimaSay(e, 10, 4, true);
    assert.deepEqual(await urunu(e), [3, 0, 0]);
    assert.equal(await kararVer(e, 10, 'ret'), '3 adet serbest üründen kırmızıya alındı.');
    assert.deepEqual(await urunu(e), [0, 0, 3]);
    await defter();
  });
  test('G11b, G11c: serbest girmiş ürünün çıkmışı bulunamaz, yoldaki olduğu gibi kalır; ikisi de söylenir', async () => {
    const serbestGirmis = async () => { const e = await ikiAdim(); await adimaSay(e, 20, 3); await adimaSay(e, 10, 4, true); return e; };
    const c = await serbestGirmis();
    await isizCikar(o().vt, { malzemeId: await urunNo(c), konumId: yer.freze.konum, partiId: await urunLotu(c), statuId: statu.get(20)! }, 2, kisiler.get('yonetici')!);
    assert.equal(await kararVer(c, 10, 'ret'), `1 adet serbest üründen kırmızıya alındı. ${BULUNAMADI(2)}`);
    assert.deepEqual(await urunu(c), [0, 0, 1]);
    const y = await serbestGirmis();
    const t = await gonder({ id: y.id, ist: yer.freze, parti: await urunLotu(y) }, 2, { malzemeId: await urunNo(y), statuId: statu.get(20)!, hedef: { istasyonId: yer.depo.id } });
    assert.match(await kararVer(y, 10, 'ret'), /^1 adet serbest üründen kırmızıya alındı\. 2 adet yolda \(.+\); reddedildi, teslimi durdurun\.$/);
    assert.deepEqual(await urunu(y), [2, 0, 1]);
    await alindi(t, 2);
    await defter();
  });
  test('G11: hepsi stoktan çıkmış ürün için ret bulunamadığını söyler, onay bir şey söylemez; ikisi de stoğu değiştirmez', async () => {
    for (const kalite of ['karar_bekliyor', 'serbest'] as const) for (const [ne, ileti] of [['ret', BULUNAMADI(3)], ['onay', '']] as const) {
      const e = await ikiAdim();
      if (kalite === 'serbest') { await adimaSay(e, 20, 3); await adimaSay(e, 10, 4, true); } else { await adimaSay(e, 10, 4, true); await adimaSay(e, 20, 3); }
      await isizCikar(o().vt, { malzemeId: await urunNo(e), konumId: yer.freze.konum, partiId: await urunLotu(e), statuId: statu.get(20)! }, 3, kisiler.get('yonetici')!, kalite);
      assert.equal(await kararVer(e, 10, ne), ileti, `${kalite} girmiş, ${ne}`);
      assert.deepEqual(await urunu(e), [0, 0, 0]);
    }
    await defter();
  });
  test('ara adımda yalnız reddedilen kalacak kadar azaltma: ondan yapılmış bekleyen ürün ilk kararda kırmızıya alınır, bekler ya da serbest kalmaz', async () => {
    for (const kendi of [false, true]) for (const ne of ['onay', 'ret'] as const) {
      const e = await ucAdim();
      await adimaSay(e, 10, 1);
      await adimaSay(e, 20, 1, true);
      await kararVer(e, 20, 'ret');
      await adimaSay(e, 10, 1, true);
      await adimaSay(e, 20, 1);
      await adimaSay(e, 30, 1, kendi);
      await adimaSay(e, 20, -1);
      assert.deepEqual(await urunu(e), [0, 1, 0]);
      assert.equal(await kararVer(e, kendi ? 30 : 10, ne), '1 adet ürün daha kırmızıya alındı: reddedilen o olabilir, sayımlardan bilinmiyor. Sağlamsa sayımını azaltıp yeniden girin.');
      assert.deepEqual(await urunu(e), [0, 0, 1], ne);
      if (kendi) assert.equal(await kararVer(e, 10, 'onay'), '');
      assert.deepEqual(await urunu(e), [0, 0, 1], ne);
    }
    await defter();
  });
  test('G21: eksik yazılmış sağlam girilip son adım yeniden sayılınca yanlış kırmızı serbest döner', async () => {
    const e = await ikiAdim();
    await adimaSay(e, 10, 4, true);
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 20, 3);
    await adimaSay(e, 10, 3);
    assert.deepEqual(await urunu(e), [0, 0, 3]);
    await adimaSay(e, 20, -3);
    await adimaSay(e, 20, 3);
    assert.deepEqual(await urunu(e), [3, 0, 0]);
    await defter();
  });
  test('G21: son adımı SmartES makinesinde sayılan işte de; terminalden azaltılamaz, ileti SmartES\'i gösterir', async () => {
    const e = await ikiAdim(), isEmriId = await isEmriNo(e.id, 20);
    let onayKimligi = 540_100;
    const smartesten = (adet: number) => tx((db) => smartesSayimi(db, kisiler.get('yonetici')!, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { onayKimligi: (onayKimligi += 1), isEmriId }));
    await o().sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'smartes', uretim_kaynagi_gecerlilik = now() - interval '1 day' WHERE id = (SELECT makine_id FROM uretim_emirleri_is_emri WHERE id = $1)", [isEmriId]);
    await ayarla('smartes.sayim-aktarimi', true);
    try {
      await adimaSay(e, 10, 4, true);
      // SmartES'in ilk sayımı adımın kendi ilk parça kararını da bekler.
      await smartesten(3);
      assert.equal(await kararVer(e, 20, 'onay'), '3 adet başka adımın kararını da bekliyor (OP 10); o karar verilince serbest olur.');
      assert.deepEqual(await urunu(e), [0, 3, 0]);
      assert.equal(await kararVer(e, 10, 'ret'), '3 adet sonraki adıma geçmişti; orada kırmızıya alındı.');
      await adimaSay(e, 10, 3);
      assert.deepEqual(await urunu(e), [0, 0, 3]);
      await assert.rejects(adimaSay(e, 20, -3), { message: SMARTES_URETIMI });
      await smartesten(-3);
      await smartesten(3);
      assert.deepEqual(await urunu(e), [3, 0, 0]);
    } finally { await ayarla('smartes.sayim-aktarimi', null); }
    await defter();
  });
  test('G26: bekler giren ürün üst emre ancak onaylanınca ayrılır', async () => {
    const e = await isAc({ adimlar: 4, girdisiz: true, opler: [10, 40] }), ayrilan = await ustEmir(e, 2);
    await adimaSay(e, 10, 1);
    await adimaSay(e, 10, 4, true);
    await adimaSay(e, 40, 3);
    assert.deepEqual([await urunu(e), await ayrilan()], [[1, 2, 0], 1]);
    await kararVer(e, 10, 'onay');
    assert.deepEqual([await urunu(e), await ayrilan()], [[3, 0, 0], 2]);
    await defter();
  });
  test('G27: iki lot kartlı işte her kartın ürünü kendi parçasının hâlindedir', async () => {
    const e = await ikiAdim(), op = await kisi('operator');
    const kartAc = (sira: number) => ekle(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, $2, $3, $4, $5, 5) RETURNING id', [e.id, sira, yer.hm, kisiler.get('yonetici'), `ORN-UL-${String(e.id)}-${String(sira)}`]);
    const a = await kartAc(91), b = await kartAc(92);
    const kartla = async (opNo: number, adet: number, refakatPartisiId: number, kararBekliyor = false): Promise<void> => {
      const isEmriId = await isEmriNo(e.id, opNo);
      await tx((db) => operatorTerminaliyle(db, () =>
        emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), kararBekliyor ? { kararBekliyor, isEmriId } : { ilkParca: 'gerekmez', isEmriId })));
    };
    await kartla(10, 4, a, true);
    await kararVer(e, 10, 'ret');
    await kartla(10, 5, b);
    await kartla(20, 3, a);
    await kartla(20, 5, b);
    const kartin = async (id: number): Promise<unknown[]> => (await o().vt.sorgu<{ q: string; m: number }>(
      'SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.miktar <> 0 GROUP BY 1', [id])).map((x) => [x.q, x.m]);
    assert.deepEqual([await kartin(a), await kartin(b)], [[['red', 3]], [['serbest', 5]]]);
    await defter();
  });
  test('G17: sağlamı kola ayrılmış işte ilerleyen parça bekleyendir; birleşince kolun getirdiği serbest girer', async () => {
    await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', 'gec');
    try {
      const e = await isAc({ girdisiz: true, op30: await istasyon('talasli'), opler: [10] }), op = await kisi('operator');
      await adimaSay(e, 10, 3);
      await adimaSay(e, 10, 4, true);
      const kol = { ...e, id: await kolAyir(e.id, 3) }, op10 = await isEmriNo(e.id, 10);
      await tx((db) => operatorTerminaliyle(db, () => emirBitir(db, op, e.id, undefined, undefined, op10)));
      for (const [is, adet] of [[e, 4], [kol, 3]] as const) { await adimaBasla(is, 20); await adimaSay(is, 20, adet); }
      await bitir(kol.id, await isEmriNo(kol.id, 20));
      await adimaBasla(e, 30);
      await adimaSay(e, 30, 7);
      assert.deepEqual(await urunu(e), [3, 4, 0]);
      await kararVer(e, 10, 'ret');
      assert.deepEqual(await urunu(e), [3, 0, 4]);
      await defter();
    } finally { await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', null); }
  });
  test('G29: aynı adımın ikinci kararı yalnız sonradan sayılan parçayı çözer', async () => {
    const e = await ucuSayilmis();
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 10, 5, true);
    await adimaSay(e, 20, 4);
    assert.deepEqual(await urunu(e), [0, 4, 3]);
    await kararVer(e, 10, 'onay');
    assert.deepEqual(await urunu(e), [4, 0, 3]);
    await defter();
  });
  test('"Stoğa girişi sınırlar" ayarında önceki adım sayıldıkça giren ürün de kendi parçasının hâlindedir', async () => {
    await ayarla('uretim-emirleri.fazla-sayim-stogu', 'sinirla');
    try {
      const e = await ikiAdim();
      await adimaSay(e, 10, 4, true);
      await adimaSay(e, 20, 6);
      assert.deepEqual(await urunu(e), [0, 4, 0]);
      await adimaSay(e, 10, 1);
      assert.deepEqual(await urunu(e), [1, 4, 0]);
      await adimaSay(e, 10, 3, true);
      assert.deepEqual(await urunu(e), [1, 5, 0]);
      await kararVer(e, 10, 'ret');
      assert.deepEqual(await urunu(e), [1, 0, 5]);
      await defter();
    } finally { await ayarla('uretim-emirleri.fazla-sayim-stogu', null); }
  });
  test('G30: ölçümle ayrılan 2 ve ilk parça bekleyen 2 birlikte sayılmış; ilk parça onayı yalnız kendi 2\'sini serbest bırakır', async () => {
    const e = await ikiAdim();
    await adimaSay(e, 10, 2);
    const a = await dogru(await olc(e, false));
    await adimaSay(e, 10, 2, true);
    await adimaSay(e, 20, 4);
    assert.deepEqual(await urunu(e), [0, 4, 0]);
    await kararVer(e, 10, 'onay');
    assert.deepEqual(await urunu(e), [2, 2, 0]);
    await olur(karar(a.id, { karar: 'saglam', adet: 2 }));
    assert.deepEqual(await urunu(e), [4, 0, 0]);
    await defter();
  });
});
