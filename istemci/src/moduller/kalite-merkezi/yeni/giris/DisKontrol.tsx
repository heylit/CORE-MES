import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { KmDisKontrolSatiri, KmDisKontrolSonucGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { GIRIS_ANAHTARI } from '../bugun/GirisKarari.tsx';
import { YOK } from '../bicim.ts';
import { disKontrolIhlali } from './ortak.ts';

const sayi = (m: string): number => (m.trim() === '' ? 0 : Number(m));

// 4354: öncülü fason olmayan dış kontrolün sonucu. Öncül bitince adıma gelenin tamamı sağlam ve red olarak bir kez girilir; adım kapanır,
// sağlam sonraki adıma geçer. Stok hareketi yazılmaz.
export function DisKontrol({ satir, kapat }: { satir: KmDisKontrolSatiri; kapat: () => void }) {
  const istemci = useQueryClient();
  const formKimligi = useId();
  const [saglam, saglamYaz] = useState('');
  const [red, redYaz] = useState('');
  const [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  const s = sayi(saglam);
  const r = sayi(red);
  const ihlal = disKontrolIhlali(satir, s, r);
  const gir = useMutation({
    mutationFn: (g: KmDisKontrolSonucGovdesi) => tekrarKorumaliGonder(
      (d) => api.post<{ uretimEmriId: number }>(`/kalite-merkezi/dis-kontrol/${String(satir.isEmriId)}/sonuc`, g, d), { istekKimligi: kimlik }),
    onSuccess: async () => {
      kimlikYaz(yeniIstekKimligi());
      await istemci.invalidateQueries({ queryKey: GIRIS_ANAHTARI });
      kapat();
    },
  });
  const ozetId = `${formKimligi}-ozet`;
  const kapali = ihlal !== null;
  return (
    <Pencere
      acik tur="yan" kapat={() => { if (!gir.isPending) kapat(); }}
      baslik={`Dış kontrol · ${satir.emirNo} · OP ${String(satir.opNo)}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={gir.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={formKimligi} yukleniyor={gir.isPending} disabled={kapali} aria-describedby={ozetId}>
            Sonucu kaydet
          </Dugme>
        </>
      )}
    >
      <div className="tc-km-gkk-alanlar">
        <dl className="tc-km-gkk-bilgi">
          <div><dt>Parça</dt><dd><b>{satir.parcaNo}</b> {satir.parcaAd}</dd></div>
          <div><dt>Kontrol</dt><dd>{satir.ad}</dd></div>
          <div><dt>Adıma gelen</dt><dd><b>{satir.gelen} adet</b></dd></div>
          <div><dt>Bekleme</dt><dd>{satir.terminGun === null ? YOK : `${String(satir.terminGun)} gün`}</dd></div>
        </dl>
        <form id={formKimligi} className="tc-km-gkk-alanlar" noValidate
          onSubmit={(e) => { e.preventDefault(); if (!kapali && !gir.isPending) gir.mutate({ saglam: s, red: r }); }}>
          <p id={ozetId} className={ihlal !== null && (s + r > 0 || !satir.onculBitti) ? 'tc-km-gkk-hata' : 'tc-km-gkk-soluk'}>
            {ihlal ?? `${String(s)} sağlam, ${String(r)} red kaydedilir; sonuç bir kez girilir.`}
          </p>
          <div className="tc-km-gkk-ikili">
            <Girdi etiket="Sağlam" type="number" inputMode="numeric" min={0} step={1} max={satir.gelen} value={saglam}
              disabled={gir.isPending || !satir.onculBitti} onChange={(e) => { saglamYaz(e.target.value); }} />
            <Girdi etiket="Red" type="number" inputMode="numeric" min={0} step={1} max={satir.gelen} value={red}
              disabled={gir.isPending || !satir.onculBitti} onChange={(e) => { redYaz(e.target.value); }} />
          </div>
          {gir.isError && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(gir.error, 'Sonuç kaydedilemedi; yeniden deneyin.')}</p>}
        </form>
      </div>
    </Pencere>
  );
}
