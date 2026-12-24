import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ORNEK_PROFIL_ADI, eskiDenetimAdi, eskiDenetimleriOku, gunEkle, gunFarki } from './kurallar.ts';

const kayit = (profiller: Record<string, unknown>) => ({ deger: JSON.stringify({ data: profiller }) });
const denetim = (d: Record<string, unknown>) => ({ id: 'a1', prog: 'as9100', kind: 'audit', type: '1. gözetim', date: '2030-02-01', end: '', cb: '', note: '', status: 'plan', ...d });
const oku = (...audits: Record<string, unknown>[]) => eskiDenetimleriOku(kayit({ p: { audits } })) ?? [];

describe('eski denetim takviminin okunması', () => {
  test('denetim, bağlı son gün, sonuç ve durum yeni alanlara çevrilir', () => {
    const [a, b, c] = oku(
      denetim({ end: '2030-02-02', status: 'done', cb: 'Örnek Kuruluş', note: 'Not', res: { major: 1, minor: 2, obs: 0, score: '', areas: { U: 70 }, items: [{ lvl: 'major', g: '8', c: '8.5.1', t: 'Örnek bulgu' }, { lvl: 'minor', g: '7', c: '', t: '' }] } }),
      denetim({ id: 'a2', kind: 'deadline', parent: 'a1', type: '', date: '2030-03-04', end: '2030-03-09' }), denetim({ id: 'a3', prog: 'eydep', status: 'cancel', res: { score: 0 } }),
    );
    assert.deepEqual(a, {
      kimlik: 'p/a1', ustKimlik: null, belge: 'as9100', tur: '1. gözetim', sonGun: false, baslangic: '2030-02-01', bitis: '2030-02-02', durum: 'yapildi', kurulus: 'Örnek Kuruluş', aciklama: 'Not',
      sonuc: '1 majör, 2 minör\nAlan puanları: U 70\nMajör 8.5.1: Örnek bulgu\nMinör 7: açıklama yazılmamış', sorun: null,
    });
    assert.deepEqual([b?.ustKimlik, b?.tur, b?.sonGun, b?.bitis, b?.aciklama, b?.sorun], ['p/a1', 'Son gün', true, '2030-03-04', null, null]);
    assert.deepEqual([c?.durum, c?.sonuc], ['iptal', null]);
    assert.equal(oku(denetim({ prog: 'eydep', status: 'done', res: { score: 0 } }))[0]?.sonuc, '0 puan', 'girilmiş sıfır puan yazılır');
  });

  test('kopyalanamayan kayıt atılmaz, nedeni söylenir', () => {
    const sorun = (d: Record<string, unknown>) => oku(denetim(d))[0]?.sorun;
    assert.deepEqual([
      sorun({ id: '' }), sorun({ prog: 'baska' }), sorun({ date: '2030-02-31' }), sorun({ date: '' }), sorun({ end: '2030-01-31' }), sorun({ end: 'x' }), sorun({ status: 'x' }), sorun({ type: 'x'.repeat(201) }), sorun({ note: 'x'.repeat(2001) }),
    ], ['kayıt numarası yok', 'hangi belgeye ait olduğu okunamadı', 'tarihi okunamadı', 'tarihi okunamadı', 'bitiş tarihi hatalı', 'bitiş tarihi hatalı', 'durumu okunamadı', 'metni çok uzun', 'metni çok uzun']);
    assert.deepEqual(oku(denetim({}), denetim({})).map((d) => d.sorun), [null, 'aynı numarayla iki kayıt var']);
    assert.equal(eskiDenetimAdi(oku(denetim({ end: 'x' }))[0]!), 'AS9100 1. gözetim 01.02.2030');
  });

  test('örnek profil atlanır; birden çok firma varsa tarihin firması yazılır', () => {
    const p = (firma: string) => ({ profile: { firma }, audits: [denetim({})] });
    const l = eskiDenetimleriOku(kayit({ a: p('Örnek Bir'), b: p(''), demo: p(ORNEK_PROFIL_ADI) })) ?? [];
    assert.deepEqual(l.map((d) => [d.kimlik, d.aciklama]), [['a/a1', 'Eski kayıttaki firma: Örnek Bir'], ['b/a1', 'Eski kayıttaki firma: adsız']]);
    assert.equal(eskiDenetimleriOku(kayit({ a: p('Örnek Bir'), demo: p(ORNEK_PROFIL_ADI) }))?.[0]?.aciklama, null);
  });

  test('kayıt hiç yoksa boş, bozuksa null', () => {
    assert.deepEqual(eskiDenetimleriOku(null), []);
    for (const deger of ['{bozuk', '[]', '{}', 'null']) assert.equal(eskiDenetimleriOku({ deger }), null, deger);
  });

  test('gün hesabı ay ve yıl sonunu geçer', () => { assert.deepEqual([gunEkle('2029-12-20', 15), gunFarki('2029-12-20', '2030-01-04')], ['2030-01-04', 15]); });
});
