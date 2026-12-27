import type { AyarTanimi } from '../ayar-tanimi.ts';

const GECIS_KIPLERI = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'sor', etiket: 'Gerekçeyle geç' }, { deger: 'gec', etiket: 'Uyarır' }];

const KURUL_KIPLERI = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'uyar', etiket: 'Uyarır' }, { deger: 'gec', etiket: 'Geçer' }];
const kurul = {
  modul: 'kalite-merkezi', tur: 'secim', varsayilan: 'uyar', secenekler: KURUL_KIPLERI,
  aciklama: 'Majör ve kritik hatalı parça. Durdurur: karar imzalar bitince uygulanır, parçanın katılacağı adım o zamana dek başlamaz. Uyarır: karar imzalar bitince uygulanır, iş sağlam parçalarla sürer. Geçer: karar hemen uygulanır, imzalar arkadan toplanır.',
} as const;

export const KALITE_MERKEZI_AYARLARI = {
  // Varsayılan kalıp uygulamanın kendi DÖF numarasıyla aynıdır; dolu numara atlandığı için sunucunun açtığı DÖF sondakinin ardından gelir.
  'kalite-merkezi.dof-no': {
    modul: 'kalite-merkezi', tur: 'numara', varsayilan: 'DOF-{YYYY}-{SAYAC:4}', alanlar: [], baslik: 'DÖF numarası',
    aciklama: 'Başka modülün (Denetim) açtığı DÖF\'ün numarası; var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.',
  },
  // 2131-2 a: sunucunun açtığı NCR'nin numarası (numune reddi, hatalı parça ve giriş kontrolü kararı). Varsayılan ekranın kendi NCR numarasıyla aynı biçimdedir; dolu numara atlanır.
  'kalite-merkezi.ncr-no': {
    modul: 'kalite-merkezi', tur: 'numara', varsayilan: 'NCR-{YYYY}-{SAYAC:4}', alanlar: [], baslik: 'NCR numarası',
    aciklama: 'Sunucunun kendiliğinden açtığı NCR\'nin (numune reddi, hatalı parça kararı, giriş kontrolü kararı) numarası; var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.',
  },
  // 3118: GKK yazılınca verilen numara. {TUR} formun türüdür: HM hammadde, YM yarı mamul.
  'kalite-merkezi.gkk-no': {
    modul: 'kalite-merkezi', tur: 'numara', varsayilan: 'GKK-{YYYY}-{SAYAC:4}', alanlar: ['TUR'], baslik: 'GKK numarası',
    aciklama: 'Giriş kontrolü (GKK) kaydedilince verilen numara. {TUR} alanı hammaddede HM, yarı mamulde YM olur. Var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.',
  },
  // 4588: GKK formu PDF'inin bandı (satın alma formlarıyla aynı düzen). Boş ayar bantta boş hücredir.
  'kalite-merkezi.gkk-formu-dok-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 40, bosOlabilir: true, baslik: 'GKK formu: doküman no',
    aciklama: 'Giriş Kalite Kontrol Formu PDF\'inin bandındaki doküman numarası.',
  },
  'kalite-merkezi.gkk-formu-rev-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 10, bosOlabilir: true, baslik: 'GKK formu: revizyon no',
    aciklama: 'Giriş Kalite Kontrol Formu PDF\'inin bandındaki revizyon numarası.',
  },
  'kalite-merkezi.gkk-formu-rev-tarihi': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 20, bosOlabilir: true, baslik: 'GKK formu: revizyon tarihi',
    aciklama: 'Giriş Kalite Kontrol Formu PDF\'inin bandındaki revizyon tarihi (yazıldığı gibi basılır).',
  },
  'kalite-merkezi.gkk-formu-gizlilik': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 60, bosOlabilir: true, baslik: 'GKK formu: gizlilik',
    aciklama: 'Giriş Kalite Kontrol Formu PDF\'inin altındaki gizlilik sınıfı.',
  },
  'kalite-merkezi.gkk-formu-uyari': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 200, bosOlabilir: true, baslik: 'GKK formu: alt uyarı',
    aciklama: 'Giriş Kalite Kontrol Formu PDF\'inin altındaki uyarı satırı.',
  },
  // 4694: hatalı parça inceleme formu PDF'inin bandı; GKK formununkinden ayrı dokümandır.
  'kalite-merkezi.hatali-formu-dok-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 40, bosOlabilir: true, baslik: 'Hatalı parça formu: doküman no',
    aciklama: 'Hatalı Parça İnceleme Formu PDF\'inin bandındaki doküman numarası.',
  },
  'kalite-merkezi.hatali-formu-rev-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 10, bosOlabilir: true, baslik: 'Hatalı parça formu: revizyon no',
    aciklama: 'Hatalı Parça İnceleme Formu PDF\'inin bandındaki revizyon numarası.',
  },
  'kalite-merkezi.hatali-formu-rev-tarihi': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 20, bosOlabilir: true, baslik: 'Hatalı parça formu: revizyon tarihi',
    aciklama: 'Hatalı Parça İnceleme Formu PDF\'inin bandındaki revizyon tarihi (yazıldığı gibi basılır).',
  },
  'kalite-merkezi.hatali-formu-gizlilik': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 60, bosOlabilir: true, baslik: 'Hatalı parça formu: gizlilik',
    aciklama: 'Hatalı Parça İnceleme Formu PDF\'inin altındaki gizlilik sınıfı.',
  },
  'kalite-merkezi.hatali-formu-uyari': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 200, bosOlabilir: true, baslik: 'Hatalı parça formu: alt uyarı',
    aciklama: 'Hatalı Parça İnceleme Formu PDF\'inin altındaki uyarı satırı.',
  },
  // 3848-4: MSA (GRR) değerlendirme eşikleri. Boş eşik çalışmayı değerlendirmez (durum gösterilmez); hesap yine görünür.
  // 3848-5: proses yeterliliği (Cp/Cpk) tablosu. Boş Ppk eşiği "Eşik yok" yazar; hesap yine görünür.
  'kalite-merkezi.yeterlilik-ppk-en-az': {
    modul: 'kalite-merkezi', tur: 'sayi', varsayilan: null, enAz: 0, enCok: 10, ondalik: 2, baslik: 'Yeterlilik: en az Ppk',
    aciklama: 'Proses yeterliliği tablosunda Ppk bu değerden azsa karakteristik yetersiz görünür. Boş bırakılırsa değerlendirilmez ("Eşik yok").',
  },
  'kalite-merkezi.yeterlilik-en-az-olcum': {
    modul: 'kalite-merkezi', tur: 'sayi', varsayilan: 25, enAz: 2, enCok: 1000, ondalik: 0, baslik: 'Yeterlilik: en az ölçüm sayısı',
    aciklama: 'Bundan az ölçümü olan karakteristik "Veri az" görünür, yeterlilik değerlendirilmez. Boş bırakılırsa en az sayı aranmaz.',
  },
  'kalite-merkezi.msa-grr-yeterli': {
    modul: 'kalite-merkezi', tur: 'sayi', varsayilan: 10, enAz: 0, enCok: 100, ondalik: 1, baslik: 'MSA: %GRR yeterli sınırı',
    aciklama: '%GRR (tolerans varsa toleransa, yoksa toplam değişkenliğe göre) bu değerin altındaysa ölçüm sistemi yeterlidir. Boş bırakılırsa çalışmalar değerlendirilmez.',
  },
  'kalite-merkezi.msa-grr-sinir': {
    modul: 'kalite-merkezi', tur: 'sayi', varsayilan: 30, enAz: 0, enCok: 100, ondalik: 1, baslik: 'MSA: %GRR kabul edilmez sınırı',
    aciklama: '%GRR bu değerin üstündeyse ölçüm sistemi yetersizdir; yeterli sınırı ile bu sınır arası şartlıdır. Boş bırakılırsa çalışmalar değerlendirilmez.',
  },
  'kalite-merkezi.msa-ndc-en-az': {
    modul: 'kalite-merkezi', tur: 'sayi', varsayilan: 5, enAz: 1, enCok: 100, ondalik: 0, baslik: 'MSA: en az ayırt edilebilen kategori (ndc)',
    aciklama: 'Ayırt edilebilen kategori sayısı (ndc) bundan azsa ölçüm sistemi yetersizdir. Boş bırakılırsa ndc değerlendirilmez.',
  },
  // 4901: ölçüsü eksik ya da sınır dışı ilk parçanın onayı (kullanıcı 23.12: yalnız gerekçeyle).
  'kalite-merkezi.ilk-parca-olcusuz': {
    modul: 'kalite-merkezi', tur: 'secim', varsayilan: 'sor', secenekler: GECIS_KIPLERI, baslik: 'Ölçüsü tam olmayan ilk parçanın onayı',
    aciklama: 'İlk parçanın ölçüleri eksik ya da sınır dışıyken onay. Durdurur: onay verilmez, ret verilebilir. Gerekçeyle geç: onaylayan gerekçe yazar. Uyarır: onay geçer, ölçü durumu karara yazılır. Kontrol planında ilk parça ölçüsü olmayan iş durdurulmaz.',
  },
  // 4877 D4a: kayıttan üretilen kalite belgeleri.
  'kalite-merkezi.olcum-raporu-no': {
    modul: 'kalite-merkezi', tur: 'numara', varsayilan: 'OR-{YYYY}-{SAYAC:4}', alanlar: [], baslik: 'Ölçüm raporu numarası',
    aciklama: 'Kayıttan çıkarılan ölçüm raporunun numarası; çıkmış raporlar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.',
  },
  'kalite-merkezi.olcum-raporu-dok-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 40, bosOlabilir: true, baslik: 'Ölçüm raporu: doküman no',
    aciklama: 'Ölçüm Raporu PDF\'inin bandındaki doküman numarası.',
  },
  'kalite-merkezi.olcum-raporu-rev-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 10, bosOlabilir: true, baslik: 'Ölçüm raporu: revizyon no',
    aciklama: 'Ölçüm Raporu PDF\'inin bandındaki revizyon numarası.',
  },
  'kalite-merkezi.olcum-raporu-rev-tarihi': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 20, bosOlabilir: true, baslik: 'Ölçüm raporu: revizyon tarihi',
    aciklama: 'Ölçüm Raporu PDF\'inin bandındaki revizyon tarihi (yazıldığı gibi basılır).',
  },
  'kalite-merkezi.olcum-raporu-gizlilik': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 60, bosOlabilir: true, baslik: 'Ölçüm raporu: gizlilik',
    aciklama: 'Ölçüm Raporu PDF\'inin altındaki gizlilik sınıfı.',
  },
  'kalite-merkezi.olcum-raporu-uyari': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 200, bosOlabilir: true, baslik: 'Ölçüm raporu: alt uyarı',
    aciklama: 'Ölçüm Raporu PDF\'inin altındaki uyarı satırı.',
  },
  'kalite-merkezi.fai-no': {
    modul: 'kalite-merkezi', tur: 'numara', varsayilan: 'FAI-{YYYY}-{SAYAC:4}', alanlar: [], baslik: 'FAI numarası',
    aciklama: 'Kayıttan çıkarılan ilk parça muayene raporunun (AS9102) numarası; çıkmış raporlar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.',
  },
  'kalite-merkezi.fai-dok-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 40, bosOlabilir: true, baslik: 'FAI: doküman no',
    aciklama: 'FAI formlarının bandındaki doküman numarası.',
  },
  'kalite-merkezi.fai-rev-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 10, bosOlabilir: true, baslik: 'FAI: revizyon no',
    aciklama: 'FAI formlarının bandındaki revizyon numarası.',
  },
  'kalite-merkezi.fai-rev-tarihi': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 20, bosOlabilir: true, baslik: 'FAI: revizyon tarihi',
    aciklama: 'FAI formlarının bandındaki revizyon tarihi (yazıldığı gibi basılır).',
  },
  'kalite-merkezi.fai-gizlilik': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 60, bosOlabilir: true, baslik: 'FAI: gizlilik',
    aciklama: 'FAI formlarının altındaki gizlilik sınıfı.',
  },
  'kalite-merkezi.fai-uyari': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 200, bosOlabilir: true, baslik: 'FAI: alt uyarı',
    aciklama: 'FAI formlarının altındaki uyarı satırı.',
  },
  'kalite-merkezi.uygunluk-no': {
    modul: 'kalite-merkezi', tur: 'numara', varsayilan: 'UB-{YYYY}-{SAYAC:4}', alanlar: [], baslik: 'Uygunluk belgesi numarası',
    aciklama: 'Kayıttan çıkarılan uygunluk belgesinin numarası; çıkmış belgeler değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.',
  },
  'kalite-merkezi.uygunluk-dok-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 40, bosOlabilir: true, baslik: 'Uygunluk belgesi: doküman no',
    aciklama: 'Uygunluk belgesinin bandındaki doküman numarası.',
  },
  'kalite-merkezi.uygunluk-rev-no': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 10, bosOlabilir: true, baslik: 'Uygunluk belgesi: revizyon no',
    aciklama: 'Uygunluk belgesinin bandındaki revizyon numarası.',
  },
  'kalite-merkezi.uygunluk-rev-tarihi': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 20, bosOlabilir: true, baslik: 'Uygunluk belgesi: revizyon tarihi',
    aciklama: 'Uygunluk belgesinin bandındaki revizyon tarihi (yazıldığı gibi basılır).',
  },
  'kalite-merkezi.uygunluk-gizlilik': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 60, bosOlabilir: true, baslik: 'Uygunluk belgesi: gizlilik',
    aciklama: 'Uygunluk belgesinin altındaki gizlilik sınıfı.',
  },
  'kalite-merkezi.uygunluk-uyari': {
    modul: 'kalite-merkezi', tur: 'metin', varsayilan: '', enUzun: 200, bosOlabilir: true, baslik: 'Uygunluk belgesi: alt uyarı',
    aciklama: 'Uygunluk belgesinin altındaki uyarı satırı.',
  },
  'kalite-merkezi.belge-bekleyen-karar': {
    modul: 'kalite-merkezi', tur: 'secim', varsayilan: 'sor', secenekler: GECIS_KIPLERI, baslik: 'Karar bekleyen varken kalite belgesi',
    aciklama: 'Emrin karar bekleyen parçası, numunesi ya da açık uygunsuzluğu varken ölçüm raporu, FAI ya da uygunluk belgesi çıkarma. Durdurur: belge çıkmaz. Gerekçeyle geç: çıkaran neden yazar. Uyarır: belge çıkar, bekleyenler kayda yazılır.',
  },
  // 4877: majör ve kritik hatalı parçada kurul imzası bitene dek ne olur. Karar yazılırken okunur; sonra değişmesi açık kurulu etkilemez.
  'kalite-merkezi.kurul-hurda': { ...kurul, baslik: 'Kurul imzası sürerken: hurda' },
  'kalite-merkezi.kurul-red': { ...kurul, baslik: 'Kurul imzası sürerken: red' },
  'kalite-merkezi.kurul-rework': { ...kurul, baslik: 'Kurul imzası sürerken: rework' },
  'kalite-merkezi.kurul-kabul': { ...kurul, baslik: 'Kurul imzası sürerken: kabul' },
  'kalite-merkezi.kurul-sartli-kabul': { ...kurul, baslik: 'Kurul imzası sürerken: şartlı kabul' },
} as const satisfies Record<string, AyarTanimi>;
