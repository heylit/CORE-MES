import type { AyarTanimi } from '../ayar-tanimi.ts';

export const PLAN_AYARLARI = {
  'plan.dort-goz': {
    modul: 'plan',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Plan onayında dört göz kuralı',
    aciklama: 'Açıkken planı onaya gönderen kişi aynı planı onaylayıp canlıya alamaz. Kapalıyken (varsayılan) canlıya alma yetkisi olan kişi kendi gönderdiğini de onaylar.',
  },
  // 1477 a: motorun ufku ve zaman dilimi. Ufuk ötesindeki iş "planlanamadı (kaynak ya da ufuk)" olur; uzun ufuk ve kısa dilim çözüm
  // süresini uzatır (sunucu sınırı 60 sn).
  'plan.motor-ufuk-gun': {
    modul: 'plan',
    tur: 'sayi',
    varsayilan: 120,
    enAz: 28,
    enCok: 182,
    ondalik: 0,
    baslik: 'Plan motorunun ufku (gün)',
    aciklama: 'Motorun planladığı gün sayısı, planın başlangıç gününden. Ötesine düşen iş planlanamadı sayılır. Ufuk uzadıkça plan süresi uzar.',
  },
  'plan.motor-dilim-dk': {
    modul: 'plan',
    tur: 'secim',
    varsayilan: '15',
    secenekler: [{ deger: '15', etiket: '15 dakika' }, { deger: '30', etiket: '30 dakika' }],
    baslik: 'Plan motorunun zaman dilimi',
    aciklama: 'Kapasite bu dilimlerle sayılır. 30 dakika uzun ufukta planı hızlandırır, kısa işlerde kapasiteyi daha kaba sayar.',
  },
  // 1720 kaynak (1683 b): motor girdisinin kaynak alanları (vardiya, takvim, tezgâh, kişi, devamsızlık) sahibi modüllerden tipli kurulur.
  // Kapalıyken eski yol aynen koşar. Kıyas setiyle denemek içindir; eski yol silinince (1723) kalkar.
  'plan.tipli-girdi': {
    modul: 'plan',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Plan girdisinin kaynakları tipli yoldan',
    aciklama: 'Açıkken planın vardiya, takvim, tezgâh, kişi ve devamsızlık bilgisi doğrudan sahibi modüllerden kurulur. Kapalıyken (varsayılan) eski birleştirme kullanılır. Deneme içindir.',
  },
  // 2319 (2311 S10): Arkon'daki periyodik bakım planları motora duruş olarak girer. 2512 a: canlıda açıktır (varsayılan açık).
  'plan.bakim-girdisi': {
    modul: 'plan',
    tur: 'boolean',
    varsayilan: true,
    baslik: 'Periyodik bakım plana girsin',
    aciklama: 'Açıkken (varsayılan) Üretim Hazırlık\'taki periyodik bakımlar, makinenin çalışma saatine denk gelen ilk dilimde plan duruşu olarak eklenir; planlamacı silebilir. Kapalıyken bakım plana girmez.',
  },
  // 4299 a: plan hesabının süre sınırı; Planı kur, Plan seçenekleri, Malzeme terminleri, sunucunun kuyruk turu ve teklif denemesi bu süreyi
  // paylaşır. Ekran sonucu bu süre ve 30 sn pay kadar bekler.
  'plan.hesap-suresi-sn': {
    modul: 'plan',
    tur: 'sayi',
    varsayilan: 120,
    enAz: 30,
    enCok: 600,
    ondalik: 0,
    baslik: 'Plan hesap süresi (sn)',
    aciklama: 'Bir plan hesabının en uzun süresi. Süre dolarsa hesap durur ve plan değişmez. Kısıtlar çoksa ve hesap yetişmiyorsa artırın.',
  },
  // 4625 a: plana göre zamanında biten iş emri ölçüsünün payı. Emir, ilk plandaki son adımının bitişinden en çok bu kadar net saat
  // sonra biterse zamanındadır.
  'plan.zamaninda-tolerans-saat': {
    modul: 'plan',
    tur: 'sayi',
    varsayilan: 8,
    enAz: 0,
    enCok: 72,
    ondalik: 0,
    baslik: 'Zamanında bitiş payı (saat)',
    aciklama: 'Ölçüler ekranındaki "plana göre zamanında" oranı için: emir, ilk plandaki bitişinden en çok bu kadar çalışma saati sonra biterse zamanında sayılır. Varsayılan 8 saat (bir vardiya).',
  },
} as const satisfies Record<string, AyarTanimi>;
