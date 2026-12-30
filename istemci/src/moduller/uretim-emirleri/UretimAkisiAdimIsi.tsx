import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki, type Yetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { firmada, gidisKalani } from './fason-satiri.ts';

type ElleAdimi = ElleHareketSecenekleri['emirler'][number]['adimlar'][number];

// 4394 D3: fason ve dış kontrol adımı Üretim akışında sayılmaz; taslak satır adımın işini gösterir. Dış kontrolün kararı Kalite Merkezi'nde.
// 4560: fason satırı gidişi (Giden) ve dönüşü (Sağlam, Hurda) satırın kendi hücrelerinde yazar; burada önceki toplamlar ve Fason tamamla.
export function adimSayilmaz(a: ElleAdimi | undefined): boolean {
  return a?.tur === 'fason' || a?.tur === 'dis-kontrol';
}

// 4560: gidiş fason yetkisiyle, dönüş Mal kabul'deki ya da yalnız fason dönüşü yazan dar yetkiyle (4394 madde 11).
export function fasonYetkileri(yetki: Pick<Yetki, 'var'>): { gidis: boolean; donus: boolean } {
  return { gidis: yetki.var('uretim-emirleri.fason'), donus: yetki.var('stok.giris') || yetki.var('stok.fason-donus') };
}

export function UretimAkisiAdimIsi({ emirId, emirNo, a }: { emirId: number; emirNo: string; a: ElleAdimi | undefined }) {
  const yetki = useYetki();
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const yol = `/adimli-emirler/${String(emirId)}/is-emirleri/${String(a?.id ?? 0)}`;
  const [tamamKimlik, setTamamKimlik] = useState(yeniIstekKimligi);
  const tamamla = useMutation({
    mutationFn: () => tekrarKorumaliGonder((deneme) => api.post<AdimliEmirCevabi>(`${yol}/fason-tamamla`, undefined, deneme), { istekKimligi: tamamKimlik }),
    onSuccess: () => {
      setTamamKimlik(yeniIstekKimligi());
      bildirim.bildir('tamam', `${emirNo}: fason adımı tamamlandı.`);
      void istemci.invalidateQueries({ queryKey: [...anahtarlar.hepsi, 'uretim-akisi'] });
    },
    onError: (x) => { bildirim.bildir('hata', hataIletisi(x, 'Fason adımı tamamlanamadı.')); },
  });
  if (a === undefined) return null;
  if (a.tur === 'dis-kontrol') {
    return (
      <span className="tc-ua-ipucu tc-ua-ipucu-is">
        <span>{a.muayene === true ? 'Kaynağında muayene' : 'Dış kontrol'}: burada sayılmaz, karar Kalite Merkezi'nde girilir.</span>
        <Link className="tc-dugme" to="/kalite-merkezi/giris"><Simge ad="next" />Kalite Merkezi</Link>
      </span>
    );
  }
  if (a.tur !== 'fason') return null;
  const f = a.fason ?? { gonderilebilir: 0, gonderilen: 0, donen: 0 };
  const y = fasonYetkileri(yetki);
  // Kısa çiftler (etiket ve sayı) satır içinde bölünmez; dar ekranda çift çift sarar.
  const ciftler: readonly (readonly [string, number])[] = [['Önceki giden', f.gonderilen], ['dönen', f.donen], ['firmada', firmada(f)], ['gönderilebilir', gidisKalani(f)]];
  return (
    <span className="tc-ua-ipucu tc-ua-ipucu-is">
      <span className="tc-ua-fason-sayac" aria-label={`Fason: ${ciftler.map(([e, n]) => `${e} ${String(n)}`).join(', ')}`}>
        {ciftler.map(([e, n]) => <span key={e} className="tc-ua-fason-cift"><span>{e}</span> <b>{n}</b></span>)}
      </span>
      <span className="tc-ua-ipucu-dugmeler">
        <Dugme simge="check" disabled={!y.gidis || f.gonderilen === 0 || f.donen < f.gonderilen} yukleniyor={tamamla.isPending} onClick={() => { tamamla.mutate(); }}>Fason tamamla</Dugme>
      </span>
      {!y.gidis && <span>Fasona gönderme ve fason tamamlama yetkiniz yok.</span>}
      {!y.donus && <span>Fason dönüşü yazma yetkiniz yok (Mal kabul ya da fason dönüşü yetkisi).</span>}
    </span>
  );
}
