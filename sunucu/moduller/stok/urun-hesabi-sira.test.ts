// 5494: operasyonlar sırasız sayıldığında reddedilen parça serbest ürün olmaz. Adetler [serbest, bekleyen, red]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

const AYARLAR = [{}, { lotlu: true }] as const;
const BULUNAMADI = (n: number): string => `${String(n)} adet stokta bulunamadı: sevk edilmiş, başka işte kullanılmış ya da stoktan düşülmüş olabilir. Lotu kontrol edin.`;
const KIRMIZIYA = (n: number): string => `${String(n)} adet serbest üründen kırmızıya alındı.`;

describe('5494 sırasız sayılan iş (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = urunHesabiOrtami('stok_urunhesabi_sira'), { ac, denge, elleVer, istek, olur, o, sayimUyarisi, sonuc, urunuCevir, urunYeri, urunu, yer, yurut } = t;
  const cikar = async (e: Emir, adet: number): Promise<unknown> => olur(istek('yonetici', 'POST', '/stok/cikis', { ...await urunYeri(e), miktar: String(adet), cikisNedeni: 'diger', aciklama: 'ORN' }));
  const depoya = async (e: Emir, adet: number): Promise<void> => {
    const { konumId, ...y } = await urunYeri(e);
    await olur(istek('yonetici', 'POST', '/stok/tasima', { ...y, kaynakKonumId: konumId, hedefKonumId: yer.depo.konum, miktar: String(adet) }));
  };
  // Dördün üçü reddedildi, üründeki üçün ikisi kırmızı; sonra gelen bekleyenle üçüncüsünün de reddedilen olduğu anlaşılır.
  const ikisiKirmizi = async (): Promise<Emir> => {
    const e = await ac();
    await yurut(e, '20+4 10?3 30+3');
    await depoya(e, 1);
    assert.deepEqual(await sonuc(e, '10ret'), [1, 0, 2]);
    return e;
  };

  test('K4: canlıdaki iki sıra ve sağlamı kırmızı sayılan sıra', async () => {
    for (const [olaylar, urun] of [
      ['20+2 10?1 10?4 30+3 10ret 10+1 20+4 30+1 30+2 20+1 10+1 30+1', [2, 0, 5]], ['10?4 10?2 30+1 10+6 10ret 30+1 30+5 30+1 20+7 20+1 30+2 20+1 30+1 20+1 20+1 20+1 30+1', [6, 0, 6]],
      ['10+9 10?4 30+9 10ret 20+13 30+4', [9, 0, 4]],
    ] as const) for (const ayar of AYARLAR) assert.deepEqual(await sonuc(await ac(ayar), olaylar), urun, olaylar);
    await denge();
  });
  test('K16: iki operasyonlu iş ve ham maddesi OP 20\'de olan iş', async () => {
    assert.deepEqual(await sonuc(await ac({ adimlar: 2 }), '10?4 20+3 10+6 20+1 10ret 20+6'), [6, 0, 4]);
    assert.deepEqual(await sonuc(await ac({ adimlar: 2 }), '20+10 10?4 10+6 10ret'), [6, 0, 4]);
    assert.deepEqual(await sonuc(await ac({ es: undefined }), '20+2 10?1 10?4 30+3 10ret 10+1 20+4 30+1 30+2 20+1 10+1 30+1'), [2, 0, 5]);
    await denge();
  });
  test('K7: ürün serbest girdikten sonra ret; reddi ortaya çıkaran karar da sayım da kırmızıya alır ve söyler', async () => {
    // Bekleyen ondan sonraki sayımla ilerlemişse ürün de bekler (5612); ret kırmızıya alır.
    const e = await ac();
    assert.deepEqual(await sonuc(e, '20+10 30+10 10?4 10+6'), [6, 4, 0]);
    assert.deepEqual(await yurut(e, '10ret'), ['4 adet sonraki adıma geçmişti; orada kırmızıya alındı.']);
    assert.deepEqual(await urunu(e), [6, 0, 4]);
    const f = await ikisiKirmizi();
    assert.equal(await sayimUyarisi(f, 10, 4, true), KIRMIZIYA(1));
    assert.deepEqual(await urunu(f), [0, 0, 3]);
    // Şartlı kabul edilmiş ürün de reddedileni karşılar.
    const g = await ikisiKirmizi();
    await urunuCevir(g, 'sartli', 'serbest', 1);
    assert.equal(await sayimUyarisi(g, 10, 4, true), KIRMIZIYA(1));
    await denge();
  });
  test('K8: ürünün bir bölümü ya da hepsi stoktan çıkmışsa kalan kırmızıya alınmaz, söylenir; sonraki sağlam serbest girer', async () => {
    for (const [cikan, kalan] of [[16, 4], [20, 0]] as const) {
      const e = await ac();
      await yurut(e, '30+20 20+20');
      await cikar(e, cikan);
      assert.deepEqual(await yurut(e, '10?4 10ret'), [BULUNAMADI(4)]);
      assert.deepEqual(await sonuc(e, '10+21 20+5 30+5'), [kalan + 5, 0, 0], String(cikan));
      // Son operasyonun kendi getirdiği red kendi girişindedir, bulunamadı denmez.
      await yurut(e, '10?2 10ret 20+2');
      assert.equal(await sayimUyarisi(e, 30, 2), '');
      assert.deepEqual(await urunu(e), [kalan + 5, 0, 2], String(cikan));
    }
    // Reddi sayım ortaya çıkarıyorsa ileti sayımın yanıtındadır, yalnız o sayımın yükselttiği kadar.
    const f = await ikisiKirmizi();
    await cikar(f, 1);
    assert.equal(await sayimUyarisi(f, 10, 4, true), BULUNAMADI(1));
    assert.deepEqual(await urunu(f), [0, 0, 2]);
    await denge();
  });
  test('K8b: başka depoya taşınmış ve yoldaki ürün stoktan çıkmış sayılmaz; serbesti yetmeyenin yoldaki teslimi söylenir', async () => {
    const yola = async (e: Emir, y: Awaited<ReturnType<typeof urunYeri>>, adet: number): Promise<string> =>
      (await olur(istek<{ teslim: { no: string } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: y.malzemeId, miktar: String(adet), statuId: null, partiId: y.partiId, kaynak: { konumId: y.konumId }, hedef: { konumId: yer.depo.konum }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      }))).teslim.no;
    const e = await ac();
    await yurut(e, '30+20 20+20');
    const istasyonda = await urunYeri(e);
    await depoya(e, 10);
    const no = await yola(e, istasyonda, 5);
    assert.deepEqual(await yurut(e, '10?18 10ret'), [`${KIRMIZIYA(15)} 3 adet yolda (${no}); reddedildi, teslimi durdurun.`]);
    assert.deepEqual(await urunu(e), [5, 0, 15]);
    // Depoda bulunan, bulunamayandan düşülür; kalan beşi ürün olarak sayılmamıştır.
    const f = await ac();
    await elleVer(f, 35);
    await yurut(f, '30+20 20+20');
    await depoya(f, 10);
    assert.deepEqual(await yurut(f, '10?25 10ret'), [`${KIRMIZIYA(20)} ${BULUNAMADI(5)}`]);
    await denge();
  });
  test('K10: hurda önce de sonra da sayılsa, hepsi reddedilmişse serbest kalmaz', async () => {
    for (const olaylar of ['30+3 30h2 10+5 20?5 20ret', '30+3 10+5 20?5 20ret 30h2', '30+3 10+5 20?5 30h2 20ret', '20+5 30+3 30h2 10?5 10ret']) for (const ayar of AYARLAR) assert.deepEqual(await sonuc(await ac(ayar), olaylar), [0, 0, 3], olaylar);
    // Reddedilenin kaçının hurdaya çıktığı bilinmez: kırmızı en az ret eksi hurda, en çok rettir.
    for (const [olaylar, sayilan, hurda, ret] of [
      ['10+1 30+3 10+4 30h4 20?7 10+1 10+1 20ret', 7, 4, 7], ['30+2 30+4 30h4 10+1 10+1 10?4 20+2 10?1 20+2 10?3 20+6 10ret', 10, 4, 8], ['30+4 20h2 10+6 20?4 20ret', 4, 0, 4], ['20+6 10h2 30+6 10?6 10ret', 6, 0, 6], ['20+3 30+2 30h2 10?5 10ret 30h2 10?1 20+1 10ret 20+2', 6, 4, 6],
    ] as const) {
      const [serbest, bekleyen, red] = await sonuc(await ac(), olaylar) as [number, number, number];
      assert.equal(bekleyen, 0, olaylar);
      assert.equal(serbest + red, sayilan - hurda, olaylar);
      assert.ok(red >= Math.max(0, ret - hurda) && red <= ret, `${olaylar}: ${String(red)}`);
    }
    await denge();
  });
  test('K11: kalitenin üründe elle değiştirdiği hesaba katılmaz ve geri alınmaz', async () => {
    const kabul = await ac();
    assert.deepEqual(await sonuc(kabul, '20+5 30+5 10?5 10ret'), [0, 0, 5]);
    await urunuCevir(kabul, 'serbest', 'red', 2);
    assert.deepEqual(await sonuc(kabul, '30-5 30+5'), [2, 0, 3]);
    assert.deepEqual(await sonuc(kabul, '10+1 20+1 30+1'), [3, 0, 3]);
    // Ters yönü: kalite sağlam ürünü kırmızıya almış, sonra ret gelmiş.
    const alinan = await ac();
    await yurut(alinan, '20+10 30+10');
    await urunuCevir(alinan, 'red', 'serbest', 3);
    assert.deepEqual(await sonuc(alinan, '10?4 10ret 10+6'), [3, 0, 7]);
    await denge();
  });
  test('K12: "Stoğa girişi sınırlar" açıkken yalnız stoğa giren ürünün reddi yazılır', async () => {
    await t.ayarla('uretim-emirleri.fazla-sayim-stogu', 'sinirla');
    try {
      const e = await ac();
      assert.deepEqual(await sonuc(e, '30+10 10?4 10+6 10ret'), [0, 0, 0]);
      assert.deepEqual(await sonuc(e, '20+10'), [6, 0, 4]);
      const f = await ac();
      await elleVer(f, 35);
      assert.deepEqual(await sonuc(f, '10+31 10?4 10ret 20+35 30+35'), [31, 0, 4]);
      // Son operasyonda öncekinden çok sayılmışsa, sonradan çıkan red de yansıyanın içinde aranır.
      for (const [olaylar, iz] of [['10ret 30+3 10?4', [[1, 0, 2], [1, 0, 2], [0, 1, 3]]], ['30+3 10ret', [[1, 2, 0], [0, 0, 3]]]] as const) {
        const g = await ac();
        await yurut(g, '20+4 10?3 30+3');
        await depoya(g, 1);
        assert.deepEqual(await t.izle(g, olaylar), iz, olaylar);
      }
    } finally { await t.ayarla('uretim-emirleri.fazla-sayim-stogu', null); }
    await denge();
  });
  test('K13: sayım geçmişinin bilmediği kusuru olan işte ürün, düştüğü satırın kalitesini taşımayı sürdürür', async () => {
    // Uygunsuz ya da kararını bekleyen ham maddeden yapılan ve ara operasyonda lot kararıyla kırmızıya alınan parça serbest ürün olmaz.
    // Kararın serbest bıraktığı iki parça OP 20'nin eksisini hemen kapatır: biri reddedilenin yerine geçer, biri serbest kalır (5754).
    for (const [hal, urun] of [['red', [0, 0, 7]], ['karar_bekliyor', [1, 4, 2]]] as const) {
      const ham = await ac();
      await t.hamHali(ham, hal);
      assert.deepEqual(await sonuc(ham, '20+3 10?2 10ret 10+5 20+4 30+7'), urun, hal);
    }
    const ara = await ac(), { id } = await t.kisi('yonetici');
    await yurut(ara, '20+3 10?2 10+5 20+4 10ret');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: ara.parti, hedef: 'red', aciklama: 'ORN karar', satirlar: [{ konumId: yer.freze.konum, statuId: t.statu.get(20)!, kaliteDurumu: 'serbest', miktar: '2' }] }));
    assert.deepEqual(await sonuc(ara, '30+7'), [3, 0, 4]);
    await denge();
  });
  test('K21, K23: aynı ürüne iki ayrı karar; kırmızı hesaptaki toplamı aşmaz', async () => {
    const e = await ac();
    assert.deepEqual(await sonuc(e, '20+3 10?3 30+3 10ret 10?2 20+2 30+2 10onay 10?4 20+4 30+4 10ret'), [2, 0, 7]);
    const f = await ac();
    assert.deepEqual(await sonuc(f, '20+10 30+10 10?4 20?3 10+6 10ret 20ret'), [6, 0, 4]);
    await denge();
  });
  // Son operasyon bittikten sonra ölçümü sınır dışı çıkar: 6 parça ayrılır, 2'si reddedilir. Sonra OP 10'un reddi gelir.
  test('K19: ölçümle reddedilen ikinci kez kırmızıya alınmaz', async () => {
    for (const [once, sonra] of [['10+6 10?4 20+10 30+10', '10ret'], ['20+4 10+6 10?4 20+6 30+10', '10ret'], ['20+4 10+6 10?4 20+6 30+10', '10ret 10+1']] as const) {
      const e = await ac();
      await yurut(e, once);
      const is = (await o().vt.tek<{ id: number; makine: number }>('SELECT id::int AS id, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e.id]))!;
      const a = await t.dogru(await t.olc(e, false, { op: 30, makine: is.makine }));
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 10 WHERE id = $1", [is.id]);
      assert.equal((await t.karar(a.id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' })).durum, 200);
      assert.equal((await t.karar(a.id, { karar: 'saglam', adet: a.ayrilacak - 2 })).durum, 200);
      assert.deepEqual(await sonuc(e, sonra), [4, 0, 6], `${once} ${sonra}`);
    }
    await denge();
  });
  test('K9: son ve ara operasyonun sayımı azaltılıp yeniden girilince ürün aynıdır', async () => {
    const e = await ac();
    assert.deepEqual(await sonuc(e, '20+10 30+10 10+6 10?4 10ret'), [6, 0, 4]);
    for (const olaylar of ['30-10 30+10', '30-3 30+3', '10+3 20+3 20-2 20+2 20-3 10-3']) assert.deepEqual(await sonuc(e, olaylar), [6, 0, 4], olaylar);
    await denge();
  });
});
