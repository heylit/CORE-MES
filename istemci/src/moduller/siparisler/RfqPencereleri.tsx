import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { CokSatir, FormPenceresi, OnayPenceresi, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { eskiyseYenile, surumCakismasiMi, useKorumaliGonderim, yazmaIletisi } from './yazma.ts';

export function IptalPenceresi({ rfq, kapat }: { rfq: RfqAyrintisi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const form = useForm<{ neden: string }, RfqAyrintisi>({
    ilk: { neden: '' },
    dogrula: (d): AlanHatalari => (d.neden.trim() === '' ? { neden: 'İptal nedeni zorunlu.' } : {}),
    hataIletisi: 'RFQ iptal edilemedi.',
    kaydet: (d) => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/iptal`, { neden: d.neden.trim(), surum: rfq.surum }),
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.rfq(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.rfqListeleri });
      bildir('tamam', `${cevap.no} iptal edildi.`);
      kapat();
    },
    hatada: (hata) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), hata),
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={`${rfq.no} iptal`} form={form} kaydetMetni="RFQ'yu iptal et">
      <p className="tc-sp-ipucu">İptal edilen RFQ yeniden açılmaz ve düzenlenmez.</p>
      <CokSatir etiket="İptal nedeni" required placeholder="Örnek: müşteri projeyi erteledi" {...form.alan('neden')} />
    </FormPenceresi>
  );
}

// 3829 dilim 4a: GO'dan teklif açılır; müşteri, konu, istenen tarih, para birimi, kalemler ve açık sorular gelir, fiyat teklifte verilir.
export function TeklifHazirlaPenceresi({ rfq, kapat }: { rfq: RfqAyrintisi; kapat: () => void }) {
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [hata, hataYaz] = useState<string | null>(null);
  const korumali = useKorumaliGonderim();
  const gonder = useMutation({
    mutationFn: () => korumali<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/teklif-hazirla`, { surum: rfq.surum }),
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.rfq(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.rfqListeleri });
      bildir('tamam', `${cevap.teklifNo ?? 'Teklif'} açıldı (${cevap.no}).`);
      kapat();
      if (cevap.teklifId !== null) void gezin(`/siparisler/teklifler/${String(cevap.teklifId)}/teklif-ver`);
    },
    onError: (h) => {
      hataYaz(yazmaIletisi(h, 'Teklif hazırlanamadı.'));
      if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.rfq(rfq.id) });
    },
  });
  return (
    <OnayPenceresi acik baslik="Teklif hazırla" onayMetni="Teklifi aç" yukleniyor={gonder.isPending} vazgec={kapat} onayla={() => gonder.mutate()}>
      <div className="tc-sp-yigin">
        <p>{`${rfq.no} için yeni teklif açılır: müşteri, konu, istenen teslim, para birimi ve ${String(rfq.kalemler.length)} kalem gelir.`}</p>
        {rfq.degerlendirme?.acikSorular != null && <p>Açık sorular teklif açıklamasına "Müşteriye açık sorular" başlığıyla eklenir.</p>}
        <p className="tc-sp-ipucu">Fiyat ve termin teklifte girilir. RFQ bundan sonra salt okunurdur.</p>
        {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
      </div>
    </OnayPenceresi>
  );
}
