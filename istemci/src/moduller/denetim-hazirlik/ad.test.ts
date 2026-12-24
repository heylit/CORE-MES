import { describe, expect, it } from 'vitest';
import { IKINCI_MENULER, SAYFALAR } from '#paylasilan/sayfalar.ts';
import { ara, aramaDizini } from '../../ortak/rota/arama-dizini.ts';
import { IKINCI_MENU_TANIMLARI } from '../../ortak/rota/ikinci-menu.ts';
import { gorunenKomutlar, komutAra, komutlariTopla } from '../../ortak/rota/komutlar.ts';
import { rehberAra, rehberMaddeleri, sayfaRehberleri } from '../../ortak/rota/rehber.ts';
import { komutlar } from './komutlar.ts';
import { rotalar } from './rotalar.tsx';

const ISLEMLER = ['sayfa.denetim-hazirlik', 'sayfa.denetim'];
const sayfalar = SAYFALAR.filter((s) => ISLEMLER.includes(s.islem));

describe('Denetim sayfasının adı (4881)', () => {
  it('menüde "Denetim" yazar; eski adres aynı ekranı açar, /denetim Denetim Kaydı olarak kalır', () => {
    const adlar = Object.fromEntries(sayfalar.map((s) => [s.yol, s.baslik]));
    expect(adlar).toEqual({ '/denetim-hazirlik': 'Denetim', '/denetim': 'Denetim Kaydı' });
    expect(rotalar.map((r) => r.yol)).toEqual(['/denetim-hazirlik', '/denetim-hazirlik/yeni', '/denetim-hazirlik/yeni/:gorunum']);
  });

  it('"denetim" aramasında kalite denetimi, sistem kayıt defterinden önce gelir', () => {
    const dizin = aramaDizini(sayfalar, IKINCI_MENU_TANIMLARI, ISLEMLER);
    expect(ara(dizin, 'denetim').filter((d) => d.ust === null).map((d) => d.yol)).toEqual(['/denetim-hazirlik', '/denetim']);
  });

  it('eski ad ve standart adı komutla bulunur; sayfayı görmeyen kişiye çıkmaz', () => {
    const hepsi = komutlariTopla({ './komutlar.ts': { komutlar } });
    const gorunen = (islemler: string[]) => gorunenKomutlar(hepsi, { sayfalar: SAYFALAR.filter((s) => islemler.includes(s.islem)), menuler: IKINCI_MENULER, islemler });
    for (const q of ['denetim hazırlığı', 'DENETIM HAZIRLIGI', 'as9100', 'iç denetim']) {
      expect(komutAra(gorunen(ISLEMLER), q).map((k) => k.yol), q).toEqual(['/denetim-hazirlik']);
    }
    expect(gorunen(['sayfa.denetim'])).toEqual([]);
  });

  it('yardımda eski adla aranınca ilk sonuç bu sayfadır', () => {
    const maddeler = rehberMaddeleri({ sayfalar, menuler: IKINCI_MENU_TANIMLARI, islemler: ISLEMLER, rehberler: sayfaRehberleri });
    const [ilk] = rehberAra('denetim hazırlığı', { maddeler, konular: [], kisayollar: [] });
    expect(ilk?.tur === 'sayfa' && ilk.madde.yol).toBe('/denetim-hazirlik');
  });
});
