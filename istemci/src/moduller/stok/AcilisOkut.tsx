import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { yeniIstekKimligi as randomUUID } from '../../ortak/veri/istek-kimligi.ts';
import type { AcilisKarti, AcilisKartlariCevabi, AcilisSatirCevabi, AcilisSayimiCevabi, AcilisYerleriCevabi, AraCevabi, KodCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import { DurumKutusu, Dugme, Girdi, KodOkuyucu, Rozet, Simge, type KomutIsleyici } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { hataMetni, korumaliPost, useIslem } from './ortak.tsx';
import { usePaneldenGit } from './panelden-git.ts';

// 4617 a: Okut'ta açılış sayımı. Masaüstü formuyla aynı uçlar (4596, 4614); yalnız akış okuyucuya göredir: yer (raf ya da göz) okutulur,
// sayımı açılır ya da sürene katılınır; göz, malzeme, miktar; "Kaydet ve bas" paleti yazar. Göz kalır, sonraki palete geçilir.
// Bitir, iptal, Logo farkı ve tekrar kararı masaüstündedir (stok.sayim-onayla). Baskı ayarı "göz bitince" ise etiketler gözde toplanır (M10).
interface Yer { sayimId: number; ad: string }
interface Goz { konumId: number; kod: string }
interface Ileti { ton: 'tamam' | 'uyari' | 'hata'; metin: string }
const MALZEME_ADAY_SINIRI = 6;
const ayni = (a: string, b: string) => a.toLocaleUpperCase('tr') === b.toLocaleUpperCase('tr');

export function AcilisOkut({ komut }: { komut?: KomutIsleyici }) {
  const sayabilir = useIslem('stok.sayim');
  const istemci = useQueryClient();
  const git = usePaneldenGit();
  const basim = useDogrudanBasim('acilis-satiri');
  const [yer, setYer] = useState<Yer | null>(null);
  const [goz, setGoz] = useState<Goz | null>(null);
  const [malzeme, setMalzeme] = useState<AcilisKarti | null>(null);
  const [adaylar, setAdaylar] = useState<AcilisKarti[]>([]);
  const [miktar, setMiktar] = useState('');
  const [lot, setLot] = useState('');
  const [lotAcik, setLotAcik] = useState(false);
  const [ileti, setIleti] = useState<Ileti | null>(null);
  const [mesgul, setMesgul] = useState(false);
  // Yazıcısız cihazda son kaydedilen palet: etiketi Etiket Merkezi'nden basılır (palet Basılacaklar'a düşmez, 4596 D3).
  const [sonPalet, setSonPalet] = useState<number | null>(null);
  const kaynak = useRef(randomUUID());
  const gozAnahtari = [...anahtarlar.hepsi, 'acilis-sayimlari', yer?.sayimId ?? 0, 'goz', goz?.konumId ?? 0] as const;
  const gozQ = useQuery({
    queryKey: gozAnahtari,
    queryFn: () => api.get<AcilisSayimiCevabi>(`/stok/acilis-sayimlari/${String(yer?.sayimId)}?konumId=${String(goz?.konumId)}`),
    enabled: yer !== null && goz !== null,
  });
  if (!sayabilir) return <DurumKutusu durum="hata" mesaj="Açılış sayımı için stok sayım yetkisi gerekir." />;

  const gozSatirlari = (gozQ.data?.satirlar ?? []).filter((s) => s.durum !== 'iptal');
  const toplu = gozQ.data?.baskiKipi === 'goz';
  const basilmamis = toplu ? gozSatirlari.filter((s) => !s.basildi).map((s) => s.id) : [];
  const malzemeSec = (k: AcilisKarti) => { setMalzeme(k); setAdaylar([]); setLot(''); setLotAcik(false); setIleti(null); };

  const yeriAc = async (kod: string): Promise<boolean> => {
    const y = (await api.get<AcilisYerleriCevabi>(`/stok/acilis-yerleri?q=${encodeURIComponent(kod)}`)).yerler.find((x) => x.tur !== 'depo' && ayni(x.kod, kod));
    if (!y) return false;
    const govde = y.tur === 'raf' ? (y.haritaRafi ? { haritaRafId: y.id } : { rafId: y.id }) : { konumId: y.id };
    const c = await korumaliPost<AcilisSayimiCevabi>('/stok/acilis-sayimlari', govde);
    setYer({ sayimId: c.oturum.id, ad: c.oturum.yer });
    const katildi = y.acikSayimId !== null ? `${c.oturum.yer} sayımına katıldınız.` : `${c.oturum.yer} sayımı başladı.`;
    if (y.tur === 'goz') {
      setGoz({ konumId: y.id, kod: y.kod });
      setIleti({ ton: 'tamam', metin: `${katildi} Malzemeyi okutun ya da arayın.` });
    } else {
      setGoz(null);
      setIleti({ ton: 'tamam', metin: `${katildi} Gözü okutun.` });
    }
    return true;
  };
  const gozSec = async (sayimId: number, kod: string): Promise<boolean> => {
    const k = (await api.get<AraCevabi>(`/stok/acilis-sayimlari/${String(sayimId)}/konumlar?q=${encodeURIComponent(kod)}`)).sonuclar
      .find((x) => x.tur === 'konum' && ayni(x.kod, kod));
    if (!k || k.tur !== 'konum') return false;
    setGoz({ konumId: k.konumId, kod: k.kod });
    setIleti({ ton: 'tamam', metin: `Göz ${k.kod}. Malzemeyi okutun ya da arayın.` });
    return true;
  };
  const malzemeBul = async (q: string): Promise<boolean> => {
    const k = (await api.get<AcilisKartlariCevabi>(`/stok/acilis-kartlari?q=${encodeURIComponent(q)}`)).kartlar;
    const tam = k.find((x) => ayni(x.kod, q));
    if (tam) { malzemeSec(tam); return true; }
    if (k.length === 1) { malzemeSec(k[0]!); return true; }
    setAdaylar(k.slice(0, MALZEME_ADAY_SINIRI));
    return k.length > 0;
  };
  const okundu = async (ham: string) => {
    const kod = okutmaDuzelt(ham.trim());
    if (kod === '' || mesgul) return;
    setMesgul(true);
    try {
      if (!yer) {
        if (!(await yeriAc(kod))) setIleti({ ton: 'hata', metin: `${kod} sayım yeri değil. Raf etiketini ya da göz etiketini okutun.` });
        return;
      }
      const c = await api.get<KodCozCevabi>(`/stok/kod-coz?kod=${encodeURIComponent(kod)}`);
      // Açılış görüntüsü yerdeki etiketli lotları da içerir; bitir onları sıfırlar (acilisSifirlamasi). Eski etiketli palet burada yeni etiketle
      // sayılır (Risk 4617 not 1); malzemesi seçilir, miktar girilir.
      if (c.tur === 'lot') {
        if (goz && c.ozet.kod) await malzemeBul(c.ozet.kod);
        setIleti({ ton: 'uyari', metin: `${c.parti.lotNo} eski etiket. Bu yerdeki eski stok sayım bitince sıfırlanır; paleti burada yeni etiketle sayın.` });
        return;
      }
      if (c.tur === 'konum') {
        if (!(await gozSec(yer.sayimId, c.konum.kod))) setIleti({ ton: 'hata', metin: `${c.konum.kod} gözü ${yer.ad} sayımının dışında. O yerin rafını okutun.` });
        return;
      }
      // Malzeme kartı kodu, onay bekleyen kartları da gösteren açılış kart aramasıyla çözülür.
      if (c.tur === 'malzeme' && c.ozet.kod && (await malzemeBul(c.ozet.kod))) return;
      if (await gozSec(yer.sayimId, kod)) return;
      if (await yeriAc(kod)) return;
      if (await malzemeBul(kod)) return;
      setIleti({ ton: 'hata', metin: `${kod} tanınmadı. Malzemeyi aşağıdan arayın.` });
    } catch (h) {
      setIleti({ ton: 'hata', metin: hataMetni(h) });
    } finally { setMesgul(false); }
  };
  const ara = async (q: string) => {
    if (q.trim().length < 2 || mesgul) return;
    try {
      if (!(await malzemeBul(q.trim()))) setIleti({ ton: 'hata', metin: `"${q.trim()}" ile kart bulunamadı.` });
    } catch (h) { setIleti({ ton: 'hata', metin: hataMetni(h) }); }
  };
  const yenile = () => istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
  const bas = (idler: number[]) => {
    if (basim.yazici) basim.bas(idler, (gitti) => { if (gitti) void yenile(); });
    else git(`/etiket-merkezi?tur=acilis-satiri&id=${idler.join(',')}`);
  };
  const kaydet = async () => {
    if (!yer || !goz || !malzeme || miktar.trim() === '' || mesgul) return;
    setMesgul(true);
    try {
      const c = await korumaliPost<AcilisSatirCevabi>(`/stok/acilis-sayimlari/${String(yer.sayimId)}/satirlar`, {
        kaynakKimligi: kaynak.current, konumId: goz.konumId, malzemeId: malzeme.id, miktar: miktar.trim(), tedarikciPartiNo: lot.trim() === '' ? null : lot.trim(),
      });
      kaynak.current = randomUUID();
      setMiktar('');
      const basiliyor = !toplu && basim.yazici !== null;
      if (basiliyor) basim.bas([c.satir.id], (gitti) => { if (gitti) void yenile(); });
      const ek = c.satir.durum === 'bekliyor' ? ' Kart onayı bekliyor; stoğa onaydan sonra girer.' : '';
      const baski = toplu ? ' Etiket göz bitince basılır.' : basiliyor ? ' Etiket basılıyor.' : ' Bu cihazda yazıcı yok; etiket Etiket Merkezi\'nden basılır.';
      setIleti({ ton: 'tamam', metin: `${c.satir.lotNo ?? 'Palet'} · palet ${String(c.satir.paletNo)} kaydedildi.${baski}${ek}` });
      if (!toplu && !basiliyor) setSonPalet(c.satir.id); else setSonPalet(null);
      void yenile();
    } catch (h) {
      setIleti({ ton: 'hata', metin: hataMetni(h) });
    } finally { setMesgul(false); }
  };
  const adim = !yer ? 'Rafı ya da gözü okut' : !goz ? 'Gözü okut' : !malzeme ? 'Malzemeyi okut' : 'Miktarı yaz, Kaydet ve bas';
  return (
    <div className="tc-stok-okut-ana tc-stok-acilis-okut" data-terminal="">
      <div className="tc-stok-dugmeler">
        {goz
          ? <Rozet ton="bilgi">{`Göz ${goz.kod} · ${gozQ.data ? String(gozSatirlari.length) : '…'} palet`}</Rozet>
          : <Rozet ton={yer ? 'bilgi' : 'pasif'}>{yer ? yer.ad : 'Yer yok'}</Rozet>}
      </div>
      <h3><Simge ad="scan" /> {adim}</h3>
      <KodOkuyucu sik okundu={(k) => { void okundu(k); }} bekliyor={mesgul} {...(komut ? { komut } : {})} {...(goz ? {} : { ipucu: 'Raf, göz ya da malzeme etiketi; okuyucu alan seçmeden de çalışır.' })} />
      {ileti && <p role={ileti.ton === 'hata' ? 'alert' : 'status'} className={`tc-stok-is-${ileti.ton}`}>{ileti.metin}</p>}
      {goz && (
        <div className="tc-stok-form">
          {malzeme ? (
            <div className="tc-stok-acilis-malzeme">
              <p><b>{malzeme.ad ?? malzeme.kod}</b> <span className="tc-stok-acilis-kod">{malzeme.kod}</span> {malzeme.onayBekliyor && <Rozet ton="uyari">Kart onayı bekliyor</Rozet>}</p>
              <Dugme onClick={() => setMalzeme(null)}>Değiştir</Dugme>
            </div>
          ) : (
            <>
              <Girdi etiket="Malzeme ara" type="search" placeholder="Kod ya da ad, Enter" onKeyDown={(e) => { if (e.key === 'Enter') void ara((e.target as HTMLInputElement).value); }} />
              {adaylar.length > 0 && (
                <div className="tc-stok-dugmeler" role="group" aria-label="Bulunan kartlar">
                  {adaylar.map((k) => <Dugme key={k.id} onClick={() => malzemeSec(k)}>{`${k.kod}${k.ad ? ` · ${k.ad}` : ''}`}</Dugme>)}
                </div>
              )}
            </>
          )}
          <Girdi etiket={`Miktar${malzeme?.birim ? ` (${malzeme.birim})` : ''}`} inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void kaydet(); }} />
          {lotAcik && <Girdi etiket="Tedarikçi lotu" value={lot} onChange={(e) => setLot(e.target.value)} />}
          <div className="tc-stok-dugmeler tc-stok-acilis-eylem">
            <Dugme tur="birincil" simge="printer" disabled={!malzeme || miktar.trim() === '' || mesgul} onClick={() => { void kaydet(); }}>Kaydet ve bas</Dugme>
            {!lotAcik && <Dugme simge="plus" onClick={() => setLotAcik(true)}>Tedarikçi lotu</Dugme>}
          </div>
          {toplu && basilmamis.length > 0 && (
            <Dugme simge="printer" disabled={basim.basiyor} onClick={() => bas(basilmamis)}>{`Gözü bitir: ${String(basilmamis.length)} etiket bas`}</Dugme>
          )}
        </div>
      )}
      {sonPalet !== null && <Dugme simge="printer" onClick={() => bas([sonPalet])}>Etiket Merkezi'nde bas</Dugme>}
    </div>
  );
}
