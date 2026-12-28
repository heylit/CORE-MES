import { describe, expect, it } from 'vitest';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import { IKINCI_MENU_TANIMLARI, ikinciMenuyuSuz, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';
import { ESKI_ADRESLER, rotalar } from './rotalar.tsx';

// Rol x işlem satırları kisiler göçlerindedir; sunucuda aynı dağılımı `kisiler/rol-dagilimi.test.ts` sınar. Burada yalnız menünün
// o işlem setlerinden hangi maddeleri gösterdiği denetlenir; rol satırı değişince iki test birlikte güncellenir.
const ROL_ISLEMLERI: Record<string, readonly string[]> = {
  satin_alma: ['logo.giden-oku', 'sayfa.satin-alma', 'sayfa.taleplerim', 'satin-alma.ayar', 'satin-alma.fiyat-oku', 'satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz'],
  mudur: ['sayfa.satin-alma', 'sayfa.taleplerim', 'satin-alma.fiyat-oku', 'satin-alma.oku', 'satin-alma.onayla', 'satin-alma.talep-ac'],
  planlama_proje: ['sayfa.satin-alma', 'sayfa.taleplerim', 'satin-alma.oku', 'satin-alma.talep-ac'],
  muhasebe_finans: ['logo.giden-oku', 'sayfa.satin-alma', 'satin-alma.fiyat-oku', 'satin-alma.oku'],
  kalite: ['sayfa.taleplerim', 'sayfa.tedarikci-degerlendirme', 'satin-alma.talep-ac'],
};

describe('Satın Alma ikinci menüsü', () => {
  const tanim = IKINCI_MENU_TANIMLARI.find((m) => m.kok === '/satin-alma')!;
  const maddeler = menuMaddeleri(tanim);
  const gorunen = (islemler: readonly string[]) =>
    menuMaddeleri(ikinciMenuyuSuz(tanim, islemler) ?? { ...tanim, gruplar: [] }).map((m) => m.anahtar);

  it('her madde yolunun rotası vardır; menü dışındaki rotalar kök (4417, yönlendirir), Taleplerim, Logodan alma alt sayfası (4268), sekmeye taşınan sayfaların eski adresleri (3906 b) ve Tedarikçi değerlendirme kısa adresi (4513)', () => {
    const yollar = rotalar.map((r) => r.yol);
    for (const m of maddeler) expect(yollar).toContain(m.yol);
    expect(yollar.filter((y) => !maddeler.some((m) => m.yol === y))).toEqual(['/satin-alma', '/satin-alma/talepler/logodan-al', ...Object.keys(ESKI_ADRESLER), '/taleplerim', '/tedarikci-degerlendirme']);
    for (const yeni of Object.values(ESKI_ADRESLER)) expect(maddeler.map((m) => m.yol)).toContain(yeni.split('?')[0]);
    expect(SAYFALAR.find((s) => s.yol === '/taleplerim')?.islem).toBe('sayfa.taleplerim');
    expect(SAYFALAR.find((s) => s.yol === '/tedarikci-degerlendirme')?.islem).toBe('sayfa.tedarikci-degerlendirme');
  });

  it('rol setleri: "Bugün" maddesi yok (4417 T7), müdür Onaylar maddesini Teklifler ile Siparişler arasında görür (5449); finans yalnız okur, planlama fiyat sayfalarını görmez; yalnız talep açan Satın Alma menüsünde yalnız Talepler maddesini görür (4414 T21)', () => {
    expect(gorunen(ROL_ISLEMLERI['satin_alma']!)).toEqual(['talepler', 'teklifler', 'siparisler', 'dis-operasyonlar', 'logoya-gitmeyen', 'malzemeler', 'tedarikciler', 'raporlar']);
    expect(gorunen(ROL_ISLEMLERI['mudur']!)).toEqual(['talepler', 'teklifler', 'onaylar', 'siparisler', 'dis-operasyonlar', 'malzemeler', 'tedarikciler', 'raporlar']);
    // 3401-1 a: yalnız okuyan planlama içeriği bütünüyle fiyat olan Raporlar'ı (Analiz sekmesiyle) menüde görmez; Kg fiyatları sekmesi de ona çizilmez.
    expect(gorunen(ROL_ISLEMLERI['planlama_proje']!)).toEqual(['talepler', 'teklifler', 'siparisler', 'dis-operasyonlar', 'malzemeler', 'tedarikciler']);
    // 4921: talep listesi talep açma yetkisiyle okunur; muhasebe o maddeyi görmez.
    expect(gorunen(ROL_ISLEMLERI['muhasebe_finans']!)).toEqual(['teklifler', 'siparisler', 'dis-operasyonlar', 'logoya-gitmeyen', 'malzemeler', 'tedarikciler', 'raporlar']);
    // 4513: kalite Tedarikçiler maddesini yalnız Değerlendirme sekmesi için görür (sayfa.tedarikci-degerlendirme).
    expect(gorunen(ROL_ISLEMLERI['kalite']!)).toEqual(['talepler', 'tedarikciler']);
  });
});
