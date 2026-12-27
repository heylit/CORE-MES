import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIS_KAYNAK_TURLERI, guvenliBaglanti } from '#paylasilan/sozlesme/dis-kaynak-sabitleri.ts';
import { ILETILER, ayEkle, gorulenTurler, kontrolGecti, kontrolReddi, sonrakiKontrol } from './kurallar.ts';

test('CZ-52 müşteri şartnamesini projeleri okuyan ya da kaydı hazırlayan görür; öteki türler herkese açıktır', () => {
  const acik = ['kanun', 'yonetmelik', 'teblig', 'standart'];
  assert.deepEqual(gorulenTurler([]), acik);
  assert.deepEqual(gorulenTurler(['belge-merkezi.yonetim-oku', 'sayfa.projeler']), acik);
  assert.deepEqual(gorulenTurler(['projeler.oku']), DIS_KAYNAK_TURLERI);
  assert.deepEqual(gorulenTurler(['belge-merkezi.yonetim-yaz']), DIS_KAYNAK_TURLERI);
});

test('4886 madde 10: sonraki kontrol son kontrolden, hiç bakılmamışsa kayıt gününden sayılır; aralık yoksa ya da kayıt kaldırıldıysa gün yoktur', () => {
  const t = { aralikAy: 6, sonKontrol: null, kayitGunu: '2026-01-15', kaldirildi: false };
  assert.equal(sonrakiKontrol(t), '2026-07-15');
  assert.equal(sonrakiKontrol({ ...t, sonKontrol: '2026-05-02' }), '2026-11-02');
  assert.equal(sonrakiKontrol({ ...t, aralikAy: null }), null);
  assert.equal(sonrakiKontrol({ ...t, kaldirildi: true }), null);
  assert.deepEqual([['2026-07-15', '2026-07-15'], ['2026-07-15', '2026-07-16'], [null, '2030-01-01']].map(([s, b]) => kontrolGecti(s ?? null, b!)), [false, true, false]);
});

test('ay ekleme ayın son gününü taşırmaz ve yılı geçer', () => {
  assert.deepEqual([ayEkle('2026-01-31', 1), ayEkle('2028-01-31', 1), ayEkle('2026-08-31', 6), ayEkle('2026-12-05', 1), ayEkle('2026-03-10', 120)],
    ['2026-02-28', '2028-02-29', '2027-02-28', '2027-01-05', '2036-03-10']);
});

test('4886 madde 10: kontrol gelecekte ya da son kontrolden önce olamaz; değişmişse not zorunludur', () => {
  const k = { sonuc: 'ayni' as const, tarih: '2026-05-02', aciklama: null };
  assert.equal(kontrolReddi(k, '2026-05-02', '2026-05-02'), null);
  assert.equal(kontrolReddi({ ...k, tarih: '2026-05-03' }, null, '2026-05-02')?.ileti, ILETILER.gelecek);
  assert.equal(kontrolReddi({ ...k, tarih: '2026-05-01' }, '2026-05-02', '2026-05-09')?.ileti, ILETILER.oncekinden);
  assert.equal(kontrolReddi({ ...k, sonuc: 'degismis' }, null, '2026-05-02')?.ileti, ILETILER.neDegisti);
  assert.equal(kontrolReddi({ ...k, sonuc: 'degismis', aciklama: 'ORN' }, null, '2026-05-02'), null);
});

test('4886 madde 11: yalnız http ve https adresi geçer; gizlenmiş şema ve kullanıcı adı taşıyan adres geçmez', () => {
  for (const kotu of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '//ornek.test', 'ornek.test', 'https://', 'https://ornek.test@baska.test/', '']) {
    assert.equal(guvenliBaglanti(kotu), null, kotu);
  }
  assert.equal(guvenliBaglanti(' https://ornek.test/a?b=1 '), 'https://ornek.test/a?b=1');
  assert.equal(guvenliBaglanti('http://ornek.test'), 'http://ornek.test/');
});
