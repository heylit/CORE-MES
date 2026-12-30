import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kalemKosulSatirlari, kalemVadesi, odemeMetni, teklifVadeleri, vadeAraligi } from '#paylasilan/teklif-kosulu.ts';
import { vadeIndirimCarpani } from '#paylasilan/sozlesme/finans.ts';
import { esitVadeOrtami, teklifHesabi, type HesapTeklifi } from './hesap-kurallar.ts';
import { gerceklesenKosul, kalemAyrintisiniKoru, varsayilanOdemePlani, type OdemeKosulu } from './kurallar.ts';
import { siparisDegisikligiKur, type DegisecekSiparis } from './siparis-kurallar.ts';

const BUGUN = '2026-12-01';
const kurus = (x: string) => Math.round(Number(x) * 100);
const ozet = (l: ReturnType<typeof varsayilanOdemePlani>) => l.map((x) => [x.tur, x.vade, Number(x.tutar).toFixed(2)]);
type Satir = NonNullable<OdemeKosulu['satirlar']>[number];
const satir = (mal: string, miktar: string, vadeGun: number | null, partiler: { gun: string; miktar: string }[] = [], ek: Partial<Satir> = {}): Satir =>
  ({ mal, miktar, vadeGun, beklenenTeslim: '2026-12-10', partiler, teslim: String(partiler.reduce((t, p) => t + Number(p.miktar), 0)), ...ek });
// Sunucunun sorgusuyla aynı kurulum: toplam, avans, malın teslim oranı satırlardan çıkar.
function kosul(satirlar: Satir[], ek: { vadeGun?: number; masraf?: string; avans?: number; kapali?: boolean; vadeBaslangici?: 'teslim' | 'siparis' } = {}): OdemeKosulu {
  const mal = satirlar.reduce((t, s) => t + Number(s.mal), 0);
  const toplam = mal + Number(ek.masraf ?? '0');
  const avans = Math.round(toplam * (ek.avans ?? 0)) / 100;
  const gunler = new Map<string, number>();
  for (const s of satirlar) for (const p of s.partiler ?? []) gunler.set(p.gun, (gunler.get(p.gun) ?? 0) + (Number(p.miktar) / Number(s.miktar)) * Number(s.mal));
  return {
    toplam: toplam.toFixed(2), avans: avans.toFixed(2), kalan: (toplam - avans).toFixed(2), vadeGun: ek.vadeGun ?? 30, siparisTarihi: '2026-12-01', beklenenTeslim: '2026-12-10',
    malKabul: null, vadeBaslangici: ek.vadeBaslangici ?? 'teslim', kapali: ek.kapali ?? false, masraf: ek.masraf ?? '0', satirlar,
    partiler: [...gunler].filter(([, d]) => d !== 0).sort(([a], [b]) => a.localeCompare(b)).map(([gun, d]) => ({ gun, oran: (d / mal).toFixed(6) })),
    tamTeslim: ek.kapali === true || satirlar.every((s) => Number(s.teslim) >= Number(s.miktar)),
  };
}

test('kalemlerin vadesi farklıysa plan kalemlerin vadesine bölünür, masraf genel vadede kalır', () => {
  const k = kosul([satir('1000', '10', null), satir('2000', '10', 60)], { masraf: '100', avans: 10 });
  assert.deepEqual(ozet(varsayilanOdemePlani(k, BUGUN, '20')), [['avans', '2026-12-01', '372.00'], ['vade', '2027-01-09', '1188.00'], ['vade', '2027-02-08', '2160.00']]);
});

test('her kalem kendi teslim gününden sayılır; masraf malın teslim oranıyla dağılır', () => {
  const k = kosul([satir('1000', '10', null), satir('2000', '10', 60, [{ gun: '2026-12-05', miktar: '10' }])], { masraf: '90' });
  assert.deepEqual(ozet(varsayilanOdemePlani(k, BUGUN, null)), [
    ['vade', '2027-01-04', '60.00'], ['vade', '2027-01-09', '1030.00'], ['vade', '2027-02-03', '2000.00'],
  ]);
  const siparisten = varsayilanOdemePlani({ ...k, vadeBaslangici: 'siparis' }, BUGUN, null);
  assert.deepEqual(ozet(siparisten), [['vade', '2026-12-31', '1090.00'], ['vade', '2027-01-30', '2000.00']]);
});

test('hiçbir kalemin ayrı vadesi yoksa bugünkü plan aynen çıkar; satırın kendi günü planı oynatmaz', () => {
  const parti = [{ gun: '2026-12-05', miktar: '5' }];
  const k = kosul([satir('1000', '10', null, parti, { beklenenTeslim: '2027-03-01' }), satir('500', '10', null)], { masraf: '100', avans: 25 });
  const { satirlar: _s, ...eski } = k;
  assert.deepEqual(varsayilanOdemePlani(k, BUGUN, '20'), varsayilanOdemePlani(eski, BUGUN, '20'));
  const ayni = { ...k, satirlar: k.satirlar!.map((s) => ({ ...s, vadeGun: 30 })) };
  assert.deepEqual(varsayilanOdemePlani(ayni, BUGUN, '20'), varsayilanOdemePlani(eski, BUGUN, '20'));
});

test('bir vade grubu üç parçada biter, öteki gelmez: yuvarlamadan artan satır çıkmaz', () => {
  const uc = ['2026-12-03', '2026-12-04', '2026-12-05'].map((gun) => ({ gun, miktar: '1' }));
  const plan = varsayilanOdemePlani(kosul([satir('1000', '3', null, uc), satir('500', '1', 60)]), BUGUN, null);
  assert.deepEqual(plan.map((x) => x.vade), ['2027-01-02', '2027-01-03', '2027-01-04', '2027-02-08']);
  assert.equal(plan.reduce((t, x) => t + kurus(x.tutar), 0), 150_000);
});

test('geri verilen mal yalnız kendi kaleminin son partisinden düşer', () => {
  const altmis = satir('2000', '10', 60, [{ gun: '2026-12-06', miktar: '10' }]);
  const once = varsayilanOdemePlani(kosul([satir('1000', '10', null, [{ gun: '2026-12-05', miktar: '10' }]), altmis]), BUGUN, null);
  const sonra = varsayilanOdemePlani(kosul([satir('1000', '10', null, [{ gun: '2026-12-05', miktar: '10' }, { gun: '2026-12-08', miktar: '-4' }]), altmis]), BUGUN, null);
  const bul = (l: typeof once) => l.find((x) => x.vade === '2027-02-04')?.tutar;
  assert.equal(Number(bul(once)), 2000);
  assert.equal(Number(bul(sonra)), 2000);
  assert.deepEqual(ozet(sonra).slice(0, 2), [['vade', '2027-01-04', '600.00'], ['vade', '2027-01-09', '400.00']]);
});

test('kapatılan siparişte gelmeyen kalemin satırı kalmaz, masraf bir kez durur, avans aşarsa eksi satır çıkmaz', () => {
  const satirlar = [satir('1000', '10', null, [{ gun: '2026-12-05', miktar: '10' }]), satir('2000', '10', 60)];
  assert.deepEqual(ozet(varsayilanOdemePlani(kosul(satirlar, { masraf: '100', kapali: true }), BUGUN, null)), [['vade', '2027-01-04', '1100.00']]);
  assert.deepEqual(ozet(varsayilanOdemePlani(kosul(satirlar, { masraf: '100', kapali: true, avans: 50 }), BUGUN, null)), [['avans', '2026-12-01', '1100.00']]);
});

test('%100 avansta kalem vadesi hesabı ve planı etkilemez; peşin kalem teslimde ödenir', () => {
  assert.deepEqual(ozet(varsayilanOdemePlani(kosul([satir('100', '1', null), satir('100', '1', 60)], { avans: 100 }), BUGUN, null)), [['avans', '2026-12-01', '200.00']]);
  assert.deepEqual(ozet(varsayilanOdemePlani(kosul([satir('100', '1', null), satir('100', '1', 0)]), BUGUN, null)), [['vade', '2026-12-10', '100.00'], ['vade', '2027-01-09', '100.00']]);
});

test('rastgele siparişlerde plan toplamı sipariş toplamıdır ve eksi satır yoktur', () => {
  let t = 20261228;
  const r = (n: number) => { t = (t * 1103515245 + 12345) % 2147483648; return t % n; };
  for (let i = 0; i < 3000; i++) {
    const satirlar = Array.from({ length: 1 + r(6) }, (_, s) => {
      const miktar = 1 + r(9);
      const partiler: { gun: string; miktar: string }[] = [];
      let gelen = 0;
      for (let p = 0; p < r(4); p++) {
        const x = r(5) === 0 && gelen > 0 ? -(1 + r(gelen)) : 1 + r(miktar);
        if (x === 0) continue;
        gelen += x;
        partiler.push({ gun: `2026-12-${String(2 + p * 5 + r(4)).padStart(2, '0')}`, miktar: String(x) });
      }
      return satir(((1 + r(900_000)) / 100).toFixed(2), String(miktar), [null, 0, 60, 90][r(4)]!, partiler, { beklenenTeslim: `2027-01-${String(1 + s).padStart(2, '0')}` });
    });
    const k = kosul(satirlar, { masraf: (r(20_000) / 100).toFixed(2), avans: [0, 10, 33.33][r(3)]!, kapali: r(3) === 0 });
    const kdv = [null, '20'][r(2)]!;
    const plan = varsayilanOdemePlani(k, BUGUN, kdv);
    const net = kurus(gerceklesenKosul(k).toplam);
    const beklenen = kdv === null ? net : Math.floor((net * 12000 + 5000) / 10000);
    assert.equal(plan.reduce((x, y) => x + kurus(y.tutar), 0), Math.max(0, beklenen), JSON.stringify(k));
    assert.ok(plan.every((x) => kurus(x.tutar) > 0), JSON.stringify(plan));
  }
});

const teklif = (ek: Partial<HesapTeklifi>): HesapTeklifi => ({
  id: 'q', firmaId: 1, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', baskaMasraf: null, nakliyeDahil: true,
  terminGun: null, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, fiyatlar: [], ...ek,
});
const KALEMLER = [{ id: 'k1', miktar: '10' }, { id: 'k2', miktar: '10' }, { id: 'k3', miktar: '10' }];

test('kalem kendi vadesiyle, nakliye genel vadeyle indirgenir; 0 peşin, boş genel', () => {
  const q = teklif({ nakliye: '50', nakliyeDahil: false, avansYuzdesi: '40', fiyatlar: [
    { kalemId: 'k1', birimFiyat: '10' }, { kalemId: 'k2', birimFiyat: '10', vadeGun: 60 }, { kalemId: 'k3', birimFiyat: '10', vadeGun: 0 }] });
  const h = teklifHesabi(q, KALEMLER, { kur: () => 1, aylikFaiz: () => 3 });
  const c = (gun: number) => 0.4 + 0.6 * vadeIndirimCarpani(3, gun);
  assert.deepEqual(h.satirlar.map((x) => x.bugunkuDegerTl.toFixed(6)), [100 * c(30), 100 * c(60), 100].map((x) => x.toFixed(6)));
  assert.equal(h.bugunkuDeger!.toFixed(6), (150 * c(30) + 100 * c(60) + 100).toFixed(6));
  // Bir kalemin vadesi değişince öteki kalemler ve nakliye oynamaz.
  const degisik = teklifHesabi({ ...q, fiyatlar: q.fiyatlar.map((f) => (f.kalemId === 'k2' ? { ...f, vadeGun: 90 } : f)) }, KALEMLER, { kur: () => 1, aylikFaiz: () => 3 });
  assert.equal(degisik.carpan, h.carpan);
  assert.equal(degisik.satirlar[0]!.bugunkuDegerTl, h.satirlar[0]!.bugunkuDegerTl);
  // Ayrı vade yoksa sonuç eskisiyle bit bit aynıdır.
  const tek = teklifHesabi({ ...q, fiyatlar: q.fiyatlar.map(({ vadeGun: _v, ...f }) => f) }, KALEMLER, { kur: () => 1, aylikFaiz: () => 3 });
  assert.equal(tek.bugunkuDeger, tek.tlToplam! * tek.carpan);
});

test('faizi bilinmeyen parada yalnız kalemi vadeli teklif de eşit tabana geçirir', () => {
  const o = { kur: () => 40, aylikFaiz: (p: string) => (p === 'TRY' ? 3 : null) };
  const usd = teklif({ paraBirimi: 'USD', vadeGun: 0, fiyatlar: [{ kalemId: 'k1', birimFiyat: '1', vadeGun: 60 }] });
  assert.equal(esitVadeOrtami([teklif({}), usd], o).aylikFaiz('TRY'), null);
  assert.equal(teklifHesabi(usd, KALEMLER, o).vadeHesabaKatilmadi, true);
  assert.equal(esitVadeOrtami([teklif({}), { ...usd, avansYuzdesi: '100' }], o).aylikFaiz('TRY'), 3);
  assert.equal(esitVadeOrtami([teklif({}), { ...usd, fiyatlar: [{ kalemId: 'k1', birimFiyat: '1' }] }], o).aylikFaiz('TRY'), 3);
});

test('gelmeyen alan korunur, boş gelen genele döner, genelle aynı değer kaleme yazılmaz', () => {
  type Yazim = Parameters<typeof kalemAyrintisiniKoru>[1];
  const y = (vadeGun: number, f: object) => ({ teklifler: [{ id: 'q', vadeGun, teslimSekli: 'Kapıda', fiyatlar: [{ kalemId: 'k1', birimFiyat: '1', ...f }] }] }) as unknown as Yazim;
  const sonuc = (yeni: Yazim) => { const f = kalemAyrintisiniKoru(y(30, { vadeGun: 60, teslimSekli: 'Fabrikadan' }), yeni).teklifler[0]!.fiyatlar[0]!; return [f.vadeGun, f.teslimSekli]; };
  assert.deepEqual(sonuc(y(30, {})), [60, 'Fabrikadan']);
  assert.deepEqual(sonuc(y(30, { vadeGun: null, teslimSekli: null })), [null, null]);
  assert.deepEqual(sonuc(y(30, { vadeGun: 0 })), [0, 'Fabrikadan']);
  assert.deepEqual(sonuc(y(30, { vadeGun: 30, teslimSekli: ' Kapıda ' })), [null, null]);
  assert.deepEqual(sonuc(y(60, {})), [null, 'Fabrikadan']);
});

const siparis = (satirlar: { id: string; vadeGun: number | null; teslimSekli?: string | null }[]): DegisecekSiparis => ({
  no: 'ORN-1', talepDurumu: 'siparis_verildi', logo: null, baskaSiparisteKalemler: new Set(),
  baslik: { vadeGun: 30, kdvOrani: null, teslimYeri: '', tedarikciAdresi: '', teslimYontemi: '' as DegisecekSiparis['baslik']['teslimYontemi'], teslimSekli: 'Kapıda', tedarikciNotu: '', icNot: '' },
  satirlar: satirlar.map((x) => ({ kalemId: x.id, kalemAdi: x.id, miktar: '1', birim: 'adet', birimFiyat: '1', beklenenTeslim: null, notlar: '', teslimAlinan: null, faturali: false, kademeli: false, vadeGun: x.vadeGun, teslimSekli: x.teslimSekli ?? null })),
});
const degistir = (s: DegisecekSiparis, vadeGun: number, kosullar: Record<string, object> = {}) => {
  const { teslimYontemi: _y, ...baslik } = s.baslik;
  const p = siparisDegisikligiKur(s, {
    teklifId: 'q', gerekce: 'x', teyitKisi: '', teyitTarihi: null, baslik: { ...baslik, vadeGun },
    satirlar: s.satirlar.map((r) => ({ kalemId: r.kalemId, miktar: r.miktar, birim: r.birim, birimFiyat: r.birimFiyat!, beklenenTeslim: null, notlar: '', iptal: false, ...kosullar[r.kalemId] })),
  });
  return typeof p === 'string' ? p : { ozet: p.ozet.map((x) => [x.alan, x.kalemId, x.once, x.sonra, x.onayaDusurur]), nedenler: p.nedenler, vadeler: p.satirlar.map((x) => x.vadeGun), sekiller: p.satirlar.map((x) => x.teslimSekli) };
};

test('siparişte genel vade değişince kendi vadesi olan kaleme dokunulmaz ve onaylayan bunu görür', () => {
  const s = siparis([{ id: 'k1', vadeGun: null }, { id: 'k2', vadeGun: 60 }]);
  assert.deepEqual(degistir(s, 45), {
    ozet: [['vadeGun', null, '30', '45', true]], nedenler: ['Ödeme şartı: vade 30 → 45 gün; 1 kalem kendi vadesinde kalır (60 gün)'], vadeler: [null, 60], sekiller: [null, null],
  });
});

test('yalnız kalemde değişen vade de onaya düşer; teslimat türü onaysız yazılır; değişmeyen gövde değişiklik sayılmaz', () => {
  const s = siparis([{ id: 'k1', vadeGun: null }, { id: 'k2', vadeGun: 60 }]);
  assert.deepEqual(degistir(s, 30, { k1: { vadeGun: 0 }, k2: { vadeGun: null, teslimSekli: 'Fabrikadan' } }), {
    ozet: [['vadeGun', 'k1', '30', '0', true], ['vadeGun', 'k2', '60', '30', true], ['teslimSekli', 'k2', 'Kapıda', 'Fabrikadan', false]],
    nedenler: ['Ödeme şartı: k1 vade 30 → 0 gün', 'Ödeme şartı: k2 vade 60 → 30 gün'], vadeler: [0, null], sekiller: [null, 'Fabrikadan'],
  });
  assert.equal(degistir(s, 30), 'Değişiklik yok.');
  assert.equal(degistir(s, 30, { k1: { vadeGun: 30, teslimSekli: 'Kapıda' } }), 'Değişiklik yok.');
});

test('siparişte kaleme yazılan vade yeni genelle aynıysa kaleme yazılmaz; sonraki genel değişiklik o kaleme de geçer', () => {
  const r = degistir(siparis([{ id: 'k1', vadeGun: null }, { id: 'k2', vadeGun: 60 }]), 45, { k1: { vadeGun: 45, teslimSekli: 'Kapıda' }, k2: { vadeGun: 45 } });
  assert.ok(typeof r !== 'string');
  assert.deepEqual([r.vadeler, r.sekiller], [[null, null], [null, null]]);
  assert.deepEqual(r.nedenler, ['Ödeme şartı: k2 vade 60 → 45 gün', 'Ödeme şartı: vade 30 → 45 gün']);
});

test('Logo irsaliyesi olan siparişte yalnız kalemin vadesi değişse de kilitlidir; teslimat türü serbesttir', () => {
  const taban = siparis([{ id: 'k1', vadeGun: null }, { id: 'k2', vadeGun: 60 }]);
  const s = { ...taban, logo: { kayitNo: 1 } as unknown as DegisecekSiparis['logo'], satirlar: taban.satirlar.map((x, i) => ({ ...x, miktar: '2', teslimAlinan: i === 0 ? '1' : null })) };
  for (const k of [{ k1: { vadeGun: 0 } }, { k2: { vadeGun: null } }] as Record<string, object>[]) assert.match(String(degistir(s, 30, k)), /irsaliyeli siparişte ödeme şartı değişmez/);
  assert.equal(typeof degistir(s, 30, { k1: { teslimSekli: 'Fabrikadan' } }), 'object');
});

test('belge ve ekran metni kalemlerin vadesini saklamaz', () => {
  const q = { vadeGun: 30, fiyatlar: [{ kalemId: 'a' }, { kalemId: 'b', vadeGun: 60 }, { kalemId: 'c', vadeGun: 0 }] };
  assert.deepEqual(teklifVadeleri(q), [0, 30, 60]);
  assert.deepEqual(teklifVadeleri(q, new Set(['b'])), [60]);
  assert.equal(kalemVadesi(q, q.fiyatlar[2]), 0);
  assert.deepEqual([[0], [30], [30, 60], [0, 60]].map(vadeAraligi), ['peşin', '30 gün', '30-60 gün', 'peşin - 60 gün']);
  assert.deepEqual([odemeMetni(0, 0, [0], false), odemeMetni(0, 30, [30], true), odemeMetni(30, 0, [0], false), odemeMetni(30, 45, [45], false), odemeMetni(100, 30, [0, 60], true)],
    ['Peşin', '30 gün vade', '%30 avans, kalan peşin', '%30 avans, kalan 45 gün vade', '%100 avans']);
  assert.equal(odemeMetni(0, 30, [60], false), '60 gün vade');
  assert.equal(odemeMetni(0, 30, [30, 60], false), 'Vade kalemlerde yazdığı gibi');
  assert.equal(odemeMetni(10, 30, [60], true), '%10 avans, kalan kalemlerde yazdığı gibi, nakliye ve masraf 30 gün');
  assert.deepEqual(kalemKosulSatirlari(q, { vadeGun: 0, teslimSekli: 'Fabrikadan' }, true), ['Vade: peşin', 'Teslimat: Fabrikadan']);
  assert.deepEqual(kalemKosulSatirlari(q, undefined, false), []);
});
