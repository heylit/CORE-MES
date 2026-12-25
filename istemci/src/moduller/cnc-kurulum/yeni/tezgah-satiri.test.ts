import { expect, it } from 'vitest';
import { GOMULU_TEZGAHLAR } from '#paylasilan/sozlesme/cnc-tezgah-kurali.ts';
import { D } from './veri/cncdata.ts';

// Sunucu tezgâhı bu listeyle tanır: gömülü veri değişip liste değişmezse "Kurulum tamam" o tezgâhı bulamaz.
it('gömülü tezgâhların kimliği ve numarası sunucunun kullandığı listeyle aynıdır', () => {
  expect(D.MACHINES.map((m) => ({ id: m.id, no: m.no }))).toEqual(GOMULU_TEZGAHLAR);
});
