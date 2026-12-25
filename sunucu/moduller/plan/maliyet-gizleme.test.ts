import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FASONCU_ALANLARI, KISI_ALANLARI, MALZEME_ALANLARI, ROTA_ADIMI_ALANLARI, SAYFA_ALANLARI, SIPARIS_ALANLARI, TEZGAH_ALANLARI,
} from './girdi/tipler.ts';
import { IC_PARA_ALANLARI, ayrintiyiSuz, maliyetiGeriKoy, maliyetsizCalisma, UST_PARA_ALANLARI, VARLIK_PARA_ALANLARI } from './maliyet-gizleme.ts';

type Nesne = Record<string, unknown>;

// Listedeki her alan alan kaynak tablosunda vardır: adı değişen alan listeden sessizce düşmez. Tablodaki para alanı (sahibi finans olan
// tezgâh alanı, fiyat taşıyan malzeme alanı, gelir ve ceza tutarı) listededir.
test('para alanı listesi alan kaynak tablosuyla uyuşur', () => {
  const tablolar: Record<string, Record<string, unknown>> = { tezgahlar: TEZGAH_ALANLARI, malzemeler: MALZEME_ALANLARI, siparisler: SIPARIS_ALANLARI };
  // Fasoncu fiyatı sayfanın kendi alanıdır (maliyet/yazmalar.ts fasonAlanYaz), kaynak tablosunda yoktur.
  for (const { dizi, alanlar } of VARLIK_PARA_ALANLARI) if (dizi !== 'fasoncular') for (const a of alanlar) assert.ok(a in tablolar[dizi]!, `${dizi}.${a}`);
  for (const a of UST_PARA_ALANLARI) assert.ok((SAYFA_ALANLARI as readonly string[]).includes(a), a);
  for (const { ust } of IC_PARA_ALANLARI) assert.ok(ust === 'ayarlar' || (SAYFA_ALANLARI as readonly string[]).includes(ust), ust);
  const finans = Object.entries(TEZGAH_ALANLARI).filter(([, k]) => k.sahip === 'finans').map(([a]) => a).sort();
  assert.deepEqual(finans, [...VARLIK_PARA_ALANLARI[0].alanlar].sort());
});

// Kara listenin ödünü: kaynak tablolarına adı para söyleyen yeni alan eklenirse listeye de girmesi istenir. Sayfanın kendi para alanları
// (fasoncu fiyatı gibi) tabloda yoktur; onlar elle eklenir ve aşağıdaki örnek çalışmada ölçülür.
test('kaynak tablolarındaki adı para söyleyen her alan listededir', () => {
  const PARA_ADI = /fiyat|ucret|gelir|ceza|maliyet|tutar|bedel/i;
  const tablolar: Record<string, Record<string, unknown>> = {
    tezgahlar: TEZGAH_ALANLARI, malzemeler: MALZEME_ALANLARI, siparisler: SIPARIS_ALANLARI, fasoncular: FASONCU_ALANLARI,
    personel: KISI_ALANLARI, rotaAdimi: ROTA_ADIMI_ALANLARI,
  };
  const liste = new Map<string, readonly string[]>(VARLIK_PARA_ALANLARI.map((v) => [v.dizi, v.alanlar]));
  for (const [dizi, tablo] of Object.entries(tablolar)) {
    for (const a of Object.keys(tablo).filter((x) => PARA_ADI.test(x))) assert.ok(liste.get(dizi)?.includes(a), `${dizi}.${a} para alanı listesinde yok`);
  }
});

const ornek = (): Nesne => ({
  surum: 2,
  D: {
    tezgahlar: [{ id: 'm1', ucret: 450, ucretIst: 450, verim: 0.9 }],
    malzemeler: [{ kod: '7', birimFiyat: 12, kgRef: { kgFiyati: 3 }, stok: 5 }],
    siparisler: [{ id: 'e1', gelir: 9000, cezaGun: 40, cezaOran: 0.5, cezaTavan: 8, adet: 3 }],
    mesaiSis: { gunlukSinir: 11, kisiEk: 120, ucret: { 1: { brut: 50000 } } },
    planTL: { amac: 'tl', operatorUcret: 200, genelGider: null, genelGiderGizli: true, risk: 0.25 },
    ayarlar: { ayarciUcret: 300, mesaiUcret: 250, tasimaSaat: 0.5 },
    fasoncular: [{ id: 'f1', ad: 'Fasoncu', fiyat: 5, saatFiyat: 6, tasima: 7, sureGun: 2 }],
    maliyetSis: { kwh: 3 }, talasFiyat: [{ fiyat: 1 }], kgFiyat: [{ fiyat: 2 }],
  },
  iz: [
    { t: 1, kim: 'Deneme', rol: '', sayfa: 'Maliyet', ne: 'Tezgâh saat maliyeti değişti', ayrinti: 'm1: 450 → 500 TL/sa' },
    { t: 2, kim: 'Deneme', rol: '', sayfa: 'Atölye', ne: 'İş taşındı', ayrinti: 'e1 m1' },
    { t: 3, kim: 'Deneme', rol: '', sayfa: 'Maliyet', ne: 'Gider tutarı', ayrinti: 'Kira: 1.000 TL → 1.200 TL' },
  ],
  senaryolar: [{ id: 's1', D: { tezgahlar: [{ id: 'm1', ucret: 450 }] } }, { id: 's2', hafif: true }],
  bekleyen: [{ id: 'b1', geri: [{ yol: ['D', 'tezgahlar', 'ucret'], id: 'm1', once: 400 }, { yol: ['D', 'tezgahlar', 'verim'], id: 'm1', once: 1 }] }],
});

test('maliyetsiz çalışma para alanlarını düşürür, planlama girdisini bırakır; kaynak değişmez', () => {
  const S = ornek();
  const kopya = structuredClone(S);
  const y = maliyetsizCalisma(S) as Nesne;
  assert.deepEqual(S, kopya, 'girdi değişmez');
  const D = y['D'] as Nesne;
  assert.deepEqual(D['tezgahlar'], [{ id: 'm1', verim: 0.9 }]);
  assert.deepEqual(D['malzemeler'], [{ kod: '7', stok: 5 }]);
  assert.deepEqual(D['siparisler'], [{ id: 'e1', adet: 3 }]);
  assert.deepEqual(D['mesaiSis'], { gunlukSinir: 11 });
  assert.deepEqual(D['planTL'], { amac: 'tl', genelGider: null, genelGiderGizli: true, risk: 0.25 });
  assert.deepEqual(D['ayarlar'], { tasimaSaat: 0.5 });
  assert.deepEqual(D['fasoncular'], [{ id: 'f1', ad: 'Fasoncu', sureGun: 2 }]);
  const iz = y['iz'] as Nesne[];
  assert.equal(iz[0]!['ayrinti'], '', 'tutarlı iz ayrıntısı düşer');
  assert.equal(iz[0]!['ne'], 'Tezgâh saat maliyeti değişti', 'iz satırı kalır');
  assert.equal(JSON.stringify(y).includes('450 → 500'), false);
  assert.equal(iz[1]!['ayrinti'], 'e1 m1');
  assert.equal(iz[2]!['ayrinti'], '', 'gider kalemi tutarı (maliyet/yazmalar.ts kalemYaz) düşer');
  for (const a of ['maliyetSis', 'talasFiyat', 'kgFiyat']) assert.equal(D[a], undefined, a);
  assert.deepEqual((y['senaryolar'] as Nesne[])[0], { id: 's1', D: { tezgahlar: [{ id: 'm1' }] } });
  assert.deepEqual((y['senaryolar'] as Nesne[])[1], { id: 's2', hafif: true });
  const geri = ((y['bekleyen'] as Nesne[])[0]!['geri'] as Nesne[]);
  assert.equal(geri[0]!['once'], null, 'para alanının eski değeri gitmez');
  assert.equal(geri[1]!['once'], 1);
});

test('geri koyma: süzülmüş çalışma kayıttakiyle birleşince para alanları kayıttaki gibi, öteki değişiklik yazılır', () => {
  const eski = ornek();
  const gelen = maliyetsizCalisma(ornek()) as Nesne;
  ((gelen['D'] as Nesne)['tezgahlar'] as Nesne[])[0]!['verim'] = 0.7;
  const y = maliyetiGeriKoy(gelen, eski) as Nesne;
  const beklenen = ornek();
  ((beklenen['D'] as Nesne)['tezgahlar'] as Nesne[])[0]!['verim'] = 0.7;
  assert.deepEqual(y, beklenen);
});

test('geri koyma: gönderilen para değeri yazılmaz; kayıtta olmayan varlığın para alanı boş kalır (uydurulmaz)', () => {
  const eski = ornek();
  const gelen = ornek();
  const D = gelen['D'] as Nesne;
  (D['tezgahlar'] as Nesne[])[0]!['ucret'] = 1;
  (D['tezgahlar'] as Nesne[]).push({ id: 'm2', ucret: 999, verim: 1 });
  D['talasFiyat'] = [];
  (D['ayarlar'] as Nesne)['ayarciUcret'] = 0;
  const y = (maliyetiGeriKoy(gelen, eski) as Nesne)['D'] as Nesne;
  assert.deepEqual(y['tezgahlar'], [{ id: 'm1', ucret: 450, ucretIst: 450, verim: 0.9 }, { id: 'm2', verim: 1 }]);
  assert.deepEqual(y['talasFiyat'], [{ fiyat: 1 }]);
  assert.equal((y['ayarlar'] as Nesne)['ayarciUcret'], 300);
});

test('geri koyma: kayıt yoksa para alanı yazılmaz', () => {
  const y = (maliyetiGeriKoy(ornek(), null) as Nesne)['D'] as Nesne;
  assert.deepEqual(y['tezgahlar'], [{ id: 'm1', verim: 0.9 }]);
  assert.equal(y['maliyetSis'], undefined);
  assert.deepEqual(y['ayarlar'], { tasimaSaat: 0.5 });
});

test('geri koyma: bekleyen geri yamasının para eski değeri kayıttakidir', () => {
  const gelen = ornek();
  (((gelen['bekleyen'] as Nesne[])[0]!['geri'] as Nesne[])[0]!)['once'] = 1;
  const y = maliyetiGeriKoy(gelen, ornek()) as Nesne;
  assert.equal((((y['bekleyen'] as Nesne[])[0]!['geri'] as Nesne[])[0]!)['once'], 400);
});

// 3947 (3853-K3): para olayının bekleyen değişiklik ve defter ayrıntısı tutar taşır; okuyan göremiyorsa boşalır, yazarken kayıttaki konur.
test('3947: bekleyen değişikliğin para ayrıntısı maliyet okumayana boş gider, yazınca kayıttaki geri konur; öteki ayrıntı kalır', () => {
  const para = { id: 'b1', ne: 'Tezgâh saat maliyeti değişti', ayrinti: 'ORN-T1: 400 → 450 TL/sa', isler: ['*'], geri: [] };
  const oteki = { id: 'b2', ne: 'Ek mesai eklendi', ayrinti: 'ORN-T1 · 2. gün · V2', isler: ['*'], geri: [] };
  const gelir = { id: 'b3', ne: 'Sipariş fiyatı değişti', ayrinti: 'S1: 100 TL → 120 TL', isler: ['S1'] };
  const kayit = { D: {}, bekleyen: [para, oteki, gelir] };
  const ayr = (S: unknown) => ((S as Nesne)['bekleyen'] as Nesne[]).map((x) => x['ayrinti']);
  const gizli = maliyetsizCalisma(kayit);
  assert.deepEqual(ayr(gizli), ['', 'ORN-T1 · 2. gün · V2', '']);
  assert.deepEqual(ayr(maliyetsizCalisma(kayit, { maliyet: true, gelir: false })), ['ORN-T1: 400 → 450 TL/sa', 'ORN-T1 · 2. gün · V2', '']);
  assert.deepEqual(ayr(maliyetsizCalisma(kayit, { maliyet: true, gelir: true })), ['ORN-T1: 400 → 450 TL/sa', 'ORN-T1 · 2. gün · V2', 'S1: 100 TL → 120 TL']);
  assert.deepEqual(ayr(maliyetiGeriKoy(gizli, kayit)), ['ORN-T1: 400 → 450 TL/sa', 'ORN-T1 · 2. gün · V2', 'S1: 100 TL → 120 TL']);
  // Kayıtta olmayan (yeni) satırın ayrıntısı kişinin yazdığıdır.
  const yeni = { ...para, id: 'b9', ayrinti: 'ORN-T2: — → 300 TL/sa' };
  assert.deepEqual(ayr(maliyetiGeriKoy({ D: {}, bekleyen: [yeni] }, kayit)), ['ORN-T2: — → 300 TL/sa']);
  assert.deepEqual(ayrintiyiSuz({ ne: para.ne, ayrinti: para.ayrinti }), { ne: para.ne, ayrinti: '' });
  assert.deepEqual(ayrintiyiSuz({ ne: oteki.ne, ayrinti: null }), { ne: oteki.ne, ayrinti: null });
});

// 5171: ödeme vadesi ve hedef kâr oranı maliyet kümesindedir (değer, iz, bekleyen, geri adımı, senaryo kopyası).
test('5171: ödeme vadesi ve hedef kâr oranı maliyet okumayana gitmez, okuyana gider; yazınca kayıttaki geri konur', () => {
  const siparis = { id: 'e1', adet: 3, vade: 60, karOran: 40 };
  const olay = (id: string, ne: string, ayrinti: string, alan: string, once: number) => ({ id, ne, ayrinti, isler: ['e1'], geri: [{ yol: ['D', 'siparisler', alan], id: 'e1', once }] });
  const kayit = {
    D: { siparisler: [siparis, { id: 'e2', adet: 1 }], planTL: { risk: 0.25, karHedef: 35 } },
    senaryolar: [{ id: 's1', D: { siparisler: [siparis] } }],
    iz: [{ t: 1, kim: 'Deneme', ne: 'Hedef kâr oranı değişti', ayrinti: 'ORN-1: %25 → %40' }, { t: 2, kim: 'Deneme', ne: 'Ödeme vadesi değişti', ayrinti: 'ORN-1: 30 → 60 gün' }],
    bekleyen: [olay('b1', 'Hedef kâr oranı değişti', 'ORN-1: %25 → %40', 'karOran', 25), olay('b2', 'Ödeme vadesi değişti', 'ORN-1: 30 → 60 gün', 'vade', 30)],
  };
  const gizli = maliyetsizCalisma(kayit) as Nesne;
  assert.deepEqual(gizli['D'], { siparisler: [{ id: 'e1', adet: 3 }, { id: 'e2', adet: 1 }], planTL: { risk: 0.25 } });
  assert.deepEqual((gizli['senaryolar'] as Nesne[])[0], { id: 's1', D: { siparisler: [{ id: 'e1', adet: 3 }] } });
  assert.deepEqual([...(gizli['iz'] as Nesne[]), ...(gizli['bekleyen'] as Nesne[])].map((x) => x['ayrinti']), ['', '', '', '']);
  assert.deepEqual((gizli['bekleyen'] as Nesne[]).map((x) => (x['geri'] as Nesne[])[0]!['once']), [null, null]);
  assert.deepEqual(maliyetsizCalisma(kayit, { maliyet: true, gelir: false }), kayit, 'maliyet okuyan görür');
  assert.deepEqual(maliyetiGeriKoy(gizli, kayit), kayit);
  // Maliyet okumayanın gönderdiği değer yazılmaz, yeni siparişte uydurulmaz.
  const sahte = { ...gizli, D: { ...(gizli['D'] as Nesne), siparisler: [{ id: 'e1', adet: 5, vade: 1, karOran: 1 }, { id: 'e3', vade: 9 }] } };
  assert.deepEqual(((maliyetiGeriKoy(sahte, kayit) as Nesne)['D'] as Nesne)['siparisler'], [{ id: 'e1', adet: 5, vade: 60, karOran: 40 }, { id: 'e3' }]);
});

// Geri adımlarını istemcinin kendi işlevi kurar: adım öğenin ya da dalın bütününü taşır, elle yazılan alan yolu bunu ölçmez.
// İstemcinin tür dünyası (window) sunucu tip denetimine girmesin diye adresten alınır.
const { geriFarki: farkla } = (await import(new URL('../../../istemci/src/moduller/plan/planlama/kayit.ts', import.meta.url).href)) as { geriFarki: (o: Nesne, y: Nesne) => Nesne[] };
const bekleyenli = (): Nesne => {
  const o: Nesne = {
    D: {
      siparisler: [{ id: 'e1', adet: 3, gelir: 5000, cezaOran: 1, vade: 30, karOran: 40 }], tezgahlar: [{ id: 'm1', ucret: 900, verim: 1 }],
      fasoncular: [{ id: 'f1', fiyat: 77, sureGun: 2 }], planTL: { karHedef: 35, operatorUcret: 9, amac: 'tl' }, kgFiyat: [{ fiyat: 1 }],
    },
    senaryolar: [{ id: 's1', D: { tezgahlar: [{ id: 'm1', ucret: 800 }] } }], locks: { 'e1.a': { m: 'm1' } },
  };
  const y = structuredClone(o); const D = y['D'] as Record<string, Nesne[]>;
  D['siparisler']![0]!['erkenSevk'] = true; D['tezgahlar']![0]!['ucret'] = 950; (y['D'] as Nesne)['planTL'] = { karHedef: 45, operatorUcret: 9, amac: 'tl' };
  D['kgFiyat'] = [{ fiyat: 2 }]; y['senaryolar'] = []; y['locks'] = {};
  y['bekleyen'] = [{ id: 'b1', ne: 'Erken sevk değişti', ayrinti: 'x', geri: farkla(o, y) }];
  return y;
};
const adimlar = (S: unknown, i = 0): Nesne[] => ((S as Nesne)['bekleyen'] as Nesne[])[i]!['geri'] as Nesne[];

test('5171: bekleyen geri adımı öğenin bütününü taşır; içindeki para alanları okuyana göre düşer, yazınca kayıttaki adım geri konur', () => {
  const kayit = bekleyenli(); const once = (S: unknown): unknown[] => adimlar(S).map((x) => x['once']);
  const senaryo = (t: Nesne): Nesne[] => [{ id: 's1', D: { tezgahlar: [t] } }];
  assert.deepEqual(once(maliyetsizCalisma(kayit)), [{ id: 'e1', adet: 3 }, { id: 'm1', verim: 1 }, { amac: 'tl' }, null, senaryo({ id: 'm1' }), { m: 'm1' }]);
  assert.deepEqual(once(maliyetsizCalisma(kayit, { maliyet: true, gelir: false }))[0], { id: 'e1', adet: 3, vade: 30, karOran: 40 });
  assert.deepEqual(maliyetsizCalisma(kayit, { maliyet: true, gelir: true }), kayit);
  assert.deepEqual(maliyetiGeriKoy(maliyetsizCalisma(kayit), kayit), kayit);
});

test('5171: maliyet okumayanın yeni değişikliğinin geri adımı kayıttaki fiyatla tamamlanır; reddedilince fiyat silinmez', () => {
  const kayit = bekleyenli(); const gorulen = maliyetsizCalisma(kayit) as Nesne; const y = structuredClone(gorulen);
  ((y['D'] as Nesne)['fasoncular'] as Nesne[])[0]!['sureGun'] = 4;
  (y['bekleyen'] as Nesne[]).push({ id: 'b2', ne: 'Fasoncu termin katsayısı', ayrinti: 'y', geri: farkla(gorulen, y) });
  const yazilan = maliyetiGeriKoy(y, kayit);
  assert.deepEqual(adimlar(yazilan, 1), [{ yol: ['D', 'fasoncular'], id: 'f1', once: { id: 'f1', fiyat: 77, sureGun: 2 } }]);
  assert.deepEqual(adimlar(yazilan), adimlar(kayit));
});

// 2897: gelir kümesi (sipariş geliri ve cezası, mesai kararının neti, planın TL'si, nabız) maliyet ve sipariş fiyatı yetkisini birlikte ister.
const planli = (): Nesne => ({
  ...ornek(),
  plan: { dataVer: 4, zaman: 10, ozet: { tl: 1234, wT: 2 }, oncekiOzet: { tl: 1100, wT: 3 }, ops: { a: { m: 'm1', S: 1 } } },
  nabiz: [{ t: 1, ne: 'Plan', o: { tl: 280, wT: 28 }, imza: '2800|100' }],
  nbSabit: { ad: 'Ref', o: { tl: 5 } },
});

test('gelir kümesi: yalnız maliyet gören gelir ve plan TL\'sini almaz, maliyet alanlarını alır', () => {
  const S = planli();
  ((S['D'] as Nesne)['mesaiKarar'] as unknown) = [{ m: 'm1', gun: 1, vardiya: 'A', karar: 'kabul', net: 777 }];
  const y = maliyetsizCalisma(S, { maliyet: true, gelir: false }) as Nesne;
  const D = y['D'] as Nesne;
  assert.deepEqual(D['siparisler'], [{ id: 'e1', adet: 3 }]);
  assert.deepEqual(D['mesaiKarar'], [{ m: 'm1', gun: 1, vardiya: 'A', karar: 'kabul' }]);
  assert.deepEqual((D['tezgahlar'] as Nesne[])[0], { id: 'm1', ucret: 450, ucretIst: 450, verim: 0.9 });
  assert.deepEqual((y['plan'] as Nesne)['ozet'], { wT: 2 });
  assert.deepEqual((y['plan'] as Nesne)['oncekiOzet'], { wT: 3 });
  assert.deepEqual(y['nabiz'], [{ t: 1, ne: 'Plan', o: { wT: 28 } }]);
  assert.deepEqual(y['nbSabit'], { ad: 'Ref', o: {} });
  const iz = y['iz'] as Nesne[];
  assert.equal(iz[0]!['ayrinti'], 'm1: 450 → 500 TL/sa', 'maliyet izi kalır');
  assert.deepEqual(maliyetsizCalisma(S, { maliyet: true, gelir: true }), S, 'iki yetki: dokunulmaz');
});

test('gelir kümesi: aynı planın TL\'si kayıttakidir, yeni planınki boş kalır (eski planın TL\'si yeni plana yazılmaz)', () => {
  const g = { maliyet: true, gelir: false };
  const ayni = maliyetiGeriKoy(maliyetsizCalisma(planli(), g), planli(), g) as Nesne;
  assert.equal(((ayni['plan'] as Nesne)['ozet'] as Nesne)['tl'], 1234);
  assert.equal(((ayni['nabiz'] as Nesne[])[0]!)['imza'], '2800|100');
  assert.equal((((ayni['D'] as Nesne)['siparisler'] as Nesne[])[0]!)['gelir'], 9000);
  const yeni = maliyetsizCalisma(planli(), g) as Nesne;
  yeni['plan'] = { ...(yeni['plan'] as Nesne), zaman: 11, ozet: { tl: 1, wT: 1 } };
  const y = maliyetiGeriKoy(yeni, planli(), g) as Nesne;
  assert.deepEqual((y['plan'] as Nesne)['ozet'], { wT: 1 });
});

// 3973: yemek ve servis bedeli (mesaiSis.kisiEk, TL/kişi) maliyet okumayana gitmez; geri yazmada kayıttaki değer korunur.
test('3973: yemek ve servis bedeli süzülür ve geri yazmada korunur', () => {
  const S = ornek();
  (S['iz'] as Nesne[]).push({ t: 4, kim: 'Deneme', rol: '', sayfa: 'Maliyet', ne: 'Yemek ve servis bedeli', ayrinti: '120 → 150 TL/kişi' });
  const y = maliyetsizCalisma(S) as Nesne;
  assert.equal(JSON.stringify(y).includes('120'), false);
  const geri = maliyetiGeriKoy(y, S) as Nesne;
  assert.equal(((geri['D'] as Nesne)['mesaiSis'] as Nesne)['kisiEk'], 120);
  assert.equal((geri['iz'] as Nesne[])[3]!['ayrinti'], '120 → 150 TL/kişi');
});

test('3973: eski kayıttaki "Mesai kuralı / kisiEk" satırı da süzülür ve geri konur; başka mesai kuralı kalır', () => {
  const S = ornek();
  (S['iz'] as Nesne[]).push(
    { t: 5, kim: 'Deneme', rol: '', sayfa: 'Maliyet', ne: 'Mesai kuralı', ayrinti: 'kisiEk: 120 → 150' },
    { t: 6, kim: 'Deneme', rol: '', sayfa: 'Maliyet', ne: 'Mesai kuralı', ayrinti: 'gunlukSinir: 11 → 10' },
  );
  const iz = (maliyetsizCalisma(S) as Nesne)['iz'] as Nesne[];
  assert.deepEqual(iz.slice(3).map((x) => x['ayrinti']), ['', 'gunlukSinir: 11 → 10']);
  const geri = maliyetiGeriKoy({ ...S, iz }, S) as Nesne;
  assert.equal((geri['iz'] as Nesne[])[3]!['ayrinti'], 'kisiEk: 120 → 150');
  assert.equal(ayrintiyiSuz({ ne: 'Mesai kuralı', ayrinti: 'kisiEk: 1 → 2' }).ayrinti, '');
  assert.equal(ayrintiyiSuz({ ne: 'Mesai kuralı', ayrinti: 'kisiEk: 1 → 2' }, { maliyet: true, gelir: false }).ayrinti, 'kisiEk: 1 → 2');
});
