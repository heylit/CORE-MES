import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kapatilabilirMi, sinifGerekcesiGerekir, geriCekilebilirMi } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { KARAR_KODLARI, type KararHedefi } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import {
  asilanKosullar, kararinEmreEtkisi, benimGorevimMi, cevrimIsGunu, emirAdimiUygunMu, emirGorevleri, emirHatti, emirIlerler, emirKarariOner, etkiAnaliziKur, faiGereksinimi, gorevSuresi, ilkParcaTuru, isGunuFarki,
  ecnBolumOnerisi, ecnTeyitHatasi, gerekceyleKapanirMi, izinliKodlar, kapanisKarari, kapanisKosullari, kararBolumleri, kararIslemi, kendiTalebiMi, musteriOnayiIstenirMi, seriUyumu, siparisKarariOner, stokKarariOner, talepAdimiUygunMu, uygunsuzlukEtkisi,
  talepGerekmezMi, talepGorevi, talepHatti, topluUygulanirMi, yayinaGonderimEksigi, yeniParcaNoGerekirMi, eskiRevizyonuBul, etkiOzeti, yayiniIzlenirMi, ogeEksigi, yeniKonfigurasyon, rotaOgesiEksigi, kurulDurumu, kurulGorevleri, kurulHakki, kurulImzaEngeli, kurulSonucu,
} from './kurallar.ts';
import type { EtkilenenEmir, EtkiVerisi, KalemTaslagi, Konfigurasyon, KurulImzasi, KurulKisisi } from './kurallar.ts';

const emir = (ek: Partial<EtkilenenEmir> = {}): EtkilenenEmir => ({
  durum: 'planli', basladi: false, donmus: false, seriAraligi: null, sonUrunu: false, baslangic: '2026-11-10', terminKayar: false, ...ek,
});

// Seri ve üretim kanıtı tamam sayılır; ikisinin kuralı kapanis-kurallari.test.ts'te.
const TAMAM = { durum: 'tamam', ayrinti: null } as const;
const kosullar = (g: Omit<Parameters<typeof kapanisKosullari>[0], 'uyumsuzSeri' | 'yeniRevizyonlaUretim'>) =>
  kapanisKosullari({ ...g, uyumsuzSeri: TAMAM, yeniRevizyonlaUretim: TAMAM });

describe('degisiklik-yonetimi kuralları', () => {
  test('DY-1: yalnız süre ya da tezgah tercihi değişiyorsa talep gerekmez; çizim ya da proses değişiyorsa gerekir', () => {
    assert.equal(talepGerekmezMi({ cizim: 'hayir', fff: null, proses: 'hayir', sure: 'evet' }), true);
    assert.equal(talepGerekmezMi({ cizim: 'hayir', fff: null, proses: 'hayir', sure: 'hayir' }), false);
    assert.equal(talepGerekmezMi({ cizim: 'evet', fff: 'evet', proses: null, sure: 'evet' }), false);
    assert.equal(talepGerekmezMi({ cizim: null, fff: null, proses: null, sure: null }), false);
  });

  test('DY-1: önerilen sınıftan farklı seçim gerekçe ister; eksik cevapta ve planlamada istemez', () => {
    const d1 = { cizim: 'evet', fff: 'evet', proses: null, sure: null } as const;
    assert.equal(sinifGerekcesiGerekir(d1, 'D1'), false);
    assert.equal(sinifGerekcesiGerekir(d1, 'P2'), true);
    assert.equal(sinifGerekcesiGerekir({ cizim: 'evet', fff: null, proses: null, sure: null }, 'P2'), false);
    assert.equal(sinifGerekcesiGerekir({ cizim: 'hayir', fff: null, proses: 'hayir', sure: 'evet' }, 'P2'), false);
  });

  test('DY-2: adım yalnız sıradaki durumda; ilk parça kararla birlikte ya da uygulamada onaylanır', () => {
    assert.equal(talepAdimiUygunMu('siniflandir', 'gonderildi'), true);
    assert.equal(talepAdimiUygunMu('siniflandir', 'analizde'), false);
    assert.equal(talepAdimiUygunMu('emirAc', 'onaylandi'), true);
    assert.equal(talepAdimiUygunMu('emirAc', 'reddedildi'), false);
    assert.equal(emirAdimiUygunMu('faiOnayla', 'karar'), true);
    assert.equal(emirAdimiUygunMu('faiOnayla', 'uygulamada'), true);
    assert.equal(emirAdimiUygunMu('faiOnayla', 'dogrulama'), false);
    assert.equal(emirAdimiUygunMu('kapat', 'uygulamada'), false);
    assert.equal(emirAdimiUygunMu('kapat', 'dogrulama'), true);
  });

  test('DY-3: talebi açan kendi talebine CCB veremez, başkası verir', () => {
    assert.equal(kendiTalebiMi(7, 7), true);
    assert.equal(kendiTalebiMi(7, 8), false);
  });

  test('DY-4 ve DY-5: ilk parça şartı ve müşteri onayı sınıftan; müşteri bilgisi yoksa D1 onay ister', () => {
    assert.deepEqual(['D1', 'D2', 'P1', 'P2'].map((s) => faiGereksinimi(s as 'D1')), ['tam_ve_kismi', 'gerekmez', 'kismi', 'gerekmez']);
    assert.equal(musteriOnayiIstenirMi('D1', null), true);
    assert.equal(musteriOnayiIstenirMi('D1', false), false);
    assert.equal(musteriOnayiIstenirMi('D2', true), false);
  });

  test('DY-34: etki analizi emirleri, stoğu ve yoldaki malzemeyi önerisiyle yazar; kaynağı olmayan bölüm null kalır; müşteri onayı yalnız D1\'de açık kalır', () => {
    const malzeme = { malzemeId: 1, kod: 'ORN-1', ad: 'Deneme' };
    const satir = (id: number, e: EtkilenenEmir) => ({ uretimEmriId: id, emirNo: `ORN-UE-${id}`, malzeme, revizyon: 'A', adet: 10, emir: e });
    const veri: EtkiVerisi = {
      emirler: [satir(1, emir()), satir(2, emir({ durum: 'uretimde', basladi: true }))],
      stok: [{ malzeme, revizyon: 'A', miktar: '5', lotNo: 'ORN-L1' }],
      siparisler: [{ siparisNo: 'ORN-SA-1', malzeme, kalanMiktar: '3', birim: 'adet', beklenenTeslim: null }],
      ncProgramlari: null,
    };
    const deger = { maliyetEtkisi: 'var', teslimatEtkisi: 'yok', etkiNotu: 'Deneme' } as const;
    const [d1, p2] = (['D1', 'P2'] as const).map((s) => etkiAnaliziKur(s, '2026-10-28T10:00:00+03:00', veri, deger));
    assert.deepEqual(d1!.emirler?.map((e) => [e.emirNo, e.adet, e.durum, e.onerilenKod, e.mod]),
      [['ORN-UE-1', 10, 'Taslak', 'yeniden_olustur', 'otomatik'], ['ORN-UE-2', 10, 'Üretimde', 'beklet', 'mrb']]);
    // Uygunsuzluk kararına gidenler: başlamış emir, eski stok ve yoldaki satır; P2'de hiçbiri.
    assert.deepEqual([d1!.mrbAdayi, p2!.mrbAdayi, d1!.musteriOnayiGerekir, p2!.musteriOnayiGerekir, d1!.fai, p2!.fai], [3, 0, null, false, 'tam_ve_kismi', 'gerekmez']);
    assert.deepEqual([d1!.ustParcalar, d1!.sahada, d1!.stoktakiSeri, d1!.ncProgramlari], [null, null, null, null]);
    assert.deepEqual([d1!.stok, d1!.siparisler, d1!.maliyetEtkisi, d1!.teslimatEtkisi, d1!.etkiNotu], [[{ ...veri.stok[0], yer: null }], veri.siparisler, 'var', 'yok', 'Deneme']);
    assert.equal(etkiOzeti(d1!), 'Etki analizi: 2 açık üretim emri, 1 stok kaydı, 1 açık satın alma satırı. Maliyet etkisi var, teslimat etkisi yok.');
  });

  test('DY-35: çizimi ayrıca yayınlama adımı yayından kapanışa kadar izlenir', () => {
    assert.deepEqual((['revizyon_hazirlaniyor', 'yayina_hazir', 'karar', 'uygulamada', 'dogrulama', 'kapandi'] as const).map(yayiniIzlenirMi), [false, false, true, true, true, false]);
  });

  test('DY-6: değiştirilebilirlik iki yönde evet değilse yeni parça numarası; proseste hiç gerekmez; eksik cevapta bilinmez', () => {
    assert.equal(yeniParcaNoGerekirMi('D1', 'evet', 'evet'), false);
    assert.equal(yeniParcaNoGerekirMi('D1', 'hayir', 'evet'), true);
    assert.equal(yeniParcaNoGerekirMi('D2', 'evet', 'hayir'), true);
    assert.equal(yeniParcaNoGerekirMi('D1', 'evet', null), null);
    assert.equal(yeniParcaNoGerekirMi('P1', null, null), false);
  });

  test('DY-7: yayına gönderimde özet, değiştirilebilirlik ve gereken yeni parça numarası aranır', () => {
    const k = (ek: Partial<KalemTaslagi>): KalemTaslagi => ({ malzemeAdi: 'A', eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', yeniParcaNo: null, ozet: 'x', ...ek });
    assert.equal(yayinaGonderimEksigi('D1', [k({})]), null);
    assert.match(yayinaGonderimEksigi('D1', [k({ ozet: ' ' })]) ?? '', /özetini/);
    assert.match(yayinaGonderimEksigi('D2', [k({ yeniEskiyeUyar: null })]) ?? '', /değiştirilebilirlik/);
    assert.match(yayinaGonderimEksigi('D1', [k({ eskiYeniyeUyar: 'hayir' })]) ?? '', /yeni parça numarası/);
    assert.equal(yayinaGonderimEksigi('D1', [k({ eskiYeniyeUyar: 'hayir', yeniParcaNo: 'YENI-1' })]), null);
    assert.equal(yayinaGonderimEksigi('P2', [k({ eskiYeniyeUyar: null, yeniEskiyeUyar: null })]), null);
    assert.match(yayinaGonderimEksigi('P1', []) ?? '', /parça yok/);
  });

  test('DY-8: ilk parça D1 yeni numarada tam, revizyonda kısmi; P1 kısmi; D2 ve P2 yok', () => {
    assert.equal(ilkParcaTuru('D1', 'YENI-1'), 'tam');
    assert.equal(ilkParcaTuru('D1', null), 'kismi');
    assert.equal(ilkParcaTuru('P1', null), 'kismi');
    assert.equal(ilkParcaTuru('D2', null), null);
    assert.equal(ilkParcaTuru('P2', null), null);
  });

  test('DY-9: emir karar önerisi seri sınırı, tarih, bitmiş, fason, başlamış ve donmuş bölgeye göre', () => {
    const seri = { tur: 'seri' as const, sonUrunMalzemeId: 1, ilkSeri: 100 };
    assert.deepEqual(
      [emirKarariOner('D2', seri, emir({ seriAraligi: [10, 20], sonUrunu: true })).kod, emirKarariOner('D1', seri, emir({ seriAraligi: [10, 20], sonUrunu: true })).mod],
      ['eskiyle_tamamla', 'onayli'],
    );
    assert.equal(emirKarariOner('D2', seri, emir({ seriAraligi: [10, 20], sonUrunu: true, durum: 'tamamlandi' })).kod, 'islem_yok');
    assert.deepEqual(emirKarariOner('D2', seri, emir({ seriAraligi: [90, 110], sonUrunu: true })), {
      kod: 'beklet', mod: 'mrb', gerekce: 'Seri aralığı geçerlilik sınırını kesiyor; emir bölünmeli.',
    });
    assert.equal(emirKarariOner('D2', { tur: 'tarih', tarih: '2026-12-01' }, emir()).kod, 'eskiyle_tamamla');
    // Başlangıcı olmayan emir tarih geçerliliğinde otomatik uygulanmaz; başlamışsa başlangıç aranmaz.
    assert.deepEqual(
      [emirKarariOner('P2', { tur: 'tarih', tarih: '2026-12-01' }, emir({ baslangic: null })).kod, emirKarariOner('P2', { tur: 'tarih', tarih: '2026-12-01' }, emir({ baslangic: null })).mod],
      ['yeniden_olustur', 'onayli'],
    );
    assert.equal(emirKarariOner('D1', { tur: 'tarih', tarih: '2026-12-01' }, emir({ baslangic: null, basladi: true })).kod, 'beklet');
    assert.deepEqual([emirKarariOner('D1', null, emir({ durum: 'tamamlandi' })).kod, emirKarariOner('D1', null, emir({ durum: 'tamamlandi' })).mod], ['rework', 'mrb']);
    assert.equal(emirKarariOner('P2', null, emir({ durum: 'tamamlandi' })).mod, 'otomatik');
    assert.equal(emirKarariOner('P1', null, emir({ durum: 'fasonda' })).kod, 'beklet');
    assert.equal(emirKarariOner('D2', null, emir({ durum: 'fasonda' })).kod, 'eskiyle_tamamla');
    assert.equal(emirKarariOner('D1', null, emir({ basladi: true })).kod, 'beklet');
    assert.equal(emirKarariOner('D2', null, emir({ basladi: true })).kod, 'eskiyle_tamamla');
    assert.deepEqual([emirKarariOner('P1', null, emir({ basladi: true })).kod, emirKarariOner('P1', null, emir({ basladi: true })).mod], ['kalanlari_gecir', 'mrb']);
    assert.equal(emirKarariOner('P2', null, emir({ basladi: true })).mod, 'onayli');
    assert.equal(emirKarariOner('D1', null, emir({ donmus: true })).mod, 'mrb');
    assert.equal(emirKarariOner('P2', null, emir({ donmus: true })).kod, 'eskiyle_tamamla');
    assert.equal(emirKarariOner('P1', null, emir({ durum: 'serbest' })).mod, 'onayli');
    assert.equal(emirKarariOner('P2', null, emir()).mod, 'otomatik');
    assert.equal(emirKarariOner('P2', null, emir({ terminKayar: true })).mod, 'onayli');
    assert.equal(emirKarariOner('P2', null, emir({ terminKayar: null })).mod, 'onayli');
  });

  test('DY-10: stok önerisi D1 eski yedek (MRB), öteki sınıflarda işlem yok (otomatik)', () => {
    assert.deepEqual([stokKarariOner('D1').kod, stokKarariOner('D1').mod], ['eski_yedek', 'mrb']);
    assert.deepEqual([stokKarariOner('P1').kod, stokKarariOner('P1').mod], ['islem_yok', 'otomatik']);
  });

  test('DY-25: sipariş satırı önerisi ve izinli kodları (1647)', () => {
    assert.deepEqual([siparisKarariOner('D1').kod, siparisKarariOner('D1').mod], ['beklet', 'mrb']);
    assert.deepEqual([siparisKarariOner('D2').kod, siparisKarariOner('D2').mod], ['islem_yok', 'otomatik']);
    assert.deepEqual([siparisKarariOner('P1').kod, siparisKarariOner('P1').mod], ['islem_yok', 'otomatik']);
    assert.deepEqual(izinliKodlar('siparis_satiri', null, false), ['beklet', 'islem_yok', 'eski_yedek']);
  });

  test('DY-11: izinli kodlar hedefe ve emrin durumuna göre', () => {
    assert.deepEqual(izinliKodlar('partisiz_stok', null, false), ['eski_yedek', 'islem_yok', 'hurda', 'rework']);
    // Bekletme lotu ayırır; lotu olmayan stokta ayrılacak lot yoktur.
    assert.deepEqual(izinliKodlar('stok', null, false), ['eski_yedek', 'islem_yok', 'hurda', 'rework', 'beklet']);
    assert.ok(!izinliKodlar('emir', emir({ durum: 'tamamlandi' }), false).includes('yeniden_olustur'));
    assert.ok(izinliKodlar('emir', emir(), false).includes('yeniden_olustur'));
    assert.ok(!izinliKodlar('emir', emir({ basladi: true }), false).includes('yeniden_olustur'));
    assert.ok(izinliKodlar('emir', emir({ basladi: true }), false).includes('kalanlari_gecir'));
    assert.ok(!izinliKodlar('emir', emir({ basladi: true }), true).includes('kalanlari_gecir'));
  });

  test('DY-46: hangi stok kararı uygunsuzluk açar, hangisi açık kayda yalnız not düşer', () => {
    const etkiler = (hedef: KararHedefi) => Object.fromEntries(KARAR_KODLARI.map((k) => [k, uygunsuzlukEtkisi(hedef, k)]).filter(([, e]) => e !== null));
    const stok = etkiler('stok');
    assert.deepEqual(izinliKodlar('stok', null, false).map((k) => [k, stok[k]]), [['eski_yedek', 'not'], ['islem_yok', 'not'], ['hurda', 'ayirir'], ['rework', 'ayirir'], ['beklet', 'ayirir']]);
    assert.deepEqual([etkiler('partisiz_stok'), etkiler('emir'), etkiler('siparis_satiri')], [{ hurda: 'ayirir', rework: 'ayirir' }, {}, {}]);
    // Lota karar yalnız D1'de sorulur; öteki sınıflarda "İşlem yok" kendiliğinden yazılır.
    assert.deepEqual((['D1', 'D2', 'P1', 'P2'] as const).map((s) => stokKarariOner(s).mod), ['mrb', 'otomatik', 'otomatik', 'otomatik']);
  });

  test('DY-12: hurda, rework, sapma, yedek ve MRB modu mrb-karar ister; öteki karar-ver', () => {
    assert.equal(kararIslemi('onayli', 'hurda'), 'degisiklik-yonetimi.mrb-karar');
    assert.equal(kararIslemi('otomatik', 'eskiyle_tamamla_sapma'), 'degisiklik-yonetimi.mrb-karar');
    assert.equal(kararIslemi('mrb', 'yeniden_olustur'), 'degisiklik-yonetimi.mrb-karar');
    assert.equal(kararIslemi('onayli', 'eskiyle_tamamla'), 'degisiklik-yonetimi.karar-ver');
    assert.equal(kararIslemi('onayli', 'beklet'), 'degisiklik-yonetimi.karar-ver');
  });

  test('DY-13: toplu onay MRB, bekletme, izinsiz ve verilmiş öneriyi atlar', () => {
    const k = { mod: 'onayli' as const, onerilenKod: 'eskiyle_tamamla' as const, izinliKodlar: ['eskiyle_tamamla' as const], verilenKod: null };
    assert.equal(topluUygulanirMi(k), true);
    assert.equal(topluUygulanirMi({ ...k, mod: 'mrb' }), false);
    assert.equal(topluUygulanirMi({ ...k, onerilenKod: 'beklet', izinliKodlar: ['beklet'] }), false);
    assert.equal(topluUygulanirMi({ ...k, onerilenKod: 'rework', izinliKodlar: ['rework'] }), false);
    assert.equal(topluUygulanirMi({ ...k, izinliKodlar: ['hurda'] }), false);
    assert.equal(topluUygulanirMi({ ...k, verilenKod: 'eskiyle_tamamla' }), false);
  });

  test('DY-14: emir kararlar bitince uygulamaya, ilk parçalar bitince doğrulamaya geçer', () => {
    assert.equal(emirIlerler('karar', false, true), 'karar');
    assert.equal(emirIlerler('karar', true, false), 'uygulamada');
    assert.equal(emirIlerler('karar', true, true), 'dogrulama');
    assert.equal(emirIlerler('uygulamada', false, true), 'dogrulama');
  });

  test('DY-15: eksik ve bilinmeyen koşul kapanışı durdurur (K16 a)', () => {
    const hepsi = { kaynakBagli: true, bekleyenKarar: 0, bekleyenFai: 0, bekleyenEcn: 0, uyumsuzSeri: TAMAM, yeniRevizyonlaUretim: TAMAM };
    assert.equal(kapatilabilirMi(kapanisKosullari(hepsi)), true);
    assert.equal(kapatilabilirMi(kapanisKosullari({ ...hepsi, uyumsuzSeri: { durum: 'eksik', ayrinti: 'x' } })), false);
    assert.equal(kapatilabilirMi(kapanisKosullari({ ...hepsi, yeniRevizyonlaUretim: { durum: 'bilinmiyor', ayrinti: 'x' } })), false);
    const bagsiz = kosullar({ kaynakBagli: false, bekleyenKarar: 0, bekleyenFai: 0, bekleyenEcn: 0 });
    assert.equal(bagsiz.find((k) => k.kosul === 'kararlar')?.durum, 'bilinmiyor');
    assert.equal(kapatilabilirMi(bagsiz), false);
    assert.equal(kapatilabilirMi([{ durum: 'tamam' }, { durum: 'tamam' }]), true);
    assert.equal(kapatilabilirMi([{ durum: 'tamam' }, { durum: 'bilinmiyor' }]), false);
    assert.equal(kosullar({ kaynakBagli: true, bekleyenKarar: 0, bekleyenFai: 0, bekleyenEcn: 0 })[0]?.durum, 'tamam');
    assert.equal(kapatilabilirMi(kosullar({ kaynakBagli: true, bekleyenKarar: 1, bekleyenFai: 0, bekleyenEcn: 0 })), false);
    assert.equal(kapatilabilirMi(kosullar({ kaynakBagli: false, bekleyenKarar: 0, bekleyenFai: 2, bekleyenEcn: 0 })), false);
  });

  test('DY-27: ECN bölümleri öğelerden ve karar hedeflerinden; hiçbiri yoksa üretim; sıra sabit', () => {
    assert.deepEqual(ecnBolumOnerisi({ ogeler: [], kararHedefleri: [] }), ['uretim']);
    assert.deepEqual(ecnBolumOnerisi({ ogeler: ['nc-programi'], kararHedefleri: [] }), ['uretim', 'takimhane']);
    assert.deepEqual(ecnBolumOnerisi({ ogeler: ['kontrol-plani'], kararHedefleri: [] }), ['kalite']);
    assert.deepEqual(ecnBolumOnerisi({ ogeler: ['cizim', 'rota'], kararHedefleri: ['stok', 'siparis_satiri'] }), ['uretim', 'kalite', 'satin_alma', 'depo']);
    assert.deepEqual(kararBolumleri([]), []);
    assert.deepEqual(kararBolumleri(['partisiz_stok', 'emir']), ['uretim', 'depo']);
    const ecn = (bekleyenEcn: number | null) => kosullar({ kaynakBagli: true, bekleyenKarar: 0, bekleyenFai: 0, bekleyenEcn }).find((k) => k.kosul === 'ecn');
    assert.deepEqual([ecn(null)?.durum, ecn(2)?.durum, ecn(2)?.ayrinti, ecn(0)?.durum], ['bilinmiyor', 'eksik', '2 bölüm uygulamayı teyit etmedi.', 'tamam']);
  });

  test('DY-28: ECN teyidi önce okudum, sonra uyguladım; verilen teyit yinelenmez', () => {
    assert.equal(ecnTeyitHatasi('okudum', { okundu: false, uygulandi: false }), null);
    assert.match(ecnTeyitHatasi('okudum', { okundu: true, uygulandi: false }) ?? '', /zaten/);
    assert.match(ecnTeyitHatasi('uyguladim', { okundu: false, uygulandi: false }) ?? '', /Önce okudum/);
    assert.equal(ecnTeyitHatasi('uyguladim', { okundu: true, uygulandi: false }), null);
    assert.match(ecnTeyitHatasi('uyguladim', { okundu: true, uygulandi: true }) ?? '', /zaten/);
  });

  test('DY-29: kalan her engel ECN ya da oluşamayacak kanıtsa yalnız aşmayı isteyen yönetici kapatır; tamamlanabilecek koşul aşılmaz', () => {
    const girdi = { kaynakBagli: true, bekleyenKarar: 0, bekleyenFai: 0, bekleyenEcn: 0, uyumsuzSeri: TAMAM, yeniRevizyonlaUretim: TAMAM };
    const kur = (ek: Partial<Parameters<typeof kapanisKosullari>[0]> = {}) => kapanisKosullari({ ...girdi, ...ek });
    const kilitli = { durum: 'eksik', ayrinti: 'x', asilabilir: true } as const;
    const bilinmiyor = { durum: 'bilinmiyor', ayrinti: 'x', asilabilir: true } as const;
    const beklenen = { durum: 'eksik', ayrinti: 'Yeni revizyonla biten operasyon yok.' } as const;
    const [iste, isteme] = [{ gerekceyle: true, yonetici: true }, { gerekceyle: false, yonetici: true }];
    assert.equal(kapanisKarari(kur(), { gerekceyle: false, yonetici: false }), 'kapanir');
    assert.equal(kapanisKarari(kur(), { gerekceyle: true, yonetici: false }), 'kapanir', 'engel yoksa aşma isteği zararsız');
    assert.equal(kapanisKarari(kur({ bekleyenEcn: 1 }), isteme), 'engel', 'yönetici de istemeden aşmaz');
    assert.equal(kapanisKarari(kur({ bekleyenEcn: 1 }), { gerekceyle: true, yonetici: false }), 'yetkisiz');
    const asilir = [kur({ bekleyenEcn: 1 }), kur({ bekleyenEcn: null }), kur({ uyumsuzSeri: kilitli }), kur({ uyumsuzSeri: bilinmiyor, yeniRevizyonlaUretim: bilinmiyor }), kur({ bekleyenEcn: 2, uyumsuzSeri: kilitli })];
    assert.deepEqual(asilir.map((k) => kapanisKarari(k, iste)), asilir.map(() => 'asarak_kapanir'));
    const asilmaz = [
      kur({ bekleyenFai: 1, bekleyenEcn: 1 }), kur({ bekleyenKarar: 1, uyumsuzSeri: kilitli }), kur({ kaynakBagli: false }),
      kur({ uyumsuzSeri: { durum: 'eksik', ayrinti: 'x', asilabilir: false } }), kur({ uyumsuzSeri: kilitli, yeniRevizyonlaUretim: beklenen }),
    ];
    assert.deepEqual(asilmaz.map((k) => kapanisKarari(k, iste)), asilmaz.map(() => 'engel'));
    assert.equal(gerekceyleKapanirMi(kur()), false, 'engel yoksa gerekçeli kapanış önerilmez');
  });

  test('DY-29: aşılan koşullar kayda durumlarıyla geçer; özet geçmiş satırına sığar', () => {
    const kosul = (ayrinti: string, kayit?: string) => ({ durum: 'eksik', ayrinti, asilabilir: true, ...(kayit === undefined ? {} : { kayit }) }) as const;
    const g = { kaynakBagli: true, bekleyenKarar: 0, bekleyenFai: 0, bekleyenEcn: 1, yeniRevizyonlaUretim: TAMAM };
    assert.deepEqual(asilanKosullar(kapanisKosullari({ ...g, uyumsuzSeri: kosul('Geçerliliğe uymayan seri var: UE-1. Kararı verilmiş.', 'Uymayan: UE-1, UE-2') })), {
      ozet: 'Değişiklik emri kapandı; yönetici kararıyla aşıldı: bölüm teyidi (1 bölüm uygulamayı teyit etmedi), seri uygunluğu (Geçerliliğe uymayan seri var: UE-1)',
      kayit: '1 bölüm uygulamayı teyit etmedi; Uymayan: UE-1, UE-2',
    });
    const uzun = asilanKosullar(kapanisKosullari({ ...g, uyumsuzSeri: kosul('U'.repeat(400)) }));
    assert.deepEqual([uzun.ozet.length, uzun.ozet.endsWith('…'), uzun.kayit.includes('U'.repeat(400))], [300, true, true]);
  });

  test('DY-16: seri uyumu', () => {
    assert.equal(seriUyumu({ sapmali: true, ilkSeri: 10, seri: 12, yeniRevizyonla: false }), 'sapmali');
    assert.equal(seriUyumu({ sapmali: false, ilkSeri: null, seri: 12, yeniRevizyonla: false }), 'uyumlu');
    assert.equal(seriUyumu({ sapmali: false, ilkSeri: 10, seri: 12, yeniRevizyonla: null }), 'bilinmiyor');
    assert.equal(seriUyumu({ sapmali: false, ilkSeri: 10, seri: 12, yeniRevizyonla: true }), 'uyumlu');
    assert.equal(seriUyumu({ sapmali: false, ilkSeri: 10, seri: 9, yeniRevizyonla: true }), 'uyumsuz');
    assert.equal(seriUyumu({ sapmali: false, ilkSeri: 10, seri: 9, yeniRevizyonla: false }), 'uyumlu');
  });

  test('DY-17 ve DY-18: iş günü hafta sonunu saymaz; hedefi aşan görev gecikmiştir', () => {
    // 2026-10-30 cuma, 2026-11-02 pazartesi.
    assert.equal(isGunuFarki('2026-10-30', '2026-11-02'), 1);
    assert.equal(isGunuFarki('2026-10-26', '2026-10-30'), 4);
    assert.equal(isGunuFarki('2026-10-30', '2026-10-30'), 0);
    assert.deepEqual(gorevSuresi('acil', '2026-10-26', '2026-10-27'), { yasIsGunu: 1, hedefIsGunu: 1, gecikti: false });
    assert.deepEqual(gorevSuresi('acil', '2026-10-26', '2026-10-28'), { yasIsGunu: 2, hedefIsGunu: 1, gecikti: true });
    assert.equal(gorevSuresi('normal', '2026-10-26', '2026-10-30').gecikti, false);
    // Çevrim 9 iş günü; CCB onayından müşteri onayına 5 iş günü beklenmiş, hedef hesabına girmez.
    assert.equal(cevrimIsGunu('2026-10-26', '2026-11-06', { baslangic: '2026-10-27', bitis: '2026-11-03' }), 4);
    assert.equal(cevrimIsGunu('2026-10-26', '2026-11-06', null), 9);
  });

  test('DY-37, DY-38: birim yetkilisi, birim adına imza hakkı ve birim başına görev', () => {
    const yetkiler = new Map([
      [1, ['degisiklik-yonetimi.ccb-kalite']], [2, ['degisiklik-yonetimi.ccb-kalite', 'degisiklik-yonetimi.ccb-planlama']], [3, ['degisiklik-yonetimi.ccb-uretim']],
    ]);
    const talep = { acik: true, acanKisiId: 3, yetkiler };
    const imza = (birim: 'kalite' | 'planlama' | 'uretim' | 'tasarim', kisiId: number, ek: Partial<KurulImzasi> = {}): KurulImzasi =>
      ({ birim, karar: 'onay', kisiId, zaman: '2026-12-24T05:00:00Z', aciklama: null, yerine: false, ...ek });
    const hal = (imzalar: KurulImzasi[], acik = true) => kurulDurumu({ ...talep, acik, imzalar }).map((x) => x.hal);
    // Üretimin tek yetkilisi talebi açan; Tasarım'da kimse yok.
    assert.deepEqual(hal([]), ['bekliyor', 'bekliyor', 'yetkilisiz', 'yetkilisiz']);
    // Kalite'yi imzalayan 2, Planlama'nın tek yetkilisiydi; birim adına imza ise hakkı tüketmez.
    assert.deepEqual(hal([imza('kalite', 2)]), ['onayladi', 'yetkilisiz', 'yetkilisiz', 'yetkilisiz']);
    assert.deepEqual(hal([imza('tasarim', 2, { yerine: true, aciklama: 'ORN- yok' })]), ['bekliyor', 'bekliyor', 'yetkilisiz', 'onayladi']);
    assert.deepEqual(hal([imza('kalite', 1, { karar: 'ret', aciklama: 'ORN- ret' })], false), ['reddetti', 'imzalanmadi', 'imzalanmadi', 'imzalanmadi']);

    const kurul = kurulDurumu({ ...talep, imzalar: [imza('kalite', 1)] });
    const yonetici = { id: 9, sistemYoneticisi: true, islemler: ['degisiklik-yonetimi.ccb-kalite', 'degisiklik-yonetimi.ccb-planlama', 'degisiklik-yonetimi.ccb-karar'] };
    const haklar = (kisi: KurulKisisi) => kurul.map((x) => kurulHakki(x, kisi, 3));
    assert.deepEqual(haklar(yonetici), [null, null, 'yerine', 'yerine']);
    assert.deepEqual(haklar({ ...yonetici, sistemYoneticisi: false }), [null, null, null, null]);
    assert.deepEqual(haklar({ ...yonetici, id: 3 }), [null, null, null, null]);
    assert.deepEqual(haklar({ id: 2, sistemYoneticisi: false, islemler: [] }), [null, 'kendi', null, null]);
    const engel = (birim: 'kalite' | 'planlama' | 'uretim' | 'tasarim', kisi: KurulKisisi) => kurulImzaEngeli(kurul, birim, kisi, 3)?.tur ?? null;
    assert.deepEqual([engel('kalite', yonetici), engel('planlama', yonetici), engel('uretim', yonetici), engel('uretim', { ...yonetici, id: 3 })], ['cakisma', 'yetki', null, 'yetki']);
    assert.match(kurulImzaEngeli(kurul, 'planlama', { id: 1, sistemYoneticisi: false, islemler: [] }, 3)?.ileti ?? '', /başka bir birim için imza verdiniz/);
    assert.deepEqual(kurulGorevleri(kurul, yonetici, 3).map((x) => [x.islem, x.benim]), [
      ['degisiklik-yonetimi.ccb-planlama', false], ['degisiklik-yonetimi.ccb-karar', true], ['degisiklik-yonetimi.ccb-karar', true],
    ]);
    assert.deepEqual([kurulSonucu([imza('kalite', 1)]), kurulSonucu([imza('kalite', 1), imza('uretim', 4, { karar: 'ret' })]),
      kurulSonucu((['kalite', 'planlama', 'uretim', 'tasarim'] as const).map((b, i) => imza(b, i)))], [null, 'ret', 'onay']);
  });

  test('DY-19: görev adımları ve hat aşaması', () => {
    // Kurulun adımı birim başınadır: DY-37, DY-38.
    assert.equal(talepGorevi('ccb_bekliyor'), null);
    assert.equal(talepGorevi('reddedildi'), null);
    assert.equal(talepGorevi('geri_cekildi'), null);
    const islemler = ['degisiklik-yonetimi.siniflandir'];
    assert.equal(benimGorevimMi({ adim: 'x', islem: 'degisiklik-yonetimi.kapat' }, islemler), false);
    assert.equal(benimGorevimMi({ adim: 'x', islem: 'degisiklik-yonetimi.siniflandir' }, islemler), true);
    assert.deepEqual(emirGorevleri({ durum: 'karar', bekleyenKarar: 2, bekleyenMrb: 1, bekleyenFai: 0 }).map((g) => g.islem), [
      'degisiklik-yonetimi.karar-ver', 'degisiklik-yonetimi.mrb-karar',
    ]);
    assert.deepEqual(emirGorevleri({ durum: 'uygulamada', bekleyenKarar: 0, bekleyenMrb: 0, bekleyenFai: 1 }).map((g) => g.islem), ['degisiklik-yonetimi.fai-onayla']);
    assert.deepEqual(emirGorevleri({ durum: 'kapandi', bekleyenKarar: 0, bekleyenMrb: 0, bekleyenFai: 0 }), []);
    assert.equal(talepHatti('emir_acildi'), null);
    assert.equal(talepHatti('geri_cekildi'), null);
    // DY-26: geri çekme yalnız CCB kararından önce.
    assert.deepEqual(['gonderildi', 'analizde', 'ccb_bekliyor', 'musteri_onayi_bekliyor', 'onaylandi', 'emir_acildi', 'reddedildi', 'geri_cekildi'].map((d) => geriCekilebilirMi(d as 'gonderildi')),
      [true, true, true, false, false, false, false, false]);
    assert.equal(emirHatti('uygulamada'), 'fai');
    assert.equal(emirHatti('kapandi'), null);
  });

  test('DY-22: öğe listesi tutarlı; eski revizyon konfigürasyonda olmalı (konfigürasyon yoksa denetlenmez)', () => {
    const mevcut = [{ tur: 'rota' as const, revizyonId: 10 }, { tur: 'cizim' as const, revizyonId: 20 }];
    assert.equal(ogeEksigi([{ tur: 'rota', eskiRevizyonId: 10, yeniRevizyonId: 11 }], mevcut), null);
    assert.match(ogeEksigi([{ tur: 'rota', eskiRevizyonId: 9, yeniRevizyonId: 11 }], mevcut) ?? '', /yürürlükteki konfigürasyonunda yok/);
    assert.equal(ogeEksigi([{ tur: 'rota', eskiRevizyonId: 9, yeniRevizyonId: 11 }], null), null);
    assert.match(ogeEksigi([{ tur: 'cizim', eskiRevizyonId: null, yeniRevizyonId: 30 }, { tur: 'cizim', eskiRevizyonId: null, yeniRevizyonId: 30 }], mevcut) ?? '', /iki kez/);
    assert.match(ogeEksigi([{ tur: 'rota', eskiRevizyonId: 10, yeniRevizyonId: 11 }, { tur: 'rota', eskiRevizyonId: null, yeniRevizyonId: 12 }], mevcut) ?? '', /tek/);
    assert.equal(ogeEksigi([{ tur: 'cizim', eskiRevizyonId: null, yeniRevizyonId: 30 }, { tur: 'cizim', eskiRevizyonId: null, yeniRevizyonId: 31 }], mevcut), null);
  });

  test('DY-23: eski alanla yazılan öğenin eskisi konfigürasyonda o türün tek öğesidir', () => {
    assert.equal(eskiRevizyonuBul(null, 'rota'), null);
    assert.equal(eskiRevizyonuBul([{ tur: 'rota', revizyonId: 10 }], 'rota'), 10);
    assert.equal(eskiRevizyonuBul([{ tur: 'cizim', revizyonId: 1 }, { tur: 'cizim', revizyonId: 2 }], 'cizim'), null);
    assert.equal(eskiRevizyonuBul([{ tur: 'rota', revizyonId: 10 }], 'cizim'), null);
  });

  test('DY-24: yeni konfigürasyon; parça revizyonu yalnız tasarımda değişir ve proses sürümünü 1 yapar; proses sürümü artar', () => {
    const onceki: Konfigurasyon = { parcaRevizyonu: 'B', prosesSurumu: 3, ogeler: [{ tur: 'cizim', revizyonId: 20 }, { tur: 'rota', revizyonId: 10 }] };
    const proses = yeniKonfigurasyon(onceki, { ogeler: [{ tur: 'rota', eskiRevizyonId: 10, yeniRevizyonId: 11 }, { tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: 40 }], yeniParcaRevizyonu: null, tasarimMi: false });
    assert.deepEqual(proses, { konfigurasyon: { parcaRevizyonu: 'B', prosesSurumu: 4, ogeler: [{ tur: 'cizim', revizyonId: 20 }, { tur: 'nc-programi', revizyonId: 40 }, { tur: 'rota', revizyonId: 11 }] } });
    const tasarim = yeniKonfigurasyon(onceki, { ogeler: [{ tur: 'cizim', eskiRevizyonId: 20, yeniRevizyonId: 21 }], yeniParcaRevizyonu: 'C', tasarimMi: true });
    assert.ok('konfigurasyon' in tasarim);
    assert.deepEqual([tasarim.konfigurasyon.parcaRevizyonu, tasarim.konfigurasyon.prosesSurumu], ['C', 1]);
    const ayniRev = yeniKonfigurasyon(onceki, { ogeler: [{ tur: 'cizim', eskiRevizyonId: 20, yeniRevizyonId: 21 }], yeniParcaRevizyonu: 'B', tasarimMi: true });
    assert.ok('konfigurasyon' in ayniRev && ayniRev.konfigurasyon.prosesSurumu === 4);
    const cikar = yeniKonfigurasyon(onceki, { ogeler: [{ tur: 'cizim', eskiRevizyonId: 20, yeniRevizyonId: null }], yeniParcaRevizyonu: null, tasarimMi: false });
    assert.ok('konfigurasyon' in cikar && cikar.konfigurasyon.ogeler.every((o) => o.tur !== 'cizim'));
    assert.match(String((yeniKonfigurasyon(onceki, { ogeler: [{ tur: 'rota', eskiRevizyonId: null, yeniRevizyonId: 12 }], yeniParcaRevizyonu: null, tasarimMi: false }) as { hata: string }).hata), /eskisini belirtin/);
    assert.match(String((yeniKonfigurasyon(onceki, { ogeler: [{ tur: 'rota', eskiRevizyonId: 9, yeniRevizyonId: 12 }], yeniParcaRevizyonu: null, tasarimMi: false }) as { hata: string }).hata), /konfigürasyonunda yok/);
    const ilk = yeniKonfigurasyon(null, { ogeler: [{ tur: 'rota', eskiRevizyonId: null, yeniRevizyonId: 10 }], yeniParcaRevizyonu: 'A', tasarimMi: true });
    assert.ok('konfigurasyon' in ilk);
    assert.deepEqual([ilk.konfigurasyon.parcaRevizyonu, ilk.konfigurasyon.prosesSurumu], ['A', 1]);
    const ilkProses = yeniKonfigurasyon(null, { ogeler: [{ tur: 'rota', eskiRevizyonId: null, yeniRevizyonId: 10 }], yeniParcaRevizyonu: null, tasarimMi: false });
    assert.ok('konfigurasyon' in ilkProses && ilkProses.konfigurasyon.parcaRevizyonu === null && ilkProses.konfigurasyon.prosesSurumu === 1);
  });

  test('DY-25: rota öğesinin revizyonları rotada var ve kalemin parçasının; diğer türler denetlenmez', () => {
    const kunyeler = [{ id: 21, malzemeId: 1 }, { id: 22, malzemeId: 1 }, { id: 31, malzemeId: 2 }];
    assert.equal(rotaOgesiEksigi([{ tur: 'rota', eskiRevizyonId: 21, yeniRevizyonId: 22 }], kunyeler, 1), null);
    assert.equal(rotaOgesiEksigi([{ tur: 'rota', eskiRevizyonId: null, yeniRevizyonId: 99 }], kunyeler, 1), 'Rota revizyonu bulunamadı.');
    assert.equal(rotaOgesiEksigi([{ tur: 'rota', eskiRevizyonId: 21, yeniRevizyonId: 31 }], kunyeler, 1), 'Rota revizyonu bu kalemin parçasına ait değil.');
    assert.equal(rotaOgesiEksigi([{ tur: 'cizim', eskiRevizyonId: null, yeniRevizyonId: 99 }], kunyeler, 1), null);
  });
});

describe('4943 kararın üretim emrine etkisi', () => {
  test('verilmemiş ve ertelenen karar bekletir; hurda ve yeniden oluştur kalıcıdır; öbür kararlar emri serbest bırakır', () => {
    assert.equal(kararinEmreEtkisi(null), 'bekliyor');
    assert.equal(kararinEmreEtkisi('beklet'), 'bekliyor');
    assert.equal(kararinEmreEtkisi('hurda'), 'hurda');
    assert.equal(kararinEmreEtkisi('yeniden_olustur'), 'yeniden');
    for (const kod of ['kalanlari_gecir', 'eskiyle_tamamla', 'eskiyle_tamamla_sapma', 'rework', 'islem_yok', 'eski_yedek'] as const) assert.equal(kararinEmreEtkisi(kod), 'serbest', kod);
  });
});
