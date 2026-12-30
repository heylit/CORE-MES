import { describe, expect, it } from 'vitest';
import { adetOku, ayiYaz, bilinmeyenVar, dagitimIstasyonu, denemeDegistir, denenmisCevap, denenmisSonuclar, fazlasiz, gerilikMetni, olcumMetni, urunleriSirala, gosterilenAylar, ilkAyOku, kaydir, notlar, ozet, sonucBasligi, sonuclariHesapla } from './kurallar.ts';
import { AYLAR, ayli, cevap, istasyon, op, planli, urun } from './test-veri.ts';

const PLANSIZ = { plan: null };
const HEPSI = { paylas: true, oneUret: true };
const cozum = (u: ReturnType<typeof urun>, i = [istasyon({ id: 1 })], p = {}) => { const c = cevap([u], i, p); return { c, r: sonuclariHesapla(c, HEPSI).get(u.id)!, n: notlar(u, c) }; };

describe('ürün kapasite planı ekran kuralları (5548)', () => {
  it('dönem 12 ay geri, 24 ay ileri sınırında durur; bozuk ya da uzak ay bu aya döner; geçmiş ayın sırası yoktur', () => {
    expect([ilkAyOku(null, '2027-01'), ilkAyOku('x', '2027-01'), ilkAyOku('2030-01', '2027-01'), ilkAyOku('2026-03', '2027-01')]).toEqual(['2027-01', '2027-01', '2027-01', '2026-03']);
    expect([kaydir('2027-01', '2027-01', 3), kaydir('2028-12', '2027-01', 3), kaydir('2026-02', '2027-01', -3)]).toEqual(['2027-04', '2029-01', '2026-01']);
    const l = gosterilenAylar('2026-11', '2027-01');
    expect(l).toHaveLength(12);
    expect(l.slice(0, 4).map((a) => [a.ay, a.sira])).toEqual([['2026-11', null], ['2026-12', null], ['2027-01', 0], ['2027-02', 1]]);
  });

  it('başlık: yetişen, geriden gelen, eksik kalan', () => {
    const b = (adet: Record<number, number>, oneUret = true) => { const c = cevap([urun(1, ayli(adet), [op(10, 1, ayli(adet))])], [istasyon({ id: 1 })]); const r = sonuclariHesapla(c, { paylas: true, oneUret }).get(1)!; return [sonucBasligi(r, AYLAR, false, PLANSIZ), ozet(r, PLANSIZ).metin]; };
    expect(b({ 0: 50 })).toEqual(['Her ay yetişir', 'Yetişir']);
    expect(b({ 2: 150 }, false)).toEqual(['Mart 2027 ayında geri kalır (en çok 50 adet), Aralık 2027 sonunda yetişir', 'Geriden gelir']);
    expect(b({ 11: 1500 })).toEqual(['Yetişmiyor: Aralık 2027 sonunda 300 adet eksik kalır', '300 eksik']);
  });

  it('K8: süresi olmayan operasyon, vardiyasız istasyon, terminsiz ve rotasız adet varken "yetişir" denmez; nedeni adıyla yazar', () => {
    const suresiz = cozum(urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 })), op(30, 1, ayli({}), { suresizAdet: 10, dkAdet: null, birimDk: null })]));
    expect(sonucBasligi(suresiz.r, AYLAR, true, PLANSIZ)).toContain('Sonuç eksik');
    expect(suresiz.n).toContainEqual({ ton: 'uyari', metin: 'OP 30 İş 30: süresi yok, 10 adedin yükü sayılmadı.', rota: true });
    const vardiyasiz = cozum(urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))]), [istasyon({ id: 1, neden: 'vardiya-yok', takvimsiz: 2, kapasiteDk: AYLAR.map(() => null), gun: AYLAR.map(() => null), takvimDk: AYLAR.map(() => null) })]);
    expect([vardiyasiz.r.durum, vardiyasiz.n[0]!.metin]).toEqual(['bilinmiyor', 'ORN İstasyon 1: vardiyası girilmemiş, kapasitesi bilinmiyor.']);
    for (const p of [{ terminsiz: 5 }, { rotasizEmir: 5 }, { altParcali: 5 }, { rotaYok: true }]) {
      const s = cozum(urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))], p));
      expect([s.r.durum, s.n.filter((x) => x.ton === 'uyari').length], JSON.stringify(p)).toEqual(['bilinmiyor', 1]);
    }
  });

  it('görülemeyen sipariş sıfır sayılmaz; kişi saatini görememek yalnız insanlı istasyonu etkiler; taslak ve gecikmiş bilgi notudur', () => {
    const u = urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))], { taslak: 10, gecikmis: 4 });
    expect([bilinmeyenVar(u, ['siparis']), bilinmeyenVar(u, ['kisi']), bilinmeyenVar(u, [])]).toEqual([true, false, false]);
    expect(cozum(u, undefined, { gizli: ['siparis'] }).n[0]!.metin).toBe('Siparişler sizin yetkinizde görünmüyor; yalnız üretim emirleri sayıldı.');
    expect(cozum(u).n.map((n) => n.ton)).toEqual(['bilgi', 'bilgi']);
    expect(cozum(u).r.durum).toBe('yetisir');
  });

  it('bilinmeyen varken ispatlanan açık "en az" diye yazılır', () => {
    const s = cozum(urun(1, ayli({ 11: 1500 }), [op(10, 1, ayli({ 11: 1500 }))], { terminsiz: 5 }));
    expect(sonucBasligi(s.r, AYLAR, true, PLANSIZ)).toBe('Yetişmiyor: Aralık 2027 sonunda en az 300 adet eksik kalır');
  });

  it('D2 K4: plan siparişin gerisindeyse "yetişir" denmez; eksik ve bilinmeyen onun altında kaybolmaz', () => {
    const is = (n: number) => urun(1, ayli({ 0: n }), [op(10, 1, ayli({ 1: n }))]);
    const u = planli(is(50), { 1: 50 }, { gecToplam: 50 }), { r } = cozum(u);
    expect([sonucBasligi(r, AYLAR, false, u), ozet(r, u)]).toEqual(['Yazılan plana göre her ay yetişir; 50 adet siparişin tesliminden sonraya kalıyor', { ton: 'uyari', metin: '50 adet geç planlandı' }]);
    const az = planli(is(50), { 0: 20 }, { plansiz: 30 });
    expect([sonucBasligi(r, AYLAR, false, az), ozet(r, az).metin]).toEqual(['Yazılan plana göre her ay yetişir; 30 adet sipariş hiçbir aya yazılmadı', '30 adet planlanmadı']);
    const cok = planli(is(5000), { 1: 5000 }, { gecToplam: 5000 }), e = cozum(cok).r;
    expect([ozet(e, cok).ton, sonucBasligi(e, AYLAR, false, cok).startsWith('Yetişmiyor'), gerilikMetni(cok)]).toEqual(['hata', true, '5.000 adet siparişin tesliminden sonraya kalıyor']);
    const bilinmez = planli({ ...is(50), terminsiz: 5 }, { 1: 50 }, { gecToplam: 50 }), b = cozum(bilinmez).r;
    expect(ozet(b, bilinmez).metin).toBe('Sonuç eksik');
    expect(urunleriSirala(r, u, r, PLANSIZ)).toBeLessThan(0);
  });

  it('D2: talep yazılan plandan okunur; siparişten fazla, sonradan eklenen ve uygulanmayan plan not olur', () => {
    const u = planli(urun(1, ayli({ 0: 50 }), [op(10, 1, ayli({ 0: 50, 2: 40 }))]), { 0: 50, 2: 40 }, { tahmin: 40, eklenen: [{ ay: AYLAR[5]!, adet: 7 }] });
    const { n } = cozum(u);
    expect(n.map((x) => [x.ton, x.fazla ?? false, x.metin])).toEqual([
      ['bilgi', true, '40 adet açık siparişten fazla (04.01.2027 09:30, elle yazıldı).'],
      ['bilgi', false, 'Plan yazıldıktan sonra teslim ayına eklenen sipariş (yeni sipariş ya da değişen termin): Haziran 2027 7 adet.'],
    ]);
    expect(fazlasiz(u, AYLAR[0]!)).toEqual([{ ay: AYLAR[0], adet: 50, gelen: 50 }]);
    expect(cozum(u, undefined, { planGizli: true, gizli: ['siparis'] }).n.some((x) => x.ton === 'uyari' && x.metin.startsWith('Elle yazılan plan adedi uygulanmadı'))).toBe(true);
    expect(bilinmeyenVar({ ...u, acilmamis: ayli({}), rotaYok: true }, [])).toBe(true);
  });

  it('D2: ay yazılınca öteki aylar geçerli adetleriyle kalır; adet yalnız tam sayıdır; dağıtım günü bilinen istasyona göredir', () => {
    expect(ayiYaz([{ ay: '2027-01', adet: 5, gelen: 5 }, { ay: '2027-03', adet: 9, gelen: 0 }], new Map([['2027-02', 4], ['2027-03', 0]]))).toEqual([{ ay: '2027-01', adet: 5, gelen: 5 }, { ay: '2027-02', adet: 4, gelen: 0 }]);
    expect(['12', ' 1.300 ', '0', '1.5', '10,5', '-3', '', '1.3005'].map(adetOku)).toEqual([12, 1300, 0, null, null, null, null, null]);
    const u = urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 })), op(20, 2, ayli({ 0: 10 }))]), i = [istasyon({ id: 1, gun: AYLAR.map(() => null) }), istasyon({ id: 2 })];
    const { c, r } = cozum(u, i);
    expect(dagitimIstasyonu(u, r, c)?.id).toBe(2);
    expect(dagitimIstasyonu(u, r, { ...c, istasyonlar: [i[0]!] })).toBeNull();
  });

  it('D2 K13: deneme yalnız denenen istasyonu ve seçili ürünün payını değiştirir; öteki ürünün sonucu da değişir; fason ayrıca söylenir', () => {
    const adet = ayli({ 0: 1300 });
    const c = cevap([urun(1, adet, [op(10, 1, adet)]), urun(2, ayli({ 0: 100 }), [op(10, 1, ayli({ 0: 100 }))])], [istasyon({ id: 1 }), istasyon({ id: 2 })]);
    const once = sonuclariHesapla(c, HEPSI), d = denemeDegistir(new Map(), 1, 'tezgah', true), sonra = denenmisSonuclar(c, HEPSI, 1, d);
    expect([once.get(1)!.durum, sonra.get(1)!.durum, sonra.get(2)!.enAcik < once.get(2)!.enAcik]).toEqual(['eksik', 'gec', true]);
    const y = denenmisCevap(c, 1, denemeDegistir(d, 1, 'fason', true));
    expect([y.istasyonlar[0]!.kapasiteDk[0], y.istasyonlar[0]!.kaynakSayisi, y.istasyonlar[1], y.urunler[0]!.oplar[0]!.adet[0], y.urunler[1]]).toEqual([9000, 3, c.istasyonlar[1], 975, c.urunler[1]]);
    expect([y.urunler[0]!.aylik, c.istasyonlar[0]!.kapasiteDk[0]]).toEqual([c.urunler[0]!.aylik, 6000]);
    expect(denenmisSonuclar(c, HEPSI, 1, denemeDegistir(new Map(), 1, 'fason', true)).get(1)!.fasonVar).toBe(true);
    expect(denemeDegistir(d, 1, 'tezgah', false).size).toBe(0);
  });

  it('D2 U2: ölçünün kaç saate dayandığı yazar', () => {
    expect([{ olcum: 'olculdu' as const, olcumSaat: 120 }, { olcum: 'yetersiz' as const, olcumSaat: 39 }, { olcum: 'kapsam-disi' as const }, {}].map((p) => olcumMetni(istasyon({ id: 1, ...p })))).toEqual([
      '120 saatlik ölçümden', 'ölçüm yetersiz, hedef kullanıldı: 39 saat', 'ölçümü yetkinizde görünmüyor, hedef kullanıldı', null]);
  });
});
