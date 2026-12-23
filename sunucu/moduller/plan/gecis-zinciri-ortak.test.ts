import assert from 'node:assert/strict';
import { after, before, mock } from 'node:test';
import type { CanliyaAlOnizlemesiCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaTaslagiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { kablola } from '../../kablolama.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { PLANLAMA_ANAHTARI, planMotoruCozucusu, sunucuPlanCozucusu } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// Sahte saatle Kokpit planı kurup canlıya yazan testlerin ortamı (4821, 4840, 4857). Saatler sabittir: motor yerleri çeyrek saatlik dilime göre
// verir. Veriler uydurmadır.
export const DK = 60_000;
export type Op = { m: string; S: number; C: number; job?: string };
export type Plan = Record<string, unknown> & { ops: Record<string, Op> };
export function ortam() {
  before(() => { kablola(); });
  const { c, vt, istek, tamam, yeniAdim, isEmirleriAc, planOku, tamGunMerkezi, durum } = planTestOrtami();
  type Calisma = Record<string, unknown> & { dataVer: number; plan: Plan | null };
  const calismaOku = async () => { const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi'); return { calisma: r.calisma as unknown as Calisma, surum: r.surum }; };
  const kaydet = async (deger: Calisma, beklenenSurum: number | null) =>
    (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
  const degerlendir = async (ek: Record<string, unknown>, istekGovdesi: unknown): Promise<Plan> => {
    const ilk = await calismaOku();
    const surum = await kaydet({ ...ilk.calisma, ...ek }, ilk.surum);
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: istekGovdesi });
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') return (d.cevap.sonuc as unknown as { plan: Plan }).plan;
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('sonuç gelmedi');
  };
  const planKur = (ek: Record<string, unknown> = {}) => degerlendir(ek, { tur: 'plan-kur' });
  // Kokpit'te elle bölme: kayıt, "yeniden planla" ve çözülen plan.
  const bol = (elleBol: Record<string, { adet: number; m: string }[]>) => degerlendir({
    elleBol, bekleyen: [{ id: 'ORN-b', ne: 'Yeniden planlama istendi', ayrinti: '', kim: '', t: 1, isler: ['*'], geri: [], kilitsiz: true }],
  }, { tur: 'plan-uygula', isler: ['*'] });
  const planiKaydet = async (plan: Plan, ek: Record<string, unknown> = {}) => {
    const { calisma, surum } = await calismaOku();
    const dataVer = calisma.dataVer + 1;
    return kaydet({ ...calisma, ...ek, dataVer, plan: { ...plan, dataVer, kaynak: 'sifir' } }, surum);
  };
  // Emir: tezgâh, kişi, tezgâh, kişi... (gecis + 1 adım; kisili verilirse kişi adımları onlardır). İlk tezgâhta başka emrin uzun işi sahada sürer. Emirler aynı kaynakları paylaşır.
  const kur = async (kod: string, gecis: number, { emir = 1, ters = false, kisili = (n) => n % 2 === 1, bag = () => ({}), ikinciIstasyon = false }: { emir?: number; ters?: boolean; kisili?: (n: number) => boolean; ikinciIstasyon?: boolean; bag?: (n: number) => Parameters<typeof yeniAdim>[0] } = {}) => {
    const { operatorId, ortam: vtOrtami } = durum();
    const sahip = vtOrtami!.sahip;
    const merkez = await tamGunMerkezi(`RT-${kod}`, `Deneme ${kod} merkezi`);
    const ist = async (k: string) => (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `RT-${kod}${k}`, ad: `Deneme ${kod}${k}`, isMerkeziId: merkez })).id;
    const makine = async (k: string, istasyonId: number) => (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `RT-${kod}-${k}`, ad: `Deneme ${kod} ${k}`, istasyonId })).id;
    // ikinciIstasyon: kişi adımları sırayla iki insanlı istasyondadır; ikisinde de aynı kişi yetkindir.
    const insanli = [await ist('K'), ...(ikinciIstasyon ? [await ist('L')] : [])];
    for (const i of insanli) {
      await sahip.sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [i]);
      await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, i]);
    }
    await sahip.sorgu(`INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT $1, (SELECT min(vardiya_id) FROM vardiya_matrisi WHERE is_merkezi_id = $2)
      ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id`, [operatorId, merkez]);
    const istT = await ist('T');
    const t1 = await makine('T1', istT);
    const tezgahli = Array.from({ length: gecis }, (_, n) => n + 1).filter((n) => !kisili(n));
    const m = new Map<number, [number, number]>();
    for (const n of ters ? tezgahli.toReversed() : tezgahli) {
      const i = await ist(`M${String(n)}`);
      m.set(n, [await makine(`M${String(n)}`, i), await makine(`Y${String(n)}`, i)]);
    }
    const adimlar = [yeniAdim({ kaynak: { tur: 'makine', id: t1 } })];
    let kisiAdimi = 0;
    for (let n = 1; n <= gecis; n += 1) adimlar.push(yeniAdim({ kaynak: kisili(n) ? { tur: 'istasyon', id: insanli[kisiAdimi++ % insanli.length]! } : { tur: 'makine', id: m.get(n)![0] }, ...bag(n) }));
    const [a10] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: t1 }, birimSureDk: 60 })], 30);
    const emirler: number[][] = [];
    for (let n = 0; n < emir; n += 1) emirler.push(await isEmirleriAc(adimlar, 30));
    return { t1, m, a10: a10!, emirler, b: emirler[0]! };
  };
  const baslat = async (k: { a10: number; t1: number }, isEmri = k.a10, makineId = k.t1) => {
    const { operatorId } = durum();
    const istasyon = (await vt().tx((db) => db.tek<{ i: number }>('SELECT istasyon_id AS i FROM makine WHERE id = $1', [makineId])))!.i;
    await vt().tx((db) => db.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istasyon]));
    const op = (await vt().tx((db) => kullaniciYukle(db, operatorId)))!;
    const emir = (await vt().tx((db) => db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [isEmri])))!.u;
    await vt().tx((db) => emirBaslat(db, op, emir, [makineId], undefined, isEmri));
  };
  // Kokpit'in kaydı eski: sahada süren iş dışındaki emirler, o iş hiç yokmuş gibi `saat` saat önce.
  const geriAl = (plan: Plan, k: { t1: number }, saat: number): Plan => {
    const a = Object.values(plan.ops).find((o) => o.m === String(k.t1) && o.C - o.S > 20)!.job;
    return { ...plan, ops: Object.fromEntries(Object.entries(plan.ops).map(([id, o]) => [id, o.job === a ? o : { ...o, S: o.S - saat, C: o.C - saat }])) };
  };
  // Bir tezgâhtaki adımların anahtarları, başlangıç sırasıyla.
  const adimlari = (plan: Plan, m: string) => Object.keys(plan.ops).filter((x) => plan.ops[x]!.m === m).sort((x, y) => plan.ops[x]!.S - plan.ops[y]!.S);
  const onizle = (surum: number) => tamam<CanliyaAlOnizlemesiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Zincir önizleme', calismaSurumu: surum });
  const taslakYaz = async (surum: number): Promise<PlanCevabi> => {
    const y = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Zincir taslak', calismaSurumu: surum });
    return planOku(y.taslak.id);
  };
  const onayaGonder = (surum: number) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Zincir onay', calismaSurumu: surum });
  const canliyaAl = (surum: number) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Zincir canlı', calismaSurumu: surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
  const fasoncuAc = async () => (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme fasoncu', tur: 'tedarikci', fason: true })).firma.id;
  return { c, tamam, istek, fasoncuAc, vt, calismaOku, degerlendir, planKur, bol, planiKaydet, kur, baslat, geriAl, adimlari, onizle, taslakYaz, onayaGonder, canliyaAl, planOku };
}
export type Yerlesim = PlanCevabi['yerlesimler'][number];
export const satirlari = (t: PlanCevabi, idler: readonly number[]): Yerlesim[] => idler.map((id) => t.yerlesimler.find((y) => y.isEmriId === id)!);
export const ms = (x: string) => Date.parse(x);
// Zarfa değil paylara bakılır: bölünmüş adımda her pay ayrı işgaldir.
export const paylar = (y: Yerlesim) => (y.parcalar?.length ? y.parcalar : [y]);
export function siraDogru(l: readonly Yerlesim[]) {
  for (let n = 1; n < l.length; n += 1) {
    const bitis = Math.max(...paylar(l[n - 1]!).map((p) => ms(p.bitis)));
    for (const p of paylar(l[n]!)) assert.ok(ms(p.baslangic) >= bitis - DK, `OP ${String(l[n]!.opNo)} ${p.baslangic}, öncülü ${new Date(bitis).toISOString()}`);
  }
}
export function ustUsteYok(t: PlanCevabi) {
  const l = t.yerlesimler.flatMap((y) => paylar(y).map((p) => ({ k: `${p.kaynak.tur}:${String(p.kaynak.id)}`, a: ms(p.baslangic), z: ms(p.bitis), ad: `${y.emirNo} OP ${String(y.opNo)}` })));
  for (const x of l) for (const y of l) if (x !== y && x.k === y.k) assert.ok(x.z <= y.a + DK || y.z <= x.a + DK, `${x.ad} ile ${y.ad} üst üste`);
}
export const saatler = (l: readonly Yerlesim[]) => l.map((y) => [y.opNo, y.baslangic, y.bitis]);
export const motoruSay = () => {
  let kosu = 0;
  planMotoruCozucusu((db, i) => { kosu += 1; return sunucuPlanCozucusu(db, i); });
  return () => kosu;
};
export const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
export const saatiSabitle = (an = SABIT_AN) => {
  before(() => { mock.timers.enable({ apis: ['Date'], now: an }); });
  after(() => { mock.timers.reset(); });
};
