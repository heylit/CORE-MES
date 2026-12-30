import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GECIS_DEFTERI_KURALLARI, GECIS_KURALI_ADI } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import {
  adimYerleri, akisiSirala, akisiSuz, akisSatiri, akisSutunMetni, asamaAkisSatiri, gonderimAkisSatiri, kaynakTuru, kuralGecisiAkisSatiri, retIslemi, sahiplikSahibi,
  smartesAkisSatiri, smartesSayimAkisSatiri, stokAkisSatiri, stokDuzeltmesi, sureDakika, yansimaAkisSatiri,
} from './uretim-akisi-kurallar.ts';
import { BEKLEME_NEDENI_ADLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  AdimYerGirdisi, AkisKaynagi, AsamaAkisKaynagi, KuralGecisiAkisKaynagi, SmartesAkisKaynagi, SmartesSayimAkisKaynagi, StokAkisKaynagi, YansimaAkisKaynagi,
} from './uretim-akisi-kurallar.ts';

const ILETILER = { smartes: 'ORN-smartes-uretir', terminal: 'ORN-kaynak-degisti' };
const kaynak = (ek: Partial<AkisKaynagi>): AkisKaynagi => ({
  id: 'k1', tur: 'saglam', zaman: '2026-12-01T10:00:00.000Z', emir: { id: 1, no: 'UE-000001' }, parca: { no: 'ORN-P1', ad: 'ORN parça' },
  adim: { id: 3, opNo: 10, ad: 'Torna' }, makine: { id: 5, ad: 'ORN-CNC' }, istasyon: { id: 4, ad: 'ORN-İst' }, ureten: { id: 9, ad: 'ORN-Kişi' },
  adet: 5, kaynak: 'terminal', nedenAdi: null, ret: null, ...ek,
});

test('çalışma satırı: bitişte bitiş ve sağlam (başlangıç ve süre sonradan yazılır, 5425); başlatmada yalnız başlangıç', () => {
  const s = akisSatiri(kaynak({ tur: 'bitir' }), ILETILER);
  assert.deepEqual([s.islem, s.asama, s.baslangic, s.bitis, s.sureDk, s.saglam, s.hurda, s.sonuc], ['Çalışma', 'uretim', null, '2026-12-01T10:00:00.000Z', null, 5, null, 'yazildi']);
  const b = akisSatiri(kaynak({ tur: 'baslat', adet: null }), ILETILER);
  assert.deepEqual([b.islem, b.baslangic, b.bitis, b.sureDk, b.saglam], ['Başlatıldı', '2026-12-01T10:00:00.000Z', null, null, null]);
});

test('hurda ve kalite reddi hurda sütununda, kalite kararları Kalite aşamasında; geçmiş giriş elle sayılır ve nedende yazılır', () => {
  assert.deepEqual([akisSatiri(kaynak({ tur: 'hurda', nedenAdi: 'Ölçü dışı' }), ILETILER)].map((s) => [s.hurda, s.saglam, s.neden]), [[5, null, 'Ölçü dışı']]);
  assert.equal(akisSatiri(kaynak({ tur: 'kalite_red' }), ILETILER).asama, 'kalite');
  const g = akisSatiri(kaynak({ kaynak: 'gecmis' }), ILETILER);
  assert.deepEqual([g.kaynak, g.neden], ['elle', 'Geçmiş giriş']);
  assert.equal(kaynakTuru(null), null);
  assert.equal(kaynakTuru('baska'), null);
});

test('4401 D1: nötrlenen sağlam ve hurda satırı eski adediyle Geri alındı, neden "Nötrlendi: ..."; başka türde işaret yok sayılır', () => {
  const s = akisSatiri(kaynak({ tur: 'saglam', kaynak: 'elle', notrNedeni: 'ORN- yanlış emir' }), ILETILER);
  assert.deepEqual([s.sonuc, s.saglam, s.neden], ['geri_alindi', 5, 'Nötrlendi: ORN- yanlış emir']);
  const h = akisSatiri(kaynak({ tur: 'hurda', nedenAdi: 'Ölçü dışı', notrNedeni: 'ORN- sayılmadı' }), ILETILER);
  assert.deepEqual([h.sonuc, h.hurda, h.neden], ['geri_alindi', 5, 'Ölçü dışı · Nötrlendi: ORN- sayılmadı']);
  assert.equal(akisSatiri(kaynak({ tur: 'duzeltme', notrNedeni: 'ORN-' }), ILETILER).sonuc, 'yazildi');
  assert.equal(akisSatiri(kaynak({ notrNedeni: null }), ILETILER).sonuc, 'yazildi');
});

test('4695: geri alınan bitişin çalışma satırı Geri alındı, neden "Bitiş geri alındı"; adet kalır, başka türde işaret yok sayılır', () => {
  const s = akisSatiri(kaynak({ tur: 'bitir', bitisGeriAlindi: true }), ILETILER);
  assert.deepEqual([s.sonuc, s.saglam, s.neden], ['geri_alindi', 5, 'Bitiş geri alındı']);
  assert.equal(akisSatiri(kaynak({ tur: 'bitir', bitisGeriAlindi: false }), ILETILER).sonuc, 'yazildi');
  assert.equal(akisSatiri(kaynak({ tur: 'saglam', bitisGeriAlindi: true }), ILETILER).sonuc, 'yazildi');
});

test('4676: yedek kişiyle yazılan SmartES kaydının notu nedende, öteki nedenlerle birlikte; not yoksa neden değişmez', () => {
  const not = 'SmartES kullanıcısı: ORN Usta (kişi bulunamadı)';
  assert.equal(akisSatiri(kaynak({ kaynak: 'smartes', yedekKisiNotu: not }), ILETILER).neden, not);
  assert.equal(akisSatiri(kaynak({ tur: 'hurda', nedenAdi: 'Ölçü dışı', yedekKisiNotu: not }), ILETILER).neden, `Ölçü dışı · ${not}`);
  assert.equal(akisSatiri(kaynak({ yedekKisiNotu: null }), ILETILER).neden, null);
});

test('ret satırı Reddedildi; komut adı ve aşaması yoldan, sahiplik reddi sahibiyle (4219 D4)', () => {
  const ret = (neden: string, yol = '/adimli-emirler/:id/adim-durumu/terminal', modul = 'uretim-emirleri') =>
    akisSatiri(kaynak({ tur: 'ret', adet: null, ret: { kod: 'CAKISMA', neden, modul, yol } }), ILETILER);
  const s = ret('ORN-smartes-uretir');
  assert.deepEqual([s.sonuc, s.sahip, s.islem, s.asama, s.neden, s.saglam], ['reddedildi', 'smartes', 'Adım işlemi', 'uretim', 'ORN-smartes-uretir', null]);
  assert.equal(ret('ORN-kaynak-degisti').sahip, 'terminal');
  assert.equal(ret('Başka neden').sahip, null);
  assert.equal(sahiplikSahibi('ORN-smartes-uretir ', ILETILER), null, 'yalnız tam metin');
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/kapat' }), { islem: 'Emri kapatma', asama: 'kapanis' });
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/gecmis-giris' }), { islem: 'Geçmiş giriş', asama: 'uretim' });
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/hazirlik-onayla' }), { islem: 'Hazırlık', asama: 'hazirlik' });
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/iptal' }), { islem: 'Emir işlemi', asama: 'emir' });
  assert.deepEqual(retIslemi({ modul: 'stok', yol: '/stok/tasima' }), { islem: 'Stok işlemi', asama: 'stok' });
  assert.deepEqual(retIslemi({ modul: 'arkon', yol: '/arkon/kayitlar' }), { islem: 'Terminal kaydı', asama: 'uretim' });
});

test('4274: reddedilen elle girişin satırında girilen başlangıç, bitiş, süre, sağlam ve hurda görünür; değersiz ret satırı boş kalır', () => {
  const girilen = { baslangic: '2026-12-01T08:00:00.000Z', bitis: '2026-12-01T09:30:00.000Z', saglam: 40, hurda: 2 };
  const ret = { kod: 'DOGRULAMA', neden: 'ORN-neden', modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/elle-hareket' };
  const s = akisSatiri(kaynak({ tur: 'ret', adet: null, ret: { ...ret, girilen } }), ILETILER);
  assert.deepEqual([s.sonuc, s.baslangic, s.bitis, s.sureDk, s.saglam, s.hurda, s.makine?.ad], ['reddedildi', girilen.baslangic, girilen.bitis, 90, 40, 2, 'ORN-CNC']);
  const gunlu = akisSatiri(kaynak({ tur: 'ret', adet: null, ret: { ...ret, girilen: { baslangic: '2026-12-01', bitis: '2026-12-01', saglam: 3 } } }), ILETILER);
  assert.deepEqual([gunlu.baslangic, gunlu.bitis], ['2026-11-30T21:00:00.000Z', '2026-12-01T20:59:59.999Z'], '4275: yalnız tarih tesis gününün başı ve sonu');
  const bos = akisSatiri(kaynak({ tur: 'ret', adet: null, ret: { ...ret, girilen: null } }), ILETILER);
  assert.deepEqual([bos.baslangic, bos.bitis, bos.sureDk, bos.saglam, bos.hurda], [null, null, null, null, null]);
});

test('4276: süren adımın duraklatma, devam ve sayım satırları adımın başlama anını gösterir; bitir ve başlat kendi anını; saatsiz işaret geçer', () => {
  const bas = '2026-12-04T05:15:00.000Z';
  for (const tur of ['saglam', 'duraklat', 'devam', 'hurda'] as const) {
    const s = akisSatiri(kaynak({ tur, adimBaslama: bas }), ILETILER);
    assert.deepEqual([tur, s.baslangic, s.bitis, s.sureDk], [tur, bas, null, null]);
  }
  assert.equal(akisSatiri(kaynak({ tur: 'saglam', adimBaslama: null }), ILETILER).baslangic, null, 'bitmiş adımda boş');
  assert.equal(akisSatiri(kaynak({ tur: 'baslat', adimBaslama: bas }), ILETILER).baslangic, '2026-12-01T10:00:00.000Z', 'başlatma kendi anı');
  assert.equal(akisSatiri(kaynak({ tur: 'bitir', adimBaslama: bas }), ILETILER).baslangic, null, 'bitirme süren işin başlangıcını almaz');
  assert.equal(akisSatiri(kaynak({ saatsiz: true }), ILETILER).saatsiz, true);
  assert.equal('saatsiz' in akisSatiri(kaynak({ saatsiz: false }), ILETILER), false, 'saatli satırda alan yok');
});

test('5425 karar bekleyen sayım: adet yalnız Neden\'de, sayı sütunları boş; kararı gelince Yazıldı', () => {
  const s = (bekleyen: number) => akisSatiri(kaynak({ tur: 'karar_bekliyor', adet: 10, bekleyen }), ILETILER);
  assert.deepEqual([s(10).islem, s(10).asama, s(10).saglam, s(10).hurda, s(10).neden, s(10).sonuc], ['Karar bekliyor', 'uretim', null, null, '10 adet', 'bekliyor']);
  assert.deepEqual([s(4).neden, s(4).sonuc], ['10 adet, 4 adedi bekliyor', 'bekliyor']);
  assert.deepEqual([s(0).islem, s(0).neden, s(0).sonuc], ['Karar bekleyen sayım', '10 adet, kararı verildi', 'yazildi']);
  const a = (bekleyen: number, azaltilan: number) => akisSatiri(kaynak({ tur: 'karar_bekliyor', adet: 10, bekleyen, azaltilan }), ILETILER);
  assert.deepEqual([a(6, 4).islem, a(6, 4).neden, a(6, 4).sonuc], ['Karar bekliyor', '10 adet, 4 adedi azaltıldı, 6 adedi bekliyor', 'bekliyor']);
  assert.deepEqual([a(0, 4).neden, a(0, 4).sonuc], ['10 adet, 4 adedi azaltıldı, kararı verildi', 'yazildi']);
  assert.deepEqual([a(0, 10).islem, a(0, 10).neden, a(0, 10).sonuc], ['Karar bekleyen sayım', '10 adet, tamamı azaltıldı', 'yazildi']);
  const d = akisSatiri(kaynak({ tur: 'bekleyen_azaltma', adet: -4 }), ILETILER);
  assert.deepEqual([d.islem, d.asama, d.neden, d.saglam, d.hurda, d.sonuc], ['Bekleyen sayım azaltıldı', 'uretim', '4 adet', null, null, 'yazildi']);
});

test('süre: eksik ya da ters uçta null, dakika aşağı yuvarlanır', () => {
  assert.equal(sureDakika(null, '2026-12-01T10:00:00.000Z'), null);
  assert.equal(sureDakika('2026-12-01T10:00:00.000Z', '2026-12-01T09:00:00.000Z'), null);
  assert.equal(sureDakika('2026-12-01T10:00:00.000Z', '2026-12-01T10:01:59.000Z'), 1);
});

test('süzgeç: kaynak, yalnız sorunlu ve Türkçe arama; aşama çipleri aşama süzgecinden önce sayılır', () => {
  const satirlar = [
    akisSatiri(kaynak({ id: 'a' }), ILETILER),
    akisSatiri(kaynak({ id: 'b', kaynak: 'elle', tur: 'ret', ret: { kod: 'CAKISMA', neden: 'x', modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/kapat' } }), ILETILER),
    akisSatiri(kaynak({ id: 'c', tur: 'kalite_onay', parca: { no: 'ORN-P2', ad: 'Şaft' } }), ILETILER),
  ];
  assert.deepEqual(akisiSuz(satirlar, { sorunlu: true }).satirlar.map((s) => s.id), ['b']);
  assert.deepEqual(akisiSuz(satirlar, { sorunlu: false, kaynak: 'terminal' }).satirlar.map((s) => s.id), ['a', 'c']);
  assert.deepEqual(akisiSuz(satirlar, { sorunlu: false, ara: 'SAFT' }).satirlar.map((s) => s.id), ['c']);
  const kapanis = akisiSuz(satirlar, { sorunlu: false, asama: 'kapanis' });
  assert.deepEqual(kapanis.satirlar.map((s) => s.id), ['b']);
  assert.deepEqual([kapanis.asamalar.uretim, kapanis.asamalar.kapanis, kapanis.asamalar.kalite], [{ toplam: 1, sorunlu: 0 }, { toplam: 1, sorunlu: 1 }, { toplam: 1, sorunlu: 0 }]);
});

// 4276-3: sütun süzgeci ekranın yazdığı metinde arar (adlar paylaşılan sabitlerden); her sütun kendi alanına bakar.
test('sütun süzgeci: sütunların metni; Türkçe harf ve büyük/küçük farksız; süzgeçler birlikte uygulanır', () => {
  const s = { ...akisSatiri(kaynak({ id: 'a', parca: { no: 'ORN-P2', ad: 'Şaft' } }), ILETILER),
    makine: { id: 1, ad: 'ORN Tezgah' }, istasyon: { id: 2, ad: 'ORN İstasyon' }, ureten: { id: 3, ad: 'ORN Ölçen' }, sahip: 'smartes' as const, sonuc: 'reddedildi' as const };
  assert.deepEqual(
    (['emir', 'parca', 'asama', 'durum', 'kaynak', 'makine', 'istasyon', 'ureten'] as const).map((k) => akisSutunMetni(s, k)),
    [s.emir?.no ?? '', 'ORN-P2 Şaft', 'Üretim', 'Reddedildi · sahip SmartES', 'Terminal', 'ORN Tezgah', 'ORN İstasyon', 'ORN Ölçen'],
  );
  const bos = akisSatiri(kaynak({ id: 'b', parca: null, kaynak: null }), ILETILER);
  assert.deepEqual([akisSutunMetni(bos, 'parca'), akisSutunMetni(bos, 'kaynak')], ['', '']);
  const suz = (q: Record<string, string>) => akisiSuz([s, bos], { sorunlu: false, ...q }).satirlar.map((x) => x.id);
  assert.deepEqual(suz({ s_parca: 'saft' }), ['a']);
  assert.deepEqual(suz({ s_ureten: 'OLCEN' }), ['a']);
  assert.deepEqual(suz({ s_istasyon: 'istasyon' }), ['a']);
  assert.deepEqual(suz({ s_makine: 'tezgah', s_durum: 'sahip smartes' }), ['a']);
  assert.deepEqual(suz({ s_makine: 'tezgah', s_kaynak: 'elle' }), [], 'iki süzgeç birlikte');
  assert.deepEqual(suz({ s_asama: '   ' }), ['a', 'b'], 'boş süzgeç süzmez');
});

test('5658: Operasyon, Hareket, Neden ve makinesiz satırın istasyonu süzülür; arama bunları ve refakat kartını bulur, iki alanın birleşimini bulmaz', () => {
  const a = { ...akisSatiri(kaynak({ id: 'a' }), ILETILER), adim: { id: 1, opNo: 20, ad: 'ORN Taşlama' }, islem: 'Duraklatıldı', neden: 'ORN takım bekliyor', makine: null, istasyon: { id: 2, ad: 'ORN İstasyon' }, ureten: null,
    bagliEmir: { id: 9, no: 'ORN-UE-9' }, kart: { id: 4, no: 'ORN-RK-4' } };
  const b = { ...a, id: 'b', adim: null, islem: 'Çalışma', neden: null, bagliEmir: undefined, kart: undefined, istasyon: null };
  const suz = (q: Record<string, string>) => akisiSuz([a, b], { sorunlu: false, ...q }).satirlar.map((x) => x.id);
  assert.deepEqual((['adim', 'islem', 'neden', 'makine'] as const).map((k) => akisSutunMetni(a, k)), ['OP 20 ORN Taşlama', 'Duraklatıldı', 'ORN-UE-9 · ORN takım bekliyor', 'ORN İstasyon']);
  assert.deepEqual((['adim', 'neden', 'makine'] as const).map((k) => akisSutunMetni(b, k)), ['', '', '']);
  const aranan: Record<string, string>[] = [{ s_adim: 'op 20' }, { s_islem: 'durak' }, { s_neden: 'takim' }, { s_makine: 'istasyon' }, { ara: 'taslama' }, { ara: 'DURAKLAT' }, { ara: 'takım' }, { ara: 'ue-9' }, { ara: 'rk-4' }];
  for (const q of aranan) assert.deepEqual(suz(q), ['a'], JSON.stringify(q));
  assert.deepEqual(suz({ ara: 'taslama durak' }), [], 'operasyonun sonu ile hareketin başı birleşmez');
});

test('5658: sütun sırası; değeri olmayan iki yönde sonda, eşitler geldiği sırada, numara sayı gibi dizilir', () => {
  const s = (id: string, ek: Partial<UretimAkisiSatiri>): UretimAkisiSatiri => ({ ...akisSatiri(kaynak({ id }), ILETILER), ...ek });
  const l = [
    s('a', { saglam: 10, emir: { id: 1, no: 'ORN-UE-10' }, zaman: '2026-12-01T10:00:00.000Z' }), s('b', { saglam: null, emir: null, zaman: '2026-12-01T09:00:00.000Z' }),
    s('c', { saglam: 9, emir: { id: 2, no: 'ORN-UE-9' }, zaman: '2026-12-01T08:00:00.000Z' }), s('d', { saglam: 10, emir: { id: 1, no: 'ORN-UE-10' }, zaman: '2026-12-01T07:00:00.000Z' }),
  ];
  const sira = (...a: [Parameters<typeof akisiSirala>[1], 'artan' | 'azalan']) => akisiSirala(l, ...a).map((x) => x.id).join('');
  assert.deepEqual([sira('saglam', 'artan'), sira('saglam', 'azalan')], ['cadb', 'adcb']);
  assert.deepEqual([sira('emir', 'artan'), sira('emir', 'azalan')], ['cadb', 'adcb']);
  assert.equal(sira('zaman', 'artan'), 'dcba');
});

// 4248 G2: Malzeme ve Stok satırı. Giren taşınan malzemedir; Nereden/Nereye konumdan (istekte istasyondan ya da depodan).
const IST = { id: 21, kod: 'IST-1', ad: 'ORN-İst', tur: 'istasyon', istasyonId: 4 };
const RAF = { id: 22, kod: 'A-01', ad: null, tur: 'raf_gozu', istasyonId: null };
const stok = (ek: Partial<StokAkisKaynagi>): StokAkisKaynagi => ({
  id: 'sh1', tur: 'hareket', zaman: '2026-12-01T10:00:00.000Z', emir: { id: 1, no: 'UE-000001' }, parca: null, adim: null, ureten: null,
  malzeme: { id: 7, ad: 'ORN-SARF', birim: 'kg' }, miktar: '2.500', karsilanan: null, kaynak: RAF, hedef: IST, istasyon: null, kaynakIstasyon: null,
  durum: 'transfer', cikisNedeni: null, girisKaynagi: null, statuDegisti: false, geriAlindi: false, neden: null, emirsiz: false, duzelt: null, adet: null, ...ek,
});

test('5415: fasona gidecek parçanın devri Fason satırıdır; yeri ve sonucu yazar', () => {
  const satir = (ek: Partial<StokAkisKaynagi>): unknown[] => { const s = stokAkisSatiri(stok({ tur: 'fason_devri', kaynak: IST, hedef: RAF, ...ek })); return [s.asama, s.islem, s.giren?.miktar, s.nereden?.ad, s.nereye?.ad ?? null, s.sonuc]; };
  assert.equal(stokAkisSatiri(stok({ tur: 'fason_devri', durum: 'alindi', adet: 6 })).cikan, 6);
  assert.deepEqual([
    satir({ tur: 'fason_birakildi', durum: 'birakildi', hedef: null }), satir({ tur: 'fason_birakildi', durum: 'birakildi', geriAlindi: true }),
    satir({ durum: 'alindi', karsilanan: '1.500' }), satir({ durum: 'alindi_birakmasiz' }), satir({ durum: 'geri_cekildi' }),
  ], [
    ['fason', 'Çıkış alanına bırakıldı', '2.500', 'ORN-İst', 'Çıkış alanı', 'yazildi'], ['fason', 'Sevkiyat alanına götürüldü', '2.500', 'ORN-İst', 'A-01', 'geri_alindi'],
    ['fason', 'Depo teslim aldı', '1.500', 'ORN-İst', 'A-01', 'yazildi'], ['fason', 'Bırakılmadan teslim alındı', '2.500', 'ORN-İst', 'A-01', 'yazildi'],
    ['fason', 'Bırakma geri çekildi', '2.500', 'ORN-İst', null, 'yazildi'],
  ]);
});

test('4248 G2: stok hareketi Stok satırıdır; işlem adı türden, geri alınan "geri alındı"', () => {
  const t = stokAkisSatiri(stok({}));
  assert.deepEqual([t.asama, t.islem, t.sonuc, t.kaynak], ['stok', 'Taşıma', 'yazildi', null]);
  assert.deepEqual(t.giren, { malzemeId: 7, ad: 'ORN-SARF', miktar: '2.500', birim: 'kg' });
  assert.deepEqual([t.nereden?.tur, t.nereden?.ad, t.nereye?.tur, t.nereye?.istasyonId], ['depo', 'A-01', 'istasyon', 4]);
  assert.equal(stokAkisSatiri(stok({ durum: 'cikis', cikisNedeni: 'uretime_sarf', hedef: null })).islem, 'Sarf');
  assert.equal(stokAkisSatiri(stok({ durum: 'cikis', cikisNedeni: 'fire', hedef: null })).islem, 'Fire');
  assert.equal(stokAkisSatiri(stok({ durum: 'transfer', statuDegisti: true })).islem, 'Statü değişimi');
  assert.equal(stokAkisSatiri(stok({ geriAlindi: true })).sonuc, 'geri_alindi');
  const giris = stokAkisSatiri(stok({ durum: 'giris', girisKaynagi: 'uretim', miktar: '4.000', kaynak: null }));
  assert.deepEqual([giris.islem, giris.cikan, giris.nereden], ['Üretim girişi', 4, null]);
  assert.equal(stokAkisSatiri(stok({ durum: 'giris', girisKaynagi: 'uretim', miktar: '1.500' })).cikan, null);
  // Çıkan yalnız üretimden giriştir: mal kabul ve başlangıç girişi tam sayı da olsa Çıkan'a yazılmaz (Test bakışı 1).
  const kabul = stokAkisSatiri(stok({ durum: 'giris', girisKaynagi: 'mal_kabul', miktar: '4.000', kaynak: null }));
  assert.deepEqual([kabul.islem, kabul.cikan], ['Giriş', null]);
  assert.equal(stokAkisSatiri(stok({ durum: 'giris', girisKaynagi: null, miktar: '4' })).cikan, null);
  // Depo zemini depo sayılır; adı yoksa kod yazılır.
  const zemin = stokAkisSatiri(stok({ kaynak: { id: 23, kod: 'Z-01', ad: null, tur: 'depo_zemini', istasyonId: null } }));
  assert.deepEqual([zemin.nereden?.tur, zemin.nereden?.ad], ['depo', 'Z-01']);
});

test('4248 G2: istek ve teslim Malzeme satırıdır; red sorunlu, iptal geri alındı, bırakılan teslim "Taşındı"', () => {
  const istek = stokAkisSatiri(stok({ id: 'si1', tur: 'istek_acildi', durum: 'acik', kaynak: null, hedef: null, istasyon: { id: 4, ad: 'ORN-İst' } }));
  assert.deepEqual([istek.asama, istek.islem, istek.nereden?.tur, istek.nereye?.istasyonId, istek.istasyon?.id], ['malzeme', 'Malzeme istendi', 'depo', 4, 4]);
  const istasyondan = stokAkisSatiri(stok({ tur: 'istek_acildi', durum: 'acik', istasyon: { id: 4, ad: 'ORN-İst' }, kaynakIstasyon: { id: 5, ad: 'ORN-İst-2' } }));
  assert.deepEqual([istasyondan.nereden?.tur, istasyondan.nereden?.istasyonId], ['istasyon', 5]);
  const red = stokAkisSatiri(stok({ tur: 'istek_kapandi', durum: 'iptal', neden: 'ORN yok' }));
  assert.deepEqual([red.islem, red.sonuc], ['İstek reddedildi', 'reddedildi']);
  assert.equal(stokAkisSatiri(stok({ tur: 'istek_kapandi', durum: 'iptal' })).sonuc, 'geri_alindi');
  const teslim = stokAkisSatiri(stok({ tur: 'istek_kapandi', durum: 'teslim', miktar: '3', karsilanan: '2.000' }));
  assert.deepEqual([teslim.islem, teslim.giren?.miktar], ['İstek teslim edildi', '2.000']);
  assert.equal(stokAkisSatiri(stok({ tur: 'teslim_gonderildi', durum: 'yolda' })).islem, 'Teslim gönderildi');
  assert.equal(stokAkisSatiri(stok({ tur: 'teslim_gonderildi', durum: 'teslim' })).islem, 'Taşındı');
  const tred = stokAkisSatiri(stok({ tur: 'teslim_kapandi', durum: 'red', neden: 'ORN hasarlı' }));
  assert.deepEqual([tred.islem, tred.sonuc, tred.neden], ['Teslim reddedildi', 'reddedildi', 'ORN hasarlı']);
  assert.equal(stokAkisSatiri(stok({ tur: 'teslim_kapandi', durum: 'iptal' })).sonuc, 'geri_alindi');
});

test('4248 G5: üretim satırında Nereden açık isteğin kaynağı, yoksa durduğu konum (adımın istasyonu rota); Nereye teslimin hedefi', () => {
  const satir = akisSatiri(kaynak({}), ILETILER);
  const istKonum = { id: 20, kod: 'IST-4', ad: 'ORN-İst', tur: 'istasyon', istasyonId: 4 };
  const sonraki = { id: 21, kod: 'IST-6', ad: 'ORN-İst 2', tur: 'istasyon', istasyonId: 6 };
  const o: AdimYerGirdisi = {
    giren: { malzemeId: 7, ad: 'ORN-HM', miktar: '2', birim: 'adet' }, nereden: istKonum, neredenIstek: null, nereye: istKonum, nereyeTeslim: null, istasyonKonumId: 20,
  };
  const R = { girisKonumId: 20, nereyeKonumId: 21 };
  const yalin = adimYerleri(satir, o, 5, R);
  assert.deepEqual([yalin.giren?.malzemeId, yalin.cikan, yalin.nereden?.konumId, yalin.nereden?.rota, yalin.nereden?.islem], [7, 5, 20, true, null]);
  assert.deepEqual([yalin.nereye?.konumId, yalin.nereye?.rota, yalin.nereye?.islem], [20, false, null]);
  // 4338: rota Nereye'si istasyonun kendisiyse teslimsiz çıktı (istasyonda kalan) rota işaretlidir.
  assert.deepEqual([adimYerleri(satir, o, 5, { girisKonumId: 19, nereyeKonumId: 20 }).nereye?.rota], [true], 'istasyonda kalır rota');
  const istendi = adimYerleri(satir, { ...o, neredenIstek: { id: 8, durum: 'istendi', kaynakIstasyon: null } }, 5, R);
  assert.deepEqual([istendi.nereden?.tur, istendi.nereden?.ad, istendi.nereden?.islem], ['depo', 'Depo', { tur: 'istek', id: 8, durum: 'istendi', hareketId: null }]);
  const baskadan = adimYerleri(satir, { ...o, neredenIstek: { id: 9, durum: 'alindi', kaynakIstasyon: { id: 6, ad: 'ORN-İst 2' } } }, 5, R);
  assert.deepEqual([baskadan.nereden?.tur, baskadan.nereden?.istasyonId, baskadan.nereden?.islem?.durum], ['istasyon', 6, 'alindi']);
  const teslim = adimYerleri(satir, { ...o, nereye: sonraki, nereyeTeslim: { id: 11, durum: 'yolda', hareketId: 41 } }, 5, R);
  assert.deepEqual([teslim.nereye?.konumId, teslim.nereye?.rota, teslim.nereye?.islem], [21, true, { tur: 'teslim', id: 11, durum: 'yolda', hareketId: 41 }]);
  assert.equal(adimYerleri(satir, { ...o, nereye: sonraki, nereyeTeslim: { id: 11, durum: 'alindi', hareketId: 41 } }, 5, { girisKonumId: 20, nereyeKonumId: null }).nereye?.rota, false, 'son adımda rota yok');
  // 4248 R: rota işareti konuma göre; giriş yeri ara alansa istasyondaki girdi rota dışı, çıkış yeri varsa sonraki istasyon rota dışı.
  const araAlan = { id: 30, kod: 'ARA-1', ad: 'ORN-Ara', tur: 'ara_alan', istasyonId: null };
  const R2 = { girisKonumId: 30, nereyeKonumId: 30 };
  assert.equal(adimYerleri(satir, o, 5, R2).nereden?.rota, false, 'istasyon giriş yeri değil');
  assert.equal(adimYerleri(satir, { ...o, nereden: araAlan }, 5, R2).nereden?.rota, true, 'giriş yeri rota');
  assert.equal(adimYerleri(satir, { ...o, nereye: sonraki, nereyeTeslim: { id: 11, durum: 'yolda', hareketId: 41 } }, 5, R2).nereye?.rota, false, 'çıkış yeri varken sonraki istasyon rota dışı');
  assert.equal(adimYerleri(satir, { ...o, nereye: araAlan, nereyeTeslim: { id: 11, durum: 'yolda', hareketId: 41 } }, 5, R2).nereye?.rota, true, 'çıkış yeri rota');
  const bos = adimYerleri(satir, { giren: null, nereden: null, neredenIstek: null, nereye: null, nereyeTeslim: null, istasyonKonumId: null }, null, { girisKonumId: null, nereyeKonumId: null });
  assert.deepEqual([bos.giren, bos.nereden, bos.cikan, bos.nereye], [null, null, null, null]);
});

test('4248 G1: aşama satırı; madde adı ekrandaki adla, bilinmeyen madde kodu olduğu gibi; firmasız fasonda yer "Fason firması"', () => {
  const k = (ek: Partial<AsamaAkisKaynagi>): AsamaAkisKaynagi => ({
    id: 'h1', tur: 'hazirlik_onay', zaman: '2026-12-01T10:00:00.000Z', emir: { id: 1, no: 'UE-000001' }, parca: null, adim: null,
    istasyon: null, ureten: null, adet: null, hurda: null, madde: null, gerekce: null, firma: null, ...ek,
  });
  assert.equal(asamaAkisSatiri(k({ madde: 'ayna' })).neden, 'Ayna / pens / bağlama hazır', 'operasyona özgü madde sözleşmedeki adla');
  assert.equal(asamaAkisSatiri(k({ madde: 'talimat-okundu' })).neden, 'Talimat okundu');
  assert.equal(asamaAkisSatiri(k({ madde: 'ORN-yeni' })).neden, 'ORN-yeni');
  assert.equal(asamaAkisSatiri(k({ tur: 'kapanis_muaf', madde: 'ncr', gerekce: 'ORN' })).neden, 'Açık uygunsuzluk (NCR) yok · ORN');
  const bekletme = asamaAkisSatiri(k({ tur: 'emir_bekletildi', madde: 'musteri', gerekce: 'ORN not' }));
  assert.deepEqual([bekletme.asama, bekletme.islem, bekletme.neden], ['emir', 'Emir bekletildi', `${BEKLEME_NEDENI_ADLARI.musteri} · ORN not`]);
  const adet = asamaAkisSatiri(k({ tur: 'emir_adedi', adet: 12, hurda: 10, gerekce: 'ORN' }));
  assert.deepEqual([adet.islem, adet.neden, adet.saglam, adet.hurda], ['Emir adedi değişti', '10 → 12 adet · ORN', null, null], 'adet sayı sütununa girmez');
  const gidis = asamaAkisSatiri(k({ tur: 'fason_gidis', adet: 4 }));
  assert.deepEqual([gidis.asama, gidis.cikan, gidis.nereye?.tur, gidis.nereye?.ad, gidis.nereye?.firmaId, gidis.nereden], ['fason', 4, 'fason', 'Fason firması', null, null]);
  const donus = asamaAkisSatiri(k({ tur: 'fason_donus', adet: 4, hurda: 0, firma: { id: 7, ad: 'ORN Firma' } }));
  assert.deepEqual([donus.saglam, donus.hurda, donus.cikan, donus.nereden?.ad, donus.nereye], [4, 0, null, 'ORN Firma', null]);
  assert.deepEqual([asamaAkisSatiri(k({ tur: 'kapanis_mudur_ret' })).sonuc, asamaAkisSatiri(k({ tur: 'kapanis_tamamlandi' })).sonuc], ['reddedildi', 'yazildi']);
  assert.equal(asamaAkisSatiri(k({ tur: 'emir_acildi', adet: 5 })).neden, '5 adet');
  assert.equal(asamaAkisSatiri(k({ tur: 'emir_acildi', adet: 5 })).cikan, null, 'emrin adedi çıkan değildir');
});

test('4248 G1: her tür kendi aşaması, işlem adı ve sonucuyla', () => {
  const k = (tur: AsamaAkisKaynagi['tur']): AsamaAkisKaynagi => ({
    id: 'x', tur, zaman: '2026-12-01T10:00:00.000Z', emir: { id: 1, no: 'UE-000001' }, parca: null, adim: null,
    istasyon: null, ureten: null, adet: null, hurda: null, madde: null, gerekce: null, firma: null,
  });
  const beklenen: readonly (readonly [AsamaAkisKaynagi['tur'], string, string, string])[] = [
    ['emir_acildi', 'emir', 'Emir açıldı', 'yazildi'], ['emir_iptal', 'emir', 'Emir iptal edildi', 'yazildi'],
    ['hazirlik_onay', 'hazirlik', 'Hazırlık onaylandı', 'yazildi'], ['hazirlik_eksik', 'hazirlik', 'Hazırlık eksik işaretlendi', 'yazildi'],
    ['hazirlik_kaldir', 'hazirlik', 'Hazırlık onayı kaldırıldı', 'geri_alindi'],
    ['fason_gidis', 'fason', 'Fasona gönderildi', 'yazildi'], ['fason_donus', 'fason', 'Fasondan döndü', 'yazildi'],
    ['kapanis_kalite_onay', 'kapanis', 'Kalite onayı', 'yazildi'], ['kapanis_mudur_onay', 'kapanis', 'Müdür onayı', 'yazildi'],
    ['kapanis_kalite_ret', 'kapanis', 'Kalite geri çevirdi', 'reddedildi'], ['kapanis_mudur_ret', 'kapanis', 'Müdür geri çevirdi', 'reddedildi'],
    ['kapanis_muaf', 'kapanis', 'Madde muaf tutuldu', 'yazildi'], ['kapanis_tamamlandi', 'kapanis', 'Emir kapandı', 'yazildi'],
    ['kapanis_geri_acildi', 'kapanis', 'Emir geri açıldı', 'geri_alindi'],
    ['ilk_parca_onay', 'kalite', 'İlk parça onaylandı', 'yazildi'], ['ilk_parca_ret', 'kalite', 'İlk parça reddedildi', 'reddedildi'],
    ['numune_istendi', 'kalite', 'Numune istendi', 'yazildi'], ['numune_onay', 'kalite', 'Numune onaylandı', 'yazildi'],
    ['numune_ret', 'kalite', 'Numune reddedildi', 'reddedildi'], ['numune_sapma', 'kalite', 'Numune sapmayla kabul edildi', 'yazildi'],
    ['hatali_ayrildi', 'kalite', 'Hatalı parça ayrıldı', 'yazildi'], ['hatali_rework', 'kalite', 'Hatalı parça: yeniden işleme', 'yazildi'],
    ['hatali_hurda', 'kalite', 'Hatalı parça: hurda', 'yazildi'], ['hatali_red', 'kalite', 'Hatalı parça: red', 'reddedildi'],
    ['hatali_kabul', 'kalite', 'Hatalı parça: kabul', 'yazildi'], ['hatali_sartli_kabul', 'kalite', 'Hatalı parça: şartlı kabul', 'yazildi'],
  ];
  assert.deepEqual(beklenen.map(([tur]) => { const x = asamaAkisSatiri(k(tur)); return [tur, x.asama, x.islem, x.sonuc]; }), beklenen.map((b) => [...b]));
});

test('4248 G3: Kalite satırı; adet Neden sütununda (hatalı parça kararında da, sayı sütunu yok), numunede kritik ve balon sayısı, hatalı parçada neden adı', () => {
  const k = (ek: Partial<AsamaAkisKaynagi>): AsamaAkisKaynagi => ({
    id: 'k1', tur: 'ilk_parca_onay', zaman: '2026-12-01T10:00:00.000Z', emir: { id: 1, no: 'UE-000001' }, parca: null, adim: null,
    istasyon: null, ureten: null, adet: null, hurda: null, madde: null, gerekce: null, firma: null, ...ek,
  });
  assert.equal(asamaAkisSatiri(k({ adet: 2 })).neden, '2 adet');
  assert.equal(asamaAkisSatiri(k({ tur: 'numune_istendi', balon: 3, kritik: true, gerekce: 'ORN her 50' })).neden, 'Kritik · 3 balon · ORN her 50');
  assert.equal(asamaAkisSatiri(k({ tur: 'numune_istendi', balon: 1, kritik: false, gerekce: 'ORN' })).neden, '1 balon · ORN');
  assert.equal(asamaAkisSatiri(k({ tur: 'numune_onay', kritik: false })).neden, null);
  const ayrildi = asamaAkisSatiri(k({ tur: 'hatali_ayrildi', adet: 3, nedenAdi: 'ORN çapak', gerekce: 'ORN iz' }));
  assert.deepEqual([ayrildi.neden, ayrildi.saglam, ayrildi.hurda], ['3 adet · ORN çapak · ORN iz', null, null]);
  // Kaynak hurda adedi taşısa da karar satırı Hurda sütununa yazmaz: kararın hurda sayımı ayrı Üretim satırıdır (Risk G3).
  const hurda = asamaAkisSatiri(k({ tur: 'hatali_hurda', adet: 2, hurda: 2, gerekce: 'ORN not' }));
  assert.deepEqual([hurda.neden, hurda.hurda, hurda.saglam, hurda.cikan], ['2 adet · ORN not', null, null, null]);
  assert.equal(asamaAkisSatiri(k({ tur: 'hatali_rework', adet: 4, hurda: null })).hurda, null, 'yeniden işleme hurda değildir');
  assert.equal(asamaAkisSatiri(k({ tur: 'hatali_kabul', adet: 4 })).neden, '4 adet');
});

test('4248 G4: terminal yansıması satırı; sonuç eşlemesi, işlem adı, sayı yok, kaynak terminal', () => {
  const k = (ek: Partial<YansimaAkisKaynagi>): YansimaAkisKaynagi => ({
    id: 'ty1', tur: 'counts', sonuc: 'reddedildi', neden: 'ORN', zaman: '2026-12-01T10:00:00.000Z', emir: null, parca: null, makine: null,
    istasyon: null, ureten: null, ...ek,
  });
  const beklenen: readonly (readonly [YansimaAkisKaynagi['sonuc'], string])[] = [
    ['reddedildi', 'reddedildi'], ['eslenemedi', 'eslenemedi'], ['bekliyor', 'bekliyor'], ['hatali', 'eslenemedi'],
  ];
  assert.deepEqual(beklenen.map(([s]) => [s, yansimaAkisSatiri(k({ sonuc: s })).sonuc]), beklenen.map((b) => [...b]));
  assert.deepEqual(['counts', 'events', 'meas'].map((tur) => yansimaAkisSatiri(k({ tur })).islem), ['Terminal sayımı', 'Terminal olayı', 'Terminal kaydı']);
  const x = yansimaAkisSatiri(k({}));
  assert.deepEqual([x.asama, x.kaynak, x.saglam, x.hurda, x.cikan, x.neden], ['uretim', 'terminal', null, null, null, 'ORN']);
});

test('4248 G4: SmartES hareketi satırı; durum eşlemesi, neden, işlem adı, sayı yok, kaynak smartes', () => {
  const k = (ek: Partial<SmartesAkisKaynagi>): SmartesAkisKaynagi => ({
    id: 'sh1-1', tur: 'baslat', durum: 'bekliyor', durusEslenmemis: false, aktiviteAdi: 'ORN-DURUS', smartesKullanici: 'ORN-KULLANICI',
    zaman: '2026-12-01T10:00:00.000Z', emir: null, parca: null, adim: null, makine: null, istasyon: null, ureten: null, ...ek,
  });
  const durumlar: readonly SmartesAkisKaynagi['durum'][] = ['kisi-bekliyor', 'hata', 'inceleme', 'yazildi', 'bekliyor'];
  assert.deepEqual(durumlar.map((d) => { const x = smartesAkisSatiri(k({ durum: d })); return [d, x.sonuc, x.neden]; }), [
    ['kisi-bekliyor', 'eslenemedi', 'SmartES kullanıcısı CORE kişisine eşlenmedi: ORN-KULLANICI'],
    ['hata', 'reddedildi', 'CORE bu hareketi yazamadı; SmartES ekranından yeniden deneyin'],
    ['inceleme', 'bekliyor', "SmartES'te zamanı değişti; CORE kaydı değişmedi"],
    ['yazildi', 'eslenemedi', 'Duruş nedeni eşlenmedi: ORN-DURUS'],
    ['bekliyor', 'bekliyor', null],
  ]);
  assert.equal(smartesAkisSatiri(k({ durum: 'kisi-bekliyor', smartesKullanici: null })).neden, 'SmartES kullanıcısı CORE kişisine eşlenmedi');
  assert.deepEqual(['baslat', 'duraklat', 'bitir', 'bilinmez'].map((tur) => smartesAkisSatiri(k({ tur })).islem), ['Başlatıldı', 'Duraklatıldı', 'Bitirildi', 'SmartES hareketi']);
  const x = smartesAkisSatiri(k({}));
  assert.deepEqual([x.asama, x.kaynak, x.saglam, x.hurda, x.cikan, x.giren], ['uretim', 'smartes', null, null, null, null]);
});

test('4277 D4: yazılamayan SmartES sayımı; reddedilen Reddedildi, eşleme bekleyen Eşlenemedi, neden türü ve adet, sayı sütunu yok', () => {
  const k = (ek: Partial<SmartesSayimAkisKaynagi>): SmartesSayimAkisKaynagi => ({
    id: 'so1', tur: 'saglam', adet: 5, hataMi: true, neden: 'adim-calismiyor', smartesKullanici: 'ORN-KULLANICI', fireAdi: 'ORN-FIRE',
    zaman: '2026-12-01T10:00:00.000Z', emir: null, parca: null, adim: null, makine: null, istasyon: null, ...ek,
  });
  assert.deepEqual([
    k({}), k({ neden: 'emir-kapali', adet: -1 }), k({ neden: 'diger' }), k({ hataMi: false, neden: 'kisi-eslenmedi' }),
    k({ hataMi: false, neden: 'fire-eslenmedi', tur: 'hurda', adet: 2 }), k({ neden: 'eksi-fire', tur: 'hatali', adet: -1 }), k({ hataMi: false, neden: 'kisi-eslenmedi', smartesKullanici: null }),
  ].map((x) => { const y = smartesSayimAkisSatiri(x); return [y.islem, y.sonuc, y.neden]; }), [
    ['Sayım', 'reddedildi', 'SmartES kaydı: yazılamadı · adım çalışmıyor · 5 adet'],
    ['Sayım', 'reddedildi', 'SmartES kaydı: yazılamadı · emir kapalı · -1 adet'],
    ['Sayım', 'reddedildi', 'SmartES kaydı: yazılamadı · CORE kaydı reddetti · 5 adet'],
    ['Sayım', 'eslenemedi', 'SmartES kaydı: yazılamadı · SmartES kullanıcısı CORE kişisine eşlenmedi: ORN-KULLANICI · 5 adet'],
    ['Hurda', 'eslenemedi', 'SmartES kaydı: yazılamadı · Fire adı eşlenmedi: ORN-FIRE · 2 adet'],
    ['Hatalı parça', 'reddedildi', 'SmartES kaydı: yazılamadı · azalan fire geri alınmaz, kaydı reddedin · -1 adet'],
    ['Sayım', 'eslenemedi', 'SmartES kaydı: yazılamadı · SmartES kullanıcısı CORE kişisine eşlenmedi · 5 adet'],
  ]);
  assert.deepEqual(['sayim-duzeltme', 'red', 'bilinmez'].map((tur) => smartesSayimAkisSatiri(k({ tur })).islem), ['Sayım düzeltmesi', 'Fire', 'Sayım']);
  const x = smartesSayimAkisSatiri(k({}));
  assert.deepEqual([x.asama, x.kaynak, x.saglam, x.hurda, x.ureten, x.giren, x.cikan], ['uretim', 'smartes', null, null, null, null, null]);
});

test('4248 G4c: Gönderim satırı; yayında Terminale gönderildi, değilse Paket geri çekildi; Yazıldı, sayı ve kaynak yok', () => {
  const k = { id: 'py1', zaman: '2026-12-01T10:00:00.000Z', emir: null, parca: null, adim: null, istasyon: null, ureten: null };
  assert.deepEqual([true, false].map((yayinda) => gonderimAkisSatiri({ ...k, yayinda }).islem), ['Terminale gönderildi', 'Paket geri çekildi']);
  const x = gonderimAkisSatiri({ ...k, yayinda: true });
  assert.deepEqual([x.asama, x.sonuc, x.kaynak, x.saglam, x.hurda, x.cikan, x.makine], ['gonderim', 'yazildi', null, null, null, null, null]);
});

test('4248 G6: aşılan engel satırı: eylem İşlem, kural ve kip Neden\'de; tanınmayan kod kendisiyle; boş engel metni yazılmaz; sayı ve süre yok', () => {
  const k = (o: Partial<KuralGecisiAkisKaynagi>): KuralGecisiAkisKaynagi => ({
    id: 'kg1', zaman: '2026-12-07T08:00:00.000Z', kural: 'makine-ayrimi', kip: 'sor', eylem: 'baslat', gerekce: 'ORN tezgah bos', ayrinti: 'ORN engel metni',
    emir: { id: 1, no: 'ORN-UE-1' }, parca: null, adim: null, makine: null, istasyon: null, ureten: { id: 2, ad: 'ORN Operatör' }, ...o,
  });
  const sor = kuralGecisiAkisSatiri(k({}));
  assert.deepEqual([sor.asama, sor.islem, sor.sonuc, sor.kaynak, sor.sahip], ['uretim', 'Başlatma', 'engel_asildi', 'terminal', null]);
  assert.equal(sor.neden, 'Makine başka işe ayrılmış · Gerekçeyle geçti · Gerekçe: ORN tezgah bos · ORN engel metni');
  assert.deepEqual([sor.saglam, sor.hurda, sor.baslangic, sor.bitis, sor.sureDk, sor.giren, sor.nereye], [null, null, null, null, null, null, null]);
  assert.equal(kuralGecisiAkisSatiri(k({ kural: 'yeni-kural', kip: 'alisma', eylem: 'yeni', gerekce: null, ayrinti: '  ' })).neden, 'yeni-kural · Alışma kipi');
  assert.equal(kuralGecisiAkisSatiri(k({ eylem: 'yeni' })).islem, 'Terminal komutu');
  for (const [eylem, ad] of [['devam', 'Devam'], ['devral', 'Devralma'], ['katil', 'Katılma'], ['sayim', 'Sayım'], ['bitir', 'Bitirme'], ['durus', 'Duruş'], ['hurda', 'Hurda']]) {
    assert.equal(kuralGecisiAkisSatiri(k({ eylem })).islem, ad);
  }
  // 4273: defterdeki her kural kodu terminal penceresi, Terminal kuralları sayfası ve geçilen kurallar listesiyle aynı adı taşır.
  for (const kural of GECIS_DEFTERI_KURALLARI) {
    assert.equal(kuralGecisiAkisSatiri(k({ kural, kip: 'gec', gerekce: null, ayrinti: '' })).neden, `${GECIS_KURALI_ADI[kural]} · Uyarıyla geçti`, kural);
  }
  assert.equal(GECIS_KURALI_ADI['cnc-kurulumu'], 'NC program eksik');
  assert.equal(akisiSuz([sor], { sorunlu: true }).satirlar.length, 0, 'aşılan engel sorunlu değil');
  // 4275 D2: elle girişte Uyarıyla geçilen engel Elle kaynağıdır; kip adı terminalinkinden ayrıdır (Risk e6).
  const elle = kuralGecisiAkisSatiri(k({ kural: 'makine-dolu', kip: 'elle', gerekce: null, ayrinti: 'ORN çakışma. Üreten: ORN Operatör.' }));
  assert.deepEqual([elle.kaynak, elle.sonuc, elle.neden], ['elle', 'engel_asildi', 'Makine o saatte dolu · Elle girişte uyarıyla geçti · ORN çakışma. Üreten: ORN Operatör.']);
  assert.equal(akisiSuz([sor, elle], { sorunlu: false, kaynak: 'elle' }).satirlar.length, 1, 'Elle süzgecinde yalnız elle geçişi');
});

// 4500 D1 (T2): Malzeme/Stok satırının düzeltme bilgisi ve emirsiz işareti isteğe bağlıdır; alanı taşımayan eski satır şemadan geçer.
test('akış satırı şeması: stokDuzelt ve emirsiz isteğe bağlı', async () => {
  const { uretimAkisiSatiri } = await import('#paylasilan/sozlesme/uretim-akisi.ts');
  const eski = akisSatiri(kaynak({}), ILETILER);
  assert.equal(uretimAkisiSatiri.safeParse(eski).success, true);
  const yeni = { ...eski, emir: null, emirsiz: true, stokDuzelt: { tur: 'hareket', id: 7, eylemler: ['nereye', 'geri_al'], engel: null, kapanisKilitli: false } };
  assert.equal(uretimAkisiSatiri.safeParse(yeni).success, true);
  assert.equal(uretimAkisiSatiri.safeParse({ ...yeni, stokDuzelt: { ...yeni.stokDuzelt, eylemler: ['sil'] } }).success, false);
  assert.equal(uretimAkisiSatiri.safeParse({ ...yeni, emirsiz: false }).success, false);
});

// 4500 D2: emirsiz stok satırı Emir'de "Emirsiz" yazar ve süzgeçte bulunur; düzeltme bilgisi satıra taşınır. Kapanışı tamamlanan emrin
// düzeltilebilir satırı kapanış nedeniyle kilitli (kapanisKilitli); emirsiz satır kilitlenmez, zaten düzeltilemeyen satırın nedeni kalır.
test('4500 D2 (T7): emirsiz satır Emir sütununda "Emirsiz"; süzgeç yalnız emirsizi verir, emir no süzgeci emirsizi vermez', () => {
  const emirsiz = stokAkisSatiri(stok({ id: 'sh2', emir: null, emirsiz: true }));
  const emirli = stokAkisSatiri(stok({ id: 'sh3' }));
  assert.equal(emirsiz.emirsiz, true);
  assert.equal(emirli.emirsiz, undefined);
  assert.equal(akisSutunMetni(emirsiz, 'emir'), 'Emirsiz');
  const suz = (q: Record<string, string>) => akisiSuz([emirsiz, emirli], { sorunlu: false, ...q }).satirlar.map((x) => x.id);
  assert.deepEqual(suz({ s_emir: 'emirsiz' }), ['sh2']);
  assert.deepEqual(suz({ s_emir: 'UE-0' }), ['sh3']);
});

test('4500 D2: düzeltme bilgisi satırda; kapanış kilidi yalnız düzeltilebilir satırı kilitler', () => {
  const d = { tur: 'hareket' as const, id: 7, eylemler: ['nereye', 'nereden', 'miktar', 'geri_al'] as const, engel: null };
  assert.deepEqual(stokDuzeltmesi({ ...d, eylemler: [...d.eylemler] }, null), { ...d, eylemler: [...d.eylemler], kapanisKilitli: false });
  assert.deepEqual(stokDuzeltmesi({ ...d, eylemler: [...d.eylemler] }, 'KILIT'), { tur: 'hareket', id: 7, eylemler: [], engel: 'KILIT', kapanisKilitli: true });
  assert.deepEqual(stokDuzeltmesi({ ...d, eylemler: [], engel: 'GERI' }, 'KILIT'), { tur: 'hareket', id: 7, eylemler: [], engel: 'GERI', kapanisKilitli: false });
  assert.equal(stokDuzeltmesi(null, 'KILIT'), null);
  const s = stokAkisSatiri(stok({ duzelt: stokDuzeltmesi({ ...d, eylemler: [...d.eylemler] }, null) }));
  assert.deepEqual(s.stokDuzelt?.eylemler, ['nereye', 'nereden', 'miktar', 'geri_al']);
  assert.equal(stokAkisSatiri(stok({})).stokDuzelt, undefined);
});
