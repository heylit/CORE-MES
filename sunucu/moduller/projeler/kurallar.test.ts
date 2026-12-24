import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { projeKoduSemasi, statuYazGovdesi } from '#paylasilan/sozlesme/projeler.ts';
import { acikGorevReddi, tamamlaniyorMu, kendiKontroluMu, projeOneki, teklifSonucu, toplantidanAcilirMi,
  BITTI_GERCEK_BITIS, FIRMA_PASIF, FIRMA_SIPARISTEN, FIRMA_YOK, GERCEK_BASLANGIC_GEREKLI, GERCEK_SIRASI, PROJE_KAPALI, SERBEST_STATU_KAPALI,
  BASLANGIC_TERMINDEN_SONRA, KAPALI_BAGLANMAZ, SIPARISSIZ_BAGLANMAZ, TERMINSIZ_BAGLANMAZ, enGecTermin, SIPARIS_ONAYSIZ, STATU_ETKIN_DEGIL, acilisBitisi, bitisBaglaReddi, STATU_YOK, TABAN_AYNI, aramaKalibi, butce, firmaReddi, gorevDurumuDuzelt, oncekiDonguVarMi,
  ADIM_EN_COK, ROLDE_DEGIL, gorevAtamasiCoz, kabulSonu, rolKisiReddi, hedefYerleri, projeAcikReddi, projeIlerlemesi, siparisFirmasiReddi, siparisReddi, statuReddi, tabanReddi, YENIDEN_ACMA_GEREKCESI, yenidenAcmaMi, yenidenAcmaReddi,
} from './kurallar.ts';
import {
  APQP_DURDU, DUR_ACIKLAMA, GECISTE_SART_YOK, KAPI_KARARI_YOK, KAPI_VERILMIS, ONCEKI_KAPI_GECILMEDI, SARTLI_ACIKLAMA, SARTLI_SART, SONRAKI_KAPI_GECERLI,
  gecilenFaz, kapiKarariReddi, kapiYenidenAcmaReddi, acikTeslimatlar, teslimatlar, oncekiAcikSartlar, sartDurumReddi, sartYetkilisiMi,
  SART_ACIK, SART_KAPALI, EKIP_KISI_ETKIN_DEGIL, EKIP_TEK_LIDER, EKIP_TEKRAR, ekipReddi, APQP_BELGE_GEREKLI, apqpBelgeReddi, satirGoreviBitti,
} from './kurallar.ts';
import type { HalkaDurumu, ParcaHalkasi } from './kurallar.ts';

describe('projeler kuralları (saf)', () => {
  test('PRJ-01 kod: küçük harf ve Türkçe i büyütülür; tire kabul (4525), boşluk ve Türkçe harf reddedilir', () => {
    assert.equal(projeKoduSemasi.parse(' p12.a_b '), 'P12.A_B');
    assert.equal(projeKoduSemasi.parse('01-26-orn.1'), '01-26-ORN.1');
    assert.equal(projeKoduSemasi.parse('istanbul'), 'ISTANBUL');
    for (const k of ['P 12', 'ŞİRKET', 'A'.repeat(25), '  ']) assert.equal(projeKoduSemasi.safeParse(k).success, false, k);
    assert.equal(projeKoduSemasi.safeParse('A'.repeat(24)).success, true);
  });

  test('PRJ-05 firma: olmayan reddedilir; pasif yeni seçilemez ama mevcut bağ kalır', () => {
    assert.equal(firmaReddi({ var: false, aktif: false }, 5, null), FIRMA_YOK);
    assert.equal(firmaReddi({ var: true, aktif: false }, 5, null), FIRMA_PASIF);
    assert.equal(firmaReddi({ var: true, aktif: false }, 5, 5), null);
    assert.equal(firmaReddi({ var: true, aktif: true }, 5, 7), null);
  });

  test('PRJ-07 sipariş: yalnız onaylı siparişten proje açılır', () => {
    assert.equal(siparisReddi('onayli'), null);
    for (const d of ['taslak', 'kapandi', 'iptal']) assert.equal(siparisReddi(d), SIPARIS_ONAYSIZ, d);
  });

  test('PRJ-51 kod öneki: Müşteri kategorisinde firmanın kısaltması (yoksa önek yok), ötekilerde kategori kodu', () => {
    assert.equal(projeOneki('PRJ', 'ORN'), 'ORN');
    assert.equal(projeOneki('PRJ', null), null);
    assert.equal(projeOneki('ARG', 'ORN'), 'ARG');
    assert.equal(projeOneki('IDR', null), 'IDR');
  });

  test('PRJ-54 teklif sonucu: durumdan metin; arşivdeki teklif iptal, siparişe dönmüşse siparişe döndü; teklifsiz null', () => {
    const t = (durum: string, arsivde = false) => teklifSonucu({ teklifNo: 'TK-2026-001', durum, arsivde })?.metin;
    assert.deepEqual(['yeni', 'verildi', 'revizyon', 'kabul', 'red', 'siparis'].map((d) => t(d)),
      ['Teklif hazırlanıyor', 'Teklif verildi', 'Revizyon istendi', 'Teklif kabul edildi', 'Teklif reddedildi', 'Siparişe döndü']);
    assert.equal(t('red', true), 'Teklif iptal');
    assert.equal(t('siparis', true), 'Siparişe döndü');
    // D3c: siparişe dönmüş teklifte bütün siparişler iptalse sonuç siparişin numarasıyla "Sipariş iptal".
    assert.deepEqual(teklifSonucu({ teklifNo: 'TK-1', durum: 'siparis', arsivde: false, iptalSiparisNo: 'SS-9' }), { metin: 'Sipariş iptal', teklifNo: 'SS-9' });
    assert.equal(teklifSonucu({ teklifNo: 'TK-1', durum: 'red', arsivde: false, iptalSiparisNo: 'SS-9' })?.metin, 'Teklif reddedildi');
    assert.equal(teklifSonucu(undefined), null);
  });

  test('PRJ-08 siparişe bağlı projede firma değişmez; siparişsiz projede serbest', () => {
    assert.equal(siparisFirmasiReddi(3, 5, 5), null);
    assert.equal(siparisFirmasiReddi(3, 5, 7), FIRMA_SIPARISTEN);
    assert.equal(siparisFirmasiReddi(3, 5, null), FIRMA_SIPARISTEN);
    assert.equal(siparisFirmasiReddi(null, 5, 7), null);
  });

  test('PRJ-09 bütçe: görmeyenin girdisi yok sayılır, var olan kalır; para birimi varsayılanı TRY; tutarsız saklanmaz', () => {
    const mevcut = { butceTutari: '10.00', butceParaBirimi: 'EUR' };
    assert.deepEqual(butce(false, '99', 'USD', mevcut), mevcut);
    assert.deepEqual(butce(false, '99', 'USD', null), { butceTutari: null, butceParaBirimi: null });
    assert.deepEqual(butce(true, '99', null, mevcut), { butceTutari: '99', butceParaBirimi: 'TRY' });
    assert.deepEqual(butce(true, null, 'USD', mevcut), { butceTutari: null, butceParaBirimi: null });
    assert.deepEqual(butce(true, undefined, undefined, mevcut), mevcut, 'PRJ-16: gönderilmeyen bütçe var olanı korur');
    assert.deepEqual(butce(true, undefined, undefined, null), { butceTutari: null, butceParaBirimi: null });
  });

  test('arama kalıbı: boş arama süzmez; joker karakterler kaçırılır', () => {
    assert.equal(aramaKalibi(undefined), null);
    assert.equal(aramaKalibi('  '), null);
    assert.equal(aramaKalibi('a%b_c\\'), '%a\\%b\\_c\\\\%');
  });

  test('PRJ-11 statü: seçilen var ve etkin olmalı; elle yazı yalnız izinle; gövde ikisinden tam birini ister', () => {
    assert.deepEqual(statuReddi({ statuId: 3, metin: null }, null, true), { ileti: STATU_YOK, alan: 'statuId' });
    assert.deepEqual(statuReddi({ statuId: 3, metin: null }, { etkin: false }, true), { ileti: STATU_ETKIN_DEGIL, alan: 'statuId' });
    assert.equal(statuReddi({ statuId: 3, metin: null }, { etkin: true }, false), null);
    assert.deepEqual(statuReddi({ statuId: null, metin: 'Elle' }, null, false), { ileti: SERBEST_STATU_KAPALI, alan: 'metin' });
    assert.equal(statuReddi({ statuId: null, metin: 'Elle' }, null, true), null);
    assert.equal(statuYazGovdesi.safeParse({ statuId: 1, metin: 'İkisi' }).success, false);
    assert.equal(statuYazGovdesi.safeParse({ metin: '   ' }).success, false);
    assert.deepEqual(statuYazGovdesi.parse({ metin: ' Bekliyor ', not: ' ' }), { statuId: null, metin: 'Bekliyor', not: null });
  });

  test('PRJ-12 görev: bitti gerçekleşen bitiş ister ve ilerlemeyi 100 yapar; gerçekleşen tarihler sıralı; önceki zinciri döngüsüz', () => {
    const g = { durum: 'suruyor', ilerleme: 30, gercekBaslangic: null, gercekBitis: null };
    assert.deepEqual(gorevDurumuDuzelt(g), { ilerleme: 30 });
    assert.deepEqual(gorevDurumuDuzelt({ ...g, durum: 'bitti' }), { ileti: BITTI_GERCEK_BITIS, alan: 'gercekBitis' });
    assert.deepEqual(gorevDurumuDuzelt({ ...g, gercekBitis: '2026-11-03' }), { ileti: GERCEK_BASLANGIC_GEREKLI, alan: 'gercekBaslangic' });
    assert.deepEqual(gorevDurumuDuzelt({ ...g, gercekBaslangic: '2026-11-04', gercekBitis: '2026-11-03' }), { ileti: GERCEK_SIRASI, alan: 'gercekBitis' });
    assert.deepEqual(gorevDurumuDuzelt({ ...g, durum: 'bitti', gercekBaslangic: '2026-11-01', gercekBitis: '2026-11-03' }), { ilerleme: 100 });
    const zincir = new Map<number, number | null>([[2, 1], [3, 2], [1, null]]);
    assert.equal(oncekiDonguVarMi(1, 3, zincir), true);
    assert.equal(oncekiDonguVarMi(4, 3, zincir), false);
    assert.equal(oncekiDonguVarMi(1, null, zincir), false);
    assert.equal(oncekiDonguVarMi(9, 5, new Map([[5, 6], [6, 5]])), false);
  });

  test('PRJ-13 taban: aynı tarihe yenileme reddedilir', () => {
    assert.equal(tabanReddi('2026-11-01', '2026-11-01'), TABAN_AYNI);
    assert.equal(tabanReddi('2026-11-01', '2026-11-05'), null);
  });

  test('PRJ-14 ilerleme: iptal hariç, plan süresiyle ağırlıklı; görev yoksa null', () => {
    assert.equal(projeIlerlemesi([]), null);
    assert.equal(projeIlerlemesi([{ durum: 'iptal', ilerleme: 50, planBaslangic: '2026-11-01', planBitis: '2026-11-01' }]), null);
    assert.equal(projeIlerlemesi([
      { durum: 'bitti', ilerleme: 100, planBaslangic: '2026-11-01', planBitis: '2026-11-01' },
      { durum: 'suruyor', ilerleme: 20, planBaslangic: '2026-11-01', planBitis: '2026-11-03' },
    ]), 40);
  });

  test('PRJ-15 kapanmış projeye görev yazılmaz', () => {
    assert.equal(projeAcikReddi('aktif'), null);
    assert.equal(projeAcikReddi('tamamlandi'), PROJE_KAPALI);
    assert.equal(projeAcikReddi('iptal'), PROJE_KAPALI);
  });
});

test('PRJ-17 yeniden açma: yalnız kapanmıştan aktife geçişte gerekçe ister', () => {
  assert.equal(yenidenAcmaReddi('iptal', 'aktif', null), YENIDEN_ACMA_GEREKCESI);
  assert.equal(yenidenAcmaReddi('tamamlandi', 'aktif', null), YENIDEN_ACMA_GEREKCESI);
  assert.equal(yenidenAcmaReddi('tamamlandi', 'aktif', 'Ek parti'), null);
  assert.equal(yenidenAcmaReddi('aktif', 'aktif', null), null);
  assert.equal(yenidenAcmaReddi('aktif', 'iptal', null), null);
  assert.equal(yenidenAcmaReddi('iptal', 'tamamlandi', null), null);
  assert.equal(yenidenAcmaMi('iptal', 'aktif'), true);
  assert.equal(yenidenAcmaMi('aktif', 'aktif'), false);
});

test('PRJ-18 açılış bitişi: boş ya da termine eşit bağlı; başka tarih bağsız; başlangıç terminden sonraysa boş ve bağsız', () => {
  assert.deepEqual(acilisBitisi(null, null, '2026-11-15'), { bitis: '2026-11-15', bagli: true });
  assert.deepEqual(acilisBitisi('2026-11-15', '2026-11-01', '2026-11-15'), { bitis: '2026-11-15', bagli: true });
  assert.deepEqual(acilisBitisi('2026-11-20', null, '2026-11-15'), { bitis: '2026-11-20', bagli: false });
  assert.deepEqual(acilisBitisi(null, '2026-11-16', '2026-11-15'), { bitis: null, bagli: false });
  assert.deepEqual(acilisBitisi(null, '2026-11-16', null), { bitis: null, bagli: true }, 'terminsiz siparişte bitiş boş ve bağlıdır (4763)');
  assert.deepEqual(acilisBitisi('2026-11-20', null, null), { bitis: '2026-11-20', bagli: false });
});

test('PRJ-18 bağla: siparişsiz, kapanmış ve başlangıcı terminden sonra olan proje bağlanmaz', () => {
  const p = { siparisId: 5, durum: 'aktif', baslangic: null };
  assert.equal(bitisBaglaReddi(p, '2026-11-15'), null);
  assert.equal(bitisBaglaReddi({ ...p, siparisId: null }, null), SIPARISSIZ_BAGLANMAZ);
  assert.equal(bitisBaglaReddi(p, null), TERMINSIZ_BAGLANMAZ);
  assert.equal(bitisBaglaReddi({ ...p, durum: 'tamamlandi' }, '2026-11-15'), KAPALI_BAGLANMAZ);
  assert.equal(bitisBaglaReddi({ ...p, baslangic: '2026-11-16' }, '2026-11-15'), BASLANGIC_TERMINDEN_SONRA);
  assert.equal(bitisBaglaReddi({ ...p, baslangic: '2026-11-15' }, '2026-11-15'), null);
});

// 3611: hedef iş emirleri tek yerde hesaplanır; iş emri maddesi emir başına tek görev, iş emirleri adım olur.
describe('hedefYerleri (3611)', () => {
  const emir = (n: number) => ({ emirNo: 'ORN-E-1', isEmirleri: Array.from({ length: n }, (_, i) => ({ id: 100 + i, opNo: (i + 1) * 10 })) });
  test('iş emri maddesi: tek görev ve iş emri başına adım; emir düzeyi ve iş emrisiz emir: tek görev, adımsız', () => {
    assert.deepEqual(hedefYerleri(emir(2), true, false), [{ isEmriId: null, ek: 'ORN-E-1', adimlar: [{ isEmriId: 100, ad: 'ORN-E-1 / 10' }, { isEmriId: 101, ad: 'ORN-E-1 / 20' }] }]);
    assert.deepEqual(hedefYerleri(emir(2), false, false), [{ isEmriId: null, ek: 'ORN-E-1', adimlar: [] }]);
    assert.deepEqual(hedefYerleri(emir(0), true, false), [{ isEmriId: null, ek: 'ORN-E-1', adimlar: [] }]);
  });
  test('kalemin kendi adımı varsa ya da iş emri adım sınırını aşarsa eski biçim: iş emri başına görev', () => {
    const y = hedefYerleri(emir(2), true, true);
    assert.deepEqual(y.map((x) => [x.isEmriId, x.adimlar.length]), [[100, 0], [101, 0]]);
    assert.equal(hedefYerleri(emir(ADIM_EN_COK), true, false).length, 1);
    assert.equal(hedefYerleri(emir(ADIM_EN_COK + 1), true, false).length, ADIM_EN_COK + 1);
  });
  // 3611-1: kalemin emir türü ve operasyon süzgeci; boş liste hepsi demektir.
  test('süzgeç: emir türü uymazsa yer yok; operasyon süzgeci iş emirlerini daraltır, hiçbiri uymazsa yer yok', () => {
    const e = { emirNo: 'ORN-E-1', emirTuru: 'seri', isEmirleri: [{ id: 1, opNo: 10, operasyonTipiId: 7 }, { id: 2, opNo: 20, operasyonTipiId: 8 }, { id: 3, opNo: 30, operasyonTipiId: 7 }] };
    assert.equal(hedefYerleri(e, true, false, { emirTurleri: [], operasyonTipleri: [] })[0]?.adimlar.length, 3);
    assert.deepEqual(hedefYerleri(e, true, false, { emirTurleri: ['fai', 'numune'] }), []);
    assert.equal(hedefYerleri(e, false, false, { emirTurleri: ['seri'] }).length, 1);
    assert.deepEqual(hedefYerleri(e, true, false, { operasyonTipleri: [7] })[0]?.adimlar.map((x) => x.isEmriId), [1, 3]);
    assert.deepEqual(hedefYerleri(e, true, true, { operasyonTipleri: [8] }).map((x) => x.isEmriId), [2]);
    assert.deepEqual(hedefYerleri(e, true, false, { operasyonTipleri: [99] }), []);
    // Emir düzeyindeki maddede operasyon süzgeci işlemez; iş emri tipi bilinmiyorsa süzgeç o iş emrini almaz.
    assert.equal(hedefYerleri(e, false, false, { operasyonTipleri: [99] }).length, 1);
    assert.deepEqual(hedefYerleri({ emirNo: 'X', isEmirleri: [{ id: 5, opNo: 10 }] }, true, false, { operasyonTipleri: [7] }), []);
  });
});

describe('APQP kapı kuralları (3845 dilim 3, saf)', () => {
  const g = (karar: 'gec' | 'sartli' | 'dur', aciklama: string | null = null, sartSayisi = 0) => ({ karar, aciklama, sartSayisi });

  test('PRJ-31 geçilen faz: ardışık geç ya da şartlı; dur ve boşluk zinciri keser', () => {
    assert.equal(gecilenFaz([]), 0);
    assert.equal(gecilenFaz([{ faz: 1, karar: 'gec' }, { faz: 2, karar: 'sartli' }]), 2);
    assert.equal(gecilenFaz([{ faz: 1, karar: 'gec' }, { faz: 2, karar: 'dur' }]), 1);
    assert.equal(gecilenFaz([{ faz: 2, karar: 'gec' }]), 0);
  });

  test('PRJ-31, PRJ-32 kapı kararı: sıra, tek karar, şartlı ve dur gerekçesi, geçişte şart yok, durmuş APQP', () => {
    const bir = [{ faz: 1, karar: 'gec' as const }];
    assert.equal(kapiKarariReddi(false, [], 1, g('gec')), null);
    assert.equal(kapiKarariReddi(false, [], 2, g('gec')), ONCEKI_KAPI_GECILMEDI);
    assert.equal(kapiKarariReddi(false, bir, 1, g('gec')), KAPI_VERILMIS);
    assert.equal(kapiKarariReddi(true, bir, 2, g('gec')), APQP_DURDU);
    assert.equal(kapiKarariReddi(false, bir, 2, g('sartli', null, 1)), SARTLI_ACIKLAMA);
    assert.equal(kapiKarariReddi(false, bir, 2, g('sartli', 'ORN- açık', 0)), SARTLI_SART);
    assert.equal(kapiKarariReddi(false, bir, 2, g('sartli', 'ORN- açık', 1)), null);
    assert.equal(kapiKarariReddi(false, bir, 2, g('dur')), DUR_ACIKLAMA);
    assert.equal(kapiKarariReddi(false, bir, 2, g('dur', 'ORN- dur')), null);
    assert.equal(kapiKarariReddi(false, bir, 2, g('gec', null, 1)), GECISTE_SART_YOK);
  });

  test('PRJ-33 yeniden açma: geçerli kararı olan son faz açılır; sonraki faz kararı varken önceki açılmaz', () => {
    const iki = [{ faz: 1, karar: 'gec' as const }, { faz: 2, karar: 'dur' as const }];
    assert.equal(kapiYenidenAcmaReddi(iki, 2), null);
    assert.equal(kapiYenidenAcmaReddi(iki, 1), SONRAKI_KAPI_GECERLI);
    assert.equal(kapiYenidenAcmaReddi(iki, 3), KAPI_KARARI_YOK);
  });
});

describe('APQP teslimatları (3845 dilim 2, saf)', () => {
  const parca = (d: Partial<Record<string, HalkaDurumu>>): ParcaHalkasi[] =>
    (['cizim', 'rota', 'nc', 'takim', 'baglama', 'kurulum', 'kontrol', 'ilk-parca'] as const)
      .map((anahtar) => ({ anahtar, durum: d[anahtar] ?? 'tamam', ozet: null, yol: '/proses' }));
  const bul = (l: ReturnType<typeof teslimatlar>, a: string) => l.find((t) => t.anahtar === a);

  test('PRJ-35 halka parçalar üstünden toplanır; okuma yoksa bilinmez; kaynak-yok elle işaretlemeye düşer', () => {
    const g = { siparisli: true, psw: null, elle: new Map<number, 'bekliyor' | 'tamam' | 'gerekmez'>() };
    assert.equal(bul(teslimatlar({ ...g, parcaHalkalari: null }), 'ppap-5')?.durum, null);
    assert.equal(bul(teslimatlar({ ...g, parcaHalkalari: [] }), 'ppap-5')?.durum, null);
    assert.equal(bul(teslimatlar({ ...g, parcaHalkalari: [parca({}), parca({ rota: 'eksik' })] }), 'ppap-5')?.durum, 'eksik');
    assert.equal(bul(teslimatlar({ ...g, parcaHalkalari: [parca({ rota: 'yok' }), parca({ rota: 'eksik' })] }), 'ppap-5')?.durum, 'bekliyor');
    assert.equal(bul(teslimatlar({ ...g, parcaHalkalari: [parca({ rota: 'gerekmez' })] }), 'ppap-5')?.durum, 'gerekmez');
    const kaynaksiz = bul(teslimatlar({ ...g, parcaHalkalari: [parca({ baglama: 'kaynak-yok' })], elle: new Map([[16, 'tamam']]) }), 'ppap-16');
    assert.deepEqual([kaynaksiz?.kaynak, kaynaksiz?.durum], ['elle', 'tamam']);
  });

  test('PRJ-35 elle tamam kaynağı ezmez, gerekmez ezer; PSW ve sipariş kaynaktan', () => {
    const elle = new Map<number, 'bekliyor' | 'tamam' | 'gerekmez'>([[5, 'tamam'], [7, 'gerekmez']]);
    const l = teslimatlar({ siparisli: false, psw: 'sartli', parcaHalkalari: [parca({ rota: 'eksik', kontrol: 'eksik' })], elle });
    assert.equal(bul(l, 'ppap-5')?.durum, 'eksik');
    assert.equal(bul(l, 'ppap-7')?.durum, 'gerekmez');
    assert.equal(bul(l, 'ppap-18')?.durum, 'eksik');
    assert.equal(bul(l, 'siparis')?.durum, 'bekliyor');
    assert.equal(bul(teslimatlar({ siparisli: true, psw: 'onaylandi', parcaHalkalari: [], elle }), 'ppap-18')?.durum, 'tamam');
  });

  test('PRJ-36 açık teslimat: tamam ve gerekmez dışındakiler, bilinmeyen dahil; faz 5 boş', () => {
    const l = teslimatlar({ siparisli: true, psw: null, parcaHalkalari: [parca({})], elle: new Map([[2, 'tamam'], [3, 'gerekmez'], [4, 'bekliyor']]) });
    assert.deepEqual(acikTeslimatlar(l, 2).map((t) => t.anahtar), ['ppap-4', 'ppap-17']);
    assert.deepEqual(acikTeslimatlar(l, 1), []);
    assert.deepEqual(acikTeslimatlar(l, 5), []);
  });
});

describe('APQP kapı şartı kuralları (4025, saf)', () => {
  test('şartı sorumlusu ya da kapı yetkilisi kapatır; başkası kapatamaz', () => {
    assert.equal(sartYetkilisiMi(5, 5, false), true);
    assert.equal(sartYetkilisiMi(6, 5, true), true);
    assert.equal(sartYetkilisiMi(6, 5, false), false);
  });
  test('kapalı şart yeniden kapanmaz, açık şart geri açılmaz', () => {
    assert.equal(sartDurumReddi('acik', 'kapat'), null);
    assert.equal(sartDurumReddi('tamam', 'kapat'), SART_KAPALI);
    assert.equal(sartDurumReddi('tamam', 'geri-ac'), null);
    assert.equal(sartDurumReddi('acik', 'geri-ac'), SART_ACIK);
  });
  test('önceki geçerli kapıların açık şartları; yeniden açılmış kapı, sonraki kapı ve dur kararı sayılmaz', () => {
    const s = (durum: 'acik' | 'tamam', n: number) => ({ durum, n });
    const kapilar = [
      { faz: 1, gecerli: true, sartlar: [s('acik', 1), s('tamam', 2)] },
      { faz: 2, gecerli: false, sartlar: [s('acik', 3)] },
      { faz: 2, gecerli: true, sartlar: [s('acik', 4)] },
      { faz: 3, gecerli: true, sartlar: [s('acik', 5)] },
    ];
    assert.deepEqual(oncekiAcikSartlar(kapilar, 3, 'gec').map((x) => x.n), [1, 4]);
    assert.deepEqual(oncekiAcikSartlar(kapilar, 3, 'sartli').map((x) => x.n), [1, 4]);
    assert.deepEqual(oncekiAcikSartlar(kapilar, 3, 'dur'), []);
    assert.deepEqual(oncekiAcikSartlar(kapilar, 1, 'gec'), []);
  });
});

describe('4141 a şablonda rol ve rolden kişi', () => {
  test('kişi varsa görev kişiye, rol üstlenilen rol; kişi yoksa rol havuzu; kontrol kişisi varsa kontrol rolü yazılmaz', () => {
    assert.deepEqual(gorevAtamasiCoz({ yapanKisiId: 7, yapanRolId: 3, kontrolKisiId: 8, kontrolRolId: 4 }),
      { sorumluKisiId: 7, yapanRolId: null, ustlenilenRolId: 3, kontrolKisiId: 8, kontrolRolId: null });
    assert.deepEqual(gorevAtamasiCoz({ yapanKisiId: null, yapanRolId: 3, kontrolKisiId: null, kontrolRolId: 4 }),
      { sorumluKisiId: null, yapanRolId: 3, ustlenilenRolId: null, kontrolKisiId: null, kontrolRolId: 4 });
    assert.deepEqual(gorevAtamasiCoz({ yapanKisiId: 7, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null }),
      { sorumluKisiId: 7, yapanRolId: null, ustlenilenRolId: null, kontrolKisiId: null, kontrolRolId: null });
  });
  test('rol ve kişi birlikteyse kişi rolde olmalı; biri boşsa denetlenmez', () => {
    assert.equal(rolKisiReddi(7, 3, new Set([7])), null);
    assert.equal(rolKisiReddi(9, 3, new Set([7])), ROLDE_DEGIL);
    assert.equal(rolKisiReddi(9, null, new Set()), null);
    assert.equal(rolKisiReddi(null, 3, new Set()), null);
  });
});

describe('4141-2 kabul süresi', () => {
  test('son gün yalnız rol ve kişi birlikteyken ve süre verilmişse hesaplanır; ay sonunu geçer', () => {
    assert.equal(kabulSonu({ yapanKisiId: 7, yapanRolId: 3 }, 3, '2026-12-02'), '2026-12-05');
    assert.equal(kabulSonu({ yapanKisiId: 7, yapanRolId: 3 }, 30, '2026-12-15'), '2027-01-14');
    assert.equal(kabulSonu({ yapanKisiId: 7, yapanRolId: null }, 3, '2026-12-02'), null, 'rolsüz kişide düşeceği havuz yok');
    assert.equal(kabulSonu({ yapanKisiId: null, yapanRolId: 3 }, 3, '2026-12-02'), null, 'rol havuzundaki görevde süre yok');
    assert.equal(kabulSonu({ yapanKisiId: 7, yapanRolId: 3 }, null, '2026-12-02'), null, 'boş süre: süre yok');
  });

  test('4205 D1 ekipReddi: aynı alanda aynı kişi bir kez, en çok bir lider, yeni üye etkin; ekipte kalan pasif üye geçer', () => {
    const etkin = new Set([1, 2]);
    assert.equal(ekipReddi([], new Set(), etkin), null);
    assert.equal(ekipReddi([{ alan: 'kalite', kisiId: 1, lider: true }, { alan: 'uretim', kisiId: 1, lider: false }], new Set(), etkin), null);
    assert.equal(ekipReddi([{ alan: 'kalite', kisiId: 1, lider: false }, { alan: 'kalite', kisiId: 1, lider: false }], new Set(), etkin), EKIP_TEKRAR);
    assert.equal(ekipReddi([{ alan: 'kalite', kisiId: 1, lider: true }, { alan: 'uretim', kisiId: 2, lider: true }], new Set(), etkin), EKIP_TEK_LIDER);
    assert.equal(ekipReddi([{ alan: 'kalite', kisiId: 9, lider: false }], new Set(), etkin), EKIP_KISI_ETKIN_DEGIL);
    assert.equal(ekipReddi([{ alan: 'kalite', kisiId: 9, lider: false }], new Set([9]), etkin), null);
  });

  test('4205 D3 APQP görevi: belge no yazılmadan bitmez; satırı yalnız bitmiş, onaylı (kontrol varsa) ve belgeli görev kapatır', () => {
    assert.equal(apqpBelgeReddi({ apqp_teslimat: 'ppap-6', kanit_no: null }), APQP_BELGE_GEREKLI);
    assert.equal(apqpBelgeReddi({ apqp_teslimat: 'ppap-6', kanit_no: 'ORN-1' }), null);
    assert.equal(apqpBelgeReddi({ apqp_teslimat: null, kanit_no: null }), null, 'bağsız görev');
    const g = { durum: 'bitti', onaylandi: false, kontrolVar: false, belgeVar: true };
    assert.equal(satirGoreviBitti(g), true);
    assert.equal(satirGoreviBitti({ ...g, belgeVar: false }), false);
    assert.equal(satirGoreviBitti({ ...g, kontrolVar: true }), false, 'onay bekliyor');
    assert.equal(satirGoreviBitti({ ...g, kontrolVar: true, onaylandi: true }), true);
    assert.equal(satirGoreviBitti({ ...g, durum: 'kontrolde' }), false);
  });
});

test('4763: en geç termin terminsiz siparişi atlar; hepsi terminsizse yoktur', () => {
  assert.equal(enGecTermin(['2026-11-15', null, '2026-12-01', '2026-11-20']), '2026-12-01');
  assert.equal(enGecTermin([null, '2026-11-15']), '2026-11-15');
  assert.equal(enGecTermin(['2026-11-15', null]), '2026-11-15');
  assert.equal(enGecTermin([null, null]), null);
  assert.equal(enGecTermin([]), null);
});

test('TOP-29 (4974): kontrol edeni olan ya da projeye bağlı görev toplantıdan açılmaz', () => {
  const g = { projeId: null, kontrolKisiId: null, kontrolRolId: null };
  assert.deepEqual([g, { ...g, projeId: 1 }, { ...g, kontrolKisiId: 2 }, { ...g, kontrolRolId: 3 }].map(toplantidanAcilirMi), [true, false, false, false]);
});

test('PRJ-59 (4974): tamamlanma yalnız açık görev varken gerekçe ister; iptal ve yeniden açma istemez', () => {
  assert.deepEqual([tamamlaniyorMu('aktif', 'tamamlandi'), tamamlaniyorMu('iptal', 'tamamlandi'), tamamlaniyorMu('tamamlandi', 'tamamlandi'), tamamlaniyorMu('aktif', 'iptal')], [true, true, false, false]);
  assert.equal(acikGorevReddi(0, null, 3), null);
  assert.match(acikGorevReddi(6, null, 3) ?? '', /6 açık görev/);
  assert.match(acikGorevReddi(6, 'ab', 3) ?? '', /en az 3/);
  assert.equal(acikGorevReddi(6, 'abc', 3), null);
});

test('PRJ-58 (4974): yapan ile kontrol eden aynıysa yalnız başka bir yedek (kişi ya da rol) görevi kapatabilir', () => {
  const g = { sorumluKisiId: 1, kontrolKisiId: 1, yedekKontrolKisiId: null, yedekKontrolRolId: null };
  assert.deepEqual([g, { ...g, yedekKontrolKisiId: 1 }, { ...g, yedekKontrolKisiId: 2 }, { ...g, yedekKontrolRolId: 3 }, { ...g, kontrolKisiId: 2 }, { ...g, sorumluKisiId: null, kontrolKisiId: null }].map(kendiKontroluMu),
    [true, true, false, false, false, false]);
});
