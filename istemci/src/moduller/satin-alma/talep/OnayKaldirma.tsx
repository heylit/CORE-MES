import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { CokSatir, OnayPenceresi, useBildirim, type MenuOgesi } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { SURE, anahtarlar, cagri } from './ortak.ts';

// 5124: "Onayı kaldır" üç nokta menüsünde. Tuşun olup olmadığını ve kapalıysa nedenini sunucu verir (yetkisizde alan gelmez).
export function useOnayKaldirma(t: Talebim): { ogeler: MenuOgesi[]; pencere: ReactNode } {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const [acik, acikYaz] = useState(false);
  const [gerekce, gerekceYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  // Ağ kopup yeniden gönderilen istek aynı kimliği taşır; gövde değişince yeni istektir.
  const [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  useEffect(() => { kimlikYaz(yeniIstekKimligi()); }, [gerekce, t.surum]);
  const kaldir = useMutation({
    mutationFn: ({ surum, neden }: { surum: number; neden: string }) => tekrarKorumaliGonder(
      (deneme) => cagri.post('/satin-alma-talepleri/:id/onayi-kaldir', { parametre: { id: t.id }, govde: { gerekce: neden, surum }, ...deneme }), { ...SURE, istekKimligi: kimlik }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
      void qc.invalidateQueries({ queryKey: ['satin-alma', 'talep-sureci', t.id] });
      void qc.invalidateQueries({ queryKey: anahtarlar.ozet });
      bildir('tamam', `${t.no} onayı kaldırıldı; talep düzenlenebilir.`);
      acikYaz(false);
    },
    onError: (h) => { hataYaz(hataIletisi(h, 'Onay kaldırılamadı; yeniden deneyin.')); void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi }); },
  });
  const o = t.onayKaldirma;
  if (o === undefined) return { ogeler: [], pencere: null };
  const onayla = () => {
    const neden = gerekce.trim();
    if (neden === '') { hataYaz('Gerekçe yazın; talep sahibi ve onaylayan görür.'); return; }
    if (t.surum === undefined) { hataYaz('Talep değişmiş olabilir; sayfayı yenileyin.'); return; }
    hataYaz(null);
    kaldir.mutate({ surum: t.surum, neden });
  };
  return {
    ogeler: [{
      anahtar: 'onayi-kaldir', baslik: 'Onayı kaldır', simge: 'rotate', sec: () => { gerekceYaz(''); hataYaz(null); acikYaz(true); },
      ...(o.neden === null ? {} : { pasif: true, pasifNedeni: o.neden }),
    }],
    pencere: (
      <OnayPenceresi acik={acik} baslik={`${t.no} onayı kaldırılsın mı?`} onayMetni="Onayı kaldır" yukleniyor={kaldir.isPending} onayla={onayla} vazgec={() => { acikYaz(false); }}>
        <div className="sa-talep-ara">
        <p>Talep düzenlenebilir olur ve yeniden onaya gider. O zamana kadar teklif ve sipariş adımları durur. Teklifler silinmez; değişen kalemi firmalara yeniden göndermeniz gerekir.{o.fiyatOnayi && ' Fiyat onayı da yeniden alınır.'}</p>
        <CokSatir etiket="Gerekçe" required rows={2} maxLength={900} value={gerekce} onChange={(e) => { gerekceYaz(e.target.value); }} {...(hata === null ? {} : { hata })} />
        </div>
      </OnayPenceresi>
    ),
  };
}
