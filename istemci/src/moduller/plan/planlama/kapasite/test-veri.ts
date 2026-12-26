import { calismaOku } from '../durum.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';

// Uydurma çalışma: başlangıç 2026-10-19 Pazartesi 00:00, şimdi 08:00. Hafta içi V1 (08-16) açık, V2 (16-24) kapalı; hafta sonu kapalı.
// 1 ve 2 aynı gruptadır, 3 grupsuzdur, kisi-5 kişinin el tezgâhıdır. S1 pazartesi 1'i tam, salı yarım doldurur; S2 salı 2'de; S3 plana alınmadı.
const V = [{ id: 'V1', ad: 'Gündüz', bas: '08:00', bit: '16:00', molalar: [] }, { id: 'V2', ad: 'Akşam', bas: '16:00', bit: '00:00', molalar: [] }];
export function calismaDegeri({ ekMesai = [], plan = true, vardiyaTek = false, ufukGun }: { ekMesai?: readonly { m: string; gun: number; vardiya: string }[]; plan?: boolean; vardiyaTek?: boolean; ufukGun?: number } = {}): Record<string, unknown> {
  const op = (job: string, m: string, S: number, C: number) => ({ job, m, S, C, run: C - S });
  return {
    surum: 2, dataVer: 3, simdi: 8, ekMesai: [...ekMesai], ...(ufukGun === undefined ? {} : { w: { ufukGun } }),
    D: {
      meta: { baslangic: '2026-10-19' }, vardiyalar: vardiyaTek ? V.slice(0, 1) : V, calismaGunleri: { pzt: ['V1'], sal: ['V1'], car: ['V1'], per: ['V1'], cum: ['V1'], cmt: [], paz: [] }, tatiller: [],
      personel: [{ id: 'P1', ad: 'ORNEK Operatör', vardiya: 'V1', gruplar: ['torna'] }],
      siparisler: ['S1', 'S2', 'S3'].map((id) => ({ id, adet: 10, termin: '2026-11-20 16:00', urun: 'U1' })),
      urunler: [{ id: 'U1', ad: 'ORNEK Mil', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: '1', ayar: 0, cevrim: 60 }] }, { k: 'a2', ad: 'Kontrol', bag: [['a1', 'b']], tezgahlar: [{ id: 'kisi-5', ayar: 0, cevrim: 60 }] }] }],
      tezgahlar: [{ id: '1', ad: 'ORNEK Torna 1', kod: 'ORN-T1', grup: 'torna' }, { id: '2', ad: 'ORNEK Torna 2', kod: 'ORN-T2', grup: 'torna' }, { id: '3', ad: 'ORNEK Freze', kod: 'ORN-F1' }, { id: 'kisi-5', ad: 'ORNEK Kontrolcü', grup: 'torna', vardiyalar: ['V1'] }],
      fasoncular: [],
    },
    plan: plan ? { dataVer: 3, ops: { 'S1.a1': op('S1', '1', 8, 36), 'S1.a2': op('S1', 'kisi-5', 36, 38), 'S2.a1': op('S2', '2', 32, 40) }, J: { S1: { C: 38, T: 0 }, S2: { C: 40, T: 0 } }, ozet: {}, warn: [] } : null,
  };
}
export function calismaKur(x: Parameters<typeof calismaDegeri>[0] = {}): PlanlamaCalismasi {
  const c = calismaOku(calismaDegeri(x)); if (c === null) throw new Error('test çalışması okunamadı');
  return c;
}
