import { z } from 'zod';
import { reworkOnerisi } from './rework-onerisi.ts';
import { ekAdimSartnameleriGovdesi } from './rota.ts';
import { reworkAdimiGovdesi } from './uretim-emirleri.ts';

// Planlamanın onayı: kalitenin kararı, rework adımı ve şartnamesi tek işlemde yazılır. surum önerinindir; değişmiş öneri onaylanmaz.
const KIMLIK = z.number().int().positive();
export const reworkOnerisiOnaylaGovdesi = z.object({
  surum: KIMLIK, adim: reworkAdimiGovdesi.omit({ surum: true }), sartnameler: ekAdimSartnameleriGovdesi.shape.sartnameler.default([]),
}).strict();
// isYazildi: karar gelmeden başlamış adım değişmez, yalnız karar yazılır.
export const reworkOnerisiOnaylaCevabi = z.object({ oneri: reworkOnerisi, hedefEmir: z.object({ id: KIMLIK, emirNo: z.string() }), isYazildi: z.boolean(), uyari: z.string().nullable() });

export type ReworkOnerisiOnaylaGovdesi = z.input<typeof reworkOnerisiOnaylaGovdesi>;
export type ReworkOnerisiOnaylaYazimi = z.output<typeof reworkOnerisiOnaylaGovdesi>;
export type ReworkOnerisiOnaylaCevabi = z.output<typeof reworkOnerisiOnaylaCevabi>;
