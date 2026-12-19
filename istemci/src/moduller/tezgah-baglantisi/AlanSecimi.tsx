import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { ALAN_SECIMLERI, type AlanSecimi, type AlanSecimleri } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { TezgahEslemeCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { Dugme, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';

export type Cihaz = TezgahEslemeCevabi['cihazlar'][number];

export const ALAN_ADI: Record<AlanSecimi, string> = {
  isMiliYuku: 'İş mili yükü', isMiliHizi: 'İş mili devri', isMiliSicakligi: 'İş mili sıcaklığı', takim: 'Takım', ilerleme: 'İlerleme',
};
const GONDERMIYOR = 'Tezgâh bu değeri göndermiyor';

const ilkSecim = (c: Cihaz): AlanSecimleri =>
  Object.fromEntries(ALAN_SECIMLERI.map((a) => [a, c.alanlar.find((x) => x.alan === a)?.secili ?? null])) as AlanSecimleri;

export const seciliSayisi = (c: Cihaz): number => c.alanlar.filter((a) => a.secili !== null).length;

// Seçili öğe tezgâhta yoksa ya da boşsa değer yoktur; otomatiğe düşülmez (4624 a).
function simdikiDeger(c: Cihaz, alan: AlanSecimi, secili: string | null): string {
  const kimlik = secili ?? c.alanlar.find((x) => x.alan === alan)?.otomatik ?? null;
  const deger = kimlik === null ? null : c.ogeAdaylari.find((o) => o.kimlik === kimlik)?.deger ?? null;
  return deger ?? GONDERMIYOR;
}

export function AlanFormu({ c, bitti }: { c: Cihaz; bitti?: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [secim, secimYaz] = useState<AlanSecimleri>(() => ilkSecim(c));
  const kaydet = useMutation({
    mutationFn: () => api.post(`/tezgah-baglantisi/deneme/esleme/${encodeURIComponent(c.cihazAdi)}/alanlar`, { secimler: secim }),
    onSuccess: () => {
      void istemci.invalidateQueries({ queryKey: ['tezgah-baglantisi', 'deneme'] });
      bildir('tamam', `${c.cihazAdi} alanları kaydedildi`);
      bitti?.();
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Alanlar kaydedilemedi')); },
  });
  const degisti = ALAN_SECIMLERI.some((a) => secim[a] !== ilkSecim(c)[a]);
  return (
    <div className="tc-tzb-altbolum">
      <p className="tc-tzb-not">Otomatik, tezgâhın iş mili bileşenindeki öğedir. Öğe seçilince yalnız o okunur; tezgâh göndermezse değer boş kalır, başka öğeye geçilmez.</p>
      <dl className="tc-tzb-mt-liste tc-tzb-alan-liste">
        {ALAN_SECIMLERI.map((a) => {
          const otomatik = c.alanlar.find((x) => x.alan === a)?.otomatik ?? null;
          const deger = simdikiDeger(c, a, secim[a]);
          return (
            <Fragment key={a}>
              <dt>{ALAN_ADI[a]}</dt>
              <dd className="tc-tzb-altbolum">
                <select className="tc-alan-kutu" aria-label={`${c.cihazAdi} ${ALAN_ADI[a]}`} value={secim[a] ?? ''} onChange={(o) => { secimYaz((s) => ({ ...s, [a]: o.target.value === '' ? null : o.target.value })); }}>
                  <option value="">{`Otomatik: ${otomatik ?? 'yok'}`}</option>
                  {c.ogeAdaylari.map((o) => <option key={o.kimlik} value={o.kimlik}>{`${o.kimlik} · ${o.tur}${o.bilesen === null ? '' : ` · ${o.bilesen}`}`}</option>)}
                  {secim[a] !== null && !c.ogeAdaylari.some((o) => o.kimlik === secim[a]) && <option value={secim[a]}>{`${secim[a]} · artık gelmiyor`}</option>}
                </select>
                {deger === GONDERMIYOR
                  ? <span className="tc-tzb-alt tc-tzb-eski tc-tzb-not-satir tc-tzb-not-sol"><Simge ad="alert" boyut="k" /><span>{GONDERMIYOR}</span></span>
                  : <span className="tc-tzb-alt">{`Şimdi: ${deger}`}</span>}
              </dd>
            </Fragment>
          );
        })}
      </dl>
      <div><Dugme simge="check" disabled={!degisti} yukleniyor={kaydet.isPending} onClick={() => { kaydet.mutate(); }}>Alanları kaydet</Dugme></div>
    </div>
  );
}
