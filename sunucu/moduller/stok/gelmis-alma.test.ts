import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { GunPlaniCevabi, IsCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { EmirsizFasonCevabi, MalKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { almaIsiOrtami, type Getiren, type Satir } from './alma-isi-ortak.test.ts';
import type { Hata } from './depo-gonderim-ortak.test.ts';
import type { Cevap } from './fason-iki-adim-ortak.test.ts';

const KAPANDI = /Malı gelmiş alma işi kapandı, yeniden araca verilmez/;

// 5477: malı araç beklenmeden gelen alma işi, onaylı aracın onayı kalkınca ya da sonucu yazılınca yeniden planlanmaz. Veriler uydurmadır.
describe('malı gelmiş alma işi planda kalmaz (gerçek PostgreSQL)', () => {
  const {
    o, istek, tek, tamam, red, bugun, yeniGun, kalem, isi, gonder, birak, geriAl, cikisYap, bosIs, planOku, plana, planKomutu, yeniArac, onayla, duraklar, fasonYuku, stokluKart, fasonFirmaKur, nokta,
    donus, alim, satir, kabul, duzelt, beklenir, kapandi,
  } = almaIsiOrtami();

  // Alınacak mal: kalemi ve kabul satırı.
  interface Mal { kalemId: number; satir: (adet: number) => Satir }
  const siparis = async (): Promise<Mal> => alim(5);
  const fason = async (): Promise<Mal> => { const d = await donus(5); return { kalemId: d.kalemId, satir: (adet) => satir(d, adet) }; };
  // Firmada emirsiz duran parça; kabulünde kalem hep seçilidir.
  const emirsiz = async (): Promise<Mal> => {
    const { firmaId } = await fasonFirmaKur(false), m = await stokluKart('ticari_mal', 5);
    await nokta(firmaId);
    const g = tamam(await istek<EmirsizFasonCevabi>('yonetici', 'POST', '/stok/emirsiz-fason', {
      malzemeId: m.no, partiId: m.partiId, konumId: m.konumId, firmaId, miktar: '5', islem: 'ORN kaplama', tasima: 'firma', donusTarihi: bugun(),
    }));
    if (g.hareketIdler.length === 0) tamam(await cikisYap(g.kalemId));
    tamam(await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(g.donusKalemId)}/tasima`, { tasima: 'biz' }));
    const konumId = await tek("SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = 'fason'", [firmaId]);
    return { kalemId: g.donusKalemId, satir: (adet) => ({ malzemeId: m.no, miktar: String(adet), fason: { malzemeId: m.no, konumId, partiId: m.partiId }, ...(m.partiId === null ? {} : { partiId: m.partiId }) }) };
  };
  const getir = async (m: Mal, adet: number, secili: boolean, ek: Getiren = {}): Promise<MalKabulCevabi> => tamam(await kabul([{ ...m.satir(adet), ...(secili ? { sevkKalemiId: m.kalemId } : {}) }], ek));
  const planda = async (m: Mal, gun: string): Promise<{ arac: number; is: number }> => { const arac = await yeniArac(), is = await plana(m.kalemId, gun, arac); await onayla(gun, arac); return { arac, is }; };
  const aracta = async (gun: string, arac: number, komut: string, surum?: number) => istek<GunPlaniCevabi & Hata>('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(arac)}/${komut}`, { surum: surum ?? (await planOku(gun)).surum });
  const gunde = async (gun: string, komut: string) => istek<GunPlaniCevabi & Hata>('yonetici', 'POST', `/sevkiyat/planlar/${gun}/${komut}`, { surum: (await planOku(gun)).surum });
  const sonuc = (is: number, durum: string) => istek<IsCevabi & Hata>('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum, tarih: bugun(), not: null });
  const rota = (p: GunPlaniCevabi, arac: number) => p.rotalar.find((r) => r.aracId === arac)!;

  const YOLLAR: [string, () => Promise<Mal>, boolean, 'tek' | 'gun', Getiren['getiren']][] = [
    ['sipariş, kalem seçilmeden, tek araç', siparis, false, 'tek', undefined], ['sipariş, kalem seçilerek, bütün gün, firma getirdi', siparis, true, 'gun', 'firma'],
    ['sipariş, kalem seçilerek, tek araç, biz getirdik', siparis, true, 'tek', 'biz'], ['fason dönüşü, kalem seçilmeden, bütün gün, biz getirdik', fason, false, 'gun', 'biz'],
    ['fason dönüşü, kalem seçilerek, tek araç', fason, true, 'tek', undefined], ['emirsiz fason dönüşü', emirsiz, true, 'tek', 'firma'],
  ];
  for (const [ad, kur, secili, onay, getiren] of YOLLAR) {
    test(`1, 9, 10: onay kalkınca malı gelmiş iş kapanır, plandan düşer, uyarı yazar; boş araçla plan açılır (${ad})`, async () => {
      const m = await kur(), gun = yeniGun(), { arac, is } = await planda(m, gun);
      await getir(m, 5, secili, getiren === undefined ? {} : { getiren });
      assert.deepEqual([(await isi(is)).iptal, await duraklar(gun, arac)], [false, [is]], 'kabul onaylı plana dokunmaz');
      const c = tamam(onay === 'tek' ? await aracta(gun, arac, 'onayi-kaldir') : await gunde(gun, 'onayi-kaldir'));
      assert.match(c.uyarilar?.join(' ') ?? '', KAPANDI);
      assert.deepEqual([rota(c, arac).ogeler, c.isler.some((i) => i.id === is)], [[], false]);
      await kapandi(m, is, gun);
      assert.equal(await beklenir(m.kalemId).then((k) => k?.is ?? null), null);
    });
  }

  test('2: kısmi kabulde onay kalkınca iş ve durağı durur, uyarı yoktur', async () => {
    for (const secili of [false, true]) {
      const m = await siparis(), gun = yeniGun(), { arac, is } = await planda(m, gun);
      await getir(m, 2, secili);
      assert.equal(tamam(await aracta(gun, arac, 'onayi-kaldir')).uyarilar, undefined);
      assert.deepEqual([await isi(is), await duraklar(gun, arac), (await kalem(m.kalemId)).is], [{ durum: 'planlandi', iptal: false }, [is], is]);
    }
  });

  test('3, 8: araçtaki öteki alma ve gidiş işleri sırasıyla kalır; dönen plan sürümüyle yeniden onaylanır', async () => {
    const [a, b, c] = [await siparis(), await siparis(), await siparis()], gun = yeniGun(), arac = await yeniArac(), yuk = await fasonYuku(4);
    const giden = await birak(yuk.birak, 'biz');
    const [isA, isB, isG, isC] = [await plana(a.kalemId, gun, arac), await plana(b.kalemId, gun, arac), await plana(giden, gun, arac), await plana(c.kalemId, gun, arac)];
    await onayla(gun, arac);
    const once = await duraklar(gun, arac);
    assert.deepEqual(once.toSorted((x, y) => x - y), [isA, isB, isG, isC].toSorted((x, y) => x - y));
    await getir(b, 5, true);
    const p = tamam(await aracta(gun, arac, 'onayi-kaldir'));
    assert.deepEqual(await duraklar(gun, arac), once.filter((x) => x !== isB));
    assert.deepEqual([(await isi(isA)).durum, (await isi(isC)).durum, (await isi(isG)).durum, (await isi(isB)).iptal], ['planlandi', 'planlandi', 'planlandi', true]);
    const yeniden = tamam(await aracta(gun, arac, 'onayla', p.surum!));
    assert.equal(yeniden.uyarilar, undefined);
    assert.deepEqual([(await isi(isA)).durum, (await isi(isG)).durum], ['yolda', 'yolda']);
  });

  test('4, 11: onay kalktıktan sonra kabul azaltılınca kalem işsizdir, yeniden araç bekler ve yeni işe alınır', async () => {
    for (const secili of [false, true]) {
      const m = await siparis(), gun = yeniGun(), { arac, is } = await planda(m, gun);
      const belge = (await getir(m, 5, secili)).belge.id;
      tamam(await aracta(gun, arac, 'onayi-kaldir'));
      tamam(await duzelt(belge, [m.satir(2)]));
      assert.deepEqual([await beklenir(m.kalemId), (await isi(is)).iptal], [{ is: null, tasima: 'biz' }, true]);
      const yeni = await plana(m.kalemId, gun, arac);
      assert.deepEqual([yeni !== is, await duraklar(gun, arac)], [true, [yeni]]);
    }
  });

  test('5: yola çıkış geri alınıp onay kaldırılınca da kapanır', async () => {
    for (const secili of [false, true]) {
      const m = await siparis(), { arac, is } = await planda(m, bugun());
      tamam(await aracta(bugun(), arac, 'yola-cikti'));
      await getir(m, 5, secili);
      tamam(await aracta(bugun(), arac, 'yola-cikisi-geri-al'));
      assert.match(tamam(await aracta(bugun(), arac, 'onayi-kaldir')).uyarilar?.join(' ') ?? '', KAPANDI);
      await kapandi(m, is, bugun());
    }
  });

  test('6, 10, 14: "Yapılamadı" yazılınca malı gelmiş iş havuza dönmez, kapanır; sonucu durağında kalır, araç dönmüş sayılır ve yeni sefere çıkar', async () => {
    for (const [kur, secili] of [[siparis, false], [fason, true], [emirsiz, true]] as const) {
      const m = await kur(), { arac, is } = await planda(m, bugun());
      tamam(await aracta(bugun(), arac, 'yola-cikti'));
      await getir(m, 5, secili);
      const c = tamam(await sonuc(is, 'yapilamadi'));
      assert.deepEqual([c.kapandi, c.is.id, c.is.durum], [true, is, 'havuzda']);
      assert.match(c.uyarilar?.join(' ') ?? '', KAPANDI);
      assert.deepEqual([(await isi(is)).iptal, (await kalem(m.kalemId)).is, await bosIs()], [true, null, 0]);
      const p = await planOku(bugun());
      assert.deepEqual([p.bekleyen.includes(is), rota(p, arac).dondu, p.sonuclar.find((s) => s.isId === is)?.sonuc], [false, true, 'yapilamadi']);
      red(await sonuc(is, 'yolda'), 404, /iptal edilmiş/);
      red(await aracta(bugun(), arac, 'yola-cikisi-geri-al'), 422, /kapanan işin sonucu geri alınmaz.*yeni sefer açın/);
      assert.equal(rota(tamam(await aracta(bugun(), arac, 'yeni-sefer')), arac).seferNo, 2);
    }
  });

  test('6: malı gelmemiş ya da kısmen gelmiş iş "Yapılamadı"da havuza döner, geri alınabilir', async () => {
    for (const adet of [0, 2]) {
      const m = await siparis(), { arac, is } = await planda(m, bugun());
      tamam(await aracta(bugun(), arac, 'yola-cikti'));
      if (adet > 0) await getir(m, adet, false);
      const c = tamam(await sonuc(is, 'yapilamadi'));
      assert.deepEqual([c.kapandi, c.uyarilar, await isi(is), (await planOku(bugun())).bekleyen.includes(is)], [undefined, undefined, { durum: 'havuzda', iptal: false }, true]);
      assert.equal(tamam(await sonuc(is, 'yolda')).is.durum, 'yolda');
    }
  });

  test('13: tamamlanan iş yeniden açılınca malı gelmişse kapanır, gelmemişse havuza döner', async () => {
    for (const [adet, secili] of [[5, false], [5, true], [0, false]] as const) {
      const m = await siparis(), { arac, is } = await planda(m, bugun());
      tamam(await aracta(bugun(), arac, 'yola-cikti'));
      tamam(await sonuc(is, 'tamamlandi'));
      if (adet > 0) await getir(m, adet, secili);
      const c = tamam(await sonuc(is, 'havuzda')), p = await planOku(bugun());
      assert.deepEqual([c.kapandi, await isi(is), (await kalem(m.kalemId)).is, p.bekleyen.includes(is)],
        adet > 0 ? [true, { durum: 'havuzda', iptal: true }, null, false] : [undefined, { durum: 'havuzda', iptal: false }, is, true]);
      if (adet > 0) assert.match(c.uyarilar?.join(' ') ?? '', KAPANDI);
    }
  });

  test('12: araçtaki gidiş depodan çıkmışsa onay kalkmaz ve gelmiş alma işine dokunulmaz; çıkış geri alınınca ikisi de olur', async () => {
    const m = await siparis(), gun = yeniGun(), arac = await yeniArac(), yuk = await fasonYuku(4), giden = await birak(yuk.birak, 'biz');
    const is = await plana(m.kalemId, gun, arac), isG = await plana(giden, gun, arac);
    await onayla(gun, arac);
    tamam(await gonder({ kalemId: giden, gorulenIsId: isG, adet: 4 }));
    await getir(m, 5, true);
    const once = (await planOku(gun)).surum;
    red(await planKomutu(gun, 'onayi-kaldir', arac), 422, /önce depo çıkışını geri alın/);
    assert.deepEqual([await isi(is), (await kalem(m.kalemId)).is, (await planOku(gun)).surum, (await duraklar(gun, arac)).length], [{ durum: 'yolda', iptal: false }, is, once, 2]);
    tamam(await geriAl(giden));
    assert.match(tamam(await aracta(gun, arac, 'onayi-kaldir')).uyarilar?.join(' ') ?? '', KAPANDI);
    assert.deepEqual([(await isi(is)).iptal, await duraklar(gun, arac)], [true, [isG]]);
  });

  test('15: iki duraklı alma işi araçtan iki durağıyla düşer', async () => {
    const m = await siparis(), gun = yeniGun(), arac = await yeniArac();
    const alis = await tek('SELECT n.id FROM sevkiyat_noktasi n JOIN sevkiyat_bekleyen b ON b.firma_id = n.firma_id WHERE b.id = $1', [m.kalemId]), { firmaId } = await fasonFirmaKur(false), birakis = await nokta(firmaId);
    const { is: { id: is } } = tamam(await istek<IsCevabi>('yonetici', 'POST', `/sevkiyat/bekleyenler/${String(m.kalemId)}/ise-cevir`, {
      tarih: gun, tur: 'aktarma', alisNoktasiId: alis, birakisNoktasiId: birakis, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    }));
    tamam(await istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araca-ver`, { anahtarlar: [], isIdleri: [is], aracId: arac, amac: 'sure', surum: (await planOku(gun)).surum }));
    await onayla(gun, arac);
    assert.deepEqual(await duraklar(gun, arac), [is, is]);
    await getir(m, 5, true);
    tamam(await aracta(gun, arac, 'onayi-kaldir'));
    assert.deepEqual([await duraklar(gun, arac), (await isi(is)).iptal], [[], true]);
  });

  test('7: kabul ile onay kaldırma ya da "Yapılamadı" aynı anda, iki sırayla: malı gelmiş iş planda ve havuzda kalmaz', async () => {
    for (const komut of ['onayi-kaldir', 'yapilamadi'] as const) {
      for (const [secili, once] of [[false, 'kabul'], [true, 'kabul'], [false, 'plan'], [true, 'plan']] as const) {
        const m = await siparis(), gun = komut === 'yapilamadi' ? bugun() : yeniGun(), { arac, is } = await planda(m, gun), not = `${komut} ${String(secili)} önce ${once}`;
        if (komut === 'yapilamadi') tamam(await aracta(gun, arac, 'yola-cikti'));
        const surum = (await planOku(gun)).surum!;
        const kabulEt = () => kabul([{ ...m.satir(5), ...(secili ? { sevkKalemiId: m.kalemId } : {}) }]);
        const planaYaz = (): Promise<Cevap<Hata>> => (komut === 'yapilamadi' ? sonuc(is, 'yapilamadi') : aracta(gun, arac, 'onayi-kaldir', surum));
        const sira: (() => Promise<Cevap<Hata>>)[] = once === 'kabul' ? [kabulEt, planaYaz] : [planaYaz, kabulEt];
        const bekleyen: Promise<Cevap<Hata>>[] = [];
        await o().sahip.tx(async (db) => {
          const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_plani WHERE tarih = $1 FOR UPDATE', [gun]))!;
          for (const [i, komutu] of sira.entries()) { bekleyen.push(komutu()); await kilitteBekleyenler(o().sahip, pid, i + 1); }
        });
        const [ilk, son] = await Promise.all(bekleyen);
        tamam(ilk!);
        // Onay kalkınca kalem Depo işleri'nden de kalkar: seçilerek yapılan kabul durur, seçilmeden yapılan geçer.
        if (komut === 'onayi-kaldir' && secili && once === 'plan') { red(son!, 409, /depoya düşmedi/); await getir(m, 5, false); } else assert.equal(son!.durum, 200, `${not} ${JSON.stringify(son!.govde).slice(0, 300)}`);
        assert.deepEqual([(await isi(is)).iptal, (await kalem(m.kalemId)).is, (await planOku(gun)).bekleyen.includes(is), await bosIs()], [true, null, false, 0], not);
      }
    }
  });
});
