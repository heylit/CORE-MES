import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KM_TEDARIKCI_DURUMLARI } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { TD_DURUMLARI, TD_DURUM_ADLARI, TD_SECILEBILIRLIK } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { TD_SORULAR } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import type { TdCevap } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import {
  ayEkle, cevapReddi, dfDoldu, eskiDurumKarsiligi, tablodanDurum, durumKorunur, dortGozReddi, elleGecisReddi, isGunuFarki, listeSatiri, listeUyarilari, gunEkle, muafiyetReddi, muafiyetSonrakisi, onayKarari, puanla, sonucHesapla,
} from './kurallar.ts';

describe('Tedarikçi değerlendirme durumu (4513)', () => {
  test('D6: eski dört değer karşılığı; aynı adlı durum kendisine, kapsam dışı karşılıksız, kapalı durumlar Askıda; her eski değer en az bir kez', () => {
    for (const d of TD_DURUMLARI) {
      const e = eskiDurumKarsiligi(d);
      if ((KM_TEDARIKCI_DURUMLARI as readonly string[]).includes(TD_DURUM_ADLARI[d])) assert.equal(e, TD_DURUM_ADLARI[d]);
    }
    assert.equal(eskiDurumKarsiligi('kapsam_disi'), null);
    assert.deepEqual((['uygun_degil', 'askida', 'listeden_cikarildi'] as const).map(eskiDurumKarsiligi), ['Askıda', 'Askıda', 'Askıda']);
    assert.equal(eskiDurumKarsiligi('onay_bekliyor'), 'Aday');
    assert.deepEqual(new Set(TD_DURUMLARI.map(eskiDurumKarsiligi).filter((x) => x !== null)), new Set(KM_TEDARIKCI_DURUMLARI));
  });

  test('Risk D6-5: geçiş satırının kaynağı eski Kalite kaydı; öteki satırlar değerlendirme', () => {
    assert.equal(tablodanDurum({ durum: 'onayli', sonraki: null, kaynak: 'gecis' }, null).kaynak, 'kalite_kaydi');
    for (const kaynak of ['degerlendirme', 'elle']) assert.equal(tablodanDurum({ durum: 'onayli', sonraki: null, kaynak }, null).kaynak, 'degerlendirme');
  });

  test('teklif ve sipariş seçilebilirliği karar 4513 madde 7 b ile aynı', () => {
    const tablo = TD_DURUMLARI.map((d) => `${d}:${TD_SECILEBILIRLIK[d].teklif}/${TD_SECILEBILIRLIK[d].siparis}`);
    assert.deepEqual(tablo, [
      'aday:uyari/uyari', 'onay_bekliyor:uyari/uyari', 'onayli:evet/evet', 'sartli_onayli:uyari/uyari',
      'uygun_degil:uyari/hayir', 'askida:uyari/hayir', 'listeden_cikarildi:uyari/hayir', 'kapsam_disi:evet/evet',
    ]);
  });
});

// D2 (TL.002 FR.003): sabit tarih; gerçek saat yok.
const BUGUN = '2026-12-15';
type C = Pick<TdCevap, 'soruNo' | 'cevap' | 'gecerlilikBitis'>;
// Bütün sorular olumlu: ters sorularda Hayır, belge sorularında geçerli bitişle Evet.
const olumlu = (): C[] => TD_SORULAR.map((s) => ({
  soruNo: s.no, cevap: s.ters === true ? 'hayir' : 'evet', gecerlilikBitis: s.belge === true ? '2027-12-31' : null,
}));
const degistir = (l: C[], no: string, c: Partial<C>): C[] => l.map((x) => (x.soruNo === no ? { ...x, ...c } : x));
const baslik = (no: number) => TD_SORULAR.filter((s) => s.no.startsWith(`${no}.`)).map((s) => s.no);

describe('İlk değerlendirme puanı (4513 D2)', () => {
  test('56 soru, 10 başlık; bütün sorular olumluysa puan 100, RİSKLİ yok', () => {
    assert.equal(TD_SORULAR.length, 56);
    const p = puanla(olumlu(), BUGUN);
    assert.equal(p.puan, 100);
    assert.equal(p.basliklar.length, 10);
    assert.equal(p.basliklar.some((b) => b.riskli), false);
    assert.deepEqual(p.eksik, []);
  });

  test('puan = Σ oran x ağırlık / Σ sayılan ağırlık; U/D paydadan düşer', () => {
    // Yönetim (ağırlık 10, 5 soru): 1.1 Hayır -> oran 0,8; puan = (100 - 10 x 0,2) = 98.
    assert.equal(puanla(degistir(olumlu(), '1.1', { cevap: 'hayir' }), BUGUN).puan, 98);
    // 1.1 U/D: kalan 4 soru olumlu, oran 1; puan 100 (U/D sıfır sayılmaz).
    const ud = puanla(degistir(olumlu(), '1.1', { cevap: 'ud' }), BUGUN);
    assert.equal(ud.basliklar[0]?.oran, 1);
    assert.equal(ud.puan, 100);
  });

  test('bütün soruları U/D olan başlık ağırlığıyla düşer', () => {
    // Bilişim (ağırlık 5) tamamen U/D, Yönetim'de 1.1 Hayır: (10 x 0,8 + 85) / 95 x 100.
    let l = degistir(olumlu(), '1.1', { cevap: 'hayir' });
    for (const no of baslik(10)) l = degistir(l, no, { cevap: 'ud', gecerlilikBitis: null });
    const p = puanla(l, BUGUN);
    assert.equal(p.basliklar[9]?.oran, null);
    assert.ok(Math.abs((p.puan ?? 0) - ((10 * 0.8 + 85) / 95) * 100) < 1e-9);
  });

  test('ters sorular 8.2 ve 8.3: Hayır olumlu, Evet olumsuz', () => {
    const p = puanla(degistir(olumlu(), '8.2', { cevap: 'evet' }), BUGUN);
    assert.ok(Math.abs((p.basliklar[7]?.oran ?? 0) - 2 / 3) < 1e-12);
    assert.equal(puanla(olumlu(), BUGUN).basliklar[7]?.oran, 1);
  });

  test('boş cevap varsa puan null (sıfır değil), eksik sorular listelenir', () => {
    const p = puanla(olumlu().filter((c) => c.soruNo !== '3.4' && c.soruNo !== '10.1'), BUGUN);
    assert.equal(p.puan, null);
    assert.deepEqual(p.eksik, ['3.4', '10.1']);
    assert.equal(puanla([], BUGUN).puan, null);
  });

  test('RİSKLİ: oran 0,5\'ten küçük; tam 0,5 RİSKLİ değil', () => {
    // Planlama (3 soru) ile sınır kurulamaz; Teklif (4 soru): 2 Hayır -> 0,5, 3 Hayır -> 0,25.
    const iki = puanla(degistir(degistir(olumlu(), '2.1', { cevap: 'hayir' }), '2.2', { cevap: 'hayir' }), BUGUN);
    assert.equal(iki.basliklar[1]?.oran, 0.5);
    assert.equal(iki.basliklar[1]?.riskli, false);
    const uc = puanla(degistir(degistir(degistir(olumlu(), '2.1', { cevap: 'hayir' }), '2.2', { cevap: 'hayir' }), '2.3', { cevap: 'hayir' }), BUGUN);
    assert.equal(uc.basliklar[1]?.riskli, true);
    assert.equal(uc.kaliteRiskli, false);
  });

  test('belge bitişi bugünden önceyse Evet, Hayır sayılır; bugün biten geçerlidir', () => {
    const gecmis = puanla(degistir(olumlu(), '3.1', { gecerlilikBitis: '2026-12-14' }), BUGUN);
    assert.ok(Math.abs((gecmis.basliklar[2]?.oran ?? 0) - 0.9) < 1e-12);
    assert.equal(puanla(degistir(olumlu(), '3.1', { gecerlilikBitis: BUGUN }), BUGUN).basliklar[2]?.oran, 1);
  });

  test('onayda sonuç: 82 Onaylı, 49,99 Uygun değil (yuvarlanmaz), 74 + Kalite RİSKLİ Şartlı; sınırlar 70 ve 50', () => {
    assert.equal(sonucHesapla(82, false), 'onayli');
    assert.equal(sonucHesapla(49.99, false), 'uygun_degil');
    assert.equal(sonucHesapla(49.9999, false), 'uygun_degil');
    assert.equal(sonucHesapla(74, true), 'sartli_onayli');
    assert.equal(sonucHesapla(70, false), 'onayli');
    assert.equal(sonucHesapla(69.9999, false), 'sartli_onayli');
    assert.equal(sonucHesapla(50, false), 'sartli_onayli');
    assert.equal(sonucHesapla(null, false), null);
  });
});

describe('İlk değerlendirme cevabı (4513 D2)', () => {
  const c = (x: Partial<TdCevap> & { soruNo: string }): TdCevap => ({ cevap: 'evet', gerekce: null, belgeKimligi: null, gecerlilikBitis: null, ...x });
  const belge = 'a'.repeat(64);
  test('U/D seçilemeyen soruda U/D ve gerekçesiz U/D reddedilir', () => {
    assert.match(cevapReddi(c({ soruNo: '3.2', cevap: 'ud', gerekce: 'Deneme' })) ?? '', /U\/D seçilemez/);
    assert.match(cevapReddi(c({ soruNo: '1.1', cevap: 'ud' })) ?? '', /gerekçe/);
    assert.equal(cevapReddi(c({ soruNo: '1.1', cevap: 'ud', gerekce: 'Deneme gerekçe' })), null);
  });
  test('belge sorusunda Evet belge ve bitiş ister; Hayır istemez; belge başka soruda yazılmaz', () => {
    assert.match(cevapReddi(c({ soruNo: '3.1' })) ?? '', /belge ve geçerlilik/);
    assert.match(cevapReddi(c({ soruNo: '3.1', belgeKimligi: belge })) ?? '', /belge ve geçerlilik/);
    assert.equal(cevapReddi(c({ soruNo: '3.1', belgeKimligi: belge, gecerlilikBitis: '2027-01-01' })), null);
    assert.equal(cevapReddi(c({ soruNo: '3.1', cevap: 'hayir' })), null);
    assert.match(cevapReddi(c({ soruNo: '1.1', belgeKimligi: belge, gecerlilikBitis: '2027-01-01' })) ?? '', /belge istenmez/);
    assert.match(cevapReddi(c({ soruNo: '9.9' })) ?? '', /soru yok/);
  });
});

describe('Onay kararı ve dört göz (4513 D3)', () => {
  test('82 Onaylı +18 ay; 74 + Kalite RİSKLİ Şartlı +12 ay, DF 30 gün; 49,99 Uygun değil tarihsiz', () => {
    assert.deepEqual(onayKarari(82, false, '2026-12-15'), { sonuc: 'onayli', sonraki: '2028-06-15', dfBitis: null });
    assert.deepEqual(onayKarari(74, true, '2026-12-15'), { sonuc: 'sartli_onayli', sonraki: '2027-12-15', dfBitis: '2027-01-14' });
    assert.deepEqual(onayKarari(49.99, false, '2026-12-15'), { sonuc: 'uygun_degil', sonraki: null, dfBitis: null });
  });
  test('ay sonu: 31.08 +18 ay şubat sonu, 31.01 +12 ay 31.01, 29.02 +12 ay 28.02', () => {
    assert.equal(ayEkle('2026-08-31', 18), '2028-02-29');
    assert.equal(ayEkle('2027-08-31', 18), '2029-02-28');
    assert.equal(ayEkle('2027-01-31', 12), '2028-01-31');
    assert.equal(ayEkle('2028-02-29', 12), '2029-02-28');
    assert.equal(gunEkle('2026-12-15', 30), '2027-01-14');
  });
  test('dört göz: gönderen ve cevap yazan onaylayamaz; başka kişi onaylar', () => {
    assert.equal(dortGozReddi(5, 5, []), true);
    assert.equal(dortGozReddi(6, 5, [6, 7]), true);
    assert.equal(dortGozReddi(8, 5, [6, 7]), false);
  });

  test('D4 muafiyet: EYDEP bitişsiz ya da geçmiş bitişle reddedilir, öteki türde bitiş yazılmaz; sonraki değerlendirme türden', () => {
    assert.notEqual(muafiyetReddi('eydep', null, '2026-12-15'), null);
    assert.notEqual(muafiyetReddi('eydep', '2026-12-14', '2026-12-15'), null);
    assert.equal(muafiyetReddi('eydep', '2026-12-15', '2026-12-15'), null);
    assert.notEqual(muafiyetReddi('kurum', '2027-01-01', '2026-12-15'), null);
    assert.equal(muafiyetReddi('musteri', null, '2026-12-15'), null);
    assert.equal(muafiyetSonrakisi('eydep', '2028-03-31', '2026-12-15'), '2028-03-31');
    assert.equal(muafiyetSonrakisi('kurum', null, '2026-12-15'), null);
    assert.equal(muafiyetSonrakisi('musteri', null, '2027-08-31'), '2029-02-28');
  });

  test('D4 elle geçiş: aynı duruma ve listeden çıkarılmıştan askı/çıkarma yok; yeniden açma yalnız listeden çıkarılandan', () => {
    assert.equal(elleGecisReddi('askiya_al', 'onayli'), null);
    assert.equal(elleGecisReddi('askiya_al', null), null);
    assert.notEqual(elleGecisReddi('askiya_al', 'askida'), null);
    assert.equal(elleGecisReddi('listeden_cikar', 'askida'), null);
    assert.notEqual(elleGecisReddi('listeden_cikar', 'listeden_cikarildi'), null);
    assert.notEqual(elleGecisReddi('askiya_al', 'listeden_cikarildi'), null);
    assert.equal(elleGecisReddi('yeniden_ac', 'listeden_cikarildi'), null);
    assert.notEqual(elleGecisReddi('yeniden_ac', 'askida'), null);
  });

  test('D5 iş günü: hafta sonu sayılmaz; başlangıç günü sayılmaz, bitiş sayılır', () => {
    assert.equal(isGunuFarki('2026-12-11', '2026-12-14'), 1);
    assert.equal(isGunuFarki('2026-12-01', '2026-12-15'), 10);
    assert.equal(isGunuFarki('2026-12-01', '2026-12-14'), 9);
    assert.equal(isGunuFarki('2026-12-15', '2026-12-15'), 0);
  });

  test('D5 uyarılar: 30. gün yakın, 31. gün değil; belge dün bittiyse biten, bugün bitiyorsa değil; form 10. iş gününde; DF bitiş günü işliyor', () => {
    const bos = { sonraki: null, dfBitis: null, belgeBitis: null, acikForm: null };
    const bugun = '2026-12-15';
    assert.deepEqual(listeUyarilari({ ...bos, sonraki: '2027-01-14' }, bugun), ['degerlendirme_yakin']);
    assert.deepEqual(listeUyarilari({ ...bos, sonraki: '2027-01-15' }, bugun), []);
    assert.deepEqual(listeUyarilari({ ...bos, sonraki: '2026-11-01' }, bugun), ['degerlendirme_yakin']);
    assert.deepEqual(listeUyarilari({ ...bos, belgeBitis: '2026-12-14' }, bugun), ['belge_bitti']);
    assert.deepEqual(listeUyarilari({ ...bos, belgeBitis: bugun }, bugun), []);
    assert.deepEqual(listeUyarilari({ ...bos, acikForm: { gun: '2026-12-01', cevap: 0 } }, bugun), ['form_donmedi']);
    assert.deepEqual(listeUyarilari({ ...bos, acikForm: { gun: '2026-12-02', cevap: 0 } }, bugun), []);
    assert.deepEqual(listeUyarilari({ ...bos, acikForm: { gun: '2026-12-01', cevap: 3 } }, bugun), []);
    assert.deepEqual(listeUyarilari({ ...bos, dfBitis: bugun }, bugun), ['df_acik']);
    assert.deepEqual(listeUyarilari({ ...bos, dfBitis: '2026-12-14' }, bugun), []);
  });

  test('D5 DF: 30. gün (bitiş günü) değişmez, 31. gün dolar; liste satırında DF yalnız Şartlı onaylıda', () => {
    assert.equal(dfDoldu('2026-12-15', '2026-12-15'), false);
    assert.equal(dfDoldu('2026-12-15', '2026-12-16'), true);
    assert.equal(dfDoldu(null, '2026-12-16'), false);
    const f = { id: 1, kod: null, ad: 'ORN' };
    const sartli = { durum: 'sartli_onayli' as const, kaynak: 'degerlendirme' as const, ilkPuan: 60, anlikPuan: null, sonrakiDegerlendirme: '2027-12-15' };
    const ek = { dfBitis: '2027-01-14', belgeBitis: null, acikForm: null };
    assert.deepEqual(listeSatiri(f, sartli, ek, '2026-12-15').uyarilar, ['df_acik']);
    assert.equal(listeSatiri(f, { ...sartli, durum: 'askida' }, ek, '2026-12-15').dfBitis, null);
  });

  test('Risk D3-1: siparişi kapalı durum gönderme ve geri göndermeyle değişmez; ötekiler değişir', () => {
    assert.deepEqual(TD_DURUMLARI.filter(durumKorunur), ['uygun_degil', 'askida', 'listeden_cikarildi']);
    assert.equal(durumKorunur(null), false);
  });
});
