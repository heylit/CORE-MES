import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { CizimKopyasiCevabi, Toplanti, ToplantiCizimi, ToplantiCizimleriCevabi, ToplantiIsaretleriCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { dosyaYukle, ikiliOku } from '../../ortak/veri/dosya-aktarimi.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';

export const cizimDosyaYolu = (c: Pick<ToplantiCizimi, 'belgeId' | 'revizyonId'>): string =>
  `/cizimler/${String(c.belgeId)}/revizyonlar/${String(c.revizyonId)}/dosya`;

// 4129-5 (TOP-34, KARAR 4129 md1 a): yapılmış toplantıda yazılmamış her kopya, yazma izni olan kişinin ekranı açılınca yazılır
// (kapatan kişi kapattığı anda sayfadadır). Kopya özelliğinden önce kapanmış toplantıda sayfayı açmak hiçbir şey yazmaz; kişi
// düğmeye basar. Gönderici her denemede aynı istek kimliğini ve yüklenmiş dosyayı kullanır: cevabı
// kaybolan istek yeniden denenince ikinci sürüm açılmaz.
export function kopyaGondericisi(t: Toplanti, c: ToplantiCizimi): () => Promise<CizimKopyasiCevabi> {
  const istekKimligi = yeniIstekKimligi();
  let ozet: string | null = null;
  return async () => {
    if (ozet === null) {
      const p = await import('./kopya-pdf.ts');
      const { belgePdf } = await import('../../ortak/pdf/index.ts');
      const i = await api.get<ToplantiIsaretleriCevabi>(`/toplantilar/${String(t.id)}/cizimler/${String(c.id)}/isaretler`);
      const notlar = await belgePdf(p.notListesiModeli(t, c, i.isaretler, i.raptiyeler3B));
      const veri = c.dosyaTuru === 'pdf' ? await p.isaretliPdf(await ikiliOku(cizimDosyaYolu(c)), i.isaretler, notlar) : notlar;
      ozet = await dosyaYukle(veri, () => {});
    }
    return api.post<CizimKopyasiCevabi>(`/toplantilar/${String(t.id)}/cizimler/${String(c.id)}/kopya`, { ozet }, { istekKimligi });
  };
}

type Durum = { tur: 'sirada' } | { tur: 'yaziliyor' } | { tur: 'hata'; ileti: string };

export function IsaretliKopyalar({ t, veri }: { t: Toplanti; veri: ToplantiCizimleriCevabi }) {
  const istemci = useQueryClient();
  const klasorAcar = useYetki().var('sayfa.ortak-dosyalar');
  const [durum, durumYaz] = useState<ReadonlyMap<number, Durum>>(new Map());
  const gondericiler = useRef(new Map<number, () => Promise<CizimKopyasiCevabi>>());
  const denendi = useRef(new Set<number>());
  const yaz = async (c: ToplantiCizimi): Promise<void> => {
    const g = gondericiler.current.get(c.id) ?? kopyaGondericisi(t, c);
    gondericiler.current.set(c.id, g);
    durumYaz((d) => new Map(d).set(c.id, { tur: 'yaziliyor' }));
    try {
      await g();
      gondericiler.current.delete(c.id);
      // Liste önce tazelenir: durum erken silinirse yazılmış kopyanın yerinde bir an yeniden yazma düğmesi çıkar.
      await istemci.invalidateQueries({ queryKey: anahtarlar.cizimler(t.id) });
      durumYaz((d) => { const y = new Map(d); y.delete(c.id); return y; });
    } catch (e) {
      durumYaz((d) => new Map(d).set(c.id, { tur: 'hata', ileti: hataIletisi(e, 'İşaretli kopya yazılamadı') }));
    }
  };
  const eksik = veri.izinler.kopyaYaz && veri.kopyaKendiliginden ? veri.cizimler.filter((c) => c.kopya === null && !denendi.current.has(c.id)) : [];
  useEffect(() => {
    if (eksik.length === 0) return;
    for (const c of eksik) denendi.current.add(c.id);
    durumYaz((d) => { const y = new Map(d); for (const c of eksik) y.set(c.id, { tur: 'sirada' }); return y; });
    void (async () => { for (const c of eksik) await yaz(c); })();
  });
  if (t.durum !== 'yapildi' || veri.cizimler.length === 0) return null;
  return (
    <section className="tc-top-kopyalar" aria-label="İşaretli kopyalar">
      <h4 className="tc-top-kopya-baslik"><Simge ad="file" boyut="k" />İşaretli kopyalar · Ortak Dosyalar</h4>
      <ul className="tc-top-kopya-liste">
        {veri.cizimler.map((c) => {
          const d = durum.get(c.id);
          return (
            <li key={c.id} className="tc-top-kopya-oge">
              <span className="tc-top-ad">{c.ad}{c.revKodu === null ? '' : ` Rev ${c.revKodu}`}</span>
              <span className="tc-top-kopya-durum">
                {c.kopya !== null && d === undefined && (klasorAcar
                  ? (
                    <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/ortak-dosyalar?klasor=${String(c.kopya.klasorId)}`} title={c.kopya.dosyaAdi}>
                      <Simge ad="layers" />Ortak Dosyalar'da aç
                    </Link>
                  )
                  : <span className="tc-top-kopya-bilgi" title={c.kopya.dosyaAdi}><Simge ad="check" boyut="k" />Ortak Dosyalar'a yazıldı</span>)}
                {d?.tur === 'sirada' && <span className="tc-top-kopya-bilgi"><Simge ad="clock" boyut="k" />Sırada</span>}
                {d?.tur === 'yaziliyor' && <span className="tc-top-kopya-bilgi" role="status"><Simge ad="clock" boyut="k" />Yazılıyor…</span>}
                {d?.tur === 'hata' && <span className="tc-top-kopya-hata" role="alert"><Simge ad="alert" boyut="k" />{d.ileti}</span>}
                {c.kopya === null && d === undefined && <span className="tc-top-kopya-bilgi">{veri.izinler.kopyaYaz ? 'Yazılmadı' : 'Henüz yazılmadı'}</span>}
                {veri.izinler.kopyaYaz && c.kopya === null && d === undefined && (
                  <Dugme simge="file" onClick={() => { void yaz(c); }} aria-label={`${c.ad} işaretli kopyasını yaz`}>Kopyayı yaz</Dugme>
                )}
                {veri.izinler.kopyaYaz && c.kopya === null && d?.tur === 'hata' && (
                  <Dugme simge="rotate" onClick={() => { void yaz(c); }} aria-label={`${c.ad} işaretli kopyasını yeniden yaz`}>Yeniden dene</Dugme>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
