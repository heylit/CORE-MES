import type { KontrolDoldurma, KontrolMaddesi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';

// 4935 (SVK-6 a): sevkiyat kontrol listesinin saf kuralları.
export const LISTE_DEGISTI = 'Kontrol listesinin maddeleri değişti. Yeni listeyi gözden geçirip yeniden kaydedin.';
export const MADDELER_ARADA_DEGISTI = 'Listeyi bu sırada başkası değiştirdi; sayfayı yenileyip yeniden düzenleyin.';
export const AYNI_MADDE = 'Bu madde listede iki kez yazılmış.';
export const LISTE_TANIMSIZ = 'Kontrol listesinde madde yok; doldurulacak liste kalmadı.';

const sade = (m: string): string => m.trim().replace(/\s+/g, ' ');
export const sadeMetinler = (metinler: readonly string[]): string[] => metinler.map(sade);
// Aynı metin (büyük küçük harf gözetmeden) ikinci kez yazılamaz; dönen, ikinci yazımın yeridir.
export function yinelenenMadde(metinler: readonly string[]): number | null {
  const gorulen = new Set<string>();
  for (const [i, m] of metinler.entries()) {
    const a = sade(m).toLocaleLowerCase('tr');
    if (gorulen.has(a)) return i;
    gorulen.add(a);
  }
  return null;
}

// Metni aynı kalan madde kimliğini korur; metni değişen eski madde kaldırılır, yenisi eklenir.
export function maddeFarki(eski: readonly KontrolMaddesi[], metinler: readonly string[]): { kalan: { id: number; sira: number }[]; yeni: { metin: string; sira: number }[]; kaldirilan: number[] } {
  const kimlikler = new Map(eski.map((m) => [m.metin, m.id]));
  const kalan: { id: number; sira: number }[] = [], yeni: { metin: string; sira: number }[] = [];
  metinler.forEach((metin, i) => {
    const id = kimlikler.get(metin);
    if (id === undefined) yeni.push({ metin, sira: i + 1 }); else kalan.push({ id, sira: i + 1 });
  });
  const duran = new Set(kalan.map((k) => k.id));
  return { kalan, yeni, kaldirilan: eski.filter((m) => !duran.has(m.id)).map((m) => m.id) };
}

// Kişi hangi maddeleri gördüyse onlar yazılır: madde eklenmiş, kaldırılmış ya da metni değişmişse null döner. Yalnız sıra değiştiyse geçerlidir.
export function doldurulanMaddeler(etkin: readonly KontrolMaddesi[], isaretler: KontrolDoldurma['isaretler']): { metin: string; isaretli: boolean }[] | null {
  const isaret = new Map(isaretler.map((x) => [x.maddeId, x.isaretli]));
  if (isaret.size !== etkin.length || etkin.some((m) => !isaret.has(m.id))) return null;
  return etkin.map((m) => ({ metin: m.metin, isaretli: isaret.get(m.id)! }));
}

const kisalt = (m: string, n: number): string => (m.length <= n ? m : `${m.slice(0, n - 1).trimEnd()}…`);
const GOSTERILEN_EKSIK = 3;
// Kaliteye giden haber: serbest not, şoför ve fiyat girmez. eksikler null ise liste hiç doldurulmamıştır.
export function haberMetni(g: { firmalar: readonly string[]; durak: string | null; gun: string; irsaliyeler: readonly string[]; eksikler: readonly string[] | null }): string {
  const yer = [...new Set([...g.firmalar, ...(g.durak === null ? [] : [g.durak])])].map((x) => kisalt(x, 80)).join(', ');
  const eksik = g.eksikler === null ? 'Kontrol listesi doldurulmadan teslim edildi.'
    : `İşaretlenmeyen ${String(g.eksikler.length)} madde: ${g.eksikler.slice(0, GOSTERILEN_EKSIK).map((m) => kisalt(m, 60)).join('; ')}${g.eksikler.length > GOSTERILEN_EKSIK ? ` ve ${String(g.eksikler.length - GOSTERILEN_EKSIK)} madde daha` : ''}.`;
  return [
    [yer === '' ? 'Firması yazılmamış sevk' : yer, g.gun.split('-').reverse().join('.'), g.irsaliyeler.length > 0 ? `irsaliye ${kisalt(g.irsaliyeler.join(', '), 80)}` : ''].filter(Boolean).join(' · '),
    eksik,
  ].join('\n');
}

// Aynı durağın haberi ve listesi bu anahtarla birleşir. Plansız elle kapatılan işin durağı yoktur: iş ve kapatıldığı gün sayılır.
export const durakAnahtari = (gun: string, aracId: number, noktaId: number | null, alis: boolean, isId: number, seferNo: number): string =>
  `durak:${gun}:${String(aracId)}:${noktaId === null ? `is${String(isId)}` : String(noktaId)}${alis ? ':al' : ''}${seferNo > 1 ? `:s${String(seferNo)}` : ''}`;
export const plansizAnahtar = (gun: string, isId: number): string => `is:${gun}:${String(isId)}`;
// Aynı firmanın aynı gün kapıdan aldıkları tek teslimdir.
export const kapidanAnahtari = (gun: string, firmaId: number | null, kalemId: number): string => `kapi:${gun}:${firmaId === null ? `kalem${String(kalemId)}` : String(firmaId)}`;
