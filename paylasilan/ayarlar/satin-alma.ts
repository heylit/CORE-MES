import type { AyarTanimi } from '../ayar-tanimi.ts';

const NUMARA_ACIKLAMASI = 'Yeni kaydın numarası; var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.';

// 2432: hatırlatmalar (2432-1 a: hepsi varsayılan günlerle açık). Boş değer o hatırlatmayı kapatır; kapatılınca açık olanlar da kapanır.
// 3405-1 a: onay bekleyen, siparişi verilmeyen, cevapsız teklif ve teslim hatırlatmaları kademeli uyarıya taşındı (Bildirim Merkezi).
// Tarih hatırlatmaları takvim günü, bekleme hatırlatmaları iş günü sayar (2432 V1: alıcının çalışma günleri).
const hatirlatma = (varsayilan: number, enAz: number, baslik: string, aciklama: string) => ({
  modul: 'satin-alma', tur: 'sayi', varsayilan, enAz, enCok: 90, ondalik: 0, baslik: `Hatırlatma: ${baslik}`,
  aciklama: `${aciklama} Boş bırakılırsa bu hatırlatma kapalıdır.`,
}) as const;

const SATIN_ALMA_HATIRLATMA_AYARLARI = {
  'satin-alma.hatirlatma-ihtiyac-yaklasiyor': hatirlatma(7, 0, 'ihtiyaç tarihi yaklaşıyor (gün)',
    'Sipariş verilmemiş talebin ihtiyaç tarihine bu kadar gün ya da daha az kaldığında satın almaya hatırlatılır.'),
  // 4507: aynı anahtar ve değer; talep listesindeki "İşleme alınmadı" rozeti de bu süreyi okur.
  // 4665: anahtar ve kayıtlı değer aynı; anlamı talep onayının bekleme süresi.
  'satin-alma.hatirlatma-taslak-bekliyor': hatirlatma(2, 1, 'talep onayı bekleme süresi (iş günü)',
    'Onaya gönderilen talep bu kadar iş günü onaylanmazsa "İşleme alınmadı" olur ve sıradaki onayı verene hatırlatılır; 2. onayın süresi 1. onaydan sayılır. Onaylanmış talepte gecikme yazılmaz.'),
  'satin-alma.hatirlatma-teklif-gecerlilik': hatirlatma(3, 0, 'teklif geçerliliği bitiyor (gün)',
    'Karar verilmemiş talepte teklifin geçerliliğinin bitmesine bu kadar gün ya da daha az kaldığında satın almaya hatırlatılır.'),
  'satin-alma.hatirlatma-degerlendirme-bekliyor': hatirlatma(3, 1, 'değerlendirmede bekleyen talep (iş günü)',
    'Değerlendirmedeki talep bu kadar iş günü beklediğinde satın almaya hatırlatılır.'),
} as const satisfies Record<string, AyarTanimi>;

export const SATIN_ALMA_AYARLARI = {
  'satin-alma.dort-goz': {
    modul: 'satin-alma',
    tur: 'boolean',
    // 4577 (kullanıcı 17.12, karar b): varsayılan kapalı; kaydedilmiş değer değişmez.
    varsayilan: false,
    baslik: 'Satın alma kararlarında dört göz kuralı',
    aciklama: 'Açıkken kararı veren kişi o kararı, talebi açan ya da talep eden kişi o talebi onaylayamaz (talep onayı dahil). Kapalıyken (varsayılan) onay yetkisi olan herkes onaylar; kendi kararını ya da talebini onaylayan kişinin onayı kayıtta dört gözsüz olarak işaretlenir.',
  },
  'satin-alma.onay-kademesi': {
    modul: 'satin-alma',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Satın alma onay basamakları',
    aciklama: 'Açıkken karar tutarına düşen onay basamağının rolü (ya da üst basamağın rolü) olmayan kişi kararı onaylayamaz; reddetmek serbesttir. Basamağın rolü boşsa onaylama yetkisi yeter. Kapalıyken onaylama yetkisi olan herkes onaylar.',
  },
  // 4416 a: tek adımlı talep onayı; kapalıyken talep açılınca doğrudan satın almaya düşer. 4542 a: varsayılan açık (önce talep onaylanır,
  // sonra teklif, sonra sipariş); kaydedilmiş değer değişmez.
  'satin-alma.talep-onayi': {
    modul: 'satin-alma',
    tur: 'boolean',
    varsayilan: true,
    baslik: 'Talep onayı',
    aciklama: 'Açıkken yeni talep "Talep onayı bekliyor" ile açılır; satın alma onay yetkisi olan biri onaylamadan teklif istenemez. Dört göz kuralı açıksa talebi açan ya da talep eden onu onaylayamaz. Kapatılınca bekleyen talepler yine karar bekler.',
  },
  'satin-alma.talep-no': {
    modul: 'satin-alma', tur: 'numara', varsayilan: '{ONKOD}-{YYYY}-{SAYAC:3}', alanlar: ['ONKOD'], ayriSayacAlani: 'ONKOD', yazimdaEnUzun: 14,
    baslik: 'Satın alma talebi numarası',
    aciklama: 'Ön kod talebin kategorisinden gelir (Satın alma ayarları > Talep kategorileri); her ön kodun sırası ayrıdır, kategorisiz talepte ST yazar. Numara en çok 14 karakter olabilir: ayrılan talebin eki ve Logo fiş numarası sınırı için yer kalır. Var olan numaralar değişmez.',
  },
  'satin-alma.siparis-no': {
    modul: 'satin-alma', tur: 'numara', varsayilan: 'SP-{YYYY}-{SAYAC:3}', alanlar: [], baslik: 'Satın alma siparişi numarası',
    aciklama: NUMARA_ACIKLAMASI,
  },
  // 4414 (B1): talebin ilk teklif isteğinde bir kez verilir; Talepler'de ayrı sütun.
  'satin-alma.rfq-no': {
    modul: 'satin-alma', tur: 'numara', varsayilan: 'RFQ-{YYYY}-{SAYAC:3}', alanlar: [], baslik: 'Teklif isteği (RFQ) numarası',
    aciklama: NUMARA_ACIKLAMASI,
  },
  // 2455-3 a, 2455-13 a: kg fiyatı listesinin izlenmesi. Eskime günü onuncu hatırlatmayı da açar (ayrı gün ayarı yok).
  'satin-alma.kg-fiyati-eskime-gun': {
    modul: 'satin-alma', tur: 'sayi', varsayilan: 30, enAz: 1, enCok: 365, ondalik: 0, baslik: 'Kg fiyatı eskime süresi (gün)',
    aciklama: 'Kg fiyatı girişi geçerlilik gününden bu kadar gün geçince eski sayılır ve satın almaya hatırlatılır. Boş bırakılırsa eskime izlenmez.',
  },
  'satin-alma.kg-fiyati-sapma-esigi': {
    modul: 'satin-alma', tur: 'sayi', varsayilan: 10, enAz: 1, enCok: 100, ondalik: 0, baslik: 'Kg fiyatı son alış sapma eşiği (%)',
    aciklama: 'Son alışın kg fiyatı listedeki kg fiyatından iki yönde bu yüzde kadar ya da daha çok saparsa satır işaretlenir. Boş bırakılırsa işaretlenmez.',
  },
  // 4321 a: plan ileri atılınca sipariş gerekenden erken gelir; satın alma firmaya erteleme sorabilsin diye görünür.
  'satin-alma.erken-geliyor-gun': {
    modul: 'satin-alma', tur: 'sayi', varsayilan: 7, enAz: 1, enCok: 90, ondalik: 0, baslik: 'Termin takibi: erken geliyor eşiği (gün)',
    aciklama: 'Sipariş (ya da elle termin) planın gereken tarihinden bu kadar gün ya da daha önce geliyorsa termin takibinde "Erken geliyor" görünür. Boş bırakılırsa bu durum gösterilmez.',
  },
  // 4321 a (D2): planın gereken tarihi bu kadar gün ya da daha çok kayınca termin takibinde kayma notu görünür (D3 bildirimi de bu eşikle).
  'satin-alma.ihtiyac-kayma-gun': {
    modul: 'satin-alma', tur: 'sayi', varsayilan: 3, enAz: 1, enCok: 90, ondalik: 0, baslik: 'Termin takibi: ihtiyaç kayması eşiği (gün)',
    aciklama: 'Plan canlıya alınırken bir malzemenin gereken tarihi bu kadar gün ya da daha çok ileri ya da öne kayarsa termin takibinde "İhtiyaç N gün ileri/öne kaydı" görünür. Boş bırakılırsa gösterilmez.',
  },
  // 4324 kural 2: terminden çok erken teslim zamanında sayılmaz; varsayılan kapalı (boş = sınır yok, kullanıcının tarifi).
  'satin-alma.teslim-erken-sinir-gun': {
    modul: 'satin-alma', tur: 'sayi', varsayilan: null, enAz: 1, enCok: 90, ondalik: 0, baslik: 'Teslim performansı: erken teslim sınırı (gün)',
    aciklama: 'Satın alma sipariş satırı terminden bu kadar günden daha erken teslim alınırsa OTD "Hayır" sayılır. Boş bırakılırsa erken teslim her zaman zamanında sayılır.',
  },
  ...SATIN_ALMA_HATIRLATMA_AYARLARI,
} as const satisfies Record<string, AyarTanimi>;
