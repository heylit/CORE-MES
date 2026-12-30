import type { FormOzetSatiri } from '../../../ortak/arayuz/index.ts';
import type { AkisDegerleri, AkisHatalari } from './akislar.ts';
import { kisaTarih, kurusluMetin, tarih } from './bicim.ts';
import type { HazirVeri } from './donustur.ts';
import { addDays } from './motor.ts';
import { dagitimMetni, type OdemePlani } from './odeme-plani.ts';

/** Tahsilat, ödeme ve çek formunun özeti (5502): paranın ne zaman, nereden geçeceği ve hangi faturaları kapatacağı. */
export function odemeOzeti(d: AkisDegerleri, h: AkisHatalari, p: OdemePlani, V: HazirVeri, gelir: boolean): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const belli = p.tutar > 0 && h.amount === undefined && h.capraz === undefined, hesap = V.hesapById.get(Number(d.hesap)), { tam, kismi } = dagitimMetni(p, V);
  const para = (): FormOzetSatiri => {
    if (!p.cekli) return { ad: gelir ? 'Paranın girdiği hesap' : 'Paranın çıktığı hesap', deger: hesap && h.hesap === undefined && d.date ? `${hesap.ad}, ${kisaTarih(d.date)}` : null, zorunlu: true, git: 'hesap' };
    return { ad: d.method === 'senet' ? 'Senet vadesi' : 'Çek vadesi', deger: d.cdue ? tarih(d.cdue) : d.date ? tarih(addDays(d.date, 30)) : null, ...(d.cdue ? {} : { varsayilan: '30 gün sonra' }), git: 'cdue' };
  };
  return {
    sonuc: belli ? `Toplam ${kurusluMetin(p.tutar, p.pb)}` : h.amount === undefined ? 'Çapraz kur eksik' : 'Tutar yazılmadı',
    satirlar: [
      { ad: gelir ? 'Kimden' : 'Kime', deger: h.party === undefined ? d.party.trim() : null, zorunlu: true, git: 'party' },
      { ad: 'Tutar', deger: p.tutar > 0 && h.amount === undefined ? kurusluMetin(p.tutar, p.pb) : null, zorunlu: true, ...(p.faturalardan && p.tutar > 0 ? { varsayilan: 'faturalardan' } : {}), git: 'amount' },
      ...(p.cekli && p.pb !== 'TRY' ? [{ ad: 'Kur', deger: h.pbKur === undefined ? d.pbKur.trim() : null, zorunlu: true, git: 'pbKur' }] : []),
      ...(p.kurlu.length > 0 ? [{ ad: 'Çapraz kur', deger: h.capraz === undefined ? d.capraz.trim() : null, zorunlu: true, git: 'capraz' }] : []),
      para(),
      ...(belli ? [
        { ad: 'Kapanan', deger: [tam, kismi].filter((x) => x !== null).join(', ') || 'Fatura yok', yon: 'ayni' as const },
        ...(p.avans > 0 ? [{ ad: 'Avans', deger: kurusluMetin(p.avans, p.pb), yon: 'ayni' as const }] : []),
      ] : []),
    ],
  };
}
