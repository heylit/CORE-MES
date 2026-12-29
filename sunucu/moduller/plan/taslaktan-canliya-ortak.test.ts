import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock } from 'node:test';
import type { CalismaGonderCevabi, CanliFarkiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi, TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

type Op = { m: string; S: number; C: number; job?: string };
type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { ops: Record<string, Op> }) | null };
type Kisi = string;

// Aynı kurulumla koşan test dosyalarının ortağı (kendi testi yoktur). describe içinde çağrılır; kancaları kaydeder.
export function taslaktanCanliyaOrtami() {
  const o = planTestOrtami();
  const { c, vt, ortamAl, girisCerezi, kisiEkle, tamam, istek, yeniAdim, isEmirleriAc, durum, tip, girdiyiIstasyonaKoy } = o;
  // Dizme şimdiyi çeyrek saate yuvarlar: test sürerken sınır geçilirse başlaması geçen iş kayar ve beklenen cevap değişir. Her test kendi
  // başladığı anda durur.
  // saat-serbest: motor planın ilk gününü kendi gerçek saatinden alır; sabit bir tarih verilirse plan ile sunucunun şimdisi ayrı günlere düşer.
  beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: Date.now() }); });
  afterEach(() => { mock.timers.reset(); });
  const GEREKCE = 'Deneme gerekçesi';
  const CANLIYA = '/plan/planlama-calismasi/canliya-al';

  const calismaOku = async () => {
    const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    return { calisma: r.calisma as unknown as Calisma, surum: r.surum! };
  };
  const calismaKaydet = async (deger: Calisma, beklenenSurum: number, kim: Kisi = c.planlama) =>
    (await tamam<{ kayit: { surum: number } }>(kim, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
  const bekle = async (kim: Kisi, is: string) => {
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(kim, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      if (d.durum === 'bitti') return d.cevap;
      await new Promise((t) => { setTimeout(t, 50); });
    }
    return assert.fail('hesap bitmedi');
  };
  const planla = async (): Promise<number> => {
    const ilk = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    const s0 = (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: ilk.calisma, beklenenSurum: ilk.surum })).kayit.surum;
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum: s0, istek: { tur: 'plan-kur' } });
    const plan = ((await bekle(c.planlama, is)).sonuc as unknown as { plan: NonNullable<Calisma['plan']> }).plan;
    const { calisma, surum } = await calismaOku();
    const dataVer = calisma.dataVer + 1;
    return calismaKaydet({ ...calisma, dataVer, plan: { ...plan, dataVer, kaynak: 'sifir' } }, surum);
  };
  const temizle = async () => {
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = coalesce(baslama, now()), bitis = now(), saglam_adet = 10 WHERE durum <> 'tamam'");
      await db.sorgu('DELETE FROM plan_taslagi');
    });
  };
  // İki ayrı emir iki ayrı tezgâhta, plan kurulu ve canlıda.
  const kur = async (ayniTezgahtaIki = false): Promise<{ a: number; b: number; ka: string; kb: string; ops: Record<string, Op> }> => {
    await temizle();
    const { makineA, makineB } = durum();
    const [a] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineA } })], 10) as [number];
    const [b] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: ayniTezgahtaIki ? makineA : makineB } })], 10) as [number];
    await yayinla({ calismaSurumu: await planla() });
    const ops = (await calismaOku()).calisma.plan!.ops;
    const [ka, kb] = Object.keys(ops).filter((k) => ops[k]!.C > ops[k]!.S).sort((x, y) => Number(ops[x]!.m) - Number(ops[y]!.m) || ops[x]!.S - ops[y]!.S) as [string, string];
    return { a, b, ka, kb, ops };
  };
  const govde = (g: Record<string, unknown>) => ({ ad: 'Deneme', dortSaatGerekcesi: GEREKCE, ...g });
  const yayinla = (g: Record<string, unknown>) => tamam<CalismaGonderCevabi>(c.planlama, 'POST', CANLIYA, govde(g));
  const taslagim = (kim: Kisi = c.planlama) => tamam<TaslakCevabi>(kim, 'GET', '/plan/taslagim');
  // Kokpit'in taşıması: komut taslağa yazılır, sonra taslak yeniden dizilir.
  const tasi = async (k: string, m: string, S: number, kim: Kisi = c.planlama): Promise<number> => {
    const once = (await taslagim(kim)).taslak?.surum ?? null;
    await tamam<TaslakCevabi>(kim, 'POST', '/plan/taslagim/komut', { taslakSurumu: once, komut: { tur: 'tasi', isId: k, tezgah: m, baslangic: S } });
    return diz(kim);
  };
  const diz = async (kim: Kisi = c.planlama): Promise<number> => {
    const taslakSurumu = (await taslagim(kim)).taslak!.surum;
    const { is } = await tamam<{ is: string }>(kim, 'POST', '/plan/taslagim/degerlendirme', { taslakSurumu, istek: { tur: 'plan-uygula', isler: ['*'] } });
    await bekle(kim, is);
    return (await tamam<TaslakCevabi>(kim, 'POST', '/plan/taslagim/diz', { taslakSurumu, is })).taslak!.surum;
  };
  const fark = async (kim: Kisi = c.planlama) => (await tamam<CanliFarkiCevabi>(kim, 'GET', '/plan/planlama-calismasi/canli-farki?taslak=1'))!;
  // Şeridin gönderdiği: kişinin gördüğü üç sürüm.
  const gorulen = async (kim: Kisi = c.planlama) => {
    const f = await fark(kim);
    return { calismaSurumu: f.gonderme!.calismaSurumu, planSurumu: f.planSurumu, taslak: { surum: f.gonderme!.taslakSurumu! } };
  };
  const TABLOLAR = ['plan_taslagi', 'plan_planlama_kaydi', 'plan_planlama_kaydi_gecmisi', 'plan_senaryosu', 'plan_senaryo_yerlesimi', 'plan_senaryo_onay_kaydi', 'plan_yerlesimi', 'plan_durumu', 'plan_degisiklik_defteri', 'plan_canli_gecmisi'];
  const dokum = () => vt().tx(async (db) => {
    const y: Record<string, string> = {};
    for (const t of TABLOLAR) y[t] = (await db.tek<{ m: string }>(`SELECT coalesce(string_agg(x::text, E'\\n' ORDER BY x::text), '') AS m FROM ${t} x`))!.m;
    return y;
  });
  const planSurumu = async () => (await vt().tek<{ surum: number }>('SELECT surum FROM plan_durumu'))!.surum;
  const makineA = () => String(durum().makineA);
  const makineB = () => String(durum().makineB);

  return {
    c, vt, ortamAl, tip, girisCerezi, kisiEkle, tamam, istek, yeniAdim, isEmirleriAc, girdiyiIstasyonaKoy, GEREKCE, CANLIYA, bekle, calismaOku, calismaKaydet, planla, temizle, kur, govde, yayinla, taslagim, tasi,
    diz, fark, gorulen, dokum, planSurumu, makineA, makineB, planOrtami: o,
  };
}
