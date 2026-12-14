import { FormHucre, FormIzgara, FormPenceresi, Secim } from '../../../ortak/arayuz/index.ts';
import { useForm } from '../../../ortak/veri/form.ts';
import type { SiparisSatiri } from '../merkez/calc.ts';
import { siparisVerAc } from '../merkez/siparis-penceresi.ts';

// 4418 D8 (kullanıcı 19:54Z): Siparişler'de "Yeni sipariş" ayrı sayfa değil, pencere. Sipariş yalnız onaylanmış karardan doğar
// (talepsiz serbest sipariş yok, KURGU varsayım 15): onaylı ve siparişi verilmemiş kararlardan biri seçilir, talebin Sipariş adımı
// açılır; sipariş no, tarih ve beklenen teslim orada girilir (dört göz ve onay kuralı aynen, Onaylandı satırındaki "Siparişi ver" ile aynı yol).
export function YeniSiparisPenceresi({ acik, kapat, onaylananlar }: { acik: boolean; kapat: () => void; onaylananlar: readonly SiparisSatiri[] }) {
  const form = useForm<{ karar: string }, string>({
    ilk: { karar: '' },
    dogrula: (d): Record<string, string> => (d.karar ? {} : { karar: 'Onaylanmış kararı seçin.' }),
    kaydet: (d) => {
      const s = onaylananlar.find((x) => x.anahtar === d.karar);
      return s ? Promise.resolve(s.talepId) : Promise.reject(new Error('Karar bulunamadı.'));
    },
    basarili: (talepId) => { kapat(); siparisVerAc(talepId); },
    hataIletisi: 'Sipariş adımı açılamadı.',
  });
  return (
    <FormPenceresi acik={acik} kapat={kapat} baslik="Yeni sipariş" form={form} kaydetMetni="Sipariş formunu aç" kirli={false}>
      <FormIzgara>
        <FormHucre genislik="tam">
          <Secim etiket="Onaylanmış karar" required bosSecenek="Karar seçin" {...form.alan('karar')}
            ipucu={onaylananlar.length
              ? 'Siparişi verilmemiş onaylı kararlar; tedarikçi başına bir satır. Sipariş formu bu kararla açılır.'
              : 'Siparişi bekleyen onaylı karar yok. Sipariş, talebin kararı onaylanınca verilir.'}
            secenekler={onaylananlar.map((s) => ({ deger: s.anahtar, baslik: `${s.rfqNo ?? s.talepNo} · ${s.tedarikci} · ${s.talepAdi}` }))} />
        </FormHucre>
      </FormIzgara>
    </FormPenceresi>
  );
}
