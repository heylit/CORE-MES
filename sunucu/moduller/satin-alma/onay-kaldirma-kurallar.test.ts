import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TalepKaydi as Talep, TalepYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { ILETILER, onayiKaldirildi, onaysizDuzenleyenler, yenidenOnay, talebimDuzenlenirMi, talepOnayiHali, talepOnayiReddi } from './kurallar.ts';
import {
  cizimIcerikReddi, degisenKalemReddi, donusDurumu, fiyatsizKalemReddi, guncellemeAcikMi, kalemDegisimleri, kalemKilidi, kilitliKalemReddi, onayKaldirmaReddi, onayliIcerikReddi,
  satinAlmayiUydur, talepDegisiminiYaz, type KilitliKalem,
} from './onay-kaldirma-kurallar.ts';

// 5124: onayı kaldırma ve tam düzenlemenin saf kuralları.
type Kalem = TalepYazimi['kalemler'][number];
const kalem = (id: string, ek: Partial<Kalem> = {}): Kalem => ({ id, katalogId: `kat-${id}`, ad: `ORN ${id}`, ozellik: '', miktar: '10', birim: 'adet', kategori: '', ...ek });
const kayit = (tur: 'gonder' | 'onay' | 'ret', onayKaldirma?: 'kaldirma' | 'duzenleme', kisiId = 1) =>
  ({ tur, kisiId, notlar: tur === 'ret' ? 'ORN gerekçe' : '', zaman: '2026-12-01T08:00:00.000Z', kisiAdi: 'Deneme', ...(onayKaldirma === undefined ? {} : { onayKaldirma }) });
const onayli = [kayit('gonder'), kayit('onay')] as unknown as NonNullable<Talep['talepOnaylari']>;
const teklif = (id: string, fiyatlar: [string, string, ('fiyat' | 'termin')?][], ek: object = {}) =>
  ({ id, firmaId: 1, terminGun: 7, ...ek, fiyatlar: fiyatlar.map(([kalemId, birimFiyat, d]) => ({ kalemId, birimFiyat, ...(d === undefined ? {} : { talepDegisimi: d }) })) }) as unknown as TalepYazimi['teklifler'][number];
const isaret = (t: Pick<TalepYazimi, 'teklifler'>) => t.teklifler.map((q) => q.fiyatlar.map((f) => f.talepDegisimi));

test('kaldırma: yalnız onaylı talepte vardır; sipariş, öneri, güncelleme ve Logo fişi nedeniyle kapanır', () => {
  const t = { durum: 'degerlendirme', talepOnaylari: onayli, karar: null } as unknown as Talep;
  const o = { onayAyari: true, fisLogoda: false, guncellemeAcik: false };
  assert.equal(onayKaldirmaReddi(t, o), null);
  assert.equal(onayKaldirmaReddi(t, { ...o, onayAyari: false }), undefined);
  assert.equal(onayKaldirmaReddi({ ...t, talepOnaylari: [] }, o), undefined);
  assert.equal(onayKaldirmaReddi({ ...t, durum: 'iptal' }, o), undefined);
  assert.equal(onayKaldirmaReddi({ ...t, durum: 'talep_onayda' }, o), undefined);
  assert.equal(onayKaldirmaReddi({ ...t, durum: 'siparis_verildi' }, o), ILETILER.onayKaldirmaSiparis);
  assert.equal(onayKaldirmaReddi({ ...t, durum: 'teslim_alindi' }, o), ILETILER.onayKaldirmaSiparis);
  assert.equal(onayKaldirmaReddi({ ...t, siparisOnerisi: {} as never }, o), ILETILER.onayKaldirmaOneri);
  assert.equal(onayKaldirmaReddi(t, { ...o, guncellemeAcik: true }), ILETILER.onayKaldirmaGuncelleme);
  assert.equal(onayKaldirmaReddi(t, { ...o, fisLogoda: true }), ILETILER.onayKaldirmaLogo);
  assert.deepEqual([guncellemeAcikMi(undefined, 'a'), guncellemeAcikMi([{ id: 'a', durum: 'taslak' }, { id: 'b', durum: 'iptal' }], 'a'), guncellemeAcikMi([{ id: 'b', durum: 'taslak' }], 'a')], [false, false, true]);
});

test('defter: kaldırma ret notu sayılmaz, düzenleme satırı hâli değiştirmez; değiştirenler son onaydan sonrakilerdir', () => {
  const k = [kayit('gonder'), kayit('onay'), kayit('ret', 'duzenleme', 9), kayit('onay'), kayit('ret', 'kaldirma', 2)];
  assert.deepEqual([talepOnayiHali(k), talepOnayiReddi(k), onayiKaldirildi(k)?.kaydedildi, onaysizDuzenleyenler(k)], ['ret', null, false, []]);
  const s = [...k, kayit('ret', 'duzenleme', 3), kayit('ret', 'duzenleme', 3)];
  assert.deepEqual([talepOnayiHali(s), talepOnayiReddi(s), onayiKaldirildi(s)?.kaydedildi, onaysizDuzenleyenler(s)], ['ret', null, true, [3]]);
  const r = [...s, kayit('gonder'), kayit('ret')];
  assert.deepEqual([talepOnayiReddi(r), onayiKaldirildi(r), onaysizDuzenleyenler(r)], ['ORN gerekçe', null, [3]]);
  assert.deepEqual([[kayit('gonder')], s, [...s, kayit('gonder')], [...s, kayit('gonder'), kayit('onay')], [...s, kayit('gonder'), kayit('onay'), kayit('gonder')]].map((x) => yenidenOnay(x)?.gerekce ?? null),
    [null, null, 'ORN gerekçe', null, null]);
});

test('düzenleyebilen: onaylıda kimse, onayı kalkmışta sahibi ve satın alma, onay bekleyende kimse, onaysız teklif aşamasında yalnız satın alma', () => {
  const kim = (sahip: boolean, yaz: boolean) => ({ sahip, yaz, onayAyari: true });
  const kalkmis = { durum: 'talep_onayda' as const, birlesme: null, talepOnaylari: [...onayli, kayit('ret', 'kaldirma')] as never };
  assert.deepEqual([kim(true, false), kim(false, true), kim(false, false)].map((k) => talebimDuzenlenirMi(kalkmis, k)), [true, true, false]);
  assert.equal(talebimDuzenlenirMi({ durum: 'taslak', birlesme: null, talepOnaylari: onayli }, kim(true, true)), false);
  assert.equal(talebimDuzenlenirMi({ durum: 'taslak', birlesme: null, talepOnaylari: onayli }, { ...kim(false, true), onayAyari: false }), true);
  assert.equal(talebimDuzenlenirMi({ durum: 'talep_onayda', birlesme: null, talepOnaylari: [kayit('gonder')] as never }, kim(true, true)), false);
  assert.deepEqual([kim(true, false), kim(false, true)].map((k) => talebimDuzenlenirMi({ durum: 'teklif_isteniyor', birlesme: null }, k)), [false, true]);
});

test('dönüş: karar ya da teklif varsa değerlendirme, yalnız istek varsa teklif isteniyor, yoksa satın almada', () => {
  assert.equal(donusDurumu({ teklifler: [], teklifIstekleri: [], karar: null }), 'taslak');
  assert.equal(donusDurumu({ teklifler: [], teklifIstekleri: [{}] as never, karar: null }), 'teklif_isteniyor');
  assert.equal(donusDurumu({ teklifler: [{}] as never, teklifIstekleri: [{}] as never, karar: null }), 'degerlendirme');
  assert.equal(donusDurumu({ teklifler: [], teklifIstekleri: [], karar: {} as never }), 'degerlendirme');
});

test('onaylı içerik: miktar, kart, birim, açıklama, emir, proje ve kalem listesi sabit; kart bekleyen kaleme kart bağlanır', () => {
  const t = { kalemler: [kalem('a'), kalem('b', { katalogId: null })], uretimEmriId: null, projeId: null };
  assert.equal(onayliIcerikReddi(t, { ...t, kalemler: [kalem('a', { miktar: '10.000' }), kalem('b', { katalogId: 'x', ad: 'Kart adı', birim: 'Adet' })] }), null);
  for (const b of [{ miktar: '9' }, { katalogId: 'x' }, { birim: 'kg' }, { ozellik: 'ORN' }, { ad: 'ORN x' }]) assert.equal(onayliIcerikReddi(t, { ...t, kalemler: [kalem('a', b), t.kalemler[1]!] }), ILETILER.onayliIcerik, JSON.stringify(b));
  assert.equal(onayliIcerikReddi(t, { ...t, kalemler: [t.kalemler[0]!, kalem('b', { katalogId: 'x', birim: 'kg' })] }), ILETILER.onayliIcerik);
  assert.equal(onayliIcerikReddi(t, { ...t, kalemler: [t.kalemler[0]!] }), ILETILER.onayliIcerik);
  assert.equal(onayliIcerikReddi(t, { ...t, uretimEmriId: 5 }), ILETILER.onayliIcerik);
  assert.equal(onayliIcerikReddi(t, { ...t, projeId: 5 }), ILETILER.onayliIcerik);
});

test('"Talep değişti": değişen kalemde konur, ilgisiz kayıtta durur, fiyat yenilenince kalkar; istemcinin işareti sayılmaz', () => {
  const d = kalemDegisimleri([kalem('a'), kalem('b'), kalem('c')], [kalem('a', { miktar: '5' }), kalem('b'), kalem('c'), kalem('y')], { fiyat: new Set(['c']), termin: new Set(['b', 'a']) });
  assert.deepEqual([...d], [['a', 'fiyat'], ['b', 'termin'], ['c', 'fiyat']]);
  const eski = { teklifler: [teklif('q', [['a', '10'], ['b', '5']])] };
  const s = talepDegisiminiYaz(eski, eski, d);
  assert.deepEqual(isaret(s), [['fiyat', 'termin']]);
  assert.deepEqual(isaret(talepDegisiminiYaz(s, eski, new Map())), [['fiyat', 'termin']], 'işaretsiz gelen gövde düşürmez');
  assert.deepEqual(isaret(talepDegisiminiYaz(eski, s, new Map())), [[undefined, undefined]], 'istemci işaret koyamaz');
  assert.deepEqual(isaret(talepDegisiminiYaz(s, { teklifler: [teklif('q', [['a', '9'], ['b', '5.00']])] }, new Map())), [[undefined, 'termin']]);
  assert.deepEqual(isaret(talepDegisiminiYaz(s, { teklifler: [teklif('q', [['a', '10'], ['b', '5']], { terminGun: 9 })] }, new Map())), [['fiyat', undefined]], 'yeni termin yalnız termin işaretini kaldırır');
  assert.deepEqual(isaret(talepDegisiminiYaz(s, s, new Map([['a', 'termin'], ['b', 'fiyat']]))), [['fiyat', 'fiyat']], 'termin fiyatı ezmez');
});

test('işaretli kaleme dayanan karar verilmez, onaya gitmez, onaylanmaz; öteki teklif ve termin işareti durdurmaz', () => {
  const karar = (teklifId: string) => ({ mod: 'tek', teklifId, bolunme: [], gerekce: '', ogrenilenler: '' }) as unknown as NonNullable<TalepYazimi['karar']>;
  const t = { durum: 'degerlendirme' as const, kalemler: [kalem('a')], teklifler: [teklif('q', [['a', '10', 'fiyat']]), teklif('w', [['a', '10', 'termin']])], karar: karar('q') };
  const ret = ILETILER.degisenKalemSecilemez('ORN a');
  assert.equal(degisenKalemReddi({ durum: 'degerlendirme', karar: null }, t, false), ret);
  assert.equal(degisenKalemReddi(t, t, false), null, 'duran karar düzenlemeyi kilitlemez');
  assert.equal(degisenKalemReddi(t, { ...t, durum: 'onayda' }, false), ret);
  assert.equal(degisenKalemReddi({ ...t, durum: 'onayda' }, { ...t, durum: 'onayda' }, true), ret);
  assert.equal(degisenKalemReddi({ ...t, durum: 'onayda' }, { ...t, durum: 'siparis_verildi' }, false), ret);
  assert.equal(degisenKalemReddi({ durum: 'degerlendirme', karar: null }, { ...t, karar: karar('w') }, false), null);
  const eksik = { ...t, durum: 'onayda' as const, kalemler: [kalem('a'), kalem('y')] };
  assert.equal(fiyatsizKalemReddi({ durum: 'degerlendirme', talepOnaylari: [kayit('ret', 'kaldirma')] as never }, eksik), ILETILER.fiyatsizKalemOnayda('ORN y'));
  assert.equal(fiyatsizKalemReddi({ durum: 'degerlendirme', talepOnaylari: onayli }, eksik), null, 'onayı hiç kalkmamış talebin bugünkü kuralı değişmez');
});

test('uydurma: silinen kalem fiyat, pay ve istekten düşer; yeni kalem seçimli isteğe girer; dayanağı kalmayan karar kalkar', () => {
  const eski = {
    kalemler: [kalem('a'), kalem('b')], teklifler: [teklif('q', [['a', '10'], ['b', '5']])],
    teklifIstekleri: [{ firmaId: 1, gonderim: '2026-11-01', sonTarih: null, kalemIdleri: ['a'] }, { firmaId: 2, gonderim: null, sonTarih: null }, { firmaId: 3, gonderim: null, sonTarih: null, kalemIdleri: ['a'] }],
    karar: { mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: 'a', teklifId: 'q' }, { kalemId: 'b', teklifId: 'q' }] },
    senaryolar: [{ paylar: [{ kalemId: 'a' }], dengeler: [{ kalemId: 'b' }] }],
  } as unknown as Talep;
  const s = satinAlmayiUydur(eski, [{ id: 'b' }]);
  assert.deepEqual(s.teklifler[0]!.fiyatlar.map((f) => f.kalemId), ['b']);
  assert.deepEqual(s.karar?.bolunme.map((b) => b.kalemId), ['b']);
  assert.deepEqual(s.teklifIstekleri.map((r) => [r.firmaId, r.kalemIdleri]), [[1, null], [2, undefined]], 'teklif veren firmanın isteği kalır, vermeyenin boşalan isteği düşer');
  assert.deepEqual([s.senaryolar[0]!.paylar.length, s.senaryolar[0]!.dengeler.length], [0, 1]);
  assert.deepEqual(satinAlmayiUydur(eski, [{ id: 'a' }, { id: 'y' }]).teklifIstekleri[0]!.kalemIdleri, ['a', 'y']);
  assert.equal(satinAlmayiUydur(eski, [{ id: 'y' }]).karar, null);
});

test('bağlı kalem: miktar, parça ve satışta kart kilitli; açıklama serbest', () => {
  assert.deepEqual([kalemKilidi(undefined, false), kalemKilidi({ isEmriId: 1, dieId: null }, false), kalemKilidi({ isEmriId: null, dieId: 4 }, false),
    kalemKilidi({ isEmriId: null, dieId: null, satisSiparisSatiriId: 3 }, false), kalemKilidi({ isEmriId: null, dieId: null }, true), kalemKilidi({ isEmriId: null, dieId: null }, false)],
  [null, 'fason', 'fason', 'satis', 'birlesik', null]);
  const e: KilitliKalem = { id: 'a', ad: 'ORN a', malzemeNo: 5, birim: 'adet', miktar: '4', uygulananNo: 7, kilit: 'satis', kartKilitli: true };
  const g = (ek: object) => [{ id: 'a', malzemeNo: 5, ad: '', birim: '', miktar: '4.0', aciklama: 'ORN', uygulananMalzemeNo: 7, ...ek }] as never;
  assert.equal(kilitliKalemReddi([e], g({}), new Map(), new Map()), null);
  assert.equal(kilitliKalemReddi([e], g({ miktar: '5' }), new Map(), new Map())?.ileti, ILETILER.baglantiliKalem('ORN a', ILETILER.kilitSatis));
  assert.equal(kilitliKalemReddi([e], g({ uygulananMalzemeNo: null }), new Map(), new Map())?.sira, 0);
  assert.equal(kilitliKalemReddi([e], g({ malzemeNo: 6 }), new Map(), new Map())?.sira, 0);
  assert.equal(kilitliKalemReddi([{ ...e, kartKilitli: false }], g({ malzemeNo: 6 }), new Map(), new Map()), null);
  assert.equal(kilitliKalemReddi([{ ...e, kilit: null }], g({ malzemeNo: 6, miktar: '9' }), new Map(), new Map()), null);
});

test('5591: fason kalemde adet kilitlidir; başka birimle alınan kartta miktar yazılır, adede dönünce işin adedidir', () => {
  const e: KilitliKalem = { id: 'a', ad: 'ORN a', malzemeNo: 5, birim: 'adet', miktar: '8', uygulananNo: 7, kilit: 'fason', kartKilitli: false };
  const saatlik: KilitliKalem = { ...e, malzemeNo: 6, birim: 'saat', miktar: '3' };
  const kartsiz = { malzemeNo: null, ad: 'ORN a' };
  const birimler = new Map([[6, 'saat'], [9, 'Adet']]);
  const ret = (eski: KilitliKalem, ek: object, adetler = new Map([['a', 12]])) =>
    kilitliKalemReddi([eski], [{ id: 'a', malzemeNo: 5, ad: '', birim: '', miktar: '8', aciklama: '', uygulananMalzemeNo: 7, ...ek }] as never, birimler, adetler)?.ileti ?? null;
  const kilitli = ILETILER.baglantiliKalem('ORN a', ILETILER.kilitFason), isinki = ILETILER.fasonAdedi('ORN a', 12);
  assert.deepEqual([ret(e, { miktar: '3' }), ret(e, { malzemeNo: 9, miktar: '3' }), ret(e, { malzemeNo: 6, miktar: '3', uygulananMalzemeNo: null })], [kilitli, kilitli, kilitli]);
  assert.deepEqual([ret(e, { malzemeNo: 6, miktar: '3' }), ret(saatlik, { malzemeNo: 6, miktar: '4' }), ret(e, { ...kartsiz, birim: 'saat', miktar: '5' })], [null, null, null]);
  assert.deepEqual([ret(saatlik, { malzemeNo: 9, miktar: '99' }), ret(saatlik, { malzemeNo: 9, miktar: '12' }), ret(saatlik, { malzemeNo: 9, miktar: '3' })], [isinki, null, isinki]);
  assert.deepEqual([ret({ ...saatlik, malzemeNo: null }, { ...kartsiz, birim: ' ADET ', miktar: '77' }), ret(saatlik, { malzemeNo: 9, miktar: '12', uygulananMalzemeNo: null })], [isinki, kilitli]);
  assert.equal(ret(saatlik, { malzemeNo: 9, miktar: '12' }, new Map()), ILETILER.fasonAdediYok('ORN a'), 'işi kapanan kalemin adedi uydurulmaz');
  assert.equal(ret({ ...saatlik, kilit: 'birlesik' }, { malzemeNo: 6, miktar: '4' }), ILETILER.baglantiliKalem('ORN a', ILETILER.kilitBirlesik));
});

test('çizim: onaylı talepte siparişe kadar kapalı, siparişten sonra ve ayar kapalıyken serbest; onay beklerken eklenmez, kaldırılmaz', () => {
  for (const durum of ['taslak', 'teklif_isteniyor', 'degerlendirme', 'onayda'] as const) assert.equal(cizimIcerikReddi({ durum, talepOnaylari: onayli }, true, 'ekle', true), ILETILER.onayliCizim, durum);
  assert.equal(cizimIcerikReddi({ durum: 'siparis_verildi', talepOnaylari: onayli }, true, 'ekle', false), null);
  assert.equal(cizimIcerikReddi({ durum: 'taslak', talepOnaylari: onayli }, false, 'ekle', false), null);
  const bekleyen = { durum: 'talep_onayda' as const, talepOnaylari: [kayit('gonder')] as never };
  // İlk onayda yalnız sahibi ekler (açarken seçtiği çizimler); yeniden onayda kimse.
  const yeniden = { ...bekleyen, talepOnaylari: [...onayli, kayit('ret', 'kaldirma'), kayit('gonder')] as never };
  const red = ILETILER.talepOnayiDuzenleme;
  assert.deepEqual([[bekleyen, 'ekle', true], [bekleyen, 'ekle', false], [bekleyen, 'kaldir', true], [yeniden, 'ekle', true], [yeniden, 'ekle', false]].map(([t, islem, sahip]) =>
    cizimIcerikReddi(t as typeof bekleyen, true, islem as 'ekle', sahip as boolean)), [null, red, red, red, red]);
});
