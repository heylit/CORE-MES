import { yazilamayanAdedi } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { yazilamayanOzetleri, type SayimYazimiKipi } from './kurallar.ts';
import type { AcikSayimSatiri } from './sorgular.ts';

// 4770: SmartES'ten okunup CORE'a henüz yazılmamış sayım. Üretim girişi tablosu bu adımda "Eksik girilmiş" yerine bunu yazar: kişi elle
// girerse aynı sayım yazılınca iki kez olur.
export interface TakiliSayim {
  // yazilamadi: CORE reddetti ya da kişi eşlenmemiş. bekliyor: onay, terminal işi kararı, fire eşlemesi, sayaç düşüşü ya da sıra. gecmis: geçmiş sayım okuması bitmedi.
  tur: 'yazilamadi' | 'bekliyor' | 'gecmis';
  // Hepsi yazılınca sağlama eklenecek net adet (düzeltme düşülür, hatalı girmez); geçmiş okumasında bilinmez, 0.
  saglam: number;
  metin: string;
  // Nedenlerin tamamı (ne yapılacağı dahil).
  ayrinti: string;
  // Kişinin yapacağı iş yok; sıradaki okuma turunda düzelir.
  kendiliginden: boolean;
}

const ONAY = 'Onay bekliyor';
export const SIRADA = 'Sırada, kendiliğinden yazılır';
export const AKTARIM_KAPALI = 'Sayım aktarımı kapalı';
const BEKLEME: Readonly<Partial<Record<string, string>>> = {
  'fire-eslenmedi': 'Fire adı eşlenmedi; Eşlemeler > Fire’de eşlenince kendiliğinden yazılır.',
  'eksi-fark': 'SmartES sayacı düştü; onaylanırsa sağlamdan düşer.',
  'bag-oncesi': 'SmartES kaydı eşlenmeden önce sayılmış; "Üretim sayılarını göster" penceresinden alınır.',
  'terminal-isi': 'Aynı parçalar terminalde de sayılmış olabilir; onay bekliyor.',
};

interface Ayar { kip: SayimYazimiKipi; aktarimAcik: boolean }
const beklemeNedeni = (s: AcikSayimSatiri, a: Ayar): string =>
  (s.bekleme === null ? undefined : BEKLEME[s.bekleme]) ?? (!s.dogrudan || a.kip === 'onayla' ? ONAY : a.aktarimAcik ? SIRADA : AKTARIM_KAPALI);

const kisalar = (o: { nedenler: { kisa: string }[] }): string => o.nedenler.map((n) => n.kisa).join(', ');
const metinler = (o: { nedenler: { metin: string }[] }): string => o.nedenler.map((n) => n.metin).join(' ');

export function takiliSayimOzetleri(satirlar: readonly AcikSayimSatiri[], ayar: Ayar, gecmis: ReadonlyMap<number, { metin: string; kendiliginden: boolean }>): Map<number, TakiliSayim> {
  const yazilamayan = yazilamayanOzetleri(satirlar.filter((s) => s.yazilamayan));
  const bekleyen = yazilamayanOzetleri(satirlar.filter((s) => !s.yazilamayan).map((s) => ({ ...s, hata: beklemeNedeni(s, ayar) })));
  const sonuc = new Map<number, TakiliSayim>();
  for (const id of new Set([...yazilamayan.keys(), ...bekleyen.keys(), ...gecmis.keys()])) {
    const [y, b, g] = [yazilamayan.get(id), bekleyen.get(id), gecmis.get(id)];
    const parca = (yaz: (o: { nedenler: { kisa: string; metin: string }[] }) => string): string => [
      ...(y === undefined ? [] : [`${yazilamayanAdedi(y)} · ${yaz(y)}`]),
      ...(b === undefined ? [] : [`${y === undefined ? '' : 'bekleyen '}${yazilamayanAdedi(b)} · ${yaz(b)}`]),
      ...(g === undefined ? [] : [g.metin]),
    ].join('; ');
    sonuc.set(id, {
      tur: y !== undefined ? 'yazilamadi' : b !== undefined ? 'bekliyor' : 'gecmis',
      saglam: [y, b].reduce((t, o) => t + (o === undefined ? 0 : o.saglam - o.duzeltme), 0),
      metin: parca(kisalar), ayrinti: parca(metinler),
      kendiliginden: y === undefined && (b === undefined || b.nedenler.every((n) => n.kisa === SIRADA)) && (g === undefined || g.kendiliginden),
    });
  }
  return sonuc;
}
