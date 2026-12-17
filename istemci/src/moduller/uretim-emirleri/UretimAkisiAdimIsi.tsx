import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { AdimliEmirCevabi, FasonHareketiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, Girdi, Pencere, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FasonDonusPenceresi } from './FasonDonusPenceresi.tsx';
import { tasinamayanUyarisi } from './fason-uyari.ts';

type ElleAdimi = ElleHareketSecenekleri['emirler'][number]['adimlar'][number];

// 4394 D3: fason ve dış kontrol adımı Üretim akışında sayılmaz; taslak satır adımın işini gösterir. 4560: fason satırı Giden/Sağlam/Hurda yazar. Gidiş ve tamamlama Dış
// operasyonlardakiyle aynı komutlardır (`uretim-emirleri.fason`, istek kimliğiyle); kalite kararı Kalite Merkezi'nde kalır.
export function adimSayilmaz(a: ElleAdimi | undefined): boolean {
  return a?.tur === 'fason' || a?.tur === 'dis-kontrol';
}

export function UretimAkisiAdimIsi({ emirId, emirNo, a }: { emirId: number; emirNo: string; a: ElleAdimi | undefined }) {
  const yetki = useYetki();
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [gonderAcik, setGonderAcik] = useState(false);
  const [donusAcik, setDonusAcik] = useState(false);
  const [adet, setAdet] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  // Çift tık: mutasyonun bekleme durumu bir sonraki çizimde gelir; ikinci tık o araya düşerse ikinci istek gitmesin.
  const gonderiliyor = useRef(false);
  const yol = `/adimli-emirler/${String(emirId)}/is-emirleri/${String(a?.id ?? 0)}`;
  // Sayaçlar seçeneklerle gelir; komuttan sonra seçenekler ve akış listesi yeniden okunur.
  const yenile = () => istemci.invalidateQueries({ queryKey: [...anahtarlar.hepsi, 'uretim-akisi'] });
  const gonder = useMutation({
    mutationFn: (n: number) => tekrarKorumaliGonder((deneme) => api.post<FasonHareketiCevabi>(`${yol}/fason-gidis`, { adet: n }, deneme), { istekKimligi: kimlik }),
    onSuccess: (c, n) => {
      setKimlik(yeniIstekKimligi());
      setGonderAcik(false);
      if ((c.tasinamayan ?? 0) > 0) bildirim.bildir('hata', tasinamayanUyarisi(emirNo, c.tasinamayan!));
      else bildirim.bildir('tamam', `${emirNo}: ${String(n)} adet fasona gönderildi.`);
      void yenile();
    },
    onError: (x) => { setHata(hataIletisi(x, 'Kaydedilemedi; yeniden deneyin.')); },
    onSettled: () => { gonderiliyor.current = false; },
  });
  const [tamamKimlik, setTamamKimlik] = useState(yeniIstekKimligi);
  const tamamla = useMutation({
    mutationFn: () => tekrarKorumaliGonder((deneme) => api.post<AdimliEmirCevabi>(`${yol}/fason-tamamla`, undefined, deneme), { istekKimligi: tamamKimlik }),
    onSuccess: () => { setTamamKimlik(yeniIstekKimligi()); bildirim.bildir('tamam', `${emirNo}: fason adımı tamamlandı.`); void yenile(); },
    onError: (x) => { bildirim.bildir('hata', hataIletisi(x, 'Fason adımı tamamlanamadı.')); },
  });
  if (a === undefined) return null;
  if (a.tur === 'dis-kontrol') {
    return (
      <span className="tc-ua-ipucu tc-ua-ipucu-is">
        <span>Dış kontrol: burada sayılmaz, karar Kalite Merkezi'nde girilir.</span>
        <Link className="tc-dugme" to="/kalite-merkezi/giris"><Simge ad="next" />Kalite Merkezi</Link>
      </span>
    );
  }
  if (a.tur !== 'fason') return null;
  const f = a.fason ?? { gonderilebilir: 0, gonderilen: 0, donen: 0 };
  const kalan = Math.max(f.gonderilebilir - f.gonderilen, 0);
  const fasonYetkili = yetki.var('uretim-emirleri.fason');
  // 4394 madde 11: dönüş Mal kabul'deki yetkiyle ya da yalnız fason dönüşü yazan dar yetkiyle (yetki kartı "a").
  const donusYetkili = yetki.var('stok.giris') || yetki.var('stok.fason-donus');
  const firmada = Math.max(f.gonderilen - f.donen, 0);
  const sayi = /^\d+$/.test(adet.trim()) ? Number(adet.trim()) : null;
  return (
    <span className="tc-ua-ipucu tc-ua-ipucu-is">
      {/* 4560: satırda Giden ve dönen (Sağlam, Hurda) yazılır; önceki toplamlar burada (aynı sayaçlar her ekranda). */}
      <span>Fason · önceki giden {f.gonderilen} · dönen {f.donen} · firmada {firmada} · gönderilebilir {kalan}</span>
      <span className="tc-ua-ipucu-dugmeler">
        <Dugme simge="truck" disabled={!fasonYetkili || kalan === 0} onClick={() => { setAdet(String(kalan)); setHata(null); setGonderAcik(true); }}>Fasona gönder ({kalan})</Dugme>
        <Dugme simge="box" disabled={!donusYetkili || firmada === 0} onClick={() => { setDonusAcik(true); }}>Fason dönüşü ({firmada})</Dugme>
        <Dugme simge="check" disabled={!fasonYetkili || f.gonderilen === 0 || f.donen < f.gonderilen} yukleniyor={tamamla.isPending} onClick={() => { tamamla.mutate(); }}>Fason tamamla</Dugme>
      </span>
      {!fasonYetkili && <span>Fasona gönderme ve fason tamamlama yetkiniz yok.</span>}
      {!donusYetkili && <span>Fason dönüşü yazma yetkiniz yok (Mal kabul ya da fason dönüşü yetkisi).</span>}
      {donusAcik && <FasonDonusPenceresi isEmriId={a.id} baslik={`${emirNo} · OP ${String(a.opNo)} ${a.ad}`} acik kapat={() => { setDonusAcik(false); }} />}
      <Pencere acik={gonderAcik} kapat={() => { setGonderAcik(false); }} baslik={`${emirNo} · OP ${String(a.opNo)} ${a.ad}: fasona gönder`} alt={(
        <>
          <Dugme onClick={() => { setGonderAcik(false); }}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="truck" disabled={sayi === null || sayi === 0} yukleniyor={gonder.isPending} onClick={() => { if (sayi === null || gonderiliyor.current) return; gonderiliyor.current = true; gonder.mutate(sayi); }}>Fasona gönder</Dugme>
        </>
      )}>
        <div className="tc-emir-form">
          <Girdi etiket="Gönderilen adet" inputMode="numeric" autoFocus value={adet} onChange={(e) => { setAdet(e.target.value); }} required
            ipucu={`Gönderilebilecek kalan ${String(kalan)}. Parça firmanın Yolda konumuna geçer; teslimi sevkiyat yapar.`} />
          {hata && <p className="tc-emir-hata" role="alert">{hata}</p>}
        </div>
      </Pencere>
    </span>
  );
}
