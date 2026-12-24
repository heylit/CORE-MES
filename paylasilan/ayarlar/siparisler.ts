import type { AyarTanimi } from '../ayar-tanimi.ts';

const NUMARA_ACIKLAMASI = 'Yeni kaydın numarası; var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır. {FIRMA} kaydın firma kodudur (Firma kodları); kalıpta varsa her firmanın sırası ayrıdır, boş kodlu kayıt varsayılan kodu alır. Numara en çok 16 karakterdir (Logo fiş numarası).';

export const SIPARISLER_AYARLARI = {
  'siparisler.siparis-no': {
    modul: 'siparisler', tur: 'numara', varsayilan: 'SS-{YYYY}-{SAYAC:3}', alanlar: ['FIRMA'], enUzun: 16, baslik: 'Satış siparişi numarası',
    aciklama: NUMARA_ACIKLAMASI,
  },
  'siparisler.teklif-no': {
    modul: 'siparisler', tur: 'numara', varsayilan: 'TK-{YYYY}-{SAYAC:3}', alanlar: ['FIRMA'], enUzun: 16, baslik: 'Satış teklifi numarası',
    aciklama: NUMARA_ACIKLAMASI,
  },
  // 3829: satış RFQ numarası; kayıt anında verilir (belge klasörü numarayla açılır).
  'siparisler.rfq-no': {
    modul: 'siparisler', tur: 'numara', varsayilan: 'RFQ-{YYYY}-{SAYAC:3}', alanlar: ['FIRMA'], enUzun: 16, baslik: 'Satış RFQ numarası',
    aciklama: NUMARA_ACIKLAMASI,
  },
  // 4935 (SIP-5 a): tutar sınırı; boşken tutar onayı yoktur, uydurma sınır yazılmaz.
  'siparisler.teklif-onay-siniri': {
    modul: 'siparisler', tur: 'sayi', varsayilan: null, enAz: 1, enCok: 1_000_000_000, ondalik: 2, baslik: 'Teklif onayı: tutar sınırı',
    aciklama: 'İskonto öncesi, KDV hariç toplamı bu tutarı geçen teklif sürümü onaylanmadan müşteriye verilmez. Boş bırakılırsa tutar için onay istenmez; yalnız %10 üstü iskonto ve önceki fiyata göre %10 üstü indirim onaya gider. Sınır değişince verilmiş sürümler değişmez.',
  },
  'siparisler.teklif-onay-siniri-para-birimi': {
    modul: 'siparisler', tur: 'secim', varsayilan: 'TRY', baslik: 'Teklif onayı: tutar sınırının para birimi',
    aciklama: 'Teklif başka para birimindeyse ikisi de sürümün verildiği gün geçerli alış kuruyla TL\'ye çevrilip karşılaştırılır. Kur kayıtlı değilse ya da bir haftadan eskiyse teklif onaya gider. Para birimini değiştirince tutar sınırını da güncelleyin; tutar kendiliğinden çevrilmez.',
    secenekler: [{ deger: 'TRY', etiket: 'TRY' }, { deger: 'USD', etiket: 'USD' }, { deger: 'EUR', etiket: 'EUR' }, { deger: 'GBP', etiket: 'GBP' }],
  },
  // Varsayılan kapalı (291 a): kural Siparişler'de uygulanır; burada yalnız kayıt vardır.
  'siparisler.iskonto-dort-goz': {
    modul: 'siparisler', tur: 'boolean', varsayilan: false, baslik: 'Teklif onayında dört göz',
    aciklama: 'Açıkken onay isteyen teklif sürümünü (iskonto, fiyat indirimi ya da tutar) veren kişi aynı sürümü onaylayamaz; onayı başka bir yetkili verir. Kapalıyken teklif onayı yetkisi olan herkes onaylar.',
  },
  // Varsayılan kapalı (273): kural Siparişler'de uygulanır; burada yalnız kayıt vardır.
  'siparisler.termin-dort-goz': {
    modul: 'siparisler', tur: 'boolean', varsayilan: false, baslik: 'Teklif termin onayında dört göz',
    aciklama: 'Açıkken başka siparişi geciktiren termini içeren teklif sürümünü veren kişi aynı termini onaylayamaz; onayı başka bir yetkili verir. Kapalıyken termin onayı yetkisi olan herkes onaylar.',
  },
  // 4324 kural 2: terminden çok erken teslim zamanında sayılmaz; varsayılan kapalı (boş = sınır yok, kullanıcının tarifi).
  'siparisler.teslim-erken-sinir-gun': {
    modul: 'siparisler', tur: 'sayi', varsayilan: null, enAz: 1, enCok: 90, ondalik: 0, baslik: 'Teslim performansı: erken teslim sınırı (gün)',
    aciklama: 'Satış siparişi satırı terminden bu kadar günden daha erken sevk edilirse OTD "Hayır" sayılır. Boş bırakılırsa erken sevk her zaman zamanında sayılır.',
  },
} as const satisfies Record<string, AyarTanimi>;
