import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { kisaParca, LogoRozeti, logoRozetTonu, type KisaKayit, type KisaTarif, type LogoRozetBilgisi } from '../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import { logoBelgeNo } from '../ekran/logo-satiri.tsx';
import { onTalepUyarilari } from './OnTalepler.tsx';
import { talepMusteriTermini } from './ortak.ts';
import { talepTermini, type Kalem } from './nerede.ts';
import { kalemMiktari, TalepGecikmesi, TerminsizKalem } from './talep-kalem-satiri.tsx';
import { onTermini, SEBEP_ADI, siparisReferansi, type TalepSatiri } from './TalepListesi.tsx';

// Logo'ya gidemeyen talep; gitmiş ya da sırada olanın rozeti "Ayrıntı"dadır.
const logoSorunu = (b: LogoRozetBilgisi | null): boolean => b !== null && ['uyari', 'hata'].includes(logoRozetTonu(b));

// Talepler, telefonda kısa kayıt (5238): ne isteniyor, kaç kalem ve neredeler, ne zamana ve kim istiyor; yanında sıradaki iş.
// `eslesen`: aramanın bulduğu, talebin kendi satırında yazmayan kalemler.
export const kisaTalep = (logoBilgisi: (t: Talebim) => LogoRozetBilgisi | null, eslesen: (t: Talebim) => readonly Kalem[] = () => []): KisaTarif<TalepSatiri> => (x, sutun) => {
  // Yalnız bir türde dolan sütunlar: boş olduğu türde etiketi "Ayrıntı"da durmaz.
  const ortak = { baslik: sutun('talep'), rozet: sutun('durum'), not: kisaParca(null, 'ayrinti', 'termin', 'tarih', 'eden', 'emir-iptali', 'eksik') } satisfies KisaKayit;
  const ihtiyac = (gun: string | null | undefined, siparisTermini: string | null) => kisaParca(gun ? `İhtiyaç ${tarihMetni(gun)}` : siparisReferansi(siparisTermini), 'ihtiyac');
  // Numarası ve talep edeni olmayan ön talepte sebebi yazar.
  if (x.tur === 'on') {
    return { ...ortak, alt: [kisaParca(SEBEP_ADI[x.o.kaynak], 'sebep', 'no')], satirlar: [[sutun('kalem')], [ihtiyac(x.o.gerekenTarih, onTermini(x.o))], onTalepUyarilari(x.o).map((u) => kisaParca(u))] };
  }
  if (x.tur === 'logo') {
    const logoNo = x.b.no === null ? null : kisaParca(`Logo no: ${x.b.logoNo}`, 'no');
    return { ...ortak, alt: [kisaParca(logoBelgeNo(x.b), 'no'), logoNo, sutun('tarih')], satirlar: [[sutun('kalem')], [ihtiyac(x.b.termin, null)], [sutun('eksik')]] };
  }
  const logo = logoBilgisi(x.t);
  const termin = talepTermini(x.t);
  const bulunan = eslesen(x.t);
  return {
    ...ortak,
    alt: [sutun('no'), sutun('tarih')],
    satirlar: [
      [x.t.oncelik === 'acil' ? sutun('oncelik') : null, sutun('kalem')],
      [ihtiyac(x.t.ihtiyacTarihi, talepMusteriTermini(x.t)), x.t.talepEdenAdi || x.t.benim ? sutun('eden') : null],
      [termin === null ? null : kisaParca(<span className="sa-tl-termin"><span>{`Termin ${tarihMetni(termin.gun)}`}</span><TalepGecikmesi t={x.t} /><TerminsizKalem n={termin} /></span>, 'termin')],
      bulunan.slice(0, 2).map((k) => kisaParca(<b>{[k.ad, kalemMiktari(k)].filter(Boolean).join(' · ')}</b>)),
      [sutun('emir-iptali'), sutun('eksik')],
    ],
    uyarilar: logoSorunu(logo) ? [[kisaParca(<LogoRozeti bilgi={logo} baslik />, 'logo')]] : [],
  };
};
