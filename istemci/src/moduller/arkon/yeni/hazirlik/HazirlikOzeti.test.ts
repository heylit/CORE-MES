import { describe, expect, it } from 'vitest';
import { maddeSekmesi, sekmeParametresiOku, TABLODAN, tablodanMi } from './HazirlikOzeti.ts';

describe('paketi tablodan açma', () => {
  it('talimat eksiği Talimat ve adımlar\'da, öteki maddeler Gönderim\'de açılır; tanınmayan sekme sayılmaz', () => {
    expect([maddeSekmesi('talimat'), maddeSekmesi('cizim'), maddeSekmesi(null)]).toEqual(['steps', 'pub', 'pub']);
    expect([sekmeParametresiOku('steps'), sekmeParametresiOku('pub'), sekmeParametresiOku('info'), sekmeParametresiOku(null)]).toEqual(['steps', 'pub', null, null]);
  });

  it('tablodan geliş yalnız gezinme durumundan okunur', () => {
    expect([TABLODAN, { tablodan: 'evet' }, {}, null, 'tablodan'].map(tablodanMi)).toEqual([true, false, false, false, false]);
  });
});
