const ILLER = ('Adana Adıyaman Afyonkarahisar Ağrı Aksaray Amasya Ankara Antalya Ardahan Artvin Aydın Balıkesir Bartın Batman Bayburt Bilecik Bingöl Bitlis Bolu Burdur Bursa '
  + 'Çanakkale Çankırı Çorum Denizli Diyarbakır Düzce Edirne Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun Gümüşhane Hakkari Hatay Iğdır Isparta İstanbul İzmir Kahramanmaraş '
  + 'Karabük Karaman Kars Kastamonu Kayseri Kırıkkale Kırklareli Kırşehir Kilis Kocaeli Konya Kütahya Malatya Manisa Mardin Mersin Muğla Muş Nevşehir Niğde Ordu Osmaniye Rize '
  + 'Sakarya Samsun Siirt Sinop Sivas Şanlıurfa Şırnak Tekirdağ Tokat Trabzon Tunceli Uşak Van Yalova Yozgat Zonguldak').split(' ');
// Belgede il büyük harfle ve noktasız I ile de yazılır (ISTANBUL).
const sade = (m: string): string => m.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');
const SONDAKI_AYRAC = /[\s,/-]+$/;
const birlestir = (...parcalar: string[]): string => parcalar.filter((x) => x !== '').join(' ').replace(SONDAKI_AYRAC, '');

export interface AyrilanAdres { adres: string; ilce: string; il: string; postaKodu: string }

// Beş hane "No: 12345" ardında, sokak adının önünde ya da başka sayıya bitişikse posta kodu değildir.
function postaKoduYeri(m: string): number {
  const adaylar = [...m.matchAll(/(?<![\d./-])\d{5}(?![\d/-])/g)].filter((x) => !/(^|[^\p{L}])no\s*[.:]?\s*$/iu.test(m.slice(0, x.index)) && !/^\.?\s*(sok|sk|cad|cd|bulv|blv)/i.test(m.slice(x.index + 5)));
  return adaylar.at(-1)?.index ?? -1;
}

/**
 * Tek parça yazılmış adresi kutularına ayırır. Emin olunmayan parça ayrılmaz, adreste kalır: il yalnız sondaki sözcükse,
 * ilçe yalnız "ilçe/il" yazımında ya da posta kodu ile il arasındaki tek sözcükse alınır.
 */
export function adresiAyir(metin: string): AyrilanAdres {
  const m = metin.replace(/\s+/g, ' ').trim().replace(/[\s,/-]*\b(türkiye|turkey)\.?$/iu, '').replace(/[\s,/-]*TÜRKİYE\.?$/u, '').replace(SONDAKI_AYRAC, '');
  const yer = postaKoduYeri(m), postaKodu = yer < 0 ? '' : m.slice(yer, yer + 5);
  const on = yer < 0 ? m : m.slice(0, yer).trim(), ard = yer < 0 ? '' : m.slice(yer + 5).trim();
  // Posta kodu en sondaysa il onun önündedir.
  const kuyruk = ard === '' ? on.replace(SONDAKI_AYRAC, '') : ard;
  const son = /\p{L}+$/u.exec(kuyruk)?.[0] ?? '', il = ILLER.find((x) => sade(x) === sade(son)) ?? '';
  if (il === '') return { adres: birlestir(on, ard), ilce: '', il: '', postaKodu };
  const once = kuyruk.slice(0, kuyruk.length - son.length), egik = /\/\s*$/.test(once), govde = once.replace(SONDAKI_AYRAC, '');
  if (ard !== '') {
    const ilceMi = /^\p{L}+$/u.test(govde) || (egik && /^\p{L}+( \p{L}+){1,2}$/u.test(govde));
    return { adres: ilceMi ? birlestir(on) : birlestir(on, govde), ilce: ilceMi ? govde : '', il, postaKodu };
  }
  // "No: 5 Nilüfer/Bursa": eğik çizginin önünde rakam ya da noktalamadan sonra tek sözcük ilçedir; birden çoksa nereden başladığı bilinmez.
  const ilce = egik ? /(?:^|[\d.,;:)])\s*(\p{L}+)$/u.exec(govde)?.[1] ?? '' : '';
  return { adres: birlestir(govde.slice(0, govde.length - ilce.length)), ilce, il, postaKodu };
}
