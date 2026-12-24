import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { EskiKayitSatiri } from '#paylasilan/sozlesme/stok-eski-kayit.ts';
import { eskiKayitDuzeltGovdesi } from '#paylasilan/sozlesme/stok-eski-kayit.ts';
import { ayniMiktar, cikanKalemKarari, degisenKayitlar, donusunAdediZamanla, ELLE, fasonTeslimiKarari, sadeMiktar, type CikanKalem, type FasonTeslimi } from './eski-kayit-kurallar.ts';

describe('eski kayıtlar: fason teslimi (4839)', () => {
  const t = (x: Partial<FasonTeslimi> = {}): FasonTeslimi => ({
    siparisBirimi: 'Adet', stokBirimi: 'kg', stokMiktari: '5', net: '5.0000', stokNet: '5.0000', kayitSayisi: 1, adetBiliniyor: true, dogru: '2', talepDurumu: 'siparis_verildi', ayriliyor: false, ...x,
  });
  test('stok miktarı yazılmış teslim yanlıştır; doğru yazılan, birimi aynı olan ve düzeltilmiş olan listelenmez', () => {
    assert.deepEqual(fasonTeslimiKarari(t()), { dogru: '2', elleNedeni: null });
    assert.equal(fasonTeslimiKarari(t({ dogru: '5' })), null, 'bire bir karşılık');
    assert.equal(fasonTeslimiKarari(t({ net: '2', stokNet: '5' })), null, 'iki miktarı ayrı yazılmış');
    assert.equal(fasonTeslimiKarari(t({ stokBirimi: ' ADET ' })), null, 'birim aynı: sayı farkı bu hata değildir');
    assert.deepEqual(fasonTeslimiKarari(t({ net: '2.5', stokNet: '2.5000', stokMiktari: '2.5', dogru: '2.4999' })), { dogru: '2.4999', elleNedeni: null }, 'dört hane karşılaştırılır');
  });
  test('kesin bilinmeyen ya da yazılamayan satır elledir', () => {
    for (const [x, neden] of [
      [{ adetBiliniyor: false, dogru: null }, ELLE.esBelirsiz], [{ dogru: null }, ELLE.birimYok], [{ kayitSayisi: 3 }, ELLE.degistirilmis], [{ stokMiktari: '7' }, ELLE.degistirilmis],
      [{ talepDurumu: 'teslim_alindi' }, ELLE.siparisDurumu], [{ ayriliyor: true }, ELLE.ayriliyor],
    ] as const) assert.equal(fasonTeslimiKarari(t(x))?.elleNedeni, neden);
  });
  test('izi kaybolmuş dönüş: aynı işlemdeki dönüşler belgedeki satırlarla birebir sayıdaysa sırayla eşlenir', () => {
    const z = (sn: number) => new Date(Date.UTC(2026, 10, 2, 9, 0, sn)).toISOString();
    const satir = (isSirasi: number, isSatirSayisi = 2) => ({ zaman: z(0), isSirasi, isSatirSayisi });
    const donusler = [{ zaman: z(1), adet: 3 }, { zaman: z(2), adet: 4 }, { zaman: z(30), adet: 9 }];
    assert.deepEqual([0, 1].map((i) => donusunAdediZamanla(satir(i), [z(0), z(20)], donusler)), [3, 4], 'sonraki belgenin dönüşü alınmaz');
    assert.equal(donusunAdediZamanla(satir(0), [z(0)], donusler), null, 'fazla dönüş: tahmin yok');
    assert.equal(donusunAdediZamanla(satir(0, 1), [z(0)], [{ zaman: z(60), adet: 3 }]), null, 'geç dönüş başka işlemindir');
    assert.equal(donusunAdediZamanla(satir(0, 1), [z(0)], [{ zaman: new Date(Date.UTC(2026, 10, 2, 8, 59, 59)).toISOString(), adet: 3 }]), null, 'önceki dönüş');
  });
});

describe('eski kayıtlar: erken çıkan ürün (4726)', () => {
  const k = (x: Partial<CikanKalem> = {}): CikanKalem => ({ adet: '4.0000', cikan: '2', erken: true, stokIzlenir: true, emirBitti: true, saglam: 4, faturaNolari: [], ...x });
  test('çıkandan büyük yazılmış kalem yanlıştır; eşit ya da küçük kalem değildir', () => {
    assert.deepEqual(cikanKalemKarari(k()), { dogru: '2', elleNedeni: null });
    assert.deepEqual([cikanKalemKarari(k({ cikan: '4' })), cikanKalemKarari(k({ cikan: '5' }))], [null, null]);
  });
  test('hareketsiz çıkış yalnız erken çıkışta ve stoğu izlenen üründe elle bakılır', () => {
    assert.deepEqual(cikanKalemKarari(k({ cikan: null })), { dogru: null, elleNedeni: ELLE.hareketYok });
    assert.deepEqual([cikanKalemKarari(k({ cikan: null, erken: false })), cikanKalemKarari(k({ cikan: null, stokIzlenir: false }))], [null, null]);
  });
  test('faturalı, yeniden açılmış ve sağlamı yazılmamış emir elledir', () => {
    assert.match(cikanKalemKarari(k({ faturaNolari: ['ORN-1', 'ORN-2'] }))!.elleNedeni!, /ORN-1, ORN-2/);
    assert.equal(cikanKalemKarari(k({ emirBitti: false, saglam: null }))!.elleNedeni, ELLE.emirAcik);
    assert.equal(cikanKalemKarari(k({ saglam: null }))!.elleNedeni, ELLE.saglamYok);
  });
});

describe('eski kayıtlar: seçim', () => {
  const satir = (x: Partial<EskiKayitSatiri> = {}): EskiKayitSatiri => ({
    tur: 'fason', kimlik: 1, no: 'ORN-MK-1', zaman: '2026-11-02T09:00:00Z', siparisNo: null, firma: null, malzeme: null, birim: 'adet', simdi: '5', dogru: '2', siparis: null, kalan: null,
    faturali: false, kapali: false, elleNedeni: null, ...x,
  });
  const degisen = (secim: { tur: 'fason' | 'urun'; kimlik: number; simdi: string; dogru: string }, simdiki: EskiKayitSatiri) =>
    degisenKayitlar([secim], new Map([[`${simdiki.tur}:${String(simdiki.kimlik)}`, simdiki]])).length;
  test('görülen miktar bugünkünden farklıysa, satır düştüyse ya da elle ise değişmiştir', () => {
    const secim = { tur: 'fason', kimlik: 1, simdi: '5.0', dogru: '2.0000' } as const;
    assert.equal(degisen(secim, satir()), 0);
    for (const x of [{ simdi: '6' }, { dogru: '3' }, { dogru: null }, { elleNedeni: ELLE.ayriliyor }, { kimlik: 2 }, { tur: 'urun' as const }]) assert.equal(degisen(secim, satir(x)), 1, JSON.stringify(x));
  });
  test('boş seçim, aynı satır iki kez ve sınırı aşan seçim geçmez', () => {
    const l = (n: number) => ({ satirlar: Array.from({ length: n }, (_, i) => ({ tur: 'fason', kimlik: i + 1, simdi: '5', dogru: '2' })) });
    assert.deepEqual([0, 1, 100, 101].map((n) => eskiKayitDuzeltGovdesi.safeParse(l(n)).success), [false, true, true, false]);
    assert.equal(eskiKayitDuzeltGovdesi.safeParse({ satirlar: [...l(1).satirlar, { ...l(1).satirlar[0]!, simdi: '5.0' }] }).success, false);
  });
  test('miktar metni', () => {
    assert.deepEqual([ayniMiktar('5', '5.0000'), ayniMiktar('0.1', '0.01'), sadeMiktar('10'), sadeMiktar('10.5000'), sadeMiktar('100.000')], [true, false, '10', '10.5', '100']);
  });
});
