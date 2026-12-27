import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { AdimliEmirAyrintisi, EmirKapatGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, OnayPenceresi, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';

// 1064, 5326: parçası kalmayan emri 0 sağlamla bitirip kapanış onayına düşürür. Koşulu sunucu denetler; düğme yalnız emri arşive de
// alabilen kişide görünür.
export const KAPAT_YETKISI = 'uretim-emirleri.iptal';

const adimAdi = (a: { opNo: number; ad: string }): string => `OP ${String(a.opNo)} ${a.ad}`;

// eksik: telafisi açılmamış adet; telafiAcilir: kişi telafiyi açabilir.
export function EmriKapat({ emir, eksik, telafiAcilir, yenile }: {
  emir: Pick<AdimliEmirAyrintisi, 'id' | 'emirNo' | 'adet' | 'surum' | 'isEmirleri' | 'birlesmeBekleyen'>; eksik: number; telafiAcilir: boolean; yenile?: () => void;
}) {
  const [adres, yaz] = useSearchParams();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yetkili = ((useOturum().data?.islemler ?? []) as readonly string[]).includes(KAPAT_YETKISI);
  const islem = (ac: boolean) => { yaz((a) => { const n = new URLSearchParams(a); if (ac) n.set('islem', 'kapat'); else n.delete('islem'); return n; }, { replace: true }); };
  const komut = useMutation({
    mutationFn: () => api.post(`/adimli-emirler/${String(emir.id)}/kapat`, { surum: emir.surum } satisfies EmirKapatGovdesi, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: async () => {
      bildir('tamam', `${emir.emirNo} sağlamsız bitti; kapanış onayı bekliyor.`);
      islem(false);
      yenile?.();
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
  });
  if (!yetkili) return null;
  const kalan = emir.isEmirleri.filter((a) => a.durum === 'bekliyor');
  const bekleyen = emir.birlesmeBekleyen ?? [];
  return (
    <>
      <Dugme simge="check" onClick={() => { komut.reset(); islem(true); }}>Emri kapat</Dugme>
      <OnayPenceresi acik={adres.get('islem') === 'kapat'} baslik={`${emir.emirNo} kapatılsın mı?`} onayMetni="Emri kapat" yukleniyor={komut.isPending}
        vazgec={() => { islem(false); }} onayla={() => { komut.mutate(); }}>
        <div className="tc-fpencere-form">
          <p>Emir {String(emir.adet)} adet yerine 0 sağlam parçayla biter ve kapanış onayına düşer. Sayılan hurda ve harcanan malzeme kayıtta kalır. Kapatılan emir yeniden üretime açılmaz.</p>
          {kalan.length > 0 && <p className="tc-emir-not">Kalan adımlar yapılmadan kapanır: {kalan.map(adimAdi).join(', ')}.</p>}
          {bekleyen.length > 0 && <p className="tc-emir-not">Öteki dalda çıkan yarı mamul stokta kalır: {bekleyen.map((b) => `${adimAdi(b)} ${String(b.adet)} adet`).join(', ')}.</p>}
          {eksik > 0 && <p className="tc-emir-not">{String(eksik)} adet için telafi emri açılmadı.{telafiAcilir ? " Kapattıktan sonra İşlemler'den açabilirsiniz." : ''}</p>}
          {komut.isError && <p className="tc-emir-hurda" role="alert">{hataIletisi(komut.error, 'Emir kapatılamadı.')}</p>}
        </div>
      </OnayPenceresi>
    </>
  );
}
