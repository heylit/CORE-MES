// 4513: FR.003 ilk değerlendirme soruları (TMI.TZL.TL.002 Ek-1). Başlık ağırlıklarının toplamı 100'dür.
// belge: Evet için dosya ve geçerlilik bitişi zorunlu; udOlmaz: U/D seçilemez; ters: Hayır puan alır.
export const TD_BASLIKLAR = [
  { no: 1, anahtar: 'yonetim', ad: 'Yönetim', agirlik: 10 },
  { no: 2, anahtar: 'teklif', ad: 'Teklif ve sözleşme', agirlik: 8 },
  { no: 3, anahtar: 'kalite', ad: 'Kalite', agirlik: 20 },
  { no: 4, anahtar: 'planlama', ad: 'Planlama', agirlik: 7 },
  { no: 5, anahtar: 'uretim', ad: 'Tasarım ve üretim', agirlik: 20 },
  { no: 6, anahtar: 'tedarik', ad: 'Tedarik', agirlik: 10 },
  { no: 7, anahtar: 'ik', ad: 'İnsan kaynakları', agirlik: 8 },
  { no: 8, anahtar: 'mali', ad: 'Mali', agirlik: 7 },
  { no: 9, anahtar: 'tesis', ad: 'Tesis', agirlik: 5 },
  { no: 10, anahtar: 'bilisim', ad: 'Bilişim', agirlik: 5 },
] as const;

export type TdSoru = { no: string; metin: string; belge?: true; udOlmaz?: true; ters?: true };
export const TD_SORULAR: readonly TdSoru[] = [
  { no: '1.1', metin: 'Firmanın ortakları belirli periyotlar ile karar alma toplantıları gerçekleştirmekte midir?' },
  { no: '1.2', metin: 'Firmanın tanımlanmış organizasyon şeması var mıdır?' },
  { no: '1.3', metin: 'Firma organizasyonunda bulunan kritik çalışanlar için görev, yetki ve sorumluluklar tanımlanmış mıdır?' },
  { no: '1.4', metin: 'Firma finansal kaynaklarını yönetmek için gerekli tedbirleri almış mıdır? (Nakdi ve gayrinakdi teminatlar vb.)' },
  { no: '1.5', metin: 'Sipariş veya sözleşmelerinde yönetim vadeli çalışmaya uygun yaklaşımlar sergilemeye uygun mudur?' },
  { no: '2.1', metin: 'Firmada, vermiş olduğu teklifler öncesi idari ve teknik isterlerin yerine getirilmesine yönelik gözden geçirme yapılmakta mıdır?' },
  { no: '2.2', metin: 'Firmada satış öncesi teklif verme aşamasında sistematik maliyet analizi yapılmakta mıdır?' },
  { no: '2.3', metin: 'Firma ürün / hizmetlerinin satışında ödeme koşullarını seçenekli olarak (peşin, vadeli veya aşamalı) belirlemiş midir?' },
  { no: '2.4', metin: 'Firmada müşteri şikayetlerini değerlendirme metodu tanımlanmış mıdır?' },
  { no: '3.1', metin: 'Firmanın ISO 9001 Kalite Yönetim Sistemi Belgesi mevcut mudur?', belge: true },
  { no: '3.2', metin: 'Firmada ürün kalitesinden sorumlu birim veya çalışan bulunmakta mıdır?', udOlmaz: true },
  { no: '3.3', metin: 'Firmada iş süreçleri tanımlı mıdır?', udOlmaz: true },
  { no: '3.4', metin: 'Firmada temel ölçüm ekipmanları (kumpas, mikrometre vb.) bulunmakta mıdır?' },
  { no: '3.5', metin: 'Firmada ileri düzeyde ölçüm ekipmanları (CMM, profil projektör vb.) bulunmakta mıdır?' },
  { no: '3.6', metin: 'Firma ölçüm ekipmanlarını periyodik olarak kalibre ettirmekte midir?' },
  { no: '3.7', metin: 'Ürünün satışı öncesi gerekli test ve muayene faaliyetleri yürütülmekte midir?', udOlmaz: true },
  { no: '3.8', metin: 'Firma müşteri talebi olan özel test ve muayeneler için ihtiyaç duyulması durumunda akredite kuruluşları kullanmakta mıdır?' },
  { no: '3.9', metin: 'Firma müşterisine yazılı uygunluk beyanı vermekte midir?' },
  { no: '3.10', metin: 'Firma uygunsuzluklarını sistematik şekilde düzeltebilmekte midir?', udOlmaz: true },
  { no: '4.1', metin: 'Firma kaynaklarını sistematik bir yaklaşım ile planlayabilmekte midir?' },
  { no: '4.2', metin: 'Firma kaynaklarını planlarken bir yazılım (ERP vb.) kullanmakta mıdır?' },
  { no: '4.3', metin: 'Firmanın depolama ve lojistik imkanları bulunmakta mıdır?' },
  { no: '5.1', metin: 'Firmada ürün tasarımı yapılmakta mıdır?' },
  { no: '5.2', metin: 'Firmada proses tasarımı yapılmakta mıdır?' },
  { no: '5.3', metin: 'Firmanın patentli veya marka sahibi olduğu bir ürün mevcut mudur?' },
  { no: '5.4', metin: 'Firmanın üretim izin belgesi mevcut mudur?', belge: true },
  { no: '5.5', metin: 'Firmanın üretim süreçleri tanımlanmış mıdır?' },
  { no: '5.6', metin: 'Firmanın üretimi için ihtiyaç duyulan makine ve ekipmanlar (CNC, torna vb.) mevcut mudur?' },
  { no: '5.7', metin: 'Firmanın üretim yapabilmeye yönelik metodları belirlemekte midir?' },
  { no: '5.8', metin: 'Firma üretim için ihtiyaç duyduğu takım, aparat, mastarları mevcut mudur?' },
  { no: '5.9', metin: 'Firma üretimde kullanmış olduğu makine ve teçhizatın bakımlarını düzenli olarak yapabiliyor mu?' },
  { no: '5.10', metin: 'Firmanın üretiminde çalışanlarının özel eğitimleri sertifikaları mevcut mudur?' },
  { no: '5.11', metin: 'Firma tasarım veya üretimde izlenebilirliği sağlayabilmekte midir?' },
  { no: '5.12', metin: 'Firmada kabul edilmiş uygun girdi / ara ürün / son ürün kontrol altına alınmakta mıdır?' },
  { no: '5.13', metin: 'Kabullü ürünleri depolayacak yeterli alana sahip midir?' },
  { no: '6.1', metin: 'Firma satın alma faaliyetlerini sistematik bir yaklaşımla yönetebiliyor mu?' },
  { no: '6.2', metin: 'Firma tedarikçileri değerlendiriyor mu?' },
  { no: '6.3', metin: 'Firma tedarik ettiği malzeme, ürünü doğrulayarak alabiliyor mu?', udOlmaz: true },
  { no: '6.4', metin: 'Firmanın tedarikçilerinden tedarik ettiği malzeme veya ürün yeterlilik sertifikalarını alabiliyor mu?' },
  { no: '7.1', metin: 'Firma çalışanlarını sistematik bir yaklaşım ile işe alıyor mu?' },
  { no: '7.2', metin: 'Firma çalışanlarının sigorta primlerini düzenli olarak ödüyor mu?', udOlmaz: true },
  { no: '7.3', metin: 'Firma çalışanlarını işleri ile ilgili eğitimleri almaları yönünde destekliyor ve fırsatlar sunmakta mıdır?' },
  { no: '7.4', metin: 'Firma çalışanlarının performansını düzenli ölçüyor mu?' },
  { no: '8.1', metin: 'Firmanın mali kayıtları düzenli tutuluyor mu?', udOlmaz: true },
  { no: '8.2', metin: 'Firmanın bankalar nezdinde teminatları ile ilgili bugüne kadar herhangi bir sıkıntı yaşanmış mıdır?', udOlmaz: true, ters: true },
  { no: '8.3', metin: 'Firmanın mevzuat hükümleri gereğince geçmiş sosyal güvenlik borcu bulunmakta mıdır?', udOlmaz: true, ters: true },
  { no: '9.1', metin: 'Firmada tesis bakım onarım faaliyetlerini yürütecek bir ekip bulunmakta mıdır?' },
  { no: '9.2', metin: 'Firmanın ISO 14001 Çevre Yönetim Sistemi Belgesi mevcut mudur?', belge: true },
  { no: '9.3', metin: 'Firmada mevzuatlar gereği iş güvenliği kuralları uygulanmakta mıdır?' },
  { no: '9.4', metin: 'Firmanın ISO 45001 İş Sağlığı ve Güvenliği Yönetim Sistemi Belgesi mevcut mudur?', belge: true },
  { no: '9.5', metin: 'Firmanın tesis güvenlik belgesi mevcut mudur?', belge: true },
  { no: '9.6', metin: 'Firmanızda özel güvenlik personeli mevcut mudur?' },
  { no: '10.1', metin: 'Bilişim alt yapısının sürekliliğini sağlamaya yönelik gerekli tedbirler alınmış mıdır?' },
  { no: '10.2', metin: 'Firma bilgisayar, yazıcı vb. donanımın envanterini tutuyor ve takip sistematiğini güvence altına almış mıdır?' },
  { no: '10.3', metin: 'Firmada kullanılan yazılımlar lisanslı mıdır?' },
  { no: '10.4', metin: 'Firmanın ISO 27001 Bilgi Güvenliği Yönetim Sistemi Belgesi mevcut mudur?', belge: true },
];

export type TdCevapDegeri = 'evet' | 'hayir' | 'ud';
export type TdCevapOzu = { cevap: TdCevapDegeri; gecerlilikBitis: string | null };
export type TdBaslikPuani = { no: number; ad: string; agirlik: number; bos: number; oran: number | null; riskli: boolean };
export type TdPuan = { puan: number | null; basliklar: TdBaslikPuani[]; eksik: string[]; kaliteRiskli: boolean };

const baslikNo = (soruNo: string): number => Number(soruNo.slice(0, soruNo.indexOf('.')));

// TL.002 puanı; ekran ve sunucu aynı hesabı kullanır (sunucu kaydederken ve onayda yeniden hesaplar). Soru olumluysa 1 (ters soruda
// Hayır olumludur), U/D paydadan düşer; belge sorusunda geçerlilik bitişi `bugun`den önceyse Evet, Hayır sayılır. Başlık oranı
// olumlu / (soru - U/D); bütün soruları U/D olan başlık ağırlığıyla birlikte düşer. Puan = Σ oran x ağırlık / Σ sayılan ağırlık x 100,
// yuvarlanmaz. Boş soru varsa ya da sayılan başlık yoksa puan null (sıfır yazılmaz). Oran 0,5'ten küçükse başlık RİSKLİ.
export function tdPuanla(cevaplar: ReadonlyMap<string, TdCevapOzu>, bugun: string): TdPuan {
  const eksik: string[] = [];
  const basliklar = TD_BASLIKLAR.map((b): TdBaslikPuani => {
    let bos = 0;
    let payda = 0;
    let olumlu = 0;
    for (const s of TD_SORULAR) {
      if (baslikNo(s.no) !== b.no) continue;
      const c = cevaplar.get(s.no);
      if (c === undefined) { bos++; eksik.push(s.no); continue; }
      if (c.cevap === 'ud') continue;
      payda++;
      const evet = c.cevap === 'evet' && !(s.belge === true && (c.gecerlilikBitis === null || c.gecerlilikBitis < bugun));
      if (s.ters === true ? !evet : evet) olumlu++;
    }
    const oran = bos > 0 || payda === 0 ? null : olumlu / payda;
    return { no: b.no, ad: b.ad, agirlik: b.agirlik, bos, oran, riskli: oran !== null && oran < 0.5 };
  });
  const sayilan = basliklar.filter((b) => b.oran !== null);
  const agirlik = sayilan.reduce((t, b) => t + b.agirlik, 0);
  const puan = eksik.length > 0 || agirlik === 0 ? null : (sayilan.reduce((t, b) => t + (b.oran ?? 0) * b.agirlik, 0) / agirlik) * 100;
  return { puan, basliklar, eksik, kaliteRiskli: basliklar.find((b) => b.no === 3)?.riskli === true };
}

// Onayda çıkacak durum (karar 4513 madde 4): >= 70 Onaylı, 50-70 Şartlı onaylı, < 50 Uygun değil; 70 ve üstü ama Kalite başlığı
// RİSKLİ ise Şartlı onaylı. Karşılaştırma ham değerle.
export function tdSonuc(puan: number | null, kaliteRiskli: boolean): 'onayli' | 'sartli_onayli' | 'uygun_degil' | null {
  if (puan === null) return null;
  if (puan < 50) return 'uygun_degil';
  return puan < 70 || kaliteRiskli ? 'sartli_onayli' : 'onayli';
}
