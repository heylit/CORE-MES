import { Simge } from '../../../../ortak/arayuz/index.ts';
import { HAZIRLIK_UFKU } from './hazirlik.ts';

// Üst şeridin süzgeç rozetleri: basılınca yalnız ilgili işlerin emirleri görünür (4236 K1, K2).
export function GerideRozeti({ adet, isSayisi, basili, kapali, degistir }: { adet: number; isSayisi: number; basili: boolean; kapali: boolean; degistir: () => void }) {
  return (
    <button
      type="button" className="tc-pyq-ok tc-pyq-geride-rozet" aria-pressed={basili} data-geride={isSayisi > 0 ? '' : undefined} disabled={kapali}
      aria-label={`${String(adet)} adet geride, ${String(isSayisi)} süren iş sayımda plana göre geride`}
      title={`${String(adet)} adet geride · ${String(isSayisi)} iş: süren işlerden sayılan adedi standart süreye göre geride kalanlar; basınca yalnız onların emirleri görünür`}
      onClick={degistir}
    ><Simge ad="gauge" boyut="k" /><b>{adet}</b><small className="tc-pyq-ok-kisa" aria-hidden="true">geride</small><span>{`adet geride · ${String(isSayisi)} iş`}</span></button>
  );
}

export function HazirlikRozeti({ isSayisi, basili, kapali, degistir }: { isSayisi: number; basili: boolean; kapali: boolean; degistir: () => void }) {
  const tanim = `${String(isSayisi)} iş hazırlıksız: başlatmayı durduran hazırlık maddesi (CNC kurulumu, çizim, terminale gönderim) eksik ve önümüzdeki ${String(HAZIRLIK_UFKU)} açık saatte başlayacak; basınca yalnız bu işlerin emirleri görünür`;
  return (
    <button
      type="button" className="tc-pyq-ok tc-pyq-hazirlik-rozet" aria-pressed={basili} data-hazirlik-rozet="" disabled={kapali}
      aria-label={tanim} title={tanim}
      onClick={degistir}
    ><Simge ad="x" boyut="k" /><b>{isSayisi}</b><small className="tc-pyq-ok-kisa" aria-hidden="true">hazırlıksız</small><span>iş hazırlıksız</span></button>
  );
}
