import type { PlanCevabi, PlanGostergeleri, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CanliFarkiCevabi, GondermeOnizlemesiSonucu, TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { TESIS_SAAT_DILIMI, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';

// İş planlama gösteriminin örnek verisi: iki tezgâh, planda üç iş ve yeni gelen bir sipariş. Yerleştirmeyi ve canlıya almayı örnek sunucu yapar.
const KISI: Ornek['kisi'] = {
  id: 3, ad: 'Örnek Planlamacı', roller: ['planlama'],
  islemler: ['plan.planlama-oku', 'plan.oku', 'plan.yaz', 'plan.kilitle', 'plan.canliya-al', 'sayfa.plan', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const DEGERLENDIRME = '00000000-0000-4000-8000-000000000404';
const SAAT_MS = 3_600_000, GUN_SAAT = 24;
interface Is { job: string; m: string; S: number; C: number; act?: 1 }
const YENI = '404', ADET: Readonly<Record<string, number>> = { 401: 20, 402: 12, 403: 16, [YENI]: 10 };
const EMIRLER = Object.keys(ADET);
const TEZGAHLAR = [{ id: '1', kod: 'ORN-CNC-T1', ad: 'Örnek CNC Torna' }, { id: '2', kod: 'ORN-CNC-F1', ad: 'Örnek CNC Freze' }];
const SABIT: Readonly<Record<string, unknown>> = {
  '/plan/satin-alma-eki': { acikSiparisler: [], tedarikTerminleri: [], malzemeFiyatlari: null },
  '/plan/malzeme-kalani': { emirler: {}, stok: {} },
  '/adimli-emirler/hazirlik-ozeti': { emirler: [] },
  '/plan/motor-uyarilari': { uyarilar: [] },
  '/plan/planlama-calismasi/duzenleyen': { kisiId: null, kisi: null, zaman: null, surum: null },
  '/recete-rota/ben': { kisi: { id: KISI.id, ad: KISI.ad }, yazabilir: false },
  '/recete-rota/kayitlar': { kayitlar: [] },
  '/satin-alma-menu-sayaclari': { 'dis-operasyonlar': null, talepler: null, onaylar: null, malzemeler: null, tedarikciler: null, raporlar: null, ayarlar: null },
  '/profil/mini-pano': { kapali: [], acilistaOner: false, surum: 0 },
  '/bildirimler/ortada': { satirlar: [] },
  '/stok/sepet': { satirlar: [] },
  '/stok/teslim-kutusu/sayac': { gelen: 0 },
};

const planlama: OrnekKur = (bolum) => {
  const simdi = new Date();
  const bugun = tesisGunu(simdi);
  // Planın ekseni bugünün 00:00'ından saattir.
  const s0 = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TESIS_SAAT_DILIMI, hour: '2-digit', hour12: false }).format(simdi)) % GUN_SAAT;
  const gunBasi = Date.parse(`${bugun}T00:00:00+03:00`);
  const gun = (n: number): string => tesisGunu(new Date(simdi.getTime() + n * GUN_SAAT * SAAT_MS));
  const ILK: Record<string, Is> = {
    '401.a1': { job: '401', m: '1', S: s0 - 2, C: s0 + 8, act: 1 }, '401.a2': { job: '401', m: '2', S: s0 + 8, C: s0 + 14 },
    '402.a1': { job: '402', m: '1', S: s0 + 8, C: s0 + 16 }, '402.a2': { job: '402', m: '2', S: s0 + 16, C: s0 + 22 },
    '403.a1': { job: '403', m: '1', S: s0 + 16, C: s0 + 24 }, '403.a2': { job: '403', m: '2', S: s0 + 24, C: s0 + 32 },
  };
  const YERLESEN: Record<string, Is> = { ...ILK, [`${YENI}.a1`]: { job: YENI, m: '1', S: s0 + 24, C: s0 + 30 }, [`${YENI}.a2`]: { job: YENI, m: '2', S: s0 + 32, C: s0 + 37 } };
  // Taslaktaki plan ve canlıdaki plan. İkinci bölüm, birincinin bıraktığı taslakla açılır.
  let ops = bolum === 0 ? ILK : YERLESEN, canli = ILK;
  let planSurumu = 7, calismaSurumu = 1, taslakSurumu = bolum;
  const satir = (komut: NonNullable<TaslakCevabi['taslak']>['satirlar'][number]['komut'], ne: string) => ({ komut, ne, t: simdi.getTime(), hata: null });
  let satirlar: NonNullable<TaslakCevabi['taslak']>['satirlar'] = bolum === 0 ? [] : [satir({ tur: 'yeniden-planla', isler: [YENI] }, 'UE-ORN-404 plana alındı'), satir({ tur: 'diz', isler: [YENI] }, 'Plan yeniden dizildi')];
  let canliyaAlinma = new Date(simdi.getTime() - GUN_SAAT * SAAT_MS).toISOString();
  const an = (saat: number): string => new Date(gunBasi + saat * SAAT_MS).toISOString();
  // Yazılan komut, plan yeniden dizilene dek bekleyen değişikliktir: Kokpit dizmeyi bundan ister.
  let bekler = false;
  const calisma = (o: Record<string, Is>) => ({
    surum: 2, dataVer: 3, ...(bekler ? { bekleyen: [{ id: 'b1', ne: 'UE-ORN-404 plana alındı', ayrinti: '', kim: KISI.ad, t: simdi.getTime(), isler: [YENI], geri: null }] } : {}), w: { dondurma: 4 }, kapali: [], kisitSurum: 2, locks: {}, down: [], ekMesai: [],
    D: {
      meta: { baslangic: bugun },
      siparisler: EMIRLER.map((id, i) => ({ id, urun: `U${String(i % 2)}`, adet: ADET[id], termin: `${gun(3 + i)} 17:00` })),
      urunler: ['ORN mil', 'ORN flanş'].map((ad, i) => ({ id: `U${String(i)}`, ad, rota: [
        { k: 'a1', ad: 'Tornalama', tezgahlar: [{ id: '1', ayar: 30, cevrim: 25 }] }, { k: 'a2', ad: 'Frezeleme', tezgahlar: [{ id: '2', ayar: 30, cevrim: 20 }], bag: [['a1', 'b']] },
      ] })),
      tezgahlar: TEZGAHLAR,
      vardiyalar: [{ id: '1', bas: '00:00', bit: '23:59', molalar: [] }],
      calismaGunleri: Object.fromEntries(['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'].map((g) => [g, ['1']])),
    },
    plan: plan(o),
  });
  const plan = (o: Record<string, Is>) => ({
    dataVer: 3, ops: o, warn: [], ozet: { wT: 0, T: 0, late: 0 },
    J: Object.fromEntries([...new Set(Object.values(o).map((x) => x.job))].map((j) => [j, { C: Math.max(...Object.values(o).filter((x) => x.job === j).map((x) => x.C)), T: 0 }])),
  });
  const taslagim = (): TaslakCevabi => ({ taslak: satirlar.length === 0 ? null : { surum: taslakSurumu, tabanSurum: calismaSurumu, satirlar }, calisma: calisma(ops), surum: calismaSurumu });
  const gosterge = (): PlanGostergeleri => ({
    emirSayisi: EMIRLER.length, isEmriSayisi: EMIRLER.length * 2, yerlesen: Object.keys(canli).length, geciken: 0, zamanindaYuzde: 100, ortAtolyeGun: 1,
    darbogaz: null, enDoluKaynak: null, personelGun: null, maliyetTl: null,
  });
  const canliPlan = (): PlanCevabi => ({
    surum: planSurumu, simdi: simdi.toISOString(), ayar: { kural: 'edd', yon: 'ileri', tamponGun: 0, dondurmaGun: 0, personelKisiti: false, taslakEmirler: false }, taslak: null, taslakAcildi: false, gunler: [bugun], yerlesimler: [], yerlesmemis: [], emirler: [],
    kaynaklar: TEZGAHLAR.map(({ id, kod, ad }) => ({ tur: 'makine' as const, id: Number(id), kod, ad, aktif: true, istasyon: null })),
    istasyonYuku: [], personelYuku: [], gostergeler: gosterge(), uyarilar: [],
  });
  const alinan = (surum: number, acilma: string): SenaryolarCevabi['senaryolar'][number] => ({
    id: surum, ad: `Sürüm ${String(surum)}`, aciklama: null, durum: 'canliya_alindi', acan: KISI.ad, benim: true, acilma, surum: 1, tabanPlanSurumu: surum - 1, canliDegisti: false,
    gostergeler: gosterge(), degisiklikler: [], etki: null, bekleyenler: [], onay: null, yapabilir: { onayaGonder: false, onaydanCek: false, geriGonder: false, canliyaAl: false },
  });
  // Canlıya alınanlar, en yenisi üstte.
  let alinanlar = [alinan(planSurumu, canliyaAlinma)];
  const senaryolar = (): SenaryolarCevabi => ({ canli: gosterge(), canliSurum: planSurumu, senaryolar: alinanlar });
  const canliFarki = (): CanliFarkiCevabi => {
    const isler = Object.keys(ops).filter((k) => canli[k] === undefined).map((k) => {
      const x = ops[k]!;
      return { k, anahtar: `UE-ORN-${x.job}|${k.endsWith('a1') ? '10' : '20'}`, tur: 'yeni' as const, eski: null, yeni: { kaynak: { tur: 'makine' as const, id: Number(x.m) }, baslangic: an(x.S) } };
    });
    return {
      planSurumu, ayni: isler.length === 0, yayinda: isler.length === 0, guncel: true, tasinan: 0, tezgah: 0, sira: 0, yeni: isler.length, eksik: 0, isler, yazilamaz: [],
      gonderme: { calismaSurumu, taslakSurumu: satirlar.length === 0 ? null : taslakSurumu, komut: satirlar.length, bozuk: [], secim: false },
    };
  };
  const kaynak = () => ({
    items: [], units: [], opdefs: [], wcs: [], stations: [], machines: [], people: [], routes: {}, routeRevs: [], fasonFirms: [],
    cal: { shifts: [{ id: '1', name: 'Örnek Gündüz', start: '08:00', end: '16:00', breaks: [], netDakika: 480 }], holidays: [] },
    emirler: {
      orders: EMIRLER.map((id) => ({
        id, kayitNo: Number(id), no: `UE-ORN-${id}`, itemId: '1', qty: ADET[id], start: null, due: null, priority: 3, note: null, rev: null,
        parcaRev: null, parcaRevId: null, status: 'serbest', created: 0, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 1,
      })),
      opStatus: {}, opProg: {}, opYer: {},
    },
    adimAdetleri: {}, maliyet: { yazabilir: false, malzeme: {}, istasyon: {}, kisi: {} }, statuses: [], moves: [], malzemeKesildi: false,
    calisanAdimlar: [], settings: { rule: 'oncelik', dir: 'ileri', buffer: 2, freezeDays: 2, peopleLimit: false, planDrafts: false },
    planCanli: { planSurumu: 1, sonCanliyaAlma: null, kuyruklar: [], planlanacak: [], adetler: {}, yersizBolmeler: [] },
    siparisBaglari: Object.fromEntries(EMIRLER.map((id) => [id, { siparis: `9${id}`, no: `ORN-SP-${id}`, musteri: 'ORN Müşteri', kalem: 1 }])),
  });
  function oku(yol: string): unknown {
    switch (yol) {
      case '/plan': return canliPlan();
      case '/plan/surum': return { planSurumu, sonCanliyaAlma: { zaman: canliyaAlinma, kisi: KISI.ad } };
      case '/plan/senaryolar': return senaryolar();
      case '/plan/planlama-calismasi': return { calisma: calisma(canli), surum: calismaSurumu };
      case '/plan/planlama-calismasi/canli-farki': return canliFarki();
      case '/plan/planlama-kaynagi': return kaynak();
      case '/plan/taslagim': return taslagim();
      case `/plan/planlama-degerlendirmesi/${DEGERLENDIRME}`: return {
        durum: 'bitti', cevap: { calismaSurumu, dataVer: 3, baslangic: bugun, simdi: s0, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: plan(YERLESEN) } },
      };
      default: return SABIT[yol];
    }
  }

  function yaz(yol: string, govde: unknown): unknown {
    switch (yol) {
      case '/plan/taslagim/komut':
        taslakSurumu += 1; bekler = true;
        satirlar = [...satirlar, satir((govde as { komut: typeof satirlar[number]['komut'] }).komut, 'UE-ORN-404 plana alındı')];
        return taslagim();
      case '/plan/taslagim/degerlendirme': return { is: DEGERLENDIRME, sureSn: 1 };
      case '/plan/taslagim/diz':
        taslakSurumu += 1; ops = YERLESEN; bekler = false;
        satirlar = [...satirlar, satir({ tur: 'diz', isler: [YENI] }, 'Plan yeniden dizildi')];
        return taslagim();
      case '/plan/planlama-calismasi/gonderme-onizlemesi':
        return { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [], planEskidi: null } satisfies GondermeOnizlemesiSonucu;
      case '/plan/planlama-calismasi/canliya-al': {
        const oncekiSurum = calismaSurumu, yazilan = Object.keys(ops).length, uygulanan = satirlar.length;
        canli = ops; satirlar = []; calismaSurumu += 1; planSurumu += 1; canliyaAlinma = simdi.toISOString();
        alinanlar = [alinan(planSurumu, canliyaAlinma), ...alinanlar];
        return { taslak: { id: planSurumu, surum: 1 }, yazilan, atlanan: 0, yazilamaz: [], senaryolar: senaryolar(), uygulama: { uygulanan, dusen: 0, oncekiSurum, calismaSurumu } };
      }
      default: return undefined;
    }
  }

  return {
    kisi: KISI,
    depo: { 'tc-pym-bilgi-takvim-uzar': '1' },
    cevapla: ({ yontem, yol, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol) : yaz(yol, govde)),
  };
};

export const ornekler: Readonly<Record<string, OrnekKur>> = { planlama };
