import type { IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { kisaParca, type KisaTarif } from '../../ortak/arayuz/index.ts';
import { kisaAnMetni } from '../../ortak/veri/zaman-metni.ts';
import { birimliMiktar } from './gorunum.ts';
import { ADETLER, EYLEM, TUR, malzemeAltYazisi, ozetSatiri, parcaStatusu, satirNedeni } from './Isler.tsx';

const yeri = (nereden: string | null, nereye: string | null): string | null =>
  (nereden && nereye ? `${nereden} → ${nereye}` : nereden ? `Nereden: ${nereden}` : nereye ? `Nereye: ${nereye}` : null);

// Depo işleri, telefonda kısa kayıt (5238): ne, ne kadar, nereden nereye, ne zaman ve kimden; yanında yapılacak düğme.
export const kisaIs: KisaTarif<IsSatiri> = (s, sutun) => {
  const yapilir = s.eylemler.filter((e) => EYLEM[e.anahtar].hedef(s, e.kayitId) !== null);
  const pasifler = s.pasifEylemler ?? [];
  const neden = satirNedeni(s);
  // Düğmesi işi söylemeyen satırda ("Aç" ya da düğmesiz) işin türü numaranın önünde yazar.
  const tur = [...yapilir, ...pasifler].some((e) => EYLEM[e.anahtar].birincil) ? null : kisaParca(TUR[s.tur].ad, 'tur');
  const no = ozetSatiri(s) ? null : kisaParca(s.no, 'no');
  const konu = kisaParca(s.ozet, 'ozet', ...(ozetSatiri(s) ? ['no'] : []));
  // 5812: eksinin kimin olduğu türün yerini alır, uzun olduğu için kendi satırındadır.
  const eksiSahibi = s.anahtar.startsWith('kapali-eksi:') ? konu : null;
  // Nereden sütunu işin kendi numarasını yazıyorsa (sipariş) numara iki kez yazılmaz.
  const nereden = s.nereden === s.no ? null : s.nereden;
  const kimden = s.kimden ?? (s.zaman !== null && s.anahtar.startsWith('sayim:') ? 'Sayım süresi doldu' : null);
  return {
    // Malzemenin altında kodu ya da firması yazan sütun "Ayrıntı"da kalır.
    baslik: s.malzeme === null ? no ?? konu : kisaParca(s.malzeme, ...(malzemeAltYazisi(s) === null ? ['malzeme'] : [])),
    rozet: sutun('durum'),
    alt: s.malzeme === null ? [tur, no && konu] : [eksiSahibi === null ? tur : null, sutun('kalite'), sutun('olcu'), no],
    satirlar: [
      [eksiSahibi],
      [kisaParca(parcaStatusu(s))],
      [
        s.lotKalite === 'serbest' ? null : sutun('lotKalite'),
        kisaParca(s.miktar === null ? null : s.birim ? birimliMiktar(s.miktar, s.birim) : `Miktar ${birimliMiktar(s.miktar, null)}`, 'miktar'),
        kisaParca(yeri(nereden, s.nereye), 'nereden', 'nereye'),
      ],
      ADETLER.map((a) => { const n = a.deger(s); return n === null ? null : kisaParca(`${a.baslik} ${String(n)}`, a.anahtar); }),
      // Tarihi bilinmeyen işte sütun "Ayrıntı"da "Tarihi yok" der.
      s.zaman === null ? [kisaParca(kimden)] : [kisaParca(<time dateTime={s.zaman}>{kisaAnMetni(s.zaman)}</time>, 'zaman'), kisaParca(kimden, 'zaman')],
    ],
    not: neden !== null ? kisaParca(neden, 'neden') : kisaParca(s.aciklama, 'aciklama'),
    // Depodan yapılacak bir şey yoksa işlem hücresi yalnız çizgidir; kapalı kayıtta tek başına durmaz.
    ...(yapilir.length + pasifler.length === 0 ? { sag: null } : {}),
  };
};
