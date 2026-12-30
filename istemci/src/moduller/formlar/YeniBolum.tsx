import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { KategorilerCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { Dugme, Girdi } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import './formlar.css';

export function useYenile() {
  const istemci = useQueryClient();
  return () => {
    void istemci.invalidateQueries({ queryKey: anahtarlar.kategoriler });
    void istemci.invalidateQueries({ queryKey: anahtarlar.tasarimListesi });
    void istemci.invalidateQueries({ queryKey: ['formlar', 'siradaki-no'] });
  };
}

export function YeniBolum({ sonra }: { sonra?: () => void }) {
  const istemci = useQueryClient();
  const yenile = useYenile();
  const [kod, kodYaz] = useState('');
  const [ad, adYaz] = useState('');
  const ekle = useMutation({
    mutationFn: () => api.post<KategorilerCevabi>('/formlar/tasarim/kategoriler/ekle', { kod, ad }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (c) => { istemci.setQueryData(anahtarlar.kategoriler, c); kodYaz(''); adYaz(''); yenile(); sonra?.(); },
  });
  return (
    <>
      <form className="tc-frm-yeni" onSubmit={(e) => { e.preventDefault(); ekle.mutate(); }} aria-label="Yeni bölüm">
        <Girdi etiket="Kod" required maxLength={6} value={kod} onChange={(e) => kodYaz(e.target.value)} ipucu="2-6 harf ya da rakam" />
        <Girdi etiket="Ad" required maxLength={60} value={ad} onChange={(e) => adYaz(e.target.value)} />
        <div className="tc-frm-yeni-dugme"><Dugme tur="birincil" type="submit" simge="plus" disabled={kod.trim() === '' || ad.trim() === ''} yukleniyor={ekle.isPending}>Bölüm ekle</Dugme></div>
      </form>
      {ekle.isError && <p className="tc-frm-hata" role="alert">{hataIletisi(ekle.error, 'Bölüm eklenemedi.')}</p>}
    </>
  );
}
