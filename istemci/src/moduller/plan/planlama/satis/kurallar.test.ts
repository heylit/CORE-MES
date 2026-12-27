import { describe, expect, it } from 'vitest';
import { sureYaz as kokpitSuresi } from '../kokpit/kurallar.ts';
import { acilisSuzgeci, ara, dikkatYazisi, emirEylemi, gunBekler, nedenYazisi, planaAlinir, siparissizGec, sureYaz, suzgecSayisi, uzatmaGunu, type EmirKaydi } from './kurallar.ts';
import { bag, calismaKur, calismaninKayitlari, emir, kayitlar, termin, type Is, type Kurulum } from './test-veri.ts';

const tek = (is: Is, k: Kurulum = {}, ek: Record<string, unknown> = {}, plan = true): EmirKaydi => kayitlar([is], k, ek, plan)[0]!.agir;
const D = calismaKur([]).D;
const U2 = (id: string, C: number, pay: number | null, ek: Partial<Is> = {}): Is => ({ id, urun: 'U2', C, termin: pay === null ? null : termin(C, pay), ...ek });

describe('iş emrinin durumu', () => {
  it.each([
    ['30 dakika geç', -0.5, 'gec', 'bir saatten az geç'], ['tam 0 saat', 0, 'sinirda', 'Son gününde'], ['47 saat', 47, 'sinirda', 'Son gününde'],
    ['tam 48 saat', 48, 'iyi', '2 gün erken'], ['71 saat aşağı yuvarlanır', 71, 'iyi', '2 gün erken'], ['5 saat geç', -5, 'gec', '5 saat geç'], ['47 saat geç', -47, 'gec', '1 gün geç'],
  ])('%s', (_ad, pay, hal, durum) => {
    const e = tek(U2('1', 80, pay as number));
    expect([e.hal, e.durum]).toEqual([hal, durum]);
  });
  it('terminsiz, plana alınmamış, planda yeri yok ve plan hiç yokken durum uydurulmaz', () => {
    expect([tek(U2('1', 80, null)).durum, tek({ id: '1', havuz: true, termin: '2026-11-01 17:00' }).durum, tek({ id: '1', C: null }).durum, tek(U2('1', 80, 5), {}, {}, false).durum])
      .toEqual(['Termin yok', 'Plana alınmamış', 'Planda yeri yok', 'Planda yeri yok']);
    expect(tek({ id: '1', C: null }).bitis).toBeNull();
    const gecti = tek({ id: '1', havuz: true, termin: '2026-10-18 17:00' });
    expect([gecti.ton, dikkatYazisi(D, kayitlar([{ id: '1', havuz: true, termin: '2026-10-18 17:00' }])[0]!)]).toEqual(['hata', 'Termini geçti, plan bunu hesaba katmıyor']);
  });
  it('süre Kokpit ile aynı günü gösterir', () => {
    for (const s of [24, 47.9, 48, 100, 182]) expect(sureYaz(s)).toBe(kokpitSuresi(s).split(' ').slice(0, 2).join(' '));
  });
});

describe('siparişte toplama', () => {
  const B = { 1: bag('7'), 2: bag('7'), 3: bag('8') };
  it('satır siparişin en ağır emrinden gelir; dağılım ve son biten emir Dikkat sütunundadır', () => {
    const l = kayitlar([U2('1', 80, -30), U2('2', 200, 100), U2('3', 60, 90)], { bag: B });
    expect(l.map((x) => [x.no, x.agir.durum, x.emirler.length])).toEqual([['ORN-SS-7', '1 gün geç', 2], ['ORN-SS-8', '3 gün erken', 1]]);
    expect(dikkatYazisi(D, l[0]!)).toMatch(/^1\/2 iş emri geç, son iş emri 27\.10 biter/);
    expect(uzatmaGunu(l[0]!)).toBe(2);
    expect(uzatmaGunu(l[1]!)).toBeNull();
  });
  it('siparişsiz geç emirde uzatma günü yoktur; kendi süzgecindedir, sayısı ayrıca verilir', () => {
    const l = kayitlar([U2('1', 80, 90), U2('9', 80, -30)], { bag: B });
    expect(l.find((x) => x.siparissiz)?.no).toBe('ORN-9');
    expect(uzatmaGunu(l.find((x) => x.siparissiz)!)).toBeNull();
    expect([suzgecSayisi(l, 'gec'), suzgecSayisi(l, 'hepsi'), suzgecSayisi(l, 'siparissiz'), siparissizGec(l)]).toEqual([0, 1, 1, 1]);
  });
  it('sıra: geç, plana alınmamış, yersiz, son gününde, zamanında, terminsiz; geçlerde en çok geciken önce', () => {
    const l = kayitlar([U2('1', 80, null), U2('2', 80, 90), U2('3', 80, 10), { id: '4', urun: 'U2', C: null }, { id: '5', havuz: true }, U2('6', 80, -5), U2('7', 80, -50)], { bag: {} });
    expect(l.map((x) => x.id)).toEqual(['7', '6', '5', '4', '3', '2', '1']);
  });
  it('sipariş uyan her süzgeçte sayılır; plana alınmamış süzgeci planda yeri olmayanı da sayar', () => {
    const l = kayitlar([U2('1', 80, -30), { id: '2', havuz: true }, { id: '3', urun: 'U2', C: null }], { bag: B });
    expect([suzgecSayisi(l, 'gec'), suzgecSayisi(l, 'disi'), suzgecSayisi(l, 'hepsi')]).toEqual([1, 2, 2]);
  });
  it('biten, iptal ve kapanan emir sayılmaz; hiçbir açık emir kaybolmaz', () => {
    const isler = [U2('1', 80, 90), U2('2', 80, 90), U2('3', 80, 90, { iptal: true }), U2('4', 80, 90), { id: '5', havuz: true }];
    const l = kayitlar(isler, { bag: B, emirler: { orders: [emir('1'), emir('2', 'ORN-2', { status: 'tamam' }), emir('3', 'ORN-3', { status: 'iptal' }), emir('4'), emir('5', 'ORN-5', { status: 'taslak' })], opStatus: {} } });
    expect(l.flatMap((x) => [...x.emirler, ...x.besleyen]).map((e) => e.id).sort()).toEqual(['1', '4', '5']);
  });
  it('partiler ve "-Y" düğümleri kök emirle aynı satırdadır; düğüm ayrı emir sayılmaz', () => {
    const l = kayitlar([U2('1', 80, 90), U2('1-Y1', 40, null, { dugum: 'Y1' }), U2('11', 80, 90), U2('12', 80, 90)], {
      bag: { 1: bag('7'), 11: bag('8'), 12: bag('8') }, emirler: { orders: [emir('1'), emir('11', 'ORN-A/1'), emir('12', 'ORN-A/2')], opStatus: {} },
    });
    expect(l.map((x) => [x.no, x.emirler.map((e) => e.id).sort()]).sort()).toEqual([['ORN-SS-7', ['1']], ['ORN-SS-8', ['11', '12']]]);
  });
  it('besleyen alt emir beslediği siparişte görünür, durumu ve termini belirlemez; geçse Dikkat ve Geç süzgeci söyler', () => {
    const l = kayitlar([U2('1', 80, 90), U2('2', 60, -30)], { bag: { 1: bag('7') }, emirler: { orders: [emir('1'), emir('2', 'ORN-2', { besleme: { ust: '1' } })], opStatus: {} } });
    expect(l).toHaveLength(1);
    expect([l[0]!.agir.durum, l[0]!.emirler.length, l[0]!.besleyen[0]?.besler, suzgecSayisi(l, 'gec')]).toEqual(['3 gün erken', 1, 'ORN-1', 1]);
    expect(dikkatYazisi(D, l[0]!)).toBe('Besleyen 1 emir geç');
  });
  it('yalnız besleyen emri kalan sipariş o emrin durumuyla görünür ve o süzgeçte sayılır', () => {
    const l = kayitlar([{ id: '2', urun: 'U2', havuz: true }], { bag: { 1: bag('7') }, emirler: { orders: [emir('1', 'ORN-1', { status: 'tamam' }), emir('2', 'ORN-2', { besleme: { ust: '1' } })], opStatus: {} } });
    expect([l[0]!.no, l[0]!.agir.durum, l[0]!.emirler.length, l[0]!.besleyen.length, suzgecSayisi(l, 'disi')]).toEqual(['ORN-SS-7', 'Plana alınmamış', 0, 1, 1]);
  });
  it('bağı yalnız kökte olan parti siparişindedir', () => {
    const l = kayitlar([U2('11', 80, 90), U2('12', 80, 90)], { bag: { 10: bag('8') }, emirler: { orders: [emir('10', 'ORN-A'), emir('11', 'ORN-A/1'), emir('12', 'ORN-A/2')], opStatus: {} } });
    expect(l.map((x) => [x.no, x.emirler.length])).toEqual([['ORN-SS-8', 2]]);
  });
  it('beslediği emir siparişsizse alt emir kendi satırında kalır; zincir kendine dönse de durur', () => {
    const l = kayitlar([U2('1', 80, 90), U2('2', 60, 90)], { bag: {}, emirler: { orders: [emir('1', 'ORN-1', { besleme: { ust: '2' } }), emir('2', 'ORN-2', { besleme: { ust: '1' } })], opStatus: {} } });
    expect(l.map((x) => [x.siparissiz, x.agir.besler]).sort()).toEqual([[true, 'ORN-1'], [true, 'ORN-2']]);
  });
  it('siparişi okuyamayana numara ve müşteri yazılmaz, gruplama kalır', () => {
    const l = kayitlar([U2('1', 80, 90), U2('2', 80, 90)], { bag: { 1: bag('7', { no: null, musteri: null }), 2: bag('7', { no: null, musteri: null }) } });
    expect(l.map((x) => [x.gizli, x.siparissiz, x.no, x.musteri, x.emirler.length])).toEqual([[true, false, 'ORN-1', null, 2]]);
  });
  it('dağıtılmamış teslim takvimi Kokpit\'in metniyle yazılır', () => {
    const l = kayitlar([U2('1', 80, 90)], { bag: { 1: bag('7', { takvim: { ilkTermin: '2026-12-18', ilkAdet: 1250 } } as never) } });
    expect(dikkatYazisi(D, l[0]!)).toBe('Teslim takvimi dağıtılmadı; ilk teslim 18.12.2026, 1.250 adet');
  });
  it('arama sipariş, müşteri, ürün ve iş emrinde bütün kayıtlardadır; açılış süzgeci geç, yoksa hepsi, sipariş yoksa siparişsizdir', () => {
    const l = kayitlar([U2('1', 80, 90), U2('9', 80, 90)], { bag: { 1: bag('7') } });
    expect([ara(l, 'ss-7').length, ara(l, ' MÜŞTERİ ').length, ara(l, 'burç').length, ara(l, 'orn-9').length, ara(l, 'yok').length]).toEqual([1, 1, 2, 1, 0]);
    expect([acilisSuzgeci(l), acilisSuzgeci(kayitlar([U2('1', 80, -9)], { bag: { 1: bag('7') } })), acilisSuzgeci(kayitlar([U2('1', 80, 90)], { bag: {} }))]).toEqual(['hepsi', 'gec', 'siparissiz']);
  });
});

describe('neden ve düğme (madde 9)', () => {
  // U1: fason a2 20-68 arası, sonraki adım 70'te; en büyük süre fasondadır.
  const gec: Is = { id: '1', C: 80, termin: termin(80, -10) };
  const uzak: Is = { id: '1', C: 80, termin: termin(80, 100) };
  const emirler = (opStatus: Record<string, 'calisiyor' | 'tamam'> = {}, opYer: Record<string, unknown> = {}) => ({ orders: [emir('1')], opStatus, opYer });
  const neden = (e: EmirKaydi): string[] => e.nedenler.map((n) => n.yazi);

  it('günsüz fason: gitmediyse "Fasona gidecek", gittiyse "Parça fasonda"; satırda düğme yok', () => {
    const a = tek(gec), b = tek(gec, { emirler: emirler({ '1|root|2': 'calisiyor' }) });
    expect(neden(a)).toEqual(['Fasona gidecek, geliş günü girilmemiş']);
    expect(neden(b)).toEqual(['Parça fasonda, geliş günü girilmemiş']);
    expect([emirEylemi(a), emirEylemi(b), gunBekler(a)]).toEqual([null, null, true]);
  });
  it('malzeme eksiği önce yazar, düğme kalır, kalan neden sayılır', () => {
    const e = tek(gec, { eksik: new Map([['1', 'ORN-HM-1']]) });
    expect(neden(e)).toEqual(['ORN-HM-1 eksik', 'Fasona gidecek, geliş günü girilmemiş']);
    expect(emirEylemi(e)).toBe('kokpit');
    expect(dikkatYazisi(D, kayitlar([gec], { eksik: new Map([['1', 'ORN-HM-1']]) })[0]!)).toBe('ORN-HM-1 eksik, +1 neden');
  });
  it('girilen gün siparişi geciktiriyorsa "Fasondan geç geliyor", günü geçtiyse "geliş günü geçti"; ikisinde de düğme var', () => {
    const g = tek(gec, {}, { fasonTermin: { '1.a2': '2026-10-25 16:00' } }); const p = tek(gec, {}, { fasonTermin: { '1.a2': '2026-10-18 16:00' } });
    expect([neden(g)[0], emirEylemi(g)]).toEqual(['Fasondan geç geliyor', 'kokpit']);
    expect([neden(p)[0], emirEylemi(p)]).toEqual(['Fasondan geliş günü geçti, 18.10', 'kokpit']);
  });
  it('zamanında görünen siparişte de siparişi geciktiren gün yazar, elle girilen de satın alma siparişindeki de; termine yetişen gün yazmaz', () => {
    const rahat: Is = { id: '1', C: 80, termin: termin(80, 100) };
    const elle = (g: string) => tek(rahat, {}, { fasonTermin: { '1.a2': `${g} 16:00` } }), firma = (g: string) => tek(rahat, { emirler: emirler({}, { '1|root|2': { fasonSiparis: { tarih: g, siparisNo: 'ORN-SA-1' } } }) });
    for (const kur of [elle, firma]) {
      expect([kur('2026-11-05').hal, neden(kur('2026-11-05')), emirEylemi(kur('2026-11-05'))]).toEqual(['iyi', ['Fasondan geç geliyor'], 'kokpit']);
      expect([neden(kur('2026-10-22')), emirEylemi(kur('2026-10-22'))]).toEqual([[], null]);
    }
  });
  it('firma tarihi elle girilenden önce gelir ve "girilmemiş" yazdırmaz; alt düğümde de öyledir', () => {
    const e = tek(gec, { emirler: emirler({}, { '1|root|2': { fasonSiparis: { tarih: '2026-10-18', siparisNo: 'ORN-SA-1' } } }) }, { fasonTermin: { '1.a2': '2026-10-30 16:00' } });
    expect(neden(e)[0]).toBe('Fasondan geliş günü geçti, 18.10');
    expect(neden(e).join()).not.toContain('girilmemiş');
    const y = kayitlar([U2('1', 80, -10), { id: '1-Y1', C: 60, dugum: 'Y1', dugumFirma: { a2: '2026-10-30' } }], { emirler: { orders: [emir('1')], opStatus: {} } })[0]!.agir;
    expect(neden(y).join()).not.toContain('girilmemiş');
  });
  it('alt düğümün fasondaki parçası op numarasıyla bulunur', () => {
    const e = kayitlar([U2('1', 80, -10), { id: '1-Y1', C: 60, dugum: 'Y1' }], {
      rotalar: { 55: { steps: [{ seq: 10, opNo: 110 }, { seq: 20, opNo: 120 }, { seq: 30, opNo: 130 }] } },
      emirler: { orders: [emir('1', 'ORN-1', { dugumler: [{ dugum: 'Y1', itemId: '55', adimlar: [{ kaynakOpNo: 120, durum: 'calisiyor' }] }] })], opStatus: {} },
    })[0]!.agir;
    expect(neden(e)).toContain('Parça fasonda, geliş günü girilmemiş');
  });
  it('bir adımın günü girilip öteki boşsa neden kalır; biten fason adımı ve dış kontrol sayılmaz', () => {
    const iki: Is = { id: '1', urun: 'U3', C: 80, termin: termin(80, -10) };
    expect(neden(tek(iki, {}, { fasonTermin: { '1.c1': '2026-10-20 08:00' } })).join()).toContain('Fasona gidecek, geliş günü girilmemiş');
    const c = calismaKur([gec]); expect(c.plan).not.toBeNull();
    const dis = kayitlar([gec], {}, { fasoncular: [{ id: 'F1', ad: 'ORNEK Kontrol', disKontrol: true }] })[0]!.agir;
    expect(neden(dis).join()).not.toContain('geliş günü');
  });
  it('gecikme fasondan değilse bekleme önce yazar ve düğme kalır', () => {
    // İç adım tezgâhta 122 saat sıra bekliyor, fason 48 saat. Gecikme 130: fason tek başına açıklamaz; 40: bekleme de tek başına açıklar.
    for (const gecikme of [130, 100, 40]) {
      const d = calismaKur([{ id: '1', C: 200, termin: termin(200, -gecikme) }]); const ops = (d.plan as unknown as { ops: Record<string, Record<string, unknown>> }).ops;
      Object.assign(ops['1.a2']!, { C: 68 }); Object.assign(ops['1.a3']!, { S: 190, why: { t: 'tezgah' } });
      const e = calismaninKayitlari(d)[0]!.agir;
      expect(neden(e)).toEqual(['En çok ORN-T1 sırasında bekliyor (Taşlama)', 'Fasona gidecek, geliş günü girilmemiş']);
      expect(emirEylemi(e)).toBe('kokpit');
    }
  });
  it('zamanında bitecek siparişte günsüz fason yalnız gidişi yaklaşınca yazar; nedensiz siparişte düğme yok', () => {
    expect(neden(tek(uzak))).toEqual(['Fasona gidecek, geliş günü girilmemiş']);
    const ileri = tek(uzak, {}, { terminAyar: { esik: 0 } });
    expect([neden(ileri), emirEylemi(ileri)]).toEqual([[], null]);
  });
  it('plana alınmamış ve planda yeri olmayanın düğmesi', () => {
    expect([emirEylemi(tek({ id: '1', havuz: true })), emirEylemi(tek({ id: '1', C: null }))]).toEqual(['emri-ac', 'kokpit']);
  });
});

describe('5312: rota bekleyen ve parçası kalmayan emir', () => {
  const ozet = (e: EmirKaydi) => ({ hal: e.hal, ton: e.ton, durum: e.durum, bitis: e.bitis !== null, neden: nedenYazisi(e), eylem: emirEylemi(e), planaAl: planaAlinir(e) });
  it('parçası kalmayan emir zamanında görünmez: kırmızı, bitiş günü yok, düğme emri açar; termini geçtiyse cümle onunla başlar', () => {
    const isaret = { 1: { parcaKalmadi: 'hepsi' as const } };
    const beklenen = { hal: 'yersiz', ton: 'hata', durum: 'Parça kalmadı', bitis: false, neden: 'Parçalar hurda ya da red oldu, sıradaki adıma parça kalmadı', eylem: 'emri-ac', planaAl: false };
    expect(ozet(tek(U2('1', 80, 90), { isaret }))).toEqual(beklenen);
    expect(ozet(tek({ id: '1', urun: 'U2', C: 80, termin: '2026-10-18 17:00' }, { isaret }))).toEqual({ ...beklenen, neden: `Termini geçti. ${beklenen.neden}` });
  });
  it('yalnız bir dalı kesilen emrin durumu ve bitiş günü kalır, nedeni öne yazılır', () => {
    const isaret = { 1: { parcaKalmadi: 'dal' as const } };
    expect(ozet(tek(U2('1', 80, 90), { isaret }))).toEqual({ hal: 'iyi', ton: 'tamam', durum: '3 gün erken', bitis: true, neden: 'Bir dalda parça kalmadı', eylem: null, planaAl: false });
    expect(nedenYazisi(tek({ id: '1', havuz: true }, { isaret }))).toBe('Bir dalda parça kalmadı. Plan bunu hesaba katmıyor');
  });
  it('C25: rota bekleyen emir nedenini yazar, "plana al" demez; siparişin öteki emri ve elle açılmış taslak bugünkü gibi', () => {
    const l = kayitlar([{ id: '1', havuz: true }, { id: '2', havuz: true, termin: '2026-10-18 17:00' }, { id: '3', havuz: true }], { bag: { 1: bag('7'), 2: bag('7'), 3: bag('8') }, isaret: { 1: { rotaBekliyor: true }, 2: { rotaBekliyor: true } } });
    const e = new Map(l.flatMap((x) => x.emirler).map((x) => [x.id, ozet(x)]));
    expect(e.get('1')).toMatchObject({ hal: 'disi', durum: 'Plana alınmamış', neden: 'Rota bekliyor: ürünün rotası yürürlüğe girince plana alınabilir', eylem: 'emri-ac', planaAl: false });
    expect(e.get('2')?.neden).toBe('Termini geçti. Rota bekliyor: ürünün rotası yürürlüğe girince plana alınabilir');
    expect(e.get('3')).toMatchObject({ neden: 'Plan bunu hesaba katmıyor', eylem: 'emri-ac', planaAl: true });
  });
  it('satırın durumu başka emirdense kesilen emir Dikkat sütununda sayılır, "planda yeri yok" denmez', () => {
    const l = kayitlar([U2('1', 80, -30), U2('2', 80, 90)], { bag: { 1: bag('7'), 2: bag('7') }, isaret: { 2: { parcaKalmadi: 'hepsi' } } });
    expect(l[0]!.agir.id).toBe('1');
    expect(dikkatYazisi(D, l[0]!)).toMatch(/^1\/2 iş emri geç, 1 iş emrinde parça kalmadı/);
    expect(dikkatYazisi(D, l[0]!)).not.toContain('planda yeri yok');
  });
});
