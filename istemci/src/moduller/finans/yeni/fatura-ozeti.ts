import { belgeToplami, kdvDahildenNet, kdvTutari, type BelgeToplami } from '#paylasilan/finans-motor/kdv.ts';
import type { FormOzetSatiri } from '../../../ortak/arayuz/index.ts';
import { tevkifatPayi, type AkisDegerleri, type AkisHatalari } from './akislar.ts';
import { kisaTarih, kurusluMetin, tarih } from './bicim.ts';
import { sayi, yuvarla, type Belge, type HazirVeri } from './donustur.ts';
import { addDays } from './motor.ts';
import { tutarHatasi, tutarSayisi } from './sayi-alani.ts';

// Satış, alış ve iade formlarının özeti (5502). Hesap sunucunun kuralıdır (belgeToplami): özette yazan tutar kaydedilen belgenin tutarıdır.

type FaturaDegerleri = Pick<AkisDegerleri, 'amount' | 'kdv' | 'incl' | 'tevk'>;
/** `dahil`: tevkifat düşülmeden KDV dahil tutar; siparişin kalanı ve Logo toplamı bununla karşılaştırılır. */
export interface FaturaTutari extends BelgeToplami { net: string; dahil: number }

/** Tutar okunamıyor, oran seçilmemiş ya da KDV dahil toplam kuruşa uymuyorsa null. */
export function faturaTutari(d: FaturaDegerleri): FaturaTutari | null {
  if (d.kdv === '' || tutarHatasi(d.amount) !== null) return null;
  const a = tutarSayisi(d.amount), net = d.incl ? kdvDahildenNet(a.toFixed(2), d.kdv) : yuvarla(a).toFixed(2);
  return net === null ? null : { net, dahil: yuvarla(Number(net) + Number(kdvTutari(net, d.kdv))), ...belgeToplami(net, d.kdv, ...tevkifatPayi(d)) };
}

export function iadeTutari(asil: Belge | undefined, amount: string): BelgeToplami | null {
  if (asil === undefined || tutarHatasi(amount) !== null) return null;
  return belgeToplami(yuvarla(tutarSayisi(amount)).toFixed(2), asil.kdvOrani, asil.tevkifatPay, asil.tevkifatPayda);
}

const toplamSatirlari = (t: BelgeToplami, oran: number, tevkifat: string | null, para: (x: string) => string): FormOzetSatiri[] => [
  { ad: `KDV %${String(oran)}`, deger: para(t.kdv), yon: 'ayni' },
  ...(tevkifat === null ? [] : [{ ad: `Tevkifat ${tevkifat}`, deger: `−${para(t.tevkifat)}`, yon: 'ayni' as const }]),
  { ad: 'Toplam', deger: para(t.toplam), yon: 'ayni' },
];

/** `vadeKaynagi`: vadeyi kişi yazmadıysa nereden geldiği; yazdıysa null. */
export function faturaOzeti(d: AkisDegerleri, h: AkisHatalari, V: HazirVeri, gelir: boolean, vadeKaynagi: string | null): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const t = faturaTutari(d), para = (x: string): string => kurusluMetin(Number(x), d.pb);
  const hesap = V.hesapById.get(Number(d.hesap)), kaynak = (x: string | null) => (x === null ? {} : { varsayilan: x });
  const odeme = (): FormOzetSatiri => {
    if (d.method === 'pesin') return { ad: gelir ? 'Paranın girdiği hesap' : 'Paranın çıktığı hesap', deger: hesap && d.date ? `${hesap.ad}, ${kisaTarih(d.date)}` : null, zorunlu: true, git: 'hesap' };
    if (d.method === 'cek') return { ad: `${d.ckind} vadesi`, deger: d.cdue ? tarih(d.cdue) : d.date ? tarih(addDays(d.date, 30)) : null, ...kaynak(d.cdue ? null : 'fatura tarihinden 30 gün sonra'), git: 'cdue' };
    if (h.due !== undefined) return { ad: 'Vade', deger: null, zorunlu: true, git: 'due' };
    return { ad: 'Vade', deger: d.due ? tarih(d.due) : d.date ? tarih(d.date) : null, ...kaynak(d.due ? vadeKaynagi : 'fatura tarihi'), git: 'due' };
  };
  return {
    sonuc: t === null ? (h.amount === undefined ? 'KDV oranı seçilmedi' : 'Tutar yazılmadı') : `Toplam ${para(t.toplam)}`,
    satirlar: [
      { ad: gelir ? 'Müşteri' : 'Tedarikçi', deger: h.party === undefined ? d.party.trim() : null, zorunlu: true, git: 'party' },
      { ad: 'Fatura tarihi', deger: h.date === undefined ? tarih(d.date) : null, zorunlu: true, git: 'date' },
      { ad: 'Tutar', deger: h.amount === undefined ? para(t?.net ?? String(tutarSayisi(d.amount))) : null, zorunlu: true, git: 'amount' },
      ...(h.kdv === undefined ? [] : [{ ad: 'KDV oranı', deger: null, zorunlu: true, git: 'kdv' }]),
      ...(d.pb === 'TRY' ? [] : [{ ad: 'Kur', deger: h.pbKur === undefined ? d.pbKur.trim() : null, zorunlu: true, git: 'pbKur' }]),
      ...(t === null ? [] : toplamSatirlari(t, sayi(d.kdv), d.tevk === '' ? null : d.tevk, para)),
      odeme(),
    ],
  };
}

export function iadeOzeti(d: AkisDegerleri, h: AkisHatalari, V: HazirVeri): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const a = V.belgeById.get(Number(d.asil)), t = iadeTutari(a, d.amount), pb = a?.paraBirimi ?? 'TRY';
  const para = (x: string): string => kurusluMetin(Number(x), pb);
  return {
    sonuc: t !== null ? `İade toplamı ${para(t.toplam)}` : h.amount === undefined ? 'Fatura seçilmedi' : 'Tutar yazılmadı',
    satirlar: [
      { ad: 'İade edilen fatura', deger: a === undefined ? null : a.belgeNo ?? `${kisaTarih(a.belgeTarihi)} tarihli`, zorunlu: true, git: 'asil' },
      // Fatura seçilmeden para birimi bilinmez: yalnız sayı yazar.
      { ad: 'İade tutarı', deger: h.amount !== undefined ? null : a === undefined ? d.amount.trim() : para(String(tutarSayisi(d.amount))), zorunlu: true, git: 'amount' },
      { ad: 'Tarih', deger: h.date === undefined ? tarih(d.date) : null, zorunlu: true, git: 'date' },
      ...(t === null || a === undefined ? [] : toplamSatirlari(t, sayi(a.kdvOrani), a.tevkifatPay === null ? null : `${String(a.tevkifatPay)}/${String(a.tevkifatPayda)}`, para)),
    ],
  };
}
