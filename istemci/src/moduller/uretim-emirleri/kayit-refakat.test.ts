import { describe, expect, it } from 'vitest';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { EmirIlerlemesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { eskidenYeniye, gunluSure, kayitAsamalari, operasyonSureleri, type KayitAsamasi } from './kayit-refakat.ts';

type Adim = EmirIlerlemesi['adimlar'][number];
const rota = (id: number, opNo: number, durum: Adim['durum'], ek: Partial<Adim> = {}): Adim => ({ id, opNo, ad: `ORN Op ${String(opNo)}`, dal: null, durum, hedef: 10, yapilan: 0, yuzde: 0, ...ek });
const z = (saat: string, gun = '07'): string => `2026-12-${gun}T${saat}:00.000Z`;
let sira = 0;
const satir = (zaman: string, asama: UretimAkisiSatiri['asama'], islem: string, op: number | null, ek: Partial<UretimAkisiSatiri> = {}): UretimAkisiSatiri => ({
  id: `k${String(++sira)}`, zaman, asama, islem, emir: { id: 1, no: 'ORN-1' }, parca: null, adim: op === null ? null : { id: op, opNo: op, ad: `ORN Op ${String(op)}` },
  makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sonuc: 'yazildi', sahip: null, neden: null,
  giren: null, nereden: null, cikan: null, nereye: null, ...ek,
});
const baslat = (zaman: string, op: number | null, ek = {}) => satir(zaman, 'uretim', 'Başlatıldı', op, { baslangic: zaman, ...ek });
const sayim = (zaman: string, op: number | null, ek: Partial<UretimAkisiSatiri> = {}) => satir(zaman, 'uretim', 'Sağlam sayım', op, { saglam: 5, ...ek });
const bitir = (bas: string, zaman: string, op: number | null, ek: Partial<UretimAkisiSatiri> = {}) => satir(zaman, 'uretim', 'Çalışma', op, { baslangic: bas, bitis: zaman, ...ek });
const tasima = (zaman: string, islem = 'Taşındı') => satir(zaman, 'stok', islem, null);
const ozet = (l: readonly KayitAsamasi[]) => l.map((a) => [a.kod, a.satirlar.map((s) => s.islem)]);

describe('kayitAsamalari', () => {
  it('operasyonu yazmayan hareket: üretimden önce açılışta, sürerken çalışan operasyonda, son operasyon bitince sonda; sayfa sırası sonucu değiştirmez', () => {
    const satirlar = [
      satir(z('05:00'), 'emir', 'Emir açıldı', null), tasima(z('05:30'), 'Malzeme alındı'), satir(z('05:40'), 'hazirlik', 'Hazırlık onaylandı', 20),
      baslat(z('06:00'), 10), sayim(z('07:00'), 10), tasima(z('07:30'), 'Ara taşıma'), bitir(z('06:00'), z('08:00'), 10), tasima(z('08:30'), 'Araya taşıma'),
      baslat(z('09:00'), 20), bitir(z('09:00'), z('10:00'), 20), tasima(z('11:00'), 'Depoya'), satir(z('12:00'), 'kapanis', 'Emir kapandı', null),
    ];
    const r = [rota(10, 10, 'tamam'), rota(20, 20, 'tamam')];
    const beklenen = [
      ['BAŞ', ['Emir açıldı', 'Malzeme alındı']],
      ['OP10', ['Başlatıldı', 'Sağlam sayım', 'Ara taşıma', 'Çalışma', 'Araya taşıma']],
      ['OP20', ['Hazırlık onaylandı', 'Başlatıldı', 'Çalışma']],
      ['SON', ['Depoya', 'Emir kapandı']],
    ];
    expect(ozet(kayitAsamalari(satirlar, r))).toEqual(beklenen);
    expect(ozet(kayitAsamalari([...satirlar].reverse(), r))).toEqual(beklenen);
    expect(kayitAsamalari(satirlar, r).flatMap((a) => a.satirlar)).toHaveLength(satirlar.length);
  });

  it('bölümler rota sırasındadır: sonraki operasyon başladıktan sonra yapılan düzeltme kendi operasyonunda kalır', () => {
    const l = kayitAsamalari([
      baslat(z('06:00'), 10), bitir(z('06:00'), z('08:00'), 10), baslat(z('09:00'), 20), satir(z('09:30'), 'uretim', 'Sayım düzeltmesi', 10, { saglam: -1 }),
    ], [rota(10, 10, 'tamam'), rota(20, 20, 'calisiyor')]);
    expect(ozet(l)).toEqual([['OP10', ['Başlatıldı', 'Çalışma', 'Sayım düzeltmesi']], ['OP20', ['Başlatıldı']]]);
    expect([l[0]!.bit, l[1]!.suruyor, l[1]!.bit]).toEqual([z('08:00'), true, null]);
  });

  it('5526: firmadaki kaynağında muayenenin sayımı yoktur, adedini kararı yazar; kararı olmayan muayenede adet boştur', () => {
    const karar = satir(z('09:00'), 'kalite', 'Kaynağında muayene kararı', 30, { id: 'mk7', neden: '9 kabul, 1 ret' });
    const r = [rota(30, 30, 'tamam', { yapilan: 9 })];
    expect(kayitAsamalari([karar], r)[0]).toMatchObject({ kod: 'OP30', saglam: 9 });
    expect(kayitAsamalari([{ ...karar, id: 'mr30-1', islem: 'Muayene randevusu' }], r)[0]!.saglam).toBeNull();
  });

  it('dallı rotada OP numarası aynı olan iki operasyon iş emri kimliğiyle ayrılır', () => {
    const adim = (id: number) => ({ adim: { id, opNo: 10, ad: 'ORN Torna' } });
    const l = kayitAsamalari([sayim(z('06:00'), 0, adim(101)), sayim(z('06:30'), 0, adim(102)), sayim(z('07:00'), 0, adim(101))],
      [rota(101, 10, 'calisiyor', { dal: 'K1' }), rota(102, 10, 'calisiyor')]);
    expect(l.map((a) => [a.kod, a.satirlar.length, a.birlikte])).toEqual([['K1 OP10', 2, false], ['OP10', 1, false]]);
  });

  it('reddedilen, bekleyen ve geri alınan kayıt görünür; operasyonu başlatmaz, bitirmez, adede girmez', () => {
    const l = kayitAsamalari([
      sayim(z('05:00'), 10, { sonuc: 'reddedildi', saglam: 9 }), baslat(z('06:00'), 10), satir(z('06:10'), 'uretim', 'Hurda', 10, { hurda: 2 }),
      satir(z('06:20'), 'uretim', 'Hurda', 10, { hurda: 7, sonuc: 'geri_alindi' }), satir(z('06:30'), 'uretim', 'Karar bekliyor', 10, { sonuc: 'bekliyor', neden: '4 adet' }),
      bitir(z('06:00'), z('07:00'), 10, { sonuc: 'geri_alindi' }), satir(z('07:30'), 'uretim', 'Hurda', 10, { hurda: -7 }),
    ], [rota(10, 10, 'calisiyor', { yapilan: 3 })]);
    expect(l).toHaveLength(1);
    expect(l[0]!.satirlar).toHaveLength(7);
    expect([l[0]!.bas, l[0]!.bit, l[0]!.suruyor, l[0]!.saglam, l[0]!.hurda]).toEqual([z('06:00'), null, true, 3, 2]);
  });

  it('nötrlenip yeniden girilen sayımda adet bir kez sayılır; ters kayıt operasyonu ne başlatır ne bitirir', () => {
    const sayimlar = [
      satir(z('06:20'), 'uretim', 'Hurda', 10, { hurda: 2, sonuc: 'geri_alindi' }), satir(z('06:30'), 'uretim', 'Hurda', 10, { hurda: 2 }),
      sayim(z('06:30'), 10, { saglam: 50 }), satir(z('09:00'), 'uretim', 'Hurda', 10, { hurda: -2 }),
    ];
    const [a] = kayitAsamalari(sayimlar, [rota(10, 10, 'tamam', { yapilan: 50 })]);
    expect([a!.bas, a!.bit, a!.saglam, a!.hurda]).toEqual([z('06:30'), z('06:30'), 50, 2]);
    const [b] = kayitAsamalari([sayimlar[0]!, sayimlar[3]!], [rota(10, 10, 'bekliyor')]);
    expect([b!.bas, b!.saglam, b!.hurda, b!.satirlar.length]).toEqual([null, null, null, 2]);
  });

  it('kararı verilmemiş adet operasyonun bekleyenidir, sağlama girmez; karar gelince boştur', () => {
    const bekler = (adet?: number) => satir(z('06:30'), 'uretim', 'Karar bekliyor', 10, { sonuc: 'bekliyor', ...(adet === undefined ? {} : { bekleyenAdet: adet }) });
    const oku = (l: UretimAkisiSatiri[]) => { const a = kayitAsamalari([baslat(z('06:00'), 10), ...l], [rota(10, 10, 'calisiyor', { yapilan: 3 })])[0]!; return [a.saglam, a.bekleyen]; };
    expect(oku([bekler(4), bekler(1)])).toEqual([3, 5]);
    expect(oku([bekler()])).toEqual([3, null]);
  });

  it('son bitişle aynı anda yazılan stok satırı sondadır; daha erken operasyonun bitişiyle aynı andaki orada kalır', () => {
    const l = kayitAsamalari([
      baslat(z('06:00'), 10), bitir(z('06:00'), z('08:00'), 10), tasima(z('08:00'), 'Araya'), baslat(z('09:00'), 20), bitir(z('09:00'), z('10:00'), 20), tasima(z('10:00'), 'Sevke hazır'),
    ], [rota(10, 10, 'tamam'), rota(20, 20, 'tamam')]);
    expect(ozet(l)).toEqual([['OP10', ['Başlatıldı', 'Araya', 'Çalışma']], ['OP20', ['Başlatıldı', 'Çalışma']], ['SON', ['Sevke hazır']]]);
  });

  it('hiç başlamamış operasyonda adet, başlangıç ve bitiş boştur (sıfır yazılmaz)', () => {
    const [a] = kayitAsamalari([], [rota(10, 10, 'bekliyor')]);
    expect(a).toMatchObject({ kod: 'OP10', bas: null, bit: null, suruyor: false, saglam: null, hurda: null, satirlar: [] });
  });

  it('operasyon öncekinin bitişinden önce başladıysa birlikte; önceki sürüyorsa da', () => {
    const satirlar = [baslat(z('06:00'), 10), baslat(z('07:00'), 20), bitir(z('06:00'), z('08:00'), 10)];
    expect(kayitAsamalari(satirlar, [rota(10, 10, 'tamam'), rota(20, 20, 'calisiyor')]).map((a) => a.birlikte)).toEqual([false, true]);
    expect(kayitAsamalari(satirlar.slice(0, 2), [rota(10, 10, 'calisiyor'), rota(20, 20, 'calisiyor')]).map((a) => a.birlikte)).toEqual([false, true]);
    expect(kayitAsamalari([...satirlar.filter((s) => s.adim?.id === 10), baslat(z('08:00'), 20)], [rota(10, 10, 'tamam'), rota(20, 20, 'calisiyor')]).map((a) => a.birlikte)).toEqual([false, false]);
  });

  it('fason: ilk gidişten son dönüşe; kısmi dönüşte sürer, yeri firmadır', () => {
    const firma = { tur: 'fason' as const, ad: 'ORN Kaplama', konumId: null, istasyonId: null, firmaId: 3, rota: false, islem: null };
    const gidis = satir(z('06:00'), 'fason', 'Fasona gönderildi', 30, { cikan: 10, nereye: firma });
    const donus = (saat: string, gun: string) => satir(z(saat, gun), 'fason', 'Fasondan döndü', 30, { saglam: 5, hurda: 0, nereden: firma });
    const suren = kayitAsamalari([gidis, donus('06:00', '08')], [rota(30, 30, 'calisiyor')])[0]!;
    expect([suren.bas, suren.bit, suren.suruyor, suren.yer]).toEqual([z('06:00'), null, true, 'ORN Kaplama']);
    const biten = kayitAsamalari([gidis, donus('06:00', '08'), donus('09:00', '09')], [rota(30, 30, 'tamam')])[0]!;
    expect([biten.bit, biten.suruyor]).toEqual([z('09:00', '09'), false]);
  });

  it('fasona gidecek parçanın bırakılması ve teslim alınması operasyonun satırıdır, onu başlatmaz ve bitirmez (5415)', () => {
    const yer = (tur: 'istasyon' | 'depo' | 'diger', ad: string) => ({ tur, ad, konumId: null, istasyonId: null, firmaId: null, rota: false, islem: null });
    const birakma = satir(z('05:00'), 'fason', 'Çıkış alanına bırakıldı', 30, { cikan: 10, nereden: yer('istasyon', 'ORN Torna'), nereye: yer('diger', 'Çıkış alanı') });
    const alma = satir(z('05:30'), 'fason', 'Depo teslim aldı', 30, { cikan: 10, nereden: yer('istasyon', 'ORN Torna'), nereye: yer('depo', 'ORN Sevkiyat') });
    const bekleyen = kayitAsamalari([baslat(z('04:00'), 10), birakma, alma], [rota(10, 10, 'calisiyor'), rota(30, 30, 'bekliyor')]);
    expect(ozet(bekleyen)).toEqual([['OP10', ['Başlatıldı']], ['OP30', ['Çıkış alanına bırakıldı', 'Depo teslim aldı']]]);
    expect([bekleyen[1]!.bas, bekleyen[1]!.bit, bekleyen[1]!.suruyor, bekleyen[1]!.yer, bekleyen[1]!.saglam]).toEqual([null, null, false, null, null]);
    const gidis = satir(z('06:00'), 'fason', 'Fasona gönderildi', 30, { cikan: 10, nereye: { ...yer('diger', 'ORN Kaplama'), tur: 'fason' as const, firmaId: 3 } });
    const giden = kayitAsamalari([birakma, alma, gidis], [rota(30, 30, 'calisiyor')])[0]!;
    expect([giden.bas, giden.bit, giden.suruyor, giden.yer]).toEqual([z('06:00'), null, true, 'ORN Kaplama']);
  });

  it('bitmiş operasyona sonradan gelen parça ayrı adettir; geç gelen karar operasyonun bitişini ve sağlamını değiştirmez (5439)', () => {
    const satirlar = [baslat(z('06:00'), 20), bitir(z('06:00'), z('07:00'), 20), baslat(z('07:00'), 30), sayim(z('08:00'), 30), bitir(z('07:00'), z('08:30'), 30),
      satir(z('10:00'), 'kalite', 'Hatalı parça: kabul', 20)];
    const [op20, op30] = kayitAsamalari(satirlar, [rota(20, 20, 'tamam', { yapilan: 8 }), rota(30, 30, 'tamam', { yapilan: 8, sonradan: 2 })]);
    expect([op20!.bit, op20!.saglam, op20!.sonradan, op20!.satirlar.at(-1)!.islem]).toEqual([z('07:00'), 8, null, 'Hatalı parça: kabul']);
    expect([op30!.bit, op30!.saglam, op30!.sonradan]).toEqual([z('08:30'), 8, 2]);
  });

  it('iş emri olmayan emirde üretim tek bölümdür; bitince sonraki hareket sona gider', () => {
    const l = kayitAsamalari([satir(z('05:00'), 'emir', 'Emir açıldı', null), baslat(z('06:00'), null), sayim(z('07:00'), null), bitir(z('06:00'), z('08:00'), null), tasima(z('09:00'))], []);
    expect(ozet(l)).toEqual([['BAŞ', ['Emir açıldı']], ['ÜRT', ['Başlatıldı', 'Sağlam sayım', 'Çalışma']], ['SON', ['Taşındı']]]);
    expect([l[1]!.saglam, l[1]!.bit]).toEqual([5, z('08:00')]);
  });

  it('emrin ilerlemesinde olmayan operasyonun kayıtları kaybolmaz', () => {
    const l = kayitAsamalari([baslat(z('06:00'), 10), sayim(z('07:00'), 99)], [rota(10, 10, 'calisiyor')]);
    expect(ozet(l)).toEqual([['OP10', ['Başlatıldı']], ['OP99', ['Sağlam sayım']]]);
  });
});

it('eskidenYeniye: aynı anda sebep önce gelir ve sıra gelişe bağlı değildir', () => {
  const an = z('08:00');
  const l = [satir(an, 'kapanis', 'Kapanış', null), bitir(z('06:00'), an, 10), tasima(an, 'Sarf'), satir(an, 'kalite', 'Kalite onayı', 10), sayim(an, 10), baslat(an, 10)];
  const beklenen = ['Başlatıldı', 'Sağlam sayım', 'Kalite onayı', 'Sarf', 'Çalışma', 'Kapanış'];
  expect(eskidenYeniye(l).map((s) => s.islem)).toEqual(beklenen);
  expect(eskidenYeniye([...l].reverse()).map((s) => s.islem)).toEqual(beklenen);
});

it('operasyonSureleri: duruş duraklama ile duruşun toplamıdır; ikisi de ölçülmediyse boş kalır', () => {
  const adim = (isEmriId: number, duraklamaDk: number | null, durusDk: number | null) => ({ isEmriId, beklemeDk: 3, hazirlikDk: null, islemeDk: 40, duraklamaDk, durusDk, fasonDk: null });
  const s = operasyonSureleri({ adimlar: [adim(1, 5, 7), adim(2, null, 7), adim(3, null, null)] } as unknown as EmirAkisiCevabi);
  expect([1, 2, 3].map((k) => s.get(k)?.durusDk)).toEqual([12, 7, null]);
  expect(s.get(1)).toMatchObject({ beklemeDk: 3, ayarDk: null, uretimDk: 40, fasonDk: null });
});

it('gunluSure: bir günü aşan süre günle; ölçülmeyen boş', () => {
  expect([null, 0, 59, 60, 1439, 1440, 7620].map(gunluSure)).toEqual([null, '0 dk', '59 dk', '1 sa 00 dk', '23 sa 59 dk', '1 g 0 sa', '5 g 7 sa']);
});
