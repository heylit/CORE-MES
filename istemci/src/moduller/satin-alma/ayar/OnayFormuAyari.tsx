import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TeklifIstekFormuCevabi, TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, Girdi, Kart, useBildirim } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { SURE, cagri } from '../talep/ortak.ts';

// Sipariş emri ve teklif isteme formuyla aynı şablon satırı (aynı uç ve sürüm); bu kart yalnız onayFormu bölümünü değiştirir.
const ANAHTAR = ['satin-alma', 'teklif-istek-formu'] as const;
type Alanlar = NonNullable<TeklifIstekFormuIcerigi['onayFormu']>;
const BOS: Alanlar = { dokNo: '', revTarihi: '', revNo: '' };
const iletisi = (h: unknown) => (h instanceof ApiHatasi && h.durum === 409 ? 'Form bu arada değişti; güncel metin yüklendi, değişikliğinizi yeniden yapın.'
  : h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Form kaydedilemedi; yeniden deneyin.');

// 4454 D3: Satınalma Onay Formu'nun doküman no ve revizyonu. Gizlilik derecesi ve alt bilgi uyarısı Sipariş emri ile ortaktır.
export function OnayFormuAyari() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const form = useQuery({ queryKey: ANAHTAR, queryFn: () => cagri.get('/satin-alma-teklif-istek-formu', SURE) });
  const [taslak, taslakYaz] = useState<Alanlar | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const kaydet = useMutation({
    mutationFn: ({ surum, icerik }: { surum: number; icerik: TeklifIstekFormuIcerigi }) => cagri.post('/satin-alma-teklif-istek-formu/kaydet', { govde: { surum, icerik }, ...SURE }),
    onSuccess: (c: TeklifIstekFormuCevabi) => { istemci.setQueryData(ANAHTAR, c); taslakYaz(null); hataYaz(null); bildir('tamam', 'Onay formu kaydedildi.'); },
    onError: (h) => {
      hataYaz(iletisi(h));
      if (h instanceof ApiHatasi && h.durum === 409) { taslakYaz(null); void istemci.invalidateQueries({ queryKey: ANAHTAR }); }
    },
  });
  if (!form.isSuccess) return null;
  const c = form.data;
  const kayitli = { ...BOS, ...(c.icerik.onayFormu ?? {}) };
  const t = taslak ?? kayitli;
  const temiz = { dokNo: t.dokNo.trim(), revTarihi: t.revTarihi.trim(), revNo: t.revNo.trim() };
  const degisti = taslak !== null && JSON.stringify(temiz) !== JSON.stringify(kayitli);
  const yaz = (ad: keyof Alanlar) => (e: { target: { value: string } }) => { taslakYaz({ ...t, [ad]: e.target.value }); };
  return (
    <Kart baslik="Onay formu" simge="edit">
      <div className="sa-ifa-alanlar">
        <p className="sa-ifa-not">Onaylar sayfasındaki Onay formu bu doküman no ve revizyonla basılır. Gizlilik derecesi, logo ve alt bilgi uyarısı
          Sipariş emri ile ortaktır. Boş bırakılan alan belgede boş kalır.</p>
        <Girdi etiket="Onay formu doküman no" value={t.dokNo} maxLength={40} onChange={yaz('dokNo')} />
        <div className="sa-ifa-cift">
          <Girdi etiket="Onay formu revizyon tarihi" value={t.revTarihi} maxLength={20} onChange={yaz('revTarihi')} />
          <Girdi etiket="Onay formu revizyon no" value={t.revNo} maxLength={10} onChange={yaz('revNo')} />
        </div>
        {hata && <p className="sa-ifa-hata" role="alert">{hata}</p>}
        <div className="sa-ifa-dugmeler">
          <Dugme tur="birincil" simge="check" disabled={!degisti} yukleniyor={kaydet.isPending} onClick={() => kaydet.mutate({ surum: c.surum, icerik: { ...c.icerik, onayFormu: temiz } })}>Onay formunu kaydet</Dugme>
          <Dugme disabled={taslak === null || kaydet.isPending} onClick={() => { taslakYaz(null); hataYaz(null); }}>Vazgeç</Dugme>
        </div>
      </div>
    </Kart>
  );
}
