// Araç yükü kuralının örnek tablosu: kuralın kendisi, sunucunun rota hesabı ve ekranın hesabı aynı satırlarla sınanır (4935).
import type { DurakPaleti, RotaOgesi } from '../sozlesme/sevkiyat.ts';
import type { Yuk } from '../sevk-yuku.ts';

export interface OrnekIs {
  id: number; tur: 'teslimat' | 'alim' | 'aktarma'; alisNoktasiId: number | null; birakisNoktasiId: number | null;
  agirlikKilogram: string | null; paletSayisi: number | null; durakPaleti: DurakPaleti | null;
}
// uyari: 1.000 kg ve 4 paletlik araçta kapasite uyarısı çıkar mı (yalnız bilinen kısımdan).
export interface YukOrnegi { ad: string; isler: OrnekIs[]; ogeler: RotaOgesi[]; beklenen: Yuk; uyari: boolean }

const grup = (toplam: number, kalem: number, ad = 'g1'): DurakPaleti => ({ grup: ad, toplam, kalem });
const teslim = (id: number, nokta: number, kg: string | null, palet: number | null | DurakPaleti): OrnekIs => ({
  id, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: kg, ...yuk(palet),
});
const alim = (id: number, nokta: number, kg: string | null, palet: number | null | DurakPaleti): OrnekIs => ({ ...teslim(id, nokta, kg, palet), tur: 'alim', alisNoktasiId: nokta, birakisNoktasiId: null });
const aktarma = (id: number, alis: number, birakis: number, kg: string | null, palet: number | null): OrnekIs => ({ ...teslim(id, birakis, kg, palet), tur: 'aktarma', alisNoktasiId: alis });
function yuk(palet: number | null | DurakPaleti): Pick<OrnekIs, 'paletSayisi' | 'durakPaleti'> {
  return typeof palet === 'object' && palet !== null ? { paletSayisi: null, durakPaleti: palet } : { paletSayisi: palet, durakPaleti: null };
}
const b = (isId: number): RotaOgesi => ({ isId, alis: false }), a = (isId: number): RotaOgesi => ({ isId, alis: true }), don: RotaOgesi = { araDonus: true };
const y = (kilogram: number, palet: number, bilinmeyenKilogram = 0, bilinmeyenPalet = 0): Yuk => ({ kilogram, palet, bilinmeyenKilogram, bilinmeyenPalet });

export const YUK_ORNEKLERI: readonly YukOrnegi[] = [
  { ad: 'hepsi biliniyor', isler: [teslim(1, 1, '150', 1), teslim(2, 2, '50.5', 1)], ogeler: [b(1), b(2)], beklenen: y(200.5, 2), uyari: false },
  { ad: 'ağırlığı bilinmeyen kalem toplama girmez, sayılır', isler: [teslim(1, 1, '120', 1), teslim(2, 2, null, 1)], ogeler: [b(1), b(2)], beklenen: y(120, 2, 1, 0), uyari: false },
  { ad: 'paleti bilinmeyen kalem ağırlığı bilinmez yapmaz', isler: [teslim(1, 1, '120', null), teslim(2, 2, '80', 1)], ogeler: [b(1), b(2)], beklenen: y(200, 1, 0, 1), uyari: false },
  { ad: 'sıfır palet bilinen değerdir', isler: [teslim(1, 1, '20', 0)], ogeler: [b(1)], beklenen: y(20, 0), uyari: false },
  { ad: 'durağın paleti kalem sayısıyla çarpılmaz', isler: [teslim(1, 1, '10', grup(2, 2)), teslim(2, 1, '10', grup(2, 2))], ogeler: [b(1), b(2)], beklenen: y(20, 2), uyari: false },
  { ad: 'durağın içinde sıra değişince toplam aynı kalır', isler: [teslim(1, 1, '10', grup(2, 2)), teslim(2, 1, '10', grup(2, 2))], ogeler: [b(2), b(1)], beklenen: y(20, 2), uyari: false },
  { ad: 'girilmiş durağa gelen kalem sayılmamış kalır', isler: [teslim(1, 1, '10', grup(2, 2)), teslim(2, 1, '10', grup(2, 2)), teslim(3, 1, '10', null)], ogeler: [b(1), b(2), b(3)], beklenen: y(30, 2, 0, 1), uyari: false },
  { ad: 'araya başka durak girince sayı düşer', isler: [teslim(1, 1, '10', grup(2, 2)), teslim(2, 1, '10', grup(2, 2)), teslim(3, 2, '10', 1)], ogeler: [b(1), b(3), b(2)], beklenen: y(30, 1, 0, 2), uyari: false },
  { ad: 'araya fabrikaya dönüş girince sayı düşer', isler: [teslim(1, 1, '10', grup(2, 2)), teslim(2, 1, '10', grup(2, 2))], ogeler: [b(1), don, b(2)], beklenen: y(10, 0, 0, 2), uyari: false },
  { ad: 'kalemi başka araca giden durağın sayısı düşer', isler: [teslim(1, 1, '10', grup(2, 2))], ogeler: [b(1)], beklenen: y(10, 0, 0, 1), uyari: false },
  { ad: 'aynı noktada alım ile teslim ayrı duraktır', isler: [teslim(1, 1, '10', 3), alim(2, 1, '10', 2)], ogeler: [b(1), a(2)], beklenen: y(10, 3), uyari: false },
  { ad: 'alımın bilinmeyen ağırlığı alındıktan sonra sayılır', isler: [teslim(1, 1, '100', 1), alim(2, 2, null, 2)], ogeler: [b(1), a(2)], beklenen: y(100, 2, 1, 0), uyari: false },
  { ad: 'al-bırak işinin bilinmeyen yükü bir kez sayılır', isler: [aktarma(1, 1, 2, null, null)], ogeler: [a(1), b(1)], beklenen: y(0, 0, 1, 1), uyari: false },
  { ad: 'bilinen kısım tam kapasitede, bir kalem bilinmiyor', isler: [teslim(1, 1, '1000', 4), teslim(2, 2, null, null)], ogeler: [b(1), b(2)], beklenen: y(1000, 4, 1, 1), uyari: false },
  { ad: 'bilinen kısım tek başına aşıyor', isler: [teslim(1, 1, '1200', 1), teslim(2, 2, null, null)], ogeler: [b(1), b(2)], beklenen: y(1200, 1, 1, 1), uyari: true },
  { ad: 'durağın paleti kapasiteyi aşıyor', isler: [teslim(1, 1, null, grup(5, 2)), teslim(2, 1, null, grup(5, 2))], ogeler: [b(1), b(2)], beklenen: y(0, 5, 2, 0), uyari: true },
];
