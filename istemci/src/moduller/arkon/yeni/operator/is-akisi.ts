import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { IsinMalzemesi, MalzemePayi } from '../../../stok/disari.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { HAZIRLIK_DURDU } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { bulunmaEki } from './baslayacak-makine.ts';

// İş akışı: her işte aynı dört adım, aynı sırada. Şimdiki adım en çok birdir; üretim sürerken teslim edilecek parça Teslim et'i ayrıca bekletir.
export type AkisAdimKimligi = 'al' | 'hazirlik' | 'uretim' | 'et';
// kapali: kişinin yetkisi yoktur, basılmaz.
export type AkisHali = 'simdi' | 'bekler' | 'uyari' | 'bitti' | 'sonra' | 'kapali';
export interface AkisAdimi { id: AkisAdimKimligi; ad: string; simge: SimgeAdi; yazi: string; hal: AkisHali; ayrinti: string | null }
export interface AkisGirdisi {
  durum: string; iyi: number; hedef: number;
  // Ne iyi ne hatalı yazılmış adet.
  kalan: number;
  // Eksik zorunlu madde: başlamadan önce baştakiler, hedef dolunca bitirmedekiler de.
  // zorunlu: bu işteki bütün zorunlu madde sayısı.
  hazirlik: { hal: 'okunuyor' | 'okunamadi' } | { hal: 'okundu'; eksik: number; zorunlu: number };
  // sureDk: tanımlı ayar süresi. yapildi: iş Hazırlık'tan geçti mi; null: bilinmiyor (kaydı gelmeyen iş), geçti ya da geçmedi denmez.
  ayar: { sureDk: number | null; yapildi: boolean | null };
  // İşi Başlat'ın kapalı olduğu işte (yetki yok, SmartES, beklemede) Üretim şimdiki adım olmaz.
  uretimAcik: boolean;
  malzeme: IsinMalzemesi;
}
type Yazi = readonly [yazi: string, hal: AkisHali];

const adetli = (p: MalzemePayi, birlikte: string, tek: string): string => (p.adet === null ? tek : `${sayi(p.adet)} ${birlikte}`);
const OKUNMAYAN: Record<Exclude<IsinMalzemesi['hal'], 'okundu'>, Yazi> = { 'yetki-yok': ['Yetki yok', 'kapali'], okunamadi: ['Okunmadı', 'uyari'], okunuyor: ['Okunuyor', 'sonra'] };

function alYazisi(m: IsinMalzemesi, bitti: boolean): Yazi {
  if (m.hal !== 'okundu') return OKUNMAYAN[m.hal];
  const o = m.ozet;
  if (o.gelen.satir > 0) return [adetli(o.gelen, 'geldi', 'Geldi'), 'bekler'];
  // Biten adım malzeme listesinden düşer: girdisi varken "Gerekmez" denmez. Liste bu iş için okunmadan da denmez.
  if (o.girdi === 0) return bitti ? ['Bitti', 'sonra'] : m.liste === 'okundu' ? ['Gerekmez', 'bitti'] : OKUNMAYAN[m.liste];
  if (o.elde === null || o.eksik === null) return ['Elde ?', 'sonra'];
  if (o.eksik > 0) return o.bekleyen === null ? [`${sayi(o.eksik)} eksik`, 'uyari'] : [`${sayi(o.eksik)} ${o.bekleyen}`, 'sonra'];
  return [o.elden === null || o.elde === 0 ? `Elde ${sayi(o.elde)}` : `OP${String(o.elden)}'${bulunmaEki(String(o.elden))}n burada: ${sayi(o.elde)}`, 'bitti'];
}
// tamami: işin bütün parçası sayıldı; üretim sürerken depoda duran sayı yazar ama adım bitmiş sayılmaz.
function etYazisi(m: IsinMalzemesi, bitti: boolean, tamami: boolean): Yazi {
  if (m.hal !== 'okundu') return OKUNMAYAN[m.hal];
  const o = m.ozet;
  if (o.hazir.satir > 0) return [adetli(o.hazir, 'hazır', 'Hazır'), 'bekler'];
  if (o.fason.satir > 0) return [adetli(o.fason, 'fasona', 'Fasona'), 'sonra'];
  if (o.depoda.satir > 0) return [adetli(o.depoda, 'depoda', 'Depoda'), tamami ? 'bitti' : 'sonra'];
  if (o.belirsiz.satir > 0) return ['Yeri belirsiz', 'uyari'];
  if (o.burada.satir > 0) return [adetli(o.burada, 'burada', 'Burada'), 'sonra'];
  if (o.kalite.satir > 0) return [adetli(o.kalite, 'kalitede', 'Kalitede'), 'sonra'];
  return bitti && (o.edilen ?? 0) > 0 ? ['Edildi', 'bitti'] : ['Parça yok', 'sonra'];
}
function hazirlikYazisi(g: AkisGirdisi, basladi: boolean): Yazi {
  if (g.hazirlik.hal === 'okunamadi') return ['Okunmadı', 'uyari'];
  if (g.durum === HAZIRLIK_DURDU) return ['Durdu', 'uyari'];
  if (g.durum === 'setup') return ['Sürüyor', 'sonra'];
  if (g.hazirlik.hal !== 'okundu') return ['Okunuyor', 'sonra'];
  const { eksik, zorunlu } = g.hazirlik;
  if (eksik > 0) return [`${sayi(eksik)} madde`, basladi ? 'uyari' : 'sonra'];
  // Tik yalnız yapılmış ayarındır: maddesi olmayan ya da işaretlenmiş iş ayarlanmış sayılmaz.
  if (basladi) return g.ayar.yapildi === true ? ['Tamam', 'bitti'] : [g.ayar.yapildi === false ? 'Ayar kaydı yok' : 'Maddeler tamam', 'sonra'];
  if (g.ayar.yapildi === true) return ['Ayar yapıldı', 'sonra'];
  if (g.ayar.sureDk !== null && g.ayar.sureDk > 0) return [`Ayar yapılmadı, ${sayi(g.ayar.sureDk)}\u00a0dk`, 'sonra'];
  return [zorunlu === 0 ? 'Zorunlu madde yok' : 'Maddeler tamam', 'sonra'];
}

export function akisKarari(g: AkisGirdisi): AkisAdimi[] {
  const hazirlikta = g.durum === 'setup' || g.durum === HAZIRLIK_DURDU;
  const basladi = g.durum !== 'queued' && !hazirlikta, bitti = g.durum === 'done', dolu = g.hedef > 0 && g.kalan === 0;
  const o = g.malzeme.hal === 'okundu' ? g.malzeme.ozet : null;
  const maddeEksigi = g.hazirlik.hal === 'okundu' ? g.hazirlik.eksik : 0;
  const simdi = ((): AkisAdimKimligi | null => {
    if (o !== null && o.gelen.satir > 0) return 'al';
    if (!basladi && o !== null && o.elde === 0 && (o.eksik ?? 0) > 0) return 'al';
    if (hazirlikta || (!basladi && maddeEksigi > 0)) return 'hazirlik';
    if (!bitti && !dolu && g.uretimAcik) return 'uretim';
    if (o !== null && o.hazir.satir > 0) return 'et';
    return bitti || !g.uretimAcik ? null : 'uretim';
  })();
  // Teslim edilecek parça olup olmadığı bilinmiyorken "Bitirin" denmez.
  const bilinmiyor = g.malzeme.hal === 'okunuyor' || g.malzeme.hal === 'okunamadi';
  const uretimYazisi = bitti ? 'Bitti' : !basladi ? 'Başlamadı' : g.durum === 'stopped' ? 'Durdu' : g.durum === 'paused' ? 'Ara verildi'
    : simdi === 'uretim' && dolu && !bilinmiyor ? 'Bitirin' : g.hedef > 0 ? (g.kalan === 0 ? 'Sayıldı' : `${sayi(g.kalan)} kaldı`) : `${sayi(g.iyi)} iyi`;
  const kalitede = o !== null && o.hazir.satir > 0 && o.kalite.satir > 0 ? adetli(o.kalite, 'kalitede', 'kalitede olan var') : null;
  const adim = (id: AkisAdimKimligi, ad: string, simge: SimgeAdi, [yazi, hal]: Yazi, ayrinti: string | null = null): AkisAdimi => ({ id, ad, simge, yazi, hal: simdi === id ? 'simdi' : hal, ayrinti });
  return [
    adim('al', 'Teslim al', 'download', alYazisi(g.malzeme, bitti)),
    adim('hazirlik', 'Hazırlık', 'wrench', hazirlikYazisi(g, basladi), hazirlikta && maddeEksigi > 0 ? `${sayi(maddeEksigi)} madde eksik` : null),
    adim('uretim', 'Üretim', 'gauge', [uretimYazisi, bitti ? 'bitti' : 'sonra']),
    adim('et', 'Teslim et', 'upload', etYazisi(g.malzeme, bitti, bitti || dolu), kalitede),
  ];
}
