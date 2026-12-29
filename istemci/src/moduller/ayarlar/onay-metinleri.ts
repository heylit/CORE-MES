import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import type { EpostaDurumuCevabi } from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { EPOSTA_KIP_ADLARI, type EpostaKipi } from '#paylasilan/sozlesme/eposta-sabitleri.ts';

type Deger = Ayar['deger'];
// `durum`: kişi e-postayı yönetemiyorsa ya da okunamadıysa yoktur; onay yine sorulur, yalnız sayı yazmaz.
export interface OnayBilgisi { oku: (anahtar: string) => Deger; durum: EpostaDurumuCevabi | null }

// Geri alınamayan sonucu olan ayarlar. Metin ayarın anahtarına bağlıdır: satır konuda, aramada, "Değiştirilenler"de ya da Bildirim
// Merkezi'nde nerede değişirse değişsin aynı onay sorulur. Açmak kuyruğu hemen gönderir; dış servise geçmek ve ayrıntıyı oradan
// göndermek içeriği firma dışına çıkarır.
const METINLER: Readonly<Record<string, (deger: Deger, b: OnayBilgisi) => string | null>> = {
  'bildirim.eposta': (deger, { oku, durum }) => {
    if (deger !== true) return null;
    const kip = EPOSTA_KIP_ADLARI[durum?.kip ?? oku('bildirim.eposta-kipi') as EpostaKipi];
    if (durum === null) return 'Gönderimi aç: kuyrukta bekleyen e-postalar hemen gidecek.';
    return durum.ortam === 'hazir'
      ? `Gönderimi aç: kuyruktaki ${String(durum.kuyrukta)} e-posta ${kip} üzerinden hemen gidecek.`
      : `Gönderimi aç: ${kip} adresi sunucuda tanımlanınca e-postalar gitmeye başlar.`;
  },
  'bildirim.eposta-kipi': (deger, { oku, durum }) => {
    if (deger !== 'dis-servis' || oku('bildirim.eposta-kipi') === 'dis-servis') return null;
    const kuyruk = durum === null ? 'kuyruktaki e-postalar' : `kuyruktaki ${String(durum.kuyrukta)} e-posta`;
    return `E-postalar bundan sonra ${EPOSTA_KIP_ADLARI['dis-servis']} üzerinden, firma dışındaki sunucudan gidecek.${oku('bildirim.eposta') === true ? ` Gönderim açık; ${kuyruk} da bu yoldan gider.` : ''}`;
  },
  'bildirim.eposta-dis-ayrinti': (deger) => (deger === true
    ? 'E-postalar dış posta servisinden giderken tedarikçi, müşteri ve malzeme adları firma dışındaki sunucudan geçecek.' : null),
};

export const ONAY_ISTEYENLER: readonly string[] = Object.keys(METINLER);
export const onayMetni = (anahtar: string, deger: Deger, bilgi: OnayBilgisi): string | null => METINLER[anahtar]?.(deger, bilgi) ?? null;
