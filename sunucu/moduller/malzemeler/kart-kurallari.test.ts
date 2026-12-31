import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { hammaddeTanimHatasi, kartZorunluAlanEksigi, katalogSunucuAnahtari, katalogTipsizKaydi, yerTutucuAnahtarMi } from './kurallar.ts';

type Nesne = Record<string, unknown>;
const PAROLA = 'dogru-parola-1';

test('157 a: hammaddede aile ve kalite yeni kartta zorunlu; kayıtlı kartta yalnız alan değişince bakılır, talebin önerdiği kart da denetlenir', () => {
  const hm = (ek: Nesne = {}): Nesne => ({ tur: 'hammadde', fam: 'metal', grade: 'C45', ...ek });
  assert.equal(hammaddeTanimHatasi(null, hm()), null);
  assert.equal(hammaddeTanimHatasi(null, { fam: 'metal', grade: 'C45' }), null, 'türsüz kart hammaddedir');
  assert.deepEqual(hammaddeTanimHatasi(null, hm({ fam: '' })), { alan: 'kayit.fam', mesaj: 'Malzeme ailesini seçin.' });
  assert.deepEqual(hammaddeTanimHatasi(null, hm({ grade: null })), { alan: 'kayit.grade', mesaj: 'Kaliteyi seçin.' });
  assert.deepEqual(hammaddeTanimHatasi(null, hm({ grade: '  ' })), { alan: 'kayit.grade', mesaj: 'Kaliteyi seçin.' });
  // Özel kalite adıyla seçilmiş sayılır (ekranın `grade`).
  assert.deepEqual(hammaddeTanimHatasi(null, hm({ grade: '__ozel', custom: { kod: 'X1' } }))?.alan, 'kayit.grade');
  assert.equal(hammaddeTanimHatasi(null, hm({ grade: '__ozel', custom: { ad: 'Özel kalite' } })), null);
  // Kayıtlı eksik kart, alan değişmedikçe kaydolur; dolu alanı silmek reddedilir.
  const eski = { tur: 'hammadde', fam: 'metal' };
  assert.equal(hammaddeTanimHatasi(eski, { ...eski, com: { ad: 'Yeni ad' } }), null);
  assert.equal(hammaddeTanimHatasi(eski, { ...eski, grade: '' }), null, 'boş metin değişiklik sayılmaz');
  assert.equal(hammaddeTanimHatasi(hm(), hm({ fam: null }))?.alan, 'kayit.fam');
  assert.equal(hammaddeTanimHatasi(hm(), hm({ grade: '__ozel', custom: {} }))?.alan, 'kayit.grade');
  // Başka türden hammaddeye dönen kart yeni kart gibi denetlenir.
  assert.equal(hammaddeTanimHatasi({ tur: 'sarf' }, eski)?.alan, 'kayit.grade');
  assert.equal(hammaddeTanimHatasi(null, { tur: 'sarf' }), null);
  assert.equal(hammaddeTanimHatasi(hm(), { ...hm(), talep: { yeni: hm({ grade: '' }) } })?.alan, 'kayit.grade');
});

test('B11: yerleşik zorunlu alanlar ve kategori; ayar adı dışındaki alanı kapatabilir; kayıtlı kartta yalnız değişen alan, tür ya da kategori değişince yeni kart gibi', () => {
  const kart = (tur: string, g: Nesne): Nesne => ({ tur, g });
  const bak = (tur: string, g: Nesne, kayitli: { kayit: Nesne; tur: string } | null = null, ayar: Nesne | null = null) =>
    kartZorunluAlanEksigi(kayitli, kart(tur, g), tur, ayar);
  assert.equal(bak('yarimamul', { ad: 'Braket', tip: 'Talaşlı işlenmiş parça' }), null);
  assert.deepEqual(bak('yarimamul', { ad: 'Braket' }), { alan: 'kayit.g.tip', mesaj: 'Zorunlu alan boş: parça tipi.' });
  assert.deepEqual(bak('mamul', { ad: '  ' })?.alan, 'kayit.g.ad');
  assert.deepEqual(bak('ticari_mal', {})?.alan, 'kayit.g.ad');
  assert.deepEqual(bak('demirbas', { kat: 'olcu', ad: 'Kumpas' }), { alan: 'kayit.g.alis', mesaj: 'Zorunlu alan boş: alış tarihi.' });
  assert.equal(bak('demirbas', { kat: 'olcu', ad: 'Kumpas', alis: '2026-01-02' }), null);
  // Kategori: sarf, demirbaş ve hizmet kategorisiz kaydolmaz.
  for (const tur of ['sarf', 'demirbas', 'hizmet']) assert.deepEqual(bak(tur, { ad: 'x', alis: '2026-01-02', yon: 'Alınan', cesit: 'Eğitim' }), { alan: 'kayit.g.kat', mesaj: 'Kategori seçin.' }, tur);
  // Sarfın zorunlusu kategoriye göredir; hizmette yön ve çeşit, "Diğer" çeşitte çeşit adı.
  assert.equal(bak('sarf', { kat: 'takim', tur: 'Matkap' }), null);
  assert.equal(bak('sarf', { kat: 'takim' })?.alan, 'kayit.g.tur');
  assert.deepEqual(bak('sarf', { kat: 'kaynak', tur: 'TIG çubuğu' })?.alan, 'kayit.g.sinif');
  assert.equal(bak('sarf', { kat: 'ozel-kategori' }), null, 'ekranın tablosunda olmayan kategoride yerleşik alan yok');
  assert.equal(bak('hizmet', { kat: 'fason', yon: 'Alınan', cesit: 'Talaşlı imalat' }), null);
  assert.equal(bak('hizmet', { kat: 'fason', yon: 'Alınan' })?.alan, 'kayit.g.cesit');
  assert.equal(bak('hizmet', { kat: 'fason', yon: 'Alınan', cesit: 'Diğer' })?.alan, 'kayit.g.cesitAd');
  // Ayar `zorunlu` false yerleşik alanı kapatır; adı kapatamaz.
  const ayar = { kurallar: { yarimamul: { zorunlu: { tip: false, ad: false } } } };
  assert.equal(bak('yarimamul', { ad: 'Braket' }, null, ayar), null);
  assert.equal(bak('yarimamul', { tip: 'x' }, null, ayar)?.alan, 'kayit.g.ad');
  // Kayıtlı kart: aynı türde aynı kategoriyle duran eksik alan sorulmaz, silinen alan reddedilir.
  const eski = { kayit: kart('yarimamul', { ad: 'Braket' }), tur: 'yarimamul' };
  assert.equal(bak('yarimamul', { ad: 'Braket', not: 'yeni' }, eski), null);
  assert.equal(bak('yarimamul', { tip: 'x' }, eski)?.alan, 'kayit.g.ad');
  const eskiSarf = { kayit: kart('sarf', {}), tur: 'sarf' };
  assert.equal(bak('sarf', {}, eskiSarf), null, 'kuraldan önce kategorisiz kaydolmuş sarf');
  assert.equal(bak('sarf', { kat: 'kaynak', tur: 'TIG çubuğu' }, { kayit: kart('sarf', { kat: 'takim', tur: 'Matkap' }), tur: 'sarf' })?.alan, 'kayit.g.sinif');
  assert.equal(bak('yarimamul', { ad: 'Braket' }, { kayit: kart('mamul', { ad: 'Braket' }), tur: 'mamul' })?.alan, 'kayit.g.tip');
  // Bekleyen talebin önerdiği kart da denetlenir.
  const talepli = { tur: 'mamul', g: { ad: 'Mil' }, talep: { yeni: { tur: 'mamul', g: { ad: '' } } } };
  assert.equal(kartZorunluAlanEksigi({ kayit: { tur: 'mamul', g: { ad: 'Mil' } }, tur: 'mamul' }, talepli, 'mamul', null)?.alan, 'kayit.g.ad');
});

test('B11: benzersiz anahtar ekranın `kartAnahtari` kuralıyla sunucuda kurulur (örnekler ekranın işlevinden); hizmette ekranın anahtarı kalır', () => {
  assert.equal(katalogSunucuAnahtari('hammadde', { fam: 'metal', grade: 'C45', form: 'boru', dims: { D: 48.3, t: 2.6, l: 6000 }, opts: { durum: 'Islah (+QT)', yuzey: '' } }),
    'HM|metal|c45|boru|48.3x2.6x6000|ıslahqt|');
  assert.equal(katalogSunucuAnahtari('hammadde', { fam: 'plastik', grade: '__ozel', custom: { ad: 'Özel PA6 Şerit' }, form: 'levha', dims: { t: 1.23456, w: 1000, l: 2000 }, opts: {} }),
    'HM|plastik|özelpa6şerit|levha|1.235x1000x2000||');
  assert.equal(katalogSunucuAnahtari('sarf', { g: { kat: 'takim', tur: 'Matkap', cap: 'Ø 8,5', marka: 'X', kaplama: ['TiN', 'AlTiN'] } }),
    'SF|takim|[["cap","85"],["kaplama",["AlTiN","TiN"]],["kat","takim"],["tur","matkap"]]');
  // Tedarik tipi kartı ayırmaz; seçimli ve seçimsiz sarf kartı aynı anahtardadır (5459).
  const sarf = (ek: Nesne) => katalogSunucuAnahtari('sarf', { g: { kat: 'takim', tur: 'Matkap', ...ek } });
  for (const tedarik of [[], ['Satın alma'], ['Satın alma', 'Müşteri malzemesi']]) assert.equal(sarf({ tedarik }), sarf({}));
  assert.equal(katalogSunucuAnahtari('yarimamul', { g: { resim: 'TR-2045 01', rev: 'B' } }), 'YM|R|tr204501|b');
  assert.equal(katalogSunucuAnahtari('mamul', { g: { musteri: 'Müşteri A' } }), 'MM|M|müşteria');
  // 5784: yarı mamulde parça tipi kimliğe girer; mamulde girmez. Tipi yazılmamış kartın anahtarı eski biçimdedir.
  const tipli = { g: { resim: 'ORN-R1', rev: 'A', musteri: 'ORN-M1', tip: 'Tornalanmış parça' } };
  assert.deepEqual([katalogSunucuAnahtari('yarimamul', tipli), katalogSunucuAnahtari('yarimamul', { g: { ...tipli.g, resim: '' } }), katalogSunucuAnahtari('mamul', tipli)],
    ['YM|R|ornr1|a|tornalanmışparça', 'YM|M|ornm1|tornalanmışparça', 'MM|R|ornr1|a']);
  assert.equal(katalogSunucuAnahtari('yarimamul', katalogTipsizKaydi('yarimamul', tipli)!), 'YM|R|ornr1|a');
  assert.equal(katalogTipsizKaydi('mamul', tipli), null);
  assert.equal(katalogSunucuAnahtari('ticari_mal', { g: { urunKodu: 'ABC-12 X', marka: 'Deneme' } }), 'TM|deneme|abc12x');
  assert.equal(katalogSunucuAnahtari('demirbas', { g: { plaka: 'DENEME 01' } }), 'DB|P|deneme01');
  // Kurulamayan anahtar null; hizmet undefined (ekranın anahtarı).
  assert.equal(katalogSunucuAnahtari('hammadde', { fam: 'metal', grade: 'C45' }), null);
  assert.equal(katalogSunucuAnahtari('hammadde', { fam: 'metal', form: 'cubuk', dims: { d: 1, l: 1 } }), null);
  assert.equal(katalogSunucuAnahtari('sarf', { g: {} }), null);
  assert.equal(katalogSunucuAnahtari('mamul', { g: {} }), null);
  assert.equal(katalogSunucuAnahtari('hizmet', { g: { kat: 'fason' } }), undefined);
});

test('4351: yer tutucu kimlik ("-", "—", ".", boşluk) anahtar kurmaz; sıradaki alana geçilir; harfli ya da rakamlı değer kimliktir', () => {
  for (const y of ['-', '—', '.', ' ', '/ -']) {
    assert.equal(katalogSunucuAnahtari('yarimamul', { g: { resim: y, rev: 'A' } }), null, `resim "${y}"`);
    assert.equal(katalogSunucuAnahtari('mamul', { g: { resim: y, rev: 'A', musteri: 'ORN-M 1' } }), 'MM|M|ornm1', `resim "${y}", müşteri var`);
    assert.equal(katalogSunucuAnahtari('mamul', { g: { resim: 'ORN-R1', musteri: y } }), 'MM|R|ornr1|', 'gerçek resim kalır');
    assert.equal(katalogSunucuAnahtari('mamul', { g: { musteri: y } }), null, `müşteri "${y}"`);
    assert.equal(katalogSunucuAnahtari('ticari_mal', { g: { urunKodu: y, marka: 'Deneme' } }), null, `ürün kodu "${y}"`);
    assert.equal(katalogSunucuAnahtari('demirbas', { g: { seri: y, plaka: 'DENEME 01' } }), 'DB|P|deneme01', `seri "${y}" plakaya geçer`);
    assert.equal(katalogSunucuAnahtari('demirbas', { g: { seri: y, plaka: y, sasi: y } }), null, `demirbaş "${y}"`);
  }
  // Revizyon tek başına anahtar olmaz: resim farklıysa rev aynı olsa da anahtar farklıdır.
  assert.notEqual(katalogSunucuAnahtari('mamul', { g: { resim: 'ORN-R1', rev: 'A' } }), katalogSunucuAnahtari('mamul', { g: { resim: 'ORN-R2', rev: 'A' } }));
  for (const v of ['0', 'N/A', 'YOK']) assert.equal(katalogSunucuAnahtari('mamul', { g: { resim: v, rev: 'A' } }), `MM|R|${v.toLocaleLowerCase('tr').replace(/[^a-z0-9çğıöşü]/g, '')}|a`, `"${v}" kimliktir`);
  assert.equal(yerTutucuAnahtarMi('MM|R||a'), true);
  assert.equal(yerTutucuAnahtarMi('YM|R||'), true);
  assert.equal(yerTutucuAnahtarMi('YM|R|tr1|a'), false);
  assert.equal(yerTutucuAnahtarMi('MM|M|m1'), false);
  // Eski kuralın öteki yer tutucu biçimleri: müşteri, ürün kodu, seri, plaka, şasi parçası boş.
  for (const a of ['YM|M|', 'MM|M|', 'TM|ornmarka|', 'TM||', 'DB|ornmarka|', 'DB||', 'DB|P|', 'DB|S|']) assert.equal(yerTutucuAnahtarMi(a), true, a);
  for (const a of ['YM|R|tr1|', 'TM|ornmarka|u1', 'DB||s1', 'DB|P|34orn1', 'DB|S|s1', 'HM|metal|c45|cubuk|50||']) assert.equal(yerTutucuAnahtarMi(a), false, a);
  assert.equal(yerTutucuAnahtarMi(null), false);
});

describe('B11 ve 157 a: kart kaydı sihirbazın zorunlu adımlarını ve sunucunun anahtarını uygular (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  // Gövde tamamlanmadan, ekranın göndereceği biçimde doğrudan gider.
  const kaydet = (kimlik: string, kayit: Nesne, surum: number | null = null, anahtar: string | null = `ekran|${kimlik}`) =>
    app.inject({
      method: 'POST', url: `/api/malzeme-katalogu-kartlari/${kimlik}/kaydet`, headers: { cookie: yonetici },
      payload: { kayit: { id: kimlik, com: { kod: 'HM-KRL-00000', ad: `Kural ${kimlik}`, birim: 'adet' }, onay: { durum: 'taslak' }, ...kayit }, ozet: { benzersiz_anahtar: anahtar, mukerrer_gerekcesi: null }, surum },
    });
  const satir = (kimlik: string) => vt().tek<{ kayit: Nesne; surum: number; benzersiz_anahtar: string | null; varsayilan_anahtar: string | null }>(
    'SELECT kayit, surum, benzersiz_anahtar, varsayilan_anahtar FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]);
  const HM = { tur: 'hammadde', fam: 'metal', grade: 'C45', form: 'cubuk' };

  before(async () => {
    ortam = await testVeritabaniKur('malzemekartkurali');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme kural', kullaniciAdi: 'krl-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'krl-yonetici', parola: PAROLA } });
    yonetici = String(c.headers['set-cookie']).split(';')[0] ?? '';
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('ret: ailesiz, kalitesiz ya da ölçüsüz hammadde ve zorunlu alanı ya da kategorisi boş kart 400, kart yazılmaz', async () => {
    for (const [kimlik, kayit, alan] of [
      ['r1', { ...HM, fam: null, dims: { d: 20, l: 100 } }, 'kayit.fam'],
      ['r2', { ...HM, grade: '', dims: { d: 20, l: 100 } }, 'kayit.grade'],
      ['r3', { tur: 'hammadde', fam: 'metal', grade: 'C45' }, 'kayit.dims'],
      ['r4', { tur: 'yarimamul', com: { kod: 'YM-KRL-00000', birim: 'adet' }, g: { ad: 'Braket' } }, 'kayit.g.tip'],
      ['r5', { tur: 'sarf', com: { kod: 'SF-KRL-00000', birim: 'adet' }, g: {} }, 'kayit.g.kat'],
      ['r6', { tur: 'hizmet', com: { kod: 'HZ-FSN-00000', birim: 'saat' }, g: { kat: 'fason', yon: 'Alınan' } }, 'kayit.g.cesit'],
    ] as const) {
      const c = await kaydet(kimlik, kayit);
      assert.equal(c.statusCode, 400, `${kimlik}: ${c.body}`);
      assert.equal((c.json() as { alan: string }).alan, alan, kimlik);
      assert.equal(await satir(kimlik), null, kimlik);
    }
  });

  test('izinli: tam kart kaydolur; anahtar sunucunundur, ekranın gönderdiği okunmaz', async () => {
    const c = await kaydet('i1', { ...HM, dims: { d: 20, l: 3000 } }, null, 'sahte|anahtar');
    assert.equal(c.statusCode, 200, c.body);
    const s = await satir('i1');
    assert.deepEqual([s?.benzersiz_anahtar, s?.varsayilan_anahtar], ['HM|metal|c45|cubuk|20x3000||', 'HM|metal|c45|cubuk|20x3000||']);
  });

  test('ret: aynı malzemeyi farklı ekran anahtarıyla açmak mükerrer denetimini atlatamaz (409); gerekçeyle açılır', async () => {
    const c = await kaydet('m1', { ...HM, dims: { d: 25, l: 3000 } }, null, 'birinci');
    assert.equal(c.statusCode, 200, c.body);
    const ikinci = await kaydet('m2', { ...HM, dims: { d: 25, l: 3000 } }, null, 'baska-bir-anahtar');
    assert.equal(ikinci.statusCode, 409, ikinci.body);
    assert.equal(await satir('m2'), null);
    const bos = await kaydet('m3', { ...HM, dims: { d: 25, l: 3000 } }, null, null);
    assert.equal(bos.statusCode, 409, bos.body);
  });

  test('izinli: hizmette ekranın anahtarı kalır (çeşit tablosu ekranda)', async () => {
    const c = await kaydet('h1', { tur: 'hizmet', com: { kod: 'HZ-FSN-00000', birim: 'saat' }, g: { kat: 'fason', yon: 'Alınan', cesit: 'Talaşlı imalat' } }, null, 'HZ|alinan|fason|talasli');
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await satir('h1'))?.benzersiz_anahtar, 'HZ|alinan|fason|talasli');
  });

  test('izinli: kuraldan önce eksik kaydolmuş kart değişmeyen alanla kaydolur ve anahtarını korur; eksik alanı değiştirmek denetlenir', async () => {
    assert.equal((await kaydet('e1', { tur: 'yarimamul', com: { kod: 'YM-KRL-00000', birim: 'adet' }, g: { ad: 'Braket', tip: 'Talaşlı işlenmiş parça' } })).statusCode, 200);
    await vt().sorgu("UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g}', (kayit->'g') - 'tip') WHERE kimlik = 'e1'");
    let s = (await satir('e1'))!;
    const not = await kaydet('e1', { ...s.kayit, com: { ...(s.kayit['com'] as Nesne), not: 'Yalnız not' } }, s.surum);
    assert.equal(not.statusCode, 200, not.body);
    s = (await satir('e1'))!;
    const adsiz = await kaydet('e1', { ...s.kayit, g: {} }, s.surum);
    assert.equal(adsiz.statusCode, 400, adsiz.body);

    assert.equal((await kaydet('e2', { ...HM, dims: { d: 30, l: 3000 } }, null)).statusCode, 200);
    const once = (await satir('e2'))!;
    await vt().sorgu("UPDATE malzeme_katalog_karti SET kayit = kayit - 'form' - 'dims' - 'grade' WHERE kimlik = 'e2'");
    s = (await satir('e2'))!;
    const yeniden = await kaydet('e2', { ...s.kayit, com: { ...(s.kayit['com'] as Nesne), not: 'Yalnız not' } }, s.surum, null);
    assert.equal(yeniden.statusCode, 200, yeniden.body);
    assert.equal((await satir('e2'))?.benzersiz_anahtar, once.benzersiz_anahtar, 'kurulamayan anahtar kayıtlı anahtarı silmez');
    s = (await satir('e2'))!;
    const bosKalite = await kaydet('e2', { ...s.kayit, grade: '' }, s.surum, null);
    assert.equal(bosKalite.statusCode, 200, `boş metin değişiklik sayılmaz: ${bosKalite.body}`);
    s = (await satir('e2'))!;
    const ailesiz = await kaydet('e2', { ...s.kayit, fam: '' }, s.surum, null);
    assert.equal(ailesiz.statusCode, 400, ailesiz.body);
    assert.equal((ailesiz.json() as { alan: string }).alan, 'kayit.fam');
  });

  // 4351: yer tutucu resim no ("-", "—") anahtar kurmaz: iki kart gerekçesiz kaydolur; gerçek resim no + revizyon eşi gerekçe ister.
  const YM = (kimlik: string, g: Nesne) => kaydet(kimlik, { tur: 'yarimamul', com: { kod: 'YM-KRL-00000', birim: 'adet' }, g: { ad: `Braket ${kimlik}`, tip: 'Talaşlı işlenmiş parça', ...g } });
  test('izinli: yer tutucu resim nolu iki kart gerekçesiz kaydolur; gerçek eş 409; müşteri koduna geçilir', async () => {
    const a = await YM('y1', { resim: '-', rev: 'A' });
    assert.equal(a.statusCode, 200, a.body);
    const b = await YM('y2', { resim: '—', rev: 'A' });
    assert.equal(b.statusCode, 200, b.body);
    assert.deepEqual([(await satir('y1'))?.benzersiz_anahtar, (await satir('y2'))?.benzersiz_anahtar], [null, null]);
    assert.equal((await YM('y3', { resim: 'ORN-TR 9', rev: 'A' })).statusCode, 200);
    const es = await YM('y4', { resim: 'orn-tr-9', rev: 'a' });
    assert.equal(es.statusCode, 409, es.body);
    assert.equal(await satir('y4'), null);
    assert.equal((await YM('y5', { resim: '-', rev: 'A', musteri: 'ORN-M 5' })).statusCode, 200);
    assert.equal((await satir('y5'))?.benzersiz_anahtar, 'YM|M|ornm5|talaşlıişlenmişparça');
  });

  test('izinli: eski kuralla kurulmuş yer tutucu anahtar kayıtta düşer; gerçek eski anahtar korunur (e2)', async () => {
    assert.equal((await YM('y6', { resim: '-', rev: 'B' })).statusCode, 200);
    await vt().sorgu("UPDATE malzeme_katalog_karti SET benzersiz_anahtar = 'YM|R||b', varsayilan_anahtar = 'YM|R||b' WHERE kimlik = 'y6'");
    const s = (await satir('y6'))!;
    const c = await kaydet('y6', { ...s.kayit, com: { ...(s.kayit['com'] as Nesne), not: 'Yalnız not' } }, s.surum, null);
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual([(await satir('y6'))?.benzersiz_anahtar, (await satir('y6'))?.varsayilan_anahtar], [null, null]);
    // Müşteri "-" ile kurulmuş eski "YM|M|" de düşer; gerçek müşteri koduyla yeni anahtar kurulur.
    assert.equal((await YM('y7', { resim: '-', musteri: '-' })).statusCode, 200);
    await vt().sorgu("UPDATE malzeme_katalog_karti SET benzersiz_anahtar = 'YM|M|', varsayilan_anahtar = 'YM|M|' WHERE kimlik = 'y7'");
    let t = (await satir('y7'))!;
    assert.equal((await kaydet('y7', { ...t.kayit, com: { ...(t.kayit['com'] as Nesne), not: 'Yalnız not' } }, t.surum, null)).statusCode, 200);
    assert.deepEqual([(await satir('y7'))?.benzersiz_anahtar, (await satir('y7'))?.varsayilan_anahtar], [null, null]);
    await vt().sorgu("UPDATE malzeme_katalog_karti SET benzersiz_anahtar = 'YM|M|', varsayilan_anahtar = 'YM|M|' WHERE kimlik = 'y7'");
    t = (await satir('y7'))!;
    assert.equal((await kaydet('y7', { ...t.kayit, g: { ...(t.kayit['g'] as Nesne), musteri: 'ORN-M 7' } }, t.surum, null)).statusCode, 200);
    assert.equal((await satir('y7'))?.benzersiz_anahtar, 'YM|M|ornm7|talaşlıişlenmişparça');
  });

  test('izinli 5784: aynı mamulün başka tipteki yarı mamulü gerekçesiz kaydolur, aynı tip gerekçe ister', async () => {
    const g = { resim: 'ORN-R 84', rev: 'A', musteri: 'ORN-M 84', mamul: 'MM-KRL-00084' };
    assert.equal((await YM('t1', { ...g, tip: 'Tornalanmış parça' })).statusCode, 200);
    const freze = await YM('t2', { ...g, tip: 'Frezelenmiş parça' });
    assert.equal(freze.statusCode, 200, freze.body);
    const es = await YM('t3', { ...g, tip: 'tornalanmış  PARÇA' });
    assert.equal(es.statusCode, 409, es.body);
    assert.equal(await satir('t3'), null);
    const s = (await satir('t1'))!;
    assert.equal((await kaydet('t1', { ...s.kayit, com: { ...(s.kayit['com'] as Nesne), not: 'Yalnız not' } }, s.surum, null)).statusCode, 200, 'ilk kart ikincisi varken de kaydedilir');
  });

  test('izinli 5784: aynı tip iki yarı mamul aynı anda kaydedilince biri 409 alır', async () => {
    const g = { resim: 'ORN-R 87', rev: 'A', tip: 'Tornalanmış parça' };
    const [a, b] = await Promise.all([YM('z1', g), YM('z2', g)]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 409], `${a.body} ${b.body}`);
  });

  test('izinli 5784: eski anahtarlı kart, çakışma ayarında varsayılan kural başka alanla seçiliyken de anahtarını korur', async () => {
    const g = { resim: 'ORN-R 88', rev: 'A', proje: 'ORN-P', tip: 'Tornalanmış parça' };
    const kural = JSON.stringify({ kurallar: { yarimamul: { cakisma: ['_varsayilan', 'proje', 'cikisOp'] } } });
    await vt().sorgu("INSERT INTO malzeme_katalog_ayari (anahtar, deger, guncelleyen_kisi_id) SELECT 'malzeme', $1::jsonb, min(id) FROM kisi", [kural]);
    try {
      assert.equal((await YM('v1', g)).statusCode, 200);
      assert.equal((await satir('v1'))?.benzersiz_anahtar, 'K|yarimamul|_varsayilan=YM|R|ornr88|a|tornalanmışparça|proje=ornp', 'kalkan alan kuraldan düşer');
      const eski = 'K|yarimamul|_varsayilan=YM|R|ornr88|a|proje=ornp';
      await vt().sorgu('UPDATE malzeme_katalog_karti SET benzersiz_anahtar = $1 WHERE kimlik = $2', [eski, 'v1']);
      const s = (await satir('v1'))!;
      assert.equal((await kaydet('v1', { ...s.kayit, com: { ...(s.kayit['com'] as Nesne), not: 'Yalnız not' } }, s.surum, null)).statusCode, 200);
      assert.equal((await satir('v1'))?.benzersiz_anahtar, eski);
      assert.equal((await YM('v2', g)).statusCode, 409);
      assert.equal((await YM('v3', { ...g, tip: 'Frezelenmiş parça' })).statusCode, 200);
    } finally { await vt().sorgu("DELETE FROM malzeme_katalog_ayari WHERE anahtar = 'malzeme'"); }
  });

  test('izinli 5784: tipsiz eski anahtarlı kart anahtarını korur; yeni kart onunla bugünkü kuralla karşılaştırılır', async () => {
    const g = { resim: 'ORN-R 85', rev: 'A' };
    assert.equal((await YM('t5', { ...g, tip: 'Tornalanmış parça' })).statusCode, 200);
    await vt().sorgu("UPDATE malzeme_katalog_karti SET benzersiz_anahtar = 'YM|R|ornr85|a', varsayilan_anahtar = 'YM|R|ornr85|a' WHERE kimlik = 't5'");
    const es = await YM('t6', { ...g, tip: 'Tornalanmış parça' });
    assert.equal(es.statusCode, 409, es.body);
    assert.deepEqual((es.json() as { ayrinti?: { kartlar?: { kimlik: string }[] } }).ayrinti?.kartlar?.map((k) => Object.keys(k).sort()), [['kimlik', 'stokKodu']]);
    // Tip zorunlu değilken kaydolmuş kart resmini buna çevirirse yine aynı karttır.
    assert.equal((await YM('t7', { resim: 'ORN-R 86', rev: 'A' })).statusCode, 200);
    await vt().sorgu("UPDATE malzeme_katalog_karti SET kayit = kayit #- '{g,tip}', benzersiz_anahtar = 'YM|R|ornr86|a', varsayilan_anahtar = 'YM|R|ornr86|a' WHERE kimlik = 't7'");
    const eski = (await satir('t7'))!;
    const tipsiz = await kaydet('t7', { ...eski.kayit, g: { ...(eski.kayit['g'] as Nesne), ...g } }, eski.surum, null);
    assert.equal(tipsiz.statusCode, 409, tipsiz.body);
    assert.match(tipsiz.body, /kartı zaten var/);
    assert.equal((await YM('t8', { ...g, tip: 'Frezelenmiş parça' })).statusCode, 200);
    const s = (await satir('t5'))!;
    assert.equal((await kaydet('t5', { ...s.kayit, com: { ...(s.kayit['com'] as Nesne), not: 'Yalnız not' } }, s.surum, null)).statusCode, 200);
    assert.deepEqual([(await satir('t5'))?.benzersiz_anahtar, (await satir('t5'))?.varsayilan_anahtar], ['YM|R|ornr85|a', 'YM|R|ornr85|a']);
  });
});
