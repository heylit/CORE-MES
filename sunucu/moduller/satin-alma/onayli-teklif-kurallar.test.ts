import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TALEP_DURUMLARI, teklifSemasi, type TalepDurumu, type TalepYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { ILETILER } from './kurallar.ts';
import { masrafTasindiMi, ONAYLI_TEKLIF_ILETILERI as ILETI, onayliTeklifReddi, siparisBelgesiVarMi, siparisListesiReddi } from './onayli-teklif-kurallar.ts';

type Teklif = TalepYazimi['teklifler'][number];
type Fiyat = Teklif['fiyatlar'][number];
type Kalem = TalepYazimi['kalemler'][number];
type Karar = NonNullable<TalepYazimi['karar']>;
type Kayit = Parameters<typeof onayliTeklifReddi>[0];

const kalem = (id: string, ek: Partial<Kalem> = {}): Kalem => ({ id, katalogId: `kart-${id}`, ad: `ORN ${id}`, ozellik: 'Ø20', miktar: '10', birim: 'adet', kategori: '', ...ek });
const fiyat = (kalemId: string, ek: Partial<Fiyat> = {}): Fiyat => ({
  kalemId, birimFiyat: '10', iskontoYuzdesi: '5', terminGun: 7, enAzMiktar: '4', basamaklar: [{ esik: '50', birimFiyat: '9' }, { esik: '100', birimFiyat: '8' }],
  alternatif: { kalite: 'ORN-K', durum: null, yuzey: null, olcu: { d: 20 } }, alternatifSonucu: null, ...ek,
});
const teklif = (id: string, ek: Partial<Teklif> = {}): Teklif => ({
  id, firmaId: 1, tedarikciAdi: `ORN ${id}`, teklifTarihi: '2026-12-01', gecerlilik: '2026-12-31', paraBirimi: 'EUR', kur: '40', iskontoYuzdesi: '2', nakliye: '15',
  digerMasraf: '3', baskaMasraf: '0', teslimSekli: 'FCA', nakliyeDahil: false, terminGun: 10, vadeGun: 30, avansYuzdesi: '10', odemeYontemi: null, garantiAy: 12, teknikUygun: true,
  notlar: '', ilkToplam: '100', revizyon: 1, kaynak: 'teklif', fiyatlar: [fiyat('k1'), fiyat('k2')], ...ek,
});
const karar = (ek: Partial<Karar> = {}): Karar => ({
  mod: 'tek', teklifId: 'A', bolunme: [], gerekce: '', kararVerenKisiId: 1, kararTarihi: '2026-12-02', ogrenilenler: '', sabitKurlar: [], siparisler: [],
  kurKilidi: '2026-12-02T08:00:00Z', ...ek,
});
const ONAY = { sonuc: 'onay' as const, zaman: '2026-12-02T09:00:00Z' };
const kayit = (durum: TalepDurumu, ek: Partial<Kayit> = {}): Kayit => ({ durum, kalemler: [kalem('k1'), kalem('k2')], teklifler: [teklif('A'), teklif('B')], karar: karar(), onaylar: [ONAY], ...ek });
const teklifle = (k: Kayit, id: string, ek: Record<string, unknown>): Kayit => ({ ...k, teklifler: k.teklifler.map((q) => (q.id === id ? { ...q, ...ek } : q)) });
const fiyatla = (k: Kayit, id: string, ek: Record<string, unknown>): Kayit =>
  ({ ...k, teklifler: k.teklifler.map((q) => (q.id === id ? { ...q, fiyatlar: q.fiyatlar.map((f, i) => (i === 0 ? { ...f, ...ek } : f)) } : q)) });
const kalemle = (k: Kayit, ek: Partial<Kalem>): Kayit => ({ ...k, kalemler: k.kalemler.map((x, i) => (i === 0 ? { ...x, ...ek } : x)) });

const KILITLI = [['onayda', ILETI.onayli], ['siparis_verildi', ILETI.sipariste], ['teslim_alindi', ILETI.sipariste], ['iptal', ILETI.iptal]] as const;

// Kayıtla değişebilen ve sunucunun yazdığı alanlar. Koddaki listeden okunmaz: oraya yanlışlıkla eklenen alan burada düşer.
const SERBEST = new Set(['terminGun', 'teslimSekli', 'odemeYontemi', 'notlar', 'kaynak', 'ilkToplam', 'revizyon']);
const SATIRDA_SERBEST = new Set(['terminGun', 'teslimSekli', 'alternatifSonucu', 'talepDegisimi']);

// Değer alanın türünden türetilir: sözleşmeye eklenen alan burada yazılmadan denenir.
function baskasi(v: unknown): unknown {
  if (typeof v === 'boolean') return !v;
  if (typeof v === 'number') return v + 1;
  if (typeof v === 'string') return /^\d+(\.\d+)?$/.test(v) ? '77' : `${v}x`;
  if (Array.isArray(v)) return [];
  return v === null || v === undefined ? 'yeni' : null;
}

for (const [durum, ileti] of KILITLI) {
  test(`5270 ${durum}: teklifin ve fiyat satırının sözleşmedeki bütün alanları denenir; yalnız açık listedekiler değişir`, () => {
    const eski = kayit(durum);
    assert.equal(onayliTeklifReddi(eski, structuredClone(eski)), null, 'değişmeyen kayıt geçer');
    const alanlar = Object.keys(teklifSemasi.shape), satirAlanlari = Object.keys(teklifSemasi.shape.fiyatlar.element.shape);
    assert.ok(alanlar.length >= 22 && satirAlanlari.length >= 8);
    for (const alan of alanlar) {
      const yeni = teklifle(eski, 'A', { [alan]: baskasi(eski.teklifler[0]![alan as keyof Teklif]) });
      assert.equal(onayliTeklifReddi(eski, yeni), SERBEST.has(alan) ? null : ileti, `teklif.${alan}`);
    }
    for (const alan of satirAlanlari) {
      const yeni = fiyatla(eski, 'A', { [alan]: baskasi(eski.teklifler[0]!.fiyatlar[0]![alan as keyof Fiyat]) });
      assert.equal(onayliTeklifReddi(eski, yeni), SATIRDA_SERBEST.has(alan) ? null : ileti, `fiyat.${alan}`);
    }
    assert.equal(onayliTeklifReddi(eski, teklifle(eski, 'A', { sonradanEklenenAlan: '1' })), ileti, 'sözleşmeye eklenen yeni alan kilitlidir');
  });

  test(`5270 ${durum}: fiyat satırı eklenmez, silinmez, başka kaleme geçmez; teklif silinmez, iki kez gelmez`, () => {
    const eski = kayit(durum, { teklifler: [teklif('A', { fiyatlar: [fiyat('k1')] }), teklif('B')] });
    const [a, b] = eski.teklifler as [Teklif, Teklif];
    assert.equal(onayliTeklifReddi(eski, teklifle(eski, 'A', { fiyatlar: [fiyat('k1'), fiyat('k2')] })), ileti);
    assert.equal(onayliTeklifReddi(eski, teklifle(eski, 'A', { fiyatlar: [] })), ileti);
    assert.equal(onayliTeklifReddi(eski, teklifle(eski, 'A', { fiyatlar: [fiyat('k2')] })), ileti);
    assert.equal(onayliTeklifReddi(eski, { ...eski, teklifler: [b] }), ileti);
    assert.equal(onayliTeklifReddi(eski, { ...eski, teklifler: [a, { ...a, nakliye: '900' }, b] }), ileti);
  });

  test(`5270 ${durum}: kalemin kimliği, adı, özelliği, miktarı, birimi ve kartı değişmez; kalem eklenmez, silinmez`, () => {
    const eski = kayit(durum);
    for (const ek of [{ id: 'k9' }, { ad: 'ORN başka' }, { ozellik: 'Ø25' }, { miktar: '11' }, { miktar: null }, { birim: 'kg' }, { katalogId: 'kart-9' }, { katalogId: null }]) {
      assert.equal(onayliTeklifReddi(eski, kalemle(eski, ek)), ileti, JSON.stringify(ek));
    }
    assert.equal(onayliTeklifReddi(eski, { ...eski, kalemler: [...eski.kalemler, kalem('k3')] }), ileti);
    assert.equal(onayliTeklifReddi(eski, { ...eski, kalemler: eski.kalemler.slice(1) }), ileti);
    // Kartsız kalem karta sonradan bağlanır; iptaldeki talepte o da bekler.
    const kartsiz = kalemle(eski, { katalogId: null });
    assert.equal(onayliTeklifReddi(kartsiz, eski), durum === 'iptal' ? ileti : null);
  });

  test(`5270 ${durum}: aynı değer başka yazımla, başka sırayla ya da gönderilmeden gelince değişiklik sayılmaz`, () => {
    const eski = kayit(durum);
    const sifirli = teklifle(eski, 'A', { kur: '40.000000', iskontoYuzdesi: '2.00', nakliye: '15.00', digerMasraf: '3.0', avansYuzdesi: '10.0' });
    assert.equal(onayliTeklifReddi(eski, sifirli), null);
    assert.equal(onayliTeklifReddi(eski, fiyatla(eski, 'A', {
      birimFiyat: '10.0000', iskontoYuzdesi: '5.00', enAzMiktar: '4.000', basamaklar: [{ esik: '100.000', birimFiyat: '8.0000' }, { esik: '50.0', birimFiyat: '9.00' }],
    })), null);
    assert.equal(onayliTeklifReddi(eski, kalemle(eski, { miktar: '10.000', ad: ' ORN k1 ', birim: 'adet ' })), null);
    assert.equal(onayliTeklifReddi(eski, { ...eski, kalemler: [...eski.kalemler].reverse(), teklifler: [...eski.teklifler].reverse() }), null);
    // Kuru göndermeyen istemci: dövizde saklanan kur sürer, TL teklifte kur okunmaz.
    assert.equal(onayliTeklifReddi(eski, teklifle(eski, 'A', { kur: null })), null);
    const tl = teklifle(eski, 'A', { paraBirimi: 'TRY', kur: '1' });
    assert.equal(onayliTeklifReddi(tl, teklifle(tl, 'A', { kur: null })), null);
    // Kuru saklanmamış dövizli teklifte kur gelmeyince de değişmemiştir; kur yazılırsa değişmiştir.
    const kursuz = teklifle(eski, 'A', { kur: null });
    assert.equal(onayliTeklifReddi(kursuz, structuredClone(kursuz)), null);
    assert.equal(onayliTeklifReddi(kursuz, eski), ileti);
    // Boş gelen ile hiç gelmeyen isteğe bağlı alan aynıdır.
    const sade = fiyatla(eski, 'A', { iskontoYuzdesi: null, enAzMiktar: null, basamaklar: [], alternatif: null });
    const { iskontoYuzdesi: _i, enAzMiktar: _e, basamaklar: _b, alternatif: _a, alternatifSonucu: _s, ...eskiIstemci } = sade.teklifler[0]!.fiyatlar[0]!;
    assert.equal(onayliTeklifReddi(sade, teklifle(sade, 'A', { fiyatlar: [eskiIstemci, sade.teklifler[0]!.fiyatlar[1]!] })), null);
  });

  test(`5270 ${durum}: seçim ve bölünme değişmez; öğrenilenler yazılır`, () => {
    const eski = kayit(durum);
    assert.equal(onayliTeklifReddi(eski, { ...eski, karar: karar({ ogrenilenler: 'ORN not' }) }), null);
    assert.equal(onayliTeklifReddi(eski, { ...eski, karar: karar({ teklifId: 'B' }) }), ileti);
    assert.equal(onayliTeklifReddi(eski, { ...eski, karar: karar({ mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: 'k1', teklifId: 'A' }, { kalemId: 'k2', teklifId: 'B' }] }) }), ileti);
    assert.equal(onayliTeklifReddi(eski, { ...eski, karar: null }), ileti);
  });
}

test('5270: bölünmüş kararda seçilen iki teklif de kilitlidir; siparişteki teklif karar dışından gelse de kilitlidir', () => {
  const bolunmus = karar({ mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: 'k1', teklifId: 'A' }, { kalemId: 'k2', teklifId: 'B' }] });
  const eski = kayit('onayda', { karar: bolunmus, teklifler: [teklif('A'), teklif('B'), teklif('C')] });
  for (const id of ['A', 'B']) assert.equal(onayliTeklifReddi(eski, teklifle(eski, id, { nakliye: '900' })), ILETI.onayli, id);
  assert.equal(onayliTeklifReddi(eski, teklifle(eski, 'C', { nakliye: '900' })), null);
  const siparisli = kayit('siparis_verildi', { karar: karar({ siparisler: [{ teklifId: 'B' } as Karar['siparisler'][number]] }), teklifler: [teklif('A'), teklif('B'), teklif('C')] });
  assert.equal(onayliTeklifReddi(siparisli, teklifle(siparisli, 'B', { avansYuzdesi: '100' })), ILETI.sipariste);
  assert.equal(onayliTeklifReddi(siparisli, teklifle(siparisli, 'C', { avansYuzdesi: '100' })), null);
});

test('5270: seçilmeyen teklif onaylıda ve siparişte değişir, silinir, eklenir; iptalde hiçbiri', () => {
  for (const [durum] of KILITLI) {
    const eski = kayit(durum), beklenen = durum === 'iptal' ? ILETI.iptal : null;
    assert.equal(onayliTeklifReddi(eski, fiyatla(eski, 'B', { birimFiyat: '1' })), beklenen, durum);
    assert.equal(onayliTeklifReddi(eski, { ...eski, teklifler: [eski.teklifler[0]!] }), beklenen, durum);
    assert.equal(onayliTeklifReddi(eski, { ...eski, teklifler: [...eski.teklifler, teklif('C')] }), beklenen, durum);
  }
});

test('5270: kilit eski durumla ölçülür; onaylı karardan tek çıkış değerlendirmedir, iptale geçerken teklif değişmez', () => {
  const degisen = (eski: Kayit, durum: TalepDurumu) => onayliTeklifReddi(eski, { ...fiyatla(eski, 'A', { birimFiyat: '99' }), durum });
  const onayli = kayit('onayda');
  for (const durum of TALEP_DURUMLARI) {
    assert.equal(degisen(onayli, durum), ['onayda', 'siparis_verildi', 'teslim_alindi', 'iptal'].includes(durum) ? ILETI.onayli : null, `onayda -> ${durum}`);
    assert.equal(degisen(kayit('siparis_verildi'), durum), ILETI.sipariste, `siparis_verildi -> ${durum}`);
    assert.equal(degisen(kayit('iptal'), durum), ILETI.iptal, `iptal -> ${durum}`);
  }
  // "Yalnız böl": kalem kimlikleri ve miktarları aynı kayıtta değişir, talep değerlendirmeye döner.
  assert.equal(onayliTeklifReddi(onayli, { ...onayli, durum: 'degerlendirme', karar: null, kalemler: [kalem('k1', { miktar: '6' }), kalem('k1b', { miktar: '4' }), kalem('k2')] }), null);
  for (const durum of TALEP_DURUMLARI.filter((d) => !KILITLI.some(([k]) => k === d))) assert.equal(degisen(kayit(durum), durum), null, durum);
});

test('5270: onayı geçerli olmayan karar kilitli sayılmaz: onaysız, reddedilmiş, yeniden onaya gönderilmiş', () => {
  const fiyatli = (eski: Kayit) => onayliTeklifReddi(eski, fiyatla(eski, 'A', { birimFiyat: '99' }));
  assert.equal(fiyatli(kayit('onayda', { onaylar: [] })), null);
  assert.equal(fiyatli(kayit('onayda', { onaylar: [ONAY, { sonuc: 'ret', zaman: '2026-12-02T10:00:00Z' }] })), null);
  assert.equal(fiyatli(kayit('onayda', { karar: karar({ kurKilidi: '2026-12-02T11:00:00Z' }) })), null);
});

for (const [durum, ileti] of KILITLI) {
  test(`5259 ${durum}: masraf bir kutudan ötekine yalnız onaylı kararda ve toplamı aynı kalarak geçer`, () => {
    const eski = teklifle(kayit(durum), 'A', { digerMasraf: '170', baskaMasraf: null });
    const dene = (digerMasraf: string, baskaMasraf: string | null, k = eski) => onayliTeklifReddi(k, teklifle(k, 'A', { digerMasraf, baskaMasraf }));
    const gecer = durum === 'onayda' ? null : ileti;
    assert.deepEqual([dene('50', '120'), dene('0', '170.00'), dene('170.0', '0')], [gecer, gecer, gecer]);
    assert.deepEqual([dene('50', '121'), dene('50', '119.9999'), dene('170', '0.0001'), dene('169', null)], [ileti, ileti, ileti, ileti]);
    const ayrik = teklifle(eski, 'A', { digerMasraf: '50', baskaMasraf: '120' });
    assert.deepEqual([dene('50.0', '120.0', ayrik), dene('120', '50', ayrik)], [null, gecer]);
    // Taşınan masrafın yanında başka alan değişemez.
    assert.equal(onayliTeklifReddi(eski, teklifle(eski, 'A', { digerMasraf: '50', baskaMasraf: '120', nakliye: '16' })), ileti);
  });
}

test('5259: masrafın kime ödendiği değişince geçmişe yazılır; değişmeyende, seçilmeyen teklifte ve onay düşerken yazılmaz', () => {
  const eski = teklifle(kayit('onayda'), 'A', { digerMasraf: '170', baskaMasraf: null });
  const yeni = teklifle(eski, 'A', { digerMasraf: '50', baskaMasraf: '120' });
  assert.equal(masrafTasindiMi(eski, yeni), true);
  assert.equal(masrafTasindiMi(eski, eski), false);
  assert.equal(masrafTasindiMi(yeni, teklifle(yeni, 'A', { baskaMasraf: '120.00' })), false);
  assert.equal(masrafTasindiMi(eski, teklifle(eski, 'B', { baskaMasraf: '5' })), false);
  assert.equal(masrafTasindiMi(eski, { ...yeni, durum: 'degerlendirme' }), false);
  assert.equal(masrafTasindiMi({ ...eski, onaylar: [] }, yeni), false);
  assert.equal(masrafTasindiMi({ ...eski, durum: 'degerlendirme' }, yeni), false);
});

test('talep kaydında sipariş yalnız kararın teklifine yazılır; verilmiş sipariş yerinde kalır', () => {
  const siparisli = (durum: TalepDurumu, ids: string[], ek: Partial<Karar> = {}) => kayit(durum, { karar: karar({ ...ek, siparisler: ids.map((teklifId) => ({ teklifId })) as Karar['siparisler'] }) });
  const dene = (eski: Kayit, ids: string[], durum: TalepDurumu = 'siparis_verildi', ek: Partial<Karar> = {}) => siparisListesiReddi(eski, siparisli(durum, ids, ek));
  const bolunmus = { mod: 'bolunmus' as const, teklifId: null, bolunme: [{ kalemId: 'k1', teklifId: 'A' }, { kalemId: 'k2', teklifId: 'B' }] };
  const onayda = kayit('onayda');
  assert.deepEqual([dene(onayda, ['A']), dene(onayda, ['A', 'B']), dene(onayda, ['B'])], [null, ILETI.siparisKararin, ILETI.siparisKararin]);
  assert.equal(dene(siparisli('onayda', [], bolunmus), ['A', 'B'], 'siparis_verildi', bolunmus), null);
  for (const durum of ['siparis_verildi', 'teslim_alindi'] as const) {
    const eski = siparisli(durum, ['A']);
    assert.deepEqual([dene(eski, ['A'], durum), dene(eski, ['A', 'B'], durum), dene(eski, ['B'], durum)], [null, ILETI.siparisKararin, ILETI.siparisKararin], durum);
    // Sipariş penceresinin başka tedarikçiye açtığı sipariş sonraki kayıtta aynen geçer.
    assert.equal(dene(siparisli(durum, ['A', 'B']), ['A', 'B'], durum), null, durum);
  }
  // Düzenlemeye açılınca listede kalan sipariş değerlendirmede durur; yeni kararla siparişe geçerken kararın teklifi değilse sayılmaz.
  const acilan = siparisli('degerlendirme', ['B']);
  assert.deepEqual([dene(acilan, ['B'], 'degerlendirme'), dene(siparisli('onayda', ['B']), ['B']), dene(siparisli('onayda', ['B']), ['A'])], [null, ILETI.siparisKararin, null]);
  const iptal = siparisli('iptal', ['A']);
  assert.deepEqual([dene(iptal, ['A'], 'iptal'), dene(iptal, ['A']), dene(iptal, ['A', 'B'], 'iptal'), dene(kayit('iptal'), ['A'], 'iptal')], [null, null, ILETI.iptal, ILETI.iptal]);
});

test('sipariş yalnız siparişe geçerken yazılır; belgesi verilmiş siparişindir', () => {
  const siparisli = (durum: TalepDurumu, ids: string[]) => kayit(durum, { karar: karar({ siparisler: ids.map((teklifId) => ({ teklifId })) as Karar['siparisler'] }) });
  const HEPSI: readonly TalepDurumu[] = ['taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda', 'siparis_verildi', 'teslim_alindi', 'iptal'];
  const VERILMEMIS = HEPSI.filter((x) => x !== 'siparis_verildi' && x !== 'teslim_alindi');
  for (const eski of VERILMEMIS.filter((x) => x !== 'iptal')) for (const yeni of VERILMEMIS) {
    assert.equal(siparisListesiReddi(kayit(eski), siparisli(yeni, ['A'])), ILETILER.onaysizSiparis, `${eski} > ${yeni}`);
    // Listede önceden duran sipariş kaydı durdurmaz.
    assert.equal(siparisListesiReddi(siparisli(eski, ['A']), siparisli(yeni, ['A'])), null, `${eski} > ${yeni}`);
  }
  for (const yeni of VERILMEMIS) assert.equal(siparisListesiReddi(siparisli('siparis_verildi', ['A']), siparisli(yeni, ['A'])), null, yeni);
  assert.deepEqual(HEPSI.filter((x) => siparisBelgesiVarMi(x, null)), ['siparis_verildi', 'teslim_alindi', 'iptal']);
  assert.deepEqual(HEPSI.filter((x) => siparisBelgesiVarMi('iptal', x)), ['siparis_verildi', 'teslim_alindi']);
});
