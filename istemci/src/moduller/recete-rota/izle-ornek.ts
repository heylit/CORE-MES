import type { MotorAyarlariCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { oncullerCikar } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import type { KaydetGovdesi, RevizyonAyrintisi, UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';

// Rota gösterimlerinin örnek verisi: rotası yürürlükte bir mil, rotası olmayan iki ürün. Taslağı ve kaydı örnek sunucu tutar.
type Revizyon = NonNullable<DurumCevabi['routeRevs']>[number];
type RotaAdimi = Revizyon['data']['steps'][number];
type Operasyon = NonNullable<DurumCevabi['opdefs']>[number];
type Kart = NonNullable<DurumCevabi['items']>[number];

const PLANLAMACI: Ornek['kisi'] = {
  id: 3, ad: 'Örnek Planlamacı', roller: ['planlama_proje'],
  islemler: ['recete-rota.oku', 'recete-rota.yaz', 'rota.revizyon-yaz', 'rota.taslak-ac', 'rota.onaya-gonder', 'sayfa.recete-rota', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const ONAYLAYAN: Ornek['kisi'] = {
  ...PLANLAMACI, id: 2, ad: 'Örnek Müdür', roller: ['uretim_muduru'], islemler: ['recete-rota.oku', 'rota.onayla', 'uretim-emirleri.emir-ac', 'sayfa.recete-rota', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};

const [MIL, KISA_MIL, KAMALI_MIL, CUBUK] = ['11', '12', '13', '21'] as const;
const [TORNA, FREZE, KONTROL] = ['1', '2', '3'] as const;
const kart = (id: string, code: string, name: string, type: 'mamul' | 'ham', unit: string): Kart => ({
  id, kayitNo: Number(id), code, name, type, unit, cost: null, stock: null, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true,
});
const KARTLAR = [
  kart(MIL, 'MM-ORN-00011', 'ORN mil', 'mamul', 'adet'), kart(KISA_MIL, 'MM-ORN-00012', 'ORN kısa kamalı mil', 'mamul', 'adet'), kart(KAMALI_MIL, 'MM-ORN-00013', 'ORN kamalı mil', 'mamul', 'adet'),
  kart(CUBUK, 'HM-ORN-00021', 'ORN çubuk Ø50×3000 mm', 'ham', 'kg'),
];
const op = (id: string, code: string, name: string, group: string, groupName: string, stationId: string | null): Operasyon => ({ id, code, abbr: null, name, group, groupName, stationId, setup: null, cycle: null, aktif: true });
// Çapak almanın istasyonu bilerek boştur: seçilmesi gösterilir.
const OPERASYONLAR = [
  op('1', 'TRN', 'Torna (CNC)', 'TLS', 'Talaşlı imalat', TORNA), op('2', 'FRZ', 'Freze (CNC)', 'TLS', 'Talaşlı imalat', FREZE), op('3', 'ISI', 'Isıl işlem (genel)', 'ISL', 'Isıl işlem', null),
  op('4', 'CPK', 'Çapak alma', 'YZY', 'Yüzey işlemi', null), op('5', 'BM', 'Boyutsal muayene', 'KAL', 'Kalite kontrol', KONTROL), op('6', 'LMK', 'Lazer markalama', 'MRK', 'Markalama', KONTROL),
];
const istasyon = (id: string, code: string, name: string) => ({ id, code, name, wcId: '1', eff: 100, opPer: 1, count: 1, cost: null, aktif: true });

const BOS_ADIM: Omit<RotaAdimi, 'id' | 'seq' | 'opNo' | 'opId' | 'name'> = {
  stationId: null, machineId: null, kisiId: null, fasonId: null, fason: false, terminGun: null, setup: null, proc: null, chg: null, cycle: null, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null,
  resetup: true, hazirlik: null, ayarli: false, ayarDk: null, ilkParca: 'yok', kontrolTuru: 'gkk', muayeneSuresiSaat: null, kontrolDisi: false, fasonTuru: null, donusKontrolu: null, kontrolBeklemeGun: null,
  beklemeDk: null, dal: null, birlesen: [], adetCarpani: null, cevrimdeParca: 1, onculler: null, ciktiId: null, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
};
const adim = (urun: string, i: number, opId: string, ek: Partial<RotaAdimi>): RotaAdimi => ({
  ...BOS_ADIM, id: `${urun}-o${String((i + 1) * 10)}`, seq: (i + 1) * 10, opNo: (i + 1) * 10, opId, name: OPERASYONLAR.find((o) => o.id === opId)?.name ?? '', ...ek,
});
const sureli = (stationId: string | null, setup: number, proc: number): Partial<RotaAdimi> => ({ stationId, setup, hazirlik: setup, proc, cycle: proc });
const fason: Partial<RotaAdimi> = { fason: true, fasonTuru: 'uretim', terminGun: 5 };
const cubuk: Partial<RotaAdimi> = { ins: [{ itemId: CUBUK, qty: 3.3, scrap: 0 }] };
const milAdimlari = (urun: string): RotaAdimi[] => [
  adim(urun, 0, '1', { ...sureli(TORNA, 30, 6), ...cubuk }), adim(urun, 1, '2', sureli(FREZE, 20, 4)), adim(urun, 2, '3', fason), adim(urun, 3, '5', sureli(KONTROL, 10, 2)),
];
const kamaliAdimlari = (urun: string): RotaAdimi[] => [
  adim(urun, 0, '1', { ...sureli(TORNA, 30, 6), ...cubuk }), adim(urun, 1, '3', fason), adim(urun, 2, '4', sureli(null, 5, 2)), adim(urun, 3, '5', sureli(KONTROL, 10, 2)),
];

// Kaydedilen gövde ekranın okuduğu biçime: OP numarası sıradan, öncüller dal kuralından gelir (asıl sunucudaki gibi).
const DEVIR = { bekleyen: 'bagimli', akisli: 'ortulu', bagimsiz: 'bagimsiz' } as const;
function adimlariOku(urun: string, g: KaydetGovdesi['adimlar']): RotaAdimi[] {
  const onculler = oncullerCikar(g.map((a, i) => ({ opNo: (i + 1) * 10, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, dal: a.dal ?? null, birlesen: a.birlesen ?? [] })));
  return g.map((a, i) => adim(urun, i, String(a.operasyonTipiId), {
    name: a.ad,
    stationId: a.kaynak?.tur === 'istasyon' ? String(a.kaynak.id) : null,
    fason: a.kaynak?.tur === 'fason', fasonId: a.kaynak?.tur === 'fason' && a.kaynak.id !== null ? String(a.kaynak.id) : null, fasonTuru: a.fasonTuru ?? null, terminGun: a.terminGun ?? null,
    setup: a.ayarSuresiDk, hazirlik: a.ayarSuresiDk, proc: a.islemSuresiDk ?? null, cycle: a.islemSuresiDk ?? null, dep: DEVIR[a.bagimlilik],
    dal: a.dal ?? null, birlesen: a.birlesen ?? [], onculler: onculler[i]?.map((o) => ({ seq: o.opNo, tur: o.tur })) ?? null,
    ins: a.bilesenler.map((b) => ({ itemId: String(b.malzemeId), qty: b.miktar, scrap: b.fireYuzde })),
  }));
}

const MOTOR: MotorAyarlariCevabi = {
  guncel: { surumId: null, degerler: { amac: 'sirali', eksikStok: 'varsay', kural: 'atcs', ogrenme: 'kapali', acilPay: 0.05, bolmeKip: 'otomatik', bolmeMaks: 3, fasonGun: 7 }, yazan: null, zaman: null },
  taslak: null,
};
const SABIT: Readonly<Record<string, unknown>> = {
  '/rota/sablonlar': { sablonlar: [] },
  '/rota/talimat-sablonlari': { sablonlar: [] },
  '/rota/sartnameler': { kategoriler: [], standartlar: [], sartnameler: [] },
  '/rota/olcu-aleti-turleri': { turler: [] },
  '/recete-rota/kayitlar': { kayitlar: [] },
  '/is-merkezleri': { isMerkezleri: [] },
  '/istasyonlar': { istasyonlar: [] },
  '/makineler': { makineler: [] },
  '/makine-durumlari': { durumlar: [] },
  '/vardiya-takvimi': { vardiyalar: [], matris: [], gunler: [], isMerkezleri: [], kisiVardiyalari: [], kadro: [], bugun: '2026-01-01', vardiyaGunleri: [], departmanVardiyalari: [], varsayilanVardiyaId: null },
  '/plan/motor-yerlesimi': { hesaplanma: '2026-01-01T08:00:00.000Z', ayar: { kural: 'oncelik', yon: 'ileri', tamponGun: 0 }, yerlesimler: [], yerlesmeyen: [], ekranYerlesimi: {}, uyarilar: [], emirler: [] },
  '/plan/motor-ayarlari': MOTOR,
  '/plan/satin-alma-eki': { acikSiparisler: [], tedarikTerminleri: [], malzemeFiyatlari: null },
  '/plan/planlama-kapasitesi': { baslangic: '2026-01-01', isMerkezleri: [], istasyonlar: [], kisiler: [] },
  '/bildirimler/ortada': { satirlar: [] },
};

// acik: kişinin en son açtığı ürün.
const rota = (kisi: Ornek['kisi'], revizyonlar: Revizyon[], acik: string): Ornek => {
  const urunAdi = (id: string) => KARTLAR.find((k) => k.id === id) ?? KARTLAR[0]!;
  const bul = (id: string | undefined) => revizyonlar.find((r) => r.id === id);
  const urunOzeti = (id: string) => ({ id: Number(id), stokKodu: urunAdi(id).code, ad: urunAdi(id).name, tur: 'mamul' as const, stokBirimi: 'adet', onayDurumu: 'aktif' as const });

  const kaynak = () => ({
    items: KARTLAR, units: [{ kod: 'adet', aktif: true }, { kod: 'kg', aktif: true }], opdefs: OPERASYONLAR,
    wcs: [{ id: '1', code: 'ORN-IM', name: 'ORN atölye', week: null, aktif: true }],
    stations: [istasyon(TORNA, 'ORN-T1', 'ORN CNC torna'), istasyon(FREZE, 'ORN-F1', 'ORN CNC freze'), istasyon(KONTROL, 'ORN-K1', 'ORN kontrol masası')],
    machines: [], people: [], routes: Object.fromEntries(revizyonlar.filter((r) => r.status === 'yururlukte').map((r) => [r.itemId, r.data])), routeRevs: revizyonlar,
    fasonFirms: [{ id: '91', code: 'ORN-91', name: 'ORN ısıl işlem' }], cal: { shifts: [], holidays: [] }, emirler: { orders: [], opStatus: {}, opProg: {}, opYer: {} }, adimAdetleri: {}, maliyet: null,
    statuses: [], moves: [], malzemeKesildi: false, calisanAdimlar: [], settings: { rule: 'oncelik', dir: 'ileri', buffer: 2, freezeDays: 2, peopleLimit: false, planDrafts: false },
    planCanli: { planSurumu: 1, sonCanliyaAlma: { zaman: '2026-01-01T08:00:00.000Z', kisi: ONAYLAYAN.ad }, kuyruklar: [], planlanacak: [], adetler: {}, yersizBolmeler: [] },
  });
  const urunCevabi = (id: string): UrunRevizyonlariCevabi => ({
    urun: urunOzeti(id), revizyonlar: [], rotalar: [], taslakAcilabilir: true, kartOperasyonlari: null,
  });
  const ayrinti = (r: Revizyon): RevizyonAyrintisi => ({
    urun: urunOzeti(r.itemId),
    revizyon: {
      id: Number(r.id), rotaId: Number(r.id), harf: r.no, durum: r.status === 'onay' ? 'onay_bekliyor' : r.status, surum: r.surum, aciklama: null, acilma: new Date(r.created).toISOString(), onaylama: null, yururlugeAlma: null,
      kaynak: null, acan: { id: PLANLAMACI.id, ad: PLANLAMACI.ad }, gonderen: null, gonderme: null, onaylayan: null, dortGozsuzOnay: false, yururlugeAlan: null, iptalEden: null, iptalEtme: null, duzenleyenler: [], geriGondermeNedeni: null,
    },
    adimlar: [], miktar: '1', ozet: { toplamTeorikSureDk: null, enUzunAdimOpNo: null, adimSayisi: r.data.steps.length, fasonTerminGunu: null }, komutlar: ['kaydet', 'onaya-gonder'],
  });

  function oku(yol: string): unknown {
    if (yol === '/plan/planlama-kaynagi') return kaynak();
    if (yol === '/plan/surum') return { planSurumu: 1, sonCanliyaAlma: { zaman: '2026-01-01T08:00:00.000Z', kisi: ONAYLAYAN.ad } };
    const [, urun, urunEki = ''] = /^\/rota\/urunler\/(\d+)(\/.*)?$/.exec(yol) ?? [];
    if (urun !== undefined && urunEki === '') return urunCevabi(urun);
    if (urunEki === '/ham-onerisi') return { model: null, payMm: null, kesmeMm: null, oneriler: [], neden: 'model-yok' };
    if (urunEki === '/talimat-ozeti') return { adimlar: [] };
    if (urunEki.startsWith('/talimatlar/')) return { surumler: [], taslak: null };
    if (yol.startsWith('/kalite-merkezi/ilk-parca/')) return { operasyonlar: [] };
    const [, rev, revEki = ''] = /^\/rota\/revizyonlar\/(\d+)(\/.*)?$/.exec(yol) ?? [];
    const r = bul(rev);
    if (r !== undefined) return revEki === '/sartnameler' ? { adimlar: [] } : ayrinti(r);
    return SABIT[yol];
  }

  function komut(yol: string, govde: unknown): unknown {
    const urun = /^\/rota\/urunler\/(\d+)\/taslak-ac$/.exec(yol)?.[1];
    if (urun !== undefined) {
      const r = revizyon(String(100 + revizyonlar.length), urun, 'taslak', []);
      revizyonlar.push(r);
      return { id: Number(r.id), durum: 'taslak', surum: r.surum };
    }
    const [, id, is] = /^\/rota\/revizyonlar\/(\d+)\/(kaydet|onaya-gonder|onayla)$/.exec(yol) ?? [];
    const r = bul(id);
    if (r === undefined) return undefined;
    r.surum += 1;
    if (is === 'kaydet') r.data = { base: null, steps: adimlariOku(r.itemId, (govde as KaydetGovdesi).adimlar) };
    else if (is === 'onaya-gonder') r.status = 'onay';
    else { r.status = 'yururlukte'; r.approvedAt = Date.now(); }
    return { id: Number(r.id), durum: r.status === 'onay' ? 'onay_bekliyor' : r.status, surum: r.surum };
  }

  return { kisi, depo: { 'tc-rr1-kok': acik }, cevapla: ({ yontem, yol, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol) : komut(yol, govde)) };
};

const revizyon = (id: string, itemId: string, status: Revizyon['status'], steps: RotaAdimi[]): Revizyon => ({
  id, itemId, no: 'A', status, surum: 1, note: '', created: Date.now(), approvedAt: status === 'yururlukte' ? Date.now() : null, geriGondermeNedeni: null, rotaId: id, rotaStandart: true, data: { base: null, steps },
});
const kamali = () => revizyon('100', KAMALI_MIL, 'yururlukte', kamaliAdimlari(KAMALI_MIL));
const milTaslagi = () => revizyon('101', MIL, 'taslak', milAdimlari(MIL).map((a) => ({ ...a, ins: [] })));
const mil = () => revizyon('101', MIL, 'onay', milAdimlari(MIL));
const kisaMil = () => {
  const adimlar = kamaliAdimlari(KISA_MIL);
  return revizyon('102', KISA_MIL, 'taslak', adimlar.map((a) => (a.opId === '4' ? { ...a, stationId: KONTROL } : a)));
};

export const ornekler: Readonly<Record<string, OrnekKur>> = {
  'rota-olusturma': (bolum) => rota(PLANLAMACI, [kamali(), ...(bolum === 1 ? [milTaslagi()] : bolum > 1 ? [mil()] : []), ...(bolum > 2 ? [kisaMil()] : [])], [KAMALI_MIL, MIL, MIL, KISA_MIL][bolum] ?? KAMALI_MIL),
  'rota-onaylama': () => rota(ONAYLAYAN, [kamali(), mil()], KAMALI_MIL),
};
