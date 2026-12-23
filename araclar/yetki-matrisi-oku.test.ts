import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import { DORT_GOZ_KURALLARI, dortGozAyarlariOku, kisininIslemleri, matrisMetni, secimOku, yetkiMatrisiOku } from './yetki-matrisi-oku.ts';
import type { YetkiMatrisi } from './yetki-matrisi-oku.ts';

// Komut, oturumun yetki hesabıyla (rollerin işlemleri + kişiye verilen ek işlemler - kişiden alınanlar, yönetici bayrağı hepsi) aynı sonucu
// göstermelidir; yoksa "kimde ne var" sorusuna yanlış cevap verir.
describe('yetki matrisi komutu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let matris: YetkiMatrisi;

  before(async () => {
    ortam = await testVeritabaniKur('yetkikomut');
    await ortam.vt.tx(async (tx) => {
      const ekle = async (kullanici: string, ad: string, roller: string[], ek: string[], alinan: string[] = []): Promise<void> => {
        const kisi = await tx.tek<{ id: number }>(
          `INSERT INTO kisi (ad, kullanici_adi, parola_ozeti) VALUES ($1, $2, 'ozet') RETURNING id`, [ad, kullanici]);
        if (kisi === null) throw new Error('kişi eklenemedi');
        await tx.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT $1, id FROM rol WHERE kod = ANY($2)', [kisi.id, roller]);
        for (const islem of ek) await tx.sorgu('INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $1)', [kisi.id, islem]);
        for (const islem of alinan) await tx.sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $1)', [kisi.id, islem]);
      };
      await ekle('ornek.op', 'Örnek Operatör', ['operator'], ['arkon.planlama']);
      await ekle('ornek.yon', 'Örnek Yönetici', ['yonetici'], []);
      await ekle('ornek.iki', 'Örnek İki Rol', ['depo', 'kalite'], []);
      await ekle('ornek.kis', 'Örnek Kısıtlı Depo', ['depo'], ['stok.giris'], ['stok.giris', 'stok.sayim']);
      await ekle('ornek.zkis', 'Örnek Kısıtlı Yönetici', ['yonetici'], [], ['stok.giris']);
      await tx.sorgu(`INSERT INTO kisi (ad, aktif, kullanici_adi, parola_ozeti) VALUES ('Pasif', false, NULL, NULL)`);
    });
    matris = await yetkiMatrisiOku(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('yalnız etkin ve girişli kişiler; kişinin işlemleri rolleri ile ek işlemlerinin birleşimi, yönetici hepsi', () => {
    assert.deepEqual(matris.kisiler.map((k) => k.kullaniciAdi), ['ornek.iki', 'ornek.kis', 'ornek.op', 'ornek.yon', 'ornek.zkis']);
    const kisi = (ad: string) => matris.kisiler.find((k) => k.kullaniciAdi === ad)!;
    const op = kisininIslemleri(matris, kisi('ornek.op'));
    assert.equal(op.includes('arkon.planlama'), true);
    assert.equal(op.includes('arkon.operator'), true);
    assert.equal(op.includes('finans.oku'), false);
    assert.deepEqual(kisininIslemleri(matris, kisi('ornek.yon')), [...ISLEMLER].sort());
    const iki = kisininIslemleri(matris, kisi('ornek.iki'));
    assert.equal(iki.includes('stok.giris') && iki.includes('kalibrasyon.yaz'), true);
  });

  test('kişiden alınan işlem (kart 3166): rolden ve ekten gelse de düşer; bayraklı rolde etkisiz; --islem ve --kisi gösterir', () => {
    const kisi = (ad: string) => matris.kisiler.find((k) => k.kullaniciAdi === ad)!;
    const kis = kisininIslemleri(matris, kisi('ornek.kis'));
    assert.equal(kis.includes('stok.giris'), false, 'kısıt ek işlemi de bastırır (oturumla aynı)');
    assert.equal(kis.includes('stok.sayim'), false);
    assert.equal(kis.includes('stok.cikis'), true, 'yalnız alınan düşer');
    assert.deepEqual(kisininIslemleri(matris, kisi('ornek.zkis')), [...ISLEMLER].sort(), 'bayraklı rolde kısıt etkisiz');
    const metin = matrisMetni(matris, { tur: 'islem', deger: 'stok.sayim' });
    assert.match(metin, /ornek\.iki \(Örnek İki Rol\): rolden depo/);
    assert.match(metin, /rolde var, kişiden alındı \(1\):\n {2}ornek\.kis \(Örnek Kısıtlı Depo\): bu kişiden alındı/);
    assert.doesNotMatch(metin.split('rolde var')[0] ?? '', /ornek\.kis/, 'yapabilenler listesinde yok');
    assert.doesNotMatch(matrisMetni(matris, { tur: 'islem', deger: 'stok.giris' }), /ornek\.zkis.*alındı/);
    assert.match(matrisMetni(matris, { tur: 'kisi', deger: 'ornek.kis' }), /alınan işlemler: stok\.giris stok\.sayim/);
    const hepsi = matrisMetni(matris, { tur: 'hepsi' });
    assert.match(hepsi, /ornek\.kis \(Örnek Kısıtlı Depo\): depo \+ ek: stok\.giris - alınan: stok\.giris stok\.sayim/);
    assert.match(hepsi, /Rolünden işlem alınmış kişi: 2/);
  });

  test('--islem işlemin rollerini ve kişilerini, nereden geldiğiyle gösterir', () => {
    const metin = matrisMetni(matris, { tur: 'islem', deger: 'arkon.planlama' });
    assert.match(metin, /roller: yonetici planlama_muduru planlama_proje/);
    assert.match(metin, /ornek\.op \(Örnek Operatör\): ek işlem/);
    assert.match(metin, /ornek\.yon \(Örnek Yönetici\): rolden yonetici/);
    assert.doesNotMatch(metin, /ornek\.iki/);
    assert.match(matrisMetni(matris, { tur: 'islem', deger: 'boyle.bir-islem' }), /kayıtlı bir işlem değil/);
  });

  test('genel görünüm rolleri, yalnız yöneticide olanları ve ek işlemli kişiyi sayar; --kisi ve --rol ayrıntı verir', () => {
    const metin = matrisMetni(matris, { tur: 'hepsi' });
    assert.match(metin, /yonetici \(Sistem Yöneticisi\): bütün sayfa ve işlemler/);
    assert.match(metin, /# Yalnız yöneticide: .*kisiler\.rol-yonet/);
    assert.match(metin, /ornek\.op \(Örnek Operatör\): operator \+ ek: arkon\.planlama/);
    assert.match(metin, /ek işlem verilmiş kişi: 2/);
    assert.match(matrisMetni(matris, { tur: 'kisi', deger: 'ornek.iki' }), /roller: depo kalite/);
    assert.match(matrisMetni(matris, { tur: 'rol', deger: 'operator' }), /işlemler: .*terminal\.uret/);
    assert.match(matrisMetni(matris, { tur: 'rol', deger: 'yok' }), /rolü yok/);
  });

  test('argümanlar: boş hepsi, tek bayrak ve değer; başka biçim kullanımı gösterir', () => {
    assert.deepEqual(secimOku([]), { tur: 'hepsi' });
    assert.deepEqual(secimOku(['--islem', 'stok.giris']), { tur: 'islem', deger: 'stok.giris' });
    assert.equal(secimOku(['--islem']), null);
    assert.equal(secimOku(['--baska', 'x']), null);
    assert.equal(secimOku(['--rol', 'a', 'b']), null);
    assert.deepEqual(secimOku(['--dort-goz']), { tur: 'dort-goz' });
    assert.equal(secimOku(['--dort-goz', 'x']), null);
  });
});

test('dört göz kuralları kayıtlı işlem ve açık-kapalı ayar anar', () => {
  for (const k of DORT_GOZ_KURALLARI) {
    for (const islem of [...k.acan, ...k.onaylayan]) assert.equal((ISLEMLER as readonly string[]).includes(islem), true, islem);
    if (k.ayar !== null) assert.equal(AYAR_TANIMLARI[k.ayar].tur, 'boolean', k.ayar);
    assert.equal(k.acan.length === 0, k.onaylayan.length === 0, `${k.ad}: iki taraf birlikte boş olur`);
  }
});

// 4232 madde 3: rapor ayarın bugünkü değerini (kayıtlı ya da varsayılan) ve aynı işi hem açıp hem onaylayabilen kişiyi gösterir;
// salt okunur transaction'da koşar. Örnek veri ORN- adlıdır.
describe('dört göz raporu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let metin = '';

  before(async () => {
    ortam = await testVeritabaniKur('dortgoz');
    await ortam.vt.tx(async (tx) => {
      const ekle = async (kullanici: string, ad: string, roller: string[], ek: string[], alinan: string[] = []): Promise<number> => {
        const kisi = await tx.tek<{ id: number }>(
          `INSERT INTO kisi (ad, kullanici_adi, parola_ozeti) VALUES ($1, $2, 'ozet') RETURNING id`, [ad, kullanici]);
        if (kisi === null) throw new Error('kişi eklenemedi');
        await tx.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT $1, id FROM rol WHERE kod = ANY($2)', [kisi.id, roller]);
        for (const islem of ek) await tx.sorgu('INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $1)', [kisi.id, islem]);
        for (const islem of alinan) await tx.sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $1)', [kisi.id, islem]);
        return kisi.id;
      };
      const yon = await ekle('orn.yon', 'ORN-Yonetici', ['yonetici'], []);
      await ekle('orn.sat', 'ORN-Satinalma', ['operator'], ['satin-alma.talep-ac', 'satin-alma.onayla']);
      await ekle('orn.kis', 'ORN-Kisitli', ['operator'], ['satin-alma.talep-ac', 'satin-alma.onayla'], ['satin-alma.onayla']);
      await ekle('orn.plan', 'ORN-Planci', ['operator'], ['plan.yaz', 'plan.canliya-al']);
      // depo rolü talep açmayı verir ama kişiden alınmış; açan taraf ek işlemle gelen satın alma yazmasıdır.
      await ekle('orn.kay', 'ORN-Kaynak', ['depo'], ['satin-alma.yaz', 'satin-alma.onayla'], ['satin-alma.talep-ac']);
      const ayar = (anahtar: string, deger: unknown) =>
        tx.sorgu('INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3)', [anahtar, JSON.stringify(deger), yon]);
      await ayar('satin-alma.dort-goz', false);
      await ayar('plan.dort-goz', true);
      await ayar('rota.dort-goz', 'bozuk');
    });
    const { matris, ayarlar } = await ortam.vt.okumaTx(async (db) => ({ matris: await yetkiMatrisiOku(db), ayarlar: await dortGozAyarlariOku(db) }));
    metin = matrisMetni(matris, { tur: 'dort-goz' }, ayarlar);
  });
  after(async () => { await ortam?.kaldir(); });

  const bolum = (ad: string): string => metin.split('\n\n')[0]?.split('\n').reduce<string[][]>((acc, satir) => {
    if (!satir.startsWith(' ')) acc.push([satir]); else acc[acc.length - 1]?.push(satir);
    return acc;
  }, []).find((b) => b[0]?.startsWith(`${ad}:`))?.join('\n') ?? '';

  test('kapalı ayarda iki tarafı taşıyan kişi uyarıyla, kaynağıyla; kişiden alınan onay işlemi listeye girmez; yönetici ayrı işaretli', () => {
    const satinAlma = bolum('Satın alma onayı');
    assert.match(satinAlma, /satin-alma\.dort-goz kapalı \(ayarlanmış\)/);
    assert.match(satinAlma, /iki tarafı taşıyan kişi \(3\): DİKKAT: bu kişiler kendi açtıklarını onaylayabilir/);
    assert.match(satinAlma, /orn\.sat \(ORN-Satinalma\): açan ek işlem; onay ek işlem/);
    assert.match(satinAlma, /orn\.yon \(ORN-Yonetici\): bayraklı yönetici rolü/);
    assert.doesNotMatch(satinAlma, /orn\.kis/);
    assert.match(satinAlma, /orn\.kay \(ORN-Kaynak\): açan ek işlem; onay ek işlem/, 'kişiden alınan işlemi veren rol kaynak sayılmaz');
  });

  test('açık ayarda sunucu reddeder; kayıt yoksa varsayılan; açık-kapalı olmayan kayıt okunamadı; ayarı olmayan kural kodda açık', () => {
    assert.match(bolum('Plan canlıya alma'), /plan\.dort-goz açık \(ayarlanmış\)[\s\S]*\(2\): sunucu aynı kişinin kendi açtığını onaylamasını reddeder[\s\S]*orn\.plan/);
    assert.match(bolum('Malzeme kartı onayı'), /malzemeler\.dort-goz kapalı \(varsayılan\)/);
    assert.match(bolum('Satın alma onayı'), /iki tarafı birlikte veren rol \(bayraklı yönetici hariç\): [^\n]*\bsatin_alma_muduru\b/);
    assert.doesNotMatch(bolum('Satın alma onayı').split('\n')[2] ?? '', /\b(?:yonetici|operator)\b/, 'bayraklı rol ve tek taraflı rol girmez');
    assert.match(bolum('Rota onayı'), /rota\.dort-goz okunamadı/);
    assert.match(bolum('Sayım farkı'), /stok\.sayim-dort-goz kapalı \(varsayılan\)/);
    assert.match(bolum('Finans onay talebi'), /ayarı yok, kodda her zaman açık/);
    assert.match(bolum('Ortak Dosyalar kalıcı silme'), /kapalı \(varsayılan\)\n {2}işlem çifti yok/);
  });

  test('özet kapalı ayarları, yönetici dışı açık kişiyi ve okunamayanı sayar', () => {
    assert.match(metin, /# Kapalı dört göz ayarı: 6 \(malzemeler\.dort-goz satin-alma\.dort-goz siparisler\.iskonto-dort-goz siparisler\.termin-dort-goz stok\.sayim-dort-goz ortak-dosyalar\.silme-dort-goz\)/);
    assert.match(metin, /# Kapalı ayarda kendi açtığını onaylayabilen kişi \(bayraklı yönetici hariç\): 2/);
    assert.match(metin, /# Okunamayan ayar: 1/);
  });

  test('okuma salt okunur transaction içinde koşar: aynı bağlamda yazma reddedilir', async () => {
    await assert.rejects(ortam!.vt.okumaTx(async (db) => {
      await dortGozAyarlariOku(db);
      await db.sorgu(`UPDATE ayar SET deger = 'true'::jsonb WHERE anahtar = 'satin-alma.dort-goz'`);
    }), /read-only|salt okunur/i);
  });
});
