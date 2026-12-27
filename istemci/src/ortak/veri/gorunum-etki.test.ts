import { afterEach, describe, expect, it } from 'vitest';
import type { Etki as SozlesmeEtkisi, GorunumCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { ETKILER, ETKI_OZNITELIGI, type Etki } from './etki.ts';
import { etkileriUygula } from './gorunum.ts';

type Ayni<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// İki liste ayrılırsa bu satır derlenmez.
const LISTELER_AYNI: Ayni<Etki, SozlesmeEtkisi> = true;

const kok = document.documentElement;
const etkiler = (kapali: readonly string[]) => Object.fromEntries(ETKILER.map((e) => [e, !kapali.includes(e)])) as NonNullable<GorunumCevabi['etkiler']>;
afterEach(() => { kok.removeAttribute(ETKI_OZNITELIGI); });

describe('etkileşim etkileri kökte (kart 2086)', () => {
  it('kapalı olanlar boşlukla ayrılmış yazılır; hepsi açık ya da alan yoksa öznitelik kalkar', () => {
    etkileriUygula(etkiler(['deger-balonu', 'dalga']));
    expect(kok.getAttribute(ETKI_OZNITELIGI)).toBe('deger-balonu dalga');
    etkileriUygula(etkiler([]));
    expect(kok.hasAttribute(ETKI_OZNITELIGI)).toBe(false);
    kok.setAttribute(ETKI_OZNITELIGI, 'dalga');
    etkileriUygula(undefined);
    expect(kok.hasAttribute(ETKI_OZNITELIGI)).toBe(false);
  });

  it('5367: istemcinin listesi sözleşmeyle aynıdır; ayrılırsa kapalı anahtar sessizce açık sayılır', () => {
    expect(LISTELER_AYNI).toBe(true);
  });
});
