import { describe, expect, it } from 'vitest';
import { IKINCI_MENULER, SAYFALAR, sayfaGorunurMu } from '#paylasilan/sayfalar.ts';
import { gorunenKomutlar, komutAra, komutlariTopla } from '../../ortak/rota/komutlar.ts';
import { komutlar } from './komutlar.ts';

// İşlem setleri menu.test.ts'teki rol satırlarıyla aynıdır (kisiler göçleri).
const ROL_ISLEMLERI: Record<string, readonly string[]> = {
  satin_alma: ['sayfa.satin-alma', 'sayfa.taleplerim', 'satin-alma.ayar', 'satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz'],
  mudur: ['sayfa.satin-alma', 'sayfa.taleplerim', 'satin-alma.oku', 'satin-alma.onayla', 'satin-alma.talep-ac'],
  muhasebe_finans: ['sayfa.satin-alma', 'satin-alma.oku'],
  kalite: ['sayfa.taleplerim', 'satin-alma.talep-ac'],
};
const gor = (rol: string) => {
  const islemler = ROL_ISLEMLERI[rol]!;
  return gorunenKomutlar(komutlar, { sayfalar: SAYFALAR.filter((s) => sayfaGorunurMu(s, islemler)), menuler: IKINCI_MENULER, islemler }).map((k) => k.anahtar);
};

describe('Satın alma Ctrl K komutları', () => {
  it('bildirim geçerli: anahtar, işlem, simge ve yol kabuğun denetiminden geçer', () => {
    expect(komutlariTopla({ '../../moduller/satin-alma/komutlar.ts': { komutlar } }).map((k) => k.anahtar)).toEqual(komutlar.map((k) => k.anahtar));
  });

  it('izinli: satın almacı ve talep eden Talepler formunu (4414: talep eden Satın Alma\'yı Talepler maddesiyle görür), müdür onayları görür; merkezde yeni talep komutu yok (2405 a)', () => {
    expect(gor('satin_alma')).toEqual(['satin-alma-talep-ac', 'satin-alma-siparis-ver', 'satin-alma-geciken-teslim', 'satin-alma-teklifler', 'satin-alma-fason']);
    expect(gor('mudur')).toEqual(['satin-alma-talep-ac', 'satin-alma-onay-bekleyenler', 'satin-alma-geciken-teslim', 'satin-alma-teklifler', 'satin-alma-fason']);
    expect(gor('kalite')).toEqual(['satin-alma-talep-ac']);
  });

  it('reddedilen: yalnız okuyan finans listeleri görür; talep, sipariş ve onay komutu görmez', () => {
    expect(gor('muhasebe_finans')).toEqual(['satin-alma-geciken-teslim', 'satin-alma-teklifler', 'satin-alma-fason']);
  });

  it('"talep aç" yalnız Talepler formunu bulur', () => {
    expect(komutAra(komutlar, 'talep aç').map((k) => k.anahtar)).toEqual(['satin-alma-talep-ac']);
  });
});
