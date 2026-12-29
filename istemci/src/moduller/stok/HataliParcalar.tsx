import { useState } from 'react';
import type { IstasyonHataliParcasi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet, Simge, useBildirim, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { useOlaydanBasim } from '../etiket-merkezi/disari.ts';
import { miktarMetni } from './gorunum.ts';

// 5346 D5: Etiketler penceresinin "Hatalı parçalar" bölümü. Hatalının etiketi terminalden çıkmadan basılır: cihazda yazıcı seçiliyse ona,
// değilse tarayıcının yazdırma penceresinden. Basılmadan iş sürer; bölüm engellemez, yalnız gösterir.
const KARAR: Record<NonNullable<IstasyonHataliParcasi['karar']>, string> = { rework: 'Rework', hurda: 'Hurda', red: 'Red', kabul: 'Kabul edildi', sartli_kabul: 'Şartlı kabul' };
const ETIKET: Record<NonNullable<IstasyonHataliParcasi['etiket']>, { ad: string; ton: RozetTonu }> = {
  bekliyor: { ad: 'Etiket bekliyor', ton: 'uyari' }, basildi: { ad: 'Basıldı', ton: 'tamam' }, basilmadi: { ad: 'Basılmadı', ton: 'pasif' },
};
export const MERKEZDE_BEKLIYOR = "Etiket Merkezi > Basılacaklar'da bekliyor";
const adi = (h: IstasyonHataliParcasi): string => h.lotNo ?? `OP ${String(h.opNo)} hatalısı`;

export function HataliParcalar({ hatalilar, basabilir, basildi }: { hatalilar: readonly IstasyonHataliParcasi[]; basabilir: boolean; basildi: () => void }) {
  const { bildir } = useBildirim();
  const basim = useOlaydanBasim('hatali-parca');
  const [basilan, setBasilan] = useState<number | null>(null);
  // Az önce basıldığı söylenen kayıt: ikinci dokunuş bilerek ikinci etikettir.
  const [soruldu, setSoruldu] = useState<number | null>(null);
  if (hatalilar.length === 0) return null;
  const bas = async (h: IstasyonHataliParcasi) => {
    setBasilan(h.id);
    const c = await basim.bas(h.id, h.etiket === 'bekliyor' && soruldu !== h.id);
    setBasilan(null);
    setSoruldu(c.durum === 'sor' ? h.id : null);
    if (c.durum === 'gitti') bildir('tamam', basim.tarayicidan ? `${adi(h)}: yazdırma penceresi açıldı; yazıcıyı orada seç.` : `Hatalı etiketi basıldı · ${adi(h)}`);
    else if (c.durum === 'sor') bildir('uyari', `${adi(h)} etiketi az önce basıldı. İkinci etiket için yeniden dokun.`);
    else if (c.durum === 'belirsiz') bildir('uyari', `${adi(h)}: etiket çıktı mı bilinmiyor, yazıcıya bak.`);
    else bildir('hata', `${adi(h)}: ${c.neden}`);
    basildi();
  };
  return (
    <section aria-label="Hatalı parçalar" className="tc-et-hatali">
      <h3><Simge ad="alert" boyut="k" />Hatalı parçalar <Rozet ton="hata">{hatalilar.length}</Rozet></h3>
      <ul className="tc-et-liste">
        {hatalilar.map((h) => (
          <li key={h.id}>
            <span className="tc-et-ana">
              <b><span className="tc-et-kod">{adi(h)}</span> <span className="tc-et-hatali-adet">· {miktarMetni(String(h.adet))} adet</span></b>
              <small>{h.neden} · {h.karar === null ? 'Karar bekliyor' : KARAR[h.karar]}{!basabilir && h.etiket === 'bekliyor' ? ` · ${MERKEZDE_BEKLIYOR}` : ''}</small>
            </span>
            <span className="tc-et-eylem">
              {h.etiket === null ? null : <Rozet ton={ETIKET[h.etiket].ton}>{ETIKET[h.etiket].ad}</Rozet>}
              {basabilir ? (
                <Dugme simge="printer" tur={h.etiket === 'bekliyor' ? 'birincil' : 'ikincil'} disabled={basim.basiyor && basilan !== h.id} yukleniyor={basilan === h.id}
                  aria-label={`${adi(h)}: ${h.etiket === 'basildi' ? 'hatalı etiketini yeniden bas' : 'hatalı etiketini yazdır'}`} onClick={() => { void bas(h); }}>
                  {h.etiket === 'basildi' ? 'Yeniden bas' : 'Hatalı etiketini yazdır'}
                </Dugme>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {basim.sayfalar}
    </section>
  );
}
