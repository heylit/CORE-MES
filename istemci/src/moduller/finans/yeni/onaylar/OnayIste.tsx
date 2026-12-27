import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { CokSatir, Dugme, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { paraMetni, tl } from '../bicim.ts';
import { komutGonder, OnayIstegiBaglami, type OnayIstegi } from '../veri.ts';
import { FaturaSecSaglayici } from './FaturaSec.tsx';
import { hedefAdi } from './kurallar.ts';
import { UyariSaglayici } from './UyariSor.tsx';
import { ONAYLAR_ANAHTARI } from './veri.ts';

// 3971: eşiğe takılan komut için "Onay iste" penceresi. Talep sunucuda aynı komutla açılır; tutarı sunucu hesaplar.
export function OnayIstegiSaglayici({ children }: { children: ReactNode }) {
  const [istek, istekYaz] = useState<OnayIstegi | null>(null);
  return (
    <OnayIstegiBaglami.Provider value={istekYaz}>
      <UyariSaglayici><FaturaSecSaglayici>{children}</FaturaSecSaglayici></UyariSaglayici>
      {istek && <OnayIstePenceresi key={`${istek.hedef}:${JSON.stringify(istek.govde)}`} istek={istek} kapat={() => { istekYaz(null); }} />}
    </OnayIstegiBaglami.Provider>
  );
}

const EN_AZ_GEREKCE = 3;
// Gövdede tutar (ödeme, belge, çek) ya da seçilen faturanın kalanı (düzenli ödeme) varsa gösterilir; iptal ve eşitlemede tutarı sunucu hesaplar, satır yazılmaz.
function tutarMetni(govde: Record<string, unknown>): string | null {
  const fatura = govde.fatura as { kalan?: unknown } | undefined, yazilan = govde.tutar ?? fatura?.kalan;
  const tutar = Number(yazilan);
  if (yazilan === undefined || yazilan === null || !Number.isFinite(tutar)) return null;
  return paraMetni(tutar, typeof govde.paraBirimi === 'string' ? govde.paraBirimi : 'TRY');
}

function OnayIstePenceresi({ istek, kapat }: { istek: OnayIstegi; kapat: () => void }) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  // İptalde neden az önce yazıldı: gerekçe onunla açılır, kişi isterse değiştirir.
  const [gerekce, gerekceYaz] = useState(istek.tur === 'iptal' && typeof istek.govde.neden === 'string' ? istek.govde.neden : '');
  const [hata, hataYaz] = useState<string | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const kisa = gerekce.trim().length < EN_AZ_GEREKCE;
  const gonder = async () => {
    if (kisa) { hataYaz(`Gerekçe en az ${String(EN_AZ_GEREKCE)} karakter.`); return; }
    mesgulYaz(true);
    try {
      await komutGonder({ uc: 'POST /finans/onay-talepleri/ac', govde: { tur: istek.tur, hedef: istek.hedef, govde: istek.govde, gerekce: gerekce.trim() }, tekrar: true, basari: '' });
      void istemci.invalidateQueries({ queryKey: ONAYLAR_ANAHTARI });
      bildir('tamam', 'Onay talebi açıldı. Onaylanınca Onaylar bölümünden uygulayın.');
      kapat();
    } catch (h) {
      hataYaz(hataIletisi(h, 'Onay talebi açılamadı.'));
    } finally {
      mesgulYaz(false);
    }
  };
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik="İkinci kişinin onayı gerekiyor"
      alt={(
        <>
          <Dugme onClick={kapat} disabled={mesgul} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="clipboard-check" onClick={() => { void gonder(); }} yukleniyor={mesgul}>Onay iste</Dugme>
        </>
      )}
    >
      <div className="tc-fo-iste">
        <p>Bu işlem onay eşiğini aşıyor; ikinci kişinin onayıyla kaydedilir.</p>
        <p><b>{hedefAdi(istek.hedef)}</b>{tutarMetni(istek.govde) && <> · {tutarMetni(istek.govde)}</>}</p>
        {istek.ayniGun && <p>Bu firmaya aynı gün {tl(Number(istek.ayniGun.onceTl))} ödendi; bu ödemeyle toplam {tl(Number(istek.ayniGun.toplamTl))} olur.</p>}
        <p className="tc-fy-not">Talep, girdiğiniz bilgilerle açılır; onaylanınca Onaylar bölümünden &quot;Uygula&quot; ile kaydedilir.</p>
        <CokSatir etiket="Gerekçe" value={gerekce} onChange={(e) => { gerekceYaz(e.target.value); hataYaz(null); }} hata={hata ?? undefined} maxLength={300} />
      </div>
    </Pencere>
  );
}
