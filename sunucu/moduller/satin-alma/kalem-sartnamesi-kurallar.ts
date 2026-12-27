import type { AtifGirdisi, IsEmriSartnamesi, ParametreDegeri } from '#paylasilan/sozlesme/rota.ts';
import type { KalemSartnamesi } from '#paylasilan/sozlesme/satin-alma.ts';

// 5314: iş emrine sabitlenen şartnamenin tedarikçi belgesine (Satınalma Sipariş Emri, Teklif Talep Formu) basılacak metni. Sürüm ve değer
// sabitlenendir. İç bilgi basılmaz: müşteri, müşteri belge no, terminal notu, değişiklik notu. Değeri olmayan alan yazılmaz. Standardın notu
// basılır, çünkü koşul taşır ("parça bağlantı elemanıysa"); yazılmazsa standart koşulsuz istenmiş olur.
const ROL_ADI: Readonly<Record<AtifGirdisi['rol'], string>> = { yontem: 'yöntem', kabul: 'kabul', test: 'test', olcum: 'ölçüm', malzeme: 'malzeme', gosterim: 'gösterim' };
// Belgede sığmayan blok bütünüyle sonraki sayfaya geçer; sayfadan uzun tek paragraf ise taşar. Uzun liste bu uzunlukta parçalara bölünür.
const PARCA_EN_COK = 900;

const sade = (m: string): string => m.replace(/\s+/g, ' ').trim();
const sayi = (n: number): string => String(n).replace('.', ',');
function deger(d: ParametreDegeri, tur: string, birim: string | null): string {
  const b = birim ? ` ${birim}` : '';
  if (d === null) return '';
  if (typeof d === 'boolean') return d ? 'Evet' : 'Hayır';
  if (typeof d === 'number') return `${sayi(d)}${b}`;
  if (typeof d === 'string') return d;
  const [alt, ust] = d;
  if (tur === 'aralik' && typeof alt === 'number' && typeof ust === 'number') return `${sayi(alt)}${alt < 0 || ust < 0 ? ' – ' : '–'}${sayi(ust)}${b}`;
  return d.join(', ');
}
function parcala(ogeler: readonly string[], ayirac: string, etiket = ''): string[] {
  const satirlar: string[] = [];
  let son = etiket;
  let bos = true;
  for (const o of ogeler) {
    if (!bos && son.length + ayirac.length + o.length > PARCA_EN_COK) { satirlar.push(son); son = o; } else son = bos ? son + o : son + ayirac + o;
    bos = false;
  }
  return bos ? satirlar : [...satirlar, son];
}

export function kalemSartnamesi(s: Pick<IsEmriSartnamesi, 'degerler'> & { sartname: { kod: string; ad: string };
  surum: Pick<IsEmriSartnamesi['surum'], 'surumNo' | 'parametreler' | 'atiflar' | 'istenenBelgeler'> }): KalemSartnamesi {
  const alanlar = s.surum.parametreler.flatMap((p) => {
    const m = sade(deger(s.degerler[p.anahtar] ?? null, p.tur, p.birim));
    return m === '' ? [] : [`${sade(p.ad)}: ${m}`];
  });
  return {
    ad: `${s.sartname.kod} ${sade(s.sartname.ad)}, sürüm ${String(s.surum.surumNo)}`,
    ayrinti: [
      ...parcala(alanlar, ' · '),
      ...parcala(s.surum.atiflar.map((a) => `${sade(a.standart.numara)} (${ROL_ADI[a.rol]}${sade(a.not ?? '') === '' ? '' : `: ${sade(a.not!)}`})`), ', ', 'Standart: '),
      ...parcala(s.surum.istenenBelgeler.map(sade).filter(Boolean), ', ', 'İstenen belge: '),
    ],
  };
}
