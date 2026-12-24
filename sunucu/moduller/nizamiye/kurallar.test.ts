import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  GERI_ALMA_SURESI_DK, PDKS_ICERIDE_EN_COK_SAAT, ayniGirisMi, cikisHatasi, geriAlma, girisHatasi, iptalHatasi, kartBildirHatasi, kartVerilemezse, onKayitZamaniHatasi,
  CIHAZ_DAKIKA_ISTEK, CIHAZ_HATA_ESIGI, kapidanGec, kimlikDogru, kimlikHatasi, pdksCihazGovdesiniCoz, pdksDosyasiniCoz, pdksIcerideMi,
  rafaAlmaHatasi, yoklamaGrubu, yoklamaPlani, yoklanacaklar, type KapiDurumu, type KisiPlani,
} from './kurallar.ts';

const SIMDI = Date.parse('2026-10-19T10:00:00+03:00');
const dk = (n: number) => n * 60_000;

describe('nizamiye kuralları', () => {
  test('NZ-01/02 giriş: yalnız beklenen, kimlik görülmüş; atölyeye girecek nedende kask işareti zorunlu', () => {
    assert.equal(girisHatasi({ durum: 'beklenen', neden: 'toplanti', kimlikGoruldu: true, kimlikTuru: 'ehliyet', atolye: false }), null);
    assert.equal(girisHatasi({ durum: 'beklenen', neden: 'servis', kimlikGoruldu: true, kimlikTuru: 'ehliyet', atolye: true }), null);
    assert.match(girisHatasi({ durum: 'iceride', neden: 'toplanti', kimlikGoruldu: true, kimlikTuru: 'ehliyet', atolye: false }) ?? '', /beklenen/);
    assert.match(girisHatasi({ durum: 'beklenen', neden: 'toplanti', kimlikGoruldu: false, kimlikTuru: 'ehliyet', atolye: false }) ?? '', /Kimlik/);
    assert.match(girisHatasi({ durum: 'beklenen', neden: 'denetim', kimlikGoruldu: true, kimlikTuru: 'ehliyet', atolye: false }) ?? '', /kask/);
    assert.match(girisHatasi({ durum: 'beklenen', neden: 'toplanti', kimlikGoruldu: true, kimlikTuru: null, atolye: false }) ?? '', /türü/);
  });

  test('NIZ-2 yinelenen giriş: yalnız aynı görevlinin aynı kartla, araya değişiklik girmeden yeniden gönderdiği giriş aynıdır', () => {
    const kayit = { durum: 'iceride' as const, surum: 2, kartId: 7, girenKisiId: 3 }, istek = { surum: 1, kartId: 7, kisiId: 3 };
    assert.equal(ayniGirisMi(kayit, istek), true);
    assert.equal(ayniGirisMi(kayit, { ...istek, kisiId: 4 }), false);
    assert.equal(ayniGirisMi({ ...kayit, surum: 3 }, istek), false);
    assert.equal(ayniGirisMi(kayit, { ...istek, kartId: 8 }), false);
    assert.equal(ayniGirisMi({ ...kayit, durum: 'cikti' }, istek), false);
  });

  test('NZ-03 kart yalnız boş ve kimsede değilse verilir', () => {
    assert.equal(kartVerilemezse({ durum: 'bos', icerideMi: false, tur: 'ziyaretci' }), null);
    assert.notEqual(kartVerilemezse({ durum: 'bos', icerideMi: true, tur: 'ziyaretci' }), null);
    assert.notEqual(kartVerilemezse({ durum: 'kayip', icerideMi: false, tur: 'ziyaretci' }), null);
    assert.notEqual(kartVerilemezse({ durum: 'hasarli', icerideMi: false, tur: 'ziyaretci' }), null);
    assert.notEqual(kartVerilemezse({ durum: 'bos', icerideMi: false, tur: 'taseron' }), null);
    assert.notEqual(kartVerilemezse(null), null);
  });

  test('NZ-04/05 çıkış: yalnız içerideki; dizüstüyle girende eşya kontrolü zorunlu', () => {
    assert.equal(cikisHatasi({ durum: 'iceride', dizustu: false, ekipmanKontrol: null }), null);
    assert.equal(cikisHatasi({ durum: 'iceride', dizustu: true, ekipmanKontrol: true }), null);
    assert.notEqual(cikisHatasi({ durum: 'iceride', dizustu: true, ekipmanKontrol: null }), null);
    assert.notEqual(cikisHatasi({ durum: 'iceride', dizustu: true, ekipmanKontrol: false }), null);
    assert.notEqual(cikisHatasi({ durum: 'beklenen', dizustu: false, ekipmanKontrol: null }), null);
  });

  test('NZ-06 yalnız beklenen iptal edilir', () => {
    assert.equal(iptalHatasi('beklenen'), null);
    for (const d of ['iceride', 'cikti', 'iptal'] as const) assert.notEqual(iptalHatasi(d), null);
  });

  test('NZ-07 geri alma süre içinde; habersiz girişin geri alınması iptaldir', () => {
    const sinir = dk(GERI_ALMA_SURESI_DK);
    assert.deepEqual(geriAlma({ durum: 'iceride', giris: SIMDI - sinir, cikis: null, beklenenZaman: SIMDI }, SIMDI), { tur: 'giris', habersiz: false });
    assert.deepEqual(geriAlma({ durum: 'iceride', giris: SIMDI, cikis: null, beklenenZaman: null }, SIMDI), { tur: 'giris', habersiz: true });
    assert.deepEqual(geriAlma({ durum: 'cikti', giris: SIMDI - dk(60), cikis: SIMDI - dk(1), beklenenZaman: null }, SIMDI), { tur: 'cikis' });
    assert.ok('hata' in geriAlma({ durum: 'iceride', giris: SIMDI - sinir - 1, cikis: null, beklenenZaman: null }, SIMDI));
    assert.ok('hata' in geriAlma({ durum: 'cikti', giris: SIMDI - dk(60), cikis: SIMDI - sinir - 1, beklenenZaman: null }, SIMDI));
    assert.ok('hata' in geriAlma({ durum: 'beklenen', giris: null, cikis: null, beklenenZaman: SIMDI }, SIMDI));
  });

  test('NZ-09 ön kayıt bir saatten eski ya da 90 günden ileri olamaz', () => {
    assert.equal(onKayitZamaniHatasi(SIMDI + dk(30), SIMDI), null);
    assert.equal(onKayitZamaniHatasi(SIMDI - dk(59), SIMDI), null);
    assert.notEqual(onKayitZamaniHatasi(SIMDI - dk(61), SIMDI), null);
    assert.notEqual(onKayitZamaniHatasi(SIMDI + 91 * 86_400_000, SIMDI), null);
  });

  test('NZ-10 yalnız boş kart bildirilir, yalnız kayıp ya da hasarlı kart rafa alınır', () => {
    assert.equal(kartBildirHatasi({ durum: 'bos', icerideMi: false }), null);
    assert.notEqual(kartBildirHatasi({ durum: 'bos', icerideMi: true }), null);
    assert.notEqual(kartBildirHatasi({ durum: 'kayip', icerideMi: false }), null);
    assert.equal(rafaAlmaHatasi('kayip'), null);
    assert.equal(rafaAlmaHatasi('hasarli'), null);
    assert.notEqual(rafaAlmaHatasi('bos'), null);
  });

  test('PDKS dosyası: başlık ve boş satır atlanır, saat tesis saatidir; bozuk ve ileri zamanlı satır hata listesine girer', () => {
    const metin = '\uFEFFSicil;Tarih;Saat;Yon\n A1 ;19.10.2026;08:05;giriş\n\nA2;19.10.2026;09:30:15;ç\nA3;19-10-2026;08:00;G\n'
      + 'A4;19.10.2026;25:00;G\nA5;19.10.2026;08:00;X\nA6;19.10.2026;10:06;G\n;19.10.2026;08:00;G';
    const { satirlar, hatalar } = pdksDosyasiniCoz(metin, SIMDI);
    assert.deepEqual(satirlar, [
      { satirNo: 2, sicilNo: 'A1', zaman: Date.parse('2026-10-19T08:05:00+03:00'), yon: 'giris' },
      { satirNo: 4, sicilNo: 'A2', zaman: Date.parse('2026-10-19T09:30:15+03:00'), yon: 'cikis' },
    ]);
    assert.deepEqual(hatalar.map((h) => h.satirNo), [5, 6, 7, 8, 9]);
  });

  test('PDKS: son hareketi giriş olan içeride; çıkış ya da süresi aşan giriş içeride sayılmaz', () => {
    assert.equal(pdksIcerideMi({ yon: 'giris', zaman: SIMDI - dk(30) }, SIMDI), true);
    assert.equal(pdksIcerideMi({ yon: 'cikis', zaman: SIMDI - dk(30) }, SIMDI), false);
    assert.equal(pdksIcerideMi({ yon: 'giris', zaman: SIMDI - dk(PDKS_ICERIDE_EN_COK_SAAT * 60 + 1) }, SIMDI), false);
    assert.equal(pdksIcerideMi(null, SIMDI), false);
  });
  test('PDKS kart okuyucu gövdesi başlıksızdır; 24 saatten eski satır yeniden gönderim sayılır, hata listesine girer', () => {
    const { satirlar, hatalar } = pdksCihazGovdesiniCoz('A1;19.10.2026;08:05;G\nA2;18.10.2026;09:59;G\nA3;18.10.2026;10:00;C', SIMDI);
    assert.deepEqual(satirlar.map((s) => s.sicilNo), ['A1', 'A3']);
    assert.deepEqual(hatalar.map((h) => h.satirNo), [2]);
  });

  test('PDKS cihaz kapısı: dakikada sınır, art arda kimlik hatasında artan bekleme, başarı sıfırlar', () => {
    let d: KapiDurumu | undefined;
    for (let i = 0; i < CIHAZ_DAKIKA_ISTEK; i++) {
      const g = kapidanGec(d, SIMDI + i);
      assert.equal(g.izin, true);
      d = g.durum;
    }
    assert.equal(kapidanGec(d, SIMDI + 100).izin, false);
    assert.equal(kapidanGec(d, SIMDI + 60_000).izin, true);

    let h = kapidanGec(undefined, SIMDI).durum;
    for (let i = 1; i < CIHAZ_HATA_ESIGI; i++) h = kimlikHatasi(h, SIMDI);
    assert.equal(kapidanGec(h, SIMDI).izin, true);
    h = kimlikHatasi(h, SIMDI);
    assert.equal(kapidanGec(h, SIMDI + 59_999).izin, false);
    assert.equal(kapidanGec(h, SIMDI + 60_000).izin, true);
    h = kimlikHatasi(h, SIMDI);
    assert.equal(kapidanGec(h, SIMDI + 119_999).izin, false);
    for (let i = 0; i < 20; i++) h = kimlikHatasi(h, SIMDI);
    assert.equal(h.blokBitis, SIMDI + 3_600_000);
    assert.equal(kapidanGec(kimlikDogru(h), SIMDI).izin, true);
  });

  // SIMDI pazartesi 10:00'dur.
  const an = (metin: string) => Date.parse(`${metin}:00+03:00`);
  const vardiyali = (...v: [string, string][]): KisiPlani => ({
    vardiyalar: v.map(([b, s]) => ({ baslangic: an(b), bitis: an(s) })), olasiVardiyalar: [], isGunleri: ['2026-10-16', '2026-10-19'], izinliGunler: [],
  });
  const cikis = (metin: string) => ({ yon: 'cikis' as const, zaman: an(metin) });
  const ofis = (isGunleri: string[], izinliGunler: string[] = []): KisiPlani => ({ vardiyalar: null, olasiVardiyalar: [], isGunleri, izinliGunler });

  test('NIZ-1 plan: süren vardiya (dünden taşan gece dahil), iş günü, izin; düzeni olmayan kişi "bilinmiyor"', () => {
    assert.deepEqual(yoklamaPlani(vardiyali(['2026-10-19T08:00', '2026-10-19T18:00']), SIMDI),
      { durum: 'vardiyada', baslangic: '2026-10-19T05:00:00.000Z', bitis: '2026-10-19T15:00:00.000Z' });
    assert.equal(yoklamaPlani(vardiyali(['2026-10-18T22:00', '2026-10-19T10:01']), SIMDI).durum, 'vardiyada');
    assert.equal(yoklamaPlani(vardiyali(['2026-10-18T22:00', '2026-10-19T10:00']), SIMDI).durum, 'vardiya-disi');
    assert.equal(yoklamaPlani(ofis(['2026-10-19']), SIMDI).durum, 'is-gunu');
    assert.equal(yoklamaPlani(ofis(['2026-10-19'], ['2026-10-19']), SIMDI).durum, 'izinli');
    assert.equal(yoklamaPlani(ofis([]), SIMDI).durum, 'vardiya-disi');
    assert.equal(yoklamaPlani(null, SIMDI).durum, 'bilinmiyor');
  });

  test('NIZ-1 grup: kaydı olmayan ve eski girişi olan belirsiz; çıkıştan sonra vardiya ya da iş günü başladıysa çıkmış sayılmaz', () => {
    const gunduz = vardiyali(['2026-10-16T08:00', '2026-10-16T18:00'], ['2026-10-19T08:00', '2026-10-19T18:00']);
    assert.equal(yoklamaGrubu(null, gunduz, SIMDI), 'belirsiz');
    assert.equal(yoklamaGrubu(null, ofis([]), SIMDI), 'belirsiz');
    assert.equal(yoklamaGrubu({ yon: 'giris', zaman: SIMDI - dk(60) }, null, SIMDI), 'iceride');
    assert.equal(yoklamaGrubu({ yon: 'giris', zaman: SIMDI - dk((PDKS_ICERIDE_EN_COK_SAAT * 60) + 1) }, null, SIMDI), 'belirsiz');

    // Öğle çıkışı: vardiyası sürerken çıkan dönmüş, girişi aktarılmamış olabilir; vardiya bitince çıkmış sayılır.
    assert.equal(yoklamaGrubu(cikis('2026-10-19T09:30'), gunduz, SIMDI), 'belirsiz');
    assert.equal(yoklamaGrubu(cikis('2026-10-19T09:30'), gunduz, an('2026-10-19T18:00')), 'cikan');
    assert.equal(yoklamaGrubu(cikis('2026-10-19T07:00'), gunduz, SIMDI), 'belirsiz');
    assert.equal(yoklamaGrubu(cikis('2026-10-16T18:05'), gunduz, SIMDI), 'belirsiz');
    assert.equal(yoklamaGrubu(cikis('2026-10-16T18:05'), gunduz, an('2026-10-18T12:00')), 'cikan');
    // Vardiyası gelip geçmiş kişi o vardiyaya kaydı olmadan gelmiş olabilir.
    assert.equal(yoklamaGrubu(cikis('2026-10-16T18:05'), gunduz, an('2026-10-19T19:00')), 'belirsiz');
    assert.equal(yoklamaGrubu(cikis('2026-10-10T18:00'), vardiyali(), SIMDI), 'belirsiz');

    assert.equal(yoklamaGrubu(cikis('2026-10-19T09:30'), ofis(['2026-10-19']), SIMDI), 'cikan');
    assert.equal(yoklamaGrubu(cikis('2026-10-16T18:00'), ofis(['2026-10-16', '2026-10-19']), SIMDI), 'belirsiz');
    assert.equal(yoklamaGrubu(cikis('2026-10-16T18:00'), ofis(['2026-10-16', '2026-10-19'], ['2026-10-19']), SIMDI), 'cikan');
    assert.equal(yoklamaGrubu(cikis('2026-10-19T09:30'), null, SIMDI), 'belirsiz');
    assert.equal(yoklamaGrubu(cikis('2026-10-18T18:00'), null, SIMDI), 'belirsiz');
  });

  test('NIZ-1 grup: vardiyası seçilmemiş kişide iş merkezinin süren ya da çıkıştan sonra başlayan vardiyası varsa çıkmış sayılmaz', () => {
    const gece: KisiPlani = { ...ofis(['2026-10-19']), olasiVardiyalar: [{ baslangic: an('2026-10-19T22:00'), bitis: an('2026-10-20T06:00') }] };
    assert.equal(yoklamaGrubu(cikis('2026-10-19T06:05'), gece, SIMDI), 'cikan');
    assert.equal(yoklamaGrubu(cikis('2026-10-19T06:05'), gece, an('2026-10-19T22:30')), 'belirsiz');
    assert.equal(yoklamaPlani(gece, an('2026-10-19T22:30')).durum, 'is-gunu');
  });

  test('NIZ-1 yoklanacaklar: hesapsız ve hesabı kapalı çalışan eklenir, aynı kişi bir kez yazılır, benzer kayıt birleştirilmez', () => {
    const hesaplar = [{ id: 1, ad: 'Örnek Bağlı', sicilNo: 'S-1' }, { id: 2, ad: 'Örnek Işık', sicilNo: 'S-2' }];
    const calisan = (no: number, kisiId: number | null, ad: string, sicilNo: string | null) => ({ no, kisiId, ad, sicilNo });
    const l = yoklanacaklar(hesaplar, [
      calisan(10, 1, 'Örnek Bağlı', 'S-1'), calisan(11, 3, 'Örnek Hesabı Kapalı', 'S-3'), calisan(12, null, 'Örnek Hesapsız', null),
      calisan(13, null, 'örnek ışık', 'S-2'), calisan(14, null, 'Örnek Başka', 'S-2'),
    ]);
    assert.deepEqual(l.map((k) => [k.ad, k.kisiId, k.ikNo]), [
      ['Örnek Bağlı', 1, null], ['Örnek Başka', null, 14], ['Örnek Hesabı Kapalı', 3, 11], ['Örnek Hesapsız', null, 12], ['Örnek Işık', 2, null],
    ]);
  });
});
