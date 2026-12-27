import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useYaziIzi, YaziSorusu } from '../../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../../ortak/rota/kaydedilmemis-is.ts';
import { acikPencereOku, closeModal, pencereBekcisiKur, pencereIzle, type AcikPencere } from '../merkez/ui.ts';

// Merkezin pencereleri React dışında çizilir (merkez/ui.ts openModal); yazılanı silmeden önce ortak pencerenin sorusunu sorarlar.
export function MerkezPencereSorusu() {
  const pencere = useSyncExternalStore(pencereIzle, acikPencereOku);
  return pencere === null ? null : <Bekci key={pencere.no} pencere={pencere} />;
}

function Bekci({ pencere }: { pencere: AcikPencere }) {
  const kutu = useRef(pencere.kutu);
  const { yazildi, bak } = useYaziIzi(kutu, true, true);
  const [soruyor, soruyorYaz] = useState(false);
  useAyrilmaUyarisi(pencere.baslik, yazildi);
  useEffect(() => {
    pencereBekcisiKur(() => {
      if (!bak()) return false;
      soruyorYaz(true);
      return true;
    });
    return () => { pencereBekcisiKur(null); };
  }, [bak]);
  return soruyor ? <YaziSorusu don={() => { soruyorYaz(false); }} cik={closeModal} /> : null;
}
