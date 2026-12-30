import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AltParcaEkleCevabi, AltParcaEkleDurumu, AltParcaEkleDurumuCevabi, AltParcaEkleGovdesi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { Emir } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, Pencere, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { AcilisUyarilari, AltParcaBolumu, altParcaKararlari, secimGovdesi, type AltParcaSecimleri } from '../siparisler/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ROTA_UYGULAMA_YETKISI } from './RotaBekliyor.tsx';

// 5666 (D10): alt parçalar gelmeden önce siparişten açılmış taslak emir. Uygunluğu ve nedeni sunucu söyler (uç rota modülünde); yetkisi olmayan kişide şerit çizilmez.
export function AltParcaEkleSeridi({ emir, siparisli }: { emir: Pick<Emir, 'id' | 'emirNo' | 'durum' | 'rotaBekliyor'>; siparisli: boolean }) {
  const yetkili = ((useOturum().data?.islemler ?? []) as readonly string[]).includes(ROTA_UYGULAMA_YETKISI);
  const okuma = useQuery({
    queryKey: anahtarlar.altParcaEkle(emir.id),
    queryFn: () => api.get<AltParcaEkleDurumuCevabi>(`/rota/emirler/${String(emir.id)}/alt-parcalar`),
    enabled: yetkili && siparisli && emir.durum === 'taslak' && emir.rotaBekliyor !== true,
  });
  // Pencere açıldığı andaki durumu gösterir: ekleme geçince okuma boşalır, sonuç yine görünür kalır.
  const [acik, acikYaz] = useState<AltParcaEkleDurumu | null>(null);
  const durum = okuma.data?.durum ?? null;
  return (
    <>
      {durum !== null && (
        <section className="tc-emir-bekleme" role="status" aria-label="Emrin alt parçaları eksik">
          <Simge ad="layers" />
          <div className="tc-emir-bekleme-metin">
            <b>{`${String(durum.eksik)} alt parça bu emirde yok ve stok yetmiyor.`}</b>
            <span>
              {durum.engel === null
                ? 'Eklenince emir alt parçalarını da üretir; numarası, siparişi ve teslimi değişmez.'
                : `${durum.engel} Alt parçalar bu emre eklenemez; onlara ayrı emir açın ya da bu emri iptal edip siparişten yeniden açın.`}
            </span>
          </div>
          {durum.engel === null && <Dugme simge="plus" onClick={() => { acikYaz(durum); }}>Alt parçaları ekle</Dugme>}
        </section>
      )}
      {acik !== null && <AltParcaEklePenceresi emir={emir} durum={acik} kapat={() => { acikYaz(null); }} />}
    </>
  );
}

function AltParcaEklePenceresi({ emir, durum, kapat }: { emir: Pick<Emir, 'id' | 'emirNo'>; durum: AltParcaEkleDurumu; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [secimler, secimlerYaz] = useState<AltParcaSecimleri>(new Map());
  const cevap = { satirlar: [durum.satir], altParcaStogu: durum.altParcaStogu };
  const karar = altParcaKararlari(cevap, secimler)[0]?.karar;
  const eklenecek = karar?.cokKatmanli === true ? karar.parcalar.filter((p) => p.gereken > 0 && p.secim === 'uret').length : 0;
  const ekle = useMutation({
    mutationFn: () => api.post<AltParcaEkleCevabi>(`/rota/emirler/${String(emir.id)}/alt-parcalari-ekle`, {
      surum: durum.surum, secimler: (secimGovdesi(cevap, secimler).altParcaSecimleri ?? []).map(({ malzemeNo, secim }) => ({ malzemeNo, secim })),
    } satisfies AltParcaEkleGovdesi, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: async (c) => {
      if (c.uyarilar.length === 0) { bildir('tamam', 'Alt parçalar emre eklendi.'); kapat(); }
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
  });
  if (ekle.isSuccess && ekle.data.uyarilar.length > 0) {
    return (
      <Pencere acik kapat={kapat} baslik="Alt parçalar eklendi" alt={<Dugme tur="birincil" onClick={kapat} data-ilk-odak>Kapat</Dugme>}>
        <AcilisUyarilari baslik={`${emir.emirNo} alt parçalarını da üretecek.`} uyarilar={ekle.data.uyarilar} />
      </Pencere>
    );
  }
  return (
    <Pencere
      acik kapat={kapat} baslik="Alt parçaları ekle" tur="yan" genis
      alt={(
        <>
          <Dugme onClick={kapat} disabled={ekle.isPending} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="plus" disabled={eklenecek === 0} yukleniyor={ekle.isPending} onClick={() => { ekle.mutate(); }}>
            {eklenecek === 0 ? 'Eklenecek parça yok' : `${String(eklenecek)} alt parçayı ekle`}
          </Dugme>
        </>
      )}
    >
      <div className="tc-sp-yigin">
        <p>{`${emir.emirNo}: adımlar yürürlükteki rotayla yeniden kurulur (${durum.revizyon.ad} · Rev ${durum.revizyon.harf}). Bu emir bir daha elle bölünmez ve birleştirilmez.`}</p>
        <AltParcaBolumu cevap={cevap} secimler={secimler} degistir={secimlerYaz} kilitli={ekle.isPending} />
        {ekle.isError && <p className="tc-sp-hata" role="alert">{hataIletisi(ekle.error, 'Alt parçalar eklenemedi.')}</p>}
      </div>
    </Pencere>
  );
}
