import type { UretimGirisiSorunu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import type { UretimGirisiSuzgeci } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { TakiliSayim } from '../smartes/disari.ts';
import type { GirisAdimi, GirisEmri } from '../uretim-emirleri/disari.ts';

// 4770: üretim girişi tablosunun sorun kuralları. Saf: sayılar okumadan gelir, burada yalnız karşılaştırılır.
type Adim = Pick<GirisAdimi, 'opNo' | 'durum' | 'fason' | 'kontrol' | 'bag' | 'gelen' | 'giden' | 'saglam' | 'hurda' | 'ayrilan'> & { takili?: TakiliSayim | null; smartesFarki?: { smartes: number; fark: number } | null };
export interface AdimDurumu { sorun: UretimGirisiSorunu | null; denetlenmedi: string | null }

const NEDENLER: Readonly<Record<Exclude<GirisAdimi['bag'], 'ilk' | 'onceki'>, string>> = {
  bagimsiz: 'öncekini beklemeyen operasyon', dal: 'dallı rota', carpan: 'parça başına birden çok adet', iptal: 'önceki operasyon iptal',
};
export const KONTROL_NEDENI = 'kontrol operasyonu';
export const GELEN_FARKLI = 'geleni önceki operasyonun sağlamından farklı (kol, bölünme ya da kontrol)';

export const islenen = (a: Adim): number => (a.fason ? Math.max(a.giden ?? 0, (a.saglam ?? 0) + (a.hurda ?? 0)) : (a.saglam ?? 0) + (a.hurda ?? 0) + (a.ayrilan ?? 0));
const kayip = (a: Adim): number => (a.hurda ?? 0) + (a.fason ? 0 : a.ayrilan ?? 0);
export const DONUS_YETKISI = 'Fason dönüşü yazmak için mal kabul ya da fason dönüşü yetkisi gerekir.';
export const DONUS_KART_YOK = 'Bu işten dönecek kart bulunamadı.';
export const DONUS_SATIR_SEC = 'Dönüşün hizmet siparişi satırını seçin.';
export const DONUS_FARKLI_KART = "Siparişin işlediği parça dönenden farklı; dönüşü Mal kabul'den girin.";
// Firması seçilmeden yazılmış gidiş ya da dönüşün yanındaki yazı; satırın kendisi değişmez.
export const firmasizKayitNotu = (firma: string | null): string => (firma === null ? 'firma seçilmedi' : `firma sonradan seçildi: ${firma}`);
export const DONUS_FIRMASI_SIPARISTEN = 'Fason firması, seçilen siparişin tedarikçisi olarak yazılır.';
export const DONUS_SIPARISSIZ = 'Bu işin açık hizmet siparişi yok; dönüş "Sipariş bağı bekliyor" listesine düşer.';
export const DONUS_BELGESI_BUGUN = 'Dönüş seçilen güne, mal kabul belgesi ve stok hareketi bugüne yazılır.';
const sadeSayi = (m: string): string => (m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m).replace('.', ',');
interface HizmetSatiri { siparisNo: string; kalanMiktar: string; birim: string }
export const donusSiparisi = (s: HizmetSatiri): string => `${s.siparisNo} (kalan ${sadeSayi(s.kalanMiktar)} ${s.birim})`;
export const donusSiparisAsimi = (s: HizmetSatiri, donen: string): string =>
  `${s.siparisNo} siparişinde ${sadeSayi(s.kalanMiktar)} ${s.birim} kaldı, dönen ${sadeSayi(donen)} ${s.birim}; Mal kabul'den girin.`;
// Önünde bekleyen: üretimde sayılmamış, fasonda gönderilmemiş parça.
export const kalan = (a: Adim): number | null => (a.gelen === null ? null : a.gelen - (a.fason ? a.giden ?? 0 : islenen(a)));
export const firmada = (a: Adim): number => (a.fason ? Math.max(0, (a.giden ?? 0) - (a.saglam ?? 0) - (a.hurda ?? 0)) : 0);

// Gelenin hepsi yazılmış, bitirilmemiş ve bitirilebilecek operasyon. Fasonda parçanın hepsi dönmüş olmalıdır; kapanışı kalite kararı veriyorsa
// kararlar bitmiş (kararBitti) ve katılacak parça kalmamış olmalıdır: son karar operasyonu bitirmemiştir.
export function bitirilmediMi(a: Adim & Pick<GirisAdimi, 'kilit' | 'smartes' | 'katilacak'>, donus: { saglam: string | null; hurda: string | null } | null, kararBitti = false): boolean {
  if (a.durum !== 'calisiyor' || a.kilit !== null || a.smartes || a.kontrol || a.katilacak?.planlama === true || (a.gelen ?? 0) <= 0 || kalan(a) !== 0) return false;
  return !a.fason || (firmada(a) === 0 && donus !== null && donus.saglam === null && (donus.hurda === null || (kararBitti && a.katilacak === null)));
}

function denetlenmemeNedeni(adimlar: readonly Adim[], i: number, emirAdedi: number): string | null {
  const a = adimlar[i]!;
  if (a.kontrol) return KONTROL_NEDENI;
  if (a.bag !== 'ilk' && a.bag !== 'onceki') return NEDENLER[a.bag];
  // İleriki operasyondan ayrılan partinin parçası ilk operasyonu bu işte geçer (5180): gelen, işin adedinden çok olabilir.
  const tam = a.bag === 'ilk' ? a.gelen !== null && a.gelen >= emirAdedi : a.gelen === (adimlar[i - 1]?.saglam ?? 0);
  return tam ? null : GELEN_FARKLI;
}

// Eksik, zincirin sonundan başa hesaplanır: sonraki operasyonların işlediği adet her öncekinden sağlam çıkmış olmalıdır; art arda
// sayılmamış iki operasyonun ikisi de eksiktir. Zincirin başından gelebilecek en çok adedi aşan operasyon fazladır ve öncekilerden adet istemez.
// SmartES'te takılı sayım zincire katılmaz ve öncekinden istenmez: aynı iş elle de girilmiş olabilir, o zaman öncekine olmayan eksik yazılırdı.
// Bağı denetlenemeyen operasyonda zincir kesilir; "dönen > giden" operasyonun kendi sayısıdır, orada da çalışır.
interface Istenen { adet: number; opNo: number }
export function adimDurumlari(adimlar: readonly Adim[], emirAdedi: number): AdimDurumu[] {
  const nedenler = adimlar.map((_, i) => denetlenmemeNedeni(adimlar, i, emirAdedi));
  const enCok: (number | null)[] = [];
  adimlar.forEach((a, i) => {
    const once = adimlar[i - 1];
    if (nedenler[i] !== null) enCok.push(null);
    // Kontrolden geçen adet sayılmıştır, zincir oradan yeniden başlar. Öteki kesiklerde öncekinin eksik sayılmış olması olasıdır; tavan bilinmez.
    else if (once === undefined || (once.kontrol && once.durum === 'tamam')) enCok.push(a.gelen);
    else { const n = enCok[i - 1] ?? null; enCok.push(n === null ? null : n - kayip(once)); }
  });
  const sonuc: AdimDurumu[] = adimlar.map((_, i) => ({ sorun: null, denetlenmedi: nedenler[i]! }));
  // Sonraki operasyonun bu operasyondan istediği sağlam ve bunu isteyen operasyon.
  let istenen = null as Istenen | null;
  for (let i = adimlar.length - 1; i >= 0; i -= 1) {
    const a = adimlar[i]!;
    const saglam = a.saglam ?? 0;
    const eksik: Istenen | null = istenen !== null && istenen.adet > saglam ? istenen : null;
    const tavan = enCok[i] ?? null;
    const fazla = tavan !== null && islenen(a) > tavan;
    sonuc[i]!.sorun = a.takili != null ? takiliSorun(a, a.takili, nedenler[i] === null ? istenen : null, fazla ? tavan : null) : smartesFarki(a) ?? gidisEksigi(a) ?? (eksik !== null && !a.kontrol ? eksikGiris(a, eksik) : null) ?? (fazla ? fazlaGiris(a, tavan) : null)
      ?? (nedenler[i] === null ? eksikBitis(a) : null);
    const kendi: Istenen = { adet: islenen(a), opNo: a.opNo };
    const devreden: Istenen = eksik === null ? kendi : { adet: eksik.adet + kayip(a), opNo: eksik.opNo };
    istenen = nedenler[i] !== null || a.bag === 'ilk' || fazla ? null : devreden.adet > kendi.adet ? devreden : kendi;
  }
  return sonuc;
}

const TAKILI_TURU = { yazilamadi: 'smartes-yazilamadi', bekliyor: 'smartes-bekliyor', gecmis: 'smartes-gecmis' } as const;
// Takılı sayım öteki sorunların yerine geçer; yazılınca da kalacak eksik ya da şimdiden fazla olan aynı satırda söylenir.
function takiliSorun(a: Adim, t: TakiliSayim, istenen: Istenen | null, asilan: number | null): UretimGirisiSorunu {
  const artan = istenen === null || t.tur === 'gecmis' ? 0 : istenen.adet - (a.saglam ?? 0) - t.saglam;
  const gidis = gidisEksigi(a);
  const ek = gidis !== null ? `. Ayrıca ${gidis.metin}` : asilan !== null ? `. Zaten ${String(islenen(a) - asilan)} fazla`
    : artan > 0 ? `. Yazılsa da OP ${String(istenen!.opNo)} için ${String(artan)} adet eksik kalır` : '';
  const birlesik = (m: string): string => (ek === '' ? m : `${m.replace(/\.$/, '')}${ek}`);
  return { tur: TAKILI_TURU[t.tur], metin: birlesik(t.metin), ayrinti: t.ayrinti === t.metin ? null : birlesik(t.ayrinti), bilgi: t.kendiliginden && ek === '', oneri: null };
}
// Zincirden önce gelir: SmartES'in saydığı adet CORE'da yoksa eksik odur; sağlam SmartES'inkine çekilince geri kalan sorun yeniden hesaplanır.
function smartesFarki(a: Adim): UretimGirisiSorunu | null {
  const x = a.smartesFarki ?? null;
  return x === null ? null : { tur: 'smartes-farki', metin: `SmartES ${String(x.smartes)} saymış; ${String(x.fark)} adedi CORE'a gelmemiş`, ayrinti: null, bilgi: false, oneri: (a.saglam ?? 0) + x.fark };
}
function gidisEksigi(a: Adim): UretimGirisiSorunu | null {
  const donen = (a.saglam ?? 0) + (a.hurda ?? 0);
  return a.fason && donen > (a.giden ?? 0)
    ? { tur: 'gidis-eksik', metin: `${String(donen)} döndü, ${String(a.giden ?? 0)} gönderilmiş görünüyor`, ayrinti: null, bilgi: false, oneri: null } : null;
}
function eksikGiris(a: Adim, istenen: Istenen): UretimGirisiSorunu {
  const eksik = String(istenen.adet - (a.saglam ?? 0));
  const burada = a.saglam === null ? `${a.fason ? 'fasondan dönüş' : 'üretim'} hiç girilmemiş` : a.fason ? `fasondan ${String(a.saglam)} dönmüş görünüyor` : `burada ${String(a.saglam)} sağlam`;
  return { tur: a.fason ? 'donus-eksik' : 'eksik-girilmis', metin: `OP ${String(istenen.opNo)} için buradan ${String(istenen.adet)} sağlam çıkmış olmalı, ${burada}; ${eksik} adet eksik`, ayrinti: null, bilgi: false, oneri: a.fason ? null : istenen.adet };
}
const fazlaGiris = (a: Adim, tavan: number): UretimGirisiSorunu => ({
  tur: 'fazla-girilmis', metin: `Buraya en çok ${String(tavan)} adet gelebilir, ${String(islenen(a))} ${a.fason ? 'gönderilmiş' : 'sayılmış'}; ${String(islenen(a) - tavan)} fazla`, ayrinti: null, bilgi: false,
  oneri: a.fason || islenen(a) - tavan > (a.saglam ?? 0) ? null : (a.saglam ?? 0) - (islenen(a) - tavan),
});
function eksikBitis(a: Adim): UretimGirisiSorunu | null {
  const n = kalan(a);
  if (a.fason || a.durum !== 'tamam' || n === null || n <= 0) return null;
  return { tur: 'eksik-bitmis', metin: a.bag === 'ilk' ? `Hedefinden ${String(n)} adet eksik bitirilmiş` : `Bitirilmiş ama gelenden ${String(n)} adet sayılmamış`, ayrinti: null, bilgi: a.bag === 'ilk', oneri: a.bag === 'ilk' ? null : (a.saglam ?? 0) + n };
}

export const sorunMu = (d: AdimDurumu): boolean => d.sorun !== null && !d.sorun.bilgi;

export interface DurumluEmir { emir: GirisEmri; durumlar: readonly AdimDurumu[] }
const SUZGECLER: Readonly<Record<UretimGirisiSuzgeci, (x: DurumluEmir) => boolean>> = {
  sorunlu: (x) => x.durumlar.some(sorunMu),
  kalan: (x) => x.emir.adimlar.some((a) => (kalan(a) ?? 0) > 0 || firmada(a) > 0),
  fason: (x) => x.emir.adimlar.some((a) => a.fason),
  // CORE'da açılıp SmartES'e gönderilen emirde de sayım takılabilir.
  smartes: (x) => x.emir.smartes || x.durumlar.some((d) => d.sorun !== null && d.sorun.tur.startsWith('smartes-')),
  hepsi: () => true,
};
export const suzgectenGecer = (suzgec: UretimGirisiSuzgeci, x: DurumluEmir): boolean => SUZGECLER[suzgec](x);
