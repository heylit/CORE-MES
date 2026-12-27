import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TeklifIstekFormuCevabi, TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { useBildirim } from '../../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../../ortak/veri/acilis-kaydi.ts';
import { eskiSurumHatasiMi, hataIletisi } from '../../../ortak/veri/api.ts';
import { SURE, cagri } from '../talep/ortak.ts';

const ANAHTAR = ['satin-alma', 'teklif-istek-formu'] as const;
// Sipariş Emri'nin arkasına neyin ekleneceği kayıtlı şartname metnine bağlıdır.
const SARTNAME_ANAHTARI = ['satin-alma', 'siparis-emri-sartnamesi'] as const;

interface Secenek {
  // Ekranın düzenlediği bölüm.
  bolum: (icerik: TeklifIstekFormuIcerigi) => unknown;
  // Kaydedilmemiş taslak var.
  taslakVar: boolean;
  // Kaydedildi ya da "Kaydı yenile": taslak bırakılır.
  birak: () => void;
  basari: string;
  hataMetni: string;
}

// Satın alma formlarının ayarı tek kayıttır (tek uç, tek sürüm); her ekran yalnız kendi bölümünü düzenler ama tamamını yazar.
// Öteki bölümler başkasının yazdığı gibi gider; ekranın kendi bölümünü başkası değiştirdiyse üstüne yazılmaz.
export function useFormAyari({ bolum, taslakVar, birak, basari, hataMetni }: Secenek) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const form = useQuery({ queryKey: ANAHTAR, queryFn: () => cagri.get('/satin-alma-teklif-istek-formu', SURE) });
  const { kayit, yeni, al } = useAcilisParcasi(form.data, (c) => c && bolum(c.icerik), taslakVar);
  const [hata, hataYaz] = useState<string | null>(null);
  const mutasyon = useMutation({
    mutationFn: (govde: { surum: number; icerik: TeklifIstekFormuIcerigi }) => cagri.post('/satin-alma-teklif-istek-formu/kaydet', { govde, ...SURE }),
    onMutate: () => { hataYaz(null); },
    onSuccess: (c: TeklifIstekFormuCevabi) => { 
      istemci.setQueryData(ANAHTAR, c); birak(); bildir('tamam', basari);
      void istemci.invalidateQueries({ queryKey: SARTNAME_ANAHTARI });
    },
    onError: (h) => {
      hataYaz(hataIletisi(h, hataMetni));
      if (eskiSurumHatasiMi(h)) void istemci.invalidateQueries({ queryKey: ANAHTAR });
    },
  });
  return {
    form, kayit, hataYaz,
    kaydet: (icerik: Partial<TeklifIstekFormuIcerigi>) => { if (kayit) mutasyon.mutate({ surum: kayit.surum, icerik: { ...kayit.icerik, ...icerik } }); },
    kaydediyor: mutasyon.isPending,
    hata: { ileti: hata, yazilanDurur: true, yenile: yeni === null ? undefined : () => { al(yeni); birak(); hataYaz(null); } },
  };
}
