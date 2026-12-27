import { describe, expect, it } from 'vitest';
import { ornekHamVeri } from '../ornek-ham-veri.ts';
import { finansiKur } from '../veri.ts';
import {
  aylaraBol, CSV_BASLIKLARI, faturaNosu, iptalCsvSatirlari, iptalSatirlari, kayitCsvSatirlari, kayitDurumu, kayitlariSuz, kategoriEtiketi, suzgecSayilari,
} from './kurallar.ts';
import { belgeIptalKomutu, noKilidi, noVar, cariIpucu, iptalUyarisi, duzeltIlkDegerleri, duzeltKomutu, odemeIptalKomutu } from './kurallar-duzelt.ts';

const BUGUN = '2026-10-15';
const YOKNO = () => null;
const kur = () => finansiKur(ornekHamVeri(), BUGUN);

describe('Kayıtlar: süzgeç, arama, sıra', () => {
  it('sayaçlar süzgeçlerle aynı satırları sayar', () => {
    const { motor } = kur();
    const tx = motor.durum.tx;
    const s = suzgecSayilari(tx, BUGUN);
    expect(s.tum).toBe(tx.length);
    expect(s.satis + s.alis).toBe(tx.length);
    expect(s.acik).toBe(kayitlariSuz(tx, 'acik', '', BUGUN, YOKNO).length);
    expect(s.geciken).toBe(tx.filter((t) => t.status === 'acik' && t.due < BUGUN).length);
    expect(s.geciken).toBeGreaterThan(0);
  });

  it('en yeni üstte; arama cari, açıklama ve kategoride, büyük küçük harf duyarsız', () => {
    const { motor } = kur();
    const satirlar = kayitlariSuz(motor.durum.tx, 'tum', '', BUGUN, YOKNO);
    for (let i = 1; i < satirlar.length; i += 1) expect(satirlar[i - 1]!.date >= satirlar[i]!.date).toBe(true);
    const bulunan = kayitlariSuz(motor.durum.tx, 'tum', 'HAMMADDE', BUGUN, YOKNO);
    expect(bulunan.length).toBeGreaterThan(0);
    expect(bulunan.every((t) => `${t.desc} ${t.cat}`.toLocaleLowerCase('tr').includes('hammadde'))).toBe(true);
    expect(kayitlariSuz(motor.durum.tx, 'alis', '', BUGUN, YOKNO).every((t) => t.type === 'gider')).toBe(true);
  });

  it('4947 fatura no belgeden okunur, arama numarada parça ve Türkçe harfle bulur; belgesi olmayan satırda null', () => {
    const { motor, V } = kur();
    const tx = motor.durum.tx;
    const no = faturaNosu({ ...V, belgeById: new Map([...V.belgeById].map(([id, b]) => [id, id === 2 ? { ...b, belgeNo: 'İRS-2026/7' } : b])) });
    const bulunan = kayitlariSuz(tx, 'tum', 'irs-2026', BUGUN, no);
    expect(bulunan.length).toBeGreaterThan(0);
    expect(bulunan.every((t) => t._belgeId === 2)).toBe(true);
    const avans = tx.find((t) => t._belgeId === undefined)!;
    expect(no(avans)).toBeNull();
  });

  it('ay grupları sırayı bozmaz', () => {
    const { motor } = kur();
    const satirlar = kayitlariSuz(motor.durum.tx, 'tum', '', BUGUN, YOKNO);
    const gruplar = aylaraBol(satirlar);
    expect(gruplar.flatMap((g) => g.satirlar)).toEqual(satirlar);
    expect(new Set(gruplar.map((g) => g.ay)).size).toBe(gruplar.length);
    expect(gruplar[0]!.baslik).toMatch(/^[A-ZÇĞİÖŞÜ][a-zçğıöşü]+ 2026$/);
  });

  it('durum metni ve kategori etiketi prototipteki gibidir', () => {
    const { motor } = kur();
    const tx = motor.durum.tx;
    const geciken = tx.find((t) => t.status === 'acik' && t.due < BUGUN)!;
    expect(kayitDurumu(geciken, BUGUN)).toEqual({ metin: expect.stringMatching(/^\d+ gün gecikti$/), ton: 'hata' });
    const odenen = tx.find((t) => t.status === 'odendi' && t.type === 'gelir')!;
    expect(kayitDurumu(odenen, BUGUN)).toEqual({ metin: 'Tahsil edildi', ton: 'tamam' });
    const avans = tx.find((t) => t._odemeId !== undefined)!;
    expect(kategoriEtiketi(avans)).toBe('Avans');
  });

  // 3910: mahsupla kapanan parça "Çek / senetle" değil; CSV'de de "mahsup".
  it('mahsup parçası "Mahsup edildi", çek parçası "Çek / senetle" (3910)', () => {
    const t = { id: 'b1-m9', type: 'gelir', cat: 'Satış', party: 'ORN', date: '2026-10-01', due: '2026-11-01', amount: 100, kdv: 20, status: 'cek', paidDate: null } as const;
    expect(kayitDurumu(t, BUGUN)).toEqual({ metin: 'Mahsup edildi', ton: 'tamam' });
    expect(kayitDurumu({ ...t, id: 'b1-d4' }, BUGUN)).toEqual({ metin: 'Çek / senetle', ton: 'pasif' });
    expect(kayitCsvSatirlari([t], YOKNO)[0]![10]).toBe('mahsup');
    expect(kayitCsvSatirlari([{ ...t, id: 'b1-d4' }], YOKNO)[0]![10]).toBe('çek');
  });

  it('CSV bütün kayıtları prototipin sütunlarıyla verir', () => {
    const { motor, V } = kur();
    const satirlar = kayitCsvSatirlari(motor.durum.tx, faturaNosu(V));
    expect(satirlar).toHaveLength(motor.durum.tx.length);
    // Kısmen tahsil edilmiş belge iki satırdır: kapanan parça ve açık kalan.
    const s1 = satirlar.filter((r) => r[4] === 'S-1');
    expect(s1.map((r) => r[10]).sort()).toEqual(['açık', 'ödendi']);
    expect(s1[0]!.slice(0, 2)).toEqual(['10.09.2026', 'gelir']);
    expect(satirlar.every((r) => r.length === CSV_BASLIKLARI.length)).toBe(true);
    expect(CSV_BASLIKLARI[4]).toBe('Fatura no');
  });
});

describe('Kayıtlar: düzeltme ve iptal komutu', () => {
  it('belge düzeltme belgenin kendi tutarı ve açıklamasıyla başlar, tek uca gider', () => {
    const { V } = kur();
    const b = V.belgeById.get(2)!;
    const ilk = duzeltIlkDegerleri(V, b);
    expect(ilk).toMatchObject({ amount: '1000', desc: 'Hammadde', kdv: '20', due: '2026-09-05', cat: 'Mal / hammadde alımı', party: 'Deneme Tedarik' });
    const s = duzeltKomutu(V, b, { ...ilk, desc: 'Yeni not', amount: '1500.255' });
    expect('komut' in s && s.komut).toMatchObject({
      uc: 'POST /finans/belgeler/:id/duzelt', parametre: { id: 2 }, tekrar: false,
      govde: { kategori: 'mal_alimi', firmaId: 2, aciklama: 'Yeni not', tutar: 1500.26, kdvOrani: 20, paraBirimi: 'TRY', surum: 1 },
    });
  });

  it('4947 fatura no düzeltilir ve boşaltılabilir; ödemesi ya da Logo eşi olan belgede ve faturasız giderde belgenin kendi numarası gider', () => {
    const { V } = kur();
    const acik = { ...V.belgeById.get(1)!, kapanan: '0.00' };
    const no = (b: typeof acik, yeni: string) => { const s = duzeltKomutu(V, b, { ...duzeltIlkDegerleri(V, b), no: yeni }); return 'komut' in s ? (s.komut.govde as { belgeNo: string | null }).belgeNo : s; };
    expect(duzeltIlkDegerleri(V, acik).no).toBe('S-1');
    expect(no(acik, '  S-2026/15 ')).toBe('S-2026/15');
    expect(no(acik, ' ')).toBeNull();
    expect(no(acik, '1'.repeat(16))).toBe('1'.repeat(16));
    expect(no(acik, '1'.repeat(17))).toMatchObject({ alan: 'no' });
    expect(noKilidi(acik)).toBeNull();
    for (const kilitli of [{ ...acik, kapanan: '0.01' }, { ...acik, kaynak: 'logo' as const }, { ...acik, logoEsleme: 'eslesti' as const }]) {
      expect(noKilidi(kilitli)).toMatch(/numarası değişmez/);
      expect(no(kilitli, 'YENI')).toBe('S-1');
    }
    // Ödenmiş ama numarasız belgenin (düzenli ödeme) numarası sonradan yazılır.
    const odenmis = { ...acik, belgeNo: null, kapanan: '0.01' };
    expect(noKilidi(odenmis)).toBeNull();
    expect(no(odenmis, 'YENI')).toBe('YENI');
    for (const tur of ['acilis', 'faturasiz'] as const) {
      expect(noVar({ ...acik, tur })).toBe(false);
      expect(no({ ...acik, tur, belgeNo: null }, 'YENI')).toBeNull();
    }
  });

  it('döviz belgesinde tutar, tevkifatlı belgede KDV oranı belgeden gider', () => {
    const { V } = kur();
    const eur = V.belgeById.get(3)!;
    const s1 = duzeltKomutu(V, eur, { ...duzeltIlkDegerleri(V, eur), amount: '999' });
    expect('komut' in s1 && s1.komut.govde).toMatchObject({ tutar: 100, paraBirimi: 'EUR', kur: 35.5 });
    const tevk = V.belgeById.get(8)!;
    const s2 = duzeltKomutu(V, tevk, { ...duzeltIlkDegerleri(V, tevk), kdv: '0' });
    expect('komut' in s2 && s2.komut.govde).toMatchObject({ kdvOrani: 20, tevkifatPay: 5, tevkifatPayda: 10 });
  });

  it('firması olan belgede listede olmayan firma ve sıfır tutar reddedilir; firmasız belge firmasız kalır', () => {
    const { V } = kur();
    const b = V.belgeById.get(1)!;
    expect(duzeltKomutu(V, b, { ...duzeltIlkDegerleri(V, b), party: 'Yok Boyle' })).toMatchObject({ alan: 'party' });
    expect(duzeltKomutu(V, b, { ...duzeltIlkDegerleri(V, b), amount: '0' })).toMatchObject({ alan: 'amount' });
    const firmasiz = V.belgeById.get(7)!;
    const s = duzeltKomutu(V, firmasiz, duzeltIlkDegerleri(V, firmasiz));
    expect('komut' in s && s.komut.govde).toMatchObject({ firmaId: null });
  });

  it('iptal komutları sürüm ve nedenle gider', () => {
    const { V } = kur();
    expect(belgeIptalKomutu(V.belgeById.get(1)!, 'Yanlış kayıt')).toMatchObject({ uc: 'POST /finans/belgeler/:id/iptal', parametre: { id: 1 }, govde: { surum: 1, neden: 'Yanlış kayıt' } });
    expect(odemeIptalKomutu(V.odemeById.get(4)!, 'Yanlış hesap')).toMatchObject({ uc: 'POST /finans/odemeler/:id/iptal', parametre: { id: 4 }, govde: { surum: 1, neden: 'Yanlış hesap' } });
  });

  it('ödenmiş belgenin iptali ödemenin avansta kalacağını önceden ve sonra söyler; ödenmemişte uyarı yok', () => {
    const { V } = kur();
    const odenmis = V.belgeById.get(1)!;
    expect(iptalUyarisi(odenmis)).toMatch(/ödemesi iptal edilmez; firmanın avansı olarak kalır/);
    expect(belgeIptalKomutu(odenmis, 'Deneme').basari).toMatch(/avansı olarak kaldı/);
    const acik = { ...odenmis, kapanan: '0.00' };
    expect(iptalUyarisi(acik)).toBeNull();
    expect(belgeIptalKomutu(acik, 'Deneme').basari).toBe('Belge iptal edildi.');
  });

  it('cari ipucu: müşteride risk notu, tedarikçide son 12 ay, boşta yok', () => {
    const { motor } = kur();
    expect(cariIpucu(motor, 'gelir', '')).toBeNull();
    expect(cariIpucu(motor, 'gelir', 'Hic Yok')?.metin).toMatch(/^Yeni müşteri/);
    expect(cariIpucu(motor, 'gider', 'Deneme Tedarik')?.metin).toMatch(/^Bu cariye son 12 ayda \d+ kayıt/);
  });

  it('iptal satırları yeniden eskiye dizilir; aramada neden de aranır; nedensiz eski kayıt satırda ve CSV\'de durur', () => {
    const { V } = kur();
    const b = V.belgeById.get(1)!, o = V.odemeById.get(4)!;
    const iptal = {
      belgeler: [{ ...b, id: 90, durum: 'iptal' as const, belgeTarihi: '2026-09-02', belgeNo: 'ORN-90', iptalNedeni: null }],
      odemeler: [{ ...o, id: 91, iptal: true, tarih: '2026-09-08', yon: 'gider' as const, tutarTl: '250.50', iptalNedeni: 'Banka geri çevirdi' }],
    };
    const hepsi = iptalSatirlari(V, iptal, '');
    expect(hepsi.map((x) => [x.id, x.tur, x.no, x.neden])).toEqual([['o91', 'Ödeme', null, 'Banka geri çevirdi'], ['b90', 'Satış', 'ORN-90', null]]);
    expect(iptalSatirlari(V, iptal, 'GERİ ÇEV').map((x) => x.id)).toEqual(['o91']);
    expect(iptalSatirlari(V, { belgeler: [], odemeler: [{ ...iptal.odemeler[0]!, yon: 'gelir' }] }, '').map((x) => [x.tur, x.yon])).toEqual([['Tahsilat', 'gelir']]);
    expect(iptalCsvSatirlari(hepsi).map((x) => [x[0], x[4], x[5]])).toEqual([['08.09.2026', 'Banka geri çevirdi', 250.5], ['02.09.2026', 'Yazılmamış', Number(b.toplamTl)]]);
  });
});
