import type { ToplantiKapsami } from '#paylasilan/sozlesme/toplantilar.ts';

export const anahtarlar = {
  kok: ['toplantilar'] as const,
  liste: (kapsam: ToplantiKapsami) => ['toplantilar', 'liste', kapsam] as const,
  ayrinti: (id: number) => ['toplantilar', 'ayrinti', id] as const,
  cakismalar: (adres: string) => ['toplantilar', 'cakismalar', adres] as const,
  girdiler: (id: number) => ['toplantilar', 'girdiler', id] as const,
  rfqKonusu: (rfqId: number) => ['toplantilar', 'rfq-konusu', rfqId] as const,
  rfqMaddeleri: (adres: string) => ['toplantilar', 'rfq-maddeleri', adres] as const,
  cizimler: (id: number) => ['toplantilar', 'cizimler', id] as const,
  cizimSecici: (id: number, ara: string) => ['toplantilar', 'cizim-secici', id, ara] as const,
  isaretler: (id: number, cizimId: number) => ['toplantilar', 'isaretler', id, cizimId] as const,
};
