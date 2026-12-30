import { kodMatrisi } from './kod-matrisi.ts';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TUR_TASARIMLARI } from '#paylasilan/etiket-sabitleri.ts';
import { agAraliklariniCoz } from '#paylasilan/ag-araligi.ts';
import { cm1Coz, kimlikKodu } from '#paylasilan/etiket-kodu.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import { KOD_KENAR_MODUL, SABLON_TURLERI, SATIR_ARALIGI, type Sablon } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { yaziciAgiOku } from './ag.ts';
import { seritEni } from './kod-yaz.ts';
import { KOD_ALTI_EN_KUCUK_YAZI, KOD_MODUL_EN_AZ_MM, YAZI_EN_AZ_MM, enKucukOlcu, kopyaDegerleri, okunurluk, olcekle, kodAltiYeri, kodModulu } from './kurallar.ts';
import { basilmamaIletisi, BEKLEYEN_GUN, HATALI_KARAR_SIMGESI, KALITE_KARAR_SIMGESI, REFAKAT_ADIM_SAYISI, REFAKAT_ALT_CIZGI, REFAKAT_CIKIS_SATIRI, bekleyenBaslangici, bekleyenSirasi, kaliteBekleyenleri, kaliteDurumDegerleri, hataliBekleyenleri, hataliEtiketHalleri, malKabulBekleyenleri, refakatBekleyenleri, cikmadiIsaretlenebilir, defterKayitTuru, defterTuru, teslimBekleyenleri, teslimDegerleri, uretimEtiketiDegerleri } from './kurallar.ts';
import { malzemeKartiBekleyenleri, malzemeKartiKagidi, malzemeKartiDegerleri, alanDegeri, baskiEngeli, dogrudanBaskiDurumu, indirmeEngeli, istasyonDegerleri, kayitUyumHatasi, konumDegerleri, lotDegerleri, kayitSablonTuru, malzemeDegerleri, metinGenisligi, noktaya, rafDegerleri, refakatDegerleri, refakatPartisiDegerleri, toplamEtiketHatasi, yaziciAdresHatasi, kodDikdortgenleri, sablonHatalari, sadelestir, SATIR_BASI, satirlaraBol, sigdirilmisYazi, yerlesim } from './kurallar.ts';
import { BUYUK_KODLU_TABANLAR, DAR_BASMA_ILETISI, basimIzi, darAtlamaEngeli, darBasmaEngeli, darCikmadiEngeli } from './kurallar.ts';
import { ALANLAR, HAZIR_SABLONLAR, ORNEK_DEGERLER } from './sablonlar.ts';
import { gkkSonucu, malzemeBandi, malzemeEtiketiDegerleri, type MalzemeEtiketiGirdisi, type MalzemeGirisOzeti } from './kurallar.ts';
import { DENEME_KOD_SAYFALARI, DENEME_TURKCE, kodSayfasinda, pplb, pplbDenemesi, pplbKacir, pplbYaziSecimi, zpl, zplKacir } from './yazici-dili.ts';
import { komutBaytlari } from '#paylasilan/etiket-sabitleri.ts';
import { ETIKET_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/etiket-merkezi.ts';

// Basım anı kartta yalnız gün olarak çıkar; sabit an saatin kart değerine sızmadığını gösterir (4155).
const BASIM = new Date('2026-10-19T09:00:00+03:00');

const sablon = (ogeler: Sablon['ogeler'], genislik = 50, yukseklik = 25): Sablon => ({ anahtar: 't', ad: 'T', tur: 'malzeme', genislik, yukseklik, ogeler });
const metin = (alan: string, x = 1, y = 1, genislik = 40, yukseklik = 5, yaziMm = 3) => ({ tur: 'metin' as const, x, y, genislik, yukseklik, yaziMm, kalin: false, alan });

// Sabit basım günü (tesis günü 19.10.2026): kodlardaki BT alanı 261019 olur.
const B = new Date('2026-10-18T22:30:00.000Z');
// Özet kodun (CM1) ilk alanı eskiden basılan önekli kimliktir.
const kimlik = (veri: string): string => { const o = cm1Coz(veri); return o === null ? veri : kimlikKodu(o); };

describe('etiket-merkezi kuralları', () => {
  test('EM-1: hazır şablonların hepsi etiketin içinde kalır; taşan öğe ve kutusundan büyük yazı reddedilir', () => {
    for (const s of HAZIR_SABLONLAR) assert.deepEqual(sablonHatalari(s), [], s.anahtar);
    assert.deepEqual(sablonHatalari(sablon([metin('ad', 20, 1, 31)])), ['1. öğe etiketin dışına taşıyor.']);
    assert.deepEqual(sablonHatalari(sablon([{ tur: 'kod', x: 10, y: 5, boyut: 21, alan: 'qr' }])), ['1. öğe etiketin dışına taşıyor.']);
    assert.deepEqual(sablonHatalari(sablon([metin('ad', 1, 1, 40, 2, 3)])), ['1. öğenin yazısı kutusundan büyük.']);
  });

  test('EM-37: özel ölçüde tasarım orantılı ölçeklenir ve ortalanır; QR kare kalır, öğeler etiketin içinde kalır, dolu kutu dolu kalır', () => {
    const t = sablon([{ tur: 'kod', x: 0, y: 0, boyut: 25, alan: 'qr' }, metin('ad', 25, 0, 25, 5, 4), { tur: 'kutu', x: 25, y: 10, genislik: 25, yukseklik: 5, kalinlik: 5 }], 50, 25);
    const { sablon: o, olcek } = olcekle(t, { genislik: 60, yukseklik: 40 });
    assert.equal(olcek, 1.2);
    assert.equal(o.genislik, 60);
    assert.equal(o.yukseklik, 40);
    const [q, m, k] = o.ogeler;
    // 50x25 tasarım 1,2 ile 60x30 olur; dikeyde 5 mm boşluk iki yana: y = 5.
    assert.ok(q?.tur === 'kod' && q.x === 0 && q.y === 5 && q.boyut === 30);
    assert.ok(m?.tur === 'metin' && m.x === 30 && m.yaziMm === 4.8 && m.genislik === 30);
    assert.ok(k?.tur === 'kutu' && k.kalinlik === k.yukseklik);
    for (const h of HAZIR_SABLONLAR) {
      for (const olcu of [{ genislik: 40, yukseklik: 30 }, { genislik: 100, yukseklik: 100 }, { genislik: 110, yukseklik: 300 }]) {
        assert.deepEqual(sablonHatalari(olcekle(h, olcu).sablon), [], `${h.anahtar} ${olcu.genislik}x${olcu.yukseklik}`);
      }
    }
    // Yazıcı dili ölçekle incelen çizgiyi en az bir noktayla basar.
    const ince = olcekle(sablon([{ tur: 'kutu', x: 0, y: 10, genislik: 50, yukseklik: 0.3, kalinlik: 0.3 }]), { genislik: 20, yukseklik: 10 }).sablon;
    assert.match(zpl({ genislik: 20, yukseklik: 10, ogeler: yerlesim(ince, {}, false), dpi: 203, adet: 1 }), /\^GB160,1,1\^FS/);
  });

  test('EM-38: QR karesi ya da yazı sınırın altına düşerse basılmaz ve en küçük ölçü söylenir; sınıra yakınsa uyarı verilir', () => {
    const lot = HAZIR_SABLONLAR.find((h) => h.anahtar === 'lot-100x50')!;
    const enKucuk = enKucukOlcu(lot, yerlesim(lot, ORNEK_DEGERLER.lot, false));
    // En küçük ölçüde engel yoktur, biraz altında vardır.
    const sinirda = olcekle(lot, enKucuk).sablon;
    assert.equal(okunurluk(sinirda, yerlesim(sinirda, ORNEK_DEGERLER.lot, false), enKucuk).engel, null);
    const kucuk = olcekle(lot, { genislik: 40, yukseklik: 20 }).sablon;
    const sonuc = okunurluk(kucuk, yerlesim(kucuk, ORNEK_DEGERLER.lot, false), enKucuk);
    assert.match(sonuc.engel ?? '', new RegExp(`en küçük ölçü ${enKucuk.genislik}x${enKucuk.yukseklik} mm`));
    // 1:1 hazır şablonda engel ve uyarı yoktur.
    assert.deepEqual(okunurluk(lot, yerlesim(lot, ORNEK_DEGERLER.lot, false), enKucuk), { engel: null, uyarilar: [] });
    // 60x40: yazı 1 ile 1,5 mm arasında: uyarı, engel yok.
    const orta = olcekle(lot, { genislik: 60, yukseklik: 40 }).sablon;
    const u = okunurluk(orta, yerlesim(orta, ORNEK_DEGERLER.lot, false), enKucuk);
    assert.equal(u.engel, null);
    assert.ok(u.uyarilar.some((x) => x.startsWith('En küçük yazı')));
    // QR karesi: boyut / (modül + iki kenar).
    const q = yerlesim(sablon([{ tur: 'kod', x: 0, y: 0, boyut: 10, alan: '=A' }]), {}, false)[0];
    assert.ok(q?.tur === 'kod' && Math.abs(kodModulu(q) - 10 / (q.kareler.length + 2 * KOD_KENAR_MODUL)) < 1e-9);
    assert.ok(KOD_MODUL_EN_AZ_MM > 0 && YAZI_EN_AZ_MM > 0);
  });

  test('EM-34 (2885-1 a): QR\'ın metni QR\'ın altına basılır ve elle girişte aynı kod çözülür; yer varsa QR küçülmez, yoksa kendi kutusunda küçülür', () => {
    const qr = { tur: 'kod' as const, x: 2, y: 2, boyut: 20, alan: 'qr' };
    const [q, yazi] = yerlesim(sablon([qr], 50, 25), { qr: 'LOC:A01-02-3' }, false);
    assert.ok(q?.tur === 'kod' && q.boyut === 20 && q.x === 2);
    assert.ok(yazi?.tur === 'metin');
    assert.deepEqual(yazi.satirlar, ['LOC:A01-02-3']);
    assert.ok(yazi.y >= 22 && yazi.y + yazi.yaziMm <= 25 && yazi.yaziMm >= KOD_ALTI_EN_KUCUK_YAZI);
    assert.deepEqual(kodTuru(yazi.satirlar.join('')), { tur: 'konum', deger: 'A01-02-3' });
    // Altında başka öğe varsa yazı ona binmez: QR kutusunun içinde küçülür, yazı kutunun içinde kalır.
    const dolu = yerlesim(sablon([qr, metin('ad', 2, 22.2, 20, 2, 1.8)], 50, 25), { qr: 'LOC:A01-02-3', ad: 'x' }, false);
    const [q2, y2] = dolu;
    assert.ok(q2?.tur === 'kod' && q2.boyut < 20 && q2.boyut >= 20 - 2.5 && q2.y === 2);
    assert.ok(y2?.tur === 'metin' && y2.satirlar.join('') === 'LOC:A01-02-3' && y2.y + y2.yaziMm <= 22 + 1e-9);
    // 3758 b: dar etikette (50x25) şeride sığmayan uzun kod 1,8 mm'ye iner, yine sığmazsa kesilmeden iki satıra geçer.
    const dar = HAZIR_SABLONLAR.find((x) => x.anahtar === 'konum-50x25');
    assert.ok(dar);
    const uzunKod = 'LOC:ABCDEFGHIJ-123456789';
    const darYerlesim = yerlesim(dar, { ...ORNEK_DEGERLER.konum, qr: uzunKod }, false).filter((o) => o.tur === 'metin' && o.mono === true);
    assert.ok(darYerlesim.length === 2 && darYerlesim.every((o) => o.tur === 'metin' && o.yaziMm >= 1.8 - 1e-9), 'iki satır, en az 1,8 mm');
    assert.equal(darYerlesim.map((o) => (o.tur === 'metin' ? o.satirlar.join('') : '')).join(''), uzunKod);
    // Yasak: QR'sız (boş değer) etikete kod yazılmaz.
    assert.equal(yerlesim(sablon([qr], 50, 25), { qr: null }, false).length, 0);
    // Bütün hazır şablonlarda kod QR'ın altında, etiketin ve QR kutusunun ya da altındaki boş yerin içinde.
    for (const s of HAZIR_SABLONLAR) {
      const kutu = s.ogeler.find((o) => o.tur === 'kod');
      assert.ok(kutu?.tur === 'kod', s.anahtar);
      const y = yerlesim(s, ORNEK_DEGERLER[s.tur], false);
      const i = y.findIndex((o) => o.tur === 'kod');
      const k = y[i];
      // 3758 b: şeritte kodun üstünde "KOD" başlığı olur (dar etikette yok), kod gruplu ve gerekirse iki satırdır.
      const sonra = y.slice(i + 1);
      const basligi = sonra[0]?.tur === 'metin' && sonra[0].satirlar.join('') === 'KOD' ? 1 : 0;
      const ilk = sonra[basligi];
      const bitis = sonra.findIndex((o, j) => j > basligi && !(o.tur === 'metin' && o.mono === true));
      const satirlar = ilk?.tur === 'metin' && ilk.mono === true ? sonra.slice(basligi, bitis < 0 ? undefined : bitis) : [ilk];
      const son = satirlar.at(-1);
      const basilan = satirlar.map((o) => (o?.tur === 'metin' ? o.satirlar.join('') : '')).join('');
      assert.ok(k?.tur === 'kod' && ilk?.tur === 'metin' && son?.tur === 'metin', s.anahtar);
      assert.deepEqual(kodTuru(basilan), kodTuru(kimlik(k.veri)), s.anahtar);
      assert.ok(ilk.y >= k.y + k.boyut && son.y + son.yaziMm * (son.satirlar.length - 1) * SATIR_ARALIGI + son.yaziMm <= kutu.y + kutu.boyut + Math.max(0, kodAltiYeri(s, kutu)) + 0.15 + 1e-9, s.anahtar);
      assert.ok(k.boyut >= kutu.boyut - 2.5, s.anahtar);
    }
  });

  test('2922 a: istasyon etiketi yer etiketinin teslim yeri boyudur; anahtar, tür ve QR (LOC) değişmez', () => {
    const yer = HAZIR_SABLONLAR.filter((s) => (s.tur === 'konum' || s.tur === 'istasyon') && s.yerlesim === 'serit').map((s) => [s.anahtar, s.ad, s.tur]);
    assert.deepEqual(yer, [['konum-100x100', 'Yer 100x100', 'konum'], ['istasyon-100x100', 'Yer 100x100 · Teslim yeri', 'istasyon'], ['konum-50x25', 'Yer 50x25', 'konum'], ['konum-100x50', 'Yer 100x50', 'konum'], ['istasyon-100x50', 'Yer 100x50 · Teslim yeri', 'istasyon']]);
    const istasyon = HAZIR_SABLONLAR.find((s) => s.anahtar === 'istasyon-100x50')!;
    const metinler = istasyon.ogeler.flatMap((o) => (o.tur === 'metin' && o.alan.startsWith('=') ? [o.alan.slice(1)] : []));
    assert.ok(metinler.filter((m) => m === 'TESLİM YERİ').length === 2, metinler.join(', '));
    assert.ok(istasyon.ogeler.some((o) => o.tur === 'kod' && o.alan === 'qr'));
  });

  test('2922 a: yer etiketlerinin sabit yazıları örnek değerlerle kesilmeden basılır', () => {
    for (const s of HAZIR_SABLONLAR.filter((x) => x.tur === 'konum' || x.tur === 'istasyon')) {
      const kesik = yerlesim(s, ORNEK_DEGERLER[s.tur], false).flatMap((o) => (o.tur === 'metin' ? o.satirlar.filter((x) => x.endsWith('...')) : []));
      assert.deepEqual(kesik, [], s.anahtar);
    }
  });

  test('EM-2: milimetre yazıcı noktasına yuvarlanır', () => {
    assert.equal(noktaya(25.4, 203), 203);
    assert.equal(noktaya(100, 203), 799);
    assert.equal(noktaya(1, 203), 8);
    assert.equal(noktaya(1, 300), 12);
  });

  test('EM-3: sadeleştirme yalnız Türkçe harfleri çevirir, QR içeriğine dokunmaz', () => {
    assert.equal(sadelestir('Çağ İş Öğün şüphe ı'), 'Cag Is Ogun suphe i');
    const [yazi, qr] = yerlesim(sablon([metin('ad'), { tur: 'kod', x: 25, y: 1, boyut: 23, alan: 'qr' }]), { ad: 'Şaft', qr: 'MLZ:7' }, true);
    assert.equal(yazi?.tur === 'metin' && yazi.satirlar[0], 'Saft');
    assert.equal(qr?.tur === 'kod' && qr.veri, 'MLZ:7');
  });

  test('EM-4: değeri olmayan alan basılmaz; "=" ile başlayan alan sabit metindir', () => {
    assert.equal(alanDegeri('kod', { kod: null }), null);
    assert.equal(alanDegeri('kod', { kod: '  ' }), null);
    assert.equal(alanDegeri('kod', {}), null);
    assert.equal(alanDegeri('=SABİT', {}), 'SABİT');
    const ogeler = yerlesim(sablon([metin('kod'), metin('ad', 1, 8)]), { kod: null, ad: 'Var' }, false);
    assert.deepEqual(ogeler.map((o) => o.tur === 'metin' && o.satirlar), [['Var']]);
  });

  test('EM-5: ZPL alanında ^, ~ ve _ kaçırılır; kullanıcı metni komut açamaz', () => {
    assert.equal(zplKacir('a^XZ~JA_b'), 'a_5EXZ_7EJA_5Fb');
    const komut = zpl({ genislik: 50, yukseklik: 25, dpi: 203, adet: 1, ogeler: yerlesim(sablon([metin('ad')]), { ad: 'x^XZ^XA~JR' }, false) });
    assert.equal(komut.match(/\^XZ/g)?.length, 1);
    assert.equal(komut.match(/\^XA/g)?.length, 1);
    assert.equal(komut.includes('~JR'), false);
  });

  test('EM-6: PPLB metninde tırnak ve ters bölü kaçırılır, satır sonu atılır', () => {
    assert.equal(pplbKacir('a"b\\c'), 'a\\"b\\\\c');
    const komut = pplb({ genislik: 50, yukseklik: 25, dpi: 203, adet: 1, ogeler: yerlesim(sablon([metin('ad')]), { ad: 'x"\nP99\n' }, false) });
    assert.equal(komut.split('\n').filter((s) => s.startsWith('P')).join('|'), 'P1');
    assert.match(komut, /^A8,8,0,\d,\d,\d,N,"x\\" P99"$/m);
  });

  test('EM-7: örnek QR içerikleri kod sözlüğünde şablon türünün kaydına çözülür', () => {
    const beklenen = { konum: 'konum', raf: 'raf', malzeme: 'malzeme', lot: 'lot', refakat: 'uretim-emri', istasyon: 'konum', 'kalite-durum': 'lot', 'hatali-parca': 'uretim-emri', 'sevk-koli': 'uretim-emri', teslim: 'teslim', deneme: 'lot' } as const;
    for (const [tur, degerler] of Object.entries(ORNEK_DEGERLER)) {
      assert.equal(kodTuru(degerler.qr ?? '').tur, beklenen[tur as keyof typeof beklenen], tur);
    }
  });

  test('QR kutuları matrisin koyu modüllerini birebir kaplar', () => {
    const kareler = kodMatrisi('LOC:A01-02-3');
    const geri = kareler.map((s) => s.map(() => false));
    for (const d of kodDikdortgenleri(kareler, 0, 0, 1)) {
      for (let x = d.x; x < d.x + d.genislik; x++) { const satir = geri[d.y - 2]; if (satir) satir[x - 2] = true; }
    }
    assert.deepEqual(geri, kareler);
  });

  test('metin sözcük sınırından bölünür; sığmayan satır üç noktayla kesilir', () => {
    assert.deepEqual(satirlaraBol('bir iki üç dört', 9, 10, 3), ['bir', 'ik...']);
    assert.deepEqual(satirlaraBol('bir iki üç', 18, 10, 3), ['bir iki üç']);
    assert.deepEqual(satirlaraBol('bir iki üç dört beş', 9, 3.6, 3), ['bi...']);
    // Kart #707: satır sonu zorunlu satır başıdır; sığmayan son satır yine kesilir ve sonraki adımla doldurulmaz.
    assert.deepEqual(satirlaraBol(`10 Torna${SATIR_BASI}20 Freze`, 18, 10, 3), ['10 Torna', '20 Freze']);
    assert.deepEqual(satirlaraBol(['a', 'b', 'c', 'd'].join(SATIR_BASI), 18, 7.2, 3), ['a', 'b...']);
    assert.deepEqual(satirlaraBol('10 Torna\n20 Freze', 36, 10, 3), ['10 Torna 20 Freze'], 'satır sonu satır başı değildir');
  });

  test('EM-39: sayı ile birimi satır sonunda ayrılmaz; öbek sığmıyorsa sözcüklerine bölünür', () => {
    assert.deepEqual(satirlaraBol('SALON1 · 12 bölme × 6 kat', 30, 20, 3), ['SALON1 ·', '12 bölme × 6 kat']);
    // "×" iki yanındaki sayı ve birimi tek öbekte tutar; kural olmasa satır "Raf 12 bölme ×" diye biterdi.
    assert.deepEqual(satirlaraBol('Raf 12 bölme × 6 kat', 32, 20, 3), ['Raf', '12 bölme × 6 kat']);
    assert.deepEqual(satirlaraBol('Toplam 1.250 kg kaldı', 25, 20, 3), ['Toplam', '1.250 kg', 'kaldı']);
    assert.deepEqual(satirlaraBol('12 bölme', 12, 20, 3), ['12', 'bölme'], 'tek başına sığmayan öbek ayrılır');
  });

  test('EM-39: satır genişliği harf başına ölçülür; geniş büyük harf kutudan taşmaz, kesilen satır kalan yer kadar dolar', () => {
    // 3 mm yazıda 0,6 oranla 20 mm'ye 11 harf sığardı; M kalın Archivo'da 0,87'dir, beşi sığar.
    assert.deepEqual(satirlaraBol('MMMMMMMMMM', 20, 3.6, 3, true), ['MMMMM...']);
    assert.ok(metinGenisligi('MMMMM...', 3, true) <= 20);
    assert.ok(metinGenisligi('MALZEME', 3.2, true) > metinGenisligi('MALZEME', 3.2, false));
    // Hiçbir harf 0,6'dan dar sayılmaz (PPLB sabit genişlikli yazıyı bu orana göre seçer); ölçülmemiş harf 1 sayılır.
    assert.equal(metinGenisligi('iiii', 1), 4 * 0.6);
    assert.equal(metinGenisligi('漢', 1), 1);
    // Kesilen son satır, sonraki satıra kalan sözcüklerle doldurulur: "Örnek uzun" değil, sığan kadarı.
    const kesik = satirlaraBol('Örnek uzun malzemeadıvetanımı', 30, 3.6, 3);
    assert.equal(kesik.length, 1);
    assert.ok(kesik[0]?.startsWith('Örnek uzun m') && kesik[0].endsWith('...'), 'yer varken "Örnek uzun..." diye erken kesilmez');
  });

  test('kutuya sığmayan metin önce küçülür (en çok %60); kod ortadan bölünmez', () => {
    // Yer 50x25'te kod 24,5 mm; 11 harflik kod küçülen yazıyla tek satırdır.
    const konum = HAZIR_SABLONLAR.find((s) => s.anahtar === 'konum-50x25');
    assert.ok(konum);
    const kod = yerlesim(konum, { qr: 'LOC:ORN-ZEMIN-1', kod: 'ORN-ZEMIN-1' }, false).find((o) => o.tur === 'metin' && o.satirlar.join('').startsWith('ORN'));
    assert.equal(kod?.tur === 'metin' && kod.satirlar.join('|'), 'ORN-ZEMIN-1');
    assert.equal(kod?.tur === 'metin' && kod.yaziMm < 4 && kod.yaziMm >= 4 * 0.6, true);
    assert.match(zpl({ genislik: 50, yukseklik: 25, dpi: 203, adet: 1, ogeler: konum ? yerlesim(konum, { kod: 'ORN-ZEMIN-1' }, false) : [] }), /\^FDORN-ZEMIN-1\^FS/);
    // Sığan kodun ve sığan boşluklu metnin boyu değişmez.
    assert.equal(sigdirilmisYazi('OA-1-01', 24, 5, 4), 4);
    assert.equal(sigdirilmisYazi('Örnek uzun malzeme adı', 30, 10, 4), 4);
    // Tek satırlık kutudaki boşluklu başlık da küçülür (simgenin altına girmez).
    assert.equal(sigdirilmisYazi('ÇOK UZUN BAŞLIK', 30, 3.6, 3, true), 2.8);
    // Hiçbir boyda sığmayan ad tasarım boyunda kesilir; kod en küçük boyda daha çok harfi görünüyorsa o boyda kalır.
    assert.equal(sigdirilmisYazi('Örnek çok uzun malzeme adı ve açıklaması', 24, 4, 4), 4);
    assert.equal(sigdirilmisYazi('ORN-DEPO-ZEMIN-0001-UZUN-KOD', 24, 5, 4), 2.4);
    // Tek satırlık kutudaki kod %60'ta da sığmıyorsa kesilmez, 1,5 mm sınırına kadar küçülür (Raf 50x25 kodu).
    const raf = HAZIR_SABLONLAR.find((s) => s.anahtar === 'raf-50x25');
    assert.ok(raf);
    const rafKod = yerlesim(raf, { kod: 'ORN-RAF-A12' }, false).find((o) => o.tur === 'metin' && o.satirlar.join('').startsWith('ORN'));
    assert.deepEqual(rafKod?.tur === 'metin' && rafKod.satirlar, ['ORN-RAF-A12']);
    assert.deepEqual(satirlaraBol('ORN-DEPO-ZEMIN-0001', 24, 20, 4), ['ORN-', 'DEPO-', 'ZEMIN-', '0001'], 'son sığan ayıraçtan bölünür');
    assert.deepEqual(satirlaraBol('ABCDEFGHIJ', 9, 20, 3), ['ABCD', 'EFGH', 'IJ'], 'ayıraç yoksa satır sonundan');
  });

  test('4602 a: varsayılan raf şablonu 100x100; üstte depo, ortada büyük raf no, altında ortada QR; raf no ve QR yatayda ortalı', () => {
    const raf = HAZIR_SABLONLAR.find((s) => s.tur === 'raf');
    assert.equal(raf?.anahtar, 'raf-100x100');
    assert.ok(raf);
    const ogeler = yerlesim(raf, ORNEK_DEGERLER.raf, false);
    const kare = ogeler.find((o) => o.tur === 'kod');
    assert.ok(kare?.tur === 'kod' && kare.boyut >= raf.genislik * 0.55, 'QR uzaktan okunur boyda');
    assert.ok(Math.abs(kare.x + kare.boyut / 2 - raf.genislik / 2) < 0.01, 'QR ortada');
    const yazi = (deger: string) => ogeler.find((o) => o.tur === 'metin' && o.satirlar.join(' ') === deger);
    const no = yazi(ORNEK_DEGERLER.raf['kod']!);
    assert.ok(no?.tur === 'metin' && no.yaziMm >= 20 && no.y + no.yaziMm < kare.y, 'raf no büyük ve QR\'ın üstünde');
    assert.ok(no.x > 2 && no.genislik < 96 && Math.abs(no.x + no.genislik / 2 - raf.genislik / 2) < 0.01, `raf no ortada (x ${no.x}, en ${no.genislik})`);
    const depo = yazi(ORNEK_DEGERLER.raf['depo']!);
    assert.ok(depo?.tur === 'metin' && depo.y < no.y, 'depo üstte');
    assert.ok(yazi(ORNEK_DEGERLER.raf['bolmeKatKisa']!), 'bölme × kat basılır');
    const bolumsuz = yerlesim(raf, { ...ORNEK_DEGERLER.raf, depo: null }, false).flatMap((o) => (o.tur === 'metin' ? [o.satirlar.join(' ')] : []));
    assert.ok(!bolumsuz.includes('DEPO'), 'bölümsüz rafta DEPO başlığı basılmaz');
  });

  test('4602: ortalanan metin ölçülen genişlikle kaydırılır; ortalanmayan sola yaslı kalır', () => {
    const s: Sablon = { anahtar: 'x', ad: 'x', tur: 'raf', genislik: 100, yukseklik: 40, ogeler: [{ ...metin('kod', 2, 2, 96, 30, 24), kalin: true, ortala: true }, metin('ad', 2, 34, 96, 4, 3)] };
    const [no, ad] = yerlesim(s, { kod: 'A12', ad: 'ORN' }, false);
    assert.ok(no?.tur === 'metin' && ad?.tur === 'metin');
    assert.ok(no.genislik < 96 && Math.abs(no.x + no.genislik / 2 - 50) < 0.01, `${no.x} ${no.genislik}`);
    assert.deepEqual([ad.x, ad.genislik], [2, 96]);
  });

  test('EM-39: hazır şablonlarda metin kutusundan taşmaz, simge ve QR ile çakışmaz (standart ve 100x100)', () => {
    const uzun = (alan: string) => `ORN-${'ÖRNEK UZUN DEĞER WM '.repeat(4)}${alan}`;
    for (const s of HAZIR_SABLONLAR) {
      const ornek = ORNEK_DEGERLER[s.tur] ?? {};
      const kimlik = new Set(s.ogeler.flatMap((o) => (o.tur === 'kod' || o.tur === 'simge' ? [o.alan] : [])));
      const uzunDegerler = Object.fromEntries(Object.entries(ornek).map(([k, v]) => [k, kimlik.has(k) || v === null ? v : uzun(k)]));
      for (const sablon of [s, olcekle(s, { genislik: 100, yukseklik: 100 }).sablon]) for (const veri of [ORNEK_DEGERLER[s.tur] ?? {}, uzunDegerler]) {
        const ogeler = yerlesim(sablon, veri, false);
        const engeller = ogeler.filter((o) => o.tur === 'simge' || o.tur === 'kod');
        for (const o of ogeler) {
          if (o.tur !== 'metin') continue;
          for (const [i, satir] of o.satirlar.entries()) {
            const sag = o.x + metinGenisligi(satir, o.yaziMm, o.kalin);
            assert.ok(sag <= o.x + o.genislik + 1e-6, `${s.anahtar}: "${satir}" kutusundan taşıyor`);
            assert.ok(sag <= sablon.genislik + 1e-6, `${s.anahtar}: "${satir}" etiketten taşıyor`);
            const ust = o.y + i * o.yaziMm * SATIR_ARALIGI;
            const alt = ust + o.yaziMm;
            for (const e of engeller) {
              const ex = e.tur === 'simge' || e.tur === 'kod' ? e.boyut : 0;
              const cakisir = o.x < e.x + ex - 1e-6 && sag > e.x + 1e-6 && ust < e.y + ex - 1e-6 && alt > e.y + 1e-6;
              assert.ok(!cakisir, `${s.anahtar}: "${satir}" ${e.tur} ile çakışıyor`);
            }
          }
        }
      }
    }
  });

  test('3074 a: kod sayfası seçen PPLB komutu tek baytla, diğer komut UTF-8 ile gider; deneme Türkçe satırı iki kod sayfasında', () => {
    assert.deepEqual([...komutBaytlari('A0,0,0,1,1,1,N,"İ"\n')].slice(-4), [0xc4, 0xb0, 0x22, 0x0a], 'bugünkü gibi UTF-8');
    assert.deepEqual([...komutBaytlari('I8,E,001\nA0,0,0,1,1,1,N,"\u00dd"\n')].slice(-4), [0x22, 0xdd, 0x22, 0x0a], 'I8 varsa karakter bayttır');
    assert.deepEqual([...komutBaytlari('I8,E,001\nĞİŞğışÇçÖöÜüâ')].slice(-13), [0xd0, 0xdd, 0xde, 0xf0, 0xfd, 0xfe, 0xc7, 0xe7, 0xd6, 0xf6, 0xdc, 0xfc, 0xe2], 'Türkçe harf Windows-1254 baytıdır');
    assert.equal(komutBaytlari('I8,E,001\n\u0416').at(-1), 0x3f, 'kod sayfasında olmayan karakter ? olur');
    assert.deepEqual([...komutBaytlari('A0,0,0,1,1,1,N,"İ"\nP1\nI8,E,001\nA0,0,0,1,1,1,N,"\u00dd"\n')],
      [...new TextEncoder().encode('A0,0,0,1,1,1,N,"İ"\nP1\n'), ...Array.from('I8,E,001\nA0,0,0,1,1,1,N,"\u00dd"\n', (h) => h.charCodeAt(0))],
      'ilk I8 satırından öncesi UTF-8 kalır');
    const [cp857, cp1254] = DENEME_KOD_SAYFALARI;
    assert.deepEqual([...kodSayfasinda(DENEME_TURKCE, cp1254.tablo)].map((h) => h.charCodeAt(0)), [0xc7, 0xd0, 0xdd, 0xd6, 0xde, 0xdc, 0x20, 0xe7, 0xf0, 0xfd, 0xf6, 0xfe, 0xfc]);
    assert.deepEqual([...kodSayfasinda(DENEME_TURKCE, cp857.tablo)].map((h) => h.charCodeAt(0)), [0x80, 0xa6, 0x98, 0x99, 0x9e, 0x9a, 0x20, 0x87, 0xa7, 0x8d, 0x94, 0x9f, 0x81]);
    // Ek etiketlerin her öğesi etiketin içindedir (50x25, 203 dpi).
    const k = pplbDenemesi({ genislik: 50, yukseklik: 25, dpi: 203 });
    for (const m of k.matchAll(/^(?:A|LO|LE|X)(\d+),(\d+)/gm)) assert.ok(Number(m[1]) < 400 && Number(m[2]) < 200, m[0]);
  });

  test('PPLB yazı tipi istenen yüksekliği aşmaz', () => {
    for (const dpi of [203, 300]) for (const boy of [16, 24, 40, 88]) {
      const { no, carpan } = pplbYaziSecimi(boy, dpi);
      assert.equal(no >= 1 && no <= 5 && carpan >= 1, true);
    }
    // Harf adımı yazıcıdan ölçülen değerdir (yazı 4: 16 nokta): 4 mm'lik termin (32 nokta) yazı 4 ile basılır, on harf 20 mm tutar.
    // Adım harf kutusu sayılırken yazı 1'in iki katı (adım 20 nokta) seçiliyor ve tarih kutusundan taşıyordu.
    assert.deepEqual(pplbYaziSecimi(32, 203), { no: 4, carpan: 1 });
    assert.deepEqual(pplbYaziSecimi(24, 203), { no: 3, carpan: 1 });
    assert.deepEqual(pplbYaziSecimi(20, 203), { no: 2, carpan: 1 });
    assert.deepEqual(pplbYaziSecimi(19, 203), { no: 1, carpan: 1 });
  });

  test('ZPL ve PPLB çıktısı etiket ölçüsünü ve adedi taşır', () => {
    const g = { genislik: 100, yukseklik: 50, dpi: 203, adet: 3, ogeler: [] };
    assert.equal(zpl(g), '^XA\n^CI28\n^PW799\n^LL400\n^LH0,0\n^PQ3\n^XZ\n');
    assert.equal(pplb(g), '\nI8,E,001\nN\nq799\nQ400,24\nP3\n');
  });

  test('PPLB: dolu kutu tam ölçüsünde LO ile, siyah banttaki ters yazı düz yazı ve en sonda LE ile basılır', () => {
    // Refakat kartının lot bandı: X çerçevesi kalınlığı iki kenara uyguladığından bant iki kat yükseklikte basılıp ilk işlem
    // satırını örtüyordu; R kipindeki yazı da siyah bandın üstünde beyaz boşluk bırakıyordu.
    const s = sablon([
      { tur: 'kutu', x: 0, y: 10, genislik: 50, yukseklik: 5, kalinlik: 5 },
      { tur: 'metin', x: 2, y: 11, genislik: 30, yukseklik: 3, yaziMm: 2.5, kalin: true, alan: '=LT-000123', ters: true },
      { tur: 'kutu', x: 2, y: 18, genislik: 40, yukseklik: 0.2, kalinlik: 0.2 },
      { tur: 'kutu', x: 2, y: 20, genislik: 40, yukseklik: 4, kalinlik: 0.4 },
      { tur: 'metin', x: 2, y: 2, genislik: 30, yukseklik: 3, yaziMm: 2.5, kalin: false, alan: '=AYRI', ters: true },
    ]);
    const satirlar = pplb({ genislik: 50, yukseklik: 25, dpi: 203, adet: 1, ogeler: yerlesim(s, {}, false) }).split('\n');
    assert.ok(!satirlar.some((x) => x.startsWith('X0,80,')), 'bant X ile çizilmez');
    assert.ok(satirlar.includes('LE0,80,400,40'), 'bant 5 mm = 40 nokta yükseklikte');
    assert.ok(!satirlar.includes('LO0,80,400,40'), 'ters yazılı bant LO ile de basılmaz; LO + LE bandı beyaza çevirir');
    const yazi = satirlar.filter((x) => x.endsWith('"LT-000123"'));
    assert.equal(yazi.length, 2, 'banttaki kalın yazı düz kipte iki baskı');
    assert.ok(yazi.every((x) => x.includes(',N,"')));
    assert.ok(satirlar.indexOf('LE0,80,400,40') > satirlar.indexOf(yazi[1] ?? ''), 'LE yazıdan sonra gelir');
    assert.equal(satirlar.at(-3), 'LE0,80,400,40');
    assert.ok(satirlar.includes('LO16,144,320,2'), 'ince çizgi LO ile kendi kalınlığında');
    assert.ok(satirlar.includes('X16,160,3,336,192'), 'çerçeve X ile kalır');
    assert.ok(satirlar.some((x) => /,R,"AYRI"$/.test(x)), 'bant dışındaki ters yazı R ile kalır');
  });

  test('EM-8: ağ yazıcısı yalnız aralık içindeki tek IP ile kaydedilir; dosya yazıcısı adres taşımaz', () => {
    const ag = agAraliklariniCoz('10.0.5.0/24').araliklar;
    assert.equal(yaziciAdresHatasi('ag', '10.0.5.20', ag), null);
    assert.equal(yaziciAdresHatasi('ag', '10.0.6.20', ag), 'Adres doğrudan baskı aralığının dışında.');
    assert.equal(yaziciAdresHatasi('ag', '8.8.8.8', ag), 'Adres doğrudan baskı aralığının dışında.');
    assert.equal(yaziciAdresHatasi('ag', 'yazici-1', ag), 'Adres tek bir IP adresi olmalı (örnek 10.0.5.20).');
    assert.equal(yaziciAdresHatasi('ag', '10.0.5.0/24', ag), 'Adres tek bir IP adresi olmalı (örnek 10.0.5.20).');
    assert.equal(yaziciAdresHatasi('ag', null, ag), 'Ağ yazıcısının IP adresi zorunlu.');
    assert.match(yaziciAdresHatasi('ag', '10.0.5.20', null) ?? '', /aralığı tanımlı değil/);
    assert.equal(yaziciAdresHatasi('dosya', null, null), null);
    assert.equal(yaziciAdresHatasi('dosya', '10.0.5.20', ag), 'Dosya ile basan yazıcıya adres yazılmaz.');
  });

  test('EM-8: TMIV2_ETIKET_YAZICI_AGI yoksa kapalı; kurum dışı ya da bozuk aralık açılışı durdurur ve değeri söylemez', () => {
    assert.equal(yaziciAgiOku({}), null);
    assert.equal(yaziciAgiOku({ TMIV2_ETIKET_YAZICI_AGI: '  ' }), null);
    assert.equal(yaziciAgiOku({ TMIV2_ETIKET_YAZICI_AGI: '10.0.5.0/24, 192.168.1.40' })?.length, 2);
    assert.equal(yaziciAgiOku({ TMIV2_ETIKET_YAZICI_AGI: '172.16.0.0/12' })?.length, 1);
    for (const deger of ['0.0.0.0/0', '8.8.8.0/24', '10.0.0.0/7', '172.15.0.0/16', 'ornek.com', '2001:db8::/32']) {
      assert.throws(() => yaziciAgiOku({ TMIV2_ETIKET_YAZICI_AGI: deger }), (h: Error) => h.message.includes('TMIV2_ETIKET_YAZICI_AGI') && !h.message.includes(deger), deger);
    }
  });

  test('EM-9 ve EM-10: doğrudan baskı ayar ve aralıkla açılır; pasif, dosya, aralık dışı yazıcı ve deneme dışı şablon basılmaz', () => {
    const ag = agAraliklariniCoz('10.0.5.0/24').araliklar;
    const acik = dogrudanBaskiDurumu(true, ag);
    assert.deepEqual(acik, { acik: true, neden: null });
    assert.match(dogrudanBaskiDurumu(false, ag).neden ?? '', /kapalı/);
    assert.match(dogrudanBaskiDurumu(true, null).neden ?? '', /TMIV2_ETIKET_YAZICI_AGI/);
    const y = { baglanti: 'ag' as const, adres: '10.0.5.20', aktif: true };
    assert.equal(baskiEngeli(y, acik, ag, 'deneme'), null);
    assert.equal(baskiEngeli({ ...y, aktif: false }, acik, ag, 'deneme'), 'Yazıcı pasif.');
    assert.match(baskiEngeli({ ...y, baglanti: 'dosya', adres: null }, acik, ag, 'deneme') ?? '', /dosya ile basar/);
    assert.match(baskiEngeli(y, dogrudanBaskiDurumu(false, ag), ag, 'deneme') ?? '', /kapalı/);
    assert.equal(baskiEngeli({ ...y, adres: '10.0.6.20' }, acik, ag, 'deneme'), 'Adres doğrudan baskı aralığının dışında.');
    assert.match(baskiEngeli(y, acik, ag, 'lot') ?? '', /yalnız yazıcı denemesi/);
    assert.equal(baskiEngeli(y, acik, ag, 'konum', 'konum'), null);
  });

  test('EM-11: örnek değer yalnız deneme şablonunda; gerçek kayıt yalnız kendi türündeki şablonla basılır', () => {
    assert.equal(kayitUyumHatasi('deneme', null), null);
    assert.match(kayitUyumHatasi('konum', null) ?? '', /kayıt seçin/);
    assert.equal(kayitUyumHatasi('konum', 'konum'), null);
    assert.equal(kayitUyumHatasi('lot', 'konum'), 'Şablon seçilen kayıtların türünde değil.');
    assert.equal(kayitUyumHatasi('deneme', 'konum'), 'Şablon seçilen kayıtların türünde değil.');
    assert.equal(kayitUyumHatasi('lot', 'mal-kabul'), null, 'EM-19: mal kabul seçimi lot şablonuyla basılır');
    assert.equal(kayitUyumHatasi('konum', 'mal-kabul'), 'Şablon seçilen kayıtların türünde değil.');
    assert.equal(kayitUyumHatasi('malzeme', 'malzeme'), null);
  });

  test('EM-12: bir baskıda kayıt x adet en çok 500 etiket', () => {
    assert.equal(toplamEtiketHatasi(250, 2), null);
    assert.equal(toplamEtiketHatasi(1, 500), null);
    assert.match(toplamEtiketHatasi(201, 3) ?? '', /en çok 500 etiket basılır \(201 kayıt x 3 adet\)/);
  });

  test('EM-13: konum etiketi stok konum kodunu ve LOC önekli QR\'ı basar; stokta olmayan alan boş kalır', () => {
    const d = konumDegerleri('R1-02-3-1', B);
    assert.deepEqual(d, { qr: 'CM1/LOC:R1-02-3-1/BT:261019', kod: 'R1-02-3-1', ad: null, yer: null });
    const sablon = HAZIR_SABLONLAR.find((s) => s.anahtar === 'konum-100x50');
    assert.ok(sablon);
    const ogeler = yerlesim(sablon, d, false);
    // Sabit tür adı ve alt başlık basılır; değeri olmayan ad ve yer de başlıkları da basılmaz (EM-4, EM-26).
    assert.deepEqual(ogeler.filter((o) => o.tur === 'metin').map((o) => o.satirlar), [['KOD'], ['LOC:R1-02-3-1'], ['KONUM'], ['Basım 19.10.2026'], ['KONUM'], ['R1-02-3-1']]);
    assert.equal(ogeler.find((o) => o.tur === 'kod')?.veri, 'CM1/LOC:R1-02-3-1/BT:261019');
    // Stoktaki en uzun kod (20 karakter) konum ve istasyon şablonlarında kesilmez.
    const uzun = 'ABCDEFGHIJ-123456789';
    for (const s of HAZIR_SABLONLAR.filter((x) => (x.tur === 'konum' || x.tur === 'istasyon') && x.yerlesim === 'serit')) {
      const kodOgesi = yerlesim(s, { ...konumDegerleri(uzun, B), ad: null }, false).find((o) => o.tur === 'metin' && o.satirlar.join('').startsWith('ABC'));
      assert.equal(kodOgesi?.tur === 'metin' ? kodOgesi.satirlar.join('') : null, uzun, s.anahtar);
    }
  });

  test('EM-14: dosya yazıcısı komut dosyası indirir; pasif ya da ağ yazıcısı ve türü uymayan şablon indirilmez', () => {
    const y = { baglanti: 'dosya' as const, aktif: true };
    assert.equal(indirmeEngeli(y, 'deneme'), null);
    assert.equal(indirmeEngeli(y, 'konum', 'konum'), null);
    assert.equal(indirmeEngeli({ ...y, aktif: false }, 'deneme'), 'Yazıcı pasif.');
    assert.match(indirmeEngeli({ ...y, baglanti: 'ag' }, 'deneme') ?? '', /ağdan basar/);
    assert.match(indirmeEngeli(y, 'konum') ?? '', /kayıt seçin/);
    assert.equal(indirmeEngeli(y, 'lot', 'konum'), 'Şablon seçilen kayıtların türünde değil.');
  });

  test('EM-15: lot etiketi stokun lot etiketi içeriğini basar; boş alan basılmaz, miktar Türkçe yazılır, tarih tesis günüdür', () => {
    const e = {
      lotNo: 'LT-000777', malzemeId: 1001, malzemeAd: 'Örnek mil', malzemeKod: 'ORN-0001', malzemeTuru: 'yarimamul' as const, tedarikciPartiNo: 'P-9', dokumNo: null, sertifikaNo: 'S-1',
      giris: '2026-10-18T22:30:00.000Z', miktar: '12.5000', birim: 'kg', belgeNo: 'MK-000045',
    };
    assert.deepEqual(lotDegerleri(e, B), {
      qr: 'CM1/LOT:LT-000777/TPN:P-9/SRT:S-1/MK:MK-000045/GT:261019/BT:261019', lotNo: 'LT-000777', malzeme: 'Örnek mil · ORN-0001', kart: 'Kart 1001 · Yarı mamul',
      parti: 'Parti P-9 · Sertifika S-1', giris: '19.10.2026 · 12,5 kg · MK-000045',
    });
    const yalin = lotDegerleri({ ...e, malzemeAd: null, malzemeKod: null, malzemeTuru: null, tedarikciPartiNo: null, sertifikaNo: null, miktar: null, birim: null, belgeNo: null }, B);
    assert.equal(yalin['malzeme'], null);
    assert.equal(yalin['parti'], null);
    assert.equal(yalin['kart'], 'Kart 1001', 'türü bilinmeyen kartta tür adı basılmaz (271 a)');
    assert.equal(yalin['giris'], '19.10.2026');
    assert.equal(lotDegerleri({ ...e, miktar: '40.0000', birim: null }, B)['giris'], '19.10.2026 · 40 · MK-000045');
    assert.match(lotDegerleri({ ...e, musteriMali: 'Müşterinin malı' }, B)['giris']!, / · Müşterinin malı$/);
  });

  test('EM-16: istasyon etiketi istasyonun stok konum kodunu LOC önekiyle ve istasyon adını basar', () => {
    assert.deepEqual(istasyonDegerleri('IST-CNC-01', 'Deneme tezgâhı', B), { qr: 'CM1/LOC:IST-CNC-01/AD:DENEME TEZGAHI/BT:261019', kod: 'IST-CNC-01', ad: 'Deneme tezgâhı' });
    assert.equal(istasyonDegerleri('IST-CNC-01', null, B)['ad'], null);
  });

  test('EM-20: raf etiketi raf kodunu RAF önekiyle basar; kodla aynı ad ve bilinmeyen ölçü basılmaz (#116)', () => {
    assert.deepEqual(rafDegerleri({ kod: 'A12', ad: 'Palet rafı', salonKodu: 'SALON1', bolmeSayisi: 6, katSayisi: 4 }, B),
      { qr: 'CM1/RAF:A12/AD:PALET RAFI/YER:SALON1 6X4/BT:261019', kod: 'A12', ad: 'Palet rafı', yer: 'SALON1 · 6 bölme × 4 kat', depo: null, bolmeKatKisa: '6×4' });
    assert.deepEqual(rafDegerleri({ kod: 'A12', ad: 'A12', salonKodu: null, bolmeSayisi: 0, katSayisi: 0 }, B), { qr: 'CM1/RAF:A12/BT:261019', kod: 'A12', ad: null, yer: null, depo: null, bolmeKatKisa: null });
    assert.equal(rafDegerleri({ kod: 'A12', ad: 'A12', depo: 'Örnek depo', salonKodu: null, bolmeSayisi: 0, katSayisi: 0 }, B)['depo'], 'Örnek depo');
  });

  test('EM-17: refakat kartı etiketi üretim emrinin refakat kartı içeriğini basar; QR emir kimliğidir, termin yoksa "yok", basım tesis günüdür', () => {
    const k = {
      emirId: 4512, qr: 'UE:4512', emirNo: 'UE-004512', urun: { kod: 'ORN-FL-01', ad: 'Örnek flanş' }, revizyon: null, adet: 40, teslim: '2026-10-30',
      parti: { ustEmirNo: null, bolunmeSira: null },
      adimlar: [{ opNo: 10, ad: 'Torna', yer: 'Deneme tezgâhı', fason: false }, { opNo: 20, ad: 'Kaplama', yer: 'Deneme Fason', fason: true }, { opNo: 30, ad: 'Kontrol', yer: null, fason: false }],
    };
    const tam = refakatDegerleri(k, new Date('2026-10-18T22:30:00.000Z'));
    assert.deepEqual(Object.fromEntries(Object.entries(tam).filter(([a]) => !/^adim\d/.test(a) && a !== 'adet' && a !== 'termin')), {
      qr: 'CM1/UE:4512/PRC:ORN-FL-01/ADT:40/TRM:261030/OPS:10+20+30/BT:261019', emirNo: 'UE-004512', urunAd: 'Örnek flanş', urunKod: 'Parça no: ORN-FL-01', adetTermin: 'Adet 40 · Termin 30.10.2026',
      parti: null, basim: 'Basım 19.10.2026', adimlar: '10 Torna (Deneme tezgâhı) · 20 Kaplama (Deneme Fason, fason) · 30 Kontrol',
      rota: ['10 Torna (Deneme tezgâhı)', '20 Kaplama (Deneme Fason, fason)', '30 Kontrol'].join(SATIR_BASI), lot: null, lotNo: null, lotEk: null, revizyon: null,
      adetBaslik: 'EMİR ADEDİ', adetEmir: null, lotMalzeme: null,
    });
    // 2907 D4: revizyon kodu "Rev <kod>" ayrı alanda; parça no satırı değişmez.
    assert.deepEqual([refakatDegerleri({ ...k, revizyon: '03' }, BASIM)['revizyon'], refakatDegerleri({ ...k, revizyon: '03' }, BASIM)['urunKod']], ['Rev 03', 'Parça no: ORN-FL-01']);
    // EM-27: işlem satırları ayrı alanlarda; fason işlem kamyon piktogramıyla; adet ve termin ayrı.
    assert.deepEqual([tam['adet'], tam['termin'], tam['adim1No'], tam['adim1Ad'], tam['adim1Yer'], tam['adim1Simge']], ['40', '30.10.2026', '10', 'Torna', 'Deneme tezgâhı', 'siyah:tezgah']);
    assert.deepEqual([tam['adim2Yer'], tam['adim2Simge'], tam['adim3Yer'], tam['adim4No'], tam['adim4Simge']], ['Deneme Fason · fason', 'siyah:fason', null, null, null]);
    // 2907: işaret yalnız fason işlemde; son işlemin altında çıkış satırı (no ve yer yok, bayrak işareti).
    assert.deepEqual([tam['adim1Isaret'], tam['adim2Isaret'], tam['adim3Isaret'], tam['adim4Ad'], tam['adim4Isaret'], tam['adim5Ad']],
      [null, 'siyah:fason', null, REFAKAT_CIKIS_SATIRI, 'siyah:bayrak', null]);
    const alt = refakatDegerleri({ ...k, teslim: null, parti: { ustEmirNo: 'UE-004500', bolunmeSira: 2 }, adimlar: [] }, new Date('2026-10-19T08:00:00.000Z'));
    assert.deepEqual([alt['adetTermin'], alt['parti'], alt['adimlar'], alt['termin'], alt['adim1Ad']], ['Adet 40 · Termin yok', 'Alt parti 2 · üst UE-004500', null, null, null]);
    // Kartta REFAKAT_ADIM_SAYISI satır var: fazla işlemde son satır kalanları sayar, no ve piktogram basılmaz.
    const cok = refakatDegerleri({ ...k, adimlar: Array.from({ length: REFAKAT_ADIM_SAYISI + 2 }, (_, i) => ({ opNo: (i + 1) * 10, ad: `İş ${i + 1}`, yer: null, fason: false })) }, BASIM);
    assert.deepEqual([cok[`adim${REFAKAT_ADIM_SAYISI - 1}Ad`], cok[`adim${REFAKAT_ADIM_SAYISI}Ad`], cok[`adim${REFAKAT_ADIM_SAYISI}No`], cok[`adim${REFAKAT_ADIM_SAYISI}Simge`]],
      [`İş ${REFAKAT_ADIM_SAYISI - 1}`, `+${3} işlem daha`, null, null]);
    assert.equal(Object.values(cok).filter((v) => v === REFAKAT_CIKIS_SATIRI).length, 0, 'satırlar dolunca çıkış satırı basılmaz');
    const onBir = refakatDegerleri({ ...k, adimlar: Array.from({ length: REFAKAT_ADIM_SAYISI + 1 }, (_, i) => ({ opNo: (i + 1) * 10, ad: `İş ${i + 1}`, yer: null, fason: false })) }, BASIM);
    assert.equal(onBir[`adim${REFAKAT_ADIM_SAYISI}Ad`], '+2 işlem daha', 'on bir işlemde son satır iki işlemi sayar');
    const tamDolu = refakatDegerleri({ ...k, adimlar: Array.from({ length: REFAKAT_ADIM_SAYISI }, (_, i) => ({ opNo: (i + 1) * 10, ad: `İş ${i + 1}`, yer: null, fason: false })) }, BASIM);
    assert.deepEqual([tamDolu[`adim${REFAKAT_ADIM_SAYISI}Ad`], Object.values(tamDolu).includes(REFAKAT_CIKIS_SATIRI)], [`İş ${REFAKAT_ADIM_SAYISI}`, false]);
    assert.equal(refakatDegerleri({ ...k, parti: { ustEmirNo: 'UE-004500', bolunmeSira: null } }, BASIM)['parti'], 'Alt parti · üst UE-004500');
    // EM-20 (kart #127): refakat partisinin kartı aynı emir satırlarını, partinin QR'ını ve etiketini, lot satırını basar.
    const rp = refakatPartisiDegerleri(k, { qr: 'RP:7', etiket: 'UE-004512-P2' }, { lotNo: 'LT-000123', tedarikciPartiNo: null, dokumNo: 'D-01', sertifikaNo: 'S-01' }, new Date('2026-10-18T22:30:00.000Z'));
    assert.deepEqual([rp['qr'], rp['emirNo'], rp['lot'], rp['urunAd'], rp['adimlar']], ['CM1/RP:7/PRC:ORN-FL-01/LOT:LT-000123/ADT:40/TRM:261030/OPS:10+20+30/BT:261019', 'UE-004512-P2', 'Lot LT-000123 · Döküm D-01 · Sertifika S-01', 'Örnek flanş', refakatDegerleri(k, BASIM)['adimlar']]);
    assert.deepEqual([rp['lotNo'], rp['lotEk']], ['LT-000123', 'Döküm D-01 · Sertifika S-01']);
    const p9 = refakatPartisiDegerleri(k, { qr: 'RP:7', etiket: 'x' }, { lotNo: 'LT-1', tedarikciPartiNo: 'P-9', dokumNo: null, sertifikaNo: null }, BASIM);
    assert.deepEqual([p9['lot'], p9['lotNo'], p9['lotEk']], ['Lot LT-1 · Parti P-9', 'LT-1', 'Tedarikçi partisi P-9']);
    assert.equal(refakatPartisiDegerleri(k, { qr: 'RP:7', etiket: 'x' }, { lotNo: 'LT-1', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null }, BASIM)['lotEk'], null);
    // 4348 A2: kart kendi adedini basar (sayım sınırı odur), emrin adedi altında küçük; aynı emrin iki kartı kendi adedini taşır.
    // Adedi yazılmamış eski kartta kutu boştur (sıfır uydurulmaz); hammadde adı lot bandında kendi satırında.
    const lotA = { lotNo: 'LT-1', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null };
    const kart1 = refakatPartisiDegerleri(k, { qr: 'RP:7', etiket: 'UE-004512-P1', adet: 25, malzemeAd: 'Örnek çelik mil Ø20' }, lotA, BASIM);
    const kart2 = refakatPartisiDegerleri(k, { qr: 'RP:8', etiket: 'UE-004512-P2', adet: 15, malzemeAd: 'Örnek çelik mil Ø20' }, lotA, BASIM);
    assert.deepEqual([kart1['adetBaslik'], kart1['adet'], kart1['adetEmir'], kart1['lotMalzeme']], ['KART ADEDİ', '25', 'Emir adedi 40', 'Örnek çelik mil Ø20']);
    assert.deepEqual([kart2['adet'], kart2['adetEmir']], ['15', 'Emir adedi 40']);
    const eski = refakatPartisiDegerleri(k, { qr: 'RP:9', etiket: 'x', adet: null, malzemeAd: null }, lotA, BASIM);
    assert.deepEqual([eski['adet'], eski['adetEmir'], eski['lotMalzeme']], [null, 'Emir adedi 40', null]);
    assert.equal(refakatPartisiDegerleri(k, { qr: 'RP:9', etiket: 'x' }, lotA, BASIM)['adet'], null, 'adet verilmezse kutu boş');
    // 4620 D2b: üretim lotunun kartı UL numarasını büyük satırda, emri adedin altında, lotun donan MM ve rota revizyonunu basar.
    const ul = refakatPartisiDegerleri(k, { qr: 'RP:12', etiket: 'UE-004512-P3', adet: 25, malzemeAd: 'Örnek çelik mil Ø20', uretimLot: { no: 'UL-2600001', mamulRevizyonu: 'C', rotaRevizyonu: 'B' } }, lotA, BASIM);
    assert.deepEqual([ul['emirNo'], ul['revizyon'], ul['parti'], ul['adetBaslik'], ul['adet'], ul['adetEmir'], ul['lotNo']],
      ['UL-2600001', 'Rev C', 'Emir UE-004512 · Rota rev B', 'LOT ADEDİ', '25', 'Emir adedi 40', 'LT-1']);
    assert.match(ul['qr']!, /^CM1\/RP:12\/PRC:ORN-FL-01\/REV:C\/RRV:B\/LOT:LT-1\//, 'kodda lotun donan revizyonları, ürünün bugünkü revizyonu değil');
    const lotsuz = refakatPartisiDegerleri(k, { qr: 'RP:13', etiket: 'x', uretimLot: { no: 'UL-2600002', mamulRevizyonu: null, rotaRevizyonu: null } },
      { lotNo: null, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null }, BASIM);
    assert.deepEqual([lotsuz['emirNo'], lotsuz['revizyon'], lotsuz['parti'], lotsuz['lotNo'], lotsuz['lot'], lotsuz['lotMalzeme']], ['UL-2600002', null, 'Emir UE-004512', null, null, null],
      'lotsuz kaynakta lot bandı ve revizyon uydurulmaz');
    assert.doesNotMatch(lotsuz['qr']!, /LOT:/);
    // 3758 b: REFAKAT KODU kutusu partinin elle yazılacak kodunu basar; 14. işlem satırı doluysa kutu yerine çakışmasın diye basılmaz.
    assert.equal(rp['kartKodu'], 'RP 7');
    assert.equal(refakatDegerleri(k, BASIM)['kartKodu'], undefined, 'emir kartında (UE) kutu yok');
    const islemler = (n: number) => Array.from({ length: n }, (_, i) => ({ opNo: (i + 1) * 10, ad: `İş ${i + 1}`, yer: null, fason: false }));
    const lot1 = { lotNo: 'LT-1', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null };
    assert.equal(refakatPartisiDegerleri({ ...k, adimlar: islemler(12) }, { qr: 'RP:12345', etiket: 'x' }, lot1, BASIM)['kartKodu'], 'RP 12 345', 'on iki işlem ve çıkış satırı: 13 satır');
    assert.equal(refakatPartisiDegerleri({ ...k, adimlar: islemler(13) }, { qr: 'RP:12345', etiket: 'x' }, lot1, BASIM)['kartKodu'], null, '14. satır (çıkış) kutuyla çakışır');
    const kart = HAZIR_SABLONLAR.find((x) => x.anahtar === 'refakat-100x150');
    assert.ok(kart);
    // Kutu 13. satırın çizgisinin altında, alt çizginin üstündedir.
    const kutuOgesi = kart.ogeler.find((o) => o.tur === 'kutu' && o.kosul === 'kartKodu');
    assert.ok(kutuOgesi?.tur === 'kutu' && kutuOgesi.y >= 65 + 12 * 5.2 + 4.4 + 0.2 + 0.6 && kutuOgesi.y + kutuOgesi.yukseklik <= 143.4 - 0.6, 'çizgilere en az 0,6 mm boşluk (düşük dpi)');
    const kutulu = yerlesim(kart, { ...ORNEK_DEGERLER.refakat, kartKodu: 'RP 1 234 567' }, false).filter((o) => o.tur === 'metin' && o.mono === true && o.y > 100);
    assert.ok(kutulu.length === 1 && kutulu[0]?.tur === 'metin' && kutulu[0].satirlar.join('') === 'RP 1 234 567' && kutulu[0].yaziMm >= 3.5, 'yedi haneli kod kutuya kesilmeden sığar');
    assert.equal(yerlesim(kart, { ...ORNEK_DEGERLER.refakat, kartKodu: null }, false).some((o) => o.tur === 'metin' && o.satirlar.join('').startsWith('REFAKAT KODU')), false);
    assert.deepEqual([kayitSablonTuru('refakat-partisi'), kayitSablonTuru('mal-kabul')], ['refakat', 'lot']);
    assert.equal(kayitUyumHatasi('refakat', 'refakat-partisi'), null, 'refakat partisi refakat şablonuyla basılır');
  });

  test('Kart #707, EM-27, 2907: refakat şablonu her işlemi kendi satırında basar, boş satır basılmaz, adım başına imza yok; kodun çevresinde iki modülden az boşluk kalmaz (DataMatrix sessiz alanı en az bir modüldür, iki modül payla)', () => {
    const s = HAZIR_SABLONLAR.find((x) => x.anahtar === 'refakat-100x150')!;
    const ogeler = yerlesim(s, ORNEK_DEGERLER.refakat, false);
    const metinler = ogeler.flatMap((o) => (o.tur === 'metin' ? [o.satirlar.join(' ')] : []));
    for (const m of ['10', 'Torna', 'Örnek tezgâh', '20', 'Kaplama', 'Örnek fason · fason', '30', 'Son kontrol', REFAKAT_CIKIS_SATIRI, 'LT-000123', 'Döküm D-01 · Sertifika S-01']) {
      assert.ok(metinler.includes(m), m);
    }
    // 2907-1 a: adım başına imza kutusu yok; 2932: elle kayıt kutusu da yok. "Parti" sözcüğü ana emirde basılmaz.
    assert.equal(metinler.filter((m) => m.includes('İMZA')).length, 0);
    assert.equal(metinler.filter((m) => m.startsWith('ELLE KAYIT')).length, 0);
    assert.equal(metinler.filter((m) => m.includes('Parti')).length, 0);
    // 4348 A2: refakat partisinin kartında adet kutusu kartın adedidir, emir adedi altında; hammadde adı lot bandında.
    for (const m of ['KART ADEDİ', '40', 'Emir adedi 40', 'Örnek çelik mil Ø20']) assert.ok(metinler.includes(m), m);
    // Atölye D1: emrin kendi kartında (UE) başlık emir adedidir, altında ikinci satır yok.
    const emirKarti = yerlesim(s, { ...ORNEK_DEGERLER.refakat, adetBaslik: 'EMİR ADEDİ', adetEmir: null, lotMalzeme: null }, false).flatMap((o) => (o.tur === 'metin' ? [o.satirlar.join(' ')] : []));
    assert.ok(emirKarti.includes('EMİR ADEDİ') && !emirKarti.some((m) => m.startsWith('Emir adedi')));
    // 2932: on beş işlem satırı; QR boyutu okutma mesafesi için sabit. Son satır alt çizginin (REFAKAT_ALT_CIZGI) üstünde biter.
    assert.equal(REFAKAT_ADIM_SAYISI, 15);
    const satirAd = s.ogeler.find((o) => o.tur === 'metin' && o.alan === `adim${REFAKAT_ADIM_SAYISI}Ad`);
    assert.ok(satirAd?.tur === 'metin' && satirAd.y + 4.4 < REFAKAT_ALT_CIZGI);
    assert.equal(ogeler.find((o) => o.tur === 'kod')?.boyut, 28);
    // İşaret yalnız fason satırında ve çıkış satırında; boş satırın çizgisi basılmaz.
    assert.deepEqual(ogeler.filter((o) => o.tur === 'simge').map((o) => o.tur === 'simge' && `${o.karo}:${o.ad}`), ['siyah:refakat', 'siyah:fason', 'siyah:bayrak']);
    assert.equal(ogeler.filter((o) => o.tur === 'kutu' && o.yukseklik === 0.2).length, 4, 'dolu üç işlem ve çıkış satırının çizgisi');
    // Lotsuz kart (emrin kendi kartı): siyah lot bandı ve LOT başlığı basılmaz.
    const lotsuz = yerlesim(s, { ...ORNEK_DEGERLER.refakat, lotNo: null, lotEk: null }, false);
    assert.equal(lotsuz.filter((o) => o.tur === 'kutu' && o.genislik === 100).length, 0);
    assert.ok(!lotsuz.some((o) => o.tur === 'metin' && o.satirlar.join(' ') === 'LOT'));
    const qr = ogeler.find((o) => o.tur === 'kod');
    assert.ok(qr?.tur === 'kod');
    const modul = qr.boyut / (qr.kareler.length + 2 * KOD_KENAR_MODUL);
    const kenar = KOD_KENAR_MODUL * modul;
    const kutular = s.ogeler.filter((o) => o.tur !== 'kod').map((o) => (o.tur === 'simge' ? { x: o.x, y: o.y, g: o.boyut, h: o.boyut } : { x: o.x, y: o.y, g: o.genislik, h: o.yukseklik }));
    const bosluk = Math.min(qr.x, qr.y, s.genislik - qr.x - qr.boyut, s.yukseklik - qr.y - qr.boyut, ...kutular.map((k) => {
      const dx = Math.max(k.x - (qr.x + qr.boyut), qr.x - (k.x + k.g), 0);
      const dy = Math.max(k.y - (qr.y + qr.boyut), qr.y - (k.y + k.h), 0);
      return Math.max(dx, dy);
    }));
    assert.ok(kenar + bosluk >= 2 * modul && bosluk >= 1.2 - 1e-9, `sessiz bölge ${((kenar + bosluk) / modul).toFixed(1)} modül`);
  });

  test('EM-18: malzeme etiketi kartın adını, stok kodunu ve MLZ önekli kart no QR kodunu basar (stok/Etiketler.tsx ile aynı)', () => {
    assert.deepEqual(malzemeDegerleri({ id: 1001, kod: 'ORN-0001', ad: 'Örnek mil' }, B), { qr: 'CM1/MLZ:1001/SK:ORN-0001/BT:261019', ad: 'Örnek mil', kod: 'ORN-0001', kart: 'Kart 1001' });
    assert.equal(malzemeDegerleri({ id: 1001, kod: 'ORN-0001', ad: null }, B)['ad'], null);
  });

  test('EM-26: koşullu öğe yalnız koşul alanı doluyken basılır; simge değeri tanınmazsa basılmaz', () => {
    const s = sablon([
      { tur: 'metin', x: 1, y: 1, genislik: 20, yukseklik: 3, yaziMm: 2, kalin: false, alan: '=AD', kosul: 'ad' },
      { tur: 'kutu', x: 0, y: 0, genislik: 50, yukseklik: 25, kalinlik: 2, kosul: 'red' },
      { tur: 'simge', x: 30, y: 1, boyut: 10, alan: 'simge' },
    ]);
    assert.deepEqual(yerlesim(s, { ad: null, red: null, simge: 'siyah:lot' }, false).map((o) => o.tur), ['simge']);
    assert.deepEqual(yerlesim(s, { ad: 'Var', red: 'evet', simge: 'mor:lot' }, false).map((o) => o.tur), ['metin', 'kutu']);
    assert.deepEqual(yerlesim(s, { ad: null, red: null, simge: 'beyaz:yok-boyle' }, false), []);
    assert.deepEqual(sablonHatalari(sablon([{ tur: 'simge', x: 45, y: 1, boyut: 10, alan: '=siyah:lot' }])), ['1. öğe etiketin dışına taşıyor.']);
  });

  test('EM-25: piktogram ve ters yazı iki dilde de kutu ve ters komutuyla gider; ters yazıda kalın için ikinci baskı yok', () => {
    const s = sablon([
      { tur: 'simge', x: 1, y: 1, boyut: 10, alan: '=siyah:lot' },
      { tur: 'metin', x: 20, y: 1, genislik: 28, yukseklik: 4, yaziMm: 3, kalin: true, alan: '=KOLİ', ters: true },
    ]);
    const ogeler = yerlesim(s, {}, false);
    const z = zpl({ genislik: 50, yukseklik: 25, dpi: 203, adet: 1, ogeler });
    assert.ok(z.split('\n').filter((x) => x.includes('^GB')).length > 5, 'piktogram kutularla basılır');
    assert.equal(z.split('\n').filter((x) => x.includes('^FR')).length, 1);
    assert.doesNotMatch(z, /\^GF/);
    const p = pplb({ genislik: 50, yukseklik: 25, dpi: 203, adet: 1, ogeler });
    assert.ok(p.split('\n').filter((x) => x.startsWith('LO')).length > 5);
    assert.equal(p.split('\n').filter((x) => x.startsWith('A')).length, 1);
    assert.match(p, /^A\d+,\d+,0,\d,\d,\d,R,"KOLİ"$/m);
  });

  test('EM-28 (2168-3 a): karar karosu karara göre; red etiketin tamamı kalın çerçeve alır', () => {
    assert.deepEqual(KALITE_KARAR_SIMGESI, { karar_bekliyor: 'cizgili:bekliyor', serbest: 'beyaz:onay', sartli: 'siyah:uyari', red: 'siyah:red' });
    assert.deepEqual(HATALI_KARAR_SIMGESI, { bekliyor: 'cizgili:bekliyor', kabul: 'beyaz:onay', sartli_kabul: 'siyah:uyari', rework: 'beyaz:rework', hurda: 'siyah:hurda', red: 'siyah:red' });
    const e = { lotNo: 'LT-1', malzemeId: 1, malzemeAd: 'Örnek', malzemeKod: 'ORN', birim: 'kg', konumKod: 'A1', miktar: '5.0000' };
    const s = HAZIR_SABLONLAR.find((x) => x.anahtar === 'kalite-durum-100x50')!;
    const red = yerlesim(s, kaliteDurumDegerleri({ ...e, kaliteDurumu: 'red' }, B), false);
    const serbest = yerlesim(s, kaliteDurumDegerleri({ ...e, kaliteDurumu: 'serbest' }, B), false);
    const cerceve = (o: (typeof red)[number]) => o.tur === 'kutu' && o.genislik === 100 && o.yukseklik === 50;
    assert.equal(red.filter(cerceve).length, 1);
    assert.equal(serbest.filter(cerceve).length, 0);
    assert.deepEqual(serbest.filter((o) => o.tur === 'simge').map((o) => o.tur === 'simge' && `${o.karo}:${o.ad}`), ['beyaz:onay']);
    // Kod şeridin ortasında ve en büyük hâliyle sığar (0,5 mm modül, 40 modül + 2 kenar); kimlik altında kalın yazılır.
    assert.equal(serbest.find((o) => o.tur === 'kod')?.tur === 'kod' && (serbest.find((o) => o.tur === 'kod') as { boyut: number }).boyut, 22);
  });

  test('3562: her hazır şablonda tek piktogram var: 100 enlide şeridin tabanında, 50x25\'te ve 100x100 karede sağ üstte, büyük kodlu karede sol üstte (yazıcı denemesi ve form tablolu malzeme kartı hariç)', () => {
    for (const s of HAZIR_SABLONLAR.filter((x) => (x.yerlesim === 'kod-seridi' || x.yerlesim === 'serit') && x.tur !== 'deneme' && x.anahtar !== 'raf-100x100' && x.anahtar !== 'teslim-100x100')) {
      const ogeler = yerlesim(s, ORNEK_DEGERLER[s.tur], false);
      const e = seritEni(s.genislik, s.yukseklik);
      const buyuk = BUYUK_KODLU_TABANLAR.has(s.anahtar);
      const sagUst = s.genislik < 75 || (s.yerlesim === 'serit' && s.yukseklik === 100);
      const yeri = (o: { x: number; y: number; boyut: number }) => (buyuk ? o.x <= 3 && o.y <= 3 : sagUst ? o.x + o.boyut >= s.genislik - 4 && o.y <= 4 : o.x + o.boyut <= e);
      const simgeler = ogeler.filter((o) => o.tur === 'simge' && o.karo !== 'yok' && yeri(o));
      assert.equal(simgeler.length, 1, s.anahtar);
    }
  });
});

describe('4706: üretim lotunun malzeme kartı', () => {
  const KART: Parameters<typeof malzemeKartiDegerleri>[0] = {
    id: 80, no: 'UL-2600001', malzemeKod: 'ORN-HM-01', malzemeAd: 'Örnek mil', miktar: '40.000', birim: 'adet', statuAd: null, malzemeTuru: 'hammadde',
    kaynak: { ad: 'Örnek hazırlık', opNo: null, depo: true }, hedef: { ad: 'Örnek Torna 1', opNo: 10 },
    uretimEmriId: 30, emirNo: 'UE-004512', lotNo: 'UL-2600001', gonderenAd: 'Örnek Depocu', gonderim: '2026-12-22T06:00:00.000Z',
  };
  const an = new Date('2026-12-22T06:00:00.000Z');

  test('başlıkta lot no, uçlarda adım ayrı, kodda lotun kart kaydı; statüsüz malzemede STATÜ malzemenin türüdür', () => {
    const d = malzemeKartiDegerleri(KART, an);
    assert.deepEqual([d.kartAdi, d.kartNo, d.altNo], ['MALZEME KARTI', 'UL-2600001', null]);
    assert.deepEqual([d.cikanOp, d.cikanYer, d.sonrakiOp, d.sonrakiYer], ['DEPO', 'Örnek hazırlık', 'OP 10', 'Örnek Torna 1']);
    assert.deepEqual([d.statuUst, d.statuAlt], ['Hammadde', null]);
    assert.match(d.qr ?? '', /RP:80\b.*UE:?30.*LOT:?UL-2600001/);
  });

  test('adım statüsü iki satıra ayrılır, başka ad bölünmez; bilinmeyen adet ve uç boş kalır', () => {
    const d = malzemeKartiDegerleri({ ...KART, statuAd: 'OP 10 sonrası', miktar: null, hedef: { ad: '', opNo: null } }, an);
    assert.deepEqual([d.statuUst, d.statuAlt, d.adet, d.sonrakiOp, d.sonrakiYer], ['OP 10', 'sonrası', null, null, null]);
    assert.doesNotMatch(d.qr ?? '', /ADT/);
    assert.deepEqual([malzemeKartiDegerleri({ ...KART, statuAd: 'Isıl işlem sonrası' }, an)].map((x) => [x.statuUst, x.statuAlt]), [['Isıl işlem sonrası', null]]);
  });

  test('teslim etiketi lotluysa malzeme kartıdır; değilse teslim no başlıkta, lot no küçük', () => {
    const t = { ...KART, id: 124, no: 'TS-000124' };
    const lotlu = teslimDegerleri({ ...t, uretimLotu: true }, an);
    assert.deepEqual([lotlu.kartAdi, lotlu.kartNo, lotlu.altNo], ['MALZEME KARTI', 'UL-2600001', 'Teslim TS-000124']);
    const lotsuz = teslimDegerleri({ ...t, lotNo: 'LT-000123' }, an);
    assert.deepEqual([lotsuz.kartAdi, lotsuz.kartNo, lotsuz.altNo], ['MALZEME ETİKETİ', 'TS-000124', 'Lot LT-000123']);
  });

  test('bekleyen kart: basılan, atlanan, refakat kartı ya da sonraki teslim etiketi basılan lot beklemez; önceki basım saymaz', () => {
    const v = { refakatPartisiId: 80, uretimLotNo: 'UL-2600001', malzemeAd: 'Örnek mil', emirNo: 'UE-004512', verilis: '2026-12-22T06:00:00.000Z', sonrakiTeslimler: [124] };
    const [once, sonra] = ['2026-12-22T05:00:00.000Z', '2026-12-22T07:00:00.000Z'];
    const bos = { kart: new Map<number, string>(), refakat: new Map<number, string>(), teslim: new Map<number, string>() };
    const say = (b: Partial<typeof bos>, atlanan: [number, string][] = [], teslimler: number[] = []) => malzemeKartiBekleyenleri([v], { ...bos, ...b }, [new Map(atlanan)], new Set(teslimler)).length;
    assert.deepEqual(malzemeKartiBekleyenleri([v], bos, [], new Set()), [{ tur: 'malzeme-karti', id: 80, baslik: 'UL-2600001', ayrinti: 'UE-004512 · Örnek mil', zaman: v.verilis, etiketSayisi: 1 }]);
    assert.equal(say({ kart: new Map([[80, once]]) }), 1);
    assert.equal(say({ kart: new Map([[80, sonra]]) }), 0);
    assert.equal(say({ refakat: new Map([[80, sonra]]) }), 0);
    assert.equal(say({ teslim: new Map([[124, sonra]]) }), 0);
    assert.equal(say({}, [[80, sonra]]), 0);
    assert.equal(say({}, [], [124]), 0, 'teslim etiketi zaten bekliyor');
    assert.equal(malzemeKartiBekleyenleri([{ ...v, uretimLotNo: null }], bos, [], new Set()).length, 0, 'numarasız kart');
  });

  test('4711: kartın kâğıdı: basılan basıldı, "Basılmayacak" denen basıldı sayılmaz, bekleyen teslim etiketi kendi kimliğiyle basılır', () => {
    const v = { refakatPartisiId: 80, uretimLotNo: 'UL-2600001', verilis: '2026-12-22T06:00:00.000Z', sonrakiTeslimler: [123, 124] };
    const bos = { kart: new Map<number, string>(), refakat: new Map<number, string>(), teslim: new Map<number, string>() };
    const [once, sonra] = [new Map([[80, '2026-12-22T05:00:00.000Z']]), new Map([[80, '2026-12-22T07:00:00.000Z']])];
    assert.deepEqual(malzemeKartiKagidi(v, bos, [once], new Set()), { hal: 'bekliyor', tur: 'malzeme-karti', id: 80 }, 'verilişten önceki işaret saymaz');
    assert.deepEqual(malzemeKartiKagidi(v, bos, [], new Set([124])), { hal: 'bekliyor', tur: 'teslim', id: 124 });
    assert.deepEqual(malzemeKartiKagidi(v, bos, [sonra], new Set()), { hal: 'basilmayacak' });
    assert.deepEqual(malzemeKartiKagidi(v, { ...bos, kart: sonra }, [sonra], new Set()), { hal: 'basildi' }, 'basılan kart sonradan atlansa da basılmıştır');
    assert.deepEqual(malzemeKartiKagidi(v, { ...bos, kart: sonra }, [sonra], new Set([124])), { hal: 'bekliyor', tur: 'teslim', id: 124 }, 'sonraki hareketin kâğıdı ayrıdır');
  });
});

describe('EM-30 (2223-1 a): bekleyen etiketler', () => {
  test('aralık başlangıcı BEKLEYEN_GUN geriye', () => {
    assert.equal(BEKLEYEN_GUN, 30);
    assert.equal(bekleyenBaslangici(new Date('2026-11-07T12:00:00.000Z')), '2026-10-08T12:00:00.000Z');
  });

  test('mal kabul: kabulden sonra basılmamış lot sayılır; önceki basım saymaz; hepsi basılınca liste dışı; yinelenen lot bir kez', () => {
    const kabul = { malKabulId: 7, no: 'MK-000007', irsaliyeNo: null, zaman: '2026-11-07T10:00:00.000Z', partiIdler: [1, 2, 2, 3], etiketSayisi: 5 };
    const basim = new Map([[1, '2026-11-07T10:05:00.000Z'], [2, '2026-11-06T09:00:00.000Z']]);
    assert.deepEqual(malKabulBekleyenleri([kabul], basim), [
      { tur: 'mal-kabul', id: 7, baslik: 'MK-000007', ayrinti: '2/3 lot etiketi basılmadı', zaman: kabul.zaman, etiketSayisi: 5 },
    ]);
    const hepsi = new Map([1, 2, 3].map((p) => [p, '2026-11-07T10:00:00.000Z']));
    assert.deepEqual(malKabulBekleyenleri([kabul], hepsi), [], 'aynı anda basım basılmış sayılır');
    assert.equal(malKabulBekleyenleri([{ ...kabul, irsaliyeNo: 'IRS-1' }], new Map())[0]?.ayrinti, '3/3 lot etiketi basılmadı · İrsaliye IRS-1');
  });

  test('kalite: durum değiştikten sonra basılmayan satır bekler; başlık lot ve konum, ayrıntı durum adı ve malzeme', () => {
    const d = { bakiyeId: 9, lotNo: 'LT-1', malzemeAd: 'Örnek mil', konumKod: 'KAR', kaliteDurumu: 'sartli' as const, degisim: '2026-11-07T10:00:00.000Z', reddedilenKayitId: null };
    assert.deepEqual(kaliteBekleyenleri([d], new Map([[9, '2026-11-07T09:59:59.000Z']])), [
      { tur: 'kalite-durum', id: 9, baslik: 'LT-1 KAR', ayrinti: 'ŞARTLI KABUL · Örnek mil', zaman: d.degisim, etiketSayisi: 1 },
    ]);
    assert.deepEqual(kaliteBekleyenleri([d], new Map([[9, '2026-11-07T10:00:01.000Z']])), []);
    assert.equal(kaliteBekleyenleri([{ ...d, malzemeAd: null, kaliteDurumu: 'red' }], new Map())[0]?.ayrinti, 'RED');
    // 5678: reddi duran hatalı kaydın lotunda tek kâğıt hatalı parça etiketidir; o etiketi istenemeyen eski kayıtta kalite etiketi durur.
    const red = { ...d, kaliteDurumu: 'red' as const, reddedilenKayitId: 4 };
    assert.deepEqual(kaliteBekleyenleri([red, { ...red, bakiyeId: 10, reddedilenKayitId: null }], new Map(), new Map(), new Set([4])).map((b) => b.id), [10]);
    assert.deepEqual(kaliteBekleyenleri([red], new Map(), new Map(), new Set([5])).map((b) => b.id), [9]);
  });

  test('EM-31 (2223-4 a): basılmayacak işareti olaydan sonraysa kayıt düşer; olay işaretten sonraysa yeniden bekler', () => {
    const kabul = { malKabulId: 7, no: 'MK-000007', irsaliyeNo: null, zaman: '2026-11-07T10:00:00.000Z', partiIdler: [1], etiketSayisi: 1 };
    assert.deepEqual(malKabulBekleyenleri([kabul], new Map(), new Map([[7, '2026-11-07T10:01:00.000Z']])), []);
    assert.equal(malKabulBekleyenleri([kabul], new Map(), new Map([[7, '2026-11-07T09:59:00.000Z']])).length, 1, 'eski işaret yeni kabulü düşürmez');
    assert.equal(malKabulBekleyenleri([kabul], new Map(), new Map([[8, '2026-11-07T10:01:00.000Z']])).length, 1, 'başka kabulün işareti saymaz');
    const d = { bakiyeId: 9, lotNo: 'LT-1', malzemeAd: null, konumKod: 'KAR', kaliteDurumu: 'red' as const, degisim: '2026-11-07T10:00:00.000Z', reddedilenKayitId: null };
    assert.deepEqual(kaliteBekleyenleri([d], new Map(), new Map([[9, '2026-11-07T10:00:00.000Z']])), []);
    assert.equal(kaliteBekleyenleri([{ ...d, degisim: '2026-11-07T11:00:00.000Z' }], new Map(), new Map([[9, '2026-11-07T10:00:00.000Z']])).length, 1,
      'durum işaretten sonra yeniden değişince geri gelir');
  });

  test('EM-32 (2223-2 a): refakat kartı verilişten sonra emrin kartı basılmadıysa bekler; başlık emir no-P sıra', () => {
    const v = { refakatPartisiId: 5, uretimEmriId: 120, sira: 2, lotNo: 'LT-9', malzemeAd: 'Örnek çubuk', emirNo: 'UE-000120', verilis: '2026-11-07T10:00:00.000Z' };
    assert.deepEqual(refakatBekleyenleri([v], new Map()), [
      { tur: 'refakat-partisi', id: 5, baslik: 'UE-000120-P2', ayrinti: 'Lot LT-9 · Örnek çubuk', zaman: v.verilis, etiketSayisi: 2 },
    ]);
    assert.deepEqual(refakatBekleyenleri([v], new Map([[120, '2026-11-07T10:00:01.000Z']])), []);
    assert.equal(refakatBekleyenleri([v], new Map([[5, '2026-11-07T10:00:01.000Z']])).length, 1, 'basım emir kimliğiyle aranır');
    assert.deepEqual(refakatBekleyenleri([v], new Map(), new Map([[5, '2026-11-07T10:00:01.000Z']])), []);
    assert.equal(refakatBekleyenleri([{ ...v, emirNo: null, malzemeAd: null }], new Map())[0]?.baslik, 'Emir #120-P2');
    // 4620 D2b: üretim lotunda başlık UL numarası, ayrıntıda emir; lotsuz kaynakta lot yazılmaz.
    assert.deepEqual(refakatBekleyenleri([{ ...v, uretimLotNo: 'UL-2600001' }], new Map())[0]?.ayrinti, 'UE-000120 · Lot LT-9 · Örnek çubuk');
    assert.deepEqual(refakatBekleyenleri([{ ...v, uretimLotNo: 'UL-2600002', lotNo: null }], new Map()).map((b) => [b.baslik, b.ayrinti]), [['UL-2600002', 'UE-000120 · Örnek çubuk']]);
  });

  test('EM-42 (3598 D4): parti düzeyli basım yalnız o partiyi kapatır; eski emir düzeyli satır verilişten sonra yazıldıysa partiyi kapatmaya devam eder', () => {
    const p1 = { refakatPartisiId: 5, uretimEmriId: 120, sira: 1, lotNo: 'LT-9', malzemeAd: null, emirNo: 'UE-000120', verilis: '2026-11-07T10:00:00.000Z' };
    const p2 = { ...p1, refakatPartisiId: 6, sira: 2 };
    const sonraki = '2026-11-07T10:00:01.000Z';
    const bekleyen = refakatBekleyenleri([p1, p2], new Map(), new Map(), new Map([[5, sonraki]])).map((b) => b.id);
    assert.deepEqual(bekleyen, [6], 'ilk partinin basımı ikincisini düşürmez');
    assert.deepEqual(refakatBekleyenleri([p1, p2], new Map([[120, sonraki]]), new Map(), new Map()), [], 'eski emir satırı iki partiyi de kapatır');
    assert.equal(refakatBekleyenleri([p1], new Map(), new Map(), new Map([[5, '2026-11-07T09:59:59.000Z']])).length, 1, 'verilişten önceki basım sayılmaz');
  });

  test('EM-43 (3598): defter türü yeni refakat basımında parti, yeniden basma türü yalnız kayıt kimliği taşıyan satırda; çıkmadı yalnız pencerede ve başarılı sayılan baskıda', () => {
    assert.equal(defterTuru('refakat-partisi'), 'refakat-partisi');
    assert.equal(defterTuru('mal-kabul'), 'lot');
    assert.equal(defterKayitTuru('refakat'), null, 'eski emir düzeyli satır yeniden basılamaz');
    assert.equal(defterKayitTuru(null), null);
    assert.equal(defterKayitTuru('lot'), 'lot');
    assert.equal(defterKayitTuru('refakat-partisi'), 'refakat-partisi');
    const b = { sonuc: 'gonderildi', kayitSayisi: 2, pencerede: true, dusum: null };
    assert.equal(cikmadiIsaretlenebilir(b), true);
    for (const sonuc of ['indirildi', 'yazdirildi']) assert.equal(cikmadiIsaretlenebilir({ ...b, sonuc }), true);
    assert.equal(cikmadiIsaretlenebilir({ ...b, sonuc: 'hata' }), false);
    assert.equal(cikmadiIsaretlenebilir({ ...b, kayitSayisi: 0 }), false, 'deneme baskısı');
    assert.equal(cikmadiIsaretlenebilir({ ...b, pencerede: false }), false);
    assert.equal(cikmadiIsaretlenebilir({ ...b, dusum: 'cikmadi' }), false);
  });

  test('EM-33 (2223-2 a): hatalı parça ayrılınca ve rework/hurda/red kararıyla bekler; kabul beklemez; aralık dışı olay sayılmaz', () => {
    const h = {
      id: 3, uretimEmri: { id: 1, emirNo: 'UE-000001', parcaNo: 'X', parcaAd: 'Y' }, isEmri: { id: 2, opNo: 20, ad: 'Freze' },
      hurdaNedeni: { id: 1, kod: 'H', ad: 'Çapak' }, adet: 2, zaman: '2026-11-07T08:00:00.000Z', karar: null, kararZamani: null,
    };
    const bas = '2026-10-08T12:00:00.000Z';
    assert.deepEqual(hataliBekleyenleri([h], bas, new Map()), [
      { tur: 'hatali-parca', id: 3, baslik: 'UE-000001 OP 20', ayrinti: 'KARAR BEKLİYOR · 2 adet · Çapak', zaman: h.zaman, etiketSayisi: 1 },
    ]);
    const red = { ...h, karar: 'red' as const, kararZamani: '2026-11-07T09:00:00.000Z' };
    assert.equal(hataliBekleyenleri([red], bas, new Map([[3, '2026-11-07T08:30:00.000Z']]))[0]?.zaman, red.kararZamani, 'karar ayrılmadaki basımdan sonra');
    assert.deepEqual(hataliBekleyenleri([red], bas, new Map([[3, '2026-11-07T09:30:00.000Z']])), []);
    assert.deepEqual(hataliBekleyenleri([{ ...red, karar: 'kabul' }], bas, new Map()), []);
    assert.deepEqual(hataliBekleyenleri([{ ...red, karar: 'sartli_kabul' }], bas, new Map()), []);
    assert.deepEqual(hataliBekleyenleri([{ ...h, zaman: '2026-10-01T00:00:00.000Z' }], bas, new Map()), [], 'aralık dışı');
    assert.deepEqual(hataliBekleyenleri([h], bas, new Map(), new Map([[3, '2026-11-07T08:00:00.000Z']])), []);
  });

  test('5346: hiçbiri basılamayan seçimde üç neden tam, kalanı sayıyla yazılır', () => {
    const l = (n: number) => Array.from({ length: n }, (_, i) => ({ baslik: `ORN-${String(i + 1)}`, neden: 'için stok yok' }));
    assert.equal(basilmamaIletisi(l(3)), 'ORN-1 için stok yok. ORN-2 için stok yok. ORN-3 için stok yok.');
    assert.equal(basilmamaIletisi(l(12)), 'ORN-1 için stok yok. ORN-2 için stok yok. ORN-3 için stok yok. 9 kayıt daha basılamıyor.');
  });

  test('5346 D5: hatalı etiketinin hali Basılacaklar ile aynıdır; eski ya da "basılmayacak" denen kayıt basılmış sayılmaz', () => {
    const h = {
      id: 3, uretimEmri: { id: 1, emirNo: 'UE-000001', parcaNo: 'X', parcaAd: 'Y' }, isEmri: { id: 2, opNo: 20, ad: 'Freze' },
      hurdaNedeni: { id: 1, kod: 'H', ad: 'Çapak' }, adet: 2, zaman: '2026-11-07T08:00:00.000Z', karar: null, kararZamani: null,
    };
    const hal = (x: { zaman?: string; karar?: 'hurda' | 'kabul'; kararZamani?: string } = {}, basim?: string, atlama?: string) =>
      hataliEtiketHalleri([{ ...h, ...x }], '2026-10-08T12:00:00.000Z', new Map(basim ? [[3, basim]] : []), new Map(atlama ? [[3, atlama]] : [])).get(3);
    const [dokuz, on, onbir] = ['2026-11-07T09:00:00.000Z', '2026-11-07T10:00:00.000Z', '2026-11-07T11:00:00.000Z'];
    assert.equal(hal(), 'bekliyor');
    assert.equal(hal({}, dokuz), 'basildi');
    assert.equal(hal({}, undefined, dokuz), 'basilmadi');
    assert.equal(hal({ zaman: '2026-10-01T00:00:00.000Z' }), 'basilmadi', 'gün sınırından eski');
    assert.equal(hal({ zaman: '2026-10-01T00:00:00.000Z' }, '2026-10-01T00:05:00.000Z'), 'basildi');
    assert.equal(hal({ karar: 'hurda', kararZamani: on }, dokuz), 'bekliyor', 'karardan önceki kâğıt geçersizdir');
    assert.equal(hal({ karar: 'hurda', kararZamani: on }, onbir), 'basildi');
    assert.equal(hal({ karar: 'kabul', kararZamani: on }, dokuz), 'basilmadi');
  });

  test('4877: partinin bir kısmına karar verilince iki parçanın da etiketi yeniden bekler, kabul edilen dahil', () => {
    const h = {
      id: 3, uretimEmri: { id: 1, emirNo: 'UE-000001', parcaNo: 'X', parcaAd: 'Y' }, isEmri: { id: 2, opNo: 20, ad: 'Freze' },
      hurdaNedeni: { id: 1, kod: 'H', ad: 'Çapak' }, adet: 2, zaman: '2026-11-07T08:00:00.000Z', karar: null, kararZamani: null, bolunenKayitId: null,
    };
    const bas = '2026-10-08T12:00:00.000Z';
    const ayrilan = (id: number, saat: string) => ({ ...h, id, adet: 1, karar: 'kabul' as const, kararZamani: `2026-11-07T${saat}:00.000Z`, bolunenKayitId: 3 });
    const kayitlar = [h, ayrilan(4, '09:30'), ayrilan(5, '09:00')];
    const bekleyen = (basim: [number, string][]) => hataliBekleyenleri(kayitlar, bas, new Map(basim)).map((b) => [b.id, b.zaman]);
    assert.deepEqual(bekleyen([[3, '2026-11-07T09:15:00.000Z']]), [
      [3, '2026-11-07T09:30:00.000Z'], [4, '2026-11-07T09:30:00.000Z'], [5, '2026-11-07T09:00:00.000Z']], 'son ayrılmadan önceki basım geçersizdir');
    const sonra = '2026-11-07T10:00:00.000Z';
    assert.deepEqual(bekleyen([[3, sonra], [4, sonra], [5, sonra]]), []);
    const haller = hataliEtiketHalleri(kayitlar, bas, new Map([[3, '2026-11-07T09:15:00.000Z'], [4, sonra]]), new Map([[3, sonra]]));
    assert.deepEqual([...haller], [[3, 'basilmadi'], [4, 'basildi'], [5, 'bekliyor']], 'D5: bölünmeden önceki kâğıt "basılmayacak" denince basılmış sayılmaz');
  });

  test('sıra yeniden eskiye; aynı anda tür ve kimlik', () => {
    const b = (tur: 'mal-kabul' | 'kalite-durum', id: number, zaman: string) => ({ tur, id, baslik: '', ayrinti: '', zaman, etiketSayisi: 1 });
    const liste = [b('mal-kabul', 1, '2026-11-01T00:00:00Z'), b('mal-kabul', 2, '2026-11-02T00:00:00Z'), b('kalite-durum', 3, '2026-11-02T00:00:00Z')];
    assert.deepEqual(liste.sort(bekleyenSirasi).map((x) => x.id), [3, 2, 1]);
  });
});

describe('2929 a: refakat kartı kopyaları', () => {
  test('adet kadar değer kümesi, her biri Kopya n/N; tek kopyada alan eklenmez', () => {
    const d = [{ qr: 'RP:1', emirNo: 'UE-1-P1' }, { qr: 'RP:2', emirNo: 'UE-2-P1' }];
    assert.deepEqual(kopyaDegerleri(d, 1), d);
    assert.deepEqual(kopyaDegerleri(d, 2).map((x) => [x.qr, x.kopya]), [['RP:1', 'Kopya 1/2'], ['RP:1', 'Kopya 2/2'], ['RP:2', 'Kopya 1/2'], ['RP:2', 'Kopya 2/2']]);
  });
});

describe('2907 D4: refakat kartında revizyon kodu', () => {
  test('Rev kopya satırında kendi kutusunda: uzun kod (Atölye N2: Rev 03-A1, Rev 2024-07-A1) ve Kopya 10/10 tam basılır, çakışmaz, karoya taşmaz; parça no tam genişlikte; kodsuz kartta Rev yok', () => {
    const s = HAZIR_SABLONLAR.find((x) => x.anahtar === 'refakat-100x150')!;
    const ogeler = yerlesim(s, { ...ORNEK_DEGERLER.refakat, urunKod: 'Parça no: ORN-FLANS-GOVDE-0001-ABCDE-XYZ', revizyon: 'Rev 03-A1', kopya: 'Kopya 10/10' }, false);
    const metinler = ogeler.flatMap((o) => (o.tur === 'metin' ? [o] : []));
    const rev = metinler.find((m) => m.satirlar.join(' ') === 'Rev 03-A1');
    const kopya = metinler.find((m) => m.satirlar.join(' ') === 'Kopya 10/10');
    const parca = metinler.find((m) => m.satirlar.join(' ').startsWith('Parça no:'));
    assert.ok(rev && kopya && parca, 'Rev, kopya ve parça no birlikte basılır');
    const kutu = (m: typeof rev) => ({ x0: m!.x, x1: m!.x + m!.genislik, y0: m!.y, y1: m!.y + m!.satirlar.length * m!.yaziMm * SATIR_ARALIGI });
    const kesisir = (a: ReturnType<typeof kutu>, b: ReturnType<typeof kutu>) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    for (const [a, b] of [[rev, kopya], [rev, parca], [kopya, parca]] as const) assert.ok(!kesisir(kutu(a), kutu(b)), `${a!.satirlar[0]} ile ${b!.satirlar[0]}`);
    assert.ok(kutu(rev).x1 <= s.genislik - 1.5, 'etiketin sağ kenarına taşmaz');
    assert.equal(parca!.genislik, 60.5, 'parça no satırı gövde eninde, daralmaz');
    const enUzun = yerlesim(s, { ...ORNEK_DEGERLER.refakat, revizyon: 'Rev 2024-07-A1', kopya: 'Kopya 10/10' }, false);
    assert.ok(enUzun.some((o) => o.tur === 'metin' && o.satirlar.join(' ') === 'Rev 2024-07-A1'), 'on dört karakterlik kod da tam');
    assert.ok(ALANLAR.refakat.some((a) => a.anahtar === 'revizyon'), 'kullanıcı şablonu revizyon alanını seçebilir');
    const kodsuz = yerlesim(s, { ...ORNEK_DEGERLER.refakat, revizyon: null }, false);
    assert.ok(!kodsuz.some((o) => o.tur === 'metin' && o.satirlar.join(' ').startsWith('Rev')));
  });
});

describe('EM-41 (3124 a): malzeme etiketi', () => {
  const girdi = (ek: Partial<MalzemeEtiketiGirdisi> = {}): MalzemeEtiketiGirdisi => ({
    lotNo: 'LT-000123', malzemeId: 42, malzemeAd: 'Örnek çubuk', malzemeKod: 'ORN-HM-01', malzemeTuru: 'hammadde', birim: 'kg',
    tedarikciPartiNo: 'P-01', dokumNo: 'D-01', sertifikaNo: 'S-01', giris: '2026-11-12T06:15:00.000Z', girisMiktar: '120.000', belgeNo: 'MK-000045',
    konumKod: 'ORN-KRN-01', miktar: '120.000', kaliteDurumu: 'karar_bekliyor', malKabulSatirId: 9,
    ozellik: { kalite: '42CrMo4', durum: 'Islah (+QT)', islem: 'Gerilim giderme', olcu: 'Ø50×3000 mm' }, tedarikci: 'Örnek Çelik A.Ş.', gkkyeGirdi: true, gkk: null, ...ek,
  });
  const gkk = (ek: Partial<MalzemeGirisOzeti> = {}): MalzemeGirisOzeti => ({
    gkkNo: 'GKK-2026-0007', gkkZaman: '2026-11-12T11:20:00.000Z', kabulMiktar: '117.000', hataliMiktar: '3.000', karar: null, ncrNo: null, not: null, ...ek,
  });
  const basim = new Date('2026-11-12T11:20:00.000Z');

  test('durum bandı: GKK yazılmamış mal kabul MAL KABUL, GKK hatalısı karar bekliyorsa HATALI, mal kabulsüz karar bekleyen KARAR BEKLİYOR; hatalı ve red çerçeveli', () => {
    assert.deepEqual(malzemeBandi('karar_bekliyor', true, null), { ad: 'MAL KABUL', alt: 'GKK bekliyor · kullanılamaz', simge: 'cizgili:bekliyor', cerceve: false });
    assert.deepEqual(malzemeBandi('karar_bekliyor', true, gkk()), { ad: 'HATALI', alt: 'Kalite kararı bekliyor · kullanılamaz', simge: 'siyah:hatali', cerceve: true });
    assert.equal(malzemeBandi('karar_bekliyor', false, null)?.ad, 'KARAR BEKLİYOR');
    assert.deepEqual(malzemeBandi('serbest', true, gkk()), { ad: 'SERBEST', alt: 'Kullanılabilir', simge: 'beyaz:onay', cerceve: false });
    assert.equal(malzemeBandi('sartli', true, gkk({ karar: 'sartli_kabul', not: 'yalnız kaba işlemede' }))?.alt, 'Şart: yalnız kaba işlemede');
    assert.equal(malzemeBandi('sartli', false, null)?.alt, 'Şartla kullanılır');
    assert.deepEqual(malzemeBandi('red', true, gkk({ karar: 'red' })), { ad: 'RED', alt: 'Tedarikçiye iade · kullanılamaz', simge: 'siyah:red', cerceve: true });
    assert.equal(malzemeBandi('red', false, null)?.alt, 'Red · kullanılamaz');
    assert.equal(malzemeBandi(null, true, null), null);
  });

  test('GKK sonucu miktar ve karardan çıkar (3118): kabul, hatalı, şartlı, hatalı kabul, kısmi kabul, ret', () => {
    assert.equal(gkkSonucu(gkk({ kabulMiktar: '120.000', hataliMiktar: '0.000' }), 'kg'), 'kabul 120 kg');
    assert.equal(gkkSonucu(gkk(), 'kg'), 'hatalı 3 kg');
    assert.equal(gkkSonucu(gkk({ karar: 'sartli_kabul' }), 'kg'), 'şartlı 3 kg');
    assert.equal(gkkSonucu(gkk({ karar: 'kabul' }), 'kg'), 'hatalı kabul 3 kg');
    assert.equal(gkkSonucu(gkk({ karar: 'red' }), 'kg'), 'kısmi kabul 117/120 kg');
    assert.equal(gkkSonucu(gkk({ kabulMiktar: '0.000', hataliMiktar: '5.000', karar: 'red' }), 'kg'), 'ret');
  });

  test('değerler: üst bant, bu etiketin miktarı ve konumu, kart özellikleri, tedarikçi, sertifika, giriş ve GKK; eski lot alanları da dolar', () => {
    const d = malzemeEtiketiDegerleri(girdi(), basim);
    assert.equal(d.qr, 'CM1/LOT:LT-000123/TPN:P-01/DKM:D-01/SRT:S-01/MK:MK-000045/GT:261112/DRM:KBK/BT:261112');
    assert.equal(d.durumBant, 'MAL KABUL');
    assert.equal(d.cerceve, null);
    assert.equal(d.bakiye, '120 kg · ORN-KRN-01');
    assert.equal(d.basimZamani, '12.11.2026 14:20');
    assert.equal(d.tur, 'HAMMADDE');
    assert.deepEqual([d.olcu, d.kalite, d.temper, d.islem, d.tedarikci], ['Ø50×3000 mm', '42CrMo4', 'Islah (+QT)', 'Gerilim giderme', 'Örnek Çelik A.Ş.']);
    assert.equal(d.sertifika, 'S-01 · Döküm D-01 · Parti P-01');
    assert.equal(d.girisSatiri, '12.11.2026 · 120 kg · MK-000045');
    assert.equal(d.gkk, 'Bekliyor');
    assert.deepEqual([d.lotNo, d.malzeme, d.kart, d.parti, d.giris], ['LT-000123', 'Örnek çubuk · ORN-HM-01', 'Kart 42 · Hammadde', 'Parti P-01 · Döküm D-01 · Sertifika S-01', '12.11.2026 · 120 kg · MK-000045']);
  });

  test('GKK satırı: numara, gün, sonuç ve NCR; GKK istemeyen kart "Gerekmez"; mal kabulsüz lotta satır yok; hatalı çerçeve alır', () => {
    assert.equal(malzemeEtiketiDegerleri(girdi({ gkkyeGirdi: false, kaliteDurumu: 'serbest' }), basim).gkk, 'Gerekmez');
    assert.equal(malzemeEtiketiDegerleri(girdi({ malKabulSatirId: null, gkkyeGirdi: null, belgeNo: null, girisMiktar: null }), basim).gkk, null);
    const h = malzemeEtiketiDegerleri(girdi({ gkk: gkk({ ncrNo: 'NCR-ORN-3' }), miktar: '3.000' }), basim);
    assert.deepEqual([h.durumBant, h.cerceve, h.bakiye, h.gkk], ['HATALI', 'evet', '3 kg · ORN-KRN-01', 'GKK-2026-0007 · 12.11.2026 · hatalı 3 kg · NCR-ORN-3']);
    assert.equal(malzemeEtiketiDegerleri(girdi({ gkk: gkk({ gkkNo: null, kabulMiktar: '120.000', hataliMiktar: '0.000' }), kaliteDurumu: 'serbest' }), basim).gkk, '12.11.2026 · kabul 120 kg');
  });

  test('4647: rafa konan malzeme nereden ve ne zaman geldiğini söyler: GİRİŞ giriş günü, mal kabul ve sipariş no; 100x100 bütün satırları basar, GKK no ÇIKTIĞI\'nda', () => {
    assert.equal(malzemeEtiketiDegerleri(girdi({ siparisNo: 'SA-2471' }), basim).girisKaynagi, '12.11.2026 · MK-000045 · Sip. SA-2471');
    assert.equal(malzemeEtiketiDegerleri(girdi(), basim).girisKaynagi, '12.11.2026 · MK-000045');
    assert.equal(malzemeEtiketiDegerleri(girdi({ musteriMali: 'Müşterinin malı: ORN Müşteri' }), basim).tedarikci, 'Müşterinin malı: ORN Müşteri', '5459: malı gönderen müşteridir');
    assert.equal(malzemeEtiketiDegerleri(girdi({ belgeNo: null, siparisNo: null }), basim).girisKaynagi, '12.11.2026');
    const d = malzemeEtiketiDegerleri(girdi({ siparisNo: 'SA-2471', gkk: gkk({ kabulMiktar: '120.000', hataliMiktar: '0.000', karar: 'kabul' }), kaliteDurumu: 'serbest' }), basim);
    for (const anahtar of ['malzeme-etiketi-100x100', 'malzeme-durum-100x100']) {
      const s = HAZIR_SABLONLAR.find((x) => x.anahtar === anahtar)!;
      const yazilar = yerlesim(s, d, false).flatMap((x) => (x.tur === 'metin' ? [x.satirlar.join(' ')] : []));
      for (const y of ['GİRİŞ', '12.11.2026 · MK-000045 · Sip. SA-2471', 'TEDARİKÇİ', 'Örnek Çelik A.Ş.', 'GKK', '12.11.2026 · kabul 120 kg', 'GKK · GKK-2026-0007', 'ÖLÇÜ · KALİTE', 'SERTİFİKA', 'S-01 · Döküm D-01 · Parti P-01']) {
        assert.ok(yazilar.includes(y), `${anahtar}: ${y} yok (${yazilar.join(' | ')})`);
      }
    }
  });

  test('stoğu kalmamış lot: durum bandı, miktar ve basım saati basılmaz; boş özellik satırları basılmaz', () => {
    const d = malzemeEtiketiDegerleri(girdi({ kaliteDurumu: null, konumKod: null, miktar: null, ozellik: null, tedarikci: null }), basim);
    assert.deepEqual([d.durumBant, d.bantSimge, d.bakiye, d.basimZamani, d.olcu, d.tedarikci], [null, null, null, null, null, null]);
    const s = HAZIR_SABLONLAR.find((x) => x.anahtar === 'malzeme-etiketi-100x50')!;
    const ogeler = yerlesim(s, d, false);
    assert.equal(ogeler.some((o) => o.tur === 'simge'), false);
    assert.equal(ogeler.filter((o) => o.tur === 'metin').some((o) => o.satirlar.join(' ').includes('ÖLÇÜ')), false);
  });

  test('4475 D6 yerleşim: iki türde aynı ortak malzeme etiketi, ilk sırada; tür, ÇIKTIĞI, SONRAKİ ve STATÜ küçülmeden sığar; kalın çerçeve yalnız redde', () => {
    // 4602: türün varsayılanı 100x100 karedir; 100x50 aynı ortak etiket olarak seçilebilir kalır.
    const ilk = (tur: string) => HAZIR_SABLONLAR.filter((x) => x.tur === tur)[0]!;
    assert.deepEqual([ilk('lot').anahtar, ilk('kalite-durum').anahtar], ['malzeme-etiketi-100x100', 'malzeme-durum-100x100']);
    assert.deepEqual(ilk('lot').ogeler, ilk('kalite-durum').ogeler);
    const lot = HAZIR_SABLONLAR.find((x) => x.anahtar === 'malzeme-etiketi-100x50')!, kalite = HAZIR_SABLONLAR.find((x) => x.anahtar === 'malzeme-durum-100x50')!;
    assert.deepEqual(lot.ogeler, kalite.ogeler);
    const teslim = HAZIR_SABLONLAR.find((x) => x.anahtar === 'teslim-100x50')!;
    const basliklar = (o: ReturnType<typeof yerlesim>) => o.flatMap((x) => (x.tur === 'metin' ? [x.satirlar.join(' ')] : []));
    for (const ortak of ['MALZEME ETİKETİ', 'ÇIKTIĞI', 'SONRAKİ →', 'ADET', 'STATÜ']) {
      assert.ok(basliklar(yerlesim(lot, malzemeEtiketiDegerleri(girdi(), basim), false)).includes(ortak), `lot ${ortak}`);
      assert.ok(basliklar(yerlesim(teslim, ORNEK_DEGERLER.teslim, false)).includes(ortak), `teslim ${ortak}`);
    }
    for (const durum of ['karar_bekliyor', 'serbest', 'sartli', 'red'] as const) {
      const d = malzemeEtiketiDegerleri(girdi({ kaliteDurumu: durum, gkk: durum === 'karar_bekliyor' ? null : gkk({ karar: durum === 'sartli' ? 'sartli_kabul' : durum === 'red' ? 'red' : 'kabul', not: 'yalnız kaba işlemede' }) }), basim);
      const ogeler = yerlesim(lot, d, false);
      // Aynı metin başlıkta ve satır adında da geçebilir (MAL KABUL, GKK): değerin en az bir yerde tam boyda basılması yeter.
      for (const [alan, enAz] of [['turEtiketi', 1.9], ['sonraki', 2.5], ['statu', 2.8], ['durumAlt', 2.5], ['tedarikci', 2.5], ['gkkOzet', 1.5]] as const) {
        assert.ok(ogeler.some((x) => x.tur === 'metin' && x.satirlar.join(' ') === d[alan] && x.yaziMm >= enAz), `${durum} ${alan}`);
      }
      const cerceve = ogeler.some((o) => o.tur === 'kutu' && o.genislik === 100 && o.yukseklik === 50);
      assert.equal(cerceve, durum === 'red', durum);
    }
    // Arayüz D6 fark: redde kısmi kabul ve NCR'li GKK satırı kesilmez; GKK no ÇIKTIĞI'nda yazar.
    const red = malzemeEtiketiDegerleri(girdi({ kaliteDurumu: 'red', gkk: gkk({ karar: 'red', kabulMiktar: '117.000', hataliMiktar: '3.000', ncrNo: 'NCR-ORN-3' }) }), basim);
    assert.equal(red.gkkOzet, '12.11.2026 · kısmi kabul 117/120 kg · NCR-ORN-3');
    assert.ok(yerlesim(lot, red, false).some((x) => x.tur === 'metin' && x.satirlar.join(' ') === red.gkkOzet), 'red GKK satırı tam');
  });

  test('4475 D6 lot rotası: mal kabulde GKK bekleyen GKK\'ya, GKK\'sız depoya; GKK kararı depoya, redde iade; mal kabulsüz lot depodan', () => {
    const r = (x: Partial<MalzemeEtiketiGirdisi>) => { const d = malzemeEtiketiDegerleri(girdi(x), basim); return [d.turEtiketi, d.yapildigi, d.sonraki]; };
    assert.deepEqual(r({}), ['MAL KABUL', 'MAL KABUL · MK-000045', 'GKK']);
    assert.deepEqual(r({ gkkyeGirdi: false, kaliteDurumu: 'serbest' }), ['MAL KABUL', 'MAL KABUL · MK-000045', 'DEPO · ORN-KRN-01']);
    assert.deepEqual(r({ gkk: gkk({ karar: 'kabul' }), kaliteDurumu: 'serbest' }), ['GKK', 'GKK · GKK-2026-0007', 'DEPO · ORN-KRN-01']);
    assert.deepEqual(r({ gkk: gkk({ karar: 'red' }), kaliteDurumu: 'red' }), ['GKK', 'GKK · GKK-2026-0007', 'İADE']);
    assert.deepEqual(r({ gkk: gkk(), kaliteDurumu: 'karar_bekliyor' }), ['GKK', 'GKK · GKK-2026-0007', 'KALİTE KARARI']);
    assert.deepEqual(r({ malKabulSatirId: null, gkkyeGirdi: null, belgeNo: null, kaliteDurumu: 'serbest' }), ['DEPO', 'GİRİŞ', 'DEPO · ORN-KRN-01']);
    // Kalite yoldan bağımsız önce gelir (Risk U1); GKK beklemenin iki koşulu ayrı ayrı (Test D6-1).
    assert.deepEqual(r({ gkkyeGirdi: false, kaliteDurumu: 'karar_bekliyor' }), ['MAL KABUL', 'MAL KABUL · MK-000045', 'KALİTE KARARI'], 'GKK\'sız, karar bekleyen');
    assert.deepEqual(r({ gkkyeGirdi: true, kaliteDurumu: 'serbest' }), ['MAL KABUL', 'MAL KABUL · MK-000045', 'DEPO · ORN-KRN-01'], 'GKK\'ya girmiş, GKK kaydı yok, serbest');
    assert.deepEqual(r({ gkkyeGirdi: false, kaliteDurumu: 'red' }), ['MAL KABUL', 'MAL KABUL · MK-000045', 'İADE'], 'GKK\'sız red');
    assert.deepEqual(r({ malKabulSatirId: null, gkkyeGirdi: null, belgeNo: null, kaliteDurumu: 'karar_bekliyor' }), ['DEPO', 'GİRİŞ', 'KALİTE KARARI']);
    assert.deepEqual(r({ malKabulSatirId: null, gkkyeGirdi: null, belgeNo: null, kaliteDurumu: 'red' }), ['DEPO', 'GİRİŞ', 'İADE']);
    const d = malzemeEtiketiDegerleri(girdi({ gkk: gkk({ karar: 'sartli_kabul', not: 'yalnız kaba işlemede' }), kaliteDurumu: 'sartli' }), basim);
    assert.deepEqual([d.adet, d.statu, d.durumAlt, d.olcuKalite], ['120 kg', 'ŞARTLI KABUL', 'Şart: yalnız kaba işlemede', 'Ø50×3000 mm · 42CrMo4 · Islah (+QT)']);
  });

  test('4592 D6: kabul alanındaki kullanılabilir lot SONRAKİ\'de rafa gider (önerilen gözle); rafa kalkmış lot konum kodu; kalite önce', () => {
    const sonraki = (x: Partial<MalzemeEtiketiGirdisi>) => malzemeEtiketiDegerleri(girdi(x), basim).sonraki;
    const kabulde = { konumKod: 'KABUL', konumTur: 'kabul' };
    assert.equal(sonraki({ ...kabulde, gkk: gkk({ karar: 'kabul' }), kaliteDurumu: 'serbest', rafOnerisi: 'ORN-A-01-02' }), 'DEPO KABUL');
    assert.equal(sonraki({ ...kabulde, gkk: gkk({ karar: 'kabul' }), kaliteDurumu: 'serbest', rafOnerisi: null }), 'DEPO KABUL');
    assert.equal(sonraki({ ...kabulde, gkk: gkk({ karar: 'sartli_kabul' }), kaliteDurumu: 'sartli', rafOnerisi: 'ORN-A-01-02' }), 'DEPO KABUL');
    assert.equal(sonraki({ ...kabulde, gkkyeGirdi: false, kaliteDurumu: 'serbest', rafOnerisi: 'ORN-A-01-02' }), 'DEPO KABUL', 'GKK\'sız kart');
    // Rafa kalkmış lot: bugünkü gibi konumu; kabulde ama kalite bekleyen ya da red: kalite önce (Risk U1).
    assert.equal(sonraki({ konumKod: 'ORN-A-01-02', konumTur: 'raf_gozu', gkk: gkk({ karar: 'kabul' }), kaliteDurumu: 'serbest', rafOnerisi: null }), 'DEPO · ORN-A-01-02');
    assert.equal(sonraki({ ...kabulde, gkk: null, gkkyeGirdi: true, kaliteDurumu: 'karar_bekliyor', rafOnerisi: null }), 'GKK');
    assert.equal(sonraki({ ...kabulde, gkk: gkk({ karar: 'red' }), kaliteDurumu: 'red', rafOnerisi: null }), 'İADE');
    // Ortak etiket yerleşiminde (4595) SONRAKİ köşede tek satır: raf gözü kodu (raf-bölme-kat) tam boyda, uzun kod küçülür ama kesilmez.
    const lot = HAZIR_SABLONLAR.filter((x) => x.tur === 'lot')[0]!;
    const yer = (rafOnerisi: string | null) => {
      const d = malzemeEtiketiDegerleri(girdi({ ...kabulde, gkk: gkk({ karar: 'kabul' }), kaliteDurumu: 'serbest', rafOnerisi }), basim);
      const o = yerlesim(lot, d, false).find((x) => x.tur === 'metin' && x.satirlar.join(' ') === d.sonraki);
      return o?.tur === 'metin' ? o : undefined;
    };
    for (const goz of ['AB-12-03', null]) assert.ok((yer(goz)?.yaziMm ?? 0) >= 2.5, String(goz));
    assert.ok(yer('ORN-AB-12-03-UZUN'), 'uzun göz kodu kesilmez');
  });
});

describe('4404 malzeme etiketi (teslim)', () => {
  const t = {
    id: 124, no: 'TS-000124', malzemeKod: 'ORN-FL-01', malzemeAd: 'Örnek flanş', miktar: '40.000', birim: 'adet', statuAd: 'OP 20 sonrası',
    kaynak: { ad: 'Örnek Freze 1', opNo: 20 }, hedef: { ad: 'Örnek Kontrol', opNo: 30 }, uretimEmriId: 4512, emirNo: 'UE-004512', lotNo: 'ORN-LT-1',
    gonderenAd: 'Örnek Operatör', gonderim: '2026-12-11T11:05:00Z',
  };
  test('kod teslimi gösterir; yapıldığı ve sonraki adım noyla, adet birimle; kod emir, adet, sonraki adım ve lot taşır', () => {
    const d = teslimDegerleri(t, new Date('2026-12-11T11:06:00Z'));
    assert.deepEqual(kodTuru(d['qr']!), { tur: 'teslim', deger: '124', bicim: 'kimlik' });
    assert.deepEqual(cm1Coz(d['qr']!)!.alanlar.map((a) => `${a.anahtar}:${a.deger}`).slice(0, 5), ['TS:124', 'UE:4512', 'ADT:40', 'OP:30', 'LOT:ORN-LT-1']);
    assert.equal(d['yapildigi'], 'OP 20 · Örnek Freze 1');
    assert.equal(d['sonraki'], 'OP 30 · Örnek Kontrol');
    assert.equal(d['adet'], '40 adet');
    assert.equal(d['parca'], 'ORN-FL-01 · Örnek flanş');
  });
  test('rotasız ve lotsuz teslimde adım no ve lot boş, statüsüz teslim Serbest (uydurulmaz)', () => {
    const d = teslimDegerleri({ ...t, kaynak: { ad: 'Örnek depo', opNo: null }, hedef: { ad: '', opNo: null }, lotNo: null, statuAd: null, uretimEmriId: null, emirNo: null }, new Date('2026-12-11T11:06:00Z'));
    assert.equal(d['yapildigi'], 'Örnek depo');
    assert.equal(d['sonraki'], null);
    assert.equal(d['lot'], null);
    assert.equal(d['emirNo'], null);
    assert.equal(d['statu'], 'Serbest');
    assert.equal(cm1Coz(d['qr']!)!.alanlar.some((a) => a.anahtar === 'LOT' || a.anahtar === 'OP' || a.anahtar === 'UE'), false);
  });
  // 4475 ortak malzeme etiketi: köşedeki tür etiketin nereden çıktığıdır; depodan çıkan "DEPO", adımdan çıkan "OP ÇIKIŞI".
  test('tür: depodan DEPO ve çıktığı yer DEPO ile başlar; adımdan OP ÇIKIŞI; adımı bilinmeyen istasyondan TESLİM', () => {
    const depo = teslimDegerleri({ ...t, kaynak: { ad: 'Örnek raf A01', opNo: null, depo: true }, hedef: { ad: 'Örnek Torna 1', opNo: 10 } }, new Date('2026-12-11T11:06:00Z'));
    assert.equal(depo['turEtiketi'], 'DEPO');
    assert.equal(depo['yapildigi'], 'DEPO · Örnek raf A01');
    assert.equal(depo['sonraki'], 'OP 10 · Örnek Torna 1');
    assert.equal(teslimDegerleri(t, new Date('2026-12-11T11:06:00Z'))['turEtiketi'], 'OP ÇIKIŞI');
    assert.equal(teslimDegerleri({ ...t, kaynak: { ad: 'Örnek ara alan', opNo: null, depo: false } }, new Date('2026-12-11T11:06:00Z'))['turEtiketi'], 'TESLİM');
  });
  test('4475 D7: son adımdan çıkan OP ÇIKIŞI; SONRAKİ depoya DEPO, sevkiyata SEVK ile başlar, adet teslim edilen', () => {
    const z = new Date('2026-12-11T11:06:00Z');
    const depoya = teslimDegerleri({ ...t, miktar: '12.000', kaynak: { ad: 'Örnek Kontrol', opNo: 40 }, hedef: { ad: 'Örnek zemin 1', opNo: null, depo: true } }, z);
    assert.deepEqual([depoya['turEtiketi'], depoya['yapildigi'], depoya['sonraki'], depoya['adet']], ['OP ÇIKIŞI', 'OP 40 · Örnek Kontrol', 'DEPO · Örnek zemin 1', '12 adet']);
    const sevke = teslimDegerleri({ ...t, kaynak: { ad: 'Örnek Kontrol', opNo: 40 }, hedef: { ad: 'Örnek sevk alanı', opNo: null, sevk: true } }, z);
    assert.equal(sevke['sonraki'], 'SEVK · Örnek sevk alanı');
  });
  test('ortak etiket yerleşimi: tür köşesi, ÇIKTIĞI ve SONRAKİ başlıkları basılır', () => {
    const s = HAZIR_SABLONLAR.find((x) => x.anahtar === 'teslim-100x50')!;
    const alanlar = s.ogeler.flatMap((o) => (o.tur === 'metin' ? [o.alan] : []));
    for (const a of ['turEtiketi', 'tsNo', 'yapildigi', 'sonraki', '=ÇIKTIĞI', '=SONRAKİ →']) assert.ok(alanlar.includes(a), a);
  });
  test('yoldaki teslim etiketi bekler; gönderimden sonra basılan ya da atlanan düşer, önceki basım saymaz', () => {
    const satir = { id: 124, no: 'TS-000124', malzemeAd: 'Örnek flanş', miktar: '40', emirNo: 'UE-004512', gonderim: '2026-12-11T11:05:00Z' };
    assert.equal(teslimBekleyenleri([satir], new Map()).length, 1);
    assert.equal(teslimBekleyenleri([satir], new Map([[124, '2026-12-11T11:04:00Z']])).length, 1);
    assert.equal(teslimBekleyenleri([satir], new Map([[124, '2026-12-11T11:06:00Z']])).length, 0);
    assert.equal(teslimBekleyenleri([satir], new Map(), new Map([[124, '2026-12-11T11:06:00Z']])).length, 0);
    assert.deepEqual(teslimBekleyenleri([satir], new Map())[0], { tur: 'teslim', id: 124, baslik: 'TS-000124', ayrinti: 'Örnek flanş · 40 adet · UE-004512', zaman: satir.gonderim, etiketSayisi: 1 });
  });
});

describe('4570 teslimsiz üretim etiketi', () => {
  const e = {
    id: 9, no: 'ET-000009', malzemeId: 77, malzemeKod: 'ORN-MIL-01', malzemeAd: 'Örnek mil', miktar: '150.000', birim: 'adet', statuAd: 'OP 10 sonrası',
    kaynak: { ad: 'Örnek Torna 1', opNo: 10 }, hedef: { ad: 'Torna (CNC)', opNo: 20 }, uretimEmriId: 4512, emirNo: 'ORN-UE-1', lotNo: 'ORN-LT-1',
    gonderenAd: 'Örnek Operatör', gonderim: '2026-12-17T08:00:00Z',
  };
  const z = new Date('2026-12-17T08:01:00Z');
  test('T22 teslim yerleşimi: çıkış OP 10, sonraki aynı istasyondaki OP 20; fason SONRAKİ FASON ile başlar; belge no etiket numarası', () => {
    const d = uretimEtiketiDegerleri(e, z);
    assert.deepEqual([d['turEtiketi'], d['yapildigi'], d['sonraki'], d['adet'], d['tsNo']], ['OP ÇIKIŞI', 'OP 10 · Örnek Torna 1', 'OP 20 · Torna (CNC)', '150 adet', 'ET-000009']);
    const f = uretimEtiketiDegerleri({ ...e, hedef: { ad: 'Isıl işlem', opNo: 30, fason: true } }, z);
    assert.equal(f['sonraki'], 'FASON · OP 30 · Isıl işlem');
    // 5415: bırakılan yer ve firma; firma seçilmediyse yazar, işi artık açık değilse yazmaz.
    const b = uretimEtiketiDegerleri({ ...e, kaynak: { ...e.kaynak, birakildi: 'Çıkış alanı: Örnek Tesviye' }, hedef: { ad: 'Kaplama', opNo: 60, fason: true, firma: 'ORN Firma' } }, z);
    assert.equal(b['sonraki'], 'FASON · OP 60 · Kaplama · ORN Firma');
    assert.deepEqual([b['sonrakiOp'], b['sonrakiYer']?.split(SATIR_BASI)], ['OP 60', ['FASON · Kaplama', 'ORN Firma']]);
    assert.equal(b['cikanYer']?.split(SATIR_BASI).at(-1), 'Çıkış alanı: Örnek Tesviye');
    assert.match(String(uretimEtiketiDegerleri({ ...e, hedef: { ad: 'Kaplama', opNo: 60, fason: true, firma: null } }, z)['sonraki']), /Firma seçilmedi$/);
  });
  test('QR teslim kimliği değildir: malzeme önekiyle kartı gösterir, emir, adet, sonraki OP ve lot taşır', () => {
    const d = uretimEtiketiDegerleri(e, z);
    assert.deepEqual(kodTuru(d['qr']!), { tur: 'malzeme', deger: '77' });
    assert.deepEqual(cm1Coz(d['qr']!)!.alanlar.map((a) => `${a.anahtar}:${a.deger}`).slice(0, 5), ['MLZ:77', 'UE:4512', 'ADT:150', 'OP:20', 'LOT:ORN-LT-1']);
    assert.equal(cm1Coz(uretimEtiketiDegerleri({ ...e, lotNo: null }, z)['qr']!)!.alanlar.some((x) => x.anahtar === 'LOT'), false, '5703: lotu bilinmeyen parçanın kodunda lot yok');
  });
  test('teslim şablonuyla basılır, deftere kendi türüyle yazılır (teslim kimliğiyle karışmaz); geçmişten yeniden basılır', () => {
    assert.equal(kayitSablonTuru('acilis-satiri'), 'lot', '4596');
    assert.equal(defterTuru('acilis-satiri'), 'acilis-satiri');
    assert.equal(defterKayitTuru('acilis-satiri'), 'acilis-satiri');
    assert.equal(darBasmaEngeli(false, 'acilis-satiri'), null, '4596: sayan kendi paletinin etiketini basar');
    assert.equal(kayitSablonTuru('uretim-etiketi'), 'teslim');
    assert.equal(defterTuru('uretim-etiketi'), 'uretim-etiketi');
    assert.equal(defterTuru('teslim'), 'teslim');
    assert.equal(defterKayitTuru('uretim-etiketi'), 'uretim-etiketi');
  });
});

describe('4404 k6: okuması olmayan basma işlemi', () => {
  test('yalnız malzeme etiketi (teslim) basılır; başka tür ve kayıtsız deneme reddedilir; okuyan kişi etkilenmez', () => {
    assert.equal(darBasmaEngeli(false, 'teslim'), null);
    assert.equal(darBasmaEngeli(false, 'uretim-etiketi'), null, '4570: sunucuda yazılmış üretim etiketi kaydı');
    for (const tur of ['mal-kabul', 'lot', 'refakat-partisi', 'sevk-koli', null] as const) {
      assert.equal(darBasmaEngeli(false, tur), DAR_BASMA_ILETISI, String(tur));
      assert.equal(darBasmaEngeli(true, tur), null, String(tur));
    }
  });
  test('4891 a: hatalı parça etiketini operatör basar ama listeden düşüremez; malzeme etiketini düşürür', () => {
    assert.equal(darBasmaEngeli(false, 'hatali-parca'), null);
    assert.match(darAtlamaEngeli(false, 'hatali-parca')!, /Etiket Merkezi izni/);
    assert.equal(darAtlamaEngeli(true, 'hatali-parca'), null);
    assert.equal(darAtlamaEngeli(false, 'teslim'), null);
    assert.equal(darAtlamaEngeli(false, 'mal-kabul'), DAR_BASMA_ILETISI);
  });
  test('çıkmadı yalnız kendi baskısında; okuyan herkesinkini işaretler', () => {
    assert.equal(darCikmadiEngeli(false, 7, 7), null);
    assert.match(darCikmadiEngeli(false, 8, 7)!, /kendi baskınızı/);
    assert.equal(darCikmadiEngeli(true, 8, 7), null);
  });
});

test('4871: menü iki maddedir; Yazıcılar yalnız okuyana ya da yazıcı yazana açılır', () => {
  const maddeler = ETIKET_MERKEZI_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.map((m) => [m.baslik, m.yol]));
  assert.deepEqual(maddeler, [['Etiket bas', '/etiket-merkezi'], ['Yazıcılar', '/etiket-merkezi/yazicilar']]);
  const yazicilar = ETIKET_MERKEZI_IKINCI_MENU.gruplar[0].maddeler[1];
  assert.deepEqual([yazicilar.islem, ...yazicilar.veya], ['etiket-merkezi.yazici-yaz', 'etiket-merkezi.oku']);
});

describe('4871: basım izi', () => {
  const an = new Date('2026-12-23T11:20:00Z');
  const once = ['2026-12-20T08:00:00.000Z', '2026-12-22T08:00:00.000Z'];
  test('tek kâğıtlı türde tekrar basım sayısı ve zamanı; ilk basımda iz yok', () => {
    assert.equal(basimIzi('teslim', [], null, an), null);
    assert.equal(basimIzi('teslim', once, null, an), '3. basım 23.12 14:20');
  });
  test('hatalı parçada karar verilince etiket değişir: önceki basımlar sayılmaz', () => {
    assert.equal(basimIzi('hatali-parca', once, '2026-12-21T00:00:00.000Z', an), '2. basım 23.12 14:20');
    assert.equal(basimIzi('hatali-parca', once, '2026-12-23T00:00:00.000Z', an), null);
  });
  test('bir kayıttan çok kâğıt çıkan türlerde sayı yazılmaz, yalnız zaman; yer etiketinde ikisi de yok', () => {
    for (const t of ['lot', 'mal-kabul', 'kalite-durum', 'sevk-koli', 'acilis-satiri'] as const) assert.equal(basimIzi(t, once, null, an), 'Basım 23.12 14:20', t);
    for (const t of ['konum', 'raf', 'istasyon', 'malzeme'] as const) assert.equal(basimIzi(t, once, null, an), null, t);
  });
});

test('4871: istemcinin tür ve ölçü tablosundaki her tasarım sunucuda vardır; türü ve ölçüsü tutar, bütün şablon türleri tablodadır', () => {
  for (const [tur, olculer] of Object.entries(TUR_TASARIMLARI)) {
    for (const [olcu, anahtar] of Object.entries(olculer)) {
      const s = HAZIR_SABLONLAR.find((x) => x.anahtar === anahtar);
      assert.ok(s, anahtar);
      assert.deepEqual([s.tur, `${String(s.genislik)}x${String(s.yukseklik)}`], [tur, olcu], anahtar);
    }
  }
  assert.deepEqual(Object.keys(TUR_TASARIMLARI).sort(), [...SABLON_TURLERI].sort());
});
