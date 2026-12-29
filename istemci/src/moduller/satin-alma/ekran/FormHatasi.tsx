import { useEffect, useRef } from 'react';
import { Bant } from '../../../ortak/arayuz/index.ts';

/**
 * Uzun formun hatası: kaydet düğmesi formun öteki ucunda olabilir, neden ekranın dışında kalmasın.
 * Kayıt reddinde band görünür yere kayar; geçersiz alanda (`deneme` her basışta artar) odak ilk hatalı alana gider; nedeni kutunun altında yazdığı için alanın tamamı görünür yere kayar.
 */
export function FormHatasi({ hata, deneme }: { hata: string | null; deneme: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hata !== null) ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [hata]);
  useEffect(() => {
    const kutu = deneme > 0 ? ref.current?.closest('form')?.querySelector<HTMLElement>('[aria-invalid="true"]') : null;
    kutu?.focus();
    kutu?.closest('.tc-alan')?.scrollIntoView?.({ block: 'nearest' });
  }, [deneme]);
  return <div ref={ref} hidden={hata === null}>{hata !== null && <Bant ton="hata">{hata}</Bant>}</div>;
}
