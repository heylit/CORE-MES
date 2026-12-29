// Plaka sırasıyla: posta kodunun ilk iki hanesi ilin plaka kodudur.
const ILLER = ('Adana Adıyaman Afyonkarahisar Ağrı Amasya Ankara Antalya Artvin Aydın Balıkesir Bilecik Bingöl Bitlis Bolu Burdur Bursa Çanakkale Çankırı Çorum Denizli Diyarbakır Edirne '
  + 'Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun Gümüşhane Hakkari Hatay Isparta Mersin İstanbul İzmir Kars Kastamonu Kayseri Kırklareli Kırşehir Kocaeli Konya Kütahya Malatya '
  + 'Manisa Kahramanmaraş Mardin Muğla Muş Nevşehir Niğde Ordu Rize Sakarya Samsun Siirt Sinop Sivas Tekirdağ Tokat Trabzon Tunceli Şanlıurfa Uşak Van Yozgat Zonguldak Aksaray Bayburt '
  + 'Karaman Kırıkkale Batman Şırnak Bartın Ardahan Iğdır Yalova Karabük Kilis Osmaniye Düzce').split(' ');
// Belgede il büyük harfle ve noktasız I ile de yazılır (ISTANBUL).
const sade = (m: string): string => m.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/â/g, 'a');
const SONDAKI_AYRAC = /[\s,;(/-]+$/, BASTAKI_AYRAC = /^[\s,;)/-]+/;
const birlestir = (...parcalar: string[]): string => parcalar.filter((x) => x !== '').join(' ').replace(SONDAKI_AYRAC, '');

const SON_SOZCUK = /\p{L}+$/u;
const ilBul = (m: string): string => { const son = sade(SON_SOZCUK.exec(m)?.[0] ?? ''); return ILLER.find((x) => sade(x) === (son === 'afyon' ? 'afyonkarahisar' : son)) ?? ''; };
// Sokak adresinin parçası olan sözcükler: bunları taşıyan ad ilçe değildir, bunlardan sonra tek sözcük kalıyorsa ilçedir.
const YER = '(?:^|\\s)(?:mah|mahalle|mahallesi|sok|sk|sokak|sokaği|cad|cd|cadde|caddesi|bulv|blv|bulvar|bulvari|osb|sanayi|sitesi|bölgesi|mevkii|köyü)';
const YERDEN_SONRA = new RegExp(`${YER}\\.?\\s+(\\p{L}+)$`, 'u'), YER_VAR = new RegExp(`${YER}(?![\\p{L}])`, 'u');
// E-posta imzasında adresin ardından gelir.
const IMZA = /(?<!\p{L})(?:(?:tel|telefon|gsm|cep|faks|fax)[\s.:]*[+(\d][\d\s()+./-]*|(?:vergi|vkn)[^\d]{0,30}\d{10,11}|(?:(?:e-?posta|e-?mail|mail)[\s.:]*)?[^\s@]{1,80}@[^\s@]{1,80}|www\.\S+)$/iu;

const EN_UZUN = 1000;

export interface AyrilanAdres { adres: string; ilce: string; il: string; postaKodu: string }

// Beş hane "No: 12345", "Ada 12345" ardında, sokak adının önünde, başka sayıya bitişikse ya da bulunan ilin plakasıyla başlamıyorsa posta kodu değildir.
function postaKoduYeri(m: string): number {
  const il = ilBul(m.replace(/[\s,(/-]*\d{5}\)?$/, '')), plaka = il === '' ? '' : String(ILLER.indexOf(il) + 1).padStart(2, '0');
  const adaylar = [...m.matchAll(/(?<![\d./]|(?<!TR)-)\d{5}(?![\d/-])/g)].filter((x) => x[0].startsWith(plaka) && !/(^|[^\p{L}])(no|ada|parsel|pafta)\s*[.:]?\s*$/iu.test(m.slice(0, x.index)) && !/^\.?\s*(sok|sk|cad|cd|bulv|blv)/i.test(m.slice(x.index + 5)));
  return adaylar.at(-1)?.index ?? -1;
}

/**
 * Tek parça yazılmış adresi kutularına ayırır. Emin olunmayan parça ayrılmaz, adreste kalır: il yalnız sondaki sözcükse,
 * ilçe yalnız "ilçe/il" yazımında ya da posta kodu ile il arasındaki tek sözcükse alınır.
 */
export function adresiAyir(metin: string): AyrilanAdres {
  const tam = metin.replace(/\s+/g, ' ').trim();
  // Bu kadar uzun metin tek adres değildir; ayırmak hem yanlış hem yavaş olurdu.
  if (tam.length > EN_UZUN) return { adres: tam, ilce: '', il: '', postaKodu: '' };
  const imza = IMZA.exec(tam)?.[0] ?? '';
  if (imza !== '') { const a = adresiAyir(tam.slice(0, tam.length - imza.length)); return { ...a, adres: birlestir(a.adres, imza) }; }
  const m = tam.replace(/[\s,/-]*\b(türkiye|turkey)\.?$/iu, '').replace(/[\s,/-]*TÜRKİYE\.?$/u, '').replace(/[\s,/-]+TR$/u, '').replace(SONDAKI_AYRAC, '');
  const yer = postaKoduYeri(m), postaKodu = yer < 0 ? '' : m.slice(yer, yer + 5);
  const on = yer < 0 ? m : m.slice(0, yer).replace(/(?<!\p{L})TR-$/u, '').replace(SONDAKI_AYRAC, ''), ard = yer < 0 ? '' : m.slice(yer + 5).replace(BASTAKI_AYRAC, '');
  // Posta kodu en sondaysa il onun önündedir.
  const kuyruk = ard === '' ? on.replace(SONDAKI_AYRAC, '') : ard;
  const son = SON_SOZCUK.exec(kuyruk)?.[0] ?? '', il = ilBul(kuyruk);
  if (il === '') return { adres: birlestir(on, ard), ilce: '', il: '', postaKodu };
  const once = kuyruk.slice(0, kuyruk.length - son.length), egik = /\/\s*$/.test(once), govde = once.replace(SONDAKI_AYRAC, '');
  // Uzunluk değişmediği için sade metindeki yer asıl metinde de aynıdır.
  const sonra = (egik ? YERDEN_SONRA.exec(sade(govde))?.[1] : undefined) ?? '', yerdenSonra = YER_VAR.test(sonra) ? '' : govde.slice(govde.length - sonra.length);
  if (yerdenSonra !== '') return { adres: birlestir(ard === '' ? '' : on, govde.slice(0, govde.length - sonra.length)), ilce: yerdenSonra, il, postaKodu };
  if (ard !== '') {
    const ilceMi = !YER_VAR.test(sade(govde)) && (/^\p{L}+$/u.test(govde) || (egik && /^\p{L}+( \p{L}+){1,2}$/u.test(govde)));
    return { adres: ilceMi ? birlestir(on) : birlestir(on, govde), ilce: ilceMi ? govde : '', il, postaKodu };
  }
  // "No: 5 Nilüfer/Bursa": eğik çizginin önünde rakam ya da noktalamadan sonra tek sözcük ilçedir; birden çoksa nereden başladığı bilinmez.
  const ilce = egik ? /(?:^|[\d.,;:)])\s*(\p{L}+)$/u.exec(govde)?.[1] ?? '' : '';
  return { adres: birlestir(govde.slice(0, govde.length - ilce.length)), ilce, il, postaKodu };
}
