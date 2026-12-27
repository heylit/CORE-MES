// Gösterimin örnek sunucusu: cevaplar tarayıcıda üretilir, hiçbir kayıt yazılmaz. Modül kendi uçlarını yanıtlar; kabuğun okudukları
// ortaktır (kabukCevabi).
export interface OrnekIstegi { yontem: string; yol: string; arama: URLSearchParams; govde: unknown }
export interface OrnekKisi { id: number; ad: string; islemler: readonly string[]; roller: readonly string[]; cihazProfili: string }

// Sunucunun soruya çevrilen reddi (ör. siparişten fazla mal kabul): ekran asıl sunucudaki gibi sorar.
export class OrnekRet {
  readonly durum: number;
  readonly govde: { kod: string; mesaj: string; ayrinti?: unknown };
  constructor(durum: number, govde: OrnekRet['govde']) { this.durum = durum; this.govde = govde; }
}

export interface Ornek {
  kisi: Omit<OrnekKisi, 'cihazProfili'>;
  // Ekranın cihazda beklediği kayıtlar (ör. istasyon seçimi).
  depo?: Readonly<Record<string, string>>;
  // OrnekRet: sunucunun kuralla durdurduğu komut. undefined: bu uç örnekte yok; ekran 404 görür ve test düşer.
  cevapla(istek: OrnekIstegi): unknown;
}
// Bölüm sırası (0'dan) verilir: her bölüm, başındaki hazır hâliyle kurulur.
export type OrnekKur = (bolum: number) => Ornek;

// Ölçüm ve hata bildirimi gönderimleri: örnekte alınır, atılır.
const SESSIZ_YAZMALAR = ['/saglik/', '/oturum/'];

export function kabukCevabi({ yontem, yol }: OrnekIstegi, kisi: OrnekKisi): unknown {
  if (yontem !== 'GET') return SESSIZ_YAZMALAR.some((y) => yol.startsWith(y)) ? {} : undefined;
  switch (yol) {
    case '/oturum': return { kullanici: { ...kisi, acilisSayfasi: null } };
    case '/oturum/cihaz': return { ortak: false, id: null, ad: null, profil: kisi.cihazProfili };
    case '/bildirimler/onaylar/sayac': return { bekleyen: 0 };
    case '/bildirimler/bekleyen/sayac': return { bekleyenIs: 0, okunmamisBilgi: 0, acil: false };
    case '/bildirimler/sayac': return { okunmamis: 0, acilVar: false };
    case '/bildirim-kademe/seridim': return { kayitlar: [] };
    case '/saglik/deneme-kopyasi': return { denemeKopyasi: false };
    case '/profil/tema': return { tema: null, surum: 0 };
    case '/profil/menu': return { sayfalar: [], surum: 0 };
    case '/profil/liste-gorunumleri': return { gorunumler: [] };
    case '/kapali-sayfalar': return { kapali: [] };
    case '/kurum': return { ad: '' };
    case '/kurum-logosu': return { logo: null };
    case '/is-akislari': return { akislar: null };
    case '/gorunum': return { hareket: 'sade', acilis: 'yok', acilisSuresi: null, gecisHizi: 'normal' };
    default: return undefined;
  }
}
