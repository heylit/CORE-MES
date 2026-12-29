import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { OnTalep, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { OnayPenceresi, Pencere } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';
import type { Duzenleme } from './KalemSutunlari.tsx';

type Form = { tur: 'yeni'; taslak: readonly OnTalep[] | null; emir: number | null } | { tur: 'duzenle'; talep: Talebim; kip: Duzenleme };

// 4414: yeni talep, düzenleme ve güncelleme talebi Talepler sayfasının iki görünümünde de (satın alma ve talep eden) aynı yan
// pencerede açılır. Ctrl K komutu, arama sonucu (1237), termin takibi (2433) ve üretim emri (3329) formu `?bolum=yeni` ile açar.
export function useTalepFormu(): { pencere: ReactNode; yeni: (taslak?: readonly OnTalep[] | null) => void; duzenle: (t: Talebim, kip: Duzenleme) => void } {
  const [form, formYaz] = useState<Form | null>(null);
  const [adres, adresYaz] = useSearchParams();
  const konum = useLocation();
  useEffect(() => {
    if (adres.get('bolum') !== 'yeni') return;
    const durum = konum.state as { taslak?: readonly OnTalep[] | null; uretimEmriId?: number | null } | null;
    formYaz({ tur: 'yeni', taslak: durum?.taslak?.length ? durum.taslak : null, emir: typeof durum?.uretimEmriId === 'number' ? durum.uretimEmriId : null });
    adresYaz((eski) => { const y = new URLSearchParams(eski); y.delete('bolum'); return y; }, { replace: true });
  }, [adres, adresYaz, konum.state]);
  // SA-8: dolu form (Esc, perde, kapatma düğmesi, Vazgeç) sormadan kapanmaz; ortak form penceresiyle aynı soru.
  // Ref: yazar yazmaz basılan Esc, state'in bir sonraki çizimini beklemeden doğru hâli görür.
  const kirli = useRef(false);
  const siradakiTalep = useRef<string | null>(null);
  const kirliBildir = useCallback((k: boolean, not: string | null) => { kirli.current = k; siradakiTalep.current = not; }, []);
  const [soruyor, soruyorYaz] = useState(false);
  const [soruNotu, soruNotuYaz] = useState<string | null>(null);
  const kapat = () => { formYaz(null); kirli.current = false; soruyorYaz(false); };
  const kapatmayiIste = () => { if (kirli.current) { soruNotuYaz(siradakiTalep.current); soruyorYaz(true); } else kapat(); };
  const pencere = (
    <>
    <Pencere acik={form !== null} kapat={kapatmayiIste} yaziSorusu={false} tur="yan" formlu simge="cart"
      baslik={form?.tur === 'duzenle' ? `${form.talep.no} ${form.kip === 'guncelle' ? 'güncelleme talebi' : 'düzenle'}` : 'Yeni talep'}>
      {form && (form.tur === 'yeni'
        ? <TalepAc taslak={form.taslak} taslakEmri={form.emir} taslakBitti={kapat} vazgecildi={kapatmayiIste} kirliBildir={kirliBildir} />
        : <TalepAc duzenlenen={form.talep} guncelleme={form.kip === 'guncelle'} duzenlemeBitti={kapat} vazgecildi={kapatmayiIste} kirliBildir={kirliBildir} />)}
    </Pencere>
    <OnayPenceresi acik={form !== null && soruyor} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli
      onayla={kapat} vazgec={() => { soruyorYaz(false); }}>
      <p>{soruNotu !== null && <>{soruNotu} </>}Yaptığınız değişiklikler kaydedilmedi. Çıkarsanız silinir.</p>
    </OnayPenceresi>
    </>
  );
  return { pencere, yeni: (taslak = null) => formYaz({ tur: 'yeni', taslak, emir: null }), duzenle: (t, kip) => formYaz({ tur: 'duzenle', talep: t, kip }) };
}
