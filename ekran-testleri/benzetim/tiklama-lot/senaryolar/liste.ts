import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import { l1 } from './l1.ts';
import { l2 } from './l2.ts';
import { l3 } from './l3.ts';

// "Lot akışı senaryoları (ayar açıkken)" (DEVIR durum/TIKLAMA-SENARYOLARI.md). Kısa tur ayar açık koşulunca ona katılır.
export const LOT_SENARYOLARI: readonly TiklamaSenaryosu[] = [l1, l2, l3];
