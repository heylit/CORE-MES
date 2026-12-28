import type { EksikSatiri } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { gunMetni, planOnaysiz } from '../denetim-plani/kurallar.ts';
import type { denetlenmeyenBolumler, OnayDurumu } from '../denetim-plani/kurallar.ts';
import { MADDELER, satir } from './kurallar.ts';

// Yıllık denetim planının Eksikler satırları. Plan hiç yoksa yalnız "plansız" satırı çıkar (kurallar.ts).
export function planSatirlari(g: { onay: OnayDurumu; bolumler: ReturnType<typeof denetlenmeyenBolumler> }, bugun: string): EksikSatiri[] {
  const ortak = { maddeler: MADDELER.icDenetim, sayfa: { ad: 'İç denetim', yol: '/denetim-hazirlik/yeni/ic-denetimler' } };
  const { onay, bolumler: { ucYil, kayitsiz } } = g;
  const yil = String(onay.yil);
  return [
    ...(planOnaysiz(onay, bugun) ? [satir({ ...ortak, anahtar: 'ic-denetim-plan-onaysiz', durum: 'eksik', metin: `${yil} iç denetim planı onaylanmamış`, aciklama: 'Planı Genel Müdür onaylar; onaysız plan denetimleri durdurmaz.', sorumlu: 'Genel Müdür' })] : []),
    ...(onay.onayli && onay.fark > 0 ? [satir({ ...ortak, anahtar: 'ic-denetim-plan-farki', durum: 'gorulemiyor', metin: `${yil} iç denetim planında onaydan sonra ${String(onay.fark)} değişiklik var`, aciklama: 'Değişiklikler İç denetim sayfasında yazar; plan yeniden onaylanınca bu satır kalkar.' })] : []),
    ...(ucYil.length > 0 ? [satir({ ...ortak, anahtar: 'ic-denetim-uc-yil', durum: 'eksik', metin: `${String(ucYil.length)} bölüm üç yıldır denetlenmedi`, kayitlar: ucYil.map((b) => ({ ad: b.ad, aciklama: `son denetim ${gunMetni(b.son)}`, yol: null })) })] : []),
    ...(kayitsiz.length > 0 ? [satir({ ...ortak, anahtar: 'ic-denetim-bolum-kayitsiz', durum: 'gorulemiyor', metin: `${String(kayitsiz.length)} bölümün programda biten iç denetimi yok`, aciklama: 'Denetim daha önce kâğıtta ya da eski kayıtta yapılmış olabilir.', kayitlar: kayitsiz.map((ad) => ({ ad, aciklama: 'programda biten denetimi yok', yol: null })) })] : []),
  ];
}
