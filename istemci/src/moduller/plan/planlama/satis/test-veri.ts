import { calismaOku } from '../durum.ts';
import { bitenler, derle, girdiKur, planOku, simdiSaati } from '../motor/kurallar.ts';
import { kayitliPlan } from '../siparis/kurallar.ts';
import { planAni } from '../test-saati.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { satisKayitlari, type SatisGirdisi, type SatisKaydi, type SiparisBaglari } from './kurallar.ts';
import { fasonGunleri, type KaynakEmirleri } from './nedenler.ts';

// Satış siparişleri testlerinin uydurma çalışması. Başlangıç 2026-10-19 Pazartesi 00:00, şimdi 07:00. U1: iç adım, fason, iç adım;
// U2: tek iç adım; U3: iki fason adım. Saatler planın eksenindedir (24 = ertesi gün).
export interface Is { id: string; urun?: 'U1' | 'U2' | 'U3'; termin?: string | null; C?: number | null; havuz?: boolean; iptal?: boolean; dugum?: string; dugumFirma?: Record<string, string>; adet?: number; gelir?: number | null; vade?: number; cezaOran?: number; malzeme?: { kod: string; miktar: number }[] }
const gun = (t: number): string => `${new Date(Date.UTC(2026, 9, 19) + t * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')}`;
// Bitişinden `pay` saat sonraki termin (eksi: geç).
export const termin = (C: number, pay: number): string => gun(C + pay);
export const BASLANGIC = '2026-10-19';

export function calismaDegeri(isler: readonly Is[], ek: Record<string, unknown> = {}, plan = true): Record<string, unknown> {
  const ops: Record<string, unknown> = {}, J: Record<string, unknown> = {};
  for (const s of isler) {
    if (s.havuz === true || s.C === null) continue;
    const C = s.C ?? 80; const job = s.id;
    if (s.urun === 'U2') ops[`${job}.b1`] = { job, m: 'M1', S: 8, C };
    else if (s.urun === 'U3') { ops[`${job}.c1`] = { job, m: '@F1', S: 8, C: C - 40, fas: 1 }; ops[`${job}.c2`] = { job, m: '@F1', S: C - 40, C, fas: 1 }; }
    else { ops[`${job}.a1`] = { job, m: 'M1', S: 8, C: 20 }; ops[`${job}.a2`] = { job, m: '@F1', S: 20, C: C - 12, fas: 1 }; ops[`${job}.a3`] = { job, m: 'M1', S: C - 10, C }; }
    const due = s.termin == null ? null : (Date.parse(`${s.termin.replace(' ', 'T')}:00Z`) - Date.UTC(2026, 9, 19)) / 3_600_000;
    J[job] = { C, T: due === null ? 0 : Math.max(0, C - due) };
  }
  return {
    surum: 2, dataVer: 3, simdi: 7,
    D: {
      meta: { baslangic: BASLANGIC },
      siparisler: isler.map(({ C: _C, ...s }) => ({ adet: 10, termin: null, urun: 'U1', ...s })),
      urunler: [
        { id: 'U1', ad: 'ORNEK Mil', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', ayar: 0, cevrim: 60 }] }, { k: 'a2', ad: 'Kaplama', fason: 'F1', bag: [['a1', 'b']] }, { k: 'a3', ad: 'Taşlama', bag: [['a2', 'b']], tezgahlar: [{ id: 'M1', ayar: 0, cevrim: 60 }] }] },
        { id: 'U2', ad: 'ORNEK Burç', rota: [{ k: 'b1', ad: 'Freze', tezgahlar: [{ id: 'M1', ayar: 0, cevrim: 60 }] }] },
        { id: 'U3', ad: 'ORNEK Flanş', rota: [{ k: 'c1', ad: 'Isıl işlem', fason: 'F1' }, { k: 'c2', ad: 'Kaplama', fason: 'F1', bag: [['c1', 'b']] }] },
      ],
      tezgahlar: [{ id: 'M1', ad: 'ORNEK Torna', kod: 'ORN-T1' }], fasoncular: [{ id: 'F1', ad: 'ORNEK Fason', sureGun: 2 }], ...ek,
    },
    plan: plan ? { dataVer: 3, ops, J, ozet: {}, warn: [] } : null,
  };
}
export function calismaKur(isler: readonly Is[], ek: Record<string, unknown> = {}, plan = true): PlanlamaCalismasi {
  const x = calismaOku(calismaDegeri(isler, ek, plan)); if (x === null) throw new Error('test çalışması okunamadı');
  return x;
}
export const emir = (id: string, no = `ORN-${id}`, ek: Partial<KaynakEmirleri['orders'][number]> = {}): KaynakEmirleri['orders'][number] & { no: string } => ({ id, no, status: 'serbest', ...ek });
export const bag = (siparis: string, ek: Partial<SiparisBaglari[string]> = {}): SiparisBaglari[string] => ({ siparis, no: `ORN-SS-${siparis}`, musteri: 'ORNEK Müşteri', kalem: 1, ...ek }) as SiparisBaglari[string];

export interface Kurulum { emirler?: (KaynakEmirleri & { opYer?: Record<string, unknown> }) | null; bag?: SiparisBaglari | null; isaret?: SatisGirdisi['isaret']; eksik?: ReadonlyMap<string, string>; rotalar?: Parameters<typeof fasonGunleri>[3] }
export function girdi(c: PlanlamaCalismasi, k: Kurulum = {}): SatisGirdisi {
  const an = planAni(c as Parameters<typeof planAni>[0]); const plan = planOku(c); const kayitli = kayitliPlan(c);
  const emirler = k.emirler === undefined ? { orders: c.D.siparisler.filter((s) => s['dugum'] === undefined).map((s) => emir(s.id)), opStatus: {} } : k.emirler;
  const biten = bitenler(emirler, c.D); const nolar = new Map((emirler?.orders ?? []).map((o) => [o.id, (o as { no?: string }).no ?? o.id]));
  return {
    c, kayitli, plan, cx: plan === null ? null : derle(girdiKur(c, biten, an)), simdi: simdiSaati(c, an), bugun: BASLANGIC, fason: fasonGunleri(c, kayitli, emirler, k.rotalar ?? null),
    eksik: k.eksik ?? new Map(), yer: (m) => (m === 'M1' ? 'ORN-T1' : m), emirler, bag: k.bag, isaret: k.isaret, biten, emirNo: (id) => nolar.get(id) ?? id,
  };
}
export const calismaninKayitlari = (c: PlanlamaCalismasi, k: Kurulum = {}): SatisKaydi[] => satisKayitlari(girdi(c, k));
export const kayitlar = (isler: readonly Is[], k: Kurulum = {}, ek: Record<string, unknown> = {}, plan = true): SatisKaydi[] => satisKayitlari(girdi(calismaKur(isler, ek, plan), k));
