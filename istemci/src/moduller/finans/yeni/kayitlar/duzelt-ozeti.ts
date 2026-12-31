import { belgeToplami, type BelgeToplami } from '#paylasilan/finans-motor/kdv.ts';
import type { FormOzetSatiri } from '../../../../ortak/arayuz/index.ts';
import { kurusluMetin, tarih } from '../bicim.ts';
import { sayi, yuvarla, type Belge } from '../donustur.ts';
import { butceVar, kdvKilitli, noKilidi, noVar, tutarKilitli, type DuzeltDegerleri } from './kurallar-duzelt.ts';
import { tutarHatasi, tutarSayisi } from '../sayi-alani.ts';

// "Kaydı düzenle" formunun özeti (5502). Hesap sunucunun kuralıdır (belgeToplami); kilitli tutar ve oran belgeden okunur.

/** Tutar okunamıyorsa null. */
export function duzeltToplami(b: Belge, d: DuzeltDegerleri): BelgeToplami | null {
  if (!tutarKilitli(b) && tutarHatasi(d.amount) !== null) return null;
  return belgeToplami(tutarKilitli(b) ? b.tutar : yuvarla(tutarSayisi(d.amount)).toFixed(2), kdvKilitli(b) ? b.kdvOrani : d.kdv, b.tevkifatPay, b.tevkifatPayda);
}

/** Değişen alanların adı. Yazıya değil değere bakılır: 100 ile 100,00 aynıdır, boş vade belge tarihidir. */
export function degisenler(b: Belge, ilk: DuzeltDegerleri, d: DuzeltDegerleri): string[] {
  const tutar = (x: DuzeltDegerleri): string | number => (tutarHatasi(x.amount) === null ? yuvarla(tutarSayisi(x.amount)) : x.amount.trim());
  const alanlar: [string, boolean, (x: DuzeltDegerleri) => string | number][] = [
    ['fatura no', noVar(b) && noKilidi(b) === null, (x) => x.no.trim()], ['belge tarihi', true, (x) => x.date], ['kategori', true, (x) => x.cat],
    ['birim', butceVar(b), (x) => x.birim], ['bütçe kalemi', butceVar(b), (x) => x.kalem], ['firma', b.firmaId !== null, (x) => x.party.trim()],
    ['açıklama', true, (x) => x.desc.trim()], ['tutar', !tutarKilitli(b), tutar], ['KDV', !kdvKilitli(b), (x) => x.kdv], ['vade', true, (x) => x.due || x.date],
  ];
  return alanlar.filter(([, yazilir, oku]) => yazilir && oku(ilk) !== oku(d)).map(([ad]) => ad);
}

/** Dar pencerede özetin satırları çizilmez: toplamın neden farklı olduğu tutarın altında yazar. */
export function kdvNotu(b: Belge, d: DuzeltDegerleri): string | null {
  const t = duzeltToplami(b, d);
  if (t === null || Number(t.kdv) === 0) return null;
  return `KDV ${kurusluMetin(Number(t.kdv), b.paraBirimi)}${b.tevkifatPay === null ? '' : `, tevkifat −\u2060${kurusluMetin(Number(t.tevkifat), b.paraBirimi)}`}`;
}

export function duzeltOzeti(b: Belge, kayitli: DuzeltDegerleri, d: DuzeltDegerleri, hatalar: Partial<Record<keyof DuzeltDegerleri, string>>): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const t = duzeltToplami(b, d), degisen = degisenler(b, kayitli, d);
  const para = (x: string): string => kurusluMetin(Number(x), b.paraBirimi);
  return {
    sonuc: t === null ? 'Tutar yazılmadı' : `Toplam ${para(t.toplam)}`,
    satirlar: [
      { ad: 'Değişen', deger: degisen.length === 0 ? 'yok' : degisen.join(', '), yon: 'ayni' },
      ...(hatalar.no === undefined ? [] : [{ ad: 'Fatura no', deger: null, zorunlu: true, git: 'no' }]),
      { ad: 'Belge tarihi', deger: hatalar.date === undefined ? tarih(d.date) : null, zorunlu: true, git: 'date' },
      ...(b.firmaId === null ? [] : [{ ad: 'Firma', deger: hatalar.party === undefined ? d.party.trim() : null, zorunlu: true, git: 'party' }]),
      { ad: 'Vade', deger: d.due ? tarih(d.due) : d.date ? tarih(d.date) : null, ...(d.due ? {} : { varsayilan: 'belge tarihi' }), git: 'due' },
      { ad: 'Tutar', deger: t === null ? null : para(String(tutarKilitli(b) ? sayi(b.tutar) : yuvarla(tutarSayisi(d.amount)))), zorunlu: true, git: 'amount' },
      ...(t === null ? [] : [
        { ad: `KDV %${String(sayi(kdvKilitli(b) ? b.kdvOrani : d.kdv))}`, deger: para(t.kdv), yon: 'ayni' as const },
        ...(b.tevkifatPay === null ? [] : [{ ad: `Tevkifat ${String(b.tevkifatPay)}/${String(b.tevkifatPayda)}`, deger: `−${para(t.tevkifat)}`, yon: 'ayni' as const }]),
        { ad: 'Toplam', deger: para(t.toplam), yon: 'ayni' as const },
      ]),
    ],
  };
}
