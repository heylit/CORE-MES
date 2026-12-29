import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KuyrukYazCevabi, MotorYerlesimiCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { atolye } from './adim-nedenleri-ortak.test.ts';
import { calismaTaslagiYaz } from './disari.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 5600: adımda adıyla seçilmiş kişinin vardiyası yoksa motor ona yer önermez; kuyruk yazımında onun işi öteki işleri durdurmaz. Veriler uydurmadır.
describe('vardiyası seçilmemiş kişinin işi (5600)', { timeout: 280_000 }, () => {
  const o = planTestOrtami();
  const w = atolye(o);
  type Yer = { tur: 'kisi' | 'makine'; id: number };
  const kisi = (id: number): Yer => ({ tur: 'kisi', id }), makine = (id: number): Yer => ({ tur: 'makine', id });
  const adim = (kaynak: Yer, ek: Partial<AdimGirdisi> = {}) => o.yeniAdim({ kaynak, ayarSuresiDk: 0, birimSureDk: 2, ...ek });
  const kur = async () => {
    const m = await w.merkez(true), el = await w.istasyon(m.id, true), t = await w.makine((await w.istasyon(m.id)).id);
    return { m, el, t, yok: await w.kisi([el.id], null), iyi: await w.kisi([el.id], 'merkezde') };
  };
  const seciliNeden = (k: { id: number; ad: string }) => ({ neden: `${k.ad} kişisinin vardiyası seçilmedi.`, nedenKodu: 'kisi-vardiyasiz', hedef: { tur: 'kisi', id: k.id, ad: k.ad } });
  const oneri = () => o.tamam<MotorYerlesimiCevabi>(o.c.planlama, 'GET', '/plan/motor-yerlesimi');
  const sade = <T extends { neden: string; nedenKodu?: unknown; hedef?: unknown }>(x: T | undefined) => (x === undefined ? null : { neden: x.neden, nedenKodu: x.nedenKodu, hedef: x.hedef ?? null });
  const bul = (p: PlanCevabi, id: number) => [...p.yerlesimler, ...p.yerlesmemis].find((x) => x.isEmriId === id)!;
  const kuyruklar = async (l: [Yer, [number, { no: number; adet: number }?][]][]) => {
    const p = await o.planOku();
    return l.map(([kaynak, isler]) => ({
      kaynak, baslangic: ileriAn(1, 8).toISOString(),
      isler: isler.map(([id, parca]) => ({ emirNo: bul(p, id).emirNo, opNo: bul(p, id).opNo, dondurulmus: false, elle: false, ...(parca ? { parca } : {}) })),
    }));
  };
  const yaz = async (l: Parameters<typeof kuyruklar>[0], taslak?: { id: number; surum: number }) => {
    const r = await o.istek(o.c.planlama, 'POST', '/plan/kuyruklari-yaz', { kuyruklar: await kuyruklar(l), ...(taslak ? { taslak } : {}) });
    assert.equal(r.statusCode, 200, r.body);
    const cevap = r.json<KuyrukYazCevabi>();
    return { cevap, p: await o.planOku(cevap.taslak) };
  };
  const yerleri = (p: PlanCevabi, ...idler: number[]) => idler.map((id) => p.yerlesimler.find((x) => x.isEmriId === id)?.kaynak ?? null);

  test('motor önerisi: vardiyasız kişiye yer verilmez, ardılı bekler; rotadaki vardiyalı yedek kişi varsa iş onundur; öteki iş yerleşir', async () => {
    const { yok, iyi, t } = await kur();
    const [ilk, ardil] = await o.isEmirleriAc([adim(kisi(yok.id)), adim(makine(t.id), { bilesenler: [] })]) as [number, number];
    const yedek = { adaylar: [{ kaynak: kisi(iyi.id), ayarSuresiDk: 0, birimSureDk: 2 }] };
    const yedekliler = [await w.is(kisi(yok.id), yedek), await w.is(kisi(yok.id), yedek), await w.is(kisi(yok.id), yedek)];
    const saglam = await w.is(makine(t.id));
    const m = await oneri();
    const yeri = (id: number) => m.yerlesimler.find((y) => y.isEmriId === id)?.kaynak ?? null, nedeni = (id: number) => m.yerlesmeyen.find((y) => y.isEmriId === id);
    assert.deepEqual([yeri(ilk), yeri(ardil), yeri(saglam)], [null, null, makine(t.id)]);
    assert.deepEqual(yedekliler.map(yeri), yedekliler.map(() => kisi(iyi.id)), 'yedek kişi dolu olsa da iş vardiyasız kişiye kaymaz');
    assert.deepEqual(sade(nedeni(ilk)), seciliNeden(yok));
    assert.equal(nedeni(ardil)?.nedenKodu, 'oncul');
    await w.vardiyaVer(yok.id, o.durum().tamGun[0]!);
    const s = await oneri();
    assert.deepEqual([ilk, ardil].map((id) => s.yerlesimler.find((y) => y.isEmriId === id)?.kaynak ?? null), [kisi(yok.id), makine(t.id)], 'vardiya seçilince ikisi de yerleşir');
  });

  test('kuyruk yazımı: vardiyasız kişinin işi ve zincirdeki ardılları nedeniyle döner, sağlam makine ve kişi işi yazılır', async () => {
    const { yok, iyi, t } = await kur();
    const [a, b, c] = await o.isEmirleriAc([adim(kisi(yok.id)), adim(makine(t.id), { bilesenler: [] }), adim(kisi(iyi.id), { bilesenler: [] })]) as [number, number, number];
    const makineIsi = await w.is(makine(t.id)), kisiIsi = await w.is(kisi(iyi.id));
    const { cevap, p } = await yaz([[makine(t.id), [[b], [makineIsi]]], [kisi(iyi.id), [[c], [kisiIsi]]], [kisi(yok.id), [[a]]]]);
    assert.deepEqual(yerleri(p, makineIsi, kisiIsi, a, b, c), [makine(t.id), kisi(iyi.id), null, null, null]);
    assert.deepEqual([cevap.yazilan, cevap.atlanan], [2, 0]);
    const no = bul(p, a).emirNo;
    assert.deepEqual(cevap.yerlesmeyen?.map((x) => [x.emirNo, x.opNo, x.nedenKodu]).sort(), [[no, 10, 'kisi-vardiyasiz'], [no, 20, 'oncul'], [no, 30, 'oncul']]);
    assert.deepEqual(sade(cevap.yerlesmeyen!.find((x) => x.opNo === 10)), seciliNeden(yok));
    assert.deepEqual(sade(p.yerlesmemis.find((x) => x.isEmriId === a)), seciliNeden(yok), 'taslak da aynı nedeni yazar');
  });

  test('taslakta yeri olan iş: kişinin vardiyası kalkınca yeniden yazımda zincirin eski yeri kalkar ve boşalır, taslağın kaydında durur', async () => {
    const { el, t, iyi } = await kur();
    const ikinci = await w.kisi([el.id], 'merkezde');
    const [a, b] = await o.isEmirleriAc([adim(kisi(iyi.id)), adim(kisi(ikinci.id), { bilesenler: [] })]) as [number, number];
    const saglam = await w.is(kisi(ikinci.id), { birimSureDk: 10 }), makineIsi = await w.is(makine(t.id));
    const kuyruk: Parameters<typeof yaz>[0] = [[kisi(iyi.id), [[a]]], [kisi(ikinci.id), [[b], [saglam]]], [makine(t.id), [[makineIsi]]]];
    const ilk = await yaz(kuyruk);
    assert.deepEqual(yerleri(ilk.p, a, b, saglam, makineIsi), [kisi(iyi.id), kisi(ikinci.id), kisi(ikinci.id), makine(t.id)]);
    await w.sahip().sorgu('DELETE FROM vardiya_kisi WHERE kisi_id = $1', [iyi.id]);
    const son = await yaz(kuyruk, { id: ilk.p.taslak!.id, surum: ilk.p.taslak!.surum });
    assert.deepEqual(yerleri(son.p, a, b, saglam, makineIsi), [null, null, kisi(ikinci.id), makine(t.id)]);
    assert.equal(son.p.yerlesimler.find((x) => x.isEmriId === saglam)!.baslangic, ileriAn(1, 8).toISOString(), 'kalkan ardılın yeri dolu sayılmaz');
    const kayit = await w.sahip().tek<{ ozet: string; idler: number[] }>('SELECT ozet, is_emri_idleri AS idler FROM plan_senaryo_degisikligi WHERE senaryo_id = $1 ORDER BY id DESC LIMIT 1', [son.cevap.taslak]);
    assert.deepEqual([...kayit!.idler].sort((x, y) => x - y), [a, b, saglam, makineIsi].sort((x, y) => x - y), 'yeri kalkan iş de kayıttadır: canlıya alınınca canlıdan da kalkar');
    assert.match(kayit!.ozet, /2 iş yerleşmedi/);
  });

  test('elle yazıldığı kişinin vardiyası sonradan kalkan iş motor önerisinde o kişiye yeniden dizilmez, yazılı yerinde kalır', async () => {
    const { yok, iyi } = await kur();
    const a = await w.is(kisi(yok.id), { adaylar: [{ kaynak: kisi(iyi.id), ayarSuresiDk: 0, birimSureDk: 2 }] });
    const { cevap, p } = await yaz([[kisi(iyi.id), [[a]]]]);
    const yazili = p.yerlesimler.find((x) => x.isEmriId === a)!;
    await w.sahip().sorgu('DELETE FROM vardiya_kisi WHERE kisi_id = $1', [iyi.id]);
    const m = await o.tamam<MotorYerlesimiCevabi>(o.c.planlama, 'GET', `/plan/motor-yerlesimi?taslak=${String(cevap.taslak)}`);
    const y = m.yerlesimler.find((x) => x.isEmriId === a);
    assert.deepEqual([y?.kaynak, y?.baslangic], [kisi(iyi.id), yazili.baslangic]);
  });

  test('ayrılan partinin adımı vardiyasız kişideyse birleşme adımı da yazılmaz, partinin aslı yazılır', async () => {
    const { yok, iyi, t } = await kur();
    const [op10, op20, op30] = await o.isEmirleriAc([adim(makine(t.id)), adim(makine(t.id), { bilesenler: [] }), adim(kisi(iyi.id), { bilesenler: [] })]) as [number, number, number];
    await w.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [op10]);
    const e = (await w.sahip().tek<{ id: number; surum: number }>('SELECT e.id, e.surum FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1', [op10]))!;
    const { altEmirId } = await o.tamam<{ altEmirId: number }>(o.c.planlama, 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 2, surum: e.surum, birlesmeOpNo: 30, ekAdimlar: [] });
    const kol = (await w.sahip().tek<{ id: number }>('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, kisi_id = $1 WHERE uretim_emri_id = $2 RETURNING id', [yok.id, altEmirId]))!.id;
    const { cevap, p } = await yaz([[kisi(yok.id), [[kol]]], [makine(t.id), [[op20]]], [kisi(iyi.id), [[op30]]]]);
    assert.deepEqual(yerleri(p, op20, op30, kol), [makine(t.id), null, null]);
    assert.deepEqual(cevap.yerlesmeyen?.map((x) => x.nedenKodu).sort(), ['bagli-parti', 'kisi-vardiyasiz']);
  });

  test('hedefi 0 olan adım vardiyasız kişideyken de yazımı durdurmaz, kendi nedenini yazar', async () => {
    const { yok, t } = await kur();
    const [ilk, sifir] = await o.isEmirleriAc([adim(makine(t.id)), adim(kisi(yok.id), { bilesenler: [] })]) as [number, number];
    const saglam = await w.is(makine(t.id));
    await w.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 0 WHERE id = $1", [ilk]);
    await w.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'rework' WHERE id = $1", [sifir]);
    const { cevap, p } = await yaz([[kisi(yok.id), [[sifir]]], [makine(t.id), [[saglam]]]]);
    assert.deepEqual(yerleri(p, sifir, saglam), [null, makine(t.id)]);
    assert.deepEqual(cevap.yerlesmeyen?.map((x) => x.nedenKodu), ['hedef-yok']);
  });

  test('bölünmüş işin bir payı vardiyasız kişideyse iş bütünüyle yerleşmez, öteki iş yazılır', async () => {
    const { yok, iyi, t } = await kur();
    const bolunen = await w.is(kisi(yok.id)), saglam = await w.is(makine(t.id));
    const adet = bul(await o.planOku(), bolunen).adet;
    const { cevap, p } = await yaz([[kisi(yok.id), [[bolunen, { no: 1, adet: 1 }]]], [kisi(iyi.id), [[bolunen, { no: 2, adet: adet - 1 }]]], [makine(t.id), [[saglam]]]]);
    assert.deepEqual(yerleri(p, bolunen, saglam), [null, makine(t.id)]);
    assert.deepEqual(cevap.yerlesmeyen?.map((x) => x.nedenKodu), ['kisi-vardiyasiz'], 'iş bir kez söylenir');
    assert.equal(cevap.atlanan, 0);
  });

  // Bu kişilerin kendi takvimi boştur (iş merkezleri kapalı), vardiyaları seçilidir.
  test('vardiyası olan kişi vardiyasız sayılmaz: kapalı merkeze atanmış kişinin el istasyonundaki işi yazılır; çalışma zamanı yoksa yazım bugünkü gibi topluca reddedilir', async () => {
    const { el, t } = await kur();
    const kapali = await w.istasyon((await w.merkez(false)).id, true), atanmis = await w.kisi([el.id], 'merkezde'), kapalida = await w.kisi([kapali.id], 'merkezde');
    await w.sahip().sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE, 100)', [kapali.id, atanmis.id]);
    const a = await w.is(kisi(atanmis.id)), b = await w.is(kisi(kapalida.id)), saglam = await w.is(makine(t.id));
    await w.sahip().sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [a, el.id]);
    const { cevap, p } = await yaz([[kisi(atanmis.id), [[a]]], [makine(t.id), [[saglam]]]]);
    assert.deepEqual([yerleri(p, a, saglam), cevap.yerlesmeyen], [[kisi(atanmis.id), makine(t.id)], undefined]);
    const r = await o.istek(o.c.planlama, 'POST', '/plan/kuyruklari-yaz', { taslak: { id: p.taslak!.id, surum: p.taslak!.surum }, kuyruklar: await kuyruklar([[kisi(kapalida.id), [[b]]], [makine(t.id), [[saglam]]]]) });
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, /sığmıyor/);
    assert.deepEqual(yerleri(await o.planOku(p.taslak!.id), a, saglam), [kisi(atanmis.id), makine(t.id)], 'red taslaktaki yerleri değiştirmez');
  });

  test('vardiyası ileri tarihte başlayan kişi vardiyasız sayılmaz: iş o günden sonra önerilir, yazımda da yerleşir', async () => {
    const { yok } = await kur();
    const a = await w.is(kisi(yok.id)), ilkGun = tesisGunu(ileriAn(3, 12));
    await w.sahip().sorgu("INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id) VALUES ($1, 'kisi', $2, NULL, $3, $4)",
      [ilkGun, yok.id, JSON.stringify(o.durum().tamGun[0]), o.durum().yoneticiId]);
    const y = (await oneri()).yerlesimler.find((x) => x.isEmriId === a);
    assert.ok(y !== undefined && tesisGunu(new Date(y.baslangic)) >= ilkGun, JSON.stringify(y));
    const { p } = await yaz([[kisi(yok.id), [[a]]]]);
    assert.deepEqual(yerleri(p, a), [kisi(yok.id)]);
    await w.sahip().sorgu("UPDATE vardiya_ileri_degisiklik SET durum = 'iptal', kapandi = now() WHERE durum = 'bekliyor'");
  });

  test('rework adımı vardiyasız kişiye verildiyse motor önerisi nedenini söyler; yetki eksiği yazmaz', async () => {
    const { yok } = await kur();
    const a = await w.is(kisi(yok.id));
    await w.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'rework' WHERE id = $1", [a]);
    assert.deepEqual(sade((await oneri()).yerlesmeyen.find((x) => x.isEmriId === a)), seciliNeden(yok));
  });

  test('çalışmadan canlıya alma yolu: yazılmayanlar kök adımı ve nedenini bir kez söyler, bekleyen adım altındadır', async () => {
    const { yok, t } = await kur();
    const [a, b] = await o.isEmirleriAc([adim(kisi(yok.id)), adim(makine(t.id), { bilesenler: [] })]) as [number, number];
    const saglam = await w.is(makine(t.id));
    const l = await kuyruklar([[kisi(yok.id), [[a]]], [makine(t.id), [[b], [saglam]]]]);
    const k = (await o.vt().tx((db) => kullaniciYukle(db, o.durum().yoneticiId)))!;
    const r = await o.vt().tx((db) => calismaTaslagiYaz(db, k, { ad: 'Deneme 5600', kuyruklar: l, calismaSurumu: 1 }));
    assert.equal(r.yazilan, 1);
    const satir = r.yazilmayanlar.filter((x) => x.emirNo === l[0]!.isler[0]!.emirNo);
    assert.deepEqual(satir.map((x) => [x.kokOp, x.nedenKodu, x.bekleyenOplar]), [[10, 'kisi-vardiyasiz', [20]]]);
  });

  test('rotadaki kişisi uygun işi planlamacı vardiyasız kişinin kuyruğuna koyduysa yazılmayanlar o kişiyi söyler', async () => {
    const { yok, iyi } = await kur();
    const a = await w.is(kisi(iyi.id)), l = await kuyruklar([[kisi(yok.id), [[a]]]]);
    const k = (await o.vt().tx((db) => kullaniciYukle(db, o.durum().yoneticiId)))!;
    const r = await o.vt().tx((db) => calismaTaslagiYaz(db, k, { ad: 'Deneme 5600 elle', kuyruklar: l, calismaSurumu: 1 }));
    assert.deepEqual(r.yazilmayanlar.filter((x) => x.emirNo === l[0]!.isler[0]!.emirNo).map((x) => sade(x)), [seciliNeden(yok)]);
  });
});
